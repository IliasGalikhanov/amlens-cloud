package domain

import (
	"bytes"
	"encoding/json"
	"fmt"
	"strings"
	"time"
	"unicode/utf8"
)

// Kind names a type of condition. Each kind has its own parameters.
type Kind string

const (
	// KindAmountAbove fires on large single amounts.
	KindAmountAbove Kind = "amount_above"
	// KindVelocity fires when an account makes many transactions quickly,
	// a typical sign of card testing or account takeover.
	KindVelocity Kind = "velocity"
	// KindNightTime fires for transactions in unusual hours.
	KindNightTime Kind = "night_time"
	// KindMerchantKeywords fires for merchants in risky categories.
	KindMerchantKeywords Kind = "merchant_keywords"
)

// Condition is one check. Implementations are value objects: their
// parameters are validated once, when the rule is created or changed.
type Condition interface {
	Kind() Kind
	// Check reports whether the condition holds and a short explanation.
	Check(f Facts) (fired bool, detail string)
	// Params returns the parameters as stored and shown in the API.
	Params() json.RawMessage
}

// ParseCondition builds the condition for kind from JSON parameters.
func ParseCondition(kind Kind, params json.RawMessage) (Condition, error) {
	decode := func(dst any) error {
		dec := json.NewDecoder(bytes.NewReader(params))
		dec.DisallowUnknownFields()
		if err := dec.Decode(dst); err != nil {
			return invalid("params", fmt.Sprintf("invalid parameters for %s: %v", kind, err))
		}
		return nil
	}
	switch kind {
	case KindAmountAbove:
		var p struct {
			MinAmount string `json:"min_amount"`
			Currency  string `json:"currency"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		c, err := ParseCurrency(p.Currency)
		if err != nil {
			return nil, invalid("params.currency", "must be KZT, USD, EUR or RUB")
		}
		m, err := ParseMoney(p.MinAmount, c)
		if err != nil || !m.IsPositive() {
			return nil, invalid("params.min_amount", "must be a positive amount")
		}
		return AmountAbove{Min: m}, nil

	case KindVelocity:
		var p struct {
			MaxCount      int `json:"max_count"`
			WindowMinutes int `json:"window_minutes"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		if p.MaxCount < 1 || p.MaxCount > 1000 {
			return nil, invalid("params.max_count", "must be 1 to 1000")
		}
		if p.WindowMinutes < 1 || p.WindowMinutes > 24*60 {
			return nil, invalid("params.window_minutes", "must be 1 to 1440")
		}
		return Velocity{MaxCount: p.MaxCount, Window: time.Duration(p.WindowMinutes) * time.Minute}, nil

	case KindNightTime:
		var p struct {
			FromHour *int `json:"from_hour"`
			ToHour   *int `json:"to_hour"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		if p.FromHour == nil || p.ToHour == nil || *p.FromHour < 0 || *p.FromHour > 23 ||
			*p.ToHour < 0 || *p.ToHour > 23 || *p.FromHour == *p.ToHour {
			return nil, invalid("params", "from_hour and to_hour must be different hours 0..23")
		}
		return NightTime{FromHour: *p.FromHour, ToHour: *p.ToHour}, nil

	case KindMerchantKeywords:
		var p struct {
			Keywords []string `json:"keywords"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		if len(p.Keywords) == 0 || len(p.Keywords) > 50 {
			return nil, invalid("params.keywords", "must list 1 to 50 keywords")
		}
		words := make([]string, 0, len(p.Keywords))
		for _, w := range p.Keywords {
			w = strings.ToLower(strings.TrimSpace(w))
			if n := utf8.RuneCountInString(w); n < 2 || n > 50 {
				return nil, invalid("params.keywords", "each keyword must be 2 to 50 characters")
			}
			words = append(words, w)
		}
		return MerchantKeywords{Keywords: words}, nil

	case KindTransferCycle:
		var p struct {
			MaxLength   int `json:"max_length"`
			WindowHours int `json:"window_hours"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		if p.MaxLength < 2 || p.MaxLength > 6 {
			return nil, invalid("params.max_length", "must be 2 to 6")
		}
		if p.WindowHours < 1 || p.WindowHours > 30*24 {
			return nil, invalid("params.window_hours", "must be 1 to 720")
		}
		return TransferCycle{MaxLength: p.MaxLength, Window: time.Duration(p.WindowHours) * time.Hour}, nil

	case KindFraudRing:
		var p struct {
			MinMembers   int `json:"min_members"`
			MinTransfers int `json:"min_transfers"`
			WindowHours  int `json:"window_hours"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		if p.MinMembers < 3 || p.MinMembers > 100 {
			return nil, invalid("params.min_members", "must be 3 to 100")
		}
		if p.MinTransfers < 2 || p.MinTransfers > 10000 {
			return nil, invalid("params.min_transfers", "must be 2 to 10000")
		}
		if p.WindowHours < 1 || p.WindowHours > 30*24 {
			return nil, invalid("params.window_hours", "must be 1 to 720")
		}
		return FraudRing{MinMembers: p.MinMembers, MinTransfers: p.MinTransfers, Window: time.Duration(p.WindowHours) * time.Hour}, nil

	case KindModel:
		var p struct {
			MinRisk int `json:"min_risk"`
		}
		if err := decode(&p); err != nil {
			return nil, err
		}
		if p.MinRisk < 1 || p.MinRisk > 99 {
			return nil, invalid("params.min_risk", "must be 1 to 99")
		}
		return ModelRisk{MinRisk: p.MinRisk}, nil
	}
	return nil, invalid("kind", "must be amount_above, velocity, night_time, merchant_keywords, transfer_cycle, fraud_ring or ml_model")
}

func mustJSON(v any) json.RawMessage {
	b, err := json.Marshal(v)
	if err != nil {
		panic(err)
	}
	return b
}

// AmountAbove fires when the amount, in the same currency, reaches Min.
type AmountAbove struct{ Min Money }

func (AmountAbove) Kind() Kind { return KindAmountAbove }

func (c AmountAbove) Check(f Facts) (bool, string) {
	if f.Amount.Currency() != c.Min.Currency() || f.Amount.Minor() < c.Min.Minor() {
		return false, ""
	}
	return true, fmt.Sprintf("amount %s is at least %s", f.Amount, c.Min)
}

func (c AmountAbove) Params() json.RawMessage {
	return mustJSON(map[string]string{"min_amount": c.Min.Amount(), "currency": string(c.Min.Currency())})
}

// Velocity fires when the account already made MaxCount or more
// transactions within Window before this one.
type Velocity struct {
	MaxCount int
	Window   time.Duration
}

func (Velocity) Kind() Kind { return KindVelocity }

func (c Velocity) Check(f Facts) (bool, string) {
	n := f.RecentCounts[c.Window]
	if n < c.MaxCount {
		return false, ""
	}
	return true, fmt.Sprintf("%d earlier transactions in the last %d min (limit %d)", n, int(c.Window.Minutes()), c.MaxCount)
}

func (c Velocity) Params() json.RawMessage {
	return mustJSON(map[string]int{"max_count": c.MaxCount, "window_minutes": int(c.Window.Minutes())})
}

// NightTime fires for hours in [FromHour, ToHour) of the bank time zone;
// the range may wrap past midnight, e.g. 23 to 5.
type NightTime struct{ FromHour, ToHour int }

func (NightTime) Kind() Kind { return KindNightTime }

func (c NightTime) Check(f Facts) (bool, string) {
	h := f.LocalHour
	in := (c.FromHour < c.ToHour && h >= c.FromHour && h < c.ToHour) ||
		(c.FromHour > c.ToHour && (h >= c.FromHour || h < c.ToHour))
	if !in {
		return false, ""
	}
	return true, fmt.Sprintf("made at %02d:xx, inside %02d:00-%02d:00", h, c.FromHour, c.ToHour)
}

func (c NightTime) Params() json.RawMessage {
	return mustJSON(map[string]int{"from_hour": c.FromHour, "to_hour": c.ToHour})
}

// MerchantKeywords fires when the merchant name contains a keyword.
type MerchantKeywords struct{ Keywords []string }

func (MerchantKeywords) Kind() Kind { return KindMerchantKeywords }

func (c MerchantKeywords) Check(f Facts) (bool, string) {
	name := strings.ToLower(f.MerchantName)
	if name == "" {
		return false, ""
	}
	for _, w := range c.Keywords {
		if strings.Contains(name, w) {
			return true, fmt.Sprintf("merchant %q matches %q", f.MerchantName, w)
		}
	}
	return false, ""
}

func (c MerchantKeywords) Params() json.RawMessage {
	return mustJSON(map[string][]string{"keywords": c.Keywords})
}
