import type { PublicParticipant, PublicTeam } from '../types';

/**
 * Participant universe — Canvas 2D engine (no React inside the frame loop).
 *
 * Zoomed out, ~2000 placeholder stars and every participant's planet together draw the TRAE mark
 * (a pixel frame with a stepped notch and two diamond "eyes"). Zoomed in, each planet is a person.
 * A check-in takes over a slot inside the mark: the star there ignites into a planet.
 *
 * Performance notes
 *  - stars are drawn as batched paths (one fill per tint × quantised alpha), culled to the viewport; deep static
 *    stars and the nebula live in an offscreen layer redrawn only when the view changes; glows are tinted sprites
 *  - people are additive glow sprites from afar and crossfade into pre-rendered planet sprites (two size buckets,
 *    the detailed one built lazily) as you zoom in
 *  - devicePixelRatio is capped at 2; the far starfield is a static layer moved by CSS transform
 *  - rAF pauses while the tab is hidden; prefers-reduced-motion freezes orbits/twinkle and renders on demand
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
  r: number;
  family: number;
  spriteKey: string;
  small: HTMLCanvasElement | null;
  big: HTMLCanvasElement | null;
  tint: number;              // star tint bucket (PCOL) when seen from afar
  lum: number;               // star brightness 0..1
  label: HTMLCanvasElement | null;
  labelKey: string;
  slot: number;              // index into the logo's person slots
  order: number;             // check-in order
  x: number; y: number;      // current world position
  placed: boolean;
  born: number;              // ms timestamp; animation start
  ignite: boolean;           // true → arrived live: the star at its slot ignites
  phase: number;
  sx: number; sy: number;    // last projected screen position (css px)
  dim: number;               // 0..1 animated dimming when a search is active
  la: number;                // 0..1 label visibility after collision culling
};

type Group = { teamId: string; ids: string[]; drawn: boolean; cx: number; cy: number; placed: boolean; phase: number; speed: number };

const TAU = Math.PI * 2;
const ORBIT_R = 17;
const IGNITE_MS = 1100;
const IVORY = '241,236,223';
const WARM = '235,187,120';
const INDIGO = '142,170,245';

/** zoom ratio (scale / fit scale) over which a person crossfades from star to planet */
const STAR_Z0 = 1.3, STAR_Z1 = 2.3;
/** how much a star at depth 1 lags the camera when panning (parallax) */
const PARALLAX = 0.09;
// placeholder star tints: ivory, blue-white, lavender, a whisper of teal
const GCOL: [number, number, number][] = [[241, 236, 223], [196, 212, 255], [182, 168, 250], [150, 220, 206]];
// people-star tints: warm white, pale gold, blue-white, faint rose
const PCOL: [number, number, number][] = [[255, 240, 218], [255, 218, 164], [204, 222, 255], [255, 208, 222]];
const ALPHA_LEVELS = 12;     // star alphas are quantised (sqrt-spaced) so each tint/level is one batched fill

/* ───────── the mark, in a 7 × 5 cell grid ───────── */
const U = 150;               // world units per cell
const LOGO_W = 7 * U, LOGO_H = 5 * U;
// [x0, y0, x1, y1] in cells: top bar, right bar, left bar (stops one cell short), bottom bar (starts one cell in)
const BARS: [number, number, number, number][] = [[0, 0, 7, 1], [6, 1, 7, 5], [0, 1, 1, 4], [1, 4, 6, 5]];
const EYES: [number, number, number][] = [[2.75, 2.5, 0.74], [4.72, 2.5, 0.74]]; // cx, cy, half-diagonal

/** world → inside the mark? `inset` (world units) shrinks the shape. */
function inLogo(wx: number, wy: number, inset = 0): boolean {
  const x = wx / U + 3.5, y = wy / U + 2.5, m = inset / U;
  for (const [cx, cy, r] of EYES) if (Math.abs(x - cx) + Math.abs(y - cy) <= r - m * 1.3) return true;
  if (x < m || x > 7 - m || y < m || y > 5 - m) return false;         // outside the outer frame
  if (x < 1 + m && y > 4 - m) return false;                            // the stepped notch (bottom-left)
  if (x > 1 - m && x < 6 + m && y > 1 - m && y < 4 + m) return false;  // the hollow inside
  return true;
}

// Curated planet palette: families of three related tones [hue, saturation, lightness].
// Teammates share a family; the variant comes from the person.
const FAMILIES: [number, number, number][][] = [
  [[226, 52, 62], [218, 44, 54], [234, 42, 70]],   // indigo
  [[202, 42, 56], [190, 36, 54], [208, 32, 66]],   // calico blue
  [[42, 34, 78], [36, 42, 70], [48, 26, 84]],      // ivory / sand
  [[18, 46, 62], [12, 40, 56], [26, 50, 68]],      // terracotta
  [[338, 30, 66], [322, 24, 64], [348, 34, 70]],   // rose
  [[152, 22, 60], [166, 24, 56], [140, 18, 66]],   // sage
  [[262, 32, 70], [250, 36, 66], [272, 26, 72]],   // lilac
];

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

/* ───────── star sprites ───────── */

/** soft round glow with a hot white core, one per tint (drawn with 'lighter') */
function paintGlow([r, g, b]: [number, number, number], core: number): HTMLCanvasElement {
  const S = 64, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  const gr = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  gr.addColorStop(0, `rgba(255,255,255,${core})`);
  gr.addColorStop(0.07, `rgba(${r},${g},${b},${0.9 * core})`);
  gr.addColorStop(0.2, `rgba(${r},${g},${b},0.32)`);
  gr.addColorStop(0.48, `rgba(${r},${g},${b},0.07)`);
  gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
  x.fillStyle = gr;
  x.fillRect(0, 0, S, S);
  return c;
}

/** a subtle four-point glint for the few brightest stars */
function paintGlint([r, g, b]: [number, number, number]): HTMLCanvasElement {
  const S = 96, c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  for (const vertical of [false, true]) {
    const lg = vertical ? x.createLinearGradient(0, 0, 0, S) : x.createLinearGradient(0, 0, S, 0);
    lg.addColorStop(0, `rgba(${r},${g},${b},0)`);
    lg.addColorStop(0.5, `rgba(${r},${g},${b},0.75)`);
    lg.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = lg;
    if (vertical) x.fillRect(S / 2 - 1, 0, 2, S); else x.fillRect(0, S / 2 - 1, S, 2);
  }
  return c;
}

/** signed distance to the mark, in cells (negative inside) — boxes and diamonds unioned by min */
function logoSD(x: number, y: number): [number, boolean] {
  let best = Infinity, eye = false;
  for (const [x0, y0, x1, y1] of BARS) {
    const hx = (x1 - x0) / 2, hy = (y1 - y0) / 2;
    const qx = Math.abs(x - (x0 + hx)) - hx, qy = Math.abs(y - (y0 + hy)) - hy;
    const d = Math.max(qx, qy); // Chebyshev: corners stay square outside, rectangular inside
    if (d < best) { best = d; eye = false; }
  }
  for (const [cx, cy, r] of EYES) {
    const d = (Math.abs(x - cx) + Math.abs(y - cy) - r) / Math.SQRT2;
    if (d < best) { best = d; eye = true; }
  }
  return [best, eye];
}

/** clockwise flow direction along the frame (or a swirl inside an eye), unit vector in world axes */
function flowDir(x: number, y: number, eye: boolean): [number, number] {
  let nx: number, ny: number;
  if (eye) {
    // follow the diamond's own edges (L1 contours), not a circle
    const e = x < 3.75 ? EYES[0] : EYES[1];
    nx = Math.sign(x - e[0]) || 1; ny = Math.sign(y - e[1]) || 1;
  } else {
    // nearest point on the frame's centre rectangle (0.5..6.5 × 0.5..4.5); outward normal → tangent
    const L = 0.5, R = 6.5, T = 0.5, B = 4.5;
    const cx = clamp(x, L, R), cy = clamp(y, T, B);
    if (cx !== x || cy !== y) { nx = x - cx; ny = y - cy; }
    else {
      const d = [y - T, R - x, B - y, x - L];
      const k = d.indexOf(Math.min(...d));
      [nx, ny] = [[0, -1], [1, 0], [0, 1], [-1, 0]][k];
    }
  }
  const l = Math.hypot(nx, ny) || 1;
  return [-ny / l, nx / l];
}

/* ───────── planet sprites ───────── */

const SPRITE_SPAN = 2.3; // sprite half-size in planet radii (room for glow and rings)

/**
 * One refined little world: sphere shading from a single light (upper left), soft terminator,
 * darker limb, thin atmospheric rim, and a quiet surface (gas bands / speckled rock / ice).
 * `R` is the radius in sprite pixels; detail is dropped when the sprite is tiny.
 */
function paintPlanet(id: string, family: number, R: number): HTMLCanvasElement {
  const rand = rng(hash32(id));
  const fam = FAMILIES[family];
  const [h0, s0, l0] = fam[Math.floor(rand() * fam.length)];
  const hue = h0 + (rand() - 0.5) * 8, sat = s0, lit = l0;
  const kind = rand() < 0.45 ? 'gas' : rand() < 0.55 ? 'rock' : 'ice';
  const ringed = rand() < 0.2;
  const tilt = (rand() - 0.5) * 0.9;
  const detail = R >= 14;
  const half = Math.ceil(R * SPRITE_SPAN);
  const c = document.createElement('canvas');
  c.width = c.height = half * 2;
  const g = c.getContext('2d')!;
  g.translate(half, half);
  const hsl = (dh: number, ds: number, dl: number, a = 1) =>
    `hsla(${hue + dh},${clamp(sat + ds, 0, 100)}%,${clamp(lit + dl, 0, 100)}%,${a})`;

  // atmosphere: a soft halo hugging the limb
  const halo = g.createRadialGradient(0, 0, R * 0.94, 0, 0, R * 1.36);
  halo.addColorStop(0, hsl(0, 10, 12, 0.26));
  halo.addColorStop(1, hsl(0, 10, 12, 0));
  g.fillStyle = halo;
  g.beginPath(); g.arc(0, 0, R * 1.36, 0, TAU); g.fill();

  const ring = (front: boolean) => {
    if (!ringed) return;
    g.save();
    g.rotate(-0.38 + tilt * 0.3);
    g.scale(1, 0.3);
    for (const [rr, w, a] of [[1.62, 0.1, 0.5], [1.86, 0.045, 0.3]] as const) {
      g.strokeStyle = hsl(14, -12, 22, a);
      g.lineWidth = Math.max(0.8, R * w);
      g.beginPath();
      g.arc(0, 0, R * rr, front ? 0 : Math.PI, front ? Math.PI : TAU);
      g.stroke();
    }
    g.restore();
  };
  ring(false);

  g.save();
  g.beginPath(); g.arc(0, 0, R, 0, TAU); g.clip();
  // base tone
  g.fillStyle = hsl(0, 0, kind === 'ice' ? 8 : 0);
  g.fillRect(-R, -R, R * 2, R * 2);

  // surface
  g.save();
  g.rotate(tilt);
  if (kind === 'gas') {
    const n = detail ? 7 + Math.floor(rand() * 4) : 4;
    let y = -R;
    for (let i = 0; i < n; i++) {
      const hgt = (R * 2 / n) * (0.6 + rand() * 0.9);
      g.fillStyle = rand() > 0.5 ? hsl(10, 4, 12, 0.1 + rand() * 0.16) : hsl(-12, 6, -16, 0.1 + rand() * 0.18);
      g.beginPath(); g.ellipse(0, y + hgt / 2, R * 1.2, hgt / 2, 0, 0, TAU); g.fill();
      y += hgt * 0.9;
    }
    if (detail) { // one quiet storm
      g.fillStyle = hsl(18, 8, 16, 0.22);
      g.beginPath(); g.ellipse((rand() - 0.5) * R * 0.9, (rand() - 0.2) * R * 0.6, R * 0.2, R * 0.1, 0, 0, TAU); g.fill();
    }
  } else if (kind === 'rock') {
    const n = detail ? 46 : 12;
    for (let i = 0; i < n; i++) {
      const a = rand() * TAU, d = Math.sqrt(rand()) * R;
      g.fillStyle = rand() > 0.45 ? hsl(-8, -6, -20, 0.1 + rand() * 0.12) : hsl(8, 0, 14, 0.08 + rand() * 0.1);
      g.beginPath(); g.arc(Math.cos(a) * d, Math.sin(a) * d, R * (0.04 + rand() * 0.14), 0, TAU); g.fill();
    }
    if (detail) for (let i = 0; i < 3; i++) { // shallow craters: dark bowl, lit far rim
      const a = rand() * TAU, d = Math.sqrt(rand()) * R * 0.7, cr = R * (0.08 + rand() * 0.1);
      const x = Math.cos(a) * d, y = Math.sin(a) * d;
      g.fillStyle = hsl(-6, -4, -24, 0.26);
      g.beginPath(); g.arc(x, y, cr, 0, TAU); g.fill();
      g.strokeStyle = hsl(6, 0, 18, 0.22); g.lineWidth = Math.max(0.6, R * 0.025);
      g.beginPath(); g.arc(x, y, cr, 0.2, 2.2); g.stroke();
    }
  } else {
    // ice: pale swirls and a polar cap
    g.lineCap = 'round';
    const n = detail ? 6 : 3;
    for (let i = 0; i < n; i++) {
      g.strokeStyle = rand() > 0.4 ? `rgba(255,255,255,${0.1 + rand() * 0.12})` : hsl(-10, 10, -18, 0.12);
      g.lineWidth = R * (0.06 + rand() * 0.12);
      const y = (rand() - 0.5) * R * 1.6;
      g.beginPath(); g.ellipse((rand() - 0.5) * R * 0.5, y, R * (0.6 + rand() * 0.6), R * (0.1 + rand() * 0.16), 0, rand() * 3, 3 + rand() * 3); g.stroke();
    }
    g.fillStyle = 'rgba(255,255,255,0.26)';
    g.beginPath(); g.ellipse(0, -R * 0.94, R * 0.62, R * 0.24, 0, 0, TAU); g.fill();
  }
  g.restore();

  // light: broad soft highlight on the lit hemisphere
  const lx = -R * 0.42, ly = -R * 0.48;
  const lightG = g.createRadialGradient(lx, ly, 0, lx, ly, R * 1.25);
  lightG.addColorStop(0, 'rgba(255,250,240,0.5)');
  lightG.addColorStop(0.3, 'rgba(255,250,240,0.14)');
  lightG.addColorStop(1, 'rgba(255,250,240,0)');
  g.fillStyle = lightG;
  g.fillRect(-R, -R, R * 2, R * 2);
  // shadow: soft terminator sweeping to a dark far side
  const shade = g.createRadialGradient(lx * 1.05, ly * 1.05, R * 0.5, lx * 0.5, ly * 0.5, R * 1.7);
  shade.addColorStop(0, 'rgba(6,8,22,0)');
  shade.addColorStop(0.5, 'rgba(6,8,22,0.58)');
  shade.addColorStop(1, 'rgba(6,8,22,0.95)');
  g.fillStyle = shade;
  g.fillRect(-R, -R, R * 2, R * 2);
  // limb darkening
  const limb = g.createRadialGradient(0, 0, R * 0.72, 0, 0, R);
  limb.addColorStop(0, 'rgba(6,8,22,0)');
  limb.addColorStop(1, 'rgba(6,8,22,0.34)');
  g.fillStyle = limb;
  g.fillRect(-R, -R, R * 2, R * 2);
  g.restore();

  // thin atmospheric rim on the lit edge
  const rim = g.createLinearGradient(-R, -R, R * 0.4, R * 0.4);
  rim.addColorStop(0, hsl(0, 14, 26, 0.75));
  rim.addColorStop(1, hsl(0, 14, 26, 0));
  g.strokeStyle = rim;
  g.lineWidth = Math.max(0.7, R * 0.045);
  g.beginPath(); g.arc(0, 0, R - g.lineWidth * 0.4, 0, TAU); g.stroke();

  ring(true);
  return c;
}

function makeLabel(text: string, px: number, dpr: number, color: string, bold: boolean): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const g = c.getContext('2d')!;
  const font = `${bold ? 650 : 500} ${px}px "PingFang SC","HarmonyOS Sans SC","Microsoft YaHei",system-ui,sans-serif`;
  g.font = font;
  const w = Math.ceil(g.measureText(text).width) + 10;
  const h = Math.ceil(px * 1.5);
  c.width = Math.ceil(w * dpr);
  c.height = Math.ceil(h * dpr);
  g.scale(dpr, dpr);
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(4,6,16,0.95)';
  g.shadowBlur = 4;
  g.fillStyle = color;
  g.fillText(text, w / 2, h / 2);
  g.fillText(text, w / 2, h / 2); // second pass strengthens the dark halo for legibility
  return c;
}

/* ───────── slots inside the mark ───────── */

/** Jittered hex lattice clipped to the mark. Scan order is deterministic. */
function lattice(spacing: number, inset: number, jitter: number, seed: number): number[] {
  const out: number[] = [];
  const rand = rng(seed);
  const dy = spacing * 0.866;
  let row = 0;
  for (let y = -LOGO_H / 2; y <= LOGO_H / 2; y += dy, row++) {
    for (let x = -LOGO_W / 2 + (row % 2 ? spacing / 2 : 0); x <= LOGO_W / 2; x += spacing) {
      const px = x + (rand() - 0.5) * jitter, py = y + (rand() - 0.5) * jitter;
      if (inLogo(px, py, inset)) out.push(px, py);
    }
  }
  return out;
}

const NEB_MARGIN = 1.5; // cells of feathering room around the mark
/**
 * A soft nebula/dust layer along the bars: many overlapping radial blobs summed with 'lighter',
 * tinted indigo → violet → faint teal around the frame, painted once at low resolution.
 */
function paintNebula(): HTMLCanvasElement {
  const px = 30; // pixels per cell — tiny; it is only ever a soft wash
  const c = document.createElement('canvas');
  c.width = Math.round((7 + NEB_MARGIN * 2) * px);
  c.height = Math.round((5 + NEB_MARGIN * 2) * px);
  const g = c.getContext('2d')!;
  g.globalCompositeOperation = 'lighter';
  const o = NEB_MARGIN * px;
  const rand = rng(31337);
  const stops: [number, number, number][] = [[92, 122, 236], [140, 108, 232], [84, 132, 230], [74, 168, 186]];
  const tint = (u: number): [number, number, number] => {
    const f = (((u % 1) + 1) % 1) * stops.length, i = Math.floor(f), k = f - i;
    const e = k * k * (3 - 2 * k), A = stops[i], B = stops[(i + 1) % stops.length];
    return [0, 1, 2].map((j) => Math.round(A[j] + (B[j] - A[j]) * e)) as [number, number, number];
  };
  const blob = (cx: number, cy: number, r: number, [cr, cg, cb]: [number, number, number], a: number) => {
    const x = o + cx * px, y = o + cy * px, R = r * px;
    const gr = g.createRadialGradient(x, y, 0, x, y, R);
    gr.addColorStop(0, `rgba(${cr},${cg},${cb},${a})`);
    gr.addColorStop(0.45, `rgba(${cr},${cg},${cb},${a * 0.45})`);
    gr.addColorStop(1, `rgba(${cr},${cg},${cb},0)`);
    g.fillStyle = gr;
    g.fillRect(x - R, y - R, R * 2, R * 2);
  };
  for (const [x0, y0, x1, y1] of BARS) {
    const horiz = x1 - x0 > y1 - y0;
    const len = horiz ? x1 - x0 : y1 - y0;
    for (let d = 0.35; d <= len - 0.35; d += 0.2) {
      const across = (rand() - 0.5) * 0.36;
      const cx = horiz ? x0 + d : (x0 + x1) / 2 + across;
      const cy = horiz ? (y0 + y1) / 2 + across : y0 + d;
      const u = Math.atan2(cy - 2.5, cx - 3.5) / TAU + 0.5 + (rand() - 0.5) * 0.08;
      blob(cx, cy, 0.46 + rand() * 0.22, tint(u), 0.05 + rand() * 0.035);
    }
  }
  for (const [cx, cy, r] of EYES) {
    // nested diamonds summed additively: a soft diamond, brighter toward the centre
    const [cr, cg, cb] = tint(0.3);
    for (let k = 0; k < 8; k++) {
      const q = r * (1.16 - k * 0.1) * px, x = o + cx * px, y = o + cy * px;
      g.fillStyle = `rgba(${cr},${cg},${cb},0.035)`;
      g.beginPath(); g.moveTo(x, y - q); g.lineTo(x + q, y); g.lineTo(x, y + q); g.lineTo(x - q, y); g.closePath(); g.fill();
    }
  }
  return c;
}

/**
 * The stars that draw the mark, as flat typed arrays (structure of arrays).
 * Each star has a base position, a short drift path along the frame's flow (it fades in at one end and out
 * at the other, so the bars seem to stream), a brightness from a power law, a size, a tint, a twinkle and a depth.
 * Deep, faint stars are `far`: no drift or twinkle, so they live in a cached layer redrawn only when the camera moves.
 */
type Galaxy = {
  n: number;
  x: Float32Array; y: Float32Array;   // base position (world)
  dx: Float32Array; dy: Float32Array; // drift path (world, centred on the base)
  spd: Float32Array; ph: Float32Array; // drift cycles per second, phase
  tr: Float32Array; tp: Float32Array; ta: Float32Array; // twinkle rate, phase, amplitude
  lum: Float32Array; sz: Float32Array; d: Float32Array;
  col: Uint8Array; far: Uint8Array; hidden: Uint8Array;
  bright: number[];                    // indices that get a glow sprite
  glint: number[];                     // indices that also get a four-point glint
  // per-frame scratch
  sx: Float32Array; sy: Float32Array; ss: Float32Array; sa: Float32Array; sk: Int16Array;
};

export class UniverseEngine {
  private canvas: HTMLCanvasElement;
  private stars: HTMLCanvasElement | null;
  private ctx: CanvasRenderingContext2D;
  private opts: UniverseOptions;
  private nodes = new Map<string, Node>();
  private order: Node[] = [];
  private groups: Group[] = [];
  private groupOf = new Map<string, Group>();
  private meId: string | null = null;
  private selected: string | null = null;
  private matches: Set<string> | null = null;
  private W = 1; private H = 1; private dpr = 1;
  private cam = { x: 0, y: 0, s: 0.3 };
  private tgt = { x: 0, y: 0, s: 0.3 };
  private fitS = 0.3;
  private raf = 0;
  private last = 0;
  private t = 0; // animated seconds (frozen under reduced motion)
  private dirty = true;
  private reduced: boolean;
  private loaded = false;
  private userMoved = false;
  private ro: ResizeObserver;
  private mq: MediaQueryList;
  private pointers = new Map<number, { x: number; y: number }>();
  private gesture: { startX: number; startY: number; moved: boolean; t0: number; pinchD: number; vx: number; vy: number; lt: number } | null = null;
  private pulses: { x: number; y: number; t0: number; warm: boolean }[] = [];
  private destroyed = false;
  private slotSpacing = 64;
  private slots: number[] = [];      // person slots: x0,y0,x1,y1…
  private field: Galaxy;
  private nebula: HTMLCanvasElement | null = null;
  private farCache: HTMLCanvasElement | null = null;   // nebula + deep static stars, redrawn only when the view changes
  private farKey = '';
  private farVer = 0;
  private home = { x: 0, y: 0 };                         // the fitted camera; parallax is measured from here
  private gGlow = GCOL.map((c) => paintGlow(c, 0.8));
  private gGlint = GCOL.map((c) => paintGlint(c));
  private pGlow = PCOL.map((c) => paintGlow(c, 1));

  constructor(canvas: HTMLCanvasElement, stars: HTMLCanvasElement | null, opts: UniverseOptions) {
    this.canvas = canvas;
    this.stars = stars;
    this.opts = opts;
    this.ctx = canvas.getContext('2d')!;
    this.mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = this.mq.matches;
    this.mq.addEventListener?.('change', this.onMotionPref);
    this.slots = lattice(this.slotSpacing, 22, 10, 7);
    this.field = this.buildStars();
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

  /* ───────── stars that draw the mark ───────── */

  private buildStars(): Galaxy {
    // denser on the big screen, where each star covers more pixels of the wall
    const N = this.opts.mode === 'screen' ? 3000 : 2500;
    const rand = rng(4242);
    const F = () => new Float32Array(N);
    const G: Galaxy = {
      n: N, x: F(), y: F(), dx: F(), dy: F(), spd: F(), ph: F(), tr: F(), tp: F(), ta: F(), lum: F(), sz: F(), d: F(),
      col: new Uint8Array(N), far: new Uint8Array(N), hidden: new Uint8Array(N), bright: [], glint: [],
      sx: F(), sy: F(), ss: F(), sa: F(), sk: new Int16Array(N),
    };
    // density across a bar: a dense luminous core line, thinning to feathered edges that spill a little past the bar
    const density = (q: number) => q >= 0 ? 0.13 + 0.87 * Math.exp(-(((1 - Math.min(q, 1)) / 0.55) ** 2)) : 0.15 * Math.exp(-((q / 0.3) ** 2));
    let i = 0, guard = 0;
    while (i < N && guard++ < N * 60) {
      const cx = -0.7 + rand() * 8.4, cy = -0.7 + rand() * 6.4; // cells
      const [sd, eye] = logoSD(cx, cy);
      const q = -sd / 0.5; // 1 on the core line, 0 on the edge, negative outside
      // eyes: falloff in the diamond's own L1 metric — a crisp edge, an outline band along the four edges, a bright core
      let ed = 0, outline = 0;
      if (eye) {
        const [ex, ey, er] = cx < 3.75 ? EYES[0] : EYES[1];
        ed = 1 - (Math.abs(cx - ex) + Math.abs(cy - ey)) / er; // 1 centre, 0 edge, <0 outside
        outline = Math.exp(-(((ed - 0.07) / 0.09) ** 2));
      }
      const dens = eye
        ? (ed >= 0 ? 0.32 + 0.75 * outline + 0.4 * ed * ed : 1.07 * Math.exp(-((ed / 0.045) ** 2)))
        : density(q);
      if (rand() * 1.1 > dens) continue;
      const wx = (cx - 3.5) * U, wy = (cy - 2.5) * U;
      const core = eye ? Math.max(outline * 0.9, clamp(ed, 0, 1)) : clamp(q, 0, 1);
      // brightness: power law (many faint, few bright), lifted on the core line and in the eyes
      let lum = (0.34 + 0.66 * Math.pow(rand(), 2.6)) * (0.62 + 0.38 * core) * (eye ? 1.15 : 1);
      lum = Math.min(1, lum);
      const d = rand();
      const far = d > 0.6 && lum < 0.5 ? 1 : 0;
      G.x[i] = wx; G.y[i] = wy;
      G.lum[i] = lum; G.d[i] = d; G.far[i] = far;
      G.sz[i] = (0.85 + lum * 1.6 + rand() * 0.35) * (1 - 0.35 * d);
      const r = rand();
      G.col[i] = r < 0.5 ? 0 : r < 0.78 ? 1 : r < 0.92 ? 2 : 3;
      G.tr[i] = 0.5 + rand() * 1.8; G.tp[i] = rand() * TAU; G.ta[i] = 0.18 + rand() * 0.34 * (1 - lum * 0.5);
      if (!far) {
        // drift: a short stretch of the clockwise stream; never carried out of the soft silhouette
        const [fx, fy] = flowDir(cx, cy, eye);
        let travel = eye ? 14 + rand() * 14 : 50 + rand() * 30;
        for (let k = 0; k < 4; k++) {
          const h = travel / 2;
          if (inLogo(wx + fx * h, wy + fy * h, -26) && inLogo(wx - fx * h, wy - fy * h, -26)) break;
          travel = k === 3 ? 0 : travel / 2;
        }
        G.dx[i] = fx * travel; G.dy[i] = fy * travel;
        const v = 3.5 + rand() * 3; // world units per second
        G.spd[i] = travel > 0 ? v / travel : 0.05;
        G.ph[i] = rand();
        if (lum > 0.62) G.bright.push(i);
        if (lum > 0.86 && rand() < 0.45) G.glint.push(i);
      }
      i++;
    }
    G.n = i;
    return G;
  }

  /** hide the stars a person (or an orbiting pair) now covers — that star has "ignited" */
  private maskStars() {
    const homes: number[] = [];
    const seen = new Set<Group>();
    for (const n of this.order) {
      const g = this.groupOf.get(n.id);
      if (g && g.ids.length > 1) {
        if (seen.has(g)) continue;
        seen.add(g);
        const [x, y] = this.homeOf(n);
        homes.push(x, y, ORBIT_R * 0.45 + n.r + 1);
      } else {
        const [x, y] = this.homeOf(n);
        homes.push(x, y, n.r + 1);
      }
    }
    const G = this.field;
    for (let i = 0; i < G.n; i++) {
      const x = G.x[i], y = G.y[i];
      let h = 0;
      for (let k = 0; k < homes.length; k += 3) {
        const dx = x - homes[k], dy = y - homes[k + 1], rr = homes[k + 2];
        if (dx * dx + dy * dy < rr * rr) { h = 1; break; }
      }
      G.hidden[i] = h;
    }
    this.farVer++;
  }

  /* ───────── data ───────── */

  setData(people: PublicParticipant[], teams: PublicTeam[], meId: string | null) {
    const now = performance.now();
    const sorted = [...people].sort((a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1));
    const seen = new Set<string>();
    const first = !this.loaded;
    this.meId = meId;

    // keep at least ~15% of the slots free; a tighter lattice only when the room really fills up
    while (sorted.length > (this.slots.length / 2) * 0.85 && this.slotSpacing > 30) {
      this.slotSpacing *= 0.86;
      this.slots = lattice(this.slotSpacing, 20, 8, 7);
      for (const n of this.nodes.values()) n.slot = -1;
    }
    const M = this.slots.length / 2;
    const taken = new Uint8Array(M);
    for (const p of sorted) { const n = this.nodes.get(p.id); if (n && n.slot >= 0) taken[n.slot] = 1; }

    sorted.forEach((p, i) => {
      seen.add(p.id);
      let n = this.nodes.get(p.id);
      const family = hash32(p.teamId ?? p.id) % FAMILIES.length;
      if (!n) {
        const h = hash32(p.id);
        n = {
          id: p.id, p, r: 8 + ((h >>> 8) % 1000) / 1000 * 4.5 + Math.min(p.skills.length, 5) * 0.3,
          family, spriteKey: '', small: null, big: null, label: null, labelKey: '',
          tint: [0, 0, 0, 1, 1, 2, 2, 3][(h >>> 14) % 8], lum: 0.8 + ((h >>> 18) % 100) / 500,
          slot: -1, order: i, x: 0, y: 0, placed: false,
          born: first ? now + Math.min(i * 9, 900) : now,
          ignite: !first,
          phase: ((h >>> 3) % 628) / 100, sx: -999, sy: -999, dim: 0, la: 0,
        };
        this.nodes.set(p.id, n);
        if (!first) this.opts.onArrive?.(p);
      }
      if (n.slot < 0) {
        // deterministic slot: hash of the id, then a fixed stride until a free one turns up —
        // stable across reloads and devices, and spread over the whole mark
        const h = hash32(p.id + '@slot');
        const stride = 1 + (hash32(p.id + '#') % Math.max(1, M - 1));
        let s = h % M, tries = 0;
        while (taken[s] && tries < M) { s = (s + stride) % M; tries++; }
        if (taken[s]) for (s = 0; s < M && taken[s]; s++);
        n.slot = Math.min(s, M - 1);
        taken[n.slot] = 1;
      }
      n.p = p;
      n.order = i;
      n.family = family;
      const key = `${family}`;
      if (n.spriteKey !== key) { n.spriteKey = key; n.small = null; n.big = null; }
    });
    for (const id of [...this.nodes.keys()]) if (!seen.has(id)) this.nodes.delete(id);
    this.order = sorted.map((p) => this.nodes.get(p.id)!);

    // teams → orbit groups (only members that are present)
    const old = new Map(this.groups.map((g) => [g.teamId, g]));
    this.groups = [];
    this.groupOf.clear();
    for (const tm of teams) {
      const ids = tm.members.map((m) => m.id).filter((id) => this.nodes.has(id));
      if (!ids.length) continue;
      const prev = old.get(tm.id);
      const h = hash32(tm.id);
      const g: Group = prev
        ? { ...prev, ids, drawn: !!tm.keywords }
        : { teamId: tm.id, ids, drawn: !!tm.keywords, cx: 0, cy: 0, placed: false, phase: (h % 628) / 100, speed: 0.22 + ((h >>> 9) % 100) / 100 * 0.14 };
      this.groups.push(g);
      ids.forEach((id) => this.groupOf.set(id, g));
    }
    this.maskStars();

    if (first && sorted.length) {
      this.loaded = true;
      this.fit(true);
    }
    this.dirty = true;
  }

  setSelected(id: string | null) { this.selected = id; this.dirty = true; }
  setMatches(ids: Set<string> | null) { this.matches = ids; this.dirty = true; }

  private slotPos(n: Node): [number, number] {
    const i = Math.max(0, n.slot) * 2;
    return [this.slots[i] ?? 0, this.slots[i + 1] ?? 0];
  }

  /** resting position (slot, or the pair's shared centre) — valid even before the first frame */
  private homeOf(n: Node): [number, number] {
    const g = this.groupOf.get(n.id);
    let anchor = n;
    if (g && g.ids.length > 1) for (const id of g.ids) { const m = this.nodes.get(id); if (m && m.order < anchor.order) anchor = m; }
    return this.slotPos(anchor);
  }

  /* ───────── camera ───────── */

  /** free area of the viewport (css px) not covered by page chrome: [top, bottom] */
  private pads(): [number, number] {
    if (this.opts.mode === 'screen') return [this.H * 0.13, this.H * 0.11];
    return this.W < 720 ? [116, 250] : [120, 40];
  }

  private marginX() { return this.opts.mode === 'interactive' && this.W < 720 ? 1.055 : 1.14; }

  /** the whole mark, with margins */
  fit(instant = false) {
    const [top, bottom] = this.pads();
    const availH = Math.max(120, this.H - top - bottom);
    const s = clamp(Math.min(this.W / (LOGO_W * this.marginX()), availH / (LOGO_H * 1.12)), 0.1, 3);
    this.fitS = s;
    this.tgt = { x: 0, y: -((top - bottom) / 2) / s, s };
    this.home = { x: this.tgt.x, y: this.tgt.y };
    if (instant) { this.cam.x = this.tgt.x; this.cam.y = this.tgt.y; this.cam.s = s * 0.9; }
    this.dirty = true;
  }

  focus(id: string, minScale = 1.25, liftForSheet = false) {
    const n = this.nodes.get(id);
    if (!n) return;
    const [hx, hy] = this.homeOf(n);
    // close enough that the person has fully turned from a star into a planet
    const s = Math.min(this.maxScale(), Math.max(this.tgt.s, minScale, this.fitS * (STAR_Z1 + 0.15)));
    // keep the planet in the upper part so a bottom sheet doesn't cover it on phones
    const lift = liftForSheet && this.W < 720 ? (this.H * 0.16) / s : 0;
    this.tgt = { x: hx, y: hy + lift, s };
    this.userMoved = true;
    this.dirty = true;
  }

  focusMany(ids: string[]) {
    const ns = ids.map((id) => this.nodes.get(id)).filter(Boolean) as Node[];
    if (!ns.length) return;
    if (ns.length === 1) { this.focus(ns[0].id); return; }
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const n of ns) { const [x, y] = this.homeOf(n); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    const [top, bottom] = this.pads();
    const w = x1 - x0 + 140, h = y1 - y0 + 180;
    const s = clamp(Math.min(this.W / w, (this.H - top - bottom) / h), this.fitS, 1.6);
    this.tgt = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 - ((top - bottom) / 2) / s, s };
    this.userMoved = true;
    this.dirty = true;
  }

  zoomBy(f: number) {
    this.userMoved = true;
    this.tgt.s = clamp(this.tgt.s * f, this.minScale(), this.maxScale());
    this.dirty = true;
  }

  private minScale() { return this.fitS * 0.8; }
  private maxScale() { return Math.max(3, this.fitS * 3.4); }
  /** 0 = every person is a star (logo scale), 1 = every person is a planet */
  private planetness() { return smooth(STAR_Z0, STAR_Z1, this.cam.s / this.fitS); }

  private toWorld(px: number, py: number): [number, number] {
    return [(px - this.W / 2) / this.cam.s + this.cam.x, (py - this.H / 2) / this.cam.s + this.cam.y];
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
  };

  private onMove = (e: PointerEvent) => {
    const prev = this.pointers.get(e.pointerId);
    if (!prev || !this.gesture) return;
    const [x, y] = this.local(e);
    const g = this.gesture;
    if (this.pointers.size === 1) {
      const dx = x - prev.x, dy = y - prev.y;
      if (!g.moved && Math.hypot(x - g.startX, y - g.startY) > 8) g.moved = true;
      if (g.moved) {
        this.userMoved = true;
        this.cam.x -= dx / this.cam.s; this.cam.y -= dy / this.cam.s;
        this.tgt.x = this.cam.x; this.tgt.y = this.cam.y; this.tgt.s = this.cam.s;
        const now = performance.now();
        const dt = Math.max(1, now - g.lt);
        g.vx = g.vx * 0.6 + (dx / dt) * 0.4; g.vy = g.vy * 0.6 + (dy / dt) * 0.4; g.lt = now;
        this.dirty = true;
      }
      prev.x = x; prev.y = y;
    } else if (this.pointers.size === 2) {
      const before = [...this.pointers.values()];
      const mx0 = (before[0].x + before[1].x) / 2, my0 = (before[0].y + before[1].y) / 2;
      prev.x = x; prev.y = y;
      const [a, b] = [...this.pointers.values()];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (g.pinchD > 0 && d > 0) {
        const [wx, wy] = this.toWorld(mx0, my0);
        const s = clamp(this.cam.s * (d / g.pinchD), this.minScale(), this.maxScale());
        this.cam.s = s;
        this.cam.x = wx - (mx - this.W / 2) / s;
        this.cam.y = wy - (my - this.H / 2) / s;
        this.tgt = { x: this.cam.x, y: this.cam.y, s };
        this.userMoved = true;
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
        const hit = this.hit(x, y, e.pointerType === 'mouse' ? 8 : 16);
        this.opts.onSelect?.(hit);
      } else if (performance.now() - g.lt < 60) {
        // a little inertia
        this.tgt.x = this.cam.x - (g.vx * 160) / this.cam.s;
        this.tgt.y = this.cam.y - (g.vy * 160) / this.cam.s;
        this.dirty = true;
      }
    } else {
      g.pinchD = 0;
      g.vx = g.vy = 0;
    }
  };

  private onWheel = (e: WheelEvent) => {
    e.preventDefault();
    const [x, y] = this.local(e);
    const [wx, wy] = this.toWorld(x, y);
    const unit = e.deltaMode === 1 ? 32 : 1;
    const s = clamp(this.cam.s * Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0016)), this.minScale(), this.maxScale());
    this.cam.s = s;
    this.cam.x = wx - (x - this.W / 2) / s;
    this.cam.y = wy - (y - this.H / 2) / s;
    this.tgt = { x: this.cam.x, y: this.cam.y, s };
    this.userMoved = true;
    this.dirty = true;
  };

  private hit(px: number, py: number, slop: number): string | null {
    let best: string | null = null;
    let bd = Infinity;
    // when planets are mere points, a generous but not greedy tap radius
    const min = this.cam.s < 0.6 ? 16 : 22;
    for (const n of this.order) {
      const d = Math.hypot(n.sx - px, n.sy - py);
      const reach = Math.max(n.r * this.cam.s + slop, min);
      if (d < reach && d < bd) { bd = d; best = n.id; }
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
    if (this.opts.mode === 'screen' || !this.userMoved) this.fit(!this.loaded);
    else this.fitS = clamp(Math.min(W / (LOGO_W * this.marginX()), Math.max(120, H - this.pads()[0] - this.pads()[1]) / (LOGO_H * 1.12)), 0.1, 3);
    this.dirty = true;
    for (const n of this.nodes.values()) n.labelKey = '';
  }

  /** Sparse far starfield for depth, painted once per resize on its own layer (never redrawn per frame). */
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
    const rand = rng(20261110);
    const count = Math.round((W * H) / 11000);
    for (let i = 0; i < count; i++) {
      const x = rand() * W, y = rand() * H;
      const big = rand() > 0.95;
      const r = big ? 0.9 + rand() * 0.6 : 0.3 + rand() * 0.5;
      const a = big ? 0.5 : 0.1 + rand() * 0.26;
      g.fillStyle = rand() > 0.8 ? `rgba(${INDIGO},${a})` : `rgba(${IVORY},${a})`;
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

  /** advance camera + bodies; returns true while anything is still easing */
  private update(dt: number, now: number): boolean {
    let moving = false;
    const cam = this.cam, tgt = this.tgt;
    const k = this.reduced ? 1 : 1 - Math.exp(-dt * 5.5);
    if (!this.gesture) {
      const dx = tgt.x - cam.x, dy = tgt.y - cam.y, ds = tgt.s - cam.s;
      if (Math.abs(dx) + Math.abs(dy) > 0.02 || Math.abs(ds) > 0.0005) {
        cam.x += dx * k; cam.y += dy * k; cam.s += ds * k; moving = true;
      }
    }

    const kb = this.reduced ? 1 : 1 - Math.exp(-dt * 7);
    // from afar teammates are a close binary pair; the orbit opens up as they become planets
    const orbitR = ORBIT_R * (0.45 + 0.55 * this.planetness());
    // group centres: the earliest member's slot anchors the pair
    for (const g of this.groups) {
      const first = this.nodes.get(g.ids[0]);
      if (!first) continue;
      const [tx, ty] = this.homeOf(first);
      if (!g.placed) { g.cx = tx; g.cy = ty; g.placed = true; }
      else { g.cx += (tx - g.cx) * kb; g.cy += (ty - g.cy) * kb; }
    }
    for (const n of this.order) {
      let tx: number, ty: number;
      const g = this.groupOf.get(n.id);
      if (g && g.ids.length > 1) {
        const idx = g.ids.indexOf(n.id);
        const a = g.phase + this.t * g.speed + (idx * TAU) / g.ids.length;
        tx = g.cx + Math.cos(a) * orbitR; ty = g.cy + Math.sin(a) * orbitR;
      } else {
        [tx, ty] = this.slotPos(n);
        // lone planets breathe slightly so the sky never looks frozen
        tx += Math.cos(this.t * 0.35 + n.phase) * 1.2; ty += Math.sin(this.t * 0.3 + n.phase) * 1.2;
      }
      if (!n.placed) {
        n.placed = true; n.x = tx; n.y = ty;
        if (n.ignite) this.pulses.push({ x: tx, y: ty, t0: now, warm: n.id === this.meId });
      } else {
        n.x += (tx - n.x) * kb; n.y += (ty - n.y) * kb;
      }
      const wantDim = this.matches && !this.matches.has(n.id) ? 1 : 0;
      if (n.dim !== wantDim) {
        n.dim += (wantDim - n.dim) * (this.reduced ? 1 : Math.min(1, dt * 8));
        if (Math.abs(n.dim - wantDim) < 0.01) n.dim = wantDim;
        moving = true;
      }
      if (now - n.born < IGNITE_MS + 400) moving = true;
    }
    if (this.pulses.length) moving = true;
    return moving;
  }

  /** grow-in animation (ignite pops slightly past 1) */
  private grow(n: Node, age: number) {
    if (this.reduced) return 1;
    return n.ignite ? clamp(easeOutBack(clamp(age / 800, 0, 1)), 0, 1.4) : easeOutCubic(clamp(age / 600, 0, 1));
  }

  /** visual radius of a person in css px: the star's bright core from afar, the planet up close */
  private bodyR(n: Node, s: number, P: number) {
    return 2.6 * (1 - P) + Math.max(n.r * s, 2) * P;
  }

  /** one fill per tint × alpha level, using the screen coords/sizes/buckets staged in the field's scratch arrays */
  private fillStars(g: CanvasRenderingContext2D, L: number) {
    const G = this.field;
    for (let c = 0; c < GCOL.length; c++) {
      const [r, gg, b] = GCOL[c];
      for (let l = 0; l < L; l++) {
        const k = c * L + l;
        let any = false;
        for (let i = 0; i < G.n; i++) {
          if (G.sk[i] !== k) continue;
          if (!any) { g.beginPath(); any = true; }
          const h = G.ss[i] / 2;
          g.rect(G.sx[i] - h, G.sy[i] - h, G.ss[i], G.ss[i]);
        }
        if (!any) continue;
        const a = (l + 0.5) / L;
        g.fillStyle = `rgba(${r},${gg},${b},${(a * a).toFixed(3)})`;
        g.fill();
      }
    }
  }

  private draw(now: number) {
    const { ctx, W, H, dpr } = this;
    const screen = this.opts.mode === 'screen';
    const s = this.cam.s;
    // slow ambient drift on the wall; the phone view stays put under the finger
    const camX = this.cam.x + (screen ? Math.sin(this.t * 0.11) * 14 : 0);
    const camY = this.cam.y + (screen ? Math.cos(this.t * 0.09) * 9 : 0);
    const ox = W / 2 - camX * s, oy = H / 2 - camY * s;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);

    if (this.stars) {
      // parallax via compositor transform only
      const px = clamp(-camX * 0.03 * s, -56, 56), py = clamp(-camY * 0.03 * s, -56, 56);
      this.stars.style.transform = `translate3d(${px.toFixed(1)}px,${py.toFixed(1)}px,0)`;
    }

    // how far past the whole-mark view we are: 0 = silhouette, 1 = among the planets
    const z = s / this.fitS;
    const zoomIn = clamp((z - 1.15) / 1.6, 0, 1);
    const P = smooth(STAR_Z0, STAR_Z1, z); // people: 0 = stars, 1 = planets
    const searching = !!this.matches;
    const starDim = (searching ? 0.45 : 1) * (1 - zoomIn * 0.35);
    const wash = (screen ? 0.62 : 0.78) * (1 - zoomIn * 0.85) * (searching ? 0.6 : 1);
    // parallax: a star at depth d is offset by d·(pxs, pys) — it lags the camera as you pan away from the fitted view
    const pxs = (camX - this.home.x) * PARALLAX * s, pys = (camY - this.home.y) * PARALLAX * s;
    const sizeK = clamp(0.75 + s * 0.55, 0.85, 2.4);
    const G = this.field;
    const L = ALPHA_LEVELS;

    // far layer (nebula + deep static stars): cached, redrawn only when the view changes.
    // The wall's ambient sway is applied as a plain offset so it doesn't invalidate the cache.
    const ambX = (camX - this.cam.x) * s, ambY = (camY - this.cam.y) * s;
    const fox = ox + ambX, foy = oy + ambY;
    const key = `${W}x${H}@${dpr}|${fox.toFixed(1)},${foy.toFixed(1)},${s.toFixed(4)}|${starDim.toFixed(2)},${wash.toFixed(2)}|${this.farVer}`;
    const far = (this.farCache ??= document.createElement('canvas'));
    if (key !== this.farKey) {
      this.farKey = key;
      if (far.width !== this.canvas.width || far.height !== this.canvas.height) { far.width = this.canvas.width; far.height = this.canvas.height; }
      const fc = far.getContext('2d')!;
      fc.setTransform(dpr, 0, 0, dpr, 0, 0);
      fc.clearRect(0, 0, W, H);
      const fpx = (this.cam.x - this.home.x) * PARALLAX * s, fpy = (this.cam.y - this.home.y) * PARALLAX * s;
      if (wash > 0.01) {
        const neb = (this.nebula ??= paintNebula());
        const m = NEB_MARGIN * U * s;
        fc.globalAlpha = wash;
        fc.drawImage(neb, fox + fpx - (LOGO_W / 2) * s - m, foy + fpy - (LOGO_H / 2) * s - m, LOGO_W * s + m * 2, LOGO_H * s + m * 2);
      }
      for (let i = 0; i < G.n; i++) {
        G.sk[i] = -1;
        if (!G.far[i] || G.hidden[i]) continue;
        const d = G.d[i];
        const x = fox + G.x[i] * s + fpx * d, y = foy + G.y[i] * s + fpy * d;
        if (x < -4 || x > W + 4 || y < -4 || y > H + 4) continue;
        const al = G.lum[i] * (1 - 0.4 * d) * starDim;
        if (al < 0.015) continue;
        G.sk[i] = G.col[i] * L + Math.min(L - 1, Math.floor(Math.sqrt(al) * L));
        G.sx[i] = x; G.sy[i] = y; G.ss[i] = Math.max(0.7, G.sz[i] * sizeK);
      }
      this.fillStars(fc, L);
      fc.globalAlpha = 1;
    }
    ctx.drawImage(far, -ambX, -ambY, W, H);

    // near stars: drift along the stream, twinkle — batched into one fill per tint × alpha level
    const t = this.t, still = this.reduced;
    for (let i = 0; i < G.n; i++) {
      G.sk[i] = -1;
      if (G.far[i] || G.hidden[i]) continue;
      let f = 0.5, env = 1, tw = 1;
      if (!still) {
        f = (t * G.spd[i] + G.ph[i]) % 1;
        env = Math.min(1, Math.min(f, 1 - f) * 5);
        tw = 1 - G.ta[i] * (0.5 + 0.5 * Math.sin(t * G.tr[i] + G.tp[i]));
      }
      const d = G.d[i], off = f - 0.5;
      const x = ox + (G.x[i] + G.dx[i] * off) * s + pxs * d, y = oy + (G.y[i] + G.dy[i] * off) * s + pys * d;
      if (x < -12 || x > W + 12 || y < -12 || y > H + 12) continue;
      const al = G.lum[i] * env * tw * (1 - 0.4 * d) * starDim;
      G.sa[i] = al;
      if (al < 0.015) continue;
      G.sk[i] = G.col[i] * L + Math.min(L - 1, Math.floor(Math.sqrt(al) * L));
      G.sx[i] = x; G.sy[i] = y; G.ss[i] = Math.max(0.7, G.sz[i] * sizeK);
    }
    this.fillStars(ctx, L);
    // the brightest get a soft glow, a few a four-point glint
    ctx.globalCompositeOperation = 'lighter';
    for (const i of G.bright) {
      if (G.sk[i] < 0) continue;
      const r = G.ss[i] * 3.2;
      ctx.globalAlpha = Math.min(1, G.sa[i] * 0.7);
      ctx.drawImage(this.gGlow[G.col[i]], G.sx[i] - r, G.sy[i] - r, r * 2, r * 2);
    }
    for (const i of G.glint) {
      if (G.sk[i] < 0) continue;
      const r = G.ss[i] * 5.5;
      ctx.globalAlpha = Math.min(1, G.sa[i] * 0.42);
      ctx.drawImage(this.gGlint[G.col[i]], G.sx[i] - r, G.sy[i] - r, r * 2, r * 2);
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';

    // project
    for (const n of this.order) { n.sx = ox + n.x * s; n.sy = oy + n.y * s; }

    // team orbits and links fade in only once people are planets
    const orbitA = smooth(0.35, 0.95, P);
    const orbitR = ORBIT_R * (0.45 + 0.55 * P);
    if (orbitA > 0.02) {
      for (const g of this.groups) {
        const dimmed = this.matches ? !g.ids.some((id) => this.matches!.has(id)) : false;
        const mine = this.meId ? g.ids.includes(this.meId) : false;
        const base = g.drawn ? WARM : INDIGO;
        const alpha = (mine ? 0.6 : 0.3) * (dimmed ? 0.25 : 1) * orbitA;
        ctx.lineWidth = mine ? 1.4 : 1;
        const cx = ox + g.cx * s, cy = oy + g.cy * s;
        if (cx < -80 || cx > W + 80 || cy < -80 || cy > H + 80) continue;
        ctx.strokeStyle = `rgba(${base},${alpha})`;
        if (g.ids.length > 1) {
          ctx.beginPath(); ctx.arc(cx, cy, orbitR * s, 0, TAU); ctx.stroke();
          const a = this.nodes.get(g.ids[0])!, b = this.nodes.get(g.ids[1])!;
          ctx.strokeStyle = `rgba(${base},${alpha * 0.55})`;
          ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
        } else {
          // a solo team: its orbit is drawn with an empty seat circling — room for one more
          const n = this.nodes.get(g.ids[0])!;
          if (now - n.born < IGNITE_MS * 0.6) continue;
          const rr = (n.r + 9) * s;
          ctx.setLineDash([2, 4]);
          ctx.beginPath(); ctx.arc(n.sx, n.sy, rr, 0, TAU); ctx.stroke();
          ctx.setLineDash([]);
          const a = g.phase + this.t * g.speed;
          ctx.beginPath(); ctx.arc(n.sx + Math.cos(a) * rr, n.sy + Math.sin(a) * rr, Math.max(1.6, 2.4 * s), 0, TAU);
          ctx.fillStyle = '#0b1022'; ctx.fill(); ctx.stroke();
        }
      }
    }

    // ignition glow sits under the person
    if (this.pulses.length) {
      this.pulses = this.pulses.filter((p) => now - p.t0 < IGNITE_MS);
      for (const p of this.pulses) {
        const e = easeOutCubic((now - p.t0) / IGNITE_MS);
        const sx = ox + p.x * s, sy = oy + p.y * s;
        const col = p.warm ? WARM : IVORY;
        const glowR = (18 + e * 44) * Math.max(0.7, s);
        const glow = ctx.createRadialGradient(sx, sy, 0, sx, sy, glowR);
        glow.addColorStop(0, `rgba(${col},${0.55 * (1 - e)})`);
        glow.addColorStop(1, `rgba(${col},0)`);
        ctx.fillStyle = glow;
        ctx.beginPath(); ctx.arc(sx, sy, glowR, 0, TAU); ctx.fill();
        ctx.strokeStyle = `rgba(${col},${0.75 * (1 - e)})`; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(sx, sy, (8 + e * 52) * Math.max(0.7, s), 0, TAU); ctx.stroke();
      }
    }

    // people: luminous stars from afar, crossfading into shaded planets as you zoom in.
    // Pass 1 — the star glow (additive), shrinking toward a faint atmosphere as the planet appears.
    const glowK = clamp(0.8 + 0.2 * s, 0.9, 1.15) * (screen ? clamp(H / 1000, 1, 1.8) : 1);
    ctx.globalCompositeOperation = 'lighter';
    for (const n of this.order) {
      const age = now - n.born;
      if (age < 0) continue;
      const grow = this.grow(n, age);
      const rpx = n.r * s;
      const starR = (8.5 + 4.5 * n.lum) * glowK;
      const gR = (starR * (1 - P) + rpx * 1.45 * P) * grow;
      if (n.sx < -gR || n.sx > W + gR || n.sy < -gR || n.sy > H + gR) continue;
      const a = Math.min(1, grow) * (1 - n.dim * 0.8) * n.lum * ((1 - P) * (1 - P) + 0.16 * P);
      if (a < 0.01) continue;
      ctx.globalAlpha = a;
      ctx.drawImage(this.pGlow[n.tint], n.sx - gR, n.sy - gR, gR * 2, gR * 2);
    }
    ctx.globalCompositeOperation = 'source-over';
    // Pass 2 — the planet sprite, fading in over the same zoom range
    let built = 0;
    if (P > 0.01) for (const n of this.order) {
      const age = now - n.born;
      if (age < 0) continue;
      const rpx = n.r * s;
      const span = rpx * SPRITE_SPAN + 4;
      if (n.sx < -span || n.sx > W + span || n.sy < -span || n.sy > H + span) continue;
      const grow = this.grow(n, age);
      let img: HTMLCanvasElement;
      if (rpx * dpr > 13) {
        // detailed bucket, built lazily and at most a few per frame to avoid a hitch while zooming
        if (!n.big && built < 4) { n.big = paintPlanet(n.id, n.family, 44); built++; this.dirty = true; }
        img = n.big ?? (n.small ??= paintPlanet(n.id, n.family, 13));
      } else {
        img = n.small ??= paintPlanet(n.id, n.family, 13);
      }
      const half = rpx * SPRITE_SPAN * grow;
      ctx.globalAlpha = Math.min(1, grow) * (1 - n.dim * 0.78) * P;
      ctx.drawImage(img, n.sx - half, n.sy - half, half * 2, half * 2);
    }
    ctx.globalAlpha = 1;

    // rings: me / selected / search matches
    const pulse = this.reduced ? 0.5 : 0.5 + 0.5 * Math.sin(this.t * 2.4);
    const ring = (n: Node, color: string, alpha: number, gap: number, width: number) => {
      ctx.strokeStyle = `rgba(${color},${alpha})`; ctx.lineWidth = width;
      ctx.beginPath(); ctx.arc(n.sx, n.sy, this.bodyR(n, s, P) + gap, 0, TAU); ctx.stroke();
    };
    if (this.matches) for (const id of this.matches) { const n = this.nodes.get(id); if (n) ring(n, INDIGO, 0.6 + 0.35 * pulse, 5 + pulse * 2, 1.5); }
    const me = this.meId ? this.nodes.get(this.meId) : null;
    if (me && now >= me.born) { ring(me, WARM, 0.95, 4.5, 1.6); ring(me, WARM, 0.22 + 0.2 * pulse, 8 + pulse * 3, 1); }
    const sel = this.selected ? this.nodes.get(this.selected) : null;
    if (sel) ring(sel, IVORY, 0.95, 7, 1.5);

    // labels: pre-rendered sprites, drawn unscaled, with greedy collision culling.
    // From afar only "me" and search hits are named; names appear as the planets become spheres.
    // Priority: me → teammates → selected → search hits → labels already showing (hysteresis, so
    // orbiting pairs don't make names flicker) → bigger planets nearer the screen centre.
    // (the wall keeps its names at fit scale; on phones/desktops names arrive as people become planets)
    const labelAlpha = screen ? clamp((s - 0.85) / 0.25, 0, 1) : smooth(1.45, 1.85, z);
    const fontPx = screen ? clamp(Math.round(H / 60), 12, 24) : 12;
    const myGroup = this.meId ? this.groupOf.get(this.meId) : undefined;
    type Cand = { n: Node; pr: number; a: number; x: number; y: number; w: number; h: number };
    const cands: Cand[] = [];
    for (const n of this.order) {
      const isMe = n.id === this.meId;
      const mate = !isMe && !!myGroup && myGroup.ids.includes(n.id);
      const hit = this.matches?.has(n.id) ?? false;
      const always = isMe || hit || n.id === this.selected;
      const a = always ? 1 : labelAlpha * (1 - n.dim * 0.85);
      const visible = a >= 0.03 && now - n.born > 500
        && n.sx > -80 && n.sx < W + 80 && n.sy > -40 && n.sy < H + 40;
      if (!visible) { n.la = 0; continue; }
      const text = isMe && this.opts.meLabel ? `${n.p.name} · ${this.opts.meLabel}` : n.p.name;
      const key = `${text}|${fontPx}|${isMe}|${dpr}`;
      if (n.labelKey !== key || !n.label) {
        n.label = makeLabel(text, fontPx, dpr, isMe ? `rgb(${WARM})` : `rgba(${IVORY},0.92)`, isMe || screen);
        n.labelKey = key;
      }
      const lw = n.label.width / dpr, lh = n.label.height / dpr;
      const rpx = this.bodyR(n, s, P);
      // teammates' labels sit on the far side of their shared orbit, so the pair never overprints itself
      const g = this.groupOf.get(n.id);
      let lx = n.sx, ly = n.sy + rpx + 5 + lh / 2;
      if (g && g.ids.length > 1) {
        const gx = ox + g.cx * s, gy = oy + g.cy * s;
        const dx = n.sx - gx, dy = n.sy - gy, d = Math.hypot(dx, dy) || 1;
        const ux = dx / d, uy = dy / d;
        lx = n.sx + ux * (rpx + 4 + (lw / 2) * Math.abs(ux));
        ly = n.sy + uy * (rpx + 4 + lh / 2);
      }
      const centre = Math.hypot(n.sx - W / 2, n.sy - H / 2) / Math.max(W, H); // 0..~0.7
      const pr = isMe ? 0 : mate ? 1 : n.id === this.selected ? 2 : hit ? 3 : (n.la > 0.5 ? 4 : 5) + centre - n.r * 0.01;
      // pinned labels (me / hits) stay fully on screen
      const x = always ? clamp(lx - lw / 2, 4, Math.max(4, W - lw - 4)) : lx - lw / 2;
      cands.push({ n, pr, a, x, y: ly - lh / 2, w: lw, h: lh });
    }
    cands.sort((p, q) => p.pr - q.pr);
    // keep-out zones: page chrome that floats over the canvas (search/header, tools column, dock)
    const boxes: number[] = []; // x0,y0,x1,y1 …
    if (!screen) {
      if (W < 720) boxes.push(0, 0, W, 112, W - 66, H - 330, W, H - 96, 0, H - 104, W, H);
      else boxes.push(0, 0, W, 118, W - 76, H - 240, W, H, 0, H - 120, 430, H);
    } else {
      boxes.push(0, 0, W * 0.4, H * 0.1, W * 0.78, 0, W, H * 0.13);
    }
    // planets are obstacles too, so a name never prints across a neighbouring planet
    for (const n of this.order) {
      if (n.sx < 0 || n.sx > W || n.sy < 0 || n.sy > H || now < n.born) continue;
      const q = this.bodyR(n, s, P) * 0.8;
      boxes.push(n.sx - q, n.sy - q, n.sx + q, n.sy + q);
    }
    const PAD = 2;
    const step = this.reduced ? 1 : 0.14;
    for (const c of cands) {
      const x0 = c.x + 4 - PAD, y0 = c.y + 2 - PAD, x1 = c.x + c.w - 4 + PAD, y1 = c.y + c.h - 2 + PAD;
      let free = true;
      for (let i = 0; i < boxes.length; i += 4) {
        if (x0 < boxes[i + 2] && x1 > boxes[i] && y0 < boxes[i + 3] && y1 > boxes[i + 1]) { free = false; break; }
      }
      const n = c.n;
      if (free) boxes.push(x0, y0, x1, y1);
      n.la += ((free ? 1 : 0) - n.la) * step;
      if (n.la < 0.02) { n.la = 0; continue; }
      ctx.globalAlpha = c.a * n.la;
      ctx.drawImage(n.label!, Math.round(c.x), Math.round(c.y), c.w, c.h);
    }
    ctx.globalAlpha = 1;
  }
}
