import type { EvaluationHit, Policy } from '../api/types.ts';
import { segmentsFor, stoppedBeforeDecline, zoneFor } from '../lib/risk.ts';
import './RiskScale.css';

/**
 * The score as a ruler: the fired rules laid end to end, with the review and
 * decline thresholds marked. Shows at a glance what the score is made of.
 */
export function RiskScale({ score, hits, policy }: { score: number; hits: EvaluationHit[]; policy: Policy }) {
  const zone = zoneFor(score, policy);
  const segments = segmentsFor(hits, policy.max_score, score);
  const at = (value: number) => `${(value / policy.max_score) * 100}%`;

  return (
    <figure className={`risk-scale risk-scale--${zone}`} aria-label={`Балл риска ${score} из ${policy.max_score}`}>
      <div className="risk-scale__track">
        {segments.map((segment) => (
          <span
            key={segment.hit.rule_id}
            className="risk-scale__segment"
            style={{ left: `${segment.start}%`, width: `${segment.width}%` }}
            title={`${segment.hit.rule_name}: +${segment.hit.score}`}
          />
        ))}
        <span className="risk-scale__threshold" style={{ left: at(policy.review_at) }} />
        <span className="risk-scale__threshold" style={{ left: at(policy.decline_at) }} />
      </div>
      <div className="risk-scale__labels" aria-hidden="true">
        <span style={{ left: 0 }}>0</span>
        <span style={{ left: at(policy.review_at) }}>проверка {policy.review_at}</span>
        <span style={{ left: at(policy.decline_at) }}>отказ {policy.decline_at}</span>
      </div>
      {stoppedBeforeDecline(score, hits, policy) && (
        <figcaption className="muted">Модель не отклоняет операции сама, поэтому балл остановлен перед порогом отказа.</figcaption>
      )}
    </figure>
  );
}

/** A small bar for lists: how far the score got towards the maximum. */
export function RiskMeter({ score, policy }: { score: number | undefined; policy: Policy | undefined }) {
  if (score === undefined) return <span className="risk-meter risk-meter--none">нет балла</span>;
  const max = policy?.max_score ?? 100;
  const zone = policy ? zoneFor(score, policy) : 'review';
  return (
    <span className={`risk-meter risk-meter--${zone}`} aria-label={`Балл ${score}`}>
      <span className="risk-meter__bar"><span style={{ width: `${Math.min(score / max, 1) * 100}%` }} /></span>
      <span className="risk-meter__value">{score}</span>
    </span>
  );
}
