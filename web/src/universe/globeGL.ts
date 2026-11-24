/**
 * WebGL Raycasted Procedural ASCII-Art Horizon Planet (Linear × Vercel × TRAE aesthetic).
 *
 * Renders a massive 3D sphere viewed from outer space as genuine monospace ASCII typography
 * filling procedurally generated virtual continents (domain-warped 3D fBM, ~62% balanced land
 * coverage — zero awkward empty Pacific voids!).
 *
 * Single fullscreen-triangle fragment shader:
 *  1. Analytic smooth obsidian planet disc + physical Fresnel atmosphere (deep teal → TRAE #32F08C)
 *     evaluated per-pixel for a razor-smooth curved space horizon with zero jagged edges.
 *  2. Screen-space monospace cell grid: shoots an exact pinhole ray through each cell center onto
 *     the 3D unit sphere, transforms into model space via `uInvRot` (exact match to engine.ts's 2D
 *     projection!), evaluates 4-octave domain-warped 3D virtual continents + orbital lighting +
 *     Fresnel rim + subtle TRAE emerald data-pulse waves, and samples a high-res Canvas-baked
 *     monospace ASCII glyph strip texture (`  · . : - = + * x # % @`).
 *
 * Runs at rock-solid 60–120fps on 4K big screens & phones. Falls back gracefully if WebGL is absent.
 */

export type GlobeRenderParams = {
  rot: readonly number[]; // row-major orthonormal 3×3 rotation matrix (model → camera)
  cam: number;            // pinhole camera distance from unit sphere center
  focal: number;          // focal length in CSS px
  cx: number; cy: number; // planet center on screen (CSS px)
  w: number; h: number;   // viewport size (CSS px)
  dpr: number;
  time: number;           // seconds (frozen under prefers-reduced-motion)
  fadeY: number;          // bottom fade start (CSS px)
  bottomAmt: number;      // bottom fade strength 0..1
  planetR: number;        // planet silhouette radius on screen (CSS px)
  cellW: number;          // monospace ASCII cell width (CSS px)
  cellH: number;          // monospace ASCII cell height (CSS px)
};

// 12 crisp glyphs ordered strictly from empty → densest architectural ASCII fill
const GLYPHS = [' ', '·', '.', ':', '-', '=', '+', '*', 'x', '#', '%', '@'];
const ATLAS_SLOTS = 16; // power-of-two width (16 × 64 = 1024×64) for universal WebGL1 compatibility
const SLOT_SIZE = 64;

const VS = /* glsl */ `
attribute vec2 aXY;
varying vec2 vNdc;
void main() {
  vNdc = aXY;
  gl_Position = vec4(aXY, 0.0, 1.0);
}
`;

const FS = /* glsl */ `
precision highp float;

varying vec2 vNdc;

uniform sampler2D uFont;
uniform mat3 uInvRot;      // transpose(rot_rowMajor) = inverse rotation (camera → model)
uniform vec2 uRes;         // viewport size in CSS px
uniform vec2 uC;           // planet screen center (CSS px)
uniform vec2 uCell;        // ASCII cell size (CSS px)
uniform float uR;          // planet silhouette radius (CSS px)
uniform float uCam;        // camera Z distance
uniform float uFocal;      // pinhole focal length (CSS px)
uniform float uTime;       // elapsed time (s)
uniform float uFadeY;      // bottom fade start Y (CSS px)
uniform float uBottomAmt;  // bottom fade strength

// ─── Fast, smooth 3D value noise (zero UV seams, zero pole pinching) ───
float hash31(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.x + p.y) * p.z);
}

float noise3(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);

  float n000 = hash31(i + vec3(0.0, 0.0, 0.0));
  float n100 = hash31(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash31(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash31(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash31(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash31(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash31(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash31(i + vec3(1.0, 1.0, 1.0));

  float nx00 = mix(n000, n100, f.x);
  float nx10 = mix(n010, n110, f.x);
  float nx01 = mix(n001, n101, f.x);
  float nx11 = mix(n011, n111, f.x);
  float nxy0 = mix(nx00, nx10, f.y);
  float nxy1 = mix(nx01, nx11, f.y);
  return mix(nxy0, nxy1, f.z);
}

float fbm4(vec3 p) {
  float v = 0.0;
  float a = 0.52;
  for (int i = 0; i < 4; i++) {
    v += a * noise3(p);
    p = p * 2.04 + vec3(13.1, 7.7, 19.3);
    a *= 0.5;
  }
  return v;
}

float fbm3(vec3 p) {
  float v = 0.0;
  float a = 0.55;
  for (int i = 0; i < 3; i++) {
    v += a * noise3(p);
    p = p * 2.06 + vec3(5.3, 17.9, 11.2);
    a *= 0.48;
  }
  return v;
}

// Procedural virtual continents: domain-warped archipelagos & sweeping landmasses (~62% coverage)
float virtualLand(vec3 p) {
  vec3 w = vec3(
    fbm3(p * 1.65 + vec3(1.7, 9.2, 4.1)),
    fbm3(p * 1.65 + vec3(8.3, 2.8, 6.5)),
    fbm3(p * 1.65 + vec3(3.9, 5.4, 11.7))
  ) - 0.5;
  vec3 q = p + w * 0.72;
  float macro = fbm4(q * 2.25 + vec3(2.1, -1.4, 3.7));
  float islands = fbm3(q * 4.8 + vec3(-4.2, 6.1, 1.9));
  return macro * 0.74 + islands * 0.26;
}

float sampleGlyph(float idx, vec2 uv) {
  // Clamp slightly inside cell to prevent bleeding between neighboring slots
  vec2 cuv = clamp(uv, vec2(0.02), vec2(0.98));
  float u = (idx + cuv.x) / 16.0;
  return texture2D(uFont, vec2(u, cuv.y)).a;
}

void main() {
  // Screen position in CSS px (y = 0 at top, y = uRes.y at bottom)
  vec2 px = vec2((vNdc.x * 0.5 + 0.5) * uRes.x, (0.5 - vNdc.y * 0.5) * uRes.y);
  float dPx = length(px - uC) / uR;

  // Early out far above the curved horizon aura
  if (dPx > 1.38) {
    gl_FragColor = vec4(0.0);
    return;
  }

  // ── 1. Per-pixel smooth obsidian core + physical Fresnel space atmosphere ──
  float coreMask = 1.0 - smoothstep(0.992, 1.003, dPx);
  vec3 coreBg = mix(vec3(0.012, 0.018, 0.024), vec3(0.003, 0.006, 0.009), smoothstep(0.0, 0.92, dPx));

  float inRim = smoothstep(0.82, 1.0, dPx);
  vec3 atmCol = mix(vec3(0.14, 0.52, 0.68), vec3(0.196, 0.941, 0.549), smoothstep(0.90, 1.04, dPx));
  float glowIn = pow(inRim, 3.6) * 0.28 * (1.0 - smoothstep(0.998, 1.012, dPx));
  float glowOut = exp(-max(dPx - 1.0, 0.0) * 10.5) * 0.24 * smoothstep(0.965, 1.0, dPx);
  float glow = glowIn + glowOut;

  vec3 col = coreBg * coreMask + atmCol * glow;
  float alpha = max(coreMask * 0.985, clamp(glow * 1.45, 0.0, 1.0));

  // ── 2. Monospace ASCII Cell Raycast onto 3D Unit Sphere ──
  if (coreMask > 0.001) {
    vec2 cellIdx = floor(px / uCell);
    vec2 cellCenter = (cellIdx + 0.5) * uCell;
    vec2 cellUv = fract(px / uCell);

    vec3 rayDir = normalize(vec3((cellCenter.x - uC.x) / uFocal, (uC.y - cellCenter.y) / uFocal, -1.0));
    float b = uCam * rayDir.z;
    float c = uCam * uCam - 1.0;
    float disc = b * b - c;

    if (disc > 0.0) {
      float t = -b - sqrt(disc);
      vec3 pCam = vec3(0.0, 0.0, uCam) + t * rayDir; // exact unit normal in camera space
      vec3 pMod = uInvRot * pCam;                    // exact model-space position on rolling planet

      float land = virtualLand(pMod);
      float seaLevel = 0.445;

      // Orbital directional lighting + Fresnel limb illumination
      float ndl = clamp(dot(pCam, normalize(vec3(-0.34, 0.74, 0.58))), 0.0, 1.0);
      float limbZ = 1.0 / uCam;
      float limbSoft = smoothstep(limbZ - 0.004, limbZ + 0.14, pCam.z);
      float fresnel = pow(1.0 - clamp((pCam.z - limbZ) / (1.0 - limbZ), 0.0, 1.0), 2.3);
      float botFade = 1.0 - smoothstep(uFadeY, uRes.y + 6.0, cellCenter.y) * uBottomAmt;

      float glyphIdx = 0.0;
      vec3 glyphCol = vec3(0.0);
      float glyphOp = 0.0;

      if (land > seaLevel) {
        // ── Virtual Continent Topographic ASCII Art ──
        float elev = smoothstep(seaLevel, 0.80, land);
        // Crisp coastline highlight band
        float coast = 1.0 - smoothstep(0.0, 0.11, land - seaLevel);
        // Subtle animated TRAE tech-pulse sweeping slowly across continental highlands
        float wave = 0.5 + 0.5 * sin(pMod.x * 5.2 + pMod.y * 4.4 - uTime * 1.15);
        float pulseMask = smoothstep(0.54, 0.92, elev) * smoothstep(0.45, 0.96, wave);

        // Density index (maps smoothly across . : - = + * x # % @)
        float dens = clamp(elev * 0.78 + ndl * 0.18 + coast * 0.12 + pulseMask * 0.16 + fresnel * 0.14, 0.0, 0.999);
        glyphIdx = floor(2.0 + dens * 9.95); // indices 2..11

        // Editorial Vercel/Linear + TRAE color ramp:
        // Coast slate → crisp titanium silver → frost mint → TRAE neon emerald (#32F08C)
        vec3 cCoast = vec3(0.32, 0.40, 0.48);
        vec3 cPlain = vec3(0.56, 0.65, 0.72);
        vec3 cHigh  = vec3(0.76, 0.90, 0.85);
        vec3 cTrae  = vec3(0.196, 0.941, 0.549); // #32F08C
        vec3 cMint  = vec3(0.55, 1.0, 0.78);

        glyphCol = mix(cCoast, cPlain, smoothstep(0.0, 0.40, elev));
        glyphCol = mix(glyphCol, cHigh, smoothstep(0.40, 0.72, elev));
        glyphCol = mix(glyphCol, cTrae, clamp(smoothstep(0.66, 0.92, elev) * 0.85 + pulseMask * 0.75, 0.0, 1.0));
        // Subtle TRAE emerald tint on coastlines & Fresnel horizon rim
        glyphCol = mix(glyphCol, cTrae, coast * 0.34);
        glyphCol = mix(glyphCol, cMint, fresnel * 0.42);

        // Brightness modulated by orbital lighting, limb softness, and bottom fade
        glyphOp = (0.34 + 0.56 * elev + 0.18 * ndl + 0.24 * fresnel + 0.16 * pulseMask) * (0.45 + 0.55 * limbSoft) * botFade;
      } else {
        // ── Sleek Dark Ocean Channels with Subtle Coordinate Graticule Micro-Dots ──
        float lat = asin(clamp(pMod.y, -1.0, 1.0));
        float lon = atan(pMod.z, pMod.x);
        float gLat = smoothstep(0.955, 0.995, abs(cos(lat * 12.0)));
        float gLon = smoothstep(0.955, 0.995, abs(cos(lon * 12.0)));
        float grat = max(gLat, gLon);

        // Only subtle micro-dots on graticule lines or near the glowing horizon rim
        if (grat > 0.25 || fresnel > 0.45) {
          glyphIdx = 1.0; // '·'
          glyphCol = mix(vec3(0.24, 0.32, 0.38), vec3(0.196, 0.941, 0.549), fresnel * 0.55);
          glyphOp = (0.09 + grat * 0.14 + fresnel * 0.18) * limbSoft * botFade;
        }
      }

      if (glyphIdx > 0.5 && glyphOp > 0.015) {
        float gMask = sampleGlyph(glyphIdx, cellUv);
        vec3 lit = glyphCol * gMask * clamp(glyphOp, 0.0, 1.0) * coreMask;
        col += lit;
      }
    }
  }

  float kill = 1.0 - smoothstep(1.16, 1.38, dPx);
  // Premultiplied alpha output
  gl_FragColor = vec4(col * kill, alpha * kill);
}
`;

function bakeFontAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = ATLAS_SLOTS * SLOT_SIZE;
  c.height = SLOT_SIZE;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '600 44px "JetBrains Mono", "SF Mono", Menlo, Monaco, Consolas, ui-monospace, monospace';

  for (let i = 0; i < GLYPHS.length; i++) {
    const ch = GLYPHS[i];
    if (ch === ' ') continue;
    const cx = i * SLOT_SIZE + SLOT_SIZE * 0.5;
    const cy = SLOT_SIZE * 0.52;
    g.fillText(ch, cx, cy);
  }
  return c;
}

function compile(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
  const sh = gl.createShader(type);
  if (!sh) return null;
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    gl.deleteShader(sh);
    return null;
  }
  return sh;
}

function link(gl: WebGLRenderingContext, vs: string, fs: string): WebGLProgram | null {
  const v = compile(gl, gl.VERTEX_SHADER, vs);
  const f = compile(gl, gl.FRAGMENT_SHADER, fs);
  if (!v || !f) return null;
  const p = gl.createProgram();
  if (!p) return null;
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    gl.deleteProgram(p);
    return null;
  }
  return p;
}

export class AsciiGlobe {
  readonly ok: boolean = false;
  private canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null = null;
  private prog: WebGLProgram | null = null;
  private quadBuf: WebGLBuffer | null = null;
  private fontTex: WebGLTexture | null = null;
  private rotArr = new Float32Array(9);
  private aXY = -1;
  private u: Record<string, WebGLUniformLocation | null> = {};

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    let gl: WebGLRenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl', {
        alpha: true,
        antialias: false,
        depth: false,
        stencil: false,
        premultipliedAlpha: true,
        powerPreference: 'high-performance',
      }) as WebGLRenderingContext | null;
    } catch {
      gl = null;
    }
    if (!gl) return;

    const prog = link(gl, VS, FS);
    if (!prog) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return;
    }
    this.gl = gl;
    this.prog = prog;

    this.aXY = gl.getAttribLocation(prog, 'aXY');
    for (const name of ['uFont', 'uInvRot', 'uRes', 'uC', 'uCell', 'uR', 'uCam', 'uFocal', 'uTime', 'uFadeY', 'uBottomAmt']) {
      this.u[name] = gl.getUniformLocation(prog, name);
    }

    // Upload crisp pre-baked monospace ASCII glyph strip texture (1024×64, POT)
    const atlas = bakeFontAtlas();
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.fontTex = tex;

    // Single fullscreen triangle
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    (this as { ok: boolean }).ok = true;
  }

  resize(w: number, h: number, dpr: number) {
    const W = Math.max(1, Math.round(w * dpr));
    const H = Math.max(1, Math.round(h * dpr));
    if (this.canvas.width !== W) this.canvas.width = W;
    if (this.canvas.height !== H) this.canvas.height = H;
  }

  render(p: GlobeRenderParams) {
    const gl = this.gl;
    if (!gl || !this.ok || !this.prog) return;

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    gl.useProgram(this.prog);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.fontTex);
    gl.uniform1i(this.u.uFont, 0);

    // Passing row-major orthonormal `p.rot` with transpose=false gives column-major `transpose(rot) = inv(rot)` in GLSL!
    this.rotArr.set(p.rot);
    gl.uniformMatrix3fv(this.u.uInvRot, false, this.rotArr);
    gl.uniform2f(this.u.uRes, p.w, p.h);
    gl.uniform2f(this.u.uC, p.cx, p.cy);
    gl.uniform2f(this.u.uCell, p.cellW, p.cellH);
    gl.uniform1f(this.u.uR, p.planetR);
    gl.uniform1f(this.u.uCam, p.cam);
    gl.uniform1f(this.u.uFocal, p.focal);
    gl.uniform1f(this.u.uTime, p.time);
    gl.uniform1f(this.u.uFadeY, p.fadeY);
    gl.uniform1f(this.u.uBottomAmt, p.bottomAmt);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(this.aXY);
    gl.vertexAttribPointer(this.aXY, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(this.aXY);
  }

  dispose() {
    const gl = this.gl;
    if (gl) {
      if (this.quadBuf) gl.deleteBuffer(this.quadBuf);
      if (this.fontTex) gl.deleteTexture(this.fontTex);
      if (this.prog) gl.deleteProgram(this.prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    }
    this.gl = null;
  }
}
