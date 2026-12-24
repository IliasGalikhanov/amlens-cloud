import { Link } from 'react-router';
import type { Decision, Policy, Rule } from '../../../shared/api/types.ts';
import { formatShortDateTime, plural } from '../../../shared/lib/format.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { describeCondition } from '../ruleParams.ts';
import { aloneDecision, type Flow, type GatePick, type Route } from './flow.ts';

const outcome: Record<Decision, string> = { approve: 'одобрение', review: 'проверка', decline: 'отказ' };
const operations = (n: number) => `${n} ${plural(n, ['операция', 'операции', 'операций'])}`;

interface Props { flow: Flow; rules: Rule[]; policy: Policy | undefined; pick: GatePick; onPick: (pick: GatePick) => void }

/** Beside the gates: which rules fire together or, when something is picked, that rule or that combination. */
export function GatesPanel(props: Props) {
  const { flow, pick } = props;
  const route = pick && 'route' in pick && flow.routes.find((r) => r.key === pick.route);
  const gate = pick && 'gate' in pick ? flow.gates.findIndex((g) => g.id === pick.gate) : -1;
  return (
    <section className="pick" aria-label={route ? 'Выбранное сочетание' : gate >= 0 ? 'Выбранное правило' : 'Сочетания правил'}>
      {route ? <OneRoute {...props} route={route} /> : gate >= 0 ? <OneGate {...props} index={gate} /> : (
        <>
          <h2 className="pick__title">Что приводит к отказу и проверке</h2>
          {flow.routes.length === 0 && <p className="pick__note">Ни одно правило ещё не сработало.</p>}
          <Routes flow={flow} routes={flow.routes} listed={5} more=": нажмите на ворота, чтобы увидеть сочетания одного правила." onPick={props.onPick} />
        </>
      )}
    </section>
  );
}

function Routes({ flow, routes, listed, more, onPick }: { flow: Flow; routes: Route[]; listed: number; more: string; onPick: Props['onPick'] }) {
  return (
    <>
      <ul className="pick__list">
        {routes.slice(0, listed).map((route) => (
          <li key={route.key}>
            <button type="button" className="pick__row gates__route" onClick={() => onPick({ route: route.key })}>
              <span className="pick__who">{route.gates.map((i) => flow.gates[i].name).join(' + ')}</span>
              <span className="pick__sum">{route.score}</span>
              <span className={`pick__what pick__what--${route.decision}`}>{outcome[route.decision]}</span>
              <span className="pick__when">{operations(route.flights.length)}</span>
            </button>
          </li>
        ))}
      </ul>
      {routes.length > listed && <p className="pick__note">И ещё {routes.length - listed}{more}</p>}
    </>
  );
}

function OneRoute({ flow, route, onPick }: Props & { route: Route }) {
  const sum = route.points.reduce((a, b) => a + b, 0);
  const newest = [...route.flights].sort((a, b) => b.transaction.created_at.localeCompare(a.transaction.created_at));
  return (
    <>
      <button type="button" className="pick__close" onClick={() => onPick(null)}>Все правила</button>
      <h2 className="pick__title">Балл {route.score}: {outcome[route.decision]}</h2>
      <dl className="pick__facts">
        {route.gates.map((index, i) => <div key={index}><dt>{flow.gates[index].name}</dt><dd>+{route.points[i]}</dd></div>)}
        {sum > route.score && <div><dt>Сумма {sum}, засчитано</dt><dd>{route.score}</dd></div>}
      </dl>
      <p className="gates__caption">{operations(route.flights.length)}</p>
      <ul className="pick__list">
        {newest.slice(0, 3).map(({ id, transaction }) => (
          <li key={id}>
            <Link className="pick__row" to={transaction.status === 'review' ? `/queue/${id}` : `/transactions/${id}`}>
              <span className="pick__who">{formatMoney(transaction.amount.amount, transaction.amount.currency)}</span>
              <span className="pick__when">{formatShortDateTime(transaction.created_at)}</span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

function OneGate({ flow, rules, policy, index, onPick }: Props & { index: number }) {
  const gate = flow.gates[index];
  const rule = rules.find((r) => r.id === gate.id);
  const routes = flow.routes.filter((route) => route.gates.includes(index));
  const alone = policy && aloneDecision(gate.score, policy);
  return (
    <>
      <button type="button" className="pick__close" onClick={() => onPick(null)}>Все правила</button>
      <h2 className="pick__title">{gate.name}</h2>
      <p className="pick__note">{rule ? describeCondition(rule.kind, rule.params) : 'Правило удалено, но операции с ним остались.'}</p>
      <dl className="pick__facts">
        <div><dt>Балл</dt><dd>+{gate.score}</dd></div>
        {alone && <div><dt>Само по себе</dt><dd className={alone === 'approve' ? undefined : 'pick__status--review'}>{alone === 'approve' ? 'не остановит' : outcome[alone]}</dd></div>}
        <div><dt>Сработало</dt><dd>{gate.hits}</dd></div>
      </dl>
      {routes.length > 0 && <Routes flow={flow} routes={routes} listed={3} more=", баллы ниже или операций меньше." onPick={onPick} />}
      {gate.hits === 0 && <p className="pick__note">На этих операциях не срабатывало ни разу.</p>}
      {rule && <Link className="button button--primary pick__open" to={`/rules/${rule.id}`}>Открыть правило</Link>}
    </>
  );
}
