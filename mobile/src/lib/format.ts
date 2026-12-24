// Dates in the bank's time zone, as in the console.
const timeZone = 'Asia/Almaty';
const time = new Intl.DateTimeFormat('ru-RU', { timeZone, hour: '2-digit', minute: '2-digit' });
const day = new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'long' });

export const formatTime = (iso: string) => time.format(new Date(iso));
export const formatDateTime = (iso: string) => `${day.format(new Date(iso))}, ${formatTime(iso)}`;

export function formatDay(iso: string, now = new Date()) {
  const label = day.format(new Date(iso));
  if (label === day.format(now)) return 'Сегодня';
  if (label === day.format(new Date(now.getTime() - 86_400_000))) return 'Вчера';
  return label;
}

/** "AF172730562626342814" → "AF17 2730 5626 2634 2814". */
export const formatAccountNumber = (number: string) => number.replace(/(.{4})(?=.)/g, '$1 ');
