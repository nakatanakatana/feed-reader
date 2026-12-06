package schema

import (
	"context"
	"database/sql"
	"path/filepath"
	"testing"

	"gotest.tools/v3/assert"
	"gotest.tools/v3/assert/cmp"
	_ "modernc.org/sqlite"
)

func openTestSQLite(dbPath string) (*sql.DB, error) {
	return sql.Open("sqlite", dbPath)
}

func TestMigrate(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test.db")

	// 1. Initial migration
	initialSchema := `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT);`
	err := Migrate(ctx, dbPath, initialSchema, false)
	assert.NilError(t, err)

	// Verify table exists
	// We can just try to migrate again with the same schema, it should do nothing
	err = Migrate(ctx, dbPath, initialSchema, false)
	assert.NilError(t, err)

	// 2. Add a column
	updatedSchema := `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT);`
	err = Migrate(ctx, dbPath, updatedSchema, false)
	assert.NilError(t, err)

	// 3. Dry run with difference
	outOfSyncSchema := `CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, age INTEGER);`
	err = Migrate(ctx, dbPath, outOfSyncSchema, true)
	assert.Assert(t, err != nil)
	assert.Assert(t, cmp.Contains(err.Error(), "database schema is out of sync"))
	assert.Assert(t, cmp.Contains(err.Error(), "ADD COLUMN age"))

	// 4. Dry run with no difference
	err = Migrate(ctx, dbPath, updatedSchema, true)
	assert.NilError(t, err)

	// 5. Test with IF NOT EXISTS
	schemaWithIfNotExists := `CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, name TEXT, email TEXT);`
	err = Migrate(ctx, dbPath, schemaWithIfNotExists, false)
	assert.NilError(t, err)
}

func TestMigrate_BackfillItemReadsItemCreatedAt(t *testing.T) {
	ctx := context.Background()
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "legacy.db")

	// Simulate legacy schema before item_reads.item_created_at and covering indexes were introduced.
	legacySchema := `
CREATE TABLE feeds (
  id              TEXT PRIMARY KEY,
  url             TEXT NOT NULL UNIQUE,
  link            TEXT,
  title           TEXT,
  description     TEXT,
  lang            TEXT,
  image_url       TEXT,
  copyright       TEXT,
  feed_type       TEXT,
  feed_version    TEXT,
  created_at      TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now')),
  updated_at      TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now'))
);
CREATE TABLE items (
  id           TEXT PRIMARY KEY,
  url          TEXT NOT NULL UNIQUE,
  title        TEXT,
  description  TEXT,
  published_at TEXT,
  author       TEXT,
  guid         TEXT,
  content      TEXT,
  image_url    TEXT,
  categories   TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now')),
  updated_at   TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now'))
);
CREATE TABLE feed_items (
  feed_id    TEXT NOT NULL,
  item_id    TEXT NOT NULL,
  published_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now')),
  PRIMARY KEY (feed_id, item_id),
  FOREIGN KEY (feed_id) REFERENCES feeds(id) ON DELETE CASCADE,
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);
CREATE TABLE item_reads (
  item_id    TEXT NOT NULL,
  is_read    INTEGER NOT NULL DEFAULT 0,
  read_at    TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%FT%TZ', 'now')),
  PRIMARY KEY (item_id),
  FOREIGN KEY (item_id) REFERENCES items(id) ON DELETE CASCADE
);
CREATE INDEX idx_feed_items_item_id ON feed_items(item_id);
CREATE INDEX idx_item_reads_is_read ON item_reads(is_read);
CREATE TRIGGER trg_items_insert_item_reads
AFTER INSERT ON items
BEGIN
  INSERT INTO item_reads (item_id, is_read) VALUES (NEW.id, 0);
END;
`
	err := Migrate(ctx, dbPath, legacySchema, false)
	assert.NilError(t, err)

	db, err := openTestSQLite(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	_, err = db.ExecContext(ctx, `INSERT INTO items (id, url, created_at) VALUES ('item-1', 'https://example.com/1', '2026-01-02T03:04:05Z')`)
	assert.NilError(t, err)
	assert.NilError(t, db.Close())

	// Migrate to the current full schema.
	err = Migrate(ctx, dbPath, Schema, false)
	assert.NilError(t, err)

	// Re-running migration should be idempotent (dryRun passes).
	err = Migrate(ctx, dbPath, Schema, true)
	assert.NilError(t, err)

	db, err = openTestSQLite(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	var itemCreatedAt string
	err = db.QueryRowContext(ctx, `SELECT item_created_at FROM item_reads WHERE item_id = 'item-1'`).Scan(&itemCreatedAt)
	assert.NilError(t, err)
	assert.Equal(t, itemCreatedAt, "2026-01-02T03:04:05Z")

	// Verify newly inserted items also populate item_reads.item_created_at via triggers.
	_, err = db.ExecContext(ctx, `INSERT INTO items (id, url, created_at) VALUES ('item-2', 'https://example.com/2', '2026-02-03T04:05:06Z')`)
	assert.NilError(t, err)
	err = db.QueryRowContext(ctx, `SELECT item_created_at FROM item_reads WHERE item_id = 'item-2'`).Scan(&itemCreatedAt)
	assert.NilError(t, err)
	assert.Equal(t, itemCreatedAt, "2026-02-03T04:05:06Z")

	// Verify updating items.created_at propagates to item_reads.item_created_at.
	_, err = db.ExecContext(ctx, `UPDATE items SET created_at = '2026-03-04T05:06:07Z' WHERE id = 'item-2'`)
	assert.NilError(t, err)
	err = db.QueryRowContext(ctx, `SELECT item_created_at FROM item_reads WHERE item_id = 'item-2'`).Scan(&itemCreatedAt)
	assert.NilError(t, err)
	assert.Equal(t, itemCreatedAt, "2026-03-04T05:06:07Z")
}
