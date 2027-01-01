import { beforeEach, describe, expect, it } from 'vitest';
import { getWeaponDef } from '../src/data/weapons';
import { createEnemyInstance } from '../src/engine/ai';
import { applyDamageToEnemy } from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import {
  clearAllStorage,
  DEFAULT_SETTINGS,
  loadMeta,
  loadSavedRun,
  loadSettings,
  STORAGE_KEYS,
} from '../src/engine/storage';
import { CombatEvent, InputState, WeaponId } from '../src/types';

function makeInput(overrides: Partial<InputState> = {}): InputState {
  return {
    moveX: 0,
    moveY: 0,
    aimX: 600,
    aimY: 300,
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
  inputFn: (i: number) => InputState = () => makeInput(),
  dt = 1 / 60,
): CombatEvent[] {
  const collected: CombatEvent[] = [];
  for (let i = 0; i < frames; i++) {
    const res = ctrl.tick(dt, inputFn(i));
    collected.push(...res.events);
  }
  return collected;
}

describe('EMBERBLADE — UX Flow, Ergonomics, Build Visibility & Onboarding', () => {
  beforeEach(() => {
    clearAllStorage();
  });

  it.each<WeaponId>(['katana', 'daggers', 'scythe'])(
    'chains hold-to-combo 1 -> 2 -> 3 -> 1 smoothly with attackHeld: true without repeated attackJustPressed (%s)',
    (weaponId) => {
      const ctrl = new GameController();
      ctrl.startNewRun(weaponId);
      const ctx = ctrl.getDebugContext();

      const dummy = createEnemyInstance(
        7001,
        'crusher',
        ctx.player.x + 56,
        ctx.player.y,
        { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
        8,
        1,
      );
      dummy.state = 'stunned';
      dummy.stateDuration = 99;
      ctx.enemies = [dummy];

      const slashSteps: number[] = [];

      // Press once on frame 0, then ONLY keep attackHeld: true with attackJustPressed: false
      for (let i = 0; i < 150; i++) {
        dummy.x = ctx.player.x + 54;
        dummy.y = ctx.player.y;
        const res = ctrl.tick(
          1 / 60,
          makeInput({
            aimX: dummy.x,
            aimY: dummy.y,
            attackJustPressed: i === 0,
            attackHeld: true,
          }),
        );
        for (const ev of res.events) {
          if (ev.type === 'slash') {
            slashSteps.push(ev.comboStep);
          }
        }
      }

      // Must seamlessly reach steps 0, 1, 2 and wrap back to 0 on pure hold!
      expect(slashSteps.length).toBeGreaterThanOrEqual(4);
      expect(slashSteps[0]).toBe(0);
      expect(slashSteps[1]).toBe(1);
      expect(slashSteps[2]).toBe(2);
      expect(slashSteps[3]).toBe(0);
    },
  );

  it('latches edge-triggered inputs during hitstop freeze frames so presses are never dropped', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();
    ctx.enemies = [];

    // Simulate active crit/parry hitstop freeze window
    ctx.hitstopTimer = 0.05;
    const chargesBefore = ctx.player.dashCharges;

    // Player presses dash during hitstop frame 0, then releases on subsequent frames
    const events = stepFrames(ctrl, 8, (i) =>
      makeInput({
        moveX: 1,
        dashJustPressed: i === 0,
      }),
    );

    expect(events.some((e) => e.type === 'dash')).toBe(true);
    expect(ctx.player.dashCharges).toBeLessThan(chargesBefore);
  });

  it('computes liveBuildStats accurately from weapon base stats + Boons + Duo + Chaos + Relics', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('daggers');
    const weapon = getWeaponDef('daggers');
    const baseUi = ctrl.getUIState();

    // Base weapon stats
    expect(baseUi.liveBuildStats.damageMult).toBeCloseTo(1, 3);
    expect(baseUi.liveBuildStats.attackSpeedMult).toBeCloseTo(1, 3);
    expect(baseUi.liveBuildStats.critChance).toBeCloseTo(weapon.baseCritChance, 3);
    expect(baseUi.liveBuildStats.critMult).toBeCloseTo(weapon.baseCritMult, 3);
    expect(baseUi.liveBuildStats.moveSpeed).toBe(Math.round(weapon.moveSpeed));
    expect(baseUi.liveBuildStats.maxDashCharges).toBe(weapon.maxDashCharges);
    expect(baseUi.liveBuildStats.damageReduction).toBeCloseTo(0, 3);
    expect(baseUi.liveBuildStats.boonCount).toBe(0);

    // Inject Boons, Chaos, Duo, Weapon Mod, and Relic
    const ctx = ctrl.getDebugContext();
    ctx.player.activeBoons.push('ember_cinder_edge', 'volt_overclock');
    ctx.player.activeDuos.push('duo_plasma_storm');
    ctx.player.activeChaos.push('chaos_glass_berserker', 'chaos_dash_bomber');
    ctx.player.weaponMods.push('mod_daggers_phantom');
    ctx.player.activeRelics.push('relic_obsidian_plate');

    // Trigger stat recomputation via a single tick
    ctrl.tick(1 / 60, makeInput());
    const ui = ctrl.getUIState();
    const s = ui.liveBuildStats;

    // ember_cinder_edge (+0.18 melee) * chaos_glass_berserker (1.65 allDamage) = 1.947
    expect(s.damageMult).toBeGreaterThan(1.8);
    // volt_overclock (+0.16 attack speed, +0.14 move speed)
    expect(s.attackSpeedMult).toBeGreaterThan(1.15);
    expect(s.moveSpeed).toBeGreaterThan(Math.round(weapon.moveSpeed));
    // chaos_glass_berserker (+0.20 critChance)
    expect(s.critChance).toBeCloseTo(weapon.baseCritChance + 0.2, 2);
    // chaos_dash_bomber (+1 maxDashCharges)
    expect(s.maxDashCharges).toBe(weapon.maxDashCharges + 1);
    // chaos_glass_berserker (+40% damage taken) vs relic_obsidian_plate (-12% damage taken) => negative reduction (takes more dmg)
    expect(s.damageReduction).toBeLessThan(0);
    // Accurate collection counts
    expect(s.boonCount).toBe(2);
    expect(s.duoCount).toBe(1);
    expect(s.chaosCount).toBe(2);
    expect(s.modCount).toBe(1);
    expect(s.relicCount).toBe(1);
  });

  it('populates synergyHint and stackCount on Draft options and Portal doors when Duo pairs or owned stacks apply', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Own 1 Ember boon -> Volt door & Volt draft options should advertise Plasma Cataclysm (熔雷天罚)!
    ctx.player.activeBoons.push('ember_cinder_edge');
    // Force room clear to spawn twin doors, then force an elemental draft directly
    ctx.enemies = [];
    ctrl.tick(1 / 60, makeInput());

    // Clear any wave 2 that spawned
    for (let safety = 0; safety < 10; safety++) {
      if (ctrl.getSnapshot().roomCleared) break;
      const siege = ctrl.getSnapshot().objective;
      if (siege.kind === 'survive') siege.timeLeft = 0.001;
      for (const e of ctx.enemies) {
        applyDamageToEnemy(ctx, e, e.hp + e.shield + 999);
      }
      ctrl.tick(1 / 60, makeInput());
    }
    expect(ctrl.getSnapshot().roomCleared).toBe(true);

    // Check door synergyHint on elemental doors that pair with ember (volt -> 熔雷天罚, frost -> 冰火碎灭)
    const doors = ctrl.getUIState().doors;
    for (const d of doors) {
      if (d.rewardType === 'volt' || d.rewardType === 'frost') {
        expect(d.synergyHint).toBeTruthy();
        expect(d.synergyHint).toContain('✦');
      }
    }

    // Force left door to 'volt' so choosing it opens Volt draft with synergyHint on Volt boons
    ctx.doors[0].rewardType = 'volt';
    const voltDraftUi = ctrl.chooseDoor('left');
    expect(voltDraftUi.phase).toBe('draft');
    expect(voltDraftUi.draft).not.toBeNull();
    const voltOptions = voltDraftUi.draft!.options;
    expect(voltOptions.length).toBeGreaterThanOrEqual(3);
    expect(voltOptions.some((o) => o.synergyHint?.includes('熔雷天罚'))).toBe(true);
    expect(voltOptions.every((o) => o.kind !== 'boon' || o.stackCount === 0)).toBe(true);

    // Pick a Volt boon -> now player owns Ember + Volt!
    ctrl.pickDraftOption(voltOptions[0].id);

    // Clear Room 2 to test BOTH PortalDoor synergyHint (eligible Duo) AND Duo option + owned stackCount >= 1
    for (let safety = 0; safety < 60; safety++) {
      if (ctrl.getSnapshot().roomCleared) break;
      const siege = ctrl.getSnapshot().objective;
      if (siege.kind === 'survive') siege.timeLeft = 0.001;
      for (const e of ctx.enemies) {
        applyDamageToEnemy(ctx, e, e.hp + e.shield + 999);
      }
      ctrl.tick(1 / 60, makeInput());
    }
    expect(ctrl.getSnapshot().roomCleared).toBe(true);

    // Any ember or volt door spawned now must carry the Duo-ready synergyHint
    for (const d of ctrl.getUIState().doors) {
      if (d.rewardType === 'ember' || d.rewardType === 'volt') {
        expect(d.synergyHint).toContain('熔雷天罚');
      }
    }

    // Force door to 'ember' (we own ember_cinder_edge AND qualify for duo_plasma_storm)
    ctx.doors[0].rewardType = 'ember';
    // Also give player 2 ember boons so at least one offered ember boon is likely stacked, or stack all 6 to guarantee stackCount >= 1
    const allEmberIds = [
      'ember_cinder_edge',
      'ember_blaze_dash',
      'ember_magma_erupt',
      'ember_pyro_detonate',
      'ember_solar_parry',
      'ember_inferno_nova',
      'ember_flying_edge',
      'ember_falling_star',
    ];
    for (const id of allEmberIds) {
      if (!ctx.player.activeBoons.includes(id)) {
        ctx.player.activeBoons.push(id);
      }
    }

    const emberDraftUi = ctrl.chooseDoor('left');
    expect(emberDraftUi.phase).toBe('draft');
    const emberOpts = emberDraftUi.draft!.options;

    // Must offer the eligible Duo Boon with dual-element synergyHint
    const duoOpt = emberOpts.find((o) => o.kind === 'duo');
    expect(duoOpt).toBeDefined();
    expect(duoOpt!.synergyHint).toContain('双系协同');

    // Every offered elemental Ember boon must report stackCount >= 1
    const boonOpts = emberOpts.filter((o) => o.kind === 'boon');
    expect(boonOpts.length).toBeGreaterThanOrEqual(2);
    for (const b of boonOpts) {
      expect(b.stackCount).toBeGreaterThanOrEqual(1);
    }

    // Verify PortalDoor synergyHint deterministically: with ember + volt owned, ANY of the 4 elemental doors has a synergyHint
    const ctrl2 = new GameController();
    ctrl2.startNewRun('katana');
    const ctx2 = ctrl2.getDebugContext();
    ctx2.player.activeBoons.push('ember_cinder_edge', 'volt_overclock');
    for (let safety = 0; safety < 60; safety++) {
      if (ctrl2.getSnapshot().roomCleared) break;
      for (const e of ctx2.enemies) {
        applyDamageToEnemy(ctx2, e, e.hp + e.shield + 999);
      }
      ctrl2.tick(1 / 60, makeInput());
    }
    // Doors are drawn at random and one run in 15 has no elemental one, so pick them here
    ctx2.doors = (ctrl2 as unknown as { buildPortalDoors(fixed: string[]): typeof ctx2.doors }).buildPortalDoors(['volt', 'blood']);
    const doors2 = ctrl2.getUIState().doors;
    const elementalDoors = doors2.filter((d) =>
      ['ember', 'volt', 'frost', 'blood'].includes(d.rewardType),
    );
    expect(elementalDoors.length).toBeGreaterThanOrEqual(1);
    for (const d of elementalDoors) {
      expect(d.synergyHint).toBeTruthy();
      expect(d.synergyHint).toContain('✦');
    }
  });

  it('tracks interactive onboarding milestones (slashed, dashed, burrowed, parried) and dismissOnboarding / showHints gating', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Keep an invincible dummy so room stays active during onboarding
    const dummy = createEnemyInstance(
      8001,
      'acolyte',
      ctx.player.x + 260,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      10,
      1,
    );
    dummy.state = 'stunned';
    dummy.stateDuration = 99;
    ctx.enemies = [dummy];

    // Initially all false, ground hints visible
    const initUi = ctrl.getUIState();
    expect(initUi.onboarding).toEqual({
      slashed: false,
      dashed: false,
      burrowed: false,
      parried: false,
      dismissed: false,
    });
    expect(ctrl.getSnapshot().showGroundHints).toBe(true);

    // 1. Slash
    stepFrames(ctrl, 12, (i) =>
      makeInput({
        aimX: ctx.player.x + 120,
        aimY: ctx.player.y,
        attackJustPressed: i === 0,
        attackHeld: i < 4,
      }),
    );
    expect(ctrl.getUIState().onboarding.slashed).toBe(true);

    // 2. Dash
    stepFrames(ctrl, 8, (i) =>
      makeInput({
        moveX: 1,
        dashJustPressed: i === 0,
      }),
    );
    expect(ctrl.getUIState().onboarding.dashed).toBe(true);

    // Wait out dash recovery
    stepFrames(ctrl, 16);

    // 3. Burrow
    stepFrames(ctrl, 12, (i) =>
      makeInput({
        burrowJustPressed: i === 0,
        burrowHeld: i < 4,
      }),
    );
    expect(ctrl.getUIState().onboarding.burrowed).toBe(true);

    // Let burrow erupt and recover
    stepFrames(ctrl, 45);

    // 4. Parry an incoming enemy projectile
    ctx.projectiles.push({
      id: 99001,
      owner: 'enemy',
      x: ctx.player.x + 48,
      y: ctx.player.y,
      vx: -180,
      vy: 0,
      radius: 10,
      damage: 14,
      color: '#FF2A4B',
      parried: false,
      homing: false,
      piercing: false,
      bouncesLeft: 0,
      age: 0,
      maxAge: 4,
    });
    stepFrames(ctrl, 12, (i) =>
      makeInput({
        aimX: ctx.player.x + 100,
        aimY: ctx.player.y,
        attackJustPressed: i === 0,
        attackHeld: i < 3,
      }),
    );
    expect(ctrl.getUIState().onboarding.parried).toBe(true);

    // showHints === false immediately hides ground hints
    ctrl.updateSettings({ showHints: false });
    expect(ctrl.getSnapshot().showGroundHints).toBe(false);
    ctrl.updateSettings({ showHints: true });
    expect(ctrl.getSnapshot().showGroundHints).toBe(true);

    // dismissOnboarding() marks dismissed and hides ground hints
    const dismissedUi = ctrl.dismissOnboarding();
    expect(dismissedUi.onboarding.dismissed).toBe(true);
    expect(ctrl.getSnapshot().showGroundHints).toBe(false);
  });

  it('resetAllProgress() wipes meta, saved run, and settings back to defaults and returns to title', () => {
    const ctrl = new GameController();
    ctrl.updateSettings({
      masterVolume: 0.25,
      showHints: false,
      desktopAutoAim: true,
      screenShake: false,
    });
    ctrl.startNewRun('scythe');

    // Mutate run & meta state
    const ctx = ctrl.getDebugContext();
    ctx.player.gold = 420;
    ctx.player.activeBoons.push('ember_cinder_edge');
    ctrl.saveProgress();

    expect(ctrl.getUIState().hasSavedRun).toBe(true);
    expect(ctrl.getUIState().settings.showHints).toBe(false);
    expect(ctrl.getUIState().settings.desktopAutoAim).toBe(true);
    expect(ctrl.getUIState().meta.discoveredEnemies.length).toBeGreaterThan(0);

    // Reset all progress
    const resetUi = ctrl.resetAllProgress();
    expect(resetUi.phase).toBe('title');
    expect(resetUi.selectedWeapon).toBe('katana');
    expect(resetUi.hasSavedRun).toBe(false);
    expect(resetUi.settings).toEqual(DEFAULT_SETTINGS);
    expect(resetUi.settings.showHints).toBe(true);
    expect(resetUi.settings.desktopAutoAim).toBe(false);
    expect(resetUi.meta.totalRuns).toBe(0);
    expect(resetUi.meta.bestScore).toBe(0);
    expect(resetUi.meta.discoveredEnemies.length).toBe(0);
    expect(resetUi.onboarding).toEqual({
      slashed: false,
      dashed: false,
      burrowed: false,
      parried: false,
      dismissed: false,
    });

    // Underlying storage must also be cleanly wiped
    expect(loadSavedRun()).toBeNull();
    expect(loadMeta().totalRuns).toBe(0);
    expect(loadSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('safely defaults showHints and desktopAutoAim when loading legacy settings from localStorage', () => {
    const storage = (globalThis as { localStorage?: Storage }).localStorage;
    if (storage) {
      storage.setItem(
        STORAGE_KEYS.settings,
        JSON.stringify({
          masterVolume: 0.5,
          sfxVolume: 0.7,
          bgmVolume: 0.4,
          muted: false,
          screenShake: false,
          hitstop: true,
          showDamageNumbers: true,
        }),
      );
    }
    const loaded = loadSettings();
    expect(loaded.showHints).toBe(true);
    expect(loaded.desktopAutoAim).toBe(false);
    if (storage) {
      expect(loaded.masterVolume).toBeCloseTo(0.5, 2);
      expect(loaded.screenShake).toBe(false);
    }
  });
});
