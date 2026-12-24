import type { Transaction } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { reviewReasonLabel, ruleReasonLabel } from '../../shared/lib/labels.ts';
import { zoneFor } from '../../shared/lib/risk.ts';
import { ErrorNotice, Loading } from '../../shared/ui/Notice.tsx';
import { RiskScale } from '../../shared/ui/RiskScale.tsx';
import { useEvaluation, usePolicy } from './queries.ts';
import { ruleDetailText } from './ruleDetail.ts';
import './RiskExplanation.css';

/** Why scoring gave this score: the scale and every rule that fired, with its own explanation. */
export function RiskExplanation({ transaction }: { transaction: Transaction }) {
  const evaluation = useEvaluation(transaction.id);
  const policy = usePolicy();

  if (evaluation.isPending || policy.isPending) return <Loading label="Загружаем объяснение скоринга…" />;
  if (evaluation.isError) return <ErrorNotice error={evaluation.error} onRetry={() => void evaluation.refetch()} />;
  if (policy.isError) return <ErrorNotice error={policy.error} onRetry={() => void policy.refetch()} />;

  if (evaluation.data === null) {
    return (
      <div className="explanation">
        {transaction.review_reason === 'scoring_unavailable'
          ? <p className="explanation__alert">{reviewReasonLabel.scoring_unavailable}</p>
          : <p className="muted">Скоринг не проверял эту операцию: решение принято до него.</p>}
      </div>
    );
  }

  const { score, hits, evaluated_at } = evaluation.data;
  return (
    <div className="explanation">
      <p className={`explanation__score explanation__score--${zoneFor(score, policy.data)}`}>
        <strong>{score}</strong> <span>балл риска из {policy.data.max_score}</span>
      </p>
      <RiskScale score={score} hits={hits} policy={policy.data} />
      {hits.length === 0 ? (
        <p className="muted">Ни одно правило не сработало.</p>
      ) : (
        <ol className="explanation__hits">
          {[...hits].sort((a, b) => b.score - a.score).map((hit) => (
            <li key={hit.rule_id} className="hit">
              <div>
                <p className="hit__name">{ruleReasonLabel[hit.kind] ?? hit.rule_name}</p>
                {hit.detail && <p className="hit__detail">{ruleDetailText(hit.detail)}</p>}
                <p className="hit__rule">Правило «{hit.rule_name}»</p>
              </div>
              <span className="hit__score">+{hit.score}</span>
            </li>
          ))}
        </ol>
      )}
      <p className="explanation__meta">Оценено {formatDateTime(evaluated_at)}</p>
    </div>
  );
}
