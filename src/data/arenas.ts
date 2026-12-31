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
    icon: '🔥',
  },
  volt: {
    type: 'volt',
    label: '雷殛神佑',
    sublabel: ELEMENT_META.volt.tagline,
    accent: PALETTE.volt,
    icon: '⚡',
  },
  frost: {
    type: 'frost',
    label: '霜刃神佑',
    sublabel: ELEMENT_META.frost.tagline,
    accent: PALETTE.frost,
    icon: '❄️',
  },
  blood: {
    type: 'blood',
    label: '血月神佑',
    sublabel: ELEMENT_META.blood.tagline,
    accent: PALETTE.crimson,
    icon: '🩸',
  },
  chaos: {
    type: 'chaos',
    label: '混沌契约',
    sublabel: '高风险疯狂整活质变',
    accent: PALETTE.emerald,
    icon: '🌀',
  },
  forge: {
    type: 'forge',
    label: '灰烬铁砧',
    sublabel: '武器专属强化锻造',
    accent: PALETTE.gold,
    icon: '⚒️',
  },
  shop: {
    type: 'shop',
    label: '黑市秘商',
    sublabel: '金币购买圣物与补给',
    accent: PALETTE.gold,
    icon: '🪙',
  },
  heal: {
    type: 'heal',
    label: '血月圣泉',
    sublabel: '恢复 45% 生命 + 护盾',
    accent: PALETTE.emerald,
    icon: '💚',
  },
  boss: {
    type: 'boss',
    label: '首领魔殿',
    sublabel: '击败本幕霸主开启下一幕',
    accent: PALETTE.crimson,
    icon: '💀',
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
];

/**
 * Returns an Act-themed ArenaLayoutDef for any (act, roomInAct) pair.
 * roomInAct === 4 is always the Act Boss Arena.
 */
export function getArenaLayout(act: 1 | 2 | 3, roomInAct: number): ArenaLayoutDef {
  const theme = ACT_THEMES[act];
  const isBoss = roomInAct >= 4;

  const base = isBoss
    ? ARENA_LAYOUTS[3]
    : ARENA_LAYOUTS[(roomInAct - 1 + (act - 1)) % 3];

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
