import { ApiError, bankAddress, type Payment, type PaymentStatus } from './api';
import type { Tone } from './theme';

/** The same words and colours as the console's status badges. */
export const statusLabel: Record<PaymentStatus, string> = {
  processing: 'В обработке', review: 'На проверке', completed: 'Одобрена', rejected: 'Отклонена',
};
export const statusTone: Record<PaymentStatus, Tone> = {
  processing: 'neutral', review: 'review', completed: 'approve', rejected: 'decline',
};

const rejectText: Record<string, string> = {
  account_blocked: 'Ваш счёт заблокирован. Обратитесь в банк.',
  recipient_unavailable: 'Счёт получателя сейчас не принимает переводы.',
  daily_limit: 'Превышен дневной лимит. Попробуйте завтра или меньшую сумму.',
  security: 'Операция отклонена системой безопасности банка.',
  not_accepted: 'Банк не смог принять эту операцию.',
};

/** What is happening with the payment and with the money. */
export function statusText(p: Payment): string {
  switch (p.status) {
    case 'completed': return p.direction === 'in' ? 'Деньги зачислены на ваш счёт.' : p.kind === 'transfer' ? 'Деньги уже у получателя.' : 'Покупка оплачена.';
    case 'review': return 'Специалист банка проверяет операцию. Сумма заморожена и спишется только после одобрения.';
    case 'processing': return 'Ждём ответа системы безопасности. Сумма заморожена, повторять операцию не нужно.';
    case 'rejected': return `${rejectText[p.reject_code ?? ''] ?? rejectText.security} Деньги остались на счёте.`;
  }
}

const messages: Record<string, string> = {
  invalid_credentials: 'Неверный номер или PIN.',
  login_locked: 'Слишком много неверных PIN. Попробуйте через 15 минут.',
  phone_taken: 'Этот номер уже зарегистрирован. Введите его PIN.',
  recipient_not_found: 'Клиента с таким номером нет.',
  insufficient_funds: 'Недостаточно денег на счёте.',
  antifraud_unavailable: 'Система безопасности недоступна. Повторите через минуту.',
};
const fields: Record<string, string> = {
  phone: 'Проверьте номер телефона.', full_name: 'Укажите имя и фамилию.', pin: 'PIN: от 4 до 6 цифр.',
  amount: 'Проверьте сумму.', merchant_name: 'Укажите магазин.', description: 'Комментарий слишком длинный.',
};

export function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'network_error') return `Нет связи с банком (${bankAddress()}). Проверьте, что телефон и ноутбук в одной сети Wi-Fi.`;
    return messages[error.code] ?? fields[error.field ?? ''] ?? 'Ошибка банка. Повторите позже.';
  }
  return 'Что-то пошло не так. Повторите ещё раз.';
}
