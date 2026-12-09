import type { FunnelStep } from './stats.ts';

const tones = ['accent', 'review', 'review', 'decline'] as const;

/** From every operation down to the refused ones, as bars of their share. */
export function FunnelCard({ steps }: { steps: FunnelStep[] }) {
  return (
    <section className="panel chart-card" aria-labelledby="funnel-title">
      <div className="chart-card__head">
        <div>
          <h2 id="funnel-title" className="panel__title">Воронка проверки</h2>
          <p className="panel__subtitle">сколько операций доходит до каждого шага</p>
        </div>
      </div>
      <ol className="funnel">
        {steps.map((step, i) => (
          <li key={step.label} className="funnel__step">
            <div className="funnel__row">
              <span>{step.label}</span>
              <span className="funnel__numbers">
                <strong>{step.count.toLocaleString('ru-RU')}</strong>
                {i > 0 && <span className="muted">{Math.round(step.share * 100)} %</span>}
              </span>
            </div>
            <div className="funnel__track">
              <span className={`funnel__bar funnel__bar--${tones[i]}`} style={{ width: `${Math.max(step.count ? 2 : 0, step.share * 100)}%` }} />
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
