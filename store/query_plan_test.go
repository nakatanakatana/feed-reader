package store

import (
	"context"
	"database/sql"
	"strings"
	"testing"

	"github.com/nakatanakatana/feed-reader/internal/primarydb"
	schema "github.com/nakatanakatana/feed-reader/sql"
	"gotest.tools/v3/assert"
)

func setupInternalStore(t *testing.T) *Store {
	t.Helper()
	db, err := primarydb.OpenDB(":memory:")
	assert.NilError(t, err)
	t.Cleanup(func() { _ = db.Close() })

	_, err = db.ExecContext(context.Background(), schema.Schema)
	assert.NilError(t, err)

	return NewStore(db)
}

func explainPlan(t *testing.T, db *sql.DB, query string, args ...any) string {
	t.Helper()
	rows, err := db.QueryContext(context.Background(), "EXPLAIN QUERY PLAN "+query, args...)
	assert.NilError(t, err)
	defer func() { _ = rows.Close() }()

	var lines []string
	for rows.Next() {
		var id, parent, notused int
		var detail string
		assert.NilError(t, rows.Scan(&id, &parent, &notused, &detail))
		lines = append(lines, detail)
	}
	assert.NilError(t, rows.Err())
	return strings.Join(lines, "\n")
}

func TestQueryPlans_OptimizedIndexesAndSearch(t *testing.T) {
	s := setupInternalStore(t)

	t.Run("ListItems uses SEARCH on idx_items_created_at_id", func(t *testing.T) {
		plan := explainPlan(t, s.DB, listItems, "2026-12-01T00:00:00Z", nil, nil, nil, nil, nil, 0, 100)
		assert.Assert(t, strings.Contains(plan, "SEARCH i USING INDEX idx_items_created_at_id"), "unexpected plan:\n%s", plan)
		assert.Assert(t, !strings.Contains(plan, "SCAN i"), "unexpected full scan:\n%s", plan)
	})

	t.Run("ListItemsByReadStatus uses SEARCH on idx_item_reads_is_read_item_created_at_item_id", func(t *testing.T) {
		plan := explainPlan(t, s.DB, listItemsByReadStatus, 0, "2026-12-01T00:00:00Z", nil, nil, nil, nil, 0, 100)
		assert.Assert(t, strings.Contains(plan, "SEARCH ir USING COVERING INDEX idx_item_reads_is_read_item_created_at_item_id"), "unexpected plan:\n%s", plan)
		assert.Assert(t, !strings.Contains(plan, "USE TEMP B-TREE"), "unexpected temp b-tree:\n%s", plan)
	})

	t.Run("CountTotalUnreadItems uses covering index without TEMP B-TREE", func(t *testing.T) {
		plan := explainPlan(t, s.DB, countTotalUnreadItems)
		assert.Assert(t, strings.Contains(plan, "COVERING INDEX"), "expected covering index:\n%s", plan)
		assert.Assert(t, !strings.Contains(plan, "USE TEMP B-TREE"), "unexpected temp b-tree:\n%s", plan)
	})

	t.Run("CountUnreadItemsPerTag uses covering indexes on item_reads and feed_items", func(t *testing.T) {
		plan := explainPlan(t, s.DB, countUnreadItemsPerTag)
		assert.Assert(t, strings.Contains(plan, "SEARCH ir USING COVERING INDEX"), "expected covering index on item_reads:\n%s", plan)
		assert.Assert(t, strings.Contains(plan, "SEARCH fi USING COVERING INDEX"), "expected covering index on feed_items:\n%s", plan)
	})

	t.Run("ListItemRead uses SEARCH on idx_item_reads_updated_at_item_id", func(t *testing.T) {
		plan := explainPlan(t, s.DB, listItemRead, nil, nil, "2026-12-01T00:00:00Z", 100)
		assert.Assert(t, strings.Contains(plan, "SEARCH item_reads USING INDEX idx_item_reads_updated_at_item_id"), "unexpected plan:\n%s", plan)
		assert.Assert(t, !strings.Contains(plan, "SCAN item_reads"), "unexpected full scan:\n%s", plan)
	})
}
