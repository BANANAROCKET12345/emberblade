import {
  GameSettings,
  MetaProgress,
  RunRecord,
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

const SAVE_VERSION = 1;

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
          });
        }
      }
    }

    return {
      totalRuns: clampNum(parsed.totalRuns, 0, 0, 999999),
      victories: clampNum(parsed.victories, 0, 0, 999999),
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

export function recordRunToMeta(meta: MetaProgress, record: RunRecord): MetaProgress {
  const next: MetaProgress = {
    ...meta,
    totalRuns: meta.totalRuns + 1,
    victories: meta.victories + (record.victory ? 1 : 0),
    bestScore: Math.max(meta.bestScore, Math.floor(record.score)),
    bestEndlessRoom:
      record.endlessLoop > 0
        ? Math.max(meta.bestEndlessRoom, record.roomReached)
        : meta.bestEndlessRoom,
    totalKills: meta.totalKills + record.kills,
    totalParries: meta.totalParries + record.parries,
    totalPerfectDodges: meta.totalPerfectDodges + record.perfectDodges,
    endlessUnlocked: meta.endlessUnlocked || record.victory,
    runHistory: [record, ...meta.runHistory].slice(0, 20),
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
      parsed.version !== SAVE_VERSION ||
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
      roomInAct: clampNum(parsed.roomInAct, 1, 1, 4),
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
