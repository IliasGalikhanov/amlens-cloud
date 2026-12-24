/** The ten digits after +7, whatever way the number was typed or pasted. */
export function phoneDigits(input: string): string {
  const digits = input.replace(/\D/g, '');
  const local = digits.length > 10 && /^[78]/.test(digits) ? digits.slice(1) : digits;
  return local.slice(0, 10);
}

/** "7011234567" → "701 123 45 67", also for a number still being typed. */
export function groupPhone(digits: string): string {
  return [digits.slice(0, 3), digits.slice(3, 6), digits.slice(6, 8), digits.slice(8, 10)].filter(Boolean).join(' ');
}

export const toPhone = (digits: string) => `+7${digits}`;
export const formatPhone = (phone: string) => `+7 ${groupPhone(phoneDigits(phone))}`;
