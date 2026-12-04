package main

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/hashicorp/go-retryablehttp"
	"github.com/mmcdole/gofeed"
	"github.com/nakatanakatana/feed-reader/internal/httpapi"
	"github.com/nakatanakatana/feed-reader/internal/telemetry"
	"github.com/nakatanakatana/feed-reader/store"
)

// UserAgent is the User-Agent header used for fetching feeds.
const UserAgent = "FeedFetcher/1.0"

// FeedFetcher defines the interface for fetching RSS/Atom feeds.
type FeedFetcher = httpapi.FeedFetcher

// GofeedFetcher is the implementation of FeedFetcher using the gofeed library.
type GofeedFetcher struct {
	client     *http.Client
	store      *store.Store
	writeQueue *WriteQueueService
}

// NewGofeedFetcher creates a new GofeedFetcher.
// When writeQueue is non-nil, feed_fetcher cache writes are enqueued through it
// to serialize SQLite writes with the rest of the background pipeline.
func NewGofeedFetcher(s *store.Store, writeQueue *WriteQueueService) *GofeedFetcher {
	retryClient := retryablehttp.NewClient()
	retryClient.RetryMax = 3
	retryClient.RetryWaitMin = 1 * time.Second
	retryClient.RetryWaitMax = 5 * time.Second
	retryClient.Logger = nil // Disable verbose logging by default

	client := retryClient.StandardClient()
	client.Transport = telemetry.NewHTTPTransport(&userAgentTransport{
		base: client.Transport,
		ua:   UserAgent,
	})

	return &GofeedFetcher{
		client:     client,
		store:      s,
		writeQueue: writeQueue,
	}
}

type userAgentTransport struct {
	base http.RoundTripper
	ua   string
}

func (t *userAgentTransport) RoundTrip(req *http.Request) (*http.Response, error) {
	// Clone the request to avoid mutating the original, as required by the
	// http.RoundTripper contract.
	req2 := req.Clone(req.Context())
	if req2.Header == nil {
		req2.Header = make(http.Header)
	}
	req2.Header.Set("User-Agent", t.ua)
	return t.base.RoundTrip(req2)
}

// ErrNotModified is returned when the feed has not been modified.
var ErrNotModified = fmt.Errorf("feed not modified")

// Fetch fetches the feed from the given URL.
func (f *GofeedFetcher) Fetch(ctx context.Context, feedID string, url string) (*gofeed.Feed, error) {
	var etag, lastModified string
	if feedID != "" {
		cache, err := f.store.GetFeedFetcher(ctx, feedID)
		if err == nil {
			if cache.Etag != nil {
				etag = *cache.Etag
			}
			if cache.LastModified != nil {
				lastModified = *cache.LastModified
			}
		}
	}

	req, err := http.NewRequestWithContext(ctx, "GET", url, nil)
	if err != nil {
		return nil, err
	}

	if etag != "" {
		req.Header.Set("If-None-Match", etag)
	}
	if lastModified != "" {
		req.Header.Set("If-Modified-Since", lastModified)
	}

	resp, err := f.client.Do(req)
	if err != nil {
		if feedID != "" {
			f.deleteFeedFetcher(ctx, feedID)
		}
		return nil, err
	}
	defer func() { _ = resp.Body.Close() }()

	if resp.StatusCode == http.StatusNotModified {
		return nil, ErrNotModified
	}

	if resp.StatusCode >= 500 {
		if feedID != "" {
			f.deleteFeedFetcher(ctx, feedID)
		}
		return nil, fmt.Errorf("server error: %d", resp.StatusCode)
	}

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("unexpected status code: %d", resp.StatusCode)
	}

	newEtag := resp.Header.Get("ETag")
	newLastModified := resp.Header.Get("Last-Modified")

	fp := gofeed.NewParser()
	feed, err := fp.Parse(resp.Body)
	if err != nil {
		return nil, err
	}

	// Update cache info after parsing succeeds so broken responses are not cached
	// and SQLite writes never block while holding an open HTTP response body.
	if feedID != "" && (newEtag != "" || newLastModified != "") {
		arg := store.UpsertFeedFetcherParams{
			FeedID: feedID,
		}
		if newEtag != "" {
			arg.Etag = &newEtag
		}
		if newLastModified != "" {
			arg.LastModified = &newLastModified
		}
		f.upsertFeedFetcher(ctx, arg)
	}

	for _, item := range feed.Items {
		if item.Description != "" {
			desc, err := ConvertHTMLToMarkdown(item.Description)
			if err == nil {
				item.Description = desc
			}
		}
		if item.Content != "" {
			content, err := ConvertHTMLToMarkdown(item.Content)
			if err == nil {
				item.Content = content
			}
		}
	}

	return feed, nil
}

func (f *GofeedFetcher) upsertFeedFetcher(ctx context.Context, arg store.UpsertFeedFetcherParams) {
	if f.writeQueue != nil {
		f.writeQueue.Submit(&UpsertFeedFetcherJob{Params: arg})
		return
	}
	_, _ = f.store.UpsertFeedFetcher(ctx, arg)
}

func (f *GofeedFetcher) deleteFeedFetcher(ctx context.Context, feedID string) {
	if f.writeQueue != nil {
		f.writeQueue.Submit(&DeleteFeedFetcherJob{FeedID: feedID})
		return
	}
	_ = f.store.DeleteFeedFetcher(ctx, feedID)
}
