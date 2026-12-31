import { describe, expect, it } from 'vitest';
import { heroJobs } from '../src/render3d/hero';
import { enemyJobs } from '../src/render3d/models';
import { Sculpt } from '../src/render3d/sculpt';

const triangles = (geos: Iterable<{ index: { count: number } | null }>) =>
  [...geos].reduce((sum, g) => sum + (g.index?.count ?? 0) / 3, 0);

describe('sculpted characters', () => {
  it('turns a sphere into a closed, smooth mesh that faces outwards', () => {
    const geo = new Sculpt().egg([0, 0, 0], [0.5, 0.5, 0.5]).mesh(0.05);
    const pos = geo.attributes.position;
    const nor = geo.attributes.normal;
    const idx = geo.index!;
    for (let i = 0; i < pos.count; i++) {
      expect(Math.hypot(pos.getX(i), pos.getY(i), pos.getZ(i))).toBeCloseTo(0.5, 2);
      const out = pos.getX(i) * nor.getX(i) + pos.getY(i) * nor.getY(i) + pos.getZ(i) * nor.getZ(i);
      expect(out).toBeGreaterThan(0.48);
    }
    // Signed volume is positive only when the triangles wind outwards; a hole would change it
    let volume = 0;
    const edges = new Map<string, number>();
    for (let i = 0; i < idx.count; i += 3) {
      const [a, b, c] = [idx.getX(i), idx.getX(i + 1), idx.getX(i + 2)];
      const p = (k: number) => [pos.getX(k), pos.getY(k), pos.getZ(k)];
      const [A, B, C] = [p(a), p(b), p(c)];
      volume += (A[0] * (B[1] * C[2] - B[2] * C[1]) - A[1] * (B[0] * C[2] - B[2] * C[0]) + A[2] * (B[0] * C[1] - B[1] * C[0])) / 6;
      for (const [u, v] of [[a, b], [b, c], [c, a]]) {
        const key = u < v ? `${u}-${v}` : `${v}-${u}`;
        edges.set(key, (edges.get(key) ?? 0) + 1);
      }
    }
    expect(volume).toBeCloseTo((4 / 3) * Math.PI * 0.125, 1);
    expect([...edges.values()].every((n) => n === 2)).toBe(true);
  });

  it('builds every hero, enemy and boss part with finite data inside the triangle budget', () => {
    const hero = new Set(heroJobs().map((job) => job()));
    const foes = new Set(enemyJobs().map((job) => job()));
    for (const geo of [...hero, ...foes]) {
      for (const name of ['position', 'normal', 'color', 'aMre']) {
        const data = geo.attributes[name].array as ArrayLike<number>;
        expect(data.length).toBeGreaterThan(0);
        expect(Array.prototype.every.call(data, Number.isFinite), name).toBe(true);
      }
    }
    expect(triangles(hero)).toBeLessThan(180_000);
    expect(triangles(foes)).toBeLessThan(360_000);
  });
});
