import { useEffect, useRef } from 'react';
import { NetworkRenderer } from '../overview/network/networkRenderer.ts';
import '../overview/network/network.css';
import { exampleNetwork } from './exampleNetwork.ts';

const nothing = () => {};

/** The 3D network of the overview with made-up accounts. It can be turned, there is nothing to open in it. */
export default function LoginNetwork() {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let renderer: NetworkRenderer;
    try {
      renderer = new NetworkRenderer(host.current!, { onPick: nothing, onHover: nothing, onLost: nothing });
    } catch { return; }
    renderer.update(exampleNetwork());
    renderer.play(!window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    return () => renderer.dispose();
  }, []);
  return <div ref={host} className="login__network network__stage" />;
}
