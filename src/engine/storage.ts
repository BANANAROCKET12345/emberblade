import { BOSS_ROOM } from '../data/rooms';
import { MAX_MOON_TIER, UPGRADES } from '../data/upgrades';
import {
  DoorRewardType,
  GameSettings,
  MetaProgress,
  RunRecord,
  QualityPreset,
  SavedRunData,
  StyleRank,
  TouchLayoutPreset,
  WeaponId,
} from '../types';

const KEYS = {
  META: 'emberblade_meta_v1',
  SETTINGS: 'emberblade_settings_v1',
  SAVED_RUN: 'emberblade_saved_run_v1',
} as const;

/** Version 1 had three fights per act and the boss in room 4. */
const SAVE_VERSION = 2;

const STYLE_ORDER: StyleRank[] = ['D', 'C', 'B', 'A', 'S', 'SSS'];

export const DEFAULT_SETTINGS: GameSettings = {
  masterVolume: 0.75,
  sfxVolume: 0.85,
  bgmVolume: 0.55,
  muted: false,
  screenShake: true,
  hitstop: true,
  showDamageNumbers: true,
  showHints: true,
  desktopAutoAim: false,
  touchLayout: 'arc',
  godMode: false,
  reduceFlashes: false,
  highContrastBullets: false,
  quality: 'auto',
};

export function createDefaultMeta(): MetaProgress {
  return {
    totalRuns: 0,
    victories: 0,
    bestScore: 0,
    bestEndlessRoom: 0,
    totalKills: 0,
    totalParries: 0,
    totalPerfectDodges: 0,
    endlessUnlocked: false,
    discoveredBoons: [],
    discoveredDuos: [],
    discoveredChaos: [],
    discoveredMods: [],
    discoveredEnemies: [],
    discoveredBosses: [],
    runHistory: [],
    ash: 0,
    upgrades: {},
    assistDeaths: 0,
    moonTier: 0,
    moonTierMax: 0,
  };
}

const memoryStore = new Map<string, string>();

function getStorage(): Storage | null {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis && globalThis.localStorage) {
      const ls = globalThis.localStorage;
      const probe = '__emberblade_probe__';
      ls.setItem(probe, '1');
      ls.removeItem(probe);
      return ls;
    }
  } catch {
    // Fallback to memory store in private browsing / headless restricted contexts
  }
  return null;
}

function readRaw(key: string): string | null {
  const ls = getStorage();
  if (ls) {
    try {
      return ls.getItem(key);
    } catch {
      return memoryStore.get(key) ?? null;
    }
  }
  return memoryStore.get(key) ?? null;
}

function writeRaw(key: string, value: string): void {
  memoryStore.set(key, value);
  const ls = getStorage();
  if (ls) {
    try {
      ls.setItem(key, value);
    } catch {
      // Ignore quota errors; memoryStore remains consistent
    }
  }
}

function removeRaw(key: string): void {
  memoryStore.delete(key);
  const ls = getStorage();
  if (ls) {
    try {
      ls.removeItem(key);
    } catch {
      // Ignore storage errors
    }
  }
}

function clampNum(val: unknown, fallback: number, min: number, max: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, val));
}

function safeStringArray(val: unknown): string[] {
  if (!Array.isArray(val)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of val) {
    if (typeof item === 'string' && item.length > 0 && !seen.has(item)) {
      seen.add(item);
      out.push(item);
    }
  }
  return out;
}

function isValidWeaponId(val: unknown): val is WeaponId {
  return val === 'katana' || val === 'daggers' || val === 'scythe';
}

function isValidStyleRank(val: unknown): val is StyleRank {
  return typeof val === 'string' && STYLE_ORDER.includes(val as StyleRank);
}

function isValidTouchLayout(val: unknown): val is TouchLayoutPreset {
  return val === 'arc' || val === 'large' || val === 'compact';
}

function isValidQuality(val: unknown): val is QualityPreset {
  return val === 'auto' || val === 'low' || val === 'medium' || val === 'high';
}

const DOOR_REWARDS: DoorRewardType[] = [
  'ember', 'volt', 'frost', 'blood', 'chaos', 'forge', 'shop', 'boss', 'heal',
];

function parseDoorRewards(val: unknown): [DoorRewardType, DoorRewardType] | undefined {
  if (!Array.isArray(val) || val.length !== 2) return undefined;
  if (!val.every((v) => DOOR_REWARDS.includes(v as DoorRewardType))) return undefined;
  return [val[0], val[1]] as [DoorRewardType, DoorRewardType];
}

function parseUpgrades(val: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!val || typeof val !== 'object') return out;
  for (const def of UPGRADES) {
    const rank = Math.floor(clampNum((val as Record<string, unknown>)[def.id], 0, 0, def.costs.length));
    if (rank > 0) out[def.id] = rank;
  }
  return out;
}

export function loadSettings(): GameSettings {
  const raw = readRaw(KEYS.SETTINGS);
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    const parsed = JSON.parse(raw) as Partial<GameSettings>;
    if (!parsed || typeof parsed !== 'object') return { ...DEFAULT_SETTINGS };
    return {
      masterVolume: clampNum(parsed.masterVolume, DEFAULT_SETTINGS.masterVolume, 0, 1),
      sfxVolume: clampNum(parsed.sfxVolume, DEFAULT_SETTINGS.sfxVolume, 0, 1),
      bgmVolume: clampNum(parsed.bgmVolume, DEFAULT_SETTINGS.bgmVolume, 0, 1),
      muted: typeof parsed.muted === 'boolean' ? parsed.muted : DEFAULT_SETTINGS.muted,
      screenShake:
        typeof parsed.screenShake === 'boolean' ? parsed.screenShake : DEFAULT_SETTINGS.screenShake,
      hitstop: typeof parsed.hitstop === 'boolean' ? parsed.hitstop : DEFAULT_SETTINGS.hitstop,
      showDamageNumbers:
        typeof parsed.showDamageNumbers === 'boolean'
          ? parsed.showDamageNumbers
          : DEFAULT_SETTINGS.showDamageNumbers,
      showHints: typeof parsed.showHints === 'boolean' ? parsed.showHints : DEFAULT_SETTINGS.showHints,
      desktopAutoAim:
        typeof parsed.desktopAutoAim === 'boolean'
          ? parsed.desktopAutoAim
          : DEFAULT_SETTINGS.desktopAutoAim,
      touchLayout: isValidTouchLayout(parsed.touchLayout)
        ? parsed.touchLayout
        : DEFAULT_SETTINGS.touchLayout,
      godMode: parsed.godMode === true,
      reduceFlashes: parsed.reduceFlashes === true,
      highContrastBullets: parsed.highContrastBullets === true,
      quality: isValidQuality(parsed.quality) ? parsed.quality : DEFAULT_SETTINGS.quality,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(settings: GameSettings): void {
  const clean: GameSettings = {
    masterVolume: clampNum(settings.masterVolume, DEFAULT_SETTINGS.masterVolume, 0, 1),
    sfxVolume: clampNum(settings.sfxVolume, DEFAULT_SETTINGS.sfxVolume, 0, 1),
    bgmVolume: clampNum(settings.bgmVolume, DEFAULT_SETTINGS.bgmVolume, 0, 1),
    muted: Boolean(settings.muted),
    screenShake: Boolean(settings.screenShake),
    hitstop: Boolean(settings.hitstop),
    showDamageNumbers: Boolean(settings.showDamageNumbers),
    showHints:
      typeof settings.showHints === 'boolean' ? settings.showHints : DEFAULT_SETTINGS.showHints,
    desktopAutoAim:
      typeof settings.desktopAutoAim === 'boolean'
        ? settings.desktopAutoAim
        : DEFAULT_SETTINGS.desktopAutoAim,
    touchLayout: isValidTouchLayout(settings.touchLayout)
      ? settings.touchLayout
      : DEFAULT_SETTINGS.touchLayout,
    godMode: Boolean(settings.godMode),
    reduceFlashes: Boolean(settings.reduceFlashes),
    highContrastBullets: Boolean(settings.highContrastBullets),
    quality: isValidQuality(settings.quality) ? settings.quality : DEFAULT_SETTINGS.quality,
  };
  writeRaw(KEYS.SETTINGS, JSON.stringify(clean));
}

export function loadMeta(): MetaProgress {
  const raw = readRaw(KEYS.META);
  if (!raw) return createDefaultMeta();
  try {
    const parsed = JSON.parse(raw) as Partial<MetaProgress>;
    if (!parsed || typeof parsed !== 'object') return createDefaultMeta();

    const history: RunRecord[] = [];
    if (Array.isArray(parsed.runHistory)) {
      for (const rec of parsed.runHistory.slice(0, 20)) {
        if (rec && typeof rec === 'object' && isValidWeaponId(rec.weaponId)) {
          history.push({
            id: typeof rec.id === 'string' ? rec.id : `run_${Date.now()}`,
            timestamp: clampNum(rec.timestamp, Date.now(), 0, Number.MAX_SAFE_INTEGER),
            weaponId: rec.weaponId,
            victory: Boolean(rec.victory),
            endlessLoop: clampNum(rec.endlessLoop, 0, 0, 999),
            actReached: clampNum(rec.actReached, 1, 1, 3),
            roomReached: clampNum(rec.roomReached, 1, 1, 999),
            score: clampNum(rec.score, 0, 0, 999999999),
            peakStyle: isValidStyleRank(rec.peakStyle) ? rec.peakStyle : 'D',
            parries: clampNum(rec.parries, 0, 0, 99999),
            perfectDodges: clampNum(rec.perfectDodges, 0, 0, 99999),
            kills: clampNum(rec.kills, 0, 0, 999999),
            durationSec: clampNum(rec.durationSec, 0, 0, 999999),
            ashEarned: clampNum(rec.ashEarned, 0, 0, 999999),
            moonTier: clampNum(rec.moonTier, 0, 0, MAX_MOON_TIER),
          });
        }
      }
    }

    // Players who had already won before moon tiers existed start with the first one open
    const victories = clampNum(parsed.victories, 0, 0, 999999);
    const moonTierMax = Math.max(victories > 0 ? 1 : 0, Math.floor(clampNum(parsed.moonTierMax, 0, 0, MAX_MOON_TIER)));
    return {
      moonTierMax,
      moonTier: Math.floor(clampNum(parsed.moonTier, 0, 0, moonTierMax)),
      totalRuns: clampNum(parsed.totalRuns, 0, 0, 999999),
      victories,
      bestScore: clampNum(parsed.bestScore, 0, 0, 999999999),
      bestEndlessRoom: clampNum(parsed.bestEndlessRoom, 0, 0, 99999),
      totalKills: clampNum(parsed.totalKills, 0, 0, 99999999),
      totalParries: clampNum(parsed.totalParries, 0, 0, 99999999),
      totalPerfectDodges: clampNum(parsed.totalPerfectDodges, 0, 0, 99999999),
      endlessUnlocked: Boolean(parsed.endlessUnlocked),
      discoveredBoons: safeStringArray(parsed.discoveredBoons),
      discoveredDuos: safeStringArray(parsed.discoveredDuos),
      discoveredChaos: safeStringArray(parsed.discoveredChaos),
      discoveredMods: safeStringArray(parsed.discoveredMods),
      discoveredEnemies: safeStringArray(parsed.discoveredEnemies),
      discoveredBosses: safeStringArray(parsed.discoveredBosses),
      runHistory: history,
      ash: Math.floor(clampNum(parsed.ash, 0, 0, 9999999)),
      upgrades: parseUpgrades(parsed.upgrades),
      assistDeaths: Math.floor(clampNum(parsed.assistDeaths, 0, 0, 9999)),
    };
  } catch {
    return createDefaultMeta();
  }
}

export function saveMeta(meta: MetaProgress): void {
  writeRaw(KEYS.META, JSON.stringify(meta));
}

export function mergeUnique(target: string[], additions: string[]): string[] {
  if (additions.length === 0) return target;
  const set = new Set(target);
  let changed = false;
  for (const id of additions) {
    if (id && !set.has(id)) {
      set.add(id);
      changed = true;
    }
  }
  return changed ? Array.from(set) : target;
}

/**
 * Records a finished run. A run continued into Endless reports again under the same id with
 * cumulative totals, so only the difference is added and its history entry is replaced.
 */
export function recordRunToMeta(meta: MetaProgress, rawRecord: RunRecord): MetaProgress {
  const prev = meta.runHistory.find((r) => r.id === rawRecord.id);
  const record = prev ? { ...rawRecord, victory: rawRecord.victory || prev.victory } : rawRecord;
  const newVictory = record.victory && !prev?.victory;
  const next: MetaProgress = {
    ...meta,
    totalRuns: meta.totalRuns + (prev ? 0 : 1),
    victories: meta.victories + (newVictory ? 1 : 0),
    bestScore: Math.max(meta.bestScore, Math.floor(record.score)),
    bestEndlessRoom:
      record.endlessLoop > 0
        ? Math.max(meta.bestEndlessRoom, record.roomReached)
        : meta.bestEndlessRoom,
    totalKills: meta.totalKills + Math.max(0, record.kills - (prev?.kills ?? 0)),
    totalParries: meta.totalParries + Math.max(0, record.parries - (prev?.parries ?? 0)),
    totalPerfectDodges:
      meta.totalPerfectDodges + Math.max(0, record.perfectDodges - (prev?.perfectDodges ?? 0)),
    ash: meta.ash + Math.max(0, record.ashEarned - (prev?.ashEarned ?? 0)),
    endlessUnlocked: meta.endlessUnlocked || record.victory,
    moonTierMax: record.victory ? Math.max(meta.moonTierMax, Math.min(MAX_MOON_TIER, (record.moonTier ?? 0) + 1)) : meta.moonTierMax,
    runHistory: [record, ...meta.runHistory.filter((r) => r.id !== record.id)].slice(0, 20),
  };
  saveMeta(next);
  return next;
}

export function loadSavedRun(): SavedRunData | null {
  const raw = readRaw(KEYS.SAVED_RUN);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<SavedRunData>;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      (parsed.version !== SAVE_VERSION && parsed.version !== 1) ||
      !isValidWeaponId(parsed.weaponId)
    ) {
      return null;
    }
    const act = parsed.act === 1 || parsed.act === 2 || parsed.act === 3 ? parsed.act : 1;
    const maxHp = clampNum(parsed.maxHp, 100, 20, 2000);
    const hp = clampNum(parsed.hp, maxHp, 1, maxHp);

    return {
      version: SAVE_VERSION,
      savedAt: clampNum(parsed.savedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
      weaponId: parsed.weaponId,
      act,
      roomInAct: parsed.version === 1 && (parsed.roomInAct ?? 1) >= 4 ? BOSS_ROOM : Math.floor(clampNum(parsed.roomInAct, 1, 1, BOSS_ROOM)),
      totalRoomIndex: clampNum(parsed.totalRoomIndex, 1, 1, 9999),
      endless: Boolean(parsed.endless),
      endlessLoop: clampNum(parsed.endlessLoop, 0, 0, 999),
      hp,
      maxHp,
      shield: clampNum(parsed.shield, 0, 0, 500),
      gold: clampNum(parsed.gold, 0, 0, 999999),
      ultCharge: clampNum(parsed.ultCharge, 0, 0, 100),
      activeBoons: Array.isArray(parsed.activeBoons)
        ? parsed.activeBoons.filter((x): x is string => typeof x === 'string')
        : [],
      activeDuos: safeStringArray(parsed.activeDuos),
      activeChaos: safeStringArray(parsed.activeChaos),
      weaponMods: safeStringArray(parsed.weaponMods),
      activeRelics: Array.isArray(parsed.activeRelics)
        ? parsed.activeRelics.filter((x): x is string => typeof x === 'string')
        : [],
      bonusMaxHp: clampNum(parsed.bonusMaxHp, 0, 0, 2000),
      telemetry: {
        score: clampNum(parsed.telemetry?.score, 0, 0, 999999999),
        kills: clampNum(parsed.telemetry?.kills, 0, 0, 999999),
        parries: clampNum(parsed.telemetry?.parries, 0, 0, 99999),
        perfectDodges: clampNum(parsed.telemetry?.perfectDodges, 0, 0, 99999),
        crits: clampNum(parsed.telemetry?.crits, 0, 0, 999999),
        damageDealt: clampNum(parsed.telemetry?.damageDealt, 0, 0, 999999999),
        damageTaken: clampNum(parsed.telemetry?.damageTaken, 0, 0, 999999999),
        burrowHits: clampNum(parsed.telemetry?.burrowHits, 0, 0, 999999),
        peakStyleRank: isValidStyleRank(parsed.telemetry?.peakStyleRank)
          ? parsed.telemetry.peakStyleRank
          : 'D',
        maxCombo: clampNum(parsed.telemetry?.maxCombo, 0, 0, 99999),
        roomsCleared: clampNum(parsed.telemetry?.roomsCleared, 0, 0, 9999),
        elapsedSeconds: clampNum(parsed.telemetry?.elapsedSeconds, 0, 0, 999999),
        goldEarned: clampNum(parsed.telemetry?.goldEarned, 0, 0, 999999),
      },
      pendingRewardType: parsed.pendingRewardType,
      runId: typeof parsed.runId === 'string' ? parsed.runId : undefined,
      layoutSeed: Math.floor(clampNum(parsed.layoutSeed, 0, 0, 0x7fffffff)),
      roomCleared: parsed.roomCleared === true,
      doorRewards: parseDoorRewards(parsed.doorRewards),
      chest: parsed.chest === 'ready' || parsed.chest === 'won' || parsed.chest === 'done' ? parsed.chest : undefined,
      revivesLeft: Math.floor(clampNum(parsed.revivesLeft, 0, 0, 9)),
      moonTier: Math.floor(clampNum(parsed.moonTier, 0, 0, MAX_MOON_TIER)),
    };
  } catch {
    return null;
  }
}

export function saveRun(data: SavedRunData): void {
  const payload: SavedRunData = {
    ...data,
    version: SAVE_VERSION,
    savedAt: Date.now(),
  };
  writeRaw(KEYS.SAVED_RUN, JSON.stringify(payload));
}

export function clearSavedRun(): void {
  removeRaw(KEYS.SAVED_RUN);
}

export function hasSavedRun(): boolean {
  return loadSavedRun() !== null;
}

export function clearAllStorage(): void {
  removeRaw(KEYS.META);
  removeRaw(KEYS.SETTINGS);
  removeRaw(KEYS.SAVED_RUN);
  memoryStore.clear();
}
