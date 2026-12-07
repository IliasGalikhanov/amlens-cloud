import { useEffect, useRef } from 'react';
import { Link } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatShortDateTime } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { RiskMeter } from '../../shared/ui/RiskScale.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { describeTransaction } from '../transactions/TransactionsTable.tsx';
import type { QueueOrder } from './queueOrder.ts';

interface Props {
  items: Transaction[];
  selectedId: string | undefined;
  order: QueueOrder;
  onOrder: (order: QueueOrder) => void;
}

export function QueueList({ items, selectedId, order, onOrder }: Props) {
  const policy = usePolicy();
  const selectedRef = useRef<HTMLAnchorElement>(null);
  // Braces matter: newer browsers return a Promise from scrollIntoView, and React would take it for a cleanup.
  useEffect(() => { selectedRef.current?.scrollIntoView({ block: 'nearest' }); }, [selectedId]);

  return (
    <nav className="queue__list" aria-label="Операции на проверке">
      <div className="queue__list-head">
        <div className="segmented" role="group" aria-label="Порядок">
          <button type="button" className="segmented__item" aria-pressed={order === 'risk'} onClick={() => onOrder('risk')}>По риску</button>
          <button type="button" className="segmented__item" aria-pressed={order === 'waiting'} onClick={() => onOrder('waiting')}>Дольше ждут</button>
        </div>
        <span className="queue__keys" aria-hidden="true"><kbd>J</kbd> <kbd>K</kbd> перемещение</span>
      </div>
      <ul>
        {items.map((item) => {
          const current = item.id === selectedId;
          return (
            <li key={item.id}>
              <Link
                to={`/queue/${item.id}`} replace ref={current ? selectedRef : undefined}
                className="queue-item" aria-current={current ? 'true' : undefined}
              >
                <span className="queue-item__main">
                  <span className="queue-item__amount">{formatMoney(item.amount.amount, item.amount.currency)}</span>
                  <span className="queue-item__what">{describeTransaction(item)}</span>
                </span>
                <span className="queue-item__side">
                  <RiskMeter score={item.risk_score} policy={policy.data} />
                  <span className="queue-item__time">{formatShortDateTime(item.created_at)}</span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
