import { lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { transactionsApi } from '../../shared/api/transactions.ts';
import { formatAccountNumber, formatDateTime } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { AccountStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { TransactionsTable } from '../transactions/TransactionsTable.tsx';
import { AccountActions } from './AccountActions.tsx';
import { useAccount } from './queries.ts';
import './accounts.css';

// The charts come with their own chunk, so the card itself opens fast.
const AccountRiskProfile = lazy(() => import('./profile/AccountRiskProfile.tsx'));

export function AccountPage() {
  const { accountId } = useParams();
  const account = useAccount(accountId);

  if (account.isPending) return <Loading />;
  if (account.isError) {
    return (
      <>
        <PageHeader title="Счёт" back={<Link to="/accounts">Все счета</Link>} />
        <ErrorNotice error={account.error} onRetry={() => void account.refetch()} />
      </>
    );
  }
  const data = account.data;

  return (
    <>
      <PageHeader
        back={<Link to="/accounts">Все счета</Link>}
        title={<span className="account__title">{data.holder_name}<AccountStatusBadge status={data.status} /></span>}
      />
      <div className="account">
        <div>
          <section className={`panel account-info account-info--${data.status}`} aria-labelledby="account-info-title">
            <div className="panel__head">
              <div>
                <h2 id="account-info-title" className="panel__title">Реквизиты</h2>
                <p className="panel__subtitle">{data.can_transact ? 'счёт может проводить операции' : 'операции по счёту сейчас не проходят'}</p>
              </div>
            </div>
            <div className="panel__body">
              <dl className="details">
                <div><dt>Номер счёта</dt><dd className="mono">{formatAccountNumber(data.number)}</dd></div>
                <div><dt>ИИН владельца</dt><dd className="mono">{data.holder_iin}</dd></div>
                <div><dt>Валюта</dt><dd>{data.currency}</dd></div>
                <div><dt>Дневной лимит</dt><dd>{formatMoney(data.daily_limit.amount, data.daily_limit.currency)}</dd></div>
                <div><dt>Открыт</dt><dd>{formatDateTime(data.created_at)}</dd></div>
                <div><dt>Последнее изменение</dt><dd>{formatDateTime(data.updated_at)}</dd></div>
                {data.status === 'blocked' && data.block_reason && (
                  <div className="details__wide"><dt>Причина блокировки</dt><dd>{data.block_reason}</dd></div>
                )}
              </dl>
            </div>
          </section>
          <Suspense fallback={<Loading label="Строим профиль риска…" />}>
            <AccountRiskProfile account={data} />
          </Suspense>
          <AccountTransactions accountId={data.id} />
        </div>
        <AccountActions account={data} />
      </div>
    </>
  );
}

function AccountTransactions({ accountId }: { accountId: string }) {
  const query = useQuery({
    queryKey: ['transactions', 'list', { account_id: accountId, limit: 50 }],
    queryFn: ({ signal }) => transactionsApi.list({ account_id: accountId, limit: 50 }, signal),
  });
  return (
    <section className="section">
      <h2>Последние операции</h2>
      {query.isPending && <Loading />}
      {query.isError && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
      {query.isSuccess && query.data.items.length === 0 && <EmptyState title="По счёту ещё не было операций" />}
      {query.isSuccess && query.data.items.length > 0 && <TransactionsTable items={query.data.items} />}
    </section>
  );
}
