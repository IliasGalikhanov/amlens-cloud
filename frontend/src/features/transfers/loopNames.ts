import { plural } from '../../shared/lib/format.ts';
import type { Ring, RingGroup } from './transferGraph.ts';

/**
 * Words for money loops. A loop of two accounts is money going back and forth;
 * longer ones are circles; overlapping loops form a group named after its hub.
 */

export function loopTitle(ring: Pick<Ring, 'members'>) {
  const n = ring.members.length;
  return n === 2 ? 'Встречные переводы' : `Круг из ${n} ${plural(n, ['счёта', 'счетов', 'счетов'])}`;
}

/** "Жанна ⇄ Нурлан" for two, "Жанна → Айгерим → Дана → Жанна" for a circle. */
export function loopPath(ring: Pick<Ring, 'members'>, name: (id: string) => string) {
  const names = ring.members.map(name);
  return names.length === 2 ? `${names[0]} ⇄ ${names[1]}` : [...names, names[0]].join(' → ');
}

export function groupTitle(group: Pick<RingGroup, 'hub'>, name: (id: string) => string) {
  return `Группа вокруг ${name(group.hub)}`;
}

export function loopsCount(n: number) {
  return `${n} ${plural(n, ['круг', 'круга', 'кругов'])}`;
}
