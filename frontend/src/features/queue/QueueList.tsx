import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import type { Account, Transaction, TransactionKind } from '../../shared/api/types.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { Icon, type IconName } from '../../shared/ui/Icon.tsx';
import { ScoreRing } from '../../shared/ui/ScoreRing.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { describeTransaction } from '../transactions/TransactionsTable.tsx';
import type { QueueOrder } from './queueOrder.ts';
import { waitLabel, waitTone, waitedMinutes, type KindFilter } from './queueStats.ts';

export const kindIcon: Record<TransactionKind, IconName> = { purchase: 'bag', transfer: 'transfer', withdrawal: 'cash' };

const kindTabs: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'Все' },
  { value: 'purchase', label: 'Покупки' },
  { value: 'transfer', label: 'Переводы' },
  { value: 'withdrawal', label: 'Снятие' },
];

interface Props {
  items: Transaction[];
  counts: Record<KindFilter, number>;
  kind: KindFilter;
  onKind: (kind: KindFilter) => void;
  selectedId: string | undefined;
  order: QueueOrder;
  onOrder: (order: QueueOrder) => void;
  accounts: Map<string, Account> | undefined;
  now: number;
}

export function QueueList({ items, counts, kind, onKind, selectedId, order, onOrder, accounts, now }: Props) {
  const policy = usePolicy();
  const selectedRef = useRef<HTMLAnchorElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would take it for a cleanup.
  useEffect(() => { selectedRef.current?.scrollIntoView({ block: 'nearest' }); }, [selectedId]);

  return (
    <nav className="queue__list" aria-label="Операции на проверке">
      <div className="queue__list-head">
        <div className="queue__kinds" role="group" aria-label="Вид операции">
          {kindTabs.map((tab) => (
            <button key={tab.value} type="button" className="kind-chip" aria-pressed={kind === tab.value}
              disabled={tab.value !== 'all' && counts[tab.value] === 0} onClick={() => onKind(tab.value)}>
              {tab.label}<span className="kind-chip__count">{counts[tab.value]}</span>
            </button>
          ))}
        </div>
        <div className="queue__list-tools">
          <div className="segmented" role="group" aria-label="Порядок">
            <button type="button" className="segmented__item" aria-pressed={order === 'risk'} onClick={() => onOrder('risk')}>По риску</button>
            <button type="button" className="segmented__item" aria-pressed={order === 'waiting'} onClick={() => onOrder('waiting')}>Дольше ждут</button>
          </div>
          <span className="queue__keys" aria-hidden="true"><kbd>J</kbd><kbd>K</kbd></span>
        </div>
      </div>
      <ul>
        {items.map((item) => {
          const current = item.id === selectedId;
          const waited = waitedMinutes(item, now);
          return (
            <li key={item.id}>
              <Link
                to={`/queue/${item.id}`} replace ref={current ? selectedRef : undefined}
                className="queue-item" aria-current={current ? 'true' : undefined}
              >
                <ScoreRing score={item.risk_score} policy={policy.data} size={40} />
                <span className="queue-item__main">
                  <span className="queue-item__who">{accounts?.get(item.account_id)?.holder_name ?? 'Счёт ' + item.account_id.slice(0, 8)}</span>
                  <span className="queue-item__what"><Icon name={kindIcon[item.kind]} size={14} />{describeTransaction(item)}</span>
                </span>
                <span className="queue-item__side">
                  <span className="queue-item__amount">{formatMoney(item.amount.amount, item.amount.currency)}</span>
                  <span className={`wait wait--${waitTone(waited)}`}>{waitLabel(waited)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
