package http

import (
	"github.com/prometheus/client_golang/prometheus"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
)

// businessMetrics are the anti-fraud numbers for the dashboard and alerts.
type businessMetrics struct {
	decisions *prometheus.CounterVec // new transactions by status and reason
	reviews   *prometheus.CounterVec // analyst decisions
	receipts  *prometheus.CounterVec // OCR verdicts
}

func newBusinessMetrics(m *metrics.Registry) *businessMetrics {
	return &businessMetrics{
		decisions: m.CounterVec("antifraud_transactions_total",
			"New transactions by status and reason (decline or review reason).", "status", "reason"),
		reviews:  m.CounterVec("antifraud_reviews_total", "Analyst decisions on transactions.", "decision"),
		receipts: m.CounterVec("antifraud_receipts_total", "Receipt verdicts after OCR.", "status"),
	}
}
