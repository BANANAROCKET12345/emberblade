import * as THREE from 'three';
import { ArenaLayoutDef } from '../types';
import { hashString, mulberry } from './space';

/** Tileable value noise on an integer lattice of the given period. */
function makeNoise(seed: number, period: number): (x: number, y: number) => number {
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

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export interface StoneMaps {
  map: THREE.DataTexture;
  normalMap: THREE.DataTexture;
  /** R = ambient occlusion, G = roughness, B = metalness */
  ormMap: THREE.DataTexture;
}

/** World units covered by one repeat of the stone texture. */
export const STONE_TILE = 8;

/**
 * Bakes worn flagstones into albedo, normal and roughness maps. All three come from one height
 * field, so chips, cracks and grout line up under moving lights.
 */
export function bakeStoneMaps(size: number, anisotropy: number): StoneMaps {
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

  const finish = (data: Uint8Array, srgb: boolean): THREE.DataTexture => {
    const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = anisotropy;
    if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    return tex;
  };
  return { map: finish(albedo, true), normalMap: finish(normal, false), ormMap: finish(orm, false) };
}

/** Tileable RGBA noise used by water, fog, flames and dissolves. */
export function bakeNoiseTexture(): THREE.DataTexture {
  const size = 256;
  const a = [makeNoise(11, 8), makeNoise(12, 16), makeNoise(13, 32), makeNoise(14, 64)];
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const o = (j * size + i) * 4;
      const at = (n: number, f: number) => a[n]((i / size) * f, (j / size) * f);
      data[o] = (at(0, 8) * 0.5 + at(1, 16) * 0.3 + at(2, 32) * 0.2) * 255;
      data[o + 1] = (at(1, 16) * 0.5 + at(2, 32) * 0.3 + at(3, 64) * 0.2) * 255;
      data[o + 2] = at(2, 32) * 255;
      data[o + 3] = at(3, 64) * 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Light cookie: tall cathedral windows whose openings shape the moonlight shafts. */
export function bakeWindowCookie(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 512, 256);
  g.filter = 'blur(5px)';
  g.fillStyle = '#fff';
  for (const [x, w] of [[52, 46], [176, 60], [312, 52], [430, 44]]) {
    g.beginPath();
    g.moveTo(x - w / 2, 226);
    g.lineTo(x - w / 2, 80);
    g.quadraticCurveTo(x - w / 2, 34, x, 22);
    g.quadraticCurveTo(x + w / 2, 34, x + w / 2, 80);
    g.lineTo(x + w / 2, 226);
    g.fill();
  }
  g.filter = 'blur(2px)';
  g.fillStyle = '#000';
  for (const x of [52, 176, 312, 430]) {
    g.fillRect(x - 3, 10, 6, 226);
    for (const y of [78, 128, 178]) g.fillRect(x - 40, y, 80, 5);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Per-room floor mask. R = standing water, G = carved ritual inlay, B = grime. */
export function bakeFloorMask(arena: ArenaLayoutDef): THREE.CanvasTexture {
  const W = 960;
  const H = 600;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'lighter';
  const rnd = mulberry(hashString(arena.id) + arena.act * 17);

  g.filter = 'blur(9px)';
  g.fillStyle = 'rgb(255,0,0)';
  const spots = [[190, 430], [760, 455], [300, 135], [690, 130], [480, 395], [845, 250], [110, 250]];
  for (const [bx, by] of spots) {
    const px = bx + (rnd() - 0.5) * 90;
    const py = by + (rnd() - 0.5) * 60;
    for (let i = 0; i < 6; i++) {
      g.beginPath();
      g.ellipse(px + (rnd() - 0.5) * 92, py + (rnd() - 0.5) * 48, 26 + rnd() * 40, 14 + rnd() * 24, rnd() * 3, 0, 7);
      g.fill();
    }
  }

  g.filter = 'blur(0.7px)';
  g.strokeStyle = 'rgb(0,255,0)';
  const cx = W / 2;
  const cy = (arena.topWallThickness + H - arena.wallThickness) / 2;
  const R = arena.isBossArena ? 148 : 112;
  for (const [r, w] of [[R, 4], [R - 9, 1.6], [R * 0.72, 2.4], [R * 0.34, 2]]) {
    g.lineWidth = w;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
  }
  const points = arena.act === 1 ? 6 : arena.act === 2 ? 4 : 5;
  g.lineWidth = 2;
  for (let ring = 0; ring < 2; ring++) {
    g.beginPath();
    for (let i = 0; i <= points; i++) {
      const a = -Math.PI / 2 + ((i * (points === 5 ? 2 : points === 6 ? 2 : 1) + ring * (points === 5 ? 0 : 0.5 * (points === 6 ? 2 : 1))) / points) * Math.PI * 2;
      g.lineTo(cx + Math.cos(a) * R * 0.72, cy + Math.sin(a) * R * 0.72);
    }
    g.stroke();
  }
  for (let i = 0; i < 28; i++) {
    const a = (i / 28) * Math.PI * 2;
    g.save();
    g.translate(cx + Math.cos(a) * R * 0.86, cy + Math.sin(a) * R * 0.86);
    g.rotate(a);
    g.beginPath();
    g.moveTo(-5, -4);
    g.lineTo(5, (rnd() - 0.5) * 8);
    if (rnd() > 0.4) g.lineTo(-3, 5);
    g.stroke();
    g.restore();
  }

  g.filter = 'blur(16px)';
  g.strokeStyle = 'rgb(0,0,255)';
  g.lineWidth = 34;
  g.strokeRect(30, 50, W - 60, H - 80);
  g.fillStyle = 'rgb(0,0,255)';
  for (const p of arena.pillars) g.fillRect(p.x - 10, p.y - 10, p.width + 20, p.height + 20);

  const tex = new THREE.CanvasTexture(c);
  tex.flipY = false;
  tex.anisotropy = 4;
  return tex;
}
