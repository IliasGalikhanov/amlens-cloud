import { useMemo, useState } from 'react';
import type { TransactionStatus } from '../../shared/api/types.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { personSummary } from './person/personStats.ts';
import type { TransferGraph } from './transferGraph.ts';

const SHOWN = 20;
const worst: Record<TransactionStatus, string> = { approved: 'всё прошло', pending: 'есть в обработке', review: 'есть на проверке', declined: 'есть отклонённые' };

/** Everyone who sent or received a transfer, people in loops first. */
export function PeopleList({ graph, name, picked, onPick }: {
  graph: TransferGraph; name: (id: string) => string; picked: string | null; onPick: (id: string) => void;
}) {
  const [all, setAll] = useState(false);
  const people = useMemo(
    () => graph.nodes.map((node) => ({ node, sums: personSummary(graph, node.id) }))
      .sort((a, b) => b.node.rings.length - a.node.rings.length || b.node.volume - a.node.volume),
    [graph],
  );
  return (
    <section className="people" aria-labelledby="people-title">
      <h2 id="people-title">Все, кто переводил деньги</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Человек</th>
              <th className="num">Отправил</th>
              <th className="num">Получил</th>
              <th className="num">Переводил с</th>
              <th className="num">В кругах</th>
              <th>Переводы</th>
            </tr>
          </thead>
          <tbody>
            {people.slice(0, all ? undefined : SHOWN).map(({ node, sums }) => (
              <tr key={node.id} data-link aria-selected={picked === node.id} onClick={() => onPick(node.id)}>
                <td><button type="button" className="people__name" onClick={(event) => { event.stopPropagation(); onPick(node.id); }}>{name(node.id)}</button></td>
                <td className="num">{formatMoney(sums.sent, sums.currency)}</td>
                <td className="num">{formatMoney(sums.received, sums.currency)}</td>
                <td className="num">{sums.counterparties}</td>
                <td className="num">{node.rings.length || '—'}</td>
                <td className={node.status === 'approved' ? undefined : 'people__risk'}>{worst[node.status]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {people.length > SHOWN && <button type="button" className="button" onClick={() => setAll((on) => !on)}>{all ? 'Свернуть' : `Показать всех: ${people.length}`}</button>}
    </section>
  );
}
