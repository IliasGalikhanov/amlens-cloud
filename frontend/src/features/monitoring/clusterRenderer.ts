import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { dotsFor, type ClusterScene, type Flow, type Picked } from './clusterScene.ts';
import type { Health } from './monitoring.ts';

// Draws a ClusterScene with three.js. React owns the data and the picked thing;
// this class only keeps the picture in step with them.

const MAX_DOTS = 24;
const LINK_SECONDS = 2.4;

interface Colors { health: Record<Health, string>; accent: string; line: string; surface: string; platform: string; platformEdge: string }

interface Moving { object: THREE.Object3D; to: THREE.Vector3; scale: number; leaving: boolean }
interface PodMesh extends Moving { mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> }
interface PlatformMesh {
  mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshStandardMaterial>;
  edges: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  label: CSS2DObject;
  height: number;
}
interface HubMesh { mesh: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>; label: CSS2DObject }
interface FlowLine { flow: Flow; curve: THREE.QuadraticBezierCurve3; line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>; phase: number }

function colorsFromTokens(): Colors {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    health: {
      good: token('--chart-approve', '#00A86B'), warning: token('--chart-review', '#F5A524'),
      bad: token('--chart-decline', '#FF4D4F'), unknown: '#9AA3B5',
    },
    accent: token('--chart-accent', '#3B82F6'),
    line: '#B4BCCB',
    surface: token('--surface', '#FFFFFF'),
    platform: '#E3E8F1',
    platformEdge: '#A9B3C6',
  };
}

export class ClusterRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 400);
  private readonly controls: OrbitControls;
  private readonly colors = colorsFromTokens();
  private readonly hubs = new Map<string, HubMesh>();
  private readonly platforms = new Map<string, PlatformMesh>();
  private readonly pods = new Map<string, PodMesh>();
  private readonly flows = new Map<string, FlowLine>();
  private readonly dots: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private readonly podGeometry = new THREE.BoxGeometry(1, 1, 1);
  private readonly hubGeometry = new THREE.SphereGeometry(0.75, 32, 20);
  private readonly observers: { disconnect: () => void }[] = [];
  private readonly cleanups: (() => void)[] = [];
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)');
  private frame = 0;
  private last = 0;
  private visible = true;
  private lit: Set<string> | null = null;
  private picked: Picked = null;
  private framed = '';
  private readonly host: HTMLElement;
  private readonly onPick: (picked: Picked) => void;
  private readonly onHover: (pod: string | null, x: number, y: number) => void;

  constructor(
    host: HTMLElement, onPick: (picked: Picked) => void, onHover: (pod: string | null, x: number, y: number) => void, onLost: () => void,
  ) {
    this.host = host;
    this.onPick = onPick;
    this.onHover = onHover;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    this.labels.domElement.className = 'cluster3d__labels';
    host.append(canvas, this.labels.domElement);

    this.scene.add(new THREE.HemisphereLight('#FFFFFF', '#C9D2E3', 2.4));
    const sun = new THREE.DirectionalLight('#FFFFFF', 1.8);
    sun.position.set(8, 18, 12);
    this.scene.add(sun);

    this.dots = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshBasicMaterial({ color: this.colors.accent }), 1);
    this.dots.frustumCulled = false;
    this.dots.count = 0;
    this.scene.add(this.dots);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.05;
    this.controls.minDistance = 8;
    this.controls.maxDistance = 90;
    this.controls.addEventListener('change', this.wake);
    // A finger moving up or down scrolls the page, sideways it turns the picture.
    canvas.style.touchAction = 'pan-y';
    // The wheel scrolls the page; with Ctrl it changes the distance.
    this.listen(canvas, 'wheel', (event) => { this.controls.enableZoom = (event as WheelEvent).ctrlKey; }, { capture: true, passive: true });

    this.listenToPointer(canvas);
    this.listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); onLost(); });
    this.listen(document, 'visibilitychange', this.wake);
    this.listen(this.still, 'change', this.wake);

    const size = new ResizeObserver(() => this.resize());
    size.observe(host);
    const seen = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; this.wake(); });
    seen.observe(host);
    this.observers.push(size, seen);
    this.resize();
  }

  update(next: ClusterScene) {
    this.updateHubs(next);
    this.updatePlatforms(next);
    this.updatePods(next);
    this.updateFlows(next);
    // The camera moves on its own only when the set of nodes changes, never under the hand of the viewer.
    const shape = next.platforms.map((p) => p.name).join();
    if (this.framed !== `#${shape}`) { this.framed = `#${shape}`; this.reset(); }
    this.paint();
    this.wake();
  }

  highlight(picked: Picked, lit: Set<string> | null) {
    this.picked = picked;
    this.lit = lit;
    this.paint();
    this.wake();
  }

  zoom(factor: number) {
    const offset = this.camera.position.clone().sub(this.controls.target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance));
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this.wake();
  }

  turn(angle: number) {
    const offset = this.camera.position.clone().sub(this.controls.target).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    this.camera.position.copy(this.controls.target).add(offset);
    this.controls.update();
    this.wake();
  }

  /** The whole picture in view, seen slightly from above, as close as it fits. */
  reset() {
    const points = [...this.hubs.values()].map(({ mesh }) => mesh.position.clone());
    for (const { mesh } of this.platforms.values()) {
      const box = new THREE.Box3().setFromObject(mesh);
      for (let i = 0; i < 4; i += 1) points.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, 0, i & 2 ? box.max.z : box.min.z));
    }
    if (!points.length) return;
    // On a narrow screen the long row of hubs is seen at an angle: it takes less width and everything gets larger.
    const narrow = this.camera.aspect < 1.2;
    const back = (narrow ? new THREE.Vector3(1, 0.85, 0.8) : new THREE.Vector3(0.22, 0.62, 1)).normalize();
    const right = new THREE.Vector3(0, 1, 0).cross(back).normalize();
    const up = back.clone().cross(right);
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // For one direction: how far to stand and where to look so that both outermost points touch the edge.
    const fit = (axis: THREE.Vector3, tan: number) => {
      const side = (sign: number) => Math.max(...points.map((p) => (sign * p.dot(axis)) / tan + p.dot(back)));
      const [far, near] = [side(1), side(-1)];
      return { distance: (far + near) / 2, middle: ((far - near) / 2) * tan };
    };
    // The margins leave room for the labels and the buttons.
    const x = fit(right, tanY * this.camera.aspect * Math.max(0.5, 1 - 110 / this.host.clientWidth));
    const y = fit(up, tanY * 0.74);
    const distance = THREE.MathUtils.clamp(Math.max(x.distance, y.distance), this.controls.minDistance, this.controls.maxDistance);
    this.controls.target.set(0, 0, 0).addScaledVector(right, x.middle).addScaledVector(up, y.middle);
    this.camera.position.copy(this.controls.target).addScaledVector(back, distance);
    this.controls.update();
    this.wake();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.observers.forEach((o) => o.disconnect());
    this.cleanups.forEach((clean) => clean());
    this.controls.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.geometry.dispose();
        (Array.isArray(object.material) ? object.material : [object.material]).forEach((m: THREE.Material) => m.dispose());
      }
    });
    this.dots.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private listen(target: EventTarget, type: string, handler: (event: Event) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, handler, options);
    this.cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  private listenToPointer(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster();
    const at = (event: PointerEvent): Picked => {
      const box = canvas.getBoundingClientRect();
      const x = ((event.clientX - box.left) / box.width) * 2 - 1;
      const y = -((event.clientY - box.top) / box.height) * 2 + 1;
      ray.setFromCamera(new THREE.Vector2(x, y), this.camera);
      const targets = [...this.pods.values(), ...this.hubs.values(), ...this.platforms.values()].map((m) => m.mesh);
      return (ray.intersectObjects(targets, false)[0]?.object.userData.picked as Picked) ?? null;
    };
    let down = { x: 0, y: 0 };
    this.listen(canvas, 'pointerdown', (event) => {
      const e = event as PointerEvent;
      down = { x: e.clientX, y: e.clientY };
      this.onHover(null, 0, 0);
    });
    this.listen(canvas, 'pointerup', (event) => {
      const e = event as PointerEvent;
      // Turning the picture also ends with a pointerup: only a still pointer is a click.
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) this.onPick(at(e));
    });
    this.listen(canvas, 'pointermove', (event) => {
      const e = event as PointerEvent;
      if (e.buttons || e.pointerType === 'touch') return;
      const found = at(e);
      canvas.style.cursor = found ? 'pointer' : 'grab';
      const box = canvas.getBoundingClientRect();
      this.onHover(found?.type === 'pod' ? found.name : null, e.clientX - box.left, e.clientY - box.top);
    });
    this.listen(canvas, 'pointerleave', () => this.onHover(null, 0, 0));
  }

  /** A label is a real button: the picture can be used from the keyboard too. */
  private label(text: string, picked: Picked, kind: string) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = `cluster3d__label cluster3d__label--${kind}`;
    button.textContent = text;
    button.addEventListener('click', () => this.onPick(picked));
    return new CSS2DObject(button);
  }

  private updateHubs(next: ClusterScene) {
    const names = new Set(next.hubs.map((h) => h.id));
    for (const [id, hub] of this.hubs) {
      if (names.has(id)) continue;
      this.scene.remove(hub.mesh);
      hub.mesh.remove(hub.label);
      hub.mesh.material.dispose();
      this.hubs.delete(id);
    }
    for (const hub of next.hubs) {
      let item = this.hubs.get(hub.id);
      if (!item) {
        const picked: Picked = { type: 'hub', id: hub.id };
        const mesh = new THREE.Mesh(this.hubGeometry, new THREE.MeshStandardMaterial({ roughness: 0.45 }));
        mesh.userData.picked = picked;
        const label = this.label(hub.title, picked, 'hub');
        label.position.set(0, 1.35, 0);
        mesh.add(label);
        this.scene.add(mesh);
        item = { mesh, label };
        this.hubs.set(hub.id, item);
      }
      item.mesh.position.set(hub.x, hub.y, hub.z);
      item.mesh.material.color.set(this.colors.health[hub.health]);
    }
  }

  private updatePlatforms(next: ClusterScene) {
    const names = new Set(next.platforms.map((p) => p.name));
    for (const [name, platform] of this.platforms) {
      if (!names.has(name)) this.removePlatform(name, platform);
    }
    for (const p of next.platforms) {
      let item = this.platforms.get(p.name);
      const size = item?.mesh.geometry.parameters;
      if (item && size && (size.width !== p.width || size.depth !== p.depth)) { this.removePlatform(p.name, item); item = undefined; }
      if (!item) {
        const picked: Picked = { type: 'node', name: p.name };
        const geometry = new THREE.BoxGeometry(p.width, 1, p.depth);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color: this.colors.platform, roughness: 0.9 }));
        mesh.userData.picked = picked;
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial());
        mesh.add(edges);
        const label = this.label(p.name, picked, 'node');
        this.scene.add(mesh, label);
        item = { mesh, edges, label, height: p.height };
        this.platforms.set(p.name, item);
        mesh.scale.y = p.height;
      }
      item.height = p.height;
      item.mesh.position.set(p.x, item.mesh.scale.y / 2, p.z);
      item.label.position.set(p.x, 0, p.z + p.depth / 2 + 0.9);
      item.edges.userData.color = p.health === 'good' || p.health === 'unknown' ? this.colors.platformEdge : this.colors.health[p.health];
    }
  }

  private removePlatform(name: string, item: PlatformMesh) {
    this.scene.remove(item.mesh, item.label);
    item.mesh.geometry.dispose();
    item.mesh.material.dispose();
    item.edges.geometry.dispose();
    item.edges.material.dispose();
    this.platforms.delete(name);
  }

  private updatePods(next: ClusterScene) {
    const first = this.pods.size === 0;
    const names = new Set(next.pods.map((p) => p.name));
    for (const [name, pod] of this.pods) if (!names.has(name)) { pod.leaving = true; pod.scale = 0; }
    for (const p of next.pods) {
      let item = this.pods.get(p.name);
      const to = new THREE.Vector3(p.x, p.y, p.z);
      if (!item) {
        const mesh = new THREE.Mesh(this.podGeometry, new THREE.MeshStandardMaterial({ roughness: 0.55, transparent: true }));
        mesh.userData.picked = { type: 'pod', name: p.name } satisfies Picked;
        // A pod added by the autoscaler grows from nothing; the first picture is simply there.
        mesh.scale.setScalar(first ? 1 : 0.001);
        mesh.position.copy(to);
        this.scene.add(mesh);
        item = { mesh, object: mesh, to, scale: 1, leaving: false };
        this.pods.set(p.name, item);
      }
      item.to = to;
      item.leaving = false;
      item.scale = 1;
      item.mesh.material.color.set(this.colors.health[p.health]);
    }
  }

  private updateFlows(next: ClusterScene) {
    const ids = new Set(next.flows.map((f) => f.id));
    for (const [id, item] of this.flows) {
      if (ids.has(id)) continue;
      this.scene.remove(item.line);
      item.line.geometry.dispose();
      item.line.material.dispose();
      this.flows.delete(id);
    }
    for (const flow of next.flows) {
      const from = this.hubs.get(flow.from)?.mesh.position;
      const to = this.hubs.get(flow.to)?.mesh.position;
      if (!from || !to) continue;
      const bend = from.clone().lerp(to, 0.5);
      bend.y += 0.12 * from.distanceTo(to);
      const curve = new THREE.QuadraticBezierCurve3(from.clone(), bend, to.clone());
      const item = this.flows.get(flow.id);
      if (item) {
        item.flow = flow;
        item.curve = curve;
        item.line.geometry.setFromPoints(curve.getPoints(32));
      } else {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve.getPoints(32)), new THREE.LineBasicMaterial({ transparent: true }));
        this.scene.add(line);
        this.flows.set(flow.id, { flow, curve, line, phase: (this.flows.size * 0.37) % 1 });
      }
    }
    const room = this.flows.size * MAX_DOTS;
    if (this.dots.instanceMatrix.count < room) {
      this.dots.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(room * 16), 16);
    }
  }

  /** Colours and brightness for what is picked. */
  private paint() {
    const { picked, lit } = this;
    const is = (type: 'hub' | 'node', id: string) => picked?.type === type && (picked.type === 'hub' ? picked.id : picked.name) === id;
    for (const [name, pod] of this.pods) pod.mesh.material.opacity = !lit || lit.has(name) ? 1 : 0.16;
    for (const [name, item] of this.platforms) {
      item.edges.material.color.set(is('node', name) ? this.colors.accent : (item.edges.userData.color as string));
      (item.label.element as HTMLButtonElement).setAttribute('aria-pressed', String(is('node', name)));
    }
    for (const [id, item] of this.hubs) (item.label.element as HTMLButtonElement).setAttribute('aria-pressed', String(is('hub', id)));
    for (const { flow, line } of this.flows.values()) {
      const near = picked?.type === 'hub' && (flow.from === picked.id || flow.to === picked.id);
      line.material.color.set(near ? this.colors.accent : this.colors.line);
      line.material.opacity = picked?.type === 'hub' && !near ? 0.25 : 1;
    }
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    const before = this.camera.aspect;
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    if (Math.abs(before - this.camera.aspect) > 0.15) this.reset();
    this.wake();
  }

  private readonly wake = () => {
    if (this.frame === 0 && this.visible && !document.hidden) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.draw);
    }
  };

  private readonly draw = (now: number) => {
    this.frame = 0;
    const seconds = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    const settling = this.settle(this.still.matches ? 1 : 1 - Math.exp(-seconds * 5));
    const flowing = this.moveDots(now / 1000);
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    // Nothing moves: nothing is drawn until something changes.
    if ((settling || flowing) && this.visible && !document.hidden) this.frame = requestAnimationFrame(this.draw);
  };

  /** Brings sizes and places closer to where they should be; true while there is a way to go. */
  private settle(part: number): boolean {
    let busy = false;
    for (const { mesh, height } of this.platforms.values()) {
      const rest = height - mesh.scale.y;
      mesh.scale.y = Math.abs(rest) < 0.002 ? height : mesh.scale.y + rest * part;
      mesh.position.y = mesh.scale.y / 2;
      busy ||= mesh.scale.y !== height;
    }
    for (const [name, pod] of this.pods) {
      const { mesh, to } = pod;
      if (mesh.position.distanceTo(to) < 0.002) mesh.position.copy(to);
      else { mesh.position.lerp(to, part); busy = true; }
      const rest = pod.scale - mesh.scale.x;
      if (Math.abs(rest) < 0.002) {
        if (pod.leaving) { this.scene.remove(mesh); mesh.material.dispose(); this.pods.delete(name); continue; }
        mesh.scale.setScalar(pod.scale);
      } else { mesh.scale.setScalar(Math.max(0.001, mesh.scale.x + rest * part)); busy = true; }
    }
    return busy;
  }

  private moveDots(seconds: number): boolean {
    const place = new THREE.Matrix4();
    const point = new THREE.Vector3();
    const time = this.still.matches ? 0 : seconds / LINK_SECONDS;
    let used = 0;
    for (const { flow, curve, phase } of this.flows.values()) {
      const count = dotsFor(flow.rps);
      for (let i = 0; i < count; i += 1) {
        curve.getPoint((time + phase + i / count) % 1, point);
        this.dots.setMatrixAt(used, place.makeTranslation(point));
        used += 1;
      }
    }
    this.dots.count = used;
    this.dots.instanceMatrix.needsUpdate = true;
    return used > 0 && !this.still.matches;
  }
}
