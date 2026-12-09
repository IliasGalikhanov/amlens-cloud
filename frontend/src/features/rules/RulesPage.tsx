import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router';
import type { Rule } from '../../shared/api/types.ts';
import { ruleKindLabel } from '../../shared/lib/labels.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { StatTile, StatTiles } from '../../shared/ui/StatTile.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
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
  const maxHits = Math.max(1, ...hits.values());

  const sorted = [...(rules.data ?? [])].sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.score - a.score);

  return (
    <>
      <PageHeader title="Правила скоринга" subtitle={<>Баллы сработавших правил складываются: от {policy.data?.review_at ?? 40} — на проверку, от {policy.data?.decline_at ?? 80} — отказ.</>}>
        {editable && <Link className="button button--primary" to="/rules/new">Новое правило</Link>}
      </PageHeader>

      {rules.data && (
        <StatTiles label="Правила в цифрах">
          <StatTile
            label="Работают" value={`${rules.data.filter((r) => r.enabled).length} из ${rules.data.length}`}
            hint="выключенные правила не считают баллы" tone="approve" icon="check"
          />
          <StatTile
            label="Срабатываний за 30 дней" value={[...hits.values()].reduce((sum, n) => sum + n, 0).toLocaleString('ru-RU')}
            hint={`из ${(stats.data?.evaluations ?? 0).toLocaleString('ru-RU')} оценок скоринга`} tone="accent" icon="bolt"
          />
          <StatTile label="Порог проверки" value={policy.data?.review_at ?? '—'} hint="с этого балла операция ждёт аналитика" tone="review" icon="clock" />
          <StatTile label="Порог отказа" value={policy.data?.decline_at ?? '—'} hint="с этого балла операция отклоняется" tone="decline" icon="shield" />
        </StatTiles>
      )}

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
