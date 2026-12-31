import { PALETTE } from '../types';

/** Permanent upgrades bought with Blood Ash (血烬) between runs. */
export interface UpgradeDef {
  id: string;
  name: string;
  nameEn: string;
  description: string;
  icon: string;
  accent: string;
  /** Cost of each rank; its length is the maximum rank. */
  costs: number[];
  perRank: number;
  format: (total: number) => string;
}

export const UPGRADES: UpgradeDef[] = [
  {
    id: 'vigor',
    name: '血肉锻体',
    nameEn: 'FORGED FLESH',
    description: '每级最大生命 +8。',
    icon: 'heart',
    accent: PALETTE.crimson,
    costs: [30, 55, 90, 140, 200],
    perRank: 8,
    format: (v) => `最大生命 +${v}`,
  },
  {
    id: 'edge',
    name: '烬刃淬火',
    nameEn: 'TEMPERED EDGE',
    description: '每级全部伤害 +3%。',
    icon: 'swords',
    accent: PALETTE.ember,
    costs: [40, 70, 110, 160, 220],
    perRank: 3,
    format: (v) => `全部伤害 +${v}%`,
  },
  {
    id: 'purse',
    name: '旧日钱袋',
    nameEn: 'OLD PURSE',
    description: '每级开局携带 15 金币。',
    icon: 'coin',
    accent: PALETTE.gold,
    costs: [25, 50, 85],
    perRank: 15,
    format: (v) => `开局金币 +${v}`,
  },
  {
    id: 'afterglow',
    name: '残月余辉',
    nameEn: 'MOON AFTERGLOW',
    description: '每级开局奥义充能 +15%。',
    icon: 'moon',
    accent: PALETTE.crimsonBright,
    costs: [35, 60, 100],
    perRank: 15,
    format: (v) => `开局奥义 +${v}%`,
  },
  {
    id: 'ward',
    name: '寒曜护符',
    nameEn: 'CRYO WARD',
    description: '每级进入房间时至少拥有 5 点护盾。',
    icon: 'shield',
    accent: PALETTE.frost,
    costs: [45, 80, 130],
    perRank: 5,
    format: (v) => `入室护盾 ${v}`,
  },
  {
    id: 'undying',
    name: '不灭余烬',
    nameEn: 'UNDYING EMBER',
    description: '每局一次，致命伤后以 40% 生命复活并震退弹幕。',
    icon: 'flame',
    accent: PALETTE.emberHot,
    costs: [180],
    perRank: 1,
    format: (v) => `每局复活 ${v} 次`,
  },
];

export function getUpgradeDef(id: string): UpgradeDef | undefined {
  return UPGRADES.find((u) => u.id === id);
}

export function upgradeValue(upgrades: Record<string, number>, id: string): number {
  const def = getUpgradeDef(id);
  if (!def) return 0;
  return Math.max(0, Math.min(def.costs.length, upgrades[id] ?? 0)) * def.perRank;
}

/** Cost of the next rank, or null when maxed out. */
export function nextUpgradeCost(upgrades: Record<string, number>, id: string): number | null {
  const def = getUpgradeDef(id);
  if (!def) return null;
  return def.costs[upgrades[id] ?? 0] ?? null;
}

export function computeAshReward(roomsCleared: number, kills: number, victory: boolean): number {
  return roomsCleared * 5 + Math.floor(kills / 4) + (victory ? 40 : 0);
}

/** God Mode: 20% damage reduction, +2% for each death, capped at 60%. */
export function godModeReduction(deaths: number): number {
  return Math.min(0.6, 0.2 + Math.max(0, deaths) * 0.02);
}
