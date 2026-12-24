import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Policy, TransactionStatus } from '../../../shared/api/types.ts';
import { dayMarks, type Relief, type ReliefCell, type ReliefPick } from './relief.ts';

// Draws a Relief with three.js: clients go into the depth, time goes to the right,
// the height is the risk score. React owns the data and the picked thing.

const STEP = 1.7;
const ROW = 2.3;
const WIDTH = 1.15;
const DEPTH = 1.2;
const HEIGHT = 15;
/** An operation with no score or a zero one still has to be seen, and a row that is not picked lies almost flat. */
const LOW = 0.45;
const FLAT = 0.1;
/** The picture sways this far to each side of where the viewer left it. */
const SWAY = 0.3;

export interface ReliefHandlers {
  onPick: (pick: ReliefPick) => void;
  onHover: (pick: ReliefPick, x: number, y: number) => void;
  onLost: () => void;
}
interface Column { row: number; cell: ReliefCell; full: number; now: number; goal: number }
interface Mark { object: CSS2DObject; at: THREE.Vector3 }

export class ReliefRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);
  private readonly controls: OrbitControls;
  private readonly sun = new THREE.DirectionalLight('#FFFFFF', 2);
  private readonly colors: Record<TransactionStatus | 'back' | 'faded' | 'ink', THREE.Color>;
  private readonly box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  private readonly material = new THREE.MeshStandardMaterial({ roughness: 0.65, metalness: 0 });
  private mesh: THREE.InstancedMesh<THREE.BoxGeometry, THREE.MeshStandardMaterial> | null = null;
  private readonly outline: THREE.LineSegments<THREE.EdgesGeometry, THREE.LineBasicMaterial>;
  private readonly ground: THREE.GridHelper;
  /** Lines of the floor and of the thresholds; drawn anew with the data. */
  private lines: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial>[] = [];
  /** The two frames at the thresholds, one unit deep: they stand around all rows or around the picked one. */
  private levels: THREE.Object3D[] = [];
  private rowMarks: Mark[] = [];
  private dayLabels: Mark[] = [];
  private levelLabels: Mark[] = [];
  private columns: Column[] = [];
  private relief: Relief = { rows: [], steps: [], stepHours: 24 };
  private shape = '';
  private pick: ReliefPick = null;
  private flight: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
  private readonly observers: { disconnect: () => void }[] = [];
  private readonly cleanups: (() => void)[] = [];
  private readonly host: HTMLElement;
  private readonly handlers: ReliefHandlers;
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private frame = 0;
  private last = 0;
  private visible = true;
  private moving = true;
  private held = false;
  private rest = 0;
  private side = 1;

  constructor(host: HTMLElement, handlers: ReliefHandlers) {
    this.host = host;
    this.handlers = handlers;
    const css = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string) => new THREE.Color(css.getPropertyValue(name).trim() || fallback);
    this.colors = {
      approved: token('--net-calm', '#111111'), pending: token('--net-calm', '#111111'),
      review: token('--chart-review', '#F08F95'), declined: token('--chart-decline', '#D9000D'),
      back: token('--canvas', '#FFFFFF'), faded: token('--line', '#DCDCDC'), ink: token('--ink', '#111111'),
    };

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(this.colors.back);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    this.labels.domElement.className = 'network__labels';
    host.append(canvas, this.labels.domElement);

    this.scene.fog = new THREE.Fog(this.colors.back, 60, 260);
    this.scene.add(new THREE.HemisphereLight('#FFFFFF', '#9A9A9A', 1.9));
    this.scene.add(this.sun);
    this.ground = new THREE.GridHelper(420, 70, '#EDEDED', '#EDEDED');
    this.ground.position.y = -0.06;
    this.outline = new THREE.LineSegments(new THREE.EdgesGeometry(this.box), new THREE.LineBasicMaterial({ color: this.colors.ink, fog: false }));
    this.outline.visible = false;
    this.scene.add(this.ground, this.outline);

    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minPolarAngle = 0.05;
    this.controls.maxPolarAngle = 1.5;
    this.controls.minDistance = 14;
    this.controls.maxDistance = 240;
    this.controls.addEventListener('start', () => { this.held = true; this.flight = null; this.wake(); });
    // The picture goes on swaying around the side the viewer has turned it to.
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
    this.observers.push(size, seen);
    this.resize();
  }

  update(next: Relief, policy: Policy | undefined) {
    const { relief } = this;
    // The same column keeps its height when the data is reloaded, a new one grows from the floor.
    const before = new Map(this.columns.map((c) => [`${relief.rows[c.row].id}:${relief.steps[c.cell.step]}`, c.now]));
    this.relief = next;
    const max = policy?.max_score ?? 100;
    this.columns = next.rows.flatMap((row, i) => row.cells.map((cell) => {
      const full = Math.max(LOW, ((cell.score ?? 0) / max) * HEIGHT);
      return { row: i, cell, full, now: before.get(`${row.id}:${next.steps[cell.step]}`) ?? 0, goal: full };
    }));
    if (!this.mesh || this.mesh.instanceMatrix.count < this.columns.length) {
      this.dropMesh();
      this.mesh = new THREE.InstancedMesh(this.box, this.material, Math.max(1, Math.ceil(this.columns.length * 1.3)));
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
    this.mesh.count = this.columns.length;
    // Raycasting starts from this sphere: it has to hold the columns at their full height.
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(this.halfX, this.halfZ, HEIGHT) + 2);

    const shape = JSON.stringify([next.rows.map((r) => [r.id, r.name]), next.steps, policy]);
    if (shape !== this.shape) {
      const first = this.shape === '';
      this.shape = shape;
      this.drawFrame(policy, max);
      this.frameAll(first);
    }
    this.paint();
    this.wake();
  }

  /** Raises the picked row, lays the others down and moves the camera to it. */
  show(pick: ReliefPick, fly: boolean) {
    const before = this.pick?.id;
    this.pick = pick;
    this.paint();
    // Another column of the same row needs no flight.
    if (fly && before !== pick?.id) this.frameAll(false);
    this.wake();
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
    this.observers.forEach((o) => o.disconnect());
    this.cleanups.forEach((clean) => clean());
    this.controls.dispose();
    this.dropMesh();
    this.dropFrame();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.outline.geometry.dispose();
    this.outline.material.dispose();
    this.box.dispose();
    this.material.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private get halfX() { return (this.relief.steps.length * STEP) / 2; }
  private get halfZ() { return (this.relief.rows.length * ROW) / 2; }
  private x(step: number) { return (step + 0.5) * STEP - this.halfX; }
  /** The riskiest client is the farthest one: its high columns do not hide the others. */
  private z(row: number) { return (row + 0.5) * ROW - this.halfZ; }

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
    const floor = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
    const at = (event: PointerEvent): ReliefPick => {
      if (!this.mesh) return null;
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), this.camera);
      const hit = ray.intersectObject(this.mesh, false)[0];
      if (hit) {
        const { row, cell } = this.columns[hit.instanceId!];
        return { id: this.relief.rows[row].id, step: cell.step };
      }
      // Low columns are hard to hit: anywhere on the strip of a client is that client.
      const point = ray.ray.intersectPlane(floor, new THREE.Vector3());
      if (!point || Math.abs(point.x) > this.halfX || Math.abs(point.z) > this.halfZ) return null;
      const row = Math.min(this.relief.rows.length - 1, Math.floor((point.z + this.halfZ) / ROW));
      const step = Math.floor((point.x + this.halfX) / STEP);
      const found = this.relief.rows[row];
      return { id: found.id, step: found.cells.some((c) => c.step === step) ? step : null };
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

  private dropMesh() {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = null;
  }

  private dropFrame() {
    for (const line of this.lines) { this.scene.remove(line); line.geometry.dispose(); line.material.dispose(); }
    for (const { object } of [...this.rowMarks, ...this.dayLabels, ...this.levelLabels]) this.scene.remove(object);
    this.lines = []; this.levels = []; this.rowMarks = []; this.dayLabels = []; this.levelLabels = [];
  }

  /** The strips of the clients, the days and the two thresholds, with their names. */
  private drawFrame(policy: Policy | undefined, max: number) {
    this.dropFrame();
    const { halfX: w, halfZ: d, relief } = this;
    const add = (points: number[], color: THREE.ColorRepresentation) => {
      const geometry = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const line = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ color }));
      this.scene.add(line);
      this.lines.push(line);
      return line;
    };
    const mark = (element: HTMLElement, x: number, y: number, z: number): Mark => {
      const object = new CSS2DObject(element);
      this.scene.add(object);
      return { object, at: new THREE.Vector3(x, y, z) };
    };
    const text = (className: string, content: string) => Object.assign(document.createElement('span'), { className, textContent: content });

    const marks = dayMarks(relief);
    const floor: number[] = [];
    for (let row = 0; row <= relief.rows.length; row += 1) floor.push(-w, 0, row * ROW - d, w, 0, row * ROW - d);
    for (const { step } of marks) floor.push(step * STEP - w, 0, -d, step * STEP - w, 0, d);
    floor.push(w, 0, -d, w, 0, d);
    add(floor, '#BDBDBD');

    this.rowMarks = relief.rows.map((row, i) => {
      // A label is a real button: the picture can be used from the keyboard too.
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'network__label' });
      // A phone shows only the first letter of the surname.
      const cut = row.name.indexOf(' ') + 2;
      button.append(cut > 1 ? row.name.slice(0, cut) : row.name, text('relief__rest', cut > 1 ? row.name.slice(cut) : ''));
      button.addEventListener('click', () => this.handlers.onPick({ id: row.id, step: null }));
      return mark(button, w + 0.5, 0, this.z(i));
    });
    this.dayLabels = marks.map(({ step, label }) => mark(text('relief__day', label), step * STEP - w, 0, d + 0.6));

    if (!policy) return;
    for (const [level, name, color] of [[policy.review_at, 'проверка', this.colors.review], [policy.decline_at, 'отказ', this.colors.declined]] as const) {
      const y = (level / max) * HEIGHT;
      this.levels.push(add([-w, y, -1, w, y, -1, w, y, -1, w, y, 1, w, y, 1, -w, y, 1, -w, y, 1, -w, y, -1], color));
      this.levelLabels.push(mark(text('relief__level', `${name} ${level}`), w, y, d));
    }
  }

  /** Heights and colours for what is picked. */
  private paint() {
    const { mesh, pick, relief } = this;
    if (!mesh) return;
    this.outline.visible = false;
    this.columns.forEach((column, i) => {
      const on = !pick || relief.rows[column.row].id === pick.id;
      column.goal = on ? column.full : FLAT;
      if (this.still) column.now = column.goal;
      mesh.setColorAt(i, on ? this.colors[column.cell.status] : this.colors.faded);
      if (pick && on && column.cell.step === pick.step) this.outline.visible = true;
    });
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    this.rowMarks.forEach(({ object }, i) => {
      object.element.classList.toggle('network__label--dim', Boolean(pick) && relief.rows[i].id !== pick?.id);
      object.element.setAttribute('aria-pressed', String(relief.rows[i].id === pick?.id));
    });
    const { near, far } = this.span();
    for (const level of this.levels) { level.position.z = (near + far) / 2; level.scale.z = (near - far) / 2; }
    this.raise(0);
  }

  /** Where the rows in question begin and end: the picked one or all of them. */
  private span() {
    const row = this.pick ? this.relief.rows.findIndex((r) => r.id === this.pick!.id) : -1;
    return row < 0 ? { one: false, near: this.halfZ, far: -this.halfZ } : { one: true, near: this.z(row) + ROW / 2, far: this.z(row) - ROW / 2 };
  }

  /** Moves the columns towards their heights; true while any is still moving. */
  private raise(seconds: number) {
    const { mesh, pick, relief } = this;
    if (!mesh) return false;
    const part = 1 - Math.exp(-seconds * 5);
    const place = new THREE.Matrix4();
    let growing = false;
    this.columns.forEach((column, i) => {
      column.now += (column.goal - column.now) * part;
      if (Math.abs(column.goal - column.now) < 0.01) column.now = column.goal;
      else growing = true;
      const height = Math.max(column.now, 0.001);
      const x = this.x(column.cell.step);
      const z = this.z(column.row);
      mesh.setMatrixAt(i, place.makeScale(WIDTH, height, DEPTH).setPosition(x, 0, z));
      if (pick && relief.rows[column.row].id === pick.id && column.cell.step === pick.step) {
        this.outline.position.set(x, -0.1, z);
        this.outline.scale.set(WIDTH + 0.35, height + 0.35, DEPTH + 0.35);
      }
    });
    mesh.instanceMatrix.needsUpdate = true;
    return growing;
  }

  /** Stands back just far enough to see everything or, when a client is picked, their row. */
  private frameAll(jump: boolean) {
    if (!this.relief.rows.length) return;
    const { one, near, far } = this.span();
    const centre = new THREE.Vector3(0, HEIGHT * (one ? 0.4 : 0.2), (near + far) / 2);
    this.rest = one ? 0.25 : 0.55;
    const rise = one ? 0.36 : 0.62;
    const away = new THREE.Vector3(Math.sin(this.rest) * Math.cos(rise), Math.sin(rise), Math.cos(this.rest) * Math.cos(rise));
    const right = new THREE.Vector3(0, 1, 0).cross(away).normalize();
    const up = away.clone().cross(right);
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    const width = this.host.clientWidth;
    const wide = width > 960;
    // On a wide screen text stands at both sides of the picture, on a phone only the names: leave room for them.
    const tanX = tanY * this.camera.aspect * (wide ? Math.max(0.42, 1 - (one ? 680 : 520) / width) : 0.64);
    let distance = this.controls.minDistance;
    for (const x of [-this.halfX, this.halfX]) for (const y of [0, HEIGHT]) for (const z of [far, near]) {
      const p = new THREE.Vector3(x, y, z).sub(centre);
      distance = Math.max(distance, Math.abs(p.dot(right)) / tanX + p.dot(away), Math.abs(p.dot(up)) / (tanY * (wide ? 0.78 : 0.85)) + p.dot(away));
    }
    distance = Math.min(distance, this.controls.maxDistance);
    const position = centre.clone().addScaledVector(away, distance);
    if (jump || this.still) {
      this.flight = null;
      this.controls.target.copy(centre);
      this.camera.position.copy(position);
      this.controls.update();
    } else this.flight = { target: centre, position };
    const fog = this.scene.fog as THREE.Fog;
    fog.near = distance * 1.3;
    fog.far = distance * 3;
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    const before = this.camera.aspect;
    this.camera.aspect = width / height;
    // The middle of the picture is a little left and below the middle of the window: the text is above and to the right.
    if (width > 960) this.camera.setViewOffset(width, height, width * 0.06, -height * 0.025, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (Math.abs(before - this.camera.aspect) > 0.15) this.frameAll(true);
    this.wake();
  }

  /** Names stand at the side of the floor that is nearer to the viewer, thresholds at the other one. */
  private placeMarks() {
    const { x, z } = this.camera.position;
    const front = z >= this.controls.target.z ? 1 : -1;
    const beside = x >= this.controls.target.x ? 1 : -1;
    // Whether that side is on the right of the screen.
    const onRight = beside * front > 0;
    const width = this.host.clientWidth;
    const toScreen = (p: THREE.Vector3) => { const v = p.clone().project(this.camera); return { x: (v.x * width) / 2, y: (v.y * this.host.clientHeight) / 2 }; };
    /** Shows only as many labels as fit without lying on each other. */
    const thin = (marks: Mark[], labelWidth: number, keep: number) => {
      if (marks.length < 2) return;
      const a = toScreen(marks[0].at);
      const b = toScreen(marks[marks.length - 1].at);
      const n = marks.length - 1;
      const every = Math.ceil(Math.min((labelWidth * n) / Math.max(1, Math.abs(a.x - b.x)), (17 * n) / Math.max(1, Math.abs(a.y - b.y))) || 1);
      marks.forEach(({ object }, i) => { object.visible = i === keep || (i % every === 0 && (keep < 0 || Math.abs(i - keep) >= every)); });
    };
    const { near, far } = this.span();
    for (const { object, at } of this.rowMarks) {
      at.x = beside * (this.halfX + 0.5);
      object.position.copy(at);
      object.center.set(onRight ? 0 : 1, 0.5);
    }
    for (const { object, at } of this.dayLabels) {
      at.z = front > 0 ? near + 0.3 : far - 0.3;
      object.position.copy(at);
      object.center.set(front > 0 ? 0 : 1, 0);
    }
    for (const { object, at } of this.levelLabels) {
      at.set(-beside * this.halfX, at.y, front > 0 ? near : far);
      object.position.copy(at);
      object.center.set(onRight ? 1 : 0, 0.5);
    }
    thin(this.rowMarks, 120, this.relief.rows.findIndex((row) => row.id === this.pick?.id));
    thin(this.dayLabels, 58, -1);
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
    if (this.flight) {
      const part = this.still ? 1 : 1 - Math.exp(-seconds * 3.2);
      this.controls.target.lerp(this.flight.target, part);
      this.camera.position.lerp(this.flight.position, part);
      if (this.camera.position.distanceTo(this.flight.position) < 0.05) this.flight = null;
    }
    this.controls.autoRotate = this.moving && !this.held && !this.flight;
    if (this.controls.autoRotate) {
      const turned = this.controls.getAzimuthalAngle() - this.rest;
      const away = Math.atan2(Math.sin(turned), Math.cos(turned)) / SWAY;
      if (Math.abs(away) >= 1) this.side = -Math.sign(away);
      // Slower towards the ends; a positive speed makes the angle smaller.
      this.controls.autoRotateSpeed = -this.side * (0.08 + 0.42 * Math.sqrt(Math.max(0, 1 - away * away)));
    }
    const turned = this.controls.update(seconds);
    const growing = this.raise(seconds);
    this.camera.updateMatrixWorld();
    // The light turns with the viewer, so the colours read the same from every side.
    const side = this.controls.getAzimuthalAngle() - 1.1;
    this.sun.position.set(Math.sin(side) * 54, 60, Math.cos(side) * 54);
    this.placeMarks();
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.frame = 0;
    // Nothing moves: nothing is drawn until something changes.
    if ((this.moving || this.flight || turned || growing || this.held) && this.visible && !document.hidden) {
      this.frame = requestAnimationFrame(this.draw);
    }
  };
}
