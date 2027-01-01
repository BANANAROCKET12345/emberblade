import {
  BossDef,
  BossId,
  EnemyArchetypeId,
  EnemyDef,
  PALETTE,
  RoomWaveTable,
} from '../types';

/**
 * 9 Distinct Enemy Archetypes — each with clear telegraphed behavior and silhouette
 */
export const ENEMIES: Record<EnemyArchetypeId, EnemyDef> = {
  thrall: {
    id: 'thrall',
    name: '烬骨刀兵',
    nameEn: 'EMBER THRALL',
    role: '近战突袭',
    description: '迅速逼近并在红色蓄力后挥出短距横斩，适合作为连击与风格评级起手。',
    hp: 56,
    speed: 148,
    radius: 17,
    damage: 11,
    attackRange: 64,
    preferredRange: 44,
    windup: 0.55,
    attackDuration: 0.16,
    recover: 0.55,
    goldDrop: 7,
    scoreValue: 100,
    color: PALETTE.ivoryMuted,
    accent: PALETTE.ember,
    minAct: 1,
  },
  acolyte: {
    id: 'acolyte',
    name: '血眼射手',
    nameEn: 'BLOODEYE ACOLYTE',
    role: '远程弹幕 · 可弹反',
    description: '保持中远距离发射猩红血弹。挥刀弹反它的弹幕可直接三倍反杀！',
    hp: 48,
    speed: 105,
    radius: 16,
    damage: 12,
    attackRange: 390,
    preferredRange: 255,
    windup: 0.68,
    attackDuration: 0.15,
    recover: 0.95,
    projectileSpeed: 295,
    goldDrop: 9,
    scoreValue: 130,
    color: PALETTE.crimsonDeep,
    accent: PALETTE.crimson,
    minAct: 1,
  },
  charger: {
    id: 'charger',
    name: '铁甲撞角',
    nameEn: 'IRON CHARGER',
    role: '直线冲锋 · 撞墙眩晕',
    description: '锁定红色直线轨迹后疯狂冲撞。诱导其撞上石柱或墙壁会陷入 1.8 秒眩晕与易伤！',
    hp: 108,
    speed: 98,
    radius: 22,
    damage: 17,
    attackRange: 340,
    preferredRange: 190,
    windup: 0.78,
    attackDuration: 0.55,
    recover: 0.85,
    goldDrop: 14,
    scoreValue: 190,
    color: PALETTE.basaltStone,
    accent: PALETTE.gold,
    minAct: 1,
  },
  obelisk: {
    id: 'obelisk',
    name: '雷塔晶柱',
    nameEn: 'VOLT OBELISK',
    role: '固定炮塔 · 交叉弹幕',
    description: '悬浮的雷电方尖碑，周期性发射十字/星形电球并在玩家脚下标记落雷区。',
    hp: 92,
    speed: 22,
    radius: 20,
    damage: 13,
    attackRange: 480,
    preferredRange: 320,
    windup: 0.82,
    attackDuration: 0.25,
    recover: 1.25,
    projectileSpeed: 255,
    goldDrop: 13,
    scoreValue: 180,
    color: PALETTE.voltDeep,
    accent: PALETTE.volt,
    minAct: 2,
  },
  crusher: {
    id: 'crusher',
    name: '裂地重锤',
    nameEn: 'EARTH CRUSHER',
    role: '重装震地',
    description: '高血量重甲守卫，高举巨锤蓄力后砸出大范围扩散震波，潜地或冲刺躲避最佳。',
    hp: 148,
    speed: 86,
    radius: 25,
    damage: 20,
    attackRange: 120,
    preferredRange: 85,
    windup: 0.85,
    attackDuration: 0.22,
    recover: 1.05,
    goldDrop: 18,
    scoreValue: 240,
    color: PALETTE.forgeBronze,
    accent: PALETTE.emberHot,
    minAct: 2,
  },
  splitter: {
    id: 'splitter',
    name: '裂芯火史莱姆',
    nameEn: 'PYRO SPLITTER',
    role: '跳跃分裂',
    description: '滚烫的熔核软泥，跃向玩家引爆火焰圈；被击杀时会分裂出 2 只小型火核！',
    hp: 76,
    speed: 122,
    radius: 20,
    damage: 12,
    attackRange: 185,
    preferredRange: 110,
    windup: 0.62,
    attackDuration: 0.32,
    recover: 0.72,
    goldDrop: 11,
    scoreValue: 160,
    color: PALETTE.ember,
    accent: PALETTE.gold,
    minAct: 1,
    splitCount: 2,
    miniScale: 0.65,
  },
  bomber: {
    id: 'bomber',
    name: '烬火投弹手',
    nameEn: 'CINDER BOMBER',
    role: '曲射轰炸 · 预判走位',
    description: '向你的移动方向抛出三枚火罐封锁走位。突然变向或贴身追击，它几乎没有近战能力。',
    hp: 62,
    speed: 112,
    radius: 18,
    damage: 13,
    attackRange: 420,
    preferredRange: 280,
    windup: 0.7,
    attackDuration: 0.2,
    recover: 1.35,
    goldDrop: 11,
    scoreValue: 160,
    color: PALETTE.forgeBronze,
    accent: PALETTE.ember,
    minAct: 1,
  },
  warden: {
    id: 'warden',
    name: '雷盾守卫',
    nameEn: 'STORM WARDEN',
    role: '正面格挡 · 需绕背',
    description: '举盾推进时正面伤害降低 80%，但转身缓慢。绕背、潜地震晕，或等它盾击后的空档再出手。',
    hp: 126,
    speed: 92,
    radius: 23,
    damage: 16,
    attackRange: 150,
    preferredRange: 90,
    windup: 0.7,
    attackDuration: 0.3,
    recover: 1.3,
    goldDrop: 17,
    scoreValue: 230,
    color: PALETTE.voltDeep,
    accent: PALETTE.voltBright,
    minAct: 2,
  },
  wraith: {
    id: 'wraith',
    name: '血月幽影',
    nameEn: 'BLOODMOON WRAITH',
    role: '闪现背刺',
    description: '锁定你身后的位置并闪现突袭，落点会提前亮起红圈。看到红圈立刻冲刺离开，再趁它现身反击。',
    hp: 82,
    speed: 138,
    radius: 18,
    damage: 17,
    attackRange: 360,
    preferredRange: 210,
    windup: 0.72,
    attackDuration: 0.2,
    recover: 1.05,
    projectileSpeed: 270,
    goldDrop: 16,
    scoreValue: 220,
    color: PALETTE.crimsonDark,
    accent: PALETTE.crimsonBright,
    minAct: 3,
  },
};

export const ENEMY_LIST: EnemyDef[] = Object.values(ENEMIES);

/**
 * 3 Epic Multi-Phase Act Bosses
 */
export const BOSSES: Record<BossId, BossDef> = {
  iron_reaper: {
    id: 'iron_reaper',
    act: 1,
    name: '焦铁屠夫',
    nameEn: 'IRON REAPER',
    title: '第一幕守门魔像 · 烬铁熔炉之主',
    description: '挥舞炽热大砍刀的钢铁巨兽。二阶段进入沸腾熔火狂怒，劈斩附带扇形弹幕与裂地冲击波！',
    hp: 4600,
    speed: 128,
    radius: 36,
    damage: 18,
    goldDrop: 65,
    scoreValue: 1200,
    color: PALETTE.forgeBronze,
    accent: PALETTE.ember,
    phases: [
      {
        phase: 1,
        hpThreshold: 1.0,
        title: '钢铁行刑',
        speedMult: 1.0,
        cooldownMult: 1.0,
        patterns: ['cleave_sweep', 'iron_charge', 'cinder_fan'],
      },
      {
        phase: 2,
        hpThreshold: 0.52,
        title: '熔炉沸腾',
        speedMult: 1.22,
        cooldownMult: 0.78,
        patterns: ['leap_slam', 'cinder_fan', 'iron_charge', 'whirl_cleave'],
      },
    ],
  },

  storm_twins: {
    id: 'storm_twins',
    act: 2,
    name: '双生雷傀',
    nameEn: 'STORM TWINS',
    title: '第二幕双子首领 · 苍雷与凛霜',
    description: '同步协战的双生构装体：雷傀轰击交叉电球，霜傀突进冻结。击破其一后另一具将进入超频暴走！',
    hp: 4000, // Each twin
    speed: 146,
    radius: 28,
    damage: 16,
    goldDrop: 85,
    scoreValue: 1800,
    color: PALETTE.volt,
    accent: PALETTE.frost,
    isTwinBoss: true,
    phases: [
      {
        phase: 1,
        hpThreshold: 1.0,
        title: '雷霜合鸣',
        speedMult: 1.0,
        cooldownMult: 1.0,
        patterns: ['twin_orb_burst', 'twin_dash_cross', 'lightning_grid'],
      },
      {
        phase: 2,
        hpThreshold: 0.5,
        title: '超频双核',
        speedMult: 1.25,
        cooldownMult: 0.75,
        patterns: ['lightning_grid', 'twin_spiral', 'twin_dash_cross'],
      },
    ],
  },

  crimson_sovereign: {
    id: 'crimson_sovereign',
    act: 3,
    name: '血月君王',
    nameEn: 'CRIMSON SOVEREIGN',
    title: '终幕君主 · 猩红蚀月之影',
    description: '血月圣殿的古老君王，手持双红刃与蚀月法阵。二阶段召唤血月天蚀，弹幕如雨——唯有用弹反、极闪与潜地才能斩断永恒黑夜！',
    hp: 8800,
    speed: 152,
    radius: 34,
    damage: 20,
    goldDrop: 140,
    scoreValue: 3200,
    color: PALETTE.crimson,
    accent: PALETTE.gold,
    phases: [
      {
        phase: 1,
        hpThreshold: 1.0,
        title: '猩红王座',
        speedMult: 1.0,
        cooldownMult: 1.0,
        patterns: ['crimson_slash_wave', 'blood_ring_barrage', 'blink_ambush'],
      },
      {
        phase: 2,
        hpThreshold: 0.62,
        title: '血月天蚀',
        speedMult: 1.18,
        cooldownMult: 0.8,
        patterns: ['eclipse_nova', 'crimson_slash_wave', 'meteor_cross', 'blink_ambush'],
      },
      {
        phase: 3,
        hpThreshold: 0.28,
        title: '终焉残月',
        speedMult: 1.32,
        cooldownMult: 0.68,
        patterns: ['eclipse_nova', 'blood_ring_barrage', 'meteor_cross', 'crimson_slash_wave'],
      },
    ],
  },
};

export const BOSS_LIST: BossDef[] = [
  BOSSES.iron_reaper,
  BOSSES.storm_twins,
  BOSSES.crimson_sovereign,
];

/**
 * Act 1–3 wave tables. `roomInAct` is the stage of the act (1 early, 3 late); two rooms share a stage.
 * Room 1 starts immediately with 3 Thralls + 2 Acolytes for instant action & parry opportunities!
 */
export const ROOM_WAVE_TABLES: RoomWaveTable[] = [
  // ACT 1: Basalt Crypt (烬铁地窟)
  {
    act: 1,
    roomInAct: 1,
    waves: [
      [
        { defId: 'thrall', count: 3 },
        { defId: 'acolyte', count: 2 },
      ],
      [
        { defId: 'thrall', count: 2 },
        { defId: 'acolyte', count: 2 },
        { defId: 'splitter', count: 1 },
      ],
    ],
  },
  {
    act: 1,
    roomInAct: 2,
    waves: [
      [
        { defId: 'thrall', count: 2 },
        { defId: 'charger', count: 1 },
        { defId: 'acolyte', count: 2 },
      ],
      [
        { defId: 'splitter', count: 2 },
        { defId: 'charger', count: 1, eliteChance: 0.25 },
        { defId: 'acolyte', count: 1 },
        { defId: 'bomber', count: 1 },
      ],
    ],
  },
  {
    act: 1,
    roomInAct: 3,
    waves: [
      [
        { defId: 'charger', count: 2 },
        { defId: 'acolyte', count: 2 },
        { defId: 'thrall', count: 2 },
      ],
      [
        { defId: 'crusher', count: 1, eliteChance: 0.35 },
        { defId: 'splitter', count: 1 },
        { defId: 'bomber', count: 2 },
        { defId: 'acolyte', count: 1 },
      ],
    ],
  },

  // ACT 2: Storm Sanctum (雷殛回廊)
  {
    act: 2,
    roomInAct: 1,
    waves: [
      [
        { defId: 'obelisk', count: 2 },
        { defId: 'thrall', count: 3 },
        { defId: 'acolyte', count: 1 },
      ],
      [
        { defId: 'warden', count: 1 },
        { defId: 'charger', count: 1 },
        { defId: 'obelisk', count: 1, eliteChance: 0.3 },
        { defId: 'splitter', count: 2 },
      ],
    ],
  },
  {
    act: 2,
    roomInAct: 2,
    waves: [
      [
        { defId: 'crusher', count: 1 },
        { defId: 'obelisk', count: 2 },
        { defId: 'acolyte', count: 2 },
      ],
      [
        { defId: 'warden', count: 2, eliteChance: 0.3 },
        { defId: 'charger', count: 1 },
        { defId: 'acolyte', count: 2 },
      ],
    ],
  },
  {
    act: 2,
    roomInAct: 3,
    waves: [
      [
        { defId: 'obelisk', count: 2, eliteChance: 0.35 },
        { defId: 'splitter', count: 2 },
        { defId: 'charger', count: 2 },
      ],
      [
        { defId: 'crusher', count: 1, eliteChance: 0.4 },
        { defId: 'warden', count: 1, eliteChance: 0.4 },
        { defId: 'obelisk', count: 2 },
        { defId: 'bomber', count: 2 },
      ],
    ],
  },

  // ACT 3: Bloodmoon Citadel (血月圣殿)
  {
    act: 3,
    roomInAct: 1,
    waves: [
      [
        { defId: 'crusher', count: 1, eliteChance: 0.45 },
        { defId: 'acolyte', count: 3 },
        { defId: 'charger', count: 2 },
      ],
      [
        { defId: 'obelisk', count: 2 },
        { defId: 'wraith', count: 2 },
        { defId: 'thrall', count: 3 },
      ],
    ],
  },
  {
    act: 3,
    roomInAct: 2,
    waves: [
      [
        { defId: 'crusher', count: 2, eliteChance: 0.5 },
        { defId: 'obelisk', count: 2 },
        { defId: 'acolyte', count: 2 },
      ],
      [
        { defId: 'wraith', count: 2, eliteChance: 0.4 },
        { defId: 'warden', count: 1, eliteChance: 0.5 },
        { defId: 'obelisk', count: 2 },
      ],
    ],
  },
  {
    act: 3,
    roomInAct: 3,
    waves: [
      [
        { defId: 'crusher', count: 2, eliteChance: 0.6 },
        { defId: 'charger', count: 2, eliteChance: 0.5 },
        { defId: 'acolyte', count: 3 },
      ],
      [
        { defId: 'wraith', count: 2, eliteChance: 0.55 },
        { defId: 'crusher', count: 1, eliteChance: 0.6 },
        { defId: 'warden', count: 1, eliteChance: 0.5 },
        { defId: 'bomber', count: 2 },
      ],
    ],
  },
];

export interface EndlessScaleFactors {
  hpMult: number;
  damageMult: number;
  speedMult: number;
  goldMult: number;
  eliteChanceBonus: number;
}

/** Enemy health by room. Boons multiply each other, so the hero's power speeds up and this has to as well. */
const healthAt = (step: number): number => 1.25 * Math.exp(0.11 * step + 0.0035 * step * step);
const BASE_DAMAGE = 0.85;
const DAMAGE_GROWTH = 1.06;
const ROOMS_IN_ACT = 7;

/** `roomInAct` counts from 1 and includes the boss room. */
export function getEndlessScaling(act: 1 | 2 | 3, endlessLoop: number, roomInAct = 1): EndlessScaleFactors {
  const step = (act - 1) * ROOMS_IN_ACT + roomInAct - 1;

  if (endlessLoop <= 0) {
    return {
      hpMult: healthAt(step),
      damageMult: BASE_DAMAGE * Math.pow(DAMAGE_GROWTH, step),
      speedMult: 1.0,
      goldMult: 1.0 + (act - 1) * 0.2,
      eliteChanceBonus: 0,
    };
  }

  // A loop starts about where the last act stood and climbs more gently
  const late = 14 + step * 0.45;
  return {
    hpMult: healthAt(late) * Math.pow(1.5, endlessLoop),
    damageMult: BASE_DAMAGE * Math.pow(DAMAGE_GROWTH, late) * Math.pow(1.16, endlessLoop),
    speedMult: Math.min(1.42, 1.0 + endlessLoop * 0.08),
    goldMult: 1.3 + endlessLoop * 0.35,
    eliteChanceBonus: Math.min(0.65, endlessLoop * 0.18),
  };
}

export function getEnemyDef(id: EnemyArchetypeId): EnemyDef {
  return ENEMIES[id];
}

export function getBossDef(id: BossId): BossDef {
  return BOSSES[id];
}

export function getBossForAct(act: 1 | 2 | 3): BossDef {
  if (act === 1) return BOSSES.iron_reaper;
  if (act === 2) return BOSSES.storm_twins;
  return BOSSES.crimson_sovereign;
}

export function getRoomWaveTable(act: 1 | 2 | 3, roomInAct: number): RoomWaveTable {
  const clampedRoom = Math.max(1, Math.min(3, roomInAct)) as 1 | 2 | 3;
  return (
    ROOM_WAVE_TABLES.find((t) => t.act === act && t.roomInAct === clampedRoom) ??
    ROOM_WAVE_TABLES[0]
  );
}
