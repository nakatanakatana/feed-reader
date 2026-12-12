package main

import (
	"testing"

	"github.com/mmcdole/gofeed/v2"
	"gotest.tools/v3/assert"
)

func TestFetcherService_normalizeItem_Author(t *testing.T) {
	s := &FetcherService{}
	feedID := "test-feed-id"

	t.Run("use item.Authors[0].Name", func(t *testing.T) {
		item := &gofeed.Item{
			Authors: []gofeed.Person{
				{
					Name:  "John Doe",
					Email: "john@example.com",
				},
				{Name: "Second Author"},
			},
		}
		params := s.normalizeItem(feedID, item)
		assert.Assert(t, params.Author != nil)
		assert.Equal(t, *params.Author, "John Doe")
	})

	t.Run("use next non-empty author name when first author name is empty", func(t *testing.T) {
		item := &gofeed.Item{
			Authors: []gofeed.Person{
				{Name: "", Email: "anon@example.com"},
				{Name: "Jane Smith"},
			},
		}
		params := s.normalizeItem(feedID, item)
		assert.Assert(t, params.Author != nil)
		assert.Equal(t, *params.Author, "Jane Smith")
	})

	t.Run("empty item.Authors results in nil", func(t *testing.T) {
		item := &gofeed.Item{
			Authors: []gofeed.Person{},
		}
		params := s.normalizeItem(feedID, item)
		assert.Assert(t, params.Author == nil)
	})

	t.Run("item.Authors with only empty names results in nil", func(t *testing.T) {
		item := &gofeed.Item{
			Authors: []gofeed.Person{
				{Email: "jane@example.com"},
			},
		}
		params := s.normalizeItem(feedID, item)
		assert.Assert(t, params.Author == nil)
	})
}
