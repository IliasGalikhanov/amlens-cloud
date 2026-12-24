/**
 * Chart colours and axis styling, taken from the design tokens at run time so
 * charts and the rest of the interface never drift apart.
 */
function token(name: string, fallback: string) {
  if (typeof document === 'undefined') return fallback;
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;
}

export function chartColors() {
  return {
    approved: token('--chart-approve', '#34A26A'),
    review: token('--chart-review', '#F0A23B'),
    declined: token('--chart-decline', '#E2554D'),
    accent: token('--chart-accent', '#3D6FD6'),
    series2: token('--chart-series-2', '#0F9D8A'),
    series3: token('--chart-series-3', '#8B5CF6'),
    grid: token('--chart-grid', '#ECECF0'),
    axis: token('--ink-3', '#6E6E73'),
    ink: token('--ink', '#1D1D1F'),
    surface: token('--surface', '#FFFFFF'),
  };
}

export const axisTick = { fill: 'var(--ink-3)', fontSize: 12 };

/** Clean axis numbers: 950, 1,2 тыс., 3,4 млн. */
export function compactNumber(value: number) {
  return new Intl.NumberFormat('ru-RU', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}
