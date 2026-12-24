import type { ReactNode } from 'react';
import type { Monitoring, Pod } from '../../shared/api/monitoring.ts';
import { appOf, buildFlows, CADDY, DATABASE, INTERNET, type Picked } from './clusterScene.ts';
import {
  formatBytes, formatCores, formatRps, formatSeconds, formatShare, nodeHealth, podState, problems, serviceHealth, serviceTitle, shortNode, sortPods, workloadNote,
  type Health, type Problem,
} from './monitoring.ts';

interface Props { data: Monitoring; picked: Picked; onPick: (picked: Picked) => void }

const PROBLEMS_LISTED = 6;
const PODS_LISTED = 6;
const tone = (health: Health) => (health === 'bad' ? 'pick__what--decline' : health === 'warning' ? 'pick__what--review' : '');
const pickOf = (p: Problem): Picked => (p.type === 'hub' ? { type: 'hub', id: p.id } : { type: p.type, name: p.id });

/** Beside the picture: what needs attention or, when something is picked, its figures. */
export function ClusterPanel({ data, picked, onPick }: Props) {
  return (
    <section className="pick cluster__panel" aria-label="Состояние кластера">
      {picked && <button type="button" className="pick__close" onClick={() => onPick(null)}>Назад</button>}
      {picked ? <Details data={data} picked={picked} onPick={onPick} /> : <Summary data={data} picked={picked} onPick={onPick} />}
    </section>
  );
}

function Row({ who, sum, what, when, health, onClick }: { who: string; sum?: string; what: string; when?: string; health: Health; onClick: () => void }) {
  return (
    <li>
      <button type="button" className="pick__row" onClick={onClick} title={who}>
        <span className="pick__who">{who}</span>
        <span className="pick__sum">{sum}</span>
        <span className={`pick__what ${tone(health)}`}>{what}</span>
        <span className="pick__when">{when}</span>
      </button>
    </li>
  );
}

function Summary({ data, onPick }: Props) {
  const found = problems(data);
  return (
    <>
      <h2 className="pick__title">{found.length ? 'Что не в порядке' : !data.services.length ? 'Сервисов не видно' : data.partial ? 'Проблем не видно' : 'Всё в порядке'}</h2>
      {data.services.length === 0 && <p className="pick__note">Prometheus работает, но метрик сервисов в нём нет.</p>}
      <ul className="pick__list">
        {found.slice(0, PROBLEMS_LISTED).map((p) => <Row key={`${p.type}/${p.id}`} who={p.title} what={p.label} health={p.health} onClick={() => onPick(pickOf(p))} />)}
      </ul>
      {found.length > PROBLEMS_LISTED && <p className="pick__note">И ещё {found.length - PROBLEMS_LISTED}: они есть в таблицах ниже.</p>}
      {data.services.length > 0 && (
        <>
          <p className="cluster__caption">Сервисы</p>
          <ul className="pick__list">
            {data.services.map((s) => (
              <Row
                key={s.name} who={serviceTitle(s.name)} sum={s.rps === null ? '—' : `${formatRps(s.rps)} в секунду`} what={serviceHealth(s).label} when={formatSeconds(s.p95_seconds)}
                health={serviceHealth(s).health} onClick={() => onPick({ type: 'hub', id: s.name })}
              />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

type Fact = [label: string, value: ReactNode];

function Sheet({ title, name, state, facts, note, children }: {
  title: string; name?: string; state?: { health: Health; label: string }; facts: Fact[]; note?: string; children?: ReactNode;
}) {
  return (
    <>
      <h2 className="pick__title cluster__title">{title}</h2>
      {name && name !== title && <p className="cluster__name">{name}</p>}
      {state && <p className={`cluster__state ${tone(state.health)}`}>{state.label}</p>}
      <dl className="pick__facts">{facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {note && <p className="pick__note">{note}</p>}
      {children}
    </>
  );
}

function Pods({ pods, onPick }: { pods: Pod[]; onPick: Props['onPick'] }) {
  if (!pods.length) return null;
  return (
    <>
      <p className="cluster__caption">Поды</p>
      <ul className="pick__list">
        {sortPods(pods).slice(0, PODS_LISTED).map((pod) => (
          <Row
            key={pod.name} who={pod.name} what={podState(pod).label} when={pod.restarts ? `перезапусков: ${pod.restarts}` : undefined}
            health={podState(pod).health} onClick={() => onPick({ type: 'pod', name: pod.name })}
          />
        ))}
      </ul>
      {pods.length > PODS_LISTED && <p className="pick__note">И ещё {pods.length - PODS_LISTED}: они есть в таблице ниже.</p>}
    </>
  );
}

function Details({ data, picked, onPick }: Props & { picked: NonNullable<Picked> }) {
  const k = data.kubernetes;
  const live = k?.pods.filter((p) => p.phase !== 'Succeeded') ?? [];

  if (picked.type === 'pod') {
    const pod = k?.pods.find((p) => p.name === picked.name);
    if (!pod) return <Sheet title={picked.name} facts={[]} note="Этого пода больше нет в кластере." />;
    return (
      <Sheet
        title={pod.name} state={podState(pod)}
        facts={[
          ['Узел', pod.node ? <button type="button" className="pick__link" onClick={() => onPick({ type: 'node', name: pod.node })}>{shortNode(pod.node)}</button> : 'ещё не назначен'],
          ['Перезапусков', pod.restarts],
        ]}
      />
    );
  }

  if (picked.type === 'node') {
    const node = k?.nodes.find((n) => n.name === picked.name);
    if (!node) return <Sheet title={picked.name} facts={[]} note="Этого узла больше нет в кластере." />;
    return (
      <Sheet
        title={`Узел ${shortNode(node.name)}`} name={node.name} state={nodeHealth(node)}
        facts={[
          ['CPU', `${formatShare(node.cpu_ratio)} из ${formatCores(node.cpu_cores)} vCPU`],
          ['Память', `${formatShare(node.memory_ratio)} из ${formatBytes(node.memory_bytes)}`],
        ]}
      >
        <Pods pods={live.filter((p) => p.node === node.name)} onPick={onPick} />
      </Sheet>
    );
  }

  const incoming = formatRps(buildFlows(data).find((f) => f.id === 'in')?.rps ?? null);
  if (picked.id === INTERNET) return <Sheet title="Интернет" facts={[['Запросов в секунду', incoming]]} note="Посчитано по метрикам сервисов, без страниц и картинок." />;
  if (picked.id === DATABASE) {
    return (
      <Sheet
        title="База" name="PostgreSQL" facts={data.services.map((s) => [serviceTitle(s.name), formatShare(s.db_pool_ratio)])}
        note="Сколько своих соединений с базой занял каждый сервис. Запросы к базе никто не считает, поэтому трубы к ней серые."
      />
    );
  }

  const workload = k?.workloads.find((w) => w.name === picked.id);
  const apps = k?.workloads.map((w) => w.name) ?? [];
  const pods = <Pods pods={live.filter((p) => appOf(p.name, apps) === picked.id)} onPick={onPick} />;
  const scale: Fact[] = workload ? [['Готово подов', `${workload.ready} из ${workload.desired}`]] : [];
  const note = workload && `Автомасштабирование: ${workloadNote(workload)}.`;
  if (picked.id === CADDY) {
    return <Sheet title="Вход" name="Caddy" facts={[['Запросов в секунду', incoming], ...scale]} note={note ?? 'Своих метрик у входа нет.'}>{pods}</Sheet>;
  }
  const s = data.services.find((service) => service.name === picked.id);
  if (!s) return <Sheet title={serviceTitle(picked.id)} facts={[]} note="Метрик этого сервиса больше нет." />;
  return (
    <Sheet
      title={serviceTitle(s.name)} name={s.name} state={serviceHealth(s)} note={note}
      facts={[
        ['Запросов в секунду', formatRps(s.rps)], ['Ошибки 5xx', formatShare(s.error_ratio)], ['Время ответа, p95', formatSeconds(s.p95_seconds)],
        ['Соединения с базой', formatShare(s.db_pool_ratio)], ...scale,
      ]}
    >
      {pods}
    </Sheet>
  );
}
