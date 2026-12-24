import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, LabelList, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { transactionsApi } from '../../../shared/api/transactions.ts';
import type { Account } from '../../../shared/api/types.ts';
import { ErrorNotice, Loading } from '../../../shared/ui/Notice.tsx';
import { axisTick, chartColors } from '../../../shared/ui/charts/chartTheme.ts';
import { ChartTooltipCard } from '../../../shared/ui/charts/ChartTooltip.tsx';
import { useEvaluations } from '../../overview/queries.ts';
import { ruleHits, type RuleHits } from '../../overview/stats.ts';
import { usePolicy } from '../../scoring/queries.ts';
import { useAllTransactions } from '../../transactions/queries.ts';
import { useAccountDirectory } from '../../transfers/queries.ts';
import { CounterpartyChart } from './CounterpartyChart.tsx';
import { RiskTimeline } from './RiskTimeline.tsx';
import { counterparties, profileSummary, riskPoints } from './profileStats.ts';
import '../../../shared/ui/charts/charts.css';
import './profile.css';
import { Amount } from '../../../shared/ui/Amount.tsx';

/** How risky this account looks over time, which rules it trips and who it trades with. Loaded lazily with the charts. */
export default function AccountRiskProfile({ account }: { account: Account }) {
  const own = useQuery({
    queryKey: ['transactions', 'list', { account_id: account.id, limit: 200 }],
    queryFn: ({ signal }) => transactionsApi.list({ account_id: account.id, limit: 200 }, signal),
  });
  const all = useAllTransactions();
  const policy = usePolicy();
  const accounts = useAccountDirectory();

  const items = own.data?.items ?? [];
  const points = useMemo(() => riskPoints(items), [items]);
  const summary = useMemo(() => profileSummary(items), [items]);
  // Incoming transfers live on the other accounts, so they come from the shared list.
  const partners = useMemo(
    () => counterparties(account.id, [...items, ...(all.data?.items ?? []).filter((t) => t.counterparty_account_id === account.id)]),
    [account.id, items, all.data],
  );
  const explained = useMemo(() => items.filter((t) => (t.risk_score ?? 0) > 0).slice(0, 60), [items]);
  const evaluations = useEvaluations(explained);
  const rules = useMemo(() => ruleHits(evaluations.data ?? []), [evaluations.data]);

  if (own.isPending || policy.isPending) return <Loading label="Строим профиль риска…" />;
  if (own.isError) return <ErrorNotice error={own.error} onRetry={() => void own.refetch()} />;
  if (!policy.data || items.length === 0) return null;

  return (
    <section className="profile" aria-labelledby="profile-title">
      <h2 id="profile-title" className="visually-hidden">Профиль риска</h2>
      <dl className="profile__numbers">
        <div><dt>Операций</dt><dd>{summary.total}</dd></div>
        <div><dt>Средний балл</dt><dd>{summary.averageScore ?? '—'}</dd></div>
        <div className={summary.flaggedShare > 0 ? 'is-risk' : undefined}><dt>На проверку или в отказ</dt><dd>{Math.round(summary.flaggedShare * 100)} %</dd></div>
        <div><dt>Оборот без отказов</dt><dd><Amount amount={summary.turnover} currency={account.currency} /></dd></div>
      </dl>
      {points.length > 0 && <RiskTimeline points={points} policy={policy.data} />}
      <div className="profile__pair">
        <CounterpartyChart items={partners} accounts={accounts.data} currency={account.currency} />
        <AccountRules rules={rules} loading={evaluations.isPending && explained.length > 0} />
      </div>
    </section>
  );
}

function AccountRules({ rules, loading }: { rules: RuleHits[]; loading: boolean }) {
  const c = chartColors();
  return (
    <section className="panel chart-card" aria-labelledby="account-rules-title">
      <div className="chart-card__head">
        <div>
          <h2 id="account-rules-title" className="panel__title">Какие правила срабатывали</h2>
          <p className="panel__subtitle">по операциям этого счёта</p>
        </div>
      </div>
      {loading ? <Loading /> : rules.length === 0 ? <p className="muted chart-card__empty">Ни одно правило не сработало.</p> : (
        <div className="chart-card__plot" style={{ height: Math.max(120, rules.length * 40) }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={rules} layout="vertical" margin={{ top: 0, right: 36, bottom: 0, left: 0 }} barCategoryGap="30%">
              <XAxis type="number" hide allowDecimals={false} />
              <YAxis type="category" dataKey="name" width={160} tick={{ ...axisTick, fill: c.ink, fontSize: 13 }} axisLine={false} tickLine={false} />
              <Tooltip cursor={{ fill: 'rgb(0 0 0 / 0.04)', stroke: 'none' }} content={({ active, payload }) => {
                if (!active || !payload?.length) return null;
                const rule = payload[0].payload as RuleHits;
                return <ChartTooltipCard title={rule.name} rows={[{ color: c.accent, label: 'Срабатываний', value: rule.hits }, { label: 'Добавило баллов', value: rule.points }]} />;
              }} />
              <Bar dataKey="hits" fill={c.accent} maxBarSize={18} animationDuration={600}>
                <LabelList dataKey="hits" position="right" fill={c.ink} fontSize={13} fontWeight={600} />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </section>
  );
}
