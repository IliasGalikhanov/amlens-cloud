import { useMemo, useState } from 'react';
import { plural } from '../../shared/lib/format.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { SelectionPanel } from './SelectionPanel.tsx';
import { TransferCanvas, type Selection } from './TransferCanvas.tsx';
import { useRules } from '../rules/queries.ts';
import { buildTransferGraph, DEFAULT_MAX_CYCLE, inPeriod, ringsOnly, type Period } from './transferGraph.ts';
import { TRANSACTION_CAP, useAccountDirectory, useTransfers } from './queries.ts';
import './transfers.css';

const periods: { value: Period; label: string }[] = [
  { value: 'day', label: 'Сутки' },
  { value: 'week', label: '7 дней' },
  { value: 'month', label: '30 дней' },
  { value: 'all', label: 'Всё время' },
];

export function TransfersPage() {
  const transfers = useTransfers();
  const accounts = useAccountDirectory();
  const [period, setPeriod] = useState<Period>('week');
  const [onlyRings, setOnlyRings] = useState(false);
  const [selection, setSelection] = useState<Selection>(null);

  // Rings are as long as the transfer_cycle rule allows, so the picture matches what scoring flags.
  const rules = useRules();
  const cycleRule = rules.data?.find((rule) => rule.kind === 'transfer_cycle' && rule.enabled);
  const maxLength = Number(cycleRule?.params.max_length) || DEFAULT_MAX_CYCLE;
  const full = useMemo(
    () => buildTransferGraph(inPeriod(transfers.data?.transfers ?? [], period), maxLength),
    [transfers.data, period, maxLength],
  );
  const graph = useMemo(() => (onlyRings ? ringsOnly(full) : full), [full, onlyRings]);

  const loading = transfers.isPending || accounts.isPending;
  const error = transfers.error ?? accounts.error;

  return (
    <>
      <PageHeader title="Схема переводов" />
      <p className="transfers__intro">
        Счета и переводы между ними. Кольцо — круг переводов, которым деньги вернулись к отправителю
        не больше чем за {maxLength} {plural(maxLength, ['шаг', 'шага', 'шагов'])}, как его ищет правило скоринга.
      </p>

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Период">
          {periods.map((item) => (
            <button key={item.value} type="button" className="segmented__item" aria-pressed={period === item.value}
              onClick={() => { setPeriod(item.value); setSelection(null); }}>
              {item.label}
            </button>
          ))}
        </div>
        <label className="checkbox transfers__only">
          <input type="checkbox" checked={onlyRings} onChange={(e) => { setOnlyRings(e.target.checked); setSelection(null); }} />
          Только кольца
        </label>
      </div>

      {error && <ErrorNotice error={error} onRetry={() => { void transfers.refetch(); void accounts.refetch(); }} />}
      {loading && <Loading label="Собираем переводы…" />}
      {transfers.data?.capped && (
        <p className="transfers__note">Показаны последние {TRANSACTION_CAP} операций; более старые переводы на схему не попали.</p>
      )}

      {!loading && !error && graph.nodes.length === 0 && (
        <EmptyState title={onlyRings ? 'Колец за этот период нет' : 'Переводов за этот период нет'}>
          {period !== 'all' && <button type="button" className="button button--quiet" onClick={() => setPeriod('all')}>Показать за всё время</button>}
        </EmptyState>
      )}

      {!loading && !error && graph.nodes.length > 0 && accounts.data && (
        <div className="transfers">
          <div className="transfers__stage">
            <TransferCanvas graph={graph} accounts={accounts.data} selection={selection} onSelect={setSelection} />
            <Legend />
            <p className="transfers__stats">
              {graph.nodes.length} {plural(graph.nodes.length, ['счёт', 'счёта', 'счетов'])},{' '}
              {full.rings.length} {plural(full.rings.length, ['кольцо', 'кольца', 'колец'])}
            </p>
          </div>
          <SelectionPanel maxLength={maxLength} graph={full} accounts={accounts.data} selection={selection} onSelect={setSelection} />
        </div>
      )}
    </>
  );
}

function Legend() {
  return (
    <ul className="legend" aria-label="Обозначения">
      <li><span className="legend__line" />одобрены</li>
      <li><span className="legend__line legend__line--review" />есть на проверке</li>
      <li><span className="legend__line legend__line--declined" />есть отклонённые</li>
      <li><span className="legend__node legend__node--ring" />счёт в кольце</li>
      <li><span className="legend__line legend__line--loop" />выбранное кольцо</li>
      <li><span className="legend__node legend__node--inactive" />счёт заблокирован</li>
    </ul>
  );
}
