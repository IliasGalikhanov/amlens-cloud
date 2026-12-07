// Package config reads service settings from environment variables.
//
// In Kubernetes the values come from a ConfigMap (plain settings) and a
// Secret (passwords, keys). Nothing secret is ever hard-coded.
package config

import (
	"fmt"
	"os"
	"strconv"
	"strings"
	"time"
)

// Base holds the settings every service needs.
type Base struct {
	ServiceName     string
	HTTPAddr        string
	LogLevel        string
	ShutdownTimeout time.Duration
}

// LoadBase reads the common settings. serviceName is used as a default
// for SERVICE_NAME so logs are labelled even without extra configuration.
func LoadBase(serviceName string) (Base, error) {
	r := NewReader()
	cfg := Base{
		ServiceName:     r.String("SERVICE_NAME", serviceName),
		HTTPAddr:        r.String("HTTP_ADDR", ":8080"),
		LogLevel:        r.String("LOG_LEVEL", "info"),
		ShutdownTimeout: r.Duration("SHUTDOWN_TIMEOUT", 10*time.Second),
	}
	return cfg, r.Err()
}

// Reader collects every parsing error instead of stopping at the first one,
// so a misconfigured pod reports all of its problems in one log line.
type Reader struct {
	lookup func(string) (string, bool)
	errs   []string
}

// NewReader reads from the process environment.
func NewReader() *Reader { return &Reader{lookup: os.LookupEnv} }

// NewReaderFrom reads from a map; used in tests.
func NewReaderFrom(values map[string]string) *Reader {
	return &Reader{lookup: func(k string) (string, bool) {
		v, ok := values[k]
		return v, ok
	}}
}

func (r *Reader) value(key string) (string, bool) {
	v, ok := r.lookup(key)
	v = strings.TrimSpace(v)
	return v, ok && v != ""
}

// String returns the variable or def when it is unset or empty.
func (r *Reader) String(key, def string) string {
	if v, ok := r.value(key); ok {
		return v
	}
	return def
}

// Required returns the variable and records an error when it is missing.
func (r *Reader) Required(key string) string {
	v, ok := r.value(key)
	if !ok {
		r.errs = append(r.errs, key+" is required")
	}
	return v
}

// Int parses an integer variable.
func (r *Reader) Int(key string, def int) int {
	v, ok := r.value(key)
	if !ok {
		return def
	}
	n, err := strconv.Atoi(v)
	if err != nil {
		r.errs = append(r.errs, key+" must be an integer")
		return def
	}
	return n
}

// Duration parses a Go duration such as "5s" or "1m30s".
func (r *Reader) Duration(key string, def time.Duration) time.Duration {
	v, ok := r.value(key)
	if !ok {
		return def
	}
	d, err := time.ParseDuration(v)
	if err != nil || d <= 0 {
		r.errs = append(r.errs, key+" must be a positive duration like 10s")
		return def
	}
	return d
}

// Err returns all collected problems, or nil.
func (r *Reader) Err() error {
	if len(r.errs) == 0 {
		return nil
	}
	return fmt.Errorf("invalid configuration: %s", strings.Join(r.errs, "; "))
}
