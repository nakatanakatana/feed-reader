package main

import (
	"context"
	"fmt"
	"log/slog"
	"time"

	"github.com/google/uuid"
	"github.com/nakatanakatana/feed-reader/store"
)

// WriteQueueJob defines the interface for jobs processed by the write queue.
type WriteQueueJob interface {
	Execute(ctx context.Context, q *store.Queries) error
}

// WriteQueueConfig defines the configuration for the write queue service.
type WriteQueueConfig struct {
	MaxBatchSize  int
	FlushInterval time.Duration
}

// WriteQueueService manages a queue of write operations for SQLite.
type WriteQueueService struct {
	store  *store.Store
	config WriteQueueConfig
	logger *slog.Logger
	jobs   chan WriteQueueJob
}

// NewWriteQueueService creates a new WriteQueueService.
func NewWriteQueueService(s *store.Store, cfg WriteQueueConfig, l *slog.Logger) *WriteQueueService {
	return &WriteQueueService{
		store:  s,
		config: cfg,
		logger: l,
		jobs:   make(chan WriteQueueJob, cfg.MaxBatchSize*2),
	}
}

// Submit adds a job to the queue.
func (s *WriteQueueService) Submit(job WriteQueueJob) {
	s.jobs <- job
}

// Stop closes the jobs channel.
func (s *WriteQueueService) Stop() {
	close(s.jobs)
}

// Start runs the background worker loop.
func (s *WriteQueueService) Start(ctx context.Context) {
	s.logger.InfoContext(ctx, "starting write queue service",
		"max_batch_size", s.config.MaxBatchSize,
		"flush_interval", s.config.FlushInterval)

	batch := make([]WriteQueueJob, 0, s.config.MaxBatchSize)
	ticker := time.NewTicker(s.config.FlushInterval)
	defer ticker.Stop()

	for {
		select {
		case job, ok := <-s.jobs:
			if !ok {
				s.logger.InfoContext(context.Background(), "shutting down write queue service, flushing remaining jobs", "count", len(batch))
				s.flush(context.Background(), batch)
				return
			}
			batch = append(batch, job)
			if len(batch) >= s.config.MaxBatchSize {
				s.flush(context.Background(), batch)
				batch = make([]WriteQueueJob, 0, s.config.MaxBatchSize)
				ticker.Reset(s.config.FlushInterval)
			}
		case <-ticker.C:
			if len(batch) > 0 {
				s.flush(context.Background(), batch)
				batch = make([]WriteQueueJob, 0, s.config.MaxBatchSize)
			}
		}
	}
}

func (s *WriteQueueService) flush(ctx context.Context, batch []WriteQueueJob) {
	if len(batch) == 0 {
		return
	}

	s.logger.DebugContext(ctx, "flushing batch", "count", len(batch))

	err := s.store.WithTransaction(ctx, func(qtx *store.Queries) error {
		for _, job := range batch {
			if err := job.Execute(ctx, qtx); err != nil {
				s.logger.ErrorContext(ctx, "failed to execute job in batch", "error", err)
				// We continue with other jobs in the same transaction for now,
				// or should we rollback the whole batch?
				// SQLite transactions are all or nothing, so returning err here rollbacks.
				return err
			}
		}
		return nil
	})

	if err != nil {
		s.logger.ErrorContext(ctx, "batch transaction failed", "error", err)
	}
}

// SaveItemsJob represents a job to save multiple items for a feed.
type SaveItemsJob struct {
	Items      []store.SaveFetchedItemParams
	ResultChan chan SaveItemsResult
}

type SaveItemsResult struct {
	NewItemsCount int32
	Error         error
}

// Execute performs the save operations.
func (j *SaveItemsJob) Execute(ctx context.Context, q *store.Queries) error {
	// Fetch block rules and URL parsing rules for this batch
	blockRules, err := q.ListItemBlockRules(ctx)
	if err != nil {
		err = fmt.Errorf("failed to fetch block rules: %w", err)
		if j.ResultChan != nil {
			j.ResultChan <- SaveItemsResult{Error: err}
		}
		return err
	}

	urlRules, err := q.ListURLParsingRules(ctx)
	if err != nil {
		err = fmt.Errorf("failed to fetch url parsing rules: %w", err)
		if j.ResultChan != nil {
			j.ResultChan <- SaveItemsResult{Error: err}
		}
		return err
	}
	urlParser := NewURLParser(urlRules)

	var newItems int32
	for _, params := range j.Items {
		if err := store.ValidateSaveFetchedItemParams(params); err != nil {
			err = fmt.Errorf("invalid item params: %w", err)
			if j.ResultChan != nil {
				j.ResultChan <- SaveItemsResult{Error: err}
			}
			return err
		}
		if cleanedURL, err := store.CleanURL(params.Url); err == nil {
			params.Url = cleanedURL
		}

		// 1. Upsert Item
		newID := uuid.NewString()
		item, err := q.CreateItem(ctx, store.CreateItemParams{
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
			err = fmt.Errorf("failed to create/update item: %w", err)
			if j.ResultChan != nil {
				j.ResultChan <- SaveItemsResult{Error: err}
			}
			return err
		}

		// 2. Link to Feed
		err = q.CreateFeedItem(ctx, store.CreateFeedItemParams{
			FeedID: params.FeedID,
			ItemID: item.ID,
		})
		if err != nil {
			err = fmt.Errorf("failed to link feed and item: %w", err)
			if j.ResultChan != nil {
				j.ResultChan <- SaveItemsResult{Error: err}
			}
			return err
		}

		// 3. Initialize Read Status
		err = q.CreateItemRead(ctx, item.ID)
		if err != nil {
			err = fmt.Errorf("failed to initialize read status: %w", err)
			if j.ResultChan != nil {
				j.ResultChan <- SaveItemsResult{Error: err}
			}
			return err
		}

		// 3.5. Save Embed metadata if present
		if params.Embed != nil {
			err = q.UpsertItemEmbed(ctx, store.UpsertItemEmbedParams{
				ItemID:   item.ID,
				Provider: params.Embed.Provider,
				EmbedUrl: params.Embed.EmbedURL,
				Width:    params.Embed.Width,
				Height:   params.Embed.Height,
			})
			if err != nil {
				err = fmt.Errorf("failed to upsert item embed: %w", err)
				if j.ResultChan != nil {
					j.ResultChan <- SaveItemsResult{Error: err}
				}
				return err
			}
		}

		// 4. Check Block Rules
		fullItem := store.FullItem{
			ID:          item.ID,
			Url:         item.Url,
			Title:       item.Title,
			Description: item.Description,
			PublishedAt: item.PublishedAt,
			Author:      item.Author,
			Guid:        item.Guid,
			Content:     item.Content,
			ImageUrl:    item.ImageUrl,
			Categories:  item.Categories,
		}
		extracted := urlParser.ExtractUserInfo(item.Url)
		var user, domain *string
		if extracted != nil {
			user = &extracted.User
			domain = &extracted.Domain
		}

		for _, rule := range blockRules {
			if store.ShouldBlockItem(fullItem, rule, user, domain) {
				err = q.CreateItemBlock(ctx, store.CreateItemBlockParams{
					ItemID: item.ID,
					RuleID: rule.ID,
				})
				if err != nil {
					err = fmt.Errorf("failed to create item block: %w", err)
					if j.ResultChan != nil {
						j.ResultChan <- SaveItemsResult{Error: err}
					}
					return err
				}
			}
		}

		newItems++
	}

	if j.ResultChan != nil {
		j.ResultChan <- SaveItemsResult{NewItemsCount: newItems}
	}
	return nil
}

// UpdateFeedJob represents a job to update feed metadata.
type UpdateFeedJob struct {
	Params store.UpdateFeedParams
}

// Execute performs the update operation.
func (j *UpdateFeedJob) Execute(ctx context.Context, q *store.Queries) error {
	_, err := q.UpdateFeed(ctx, j.Params)
	return err
}

// MarkFetchedJob represents a job to update only the last_fetched_at field.
type MarkFetchedJob struct {
	Params store.MarkFeedFetchedParams
}

// Execute performs the mark fetched operation.
func (j *MarkFetchedJob) Execute(ctx context.Context, q *store.Queries) error {
	return q.MarkFeedFetched(ctx, j.Params)
}

// CreateFeedJob represents a job to create a new feed.
type CreateFeedJob struct {
	Params store.CreateFeedParams
}

// Execute performs the create feed operation.
func (j *CreateFeedJob) Execute(ctx context.Context, q *store.Queries) error {
	_, err := q.CreateFeed(ctx, j.Params)
	return err
}

// UpsertFeedFetcherJob represents a job to upsert feed fetcher cache metadata.
type UpsertFeedFetcherJob struct {
	Params store.UpsertFeedFetcherParams
}

// Execute performs the upsert feed fetcher operation.
func (j *UpsertFeedFetcherJob) Execute(ctx context.Context, q *store.Queries) error {
	_, err := q.UpsertFeedFetcher(ctx, j.Params)
	return err
}

// DeleteFeedFetcherJob represents a job to delete feed fetcher cache metadata.
type DeleteFeedFetcherJob struct {
	FeedID string
}

// Execute performs the delete feed fetcher operation.
func (j *DeleteFeedFetcherJob) Execute(ctx context.Context, q *store.Queries) error {
	return q.DeleteFeedFetcher(ctx, j.FeedID)
}
