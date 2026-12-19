// Package monitoring builds the administrators' monitoring screen: load of
// the services, Kubernetes nodes and pods, and the Terraform summary. The
// numbers come from Prometheus, which is not reachable from the internet.
package monitoring

import (
	"context"
	"log/slog"
	"math"
	"sort"
	"sync"
	"time"
)

// Status says whether Prometheus could be asked.
type Status string

const (
	StatusOK          Status = "ok"
	StatusDisabled    Status = "disabled"    // PROMETHEUS_URL is not set
	StatusUnreachable Status = "unreachable" // set, but does not answer
)

type window struct{ length, step time.Duration }

var windows = map[string]window{
	"15m": {15 * time.Minute, 15 * time.Second},
	"1h":  {time.Hour, time.Minute},
	"6h":  {6 * time.Hour, 5 * time.Minute},
	"24h": {24 * time.Hour, 15 * time.Minute},
}

// ValidRange reports whether the range can be asked for.
func ValidRange(r string) bool { _, ok := windows[r]; return ok }

// Config is where the numbers come from. Every part is optional.
type Config struct {
	PrometheusURL string
	Namespace     string // Kubernetes namespace of the application
	TerraformFile string
	GrafanaURL    string // link for the screen, e.g. /grafana/
}

// Service answers the monitoring screen.
type Service struct {
	cfg  Config
	prom *Client
	log  *slog.Logger
	now  func() time.Time
}

// NewService creates the service.
func NewService(cfg Config, log *slog.Logger) *Service {
	s := &Service{cfg: cfg, log: log, now: time.Now}
	if cfg.PrometheusURL != "" {
		s.prom = NewClient(cfg.PrometheusURL)
	}
	return s
}

// Line is one named line of a chart.
type Line struct {
	Name   string  `json:"name"`
	Points []Point `json:"points"`
}

// ServiceLoad is one service right now. Nil means "no data".
type ServiceLoad struct {
	Name        string   `json:"name"`
	Up          int      `json:"up"`
	Instances   int      `json:"instances"`
	RPS         *float64 `json:"rps"`
	ErrorRatio  *float64 `json:"error_ratio"`
	P95Seconds  *float64 `json:"p95_seconds"`
	CPUCores    *float64 `json:"cpu_cores"`
	MemoryBytes *float64 `json:"memory_bytes"`
	DBPoolRatio *float64 `json:"db_pool_ratio"`
}

// Call is how often one service calls another.
type Call struct {
	From string  `json:"from"`
	To   string  `json:"to"`
	RPS  float64 `json:"rps"`
}

// Node is one Kubernetes node.
type Node struct {
	Name        string   `json:"name"`
	Ready       bool     `json:"ready"`
	Pods        int      `json:"pods"` // pods of the application namespace
	CPUCores    float64  `json:"cpu_cores"`
	MemoryBytes float64  `json:"memory_bytes"`
	CPURatio    *float64 `json:"cpu_ratio"`
	MemoryRatio *float64 `json:"memory_ratio"`
}

// Workload is one Deployment with its autoscaler.
type Workload struct {
	Name      string   `json:"name"`
	Ready     int      `json:"ready"`
	Desired   int      `json:"desired"`
	Min       *int     `json:"min"`
	Max       *int     `json:"max"`
	CPUNow    *float64 `json:"cpu_percent"` // of requests, what the HPA sees
	CPUTarget *float64 `json:"cpu_target_percent"`
}

// Pod is one pod of the application namespace.
type Pod struct {
	Name     string `json:"name"`
	Node     string `json:"node"`
	Phase    string `json:"phase"`
	Ready    bool   `json:"ready"`
	Restarts int    `json:"restarts"`
}

// Kubernetes is the cluster part; absent when there is no cluster to watch.
type Kubernetes struct {
	Nodes     []Node     `json:"nodes"`
	Workloads []Workload `json:"workloads"`
	Pods      []Pod      `json:"pods"`
	NodeCPU   []Line     `json:"node_cpu"`
	Replicas  []Line     `json:"replicas"`
}

// Overview is the whole screen.
type Overview struct {
	GeneratedAt time.Time     `json:"generated_at"`
	Range       string        `json:"range"`
	StepSeconds int           `json:"step_seconds"`
	Status      Status        `json:"status"`
	Partial     bool          `json:"partial"` // some queries failed
	GrafanaURL  string        `json:"grafana_url,omitempty"`
	RPS         *float64      `json:"rps"`
	ErrorRatio  *float64      `json:"error_ratio"`
	P95Seconds  *float64      `json:"p95_seconds"`
	Services    []ServiceLoad `json:"services"`
	Calls       []Call        `json:"calls"`
	Traffic     []Line        `json:"traffic"`
	Errors      []Line        `json:"errors"`
	Latency     []Line        `json:"latency"`
	Kubernetes  *Kubernetes   `json:"kubernetes"`
	Terraform   *Terraform    `json:"terraform"`
}

// Overview collects the screen for a range accepted by ValidRange.
func (s *Service) Overview(ctx context.Context, rangeKey string) Overview {
	w := windows[rangeKey]
	now := s.now().UTC().Truncate(time.Second)
	out := Overview{
		GeneratedAt: now, Range: rangeKey, StepSeconds: int(w.step.Seconds()), GrafanaURL: s.cfg.GrafanaURL,
		Services: []ServiceLoad{}, Calls: []Call{}, Traffic: []Line{}, Errors: []Line{}, Latency: []Line{},
	}
	tf, err := readTerraform(s.cfg.TerraformFile)
	if err != nil {
		s.log.WarnContext(ctx, "terraform status is not readable", slog.Any("error", err))
	}
	out.Terraform = tf

	if s.prom == nil {
		out.Status = StatusDisabled
		return out
	}
	ctx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()

	// One cheap question first: without an answer the others would only wait.
	up, err := s.prom.instant(ctx, `sum by (app) (up{job="antifraud"})`, now)
	if err != nil {
		s.log.WarnContext(ctx, "prometheus is not reachable", slog.Any("error", err))
		out.Status = StatusUnreachable
		return out
	}
	out.Status = StatusOK

	b := &batch{s: s, now: now, w: w, instants: map[string][]sample{}, ranges: map[string][]series{}}
	b.run(ctx, queries(s.cfg.Namespace, w.step))
	out.Partial = b.failed

	out.Services = b.services(up)
	out.Calls = b.calls()
	out.RPS, out.ErrorRatio, out.P95Seconds = b.one("rps_all"), b.one("errors_all"), b.one("p95_all")
	out.Traffic = b.lines("traffic", "service")
	out.Errors = b.lines("errors", "service")
	out.Latency = b.lines("latency", "service")
	out.Kubernetes = b.kubernetes()
	return out
}

// batch runs the queries of one screen a few at a time and keeps the answers.
type batch struct {
	s        *Service
	now      time.Time
	w        window
	mu       sync.Mutex
	failed   bool
	instants map[string][]sample
	ranges   map[string][]series
}

func (b *batch) run(ctx context.Context, queries []query) {
	var wg sync.WaitGroup
	slots := make(chan struct{}, 6)
	for _, q := range queries {
		wg.Add(1)
		go func() {
			defer wg.Done()
			slots <- struct{}{}
			defer func() { <-slots }()
			var (
				inst []sample
				rng  []series
				err  error
			)
			if q.ranged {
				// Aligned steps keep the points still between refreshes.
				end := b.now.Truncate(b.w.step)
				rng, err = b.s.prom.window(ctx, q.promql, end.Add(-b.w.length), end, b.w.step)
			} else {
				inst, err = b.s.prom.instant(ctx, q.promql, b.now)
			}
			b.mu.Lock()
			defer b.mu.Unlock()
			if err != nil {
				b.failed = true
				b.s.log.WarnContext(ctx, "monitoring query failed", slog.String("query", q.name), slog.Any("error", err))
				return
			}
			b.instants[q.name], b.ranges[q.name] = inst, rng
		}()
	}
	wg.Wait()
}

func (b *batch) one(name string) *float64 {
	if s := b.instants[name]; len(s) == 1 {
		return &s[0].value
	}
	return nil
}

func (b *batch) by(name, label string) map[string]float64 {
	out := map[string]float64{}
	for _, s := range b.instants[name] {
		out[s.labels[label]] = s.value
	}
	return out
}

func (b *batch) lines(name, label string) []Line {
	out := make([]Line, 0, len(b.ranges[name]))
	for _, s := range b.ranges[name] {
		out = append(out, Line{Name: s.labels[label], Points: s.points})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func (b *batch) services(up []sample) []ServiceLoad {
	instances := b.by("instances", "app")
	rps, errs, p95 := b.by("rps", "service"), b.by("error_ratio", "service"), b.by("p95", "service")
	cpu, mem, pool := b.by("cpu", "service"), b.by("memory", "service"), b.by("pool", "service")
	out := []ServiceLoad{}
	for _, s := range up {
		name := s.labels["app"]
		out = append(out, ServiceLoad{
			Name: name, Up: int(s.value), Instances: int(instances[name]),
			RPS: value(rps, name), ErrorRatio: value(errs, name), P95Seconds: value(p95, name),
			CPUCores: value(cpu, name), MemoryBytes: value(mem, name), DBPoolRatio: value(pool, name),
		})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out
}

func (b *batch) calls() []Call {
	out := []Call{}
	for _, s := range b.instants["calls"] {
		out = append(out, Call{From: s.labels["service"], To: s.labels["target"], RPS: s.value})
	}
	sort.Slice(out, func(i, j int) bool {
		if out[i].From != out[j].From {
			return out[i].From < out[j].From
		}
		return out[i].To < out[j].To
	})
	return out
}

func (b *batch) kubernetes() *Kubernetes {
	if len(b.instants["node_ready"]) == 0 {
		return nil // no kube-state-metrics: not running in a cluster
	}
	k := &Kubernetes{
		Nodes: []Node{}, Workloads: []Workload{}, Pods: []Pod{},
		NodeCPU: b.lines("node_cpu_window", "node"), Replicas: b.lines("wl_replicas_window", "deployment"),
	}

	phase, ready, restarts := map[string]string{}, b.by("pod_ready", "pod"), b.by("pod_restarts", "pod")
	for _, s := range b.instants["pod_phase"] {
		phase[s.labels["pod"]] = s.labels["phase"]
	}
	perNode := map[string]int{}
	for _, s := range b.instants["pod_info"] {
		name := s.labels["pod"]
		perNode[s.labels["node"]]++
		k.Pods = append(k.Pods, Pod{
			Name: name, Node: s.labels["node"], Phase: phase[name], Ready: ready[name] == 1, Restarts: int(restarts[name]),
		})
	}
	sort.Slice(k.Pods, func(i, j int) bool { return k.Pods[i].Name < k.Pods[j].Name })

	cores, bytes := b.by("node_cores", "node"), b.by("node_bytes", "node")
	cpu, mem := b.by("node_cpu", "node"), b.by("node_memory", "node")
	for _, s := range b.instants["node_ready"] {
		name := s.labels["node"]
		k.Nodes = append(k.Nodes, Node{
			Name: name, Ready: s.value == 1, Pods: perNode[name], CPUCores: cores[name], MemoryBytes: bytes[name],
			CPURatio: value(cpu, name), MemoryRatio: value(mem, name),
		})
	}
	sort.Slice(k.Nodes, func(i, j int) bool { return k.Nodes[i].Name < k.Nodes[j].Name })

	readyPods := b.by("wl_ready", "deployment")
	lo, hi := b.by("hpa_min", "horizontalpodautoscaler"), b.by("hpa_max", "horizontalpodautoscaler")
	cpuNow, target := b.by("hpa_now", "horizontalpodautoscaler"), b.by("hpa_target", "horizontalpodautoscaler")
	for name, desired := range b.by("wl_desired", "deployment") {
		k.Workloads = append(k.Workloads, Workload{
			Name: name, Ready: int(readyPods[name]), Desired: int(desired),
			Min: whole(lo, name), Max: whole(hi, name), CPUNow: value(cpuNow, name), CPUTarget: value(target, name),
		})
	}
	sort.Slice(k.Workloads, func(i, j int) bool { return k.Workloads[i].Name < k.Workloads[j].Name })
	return k
}

func value(m map[string]float64, key string) *float64 {
	if v, ok := m[key]; ok {
		return &v
	}
	return nil
}

func whole(m map[string]float64, key string) *int {
	v, ok := m[key]
	if !ok {
		return nil
	}
	n := int(math.Round(v))
	return &n
}
