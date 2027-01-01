import { describe, expect, it } from 'vitest';
import { Balance, Gait, swing, SwingPhase, wrapAngle } from '../src/render3d/motion';

const DT = 1 / 60;
const gait = () => new Gait({ start: 32, stop: 16, full: 165 });
const run = (g: Gait, angle: number, frames: number, speed = 220) => {
  for (let i = 0; i < frames; i++) g.update(Math.cos(angle) * speed, Math.sin(angle) * speed, 0, DT);
};

describe('legs', () => {
  it('never flip while running a full circle around the aim', () => {
    for (const way of [1, -1]) {
      const g = gait();
      run(g, 0, 30);
      let last = g.steer, most = 0;
      for (let i = 0; i <= 480; i++) {
        run(g, (way * i * Math.PI) / 120, 1);
        most = Math.max(most, Math.abs(g.steer - last));
        last = g.steer;
      }
      // Turning from one extreme to the other is at most 2.3 rad and has to take several frames
      expect(most).toBeLessThan(0.45);
    }
  });

  it('keeps its direction inside the hysteresis band', () => {
    const g = gait();
    run(g, 0, 30);
    run(g, 1.9, 30);
    expect(g.back).toBe(false);
    run(g, 2.05, 30);
    expect(g.back).toBe(true);
    expect(g.pace).toBeLessThan(0);
    for (let i = 0; i < 60; i++) {
      run(g, i % 2 ? 1.6 : 1.95, 1);
      expect(g.back).toBe(true);
    }
    run(g, 1.45, 30);
    expect(g.back).toBe(false);
    expect(g.pace).toBeGreaterThan(0);
  });

  it('starts and stops gradually, with separate thresholds', () => {
    const g = gait();
    run(g, 0, 1, 25);
    expect(g.moving).toBe(false);
    run(g, 0, 1);
    expect(g.blend).toBeGreaterThan(0);
    expect(g.blend).toBeLessThan(0.35);
    run(g, 0, 40);
    expect(g.blend).toBeGreaterThan(0.95);
    run(g, 0, 1, 25);
    expect(g.moving).toBe(true);
    const before = g.blend;
    run(g, 0, 1, 0);
    expect(before - g.blend).toBeLessThan(0.35);
    run(g, 0, 60, 0);
    expect(g.blend).toBe(0);
  });
});

describe('weight of the body', () => {
  it('leans into a start, back on a stop and into a turn, without a jump', () => {
    const b = new Balance();
    let lean = 0, bank = 0, step = 0;
    const go = (vx: number, vy: number, frames: number, extra = 0) => {
      let low = 9, high = -9, side = 0;
      for (let i = 0; i < frames; i++) {
        b.update(vx, vy, 0, DT, extra);
        step = Math.max(step, Math.abs(b.lean - lean), Math.abs(b.bank - bank));
        [lean, bank] = [b.lean, b.bank];
        [low, high] = [Math.min(low, lean), Math.max(high, lean)];
        if (Math.abs(bank) > Math.abs(side)) side = bank;
      }
      return { low, high, side };
    };
    expect(go(220, 0, 60).low).toBeLessThan(-0.04);
    expect(Math.abs(lean)).toBeLessThan(0.01);
    expect(go(0, 0, 60).high).toBeGreaterThan(0.04);
    expect(go(0, 220, 20).side).toBeGreaterThan(0.04);
    expect(go(0, -220, 20).side).toBeLessThan(-0.04);
    go(700, 0, 10, -0.16);
    go(0, 0, 30);
    expect(step).toBeLessThan(0.1);
  });
});

describe('swing', () => {
  it('coils, cuts and follows through as one unbroken curve', () => {
    const at = (p: SwingPhase, t: number) => swing(p, t);
    expect(at('windup', 0)).toEqual({ reach: -1, twist: -0 });
    for (const [a, b] of [['windup', 'active'], ['active', 'recover']] as const) {
      expect(at(a, 1).reach).toBeCloseTo(at(b, 0).reach);
      expect(at(a, 1).twist).toBeCloseTo(at(b, 0).twist);
    }
    expect(at('recover', 1).reach).toBeCloseTo(2);
    expect(at('recover', 1).twist).toBeCloseTo(0);
    let last = -1;
    for (const p of ['windup', 'active', 'recover'] as const) for (let i = 0; i <= 20; i++) {
      const { reach } = at(p, i / 20);
      expect(reach).toBeGreaterThanOrEqual(last - 1e-9);
      last = reach;
    }
    // The cut gathers speed instead of starting at full tilt
    expect(at('active', 0.2).reach).toBeLessThan(0.2);
  });

  it('wraps angles to the short way round', () => {
    expect(wrapAngle(Math.PI * 2 + 0.1)).toBeCloseTo(0.1);
    expect(wrapAngle(-Math.PI * 1.5)).toBeCloseTo(Math.PI / 2);
  });
});
