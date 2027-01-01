// EMBERBLADE (血月烬刃) — Shared TypeScript Contract & Palette

export const ARENA_WIDTH = 960;
export const ARENA_HEIGHT = 600;
export const ARENA_WALL = 44;
export const ARENA_TOP_WALL = 64;

/**
 * Strict Dark-Fantasy Basalt / Bloodmoon / Molten Gold / Electric Cyan Palette.
 * ZERO purple or violet accents anywhere.
 */
export const PALETTE = {
  basaltDeep: '#110E0E',
  basaltMid: '#1A1514',
  basaltLight: '#261E1C',
  basaltBorder: '#3B2E2A',
  basaltStone: '#4A3B36',

  crimson: '#FF2A4B',
  crimsonDeep: '#B8142C',
  crimsonDark: '#6B0D1C',
  crimsonBright: '#FF6B81',

  gold: '#FFB020',
  ember: '#FF5E1A',
  emberHot: '#FFD466',
  forgeBronze: '#D47B2A',

  volt: '#00E5FF',
  voltDeep: '#0099B8',
  voltBright: '#9EF7FF',

  frost: '#7DF9FF',
  frostDeep: '#38B6D8',
  frostBright: '#D8FDFF',

  emerald: '#34F599',
  emeraldDeep: '#17A668',
  emeraldBright: '#A3FFD1',

  ivory: '#F4EDE2',
  ivoryMuted: '#B8ABA0',
  ash: '#7E726B',
} as const;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type WeaponId = 'katana' | 'daggers' | 'scythe';

export type ElementId = 'ember' | 'volt' | 'frost' | 'blood';

export interface ElementMeta {
  id: ElementId;
  name: string;
  nameEn: string;
  patron: string;
  patronEn: string;
  color: string;
  accent: string;
  icon: string;
  tagline: string;
}

export const ELEMENT_META: Record<ElementId, ElementMeta> = {
  ember: {
    id: 'ember',
    name: '炽炎',
    nameEn: 'EMBER',
    patron: '灰烬锻神 · 赫菲斯',
    patronEn: 'Cinder Forge',
    color: PALETTE.ember,
    accent: PALETTE.gold,
    icon: 'flame',
    tagline: '灼烧叠层 · 熔岩爆裂 · 潜地喷发',
  },
  volt: {
    id: 'volt',
    name: '雷殛',
    nameEn: 'VOLT',
    patron: '雷渊主宰 · 霆曜',
    patronEn: 'Storm Conduit',
    color: PALETTE.volt,
    accent: PALETTE.voltBright,
    icon: 'bolt',
    tagline: '连锁落雷 · 闪避电弧 · 极速过载',
  },
  frost: {
    id: 'frost',
    name: '霜刃',
    nameEn: 'FROST',
    patron: '永冬守望 · 凛霜',
    patronEn: 'Glacial Warden',
    color: PALETTE.frost,
    accent: PALETTE.frostDeep,
    icon: 'snow',
    tagline: '寒霜减速 · 冰封碎裂 · 寒甲护盾',
  },
  blood: {
    id: 'blood',
    name: '血月',
    nameEn: 'BLOOD',
    patron: '血月圣契 · 猩红',
    patronEn: 'Bloodmoon Covenant',
    color: PALETTE.crimson,
    accent: PALETTE.crimsonBright,
    icon: 'blood',
    tagline: '处决暴击 · 流血狂涌 · 吸血奥义',
  },
};

export interface ComboStepDef {
  index: 0 | 1 | 2;
  name: string;
  windup: number;
  active: number;
  recovery: number;
  arcSpan: number;
  range: number;
  damage: number;
  lungeSpeed: number;
  lungeDuration: number;
  knockback: number;
  hitstop: number;
  critBonus: number;
  isFinisher?: boolean;
  is360?: boolean;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  nameEn: string;
  subtitle: string;
  description: string;
  playstyle: string;
  color: string;
  accent: string;
  moveSpeed: number;
  maxHp: number;
  maxDashCharges: number;
  dashSpeed: number;
  dashDuration: number;
  dashCooldown: number;
  parryWindowBonus: number;
  parryArcBonus: number;
  baseCritChance: number;
  baseCritMult: number;
  burrowCooldown: number;
  burrowMaxDuration: number;
  burrowSpeed: number;
  burrowRadius: number;
  burrowDamage: number;
  burrowStun: number;
  ultName: string;
  ultDescription: string;
  ultDamage: number;
  ultRadius: number;
  combo: [ComboStepDef, ComboStepDef, ComboStepDef];
  statsPreview: {
    speed: number;
    power: number;
    range: number;
    parry: number;
  };
}

export interface WeaponModDef {
  id: string;
  weaponId: WeaponId | 'any';
  name: string;
  nameEn: string;
  description: string;
  shortStat: string;
  icon: string;
  accent: string;
  tag: string;
  effects: Record<string, number | boolean>;
}

export type BoonRarity = 'common' | 'rare' | 'epic' | 'duo';
export type BoonSlot = 'attack' | 'dash' | 'burrow' | 'parry' | 'passive' | 'ultimate';

export interface BoonDef {
  id: string;
  element: ElementId;
  slot: BoonSlot;
  name: string;
  nameEn: string;
  rarity: Exclude<BoonRarity, 'duo'>;
  description: string;
  shortStat: string;
  icon: string;
  color: string;
  maxStacks: number;
  /** Changes how a move works instead of only raising numbers. */
  technique?: boolean;
  effects: Record<string, number | boolean>;
}

export interface DuoBoonDef {
  id: string;
  elements: [ElementId, ElementId];
  name: string;
  nameEn: string;
  rarity: 'duo';
  description: string;
  shortStat: string;
  icon: string;
  color: string;
  accent: string;
  effects: Record<string, number | boolean>;
}

export interface ChaosContractDef {
  id: string;
  name: string;
  nameEn: string;
  upside: string;
  downside: string;
  description: string;
  icon: string;
  accent: string;
  effects: Record<string, number | boolean>;
}

export type ShopItemKind = 'boon' | 'forge' | 'heal' | 'max_hp' | 'shield' | 'relic' | 'chaos';

export interface ShopRelicDef {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  price: number;
  icon: string;
  accent: string;
  kind: ShopItemKind;
  effects: Record<string, number | boolean>;
}

export interface ShopOffer {
  offerId: string;
  kind: ShopItemKind;
  name: string;
  nameEn?: string;
  description: string;
  price: number;
  accent: string;
  icon: string;
  purchased: boolean;
  boonId?: string;
  duoId?: string;
  modId?: string;
  relicId?: string;
  chaosId?: string;
}

export type DoorRewardType =
  | 'ember'
  | 'volt'
  | 'frost'
  | 'blood'
  | 'chaos'
  | 'forge'
  | 'shop'
  | 'boss'
  | 'heal';

export interface PortalDoor {
  side: 'left' | 'right';
  x: number;
  y: number;
  width: number;
  height: number;
  rewardType: DoorRewardType;
  label: string;
  sublabel: string;
  accent: string;
  icon: string;
  openProgress: number;
  hovered: boolean;
  synergyHint?: string;
}

export type PlayerAttackState = 'idle' | 'windup' | 'active' | 'recover';
export type BurrowState = 'none' | 'diving' | 'underground' | 'erupting';

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  aimAngle: number;
  hp: number;
  maxHp: number;
  shield: number;
  gold: number;
  weaponId: WeaponId;
  comboIndex: 0 | 1 | 2;
  attackState: PlayerAttackState;
  attackTimer: number;
  attackDuration: number;
  attackBuffer: number;
  comboResetTimer: number;
  dashCharges: number;
  maxDashCharges: number;
  dashCooldown: number;
  dashCooldownMax: number;
  dashTimer: number;
  dashDirX: number;
  dashDirY: number;
  iframeTimer: number;
  perfectDodgeCooldown: number;
  guaranteedCritTimer: number;
  burrowState: BurrowState;
  burrowTimer: number;
  burrowCooldown: number;
  burrowCooldownMax: number;
  ultCharge: number;
  maxUltCharge: number;
  ultActiveTimer: number;
  hitFlash: number;
  alive: boolean;
  activeBoons: string[];
  activeDuos: string[];
  activeChaos: string[];
  weaponMods: string[];
  activeRelics: string[];
  /** Bought in the shop, kept for the whole run. */
  bonusMaxHp: number;
}

export type RoomObjectiveKind = 'purge' | 'survive' | 'bounty' | 'cursed' | 'ritual' | 'champion';

/** What the current room asks for, beyond killing everything. */
export interface RoomObjectiveState {
  kind: RoomObjectiveKind;
  status: 'active' | 'won' | 'lost';
  timeLeft: number;
  duration: number;
  targetUid?: number;
  /** Marked targets still standing, for rooms that have several. */
  left?: number;
}

export interface CursedChest {
  x: number;
  y: number;
  /** ready: may be struck open; ambush: guards alive; won: owed a boon; done: spent. */
  state: 'ready' | 'ambush' | 'won' | 'done';
}

/** The echo a dash leaves behind; it repeats every swing of the hero. */
export interface Phantom {
  x: number;
  y: number;
  angle: number;
  timeLeft: number;
  duration: number;
  /** Counts down after each echoed swing, for the pose. */
  swing: number;
}

export interface SlashArc {
  id: number;
  x: number;
  y: number;
  angle: number;
  arcSpan: number;
  range: number;
  color: string;
  accent: string;
  age: number;
  duration: number;
  comboStep: number;
  isParryFlash: boolean;
  isUltimate: boolean;
  weaponId?: WeaponId;
  element?: ElementId;
  dashStrike?: boolean;
  /** Stays where it was drawn instead of travelling with the hero. */
  fixed?: boolean;
  /** Grows with the combo (0-3) and makes the trail wider and brighter. */
  tier?: number;
}

export interface Projectile {
  id: number;
  owner: 'player' | 'enemy';
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  damage: number;
  color: string;
  parried: boolean;
  homing: boolean;
  piercing: boolean;
  bouncesLeft: number;
  age: number;
  maxAge: number;
  element?: ElementId;
  /** Enemies a piercing projectile already struck (each enemy is hit once). */
  hitUids?: number[];
  /** Drawn and burning as a flying sword wave. */
  wave?: boolean;
  /** Life given back to the hero on hit. */
  leech?: number;
}

export type HazardKind =
  | 'circle'
  | 'line'
  | 'ring'
  | 'fire_trail'
  | 'frost_ring'
  | 'lightning_strike'
  | 'lava_pool';

export interface HazardZone {
  /** Seconds a player frost ring freezes for, when not the default. */
  freeze?: number;
  id: number;
  kind: HazardKind;
  x: number;
  y: number;
  radius: number;
  innerRadius?: number;
  angle: number;
  length: number;
  width?: number;
  telegraphDuration: number;
  activeDuration: number;
  age: number;
  damage: number;
  owner: 'player' | 'enemy';
  triggered: boolean;
  color?: string;
  sourceUid?: number;
}

export type EnemyArchetypeId =
  | 'thrall'
  | 'acolyte'
  | 'charger'
  | 'obelisk'
  | 'crusher'
  | 'splitter'
  | 'bomber'
  | 'warden'
  | 'wraith';

export type BossId = 'iron_reaper' | 'storm_twins' | 'crimson_sovereign';

export type EnemyState = 'idle' | 'chase' | 'windup' | 'attack' | 'recover' | 'stunned';

export interface EnemyInstance {
  uid: number;
  defId: EnemyArchetypeId | BossId;
  name: string;
  isBoss: boolean;
  bossId?: BossId;
  bossTwinIndex?: 0 | 1;
  bossPhase: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  facing: number;
  hp: number;
  maxHp: number;
  shield: number;
  state: EnemyState;
  stateTimer: number;
  stateDuration: number;
  attackPattern: string;
  patternIndex: number;
  targetX: number;
  targetY: number;
  burnStacks: number;
  burnTimer: number;
  chillTimer: number;
  frozenTimer: number;
  bleedStacks: number;
  bleedTimer: number;
  hitFlash: number;
  hitKnockback: Vec2;
  /** Time until this enemy can be slammed into a wall again. */
  slamCooldown?: number;
  /** Time until this enemy can be staggered out of an attack again. */
  poiseCooldown?: number;
  /** Takes extra damage while this runs, after its shield broke. */
  exposedTimer?: number;
  /** Marked target of the room's objective. */
  bounty?: boolean;
  alive: boolean;
  elite: boolean;
  scale: number;
  color: string;
  accent: string;
}

export interface EnemyDef {
  id: EnemyArchetypeId;
  name: string;
  nameEn: string;
  role: string;
  description: string;
  hp: number;
  speed: number;
  radius: number;
  damage: number;
  attackRange: number;
  preferredRange: number;
  windup: number;
  attackDuration: number;
  recover: number;
  projectileSpeed?: number;
  goldDrop: number;
  scoreValue: number;
  color: string;
  accent: string;
  minAct: 1 | 2 | 3;
  splitCount?: number;
  miniScale?: number;
}

export interface BossPhaseDef {
  phase: number;
  hpThreshold: number;
  title: string;
  speedMult: number;
  cooldownMult: number;
  patterns: string[];
}

export interface BossDef {
  id: BossId;
  act: 1 | 2 | 3;
  name: string;
  nameEn: string;
  title: string;
  description: string;
  hp: number;
  speed: number;
  radius: number;
  damage: number;
  goldDrop: number;
  scoreValue: number;
  color: string;
  accent: string;
  isTwinBoss?: boolean;
  phases: BossPhaseDef[];
}

export interface WaveSpawnEntry {
  defId: EnemyArchetypeId;
  count: number;
  eliteChance?: number;
}

export interface RoomWaveTable {
  act: 1 | 2 | 3;
  roomInAct: 1 | 2 | 3;
  waves: WaveSpawnEntry[][];
}

export interface Pickup {
  id: number;
  kind: 'gold' | 'heal' | 'ult_orb';
  x: number;
  y: number;
  vx: number;
  vy: number;
  value: number;
  age: number;
}

export interface FloorDecal {
  id: number;
  x: number;
  y: number;
  kind: 'scorch' | 'slash' | 'crater' | 'blood_mark';
  angle: number;
  radius: number;
  alpha: number;
}

export interface PillarObstacle {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: 'pillar' | 'statue' | 'brazier_pedestal';
}

export interface BrazierLight {
  x: number;
  y: number;
  color: string;
  radius: number;
  phase: number;
}

export interface ArenaLayoutDef {
  id: string;
  name: string;
  act: 1 | 2 | 3;
  isBossArena: boolean;
  width: number;
  height: number;
  wallThickness: number;
  topWallThickness: number;
  floorTone: string;
  floorAccent: string;
  tileTone: string;
  ambientGlow: string;
  playerSpawn: Vec2;
  bossSpawn: Vec2;
  enemySpawns: Vec2[];
  pillars: PillarObstacle[];
  braziers: BrazierLight[];
  doors: {
    left: Rect;
    right: Rect;
  };
}

export type StyleRank = 'D' | 'C' | 'B' | 'A' | 'S' | 'SSS';

export interface StyleState {
  rank: StyleRank;
  score: number;
  nextThreshold: number;
  comboCount: number;
  decayTimer: number;
  peakRank: StyleRank;
}

/** How a kill looks: by plain steel, or by the element that finished it. */
export type KillStyle = 'steel' | ElementId;

export type CombatEvent =
  | { type: 'slash'; x: number; y: number; angle: number; comboStep: number; weaponId: WeaponId; color: string; dashStrike?: boolean }
  | { type: 'hit'; x: number; y: number; damage: number; angle: number; element?: ElementId; enemyUid: number }
  | { type: 'crit'; x: number; y: number; damage: number; angle: number; element?: ElementId; enemyUid: number }
  | { type: 'parry'; x: number; y: number; angle: number; count: number; damage: number }
  | { type: 'perfect_dodge'; x: number; y: number }
  | { type: 'dash'; x: number; y: number; angle: number; color: string }
  | { type: 'burrow_dive'; x: number; y: number }
  | { type: 'burrow_erupt'; x: number; y: number; radius: number; hitCount: number; color: string }
  | { type: 'ultimate'; x: number; y: number; radius: number; weaponId: WeaponId }
  | { type: 'ult_strike'; x: number; y: number; angle: number; radius: number; weaponId: WeaponId; final: boolean }
  | { type: 'shield_break'; x: number; y: number; color: string; isBoss: boolean }
  | { type: 'lightning_arc'; fromX: number; fromY: number; toX: number; toY: number; damage: number }
  | { type: 'guard'; x: number; y: number; angle: number }
  | { type: 'blink'; x: number; y: number; toX: number; toY: number }
  | { type: 'revive'; x: number; y: number }
  | { type: 'explosion'; x: number; y: number; radius: number; damage: number; color: string }
  | { type: 'frost_shatter'; x: number; y: number; radius: number; damage: number }
  | { type: 'enemy_die'; x: number; y: number; defId: EnemyArchetypeId | BossId; isBoss: boolean; color: string; uid: number; vx: number; vy: number; elite?: boolean; style?: KillStyle; angle?: number; cut?: boolean }
  | { type: 'wall_slam'; x: number; y: number; damage: number; angle: number }
  | { type: 'chest_open'; x: number; y: number }
  | { type: 'objective'; x: number; y: number; text: string; won: boolean }
  | { type: 'bullet_cut'; x: number; y: number }
  | { type: 'player_hit'; x: number; y: number; damage: number; blockedByShield: boolean }
  | { type: 'room_clear'; act: number; roomInAct: number }
  | { type: 'door_enter'; side: 'left' | 'right'; rewardType: DoorRewardType }
  | { type: 'boon_pick'; id: string; name: string; color: string; isDuo?: boolean; isChaos?: boolean }
  | { type: 'shop_buy'; name: string; price: number }
  | { type: 'boss_phase'; bossId: BossId; phase: number; title: string; x: number; y: number }
  | { type: 'pickup'; x: number; y: number; kind: Pickup['kind']; value: number }
  | { type: 'victory'; score: number; act: number }
  | { type: 'game_over'; score: number; act: number; roomInAct: number };

export type GamePhase =
  | 'title'
  | 'playing'
  | 'paused'
  | 'draft'
  | 'shop'
  | 'victory'
  | 'game_over';

export interface InputState {
  moveX: number;
  moveY: number;
  aimX: number;
  aimY: number;
  useAimVector?: boolean;
  attackHeld: boolean;
  attackJustPressed: boolean;
  dashJustPressed: boolean;
  burrowHeld: boolean;
  burrowJustPressed: boolean;
  ultJustPressed: boolean;
}

export type DraftKind = 'boon' | 'chaos' | 'forge';

export interface DraftOption {
  id: string;
  kind: 'boon' | 'duo' | 'chaos' | 'forge';
  name: string;
  nameEn: string;
  subtitle: string;
  description: string;
  downside?: string;
  rarity: BoonRarity | 'chaos' | 'forge';
  element?: ElementId;
  elements?: [ElementId, ElementId];
  color: string;
  accent: string;
  icon: string;
  tag: string;
  stackCount?: number;
  synergyHint?: string;
  technique?: boolean;
}

export interface RunTelemetry {
  score: number;
  kills: number;
  parries: number;
  perfectDodges: number;
  crits: number;
  damageDealt: number;
  damageTaken: number;
  burrowHits: number;
  peakStyleRank: StyleRank;
  maxCombo: number;
  roomsCleared: number;
  elapsedSeconds: number;
  goldEarned: number;
}

export interface RenderSnapshot {
  phase: GamePhase;
  act: 1 | 2 | 3;
  roomInAct: number;
  totalRoomIndex: number;
  endless: boolean;
  endlessLoop: number;
  arena: ArenaLayoutDef;
  player: PlayerState;
  enemies: EnemyInstance[];
  bosses: EnemyInstance[];
  slashArcs: SlashArc[];
  projectiles: Projectile[];
  hazards: HazardZone[];
  pickups: Pickup[];
  decals: FloorDecal[];
  doors: PortalDoor[];
  doorsOpen: boolean;
  roomCleared: boolean;
  objective: RoomObjectiveState;
  chest: CursedChest | null;
  phantom: Phantom | null;
  /** Element that leads the current build; it colours the weapon. */
  primaryElement: ElementId | null;
  /** The Bloodmoon art being performed, if any. */
  ultimate: { weaponId: WeaponId; timeLeft: number } | null;
  orbitBlades: Vec2[];
  waveIndex: number;
  totalWaves: number;
  timeScale: number;
  bulletTimeTimer: number;
  hitstopTimer: number;
  eclipseIntensity: number;
  elapsedTime: number;
  style: StyleState;
  showGroundHints: boolean;
}

export interface BossBannerState {
  active: boolean;
  bossId: BossId;
  name: string;
  nameEn: string;
  title: string;
  hp: number;
  maxHp: number;
  phase: number;
  totalPhases: number;
  color: string;
  accent: string;
}

export interface UIState {
  phase: GamePhase;
  selectedWeapon: WeaponId;
  act: 1 | 2 | 3;
  roomInAct: number;
  totalRoomIndex: number;
  endless: boolean;
  endlessLoop: number;
  objective: RoomObjectiveState & { name: string; brief: string; icon: string };
  /** Moon tier of the run in progress. */
  moonTier: number;
  chest: CursedChest['state'] | null;
  enemiesLeft: number;
  waveIndex: number;
  totalWaves: number;
  roomCleared: boolean;
  doors: PortalDoor[];
  player: {
    hp: number;
    maxHp: number;
    shield: number;
    gold: number;
    weaponId: WeaponId;
    dashCharges: number;
    maxDashCharges: number;
    dashCooldownRatio: number;
    burrowCooldownRatio: number;
    burrowState: BurrowState;
    ultCharge: number;
    maxUltCharge: number;
    guaranteedCrit: boolean;
    activeBoons: string[];
    activeDuos: string[];
    activeChaos: string[];
    weaponMods: string[];
    activeRelics: string[];
  };
  style: StyleState;
  bossBanner: BossBannerState | null;
  draft: {
    kind: DraftKind;
    title: string;
    subtitle: string;
    accent: string;
    options: DraftOption[];
    rerollCost: number;
    canReroll: boolean;
  } | null;
  shop: {
    title: string;
    subtitle: string;
    offers: ShopOffer[];
    rerollCost: number;
    canReroll: boolean;
  } | null;
  telemetry: RunTelemetry;
  revivesLeft: number;
  lastAshEarned: number;
  godModeReduction: number;
  hasSavedRun: boolean;
  meta: MetaProgress;
  settings: GameSettings;
  bannerMessage: {
    text: string;
    accent: string;
    timer: number;
  } | null;
  liveBuildStats: LiveBuildStats;
  onboarding: OnboardingProgress;
}

export interface LiveBuildStats {
  damageMult: number;
  attackSpeedMult: number;
  critChance: number;
  critMult: number;
  moveSpeed: number;
  maxDashCharges: number;
  damageReduction: number;
  boonCount: number;
  duoCount: number;
  chaosCount: number;
  modCount: number;
  relicCount: number;
}

export interface OnboardingProgress {
  slashed: boolean;
  dashed: boolean;
  burrowed: boolean;
  parried: boolean;
  dismissed: boolean;
}

export type TouchLayoutPreset = 'arc' | 'large' | 'compact';
export type QualityPreset = 'auto' | 'low' | 'medium' | 'high';

export interface GameSettings {
  masterVolume: number;
  sfxVolume: number;
  bgmVolume: number;
  muted: boolean;
  screenShake: boolean;
  hitstop: boolean;
  showDamageNumbers: boolean;
  showHints: boolean;
  desktopAutoAim: boolean;
  touchLayout?: TouchLayoutPreset;
  /** Assist: damage reduction that starts at 20% and grows 2% per death (max 60%). */
  godMode: boolean;
  reduceFlashes: boolean;
  highContrastBullets: boolean;
  quality: QualityPreset;
}

export interface RunRecord {
  id: string;
  timestamp: number;
  weaponId: WeaponId;
  victory: boolean;
  endlessLoop: number;
  actReached: number;
  roomReached: number;
  score: number;
  peakStyle: StyleRank;
  parries: number;
  perfectDodges: number;
  kills: number;
  durationSec: number;
  ashEarned: number;
  moonTier?: number;
}

export interface MetaProgress {
  totalRuns: number;
  victories: number;
  bestScore: number;
  bestEndlessRoom: number;
  totalKills: number;
  totalParries: number;
  totalPerfectDodges: number;
  endlessUnlocked: boolean;
  discoveredBoons: string[];
  discoveredDuos: string[];
  discoveredChaos: string[];
  discoveredMods: string[];
  discoveredEnemies: string[];
  discoveredBosses: string[];
  runHistory: RunRecord[];
  /** Permanent currency earned from runs. */
  ash: number;
  upgrades: Record<string, number>;
  /** Deaths suffered while God Mode is on; raises its damage reduction. */
  assistDeaths: number;
  /** Difficulty chosen for the next run, and the highest one unlocked. */
  moonTier: number;
  moonTierMax: number;
}

export interface SavedRunData {
  version: number;
  savedAt: number;
  weaponId: WeaponId;
  act: 1 | 2 | 3;
  roomInAct: number;
  totalRoomIndex: number;
  endless: boolean;
  endlessLoop: number;
  hp: number;
  maxHp: number;
  shield: number;
  gold: number;
  ultCharge: number;
  activeBoons: string[];
  activeDuos: string[];
  activeChaos: string[];
  weaponMods: string[];
  activeRelics: string[];
  bonusMaxHp?: number;
  telemetry: RunTelemetry;
  pendingRewardType?: DoorRewardType;
  runId?: string;
  layoutSeed?: number;
  /** Set when the room was already cleared, so resuming never respawns its enemies. */
  roomCleared?: boolean;
  doorRewards?: [DoorRewardType, DoorRewardType];
  revivesLeft?: number;
  chest?: 'ready' | 'won' | 'done';
  moonTier?: number;
}

export interface TickResult {
  snapshot: RenderSnapshot;
  events: CombatEvent[];
  uiChanged: boolean;
}
