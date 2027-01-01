import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { getBossDef, getEndlessScaling } from '../src/data/enemies';
import { getArenaLayout } from '../src/data/arenas';
import { BOSS_ROOM, CHAMPION_ROOM, CHAMPIONS, planRoom, RITUAL_PILLARS, ROOMS_PER_ACT } from '../src/data/rooms';
import { applyMoonTier, bossHpFactor, computeAshReward, MAX_MOON_TIER } from '../src/data/upgrades';
import { applyDamageToEnemy } from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import { clearAllStorage } from '../src/engine/storage';
import { CombatEvent, InputState, WeaponId } from '../src/types';
import { CombatEffects } from '../src/render3d/effects';
import { weaponGeometry } from '../src/render3d/hero';
import { chainTitle, KillChain, KillFx } from '../src/render3d/killFx';

const idle: InputState = { moveX: 0, moveY: 0, aimX: 900, aimY: 300, attackHeld: false, attackJustPressed: false, dashJustPressed: false, burrowHeld: false, burrowJustPressed: false, ultJustPressed: false };
type Inner = { layoutSeed: number; enterRoom(a: number, r: number, save: boolean): void };
function enter(act: 1 | 2 | 3, room: number, seed = 7) {
  const ctrl = new GameController();
  ctrl.startNewRun('katana');
  const inner = ctrl as unknown as Inner;
  inner.layoutSeed = seed;
  inner.enterRoom(act, room, false);
  ctrl.getDebugContext().player.iframeTimer = 9999;
  return ctrl;
}

beforeEach(() => clearAllStorage());
afterEach(() => vi.restoreAllMocks());

describe('a longer run', () => {
  it('has seven rooms an act and never repeats an arena within one', () => {
    expect(BOSS_ROOM).toBe(7);
    for (const act of [1, 2, 3] as const) {
      const ids = Array.from({ length: ROOMS_PER_ACT }, (_, i) => getArenaLayout(act, i + 1, 11).id);
      expect(new Set(ids).size).toBe(ROOMS_PER_ACT);
    }
  });

  it('enemies grow with every room, as the hero does', () => {
    let last = 0;
    for (const act of [1, 2, 3] as const) for (let room = 1; room <= BOSS_ROOM; room++) {
      const s = getEndlessScaling(act, 0, room);
      expect(s.hpMult).toBeGreaterThan(last);
      last = s.hpMult;
    }
    expect(last).toBeGreaterThan(20);
    expect(getEndlessScaling(1, 1, 1).hpMult).toBeGreaterThan(getEndlessScaling(1, 0, 1).hpMult);
  });

  it('the champion is a marked elite that calls for help and leaves an open chest', () => {
    const ctrl = enter(1, CHAMPION_ROOM);
    const ctx = ctrl.getDebugContext();
    const uid = ctrl.getSnapshot().objective.targetUid;
    const champ = ctx.enemies.find((e) => e.uid === uid)!;
    expect(champ.defId).toBe(CHAMPIONS[1].defId);
    const before = ctx.enemies.length;
    champ.hp = champ.maxHp * 0.5;
    ctrl.tick(1 / 60, idle);
    expect(ctx.enemies.length).toBeGreaterThan(before);
    for (let i = 0; i < 400 && !ctrl.getUIState().roomCleared; i++) {
      for (const e of ctx.enemies.slice()) applyDamageToEnemy(ctx, e, 1e7, { ignoreGuard: true });
      ctx.hitstopTimer = 0;
      ctrl.tick(1 / 60, idle);
    }
    expect(ctrl.getUIState().roomCleared).toBe(true);
    expect(ctrl.getSnapshot().chest?.state).toBe('won');
  });

  it('a ritual ends when its pillars fall, not when the crowd does', () => {
    let seed = 1;
    while (planRoom(1, 3, seed, 0).objective !== 'ritual') seed++;
    const ctrl = enter(1, 3, seed);
    const ctx = ctrl.getDebugContext();
    expect(ctrl.getSnapshot().objective.left).toBe(RITUAL_PILLARS);
    for (let i = 0; i < 600 && !ctrl.getUIState().roomCleared; i++) {
      const pillar = ctx.enemies.find((e) => e.defId === 'obelisk');
      if (pillar) applyDamageToEnemy(ctx, pillar, 1e7, { ignoreGuard: true });
      ctx.hitstopTimer = 0;
      ctrl.tick(1 / 60, idle);
    }
    expect(ctrl.getUIState().roomCleared).toBe(true);
  });
});

describe('the last boss', () => {
  it('bursts after the run is won instead of hanging in its hitstop', () => {
    const ctrl = enter(3, BOSS_ROOM);
    const ctx = ctrl.getDebugContext();
    for (let i = 0; i < 400 && ctrl.getUIState().phase !== 'victory'; i++) {
      for (const e of ctx.enemies.slice()) applyDamageToEnemy(ctx, e, 1e7, { ignoreGuard: true });
      ctrl.tick(1 / 60, idle);
    }
    expect(ctrl.getUIState().phase).toBe('victory');
    expect(ctrl.getSnapshot().hitstopTimer).toBe(0);
    expect(ctrl.getSnapshot().timeScale).toBeGreaterThan(0.5);
  });
});

describe('moon tiers', () => {
  it('stack one rule at a time and pay more ash', () => {
    const base = { hpMult: 1, damageMult: 1, speedMult: 1, eliteChanceBonus: 0 };
    expect(applyMoonTier({ ...base }, 0)).toMatchObject(base);
    const top = applyMoonTier({ ...base }, MAX_MOON_TIER);
    for (const k of ['hpMult', 'damageMult', 'speedMult', 'eliteChanceBonus'] as const) expect(top[k]).toBeGreaterThan(base[k]);
    expect(bossHpFactor(MAX_MOON_TIER)).toBeGreaterThan(bossHpFactor(MAX_MOON_TIER - 1));
    expect(computeAshReward(21, 200, true, 3)).toBeGreaterThan(computeAshReward(21, 200, true, 0));
    expect(getBossDef('crimson_sovereign').hp).toBeGreaterThan(getBossDef('iron_reaper').hp);
  });

  it('cannot be chosen before they are unlocked', () => {
    expect(new GameController().setMoonTier(4).moonTier).toBe(0);
  });
});

describe('kills', () => {
  const death = (freeze: boolean, opts: Parameters<typeof applyDamageToEnemy>[3]) => {
    const ctx = enter(1, 1).getDebugContext();
    const e = ctx.enemies[0];
    if (freeze) e.frozenTimer = 1;
    ctx.events.length = 0;
    applyDamageToEnemy(ctx, e, 1e6, opts);
    return ctx.events.find((ev): ev is Extract<CombatEvent, { type: 'enemy_die' }> => ev.type === 'enemy_die')!;
  };
  it('a blade cuts, an element leaves its mark, and ice always shatters', () => {
    expect(death(false, { canTriggerOnHit: true, angle: 1 })).toMatchObject({ style: 'steel', cut: true, angle: 1 });
    expect(death(false, { element: 'volt' })).toMatchObject({ style: 'volt', cut: false });
    expect(death(true, { element: 'ember', canTriggerOnHit: true })).toMatchObject({ style: 'frost', cut: false });
  });

  it('counts quick kills as a chain and forgets slow ones', () => {
    const c = new KillChain();
    expect([c.add(), c.add(), c.add()]).toEqual([1, 2, 3]);
    c.tick(2);
    expect(c.add()).toBe(1);
    expect([1, 2, 3, 7].map(chainTitle)).toEqual([null, '双斩', '三连斩', '无双 ×7']);
  });

  it('a massacre stays inside the pools, souls reach the hero, and everything ends', () => {
    const noise = new THREE.Texture();
    const kills = new KillFx(new CombatEffects(noise, 300), noise);
    for (let i = 0; i < 40; i++) kills.kill({ x: 100 + i * 15, y: 200, style: (['steel', 'ember', 'volt', 'frost', 'blood'] as const)[i % 5], angle: i, cut: i % 2 === 0, elite: i % 7 === 0, boss: i === 39, color: '#ff3355' });
    for (let t = 0; t < 4; t += 1 / 60) {
      kills.update(1 / 60, 480, 300);
      kills.root.traverse((o) => {
        const m = o as THREE.InstancedMesh;
        if (m.isInstancedMesh) expect(m.count).toBeLessThanOrEqual(m.instanceMatrix.count);
      });
    }
    expect(kills.busy).toBe(0);
    expect(kills.root.children.filter((o) => !(o as THREE.InstancedMesh).isInstancedMesh && o.visible)).toHaveLength(0);
    kills.dispose();
  });
});

describe('weapons', () => {
  // +Z is the side a swing leads with. Blades sweep back from their edge; the scythe hooks towards it.
  it('are held with the edge towards the blow', () => {
    const tip = (id: WeaponId) => {
      const p = weaponGeometry(id, 1).attributes.position;
      let best = 0;
      for (let i = 1; i < p.count; i++) if (p.getX(i) ** 2 + p.getZ(i) ** 2 > p.getX(best) ** 2 + p.getZ(best) ** 2) best = i;
      return p.getZ(best);
    };
    expect(tip('katana')).toBeLessThan(-0.05);
    expect(tip('daggers')).toBeLessThan(-0.05);
    expect(tip('scythe')).toBeGreaterThan(0.3);
  });
});
