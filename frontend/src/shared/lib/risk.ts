import type { EvaluationHit, Policy } from '../api/types.ts';

export type Zone = 'approve' | 'review' | 'decline';

/** Which side of the thresholds a score falls on, as scoring-service decides it. */
export function zoneFor(score: number, policy: Pick<Policy, 'review_at' | 'decline_at'>): Zone {
  if (score >= policy.decline_at) return 'decline';
  if (score >= policy.review_at) return 'review';
  return 'approve';
}

export interface Segment {
  hit: EvaluationHit;
  /** Start and width in percent of the scale. */
  start: number;
  width: number;
}

/**
 * Lays the fired rules end to end on the 0..max scale. Scores add up and are
 * capped at max, so a rule past the cap is drawn only up to the end (or not at all).
 * score can be lower than that sum, see stoppedBeforeDecline.
 */
export function segmentsFor(hits: EvaluationHit[], maxScore: number, score = maxScore): Segment[] {
  const max = maxScore > 0 ? maxScore : 100;
  const segments: Segment[] = [];
  let used = 0;
  for (const hit of [...hits].sort((a, b) => b.score - a.score)) {
    const take = Math.min(Math.max(hit.score, 0), Math.min(max, score) - used);
    if (take <= 0) break;
    segments.push({ hit, start: (used / max) * 100, width: (take / max) * 100 });
    used += take;
  }
  return segments;
}

/** The model may only send to review: scoring stops its points just below the decline threshold. */
export function stoppedBeforeDecline(score: number, hits: EvaluationHit[], policy: Pick<Policy, 'decline_at'>) {
  return score < policy.decline_at && hits.some((hit) => hit.kind === 'ml_model')
    && hits.reduce((sum, hit) => sum + hit.score, 0) >= policy.decline_at;
}
