import { getBossDef, getEnemyDef, EndlessScaleFactors } from '../data/enemies';
import {
  BossId,
  EnemyArchetypeId,
  EnemyInstance,
  PALETTE,
  Vec2,
} from '../types';
import {
  angleDiff,
  applyDamageToPlayer,
  CombatContext,
  distSq,
  pushDecal,
  resolveArenaPosition,
} from './combat';

export function createEnemyInstance(
  uid: number,
  defId: EnemyArchetypeId,
  x: number,
  y: number,
  scaling: EndlessScaleFactors,
  chaosHpMult: number,
  chaosScaleMult: number,
  elite = false,
  scaleOverride?: number,
): EnemyInstance {
  const def = getEnemyDef(defId);
  const isMini = scaleOverride !== undefined && scaleOverride < 0.8;
  // Split children (minis) must not inherit chaosScaleMult so Colossal Chain never pushes
  // their scale above the split threshold (0.78) or twin-nucleus render cutoff (0.85).
  const scale = isMini
    ? Math.min(0.72, scaleOverride)
    : (scaleOverride ?? 1.0) * (elite ? 1.15 : 1.0) * chaosScaleMult;
  const hpMult = scaling.hpMult * chaosHpMult * (elite ? 1.45 : 1.0) * (isMini ? 0.45 : 1.0);
  const maxHp = Math.max(18, Math.round(def.hp * hpMult));

  return {
    uid,
    defId,
    name: elite ? `精英·${def.name}` : isMini ? `幼体·${def.name}` : def.name,
    isBoss: false,
    bossPhase: 1,
    x,
    y,
    vx: 0,
    vy: 0,
    radius: Math.round(def.radius * scale),
    facing: Math.PI * 0.5,
    hp: maxHp,
    maxHp,
    shield: elite ? Math.round(maxHp * 0.25) : 0,
    state: 'chase',
    stateTimer: 0,
    stateDuration: 0.35 + Math.random() * 0.35,
    attackPattern: 'default',
    patternIndex: 0,
    targetX: x,
    targetY: y,
    burnStacks: 0,
    burnTimer: 0,
    chillTimer: 0,
    frozenTimer: 0,
    bleedStacks: 0,
    bleedTimer: 0,
    hitFlash: 0,
    hitKnockback: { x: 0, y: 0 },
    alive: true,
    elite,
    scale,
    color: def.color,
    accent: elite ? PALETTE.gold : def.accent,
  };
}

export function createBossInstances(
  getNextUid: () => number,
  bossId: BossId,
  spawn: Vec2,
  scaling: EndlessScaleFactors,
  chaosHpMult: number,
): EnemyInstance[] {
  const def = getBossDef(bossId);
  const maxHp = Math.max(250, Math.round(def.hp * scaling.hpMult * chaosHpMult));

  if (def.isTwinBoss) {
    const twinA: EnemyInstance = {
      uid: getNextUid(),
      defId: bossId,
      name: '苍雷傀 · 霆',
      isBoss: true,
      bossId,
      bossTwinIndex: 0,
      bossPhase: 1,
      x: spawn.x - 125,
      y: spawn.y,
      vx: 0,
      vy: 0,
      radius: def.radius,
      facing: Math.PI * 0.5,
      hp: maxHp,
      maxHp,
      shield: 0,
      state: 'chase',
      stateTimer: 0,
      stateDuration: 0.65,
      attackPattern: def.phases[0].patterns[0],
      patternIndex: 0,
      targetX: spawn.x,
      targetY: spawn.y + 120,
      burnStacks: 0,
      burnTimer: 0,
      chillTimer: 0,
      frozenTimer: 0,
      bleedStacks: 0,
      bleedTimer: 0,
      hitFlash: 0,
      hitKnockback: { x: 0, y: 0 },
      alive: true,
      elite: false,
      scale: 1,
      color: PALETTE.volt,
      accent: PALETTE.voltBright,
    };

    const twinB: EnemyInstance = {
      ...twinA,
      uid: getNextUid(),
      name: '凛霜傀 · 霜',
      bossTwinIndex: 1,
      x: spawn.x + 125,
      stateDuration: 1.05,
      patternIndex: 1,
      attackPattern: def.phases[0].patterns[1 % def.phases[0].patterns.length],
      hitKnockback: { x: 0, y: 0 },
      color: PALETTE.frost,
      accent: PALETTE.frostDeep,
    };
    return [twinA, twinB];
  }

  return [
    {
      uid: getNextUid(),
      defId: bossId,
      name: def.name,
      isBoss: true,
      bossId,
      bossPhase: 1,
      x: spawn.x,
      y: spawn.y,
      vx: 0,
      vy: 0,
      radius: def.radius,
      facing: Math.PI * 0.5,
      hp: maxHp,
      maxHp,
      shield: 0,
      state: 'chase',
      stateTimer: 0,
      stateDuration: 0.7,
      attackPattern: def.phases[0].patterns[0],
      patternIndex: 0,
      targetX: spawn.x,
      targetY: spawn.y + 120,
      burnStacks: 0,
      burnTimer: 0,
      chillTimer: 0,
      frozenTimer: 0,
      bleedStacks: 0,
      bleedTimer: 0,
      hitFlash: 0,
      hitKnockback: { x: 0, y: 0 },
      alive: true,
      elite: false,
      scale: 1,
      color: def.color,
      accent: def.accent,
    },
  ];
}

export function spawnEnemyProjectile(
  ctx: CombatContext,
  x: number,
  y: number,
  angle: number,
  speed: number,
  damage: number,
  color: string,
  radius = 8,
  maxAge = 3.2,
): void {
  const finalSpeed = speed * ctx.stats.enemyProjSpeedMult;
  ctx.projectiles.push({
    id: ctx.nextEntityId++,
    owner: 'enemy',
    x,
    y,
    vx: Math.cos(angle) * finalSpeed,
    vy: Math.sin(angle) * finalSpeed,
    radius,
    damage: Math.max(6, Math.round(damage)),
    color,
    parried: false,
    homing: false,
    piercing: false,
    bouncesLeft: 0,
    age: 0,
    maxAge,
  });
}

function steerAroundObstacles(
  ctx: CombatContext,
  enemy: EnemyInstance,
  desiredVx: number,
  desiredVy: number,
): Vec2 {
  let vx = desiredVx;
  let vy = desiredVy;

  // Soft separation from neighboring enemies so packs stay readable
  for (const other of ctx.enemies) {
    if (!other.alive || other.uid === enemy.uid) continue;
    const dx = enemy.x - other.x;
    const dy = enemy.y - other.y;
    const minSep = enemy.radius + other.radius + 8;
    const d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < minSep * minSep) {
      const d = Math.sqrt(d2);
      const push = ((minSep - d) / minSep) * 140;
      vx += (dx / d) * push;
      vy += (dy / d) * push;
    }
  }

  // Gentle steering around arena pillars
  for (const pillar of ctx.arena.pillars) {
    const cx = pillar.x + pillar.width * 0.5;
    const cy = pillar.y + pillar.height * 0.5;
    const avoidR = Math.max(pillar.width, pillar.height) * 0.5 + enemy.radius + 18;
    const dx = enemy.x - cx;
    const dy = enemy.y - cy;
    const d2 = dx * dx + dy * dy;
    if (d2 > 0.01 && d2 < avoidR * avoidR) {
      const d = Math.sqrt(d2);
      const push = ((avoidR - d) / avoidR) * 180;
      vx += (dx / d) * push;
      vy += (dy / d) * push;
    }
  }

  return { x: vx, y: vy };
}

function moveEnemy(
  ctx: CombatContext,
  enemy: EnemyInstance,
  vx: number,
  vy: number,
  dt: number,
): { hitWall: boolean; hitPillar: boolean } {
  enemy.vx = vx;
  enemy.vy = vy;
  const res = resolveArenaPosition(
    enemy.x + vx * dt,
    enemy.y + vy * dt,
    enemy.radius,
    ctx.arena,
  );
  enemy.x = res.x;
  enemy.y = res.y;
  return { hitWall: res.hitWall, hitPillar: res.hitPillar };
}

function checkBossPhaseTransitions(ctx: CombatContext): void {
  const bosses = ctx.enemies.filter((e) => e.isBoss && e.alive);
  if (bosses.length === 0) return;

  const first = bosses[0];
  if (!first.bossId) return;
  const bossDef = getBossDef(first.bossId);

  if (bossDef.isTwinBoss) {
    const oneDown = bosses.length === 1;
    const totalHp = bosses.reduce((acc, b) => acc + Math.max(0, b.hp), 0);
    const totalMax = bosses.reduce((acc, b) => acc + b.maxHp, 0);
    const ratio = totalMax > 0 ? totalHp / totalMax : 0;

    const targetPhase = oneDown || ratio <= bossDef.phases[1].hpThreshold ? 2 : 1;
    for (const b of bosses) {
      if (targetPhase > b.bossPhase) {
        b.bossPhase = targetPhase;
        const pDef = bossDef.phases[targetPhase - 1];
        b.state = 'recover';
        b.stateTimer = 0;
        b.stateDuration = 0.45;
        b.patternIndex = 0;
        ctx.events.push({
          type: 'boss_phase',
          bossId: first.bossId,
          phase: targetPhase,
          title: pDef.title,
          x: b.x,
          y: b.y,
        });
      }
    }
    return;
  }

  const ratio = first.hp / first.maxHp;
  let desiredPhase = first.bossPhase;
  for (const p of bossDef.phases) {
    if (ratio <= p.hpThreshold && p.phase > desiredPhase) {
      desiredPhase = p.phase;
    }
  }

  if (desiredPhase > first.bossPhase) {
    first.bossPhase = desiredPhase;
    const pDef = bossDef.phases[desiredPhase - 1];
    first.state = 'recover';
    first.stateTimer = 0;
    first.stateDuration = 0.55;
    first.patternIndex = 0;

    // Dramatic phase transition shockwave ring (telegraphed)
    ctx.hazards.push({
      id: ctx.nextEntityId++,
      kind: 'ring',
      x: first.x,
      y: first.y,
      radius: 175,
      innerRadius: 70,
      angle: 0,
      length: 0,
      telegraphDuration: 0.55,
      activeDuration: 0.16,
      age: 0,
      damage: bossDef.damage,
      owner: 'enemy',
      triggered: false,
      color: bossDef.accent,
      sourceUid: first.uid,
    });

    ctx.events.push({
      type: 'boss_phase',
      bossId: first.bossId,
      phase: desiredPhase,
      title: pDef.title,
      x: first.x,
      y: first.y,
    });
  }
}

function updateStandardEnemy(
  ctx: CombatContext,
  enemy: EnemyInstance,
  dt: number,
  damageMult: number,
  speedMult: number,
): void {
  const def = getEnemyDef(enemy.defId as EnemyArchetypeId);
  const p = ctx.player;
  const dx = p.x - enemy.x;
  const dy = p.y - enemy.y;
  const dist = Math.hypot(dx, dy);
  const angleToPlayer = Math.atan2(dy, dx);
  const dmg = def.damage * damageMult * (enemy.elite ? 1.2 : 1.0);
  const spd = def.speed * speedMult * (enemy.elite ? 1.12 : 1.0);

  if (enemy.state === 'chase' || enemy.state === 'idle') {
    if (enemy.defId === 'warden') {
      // Turns slowly so a quick player can slip behind the shield
      const turn = 1.9 * dt;
      const diff = angleDiff(angleToPlayer, enemy.facing);
      enemy.facing += Math.max(-turn, Math.min(turn, diff));
    } else {
      enemy.facing = angleToPlayer;
    }
    enemy.stateTimer += dt;

    let moveDirX = 0;
    let moveDirY = 0;

    if (enemy.defId === 'acolyte' || enemy.defId === 'bomber' || enemy.defId === 'wraith') {
      if (dist > def.preferredRange + 28) {
        moveDirX = Math.cos(angleToPlayer);
        moveDirY = Math.sin(angleToPlayer);
      } else if (dist < def.preferredRange - 65) {
        moveDirX = -Math.cos(angleToPlayer);
        moveDirY = -Math.sin(angleToPlayer);
      } else {
        // Gentle strafe
        const strafe = angleToPlayer + Math.PI * 0.5 * (enemy.uid % 2 === 0 ? 1 : -1);
        moveDirX = Math.cos(strafe) * 0.5;
        moveDirY = Math.sin(strafe) * 0.5;
      }
    } else if (enemy.defId === 'obelisk') {
      const orbit = angleToPlayer + Math.PI * 0.5;
      moveDirX = Math.cos(orbit) * 0.6;
      moveDirY = Math.sin(orbit) * 0.6;
    } else {
      if (dist > def.preferredRange * 0.8) {
        moveDirX = Math.cos(angleToPlayer);
        moveDirY = Math.sin(angleToPlayer);
      }
    }

    const steered = steerAroundObstacles(ctx, enemy, moveDirX * spd, moveDirY * spd);
    moveEnemy(ctx, enemy, steered.x, steered.y, dt);

    const facingPlayer =
      enemy.defId !== 'warden' || Math.abs(angleDiff(angleToPlayer, enemy.facing)) < 0.45;
    const readyToAttack =
      facingPlayer && dist <= def.attackRange && enemy.stateTimer >= enemy.stateDuration;
    if (readyToAttack) {
      enemy.state = 'windup';
      enemy.stateTimer = 0;
      enemy.stateDuration = def.windup / Math.max(0.75, speedMult);
      if (enemy.defId !== 'warden') enemy.facing = angleToPlayer;
      enemy.targetX = p.x;
      enemy.targetY = p.y;

      // Spawn clear visual telegraph hazard!
      if (enemy.defId === 'thrall') {
        const hitX = enemy.x + Math.cos(angleToPlayer) * 44;
        const hitY = enemy.y + Math.sin(angleToPlayer) * 44;
        enemy.targetX = hitX;
        enemy.targetY = hitY;
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'circle',
          x: hitX,
          y: hitY,
          radius: 40,
          angle: angleToPlayer,
          length: 0,
          telegraphDuration: enemy.stateDuration,
          activeDuration: 0.12,
          age: 0,
          damage: dmg,
          owner: 'enemy',
          triggered: false,
          color: PALETTE.crimson,
          sourceUid: enemy.uid,
        });
      } else if (enemy.defId === 'charger') {
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'line',
          x: enemy.x,
          y: enemy.y,
          radius: enemy.radius,
          width: enemy.radius * 2.1,
          angle: angleToPlayer,
          length: 300,
          telegraphDuration: enemy.stateDuration,
          activeDuration: 0.08,
          age: 0,
          damage: 0, // Actual hit is contact collision during charge!
          owner: 'enemy',
          triggered: true, // Prevent duplicate damage; purely readable telegraph
          color: PALETTE.gold,
          sourceUid: enemy.uid,
        });
      } else if (enemy.defId === 'crusher') {
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'circle',
          x: enemy.x,
          y: enemy.y,
          radius: 108,
          angle: 0,
          length: 0,
          telegraphDuration: enemy.stateDuration,
          activeDuration: 0.15,
          age: 0,
          damage: dmg,
          owner: 'enemy',
          triggered: false,
          color: PALETTE.ember,
          sourceUid: enemy.uid,
        });
      } else if (enemy.defId === 'splitter') {
        const leapDist = Math.min(160, dist);
        enemy.targetX = enemy.x + Math.cos(angleToPlayer) * leapDist;
        enemy.targetY = enemy.y + Math.sin(angleToPlayer) * leapDist;
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'circle',
          x: enemy.targetX,
          y: enemy.targetY,
          radius: 56 * enemy.scale,
          angle: 0,
          length: 0,
          telegraphDuration: enemy.stateDuration + def.attackDuration * 0.8,
          activeDuration: 0.12,
          age: 0,
          damage: dmg,
          owner: 'enemy',
          triggered: false,
          color: PALETTE.ember,
          sourceUid: enemy.uid,
        });
      } else if (enemy.defId === 'bomber') {
        // Lead the player's movement, then bracket both sides
        const lead = 0.55;
        const moving = Math.hypot(p.vx, p.vy) > 40;
        const heading = moving ? Math.atan2(p.vy, p.vx) : angleToPlayer;
        const cx = p.x + (moving ? p.vx * lead : 0);
        const cy = p.y + (moving ? p.vy * lead : 0);
        for (let i = -1; i <= 1; i++) {
          const spot = resolveArenaPosition(
            cx + Math.cos(heading + Math.PI * 0.5) * i * 92,
            cy + Math.sin(heading + Math.PI * 0.5) * i * 92,
            20,
            ctx.arena,
          );
          ctx.hazards.push({
            id: ctx.nextEntityId++,
            kind: 'circle',
            x: spot.x,
            y: spot.y,
            radius: enemy.elite ? 54 : 46,
            angle: 0,
            length: 0,
            telegraphDuration: enemy.stateDuration + 0.35 + Math.abs(i) * 0.16,
            activeDuration: 0.14,
            age: 0,
            damage: dmg,
            owner: 'enemy',
            triggered: false,
            color: PALETTE.ember,
            sourceUid: enemy.uid,
          });
        }
      } else if (enemy.defId === 'warden') {
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'line',
          x: enemy.x,
          y: enemy.y,
          radius: enemy.radius,
          width: enemy.radius * 2.2,
          angle: enemy.facing,
          length: 150,
          telegraphDuration: enemy.stateDuration,
          activeDuration: 0.08,
          age: 0,
          damage: 0, // Contact during the shield bash deals the damage
          owner: 'enemy',
          triggered: true,
          color: PALETTE.volt,
          sourceUid: enemy.uid,
        });
      } else if (enemy.defId === 'wraith') {
        const behind = p.aimAngle + Math.PI;
        const dest = resolveArenaPosition(
          p.x + Math.cos(behind) * 74,
          p.y + Math.sin(behind) * 74,
          enemy.radius,
          ctx.arena,
        );
        enemy.targetX = dest.x;
        enemy.targetY = dest.y;
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'circle',
          x: dest.x,
          y: dest.y,
          radius: 82,
          angle: 0,
          length: 0,
          telegraphDuration: enemy.stateDuration + 0.1,
          activeDuration: 0.12,
          age: 0,
          damage: dmg,
          owner: 'enemy',
          triggered: false,
          color: PALETTE.crimson,
          sourceUid: enemy.uid,
        });
      } else if (enemy.defId === 'obelisk') {
        enemy.patternIndex = (enemy.patternIndex + 1) % 2;
        if (enemy.patternIndex === 1) {
          ctx.hazards.push({
            id: ctx.nextEntityId++,
            kind: 'lightning_strike',
            x: p.x,
            y: p.y,
            radius: 54,
            angle: 0,
            length: 0,
            telegraphDuration: enemy.stateDuration + 0.15,
            activeDuration: 0.14,
            age: 0,
            damage: dmg,
            owner: 'enemy',
            triggered: false,
            color: PALETTE.volt,
            sourceUid: enemy.uid,
          });
        }
      }
    }
    return;
  }

  if (enemy.state === 'windup') {
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.stateTimer += dt;
    // Acolyte tracks aim smoothly during early windup
    if (enemy.defId === 'acolyte' && enemy.stateTimer < enemy.stateDuration * 0.65) {
      enemy.facing = angleToPlayer;
    }

    if (enemy.stateTimer >= enemy.stateDuration) {
      enemy.state = 'attack';
      enemy.stateTimer = 0;
      enemy.stateDuration = def.attackDuration;

      if (enemy.defId === 'acolyte') {
        const projSpd = def.projectileSpeed ?? 295;
        if (enemy.elite) {
          for (const offset of [-0.24, 0, 0.24]) {
            spawnEnemyProjectile(
              ctx,
              enemy.x + Math.cos(enemy.facing + offset) * (enemy.radius + 6),
              enemy.y + Math.sin(enemy.facing + offset) * (enemy.radius + 6),
              enemy.facing + offset,
              projSpd,
              dmg,
              PALETTE.crimson,
              8,
            );
          }
        } else {
          spawnEnemyProjectile(
            ctx,
            enemy.x + Math.cos(enemy.facing) * (enemy.radius + 6),
            enemy.y + Math.sin(enemy.facing) * (enemy.radius + 6),
            enemy.facing,
            projSpd,
            dmg,
            PALETTE.crimson,
            8,
          );
        }
      } else if (enemy.defId === 'obelisk') {
        const projSpd = def.projectileSpeed ?? 255;
        const count = enemy.elite ? 6 : 4;
        const base = enemy.facing + (enemy.patternIndex === 0 ? 0 : Math.PI / count);
        for (let i = 0; i < count; i++) {
          const a = base + (Math.PI * 2 * i) / count;
          spawnEnemyProjectile(
            ctx,
            enemy.x + Math.cos(a) * (enemy.radius + 4),
            enemy.y + Math.sin(a) * (enemy.radius + 4),
            a,
            projSpd,
            dmg,
            PALETTE.volt,
            8,
          );
        }
      } else if (enemy.defId === 'wraith') {
        ctx.events.push({
          type: 'blink',
          x: enemy.x,
          y: enemy.y,
          toX: enemy.targetX,
          toY: enemy.targetY,
        });
        enemy.x = enemy.targetX;
        enemy.y = enemy.targetY;
        enemy.facing = Math.atan2(p.y - enemy.y, p.x - enemy.x);
        const offsets = enemy.elite ? [-0.4, 0, 0.4] : [-0.3, 0.3];
        for (const offset of offsets) {
          spawnEnemyProjectile(
            ctx,
            enemy.x,
            enemy.y,
            enemy.facing + Math.PI + offset,
            def.projectileSpeed ?? 270,
            dmg * 0.7,
            PALETTE.crimson,
            8,
          );
        }
      } else if (enemy.defId === 'crusher') {
        pushDecal(ctx, 'crater', enemy.x, enemy.y, 76, 0, 0.55);
        if (enemy.elite) {
          for (let i = 0; i < 4; i++) {
            const a = enemy.facing + (Math.PI * 0.5 * i);
            spawnEnemyProjectile(ctx, enemy.x, enemy.y, a, 240, dmg * 0.7, PALETTE.emberHot, 9);
          }
        }
      }
    }
    return;
  }

  if (enemy.state === 'attack') {
    enemy.stateTimer += dt;

    if (enemy.defId === 'thrall') {
      // Short forward lunge
      moveEnemy(ctx, enemy, Math.cos(enemy.facing) * 240, Math.sin(enemy.facing) * 240, dt);
    } else if (enemy.defId === 'charger') {
      const chargeSpeed = 540 * speedMult;
      const hit = moveEnemy(
        ctx,
        enemy,
        Math.cos(enemy.facing) * chargeSpeed,
        Math.sin(enemy.facing) * chargeSpeed,
        dt,
      );

      // Contact hit on player
      const hitR = enemy.radius + p.radius + 4;
      if (distSq(enemy.x, enemy.y, p.x, p.y) <= hitR * hitR) {
        applyDamageToPlayer(ctx, dmg, enemy.x, enemy.y);
      }

      // WALL / PILLAR STUN MECHANIC!
      if (hit.hitWall || hit.hitPillar) {
        enemy.state = 'stunned';
        enemy.stateTimer = 0;
        enemy.stateDuration = 1.8;
        enemy.vx = 0;
        enemy.vy = 0;
        pushDecal(ctx, 'crater', enemy.x, enemy.y, 44, enemy.facing, 0.7);
        ctx.events.push({
          type: 'explosion',
          x: enemy.x,
          y: enemy.y,
          radius: 48,
          damage: 0,
          color: PALETTE.gold,
        });
        return;
      }
    } else if (enemy.defId === 'warden') {
      moveEnemy(ctx, enemy, Math.cos(enemy.facing) * 420, Math.sin(enemy.facing) * 420, dt);
      const hitR = enemy.radius + p.radius + 4;
      if (distSq(enemy.x, enemy.y, p.x, p.y) <= hitR * hitR) {
        applyDamageToPlayer(ctx, dmg, enemy.x, enemy.y);
      }
    } else if (enemy.defId === 'splitter') {
      // Leap smoothly toward targetX/Y
      const lx = (enemy.targetX - enemy.x) * 6.2;
      const ly = (enemy.targetY - enemy.y) * 6.2;
      moveEnemy(ctx, enemy, lx, ly, dt);
    }

    if (enemy.stateTimer >= enemy.stateDuration) {
      enemy.state = 'recover';
      enemy.stateTimer = 0;
      enemy.stateDuration = def.recover / Math.max(0.8, speedMult);
    }
    return;
  }

  if (enemy.state === 'recover') {
    enemy.vx = 0;
    enemy.vy = 0;
    enemy.stateTimer += dt;
    if (enemy.stateTimer >= enemy.stateDuration) {
      enemy.state = 'chase';
      enemy.stateTimer = 0;
      enemy.stateDuration = 0.25;
    }
  }
}

function updateBossEnemy(
  ctx: CombatContext,
  boss: EnemyInstance,
  dt: number,
  damageMult: number,
  chaosSpeedMult: number,
): void {
  if (!boss.bossId) return;
  const def = getBossDef(boss.bossId);
  const phaseDef = def.phases[Math.min(boss.bossPhase - 1, def.phases.length - 1)];
  const p = ctx.player;
  const dx = p.x - boss.x;
  const dy = p.y - boss.y;
  const dist = Math.hypot(dx, dy);
  const angleToPlayer = Math.atan2(dy, dx);
  const speed = def.speed * phaseDef.speedMult * chaosSpeedMult;
  const dmg = def.damage * damageMult;

  if (boss.state === 'chase' || boss.state === 'idle') {
    boss.facing = angleToPlayer;
    boss.stateTimer += dt;

    const preferred = boss.bossId === 'iron_reaper' ? 120 : 210;
    let vx = 0;
    let vy = 0;
    if (dist > preferred) {
      vx = Math.cos(angleToPlayer) * speed;
      vy = Math.sin(angleToPlayer) * speed;
    } else {
      const strafe = angleToPlayer + Math.PI * 0.5 * (boss.bossTwinIndex === 1 ? -1 : 1);
      vx = Math.cos(strafe) * speed * 0.55;
      vy = Math.sin(strafe) * speed * 0.55;
    }
    const steered = steerAroundObstacles(ctx, boss, vx, vy);
    moveEnemy(ctx, boss, steered.x, steered.y, dt);

    if (boss.stateTimer >= boss.stateDuration) {
      const patterns = phaseDef.patterns;
      const pattern = patterns[boss.patternIndex % patterns.length];
      boss.patternIndex += 1;
      boss.attackPattern = pattern;
      boss.state = 'windup';
      boss.stateTimer = 0;
      boss.facing = angleToPlayer;
      boss.targetX = p.x;
      boss.targetY = p.y;

      setupBossPatternWindup(ctx, boss, pattern, dmg, phaseDef.cooldownMult);
    }
    return;
  }

  if (boss.state === 'windup') {
    boss.vx = 0;
    boss.vy = 0;
    boss.stateTimer += dt;
    if (boss.stateTimer >= boss.stateDuration) {
      boss.state = 'attack';
      boss.stateTimer = 0;
      executeBossPatternAttack(ctx, boss, boss.attackPattern, dmg);
    }
    return;
  }

  if (boss.state === 'attack') {
    boss.stateTimer += dt;
    updateBossPatternActive(ctx, boss, boss.attackPattern, dmg, dt, speed);

    if (boss.stateTimer >= boss.stateDuration) {
      boss.state = 'recover';
      boss.stateTimer = 0;
      boss.stateDuration = Math.max(0.45, 0.78 * phaseDef.cooldownMult);
    }
    return;
  }

  if (boss.state === 'recover') {
    boss.vx = 0;
    boss.vy = 0;
    boss.stateTimer += dt;
    if (boss.stateTimer >= boss.stateDuration) {
      boss.state = 'chase';
      boss.stateTimer = 0;
      boss.stateDuration = Math.max(0.45, 0.75 * phaseDef.cooldownMult);
    }
  }
}

function setupBossPatternWindup(
  ctx: CombatContext,
  boss: EnemyInstance,
  pattern: string,
  dmg: number,
  cdMult: number,
): void {
  const p = ctx.player;
  const windup = (base: number) => Math.max(0.48, base * Math.max(0.8, cdMult));

  switch (pattern) {
    case 'cleave_sweep': {
      boss.stateDuration = windup(0.65);
      const tx = boss.x + Math.cos(boss.facing) * 68;
      const ty = boss.y + Math.sin(boss.facing) * 68;
      ctx.hazards.push({
        id: ctx.nextEntityId++,
        kind: 'circle',
        x: tx,
        y: ty,
        radius: 92,
        angle: boss.facing,
        length: 0,
        telegraphDuration: boss.stateDuration,
        activeDuration: 0.16,
        age: 0,
        damage: dmg * 1.15,
        owner: 'enemy',
        triggered: false,
        color: PALETTE.ember,
        sourceUid: boss.uid,
      });
      break;
    }

    case 'iron_charge':
    case 'twin_dash_cross': {
      boss.stateDuration = windup(0.72);
      ctx.hazards.push({
        id: ctx.nextEntityId++,
        kind: 'line',
        x: boss.x,
        y: boss.y,
        radius: boss.radius,
        width: boss.radius * 2.0,
        angle: boss.facing,
        length: 360,
        telegraphDuration: boss.stateDuration,
        activeDuration: 0.08,
        age: 0,
        damage: 0,
        owner: 'enemy',
        triggered: true,
        color: boss.accent,
        sourceUid: boss.uid,
      });
      break;
    }

    case 'leap_slam': {
      boss.stateDuration = windup(0.75);
      boss.targetX = p.x;
      boss.targetY = p.y;
      ctx.hazards.push({
        id: ctx.nextEntityId++,
        kind: 'circle',
        x: boss.targetX,
        y: boss.targetY,
        radius: 118,
        angle: 0,
        length: 0,
        telegraphDuration: boss.stateDuration + 0.22,
        activeDuration: 0.16,
        age: 0,
        damage: dmg * 1.25,
        owner: 'enemy',
        triggered: false,
        color: PALETTE.ember,
        sourceUid: boss.uid,
      });
      break;
    }

    case 'whirl_cleave': {
      boss.stateDuration = windup(0.68);
      ctx.hazards.push({
        id: ctx.nextEntityId++,
        kind: 'ring',
        x: boss.x,
        y: boss.y,
        radius: 148,
        innerRadius: 36,
        angle: 0,
        length: 0,
        telegraphDuration: boss.stateDuration,
        activeDuration: 0.24,
        age: 0,
        damage: dmg,
        owner: 'enemy',
        triggered: false,
        color: PALETTE.gold,
        sourceUid: boss.uid,
      });
      break;
    }

    case 'lightning_grid': {
      boss.stateDuration = windup(0.62);
      const strikes = boss.bossPhase >= 2 ? 4 : 3;
      for (let i = 0; i < strikes; i++) {
        const ox = i === 0 ? 0 : (Math.random() - 0.5) * 260;
        const oy = i === 0 ? 0 : (Math.random() - 0.5) * 200;
        const sx = Math.max(90, Math.min(ctx.arena.width - 90, p.x + ox));
        const sy = Math.max(110, Math.min(ctx.arena.height - 90, p.y + oy));
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'lightning_strike',
          x: sx,
          y: sy,
          radius: 58,
          angle: 0,
          length: 0,
          telegraphDuration: boss.stateDuration + 0.18,
          activeDuration: 0.16,
          age: 0,
          damage: dmg,
          owner: 'enemy',
          triggered: false,
          color: boss.color,
          sourceUid: boss.uid,
        });
      }
      break;
    }

    case 'blink_ambush': {
      boss.stateDuration = windup(0.66);
      const behindAngle = p.aimAngle + Math.PI;
      const dest = resolveArenaPosition(
        p.x + Math.cos(behindAngle) * 110,
        p.y + Math.sin(behindAngle) * 110,
        boss.radius,
        ctx.arena,
      );
      boss.targetX = dest.x;
      boss.targetY = dest.y;
      ctx.hazards.push({
        id: ctx.nextEntityId++,
        kind: 'circle',
        x: dest.x,
        y: dest.y,
        radius: 96,
        angle: 0,
        length: 0,
        telegraphDuration: boss.stateDuration + 0.12,
        activeDuration: 0.16,
        age: 0,
        damage: dmg * 1.1,
        owner: 'enemy',
        triggered: false,
        color: PALETTE.crimson,
        sourceUid: boss.uid,
      });
      break;
    }

    case 'meteor_cross': {
      boss.stateDuration = windup(0.74);
      for (let i = 0; i < 4; i++) {
        const a = (Math.PI * 0.5) * i + (boss.bossPhase >= 3 ? Math.PI * 0.25 : 0);
        ctx.hazards.push({
          id: ctx.nextEntityId++,
          kind: 'line',
          x: p.x - Math.cos(a) * 260,
          y: p.y - Math.sin(a) * 260,
          radius: 26,
          width: 46,
          angle: a,
          length: 520,
          telegraphDuration: boss.stateDuration + 0.14,
          activeDuration: 0.16,
          age: 0,
          damage: dmg,
          owner: 'enemy',
          triggered: false,
          color: PALETTE.crimson,
          sourceUid: boss.uid,
        });
      }
      break;
    }

    default: {
      // Projectile patterns: cinder_fan, twin_orb_burst, twin_spiral, crimson_slash_wave, blood_ring_barrage, eclipse_nova
      boss.stateDuration = windup(0.62);
      break;
    }
  }
}

function executeBossPatternAttack(
  ctx: CombatContext,
  boss: EnemyInstance,
  pattern: string,
  dmg: number,
): void {
  const p = ctx.player;
  const aim = Math.atan2(p.y - boss.y, p.x - boss.x);

  switch (pattern) {
    case 'cinder_fan': {
      boss.stateDuration = 0.22;
      const count = boss.bossPhase >= 2 ? 7 : 5;
      const spread = 0.2;
      for (let i = 0; i < count; i++) {
        const a = aim + (i - (count - 1) / 2) * spread;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 285, dmg * 0.85, PALETTE.ember, 9);
      }
      break;
    }

    case 'iron_charge':
    case 'twin_dash_cross': {
      boss.stateDuration = 0.48;
      break;
    }

    case 'leap_slam': {
      boss.stateDuration = 0.28;
      break;
    }

    case 'whirl_cleave': {
      boss.stateDuration = 0.3;
      const count = 8;
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 250, dmg * 0.8, PALETTE.gold, 8);
      }
      break;
    }

    case 'twin_orb_burst': {
      boss.stateDuration = 0.25;
      const count = boss.bossPhase >= 2 ? 6 : 4;
      for (let i = 0; i < count; i++) {
        const a = aim + (i - (count - 1) / 2) * 0.26;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 275, dmg * 0.85, boss.color, 9);
      }
      break;
    }

    case 'twin_spiral': {
      boss.stateDuration = 0.72;
      boss.targetX = 0; // Reuse as fire accumulator
      break;
    }

    case 'crimson_slash_wave': {
      boss.stateDuration = 0.28;
      const count = boss.bossPhase >= 2 ? 5 : 3;
      for (let i = 0; i < count; i++) {
        const a = aim + (i - (count - 1) / 2) * 0.18;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 325, dmg * 0.9, PALETTE.crimson, 10);
      }
      break;
    }

    case 'blood_ring_barrage': {
      boss.stateDuration = 0.32;
      const count = boss.bossPhase >= 3 ? 12 : 8;
      const offset = Math.random() * 0.4;
      for (let i = 0; i < count; i++) {
        const a = offset + (Math.PI * 2 * i) / count;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 245, dmg * 0.82, PALETTE.crimsonBright, 9);
      }
      break;
    }

    case 'blink_ambush': {
      boss.stateDuration = 0.24;
      boss.x = boss.targetX;
      boss.y = boss.targetY;
      boss.facing = Math.atan2(p.y - boss.y, p.x - boss.x);
      pushDecal(ctx, 'blood_mark', boss.x, boss.y, 48, 0, 0.6);
      for (let i = 0; i < 3; i++) {
        const a = boss.facing + (i - 1) * 0.26;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 290, dmg * 0.8, PALETTE.crimson, 8);
      }
      break;
    }

    case 'eclipse_nova': {
      boss.stateDuration = 0.8;
      boss.targetX = 0;
      const count = boss.bossPhase >= 3 ? 10 : 8;
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 260, dmg * 0.85, PALETTE.gold, 10);
      }
      break;
    }

    default: {
      boss.stateDuration = 0.24;
      break;
    }
  }
}

function updateBossPatternActive(
  ctx: CombatContext,
  boss: EnemyInstance,
  pattern: string,
  dmg: number,
  dt: number,
  speed: number,
): void {
  const p = ctx.player;

  if (pattern === 'iron_charge' || pattern === 'twin_dash_cross') {
    const chargeSpd = Math.max(520, speed * 3.8);
    const hit = moveEnemy(
      ctx,
      boss,
      Math.cos(boss.facing) * chargeSpd,
      Math.sin(boss.facing) * chargeSpd,
      dt,
    );
    const hitR = boss.radius + p.radius + 4;
    if (distSq(boss.x, boss.y, p.x, p.y) <= hitR * hitR) {
      applyDamageToPlayer(ctx, dmg, boss.x, boss.y);
    }
    if (hit.hitWall) {
      boss.stateTimer = boss.stateDuration;
      pushDecal(ctx, 'crater', boss.x, boss.y, 46, boss.facing, 0.6);
    }
    return;
  }

  if (pattern === 'leap_slam') {
    const lx = (boss.targetX - boss.x) * 8.5;
    const ly = (boss.targetY - boss.y) * 8.5;
    moveEnemy(ctx, boss, lx, ly, dt);
    if (boss.stateTimer + dt >= boss.stateDuration) {
      pushDecal(ctx, 'crater', boss.x, boss.y, 88, 0, 0.72);
      for (let i = 0; i < 6; i++) {
        const a = (Math.PI * 2 * i) / 6;
        spawnEnemyProjectile(ctx, boss.x, boss.y, a, 240, dmg * 0.75, PALETTE.ember, 8);
      }
    }
    return;
  }

  if (pattern === 'twin_spiral' || pattern === 'eclipse_nova') {
    boss.targetX += dt;
    if (boss.targetX >= 0.22) {
      boss.targetX = 0;
      const a = boss.stateTimer * 5.2 + (boss.bossTwinIndex === 1 ? Math.PI : 0);
      spawnEnemyProjectile(ctx, boss.x, boss.y, a, 260, dmg * 0.75, boss.color, 8);
      spawnEnemyProjectile(ctx, boss.x, boss.y, a + Math.PI, 260, dmg * 0.75, boss.accent, 8);
    }
  }
}

export function updateEnemiesAI(
  ctx: CombatContext,
  dt: number,
  scaling: EndlessScaleFactors,
): void {
  if (!ctx.player.alive) return;

  checkBossPhaseTransitions(ctx);

  const chaosSpd = ctx.stats.enemySpeedMult;

  for (const enemy of ctx.enemies) {
    if (!enemy.alive) continue;

    // Completely frozen
    if (enemy.frozenTimer > 0) {
      enemy.vx = 0;
      enemy.vy = 0;
      continue;
    }

    // Stunned
    if (enemy.state === 'stunned') {
      enemy.vx = 0;
      enemy.vy = 0;
      enemy.stateTimer += dt;
      if (enemy.stateTimer >= enemy.stateDuration) {
        enemy.state = 'chase';
        enemy.stateTimer = 0;
        enemy.stateDuration = 0.25;
      }
      continue;
    }

    const chillFactor = enemy.chillTimer > 0 ? 0.7 : 1.0;
    const effDt = dt * chillFactor;
    const effSpeedMult = scaling.speedMult * chaosSpd * chillFactor;

    if (enemy.isBoss) {
      updateBossEnemy(ctx, enemy, effDt, scaling.damageMult, chaosSpd * chillFactor);
    } else {
      updateStandardEnemy(ctx, enemy, effDt, scaling.damageMult, effSpeedMult);
    }
  }
}
