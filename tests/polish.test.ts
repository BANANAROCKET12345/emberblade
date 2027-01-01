import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOONS, DUO_BOONS, SHOP_RELICS } from '../src/data/boons';
import { createEnemyInstance } from '../src/engine/ai';
import { applyDamageToEnemy, CombatContext, EXPOSED_TIME } from '../src/engine/combat';
import { computePlayerStats } from '../src/engine/boonSystem';
import { GameController } from '../src/engine/gameController';
import { clearAllStorage } from '../src/engine/storage';
import { slashRoll } from '../src/render3d/effects';
import { CombatEvent, ElementId, EnemyArchetypeId, InputState, WeaponId } from '../src/types';

const SCALING = { hpMult: 1, damageMult: 1, speedMult: 1, goldMult: 1, eliteChanceBonus: 0 };
const input = (over: Partial<InputState> = {}): InputState => ({
  moveX: 0, moveY: 0, aimX: 900, aimY: 300, attackHeld: false, attackJustPressed: false, dashJustPressed: false,
  burrowHeld: false, burrowJustPressed: false, ultJustPressed: false, ...over,
});
type Inner = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function arena(weapon: WeaponId = 'katana', boons: string[] = []) {
  const ctrl = new GameController();
  ctrl.startNewRun(weapon);
  (ctrl as unknown as Inner).roomCleared = true;
  const ctx = ctrl.getDebugContext();
  ctx.player.activeBoons.push(...boons.filter((id) => !id.startsWith('duo_')));
  ctx.player.activeDuos.push(...boons.filter((id) => id.startsWith('duo_')));
  ctx.arena = { ...ctx.arena, pillars: [] };
  ctx.enemies = [];
  ctx.player.x = 300;
  ctx.player.y = 300;
  ctx.player.iframeTimer = 999;
  ctrl.tick(1 / 60, input());
  return { ctrl, ctx };
}
function dummy(ctx: CombatContext, x: number, y: number, hp = 50_000, id: EnemyArchetypeId = 'thrall') {
  const e = createEnemyInstance(ctx.nextEntityId++, id, x, y, SCALING, 1, 1);
  Object.assign(e, { hp, maxHp: hp, elite: false, state: 'stunned', stateDuration: 999, shield: 0 });
  ctx.enemies.push(e);
  return e;
}
const tick = (ctrl: GameController, over: Partial<InputState> = {}) => ctrl.tick(1 / 60, input(over)).events;
function run(ctrl: GameController, seconds: number, over: Partial<InputState> = {}) {
  const events: CombatEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) events.push(...tick(ctrl, over));
  return events;
}
const of = <T extends CombatEvent['type']>(events: CombatEvent[], type: T) => events.filter((e): e is Extract<CombatEvent, { type: T }> => e.type === type);

beforeEach(() => clearAllStorage());
afterEach(() => vi.restoreAllMocks());

describe('dash strike and cancels', () => {
  it.each<WeaponId>(['katana', 'daggers', 'scythe'])('%s: a press early in the dash is never lost', (weapon) => {
    const { ctrl, ctx } = arena(weapon);
    const events = tick(ctrl, { dashJustPressed: true, moveX: 1 });
    // Pressed on the very next frame, long before the old 130 ms buffer would have reached the end
    events.push(...tick(ctrl, { attackJustPressed: true, moveX: 1 }), ...run(ctrl, 0.4, { moveX: 1 }));
    const slashes = of(events, 'slash');
    expect(slashes[0]?.dashStrike).toBe(true);
    expect(slashes).toHaveLength(1);
    expect(ctx.player.x).toBeGreaterThan(330);
  });

  it('turns an attack right after the dash into a dash strike, but not a later one', () => {
    const late = arena();
    tick(late.ctrl, { dashJustPressed: true, moveX: 1 });
    run(late.ctrl, 0.6);
    const events = [...tick(late.ctrl, { attackJustPressed: true }), ...run(late.ctrl, 0.3)];
    expect(of(events, 'slash')[0].dashStrike).toBeFalsy();
  });

  it('dashes out of the ground at any time and pays for the burrow', () => {
    const { ctrl, ctx } = arena();
    tick(ctrl, { burrowJustPressed: true, burrowHeld: true });
    run(ctrl, 0.25, { burrowHeld: true });
    expect(ctx.player.burrowState).toBe('underground');
    tick(ctrl, { burrowHeld: true, dashJustPressed: true, moveX: 1 });
    expect(ctx.player.burrowState).toBe('none');
    expect(ctx.player.dashTimer).toBeGreaterThan(0);
    expect(ctx.player.burrowCooldown).toBeGreaterThan(0);
  });
});

describe('shields, poise and burn', () => {
  it('burn eats the shield before the health', () => {
    const { ctrl, ctx } = arena();
    const e = dummy(ctx, 700, 300);
    Object.assign(e, { shield: 400, maxShield: 400, burnStacks: 4, burnTimer: 3, burnTickTimer: 0 });
    run(ctrl, 1);
    expect(e.shield).toBeLessThan(400);
    expect(e.hp).toBe(e.maxHp);
  });

  it('breaking a shield stops time, announces itself and opens the enemy up', () => {
    const { ctrl, ctx } = arena();
    const e = dummy(ctx, 420, 300);
    Object.assign(e, { elite: true, shield: 30, maxShield: 30, state: 'windup' });
    applyDamageToEnemy(ctx, e, 30, { ignoreGuard: true });
    expect(of(ctx.events, 'shield_break')).toHaveLength(1);
    expect(ctx.hitstopTimer).toBeGreaterThanOrEqual(0.09);
    expect(e).toMatchObject({ shield: 0, state: 'stunned', exposedTimer: EXPOSED_TIME });
    const before = e.hp;
    applyDamageToEnemy(ctx, e, 100, { ignoreGuard: true });
    expect(before - e.hp).toBeCloseTo(130, 0);
    ctx.hitstopTimer = 0;
    run(ctrl, EXPOSED_TIME + 0.2);
    expect(e.exposedTimer).toBe(0);
  });

  it('a heavy blow interrupts light enemies only, and not twice in a row', () => {
    const { ctx } = arena();
    const light = dummy(ctx, 420, 300);
    const heavy = dummy(ctx, 420, 360, 50_000, 'warden');
    for (const e of [light, heavy]) {
      e.state = 'windup';
      applyDamageToEnemy(ctx, e, 10, { ignoreGuard: true });
      expect(e.state).toBe('windup');
      applyDamageToEnemy(ctx, e, 10, { ignoreGuard: true, stagger: true });
    }
    expect(light.state).toBe('stunned');
    expect(heavy.state).toBe('windup');
    light.state = 'windup';
    applyDamageToEnemy(ctx, light, 10, { ignoreGuard: true, stagger: true });
    expect(light.state).toBe('windup');
  });
});

describe('three Bloodmoon arts', () => {
  const perform = (weapon: WeaponId) => {
    const { ctrl, ctx } = arena(weapon);
    const foes = [[60, 0], [-50, 40], [150, 30]].map(([x, y]) => dummy(ctx, 300 + x, 300 + y));
    const start = foes.map((e) => Math.hypot(e.x - 300, e.y - 300));
    ctx.player.ultCharge = ctx.player.maxUltCharge;
    const events = tick(ctrl, { ultJustPressed: true });
    let pulled = 0;
    let fastest = 0;
    for (let i = 0; i < 170; i++) {
      events.push(...tick(ctrl, { moveX: i % 2 ? 1 : -1 }));
      if (!of(events, 'ult_strike').length) pulled = Math.max(pulled, start[2] - Math.hypot(foes[2].x - ctx.player.x, foes[2].y - ctx.player.y));
      if (ctx.ultimate) fastest = Math.max(fastest, Math.abs(ctx.player.vx));
    }
    return { strikes: of(events, 'ult_strike'), hurt: foes.map((e) => e.maxHp - e.hp), pulled, fastest, ctx };
  };

  it('katana: a flurry that ends in one wide cut', () => {
    const r = perform('katana');
    expect(r.strikes.filter((s) => !s.final)).toHaveLength(6);
    expect(r.strikes.filter((s) => s.final)).toHaveLength(1);
    expect(new Set(r.strikes.map((s) => Math.round(s.x))).size).toBeGreaterThan(2);
  });
  it('daggers: a storm of small cuts while running faster', () => {
    const r = perform('daggers');
    expect(r.strikes.length).toBeGreaterThanOrEqual(11);
    expect(r.fastest).toBeGreaterThan(r.ctx.stats.moveSpeed * 1.4);
  });
  it('scythe: drags the crowd in, then lands a single blow', () => {
    const r = perform('scythe');
    expect(r.pulled).toBeGreaterThan(40);
    expect(r.strikes).toHaveLength(1);
    expect(Math.min(...r.hurt)).toBeGreaterThan(100);
  });
  it('all of them end and hurt everyone in reach', () => {
    for (const w of ['katana', 'daggers', 'scythe'] as const) {
      const r = perform(w);
      expect(r.ctx.ultimate).toBeNull();
      expect(Math.min(...r.hurt)).toBeGreaterThan(0);
    }
  });
});

describe('builds', () => {
  it('has a duo for every pair of the four elements', () => {
    const order: ElementId[] = ['ember', 'volt', 'frost', 'blood'];
    const pairs = new Set(DUO_BOONS.map((d) => d.elements.slice().sort().join('+')));
    for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) expect(pairs).toContain([order[i], order[j]].sort().join('+'));
    expect(pairs.size).toBe(6);
  });

  it('boiling blood: a burning body bursts when its bleeding does', () => {
    const { ctx } = arena('katana', ['duo_boiling_blood']);
    expect(ctx.stats.boilingBloodDamage).toBeGreaterThan(0);
    const e = dummy(ctx, 400, 300);
    Object.assign(e, { burnStacks: 2, burnTimer: 3 });
    for (let i = 0; i < 8; i++) applyDamageToEnemy(ctx, e, 5, { canTriggerOnHit: true, ignoreGuard: true });
    expect(of(ctx.events, 'explosion').length).toBeGreaterThan(0);
  });

  it('superconductor: lightning freezes what is chilled', () => {
    const { ctrl, ctx } = arena('daggers', ['duo_superconduct']);
    const e = dummy(ctx, 360, 300);
    e.chillTimer = 9;
    ctx.player.ultCharge = ctx.player.maxUltCharge; // The dagger storm calls lightning by itself
    const events = [...tick(ctrl, { ultJustPressed: true }), ...run(ctrl, 1)];
    expect(of(events, 'frost_shatter').length).toBeGreaterThan(0);
  });

  it('crimson ice: a chilled kill throws leeching crystals', () => {
    const { ctx } = arena('katana', ['duo_crimson_ice']);
    const e = dummy(ctx, 400, 300, 10);
    e.chillTimer = 3;
    applyDamageToEnemy(ctx, e, 50, { ignoreGuard: true });
    expect(ctx.stats.bloodCrystals).toBe(4);
    expect(ctx.projectiles.filter((p) => p.owner === 'player' && p.leech)).toHaveLength(4);
  });

  it('red whirl widens the weapons that already spin', () => {
    const widest = (boons: string[]) => {
      const { ctrl } = arena('scythe', boons);
      let range = 0;
      for (let i = 0; i < 150; i++) {
        const snap = ctrl.tick(1 / 60, input({ attackHeld: true })).snapshot;
        for (const a of snap.slashArcs) range = Math.max(range, a.range);
      }
      return range;
    };
    expect(widest(['blood_red_whirl'])).toBeGreaterThan(widest([]) * 1.15);
  });

  it('the forged crescent flies as a sword wave', () => {
    const { ctrl, ctx } = arena();
    ctx.player.weaponMods.push('forge_katana_iaido');
    let wave = false;
    for (let i = 0; i < 150; i++) wave ||= ctrl.tick(1 / 60, input({ attackHeld: true })).snapshot.projectiles.some((p) => p.wave);
    expect(wave).toBe(true);
  });

  it('every temper pushes harder', () => {
    const { ctx } = arena();
    ctx.player.weaponMods.push('forge_any_temper');
    expect(computePlayerStats(ctx.player).knockbackMult).toBeGreaterThan(1.3);
  });
});

describe('shop, altar and rerolls', () => {
  it('the ember heart raises maximum health for good', () => {
    const { ctrl, ctx } = arena();
    ctx.player.gold = 5000;
    const inner = ctrl as unknown as Inner;
    inner.openShop();
    const offer = ctrl.getUIState().shop!.offers.find((o) => o.name === '焦铁心核')!;
    const before = ctx.player.maxHp;
    ctrl.buyShopOffer(offer.offerId);
    expect(ctx.player.maxHp).toBe(before + 20);
    expect(inner.computeStats(ctx.player).maxHp).toBe(before + 20);
    expect(SHOP_RELICS.length).toBeGreaterThan(0);
  });

  it('the altar ward adds to shields from boons', () => {
    const ctrl = new GameController();
    ctrl.startNewRun('katana');
    const inner = ctrl as unknown as Inner;
    const player = ctrl.getDebugContext().player;
    const boon = BOONS.find((b) => computePlayerStats({ ...player, activeBoons: [b.id] }).roomStartShield > 0)!.id;
    const base = computePlayerStats({ ...player, activeBoons: [boon] }).roomStartShield;
    inner.meta.upgrades = { ...inner.meta.upgrades, ward: 1 };
    const both = inner.computeStats({ ...player, activeBoons: [boon] }).roomStartShield;
    const alone = inner.computeStats({ ...player, activeBoons: [] }).roomStartShield;
    expect(alone).toBeGreaterThan(0);
    expect(both).toBe(base + alone);
  });

  it('a rerolled chest reward still says where it came from', () => {
    const { ctrl, ctx } = arena();
    ctx.player.gold = 900;
    (ctrl as unknown as Inner).openBonusDraft();
    const before = ctrl.getUIState().draft!.subtitle;
    ctrl.rerollDraft();
    expect(ctrl.getUIState().draft!.subtitle).toBe(before);
  });
});

describe('slash ribbons', () => {
  it('tilt one way, then the other, and lie flat for a whirl', () => {
    const roll = (weaponId: WeaponId, comboStep: number, arcSpan = 2.4) => slashRoll({ weaponId, comboStep, arcSpan });
    for (const w of ['katana', 'daggers', 'scythe'] as const) expect(Math.sign(roll(w, 0))).toBe(-Math.sign(roll(w, 1)));
    expect(Math.abs(roll('scythe', 2, 6.2))).toBeLessThan(0.15);
    expect(roll('daggers', 0)).toBeGreaterThan(roll('scythe', 0));
  });
});
