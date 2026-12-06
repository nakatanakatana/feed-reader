package store

import (
	"context"
	"database/sql"
	"strings"
)

// RetryingDB is a wrapper around DBTX that retries operations on SQLite busy errors.
type RetryingDB struct {
	db      DBTX
	onWrite func()
}

// NewRetryingDB creates a new RetryingDB wrapper.
func NewRetryingDB(db DBTX) *RetryingDB {
	return &RetryingDB{db: db}
}

// NewRetryingDBWithWriteHook creates a new RetryingDB wrapper that invokes onWrite
// after executing write queries.
func NewRetryingDBWithWriteHook(db DBTX, onWrite func()) *RetryingDB {
	return &RetryingDB{db: db, onWrite: onWrite}
}

func (r *RetryingDB) notifyWrite() {
	if r.onWrite != nil {
		r.onWrite()
	}
}

// ExecContext wraps ExecContext with retry logic.
func (r *RetryingDB) ExecContext(ctx context.Context, query string, args ...any) (sql.Result, error) {
	var res sql.Result
	err := WithRetry(ctx, func() error {
		var err error
		res, err = r.db.ExecContext(ctx, query, args...)
		return err
	})
	if err == nil {
		r.notifyWrite()
	}
	return res, err
}

// PrepareContext wraps PrepareContext with retry logic.
func (r *RetryingDB) PrepareContext(ctx context.Context, query string) (*sql.Stmt, error) {
	var stmt *sql.Stmt
	err := WithRetry(ctx, func() error {
		var err error
		stmt, err = r.db.PrepareContext(ctx, query)
		return err
	})
	return stmt, err
}

// QueryContext wraps QueryContext with retry logic.
func (r *RetryingDB) QueryContext(ctx context.Context, query string, args ...any) (*sql.Rows, error) {
	var rows *sql.Rows
	err := WithRetry(ctx, func() error {
		var err error
		rows, err = r.db.QueryContext(ctx, query, args...)
		return err
	})
	if err == nil && isWriteQuery(query) {
		r.notifyWrite()
	}
	return rows, err
}

// QueryRowContext wraps QueryRowContext with retry logic.
func (r *RetryingDB) QueryRowContext(ctx context.Context, query string, args ...any) *sql.Row {
	row := r.db.QueryRowContext(ctx, query, args...)
	if isWriteQuery(query) {
		r.notifyWrite()
	}
	return row
}

func isWriteQuery(query string) bool {
	s := query
	for {
		s = strings.TrimLeft(s, " \t\r\n")
		if strings.HasPrefix(s, "--") {
			if idx := strings.IndexByte(s, '\n'); idx >= 0 {
				s = s[idx+1:]
				continue
			}
			return false
		}
		if strings.HasPrefix(s, "/*") {
			if idx := strings.Index(s, "*/"); idx >= 0 {
				s = s[idx+2:]
				continue
			}
			return false
		}
		break
	}
	if s == "" {
		return false
	}
	fields := strings.Fields(s)
	if len(fields) == 0 {
		return false
	}
	switch strings.ToUpper(fields[0]) {
	case "SELECT", "PRAGMA", "EXPLAIN":
		return false
	case "WITH":
		upper := strings.ToUpper(s)
		return strings.Contains(upper, "INSERT") || strings.Contains(upper, "UPDATE") || strings.Contains(upper, "DELETE")
	default:
		return true
	}
}
