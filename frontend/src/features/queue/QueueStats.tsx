import type { Policy, Transaction } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { useCountUp } from '../../shared/lib/useCountUp.ts';
import { Icon } from '../../shared/ui/Icon.tsx';
import { ScoreRing } from '../../shared/ui/ScoreRing.tsx';
import { averageScore, decidedToday, waitLabel, waitTone, waitedMinutes } from './queueStats.ts';

function Count({ value }: { value: number }) {
  return <>{Math.round(useCountUp(value)).toLocaleString('ru-RU')}</>;
}

/** The shift at a glance: what waits, how long, how much is done today. */
export function QueueStats({ waiting, all, policy, now }: { waiting: Transaction[]; all: Transaction[] | undefined; policy: Policy | undefined; now: number }) {
  const oldest = waiting.length ? Math.max(...waiting.map((t) => waitedMinutes(t, now))) : null;
  const done = all ? decidedToday(all, now) : null;
  const progress = done && done.total + waiting.length > 0 ? done.total / (done.total + waiting.length) : 0;
  const average = averageScore(waiting);

  return (
    <section className="queue-stats" aria-label="Сводка по очереди">
      <article className="queue-stat queue-stat--waiting">
        <span className="queue-stat__icon queue-stat__icon--hero"><Icon name="shield" /></span>
        <p className="queue-stat__label">Ждут решения</p>
        <p className="queue-stat__value"><Count value={waiting.length} /></p>
        <p className="queue-stat__hint">{waiting.length} {plural(waiting.length, ['операция', 'операции', 'операций'])} в очереди</p>
      </article>

      <article className={`queue-stat queue-stat--wait-${oldest === null ? 'fresh' : waitTone(oldest)}`}>
        <span className={`queue-stat__icon queue-stat__icon--${oldest === null ? 'fresh' : waitTone(oldest)}`}><Icon name="clock" /></span>
        <p className="queue-stat__label">Дольше всех ждёт</p>
        <p className="queue-stat__value">{oldest === null ? '—' : waitLabel(oldest)}</p>
        <p className="queue-stat__hint">{oldest === null ? 'очередь пуста' : 'с момента поступления'}</p>
      </article>

      <article className="queue-stat queue-stat--score">
        <span className="queue-stat__corner"><ScoreRing score={average ?? undefined} policy={policy} size={44} /></span>
        <p className="queue-stat__label">Средний балл</p>
        <p className="queue-stat__value">{average === null || average === undefined ? '—' : Math.round(average)}</p>
        <p className="queue-stat__hint">порог проверки {policy?.review_at ?? '—'}, отказа {policy?.decline_at ?? '—'}</p>
      </article>

      <article className="queue-stat queue-stat--progress">
        <p className="queue-stat__label">Разобрано сегодня</p>
        <p className="queue-stat__value">{done ? <Count value={done.total} /> : '—'}</p>
        <div className="queue-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
          aria-label="Доля разобранного за сегодня">
          <span style={{ width: `${progress * 100}%` }} />
        </div>
        {done && (
          <p className="queue-stat__hint">
            <span className="queue-dot queue-dot--approve" />одобрено {done.approved}
            <span className="queue-dot queue-dot--decline" />отклонено {done.declined}
            {waiting.length > 0 && <span className="queue-stat__left">· осталось {waiting.length}</span>}
          </p>
        )}
      </article>
    </section>
  );
}
