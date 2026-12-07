package http_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/auth"
	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

func TestReceiptFlowOverHTTP(t *testing.T) {
	a := newAPI(t)
	gateway := a.token("payment-gateway", auth.RoleService)
	analyst := a.token("analyst-1", auth.RoleAnalyst)
	ocr := a.token("receipt-ocr", auth.RoleService)
	_, tx := a.do(gateway, "POST", "/api/v1/transactions", purchaseBody(a.account("100000", true), "1500"))
	id := tx["id"].(string)

	rec, up := a.do(gateway, "POST", "/api/v1/transactions/"+id+"/receipts", `{"content_type":"image/jpeg"}`)
	upload := up["upload"].(map[string]any)
	receipt := up["receipt"].(map[string]any)
	if rec.Code != http.StatusCreated || upload["method"] != "PUT" || !strings.Contains(upload["url"].(string), receipt["object_key"].(string)) ||
		upload["headers"].(map[string]any)["Content-Type"] != "image/jpeg" || receipt["status"] != "awaiting_upload" {
		t.Fatalf("upload: %d %v", rec.Code, up)
	}

	if rec, got := a.do(analyst, "GET", "/api/v1/transactions/"+id+"/receipt", ""); rec.Code != 200 || got["download_url"] != nil {
		t.Fatalf("before OCR: %d %v", rec.Code, got)
	}

	result := `{"object_key":"` + receipt["object_key"].(string) + `","readable":true,"total":"1500.00","currency":"KZT",` +
		`"issued_at":"` + tx["created_at"].(string) + `","fiscal_sign":"0123456789","seller_bin":"900101300017","merchant_name":"MAGNUM"}`
	if rec, got := a.do(analyst, "PUT", "/api/v1/receipts/"+receipt["id"].(string)+"/result", result); rec.Code != 403 {
		t.Fatalf("analyst may not report OCR: %d %v", rec.Code, got)
	}
	rec, got := a.do(ocr, "PUT", "/api/v1/receipts/"+receipt["id"].(string)+"/result", result)
	if rec.Code != 200 || got["status"] != "verified" || got["extracted"].(map[string]any)["total"].(map[string]any)["amount"] != "1500.00" {
		t.Fatalf("result: %d %v", rec.Code, got)
	}
	if rec, got := a.do(ocr, "PUT", "/api/v1/receipts/"+receipt["id"].(string)+"/result", result); rec.Code != 409 || errorCode(got) != "receipt_already_processed" {
		t.Fatalf("duplicate result: %d %v", rec.Code, got)
	}

	rec, view := a.do(analyst, "GET", "/api/v1/transactions/"+id+"/receipt", "")
	if rec.Code != 200 || view["download_url"] == nil || view["download_expires_at"] == nil {
		t.Fatalf("view: %d %v", rec.Code, view)
	}
}

func TestReceiptErrors(t *testing.T) {
	a := newAPI(t)
	gw := a.token("gw", auth.RoleService)
	_, w := a.do(gw, "POST", "/api/v1/transactions", `{"account_id":"`+a.account("100", true)+`","kind":"withdrawal","amount":"1","currency":"KZT"}`)
	_, p := a.do(gw, "POST", "/api/v1/transactions", purchaseBody(a.account("100", true), "1"))

	cases := []struct {
		name, method, path, body string
		status                   int
		code                     string
	}{
		{"withdrawal", "POST", "/api/v1/transactions/" + w["id"].(string) + "/receipts", `{"content_type":"image/jpeg"}`, 422, "receipt_not_allowed"},
		{"gif", "POST", "/api/v1/transactions/" + p["id"].(string) + "/receipts", `{"content_type":"image/gif"}`, 422, "validation_failed"},
		{"no transaction", "POST", "/api/v1/transactions/" + string(domain.NewID()) + "/receipts", `{"content_type":"image/jpeg"}`, 404, "transaction_not_found"},
		{"no receipt", "GET", "/api/v1/transactions/" + p["id"].(string) + "/receipt", "", 404, "receipt_not_found"},
		{"unknown receipt", "PUT", "/api/v1/receipts/" + string(domain.NewID()) + "/result", `{"readable":false}`, 404, "receipt_not_found"},
	}
	for _, c := range cases {
		rec, body := a.do(gw, c.method, c.path, c.body)
		if rec.Code != c.status || errorCode(body) != c.code {
			t.Errorf("%s: got %d %v, want %d %s", c.name, rec.Code, body, c.status, c.code)
		}
	}
}
