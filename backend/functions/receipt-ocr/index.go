// Receipt OCR Cloud Function.
//
// Triggered when a file is created in the raw-uploads bucket. It reads the
// receipt photo, recognises its text with Yandex Vision OCR, parses the
// total, time, fiscal sign, seller BIN and merchant, keeps the raw OCR
// result in processed-data and reports the fields to transactions-service,
// which checks them against the purchase.
//
// Entry point: index.Handler. Environment:
//
//	TRANSACTIONS_URL   https://api.example.kz (required)
//	JWT_SECRET         shared HS256 secret, from Lockbox (required)
//	FOLDER_ID          folder for Vision OCR billing (required)
//	JWT_ISSUER         default antifraud
//	PROCESSED_BUCKET   default processed-data; empty disables the copy
//	BANK_TIME_ZONE     default Asia/Almaty: zone of times printed on receipts
//	S3_ENDPOINT        default https://storage.yandexcloud.net
//	OCR_URL            default the Vision OCR endpoint
//	IAM_TOKEN          only for local runs; in the cloud the token comes
//	                   from the function's service account
package main

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"sync"
	"time"
	_ "time/tzdata" // time zones without the OS database

	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/process"
	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/report"
	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/yc"
)

// Response is returned to the runtime; triggers ignore it.
type Response struct {
	StatusCode int    `json:"statusCode"`
	Body       string `json:"body"`
}

var (
	setupOnce sync.Once
	processor *process.Processor
	setupErr  error
)

// Handler is the Cloud Function entry point. The function instance is
// reused between calls, so clients and the token cache are built once.
func Handler(ctx context.Context, request []byte) (*Response, error) {
	setupOnce.Do(func() { processor, setupErr = setup() })
	if setupErr != nil {
		return nil, setupErr
	}
	event, err := process.ParseEvent(request)
	if err != nil {
		processor.Log.ErrorContext(ctx, "invalid trigger event", slog.Any("error", err))
		return &Response{StatusCode: 400, Body: "invalid event"}, nil
	}
	// An error makes the trigger deliver the event again.
	if err := processor.Handle(ctx, event); err != nil {
		return nil, err
	}
	return &Response{StatusCode: 200, Body: "ok"}, nil
}

func setup() (*process.Processor, error) {
	env := func(key, def string) string {
		if v := os.Getenv(key); v != "" {
			return v
		}
		return def
	}
	var missing []string
	need := func(key string) string {
		v := os.Getenv(key)
		if v == "" {
			missing = append(missing, key)
		}
		return v
	}
	txURL, secret, folder := need("TRANSACTIONS_URL"), need("JWT_SECRET"), need("FOLDER_ID")
	if len(missing) > 0 {
		return nil, fmt.Errorf("missing environment variables: %v", missing)
	}
	zone, err := time.LoadLocation(env("BANK_TIME_ZONE", "Asia/Almaty"))
	if err != nil {
		return nil, err
	}

	// Logs go to stdout as JSON; Cloud Logging indexes the level field.
	log := slog.New(slog.NewJSONHandler(os.Stdout, nil)).With(slog.String("service", "receipt-ocr"))
	client := &http.Client{Timeout: 30 * time.Second}

	var tokens yc.TokenSource = &yc.MetadataToken{URL: yc.MetadataTokenURL, Client: &http.Client{Timeout: 3 * time.Second}}
	if t := os.Getenv("IAM_TOKEN"); t != "" {
		tokens = yc.StaticToken(t)
	}

	return &process.Processor{
		Storage:         &yc.Storage{Endpoint: env("S3_ENDPOINT", "https://storage.yandexcloud.net"), Tokens: tokens, Client: client},
		OCR:             &yc.OCR{URL: env("OCR_URL", yc.OCRURL), FolderID: folder, Tokens: tokens, Client: client},
		Reporter:        &report.Client{BaseURL: txURL, Secret: secret, Issuer: env("JWT_ISSUER", "antifraud"), Subject: "receipt-ocr", HTTP: &http.Client{Timeout: 10 * time.Second}},
		ProcessedBucket: env("PROCESSED_BUCKET", "processed-data"),
		Zone:            zone,
		Log:             log,
	}, nil
}

// main runs the handler once on an event read from stdin, for local tests:
//
//	go run . < event.json
func main() {
	raw, err := io.ReadAll(os.Stdin)
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	resp, err := Handler(context.Background(), raw)
	if err != nil {
		fmt.Fprintln(os.Stderr, "error:", err)
		os.Exit(1)
	}
	fmt.Println(resp.StatusCode, resp.Body)
}
