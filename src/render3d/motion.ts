import { clamp, damp, lerp } from './space';

/**
 * Motion that the simulation does not have: it starts, stops and turns within one tick, so weight,
 * inertia and follow-through are added here. Free of Three.js, which keeps it easy to test.
 */

export const smooth = (t: number): number => t * t * (3 - 2 * t);
const easeOut = (t: number, power = 2): number => 1 - (1 - t) ** power;
export const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Legs turned further than this cross over each other. */
const MAX_STEER = 1.15;
const BACK_ON = 1.98;
const BACK_OFF = 1.52;

/** How the legs move: standing or running, which way, forwards or backwards. */
export class Gait {
  /** 0 standing, 1 running. */
  blend = 0;
  /** Playback speed of the run; negative while backing away. */
  pace = 1;
  moving = false;
  back = false;
  private angle = 0;

  constructor(private readonly o: { start: number; stop: number; full: number }) {}

  /** Angle of the legs away from the chest. Grows with the run, so the first step never snaps. */
  get steer(): number {
    return this.angle * this.blend;
  }

  /** `yaw` is where the chest points, in the simulation's angles. */
  update(vx: number, vy: number, yaw: number, dt: number): void {
    const speed = Math.hypot(vx, vy);
    this.moving = speed > (this.moving ? this.o.stop : this.o.start);
    let goal = 0;
    if (this.moving) {
      const rel = wrapAngle(Math.atan2(vy, vx) - yaw);
      const fresh = this.blend < 0.05;
      this.back = Math.abs(rel) > (fresh ? (BACK_ON + BACK_OFF) / 2 : this.back ? BACK_OFF : BACK_ON);
      goal = clamp((this.back ? rel - Math.sign(rel) * Math.PI : rel) * 0.85, -MAX_STEER, MAX_STEER);
      const pace = clamp(speed / this.o.full, 0.6, 1.9) * (this.back ? -0.9 : 1);
      // Nothing of the run is visible yet, so it may begin right away in the proper direction
      if (fresh) [this.angle, this.pace] = [goal, pace];
      this.pace = lerp(this.pace, pace, damp(13, dt));
    }
    this.angle = lerp(this.angle, goal, damp(12, dt));
    this.blend = lerp(this.blend, this.moving ? clamp(speed / this.o.full, 0.5, 1) : 0, damp(14, dt));
    if (!this.moving && this.blend < 0.004) this.blend = 0;
  }
}

/**
 * Weight of the body. A trailing copy of the velocity stands in for momentum: the gap between the two
 * tips the body into a start, back on a stop and towards the inside of a turn.
 */
export class Balance {
  /** Around the side axis; negative leans forward. */
  lean = 0;
  /** Around the front axis; positive leans to the right. */
  bank = 0;
  private vx = 0;
  private vy = 0;

  constructor(private readonly strength = 1) {}

  update(vx: number, vy: number, yaw: number, dt: number, extraLean = 0, rate = 14): void {
    const k = damp(8, dt);
    this.vx = lerp(this.vx, vx, k);
    this.vy = lerp(this.vy, vy, k);
    const dx = vx - this.vx, dy = vy - this.vy;
    const ahead = dx * Math.cos(yaw) + dy * Math.sin(yaw);
    const right = dy * Math.cos(yaw) - dx * Math.sin(yaw);
    this.lean = lerp(this.lean, clamp((-ahead / 1100) * this.strength, -0.2, 0.15) + extraLean, damp(rate, dt));
    this.bank = lerp(this.bank, clamp((right / 1000) * this.strength, -0.2, 0.2), damp(11, dt));
  }
}

export type SwingPhase = 'windup' | 'active' | 'recover';

/** Curve from 0 to 1 with a given speed at either end. */
const hermite = (t: number, from: number, to: number): number => (t ** 3 - 2 * t * t + t) * from + (3 - 2 * t) * t * t + (t ** 3 - t * t) * to;

/**
 * Timing of a swing: the windup settles into its coil, the cut gathers speed and is still moving when
 * it ends, and the follow-through coasts to a halt. `reach` runs -1 to 0, 0 to 1 and 1 to 2 over the
 * three phases; `twist` is the extra turn of the chest from -1 to 1.
 */
export function swing(phase: SwingPhase, t: number): { reach: number; twist: number } {
  if (phase === 'windup') return { reach: -1 + easeOut(t), twist: -easeOut(t) };
  if (phase === 'active') return { reach: hermite(t, 0.5, 0.7), twist: -1 + 2 * hermite(t, 0.5, 0.5) };
  return { reach: 1 + easeOut(t, 2.6), twist: 1 - smooth(t) };
}
