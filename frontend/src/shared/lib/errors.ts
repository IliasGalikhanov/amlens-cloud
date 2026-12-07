import { ApiError } from '../api/http.ts';

// Backend error codes → what the person should know and do.

const messages: Record<string, string> = {
  network_error: 'Нет связи с сервером. Проверьте сеть и повторите.',
  invalid_credentials: 'Неверный email или пароль.',
  unauthenticated: 'Сессия закончилась. Войдите снова.',
  invalid_token: 'Сессия закончилась. Войдите снова.',
  forbidden: 'У вашей роли нет прав на это действие.',
  not_found: 'Запись не найдена.',
  invalid_json: 'Сервер не понял запрос. Обновите страницу и повторите.',
  body_too_large: 'Запрос слишком большой.',
  internal: 'Ошибка на сервере. Повторите позже.',
  dependency_unavailable: 'Сервис счетов временно недоступен. Повторите через несколько секунд.',

  account_not_found: 'Счёт не найден.',
  account_already_blocked: 'Счёт уже заблокирован.',
  account_not_blocked: 'Счёт не заблокирован.',
  account_closed: 'Счёт закрыт, изменить его нельзя.',
  email_taken: 'Пользователь с таким email уже есть.',

  transaction_not_found: 'Операция не найдена.',
  already_decided: 'По операции уже принято решение.',
  idempotency_conflict: 'Этот ключ уже использован для другой операции.',

  receipt_not_found: 'Чек ещё не загружали.',
  receipt_exists: 'Чек уже загружен или проверен.',
  receipt_not_allowed: 'Чек можно приложить только к покупке.',
  receipt_already_processed: 'Чек уже обработан.',
  storage_unreachable: 'Хранилище файлов недоступно. Повторите позже.',
  storage_rejected: 'Хранилище не приняло файл. Ссылка могла устареть — запросите новую.',

  rule_not_found: 'Правило не найдено.',
  rule_name_taken: 'Правило с таким названием уже есть.',
  evaluation_not_found: 'Скоринг не проверял эту операцию.',
};

const fieldLabels: Record<string, string> = {
  email: 'Email',
  password: 'Пароль',
  reason: 'Причина',
  amount: 'Сумма',
  daily_limit: 'Дневной лимит',
  holder_iin: 'ИИН',
  holder_name: 'Владелец',
  status: 'Статус',
  limit: 'Размер страницы',
  offset: 'Смещение',
  name: 'Название',
  kind: 'Тип правила',
  score: 'Балл',
  params: 'Параметры',
  content_type: 'Тип файла',
};

export function fieldLabel(field: string) {
  if (fieldLabels[field]) return fieldLabels[field];
  const param = field.replace(/^params\./, '');
  return paramLabels[param] ?? field;
}

export const paramLabels: Record<string, string> = {
  min_amount: 'Сумма от',
  currency: 'Валюта',
  max_count: 'Операций',
  window_minutes: 'За минут',
  from_hour: 'С часа',
  to_hour: 'До часа',
  keywords: 'Ключевые слова',
  max_length: 'Длина цепочки',
  window_hours: 'За часов',
  min_members: 'Счетов в группе',
  min_transfers: 'Переводов внутри',
};

/** Text for any error a screen catches. */
export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'validation_failed') {
      // The backend explains in English; the field name is what the person needs.
      return error.field ? `Проверьте поле «${fieldLabel(error.field)}».` : 'Проверьте введённые данные.';
    }
    if (messages[error.code]) return messages[error.code];
    if (error.status === 403) return messages.forbidden;
    if (error.status === 404) return messages.not_found;
    if (error.status >= 500) return messages.internal;
    return error.message;
  }
  return 'Что-то пошло не так. Обновите страницу.';
}

export function isApiError(error: unknown, code: string): error is ApiError {
  return error instanceof ApiError && error.code === code;
}
