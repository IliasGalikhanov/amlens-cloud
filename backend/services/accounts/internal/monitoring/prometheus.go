package monitoring

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net/http"
	"net/url"
	"strconv"
	"strings"
	"time"
)

// Client asks Prometheus over its HTTP API. Queries are written in this
// package; nothing from a user request ever becomes PromQL.
type Client struct {
	base string
	http *http.Client
}

// NewClient creates a client for a base URL like http://prometheus:9090.
func NewClient(base string) *Client {
	return &Client{base: strings.TrimRight(base, "/"), http: &http.Client{Timeout: 5 * time.Second}}
}

// Point is one value at a moment (Unix seconds).
type Point struct {
	T int64   `json:"t"`
	V float64 `json:"v"`
}

type sample struct {
	labels map[string]string
	value  float64
}

type series struct {
	labels map[string]string
	points []Point
}

type apiResult struct {
	Metric map[string]string    `json:"metric"`
	Value  [2]json.RawMessage   `json:"value"`
	Values [][2]json.RawMessage `json:"values"`
}

func (c *Client) instant(ctx context.Context, query string, at time.Time) ([]sample, error) {
	results, err := c.call(ctx, "/api/v1/query", url.Values{"query": {query}, "time": {unix(at)}})
	if err != nil {
		return nil, err
	}
	out := make([]sample, 0, len(results))
	for _, r := range results {
		if p, ok := parsePoint(r.Value); ok {
			out = append(out, sample{labels: r.Metric, value: p.V})
		}
	}
	return out, nil
}

func (c *Client) window(ctx context.Context, query string, from, to time.Time, step time.Duration) ([]series, error) {
	results, err := c.call(ctx, "/api/v1/query_range", url.Values{
		"query": {query}, "start": {unix(from)}, "end": {unix(to)}, "step": {strconv.Itoa(int(step.Seconds()))},
	})
	if err != nil {
		return nil, err
	}
	out := make([]series, 0, len(results))
	for _, r := range results {
		s := series{labels: r.Metric, points: make([]Point, 0, len(r.Values))}
		for _, v := range r.Values {
			if p, ok := parsePoint(v); ok {
				s.points = append(s.points, p)
			}
		}
		out = append(out, s)
	}
	return out, nil
}

func (c *Client) call(ctx context.Context, path string, form url.Values) ([]apiResult, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+path, strings.NewReader(form.Encode()))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	resp, err := c.http.Do(req)
	if err != nil {
		return nil, fmt.Errorf("prometheus: %w", err)
	}
	defer resp.Body.Close()
	var body struct {
		Status string `json:"status"`
		Error  string `json:"error"`
		Data   struct {
			Result []apiResult `json:"result"`
		} `json:"data"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 8<<20)).Decode(&body); err != nil {
		return nil, fmt.Errorf("prometheus: HTTP %d: %w", resp.StatusCode, err)
	}
	if resp.StatusCode != http.StatusOK || body.Status != "success" {
		return nil, fmt.Errorf("prometheus: HTTP %d: %s", resp.StatusCode, body.Error)
	}
	return body.Data.Result, nil
}

// parsePoint reads [<unix seconds>, "<value>"]. NaN and Inf (a share of zero
// requests) mean "no value" and cannot be written as JSON.
func parsePoint(raw [2]json.RawMessage) (Point, bool) {
	var t float64
	var text string
	if json.Unmarshal(raw[0], &t) != nil || json.Unmarshal(raw[1], &text) != nil {
		return Point{}, false
	}
	v, err := strconv.ParseFloat(text, 64)
	if err != nil || math.IsNaN(v) || math.IsInf(v, 0) {
		return Point{}, false
	}
	return Point{T: int64(t), V: v}, true
}

func unix(t time.Time) string { return strconv.FormatInt(t.Unix(), 10) }
