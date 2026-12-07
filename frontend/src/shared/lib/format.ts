// Dates are shown in the bank's time zone: the daily limit and night rules use it too.
export const BANK_TIME_ZONE = 'Asia/Almaty';

const dateTime = new Intl.DateTimeFormat('ru-RU', {
  timeZone: BANK_TIME_ZONE, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});
const time = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('ru-RU', { timeZone: BANK_TIME_ZONE, day: 'numeric', month: 'short' });

export function formatDateTime(iso: string | undefined) {
  if (!iso) return '—';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : dateTime.format(date);
}

/** "14:05" today, "3 дек., 14:05" otherwise. */
export function formatShortDateTime(iso: string, now = new Date()) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const sameDay = day.format(date) === day.format(now);
  return sameDay ? time.format(date) : `${day.format(date)}, ${time.format(date)}`;
}

/** First block of a UUID: enough to tell rows apart, matches scoring's detail strings. */
export function shortId(id: string | undefined) {
  return id ? id.slice(0, 8) : '—';
}

/** "AF172730562626342814" → "AF17 2730 5626 2634 2814". */
export function formatAccountNumber(number: string) {
  return number.replace(/(.{4})(?=.)/g, '$1 ');
}

/** Russian plural: plural(5, ['операция', 'операции', 'операций']). */
export function plural(count: number, forms: [string, string, string]) {
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 === 1 && mod100 !== 11) return forms[0];
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return forms[1];
  return forms[2];
}
