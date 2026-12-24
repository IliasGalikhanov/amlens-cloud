import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Account, Transaction } from '../../../shared/api/types.ts';
import { formatShortDateTime, plural } from '../../../shared/lib/format.ts';
import { declineReasonLabel, transactionKindLabel, transactionStatusLabel } from '../../../shared/lib/labels.ts';
import { formatMoney, sumAmounts } from '../../../shared/lib/money.ts';
import { loopsCount } from '../../transfers/loopNames.ts';
import type { TransferGraph } from '../../transfers/transferGraph.ts';
import { liveEvents } from '../stats.ts';
import type { NetPick } from './networkScene.ts';

const ago = (at: number, now: number) => {
  const minutes = Math.max(0, Math.round((now - at) / 60_000));
  if (minutes < 1) return 'только что';
  if (minutes < 60) return `${minutes} мин назад`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} ч назад` : `${Math.round(hours / 24)} дн назад`;
};

interface Props {
  pick: NetPick;
  onPick: (pick: NetPick) => void;
  graph: TransferGraph;
  /** Operations drawn in the network. */
  operations: Map<string, Transaction>;
  /** Every loaded operation, for the latest events. */
  all: Transaction[];
  loadedAt: number;
  accounts: Map<string, Account> | undefined;
  name: (id: string) => string;
}

/** Beside the network: what is picked in it or, when nothing is, the latest operations. */
export function PickPanel(props: Props) {
  const { pick, onPick } = props;
  const body = pick === null ? null : pick.type === 'operation' ? <Operation {...props} id={pick.id} />
    : pick.type === 'account' ? <AccountFacts {...props} id={pick.id} /> : <Group {...props} index={pick.index} />;
  return (
    <section className="pick" aria-label={pick ? 'Выбрано в сети' : 'Последние операции'}>
      {body ? (
        <>
          <button type="button" className="pick__close" onClick={() => onPick(null)}>Вся сеть</button>
          {body}
        </>
      ) : <Latest {...props} />}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return <div><dt>{label}</dt><dd>{children}</dd></div>;
}

function Latest({ all, loadedAt, operations, onPick, name }: Props) {
  const events = liveEvents(all, 6);
  return (
    <>
      <h2 className="pick__title"><span className="live__dot" aria-hidden="true" /> Последние операции</h2>
      {events.length === 0 && <p className="muted">Операций пока не было.</p>}
      <ul className="pick__list">
        {events.map((event) => {
          const row = (
            <>
              <span className="pick__who">{name(event.accountId)}</span>
              <span className="pick__sum">{formatMoney(event.amount.amount, event.amount.currency)}</span>
              <span className={`pick__what pick__what--${event.tone}`}>{event.text}</span>
              <span className="pick__when">{ago(event.at, loadedAt)}</span>
            </>
          );
          return (
            <li key={event.id}>
              {operations.has(event.id)
                ? <button type="button" className="pick__row" onClick={() => onPick({ type: 'operation', id: event.id })}>{row}</button>
                : <Link className="pick__row" to={`/transactions/${event.id}`}>{row}</Link>}
            </li>
          );
        })}
      </ul>
    </>
  );
}

function Operation({ id, operations, onPick, name }: Props & { id: string }) {
  const t = operations.get(id);
  if (!t) return <p className="muted">Этой операции нет в выбранном периоде.</p>;
  const other = t.counterparty_account_id;
  return (
    <>
      <h2 className="pick__title pick__title--sum">{formatMoney(t.amount.amount, t.amount.currency)}</h2>
      <dl className="pick__facts">
        <Fact label="Решение"><span className={`pick__status pick__status--${t.status}`}>{transactionStatusLabel[t.status]}</span></Fact>
        <Fact label="Балл риска">{t.risk_score ?? 'не оценена'}</Fact>
        <Fact label="Операция">{transactionKindLabel[t.kind]}</Fact>
        <Fact label="Счёт"><button type="button" className="pick__link" onClick={() => onPick({ type: 'account', id: t.account_id })}>{name(t.account_id)}</button></Fact>
        {other && <Fact label="Получатель"><button type="button" className="pick__link" onClick={() => onPick({ type: 'account', id: other })}>{name(other)}</button></Fact>}
        {t.merchant_name && <Fact label="Продавец">{t.merchant_name}</Fact>}
        <Fact label="Время">{formatShortDateTime(t.created_at)}</Fact>
        {t.decline_reason && <Fact label="Причина">{declineReasonLabel(t.decline_reason)}</Fact>}
      </dl>
      <Link className="button button--primary pick__open" to={t.status === 'review' ? `/queue/${t.id}` : `/transactions/${t.id}`}>
        {t.status === 'review' ? 'Проверить операцию' : 'Открыть операцию'}
      </Link>
    </>
  );
}

function AccountFacts({ id, operations, accounts, graph, onPick, name }: Props & { id: string }) {
  const own = [...operations.values()].filter((t) => t.account_id === id);
  const node = graph.nodes.find((n) => n.id === id);
  const currency = accounts?.get(id)?.currency ?? own[0]?.amount.currency;
  const scores = own.flatMap((t) => t.risk_score ?? []);
  const groups = graph.groups.filter((g) => g.members.includes(id));
  const count = (status: Transaction['status']) => own.filter((t) => t.status === status).length;
  return (
    <>
      <h2 className="pick__title">{accounts?.get(id)?.holder_name ?? name(id)}</h2>
      <dl className="pick__facts">
        <Fact label="Операций">{own.length}</Fact>
        <Fact label="Общая сумма">{formatMoney(sumAmounts(own.filter((t) => t.amount.currency === currency).map((t) => t.amount.amount)), currency)}</Fact>
        <Fact label="Отклонено">{count('declined')}</Fact>
        <Fact label="На проверке">{count('review')}</Fact>
        <Fact label="Самый высокий балл">{scores.length ? Math.max(...scores) : '—'}</Fact>
        {node && <Fact label="Переводов">{node.sent} отправил, {node.received} получил</Fact>}
      </dl>
      {groups.map((g) => (
        <button key={g.index} type="button" className="pick__link" onClick={() => onPick({ type: 'group', index: g.index })}>Входит в круговую схему {g.index}</button>
      ))}
      <Link className="button button--primary pick__open" to={`/accounts/${id}`}>Открыть счёт</Link>
    </>
  );
}

function Group({ index, graph, onPick, name }: Props & { index: number }) {
  const group = graph.groups.find((g) => g.index === index);
  if (!group) return <p className="muted">В выбранном периоде этой схемы нет.</p>;
  return (
    <>
      <h2 className="pick__title">Круговая схема {group.index}</h2>
      <p className="pick__note">Деньги уходят и возвращаются к отправителю.</p>
      <dl className="pick__facts">
        <Fact label="Прошло по кругам">{formatMoney(group.total, group.currency)}</Fact>
        <Fact label="Счетов">{group.members.length}</Fact>
        <Fact label="Кругов внутри">{loopsCount(group.loops.length)}</Fact>
        <Fact label="Худшее решение"><span className={`pick__status pick__status--${group.worst}`}>{transactionStatusLabel[group.worst]}</span></Fact>
      </dl>
      <p className="pick__note">{group.members.length} {plural(group.members.length, ['участник', 'участника', 'участников'])}, больше всех денег провёл первый:</p>
      <div className="pick__members">
        {group.members.map((id) => <button key={id} type="button" className="pick__link" onClick={() => onPick({ type: 'account', id })}>{name(id)}</button>)}
      </div>
      <Link className="button button--primary pick__open" to="/transfers">Открыть схему переводов</Link>
    </>
  );
}
