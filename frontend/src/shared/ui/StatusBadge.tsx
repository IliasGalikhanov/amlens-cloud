import type { AccountStatus, TransactionStatus } from '../api/types.ts';
import { accountStatusLabel, transactionStatusLabel } from '../lib/labels.ts';
import './ui.css';

type Tone = 'approve' | 'review' | 'decline' | 'neutral';

const transactionTone: Record<TransactionStatus, Tone> = {
  pending: 'neutral', review: 'review', approved: 'approve', declined: 'decline',
};
const accountTone: Record<AccountStatus, Tone> = { active: 'approve', blocked: 'decline', closed: 'neutral' };

function Badge({ tone, children }: { tone: Tone; children: string }) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}

export function TransactionStatusBadge({ status }: { status: TransactionStatus }) {
  return <Badge tone={transactionTone[status]}>{transactionStatusLabel[status]}</Badge>;
}

export function AccountStatusBadge({ status }: { status: AccountStatus }) {
  return <Badge tone={accountTone[status]}>{accountStatusLabel[status]}</Badge>;
}
