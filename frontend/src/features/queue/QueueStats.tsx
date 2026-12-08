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
      <article className="queue-stat" data-tint="orange">
        <span className="tint-icon"><Icon name="shield" /></span>
        <div>
          <p className="queue-stat__label">Ждут решения</p>
          <p className="queue-stat__value"><Count value={waiting.length} /></p>
        </div>
      </article>

      <article className="queue-stat" data-tint={oldest === null || waitTone(oldest) === 'fresh' ? 'green' : waitTone(oldest) === 'long' ? 'orange' : 'red'}>
        <span className="tint-icon"><Icon name="clock" /></span>
        <div>
          <p className="queue-stat__label">Дольше всех ждёт</p>
          <p className="queue-stat__value">{oldest === null ? '—' : waitLabel(oldest)}</p>
        </div>
      </article>

      <article className="queue-stat" data-tint="purple">
        <ScoreRing score={average ?? undefined} policy={policy} size={44} />
        <div>
          <p className="queue-stat__label">Средний балл в очереди</p>
          <p className="queue-stat__hint">порог проверки {policy?.review_at ?? '—'}, отказа {policy?.decline_at ?? '—'}</p>
        </div>
      </article>

      <article className="queue-stat queue-stat--progress" data-tint="blue">
        <div className="queue-stat__row">
          <p className="queue-stat__label">Разобрано сегодня</p>
          <p className="queue-stat__value queue-stat__value--small">{done ? <Count value={done.total} /> : '—'}</p>
        </div>
        <div className="queue-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}
          aria-label="Доля разобранного за сегодня">
          <span style={{ width: `${progress * 100}%` }} />
        </div>
        {done && (
          <p className="queue-stat__hint">
            <span className="queue-dot queue-dot--approve" />одобрено {done.approved}
            <span className="queue-dot queue-dot--decline" />отклонено {done.declined}
            {waiting.length > 0 && <>, осталось {waiting.length} {plural(waiting.length, ['операция', 'операции', 'операций'])}</>}
          </p>
        )}
      </article>
    </section>
  );
}
