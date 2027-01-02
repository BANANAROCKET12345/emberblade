import { describe, expect, it } from 'vitest';
import { edgeMarker, frameArena } from '../src/render3d/framing';

const FIT = 40;

describe('camera framing', () => {
  it('stays close to the hero on a desktop and shows the whole arena once the doors open', () => {
    const fight = frameArena(1.6, 1280, 800, FIT, false, false);
    expect(fight.dist).toBeLessThan(FIT * 0.8);
    expect(fight.follow).toBe(1);
    const doors = frameArena(1.6, 1280, 800, FIT, true, false);
    expect(doors.dist).toBe(FIT);
    expect(doors.follow).toBeLessThan(0.2);
  });

  it('gives a boss more room than an ordinary fight, on every screen shape', () => {
    for (const [aspect, w, h] of [[1.6, 1280, 800], [2.16, 844, 390], [0.46, 390, 844]]) {
      const fight = frameArena(aspect, w, h, FIT, false, false);
      const boss = frameArena(aspect, w, h, FIT, false, true);
      expect(boss.dist, `${w}x${h}`).toBeGreaterThan(fight.dist);
      expect(boss.dist, `${w}x${h}`).toBeLessThanOrEqual(frameArena(aspect, w, h, FIT, true, false).dist);
    }
  });

  it('comes closer on a small landscape phone than on a desktop', () => {
    expect(frameArena(2.16, 844, 390, FIT, false, false).dist).toBeLessThan(frameArena(1.6, 1280, 800, FIT, false, false).dist);
  });

  it('frames a tall phone by width and lets the view pass the walls so the hero clears the controls', () => {
    const f = frameArena(0.46, 390, 844, FIT, false, false);
    expect(f.portrait).toBe(true);
    expect(f.padX).toBeGreaterThan(1);
    expect(f.maxZ).toBeGreaterThan(0);
    expect(frameArena(0.46, 390, 844, FIT, true, false).dist).toBeGreaterThan(f.dist);
  });

  it('leans towards the doors on a small landscape phone', () => {
    const f = frameArena(2.16, 844, 390, FIT, true, false);
    expect(f.biasZ).toBeLessThan(-1);
    expect(f.maxZ).toBeLessThanOrEqual(0);
  });
});

describe('off-screen arrows', () => {
  it('draws nothing for what is in the picture', () => {
    expect(edgeMarker(10, 10, 800, 600, 20, 60, 20, 20)).toBeNull();
    expect(edgeMarker(800, 600, 800, 600, 20, 60, 20, 20)).toBeNull();
  });

  it('puts the arrow on the inset edge, pointing at the target', () => {
    const right = edgeMarker(1200, 300, 800, 600, 20, 60, 20, 20)!;
    expect(right.x).toBeCloseTo(780);
    expect(right.y).toBeCloseTo(300);
    expect(right.angle).toBeCloseTo(0);
    const up = edgeMarker(400, -500, 800, 600, 20, 60, 20, 20)!;
    expect(up.x).toBeCloseTo(400);
    expect(up.y).toBeCloseTo(60);
    expect(up.angle).toBeCloseTo(-Math.PI / 2);
    const corner = edgeMarker(-900, 2000, 800, 600, 20, 60, 20, 200)!;
    expect(corner.x).toBeGreaterThanOrEqual(20 - 1e-6);
    expect(corner.y).toBeLessThanOrEqual(400 + 1e-6);
  });
});
