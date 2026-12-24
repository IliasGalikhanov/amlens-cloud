import { useNavigate } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatShortDateTime, plural } from '../../shared/lib/format.ts';
import { transactionStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { usePolicy } from '../scoring/queries.ts';
import { historyAround } from './clientFacts.ts';

const tone = { approved: 'var(--chart-approve)', pending: 'var(--chart-review)', review: 'var(--chart-review)', declined: 'var(--chart-decline)' };

/**
 * The client's operations around this one as thin bars of their risk score, oldest left:
 * is this one an outlier, or does the account always look like this?
 */
export function ClientHistory({ operation, all }: { operation: Transaction; all: Transaction[] }) {
  const navigate = useNavigate();
  const policy = usePolicy();
  const current = operation.id;
  const items = historyAround(operation, all, 30);
  if (items.length < 2) return null;

  const max = policy.data?.max_score ?? 100;
  const flagged = items.filter((t) => t.status === 'review' || t.status === 'declined').length;
  const H = 56;
  const at = (score: number) => H - (score / max) * H;

  return (
    <section className="history" aria-labelledby="history-title">
      <h3 id="history-title">
        {items.length} {plural(items.length, ['операция', 'операции', 'операций'])}, <span className="history__flagged">{flagged} с подозрением</span>
      </h3>
      <svg className="history__plot" viewBox={`0 0 ${items.length * 10} ${H + 6}`} preserveAspectRatio="none" role="img"
        aria-label="Баллы операций клиента, слева старые">
        {policy.data && (
          <>
            <line x1="0" x2={items.length * 10} y1={at(policy.data.review_at)} y2={at(policy.data.review_at)} className="history__threshold" />
            <line x1="0" x2={items.length * 10} y1={at(policy.data.decline_at)} y2={at(policy.data.decline_at)} className="history__threshold" />
          </>
        )}
        {items.map((t, i) => {
          const score = t.risk_score ?? 0;
          const height = Math.max(2, (score / max) * H);
          return (
            <rect
              key={t.id} x={i * 10 + 2} y={H - height} width={6} height={height}
              fill={tone[t.status]}
              onClick={() => navigate(`/transactions/${t.id}`)}
            >
              <title>{`${formatShortDateTime(t.created_at)}: ${formatMoney(t.amount.amount, t.amount.currency)}, балл ${t.risk_score ?? '—'}, ${transactionStatusLabel[t.status].toLowerCase()}`}</title>
            </rect>
          );
        })}
        <rect className="history__current" x={items.findIndex((t) => t.id === current) * 10} y={H + 3} width={10} height={3} />
      </svg>
      <p className="history__legend">Высота столбика — балл, слева старые. Чертой снизу отмечена эта операция. Линии — пороги проверки и отказа.</p>
    </section>
  );
}
