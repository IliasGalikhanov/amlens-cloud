package http

import (
	"net/http"
	"net/http/httptest"
	"os"
	"regexp"
	"strings"
	"testing"
)

// TestOpenAPICoversEveryRoute keeps the spec honest: every route the
// router registers must be described, with its method.
func TestOpenAPICoversEveryRoute(t *testing.T) {
	src, err := os.ReadFile("router.go")
	if err != nil {
		t.Fatal(err)
	}
	spec := string(openAPISpec)
	routes := regexp.MustCompile(`Handle(?:Func)?\("(GET|POST|PUT|DELETE) ([^"]+)"`).FindAllStringSubmatch(string(src), -1)
	if len(routes) < 3 {
		t.Fatalf("found only %d routes in router.go", len(routes))
	}
	const nl = "\n"
	for _, r := range routes {
		method, path := strings.ToLower(r[1]), r[2]
		if path == "/openapi.yaml" {
			continue
		}
		start := strings.Index(spec, nl+"  "+path+":")
		if start < 0 {
			t.Errorf("%s %s is not in openapi.yaml", r[1], path)
			continue
		}
		block := spec[start+1:]
		if end := strings.Index(block[1:], nl+"  /"); end >= 0 {
			block = block[:end+1]
		}
		if !strings.Contains(block, method+":") {
			t.Errorf("%s %s: method missing in openapi.yaml", r[1], path)
		}
	}
}

func TestOpenAPIServed(t *testing.T) {
	rec := httptest.NewRecorder()
	serveOpenAPI(rec, httptest.NewRequest(http.MethodGet, "/openapi.yaml", nil))
	if rec.Code != 200 || !strings.HasPrefix(rec.Body.String(), "openapi: 3.0.3") {
		t.Fatalf("got %d", rec.Code)
	}
}
