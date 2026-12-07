package http

import (
	"github.com/prometheus/client_golang/prometheus"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
)

// businessMetrics show how the rules behave in production.
type businessMetrics struct {
	evaluations *prometheus.CounterVec // by decision
	ruleHits    *prometheus.CounterVec // by rule; a rule that suddenly fires a lot needs a look
}

func newBusinessMetrics(m *metrics.Registry) *businessMetrics {
	return &businessMetrics{
		evaluations: m.CounterVec("antifraud_evaluations_total", "Evaluation answers by decision (repeated calls included).", "decision"),
		ruleHits:    m.CounterVec("antifraud_rule_hits_total", "Rules that fired, by kind and name.", "kind", "rule"),
	}
}
