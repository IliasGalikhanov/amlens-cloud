import { useEffect, useRef, useState } from 'react';
import { transactionStatusLabel } from '../../../shared/lib/labels.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { loopsCount } from '../loopNames.ts';
import type { TransferGraph } from '../transferGraph.ts';
import { SpiralRenderer, type Found } from './spiralRenderer.ts';
import type { Selection, Tower } from './tour.ts';

interface Props {
  towers: Tower[];
  graph: TransferGraph;
  selection: Selection;
  onSelect: (selection: Selection) => void;
  /** Must keep its identity between renders. */
  name: (id: string) => string;
  onStep: (step: number | null) => void;
  /** Grows by one every time the picked loop should be played again. */
  replay: number;
}

/** The 3D towers with the camera buttons. All they show can also be read in the panel and in the lists below. */
export function SpiralStage({ towers, graph, selection, onSelect, name, onStep, replay }: Props) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<SpiralRenderer | null>(null);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hover, setHover] = useState<{ found: NonNullable<Found>; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current || failed) return;
    let renderer: SpiralRenderer;
    try {
      renderer = new SpiralRenderer(host.current, {
        onPick: onSelect,
        onHover: (found, x, y) => setHover(found ? { found, x, y } : null),
        onStep,
        onLost: () => setFailed(true),
      });
    } catch {
      setFailed(true);
      return;
    }
    view.current = renderer;
    return () => { view.current = null; renderer.dispose(); };
  }, [failed, onSelect, onStep]);

  useEffect(() => { view.current?.update(towers, graph, selection, name); }, [towers, graph, selection, name, failed, onSelect, onStep]);
  useEffect(() => { view.current?.play(playing); }, [playing, failed, onSelect, onStep]);
  useEffect(() => { if (replay > 0) view.current?.tell(); }, [replay]);

  if (failed) {
    return (
      <div className="network__failed">
        <p>Браузер не смог показать 3D. Те же данные есть в панели и в списке ниже.</p>
        <button type="button" className="button" onClick={() => setFailed(false)}>Попробовать снова</button>
      </div>
    );
  }

  return (
    <>
      <div ref={host} className="network__stage" role="group" aria-label={`3D-спирали переводов: групп ${towers.length}`} />
      {hover && <Tip towers={towers} name={name} {...hover} />}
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

function Tip({ towers, name, found, x, y }: { towers: Tower[]; name: Props['name']; found: NonNullable<Found>; x: number; y: number }) {
  if ('step' in found) {
    const { from, to, amount, currency, status } = found.step;
    return (
      <div className="network__tip" style={{ left: x, top: y }}>
        <strong>{name(from)} → {name(to)}</strong>
        <span>{formatMoney(amount, currency)}, {transactionStatusLabel[status].toLowerCase()}</span>
      </div>
    );
  }
  const group = towers.find((t) => t.group.index === found.group)?.group;
  // The data can be reloaded while the pointer stays where it was.
  if (!group) return null;
  return (
    <div className="network__tip" style={{ left: x, top: y }}>
      <strong>Группа вокруг {name(group.hub)}</strong>
      <span>{loopsCount(group.loops.length)}, {formatMoney(group.total, group.currency)}</span>
    </div>
  );
}
