package monitoring

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func quiet() *slog.Logger { return slog.New(slog.NewTextHandler(io.Discard, nil)) }

// prom answers queries that start with a key of answers; "range " in front of
// a key means a chart query. Everything else gets an empty result.
func prom(t *testing.T, answers map[string]string) string {
	t.Helper()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		q := r.FormValue("query")
		if strings.HasSuffix(r.URL.Path, "query_range") {
			q = "range " + q
		}
		result := ""
		for start, answer := range answers {
			if strings.HasPrefix(q, start) {
				result = answer
			}
		}
		if result == "fail" {
			w.WriteHeader(http.StatusUnprocessableEntity)
			fmt.Fprint(w, `{"status":"error","error":"bad query"}`)
			return
		}
		fmt.Fprintf(w, `{"status":"success","data":{"result":[%s]}}`, result)
	}))
	t.Cleanup(srv.Close)
	return srv.URL
}

func TestOverviewFromPrometheus(t *testing.T) {
	url := prom(t, map[string]string{
		`sum by (app) (up`:                                                             `{"metric":{"app":"accounts-service"},"value":[1,"2"]}`,
		`count by (app) (up`:                                                           `{"metric":{"app":"accounts-service"},"value":[1,"3"]}`,
		`sum by (service) (process_resident`:                                           `{"metric":{"service":"accounts-service"},"value":[1,"1048576"]}`,
		`histogram_quantile(0.95, sum by (service, le)`:                                `{"metric":{"service":"accounts-service"},"value":[1,"NaN"]}`,
		`sum by (service, target)`:                                                     `{"metric":{"service":"transactions-service","target":"accounts-service"},"value":[1,"1.5"]}`,
		`histogram_quantile(0.95, sum by (le)`:                                         `{"metric":{},"value":[1,"0.12"]}`,
		`max by (node) (kube_node_status_condition`:                                    `{"metric":{"node":"n1"},"value":[1,"1"]},{"metric":{"node":"n2"},"value":[1,"0"]}`,
		`max by (pod, node) (kube_pod_info`:                                            `{"metric":{"pod":"a-1","node":"n1"},"value":[1,"1"]}`,
		`max by (pod, phase)`:                                                          `{"metric":{"pod":"a-1","phase":"Running"},"value":[1,"1"]}`,
		`max by (pod) (kube_pod_status_ready`:                                          `{"metric":{"pod":"a-1"},"value":[1,"1"]}`,
		`max by (deployment) (kube_deployment_spec_replicas{namespace="bank"})`:        `{"metric":{"deployment":"accounts-service"},"value":[1,"3"]}`,
		`max by (horizontalpodautoscaler) (kube_horizontalpodautoscaler_spec_max`:      `{"metric":{"horizontalpodautoscaler":"accounts-service"},"value":[1,"5"]}`,
		`range max by (deployment) (kube_deployment_status_replicas_ready{namespace="`: `{"metric":{"deployment":"accounts-service"},"values":[[60,"2"],[120,"NaN"],[180,"3"]]}`,
	})
	o := NewService(Config{PrometheusURL: url, Namespace: "bank", GrafanaURL: "/grafana/"}, quiet()).Overview(context.Background(), "15m")

	if o.Status != StatusOK || o.Partial || len(o.Services) != 1 {
		t.Fatalf("status %s partial %v services %v", o.Status, o.Partial, o.Services)
	}
	s := o.Services[0]
	if s.Up != 2 || s.Instances != 3 || s.MemoryBytes == nil || *s.MemoryBytes != 1048576 || s.P95Seconds != nil {
		t.Fatalf("service %+v", s)
	}
	if o.P95Seconds == nil || *o.P95Seconds != 0.12 || o.RPS != nil {
		t.Fatalf("totals %v %v", o.P95Seconds, o.RPS)
	}
	if len(o.Calls) != 1 || o.Calls[0] != (Call{From: "transactions-service", To: "accounts-service", RPS: 1.5}) {
		t.Fatalf("calls %+v", o.Calls)
	}
	k := o.Kubernetes
	if k == nil || len(k.Nodes) != 2 || !k.Nodes[0].Ready || k.Nodes[1].Ready || k.Nodes[0].Pods != 1 {
		t.Fatalf("nodes %+v", k)
	}
	if p := k.Pods[0]; p.Phase != "Running" || !p.Ready || p.Node != "n1" {
		t.Fatalf("pod %+v", p)
	}
	if w := k.Workloads[0]; w.Desired != 3 || w.Max == nil || *w.Max != 5 || w.Min != nil {
		t.Fatalf("workload %+v", w)
	}
	if len(k.Replicas) != 1 || len(k.Replicas[0].Points) != 2 {
		t.Fatalf("NaN points must be dropped: %+v", k.Replicas)
	}
	if _, err := json.Marshal(o); err != nil {
		t.Fatal(err)
	}
}

func TestOverviewOutsideClusterAndFailedQuery(t *testing.T) {
	url := prom(t, map[string]string{
		`sum by (app) (up`:               `{"metric":{"app":"x"},"value":[1,"1"]}`,
		`sum by (service) (db_pool_conn`: "fail",
	})
	o := NewService(Config{PrometheusURL: url}, quiet()).Overview(context.Background(), "1h")
	if o.Status != StatusOK || o.Kubernetes != nil || !o.Partial {
		t.Fatalf("%+v", o)
	}
}

func TestOverviewPrometheusMissing(t *testing.T) {
	if o := NewService(Config{}, quiet()).Overview(context.Background(), "1h"); o.Status != StatusDisabled || o.Services == nil {
		t.Fatalf("%+v", o)
	}
	if o := NewService(Config{PrometheusURL: "http://127.0.0.1:1"}, quiet()).Overview(context.Background(), "1h"); o.Status != StatusUnreachable {
		t.Fatalf("%+v", o)
	}
}

func TestTerraformSummaryKeepsOnlyKnownFields(t *testing.T) {
	path := filepath.Join(t.TempDir(), "status.json")
	body := `{"environment":"dev","checked_at":"2026-12-19T10:00:00Z","drift":"weird","total":4,
	  "modules":[{"name":"vpc","count":4}],"outputs":{"note":"must-not-leak"}}`
	if err := os.WriteFile(path, []byte(body), 0o600); err != nil {
		t.Fatal(err)
	}
	o := NewService(Config{TerraformFile: path}, quiet()).Overview(context.Background(), "1h")
	if o.Terraform == nil || o.Terraform.Total != 4 || o.Terraform.Drift != "unknown" {
		t.Fatalf("%+v", o.Terraform)
	}
	raw, err := json.Marshal(o)
	if err != nil || strings.Contains(string(raw), "must-not-leak") {
		t.Fatal("unknown fields of the file must not be served")
	}
	if o := NewService(Config{TerraformFile: path + ".no"}, quiet()).Overview(context.Background(), "1h"); o.Terraform != nil {
		t.Fatal("a missing file means no summary")
	}
}
