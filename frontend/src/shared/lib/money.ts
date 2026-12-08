// Money stays a decimal string end to end: no floats, no rounding surprises.

const symbols: Record<string, string> = { KZT: '₸', USD: '$', EUR: '€', RUB: '₽' };
const NARROW_NBSP = ' ';
const NBSP = ' ';

export function currencySymbol(currency: string) {
  return symbols[currency] ?? currency;
}

/** "1250000.5", "KZT" → "1 250 000,50 ₸"; whole amounts drop ",00". */
export function formatMoney(amount: string, currency?: string): string {
  const match = /^(-?)(\d+)(?:\.(\d{1,2}))?$/.exec(amount.trim());
  if (!match) return currency ? `${amount}${NBSP}${currencySymbol(currency)}` : amount;
  const [, sign, whole, fraction = ''] = match;
  const grouped = whole.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, NARROW_NBSP);
  const cents = fraction.padEnd(2, '0');
  const text = `${sign}${grouped}${cents === '00' ? '' : `,${cents}`}`;
  return currency ? `${text}${NBSP}${currencySymbol(currency)}` : text;
}

/**
 * What a person typed → the API's decimal string, or null if it is not money.
 * Accepts spaces between groups and a comma or a dot before the cents.
 */
export function parseAmount(input: string): string | null {
  const cleaned = input.replace(/[\s  ]/g, '').replace(',', '.');
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const whole = match[1].replace(/^0+(?=\d)/, '');
  return `${whole}.${(match[2] ?? '').padEnd(2, '0')}`;
}

/** Compares two decimal strings without converting to floats. */
export function compareAmounts(a: string, b: string): number {
  const cents = (value: string) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  };
  const diff = cents(a) - cents(b);
  return diff === 0n ? 0 : diff > 0n ? 1 : -1;
}

/** Sum of decimal strings, as a decimal string. */
export function sumAmounts(values: string[]): string {
  let total = 0n;
  for (const value of values) {
    const [whole, fraction = ''] = value.split('.');
    total += BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  }
  const text = total.toString().padStart(3, '0');
  return `${text.slice(0, -2)}.${text.slice(-2)}`;
}

/** a − b for decimal strings; the result may be negative ("-23500.00"). */
export function subtractAmounts(a: string, b: string): string {
  const cents = (value: string) => {
    const [whole, fraction = ''] = value.split('.');
    return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0').slice(0, 2));
  };
  const diff = cents(a) - cents(b);
  const sign = diff < 0n ? '-' : '';
  const text = (diff < 0n ? -diff : diff).toString().padStart(3, '0');
  return `${sign}${text.slice(0, -2)}.${text.slice(-2)}`;
}
