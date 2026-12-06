package store

import (
	"context"
	"path/filepath"
	"testing"

	"github.com/nakatanakatana/feed-reader/internal/primarydb"
	schema "github.com/nakatanakatana/feed-reader/sql"
	"gotest.tools/v3/assert"
)

func TestStore_UnreadCountCache(t *testing.T) {
	s := setupInternalStore(t)
	ctx := context.Background()

	_, err := s.CreateTag(ctx, CreateTagParams{ID: "tag-1", Name: "Tech"})
	assert.NilError(t, err)
	_, err = s.CreateFeed(ctx, CreateFeedParams{ID: "feed-1", Url: "https://example.com/feed1"})
	assert.NilError(t, err)
	assert.NilError(t, s.CreateFeedTag(ctx, CreateFeedTagParams{FeedID: "feed-1", TagID: "tag-1"}))

	_, err = s.CreateItem(ctx, CreateItemParams{ID: "item-1", Url: "https://example.com/item1"})
	assert.NilError(t, err)
	assert.NilError(t, s.CreateFeedItem(ctx, CreateFeedItemParams{FeedID: "feed-1", ItemID: "item-1"}))

	t.Run("caches unread summary across ListTags and CountTotalUnreadItems", func(t *testing.T) {
		loadsBefore := s.unreadCacheLoads.Load()

		tags, err := s.ListTags(ctx, ListTagsParams{})
		assert.NilError(t, err)
		assert.Equal(t, len(tags), 1)
		assert.Equal(t, tags[0].UnreadCount, int64(1))

		total, err := s.CountTotalUnreadItems(ctx)
		assert.NilError(t, err)
		assert.Equal(t, total, int64(1))

		tags2, err := s.ListTags(ctx, ListTagsParams{})
		assert.NilError(t, err)
		assert.Equal(t, tags2[0].UnreadCount, int64(1))

		// Should have loaded from DB only once across all three calls.
		assert.Equal(t, s.unreadCacheLoads.Load()-loadsBefore, uint64(1))
	})

	t.Run("invalidates cache on SetItemRead (QueryRow RETURNING)", func(t *testing.T) {
		_, err := s.SetItemRead(ctx, SetItemReadParams{ItemID: "item-1", IsRead: 1})
		assert.NilError(t, err)

		total, err := s.CountTotalUnreadItems(ctx)
		assert.NilError(t, err)
		assert.Equal(t, total, int64(0))

		tags, err := s.ListTags(ctx, ListTagsParams{})
		assert.NilError(t, err)
		assert.Equal(t, tags[0].UnreadCount, int64(0))
	})

	t.Run("invalidates cache on WithTransaction (SaveFetchedItem)", func(t *testing.T) {
		err := s.SaveFetchedItem(ctx, SaveFetchedItemParams{
			FeedID: "feed-1",
			Url:    "https://example.com/item2",
		})
		assert.NilError(t, err)

		total, err := s.CountTotalUnreadItems(ctx)
		assert.NilError(t, err)
		assert.Equal(t, total, int64(1))

		tags, err := s.ListTags(ctx, ListTagsParams{})
		assert.NilError(t, err)
		assert.Equal(t, tags[0].UnreadCount, int64(1))
	})

	t.Run("invalidates cache on ExecContext (CreateItemBlock)", func(t *testing.T) {
		_, err := s.CreateItemBlockRule(ctx, CreateItemBlockRuleParams{
			ID:        "rule-1",
			RuleType:  "keyword",
			RuleValue: "spam",
			Domain:    "",
		})
		assert.NilError(t, err)

		// Find the newly created item id
		items, err := s.ListItems(ctx, StoreListItemsParams{IsRead: int64(0), Limit: 10})
		assert.NilError(t, err)
		assert.Equal(t, len(items), 1)

		assert.NilError(t, s.CreateItemBlock(ctx, CreateItemBlockParams{
			ItemID: items[0].ID,
			RuleID: "rule-1",
		}))

		total, err := s.CountTotalUnreadItems(ctx)
		assert.NilError(t, err)
		assert.Equal(t, total, int64(0))
	})
}

func TestStore_UnreadCountCache_ExternalConnectionInvalidation(t *testing.T) {
	ctx := context.Background()
	dbPath := filepath.Join(t.TempDir(), "shared.db")

	db1, err := primarydb.OpenDB(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db1.Close() }()
	_, err = db1.ExecContext(ctx, schema.Schema)
	assert.NilError(t, err)

	db2, err := primarydb.OpenDB(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db2.Close() }()

	s1 := NewStore(db1)
	s2 := NewStore(db2)

	_, err = s1.CreateTag(ctx, CreateTagParams{ID: "tag-1", Name: "Tech"})
	assert.NilError(t, err)
	_, err = s1.CreateFeed(ctx, CreateFeedParams{ID: "feed-1", Url: "https://example.com/feed1"})
	assert.NilError(t, err)
	assert.NilError(t, s1.CreateFeedTag(ctx, CreateFeedTagParams{FeedID: "feed-1", TagID: "tag-1"}))
	_, err = s1.CreateItem(ctx, CreateItemParams{ID: "item-1", Url: "https://example.com/item1"})
	assert.NilError(t, err)
	assert.NilError(t, s1.CreateFeedItem(ctx, CreateFeedItemParams{FeedID: "feed-1", ItemID: "item-1"}))

	// Populate cache on s2
	total, err := s2.CountTotalUnreadItems(ctx)
	assert.NilError(t, err)
	assert.Equal(t, total, int64(1))

	// Mutate via separate connection s1
	_, err = s1.SetItemRead(ctx, SetItemReadParams{ItemID: "item-1", IsRead: 1})
	assert.NilError(t, err)

	// s2 must observe the external change via PRAGMA data_version
	total, err = s2.CountTotalUnreadItems(ctx)
	assert.NilError(t, err)
	assert.Equal(t, total, int64(0))
}
