import { beforeEach, describe, expect, it } from 'vitest';
import { applyDamageToEnemy } from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import {
  clearAllStorage,
  loadMeta,
  loadSavedRun,
  loadSettings,
} from '../src/engine/storage';
import { InputState } from '../src/types';

function idleInput(overrides: Partial<InputState> = {}): InputState {
  return {
    moveX: 0,
    moveY: 0,
    aimX: 480,
    aimY: 200,
    attackHeld: false,
    attackJustPressed: false,
    dashJustPressed: false,
    burrowHeld: false,
    burrowJustPressed: false,
    ultJustPressed: false,
    ...overrides,
  };
}

function clearAllWavesInCurrentRoom(ctrl: GameController) {
  const ctx = ctrl.getDebugContext();
  for (let safety = 0; safety < 60; safety++) {
    const alive = ctx.enemies.filter((e) => e.alive);
    if (alive.length === 0) {
      const snap = ctrl.getSnapshot();
      if (snap.roomCleared || snap.phase !== 'playing') break;
    }
    for (const e of alive) {
      // Prevent splitter respawn loops by dealing lethal damage cleanly across iterations
      applyDamageToEnemy(ctx, e, e.hp + e.shield + 999);
    }
    // A siege ends with its timer, not with the last enemy
    const siege = ctrl.getSnapshot().objective;
    if (siege.kind === 'survive') siege.timeLeft = 0.001;
    ctrl.tick(1 / 60, idleInput());
  }
}

describe('EMBERBLADE — Run Progression, Portal Doors, Draft/Shop, Victory/Endless & Persistence', () => {
  beforeEach(() => {
    clearAllStorage();
  });

  it('spawns Wave 1 immediately in Room 1 (3 Thralls + 2 Acolytes) and opens physical Twin Portal Doors on room clear', () => {
    const ctrl = new GameController();
    const ui = ctrl.startNewRun('katana');
    expect(ui.phase).toBe('playing');
    expect(ui.act).toBe(1);
    expect(ui.roomInAct).toBe(1);

    const snap = ctrl.getSnapshot();
    expect(snap.enemies.filter((e) => e.defId === 'thrall').length).toBe(3);
    expect(snap.enemies.filter((e) => e.defId === 'acolyte').length).toBe(2);
    expect(snap.doorsOpen).toBe(false);

    // Clear all waves in Room 1
    clearAllWavesInCurrentRoom(ctrl);

    const clearedSnap = ctrl.getSnapshot();
    expect(clearedSnap.roomCleared).toBe(true);
    expect(clearedSnap.doorsOpen).toBe(true);
    expect(clearedSnap.doors.length).toBe(2);
    expect(clearedSnap.doors.map((d) => d.side).sort()).toEqual(['left', 'right']);

    // Advance frames so physical doors animate open
    for (let i = 0; i < 40; i++) {
      ctrl.tick(1 / 60, idleInput());
    }
    expect(ctrl.getSnapshot().doors[0].openProgress).toBeGreaterThan(0.5);
  });

  it('enters a Portal Door physically by walking into it, opens Draft/Shop, and advances to Room 2', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    clearAllWavesInCurrentRoom(ctrl);

    // Animate doors open
    for (let i = 0; i < 45; i++) {
      ctrl.tick(1 / 60, idleInput());
    }

    const ctx = ctrl.getDebugContext();
    const leftDoor = ctx.doors.find((d) => d.side === 'left')!;
    expect(leftDoor).toBeDefined();

    // Walk player physically into the left door portal recess!
    ctx.player.x = leftDoor.x + leftDoor.width * 0.5;
    ctx.player.y = leftDoor.y + leftDoor.height + 10;
    let entered = false;
    for (let i = 0; i < 30; i++) {
      const res = ctrl.tick(1 / 60, idleInput({ moveY: -1 }));
      if (res.events.some((e) => e.type === 'door_enter' && e.side === 'left')) {
        entered = true;
        break;
      }
    }
    expect(entered).toBe(true);

    const uiAfterDoor = ctrl.getUIState();
    expect(['draft', 'shop', 'playing']).toContain(uiAfterDoor.phase);

    if (uiAfterDoor.phase === 'draft' && uiAfterDoor.draft) {
      expect(uiAfterDoor.draft.options.length).toBeGreaterThanOrEqual(3);
      // Test reroll when player has gold
      ctx.player.gold = 200;
      ctrl.rerollDraft();
      const afterPick = ctrl.pickDraftOption(ctrl.getUIState().draft!.options[0].id);
      expect(afterPick.phase).toBe('playing');
      expect(afterPick.roomInAct).toBe(2);
    } else if (uiAfterDoor.phase === 'shop' && uiAfterDoor.shop) {
      ctx.player.gold = 500;
      const offer = uiAfterDoor.shop.offers[0];
      ctrl.buyShopOffer(offer.offerId);
      const afterLeave = ctrl.leaveShop();
      expect(afterLeave.phase).toBe('playing');
      expect(afterLeave.roomInAct).toBe(2);
    } else {
      expect(uiAfterDoor.roomInAct).toBe(2);
    }
  });

  it('progresses through Act 1 -> Act 3 Boss, triggers Victory, unlocks Endless, and enters Endless Loop 1', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('scythe');

    // Progress through all 21 rooms (3 acts x 7 rooms); each champion's chest takes one step more
    for (let step = 0; step < 24; step++) {
      const state = ctrl.getUIState();
      if (state.phase === 'victory') break;

      clearAllWavesInCurrentRoom(ctrl);
      const afterClear = ctrl.getUIState();
      if (afterClear.phase === 'victory') break;

      expect(afterClear.roomCleared).toBe(true);
      const chosen = ctrl.chooseDoor('left');
      if (chosen.phase === 'draft' && chosen.draft) {
        ctrl.pickDraftOption(chosen.draft.options[0].id);
      } else if (chosen.phase === 'shop') {
        ctrl.leaveShop();
      }
    }

    const victoryUI = ctrl.getUIState();
    expect(victoryUI.phase).toBe('victory');
    expect(victoryUI.meta.victories).toBeGreaterThanOrEqual(1);
    expect(victoryUI.meta.endlessUnlocked).toBe(true);

    // Continue into Endless Mode
    const endlessUI = ctrl.continueEndless();
    expect(endlessUI.phase).toBe('playing');
    expect(endlessUI.endless).toBe(true);
    expect(endlessUI.endlessLoop).toBe(1);
    expect(endlessUI.act).toBe(1);
    expect(endlessUI.roomInAct).toBe(1);
  });

  it('auto-saves between rooms, resumes cleanly, and survives corrupted storage JSON', () => {
    const ctrl1 = new GameController();
    ctrl1.startNewRun('daggers');
    const ctx1 = ctrl1.getDebugContext();
    ctx1.player.gold = 123;
    ctx1.player.activeBoons.push('volt_chain_arc');
    ctx1.player.activeChaos.push('chaos_bullet_pingpong');

    // Clear Room 1 & advance to Room 2 (which auto-saves)
    clearAllWavesInCurrentRoom(ctrl1);
    const doorUI = ctrl1.chooseDoor('left');
    if (doorUI.phase === 'draft' && doorUI.draft) {
      ctrl1.pickDraftOption(doorUI.draft.options[0].id);
    } else if (doorUI.phase === 'shop') {
      ctrl1.leaveShop();
    }

    expect(ctrl1.hasSavedRun()).toBe(true);
    const saved = loadSavedRun();
    expect(saved).not.toBeNull();
    expect(saved?.weaponId).toBe('daggers');
    expect(saved?.roomInAct).toBe(2);

    // Resume in a fresh controller instance
    const ctrl2 = new GameController();
    const resumed = ctrl2.resumeSavedRun();
    expect(resumed).not.toBeNull();
    expect(resumed?.phase).toBe('playing');
    expect(resumed?.player.weaponId).toBe('daggers');
    expect(resumed?.roomInAct).toBe(2);
    expect(resumed?.player.gold).toBeGreaterThanOrEqual(123);
    expect(resumed?.player.activeBoons).toContain('volt_chain_arc');
    expect(resumed?.player.activeChaos).toContain('chaos_bullet_pingpong');

    // Corrupted localStorage handling
    const mockStorage = new Map<string, string>([
      ['emberblade_meta_v1', '{broken json!!!'],
      ['emberblade_settings_v1', 'not-valid-json'],
      ['emberblade_saved_run_v1', '{"version":999,"weaponId":"invalid"}'],
    ]);
    const originalLS = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => mockStorage.get(k) ?? null,
        setItem: (k: string, v: string) => void mockStorage.set(k, v),
        removeItem: (k: string) => void mockStorage.delete(k),
      },
    });

    try {
      expect(() => loadSettings()).not.toThrow();
      expect(() => loadMeta()).not.toThrow();
      expect(loadSavedRun()).toBeNull();
      expect(loadSettings().masterVolume).toBeGreaterThan(0);
      expect(loadMeta().totalRuns).toBe(0);
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: originalLS,
      });
    }
  });
});
