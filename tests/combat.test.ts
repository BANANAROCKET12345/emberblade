import { beforeEach, describe, expect, it } from 'vitest';
import { getWeaponDef } from '../src/data/weapons';
import { createEnemyInstance } from '../src/engine/ai';
import {
  addStylePoints,
  applyDamageToPlayer,
  penalizeStyleOnHit,
  resolveArenaPosition,
  updateStyleDecay,
} from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import { clearAllStorage } from '../src/engine/storage';
import { CombatEvent, InputState, PALETTE, WeaponId } from '../src/types';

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
  const collected: CombatEvent[] = [];
  for (let i = 0; i < frames; i++) {
    const res = ctrl.tick(dt, inputFn(i));
    collected.push(...res.events);
  }
  return collected;
}

describe('EMBERBLADE — Player Combat & Game-Feel', () => {
  beforeEach(() => {
    clearAllStorage();
  });

  it('moves smoothly and slides along arena walls and stone pillars without clipping', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();
    ctx.enemies = []; // isolate movement

    const startX = ctx.player.x;
    const startY = ctx.player.y;

    // Move right for 0.3s
    stepFrames(ctrl, 18, () => idleInput({ moveX: 1, moveY: 0 }));
    expect(ctx.player.x).toBeGreaterThan(startX + 40);
    expect(Math.abs(ctx.player.y - startY)).toBeLessThan(1);

    // Push into left wall — must clamp at wallThickness + radius
    stepFrames(ctrl, 180, () => idleInput({ moveX: -1, moveY: 0 }));
    const minX = ctx.arena.wallThickness + ctx.player.radius;
    expect(ctx.player.x).toBeGreaterThanOrEqual(minX - 0.01);

    // Test pillar collision directly with resolveArenaPosition
    const pillar = ctx.arena.pillars[0];
    expect(pillar).toBeDefined();
    const resolved = resolveArenaPosition(
      pillar.x + pillar.width * 0.5,
      pillar.y + pillar.height * 0.5,
      ctx.player.radius,
      ctx.arena,
    );
    expect(resolved.hitPillar).toBe(true);
    const insideX = resolved.x > pillar.x && resolved.x < pillar.x + pillar.width;
    const insideY = resolved.y > pillar.y && resolved.y < pillar.y + pillar.height;
    expect(insideX && insideY).toBe(false);
  });

  it.each<WeaponId>(['katana', 'daggers', 'scythe'])(
    'executes input-buffered 3-hit combo cleanly for weapon: %s',
    (weaponId) => {
      const ctrl = new GameController();
      ctrl.startNewRun(weaponId);
      const ctx = ctrl.getDebugContext();

      // Place a high-HP training dummy right in front of the player
      const dummy = createEnemyInstance(
        999,
        'crusher',
        ctx.player.x + 56,
        ctx.player.y,
        { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
        5,
        1,
      );
      dummy.state = 'stunned';
      dummy.stateDuration = 99;
      ctx.enemies = [dummy];
      const initialHp = dummy.hp;

      const slashSteps = new Set<number>();
      let hitCount = 0;

      // Spam buffered clicks across ~1.4s aiming right at the dummy
      for (let i = 0; i < 85; i++) {
        // Keep dummy within melee reach despite knockback
        dummy.x = ctx.player.x + 52;
        dummy.y = ctx.player.y;
        const press = i % 6 === 0;
        const res = ctrl.tick(
          1 / 60,
          idleInput({
            aimX: dummy.x,
            aimY: dummy.y,
            attackHeld: true,
            attackJustPressed: press,
          }),
        );
        for (const ev of res.events) {
          if (ev.type === 'slash') slashSteps.add(ev.comboStep);
          if (ev.type === 'hit' || ev.type === 'crit') hitCount++;
        }
      }

      // All 3 combo steps (0, 1, 2) must execute
      expect(slashSteps.has(0)).toBe(true);
      expect(slashSteps.has(1)).toBe(true);
      expect(slashSteps.has(2)).toBe(true);
      expect(hitCount).toBeGreaterThanOrEqual(3);
      expect(dummy.hp).toBeLessThan(initialHp);
    },
  );

  it('deflects enemy projectiles via Parry with 3x damage, reversed velocity, hitstop & Ult charge', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    // Put a target enemy to the right
    const target = createEnemyInstance(
      501,
      'acolyte',
      ctx.player.x + 180,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      1,
      1,
    );
    target.state = 'stunned';
    target.stateDuration = 10;
    ctx.enemies = [target];
    ctx.player.ultCharge = 0;

    const origSpeed = 240;
    const origDmg = 14;
    ctx.projectiles = [
      {
        id: 777,
        owner: 'enemy',
        x: ctx.player.x + 54,
        y: ctx.player.y,
        vx: -origSpeed,
        vy: 0,
        radius: 9,
        damage: origDmg,
        color: PALETTE.crimson,
        parried: false,
        homing: false,
        piercing: false,
        bouncesLeft: 0,
        age: 0,
        maxAge: 3,
      },
    ];

    // Slash right at incoming orb
    const events = stepFrames(ctrl, 12, (i) =>
      idleInput({
        aimX: ctx.player.x + 100,
        aimY: ctx.player.y,
        attackJustPressed: i === 0,
        attackHeld: i < 4,
      }),
    );

    const parryEvent = events.find((e) => e.type === 'parry');
    expect(parryEvent).toBeDefined();
    expect(ctx.telemetry.parries).toBeGreaterThanOrEqual(1);
    expect(ctx.player.ultCharge).toBeGreaterThanOrEqual(20);

    const deflected = ctx.projectiles.find((p) => p.owner === 'player' && p.parried);
    expect(deflected).toBeDefined();
    if (deflected) {
      expect(deflected.vx).toBeGreaterThan(origSpeed * 1.5); // reversed & ~2.2x faster
      expect(deflected.damage).toBeGreaterThanOrEqual(Math.round(origDmg * 2.9)); // 3x damage
    }

    // Advance until deflected orb hits the enemy
    const hpBefore = target.hp;
    stepFrames(ctrl, 40);
    expect(target.hp).toBeLessThan(hpBefore);
  });

  it('consumes Phantom Dash charge, grants I-frames, refills on cooldown, and cancels attack', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('daggers');
    const ctx = ctrl.getDebugContext();
    ctx.enemies = [];
    const weapon = getWeaponDef('daggers');
    expect(ctx.player.maxDashCharges).toBe(weapon.maxDashCharges);
    expect(ctx.player.dashCharges).toBe(3);

    const startX = ctx.player.x;
    // Start attack on frame 0, then cancel immediately into dash on frame 1
    const events = stepFrames(ctrl, 15, (i) =>
      idleInput({
        moveX: 1,
        moveY: 0,
        attackJustPressed: i === 0,
        dashJustPressed: i === 1,
      }),
    );

    expect(events.some((e) => e.type === 'dash')).toBe(true);
    expect(ctx.player.dashCharges).toBe(2);
    expect(ctx.player.x).toBeGreaterThan(startX + 100);

    // Trigger another dash and check I-frames immediately after
    ctrl.tick(1 / 60, idleInput({ moveX: -1, dashJustPressed: true }));
    expect(ctx.player.iframeTimer).toBeGreaterThan(0.15);

    // Wait out cooldown for charges to refill back to 3
    stepFrames(ctrl, 180);
    expect(ctx.player.dashCharges).toBe(3);
  });

  it('triggers Perfect Dodge bullet-time slow-mo, dash refund, and guaranteed crit', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();
    ctx.enemies = [];

    // Start dash to get active dash I-frames
    ctrl.tick(1 / 60, idleInput({ moveX: 1, dashJustPressed: true }));
    expect(ctx.player.dashCharges).toBe(1);
    expect(ctx.player.iframeTimer).toBeGreaterThan(0);

    // Attempt to hit player during dash I-frames
    const hpBefore = ctx.player.hp;
    const hitApplied = applyDamageToPlayer(ctx, 20, ctx.player.x + 20, ctx.player.y);
    expect(hitApplied).toBe(false);
    expect(ctx.player.hp).toBe(hpBefore);

    // Perfect Dodge effects
    expect(ctx.telemetry.perfectDodges).toBe(1);
    expect(ctx.bulletTimeTimer).toBeGreaterThan(0.2);
    expect(ctx.timeScale).toBeLessThan(0.5);
    expect(ctx.player.guaranteedCritTimer).toBeGreaterThan(1.0);
    expect(ctx.player.dashCharges).toBe(2); // refunded 1 charge!
    expect(ctx.events.some((e) => e.type === 'perfect_dodge')).toBe(true);

    // Next slash must be a guaranteed crit
    const dummy = createEnemyInstance(
      601,
      'crusher',
      ctx.player.x + 52,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      4,
      1,
    );
    dummy.state = 'stunned';
    dummy.stateDuration = 10;
    ctx.enemies = [dummy];
    ctx.player.dashTimer = 0;

    const events = stepFrames(ctrl, 25, (i) =>
      idleInput({
        aimX: dummy.x,
        aimY: dummy.y,
        attackJustPressed: i === 0,
      }),
    );
    expect(events.some((e) => e.type === 'crit')).toBe(true);
  });

  it('executes Burrow Strike (invulnerable underground + explosive AoE stun eruption)', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('scythe');
    const ctx = ctrl.getDebugContext();

    const target = createEnemyInstance(
      701,
      'thrall',
      ctx.player.x + 80,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      3,
      1,
    );
    target.state = 'idle';
    target.stateDuration = 10;
    ctx.enemies = [target];
    const hpBefore = target.hp;

    // Hold burrow to dive and move underground toward enemy
    const diveEvents = stepFrames(ctrl, 16, (i) =>
      idleInput({
        moveX: 1,
        burrowJustPressed: i === 0,
        burrowHeld: true,
      }),
    );
    expect(diveEvents.some((e) => e.type === 'burrow_dive')).toBe(true);
    expect(ctx.player.burrowState).toBe('underground');

    // Player is invulnerable while underground
    const playerHpBefore = ctx.player.hp;
    const dmgTaken = applyDamageToPlayer(ctx, 40, ctx.player.x, ctx.player.y);
    expect(dmgTaken).toBe(false);
    expect(ctx.player.hp).toBe(playerHpBefore);

    // Move right under the enemy and release burrow -> eruption!
    ctx.player.x = target.x - 10;
    ctx.player.y = target.y;
    const eruptEvents = stepFrames(ctrl, 6, () => idleInput({ burrowHeld: false }));
    expect(eruptEvents.some((e) => e.type === 'burrow_erupt')).toBe(true);
    expect(target.hp).toBeLessThan(hpBefore);
    expect(target.state).toBe('stunned');
    expect(ctx.telemetry.burrowHits).toBeGreaterThanOrEqual(1);
  });

  it('activates Bloodmoon Ultimate (Q) at 100% charge, damaging enemies and parrying projectiles', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    const enemy = createEnemyInstance(
      801,
      'crusher',
      ctx.player.x + 90,
      ctx.player.y,
      { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 },
      5,
      1,
    );
    enemy.state = 'stunned';
    enemy.stateDuration = 10;
    ctx.enemies = [enemy];

    ctx.projectiles = [
      {
        id: 802,
        owner: 'enemy',
        x: ctx.player.x + 70,
        y: ctx.player.y,
        vx: -180,
        vy: 0,
        radius: 8,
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

    // Cannot trigger below 100% charge
    ctx.player.ultCharge = 50;
    const blocked = ctrl.tick(1 / 60, idleInput({ ultJustPressed: true }));
    expect(blocked.events.some((e) => e.type === 'ultimate')).toBe(false);

    // Fill to 100% and press Q
    ctx.player.ultCharge = 100;
    const hpBefore = enemy.hp;
    const res = ctrl.tick(1 / 60, idleInput({ ultJustPressed: true }));
    expect(res.events.some((e) => e.type === 'ultimate')).toBe(true);
    expect(res.events.some((e) => e.type === 'parry')).toBe(true);
    expect(ctx.telemetry.parries).toBeGreaterThanOrEqual(1);
    expect(ctx.player.ultCharge).toBeLessThan(20);
    expect(enemy.hp).toBeLessThan(hpBefore - 80);
  });

  it('escalates Style Rank cleanly from D -> C -> B -> A -> S -> SSS, decays, and penalizes on hit', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const ctx = ctrl.getDebugContext();

    expect(ctx.style.rank).toBe('D');
    const seenRanks = new Set<string>([ctx.style.rank]);

    for (let i = 0; i < 20; i++) {
      addStylePoints(ctx.style, ctx.telemetry, 25, true);
      seenRanks.add(ctx.style.rank);
    }

    expect(seenRanks.has('D')).toBe(true);
    expect(seenRanks.has('C')).toBe(true);
    expect(seenRanks.has('B')).toBe(true);
    expect(seenRanks.has('A')).toBe(true);
    expect(seenRanks.has('S')).toBe(true);
    expect(seenRanks.has('SSS')).toBe(true);
    expect(ctx.telemetry.peakStyleRank).toBe('SSS');

    // Penalty on player hit drops score
    const scoreBeforeHit = ctx.style.score;
    penalizeStyleOnHit(ctx.style, ctx.telemetry);
    expect(ctx.style.score).toBeLessThan(scoreBeforeHit);

    // Decay over time when no combat occurs
    ctx.style.decayTimer = 0;
    const scoreBeforeDecay = ctx.style.score;
    updateStyleDecay(ctx.style, ctx.telemetry, 2.0);
    expect(ctx.style.score).toBeLessThan(scoreBeforeDecay);
  });
});
