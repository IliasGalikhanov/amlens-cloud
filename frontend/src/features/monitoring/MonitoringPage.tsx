import { useState } from 'react';
import type { Monitoring, MonitoringRange } from '../../shared/api/monitoring.ts';
import { chartColors } from '../../shared/ui/charts/chartTheme.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { StatTile, StatTiles } from '../../shared/ui/StatTile.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { ClusterCard } from './ClusterCard.tsx';
import { KubernetesSection } from './KubernetesSection.tsx';
import { LinesChart } from './LinesChart.tsx';
import { formatBytes, formatCores, formatRps, formatSeconds, formatShare, serviceHealth } from './monitoring.ts';
import { HealthBadge, Meter } from './parts.tsx';
import { useMonitoring } from './queries.ts';
import { TerraformSection } from './TerraformSection.tsx';
import '../../shared/ui/charts/charts.css';
import './monitoring.css';

const ranges: { value: MonitoringRange; label: string }[] = [
  { value: '15m', label: '15 минут' },
  { value: '1h', label: 'Час' },
  { value: '6h', label: '6 часов' },
  { value: '24h', label: 'Сутки' },
];

const time = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** Load of the site, the cluster and the infrastructure, for administrators. */
export function MonitoringPage() {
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
  const query = useMonitoring(range);
  const data = query.data;

  return (
    <>
      <PageHeader title="Мониторинг" subtitle="Нагрузка на сайт, узлы Kubernetes и инфраструктура Terraform.">
        {data && <span className="muted monitoring__updated">Данные на {time.format(new Date(data.generated_at))}</span>}
        {data?.grafana_url && <a className="button button--quiet" href={data.grafana_url} target="_blank" rel="noreferrer">Открыть Grafana</a>}
        <div className="segmented" role="group" aria-label="Период">
          {ranges.map((item) => (
            <button key={item.value} type="button" className="segmented__item" aria-pressed={range === item.value} onClick={() => setRange(item.value)}>
              {item.label}
            </button>
          ))}
        </div>
      </PageHeader>

      {query.error && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
      {!data && !query.error && <Loading label="Собираем показатели…" />}
      {data && (
        <>
          {data.status === 'ok' ? <Load data={data} /> : (
            <div className="panel">
              {data.status === 'disabled' ? (
                <EmptyState title="Сбор метрик не подключён">В настройках accounts-service не указан адрес Prometheus.</EmptyState>
              ) : (
                <EmptyState title="Prometheus не отвечает">Сайт при этом может работать нормально: недоступны только показатели. Страница проверяет связь каждые 15 секунд.</EmptyState>
              )}
            </div>
          )}
          <TerraformSection terraform={data.terraform} />
        </>
      )}
    </>
  );
}

function Load({ data }: { data: Monitoring }) {
  const c = chartColors();
  const colors = new Map(Object.entries({ 'accounts-service': c.accent, 'transactions-service': c.series2, 'scoring-service': c.series3 }));
  const up = data.services.reduce((sum, s) => sum + s.up, 0);
  const instances = data.services.reduce((sum, s) => sum + s.instances, 0);
  // Without data the tile stays grey: a green tick would promise too much.
  const errorLook = data.error_ratio === null ? { tone: 'plain', icon: 'shield' } as const
    : data.error_ratio > 0.01 ? { tone: 'decline', icon: 'cross' } as const : { tone: 'approve', icon: 'check' } as const;
  const chart = { data, colors };

  return (
    <>
      {data.partial && <div className="notice monitoring__partial" role="status">Часть показателей получить не удалось, на их месте стоит прочерк.</div>}

      <StatTiles label="Нагрузка сейчас">
        <StatTile label="Запросов в секунду" value={formatRps(data.rps)} hint="все сервисы, за последнюю минуту" tone="accent" icon="bolt" />
        <StatTile label="Ошибки сервера (5xx)" value={formatShare(data.error_ratio)} hint="оповещение при доле выше 1 %" {...errorLook} />
        <StatTile label="Время ответа, p95" value={formatSeconds(data.p95_seconds)} hint="95 % запросов быстрее этого" icon="clock" />
        <StatTile label="Экземпляры сервисов" value={`${up} из ${instances}`} hint="отвечают Prometheus" tone={up < instances || instances === 0 ? 'review' : 'approve'} icon="shield" />
      </StatTiles>

      <ClusterCard data={data} />

      <div className="monitoring__charts">
        <LinesChart {...chart} id="traffic-title" title="Запросы" subtitle="в секунду по сервисам" lines={data.traffic} format={formatRps} floor={1} now={(s) => s.rps} />
        <LinesChart {...chart} id="latency-title" title="Время ответа" subtitle="p95: 95 % запросов быстрее" lines={data.latency} format={formatSeconds} floor={0.05} now={(s) => s.p95_seconds} limit={0.5} />
        <LinesChart {...chart} id="errors-title" title="Ошибки 5xx" subtitle="доля запросов с ошибкой сервера" lines={data.errors} format={formatShare} floor={0.01} now={(s) => s.error_ratio} limit={0.01} />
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
                  <td className="monitoring__name">{s.name}</td>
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

      {data.kubernetes ? <KubernetesSection data={data} kubernetes={data.kubernetes} /> : (
        <section className="section" aria-labelledby="nodes-title">
          <h2 id="nodes-title">Узлы Kubernetes</h2>
          <div className="panel">
            <EmptyState title="Данных о кластере нет">Узлы и поды появятся, когда приложение запущено в Kubernetes и там установлен kube-state-metrics.</EmptyState>
          </div>
        </section>
      )}
    </>
  );
}
