/** Circling a constellation: the visitor keeps their distance and looks at its middle, so its true shape shows. */
import { add, cameraBasis, clamp, len, normalize, scale, sub, yawPitchOf, type Vec3 } from './math';

/** Radians per second when left alone: once around in about a minute. */
const PACE = 0.1;
/** Seconds after a drag before it moves on by itself. */
const REST = 1.5;

/** The middle of a figure: straight ahead for those who drew it at `from`, and as far off as its middle star. */
export function figureCentre(from: Vec3, stars: Vec3[]): Vec3 {
  const way = stars.map((s) => sub(s, from)), far = way.map(len).sort((a, b) => a - b), n = far.length;
  return add(from, scale(normalize(way.map(normalize).reduce(add, [0, 0, 0] as Vec3)), (far[(n - 1) >> 1] + far[n >> 1]) / 2));
}

export class Orbit {
  /** The direction from the visitor to the centre, in the sky's own yaw and pitch. */
  yaw: number; pitch: number;
  private pace = 0;
  private rest = 0;
  /** What is left of the turn from where the visitor was looking to the centre. */
  private off: { yaw: number; pitch: number };

  /** `lower` aims the view that far below the centre, so that a card does not cover it; `still` waits for the visitor's hand. */
  constructor(readonly centre: Vec3, readonly radius: number, view: { pos: Vec3; yaw: number; pitch: number; up: Vec3 }, readonly lower = 0, readonly still = false) {
    const to = yawPitchOf(sub(centre, view.pos), view.up), turn = view.yaw - to.yaw;
    this.yaw = to.yaw; this.pitch = to.pitch;
    this.off = { yaw: Math.atan2(Math.sin(turn), Math.cos(turn)), pitch: view.pitch - (to.pitch - lower) };
  }

  /** Turns the figure under the visitor's hand, by angles in radians. */
  turn(yaw: number, pitch: number) {
    this.yaw += yaw;
    this.pitch = clamp(this.pitch + pitch, Math.min(this.pitch, -1.3), Math.max(this.pitch, 1.3));
    this.pace = 0; this.rest = REST;
  }

  /** Where the visitor is and looks after `dt` more seconds. */
  step(dt: number, up: Vec3): { pos: Vec3; yaw: number; pitch: number } {
    this.rest = Math.max(0, this.rest - dt);
    if (!this.still && !this.rest) this.pace += (PACE - this.pace) * (1 - Math.exp(-dt / 0.8));
    this.yaw += this.pace * dt;
    const left = Math.exp(-dt / 0.35);
    this.off.yaw *= left; this.off.pitch *= left;
    return {
      pos: sub(this.centre, scale(cameraBasis(this.yaw, this.pitch, up).forward, this.radius)),
      yaw: this.yaw + this.off.yaw, pitch: clamp(this.pitch - this.lower + this.off.pitch, -1.55, 1.55),
    };
  }
}
