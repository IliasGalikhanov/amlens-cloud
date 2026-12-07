// Package objectstore signs links to private objects in S3-compatible
// storage: Yandex Object Storage in the cloud, MinIO on a laptop.
//
// Signing is local (AWS Signature V4); no request reaches the storage until
// the client uses the link. The bucket stays private: only someone holding a
// fresh link can read or write one exact object.
package objectstore

import (
	"context"
	"errors"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/minio/minio-go/v7"
	"github.com/minio/minio-go/v7/pkg/credentials"
)

// Config describes the storage and bucket.
type Config struct {
	Endpoint        string // storage.yandexcloud.net or localhost:9000
	Region          string // ru-central1
	AccessKeyID     string // static key of the service account, from a Secret
	SecretAccessKey string
	UseSSL          bool
	Bucket          string
	// PublicEndpoint, if set, replaces the host in signed links, e.g. when
	// the service reaches MinIO by its in-cluster name but clients cannot.
	PublicEndpoint string
}

// Store signs links for one bucket.
type Store struct {
	client *minio.Client
	bucket string
}

// New creates a Store.
func New(cfg Config) (*Store, error) {
	if cfg.Endpoint == "" || cfg.Bucket == "" || cfg.AccessKeyID == "" || cfg.SecretAccessKey == "" {
		return nil, errors.New("object storage endpoint, bucket and keys are required")
	}
	if cfg.Region == "" {
		// Without a region the client asks the storage for the bucket
		// location before signing, which turns local signing into a call.
		cfg.Region = "us-east-1"
	}
	endpoint := cfg.Endpoint
	if cfg.PublicEndpoint != "" {
		endpoint = cfg.PublicEndpoint
	}
	client, err := minio.New(endpoint, &minio.Options{
		Creds:  credentials.NewStaticV4(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		Secure: cfg.UseSSL,
		Region: cfg.Region,
	})
	if err != nil {
		return nil, err
	}
	return &Store{client: client, bucket: cfg.Bucket}, nil
}

// PresignUpload signs a PUT for key. The client must send the same
// Content-Type header it announced.
func (s *Store) PresignUpload(ctx context.Context, key, contentType string, ttl time.Duration) (string, error) {
	headers := http.Header{}
	headers.Set("Content-Type", contentType)
	u, err := s.client.PresignHeader(ctx, http.MethodPut, s.bucket, key, ttl, url.Values{}, headers)
	if err != nil {
		return "", err
	}
	return u.String(), nil
}

// PresignDownload signs a GET for key.
func (s *Store) PresignDownload(ctx context.Context, key string, ttl time.Duration) (string, error) {
	u, err := s.client.PresignedGetObject(ctx, s.bucket, key, ttl, url.Values{})
	if err != nil {
		return "", err
	}
	return u.String(), nil
}

// Ping checks that the bucket exists and the keys work. It is used at
// startup to catch configuration mistakes, not as a readiness probe.
func (s *Store) Ping(ctx context.Context) error {
	ok, err := s.client.BucketExists(ctx, s.bucket)
	if err != nil {
		return err
	}
	if !ok {
		return errors.New("bucket " + s.bucket + " does not exist")
	}
	return nil
}

// Endpoint returns host[:port] of a URL-like setting; helper for config.
func Endpoint(s string) string {
	s = strings.TrimPrefix(strings.TrimPrefix(s, "https://"), "http://")
	return strings.TrimRight(s, "/")
}
