import type { ReactNode } from 'react';
import { Link } from 'react-router';
import type { Transaction, TransactionStatus } from '../../shared/api/types.ts';
import { formatAccountNumber, shortId } from '../../shared/lib/format.ts';
import { accountStatusLabel } from '../../shared/lib/labels.ts';
import { useAccount } from '../accounts/queries.ts';
import './MoneyPath.css';

const pathLabel: Record<TransactionStatus, string> = {
  approved: 'деньги дошли', declined: 'деньги не ушли', review: 'ждёт решения', pending: 'обрабатывается',
};

/** Who sends the money and where it goes. The line between them is whole, waiting or cut, as the operation is. */
export function MoneyPath({ transaction: t }: { transaction: Transaction }) {
  return (
    <section className={`path path--${t.status}`} aria-label="Путь денег">
      <AccountEnd role="Отправитель" id={t.account_id} />
      <div className="path__way">
        <span className="path__label">{pathLabel[t.status]}</span>
        <span className="path__line" aria-hidden="true" />
      </div>
      {t.kind === 'transfer' && t.counterparty_account_id
        ? <AccountEnd role="Получатель" id={t.counterparty_account_id} />
        : <End role={t.kind === 'purchase' ? 'Продавец' : 'Куда'}>{t.kind === 'withdrawal' ? 'Снятие наличных' : t.merchant_name ?? '—'}</End>}
    </section>
  );
}

function End({ role, children, note }: { role: string; children: ReactNode; note?: ReactNode }) {
  return (
    <div className="path__end">
      <span className="path__role">{role}</span>
      <span className="path__name">{children}</span>
      {note}
    </div>
  );
}

function AccountEnd({ role, id }: { role: string; id: string }) {
  const { data } = useAccount(id);
  return (
    <End
      role={role}
      note={data && (
        <span className="path__note">
          <span className="mono">{formatAccountNumber(data.number)}</span>
          {data.status !== 'active' && <span className={data.status === 'blocked' ? 'is-risk' : undefined}>{accountStatusLabel[data.status]}</span>}
        </span>
      )}
    >
      <Link to={`/accounts/${id}`}>{data ? data.holder_name : `Счёт ${shortId(id)}`}</Link>
    </End>
  );
}
