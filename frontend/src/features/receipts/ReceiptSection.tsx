import { useState } from 'react';
import type { Receipt, Transaction } from '../../shared/api/types.ts';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { canUploadReceipt } from './receiptFile.ts';
import { ReceiptUpload } from './ReceiptUpload.tsx';
import { ReceiptVerdict } from './ReceiptVerdict.tsx';
import { useReceipt } from './queries.ts';
import './receipts.css';

/** Cash receipt of a purchase: send a photo, then see what OCR found and whether it matches. */
export function ReceiptSection({ transaction }: { transaction: Transaction }) {
  const [sent, setSent] = useState(false);
  const receipt = useReceipt(transaction.id, sent);

  return (
    <section className="panel" aria-labelledby="receipt-title">
      <div className="panel__head">
        <h2 id="receipt-title" className="panel__title">Кассовый чек</h2>
        {receipt.data && <ReceiptStatusBadge receipt={receipt.data} />}
      </div>
      <div className="panel__body receipt">
        {receipt.isPending && <Loading />}
        {receipt.isError && <ErrorNotice error={receipt.error} onRetry={() => void receipt.refetch()} />}
        {receipt.isSuccess && (
          <>
            {receipt.data === null && (
              <p className="receipt__lead">Чек ещё не приложен. Фото или скан подтвердит, что покупка была на самом деле.</p>
            )}
            {receipt.data?.status === 'awaiting_upload' && (
              <p className="receipt__lead">
                {sent
                  ? 'Файл отправлен. Распознаём чек — обычно это занимает до минуты, страница обновится сама.'
                  : 'Ссылка для загрузки выдана, но файл ещё не пришёл. Отправьте его ещё раз.'}
              </p>
            )}
            {receipt.data && receipt.data.status !== 'awaiting_upload' && (
              <ReceiptVerdict receipt={receipt.data} transaction={transaction} />
            )}
            {canUploadReceipt(receipt.data) && (
              <ReceiptUpload
                transactionId={transaction.id}
                again={receipt.data !== null}
                onSent={() => setSent(true)}
              />
            )}
          </>
        )}
      </div>
    </section>
  );
}

const tone: Record<Receipt['status'], string> = {
  awaiting_upload: 'neutral', verified: 'approve', mismatch: 'decline', unreadable: 'review',
};
const short: Record<Receipt['status'], string> = {
  awaiting_upload: 'Ждём файл', verified: 'Подтверждён', mismatch: 'Не совпадает', unreadable: 'Не прочитан',
};

function ReceiptStatusBadge({ receipt }: { receipt: Receipt }) {
  return <span className={`badge badge--${tone[receipt.status]}`}>{short[receipt.status]}</span>;
}
