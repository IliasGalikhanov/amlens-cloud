import type {
  AccountStatus, Decision, ReceiptMismatch, ReceiptStatus, Role, RuleKind, TransactionKind, TransactionStatus,
} from '../api/types.ts';

// Words the interface uses for backend enums, in one place so they stay consistent.

export const roleLabel: Record<Role, string> = { admin: 'Администратор', analyst: 'Аналитик' };

export const accountStatusLabel: Record<AccountStatus, string> = {
  active: 'Активен', blocked: 'Заблокирован', closed: 'Закрыт',
};

export const transactionKindLabel: Record<TransactionKind, string> = {
  purchase: 'Покупка', transfer: 'Перевод', withdrawal: 'Снятие наличных',
};

export const transactionStatusLabel: Record<TransactionStatus, string> = {
  pending: 'В обработке', review: 'На проверке', approved: 'Одобрена', declined: 'Отклонена',
};

export const decisionLabel: Record<Decision, string> = {
  approve: 'одобрить', review: 'на проверку', decline: 'отклонить',
};

export const reviewReasonLabel: Record<string, string> = {
  risk_score: 'Высокий балл риска',
  scoring_unavailable: 'Скоринг был недоступен — операция не проверена правилами',
};

const systemDeclineReasons: Record<string, string> = {
  account_not_active: 'Счёт отправителя заблокирован или закрыт',
  counterparty_not_active: 'Счёт получателя заблокирован или закрыт',
  daily_limit_exceeded: 'Превышен дневной лимит',
  risk_score_too_high: 'Балл риска выше порога отклонения',
};

/** System reasons are codes; an analyst's reason is free text and shown as is. */
export function declineReasonLabel(reason: string | undefined) {
  if (!reason) return '';
  return systemDeclineReasons[reason] ?? reason;
}

export function decidedByLabel(decidedBy: string | undefined, currentUserId?: string) {
  if (!decidedBy) return '—';
  if (decidedBy === 'system') return 'Система';
  if (decidedBy === 'scoring') return 'Скоринг';
  if (decidedBy === currentUserId) return 'Вы';
  return `Аналитик ${decidedBy.slice(0, 8)}`;
}

export const receiptStatusLabel: Record<ReceiptStatus, string> = {
  awaiting_upload: 'Ждём файл',
  verified: 'Чек подтверждает операцию',
  mismatch: 'Чек не совпадает с операцией',
  unreadable: 'Чек не удалось прочитать',
};

export const receiptMismatchLabel: Record<ReceiptMismatch, string> = {
  amount_mismatch: 'Сумма в чеке другая',
  currency_mismatch: 'Валюта в чеке другая',
  date_mismatch: 'Дата чека отличается больше чем на сутки',
  fiscal_sign_missing: 'Нет фискального признака',
  seller_bin_invalid: 'БИН продавца неверный',
};

export const ruleKindLabel: Record<RuleKind, string> = {
  amount_above: 'Крупная сумма',
  velocity: 'Частые операции',
  night_time: 'Ночное время',
  merchant_keywords: 'Продавец по ключевым словам',
  transfer_cycle: 'Деньги возвращаются отправителю',
  fraud_ring: 'Группа связанных счетов',
  ml_model: 'Обученная модель',
};

/** Why the rule matters, in the analyst's words; rule names are written by admins, often in English. */
export const ruleReasonLabel: Record<RuleKind, string> = {
  amount_above: 'Крупная сумма',
  velocity: 'Много операций подряд',
  night_time: 'Операция ночью',
  merchant_keywords: 'Продавец из группы риска',
  transfer_cycle: 'Деньги возвращаются отправителю',
  fraud_ring: 'Группа связанных счетов',
  ml_model: 'Модель считает операцию необычной',
};
