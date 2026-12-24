import { lazy, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Rule } from '../../shared/api/types.ts';
import { ruleKindLabel } from '../../shared/lib/labels.ts';
import { useSwissTheme } from '../../shared/lib/useSwissTheme.ts';
import { hasWebGL } from '../../shared/lib/webgl.ts';
import { LazyView } from '../../shared/ui/LazyView.tsx';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useRuleStats } from '../overview/queries.ts';
import { usePolicy } from '../scoring/queries.ts';
import { useAllTransactions } from '../transactions/queries.ts';
import { GatesPanel } from './gates/GatesPanel.tsx';
import { buildFlow, chooseOperations, sortRules, type GatePick } from './gates/flow.ts';
import { ruleToInput, useExplanations, useRules, useSaveRule } from './queries.ts';
import { describeCondition } from './ruleParams.ts';
import '../overview/network/network.css';
import './rules.css';

// three.js is large: the figures and the list are on screen before it arrives.
const GatesStage = lazy(async () => ({ default: (await import('./gates/GatesStage.tsx')).GatesStage }));

/** The rules as 3D gates that operations fly through, with the list of rules under them. */
export function RulesPage() {
  useSwissTheme();
  const rules = useRules();
  const policy = usePolicy();
  const all = useAllTransactions();
  const { can } = useAuth();
  const editable = can('editRules');
  const [pick, setPick] = useState<GatePick>(null);

  const chosen = useMemo(() => all.data && chooseOperations(all.data.items), [all.data]);
  const ids = useMemo(() => chosen?.flagged.map((t) => t.id), [chosen]);
  const explained = useExplanations(ids);
  const flow = useMemo(
    () => (chosen && rules.data && explained.data ? buildFlow(chosen, explained.data, rules.data) : null),
    [chosen, rules.data, explained.data],
  );
  const missing = chosen && explained.data && !explained.isPlaceholderData ? chosen.flagged.length - explained.data.length : 0;
  const broken = rules.error ?? all.error ?? explained.error;

  return (
    <>
      <section className="network gates" aria-label="Ворота правил">
        {!flow && !broken && <div className="network__loading"><Loading label="Расставляем ворота…" /></div>}
        {flow && flow.gates.length > 0 && (hasWebGL() ? (
          <LazyView label="Загружаем 3D…" failed="Не удалось загрузить 3D. Обновите страницу.">
            <GatesStage flow={flow} policy={policy.data} pick={pick} onPick={setPick} />
          </LazyView>
        ) : <div className="network__failed"><p>Этот браузер не показывает 3D. Те же данные есть в списке ниже.</p></div>)}

        <div className="network__over">
          <div className="network__figures">
            <h1 className="network__main">Правила</h1>
            <dl className="network__numbers">
              {rules.data && <div><dt>Работают</dt><dd>{rules.data.filter((r) => r.enabled).length} <small>из {rules.data.length}</small></dd></div>}
              {policy.data && <div className="is-review"><dt>Проверка от</dt><dd>{policy.data.review_at}</dd></div>}
              {policy.data && <div className="is-declined"><dt>Отказ от</dt><dd>{policy.data.decline_at}</dd></div>}
            </dl>
            {editable && <Link className="button button--primary gates__new" to="/rules/new">Новое правило</Link>}
          </div>
          {flow && flow.gates.length > 0 && <GatesPanel flow={flow} rules={rules.data ?? []} policy={policy.data} pick={pick} onPick={setPick} />}
          {flow && flow.gates.length > 0 && (
            <div className="network__foot">
              <p className="network__legend">
                <span>Ворота — правило</span>
                <span>Точка — операция{flow.hidden > 0 ? `, показаны последние ${flow.flights.length}` : ''}</span>
                <span>Высота — балл: если правило сработало, точка поднимается на его балл</span>
                <span>Числа справа — решения сразу после оценки, до аналитика</span>
                {missing > 0 && <span>Не загрузились объяснения: {missing}</span>}
              </p>
            </div>
          )}
        </div>
      </section>

      {rules.isError && <ErrorNotice error={rules.error} onRetry={() => void rules.refetch()} />}
      {all.isError && <ErrorNotice error={all.error} onRetry={() => void all.refetch()} />}
      {rules.isSuccess && rules.data.length === 0 && (
        <EmptyState title="Правил нет, все операции одобряются без проверки">
          {editable && <Link to="/rules/new">Создать первое правило</Link>}
        </EmptyState>
      )}
      {rules.data && rules.data.length > 0 && <RuleList rules={sortRules(rules.data)} editable={editable} />}
    </>
  );
}

function RuleList({ rules, editable }: { rules: Rule[]; editable: boolean }) {
  const navigate = useNavigate();
  // How often each rule fired in the last 30 days, counted by scoring-service.
  const stats = useRuleStats('month');
  const fired = new Map((stats.data?.items ?? []).map((r) => [r.rule_id, r]));
  const most = Math.max(1, ...[...fired.values()].map((r) => r.hits));

  return (
    <section className="rules" aria-labelledby="rules-title">
      <h2 id="rules-title">Все правила</h2>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Правило</th>
              <th>Срабатывает, когда</th>
              <th className="num">Балл</th>
              <th>Сработало за 30 дней</th>
              <th className="num">Из них отказ</th>
              <th>Работает</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((rule) => {
              const stat = fired.get(rule.id);
              const hits = stat?.hits ?? 0;
              const declined = stat?.by_decision.decline ?? 0;
              return (
                <tr key={rule.id} data-link className={rule.enabled ? undefined : 'rules__off'} onClick={() => navigate(`/rules/${rule.id}`)}>
                  <td>
                    <Link to={`/rules/${rule.id}`} onClick={(event) => event.stopPropagation()}>{rule.name}</Link>
                    <div className="rules__kind">{ruleKindLabel[rule.kind] ?? rule.kind}</div>
                  </td>
                  <td>{describeCondition(rule.kind, rule.params)}</td>
                  <td className="num"><strong>+{rule.score}</strong></td>
                  <td>
                    {stats.isSuccess ? (
                      <span className="hits">
                        <span className="hits__value">{hits}</span>
                        <span className="hits__bar"><span style={{ width: `${(hits / most) * 100}%` }} /></span>
                      </span>
                    ) : <span className="muted">{stats.isError ? '—' : '…'}</span>}
                  </td>
                  <td className={`num ${declined ? 'rules__declined' : 'muted'}`}>{stats.isSuccess ? declined : '—'}</td>
                  <td onClick={(event) => event.stopPropagation()}><EnabledSwitch rule={rule} editable={editable} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** Admins switch a rule on and off right from the list; others just see the state. */
function EnabledSwitch({ rule, editable }: { rule: Rule; editable: boolean }) {
  const save = useSaveRule();
  if (!editable) return <span className={rule.enabled ? '' : 'muted'}>{rule.enabled ? 'Да' : 'Выключено'}</span>;
  return (
    <label className="toggle">
      <input
        type="checkbox" role="switch" checked={rule.enabled} disabled={save.isPending}
        aria-label={`Правило «${rule.name}» работает`}
        onChange={() => save.mutate({ id: rule.id, input: { ...ruleToInput(rule), enabled: !rule.enabled } })}
      />
      <span className="toggle__track" aria-hidden="true" />
      {save.isError && <span className="field__error" role="alert">Не сохранилось</span>}
    </label>
  );
}
