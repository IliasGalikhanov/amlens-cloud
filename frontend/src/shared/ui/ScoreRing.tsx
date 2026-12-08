import type { Policy } from '../api/types.ts';
import { zoneFor } from '../lib/risk.ts';
import './ScoreRing.css';

/**
 * The risk score as a ring that fills towards the maximum, coloured by the
 * policy zone, with the number in the middle, like an Activity ring.
 */
export function ScoreRing({ score, policy, size = 44 }: { score: number | undefined; policy: Policy | undefined; size?: number }) {
  const stroke = size >= 80 ? 8 : 4;
  const radius = (size - stroke) / 2;
  const length = 2 * Math.PI * radius;
  const max = policy?.max_score ?? 100;
  const filled = score === undefined ? 0 : Math.min(score / max, 1);
  const zone = score === undefined ? 'none' : policy ? zoneFor(score, policy) : 'review';
  return (
    <span className={`score-ring score-ring--${zone}`} style={{ width: size, height: size }} aria-label={score === undefined ? 'нет балла' : `балл ${score} из ${max}`}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle className="score-ring__track" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke} />
        <circle
          className="score-ring__fill" cx={size / 2} cy={size / 2} r={radius} strokeWidth={stroke}
          strokeDasharray={length} strokeDashoffset={length * (1 - filled)}
          style={{ ['--len' as string]: length }}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
        />
      </svg>
      <span className="score-ring__value" style={{ fontSize: size >= 80 ? 26 : size * 0.3 }}>{score ?? '—'}</span>
    </span>
  );
}

/** Initials on a soft disc, with a coloured ring for the worst status around the person. */
export function Avatar({ name, size = 36, tone = 'neutral' }: { name: string | undefined; size?: number; tone?: 'neutral' | 'approve' | 'review' | 'decline' }) {
  const initials = (name ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]!.toUpperCase()).join('');
  return (
    <span className={`avatar avatar--${tone}`} style={{ width: size, height: size, fontSize: size * 0.38 }} aria-hidden="true">
      {initials || '?'}
    </span>
  );
}

/** The score as a rounded tile tinted by its zone, the way fintech apps mark a category. */
export function ScoreChip({ score, policy }: { score: number | undefined; policy: Policy | undefined }) {
  const zone = score === undefined ? 'none' : policy ? zoneFor(score, policy) : 'review';
  return (
    <span className={`score-chip score-chip--${zone}`} aria-label={score === undefined ? 'нет балла' : `балл ${score}`}>
      {score ?? '—'}
    </span>
  );
}
