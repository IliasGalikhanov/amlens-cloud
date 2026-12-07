package yc

import (
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
)

// OCRURL is the Vision OCR text recognition endpoint.
const OCRURL = "https://ocr.api.cloud.yandex.net/ocr/v1/recognizeText"

// MaxImageBytes is the largest file Vision OCR accepts.
const MaxImageBytes = 10 << 20

// OCR calls Yandex Vision OCR.
type OCR struct {
	URL      string
	FolderID string // folder billed for the call
	Tokens   TokenSource
	Client   *http.Client
}

type ocrRequest struct {
	MimeType      string   `json:"mimeType"`
	LanguageCodes []string `json:"languageCodes"`
	Model         string   `json:"model"`
	Content       string   `json:"content"`
}

type ocrResponse struct {
	Result struct {
		TextAnnotation struct {
			FullText string `json:"fullText"`
		} `json:"textAnnotation"`
	} `json:"result"`
}

// Recognize returns the full text found in the image. mimeType is JPEG,
// PNG or PDF. Russian and Kazakh are requested: receipts mix both.
func (o *OCR) Recognize(ctx context.Context, image []byte, mimeType string) (string, error) {
	token, err := o.Tokens.Token(ctx)
	if err != nil {
		return "", err
	}
	body, _ := json.Marshal(ocrRequest{
		MimeType:      mimeType,
		LanguageCodes: []string{"ru", "kk", "en"},
		Model:         "page",
		Content:       base64.StdEncoding.EncodeToString(image),
	})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, o.URL, bytes.NewReader(body))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("x-folder-id", o.FolderID)

	resp, err := o.Client.Do(req)
	if err != nil {
		return "", fmt.Errorf("vision ocr: %w", err)
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if resp.StatusCode != http.StatusOK {
		msg := string(raw)
		if len(msg) > 300 {
			msg = msg[:300]
		}
		return "", &HTTPError{Op: "vision ocr", Status: resp.StatusCode, Body: msg}
	}
	var out ocrResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return "", fmt.Errorf("vision ocr: decode: %w", err)
	}
	return out.Result.TextAnnotation.FullText, nil
}
