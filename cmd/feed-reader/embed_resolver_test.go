package main

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"sync/atomic"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/mmcdole/gofeed/v2"
	"github.com/nakatanakatana/feed-reader/store"
	"gotest.tools/v3/assert"
)

func TestSpeakerDeckEmbedProvider(t *testing.T) {
	t.Run("resolves valid speakerdeck presentation URL", func(t *testing.T) {
		var requestedURL string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			requestedURL = r.URL.Query().Get("url")
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"type":   "rich",
				"html":   `<iframe class="speakerdeck-iframe" frameborder="0" src="//speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467" title="Test Talk" allowfullscreen="true" width="560" height="314"></iframe>`,
				"width":  560,
				"height": 314,
			})
		}))
		defer srv.Close()

		provider := NewSpeakerDeckEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://speakerdeck.com/alice/my-talk?slide=3")
		assert.NilError(t, err)
		assert.Assert(t, got != nil)
		assert.Equal(t, requestedURL, "https://speakerdeck.com/alice/my-talk")
		assert.Equal(t, got.Provider, "speakerdeck")
		assert.Equal(t, got.EmbedURL, "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467")
		assert.Assert(t, got.Width != nil)
		assert.Equal(t, *got.Width, int64(560))
		assert.Assert(t, got.Height != nil)
		assert.Equal(t, *got.Height, int64(314))
	})

	t.Run("skips non-presentation URLs without making HTTP requests", func(t *testing.T) {
		var calls atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			calls.Add(1)
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		provider := NewSpeakerDeckEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		nonMatching := []string{
			"https://example.com/alice/my-talk",
			"https://speakerdeck.com/",
			"https://speakerdeck.com/alice",
			"https://speakerdeck.com/categories/programming",
			"https://speakerdeck.com/c/programming",
			"https://speakerdeck.com/p/featured",
			"https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
			"https://speakerdeck.com/signin/oauth",
			"ftp://speakerdeck.com/alice/my-talk",
		}

		for _, rawURL := range nonMatching {
			got, err := resolver.Resolve(context.Background(), rawURL)
			assert.NilError(t, err, "url=%s", rawURL)
			assert.Assert(t, got == nil, "expected nil for url=%s", rawURL)
		}
		assert.Equal(t, calls.Load(), int32(0))
	})

	t.Run("rejects iframe src outside speakerdeck player path", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"html": `<iframe src="https://evil.example/player/5e21cf20b1c7445aacfa3e574c290467"></iframe>`,
			})
		}))
		defer srv.Close()

		provider := NewSpeakerDeckEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://speakerdeck.com/alice/my-talk")
		assert.Assert(t, err != nil)
		assert.Assert(t, got == nil)
	})

	t.Run("returns error on non-2xx oEmbed response", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNotFound)
		}))
		defer srv.Close()

		provider := NewSpeakerDeckEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://speakerdeck.com/alice/missing-talk")
		assert.Assert(t, err != nil)
		assert.Assert(t, got == nil)
	})
}

func TestDocswellEmbedProvider(t *testing.T) {
	t.Run("resolves valid docswell presentation URL via iframe oEmbed", func(t *testing.T) {
		var requestedURL string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			requestedURL = r.URL.Query().Get("url")
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"type":   "rich",
				"html":   `<iframe src="https://www.docswell.com/slide/LK7J5V/embed" allowfullscreen="true" class="docswell-iframe" width="620" height="349"></iframe>`,
				"width":  620,
				"height": 349,
			})
		}))
		defer srv.Close()

		provider := NewDocswellEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell?utm_source=rss")
		assert.NilError(t, err)
		assert.Assert(t, got != nil)
		assert.Equal(t, requestedURL, "https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell")
		assert.Equal(t, got.Provider, "docswell")
		assert.Equal(t, got.EmbedURL, "https://www.docswell.com/slide/LK7J5V/embed")
		assert.Assert(t, got.Width != nil)
		assert.Equal(t, *got.Width, int64(620))
		assert.Assert(t, got.Height != nil)
		assert.Equal(t, *got.Height, int64(349))
	})

	t.Run("resolves docswell oEmbed returning script data-src", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"type":   "rich",
				"html":   `<script async class="docswell-embed" src="https://www.docswell.com/assets/libs/docswell-embed/docswell-embed.min.js" data-src="https://www.docswell.com/slide/5N1Y47/embed" data-aspect="0.5625"></script>`,
				"width":  620,
				"height": 349,
			})
		}))
		defer srv.Close()

		provider := NewDocswellEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://docswell.com/s/alice/5N1Y47-my-slide")
		assert.NilError(t, err)
		assert.Assert(t, got != nil)
		assert.Equal(t, got.Provider, "docswell")
		assert.Equal(t, got.EmbedURL, "https://www.docswell.com/slide/5N1Y47/embed")
	})

	t.Run("skips non-presentation docswell URLs without making HTTP requests", func(t *testing.T) {
		var calls atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			calls.Add(1)
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		provider := NewDocswellEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		nonMatching := []string{
			"https://example.com/s/ku-suke/LK7J5V-hello-docswell",
			"https://www.docswell.com/",
			"https://www.docswell.com/s/ku-suke",
			"https://www.docswell.com/slide/LK7J5V/embed",
			"https://www.docswell.com/categories/programming",
			"ftp://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell",
		}

		for _, rawURL := range nonMatching {
			got, err := resolver.Resolve(context.Background(), rawURL)
			assert.NilError(t, err, "url=%s", rawURL)
			assert.Assert(t, got == nil, "expected nil for url=%s", rawURL)
		}
		assert.Equal(t, calls.Load(), int32(0))
	})

	t.Run("rejects embed src outside docswell slide embed path", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "application/json")
			_ = json.NewEncoder(w).Encode(map[string]any{
				"html": `<iframe src="https://evil.example/slide/LK7J5V/embed"></iframe>`,
			})
		}))
		defer srv.Close()

		provider := NewDocswellEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://www.docswell.com/s/ku-suke/LK7J5V-hello-docswell")
		assert.Assert(t, err != nil)
		assert.Assert(t, got == nil)
	})

	t.Run("returns error on non-2xx oEmbed response", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusNotFound)
		}))
		defer srv.Close()

		provider := NewDocswellEmbedProviderWithEndpoint(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://www.docswell.com/s/ku-suke/LK7J5V-missing")
		assert.Assert(t, err != nil)
		assert.Assert(t, got == nil)
	})
}

func TestGoogleSlidesEmbedProvider(t *testing.T) {
	t.Run("resolves public standard sharing URLs", func(t *testing.T) {
		var requestedPaths []string
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			requestedPaths = append(requestedPaths, r.URL.Path)
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		provider := NewGoogleSlidesEmbedProviderWithBaseURL(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		cases := []struct {
			input    string
			expected string
		}{
			{
				input:    "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit?usp=sharing#slide=id.p",
				expected: "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed",
			},
			{
				input:    "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/present",
				expected: "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed",
			},
			{
				input:    "https://docs.google.com/presentation/u/0/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/view",
				expected: "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed",
			},
			{
				input:    "https://docs.google.com/presentation/d/e/2PACX-1vTestPublishedId_123/pub?start=false&loop=false",
				expected: "https://docs.google.com/presentation/d/e/2PACX-1vTestPublishedId_123/embed",
			},
			{
				input:    "https://docs.google.com/presentation/d/e/2PACX-1vTestPublishedId_123/pubembed",
				expected: "https://docs.google.com/presentation/d/e/2PACX-1vTestPublishedId_123/embed",
			},
		}

		for _, tc := range cases {
			got, err := resolver.Resolve(context.Background(), tc.input)
			assert.NilError(t, err, "input=%s", tc.input)
			assert.Assert(t, got != nil, "input=%s", tc.input)
			assert.Equal(t, got.Provider, "google_slides")
			assert.Equal(t, got.EmbedURL, tc.expected)
			assert.Assert(t, got.Width == nil)
			assert.Assert(t, got.Height == nil)
		}
		assert.Equal(t, len(requestedPaths), len(cases))
		assert.Equal(t, requestedPaths[0], "/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed")
		assert.Equal(t, requestedPaths[3], "/presentation/d/e/2PACX-1vTestPublishedId_123/embed")
	})

	t.Run("skips non-presentation URLs without making HTTP requests", func(t *testing.T) {
		var calls atomic.Int32
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			calls.Add(1)
			w.WriteHeader(http.StatusOK)
		}))
		defer srv.Close()

		provider := NewGoogleSlidesEmbedProviderWithBaseURL(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		nonMatching := []string{
			"https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit",
			"https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOp/edit",
			"https://docs.google.com/presentation/",
			"https://docs.google.com/presentation/u/0/",
			"https://docs.google.com/presentation/d/e/pub",
			"https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/copy",
			"https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/export/pdf",
			"ftp://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOp/edit",
		}

		for _, rawURL := range nonMatching {
			got, err := resolver.Resolve(context.Background(), rawURL)
			assert.NilError(t, err, "url=%s", rawURL)
			assert.Assert(t, got == nil, "expected nil for url=%s", rawURL)
		}
		assert.Equal(t, calls.Load(), int32(0))
	})

	t.Run("skips private slides redirecting to external login host", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "https://accounts.google.com/ServiceLogin?continue=...", http.StatusFound)
		}))
		defer srv.Close()

		provider := NewGoogleSlidesEmbedProviderWithBaseURL(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://docs.google.com/presentation/d/1PrivateSlideId/edit")
		assert.NilError(t, err)
		assert.Assert(t, got == nil)
	})

	t.Run("skips slides returning 401, 403, or 404", func(t *testing.T) {
		for _, status := range []int{http.StatusUnauthorized, http.StatusForbidden, http.StatusNotFound} {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.WriteHeader(status)
			}))
			provider := NewGoogleSlidesEmbedProviderWithBaseURL(srv.URL)
			resolver := NewRegistryEmbedResolver(srv.Client(), provider)

			got, err := resolver.Resolve(context.Background(), "https://docs.google.com/presentation/d/1DeniedSlideId/edit")
			srv.Close()
			assert.NilError(t, err, "status=%d", status)
			assert.Assert(t, got == nil, "status=%d", status)
		}
	})

	t.Run("skips slides sending X-Frame-Options deny or sameorigin", func(t *testing.T) {
		for _, xfo := range []string{"DENY", "SAMEORIGIN"} {
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("X-Frame-Options", xfo)
				w.WriteHeader(http.StatusOK)
			}))
			provider := NewGoogleSlidesEmbedProviderWithBaseURL(srv.URL)
			resolver := NewRegistryEmbedResolver(srv.Client(), provider)

			got, err := resolver.Resolve(context.Background(), "https://docs.google.com/presentation/d/1BlockedSlideId/edit")
			srv.Close()
			assert.NilError(t, err, "xfo=%s", xfo)
			assert.Assert(t, got == nil, "xfo=%s", xfo)
		}
	})

	t.Run("returns error on 5xx server failure during visibility check", func(t *testing.T) {
		srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
			w.WriteHeader(http.StatusInternalServerError)
		}))
		defer srv.Close()

		provider := NewGoogleSlidesEmbedProviderWithBaseURL(srv.URL)
		resolver := NewRegistryEmbedResolver(srv.Client(), provider)

		got, err := resolver.Resolve(context.Background(), "https://docs.google.com/presentation/d/1TransientErrorId/edit")
		assert.Assert(t, err != nil)
		assert.Assert(t, got == nil)
	})
}

func TestNewDefaultEmbedResolver(t *testing.T) {
	resolver := NewDefaultEmbedResolver()
	names := make([]string, 0, len(resolver.providers))
	for _, p := range resolver.providers {
		names = append(names, p.Name())
	}
	assert.DeepEqual(t, names, []string{"speakerdeck", "docswell", "google_slides"})
}

type stubEmbedResolver struct {
	fn    func(ctx context.Context, itemURL string) (*store.ItemEmbedInput, error)
	calls atomic.Int32
}

func (s *stubEmbedResolver) Resolve(ctx context.Context, itemURL string) (*store.ItemEmbedInput, error) {
	s.calls.Add(1)
	if s.fn != nil {
		return s.fn(ctx, itemURL)
	}
	return nil, nil
}

type stubFeedFetcher struct {
	feed *gofeed.Feed
}

func (f *stubFeedFetcher) Fetch(_ context.Context, _ string, _ string) (*gofeed.Feed, error) {
	return f.feed, nil
}

func TestFetcherService_ResolvesEmbedsForNewItemsOnly(t *testing.T) {
	_, db := setupTestDB(t)
	s := store.NewStore(db)
	ctx := context.Background()
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))

	feedID := uuid.NewString()
	feedTitle := "Tech Slides"
	_, err := s.CreateFeed(ctx, store.CreateFeedParams{
		ID:    feedID,
		Url:   "https://example.com/slides.xml",
		Title: &feedTitle,
	})
	assert.NilError(t, err)

	wq := NewWriteQueueService(s, WriteQueueConfig{
		MaxBatchSize:  10,
		FlushInterval: 10 * time.Millisecond,
	}, logger)
	wqCtx, wqCancel := context.WithCancel(ctx)
	wqDone := make(chan struct{})
	go func() {
		defer close(wqDone)
		wq.Start(wqCtx)
	}()
	defer func() {
		wq.Stop()
		<-wqDone
		wqCancel()
	}()

	width := int64(560)
	height := int64(314)
	resolver := &stubEmbedResolver{
		fn: func(_ context.Context, itemURL string) (*store.ItemEmbedInput, error) {
			if itemURL == "https://speakerdeck.com/alice/good-talk" {
				return &store.ItemEmbedInput{
					Provider: "speakerdeck",
					EmbedURL: "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
					Width:    &width,
					Height:   &height,
				}, nil
			}
			if itemURL == "https://speakerdeck.com/alice/broken-talk" {
				return nil, errors.New("oembed unavailable")
			}
			return nil, nil
		},
	}

	stubFetcher := &stubFeedFetcher{
		feed: &gofeed.Feed{
			Title: "Tech Slides",
			Items: []gofeed.Item{
				{
					Title: "Good Talk",
					Link:  "https://speakerdeck.com/alice/good-talk",
					ID:    "good-talk",
				},
				{
					Title: "Broken Talk",
					Link:  "https://speakerdeck.com/alice/broken-talk",
					ID:    "broken-talk",
				},
			},
		},
	}

	pool := NewWorkerPool(2)
	svc := NewFetcherService(s, stubFetcher, pool, wq, logger, 30*time.Minute).
		WithEmbedResolver(resolver)

	// First sync: both items are new, resolver runs for both; broken-talk still saves without embed
	results, err := svc.FetchFeedsByIDsSync(ctx, []string{feedID})
	assert.NilError(t, err)
	assert.Equal(t, len(results), 1)
	assert.Equal(t, results[0].Success, true)
	assert.Equal(t, resolver.calls.Load(), int32(2))

	items, err := s.ListItems(ctx, store.StoreListItemsParams{FeedID: feedID, Limit: 10})
	assert.NilError(t, err)
	assert.Equal(t, len(items), 2)

	var goodID string
	for _, it := range items {
		if it.Url == "https://speakerdeck.com/alice/good-talk" {
			goodID = it.ID
		}
	}
	assert.Assert(t, goodID != "")

	embed, err := s.GetItemEmbed(ctx, goodID)
	assert.NilError(t, err)
	assert.Equal(t, embed.Provider, "speakerdeck")
	assert.Equal(t, embed.EmbedUrl, "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467")

	// Second sync: both items already exist, resolver must not be called again
	_, err = svc.FetchFeedsByIDsSync(ctx, []string{feedID})
	assert.NilError(t, err)
	assert.Equal(t, resolver.calls.Load(), int32(2))
}
