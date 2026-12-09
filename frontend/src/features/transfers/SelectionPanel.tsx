import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Account, Transaction, TransactionStatus } from '../../shared/api/types.ts';
import { formatShortDateTime, plural, shortId } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { AccountStatusBadge, TransactionStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { groupTitle, loopPath, loopsCount, loopTitle } from './loopNames.ts';
import { PersonCard } from './person/PersonCard.tsx';
import type { Selection } from './TransferCanvas.tsx';
import type { Ring, RingGroup, TransferGraph } from './transferGraph.ts';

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

const fullName = (accounts: Map<string, Account>, id: string) => accounts.get(id)?.holder_name ?? shortId(id);
const firstName = (accounts: Map<string, Account>, id: string) => accounts.get(id)?.holder_name.split(' ')[0] ?? shortId(id);
/** "Жанны К." would need declension; the short form "Жанна К." reads fine after "вокруг". */
const shortName = (accounts: Map<string, Account>, id: string) => {
  const [first, last] = (accounts.get(id)?.holder_name ?? shortId(id)).split(' ');
  return last ? `${first} ${last[0]}.` : first;
};
const GROUPS_SHOWN = 10;

const worstLabel: Partial<Record<TransactionStatus, string>> = { declined: 'есть отклонённые', review: 'есть на проверке', pending: 'есть на проверке' };

/** Right column: what is selected on the canvas, or the money-cycling groups to start from. */
export function SelectionPanel({ maxLength, graph, transfers, flowSteps, now, accounts, selection, onSelect }: Props) {
  const panel = (children: ReactNode, back?: Selection) => (
    <aside className="panel transfers__side" aria-live="polite">
      <div className="panel__body side">
        {selection && (
          <button type="button" className="button button--quiet transfers__back" onClick={() => onSelect(back ?? null)}>
            {back ? 'Назад к группе' : 'Все группы'}
          </button>
        )}
        {children}
      </div>
    </aside>
  );

  if (selection?.type === 'account') {
    return panel(<PersonCard id={selection.id} graph={graph} transfers={transfers} accounts={accounts} flowSteps={flowSteps} now={now} onSelect={onSelect} />);
  }

  if (selection?.type === 'edge') {
    const edge = graph.edges.find((e) => e.id === selection.id);
    if (!edge) return panel(<p className="muted">Перевода нет в выбранном периоде.</p>);
    return panel(
      <>
        <h2 className="panel__title">{fullName(accounts, edge.source)} → {fullName(accounts, edge.target)}</h2>
        <p className="muted">{edge.count} {plural(edge.count, ['перевод', 'перевода', 'переводов'])} на {formatMoney(edge.total, edge.currency)}</p>
        <ul className="side__list">
          {edge.transactions.map((t) => (
            <li key={t.id}>
              <Link to={`/transactions/${t.id}`}>{formatMoney(t.amount.amount, t.amount.currency)}</Link>
              <span className="muted">{formatShortDateTime(t.created_at)}</span>
              <TransactionStatusBadge status={t.status} />
            </li>
          ))}
        </ul>
      </>,
    );
  }

  const ring = selection?.type === 'ring' ? graph.rings.find((r) => r.index === selection.index) : undefined;
  if (ring) {
    return panel(
      <>
        <div>
          <p className="side__kicker">{loopTitle(ring)}</p>
          <h2 className="panel__title">{loopPath(ring, (id) => firstName(accounts, id))}</h2>
        </div>
        <p className="muted">{ring.transfers} {plural(ring.transfers, ['перевод', 'перевода', 'переводов'])} по кругу на {formatMoney(ring.total, ring.currency)}</p>
        <ol className="side__list side__loop">
          {[...ring.members, ring.members[0]].map((id, k) => (
            <li key={`${id}-${k}`}>
              <button type="button" className="side__link" onClick={() => onSelect({ type: 'account', id })}>{fullName(accounts, id)}</button>
              {k < ring.members.length && accounts.get(id) && accounts.get(id)!.status !== 'active' && <AccountStatusBadge status={accounts.get(id)!.status} />}
            </li>
          ))}
        </ol>
        <p className="side__hint">Деньги идут сверху вниз и возвращаются к первому.</p>
      </>,
      { type: 'group', index: ring.group },
    );
  }

  const group = selection?.type === 'group' ? graph.groups.find((g) => g.index === selection.index) : undefined;
  if (group) {
    const loops = group.loops.map((index) => graph.rings[index - 1]).filter(Boolean);
    return panel(
      <>
        <div>
          <p className="side__kicker">{loopsCount(loops.length)}, {group.members.length} {plural(group.members.length, ['счёт', 'счёта', 'счетов'])}</p>
          <h2 className="panel__title">{groupTitle(group, (id) => shortName(accounts, id))}</h2>
        </div>
        <p className="muted">По кругам прошло {formatMoney(group.total, group.currency)}{worstLabel[group.worst] ? `, ${worstLabel[group.worst]}` : ''}.</p>
        <ul className="side__members">
          {group.members.map((id) => (
            <li key={id}><button type="button" className="chip" onClick={() => onSelect({ type: 'account', id })}>{firstName(accounts, id)}</button></li>
          ))}
        </ul>
        <LoopList loops={loops} accounts={accounts} onSelect={onSelect} />
      </>,
    );
  }

  return panel(
    <>
      <h2 className="panel__title">Круговые схемы</h2>
      {graph.groups.length === 0 ? (
        <p className="muted">За этот период деньги ни разу не вернулись к отправителю за {maxLength} {plural(maxLength, ['перевод', 'перевода', 'переводов'])} или меньше.</p>
      ) : (
        <ul className="side__rings">
          {graph.groups.slice(0, GROUPS_SHOWN).map((g) => <GroupCard key={g.index} group={g} graph={graph} accounts={accounts} onSelect={onSelect} />)}
        </ul>
      )}
      {graph.groups.length > GROUPS_SHOWN && <p className="side__hint">Показаны {GROUPS_SHOWN} групп с наибольшей суммой из {graph.groups.length}.</p>}
      <p className="side__hint">Группа — круги переводов с общими участниками. Нажмите на человека или стрелку на схеме, чтобы увидеть подробности.</p>
    </>,
  );
}

function GroupCard({ group, graph, accounts, onSelect }: { group: RingGroup; graph: TransferGraph; accounts: Map<string, Account>; onSelect: (s: Selection) => void }) {
  const loops = group.loops.map((index) => graph.rings[index - 1]).filter(Boolean);
  const mutual = loops.filter((r) => r.members.length === 2).length;
  return (
    <li>
      <button type="button" className={`group-row group-row--${group.worst}`} onClick={() => onSelect({ type: 'group', index: group.index })}>
        <span className="group-row__icon" aria-hidden="true">
          {group.members.slice(0, 6).map((id, i, shown) => (
            <span key={id} style={{ transform: `rotate(${(360 / shown.length) * i}deg) translateY(-14px)` }} />
          ))}
        </span>
        <span className="group-row__text">
          <span className="group-row__top">
            <span className="group-row__title">{groupTitle(group, (id) => shortName(accounts, id))}</span>
            <strong>{formatMoney(group.total, group.currency)}</strong>
          </span>
          <span className="group-row__names">{group.members.map((id) => firstName(accounts, id)).join(', ')}</span>
          <span className="group-row__meta">
            {loopsCount(loops.length)}{mutual ? `, встречных ${mutual}` : ''}
            {worstLabel[group.worst] && <span className={`group-row__flag group-row__flag--${group.worst}`}>{worstLabel[group.worst]}</span>}
          </span>
        </span>
      </button>
    </li>
  );
}

function LoopList({ loops, accounts, onSelect }: { loops: Ring[]; accounts: Map<string, Account>; onSelect: (s: Selection) => void }) {
  // Back-and-forth pairs first, then circles from the shortest.
  const kinds = [...new Set([...loops].sort((a, b) => a.members.length - b.members.length).map(loopTitle))];
  return (
    <>
      {kinds.map((kind) => (
        <section key={kind} className="side__loops">
          <h3 className="side__subtitle">{kind}</h3>
          <ul className="side__rings">
            {loops.filter((r) => loopTitle(r) === kind).map((r) => (
              <li key={r.index}>
                <button type="button" className="ring-card" onClick={() => onSelect({ type: 'ring', index: r.index })}>
                  <span className="ring-card__names">{loopPath(r, (id) => firstName(accounts, id))}</span>
                  <span className="ring-card__meta">
                    <span>{r.transfers} {plural(r.transfers, ['перевод', 'перевода', 'переводов'])}</span>
                    <strong>{formatMoney(r.total, r.currency)}</strong>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
