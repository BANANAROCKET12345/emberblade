import { EnemyArchetypeId, RoomObjectiveKind, WaveSpawnEntry } from '../types';
import { getRoomWaveTable, ROOM_WAVE_TABLES } from './enemies';

export interface RoomPlan {
  objective: RoomObjectiveKind;
  waves: WaveSpawnEntry[][];
  /** Enemy types that may join a survival room while the timer runs. */
  pool: EnemyArchetypeId[];
}

/** Fights per act before its boss; the boss waits in the room after them. */
export const ROOMS_PER_ACT = 6;
export const BOSS_ROOM = ROOMS_PER_ACT + 1;
/** Halfway through the act a champion blocks the road. */
export const CHAMPION_ROOM = 4;
export const CHAMPIONS: Record<1 | 2 | 3, { defId: EnemyArchetypeId; hp: number }> = {
  1: { defId: 'crusher', hp: 2000 },
  2: { defId: 'warden', hp: 2600 },
  3: { defId: 'wraith', hp: 2900 },
};
export const RITUAL_PILLARS = 3;

export const SURVIVE_SECONDS = 32;
export const BOUNTY_SECONDS = 24;
/** Every kill in a survival room takes this much off the timer, so attacking beats hiding. */
export const SURVIVE_KILL_BONUS = 0.5;

export const OBJECTIVE_META: Record<RoomObjectiveKind, { name: string; brief: string; icon: string }> = {
  purge: { name: '肃清', brief: '击败所有敌人', icon: 'swords' },
  survive: { name: '血月围城', brief: '撑到月落，每次击杀都会加快月落', icon: 'hourglass' },
  bounty: { name: '悬赏猎杀', brief: '限时击杀被标记的目标，赢取重金', icon: 'target' },
  cursed: { name: '诅咒宝箱', brief: '肃清后可斩开宝箱：击败伏兵，多得一份神佑', icon: 'chest' },
  ritual: { name: '破阵', brief: '斩碎三座祭坛，敌人才会停止涌来', icon: 'eclipse' },
  champion: { name: '先锋', brief: '击败先锋，多得一份神佑', icon: 'skull' },
};

/** How much of a wave's budget one enemy uses. */
const COST: Record<EnemyArchetypeId, number> = {
  thrall: 1,
  acolyte: 1.1,
  splitter: 1.5,
  bomber: 1.5,
  wraith: 1.9,
  charger: 2,
  obelisk: 2,
  crusher: 2.9,
  warden: 2.9,
};
const HEAVY = new Set<EnemyArchetypeId>(['charger', 'obelisk', 'crusher', 'warden']);

export function seededRandom(...parts: number[]): () => number {
  let h = 0x9e3779b9;
  for (const p of parts) h = Math.imul(h ^ (p | 0), 0x85ebca6b) ^ (h >>> 13);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function mix<T>(list: readonly T[], rnd: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const entriesCost = (wave: WaveSpawnEntry[]): number => wave.reduce((sum, w) => sum + COST[w.defId] * w.count, 0);

function buildWave(pool: EnemyArchetypeId[], budget: number, rnd: () => number, eliteChance: number): WaveSpawnEntry[] {
  // A few types per wave read better than one of everything
  const types = mix(pool, rnd).slice(0, budget < 6 ? 2 : 3);
  if (types.every((t) => HEAVY.has(t))) types[types.length - 1] = pool.find((t) => !HEAVY.has(t)) ?? types[0];
  const counts = new Map<EnemyArchetypeId, number>();
  let left = budget;
  let heavy = 0;
  let total = 0;
  for (let guard = 0; guard < 40 && total < 8; guard++) {
    const t = types[guard % types.length];
    if (COST[t] > left + 0.4) {
      if (types.every((x) => COST[x] > left + 0.4)) break;
      continue;
    }
    if (HEAVY.has(t) && heavy >= 2) continue;
    if (HEAVY.has(t)) heavy += 1;
    counts.set(t, (counts.get(t) ?? 0) + 1);
    left -= COST[t];
    total += 1;
  }
  return [...counts].map(([defId, count]) => ({ defId, count, ...(eliteChance > 0 ? { eliteChance } : {}) }));
}

/** Every objective comes up once per act, in an order that changes from run to run. */
function objectiveFor(act: 1 | 2 | 3, room: number, seed: number, loop: number): RoomObjectiveKind {
  if (room === CHAMPION_ROOM) return 'champion';
  const slot = room < CHAMPION_ROOM ? room - 1 : room - 2;
  const kinds = mix<RoomObjectiveKind>(['survive', 'bounty', 'cursed', 'ritual'], seededRandom(seed, loop, act, 77));
  const purgeSlot = act === 1 && loop === 0 ? 0 : Math.floor(seededRandom(seed, loop, act, 78)() * (ROOMS_PER_ACT - 1));
  kinds.splice(purgeSlot, 0, 'purge');
  return kinds[slot];
}

/**
 * Builds one combat room from the run seed. The same seed always gives the same room, so a resumed
 * run meets the fight it left. Seed 0 (saves from older versions) keeps the hand-written waves.
 */
export function planRoom(act: 1 | 2 | 3, roomInAct: number, seed: number, loop: number): RoomPlan {
  const room = Math.max(1, Math.min(ROOMS_PER_ACT, roomInAct));
  const table = getRoomWaveTable(act, Math.ceil(room / 2));
  const pool = [
    ...new Set(
      ROOM_WAVE_TABLES.filter((t) => t.act === act && (act > 1 || t.roomInAct <= table.roomInAct)).flatMap((t) =>
        t.waves.flat().map((w) => w.defId),
      ),
    ),
  ];
  // The opening room teaches the controls and stays the same every run
  if (seed === 0 || (act === 1 && room === 1 && loop === 0)) return { objective: 'purge', waves: table.waves, pool };

  const rnd = seededRandom(seed, loop, act, room);
  const objective = objectiveFor(act, room, seed, loop);
  const budget = table.waves.reduce((sum, w) => sum + entriesCost(w), 0) * (1.55 + 0.15 * act);
  const elite = Math.max(0, ...table.waves.flat().map((w) => w.eliteChance ?? 0)) * 0.6;

  if (objective === 'survive' || objective === 'ritual') return { objective, waves: [buildWave(pool, budget * 0.34, rnd, 0)], pool };
  if (objective === 'champion') {
    const light = mix(pool.filter((t) => !HEAVY.has(t)), rnd)[0] ?? 'thrall';
    return { objective, waves: [[{ defId: CHAMPIONS[act].defId, count: 1 }, { defId: light, count: 2 }]], pool };
  }
  // Bounty rooms carry a tough target, cursed rooms can add an ambush: their own waves are lighter
  const share = objective === 'purge' ? 1 : objective === 'bounty' ? 0.78 : 0.88;
  // More waves rather than tougher ones: the fight lasts without turning enemies into sponges
  const early = act === 1 && room < 3 && loop === 0;
  const waves = early ? [0.46, 0.54] : objective === 'purge' ? [0.3, 0.32, 0.34, 0.38] : [0.38, 0.41, 0.46];
  return { objective, waves: waves.map((w) => buildWave(pool, budget * share * w, rnd, elite)), pool };
}
