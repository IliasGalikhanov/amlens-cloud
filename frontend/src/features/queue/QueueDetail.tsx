import { Link } from 'react-router';
import type { Account, RuleKind, Transaction } from '../../shared/api/types.ts';
import { formatAccountNumber, formatDateTime } from '../../shared/lib/format.ts';
import { reviewReasonLabel, ruleKindLabel, transactionKindLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { zoneFor } from '../../shared/lib/risk.ts';
import { Icon, type IconName } from '../../shared/ui/Icon.tsx';
import { Loading } from '../../shared/ui/Notice.tsx';
import { RiskScale } from '../../shared/ui/RiskScale.tsx';
import { Avatar, ScoreRing } from '../../shared/ui/ScoreRing.tsx';
import { AccountStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { useEvaluation, usePolicy } from '../scoring/queries.ts';
import { ruleDetailText } from '../scoring/ruleDetail.ts';
import { DecisionPanel } from '../transactions/DecisionPanel.tsx';
import { ClientHistory } from './ClientHistory.tsx';
import { kindIcon } from './QueueList.tsx';
import { waitLabel, waitTone, waitedMinutes } from './queueStats.ts';

const ruleIcon: Record<RuleKind, IconName> = {
  amount_above: 'coin', velocity: 'bolt', night_time: 'moon', merchant_keywords: 'tag', transfer_cycle: 'loop', fraud_ring: 'people',
  ml_model: 'chip',
};
const zoneText = { approve: 'в норме', review: 'на проверку', decline: 'на отказ' };

interface Props {
  transaction: Transaction;
  accounts: Map<string, Account> | undefined;
  now: number;
  onDecided: (transaction: Transaction) => void;
}

export function QueueDetail({ transaction, accounts, now, onDecided }: Props) {
  const policy = usePolicy();
  const evaluation = useEvaluation(transaction.id);
  const sender = accounts?.get(transaction.account_id);
  const receiver = transaction.counterparty_account_id ? accounts?.get(transaction.counterparty_account_id) : undefined;
  const waited = waitedMinutes(transaction, now);
  const score = evaluation.data?.score ?? transaction.risk_score;
  const zone = score !== undefined && policy.data ? zoneFor(score, policy.data) : 'review';

  return (
    <article className="queue__detail" aria-labelledby="queue-detail-title">
      <header className={`hero hero--${zone}`}>
        <div className="hero__text">
          <p className="hero__kind"><Icon name={kindIcon[transaction.kind]} size={16} />{transactionKindLabel[transaction.kind]}</p>
          <h2 id="queue-detail-title" className="hero__amount">{formatMoney(transaction.amount.amount, transaction.amount.currency)}</h2>
          <p className="hero__meta">
            {formatDateTime(transaction.created_at)}
            <span className={`wait wait--${waitTone(waited)}`}>ждёт {waitLabel(waited)}</span>
          </p>
        </div>
        <div className="hero__score">
          <ScoreRing score={score} policy={policy.data} size={96} />
          <span className={`hero__zone hero__zone--${zone}`}>{score === undefined ? 'без балла' : zoneText[zone]}</span>
        </div>
      </header>

      <section className="q-card" aria-labelledby="flow-title">
        <div className="q-card__head">
          <h3 id="flow-title">Кто и кому</h3>
          <span className="muted">{transaction.kind === 'transfer' ? 'перевод между счетами' : transaction.kind === 'purchase' ? 'оплата продавцу' : 'снятие наличных'}</span>
        </div>
      <div className="flow">
        <Link to={`/accounts/${transaction.account_id}`} className="flow__party">
          <Avatar name={sender?.holder_name} size={40} />
          <span className="flow__who">
            <span className="flow__name">{sender?.holder_name ?? 'Счёт отправителя'}</span>
            <span className="flow__sub mono">{sender ? formatAccountNumber(sender.number) : transaction.account_id.slice(0, 8)}</span>
            {sender && sender.status !== 'active' && <AccountStatusBadge status={sender.status} />}
          </span>
        </Link>
        <span className="flow__arrow" aria-hidden="true"><span /></span>
        {transaction.kind === 'transfer' && transaction.counterparty_account_id ? (
          <Link to={`/accounts/${transaction.counterparty_account_id}`} className="flow__party">
            <Avatar name={receiver?.holder_name} size={40} />
            <span className="flow__who">
              <span className="flow__name">{receiver?.holder_name ?? 'Счёт получателя'}</span>
              <span className="flow__sub mono">{receiver ? formatAccountNumber(receiver.number) : transaction.counterparty_account_id.slice(0, 8)}</span>
              {receiver && receiver.status !== 'active' && <AccountStatusBadge status={receiver.status} />}
            </span>
          </Link>
        ) : (
          <span className="flow__party">
            <span className="flow__place"><Icon name={kindIcon[transaction.kind]} size={20} /></span>
            <span className="flow__who">
              <span className="flow__name">{transaction.kind === 'purchase' ? transaction.merchant_name ?? 'Продавец' : 'Наличные'}</span>
              <span className="flow__sub">{transaction.kind === 'purchase' ? 'продавец' : 'снятие в банкомате или кассе'}</span>
            </span>
          </span>
        )}
      </div>
      {transaction.description && <p className="queue__description">«{transaction.description}»</p>}
      </section>

      <section className="q-card" aria-labelledby="why-title">
        <div className="q-card__head">
          <h3 id="why-title">Почему на проверке</h3>
          {evaluation.data && <span className="muted">{evaluation.data.hits.length} {evaluation.data.hits.length === 1 ? 'правило' : evaluation.data.hits.length < 5 ? 'правила' : 'правил'} сработало</span>}
        </div>
        {transaction.review_reason === 'scoring_unavailable' && <p className="notice notice--error">{reviewReasonLabel.scoring_unavailable}</p>}
        {evaluation.isPending && <Loading label="Загружаем объяснение скоринга…" />}
        {evaluation.data && policy.data && (
          <>
            <RiskScale score={evaluation.data.score} hits={evaluation.data.hits} policy={policy.data} />
            <ul className="hit-list">
              {[...evaluation.data.hits].sort((a, b) => b.score - a.score).map((hit) => (
                <li key={hit.rule_id} className="hit-card">
                  <span className="hit-card__icon"><Icon name={ruleIcon[hit.kind] ?? 'shield'} /></span>
                  <div className="hit-card__body">
                    <p className="hit-card__name">{hit.rule_name}<span className="hit-card__kind">{ruleKindLabel[hit.kind] ?? hit.kind}</span></p>
                    {hit.detail && <p className="hit-card__detail">{ruleDetailText(hit.detail)}</p>}
                  </div>
                  <span className="hit-card__score">+{hit.score}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <ClientHistory accountId={transaction.account_id} current={transaction.id} />

      <footer className="queue__decision">
        <DecisionPanel transaction={transaction} hotkeys onDecided={onDecided} />
        <Link to={`/transactions/${transaction.id}`} className="queue__card-link">Карточка операции</Link>
      </footer>
    </article>
  );
}
