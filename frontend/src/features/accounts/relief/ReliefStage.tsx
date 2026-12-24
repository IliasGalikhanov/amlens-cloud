import { useEffect, useRef, useState } from 'react';
import type { Policy } from '../../../shared/api/types.ts';
import { plural } from '../../../shared/lib/format.ts';
import { stepLabel, type Relief, type ReliefPick } from './relief.ts';
import { ReliefRenderer } from './reliefRenderer.ts';

/** The 3D relief with its camera buttons. All it shows can also be read in the panel and in the list below. */
export function ReliefStage({ relief, policy, pick, onPick }: {
  relief: Relief; policy: Policy | undefined; pick: ReliefPick; onPick: (pick: ReliefPick) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<ReliefRenderer | null>(null);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hover, setHover] = useState<{ pick: NonNullable<ReliefPick>; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current || failed) return;
    let renderer: ReliefRenderer;
    try {
      renderer = new ReliefRenderer(host.current, {
        onPick,
        onHover: (found, x, y) => setHover(found ? { pick: found, x, y } : null),
        onLost: () => setFailed(true),
      });
    } catch {
      setFailed(true);
      return;
    }
    view.current = renderer;
    return () => { view.current = null; renderer.dispose(); };
  }, [failed, onPick]);

  useEffect(() => { view.current?.update(relief, policy); }, [relief, policy, failed, onPick]);
  useEffect(() => { view.current?.show(pick, true); }, [pick, failed, onPick]);
  useEffect(() => { view.current?.play(playing); }, [playing, failed, onPick]);

  if (failed) {
    return (
      <div className="network__failed">
        <p>Браузер не смог показать 3D. Те же данные есть в списке ниже.</p>
        <button type="button" className="button" onClick={() => setFailed(false)}>Попробовать снова</button>
      </div>
    );
  }

  const row = hover && relief.rows.find((r) => r.id === hover.pick.id);
  const cell = row?.cells.find((c) => c.step === hover?.pick.step);
  return (
    <>
      <div ref={host} className="network__stage" role="group" aria-label={`3D-рельеф риска: клиентов ${relief.rows.length}`} />
      {hover && row && (
        <div className="network__tip" style={{ left: hover.x, top: hover.y }}>
          <strong>{row.name}</strong>
          {cell && (
            <span>
              {stepLabel(relief.steps[cell.step], relief.stepHours)}: {cell.operations.length} {plural(cell.operations.length, ['операция', 'операции', 'операций'])}
              {cell.score === null ? ', без балла' : `, балл до ${cell.score}`}
            </span>
          )}
        </div>
      )}
      <div className="network__camera" role="group" aria-label="Камера">
        <button type="button" onClick={() => setPlaying((on) => !on)}>{playing ? 'Пауза' : 'Запустить'}</button>
        <button type="button" aria-label="Повернуть влево" title="Повернуть влево" onClick={() => view.current?.turn(-Math.PI / 6)}>↺</button>
        <button type="button" aria-label="Повернуть вправо" title="Повернуть вправо" onClick={() => view.current?.turn(Math.PI / 6)}>↻</button>
        <button type="button" aria-label="Ближе" title="Ближе" onClick={() => view.current?.zoom(0.75)}>+</button>
        <button type="button" aria-label="Дальше" title="Дальше" onClick={() => view.current?.zoom(1.33)}>−</button>
      </div>
    </>
  );
}
