import { lazy, useCallback, useState } from 'react';
import type { Monitoring, MonitoringRange } from '../../shared/api/monitoring.ts';
import { useSwissTheme } from '../../shared/lib/useSwissTheme.ts';
import { hasWebGL } from '../../shared/lib/webgl.ts';
import { LazyView } from '../../shared/ui/LazyView.tsx';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ClusterPanel } from './ClusterPanel.tsx';
import type { Picked } from './clusterScene.ts';
import { KubernetesSection } from './KubernetesSection.tsx';
import { LinesChart } from './LinesChart.tsx';
import { formatBytes, formatCores, formatRps, formatSeconds, formatShare, serviceHealth, serviceTitle } from './monitoring.ts';
import { HealthBadge, Meter } from './parts.tsx';
import { useMonitoring } from './queries.ts';
import { TerraformSection } from './TerraformSection.tsx';
import '../../shared/ui/charts/charts.css';
import '../overview/network/network.css';
import './monitoring.css';

// three.js is large: the figures and the tables are on screen before it arrives.
const ClusterStage = lazy(async () => ({ default: (await import('./ClusterStage.tsx')).ClusterStage }));

const ranges: { value: MonitoringRange; label: string }[] = [
  { value: '15m', label: '15 минут' },
  { value: '1h', label: 'Час' },
  { value: '6h', label: '6 часов' },
  { value: '24h', label: 'Сутки' },
];

const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** The site at work: requests in pipes above, the cluster that serves them below. For administrators. */
export function MonitoringPage() {
  useSwissTheme();
  const { can } = useAuth();
  if (!can('viewMonitoring')) {
    return (
      <>
        <PageHeader title="Мониторинг" />
        <div className="panel"><EmptyState title="Раздел доступен только администратору" /></div>
      </>
    );
  }
  return <MonitoringScreen />;
}

function MonitoringScreen() {
  const [range, setRange] = useState<MonitoringRange>('15m');
  const [picked, setPicked] = useState<Picked>(null);
  const pick = useCallback((next: Picked) => setPicked(next), []);
  const query = useMonitoring(range);
  const data = query.data;
  const live = data?.status === 'ok' ? data : null;

  return (
    <>
      <section className={`network cluster${data && !live ? ' cluster--empty' : ''}`} aria-label="Состояние сайта">
        {!data && !query.error && <div className="network__loading"><Loading label="Собираем показатели…" /></div>}
        {data && !live && (
          <div className="network__empty">
            {data.status === 'disabled' ? (
              <EmptyState title="Сбор метрик не подключён">В настройках accounts-service не указан адрес Prometheus.</EmptyState>
            ) : (
              <EmptyState title="Prometheus не отвечает">Сайт при этом может работать нормально: недоступны только показатели. Страница проверяет связь каждые 15 секунд.</EmptyState>
            )}
            {data.grafana_url && <a className="button" href={data.grafana_url} target="_blank" rel="noreferrer">Открыть Grafana</a>}
          </div>
        )}
        {live && (hasWebGL() ? (
          <LazyView label="Загружаем 3D…" failed="Не удалось загрузить 3D. Обновите страницу.">
            <ClusterStage data={live} picked={picked} onPick={pick} />
          </LazyView>
        ) : <div className="network__failed"><p>Этот браузер не показывает 3D. Те же данные есть в панели и в таблицах ниже.</p></div>)}

        <div className="network__over">
          <div className="network__figures">
            <h1 className="network__main">Мониторинг</h1>
            {live && <Figures data={live} />}
            {live && <p className="cluster__updated">Данные на {time.format(new Date(live.generated_at))}</p>}
            {live?.partial && <p className="cluster__partial" role="status">Часть показателей получить не удалось, на их месте стоит прочерк.</p>}
          </div>
          {live && <ClusterPanel data={live} picked={picked} onPick={pick} />}
          {live && (
            <div className="network__foot">
              <p className="network__legend">
                <span>Толщина трубы: запросы в секунду</span>
                <span className="cluster__key"><i className="is-line" />запросы не измеряются</span>
                {live.kubernetes && <span>Кубик: под, высота плиты: CPU узла</span>}
                <span className="cluster__key"><i />работает</span>
                <span className="cluster__key"><i className="is-review" />требует внимания</span>
                <span className="cluster__key"><i className="is-declined" />не работает</span>
                <span className="cluster__key"><i className="is-outline" />{live.kubernetes ? 'запускается или нет метрик' : 'нет метрик'}</span>
                {!live.kubernetes && <span>Узлы и поды появятся, когда приложение запущено в Kubernetes</span>}
              </p>
            </div>
          )}
        </div>
      </section>

      {query.error && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
      {live && <Load data={live} range={range} onRange={setRange} />}
      {data && <TerraformSection terraform={data.terraform} />}
    </>
  );
}

function Figures({ data }: { data: Monitoring }) {
  const up = data.services.reduce((sum, s) => sum + s.up, 0);
  const instances = data.services.reduce((sum, s) => sum + s.instances, 0);
  const risk = (on: boolean) => (on ? 'is-declined' : undefined);
  return (
    <dl className="network__numbers">
      <div><dt>Запросов в секунду</dt><dd>{formatRps(data.rps)}</dd></div>
      <div className={risk((data.error_ratio ?? 0) > 0.01)}><dt>Ошибки 5xx</dt><dd>{formatShare(data.error_ratio)}</dd></div>
      <div className={risk((data.p95_seconds ?? 0) > 0.5)}><dt>Время ответа, p95</dt><dd>{formatSeconds(data.p95_seconds)}</dd></div>
      <div className={risk(up < instances)}><dt>Копий работает</dt><dd>{instances ? <>{up} <small>из {instances}</small></> : '—'}</dd></div>
    </dl>
  );
}

function Load({ data, range, onRange }: { data: Monitoring; range: MonitoringRange; onRange: (range: MonitoringRange) => void }) {
  return (
    <>
      <div className="monitoring__head">
        <h2>Нагрузка за период</h2>
        <div className="monitoring__filters">
          {data.grafana_url && <a className="button button--quiet" href={data.grafana_url} target="_blank" rel="noreferrer">Открыть Grafana</a>}
          <div className="segmented" role="group" aria-label="Период графиков">
            {ranges.map((item) => (
              <button key={item.value} type="button" className="segmented__item" aria-pressed={range === item.value} onClick={() => onRange(item.value)}>
                {item.label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="monitoring__charts">
        <LinesChart data={data} id="traffic-title" title="Запросы" subtitle="в секунду по сервисам" lines={data.traffic} format={formatRps} floor={1} now={(s) => s.rps} />
        <LinesChart data={data} id="latency-title" title="Время ответа" subtitle="p95: 95 % запросов быстрее" lines={data.latency} format={formatSeconds} floor={0.05} now={(s) => s.p95_seconds} limit={0.5} />
        <LinesChart data={data} id="errors-title" title="Ошибки 5xx" subtitle="доля запросов с ошибкой сервера" lines={data.errors} format={formatShare} floor={0.01} now={(s) => s.error_ratio} limit={0.01} />
      </div>

      <section className="section" aria-labelledby="services-title">
        <h2 id="services-title">Сервисы</h2>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Сервис</th><th>Состояние</th><th className="num">Экземпляры</th><th className="num">Запросов/с</th><th className="num">5xx</th>
                <th className="num">p95</th><th className="num">CPU, ядер</th><th className="num">Память</th><th>Соединения с БД</th>
              </tr>
            </thead>
            <tbody>
              {data.services.map((s) => (
                <tr key={s.name}>
                  <td><span className="monitoring__name">{serviceTitle(s.name)}</span><div className="monitoring__sub">{s.name}</div></td>
                  <td><HealthBadge {...serviceHealth(s)} /></td>
                  <td className="num">{s.up} из {s.instances}</td>
                  <td className="num">{formatRps(s.rps)}</td>
                  <td className="num">{formatShare(s.error_ratio)}</td>
                  <td className="num">{formatSeconds(s.p95_seconds)}</td>
                  <td className="num">{formatCores(s.cpu_cores)}</td>
                  <td className="num">{formatBytes(s.memory_bytes)}</td>
                  <td><Meter ratio={s.db_pool_ratio} label="Соединения с БД" /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {data.kubernetes && <KubernetesSection data={data} kubernetes={data.kubernetes} />}
    </>
  );
}
