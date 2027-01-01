import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import zlib from 'node:zlib';
import net from 'node:net';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { ARENA_LAYOUTS, getArenaLayout } from '../src/data/arenas';
import { ROOM_WAVE_TABLES } from '../src/data/enemies';
import { computeAshReward, godModeReduction, UPGRADES } from '../src/data/upgrades';
import { createEnemyInstance } from '../src/engine/ai';
import {
  applyDamageToEnemy,
  applyDamageToPlayer,
  CombatContext,
  resolveCircleRect,
  updateProjectiles,
} from '../src/engine/combat';
import { GameController } from '../src/engine/gameController';
import { clearAllStorage, createDefaultMeta, loadMeta, loadSavedRun, recordRunToMeta, saveMeta } from '../src/engine/storage';
import { EnemyArchetypeId, InputState, Projectile, RunRecord } from '../src/types';

const SCALING = { hpMult: 1, damageMult: 1, speedMult: 1, goldMult: 1, eliteChanceBonus: 0 };
const idle = (over: Partial<InputState> = {}): InputState => ({
  moveX: 0, moveY: 0, aimX: 480, aimY: 100,
  attackHeld: false, attackJustPressed: false, dashJustPressed: false,
  burrowHeld: false, burrowJustPressed: false, ultJustPressed: false, ...over,
});
const spawnAt = (ctx: CombatContext, id: EnemyArchetypeId, x: number, y: number, hpMult = 1) => {
  const e = createEnemyInstance(ctx.nextEntityId++, id, x, y, SCALING, hpMult, 1);
  ctx.enemies.push(e);
  return e;
};
const bolt = (over: Partial<Projectile>): Projectile => ({
  id: 9000, owner: 'player', x: 300, y: 400, vx: 560, vy: 0, radius: 18, damage: 46, color: '#fff',
  parried: false, homing: false, piercing: true, bouncesLeft: 0, age: 0, maxAge: 0.78, ...over,
});
function start(weapon: 'katana' | 'daggers' | 'scythe' = 'katana') {
  const ctrl = new GameController();
  ctrl.startNewRun(weapon);
  const ctx = ctrl.getDebugContext();
  ctx.enemies = [];
  ctx.player.iframeTimer = 0; // skip room-entry protection
  return { ctrl, ctx };
}
function clearRoom(ctrl: GameController) {
  for (let i = 0; i < 60 && !ctrl.getUIState().roomCleared && ctrl.getUIState().phase === 'playing'; i++) {
    const ctx = ctrl.getDebugContext();
    for (const e of ctx.enemies.slice()) applyDamageToEnemy(ctx, e, 1e6, { ignoreGuard: true });
    ctx.hitstopTimer = 0;
    const siege = ctrl.getSnapshot().objective;
    if (siege.kind === 'survive') siege.timeLeft = 0.001;
    ctrl.tick(1 / 60, idle());
  }
}

beforeEach(() => clearAllStorage());

describe('combat regressions', () => {
  it.each([60, 144, 240])('piercing wave hits each enemy once at %i Hz', (hz) => {
    const { ctx } = start();
    const target = spawnAt(ctx, 'crusher', 380, 400, 50);
    const before = target.hp;
    ctx.projectiles = [bolt({})];
    for (let i = 0; i < hz * 0.6; i++) updateProjectiles(ctx, 1 / hz);
    expect(before - target.hp).toBe(46);
  });

  it('burrow eruption multiplies damage when it spends a guaranteed crit', () => {
    const run = (crit: boolean) => {
      const { ctrl, ctx } = start('scythe');
      const target = spawnAt(ctx, 'crusher', ctx.player.x + 40, ctx.player.y, 50);
      target.state = 'stunned';
      target.stateDuration = 99;
      if (crit) ctx.player.guaranteedCritTimer = 5;
      const before = target.hp;
      for (let i = 0; i < 60; i++) ctrl.tick(1 / 60, idle({ burrowJustPressed: i === 0, burrowHeld: i < 12, aimX: target.x, aimY: target.y }));
      return before - target.hp;
    };
    expect(run(true) / run(false)).toBeGreaterThan(2.3);
  });

  it('i-frames from being hit never grant a perfect dodge', () => {
    const { ctx } = start();
    expect(applyDamageToPlayer(ctx, 10)).toBe(true);
    ctx.projectiles = [bolt({ owner: 'enemy', piercing: false, x: ctx.player.x, y: ctx.player.y, vx: 1 })];
    updateProjectiles(ctx, 1 / 60);
    applyDamageToPlayer(ctx, 10);
    expect(ctx.telemetry.perfectDodges).toBe(0);
    expect(ctx.bulletTimeTimer).toBe(0);
  });
});

describe('saves and run records', () => {
  it('quitting after a clear keeps the room cleared with the same doors', () => {
    const { ctrl } = start();
    clearRoom(ctrl);
    const ui = ctrl.getUIState();
    expect(ui.roomCleared).toBe(true);
    ctrl.togglePause();
    ctrl.returnToTitle();

    const next = new GameController();
    const resumed = next.resumeSavedRun()!;
    expect(resumed.roomCleared).toBe(true);
    expect(resumed.doors.map((d) => d.rewardType)).toEqual(ui.doors.map((d) => d.rewardType));
    expect(next.getDebugContext().enemies).toHaveLength(0);
    for (let i = 0; i < 30; i++) next.tick(1 / 60, idle());
    expect(next.getUIState().telemetry.roomsCleared).toBe(ui.telemetry.roomsCleared);
  });

  it('quitting mid-fight restarts the room without keeping gold earned in it', () => {
    const { ctrl, ctx } = start();
    ctx.player.gold = 999;
    ctx.telemetry.score = 5000;
    ctrl.togglePause();
    expect(loadSavedRun()?.gold).toBe(0);
    expect(loadSavedRun()?.telemetry.score).toBe(0);
  });

  it('continuing into Endless updates the same record instead of double counting', () => {
    const base: RunRecord = {
      id: 'r1', timestamp: 1, weaponId: 'katana', victory: true, endlessLoop: 0, actReached: 3, roomReached: 12,
      score: 1000, peakStyle: 'S', parries: 10, perfectDodges: 5, kills: 100, durationSec: 60, ashEarned: 120,
    };
    let meta = recordRunToMeta(createDefaultMeta(), base);
    meta = recordRunToMeta(meta, { ...base, victory: false, endlessLoop: 1, kills: 130, parries: 12, ashEarned: 150 });
    expect(meta).toMatchObject({ totalRuns: 1, victories: 1, totalKills: 130, totalParries: 12, totalPerfectDodges: 5, ash: 150 });
    expect(meta.runHistory).toHaveLength(1);
    expect(meta.runHistory[0].victory).toBe(true);
  });
});

describe('meta progression and assists', () => {
  it('buys upgrades, refuses unaffordable ones, and applies them to the next run', () => {
    saveMeta({ ...createDefaultMeta(), ash: 60 });
    const ctrl = new GameController();
    ctrl.buyUpgrade('vigor');
    ctrl.buyUpgrade('undying');
    ctrl.buyUpgrade('purse');
    expect(loadMeta()).toMatchObject({ ash: 5, upgrades: { vigor: 1, purse: 1 } });
    const plain = 110;
    const ui = ctrl.startNewRun('katana');
    expect(ui.player.maxHp).toBe(plain + 8);
    expect(ui.player.hp).toBe(plain + 8);
    expect(ui.player.gold).toBe(15);
    ctrl.buyUpgrade('vigor');
    expect(loadMeta().upgrades.vigor).toBe(1);
  });

  it('stops at the maximum rank', () => {
    saveMeta({ ...createDefaultMeta(), ash: 99999 });
    const ctrl = new GameController();
    for (const u of UPGRADES) for (let i = 0; i < 9; i++) ctrl.buyUpgrade(u.id);
    for (const u of UPGRADES) expect(loadMeta().upgrades[u.id]).toBe(u.costs.length);
  });

  it('revives once, then a second death ends the run and pays ash', () => {
    saveMeta({ ...createDefaultMeta(), upgrades: { undying: 1 } });
    const { ctrl, ctx } = start();
    spawnAt(ctx, 'crusher', 200, 200, 50);
    ctx.telemetry.roomsCleared = 3;
    applyDamageToPlayer(ctx, 9999);
    ctx.hitstopTimer = 0;
    ctrl.tick(1 / 60, idle());
    expect(ctrl.getUIState().phase).toBe('playing');
    expect(ctx.player.hp).toBeGreaterThan(0);
    ctx.player.iframeTimer = 0;
    applyDamageToPlayer(ctx, 9999);
    ctx.hitstopTimer = 0;
    ctrl.tick(1 / 60, idle());
    expect(ctrl.getUIState().phase).toBe('game_over');
    expect(ctrl.getUIState().lastAshEarned).toBe(computeAshReward(3, 0, false));
  });

  it('God Mode reduces damage more after each death, up to 60%', () => {
    expect(godModeReduction(0)).toBeCloseTo(0.2);
    expect(godModeReduction(5)).toBeCloseTo(0.3);
    expect(godModeReduction(500)).toBeCloseTo(0.6);
    const { ctrl, ctx } = start();
    ctrl.updateSettings({ godMode: true });
    applyDamageToPlayer(ctx, 50);
    expect(ctx.telemetry.damageTaken).toBe(40);
  });
});

describe('new enemies and rooms', () => {
  it('wardens block the front, but not the back, a stun, or an ultimate', () => {
    const { ctx } = start();
    const hit = (angle: number, state: 'chase' | 'stunned', ignoreGuard = false) => {
      const w = spawnAt(ctx, 'warden', 480, 300, 50);
      w.facing = Math.PI / 2; // facing the player below
      w.state = state;
      return applyDamageToEnemy(ctx, w, 100, { angle, ignoreGuard });
    };
    expect(hit(-Math.PI / 2, 'chase')).toBe(20);
    expect(hit(Math.PI / 2, 'chase')).toBe(100);
    expect(hit(-Math.PI / 2, 'stunned')).toBe(100);
    expect(hit(-Math.PI / 2, 'chase', true)).toBe(100);
  });

  it.each<[EnemyArchetypeId, number]>([['bomber', 3], ['warden', 1], ['wraith', 1]])(
    '%s telegraphs %i zone(s) before it can deal damage', (id, zones) => {
      const { ctrl, ctx } = start();
      const e = spawnAt(ctx, id, 480, ctx.player.y - 120);
      e.facing = Math.PI / 2;
      let seen = 0;
      for (let i = 0; i < 240 && seen === 0; i++) {
        ctrl.tick(1 / 60, idle());
        seen = ctx.hazards.length;
      }
      expect(seen).toBe(zones);
      expect(ctx.hazards.every((h) => h.telegraphDuration >= 0.6)).toBe(true);
      expect(ctx.telemetry.damageTaken).toBe(0);
      for (let i = 0; i < 180; i++) ctrl.tick(1 / 60, idle());
      expect(ctx.telemetry.damageTaken).toBeGreaterThan(0);
    });

  it('introduces one new enemy per act', () => {
    const inAct = (act: number) => new Set(ROOM_WAVE_TABLES.filter((t) => t.act === act).flatMap((t) => t.waves.flat().map((w) => w.defId)));
    expect(inAct(1).has('bomber')).toBe(true);
    expect(inAct(1).has('warden')).toBe(false);
    expect(inAct(2).has('warden')).toBe(true);
    expect(inAct(3).has('wraith')).toBe(true);
  });

  it('every layout keeps spawns and both door lanes free of pillars', () => {
    for (const l of ARENA_LAYOUTS) {
      const doors = [l.doors.left, l.doors.right].map((d) => ({ x: d.x + d.width / 2, y: 100 }));
      for (const pt of [l.playerSpawn, ...doors]) {
        for (const p of l.pillars) expect(resolveCircleRect(pt.x, pt.y, 18, p).hit, `${l.id} ${JSON.stringify(pt)}`).toBe(false);
      }
    }
  });

  it('a seed gives three distinct, stable rooms per act', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed < 60; seed++) {
      for (const act of [1, 2, 3] as const) {
        const ids = [1, 2, 3].map((r) => getArenaLayout(act, r, seed).id);
        expect(new Set(ids).size).toBe(3);
        expect(ids).toEqual([1, 2, 3].map((r) => getArenaLayout(act, r, seed).id));
        ids.forEach((id) => seen.add(id));
      }
    }
    expect(seen.size).toBe(ARENA_LAYOUTS.length - 1);
  });
});

describe('production server', () => {
  it('compresses text files when the browser accepts it', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-server-'));
    const page = '<!doctype html>' + 'blood moon '.repeat(500);
    fs.mkdirSync(path.join(root, 'dist'));
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), page);
    fs.copyFileSync(path.resolve('server.js'), path.join(root, 'server.mjs'));
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, [path.join(root, 'server.mjs')], { env: { ...process.env, PORT: String(port) } });
    try {
      await new Promise<void>((res) => child.stdout.once('data', () => res()));
      const get = (accept: string, method = 'GET') => new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((res, rej) => {
        http.request({ port, host: '127.0.0.1', path: '/', method, headers: { 'Accept-Encoding': accept } }, (msg) => {
          const parts: Buffer[] = [];
          msg.on('data', (d: Buffer) => parts.push(d)).on('end', () => res({ headers: msg.headers, body: Buffer.concat(parts) }));
        }).on('error', rej).end();
      });
      const br = await get('gzip, deflate, br');
      expect(br.headers['content-encoding']).toBe('br');
      expect(br.headers.vary).toBe('Accept-Encoding');
      expect(br.body.length).toBeLessThan(page.length / 5);
      expect(zlib.brotliDecompressSync(br.body).toString()).toBe(page);
      const gz = await get('gzip, br;q=0');
      expect(gz.headers['content-encoding']).toBe('gzip');
      expect(zlib.gunzipSync(gz.body).toString()).toBe(page);
      const plain = await get('identity');
      expect(plain.headers['content-encoding']).toBeUndefined();
      expect(plain.body.toString()).toBe(page);
      expect((await get('br', 'HEAD')).body.length).toBe(0);
    } finally {
      child.kill();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('serves models with their own type, revalidates them and never answers with the page', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ember-server-'));
    fs.mkdirSync(path.join(root, 'dist', 'models'), { recursive: true });
    fs.writeFileSync(path.join(root, 'dist', 'index.html'), '<!doctype html>');
    fs.writeFileSync(path.join(root, 'dist', 'models', 'hero.glb'), 'glTF-one');
    fs.copyFileSync(path.resolve('server.js'), path.join(root, 'server.mjs'));
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, [path.join(root, 'server.mjs')], { env: { ...process.env, PORT: String(port) } });
    try {
      await new Promise<void>((res) => child.stdout.once('data', () => res()));
      const url = `http://127.0.0.1:${port}/models/`;
      const first = await fetch(`${url}hero.glb`);
      expect(first.headers.get('content-type')).toBe('model/gltf-binary');
      expect(first.headers.get('cache-control')).toBe('public, no-cache');
      expect(await first.text()).toBe('glTF-one');
      const tag = first.headers.get('etag')!;
      expect((await fetch(`${url}hero.glb`, { headers: { 'If-None-Match': tag } })).status).toBe(304);
      fs.writeFileSync(path.join(root, 'dist', 'models', 'hero.glb'), 'glTF-two');
      const swapped = await fetch(`${url}hero.glb`, { headers: { 'If-None-Match': tag } });
      expect([swapped.status, await swapped.text()]).toEqual([200, 'glTF-two']);
      expect((await fetch(`${url}missing.glb`)).status).toBe(404);
    } finally {
      child.kill();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('answers a malformed request path with 400 and keeps running', async () => {
    const port = 20000 + Math.floor(Math.random() * 20000);
    const child = spawn(process.execPath, [path.resolve('server.js')], { env: { ...process.env, PORT: String(port) } });
    try {
      await new Promise<void>((res) => child.stdout.once('data', () => res()));
      const raw = (target: string) => new Promise<string>((res, rej) => {
        const s = net.connect(port, '127.0.0.1', () => s.write(`GET ${target} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`));
        let out = '';
        s.on('data', (d) => (out += d)).on('end', () => res(out)).on('error', rej);
      });
      expect(await raw('//')).toContain('400');
      expect(await raw('/healthz')).toContain('200');
      expect(child.exitCode).toBeNull();
    } finally {
      child.kill();
    }
  });
});
