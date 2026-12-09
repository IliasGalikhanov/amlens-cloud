import { Link } from 'react-router';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { plural } from '../../shared/lib/format.ts';
import { useCountUp } from '../../shared/lib/useCountUp.ts';
import { chartColors } from '../../shared/ui/charts/chartTheme.ts';
import type { Bucket, Kpis, Metric, Range } from './stats.ts';

const before: Record<Range, string> = { day: 'к прошлым суткам', week: 'к прошлой неделе', month: 'к прошлым 30 дням' };

function Delta({ now, then, goodWhenUp, range, percentPoints = false }: { now: number; then: number; goodWhenUp: boolean; range: Range; percentPoints?: boolean }) {
  if (then === 0) return <span className="tile__delta">не с чем сравнить: раньше операций не было</span>;
  const diff = percentPoints ? (now - then) * 100 : ((now - then) / then) * 100;
  const rounded = Math.round(diff * 10) / 10;
  if (rounded === 0) return <span className="tile__delta">без изменений {before[range]}</span>;
  const up = rounded > 0;
  const good = up === goodWhenUp;
  const text = `${up ? '+' : '−'}${Math.abs(rounded).toLocaleString('ru-RU')}${percentPoints ? ' п.п.' : ' %'}`;
  return (
    <span className={`tile__delta tile__delta--${good ? 'good' : 'bad'}`}>
      <span aria-hidden="true">{up ? '▲' : '▼'}</span> {text} <span className="tile__delta-rest">{before[range]}</span>
    </span>
  );
}

function Count({ value, format = (n: number) => Math.round(n).toLocaleString('ru-RU') }: { value: number; format?: (n: number) => string }) {
  const shown = useCountUp(value);
  return <>{format(shown)}</>;
}

const tenge = (n: number) => {
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} млн ₸`;
  if (n >= 1e3) return `${Math.round(n / 1e3).toLocaleString('ru-RU')} тыс. ₸`;
  return `${Math.round(n).toLocaleString('ru-RU')} ₸`;
};

function waitedText(minutes: number | null) {
  if (minutes === null) return 'очередь пуста';
  if (minutes < 60) return `дольше всех ждёт ${minutes} мин`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `дольше всех ждёт ${hours} ${plural(hours, ['час', 'часа', 'часов'])}`;
  const days = Math.round(hours / 24);
  return `дольше всех ждёт ${days} ${plural(days, ['день', 'дня', 'дней'])}`;
}

function Spark({ values, color, id }: { values: number[]; color: string; id: string }) {
  const data = values.map((value, i) => ({ i, value }));
  return (
    <div className="tile__spark" aria-hidden="true">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.22} />
              <stop offset="100%" stopColor={color} stopOpacity={0} />
            </linearGradient>
          </defs>
          <Area type="monotone" dataKey="value" stroke={color} strokeWidth={1.6} fill={`url(#${id})`} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Share as a small ring: how much of the circle the refused operations take. */
function ShareRing({ share }: { share: number }) {
  const r = 22;
  const length = 2 * Math.PI * r;
  return (
    <svg className="tile__ring" width="56" height="56" viewBox="0 0 56 56" aria-hidden="true">
      <circle cx="28" cy="28" r={r} fill="none" stroke="var(--decline-wash)" strokeWidth="6" />
      <circle
        cx="28" cy="28" r={r} fill="none" stroke="var(--decline)" strokeWidth="6" strokeLinecap="round"
        strokeDasharray={`${Math.max(0.001, Math.min(1, share)) * length} ${length}`} transform="rotate(-90 28 28)"
      />
    </svg>
  );
}

/**
 * The four figures of the period. The first three are also tabs: pressing one
 * shows that measure on the big chart below.
 */
export function StatTiles({ kpis, range, buckets, metric, onMetric }: {
  kpis: Kpis; range: Range; buckets: Bucket[]; metric: Metric; onMetric: (metric: Metric) => void;
}) {
  const c = chartColors();
  const series = (key: Metric) => buckets.map((b) => b[key]);
  const tab = (key: Metric, label: string) => (
    <button type="button" className="tile__hit" aria-pressed={metric === key} onClick={() => onMetric(key)} aria-label={`${label}: показать на графике`} />
  );

  return (
    <section className="tiles" aria-label="Главные показатели">
      <article className="tile tile--tab" data-selected={metric === 'total'}>
        {tab('total', 'Операций')}
        <h2 className="tile__label">Операций</h2>
        <p className="tile__value"><Count value={kpis.total} /></p>
        <Delta now={kpis.total} then={kpis.totalBefore} goodWhenUp range={range} />
        <Spark values={series('total')} color={c.accent} id="spark-total" />
      </article>

      <article className="tile tile--tab tile--waiting" data-selected={metric === 'review'}>
        {tab('review', 'На проверке')}
        <h2 className="tile__label">Ждут проверки</h2>
        <p className="tile__value"><Count value={kpis.waiting} /></p>
        <span className="tile__delta">{waitedText(kpis.oldestWaitingMinutes)}</span>
        <Link to="/queue" className="tile__more">Открыть очередь</Link>
        <Spark values={series('review')} color={c.review} id="spark-review" />
      </article>

      <article className="tile tile--tab tile--declined" data-selected={metric === 'declined'}>
        {tab('declined', 'Отклонено')}
        <ShareRing share={kpis.declinedShare} />
        <h2 className="tile__label">Доля отклонённых</h2>
        <p className="tile__value">
          <Count value={kpis.declinedShare * 100} format={(n) => `${n.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} %`} />
        </p>
        <Delta now={kpis.declinedShare} then={kpis.declinedShareBefore} goodWhenUp={false} range={range} percentPoints />
      </article>

      <article className="tile">
        <h2 className="tile__label">Сумма под риском</h2>
        <p className="tile__value"><Count value={Number(kpis.atRisk)} format={tenge} /></p>
        <span className="tile__delta">операции на проверке и отклонённые, в тенге</span>
      </article>
    </section>
  );
}
