import { lazy, useEffect, useMemo, useRef, useState } from 'react';
import { plural } from '../../shared/lib/format.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { formatMoney, sumAmounts } from '../../shared/lib/money.ts';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { StatTile, StatTiles } from '../../shared/ui/StatTile.tsx';
import { Amount } from '../../shared/ui/Amount.tsx';
import { hasWebGL, savedView, saveView } from '../../shared/lib/webgl.ts';
import { LazyView } from '../../shared/ui/LazyView.tsx';
import { useRules } from '../rules/queries.ts';
import { loopsCount } from './loopNames.ts';
import { SelectionPanel } from './SelectionPanel.tsx';
import { TransferCanvas } from './TransferCanvas.tsx';
import type { Selection } from './transferView.tsx';
import { atLeast, buildTransferGraph, DEFAULT_MAX_CYCLE, inPeriod, neighbourhood, ringsOnly, type Period } from './transferGraph.ts';
import { layoutEgo, layoutTransfers } from './transferLayout.ts';
import { TRANSACTION_CAP, useAccountDirectory, useTransfers } from './queries.ts';
import './transfers.css';

// three.js is large: it is loaded when 3D is chosen for the first time.
const TransferCanvas3D = lazy(async () => ({ default: (await import('./TransferCanvas3D.tsx')).TransferCanvas3D }));

const VIEW_KEY = 'transfers-view';

const periods: { value: Period; label: string }[] = [
  { value: 'day', label: 'Сутки' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
  { value: 'all', label: 'Всё время' },
];

/** How the person card buckets money over time for each period. */
const minimums = [0, 10_000, 50_000, 100_000];

const flowSteps: Record<Period, { steps: number; hourly: boolean }> = {
  day: { steps: 24, hourly: true }, week: { steps: 7, hourly: false }, month: { steps: 30, hourly: false }, all: { steps: 30, hourly: false },
};

export function TransfersPage() {
  const transfers = useTransfers();
  const accounts = useAccountDirectory();
  const [period, setPeriod] = useState<Period>('week');
  const [onlyRings, setOnlyRings] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);
  // The details sit under the canvas: when something is picked and they are out of sight, bring them up.
  const details = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const box = details.current?.getBoundingClientRect();
    if (selection && box && box.top > window.innerHeight - 160) details.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [selection]);
  // The person the picture is built around; null shows everyone.
  const [focus, setFocus] = useState<string | null>(null);
  const [hops, setHops] = useState<1 | 2>(1);
  const [is3d, setIs3d] = useState(() => hasWebGL() && savedView(VIEW_KEY));
  const choose3d = (on: boolean) => { saveView(VIEW_KEY, on); setIs3d(on); };
  const Canvas = is3d ? TransferCanvas3D : TransferCanvas;
  const [minAmount, setMinAmount] = useState(0);

  // Rings are as long as the transfer_cycle rule allows, so the picture matches what scoring flags.
  const rules = useRules();
  const cycleRule = rules.data?.find((rule) => rule.kind === 'transfer_cycle' && rule.enabled);
  const maxLength = Number(cycleRule?.params.max_length) || DEFAULT_MAX_CYCLE;

  const inRange = useMemo(() => inPeriod(transfers.data?.transfers ?? [], period), [transfers.data, period]);
  const shown = useMemo(() => atLeast(inRange, minAmount), [inRange, minAmount]);
  const full = useMemo(() => buildTransferGraph(shown, maxLength), [shown, maxLength]);
  const focused = focus && full.nodes.some((n) => n.id === focus) ? focus : null;

  const view = useMemo(() => {
    if (focused) {
      const around = neighbourhood(full, focused, hops);
      return { graph: around, positions: layoutEgo(around, focused, around.distance) };
    }
    const graph = onlyRings ? ringsOnly(full) : full;
    return { graph, positions: layoutTransfers(graph) };
  }, [full, focused, hops, onlyRings]);

  // Choosing a person also builds the picture around them.
  const select = (next: Selection) => {
    setSelection(next);
    if (next?.type === 'account') setFocus(next.id);
  };
  const showAll = () => { setFocus(null); setSelection(null); };

  const loading = transfers.isPending || accounts.isPending;
  const error = transfers.error ?? accounts.error;
  const focusName = focused ? accounts.data?.get(focused)?.holder_name ?? focused.slice(0, 8) : '';

  const loopTotal = sumAmounts(full.groups.filter((g) => g.currency === 'KZT').map((g) => g.total));

  return (
    <>
      <PageHeader title="Схема переводов" subtitle={<>Круг — деньги вернулись к отправителю не больше чем за {maxLength} {plural(maxLength, ['шаг', 'шага', 'шагов'])}. Нажмите на человека, чтобы увидеть его окружение.</>} />

      <StatTiles label="Схема в цифрах">
        <StatTile label="Счетов в схеме" value={full.nodes.length.toLocaleString('ru-RU')} hint={`${full.edges.length} ${plural(full.edges.length, ['связь', 'связи', 'связей'])} между ними`} tone="accent" icon="people" />
        <StatTile label="Групп" value={full.groups.length} hint="круги с общими участниками" tone="dots" icon="loop" />
        <StatTile label="Кругов" value={full.rings.length} hint={`деньги вернулись за ${maxLength} ${plural(maxLength, ['шаг', 'шага', 'шагов'])} или меньше`} tone={full.rings.length ? 'review' : 'approve'} icon="transfer" />
        <StatTile
          label="Прошло по кругам" value={<Amount amount={loopTotal} currency="KZT" />}
          hint={`${formatMoney(loopTotal, 'KZT')} · переводы внутри групп`} tone={full.groups.length ? 'decline' : 'approve'} icon="coin"
        />
      </StatTiles>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Период">
          {periods.map((item) => (
            <button key={item.value} type="button" className="segmented__item" aria-pressed={period === item.value}
              onClick={() => { setPeriod(item.value); setSelection(focused ? { type: 'account', id: focused } : null); }}>
              {item.label}
            </button>
          ))}
        </div>
        <div className="transfers__tools">
        <div className="segmented" role="group" aria-label="Вид схемы">
          <button type="button" className="segmented__item" aria-pressed={!is3d} onClick={() => choose3d(false)}>2D</button>
          <button type="button" className="segmented__item" aria-pressed={is3d} disabled={!hasWebGL()} title={hasWebGL() ? undefined : 'Этот браузер не поддерживает 3D'} onClick={() => choose3d(true)}>3D</button>
        </div>
        <label className="transfers__min">
          Переводы
          <select className="select" value={minAmount} onChange={(e) => setMinAmount(Number(e.target.value))}>
            {minimums.map((value) => (
              <option key={value} value={value}>{value === 0 ? 'любой суммы' : `от ${value.toLocaleString('ru-RU')} ₸`}</option>
            ))}
          </select>
        </label>
        {focused ? (
          <div className="transfers__focus">
            <span className="transfers__focus-name">Вокруг: <strong>{focusName}</strong></span>
            <div className="segmented" role="group" aria-label="Сколько шагов показать">
              <button type="button" className="segmented__item" aria-pressed={hops === 1} onClick={() => setHops(1)}>1 шаг</button>
              <button type="button" className="segmented__item" aria-pressed={hops === 2} onClick={() => setHops(2)}>2 шага</button>
            </div>
            <button type="button" className="button" onClick={showAll}>Вся схема</button>
          </div>
        ) : (
          <label className="checkbox transfers__only">
            <input type="checkbox" checked={onlyRings} onChange={(e) => { setOnlyRings(e.target.checked); setSelection(null); }} />
            Только круговые схемы
          </label>
        )}
        </div>
      </div>

      {error && <ErrorNotice error={error} onRetry={() => { void transfers.refetch(); void accounts.refetch(); }} />}
      {loading && <Loading label="Собираем переводы…" />}
      {transfers.data?.capped && (
        <p className="transfers__note">Показаны последние {TRANSACTION_CAP} операций; более старые переводы на схему не попали.</p>
      )}

      {!loading && !error && view.graph.nodes.length === 0 && (
        <EmptyState title={onlyRings ? 'Круговых переводов за этот период нет' : 'Переводов за этот период нет'}>
          {period !== 'all' && <button type="button" className="button button--quiet" onClick={() => setPeriod('all')}>Показать за всё время</button>}
        </EmptyState>
      )}

      {!loading && !error && view.graph.nodes.length > 0 && accounts.data && (
        <div className="transfers">
          <div className="transfers__stage">
            <LazyView key={String(is3d)} label="Загружаем 3D…" failed="Не удалось показать 3D. Переключитесь на 2D.">
              <Canvas
                graph={view.graph} positions={view.positions} focus={focused}
                accounts={accounts.data} selection={selection} onSelect={select}
              />
            </LazyView>
            <Legend />
            <p className="transfers__stats">
              {view.graph.nodes.length} {plural(view.graph.nodes.length, ['счёт', 'счёта', 'счетов'])},{' '}
              {view.graph.groups.length} {plural(view.graph.groups.length, ['группа', 'группы', 'групп'])}, {loopsCount(view.graph.rings.length)}
            </p>
          </div>
          <div ref={details} className="transfers__details">
            <SelectionPanel
              maxLength={maxLength} graph={full} transfers={shown} flowSteps={flowSteps[period]}
              now={transfers.data ? Date.now() : 0} accounts={accounts.data} selection={selection}
              onSelect={(next) => (next === null && focused ? showAll() : select(next))}
            />
          </div>
        </div>
      )}
    </>
  );
}

function Legend() {
  return (
    <ul className="legend" aria-label="Обозначения">
      <li><span className="legend__dot" />человек, размер — сколько денег прошло</li>
      <li><span className="legend__dot legend__dot--review" />есть переводы на проверке</li>
      <li><span className="legend__dot legend__dot--declined" />есть отклонённые</li>
      <li><span className="legend__dot legend__dot--group" />участник круговой схемы</li>
      <li><span className="legend__flow" />бегущие точки — куда идут деньги</li>
    </ul>
  );
}
