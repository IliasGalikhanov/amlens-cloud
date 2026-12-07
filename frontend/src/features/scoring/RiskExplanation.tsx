import type { Transaction } from '../../shared/api/types.ts';
import { formatDateTime } from '../../shared/lib/format.ts';
import { reviewReasonLabel, ruleKindLabel } from '../../shared/lib/labels.ts';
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
        <p className="explanation__unscored">
          {transaction.review_reason === 'scoring_unavailable'
            ? reviewReasonLabel.scoring_unavailable
            : 'Скоринг не проверял эту операцию: решение принято до него.'}
        </p>
      </div>
    );
  }

  const { score, hits, evaluated_at } = evaluation.data;
  return (
    <div className="explanation">
      <div className="explanation__score">
        <span className="explanation__number">{score}</span>
        <span className="muted">из {policy.data.max_score}</span>
      </div>
      <RiskScale score={score} hits={hits} policy={policy.data} />
      {hits.length === 0 ? (
        <p className="muted">Ни одно правило не сработало.</p>
      ) : (
        <ol className="explanation__hits">
          {[...hits].sort((a, b) => b.score - a.score).map((hit) => (
            <li key={hit.rule_id} className="hit">
              <span className="hit__score">+{hit.score}</span>
              <div>
                <p className="hit__name">{hit.rule_name}<span className="hit__kind">{ruleKindLabel[hit.kind] ?? hit.kind}</span></p>
                {hit.detail && <p className="hit__detail">{ruleDetailText(hit.detail)}</p>}
              </div>
            </li>
          ))}
        </ol>
      )}
      <p className="explanation__meta">Оценено {formatDateTime(evaluated_at)}</p>
    </div>
  );
}
