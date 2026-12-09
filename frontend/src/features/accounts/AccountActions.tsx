import { useState, type FormEvent } from 'react';
import type { Account } from '../../shared/api/types.ts';
import { currencySymbol, parseAmount } from '../../shared/lib/money.ts';
import { ErrorNotice } from '../../shared/ui/Notice.tsx';
import { useAuth } from '../auth/AuthProvider.tsx';
import { useBlockAccount, useCloseAccount, useSetDailyLimit, useUnblockAccount } from './queries.ts';

/**
 * What can be done with the account, for this role and in this status.
 * Analysts may only block; unblocking, the limit and closing are for admins.
 */
export function AccountActions({ account }: { account: Account }) {
  const { can } = useAuth();
  const blocks = [
    account.status === 'active' && can('blockAccount') && <BlockAction key="block" account={account} />,
    account.status === 'blocked' && can('unblockAccount') && <UnblockAction key="unblock" account={account} />,
    account.status !== 'closed' && can('changeDailyLimit') && <LimitAction key="limit" account={account} />,
    account.status !== 'closed' && can('closeAccount') && <CloseAction key="close" account={account} />,
  ].filter(Boolean);

  return (
    <aside className="panel account-actions" aria-labelledby="account-actions-title">
      <div className="panel__head"><h2 id="account-actions-title" className="panel__title">Действия</h2></div>
      <div className="panel__body actions">
        {blocks.length > 0 ? blocks : <NoActions account={account} />}
      </div>
    </aside>
  );
}

function NoActions({ account }: { account: Account }) {
  const text = account.status === 'closed'
    ? 'Счёт закрыт. Изменить его больше нельзя.'
    : 'Разблокировать счёт может администратор.';
  return <p className="action__text">{text}</p>;
}

function BlockAction({ account }: { account: Account }) {
  const block = useBlockAccount();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const tooShort = reason.trim().length < 3;

  function submit(event: FormEvent) {
    event.preventDefault();
    if (tooShort) return;
    block.mutate({ id: account.id, reason: reason.trim() }, { onSuccess: () => { setOpen(false); setReason(''); } });
  }

  return (
    <div className="action">
      <div>
        <p className="action__title">Блокировка</p>
        <p className="action__text">Новые операции по счёту будут отклоняться, пока его не разблокируют.</p>
      </div>
      {!open ? (
        <div className="action__row">
          <button type="button" className="button button--decline" onClick={() => setOpen(true)}>Заблокировать счёт</button>
        </div>
      ) : (
        <form className="action" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Причина</span>
            <textarea
              className="textarea" maxLength={500} autoFocus value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Например: подозрение на дроппера, обращение банка-получателя"
            />
            <span className="field__hint">Её увидят другие аналитики. От 3 до 500 символов.</span>
          </label>
          {block.isError && <ErrorNotice error={block.error} />}
          <div className="action__row">
            <button type="submit" className="button button--decline" disabled={tooShort || block.isPending}>
              {block.isPending ? 'Блокируем…' : 'Заблокировать'}
            </button>
            <button type="button" className="button" onClick={() => { setOpen(false); block.reset(); }}>Отмена</button>
          </div>
        </form>
      )}
    </div>
  );
}

function UnblockAction({ account }: { account: Account }) {
  const unblock = useUnblockAccount();
  return (
    <div className="action">
      <div>
        <p className="action__title">Счёт заблокирован</p>
        <p className="action__text">После разблокировки клиент снова сможет проводить операции.</p>
      </div>
      {unblock.isError && <ErrorNotice error={unblock.error} />}
      <div className="action__row">
        <button type="button" className="button button--primary" disabled={unblock.isPending} onClick={() => unblock.mutate(account.id)}>
          {unblock.isPending ? 'Разблокируем…' : 'Разблокировать счёт'}
        </button>
      </div>
    </div>
  );
}

function LimitAction({ account }: { account: Account }) {
  const setLimit = useSetDailyLimit();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(account.daily_limit.amount);
  const amount = parseAmount(draft);

  function submit(event: FormEvent) {
    event.preventDefault();
    if (!amount) return;
    setLimit.mutate({ id: account.id, amount }, { onSuccess: () => setOpen(false) });
  }

  return (
    <div className="action">
      <div>
        <p className="action__title">Дневной лимит</p>
        <p className="action__text">Сумма операций за банковский день, выше которой операции отклоняются.</p>
      </div>
      {!open ? (
        <div className="action__row">
          <button type="button" className="button" onClick={() => { setDraft(account.daily_limit.amount); setOpen(true); }}>
            Изменить лимит
          </button>
        </div>
      ) : (
        <form className="action" onSubmit={submit}>
          <label className="field">
            <span className="field__label">Новый лимит, {currencySymbol(account.currency)}</span>
            <input
              className="input" inputMode="decimal" autoFocus value={draft}
              aria-invalid={draft !== '' && !amount} onChange={(event) => setDraft(event.target.value)}
            />
            {draft !== '' && !amount && <span className="field__error">Введите сумму, например 250000 или 250000,50</span>}
          </label>
          {setLimit.isError && <ErrorNotice error={setLimit.error} />}
          <div className="action__row">
            <button type="submit" className="button button--primary" disabled={!amount || setLimit.isPending}>
              {setLimit.isPending ? 'Сохраняем…' : 'Сохранить лимит'}
            </button>
            <button type="button" className="button" onClick={() => { setOpen(false); setLimit.reset(); }}>Отмена</button>
          </div>
        </form>
      )}
    </div>
  );
}

function CloseAction({ account }: { account: Account }) {
  const close = useCloseAccount();
  const [confirming, setConfirming] = useState(false);
  return (
    <div className="action">
      <div>
        <p className="action__title">Закрытие счёта</p>
        <p className="action__text">Закрытый счёт нельзя открыть снова.</p>
      </div>
      {close.isError && <ErrorNotice error={close.error} />}
      <div className="action__row">
        {!confirming ? (
          <button type="button" className="button" onClick={() => setConfirming(true)}>Закрыть счёт</button>
        ) : (
          <>
            <button type="button" className="button button--decline" disabled={close.isPending} onClick={() => close.mutate(account.id)}>
              {close.isPending ? 'Закрываем…' : 'Закрыть навсегда'}
            </button>
            <button type="button" className="button" onClick={() => setConfirming(false)}>Отмена</button>
          </>
        )}
      </div>
    </div>
  );
}
