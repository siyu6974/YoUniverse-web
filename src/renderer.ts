import { STAR_STRIDE, type Catalog } from './catalog';
import { cameraBasis, limitingMagnitude, splitHiLo, type Vec3 } from './math';

// Every star's direction, brightness and size is computed here, in the vertex shader.
// The CPU uploads the catalogue once and then only sends the observer position and camera each frame.
const COMMON = `#version 300 es
precision highp float;
uniform vec3 uObsHi;
uniform vec3 uObsLo;
uniform mat3 uView;
uniform vec2 uProj;
vec3 relOf(vec3 p) { return (p - uObsHi) - uObsLo; }
`;

const STAR_VS = COMMON + `
layout(location=0) in vec3 aPos;
layout(location=1) in float aAbsMag;
layout(location=2) in vec3 aColor;
uniform float uLimMag;
uniform float uPx;
uniform float uMaxPoint;
uniform vec4 uShift;  // direction of flight, and how strongly the sky turns blue ahead and red behind
out vec3 vColor;
out float vAlpha;
out float vCore;
out float vR;     // core radius in pixels
out float vS;     // sprite radius in pixels
out float vGlow;  // 0..1: how far the star outshines the largest dot
out float vNear;  // 0..1: close enough to be a sun rather than a point
void main() {
  vec3 rel = relOf(aPos);
  float d = max(length(rel), 1e-5);
  vec3 v = uView * (rel / d);
  float mag = aAbsMag + 5.0 * log(d / 32.6156) * 0.4342944819;
  float lum = pow(10.0, -0.4 * (mag - uLimMag));
  // Doppler shift: above 1 ahead, where stars are bluer and a little brighter, below 1 behind.
  float shift = (1.0 + uShift.w * dot(rel / d, uShift.xyz)) / sqrt(1.0 - uShift.w * uShift.w);
  lum *= pow(shift, 0.7);
  if (lum < 0.2 || v.z > -0.01) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); gl_PointSize = 0.0; return; }
  // Stellarium's point-source model: radius grows as luminance^0.6, so each magnitude is a clear step in size.
  // Stars that would be smaller than the minimum dot keep that size and dim instead.
  float rr = 0.52 * pow(lum, 0.6);
  vAlpha = min(1.0, rr * rr / 1.44);
  float r = clamp(rr, 1.2, 9.0) * uPx;
  vCore = clamp((r / uPx - 1.5) / 5.0, 0.0, 1.0);
  float hue = clamp(log2(shift) * 0.9, -0.85, 0.85);
  vColor = mix(aColor, hue > 0.0 ? vec3(0.42, 0.62, 1.0) : vec3(1.0, 0.34, 0.14), abs(hue));
  gl_Position = vec4(v.xy * uProj, 0.0, -v.z);
  // A star too bright for the largest dot spills the rest of its light into a glow that grows with each magnitude.
  float over = log2(max(rr / 9.0, 1.0));
  vGlow = clamp(over / 6.0, 0.0, 1.0);
  // Any star becomes a small sun once the observer has arrived at it; a luminous one a large sun, from further away.
  vNear = max(0.5 * (1.0 - smoothstep(0.06, 0.4, d)), 1.0 - smoothstep(-14.0, -7.0, mag));
  vR = r;
  vS = min(r * 2.0 + min(over * 14.0, 110.0) * uPx + vNear * 60.0 * uPx, uMaxPoint * 0.5);
  gl_PointSize = max(vS * 2.0, 2.0);
}`;

const STAR_FS = `#version 300 es
precision highp float; // offsets in pixels are squared below, which overflows medium precision on phones
in vec3 vColor;
in float vAlpha;
in float vCore;
in float vR;
in float vS;
in float vGlow;
in float vNear;
out vec4 o;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float d2 = dot(c, c);
  if (d2 > 1.0) discard;
  vec2 px = c * vS;                         // offset from the star's centre in pixels
  float q2 = dot(px, px) / (vR * vR);       // the same in core radii, squared
  float core = exp(-q2 * 3.5);
  float halo = exp(-q2 * 0.875) * 0.22 * (0.4 + vCore);
  float edge = (1.0 - d2) * (1.0 - d2);     // glow and sun reach zero at the sprite's rim
  // Glow: a long soft skirt. Near a star it widens into a disc of light.
  float glow = vGlow * 0.5 / (1.0 + q2 * 0.35) * edge;
  float sun = vNear * exp(-q2 * 0.05) * 0.9 * edge;
  float white = clamp(core * (0.35 + 0.5 * vCore) + sun * 0.6, 0.0, 1.0);
  vec3 col = mix(vColor, vec3(1.0), white);
  o = vec4(col * (core + halo) * vAlpha + vColor * glow + mix(vColor, vec3(1.0), 0.5) * sun, 1.0);
}`;

const LINE_VS = COMMON + `
layout(location=0) in vec2 aCorner;
layout(location=1) in vec3 aA;
layout(location=2) in vec3 aB;
layout(location=3) in float aFade;
uniform vec2 uHalfView;
uniform float uWidth;
uniform float uGap;
out float vSide;
out float vFade;
void main() {
  vFade = aFade;
  if (aFade < 0.004) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  vec3 a = uView * normalize(relOf(aA));
  vec3 b = uView * normalize(relOf(aB));
  float near = -0.05;
  if (a.z > near && b.z > near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  if (a.z > near) a = mix(b, a, (near - b.z) / (a.z - b.z));
  else if (b.z > near) b = mix(a, b, (near - a.z) / (b.z - a.z));
  vec2 sa = a.xy * uProj / (-a.z) * uHalfView;
  vec2 sb = b.xy * uProj / (-b.z) * uHalfView;
  vec2 dv = sb - sa;
  float l = length(dv);
  vec2 dir = l > 1e-4 ? dv / l : vec2(1.0, 0.0);
  float gap = min(uGap, l * 0.3);
  sa += dir * gap;
  sb -= dir * gap;
  vec2 n = vec2(-dir.y, dir.x);
  vec2 p = mix(sa, sb, aCorner.x) + n * aCorner.y * uWidth * 0.5;
  vSide = aCorner.y;
  gl_Position = vec4(p / uHalfView, 0.0, 1.0);
}`;

const LINE_FS = `#version 300 es
precision mediump float;
uniform vec4 uColor;
in float vSide;
in float vFade;
out vec4 o;
void main() {
  float a = uColor.a * vFade * smoothstep(1.0, 0.35, abs(vSide));
  o = vec4(uColor.rgb * a, 1.0);
}`;

// Artwork follows the stars of its figure. uBase places the picture as a whole (a fit over all the figure's
// stars, computed in rig.ts); then every star (a pin) pulls its neighbourhood of the picture to where that star
// is now, so the drawing bends with the figure as the observer travels.
const ART_VS = COMMON + `
layout(location=0) in vec2 aUv;
uniform mat3 uBase;
uniform int uPins;
uniform vec3 uPinPos[24];
uniform vec2 uPinUv[24];
out vec2 vUv;
void main() {
  vec3 d = normalize(uBase * vec3(aUv, 1.0));
  vec3 off = vec3(0.0);
  float sw = 0.0;
  for (int i = 0; i < 24; i++) {
    if (i >= uPins) break;
    vec2 q = aUv - uPinUv[i];
    float k = 1.0 / (dot(q, q) + 1e-5);
    vec3 pull = normalize(relOf(uPinPos[i])) - normalize(uBase * vec3(uPinUv[i], 1.0));
    // A star that has run far from its spot (a near neighbour of the observer) lets go instead of tearing the picture.
    off += k * pull * (1.0 - smoothstep(0.12, 0.3, length(pull)));
    sw += k;
  }
  if (sw > 0.0) d = normalize(d + off / sw);
  vec3 v = uView * d;
  vUv = aUv;
  gl_Position = vec4(v.xy * uProj, 0.0, -v.z);
}`;

const ART_FS = `#version 300 es
precision mediump float;
uniform sampler2D uTex;
uniform float uOpacity;
in vec2 vUv;
out vec4 o;
void main() {
  vec4 t = texture(uTex, vUv);
  vec2 e = smoothstep(vec2(0.0), vec2(0.04), vUv) * smoothstep(vec2(0.0), vec2(0.04), 1.0 - vUv);
  o = vec4(t.rgb * t.a * uOpacity * e.x * e.y, 1.0);
}`;

export function program(gl: WebGL2RenderingContext, vs: string, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader error');
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link error');
  return p;
}

export interface Camera {
  pos: Vec3; yaw: number; pitch: number; fov: number;
  /** Which way is up in the sky being shown; yaw and pitch are measured in it. */
  up: Vec3;
  /** Head tilt in radians: zero except while the sky turns over to another culture's up. */
  roll: number;
  /** Direction of flight, and how strongly it colours the stars: 0 at rest, always under 1. */
  shift?: { dir: Vec3; amount: number };
}

export interface LineSet { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; fadeBuffer: WebGLBuffer; count: number; }

export interface Artwork {
  /** Set by the app: 0 hides the picture, 1 shows it fully. */
  fade?: () => number;
  /** Overall placement for the current observer, from fitBase in rig.ts (column-major 3x3). Null hides the picture. */
  base: number[] | null;
  /** Every star of the figure with its spot on the picture: flat xyz positions and flat uv pairs, at most MAX_PINS. */
  pinPos: Float32Array;
  pinUv: Float32Array;
  /** Per pin, the length of the placement vector at home (see homeScale in rig.ts). */
  pinScale: number[];
  texture: WebGLTexture;
}

/** Affine weights matrix for three image anchors, or null when they are collinear. Column-major for WebGL. */
export function anchorWeights(uv: [number, number][]): number[] | null {
  const [[u0, v0], [u1, v1], [u2, v2]] = uv;
  const det = (u1 - u0) * (v2 - v0) - (u2 - u0) * (v1 - v0);
  if (Math.abs(det) < 1e-6) return null;
  // w1 = ((u-u0)(v2-v0) - (u2-u0)(v-v0)) / det ; w2 = ((u1-u0)(v-v0) - (u-u0)(v1-v0)) / det ; w0 = 1 - w1 - w2
  const w1 = [(v2 - v0) / det, -(u2 - u0) / det, (-u0 * (v2 - v0) + v0 * (u2 - u0)) / det];
  const w2 = [-(v1 - v0) / det, (u1 - u0) / det, (u0 * (v1 - v0) - v0 * (u1 - u0)) / det];
  const w0 = [-w1[0] - w2[0], -w1[1] - w2[1], 1 - w1[2] - w2[2]];
  return [w0[0], w1[0], w2[0], w0[1], w1[1], w2[1], w0[2], w1[2], w2[2]];
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  private starProg: WebGLProgram;
  private lineProg: WebGLProgram;
  private artProg: WebGLProgram;
  private starVao: WebGLVertexArrayObject;
  private cornerBuf: WebGLBuffer;
  private artVao: WebGLVertexArrayObject;
  private artVerts = 0;
  private starCount = 0;
  private starBuffer: WebGLBuffer | null = null;
  private uniforms = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  width = 1; height = 1; dpr = 1;
  /** The largest star sprite this graphics card draws, in pixels. */
  private maxPoint: number;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
    this.starProg = program(gl, STAR_VS, STAR_FS);
    this.lineProg = program(gl, LINE_VS, LINE_FS);
    this.artProg = program(gl, ART_VS, ART_FS);
    this.starVao = gl.createVertexArray()!;
    this.cornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, -1, 1, -1, 0, 1, 1, 1]), gl.STATIC_DRAW);

    // Artwork grid: subdivided so the picture follows the sky's curvature.
    const N = 24, verts: number[] = [];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u0 = x / N, u1 = (x + 1) / N, v0 = y / N, v1 = (y + 1) / N;
      verts.push(u0, v0, u1, v0, u0, v1, u1, v0, u1, v1, u0, v1);
    }
    this.artVerts = verts.length / 2;
    this.artVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.artVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(verts), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  /** Sends slots of star data again, after stars were loaded, dropped or moved in time. */
  updateStars(cat: Catalog, from = 0, to = cat.count) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starBuffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, from * STAR_STRIDE, new Uint8Array(cat.buffer, from * STAR_STRIDE, (to - from) * STAR_STRIDE));
    this.starCount = cat.count;
  }

  /** Uploads the whole catalogue. Nothing per-star is sent again unless the clock is moved. */
  setCatalog(cat: Catalog) {
    const gl = this.gl;
    gl.bindVertexArray(this.starVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, (this.starBuffer = gl.createBuffer()));
    gl.bufferData(gl.ARRAY_BUFFER, cat.buffer, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STAR_STRIDE, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, STAR_STRIDE, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.UNSIGNED_BYTE, true, STAR_STRIDE, 16);
    gl.bindVertexArray(null);
    this.starCount = cat.count;
  }

  createLineSet(): LineSet {
    const gl = this.gl;
    const vao = gl.createVertexArray()!, buffer = gl.createBuffer()!, fadeBuffer = gl.createBuffer()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 24, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 24, 12);
    gl.vertexAttribDivisor(2, 1);
    gl.bindBuffer(gl.ARRAY_BUFFER, fadeBuffer);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, 4, 0);
    gl.vertexAttribDivisor(3, 1);
    gl.bindVertexArray(null);
    return { vao, buffer, fadeBuffer, count: 0 };
  }

  /** `segments` holds 6 floats per segment: both end stars' positions. */
  updateLineSet(set: LineSet, segments: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, set.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, segments, gl.DYNAMIC_DRAW);
    set.count = segments.length / 6;
    this.updateLineFade(set, new Float32Array(set.count).fill(1));
  }

  /** One opacity per segment, so each figure can fade on its own. */
  updateLineFade(set: LineSet, fade: Float32Array) {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, set.fadeBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, fade, gl.DYNAMIC_DRAW);
  }

  createTexture(img: TexImageSource): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = Math.round(this.canvas.clientWidth * dpr), h = Math.round(this.canvas.clientHeight * dpr);
    if (w !== this.canvas.width || h !== this.canvas.height) { this.canvas.width = w; this.canvas.height = h; }
    this.width = w; this.height = h; this.dpr = dpr;
  }

  private u(p: WebGLProgram, name: string) {
    let m = this.uniforms.get(p);
    if (!m) this.uniforms.set(p, (m = new Map()));
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  private common(p: WebGLProgram, cam: Camera) {
    const gl = this.gl;
    gl.useProgram(p);
    const { hi, lo } = splitHiLo(cam.pos);
    const { right, up, forward } = cameraBasis(cam.yaw, cam.pitch, cam.up, cam.roll);
    const f = 1 / Math.tan((cam.fov * Math.PI) / 360);
    gl.uniform3f(this.u(p, 'uObsHi'), hi[0], hi[1], hi[2]);
    gl.uniform3f(this.u(p, 'uObsLo'), lo[0], lo[1], lo[2]);
    // Column-major: rows of the world-to-view rotation are right, up, -forward.
    gl.uniformMatrix3fv(this.u(p, 'uView'), false, [right[0], up[0], -forward[0], right[1], up[1], -forward[1], right[2], up[2], -forward[2]]);
    gl.uniform2f(this.u(p, 'uProj'), f / (this.width / this.height), f);
  }

  begin() {
    const gl = this.gl;
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0.004, 0.006, 0.016, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
  }

  drawArtwork(cam: Camera, art: Artwork, opacity: number) {
    if (!art.base) return;
    const gl = this.gl, p = this.artProg;
    this.common(p, cam);
    gl.uniformMatrix3fv(this.u(p, 'uBase'), false, art.base);
    gl.uniform1i(this.u(p, 'uPins'), art.pinUv.length / 2);
    gl.uniform3fv(this.u(p, 'uPinPos'), art.pinPos);
    gl.uniform2fv(this.u(p, 'uPinUv'), art.pinUv);
    gl.uniform1f(this.u(p, 'uOpacity'), opacity);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, art.texture);
    gl.uniform1i(this.u(p, 'uTex'), 0);
    gl.bindVertexArray(this.artVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.artVerts);
  }

  drawLines(cam: Camera, set: LineSet, color: [number, number, number, number], widthPx: number) {
    if (!set.count) return;
    const gl = this.gl, p = this.lineProg;
    this.common(p, cam);
    gl.uniform2f(this.u(p, 'uHalfView'), this.width / 2, this.height / 2);
    gl.uniform1f(this.u(p, 'uWidth'), widthPx * this.dpr);
    gl.uniform1f(this.u(p, 'uGap'), 7 * this.dpr);
    gl.uniform4fv(this.u(p, 'uColor'), color);
    gl.bindVertexArray(set.vao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, set.count);
  }

  drawStars(cam: Camera) {
    const gl = this.gl, p = this.starProg;
    this.common(p, cam);
    gl.uniform1f(this.u(p, 'uLimMag'), limitingMagnitude(cam.fov));
    gl.uniform1f(this.u(p, 'uPx'), this.dpr * Math.max(0.8, Math.min(1.5, this.height / this.dpr / 800)));
    gl.uniform1f(this.u(p, 'uMaxPoint'), this.maxPoint);
    gl.uniform4f(this.u(p, 'uShift'), ...(cam.shift?.dir ?? [0, 0, 0]), cam.shift?.amount ?? 0);
    gl.bindVertexArray(this.starVao);
    gl.drawArrays(gl.POINTS, 0, this.starCount);
  }
}
