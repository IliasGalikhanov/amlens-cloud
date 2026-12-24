import { useMemo, useRef, useState, type CSSProperties, type PointerEvent } from 'react';
import { Link } from 'react-router';
import type { Account, RuleKind, Transaction } from '../../shared/api/types.ts';
import { formatAccountNumber, formatDateTime, plural } from '../../shared/lib/format.ts';
import { reviewReasonLabel, transactionKindLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { RiskScale } from '../../shared/ui/RiskScale.tsx';
import { AccountStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useEvaluation, usePolicy } from '../scoring/queries.ts';
import { ruleDetailText } from '../scoring/ruleDetail.ts';
import { DecisionPanel } from '../transactions/DecisionPanel.tsx';
import { counterpartyText } from '../transactions/TransactionsTable.tsx';
import { clientFacts, timesText } from './clientFacts.ts';
import { waitLabel, waitedMinutes } from './queueStats.ts';

/** Why the rule matters, in the analyst's words; rule names are written by admins, often in English. */
const reasonTitle: Record<RuleKind, string> = {
  amount_above: 'Крупная сумма',
  velocity: 'Много операций подряд',
  night_time: 'Операция ночью',
  merchant_keywords: 'Продавец из группы риска',
  transfer_cycle: 'Деньги возвращаются отправителю',
  fraud_ring: 'Группа связанных счетов',
  ml_model: 'Модель считает операцию необычной',
};

interface Props {
  /** The chosen operation first, then what comes after it. */
  stack: Transaction[];
  /** The operation just decided, flying away. */
  leaving: Transaction | null;
  /** The day-to-day operations to compare with; undefined while they load. */
  all: Transaction[] | undefined;
  accounts: Map<string, Account> | undefined;
  now: number;
  onDecided: (transaction: Transaction) => void;
}

/** How far the card has to be pulled before letting go means something, in pixels. */
const PULL = 130;

/** The queue as cards going back in space: the front one is being decided, a decision sends it off and the rest move up. */
export function CaseStack({ stack, leaving, all, accounts, now, onDecided }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const { can } = useAuth();
  const from = useRef<number | null>(null);
  const [asked, setAsked] = useState<{ id: string; verdict: 'approve' | 'decline' } | null>(null);
  const front = stack[0]?.id;

  // Only the top of the card is a handle, so the text below can still be selected.
  const grab = (event: PointerEvent) => {
    if (event.button !== 0 || !can('decideTransaction') || !(event.target instanceof Element)) return;
    if (!event.target.closest('.case__handle')) return;
    from.current = event.clientX;
    event.currentTarget.setPointerCapture(event.pointerId);
    stage.current?.classList.add('stack--pulled');
  };
  const pull = (by: number) => {
    stage.current?.style.setProperty('--pull', `${by}px`);
    stage.current?.style.setProperty('--twist', `${by / 45}deg`);
    stage.current?.style.setProperty('--yes', String(Math.min(Math.max(by / PULL, 0), 1)));
    stage.current?.style.setProperty('--no', String(Math.min(Math.max(-by / PULL, 0), 1)));
  };
  const drop = (event: PointerEvent) => {
    if (from.current === null) return;
    const by = event.clientX - from.current;
    from.current = null;
    stage.current?.classList.remove('stack--pulled');
    pull(0);
    if (event.type === 'pointerup' && front && Math.abs(by) >= PULL) setAsked({ id: front, verdict: by > 0 ? 'approve' : 'decline' });
  };
  const tilt = (event: PointerEvent) => {
    if (from.current !== null) { pull(event.clientX - from.current); return; }
    if (event.pointerType !== 'mouse' || !stage.current) return;
    const box = stage.current.getBoundingClientRect();
    stage.current.style.setProperty('--turn', `${(((event.clientX - box.left) / box.width) - 0.5) * 5}deg`);
    stage.current.style.setProperty('--lean', `${(0.5 - (event.clientY - box.top) / box.height) * 3}deg`);
  };
  const rest = () => {
    stage.current?.style.setProperty('--turn', '0deg');
    stage.current?.style.setProperty('--lean', '0deg');
  };
  const who = (t: Transaction) => accounts?.get(t.account_id)?.holder_name ?? `Счёт ${t.account_id.slice(0, 8)}`;

  return (
    <div className="stack" ref={stage} onPointerDown={grab} onPointerMove={tilt} onPointerUp={drop} onPointerCancel={drop} onPointerLeave={rest}>
      {stack.map((t, depth) => (
        <article
          key={t.id} className={`case${depth === 0 ? ' case--front' : ''}${depth > 0 && t.account_id === stack[0].account_id ? ' case--same' : ''}`}
          style={{ '--depth': depth, zIndex: 20 - depth } as CSSProperties}
          aria-hidden={depth > 0 || undefined} aria-label={depth === 0 ? 'Операция на проверке' : undefined}
        >
          {depth === 0
            ? <Case transaction={t} all={all} accounts={accounts} now={now} onDecided={onDecided} asked={asked?.id === t.id ? asked : null} />
            : <Strip who={who(t)} transaction={t} />}
        </article>
      ))}
      {leaving && (
        <div key={`gone-${leaving.id}`} className={`case case--gone case--${leaving.status}`} aria-hidden="true">
          <Strip who={who(leaving)} transaction={leaving} />
          <p className="case__stamp">{leaving.status === 'approved' ? 'Одобрено' : 'Отклонено'}</p>
        </div>
      )}
    </div>
  );
}

function Strip({ who, transaction }: { who: string; transaction: Transaction }) {
  return (
    <p className="case__strip">
      <span>{who}</span>
      <span>{formatMoney(transaction.amount.amount, transaction.amount.currency)}</span>
    </p>
  );
}

function Party({ account, id, role }: { account: Account | undefined; id: string; role: string }) {
  return (
    <div className="case__party">
      <span className="case__role">{role}</span>
      <Link to={`/accounts/${id}`}>{account?.holder_name ?? `Счёт ${id.slice(0, 8)}`}</Link>
      {account && <span className="case__number mono">{formatAccountNumber(account.number)}</span>}
      {account && account.status !== 'active' && <AccountStatusBadge status={account.status} />}
    </div>
  );
}

function Case({ transaction: t, all, accounts, now, onDecided, asked }: { transaction: Transaction; asked: { verdict: 'approve' | 'decline' } | null } & Pick<Props, 'all' | 'accounts' | 'now' | 'onDecided'>) {
  const policy = usePolicy();
  const evaluation = useEvaluation(t.id);
  const hits = [...(evaluation.data?.hits ?? [])].sort((a, b) => b.score - a.score);
  const facts = useMemo(() => all && clientFacts(t, all), [t, all]);
  const score = evaluation.data?.score ?? t.risk_score;

  return (
    <div className="case__body">
      <span className="case__pull case__pull--yes" aria-hidden="true">Одобрить</span>
      <span className="case__pull case__pull--no" aria-hidden="true">Отклонить</span>
      <div className="case__handle" title="Потяните карточку вправо, чтобы одобрить, или влево, чтобы отклонить">
        <p className="case__meta">
          <span>{transactionKindLabel[t.kind]}, {formatDateTime(t.created_at)}</span>
          <span>ждёт {waitLabel(waitedMinutes(t, now))}</span>
        </p>
        <h2 className="case__sum">{formatMoney(t.amount.amount, t.amount.currency)}</h2>
        {facts && (
          <p className={`case__compare${facts.times !== null && facts.times >= 3 ? ' is-odd' : ''}`}>
            {facts.times === null ? 'Мало операций клиента, чтобы сравнить сумму' : `Сумма ${timesText(facts.times)} (${formatMoney(facts.usual!, t.amount.currency)})`}
          </p>
        )}
      </div>
      <div className="case__way">
        <Party account={accounts?.get(t.account_id)} id={t.account_id} role="Отправитель" />
        <span className="case__arrow" aria-hidden="true">→</span>
        <div>
          {t.counterparty_account_id
            ? <Party account={accounts?.get(t.counterparty_account_id)} id={t.counterparty_account_id} role="Получатель" />
            : (
              <div className="case__party">
                <span className="case__role">{t.kind === 'purchase' ? 'Продавец' : 'Куда'}</span>
                <span>{t.kind === 'purchase' ? counterpartyText(t) : 'Наличные'}</span>
              </div>
            )}
          {facts && (
            <p className={`case__target${facts.sameTarget === 0 ? ' is-odd' : ''}`}>
              {facts.sameTarget === 0 ? 'других одобренных нет' : `ещё ${facts.sameTarget} ${plural(facts.sameTarget, ['одобренная', 'одобренные', 'одобренных'])}`}
            </p>
          )}
        </div>
      </div>
      {t.description && <p className="case__note">«{t.description}»</p>}

      <section className="case__why" aria-label="Почему на проверке">
        <p className="case__score"><strong>{score ?? '—'}</strong> <span>балл риска</span></p>
        {t.review_reason === 'scoring_unavailable' && <p className="case__alert">{reviewReasonLabel.scoring_unavailable}</p>}
        {evaluation.isPending && <Loading label="Загружаем причину…" />}
        {evaluation.isError && <ErrorNotice error={evaluation.error} onRetry={() => void evaluation.refetch()} />}
        {evaluation.data && policy.data && <RiskScale score={evaluation.data.score} hits={hits} policy={policy.data} />}
        <ul>
          {hits.map((hit) => (
            <li key={hit.rule_id} title={hit.rule_name}>
              <span><strong>{reasonTitle[hit.kind] ?? hit.rule_name}</strong>{hit.detail && <span>{ruleDetailText(hit.detail)}</span>}</span>
              <span className="case__plus">+{hit.score}</span>
            </li>
          ))}
        </ul>
      </section>

      <div className="case__decide">
        <DecisionPanel transaction={t} hotkeys onDecided={onDecided} asked={asked} />
        <Link to={`/transactions/${t.id}`}>Вся операция</Link>
      </div>
    </div>
  );
}
