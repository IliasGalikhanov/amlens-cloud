// Money stays a decimal string end to end, as in the console: no floats.

// Not the console's narrow space: Montserrat has no glyph for it.
const NBSP = '\u00A0';

/** "1250000.5" → "1 250 000,50 ₸"; whole amounts drop ",00". */
export function formatMoney(amount: string): string {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!match) return amount;
  const grouped = match[1].replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
  const cents = (match[2] ?? '').padEnd(2, '0');
  return `${grouped}${cents === '00' ? '' : `,${cents}`}${NBSP}₸`;
}

/** What a person typed → the API's decimal string, or null if it is not a positive sum. */
export function parseAmount(input: string): string | null {
  const match = /^(\d{1,12})(?:\.(\d{1,2}))?$/.exec(input.replace(/\s/g, '').replace(',', '.'));
  if (!match) return null;
  const value = `${match[1].replace(/^0+(?=\d)/, '')}.${(match[2] ?? '').padEnd(2, '0')}`;
  return value === '0.00' ? null : value;
}

/** Groups digits while typing: "1500000" → "1 500 000". */
export function groupInput(input: string): string {
  const [whole, ...rest] = input.replace(/[^\d.,]/g, '').replace('.', ',').split(',');
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return rest.length ? `${grouped || '0'},${rest.join('').replace(/\D/g, '').slice(0, 2)}` : grouped;
}

const tiyn = (value: string) => {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
};

export const exceeds = (amount: string, limit: string) => tiyn(amount) > tiyn(limit);
export const isZero = (amount: string) => tiyn(amount) === 0n;
