// Package fraudmodel evaluates the logistic regression trained in
// ml/fraud_model.ipynb. It is plain arithmetic on a feature vector; what the
// features mean is up to the caller.
package fraudmodel

import (
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"slices"
)

//go:embed model.json
var embedded []byte

// Model holds the exported weights. All slices follow the order of Features.
type Model struct {
	Type       string    `json:"type"`
	Currency   string    `json:"currency"`
	MinHistory int       `json:"min_history"`
	Features   []string  `json:"features"`
	Mean       []float64 `json:"mean"`
	Scale      []float64 `json:"scale"`
	Coef       []float64 `json:"coef"`
	Intercept  float64   `json:"intercept"`
}

// MustLoad returns the model built into the binary. features lists what the
// caller computes, in order: a retrained model with other inputs must stop
// the start-up instead of giving wrong scores.
func MustLoad(features []string) *Model {
	m, err := parse(embedded, features)
	if err != nil {
		panic(fmt.Sprintf("fraudmodel: model.json: %v", err))
	}
	return m
}

func parse(data []byte, features []string) (*Model, error) {
	var m Model
	if err := json.Unmarshal(data, &m); err != nil {
		return nil, err
	}
	if m.Type != "logistic_regression" {
		return nil, fmt.Errorf("unsupported type %q", m.Type)
	}
	if !slices.Equal(m.Features, features) {
		return nil, fmt.Errorf("features are %v, the code computes %v", m.Features, features)
	}
	if n := len(features); len(m.Mean) != n || len(m.Scale) != n || len(m.Coef) != n {
		return nil, errors.New("mean, scale and coef must have one value per feature")
	}
	for i, s := range m.Scale {
		if s <= 0 {
			return nil, fmt.Errorf("scale of %s must be positive", features[i])
		}
	}
	return &m, nil
}

// Risk returns the fraud probability, 0 to 1, and how much each feature
// pushed it up (positive) or down compared with an average transaction.
func (m *Model) Risk(x []float64) (risk float64, push []float64) {
	sum := m.Intercept
	push = make([]float64, len(m.Coef))
	for i := range m.Coef {
		push[i] = m.Coef[i] * (x[i] - m.Mean[i]) / m.Scale[i]
		sum += push[i]
	}
	return 1 / (1 + math.Exp(-sum)), push
}
