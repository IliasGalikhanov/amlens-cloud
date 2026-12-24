import type { Rule, RuleInput, RuleKind } from '../../shared/api/types.ts';
import { currencies } from '../../shared/api/types.ts';
import { plural } from '../../shared/lib/format.ts';
import { formatMoney, parseAmount } from '../../shared/lib/money.ts';

/**
 * Parameters of each rule kind, with the same limits scoring-service checks
 * (backend/services/scoring/internal/domain/conditions.go), so the form can
 * say what is wrong before the request is sent.
 */

type FieldType = 'int' | 'money' | 'currency' | 'keywords';

export interface ParamField {
  key: string;
  label: string;
  type: FieldType;
  min?: number;
  max?: number;
  hint?: string;
}

export const paramFields: Record<RuleKind, ParamField[]> = {
  amount_above: [
    { key: 'min_amount', label: 'Сумма от', type: 'money' },
    { key: 'currency', label: 'Валюта', type: 'currency', hint: 'Правило смотрит только на операции в этой валюте' },
  ],
  velocity: [
    { key: 'max_count', label: 'Операций уже было', type: 'int', min: 1, max: 1000 },
    { key: 'window_minutes', label: 'За минут', type: 'int', min: 1, max: 1440 },
  ],
  night_time: [
    { key: 'from_hour', label: 'С часа', type: 'int', min: 0, max: 23 },
    { key: 'to_hour', label: 'До часа', type: 'int', min: 0, max: 23, hint: 'Можно через полночь: с 22 до 6' },
  ],
  merchant_keywords: [
    { key: 'keywords', label: 'Слова в названии продавца', type: 'keywords', min: 1, max: 50, hint: 'Через запятую, от 2 до 50 символов, регистр не важен' },
  ],
  transfer_cycle: [
    { key: 'max_length', label: 'Переводов в круге, не больше', type: 'int', min: 2, max: 6 },
    { key: 'window_hours', label: 'За часов', type: 'int', min: 1, max: 720 },
  ],
  fraud_ring: [
    { key: 'min_members', label: 'Счетов в группе, от', type: 'int', min: 3, max: 100 },
    { key: 'min_transfers', label: 'Переводов внутри, от', type: 'int', min: 2, max: 10000 },
    { key: 'window_hours', label: 'За часов', type: 'int', min: 1, max: 720 },
  ],
  ml_model: [
    { key: 'min_risk', label: 'Риск от, %', type: 'int', min: 1, max: 99, hint: 'Мошенничество редкое, поэтому 10% — уже много. Модель смотрит только на операции в тенге' },
  ],
};

const defaults: Record<RuleKind, Record<string, unknown>> = {
  amount_above: { min_amount: '500000.00', currency: 'KZT' },
  velocity: { max_count: 5, window_minutes: 10 },
  night_time: { from_hour: 0, to_hour: 6 },
  merchant_keywords: { keywords: ['casino', 'bet'] },
  transfer_cycle: { max_length: 4, window_hours: 168 },
  fraud_ring: { min_members: 4, min_transfers: 6, window_hours: 168 },
  ml_model: { min_risk: 10 },
};

/** What the form edits: every value as typed. */
export interface RuleDraft {
  name: string;
  kind: RuleKind;
  score: string;
  enabled: boolean;
  params: Record<string, string>;
}

function paramsToStrings(kind: RuleKind, params: Record<string, unknown>) {
  const out: Record<string, string> = {};
  for (const field of paramFields[kind]) {
    const value = params[field.key] ?? defaults[kind][field.key];
    out[field.key] = Array.isArray(value) ? value.join(', ') : value === undefined ? '' : String(value);
  }
  return out;
}

export function draftFromRule(rule: Rule | null): RuleDraft {
  if (!rule) return { name: '', kind: 'amount_above', score: '40', enabled: true, params: paramsToStrings('amount_above', {}) };
  return { name: rule.name, kind: rule.kind, score: String(rule.score), enabled: rule.enabled, params: paramsToStrings(rule.kind, rule.params) };
}

/** Switching the kind starts from that kind's usual values. */
export function withKind(draft: RuleDraft, kind: RuleKind): RuleDraft {
  return { ...draft, kind, params: paramsToStrings(kind, {}) };
}

export const splitKeywords = (text: string) => text.split(/[,\n]/).map((word) => word.trim()).filter(Boolean);

const isInt = (text: string) => /^\d+$/.test(text.trim());

/** Field → message for everything that would be refused. Empty when the draft can be sent. */
export function validateDraft(draft: RuleDraft): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = draft.name.trim();
  if (name.length < 3 || name.length > 100) errors.name = 'Название от 3 до 100 символов';
  const score = Number(draft.score);
  if (!isInt(draft.score) || score < 1 || score > 100) errors.score = 'Балл — целое число от 1 до 100';

  for (const field of paramFields[draft.kind]) {
    const value = (draft.params[field.key] ?? '').trim();
    const key = `params.${field.key}`;
    if (field.type === 'int') {
      if (!isInt(value) || Number(value) < field.min! || Number(value) > field.max!) {
        errors[key] = `Целое число от ${field.min} до ${field.max}`;
      }
    } else if (field.type === 'money') {
      const amount = parseAmount(value);
      if (!amount || amount === '0.00') errors[key] = 'Положительная сумма, например 500000 или 500000,50';
    } else if (field.type === 'currency') {
      if (!currencies.includes(value as never)) errors[key] = 'Выберите валюту';
    } else if (field.type === 'keywords') {
      const words = splitKeywords(value);
      if (words.length < 1 || words.length > 50) errors[key] = 'Укажите от 1 до 50 слов';
      else if (words.some((word) => word.length < 2 || word.length > 50)) errors[key] = 'Каждое слово от 2 до 50 символов';
    }
  }
  if (draft.kind === 'night_time' && !errors['params.from_hour'] && !errors['params.to_hour']
    && Number(draft.params.from_hour) === Number(draft.params.to_hour)) {
    errors['params.to_hour'] = 'Начало и конец должны отличаться';
  }
  return errors;
}

/** The request body. Call only after validateDraft returned no errors. */
export function inputFromDraft(draft: RuleDraft): RuleInput {
  const params: Record<string, unknown> = {};
  for (const field of paramFields[draft.kind]) {
    const value = (draft.params[field.key] ?? '').trim();
    if (field.type === 'int') params[field.key] = Number(value);
    else if (field.type === 'money') params[field.key] = parseAmount(value);
    else if (field.type === 'keywords') params[field.key] = splitKeywords(value);
    else params[field.key] = value;
  }
  return { name: draft.name.trim(), kind: draft.kind, params, score: Number(draft.score), enabled: draft.enabled };
}

/** A rule's condition in one line: "сумма от 500 000 ₸". */
export function describeCondition(kind: RuleKind, params: Record<string, unknown>): string {
  const p = params as Record<string, never>;
  const hour = (h: number) => `${String(h).padStart(2, '0')}:00`;
  switch (kind) {
    case 'amount_above': return `сумма от ${formatMoney(String(p.min_amount), String(p.currency))}`;
    case 'velocity': return `уже ${p.max_count} ${plural(p.max_count, ['операция', 'операции', 'операций'])} за ${p.window_minutes} мин`;
    case 'night_time': return `с ${hour(p.from_hour)} до ${hour(p.to_hour)} по времени банка`;
    case 'merchant_keywords': return `продавец содержит: ${(p.keywords as string[] | undefined ?? []).join(', ')}`;
    case 'transfer_cycle': return `круг не длиннее ${p.max_length} ${plural(p.max_length, ['перевода', 'переводов', 'переводов'])}, окно ${p.window_hours} ч`;
    case 'fraud_ring': return `группа от ${p.min_members} ${plural(p.min_members, ['счёта', 'счетов', 'счетов'])} и ${p.min_transfers} ${plural(p.min_transfers, ['перевода', 'переводов', 'переводов'])}, окно ${p.window_hours} ч`;
    case 'ml_model': return `модель оценивает риск от ${p.min_risk}%`;
    default: return JSON.stringify(params);
  }
}
