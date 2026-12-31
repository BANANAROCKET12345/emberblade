/** Standard-mapping gamepad support: twin-stick combat plus menu navigation. */

export interface PadFrame {
  connected: boolean;
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  aiming: boolean;
  attackHeld: boolean;
  attackPressed: boolean;
  dashPressed: boolean;
  burrowHeld: boolean;
  burrowPressed: boolean;
  ultPressed: boolean;
  startPressed: boolean;
  confirmPressed: boolean;
  backPressed: boolean;
  /** Menu direction, already repeat-limited. */
  nav: NavDir | null;
  doorLeft: boolean;
  doorRight: boolean;
  /** Any input this frame, used to switch on-screen prompts. */
  active: boolean;
}

export type NavDir = 'up' | 'down' | 'left' | 'right';

type PadLike = Pick<Gamepad, 'axes' | 'buttons' | 'connected'>;

const DEADZONE = 0.22;
const REPEAT_FIRST = 0.36;
const REPEAT_NEXT = 0.13;

/** Radial deadzone, rescaled so movement starts from zero at its edge. */
export function applyDeadzone(x: number, y: number, dead = DEADZONE): [number, number] {
  const mag = Math.hypot(x, y);
  if (mag <= dead) return [0, 0];
  const k = Math.min(1, (mag - dead) / (1 - dead)) / mag;
  return [x * k, y * k];
}

export class GamepadInput {
  private prev: boolean[] = [];
  private navDir: NavDir | null = null;
  private navTimer = 0;

  poll(dt: number, pads: ReadonlyArray<PadLike | null> = readPads()): PadFrame {
    const pad = pads.find((p) => p?.connected && p.buttons.length >= 10) ?? null;
    if (!pad) {
      this.prev = [];
      this.navDir = null;
      return emptyFrame();
    }
    const down = pad.buttons.map((b) => b.pressed || b.value > 0.45);
    // The first frame after connecting only records state, so held buttons do not fire
    const fresh = this.prev.length === 0;
    const hit = (...ids: number[]) => !fresh && ids.some((i) => down[i] && !this.prev[i]);
    const held = (...ids: number[]) => ids.some((i) => down[i]);
    const [moveX, moveY] = applyDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0);
    const [aimX, aimY] = applyDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, 0.3);
    const frame: PadFrame = {
      connected: true,
      moveX,
      moveY,
      aimX,
      aimY,
      aiming: aimX !== 0 || aimY !== 0,
      attackHeld: held(2, 7),
      attackPressed: hit(2, 7),
      dashPressed: hit(0, 4, 5),
      burrowHeld: held(1, 6),
      burrowPressed: hit(1, 6),
      ultPressed: hit(3),
      startPressed: hit(9),
      confirmPressed: hit(0),
      backPressed: hit(1),
      nav: this.navigate(dt, moveX, moveY, down),
      doorLeft: hit(14),
      doorRight: hit(15),
      active: false,
    };
    frame.active = down.some(Boolean) || moveX !== 0 || moveY !== 0 || frame.aiming;
    this.prev = down;
    return frame;
  }

  private navigate(dt: number, x: number, y: number, down: boolean[]): NavDir | null {
    let dir: NavDir | null = null;
    if (down[12]) dir = 'up';
    else if (down[13]) dir = 'down';
    else if (down[14]) dir = 'left';
    else if (down[15]) dir = 'right';
    else if (Math.max(Math.abs(x), Math.abs(y)) > 0.45) dir = Math.abs(x) > Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up';
    if (dir !== this.navDir) {
      this.navDir = dir;
      this.navTimer = REPEAT_FIRST;
      return dir;
    }
    if (!dir) return null;
    this.navTimer -= dt;
    if (this.navTimer > 0) return null;
    this.navTimer = REPEAT_NEXT;
    return dir;
  }
}

function emptyFrame(): PadFrame {
  return {
    connected: false, moveX: 0, moveY: 0, aimX: 0, aimY: 0, aiming: false, attackHeld: false, attackPressed: false, dashPressed: false,
    burrowHeld: false, burrowPressed: false, ultPressed: false, startPressed: false, confirmPressed: false, backPressed: false, nav: null,
    doorLeft: false, doorRight: false, active: false,
  };
}

function readPads(): ReadonlyArray<Gamepad | null> {
  return typeof navigator !== 'undefined' && typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
}

export function rumble(strong: number, weak: number, ms: number): void {
  for (const pad of readPads()) {
    if (!pad?.connected) continue;
    pad.vibrationActuator?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: strong, weakMagnitude: weak }).catch(() => undefined);
  }
}

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Index of the nearest box in a direction, favouring boxes in the same row or column; -1 if none. */
export function pickNeighbor(boxes: Box[], current: number, dir: NavDir): number {
  const c = boxes[current];
  if (!c) return boxes.length > 0 ? 0 : -1;
  const cx = (c.left + c.right) / 2;
  const cy = (c.top + c.bottom) / 2;
  const horizontal = dir === 'left' || dir === 'right';
  const sign = dir === 'right' || dir === 'down' ? 1 : -1;
  let best = -1;
  let bestScore = Infinity;
  boxes.forEach((b, i) => {
    if (i === current) return;
    const dx = (b.left + b.right) / 2 - cx;
    const dy = (b.top + b.bottom) / 2 - cy;
    const along = (horizontal ? dx : dy) * sign;
    if (along <= 2) return;
    const gap = horizontal ? Math.max(0, b.top - c.bottom, c.top - b.bottom) : Math.max(0, b.left - c.right, c.left - b.right);
    const overlaps = horizontal ? b.top < c.bottom && b.bottom > c.top : b.left < c.right && b.right > c.left;
    const score = along + gap * 3 + Math.abs(horizontal ? dy : dx) * 0.35 + (overlaps ? 0 : 60);
    if (score < bestScore) {
      bestScore = score;
      best = i;
    }
  });
  return best;
}
