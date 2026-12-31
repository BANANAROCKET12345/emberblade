import { describe, expect, it } from 'vitest';
import { applyDeadzone, GamepadInput, pickNeighbor } from '../src/input/gamepad';

function pad(pressed: number[] = [], axes = [0, 0, 0, 0]) {
  return {
    connected: true,
    axes,
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: pressed.includes(i), touched: false, value: pressed.includes(i) ? 1 : 0 })),
  };
}

describe('gamepad input', () => {
  it('ignores stick drift and rescales past the deadzone', () => {
    expect(applyDeadzone(0.15, 0.1)).toEqual([0, 0]);
    expect(Math.hypot(...applyDeadzone(1, 0))).toBeCloseTo(1);
    expect(Math.hypot(...applyDeadzone(0.25, 0))).toBeLessThan(0.1);
  });

  it('reports presses once and ignores buttons already held when connecting', () => {
    const input = new GamepadInput();
    expect(input.poll(0.016, [pad([0])]).dashPressed).toBe(false);
    input.poll(0.016, [pad()]);
    expect(input.poll(0.016, [pad([0])]).dashPressed).toBe(true);
    expect(input.poll(0.016, [pad([0])]).dashPressed).toBe(false);
  });

  it('maps triggers and sticks to combat actions', () => {
    const input = new GamepadInput();
    input.poll(0.016, [pad()]);
    const f = input.poll(0.016, [pad([7, 3], [0, -1, 1, 0])]);
    expect(f).toMatchObject({ attackHeld: true, attackPressed: true, ultPressed: true, aiming: true });
    expect(f.moveY).toBeCloseTo(-1);
    expect(f.aimX).toBeCloseTo(1);
  });

  it('repeats menu navigation only after a delay', () => {
    const input = new GamepadInput();
    input.poll(0.016, [pad()]);
    expect(input.poll(0.016, [pad([13])]).nav).toBe('down');
    expect(input.poll(0.1, [pad([13])]).nav).toBeNull();
    expect(input.poll(0.3, [pad([13])]).nav).toBe('down');
  });

  it('is inert without a controller', () => {
    expect(new GamepadInput().poll(0.016, [null])).toMatchObject({ connected: false, active: false, nav: null });
  });

  it('moves focus to the nearest control in the pressed direction', () => {
    const box = (left: number, top: number) => ({ left, top, right: left + 100, bottom: top + 40 });
    const boxes = [box(0, 0), box(120, 0), box(240, 0), box(0, 60)];
    expect(pickNeighbor(boxes, 0, 'right')).toBe(1);
    expect(pickNeighbor(boxes, 0, 'down')).toBe(3);
    expect(pickNeighbor(boxes, 2, 'right')).toBe(-1);
    expect(pickNeighbor(boxes, 3, 'up')).toBe(0);
  });
});
