import { lazy, Suspense } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router';
import { transactionsApi } from '../../shared/api/transactions.ts';
import { formatAccountNumber, formatDateTime } from '../../shared/lib/format.ts';
import { accountStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { useSwissTheme } from '../../shared/lib/useSwissTheme.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { TransactionsTable } from '../transactions/TransactionsTable.tsx';
import { AccountActions } from './AccountActions.tsx';
import { useAccount } from './queries.ts';
import './accounts.css';

// The charts come with their own chunk, so the card itself opens fast.
const AccountRiskProfile = lazy(() => import('./profile/AccountRiskProfile.tsx'));

export function AccountPage() {
  useSwissTheme();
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
      <header className="holder-head">
        <Link className="holder-head__back" to="/accounts">Все счета</Link>
        <div className="holder-head__name">
          <h1>{data.holder_name}</h1>
          <span className={`holder-head__status${data.status === 'blocked' ? ' holder-head__reason' : ''}`}>{accountStatusLabel[data.status]}</span>
        </div>
        <p className="holder-head__ids">
          <span>Счёт <span className="mono">{formatAccountNumber(data.number)}</span></span>
          <span>ИИН <span className="mono">{data.holder_iin}</span></span>
        </p>
        {data.status === 'blocked' && data.block_reason && (
          <p className="holder-head__reason">Причина блокировки: {data.block_reason}</p>
        )}
      </header>

      <div className="holder">
        <div className="holder__main">
          <Suspense fallback={<Loading label="Строим профиль риска…" />}>
            <AccountRiskProfile account={data} />
          </Suspense>
        </div>
        <aside>
          <dl className="holder__facts">
            <div><dt>Дневной лимит</dt><dd>{formatMoney(data.daily_limit.amount, data.daily_limit.currency)}</dd></div>
            <div><dt>Валюта</dt><dd>{data.currency}</dd></div>
            <div><dt>Открыт</dt><dd>{formatDateTime(data.created_at)}</dd></div>
            <div><dt>Изменён</dt><dd>{formatDateTime(data.updated_at)}</dd></div>
          </dl>
          <AccountActions account={data} />
        </aside>
      </div>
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
    <section className="holder__ops" aria-labelledby="account-ops-title">
      <h2 id="account-ops-title">Последние операции</h2>
      {query.isPending && <Loading />}
      {query.isError && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
      {query.isSuccess && query.data.items.length === 0 && <EmptyState title="По счёту ещё не было операций" />}
      {query.isSuccess && query.data.items.length > 0 && <TransactionsTable items={query.data.items} />}
    </section>
  );
}
