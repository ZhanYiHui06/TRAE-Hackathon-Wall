import type { PublicParticipant, PublicTeam } from '../types';

/**
 * WWDC Horizon Developer Planet — exact 3D pinhole camera & planetary horizon projection in Canvas 2D.
 *
 * A real 3D camera flies just above the northern hemisphere of a unit sphere, looking gently down
 * across a sweeping curved planetary horizon bathed in electric cyan → TRAE-emerald atmospheric light.
 * Hundreds of 3D Pixar/Memoji-style developers behind TRAE-logo laptops (`/dev-avatars.webp`, 6×3 atlas)
 * populate the curved dome from monumental foreground builders all the way back to distant horizon rows.
 */

export type UniverseOptions = {
  mode: 'interactive' | 'screen';
  onSelect?: (id: string | null) => void;
  onArrive?: (p: PublicParticipant) => void;
  meLabel?: string;
};

type Node = {
  id: string;
  p: PublicParticipant;
  slot: number;
  avatarIdx: number;
  born: number;
  ignite: boolean;
  phase: number;
  sx: number; sy: number; depth: number; size: number; vis: number;
  dim: number;
  la: number;
  label: HTMLCanvasElement | null;
  labelKey: string;
};

type Pair = { aId: string; bId: string; drawn: boolean; ctrl: [number, number, number]; phase: number };
type Pulse = { dir: [number, number, number]; t0: number; warm: boolean };

const TAU = Math.PI * 2;
const GREEN = '50,240,140';
const WHITE = '250,250,250';
const CYAN = '96,210,255';

const ATLAS_URL = '/dev-avatars.webp';
const ATLAS_COLS = 6;
const ATLAS_ROWS = 3;
const ATLAS_COUNT = ATLAS_COLS * ATLAS_ROWS; // 18 distinct 3D avatars
const ATLAS_TILE = 224;

const SLOT_COUNT = 340;      // dense Fibonacci dome so the horizon teems like WWDC
const IGNITE_MS = 1200;

export function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}
function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
const easeOutBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/** Fibonacci spherical dome covering the upper hemisphere (`y` from 0.12 to 0.994). */
function fibDome(n: number): Float32Array {
  const out = new Float32Array(n * 3);
  const ga = Math.PI * (3 - Math.sqrt(5));
  const yMin = 0.12, yMax = 0.994;
  for (let i = 0; i < n; i++) {
    const u = (i + 0.5) / n;
    const y = yMax - u * (yMax - yMin);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = ga * i;
    out[i * 3] = Math.cos(th) * r;
    out[i * 3 + 1] = y;
    out[i * 3 + 2] = Math.sin(th) * r;
  }
  return out;
}

function paintGlow([r, g, b]: [number, number, number]): HTMLCanvasElement {
  const S = 48, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.96)');
  gr.addColorStop(0.14, `rgba(${r},${g},${b},0.88)`);
  gr.addColorStop(0.45, `rgba(${r},${g},${b},0.22)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, S, S);
  return c;
}

function makeLabel(text: string, px: number, dpr: number, color: string, accent: boolean): HTMLCanvasElement {
  const font = `${accent ? 650 : 550} ${px}px "PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",system-ui,sans-serif`;
  const m = document.createElement('canvas').getContext('2d')!;
  m.font = font;
  const tw = Math.ceil(m.measureText(text).width);
  const padX = Math.ceil(px * 0.72);
  const w = tw + padX * 2, h = Math.ceil(px * 1.85);
  const c = document.createElement('canvas');
  c.width = Math.ceil(w * dpr) + 2;
  c.height = Math.ceil(h * dpr) + 2;
  const g = c.getContext('2d')!;
  g.scale(dpr, dpr);
  g.translate(1 / dpr, 1 / dpr);
  const r = h / 2;
  g.beginPath();
  g.moveTo(r, 0.5); g.lineTo(w - r, 0.5);
  g.arc(w - r, r, r - 0.5, -Math.PI / 2, Math.PI / 2);
  g.lineTo(r, h - 0.5);
  g.arc(r, r, r - 0.5, Math.PI / 2, Math.PI * 1.5);
  g.closePath();
  g.fillStyle = accent ? 'rgba(6, 22, 15, 0.94)' : 'rgba(6, 9, 16, 0.86)';
  g.fill();
  g.strokeStyle = accent ? `rgba(${GREEN},0.7)` : 'rgba(255,255,255,0.18)';
  g.lineWidth = 1;
  g.stroke();
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2 + 0.5);
  return c;
}

export class UniverseEngine {
  private canvas: HTMLCanvasElement;
  private stars: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D;
  private opts: UniverseOptions;
  private nodes = new Map<string, Node>();
  private order: Node[] = [];
  private pairs: Pair[] = [];
  private meId: string | null = null;
  private selected: string | null = null;
  private matches: Set<string> | null = null;

  private W = 1; private H = 1; private dpr = 1;
  // Camera orbits around Y-axis (`yaw`); `elev` adjusts downward look pitch; `zoom` scales focal length
  private cam = { yaw: 0.4, elev: 0.29, zoom: 1 };
  private tgt = { yaw: 0.4, elev: 0.29, zoom: 1 };
  private defElev = 0.29;
  private raf = 0;
  private last = 0;
  private t = 0;
  private dirty = true;
  private reduced: boolean;
  private loaded = false;
  private userAt = 0;
  private destroyed = false;
  private ro: ResizeObserver;
  private mq: MediaQueryList;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { startX: number; startY: number; moved: boolean; t0: number; pinchD: number; vx: number; vy: number; lt: number } | null = null;
  private pulses: Pulse[] = [];

  private slotDirs = fibDome(SLOT_COUNT);
  private ambientMeta: { avatarIdx: number; phase: number }[] = [];
  private atlas: HTMLImageElement | null = null;
  private atlasReady = false;
  private twinkle: { x: number; y: number; r: number; ph: number; sp: number; green: boolean }[] = [];
  private glowGreen = paintGlow([50, 240, 140]);
  private glowCyan = paintGlow([125, 211, 252]);

  constructor(canvas: HTMLCanvasElement, stars: HTMLCanvasElement | null, opts: UniverseOptions) {
    this.canvas = canvas;
    this.stars = stars;
    this.opts = opts;
    this.ctx = canvas.getContext('2d')!;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.mq.matches;
    this.mq.addEventListener?.('change', this.onMotionPref);

    const ar = rng(20261128);
    for (let i = 0; i < SLOT_COUNT; i++) {
      this.ambientMeta.push({
        avatarIdx: Math.floor(ar() * ATLAS_COUNT),
        phase: ar() * TAU,
      });
    }

    const img = new Image();
    img.decoding = 'async';
    img.onload = () => { this.atlas = img; this.atlasReady = true; this.dirty = true; };
    img.src = ATLAS_URL;

    this.defElev = opts.mode === 'screen' ? 0.28 : 0.30;
    this.cam.elev = this.tgt.elev = this.defElev;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();
    document.addEventListener('visibilitychange', this.onVisibility);
    if (opts.mode === 'interactive') {
      canvas.addEventListener('pointerdown', this.onDown);
      canvas.addEventListener('pointermove', this.onMove);
      canvas.addEventListener('pointerup', this.onUp);
      canvas.addEventListener('pointercancel', this.onUp);
      canvas.addEventListener('wheel', this.onWheel, { passive: false });
    }
    this.start();
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.mq.removeEventListener?.('change', this.onMotionPref);
    document.removeEventListener('visibilitychange', this.onVisibility);
    const c = this.canvas;
    c.removeEventListener('pointerdown', this.onDown);
    c.removeEventListener('pointermove', this.onMove);
    c.removeEventListener('pointerup', this.onUp);
    c.removeEventListener('pointercancel', this.onUp);
    c.removeEventListener('wheel', this.onWheel);
  }

  /* ───────── data ───────── */

  setData(people: PublicParticipant[], teams: PublicTeam[], meId: string | null) {
    const now = performance.now();
    const sorted = [...people].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    const seen = new Set<string>();
    const first = !this.loaded;
    this.meId = meId;

    const taken = new Uint8Array(SLOT_COUNT);
    for (const p of sorted) { const n = this.nodes.get(p.id); if (n && n.slot >= 0) taken[n.slot] = 1; }

    // Place real builders across the prime mid-to-foreground latitude belt (`slots 70..275`)
    const minSlot = 70, maxSlot = 275, spanSlot = maxSlot - minSlot;
    sorted.forEach((p, i) => {
      seen.add(p.id);
      let n = this.nodes.get(p.id);
      let isNew = false;
      if (!n) {
        const h = hash32(p.id);
        n = {
          id: p.id, p, slot: -1,
          avatarIdx: h % ATLAS_COUNT,
          born: first ? now + Math.min(i * 12, 900) : now,
          ignite: !first,
          phase: ((h >>> 3) % 628) / 100,
          sx: -999, sy: -999, depth: 99, size: 0, vis: 0, dim: 0, la: 0,
          label: null, labelKey: '',
        };
        this.nodes.set(p.id, n);
        isNew = !first;
        if (isNew) this.opts.onArrive?.(p);
      }
      if (n.slot < 0) {
        const h = hash32(p.id + '@horizon');
        const stride = 1 + (hash32(p.id + '#') % (spanSlot - 1));
        let s = minSlot + (h % spanSlot), tries = 0;
        while (taken[s] && tries < spanSlot) { s = minSlot + ((s - minSlot + stride) % spanSlot); tries++; }
        if (taken[s]) for (s = 0; s < SLOT_COUNT && taken[s]; s++);
        n.slot = Math.min(s, SLOT_COUNT - 1);
        taken[n.slot] = 1;
      }
      if (isNew) this.pulses.push({ dir: this.slotDir(n.slot), t0: now, warm: p.id === meId });
      n.p = p;
    });
    for (const id of [...this.nodes.keys()]) if (!seen.has(id)) this.nodes.delete(id);
    this.order = sorted.map((p) => this.nodes.get(p.id)!);

    this.pairs = [];
    for (const tm of teams) {
      const ids = tm.members.map((m) => m.id).filter((id) => this.nodes.has(id));
      if (ids.length < 2) continue;
      const a = this.slotDir(this.nodes.get(ids[0])!.slot);
      const b = this.slotDir(this.nodes.get(ids[1])!.slot);
      const mx = a[0] + b[0], my = a[1] + b[1], mz = a[2] + b[2];
      const ml = Math.hypot(mx, my, mz) || 1;
      const ang = Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1));
      const lift = 1.07 + (ang / Math.PI) * 0.24;
      this.pairs.push({
        aId: ids[0], bId: ids[1], drawn: !!tm.keywords,
        ctrl: [(mx / ml) * lift, (my / ml) * lift, (mz / ml) * lift],
        phase: (hash32(tm.id) % 1000) / 1000,
      });
    }

    if (first && sorted.length) {
      this.loaded = true;
      if (meId && this.nodes.has(meId)) {
        const d = this.slotDir(this.nodes.get(meId)!.slot);
        this.cam.yaw = this.tgt.yaw = -Math.atan2(d[0], d[2]);
      }
      this.fit(true);
    }
    this.dirty = true;
  }

  setSelected(id: string | null) { this.selected = id; this.dirty = true; }
  setMatches(ids: Set<string> | null) { this.matches = ids; this.dirty = true; }

  private slotDir(slot: number): [number, number, number] {
    const i = Math.max(0, slot) * 3;
    return [this.slotDirs[i], this.slotDirs[i + 1], this.slotDirs[i + 2]];
  }

  /* ───────── camera ───────── */

  fit(instant = false) {
    this.tgt.elev = this.defElev;
    this.tgt.zoom = 1;
    if (instant) { this.cam.elev = this.defElev; this.cam.zoom = 0.96; }
    this.dirty = true;
  }

  focus(id: string) {
    const n = this.nodes.get(id);
    if (!n) return;
    const d = this.slotDir(n.slot);
    const targetYaw = -Math.atan2(d[0], d[2]);
    const diff = Math.atan2(Math.sin(targetYaw - this.cam.yaw), Math.cos(targetYaw - this.cam.yaw));
    this.tgt.yaw = this.cam.yaw + diff;
    this.tgt.elev = this.defElev;
    this.tgt.zoom = clamp(Math.max(this.tgt.zoom, 1.12), 0.85, 1.45);
    this.userAt = performance.now();
    this.dirty = true;
  }

  focusMany(ids: string[]) {
    if (!ids.length) return;
    this.focus(ids[0]);
  }

  zoomBy(f: number) {
    this.tgt.zoom = clamp(this.tgt.zoom * f, 0.78, 1.6);
    this.userAt = performance.now();
    this.dirty = true;
  }

  /* ───────── input ───────── */

  private local(e: PointerEvent | WheelEvent): [number, number] {
    const b = this.canvas.getBoundingClientRect();
    return [e.clientX - b.left, e.clientY - b.top];
  }

  private onDown = (e: PointerEvent) => {
    const [x, y] = this.local(e);
    this.canvas.setPointerCapture?.(e.pointerId);
    this.pointers.set(e.pointerId, { x, y });
    if (this.pointers.size === 1) {
      this.gesture = { startX: x, startY: y, moved: false, t0: performance.now(), pinchD: 0, vx: 0, vy: 0, lt: performance.now() };
    } else if (this.pointers.size === 2 && this.gesture) {
      const [a, b] = [...this.pointers.values()];
      this.gesture.pinchD = Math.hypot(a.x - b.x, a.y - b.y);
      this.gesture.moved = true;
    }
    this.userAt = performance.now();
  };

  private onMove = (e: PointerEvent) => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.gesture) return;
    const [x, y] = this.local(e);
    const g = this.gesture;
    this.userAt = performance.now();
    if (this.pointers.size === 1) {
      const dx = x - prev.x, dy = y - prev.y;
      if (!g.moved && Math.hypot(x - g.startX, y - g.startY) > 8) g.moved = true;
      if (g.moved) {
        const k = 1.6 / Math.max(420, this.W);
        this.cam.yaw += dx * k;
        this.cam.elev = clamp(this.cam.elev - dy * k * 0.35, 0.19, 0.44);
        this.tgt.yaw = this.cam.yaw; this.tgt.elev = this.cam.elev; this.tgt.zoom = this.cam.zoom;
        const now = performance.now();
        const dt = Math.max(1, now - g.lt);
        g.vx = g.vx * 0.6 + (dx / dt) * 0.4; g.vy = g.vy * 0.6 + (dy / dt) * 0.4; g.lt = now;
        this.dirty = true;
      }
      prev.x = x; prev.y = y;
    } else if (this.pointers.size === 2) {
      prev.x = x; prev.y = y;
      const [a, b] = [...this.pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.pinchD > 0 && d > 0) {
        this.cam.zoom = clamp(this.cam.zoom * (d / g.pinchD), 0.78, 1.6);
        this.tgt.zoom = this.cam.zoom;
        this.dirty = true;
      }
      g.pinchD = d;
    }
  };

  private onUp = (e: PointerEvent) => {
    const g = this.gesture;
    const had = this.pointers.delete(e.pointerId);
    if (!had || !g) return;
    if (this.pointers.size === 0) {
      this.gesture = null;
      if (e.type === 'pointercancel') return;
      const [x, y] = this.local(e);
      if (!g.moved && performance.now() - g.t0 < 500) {
        this.opts.onSelect?.(this.hit(x, y, e.pointerType === 'mouse' ? 10 : 18));
      } else if (performance.now() - g.lt < 70) {
        const k = 1.6 / Math.max(420, this.W);
        this.tgt.yaw = this.cam.yaw + g.vx * 180 * k;
        this.tgt.elev = clamp(this.cam.elev - g.vy * 55 * k, 0.19, 0.44);
        this.dirty = true;
      }
    } else {
      g.pinchD = 0; g.vx = g.vy = 0;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 32 : 1;
    this.cam.zoom = clamp(this.cam.zoom * Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.008 : 0.0012)), 0.78, 1.6);
    this.tgt.zoom = this.cam.zoom;
    this.userAt = performance.now();
    this.dirty = true;
  };

  private hit(px: number, py: number, slop: number): string | null {
    // Pick nearest (smallest camera depth) developer under cursor
    let best: string | null = null;
    let bestDepth = Infinity;
    for (const n of this.order) {
      if (n.vis <= 0 || n.size < 14) continue;
      const dx = px - n.sx;
      const dy = py - (n.sy - n.size * 0.46);
      const r = n.size * 0.48 + slop * 0.5;
      if (dx * dx + dy * dy <= r * r && n.depth < bestDepth) {
        bestDepth = n.depth;
        best = n.id;
      }
    }
    return best;
  }

  /* ───────── loop ───────── */

  private onVisibility = () => {
    if (document.hidden) { cancelAnimationFrame(this.raf); this.raf = 0; }
    else this.start();
  };
  private onMotionPref = () => { this.reduced = this.mq.matches; this.dirty = true; this.start(); };

  private start() {
    if (this.raf || this.destroyed || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }

  private resize() {
    const b = this.canvas.getBoundingClientRect();
    const W = Math.max(1, Math.round(b.width)), H = Math.max(1, Math.round(b.height));
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    if (W === this.W && H === this.H && dpr === this.dpr) return;
    this.W = W; this.H = H; this.dpr = dpr;
    this.canvas.width = Math.round(W * dpr);
    this.canvas.height = Math.round(H * dpr);

    this.paintFarStars();
    const rand = rng(9917);
    this.twinkle = [];
    const n = Math.round((W * H) / 24000);
    for (let i = 0; i < n; i++) {
      this.twinkle.push({
        x: rand() * W,
        y: rand() * H * 0.65,
        r: 0.5 + rand() * 1.0,
        ph: rand() * TAU,
        sp: 0.6 + rand() * 1.8,
        green: rand() < 0.2,
      });
    }
    for (const nd of this.nodes.values()) nd.labelKey = '';
    this.dirty = true;
  }

  private paintFarStars() {
    const c = this.stars;
    if (!c) return;
    const pad = 60;
    const W = this.W + pad * 2, H = this.H + pad * 2;
    const dpr = Math.min(this.dpr, 1.5);
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = `${W}px`; c.style.height = `${H}px`;
    c.style.left = c.style.top = `${-pad}px`;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const rand = rng(20261123);
    const count = Math.round((W * H) / 8500);
    for (let i = 0; i < count; i++) {
      const x = rand() * W, y = rand() * H * 0.68;
      const big = rand() > 0.94;
      const r = big ? 1.0 + rand() * 0.7 : 0.35 + rand() * 0.55;
      const a = big ? 0.65 : 0.14 + rand() * 0.32;
      g.fillStyle = rand() > 0.85 ? `rgba(${GREEN},${a})` : `rgba(${WHITE},${a})`;
      g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill();
    }
  }

  private frame = (now: number) => {
    this.raf = 0;
    if (this.destroyed) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    if (!this.reduced) this.t += dt;
    const moving = this.update(dt, now);
    if (!this.reduced || this.dirty || moving) {
      this.dirty = false;
      this.draw(now);
    }
    this.raf = requestAnimationFrame(this.frame);
  };

  private update(dt: number, now: number): boolean {
    let moving = false;
    const { cam, tgt } = this;
    if (!this.reduced && !this.gesture && now - this.userAt > 2400) {
      tgt.yaw += dt * (this.opts.mode === 'screen' ? 0.04 : 0.025);
      moving = true;
    }
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 6.0);
    const dyaw = tgt.yaw - cam.yaw, delev = tgt.elev - cam.elev, dzoom = tgt.zoom - cam.zoom;
    if (Math.abs(dyaw) > 1e-4 || Math.abs(delev) > 1e-4 || Math.abs(dzoom) > 1e-4) {
      cam.yaw += dyaw * k; cam.elev += delev * k; cam.zoom += dzoom * k;
      moving = true;
    }
    const kd = this.reduced ? 1 : Math.min(1, dt * 8);
    for (const n of this.order) {
      const want = this.matches && !this.matches.has(n.id) ? 1 : 0;
      if (n.dim !== want) {
        n.dim += (want - n.dim) * kd;
        if (Math.abs(n.dim - want) < 0.01) n.dim = want;
        moving = true;
      }
      if (now - n.born < IGNITE_MS + 400) moving = true;
    }
    if (this.pulses.length) moving = true;
    return moving;
  }

  private draw(now: number) {
    const { ctx, W, H, dpr } = this;
    const screen = this.opts.mode === 'screen';
    const yaw = this.cam.yaw;
    const elev = this.cam.elev; // downward camera pitch (rad)
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const cp = Math.cos(elev), sp = Math.sin(elev);

    // Camera sits just above the northern curved surface at (0, camY, camZ) looking toward -Z (tilted down by `elev`)
    const camY = 1.15;
    const camZ = 0.84;
    const focal = Math.max(W * 0.72, H * 1.12) * this.cam.zoom;
    const cx0 = W * 0.5;
    const cy0 = H * (screen ? 0.50 : W < 720 ? 0.48 : 0.50);

    // Project a 3D world point (already rotated by planet yaw) through the pinhole camera
    const projWorld = (wx: number, wy: number, wz: number) => {
      const dx = wx;
      const dy = wy - camY;
      const dz = camZ - wz; // +dz is forward in front of camera
      // Pitch downward by `elev`: forward axis dips toward -Y
      const vy = dy * cp + dz * sp;
      const vz = -dy * sp + dz * cp;
      if (vz <= 0.14) return null;
      const sx = cx0 + (dx / vz) * focal;
      const sy = cy0 - (vy / vz) * focal;
      return { sx, sy, depth: vz };
    };

    const projUnit = (ux: number, uy: number, uz: number, scale = 1) => {
      const wx = (ux * cy + uz * sy) * scale;
      const wz = (-ux * sy + uz * cy) * scale;
      const wy = uy * scale;
      // Visibility test against unit sphere horizon: dot(P, Cam) >= 1.0 means on camera side of limb
      const dot = wy * camY + wz * camZ;
      const pr = projWorld(wx, wy, wz);
      return pr ? { ...pr, dot } : null;
    };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    // Compute exact screen-space circle that matches the 3D horizon limb of the unit sphere!
    // Exact 3D horizon points satisfy dot(P, C) = 1. Sample top center & left/right limb points to fit the screen arc.
    const D2 = camY * camY + camZ * camZ;
    const D = Math.sqrt(D2);
    const rh = Math.sqrt(1 - 1 / D2); // radius of horizon circle in 3D
    // Orthonormal basis in the horizon plane: U = (1, 0, 0), V = (0, camZ/D, -camY/D)
    const vY = camZ / D, vZ = -camY / D;
    const hCenterY = camY / D2, hCenterZ = camZ / D2;

    const limbPt = (ang: number) => {
      const lx = Math.sin(ang) * rh;
      const ly = hCenterY + Math.cos(ang) * rh * vY;
      const lz = hCenterZ + Math.cos(ang) * rh * vZ;
      return projWorld(lx, ly, lz);
    };
    const topLimb = limbPt(0);
    const sideLimb = limbPt(0.55);
    const horizonTopY = topLimb ? topLimb.sy : H * 0.44;

    // Fit screen-space circular arc through topLimb and sideLimb (exact match to 3D curved horizon!)
    let arcR = Math.max(W * 1.4, H * 1.8);
    if (topLimb && sideLimb && sideLimb.sy > topLimb.sy + 2) {
      const dx = sideLimb.sx - cx0;
      const dy = sideLimb.sy - topLimb.sy;
      arcR = (dx * dx + dy * dy) / (2 * dy);
    }
    const arcCy = horizonTopY + arcR;

    // 1. Deep Cosmic Sky Backdrop (pitch black zenith → deep sapphire horizon glow)
    const sky = ctx.createLinearGradient(0, 0, 0, Math.max(horizonTopY + H * 0.25, H * 0.65));
    sky.addColorStop(0, '#010205');
    sky.addColorStop(0.54, '#03060f');
    sky.addColorStop(0.84, '#09162e');
    sky.addColorStop(1, '#132a4a');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Far stars parallax (drawn directly onto sky canvas so they shine over the pitch-black zenith and hide behind the planet)
    if (this.stars && this.stars.width > 0) {
      const px = clamp(-Math.sin(yaw) * 18, -26, 26), py = clamp((elev - this.defElev) * 60, -24, 24);
      ctx.drawImage(this.stars, px - 60, py - 60, W + 120, H + 120);
    }
    if (!this.reduced) {
      for (const s of this.twinkle) {
        const a = 0.14 + 0.38 * (0.5 + 0.5 * Math.sin(this.t * s.sp + s.ph));
        ctx.fillStyle = s.green ? `rgba(${GREEN},${a.toFixed(3)})` : `rgba(${WHITE},${a.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(s.x, s.y, s.r, 0, TAU); ctx.fill();
      }
    }

    // 2. WWDC Outer Atmospheric Glow Halo (exact curve above horizon)
    const atmoR = arcR * 1.13;
    const atmo = ctx.createRadialGradient(cx0, arcCy, arcR * 0.96, cx0, arcCy, atmoR);
    atmo.addColorStop(0, 'rgba(130, 224, 255, 0.65)');
    atmo.addColorStop(0.18, 'rgba(56, 189, 248, 0.34)');
    atmo.addColorStop(0.42, 'rgba(50, 240, 140, 0.14)');
    atmo.addColorStop(0.75, 'rgba(22, 66, 150, 0.08)');
    atmo.addColorStop(1, 'rgba(2, 4, 12, 0)');
    ctx.fillStyle = atmo;
    ctx.beginPath();
    ctx.arc(cx0, arcCy, atmoR, Math.PI, TAU);
    ctx.fill();

    // 3. Curved Planet Surface Disc (misty nocturnal Earth + glowing atmospheric rim)
    const planet = ctx.createRadialGradient(cx0, arcCy, arcR * 0.55, cx0, arcCy, arcR);
    planet.addColorStop(0, '#05070e');
    planet.addColorStop(0.55, '#0c1322');
    planet.addColorStop(0.82, '#1b2e4d');
    planet.addColorStop(0.95, '#3b6a9c');
    planet.addColorStop(0.986, 'rgba(135, 232, 232, 0.85)');
    planet.addColorStop(1, 'rgba(228, 255, 248, 0.94)');
    ctx.fillStyle = planet;
    ctx.beginPath();
    ctx.arc(cx0, arcCy, arcR, 0, TAU);
    ctx.fill();

    // Atmospheric mist clouds on the curved surface
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx0, arcCy, arcR, 0, TAU);
    ctx.clip();
    const mistA = ctx.createRadialGradient(cx0 - W * 0.24, horizonTopY + H * 0.24, 20, cx0 - W * 0.24, horizonTopY + H * 0.24, W * 0.48);
    mistA.addColorStop(0, 'rgba(148, 195, 245, 0.16)');
    mistA.addColorStop(1, 'rgba(148, 195, 245, 0)');
    ctx.fillStyle = mistA;
    ctx.fillRect(0, horizonTopY - 40, W, H - horizonTopY + 40);

    const mistB = ctx.createRadialGradient(cx0 + W * 0.26, horizonTopY + H * 0.20, 20, cx0 + W * 0.26, horizonTopY + H * 0.20, W * 0.44);
    mistB.addColorStop(0, 'rgba(50, 240, 140, 0.09)');
    mistB.addColorStop(1, 'rgba(50, 240, 140, 0)');
    ctx.fillStyle = mistB;
    ctx.fillRect(0, horizonTopY - 40, W, H - horizonTopY + 40);

    // Darken immediate foreground floor slightly so foreground Memoji laptops & name pills pop cleanly
    const fgVignette = ctx.createLinearGradient(0, H * 0.72, 0, H);
    fgVignette.addColorStop(0, 'rgba(4, 6, 12, 0)');
    fgVignette.addColorStop(1, 'rgba(3, 4, 8, 0.65)');
    ctx.fillStyle = fgVignette;
    ctx.fillRect(0, H * 0.72, W, H * 0.28);
    ctx.restore();

    // Razor-thin luminous horizon rim
    ctx.strokeStyle = 'rgba(195, 248, 255, 0.58)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.arc(cx0, arcCy, arcR, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();

    // Avatar world size calibrated so horizon avatars ≈ 24px, mid ≈ 54px, close foreground ≈ 115–140px!
    const AV_WORLD = screen ? 0.044 : W < 720 ? 0.052 : 0.044;

    // Project real checked-in participants
    for (const n of this.order) {
      const d = this.slotDir(n.slot);
      const pr = projUnit(d[0], d[1], d[2]);
      if (!pr || pr.dot < 0.985) {
        n.vis = 0; n.size = 0; n.depth = 99;
        continue;
      }
      n.sx = pr.sx;
      n.sy = pr.sy;
      n.depth = pr.depth;
      n.size = (AV_WORLD / pr.depth) * focal;
      n.vis = smooth(0.985, 1.07, pr.dot);
    }

    // 4. Lifted 3D Team Bezier Arcs soaring above the horizon
    if (this.pairs.length) {
      ctx.lineCap = 'round';
      for (const pr of this.pairs) {
        const A = this.nodes.get(pr.aId), B = this.nodes.get(pr.bId);
        if (!A || !B || (A.vis < 0.05 && B.vis < 0.05)) continue;
        const vis = (A.vis + B.vis) * 0.5;
        const dimmed = this.matches ? !this.matches.has(pr.aId) && !this.matches.has(pr.bId) : false;
        const base = pr.drawn ? GREEN : CYAN;
        const alpha = (pr.drawn ? 0.6 : 0.36) * vis * (dimmed ? 0.2 : 1);
        if (alpha < 0.03) continue;

        const da = this.slotDir(A.slot), db = this.slotDir(B.slot);
        ctx.beginPath();
        const SEG = 22;
        let pen = false;
        for (let i = 0; i <= SEG; i++) {
          const u = i / SEG, w = 1 - u;
          const bx = w * w * da[0] + 2 * w * u * pr.ctrl[0] + u * u * db[0];
          const by = w * w * da[1] + 2 * w * u * pr.ctrl[1] + u * u * db[1];
          const bz = w * w * da[2] + 2 * w * u * pr.ctrl[2] + u * u * db[2];
          const p = projUnit(bx, by, bz);
          if (!p || p.dot < 0.96 || p.sx < -240 || p.sx > W + 240 || p.sy > H + 120) { pen = false; continue; }
          const liftY = (AV_WORLD * 0.35 / p.depth) * focal;
          if (!pen) { ctx.moveTo(p.sx, p.sy - liftY); pen = true; }
          else ctx.lineTo(p.sx, p.sy - liftY);
        }
        ctx.strokeStyle = `rgba(${base},${(alpha * 0.3).toFixed(3)})`;
        ctx.lineWidth = 4;
        ctx.stroke();
        ctx.strokeStyle = `rgba(${base},${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.3;
        ctx.stroke();

        // Travelling spark along the team arc
        if (!this.reduced) {
          const u = (this.t * 0.22 + pr.phase) % 1, w = 1 - u;
          const bx = w * w * da[0] + 2 * w * u * pr.ctrl[0] + u * u * db[0];
          const by = w * w * da[1] + 2 * w * u * pr.ctrl[1] + u * u * db[1];
          const bz = w * w * da[2] + 2 * w * u * pr.ctrl[2] + u * u * db[2];
          const p = projUnit(bx, by, bz);
          if (p && p.dot > 0.97 && p.sx > -40 && p.sx < W + 40 && p.sy > -40 && p.sy < H + 40) {
            const gr = clamp((0.011 / p.depth) * focal, 3, 14) * (0.65 + 0.35 * Math.sin(u * Math.PI));
            const liftY = (AV_WORLD * 0.35 / p.depth) * focal;
            ctx.globalAlpha = Math.min(1, alpha * 1.7);
            ctx.drawImage(pr.drawn ? this.glowGreen : this.glowCyan, p.sx - gr, p.sy - liftY - gr, gr * 2, gr * 2);
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // 5. Painter-sorted WWDC Developer Crowd (back horizon → front foreground!)
    type DrawItem = {
      depth: number; sx: number; sy: number; size: number; vis: number;
      avatarIdx: number; phase: number;
      node?: Node;
    };
    const items: DrawItem[] = [];
    const occupied = new Uint8Array(SLOT_COUNT);
    for (const n of this.order) occupied[n.slot] = 1;

    for (let i = 0; i < SLOT_COUNT; i++) {
      if (occupied[i]) continue;
      const d = this.slotDir(i);
      const pr = projUnit(d[0], d[1], d[2]);
      if (!pr || pr.dot < 0.985) continue;
      const sz = (AV_WORLD * 0.9 / pr.depth) * focal;
      if (sz < 10 || pr.sx < -sz || pr.sx > W + sz || pr.sy < -sz || pr.sy > H + sz * 1.15) continue;
      const m = this.ambientMeta[i];
      items.push({ depth: pr.depth, sx: pr.sx, sy: pr.sy, size: sz, vis: smooth(0.985, 1.09, pr.dot), avatarIdx: m.avatarIdx, phase: m.phase });
    }
    for (const n of this.order) {
      if (now < n.born || n.vis <= 0 || n.size < 10) continue;
      if (n.sx < -n.size || n.sx > W + n.size || n.sy < -n.size || n.sy > H + n.size * 1.15) continue;
      items.push({ depth: n.depth, sx: n.sx, sy: n.sy, size: n.size, vis: n.vis, avatarIdx: n.avatarIdx, phase: n.phase, node: n });
    }

    // Farthest depth drawn FIRST, closest foreground drawn LAST
    items.sort((a, b) => b.depth - a.depth);

    const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.t * 2.5);
    const breathAmp = this.reduced ? 0 : 1;

    if (this.atlasReady && this.atlas) {
      for (const it of items) {
        const n = it.node;
        const grow = n ? (this.reduced ? 1 : n.ignite ? clamp(easeOutBack(clamp((now - n.born) / 760, 0, 1)), 0, 1.28) : easeOutCubic(clamp((now - n.born) / 520, 0, 1))) : 1;
        const sz = it.size * grow;
        if (sz < 8) continue;

        // Atmospheric distance fade near the far horizon limb
        const nearBoost = smooth(1.25, 0.55, it.depth);
        const alpha = n
          ? Math.min(1, grow) * (0.48 + 0.52 * it.vis) * (1 - n.dim * 0.78)
          : (0.42 + 0.42 * it.vis) * (0.72 + 0.28 * nearBoost) * (this.matches ? 0.22 : 1);
        if (alpha < 0.04) continue;

        const bob = Math.sin(this.t * 1.45 + it.phase) * sz * 0.014 * breathAmp;
        const cx = it.sx;
        const baseY = it.sy + bob;
        const dx = cx - sz * 0.5;
        const dy = baseY - sz * 0.94;

        // Soft contact shadow directly underneath the laptop
        ctx.fillStyle = `rgba(0, 0, 0, ${(0.42 * alpha).toFixed(3)})`;
        ctx.beginPath();
        ctx.ellipse(cx, baseY + sz * 0.01, sz * 0.36, sz * 0.075, 0, 0, TAU);
        ctx.fill();

        // Highlight glow behind "me", selected, or search hits
        if (n) {
          const isMe = n.id === this.meId;
          const isSel = n.id === this.selected;
          const isHit = this.matches?.has(n.id) ?? false;
          if (isMe || isSel || isHit) {
            const col = isMe ? GREEN : isHit ? CYAN : WHITE;
            const gr = sz * (0.76 + (isMe ? 0.09 * pulse : 0));
            const halo = ctx.createRadialGradient(cx, baseY - sz * 0.46, sz * 0.14, cx, baseY - sz * 0.46, gr);
            halo.addColorStop(0, `rgba(${col},${isMe ? 0.5 : 0.36})`);
            halo.addColorStop(1, `rgba(${col},0)`);
            ctx.fillStyle = halo;
            ctx.beginPath();
            ctx.arc(cx, baseY - sz * 0.46, gr, 0, TAU);
            ctx.fill();
          }
        }

        const colIdx = it.avatarIdx % ATLAS_COLS;
        const rowIdx = Math.floor(it.avatarIdx / ATLAS_COLS);
        ctx.globalAlpha = alpha;
        ctx.drawImage(this.atlas, colIdx * ATLAS_TILE, rowIdx * ATLAS_TILE, ATLAS_TILE, ATLAS_TILE, dx, dy, sz, sz);
        ctx.globalAlpha = 1;
      }
    }

    // 6. Arrival TRAE-green surface shockwave ripples
    if (this.pulses.length) {
      this.pulses = this.pulses.filter((p) => now - p.t0 < IGNITE_MS);
      for (const p of this.pulses) {
        const pr = projUnit(p.dir[0], p.dir[1], p.dir[2]);
        if (!pr || pr.dot < 0.98) continue;
        const e = easeOutCubic((now - p.t0) / IGNITE_MS);
        const sz = (AV_WORLD / pr.depth) * focal;
        const col = p.warm ? GREEN : WHITE;
        const rx = sz * (0.45 + e * 1.45);
        const ry = rx * 0.3;
        ctx.strokeStyle = `rgba(${col},${(0.85 * (1 - e)).toFixed(3)})`;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.ellipse(pr.sx, pr.sy, rx, ry, 0, 0, TAU);
        ctx.stroke();
      }
    }

    // 7. Foreground Floating Name Pills (collision-culled)
    type Cand = { n: Node; pr: number; a: number; x: number; y: number; w: number; h: number };
    const cands: Cand[] = [];
    const fontPx = screen ? clamp(Math.round(H / 60), 12, 20) : 12;
    const budget = screen ? 14 : 12;

    for (const n of this.order) {
      if (now - n.born < 450 || n.vis < 0.35 || n.size < 42) { n.la = 0; continue; }
      if (n.sx < 24 || n.sx > W - 24 || n.sy < 50 || n.sy > H - 16) { n.la = 0; continue; }
      const isMe = n.id === this.meId;
      const pinned = isMe || n.id === this.selected || (this.matches?.has(n.id) ?? false);
      const a = (pinned ? 1 : smooth(38, 72, n.size)) * (1 - n.dim * 0.85);
      if (a < 0.05) { n.la = 0; continue; }
      const text = isMe && this.opts.meLabel ? `${n.p.name} · ${this.opts.meLabel}` : n.p.name;
      const key = `${text}|${fontPx}|${isMe}|${dpr}`;
      if (n.labelKey !== key || !n.label) {
        n.label = makeLabel(text, fontPx, dpr, isMe ? `rgb(${GREEN})` : 'rgba(250,250,250,0.95)', isMe);
        n.labelKey = key;
      }
      const lw = n.label.width / dpr, lh = n.label.height / dpr;
      const x = clamp(n.sx - lw / 2, 8, Math.max(8, W - lw - 8));
      const y = n.sy + 4;
      const pr = (isMe ? 0 : n.id === this.selected ? 1 : (this.matches?.has(n.id) ?? false) ? 2 : 3) + n.depth;
      cands.push({ n, pr, a, x, y, w: lw, h: lh });
    }
    cands.sort((p, q) => p.pr - q.pr);

    const boxes: number[] = [];
    if (!screen) boxes.push(0, 0, W, W < 720 ? 132 : 120, 0, H - 106, W, H);
    else boxes.push(0, 0, W * 0.38, H * 0.14, W * 0.62, 0, W, H * 0.14);

    let shown = 0;
    const step = this.reduced ? 1 : 0.18;
    for (const cd of cands) {
      const pinned = cd.pr < 3;
      const x0 = cd.x - 4, y0 = cd.y - 4, x1 = cd.x + cd.w + 4, y1 = cd.y + cd.h + 4;
      let free = true;
      for (let i = 0; i < boxes.length; i += 4) {
        if (x0 < boxes[i + 2] && x1 > boxes[i] && y0 < boxes[i + 3] && y1 > boxes[i + 1]) { free = false; break; }
      }
      if (free && !pinned && shown >= budget) free = false;
      const n = cd.n;
      if (free) { boxes.push(x0, y0, x1, y1); shown++; }
      n.la += ((free ? 1 : 0) - n.la) * step;
      if (n.la < 0.02) continue;
      ctx.globalAlpha = cd.a * n.la;
      ctx.drawImage(n.label!, Math.round(cd.x), Math.round(cd.y), cd.w, cd.h);
    }
    ctx.globalAlpha = 1;
  }
}
