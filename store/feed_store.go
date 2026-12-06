package store

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"strings"
	"sync/atomic"
	"time"

	"github.com/google/uuid"
)

type ListFeedsParams struct {
	TagID any
}

type Store struct {
	*Queries
	DB               *sql.DB
	writeGen         atomic.Uint64
	unreadCache      unreadCountCache
	unreadCacheLoads atomic.Uint64
}

func NewStore(db *sql.DB) *Store {
	s := &Store{
		DB: db,
	}
	s.Queries = New(NewRetryingDBWithWriteHook(db, s.bumpWriteGen))
	return s
}

func (s *Store) ListFeeds(ctx context.Context, params ListFeedsParams) ([]FullFeed, error) {
	rows, err := s.Queries.ListFeeds(ctx, params.TagID)
	if err != nil {
		return nil, err
	}
	feeds := make([]FullFeed, len(rows))
	for i, r := range rows {
		feeds[i] = FullFeed(r)
	}
	return feeds, nil
}

func (s *Store) GetFeed(ctx context.Context, id string) (FullFeed, error) {
	r, err := s.Queries.GetFeed(ctx, id)
	if err != nil {
		return FullFeed{}, err
	}
	return FullFeed(r), nil
}

func (s *Store) GetFeedByURL(ctx context.Context, url string) (FullFeed, error) {
	r, err := s.Queries.GetFeedByURL(ctx, url)
	if err != nil {
		return FullFeed{}, err
	}
	return FullFeed(r), nil
}

func (s *Store) CreateFeed(ctx context.Context, params CreateFeedParams) (FullFeed, error) {
	r, err := s.Queries.CreateFeed(ctx, params)
	if err != nil {
		return FullFeed{}, err
	}
	return FullFeed{
		ID:          r.ID,
		Url:         r.Url,
		Link:        r.Link,
		Title:       r.Title,
		Description: r.Description,
		Lang:        r.Lang,
		ImageUrl:    r.ImageUrl,
		Copyright:   r.Copyright,
		FeedType:    r.FeedType,
		FeedVersion: r.FeedVersion,
		CreatedAt:   r.CreatedAt,
		UpdatedAt:   r.UpdatedAt,
	}, nil
}

func (s *Store) UpdateFeed(ctx context.Context, params UpdateFeedParams) (FullFeed, error) {
	r, err := s.Queries.UpdateFeed(ctx, params)
	if err != nil {
		return FullFeed{}, err
	}
	return FullFeed{
		ID:          r.ID,
		Url:         r.Url,
		Link:        r.Link,
		Title:       r.Title,
		Description: r.Description,
		Lang:        r.Lang,
		ImageUrl:    r.ImageUrl,
		Copyright:   r.Copyright,
		FeedType:    r.FeedType,
		FeedVersion: r.FeedVersion,
		CreatedAt:   r.CreatedAt,
		UpdatedAt:   r.UpdatedAt,
	}, nil
}

func (s *Store) ListFeedsByIDs(ctx context.Context, ids []string) ([]FullFeed, error) {
	rows, err := s.Queries.ListFeedsByIDs(ctx, ids)
	if err != nil {
		return nil, err
	}
	feeds := make([]FullFeed, len(rows))
	for i, r := range rows {
		feeds[i] = FullFeed(r)
	}
	return feeds, nil
}

func (s *Store) ListRecentItemPublishedDates(ctx context.Context, feedID string, limit int32) ([]time.Time, error) {
	rows, err := s.Queries.ListRecentItemPublishedDates(ctx, ListRecentItemPublishedDatesParams{
		FeedID: feedID,
		Limit:  int64(limit),
	})
	if err != nil {
		return nil, err
	}

	dates := make([]time.Time, len(rows))
	n := 0
	for _, r := range rows {
		if r == nil {
			continue
		}
		t, err := time.Parse(time.RFC3339, *r)
		if err == nil {
			dates[n] = t
			n++
		}
	}
	return dates[:n], nil
}

func (s *Store) ListRecentItemHybridDates(ctx context.Context, feedID string, limit int32) ([]time.Time, error) {
	rows, err := s.Queries.ListRecentItemHybridDates(ctx, ListRecentItemHybridDatesParams{
		FeedID: feedID,
		Limit:  int64(limit),
	})
	if err != nil {
		return nil, err
	}

	dates := make([]time.Time, len(rows))
	n := 0
	for _, r := range rows {
		var s string
		switch v := r.(type) {
		case string:
			s = v
		case []byte:
			s = string(v)
		default:
			continue
		}
		t, err := time.Parse(time.RFC3339, s)
		if err == nil {
			dates[n] = t
			n++
		}
	}
	return dates[:n], nil
}

func (s *Store) GetFeedUpdateDistribution(ctx context.Context, feedID string) ([]UpdateDistributionRow, error) {
	rows, err := s.Queries.GetFeedUpdateDistribution(ctx, feedID)
	if err != nil {
		return nil, err
	}
	res := make([]UpdateDistributionRow, len(rows))
	for i, r := range rows {
		res[i] = UpdateDistributionRow{
			DayOfWeek: int(r.DayOfWeek),
			HourOfDay: int(r.HourOfDay),
			Count:     int(r.Count),
		}
	}
	return res, nil
}

// WithTransaction executes the given function within a transaction, retrying on SQLite busy errors.
func (s *Store) WithTransaction(ctx context.Context, fn func(q *Queries) error) error {
	return WithRetry(ctx, func() error {
		tx, err := s.DB.BeginTx(ctx, nil)
		if err != nil {
			return fmt.Errorf("failed to begin transaction: %w", err)
		}
		defer func() {
			_ = tx.Rollback()
		}()

		qtx := New(tx)
		if err := fn(qtx); err != nil {
			return err
		}
		if err := tx.Commit(); err != nil {
			return err
		}
		s.bumpWriteGen()
		return nil
	})
}

type ItemEmbedInput struct {
	Provider string
	EmbedURL string
	Width    *int64
	Height   *int64
}

type SaveFetchedItemParams struct {
	FeedID      string
	Url         string
	Title       *string
	Description *string
	PublishedAt *string
	Author      *string
	Guid        *string
	Content     *string
	ImageUrl    *string
	Categories  *string
	Embed       *ItemEmbedInput
}

func ValidateSaveFetchedItemParams(params SaveFetchedItemParams) error {
	if params.PublishedAt != nil {
		if _, err := time.Parse(time.RFC3339, *params.PublishedAt); err != nil {
			return fmt.Errorf("published_at must be RFC3339: %w", err)
		}
	}
	return nil
}

// SaveFetchedItem saves an item, links it to the feed, and initializes read status.
// It handles deduplication and ensures atomicity.
func (s *Store) SaveFetchedItem(ctx context.Context, params SaveFetchedItemParams) error {
	if err := ValidateSaveFetchedItemParams(params); err != nil {
		return err
	}
	cleanedURL, err := CleanURL(params.Url)
	if err == nil {
		params.Url = cleanedURL
	}
	return s.WithTransaction(ctx, func(qtx *Queries) error {
		// 1. Upsert Item
		newID := uuid.NewString()
		item, err := qtx.CreateItem(ctx, CreateItemParams{
			ID:          newID,
			Url:         params.Url,
			Title:       params.Title,
			Description: params.Description,
			PublishedAt: params.PublishedAt,
			Author:      params.Author,
			Guid:        params.Guid,
			Content:     params.Content,
			ImageUrl:    params.ImageUrl,
			Categories:  params.Categories,
		})
		if err != nil {
			return fmt.Errorf("failed to create/update item: %w", err)
		}

		// 2. Link to Feed
		err = qtx.CreateFeedItem(ctx, CreateFeedItemParams{
			FeedID:      params.FeedID,
			ItemID:      item.ID,
			PublishedAt: params.PublishedAt,
		})
		if err != nil {
			return fmt.Errorf("failed to link feed and item: %w", err)
		}

		// 3. Initialize Read Status
		err = qtx.CreateItemRead(ctx, item.ID)
		if err != nil {
			return fmt.Errorf("failed to initialize read status: %w", err)
		}

		// 3.5. Save Embed metadata if present
		if params.Embed != nil {
			err = qtx.UpsertItemEmbed(ctx, UpsertItemEmbedParams{
				ItemID:   item.ID,
				Provider: params.Embed.Provider,
				EmbedUrl: params.Embed.EmbedURL,
				Width:    params.Embed.Width,
				Height:   params.Embed.Height,
			})
			if err != nil {
				return fmt.Errorf("failed to upsert item embed: %w", err)
			}
		}

		// 4. Check for blocking rules
		// We fetch rules inside the transaction for consistency,
		// but for performance with many items we might want to cache these outside.
		blockRules, err := qtx.ListItemBlockRules(ctx)
		if err != nil {
			return fmt.Errorf("failed to list block rules: %w", err)
		}

		if len(blockRules) > 0 {
			urlRules, err := qtx.ListURLParsingRules(ctx)
			if err != nil {
				return fmt.Errorf("failed to list url parsing rules: %w", err)
			}

			// TODO: Deduplicate URL parsing by moving shared logic out of the main package
			// into a reusable package that can be used here instead of extractUserInfoLocally.
			extractedUser, extractedDomain := extractUserInfoLocally(item.Url, urlRules)

			fullItem := FullItem{
				ID:      item.ID,
				Url:     item.Url,
				Title:   item.Title,
				Content: item.Content,
				Author:  item.Author,
			}

			for _, rule := range blockRules {
				if ShouldBlockItem(fullItem, rule, extractedUser, extractedDomain) {
					err := qtx.CreateItemBlock(ctx, CreateItemBlockParams{
						ItemID: item.ID,
						RuleID: rule.ID,
					})
					if err != nil {
						return fmt.Errorf("failed to create item block: %w", err)
					}
				}
			}
		}

		return nil
	})
}

func extractUserInfoLocally(urlStr string, rules []UrlParsingRule) (*string, *string) {
	u, err := url.Parse(urlStr)
	if err != nil {
		return nil, nil
	}
	domainPart := u.Hostname()

	for _, rule := range rules {
		switch rule.RuleType {
		case "subdomain":
			if strings.HasSuffix(domainPart, "."+rule.Pattern) {
				user := strings.TrimSuffix(domainPart, "."+rule.Pattern)
				if user != "" && !strings.Contains(user, ".") {
					return &user, &rule.Pattern
				}
			}
		case "path":
			// Expected pattern: <rule.Pattern>/<user>
			// Example: rule.Pattern = "domain.com/users", urlPath = "/users/user1/post"
			if strings.HasPrefix(u.Hostname(), rule.Pattern) || strings.HasPrefix(u.Hostname()+u.Path, rule.Pattern) {
				// Simplistic check for path-based.
				// Pattern might include host like "github.com/user"
				fullPath := u.Hostname() + u.Path
				if strings.HasPrefix(fullPath, rule.Pattern+"/") {
					remaining := strings.TrimPrefix(fullPath, rule.Pattern+"/")
					user := strings.Split(remaining, "/")[0]
					if user != "" {
						domain := strings.Split(rule.Pattern, "/")[0]
						return &user, &domain
					}
				}
			}
		}
	}
	return nil, nil
}

func getDomainFromURLLocally(urlStr string) string {
	u, err := url.Parse(urlStr)
	if err != nil {
		return ""
	}
	return u.Hostname()
}
