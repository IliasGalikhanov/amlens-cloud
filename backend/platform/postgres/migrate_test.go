package postgres

import (
	"testing"
	"testing/fstest"
)

func TestMigrationFilesSortedAndValidated(t *testing.T) {
	got, err := migrationFiles(fstest.MapFS{
		"0002_add_index.sql":    {Data: []byte("x")},
		"0001_create_table.sql": {Data: []byte("x")},
	})
	if err != nil {
		t.Fatal(err)
	}
	if len(got) != 2 || got[0] != "0001_create_table.sql" {
		t.Fatalf("order: %v", got)
	}

	if _, err := migrationFiles(fstest.MapFS{"create.sql": {}}); err == nil {
		t.Fatal("bad name accepted")
	}
	if _, err := migrationFiles(fstest.MapFS{"0001_a.sql": {}, "0001_b.sql": {}}); err == nil {
		t.Fatal("duplicate version accepted")
	}
}
