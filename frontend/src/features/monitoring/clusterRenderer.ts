import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { dotsFor, type ClusterScene, type Hub, type Picked, type Pipe, type Platform } from './clusterScene.ts';
import { shortNode, type Health } from './monitoring.ts';

// Draws a ClusterScene with three.js: requests run through pipes above, the nodes with
// their pods stand below. React owns the data and the picked thing; this class only keeps
// the picture in step with them.

const MAX_BALLS = 24;
/** Units a request travels in a second. */
const SPEED = 3.2;
const HUB = 1.7;
const RIM = 0.075;
const SIDES = 18;
const SWAY = 0.22;

/** What is under the pointer. */
export type Found = Picked | { type: 'pipe'; id: string };
export interface ClusterHandlers {
  onPick: (picked: Picked) => void;
  onHover: (found: Found, x: number, y: number) => void;
  onLost: () => void;
}

type Box = THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>;
type Edges = THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
interface HubItem { hub: Hub; box: Box; edges: Edges; label: CSS2DObject }
interface PodItem { box: Box; edges: Edges; health: Health; to: THREE.Vector3; scale: number; leaving: boolean }
interface PlatformItem { platform: Platform; box: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial[]>; edges: Edges; label: CSS2DObject }
interface PipeItem {
  pipe: Pipe;
  key: string;
  curve: THREE.CubicBezierCurve3;
  length: number;
  /** The inner wall with the balls in front of it, and a wider black one behind that makes the outline. */
  wall: Box | THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  rim: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  phase: number;
}

export class ClusterRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(32, 1, 0.5, 900);
  private readonly controls: OrbitControls;
  private readonly colors: Record<'ink' | 'paper' | 'review' | 'decline' | 'line' | 'faded' | 'side' | 'sideReview', THREE.Color>;
  private readonly cube = new THREE.BoxGeometry(1, 1, 1);
  private readonly cubeEdges = new THREE.EdgesGeometry(this.cube);
  private readonly ground = new THREE.GridHelper(420, 70, '#EDEDED', '#EDEDED');
  private readonly balls: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  /** From the picked service down to its pods. */
  private readonly threads = new THREE.LineSegments(new THREE.BufferGeometry(), new THREE.LineBasicMaterial());
  private readonly hubs = new Map<string, HubItem>();
  private readonly pods = new Map<string, PodItem>();
  private readonly platforms = new Map<string, PlatformItem>();
  private readonly pipes = new Map<string, PipeItem>();
  private readonly host: HTMLElement;
  private readonly handlers: ClusterHandlers;
  private readonly cleanups: (() => void)[] = [];
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private flight: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
  private picked: Picked = null;
  private lit: Set<string> | null = null;
  private framed = '';
  private clock = 0;
  private frame = 0;
  private last = 0;
  private visible = true;
  private moving = true;
  private held = false;
  private rest = 0;
  private side = 1;

  constructor(host: HTMLElement, handlers: ClusterHandlers) {
    this.host = host;
    this.handlers = handlers;
    const css = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string) => new THREE.Color(css.getPropertyValue(name).trim() || fallback);
    this.colors = {
      ink: token('--ink', '#111111'), paper: token('--canvas', '#FFFFFF'), review: token('--chart-review', '#F08F95'), decline: token('--chart-decline', '#D9000D'),
      line: token('--line-strong', '#B5B5B5'), faded: token('--line', '#DCDCDC'), side: token('--fill', '#F1F1F1'), sideReview: token('--review-wash', '#FDEBEC'),
    };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(this.colors.paper);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    this.labels.domElement.className = 'network__labels';
    host.append(canvas, this.labels.domElement);
    this.scene.fog = new THREE.Fog(this.colors.paper, 60, 260);
    this.ground.position.y = -0.05;
    this.balls = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 14, 10), new THREE.MeshBasicMaterial(), 1);
    this.balls.frustumCulled = false;
    this.balls.count = 0;
    this.threads.material.color.copy(this.colors.ink);
    this.threads.frustumCulled = false;
    this.scene.add(this.ground, this.balls, this.threads);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = 0.05;
    this.controls.maxPolarAngle = 1.52;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 240;
    this.controls.addEventListener('start', () => { this.held = true; this.flight = null; this.wake(); });
    this.controls.addEventListener('end', () => { this.held = false; this.rest = this.controls.getAzimuthalAngle(); this.wake(); });
    this.controls.addEventListener('change', this.wake);
    // A finger moving up or down scrolls the page, sideways it turns the picture.
    canvas.style.touchAction = 'pan-y';
    // The wheel scrolls the page; with Ctrl it changes the distance.
    this.listen(canvas, 'wheel', (event) => { this.controls.enableZoom = (event as WheelEvent).ctrlKey; }, { capture: true, passive: true });
    this.listenToPointer(canvas);
    this.listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); handlers.onLost(); });
    this.listen(document, 'visibilitychange', this.wake);
    const size = new ResizeObserver(() => this.resize());
    size.observe(host);
    const seen = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; this.wake(); });
    seen.observe(host);
    this.cleanups.push(() => size.disconnect(), () => seen.disconnect());
    this.resize();
  }

  /** notes: a few words after the name of a hub, by its id. */
  update(next: ClusterScene, notes: Map<string, string>) {
    this.updateHubs(next, notes);
    this.updatePlatforms(next);
    this.updatePods(next);
    this.updatePipes(next);
    // The camera moves on its own only when nodes or services come and go, never under the hand of the viewer.
    const shape = [...next.hubs.map((h) => h.id), ...next.platforms.map((p) => p.name)].join();
    if (this.framed !== shape) { const first = !this.framed; this.framed = shape; this.frameAll(first); }
    this.paint();
  }

  highlight(picked: Picked, lit: Set<string> | null) {
    this.picked = picked;
    this.lit = lit;
    this.paint();
  }

  play(on: boolean) { this.moving = on; this.wake(); }

  zoom(factor: number) {
    this.move((offset) => offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance)));
  }

  turn(angle: number) {
    this.rest += angle;
    this.move((offset) => offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle));
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.cleanups.forEach((clean) => clean());
    this.controls.dispose();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Line) {
        object.geometry.dispose();
        [object.material].flat().forEach((m: THREE.Material) => m.dispose());
      }
    });
    this.balls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private move(change: (offset: THREE.Vector3) => void) {
    const target = this.flight?.target ?? this.controls.target;
    const offset = (this.flight?.position ?? this.camera.position).clone().sub(target);
    change(offset);
    this.flight = { target: target.clone(), position: target.clone().add(offset) };
    this.wake();
  }

  private listen(target: EventTarget, type: string, handler: (event: Event) => void, options?: AddEventListenerOptions) {
    target.addEventListener(type, handler, options);
    this.cleanups.push(() => target.removeEventListener(type, handler, options));
  }

  private listenToPointer(canvas: HTMLCanvasElement) {
    const ray = new THREE.Raycaster();
    const find = (event: PointerEvent): Found => {
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), this.camera);
      const targets = [...this.pods.values(), ...this.hubs.values(), ...this.platforms.values()].map((item) => item.box as THREE.Object3D);
      const hit = ray.intersectObjects([...targets, ...[...this.pipes.values()].map((p) => p.rim)], false)[0];
      return (hit?.object.userData.found as Found) ?? null;
    };
    let down = { x: 0, y: 0 };
    this.listen(canvas, 'pointerdown', (event) => {
      const e = event as PointerEvent;
      down = { x: e.clientX, y: e.clientY };
      this.handlers.onHover(null, 0, 0);
    });
    this.listen(canvas, 'pointerup', (event) => {
      const e = event as PointerEvent;
      // Turning the picture also ends with a pointerup: only a still pointer is a click.
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) >= 5) return;
      const found = find(e);
      this.handlers.onPick(found?.type === 'pipe' ? { type: 'hub', id: this.pipes.get(found.id)!.pipe.to } : found);
    });
    this.listen(canvas, 'pointermove', (event) => {
      const e = event as PointerEvent;
      if (e.buttons || e.pointerType === 'touch') return;
      const found = find(e);
      canvas.style.cursor = found ? 'pointer' : 'grab';
      const box = canvas.getBoundingClientRect();
      this.handlers.onHover(found, e.clientX - box.left, e.clientY - box.top);
    });
    this.listen(canvas, 'pointerleave', () => this.handlers.onHover(null, 0, 0));
  }

  /** A label is a real button: the picture can be used from the keyboard too. */
  private label(picked: Picked, className: string) {
    const button = Object.assign(document.createElement('button'), { type: 'button', className: `network__label ${className}` });
    button.addEventListener('click', () => this.handlers.onPick(picked));
    return new CSS2DObject(button);
  }

  private block(found: Found): { box: Box; edges: Edges } {
    const box = new THREE.Mesh(this.cube, new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    const edges = new THREE.LineSegments(this.cubeEdges, new THREE.LineBasicMaterial());
    box.userData.found = found;
    box.add(edges);
    this.scene.add(box);
    return { box, edges };
  }

  private updateHubs(next: ClusterScene, notes: Map<string, string>) {
    const ids = new Set(next.hubs.map((h) => h.id));
    for (const [id, item] of this.hubs) {
      if (ids.has(id)) continue;
      item.box.remove(item.label);
      this.scene.remove(item.box);
      item.box.material.dispose();
      item.edges.material.dispose();
      this.hubs.delete(id);
    }
    for (const hub of next.hubs) {
      let item = this.hubs.get(hub.id);
      if (!item) {
        const found: Picked = { type: 'hub', id: hub.id };
        const label = this.label(found, 'cluster__hub');
        label.center.set(0.5, 1);
        label.position.set(0, 0.75, 0);
        const block = this.block(found);
        block.box.scale.setScalar(HUB);
        block.box.add(label);
        item = { hub, label, ...block };
        this.hubs.set(hub.id, item);
      }
      item.hub = hub;
      item.box.position.set(hub.x, hub.y, hub.z);
      const note = notes.get(hub.id);
      item.label.element.replaceChildren(hub.title);
      if (note) item.label.element.append(Object.assign(document.createElement('small'), { textContent: note }));
      item.label.element.classList.toggle('cluster__hub--risk', hub.health === 'bad' || hub.health === 'warning');
    }
  }

  private updatePlatforms(next: ClusterScene) {
    const names = new Set(next.platforms.map((p) => p.name));
    const drop = (name: string, item: PlatformItem) => {
      this.scene.remove(item.box, item.label);
      item.box.geometry.dispose();
      item.box.material.forEach((m) => m.dispose());
      item.edges.geometry.dispose();
      item.edges.material.dispose();
      this.platforms.delete(name);
    };
    for (const [name, item] of this.platforms) if (!names.has(name)) drop(name, item);
    for (const p of next.platforms) {
      let item = this.platforms.get(p.name);
      if (item && (item.platform.width !== p.width || item.platform.depth !== p.depth)) { drop(p.name, item); item = undefined; }
      if (!item) {
        const found: Picked = { type: 'node', name: p.name };
        const geometry = new THREE.BoxGeometry(p.width, 1, p.depth);
        // Six sides, the top is the third.
        const sides = Array.from({ length: 6 }, () => new THREE.MeshBasicMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
        const box = new THREE.Mesh(geometry, sides);
        const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geometry), new THREE.LineBasicMaterial());
        box.userData.found = found;
        box.add(edges);
        box.scale.y = p.height;
        const label = this.label(found, 'cluster__node');
        label.center.set(0.5, 0);
        this.scene.add(box, label);
        item = { platform: p, box, edges, label };
        this.platforms.set(p.name, item);
      }
      item.platform = p;
      item.box.position.set(p.x, item.box.scale.y / 2, p.z);
      item.label.position.set(p.x, 0, p.z + p.depth / 2 + 0.3);
      item.label.element.textContent = `${shortNode(p.name)}${p.note ? `, ${p.note}` : ''}`;
      item.label.element.title = p.name;
      item.label.element.classList.toggle('cluster__hub--risk', p.health === 'bad' || p.health === 'warning');
    }
  }

  private updatePods(next: ClusterScene) {
    const first = this.pods.size === 0;
    const names = new Set(next.pods.map((p) => p.name));
    for (const [name, pod] of this.pods) if (!names.has(name)) { pod.leaving = true; pod.scale = 0; }
    for (const p of next.pods) {
      let item = this.pods.get(p.name);
      const to = new THREE.Vector3(p.x, p.y, p.z);
      if (!item) {
        const block = this.block({ type: 'pod', name: p.name });
        // A pod added by the autoscaler grows from nothing; the first picture is simply there.
        block.box.scale.setScalar(first ? 1 : 0.001);
        block.box.position.copy(to);
        item = { ...block, health: p.health, to, scale: 1, leaving: false };
        this.pods.set(p.name, item);
      }
      Object.assign(item, { to, health: p.health, leaving: false, scale: 1 });
    }
  }

  private updatePipes(next: ClusterScene) {
    const ids = new Set(next.flows.map((f) => f.id));
    const drop = (id: string, item: PipeItem) => {
      for (const mesh of [item.wall, item.rim]) { this.scene.remove(mesh); mesh.geometry.dispose(); mesh.material.dispose(); }
      this.pipes.delete(id);
    };
    for (const [id, item] of this.pipes) if (!ids.has(id)) drop(id, item);
    next.flows.forEach((pipe, i) => {
      const from = this.hubs.get(pipe.from)?.hub;
      const to = this.hubs.get(pipe.to)?.hub;
      if (!from || !to) return;
      const key = [from.x, from.y, from.z, to.x, to.y, to.z, pipe.radius.toFixed(3)].join();
      const before = this.pipes.get(pipe.id);
      if (before?.key === key) { before.pipe = pipe; return; }
      if (before) drop(pipe.id, before);
      const curve = curveBetween(from, to, next.flows.some((f) => f.from === pipe.to && f.to === pipe.from) && from.z > to.z);
      const shell = (radius: number) => new THREE.Mesh(
        new THREE.TubeGeometry(curve, 40, radius, SIDES),
        new THREE.MeshBasicMaterial({ side: THREE.BackSide }),
      );
      const wall = shell(pipe.radius);
      const rim = shell(pipe.radius + RIM);
      rim.userData.found = { type: 'pipe', id: pipe.id } satisfies Found;
      this.scene.add(rim, wall);
      this.pipes.set(pipe.id, { pipe, key, curve, length: curve.getLength(), wall, rim, phase: before?.phase ?? (i * 0.37) % 1 });
    });
    const room = Math.max(1, this.pipes.size * MAX_BALLS);
    if (this.balls.instanceMatrix.count < room) {
      this.balls.instanceMatrix = new THREE.InstancedBufferAttribute(new Float32Array(room * 16), 16);
      this.balls.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3), 3);
      this.balls.material.needsUpdate = true;
    }
  }

  private fill(health: Health) {
    const { ink, paper, review, decline } = this.colors;
    return { good: ink, warning: review, bad: decline, unknown: paper }[health];
  }

  /** Leaves in colour only what has to do with the picked thing. */
  private paint() {
    const { picked, lit, colors } = this;
    const is = (type: 'hub' | 'node', id: string) => picked?.type === type && (picked.type === 'hub' ? picked.id : picked.name) === id;
    const hub = picked?.type === 'hub' ? picked.id : null;
    const touches = (pipe: Pipe) => !hub || pipe.from === hub || pipe.to === hub;
    const block = (item: { box: Box; edges: Edges }, health: Health, on: boolean) => {
      item.box.material.color.copy(on ? this.fill(health) : health === 'unknown' ? colors.paper : colors.faded);
      item.edges.material.color.copy(health === 'unknown' ? (on ? colors.ink : colors.line) : colors.paper);
    };
    for (const [name, pod] of this.pods) block(pod, pod.health, !lit || lit.has(name));
    for (const [id, item] of this.hubs) {
      const near = !hub || id === hub || [...this.pipes.values()].some(({ pipe }) => touches(pipe) && (pipe.from === id || pipe.to === id));
      block(item, item.hub.health, near);
      item.label.element.setAttribute('aria-pressed', String(is('hub', id)));
      item.label.element.classList.toggle('network__label--dim', !near);
    }
    for (const [name, item] of this.platforms) {
      const { health } = item.platform;
      const chosen = is('node', name);
      const [side, edge] = health === 'bad' ? [colors.decline, colors.decline] : health === 'warning' ? [colors.sideReview, colors.decline] : [colors.side, colors.ink];
      item.box.material.forEach((m, i) => m.color.copy(i === 2 ? (chosen ? colors.side : colors.paper) : chosen && health !== 'bad' ? colors.ink : side));
      item.edges.material.color.copy(edge);
      item.label.element.setAttribute('aria-pressed', String(chosen));
    }
    for (const { pipe, wall, rim } of this.pipes.values()) {
      const near = touches(pipe);
      const risk = pipe.health === 'bad' || pipe.health === 'warning';
      // Where nobody counts the requests the pipe is a plain grey line.
      wall.visible = pipe.rps !== null;
      wall.material.color.copy(!near ? colors.paper : pipe.health === 'bad' ? colors.decline : pipe.health === 'warning' ? colors.sideReview : colors.paper);
      rim.material.color.copy(!near ? colors.faded : pipe.rps === null ? colors.line : risk ? colors.decline : colors.ink);
    }
    this.tie();
    this.wake();
  }

  /** Lines from the picked service down to its pods: the same service on both levels. */
  private tie() {
    const top = this.picked?.type === 'hub' ? this.hubs.get(this.picked.id)?.box.position : undefined;
    const points = top && this.lit ? [...this.lit].flatMap((name) => {
      const pod = this.pods.get(name);
      return pod ? [top.clone().setY(top.y - HUB / 2), pod.to.clone().setY(pod.to.y + 0.5)] : [];
    }) : [];
    this.threads.geometry.dispose();
    this.threads.geometry = new THREE.BufferGeometry().setFromPoints(points);
    this.threads.visible = points.length > 0;
  }

  /** Stands back just far enough to see everything. */
  private frameAll(jump: boolean) {
    const points = [...this.hubs.values()].flatMap(({ hub }) => [new THREE.Vector3(hub.x, hub.y + 2, hub.z), new THREE.Vector3(hub.x, hub.y - 1, hub.z)]);
    for (const { platform: p } of this.platforms.values()) {
      for (const x of [-1, 1]) for (const z of [-1, 1]) points.push(new THREE.Vector3(p.x + (x * p.width) / 2, 0, p.z + (z * p.depth) / 2 + 0.6));
    }
    if (!points.length) return;
    const width = this.host.clientWidth;
    const wide = width > 960;
    // On a narrow screen the long row is seen at an angle: it takes less width and everything gets larger.
    this.rest = wide ? -0.4 : 0.85;
    const rise = 0.42;
    const away = new THREE.Vector3(Math.sin(this.rest) * Math.cos(rise), Math.sin(rise), Math.cos(this.rest) * Math.cos(rise));
    const right = new THREE.Vector3(0, 1, 0).cross(away).normalize();
    const up = away.clone().cross(right);
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // For one direction: how far to stand and where to look so that both outermost points touch the edge.
    const fit = (axis: THREE.Vector3, tan: number) => {
      const reach = (sign: number) => Math.max(...points.map((p) => (sign * p.dot(axis)) / tan + p.dot(away)));
      const [far, near] = [reach(1), reach(-1)];
      return { distance: (far + near) / 2, middle: ((far - near) / 2) * tan };
    };
    // On a wide screen the panel stands to the right of the picture and the text above it: leave room for them.
    const x = fit(right, tanY * this.camera.aspect * (wide ? Math.max(0.45, 1 - 540 / width) : 0.84));
    const y = fit(up, tanY * (wide ? 0.66 : 0.84));
    const distance = THREE.MathUtils.clamp(Math.max(x.distance, y.distance), this.controls.minDistance, this.controls.maxDistance);
    const target = new THREE.Vector3().addScaledVector(right, x.middle).addScaledVector(up, y.middle);
    const position = target.clone().addScaledVector(away, distance);
    if (jump || this.still) {
      this.flight = null;
      this.controls.target.copy(target);
      this.camera.position.copy(position);
      this.controls.update();
    } else this.flight = { target, position };
    const fog = this.scene.fog as THREE.Fog;
    fog.near = distance * 1.5;
    fog.far = distance * 3.2;
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    const before = this.camera.aspect;
    this.camera.aspect = width / height;
    // The middle of the picture is a little left and below the middle of the window: the text is above and to the right.
    if (width > 960) this.camera.setViewOffset(width, height, width * 0.125, -height * 0.095, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (Math.abs(before - this.camera.aspect) > 0.15) this.frameAll(true);
    this.wake();
  }

  private readonly wake = () => {
    if (this.frame === 0 && this.visible && !document.hidden) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.draw);
    }
  };

  private readonly draw = (now: number) => {
    // The time of the first frame can be a little before the moment it was asked for: never go back.
    const seconds = THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.1);
    this.last = now;
    if (this.flight) {
      const part = this.still ? 1 : 1 - Math.exp(-seconds * 3.2);
      this.controls.target.lerp(this.flight.target, part);
      this.camera.position.lerp(this.flight.position, part);
      if (this.camera.position.distanceTo(this.flight.position) < 0.05) this.flight = null;
    }
    this.controls.autoRotate = this.moving && !this.still && !this.held && !this.flight;
    if (this.controls.autoRotate) {
      const turned = this.controls.getAzimuthalAngle() - this.rest;
      const off = Math.atan2(Math.sin(turned), Math.cos(turned)) / SWAY;
      if (Math.abs(off) >= 1) this.side = -Math.sign(off);
      // Slower towards the ends; a positive speed makes the angle smaller.
      this.controls.autoRotateSpeed = -this.side * (0.05 + 0.35 * Math.sqrt(Math.max(0, 1 - off * off)));
    }
    const turned = this.controls.update(seconds);
    const settling = this.settle(this.still ? 1 : 1 - Math.exp(-seconds * 5));
    if (this.moving && !this.still) this.clock += seconds;
    this.moveBalls();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    // Reset only now: controls.update() above reports changes, which must not ask for a second frame.
    this.frame = 0;
    // Nothing moves: nothing is drawn until something changes.
    if (((this.moving && !this.still) || settling || this.flight || turned || this.held) && this.visible && !document.hidden) {
      this.frame = requestAnimationFrame(this.draw);
    }
  };

  /** Brings sizes and places closer to where they should be; true while there is a way to go. */
  private settle(part: number): boolean {
    let busy = false;
    for (const { box, platform } of this.platforms.values()) {
      const rest = platform.height - box.scale.y;
      box.scale.y = Math.abs(rest) < 0.002 ? platform.height : box.scale.y + rest * part;
      box.position.y = box.scale.y / 2;
      busy ||= box.scale.y !== platform.height;
    }
    for (const [name, pod] of this.pods) {
      const { box, to } = pod;
      if (box.position.distanceTo(to) < 0.002) box.position.copy(to);
      else { box.position.lerp(to, part); busy = true; }
      const rest = pod.scale - box.scale.x;
      if (Math.abs(rest) < 0.002) {
        if (pod.leaving) {
          this.scene.remove(box);
          box.material.dispose();
          pod.edges.material.dispose();
          this.pods.delete(name);
          continue;
        }
        box.scale.setScalar(pod.scale);
      } else { box.scale.setScalar(Math.max(0.001, box.scale.x + rest * part)); busy = true; }
    }
    return busy;
  }

  private moveBalls() {
    const place = new THREE.Matrix4();
    const point = new THREE.Vector3();
    const hub = this.picked?.type === 'hub' ? this.picked.id : null;
    let used = 0;
    for (const { pipe, curve, length, phase } of this.pipes.values()) {
      const size = Math.min(0.26, pipe.radius * 0.62);
      // Balls must not melt into a solid line.
      const count = Math.min(dotsFor(pipe.rps), MAX_BALLS, Math.floor(length / (size * 3.2)));
      const near = !hub || pipe.from === hub || pipe.to === hub;
      const color = !near ? this.colors.faded : pipe.health === 'bad' ? this.colors.paper : pipe.health === 'warning' ? this.colors.decline : this.colors.ink;
      for (let i = 0; i < count; i += 1) {
        curve.getPointAt((this.clock * SPEED / length + phase + i / count) % 1, point);
        this.balls.setMatrixAt(used, place.makeScale(size, size, size).setPosition(point));
        this.balls.setColorAt(used, color);
        used += 1;
      }
    }
    this.balls.count = used;
    this.balls.instanceMatrix.needsUpdate = true;
    if (this.balls.instanceColor) this.balls.instanceColor.needsUpdate = true;
  }
}

/** Leaves and enters along the row of hubs; a call to a service in the same row goes straight, or over the ones between. */
function curveBetween(from: Hub, to: Hub, aside: boolean) {
  const a = new THREE.Vector3(from.x, from.y, from.z);
  const b = new THREE.Vector3(to.x, to.y, to.z);
  if (Math.abs(a.x - b.x) > 0.01) {
    const middle = (a.x + b.x) / 2;
    return new THREE.CubicBezierCurve3(a, a.clone().setX(middle), b.clone().setX(middle), b);
  }
  const lift = aside || a.distanceTo(b) > 7 ? 4 : 0;
  return new THREE.CubicBezierCurve3(
    a, a.clone().lerp(b, 0.33).setY(a.y + lift), a.clone().lerp(b, 0.67).setY(a.y + lift), b,
  );
}
