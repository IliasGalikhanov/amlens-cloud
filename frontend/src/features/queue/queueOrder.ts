import type { Transaction } from '../../shared/api/types.ts';

export type QueueOrder = 'risk' | 'waiting';

/**
 * risk: highest score first, unscored (scoring was down) on top since nothing checked them;
 * waiting: the one waiting longest first. Ties keep the oldest first.
 */
export function sortQueue(items: Transaction[], order: QueueOrder): Transaction[] {
  const age = (t: Transaction) => Date.parse(t.created_at);
  const risk = (t: Transaction) => t.risk_score ?? Number.POSITIVE_INFINITY;
  return [...items].sort((a, b) =>
    order === 'risk' ? risk(b) - risk(a) || age(a) - age(b) : age(a) - age(b));
}

/** Where to go after deciding or with J/K: the neighbour in the current order, if any. */
export function neighbour(items: Transaction[], id: string | undefined, step: 1 | -1): string | undefined {
  if (items.length === 0) return undefined;
  const index = items.findIndex((item) => item.id === id);
  if (index === -1) return items[0].id;
  return items[index + step]?.id;
}

/** The selected item left the list: take whatever now sits at its place, or the last one. */
export function pickAfterGone(items: Transaction[], index: number): string {
  return items[Math.min(Math.max(index, 0), items.length - 1)].id;
}
