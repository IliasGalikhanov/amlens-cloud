import { Link } from 'react-router';
import type { Account } from '../../shared/api/types.ts';
import { plural, shortId } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { groupTitle, loopsCount } from '../transfers/loopNames.ts';
import type { TransferGraph } from '../transfers/transferGraph.ts';

/** Money-cycling groups of the period: loops of transfers with shared members, largest first. */
export function RingsCard({ graph, accounts }: { graph: Pick<TransferGraph, 'groups' | 'rings'>; accounts: Map<string, Account> | undefined }) {
  const first = (id: string) => accounts?.get(id)?.holder_name.split(' ')[0] ?? shortId(id);
  const short = (id: string) => {
    const [a, b] = (accounts?.get(id)?.holder_name ?? shortId(id)).split(' ');
    return b ? `${a} ${b[0]}.` : a;
  };
  return (
    <section className="panel chart-card card-links" aria-labelledby="rings-title">
      <div className="chart-card__head">
        <div>
          <h2 id="rings-title" className="panel__title">Круговые схемы</h2>
          <p className="panel__subtitle">деньги уходят и возвращаются к отправителю</p>
        </div>
        <Link to="/transfers" className="chart-card__link">Схема</Link>
      </div>
      {graph.groups.length === 0 ? (
        <p className="muted chart-card__empty">За период круговых переводов нет.</p>
      ) : (
        <ul className="ring-list">
          {graph.groups.slice(0, 4).map((group) => (
            <li key={group.index}>
              <Link to="/transfers" className="ring-row">
                <span className="ring-row__dots" aria-hidden="true">
                  {group.members.slice(0, 5).map((id) => <span key={id} />)}
                </span>
                <span className="ring-row__text">
                  <span className="ring-row__names">{groupTitle(group, short)}</span>
                  <span className="muted">
                    {group.members.map(first).join(', ')}
                  </span>
                  <span className="muted">
                    {group.members.length} {plural(group.members.length, ['счёт', 'счёта', 'счетов'])}, {loopsCount(group.loops.length)}
                  </span>
                </span>
                <strong className="ring-row__sum">{formatMoney(group.total, group.currency)}</strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
