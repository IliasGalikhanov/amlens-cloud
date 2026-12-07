import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import { plural } from '../../shared/lib/format.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { isTyping } from '../transactions/keyboard.ts';
import { useReviewQueue } from '../transactions/queries.ts';
import { QueueDetail } from './QueueDetail.tsx';
import { QueueList } from './QueueList.tsx';
import { neighbour, pickAfterGone, sortQueue, type QueueOrder } from './queueOrder.ts';
import './queue.css';

/** The analyst's workbench: operations waiting for a decision on the left, the selected one on the right. */
export function QueuePage() {
  const { transactionId } = useParams();
  const navigate = useNavigate();
  const queue = useReviewQueue();
  const [order, setOrder] = useState<QueueOrder>('risk');

  const items = sortQueue(queue.data?.items ?? [], order);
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

  const count = queue.data?.items.length ?? 0;
  return (
    <>
      <PageHeader title="Очередь на проверку">
        {queue.isSuccess && <span className="muted">{count} {plural(count, ['операция ждёт', 'операции ждут', 'операций ждут'])} решения</span>}
      </PageHeader>

      {queue.isPending && <Loading />}
      {queue.isError && <ErrorNotice error={queue.error} onRetry={() => void queue.refetch()} />}
      {queue.isSuccess && items.length === 0 && (
        <EmptyState title="Очередь пуста">
          Новые операции на проверку появятся здесь сами: список обновляется каждые 30 секунд.
        </EmptyState>
      )}

      {items.length > 0 && (
        <div className="queue">
          <QueueList items={items} selectedId={selected?.id} order={order} onOrder={setOrder} />
          {selected && (
            <QueueDetail
              key={selected.id}
              transaction={selected}
            />
          )}
        </div>
      )}
    </>
  );
}
