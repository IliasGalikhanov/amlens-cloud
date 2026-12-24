import { Link } from 'react-router';
import type { Account, Transaction } from '../../../shared/api/types.ts';
import { formatAccountNumber, formatShortDateTime } from '../../../shared/lib/format.ts';
import { accountStatusLabel, transactionStatusLabel } from '../../../shared/lib/labels.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { NO_RISK, stepLabel, type ClientRisk, type Relief, type ReliefPick } from './relief.ts';

const LISTED = 5;

interface Props {
  pick: ReliefPick;
  onPick: (pick: ReliefPick) => void;
  relief: Relief;
  /** Accounts, the riskiest first. */
  ordered: Account[];
  risks: Map<string, ClientRisk>;
}

/** Beside the relief: the riskiest clients or, when one is picked, that client. */
export function ReliefPanel(props: Props) {
  const account = props.pick && props.ordered.find((a) => a.id === props.pick!.id);
  return (
    <section className="pick" aria-label={account ? 'Выбранный клиент' : 'Самые рискованные клиенты'}>
      {account ? <Client {...props} account={account} /> : <Riskiest {...props} />}
    </section>
  );
}

function Riskiest({ ordered, risks, onPick }: Props) {
  const risky = ordered.filter((a) => { const r = risks.get(a.id); return r && r.declined + r.review > 0; }).slice(0, LISTED);
  return (
    <>
      <h2 className="pick__title">Самые рискованные</h2>
      {risky.length === 0 && <p className="pick__note">Ни у кого нет отклонённых операций и операций на проверке.</p>}
      <ul className="pick__list">
        {risky.map((a) => {
          const r = risks.get(a.id)!;
          return (
            <li key={a.id}>
              <button type="button" className="pick__row" onClick={() => onPick({ id: a.id, step: null })}>
                <span className="pick__who">{a.holder_name}</span>
                <span className="pick__sum">{r.declined + r.review} из {r.total}</span>
                <span className="pick__what">отклонено {r.declined}, на проверке {r.review}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Client({ account, pick, onPick, relief, risks }: Props & { account: Account }) {
  const risk = risks.get(account.id) ?? NO_RISK;
  const cells = relief.rows.find((row) => row.id === account.id)?.cells ?? [];
  const scores = cells.flatMap((cell) => cell.score ?? []);
  const cell = cells.find((c) => c.step === pick?.step);
  return (
    <>
      <button type="button" className="pick__close" onClick={() => onPick(null)}>Все клиенты</button>
      <h2 className="pick__title">{account.holder_name}</h2>
      <p className="pick__note mono">{formatAccountNumber(account.number)}</p>
      {cell ? (
        <>
          <p className="relief__when">{stepLabel(relief.steps[cell.step], relief.stepHours)}</p>
          <Operations items={cell.operations} />
        </>
      ) : (
        <dl className="pick__facts">
          <div><dt>Статус</dt><dd className={account.status === 'blocked' ? 'pick__status--declined' : undefined}>{accountStatusLabel[account.status]}</dd></div>
          <div><dt>Операций</dt><dd>{risk.total}</dd></div>
          <div><dt>Отклонено</dt><dd>{risk.declined}</dd></div>
          <div><dt>На проверке</dt><dd>{risk.review}</dd></div>
          <div><dt>Самый высокий балл</dt><dd>{scores.length ? Math.max(...scores) : '—'}</dd></div>
          <div><dt>Оборот без отказов</dt><dd>{formatMoney(risk.turnover, account.currency)}</dd></div>
        </dl>
      )}
      <Link className="button button--primary pick__open" to={`/accounts/${account.id}`}>Открыть счёт</Link>
    </>
  );
}

/** The operations behind one column, the riskiest first. */
function Operations({ items }: { items: Transaction[] }) {
  const sorted = [...items].sort((a, b) => (b.risk_score ?? -1) - (a.risk_score ?? -1));
  return (
    <>
      <ul className="pick__list">
        {sorted.slice(0, LISTED).map((t) => (
          <li key={t.id}>
            <Link className="pick__row" to={t.status === 'review' ? `/queue/${t.id}` : `/transactions/${t.id}`}>
              <span className="pick__who">{formatMoney(t.amount.amount, t.amount.currency)}</span>
              <span className="pick__sum">{t.risk_score === undefined ? 'без балла' : `балл ${t.risk_score}`}</span>
              <span className={`pick__what pick__status--${t.status}`}>{transactionStatusLabel[t.status].toLowerCase()}</span>
              <span className="pick__when">{formatShortDateTime(t.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {sorted.length > LISTED && <p className="pick__note">И ещё {sorted.length - LISTED}, они есть в карточке счёта.</p>}
    </>
  );
}
