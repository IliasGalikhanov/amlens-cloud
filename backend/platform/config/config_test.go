package config

import (
	"testing"
	"time"
)

func TestReaderDefaultsAndValues(t *testing.T) {
	r := NewReaderFrom(map[string]string{
		"NAME":    "  accounts ",
		"PORT":    "8081",
		"TIMEOUT": "3s",
		"EMPTY":   "   ",
	})

	if got := r.String("NAME", "x"); got != "accounts" {
		t.Fatalf("String = %q", got)
	}
	if got := r.String("EMPTY", "def"); got != "def" {
		t.Fatalf("empty value must fall back to default, got %q", got)
	}
	if got := r.Int("PORT", 0); got != 8081 {
		t.Fatalf("Int = %d", got)
	}
	if got := r.Duration("TIMEOUT", time.Second); got != 3*time.Second {
		t.Fatalf("Duration = %s", got)
	}
	if err := r.Err(); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
}

func TestReaderCollectsAllErrors(t *testing.T) {
	r := NewReaderFrom(map[string]string{"PORT": "abc", "TIMEOUT": "-1s"})
	r.Int("PORT", 0)
	r.Duration("TIMEOUT", time.Second)
	r.Required("DATABASE_URL")

	err := r.Err()
	if err == nil {
		t.Fatal("expected error")
	}
	for _, want := range []string{"PORT", "TIMEOUT", "DATABASE_URL"} {
		if !contains(err.Error(), want) {
			t.Errorf("error %q does not mention %s", err, want)
		}
	}
}

func TestLoadBaseDefaults(t *testing.T) {
	t.Setenv("HTTP_ADDR", "")
	t.Setenv("SERVICE_NAME", "")
	cfg, err := LoadBase("accounts")
	if err != nil {
		t.Fatal(err)
	}
	if cfg.ServiceName != "accounts" || cfg.HTTPAddr != ":8080" || cfg.ShutdownTimeout != 10*time.Second {
		t.Fatalf("unexpected defaults: %+v", cfg)
	}
}

func contains(s, sub string) bool {
	for i := 0; i+len(sub) <= len(s); i++ {
		if s[i:i+len(sub)] == sub {
			return true
		}
	}
	return false
}
