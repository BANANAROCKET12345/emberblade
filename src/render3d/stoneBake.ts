import { mulberry } from './space';

/**
 * The arithmetic half of the stone textures. Nothing here touches Three.js or the page, so the
 * same code runs in a worker while the renderer is still downloading.
 */

/** Tileable value noise on an integer lattice of the given period. */
export function makeNoise(seed: number, period: number): (x: number, y: number) => number {
  const rnd = mulberry(seed);
  const grid = new Float32Array(period * period);
  for (let i = 0; i < grid.length; i++) grid[i] = rnd();
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const fx = x - xi;
    const fy = y - yi;
    const x0 = ((xi % period) + period) % period;
    const y0 = ((yi % period) + period) % period;
    const x1 = (x0 + 1) % period;
    const y1 = (y0 + 1) % period;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = grid[y0 * period + x0] * (1 - u) + grid[y0 * period + x1] * u;
    const b = grid[y1 * period + x0] * (1 - u) + grid[y1 * period + x1] * u;
    return a * (1 - v) + b * v;
  };
}

export const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** World units covered by one repeat of the stone texture. */
export const STONE_TILE = 8;

export interface StoneData {
  size: number;
  albedo: Uint8Array;
  normal: Uint8Array;
  /** R = ambient occlusion, G = roughness, B = metalness */
  orm: Uint8Array;
}

/**
 * Bakes worn flagstones into albedo, normal and roughness maps. All three come from one height
 * field, so chips, cracks and grout line up under moving lights.
 */
export function bakeStoneData(size: number): StoneData {
  const rnd = mulberry(77);
  const n8 = makeNoise(1, 8);
  const n32 = makeNoise(2, 32);
  const n128 = makeNoise(3, 128);
  const n256 = makeNoise(4, 256);

  const rows = 8;
  const rowCuts: number[][] = [];
  for (let r = 0; r < rows; r++) {
    const cuts: number[] = [];
    let x = rnd() * 0.8;
    while (x < STONE_TILE - 0.6) {
      cuts.push(x);
      x += 0.95 + rnd() * 0.95;
    }
    rowCuts.push(cuts);
  }

  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  const wear = new Float32Array(size * size);
  const k = STONE_TILE / size;

  for (let j = 0; j < size; j++) {
    const v = j * k;
    for (let i = 0; i < size; i++) {
      const u = i * k;
      const wob = (n32(u * 4, v * 4) - 0.5) * 0.07;
      const vv = (v + wob + STONE_TILE) % STONE_TILE;
      const uu = (u + wob + STONE_TILE) % STONE_TILE;
      const row = Math.min(rows - 1, Math.floor(vv));
      const dy = Math.min(vv - row, row + 1 - vv);
      const cuts = rowCuts[row];
      let slab = cuts.length - 1;
      let left = cuts[slab] - STONE_TILE;
      let right = cuts[0];
      if (uu >= cuts[cuts.length - 1]) {
        left = cuts[cuts.length - 1];
        right = cuts[0] + STONE_TILE;
      } else {
        for (let c = 0; c < cuts.length; c++) {
          if (uu < cuts[c]) {
            right = cuts[c];
            slab = (c - 1 + cuts.length) % cuts.length;
            left = c > 0 ? cuts[c - 1] : cuts[cuts.length - 1] - STONE_TILE;
            break;
          }
        }
      }
      const edge = Math.min(dy, uu - left, right - uu);
      const id = (row * 37 + slab * 101) % 97;
      const slabTone = ((id * 61) % 97) / 97;

      const broad = n8(u, v);
      const mid = n32(u * 4, v * 4);
      const fine = n128(u * 16, v * 16);
      const grain = n256(u * 32, v * 32);
      const chip = smooth(0.62, 0.8, mid) * 0.06;
      const bevel = smooth(0.015 + chip, 0.09 + chip, edge);
      const ridge = Math.abs(n32(u * 4 + 9.3, v * 4 + 4.1) - 0.5);
      const crackMask = smooth(0.55, 0.72, n8(u + 3.7, v + 1.3));
      const crack = (1 - smooth(0, 0.02, ridge)) * crackMask;
      const pit = smooth(0.8, 0.92, fine) * 0.35;

      const idx = j * size + i;
      height[idx] =
        bevel * (0.75 + slabTone * 0.18) +
        broad * 0.08 + mid * 0.1 + fine * 0.07 + grain * 0.035 -
        crack * 0.4 - pit * 0.18;
      tone[idx] =
        (0.55 + slabTone * 0.3 + (mid - 0.5) * 0.25 + (grain - 0.5) * 0.18) *
        (0.32 + 0.68 * bevel) * (1 - crack * 0.6) * (1 - pit * 0.4);
      wear[idx] = 0.88 - bevel * 0.2 - smooth(0.5, 0.85, broad) * 0.16 + (fine - 0.5) * 0.24;
    }
  }

  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(size * size * 4);
  const orm = new Uint8Array(size * size * 4);
  const strength = size / 170;
  for (let j = 0; j < size; j++) {
    const jm = ((j - 1 + size) % size) * size;
    const jp = ((j + 1) % size) * size;
    for (let i = 0; i < size; i++) {
      const idx = j * size + i;
      const im = (i - 1 + size) % size;
      const ip = (i + 1) % size;
      const nx = (height[j * size + im] - height[j * size + ip]) * strength;
      const ny = (height[jm + i] - height[jp + i]) * strength;
      const inv = 1 / Math.hypot(nx, ny, 1);
      const o = idx * 4;
      normal[o] = (nx * inv * 0.5 + 0.5) * 255;
      normal[o + 1] = (ny * inv * 0.5 + 0.5) * 255;
      normal[o + 2] = (inv * 0.5 + 0.5) * 255;
      normal[o + 3] = 255;
      const t = Math.min(1, Math.max(0, tone[idx])) * 255;
      albedo[o] = t;
      albedo[o + 1] = t * 0.965;
      albedo[o + 2] = t * 0.93;
      albedo[o + 3] = 255;
      orm[o] = Math.min(1, 0.35 + height[idx] * 0.7) * 255;
      orm[o + 1] = Math.min(1, Math.max(0.2, wear[idx])) * 255;
      orm[o + 2] = 0;
      orm[o + 3] = 255;
    }
  }

  return { size, albedo, normal, orm };
}
