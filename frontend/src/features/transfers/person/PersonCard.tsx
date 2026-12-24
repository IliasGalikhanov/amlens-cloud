import { useMemo } from 'react';
import { Link } from 'react-router';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis } from 'recharts';
import type { Account, Transaction } from '../../../shared/api/types.ts';
import { formatAccountNumber, formatShortDateTime, plural, shortId } from '../../../shared/lib/format.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { AccountStatusBadge, TransactionStatusBadge } from '../../../shared/ui/StatusBadge.tsx';
import { axisTick, chartColors } from '../../../shared/ui/charts/chartTheme.ts';
import { ChartLegend, ChartTooltipCard } from '../../../shared/ui/charts/ChartTooltip.tsx';
import { profileSummary } from '../../accounts/profile/profileStats.ts';
import { useAllTransactions } from '../../transactions/queries.ts';
import type { Selection } from '../spiral/tour.ts';
import type { TransferGraph } from '../transferGraph.ts';
import { loopPath, loopTitle } from '../loopNames.ts';
import { initials, personCounterparties, personFlows, personSummary, recentTransfers } from './personStats.ts';
import '../../../shared/ui/charts/charts.css';
import './person.css';

interface Props {
  id: string;
  graph: TransferGraph;
  transfers: Transaction[];
  accounts: Map<string, Account>;
  flowSteps: { steps: number; hourly: boolean };
  now: number;
  onSelect: (selection: Selection) => void;
}

const money = (value: number) => `${Math.round(value).toLocaleString('ru-RU')} ₸`;

/** Everything about one person in the period, laid out like a contact card. */
export function PersonCard({ id, graph, transfers, accounts, flowSteps, now, onSelect }: Props) {
  const c = chartColors();
  const account = accounts.get(id);
  const name = (other: string) => accounts.get(other)?.holder_name ?? shortId(other);
  const node = graph.nodes.find((n) => n.id === id);

  const summary = useMemo(() => personSummary(graph, id), [graph, id]);
  const partners = useMemo(() => personCounterparties(graph, id), [graph, id]);
  const flows = useMemo(() => personFlows(transfers, id, now, flowSteps.steps, flowSteps.hourly), [transfers, id, now, flowSteps]);
  const recent = useMemo(() => recentTransfers(transfers, id), [transfers, id]);

  // Risk of the account across all its operations, not only transfers.
  const all = useAllTransactions();
  const risk = useMemo(() => profileSummary((all.data?.items ?? []).filter((t) => t.account_id === id)), [all.data, id]);

  const group = node && node.rings.length > 0 ? graph.groups.find((g) => g.index === graph.rings[node.rings[0] - 1]?.group) : undefined;
  const widest = Math.max(1, ...partners.map((p) => Math.max(p.sent, p.received)));
  const currency = summary.currency || account?.currency || 'KZT';
  const netNegative = summary.net.startsWith('-');

  return (
    <section className="person" aria-label="Карточка человека">
      <header className="person__head">
        <span className={`person__avatar person__avatar--${node?.status ?? 'approved'}`} aria-hidden="true">{initials(account?.holder_name)}</span>
        <div className="person__who">
          <h2 className="person__name">{name(id)}</h2>
          {account && <p className="mono person__number">{formatAccountNumber(account.number)}</p>}
          <div className="person__badges">
            {account && <AccountStatusBadge status={account.status} />}
            {risk.averageScore !== null && <span className="badge badge--neutral">средний балл {risk.averageScore}</span>}
          </div>
        </div>
      </header>

      <dl className="person__numbers">
        <div><dt>Отправил</dt><dd>{formatMoney(summary.sent, currency)}</dd></div>
        <div><dt>Получил</dt><dd>{formatMoney(summary.received, currency)}</dd></div>
        <div>
          <dt>Разница</dt>
          <dd>{netNegative ? '' : '+'}{formatMoney(summary.net, currency)}</dd>
        </div>
        <div><dt>На проверку или в отказ</dt><dd>{Math.round(risk.flaggedShare * 100)} %</dd></div>
      </dl>

      <section className="person__section" aria-label="Движение денег по времени">
        <div className="person__section-head">
          <h3>Движение денег</h3>
          <ChartLegend items={[{ color: c.accent, label: 'Отправил' }, { color: c.axis, label: 'Получил' }]} />
        </div>
        <div className="person__flows">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={flows} margin={{ top: 4, right: 0, bottom: 0, left: 0 }} barGap={1} barCategoryGap="18%">
              <XAxis dataKey="label" tick={{ ...axisTick, fontSize: 10 }} axisLine={false} tickLine={false} interval="preserveStartEnd" minTickGap={18} />
              <Tooltip cursor={{ fill: 'rgb(0 0 0 / 0.04)', stroke: 'none' }} content={({ active, payload, label }) => {
                if (!active || !payload?.length) return null;
                const b = payload[0].payload as { sent: number; received: number };
                return <ChartTooltipCard title={label} rows={[{ color: c.accent, label: 'Отправил', value: money(b.sent) }, { color: c.axis, label: 'Получил', value: money(b.received) }]} />;
              }} />
              <Bar dataKey="sent" fill={c.accent} maxBarSize={10} animationDuration={500} />
              <Bar dataKey="received" fill={c.axis} maxBarSize={10} animationDuration={500} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {node && node.rings.length > 0 && (
        <section className="person__section person__section--rings">
          <h3>Участвует в {node.rings.length} {plural(node.rings.length, ['круге', 'кругах', 'кругах'])} переводов</h3>
          <ul className="person__rings">
            {node.rings.slice(0, 4).map((index) => {
              const ring = graph.rings.find((r) => r.index === index);
              if (!ring) return null;
              return (
                <li key={index}>
                  <button type="button" className="person__ring" onClick={() => onSelect({ type: 'ring', index })}>
                    <span className="person__ring-title">{loopTitle(ring)}</span>
                    <span className="person__ring-path">{loopPath(ring, (m) => accounts.get(m)?.holder_name.split(' ')[0] ?? shortId(m))}</span>
                    <span className="muted">{formatMoney(ring.total, ring.currency)}</span>
                  </button>
                </li>
              );
            })}
          </ul>
          {node.rings.length > 4 && <p className="person__hint">и ещё {node.rings.length - 4}: все есть в панели рядом с картинкой</p>}
          {group && (
            <button type="button" className="button button--quiet person__group" onClick={() => onSelect({ type: 'group', index: group.index })}>
              Вся группа вокруг {group.hub === id ? 'этого человека' : (accounts.get(group.hub)?.holder_name ?? shortId(group.hub))}
            </button>
          )}
        </section>
      )}

      <section className="person__section">
        <h3>С кем ({summary.counterparties})</h3>
        <ul className="partners">
          {partners.slice(0, 8).map((p) => (
            <li key={p.id}>
              <button
                type="button" className="partner"
                onClick={() => onSelect(p.outEdge ? { type: 'edge', id: p.outEdge } : { type: 'edge', id: p.inEdge! })}
                title={`Отправил ${money(p.sent)} (${p.sentCount}), получил ${money(p.received)} (${p.receivedCount})`}
              >
                <span className="partner__name">
                  <span className="partner__who">{name(p.id)}</span>
                  {p.status === 'declined' && <span className="partner__flag" aria-label="есть отклонённые переводы">!</span>}
                  {p.status === 'review' && <span className="partner__flag partner__flag--review" aria-label="есть переводы на проверке">!</span>}
                </span>
                <span className="partner__bars" aria-hidden="true">
                  <span className="partner__half partner__half--out"><span style={{ width: `${(p.sent / widest) * 100}%` }} /></span>
                  <span className="partner__half partner__half--in"><span style={{ width: `${(p.received / widest) * 100}%` }} /></span>
                </span>
                <span className="partner__count">{p.sentCount + p.receivedCount}×</span>
              </button>
            </li>
          ))}
        </ul>
        {partners.length > 8 && <p className="person__hint">и ещё {partners.length - 8}</p>}
        <p className="person__hint">Полоска влево — отправил, вправо — получил. Нажмите, чтобы увидеть переводы.</p>
      </section>

      <section className="person__section person__section--recent">
        <h3>Последние переводы</h3>
        <ul className="person__recent">
          {recent.map((t) => {
            const outgoing = t.account_id === id;
            return (
              <li key={t.id}>
                <Link to={`/transactions/${t.id}`} className="person__recent-row">
                  <span className={`person__dir person__dir--${outgoing ? 'out' : 'in'}`} aria-label={outgoing ? 'отправил' : 'получил'}>{outgoing ? '↑' : '↓'}</span>
                  <span className="person__recent-who">
                    {name(outgoing ? t.counterparty_account_id! : t.account_id)}
                    <span className="muted">{formatShortDateTime(t.created_at)}</span>
                  </span>
                  <span className="person__recent-sum">{formatMoney(t.amount.amount, t.amount.currency)}</span>
                  <TransactionStatusBadge status={t.status} />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <Link className="button person__open" to={`/accounts/${id}`}>Открыть счёт</Link>
    </section>
  );
}
