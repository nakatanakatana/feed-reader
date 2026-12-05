package primarydb_test

import (
	"bytes"
	"context"
	"database/sql"
	"fmt"
	"log/slog"
	"path/filepath"
	"strings"
	"sync"
	"testing"

	"github.com/nakatanakatana/feed-reader/internal/primarydb"
	"gotest.tools/v3/assert"
)

func TestOpenDBForeignKeysOnAllConnections(t *testing.T) {
	db, err := primarydb.OpenDB("file::memory:?cache=shared")
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	db.SetMaxOpenConns(5)

	var wg sync.WaitGroup
	errorsChan := make(chan error, 5)

	for i := 0; i < 5; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			tx, err := db.BeginTx(context.Background(), nil)
			if err != nil {
				errorsChan <- err
				return
			}
			defer func() { _ = tx.Rollback() }()

			var enabled int
			err = tx.QueryRowContext(context.Background(), "PRAGMA foreign_keys").Scan(&enabled)
			if err != nil {
				errorsChan <- err
				return
			}

			if enabled != 1 {
				errorsChan <- fmt.Errorf("foreign_keys is not enabled")
				return
			}
		}()
	}

	wg.Wait()
	close(errorsChan)

	for err := range errorsChan {
		assert.NilError(t, err)
	}
}

func TestOpenDBForeignKeysAfterCancel(t *testing.T) {
	db, err := primarydb.OpenDB("file::memory:?cache=shared")
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	_, err = db.Exec(`
		CREATE TABLE parents (id TEXT PRIMARY KEY);
		CREATE TABLE children (
			id TEXT PRIMARY KEY,
			parent_id TEXT,
			FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE
		);
	`)
	assert.NilError(t, err)

	db.SetMaxOpenConns(1)

	ctx, cancel := context.WithCancel(context.Background())
	tx, err := db.BeginTx(ctx, nil)
	assert.NilError(t, err)

	_, err = tx.ExecContext(ctx, "INSERT INTO parents (id) VALUES ('p1')")
	assert.NilError(t, err)

	cancel()

	_, err = tx.ExecContext(ctx, "INSERT INTO children (id, parent_id) VALUES ('c1', 'p1')")
	assert.ErrorIs(t, err, context.Canceled)

	_ = tx.Rollback()

	freshCtx := context.Background()
	var enabled int
	err = db.QueryRowContext(freshCtx, "PRAGMA foreign_keys").Scan(&enabled)
	assert.NilError(t, err)
	assert.Equal(t, enabled, 1, "foreign_keys should still be enabled after rollback/cancel")

	_, err = db.ExecContext(freshCtx, "INSERT INTO children (id, parent_id) VALUES ('c2', 'non-existent')")
	assert.Assert(t, err != nil, "Insert with invalid FK should fail")
}

func TestOpenDBForeignKeyCheckRecoversOrphanedRecord(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test_fk_check.db")

	rawDB, err := sql.Open("sqlite", dbPath)
	assert.NilError(t, err)
	_, err = rawDB.Exec(`
		PRAGMA foreign_keys = OFF;
		CREATE TABLE parents (id TEXT PRIMARY KEY);
		CREATE TABLE children (
			id TEXT PRIMARY KEY,
			parent_id TEXT,
			payload TEXT,
			FOREIGN KEY (parent_id) REFERENCES parents(id) ON DELETE CASCADE
		);
		INSERT INTO parents (id) VALUES ('p1');
		INSERT INTO children (id, parent_id, payload) VALUES
			('valid-child', 'p1', 'keep-payload'),
			('orphan-child', 'missing-parent', 'secret-payload');
	`)
	assert.NilError(t, err)
	assert.NilError(t, rawDB.Close())

	var logOutput bytes.Buffer
	originalLogger := slog.Default()
	slog.SetDefault(slog.New(slog.NewTextHandler(&logOutput, nil)))
	t.Cleanup(func() { slog.SetDefault(originalLogger) })

	db, err := primarydb.OpenDB(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	var count int
	err = db.QueryRow(`SELECT count(*) FROM children WHERE id = 'orphan-child'`).Scan(&count)
	assert.NilError(t, err)
	assert.Equal(t, count, 0)
	err = db.QueryRow(`SELECT count(*) FROM children WHERE id = 'valid-child'`).Scan(&count)
	assert.NilError(t, err)
	assert.Equal(t, count, 1)

	rows, err := db.Query("PRAGMA foreign_key_check")
	assert.NilError(t, err)
	defer func() { _ = rows.Close() }()
	assert.Assert(t, !rows.Next(), "foreign key violations should be repaired")

	logText := logOutput.String()
	assert.Assert(t, strings.Contains(logText, "orphan-child"))
	assert.Assert(t, strings.Contains(logText, "missing-parent"))
	assert.Assert(t, !strings.Contains(logText, "secret-payload"))
}

func TestOpenDBUsesImmediateTransactions(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test_txlock.db")

	db, err := primarydb.OpenDB(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	_, err = db.Exec(`CREATE TABLE items_lock_test (id TEXT PRIMARY KEY)`)
	assert.NilError(t, err)

	ctx := t.Context()

	// Start a read-write transaction and perform a SELECT first.
	// With BEGIN IMMEDIATE, the write lock is already acquired before the SELECT.
	// With BEGIN DEFERRED, a concurrent writer can commit here and cause
	// SQLITE_BUSY_SNAPSHOT (517) when tx1 upgrades to a write.
	tx1, err := db.BeginTx(ctx, nil)
	assert.NilError(t, err)
	defer func() { _ = tx1.Rollback() }()

	var count int
	err = tx1.QueryRowContext(ctx, `SELECT count(*) FROM items_lock_test`).Scan(&count)
	assert.NilError(t, err)

	// Attempt an immediate concurrent write on a separate connection with a tiny busy_timeout.
	otherDB, err := sql.Open("sqlite", dbPath+"?_pragma=busy_timeout(1)&_pragma=journal_mode(WAL)")
	assert.NilError(t, err)
	defer func() { _ = otherDB.Close() }()

	_, otherErr := otherDB.ExecContext(ctx, `INSERT INTO items_lock_test (id) VALUES ('from-other')`)
	assert.Assert(t, otherErr != nil, "expected concurrent write to be blocked while BEGIN IMMEDIATE tx is open")

	// tx1 should still be able to write and commit cleanly without SQLITE_BUSY_SNAPSHOT.
	_, err = tx1.ExecContext(ctx, `INSERT INTO items_lock_test (id) VALUES ('from-tx1')`)
	assert.NilError(t, err)
	assert.NilError(t, tx1.Commit())
}

func TestOpenDBUsesNormalSynchronousInWALMode(t *testing.T) {
	tmpDir := t.TempDir()
	dbPath := filepath.Join(tmpDir, "test_sync.db")

	db, err := primarydb.OpenDB(dbPath)
	assert.NilError(t, err)
	defer func() { _ = db.Close() }()

	var syncMode int
	err = db.QueryRowContext(t.Context(), "PRAGMA synchronous").Scan(&syncMode)
	assert.NilError(t, err)
	// SQLite PRAGMA synchronous: 0=OFF, 1=NORMAL, 2=FULL, 3=EXTRA
	assert.Equal(t, syncMode, 1, "expected synchronous=NORMAL (1) for WAL mode database")
}
