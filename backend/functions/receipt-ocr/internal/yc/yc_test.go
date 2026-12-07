package yc

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync/atomic"
	"testing"
)

func TestMetadataTokenIsCached(t *testing.T) {
	var calls atomic.Int32
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		calls.Add(1)
		if r.Header.Get("Metadata-Flavor") != "Google" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		_, _ = w.Write([]byte(`{"access_token":"t1.abc","expires_in":43200,"token_type":"Bearer"}`))
	}))
	defer srv.Close()

	m := &MetadataToken{URL: srv.URL, Client: srv.Client()}
	for i := 0; i < 3; i++ {
		if tok, err := m.Token(context.Background()); err != nil || tok != "t1.abc" {
			t.Fatalf("%v %q", err, tok)
		}
	}
	if calls.Load() != 1 {
		t.Fatalf("metadata called %d times", calls.Load())
	}
}

func TestStorageUsesIAMTokenAndLimitsSize(t *testing.T) {
	var putBody string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("X-YaCloud-SubjectToken") != "tok" {
			w.WriteHeader(http.StatusForbidden)
			return
		}
		switch {
		case r.Method == http.MethodGet && r.URL.Path == "/raw-uploads/receipts/t1/r1-ab.jpg":
			_, _ = w.Write([]byte("image-bytes"))
		case r.Method == http.MethodPut && r.URL.Path == "/processed-data/receipts/t1/r1-ab.jpg.json":
			b, _ := io.ReadAll(r.Body)
			putBody = string(b)
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	defer srv.Close()

	s := &Storage{Endpoint: srv.URL, Tokens: StaticToken("tok"), Client: srv.Client()}
	ctx := context.Background()
	data, err := s.Get(ctx, "raw-uploads", "receipts/t1/r1-ab.jpg", 100)
	if err != nil || string(data) != "image-bytes" {
		t.Fatalf("get: %v %q", err, data)
	}
	if _, err := s.Get(ctx, "raw-uploads", "receipts/t1/r1-ab.jpg", 5); !errors.Is(err, ErrTooLarge) {
		t.Fatalf("size limit: %v", err)
	}
	var he *HTTPError
	if _, err := s.Get(ctx, "raw-uploads", "missing", 100); !errors.As(err, &he) || he.Status != 404 || he.Temporary() {
		t.Fatalf("missing: %v", err)
	}
	if err := s.Put(ctx, "processed-data", "receipts/t1/r1-ab.jpg.json", "application/json", []byte(`{"ok":1}`)); err != nil || putBody != `{"ok":1}` {
		t.Fatalf("put: %v %q", err, putBody)
	}
}

func TestOCRRequestAndResponse(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var req ocrRequest
		_ = json.NewDecoder(r.Body).Decode(&req)
		img, _ := base64.StdEncoding.DecodeString(req.Content)
		if r.Header.Get("Authorization") != "Bearer tok" || r.Header.Get("x-folder-id") != "b1g-folder" ||
			req.MimeType != "JPEG" || string(img) != "jpeg-bytes" || !strings.Contains(strings.Join(req.LanguageCodes, ","), "kk") {
			w.WriteHeader(http.StatusBadRequest)
			_, _ = w.Write([]byte(`{"message":"bad request"}`))
			return
		}
		_, _ = w.Write([]byte(`{"result":{"textAnnotation":{"fullText":"ИТОГО 1 500,00"},"page":"0"}}`))
	}))
	defer srv.Close()

	o := &OCR{URL: srv.URL, FolderID: "b1g-folder", Tokens: StaticToken("tok"), Client: srv.Client()}
	text, err := o.Recognize(context.Background(), []byte("jpeg-bytes"), "JPEG")
	if err != nil || text != "ИТОГО 1 500,00" {
		t.Fatalf("%v %q", err, text)
	}
	_, err = o.Recognize(context.Background(), []byte("x"), "GIF")
	var he *HTTPError
	if !errors.As(err, &he) || he.Status != 400 || he.Temporary() || !strings.Contains(he.Body, "bad request") {
		t.Fatalf("bad image: %v", err)
	}
}
