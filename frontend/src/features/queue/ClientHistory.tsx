import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { transactionsApi } from '../../shared/api/transactions.ts';
import { formatShortDateTime, plural } from '../../shared/lib/format.ts';
import { transactionStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { usePolicy } from '../scoring/queries.ts';

const tone = { approved: 'var(--chart-approve)', pending: 'var(--chart-review)', review: 'var(--chart-review)', declined: 'var(--chart-decline)' };

/**
 * The client's recent operations as thin bars of their risk score, oldest left:
 * is this one an outlier, or does the account always look like this?
 */
export function ClientHistory({ accountId, current }: { accountId: string; current: string }) {
  const navigate = useNavigate();
  const policy = usePolicy();
  const history = useQuery({
    queryKey: ['transactions', 'list', { account_id: accountId, limit: 30 }],
    queryFn: ({ signal }) => transactionsApi.list({ account_id: accountId, limit: 30 }, signal),
  });
  const items = [...(history.data?.items ?? [])].reverse();
  if (items.length < 2) return null;

  const max = policy.data?.max_score ?? 100;
  const flagged = items.filter((t) => t.status === 'review' || t.status === 'declined').length;
  const H = 56;
  const at = (score: number) => H - (score / max) * H;

  return (
    <section className="q-card client-history" aria-labelledby="history-title">
      <div className="q-card__head client-history__head">
        <h3 id="history-title">История клиента</h3>
        <span className="muted">
          {items.length} {plural(items.length, ['операция', 'операции', 'операций'])}, на проверку или в отказ — {flagged}
        </span>
      </div>
      <svg className="client-history__plot" viewBox={`0 0 ${items.length * 10} ${H}`} preserveAspectRatio="none" role="img"
        aria-label="Баллы последних операций клиента, слева старые">
        {policy.data && (
          <>
            <line x1="0" x2={items.length * 10} y1={at(policy.data.review_at)} y2={at(policy.data.review_at)} className="client-history__threshold" />
            <line x1="0" x2={items.length * 10} y1={at(policy.data.decline_at)} y2={at(policy.data.decline_at)} className="client-history__threshold" />
          </>
        )}
        {items.map((t, i) => {
          const score = t.risk_score ?? 0;
          const height = Math.max(2, (score / max) * H);
          return (
            <rect
              key={t.id} x={i * 10 + 2} y={H - height} width={6} height={height} rx={2}
              fill={tone[t.status]} opacity={t.id === current ? 1 : 0.55}
              className={t.id === current ? 'client-history__current' : undefined}
              onClick={() => navigate(`/transactions/${t.id}`)}
            >
              <title>{`${formatShortDateTime(t.created_at)}: ${formatMoney(t.amount.amount, t.amount.currency)}, балл ${t.risk_score ?? '—'}, ${transactionStatusLabel[t.status].toLowerCase()}`}</title>
            </rect>
          );
        })}
      </svg>
      <p className="client-history__legend muted">Каждый столбик — операция, высота — балл; яркий — та, что на проверке. Линии — пороги проверки и отказа.</p>
    </section>
  );
}
