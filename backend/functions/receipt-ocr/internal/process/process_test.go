package process

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/report"
	"github.com/IliasGalikhanov/amlens-cloud/backend/functions/receipt-ocr/internal/yc"
)

const (
	txID      = "726b29c1-7424-48bd-8b16-eb1e3c446424"
	receiptID = "a4a9dbf5-2826-4885-bac1-2fe6a5b1f47c"
	key       = "receipts/" + txID + "/" + receiptID + "-bfc7697b.jpg"
)

type fakeStorage struct {
	objects map[string][]byte
	getErr  error
	saved   map[string][]byte
}

func (f *fakeStorage) Get(_ context.Context, bucket, k string, max int64) ([]byte, error) {
	if f.getErr != nil {
		return nil, f.getErr
	}
	b, ok := f.objects[bucket+"/"+k]
	if !ok {
		return nil, &yc.HTTPError{Op: "get", Status: 404}
	}
	if int64(len(b)) > max {
		return nil, yc.ErrTooLarge
	}
	return b, nil
}

func (f *fakeStorage) Put(_ context.Context, bucket, k, _ string, data []byte) error {
	if f.saved == nil {
		f.saved = map[string][]byte{}
	}
	f.saved[bucket+"/"+k] = data
	return nil
}

type fakeOCR struct {
	text string
	err  error
}

func (f fakeOCR) Recognize(context.Context, []byte, string) (string, error) { return f.text, f.err }

type fakeReporter struct {
	sent    []report.Result
	outcome report.Outcome
	err     error
}

func (f *fakeReporter) Send(_ context.Context, id string, r report.Result) (report.Outcome, string, error) {
	if id != receiptID {
		return report.Rejected, "", errors.New("wrong receipt id " + id)
	}
	f.sent = append(f.sent, r)
	if f.outcome == "" {
		return report.Stored, "verified", f.err
	}
	return f.outcome, "", f.err
}

func newProcessor(st *fakeStorage, ocr fakeOCR, rep *fakeReporter, logs *bytes.Buffer) *Processor {
	return &Processor{Storage: st, OCR: ocr, Reporter: rep, ProcessedBucket: "processed-data",
		Zone: time.FixedZone("ALA", 5*3600), Log: slog.New(slog.NewJSONHandler(logs, nil))}
}

func event(objectKey string) Event {
	var e Event
	_ = json.Unmarshal([]byte(`{"messages":[{"event_metadata":{"event_id":"e1","event_type":"yandex.cloud.events.storage.ObjectCreate"},
		"details":{"bucket_id":"raw-uploads","object_id":"`+objectKey+`"}}]}`), &e)
	return e
}

func TestParseKey(t *testing.T) {
	id, mime, ok := ParseKey(key)
	if !ok || id != receiptID || mime != "JPEG" {
		t.Fatalf("%q %q %v", id, mime, ok)
	}
	for _, k := range []string{"other/" + txID + "/x.jpg", "receipts/" + txID + "/" + receiptID + "-ab.gif",
		"receipts/not-a-uuid/" + receiptID + "-ab.jpg", "receipts/" + txID + "/short-ab.jpg", "receipts/" + txID} {
		if _, _, ok := ParseKey(k); ok {
			t.Errorf("accepted %q", k)
		}
	}
}

func TestReadableReceiptIsReported(t *testing.T) {
	st := &fakeStorage{objects: map[string][]byte{"raw-uploads/" + key: []byte("jpeg")}}
	rep := &fakeReporter{}
	var logs bytes.Buffer
	p := newProcessor(st, fakeOCR{text: "ТОО \"MAGNUM\"\nБИН 900101300017\nИТОГО 1 500,00\n07.12.2026 15:04\nФП: 1234567890"}, rep, &logs)

	if err := p.Handle(context.Background(), event(key)); err != nil {
		t.Fatal(err)
	}
	r := rep.sent[0]
	if !r.Readable || r.ObjectKey != key || r.Total != "1500.00" || r.Currency != "KZT" || r.FiscalSign != "1234567890" ||
		r.SellerBIN != "900101300017" || r.IssuedAt == nil || !r.IssuedAt.Equal(time.Date(2026, 12, 7, 10, 4, 0, 0, time.UTC)) {
		t.Fatalf("sent %+v", r)
	}
	var saved processed
	if err := json.Unmarshal(st.saved["processed-data/"+key+".json"], &saved); err != nil || !strings.Contains(saved.FullText, "ИТОГО") {
		t.Fatalf("processed copy: %v %+v", err, saved)
	}
	if !strings.Contains(logs.String(), `"msg":"receipt processed"`) {
		t.Fatalf("logs: %s", logs.String())
	}
}

func TestUnreadableCases(t *testing.T) {
	cases := map[string]struct {
		st  *fakeStorage
		ocr fakeOCR
	}{
		"blurry":   {&fakeStorage{objects: map[string][]byte{"raw-uploads/" + key: []byte("x")}}, fakeOCR{text: "размыто"}},
		"too big":  {&fakeStorage{objects: map[string][]byte{"raw-uploads/" + key: make([]byte, yc.MaxImageBytes+1)}}, fakeOCR{}},
		"rejected": {&fakeStorage{objects: map[string][]byte{"raw-uploads/" + key: []byte("x")}}, fakeOCR{err: &yc.HTTPError{Status: 400}}},
	}
	for name, c := range cases {
		rep := &fakeReporter{}
		if err := newProcessor(c.st, c.ocr, rep, &bytes.Buffer{}).Handle(context.Background(), event(key)); err != nil {
			t.Errorf("%s: %v", name, err)
			continue
		}
		if len(rep.sent) != 1 || rep.sent[0].Readable || rep.sent[0].Total != "" {
			t.Errorf("%s: sent %+v", name, rep.sent)
		}
	}
}

func TestRetryOnlyWhenItHelps(t *testing.T) {
	obj := map[string][]byte{"raw-uploads/" + key: []byte("x")}
	ok := fakeOCR{text: "ИТОГО 1,00"}

	retry := map[string]*Processor{
		"storage down":      newProcessor(&fakeStorage{getErr: &yc.HTTPError{Status: 503}}, ok, &fakeReporter{}, &bytes.Buffer{}),
		"vision throttled":  newProcessor(&fakeStorage{objects: obj}, fakeOCR{err: &yc.HTTPError{Status: 429}}, &fakeReporter{}, &bytes.Buffer{}),
		"transactions down": newProcessor(&fakeStorage{objects: obj}, ok, &fakeReporter{err: report.ErrRetry}, &bytes.Buffer{}),
	}
	for name, p := range retry {
		if err := p.Handle(context.Background(), event(key)); err == nil {
			t.Errorf("%s: expected retry", name)
		}
	}

	var logs bytes.Buffer
	done := map[string]*Processor{
		"already processed": newProcessor(&fakeStorage{objects: obj}, ok, &fakeReporter{outcome: report.AlreadyDone}, &bytes.Buffer{}),
		"rejected":          newProcessor(&fakeStorage{objects: obj}, ok, &fakeReporter{outcome: report.Rejected, err: errors.New("422")}, &logs),
		"object deleted":    newProcessor(&fakeStorage{}, ok, &fakeReporter{}, &bytes.Buffer{}),
		"foreign object":    newProcessor(&fakeStorage{objects: obj}, ok, &fakeReporter{}, &bytes.Buffer{}),
	}
	for name, p := range done {
		k := key
		if name == "foreign object" {
			k = "avatars/me.jpg"
		}
		if err := p.Handle(context.Background(), event(k)); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}
	if !strings.Contains(logs.String(), `"level":"ERROR"`) {
		t.Fatalf("rejection must be logged as ERROR: %s", logs.String())
	}
}
