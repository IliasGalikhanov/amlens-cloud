import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { Icon } from '../../shared/ui/Icon.tsx';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { isTyping } from '../transactions/keyboard.ts';
import { useAllTransactions, useReviewQueue } from '../transactions/queries.ts';
import { useAccountDirectory } from '../transfers/queries.ts';
import { QueueDetail } from './QueueDetail.tsx';
import { QueueList } from './QueueList.tsx';
import { QueueStats } from './QueueStats.tsx';
import { neighbour, pickAfterGone, sortQueue, type QueueOrder } from './queueOrder.ts';
import { byKind, kindCounts, type KindFilter } from './queueStats.ts';
import '../../shared/ui/ScoreRing.css';
import './queue.css';

interface Toast { id: number; verdict: 'approved' | 'declined'; text: string }

/** The analyst's workbench: the shift at a glance on top, the waiting operations and the chosen one below. */
export function QueuePage() {
  const { transactionId } = useParams();
  const navigate = useNavigate();
  const queue = useReviewQueue();
  const all = useAllTransactions();
  const accounts = useAccountDirectory();
  const policy = usePolicy();
  const [order, setOrder] = useState<QueueOrder>('risk');
  const [kind, setKind] = useState<KindFilter>('all');
  const [toast, setToast] = useState<Toast | null>(null);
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

  // The decision is confirmed in words for a few seconds, then the toast goes.
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const onDecided = (t: Transaction) => {
    if (t.status !== 'approved' && t.status !== 'declined') return;
    const who = accounts.data?.get(t.account_id)?.holder_name;
    setToast({ id: Date.now(), verdict: t.status, text: `${formatMoney(t.amount.amount, t.amount.currency)}${who ? `, ${who}` : ''}` });
  };

  return (
    <>
      <PageHeader title="Очередь на проверку" />

      {queue.isPending && <Loading />}
      {queue.isError && <ErrorNotice error={queue.error} onRetry={() => void queue.refetch()} />}

      {queue.isSuccess && (
        <QueueStats waiting={waiting} all={all.data?.items} policy={policy.data} now={now} />
      )}

      {queue.isSuccess && waiting.length === 0 && (
        <EmptyState title="Очередь пуста — всё разобрано">
          Новые операции на проверку появятся здесь сами: список обновляется каждые 30 секунд.
        </EmptyState>
      )}

      {waiting.length > 0 && (
        <div className="queue">
          <QueueList
            items={items} counts={kindCounts(waiting)} kind={kind} onKind={setKind}
            selectedId={selected?.id} order={order} onOrder={setOrder} accounts={accounts.data} now={now}
          />
          {selected ? (
            <QueueDetail key={selected.id} transaction={selected} accounts={accounts.data} now={now} onDecided={onDecided} />
          ) : (
            <EmptyState title="В этом разделе пусто">Выберите другой вид операций слева.</EmptyState>
          )}
        </div>
      )}

      {toast && (
        <div key={toast.id} className={`toast toast--${toast.verdict}`} role="status">
          <span className="toast__icon"><Icon name={toast.verdict === 'approved' ? 'check' : 'cross'} size={16} /></span>
          <span><strong>{toast.verdict === 'approved' ? 'Одобрено' : 'Отклонено'}</strong> {toast.text}</span>
        </div>
      )}
    </>
  );
}
