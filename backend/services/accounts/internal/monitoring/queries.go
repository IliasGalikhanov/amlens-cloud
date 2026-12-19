package monitoring

import (
	"fmt"
	"time"
)

type query struct {
	name, promql string
	ranged       bool
}

// queries lists everything the screen asks Prometheus. step is the distance
// between chart points.
func queries(namespace string, step time.Duration) []query {
	// Own requests are left out, or watching the screen would look like load.
	const traffic = `job="antifraud",route!="/api/v1/monitoring/overview"`
	const byService = " by (service)"
	ns := fmt.Sprintf(`namespace=%q`, namespace)
	// A rate needs several scrapes; on long ranges it covers the whole step.
	span := fmt.Sprintf("%ds", int(max(step, time.Minute).Seconds()))

	rps := func(over string) string {
		return fmt.Sprintf(`rate(http_requests_total{%s}[%s])`, traffic, over)
	}
	p95 := func(over, by string) string {
		return fmt.Sprintf(`histogram_quantile(0.95, sum by (%s) (rate(http_request_duration_seconds_bucket{%s}[%s])))`, by, traffic, over)
	}
	errorShare := func(over, by string) string {
		failed := fmt.Sprintf(`rate(http_requests_total{%s,code=~"5.."}[%s])`, traffic, over)
		// "or 0 *" keeps a service without a single 5xx at 0 instead of no data.
		return fmt.Sprintf(`(sum%[3]s (%[1]s) or 0 * sum%[3]s (%[2]s)) / sum%[3]s (%[2]s)`, failed, rps(over), by)
	}
	nodeCPU := func(over string) string {
		return `sum by (node) (rate(node_cpu_usage_seconds_total[` + over + `])) / max by (node) (kube_node_status_allocatable{resource="cpu"})`
	}
	hpa := func(metric, more string) string {
		return `max by (horizontalpodautoscaler) (kube_horizontalpodautoscaler_` + metric + `{` + ns + more + `})`
	}
	const cpuMetric = `,metric_name="cpu",metric_target_type="utilization"`

	return []query{
		{name: "instances", promql: `count by (app) (up{job="antifraud"})`},
		{name: "rps_all", promql: "sum(" + rps("1m") + ")"},
		{name: "errors_all", promql: errorShare("1m", "")},
		{name: "p95_all", promql: p95("1m", "le")},
		{name: "rps", promql: "sum" + byService + " (" + rps("1m") + ")"},
		{name: "error_ratio", promql: errorShare("1m", byService)},
		{name: "p95", promql: p95("1m", "service, le")},
		{name: "cpu", promql: `sum by (service) (rate(process_cpu_seconds_total{job="antifraud"}[1m]))`},
		{name: "memory", promql: `sum by (service) (process_resident_memory_bytes{job="antifraud"})`},
		{name: "pool", promql: `sum by (service) (db_pool_connections{state="acquired"}) / sum by (service) (db_pool_connections{state="max"})`},
		{name: "calls", promql: `sum by (service, target) (rate(outbound_requests_total{job="antifraud"}[1m]))`},
		{name: "traffic", promql: "sum" + byService + " (" + rps(span) + ")", ranged: true},
		{name: "errors", promql: errorShare(span, byService), ranged: true},
		{name: "latency", promql: p95(span, "service, le"), ranged: true},

		{name: "node_ready", promql: `max by (node) (kube_node_status_condition{condition="Ready",status="true"})`},
		{name: "node_cores", promql: `max by (node) (kube_node_status_allocatable{resource="cpu"})`},
		{name: "node_bytes", promql: `max by (node) (kube_node_status_allocatable{resource="memory"})`},
		{name: "node_cpu", promql: nodeCPU("1m")},
		{name: "node_memory", promql: `sum by (node) (node_memory_working_set_bytes) / max by (node) (kube_node_status_allocatable{resource="memory"})`},
		{name: "node_cpu_window", promql: nodeCPU(span), ranged: true},

		{name: "wl_desired", promql: `max by (deployment) (kube_deployment_spec_replicas{` + ns + `})`},
		{name: "wl_ready", promql: `max by (deployment) (kube_deployment_status_replicas_ready{` + ns + `})`},
		{name: "wl_replicas_window", promql: `max by (deployment) (kube_deployment_status_replicas_ready{` + ns + `})`, ranged: true},
		{name: "hpa_min", promql: hpa("spec_min_replicas", "")},
		{name: "hpa_max", promql: hpa("spec_max_replicas", "")},
		{name: "hpa_now", promql: hpa("status_target_metric", cpuMetric)},
		{name: "hpa_target", promql: hpa("spec_target_metric", cpuMetric)},

		{name: "pod_info", promql: `max by (pod, node) (kube_pod_info{` + ns + `})`},
		{name: "pod_phase", promql: `max by (pod, phase) (kube_pod_status_phase{` + ns + `}) == 1`},
		{name: "pod_ready", promql: `max by (pod) (kube_pod_status_ready{` + ns + `,condition="true"})`},
		{name: "pod_restarts", promql: `sum by (pod) (kube_pod_container_status_restarts_total{` + ns + `})`},
	}
}
