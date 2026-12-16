// Prototype: nebulae as soft 3D clouds at their real places. `look` 1 is close to the eye, 2 is like a photograph.
import type { Vec3 } from './math';
import { program } from './renderer';

const D = Math.PI / 180;
const at = (ra: number, dec: number, ly: number): Vec3 => [ly * Math.cos(dec * D) * Math.cos(ra * D), ly * Math.cos(dec * D) * Math.sin(ra * D), ly * Math.sin(dec * D)];
// kind: 0 glowing cloud, 1 shell around a dying star, 2 threads of an exploded star, 3 dust lit by blue stars
export const NEBULAE = [
  { name: 'Orion Nebula', pos: at(83.82, -5.39, 1344), r: 20, kind: 0, seed: 3, power: 1.5 },
  { name: 'North America Nebula', pos: at(314.75, 44.37, 2590), r: 60, kind: 0, seed: 11, power: 0.5 },
  { name: 'California Nebula', pos: at(60.8, 36.4, 1200), r: 34, kind: 0, seed: 23, power: 0.4 },
  { name: 'Rosette Nebula', pos: at(97.98, 4.94, 5200), r: 65, kind: 0, seed: 31, power: 0.7 },
  { name: 'Lagoon Nebula', pos: at(270.92, -24.38, 4100), r: 50, kind: 0, seed: 41, power: 1.1 },
  { name: 'Veil Nebula', pos: at(312.75, 30.67, 2400), r: 65, kind: 2, seed: 7, power: 0.8 },
  { name: 'Helix Nebula', pos: at(337.41, -20.84, 655), r: 2, kind: 1, seed: 5, power: 0.9 },
  { name: 'Ring Nebula', pos: at(283.4, 33.03, 2570), r: 1.4, kind: 1, seed: 9, power: 1.3 },
  { name: 'Pleiades', pos: at(56.75, 24.12, 444), r: 9, kind: 3, seed: 13, power: 0.5 },
];

const VS = `#version 300 es
uniform mat3 uView; uniform vec2 uProj; uniform vec3 uC; uniform float uR;
out vec3 vRay;
void main() {
  vec2 c = vec2((gl_VertexID & 1) != 0 ? 1.0 : -1.0, (gl_VertexID & 2) != 0 ? 1.0 : -1.0);
  float d = length(uC);
  if (d < uR * 1.4) { gl_Position = vec4(c, 0.0, 1.0); vRay = transpose(uView) * vec3(c / uProj, -1.0); return; }
  vec3 f = uC / d, s = normalize(cross(f, abs(f.z) > 0.9 ? vec3(1, 0, 0) : vec3(0, 0, 1))), t = cross(s, f);
  vRay = uC + (s * c.x + t * c.y) * uR * d / sqrt(d * d - uR * uR);
  vec3 v = uView * vRay; gl_Position = vec4(v.xy * uProj, 0.0, -v.z);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vRay; uniform vec3 uC; uniform float uR, uSeed, uPower; uniform int uKind, uLook; uniform vec3 uAxis;
out vec4 o;
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { return 0.5 * noise(p) + 0.27 * noise(p * 2.1 + 5.0) + 0.15 * noise(p * 4.3 + 9.0) + 0.08 * noise(p * 8.7 + 2.0); }
// Light given off and light held back at a place in the cloud, whose radius is 1.
void cloud(vec3 q, out vec3 glow, out float dust) {
  float r = length(q); vec3 s = q * 2.2 + uSeed * 7.3; float edge = 1.0 - smoothstep(0.55, 1.0, r); dust = 0.0;
  if (uKind == 1) { // two nested shells, open at the poles
    float z = dot(q, uAxis), rr = length(q - uAxis * z * 0.25), n = fbm(s * 2.0);
    float shell = exp(-pow((rr - 0.5 - 0.12 * (n - 0.5)) / 0.11, 2.0)) * (1.0 - 0.75 * smoothstep(0.3, 0.8, abs(z) / max(r, 0.01)));
    glow = (mix(vec3(0.25, 0.85, 0.8), vec3(1.0, 0.35, 0.28), smoothstep(0.42, 0.62, rr)) * shell * (0.5 + n) * 2.2 + vec3(0.15, 0.4, 0.45) * exp(-rr * rr * 9.0)) * 1.5;
  } else if (uKind == 2) { // thin sheets seen edge on
    float n = fbm(s * 0.9), w = 1.0 - abs(2.0 * fbm(s * 1.7 + n * 2.5) - 1.0), shell = exp(-pow((r - 0.78 - 0.2 * (n - 0.5)) / 0.07, 2.0));
    float part = smoothstep(0.48, 0.62, noise(q * 1.6 + uSeed));
    glow = mix(vec3(0.25, 0.75, 0.9), vec3(1.0, 0.35, 0.3), smoothstep(0.74, 0.86, r + 0.12 * (noise(s * 4.0) - 0.5))) * shell * part * pow(w, 14.0) * 16.0;
  } else {
    vec3 warp = vec3(fbm(s + 1.7), fbm(s + 9.2), fbm(s + 4.4)) - 0.5; float n = fbm(s + warp * 2.6);
    float dens = smoothstep(0.42, 0.72, n + 0.16 * (0.6 - r)) * edge;
    if (uKind == 3) { glow = vec3(0.35, 0.55, 1.0) * dens * 0.7 / (0.12 + r * r * 3.0) * 0.4; return; }
    // Hollowed out by the stars that light it; colder and redder away from them, dark where the gas is thickest.
    float hollow = smoothstep(0.1, 0.42, length(q - vec3(0.12, -0.18, 0.1)) + 0.5 * (n - 0.5)), lit = 1.0 / (0.16 + r * r * 3.2);
    glow = mix(vec3(0.75, 0.8, 0.85), vec3(1.0, 0.3, 0.36), smoothstep(0.1, 0.5, r)) * dens * (0.25 + 0.75 * hollow) * lit * 0.8;
    dust = smoothstep(0.56, 0.74, fbm(s * 1.4 + 20.0 + warp)) * edge * 3.0;
  }
}
void main() {
  vec3 d = normalize(vRay); float b = dot(d, uC), h = uR * uR - dot(uC, uC) + b * b; if (h <= 0.0) discard;
  float t0 = max(0.0, b - sqrt(h)), t1 = b + sqrt(h); if (t1 <= 0.0) discard;
  const int N = 40; float dt = (t1 - t0) / float(N) / uR, through = 1.0; vec3 sum = vec3(0.0);
  for (int i = 0; i < N; i++) { vec3 g; float k; cloud((d * (t0 + (t1 - t0) * (float(i) + 0.5) / float(N)) - uC) / uR, g, k); sum += g * through * dt; through *= exp(-k * dt); }
  sum *= uPower;
  if (uLook == 1) sum = mix(vec3(dot(sum, vec3(0.3, 0.5, 0.2))) * vec3(0.9, 1.0, 1.0), sum, 0.4) * 0.5;
  sum /= 1.0 + 0.8 * max(sum.r, max(sum.g, sum.b));
  o = vec4(sum, through);
}`;
const SHOW_VS = `#version 300 es
out vec2 vUv; void main() { vUv = vec2((gl_VertexID & 1) != 0 ? 1.0 : 0.0, (gl_VertexID & 2) != 0 ? 1.0 : 0.0); gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0); }`;
const SHOW_FS = `#version 300 es
precision highp float; in vec2 vUv; uniform sampler2D uTex; out vec4 o;
void main() { vec2 e = 0.5 / vec2(textureSize(uTex, 0)); // four taps soften the enlargement
  o = 0.25 * (texture(uTex, vUv + e) + texture(uTex, vUv - e) + texture(uTex, vUv + vec2(e.x, -e.y)) + texture(uTex, vUv + vec2(-e.x, e.y))); }`;

export class Nebulae {
  look = 0; side = 720;
  private prog: WebGLProgram; private show: WebGLProgram; private vao: WebGLVertexArrayObject; private tex: WebGLTexture; private fb: WebGLFramebuffer; private w = 0; private h = 0;
  constructor(private gl: WebGL2RenderingContext) {
    this.prog = program(gl, VS, FS); this.show = program(gl, SHOW_VS, SHOW_FS); this.vao = gl.createVertexArray()!; this.tex = gl.createTexture()!; this.fb = gl.createFramebuffer()!;
  }
  /** Draws the clouds small. Call before the frame is cleared. */
  update(pos: Vec3, v: { right: Vec3; up: Vec3; forward: Vec3 }, fov: number, aspect: number) {
    if (!this.look) return;
    const gl = this.gl, p = this.prog, u = (n: string) => gl.getUniformLocation(p, n), f = 1 / Math.tan(fov * D / 2);
    const h = Math.round(aspect > 1 ? this.side / aspect : this.side), w = Math.round(h * aspect);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex);
    if (w !== this.w || h !== this.h) { this.w = w; this.h = h; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.viewport(0, 0, w, h); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.SRC_ALPHA);
    gl.useProgram(p); gl.bindVertexArray(this.vao); gl.uniform2f(u('uProj'), f / aspect, f); gl.uniform1i(u('uLook'), this.look);
    gl.uniformMatrix3fv(u('uView'), false, [0, 1, 2].flatMap((k) => [v.right[k], v.up[k], -v.forward[k]]));
    const list = NEBULAE.map((n) => { const c = n.pos.map((x, k) => x - pos[k]) as Vec3; return { n, c, d: Math.hypot(...c) }; }).sort((a, b) => b.d - a.d);
    for (const { n, c, d } of list) { if (n.r / d * f * h < 1) continue;
      gl.uniform3f(u('uC'), ...c); gl.uniform1f(u('uR'), n.r); { const l = Math.hypot(...n.pos); gl.uniform3f(u('uAxis'), n.pos[0] / l, n.pos[1] / l, n.pos[2] / l); } gl.uniform1f(u('uSeed'), n.seed); gl.uniform1f(u('uPower'), n.power); gl.uniform1i(u('uKind'), n.kind); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  draw() {
    if (!this.look) return; const gl = this.gl;
    gl.blendFunc(gl.ONE, gl.SRC_ALPHA); gl.useProgram(this.show); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.tex); gl.bindVertexArray(this.vao); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.blendFunc(gl.ONE, gl.ONE);
  }
}
