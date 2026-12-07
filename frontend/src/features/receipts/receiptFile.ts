import type { Receipt, ReceiptContentType, ReceiptStatus } from '../../shared/api/types.ts';

export const MAX_RECEIPT_BYTES = 10 * 1024 * 1024;
export const ACCEPT = '.jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf';

const byExtension: Record<string, ReceiptContentType> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', pdf: 'application/pdf',
};

/** The content type the backend accepts for this file, or why the file does not fit. */
export function checkReceiptFile(file: { name: string; type: string; size: number }):
  { ok: true; contentType: ReceiptContentType } | { ok: false; message: string } {
  const fromType = Object.values(byExtension).find((type) => type === file.type);
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const contentType = fromType ?? byExtension[extension];
  if (!contentType) return { ok: false, message: 'Подойдёт фото чека в JPEG или PNG либо PDF.' };
  if (file.size === 0) return { ok: false, message: 'Файл пустой.' };
  if (file.size > MAX_RECEIPT_BYTES) return { ok: false, message: 'Файл больше 10 МБ. Сожмите фото или сделайте снимок заново.' };
  return { ok: true, contentType };
}

/** A new file can be sent before the first one arrives and after an unreadable one; a checked receipt is final. */
export function canUploadReceipt(receipt: Pick<Receipt, 'status'> | null) {
  const open: (ReceiptStatus | undefined)[] = [undefined, 'awaiting_upload', 'unreadable'];
  return open.includes(receipt?.status);
}

export function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} КБ`;
  return `${(bytes / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`;
}
