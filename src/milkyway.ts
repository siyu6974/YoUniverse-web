// Prototype: three ways to draw the Milky Way, picked with ?mw=1|2|3 in development.
import type { Vec3 } from './math';

const VS = `#version 300 es
void main() { vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2)); gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`;
const FS = `#version 300 es
precision highp float;
uniform mat3 uCam; uniform vec2 uTan, uSize; uniform vec3 uPos; uniform int uMode; uniform float uGain;
uniform sampler2D uS0, uS1, uS2, uDust;
out vec4 o;
const mat3 GAL = mat3(__GAL__); // equatorial to galactic: x to the centre, z to the north pole
const vec3 CENTRE = vec3(26.7, 0.0, -0.07);
float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
float noise(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z); }
float fbm(vec3 p) { return 0.55 * noise(p) + 0.29 * noise(p * 2.3 + 7.0) + 0.16 * noise(p * 5.1 + 3.0); }
vec3 light(vec3 q) { vec3 c = q - CENTRE; float R = length(c.xy), z = abs(c.z), r = length(c * vec3(1.0, 1.0, 1.6));
  float arm = 1.0 + 0.5 * cos(2.0 * (atan(c.y, c.x) + 3.6 * log(max(R, 1.0)) ) + 1.0) * smoothstep(8.0, 14.0, R);
  return vec3(0.82, 0.9, 1.0) * arm * exp(-R / 8.5) * (exp(-z / 0.45) + 0.12 * exp(-z / 2.0)) * 5.0 + vec3(1.0, 0.8, 0.55) * 3.0 * exp(-r / 2.2); }
vec2 uv(vec3 g) { return vec2(0.5 - atan(g.y, g.x) / 6.2831853, acos(clamp(g.z, -1.0, 1.0)) / 3.14159265); }
// Dust per thousand light-years. Near the Sun from the colours of Gaia's stars, in three layers of distance; elsewhere made up.
float dust(vec3 q, bool real) {
  float R = length(q.xy - CENTRE.xy), r = length(q), n = fbm(q * vec3(0.9, 0.9, 2.6));
  float made = exp(-abs(q.z) / 0.38) * exp(-max(0.0, R - 8.0) / 14.0) * smoothstep(0.38, 0.72, n) * 1.5;
  if (!real || r > 9.0) return made;
  vec3 e = textureLod(uDust, uv(q / max(r, 0.01)), 0.0).rgb; e = max(e * e * 2.0 - vec3(0.0, 0.0, 0.1), 0.0);
  float fine = 0.5 + fbm(q * 5.0), d = r < 1.4 ? e.r / 1.1 * smoothstep(0.15, 0.45, r) : r < 2.6 ? e.g / 1.2 : e.b / 5.0;
  return mix(d * 2.6 * fine * exp(-max(0.0, abs(q.z) - 0.6) / 0.5), made, smoothstep(6.0, 9.0, r));
}
vec3 march(vec3 p, vec3 d, bool real) { // Optical depth and light along the ray, in thousands of light-years.
  vec3 sum = vec3(0.0), tr = vec3(1.0); float t = 0.1;
  for (int i = 0; i < 44; i++) { float dt = max(0.12, t * 0.12); vec3 q = p + d * (t + dt * 0.5);
    tr *= exp(-dust(q, real) * dt * vec3(0.55, 0.75, 1.0)); sum += tr * light(q) * dt; t += dt; }
  return sum; }
vec3 pic(sampler2D s, vec3 d) { vec3 v = textureLod(s, uv(d), 0.0).rgb; return v * v; }
void main() {
  vec2 xy = (gl_FragCoord.xy / uSize * 2.0 - 1.0) * uTan; vec3 d = GAL * normalize(uCam * vec3(xy, -1.0)), p = GAL * uPos / 1000.0;
  vec3 L;
  float away = uMode == 1 ? 1.0 : uMode == 2 ? 0.0 : smoothstep(0.3, 1.6, length(p));
  vec3 A = vec3(0.0), B = vec3(0.0);
  if (away > 0.0) A = max(march(p, d, uMode == 3) * (uMode == 3 ? 0.11 : 0.085) - 0.03, 0.0);
  if (away < 1.0) B = max(pic(uS0, d) * 0.15 + pic(uS1, d) * 0.6 + pic(uS2, d) * 1.5 - 0.085, 0.0) * 0.62;
  L = mix(B, A, away);
  L *= uGain; L = L / (1.0 + L); // never as bright as a star
  o = vec4(L + (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0, 1.0);
}`;

const D = Math.PI / 180, dir = (ra: number, de: number): Vec3 => [Math.cos(de * D) * Math.cos(ra * D), Math.cos(de * D) * Math.sin(ra * D), Math.sin(de * D)];
const C = dir(266.405, -28.936), P = dir(192.859, 27.128), E: Vec3 = [P[1] * C[2] - P[2] * C[1], P[2] * C[0] - P[0] * C[2], P[0] * C[1] - P[1] * C[0]];

export class MilkyWay {
  private prog: WebGLProgram; private vao: WebGLVertexArrayObject; private tex: WebGLTexture[] = [];
  mode = 0; gain = 1;
  constructor(private gl: WebGL2RenderingContext) {
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? ''); return s; };
    this.prog = gl.createProgram()!;
    gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, FS.replace('__GAL__', [0, 1, 2].flatMap((k) => [C[k], E[k], P[k]]).map((v) => v.toFixed(7)).join(', '))));
    gl.linkProgram(this.prog);
    this.vao = gl.createVertexArray()!;
    ['shell-0', 'shell-1', 'shell-2', 'dust'].forEach((n, i) => {
      const t = (this.tex[i] = gl.createTexture()!);
      gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      const im = new Image(); im.onload = () => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }; im.src = `data/mw/${n}.png`;
    });
  }
  draw(cam: { pos: Vec3; fov: number }, b: { right: Vec3; up: Vec3; forward: Vec3 }, w: number, h: number) {
    if (!this.mode) return;
    const gl = this.gl, u = (n: string) => gl.getUniformLocation(this.prog, n), t = Math.tan((cam.fov * Math.PI) / 360);
    gl.useProgram(this.prog); gl.bindVertexArray(this.vao);
    gl.uniformMatrix3fv(u('uCam'), false, [...b.right, ...b.up, ...b.forward.map((v) => -v)]);
    gl.uniform2f(u('uTan'), (t * w) / h, t); gl.uniform2f(u('uSize'), w, h); gl.uniform3f(u('uPos'), ...cam.pos); gl.uniform1i(u('uMode'), this.mode); gl.uniform1f(u('uGain'), this.gain);
    ['uS0', 'uS1', 'uS2', 'uDust'].forEach((n, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]); gl.uniform1i(u(n), i); });
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
  }
}
