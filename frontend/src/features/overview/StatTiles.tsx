import { Link } from 'react-router';
import { Area, AreaChart, ResponsiveContainer } from 'recharts';
import { plural } from '../../shared/lib/format.ts';
import { useCountUp } from '../../shared/lib/useCountUp.ts';
import { chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { Icon } from '../../shared/ui/Icon.tsx';
import type { Kpis, Range } from './stats.ts';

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

export function StatTiles({ kpis, range, spark }: { kpis: Kpis; range: Range; spark: number[] }) {
  const colors = chartColors();
  const sparkData = spark.map((value, i) => ({ i, value }));
  return (
    <section className="tiles" aria-label="Главные показатели">
      <article className="tile" data-tint="blue">
        <span className="tint-icon"><Icon name="transfer" /></span>
        <h2 className="tile__label">Операций</h2>
        <p className="tile__value"><Count value={kpis.total} /></p>
        <Delta now={kpis.total} then={kpis.totalBefore} goodWhenUp range={range} />
        <div className="tile__spark" aria-hidden="true">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={sparkData} margin={{ top: 2, right: 0, bottom: 0, left: 0 }}>
              <defs>
                <linearGradient id="spark-fill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={colors.accent} stopOpacity={0.18} />
                  <stop offset="100%" stopColor={colors.accent} stopOpacity={0} />
                </linearGradient>
              </defs>
              <Area type="monotone" dataKey="value" stroke={colors.accent} strokeWidth={2} fill="url(#spark-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </article>

      <Link to="/queue" className="tile tile--link lift" data-tint="orange">
        <span className="tint-icon"><Icon name="shield" /></span>
        <h2 className="tile__label">Ждут проверки</h2>
        <p className="tile__value"><Count value={kpis.waiting} /></p>
        <span className="tile__delta">{waitedText(kpis.oldestWaitingMinutes)}</span>
        <span className="tile__more">Открыть очередь</span>
      </Link>

      <article className="tile" data-tint="red">
        <span className="tint-icon"><Icon name="cross" /></span>
        <h2 className="tile__label">Доля отклонённых</h2>
        <p className="tile__value">
          <Count value={kpis.declinedShare * 100} format={(n) => `${n.toLocaleString('ru-RU', { maximumFractionDigits: 1 })} %`} />
        </p>
        <Delta now={kpis.declinedShare} then={kpis.declinedShareBefore} goodWhenUp={false} range={range} percentPoints />
      </article>

      <article className="tile" data-tint="purple">
        <span className="tint-icon"><Icon name="coin" /></span>
        <h2 className="tile__label">Сумма под риском</h2>
        <p className="tile__value"><Count value={Number(kpis.atRisk)} format={tenge} /></p>
        <span className="tile__delta">операции на проверке и отклонённые, в тенге</span>
      </article>
    </section>
  );
}
