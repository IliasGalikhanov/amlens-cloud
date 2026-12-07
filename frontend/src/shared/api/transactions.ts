import { ApiError, http } from './http.ts';
import type { Page, Receipt, ReceiptContentType, ReceiptUpload, Transaction, TransactionFilter } from './types.ts';

// transactions-service: operations, analyst decisions and cash receipts.

export const transactionsApi = {
  list: (filter: TransactionFilter = {}, signal?: AbortSignal) =>
    http.get<Page<Transaction>>('/api/v1/transactions', { ...filter }, signal),
  get: (id: string) => http.get<Transaction>(`/api/v1/transactions/${id}`),
  approve: (id: string) => http.post<Transaction>(`/api/v1/transactions/${id}/approve`),
  decline: (id: string, reason: string) => http.post<Transaction>(`/api/v1/transactions/${id}/decline`, { reason }),

  requestReceiptUpload: (id: string, contentType: ReceiptContentType) =>
    http.post<ReceiptUpload>(`/api/v1/transactions/${id}/receipts`, { content_type: contentType }),
  /** 404 receipt_not_found means no receipt was asked for yet. */
  getReceipt: (id: string) => http.get<Receipt>(`/api/v1/transactions/${id}/receipt`),
};

/**
 * Sends the file straight to Object Storage with the signed link.
 * No Authorization header: the signature in the URL is the permission.
 */
export async function uploadToSignedUrl(upload: ReceiptUpload['upload'], file: Blob, contentType: string) {
  let response: Response;
  try {
    response = await fetch(upload.url, {
      method: upload.method || 'PUT',
      headers: { 'Content-Type': contentType, ...upload.headers },
      body: file,
    });
  } catch {
    throw new ApiError(0, 'storage_unreachable', 'Object Storage is unreachable');
  }
  if (!response.ok) throw new ApiError(response.status, 'storage_rejected', `Object Storage answered ${response.status}`);
}

/** Reads every page; the backend caps one page at 200 rows. */
export async function listAllTransactions(filter: Omit<TransactionFilter, 'limit' | 'offset'> = {}, max = 2000) {
  const limit = 200;
  const items: Transaction[] = [];
  for (let offset = 0; offset < max; offset += limit) {
    const page = await transactionsApi.list({ ...filter, limit, offset });
    items.push(...page.items);
    if (page.items.length < limit) break;
  }
  return items;
}
