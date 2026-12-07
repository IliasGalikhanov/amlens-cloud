import { Link } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { reviewReasonLabel, transactionKindLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { RiskExplanation } from '../scoring/RiskExplanation.tsx';
import { DecisionPanel } from '../transactions/DecisionPanel.tsx';
import { Parties } from '../transactions/Parties.tsx';

export function QueueDetail({ transaction }: { transaction: Transaction }) {
  return (
    <article className="queue__detail" aria-labelledby="queue-detail-title">
      <header className="queue__detail-head">
        <div>
          <p className="muted">{transactionKindLabel[transaction.kind]}</p>
          <h2 id="queue-detail-title" className="amount">{formatMoney(transaction.amount.amount, transaction.amount.currency)}</h2>
          <p className="muted">{formatDateTime(transaction.created_at)}</p>
        </div>
        <Link to={`/transactions/${transaction.id}`}>Карточка операции</Link>
      </header>

      <Parties transaction={transaction} />
      {transaction.description && <p className="queue__description">«{transaction.description}»</p>}

      <section className="queue__section" aria-labelledby="why-title">
        <h3 id="why-title">Почему на проверке</h3>
        {transaction.review_reason === 'scoring_unavailable' && (
          <p className="muted">{reviewReasonLabel.scoring_unavailable}</p>
        )}
        <RiskExplanation transaction={transaction} />
      </section>

      <footer className="queue__decision">
        <DecisionPanel transaction={transaction} hotkeys />
      </footer>
    </article>
  );
}
