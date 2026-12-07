// Package process handles Object Storage events: read the receipt, run OCR,
// parse the text, keep the raw result and report to transactions-service.
package process

import (
	"encoding/json"
	"path"
	"regexp"
	"strings"
)

// Event is what an Object Storage trigger sends: one or more messages,
// each naming the bucket and the created object.
type Event struct {
	Messages []struct {
		EventMetadata struct {
			EventID   string `json:"event_id"`
			EventType string `json:"event_type"`
		} `json:"event_metadata"`
		Details struct {
			BucketID string `json:"bucket_id"`
			ObjectID string `json:"object_id"`
		} `json:"details"`
	} `json:"messages"`
}

// ParseEvent decodes a trigger event.
func ParseEvent(raw []byte) (Event, error) {
	var e Event
	err := json.Unmarshal(raw, &e)
	return e, err
}

var uuidRe = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)

// mimeTypes maps file extensions to the names Vision OCR expects.
var mimeTypes = map[string]string{".jpg": "JPEG", ".png": "PNG", ".pdf": "PDF"}

// ParseKey reads the receipt id and OCR mime type from an object key of the
// form receipts/{transaction_id}/{receipt_id}-{random}.{ext}, the layout
// transactions-service signs upload links for. ok is false for any other
// object, which the function then ignores.
func ParseKey(key string) (receiptID, mimeType string, ok bool) {
	parts := strings.Split(key, "/")
	if len(parts) != 3 || parts[0] != "receipts" || !uuidRe.MatchString(parts[1]) {
		return "", "", false
	}
	ext := path.Ext(parts[2])
	mimeType, known := mimeTypes[ext]
	name := strings.TrimSuffix(parts[2], ext)
	if !known || len(name) < 37 || name[36] != '-' || !uuidRe.MatchString(name[:36]) {
		return "", "", false
	}
	return name[:36], mimeType, true
}
