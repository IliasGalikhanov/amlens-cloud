import type { TerraformState } from '../../shared/api/monitoring.ts';
import { EmptyState } from '../../shared/ui/Notice.tsx';
import type { Health } from './monitoring.ts';
import { HealthBadge } from './parts.tsx';

const checked = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });

const drift: Record<TerraformState['drift'], { health: Health; label: string }> = {
  none: { health: 'good', label: 'Совпадает с кодом' },
  changes: { health: 'warning', label: 'Отличается от кода' },
  unknown: { health: 'unknown', label: 'Не сверялась с кодом' },
};

/**
 * What Terraform manages. It has no live metrics: this is the result of the last
 * check, so the time of that check is always shown next to it.
 */
export function TerraformSection({ terraform: t }: { terraform: TerraformState | null }) {
  const most = Math.max(1, ...(t?.modules.map((m) => m.count) ?? []));
  return (
    <section className="section" aria-labelledby="terraform-title">
      <h2 id="terraform-title">Инфраструктура Terraform</h2>
      <div className="panel">
        {!t ? (
          <EmptyState title="Сводка Terraform ещё не опубликована">
            Её создаёт скрипт <code>scripts/terraform-status.mjs</code> после <code>terraform apply</code>.
          </EmptyState>
        ) : (
          <div className="panel__body monitoring__terraform">
            <dl className="details details--stack">
              <div><dt>Облако и код</dt><dd><HealthBadge {...drift[t.drift]} /></dd></div>
              <div><dt>Проверено</dt><dd>{checked.format(new Date(t.checked_at))}</dd></div>
              <div><dt>Окружение</dt><dd>{t.environment}</dd></div>
              {t.revision && <div><dt>Версия кода</dt><dd><code>{t.revision}</code></dd></div>}
              {t.terraform_version && <div><dt>Terraform</dt><dd>{t.terraform_version}</dd></div>}
            </dl>
            <div>
              <p className="monitoring__terraform-total">Ресурсов под управлением: <strong>{t.total}</strong></p>
              <ul className="module-bars">
                {t.modules.map((module) => (
                  <li key={module.name}>
                    <span className="module-bars__name">{module.name === 'root' ? 'вне модулей' : module.name}</span>
                    <span className="module-bars__track"><span style={{ width: `${(module.count / most) * 100}%` }} /></span>
                    <span className="module-bars__count">{module.count}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
