import type { PublicParticipant, PublicTeam } from '../types';
import { AsciiGlobe } from './globeGL';

/**
 * TRAE Procedural ASCII-Art Horizon Planet — WebGL raycasted virtual-continent ASCII globe over a
 * deep black space horizon, paired with a Canvas-2D overlay for nonlinear dot ↔ circular-avatar
 * morphing, team arcs, arrival ripples & collision-culled name pills.
 *
 * Visual language:
 * - Pitch-black space void with ultra-restrained star dust; the massive globe sits in the
 *   middle-lower viewport so ~34–38% of the top remains pure breathing deep space.
 * - The planet is rendered by WebGL (globeGL.ts): a raycasted 3D sphere filled with crisp monospace
 *   ASCII typography (`· . : - = + * x # % @`) tracing domain-warped procedural virtual continents
 *   (~62% balanced landmass coverage — zero empty ocean deserts!) with orbital lighting, subtle
 *   TRAE-emerald (#32F08C) highland data pulses, and a physical Fresnel horizon atmosphere.
 * - Continuous forward-rolling self-rotation ("由里往外转"): points crest over the upper
 *   horizon, glide across the dome, and roll off the bottom edge with gentle yaw precession.
 * - Nonlinear Dot ↔ Circular Avatar Morph:
 *   crest = glowing TRAE dot → easeOutBack bloom into a circular medallion + name pill →
 *   easeInCubic collapse back into a dot before exiting.
 */

export type UniverseOptions = {
  mode: 'interactive' | 'screen';
  onSelect?: (id: string | null) => void;
  onArrive?: (p: PublicParticipant) => void;
  meLabel?: string;
};

type Vec3 = [number, number, number];
// 3×3 column/row-major orthonormal rotation matrix [m00..m22]
type Mat3 = [number, number, number, number, number, number, number, number, number];

type Node = {
  id: string;
  p: PublicParticipant;
  dir: Vec3;       // base unit vector on rolling belt in model space
  activeDir: Vec3; // currently active rotational copy nearest the visible horizon dome
  avatarIdx: number;
  born: number;
  ignite: boolean;
  phase: number;
  // Per-frame projected state (used for hit testing, arcs, labels)
  sx: number;
  sy: number;
  z: number;       // rotated model-space Z (camera faces +Z)
  depth: number;   // distance from pinhole camera
  morph: number;   // 0 = dot, 1 = full circular avatar
  rad: number;     // current visual radius (px)
  dim: number;     // 0..1 search dim
  la: number;      // 0..1 smoothed label alpha
  label: HTMLCanvasElement | null;
  labelKey: string;
};

type Pair = { aId: string; bId: string; drawn: boolean; phase: number };
type Pulse = { dir: Vec3; t0: number; warm: boolean };

const TAU = Math.PI * 2;
const GREEN = '50,240,140';
const WHITE = '250,250,250';
const CYAN = '96,210,255';

const ATLAS_URL = '/dev-avatars.webp?v=2';
const ATLAS_COLS = 6;
const ATLAS_ROWS = 3;
const ATLAS_COUNT = ATLAS_COLS * ATLAS_ROWS; // 18 distinct 3D avatars
const ATLAS_TILE = 224;
const MEDALLION_PX = 224; // pre-baked circular avatar sprite resolution (matches native 224px atlas tile)

const CAM_DIST = 2.45;    // pinhole camera distance from unit sphere center
const LIMB_Z = 1 / CAM_DIST; // exact front-hemisphere tangent limb (~0.408)
const IGNITE_MS = 1350;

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

const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const easeOutCubic = (t: number) => 1 - Math.pow(1 - t, 3);
// Nonlinear bloom with gentle spring pop (dot → circular avatar)
const easeOutBack = (t: number) => {
  const c1 = 1.42;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
// Nonlinear snap-collapse (circular avatar → dot)
const easeInCubic = (t: number) => t * t * t;

/* ─── 3×3 Rotation Matrix Helpers ─── */
function matId(): Mat3 { return [1, 0, 0, 0, 1, 0, 0, 0, 1]; }

function matMul(a: Mat3, b: Mat3): Mat3 {
  return [
    a[0] * b[0] + a[1] * b[3] + a[2] * b[6],
    a[0] * b[1] + a[1] * b[4] + a[2] * b[7],
    a[0] * b[2] + a[1] * b[5] + a[2] * b[8],
    a[3] * b[0] + a[4] * b[3] + a[5] * b[6],
    a[3] * b[1] + a[4] * b[4] + a[5] * b[7],
    a[3] * b[2] + a[4] * b[5] + a[5] * b[8],
    a[6] * b[0] + a[7] * b[3] + a[8] * b[6],
    a[6] * b[1] + a[7] * b[4] + a[8] * b[7],
    a[6] * b[2] + a[7] * b[5] + a[8] * b[8],
  ];
}

function matRotX(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a);
  return [1, 0, 0, 0, c, -s, 0, s, c];
}

function matRotY(a: number): Mat3 {
  const c = Math.cos(a), s = Math.sin(a);
  return [c, 0, s, 0, 1, 0, -s, 0, c];
}

/** Rodrigues rotation around arbitrary unit axis (ax, ay, az) by angle `ang`. */
function matAxisAngle(ax: number, ay: number, az: number, ang: number): Mat3 {
  const c = Math.cos(ang), s = Math.sin(ang), t = 1 - c;
  return [
    t * ax * ax + c,      t * ax * ay - s * az, t * ax * az + s * ay,
    t * ax * ay + s * az, t * ay * ay + c,      t * ay * az - s * ax,
    t * ax * az - s * ay, t * ay * az + s * ax, t * az * az + c,
  ];
}

/** Re-orthonormalize M (Gram-Schmidt) periodically so floating-point drift never warps the sphere. */
function matOrtho(m: Mat3): Mat3 {
  let x0 = m[0], x1 = m[3], x2 = m[6];
  let len = Math.hypot(x0, x1, x2) || 1;
  x0 /= len; x1 /= len; x2 /= len;
  let y0 = m[1], y1 = m[4], y2 = m[7];
  const d = x0 * y0 + x1 * y1 + x2 * y2;
  y0 -= d * x0; y1 -= d * x1; y2 -= d * x2;
  len = Math.hypot(y0, y1, y2) || 1;
  y0 /= len; y1 /= len; y2 /= len;
  const z0 = x1 * y2 - x2 * y1;
  const z1 = x2 * y0 - x0 * y2;
  const z2 = x0 * y1 - x1 * y0;
  return [x0, y0, z0, x1, y1, z1, x2, y2, z2];
}

/**
 * Progressive 2D R2 low-discrepancy sequence mapped onto a forward-rolling spherical belt.
 * - Guarantees uniform blue-noise spacing (zero clumping) for any participant count (5..150+).
 * - Progressive: adding new check-ins never shifts existing builders' positions.
 * - Placed inside angular sector `theta ∈ [0, 2π / folds)` so `folds` rotational copies around X
 *   keep ~26–30 unique builders visible across the curved horizon simultaneously with 60–70 people
 *   (and strictly 1 copy per person is ever rendered, handing off completely off-screen!).
 */
function rollingBeltPoint(index: number, folds: number): Vec3 {
  const u = (0.5 + index * 0.7548776662466927) % 1; // R2 a1 = 1 / plast
  const v = (0.5 + index * 0.5698402909980532) % 1; // R2 a2 = 1 / plast^2
  const th = u * (TAU / folds);
  const x = -0.74 + 1.48 * v;
  const rYZ = Math.sqrt(Math.max(0.01, 1 - x * x));
  return [x, Math.cos(th) * rYZ, Math.sin(th) * rYZ];
}

/** Rotate a model-space point around the X rolling axis by angle `ang`. */
function rotXVec(d: Vec3, ang: number): Vec3 {
  if (ang === 0) return d;
  const c = Math.cos(ang), s = Math.sin(ang);
  return [d[0], d[1] * c - d[2] * s, d[1] * s + d[2] * c];
}

/** Pre-bake 18 crisp circular 3D developer medallions from the 6×3 WebP atlas for zero-clip 60fps rendering. */
function bakeCircularMedallions(atlas: HTMLImageElement): HTMLCanvasElement[] {
  const out: HTMLCanvasElement[] = [];
  const S = MEDALLION_PX;
  const half = S / 2;
  const rad = half - 2;

  for (let i = 0; i < ATLAS_COUNT; i++) {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d')!;

    g.save();
    g.beginPath();
    g.arc(half, half, rad, 0, TAU);
    g.closePath();
    g.clip();

    // Rich dark studio medallion backdrop so the 3D developer + glowing TRAE laptop pop crisply
    const bg = g.createRadialGradient(half, half * 0.72, rad * 0.08, half, half, rad * 1.05);
    bg.addColorStop(0, '#1c2a2e');
    bg.addColorStop(0.58, '#0c1317');
    bg.addColorStop(1, '#06080b');
    g.fillStyle = bg;
    g.fillRect(0, 0, S, S);

    // Subtle TRAE emerald under-rim glow inside bottom of medallion
    const rim = g.createRadialGradient(half, S * 0.94, 4, half, S * 0.94, rad * 0.85);
    rim.addColorStop(0, 'rgba(50, 240, 140, 0.24)');
    rim.addColorStop(1, 'rgba(50, 240, 140, 0)');
    g.fillStyle = rim;
    g.fillRect(0, 0, S, S);

    // Draw the 3D developer + Space Gray TRAE laptop framed cleanly inside the circle
    const col = i % ATLAS_COLS;
    const row = Math.floor(i / ATLAS_COLS);
    const pad = S * 0.03;
    const drawSz = S - pad * 2;
    g.drawImage(
      atlas,
      col * ATLAS_TILE, row * ATLAS_TILE, ATLAS_TILE, ATLAS_TILE,
      pad, pad + S * 0.045, drawSz, drawSz,
    );

    // Subtle inner top glass highlight arc
    const glass = g.createLinearGradient(0, 0, 0, S * 0.45);
    glass.addColorStop(0, 'rgba(255, 255, 255, 0.14)');
    glass.addColorStop(1, 'rgba(255, 255, 255, 0)');
    g.fillStyle = glass;
    g.fillRect(0, 0, S, S * 0.45);
    g.restore();

    out.push(c);
  }
  return out;
}

function paintGlow([r, g, b]: [number, number, number]): HTMLCanvasElement {
  const S = 48, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, 'rgba(255,255,255,0.96)');
  gr.addColorStop(0.18, `rgba(${r},${g},${b},0.88)`);
  gr.addColorStop(0.48, `rgba(${r},${g},${b},0.22)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, S, S);
  return c;
}

function makeLabel(text: string, px: number, dpr: number, color: string, accent: boolean): HTMLCanvasElement {
  const font = `${accent ? 700 : 600} ${px}px "PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",system-ui,sans-serif`;
  const m = document.createElement('canvas').getContext('2d')!;
  m.font = font;
  const tw = Math.ceil(m.measureText(text).width);
  const padX = Math.ceil(px * 0.68);
  const w = tw + padX * 2, h = Math.ceil(px * 1.78);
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
  g.fillStyle = accent ? 'rgba(6, 20, 14, 0.92)' : 'rgba(6, 8, 12, 0.84)';
  g.fill();
  g.strokeStyle = accent ? `rgba(${GREEN},0.65)` : 'rgba(255,255,255,0.14)';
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
  private horizonShift = 0;
  private tgtHorizonShift = 0;
  private selected: string | null = null;
  private matches: Set<string> | null = null;
  private hiddenId: string | null = null;
  private holdId: string | null = null;

  private W = 1; private H = 1; private dpr = 1;
  // Orthonormal rotation matrix of the planet + angular velocity (inertia) + zoom
  private rot: Mat3 = matId();
  private velX = 0; // forward-rolling velocity (rad/s)
  private velY = 0; // horizontal spin velocity (rad/s)
  private zoom = 1;
  private tgtZoom = 1;
  // Smooth focus target (rotates a chosen participant directly into the mid-dome hero spot)
  private focusDir: Vec3 | null = null;
  private focusUntil = 0;

  private raf = 0;
  private last = 0;
  private t = 0;
  private orthoAccum = 0;
  private dirty = true;
  private reduced: boolean;
  private loaded = false;
  private userAt = 0;
  private destroyed = false;
  private ro: ResizeObserver;
  private mq: MediaQueryList;

  private glCanvas: HTMLCanvasElement | null = null;
  private globe: AsciiGlobe | null = null;
  private medallions: HTMLCanvasElement[] | null = null;
  private glowGreen: HTMLCanvasElement;
  private glowCyan: HTMLCanvasElement;
  private pulses: Pulse[] = [];
  private twinkle: { x: number; y: number; r: number; ph: number; sp: number; green: boolean }[] = [];

  private ptrs = new Map<number, { x: number; y: number }>();
  private gesture: { kind: 'drag' | 'pinch'; x: number; y: number; moved: boolean; dist?: number; zoom?: number } | null = null;

  constructor(canvas: HTMLCanvasElement, stars: HTMLCanvasElement | null, opts: UniverseOptions) {
    this.canvas = canvas;
    this.stars = stars;
    this.ctx = canvas.getContext('2d')!;
    this.opts = opts;
    this.mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.mq.matches;

    this.glowGreen = paintGlow([50, 240, 140]);
    this.glowCyan = paintGlow([96, 210, 255]);

    // WebGL procedural ASCII-art planet layer, inserted between the starfield canvas and this 2D overlay canvas.
    // When WebGL is unavailable, the engine falls back to rendering a clean obsidian horizon in Canvas 2D.
    const glCanvas = document.createElement('canvas');
    glCanvas.className = 'uni-gl';
    glCanvas.setAttribute('aria-hidden', 'true');
    const parent = canvas.parentElement;
    if (parent) {
      parent.insertBefore(glCanvas, canvas);
      const globe = new AsciiGlobe(glCanvas);
      if (globe.ok) {
        this.glCanvas = glCanvas;
        this.globe = globe;
      } else {
        globe.dispose();
        glCanvas.remove();
      }
    }

    // Load pre-rendered 3D Memoji developer atlas and pre-bake crisp circular medallions
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => {
      if (this.destroyed) return;
      this.medallions = bakeCircularMedallions(img);
      this.dirty = true;
    };
    img.src = ATLAS_URL;

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(canvas);
    this.resize();

    if (opts.mode === 'interactive') {
      canvas.addEventListener('pointerdown', this.onDown);
      canvas.addEventListener('pointermove', this.onMove);
      canvas.addEventListener('pointerup', this.onUp);
      canvas.addEventListener('pointercancel', this.onUp);
      canvas.addEventListener('wheel', this.onWheel, { passive: false });
    }
    document.addEventListener('visibilitychange', this.onVis);
    this.mq.addEventListener('change', this.onMotionPref);
    this.start();
  }

  private folds = 3; // 3-fold 120° rolling symmetry for 60–75 builders (never shows duplicates on ~56° cap)

  setData(people: PublicParticipant[], teams: PublicTeam[], meId: string | null) {
    const now = performance.now();
    const fresh = this.loaded;
    this.meId = meId;
    const prev = this.nodes;
    const next = new Map<string, Node>();

    // Adapt rolling-belt fold count so 50–80 people give a lush ~26–32 avatars on screen without crowding
    const nextFolds = people.length > 120 ? 1 : people.length > 85 ? 2 : 3;
    const foldsChanged = nextFolds !== this.folds;
    this.folds = nextFolds;

    // Keep stable chronological ordering so existing participants keep their exact spot on the globe
    const sorted = [...people].sort((a, b) => a.createdAt - b.createdAt || a.id.localeCompare(b.id));

    const arrived: Node[] = [];
    sorted.forEach((p, idx) => {
      const old = prev.get(p.id);
      const dir = old && !foldsChanged ? old.dir : rollingBeltPoint(idx, this.folds);
      const node: Node = old
        ? { ...old, p, dir, activeDir: foldsChanged ? dir : old.activeDir }
        : {
          id: p.id,
          p,
          dir,
          activeDir: dir,
          avatarIdx: hash32(p.id) % ATLAS_COUNT,
          born: fresh ? now : now - 2500,
          ignite: fresh,
          phase: (hash32(p.id + ':ph') % 628) / 100,
          sx: 0, sy: 0, z: -1, depth: 99, morph: 0, rad: 0,
          dim: 0, la: 0, label: null, labelKey: '',
        };
      if (!old && fresh) arrived.push(node);
      next.set(p.id, node);
    });

    this.nodes = next;
    this.order = [...next.values()];

    // Build team geodesic arcs between 2-member teams
    this.pairs = [];
    for (const tm of teams) {
      if (tm.members.length < 2) continue;
      const a = next.get(tm.members[0].id), b = next.get(tm.members[1].id);
      if (!a || !b) continue;
      this.pairs.push({
        aId: a.id,
        bId: b.id,
        drawn: !!tm.keywords,
        phase: (hash32(tm.id) % 1000) / 1000,
      });
    }

    if (fresh && arrived.length) {
      for (const n of arrived) {
        if (n.id !== this.holdId) {
          this.pulses.push({ dir: this.pickHeroCopy(n.dir), t0: now, warm: true });
        }
        this.opts.onArrive?.(n.p);
      }
      // On big screen, gently roll the newest arrival into the prime hero spotlight
      if (this.opts.mode === 'screen' && !this.holdId) {
        const newest = arrived[arrived.length - 1];
        this.focus(newest.id);
      }
    }

    if (this.holdId && next.has(this.holdId)) {
      this.focus(this.holdId, true);
      this.userAt = now + 8000;
    }

    if (!this.loaded && this.order.length) {
      this.loaded = true;
      if (!this.holdId && meId && next.has(meId)) {
        this.focus(meId, true);
      }
    }
    this.dirty = true;
  }

  setSelected(id: string | null) {
    this.selected = id;
    this.dirty = true;
  }

  setMatches(ids: Set<string> | null) {
    this.matches = ids;
    this.dirty = true;
  }

  /** Pick the single rotational copy (out of `this.folds`) closest to the visible mid-dome hero center. */
  private pickHeroCopy(baseDir: Vec3): Vec3 {
    if (this.folds <= 1) return baseDir;
    const m = this.rot;
    const hy = 0.58, hz = Math.sqrt(1 - hy * hy);
    let best = baseDir;
    let bestDot = -2;
    const step = TAU / this.folds;
    for (let k = 0; k < this.folds; k++) {
      const c = rotXVec(baseDir, k * step);
      const ry = m[3] * c[0] + m[4] * c[1] + m[5] * c[2];
      const rz = m[6] * c[0] + m[7] * c[1] + m[8] * c[2];
      const d = ry * hy + rz * hz;
      if (d > bestDot) { bestDot = d; best = c; }
    }
    return best;
  }

  /** Smoothly roll the planet so participant `id` lands right in the mid-dome spotlight. */
  focus(id: string, instant = false) {
    const n = this.nodes.get(id);
    if (!n) return;
    const target = this.pickHeroCopy(n.dir);
    this.focusDir = target;
    this.focusUntil = performance.now() + 1800;
    this.velX = 0;
    this.velY = 0;
    this.userAt = performance.now();

    if (instant) {
      this.snapToDir(target);
      this.focusDir = null;
    }
    this.dirty = true;
  }

  /** Lock the planet onto an arriving builder and hide its canvas sprite until touchdown. */
  holdArrival(id: string | null) {
    this.holdId = id;
    this.hiddenId = id;
    const now = performance.now();
    if (id) {
      if (this.nodes.has(id)) {
        this.focus(id, true);
      }
      this.userAt = now + 8000;
    } else {
      this.userAt = now;
    }
    this.dirty = true;
  }

  /** Current viewport-space center and radius of a participant's projected avatar on the planet. */
  getNodeScreenRect(id: string): { x: number; y: number; r: number } | null {
    const n = this.nodes.get(id);
    if (!n || n.z <= LIMB_Z || n.rad < 3) return null;
    const box = this.canvas.getBoundingClientRect();
    return { x: box.left + n.sx, y: box.top + n.sy, r: n.rad };
  }

  /** Reveal the landed arrival avatar seamlessly and fire double TRAE-emerald shockwave ripples. */
  igniteArrival(id: string) {
    const now = performance.now();
    if (this.hiddenId === id) this.hiddenId = null;
    if (this.holdId === id) this.holdId = null;
    this.userAt = now;
    const n = this.nodes.get(id);
    if (n) {
      n.born = now - 2000;
      const dir = this.pickHeroCopy(n.dir);
      this.pulses.push({ dir, t0: now, warm: true });
      this.pulses.push({ dir, t0: now + 180, warm: false });
    }
    this.dirty = true;
  }

  setHorizonShift(ratio: number) {
    const next = clamp(ratio, -0.1, 1.0);
    if (this.tgtHorizonShift === next) return;
    this.tgtHorizonShift = next;
    this.dirty = true;
  }

  fit() {
    this.tgtZoom = 1;
    this.focusDir = null;
    this.velX = 0;
    this.velY = 0;
    this.dirty = true;
  }

  zoomBy(factor: number) {
    this.tgtZoom = clamp(this.tgtZoom * factor, 0.78, 1.85);
    this.userAt = performance.now();
    this.dirty = true;
  }

  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.globe?.dispose();
    this.globe = null;
    this.glCanvas?.remove();
    this.glCanvas = null;
    document.removeEventListener('visibilitychange', this.onVis);
    this.mq.removeEventListener('change', this.onMotionPref);
    if (this.opts.mode === 'interactive') {
      this.canvas.removeEventListener('pointerdown', this.onDown);
      this.canvas.removeEventListener('pointermove', this.onMove);
      this.canvas.removeEventListener('pointerup', this.onUp);
      this.canvas.removeEventListener('pointercancel', this.onUp);
      this.canvas.removeEventListener('wheel', this.onWheel);
    }
  }

  /** Rotate `this.rot` cleanly toward bringing `modelDir` to the mid-dome hero position `(0, 0.62, 0.785)`. */
  private stepTowardDir(modelDir: Vec3, factor: number): boolean {
    const m = this.rot;
    const cx = m[0] * modelDir[0] + m[1] * modelDir[1] + m[2] * modelDir[2];
    const cy = m[3] * modelDir[0] + m[4] * modelDir[1] + m[5] * modelDir[2];
    const cz = m[6] * modelDir[0] + m[7] * modelDir[1] + m[8] * modelDir[2];

    // Prime mid-dome hero spot (unit vector)
    const tx = 0, ty = 0.62, tz = Math.sqrt(1 - ty * ty);
    const dot = clamp(cx * tx + cy * ty + cz * tz, -1, 1);
    const ang = Math.acos(dot);
    if (ang < 0.008) return false;

    let ax = cy * tz - cz * ty;
    let ay = cz * tx - cx * tz;
    let az = cx * ty - cy * tx;
    const alen = Math.hypot(ax, ay, az);
    if (alen < 1e-5) { ax = 1; ay = 0; az = 0; }
    else { ax /= alen; ay /= alen; az /= alen; }

    this.rot = matMul(matAxisAngle(ax, ay, az, ang * factor), this.rot);
    return true;
  }

  private snapToDir(modelDir: Vec3) {
    this.stepTowardDir(modelDir, 1);
    this.rot = matOrtho(this.rot);
  }

  /* ─── Pointer & Wheel Controls (Interactive Mode) ─── */
  private onDown = (e: PointerEvent) => {
    if (e.button && e.button !== 0) return;
    this.canvas.setPointerCapture(e.pointerId);
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.userAt = performance.now();
    this.focusDir = null;
    this.velX = 0;
    this.velY = 0;
    if (this.ptrs.size === 1) {
      this.gesture = { kind: 'drag', x: e.clientX, y: e.clientY, moved: false };
    } else if (this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      this.gesture = { kind: 'pinch', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, moved: true, dist: Math.hypot(a.x - b.x, a.y - b.y), zoom: this.tgtZoom };
    }
  };

  private onMove = (e: PointerEvent) => {
    if (!this.ptrs.has(e.pointerId) || !this.gesture) return;
    this.ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.userAt = performance.now();
    if (this.gesture.kind === 'drag' && this.ptrs.size === 1) {
      const dx = e.clientX - this.gesture.x, dy = e.clientY - this.gesture.y;
      if (Math.hypot(dx, dy) > 4) this.gesture.moved = true;
      const sens = 1 / (Math.min(this.W, this.H) * 0.42 * this.zoom);
      const dYaw = dx * sens;
      const dPitch = dy * sens;
      this.rot = matMul(matRotX(dPitch), matMul(matRotY(dYaw), this.rot));
      // Record short momentum so drag release glides smoothly
      this.velX = clamp(dPitch * 22, -2.0, 2.0);
      this.velY = clamp(dYaw * 22, -2.0, 2.0);
      this.gesture.x = e.clientX;
      this.gesture.y = e.clientY;
      this.dirty = true;
    } else if (this.gesture.kind === 'pinch' && this.ptrs.size === 2) {
      const [a, b] = [...this.ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      this.tgtZoom = clamp((this.gesture.zoom ?? 1) * (d / (this.gesture.dist || 1)), 0.78, 1.85);
      this.dirty = true;
    }
  };

  private onUp = (e: PointerEvent) => {
    const tap = this.gesture?.kind === 'drag' && !this.gesture.moved && this.ptrs.size === 1;
    this.ptrs.delete(e.pointerId);
    if (this.ptrs.size === 0) this.gesture = null;
    if (tap) this.pick(e.clientX, e.clientY);
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    this.userAt = performance.now();
    this.tgtZoom = clamp(this.tgtZoom * Math.exp(-e.deltaY * 0.0012), 0.78, 1.85);
    this.dirty = true;
  };

  private pick(cx: number, cy: number) {
    const r = this.canvas.getBoundingClientRect();
    const x = cx - r.left, y = cy - r.top;
    let best: Node | null = null, bestScore = Infinity;
    for (const n of this.order) {
      if (n.z <= LIMB_Z + 0.02 || n.rad < 3) continue;
      const hitR = Math.max(24, n.rad + 10);
      const d = Math.hypot(x - n.sx, y - n.sy);
      if (d <= hitR) {
        const score = d - n.morph * 8;
        if (score < bestScore) { bestScore = score; best = n; }
      }
    }
    this.opts.onSelect?.(best ? best.id : null);
  }

  private onVis = () => { if (!document.hidden) { this.last = performance.now(); this.start(); } };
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
    this.globe?.resize(W, H, dpr);

    this.paintFarStars();
    const rand = rng(9917);
    this.twinkle = [];
    const n = Math.round((W * H) / 28000);
    for (let i = 0; i < n; i++) {
      this.twinkle.push({
        x: rand() * W,
        y: rand() * H * 0.62,
        r: 0.7 + rand() * 0.9,
        ph: rand() * TAU,
        sp: 0.7 + rand() * 1.6,
        green: rand() < 0.25,
      });
    }
    for (const nd of this.nodes.values()) nd.labelKey = '';
    this.dirty = true;
  }

  private paintFarStars() {
    const c = this.stars;
    if (!c) return;
    const pad = 40;
    const W = this.W + pad * 2, H = this.H + pad * 2;
    const dpr = Math.min(this.dpr, 1.5);
    c.width = Math.round(W * dpr); c.height = Math.round(H * dpr);
    c.style.width = `${W}px`; c.style.height = `${H}px`;
    c.style.left = c.style.top = `${-pad}px`;
    const g = c.getContext('2d')!;
    g.scale(dpr, dpr);
    const rand = rng(20261124);
    const count = Math.round((W * H) / 9500);
    for (let i = 0; i < count; i++) {
      const x = Math.floor(rand() * W);
      const y = Math.floor(rand() * H * 0.64);
      const big = rand() > 0.94;
      const sz = big ? 2.2 : 1.2;
      const a = big ? 0.45 : 0.10 + rand() * 0.22;
      g.fillStyle = rand() > 0.82 ? `rgba(${GREEN},${a})` : `rgba(${WHITE},${a})`;
      // Crisp tiny square pixel stars matching the TRAE aesthetic
      g.fillRect(x, y, sz, sz);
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

    // 1. Focus transition (smoothly swings a chosen builder into the hero spot)
    if (this.focusDir) {
      if (now > this.focusUntil) {
        this.focusDir = null;
      } else {
        const k = this.reduced ? 1 : 1 - Math.exp(-dt * 5.2);
        const still = this.stepTowardDir(this.focusDir, k);
        if (!still) this.focusDir = null;
        moving = true;
      }
    } else if (!this.gesture && !this.reduced) {
      // 2. Drag release inertia
      if (Math.abs(this.velX) > 0.002 || Math.abs(this.velY) > 0.002) {
        this.rot = matMul(matRotX(this.velX * dt), matMul(matRotY(this.velY * dt), this.rot));
        const damp = Math.exp(-dt * 3.8);
        this.velX *= damp;
        this.velY *= damp;
        moving = true;
      }
      // 3. Continuous forward-rolling self-rotation ("由里往外转": top horizon → center → bottom exit)
      //    Pure forward roll keeps the full R2 builder belt gliding seamlessly across the entire screen width!
      const idleAfter = this.opts.mode === 'screen' ? 1400 : 2200;
      if (!this.holdId && now - this.userAt > idleAfter) {
        const ramp = smooth(idleAfter, idleAfter + 1200, now - this.userAt);
        const rollSpeed = (this.opts.mode === 'screen' ? 0.118 : 0.092) * ramp;
        this.rot = matMul(matRotX(rollSpeed * dt), this.rot);
        moving = true;
      }
    }

    // Periodically re-orthonormalize rotation matrix
    this.orthoAccum += dt;
    if (this.orthoAccum > 1.5) {
      this.orthoAccum = 0;
      this.rot = matOrtho(this.rot);
    }

    // Smooth zoom
    const dz = this.tgtZoom - this.zoom;
    if (Math.abs(dz) > 1e-4) {
      this.zoom += dz * (this.reduced ? 1 : 1 - Math.exp(-dt * 7));
      moving = true;
    }

    // Smooth vertical horizon shift (glide Earth down for countdown or off-screen for Cover Flow showcase)
    const dh = this.tgtHorizonShift - this.horizonShift;
    if (Math.abs(dh) > 1e-4) {
      this.horizonShift += dh * (this.reduced ? 1 : 1 - Math.exp(-dt * 4.5));
      moving = true;
    } else if (this.horizonShift !== this.tgtHorizonShift) {
      this.horizonShift = this.tgtHorizonShift;
    }

    // Search dim transitions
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
    const compact = !screen && W < 720;

    // Horizon geometry: sweeping curved Earth occupying the middle-lower viewport (~68% height)
    const baseHorizon = screen ? 0.30 : compact ? 0.35 : 0.32;
    const horizonTopY = H * (baseHorizon + this.horizonShift);
    const planetR = Math.max(W * 0.74, Math.min(H * 1.00, W * 1.18)) * this.zoom;
    const cx0 = W * 0.5;
    const cy0 = horizonTopY + planetR;
    // Exact pinhole focal length that maps the unit sphere tangent limb to screen radius `planetR`
    const focal = planetR * Math.sqrt(CAM_DIST * CAM_DIST - 1);

    const m = this.rot;
    const m0 = m[0], m1 = m[1], m2 = m[2];
    const m3 = m[3], m4 = m[4], m5 = m[5];
    const m6 = m[6], m7 = m[7], m8 = m[8];

    // Helper: project a model-space point (ux, uy, uz) * scale through the pinhole camera
    const project = (ux: number, uy: number, uz: number, scale = 1) => {
      const rx = (m0 * ux + m1 * uy + m2 * uz) * scale;
      const ry = (m3 * ux + m4 * uy + m5 * uz) * scale;
      const rz = (m6 * ux + m7 * uy + m8 * uz) * scale;
      const depth = CAM_DIST - rz;
      if (depth <= 0.25) return null;
      const inv = focal / depth;
      return {
        sx: cx0 + rx * inv,
        sy: cy0 - ry * inv,
        rx, ry, rz, depth, inv,
      };
    };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const globe = this.globe;
    const bottomFadeStart = H * (screen ? 0.84 : 0.78);
    const bottomAmt = screen ? 0.72 : 0.85;

    if (globe) {
      // ─── WebGL layer: raycasted procedural virtual-continent ASCII art + Fresnel atmosphere ───
      const cellW = screen ? clamp(Math.round(W / 148), 9, 13) : compact ? 8 : 10;
      const cellH = Math.round(cellW * 1.28);
      globe.render({
        rot: m, cam: CAM_DIST, focal, cx: cx0, cy: cy0,
        w: W, h: H, dpr, time: this.t,
        fadeY: bottomFadeStart, bottomAmt, planetR,
        cellW, cellH,
      });
      // This canvas is a transparent overlay (avatars / arcs / labels) above the WebGL layer.
      ctx.clearRect(0, 0, W, H);
    } else {
      // ─── Canvas-2D fallback: obsidian space horizon if WebGL is unavailable ───
      ctx.fillStyle = '#000000';
      ctx.fillRect(0, 0, W, H);
      if (this.stars && this.stars.width > 0) {
        ctx.drawImage(this.stars, -40, -40, W + 80, H + 80);
      }

      const auraR = planetR * 1.12;
      const aura = ctx.createRadialGradient(cx0, cy0, planetR * 0.985, cx0, cy0, auraR);
      aura.addColorStop(0, 'rgba(50, 240, 140, 0.26)');
      aura.addColorStop(0.16, 'rgba(50, 240, 140, 0.11)');
      aura.addColorStop(0.45, 'rgba(16, 120, 82, 0.045)');
      aura.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = aura;
      ctx.beginPath();
      ctx.arc(cx0, cy0, auraR, Math.PI, TAU);
      ctx.fill();

      const core = ctx.createRadialGradient(cx0, cy0, planetR * 0.55, cx0, cy0, planetR);
      core.addColorStop(0, '#020305');
      core.addColorStop(0.72, '#04070b');
      core.addColorStop(0.9, '#060d10');
      core.addColorStop(0.975, 'rgba(24, 60, 78, 0.55)');
      core.addColorStop(0.995, 'rgba(50, 240, 140, 0.35)');
      core.addColorStop(1, 'rgba(140, 255, 200, 0.5)');
      ctx.fillStyle = core;
      ctx.beginPath();
      ctx.arc(cx0, cy0, planetR, 0, TAU);
      ctx.fill();
    }

    // Ultra-restrained twinkling star dust (culled where the planet disc occludes it)
    if (!this.reduced) {
      for (const s of this.twinkle) {
        const dxc = s.x - cx0;
        const span = planetR * planetR - dxc * dxc;
        if (span > 0 && s.y > cy0 - Math.sqrt(span) - 2) continue;
        const a = 0.08 + 0.3 * (0.5 + 0.5 * Math.sin(this.t * s.sp + s.ph));
        ctx.fillStyle = s.green ? `rgba(${GREEN},${a.toFixed(3)})` : `rgba(${WHITE},${a.toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * 0.62, 0, TAU);
        ctx.fill();
      }
    }

    const baseDotWorld = screen ? 0.0082 : compact ? 0.0115 : 0.0086;

    // ─── 5. Project Checked-in Builders & Compute Nonlinear Dot ↔ Avatar Morph ───
    const fullAvatarRad = screen
      ? clamp(Math.min(W, H) * 0.048, 34, 56)
      : compact ? 22 : 25;
    const exitBottomY = H - (screen ? 22 : 90); // shrink back to dot neatly above interactive bottom dock

    const visibleNodes: Node[] = [];

    if (horizonTopY <= H + 12) for (const n of this.order) {
      // Strictly 1 active rotational copy per builder (handoff happens 300+ px off-screen → zero duplicates)
      const adir = this.pickHeroCopy(n.dir);
      n.activeDir = adir;
      const pr = project(adir[0], adir[1], adir[2]);
      if (!pr || pr.rz <= LIMB_Z + 0.006) {
        n.z = -1; n.morph = 0; n.rad = 0; n.la = 0;
        continue;
      }
      if (pr.sx < -40 || pr.sx > W + 40 || pr.sy < horizonTopY - 24 || pr.sy > H + 30) {
        n.z = -1; n.morph = 0; n.rad = 0; n.la = 0;
        continue;
      }

      n.sx = pr.sx;
      n.sy = pr.sy;
      n.z = pr.rz;
      n.depth = pr.depth;

      // Exact horizon Y directly above this column `sx` on the circular planet silhouette
      const dxCol = pr.sx - cx0;
      const discSpan = Math.max(0, planetR * planetR - dxCol * dxCol);
      const colHorizonY = cy0 - Math.sqrt(discSpan);
      const spanY = Math.max(120, exitBottomY - colHorizonY);
      // Normalized rolling progress: 0 = cresting upper horizon, 1 = rolling off bottom exit
      const u = (pr.sy - colHorizonY) / spanY;

      // Side-edge attenuation so avatars near the far left/right edges also shrink smoothly back into dots
      const edgeNorm = Math.abs(pr.sx - cx0) / (W * 0.5);
      const sideFactor = 1 - smooth(0.84, 1.01, edgeNorm);
      // Limb safety factor (ensures smooth emergence from the 3D horizon curve)
      const limbFactor = smooth(LIMB_Z + 0.008, LIMB_Z + 0.11, pr.rz);

      // ─── SIGNATURE NONLINEAR MORPH CURVE ───
      //   u ∈ [0.00, 0.03] → 0 (crisp glowing TRAE dot on the horizon)
      //   u ∈ [0.03, 0.21] → nonlinear easeOutBack bloom (dot expands rapidly with spring pop → circular avatar!)
      //   u ∈ [0.21, 0.78] → 1.0 (full crisp circular avatar cruising across the showcase dome)
      //   u ∈ [0.78, 0.98] → nonlinear easeInCubic collapse (circular avatar snaps smoothly back into a glowing dot!)
      //   u ≥ 0.98         → 0 (returns to dot before slipping off bottom)
      let morph = 0;
      if (u <= 0.03 || u >= 0.98) {
        morph = 0;
      } else if (u < 0.21) {
        const p = clamp((u - 0.03) / 0.18, 0, 1);
        morph = clamp(easeOutBack(p), 0, 1.08);
      } else if (u <= 0.78) {
        morph = 1;
      } else {
        const p = clamp((u - 0.78) / 0.20, 0, 1);
        morph = Math.max(0, 1 - easeInCubic(p));
      }

      // Apply arrival birth animation + search dim + side/limb envelope
      const birth = (this.reduced || n.id === this.hiddenId) ? 1 : easeOutBack(clamp((now - n.born) / 720, 0, 1));
      const env = Math.min(sideFactor, limbFactor);
      const searchScale = 1 - n.dim * 0.78;
      // Search-matched or "Me" builders stay slightly prouder
      const isMe = n.id === this.meId;
      const isSel = n.id === this.selected;
      const isHit = this.matches?.has(n.id) ?? false;
      const boost = isSel ? 1.18 : isMe ? 1.12 : isHit ? 1.1 : 1;

      // Subtle 3D depth scaling (closer foreground slightly larger than upper mid-horizon)
      const depthMul = clamp(1.85 / pr.depth, 0.78, 1.14);

      n.morph = clamp(morph * env * clamp(birth, 0, 1.15), 0, 1.12);
      const dotR = clamp(baseDotWorld * pr.inv * 0.72, 2.0, 4.2);
      const targetR = fullAvatarRad * depthMul * boost * searchScale;
      // Interpolate visual radius smoothly from pixel-dot radius → full circular avatar radius!
      n.rad = dotR + Math.max(0, targetR - dotR) * n.morph;

      visibleNodes.push(n);
    }

    // ─── 6. Lifted 3D Geodesic Team Arcs (between visible teamed builders) ───
    if (this.pairs.length) {
      ctx.lineCap = 'round';
      for (const pr of this.pairs) {
        if (pr.aId === this.hiddenId || pr.bId === this.hiddenId) continue;
        const A = this.nodes.get(pr.aId), B = this.nodes.get(pr.bId);
        if (!A || !B || A.z <= LIMB_Z || B.z <= LIMB_Z) continue;
        const vis = Math.min(A.morph, B.morph);
        if (vis < 0.12) continue;
        const da = A.activeDir, db = B.activeDir;
        const dotAB = da[0] * db[0] + da[1] * db[1] + da[2] * db[2];
        if (dotAB < 0.15) continue; // skip far-apart arcs so dome stays clean
        const mx = da[0] + db[0], my = da[1] + db[1], mz = da[2] + db[2];
        const mlen = Math.hypot(mx, my, mz) || 1;
        const lift = 1.05 + Math.max(0, 1 - dotAB) * 0.12;
        const cxCtrl = (mx / mlen) * lift, cyCtrl = (my / mlen) * lift, czCtrl = (mz / mlen) * lift;

        const dimmed = this.matches ? !this.matches.has(pr.aId) && !this.matches.has(pr.bId) : false;
        const base = pr.drawn ? GREEN : CYAN;
        const alpha = (pr.drawn ? 0.50 : 0.28) * Math.min(1, vis) * (dimmed ? 0.18 : 1);
        if (alpha < 0.03) continue;

        ctx.beginPath();
        const SEG = 18;
        let pen = false;
        for (let i = 0; i <= SEG; i++) {
          const u = i / SEG, w = 1 - u;
          const bx = w * w * da[0] + 2 * w * u * cxCtrl + u * u * db[0];
          const by = w * w * da[1] + 2 * w * u * cyCtrl + u * u * db[1];
          const bz = w * w * da[2] + 2 * w * u * czCtrl + u * u * db[2];
          const pt = project(bx, by, bz);
          if (!pt || pt.rz <= LIMB_Z - 0.02 || pt.sx < -120 || pt.sx > W + 120 || pt.sy > H + 60) {
            pen = false;
            continue;
          }
          if (!pen) { ctx.moveTo(pt.sx, pt.sy); pen = true; }
          else ctx.lineTo(pt.sx, pt.sy);
        }
        ctx.strokeStyle = `rgba(${base},${(alpha * 0.28).toFixed(3)})`;
        ctx.lineWidth = 3.2;
        ctx.stroke();
        ctx.strokeStyle = `rgba(${base},${alpha.toFixed(3)})`;
        ctx.lineWidth = 1.05;
        ctx.stroke();

        // Travelling light pulse along the team arc
        if (!this.reduced) {
          const u = (this.t * 0.24 + pr.phase) % 1, w = 1 - u;
          const bx = w * w * da[0] + 2 * w * u * cxCtrl + u * u * db[0];
          const by = w * w * da[1] + 2 * w * u * cyCtrl + u * u * db[1];
          const bz = w * w * da[2] + 2 * w * u * czCtrl + u * u * db[2];
          const pt = project(bx, by, bz);
          if (pt && pt.rz > LIMB_Z && pt.sx > -20 && pt.sx < W + 20 && pt.sy > -20 && pt.sy < H + 20) {
            const gr = clamp(0.011 * pt.inv, 4, 12) * (0.65 + 0.35 * Math.sin(u * Math.PI));
            ctx.globalAlpha = Math.min(1, alpha * 1.6);
            ctx.drawImage(pr.drawn ? this.glowGreen : this.glowCyan, pt.sx - gr, pt.sy - gr, gr * 2, gr * 2);
            ctx.globalAlpha = 1;
          }
        }
      }
    }

    // ─── 7. Draw Checked-in Builders (Painter-sorted: far horizon → close foreground) ───
    visibleNodes.sort((a, b) => b.depth - a.depth);
    const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.t * 2.6);

    for (const n of visibleNodes) {
      if (n.id === this.hiddenId) continue;
      const isMe = n.id === this.meId;
      const isSel = n.id === this.selected;
      const isHit = this.matches?.has(n.id) ?? false;
      const dimAlpha = 1 - n.dim * 0.72;
      const x = n.sx, y = n.sy, r = n.rad;
      const mVal = clamp(n.morph, 0, 1);

      // Phase A: Pure glowing TRAE-green dot (when morph < 0.08 — cresting horizon or exiting bottom)
      if (mVal < 0.08 || !this.medallions) {
        const dotRad = Math.max(2.0, r * 0.8);
        const glowR = dotRad * (3.0 + 0.6 * pulse);
        ctx.globalAlpha = (isMe || isSel ? 0.95 : 0.78) * dimAlpha;
        ctx.drawImage(isHit ? this.glowCyan : this.glowGreen, x - glowR, y - glowR, glowR * 2, glowR * 2);
        ctx.globalAlpha = 1;
        ctx.fillStyle = isMe || isSel ? `rgba(${WHITE},${dimAlpha.toFixed(2)})` : `rgba(${GREEN},${dimAlpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(x, y, dotRad, 0, TAU);
        ctx.fill();
        continue;
      }

      // Phase B: Nonlinear Morph Transition & Full Circular Avatar Medallion
      // Soft dark obsidian cushion right behind the circular avatar so ASCII glyphs gently step back
      if (mVal > 0.20) {
        const backR = r * 1.38;
        const backA = smooth(0.20, 0.55, mVal) * 0.86 * dimAlpha;
        const cushion = ctx.createRadialGradient(x, y, r * 0.68, x, y, backR);
        cushion.addColorStop(0, `rgba(2, 4, 6, ${backA.toFixed(3)})`);
        cushion.addColorStop(1, 'rgba(2, 4, 6, 0)');
        ctx.fillStyle = cushion;
        ctx.beginPath();
        ctx.arc(x, y, backR, 0, TAU);
        ctx.fill();
      }

      // Subtle ambient bloom halo during morph transition (peaks right as dot expands/collapses!)
      const transEnergy = Math.sin(mVal * Math.PI); // peaks at morph = 0.5
      if (transEnergy > 0.08 || isMe || isSel || isHit) {
        const col = isHit ? CYAN : isSel ? WHITE : GREEN;
        const haloR = r * (1.45 + transEnergy * 0.45 + (isMe ? 0.14 * pulse : 0));
        const haloA = (isMe ? 0.42 : isSel ? 0.36 : isHit ? 0.36 : 0.28 * transEnergy) * dimAlpha;
        const grd = ctx.createRadialGradient(x, y, r * 0.4, x, y, haloR);
        grd.addColorStop(0, `rgba(${col},${haloA.toFixed(3)})`);
        grd.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = grd;
        ctx.beginPath();
        ctx.arc(x, y, haloR, 0, TAU);
        ctx.fill();
      }

      // Draw pre-baked crisp circular 3D developer medallion
      const imgAlpha = smooth(0.08, 0.34, mVal) * dimAlpha;
      if (imgAlpha > 0.02) {
        const med = this.medallions[n.avatarIdx];
        ctx.globalAlpha = imgAlpha;
        ctx.drawImage(med, x - r, y - r, r * 2, r * 2);
        ctx.globalAlpha = 1;
      }

      // During early emergence / late collapse (mVal < 0.38), blend the glowing TRAE dot core seamlessly over the shrinking circle
      if (mVal < 0.38) {
        const dotBlend = (1 - mVal / 0.38) * dimAlpha;
        ctx.fillStyle = `rgba(${GREEN},${(dotBlend * 0.88).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(x, y, r * (0.45 + 0.55 * (1 - mVal / 0.38)), 0, TAU);
        ctx.fill();
      }

      // Crisp circular border ring (emerald during transition/me, refined glass hairline at steady state)
      const ringColor = isMe
        ? `rgba(${GREEN},${(0.92 * dimAlpha).toFixed(2)})`
        : isSel
          ? `rgba(${WHITE},${(0.95 * dimAlpha).toFixed(2)})`
          : isHit
            ? `rgba(${CYAN},${(0.90 * dimAlpha).toFixed(2)})`
            : transEnergy > 0.25
              ? `rgba(${GREEN},${((0.35 + 0.55 * transEnergy) * dimAlpha).toFixed(2)})`
              : `rgba(255,255,255,${(0.24 * dimAlpha).toFixed(2)})`;

      ctx.strokeStyle = ringColor;
      ctx.lineWidth = screen ? (isMe || isSel ? 2.6 : 1.8) : (isMe || isSel ? 2.0 : 1.25);
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.stroke();

      // Tiny TRAE-green status beacon dot at bottom-right of "me" or newly teamed builders
      if (mVal > 0.65 && (isMe || n.p.teamId)) {
        const bx = x + r * 0.72, by = y + r * 0.72;
        const br = screen ? clamp(r * 0.16, 4.5, 7.5) : clamp(r * 0.16, 3.0, 4.5);
        ctx.fillStyle = '#040608';
        ctx.beginPath();
        ctx.arc(bx, by, br + 1.4, 0, TAU);
        ctx.fill();
        ctx.fillStyle = `rgba(${GREEN},${dimAlpha.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(bx, by, br, 0, TAU);
        ctx.fill();
      }
    }

    // ─── 8. Arrival TRAE-Green Shockwave Ripples ───
    if (this.pulses.length) {
      this.pulses = this.pulses.filter((p) => now - p.t0 < IGNITE_MS);
      for (const p of this.pulses) {
        if (now < p.t0) continue;
        const pt = project(p.dir[0], p.dir[1], p.dir[2]);
        if (!pt || pt.rz <= LIMB_Z) continue;
        const e = easeOutCubic((now - p.t0) / IGNITE_MS);
        const col = p.warm ? GREEN : WHITE;
        const rPulse = fullAvatarRad * (0.7 + e * 2.4);
        ctx.strokeStyle = `rgba(${col},${(0.88 * (1 - e)).toFixed(3)})`;
        ctx.lineWidth = 2 * (1 - e * 0.5);
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, rPulse, 0, TAU);
        ctx.stroke();
      }
    }

    // ─── 9. Collision-Culled Floating Name Pills (appear cleanly only while avatar is bloomed) ───
    type Cand = { n: Node; pr: number; a: number; x: number; y: number; w: number; h: number };
    const cands: Cand[] = [];
    const fontPx = screen ? clamp(Math.round(H / 40), 18, 28) : 11.5;
    const budget = screen ? 24 : 18;

    for (const n of visibleNodes) {
      if (n.id === this.hiddenId) { n.la = 0; continue; }
      if (n.morph < 0.55 || n.rad < 15) { n.la = 0; continue; }
      if (n.sx < 24 || n.sx > W - 24 || n.sy < horizonTopY + 12 || n.sy > exitBottomY - 6) { n.la = 0; continue; }
      const isMe = n.id === this.meId;
      const pinned = isMe || n.id === this.selected || (this.matches?.has(n.id) ?? false);
      const a = (pinned ? 1 : smooth(0.55, 0.88, n.morph)) * (1 - n.dim * 0.85);
      if (a < 0.05) { n.la = 0; continue; }

      const text = isMe && this.opts.meLabel ? `${n.p.name} · ${this.opts.meLabel}` : n.p.name;
      const key = `${text}|${fontPx}|${isMe}|${dpr}`;
      if (n.labelKey !== key || !n.label) {
        n.label = makeLabel(text, fontPx, dpr, isMe ? `rgb(${GREEN})` : 'rgba(252,253,255,0.96)', isMe);
        n.labelKey = key;
      }
      const lw = n.label.width / dpr, lh = n.label.height / dpr;
      const x = clamp(n.sx - lw / 2, 8, Math.max(8, W - lw - 8));
      const y = n.sy + n.rad + (screen ? 8 : 5);
      const pr = (isMe ? 0 : n.id === this.selected ? 1 : (this.matches?.has(n.id) ?? false) ? 2 : 3) + (1 - n.morph) + n.depth * 0.1;
      cands.push({ n, pr, a, x, y, w: lw, h: lh });
    }
    cands.sort((p, q) => p.pr - q.pr);

    const boxes: number[] = [];
    if (!screen) boxes.push(0, 0, W, compact ? 132 : 120, 0, H - 102, W, H);
    else boxes.push(0, 0, W * 0.38, H * 0.14, W * 0.62, 0, W, H * 0.14);

    // Also reserve avatar circles as exclusion zones so labels never cover another builder's face!
    for (const n of visibleNodes) {
      if (n.morph > 0.45 && n.rad > 14) {
        boxes.push(n.sx - n.rad, n.sy - n.rad, n.sx + n.rad, n.sy + n.rad);
      }
    }

    let shown = 0;
    const step = this.reduced ? 1 : 0.22;
    for (const cd of cands) {
      const pinned = cd.pr < 3;
      const x0 = cd.x - 3, y0 = cd.y - 2, x1 = cd.x + cd.w + 3, y1 = cd.y + cd.h + 2;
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
