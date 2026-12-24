import { lazy, Suspense, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ApiError } from '../../shared/api/http.ts';
import { currencies, type Rule, type RuleKind } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { ruleKindLabel } from '../../shared/lib/labels.ts';
import { useSwissTheme } from '../../shared/lib/useSwissTheme.ts';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useRule, useSaveRule } from './queries.ts';
import { describeCondition, draftFromRule, inputFromDraft, paramFields, validateDraft, withKind, type RuleDraft } from './ruleParams.ts';
import './rules.css';

// Charts of the backtest come with their own chunk.
const RuleBacktest = lazy(() => import('./RuleBacktest.tsx'));

const kinds = Object.keys(paramFields) as RuleKind[];

/** /rules/new and /rules/:ruleId. Analysts see the rule; only admins can change it. */
export function RuleEditPage() {
  useSwissTheme();
  const { ruleId } = useParams();
  const creating = !ruleId;
  const rule = useRule(ruleId);

  if (!creating && rule.isPending) return <Loading />;
  if (!creating && rule.isError) {
    return <><RuleHead title="Правило" /><ErrorNotice error={rule.error} onRetry={() => void rule.refetch()} /></>;
  }
  const current = creating ? null : rule.data ?? null;
  return (
    <>
      <RuleHead title={current ? current.name : 'Новое правило'} kind={current ? ruleKindLabel[current.kind] : undefined} />
      <RuleForm key={current?.id ?? 'new'} rule={current} />
    </>
  );
}

function RuleHead({ title, kind }: { title: string; kind?: string }) {
  return (
    <header className="rule-head">
      <Link className="rule-head__back" to="/rules">Все правила</Link>
      <h1>{title}</h1>
      {kind && <p className="rule-head__kind">{kind}</p>}
    </header>
  );
}

function RuleForm({ rule }: { rule: Rule | null }) {
  const { can } = useAuth();
  const editable = can('editRules');
  const navigate = useNavigate();
  const save = useSaveRule();
  const [draft, setDraft] = useState<RuleDraft>(() => draftFromRule(rule));
  const [touched, setTouched] = useState(false);
  const location = useLocation();
  // Just created: the page reopened at the rule's own address, keep the confirmation.
  const [saved, setSaved] = useState(Boolean((location.state as { created?: boolean } | null)?.created));

  const errors = validateDraft(draft);
  // A field the backend refused is shown next to that field too.
  const serverField = save.error instanceof ApiError && save.error.field ? save.error.field : undefined;
  const errorFor = (field: string) => (touched ? errors[field] : undefined) ?? (serverField === field ? 'Сервер не принял это значение' : undefined);

  const change = (patch: Partial<RuleDraft>) => { setDraft((d) => ({ ...d, ...patch })); setSaved(false); };
  const changeParam = (key: string, value: string) => change({ params: { ...draft.params, [key]: value } });

  function submit(event: FormEvent) {
    event.preventDefault();
    setTouched(true);
    if (Object.keys(errors).length > 0) return;
    save.mutate({ id: rule?.id, input: inputFromDraft(draft) }, {
      onSuccess: (result) => {
        setSaved(true);
        if (!rule) navigate(`/rules/${result.id}`, { replace: true, state: { created: true } });
      },
    });
  }

  const preview = Object.keys(errors).some((key) => key.startsWith('params.')) ? null : describeCondition(draft.kind, inputFromDraft(draft).params);

  const backtestInput = Object.keys(errors).length === 0 ? inputFromDraft(draft) : null;
  return (
    <div className={editable ? 'rule-edit' : 'rule-edit rule-edit--single'}>
    <form className="rule-form" onSubmit={submit} noValidate>
      <fieldset className="rule-form__body" disabled={!editable || save.isPending}>
        {!editable && <p className="rules__readonly">Менять правила может администратор.</p>}

        <Field label="Название" error={errorFor('name')}>
          <input className="input" value={draft.name} maxLength={100} onChange={(e) => change({ name: e.target.value })} aria-invalid={Boolean(errorFor('name'))} />
        </Field>

        <Field label="Что проверяет" error={errorFor('kind')}>
          <select className="select" value={draft.kind} onChange={(e) => change(withKind(draft, e.target.value as RuleKind))}>
            {kinds.map((kind) => <option key={kind} value={kind}>{ruleKindLabel[kind]}</option>)}
          </select>
        </Field>

        <div className="rule-form__params">
          {paramFields[draft.kind].map((field) => {
            const key = `params.${field.key}`;
            const value = draft.params[field.key] ?? '';
            return (
              <Field key={key} label={field.label} hint={field.hint} error={errorFor(key) ?? (serverField === 'params' ? 'Проверьте параметры' : undefined)}
                wide={field.type === 'keywords'}>
                {field.type === 'currency' ? (
                  <select className="select" value={value} onChange={(e) => changeParam(field.key, e.target.value)}>
                    {currencies.map((currency) => <option key={currency}>{currency}</option>)}
                  </select>
                ) : (
                  <input
                    className="input" value={value} aria-invalid={Boolean(errorFor(key))}
                    inputMode={field.type === 'int' ? 'numeric' : field.type === 'money' ? 'decimal' : 'text'}
                    onChange={(e) => changeParam(field.key, e.target.value)}
                  />
                )}
              </Field>
            );
          })}
        </div>
        {preview && <p className="rule-form__preview">Сработает, когда {preview}.</p>}

        <div className="rule-form__row">
          <Field label="Балл риска" hint="Сколько правило добавляет к баллу операции, от 1 до 100" error={errorFor('score')}>
            <input className="input rule-form__score" inputMode="numeric" value={draft.score} onChange={(e) => change({ score: e.target.value })} aria-invalid={Boolean(errorFor('score'))} />
          </Field>
          <label className="checkbox">
            <input type="checkbox" checked={draft.enabled} onChange={(e) => change({ enabled: e.target.checked })} />
            Правило работает
          </label>
        </div>

        {save.isError && <ErrorNotice error={save.error} />}
        {saved && !save.isPending && <p className="rule-form__saved" role="status">Сохранено. Новые операции оцениваются по этим условиям.</p>}

        {editable && (
          <div className="action__row">
            <button type="submit" className="button button--primary">{save.isPending ? 'Сохраняем…' : rule ? 'Сохранить правило' : 'Создать правило'}</button>
            <Link className="button" to="/rules">Отмена</Link>
          </div>
        )}
        {rule && <p className="muted rule-form__meta">Создано {formatDateTime(rule.created_at)}, изменено {formatDateTime(rule.updated_at)}</p>}
      </fieldset>
    </form>
    {editable && (
      <Suspense fallback={<Loading label="Готовим проверку на истории…" />}>
        <RuleBacktest rule={rule} input={backtestInput} />
      </Suspense>
    )}
    </div>
  );
}

function Field({ label, hint, error, wide, children }: { label: string; hint?: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`field${wide ? ' field--wide' : ''}`}>
      <span className="field__label">{label}</span>
      {children}
      {error ? <span className="field__error">{error}</span> : hint && <span className="field__hint">{hint}</span>}
    </label>
  );
}
