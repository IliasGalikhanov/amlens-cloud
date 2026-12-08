import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Rule } from '../../shared/api/types.ts';
import { ruleKindLabel } from '../../shared/lib/labels.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { PageIntro } from '../../shared/ui/PageIntro.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { useRuleStats } from '../overview/queries.ts';
import { describeCondition } from './ruleParams.ts';
import { ruleToInput, useRules, useSaveRule } from './queries.ts';
import './rules.css';

export function RulesPage() {
  const rules = useRules();
  const policy = usePolicy();
  const { can } = useAuth();
  const editable = can('editRules');
  const navigate = useNavigate();

  // How often each rule fired in the last 30 days, counted by scoring-service.
  const stats = useRuleStats('month');
  const hits = useMemo(() => new Map((stats.data?.items ?? []).map((r) => [r.rule_id, r.hits])), [stats.data]);
  const evaluated = stats.data?.evaluations ?? 0;
  const maxHits = Math.max(1, ...hits.values());

  const sorted = [...(rules.data ?? [])].sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.score - a.score);

  return (
    <>
      <PageHeader title="Правила скоринга">
        {editable && <Link className="button button--primary" to="/rules/new">Новое правило</Link>}
      </PageHeader>

      <PageIntro
        icon="shield"
        facts={policy.data ? [
          { label: 'На проверку от', value: policy.data.review_at, tone: 'review' },
          { label: 'Отказ от', value: policy.data.decline_at, tone: 'decline' },
          { label: 'Оценок за 30 дней', value: evaluated.toLocaleString('ru-RU') },
        ] : []}
      >
        Баллы сработавших правил складываются, максимум {policy.data?.max_score ?? 100}. Изменения действуют сразу,
        уже оценённые операции не пересчитываются. «Срабатывало» — сколько раз правило сработало за 30 дней.
      </PageIntro>

      {rules.isPending && <Loading />}
      {rules.isError && <ErrorNotice error={rules.error} onRetry={() => void rules.refetch()} />}
      {rules.isSuccess && sorted.length === 0 && (
        <EmptyState title="Правил нет — все операции одобряются без проверки">
          {editable && <Link to="/rules/new">Создать первое правило</Link>}
        </EmptyState>
      )}

      {sorted.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Правило</th>
                <th>Срабатывает, когда</th>
                <th className="num">Балл</th>
                <th title="За последние 30 дней">Срабатывало</th>
                <th>Работает</th>
              </tr>
            </thead>
            <tbody>
              {sorted.map((rule) => (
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
                        <span className="hits__bar"><span style={{ width: `${((hits.get(rule.id) ?? 0) / maxHits) * 100}%` }} /></span>
                        <span className="hits__value">{hits.get(rule.id) ?? 0}</span>
                      </span>
                    ) : <span className="muted">…</span>}
                  </td>
                  <td onClick={(event) => event.stopPropagation()}>
                    <EnabledSwitch rule={rule} editable={editable} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

/** Admins switch a rule on and off right from the list; others just see the state. */
function EnabledSwitch({ rule, editable }: { rule: Rule; editable: boolean }) {
  const save = useSaveRule();
  if (!editable) return <span className={rule.enabled ? '' : 'muted'}>{rule.enabled ? 'Да' : 'Выключено'}</span>;
  return (
    <label className="switch">
      <input
        type="checkbox" role="switch" checked={rule.enabled} disabled={save.isPending}
        aria-label={`Правило «${rule.name}» работает`}
        onChange={() => save.mutate({ id: rule.id, input: { ...ruleToInput(rule), enabled: !rule.enabled } })}
      />
      <span className="switch__track" aria-hidden="true" />
      {save.isError && <span className="field__error" role="alert">Не сохранилось</span>}
    </label>
  );
}
