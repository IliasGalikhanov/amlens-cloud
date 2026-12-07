import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { AccountStatus } from '../../shared/api/types.ts';
import { formatAccountNumber } from '../../shared/lib/format.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { PageHeader } from '../../shared/ui/PageHeader.tsx';
import { AccountStatusBadge } from '../../shared/ui/StatusBadge.tsx';
import { PAGE_SIZE, readListState, toApiFilter, writeListState, type AccountListState } from './filters.ts';
import { useAccounts } from './queries.ts';
import './accounts.css';

const statusTabs: { value: AccountStatus | ''; label: string }[] = [
  { value: '', label: 'Все' },
  { value: 'active', label: 'Активные' },
  { value: 'blocked', label: 'Заблокированные' },
  { value: 'closed', label: 'Закрытые' },
];

export function AccountsPage() {
  const [params, setParams] = useSearchParams();
  const state = readListState(params);
  const query = useAccounts(toApiFilter(state));
  const navigate = useNavigate();

  const update = (patch: Partial<AccountListState>) =>
    setParams(writeListState({ ...state, page: 1, ...patch }), { replace: true });

  const items = query.data?.items ?? [];
  const from = (state.page - 1) * PAGE_SIZE;
  const hasNext = items.length === PAGE_SIZE;

  return (
    <>
      <PageHeader title="Счета" />

      <div className="toolbar">
        <div className="segmented" role="group" aria-label="Статус счёта">
          {statusTabs.map((tab) => (
            <button
              key={tab.value} type="button" className="segmented__item"
              aria-pressed={state.status === tab.value} onClick={() => update({ status: tab.value })}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <IinFilter value={state.iin} onChange={(iin) => update({ iin })} />
      </div>

      {query.isError && <ErrorNotice error={query.error} onRetry={() => void query.refetch()} />}
      {query.isPending && <Loading />}
      {query.isSuccess && items.length === 0 && (
        <EmptyState title={state.status || state.iin ? 'Нет счетов с такими условиями' : 'Счетов пока нет'}>
          {(state.status || state.iin) && (
            <button type="button" className="button button--quiet" onClick={() => update({ status: '', iin: '' })}>
              Сбросить фильтры
            </button>
          )}
        </EmptyState>
      )}

      {items.length > 0 && (
        <div className="table-wrap" aria-busy={query.isFetching}>
          <table className="table">
            <thead>
              <tr>
                <th>Владелец</th>
                <th>Номер счёта</th>
                <th>ИИН</th>
                <th className="num">Дневной лимит</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {items.map((account) => (
                <tr key={account.id} data-link onClick={() => navigate(`/accounts/${account.id}`)}>
                  <td>
                    <Link to={`/accounts/${account.id}`} onClick={(event) => event.stopPropagation()}>
                      {account.holder_name}
                    </Link>
                  </td>
                  <td className="mono">{formatAccountNumber(account.number)}</td>
                  <td className="mono">{account.holder_iin}</td>
                  <td className="num">{formatMoney(account.daily_limit.amount, account.daily_limit.currency)}</td>
                  <td><AccountStatusBadge status={account.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {(state.page > 1 || hasNext) && (
        <nav className="pager" aria-label="Страницы">
          <span className="muted">Счета {from + 1}–{from + items.length}</span>
          <button type="button" className="button" disabled={state.page === 1}
            onClick={() => setParams(writeListState({ ...state, page: state.page - 1 }))}>Назад</button>
          <button type="button" className="button" disabled={!hasNext}
            onClick={() => setParams(writeListState({ ...state, page: state.page + 1 }))}>Дальше</button>
        </nav>
      )}
    </>
  );
}

/** The backend matches the IIN exactly, so the filter applies once all 12 digits are in. */
function IinFilter({ value, onChange }: { value: string; onChange: (iin: string) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => { setDraft(value); }, [value]);

  const partial = draft.length > 0 && draft.length < 12;
  return (
    <label className="iin-filter">
      <span className="visually-hidden">ИИН владельца</span>
      <input
        className="input mono" inputMode="numeric" placeholder="ИИН владельца, 12 цифр"
        value={draft} aria-describedby="iin-hint"
        onChange={(event) => {
          const next = event.target.value.replace(/\D/g, '').slice(0, 12);
          setDraft(next);
          if (next.length === 0 || next.length === 12) onChange(next);
        }}
      />
      {partial && <span id="iin-hint" className="field__hint">Ещё {12 - draft.length} цифр</span>}
    </label>
  );
}
