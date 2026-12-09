import { Link, useNavigate, useParams } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { decidedByLabel, declineReasonLabel, reviewReasonLabel, transactionKindLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { TransactionStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ReceiptSection } from '../receipts/ReceiptSection.tsx';
import { RiskExplanation } from '../scoring/RiskExplanation.tsx';
import { DecisionPanel } from './DecisionPanel.tsx';
import { Parties } from './Parties.tsx';
import { useTransaction } from './queries.ts';
import './TransactionPage.css';

export function TransactionPage() {
  const { transactionId } = useParams();
  const transaction = useTransaction(transactionId);
  const navigate = useNavigate();
  const back = (
    <button type="button" className="button button--quiet back-link" onClick={() => navigate(-1)}>Назад</button>
  );

  if (transaction.isPending) return <Loading />;
  if (transaction.isError) {
    return (
      <>
        <PageHeader title="Операция" back={back} />
        <ErrorNotice error={transaction.error} onRetry={() => void transaction.refetch()} />
      </>
    );
  }
  const data = transaction.data;

  return (
    <>
      <PageHeader
        back={back}
        title={<span className="txn__title">{transactionKindLabel[data.kind]}<TransactionStatusBadge status={data.status} /></span>}
      />
      <div className="txn">
        <div className="txn__main">
          <section className={`panel txn__hero txn__hero--${data.status}`} aria-label="Операция">
            <div className="panel__body txn__summary">
              <p className="amount">{formatMoney(data.amount.amount, data.amount.currency)}</p>
              <Parties transaction={data} />
              {data.description && <p className="txn__description">«{data.description}»</p>}
            </div>
          </section>

          <section className="panel" aria-labelledby="risk-title">
            <div className="panel__head"><h2 id="risk-title" className="panel__title">Оценка риска</h2></div>
            <div className="panel__body"><RiskExplanation transaction={data} /></div>
          </section>

          {data.kind === 'purchase' && <ReceiptSection transaction={data} />}
        </div>

        <aside className="txn__side">
          <Outcome transaction={data} />
          {(data.status === 'review' || data.status === 'pending') && (
            <section className="panel" aria-label="Решение">
              <div className="panel__body"><DecisionPanel transaction={data} /></div>
            </section>
          )}
        </aside>
      </div>
    </>
  );
}

/** How the operation ended up where it is, and who decided. */
function Outcome({ transaction }: { transaction: Transaction }) {
  const { user } = useAuth();
  return (
    <section className="panel" aria-label="Статус">
      <div className="panel__body">
        <dl className="details details--stack">
          <div><dt>Статус</dt><dd><TransactionStatusBadge status={transaction.status} /></dd></div>
          {transaction.status === 'review' && transaction.review_reason && (
            <div><dt>Почему на проверке</dt><dd>{reviewReasonLabel[transaction.review_reason]}</dd></div>
          )}
          {transaction.status === 'declined' && (
            <div><dt>Причина отказа</dt><dd>{declineReasonLabel(transaction.decline_reason) || '—'}</dd></div>
          )}
          {(transaction.status === 'approved' || transaction.status === 'declined') && (
            <div><dt>Решение принял</dt><dd>{decidedByLabel(transaction.decided_by, user?.id)}</dd></div>
          )}
          <div><dt>Создана</dt><dd>{formatDateTime(transaction.created_at)}</dd></div>
          {formatDateTime(transaction.updated_at) !== formatDateTime(transaction.created_at) && (
            <div><dt>Изменена</dt><dd>{formatDateTime(transaction.updated_at)}</dd></div>
          )}
          <div><dt>Идентификатор</dt><dd className="mono txn__id">{transaction.id}</dd></div>
          <div><dt>Счёт</dt><dd><Link to={`/accounts/${transaction.account_id}`}>Все операции счёта</Link></dd></div>
        </dl>
      </div>
    </section>
  );
}
