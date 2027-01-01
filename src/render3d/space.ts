import { ARENA_HEIGHT, ARENA_WIDTH } from '../types';

/** Simulation pixels per world unit. The arena is 24 x 15 units, centred on the origin. */
export const PX = 40;
export const HALF_W = ARENA_WIDTH / 2 / PX;
export const HALF_D = ARENA_HEIGHT / 2 / PX;

/** Height at which blows and shots meet bodies; the mouse aims in this plane. */
export const AIM_HEIGHT = 0.55;

export const wx = (x: number): number => (x - ARENA_WIDTH / 2) / PX;
export const wz = (y: number): number => (y - ARENA_HEIGHT / 2) / PX;
export const wl = (len: number): number => len / PX;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Frame-rate independent smoothing factor. */
export const damp = (rate: number, dt: number): number => 1 - Math.exp(-rate * dt);

export function lerpAngle(a: number, b: number, t: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

export function mulberry(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
