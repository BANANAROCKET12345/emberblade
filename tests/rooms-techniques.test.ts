import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOONS, CHAOS_CONTRACTS, DUO_BOONS, SHOP_RELICS } from '../src/data/boons';
import { DOOR_REWARD_META } from '../src/data/arenas';
import { getEnemyDef } from '../src/data/enemies';
import { OBJECTIVE_META, planRoom } from '../src/data/rooms';
import { UPGRADES } from '../src/data/upgrades';
import { WEAPON_MODS } from '../src/data/weapons';
import { createEnemyInstance } from '../src/engine/ai';
import { applyDamageToEnemy, comboTier, CombatContext, orbitBladePositions } from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import { clearAllStorage, loadSavedRun } from '../src/engine/storage';
import { ELEMENT_META, EnemyArchetypeId, InputState, RoomObjectiveKind } from '../src/types';
import { hasIcon } from '../src/ui/icons';

const SCALING = { hpMult: 1, damageMult: 1, speedMult: 1, goldMult: 1, eliteChanceBonus: 0 };
const input = (over: Partial<InputState> = {}): InputState => ({
  moveX: 0, moveY: 0, aimX: 900, aimY: 300, attackHeld: false, attackJustPressed: false, dashJustPressed: false,
  burrowHeld: false, burrowJustPressed: false, ultJustPressed: false, ...over,
});
const dummy = (ctx: CombatContext, x: number, y: number, hp = 5000, id: EnemyArchetypeId = 'thrall') => {
  const e = createEnemyInstance(ctx.nextEntityId++, id, x, y, SCALING, 1, 1);
  e.hp = e.maxHp = hp;
  e.state = 'stunned';
  e.stateDuration = 999;
  ctx.enemies.push(e);
  return e;
};
function arena(boons: string[] = []) {
  const ctrl = new GameController();
  ctrl.startNewRun('katana');
  // An empty room that counts as cleared, so no wave joins the experiment
  (ctrl as unknown as { roomCleared: boolean }).roomCleared = true;
  const ctx = ctrl.getDebugContext();
  ctx.player.activeBoons.push(...boons);
  ctx.arena = { ...ctx.arena, pillars: [] };
  ctx.enemies = [];
  ctx.player.x = 300;
  ctx.player.y = 300;
  ctx.player.iframeTimer = 999;
  return { ctrl, ctx };
}
const run = (ctrl: GameController, seconds: number, over: Partial<InputState> = {}) => {
  const events = [];
  for (let i = 0; i < seconds * 60; i++) events.push(...ctrl.tick(1 / 60, input(over)).events);
  return events;
};
/** Starts a run whose second room has the wanted objective. */
function roomWith(kind: RoomObjectiveKind) {
  for (let seed = 1; seed < 500; seed++) {
    if (planRoom(1, 2, seed, 0).objective !== kind) continue;
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const inner = ctrl as unknown as { layoutSeed: number; enterRoom(a: number, r: number, save: boolean): void };
    inner.layoutSeed = seed;
    inner.enterRoom(1, 2, true);
    ctrl.getDebugContext().player.iframeTimer = 9999;
    return ctrl;
  }
  throw new Error(`no seed gives ${kind}`);
}
const slay = (ctrl: GameController) => {
  const ctx = ctrl.getDebugContext();
  for (const e of ctx.enemies.slice()) applyDamageToEnemy(ctx, e, 1e6, { ignoreGuard: true });
  ctx.hitstopTimer = 0;
};
const purge = (ctrl: GameController) => {
  for (let i = 0; i < 60 && !ctrl.getUIState().roomCleared; i++) {
    slay(ctrl);
    ctrl.tick(1 / 60, input());
  }
};

beforeEach(() => clearAllStorage());
afterEach(() => vi.restoreAllMocks());

describe('room planner', () => {
  it('is repeatable for a seed, varied across seeds, and keeps the opening room fixed', () => {
    expect(planRoom(2, 2, 42, 0)).toEqual(planRoom(2, 2, 42, 0));
    const looks = new Set(Array.from({ length: 40 }, (_, i) => JSON.stringify(planRoom(2, 2, i + 1, 0).waves)));
    expect(looks.size).toBeGreaterThan(20);
    for (let s = 1; s < 30; s++) expect(planRoom(1, 1, s, 0)).toEqual(planRoom(1, 1, 0, 0));
  });

  it('never builds an empty or overcrowded wave, and gives every act one room of each kind', () => {
    for (let seed = 1; seed <= 300; seed++) {
      for (const act of [1, 2, 3] as const) {
        const kinds: string[] = [];
        for (const room of [1, 2, 3, 4, 5, 6]) {
          const plan = planRoom(act, room, seed, seed % 3);
          kinds.push(plan.objective);
          for (const wave of plan.waves) {
            const n = wave.reduce((a, w) => a + w.count, 0);
            expect(n).toBeGreaterThanOrEqual(2);
            expect(n).toBeLessThanOrEqual(8);
            const heavy = wave.filter((w) => getEnemyDef(w.defId).hp > 90).reduce((a, w) => a + w.count, 0);
            expect(heavy).toBeLessThanOrEqual(2);
          }
        }
        expect(kinds[3]).toBe('champion');
        expect([...kinds].sort()).toEqual(['bounty', 'champion', 'cursed', 'purge', 'ritual', 'survive']);
      }
    }
  });
});

describe('room objectives', () => {
  it('siege: killing everything does not end it, the timer does, and leftovers pay nothing', () => {
    const ctrl = roomWith('survive');
    const ctx = ctrl.getDebugContext();
    slay(ctrl);
    run(ctrl, 0.5);
    expect(ctrl.getUIState().roomCleared).toBe(false);
    expect(ctx.enemies.length).toBeGreaterThan(0);
    const before = ctrl.getSnapshot().objective.timeLeft;
    const kills = ctx.telemetry.kills;
    ctrl.getSnapshot().objective.timeLeft = 0.01;
    run(ctrl, 0.1);
    expect(before).toBeLessThan(32);
    expect(ctx.telemetry.kills).toBe(kills);
    expect(ctrl.getUIState().roomCleared).toBe(true);
    expect(ctrl.getUIState().doors).toHaveLength(2);
  });

  it('bounty: pays in full only inside the time limit', () => {
    const earn = (late: boolean) => {
      const ctrl = roomWith('bounty');
      const ctx = ctrl.getDebugContext();
      const o = ctrl.getSnapshot().objective;
      const target = ctx.enemies.find((e) => e.uid === o.targetUid)!;
      expect(target.bounty).toBe(true);
      if (late) {
        o.timeLeft = 0.01;
        run(ctrl, 0.1);
        expect(o.status).toBe('lost');
      }
      const gold = ctx.player.gold;
      applyDamageToEnemy(ctx, target, 1e6, { ignoreGuard: true });
      return ctx.player.gold - gold;
    };
    expect(earn(false)).toBeGreaterThan(earn(true) * 2);
  });

  it('cursed chest: opening is optional, shuts the doors, and pays a boon without leaving the room', () => {
    const ctrl = roomWith('cursed');
    const ctx = ctrl.getDebugContext();
    purge(ctrl);
    expect(ctrl.getUIState().chest).toBe('ready');
    const doors = ctrl.getUIState().doors.map((d) => d.rewardType);
    const cleared = ctx.telemetry.roomsCleared;
    const chest = ctrl.getSnapshot().chest!;
    ctx.player.x = chest.x - 40;
    ctx.player.y = chest.y;
    run(ctrl, 0.6, { attackHeld: true });
    expect(ctrl.getUIState().chest).toBe('ambush');
    expect(ctrl.getUIState().doors).toHaveLength(0);
    expect(ctx.enemies.length).toBeGreaterThanOrEqual(3);
    // Quitting now resumes at the entrance, so the chest cannot be farmed
    ctrl.saveProgress();
    expect(loadSavedRun()!.roomCleared).toBe(false);

    for (let i = 0; i < 20 && ctrl.getUIState().chest === 'ambush'; i++) {
      slay(ctrl); // splitters leave young behind
      ctrl.tick(1 / 60, input());
    }
    let ui = ctrl.getUIState();
    expect(ui.phase).toBe('draft');
    expect(loadSavedRun()!.chest).toBe('won');
    const resumed = new GameController();
    expect(resumed.resumeSavedRun()!.phase).toBe('draft');

    ui = ctrl.pickDraftOption(ui.draft!.options[0].id);
    expect(ui.phase).toBe('playing');
    expect(ui.roomInAct).toBe(2);
    expect(ui.chest).toBe('done');
    expect(ui.doors.map((d) => d.rewardType)).toEqual(doors);
    expect(ctx.telemetry.roomsCleared).toBe(cleared);
    ctx.player.x = chest.x - 40;
    run(ctrl, 0.6, { attackHeld: true });
    expect(ctrl.getUIState().chest).toBe('done');
  });
});

describe('techniques', () => {
  it('every elemental offer holds a move-changing boon until one is owned', () => {
    for (const element of ['ember', 'volt', 'frost', 'blood'] as const) {
      for (let i = 0; i < 8; i++) {
        const ctrl = new GameController();
        ctrl.startNewRun('katana');
        const ctx = ctrl.getDebugContext();
        purge(ctrl);
        ctx.doors[0].rewardType = element;
        expect(ctrl.chooseDoor('left').draft!.options.some((o) => o.technique)).toBe(true);
      }
    }
  });

  it('Flying Edge hits a target far beyond the blade and burns it', () => {
    const hurt = (boons: string[]) => {
      const { ctrl, ctx } = arena(boons);
      const far = dummy(ctx, 560, 300);
      run(ctrl, 0.8, { attackHeld: true });
      return { lost: 5000 - far.hp, burn: far.burnStacks };
    };
    expect(hurt([]).lost).toBe(0);
    const lit = hurt(['ember_flying_edge']);
    expect(lit.lost).toBeGreaterThan(10);
    expect(lit.burn).toBeGreaterThan(0);
  });

  it('Thunder Echo strikes beside the place the hero dashed from', () => {
    const { ctrl, ctx } = arena(['volt_thunder_echo']);
    ctrl.tick(1 / 60, input());
    const near = dummy(ctx, 230, 300);
    run(ctrl, 0.02, { dashJustPressed: true, moveX: 1 });
    run(ctrl, 0.4);
    expect(ctrl.getSnapshot().phantom).not.toBeNull();
    const hp = near.hp;
    run(ctrl, 0.5, { attackHeld: true });
    expect(near.hp).toBeLessThan(hp);
    run(ctrl, 3.2);
    expect(ctrl.getSnapshot().phantom).toBeNull();
  });

  it('Orbit Blades cut nearby enemies and destroy one bullet at a time', () => {
    const { ctrl, ctx } = arena(['frost_orbit_blades']);
    ctrl.tick(1 / 60, input());
    expect(orbitBladePositions(ctx)).toHaveLength(3);
    const near = dummy(ctx, 366, 300);
    run(ctrl, 1.5);
    expect(near.hp).toBeLessThan(5000);
    near.alive = false;
    const at = orbitBladePositions(ctx)[0];
    ctx.projectiles = [{ id: 1, owner: 'enemy', x: at.x, y: at.y, vx: 0, vy: 0, radius: 6, damage: 5, color: '#fff', parried: false, homing: false, piercing: false, bouncesLeft: 0, age: 0, maxAge: 5 }];
    const events = run(ctrl, 0.1);
    expect(events.some((e) => e.type === 'bullet_cut')).toBe(true);
    expect(ctx.projectiles).toHaveLength(0);
  });

  it.each(['ember_falling_star', 'volt_heaven_line', 'frost_ice_ridge', 'blood_red_whirl'])('%s adds damage to the third hit', (id) => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99); // no lucky crits in the comparison
    const total = (boons: string[]) => {
      const { ctrl, ctx } = arena(boons);
      const ahead = dummy(ctx, 418, 300);
      const behind = dummy(ctx, 240, 300);
      run(ctrl, 2.4, { attackHeld: true });
      run(ctrl, 0.6);
      return 10000 - ahead.hp - behind.hp;
    };
    expect(total([id])).toBeGreaterThan(total([]) + 15);
  });

  it('Bat Swarm hunts other enemies after a kill and heals', () => {
    const { ctrl, ctx } = arena(['blood_bat_swarm']);
    ctrl.tick(1 / 60, input());
    const victim = dummy(ctx, 500, 300, 10);
    const other = dummy(ctx, 620, 300);
    ctx.player.hp = 40;
    applyDamageToEnemy(ctx, victim, 100);
    ctx.pickups = [];
    run(ctrl, 1.5);
    expect(other.hp).toBeLessThan(5000);
    expect(ctx.player.hp).toBeGreaterThan(40);
  });

  it('knocking an enemy into a wall hurts and stuns it once', () => {
    const { ctrl, ctx } = arena();
    const e = dummy(ctx, 900, 300);
    e.hitKnockback = { x: 600, y: 0 };
    const slams = run(ctrl, 0.5).filter((ev) => ev.type === 'wall_slam');
    expect(slams).toHaveLength(1);
    expect(e.hp).toBeLessThan(5000);
  });

  it('combo tiers rise with the hit count', () => {
    expect([0, 11, 12, 30, 60, 500].map(comboTier)).toEqual([0, 0, 1, 2, 3, 3]);
  });
});

it('every icon the game data names exists', () => {
  const ids = [
    ...BOONS, ...DUO_BOONS, ...CHAOS_CONTRACTS, ...SHOP_RELICS, ...WEAPON_MODS, ...UPGRADES,
    ...Object.values(DOOR_REWARD_META), ...Object.values(ELEMENT_META), ...Object.values(OBJECTIVE_META),
  ].map((x) => x.icon);
  expect(ids.filter((id) => !hasIcon(id))).toEqual([]);
});
