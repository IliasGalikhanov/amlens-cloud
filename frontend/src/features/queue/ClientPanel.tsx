import { useMemo } from 'react';
import { Link } from 'react-router';
import type { Account, Transaction } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { counterpartyText } from '../transactions/TransactionsTable.tsx';
import { buildTransferGraph } from '../transfers/transferGraph.ts';
import { ClientHistory } from './ClientHistory.tsx';
import { clientFacts } from './clientFacts.ts';

/** Beside the card: what else is known about the client. */
export function ClientPanel({ transaction: t, waiting, all, accounts }: {
  transaction: Transaction; waiting: Transaction[]; all: Transaction[] | undefined; accounts: Map<string, Account> | undefined;
}) {
  const facts = useMemo(() => all && clientFacts(t, all), [t, all]);
  const groups = useMemo(() => (all ? buildTransferGraph(all).groups : []), [all]);
  const ring = groups.find((g) => g.members.includes(t.account_id));
  const more = waiting.filter((other) => other.account_id === t.account_id && other.id !== t.id);

  return (
    <aside className="client" aria-label="Что известно о клиенте">
      <h2>{accounts?.get(t.account_id)?.holder_name ?? 'Клиент'}</h2>
      {facts && (
        <dl>
          <div>
            <dt>Решения аналитиков</dt>
            <dd>
              {facts.approvedByPeople + facts.declinedByPeople === 0 ? 'ещё не было'
                : `одобрено ${facts.approvedByPeople}, отклонено ${facts.declinedByPeople}`}
            </dd>
          </div>
          <div>
            <dt>Круговые переводы</dt>
            <dd className={ring ? 'is-odd' : undefined}>
              {ring ? <Link to="/transfers">схема из {ring.members.length} {plural(ring.members.length, ['счёта', 'счетов', 'счетов'])}</Link> : 'не участвует'}
            </dd>
          </div>
        </dl>
      )}

      {all && <ClientHistory operation={t} all={all} />}

      {more.length > 0 && (
        <section className="client__more" aria-label="Другие операции клиента в очереди">
          <h3>Ещё {more.length} в очереди</h3>
          <ul>
            {more.map((other) => (
              <li key={other.id}>
                <Link to={`/queue/${other.id}`} replace><span>{counterpartyText(other)}</span><span>{formatMoney(other.amount.amount, other.amount.currency)}</span></Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
