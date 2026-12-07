package domain

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

const week = 168 * time.Hour

func transferFacts(from, to string, edges ...Transfer) Facts {
	// The application always includes the transfer being scored.
	edges = append(edges, Transfer{From: from, To: to, Count: 1})
	return Facts{Kind: "transfer", AccountID: from, CounterpartyID: to, Graphs: map[time.Duration][]Transfer{week: edges}}
}

func TestTransferCycle(t *testing.T) {
	cycle4 := rule(t, KindTransferCycle, `{"max_length":4,"window_hours":168}`, 60)

	// A -> B now; earlier B -> C -> A: loop of 3 steps.
	fired, detail := cycle4.Condition().Check(transferFacts("aaaaaaaa-1", "bbbbbbbb-1",
		Transfer{"bbbbbbbb-1", "cccccccc-1", 2}, Transfer{"cccccccc-1", "aaaaaaaa-1", 1}))
	if !fired || !strings.Contains(detail, "3 steps: aaaaaaaa -> bbbbbbbb -> cccccccc -> aaaaaaaa") {
		t.Fatalf("3-step loop: %v %q", fired, detail)
	}

	// Ping-pong A -> B -> A.
	if fired, _ := cycle4.Condition().Check(transferFacts("a", "b", Transfer{"b", "a", 1})); !fired {
		t.Fatal("ping-pong not found")
	}

	// A loop of 5 steps is longer than allowed.
	long := transferFacts("a", "b", Transfer{"b", "c", 1}, Transfer{"c", "d", 1}, Transfer{"d", "e", 1}, Transfer{"e", "a", 1})
	if fired, _ := cycle4.Condition().Check(long); fired {
		t.Fatal("5-step loop fired with max_length 4")
	}
	// Direction matters: A -> C exists, but nothing goes back to A.
	if fired, _ := cycle4.Condition().Check(transferFacts("a", "b", Transfer{"b", "c", 1}, Transfer{"a", "c", 1})); fired {
		t.Fatal("no loop, but fired")
	}
	// Only transfers are checked.
	f := transferFacts("a", "b", Transfer{"b", "a", 1})
	f.Kind = "purchase"
	if fired, _ := cycle4.Condition().Check(f); fired {
		t.Fatal("purchase fired")
	}
}

func TestFraudRing(t *testing.T) {
	ring := rule(t, KindFraudRing, `{"min_members":4,"min_transfers":6,"window_hours":168}`, 50)

	// Four accounts passing money around, loosely linked to a normal shop.
	mules := []Transfer{
		{"m1", "m2", 3}, {"m2", "m3", 2}, {"m3", "m4", 2}, {"m4", "m1", 2}, {"m1", "m3", 1},
		{"m4", "shop", 1}, {"x", "shop", 1}, {"y", "shop", 1},
	}
	fired, detail := ring.Condition().Check(transferFacts("m2", "m4", mules...))
	if !fired || !strings.Contains(detail, "group of 4 accounts") {
		t.Fatalf("ring: %v %q", fired, detail)
	}

	// A normal customer paying into the group's neighbourhood: different community.
	if fired, _ := ring.Condition().Check(transferFacts("x", "y", mules...)); fired {
		t.Fatal("outsiders fired")
	}
	// A small dense trio is not enough.
	trio := []Transfer{{"a", "b", 5}, {"b", "c", 5}, {"c", "a", 5}}
	if fired, _ := ring.Condition().Check(transferFacts("a", "b", trio...)); fired {
		t.Fatal("trio fired with min_members 4")
	}
}

func TestGraphNeedsAndParams(t *testing.T) {
	rules := []*Rule{
		rule(t, KindTransferCycle, `{"max_length":5,"window_hours":168}`, 60),
		rule(t, KindFraudRing, `{"min_members":4,"min_transfers":6,"window_hours":168}`, 50),
		rule(t, KindFraudRing, `{"min_members":4,"min_transfers":6,"window_hours":24}`, 50),
		rule(t, KindVelocity, `{"max_count":5,"window_minutes":10}`, 50),
	}
	needs := GraphNeeds(rules)
	if len(needs) != 2 || needs[0] != (GraphNeed{24 * time.Hour, 2}) || needs[1] != (GraphNeed{week, 4}) {
		t.Fatalf("needs: %+v", needs)
	}
	for kind, bad := range map[Kind]string{
		KindTransferCycle: `{"max_length":7,"window_hours":24}`,
		KindFraudRing:     `{"min_members":2,"min_transfers":6,"window_hours":24}`,
	} {
		if _, err := ParseCondition(kind, json.RawMessage(bad)); err == nil {
			t.Errorf("%s accepted %s", kind, bad)
		}
	}
	if p := string(rules[0].Condition().Params()); p != `{"max_length":5,"window_hours":168}` {
		t.Fatalf("params: %s", p)
	}
}
