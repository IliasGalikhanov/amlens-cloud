import { compactMoney } from '../lib/money.ts';

/**
 * A big sum in a tile: the short figure large, the unit ("млн ₸") smaller and
 * lighter beside it. The exact sum is in the tooltip and for screen readers.
 */
export function Amount({ amount, currency }: { amount: string; currency: string }) {
  const { value, unit, full } = compactMoney(amount, currency);
  return (
    <span className="amount-short" title={full} aria-label={full}>
      <span aria-hidden="true">{value}</span>
      <span className="amount-short__unit" aria-hidden="true">{unit}</span>
    </span>
  );
}
