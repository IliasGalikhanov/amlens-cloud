import { useState } from 'react';
import { Link } from 'react-router';
import type { TransactionStatus } from '../../../shared/api/types.ts';
import { formatShortDateTime, plural } from '../../../shared/lib/format.ts';
import { compareAmounts, formatMoney, subtractAmounts } from '../../../shared/lib/money.ts';
import { groupTitle, loopPath, loopsCount, loopTitle } from '../loopNames.ts';
import { personSummary } from '../person/personStats.ts';
import type { Ring, TransferGraph } from '../transferGraph.ts';
import { verdictOf, type Selection, type Tour, type Tower } from './tour.ts';

const stepStatus: Record<TransactionStatus, string> = { approved: 'прошёл', pending: 'в обработке', review: 'на проверке', declined: 'отклонён' };
const statusClass = (status: TransactionStatus) => (status === 'declined' ? 'pick__what--decline' : status === 'approved' ? '' : 'pick__what--review');
const GROUPS_LISTED = 7;
const LOOPS_LISTED = 3;
const steps = (n: number) => `${n} ${plural(n, ['шаг', 'шага', 'шагов'])}`;

interface Props {
  graph: TransferGraph;
  towers: Tower[];
  /** The tower the selection belongs to. */
  tower: Tower | null;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  name: (id: string) => string;
  /** The step the money is on while the loop is played. */
  step: number | null;
  onReplay: () => void;
  maxLength: number;
}

/** Beside the towers: the groups to start from or, when something is picked, that loop, person or pair. */
export function SpiralPanel(props: Props) {
  const { selection, tower } = props;
  return (
    <section className="pick spiral__panel" aria-label="Подробности о переводах">
      {selection && <button type="button" className="pick__close" onClick={() => props.onSelect(null)}>Все группы</button>}
      {selection?.type === 'account' ? <OnePerson {...props} id={selection.id} />
        : selection?.type === 'edge' ? <OnePair {...props} id={selection.id} />
          : tower ? <OneLoop {...props} key={tower.group.hub} tower={tower} /> : <Groups {...props} />}
    </section>
  );
}

function Groups({ graph, onSelect, name, maxLength }: Props) {
  return (
    <>
      <h2 className="pick__title">Где деньги ходят по кругу</h2>
      {graph.groups.length === 0 && <p className="pick__note">За этот период деньги ни разу не вернулись к отправителю за {steps(maxLength)} или быстрее.</p>}
      <ul className="pick__list">
        {graph.groups.slice(0, GROUPS_LISTED).map((group) => (
          <li key={group.index}>
            <button type="button" className="pick__row" onClick={() => onSelect({ type: 'group', index: group.index })}>
              <span className="pick__who">{groupTitle(group, name)}</span>
              <span className="pick__sum">{formatMoney(group.total, group.currency)}</span>
              <span className={`pick__what ${statusClass(group.worst)}`}>{group.worst === 'declined' ? 'есть отказы' : group.worst === 'approved' ? 'всё прошло' : 'есть на проверке'}</span>
              <span className="pick__when">{loopsCount(group.loops.length)}</span>
            </button>
          </li>
        ))}
      </ul>
      {graph.groups.length > GROUPS_LISTED && <p className="pick__note">Показаны {GROUPS_LISTED} групп с наибольшей суммой из {graph.groups.length}.</p>}
      {graph.groups.length > 0 && <p className="pick__note">Нажмите на группу, чтобы увидеть, как шли деньги.</p>}
    </>
  );
}

function verdictText(tour: Tour): { text: string; risk: boolean } {
  const verdict = verdictOf(tour);
  const sent = formatMoney(tour.steps[0].amount, tour.steps[0].currency);
  const back = formatMoney(tour.steps.at(-1)!.amount, tour.steps[0].currency);
  switch (verdict.kind) {
    case 'returned': return { text: `Ушло ${sent}, вернулось ${back}`, risk: true };
    case 'waiting': return { text: verdict.back ? `Ушло ${sent}, возврат ${back} на проверке` : `Круг не подтверждён: ${steps(verdict.count)} на проверке`, risk: true };
    case 'stopped': return { text: verdict.count === 1 ? `Круг остановлен: шаг ${verdict.step} отклонён` : `Круг остановлен: отклонено ${verdict.count} из ${tour.steps.length} переводов`, risk: false };
    case 'mixed': return { text: 'Круг есть, но переводы шли не по очереди. Показаны суммы по направлениям.', risk: false };
  }
}

function OneLoop({ graph, tower, selection, onSelect, name, step, onReplay }: Props & { tower: Tower }) {
  const { tour, group } = tower;
  const [all, setAll] = useState(false);
  const { text, risk } = verdictText(tour);
  const verdict = verdictOf(tour).kind;
  const [first, last] = [tour.steps[0], tour.steps.at(-1)!];
  const kept = (verdict === 'returned' || verdict === 'waiting') && compareAmounts(first.amount, last.amount) > 0;
  const others = group.loops.map((index) => graph.rings[index - 1]).filter((ring) => ring.index !== tour.ring.index)
    .sort((a, b) => b.members.length - a.members.length || a.index - b.index);
  return (
    <>
      <h2 className="pick__title">{selection?.type === 'ring' ? loopTitle(tour.ring) : groupTitle(group, name)}</h2>
      <p className={`spiral__verdict${risk ? ' spiral__verdict--risk' : ''}`}>{text}</p>
      {kept && <p className="pick__note">По пути осталось {formatMoney(subtractAmounts(first.amount, last.amount), first.currency)}.</p>}
      <ol className="pick__list spiral__steps">
        {tour.steps.map((s, i) => (
          <li key={s.edge}>
            <button type="button" className="pick__row" aria-current={step === i ? 'step' : undefined} onClick={() => onSelect({ type: 'edge', id: s.edge })}>
              <span className="pick__who">{i + 1}. {name(s.from)} → {name(s.to)}</span>
              <span className="pick__sum">{formatMoney(s.amount, s.currency)}</span>
              <span className={`pick__what ${statusClass(s.status)}`}>{s.transaction ? stepStatus[s.status] : s.status === 'approved' ? 'все прошли' : s.status === 'declined' ? 'есть отклонённые' : 'есть на проверке'}</span>
              {s.transaction && <span className="pick__when">{formatShortDateTime(s.transaction.created_at)}</span>}
            </button>
          </li>
        ))}
      </ol>
      <button type="button" className="button button--primary pick__open spiral__replay" onClick={onReplay}>Проиграть круг</button>
      {others.length > 0 && (
        <>
          <p className="spiral__caption">Другие круги этой группы</p>
          <Loops loops={all ? others : others.slice(0, LOOPS_LISTED)} onSelect={onSelect} name={name} />
          {others.length > LOOPS_LISTED && <button type="button" className="pick__link" onClick={() => setAll((on) => !on)}>{all ? 'Свернуть' : `Ещё ${loopsCount(others.length - LOOPS_LISTED)}`}</button>}
        </>
      )}
    </>
  );
}

function Loops({ loops, onSelect, name }: { loops: Ring[]; onSelect: Props['onSelect']; name: Props['name'] }) {
  const first = (id: string) => name(id).split(' ')[0];
  return (
    <ul className="pick__list">
      {loops.map((ring) => (
        <li key={ring.index}>
          <button type="button" className="pick__row spiral__loop" onClick={() => onSelect({ type: 'ring', index: ring.index })}>
            <span className="pick__who">{loopPath(ring, first)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

function OnePerson({ graph, tower, id, onSelect, name }: Props & { id: string }) {
  const summary = personSummary(graph, id);
  const node = graph.nodes.find((n) => n.id === id);
  const [all, setAll] = useState(false);
  if (!node) return <><h2 className="pick__title">{name(id)}</h2><p className="pick__note">За этот период переводов нет.</p></>;
  const loops = node.rings.map((index) => graph.rings[index - 1]);
  const net = summary.net.startsWith('-');
  return (
    <>
      <h2 className="pick__title">{name(id)}</h2>
      <dl className="pick__facts">
        <div><dt>Отправил</dt><dd>{formatMoney(summary.sent, summary.currency)}</dd></div>
        <div><dt>Получил</dt><dd>{formatMoney(summary.received, summary.currency)}</dd></div>
        <div><dt>Разница</dt><dd>{net ? '' : '+'}{formatMoney(summary.net, summary.currency)}</dd></div>
        <div><dt>Переводил с</dt><dd>{summary.counterparties} {plural(summary.counterparties, ['человеком', 'людьми', 'людьми'])}</dd></div>
      </dl>
      {loops.length === 0 ? <p className="pick__note">В кругах не участвует, поэтому на картинке этого человека нет.</p> : (
        <>
          <p className="spiral__caption">Участвует: {loopsCount(loops.length)}</p>
          <Loops loops={all ? loops : loops.slice(0, LOOPS_LISTED)} onSelect={onSelect} name={name} />
          {loops.length > LOOPS_LISTED && <button type="button" className="pick__link" onClick={() => setAll((on) => !on)}>{all ? 'Свернуть' : `Ещё ${loopsCount(loops.length - LOOPS_LISTED)}`}</button>}
          {tower && <button type="button" className="button pick__open" onClick={() => onSelect({ type: 'group', index: tower.group.index })}>Вся группа</button>}
        </>
      )}
    </>
  );
}

const PAIR_LISTED = 5;

function OnePair({ graph, tower, id, onSelect, name }: Props & { id: string }) {
  const edge = graph.edges.find((e) => e.id === id);
  const [from, to] = id.split('>');
  if (!edge) return <><h2 className="pick__title">{name(from)} → {name(to)}</h2><p className="pick__note">За этот период переводов нет.</p></>;
  const newest = [...edge.transactions].sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return (
    <>
      <h2 className="pick__title">{name(from)} → {name(to)}</h2>
      <p className="pick__note">{edge.count} {plural(edge.count, ['перевод', 'перевода', 'переводов'])} на {formatMoney(edge.total, edge.currency)}</p>
      <ul className="pick__list">
        {newest.slice(0, PAIR_LISTED).map((t) => (
          <li key={t.id}>
            <Link className="pick__row" to={t.status === 'review' ? `/queue/${t.id}` : `/transactions/${t.id}`}>
              <span className="pick__who">{formatMoney(t.amount.amount, t.amount.currency)}</span>
              <span className="pick__when">{formatShortDateTime(t.created_at)}</span>
              <span className={`pick__what ${statusClass(t.status)}`}>{stepStatus[t.status]}</span>
            </Link>
          </li>
        ))}
      </ul>
      {newest.length > PAIR_LISTED && <p className="pick__note">Показаны последние {PAIR_LISTED}. Все операции есть на странице счёта.</p>}
      <p className="pick__members">
        {[from, to].map((person) => <button key={person} type="button" className="pick__link" onClick={() => onSelect({ type: 'account', id: person })}>{name(person)}</button>)}
      </p>
      {tower && <button type="button" className="button pick__open" onClick={() => onSelect({ type: 'group', index: tower.group.index })}>Вся группа</button>}
    </>
  );
}
