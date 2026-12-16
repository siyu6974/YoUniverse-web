/**
 * The glow of the Milky Way. Near the Sun it is a picture made from measured starlight; a visitor who flies away sees it fade into
 * a model of the galaxy, which is right from anywhere but whose dust clouds are made up.
 *
 * The model is far too slow to draw on every frame, so both are drawn into a small cube of pictures around the visitor, a strip at
 * a time, and drawn again once the visitor has moved enough to notice. Each frame only looks the glow up in that cube.
 */
import type { Vec3 } from './math';
import { program } from './renderer';

const D = Math.PI / 180;
const dir = (ra: number, dec: number): Vec3 => [Math.cos(dec * D) * Math.cos(ra * D), Math.cos(dec * D) * Math.sin(ra * D), Math.sin(dec * D)];
/** Axes of the galaxy in the app's equatorial frame: towards its centre, the way the Sun travels, and its north pole. */
export const GALACTIC: [Vec3, Vec3, Vec3] = (() => {
  const c = dir(266.405, -28.936), p = dir(192.859, 27.128);
  return [c, [p[1] * c[2] - p[2] * c[1], p[2] * c[0] - p[0] * c[2], p[0] * c[1] - p[1] * c[0]], p];
})();

/** Light-years from the Sun between which the picture gives way to the model. */
const FADE = [300, 1600];
/** Pixels along an edge of the cube, and rows drawn per frame. */
const SIZE = 512, ROWS = 64;
/** Milliseconds one cube takes to fade into the next. */
const BLEND = 400;

/** How far a visitor at `pos` may move, in light-years, before the glow is drawn again. Nothing changes while only the picture shows. */
export function stale(drawn: Vec3, pos: Vec3): boolean {
  const moved = Math.hypot(pos[0] - drawn[0], pos[1] - drawn[1], pos[2] - drawn[2]);
  const out = Math.max(Math.hypot(...drawn), Math.hypot(...pos));
  return out > FADE[0] && moved > Math.max(10, out / 100);
}

const VS = `#version 300 es
out vec2 vXy;
void main() {
  vXy = vec2((gl_VertexID & 1) != 0 ? 1.0 : -1.0, (gl_VertexID & 2) != 0 ? 1.0 : -1.0);
  gl_Position = vec4(vXy, 0.0, 1.0);
}`;

const HASH = `float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }`;

// Distances are in thousands of light-years and directions in the galaxy's axes. Glow is stored as its square root, for finer dark tones.
const BAKE_FS = `#version 300 es
precision highp float;
in vec2 vXy;
uniform mat3 uFace, uGal;
uniform vec3 uPos;
uniform sampler2D uPicture;
out vec4 o;
const vec3 CENTRE = vec3(26.7, 0.0, -0.07), BOX = vec3(50.0, 50.0, 7.0);
${HASH}
float noise(vec3 p) {
  vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
             mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { return 0.55 * noise(p) + 0.29 * noise(p * 2.3 + 7.0) + 0.16 * noise(p * 5.1 + 3.0); }
// Starlight: a thin and a thick disc with two arms, and the bulge.
vec3 light(vec3 q) {
  vec3 c = q - CENTRE;
  float R = length(c.xy), z = abs(c.z), r = length(c * vec3(1.0, 1.0, 1.6));
  float arm = 1.0 + 0.5 * cos(2.0 * (atan(c.y, c.x) + 3.6 * log(max(R, 1.0))) + 1.0) * smoothstep(8.0, 14.0, R);
  return vec3(0.95, 0.93, 0.92) * arm * exp(-R / 8.5) * (exp(-z / 0.45) + 0.12 * exp(-z / 2.0)) * 5.0 + vec3(1.0, 0.82, 0.6) * 3.0 * exp(-r / 2.2);
}
float dust(vec3 q) {
  float R = length(q.xy - CENTRE.xy);
  return exp(-abs(q.z) / 0.38) * exp(-max(0.0, R - 8.0) / 14.0) * smoothstep(0.38, 0.72, fbm(q * vec3(0.9, 0.9, 2.6))) * 1.5;
}
vec3 model(vec3 p, vec3 d) {
  vec3 sum = vec3(0.0), through = vec3(1.0);
  // Only the stretch inside a box around the galaxy counts. Steps grow with distance from the visitor, and are even from far outside.
  vec3 a = (CENTRE - BOX - p) / d, b = (CENTRE + BOX - p) / d, lo = min(a, b), hi = max(a, b);
  float from = max(0.1, max(lo.x, max(lo.y, lo.z))), span = min(hi.x, min(hi.y, hi.z)) - from;
  if (span <= 0.0) return sum;
  float k = log(1.0 + span / (from + 0.9)), t = from;
  for (int i = 1; i <= 44; i++) {
    float dt = from + span * (exp(k * float(i) / 44.0) - 1.0) / (exp(k) - 1.0) - t;
    vec3 q = p + d * (t + dt * 0.5);
    through *= exp(-dust(q) * dt * vec3(0.6, 0.75, 0.92));
    sum += through * light(q) * dt;
    t += dt;
  }
  sum = max(sum * 0.17 - 0.05, 0.0);
  // Held back where it is brightest, as a whole, so that no colour is cut off before the others.
  return sum / (1.0 + 0.85 * max(sum.r, max(sum.g, sum.b)));
}
// The picture has the galaxy's centre in the middle and its north pole at the top.
vec3 picture(vec3 d) {
  vec3 v = textureLod(uPicture, vec2(0.5 - atan(d.y, d.x) / 6.2831853, acos(clamp(d.z, -1.0, 1.0)) / 3.14159265), 0.0).rgb;
  return v * v;
}
void main() {
  vec3 d = uGal * normalize(uFace * vec3(vXy, 1.0)), p = uGal * uPos / 1000.0;
  float away = smoothstep(${(FADE[0] / 1000).toFixed(2)}, ${(FADE[1] / 1000).toFixed(2)}, length(p));
  vec3 glow = vec3(0.0);
  if (away < 1.0) glow += picture(d) * (1.0 - away);
  if (away > 0.0) glow += model(p, d) * away;
  o = vec4(sqrt(glow) + (hash(vec3(gl_FragCoord.xy, 1.0 + vXy.x)) - 0.5) / 255.0, 1.0);
}`;

const DRAW_FS = `#version 300 es
precision highp float;
in vec2 vXy;
uniform mat3 uCam;
uniform vec2 uTan;
uniform samplerCube uOld, uNew;
uniform float uBlend, uGain;
out vec4 o;
${HASH}
void main() {
  vec3 d = uCam * vec3(vXy * uTan, -1.0), a = texture(uOld, d).rgb, b = texture(uNew, d).rgb;
  vec3 glow = mix(a * a, b * b, uBlend) * uGain;
  glow /= 1.0 + glow;
  // A grain too fine to see, against steps in the dark tones.
  o = vec4(glow + (hash(vec3(gl_FragCoord.xy, 1.0)) - 0.5) / 255.0, 1.0);
}`;

/** Which way a cube face looks: its right, its down and its outward direction, by WebGL's rules. */
const FACES: [Vec3, Vec3, Vec3][] = [
  [[0, 0, -1], [0, -1, 0], [1, 0, 0]], [[0, 0, 1], [0, -1, 0], [-1, 0, 0]],
  [[1, 0, 0], [0, 0, 1], [0, 1, 0]], [[1, 0, 0], [0, 0, -1], [0, -1, 0]],
  [[1, 0, 0], [0, -1, 0], [0, 0, 1]], [[-1, 0, 0], [0, -1, 0], [0, 0, -1]],
];

interface Cube { tex: WebGLTexture; faces: WebGLFramebuffer[]; pos: Vec3 }
interface Program { prog: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }

export class MilkyWay {
  private bakeProg: Program;
  private drawProg: Program;
  private vao: WebGLVertexArrayObject;
  private picture: WebGLTexture;
  private ready = false;
  /** The glow on screen, and the one being drawn or faded in. */
  private old: Cube;
  private next: Cube;
  /** Strips of `next` drawn so far, or null when it is not being drawn. */
  private strip: number | null = null;
  private fadeFrom: number | null = null;
  /** How bright the glow is. At 1 it is about as strong as in a photograph. */
  gain = 0.6;

  constructor(private gl: WebGL2RenderingContext, src: string) {
    this.bakeProg = this.program(BAKE_FS);
    this.drawProg = this.program(DRAW_FS);
    this.vao = gl.createVertexArray()!;
    this.old = this.cube(); this.next = this.cube();
    this.picture = gl.createTexture()!;
    const img = new Image();
    // Without the picture there is no glow; everything else still works.
    img.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, this.picture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      this.strip = 0;
      this.ready = true;
    };
    img.onerror = () => console.error(`The glow of the Milky Way is missing: ${src}`);
    img.src = src;
  }

  private program(fs: string): Program {
    const gl = this.gl, prog = program(gl, VS, fs);
    const known = new Map<string, WebGLUniformLocation | null>();
    return { prog, at: (n) => { if (!known.has(n)) known.set(n, gl.getUniformLocation(prog, n)); return known.get(n)!; } };
  }

  private cube(): Cube {
    const gl = this.gl, tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_CUBE_MAP, tex);
    gl.texStorage2D(gl.TEXTURE_CUBE_MAP, 1, gl.RGBA8, SIZE, SIZE);
    gl.texParameteri(gl.TEXTURE_CUBE_MAP, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    const faces = FACES.map((_, i) => {
      const f = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, f);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + i, tex, 0);
      return f;
    });
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, faces, pos: [0, 0, 0] };
  }

  /** Whether the glow on screen is the final one for where the visitor is. */
  get settled() { return this.ready && this.strip === null && this.fadeFrom === null; }

  /** Draws the next strip of the cube if one is due. Call before the frame is cleared: it changes the target and the blending. */
  update(pos: Vec3, now: number) {
    if (!this.ready) return;
    if (this.fadeFrom !== null && now - this.fadeFrom >= BLEND) {
      [this.old, this.next] = [this.next, this.old];
      this.fadeFrom = null;
    }
    if (this.settled && stale(this.old.pos, pos)) this.strip = 0;
    if (this.strip === null) return;
    if (this.strip === 0) this.next.pos = [...pos];
    const gl = this.gl, { prog, at } = this.bakeProg, per = SIZE / ROWS, face = Math.floor(this.strip / per), [r, d, f] = FACES[face], g = GALACTIC;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.next.faces[face]);
    gl.viewport(0, 0, SIZE, SIZE);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(0, (this.strip % per) * ROWS, SIZE, ROWS);
    gl.disable(gl.BLEND);
    gl.useProgram(prog);
    gl.uniformMatrix3fv(at('uFace'), false, [...r, ...d, ...f]);
    gl.uniformMatrix3fv(at('uGal'), false, [0, 1, 2].flatMap((k) => g.map((a) => a[k])));
    gl.uniform3f(at('uPos'), ...this.next.pos);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.picture);
    gl.uniform1i(at('uPicture'), 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.disable(gl.SCISSOR_TEST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (++this.strip === per * 6) { this.strip = null; this.fadeFrom = now; }
  }

  /** Adds the glow to the frame. Goes first, behind lines and stars. */
  draw(view: { right: Vec3; up: Vec3; forward: Vec3 }, fov: number, aspect: number, now: number) {
    if (!this.ready) return;
    const gl = this.gl, { prog, at } = this.drawProg, t = Math.tan(fov * D / 2);
    gl.useProgram(prog);
    gl.uniformMatrix3fv(at('uCam'), false, [...view.right, ...view.up, ...view.forward.map((v) => -v)]);
    gl.uniform2f(at('uTan'), t * aspect, t);
    gl.uniform1f(at('uBlend'), this.fadeFrom === null ? 0 : Math.min(1, (now - this.fadeFrom) / BLEND));
    gl.uniform1f(at('uGain'), this.gain);
    [this.old, this.next].forEach((c, i) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_CUBE_MAP, c.tex);
      gl.uniform1i(at(i ? 'uNew' : 'uOld'), i);
    });
    gl.activeTexture(gl.TEXTURE0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
