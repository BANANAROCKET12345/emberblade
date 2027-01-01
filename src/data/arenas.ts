import {
  ARENA_HEIGHT,
  ARENA_TOP_WALL,
  ARENA_WALL,
  ARENA_WIDTH,
  ArenaLayoutDef,
  DoorRewardType,
  ELEMENT_META,
  PALETTE,
  Rect,
} from '../types';
import { BOSS_ROOM } from './rooms';

/**
 * Physical Twin Portal Door bounding boxes along the top basalt wall.
 * Players can walk/dash directly into these doors once the room is cleared,
 * or click the quick-select HUD button / press 1 or 2.
 */
export const DOOR_LEFT_RECT: Rect = {
  x: 224,
  y: 8,
  width: 112,
  height: 60,
};

export const DOOR_RIGHT_RECT: Rect = {
  x: 624,
  y: 8,
  width: 112,
  height: 60,
};

export interface DoorRewardMeta {
  type: DoorRewardType;
  label: string;
  sublabel: string;
  accent: string;
  icon: string;
}

export const DOOR_REWARD_META: Record<DoorRewardType, DoorRewardMeta> = {
  ember: {
    type: 'ember',
    label: '炽炎神佑',
    sublabel: ELEMENT_META.ember.tagline,
    accent: PALETTE.ember,
    icon: 'flame',
  },
  volt: {
    type: 'volt',
    label: '雷殛神佑',
    sublabel: ELEMENT_META.volt.tagline,
    accent: PALETTE.volt,
    icon: 'bolt',
  },
  frost: {
    type: 'frost',
    label: '霜刃神佑',
    sublabel: ELEMENT_META.frost.tagline,
    accent: PALETTE.frost,
    icon: 'snow',
  },
  blood: {
    type: 'blood',
    label: '血月神佑',
    sublabel: ELEMENT_META.blood.tagline,
    accent: PALETTE.crimson,
    icon: 'blood',
  },
  chaos: {
    type: 'chaos',
    label: '混沌契约',
    sublabel: '高风险疯狂整活质变',
    accent: PALETTE.emerald,
    icon: 'vortex',
  },
  forge: {
    type: 'forge',
    label: '灰烬铁砧',
    sublabel: '武器专属强化锻造',
    accent: PALETTE.gold,
    icon: 'anvil',
  },
  shop: {
    type: 'shop',
    label: '黑市秘商',
    sublabel: '金币购买圣物与补给',
    accent: PALETTE.gold,
    icon: 'coin',
  },
  heal: {
    type: 'heal',
    label: '血月圣泉',
    sublabel: '恢复 45% 生命 + 护盾',
    accent: PALETTE.emerald,
    icon: 'spring',
  },
  boss: {
    type: 'boss',
    label: '首领魔殿',
    sublabel: '击败本幕霸主开启下一幕',
    accent: PALETTE.crimson,
    icon: 'skull',
  },
};

export const ACT_THEMES: Record<
  1 | 2 | 3,
  {
    name: string;
    nameEn: string;
    floorTone: string;
    floorAccent: string;
    tileTone: string;
    ambientGlow: string;
    brazierColor: string;
  }
> = {
  1: {
    name: '第一幕 · 烬铁地窟',
    nameEn: 'ACT I · BASALT CRYPT',
    floorTone: '#171211',
    floorAccent: '#251C19',
    tileTone: '#1E1715',
    ambientGlow: PALETTE.ember,
    brazierColor: PALETTE.gold,
  },
  2: {
    name: '第二幕 · 雷殛回廊',
    nameEn: 'ACT II · STORM SANCTUM',
    floorTone: '#121518',
    floorAccent: '#1B2226',
    tileTone: '#171C20',
    ambientGlow: PALETTE.volt,
    brazierColor: PALETTE.volt,
  },
  3: {
    name: '第三幕 · 血月圣殿',
    nameEn: 'ACT III · BLOODMOON CITADEL',
    floorTone: '#181012',
    floorAccent: '#28161A',
    tileTone: '#1F1316',
    ambientGlow: PALETTE.crimson,
    brazierColor: PALETTE.crimson,
  },
};

function makeWallBraziers(color: string): ArenaLayoutDef['braziers'] {
  return [
    { x: 112, y: 56, color, radius: 138, phase: 0.0 },
    { x: 480, y: 56, color, radius: 150, phase: 1.4 },
    { x: 848, y: 56, color, radius: 138, phase: 2.8 },
    { x: 52, y: 310, color, radius: 126, phase: 0.9 },
    { x: 908, y: 310, color, radius: 126, phase: 2.2 },
    { x: 170, y: 552, color, radius: 132, phase: 3.7 },
    { x: 790, y: 552, color, radius: 132, phase: 4.9 },
  ];
}

const DEFAULT_DOORS = {
  left: DOOR_LEFT_RECT,
  right: DOOR_RIGHT_RECT,
};

function makeLayout(
  id: string,
  name: string,
  act: 1 | 2 | 3,
  enemySpawns: ArenaLayoutDef['enemySpawns'],
  pillars: ArenaLayoutDef['pillars'],
): ArenaLayoutDef {
  const theme = ACT_THEMES[act];
  return {
    id,
    name,
    act,
    isBossArena: false,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    wallThickness: ARENA_WALL,
    topWallThickness: ARENA_TOP_WALL,
    floorTone: theme.floorTone,
    floorAccent: theme.floorAccent,
    tileTone: theme.tileTone,
    ambientGlow: theme.ambientGlow,
    playerSpawn: { x: 480, y: 500 },
    bossSpawn: { x: 480, y: 200 },
    enemySpawns,
    pillars,
    braziers: makeWallBraziers(theme.brazierColor),
    doors: DEFAULT_DOORS,
  };
}

/**
 * Distinct combat & boss arenas on the canonical 960 x 600 grid.
 * Pillars are carefully spaced for crisp line-of-sight cover, dash weaving,
 * and Iron Charger wall-stun setups without ever trapping the player.
 */
export const ARENA_LAYOUTS: ArenaLayoutDef[] = [
  // Variant A: Twin Pillars (Room 1 of each Act — super open for immediate slashing)
  {
    id: 'crypt_twin_pillars',
    name: '玄武双柱厅',
    act: 1,
    isBossArena: false,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    wallThickness: ARENA_WALL,
    topWallThickness: ARENA_TOP_WALL,
    floorTone: ACT_THEMES[1].floorTone,
    floorAccent: ACT_THEMES[1].floorAccent,
    tileTone: ACT_THEMES[1].tileTone,
    ambientGlow: ACT_THEMES[1].ambientGlow,
    playerSpawn: { x: 480, y: 476 },
    bossSpawn: { x: 480, y: 200 },
    enemySpawns: [
      { x: 240, y: 175 },
      { x: 480, y: 165 },
      { x: 720, y: 175 },
      { x: 170, y: 300 },
      { x: 790, y: 300 },
      { x: 340, y: 245 },
      { x: 620, y: 245 },
      { x: 480, y: 310 },
    ],
    pillars: [
      { id: 'p_left', x: 256, y: 274, width: 52, height: 52, kind: 'pillar' },
      { id: 'p_right', x: 652, y: 274, width: 52, height: 52, kind: 'pillar' },
    ],
    braziers: makeWallBraziers(ACT_THEMES[1].brazierColor),
    doors: DEFAULT_DOORS,
  },

  // Variant B: Four Corner Sanctum (great for kiting Chargers & Acolytes)
  {
    id: 'sanctum_four_pillars',
    name: '四柱试炼廊',
    act: 1,
    isBossArena: false,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    wallThickness: ARENA_WALL,
    topWallThickness: ARENA_TOP_WALL,
    floorTone: ACT_THEMES[1].floorTone,
    floorAccent: ACT_THEMES[1].floorAccent,
    tileTone: ACT_THEMES[1].tileTone,
    ambientGlow: ACT_THEMES[1].ambientGlow,
    playerSpawn: { x: 480, y: 492 },
    bossSpawn: { x: 480, y: 210 },
    enemySpawns: [
      { x: 480, y: 150 },
      { x: 185, y: 165 },
      { x: 775, y: 165 },
      { x: 480, y: 295 },
      { x: 165, y: 345 },
      { x: 795, y: 345 },
      { x: 360, y: 225 },
      { x: 600, y: 225 },
    ],
    pillars: [
      { id: 'p_tl', x: 228, y: 186, width: 48, height: 48, kind: 'pillar' },
      { id: 'p_tr', x: 684, y: 186, width: 48, height: 48, kind: 'pillar' },
      { id: 'p_bl', x: 228, y: 386, width: 48, height: 48, kind: 'pillar' },
      { id: 'p_br', x: 684, y: 386, width: 48, height: 48, kind: 'pillar' },
    ],
    braziers: makeWallBraziers(ACT_THEMES[1].brazierColor),
    doors: DEFAULT_DOORS,
  },

  // Variant C: Center Altar + Flanks (great for Burrow ambushes & Obelisk cover)
  {
    id: 'altar_crucible',
    name: '血祭中央坛',
    act: 2,
    isBossArena: false,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    wallThickness: ARENA_WALL,
    topWallThickness: ARENA_TOP_WALL,
    floorTone: ACT_THEMES[2].floorTone,
    floorAccent: ACT_THEMES[2].floorAccent,
    tileTone: ACT_THEMES[2].tileTone,
    ambientGlow: ACT_THEMES[2].ambientGlow,
    playerSpawn: { x: 480, y: 494 },
    bossSpawn: { x: 480, y: 195 },
    enemySpawns: [
      { x: 210, y: 165 },
      { x: 750, y: 165 },
      { x: 480, y: 155 },
      { x: 165, y: 300 },
      { x: 795, y: 300 },
      { x: 315, y: 350 },
      { x: 645, y: 350 },
      { x: 480, y: 385 },
    ],
    pillars: [
      { id: 'p_center', x: 446, y: 264, width: 68, height: 56, kind: 'brazier_pedestal' },
      { id: 'p_flank_l', x: 170, y: 222, width: 44, height: 44, kind: 'statue' },
      { id: 'p_flank_r', x: 746, y: 222, width: 44, height: 44, kind: 'statue' },
    ],
    braziers: [
      ...makeWallBraziers(ACT_THEMES[2].brazierColor),
      { x: 480, y: 292, color: PALETTE.gold, radius: 118, phase: 1.9 },
    ],
    doors: DEFAULT_DOORS,
  },

  // Boss Arena Template (wide open center with 2 outer cover pillars)
  {
    id: 'boss_colosseum',
    name: '血月决斗殿',
    act: 3,
    isBossArena: true,
    width: ARENA_WIDTH,
    height: ARENA_HEIGHT,
    wallThickness: ARENA_WALL,
    topWallThickness: ARENA_TOP_WALL,
    floorTone: ACT_THEMES[3].floorTone,
    floorAccent: ACT_THEMES[3].floorAccent,
    tileTone: ACT_THEMES[3].tileTone,
    ambientGlow: ACT_THEMES[3].ambientGlow,
    playerSpawn: { x: 480, y: 492 },
    bossSpawn: { x: 480, y: 204 },
    enemySpawns: [
      { x: 320, y: 205 },
      { x: 640, y: 205 },
      { x: 200, y: 320 },
      { x: 760, y: 320 },
      { x: 480, y: 170 },
    ],
    pillars: [
      { id: 'b_left', x: 158, y: 274, width: 52, height: 52, kind: 'pillar' },
      { id: 'b_right', x: 750, y: 274, width: 52, height: 52, kind: 'pillar' },
    ],
    braziers: makeWallBraziers(ACT_THEMES[3].brazierColor),
    doors: DEFAULT_DOORS,
  },

  // Act-specific rooms
  makeLayout('broken_nave', '断柱斜廊', 1, [
    { x: 130, y: 300 },
    { x: 380, y: 150 },
    { x: 600, y: 170 },
    { x: 820, y: 220 },
    { x: 830, y: 420 },
    { x: 600, y: 420 },
    { x: 300, y: 420 },
    { x: 480, y: 190 },
  ], [
    { id: 'broken_nave_0', x: 214, y: 176, width: 48, height: 48, kind: 'pillar' },
    { id: 'broken_nave_1', x: 456, y: 268, width: 48, height: 48, kind: 'pillar' },
    { id: 'broken_nave_2', x: 698, y: 360, width: 48, height: 48, kind: 'pillar' },
  ]),
  makeLayout('ember_gauntlet', '焦铁夹道', 1, [
    { x: 160, y: 160 },
    { x: 480, y: 140 },
    { x: 800, y: 160 },
    { x: 160, y: 330 },
    { x: 800, y: 330 },
    { x: 480, y: 310 },
    { x: 330, y: 170 },
    { x: 640, y: 170 },
  ], [
    { id: 'ember_gauntlet_0', x: 290, y: 226, width: 124, height: 34, kind: 'pillar' },
    { id: 'ember_gauntlet_1', x: 546, y: 366, width: 124, height: 34, kind: 'pillar' },
  ]),
  makeLayout('storm_conduits', '四极导雷阵', 2, [
    { x: 180, y: 160 },
    { x: 780, y: 160 },
    { x: 150, y: 340 },
    { x: 810, y: 340 },
    { x: 480, y: 300 },
    { x: 360, y: 190 },
    { x: 600, y: 190 },
    { x: 480, y: 130 },
  ], [
    { id: 'storm_conduits_0', x: 458, y: 176, width: 44, height: 44, kind: 'statue' },
    { id: 'storm_conduits_1', x: 288, y: 288, width: 44, height: 44, kind: 'statue' },
    { id: 'storm_conduits_2', x: 628, y: 288, width: 44, height: 44, kind: 'statue' },
    { id: 'storm_conduits_3', x: 458, y: 392, width: 44, height: 44, kind: 'statue' },
  ]),
  makeLayout('moon_cloister', '血月回廊', 3, [
    { x: 130, y: 150 },
    { x: 340, y: 150 },
    { x: 620, y: 150 },
    { x: 830, y: 150 },
    { x: 130, y: 310 },
    { x: 340, y: 310 },
    { x: 620, y: 310 },
    { x: 830, y: 310 },
  ], [
    { id: 'moon_cloister_0', x: 208, y: 196, width: 42, height: 42, kind: 'pillar' },
    { id: 'moon_cloister_1', x: 459, y: 196, width: 42, height: 42, kind: 'statue' },
    { id: 'moon_cloister_2', x: 710, y: 196, width: 42, height: 42, kind: 'pillar' },
    { id: 'moon_cloister_3', x: 208, y: 366, width: 42, height: 42, kind: 'pillar' },
    { id: 'moon_cloister_4', x: 459, y: 366, width: 42, height: 42, kind: 'statue' },
    { id: 'moon_cloister_5', x: 710, y: 366, width: 42, height: 42, kind: 'pillar' },
  ]),
  makeLayout('bone_forge', '铁骨熔炉', 1, [
    { x: 150, y: 150 },
    { x: 480, y: 140 },
    { x: 810, y: 150 },
    { x: 130, y: 400 },
    { x: 830, y: 400 },
    { x: 480, y: 290 },
    { x: 330, y: 340 },
    { x: 630, y: 340 },
  ], [
    { id: 'bone_forge_0', x: 250, y: 200, width: 46, height: 46, kind: 'statue' },
    { id: 'bone_forge_1', x: 664, y: 200, width: 46, height: 46, kind: 'statue' },
    { id: 'bone_forge_2', x: 446, y: 384, width: 68, height: 44, kind: 'pillar' },
  ]),
  makeLayout('split_hall', '断壁深殿', 2, [
    { x: 200, y: 150 },
    { x: 760, y: 150 },
    { x: 340, y: 150 },
    { x: 620, y: 150 },
    { x: 160, y: 330 },
    { x: 800, y: 330 },
    { x: 340, y: 360 },
    { x: 620, y: 360 },
  ], [
    { id: 'split_hall_0', x: 463, y: 170, width: 34, height: 96, kind: 'pillar' },
    { id: 'split_hall_1', x: 220, y: 262, width: 84, height: 34, kind: 'pillar' },
    { id: 'split_hall_2', x: 656, y: 262, width: 84, height: 34, kind: 'pillar' },
  ]),
  makeLayout('storm_steps', '雷霆斜阵', 2, [
    { x: 150, y: 150 },
    { x: 480, y: 150 },
    { x: 810, y: 150 },
    { x: 150, y: 300 },
    { x: 810, y: 300 },
    { x: 420, y: 300 },
    { x: 560, y: 330 },
    { x: 700, y: 430 },
  ], [
    { id: 'storm_steps_0', x: 268, y: 346, width: 44, height: 44, kind: 'statue' },
    { id: 'storm_steps_1', x: 346, y: 200, width: 44, height: 44, kind: 'pillar' },
    { id: 'storm_steps_2', x: 570, y: 200, width: 44, height: 44, kind: 'pillar' },
    { id: 'storm_steps_3', x: 648, y: 346, width: 44, height: 44, kind: 'statue' },
  ]),
  makeLayout('moon_crescent', '残月座', 3, [
    { x: 140, y: 150 },
    { x: 400, y: 140 },
    { x: 560, y: 140 },
    { x: 820, y: 150 },
    { x: 140, y: 420 },
    { x: 820, y: 420 },
    { x: 480, y: 290 },
    { x: 480, y: 380 },
  ], [
    { id: 'moon_crescent_0', x: 214, y: 230, width: 42, height: 42, kind: 'statue' },
    { id: 'moon_crescent_1', x: 318, y: 320, width: 42, height: 42, kind: 'pillar' },
    { id: 'moon_crescent_2', x: 600, y: 320, width: 42, height: 42, kind: 'pillar' },
    { id: 'moon_crescent_3', x: 704, y: 230, width: 42, height: 42, kind: 'statue' },
  ]),
];

/** Combat-room pool per act; a run's layoutSeed shuffles it, so no room repeats within an act. */
const ACT_LAYOUT_POOLS: Record<1 | 2 | 3, string[]> = {
  1: ['crypt_twin_pillars', 'sanctum_four_pillars', 'broken_nave', 'ember_gauntlet', 'bone_forge', 'split_hall'],
  2: ['altar_crucible', 'storm_conduits', 'sanctum_four_pillars', 'ember_gauntlet', 'storm_steps', 'split_hall'],
  3: ['moon_cloister', 'altar_crucible', 'broken_nave', 'crypt_twin_pillars', 'storm_conduits', 'moon_crescent'],
};

function pickLayout(act: 1 | 2 | 3, roomInAct: number, seed: number): ArenaLayoutDef {
  // Seed 0 keeps the original fixed order; the opening room is always the open tutorial hall
  if (seed <= 0 || (act === 1 && roomInAct === 1)) {
    return ARENA_LAYOUTS[(roomInAct - 1 + (act - 1)) % 3];
  }
  const pool = ACT_LAYOUT_POOLS[act].filter((id) => act !== 1 || id !== 'crypt_twin_pillars');
  let state = (seed * 7919 + act * 104729) >>> 0;
  for (let i = pool.length - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = Math.floor((state / 4294967296) * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const id = pool[(roomInAct - 1) % pool.length];
  return ARENA_LAYOUTS.find((l) => l.id === id) ?? ARENA_LAYOUTS[0];
}

/**
 * Returns an Act-themed ArenaLayoutDef for any (act, roomInAct) pair.
 * BOSS_ROOM is always the act's boss arena.
 */
export function getArenaLayout(act: 1 | 2 | 3, roomInAct: number, layoutSeed = 0): ArenaLayoutDef {
  const theme = ACT_THEMES[act];
  const isBoss = roomInAct >= BOSS_ROOM;

  const base = isBoss
    ? ARENA_LAYOUTS[3]
    : pickLayout(act, roomInAct, layoutSeed);

  return {
    ...base,
    act,
    isBossArena: isBoss,
    name: isBoss ? `${theme.name} · 首领殿` : `${theme.name} · ${base.name}`,
    floorTone: theme.floorTone,
    floorAccent: theme.floorAccent,
    tileTone: theme.tileTone,
    ambientGlow: theme.ambientGlow,
    braziers: base.braziers.map((b) => ({
      ...b,
      color: theme.brazierColor,
    })),
  };
}
