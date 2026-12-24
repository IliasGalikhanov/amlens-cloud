import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { Policy } from '../../../shared/api/types.ts';
import { isPicked, scoreAt, type Flight, type Flow, type GatePick } from './flow.ts';

// Draws a Flow with three.js: operations fly to the right through the gates of the rules,
// the height is the score they have gathered. React owns the data and the picked thing.

const GAP = 7;
/** The way before the first gate and after the last one. */
const LEAD = 5;
const WIDTH = 13;
const HEIGHT = 11;
const BAR = 0.16;
const BALL = 0.24;
/** Seconds an operation needs for the whole way. */
const TRIP = 26;
const SWAY = 0.12;
const REST = -0.62;

export type Found = { flight: Flight } | { gate: number } | null;
export interface GatesHandlers {
  onPick: (pick: GatePick) => void;
  onHover: (found: Found, x: number, y: number) => void;
  onLost: () => void;
}
interface GateParts { bars: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>[]; pane: THREE.Mesh<THREE.PlaneGeometry, THREE.MeshBasicMaterial>; label: CSS2DObject }

export class GatesRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);
  private readonly controls: OrbitControls;
  private readonly colors: Record<'ink' | 'review' | 'decline' | 'back' | 'faded' | 'off', THREE.Color>;
  private readonly ball = new THREE.SphereGeometry(1, 14, 10);
  private readonly ballMaterial = new THREE.MeshBasicMaterial();
  private readonly box = new THREE.BoxGeometry(1, 1, 1);
  private readonly ground = new THREE.GridHelper(420, 70, '#EDEDED', '#EDEDED');
  private mesh: THREE.InstancedMesh<THREE.SphereGeometry, THREE.MeshBasicMaterial> | null = null;
  private trails: THREE.LineSegments<THREE.BufferGeometry, THREE.LineBasicMaterial> | null = null;
  private gates: GateParts[] = [];
  /** Threshold frames and their names, drawn anew with the gates. */
  private marks: THREE.Object3D[] = [];
  private flow: Flow = { gates: [], flights: [], routes: [], outcomes: { approve: 0, review: 0, decline: 0 }, hidden: 0 };
  private policy: Policy = { review_at: 40, decline_at: 80, max_score: 100 };
  private shape = '';
  private pick: GatePick = null;
  private hovered = -1;
  private flight: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
  private readonly cleanups: (() => void)[] = [];
  private readonly host: HTMLElement;
  private readonly handlers: GatesHandlers;
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private frame = 0;
  private last = 0;
  private clock = 0;
  private visible = true;
  private moving = true;
  private held = false;
  private rest = REST;
  private side = 1;

  constructor(host: HTMLElement, handlers: GatesHandlers) {
    this.host = host;
    this.handlers = handlers;
    const css = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string) => new THREE.Color(css.getPropertyValue(name).trim() || fallback);
    this.colors = {
      ink: token('--ink', '#111111'), review: token('--chart-review', '#F08F95'), decline: token('--chart-decline', '#D9000D'),
      back: token('--canvas', '#FFFFFF'), faded: token('--line', '#DCDCDC'), off: token('--line-strong', '#B5B5B5'),
    };
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setClearColor(this.colors.back);
    const canvas = this.renderer.domElement;
    canvas.setAttribute('aria-hidden', 'true');
    this.labels.domElement.className = 'network__labels';
    host.append(canvas, this.labels.domElement);
    this.scene.fog = new THREE.Fog(this.colors.back, 60, 260);
    this.ground.position.y = -0.05;
    this.scene.add(this.ground);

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

  update(flow: Flow, policy: Policy | undefined) {
    this.flow = flow;
    if (policy) this.policy = policy;
    if (!this.mesh || this.mesh.instanceMatrix.count < flow.flights.length) {
      this.dropMesh();
      this.mesh = new THREE.InstancedMesh(this.ball, this.ballMaterial, Math.max(1, Math.ceil(flow.flights.length * 1.3)));
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
    this.mesh.count = flow.flights.length;
    // Raycasting starts from this sphere: it has to hold the whole way.
    this.mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(), Math.hypot(this.half, WIDTH, HEIGHT) + 2);
    const shape = JSON.stringify([flow.gates, flow.outcomes, this.policy]);
    if (shape !== this.shape) {
      const first = this.shape === '';
      const before = this.gates.length;
      this.shape = shape;
      this.drawGates();
      if (first || before !== flow.gates.length) this.frameAll(first);
    }
    this.show(this.pick);
  }

  /** Leaves in colour only what has to do with the pick. */
  show(pick: GatePick) {
    this.pick = pick;
    const route = pick && 'route' in pick ? this.flow.routes.find((r) => r.key === pick.route) : null;
    this.gates.forEach((parts, i) => {
      const gate = this.flow.gates[i];
      const picked = Boolean(pick && 'gate' in pick && pick.gate === gate.id);
      const on = !pick || picked || Boolean(route?.gates.includes(i));
      for (const bar of parts.bars) bar.material.color.copy(!on ? this.colors.faded : gate.state === 'on' ? this.colors.ink : this.colors.off);
      parts.label.element.classList.toggle('network__label--dim', !on);
      parts.label.element.setAttribute('aria-pressed', String(picked));
    });
    this.shadePanes();
    this.drawTrails();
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
    this.cleanups.forEach((clean) => clean());
    this.controls.dispose();
    this.dropMesh();
    this.dropGates();
    this.dropTrails();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.ball.dispose();
    this.box.dispose();
    this.ballMaterial.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private get half() { return ((this.flow.gates.length - 1) * GAP) / 2 + LEAD; }
  /** The place along the way, measured in gates, as a coordinate. */
  private x(along: number) { return along * GAP + LEAD - this.half; }
  private y(score: number) { return BALL + (score / this.policy.max_score) * (HEIGHT - 2 * BALL); }
  private z(flight: Flight) { return (0.5 - flight.lane) * (WIDTH - 1.6); }
  private colorOf(score: number) {
    return score >= this.policy.decline_at ? this.colors.decline : score >= this.policy.review_at ? this.colors.review : this.colors.ink;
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
    const at = (event: PointerEvent): Found => {
      if (!this.mesh) return null;
      const box = canvas.getBoundingClientRect();
      ray.setFromCamera(new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2), this.camera);
      const hit = ray.intersectObject(this.mesh, false).find((h) => this.shown(h.instanceId!));
      if (hit) return { flight: this.flow.flights[hit.instanceId!] };
      const pane = ray.intersectObjects(this.gates.map((g) => g.pane), false)[0];
      return pane ? { gate: this.gates.findIndex((g) => g.pane === pane.object) } : null;
    };
    const hover = (gate: number) => {
      if (gate === this.hovered) return;
      this.hovered = gate;
      this.shadePanes();
      this.wake();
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
      const found = at(e);
      if (found && 'flight' in found) this.handlers.onPick(found.flight.route ? { route: found.flight.route } : null);
      else this.handlers.onPick(found ? { gate: this.flow.gates[found.gate].id } : null);
    });
    this.listen(canvas, 'pointermove', (event) => {
      const e = event as PointerEvent;
      if (e.buttons || e.pointerType === 'touch') return;
      const found = at(e);
      canvas.style.cursor = found ? 'pointer' : 'grab';
      hover(found && 'gate' in found ? found.gate : -1);
      const box = canvas.getBoundingClientRect();
      this.handlers.onHover(found, e.clientX - box.left, e.clientY - box.top);
    });
    this.listen(canvas, 'pointerleave', () => { hover(-1); this.handlers.onHover(null, 0, 0); });
  }

  private shown(index: number) { return isPicked(this.flow.flights[index], this.flow.gates, this.pick); }

  private shadePanes() {
    this.gates.forEach(({ pane }, i) => {
      const picked = this.pick && 'gate' in this.pick && this.pick.gate === this.flow.gates[i].id;
      pane.material.opacity = picked ? 0.13 : i === this.hovered ? 0.09 : 0.025;
    });
  }

  private dropMesh() {
    if (!this.mesh) return;
    this.scene.remove(this.mesh);
    this.mesh.dispose();
    this.mesh = null;
  }

  private dropTrails() {
    if (!this.trails) return;
    this.scene.remove(this.trails);
    this.trails.geometry.dispose();
    this.trails.material.dispose();
    this.trails = null;
  }

  private dropGates() {
    for (const { bars, pane } of this.gates) {
      for (const bar of bars) { this.scene.remove(bar); bar.material.dispose(); }
      this.scene.remove(pane);
      pane.geometry.dispose();
      pane.material.dispose();
    }
    for (const mark of this.marks) {
      this.scene.remove(mark);
      if (mark instanceof THREE.LineSegments) { mark.geometry.dispose(); (mark.material as THREE.Material).dispose(); }
    }
    this.gates = [];
    this.marks = [];
  }

  private drawGates() {
    this.dropGates();
    const { flow, policy, half } = this;
    const mark = (element: HTMLElement, x: number, y: number, z: number, centre: [number, number]) => {
      const object = new CSS2DObject(element);
      object.position.set(x, y, z);
      object.center.set(...centre);
      this.scene.add(object);
      this.marks.push(object);
      return object;
    };
    const text = (className: string, content: string) => Object.assign(document.createElement('span'), { className, textContent: content });

    this.gates = flow.gates.map((gate, i) => {
      const x = this.x(i);
      const bars = ([[HEIGHT / 2, -WIDTH / 2, HEIGHT, BAR], [HEIGHT / 2, WIDTH / 2, HEIGHT, BAR], [HEIGHT, 0, BAR, WIDTH + BAR]] as const).map(([y, z, tall, deep]) => {
        const bar = new THREE.Mesh(this.box, new THREE.MeshBasicMaterial());
        bar.position.set(x, y, z);
        bar.scale.set(BAR, tall, deep);
        this.scene.add(bar);
        return bar;
      });
      const pane = new THREE.Mesh(
        new THREE.PlaneGeometry(WIDTH, HEIGHT).rotateY(Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: this.colors.ink, transparent: true, opacity: 0.025, side: THREE.DoubleSide, depthWrite: false }),
      );
      pane.position.set(x, HEIGHT / 2, 0);
      this.scene.add(pane);
      // A label is a real button: the picture can be used from the keyboard too.
      const label = Object.assign(document.createElement('button'), { type: 'button', className: 'network__label gates__label' });
      label.append(text('gates__name', gate.name), text('gates__score', gate.state === 'on' ? `+${gate.score}` : gate.state === 'off' ? 'выключено' : 'удалено'));
      label.addEventListener('click', () => this.handlers.onPick({ gate: gate.id }));
      return { bars, pane, label: mark(label, x, 0, WIDTH / 2, [0.5, 0]) };
    });

    for (const [level, color] of [[policy.review_at, this.colors.review], [policy.decline_at, this.colors.decline]] as const) {
      const y = this.y(level);
      const w = WIDTH / 2;
      const points = [-half, y, -w, half, y, -w, half, y, -w, half, y, w, half, y, w, -half, y, w, -half, y, w, -half, y, -w];
      const line = new THREE.LineSegments(
        new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(points, 3)), new THREE.LineBasicMaterial({ color }));
      this.scene.add(line);
      this.marks.push(line);
    }
    const { approve, review, decline } = flow.outcomes;
    const middle = (from: number, to: number) => this.y((from + to) / 2);
    for (const [name, count, y, kind] of [
      ['отказ', decline, middle(policy.decline_at, policy.max_score), 'decline'],
      ['проверка', review, middle(policy.review_at, policy.decline_at), 'review'],
      ['одобрено', approve, middle(0, policy.review_at), 'approve'],
    ] as const) {
      const label = text(`gates__outcome gates__outcome--${kind}`, '');
      label.append(text('gates__count', count.toLocaleString('ru-RU')), ` ${name}`);
      mark(label, half + 0.8, y, WIDTH / 4, [0, 0.5]);
    }
  }

  /** The way of every operation that fired something: together they show where the score comes from. */
  private drawTrails() {
    this.dropTrails();
    const points: number[] = [];
    const shades: number[] = [];
    const shade = new THREE.Color();
    const end = this.flow.gates.length - 1 + LEAD / GAP;
    const stops: number[] = [-LEAD / GAP];
    this.flow.gates.forEach((_, i) => { for (let k = 0; k <= 6; k += 1) stops.push(i + (k / 6) * 0.3); });
    stops.push(end);
    for (const flight of this.flow.flights) {
      if (!flight.rises.length || !isPicked(flight, this.flow.gates, this.pick)) continue;
      const z = this.z(flight);
      for (let i = 1; i < stops.length; i += 1) {
        const from = scoreAt(flight.rises, stops[i - 1]);
        const to = scoreAt(flight.rises, stops[i]);
        // Under the balls, so they roll on the ribbon and are not cut by it.
        points.push(this.x(stops[i - 1]), this.y(from) - BALL, z, this.x(stops[i]), this.y(to) - BALL, z);
        // Without a pick the lines stay behind the balls.
        const color = this.colorOf(to);
        shade.copy(color).lerp(this.colors.back, this.pick ? 0.3 : color === this.colors.ink ? 0.8 : 0.6);
        shades.push(shade.r, shade.g, shade.b, shade.r, shade.g, shade.b);
      }
    }
    if (!points.length) return;
    const geometry = new THREE.BufferGeometry()
      .setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
      .setAttribute('color', new THREE.Float32BufferAttribute(shades, 3));
    this.trails = new THREE.LineSegments(geometry, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.scene.add(this.trails);
  }

  /** Puts every ball where it is now. */
  private placeBalls() {
    const { mesh, flow } = this;
    if (!mesh) return;
    const place = new THREE.Matrix4();
    const length = flow.gates.length - 1 + (2 * LEAD) / GAP;
    flow.flights.forEach((flight, i) => {
      // The golden ratio spreads the starts evenly, whatever the number of operations.
      const part = (this.clock / TRIP + i * 0.618034) % 1;
      const along = part * length - LEAD / GAP;
      const score = scoreAt(flight.rises, along);
      const on = this.shown(i);
      // Balls grow at the start and shrink at the end instead of popping.
      const size = BALL * Math.min(1, part * 30, (1 - part) * 30) * (on ? (flight.rises.length ? 1.15 : 0.8) : 0.5);
      mesh.setMatrixAt(i, place.makeScale(size, size, size).setPosition(this.x(along), this.y(score), this.z(flight)));
      mesh.setColorAt(i, on ? this.colorOf(score) : this.colors.faded);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }

  /** Stands back just far enough to see the whole way. */
  private frameAll(jump: boolean) {
    if (!this.flow.gates.length) return;
    const width = this.host.clientWidth;
    const wide = width > 960;
    this.rest = REST;
    const rise = 0.34;
    const centre = new THREE.Vector3(0, HEIGHT * 0.42, 0);
    const away = new THREE.Vector3(Math.sin(this.rest) * Math.cos(rise), Math.sin(rise), Math.cos(this.rest) * Math.cos(rise));
    const right = new THREE.Vector3(0, 1, 0).cross(away).normalize();
    const up = away.clone().cross(right);
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // On a wide screen the panel stands to the right of the picture: leave room for it.
    const tanX = tanY * this.camera.aspect * (wide ? Math.max(0.46, 1 - 500 / width) : 0.86);
    let distance = this.controls.minDistance;
    for (const x of [-this.half, this.half]) for (const y of [0, HEIGHT]) for (const z of [-WIDTH / 2, WIDTH / 2]) {
      const p = new THREE.Vector3(x, y, z).sub(centre);
      distance = Math.max(distance, Math.abs(p.dot(right)) / tanX + p.dot(away), Math.abs(p.dot(up)) / (tanY * (wide ? 0.66 : 0.85)) + p.dot(away));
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
    fog.near = distance * 1.4;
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
    if (width > 960) this.camera.setViewOffset(width, height, width * 0.13, -height * 0.07, width, height);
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
    // Non-zero while drawing: controls.update() below reports changes, which must not ask for a second frame.
    const seconds = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    if (this.moving) this.clock += seconds;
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
      this.controls.autoRotateSpeed = -this.side * (0.06 + 0.3 * Math.sqrt(Math.max(0, 1 - away * away)));
    }
    const turned = this.controls.update(seconds);
    this.placeBalls();
    // The names stand at the feet of the gates on the side nearer to the viewer, where nothing flies.
    const near = this.camera.position.z >= this.controls.target.z ? 1 : -1;
    for (const { label } of this.gates) label.position.z = (near * WIDTH) / 2 + near * 0.4;
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.frame = 0;
    // Nothing moves: nothing is drawn until something changes.
    if ((this.moving || this.flight || turned || this.held) && this.visible && !document.hidden) {
      this.frame = requestAnimationFrame(this.draw);
    }
  };
}
