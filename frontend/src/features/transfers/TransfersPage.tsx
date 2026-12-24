import { lazy, useCallback, useMemo, useState } from 'react';
import { plural, shortId } from '../../shared/lib/format.ts';
import { sumAmounts } from '../../shared/lib/money.ts';
import { useSwissTheme } from '../../shared/lib/useSwissTheme.ts';
import { hasWebGL } from '../../shared/lib/webgl.ts';
import { Amount } from '../../shared/ui/Amount.tsx';
import { LazyView } from '../../shared/ui/LazyView.tsx';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { useRules } from '../rules/queries.ts';
import { PeopleList } from './PeopleList.tsx';
import { PersonCard } from './person/PersonCard.tsx';
import { TRANSACTION_CAP, useAccountDirectory, useTransfers } from './queries.ts';
import { SpiralPanel } from './spiral/SpiralPanel.tsx';
import { buildTowers, selectedGroup, type Selection } from './spiral/tour.ts';
import { atLeast, buildTransferGraph, DEFAULT_MAX_CYCLE, inPeriod, type Period } from './transferGraph.ts';
import '../overview/network/network.css';
import './transfers.css';

// three.js is large: the figures and the lists are on screen before it arrives.
const SpiralStage = lazy(async () => ({ default: (await import('./spiral/SpiralStage.tsx')).SpiralStage }));

const periods: { value: Period; label: string }[] = [
  { value: 'day', label: 'Сутки' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
  { value: 'all', label: 'Всё время' },
];
const minimums = [0, 10_000, 50_000, 100_000];

/** How the person card buckets money over time for each period. */
const flowSteps: Record<Period, { steps: number; hourly: boolean }> = {
  day: { steps: 24, hourly: true }, week: { steps: 7, hourly: false }, month: { steps: 30, hourly: false }, all: { steps: 30, hourly: false },
};

/** Loops of transfers as 3D spirals: every transfer climbs one step, money that came back closes the turn. */
export function TransfersPage() {
  useSwissTheme();
  const transfers = useTransfers();
  const accounts = useAccountDirectory();
  const [chosen, setChosen] = useState<Period | null>(null);
  const [minAmount, setMinAmount] = useState(0);
  const [selection, setSelection] = useState<Selection>(null);
  // Whose card is open under the picture; it stays while one of their transfers is looked at.
  const [person, setPerson] = useState<string | null>(null);
  const [step, setStep] = useState<number | null>(null);
  const [replay, setReplay] = useState(0);

  // Loops are as long as the transfer_cycle rule allows, so the picture matches what scoring flags.
  const rules = useRules();
  const cycleRule = rules.data?.find((rule) => rule.kind === 'transfer_cycle' && rule.enabled);
  const maxLength = Number(cycleRule?.params.max_length) || DEFAULT_MAX_CYCLE;

  // Until a period is chosen: the last 30 days, or everything when they are empty.
  const items = transfers.data?.transfers;
  const period = chosen ?? (items && inPeriod(items, 'month').length === 0 ? 'all' : 'month');
  const shown = useMemo(() => atLeast(inPeriod(items ?? [], period), minAmount), [items, period, minAmount]);
  const graph = useMemo(() => buildTransferGraph(shown, maxLength), [shown, maxLength]);
  const towers = useMemo(() => buildTowers(graph, selection), [graph, selection]);
  const group = selectedGroup(graph, selection);
  const tower = (group && towers.find((t) => t.group === group)) ?? null;

  const directory = accounts.data;
  const name = useCallback((id: string) => {
    const [first, last] = (directory?.get(id)?.holder_name ?? shortId(id)).split(' ');
    return last ? `${first} ${last[0]}.` : first;
  }, [directory]);

  const select = useCallback((next: Selection) => {
    setSelection(next);
    if (next?.type !== 'edge') setPerson(next?.type === 'account' ? next.id : null);
  }, []);
  // What is picked in the lists shows up in the picture, which may be off the screen.
  const selectBelow = (next: Selection) => {
    select(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const replayLoop = () => {
    setReplay((n) => n + 1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  // Groups and loops are numbered anew for other data; people and pairs keep their ids.
  const filter = (change: () => void) => {
    change();
    if (selection?.type === 'group' || selection?.type === 'ring') setSelection(null);
  };

  const ready = Boolean(items && directory);
  const error = transfers.error ?? accounts.error;
  const looped = sumAmounts(graph.groups.filter((g) => g.currency === 'KZT').map((g) => g.total));

  return (
    <>
      <section className="network spiral" aria-label="Спирали переводов">
        {!ready && !error && <div className="network__loading"><Loading label="Собираем переводы…" /></div>}
        {ready && graph.groups.length === 0 && (
          <div className="network__empty">
            <p>{graph.nodes.length ? 'За этот период деньги не ходили по кругу.' : 'Переводов за этот период нет.'}</p>
          </div>
        )}
        {ready && graph.groups.length > 0 && (hasWebGL() ? (
          <LazyView label="Загружаем 3D…" failed="Не удалось загрузить 3D. Обновите страницу.">
            <SpiralStage towers={towers} graph={graph} selection={selection} onSelect={select} name={name} onStep={setStep} replay={replay} />
          </LazyView>
        ) : <div className="network__failed"><p>Этот браузер не показывает 3D. Те же данные есть в панели и в списке ниже.</p></div>)}

        <div className="network__over">
          <div className="network__figures">
            <h1 className="network__main">Схема переводов</h1>
            {ready && (
              <dl className="network__numbers">
                <div><dt>Людей</dt><dd>{graph.nodes.length.toLocaleString('ru-RU')}</dd></div>
                <div><dt>Групп</dt><dd>{graph.groups.length}</dd></div>
                <div className={graph.rings.length ? 'is-declined' : undefined}><dt>Кругов</dt><dd>{graph.rings.length}{graph.ringsCapped && '+'}</dd></div>
                <div><dt>Переводы в кругах</dt><dd><Amount amount={looped} currency="KZT" /></dd></div>
              </dl>
            )}
            <div className="spiral__filters">
              <div className="segmented" role="group" aria-label="Период">
                {periods.map(({ value, label }) => (
                  <button key={value} type="button" className="segmented__item" aria-pressed={period === value} onClick={() => filter(() => setChosen(value))}>{label}</button>
                ))}
              </div>
              <select className="spiral__min" aria-label="Сумма перевода" value={minAmount} onChange={(event) => filter(() => setMinAmount(Number(event.target.value)))}>
                {minimums.map((value) => <option key={value} value={value}>{value === 0 ? 'Любая сумма' : `От ${value.toLocaleString('ru-RU')} ₸`}</option>)}
              </select>
            </div>
          </div>
          {ready && (graph.nodes.length > 0 || selection) && (
            <SpiralPanel
              graph={graph} towers={towers} tower={tower} selection={selection} onSelect={select} name={name}
              step={step} onReplay={replayLoop} maxLength={maxLength}
            />
          )}
          {ready && graph.groups.length > 0 && (
            <div className="network__foot">
              <p className="network__legend">
                <span>Столб — человек</span>
                <span>Виток — перевод, каждый следующий выше</span>
                <span>Круг — деньги вернулись к отправителю не больше чем за {maxLength} {plural(maxLength, ['шаг', 'шага', 'шагов'])}</span>
                <span className="spiral__key"><i />прошёл</span>
                <span className="spiral__key"><i className="is-review" />на проверке</span>
                <span className="spiral__key"><i className="is-declined" />отклонён</span>
                {graph.groups.length > towers.length && <span>Показаны {towers.length} групп из {graph.groups.length}</span>}
                {transfers.data?.capped && <span>Учтены последние {TRANSACTION_CAP.toLocaleString('ru-RU')} операций</span>}
              </p>
            </div>
          )}
        </div>
      </section>

      {error && <ErrorNotice error={error} onRetry={() => { void transfers.refetch(); void accounts.refetch(); }} />}
      {ready && person && graph.nodes.some((n) => n.id === person) && (
        <PersonCard id={person} graph={graph} transfers={shown} accounts={directory!} flowSteps={flowSteps[period]} now={Date.now()} onSelect={selectBelow} />
      )}
      {ready && graph.nodes.length > 0 && <PeopleList graph={graph} name={(id) => directory!.get(id)?.holder_name ?? shortId(id)} picked={person} onPick={(id) => selectBelow({ type: 'account', id })} />}
    </>
  );
}
