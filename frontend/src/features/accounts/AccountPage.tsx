import { lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { transactionsApi } from '../../shared/api/transactions.ts';
import { formatAccountNumber, formatDateTime } from '../../shared/lib/format.ts';
import { compactMoney, formatMoney } from '../../shared/lib/money.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { Avatar } from '../../shared/ui/ScoreRing.tsx';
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
  const limit = compactMoney(data.daily_limit.amount, data.daily_limit.currency);

  return (
    <>
      <PageHeader back={<Link to="/accounts">Все счета</Link>} title="Карточка счёта" />

      <div className="account-top">
        <section className={`panel account-hero account-info--${data.status}`} aria-labelledby="account-name">
          <div className="account-hero__who">
            <Avatar name={data.holder_name} size={56} tone={data.status === 'blocked' ? 'decline' : data.status === 'active' ? 'approve' : 'neutral'} />
            <div className="account-hero__name">
              <h2 id="account-name" className="account__title">{data.holder_name}<AccountStatusBadge status={data.status} /></h2>
              <p className="account-hero__ids">
                <span className="mono">{formatAccountNumber(data.number)}</span>
                <span className="account-hero__dot" aria-hidden="true">·</span>
                <span>ИИН <span className="mono">{data.holder_iin}</span></span>
              </p>
            </div>
          </div>

          <dl className="account-facts">
            <div>
              <dt>Дневной лимит</dt>
              <dd title={formatMoney(data.daily_limit.amount, data.daily_limit.currency)}>{limit.value} <span className="account-facts__unit">{limit.unit}</span></dd>
            </div>
            <div><dt>Валюта</dt><dd>{data.currency}</dd></div>
            <div><dt>Открыт</dt><dd>{formatDateTime(data.created_at)}</dd></div>
            <div><dt>Последнее изменение</dt><dd>{formatDateTime(data.updated_at)}</dd></div>
          </dl>

          {data.status === 'blocked' && data.block_reason && (
            <p className="account-hero__reason"><strong>Причина блокировки:</strong> {data.block_reason}</p>
          )}
        </section>

        <AccountActions account={data} />
      </div>

      <Suspense fallback={<Loading label="Строим профиль риска…" />}>
        <AccountRiskProfile account={data} />
      </Suspense>
      <AccountTransactions accountId={data.id} />
    </>
  );
}

function AccountTransactions({ accountId }: { accountId: string }) {
  const query = useQuery({
    queryKey: ['transactions', 'list', { account_id: accountId, limit: 50 }],
    queryFn: ({ signal }) => transactionsApi.list({ account_id: accountId, limit: 50 }, signal),
  });
  return (
    <section className="section" aria-labelledby="account-ops-title">
      <h2 id="account-ops-title">Последние операции</h2>
      {query.isPending && <Loading />}
      {query.isError && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
      {query.isSuccess && query.data.items.length === 0 && <EmptyState title="По счёту ещё не было операций" />}
      {query.isSuccess && query.data.items.length > 0 && <TransactionsTable items={query.data.items} />}
    </section>
  );
}
