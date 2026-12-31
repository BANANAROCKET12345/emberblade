import { EnemyArchetypeId, RoomObjectiveKind, WaveSpawnEntry } from '../types';
import { getRoomWaveTable, ROOM_WAVE_TABLES } from './enemies';

export interface RoomPlan {
  objective: RoomObjectiveKind;
  waves: WaveSpawnEntry[][];
  /** Enemy types that may join a survival room while the timer runs. */
  pool: EnemyArchetypeId[];
}

export const SURVIVE_SECONDS = 32;
export const BOUNTY_SECONDS = 24;
/** Every kill in a survival room takes this much off the timer, so attacking beats hiding. */
export const SURVIVE_KILL_BONUS = 0.5;

export const OBJECTIVE_META: Record<RoomObjectiveKind, { name: string; brief: string; icon: string }> = {
  purge: { name: '肃清', brief: '击败所有敌人', icon: 'swords' },
  survive: { name: '血月围城', brief: '撑到月落，每次击杀都会加快月落', icon: 'hourglass' },
  bounty: { name: '悬赏猎杀', brief: '限时击杀被标记的目标，赢取重金', icon: 'target' },
  cursed: { name: '诅咒宝箱', brief: '肃清后可斩开宝箱：击败伏兵，多得一份神佑', icon: 'chest' },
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

/** The special rooms of an act: two of its three fights ask for something other than a clean sweep. */
function objectiveFor(act: 1 | 2 | 3, room: number, seed: number, loop: number): RoomObjectiveKind {
  const kinds = mix<RoomObjectiveKind>(['survive', 'bounty', 'cursed'], seededRandom(seed, loop, act, 77));
  if (act === 1 && loop === 0) return room === 1 ? 'purge' : kinds[room - 2];
  const purgeRoom = 1 + Math.floor(seededRandom(seed, loop, act, 78)() * 3);
  return room === purgeRoom ? 'purge' : kinds[room - 1];
}

/**
 * Builds one combat room from the run seed. The same seed always gives the same room, so a resumed
 * run meets the fight it left. Seed 0 (saves from older versions) keeps the hand-written waves.
 */
export function planRoom(act: 1 | 2 | 3, roomInAct: number, seed: number, loop: number): RoomPlan {
  const table = getRoomWaveTable(act, roomInAct);
  const room = table.roomInAct;
  const pool = [
    ...new Set(
      ROOM_WAVE_TABLES.filter((t) => t.act === act && (act > 1 || t.roomInAct <= room)).flatMap((t) =>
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

  if (objective === 'survive') return { objective, waves: [buildWave(pool, budget * 0.34, rnd, 0)], pool };
  // Bounty rooms carry a tough target, cursed rooms can add an ambush: their own waves are lighter
  const share = objective === 'purge' ? 1 : objective === 'bounty' ? 0.78 : 0.88;
  const long = objective === 'purge' || act > 1;
  const waves = !long ? [0.46, 0.54] : objective === 'purge' && act > 1 ? [0.22, 0.24, 0.26, 0.28] : [0.3, 0.33, 0.37];
  return { objective, waves: waves.map((w) => buildWave(pool, budget * share * w, rnd, elite)), pool };
}
