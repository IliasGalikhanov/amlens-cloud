import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { Transaction } from '../../shared/api/types.ts';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { isTyping } from './keyboard.ts';
import { useDecide } from './queries.ts';
import './DecisionPanel.css';

const commonReasons = [
  'Клиент не подтвердил операцию',
  'Признаки дроппера',
  'Круговой перевод средств',
  'Подозрение на мошенничество',
];

interface Props {
  transaction: Transaction;
  /** A and D work from the keyboard when the panel is the main thing on screen. */
  hotkeys?: boolean;
  onDecided?: (transaction: Transaction) => void;
  /** The card was dragged towards a verdict: ask to confirm it. A new object is a new request. */
  asked?: { verdict: 'approve' | 'decline' } | null;
}

/** Approve or decline an operation waiting for review. Declining needs a reason. */
export function DecisionPanel({ transaction, hotkeys = false, onDecided, asked }: Props) {
  const { can } = useAuth();
  const decide = useDecide();
  const [declining, setDeclining] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState('');
  const reasonRef = useRef<HTMLTextAreaElement>(null);

  const open = transaction.status === 'review' || transaction.status === 'pending';
  const allowed = open && can('decideTransaction');
  const busy = decide.isPending;

  // A new operation starts with a clean form.
  useEffect(() => { setDeclining(false); setConfirming(false); setReason(''); decide.reset(); }, [transaction.id]);
  useEffect(() => {
    if (!asked) return;
    setDeclining(asked.verdict === 'decline');
    setConfirming(asked.verdict === 'approve');
  }, [asked]);

  const approve = () => decide.mutate({ id: transaction.id, verdict: 'approve' }, { onSuccess: onDecided });
  const decline = (text: string) => decide.mutate({ id: transaction.id, verdict: 'decline', reason: text }, { onSuccess: onDecided });

  useEffect(() => {
    if (!hotkeys || !allowed) return;
    const onKey = (event: KeyboardEvent) => {
      // A held key must not run through the queue: a decision cannot be undone.
      if (isTyping(event) || busy || event.repeat) return;
      if (event.key === 'Escape') setConfirming(false);
      if (event.code === 'KeyA') { event.preventDefault(); approve(); }
      if (event.code === 'KeyD') { event.preventDefault(); setConfirming(false); setDeclining(true); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  useEffect(() => { if (declining) reasonRef.current?.focus(); }, [declining]);

  if (!allowed) return null;

  const trimmed = reason.trim();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (trimmed.length >= 3) decline(trimmed);
  };

  return (
    <section className="decision" aria-label="Решение по операции">
      {confirming && !declining ? (
        <div className="decision__buttons">
          <button type="button" className="button button--approve" autoFocus disabled={busy} onClick={approve}>
            {busy ? 'Сохраняем…' : 'Да, одобрить'}
          </button>
          <button type="button" className="button" disabled={busy} onClick={() => setConfirming(false)}>Отмена</button>
        </div>
      ) : !declining ? (
        <div className="decision__buttons">
          <button type="button" className="button button--approve" disabled={busy} onClick={approve}>
            {busy ? 'Сохраняем…' : 'Одобрить'}{hotkeys && <kbd>A</kbd>}
          </button>
          <button type="button" className="button button--decline" disabled={busy} onClick={() => setDeclining(true)}>
            Отклонить{hotkeys && <kbd>D</kbd>}
          </button>
        </div>
      ) : (
        <form className="decision__form" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Причина отказа</span>
            <textarea
              ref={reasonRef} className="textarea" maxLength={500} value={reason}
              onChange={(event) => setReason(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Escape') setDeclining(false); }}
            />
          </label>
          <div className="decision__chips" aria-label="Частые причины">
            {commonReasons.map((text) => (
              <button key={text} type="button" className="chip" onClick={() => setReason(text)}>{text}</button>
            ))}
          </div>
          <div className="decision__buttons">
            <button type="submit" className="button button--decline" disabled={busy || trimmed.length < 3}>
              {busy ? 'Сохраняем…' : 'Отклонить операцию'}
            </button>
            <button type="button" className="button" onClick={() => setDeclining(false)}>Отмена</button>
          </div>
        </form>
      )}
      {decide.isError && <ErrorNotice error={decide.error} />}
    </section>
  );
}
