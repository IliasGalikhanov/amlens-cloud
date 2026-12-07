// Package graph finds communities in a weighted graph with the Louvain
// method (Blondel et al., 2008): nodes move to the neighbouring community
// that raises modularity most, communities are merged into single nodes,
// and this repeats until nothing changes.
//
// Ported from the AMLens prototype. The result is deterministic: input
// order does not matter and the random visiting order uses a fixed seed.
package graph

import (
	"math/rand"
	"sort"
)

// Edge is an undirected weighted link. Repeated pairs are added together.
type Edge struct {
	A, B   string
	Weight float64
}

type network []map[int]float64

// Communities groups nodes with the classic modularity (resolution 1).
// Nodes that appear only in edges are included; isolated nodes form their
// own group. Groups and their members are sorted.
func Communities(nodes []string, edges []Edge) [][]string {
	return CommunitiesAt(nodes, edges, 1)
}

// CommunitiesAt uses modularity with a resolution parameter gamma
// (Reichardt and Bornholdt, 2006): gamma below 1 favours larger groups.
// Plain modularity splits a small, almost complete group as soon as one
// outside account touches it; a lower gamma keeps such a ring together.
func CommunitiesAt(nodes []string, edges []Edge, gamma float64) [][]string {
	seen := map[string]bool{}
	ids := []string{}
	add := func(id string) {
		if !seen[id] {
			seen[id] = true
			ids = append(ids, id)
		}
	}
	for _, n := range nodes {
		add(n)
	}
	for _, e := range edges {
		add(e.A)
		add(e.B)
	}
	sort.Strings(ids)

	index := make(map[string]int, len(ids))
	members := make([][]string, len(ids))
	g := make(network, len(ids))
	for i, id := range ids {
		index[id] = i
		members[i] = []string{id}
		g[i] = map[int]float64{}
	}

	// Sum weights per unordered pair, then scale to (0, 1] for stability.
	type pair struct{ a, b int }
	weights := map[pair]float64{}
	maxWeight := 0.0
	for _, e := range edges {
		if e.Weight <= 0 {
			continue
		}
		i, j := index[e.A], index[e.B]
		if i > j {
			i, j = j, i
		}
		p := pair{i, j}
		weights[p] += e.Weight
		if weights[p] > maxWeight {
			maxWeight = weights[p]
		}
	}
	for p, w := range weights {
		v := w / maxWeight
		g[p.a][p.b] = v
		if p.a != p.b {
			g[p.b][p.a] = v
		}
	}

	rng := rand.New(rand.NewSource(42))
	for len(g) > 0 {
		partition := move(g, rng, gamma)
		unique := map[int]int{}
		next := [][]string{}
		for i, c := range partition {
			j, ok := unique[c]
			if !ok {
				j = len(unique)
				unique[c] = j
				next = append(next, []string{})
			}
			next[j] = append(next[j], members[i]...)
		}
		if len(next) == len(g) {
			break // no node moved: the partition is final
		}
		merged := make(network, len(next))
		for i := range merged {
			merged[i] = map[int]float64{}
		}
		for i := range g {
			for _, j := range keys(g[i]) {
				if j < i {
					continue
				}
				a, b := unique[partition[i]], unique[partition[j]]
				merged[a][b] += g[i][j]
				if a != b {
					merged[b][a] += g[i][j]
				}
			}
		}
		g, members = merged, next
	}

	for _, group := range members {
		sort.Strings(group)
	}
	sort.Slice(members, func(i, j int) bool { return members[i][0] < members[j][0] })
	return members
}

func keys(m map[int]float64) []int {
	k := make([]int, 0, len(m))
	for i := range m {
		k = append(k, i)
	}
	sort.Ints(k)
	return k
}

// move is one Louvain phase: local moves until no node changes community.
func move(g network, rng *rand.Rand, gamma float64) []int {
	n := len(g)
	membership := make([]int, n)
	degree := make([]float64, n)
	totals := make([]float64, n)
	adj := make([][]int, n)
	m2 := 0.0
	for i := range g {
		membership[i] = i
		adj[i] = keys(g[i])
		for _, j := range adj[i] {
			degree[i] += g[i][j]
			if i == j {
				degree[i] += g[i][j]
			}
		}
		totals[i] = degree[i]
		m2 += degree[i]
	}
	if m2 == 0 {
		return membership
	}
	order := rng.Perm(n)
	for {
		changed := false
		for _, i := range order {
			old := membership[i]
			weights := map[int]float64{old: 0}
			for _, j := range adj[i] {
				if j != i {
					weights[membership[j]] += g[i][j]
				}
			}
			totals[old] -= degree[i]
			best := old
			gain := weights[old] - gamma*degree[i]*totals[old]/m2
			for _, candidate := range keys(weights) {
				if v := weights[candidate] - gamma*degree[i]*totals[candidate]/m2; v > gain+1e-12 {
					best, gain = candidate, v
				}
			}
			totals[best] += degree[i]
			membership[i] = best
			if best != old {
				changed = true
			}
		}
		if !changed {
			return membership
		}
	}
}
