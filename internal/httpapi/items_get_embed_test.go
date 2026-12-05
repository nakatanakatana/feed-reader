package httpapi_test

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/nakatanakatana/feed-reader/gen/openapi"
	"github.com/nakatanakatana/feed-reader/internal/httpapi"
	"github.com/nakatanakatana/feed-reader/store"
	"gotest.tools/v3/assert"
)

func TestItemsGet_WithAndWithoutEmbed(t *testing.T) {
	ctx := context.Background()
	s := setupTestDB(t)

	_, err := s.CreateFeed(ctx, store.CreateFeedParams{
		ID:  "feed-1",
		Url: "https://example.com/feed.xml",
	})
	assert.NilError(t, err)

	title1 := "Slide Talk"
	width := int64(560)
	height := int64(314)
	err = s.SaveFetchedItem(ctx, store.SaveFetchedItemParams{
		FeedID: "feed-1",
		Url:    "https://speakerdeck.com/alice/slide-talk",
		Title:  &title1,
		Embed: &store.ItemEmbedInput{
			Provider: "speakerdeck",
			EmbedURL: "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
			Width:    &width,
			Height:   &height,
		},
	})
	assert.NilError(t, err)

	title2 := "Plain Post"
	err = s.SaveFetchedItem(ctx, store.SaveFetchedItemParams{
		FeedID: "feed-1",
		Url:    "https://example.com/post",
		Title:  &title2,
	})
	assert.NilError(t, err)

	items, err := s.ListItems(ctx, store.StoreListItemsParams{FeedID: "feed-1", Limit: 10})
	assert.NilError(t, err)
	assert.Equal(t, len(items), 2)

	var slideItemID, plainItemID string
	for _, it := range items {
		switch it.Url {
		case "https://speakerdeck.com/alice/slide-talk":
			slideItemID = it.ID
		case "https://example.com/post":
			plainItemID = it.ID
		}
	}

	handler := openapi.HandlerFromMuxWithBaseURL(
		openapi.NewStrictHandler(httpapi.NewStrictHandler(httpapi.Dependencies{Store: s}), nil),
		http.NewServeMux(),
		"/api/v2",
	)

	t.Run("returns embed when present", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/v2/items/"+slideItemID, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assert.Equal(t, rec.Code, http.StatusOK, rec.Body.String())

		var body openapi.GetItemResponse
		err := json.Unmarshal(rec.Body.Bytes(), &body)
		assert.NilError(t, err)
		assert.Assert(t, body.Item != nil)
		assert.Assert(t, body.Item.Embed != nil)
		assert.Equal(t, body.Item.Embed.Provider, "speakerdeck")
		assert.Equal(t, body.Item.Embed.EmbedUrl, "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467")
		assert.Assert(t, body.Item.Embed.Width != nil)
		assert.Equal(t, *body.Item.Embed.Width, int32(560))
		assert.Assert(t, body.Item.Embed.Height != nil)
		assert.Equal(t, *body.Item.Embed.Height, int32(314))
	})

	t.Run("omits embed when absent", func(t *testing.T) {
		req := httptest.NewRequest(http.MethodGet, "/api/v2/items/"+plainItemID, nil)
		rec := httptest.NewRecorder()
		handler.ServeHTTP(rec, req)

		assert.Equal(t, rec.Code, http.StatusOK, rec.Body.String())

		var body openapi.GetItemResponse
		err := json.Unmarshal(rec.Body.Bytes(), &body)
		assert.NilError(t, err)
		assert.Assert(t, body.Item != nil)
		assert.Assert(t, body.Item.Embed == nil)
	})
}
