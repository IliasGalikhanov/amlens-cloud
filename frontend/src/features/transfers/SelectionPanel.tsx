import { Link } from 'react-router';
import type { Account, Transaction } from '../../shared/api/types.ts';
import { PersonCard } from './person/PersonCard.tsx';
import { formatShortDateTime, plural, shortId } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { AccountStatusBadge, TransactionStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import type { Selection } from './TransferCanvas.tsx';
import type { TransferGraph } from './transferGraph.ts';

interface Props {
  maxLength: number;
  graph: TransferGraph;
  /** Transfers of the period, for the person card's timeline and latest list. */
  transfers: Transaction[];
  flowSteps: { steps: number; hourly: boolean };
  now: number;
  accounts: Map<string, Account>;
  selection: Selection;
  onSelect: (selection: Selection) => void;
}

const name = (accounts: Map<string, Account>, id: string) => accounts.get(id)?.holder_name ?? shortId(id);
const shortName = (accounts: Map<string, Account>, id: string) => accounts.get(id)?.holder_name.split(' ')[0] ?? shortId(id);
const RINGS_SHOWN = 12;

/** Right column: what is selected on the canvas, or the list of rings to start from. */
export function SelectionPanel({ maxLength, graph, transfers, flowSteps, now, accounts, selection, onSelect }: Props) {
  const back = selection && (
    <button type="button" className="button button--quiet transfers__back" onClick={() => onSelect(null)}>Все кольца</button>
  );

  if (selection?.type === 'account') {
    return (
      <aside className="panel transfers__side" aria-live="polite">
        <div className="panel__body side">
          {back}
          <PersonCard id={selection.id} graph={graph} transfers={transfers} accounts={accounts} flowSteps={flowSteps} now={now} onSelect={onSelect} />
        </div>
      </aside>
    );
  }

  if (selection?.type === 'edge') {
    const edge = graph.edges.find((e) => e.id === selection.id);
    if (!edge) return null;
    return (
      <aside className="panel transfers__side" aria-live="polite">
        <div className="panel__body side">
          {back}
          <h2 className="panel__title">{name(accounts, edge.source)} → {name(accounts, edge.target)}</h2>
          <p className="muted">
            {edge.count} {plural(edge.count, ['перевод', 'перевода', 'переводов'])} на {formatMoney(edge.total, edge.currency)}
          </p>
          <ul className="side__list">
            {edge.transactions.map((t) => (
              <li key={t.id}>
                <Link to={`/transactions/${t.id}`}>{formatMoney(t.amount.amount, t.amount.currency)}</Link>
                <span className="muted">{formatShortDateTime(t.created_at)}</span>
                <TransactionStatusBadge status={t.status} />
              </li>
            ))}
          </ul>
        </div>
      </aside>
    );
  }

  const ring = selection?.type === 'ring' ? graph.rings.find((r) => r.index === selection.index) : undefined;
  if (ring) {
    return (
      <aside className="panel transfers__side" aria-live="polite">
        <div className="panel__body side">
          {back}
          <h2 className="panel__title">Кольцо {ring.index}</h2>
          <p className="muted">
            {ring.members.length} {plural(ring.members.length, ['счёт', 'счёта', 'счетов'])},{' '}
            {ring.transfers} {plural(ring.transfers, ['перевод', 'перевода', 'переводов'])} внутри на {formatMoney(ring.total, ring.currency)}
          </p>
          <ol className="side__list side__loop">
            {[...ring.members, ring.members[0]].map((id, k) => (
              <li key={`${id}-${k}`}>
                <button type="button" className="side__link" onClick={() => onSelect({ type: 'account', id })}>{name(accounts, id)}</button>
                {k < ring.members.length && accounts.get(id) && accounts.get(id)!.status !== 'active' && <AccountStatusBadge status={accounts.get(id)!.status} />}
              </li>
            ))}
          </ol>
          <p className="side__hint">Деньги идут сверху вниз и возвращаются к первому счёту.</p>
        </div>
      </aside>
    );
  }

  return (
    <aside className="panel transfers__side">
      <div className="panel__body side">
        <h2 className="panel__title">Кольца</h2>
        {graph.rings.length === 0 ? (
          <p className="muted">За этот период деньги ни разу не вернулись к отправителю за {maxLength} {plural(maxLength, ['перевод', 'перевода', 'переводов'])} или меньше.</p>
        ) : (
          <ul className="side__rings">
            {graph.rings.slice(0, RINGS_SHOWN).map((r) => (
              <li key={r.index}>
                <button type="button" className="ring-card" onClick={() => onSelect({ type: 'ring', index: r.index })}>
                  <span className="ring-card__title">Кольцо {r.index}</span>
                  <span className="ring-card__names">{[...r.members, r.members[0]].map((id) => shortName(accounts, id)).join(' → ')}</span>
                  <span className="muted">
                    {r.transfers} {plural(r.transfers, ['перевод', 'перевода', 'переводов'])}, {formatMoney(r.total, r.currency)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {graph.rings.length > RINGS_SHOWN && (
          <p className="side__hint">Показаны {RINGS_SHOWN} колец с наибольшей суммой из {graph.rings.length}{graph.ringsCapped ? '+' : ''}.</p>
        )}
        <p className="side__hint">Нажмите на счёт или стрелку на схеме, чтобы увидеть переводы.</p>
      </div>
    </aside>
  );
}
