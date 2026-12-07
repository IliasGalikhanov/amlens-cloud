package objectstore

import (
	"context"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestPresignedLinksAreScopedAndExpire(t *testing.T) {
	s, err := New(Config{Endpoint: "storage.yandexcloud.net", Region: "ru-central1",
		AccessKeyID: "AKIDEXAMPLE", SecretAccessKey: "secret", UseSSL: true, Bucket: "raw-uploads"})
	if err != nil {
		t.Fatal(err)
	}
	put, err := s.PresignUpload(context.Background(), "receipts/t1/r1.jpg", "image/jpeg", 15*time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	u, _ := url.Parse(put)
	q := u.Query()
	if u.Host != "storage.yandexcloud.net" || u.Path != "/raw-uploads/receipts/t1/r1.jpg" ||
		q.Get("X-Amz-Expires") != "900" || !strings.Contains(q.Get("X-Amz-SignedHeaders"), "content-type") ||
		!strings.Contains(q.Get("X-Amz-Credential"), "ru-central1") {
		t.Fatalf("upload link: %s", put)
	}

	get, _ := s.PresignDownload(context.Background(), "receipts/t1/r1.jpg", 5*time.Minute)
	if gu, _ := url.Parse(get); gu.Query().Get("X-Amz-Expires") != "300" {
		t.Fatalf("download link: %s", get)
	}
}

func TestPublicEndpointAndValidation(t *testing.T) {
	s, _ := New(Config{Endpoint: "minio:9000", PublicEndpoint: "localhost:9000",
		AccessKeyID: "a", SecretAccessKey: "b", Bucket: "raw-uploads"})
	link, _ := s.PresignDownload(context.Background(), "k", time.Minute)
	if !strings.HasPrefix(link, "http://localhost:9000/") {
		t.Fatalf("link: %s", link)
	}
	if _, err := New(Config{Endpoint: "x"}); err == nil {
		t.Fatal("missing keys accepted")
	}
	if Endpoint("https://storage.yandexcloud.net/") != "storage.yandexcloud.net" {
		t.Fatal("Endpoint")
	}
}
