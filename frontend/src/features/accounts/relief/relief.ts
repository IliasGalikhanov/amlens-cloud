import type { Account, Transaction, TransactionStatus } from '../../../shared/api/types.ts';
import { BANK_TIME_ZONE } from '../../../shared/lib/format.ts';
import { sumAmounts } from '../../../shared/lib/money.ts';

// The risk relief: a row of columns per client, a step of time per column. Pure, so it can be tested.

export const MAX_ROWS = 24;
const MAX_STEPS = 32;
const HOUR = 3_600_000;

/** What the client's operations add up to. */
export interface ClientRisk { total: number; declined: number; review: number; turnover: string }
export const NO_RISK: ClientRisk = { total: 0, declined: 0, review: 0, turnover: '0.00' };

export interface ReliefCell {
  step: number;
  /** The highest score of the step; null when scoring saw none of its operations. */
  score: number | null;
  /** The worst outcome of the step: it gives the colour. */
  status: TransactionStatus;
  operations: Transaction[];
}
export interface ReliefRow { id: string; name: string; cells: ReliefCell[] }
export interface Relief {
  /** The riskiest client first. */
  rows: ReliefRow[];
  /** When each step starts, ms. */
  steps: number[];
  stepHours: number;
}
/** A client and, when one column is picked, its step. */
export type ReliefPick = { id: string; step: number | null } | null;

const badness: Record<TransactionStatus, number> = { approved: 0, pending: 1, review: 2, declined: 3 };

export function clientRisks(items: Transaction[], accounts: Map<string, Account>): Map<string, ClientRisk> {
  const own = new Map<string, Transaction[]>();
  for (const t of items) own.set(t.account_id, [...(own.get(t.account_id) ?? []), t]);
  return new Map([...own].map(([id, list]) => {
    const currency = accounts.get(id)?.currency ?? list[0].amount.currency;
    return [id, {
      total: list.length,
      declined: list.filter((t) => t.status === 'declined').length,
      review: list.filter((t) => t.status === 'review').length,
      turnover: sumAmounts(list.filter((t) => t.status !== 'declined' && t.amount.currency === currency).map((t) => t.amount.amount)),
    }];
  }));
}

/** More declined and waiting operations first, then more operations, then by name. */
export function byRisk(accounts: Account[], risks: Map<string, ClientRisk>): Account[] {
  const of = (a: Account) => risks.get(a.id) ?? NO_RISK;
  return [...accounts].sort((a, b) =>
    of(b).declined + of(b).review - of(a).declined - of(a).review
    || of(b).total - of(a).total
    || a.holder_name.localeCompare(b.holder_name, 'ru'));
}

/** How far the bank's clock is from UTC at this moment, ms. */
function bankOffset(at: number) {
  const second = Math.floor(at / 1000) * 1000;
  return Date.parse(`${new Date(second).toLocaleString('sv-SE', { timeZone: BANK_TIME_ZONE }).replace(' ', 'T')}Z`) - second;
}

/** The finest step that keeps the picture within MAX_STEPS columns. */
function stepFor(span: number) {
  let hours = 6;
  while (span / (hours * HOUR) > MAX_STEPS - 1) hours *= 2;
  return hours;
}

export function buildRelief(items: Transaction[], ordered: Account[]): Relief {
  const active = new Set(items.map((t) => t.account_id));
  const shown = ordered.filter((a) => active.has(a.id)).slice(0, MAX_ROWS);
  const ids = new Set(shown.map((a) => a.id));
  const used = items.filter((t) => ids.has(t.account_id));
  if (!used.length) return { rows: [], steps: [], stepHours: 24 };

  const times = used.map((t) => Date.parse(t.created_at));
  const from = times.reduce((a, b) => Math.min(a, b));
  const to = times.reduce((a, b) => Math.max(a, b));
  const stepHours = stepFor(to - from);
  const size = stepHours * HOUR;
  // Steps start on the bank's hours, so a day always begins at its midnight.
  const shift = bankOffset(from);
  const start = Math.floor((from + shift) / size) * size - shift;
  const count = Math.floor((to - start) / size) + 1;

  const cells = new Map<string, Map<number, ReliefCell>>(shown.map((a) => [a.id, new Map()]));
  used.forEach((t, i) => {
    const row = cells.get(t.account_id)!;
    const step = Math.floor((times[i] - start) / size);
    const cell = row.get(step) ?? { step, score: null, status: 'approved', operations: [] };
    cell.operations.push(t);
    if (typeof t.risk_score === 'number') cell.score = Math.max(cell.score ?? 0, t.risk_score);
    if (badness[t.status] > badness[cell.status]) cell.status = t.status;
    row.set(step, cell);
  });
  return {
    rows: shown.map((a) => ({ id: a.id, name: a.holder_name, cells: [...cells.get(a.id)!.values()].sort((x, y) => x.step - y.step) })),
    steps: Array.from({ length: count }, (_, i) => start + i * size),
    stepHours,
  };
}

const day = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, day: 'numeric', month: 'short' });
const hour = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, hour: '2-digit', minute: '2-digit' });

/** "4 дек., 12:00–18:00", "4 дек." or "4 дек. – 7 дек." */
export function stepLabel(start: number, stepHours: number) {
  if (stepHours < 24) return `${day.format(start)}, ${hour.format(start)}–${hour.format(start + stepHours * HOUR)}`;
  if (stepHours === 24) return day.format(start);
  return `${day.format(start)} – ${day.format(start + stepHours * HOUR - 1)}`;
}

/** Steps with a date under them: every one where a new day begins. */
export function dayMarks({ steps }: Relief): { step: number; label: string }[] {
  return steps.map((at, step) => ({ step, label: day.format(at) })).filter((mark, i, all) => i === 0 || mark.label !== all[i - 1].label);
}

/** "6 часов", "день", "4 дня" */
export function stepName(stepHours: number) {
  if (stepHours < 24) return `${stepHours} часов`;
  const days = stepHours / 24;
  return days === 1 ? 'день' : days < 5 ? `${days} дня` : `${days} дней`;
}
