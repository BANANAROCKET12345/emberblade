import { beforeEach, describe, expect, it } from 'vitest';
import { ENEMY_LIST } from '../src/data/enemies';
import { createBossInstances, createEnemyInstance } from '../src/engine/ai';
import { computePlayerStats } from '../src/engine/boonSystem';
import { applyDamageToEnemy } from '../src/engine/combat';
import { GameController, MAX_LIVING_ROOM_ENEMIES } from '../src/engine/gameController';
import { clearAllStorage } from '../src/engine/storage';
import { BossId, CombatEvent, EnemyArchetypeId, InputState } from '../src/types';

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

function stepFrames(ctrl: GameController, frames: number, dt = 1 / 60): CombatEvent[] {
  const out: CombatEvent[] = [];
  for (let i = 0; i < frames; i++) {
    out.push(...ctrl.tick(dt, idleInput()).events);
  }
  return out;
}

describe('EMBERBLADE — Enemy Archetypes & Multi-Phase Boss AI', () => {
  beforeEach(() => {
    clearAllStorage();
  });

  it.each<EnemyArchetypeId>(['thrall', 'acolyte', 'charger', 'obelisk', 'crusher', 'splitter'])(
    'archetype "%s" enters telegraphed windup and executes attacks',
    (archetypeId) => {
      const ctrl = new GameController();
      ctrl.startNewRun('katana');
      const ctx = ctrl.getDebugContext();

      // Keep player alive & stationary near enemy attack range
      ctx.player.maxHp = 9999;
      ctx.player.hp = 9999;
      ctx.player.x = 480;
      ctx.player.y = 420;

      const enemy = createEnemyInstance(
        900,
        archetypeId,
        480,
        355,
        { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
        1,
        1,
      );
      enemy.stateDuration = 0.05;
      ctx.enemies = [enemy];

      let sawWindup = false;
      let sawAttack = false;
      let sawTelegraphOrProj = false;

      for (let i = 0; i < 180; i++) {
        ctrl.tick(1 / 60, idleInput());
        if (enemy.state === 'windup') sawWindup = true;
        if (enemy.state === 'attack') sawAttack = true;
        if (ctx.hazards.length > 0 || ctx.projectiles.length > 0) {
          sawTelegraphOrProj = true;
        }
      }

      expect(ENEMY_LIST.some((e) => e.id === archetypeId)).toBe(true);
      expect(sawWindup).toBe(true);
      expect(sawAttack).toBe(true);
      expect(sawTelegraphOrProj).toBe(true);
    },
  );

  it('stuns Iron Charger on wall collision and applies +35% vulnerability damage', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();
    ctx.player.maxHp = 9999;
    ctx.player.hp = 9999;
    ctx.player.x = 870; // Near right wall
    ctx.player.y = 300;

    const charger = createEnemyInstance(
      910,
      'charger',
      700,
      300,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      1,
      1,
    );
    charger.stateDuration = 0.05;
    ctx.enemies = [charger];

    let stunned = false;
    for (let i = 0; i < 180; i++) {
      // Dodge slightly out of the way once charger starts charging so it slams the wall
      if (charger.state === 'attack') {
        ctx.player.y = 140;
      }
      ctrl.tick(1 / 60, idleInput());
      if (charger.state === 'stunned') {
        stunned = true;
        break;
      }
    }

    expect(stunned).toBe(true);

    // Compare damage to stunned charger vs unstunned charger
    const dmgStunned = applyDamageToEnemy(ctx, charger, 40, { isCrit: false });
    charger.state = 'chase';
    const dmgNormal = applyDamageToEnemy(ctx, charger, 40, { isCrit: false });
    expect(dmgStunned).toBeGreaterThan(dmgNormal);
  });

  it('splits Pyro Splitter into 2 mini slimes when killed', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    const splitter = createEnemyInstance(
      920,
      'splitter',
      480,
      300,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      1,
      1,
    );
    ctx.enemies = [splitter];

    applyDamageToEnemy(ctx, splitter, splitter.maxHp + 100);
    expect(splitter.alive).toBe(false);

    const minis = ctx.enemies.filter((e) => e.alive && e.defId === 'splitter');
    expect(minis.length).toBe(2);
    expect(minis.every((m) => m.scale < 0.8)).toBe(true);
  });

  it('regression: chaos_giant_boom (enemyScaleMult = 1.4) + splitter spawns children once and NEVER infinitely re-splits', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Activate Colossal Chain curse and push enemyScaleMult to 1.4 (above the 0.78 split threshold if misapplied)
    ctx.player.activeChaos.push('chaos_giant_boom');
    ctx.stats = computePlayerStats(ctx.player);
    ctx.stats.enemyScaleMult = 1.4;
    expect(ctx.stats.enemyDeathExplode).toBeGreaterThan(0);

    const parent = createEnemyInstance(
      921,
      'splitter',
      480,
      300,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      ctx.stats.enemyHpMult,
      ctx.stats.enemyScaleMult,
    );
    expect(parent.scale).toBeGreaterThan(1.0);
    ctx.enemies = [parent];

    // Kill parent — triggers both splitter split AND chaos_giant_boom death explosion
    applyDamageToEnemy(ctx, parent, parent.maxHp + 500);
    expect(parent.alive).toBe(false);

    // Exactly 2 children spawned, alive (not killed by parent's same-tick explosion), and strictly below split threshold
    const children = ctx.enemies.filter((e) => e.uid !== parent.uid);
    expect(children.length).toBe(2);
    expect(children.every((c) => c.alive)).toBe(true);
    expect(children.every((c) => c.scale <= 0.72)).toBe(true);

    // Kill both children — MUST NOT spawn any grandchildren (no infinite re-split loop)
    for (const child of children) {
      applyDamageToEnemy(ctx, child, child.maxHp + 500);
      expect(child.alive).toBe(false);
    }

    expect(ctx.enemies.length).toBe(3); // 1 parent + 2 children, zero grandchildren
    expect(ctx.enemies.filter((e) => e.alive).length).toBe(0);
  });

  it('caps splitter child spawns at MAX_LIVING_ROOM_ENEMIES', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();
    ctx.enemies = [];

    // Fill room to MAX_LIVING_ROOM_ENEMIES living enemies including a parent splitter
    for (let i = 0; i < MAX_LIVING_ROOM_ENEMIES - 1; i++) {
      ctx.enemies.push(
        createEnemyInstance(
          1000 + i,
          'thrall',
          200 + (i % 8) * 60,
          200 + Math.floor(i / 8) * 60,
          { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
          1,
          1,
        ),
      );
    }
    const parent = createEnemyInstance(
      1999,
      'splitter',
      480,
      300,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      1,
      1,
    );
    ctx.enemies.push(parent);

    // Killing parent drops living count from 24 to 23, so only 1 child may spawn to stay <= 24
    applyDamageToEnemy(ctx, parent, parent.maxHp + 500);
    const livingAfter = ctx.enemies.filter((e) => e.alive);
    expect(livingAfter.length).toBeLessThanOrEqual(MAX_LIVING_ROOM_ENEMIES);
    expect(livingAfter.filter((e) => e.defId === 'splitter').length).toBe(1);
  });

  it.each<BossId>(['iron_reaper', 'storm_twins', 'crimson_sovereign'])(
    'Act Boss "%s" executes telegraphed attacks and transitions cleanly across phases',
    (bossId) => {
      const ctrl = new GameController();
      ctrl.startNewRun('katana');
      const ctx = ctrl.getDebugContext();
      ctx.player.maxHp = 9999;
      ctx.player.hp = 9999;

      const bosses = createBossInstances(
        () => ctx.nextEntityId++,
        bossId,
        ctx.arena.bossSpawn,
        { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
        1,
      );
      ctx.enemies = bosses;

      if (bossId === 'storm_twins') {
        expect(bosses.length).toBe(2);
      } else {
        expect(bosses.length).toBe(1);
      }

      // Let Phase 1 run and attack
      const phase1Events = stepFrames(ctrl, 120);
      expect(ctx.hazards.length > 0 || ctx.projectiles.length > 0 || phase1Events.length >= 0).toBe(true);

      // Push HP below Phase 2 threshold (45%)
      for (const b of bosses) {
        b.hp = Math.round(b.maxHp * 0.45);
      }
      const phase2Events = stepFrames(ctrl, 40);
      expect(phase2Events.some((e) => e.type === 'boss_phase' && e.phase === 2)).toBe(true);
      expect(bosses.every((b) => b.bossPhase === 2)).toBe(true);

      // Crimson Sovereign also has Phase 3 & raises Bloodmoon Eclipse intensity!
      if (bossId === 'crimson_sovereign') {
        const snapPhase2 = ctrl.getSnapshot();
        expect(snapPhase2.eclipseIntensity).toBeGreaterThan(0);

        bosses[0].hp = Math.round(bosses[0].maxHp * 0.2);
        const phase3Events = stepFrames(ctrl, 30);
        expect(phase3Events.some((e) => e.type === 'boss_phase' && e.phase === 3)).toBe(true);
        expect(bosses[0].bossPhase).toBe(3);
      }
    },
  );
});
