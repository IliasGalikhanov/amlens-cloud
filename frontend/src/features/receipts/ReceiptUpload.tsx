import { useRef, useState, type ChangeEvent, type DragEvent } from 'react';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { ACCEPT, checkReceiptFile, formatBytes } from './receiptFile.ts';
import { useUploadReceipt } from './queries.ts';

interface Props {
  transactionId: string;
  /** A receipt exists already (unreadable or not delivered): wording says "another file". */
  again: boolean;
  onSent: () => void;
}

/** Pick or drop one file; it goes straight to storage by a signed link, never through our servers. */
export function ReceiptUpload({ transactionId, again, onSent }: Props) {
  const upload = useUploadReceipt(transactionId);
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  function choose(next: File | undefined) {
    upload.reset();
    if (!next) return;
    const check = checkReceiptFile(next);
    setProblem(check.ok ? null : check.message);
    setFile(check.ok ? next : null);
  }

  const onDrop = (event: DragEvent) => {
    event.preventDefault();
    setDragging(false);
    choose(event.dataTransfer.files[0]);
  };

  const send = () => {
    if (!file) return;
    upload.mutate(file, { onSuccess: () => { setFile(null); onSent(); } });
  };

  return (
    <div className="receipt-upload">
      <div
        className={`dropzone${dragging ? ' dropzone--over' : ''}`}
        onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        <input
          ref={input} id={`receipt-${transactionId}`} type="file" accept={ACCEPT} className="visually-hidden"
          onChange={(event: ChangeEvent<HTMLInputElement>) => { choose(event.target.files?.[0]); event.target.value = ''; }}
        />
        {file ? (
          <p><span className="dropzone__file">{file.name}</span> <span className="muted">{formatBytes(file.size)}</span></p>
        ) : (
          <p>
            Перетащите файл сюда или{' '}
            <label htmlFor={`receipt-${transactionId}`} className="dropzone__pick">выберите на компьютере</label>
          </p>
        )}
        <p className="field__hint">JPEG, PNG или PDF, до 10 МБ</p>
      </div>

      {problem && <p className="field__error" role="alert">{problem}</p>}
      {upload.isError && <ErrorNotice error={upload.error} />}

      {file && (
        <div className="action__row">
          <button type="button" className="button button--primary" disabled={upload.isPending} onClick={send}>
            {upload.isPending ? 'Отправляем…' : again ? 'Отправить новый файл' : 'Отправить чек'}
          </button>
          <button type="button" className="button" disabled={upload.isPending} onClick={() => input.current?.click()}>
            Выбрать другой
          </button>
        </div>
      )}
    </div>
  );
}
