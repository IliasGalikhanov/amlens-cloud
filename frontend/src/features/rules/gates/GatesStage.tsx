import { useEffect, useRef, useState } from 'react';
import type { Policy } from '../../../shared/api/types.ts';
import { plural } from '../../../shared/lib/format.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import type { Flow, GatePick } from './flow.ts';
import { GatesRenderer, type Found } from './gatesRenderer.ts';

/** The 3D gates with the camera buttons. All they show can also be read in the panel and in the list below. */
export function GatesStage({ flow, policy, pick, onPick }: {
  flow: Flow; policy: Policy | undefined; pick: GatePick; onPick: (pick: GatePick) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<GatesRenderer | null>(null);
  const [playing, setPlaying] = useState(() => !window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [hover, setHover] = useState<{ found: NonNullable<Found>; x: number; y: number } | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!host.current || failed) return;
    let renderer: GatesRenderer;
    try {
      renderer = new GatesRenderer(host.current, {
        onPick,
        onHover: (found, x, y) => setHover(found ? { found, x, y } : null),
        onLost: () => setFailed(true),
      });
    } catch {
      setFailed(true);
      return;
    }
    view.current = renderer;
    return () => { view.current = null; renderer.dispose(); };
  }, [failed, onPick]);

  useEffect(() => { view.current?.update(flow, policy); }, [flow, policy, failed, onPick]);
  useEffect(() => { view.current?.show(pick); }, [pick, failed, onPick]);
  useEffect(() => { view.current?.play(playing); }, [playing, failed, onPick]);

  if (failed) {
    return (
      <div className="network__failed">
        <p>Браузер не смог показать 3D. Те же данные есть в списке ниже.</p>
        <button type="button" className="button" onClick={() => setFailed(false)}>Попробовать снова</button>
      </div>
    );
  }

  return (
    <>
      <div ref={host} className="network__stage" role="group" aria-label={`3D-ворота правил: правил ${flow.gates.length}, операций ${flow.flights.length}`} />
      {hover && <Tip flow={flow} {...hover} />}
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

function Tip({ flow, found, x, y }: { flow: Flow; found: NonNullable<Found>; x: number; y: number }) {
  if ('flight' in found) {
    const { transaction, rises, score } = found.flight;
    return (
      <div className="network__tip" style={{ left: x, top: y }}>
        <strong>{formatMoney(transaction.amount.amount, transaction.amount.currency)}</strong>
        <span>{rises.length ? `балл ${score}: ${rises.map((rise) => flow.gates[rise.gate].name).join(', ')}` : 'ни одно правило не сработало'}</span>
      </div>
    );
  }
  const gate = flow.gates[found.gate];
  // The data can be reloaded while the pointer stays where it was.
  if (!gate) return null;
  return (
    <div className="network__tip" style={{ left: x, top: y }}>
      <strong>{gate.name}, +{gate.score}</strong>
      <span>{gate.hits ? `сработало ${gate.hits} ${plural(gate.hits, ['раз', 'раза', 'раз'])}` : 'не срабатывало'}</span>
    </div>
  );
}
