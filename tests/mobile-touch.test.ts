import { beforeEach, describe, expect, it } from 'vitest';
import { createEnemyInstance } from '../src/engine/ai';
import { applyDamageToEnemy } from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import {
  clearAllStorage,
  DEFAULT_SETTINGS,
  loadSettings,
  saveSettings,
} from '../src/engine/storage';
import { VfxManager } from '../src/render/vfx';
import { CombatEvent, GameSettings, InputState, PALETTE, TouchLayoutPreset } from '../src/types';

function touchInput(overrides: Partial<InputState> = {}): InputState {
  return {
    moveX: 0,
    moveY: 0,
    aimX: 1,
    aimY: 0,
    useAimVector: true,
    attackHeld: false,
    attackJustPressed: false,
    dashJustPressed: false,
    burrowHeld: false,
    burrowJustPressed: false,
    ultJustPressed: false,
    ...overrides,
  };
}

function stepFrames(
  ctrl: GameController,
  frames: number,
  inputFn: (i: number) => InputState = () => touchInput(),
  dt = 1 / 60,
): CombatEvent[] {
  const collected: CombatEvent[] = [];
  for (let i = 0; i < frames; i++) {
    const res = ctrl.tick(dt, inputFn(i));
    collected.push(...res.events);
  }
  return collected;
}

function clearRoom(ctrl: GameController): void {
  const ctx = ctrl.getDebugContext();
  for (let safety = 0; safety < 60; safety++) {
    const alive = ctx.enemies.filter((e) => e.alive);
    if (alive.length === 0) {
      const snap = ctrl.getSnapshot();
      if (snap.roomCleared || snap.phase !== 'playing') break;
    }
    for (const e of alive) {
      applyDamageToEnemy(ctx, e, e.hp + e.shield + 999);
    }
    const siege = ctrl.getSnapshot().objective;
    if (siege.kind === 'survive') siege.timeLeft = 0.001;
    ctrl.tick(1 / 60, touchInput());
  }
}

describe('EMBERBLADE — Mobile Twin-Stick, Touch Auto-Aim/Parry & Door Quick-Pick', () => {
  beforeEach(() => {
    clearAllStorage();
  });

  it('supports useAimVector twin-stick aiming across quadrants without mouse world coordinates', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Place enemy directly south-west of player
    const inv = Math.SQRT1_2;
    const target = createEnemyInstance(
      9101,
      'crusher',
      ctx.player.x - 56 * inv,
      ctx.player.y + 56 * inv,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      3,
      1,
    );
    target.state = 'stunned';
    target.stateDuration = 10;
    ctx.enemies = [target];
    const hpBefore = target.hp;

    // Pass unit vector (-0.707, +0.707) with useAimVector: true
    const events = stepFrames(ctrl, 24, (i) =>
      touchInput({
        aimX: -inv,
        aimY: inv,
        useAimVector: true,
        attackJustPressed: i === 0,
        attackHeld: i < 6,
      }),
    );

    const expectedAngle = Math.atan2(inv, -inv);
    expect(Math.abs(ctx.player.aimAngle - expectedAngle)).toBeLessThan(0.05);
    expect(events.some((e) => e.type === 'slash')).toBe(true);
    expect(events.some((e) => e.type === 'hit' || e.type === 'crit')).toBe(true);
    expect(target.hp).toBeLessThan(hpBefore);
  });

  it('parries an incoming enemy projectile while kiting with joystick when touch auto-aim snaps to the orb', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Shooter enemy to the left, player kiting right via virtual joystick
    const shooter = createEnemyInstance(
      9201,
      'acolyte',
      ctx.player.x - 160,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      1,
      1,
    );
    shooter.state = 'stunned';
    shooter.stateDuration = 10;
    ctx.enemies = [shooter];
    ctx.player.ultCharge = 0;

    // Incoming enemy orb 52px to the left moving right toward player
    const orbX = ctx.player.x - 52;
    const orbY = ctx.player.y;
    ctx.projectiles = [
      {
        id: 9202,
        owner: 'enemy',
        x: orbX,
        y: orbY,
        vx: 220,
        vy: 0,
        radius: 9,
        damage: 14,
        color: PALETTE.crimson,
        parried: false,
        homing: false,
        piercing: false,
        bouncesLeft: 0,
        age: 0,
        maxAge: 3,
      },
    ];

    // Touch auto-aim locks onto projectile world pos while left thumb moves right (moveX: 0.85)
    const events = stepFrames(ctrl, 12, (i) =>
      touchInput({
        moveX: 0.85,
        moveY: 0,
        aimX: orbX,
        aimY: orbY,
        useAimVector: false,
        attackJustPressed: i === 0,
        attackHeld: i < 4,
      }),
    );

    expect(events.some((e) => e.type === 'parry')).toBe(true);
    expect(ctx.telemetry.parries).toBeGreaterThanOrEqual(1);
    expect(ctx.player.ultCharge).toBeGreaterThanOrEqual(20);
    const deflected = ctx.projectiles.find((p) => p.owner === 'player' && p.parried);
    expect(deflected).toBeDefined();
    if (deflected) {
      expect(deflected.vx).toBeLessThan(-300); // reversed back left toward shooter
    }
  });

  it('allows simultaneous kiting movement and auto-aim melee hits on nearest enemy', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('daggers');
    const ctx = ctrl.getDebugContext();

    const dummy = createEnemyInstance(
      9301,
      'crusher',
      ctx.player.x + 54,
      ctx.player.y - 8,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      4,
      1,
    );
    dummy.state = 'stunned';
    dummy.stateDuration = 10;
    ctx.enemies = [dummy];
    const startX = ctx.player.x;
    const hpBefore = dummy.hp;

    // Left thumb kites upward/diagonally while touch auto-aim locks onto dummy
    const events = stepFrames(ctrl, 24, (i) => {
      dummy.x = ctx.player.x + 48;
      dummy.y = ctx.player.y;
      return touchInput({
        moveX: -0.6,
        moveY: -0.6,
        aimX: dummy.x,
        aimY: dummy.y,
        useAimVector: false,
        attackJustPressed: i % 8 === 0,
        attackHeld: true,
      });
    });

    expect(ctx.player.x).not.toBe(startX);
    expect(events.some((e) => e.type === 'hit' || e.type === 'crit')).toBe(true);
    expect(dummy.hp).toBeLessThan(hpBefore);
  });

  it('supports touch door quick-pick for both Draft (left) and Black-Market Shop (right) after Room 2 clear', () => {
    // Test Left Door -> Draft
    const ctrlDraft = new GameController();
    ctrlDraft.startNewRun('katana');
    clearRoom(ctrlDraft);
    const r1Door = ctrlDraft.chooseDoor('left');
    if (r1Door.phase === 'draft' && r1Door.draft) {
      ctrlDraft.pickDraftOption(r1Door.draft.options[0].id);
    } else if (r1Door.phase === 'shop') {
      ctrlDraft.leaveShop();
    }
    expect(ctrlDraft.getUIState().roomInAct).toBe(2);

    const ctx2 = ctrlDraft.getDebugContext();
    ctx2.player.gold = 220;
    clearRoom(ctrlDraft);
    const r2Cleared = ctrlDraft.getUIState();
    expect(r2Cleared.roomCleared).toBe(true);
    expect(r2Cleared.doors.length).toBe(2);
    const rightDoor = r2Cleared.doors.find((d) => d.side === 'right');
    expect(rightDoor?.rewardType).toBe('shop');

    // Tap right door button -> Shop opens cleanly
    const shopUI = ctrlDraft.chooseDoor('right');
    expect(shopUI.phase).toBe('shop');
    expect(shopUI.shop).not.toBeNull();
    expect(shopUI.shop!.offers.length).toBeGreaterThanOrEqual(3);

    const goldBeforeBuy = shopUI.player.gold;
    const firstOffer = shopUI.shop!.offers[0];
    const afterBuy = ctrlDraft.buyShopOffer(firstOffer.offerId);
    expect(afterBuy.player.gold).toBe(goldBeforeBuy - firstOffer.price);

    const afterLeave = ctrlDraft.leaveShop();
    expect(afterLeave.phase).toBe('playing');
    expect(afterLeave.roomInAct).toBe(3);
  });

  it('toggles VfxManager mobile legibility mode and processes combat callouts cleanly', () => {
    const vfx = new VfxManager();
    expect(() => vfx.setMobileMode(true)).not.toThrow();
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const snap = ctrl.getSnapshot();

    vfx.ingestEvents(
      [
        { type: 'parry', x: 480, y: 300, angle: 0, count: 1, damage: 42 },
        { type: 'crit', x: 500, y: 290, damage: 88, angle: 0, enemyUid: 1 },
        { type: 'perfect_dodge', x: 460, y: 310 },
      ],
      snap,
    );
    expect(() => vfx.update(1 / 60)).not.toThrow();
    expect(() => vfx.setMobileMode(false)).not.toThrow();
  });

  it('defaults touchLayout to "arc" and persists arc / large / compact presets cleanly', () => {
    expect(DEFAULT_SETTINGS.touchLayout).toBe('arc');
    expect(loadSettings().touchLayout).toBe('arc');

    const presets: TouchLayoutPreset[] = ['arc', 'large', 'compact'];
    for (const preset of presets) {
      saveSettings({ ...DEFAULT_SETTINGS, touchLayout: preset });
      expect(loadSettings().touchLayout).toBe(preset);
    }

    // Verify end-to-end persistence through GameController instances
    const ctrlA = new GameController();
    const updated = ctrlA.updateSettings({ touchLayout: 'large' });
    expect(updated.settings.touchLayout).toBe('large');

    const ctrlB = new GameController();
    expect(ctrlB.getSettings().touchLayout).toBe('large');

    const compactState = ctrlB.updateSettings({ touchLayout: 'compact' });
    expect(compactState.settings.touchLayout).toBe('compact');

    const afterReset = ctrlB.resetAllProgress();
    expect(afterReset.settings.touchLayout).toBe('arc');
  });

  it('falls back touchLayout to "arc" for legacy missing fields or invalid values', () => {
    // Invalid value passed to saveSettings is sanitized on write
    saveSettings({
      ...DEFAULT_SETTINGS,
      touchLayout: 'invalid_grid' as unknown as TouchLayoutPreset,
    });
    expect(loadSettings().touchLayout).toBe('arc');

    // Corrupted / legacy localStorage payloads without valid touchLayout fall back cleanly
    const mockStorage = new Map<string, string>();
    const prevDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mockStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          mockStorage.set(k, v);
        },
        removeItem: (k: string) => {
          mockStorage.delete(k);
        },
      },
    });
    try {
      // Legacy settings JSON missing touchLayout completely
      const legacyPayload: Omit<GameSettings, 'touchLayout'> = {
        masterVolume: 0.6,
        sfxVolume: 0.7,
        bgmVolume: 0.5,
        muted: false,
        screenShake: true,
        hitstop: true,
        showDamageNumbers: true,
        showHints: true,
        desktopAutoAim: false,
      };
      mockStorage.set('emberblade_settings_v1', JSON.stringify(legacyPayload));
      expect(loadSettings().touchLayout).toBe('arc');

      // Invalid string / number / null values
      for (const bad of ['grid', '', 42, null, { preset: 'large' }]) {
        mockStorage.set(
          'emberblade_settings_v1',
          JSON.stringify({ ...legacyPayload, touchLayout: bad }),
        );
        expect(loadSettings().touchLayout).toBe('arc');
      }

      // Valid persisted value via localStorage
      mockStorage.set(
        'emberblade_settings_v1',
        JSON.stringify({ ...legacyPayload, touchLayout: 'compact' }),
      );
      expect(loadSettings().touchLayout).toBe('compact');
    } finally {
      if (prevDescriptor) {
        Object.defineProperty(globalThis, 'localStorage', prevDescriptor);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});
