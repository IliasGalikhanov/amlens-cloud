import { Link, useNavigate, useParams } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { decidedByLabel, declineReasonLabel, reviewReasonLabel, transactionKindLabel, transactionStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ReceiptSection } from '../receipts/ReceiptSection.tsx';
import { RiskExplanation } from '../scoring/RiskExplanation.tsx';
import { DecisionPanel } from './DecisionPanel.tsx';
import { MoneyPath } from './MoneyPath.tsx';
import { useTransaction } from './queries.ts';
import './TransactionPage.css';

/** One operation: the sum and the outcome on top, the way of the money, then why scoring thinks so. */
export function TransactionPage() {
  const { transactionId } = useParams();
  const transaction = useTransaction(transactionId);
  const navigate = useNavigate();
  const back = <button type="button" className="txn-head__back" onClick={() => navigate(-1)}>Назад</button>;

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
      <header className="txn-head">
        <div>
          {back}
          <p className="txn-head__what">{transactionKindLabel[data.kind]}, {formatDateTime(data.created_at)}</p>
          <h1>{formatMoney(data.amount.amount, data.amount.currency)}</h1>
          {data.description && <p className="txn-head__note">«{data.description}»</p>}
        </div>
        <Outcome transaction={data} />
      </header>

      <MoneyPath transaction={data} />

      <div className="txn">
        <div className="txn__main">
          <section className="panel" aria-labelledby="risk-title">
            <h2 id="risk-title" className="panel__title">Оценка риска</h2>
            <div className="panel__body"><RiskExplanation transaction={data} /></div>
          </section>
          {data.kind === 'purchase' && <ReceiptSection transaction={data} />}
        </div>

        <aside className="panel" aria-label="Подробности">
          <dl className="txn__facts">
            <div><dt>Создана</dt><dd>{formatDateTime(data.created_at)}</dd></div>
            {formatDateTime(data.updated_at) !== formatDateTime(data.created_at) && (
              <div><dt>Изменена</dt><dd>{formatDateTime(data.updated_at)}</dd></div>
            )}
            <div><dt>Идентификатор</dt><dd className="mono txn__id">{data.id}</dd></div>
          </dl>
          <Link className="txn__more" to={`/accounts/${data.account_id}`}>Все операции счёта</Link>
        </aside>
      </div>
    </>
  );
}

/** How the operation ended up where it is, who decided, and the buttons while nobody has. */
function Outcome({ transaction: t }: { transaction: Transaction }) {
  const { user } = useAuth();
  const why = t.status === 'declined' ? declineReasonLabel(t.decline_reason)
    : t.status === 'review' && t.review_reason ? reviewReasonLabel[t.review_reason] : '';
  return (
    <section className="outcome" aria-label="Решение">
      <p className={`outcome__status outcome__status--${t.status}`}>{transactionStatusLabel[t.status]}</p>
      {why && <p className="outcome__why">{why}</p>}
      {(t.status === 'approved' || t.status === 'declined') && (
        <p className="outcome__who">Решение: {decidedByLabel(t.decided_by, user?.id)}</p>
      )}
      <DecisionPanel transaction={t} />
    </section>
  );
}
