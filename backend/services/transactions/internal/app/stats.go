package app

import (
	"context"
	"strconv"
	"time"

	"github.com/IliasGalikhanov/amlens-cloud/backend/services/transactions/internal/domain"
)

// StatsService answers the overview screens: totals, activity over time,
// risk score bins and the weekday-by-hour heatmap. It only reads.
type StatsService struct {
	reader   domain.StatsReader
	bankZone *time.Location
	now      func() time.Time
}

// StatsOption customises a StatsService.
type StatsOption func(*StatsService)

// WithStatsClock replaces the clock; used in tests.
func WithStatsClock(now func() time.Time) StatsOption {
	return func(s *StatsService) { s.now = now }
}

// NewStatsService creates the service. Buckets, weekdays and hours are
// counted in bankZone, the zone of the daily limit.
func NewStatsService(reader domain.StatsReader, bankZone *time.Location, opts ...StatsOption) *StatsService {
	s := &StatsService{reader: reader, bankZone: bankZone, now: time.Now}
	for _, o := range opts {
		o(s)
	}
	return s
}

// TimeZone is the name of the zone buckets are counted in.
func (s *StatsService) TimeZone() string { return s.bankZone.String() }

// WindowInput is the raw from/to of a request: RFC 3339 instants, either
// may be empty.
type WindowInput struct {
	From, To string
}

// window applies the defaults (the 24 hours before now, or before to) and
// the length limit.
func (s *StatsService) window(in WindowInput, longest time.Duration) (domain.Window, error) {
	to := s.now()
	if in.To != "" {
		t, err := time.Parse(time.RFC3339, in.To)
		if err != nil {
			return domain.Window{}, domain.Invalid("to", "must be an RFC 3339 time, e.g. 2026-12-07T00:00:00Z")
		}
		to = t
	}
	from := to.Add(-domain.DefaultStatsWindow)
	if in.From != "" {
		t, err := time.Parse(time.RFC3339, in.From)
		if err != nil {
			return domain.Window{}, domain.Invalid("from", "must be an RFC 3339 time, e.g. 2026-12-06T00:00:00Z")
		}
		from = t
	}
	return domain.NewWindow(from, to, longest)
}

// Summary is the overview tiles: a window, the one before it and the
// review queue.
type Summary struct {
	Window   domain.Window
	Current  domain.WindowTotals
	Previous domain.WindowTotals
	Waiting  domain.Waiting
}

// Summary counts the window and the same length of time before it.
func (s *StatsService) Summary(ctx context.Context, in WindowInput) (Summary, error) {
	w, err := s.window(in, domain.MaxStatsWindow)
	if err != nil {
		return Summary{}, err
	}
	out := Summary{Window: w}
	if out.Current, err = s.reader.Totals(ctx, w); err != nil {
		return Summary{}, err
	}
	if out.Previous, err = s.reader.Totals(ctx, w.Previous()); err != nil {
		return Summary{}, err
	}
	if out.Waiting, err = s.reader.Waiting(ctx); err != nil {
		return Summary{}, err
	}
	return out, nil
}

// Activity is the operations chart.
type Activity struct {
	Bucket domain.Bucket
	Items  []domain.ActivityBucket
}

// Activity counts transactions per hour or day, empty buckets included.
func (s *StatsService) Activity(ctx context.Context, in WindowInput, bucket string) (Activity, error) {
	b, err := domain.ParseBucket(bucket)
	if err != nil {
		return Activity{}, err
	}
	w, err := s.window(in, b.Longest())
	if err != nil {
		return Activity{}, err
	}
	found, err := s.reader.Activity(ctx, w, b, s.bankZone)
	if err != nil {
		return Activity{}, err
	}
	return Activity{Bucket: b, Items: domain.FillActivity(w, b, s.bankZone, found)}, nil
}

// ScoreHistogram is the risk score chart.
type ScoreHistogram struct {
	Bins     []domain.ScoreBin
	Unscored int
}

// Scores groups transactions by risk score. width is the raw query value:
// 5, 10 or 20, empty for 10.
func (s *StatsService) Scores(ctx context.Context, in WindowInput, width string) (ScoreHistogram, error) {
	n := 0
	if width != "" {
		var err error
		if n, err = strconv.Atoi(width); err != nil || n == 0 {
			return ScoreHistogram{}, domain.Invalid("width", "must be 5, 10 or 20")
		}
	}
	n, err := domain.ParseBinWidth(n)
	if err != nil {
		return ScoreHistogram{}, err
	}
	w, err := s.window(in, domain.MaxStatsWindow)
	if err != nil {
		return ScoreHistogram{}, err
	}
	perScore, unscored, err := s.reader.ScoreCounts(ctx, w)
	if err != nil {
		return ScoreHistogram{}, err
	}
	return ScoreHistogram{Bins: domain.ScoreBins(n, perScore), Unscored: unscored}, nil
}

// Heatmap counts transactions by weekday and hour of the bank day; always
// 168 cells, Monday 00 first.
func (s *StatsService) Heatmap(ctx context.Context, in WindowInput) ([]domain.HeatCell, error) {
	w, err := s.window(in, domain.MaxStatsWindow)
	if err != nil {
		return nil, err
	}
	found, err := s.reader.Heatmap(ctx, w, s.bankZone)
	if err != nil {
		return nil, err
	}
	return domain.FillHeatmap(found), nil
}
