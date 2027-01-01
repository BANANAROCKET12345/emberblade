import { getDashStrike, getWeaponDef } from '../data/weapons';
import {
  ArenaLayoutDef,
  CombatEvent,
  ELEMENT_META,
  ElementId,
  EnemyInstance,
  FloorDecal,
  GameSettings,
  HazardZone,
  InputState,
  PALETTE,
  Phantom,
  Pickup,
  PlayerState,
  PortalDoor,
  Projectile,
  Rect,
  RunTelemetry,
  SlashArc,
  StyleRank,
  StyleState,
  WeaponId,
} from '../types';
import { ComputedPlayerStats } from './boonSystem';

export interface PendingAftershock {
  x: number;
  y: number;
  timer: number;
  radius: number;
  damage: number;
  stun: number;
}

/** A Bloodmoon art that plays out over time. */
export interface UltimateState {
  timeLeft: number;
  /** Time until the next blow. */
  next: number;
  blows: number;
}

export interface CombatContext {
  arena: ArenaLayoutDef;
  player: PlayerState;
  stats: ComputedPlayerStats;
  enemies: EnemyInstance[];
  slashArcs: SlashArc[];
  projectiles: Projectile[];
  hazards: HazardZone[];
  pickups: Pickup[];
  decals: FloorDecal[];
  doors: PortalDoor[];
  doorsOpen: boolean;
  style: StyleState;
  telemetry: RunTelemetry;
  settings: GameSettings;
  events: CombatEvent[];
  elapsedTime: number;
  hitstopTimer: number;
  bulletTimeTimer: number;
  timeScale: number;
  nextEntityId: number;

  // Internal combat tracking
  currentSwingHitUids: Set<number>;
  currentSwingParriedIds: Set<number>;
  currentSwingAngle: number;
  currentSwingStep: 0 | 1 | 2;
  currentSwingArcSpawned: boolean;
  currentSwingLungeTimer: number;
  parryGraceTimer: number;
  postDashBuffTimer: number;
  /** Time left in which a dash counts as a perfect dodge. Hit/spawn i-frames never set this. */
  dodgeWindowTimer: number;
  parryNextStrikeBuff: boolean;
  dashTrailTimer: number;
  burrowDecalTimer: number;
  pendingAftershocks: PendingAftershock[];
  thermalPulseTimers: Map<number, number>;
  hazardTickCooldowns: Map<string, number>;

  /** Slow motion after the last kill of a room. */
  killSlowTimer: number;
  phantom: Phantom | null;
  ultimate: UltimateState | null;
  /** Attack was pressed during a dash: it ends in a dash strike. */
  dashStrikeQueued: boolean;
  /** Time after a dash in which an attack still becomes a dash strike. */
  dashStrikeWindow: number;
  currentSwingDash: boolean;
  orbitAngle: number;

  onEnemyDied?: (enemy: EnemyInstance) => void;
}

const STYLE_THRESHOLDS: Array<{ rank: StyleRank; min: number; next: number }> = [
  { rank: 'D', min: 0, next: 35 },
  { rank: 'C', min: 35, next: 85 },
  { rank: 'B', min: 85, next: 155 },
  { rank: 'A', min: 155, next: 245 },
  { rank: 'S', min: 245, next: 350 },
  { rank: 'SSS', min: 350, next: 500 },
];

const STYLE_RANK_INDEX: Record<StyleRank, number> = {
  D: 0,
  C: 1,
  B: 2,
  A: 3,
  S: 4,
  SSS: 5,
};

/** Hits in a row needed for each combo tier. Higher tiers hit harder and look bigger. */
export const COMBO_TIERS = [12, 30, 60] as const;
export const COMBO_TIER_DAMAGE = 0.06;

export function comboTier(comboCount: number): number {
  return COMBO_TIERS.filter((min) => comboCount >= min).length;
}

export function createInitialStyle(): StyleState {
  return {
    rank: 'D',
    score: 0,
    nextThreshold: 35,
    comboCount: 0,
    decayTimer: 0,
    peakRank: 'D',
  };
}

export function normalizeAngle(angle: number): number {
  let a = angle;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export function angleDiff(a: number, b: number): number {
  return normalizeAngle(a - b);
}

export function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

export function resolveCircleRect(
  cx: number,
  cy: number,
  radius: number,
  rect: Rect,
): { x: number; y: number; hit: boolean } {
  const closestX = Math.max(rect.x, Math.min(cx, rect.x + rect.width));
  const closestY = Math.max(rect.y, Math.min(cy, rect.y + rect.height));
  const dx = cx - closestX;
  const dy = cy - closestY;
  const d2 = dx * dx + dy * dy;

  if (d2 >= radius * radius) {
    return { x: cx, y: cy, hit: false };
  }

  if (d2 < 0.0001) {
    // Circle center is inside the rect; push out along shallowest axis
    const leftPen = cx - rect.x;
    const rightPen = rect.x + rect.width - cx;
    const topPen = cy - rect.y;
    const bottomPen = rect.y + rect.height - cy;
    const minPen = Math.min(leftPen, rightPen, topPen, bottomPen);
    if (minPen === leftPen) return { x: rect.x - radius, y: cy, hit: true };
    if (minPen === rightPen) return { x: rect.x + rect.width + radius, y: cy, hit: true };
    if (minPen === topPen) return { x: cx, y: rect.y - radius, hit: true };
    return { x: cx, y: rect.y + rect.height + radius, hit: true };
  }

  const d = Math.sqrt(d2);
  const overlap = radius - d;
  return {
    x: cx + (dx / d) * overlap,
    y: cy + (dy / d) * overlap,
    hit: true,
  };
}

export function resolveArenaPosition(
  x: number,
  y: number,
  radius: number,
  arena: ArenaLayoutDef,
  options?: { allowDoorRecess?: boolean; ignorePillars?: boolean },
): { x: number; y: number; hitWall: boolean; hitPillar: boolean } {
  let nx = x;
  let ny = y;
  let hitWall = false;
  let hitPillar = false;

  if (!options?.ignorePillars) {
    for (const pillar of arena.pillars) {
      const res = resolveCircleRect(nx, ny, radius, pillar);
      if (res.hit) {
        nx = res.x;
        ny = res.y;
        hitPillar = true;
      }
    }
  }

  const minX = arena.wallThickness + radius;
  const maxX = arena.width - arena.wallThickness - radius;
  let minY = arena.topWallThickness + radius;
  const maxY = arena.height - arena.wallThickness - radius;

  if (options?.allowDoorRecess) {
    const inLeftDoor =
      nx >= arena.doors.left.x + 8 && nx <= arena.doors.left.x + arena.doors.left.width - 8;
    const inRightDoor =
      nx >= arena.doors.right.x + 8 && nx <= arena.doors.right.x + arena.doors.right.width - 8;
    if (inLeftDoor || inRightDoor) {
      minY = arena.topWallThickness - 10;
    }
  }

  if (nx < minX) {
    nx = minX;
    hitWall = true;
  } else if (nx > maxX) {
    nx = maxX;
    hitWall = true;
  }

  if (ny < minY) {
    ny = minY;
    hitWall = true;
  } else if (ny > maxY) {
    ny = maxY;
    hitWall = true;
  }

  return { x: nx, y: ny, hitWall, hitPillar };
}

export function addStylePoints(
  style: StyleState,
  telemetry: RunTelemetry,
  points: number,
  incrementCombo: boolean,
): void {
  style.score = Math.min(500, style.score + points);
  style.decayTimer = 3.6;
  if (incrementCombo) {
    style.comboCount += 1;
    if (style.comboCount > telemetry.maxCombo) {
      telemetry.maxCombo = style.comboCount;
    }
  }
  syncStyleRank(style, telemetry);
}

export function syncStyleRank(style: StyleState, telemetry: RunTelemetry): void {
  let matched = STYLE_THRESHOLDS[0];
  for (const tier of STYLE_THRESHOLDS) {
    if (style.score >= tier.min) {
      matched = tier;
    }
  }
  style.rank = matched.rank;
  style.nextThreshold = matched.next;
  if (STYLE_RANK_INDEX[style.rank] > STYLE_RANK_INDEX[style.peakRank]) {
    style.peakRank = style.rank;
  }
  if (STYLE_RANK_INDEX[style.rank] > STYLE_RANK_INDEX[telemetry.peakStyleRank]) {
    telemetry.peakStyleRank = style.rank;
  }
}

export function updateStyleDecay(style: StyleState, telemetry: RunTelemetry, dt: number): void {
  if (style.decayTimer > 0) {
    style.decayTimer = Math.max(0, style.decayTimer - dt);
    return;
  }
  if (style.score > 0) {
    style.score = Math.max(0, style.score - 22 * dt);
    if (style.score === 0) {
      style.comboCount = 0;
    }
    syncStyleRank(style, telemetry);
  }
}

export function penalizeStyleOnHit(style: StyleState, telemetry: RunTelemetry): void {
  style.score = Math.max(0, style.score - 75);
  style.comboCount = Math.floor(style.comboCount * 0.4);
  syncStyleRank(style, telemetry);
}

export function pushDecal(
  ctx: CombatContext,
  kind: FloorDecal['kind'],
  x: number,
  y: number,
  radius: number,
  angle = 0,
  alpha = 0.65,
): void {
  ctx.decals.push({
    id: ctx.nextEntityId++,
    kind,
    x,
    y,
    angle,
    radius,
    alpha,
  });
  if (ctx.decals.length > 48) {
    ctx.decals.shift();
  }
}

export function triggerHitstop(ctx: CombatContext, duration: number): void {
  if (!ctx.settings.hitstop) return;
  if (duration > ctx.hitstopTimer) {
    ctx.hitstopTimer = duration;
  }
}

export function addUltCharge(ctx: CombatContext, rawAmount: number): void {
  const scaled = rawAmount * ctx.stats.ultChargeRateMult;
  ctx.player.ultCharge = Math.min(ctx.player.maxUltCharge, ctx.player.ultCharge + scaled);
}

export function healPlayer(player: PlayerState, amount: number): number {
  if (!player.alive || amount <= 0) return 0;
  const before = player.hp;
  player.hp = Math.min(player.maxHp, Math.round(player.hp + amount));
  return player.hp - before;
}

export function findNearestEnemy(
  enemies: EnemyInstance[],
  x: number,
  y: number,
  maxDist = Infinity,
  excludeUids?: Set<number>,
): EnemyInstance | null {
  let best: EnemyInstance | null = null;
  let bestD2 = maxDist * maxDist;
  for (const e of enemies) {
    if (!e.alive) continue;
    if (excludeUids?.has(e.uid)) continue;
    const d2 = distSq(x, y, e.x, e.y);
    if (d2 < bestD2) {
      bestD2 = d2;
      best = e;
    }
  }
  return best;
}

export function triggerPerfectDodge(ctx: CombatContext): boolean {
  const p = ctx.player;
  if (p.perfectDodgeCooldown > 0 || p.burrowState !== 'none') return false;

  p.perfectDodgeCooldown = ctx.stats.perfectDodgeCooldown;
  p.guaranteedCritTimer = Math.max(p.guaranteedCritTimer, ctx.stats.guaranteedCritDuration);
  p.dashCharges = Math.min(p.maxDashCharges, p.dashCharges + 1);
  ctx.bulletTimeTimer = Math.max(ctx.bulletTimeTimer, ctx.stats.bulletTimeDuration);
  ctx.timeScale = 0.28;

  addUltCharge(ctx, 14);
  addStylePoints(ctx.style, ctx.telemetry, 48, true);
  ctx.telemetry.perfectDodges += 1;
  ctx.telemetry.score += 180;
  ctx.events.push({ type: 'perfect_dodge', x: p.x, y: p.y });

  if (ctx.stats.parryDodgeLightning > 0) {
    strikeLightningAtNearest(ctx, p.x, p.y, ctx.stats.parryDodgeLightning, 420);
  }
  return true;
}

export function applyDamageToPlayer(
  ctx: CombatContext,
  rawDamage: number,
  sourceX?: number,
  sourceY?: number,
): boolean {
  const p = ctx.player;
  if (!p.alive) return false;
  if (p.burrowState === 'diving' || p.burrowState === 'underground' || p.burrowState === 'erupting') {
    return false;
  }
  if (p.iframeTimer > 0) {
    if (ctx.dodgeWindowTimer > 0) {
      triggerPerfectDodge(ctx);
    }
    return false;
  }

  const finalDmg = Math.max(1, Math.round(rawDamage * ctx.stats.damageTakenMult));
  let remaining = finalDmg;
  let blockedByShield = false;

  if (p.shield > 0) {
    const absorbed = Math.min(p.shield, remaining);
    p.shield -= absorbed;
    remaining -= absorbed;
    if (remaining <= 0) {
      blockedByShield = true;
    }
  }

  if (remaining > 0) {
    p.hp = Math.max(0, p.hp - remaining);
    ctx.telemetry.damageTaken += remaining;
    penalizeStyleOnHit(ctx.style, ctx.telemetry);
  }

  p.hitFlash = 0.22;
  p.iframeTimer = Math.max(p.iframeTimer, 0.45);
  triggerHitstop(ctx, 0.04);

  if (sourceX !== undefined && sourceY !== undefined) {
    const ka = Math.atan2(p.y - sourceY, p.x - sourceX);
    const pushed = resolveArenaPosition(
      p.x + Math.cos(ka) * 16,
      p.y + Math.sin(ka) * 16,
      p.radius,
      ctx.arena,
    );
    p.x = pushed.x;
    p.y = pushed.y;
  }

  ctx.events.push({
    type: 'player_hit',
    x: p.x,
    y: p.y,
    damage: finalDmg,
    blockedByShield,
  });

  if (p.hp <= 0) {
    p.alive = false;
  }
  return true;
}

export interface DamageEnemyOptions {
  angle?: number;
  knockback?: number;
  element?: ElementId;
  isCrit?: boolean;
  canTriggerOnHit?: boolean;
  isBleedOrDot?: boolean;
  hitstop?: number;
  ultGain?: number;
  /** Pierces a Storm Warden's frontal shield. */
  ignoreGuard?: boolean;
  /** Heavy enough to knock a light enemy out of its attack. */
  stagger?: boolean;
}

/** Light bodies lose their attack to a heavy blow; everyone else has too much poise. */
const STAGGERS = new Set<EnemyInstance['defId']>(['thrall', 'acolyte', 'bomber']);
const STAGGER_TIME = 0.34;
export const EXPOSED_TIME = 2.5;
const EXPOSED_BONUS = 1.3;

function breakShield(ctx: CombatContext, enemy: EnemyInstance): void {
  enemy.shield = 0;
  enemy.exposedTimer = EXPOSED_TIME;
  if (!enemy.isBoss) {
    enemy.state = 'stunned';
    enemy.stateTimer = 0;
    enemy.stateDuration = 0.6;
  }
  triggerHitstop(ctx, 0.09);
  ctx.events.push({ type: 'shield_break', x: enemy.x, y: enemy.y, color: enemy.accent, isBoss: enemy.isBoss });
}

/** Shield first, then health. Every source of damage has to go through here. */
function drainEnemy(ctx: CombatContext, enemy: EnemyInstance, amount: number): void {
  const absorbed = Math.min(enemy.shield, amount);
  if (absorbed > 0) {
    enemy.shield -= absorbed;
    if (enemy.shield <= 0.01) breakShield(ctx, enemy);
  }
  enemy.hp = Math.max(0, enemy.hp - (amount - absorbed));
}

function tryStagger(enemy: EnemyInstance): void {
  if (!enemy.alive || enemy.hp <= 0 || enemy.elite || enemy.isBoss || enemy.poiseCooldown || enemy.frozenTimer > 0) return;
  if (!STAGGERS.has(enemy.defId) || (enemy.state !== 'windup' && enemy.state !== 'attack')) return;
  enemy.state = 'stunned';
  enemy.stateTimer = 0;
  enemy.stateDuration = STAGGER_TIME;
  enemy.poiseCooldown = 1.5;
}

/** A Storm Warden's shield covers its front while it is advancing or winding up. */
export function isGuardedHit(enemy: EnemyInstance, hitAngle: number): boolean {
  if (enemy.defId !== 'warden' || enemy.frozenTimer > 0) return false;
  if (enemy.state !== 'chase' && enemy.state !== 'idle' && enemy.state !== 'windup') return false;
  return Math.abs(angleDiff(hitAngle + Math.PI, enemy.facing)) < 1.05;
}

export function applyDamageToEnemy(
  ctx: CombatContext,
  enemy: EnemyInstance,
  baseDamage: number,
  options: DamageEnemyOptions = {},
): number {
  if (!enemy.alive) return 0;

  let dmg = baseDamage;

  // Stunned Iron Charger vulnerability (+35%)
  if (enemy.state === 'stunned' && enemy.defId === 'charger') {
    dmg *= 1.35;
  }

  // Frost chill bonus
  if ((enemy.chillTimer > 0 || enemy.frozenTimer > 0) && ctx.stats.vsChillDamageBonus > 0) {
    dmg *= 1 + ctx.stats.vsChillDamageBonus;
  }

  // Duo Thermal Shock bonus (burn + chill/frozen)
  if (
    enemy.burnStacks > 0 &&
    (enemy.chillTimer > 0 || enemy.frozenTimer > 0) &&
    ctx.stats.thermalShockBonus > 0
  ) {
    dmg *= 1 + ctx.stats.thermalShockBonus;
  }

  // Blood Executioner bonus (< 45% HP)
  if (enemy.hp / enemy.maxHp < 0.45 && ctx.stats.executeBonus > 0) {
    dmg *= 1 + ctx.stats.executeBonus;
  }

  if (enemy.exposedTimer) dmg *= EXPOSED_BONUS;

  const angle =
    options.angle ?? Math.atan2(enemy.y - ctx.player.y, enemy.x - ctx.player.x);

  if (!options.isBleedOrDot && !options.ignoreGuard && isGuardedHit(enemy, angle)) {
    dmg *= 0.2;
    ctx.events.push({ type: 'guard', x: enemy.x, y: enemy.y, angle });
  }

  const finalDamage = Math.max(1, Math.round(dmg));

  drainEnemy(ctx, enemy, finalDamage);
  if (options.stagger || (options.isCrit && options.canTriggerOnHit)) tryStagger(enemy);

  enemy.hitFlash = 0.14;
  ctx.telemetry.damageDealt += finalDamage;

  if (options.knockback && options.knockback > 0 && !enemy.isBoss) {
    const kbScale = enemy.defId === 'crusher' || enemy.defId === 'obelisk' ? 0.4 : 1.0;
    enemy.hitKnockback.x += Math.cos(angle) * options.knockback * kbScale;
    enemy.hitKnockback.y += Math.sin(angle) * options.knockback * kbScale;
  } else if (options.knockback && enemy.isBoss) {
    enemy.hitKnockback.x += Math.cos(angle) * options.knockback * 0.12;
    enemy.hitKnockback.y += Math.sin(angle) * options.knockback * 0.12;
  }

  if (options.hitstop) {
    triggerHitstop(ctx, options.hitstop);
  }

  if (options.ultGain && options.ultGain > 0) {
    addUltCharge(ctx, options.ultGain);
  }

  if (options.isCrit) {
    ctx.telemetry.crits += 1;
    if (ctx.stats.critUltBonus > 0) {
      addUltCharge(ctx, ctx.stats.critUltBonus);
    }
    ctx.events.push({
      type: 'crit',
      x: enemy.x,
      y: enemy.y,
      damage: finalDamage,
      angle,
      element: options.element,
      enemyUid: enemy.uid,
    });
  } else {
    ctx.events.push({
      type: 'hit',
      x: enemy.x,
      y: enemy.y,
      damage: finalDamage,
      angle,
      element: options.element,
      enemyUid: enemy.uid,
    });
  }

  if (!options.isBleedOrDot) {
    addStylePoints(ctx.style, ctx.telemetry, options.isCrit ? 16 : 9, true);
  }

  // On-hit boon triggers (guarded against infinite recursion)
  if (options.canTriggerOnHit) {
    // Ember burn
    if (ctx.stats.burnApply > 0) {
      enemy.burnStacks = Math.min(8, enemy.burnStacks + ctx.stats.burnApply);
      enemy.burnTimer = 4.0;
    }

    // Frost chill
    if (ctx.stats.applyChillDuration > 0) {
      enemy.chillTimer = Math.max(enemy.chillTimer, ctx.stats.applyChillDuration);
    }

    // Blood bleed
    if (ctx.stats.bleedApply > 0) {
      enemy.bleedStacks += ctx.stats.bleedApply;
      enemy.bleedTimer = 4.5;
      if (enemy.bleedStacks >= 5 && enemy.alive) {
        enemy.bleedStacks = 0;
        const burst = ctx.stats.bleedBurstDamage * ctx.stats.allDamageMult;
        applyDamageToEnemy(ctx, enemy, burst, {
          angle,
          element: 'blood',
          isCrit: true,
          canTriggerOnHit: false,
          isBleedOrDot: true,
        });
        pushDecal(ctx, 'blood_mark', enemy.x, enemy.y, 26, angle, 0.7);
        if (ctx.stats.boilingBloodDamage > 0 && enemy.burnStacks > 0) {
          triggerExplosion(ctx, enemy.x, enemy.y, 112, ctx.stats.boilingBloodDamage * ctx.stats.elementalDamageMult, PALETTE.crimsonBright, undefined, true);
        }
        if (ctx.stats.critCrimsonLightning > 0) {
          strikeLightningOnEnemy(ctx, enemy, ctx.stats.critCrimsonLightning);
        }
      }
    }

    // Volt chain lightning
    if (ctx.stats.chainLightningBounces > 0 && ctx.stats.chainLightningDamage > 0) {
      triggerChainLightning(ctx, enemy);
    }

    // Duo Crimson Thunder on crit
    if (options.isCrit && ctx.stats.critCrimsonLightning > 0 && enemy.alive) {
      strikeLightningOnEnemy(ctx, enemy, ctx.stats.critCrimsonLightning);
    }

    // Frost Shatter on crit against chilled/frozen enemy
    if (
      options.isCrit &&
      ctx.stats.frostShatter &&
      (enemy.chillTimer > 0 || enemy.frozenTimer > 0)
    ) {
      triggerFrostShatter(ctx, enemy.x, enemy.y, enemy.uid);
    }

    // Daggers Phantom Flurry dash cooldown refund on hit
    if (ctx.stats.hitDashRefund > 0 && ctx.player.dashCharges < ctx.player.maxDashCharges) {
      ctx.player.dashCooldown = Math.max(0, ctx.player.dashCooldown - ctx.stats.hitDashRefund);
    }
  }

  // Check death
  if (enemy.hp <= 0 && enemy.alive) {
    handleEnemyDeath(ctx, enemy, { element: options.element, angle, cut: Boolean(options.canTriggerOnHit) });
  }

  return finalDamage;
}

function handleEnemyDeath(ctx: CombatContext, enemy: EnemyInstance, blow: { element?: ElementId; angle?: number; cut?: boolean } = {}): void {
  enemy.alive = false;
  ctx.telemetry.kills += 1;
  const styleMult = 1 + STYLE_RANK_INDEX[ctx.style.rank] * 0.15;
  ctx.telemetry.score += Math.round((enemy.isBoss ? 1200 : enemy.elite ? 260 : 120) * styleMult);

  addStylePoints(ctx.style, ctx.telemetry, enemy.isBoss ? 100 : enemy.elite ? 34 : 20, true);
  addUltCharge(ctx, enemy.isBoss ? 40 : enemy.elite ? 12 : 7);

  pushDecal(ctx, 'blood_mark', enemy.x, enemy.y, enemy.radius * 1.15, Math.random() * Math.PI * 2, 0.55);

  ctx.events.push({
    type: 'enemy_die',
    x: enemy.x,
    y: enemy.y,
    defId: enemy.defId,
    isBoss: enemy.isBoss,
    color: enemy.accent,
    uid: enemy.uid,
    vx: enemy.hitKnockback.x,
    vy: enemy.hitKnockback.y,
    elite: enemy.elite,
    // Ice always shatters, whatever broke it
    style: enemy.frozenTimer > 0 ? 'frost' : blow.element ?? 'steel',
    angle: blow.angle ?? 0,
    cut: blow.cut && enemy.frozenTimer <= 0,
  });
  if (enemy.elite || enemy.isBoss) triggerHitstop(ctx, enemy.isBoss ? 0.12 : 0.075);

  // Bat Swarm: hunting bats burst out of every kill
  if (ctx.stats.killBats > 0) {
    const flying = ctx.projectiles.filter((pr) => pr.leech).length;
    for (let i = 0; i < Math.min(ctx.stats.killBats, 12 - flying); i++) {
      const a = Math.random() * Math.PI * 2;
      ctx.projectiles.push({
        id: ctx.nextEntityId++,
        owner: 'player',
        x: enemy.x,
        y: enemy.y,
        vx: Math.cos(a) * 330,
        vy: Math.sin(a) * 330,
        radius: 7,
        damage: Math.round(ctx.stats.batDamage * ctx.stats.elementalDamageMult),
        color: PALETTE.crimsonBright,
        parried: false,
        homing: true,
        piercing: false,
        bouncesLeft: 3,
        age: 0,
        maxAge: 2.6,
        element: 'blood',
        leech: 1,
      });
    }
  }

  // Blood Siphon kill heal
  if (ctx.stats.killHeal > 0) {
    const mult = enemy.isBoss || enemy.elite ? 2 : 1;
    healPlayer(ctx.player, ctx.stats.killHeal * mult);
  }

  // Glass Berserker dash refund on kill
  if (ctx.stats.killDashRefund > 0 && ctx.player.dashCharges < ctx.player.maxDashCharges) {
    ctx.player.dashCooldown = Math.max(0, ctx.player.dashCooldown - ctx.stats.killDashRefund);
  }

  // Ember Pyroclasm burn death explosion
  if (ctx.stats.burnDeathExplode && enemy.burnStacks > 0) {
    triggerExplosion(
      ctx,
      enemy.x,
      enemy.y,
      ctx.stats.burnExplodeRadius,
      ctx.stats.burnExplodeDamage * ctx.stats.elementalDamageMult,
      PALETTE.ember,
      enemy.uid,
      true,
    );
  }

  // Frost Shatter on chilled enemy death
  if (ctx.stats.frostShatter && (enemy.chillTimer > 0 || enemy.frozenTimer > 0)) {
    triggerFrostShatter(ctx, enemy.x, enemy.y, enemy.uid);
  }

  if (ctx.stats.bloodCrystals > 0 && (enemy.chillTimer > 0 || enemy.frozenTimer > 0)) {
    for (let i = 0; i < ctx.stats.bloodCrystals; i++) {
      const a = (Math.PI * 2 * i) / ctx.stats.bloodCrystals + 0.4;
      ctx.projectiles.push({
        id: ctx.nextEntityId++, owner: 'player', x: enemy.x, y: enemy.y, vx: Math.cos(a) * 360, vy: Math.sin(a) * 360, radius: 7,
        damage: Math.round(ctx.stats.bloodCrystalDamage * ctx.stats.elementalDamageMult), color: PALETTE.frostBright,
        parried: false, homing: true, piercing: false, bouncesLeft: 1, age: 0, maxAge: 1.8, element: 'frost', leech: 1,
      });
    }
  }

  // Chaos Colossal Chain death explosion
  if (ctx.stats.enemyDeathExplode > 0) {
    triggerExplosion(
      ctx,
      enemy.x,
      enemy.y,
      ctx.stats.enemyDeathExplodeRadius,
      ctx.stats.enemyDeathExplode * ctx.stats.allDamageMult,
      PALETTE.gold,
      enemy.uid,
      false,
    );
  }

  // Spawn gold / heal / ult pickups
  const baseGold = enemy.isBoss ? 55 : enemy.elite ? 18 : 9;
  const totalGold = Math.max(3, Math.round(baseGold * ctx.stats.goldGainMult));
  const coinCount = enemy.isBoss ? 6 : enemy.elite ? 3 : 2;
  const perCoin = Math.max(1, Math.round(totalGold / coinCount));
  for (let i = 0; i < coinCount; i++) {
    const a = (Math.PI * 2 * i) / coinCount + Math.random() * 0.5;
    const sp = 75 + Math.random() * 65;
    ctx.pickups.push({
      id: ctx.nextEntityId++,
      kind: 'gold',
      x: enemy.x,
      y: enemy.y,
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp,
      value: perCoin,
      age: 0,
    });
  }

  // Generous heal orb drops when player is hurt or on boss/elite kill
  const hpRatio = ctx.player.hp / ctx.player.maxHp;
  const healChance = enemy.isBoss ? 1.0 : enemy.elite ? 0.55 : hpRatio < 0.6 ? 0.24 : 0.1;
  if (Math.random() < healChance) {
    ctx.pickups.push({
      id: ctx.nextEntityId++,
      kind: 'heal',
      x: enemy.x,
      y: enemy.y,
      vx: (Math.random() - 0.5) * 90,
      vy: (Math.random() - 0.5) * 90,
      value: enemy.isBoss ? 24 : 10,
      age: 0,
    });
  }

  if (ctx.onEnemyDied) {
    ctx.onEnemyDied(enemy);
  }
}

export function triggerExplosion(
  ctx: CombatContext,
  x: number,
  y: number,
  radius: number,
  damage: number,
  color: string,
  excludeUid?: number,
  spreadBurn = false,
): void {
  ctx.events.push({ type: 'explosion', x, y, radius, damage: Math.round(damage), color });
  pushDecal(ctx, 'scorch', x, y, radius * 0.55, 0, 0.55);

  const targets = ctx.enemies.slice();
  for (const e of targets) {
    if (!e.alive || e.uid === excludeUid) continue;
    const d2 = distSq(x, y, e.x, e.y);
    const hitR = radius + e.radius;
    if (d2 <= hitR * hitR) {
      if (spreadBurn) {
        e.burnStacks = Math.min(8, e.burnStacks + 2);
        e.burnTimer = 3.5;
      }
      applyDamageToEnemy(ctx, e, damage, {
        angle: Math.atan2(e.y - y, e.x - x),
        knockback: 180,
        element: 'ember',
        canTriggerOnHit: false,
      });
    }
  }
}

export function triggerFrostShatter(
  ctx: CombatContext,
  x: number,
  y: number,
  excludeUid?: number,
): void {
  const radius = ctx.stats.frostShatterRadius;
  const damage = ctx.stats.frostShatterDamage * ctx.stats.elementalDamageMult;
  ctx.events.push({
    type: 'frost_shatter',
    x,
    y,
    radius,
    damage: Math.round(damage),
  });

  const targets = ctx.enemies.slice();
  for (const e of targets) {
    if (!e.alive || e.uid === excludeUid) continue;
    const d2 = distSq(x, y, e.x, e.y);
    const hitR = radius + e.radius;
    if (d2 <= hitR * hitR) {
      if (!e.isBoss) {
        e.frozenTimer = Math.max(e.frozenTimer, 0.9);
      } else {
        e.chillTimer = Math.max(e.chillTimer, 2.2);
      }
      applyDamageToEnemy(ctx, e, damage, {
        angle: Math.atan2(e.y - y, e.x - x),
        knockback: 130,
        element: 'frost',
        canTriggerOnHit: false,
      });
    }
  }
}

function triggerChainLightning(ctx: CombatContext, origin: EnemyInstance): void {
  const visited = new Set<number>([origin.uid]);
  let currentX = origin.x;
  let currentY = origin.y;
  const bounces = ctx.stats.chainLightningBounces;
  const damage = ctx.stats.chainLightningDamage * ctx.stats.elementalDamageMult;

  for (let i = 0; i < bounces; i++) {
    const next = findNearestEnemy(ctx.enemies, currentX, currentY, 240, visited);
    if (!next) break;
    visited.add(next.uid);

    ctx.events.push({
      type: 'lightning_arc',
      fromX: currentX,
      fromY: currentY,
      toX: next.x,
      toY: next.y,
      damage: Math.round(damage),
    });

    applyDamageToEnemy(ctx, next, damage, {
      angle: Math.atan2(next.y - currentY, next.x - currentX),
      element: 'volt',
      canTriggerOnHit: false,
    });

    superconduct(ctx, next);

    // Duo Plasma Cataclysm: chain lightning hitting burning enemy triggers plasma shockwave!
    if (ctx.stats.plasmaDetonate && next.burnStacks > 0) {
      triggerExplosion(
        ctx,
        next.x,
        next.y,
        118,
        ctx.stats.plasmaDamage * ctx.stats.elementalDamageMult,
        PALETTE.volt,
        undefined,
        false,
      );
    }

    currentX = next.x;
    currentY = next.y;
  }
}

/** Duo Superconductor: lightning into a chilled body lets the cold out. */
function superconduct(ctx: CombatContext, enemy: EnemyInstance): void {
  if (ctx.stats.superconductDamage <= 0 || (enemy.chillTimer <= 0 && enemy.frozenTimer <= 0)) return;
  const key = `superconduct_${enemy.uid}`;
  if (ctx.hazardTickCooldowns.has(key)) return;
  ctx.hazardTickCooldowns.set(key, 1.4);
  const damage = ctx.stats.superconductDamage * ctx.stats.elementalDamageMult;
  ctx.events.push({ type: 'frost_shatter', x: enemy.x, y: enemy.y, radius: 105, damage: Math.round(damage) });
  for (const e of ctx.enemies.slice()) {
    if (!e.alive || distSq(enemy.x, enemy.y, e.x, e.y) > (105 + e.radius) ** 2) continue;
    if (!e.isBoss) e.frozenTimer = Math.max(e.frozenTimer, 0.7);
    else e.chillTimer = Math.max(e.chillTimer, 2);
    applyDamageToEnemy(ctx, e, damage, { angle: Math.atan2(e.y - enemy.y, e.x - enemy.x), element: 'frost', canTriggerOnHit: false });
  }
}

function strikeLightningOnEnemy(ctx: CombatContext, enemy: EnemyInstance, rawDmg: number): void {
  if (!enemy.alive) return;
  const dmg = rawDmg * ctx.stats.elementalDamageMult;
  ctx.events.push({
    type: 'lightning_arc',
    fromX: enemy.x,
    fromY: Math.max(20, enemy.y - 160),
    toX: enemy.x,
    toY: enemy.y,
    damage: Math.round(dmg),
  });
  applyDamageToEnemy(ctx, enemy, dmg, {
    element: 'volt',
    canTriggerOnHit: false,
  });
  superconduct(ctx, enemy);
}

function strikeLightningAtNearest(
  ctx: CombatContext,
  x: number,
  y: number,
  rawDmg: number,
  maxDist: number,
): void {
  const target = findNearestEnemy(ctx.enemies, x, y, maxDist);
  if (target) {
    strikeLightningOnEnemy(ctx, target, rawDmg);
  }
}

function startDash(ctx: CombatContext, input: InputState): void {
  const p = ctx.player;
  const stats = ctx.stats;

  // Dash immediately cancels attack & burrow recovery cleanly
  p.attackState = 'idle';
  p.attackTimer = 0;
  p.attackBuffer = 0;
  ctx.currentSwingLungeTimer = 0;
  ctx.dashStrikeQueued = false;
  ctx.dashStrikeWindow = 0;
  p.burrowState = 'none';

  let dx = input.moveX;
  let dy = input.moveY;
  const mag = Math.hypot(dx, dy);
  if (mag > 0.1) {
    dx /= mag;
    dy /= mag;
  } else {
    dx = Math.cos(p.aimAngle);
    dy = Math.sin(p.aimAngle);
  }

  p.dashCharges = Math.max(0, p.dashCharges - 1);
  if (p.dashCooldown <= 0) {
    p.dashCooldown = stats.dashCooldown;
  }
  p.dashCooldownMax = stats.dashCooldown;
  p.dashTimer = stats.dashDuration;
  p.dashDirX = dx;
  p.dashDirY = dy;
  if (stats.dashPhantomDamage > 0) {
    ctx.phantom = { x: p.x, y: p.y, angle: p.aimAngle, timeLeft: 3, duration: 3, swing: 0 };
  }
  p.iframeTimer = Math.max(p.iframeTimer, 0.22); // Crisp 220ms I-frames
  ctx.dodgeWindowTimer = 0.22;
  ctx.dashTrailTimer = 0;

  if (stats.postDashDamageBonus > 0 || stats.postDashCritBonus > 0) {
    ctx.postDashBuffTimer = 1.6;
  }

  const dashAngle = Math.atan2(dy, dx);
  const weapon = getWeaponDef(p.weaponId);
  const dashColor = stats.primaryElement ? ELEMENT_META[stats.primaryElement].color : weapon.color;

  ctx.events.push({
    type: 'dash',
    x: p.x,
    y: p.y,
    angle: dashAngle,
    color: dashColor,
  });

  // Static Step: lightning strike at dash start
  if (stats.dashLightningDamage > 0) {
    strikeLightningAtNearest(ctx, p.x, p.y, stats.dashLightningDamage, 210);
  }

  // Rime Step: frost ring at dash start
  if (stats.dashFrostRing) {
    ctx.hazards.push({
      id: ctx.nextEntityId++,
      kind: 'frost_ring',
      x: p.x,
      y: p.y,
      radius: 95,
      angle: 0,
      length: 0,
      telegraphDuration: 0.02,
      activeDuration: 0.26,
      age: 0,
      damage: 18 * stats.elementalDamageMult,
      owner: 'player',
      triggered: false,
      color: PALETTE.frost,
    });
  }

  // Chaos Dash Bomber: drop volatile bomb at dash origin
  if (stats.dashBombDamage > 0) {
    ctx.hazards.push({
      id: ctx.nextEntityId++,
      kind: 'circle',
      x: p.x,
      y: p.y,
      radius: stats.dashBombRadius,
      angle: 0,
      length: 0,
      telegraphDuration: 0.48,
      activeDuration: 0.14,
      age: 0,
      damage: stats.dashBombDamage * stats.allDamageMult,
      owner: 'player',
      triggered: false,
      color: PALETTE.ember,
    });
  }
}

function finishDashEffects(ctx: CombatContext): void {
  const p = ctx.player;
  const stats = ctx.stats;

  // Static Step: lightning strike at dash end
  if (stats.dashLightningDamage > 0) {
    strikeLightningAtNearest(ctx, p.x, p.y, stats.dashLightningDamage, 210);
  }

  // Daggers Forge Mod: Fan of Knives on dash end
  if (stats.dashKnivesCount > 0) {
    const count = stats.dashKnivesCount;
    const spread = 0.22;
    const baseAngle = p.aimAngle;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * spread;
      const a = baseAngle + offset;
      const isCrit = Math.random() < stats.critChance || p.guaranteedCritTimer > 0;
      const dmg = Math.round(
        stats.dashKnivesDamage * stats.allDamageMult * (isCrit ? stats.critMult : 1),
      );
      ctx.projectiles.push({
        id: ctx.nextEntityId++,
        owner: 'player',
        x: p.x + Math.cos(a) * 18,
        y: p.y + Math.sin(a) * 18,
        vx: Math.cos(a) * 620,
        vy: Math.sin(a) * 620,
        radius: 6,
        damage: dmg,
        color: PALETTE.volt,
        parried: false,
        homing: false,
        piercing: false,
        bouncesLeft: 0,
        age: 0,
        maxAge: 0.9,
        element: stats.primaryElement,
      });
    }
  }
}

/** The step being swung right now: one of the three combo steps, or the dash strike. */
function swingStep(ctx: CombatContext): ReturnType<typeof getWeaponDef>['combo'][number] {
  const id = ctx.player.weaponId;
  return ctx.currentSwingDash ? getDashStrike(id) : getWeaponDef(id).combo[ctx.currentSwingStep];
}

function startAttackStep(ctx: CombatContext, dashStrike = false): void {
  const p = ctx.player;
  const weapon = getWeaponDef(p.weaponId);
  // A dash strike opens the combo, so the second and third blow follow from it
  if (dashStrike) p.comboIndex = 0;
  ctx.currentSwingDash = dashStrike;
  ctx.dashStrikeQueued = false;
  ctx.dashStrikeWindow = 0;
  const step = dashStrike ? getDashStrike(p.weaponId) : weapon.combo[p.comboIndex];
  const speed = ctx.stats.attackSpeedMult;

  p.attackState = 'windup';
  p.attackTimer = 0;
  p.attackDuration = step.windup / speed;
  p.attackBuffer = 0;
  p.comboResetTimer = 0.85;

  ctx.currentSwingHitUids.clear();
  ctx.currentSwingParriedIds.clear();
  ctx.currentSwingAngle = p.aimAngle;
  ctx.currentSwingStep = p.comboIndex;
  ctx.currentSwingArcSpawned = false;
  ctx.currentSwingLungeTimer = step.lungeDuration / speed;
  ctx.parryGraceTimer = Math.max(ctx.parryGraceTimer, step.active / speed + ctx.stats.parryWindowBonus);
}

const SLAM_SPEED = 170;
const SLAM_DAMAGE = 14;
const ORBIT_RADIUS = 66;

/** Where the orbiting ice blades are right now. */
export function orbitBladePositions(ctx: CombatContext): Array<{ x: number; y: number }> {
  const n = Math.min(6, ctx.stats.orbitBladeCount);
  if (n <= 0 || !ctx.player.alive || ctx.player.burrowState !== 'none') return [];
  return Array.from({ length: n }, (_, i) => {
    const a = ctx.orbitAngle + (i / n) * Math.PI * 2;
    return { x: ctx.player.x + Math.cos(a) * ORBIT_RADIUS, y: ctx.player.y + Math.sin(a) * ORBIT_RADIUS };
  });
}

/** Everything technique boons add to one swing. */
function releaseTechniques(ctx: CombatContext, isFinisher: boolean, stepDamage: number): void {
  const p = ctx.player;
  const s = ctx.stats;
  const angle = ctx.currentSwingAngle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);

  if (s.slashWaveDamage > 0) {
    ctx.projectiles.push({
      id: ctx.nextEntityId++,
      owner: 'player',
      x: p.x + cos * 30,
      y: p.y + sin * 30,
      vx: cos * 600,
      vy: sin * 600,
      radius: 20,
      damage: Math.round(s.slashWaveDamage * s.elementalDamageMult * (isFinisher ? 1.5 : 1)),
      color: PALETTE.emberHot,
      parried: false,
      homing: false,
      piercing: true,
      bouncesLeft: 0,
      age: 0,
      maxAge: 0.55,
      element: 'ember',
      wave: true,
    });
  }

  const ph = ctx.phantom;
  if (ph && s.dashPhantomDamage > 0) {
    const target = findNearestEnemy(ctx.enemies, ph.x, ph.y, 250);
    if (target) ph.angle = Math.atan2(target.y - ph.y, target.x - ph.x);
    ph.swing = 0.24;
    // The echo steps up to its target instead of cutting thin air
    if (target) {
      const gap = Math.max(0, Math.hypot(target.x - ph.x, target.y - ph.y) - 62);
      const to = resolveArenaPosition(ph.x + Math.cos(ph.angle) * gap, ph.y + Math.sin(ph.angle) * gap, p.radius, ctx.arena);
      ph.x = to.x;
      ph.y = to.y;
    }
    ctx.slashArcs.push({
      id: ctx.nextEntityId++, x: ph.x, y: ph.y, angle: ph.angle, arcSpan: 2.2, range: 92,
      color: PALETTE.volt, accent: PALETTE.voltBright, age: 0, duration: 0.2, comboStep: ctx.currentSwingStep,
      isParryFlash: false, isUltimate: false, weaponId: p.weaponId, element: 'volt', fixed: true,
    });
    const dmg = s.dashPhantomDamage * s.elementalDamageMult * Math.min(1.6, 0.7 + stepDamage / 60);
    for (const e of ctx.enemies.slice()) {
      if (!e.alive || distSq(ph.x, ph.y, e.x, e.y) > (92 + e.radius) ** 2) continue;
      const a = Math.atan2(e.y - ph.y, e.x - ph.x);
      if (Math.abs(angleDiff(a, ph.angle)) > 1.2) continue;
      applyDamageToEnemy(ctx, e, dmg, { angle: a, knockback: 90, element: 'volt', canTriggerOnHit: false });
    }
  }

  if (!isFinisher) return;
  const strike = (kind: HazardZone['kind'], dist: number, radius: number, delay: number, damage: number, color: string, extra: Partial<HazardZone> = {}): void => {
    const at = resolveArenaPosition(p.x + cos * dist, p.y + sin * dist, 8, ctx.arena, { ignorePillars: true });
    ctx.hazards.push({
      id: ctx.nextEntityId++, kind, x: at.x, y: at.y, radius, angle, length: 0, telegraphDuration: delay,
      activeDuration: 0.24, age: 0, damage: damage * s.elementalDamageMult, owner: 'player', triggered: false, color, ...extra,
    });
  };
  if (s.finisherMeteorDamage > 0) strike('circle', 118, 92, 0.32, s.finisherMeteorDamage, PALETTE.ember);
  if (s.finisherThunderDamage > 0) {
    for (let i = 0; i < 3; i++) strike('lightning_strike', 80 + i * 78, 46, 0.05 + i * 0.09, s.finisherThunderDamage, PALETTE.volt);
  }
  if (s.finisherIceDamage > 0) {
    for (let i = 0; i < 4; i++) strike('frost_ring', 58 + i * 56, 40 + i * 5, 0.04 + i * 0.07, s.finisherIceDamage, PALETTE.frost, { freeze: 0.8 });
  }
}

/** Orbiting blades and the dash echo live between swings. */
export function updateTechniques(ctx: CombatContext, dt: number): void {
  updateUltimate(ctx, dt);
  const ph = ctx.phantom;
  if (ph) {
    ph.timeLeft -= dt;
    ph.swing = Math.max(0, ph.swing - dt);
    if (ph.timeLeft <= 0) ctx.phantom = null;
  }

  ctx.orbitAngle = (ctx.orbitAngle + dt * 3.6) % (Math.PI * 2);
  const blades = orbitBladePositions(ctx);
  blades.forEach((b, i) => {
    for (const e of ctx.enemies.slice()) {
      if (!e.alive || distSq(b.x, b.y, e.x, e.y) > (15 + e.radius) ** 2) continue;
      const key = `orbit_${e.uid}`;
      if (ctx.hazardTickCooldowns.has(key)) continue;
      ctx.hazardTickCooldowns.set(key, 0.45);
      applyDamageToEnemy(ctx, e, ctx.stats.orbitBladeDamage * ctx.stats.elementalDamageMult, {
        angle: Math.atan2(e.y - ctx.player.y, e.x - ctx.player.x), knockback: 70, element: 'frost', canTriggerOnHit: false,
      });
    }
    const cut = `cut_${i}`;
    if (ctx.hazardTickCooldowns.has(cut)) return;
    const hit = ctx.projectiles.findIndex((pr) => pr.owner === 'enemy' && distSq(b.x, b.y, pr.x, pr.y) < (14 + pr.radius) ** 2);
    if (hit < 0) return;
    const [shot] = ctx.projectiles.splice(hit, 1);
    ctx.hazardTickCooldowns.set(cut, 1.4);
    ctx.events.push({ type: 'bullet_cut', x: shot.x, y: shot.y });
  });
}

function performActiveSlash(ctx: CombatContext, dt: number): void {
  const p = ctx.player;
  const weapon = getWeaponDef(p.weaponId);
  const step = swingStep(ctx);
  const stats = ctx.stats;

  // Apply crisp forward micro-lunge
  if (ctx.currentSwingLungeTimer > 0) {
    const lungeMult = ctx.postDashBuffTimer > 0 ? 1.25 : 1.0;
    const stepMove = step.lungeSpeed * lungeMult * dt;
    const nextPos = resolveArenaPosition(
      p.x + Math.cos(ctx.currentSwingAngle) * stepMove,
      p.y + Math.sin(ctx.currentSwingAngle) * stepMove,
      p.radius,
      ctx.arena,
      { allowDoorRecess: ctx.doorsOpen },
    );
    p.x = nextPos.x;
    p.y = nextPos.y;
    ctx.currentSwingLungeTimer = Math.max(0, ctx.currentSwingLungeTimer - dt);
  }

  const isFinisher = Boolean(step.isFinisher);
  // Red Whirl on a weapon whose finisher already spins: wider, and every enemy is cut twice
  const secondWhirl = isFinisher && stats.finisherWhirl && Boolean(step.is360);
  const effectiveRange =
    step.range * stats.meleeRangeMult * (isFinisher ? stats.finisherRangeMult : 1) * (secondWhirl ? 1.2 : 1);
  const whole = Boolean(step.is360) || (isFinisher && stats.finisherWhirl);
  const tier = comboTier(ctx.style.comboCount);
  const arcColor = stats.primaryElement ? ELEMENT_META[stats.primaryElement].color : weapon.color;
  const arcAccent = stats.primaryElement ? ELEMENT_META[stats.primaryElement].accent : weapon.accent;

  // Spawn visual SlashArc + finisher wave once per swing
  if (!ctx.currentSwingArcSpawned) {
    ctx.currentSwingArcSpawned = true;
    ctx.slashArcs.push({
      id: ctx.nextEntityId++,
      x: p.x,
      y: p.y,
      angle: ctx.currentSwingAngle,
      arcSpan: whole ? Math.PI * 2 : step.arcSpan,
      range: effectiveRange,
      color: arcColor,
      accent: arcAccent,
      age: 0,
      duration: Math.max(0.14, step.active * 1.65),
      comboStep: ctx.currentSwingStep,
      isParryFlash: false,
      isUltimate: false,
      weaponId: p.weaponId,
      element: stats.primaryElement,
      tier,
      dashStrike: ctx.currentSwingDash,
    });

    ctx.events.push({
      type: 'slash',
      x: p.x,
      y: p.y,
      angle: ctx.currentSwingAngle,
      comboStep: ctx.currentSwingStep,
      weaponId: p.weaponId,
      color: arcColor,
      ...(ctx.currentSwingDash ? { dashStrike: true } : {}),
    });
    releaseTechniques(ctx, isFinisher, step.damage);

    pushDecal(
      ctx,
      'slash',
      p.x + Math.cos(ctx.currentSwingAngle) * (effectiveRange * 0.55),
      p.y + Math.sin(ctx.currentSwingAngle) * (effectiveRange * 0.55),
      effectiveRange * 0.45,
      ctx.currentSwingAngle,
      0.34,
    );

    // Katana Forge Mod: Crescent Wave projectile on 3rd hit finisher
    if (isFinisher && stats.finisherWaveDamage > 0) {
      ctx.projectiles.push({
        id: ctx.nextEntityId++,
        owner: 'player',
        x: p.x + Math.cos(ctx.currentSwingAngle) * 26,
        y: p.y + Math.sin(ctx.currentSwingAngle) * 26,
        vx: Math.cos(ctx.currentSwingAngle) * 560,
        vy: Math.sin(ctx.currentSwingAngle) * 560,
        radius: 18,
        damage: Math.round(stats.finisherWaveDamage * stats.allDamageMult),
        color: PALETTE.crimson,
        parried: false,
        homing: false,
        piercing: stats.finisherWavePierce,
        wave: true,
        bouncesLeft: 0,
        age: 0,
        maxAge: 0.78,
        element: stats.primaryElement ?? 'blood',
      });
    }
  }

  // Check enemy projectile deflection (Parry)
  checkProjectileParry(ctx, step, effectiveRange);

  // Check melee enemy hits
  const halfArc = whole ? Math.PI + 0.1 : step.arcSpan * 0.5 + 0.12;
  let consumedPostDash = false;
  let consumedParryBonus = false;
  let consumedGuaranteedCrit = false;

  const targets = ctx.enemies.slice();
  for (const enemy of targets) {
    if (!enemy.alive || ctx.currentSwingHitUids.has(enemy.uid)) continue;

    const dx = enemy.x - p.x;
    const dy = enemy.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > effectiveRange + enemy.radius) continue;

    if (!whole && dist > enemy.radius + p.radius * 0.5) {
      const aToEnemy = Math.atan2(dy, dx);
      if (Math.abs(angleDiff(aToEnemy, ctx.currentSwingAngle)) > halfArc) {
        continue;
      }
    }

    ctx.currentSwingHitUids.add(enemy.uid);

    // Scythe Gravity Harvest pull on finisher
    if (isFinisher && stats.finisherPull && !enemy.isBoss) {
      const pullX = p.x + Math.cos(ctx.currentSwingAngle) * 44;
      const pullY = p.y + Math.sin(ctx.currentSwingAngle) * 44;
      const pulled = resolveArenaPosition(
        enemy.x + (pullX - enemy.x) * 0.45,
        enemy.y + (pullY - enemy.y) * 0.45,
        enemy.radius,
        ctx.arena,
      );
      enemy.x = pulled.x;
      enemy.y = pulled.y;
    }

    let dmg = step.damage * stats.meleeDamageMult * (1 + tier * COMBO_TIER_DAMAGE);
    if (isFinisher) {
      dmg *= stats.finisherDamageMult;
    }

    let critChance = stats.critChance + step.critBonus;
    if (ctx.postDashBuffTimer > 0) {
      dmg *= 1 + stats.postDashDamageBonus;
      critChance += stats.postDashCritBonus;
      consumedPostDash = true;
    }
    if (ctx.parryNextStrikeBuff) {
      dmg *= 1 + stats.parryNextStrikeBonus;
      consumedParryBonus = true;
    }

    let isCrit = false;
    let critMult = stats.critMult;
    if (p.guaranteedCritTimer > 0) {
      isCrit = true;
      critMult = Math.max(2.5, stats.critMult);
      consumedGuaranteedCrit = true;
    } else if (Math.random() < critChance) {
      isCrit = true;
    }

    if (isCrit) {
      dmg *= critMult;
    }

    applyDamageToEnemy(ctx, enemy, dmg, {
      angle: Math.atan2(dy, dx),
      knockback: step.knockback * (isFinisher ? 1.35 : 1) * stats.knockbackMult,
      stagger: isFinisher || ctx.currentSwingDash,
      element: stats.primaryElement,
      isCrit,
      canTriggerOnHit: true,
      hitstop: isCrit ? Math.max(step.hitstop, 0.036) : step.hitstop,
      ultGain: isFinisher ? 8 : 4.5,
    });
    if (secondWhirl) {
      applyDamageToEnemy(ctx, enemy, dmg * 0.45, { angle: Math.atan2(dy, dx), element: 'blood', canTriggerOnHit: false });
    }
    if (isFinisher && stats.finisherWhirl) healPlayer(p, stats.whirlHeal * (secondWhirl ? 2 : 1));
  }

  if (consumedPostDash) ctx.postDashBuffTimer = 0;
  if (consumedParryBonus) ctx.parryNextStrikeBuff = false;
  if (consumedGuaranteedCrit) p.guaranteedCritTimer = 0;
}

function checkProjectileParry(
  ctx: CombatContext,
  step: ReturnType<typeof getWeaponDef>['combo'][number],
  effectiveRange: number,
): void {
  const p = ctx.player;
  const stats = ctx.stats;
  const parryRange = effectiveRange * stats.parryRangeMult + 26;
  const parryHalfArc = step.is360
    ? Math.PI + 0.1
    : Math.min(Math.PI, step.arcSpan * 0.5 + stats.parryArcBonus);

  let parriedCount = 0;
  let lastParryX = p.x;
  let lastParryY = p.y;
  let lastParryAngle = ctx.currentSwingAngle;
  let lastParryDamage = 0;
  const spawnedSplits: Projectile[] = [];

  for (const proj of ctx.projectiles) {
    if (proj.owner !== 'enemy' || proj.parried) continue;
    if (ctx.currentSwingParriedIds.has(proj.id)) continue;

    const dx = proj.x - p.x;
    const dy = proj.y - p.y;
    const dist = Math.hypot(dx, dy);
    if (dist > parryRange + proj.radius) continue;

    if (!step.is360 && dist > p.radius + proj.radius + 10) {
      const aToProj = Math.atan2(dy, dx);
      if (Math.abs(angleDiff(aToProj, ctx.currentSwingAngle)) > parryHalfArc) {
        continue;
      }
    }

    ctx.currentSwingParriedIds.add(proj.id);

    const target = findNearestEnemy(ctx.enemies, proj.x, proj.y, 680);
    const deflectAngle = target
      ? Math.atan2(target.y - proj.y, target.x - proj.x)
      : ctx.currentSwingAngle;

    const origSpeed = Math.max(260, Math.hypot(proj.vx, proj.vy));
    const newSpeed = Math.min(920, origSpeed * 2.2);
    const newDamage = Math.round(Math.max(12, proj.damage) * 3.0 * stats.parryDamageMult);

    proj.owner = 'player';
    proj.parried = true;
    proj.color = PALETTE.gold;
    proj.damage = newDamage;
    proj.vx = Math.cos(deflectAngle) * newSpeed;
    proj.vy = Math.sin(deflectAngle) * newSpeed;
    proj.age = 0;
    proj.maxAge = 2.6;
    proj.homing = true;
    proj.radius = Math.max(proj.radius, 9);

    // Chaos Bullet Ping-Pong: split into 3 homing bolts!
    if (stats.parrySplitCount > 1) {
      const extra = stats.parrySplitCount - 1;
      for (let i = 0; i < extra; i++) {
        const sign = i % 2 === 0 ? 1 : -1;
        const spread = 0.26 * Math.ceil((i + 1) / 2) * sign;
        const a = deflectAngle + spread;
        spawnedSplits.push({
          id: ctx.nextEntityId++,
          owner: 'player',
          x: proj.x,
          y: proj.y,
          vx: Math.cos(a) * newSpeed,
          vy: Math.sin(a) * newSpeed,
          radius: 9,
          damage: newDamage,
          color: PALETTE.emerald,
          parried: true,
          homing: true,
          piercing: false,
          bouncesLeft: 0,
          age: 0,
          maxAge: 2.6,
          element: stats.primaryElement,
        });
      }
    }

    parriedCount += 1;
    lastParryX = proj.x;
    lastParryY = proj.y;
    lastParryAngle = deflectAngle;
    lastParryDamage = newDamage;
  }

  for (const s of spawnedSplits) {
    ctx.projectiles.push(s);
  }

  if (parriedCount > 0) {
    addUltCharge(ctx, (22 + stats.parryUltBonus + stats.critUltBonus) * parriedCount);
    triggerHitstop(ctx, 0.055);
    addStylePoints(ctx.style, ctx.telemetry, (42 + stats.parryStyleBoost) * parriedCount, true);
    ctx.telemetry.parries += parriedCount;
    ctx.telemetry.score += 160 * parriedCount;

    ctx.slashArcs.push({
      id: ctx.nextEntityId++,
      x: p.x,
      y: p.y,
      angle: ctx.currentSwingAngle,
      arcSpan: Math.min(Math.PI * 1.4, step.arcSpan + 0.35),
      range: effectiveRange + 16,
      color: PALETTE.gold,
      accent: PALETTE.ivory,
      age: 0,
      duration: 0.2,
      comboStep: ctx.currentSwingStep,
      isParryFlash: true,
      isUltimate: false,
      weaponId: p.weaponId,
    });

    ctx.events.push({
      type: 'parry',
      x: lastParryX,
      y: lastParryY,
      angle: lastParryAngle,
      count: parriedCount,
      damage: lastParryDamage,
    });

    // Boon/Mod Parry triggers
    if (stats.parryResetDash) {
      p.dashCharges = p.maxDashCharges;
      p.dashCooldown = 0;
    }
    if (stats.parryNextStrikeBonus > 0) {
      ctx.parryNextStrikeBuff = true;
    }
    if (stats.parryHeal > 0) {
      healPlayer(p, stats.parryHeal * parriedCount);
    }
    if (stats.parryExplosion) {
      triggerExplosion(
        ctx,
        p.x,
        p.y,
        120,
        36 * stats.elementalDamageMult,
        PALETTE.gold,
        undefined,
        true,
      );
    }
    if (stats.parryDodgeLightning > 0) {
      strikeLightningAtNearest(ctx, p.x, p.y, stats.parryDodgeLightning, 480);
    }
  }
}

function triggerBurrowEruption(ctx: CombatContext, isAftershock = false, customPos?: { x: number; y: number }): void {
  const p = ctx.player;
  const stats = ctx.stats;
  const x = customPos?.x ?? p.x;
  const y = customPos?.y ?? p.y;
  const radius = isAftershock ? stats.burrowRadius * 1.15 : stats.burrowRadius;
  const damage = isAftershock ? stats.burrowDamage * 0.85 : stats.burrowDamage;
  const color = stats.primaryElement ? ELEMENT_META[stats.primaryElement].color : PALETTE.ember;

  if (!isAftershock) {
    p.burrowState = 'erupting';
    p.burrowTimer = 0;
    p.burrowCooldown = stats.burrowCooldown;
    p.burrowCooldownMax = stats.burrowCooldown;
    p.iframeTimer = Math.max(p.iframeTimer, 0.16);
  }

  // A stored perfect-dodge crit must actually multiply burrow damage, not just show as a crit
  const guaranteedCrit = p.guaranteedCritTimer > 0;
  const eruptDamage = guaranteedCrit ? damage * Math.max(2.5, stats.critMult) : damage;

  let hitCount = 0;
  const targets = ctx.enemies.slice();
  for (const enemy of targets) {
    if (!enemy.alive) continue;
    const dx = enemy.x - x;
    const dy = enemy.y - y;
    const d = Math.hypot(dx, dy);
    if (d > radius + enemy.radius) continue;

    hitCount += 1;
    ctx.telemetry.burrowHits += 1;

    if (stats.burrowFreezeDuration > 0 && !enemy.isBoss) {
      enemy.frozenTimer = Math.max(enemy.frozenTimer, stats.burrowFreezeDuration);
    } else if (!enemy.isBoss) {
      enemy.state = 'stunned';
      enemy.stateTimer = 0;
      enemy.stateDuration = Math.max(enemy.stateDuration, stats.burrowStun);
    } else {
      // Bosses get briefly staggered/chilled without permastun
      enemy.chillTimer = Math.max(enemy.chillTimer, 1.5);
    }

    applyDamageToEnemy(ctx, enemy, eruptDamage, {
      angle: Math.atan2(dy, dx),
      knockback: 310,
      element: stats.primaryElement ?? 'ember',
      isCrit: guaranteedCrit,
      canTriggerOnHit: true,
      hitstop: 0.042,
      ultGain: 9,
    });
  }

  if (hitCount > 0 && p.guaranteedCritTimer > 0) {
    p.guaranteedCritTimer = 0;
  }

  pushDecal(ctx, 'crater', x, y, radius * 0.72, 0, 0.72);
  ctx.events.push({
    type: 'burrow_erupt',
    x,
    y,
    radius,
    hitCount,
    color,
  });

  if (hitCount > 0) {
    addStylePoints(ctx.style, ctx.telemetry, 28 + hitCount * 10, true);
  }

  if (!isAftershock) {
    if (stats.burrowShieldGain > 0) {
      p.shield = Math.min(120, p.shield + stats.burrowShieldGain);
    }
    if (stats.burrowRefundDash) {
      p.dashCharges = Math.min(p.maxDashCharges, p.dashCharges + 1);
    }
    if (stats.burrowLavaPool) {
      ctx.hazards.push({
        id: ctx.nextEntityId++,
        kind: 'lava_pool',
        x,
        y,
        radius: radius * 0.85,
        angle: 0,
        length: 0,
        telegraphDuration: 0,
        activeDuration: 3.6,
        age: 0,
        damage: 20 * stats.elementalDamageMult,
        owner: 'player',
        triggered: true,
        color: PALETTE.ember,
      });
    }
    if (stats.burrowLightningStrikes > 0) {
      const sorted = ctx.enemies
        .filter((e) => e.alive)
        .sort((a, b) => distSq(x, y, a.x, a.y) - distSq(x, y, b.x, b.y));
      for (let i = 0; i < Math.min(stats.burrowLightningStrikes, sorted.length); i++) {
        strikeLightningOnEnemy(ctx, sorted[i], stats.burrowLightningDamage);
      }
    }
    if (stats.burrowShards > 0) {
      for (let i = 0; i < stats.burrowShards; i++) {
        const a = (Math.PI * 2 * i) / stats.burrowShards;
        ctx.projectiles.push({
          id: ctx.nextEntityId++,
          owner: 'player',
          x: x + Math.cos(a) * 16,
          y: y + Math.sin(a) * 16,
          vx: Math.cos(a) * 480,
          vy: Math.sin(a) * 480,
          radius: 8,
          damage: Math.round(28 * stats.allDamageMult),
          color: PALETTE.emerald,
          parried: false,
          homing: false,
          piercing: false,
          bouncesLeft: 1,
          age: 0,
          maxAge: 1.1,
          element: stats.primaryElement,
        });
      }
    }
    if (stats.burrowAftershock) {
      ctx.pendingAftershocks.push({
        x,
        y,
        timer: 0.45,
        radius: stats.burrowRadius * 1.15,
        damage: stats.burrowDamage * 0.85,
        stun: stats.burrowStun,
      });
    }
  }
}

interface UltimateShape {
  duration: number;
  /** Share of the art's damage dealt the moment it starts. */
  opening: number;
  first: number;
  guard: number;
}

const ULTIMATES: Record<WeaponId, UltimateShape> = {
  katana: { duration: 0.95, opening: 0.25, first: 0.16, guard: 1.05 },
  daggers: { duration: 1.9, opening: 0.16, first: 0.13, guard: 0.5 },
  scythe: { duration: 0.75, opening: 0, first: 0.62, guard: 0.9 },
};
const FLASH_CUTS = 6;

/** Turns every enemy shot in reach back on its owners. */
function deflectAround(ctx: CombatContext, radius: number): void {
  const p = ctx.player;
  const stats = ctx.stats;
  let ultParried = 0;
  for (const proj of ctx.projectiles) {
    if (proj.owner !== 'enemy') continue;
    if (distSq(p.x, p.y, proj.x, proj.y) <= (radius + proj.radius) ** 2) {
      const target = findNearestEnemy(ctx.enemies, proj.x, proj.y, 700);
      const a = target ? Math.atan2(target.y - proj.y, target.x - proj.x) : Math.atan2(proj.y - p.y, proj.x - p.x);
      const sp = Math.max(520, Math.hypot(proj.vx, proj.vy) * 2.2);
      proj.owner = 'player';
      proj.parried = true;
      proj.homing = true;
      proj.color = PALETTE.gold;
      proj.damage = Math.round(Math.max(18, proj.damage) * 3.0 * stats.parryDamageMult);
      proj.vx = Math.cos(a) * sp;
      proj.vy = Math.sin(a) * sp;
      proj.age = 0;
      ultParried += 1;
    }
  }
  if (ultParried > 0) {
    ctx.telemetry.parries += ultParried;
    ctx.events.push({
      type: 'parry',
      x: p.x,
      y: p.y,
      angle: p.aimAngle,
      count: ultParried,
      damage: 45,
    });
  }
}

function ultArc(ctx: CombatContext, x: number, y: number, range: number, angle: number, arcSpan: number, duration: number, comboStep = 2): void {
  ctx.slashArcs.push({
    id: ctx.nextEntityId++, x, y, angle, arcSpan, range, color: PALETTE.crimson, accent: PALETTE.gold, age: 0, duration, comboStep,
    isParryFlash: false, isUltimate: true, weaponId: ctx.player.weaponId, element: 'blood', fixed: true,
  });
}

function ultHit(ctx: CombatContext, x: number, y: number, radius: number, share: number, extra: DamageEnemyOptions = {}): void {
  for (const enemy of ctx.enemies.slice()) {
    if (!enemy.alive || distSq(x, y, enemy.x, enemy.y) > (radius + enemy.radius) ** 2) continue;
    applyDamageToEnemy(ctx, enemy, ctx.stats.ultDamage * share, {
      angle: Math.atan2(enemy.y - y, enemy.x - x),
      element: ctx.stats.primaryElement ?? 'blood',
      isCrit: true,
      canTriggerOnHit: true,
      ignoreGuard: true,
      ...extra,
    });
  }
}

/** Carries a Bloodmoon art through to its last blow. */
function updateUltimate(ctx: CombatContext, dt: number): void {
  const u = ctx.ultimate;
  if (!u) return;
  const p = ctx.player;
  const radius = ctx.stats.ultRadius;
  if (!p.alive) {
    ctx.ultimate = null;
    return;
  }
  u.timeLeft -= dt;
  u.next -= dt;
  const strike = (x: number, y: number, angle: number, r: number, final: boolean): void => {
    ctx.events.push({ type: 'ult_strike', x, y, angle, radius: r, weaponId: p.weaponId, final });
  };

  if (p.weaponId === 'scythe') {
    // The whirl drags everything in until the blade falls
    if (u.blows === 0) {
      for (const e of ctx.enemies) {
        const d = Math.hypot(p.x - e.x, p.y - e.y);
        if (!e.alive || e.isBoss || d > radius * 1.5 || d < 58) continue;
        const pull = Math.min(d - 56, 620 * dt);
        const to = resolveArenaPosition(e.x + ((p.x - e.x) / d) * pull, e.y + ((p.y - e.y) / d) * pull, e.radius, ctx.arena);
        e.x = to.x;
        e.y = to.y;
      }
      if (u.next <= 0) {
        u.blows = 1;
        deflectAround(ctx, radius);
        ultArc(ctx, p.x, p.y, radius, p.aimAngle, Math.PI * 2, 0.42);
        strike(p.x, p.y, p.aimAngle, radius, true);
        triggerHitstop(ctx, 0.1);
        for (const e of ctx.enemies) {
          if (!e.alive || e.isBoss || distSq(p.x, p.y, e.x, e.y) > (radius + e.radius) ** 2) continue;
          e.state = 'stunned';
          e.stateTimer = 0;
          e.stateDuration = 0.9;
        }
        ultHit(ctx, p.x, p.y, radius, 1.25, { knockback: 420 });
        pushDecal(ctx, 'crater', p.x, p.y, radius * 0.5, p.aimAngle, 0.8);
      }
    }
  } else if (u.next <= 0 && p.weaponId === 'daggers') {
    u.next += 0.15;
    u.blows += 1;
    const r = radius * 0.72;
    deflectAround(ctx, r);
    ctx.slashArcs.push({
      id: ctx.nextEntityId++, x: p.x, y: p.y, angle: u.blows * 2.3, arcSpan: 3.6, range: r, color: PALETTE.volt, accent: PALETTE.voltBright,
      age: 0, duration: 0.2, comboStep: u.blows % 2, isParryFlash: false, isUltimate: true, weaponId: 'daggers', element: 'volt',
    });
    strike(p.x, p.y, u.blows * 2.3, r, false);
    // Only every third cut sets off on-hit boons, or one art would fire them a dozen times a second
    ultHit(ctx, p.x, p.y, r, 0.085, { knockback: 40, canTriggerOnHit: u.blows % 3 === 0 });
    if (u.blows % 3 === 0) strikeLightningAtNearest(ctx, p.x, p.y, 26, radius * 1.4);
  } else if (u.next <= 0 && p.weaponId === 'katana' && u.blows <= FLASH_CUTS) {
    u.blows += 1;
    if (u.blows <= FLASH_CUTS) {
      u.next += 0.1;
      const near = ctx.enemies.filter((e) => e.alive && distSq(p.x, p.y, e.x, e.y) < (radius * 1.25) ** 2);
      const mark = near[u.blows % Math.max(1, near.length)];
      const angle = p.aimAngle + u.blows * 2.1;
      const x = mark?.x ?? p.x + Math.cos(angle) * radius * 0.45;
      const y = mark?.y ?? p.y + Math.sin(angle) * radius * 0.45;
      ultArc(ctx, x - Math.cos(angle) * 40, y - Math.sin(angle) * 40, 120, angle, 1.5, 0.24, u.blows % 2);
      strike(x, y, angle, 92, false);
      ultHit(ctx, x, y, 78, 0.1, { angle, knockback: 30, canTriggerOnHit: u.blows % 2 === 0 });
    } else {
      ultArc(ctx, p.x, p.y, radius, p.aimAngle, Math.PI * 2, 0.4);
      strike(p.x, p.y, p.aimAngle, radius, true);
      triggerHitstop(ctx, 0.07);
      ultHit(ctx, p.x, p.y, radius, 0.4, { knockback: 380 });
    }
  }
  if (u.timeLeft <= 0) ctx.ultimate = null;
}

function triggerBloodmoonUltimate(ctx: CombatContext): void {
  const p = ctx.player;
  const stats = ctx.stats;
  const weapon = getWeaponDef(p.weaponId);

  p.ultCharge = 0;
  p.iframeTimer = Math.max(p.iframeTimer, 0.5);
  if (stats.ultFrenzyDuration > 0) {
    p.ultActiveTimer = stats.ultFrenzyDuration;
  }
  if (stats.ultHeal > 0) {
    healPlayer(p, stats.ultHeal);
  }

  triggerHitstop(ctx, 0.065);
  addStylePoints(ctx.style, ctx.telemetry, 65, true);

  ctx.events.push({
    type: 'ultimate',
    x: p.x,
    y: p.y,
    radius: stats.ultRadius,
    weaponId: p.weaponId,
  });

  deflectAround(ctx, stats.ultRadius);

  // Each weapon performs its own art; the opening cut lands at once
  const shape = ULTIMATES[p.weaponId];
  ctx.ultimate = { timeLeft: shape.duration, next: shape.first, blows: 0 };
  p.iframeTimer = Math.max(p.iframeTimer, shape.guard);
  if (shape.opening > 0) {
    ultArc(ctx, p.x, p.y, stats.ultRadius, p.aimAngle, Math.PI * 2, 0.36);
    ultHit(ctx, p.x, p.y, stats.ultRadius, shape.opening, { knockback: 200 });
  }

  // Ember Inferno Nova: 8 homing fireballs
  if (stats.ultFireballs > 0) {
    for (let i = 0; i < stats.ultFireballs; i++) {
      const a = (Math.PI * 2 * i) / stats.ultFireballs;
      ctx.projectiles.push({
        id: ctx.nextEntityId++,
        owner: 'player',
        x: p.x + Math.cos(a) * 24,
        y: p.y + Math.sin(a) * 24,
        vx: Math.cos(a) * 420,
        vy: Math.sin(a) * 420,
        radius: 10,
        damage: Math.round(34 * stats.elementalDamageMult),
        color: PALETTE.ember,
        parried: false,
        homing: true,
        piercing: false,
        bouncesLeft: 0,
        age: 0,
        maxAge: 2.2,
        element: 'ember',
      });
    }
  }

  // Volt Tempest Call: 6 lightning strikes
  if (stats.ultLightningCount > 0) {
    const alive = ctx.enemies.filter((e) => e.alive);
    for (let i = 0; i < stats.ultLightningCount && alive.length > 0; i++) {
      const target = alive[i % alive.length];
      if (target.alive) {
        strikeLightningOnEnemy(ctx, target, 42);
      }
    }
  }

  // Scythe leaves scorch decal
  pushDecal(ctx, 'scorch', p.x, p.y, weapon.ultRadius * 0.55, 0, 0.55);
}

export function updatePlayerCombat(
  ctx: CombatContext,
  dt: number,
  rawDt: number,
  input: InputState,
): void {
  const p = ctx.player;
  if (!p.alive) return;

  const weapon = getWeaponDef(p.weaponId);
  const stats = ctx.stats;

  // Sync dynamic caps
  p.maxDashCharges = stats.maxDashCharges;
  p.dashCooldownMax = stats.dashCooldown;
  p.burrowCooldownMax = stats.burrowCooldown;
  if (p.dashCharges > p.maxDashCharges) p.dashCharges = p.maxDashCharges;

  // Update aim angle
  if (input.useAimVector) {
    if (Math.hypot(input.aimX, input.aimY) > 0.15) {
      p.aimAngle = Math.atan2(input.aimY, input.aimX);
    } else if (Math.hypot(input.moveX, input.moveY) > 0.15) {
      p.aimAngle = Math.atan2(input.moveY, input.moveX);
    }
  } else {
    const dx = input.aimX - p.x;
    const dy = input.aimY - p.y;
    if (dx * dx + dy * dy > 1) {
      p.aimAngle = Math.atan2(dy, dx);
    }
  }

  // Timers (use rawDt for player responsiveness during bullet time!)
  const pDt = Math.max(dt, rawDt * 0.88);
  if (p.iframeTimer > 0) p.iframeTimer = Math.max(0, p.iframeTimer - pDt);
  if (ctx.dodgeWindowTimer > 0) ctx.dodgeWindowTimer = Math.max(0, ctx.dodgeWindowTimer - pDt);
  if (p.perfectDodgeCooldown > 0) p.perfectDodgeCooldown = Math.max(0, p.perfectDodgeCooldown - rawDt);
  if (p.guaranteedCritTimer > 0) p.guaranteedCritTimer = Math.max(0, p.guaranteedCritTimer - rawDt);
  if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - rawDt);
  if (p.ultActiveTimer > 0) p.ultActiveTimer = Math.max(0, p.ultActiveTimer - rawDt);
  if (ctx.postDashBuffTimer > 0) ctx.postDashBuffTimer = Math.max(0, ctx.postDashBuffTimer - rawDt);
  if (ctx.parryGraceTimer > 0) ctx.parryGraceTimer = Math.max(0, ctx.parryGraceTimer - pDt);

  // Dash charge recharge
  if (p.dashCharges < p.maxDashCharges) {
    p.dashCooldown -= rawDt;
    if (p.dashCooldown <= 0) {
      p.dashCharges += 1;
      p.dashCooldown = p.dashCharges < p.maxDashCharges ? stats.dashCooldown : 0;
    }
  } else {
    p.dashCooldown = 0;
  }

  // Burrow cooldown
  if (p.burrowState === 'none' && p.burrowCooldown > 0) {
    p.burrowCooldown = Math.max(0, p.burrowCooldown - rawDt);
  }

  // Attack buffer (130ms). During a dash the press is latched instead, so it can never run out
  if (input.attackJustPressed) {
    p.attackBuffer = 0.13;
    if (p.dashTimer > 0) ctx.dashStrikeQueued = true;
  } else if (p.attackBuffer > 0) {
    p.attackBuffer = Math.max(0, p.attackBuffer - rawDt);
  }

  if (ctx.dashStrikeWindow > 0) ctx.dashStrikeWindow = Math.max(0, ctx.dashStrikeWindow - pDt);

  // Combo reset timer
  if (p.attackState === 'idle' && p.comboResetTimer > 0) {
    p.comboResetTimer -= rawDt;
    if (p.comboResetTimer <= 0) {
      p.comboIndex = 0;
    }
  }

  // Process pending seismic aftershocks
  for (let i = ctx.pendingAftershocks.length - 1; i >= 0; i--) {
    const shock = ctx.pendingAftershocks[i];
    shock.timer -= dt;
    if (shock.timer <= 0) {
      ctx.pendingAftershocks.splice(i, 1);
      triggerBurrowEruption(ctx, true, { x: shock.x, y: shock.y });
    }
  }

  // 1. Bloodmoon Ultimate (Q)
  if (input.ultJustPressed && p.ultCharge >= p.maxUltCharge && p.burrowState === 'none' && !ctx.ultimate) {
    triggerBloodmoonUltimate(ctx);
  }

  // 2. Burrow Strike (Right Click / K)
  if (input.burrowJustPressed && p.burrowState === 'none' && p.burrowCooldown <= 0) {
    p.attackState = 'idle';
    p.attackTimer = 0;
    p.dashTimer = 0;
    p.burrowState = 'diving';
    p.burrowTimer = 0;
    p.iframeTimer = Math.max(p.iframeTimer, 0.25);
    ctx.events.push({ type: 'burrow_dive', x: p.x, y: p.y });
  }

  if (p.burrowState !== 'none') {
    p.burrowTimer += pDt;
    if (p.burrowState === 'diving') {
      p.vx = 0;
      p.vy = 0;
      if (p.burrowTimer >= 0.15) {
        p.burrowState = 'underground';
        p.burrowTimer = 0;
        ctx.burrowDecalTimer = 0;
      }
      return;
    }

    if (input.dashJustPressed && p.dashCharges > 0) {
      // Dashing out skips the eruption but still costs the burrow
      p.burrowCooldown = stats.burrowCooldown;
      p.burrowCooldownMax = stats.burrowCooldown;
      p.burrowTimer = 0;
      startDash(ctx, input);
      return;
    }

    if (p.burrowState === 'underground') {
      let mx = input.moveX;
      let my = input.moveY;
      const mag = Math.hypot(mx, my);
      if (mag > 0.1) {
        mx /= mag;
        my /= mag;
      } else {
        mx = Math.cos(p.aimAngle);
        my = Math.sin(p.aimAngle);
      }

      p.vx = mx * stats.burrowSpeed;
      p.vy = my * stats.burrowSpeed;
      const pos = resolveArenaPosition(
        p.x + p.vx * pDt,
        p.y + p.vy * pDt,
        p.radius,
        ctx.arena,
        { allowDoorRecess: ctx.doorsOpen },
      );
      p.x = pos.x;
      p.y = pos.y;

      ctx.burrowDecalTimer -= pDt;
      if (ctx.burrowDecalTimer <= 0) {
        ctx.burrowDecalTimer = 0.085;
        pushDecal(ctx, 'crater', p.x, p.y, 16, Math.atan2(my, mx), 0.42);
      }

      const earlyRelease = !input.burrowHeld && p.burrowTimer >= 0.08;
      if (p.burrowTimer >= stats.burrowMaxDuration || earlyRelease || input.attackJustPressed) {
        triggerBurrowEruption(ctx, false);
      }
      return;
    }

    if (p.burrowState === 'erupting') {
      p.vx *= 0.7;
      p.vy *= 0.7;
      if (p.burrowTimer >= (p.attackBuffer > 0 || input.attackHeld ? 0.07 : 0.14)) {
        p.burrowState = 'none';
        p.burrowTimer = 0;
      }
      return;
    }
  }

  // 3. Phantom Dash (Space / Shift) — instant cancel out of attack!
  if (input.dashJustPressed && p.dashCharges > 0 && p.dashTimer <= 0) {
    startDash(ctx, input);
  }

  if (p.dashTimer > 0) {
    p.dashTimer -= pDt;
    p.vx = p.dashDirX * stats.dashSpeed;
    p.vy = p.dashDirY * stats.dashSpeed;
    const pos = resolveArenaPosition(
      p.x + p.vx * pDt,
      p.y + p.vy * pDt,
      p.radius,
      ctx.arena,
      { allowDoorRecess: ctx.doorsOpen },
    );
    p.x = pos.x;
    p.y = pos.y;

    // Blaze Trail fire hazards along dash path
    if (stats.dashFireTrail) {
      ctx.dashTrailTimer -= pDt;
      if (ctx.dashTrailTimer <= 0) {
        ctx.dashTrailTimer = 0.045;
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'fire_trail',
          x: p.x,
          y: p.y,
          radius: 34,
          angle: 0,
          length: 0,
          telegraphDuration: 0,
          activeDuration: 2.2,
          age: 0,
          damage: stats.fireTrailDamage * stats.elementalDamageMult,
          owner: 'player',
          triggered: true,
          color: PALETTE.ember,
        });
      }
    }

    // The strike comes out once the dash has covered a little over half its distance
    const strike = ctx.dashStrikeQueued && p.dashTimer <= stats.dashDuration * 0.45;
    if (p.dashTimer <= 0 || strike) {
      p.dashTimer = 0;
      finishDashEffects(ctx);
      if (strike) startAttackStep(ctx, true);
      else ctx.dashStrikeWindow = 0.11;
    }
    return;
  }

  // 4. Crisp 60Hz Directional Movement
  let moveX = input.moveX;
  let moveY = input.moveY;
  const mag = Math.hypot(moveX, moveY);
  if (mag > 1) {
    moveX /= mag;
    moveY /= mag;
  }

  const moveFactor =
    p.attackState === 'windup' || p.attackState === 'active'
      ? 0.28
      : p.attackState === 'recover'
        ? 0.65
        : 1.0;

  const storm = ctx.ultimate && p.weaponId === 'daggers' ? 1.5 : 1;
  p.vx = moveX * stats.moveSpeed * moveFactor * storm;
  p.vy = moveY * stats.moveSpeed * moveFactor * storm;

  if (Math.abs(p.vx) > 0.01 || Math.abs(p.vy) > 0.01) {
    const pos = resolveArenaPosition(
      p.x + p.vx * pDt,
      p.y + p.vy * pDt,
      p.radius,
      ctx.arena,
      { allowDoorRecess: ctx.doorsOpen },
    );
    p.x = pos.x;
    p.y = pos.y;
  }

  // 5. Input-Buffered 3-Hit Combo State Machine
  const speed = stats.attackSpeedMult;
  if (p.attackState === 'idle') {
    if (p.attackBuffer > 0 || input.attackHeld) {
      startAttackStep(ctx, p.attackBuffer > 0 && ctx.dashStrikeWindow > 0);
    }
  } else {
    p.attackTimer += pDt;
    const step = swingStep(ctx);

    if (p.attackState === 'windup') {
      if (p.attackTimer >= p.attackDuration * 0.35) {
        const effRange =
          step.range * stats.meleeRangeMult * (step.isFinisher ? stats.finisherRangeMult : 1);
        checkProjectileParry(ctx, step, effRange);
      }
      if (p.attackTimer >= p.attackDuration) {
        p.attackState = 'active';
        p.attackTimer = 0;
        p.attackDuration = step.active / speed;
        performActiveSlash(ctx, pDt);
      }
    } else if (p.attackState === 'active') {
      performActiveSlash(ctx, pDt);
      if (p.attackTimer >= p.attackDuration) {
        p.attackState = 'recover';
        p.attackTimer = 0;
        p.attackDuration = step.recovery / speed;
      }
    } else if (p.attackState === 'recover') {
      // Allow crisp Parry forgiveness during early recovery
      if (ctx.parryGraceTimer > 0) {
        const effRange =
          step.range * stats.meleeRangeMult * (step.isFinisher ? stats.finisherRangeMult : 1);
        checkProjectileParry(ctx, step, effRange);
      }

      // Responsive combo chaining: smooth hold-to-combo cadence + crisp tap buffering
      const tapReady = p.attackBuffer > 0 && p.attackTimer >= p.attackDuration * 0.6;
      const holdRatio = step.isFinisher ? 0.74 : 0.58;
      const holdReady = input.attackHeld && p.attackTimer >= p.attackDuration * holdRatio;
      if (tapReady || holdReady) {
        p.comboIndex = ((p.comboIndex + 1) % 3) as 0 | 1 | 2;
        startAttackStep(ctx);
      } else if (p.attackTimer >= p.attackDuration) {
        p.attackState = 'idle';
        p.attackTimer = 0;
        p.comboIndex = ((p.comboIndex + 1) % 3) as 0 | 1 | 2;
        p.comboResetTimer = 0.68;
      }
    }
  }
}

export function updateSlashArcs(ctx: CombatContext, dt: number): void {
  for (let i = ctx.slashArcs.length - 1; i >= 0; i--) {
    const arc = ctx.slashArcs[i];
    arc.age += dt;
    if (arc.age >= arc.duration) {
      ctx.slashArcs.splice(i, 1);
    }
  }
}

export function updateProjectiles(ctx: CombatContext, dt: number): void {
  const p = ctx.player;
  const arena = ctx.arena;

  for (let i = ctx.projectiles.length - 1; i >= 0; i--) {
    const proj = ctx.projectiles[i];
    proj.age += dt;
    if (proj.age >= proj.maxAge) {
      ctx.projectiles.splice(i, 1);
      continue;
    }

    // Mild homing for player parried/homing projectiles
    if (proj.owner === 'player' && proj.homing) {
      const target = findNearestEnemy(ctx.enemies, proj.x, proj.y, 460);
      if (target) {
        const curSpd = Math.hypot(proj.vx, proj.vy);
        const curAng = Math.atan2(proj.vy, proj.vx);
        const desired = Math.atan2(target.y - proj.y, target.x - proj.x);
        const diff = angleDiff(desired, curAng);
        // Bats turn tighter as they age, otherwise they circle a close target forever
        const turnRate = proj.leech ? 7 + proj.age * 14 : proj.parried ? 7.5 : 5.2;
        const nextAng = curAng + Math.max(-turnRate * dt, Math.min(turnRate * dt, diff));
        proj.vx = Math.cos(nextAng) * curSpd;
        proj.vy = Math.sin(nextAng) * curSpd;
      }
    }

    proj.x += proj.vx * dt;
    proj.y += proj.vy * dt;

    // Wall collision / bounce
    let hitBarrier = false;
    if (
      proj.x - proj.radius < arena.wallThickness ||
      proj.x + proj.radius > arena.width - arena.wallThickness
    ) {
      if (proj.bouncesLeft > 0) {
        proj.vx = -proj.vx;
        proj.bouncesLeft -= 1;
      } else {
        hitBarrier = true;
      }
    }
    if (
      proj.y - proj.radius < arena.topWallThickness ||
      proj.y + proj.radius > arena.height - arena.wallThickness
    ) {
      if (proj.bouncesLeft > 0) {
        proj.vy = -proj.vy;
        proj.bouncesLeft -= 1;
      } else {
        hitBarrier = true;
      }
    }

    // Pillar collision
    if (!hitBarrier) {
      for (const pillar of arena.pillars) {
        const hit = resolveCircleRect(proj.x, proj.y, proj.radius, pillar);
        if (hit.hit) {
          if (proj.bouncesLeft > 0) {
            proj.vx = -proj.vx;
            proj.vy = -proj.vy;
            proj.bouncesLeft -= 1;
          } else {
            hitBarrier = true;
          }
          break;
        }
      }
    }

    if (hitBarrier) {
      ctx.projectiles.splice(i, 1);
      continue;
    }

    // Entity collisions
    if (proj.owner === 'enemy') {
      if (!p.alive || p.burrowState !== 'none') continue;
      const d2 = distSq(proj.x, proj.y, p.x, p.y);
      const hitR = p.radius + proj.radius;
      const nearMissR = hitR + 20;

      if (p.iframeTimer > 0) {
        // Only a dash earns bullet time; post-hit and room-entry i-frames just let shots pass
        if (ctx.dodgeWindowTimer > 0 && d2 <= nearMissR * nearMissR) triggerPerfectDodge(ctx);
        continue;
      }

      if (d2 <= hitR * hitR) {
        applyDamageToPlayer(ctx, proj.damage, proj.x, proj.y);
        ctx.projectiles.splice(i, 1);
      }
    } else {
      // Player projectile hits enemies
      let consumed = false;
      const targets = ctx.enemies.slice();
      for (const enemy of targets) {
        if (!enemy.alive || proj.hitUids?.includes(enemy.uid)) continue;
        const d2 = distSq(proj.x, proj.y, enemy.x, enemy.y);
        const hitR = enemy.radius + proj.radius;
        if (d2 <= hitR * hitR) {
          if (proj.piercing) (proj.hitUids ??= []).push(enemy.uid);
          applyDamageToEnemy(ctx, enemy, proj.damage, {
            angle: Math.atan2(proj.vy, proj.vx),
            knockback: proj.parried ? 260 : 120,
            element: proj.element,
            isCrit: proj.parried,
            canTriggerOnHit: !proj.piercing,
            stagger: proj.parried,
            hitstop: proj.parried ? 0.032 : 0.014,
            ultGain: proj.parried ? 5 : 2,
          });
          if (proj.leech) healPlayer(p, proj.leech);
          if (proj.wave && proj.element === 'ember' && enemy.alive) {
            enemy.burnStacks = Math.min(8, enemy.burnStacks + 1);
            enemy.burnTimer = 3.5;
          }
          if (proj.parried && ctx.stats.parryExplosion) {
            triggerExplosion(
              ctx,
              enemy.x,
              enemy.y,
              92,
              28 * ctx.stats.elementalDamageMult,
              PALETTE.ember,
              enemy.uid,
              true,
            );
          }
          if (!proj.piercing) {
            consumed = true;
            break;
          }
        }
      }
      if (consumed) {
        ctx.projectiles.splice(i, 1);
      }
    }
  }
}

export function pointHitsHazard(hz: HazardZone, px: number, py: number, targetRadius: number): boolean {
  if (hz.kind === 'line') {
    const dx = px - hz.x;
    const dy = py - hz.y;
    const cos = Math.cos(hz.angle);
    const sin = Math.sin(hz.angle);
    const along = dx * cos + dy * sin;
    const perp = Math.abs(-dx * sin + dy * cos);
    const halfWidth = (hz.width ?? hz.radius * 2) * 0.5 + targetRadius;
    return along >= -targetRadius && along <= hz.length + targetRadius && perp <= halfWidth;
  }

  const d = Math.hypot(px - hz.x, py - hz.y);
  if (hz.kind === 'ring') {
    const inner = Math.max(0, (hz.innerRadius ?? hz.radius * 0.55) - targetRadius);
    const outer = hz.radius + targetRadius;
    return d >= inner && d <= outer;
  }
  return d <= hz.radius + targetRadius;
}

export function updateHazards(ctx: CombatContext, dt: number): void {
  const p = ctx.player;

  // Decay periodic tick cooldowns
  for (const [key, cd] of ctx.hazardTickCooldowns.entries()) {
    const next = cd - dt;
    if (next <= 0) ctx.hazardTickCooldowns.delete(key);
    else ctx.hazardTickCooldowns.set(key, next);
  }

  for (let i = ctx.hazards.length - 1; i >= 0; i--) {
    const hz = ctx.hazards[i];
    hz.age += dt;
    const totalLife = hz.telegraphDuration + hz.activeDuration;
    if (hz.age >= totalLife) {
      ctx.hazards.splice(i, 1);
      continue;
    }

    if (hz.age < hz.telegraphDuration) {
      continue;
    }

    const isContinuous = hz.kind === 'fire_trail' || hz.kind === 'lava_pool';

    if (!hz.triggered) {
      hz.triggered = true;
      if (hz.kind === 'circle' && hz.owner === 'player') {
        // Player dash bomb burst
        triggerExplosion(ctx, hz.x, hz.y, hz.radius, hz.damage, hz.color ?? PALETTE.ember);
        continue;
      }
      if (hz.kind === 'frost_ring' && hz.owner === 'player') {
        const targets = ctx.enemies.slice();
        for (const enemy of targets) {
          if (!enemy.alive) continue;
          if (pointHitsHazard(hz, enemy.x, enemy.y, enemy.radius)) {
            if (!enemy.isBoss) {
              enemy.frozenTimer = Math.max(enemy.frozenTimer, hz.freeze ?? 1.35);
            } else {
              enemy.chillTimer = Math.max(enemy.chillTimer, 2.5);
            }
            applyDamageToEnemy(ctx, enemy, hz.damage, {
              element: 'frost',
              canTriggerOnHit: false,
            });
          }
        }
        continue;
      }
      if (hz.kind === 'lightning_strike') {
        ctx.events.push({
          type: 'lightning_arc',
          fromX: hz.x,
          fromY: Math.max(20, hz.y - 180),
          toX: hz.x,
          toY: hz.y,
          damage: hz.owner === 'player' ? 0 : Math.round(hz.damage),
        });
        if (hz.owner === 'player') {
          for (const enemy of ctx.enemies.slice()) {
            if (!enemy.alive || !pointHitsHazard(hz, enemy.x, enemy.y, enemy.radius)) continue;
            applyDamageToEnemy(ctx, enemy, hz.damage, { element: 'volt', canTriggerOnHit: false, knockback: 60 });
          }
          continue;
        }
      }
    }

    if (hz.owner === 'enemy') {
      if (!p.alive || p.burrowState !== 'none') continue;
      if (pointHitsHazard(hz, p.x, p.y, p.radius)) {
        const hitKey = `p_${hz.id}`;
        if (!ctx.hazardTickCooldowns.has(hitKey)) {
          ctx.hazardTickCooldowns.set(hitKey, isContinuous ? 0.55 : 99);
          applyDamageToPlayer(ctx, hz.damage, hz.x, hz.y);
        }
      }
    } else if (isContinuous) {
      // Player fire_trail / lava_pool periodic burn damage
      const targets = ctx.enemies.slice();
      for (const enemy of targets) {
        if (!enemy.alive) continue;
        if (pointHitsHazard(hz, enemy.x, enemy.y, enemy.radius)) {
          const hitKey = `e_${hz.id}_${enemy.uid}`;
          if (!ctx.hazardTickCooldowns.has(hitKey)) {
            ctx.hazardTickCooldowns.set(hitKey, 0.42);
            enemy.burnStacks = Math.min(8, enemy.burnStacks + 1);
            enemy.burnTimer = 3.0;
            applyDamageToEnemy(ctx, enemy, hz.damage, {
              element: 'ember',
              canTriggerOnHit: false,
              isBleedOrDot: true,
            });
          }
        }
      }
    }
  }
}

export function updateStatusEffects(ctx: CombatContext, dt: number): void {
  const targets = ctx.enemies.slice();
  for (const enemy of targets) {
    if (!enemy.alive) continue;

    if (enemy.hitFlash > 0) enemy.hitFlash = Math.max(0, enemy.hitFlash - dt);
    if (enemy.chillTimer > 0) enemy.chillTimer = Math.max(0, enemy.chillTimer - dt);
    if (enemy.frozenTimer > 0) enemy.frozenTimer = Math.max(0, enemy.frozenTimer - dt);

    // Decay knockback smoothly
    if (enemy.poiseCooldown) enemy.poiseCooldown = Math.max(0, enemy.poiseCooldown - dt);
    if (enemy.exposedTimer) enemy.exposedTimer = Math.max(0, enemy.exposedTimer - dt);
    if (enemy.slamCooldown) enemy.slamCooldown = Math.max(0, enemy.slamCooldown - dt);
    if (Math.abs(enemy.hitKnockback.x) > 1 || Math.abs(enemy.hitKnockback.y) > 1) {
      const next = resolveArenaPosition(
        enemy.x + enemy.hitKnockback.x * dt,
        enemy.y + enemy.hitKnockback.y * dt,
        enemy.radius,
        ctx.arena,
      );
      enemy.x = next.x;
      enemy.y = next.y;
      const speed = Math.hypot(enemy.hitKnockback.x, enemy.hitKnockback.y);
      if ((next.hitWall || next.hitPillar) && speed > SLAM_SPEED && !enemy.isBoss && !enemy.slamCooldown) {
        const angle = Math.atan2(enemy.hitKnockback.y, enemy.hitKnockback.x);
        enemy.hitKnockback.x *= -0.25;
        enemy.hitKnockback.y *= -0.25;
        enemy.slamCooldown = 0.9;
        enemy.state = 'stunned';
        enemy.stateTimer = 0;
        enemy.stateDuration = 0.55;
        const damage = Math.round(SLAM_DAMAGE * ctx.stats.allDamageMult);
        ctx.events.push({ type: 'wall_slam', x: enemy.x, y: enemy.y, damage, angle });
        applyDamageToEnemy(ctx, enemy, damage, { angle: angle + Math.PI, canTriggerOnHit: false, ignoreGuard: true, hitstop: 0.03 });
        if (!enemy.alive) continue;
      }
      const damp = Math.pow(0.04, dt);
      enemy.hitKnockback.x *= damp;
      enemy.hitKnockback.y *= damp;
    } else {
      enemy.hitKnockback.x = 0;
      enemy.hitKnockback.y = 0;
    }

    // Burn DoT
    if (enemy.burnStacks > 0) {
      enemy.burnTimer -= dt;
      const tickDmg = ctx.stats.burnDps * (1 + (enemy.burnStacks - 1) * 0.3) * ctx.stats.elementalDamageMult * dt;
      drainEnemy(ctx, enemy, tickDmg);
      ctx.telemetry.damageDealt += tickDmg;
      if (enemy.hp <= 0 && enemy.alive) {
        handleEnemyDeath(ctx, enemy, { element: 'ember' });
        continue;
      }
      if (enemy.burnTimer <= 0) {
        enemy.burnStacks = 0;
      }
    }

    // Bleed decay
    if (enemy.bleedStacks > 0) {
      enemy.bleedTimer -= dt;
      if (enemy.bleedTimer <= 0) {
        enemy.bleedStacks = 0;
      }
    }

    // Duo Thermal Shock periodic pulse (every 1.2s when both burning & chilled)
    if (
      ctx.stats.thermalPulseDamage > 0 &&
      enemy.burnStacks > 0 &&
      (enemy.chillTimer > 0 || enemy.frozenTimer > 0)
    ) {
      const prev = ctx.thermalPulseTimers.get(enemy.uid) ?? 1.2;
      const next = prev - dt;
      if (next <= 0) {
        ctx.thermalPulseTimers.set(enemy.uid, 1.2);
        applyDamageToEnemy(ctx, enemy, ctx.stats.thermalPulseDamage * ctx.stats.elementalDamageMult, {
          element: 'frost',
          canTriggerOnHit: false,
          isBleedOrDot: true,
        });
      } else {
        ctx.thermalPulseTimers.set(enemy.uid, next);
      }
    }
  }
}

export function updatePickups(ctx: CombatContext, dt: number, forceMagnet = false): void {
  const p = ctx.player;
  const magnetRadius = forceMagnet ? 1200 : 155;

  for (let i = ctx.pickups.length - 1; i >= 0; i--) {
    const pk = ctx.pickups[i];
    pk.age += dt;

    const dx = p.x - pk.x;
    const dy = p.y - pk.y;
    const d = Math.hypot(dx, dy);

    if (d < magnetRadius && d > 1) {
      const pullSpeed = forceMagnet ? 620 : 390;
      pk.vx = (dx / d) * pullSpeed;
      pk.vy = (dy / d) * pullSpeed;
    } else {
      const drag = Math.pow(0.08, dt);
      pk.vx *= drag;
      pk.vy *= drag;
    }

    const pos = resolveArenaPosition(pk.x + pk.vx * dt, pk.y + pk.vy * dt, 8, ctx.arena, {
      ignorePillars: forceMagnet,
    });
    pk.x = pos.x;
    pk.y = pos.y;

    if (d <= p.radius + 16) {
      if (pk.kind === 'gold') {
        p.gold += pk.value;
        ctx.telemetry.goldEarned += pk.value;
      } else if (pk.kind === 'heal') {
        healPlayer(p, pk.value);
      } else if (pk.kind === 'ult_orb') {
        addUltCharge(ctx, pk.value);
      }
      ctx.events.push({
        type: 'pickup',
        x: pk.x,
        y: pk.y,
        kind: pk.kind,
        value: pk.value,
      });
      ctx.pickups.splice(i, 1);
    }
  }
}
