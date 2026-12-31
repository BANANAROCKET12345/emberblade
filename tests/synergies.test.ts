import { beforeEach, describe, expect, it } from 'vitest';
import { getEligibleDuos } from '../src/data/boons';
import { createEnemyInstance } from '../src/engine/ai';
import { computePlayerStats } from '../src/engine/boonSystem';
import { applyDamageToEnemy, applyDamageToPlayer } from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import { clearAllStorage } from '../src/engine/storage';
import { CombatEvent, InputState, PALETTE } from '../src/types';

function idleInput(overrides: Partial<InputState> = {}): InputState {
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
  inputFn: (i: number) => InputState = () => idleInput(),
  dt = 1 / 60,
): CombatEvent[] {
  const out: CombatEvent[] = [];
  for (let i = 0; i < frames; i++) {
    out.push(...ctrl.tick(dt, inputFn(i)).events);
  }
  return out;
}

describe('EMBERBLADE — Elemental Boons, Duo Boons, Chaos Contracts & Forge Mods', () => {
  beforeEach(() => {
    clearAllStorage();
  });

  it('applies Ember, Volt, Frost, and Blood Elemental Boons to combat stats and live effects', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    const baseStats = computePlayerStats(ctx.player);

    // Equip 1 boon from each of the 4 elements
    ctx.player.activeBoons.push(
      'ember_cinder_edge',
      'ember_blaze_dash',
      'volt_chain_arc',
      'frost_glacial_blade',
      'frost_cryo_shell',
      'frost_rime_dash',
      'blood_rending_fang',
      'blood_siphon',
    );
    ctx.stats = computePlayerStats(ctx.player);
    ctx.player.maxDashCharges = ctx.stats.maxDashCharges;
    ctx.player.dashCharges = ctx.stats.maxDashCharges;

    expect(ctx.stats.meleeDamageMult).toBeGreaterThan(baseStats.meleeDamageMult);
    expect(ctx.stats.burnApply).toBeGreaterThan(0);
    expect(ctx.stats.chainLightningBounces).toBeGreaterThanOrEqual(2);
    expect(ctx.stats.applyChillDuration).toBeGreaterThan(0);
    expect(ctx.stats.roomStartShield).toBeGreaterThanOrEqual(24);
    expect(ctx.stats.maxDashCharges).toBe(baseStats.maxDashCharges + 1);
    expect(ctx.stats.bleedApply).toBeGreaterThan(0);
    expect(ctx.stats.killHeal).toBeGreaterThanOrEqual(3);

    // Spawn 2 enemies close together and slash enemy 1
    const e1 = createEnemyInstance(
      101,
      'crusher',
      ctx.player.x + 56,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      2,
      1,
    );
    const e2 = createEnemyInstance(
      102,
      'crusher',
      ctx.player.x + 150,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      2,
      1,
    );
    e1.state = 'stunned';
    e1.stateDuration = 10;
    e2.state = 'stunned';
    e2.stateDuration = 10;
    ctx.enemies = [e1, e2];

    const events = stepFrames(ctrl, 16, (i) =>
      idleInput({
        aimX: e1.x,
        aimY: e1.y,
        attackJustPressed: i === 0,
      }),
    );

    // Burn, Chill, Bleed applied to e1, and Volt Chain Lightning arcs to e2!
    expect(e1.burnStacks).toBeGreaterThan(0);
    expect(e1.chillTimer).toBeGreaterThan(0);
    expect(e1.bleedStacks).toBeGreaterThan(0);
    expect(events.some((e) => e.type === 'lightning_arc')).toBe(true);
    expect(e2.hp).toBeLessThan(e2.maxHp);

    // Dashing with Ember Blaze Dash + Frost Rime Dash spawns fire trail & frost ring hazards
    stepFrames(ctrl, 12, (i) => idleInput({ moveX: 1, dashJustPressed: i === 0 }));
    expect(ctx.hazards.some((h) => h.kind === 'fire_trail' && h.owner === 'player')).toBe(true);
    expect(ctx.hazards.some((h) => h.kind === 'frost_ring' && h.owner === 'player')).toBe(true);
  });

  it('unlocks and activates Legendary Duo Boons (Plasma Cataclysm, Thermal Shock, Crimson Thunder)', () => {
    const eligibleNone = getEligibleDuos(['ember_cinder_edge'], []);
    expect(eligibleNone).toHaveLength(0);

    const eligibleEmberVolt = getEligibleDuos(['ember_cinder_edge', 'volt_chain_arc'], []);
    expect(eligibleEmberVolt.map((d) => d.id)).toContain('duo_plasma_storm');

    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Test Thermal Shock (Ember + Frost) increases damage against burning + chilled targets
    ctx.player.activeBoons.push('ember_cinder_edge', 'frost_glacial_blade');
    const baseStats = computePlayerStats(ctx.player);
    ctx.player.activeDuos.push('duo_thermal_shock', 'duo_plasma_storm', 'duo_crimson_thunder');
    ctx.stats = computePlayerStats(ctx.player);

    expect(ctx.stats.thermalShockBonus).toBeCloseTo(0.55, 2);
    expect(ctx.stats.plasmaDetonate).toBe(true);
    expect(ctx.stats.critCrimsonLightning).toBeGreaterThan(0);
    expect(ctx.stats.elementalDamageMult).toBeGreaterThan(baseStats.elementalDamageMult);

    const dummy = createEnemyInstance(
      201,
      'crusher',
      ctx.player.x + 60,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      5,
      1,
    );
    dummy.burnStacks = 2;
    dummy.burnTimer = 4;
    dummy.chillTimer = 3;
    ctx.enemies = [dummy];

    const dealt = applyDamageToEnemy(ctx, dummy, 40, { isCrit: true, canTriggerOnHit: true });
    // Thermal shock +55% boosts damage well above 40
    expect(dealt).toBeGreaterThan(60);
    // Crimson Thunder triggers lightning_arc on crit!
    expect(ctx.events.some((e) => e.type === 'lightning_arc')).toBe(true);
  });

  it('Chaos Contract: Bullet Ping-Pong splits 1 parried projectile into 3 homing bolts', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();
    ctx.player.activeChaos.push('chaos_bullet_pingpong');
    ctx.stats = computePlayerStats(ctx.player);
    expect(ctx.stats.parrySplitCount).toBe(3);

    const enemy = createEnemyInstance(
      301,
      'acolyte',
      ctx.player.x + 220,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      2,
      1,
    );
    enemy.state = 'stunned';
    enemy.stateDuration = 10;
    ctx.enemies = [enemy];

    ctx.projectiles = [
      {
        id: 302,
        owner: 'enemy',
        x: ctx.player.x + 54,
        y: ctx.player.y,
        vx: -200,
        vy: 0,
        radius: 9,
        damage: 12,
        color: PALETTE.crimson,
        parried: false,
        homing: false,
        piercing: false,
        bouncesLeft: 0,
        age: 0,
        maxAge: 3,
      },
    ];

    stepFrames(ctrl, 12, (i) =>
      idleInput({
        aimX: enemy.x,
        aimY: enemy.y,
        attackJustPressed: i === 0,
      }),
    );

    const parriedBolts = ctx.projectiles.filter((p) => p.owner === 'player' && p.parried);
    expect(parriedBolts.length).toBe(3);
    expect(parriedBolts.every((p) => p.homing)).toBe(true);
  });

  it('Chaos Contracts: Dash Demolition drops dash bombs & Colossal Chain enlarges/explodes enemies', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    const baseHp = computePlayerStats(ctx.player).maxHp;
    ctx.player.activeChaos.push('chaos_dash_bomber', 'chaos_giant_boom', 'chaos_glass_berserker');
    ctx.stats = computePlayerStats(ctx.player);

    expect(ctx.stats.dashBombDamage).toBeGreaterThan(0);
    expect(ctx.stats.maxHp).toBeLessThan(baseHp); // -18% maxHp downside
    expect(ctx.stats.enemyScaleMult).toBeGreaterThan(1.2);
    expect(ctx.stats.enemyHpMult).toBeGreaterThan(1.1);
    expect(ctx.stats.enemyDeathExplode).toBeGreaterThan(0);
    expect(ctx.stats.damageTakenMult).toBeGreaterThan(1.3);

    // Dashing drops a bomb hazard
    ctx.enemies = [];
    stepFrames(ctrl, 5, (i) => idleInput({ moveX: 1, dashJustPressed: i === 0 }));
    expect(ctx.hazards.some((h) => h.owner === 'player' && h.kind === 'circle')).toBe(true);

    // Giant exploding enemies damage nearby allies on death
    const e1 = createEnemyInstance(
      401,
      'thrall',
      400,
      300,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      ctx.stats.enemyHpMult,
      ctx.stats.enemyScaleMult,
    );
    const e2 = createEnemyInstance(
      402,
      'thrall',
      460,
      300,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      ctx.stats.enemyHpMult,
      ctx.stats.enemyScaleMult,
    );
    expect(e1.scale).toBeGreaterThan(1.2);
    ctx.enemies = [e1, e2];
    const e2HpBefore = e2.hp;

    applyDamageToEnemy(ctx, e1, e1.maxHp + 50);
    expect(e1.alive).toBe(false);
    expect(ctx.events.some((ev) => ev.type === 'explosion')).toBe(true);
    expect(e2.hp).toBeLessThan(e2HpBefore);

    // Glass Berserker increases damage taken
    ctx.player.iframeTimer = 0;
    ctx.player.hp = ctx.player.maxHp;
    const hpPre = ctx.player.hp;
    applyDamageToPlayer(ctx, 10);
    expect(hpPre - ctx.player.hp).toBeGreaterThanOrEqual(14);
  });

  it('Forge Weapon Mods visibly alter weapon behavior (Katana wave, Daggers fan, Scythe aftershock)', () => {
    // 1. Katana Crescent Wave (3rd combo hit fires piercing projectile)
    const katanaCtrl = new GameController();
    katanaCtrl.startNewRun('katana');
    const kCtx = katanaCtrl.getDebugContext();
    kCtx.enemies = [];
    kCtx.player.weaponMods.push('forge_katana_iaido');
    kCtx.stats = computePlayerStats(kCtx.player);
    kCtx.player.comboIndex = 2; // Prime finisher step

    stepFrames(katanaCtrl, 16, (i) =>
      idleInput({
        aimX: kCtx.player.x + 200,
        aimY: kCtx.player.y,
        attackJustPressed: i === 0,
      }),
    );
    expect(kCtx.projectiles.some((p) => p.owner === 'player' && p.piercing)).toBe(true);

    // 2. Daggers Fan of Knives (dash fires 3 knives)
    const daggerCtrl = new GameController();
    daggerCtrl.startNewRun('daggers');
    const dCtx = daggerCtrl.getDebugContext();
    dCtx.enemies = [];
    dCtx.player.weaponMods.push('forge_daggers_fan');
    dCtx.stats = computePlayerStats(dCtx.player);

    stepFrames(daggerCtrl, 14, (i) =>
      idleInput({
        moveX: 1,
        aimX: dCtx.player.x + 200,
        aimY: dCtx.player.y,
        dashJustPressed: i === 0,
      }),
    );
    expect(dCtx.projectiles.filter((p) => p.owner === 'player').length).toBeGreaterThanOrEqual(3);

    // 3. Scythe Seismic Aftershock (burrow eruption queues a delayed second shockwave)
    const scytheCtrl = new GameController();
    scytheCtrl.startNewRun('scythe');
    const sCtx = scytheCtrl.getDebugContext();
    sCtx.enemies = [];
    sCtx.player.weaponMods.push('forge_scythe_seismic');
    sCtx.stats = computePlayerStats(sCtx.player);

    stepFrames(scytheCtrl, 14, (i) => idleInput({ burrowJustPressed: i === 0, burrowHeld: true }));
    stepFrames(scytheCtrl, 4, () => idleInput({ burrowHeld: false }));
    expect(sCtx.pendingAftershocks.length).toBeGreaterThanOrEqual(1);

    // Advance 0.55s and verify seismic aftershock triggers a second burrow_erupt
    const afterEvents = stepFrames(scytheCtrl, 36);
    expect(afterEvents.some((e) => e.type === 'burrow_erupt')).toBe(true);
    expect(sCtx.pendingAftershocks.length).toBe(0);
  });
});
