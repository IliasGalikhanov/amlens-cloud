import { Link } from 'react-router';
import type { Transaction } from '../../shared/api/types.ts';
import { formatAccountNumber, shortId } from '../../shared/lib/format.ts';
import { AccountStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { useAccount } from '../accounts/queries.ts';
import './Parties.css';

/** Who sends the money and where it goes, with the accounts' current status. */
export function Parties({ transaction }: { transaction: Transaction }) {
  return (
    <dl className="parties">
      <AccountParty label="Отправитель" accountId={transaction.account_id} />
      {transaction.kind === 'transfer' && transaction.counterparty_account_id && (
        <AccountParty label="Получатель" accountId={transaction.counterparty_account_id} />
      )}
      {transaction.kind === 'purchase' && (
        <div className="party"><dt>Продавец</dt><dd className="party__name">{transaction.merchant_name ?? '—'}</dd></div>
      )}
      {transaction.kind === 'withdrawal' && (
        <div className="party"><dt>Куда</dt><dd className="party__name">Снятие наличных</dd></div>
      )}
    </dl>
  );
}

function AccountParty({ label, accountId }: { label: string; accountId: string }) {
  const account = useAccount(accountId);
  return (
    <div className="party">
      <dt>{label}</dt>
      <dd>
        {account.data ? (
          <>
            <span className="party__line">
              <Link className="party__name" to={`/accounts/${accountId}`}>{account.data.holder_name}</Link>
              {account.data.status !== 'active' && <AccountStatusBadge status={account.data.status} />}
            </span>
            <span className="party__number mono">{formatAccountNumber(account.data.number)}</span>
          </>
        ) : (
          <Link className="party__name mono" to={`/accounts/${accountId}`}>{shortId(accountId)}</Link>
        )}
      </dd>
    </div>
  );
}
