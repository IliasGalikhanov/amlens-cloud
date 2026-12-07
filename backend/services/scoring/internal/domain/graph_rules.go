package domain

import (
	"encoding/json"
	"fmt"
	"sort"
	"strings"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/scoring/internal/graph"
)

const (
	// KindTransferCycle fires when a transfer closes a loop: the money has
	// already travelled from the receiver back to the sender. Circular
	// transfers are a classic way to fake turnover or layer funds.
	KindTransferCycle Kind = "transfer_cycle"
	// KindFraudRing fires when sender and receiver sit in one dense group of
	// accounts that mostly move money among themselves (a mule network).
	// Groups are found with Louvain community detection.
	KindFraudRing Kind = "fraud_ring"
)

// Transfer is an aggregated edge of the transfer graph: Count transfers
// from From to To within a window.
type Transfer struct {
	From, To string
	Count    int
}

// GraphNeed says which part of the transfer graph a rule needs.
type GraphNeed struct {
	Window time.Duration
	Hops   int // distance from sender and receiver to load
}

// GraphNeeds lists, per window, how far around the transfer the enabled
// graph rules look; the application layer loads that neighbourhood once.
func GraphNeeds(rules []*Rule) []GraphNeed {
	hops := map[time.Duration]int{}
	for _, r := range rules {
		if !r.Enabled() {
			continue
		}
		switch c := r.Condition().(type) {
		case TransferCycle:
			hops[c.Window] = max(hops[c.Window], c.MaxLength-1)
		case FraudRing:
			hops[c.Window] = max(hops[c.Window], 2)
		}
	}
	out := make([]GraphNeed, 0, len(hops))
	for w, h := range hops {
		out = append(out, GraphNeed{Window: w, Hops: h})
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Window < out[j].Window })
	return out
}

func isTransfer(f Facts) bool { return f.Kind == "transfer" && f.CounterpartyID != "" }

// TransferCycle looks for a path receiver -> ... -> sender of at most
// MaxLength-1 transfers, so that with this transfer the loop has at most
// MaxLength steps.
type TransferCycle struct {
	MaxLength int
	Window    time.Duration
}

func (TransferCycle) Kind() Kind { return KindTransferCycle }

func (c TransferCycle) Check(f Facts) (bool, string) {
	if !isTransfer(f) {
		return false, ""
	}
	next := map[string][]string{}
	for _, t := range f.Graphs[c.Window] {
		next[t.From] = append(next[t.From], t.To)
	}
	for k := range next {
		sort.Strings(next[k]) // deterministic path in the explanation
	}

	// Breadth-first search finds the shortest way back.
	parent := map[string]string{f.CounterpartyID: ""}
	frontier := []string{f.CounterpartyID}
	for depth := 1; depth <= c.MaxLength-1 && len(frontier) > 0; depth++ {
		var nextFrontier []string
		for _, node := range frontier {
			for _, to := range next[node] {
				if _, seen := parent[to]; seen {
					continue
				}
				parent[to] = node
				if to == f.AccountID {
					path := []string{f.AccountID}
					for n := f.AccountID; n != ""; n = parent[n] {
						path = append([]string{n}, path...)
					}
					// path is receiver ... sender; show it from the sender.
					path = append([]string{f.AccountID}, path[:len(path)-1]...)
					return true, fmt.Sprintf("money returns to the sender in %d steps: %s (last %s)",
						len(path)-1, shortPath(path), hoursText(c.Window))
				}
				nextFrontier = append(nextFrontier, to)
			}
		}
		frontier = nextFrontier
	}
	return false, ""
}

func (c TransferCycle) Params() json.RawMessage {
	return mustJSON(map[string]int{"max_length": c.MaxLength, "window_hours": int(c.Window.Hours())})
}

// RingResolution is the Louvain resolution used to find rings. Plain
// modularity (1.0) splits a small, almost complete ring as soon as one
// outside account touches it; 0.7 keeps the ring whole while customers of
// an ordinary shop still form their own group (see the graph tests).
const RingResolution = 0.7

// FraudRing runs Louvain on the transfer neighbourhood (edge weight =
// number of transfers) and fires when sender and receiver share a
// community of at least MinMembers accounts with at least MinTransfers
// transfers inside it.
type FraudRing struct {
	MinMembers   int
	MinTransfers int
	Window       time.Duration
}

func (FraudRing) Kind() Kind { return KindFraudRing }

func (c FraudRing) Check(f Facts) (bool, string) {
	if !isTransfer(f) {
		return false, ""
	}
	transfers := f.Graphs[c.Window]
	edges := make([]graph.Edge, 0, len(transfers))
	for _, t := range transfers {
		if t.From != t.To {
			edges = append(edges, graph.Edge{A: t.From, B: t.To, Weight: float64(t.Count)})
		}
	}
	for _, group := range graph.CommunitiesAt(nil, edges, RingResolution) {
		members := map[string]bool{}
		for _, m := range group {
			members[m] = true
		}
		if !members[f.AccountID] {
			continue
		}
		if !members[f.CounterpartyID] || len(group) < c.MinMembers {
			return false, ""
		}
		inside := 0
		for _, t := range transfers {
			if members[t.From] && members[t.To] {
				inside += t.Count
			}
		}
		if inside < c.MinTransfers {
			return false, ""
		}
		return true, fmt.Sprintf("sender and receiver are in a group of %d accounts with %d transfers among them (last %s)",
			len(group), inside, hoursText(c.Window))
	}
	return false, ""
}

func (c FraudRing) Params() json.RawMessage {
	return mustJSON(map[string]int{"min_members": c.MinMembers, "min_transfers": c.MinTransfers, "window_hours": int(c.Window.Hours())})
}

func shortPath(ids []string) string {
	parts := make([]string, len(ids))
	for i, id := range ids {
		if len(id) > 8 {
			id = id[:8]
		}
		parts[i] = id
	}
	return strings.Join(parts, " -> ")
}

func hoursText(d time.Duration) string { return fmt.Sprintf("%d h", int(d.Hours())) }
