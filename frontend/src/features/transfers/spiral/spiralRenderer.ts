import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import type { TransactionStatus } from '../../../shared/api/types.ts';
import { formatMoney } from '../../../shared/lib/money.ts';
import { selectedGroup, type Selection, type Step, type Tower } from './tour.ts';
import type { TransferGraph } from '../transferGraph.ts';

// Draws the towers with three.js: a post is a person, every transfer of the loop climbs one step
// up to the next post, so money that came back ends right above the place it left from.

const RADIUS = 6;
/** People of the group outside the shown loop stand further out. */
const OUTER = 9.4;
const STEP = 3.1;
const BASE = 1;
const GAP = 25;
const SEGMENTS = 40;
const SIDES = 10;
/** Seconds a transfer needs to climb to the next person. */
const LEG_TIME = 1.5;
const SWAY = 0.3;
const REST = -0.25;
const START = (160 * Math.PI) / 180;

export type Found = { step: Step } | { group: number } | null;
export interface SpiralHandlers {
  onPick: (selection: Selection) => void;
  onHover: (found: Found, x: number, y: number) => void;
  /** The step the money is on while the loop is played, null when it is over. */
  onStep: (step: number | null) => void;
  onLost: () => void;
}

type Solid = THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
interface Leg { tube: Solid; joint: Solid; ghost: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>; label: CSS2DObject; step: Step; curve: THREE.Vector3[] }
interface Post { id: string; bar: Solid; foot: Solid; label: CSS2DObject; inLoop: boolean }
interface Link { line: THREE.Line<THREE.BufferGeometry, THREE.LineBasicMaterial>; from: string; to: string }
interface Built { tower: Tower; centre: THREE.Vector3; height: number; legs: Leg[]; posts: Post[]; links: Link[]; ball: Solid; shell: Solid; title: CSS2DObject }

export class SpiralRenderer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly labels = new CSS2DRenderer();
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(34, 1, 0.5, 900);
  private readonly controls: OrbitControls;
  private readonly colors: Record<'ink' | 'review' | 'decline' | 'back' | 'faded' | 'line', THREE.Color>;
  private readonly sphere = new THREE.SphereGeometry(1, 20, 14);
  private readonly cylinder = new THREE.CylinderGeometry(1, 1, 1, 12);
  private readonly ground = new THREE.GridHelper(420, 70, '#EDEDED', '#EDEDED');
  private readonly handlers: SpiralHandlers;
  private readonly host: HTMLElement;
  private readonly cleanups: (() => void)[] = [];
  private readonly still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  private built: Built[] = [];
  private shape = '';
  private selection: Selection = null;
  private picked: Built | null = null;
  private flight: { target: THREE.Vector3; position: THREE.Vector3 } | null = null;
  /** Seconds since the picked loop started to be drawn; null when it is all there. */
  private story: number | null = null;
  private told: number | null = null;
  private clock = 0;
  private frame = 0;
  private last = 0;
  private visible = true;
  private moving = true;
  private held = false;
  private rest = REST;
  private side = 1;
  /** The part of the picture that no text covers, in pixels from its top. */
  private room = { top: 0, bottom: 0 };

  constructor(host: HTMLElement, handlers: SpiralHandlers) {
    this.host = host;
    this.handlers = handlers;
    const css = getComputedStyle(document.documentElement);
    const token = (name: string, fallback: string) => new THREE.Color(css.getPropertyValue(name).trim() || fallback);
    this.colors = {
      ink: token('--ink', '#111111'), review: token('--chart-review', '#F08F95'), decline: token('--chart-decline', '#D9000D'),
      back: token('--canvas', '#FFFFFF'), faded: token('--line', '#DCDCDC'), line: token('--line-strong', '#B5B5B5'),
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
    // The buttons can wrap to a second line and take more of the picture.
    const head = this.overlay('.network__figures');
    if (head) size.observe(head);
    const seen = new IntersectionObserver(([entry]) => { this.visible = entry.isIntersecting; this.wake(); });
    seen.observe(host);
    this.cleanups.push(() => size.disconnect(), () => seen.disconnect());
    this.resize();
  }

  /** New data or a new selection: rebuilds only what the loops look like, then moves the camera. */
  update(towers: Tower[], graph: TransferGraph, selection: Selection, name: (id: string) => string) {
    const shape = JSON.stringify(towers.map((t) => [t.group.hub, t.others, t.tour.steps, t.links.map((l) => [l.id, l.total, l.status])]));
    const rebuilt = shape !== this.shape;
    const before = this.picked && this.keyOf(this.picked);
    if (rebuilt) { this.shape = shape; this.build(towers, name); }
    const group = selectedGroup(graph, selection);
    this.selection = selection;
    this.picked = (group && this.built.find((b) => b.tower.group.index === group.index)) ?? null;
    const after = this.picked && this.keyOf(this.picked);
    if (before !== after || rebuilt) this.frameAll(rebuilt && !this.camera.userData.placed);
    // Another loop came up: show how the money went round it.
    if (after && before !== after) this.tell();
    else if (!after) this.finish();
    this.paint();
  }

  /** Plays the picked loop from its first transfer. */
  tell() {
    if (!this.picked || this.still) { this.finish(); return; }
    this.story = 0;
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
    this.drop();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.sphere.dispose();
    this.cylinder.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
    this.labels.domElement.remove();
  }

  private keyOf(built: Built) { return `${built.tower.group.hub}:${built.tower.tour.ring.members.join()}`; }

  private finish() {
    this.story = null;
    this.say(null);
    this.wake();
  }

  private say(step: number | null) {
    if (step === this.told) return;
    this.told = step;
    this.handlers.onStep(step);
  }

  private colorOf(status: TransactionStatus) {
    return status === 'declined' ? this.colors.decline : status === 'approved' ? this.colors.ink : this.colors.review;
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
      const legs = this.built.filter((b) => !this.picked || b === this.picked).flatMap((b) => b.legs);
      const tube = ray.intersectObjects(legs.map((l) => l.tube), false)[0];
      if (tube) return { step: legs.find((l) => l.tube === tube.object)!.step };
      const shell = ray.intersectObjects(this.built.map((b) => b.shell), false)[0];
      const built = shell && this.built.find((b) => b.shell === shell.object);
      return built && built !== this.picked ? { group: built.tower.group.index } : null;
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
      if (found && 'group' in found) this.handlers.onPick({ type: 'group', index: found.group });
      else if (found && this.picked) this.handlers.onPick({ type: 'edge', id: found.step.edge });
      else if (found) {
        const built = this.built.find((b) => b.legs.some((l) => l.step === found.step))!;
        this.handlers.onPick({ type: 'group', index: built.tower.group.index });
      }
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

  private drop() {
    for (const { legs, posts, links, ball, shell, title } of this.built) {
      const own = [...legs.flatMap((l) => [l.tube, l.ghost]), ...links.map((l) => l.line)];
      const shared = [...legs.map((l) => l.joint), ...posts.flatMap((p) => [p.bar, p.foot]), ball, shell];
      for (const object of own) object.geometry.dispose();
      for (const object of [...own, ...shared]) { this.scene.remove(object); object.material.dispose(); }
      // Removing a CSS2DObject from the scene also takes its element out of the page.
      this.scene.remove(title, ...legs.map((l) => l.label), ...posts.map((p) => p.label));
    }
    this.built = [];
  }

  private solid(geometry: THREE.BufferGeometry, at: THREE.Vector3, scale: [number, number, number]): Solid {
    const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    mesh.position.copy(at);
    mesh.scale.set(...scale);
    this.scene.add(mesh);
    return mesh;
  }

  private tag(element: HTMLElement, at: THREE.Vector3, centre: [number, number]) {
    const object = new CSS2DObject(element);
    object.position.copy(at);
    object.center.set(...centre);
    this.scene.add(object);
    return object;
  }

  private build(towers: Tower[], name: (id: string) => string) {
    this.drop();
    const button = (className: string, text: string, pick: Selection) => {
      const element = Object.assign(document.createElement('button'), { type: 'button', className, textContent: text });
      element.addEventListener('click', () => this.handlers.onPick(pick));
      return element;
    };
    // Rows of three, so many groups do not become one long line.
    const columns = Math.min(3, towers.length);
    const rows = Math.ceil(towers.length / 3);
    this.built = towers.map((tower, k) => {
      const centre = new THREE.Vector3(((k % 3) - (columns - 1) / 2) * GAP, 0, (Math.floor(k / 3) - (rows - 1) / 2) * GAP * 1.2);
      const { steps } = tower.tour;
      const turn = (2 * Math.PI) / steps.length;
      const height = BASE + STEP * steps.length + 1;
      const spot = (angle: number, radius: number, y: number) => new THREE.Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius).add(centre);
      const largest = Math.max(...steps.map((s) => Number(s.amount)), 1);

      const post = (id: string, angle: number, radius: number, tall: number, inLoop: boolean): Post => {
        const at = spot(angle, radius, 0);
        const label = button('network__label spiral__name', name(id), { type: 'account', id });
        return {
          id, inLoop,
          bar: this.solid(this.cylinder, at.clone().setY(tall / 2), [0.07, tall, 0.07]),
          foot: this.solid(this.cylinder, at.clone().setY(0.06), [0.42, 0.12, 0.42]),
          label: this.tag(label, spot(angle, radius + 0.7, 0), [0.5, 0]),
        };
      };
      const posts = [
        ...steps.map((s, i) => post(s.from, START - turn * i, RADIUS, height, true)),
        ...tower.others.map((id, i) => post(id, START - turn / 2 - ((2 * Math.PI) / tower.others.length) * i, OUTER, 1.2, false)),
      ];

      const legs = steps.map((step, i): Leg => {
        const curve = Array.from({ length: SEGMENTS + 1 }, (_, j) => {
          const along = i + j / SEGMENTS;
          return spot(START - turn * along, RADIUS, BASE + STEP * along);
        });
        const thick = 0.14 + 0.2 * Math.sqrt(Number(step.amount) / largest);
        const tube = this.solid(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(curve), SEGMENTS, thick, SIDES), new THREE.Vector3(), [1, 1, 1]);
        const ghost = new THREE.Line(new THREE.BufferGeometry().setFromPoints(curve), new THREE.LineBasicMaterial({ color: this.colors.line }));
        this.scene.add(ghost);
        const label = Object.assign(document.createElement('span'), { className: 'spiral__sum', textContent: formatMoney(step.amount, step.currency) });
        if (step.status !== 'approved') label.classList.add('spiral__sum--risk');
        return {
          step, curve, tube, ghost,
          joint: this.solid(this.sphere, curve[SEGMENTS], [0.5, 0.5, 0.5]),
          label: this.tag(label, curve[SEGMENTS / 2].clone().add(new THREE.Vector3(0, 0.7, 0)), [0.5, 1]),
        };
      });

      const feet = new Map(posts.map((p) => [p.id, p.foot.position]));
      const links = tower.links.map((link): Link => {
        const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints([feet.get(link.source)!, feet.get(link.target)!]), new THREE.LineBasicMaterial());
        this.scene.add(line);
        return { line, from: link.source, to: link.target };
      });

      const shell = this.solid(this.cylinder, centre.clone().setY(height / 2), [RADIUS + 1.5, height, RADIUS + 1.5]);
      Object.assign(shell.material, { transparent: true, opacity: 0, depthWrite: false });
      const title = button('network__label spiral__title', `${name(tower.group.hub)} и ещё ${tower.group.members.length - 1}`, { type: 'group', index: tower.group.index });
      return {
        tower, centre, height, legs, posts, links, shell,
        ball: this.solid(this.sphere, curveStart(legs), [0.62, 0.62, 0.62]),
        title: this.tag(title, centre.clone().setY(height + 0.8), [0.5, 1]),
      };
    });
  }

  /** Leaves in colour only what has to do with the selection. */
  private paint() {
    const { selection, picked, colors } = this;
    const person = selection?.type === 'account' ? selection.id : null;
    const edge = selection?.type === 'edge' ? selection.id : null;
    // On a phone the names of three groups would lie on top of each other.
    const roomy = this.host.clientWidth > 700;
    for (const built of this.built) {
      const on = !picked || built === picked;
      for (const leg of built.legs) {
        const color = !on || (edge && built.legs.some((l) => l.step.edge === edge) && leg.step.edge !== edge) ? colors.faded : this.colorOf(leg.step.status);
        leg.tube.material.color.copy(color);
        leg.joint.material.color.copy(color);
        leg.label.visible = built === picked;
      }
      for (const post of built.posts) {
        const strong = on && (person ? post.id === person : post.inLoop);
        post.bar.material.color.copy(strong ? colors.ink : on ? colors.line : colors.faded);
        post.foot.material.color.copy(strong ? colors.ink : on ? colors.line : colors.faded);
        const wide = post.id === person ? 1.7 : 1;
        post.bar.scale.x = post.bar.scale.z = 0.07 * wide;
        post.foot.scale.x = post.foot.scale.z = 0.42 * wide;
        post.label.visible = built === picked || roomy;
        post.label.element.classList.toggle('network__label--dim', !on);
        post.label.element.setAttribute('aria-pressed', String(post.id === person));
      }
      for (const link of built.links) {
        const hers = on && person !== null && (link.from === person || link.to === person);
        link.line.material.color.copy(hers ? colors.ink : colors.faded);
      }
      built.title.visible = !picked;
    }
    this.wake();
  }

  /** Puts the money where it is now and draws the picked spiral as far as the money has got. */
  private placeMoney(seconds: number) {
    if (this.moving) this.clock += seconds;
    for (const built of this.built) {
      const count = built.legs.length;
      const mine = built === this.picked;
      let along = (this.clock / LEG_TIME) % (count + 1);
      let drawn = count;
      if (mine && this.story !== null) {
        this.story += seconds;
        along = drawn = Math.min(this.story / LEG_TIME, count);
        this.say(Math.min(Math.floor(drawn), count - 1));
        if (drawn >= count) {
          this.clock = count * LEG_TIME;
          this.finish();
        }
      }
      built.legs.forEach((leg, i) => {
        const part = THREE.MathUtils.clamp(drawn - i, 0, 1);
        leg.tube.geometry.setDrawRange(0, Math.floor(part * SEGMENTS) * SIDES * 6);
        leg.joint.visible = part >= 1;
        leg.ghost.visible = part < 1;
        leg.label.element.style.opacity = part > 0.5 ? '1' : '0';
      });
      const leg = built.legs[Math.min(Math.floor(along), count - 1)];
      const place = Math.min(along - Math.min(Math.floor(along), count - 1), 1) * SEGMENTS;
      const from = leg.curve[Math.floor(place)];
      built.ball.position.copy(from).lerp(leg.curve[Math.min(Math.floor(place) + 1, SEGMENTS)], place % 1);
      built.ball.material.color.copy(!this.picked || mine ? this.colorOf(leg.step.status) : this.colors.faded);
    }
  }

  /** Stands back just far enough to see the picked tower, or all of them. */
  private frameAll(jump: boolean) {
    if (!this.built.length) return;
    const shown = this.picked ? [this.picked] : this.built;
    const width = this.host.clientWidth;
    const wide = width > 960;
    this.rest = REST;
    const rise = this.picked ? 0.34 : 0.26;
    const top = Math.max(...shown.map((b) => b.height));
    const centre = this.picked ? this.picked.centre.clone().setY(top * 0.46) : new THREE.Vector3(0, top * 0.42, 0);
    const away = new THREE.Vector3(Math.sin(this.rest) * Math.cos(rise), Math.sin(rise), Math.cos(this.rest) * Math.cos(rise));
    const right = new THREE.Vector3(0, 1, 0).cross(away).normalize();
    const up = away.clone().cross(right);
    const tanY = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2));
    // On a wide screen the panel stands to the right of the picture: leave room for it.
    const tanX = tanY * this.camera.aspect * (wide ? Math.max(0.46, 1 - 480 / width) : 0.86);
    const tall = wide ? (this.room.bottom - this.room.top) / this.host.clientHeight : 0.85;
    let distance = this.controls.minDistance;
    for (const built of shown) {
      const reach = built.tower.others.length ? OUTER + 0.5 : RADIUS + 1;
      for (const x of [-reach, reach]) for (const y of [0, built.height + (this.picked ? 0 : 2)]) for (const z of [-reach, reach]) {
        const p = new THREE.Vector3(built.centre.x + x, y, built.centre.z + z).sub(centre);
        distance = Math.max(distance, Math.abs(p.dot(right)) / tanX + p.dot(away), Math.abs(p.dot(up)) / (tanY * tall) + p.dot(away));
      }
    }
    distance = Math.min(distance, this.controls.maxDistance);
    const position = centre.clone().addScaledVector(away, distance);
    if (jump || this.still) {
      this.flight = null;
      this.controls.target.copy(centre);
      this.camera.position.copy(position);
      this.camera.userData.placed = true;
      this.controls.update();
    } else this.flight = { target: centre, position };
    const fog = this.scene.fog as THREE.Fog;
    fog.near = distance * 1.4;
    fog.far = distance * 3;
  }

  private overlay(selector: string) { return this.host.closest('.network')?.querySelector(selector) ?? null; }

  /** Where the towers may stand: under the title and its buttons, above the legend. */
  private measure(height: number) {
    const from = this.host.getBoundingClientRect().top;
    const head = this.overlay('.network__figures');
    const foot = this.overlay('.network__foot');
    // The names hang about 24 px above and below the towers.
    const top = head ? head.getBoundingClientRect().bottom - from + 30 : height * 0.28;
    const bottom = foot ? foot.getBoundingClientRect().top - from - 24 : height * 0.9;
    return { top, bottom: Math.max(bottom, top + height * 0.3) };
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.host;
    if (!width || !height) return;
    this.renderer.setSize(width, height);
    this.labels.setSize(width, height);
    const before = this.camera.aspect;
    this.camera.aspect = width / height;
    const room = this.measure(height);
    const moved = width > 960 && Math.abs(room.top - this.room.top) + Math.abs(room.bottom - this.room.bottom) > 8;
    this.room = room;
    // The picture is centred in the free room, and a little to the left: the panel stands on the right.
    if (width > 960) this.camera.setViewOffset(width, height, width * 0.1, height / 2 - (room.top + room.bottom) / 2, width, height);
    else this.camera.clearViewOffset();
    this.camera.updateProjectionMatrix();
    if (moved || Math.abs(before - this.camera.aspect) > 0.15) this.frameAll(true);
    this.paint();
  }

  private readonly wake = () => {
    if (this.frame === 0 && this.visible && !document.hidden) {
      this.last = performance.now();
      this.frame = requestAnimationFrame(this.draw);
    }
  };

  private readonly draw = (now: number) => {
    // Non-zero while drawing: controls.update() below reports changes, which must not ask for a second frame.
    // The time of the first frame can be a little before the moment it was asked for: never go back.
    const seconds = THREE.MathUtils.clamp((now - this.last) / 1000, 0, 0.1);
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
      this.controls.autoRotateSpeed = -this.side * (0.06 + 0.5 * Math.sqrt(Math.max(0, 1 - away * away)));
    }
    const turned = this.controls.update(seconds);
    this.placeMoney(seconds);
    this.renderer.render(this.scene, this.camera);
    this.labels.render(this.scene, this.camera);
    this.frame = 0;
    // Nothing moves: nothing is drawn until something changes.
    if ((this.moving || this.story !== null || this.flight || turned || this.held) && this.visible && !document.hidden) {
      this.frame = requestAnimationFrame(this.draw);
    }
  };
}

const curveStart = (legs: Leg[]) => legs[0].curve[0];
