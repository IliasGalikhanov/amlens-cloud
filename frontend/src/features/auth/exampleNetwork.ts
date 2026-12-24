import type { TransactionStatus } from '../../shared/api/types.ts';
import { steady, type NetAccount, type NetworkScene } from '../overview/network/networkScene.ts';

/** Groups of accounts in space: where a group stands, how many accounts are in it and what became of its transfers. */
const rings: { x: number; y: number; z: number; count: number; reach: number; status: TransactionStatus }[] = [
  { x: 0, y: 1, z: 0, count: 5, reach: 7, status: 'declined' },
  { x: -20, y: -3, z: -9, count: 4, reach: 5.5, status: 'approved' },
  { x: 18, y: 4, z: -13, count: 6, reach: 7, status: 'approved' },
  { x: 14, y: -4, z: 16, count: 3, reach: 5, status: 'review' },
  { x: -13, y: 5, z: 17, count: 5, reach: 6, status: 'approved' },
];

/** A made-up network for the sign-in page: nobody has signed in yet, so no real data can be shown. */
export function exampleNetwork(): NetworkScene {
  const scene: NetworkScene = { accounts: [], operations: [], flows: [] };
  rings.forEach((ring, r) => {
    const own: NetAccount[] = Array.from({ length: ring.count }, (_, i) => {
      const id = `example-${r}-${i}`;
      const angle = (i / ring.count) * Math.PI * 2 + r;
      return {
        id, name: '', status: ring.status, operations: 6,
        x: ring.x + Math.cos(angle) * ring.reach,
        y: ring.y + (steady(id) - 0.5) * 5,
        z: ring.z + Math.sin(angle) * ring.reach,
        radius: 0.8 + steady(`${id}-size`) * 0.6,
      };
    });
    scene.accounts.push(...own);
    own.forEach((account, i) => {
      // Money comes back only in the red groups; in the calm ones the last account keeps it.
      const loop = ring.status !== 'approved';
      if (loop || i + 1 < own.length) {
        scene.flows.push({ id: `${account.id}-next`, from: account.id, to: own[(i + 1) % own.length].id, status: ring.status, count: 4, loop });
      }
      for (let k = 0; k < 6; k += 1) {
        const id = `${account.id}-op-${k}`;
        const turn = steady(id) * Math.PI * 2;
        const rise = steady(`${id}-rise`) * 2 - 1;
        const flat = Math.sqrt(1 - rise * rise);
        const away = account.radius + 1 + steady(`${id}-away`) * 2.5;
        scene.operations.push({
          id, accountId: account.id, status: k === 0 ? ring.status : 'approved', size: 0.16,
          x: account.x + Math.cos(turn) * flat * away, y: account.y + rise * away, z: account.z + Math.sin(turn) * flat * away,
        });
      }
    });
    // A single transfer ties every group to the next one.
    if (r > 0) scene.flows.push({ id: `example-link-${r}`, from: `example-${r - 1}-0`, to: `example-${r}-1`, status: 'approved', count: 1, loop: false });
  });
  return scene;
}
