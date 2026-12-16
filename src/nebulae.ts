/**
 * Draws nebulae and galaxies as soft clouds with real depth, so that one can fly around and into them. Where they are and how large
 * is real; the detail of their shapes is made up.
 *
 * Adding up the light along every line of sight is slow, and the clouds have no sharp edges, so they are drawn into a small picture
 * that is enlarged to the screen, and only when the view has changed.
 */
import type { Vec3 } from './math';
import { existsAt, OBJECTS, type Kind } from './objects';
import { program } from './renderer';

const KINDS: Kind[] = ['cloud', 'shell', 'threads', 'haze', 'galaxy'];

// Distances are in radii of the object being drawn.
const VS = `#version 300 es
uniform mat3 uView;
uniform vec2 uProj;
uniform vec3 uC;
out vec3 vRay;
void main() {
  vec2 c = vec2((gl_VertexID & 1) != 0 ? 1.0 : -1.0, (gl_VertexID & 2) != 0 ? 1.0 : -1.0);
  float d = length(uC);
  // From inside or close by it may be anywhere on screen; otherwise a square around it is enough.
  if (d < 1.4) { gl_Position = vec4(c, 0.0, 1.0); vRay = transpose(uView) * vec3(c / uProj, -1.0); return; }
  vec3 f = uC / d, s = normalize(cross(f, abs(f.z) > 0.9 ? vec3(1, 0, 0) : vec3(0, 0, 1))), t = cross(s, f);
  vRay = uC + (s * c.x + t * c.y) * d / sqrt(d * d - 1.0);
  vec3 v = uView * vRay;
  gl_Position = vec4(v.xy * uProj, 0.0, -v.z);
}`;

const FS = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec3 vRay;
uniform vec3 uC, uInner, uOuter, uAxis;
uniform float uSeed, uPower, uLong, uTrait;
uniform int uKind;
uniform sampler3D uNoise;
out vec4 o;
float noise(vec3 p) { vec3 i = floor(p), f = p - i; return textureLod(uNoise, (i + 0.5 + f * f * (3.0 - 2.0 * f)) / 32.0, 0.0).r; }
float fbm(vec3 p) { return 0.5 * noise(p) + 0.27 * noise(p * 2.1 + 5.0) + 0.15 * noise(p * 4.3 + 9.0) + 0.08 * noise(p * 8.7 + 2.0); }
float bell(float x) { return exp(-x * x); }

// Light given off and held back at a place in the object.
void matter(vec3 q, out vec3 glow, out float dust) {
  float r = length(q), z = dot(q, uAxis);
  glow = vec3(0.0); dust = 0.0;
  if (r > 1.0) return;
  vec3 s = q * 2.2 + uSeed * 7.3;
  if (uKind == 1) { // Nested shells, open along the axis.
    float w = length(q - uAxis * z * 0.25), n = fbm(s * 2.0), streaks = fbm(q / max(r, 0.05) * 9.0 + uSeed + r * 1.5);
    float open = 1.0 - 0.75 * smoothstep(0.3, 0.8, abs(z) / max(r, 0.01)), at = w - 0.3 * (n - 0.5);
    float shell = bell((at - 0.5) / 0.1) * open + uTrait * (bell((at - 0.3) / 0.05) + 0.35 * bell((at - 0.78) / 0.07));
    glow = mix(uInner, uOuter, smoothstep(0.44, 0.66, at)) * shell * smoothstep(0.2, 0.75, 0.5 * n + 0.6 * streaks) * 4.0 + uInner * 0.45 * exp(-w * w * 9.0);
  } else if (uKind == 2) { // Thin crumpled sheets, brightest where seen edge on.
    float n = fbm(s * 0.9), shell = bell((r - 0.78 - 0.2 * (n - 0.5)) / 0.07);
    glow = uInner * uTrait * 0.5 * exp(-r * r * 4.0) * n;
    if (shell < 0.01) return;
    float w = 1.0 - abs(2.0 * fbm(s * 1.7 + n * 2.5) - 1.0);
    glow += mix(uInner, uOuter, smoothstep(0.74, 0.86, r + 0.12 * (noise(s * 4.0) - 0.5))) * shell * mix(smoothstep(0.48, 0.62, noise(q * 1.6 + uSeed)), 1.0, uTrait) * pow(w, 14.0) * 16.0;
  } else if (uKind == 4) { // A thin disc with two arms, dust between them, and a bright middle.
    vec3 x = normalize(cross(uAxis, vec3(0.31, 0.2, 0.93))), y = cross(uAxis, x);
    float R = length(q - uAxis * z), a = atan(dot(q, y), dot(q, x)), disc = exp(-abs(z) / 0.035) * exp(-R * 4.5) * smoothstep(1.0, 0.7, R);
    float arm = 0.5 + 0.5 * cos(2.0 * a + 9.0 * log(R + 0.08)), n = fbm(s * 3.0);
    glow = (mix(uInner, uOuter, smoothstep(0.1, 0.5, R)) * disc * (0.35 + arm * n * 1.6) * 9.0 + uInner * exp(-r * r * 160.0) * 9.0) * 1.2;
    dust = exp(-abs(z) / 0.02) * (1.0 - arm) * smoothstep(0.35, 0.6, n) * smoothstep(0.9, 0.2, R) * 14.0;
  } else {
    vec3 warp = vec3(fbm(s + 1.7), fbm(s + 9.2), fbm(s + 4.4)) - 0.5;
    float n = fbm(s + warp * 2.6), edge = 1.0 - smoothstep(0.55, 1.0, r), dens = smoothstep(0.42, 0.72, n + 0.16 * (0.6 - r)) * edge;
    if (uKind == 3) { glow = mix(uInner, uOuter, smoothstep(0.4, 0.6, noise(s * 0.8 + 3.0))) * dens * 0.28 / (0.12 + r * r * 3.0); return; }
    // Hollowed out by the stars that light it, with darker dust in front and between.
    float hollow = smoothstep(0.1, 0.42, length(q - vec3(0.12, -0.18, 0.1)) + 0.5 * (n - 0.5));
    glow = mix(uInner, uOuter, smoothstep(0.1, 0.5, r)) * dens * (0.25 + 0.75 * hollow) * 0.8 / (0.16 + r * r * 3.2);
    glow *= smoothstep(uTrait - 0.2, uTrait + 0.05, r + 0.5 * (n - 0.5));
    dust = smoothstep(0.56, 0.74, fbm(s * 1.4 + 20.0 + warp)) * edge * 3.0;
  }
}
void main() {
  vec3 d = normalize(vRay), c = uC;
  // A long cloud is a round one in a space squeezed across its long side.
  if (uLong > 1.0) { d = uAxis * dot(d, uAxis) + (d - uAxis * dot(d, uAxis)) * uLong; c = uAxis * dot(c, uAxis) + (c - uAxis * dot(c, uAxis)) * uLong; }
  float dd = dot(d, d), along = dot(d, c) / dd;
  vec3 near = c - d * along;
  float h = (1.0 - dot(near, near)) / dd;
  if (h <= 0.0) discard;
  h = sqrt(h);
  // Measured from the point of the ray nearest the middle, which keeps its precision for objects very far away.
  float from = max(-h, -along), to = h;
  // All of a galaxy lies near its disc, so the steps are spent there.
  if (uKind == 4) {
    float dz = dot(d, uAxis), nz = dot(near, uAxis), t1 = (nz - 0.2) / dz, t2 = (nz + 0.2) / dz;
    if (abs(dz) > 0.001) { from = max(from, min(t1, t2)); to = min(to, max(t1, t2)); }
  }
  if (to <= from) discard;
  const int STEPS = 40;
  float dt = (to - from) / float(STEPS), through = 1.0;
  vec3 sum = vec3(0.0);
  for (int i = 0; i < STEPS; i++) {
    vec3 g; float k;
    matter(d * (from + dt * (float(i) + 0.5)) - near, g, k);
    sum += g * through * dt;
    through *= exp(-k * dt);
  }
  sum *= uPower;
  // Held back where it is brightest, as a whole, so that its colour stays.
  o = vec4(sum / (1.0 + 0.8 * max(sum.r, max(sum.g, sum.b))), through);
}`;

const SHOW_VS = `#version 300 es
out vec2 vUv;
void main() {
  vUv = vec2((gl_VertexID & 1) != 0 ? 1.0 : 0.0, (gl_VertexID & 2) != 0 ? 1.0 : 0.0);
  gl_Position = vec4(vUv * 2.0 - 1.0, 0.0, 1.0);
}`;
const SHOW_FS = `#version 300 es
precision highp float;
in vec2 vUv;
uniform sampler2D uTex;
out vec4 o;
void main() { // Four samples soften the enlargement.
  vec2 e = 0.5 / vec2(textureSize(uTex, 0));
  o = 0.25 * (texture(uTex, vUv + e) + texture(uTex, vUv - e) + texture(uTex, vUv + vec2(e.x, -e.y)) + texture(uTex, vUv + vec2(-e.x, e.y)));
}`;

/** Objects smaller than this on the small picture, in pixels from middle to edge, are left out. */
const SMALLEST = 0.7;

export class Nebulae {
  private prog: WebGLProgram;
  private show: WebGLProgram;
  private vao: WebGLVertexArrayObject;
  private tex: WebGLTexture;
  private noise: WebGLTexture;
  private frame: WebGLFramebuffer;
  private at = new Map<string, WebGLUniformLocation | null>();
  private size = [0, 0];
  private drawn: number[] = [];
  private any = false;

  /** `side` is the length in pixels of the longer side of the small picture. */
  constructor(private gl: WebGL2RenderingContext, private side: number) {
    this.prog = program(gl, VS, FS);
    this.show = program(gl, SHOW_VS, SHOW_FS);
    this.vao = gl.createVertexArray()!;
    this.tex = gl.createTexture()!;
    this.frame = gl.createFramebuffer()!;
    this.noise = gl.createTexture()!;
    // Random values from a fixed sequence, so every visitor sees the same clouds. A texture of them is far quicker than computing them.
    const values = new Uint8Array(32 ** 3);
    for (let i = 0, x = 12345; i < values.length; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; values[i] = x >>> 23; }
    gl.bindTexture(gl.TEXTURE_3D, this.noise);
    gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, 32, 32, 32);
    gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, 32, 32, 32, gl.RED, gl.UNSIGNED_BYTE, values);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  private u(name: string) {
    if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.prog, name));
    return this.at.get(name)!;
  }

  private resize(w: number, h: number) {
    if (w === this.size[0] && h === this.size[1]) return;
    const gl = this.gl;
    this.size = [w, h];
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
  }

  /** Draws the small picture if the view has changed. Call before the frame is cleared: it changes the target and the blending. */
  update(pos: Vec3, view: { right: Vec3; up: Vec3; forward: Vec3 }, fov: number, aspect: number, years = 0) {
    const now = [...pos, ...view.right, ...view.up, fov, aspect, years];
    if (now.length === this.drawn.length && now.every((v, i) => v === this.drawn[i])) return;
    this.drawn = now;
    const gl = this.gl, f = 1 / Math.tan((fov * Math.PI) / 360), w = Math.round(aspect > 1 ? this.side : this.side * aspect), h = Math.round(aspect > 1 ? this.side / aspect : this.side);
    const list = OBJECTS.filter((o) => existsAt(o, years)).map((o) => { const c = o.pos.map((x, k) => (x - pos[k]) / o.r) as Vec3; return { o, c, d: Math.hypot(...c) }; })
      .filter(({ c, d }) => d < 1.4 || ((f * h) / 2 / d > SMALLEST && c[0] * view.forward[0] + c[1] * view.forward[1] + c[2] * view.forward[2] > -1.4))
      .sort((a, b) => b.d * b.o.r - a.d * a.o.r);
    this.any = list.length > 0;
    if (!this.any) return;
    gl.activeTexture(gl.TEXTURE0);
    this.resize(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.frame);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    // Far ones first; nearer dust dims them. The last channel keeps how much of the sky behind still shows.
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.SRC_ALPHA, gl.ZERO, gl.SRC_ALPHA);
    gl.useProgram(this.prog);
    gl.bindVertexArray(this.vao);
    gl.bindTexture(gl.TEXTURE_3D, this.noise);
    gl.uniform1i(this.u('uNoise'), 0);
    gl.uniform2f(this.u('uProj'), f / aspect, f);
    gl.uniformMatrix3fv(this.u('uView'), false, [0, 1, 2].flatMap((k) => [view.right[k], view.up[k], -view.forward[k]]));
    for (const { o, c, d } of list) {
      // Tiny ones fade in instead of popping up, and the glow is held back inside, where it fills the view and would drown the stars.
      const size = (f * h) / 2 / d, shown = Math.min(1, (size - SMALLEST) / 1.5) * (0.5 + 0.5 * Math.min(1, Math.max(0, (d - 0.4) / 1.4)));
      gl.uniform3f(this.u('uC'), ...c);
      gl.uniform3f(this.u('uInner'), ...o.inner);
      gl.uniform3f(this.u('uOuter'), ...o.outer);
      gl.uniform3f(this.u('uAxis'), ...o.axis);
      gl.uniform1f(this.u('uSeed'), o.seed);
      gl.uniform1f(this.u('uPower'), o.power * shown);
      gl.uniform1f(this.u('uLong'), o.long);
      gl.uniform1f(this.u('uTrait'), o.trait);
      gl.uniform1i(this.u('uKind'), KINDS.indexOf(o.kind));
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /** Lays the picture over the Milky Way, dimming it where there is dust. Leaves the blending as the renderer set it. */
  draw() {
    if (!this.any) return;
    const gl = this.gl;
    gl.blendFunc(gl.ONE, gl.SRC_ALPHA);
    gl.useProgram(this.show);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.blendFunc(gl.ONE, gl.ONE);
  }
}
