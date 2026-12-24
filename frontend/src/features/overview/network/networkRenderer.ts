import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { TransactionStatus } from '../../../shared/api/types.ts';
import type { Lit, NetAccount, NetFlow, NetOperation, NetPick, NetworkScene } from './networkScene.ts';

// Draws a NetworkScene with three.js. React owns the data and the picked thing;
// this class only keeps the picture in step with them.

const MAX_LABELS = 24;
const DOTS_PER_FLOW = 6;
const BIRTH_SECONDS = 2.2;
const DIM = 0.12;

export interface NetworkHandlers {
  onPick: (pick: NetPick) => void;
  onHover: (pick: NetPick, x: number, y: number) => void;
  onLost: () => void;
}

interface AccountMesh {
  data: NetAccount;
  ball: THREE.Mesh<THREE.SphereGeometry, THREE.MeshStandardMaterial>;
  /** The red edge of an account under suspicion. */
  rim: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null;
  label: CSS2DObject | null;
}
interface FlowLine {
  flow: NetFlow;
  curve: THREE.QuadraticBezierCurve3;
  line: THREE.Mesh<THREE.TubeGeometry, THREE.MeshBasicMaterial>;
  phase: number;
}

export class NetworkRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(42, 1, 0.5, 900);
  private readonly controls: OrbitControls;
  private readonly colors: Record<TransactionStatus | 'back' | 'mark', THREE.Color>;
  private readonly ballGeometry = new THREE.SphereGeometry(1, 40, 28);
  private readonly dotGeometry = new THREE.SphereGeometry(1, 18, 12);
  private readonly accounts = new Map<string, AccountMesh>();
  private flows: FlowLine[] = [];
  private operations: NetOperation[] = [];
  private operationMesh: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null = null;
  private money: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null = null;
  private readonly floor: THREE.GridHelper;
  private readonly marker: THREE.Mesh<THREE.TorusGeometry, THREE.MeshBasicMaterial>;
  private readonly observers: { disconnect: () => void }[] = [];
  private readonly cleanups: (() => void)[] = [];
  private readonly host: HTMLElement;
  private readonly handlers: NetworkHandlers;
  /** Operations that arrived while the picture was open, with the time they were first drawn. */
  private readonly born = new Map<string, number>();
  private known: Set<string> | null = null;
  private shape = '';
  private people = '';
  private lit: Lit | null = null;
  private pick: NetPick = null;
  private flight: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
  private frame = 0;
  private last = 0;
  private clock = 0;
  private visible = true;
  private moving = true;
  private held = false;

  constructor(host: HTMLElement, handlers: NetworkHandlers) {
    this.host = host;
    this.handlers = handlers;
    const css = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string) => new THREE.Color(css.getPropertyValue(name).trim() || fallback);
    this.colors = {
      approved: token('--net-calm', '#111111'), pending: token('--net-calm', '#111111'),
      review: token('--chart-review', '#F08F95'), declined: token('--chart-decline', '#D9000D'),
      back: token('--canvas', '#FFFFFF'), mark: token('--ink', '#111111'),
    };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(this.colors.back);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    this.labels.domElement.className = 'network__labels';
    host.append(canvas, this.labels.domElement);

    this.scene.fog = new THREE.Fog(this.colors.back, 60, 260);
    this.scene.add(new THREE.HemisphereLight('#FFFFFF', '#B8B8B8', 1.7));
    const sun = new THREE.DirectionalLight('#FFFFFF', 2.2);
    sun.position.set(40, 80, 50);
    this.scene.add(sun);

    this.floor = new THREE.GridHelper(420, 70, '#C9C9C9', '#E2E2E2');
    this.floor.position.y = -20;
    this.marker = new THREE.Mesh(new THREE.TorusGeometry(1, 0.045, 8, 64), new THREE.MeshBasicMaterial({ color: this.colors.mark, fog: false }));
    this.marker.visible = false;
    this.scene.add(this.floor, this.marker);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = 0.15;
    this.controls.maxPolarAngle = Math.PI / 2 + 0.05;
    this.controls.minDistance = 10;
    this.controls.maxDistance = 220;
    this.controls.autoRotateSpeed = 0.55;
    this.controls.addEventListener('start', () => { this.held = true; this.flight = null; this.wake(); });
    this.controls.addEventListener('end', () => { this.held = false; this.wake(); });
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
    this.observers.push(size, seen);
    this.resize();
  }

  update(next: NetworkScene) {
    const shape = JSON.stringify([next.accounts, next.flows]);
    if (shape !== this.shape) {
      this.shape = shape;
      this.drawAccounts(next.accounts);
      this.drawFlows(next.flows);
    }
    this.drawOperations(next.operations);
    this.paint();
    // The camera moves by itself only when the accounts change, never under the hand of the viewer.
    const people = next.accounts.map((a) => a.id).sort().join();
    if (people !== this.people) { const first = this.people === ''; this.people = people; this.frameAll(first); }
    this.wake();
  }

  /** Lights up the picked thing and flies to it. */
  show(pick: NetPick, lit: Lit | null, fly: boolean) {
    this.pick = pick;
    this.lit = lit;
    this.paint();
    if (fly) {
      if (lit) this.frameOn([...lit.accounts].map((id) => this.accounts.get(id)!).filter(Boolean), pick);
      else this.frameAll(false);
    }
    this.wake();
  }

  /** Money keeps flowing and the picture keeps turning, or everything stands still. */
  play(on: boolean) {
    this.moving = on;
    this.wake();
  }

  zoom(factor: number) {
    const target = this.flight?.target ?? this.controls.target;
    const offset = (this.flight?.position ?? this.camera.position).clone().sub(target);
    offset.setLength(THREE.MathUtils.clamp(offset.length() * factor, this.controls.minDistance, this.controls.maxDistance));
    this.flight = { target: target.clone(), position: target.clone().add(offset) };
    this.wake();
  }

  turn(angle: number) {
    const target = this.flight?.target ?? this.controls.target;
    const offset = (this.flight?.position ?? this.camera.position).clone().sub(target).applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
    this.flight = { target: target.clone(), position: target.clone().add(offset) };
    this.wake();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.frame = -1;
    this.observers.forEach((o) => o.disconnect());
    this.cleanups.forEach((clean) => clean());
    this.controls.dispose();
    this.clearAccounts();
    this.clearFlows();
    this.clearInstances('operationMesh');
    this.floor.geometry.dispose();
    (this.floor.material as THREE.Material).dispose();
    this.marker.geometry.dispose();
    this.marker.material.dispose();
    this.ballGeometry.dispose();
    this.dotGeometry.dispose();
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
    const at = (event: PointerEvent): NetPick => {
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), this.camera);
      const targets: THREE.Object3D[] = [...this.accounts.values()].map((a) => a.ball);
      if (this.operationMesh) targets.push(this.operationMesh);
      const hit = ray.intersectObjects(targets, false)[0];
      if (!hit) return null;
      if (hit.object === this.operationMesh) return { type: 'operation', id: this.operations[hit.instanceId!].id };
      return { type: 'account', id: hit.object.userData.id as string };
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
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) < 5) this.handlers.onPick(at(e));
    });
    this.listen(canvas, 'pointermove', (event) => {
      const e = event as PointerEvent;
      if (e.buttons || e.pointerType === 'touch') return;
      const found = at(e);
      canvas.style.cursor = found ? 'pointer' : 'grab';
      const box = canvas.getBoundingClientRect();
      this.handlers.onHover(found, e.clientX - box.left, e.clientY - box.top);
    });
    this.listen(canvas, 'pointerleave', () => this.handlers.onHover(null, 0, 0));
  }

  private clearAccounts() {
    for (const { ball, rim, label } of this.accounts.values()) {
      if (label) ball.remove(label);
      this.scene.remove(ball);
      ball.material.dispose();
      if (rim) { this.scene.remove(rim); rim.material.dispose(); }
    }
    this.accounts.clear();
  }

  private drawAccounts(next: NetAccount[]) {
    this.clearAccounts();
    const named = new Set([...next].sort((a, b) => b.operations - a.operations).slice(0, MAX_LABELS).map((a) => a.id));
    for (const data of next) {
      // Declined is solid red; waiting for a decision is white with a red edge.
      const waits = data.status === 'review';
      const color = waits ? this.colors.back : this.colors[data.status];
      const ball = new THREE.Mesh(this.ballGeometry, new THREE.MeshStandardMaterial({
        color, roughness: 0.38, metalness: 0.05, emissive: color, emissiveIntensity: data.status === 'declined' ? 0.35 : 0.06, transparent: true,
      }));
      ball.position.set(data.x, data.y, data.z);
      ball.scale.setScalar(data.radius);
      ball.userData.id = data.id;
      let rim: AccountMesh['rim'] = null;
      if (waits) {
        rim = new THREE.Mesh(this.ballGeometry, new THREE.MeshBasicMaterial({ color: this.colors.declined, side: THREE.BackSide, transparent: true }));
        rim.position.copy(ball.position);
        rim.scale.setScalar(data.radius * 1.14);
        this.scene.add(rim);
      }
      let label: CSS2DObject | null = null;
      if (data.name && named.has(data.id)) {
        // A label is a real button: the picture can be used from the keyboard too.
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'network__label';
        button.textContent = data.name;
        button.addEventListener('click', () => this.handlers.onPick({ type: 'account', id: data.id }));
        label = new CSS2DObject(button);
        label.position.set(0, -1.3, 0);
        label.center.set(0.5, 0);
        ball.add(label);
      }
      this.scene.add(ball);
      this.accounts.set(data.id, { data, ball, rim, label });
    }
    this.floor.position.y = Math.min(-14, ...next.map((a) => a.y - 11));
  }

  private clearFlows() {
    for (const { line } of this.flows) {
      this.scene.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    }
    this.flows = [];
    this.clearInstances('money');
  }

  private clearInstances(which: 'operationMesh' | 'money') {
    const mesh = this[which];
    if (!mesh) return;
    this.scene.remove(mesh);
    mesh.material.dispose();
    mesh.dispose();
    this[which] = null;
  }

  private drawFlows(next: NetFlow[]) {
    this.clearFlows();
    for (const flow of next) {
      const from = this.accounts.get(flow.from)?.ball.position;
      const to = this.accounts.get(flow.to)?.ball.position;
      if (!from || !to) continue;
      // The bend is to one side of the direction of travel, so there and back are two separate arcs.
      const way = to.clone().sub(from);
      const side = new THREE.Vector3(-way.z, 0, way.x).normalize().multiplyScalar(way.length() * 0.14);
      const bend = from.clone().lerp(to, 0.5).add(side);
      bend.y += way.length() * 0.1;
      const curve = new THREE.QuadraticBezierCurve3(from.clone(), bend, to.clone());
      const width = flow.loop ? 0.075 + Math.min(0.09, flow.count * 0.008) : 0.04;
      const line = new THREE.Mesh(
        new THREE.TubeGeometry(curve, 36, width, 6),
        new THREE.MeshBasicMaterial({ color: this.colors[flow.status], transparent: true, depthWrite: false }),
      );
      this.scene.add(line);
      this.flows.push({ flow, curve, line, phase: (this.flows.length * 0.37) % 1 });
    }
    if (!this.flows.length) return;
    this.money = new THREE.InstancedMesh(this.dotGeometry, new THREE.MeshBasicMaterial(), this.flows.length * DOTS_PER_FLOW);
    this.money.frustumCulled = false;
    this.money.count = 0;
    this.scene.add(this.money);
  }

  private drawOperations(next: NetOperation[]) {
    const { known } = this;
    const fresh = known ? next.filter((o) => !known.has(o.id)) : [];
    // Many at once is another period being opened, not live traffic.
    if (fresh.length <= 20) for (const o of fresh) this.born.set(o.id, this.clock);
    const present = new Set(next.map((o) => o.id));
    for (const id of this.born.keys()) if (!present.has(id)) this.born.delete(id);
    this.known = new Set([...(known ?? []), ...next.map((o) => o.id)]);
    this.operations = next;
    if (!this.operationMesh || this.operationMesh.instanceMatrix.count < next.length) {
      this.clearInstances('operationMesh');
      if (!next.length) return;
      this.operationMesh = new THREE.InstancedMesh(this.dotGeometry, new THREE.MeshBasicMaterial(), Math.ceil(next.length * 1.3));
      this.operationMesh.frustumCulled = false;
      this.scene.add(this.operationMesh);
    }
    this.operationMesh.count = next.length;
    const place = new THREE.Matrix4();
    next.forEach((o, i) => this.operationMesh!.setMatrixAt(i, place.makeScale(o.size, o.size, o.size).setPosition(o.x, o.y, o.z)));
    this.operationMesh.instanceMatrix.needsUpdate = true;
    // Raycasting starts from this sphere; it is kept from the first call otherwise.
    this.operationMesh.computeBoundingSphere();
  }

  /** Colours and brightness for what is picked. */
  private paint() {
    const { lit, pick } = this;
    for (const [id, { ball, rim, label }] of this.accounts) {
      const on = !lit || lit.accounts.has(id);
      ball.material.opacity = on ? 1 : DIM;
      ball.material.depthWrite = on;
      if (rim) rim.material.opacity = on ? 1 : DIM;
      if (label) {
        const button = label.element as HTMLButtonElement;
        button.classList.toggle('network__label--dim', !on);
        button.setAttribute('aria-pressed', String(pick?.type === 'account' && pick.id === id));
      }
    }
    for (const { flow, line } of this.flows) {
      const calm = flow.status === 'approved' || flow.status === 'pending';
      line.material.opacity = lit ? (lit.flows.has(flow.id) ? 0.95 : 0.05) : flow.loop ? (calm ? 0.35 : 0.7) : 0.22;
    }
    const color = new THREE.Color();
    const place = new THREE.Matrix4();
    this.operations.forEach((o, i) => {
      const on = !lit || lit.operations.has(o.id);
      const calm = o.status === 'approved' || o.status === 'pending';
      color.copy(this.colors.back).lerp(this.colors[o.status], calm && !lit ? 0.5 : 1);
      this.operationMesh?.setColorAt(i, color);
      // The others all but disappear: pale dots would look like holes in the lit accounts.
      const size = on ? o.size : 0.001;
      this.operationMesh?.setMatrixAt(i, place.makeScale(size, size, size).setPosition(o.x, o.y, o.z));
    });
    if (this.operationMesh?.instanceColor) this.operationMesh.instanceColor.needsUpdate = true;
    if (this.operationMesh) this.operationMesh.instanceMatrix.needsUpdate = true;

    this.marker.visible = false;
    if (pick?.type === 'account') this.mark(this.accounts.get(pick.id)?.data, 1.5);
    if (pick?.type === 'operation') this.mark(this.operations.find((o) => o.id === pick.id), 2.6);
  }

  private mark(at: { x: number; y: number; z: number; radius?: number; size?: number } | undefined, factor: number) {
    if (!at) return;
    this.marker.position.set(at.x, at.y, at.z);
    this.marker.scale.setScalar((at.radius ?? at.size ?? 1) * factor);
    this.marker.visible = true;
  }

  private frameAll(jump: boolean) {
    this.frameOn([...this.accounts.values()], null, jump);
  }

  /** Stands back just far enough to see the given accounts with their operations. */
  private frameOn(shown: AccountMesh[], pick: NetPick, jump = false) {
    if (!shown.length) return;
    const box = new THREE.Box3().setFromPoints(shown.map((a) => a.ball.position));
    const picked = pick?.type === 'operation' ? this.operations.find((o) => o.id === pick.id) : undefined;
    if (picked) box.expandByPoint(new THREE.Vector3(picked.x, picked.y, picked.z));
    const centre = pick?.type === 'account' ? this.accounts.get(pick.id)!.ball.position.clone() : box.getCenter(new THREE.Vector3());
    const away = pick === null
      ? new THREE.Vector3(0.76, 0.85, 0.65).normalize()
      : this.camera.position.clone().sub(this.controls.target).setY(0).normalize().multiplyScalar(0.9).setY(0.55).normalize();
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // On a wide screen text stands at both sides of the picture: leave room for it.
    const tanX = tanY * this.camera.aspect * (this.host.clientWidth > 960 ? 0.8 : 0.92);
    const right = new THREE.Vector3(0, 1, 0).cross(away).normalize();
    const up = away.clone().cross(right);
    const margin = pick === null ? 3.5 : 6;
    const near = pick?.type === 'account' ? shown.filter((a) => a.data.id === pick.id) : shown;
    let distance = this.controls.minDistance;
    for (const { ball } of near) {
      const p = ball.position.clone().sub(centre);
      distance = Math.max(
        distance,
        (Math.abs(p.dot(right)) + margin) / tanX + p.dot(away),
        (Math.abs(p.dot(up)) + margin) / (tanY * 0.8) + p.dot(away),
      );
    }
    if (pick === null) {
      // The whole network keeps turning: it has to fit from every side, not only from this one.
      const out = shown.map(({ ball }) => ball.position.clone().sub(centre));
      const wide = Math.max(...out.map((p) => Math.hypot(p.x, p.z)));
      const high = Math.max(...out.map((p) => Math.abs(p.y)));
      const rise = away.y;
      const flat = Math.sqrt(1 - rise * rise);
      distance = Math.max((wide + margin) / tanX, (wide * rise + high * flat + margin) / (tanY * 0.74) + wide * flat * 0.25);
    }
    distance = Math.min(pick === null ? distance * 0.88 : distance, this.controls.maxDistance);
    const position = centre.clone().addScaledVector(away, distance);
    if (jump) {
      this.flight = null;
      this.controls.target.copy(centre);
      this.camera.position.copy(position);
      this.controls.update();
    } else this.flight = { target: centre, position };
    const fog = this.scene.fog as THREE.Fog;
    if (pick === null) { fog.near = distance * 0.9; fog.far = distance * 2.6; }
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    const before = this.camera.aspect;
    this.camera.aspect = width / height;
    // The middle of the picture is a little left and below the middle of the window: the text is above and to the right.
    if (width > 960) this.camera.setViewOffset(width, height, width * 0.05, -height * 0.05, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (Math.abs(before - this.camera.aspect) > 0.15 && !this.pick) this.frameAll(true);
    this.wake();
  }

  private readonly wake = () => {
    if (this.frame === 0 && this.visible && !document.hidden) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.draw);
    }
  };

  private readonly draw = (now: number) => {
    // Non-zero while drawing: controls.update() below reports changes, which must not ask for a second frame.
    const seconds = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.clock += seconds;
    if (this.flight) {
      const part = 1 - Math.exp(-seconds * 3.2);
      this.controls.target.lerp(this.flight.target, part);
      this.camera.position.lerp(this.flight.position, part);
      if (this.camera.position.distanceTo(this.flight.position) < 0.05) this.flight = null;
    }
    this.controls.autoRotate = this.moving && !this.held && !this.flight;
    const turned = this.controls.update(seconds);
    this.moveMoney();
    const growing = this.growNewcomers();
    this.marker.quaternion.copy(this.camera.quaternion);
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.frame = 0;
    // Nothing moves: nothing is drawn until something changes.
    if ((this.moving || this.flight || turned || growing || this.held) && this.visible && !document.hidden) {
      this.frame = requestAnimationFrame(this.draw);
    }
  };

  private moveMoney() {
    if (!this.money) return;
    const place = new THREE.Matrix4();
    const point = new THREE.Vector3();
    const color = new THREE.Color();
    let used = 0;
    for (const { flow, curve, phase } of this.flows) {
      if (this.lit && !this.lit.flows.has(flow.id)) continue;
      const count = Math.min(DOTS_PER_FLOW, 1 + Math.round(Math.sqrt(flow.count)));
      const size = flow.loop ? 0.26 : 0.17;
      color.copy(this.colors[flow.status]).lerp(this.colors.mark, 0.35);
      for (let i = 0; i < count; i += 1) {
        curve.getPoint((this.clock / 4.5 + phase + i / count) % 1, point);
        this.money.setMatrixAt(used, place.makeScale(size, size, size).setPosition(point));
        this.money.setColorAt(used, color);
        used += 1;
      }
    }
    this.money.count = used;
    this.money.instanceMatrix.needsUpdate = true;
    if (this.money.instanceColor) this.money.instanceColor.needsUpdate = true;
  }

  /** A new operation appears large and settles to its size; true while any is still settling. */
  private growNewcomers(): boolean {
    if (!this.born.size || !this.operationMesh) return false;
    const place = new THREE.Matrix4();
    this.operations.forEach((o, i) => {
      const since = this.born.get(o.id);
      if (since === undefined || (this.lit && !this.lit.operations.has(o.id))) return;
      const part = Math.min(1, (this.clock - since) / BIRTH_SECONDS);
      const size = o.size * (1 + 5 * (1 - part) ** 2);
      this.operationMesh!.setMatrixAt(i, place.makeScale(size, size, size).setPosition(o.x, o.y, o.z));
      if (part === 1) this.born.delete(o.id);
    });
    this.operationMesh.instanceMatrix.needsUpdate = true;
    return this.born.size > 0;
  }
}
