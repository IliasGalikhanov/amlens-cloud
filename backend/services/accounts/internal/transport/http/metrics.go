package http

import (
	"github.com/prometheus/client_golang/prometheus"

	"github.com/IliasGalikhanov/amlens-cloud/backend/platform/metrics"
)

// businessMetrics are the accounts-service numbers for the dashboard.
type businessMetrics struct {
	actions *prometheus.CounterVec // open, block, unblock, close, change_limit
	logins  *prometheus.CounterVec // success, failure
}

func newBusinessMetrics(m *metrics.Registry) *businessMetrics {
	return &businessMetrics{
		actions: m.CounterVec("antifraud_account_actions_total", "Successful account changes by action.", "action"),
		logins:  m.CounterVec("antifraud_logins_total", "Sign-in attempts by result; many failures may mean password guessing.", "result"),
	}
}
