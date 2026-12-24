import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { formatMoney, sumAmounts } from '../../shared/lib/money.ts';
import { useNightTheme } from '../../shared/lib/useNightTheme.ts';
import { Amount } from '../../shared/ui/Amount.tsx';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { isTyping } from '../transactions/keyboard.ts';
import { useAllTransactions, useReviewQueue } from '../transactions/queries.ts';
import { useAccountDirectory } from '../transfers/queries.ts';
import { CaseStack } from './CaseStack.tsx';
import { ClientPanel } from './ClientPanel.tsx';
import { QueueList } from './QueueList.tsx';
import { stackFrom } from './clientFacts.ts';
import { neighbour, pickAfterGone, sortQueue, type QueueOrder } from './queueOrder.ts';
import { byKind, decidedToday, kindCounts, waitLabel, waitedMinutes, type KindFilter } from './queueStats.ts';
import './queue.css';

const STACK = 5;
const FLIGHT_MS = 700;

/** The analyst's desk: what waits on the left, the operation being decided in the middle, its client on the right. */
export function QueuePage() {
  useNightTheme();
  const { transactionId } = useParams();
  const navigate = useNavigate();
  const queue = useReviewQueue();
  const all = useAllTransactions();
  const accounts = useAccountDirectory();
  const [order, setOrder] = useState<QueueOrder>('risk');
  const [kind, setKind] = useState<KindFilter>('all');
  const [leaving, setLeaving] = useState<Transaction | null>(null);
  const [said, setSaid] = useState('');
  const now = queue.dataUpdatedAt || Date.now();

  const waiting = queue.data?.items ?? [];
  const items = sortQueue(byKind(waiting, kind), order);
  const selected = items.find((item) => item.id === transactionId);
  const open = (id: string | undefined) => navigate(id ? `/queue/${id}` : '/queue', { replace: true });

  // When the selected operation leaves the queue (decided here or by a colleague),
  // the one that moved into its place is selected; with nothing chosen yet, the first.
  const lastIndex = useRef(0);
  if (selected) lastIndex.current = items.indexOf(selected);
  useEffect(() => {
    if (queue.isSuccess && !selected && items.length > 0) open(pickAfterGone(items, lastIndex.current));
  });
  // The last one of the chosen kind is done: back to the whole queue.
  useEffect(() => { if (kind !== 'all' && items.length === 0 && waiting.length > 0) setKind('all'); }, [kind, items.length, waiting.length]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (isTyping(event)) return;
      const step = event.code === 'KeyJ' || event.key === 'ArrowDown' ? 1 : event.code === 'KeyK' || event.key === 'ArrowUp' ? -1 : 0;
      if (!step) return;
      event.preventDefault();
      const next = neighbour(items, transactionId, step);
      if (next) open(next);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => setLeaving(null), FLIGHT_MS);
    return () => window.clearTimeout(timer);
  }, [leaving]);
  const onDecided = (t: Transaction) => {
    if (t.status !== 'approved' && t.status !== 'declined') return;
    setLeaving(t);
    setSaid(`${t.status === 'approved' ? 'Одобрено' : 'Отклонено'}: ${formatMoney(t.amount.amount, t.amount.currency)}, ${accounts.data?.get(t.account_id)?.holder_name ?? 'клиент'}`);
  };

  const done = useMemo(() => all.data && decidedToday(all.data.items, now), [all.data, now]);
  const oldest = waiting.length ? Math.max(...waiting.map((t) => waitedMinutes(t, now))) : 0;
  const held = sumAmounts(waiting.filter((t) => t.amount.currency === 'KZT').map((t) => t.amount.amount));
  const share = done && done.total + waiting.length > 0 ? done.total / (done.total + waiting.length) : 0;

  return (
    <>
      <header className="desk-head">
        <h1>Очередь</h1>
        {queue.isSuccess && (
          <dl>
            <div><dt>ждут решения</dt><dd className="is-waiting">{waiting.length}</dd></div>
            {waiting.length > 0 && <div><dt>задержано</dt><dd><Amount amount={held} currency="KZT" /></dd></div>}
            {waiting.length > 0 && <div><dt>самая старая</dt><dd>{waitLabel(oldest)}</dd></div>}
            {done && <div><dt>разобрано сегодня</dt><dd>{done.total}</dd></div>}
          </dl>
        )}
        <span className="desk-head__bar" role="progressbar" aria-label="Разобрано за сегодня" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}>
          <span style={{ width: `${share * 100}%` }} />
        </span>
      </header>
      <p className="visually-hidden" role="status">{said}</p>

      {queue.isPending && <Loading />}
      {queue.isError && <ErrorNotice error={queue.error} onRetry={() => void queue.refetch()} />}
      {all.isError && <ErrorNotice error={all.error} onRetry={() => void all.refetch()} />}

      {queue.isSuccess && waiting.length === 0 && !leaving && (
        <section className="desk-done">
          <h2>Очередь разобрана</h2>
          {done && done.total > 0 && <p>Сегодня {done.total} {plural(done.total, ['решение', 'решения', 'решений'])}: одобрено {done.approved}, отклонено {done.declined}.</p>}
          <p>Новые операции появятся здесь сами, список обновляется каждые 30 секунд.</p>
          <Link className="button button--primary" to="/overview">Вернуться к обзору</Link>
        </section>
      )}

      {(waiting.length > 0 || leaving) && (
        <div className="desk">
          <QueueList
            items={items} counts={kindCounts(waiting)} kind={kind} onKind={setKind}
            selected={selected} order={order} onOrder={setOrder} accounts={accounts.data} now={now}
          />
          <CaseStack stack={selected ? stackFrom(items, selected.id, STACK) : []} leaving={leaving} all={all.data?.items} accounts={accounts.data} now={now} onDecided={onDecided} />
          {selected && <ClientPanel transaction={selected} waiting={waiting} all={all.data?.items} accounts={accounts.data} />}
        </div>
      )}
    </>
  );
}
