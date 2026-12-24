import { lazy, useState } from 'react';
import type { Monitoring } from '../../shared/api/monitoring.ts';
import { hasWebGL, savedView, saveView } from '../../shared/lib/webgl.ts';
import { LazyView } from '../../shared/ui/LazyView.tsx';

// three.js is large: it is loaded when the picture is opened for the first time.
const Cluster3D = lazy(async () => ({ default: (await import('./Cluster3D.tsx')).Cluster3D }));

const KEY = 'monitoring-view';

export function ClusterCard({ data }: { data: Monitoring }) {
  const possible = hasWebGL();
  const [open, setOpen] = useState(() => possible && savedView(KEY));
  const toggle = () => { saveView(KEY, !open); setOpen(!open); };

  return (
    <section className="panel chart-card monitoring__cluster" aria-labelledby="cluster-title">
      <div className="chart-card__head">
        <div>
          <h2 id="cluster-title" className="panel__title">Живая схема</h2>
          <p className="panel__subtitle">
            {possible ? 'путь запросов, узлы и поды в 3D' : 'этот браузер не поддерживает 3D, все данные есть в таблицах ниже'}
          </p>
        </div>
        {possible && <button type="button" className="button" aria-expanded={open} onClick={toggle}>{open ? 'Скрыть 3D' : 'Показать в 3D'}</button>}
      </div>
      {open && (
        <LazyView label="Загружаем 3D…" failed="Не удалось загрузить 3D. Обновите страницу, чтобы попробовать снова.">
          <Cluster3D data={data} />
        </LazyView>
      )}
    </section>
  );
}
