import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { transactionsApi, uploadToSignedUrl } from '../../shared/api/transactions.ts';
import { isApiError } from '../../shared/lib/errors.ts';
import { transactionKeys } from '../transactions/queries.ts';
import { checkReceiptFile } from './receiptFile.ts';

/**
 * The receipt of a purchase, or null when none was asked for yet.
 * While a sent file waits for OCR the verdict is polled every 5 seconds; once there is a
 * download link (valid 5 minutes) it is renewed every 4 so the link on screen keeps working.
 */
export function useReceipt(transactionId: string, waitingForOcr: boolean) {
  return useQuery({
    queryKey: transactionKeys.receipt(transactionId),
    queryFn: () => transactionsApi.getReceipt(transactionId).catch((error: unknown) => {
      if (isApiError(error, 'receipt_not_found')) return null;
      throw error;
    }),
    refetchInterval: (query) => {
      const receipt = query.state.data;
      if (waitingForOcr && receipt?.status === 'awaiting_upload') return 5000;
      return receipt?.download_url ? 4 * 60_000 : false;
    },
  });
}

/** Ask for a signed link, then send the file straight to Object Storage. */
export function useUploadReceipt(transactionId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (file: File) => {
      const check = checkReceiptFile(file);
      if (!check.ok) throw new Error(check.message);
      const { upload, receipt } = await transactionsApi.requestReceiptUpload(transactionId, check.contentType);
      await uploadToSignedUrl(upload, file, check.contentType);
      return receipt;
    },
    onSuccess: (receipt) => client.setQueryData(transactionKeys.receipt(transactionId), receipt),
    onSettled: () => client.invalidateQueries({ queryKey: transactionKeys.receipt(transactionId) }),
  });
}
