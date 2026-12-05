package store_test

import (
	"context"
	"database/sql"
	"errors"
	"testing"

	"github.com/google/uuid"
	"github.com/nakatanakatana/feed-reader/store"
	"gotest.tools/v3/assert"
)

func TestStore_ItemEmbeds(t *testing.T) {
	s := setupStore(t)
	ctx := context.Background()

	feedID := uuid.NewString()
	feedTitle := "Speaker Deck Feed"
	_, err := s.CreateFeed(ctx, store.CreateFeedParams{
		ID:    feedID,
		Url:   "https://speakerdeck.com/example.atom",
		Title: &feedTitle,
	})
	assert.NilError(t, err)

	t.Run("saves and retrieves item embed with dimensions", func(t *testing.T) {
		itemURL := "https://speakerdeck.com/example/my-talk"
		exists, err := s.ItemExistsByURL(ctx, itemURL)
		assert.NilError(t, err)
		assert.Equal(t, exists, false)

		title := "My Talk"
		width := int64(560)
		height := int64(314)
		err = s.SaveFetchedItem(ctx, store.SaveFetchedItemParams{
			FeedID: feedID,
			Url:    itemURL,
			Title:  &title,
			Embed: &store.ItemEmbedInput{
				Provider: "speakerdeck",
				EmbedURL: "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467",
				Width:    &width,
				Height:   &height,
			},
		})
		assert.NilError(t, err)

		exists, err = s.ItemExistsByURL(ctx, itemURL)
		assert.NilError(t, err)
		assert.Equal(t, exists, true)

		items, err := s.ListItems(ctx, store.StoreListItemsParams{FeedID: feedID, Limit: 10})
		assert.NilError(t, err)
		assert.Equal(t, len(items), 1)

		embed, err := s.GetItemEmbed(ctx, items[0].ID)
		assert.NilError(t, err)
		assert.Equal(t, embed.ItemID, items[0].ID)
		assert.Equal(t, embed.Provider, "speakerdeck")
		assert.Equal(t, embed.EmbedUrl, "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467")
		assert.Assert(t, embed.Width != nil)
		assert.Equal(t, *embed.Width, int64(560))
		assert.Assert(t, embed.Height != nil)
		assert.Equal(t, *embed.Height, int64(314))

		// Re-saving without embed preserves existing embed record
		err = s.SaveFetchedItem(ctx, store.SaveFetchedItemParams{
			FeedID: feedID,
			Url:    itemURL,
			Title:  &title,
		})
		assert.NilError(t, err)

		embedAfter, err := s.GetItemEmbed(ctx, items[0].ID)
		assert.NilError(t, err)
		assert.Equal(t, embedAfter.EmbedUrl, "https://speakerdeck.com/player/5e21cf20b1c7445aacfa3e574c290467")
	})

	t.Run("does not create embed when Embed is nil", func(t *testing.T) {
		title := "Plain Article"
		err := s.SaveFetchedItem(ctx, store.SaveFetchedItemParams{
			FeedID: feedID,
			Url:    "https://example.com/article",
			Title:  &title,
		})
		assert.NilError(t, err)

		items, err := s.ListItems(ctx, store.StoreListItemsParams{FeedID: feedID, Limit: 10})
		assert.NilError(t, err)
		var plainID string
		for _, it := range items {
			if it.Url == "https://example.com/article" {
				plainID = it.ID
				break
			}
		}
		assert.Assert(t, plainID != "")

		_, err = s.GetItemEmbed(ctx, plainID)
		assert.Assert(t, errors.Is(err, sql.ErrNoRows))
	})

	t.Run("cascades delete when item is deleted", func(t *testing.T) {
		title := "Cascade Talk"
		itemURL := "https://speakerdeck.com/example/cascade-talk"
		err := s.SaveFetchedItem(ctx, store.SaveFetchedItemParams{
			FeedID: feedID,
			Url:    itemURL,
			Title:  &title,
			Embed: &store.ItemEmbedInput{
				Provider: "speakerdeck",
				EmbedURL: "https://speakerdeck.com/player/22fe7ad589e24a3ab058e41337ff2573",
			},
		})
		assert.NilError(t, err)

		items, err := s.ListItems(ctx, store.StoreListItemsParams{FeedID: feedID, Limit: 10})
		assert.NilError(t, err)
		var itemID string
		for _, it := range items {
			if it.Url == itemURL {
				itemID = it.ID
				break
			}
		}
		assert.Assert(t, itemID != "")

		_, err = s.DB.ExecContext(ctx, "DELETE FROM items WHERE id = ?", itemID)
		assert.NilError(t, err)

		_, err = s.GetItemEmbed(ctx, itemID)
		assert.Assert(t, errors.Is(err, sql.ErrNoRows))
	})
}
