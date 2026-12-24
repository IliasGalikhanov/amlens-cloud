import { useEffect, useMemo, useRef, useState } from 'react';
import type { Transaction } from '../../../shared/api/types.ts';
import { transactionKindLabel, transactionStatusLabel } from '../../../shared/lib/labels.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { plural } from '../../../shared/lib/format.ts';
import type { TransferGraph } from '../../transfers/transferGraph.ts';
import { NetworkRenderer } from './networkRenderer.ts';
import { litBy, type NetPick, type NetworkScene } from './networkScene.ts';

/** The 3D picture with its camera buttons. All it shows can also be read in the side panel and on other screens. */
export function NetworkStage({ scene, graph, operations, pick, onPick }: {
  scene: NetworkScene; graph: TransferGraph; operations: Map<string, Transaction>; pick: NetPick; onPick: (pick: NetPick) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<NetworkRenderer | null>(null);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hover, setHover] = useState<{ pick: NonNullable<NetPick>; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const shown = useRef<string>('null');

  useEffect(() => {
    if (!host.current || failed) return;
    let renderer: NetworkRenderer;
    try {
      renderer = new NetworkRenderer(host.current, {
        onPick,
        onHover: (found, x, y) => setHover(found ? { pick: found, x, y } : null),
        onLost: () => setFailed(true),
      });
    } catch {
      setFailed(true);
      return;
    }
    view.current = renderer;
    shown.current = 'null';
    return () => { view.current = null; renderer.dispose(); };
  }, [failed, onPick]);

  useEffect(() => { view.current?.update(scene); }, [scene, failed, onPick]);
  useEffect(() => {
    // New data repaints the picked thing; only another pick moves the camera.
    const key = JSON.stringify(pick);
    view.current?.show(pick, litBy(pick, scene, graph), key !== shown.current);
    shown.current = key;
  }, [pick, scene, graph, failed, onPick]);
  useEffect(() => { view.current?.play(playing); }, [playing, failed, onPick]);

  const tip = useMemo(() => {
    if (!hover) return null;
    if (hover.pick.type === 'operation') {
      const t = operations.get(hover.pick.id);
      return t && {
        title: formatMoney(t.amount.amount, t.amount.currency),
        text: `${transactionKindLabel[t.kind]} · ${transactionStatusLabel[t.status].toLowerCase()}${t.risk_score === undefined ? '' : ` · балл ${t.risk_score}`}`,
      };
    }
    if (hover.pick.type === 'account') {
      const { id } = hover.pick;
      const a = scene.accounts.find((account) => account.id === id);
      return a && { title: a.name, text: `${a.operations} ${plural(a.operations, ['операция', 'операции', 'операций'])}` };
    }
    return null;
  }, [hover, operations, scene]);

  if (failed) {
    return (
      <div className="network__failed">
        <p>Браузер не смог показать 3D. Цифры и список операций работают, схема есть на странице «Схема переводов».</p>
        <button type="button" className="button" onClick={() => setFailed(false)}>Попробовать снова</button>
      </div>
    );
  }

  return (
    <>
      <div
        ref={host} className="network__stage" role="group"
        aria-label={`3D-сеть: счетов ${scene.accounts.length}, операций ${scene.operations.length}, круговых схем ${graph.groups.length}`}
      />
      {hover && tip && (
        <div className="network__tip" style={{ left: hover.x, top: hover.y }}>
          <strong>{tip.title}</strong>
          <span>{tip.text}</span>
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
