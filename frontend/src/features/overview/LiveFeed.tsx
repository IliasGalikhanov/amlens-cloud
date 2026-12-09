import { Link } from 'react-router';
import type { Account } from '../../shared/api/types.ts';
import { shortId } from '../../shared/lib/format.ts';
import { transactionKindLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { Avatar } from '../../shared/ui/ScoreRing.tsx';
import type { Transaction } from '../../shared/api/types.ts';
import { liveEvents } from './stats.ts';

const ago = (at: number, now: number) => {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} ч назад`;
  return `${Math.round(hours / 24)} дн назад`;
};

/** The latest operations and decisions, refreshed every few seconds with the list. */
export function LiveFeed({ items, accounts, loadedAt, waiting }: {
  items: Transaction[]; accounts: Map<string, Account> | undefined; loadedAt: number; waiting: number;
}) {
  const kinds = new Map(items.map((t) => [t.id, t.kind]));
  const events = liveEvents(items, 6);
  const name = (id: string) => {
    const [first, last] = (accounts?.get(id)?.holder_name ?? shortId(id)).split(' ');
    return last ? `${first} ${last[0]}.` : first;
  };

  return (
    <section className="panel chart-card live" aria-labelledby="live-title">
      <div className="chart-card__head">
        <div>
          <h2 id="live-title" className="panel__title">Прямо сейчас</h2>
          <p className="panel__subtitle">последние операции и решения</p>
        </div>
        <span className="live__badge"><span className="live__dot" aria-hidden="true" />{waiting} ждут</span>
      </div>
      {events.length === 0 ? (
        <p className="muted chart-card__empty">Операций пока не было.</p>
      ) : (
        <ul className="live__list">
          {events.map((event) => (
            <li key={event.id}>
              <Link to={`/transactions/${event.id}`} className="live__row">
                <Avatar name={accounts?.get(event.accountId)?.holder_name} size={32} tone={event.tone === 'neutral' ? 'neutral' : event.tone} />
                <span className="live__text">
                  <span><strong>{name(event.accountId)}</strong> · {transactionKindLabel[kinds.get(event.id) ?? 'purchase'].toLowerCase()} {formatMoney(event.amount.amount, event.amount.currency)}</span>
                  <span className={`live__what live__what--${event.tone}`}>{event.text}</span>
                </span>
                <span className="live__when">{ago(event.at, loadedAt)}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
