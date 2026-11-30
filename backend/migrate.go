package main

import (
	"context"
	"crypto/sha512"
	"embed"
	"encoding/hex"
	"fmt"
	"io/fs"
	"regexp"
	"sort"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

//go:embed migrations/*.sql
var migrationFS embed.FS

type migration struct {
	version     int64
	description string
	sql         string
}

var migrationName = regexp.MustCompile(`^(\d+)_(.+)\.sql$`)

// loadMigrations mirrors sqlx::migrate!: every embedded file must follow <version>_<description>.sql.
func loadMigrations() ([]migration, error) {
	entries, err := fs.ReadDir(migrationFS, "migrations")
	if err != nil {
		return nil, err
	}
	var migrations []migration
	for _, entry := range entries {
		match := migrationName.FindStringSubmatch(entry.Name())
		if match == nil {
			return nil, fmt.Errorf("invalid migration file name %q", entry.Name())
		}
		version, err := strconv.ParseInt(match[1], 10, 64)
		if err != nil {
			return nil, fmt.Errorf("invalid migration version in %q", entry.Name())
		}
		content, err := migrationFS.ReadFile("migrations/" + entry.Name())
		if err != nil {
			return nil, err
		}
		migrations = append(migrations, migration{version: version, description: match[2], sql: string(content)})
	}
	sort.Slice(migrations, func(i, j int) bool { return migrations[i].version < migrations[j].version })
	return migrations, nil
}

func checksum(sql string) []byte {
	digest := sha512.Sum384([]byte(sql))
	return digest[:]
}

// runMigrations tracks applied files in SQLx's own _sqlx_migrations table so the production database,
// migrated by the previous Rust service, continues where it left off instead of re-running old scripts.
func runMigrations(ctx context.Context, pool *pgxpool.Pool) error {
	migrations, err := loadMigrations()
	if err != nil {
		return err
	}
	_, err = pool.Exec(ctx, `CREATE TABLE IF NOT EXISTS _sqlx_migrations (
		version BIGINT PRIMARY KEY,
		description TEXT NOT NULL,
		installed_on TIMESTAMPTZ NOT NULL DEFAULT now(),
		success BOOLEAN NOT NULL,
		checksum BYTEA NOT NULL,
		execution_time BIGINT NOT NULL)`)
	if err != nil {
		return err
	}
	rows, err := pool.Query(ctx, "SELECT version, success, checksum FROM _sqlx_migrations")
	if err != nil {
		return err
	}
	type applied struct {
		version  int64
		success  bool
		checksum []byte
	}
	var appliedRows []applied
	for rows.Next() {
		var row applied
		if err := rows.Scan(&row.version, &row.success, &row.checksum); err != nil {
			rows.Close()
			return err
		}
		appliedRows = append(appliedRows, row)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	known := map[int64]migration{}
	for _, m := range migrations {
		known[m.version] = m
	}
	done := map[int64]bool{}
	for _, row := range appliedRows {
		local, found := known[row.version]
		if !found {
			return fmt.Errorf("migration %d was previously applied but is missing in the resolved migrations", row.version)
		}
		if !row.success {
			return fmt.Errorf("migration %d previously failed", row.version)
		}
		if hex.EncodeToString(row.checksum) != hex.EncodeToString(checksum(local.sql)) {
			return fmt.Errorf("migration %d was previously applied but has been modified in the source", row.version)
		}
		done[row.version] = true
	}
	for _, m := range migrations {
		if done[m.version] {
			continue
		}
		start := time.Now()
		err := pgx.BeginFunc(ctx, pool, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, m.sql); err != nil {
				return fmt.Errorf("migration %d: %w", m.version, err)
			}
			_, err := tx.Exec(ctx, `INSERT INTO _sqlx_migrations (version, description, installed_on, success, checksum, execution_time)
				VALUES ($1, $2, now(), TRUE, $3, $4)`, m.version, m.description, checksum(m.sql), time.Since(start).Nanoseconds())
			return err
		})
		if err != nil {
			return err
		}
		infof("applied migration %d_%s", m.version, m.description)
	}
	return nil
}
