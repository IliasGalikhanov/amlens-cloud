package domain

import (
	"encoding/json"
	"fmt"
	"math"
	"sort"
	"strings"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/fraudmodel"
)

// KindModel fires when the trained model finds the transaction similar to
// fraud. Unlike the other kinds it weighs all signs together, so it can
// catch a transaction that stays just below every fixed limit.
const KindModel Kind = "ml_model"

// Windows of the account history the model was trained on.
const (
	ModelUsualWindow = 30 * 24 * time.Hour
	ModelDayWindow   = 24 * time.Hour
	ModelBurstWindow = 10 * time.Minute
)

// AccountHistory sums up what the account did before a transaction.
type AccountHistory struct {
	Count30d       int
	MedianMinor    float64 // median amount of those 30 days, 0 without history
	Count24h       int
	Count10m       int
	KnownRecipient bool // a transfer to this counterparty within 30 days
}

// The model's inputs, in the order of make_features in ml/fraud_model.ipynb.
const (
	featLogAmount = iota
	featLogRatio
	featLittleHistory
	featCount10m
	featCount24h
	featNight
	featTransfer
	featWithdrawal
	featNewRecipient
	featBigToNew
)

var model = fraudmodel.MustLoad([]string{"log_amount", "log_ratio", "little_history", "count_10m", "count_24h",
	"night", "is_transfer", "is_withdrawal", "new_recipient", "big_to_new"})

// NeedsAccountHistory reports whether an enabled rule uses the model.
func NeedsAccountHistory(rules []*Rule) bool {
	for _, r := range rules {
		if r.Enabled() && r.Kind() == KindModel {
			return true
		}
	}
	return false
}

func modelFeatures(f Facts, h AccountHistory) []float64 {
	flag := func(b bool) float64 {
		if b {
			return 1
		}
		return 0
	}
	x := make([]float64, featBigToNew+1)
	x[featLogAmount] = math.Log(float64(f.Amount.Minor()) / 100)
	if h.Count30d >= model.MinHistory && h.MedianMinor > 0 {
		x[featLogRatio] = math.Log(float64(f.Amount.Minor()) / h.MedianMinor)
	} else {
		x[featLittleHistory] = 1
	}
	x[featCount10m] = float64(min(h.Count10m, 20))
	x[featCount24h] = float64(min(h.Count24h, 50))
	x[featNight] = math.Cos(2 * math.Pi * float64(f.LocalHour-3) / 24) // 1 at 03:00, -1 at 15:00
	x[featTransfer] = flag(f.Kind == "transfer")
	x[featWithdrawal] = flag(f.Kind == "withdrawal")
	if f.Kind == "transfer" && !h.KnownRecipient {
		x[featNewRecipient] = 1
		x[featBigToNew] = max(x[featLogRatio], 0)
	}
	return x
}

// ModelRisk fires when the model's fraud probability reaches MinRisk percent.
type ModelRisk struct{ MinRisk int }

func (ModelRisk) Kind() Kind { return KindModel }

func (c ModelRisk) Check(f Facts) (bool, string) {
	// The model learned amounts in one currency only.
	if f.History == nil || string(f.Amount.Currency()) != model.Currency || !f.Amount.IsPositive() {
		return false, ""
	}
	x := modelFeatures(f, *f.History)
	risk, push := model.Risk(x)
	if risk*100 < float64(c.MinRisk) {
		return false, ""
	}
	// A probability is never certain: do not round it up to 100%.
	detail := fmt.Sprintf("model risk %d%%", min(int(math.Round(risk*100)), 99))
	if reasons := modelReasons(f, *f.History, x, push); len(reasons) > 0 {
		detail += ": " + strings.Join(reasons, ", ")
	}
	return true, detail
}

func (c ModelRisk) Params() json.RawMessage {
	return mustJSON(map[string]int{"min_risk": c.MinRisk})
}

// modelReasons names up to three signs that raised the risk most.
func modelReasons(f Facts, h AccountHistory, x, push []float64) []string {
	order := make([]int, len(push))
	for i := range order {
		order[i] = i
	}
	sort.SliceStable(order, func(i, j int) bool { return push[order[i]] > push[order[j]] })

	var out []string
	for _, i := range order {
		// Weak pushes and signs that are absent explain nothing.
		if len(out) == 3 || push[i] < 0.3 {
			break
		}
		if x[i] == 0 {
			continue
		}
		switch i {
		case featLogAmount:
			out = append(out, "large amount")
		case featLogRatio: // raises the risk only for amounts below the usual
			out = append(out, "amount far below usual")
		case featLittleHistory:
			out = append(out, "little account history")
		case featCount10m:
			out = append(out, fmt.Sprintf("%d transactions in 10 min before it", h.Count10m))
		case featCount24h:
			out = append(out, fmt.Sprintf("%d transactions in 24 h before it", h.Count24h))
		case featNight:
			out = append(out, fmt.Sprintf("late hour %02d:xx", f.LocalHour))
		case featWithdrawal:
			out = append(out, "cash withdrawal")
		case featNewRecipient:
			out = append(out, "new recipient")
		case featBigToNew:
			out = append(out, fmt.Sprintf("amount %.1f times the usual", math.Exp(x[featBigToNew])))
		}
	}
	return out
}
