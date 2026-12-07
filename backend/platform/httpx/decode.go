package httpx

import (
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

// MaxBodyBytes bounds request bodies; the API only takes small JSON objects.
const MaxBodyBytes = 64 << 10

// DecodeJSON reads a JSON body strictly: unknown fields and trailing data
// are rejected so client typos surface immediately. On failure it writes
// 400 or 413 and returns false.
func DecodeJSON(w http.ResponseWriter, r *http.Request, dst any) bool {
	dec := json.NewDecoder(http.MaxBytesReader(w, r.Body, MaxBodyBytes))
	dec.DisallowUnknownFields()
	err := dec.Decode(dst)
	if err == nil && dec.Decode(&struct{}{}) != io.EOF {
		err = errors.New("body must contain a single JSON object")
	}
	if err == nil {
		return true
	}
	var tooBig *http.MaxBytesError
	if errors.As(err, &tooBig) {
		WriteError(w, http.StatusRequestEntityTooLarge, "body_too_large", "request body is too large")
		return false
	}
	WriteError(w, http.StatusBadRequest, "invalid_json", err.Error())
	return false
}
