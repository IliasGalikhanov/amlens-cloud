import { Link } from 'react-router';
import type { Account } from '../../shared/api/types.ts';
import { plural, shortId } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import type { Ring } from '../transfers/transferGraph.ts';

/** Rings found among transfers of the period: where money goes round and comes back. */
export function RingsCard({ rings, accounts }: { rings: Ring[]; accounts: Map<string, Account> | undefined }) {
  const name = (id: string) => accounts?.get(id)?.holder_name.split(' ')[0] ?? shortId(id);
  return (
    <section className="panel chart-card" aria-labelledby="rings-title">
      <div className="chart-card__head">
        <div>
          <h2 id="rings-title" className="panel__title">Кольца переводов</h2>
          <p className="panel__subtitle">деньги уходят и возвращаются к отправителю</p>
        </div>
        <Link to="/transfers" className="chart-card__link">Схема</Link>
      </div>
      {rings.length === 0 ? (
        <p className="muted chart-card__empty">За период колец нет.</p>
      ) : (
        <ul className="ring-list">
          {rings.slice(0, 4).map((ring) => (
            <li key={ring.index}>
              <Link to="/transfers" className="ring-row">
                <span className="ring-row__dots" aria-hidden="true">
                  {ring.members.slice(0, 6).map((id) => <span key={id} />)}
                </span>
                <span className="ring-row__text">
                  <span className="ring-row__names">{[...ring.members, ring.members[0]].map(name).join(' → ')}</span>
                  <span className="muted">
                    {ring.members.length} {plural(ring.members.length, ['счёт', 'счёта', 'счетов'])},{' '}
                    {ring.transfers} {plural(ring.transfers, ['перевод', 'перевода', 'переводов'])}
                  </span>
                </span>
                <strong className="ring-row__sum">{formatMoney(ring.total, ring.currency)}</strong>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
