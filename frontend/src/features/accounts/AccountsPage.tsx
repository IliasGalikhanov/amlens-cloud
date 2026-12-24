import { lazy, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import type { Account, AccountStatus } from '../../shared/api/types.ts';
import { formatAccountNumber } from '../../shared/lib/format.ts';
import { accountStatusLabel } from '../../shared/lib/labels.ts';
import { formatMoney } from '../../shared/lib/money.ts';
import { useSwissTheme } from '../../shared/lib/useSwissTheme.ts';
import { hasWebGL } from '../../shared/lib/webgl.ts';
import { LazyView } from '../../shared/ui/LazyView.tsx';
import { EmptyState, ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { usePolicy } from '../scoring/queries.ts';
import { useAllTransactions } from '../transactions/queries.ts';
import { ACCOUNT_CAP, useAccountDirectory } from '../transfers/queries.ts';
import { matching, PAGE_SIZE, readListState, writeListState, type AccountListState } from './filters.ts';
import { ReliefPanel } from './relief/ReliefPanel.tsx';
import { buildRelief, byRisk, clientRisks, MAX_ROWS, NO_RISK, stepName, type ClientRisk, type ReliefPick } from './relief/relief.ts';
import '../overview/network/network.css';
import './accounts.css';

// three.js is large: the figures and the list are on screen before it arrives.
const ReliefStage = lazy(async () => ({ default: (await import('./relief/ReliefStage.tsx')).ReliefStage }));

const statuses: { value: AccountStatus | ''; label: string }[] = [
  { value: '', label: 'Все' },
  { value: 'active', label: 'Активные' },
  { value: 'blocked', label: 'Заблокированные' },
  { value: 'closed', label: 'Закрытые' },
];

/** Every client's risk over time as a 3D relief, with the list of accounts under it. */
export function AccountsPage() {
  useSwissTheme();
  const accounts = useAccountDirectory({ fresh: true });
  const all = useAllTransactions();
  const policy = usePolicy();
  const [pick, setPick] = useState<ReliefPick>(null);

  const view = useMemo(() => {
    if (!accounts.data) return null;
    const items = all.data?.items ?? [];
    const risks = clientRisks(items, accounts.data);
    const ordered = byRisk([...accounts.data.values()], risks);
    return { risks, ordered, relief: buildRelief(items, ordered) };
  }, [accounts.data, all.data]);

  const count = (status?: AccountStatus) => view?.ordered.filter((a) => !status || a.status === status).length ?? 0;
  const flagged = view ? [...view.risks.values()].filter((r) => r.declined + r.review > 0).length : 0;
  const relief = view && all.data ? view.relief : null;

  return (
    <>
      <section className="network relief" aria-label="Рельеф риска">
        {!relief && !accounts.error && !all.error && <div className="network__loading"><Loading label="Строим рельеф…" /></div>}
        {relief && relief.rows.length === 0 && <div className="network__empty"><p>Операций ещё не было, строить рельеф не из чего.</p></div>}
        {relief && relief.rows.length > 0 && (hasWebGL() ? (
          <LazyView label="Загружаем 3D…" failed="Не удалось загрузить 3D. Обновите страницу.">
            <ReliefStage relief={relief} policy={policy.data} pick={pick} onPick={setPick} />
          </LazyView>
        ) : <div className="network__failed"><p>Этот браузер не показывает 3D. Те же данные есть в списке ниже.</p></div>)}

        <div className="network__over">
          <div className="network__figures">
            <h1 className="network__main">Счета</h1>
            {view && (
              <dl className="network__numbers">
                <div><dt>Всего</dt><dd>{count().toLocaleString('ru-RU')}</dd></div>
                <div className="is-declined"><dt>Заблокировано</dt><dd>{count('blocked').toLocaleString('ru-RU')}</dd></div>
                {all.data && <div className="is-declined"><dt>С подозрениями</dt><dd>{flagged.toLocaleString('ru-RU')}</dd></div>}
              </dl>
            )}
          </div>
          {view && relief && <ReliefPanel pick={pick} onPick={setPick} relief={relief} ordered={view.ordered} risks={view.risks} />}
          {relief && relief.rows.length > 0 && (
            <div className="network__foot">
              <p className="network__legend">
                <span>Ряд — клиент{view!.risks.size > MAX_ROWS ? `, показаны ${MAX_ROWS} самых рискованных` : ''}</span>
                <span>Столбик — {stepName(relief.stepHours)}, высота — самый высокий балл риска; низкий — балл 0 или без оценки</span>
                <span className="relief__key"><i className="is-declined" />есть отказ</span>
                <span className="relief__key"><i className="is-review" />есть операция на проверке</span>
                <span className="relief__key"><i />всё одобрено</span>
              </p>
            </div>
          )}
        </div>
      </section>

      {accounts.isError && <ErrorNotice error={accounts.error} onRetry={() => void accounts.refetch()} />}
      {all.isError && <ErrorNotice error={all.error} onRetry={() => void all.refetch()} />}
      {accounts.isPending && <Loading />}
      {view && <AccountList accounts={view.ordered} risks={all.data ? view.risks : null} />}
    </>
  );
}

function AccountList({ accounts, risks }: { accounts: Account[]; risks: Map<string, ClientRisk> | null }) {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const state = readListState(params);
  const update = (patch: Partial<AccountListState>) => setParams(writeListState({ ...state, page: 1, ...patch }), { replace: true, preventScrollReset: true });

  const found = matching(accounts, state);
  const pages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const page = Math.min(state.page, pages);
  const items = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  return (
    <section className="roll" aria-labelledby="roll-title">
      <div className="roll__head">
        <h2 id="roll-title">Все счета</h2>
        <div className="roll__kinds" role="group" aria-label="Статус счёта">
          {statuses.map(({ value, label }) => (
            <button key={value} type="button" aria-pressed={state.status === value} onClick={() => update({ status: value })}>
              {label} {accounts.filter((a) => !value || a.status === value).length}
            </button>
          ))}
        </div>
        <input
          className="roll__search" type="search" placeholder="Имя, номер счёта или ИИН" aria-label="Найти счёт"
          value={state.search} onChange={(event) => update({ search: event.target.value })}
        />
      </div>
      {accounts.length >= ACCOUNT_CAP && <p className="muted">Загружены первые {ACCOUNT_CAP.toLocaleString('ru-RU')} счетов, поиск идёт по ним.</p>}

      {items.length === 0 ? (
        <EmptyState title={accounts.length ? 'Нет счетов с такими условиями' : 'Счетов пока нет'}>
          {accounts.length > 0 && <button type="button" className="button" onClick={() => update({ status: '', search: '' })}>Сбросить фильтры</button>}
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Владелец</th>
                <th>Номер счёта</th>
                <th>ИИН</th>
                <th className="num">Операций</th>
                <th className="num">Отклонено</th>
                <th className="num">На проверке</th>
                <th className="num">Оборот без отказов</th>
                <th>Статус</th>
              </tr>
            </thead>
            <tbody>
              {items.map((account) => {
                const risk = risks && (risks.get(account.id) ?? NO_RISK);
                return (
                  <tr key={account.id} data-link onClick={() => navigate(`/accounts/${account.id}`)}>
                    <td><Link to={`/accounts/${account.id}`} onClick={(event) => event.stopPropagation()}>{account.holder_name}</Link></td>
                    <td className="mono">{formatAccountNumber(account.number)}</td>
                    <td className="mono">{account.holder_iin}</td>
                    <td className="num">{risk?.total ?? '—'}</td>
                    <td className={`num ${risk?.declined ? 'is-risk' : 'muted'}`}>{risk?.declined ?? '—'}</td>
                    <td className={`num ${risk?.review ? 'is-risk' : 'muted'}`}>{risk?.review ?? '—'}</td>
                    <td className="num">{risk ? formatMoney(risk.turnover, account.currency) : '—'}</td>
                    <td className={account.status === 'blocked' ? 'is-risk' : account.status === 'closed' ? 'muted' : undefined}>{accountStatusLabel[account.status]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {pages > 1 && (
        <nav className="pager" aria-label="Страницы">
          <span className="muted">Счета {(page - 1) * PAGE_SIZE + 1}–{(page - 1) * PAGE_SIZE + items.length} из {found.length}</span>
          <button type="button" className="button" disabled={page === 1} onClick={() => update({ page: page - 1 })}>Назад</button>
          <button type="button" className="button" disabled={page === pages} onClick={() => update({ page: page + 1 })}>Дальше</button>
        </nav>
      )}
    </section>
  );
}
