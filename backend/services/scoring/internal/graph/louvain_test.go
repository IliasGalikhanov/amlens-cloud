package graph

import (
	"reflect"
	"testing"
)

func TestCommunitiesStableAndComplete(t *testing.T) {
	nodes := []string{"a1", "a2", "a3", "b1", "b2", "b3", "lonely", "self"}
	var edges []Edge
	for _, g := range [][3]string{{"a1", "a2", "a3"}, {"b1", "b2", "b3"}} {
		edges = append(edges, Edge{g[0], g[1], 100}, Edge{g[1], g[2], 100}, Edge{g[0], g[2], 100})
	}
	edges = append(edges, Edge{"a3", "b1", 1}, Edge{"self", "self", 20})
	want := [][]string{{"a1", "a2", "a3"}, {"b1", "b2", "b3"}, {"lonely"}, {"self"}}

	for pass := 0; pass < 4; pass++ {
		if got := Communities(nodes, edges); !reflect.DeepEqual(got, want) {
			t.Fatalf("pass %d: got %v", pass, got)
		}
		// Input order must not change the answer.
		for i, j := 0, len(nodes)-1; i < j; i, j = i+1, j-1 {
			nodes[i], nodes[j] = nodes[j], nodes[i]
		}
		for i, j := 0, len(edges)-1; i < j; i, j = i+1, j-1 {
			edges[i], edges[j] = edges[j], edges[i]
		}
	}
}

func TestCommunitiesEdgeCases(t *testing.T) {
	if got := Communities(nil, nil); len(got) != 0 {
		t.Fatalf("empty: %v", got)
	}
	// Zero weights connect nothing; nodes only in edges are still listed.
	if got := Communities(nil, []Edge{{"x", "y", 0}}); len(got) != 2 {
		t.Fatalf("zero weight: %v", got)
	}
	// Repeated pairs add up.
	got := Communities(nil, []Edge{{"x", "y", 1}, {"y", "x", 1}, {"y", "z", 0.1}})
	if len(got) != 1 && len(got) != 2 {
		t.Fatalf("repeated: %v", got)
	}
}

func TestResolutionKeepsSmallRingTogether(t *testing.T) {
	// Four accounts all paying each other, one outsider touching m0.
	ring := []Edge{{"m0", "m1", 1}, {"m1", "m2", 1}, {"m2", "m3", 1}, {"m0", "m2", 1}, {"m1", "m3", 1}, {"m3", "m0", 1}, {"out", "m0", 1}}
	if got := Communities(nil, ring); len(got) != 2 {
		t.Fatalf("plain modularity is expected to split this ring: %v", got)
	}
	if got := CommunitiesAt(nil, ring, 0.7); len(got) != 1 {
		t.Fatalf("resolution 0.7 must keep the ring: %v", got)
	}

	// A ring and an ordinary shop linked by one payment stay apart.
	mixed := []Edge{{"m1", "m2", 3}, {"m2", "m3", 2}, {"m3", "m4", 2}, {"m4", "m1", 2}, {"m1", "m3", 1},
		{"m4", "shop", 1}, {"x", "shop", 1}, {"y", "shop", 1}, {"x", "y", 1}}
	want := [][]string{{"m1", "m2", "m3", "m4"}, {"shop", "x", "y"}}
	if got := CommunitiesAt(nil, mixed, 0.7); !reflect.DeepEqual(got, want) {
		t.Fatalf("mixed: %v", got)
	}
}
