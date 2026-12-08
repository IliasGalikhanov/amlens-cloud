package domain

import (
	"context"
	"fmt"
	"sort"
	"time"
)

// Limits of the statistics windows.
const (
	DefaultStatsWindow = 24 * time.Hour
	MaxStatsWindow     = 92 * 24 * time.Hour
	// MaxHourlyWindow keeps an hourly chart at 168 buckets (7 days).
	MaxHourlyWindow = 7 * 24 * time.Hour
)

// Window is the half-open time range [From, To) statistics look at.
type Window struct {
	From, To time.Time
}

// NewWindow checks that from is before to and the window is at most
// longest. Errors name the field the client should fix.
func NewWindow(from, to time.Time, longest time.Duration) (Window, error) {
	if !from.Before(to) {
		return Window{}, invalid("from", "must be before to")
	}
	if to.Sub(from) > longest {
		return Window{}, invalid("to", fmt.Sprintf("window must be at most %s; ask for a shorter one", days(longest)))
	}
	return Window{From: from.UTC(), To: to.UTC()}, nil
}

// Previous is the window of the same length right before w.
func (w Window) Previous() Window {
	d := w.To.Sub(w.From)
	return Window{From: w.From.Add(-d), To: w.From}
}

// Contains reports whether t falls into [From, To).
func (w Window) Contains(t time.Time) bool { return !t.Before(w.From) && t.Before(w.To) }

func days(d time.Duration) string {
	if d%(24*time.Hour) == 0 {
		return fmt.Sprintf("%d days", d/(24*time.Hour))
	}
	return d.String()
}

// Bucket is the step of the activity chart.
type Bucket string

const (
	BucketHour Bucket = "hour"
	BucketDay  Bucket = "day"
)

// ParseBucket accepts hour or day; empty means hour.
func ParseBucket(s string) (Bucket, error) {
	switch Bucket(s) {
	case "", BucketHour:
		return BucketHour, nil
	case BucketDay:
		return BucketDay, nil
	}
	return "", invalid("bucket", "must be hour or day")
}

// Longest is the longest window the bucket allows.
func (b Bucket) Longest() time.Duration {
	if b == BucketHour {
		return MaxHourlyWindow
	}
	return MaxStatsWindow
}

// Start returns the start of the bucket holding t, as an instant in loc.
// Buckets follow the bank's wall clock, so a day starts at local midnight.
func (b Bucket) Start(t time.Time, loc *time.Location) time.Time {
	l := t.In(loc)
	if b == BucketDay {
		return time.Date(l.Year(), l.Month(), l.Day(), 0, 0, 0, 0, loc)
	}
	return time.Date(l.Year(), l.Month(), l.Day(), l.Hour(), 0, 0, 0, loc)
}

func (b Bucket) next(start time.Time, loc *time.Location) time.Time {
	if b == BucketDay {
		return start.AddDate(0, 0, 1)
	}
	return b.Start(start.Add(time.Hour), loc)
}

// StatusCounts counts transactions per stored status.
type StatusCounts struct {
	Pending, Review, Approved, Declined int
}

// Add counts n transactions with status s.
func (c *StatusCounts) Add(s Status, n int) {
	switch s {
	case StatusPending:
		c.Pending += n
	case StatusReview:
		c.Review += n
	case StatusApproved:
		c.Approved += n
	case StatusDeclined:
		c.Declined += n
	}
}

// Total is the number of transactions counted.
func (c StatusCounts) Total() int { return c.Pending + c.Review + c.Approved + c.Declined }

// IsFlagged reports whether a transaction with status s needs attention or
// was refused: it is "at risk" on the overview and "flagged" on the heatmap.
func IsFlagged(s Status) bool { return s == StatusReview || s == StatusDeclined }

// Sum is a total of amounts in one currency. Unlike Money it has no upper
// bound, since many large amounts may add up past a single one's limit.
type Sum struct {
	Minor    int64
	Currency Currency
}

// Amount formats the sum like Money.Amount.
func (s Sum) Amount() string { return fmt.Sprintf("%d.%02d", s.Minor/100, s.Minor%100) }

// WindowTotals are the headline numbers of one window.
type WindowTotals struct {
	ByStatus StatusCounts
	// AtRisk sums the amounts in review or declined, one entry per currency,
	// ordered by currency code.
	AtRisk []Sum
}

// TotalsBuilder collects WindowTotals from grouped rows.
type TotalsBuilder struct {
	counts StatusCounts
	risk   map[Currency]int64
}

// Add records n transactions with status s summing minor in currency c.
func (b *TotalsBuilder) Add(s Status, c Currency, n int, minor int64) {
	b.counts.Add(s, n)
	if !IsFlagged(s) {
		return
	}
	if b.risk == nil {
		b.risk = map[Currency]int64{}
	}
	b.risk[c] += minor
}

// Totals returns what was added.
func (b *TotalsBuilder) Totals() WindowTotals {
	t := WindowTotals{ByStatus: b.counts, AtRisk: make([]Sum, 0, len(b.risk))}
	for c, minor := range b.risk {
		t.AtRisk = append(t.AtRisk, Sum{Minor: minor, Currency: c})
	}
	sort.Slice(t.AtRisk, func(i, j int) bool { return t.AtRisk[i].Currency < t.AtRisk[j].Currency })
	return t
}

// Waiting describes the analyst queue right now.
type Waiting struct {
	Count int
	// Oldest is when the longest-waiting transaction was created; nil when
	// the queue is empty.
	Oldest *time.Time
}

// ActivityBucket is one point of the activity chart.
type ActivityBucket struct {
	Start    time.Time
	ByStatus StatusCounts
}

// FillActivity returns one bucket per step from the bucket holding w.From
// up to w.To, oldest first. Buckets missing from found are zeros, so the
// chart needs no gap filling.
func FillActivity(w Window, b Bucket, loc *time.Location, found []ActivityBucket) []ActivityBucket {
	byStart := make(map[int64]StatusCounts, len(found))
	for _, f := range found {
		byStart[f.Start.Unix()] = f.ByStatus
	}
	var out []ActivityBucket
	for start := b.Start(w.From, loc); start.Before(w.To); start = b.next(start, loc) {
		out = append(out, ActivityBucket{Start: start, ByStatus: byStart[start.Unix()]})
	}
	return out
}

// ScoreBin counts transactions with a risk score in [From, To].
type ScoreBin struct {
	From, To, Count int
}

// ParseBinWidth accepts 5, 10 or 20; 0 means 10.
func ParseBinWidth(width int) (int, error) {
	switch width {
	case 0:
		return 10, nil
	case 5, 10, 20:
		return width, nil
	}
	return 0, invalid("width", "must be 5, 10 or 20")
}

// ScoreBins groups per-score counts into bins of width from 0 up; the
// last bin also holds the score 100.
func ScoreBins(width int, perScore map[int]int) []ScoreBin {
	n := 100 / width
	bins := make([]ScoreBin, n)
	for i := range bins {
		bins[i] = ScoreBin{From: i * width, To: i*width + width - 1}
	}
	bins[n-1].To = 100
	for score, count := range perScore {
		bins[min(score/width, n-1)].Count += count
	}
	return bins
}

// HeatCell counts transactions in one hour of one weekday (ISO, 1 =
// Monday) of the bank's week. Flagged are those in review or declined.
type HeatCell struct {
	Weekday, Hour  int
	Count, Flagged int
}

// ISOWeekday numbers days from Monday = 1 to Sunday = 7.
func ISOWeekday(t time.Time) int {
	if d := int(t.Weekday()); d != 0 {
		return d
	}
	return 7
}

// FillHeatmap returns all 168 cells, Monday 00 first; cells missing from
// found are zeros.
func FillHeatmap(found []HeatCell) []HeatCell {
	cells := make([]HeatCell, 7*24)
	for i := range cells {
		cells[i] = HeatCell{Weekday: i/24 + 1, Hour: i % 24}
	}
	for _, f := range found {
		if f.Weekday >= 1 && f.Weekday <= 7 && f.Hour >= 0 && f.Hour < 24 {
			c := &cells[(f.Weekday-1)*24+f.Hour]
			c.Count += f.Count
			c.Flagged += f.Flagged
		}
	}
	return cells
}

// StatsReader aggregates stored transactions. Every method looks at
// transactions created in the window; buckets follow loc's wall clock.
type StatsReader interface {
	Totals(ctx context.Context, w Window) (WindowTotals, error)
	// Waiting looks at the whole review queue, whatever the window.
	Waiting(ctx context.Context) (Waiting, error)
	// Activity returns only non-empty buckets, in any order.
	Activity(ctx context.Context, w Window, b Bucket, loc *time.Location) ([]ActivityBucket, error)
	// ScoreCounts counts transactions per risk score; unscored are those
	// without one.
	ScoreCounts(ctx context.Context, w Window) (perScore map[int]int, unscored int, err error)
	// Heatmap returns only non-empty cells, in any order.
	Heatmap(ctx context.Context, w Window, loc *time.Location) ([]HeatCell, error)
}
