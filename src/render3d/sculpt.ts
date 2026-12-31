import * as THREE from 'three';

/**
 * Small sculpting kit. Bodies are described as soft blobs that melt into each other (signed
 * distance fields with a smooth union) and are turned into smooth-shaded meshes at load time.
 * Hair and cloth strips are swept along curves.
 */
export type P3 = [number, number, number];
type Field = (x: number, y: number, z: number) => number;

interface Blob {
  f: Field;
  k: number;
  cut: boolean;
  min: P3;
  max: P3;
}

export class Sculpt {
  private blobs: Blob[] = [];

  /** `k` is the default blend radius between blobs. */
  constructor(private readonly k = 0.05) {}

  private push(f: Field, c: P3, r: P3, k: number | undefined, cut = false): this {
    this.blobs.push({
      f,
      k: k ?? this.k,
      cut,
      min: [c[0] - r[0], c[1] - r[1], c[2] - r[2]],
      max: [c[0] + r[0], c[1] + r[1], c[2] + r[2]],
    });
    return this;
  }

  private static ellipsoid(c: P3, r: P3, rot: P3): Field {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).transpose().elements;
    return (x, y, z) => {
      const px = x - c[0], py = y - c[1], pz = z - c[2];
      const lx = m[0] * px + m[4] * py + m[8] * pz;
      const ly = m[1] * px + m[5] * py + m[9] * pz;
      const lz = m[2] * px + m[6] * py + m[10] * pz;
      const k0 = Math.hypot(lx / r[0], ly / r[1], lz / r[2]);
      const k1 = Math.hypot(lx / (r[0] * r[0]), ly / (r[1] * r[1]), lz / (r[2] * r[2]));
      return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
    };
  }

  /** Ellipsoid, optionally rotated. */
  egg(c: P3, r: P3, rot: P3 = [0, 0, 0], k?: number): this {
    const m = Math.max(...r);
    const plain = rot.every((v) => v === 0);
    return this.push(Sculpt.ellipsoid(c, r, rot), c, plain ? r : [m, m, m], k);
  }

  /** Carves an ellipsoid out of everything added so far. */
  carve(c: P3, r: P3, rot: P3 = [0, 0, 0], k = 0.02): this {
    return this.push(Sculpt.ellipsoid(c, r, rot), c, r, k, true);
  }

  /** Tapered limb between two points. */
  limb(a: P3, b: P3, ra: number, rb = ra, k?: number): this {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len2 = dx * dx + dy * dy + dz * dz || 1e-9;
    const f: Field = (x, y, z) => {
      const px = x - a[0], py = y - a[1], pz = z - a[2];
      const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / len2));
      return Math.hypot(px - dx * t, py - dy * t, pz - dz * t) - (ra + (rb - ra) * t);
    };
    const r = Math.max(ra, rb);
    return this.push(
      f,
      [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
      [Math.abs(dx) / 2 + r, Math.abs(dy) / 2 + r, Math.abs(dz) / 2 + r],
      k,
    );
  }

  /** Limb through several points; radii are interpolated from the list. */
  path(pts: P3[], radii: number[], k?: number): this {
    for (let i = 0; i < pts.length - 1; i++) this.limb(pts[i], pts[i + 1], radii[i], radii[i + 1], k);
    return this;
  }

  /** Runs `make` for the right (+1) and left (-1) side. */
  both(make: (s: this, side: 1 | -1) => void): this {
    make(this, 1);
    make(this, -1);
    return this;
  }

  field(x: number, y: number, z: number): number {
    let d = 1e3;
    for (const b of this.blobs) {
      if (d < 900 && !b.cut) {
        // Skip blobs whose bounding box is too far away to matter
        const ax = Math.max(b.min[0] - x, 0, x - b.max[0]);
        const ay = Math.max(b.min[1] - y, 0, y - b.max[1]);
        const az = Math.max(b.min[2] - z, 0, z - b.max[2]);
        const far = Math.max(d, 0) + b.k;
        if (ax * ax + ay * ay + az * az > far * far) continue;
      }
      const v = b.f(x, y, z);
      if (b.cut) {
        const h = Math.max(b.k - Math.abs(d + v), 0) / b.k;
        d = Math.max(d, -v) + h * h * b.k * 0.25;
      } else if (d > 900) d = v;
      else if (b.k <= 0) d = Math.min(d, v);
      else {
        const h = Math.max(b.k - Math.abs(d - v), 0) / b.k;
        d = Math.min(d, v) - h * h * b.k * 0.25;
      }
    }
    return d;
  }

  /** Point on the front (+X) surface at a given height and side, with its normal. */
  front(y: number, z: number, from = 1): { pos: P3; normal: THREE.Vector3 } {
    let x = from;
    for (let i = 0; i < 60; i++) {
      const d = this.field(x, y, z);
      if (d < 0.0005) break;
      x -= d * 0.8;
    }
    return { pos: [x, y, z], normal: this.normal(x, y, z) };
  }

  private normal(x: number, y: number, z: number, e = 0.004): THREE.Vector3 {
    // Four samples on a tetrahedron give the gradient
    const a = this.field(x + e, y - e, z - e);
    const b = this.field(x - e, y - e, z + e);
    const c = this.field(x - e, y + e, z - e);
    const d = this.field(x + e, y + e, z + e);
    return new THREE.Vector3(a - b - c + d, c + d - a - b, b + d - a - c).normalize();
  }

  /** Polygonises the sculpture (surface nets). `cell` is the detail size in world units. */
  mesh(cell = 0.022): THREE.BufferGeometry {
    const lo: P3 = [1e9, 1e9, 1e9];
    const hi: P3 = [-1e9, -1e9, -1e9];
    for (const b of this.blobs) {
      if (b.cut) continue;
      for (let i = 0; i < 3; i++) {
        lo[i] = Math.min(lo[i], b.min[i]);
        hi[i] = Math.max(hi[i], b.max[i]);
      }
    }
    const pad = cell * 2 + this.k * 0.3;
    const nx = Math.ceil((hi[0] - lo[0] + pad * 2) / cell) + 1;
    const ny = Math.ceil((hi[1] - lo[1] + pad * 2) / cell) + 1;
    const nz = Math.ceil((hi[2] - lo[2] + pad * 2) / cell) + 1;
    const ox = lo[0] - pad, oy = lo[1] - pad, oz = lo[2] - pad;
    const val = new Float32Array(nx * ny * nz);
    const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; ) {
          const d = this.field(ox + i * cell, oy + j * cell, oz + k * cell);
          val[at(i, j, k)] = d;
          // Far from the surface the field cannot change sign for a few cells
          let skip = Math.floor((Math.abs(d) * 0.55) / cell) - 1;
          i++;
          while (skip-- > 0 && i < nx) val[at(i++, j, k)] = d;
        }

    const pos: number[] = [];
    const nor: number[] = [];
    const ao: number[] = [];
    const id = new Int32Array(nx * ny * nz).fill(-1);
    for (let k = 0; k < nz - 1; k++)
      for (let j = 0; j < ny - 1; j++)
        for (let i = 0; i < nx - 1; i++) {
          let sx = 0, sy = 0, sz = 0, n = 0;
          const v = (c: number) => val[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
          for (let c = 0; c < 8; c++)
            for (let axis = 1; axis <= 4; axis <<= 1) {
              if (c & axis) continue;
              const a = v(c), b = v(c | axis);
              if (a < 0 === b < 0) continue;
              const t = a / (a - b);
              sx += (c & 1) + (axis === 1 ? t : 0);
              sy += ((c >> 1) & 1) + (axis === 2 ? t : 0);
              sz += ((c >> 2) & 1) + (axis === 4 ? t : 0);
              n++;
            }
          if (!n) continue;
          let x = ox + (i + sx / n) * cell, y = oy + (j + sy / n) * cell, z = oz + (k + sz / n) * cell;
          const g = this.normal(x, y, z);
          // One projection step puts the vertex on the true surface
          const d = Math.max(-cell, Math.min(cell, this.field(x, y, z)));
          x -= g.x * d;
          y -= g.y * d;
          z -= g.z * d;
          id[at(i, j, k)] = pos.length / 3;
          pos.push(x, y, z);
          nor.push(g.x, g.y, g.z);
          // Creases between blobs are darkened a little, like baked occlusion
          ao.push(0.62 + 0.38 * Math.min(1, Math.max(0, this.field(x + g.x * 0.07, y + g.y * 0.07, z + g.z * 0.07) / 0.065)));
        }

    const idx: number[] = [];
    const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
      if (a < 0 || b < 0 || c < 0 || d < 0) return;
      if (flip) idx.push(a, c, b, a, d, c);
      else idx.push(a, b, c, a, c, d);
    };
    for (let k = 1; k < nz - 1; k++)
      for (let j = 1; j < ny - 1; j++)
        for (let i = 1; i < nx - 1; i++) {
          const inside = val[at(i, j, k)] < 0;
          if (inside !== val[at(i + 1, j, k)] < 0)
            quad(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j, k)], id[at(i, j - 1, k)], !inside);
          if (inside !== val[at(i, j + 1, k)] < 0)
            quad(id[at(i - 1, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], id[at(i, j, k - 1)], !inside);
          if (inside !== val[at(i, j, k + 1)] < 0)
            quad(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i, j, k)], id[at(i - 1, j, k)], !inside);
        }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    geo.setAttribute('aAo', new THREE.Float32BufferAttribute(ao, 1));
    geo.setIndex(idx);
    return geo;
  }
}

/** Shorthand: `sculpt((s) => s.egg(...).limb(...), 0.02)`. */
export function sculpt(make: (s: Sculpt) => void, cell?: number, k?: number): THREE.BufferGeometry {
  const s = new Sculpt(k);
  make(s);
  return s.mesh(cell);
}

/**
 * Flattened, pointed strand swept along a curve: hair, horns, cloth strips, claws.
 * `face` is the direction the flat side looks towards.
 */
export function lock(
  pts: P3[],
  width: number,
  thick: number,
  face: P3 = [0, 1, 0],
  opt: { root?: number; tip?: number; bulge?: number; seg?: number; radial?: number; shade?: number } = {},
): THREE.BufferGeometry {
  const { root = 0.65, tip = 0, bulge = 0.35, seg = 12, radial = 8, shade = 1 } = opt;
  const ao: number[] = [];
  const tint: number[] = [];
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const pos: number[] = [];
  const idx: number[] = [];
  const up = new THREE.Vector3(...face).normalize();
  const side = new THREE.Vector3();
  const out = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const c = curve.getPoint(t);
    const tan = curve.getTangent(t);
    side.crossVectors(tan, up).normalize();
    out.crossVectors(side, tan).normalize();
    const e = t < bulge ? Math.sin((t / bulge) * Math.PI * 0.5) : Math.cos(((t - bulge) / (1 - bulge)) * Math.PI * 0.5) ** 0.85;
    const w = t < bulge ? root + (1 - root) * e : tip + (1 - tip) * e;
    for (let j = 0; j < radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      const u = Math.cos(a) * width * Math.max(w, 0.001);
      const v = Math.sin(a) * thick * Math.max(w, 0.001);
      tint.push(Math.max(0, (t - 0.42) / 0.58) ** 1.5);
      ao.push(shade + (1 - shade) * Math.min(1, t * 1.8));
      pos.push(c.x + side.x * u + out.x * v, c.y + side.y * u + out.y * v, c.z + side.z * u + out.z * v);
      if (i < seg) {
        const n = (j + 1) % radial;
        const p = i * radial;
        idx.push(p + j, p + j + radial, p + n, p + n, p + j + radial, p + n + radial);
      }
    }
  }
  const base = pos.length / 3;
  ao.push(shade, 1);
  tint.push(0, 1);
  pos.push(...pts[0], ...pts[pts.length - 1]);
  for (let j = 0; j < radial; j++) {
    const n = (j + 1) % radial;
    idx.push(base, j, n, base + 1, seg * radial + n, seg * radial + j);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aAo', new THREE.Float32BufferAttribute(ao, 1));
  geo.setAttribute('aTint', new THREE.Float32BufferAttribute(tint, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Flared cloth around the hips or a robe. `gap` opens it at the front, `folds` ripples the hem. */
export function skirt(
  profile: Array<[number, number]>,
  opt: { gap?: number; folds?: number; depth?: number; thick?: number; seg?: number; ragged?: number } = {},
): THREE.BufferGeometry {
  const { gap = 0, folds = 7, depth = 0.05, thick = 0.018, seg = 48, ragged = 0 } = opt;
  // The last rows are tight so a trimmed hem has a crisp edge
  const steps = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.83, 0.925, 0.93, 0.965, 1];
  const rows = steps.length;
  const trim: number[] = [];
  const curve = new THREE.SplineCurve(profile.map(([r, y]) => new THREE.Vector2(r, y)));
  const pos: number[] = [];
  const idx: number[] = [];
  const ring = rows * 2;
  for (let i = 0; i <= seg; i++) {
    const a = gap / 2 + (i / seg) * (Math.PI * 2 - gap);
    for (let q = 0; q < ring; q++) {
      const inner = q >= rows;
      const t = steps[inner ? ring - 1 - q : q];
      trim.push(t > 0.928 ? 1 : 0);
      const p = curve.getPoint(t);
      const wave = Math.sin(a * folds) * depth * t * t;
      const r = Math.max(0.002, p.x * (1 + wave) - (inner ? thick : 0));
      const hem = ragged * t ** 4 * (Math.sin(a * 5 + 1) * 0.5 + Math.sin(a * 13) * 0.5);
      pos.push(Math.cos(a) * r, p.y + hem, Math.sin(a) * r);
      if (i < seg) {
        const n = (q + 1) % ring;
        const o = i * ring;
        idx.push(o + q, o + q + ring, o + n, o + n, o + q + ring, o + n + ring);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('aTrim', new THREE.Float32BufferAttribute(trim, 1));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Smooth blade outline built from a centre line and widths: [x, y, half width]. */
export function bladeOutline(spine: Array<[number, number, number]>, steps = 18): Array<[number, number]> {
  const curve = new THREE.CatmullRomCurve3(spine.map(([x, y, w]) => new THREE.Vector3(x, y, w)));
  const a: Array<[number, number]> = [];
  const b: Array<[number, number]> = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const p = curve.getPoint(t);
    const d = curve.getTangent(t);
    const l = Math.hypot(d.x, d.y) || 1;
    const w = Math.max(0.002, p.z);
    a.push([p.x + (d.y / l) * w, p.y - (d.x / l) * w]);
    b.unshift([p.x - (d.y / l) * w, p.y + (d.x / l) * w]);
  }
  return [...a, ...b];
}
