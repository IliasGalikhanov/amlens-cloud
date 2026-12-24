import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import type { Account, Transaction } from '../../shared/api/types.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { counterpartyText } from '../transactions/TransactionsTable.tsx';
import type { QueueOrder } from './queueOrder.ts';
import { waitLabel, waitedMinutes, type KindFilter } from './queueStats.ts';

const kindTabs: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'purchase', label: 'Покупки' },
  { value: 'transfer', label: 'Переводы' },
  { value: 'withdrawal', label: 'Наличные' },
];

interface Props {
  items: Transaction[];
  counts: Record<KindFilter, number>;
  kind: KindFilter;
  onKind: (kind: KindFilter) => void;
  selected: Transaction | undefined;
  order: QueueOrder;
  onOrder: (order: QueueOrder) => void;
  accounts: Map<string, Account> | undefined;
  now: number;
}

/** Everything that waits, in the order of the stack. Other operations of the chosen client are marked. */
export function QueueList({ items, counts, kind, onKind, selected, order, onOrder, accounts, now }: Props) {
  const list = useRef<HTMLUListElement>(null);
  // Only the list itself scrolls: scrollIntoView would move the page too.
  useEffect(() => {
    const row = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
    if (!row || !list.current) return;
    const box = list.current.getBoundingClientRect();
    const at = row.getBoundingClientRect();
    if (at.top < box.top) list.current.scrollTop -= box.top - at.top;
    else if (at.bottom > box.bottom) list.current.scrollTop += at.bottom - box.bottom;
  }, [selected?.id, order]);

  return (
    <nav className="line" aria-label="Операции на проверке">
      <div className="line__kinds" role="group" aria-label="Вид операции">
        {kindTabs.map((tab) => (
          <button key={tab.value} type="button" className="line__kind" aria-pressed={kind === tab.value}
            disabled={tab.value !== 'all' && counts[tab.value] === 0} onClick={() => onKind(tab.value)}>
            {tab.label} <span>{counts[tab.value]}</span>
          </button>
        ))}
      </div>
      <label className="line__order">
        <span>Сначала</span>
        <select value={order} onChange={(event) => onOrder(event.target.value as QueueOrder)}>
          <option value="risk">с высоким баллом</option>
          <option value="waiting">те, что ждут дольше</option>
        </select>
      </label>
      <ul ref={list}>
        {items.map((item) => {
          const current = item.id === selected?.id;
          const same = !current && item.account_id === selected?.account_id;
          return (
            <li key={item.id}>
              <Link to={`/queue/${item.id}`} replace className={`line__row${same ? ' line__row--same' : ''}`} aria-current={current ? 'true' : undefined}>
                <span className="line__score">{item.risk_score ?? '—'}</span>
                <span className="line__who">{accounts?.get(item.account_id)?.holder_name ?? `Счёт ${item.account_id.slice(0, 8)}`}</span>
                <span className="line__sum">{formatMoney(item.amount.amount, item.amount.currency)}</span>
                <span className="line__what">{counterpartyText(item)}</span>
                <span className="line__wait">{waitLabel(waitedMinutes(item, now))}</span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
