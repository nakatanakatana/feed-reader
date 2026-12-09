package readonlydb

import (
	"context"
	"database/sql"
	"fmt"

	_ "github.com/ncruces/go-sqlite3/driver"
)

func OpenReadOnlyDB(dsn string, maxOpenConnections int) (*sql.DB, error) {
	if maxOpenConnections <= 0 {
		return nil, fmt.Errorf("readonly max open connections must be positive")
	}
	db, err := sql.Open("sqlite3", dsn)
	if err != nil {
		return nil, fmt.Errorf("open readonly database: %w", err)
	}
	db.SetMaxOpenConns(maxOpenConnections)
	db.SetMaxIdleConns(maxOpenConnections)
	return db, nil
}

func VerifyReadOnlyDB(db *sql.DB) error {
	return VerifyReadOnlyDBContext(context.Background(), db)
}

func VerifyReadOnlyDBContext(ctx context.Context, db *sql.DB) error {
	var schemaVersion int
	if err := db.QueryRowContext(ctx, "PRAGMA schema_version").Scan(&schemaVersion); err != nil {
		return fmt.Errorf("verify readonly database: %w", err)
	}
	return nil
}
