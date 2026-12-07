package postgres

import (
	"context"
	"fmt"
	"io/fs"
	"regexp"
	"sort"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

var (
	migrationName = regexp.MustCompile(`^(\d{4})_[a-z0-9_]+\.sql$`)
	schemaName    = regexp.MustCompile(`^[a-z][a-z0-9_]*$`)
)

// Migrate applies the *.sql files of fsys in name order, each once.
//
// Files are named 0001_create_accounts.sql, 0002_... Applied versions are
// recorded in <schema>.schema_migrations. Several replicas may start at the
// same time (HPA, rolling update), so a PostgreSQL advisory lock makes them
// take turns: the first applies the files, the others then see them applied.
func Migrate(ctx context.Context, pool *pgxpool.Pool, schema string, fsys fs.FS) error {
	if !schemaName.MatchString(schema) {
		return fmt.Errorf("invalid schema name %q", schema)
	}
	files, err := migrationFiles(fsys)
	if err != nil {
		return err
	}

	conn, err := pool.Acquire(ctx)
	if err != nil {
		return err
	}
	defer conn.Release()

	// The lock belongs to this session, so the same connection must release it.
	if _, err := conn.Exec(ctx, `SELECT pg_advisory_lock(hashtext($1))`, "migrate:"+schema); err != nil {
		return fmt.Errorf("take migration lock: %w", err)
	}
	defer func() {
		_, _ = conn.Exec(context.WithoutCancel(ctx), `SELECT pg_advisory_unlock(hashtext($1))`, "migrate:"+schema)
	}()

	setup := fmt.Sprintf(`
		CREATE SCHEMA IF NOT EXISTS %[1]s;
		CREATE TABLE IF NOT EXISTS %[1]s.schema_migrations (
			version    text PRIMARY KEY,
			applied_at timestamptz NOT NULL DEFAULT now()
		);`, schema)
	if _, err := conn.Exec(ctx, setup); err != nil {
		return fmt.Errorf("prepare migrations table: %w", err)
	}

	applied := map[string]bool{}
	rows, err := conn.Query(ctx, fmt.Sprintf(`SELECT version FROM %s.schema_migrations`, schema))
	if err != nil {
		return err
	}
	versions, err := pgx.CollectRows(rows, pgx.RowTo[string])
	if err != nil {
		return err
	}
	for _, v := range versions {
		applied[v] = true
	}

	for _, name := range files {
		version := name[:4]
		if applied[version] {
			continue
		}
		body, err := fs.ReadFile(fsys, name)
		if err != nil {
			return err
		}
		err = pgx.BeginFunc(ctx, conn, func(tx pgx.Tx) error {
			if _, err := tx.Exec(ctx, string(body)); err != nil {
				return err
			}
			_, err := tx.Exec(ctx,
				fmt.Sprintf(`INSERT INTO %s.schema_migrations (version) VALUES ($1)`, schema), version)
			return err
		})
		if err != nil {
			return fmt.Errorf("migration %s: %w", name, err)
		}
	}
	return nil
}

func migrationFiles(fsys fs.FS) ([]string, error) {
	entries, err := fs.ReadDir(fsys, ".")
	if err != nil {
		return nil, err
	}
	var names []string
	seen := map[string]string{}
	for _, e := range entries {
		if e.IsDir() {
			continue
		}
		m := migrationName.FindStringSubmatch(e.Name())
		if m == nil {
			return nil, fmt.Errorf("bad migration file name %q, want 0001_name.sql", e.Name())
		}
		if other, dup := seen[m[1]]; dup {
			return nil, fmt.Errorf("migrations %s and %s share version %s", other, e.Name(), m[1])
		}
		seen[m[1]] = e.Name()
		names = append(names, e.Name())
	}
	sort.Strings(names)
	return names, nil
}
