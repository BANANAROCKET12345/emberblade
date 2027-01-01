import {
  DOOR_LEFT_RECT,
  DOOR_REWARD_META,
  DOOR_RIGHT_RECT,
  getArenaLayout,
} from '../data/arenas';
import {
  BOONS,
  CHAOS_CONTRACTS,
  getBoonById,
  getBoonsByElement,
  getChaosById,
  getDuoBoonById,
  getEligibleDuos,
  getRelicById,
  SHOP_RELICS,
} from '../data/boons';
import {
  getBossDef,
  EndlessScaleFactors,
  getBossForAct,
  getEndlessScaling,
  getEnemyDef,
} from '../data/enemies';
import { BOSS_ROOM, BOUNTY_SECONDS, CHAMPIONS, OBJECTIVE_META, planRoom, RITUAL_PILLARS, RoomPlan, ROOMS_PER_ACT, SURVIVE_KILL_BONUS, SURVIVE_SECONDS } from '../data/rooms';
import {
  applyMoonTier,
  bossHpFactor,
  computeAshReward,
  getUpgradeDef,
  godModeReduction,
  nextUpgradeCost,
  upgradeValue,
} from '../data/upgrades';
import {
  getWeaponDef,
  getWeaponModById,
  getWeaponModsForWeapon,
} from '../data/weapons';
import {
  ArenaLayoutDef,
  BossBannerState,
  CombatEvent,
  CursedChest,
  RoomObjectiveState,
  WaveSpawnEntry,
  DoorRewardType,
  DraftKind,
  DraftOption,
  DuoBoonDef,
  ELEMENT_META,
  ElementId,
  EnemyArchetypeId,
  EnemyInstance,
  GamePhase,
  GameSettings,
  InputState,
  MetaProgress,
  OnboardingProgress,
  PALETTE,
  PlayerState,
  PortalDoor,
  RenderSnapshot,
  RunRecord,
  RunTelemetry,
  SavedRunData,
  ShopOffer,
  TickResult,
  UIState,
  WeaponId,
} from '../types';
import { createBossInstances, createEnemyInstance, spawnEnemyProjectile, updateEnemiesAI } from './ai';
import {
  buildLiveBuildStats,
  ComputedPlayerStats,
  computePlayerStats,
  countBoonStacks,
} from './boonSystem';
import {
  addUltCharge,
  CombatContext,
  createInitialStyle,
  orbitBladePositions,
  updateTechniques,
  distSq,
  healPlayer,
  resolveArenaPosition,
  updateHazards,
  updatePickups,
  updatePlayerCombat,
  updateProjectiles,
  updateSlashArcs,
  updateStatusEffects,
  updateStyleDecay,
} from './combat';
import {
  clearAllStorage,
  clearSavedRun,
  createDefaultMeta,
  DEFAULT_SETTINGS,
  hasSavedRun as storageHasSavedRun,
  loadMeta,
  loadSavedRun,
  loadSettings,
  mergeUnique,
  recordRunToMeta,
  saveMeta,
  saveRun,
  saveSettings,
} from './storage';

const EMPTY_INPUT: InputState = {
  moveX: 0,
  moveY: 0,
  aimX: 480,
  aimY: 300,
  attackHeld: false,
  attackJustPressed: false,
  dashJustPressed: false,
  burrowHeld: false,
  burrowJustPressed: false,
  ultJustPressed: false,
};

function createRunId(): string {
  return `run_${Date.now()}_${Math.floor(Math.random() * 1e6)}`;
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const MAX_LIVING_ROOM_ENEMIES = 24;

export class GameController {
  private phase: GamePhase = 'title';
  private selectedWeapon: WeaponId = 'katana';
  private act: 1 | 2 | 3 = 1;
  private roomInAct = 1;
  private totalRoomIndex = 1;
  private endless = false;
  private endlessLoop = 0;
  private waveIndex = 0;
  private totalWaves = 2;
  private roomCleared = false;
  private plan: RoomPlan = planRoom(1, 1, 0, 0);
  private objective: RoomObjectiveState = { kind: 'purge', status: 'active', timeLeft: 0, duration: 0 };
  private chest: CursedChest | null = null;
  private reinforceClock = 0;
  private moonTier = 0;
  private championClock = 0;
  private championCalls = 0;
  private pendingChest: CursedChest['state'] | undefined;
  /** A boon owed by the cursed chest; picking it returns to the room instead of moving on. */
  private bonusDraft = false;
  private pendingDoors: [DoorRewardType, DoorRewardType] | undefined;
  private eclipseIntensity = 0;
  private pendingDraftElement: ElementId | null = null;
  private pendingDraftKind: DraftKind | null = null;
  private draftState: UIState['draft'] = null;
  private shopState: UIState['shop'] = null;
  private draftRerollCount = 0;
  private shopRerollCount = 0;
  private bannerMessage: UIState['bannerMessage'] = null;
  private meta: MetaProgress;
  private settings: GameSettings;
  private ctx: CombatContext;
  private splitChildUids = new Set<number>();
  private uiDirty = true;
  private runId = createRunId();
  private layoutSeed = 0;
  private revivesLeft = 0;
  private lastAshEarned = 0;
  /** State at the entrance of the current room; quitting mid-fight resumes from here. */
  private roomCheckpoint: SavedRunData | null = null;
  private onboarding: OnboardingProgress = {
    slashed: false,
    dashed: false,
    burrowed: false,
    parried: false,
    dismissed: false,
  };
  private bufferedHitstopInput = {
    attackJustPressed: false,
    dashJustPressed: false,
    burrowJustPressed: false,
    ultJustPressed: false,
  };

  constructor() {
    this.meta = loadMeta();
    this.settings = loadSettings();
    const arena = getArenaLayout(1, 1);
    const player = this.createFreshPlayer('katana', arena);
    this.ctx = this.createCombatContext(arena, player);
  }

  private resetOnboardingState(): void {
    this.onboarding = {
      slashed: false,
      dashed: false,
      burrowed: false,
      parried: false,
      dismissed: false,
    };
  }

  private clearBufferedHitstopInput(): void {
    this.bufferedHitstopInput.attackJustPressed = false;
    this.bufferedHitstopInput.dashJustPressed = false;
    this.bufferedHitstopInput.burrowJustPressed = false;
    this.bufferedHitstopInput.ultJustPressed = false;
  }

  private createFreshPlayer(weaponId: WeaponId, arena: ArenaLayoutDef): PlayerState {
    const weapon = getWeaponDef(weaponId);
    return {
      x: arena.playerSpawn.x,
      y: arena.playerSpawn.y,
      vx: 0,
      vy: 0,
      radius: 16,
      aimAngle: -Math.PI * 0.5,
      hp: weapon.maxHp,
      maxHp: weapon.maxHp,
      shield: 0,
      gold: 0,
      weaponId,
      comboIndex: 0,
      attackState: 'idle',
      attackTimer: 0,
      attackDuration: 0,
      attackBuffer: 0,
      comboResetTimer: 0,
      dashCharges: weapon.maxDashCharges,
      maxDashCharges: weapon.maxDashCharges,
      dashCooldown: 0,
      dashCooldownMax: weapon.dashCooldown,
      dashTimer: 0,
      dashDirX: 0,
      dashDirY: -1,
      iframeTimer: 0,
      perfectDodgeCooldown: 0,
      guaranteedCritTimer: 0,
      burrowState: 'none',
      burrowTimer: 0,
      burrowCooldown: 0,
      burrowCooldownMax: weapon.burrowCooldown,
      ultCharge: 0,
      maxUltCharge: 100,
      ultActiveTimer: 0,
      hitFlash: 0,
      alive: true,
      activeBoons: [],
      activeDuos: [],
      activeChaos: [],
      weaponMods: [],
      activeRelics: [],
      bonusMaxHp: 0,
    };
  }

  /** Build stats plus permanent upgrades and God Mode. Always use this instead of computePlayerStats. */
  private computeStats(player: PlayerState): ComputedPlayerStats {
    const stats = computePlayerStats(player);
    const up = this.meta.upgrades;
    const dmg = 1 + upgradeValue(up, 'edge') / 100;
    stats.maxHp += upgradeValue(up, 'vigor');
    stats.meleeDamageMult *= dmg;
    stats.allDamageMult *= dmg;
    stats.elementalDamageMult *= dmg;
    stats.parryDamageMult *= dmg;
    stats.burrowDamage *= dmg;
    stats.ultDamage *= dmg;
    stats.roomStartShield += upgradeValue(up, 'ward');
    if (this.settings.godMode) {
      stats.damageTakenMult *= 1 - godModeReduction(this.meta.assistDeaths);
    }
    return stats;
  }

  private createEmptyTelemetry(): RunTelemetry {
    return {
      score: 0,
      kills: 0,
      parries: 0,
      perfectDodges: 0,
      crits: 0,
      damageDealt: 0,
      damageTaken: 0,
      burrowHits: 0,
      peakStyleRank: 'D',
      maxCombo: 0,
      roomsCleared: 0,
      elapsedSeconds: 0,
      goldEarned: 0,
    };
  }

  private createCombatContext(
    arena: ArenaLayoutDef,
    player: PlayerState,
    telemetry?: RunTelemetry,
  ): CombatContext {
    const stats = this.computeStats(player);
    const context: CombatContext = {
      arena,
      player,
      stats,
      enemies: [],
      slashArcs: [],
      projectiles: [],
      hazards: [],
      pickups: [],
      decals: [],
      doors: [],
      doorsOpen: false,
      style: createInitialStyle(),
      telemetry: telemetry ?? this.createEmptyTelemetry(),
      settings: this.settings,
      events: [],
      elapsedTime: 0,
      hitstopTimer: 0,
      bulletTimeTimer: 0,
      timeScale: 1.0,
      nextEntityId: 1,
      currentSwingHitUids: new Set(),
      currentSwingParriedIds: new Set(),
      currentSwingAngle: -Math.PI * 0.5,
      currentSwingStep: 0,
      currentSwingArcSpawned: false,
      currentSwingLungeTimer: 0,
      parryGraceTimer: 0,
      postDashBuffTimer: 0,
      dodgeWindowTimer: 0,
      parryNextStrikeBuff: false,
      dashTrailTimer: 0,
      burrowDecalTimer: 0,
      pendingAftershocks: [],
      thermalPulseTimers: new Map(),
      hazardTickCooldowns: new Map(),
      killSlowTimer: 0,
      phantom: null,
      ultimate: null,
      dashStrikeQueued: false,
      dashStrikeWindow: 0,
      currentSwingDash: false,
      orbitAngle: 0,
      onEnemyDied: (enemy) => this.handleEnemyDiedHook(enemy),
    };
    return context;
  }

  private scaling(): EndlessScaleFactors {
    return applyMoonTier(getEndlessScaling(this.act, this.endlessLoop, this.roomInAct), this.moonTier);
  }

  /** Picks the moon tier of the next run. */
  public setMoonTier(tier: number): UIState {
    const moonTier = Math.max(0, Math.min(this.meta.moonTierMax, Math.floor(tier)));
    if (moonTier !== this.meta.moonTier) {
      this.meta = { ...this.meta, moonTier };
      saveMeta(this.meta);
      this.uiDirty = true;
    }
    return this.getUIState();
  }

  private handleEnemyDiedHook(enemy: EnemyInstance): void {
    const o = this.objective;
    if (o.kind === 'ritual' && enemy.bounty) {
      o.left = Math.max(0, (o.left ?? 1) - 1);
      if (o.left > 0) this.setBanner(`祭坛碎裂 · 还剩 ${o.left} 座`, PALETTE.gold, 1.6);
    }
    if (o.kind === 'champion' && enemy.uid === o.targetUid) {
      this.earnGold(26 + this.act * 8);
      addUltCharge(this.ctx, 30);
      this.reportObjective('先锋倒下！', true, enemy.x, enemy.y);
    }
    if (o.kind === 'survive' && o.status === 'active') o.timeLeft = Math.max(0.01, o.timeLeft - SURVIVE_KILL_BONUS);
    if (o.kind === 'bounty' && enemy.uid === o.targetUid) {
      if (o.status === 'active') {
        this.earnGold(32 + this.act * 10);
        addUltCharge(this.ctx, 25);
        this.reportObjective('悬赏达成 · 重金到手！', true, enemy.x, enemy.y);
      } else {
        this.earnGold(12);
      }
    }
    const wasTrackedSplitChild = this.splitChildUids.delete(enemy.uid);
    const isSplitChild =
      wasTrackedSplitChild || enemy.name.startsWith('幼体·') || enemy.scale <= 0.78;

    // Pyro Splitter splits once into smaller fiery slimes (split children never re-split)
    if (!enemy.isBoss && enemy.defId === 'splitter' && !isSplitChild) {
      const def = getEnemyDef('splitter');
      const scaling = this.scaling();
      const count = def.splitCount ?? 2;
      const miniScale = Math.min(0.72, def.miniScale ?? 0.65);

      let livingCount = 0;
      for (const e of this.ctx.enemies) {
        if (e.alive) livingCount += 1;
      }
      const spawnCount = Math.min(count, Math.max(0, MAX_LIVING_ROOM_ENEMIES - livingCount));

      for (let i = 0; i < spawnCount; i++) {
        const a = (Math.PI * 2 * i) / count + Math.random() * 0.8;
        const pos = resolveArenaPosition(
          enemy.x + Math.cos(a) * 26,
          enemy.y + Math.sin(a) * 26,
          Math.round(def.radius * miniScale),
          this.ctx.arena,
        );
        const mini = createEnemyInstance(
          this.ctx.nextEntityId++,
          'splitter',
          pos.x,
          pos.y,
          scaling,
          this.ctx.stats.enemyHpMult,
          1,
          false,
          miniScale,
        );
        this.splitChildUids.add(mini.uid);
        this.ctx.enemies.push(mini);
      }
    }
    this.uiDirty = true;
  }

  public selectWeapon(weaponId: WeaponId): UIState {
    this.selectedWeapon = weaponId;
    if (this.phase === 'title') {
      this.ctx.player.weaponId = weaponId;
    }
    this.uiDirty = true;
    return this.getUIState();
  }

  public startNewRun(weaponId?: WeaponId): UIState {
    if (weaponId) {
      this.selectedWeapon = weaponId;
    }
    clearSavedRun();
    this.act = 1;
    this.roomInAct = 1;
    this.totalRoomIndex = 1;
    this.endless = false;
    this.endlessLoop = 0;
    this.eclipseIntensity = 0;
    this.draftState = null;
    this.shopState = null;
    this.pendingDraftElement = null;
    this.pendingDraftKind = null;
    this.resetOnboardingState();
    this.clearBufferedHitstopInput();
    this.runId = createRunId();
    this.layoutSeed = 1 + Math.floor(Math.random() * 0x7ffffffe);
    this.revivesLeft = upgradeValue(this.meta.upgrades, 'undying');
    this.moonTier = this.meta.moonTier;
    this.lastAshEarned = 0;

    const arena = getArenaLayout(1, 1, this.layoutSeed);
    const player = this.createFreshPlayer(this.selectedWeapon, arena);
    player.gold = upgradeValue(this.meta.upgrades, 'purse');
    player.ultCharge = upgradeValue(this.meta.upgrades, 'afterglow');
    this.ctx = this.createCombatContext(arena, player);
    this.recomputePlayerStats(true);

    this.enterRoom(1, 1, false);
    this.phase = 'playing';
    this.setBanner('第一幕 · 烬铁地窟', PALETTE.crimson, 2.8);
    this.uiDirty = true;
    return this.getUIState();
  }

  public resumeSavedRun(): UIState | null {
    const saved = loadSavedRun();
    if (!saved) return null;

    this.selectedWeapon = saved.weaponId;
    this.act = saved.act;
    this.roomInAct = saved.roomInAct;
    this.totalRoomIndex = saved.totalRoomIndex;
    this.endless = saved.endless;
    this.endlessLoop = saved.endlessLoop;
    this.eclipseIntensity = 0;
    this.draftState = null;
    this.shopState = null;
    this.clearBufferedHitstopInput();
    this.runId = saved.runId ?? createRunId();
    this.layoutSeed = saved.layoutSeed ?? 0;
    this.revivesLeft = saved.revivesLeft ?? 0;
    this.moonTier = saved.moonTier ?? 0;
    this.lastAshEarned = 0;

    const arena = getArenaLayout(this.act, this.roomInAct, this.layoutSeed);
    const player = this.createFreshPlayer(saved.weaponId, arena);
    player.hp = saved.hp;
    player.maxHp = saved.maxHp;
    player.shield = saved.shield;
    player.gold = saved.gold;
    player.ultCharge = saved.ultCharge;
    player.activeBoons = [...saved.activeBoons];
    player.activeDuos = [...saved.activeDuos];
    player.activeChaos = [...saved.activeChaos];
    player.weaponMods = [...saved.weaponMods];
    player.activeRelics = [...saved.activeRelics];
    player.bonusMaxHp = saved.bonusMaxHp ?? 0;

    this.ctx = this.createCombatContext(arena, player, { ...saved.telemetry });
    this.recomputePlayerStats(false);
    this.pendingChest = saved.chest;
    this.enterRoom(this.act, this.roomInAct, false, saved.roomCleared === true);
    if (saved.roomCleared) {
      this.ctx.doors = this.buildPortalDoors(saved.doorRewards);
      this.ctx.doorsOpen = true;
    }
    this.phase = 'playing';
    if (saved.roomCleared && this.chest?.state === 'won') this.openBonusDraft();
    this.setBanner(
      saved.roomCleared
        ? '继续冒险 · 房间已肃清，选择传送门'
        : `继续冒险 · 第 ${this.act} 幕 第 ${this.roomInAct} 室（从入口开始）`,
      PALETTE.gold,
      2.4,
    );
    this.uiDirty = true;
    return this.getUIState();
  }

  public continueEndless(): UIState {
    if (this.phase !== 'victory') return this.getUIState();
    this.endless = true;
    this.endlessLoop += 1;
    this.act = 1;
    this.roomInAct = 1;
    this.totalRoomIndex += 1;
    healPlayer(this.ctx.player, Math.round(this.ctx.player.maxHp * 0.45));
    this.enterRoom(1, 1, true);
    this.phase = 'playing';
    this.setBanner(`无尽血月 · 第 ${this.endlessLoop} 轮回开始！`, PALETTE.crimson, 3.0);
    this.uiDirty = true;
    return this.getUIState();
  }

  public togglePause(): UIState {
    if (this.phase === 'playing') {
      this.phase = 'paused';
      this.clearBufferedHitstopInput();
      this.persistRunState();
      this.uiDirty = true;
    } else if (this.phase === 'paused') {
      this.phase = 'playing';
      this.uiDirty = true;
    }
    return this.getUIState();
  }

  public setPaused(paused: boolean): UIState {
    if (paused && this.phase === 'playing') {
      this.phase = 'paused';
      this.clearBufferedHitstopInput();
      this.persistRunState();
      this.uiDirty = true;
    } else if (!paused && this.phase === 'paused') {
      this.phase = 'playing';
      this.uiDirty = true;
    }
    return this.getUIState();
  }

  public saveProgress(): void {
    if (this.phase === 'playing' || this.phase === 'paused' || this.phase === 'draft' || this.phase === 'shop') {
      this.persistRunState();
    }
  }

  public drainEvents(): CombatEvent[] {
    const out = this.ctx.events;
    this.ctx.events = [];
    return out;
  }

  public returnToTitle(): UIState {
    this.phase = 'title';
    this.draftState = null;
    this.shopState = null;
    this.bannerMessage = null;
    this.clearBufferedHitstopInput();
    this.uiDirty = true;
    return this.getUIState();
  }

  public dismissOnboarding(): UIState {
    if (!this.onboarding.dismissed) {
      this.onboarding.dismissed = true;
      this.uiDirty = true;
    }
    return this.getUIState();
  }

  public resetAllProgress(): UIState {
    clearAllStorage();
    this.meta = createDefaultMeta();
    this.settings = { ...DEFAULT_SETTINGS };
    this.selectedWeapon = 'katana';
    this.act = 1;
    this.roomInAct = 1;
    this.totalRoomIndex = 1;
    this.endless = false;
    this.endlessLoop = 0;
    this.waveIndex = 0;
    this.totalWaves = 2;
    this.roomCleared = false;
    this.eclipseIntensity = 0;
    this.pendingDraftElement = null;
    this.pendingDraftKind = null;
    this.draftState = null;
    this.shopState = null;
    this.draftRerollCount = 0;
    this.shopRerollCount = 0;
    this.bannerMessage = null;
    this.splitChildUids.clear();
    this.resetOnboardingState();
    this.clearBufferedHitstopInput();

    const arena = getArenaLayout(1, 1);
    const player = this.createFreshPlayer('katana', arena);
    this.ctx = this.createCombatContext(arena, player);
    this.phase = 'title';
    this.uiDirty = true;
    return this.getUIState();
  }

  public updateSettings(partial: Partial<GameSettings>): UIState {
    this.settings = { ...this.settings, ...partial };
    this.ctx.settings = this.settings;
    if (partial.godMode !== undefined) this.ctx.stats = this.computeStats(this.ctx.player);
    saveSettings(this.settings);
    this.uiDirty = true;
    return this.getUIState();
  }

  public getSettings(): GameSettings {
    return { ...this.settings };
  }

  public getMeta(): MetaProgress {
    return { ...this.meta };
  }

  /** Buys the next rank of a permanent upgrade. Only available outside a run. */
  public buyUpgrade(id: string): UIState {
    const cost = nextUpgradeCost(this.meta.upgrades, id);
    const canShop = this.phase === 'title' || this.phase === 'game_over' || this.phase === 'victory';
    if (!canShop || !getUpgradeDef(id) || cost === null || this.meta.ash < cost) {
      return this.getUIState();
    }
    this.meta = {
      ...this.meta,
      ash: this.meta.ash - cost,
      upgrades: { ...this.meta.upgrades, [id]: (this.meta.upgrades[id] ?? 0) + 1 },
    };
    saveMeta(this.meta);
    this.uiDirty = true;
    return this.getUIState();
  }

  public hasSavedRun(): boolean {
    return storageHasSavedRun();
  }

  private setBanner(text: string, accent: string, duration = 2.4): void {
    this.bannerMessage = { text, accent, timer: duration };
    this.uiDirty = true;
  }

  private recomputePlayerStats(adjustHpForMaxChange = true): void {
    const p = this.ctx.player;
    const prevMax = p.maxHp;
    const stats = this.computeStats(p);
    this.ctx.stats = stats;
    p.maxHp = stats.maxHp;
    if (adjustHpForMaxChange && stats.maxHp > prevMax) {
      p.hp = Math.min(p.maxHp, p.hp + (stats.maxHp - prevMax));
    } else if (p.hp > p.maxHp) {
      p.hp = p.maxHp;
    }
    p.maxDashCharges = stats.maxDashCharges;
    p.dashCharges = Math.min(p.maxDashCharges, Math.max(p.dashCharges, 1));
    p.dashCooldownMax = stats.dashCooldown;
    p.burrowCooldownMax = stats.burrowCooldown;
  }

  private enterRoom(
    act: 1 | 2 | 3,
    roomInAct: number,
    shouldSave: boolean,
    alreadyCleared = false,
  ): void {
    this.act = act;
    this.roomInAct = roomInAct;
    const arena = getArenaLayout(act, roomInAct, this.layoutSeed);
    this.ctx.arena = arena;
    this.ctx.enemies = [];
    this.splitChildUids.clear();
    this.ctx.slashArcs = [];
    this.ctx.projectiles = [];
    this.ctx.hazards = [];
    this.ctx.pickups = [];
    this.ctx.decals = [];
    this.ctx.doors = [];
    this.ctx.doorsOpen = false;
    this.ctx.pendingAftershocks = [];
    this.ctx.thermalPulseTimers.clear();
    this.ctx.hazardTickCooldowns.clear();
    this.ctx.hitstopTimer = 0;
    this.ctx.bulletTimeTimer = 0;
    this.ctx.killSlowTimer = 0;
    this.ctx.phantom = null;
    this.ctx.ultimate = null;
    this.ctx.dashStrikeQueued = false;
    this.ctx.dashStrikeWindow = 0;
    this.ctx.timeScale = 1.0;
    this.clearBufferedHitstopInput();
    this.plan = planRoom(act, roomInAct, this.layoutSeed, this.endlessLoop);
    const kind = roomInAct >= BOSS_ROOM ? 'purge' : this.plan.objective;
    const duration = kind === 'survive' ? SURVIVE_SECONDS : kind === 'bounty' ? BOUNTY_SECONDS : 0;
    this.objective = { kind, status: 'active', timeLeft: duration, duration };
    this.reinforceClock = 0;
    this.bonusDraft = false;
    this.chest = null;
    if (alreadyCleared) {
      this.objective.status = 'won';
      this.placeChest(this.pendingChest ?? 'done');
    }
    this.pendingChest = undefined;

    const p = this.ctx.player;
    p.x = arena.playerSpawn.x;
    p.y = arena.playerSpawn.y;
    p.vx = 0;
    p.vy = 0;
    p.aimAngle = -Math.PI * 0.5;
    p.attackState = 'idle';
    p.attackTimer = 0;
    p.attackBuffer = 0;
    p.dashTimer = 0;
    p.dashCharges = p.maxDashCharges;
    p.dashCooldown = 0;
    p.burrowState = 'none';
    p.burrowTimer = 0;
    p.iframeTimer = 0.35;

    // Room-start Cryo Aegis shield
    if (this.ctx.stats.roomStartShield > 0) {
      p.shield = Math.max(p.shield, this.ctx.stats.roomStartShield);
    }

    this.ctx.dodgeWindowTimer = 0;

    this.roomCleared = alreadyCleared;
    this.waveIndex = 0;
    this.roomCheckpoint = this.captureRunState();

    if (alreadyCleared) {
      this.totalWaves = roomInAct >= BOSS_ROOM ? 1 : this.plan.waves.length;
      this.waveIndex = this.totalWaves - 1;
    } else if (roomInAct >= BOSS_ROOM) {
      // Spawn Act Boss immediately!
      this.totalWaves = 1;
      const bossDef = getBossForAct(act);
      const scaling = this.scaling();
      const bosses = createBossInstances(
        () => this.ctx.nextEntityId++,
        bossDef.id,
        arena.bossSpawn,
        scaling,
        this.ctx.stats.enemyHpMult * bossHpFactor(this.moonTier),
      );
      this.ctx.enemies.push(...bosses);
      this.discoverCodex({ bosses: [bossDef.id] });
      this.setBanner(`首领现身 · ${bossDef.name}`, bossDef.accent, 3.0);
    } else {
      this.totalWaves = this.plan.waves.length;
      this.spawnWave(0);
      if (kind === 'bounty') this.markBounty();
      if (kind === 'champion') this.crownChampion();
      if (kind === 'ritual') this.raisePillars();
      if (kind !== 'purge') {
        const meta = OBJECTIVE_META[kind];
        this.setBanner(`${meta.name} · ${meta.brief}`, kind === 'cursed' ? PALETTE.emerald : PALETTE.gold, 3.2);
      }
    }

    if (shouldSave) {
      this.persistRunState();
    }
    this.uiDirty = true;
  }

  private spawnWave(waveIdx: number): void {
    const wave = this.plan.waves[waveIdx];
    if (wave) this.spawnEntries(wave);
  }

  private spawnEntries(wave: WaveSpawnEntry[]): void {
    const scaling = this.scaling();
    const spawns = shuffle(this.ctx.arena.enemySpawns);
    let spawnCursor = 0;
    const discovered: string[] = [];

    for (const entry of wave) {
      discovered.push(entry.defId);
      for (let i = 0; i < entry.count; i++) {
        // Pick a spawn point safely away from the player
        let pt = spawns[spawnCursor % spawns.length];
        for (let tries = 0; tries < spawns.length; tries++) {
          const candidate = spawns[(spawnCursor + tries) % spawns.length];
          if (distSq(candidate.x, candidate.y, this.ctx.player.x, this.ctx.player.y) > 135 * 135) {
            pt = candidate;
            spawnCursor = (spawnCursor + tries + 1) % spawns.length;
            break;
          }
        }

        const jitterX = (Math.random() - 0.5) * 32;
        const jitterY = (Math.random() - 0.5) * 32;
        const def = getEnemyDef(entry.defId);
        const pos = resolveArenaPosition(
          pt.x + jitterX,
          pt.y + jitterY,
          def.radius,
          this.ctx.arena,
        );

        const eliteChance = (entry.eliteChance ?? 0) + scaling.eliteChanceBonus;
        const elite = Math.random() < eliteChance;

        const inst = createEnemyInstance(
          this.ctx.nextEntityId++,
          entry.defId,
          pos.x,
          pos.y,
          scaling,
          this.ctx.stats.enemyHpMult,
          this.ctx.stats.enemyScaleMult,
          elite,
        );
        this.ctx.enemies.push(inst);
      }
    }

    this.discoverCodex({ enemies: discovered });
  }

  /** The toughest enemy of the first wave carries the bounty. */
  private markBounty(): void {
    const target = [...this.ctx.enemies].sort((a, b) => b.maxHp - a.maxHp)[0];
    if (!target) return;
    target.bounty = true;
    target.elite = true;
    target.name = `悬赏·${getEnemyDef(target.defId as EnemyArchetypeId).name}`;
    target.maxHp = Math.round(target.maxHp * 1.7);
    target.hp = target.maxHp;
    this.objective.targetUid = target.uid;
  }

  private crownChampion(): void {
    const { defId, hp } = CHAMPIONS[this.act];
    const c = this.ctx.enemies.find((e) => e.defId === defId);
    if (!c) return;
    c.bounty = true;
    c.elite = true;
    c.accent = PALETTE.gold;
    c.name = `先锋·${getEnemyDef(defId).name}`;
    c.scale *= 1.45;
    c.radius = Math.round(c.radius * 1.35);
    c.maxHp = c.hp = Math.round(hp * this.scaling().hpMult * this.ctx.stats.enemyHpMult);
    c.shield = 0;
    const at = resolveArenaPosition(480, 190, c.radius, this.ctx.arena);
    c.x = at.x;
    c.y = at.y;
    this.objective.targetUid = c.uid;
    this.championClock = 3.2;
    this.championCalls = 0;
  }

  private raisePillars(): void {
    const spots = [...this.ctx.arena.enemySpawns].sort((a, b) => a.x - b.x);
    // Left, right and the middle one furthest from the hero
    const middle = spots.slice(1, -1).sort((a, b) => a.y - b.y)[0];
    const scaling = this.scaling();
    for (const at of [spots[0], middle, spots[spots.length - 1]].slice(0, RITUAL_PILLARS)) {
      const pos = resolveArenaPosition(at.x, at.y, 24, this.ctx.arena);
      const e = createEnemyInstance(this.ctx.nextEntityId++, 'obelisk', pos.x, pos.y, scaling, this.ctx.stats.enemyHpMult, this.ctx.stats.enemyScaleMult);
      e.bounty = true;
      e.name = '祭坛';
      e.hp = e.maxHp = Math.round(e.maxHp * 2.6);
      this.ctx.enemies.push(e);
    }
    this.objective.left = RITUAL_PILLARS;
    this.discoverCodex({ enemies: ['obelisk'] });
  }

  /** Burns away whoever is left, without a payout. */
  private banishRest(): void {
    for (const e of this.ctx.enemies) {
      e.alive = false;
      this.ctx.events.push({ type: 'enemy_die', x: e.x, y: e.y, defId: e.defId, isBoss: false, color: e.accent, uid: e.uid, vx: 0, vy: 0 });
    }
    this.ctx.enemies = [];
  }

  /** Keeps a crowd of `cap` around, one newcomer at a time. */
  private reinforce(dt: number, cap: number, every: number): void {
    const crowd = this.ctx.enemies.filter((e) => !e.bounty);
    this.reinforceClock -= dt;
    if (crowd.length >= cap || (this.reinforceClock > 0 && crowd.length >= 2)) return;
    this.reinforceClock = every;
    const defId = this.plan.pool[Math.floor(Math.random() * this.plan.pool.length)];
    const heavy = crowd.filter((e) => getEnemyDef(e.defId as EnemyArchetypeId).hp > 100).length;
    const light = this.plan.pool.filter((id) => getEnemyDef(id).hp <= 100);
    this.spawnEntries([{ defId: heavy >= 2 ? light[Math.floor(Math.random() * light.length)] : defId, count: 1 }]);
  }

  /** The champion bursts into a ring of bullets every few seconds and calls for help twice. */
  private tickChampion(dt: number): void {
    const c = this.ctx.enemies.find((e) => e.uid === this.objective.targetUid);
    if (!c) return;
    const ratio = c.hp / c.maxHp;
    if (ratio < [0.66, 0.33][this.championCalls]) {
      this.championCalls += 1;
      const light = this.plan.pool.filter((id) => getEnemyDef(id).hp <= 100);
      this.spawnEntries([{ defId: light[Math.floor(Math.random() * light.length)], count: 2 + (this.act > 1 ? 1 : 0) }]);
      this.setBanner('先锋召来援军！', PALETTE.crimson, 1.8);
    }
    if (c.frozenTimer > 0 || c.state === 'stunned') return;
    this.championClock -= dt;
    if (this.championClock > 0) return;
    this.championClock = ratio < 0.5 ? 3.4 : 4.6;
    const count = 8 + this.act * 2;
    const turn = Math.random() * Math.PI;
    const damage = getEnemyDef(c.defId as EnemyArchetypeId).damage * this.scaling().damageMult * 0.7;
    for (let i = 0; i < count; i++) spawnEnemyProjectile(this.ctx, c.x, c.y, turn + (Math.PI * 2 * i) / count, 215, damage, PALETTE.crimsonBright, 9);
    this.ctx.events.push({ type: 'explosion', x: c.x, y: c.y, radius: 70, damage: 0, color: PALETTE.crimsonBright });
  }

  private placeChest(state: CursedChest['state']): void {
    if (this.objective.kind !== 'cursed' && this.objective.kind !== 'champion') return;
    const at = resolveArenaPosition(480, 330, 62, this.ctx.arena);
    this.chest = { x: at.x, y: at.y, state };
  }

  private reportObjective(text: string, won: boolean, x: number, y: number): void {
    this.objective.status = won ? 'won' : 'lost';
    this.ctx.events.push({ type: 'objective', x, y, text, won });
    this.setBanner(text, won ? PALETTE.gold : PALETTE.crimson, 2.4);
    this.uiDirty = true;
  }

  /** Runs the timers of survival and bounty rooms. */
  private tickObjective(dt: number): void {
    const o = this.objective;
    if (this.roomCleared || o.status !== 'active' || !this.ctx.player.alive) return;
    if (o.kind === 'bounty') {
      o.timeLeft = Math.max(0, o.timeLeft - dt);
      if (o.timeLeft === 0) {
        const t = this.ctx.enemies.find((e) => e.uid === o.targetUid);
        this.reportObjective('悬赏逾期 · 赏金大减', false, t?.x ?? 480, t?.y ?? 300);
      }
    } else if (o.kind === 'survive') {
      o.timeLeft = Math.max(0, o.timeLeft - dt);
      if (o.timeLeft === 0) {
        // Moonset: whatever is left burns away without paying out
        this.banishRest();
        this.reportObjective('月落 · 你撑过了围城！', true, this.ctx.player.x, this.ctx.player.y);
        this.earnGold(18 + this.act * 6);
        return;
      }
      if (o.timeLeft > 3) this.reinforce(dt, 4 + this.act + (this.roomInAct > 1 ? 1 : 0), 2.3);
    } else if (o.kind === 'ritual') {
      if (o.left === 0) {
        this.banishRest();
        this.reportObjective('大阵已破！', true, this.ctx.player.x, this.ctx.player.y);
        this.earnGold(18 + this.act * 6);
      } else this.reinforce(dt, 3 + this.act, 2.6);
    } else if (o.kind === 'champion') this.tickChampion(dt);
  }

  private earnGold(amount: number): void {
    const gold = Math.round(amount * this.ctx.stats.goldGainMult);
    this.ctx.player.gold += gold;
    this.ctx.telemetry.goldEarned += gold;
  }

  /** Striking the chest shuts the doors and calls its guards. */
  private tickChest(): void {
    const c = this.chest;
    if (!c || c.state !== 'ready' || !this.roomCleared || !this.ctx.doorsOpen) return;
    const p = this.ctx.player;
    const struck = this.ctx.events.some((e) => e.type === 'slash') && distSq(p.x, p.y, c.x, c.y) < 92 * 92;
    if (!struck) return;
    c.state = 'ambush';
    this.pendingDoors = this.ctx.doors.map((d) => d.rewardType) as [DoorRewardType, DoorRewardType];
    this.ctx.doors = [];
    this.ctx.doorsOpen = false;
    this.roomCleared = false;
    const strong = this.plan.pool.filter((id) => getEnemyDef(id).hp >= 60);
    const picks = shuffle(strong).slice(0, 2);
    this.spawnEntries(picks.map((defId) => ({ defId, count: 1, eliteChance: 1 })));
    this.spawnEntries([{ defId: this.plan.pool[0], count: 2 }]);
    this.ctx.events.push({ type: 'chest_open', x: c.x, y: c.y });
    this.setBanner('诅咒苏醒 · 击败伏兵，神佑归你！', PALETTE.crimson, 2.4);
    this.uiDirty = true;
  }

  private onAmbushCleared(): void {
    this.roomCleared = true;
    this.chest!.state = 'won';
    this.ctx.hazards = [];
    this.ctx.projectiles = [];
    this.ctx.doors = this.buildPortalDoors(this.pendingDoors);
    this.ctx.doorsOpen = true;
    this.objective.status = 'won';
    this.persistRunState();
    this.openBonusDraft();
  }

  private openBonusDraft(): void {
    this.draftRerollCount = 0;
    this.openElementalDraft(shuffle<ElementId>(['ember', 'volt', 'frost', 'blood'])[0]);
    this.bonusDraft = true;
    this.labelBonusDraft();
    this.uiDirty = true;
  }

  private labelBonusDraft(): void {
    if (!this.bonusDraft || !this.draftState) return;
    this.draftState.subtitle = `${this.objective.kind === 'champion' ? '先锋的遗物' : '诅咒宝箱的馈赠'} · 选完仍可踏入传送门`;
  }

  private getNewlyUnlockedDuosForElement(element: ElementId, sampleBoonId?: string): DuoBoonDef[] {
    const activeBoons = this.ctx.player.activeBoons;
    const activeDuos = this.ctx.player.activeDuos;
    const currentIds = new Set(getEligibleDuos(activeBoons, activeDuos).map((d) => d.id));
    const probeId = sampleBoonId ?? getBoonsByElement(element)[0]?.id;
    if (!probeId) return [];
    const simulated = getEligibleDuos([...activeBoons, probeId], activeDuos);
    return simulated.filter((d) => !currentIds.has(d.id));
  }

  private getDoorSynergyHint(rewardType: DoorRewardType): string | undefined {
    if (
      rewardType !== 'ember' &&
      rewardType !== 'volt' &&
      rewardType !== 'frost' &&
      rewardType !== 'blood'
    ) {
      return undefined;
    }
    const eligibleNow = getEligibleDuos(
      this.ctx.player.activeBoons,
      this.ctx.player.activeDuos,
    ).filter((d) => d.elements[0] === rewardType || d.elements[1] === rewardType);
    if (eligibleNow.length > 0) {
      return `✦ 可触发双重神佑 · ${eligibleNow[0].name}`;
    }
    const newlyUnlocked = this.getNewlyUnlockedDuosForElement(rewardType);
    if (newlyUnlocked.length > 0) {
      return `✦ 凑齐双系 · ${newlyUnlocked[0].name}`;
    }
    return undefined;
  }

  private buildPortalDoors(fixed?: [DoorRewardType, DoorRewardType]): PortalDoor[] {
    const makeDoor = (side: 'left' | 'right', rewardType: DoorRewardType): PortalDoor => {
      const rect = side === 'left' ? DOOR_LEFT_RECT : DOOR_RIGHT_RECT;
      const meta = DOOR_REWARD_META[rewardType];
      const synergyHint = this.getDoorSynergyHint(rewardType);
      return {
        side,
        x: rect.x,
        y: rect.y,
        width: rect.width,
        height: rect.height,
        rewardType,
        label: meta.label,
        sublabel: meta.sublabel,
        accent: meta.accent,
        icon: meta.icon,
        openProgress: 0,
        hovered: false,
        ...(synergyHint ? { synergyHint } : {}),
      };
    };

    if (fixed) {
      const doors = [makeDoor('left', fixed[0]), makeDoor('right', fixed[1])];
      if (this.roomInAct === ROOMS_PER_ACT) doors[1].sublabel = '随后迎战首领';
      return doors;
    }

    const elements: DoorRewardType[] = ['ember', 'volt', 'frost', 'blood'];
    const hpRatio = this.ctx.player.hp / this.ctx.player.maxHp;

    // Right before the boss: Left = Boss Gate (direct +25% heal), Right = Forge/Shop before Boss!
    if (this.roomInAct === ROOMS_PER_ACT) {
      const rightType: DoorRewardType =
        this.ctx.player.gold >= 50 ? 'shop' : hpRatio < 0.55 ? 'heal' : 'forge';
      const rightDoor = makeDoor('right', rightType);
      rightDoor.sublabel = '随后迎战首领';
      return [makeDoor('left', 'boss'), rightDoor];
    }

    // After Act 1 or Act 2 Boss clear: high-impact rewards!
    if (this.roomInAct === BOSS_ROOM) {
      const leftType = shuffle(elements)[0];
      const rightType: DoorRewardType = Math.random() < 0.5 ? 'forge' : 'chaos';
      return [makeDoor('left', leftType), makeDoor('right', rightType)];
    }

    // Every second room: reliably offer Black-Market Shop or Heal alongside an Elemental/Chaos/Forge door
    if (this.roomInAct % 2 === 0) {
      const leftPool: DoorRewardType[] = [...elements, 'chaos', 'forge'];
      const leftType = shuffle(leftPool)[0];
      const rightType: DoorRewardType = hpRatio < 0.5 && this.ctx.player.gold < 45 ? 'heal' : 'shop';
      return [makeDoor('left', leftType), makeDoor('right', rightType)];
    }

    // Otherwise: two distinct build-defining rewards (e.g. Elemental vs Elemental/Chaos/Forge)
    const pool: DoorRewardType[] = [...elements, 'chaos', 'forge'];
    const picked = shuffle(pool);
    return [makeDoor('left', picked[0]), makeDoor('right', picked[1])];
  }

  private onRoomCleared(): void {
    this.roomCleared = true;
    if (this.settings.hitstop) this.ctx.killSlowTimer = this.roomInAct >= BOSS_ROOM ? 0.95 : 0.5;
    if (this.objective.kind === 'purge' || this.objective.kind === 'cursed') this.objective.status = 'won';
    const spoils = this.objective.kind === 'champion';
    this.placeChest(spoils ? 'won' : 'ready');
    this.ctx.telemetry.roomsCleared += 1;
    this.ctx.hazards = [];
    this.ctx.projectiles = [];

    // Blood Chalice room-clear heal
    if (this.ctx.stats.roomClearHeal > 0) {
      healPlayer(this.ctx.player, this.ctx.stats.roomClearHeal);
    }

    this.ctx.events.push({
      type: 'room_clear',
      act: this.act,
      roomInAct: this.roomInAct,
    });

    // Act 3 Final Boss defeated -> Victory!
    if (this.act === 3 && this.roomInAct >= BOSS_ROOM && !this.endless) {
      this.handleRunVictory();
      return;
    }

    this.ctx.doors = this.buildPortalDoors();
    this.ctx.doorsOpen = true;
    this.persistRunState();
    if (spoils) {
      this.openBonusDraft();
      return;
    }
    this.setBanner(
      this.chest ? '肃清！斩开诅咒宝箱，或踏入传送门' : '房间肃清 · 选择前路',
      PALETTE.gold,
      3.2,
    );
    this.uiDirty = true;
  }

  private finishRun(victory: boolean): void {
    clearSavedRun();
    this.roomCheckpoint = null;
    const ashBefore = this.meta.ash;
    this.meta = recordRunToMeta(this.meta, this.buildRunRecord(victory));
    this.lastAshEarned = this.meta.ash - ashBefore;
    if (!victory && this.settings.godMode) {
      this.meta = { ...this.meta, assistDeaths: this.meta.assistDeaths + 1 };
      saveMeta(this.meta);
    }
  }

  /** Undying Ember: spend a revive instead of ending the run. */
  private tryRevive(): boolean {
    if (this.revivesLeft <= 0) return false;
    this.revivesLeft -= 1;
    const p = this.ctx.player;
    p.alive = true;
    p.hp = Math.max(1, Math.round(p.maxHp * 0.4));
    p.iframeTimer = 1.6;
    this.ctx.projectiles = this.ctx.projectiles.filter((pr) => pr.owner !== 'enemy');
    this.ctx.hazards = this.ctx.hazards.filter((h) => h.owner !== 'enemy');
    this.ctx.events.push({ type: 'revive', x: p.x, y: p.y });
    this.setBanner('不灭余烬 · 你从灰烬中重燃！', PALETTE.emberHot, 2.4);
    return true;
  }

  private handleRunVictory(): void {
    this.phase = 'victory';
    // The clock stops with the run, so the last boss would hang in its final hitstop instead of bursting
    this.ctx.hitstopTimer = 0;
    this.ctx.killSlowTimer = 0;
    this.ctx.timeScale = 0.65;
    this.ctx.doorsOpen = false;
    this.ctx.doors = [];
    this.finishRun(true);

    this.ctx.events.push({
      type: 'victory',
      score: Math.round(this.ctx.telemetry.score),
      act: this.act,
    });
    this.uiDirty = true;
  }

  private handleRunDefeat(): void {
    this.phase = 'game_over';
    this.ctx.doorsOpen = false;
    this.finishRun(false);

    this.ctx.events.push({
      type: 'game_over',
      score: Math.round(this.ctx.telemetry.score),
      act: this.act,
      roomInAct: this.roomInAct,
    });
    this.uiDirty = true;
  }

  private buildRunRecord(victory: boolean): RunRecord {
    return {
      id: this.runId,
      timestamp: Date.now(),
      weaponId: this.ctx.player.weaponId,
      victory,
      endlessLoop: this.endlessLoop,
      actReached: this.act,
      roomReached: this.totalRoomIndex,
      score: Math.round(this.ctx.telemetry.score),
      peakStyle: this.ctx.telemetry.peakStyleRank,
      parries: this.ctx.telemetry.parries,
      perfectDodges: this.ctx.telemetry.perfectDodges,
      kills: this.ctx.telemetry.kills,
      durationSec: Math.round(this.ctx.telemetry.elapsedSeconds),
      ashEarned: computeAshReward(
        this.ctx.telemetry.roomsCleared,
        this.ctx.telemetry.kills,
        victory || this.endlessLoop > 0,
        this.moonTier,
      ),
      moonTier: this.moonTier,
    };
  }

  private advanceToNextRoom(): void {
    this.draftState = null;
    this.shopState = null;
    this.pendingDraftElement = null;
    this.pendingDraftKind = null;
    this.totalRoomIndex += 1;

    let nextAct = this.act;
    let nextRoom = this.roomInAct + 1;
    let enteredNewAct = false;

    if (nextRoom > BOSS_ROOM) {
      nextRoom = 1;
      enteredNewAct = true;
      if (this.act < 3) {
        nextAct = (this.act + 1) as 1 | 2 | 3;
      } else {
        // Endless loop wrap
        this.endlessLoop += 1;
        nextAct = 1;
      }
    }

    if (enteredNewAct) {
      healPlayer(this.ctx.player, Math.round(this.ctx.player.maxHp * 0.35));
    }

    this.enterRoom(nextAct, nextRoom, true);
    this.phase = 'playing';
    this.uiDirty = true;
  }

  public chooseDoor(side: 'left' | 'right'): UIState {
    if (this.phase !== 'playing' || !this.ctx.doorsOpen) {
      return this.getUIState();
    }
    const door = this.ctx.doors.find((d) => d.side === side);
    if (!door) return this.getUIState();

    // Auto-collect any remaining pickups on the floor
    for (const pk of this.ctx.pickups) {
      if (pk.kind === 'gold') {
        this.ctx.player.gold += pk.value;
        this.ctx.telemetry.goldEarned += pk.value;
      } else if (pk.kind === 'heal') {
        healPlayer(this.ctx.player, pk.value);
      } else if (pk.kind === 'ult_orb') {
        addUltCharge(this.ctx, pk.value);
      }
    }
    this.ctx.pickups = [];

    this.ctx.doorsOpen = false;
    this.ctx.events.push({
      type: 'door_enter',
      side,
      rewardType: door.rewardType,
    });

    const reward = door.rewardType;
    if (reward === 'ember' || reward === 'volt' || reward === 'frost' || reward === 'blood') {
      this.draftRerollCount = 0;
      this.openElementalDraft(reward);
    } else if (reward === 'chaos') {
      this.draftRerollCount = 0;
      this.openChaosDraft();
    } else if (reward === 'forge') {
      this.draftRerollCount = 0;
      this.openForgeDraft();
    } else if (reward === 'shop') {
      this.shopRerollCount = 0;
      this.openShop();
    } else if (reward === 'heal') {
      const healAmt = Math.round(this.ctx.player.maxHp * 0.45);
      healPlayer(this.ctx.player, healAmt);
      this.ctx.player.shield = Math.min(120, this.ctx.player.shield + 25);
      this.setBanner(`血月圣泉滋养：生命 +${healAmt}，护盾 +25`, PALETTE.emerald, 2.5);
      this.advanceToNextRoom();
    } else if (reward === 'boss') {
      const healAmt = Math.round(this.ctx.player.maxHp * 0.25);
      healPlayer(this.ctx.player, healAmt);
      this.advanceToNextRoom();
    }

    this.uiDirty = true;
    return this.getUIState();
  }

  private openElementalDraft(element: ElementId): void {
    this.pendingDraftElement = element;
    this.pendingDraftKind = 'boon';
    const meta = ELEMENT_META[element];
    const options: DraftOption[] = [];

    // Check for eligible Duo Boon involving this element!
    const eligibleDuos = getEligibleDuos(this.ctx.player.activeBoons, this.ctx.player.activeDuos).filter(
      (d) => d.elements[0] === element || d.elements[1] === element,
    );
    if (eligibleDuos.length > 0) {
      const duo = eligibleDuos[Math.floor(Math.random() * eligibleDuos.length)];
      const elA = ELEMENT_META[duo.elements[0]].name;
      const elB = ELEMENT_META[duo.elements[1]].name;
      options.push({
        id: duo.id,
        kind: 'duo',
        name: duo.name,
        nameEn: duo.nameEn,
        subtitle: '双重神佑',
        description: duo.description,
        rarity: 'duo',
        elements: duo.elements,
        color: duo.color,
        accent: duo.accent,
        icon: duo.icon,
        tag: '双重神佑',
        synergyHint: `${elA}+${elB} 双系协同`,
      });
    }

    const pool = shuffle(
      getBoonsByElement(element).filter(
        (b) => countBoonStacks(this.ctx.player.activeBoons, b.id) < b.maxStacks,
      ),
    );
    const fallbackPool = pool.length >= 3 ? pool : shuffle(getBoonsByElement(element));
    // Until the hero owns one of this patron's techniques, every offer includes one
    const owned = this.ctx.player.activeBoons;
    if (!fallbackPool.some((b) => b.technique && owned.includes(b.id))) {
      const at = fallbackPool.findIndex((b) => b.technique && !owned.includes(b.id));
      if (at > 0) fallbackPool.unshift(...fallbackPool.splice(at, 1));
    }

    for (const b of fallbackPool) {
      if (options.length >= 3) break;
      if (options.some((o) => o.id === b.id)) continue;
      const stacks = countBoonStacks(this.ctx.player.activeBoons, b.id);
      const newlyUnlocked = this.getNewlyUnlockedDuosForElement(b.element, b.id);
      const synergyHint =
        newlyUnlocked.length > 0 ? `可解锁双重神佑 · ${newlyUnlocked[0].name}` : undefined;
      options.push({
        id: b.id,
        kind: 'boon',
        name: b.name,
        nameEn: b.nameEn,
        subtitle: `${meta.patron} · ${b.shortStat}`,
        description: b.description,
        rarity: b.rarity,
        element: b.element,
        color: b.color,
        accent: meta.accent,
        icon: b.icon,
        tag: meta.name,
        stackCount: stacks,
        technique: Boolean(b.technique),
        ...(synergyHint ? { synergyHint } : {}),
      });
    }

    const rerollCost = 20 + this.draftRerollCount * 15;
    this.draftState = {
      kind: 'boon',
      title: `${meta.name}神佑 · ${meta.patron}`,
      subtitle: '选择一份赐福',
      accent: meta.color,
      options,
      rerollCost,
      canReroll: this.ctx.player.gold >= rerollCost,
    };
    this.phase = 'draft';
  }

  private openChaosDraft(): void {
    this.pendingDraftElement = null;
    this.pendingDraftKind = 'chaos';
    const available = shuffle(
      CHAOS_CONTRACTS.filter((c) => !this.ctx.player.activeChaos.includes(c.id)),
    );
    const source = available.length >= 3 ? available : shuffle(CHAOS_CONTRACTS);

    const options: DraftOption[] = source.slice(0, 3).map((c) => ({
      id: c.id,
      kind: 'chaos',
      name: c.name,
      nameEn: c.nameEn,
      subtitle: '混沌契约',
      description: c.upside,
      downside: c.downside,
      rarity: 'chaos',
      color: c.accent,
      accent: PALETTE.emerald,
      icon: c.icon,
      tag: '混沌契约',
    }));

    const rerollCost = 20 + this.draftRerollCount * 15;
    this.draftState = {
      kind: 'chaos',
      title: '混沌契约',
      subtitle: '强大的力量，都有代价',
      accent: PALETTE.emerald,
      options,
      rerollCost,
      canReroll: this.ctx.player.gold >= rerollCost,
    };
    this.phase = 'draft';
  }

  private openForgeDraft(): void {
    this.pendingDraftElement = null;
    this.pendingDraftKind = 'forge';
    const weapon = getWeaponDef(this.ctx.player.weaponId);
    const mods = getWeaponModsForWeapon(this.ctx.player.weaponId);
    const unowned = shuffle(mods.filter((m) => !this.ctx.player.weaponMods.includes(m.id)));
    const source = unowned.length >= 3 ? unowned : shuffle(mods);

    const options: DraftOption[] = source.slice(0, 3).map((m) => ({
      id: m.id,
      kind: 'forge',
      name: m.name,
      nameEn: m.nameEn,
      subtitle: `${m.tag} · ${m.shortStat}`,
      description: m.description,
      rarity: 'forge',
      color: m.accent,
      accent: PALETTE.gold,
      icon: m.icon,
      tag: '锻造改造',
    }));

    const rerollCost = 25 + this.draftRerollCount * 15;
    this.draftState = {
      kind: 'forge',
      title: `灰烬铁砧 · ${weapon.name}改造`,
      subtitle: '选择一项武器改造',
      accent: PALETTE.gold,
      options,
      rerollCost,
      canReroll: this.ctx.player.gold >= rerollCost,
    };
    this.phase = 'draft';
  }

  public pickDraftOption(optionId: string): UIState {
    if (this.phase !== 'draft' || !this.draftState) return this.getUIState();
    const opt = this.draftState.options.find((o) => o.id === optionId);
    if (!opt) return this.getUIState();

    this.applyDraftChoice(opt);
    if (this.bonusDraft) {
      this.bonusDraft = false;
      this.draftState = null;
      this.chest!.state = 'done';
      this.phase = 'playing';
      this.persistRunState();
      this.uiDirty = true;
      return this.getUIState();
    }
    this.advanceToNextRoom();
    return this.getUIState();
  }

  private applyDraftChoice(opt: DraftOption): void {
    const p = this.ctx.player;
    if (opt.kind === 'boon') {
      p.activeBoons.push(opt.id);
      this.discoverCodex({ boons: [opt.id] });
    } else if (opt.kind === 'duo') {
      if (!p.activeDuos.includes(opt.id)) p.activeDuos.push(opt.id);
      this.discoverCodex({ duos: [opt.id] });
    } else if (opt.kind === 'chaos') {
      if (!p.activeChaos.includes(opt.id)) p.activeChaos.push(opt.id);
      this.discoverCodex({ chaos: [opt.id] });
    } else if (opt.kind === 'forge') {
      if (!p.weaponMods.includes(opt.id)) p.weaponMods.push(opt.id);
      this.discoverCodex({ mods: [opt.id] });
    }

    this.recomputePlayerStats(true);
    this.ctx.events.push({
      type: 'boon_pick',
      id: opt.id,
      name: opt.name,
      color: opt.color,
      isDuo: opt.kind === 'duo',
      isChaos: opt.kind === 'chaos',
    });
    this.setBanner(`获得赐福：${opt.name}`, opt.color, 2.4);
  }

  public rerollDraft(): UIState {
    if (this.phase !== 'draft' || !this.draftState) return this.getUIState();
    if (this.ctx.player.gold < this.draftState.rerollCost) return this.getUIState();

    this.ctx.player.gold -= this.draftState.rerollCost;
    this.draftRerollCount += 1;

    if (this.pendingDraftKind === 'boon' && this.pendingDraftElement) {
      this.openElementalDraft(this.pendingDraftElement);
      this.labelBonusDraft();
    } else if (this.pendingDraftKind === 'chaos') {
      this.openChaosDraft();
    } else if (this.pendingDraftKind === 'forge') {
      this.openForgeDraft();
    }
    this.uiDirty = true;
    return this.getUIState();
  }

  private openShop(): void {
    const offers: ShopOffer[] = [];
    const p = this.ctx.player;

    // 1. Random Elemental Boon
    const availableBoons = shuffle(
      BOONS.filter((b) => countBoonStacks(p.activeBoons, b.id) < b.maxStacks),
    );
    if (availableBoons.length > 0) {
      const b = availableBoons[0];
      offers.push({
        offerId: `shop_boon_${b.id}_${this.shopRerollCount}`,
        kind: 'boon',
        name: b.name,
        nameEn: b.nameEn,
        description: b.description,
        price: b.rarity === 'epic' ? 75 : b.rarity === 'rare' ? 58 : 44,
        accent: b.color,
        icon: b.icon,
        purchased: false,
        boonId: b.id,
      });
    }

    // 2. Weapon Forge Mod
    const availableMods = shuffle(
      getWeaponModsForWeapon(p.weaponId).filter((m) => !p.weaponMods.includes(m.id)),
    );
    if (availableMods.length > 0) {
      const m = availableMods[0];
      offers.push({
        offerId: `shop_mod_${m.id}_${this.shopRerollCount}`,
        kind: 'forge',
        name: m.name,
        nameEn: m.nameEn,
        description: m.description,
        price: 68,
        accent: m.accent,
        icon: m.icon,
        purchased: false,
        modId: m.id,
      });
    }

    // 3. Shop Relic
    const availableRelics = shuffle(SHOP_RELICS.filter((r) => !p.activeRelics.includes(r.id)));
    const relic = availableRelics[0] ?? shuffle(SHOP_RELICS)[0];
    offers.push({
      offerId: `shop_relic_${relic.id}_${this.shopRerollCount}`,
      kind: 'relic',
      name: relic.name,
      nameEn: relic.nameEn,
      description: relic.description,
      price: relic.price,
      accent: relic.accent,
      icon: relic.icon,
      purchased: false,
      relicId: relic.id,
    });

    // 4. Crimson Draught (Heal)
    offers.push({
      offerId: `shop_heal_${this.shopRerollCount}`,
      kind: 'heal',
      name: '血月精酿',
      nameEn: 'CRIMSON TONIC',
      description: '立刻恢复 45 点生命值，并补充 15 点临时护盾。',
      price: 30,
      accent: PALETTE.emerald,
      icon: 'potion',
      purchased: false,
    });

    // 5. Vitality Heart (+20 Max HP)
    offers.push({
      offerId: `shop_maxhp_${this.shopRerollCount}`,
      kind: 'max_hp',
      name: '焦铁心核',
      nameEn: 'IRON HEART',
      description: '生命上限 +20 并恢复 25 生命，再得 25 点寒曜护盾与 35% 奥义充能。',
      price: 38,
      accent: PALETTE.crimson,
      icon: 'heart',
      purchased: false,
    });

    const rerollCost = 18 + this.shopRerollCount * 12;
    this.shopState = {
      title: '黑市秘商',
      subtitle: '以血战金币换取强力圣物、锻造与生命补给',
      offers,
      rerollCost,
      canReroll: p.gold >= rerollCost,
    };
    this.phase = 'shop';
  }

  public buyShopOffer(offerId: string): UIState {
    if (this.phase !== 'shop' || !this.shopState) return this.getUIState();
    const offer = this.shopState.offers.find((o) => o.offerId === offerId);
    if (!offer || offer.purchased || this.ctx.player.gold < offer.price) {
      return this.getUIState();
    }

    const p = this.ctx.player;
    p.gold -= offer.price;
    offer.purchased = true;

    if (offer.kind === 'boon' && offer.boonId) {
      p.activeBoons.push(offer.boonId);
      this.discoverCodex({ boons: [offer.boonId] });
      this.recomputePlayerStats(true);
    } else if (offer.kind === 'forge' && offer.modId) {
      if (!p.weaponMods.includes(offer.modId)) p.weaponMods.push(offer.modId);
      this.discoverCodex({ mods: [offer.modId] });
      this.recomputePlayerStats(true);
    } else if (offer.kind === 'relic' && offer.relicId) {
      p.activeRelics.push(offer.relicId);
      const relicDef = getRelicById(offer.relicId);
      this.recomputePlayerStats(true);
      if (relicDef) {
        const eff = relicDef.effects;
        if (typeof eff.instantHeal === 'number') healPlayer(p, eff.instantHeal);
        if (typeof eff.instantShield === 'number') p.shield = Math.min(140, p.shield + eff.instantShield);
        if (typeof eff.instantUltFill === 'number') addUltCharge(this.ctx, eff.instantUltFill);
      }
    } else if (offer.kind === 'heal') {
      healPlayer(p, 45);
      p.shield = Math.min(140, p.shield + 15);
    } else if (offer.kind === 'max_hp') {
      // The larger pool arrives filled
      p.bonusMaxHp += 20;
      this.recomputePlayerStats(true);
      healPlayer(p, 5);
      p.shield = Math.min(140, p.shield + 25);
      addUltCharge(this.ctx, 35);
    } else if (offer.kind === 'chaos' && offer.chaosId) {
      if (!p.activeChaos.includes(offer.chaosId)) p.activeChaos.push(offer.chaosId);
      this.discoverCodex({ chaos: [offer.chaosId] });
      this.recomputePlayerStats(true);
    }

    this.shopState.canReroll = p.gold >= this.shopState.rerollCost;
    this.ctx.events.push({
      type: 'shop_buy',
      name: offer.name,
      price: offer.price,
    });
    this.uiDirty = true;
    return this.getUIState();
  }

  public rerollShop(): UIState {
    if (this.phase !== 'shop' || !this.shopState) return this.getUIState();
    if (this.ctx.player.gold < this.shopState.rerollCost) return this.getUIState();
    this.ctx.player.gold -= this.shopState.rerollCost;
    this.shopRerollCount += 1;
    this.openShop();
    this.uiDirty = true;
    return this.getUIState();
  }

  public leaveShop(): UIState {
    if (this.phase !== 'shop') return this.getUIState();
    this.advanceToNextRoom();
    return this.getUIState();
  }

  private discoverCodex(updates: {
    boons?: string[];
    duos?: string[];
    chaos?: string[];
    mods?: string[];
    enemies?: string[];
    bosses?: string[];
  }): void {
    let changed = false;
    const next = { ...this.meta };

    if (updates.boons) {
      const m = mergeUnique(next.discoveredBoons, updates.boons);
      if (m !== next.discoveredBoons) {
        next.discoveredBoons = m;
        changed = true;
      }
    }
    if (updates.duos) {
      const m = mergeUnique(next.discoveredDuos, updates.duos);
      if (m !== next.discoveredDuos) {
        next.discoveredDuos = m;
        changed = true;
      }
    }
    if (updates.chaos) {
      const m = mergeUnique(next.discoveredChaos, updates.chaos);
      if (m !== next.discoveredChaos) {
        next.discoveredChaos = m;
        changed = true;
      }
    }
    if (updates.mods) {
      const m = mergeUnique(next.discoveredMods, updates.mods);
      if (m !== next.discoveredMods) {
        next.discoveredMods = m;
        changed = true;
      }
    }
    if (updates.enemies) {
      const m = mergeUnique(next.discoveredEnemies, updates.enemies);
      if (m !== next.discoveredEnemies) {
        next.discoveredEnemies = m;
        changed = true;
      }
    }
    if (updates.bosses) {
      const m = mergeUnique(next.discoveredBosses, updates.bosses);
      if (m !== next.discoveredBosses) {
        next.discoveredBosses = m;
        changed = true;
      }
    }

    if (changed) {
      this.meta = next;
      saveMeta(this.meta);
    }
  }

  /**
   * Mid-fight saves write the room-entrance checkpoint, and cleared rooms are saved as cleared.
   * Saving live gold next to a room that respawns would let players farm it by quitting.
   */
  private persistRunState(): void {
    const data = this.roomCleared ? this.captureRunState() : this.roomCheckpoint;
    if (data) saveRun(data);
  }

  private captureRunState(): SavedRunData {
    const p = this.ctx.player;
    const [left, right] = this.ctx.doors;
    return {
      version: 2,
      savedAt: Date.now(),
      weaponId: p.weaponId,
      act: this.act,
      roomInAct: this.roomInAct,
      totalRoomIndex: this.totalRoomIndex,
      endless: this.endless,
      endlessLoop: this.endlessLoop,
      hp: p.hp,
      maxHp: p.maxHp,
      shield: p.shield,
      gold: p.gold,
      ultCharge: p.ultCharge,
      activeBoons: [...p.activeBoons],
      activeDuos: [...p.activeDuos],
      activeChaos: [...p.activeChaos],
      weaponMods: [...p.weaponMods],
      activeRelics: [...p.activeRelics],
      bonusMaxHp: p.bonusMaxHp,
      telemetry: { ...this.ctx.telemetry },
      runId: this.runId,
      layoutSeed: this.layoutSeed,
      revivesLeft: this.revivesLeft,
      roomCleared: this.roomCleared,
      ...(this.chest && this.chest.state !== 'ambush' ? { chest: this.chest.state } : {}),
      ...(left && right ? { doorRewards: [left.rewardType, right.rewardType] } : {}),
    };
  }

  public tick(rawDtInput: number, input: InputState = EMPTY_INPUT): TickResult {
    const rawDt = Math.max(0, Math.min(0.05, rawDtInput));
    this.ctx.events = [];
    let uiChanged = this.uiDirty;
    this.uiDirty = false;

    // Update temporary banner
    if (this.bannerMessage) {
      this.bannerMessage.timer -= rawDt;
      if (this.bannerMessage.timer <= 0) {
        this.bannerMessage = null;
        uiChanged = true;
      }
    }

    if (this.phase !== 'playing') {
      return {
        snapshot: this.getSnapshot(),
        events: this.ctx.events,
        uiChanged,
      };
    }

    this.ctx.elapsedTime += rawDt;
    this.ctx.telemetry.elapsedSeconds += rawDt;

    // Hitstop freeze frames (world pauses briefly for crunchy visceral feedback!)
    // Latch edge-triggered inputs during hitstop so presses are never dropped!
    if (this.ctx.hitstopTimer > 0) {
      if (input.attackJustPressed) this.bufferedHitstopInput.attackJustPressed = true;
      if (input.dashJustPressed) this.bufferedHitstopInput.dashJustPressed = true;
      if (input.burrowJustPressed) this.bufferedHitstopInput.burrowJustPressed = true;
      if (input.ultJustPressed) this.bufferedHitstopInput.ultJustPressed = true;
      this.ctx.hitstopTimer = Math.max(0, this.ctx.hitstopTimer - rawDt);
      updateSlashArcs(this.ctx, rawDt * 0.25);
      return {
        snapshot: this.getSnapshot(),
        events: this.ctx.events,
        uiChanged,
      };
    }

    // Merge any inputs latched during hitstop and reset the latch
    let effectiveInput = input;
    if (
      this.bufferedHitstopInput.attackJustPressed ||
      this.bufferedHitstopInput.dashJustPressed ||
      this.bufferedHitstopInput.burrowJustPressed ||
      this.bufferedHitstopInput.ultJustPressed
    ) {
      effectiveInput = {
        ...input,
        attackJustPressed: input.attackJustPressed || this.bufferedHitstopInput.attackJustPressed,
        dashJustPressed: input.dashJustPressed || this.bufferedHitstopInput.dashJustPressed,
        burrowJustPressed: input.burrowJustPressed || this.bufferedHitstopInput.burrowJustPressed,
        ultJustPressed: input.ultJustPressed || this.bufferedHitstopInput.ultJustPressed,
      };
      this.clearBufferedHitstopInput();
    }

    // Perfect Dodge Bullet-Time slow-mo
    if (this.ctx.bulletTimeTimer > 0) {
      this.ctx.bulletTimeTimer = Math.max(0, this.ctx.bulletTimeTimer - rawDt);
      this.ctx.timeScale = this.ctx.bulletTimeTimer > 0 ? 0.28 : 1.0;
    } else if (this.ctx.killSlowTimer > 0) {
      this.ctx.killSlowTimer = Math.max(0, this.ctx.killSlowTimer - rawDt);
      this.ctx.timeScale = this.ctx.killSlowTimer > 0 ? 0.22 : 1.0;
    } else {
      this.ctx.timeScale = 1.0;
    }

    const simDt = rawDt * this.ctx.timeScale;
    this.ctx.stats = this.computeStats(this.ctx.player);

    // 1. Player combat & movement
    updatePlayerCombat(this.ctx, simDt, rawDt, effectiveInput);

    // 2. Enemy & Boss AI
    const scaling = this.scaling();
    updateEnemiesAI(this.ctx, simDt, scaling);

    // 3. Projectiles, Hazards, Status Effects, Slash Arcs, Pickups
    updateTechniques(this.ctx, simDt);
    updateProjectiles(this.ctx, simDt);
    updateHazards(this.ctx, simDt);
    updateStatusEffects(this.ctx, simDt);
    updateSlashArcs(this.ctx, rawDt);
    updatePickups(this.ctx, rawDt, this.roomCleared);
    updateStyleDecay(this.ctx.style, this.ctx.telemetry, rawDt);

    // Track Room 1 interactive onboarding milestones from emitted combat events
    for (const ev of this.ctx.events) {
      if (ev.type === 'slash' && !this.onboarding.slashed) {
        this.onboarding.slashed = true;
        uiChanged = true;
      } else if (ev.type === 'dash' && !this.onboarding.dashed) {
        this.onboarding.dashed = true;
        uiChanged = true;
      } else if (
        (ev.type === 'burrow_dive' || ev.type === 'burrow_erupt') &&
        !this.onboarding.burrowed
      ) {
        this.onboarding.burrowed = true;
        uiChanged = true;
      } else if (ev.type === 'parry' && !this.onboarding.parried) {
        this.onboarding.parried = true;
        uiChanged = true;
      }
    }

    // Remove dead enemies from active array (keep Bosses until room clears or filter cleanly)
    this.ctx.enemies = this.ctx.enemies.filter((e) => e.alive);

    // Update Bloodmoon Eclipse intensity during Final Boss Phase 2+
    const sovereign = this.ctx.enemies.find(
      (e) => e.isBoss && e.bossId === 'crimson_sovereign',
    );
    const targetEclipse = sovereign
      ? sovereign.bossPhase >= 3
        ? 1.0
        : sovereign.bossPhase >= 2
          ? 0.65
          : 0.15
      : 0;
    this.eclipseIntensity += (targetEclipse - this.eclipseIntensity) * Math.min(1, rawDt * 2.5);

    // Check player death
    if (!this.ctx.player.alive && !this.tryRevive()) {
      this.handleRunDefeat();
      return {
        snapshot: this.getSnapshot(),
        events: this.ctx.events,
        uiChanged: true,
      };
    }

    this.tickChest();
    this.tickObjective(simDt);

    // Wave / Room Clear progression
    const besieged = this.objective.kind === 'survive' && this.objective.status === 'active' && this.roomInAct < BOSS_ROOM;
    // Past the first room the next wave arrives before the last straggler falls, so the fight never sags
    const opening = this.act === 1 && this.roomInAct === 1 && this.endlessLoop === 0;
    const moreWaves = this.roomInAct < BOSS_ROOM && this.waveIndex + 1 < this.totalWaves && this.chest?.state !== 'ambush';
    const straggler = !opening && moreWaves && this.ctx.enemies.length === 1 && !this.ctx.enemies[0].bounty;
    if (!this.roomCleared && (this.ctx.enemies.length === 0 || straggler) && !besieged) {
      if (this.chest?.state === 'ambush') {
        this.onAmbushCleared();
        uiChanged = true;
      } else if (this.roomInAct < BOSS_ROOM && this.waveIndex + 1 < this.totalWaves) {
        this.waveIndex += 1;
        this.spawnWave(this.waveIndex);
        this.setBanner(`第 ${this.waveIndex + 1} 波敌军涌出！`, PALETTE.ember, 1.8);
        uiChanged = true;
      } else {
        this.onRoomCleared();
        uiChanged = true;
      }
    }

    // Physical Twin-Door Portal Animation & Walk-In Trigger!
    if (this.ctx.doorsOpen && this.ctx.doors.length > 0) {
      const p = this.ctx.player;
      for (const door of this.ctx.doors) {
        door.openProgress = Math.min(1, door.openProgress + rawDt * 2.4);
        const withinHoverX = p.x >= door.x - 16 && p.x <= door.x + door.width + 16;
        const withinHoverY = p.y <= this.ctx.arena.topWallThickness + 56;
        door.hovered = withinHoverX && withinHoverY;

        const withinEnterX = p.x >= door.x + 2 && p.x <= door.x + door.width - 2;
        const withinEnterY = p.y <= this.ctx.arena.topWallThickness + p.radius + 8;
        if (door.openProgress >= 0.35 && withinEnterX && withinEnterY) {
          this.chooseDoor(door.side);
          uiChanged = true;
          break;
        }
      }
    }

    if (this.ctx.events.length > 0) {
      uiChanged = true;
    }

    return {
      snapshot: this.getSnapshot(),
      events: this.ctx.events,
      uiChanged,
    };
  }

  public getSnapshot(): RenderSnapshot {
    const bosses = this.ctx.enemies.filter((e) => e.isBoss && e.alive);
    return {
      phase: this.phase,
      act: this.act,
      roomInAct: this.roomInAct,
      totalRoomIndex: this.totalRoomIndex,
      endless: this.endless,
      endlessLoop: this.endlessLoop,
      arena: this.ctx.arena,
      player: this.ctx.player,
      enemies: this.ctx.enemies,
      bosses,
      slashArcs: this.ctx.slashArcs,
      projectiles: this.ctx.projectiles,
      hazards: this.ctx.hazards,
      pickups: this.ctx.pickups,
      decals: this.ctx.decals,
      doors: this.ctx.doors,
      doorsOpen: this.ctx.doorsOpen,
      roomCleared: this.roomCleared,
      objective: this.objective,
      chest: this.chest,
      phantom: this.ctx.phantom,
      primaryElement: this.ctx.stats.primaryElement ?? null,
      ultimate: this.ctx.ultimate && { weaponId: this.ctx.player.weaponId, timeLeft: this.ctx.ultimate.timeLeft },
      orbitBlades: orbitBladePositions(this.ctx),
      waveIndex: this.waveIndex,
      totalWaves: this.totalWaves,
      timeScale: this.ctx.timeScale,
      bulletTimeTimer: this.ctx.bulletTimeTimer,
      hitstopTimer: this.ctx.hitstopTimer,
      eclipseIntensity: this.eclipseIntensity,
      elapsedTime: this.ctx.elapsedTime,
      style: this.ctx.style,
      showGroundHints:
        this.settings.showHints &&
        !this.onboarding.dismissed &&
        this.act === 1 &&
        this.roomInAct === 1 &&
        !this.endless &&
        this.ctx.elapsedTime < 18,
    };
  }

  /** The champion's health drives the goal bar the way a timer does elsewhere. */
  private championGauge(): Partial<RoomObjectiveState> {
    if (this.objective.kind !== 'champion') return {};
    const c = this.ctx.enemies.find((e) => e.uid === this.objective.targetUid);
    return { timeLeft: c ? Math.max(0, c.hp) : 0, duration: c?.maxHp ?? 1 };
  }

  private buildBossBanner(): BossBannerState | null {
    const aliveBosses = this.ctx.enemies.filter((e) => e.isBoss && e.alive);
    if (aliveBosses.length === 0) return null;
    const primary = aliveBosses[0];
    if (!primary.bossId) return null;
    const def = getBossDef(primary.bossId);

    const hp = aliveBosses.reduce((sum, b) => sum + Math.max(0, b.hp), 0);
    const scaling = this.scaling();
    const maxPerBoss = Math.max(250, Math.round(def.hp * scaling.hpMult * this.ctx.stats.enemyHpMult * bossHpFactor(this.moonTier)));
    const totalMaxHp = def.isTwinBoss ? maxPerBoss * 2 : primary.maxHp;
    const phase = Math.max(...aliveBosses.map((b) => b.bossPhase));

    return {
      active: true,
      bossId: def.id,
      name: def.name,
      nameEn: def.nameEn,
      title: def.phases[Math.min(phase - 1, def.phases.length - 1)]?.title ?? def.title,
      hp: Math.round(hp),
      maxHp: Math.round(totalMaxHp),
      phase,
      totalPhases: def.phases.length,
      color: def.color,
      accent: def.accent,
    };
  }

  public getUIState(): UIState {
    const p = this.ctx.player;
    const liveStats = this.computeStats(p);
    const dashCdRatio =
      p.dashCharges >= p.maxDashCharges
        ? 1
        : p.dashCooldownMax > 0
          ? Math.max(0, Math.min(1, 1 - p.dashCooldown / p.dashCooldownMax))
          : 1;
    const burrowCdRatio =
      p.burrowCooldown <= 0
        ? 1
        : p.burrowCooldownMax > 0
          ? Math.max(0, Math.min(1, 1 - p.burrowCooldown / p.burrowCooldownMax))
          : 1;

    return {
      phase: this.phase,
      selectedWeapon: this.selectedWeapon,
      act: this.act,
      roomInAct: this.roomInAct,
      totalRoomIndex: this.totalRoomIndex,
      endless: this.endless,
      endlessLoop: this.endlessLoop,
      objective: { ...this.objective, ...OBJECTIVE_META[this.objective.kind], ...this.championGauge() },
      moonTier: this.moonTier,
      chest: this.chest?.state ?? null,
      enemiesLeft: this.ctx.enemies.length,
      waveIndex: this.waveIndex,
      totalWaves: this.totalWaves,
      roomCleared: this.roomCleared,
      doors: this.ctx.doors.map((d) => ({ ...d })),
      player: {
        hp: Math.round(p.hp),
        maxHp: Math.round(p.maxHp),
        shield: Math.round(p.shield),
        gold: Math.round(p.gold),
        weaponId: p.weaponId,
        dashCharges: p.dashCharges,
        maxDashCharges: p.maxDashCharges,
        dashCooldownRatio: dashCdRatio,
        burrowCooldownRatio: burrowCdRatio,
        burrowState: p.burrowState,
        ultCharge: Math.round(p.ultCharge),
        maxUltCharge: p.maxUltCharge,
        guaranteedCrit: p.guaranteedCritTimer > 0,
        activeBoons: [...p.activeBoons],
        activeDuos: [...p.activeDuos],
        activeChaos: [...p.activeChaos],
        weaponMods: [...p.weaponMods],
        activeRelics: [...p.activeRelics],
      },
      style: { ...this.ctx.style },
      bossBanner: this.buildBossBanner(),
      draft: this.draftState
        ? {
            ...this.draftState,
            canReroll: p.gold >= this.draftState.rerollCost,
            options: this.draftState.options.map((o) => ({ ...o })),
          }
        : null,
      shop: this.shopState
        ? {
            ...this.shopState,
            canReroll: p.gold >= this.shopState.rerollCost,
            offers: this.shopState.offers.map((o) => ({ ...o })),
          }
        : null,
      telemetry: { ...this.ctx.telemetry },
      revivesLeft: this.revivesLeft,
      lastAshEarned: this.lastAshEarned,
      godModeReduction: this.settings.godMode ? godModeReduction(this.meta.assistDeaths) : 0,
      hasSavedRun: storageHasSavedRun(),
      meta: this.getMeta(),
      settings: this.getSettings(),
      bannerMessage: this.bannerMessage ? { ...this.bannerMessage } : null,
      liveBuildStats: buildLiveBuildStats(p, liveStats),
      onboarding: { ...this.onboarding },
    };
  }

  /**
   * Internal state accessor for automated unit testing & verification harnesses.
   */
  public getDebugContext(): CombatContext {
    return this.ctx;
  }
}

export function describeBuildItem(id: string): { name: string; icon: string; color: string; description: string } | null {
  const boon = getBoonById(id);
  if (boon) return { name: boon.name, icon: boon.icon, color: boon.color, description: boon.description };
  const duo = getDuoBoonById(id);
  if (duo) return { name: duo.name, icon: duo.icon, color: duo.color, description: duo.description };
  const chaos = getChaosById(id);
  if (chaos) return { name: chaos.name, icon: chaos.icon, color: chaos.accent, description: `${chaos.upside}（代价：${chaos.downside}）` };
  const mod = getWeaponModById(id);
  if (mod) return { name: mod.name, icon: mod.icon, color: mod.accent, description: mod.description };
  const relic = getRelicById(id);
  if (relic) return { name: relic.name, icon: relic.icon, color: relic.accent, description: relic.description };
  return null;
}
