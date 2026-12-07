import type { Receipt, ReceiptMismatch, Transaction } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { receiptMismatchLabel, receiptStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';

/** What OCR read from the receipt, next to the operation it should confirm. */
export function ReceiptVerdict({ receipt, transaction }: { receipt: Receipt; transaction: Transaction }) {
  const found = receipt.extracted ?? {};
  const mismatches = new Set<ReceiptMismatch>(receipt.mismatches ?? []);
  const flag = (...codes: ReceiptMismatch[]) => codes.some((code) => mismatches.has(code));

  return (
    <div className="receipt__verdict">
      <p className={`receipt__summary receipt__summary--${receipt.status}`}>{receiptStatusLabel[receipt.status]}</p>

      {receipt.status === 'unreadable' && (
        <p className="receipt__lead">Распознать текст не удалось. Сфотографируйте чек ровно, при хорошем свете, и отправьте снова.</p>
      )}

      {receipt.status !== 'unreadable' && (
        <table className="compare">
          <thead>
            <tr><th scope="col"><span className="visually-hidden">Поле</span></th><th scope="col">В чеке</th><th scope="col">В операции</th></tr>
          </thead>
          <tbody>
            <CompareRow
              label="Сумма" bad={flag('amount_mismatch', 'currency_mismatch')}
              found={found.total ? formatMoney(found.total.amount, found.total.currency) : undefined}
              expected={formatMoney(transaction.amount.amount, transaction.amount.currency)}
            />
            <CompareRow label="Дата" bad={flag('date_mismatch')}
              found={found.issued_at && formatDateTime(found.issued_at)} expected={formatDateTime(transaction.created_at)} />
            <CompareRow label="Продавец" found={found.merchant_name} expected={transaction.merchant_name} />
            <CompareRow label="БИН продавца" bad={flag('seller_bin_invalid')} found={found.seller_bin} mono />
            <CompareRow label="Фискальный признак" bad={flag('fiscal_sign_missing')} found={found.fiscal_sign} mono />
          </tbody>
        </table>
      )}

      {mismatches.size > 0 && (
        <ul className="receipt__problems">
          {[...mismatches].map((code) => <li key={code}>{receiptMismatchLabel[code] ?? code}</li>)}
        </ul>
      )}

      <p className="receipt__meta">
        {receipt.processed_at && <>Проверен {formatDateTime(receipt.processed_at)}. </>}
        {receipt.download_url && (
          <a href={receipt.download_url} target="_blank" rel="noreferrer noopener">Открыть файл чека</a>
        )}
        {receipt.download_url && <span className="muted"> — ссылка действует 5 минут</span>}
      </p>
    </div>
  );
}

interface RowProps { label: string; found?: string; expected?: string; bad?: boolean; mono?: boolean }

function CompareRow({ label, found, expected, bad = false, mono = false }: RowProps) {
  return (
    <tr className={bad ? 'compare__bad' : undefined}>
      <th scope="row">{label}</th>
      <td className={mono ? 'mono' : undefined}>{found || <span className="muted">не найдено</span>}</td>
      <td>{expected ?? <span className="muted">—</span>}</td>
    </tr>
  );
}
