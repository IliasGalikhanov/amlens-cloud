package http

import (
	_ "embed"
	"net/http"
)

// openAPISpec describes this service's API; it is served at /openapi.yaml
// and can be opened in Swagger UI or imported into Postman.
//
//go:embed openapi.yaml
var openAPISpec []byte

func serveOpenAPI(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/yaml; charset=utf-8")
	_, _ = w.Write(openAPISpec)
}
