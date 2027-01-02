import { HALF_D } from './space';

const FOV_TAN = Math.tan((30 * Math.PI) / 360);

export interface Framing {
  /** Camera distance from its target. */
  dist: number;
  /** Tall phone: the arena is framed by its width and lifted above the thumb controls. */
  portrait: boolean;
  /** How much of the hero's sideways and depth position the camera takes over (1 follows fully). */
  follow: number;
  followZ: number;
  biasZ: number;
  /** How far past the side walls the view may reach, so the hero is never pinned to the screen edge or under the controls. */
  padX: number;
  minZ: number;
  maxZ: number;
}

/**
 * How the fight is framed. The camera stays close to the hero so characters are big enough to read,
 * and pulls back to the whole arena when the doors open or a boss needs the room.
 * `fit` is the distance at which the whole arena fits the view.
 */
export function frameArena(aspect: number, width: number, height: number, fit: number, doorsOpen: boolean, boss: boolean): Framing {
  if (aspect < 0.85) {
    const half = doorsOpen ? 7.7 : boss ? 6.6 : 5.6;
    return { dist: half / (FOV_TAN * aspect), portrait: true, follow: 1, followZ: doorsOpen ? 0.5 : 0.9, biasZ: doorsOpen ? -3 : -2.3, padX: doorsOpen ? 0.6 : 1.6, minZ: doorsOpen ? -4.5 : -7, maxZ: doorsOpen ? -1 : 3.6 };
  }
  const small = width < 620 || height < 430;
  if (doorsOpen && !small) return { dist: fit, portrait: false, follow: 0.07, followZ: 0.07, biasZ: 0, padX: 0.6, minZ: -1, maxZ: 1 };
  const zoom = small ? (doorsOpen ? 0.74 : boss ? 0.68 : 0.6) : boss ? 0.84 : 0.72;
  const lim = HALF_D * (1 - zoom) + (small ? 2.6 : 1.7);
  // Small landscape with the doors open: lean towards the back wall, where the doors are
  if (doorsOpen) return { dist: fit * zoom, portrait: false, follow: 1, followZ: 0.35, biasZ: -2.6, padX: 2.4, minZ: -lim - 1, maxZ: 0 };
  return { dist: fit * zoom, portrait: false, follow: 1, followZ: 0.9, biasZ: small ? -0.5 : 0, padX: small ? 4.2 : 2.4, minZ: -lim, maxZ: lim };
}

export interface EdgeMarker {
  x: number;
  y: number;
  /** Direction from the marker towards the thing it stands for. */
  angle: number;
}

/**
 * Where to draw the arrow for something at screen point (px, py) that lies outside the picture.
 * Null while it is inside. The arrow sits on the inset rectangle, on the line from the screen centre.
 */
export function edgeMarker(px: number, py: number, w: number, h: number, left: number, top: number, right: number, bottom: number): EdgeMarker | null {
  if (px >= 0 && px <= w && py >= 0 && py <= h) return null;
  const cx = w / 2;
  const cy = h / 2;
  const dx = px - cx;
  const dy = py - cy;
  const kx = dx > 0 ? (w - right - cx) / dx : dx < 0 ? (left - cx) / dx : Infinity;
  const ky = dy > 0 ? (h - bottom - cy) / dy : dy < 0 ? (top - cy) / dy : Infinity;
  const k = Math.min(kx, ky);
  return { x: cx + dx * k, y: cy + dy * k, angle: Math.atan2(dy, dx) };
}
