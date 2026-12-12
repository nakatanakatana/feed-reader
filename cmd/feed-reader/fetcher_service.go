package main

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/mmcdole/gofeed/v2"
	"github.com/nakatanakatana/feed-reader/store"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/trace"
)

// FetcherService coordinates the background fetching process.
type FetcherService struct {
	store         *store.Store
	fetcher       FeedFetcher
	pool          *WorkerPool
	writeQueue    *WriteQueueService
	logger        *slog.Logger
	fetchInterval time.Duration
	fetching      sync.Map // feedID -> struct{}{}
	tracer        trace.Tracer
	embedResolver EmbedResolver
	now           func() time.Time
}

// NewFetcherService creates a new FetcherService.
func NewFetcherService(s *store.Store, f FeedFetcher, p *WorkerPool, wq *WriteQueueService, l *slog.Logger, fetchInterval time.Duration) *FetcherService {
	return &FetcherService{
		store:         s,
		fetcher:       f,
		pool:          p,
		writeQueue:    wq,
		logger:        l,
		fetchInterval: fetchInterval,
		tracer:        otel.Tracer("fetcher_service"),
		now:           time.Now,
	}
}

// WithEmbedResolver configures an optional EmbedResolver used for newly fetched items.
func (s *FetcherService) WithEmbedResolver(r EmbedResolver) *FetcherService {
	s.embedResolver = r
	return s
}

// WithNow overrides the clock function used by FetcherService.
func (s *FetcherService) WithNow(now func() time.Time) *FetcherService {
	if now != nil {
		s.now = now
	}
	return s
}

func (s *FetcherService) nowUTC() time.Time {
	if s.now != nil {
		return s.now().UTC()
	}
	return time.Now().UTC()
}

// FetchFeedsByIDsSync initiates the fetching process for specified feeds and waits for completion.
func (s *FetcherService) FetchFeedsByIDsSync(ctx context.Context, ids []string) ([]FeedFetchResult, error) {
	ctx, span := s.tracer.Start(ctx, "FetcherService.FetchFeedsByIDsSync",
		trace.WithAttributes(attribute.Int("feed.count", len(ids))),
	)
	defer span.End()

	s.logger.InfoContext(ctx, "starting synchronous fetch for feeds", "count", len(ids))

	feeds, err := s.store.ListFeedsByIDs(ctx, ids)
	if err != nil {
		s.logger.ErrorContext(ctx, "failed to list feeds by ids", "error", err)
		return nil, err
	}

	results := make([]FeedFetchResult, len(feeds))
	var wg sync.WaitGroup

	for i, row := range feeds {
		feed := store.FullFeed(row)
		wg.Add(1)
		go func(idx int, f store.FullFeed) {
			defer wg.Done()

			// Check if already fetching
			if _, loaded := s.fetching.LoadOrStore(f.ID, struct{}{}); loaded {
				results[idx] = FeedFetchResult{
					FeedID:       f.ID,
					Success:      false,
					ErrorMessage: "fetch already in progress",
				}
				return
			}
			defer s.fetching.Delete(f.ID)

			result, err := s.fetchAndSaveSync(ctx, f)
			if err != nil {
				results[idx] = FeedFetchResult{
					FeedID:       f.ID,
					Success:      false,
					ErrorMessage: err.Error(),
				}
			} else {
				results[idx] = *result
			}
		}(i, feed)
	}

	wg.Wait()
	return results, nil
}

func (s *FetcherService) fetchAndSaveSync(ctx context.Context, f store.FullFeed) (*FeedFetchResult, error) {
	s.logger.DebugContext(ctx, "fetching feed sync", "url", f.Url, "id", f.ID)

	parsedFeed, err := s.fetcher.Fetch(ctx, f.ID, f.Url)
	if err != nil {
		if errors.Is(err, ErrNotModified) {
			s.logger.InfoContext(ctx, "feed not modified, skipping sync", "url", f.Url, "id", f.ID)
			// Still update last_fetched_at and next_fetch to avoid immediate re-fetch
			s.markFetched(ctx, f.ID, nil)
			return &FeedFetchResult{
				FeedID:  f.ID,
				Success: true,
			}, nil
		}
		s.logger.ErrorContext(ctx, "failed to fetch feed sync", "url", f.Url, "error", err)
		return nil, err
	}

	result := &FeedFetchResult{
		FeedID:  f.ID,
		Success: true,
	}

	if len(parsedFeed.Items) > 0 {
		resChan := make(chan SaveItemsResult, 1)
		job := &SaveItemsJob{
			Items:      make([]store.SaveFetchedItemParams, 0, len(parsedFeed.Items)),
			ResultChan: resChan,
		}
		for i := range parsedFeed.Items {
			params := s.normalizeItem(f.ID, &parsedFeed.Items[i])
			params.Embed = s.resolveEmbed(ctx, params.Url)
			job.Items = append(job.Items, params)
		}
		s.writeQueue.Submit(job)

		select {
		case res := <-resChan:
			if res.Error != nil {
				return nil, res.Error
			}
			result.NewItemsCount = res.NewItemsCount
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	}

	// Update last_fetched_at and next_fetch
	s.markFetched(ctx, f.ID, nil)

	return result, nil
}

// FetchAllFeeds initiates the fetching process for feeds that are due to be fetched.
func (s *FetcherService) FetchAllFeeds(ctx context.Context) error {
	ctx, span := s.tracer.Start(ctx, "FetcherService.FetchAllFeeds")
	defer span.End()

	s.logger.InfoContext(ctx, "starting background fetch for due feeds")

	feeds, err := s.store.ListFeedsToFetch(ctx)
	if err != nil {
		s.logger.ErrorContext(ctx, "failed to list feeds to fetch", "error", err)
		return err
	}

	for _, row := range feeds {
		windows, err := s.store.ListActiveIgnoreWindowsForFeed(ctx, row.ID)
		if err != nil {
			s.logger.WarnContext(ctx, "failed to list active ignore windows for feed; skipping fetch for safety", "feed_id", row.ID, "error", err)
			continue
		}
		if len(windows) > 0 {
			now := s.nowUTC()
			adjusted := AdjustNextFetchForIgnoreWindows(now, windows)
			if adjusted.After(now) {
				s.logger.InfoContext(ctx, "feed is in ignore window, skipping fetch", "feed_id", row.ID, "next_fetch", adjusted)
				nextFetchStr := adjusted.Format(time.RFC3339)
				s.writeQueue.Submit(&MarkFetchedJob{
					Params: store.MarkFeedFetchedParams{
						FeedID:    row.ID,
						NextFetch: &nextFetchStr,
					},
				})
				continue
			}
		}

		feed := store.FullFeed{
			ID:            row.ID,
			Url:           row.Url,
			Link:          row.Link,
			Title:         row.Title,
			Description:   row.Description,
			Lang:          row.Lang,
			ImageUrl:      row.ImageUrl,
			Copyright:     row.Copyright,
			FeedType:      row.FeedType,
			FeedVersion:   row.FeedVersion,
			CreatedAt:     row.CreatedAt,
			UpdatedAt:     row.UpdatedAt,
			LastFetchedAt: row.LastFetchedAt,
			NextFetch:     row.NextFetch,
		}
		f := feed // capture loop variable
		s.pool.AddTask(func(ctx context.Context) error {
			return s.FetchAndSave(ctx, f)
		})
	}

	return nil
}

// FetchFeedsByIDs initiates the fetching process for specified feeds, bypassing the interval check.
func (s *FetcherService) FetchFeedsByIDs(ctx context.Context, ids []string) error {
	ctx, span := s.tracer.Start(ctx, "FetcherService.FetchFeedsByIDs",
		trace.WithAttributes(attribute.Int("feed.count", len(ids))),
	)
	defer span.End()

	s.logger.InfoContext(ctx, "starting forced fetch for feeds", "count", len(ids))

	feeds, err := s.store.ListFeedsByIDs(ctx, ids)
	if err != nil {
		s.logger.ErrorContext(ctx, "failed to list feeds by ids", "error", err)
		return err
	}

	for _, row := range feeds {
		feed := store.FullFeed(row)
		f := feed // capture loop variable
		s.pool.AddTask(func(ctx context.Context) error {
			return s.FetchAndSave(ctx, f)
		})
	}

	return nil
}

func (s *FetcherService) FetchAndSave(ctx context.Context, f store.FullFeed) error {
	ctx, span := s.tracer.Start(ctx, "FetcherService.FetchAndSave",
		trace.WithAttributes(
			attribute.String("feed.id", f.ID),
			attribute.String("feed.url", f.Url),
		),
	)
	defer span.End()

	s.logger.InfoContext(ctx, "fetching feed", "url", f.Url, "id", f.ID)

	if _, loaded := s.fetching.LoadOrStore(f.ID, struct{}{}); loaded {
		s.logger.DebugContext(ctx, "fetch already in progress, skipping", "url", f.Url, "id", f.ID)
		return nil
	}
	defer s.fetching.Delete(f.ID)

	parsedFeed, err := s.fetcher.Fetch(ctx, f.ID, f.Url)
	if err != nil {
		if errors.Is(err, ErrNotModified) {
			s.logger.InfoContext(ctx, "feed not modified, skipping", "url", f.Url, "id", f.ID)
			// Still update last_fetched_at and next_fetch to avoid immediate re-fetch
			s.markFetched(ctx, f.ID, nil)
			return nil
		}
		s.logger.ErrorContext(ctx, "failed to fetch feed", "url", f.Url, "error", err)
		return err
	}

	if len(parsedFeed.Items) > 0 {
		job := &SaveItemsJob{
			Items: make([]store.SaveFetchedItemParams, 0, len(parsedFeed.Items)),
		}
		for i := range parsedFeed.Items {
			params := s.normalizeItem(f.ID, &parsedFeed.Items[i])
			params.Embed = s.resolveEmbed(ctx, params.Url)
			job.Items = append(job.Items, params)
		}
		s.writeQueue.Submit(job)
	}

	// Update last_fetched_at and next_fetch asynchronously
	s.markFetched(ctx, f.ID, parsedFeed.Items)

	s.logger.DebugContext(ctx, "enqueued updates for feed", "url", f.Url, "items", len(parsedFeed.Items))
	return nil
}

func (s *FetcherService) normalizeItem(feedID string, item *gofeed.Item) store.SaveFetchedItemParams {
	params := store.SaveFetchedItemParams{
		FeedID:      feedID,
		Url:         item.Link,
		Title:       &item.Title,
		Description: &item.Description,
		Guid:        &item.ID,
		Content:     &item.Content,
	}
	if !item.Published.IsZero() {
		pubAt := item.Published.Format(time.RFC3339)
		params.PublishedAt = &pubAt
	}

	if item.Image.URL != "" {
		params.ImageUrl = &item.Image.URL
	}

	for i := range item.Authors {
		if item.Authors[i].Name != "" {
			params.Author = &item.Authors[i].Name
			break
		}
	}

	if len(item.Categories) > 0 {
		categories := make([]string, 0, len(item.Categories))
		for _, c := range item.Categories {
			if name := cmp.Or(c.Label, c.Term); name != "" {
				categories = append(categories, name)
			}
		}
		if len(categories) > 0 {
			// Simple JSON encoding
			// We ignore error here as []string should always be encodable
			if b, err := json.Marshal(categories); err == nil {
				cat := string(b)
				params.Categories = &cat
			}
		}
	}

	return params
}

func (s *FetcherService) resolveEmbed(ctx context.Context, itemURL string) *store.ItemEmbedInput {
	if s.embedResolver == nil || itemURL == "" {
		return nil
	}
	lookupURL := itemURL
	if cleaned, err := store.CleanURL(itemURL); err == nil {
		lookupURL = cleaned
	}
	exists, err := s.store.ItemExistsByURL(ctx, lookupURL)
	if err != nil {
		s.logger.WarnContext(ctx, "failed to check item existence before embed resolution", "url", lookupURL, "error", err)
		return nil
	}
	if exists {
		return nil
	}
	embed, err := s.embedResolver.Resolve(ctx, lookupURL)
	if err != nil {
		s.logger.WarnContext(ctx, "failed to resolve item embed", "url", lookupURL, "error", err)
		return nil
	}
	return embed
}

func (s *FetcherService) getNextFetchInterval(ctx context.Context, feedID string, newItems []gofeed.Item) time.Duration {
	pubDates, err := s.store.ListRecentItemHybridDates(ctx, feedID, 10)
	if err != nil {
		s.logger.WarnContext(ctx, "failed to list recent items for interval calculation, using default interval", "feed_id", feedID, "error", err)
		return s.fetchInterval
	}

	// Merge with newly fetched dates to ensure adaptive calculation uses the most current data
	for _, item := range newItems {
		if !item.Published.IsZero() {
			pubDates = append(pubDates, item.Published)
		} else {
			// Fallback to current time for discovery of items without publication date
			pubDates = append(pubDates, s.nowUTC())
		}
	}

	minInterval := 15 * time.Minute
	maxInterval := 24 * time.Hour

	baseInterval := CalculateAdaptiveInterval(pubDates, s.fetchInterval, minInterval, maxInterval)

	// Peak adjustment
	distribution, err := s.store.GetFeedUpdateDistribution(ctx, feedID)
	if err != nil {
		s.logger.WarnContext(ctx, "failed to get update distribution, skipping peak adjustment", "feed_id", feedID, "error", err)
		return baseInterval
	}

	nextFetchTime := s.nowUTC().Add(baseInterval)
	return AdjustIntervalForPeak(distribution, baseInterval, minInterval, nextFetchTime)
}

func (s *FetcherService) markFetched(ctx context.Context, feedID string, items []gofeed.Item) {
	now := s.nowUTC()
	lastFetched := now.Format(time.RFC3339)
	interval := s.getNextFetchInterval(ctx, feedID, items)
	nextFetchTime := now.Add(interval)

	windows, err := s.store.ListActiveIgnoreWindowsForFeed(ctx, feedID)
	if err != nil {
		s.logger.WarnContext(ctx, "failed to list active ignore windows for feed", "feed_id", feedID, "error", err)
	} else if len(windows) > 0 {
		nextFetchTime = AdjustNextFetchForIgnoreWindows(nextFetchTime, windows)
	}

	nextFetch := nextFetchTime.Format(time.RFC3339)
	s.writeQueue.Submit(&MarkFetchedJob{
		Params: store.MarkFeedFetchedParams{
			LastFetchedAt: &lastFetched,
			NextFetch:     &nextFetch,
			FeedID:        feedID,
		},
	})
}
