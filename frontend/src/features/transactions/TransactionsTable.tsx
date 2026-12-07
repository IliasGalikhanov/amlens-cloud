import { Link, useNavigate } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatShortDateTime, shortId } from '../../shared/lib/format.ts';
import { transactionKindLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { TransactionStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import './TransactionsTable.css';

/** One phrase for lists: "Покупка в Magnum", "Перевод на счёт 6ea1fcd0", "Снятие наличных". */
export function describeTransaction(transaction: Transaction) {
  if (transaction.kind === 'purchase') return `Покупка в ${transaction.merchant_name ?? 'магазине'}`;
  if (transaction.kind === 'transfer') return `Перевод на счёт ${shortId(transaction.counterparty_account_id)}`;
  return transactionKindLabel.withdrawal;
}

/** What the money was for: the merchant, the receiving account or cash. */
export function counterpartyText(transaction: Transaction) {
  if (transaction.kind === 'purchase') return transaction.merchant_name ?? '—';
  if (transaction.kind === 'transfer') return `на счёт ${shortId(transaction.counterparty_account_id)}`;
  return 'наличные';
}

export function TransactionsTable({ items }: { items: Transaction[] }) {
  const navigate = useNavigate();
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Время</th>
            <th>Операция</th>
            <th>Кому</th>
            <th className="num">Сумма</th>
            <th className="num">Балл</th>
            <th>Статус</th>
          </tr>
        </thead>
        <tbody>
          {items.map((transaction) => (
            <tr key={transaction.id} data-link onClick={() => navigate(`/transactions/${transaction.id}`)}>
              <td className="muted">{formatShortDateTime(transaction.created_at)}</td>
              <td>
                {/* The link is for keyboard and middle click; the row is a larger mouse target. */}
                <Link to={`/transactions/${transaction.id}`} onClick={(event) => event.stopPropagation()}>
                  {transactionKindLabel[transaction.kind]}
                </Link>
              </td>
              <td>{counterpartyText(transaction)}</td>
              <td className="num">{formatMoney(transaction.amount.amount, transaction.amount.currency)}</td>
              <td className="num"><ScoreNumber score={transaction.risk_score} /></td>
              <td><TransactionStatusBadge status={transaction.status} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ScoreNumber({ score }: { score: number | undefined }) {
  if (score === undefined) return <span className="muted">—</span>;
  return <span className={score > 0 ? 'score score--hit' : 'score'}>{score}</span>;
}
