import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  CombatEvent,
  ElementId,
  FloorDecal,
  GameSettings,
  PALETTE,
  RenderSnapshot,
  Vec2,
  WeaponId,
} from '../types';

type ParticleKind = 'spark' | 'ember' | 'blood' | 'shard' | 'smoke' | 'rock' | 'ring_dot';

interface Particle {
  active: boolean;
  kind: ParticleKind;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  length: number;
  color: string;
  coreColor: string;
  age: number;
  life: number;
  drag: number;
  gravity: number;
  rotation: number;
  spin: number;
  glow: boolean;
}

interface LightningBolt {
  points: Vec2[];
  branches: Vec2[][];
  color: string;
  coreColor: string;
  width: number;
  age: number;
  life: number;
}

interface ShockwaveRing {
  x: number;
  y: number;
  startRadius: number;
  endRadius: number;
  color: string;
  lineWidth: number;
  fillAlpha: number;
  age: number;
  life: number;
  overEntities: boolean;
}

interface GhostAfterimage {
  x: number;
  y: number;
  angle: number;
  weaponId: WeaponId;
  color: string;
  age: number;
  life: number;
  scale: number;
}

interface FloatingText {
  x: number;
  y: number;
  vx: number;
  vy: number;
  text: string;
  color: string;
  strokeColor: string;
  size: number;
  age: number;
  life: number;
  isCallout: boolean;
  popScale: number;
}

interface LocalDecal {
  x: number;
  y: number;
  kind: FloorDecal['kind'];
  angle: number;
  radius: number;
  alpha: number;
}

interface ScreenFlash {
  color: string;
  alpha: number;
  age: number;
  life: number;
  mode: 'normal' | 'parry_invert' | 'radial_edge';
}

export interface VolumetricShaft {
  topX: number;
  topY: number;
  botX: number;
  botY: number;
  halfWidth: number;
  color: string;
  alpha: number;
}

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  baseSize: number;
  phase: number;
  driftFreq: number;
  warmBias: number;
}

interface PerimeterMistWisp {
  edge: 'top' | 'bottom' | 'left' | 'right';
  x: number;
  y: number;
  rx: number;
  ry: number;
  speed: number;
  phase: number;
  alpha: number;
}

interface CinematicFocusBurst {
  x: number;
  y: number;
  age: number;
  life: number;
  primaryColor: string;
  accentColor: string;
  track: 'player' | 'boss' | 'fixed';
  strength: number;
}

const MAX_PARTICLES = 440;
const MAX_LOCAL_DECALS = 90;
const MAX_DUST_MOTES = 48;

function seededUnit(seed: number): number {
  const n = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function elementToColor(element?: ElementId): string {
  switch (element) {
    case 'ember':
      return PALETTE.ember;
    case 'volt':
      return PALETTE.volt;
    case 'frost':
      return PALETTE.frost;
    case 'blood':
      return PALETTE.crimson;
    default:
      return PALETTE.gold;
  }
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

export class VfxManager {
  private particles: Particle[];
  private particleCursor = 0;
  private bolts: LightningBolt[] = [];
  private rings: ShockwaveRing[] = [];
  private afterimages: GhostAfterimage[] = [];
  private floatingTexts: FloatingText[] = [];
  private localDecals: LocalDecal[] = [];
  private flashes: ScreenFlash[] = [];

  // Pooled atmospheric dust motes & outer-wall perspective mist
  private dustMotes: DustMote[];
  private mistWisps: PerimeterMistWisp[];

  // Momentary cinematic shallow-DOF focus burst (ONLY active at parry / perfect_dodge / boss_phase / boss entrance)
  private dofBurst: CinematicFocusBurst | null = null;
  private lastBossIntroRoomKey = '';

  // Screen shake (spring kick + trauma jitter)
  private trauma = 0;
  private kickX = 0;
  private kickY = 0;
  private shakeOffsetX = 0;
  private shakeOffsetY = 0;
  private shakeTime = 0;

  // Impact camera punch & visual hitstop
  private zoomPunch = 0;
  private hitstopTimer = 0;

  // Persistent ambient embers for Bloodmoon Eclipse
  private eclipseEmberAcc = 0;

  // Settings
  private screenShakeEnabled = true;
  private hitstopEnabled = true;
  private showDamageNumbers = true;
  private mobileMode = false;
  private reducedMotion = false;

  // Track room transitions to clear room-local decals automatically
  private lastRoomKey = '';

  // Smooth 240ms obsidian-gold portal transition veil on door_enter
  private roomTransitionTimer = 0;
  private readonly roomTransitionDuration = 0.24;

  constructor() {
    this.particles = Array.from({ length: MAX_PARTICLES }, () => ({
      active: false,
      kind: 'spark',
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      size: 2,
      length: 8,
      color: PALETTE.gold,
      coreColor: PALETTE.ivory,
      age: 0,
      life: 0.3,
      drag: 4,
      gravity: 0,
      rotation: 0,
      spin: 0,
      glow: true,
    }));

    this.dustMotes = Array.from({ length: MAX_DUST_MOTES }, (_, i) => {
      const r1 = seededUnit(i * 11 + 1);
      const r2 = seededUnit(i * 17 + 3);
      const r3 = seededUnit(i * 23 + 7);
      const r4 = seededUnit(i * 29 + 13);
      return {
        x: 36 + r1 * (ARENA_WIDTH - 72),
        y: 44 + r2 * (ARENA_HEIGHT - 88),
        vx: 7 + r3 * 13,
        vy: -5 - r4 * 12,
        baseSize: 1.15 + r3 * 1.45,
        phase: r1 * Math.PI * 2,
        driftFreq: 0.65 + r2 * 1.1,
        warmBias: r4,
      };
    });

    // 12 soft mist wisps strictly hugging outer dungeon walls & abyssal perimeter (central combat pit stays crystal clear)
    this.mistWisps = [
      // Left wall skirt
      { edge: 'left', x: 56, y: 150, rx: 74, ry: 96, speed: 9, phase: 0.2, alpha: 0.24 },
      { edge: 'left', x: 50, y: 315, rx: 68, ry: 112, speed: -8, phase: 1.7, alpha: 0.22 },
      { edge: 'left', x: 64, y: 470, rx: 82, ry: 92, speed: 10, phase: 3.1, alpha: 0.26 },
      // Right wall skirt
      { edge: 'right', x: ARENA_WIDTH - 56, y: 155, rx: 74, ry: 96, speed: -9, phase: 0.8, alpha: 0.24 },
      { edge: 'right', x: ARENA_WIDTH - 50, y: 325, rx: 68, ry: 110, speed: 8.5, phase: 2.4, alpha: 0.22 },
      { edge: 'right', x: ARENA_WIDTH - 64, y: 472, rx: 82, ry: 92, speed: -10, phase: 4.2, alpha: 0.26 },
      // Top outer wall corners (avoiding doors)
      { edge: 'top', x: 118, y: 74, rx: 94, ry: 52, speed: 11, phase: 1.1, alpha: 0.24 },
      { edge: 'top', x: 480, y: 70, rx: 108, ry: 44, speed: -10, phase: 2.9, alpha: 0.2 },
      { edge: 'top', x: ARENA_WIDTH - 118, y: 74, rx: 94, ry: 52, speed: 9.5, phase: 4.6, alpha: 0.24 },
      // Bottom perimeter haze
      { edge: 'bottom', x: 185, y: ARENA_HEIGHT - 46, rx: 120, ry: 54, speed: 12, phase: 0.5, alpha: 0.26 },
      { edge: 'bottom', x: 480, y: ARENA_HEIGHT - 42, rx: 138, ry: 46, speed: -11, phase: 2.1, alpha: 0.22 },
      { edge: 'bottom', x: ARENA_WIDTH - 185, y: ARENA_HEIGHT - 46, rx: 120, ry: 54, speed: 11, phase: 3.8, alpha: 0.26 },
    ];
  }

  public setMobileMode(enabled: boolean): void {
    this.mobileMode = enabled;
  }

  public setReducedMotion(enabled: boolean): void {
    this.reducedMotion = enabled;
  }

  public triggerCinematicFocus(
    x: number,
    y: number,
    life: number,
    primaryColor: string,
    accentColor: string,
    track: CinematicFocusBurst['track'],
    strength = 1,
  ): void {
    // Keep stronger/longer focus (e.g. boss phase) if already active, otherwise overwrite cleanly
    if (this.dofBurst && this.dofBurst.track === 'boss' && track !== 'boss') {
      const rem = this.dofBurst.life - this.dofBurst.age;
      if (rem > 0.2) return;
    }
    this.dofBurst = {
      x,
      y,
      age: 0,
      life,
      primaryColor,
      accentColor,
      track,
      strength,
    };
  }

  public applySettings(settings: Partial<GameSettings>): void {
    if (typeof settings.screenShake === 'boolean') {
      this.screenShakeEnabled = settings.screenShake;
      if (!this.screenShakeEnabled) {
        this.trauma = 0;
        this.kickX = 0;
        this.kickY = 0;
        this.shakeOffsetX = 0;
        this.shakeOffsetY = 0;
      }
    }
    if (typeof settings.hitstop === 'boolean') {
      this.hitstopEnabled = settings.hitstop;
      if (!this.hitstopEnabled) this.hitstopTimer = 0;
    }
    if (typeof settings.showDamageNumbers === 'boolean') {
      this.showDamageNumbers = settings.showDamageNumbers;
    }
  }

  public reset(): void {
    for (let i = 0; i < this.particles.length; i++) {
      this.particles[i].active = false;
    }
    this.bolts.length = 0;
    this.rings.length = 0;
    this.afterimages.length = 0;
    this.floatingTexts.length = 0;
    this.localDecals.length = 0;
    this.flashes.length = 0;
    this.dofBurst = null;
    this.lastBossIntroRoomKey = '';
    this.trauma = 0;
    this.kickX = 0;
    this.kickY = 0;
    this.shakeOffsetX = 0;
    this.shakeOffsetY = 0;
    this.zoomPunch = 0;
    this.hitstopTimer = 0;
    this.lastRoomKey = '';
    this.roomTransitionTimer = 0;
  }

  public resetRoom(): void {
    this.localDecals.length = 0;
    this.bolts.length = 0;
    this.afterimages.length = 0;
    this.dofBurst = null;
  }

  public getShakeOffset(): Vec2 {
    return { x: this.shakeOffsetX, y: this.shakeOffsetY };
  }

  public getZoomPunch(): number {
    return this.zoomPunch;
  }

  public isVisualHitstopActive(): boolean {
    return this.hitstopTimer > 0;
  }

  public addShake(amount: number, dirX = 0, dirY = 0): void {
    if (!this.screenShakeEnabled) return;
    this.trauma = clamp(this.trauma + amount, 0, 1.0);
    if (dirX !== 0 || dirY !== 0) {
      const mag = Math.hypot(dirX, dirY) || 1;
      this.kickX += (dirX / mag) * amount * 15;
      this.kickY += (dirY / mag) * amount * 15;
    }
  }

  public triggerHitstop(durationSec: number): void {
    if (!this.hitstopEnabled) return;
    if (durationSec > this.hitstopTimer) {
      this.hitstopTimer = Math.min(0.075, durationSec);
    }
  }

  public addFlash(
    color: string,
    alpha: number,
    life: number,
    mode: ScreenFlash['mode'] = 'normal',
  ): void {
    this.flashes.push({ color, alpha, age: 0, life, mode });
    if (this.flashes.length > 6) this.flashes.shift();
  }

  public addDecal(
    x: number,
    y: number,
    kind: FloorDecal['kind'],
    angle: number,
    radius: number,
    alpha = 0.55,
  ): void {
    this.localDecals.push({ x, y, kind, angle, radius, alpha });
    if (this.localDecals.length > MAX_LOCAL_DECALS) {
      this.localDecals.shift();
    }
  }

  public spawnRing(
    x: number,
    y: number,
    startRadius: number,
    endRadius: number,
    color: string,
    life: number,
    lineWidth = 4,
    fillAlpha = 0,
    overEntities = true,
  ): void {
    this.rings.push({
      x,
      y,
      startRadius,
      endRadius,
      color,
      lineWidth,
      fillAlpha,
      age: 0,
      life,
      overEntities,
    });
    if (this.rings.length > 48) this.rings.shift();
  }

  public spawnFloatingText(
    x: number,
    y: number,
    text: string,
    color: string,
    size: number,
    isCallout = false,
    life = 0.72,
  ): void {
    if (!isCallout && !this.showDamageNumbers) return;
    const jitterX = (Math.random() - 0.5) * (isCallout ? 10 : 22);
    this.floatingTexts.push({
      x: x + jitterX,
      y: y - (isCallout ? 16 : 8),
      vx: jitterX * 1.4,
      vy: isCallout ? -68 : -54 - Math.random() * 20,
      text,
      color,
      strokeColor: '#0A0707',
      size,
      age: 0,
      life,
      isCallout,
      popScale: isCallout ? 1.55 : 1.32,
    });
    if (this.floatingTexts.length > 44) this.floatingTexts.shift();
  }

  public spawnLightning(
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    color: string = PALETTE.volt,
    width = 3.2,
  ): void {
    const dx = toX - fromX;
    const dy = toY - fromY;
    const dist = Math.hypot(dx, dy);
    const steps = clamp(Math.floor(dist / 24), 4, 14);
    const nx = dist > 0.001 ? -dy / dist : 0;
    const ny = dist > 0.001 ? dx / dist : 1;

    const points: Vec2[] = [{ x: fromX, y: fromY }];
    const branches: Vec2[][] = [];

    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const jitter = (Math.random() - 0.5) * Math.min(34, dist * 0.24);
      const px = fromX + dx * t + nx * jitter;
      const py = fromY + dy * t + ny * jitter;
      points.push({ x: px, y: py });

      if (Math.random() < 0.35 && branches.length < 3) {
        const bAngle = Math.atan2(dy, dx) + (Math.random() > 0.5 ? 0.55 : -0.55);
        const bLen = 18 + Math.random() * 26;
        const midX = px + Math.cos(bAngle) * bLen * 0.55 + (Math.random() - 0.5) * 8;
        const midY = py + Math.sin(bAngle) * bLen * 0.55 + (Math.random() - 0.5) * 8;
        const endX = px + Math.cos(bAngle) * bLen;
        const endY = py + Math.sin(bAngle) * bLen;
        branches.push([
          { x: px, y: py },
          { x: midX, y: midY },
          { x: endX, y: endY },
        ]);
      }
    }
    points.push({ x: toX, y: toY });

    this.bolts.push({
      points,
      branches,
      color,
      coreColor: PALETTE.ivory,
      width,
      age: 0,
      life: 0.22,
    });
    if (this.bolts.length > 26) this.bolts.shift();
  }

  public spawnAfterimage(
    x: number,
    y: number,
    angle: number,
    weaponId: WeaponId,
    color: string,
    scale = 1,
  ): void {
    this.afterimages.push({
      x,
      y,
      angle,
      weaponId,
      color,
      age: 0,
      life: 0.28,
      scale,
    });
    if (this.afterimages.length > 20) this.afterimages.shift();
  }

  private allocParticle(): Particle {
    for (let tries = 0; tries < 12; tries++) {
      const idx = this.particleCursor % MAX_PARTICLES;
      this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
      if (!this.particles[idx].active) {
        return this.particles[idx];
      }
    }
    const p = this.particles[this.particleCursor % MAX_PARTICLES];
    this.particleCursor = (this.particleCursor + 1) % MAX_PARTICLES;
    return p;
  }

  public emitBurst(opts: {
    x: number;
    y: number;
    count: number;
    kind: ParticleKind;
    color: string;
    coreColor?: string;
    angle?: number;
    spread?: number;
    speedMin: number;
    speedMax: number;
    sizeMin: number;
    sizeMax: number;
    lifeMin: number;
    lifeMax: number;
    drag?: number;
    gravity?: number;
    length?: number;
    glow?: boolean;
  }): void {
    const baseAngle = opts.angle ?? 0;
    const spread = opts.spread ?? Math.PI * 2;
    for (let i = 0; i < opts.count; i++) {
      const p = this.allocParticle();
      const a = baseAngle + (Math.random() - 0.5) * spread;
      const spd = opts.speedMin + Math.random() * (opts.speedMax - opts.speedMin);
      p.active = true;
      p.kind = opts.kind;
      p.x = opts.x + (Math.random() - 0.5) * 6;
      p.y = opts.y + (Math.random() - 0.5) * 6;
      p.vx = Math.cos(a) * spd;
      p.vy = Math.sin(a) * spd;
      p.size = opts.sizeMin + Math.random() * (opts.sizeMax - opts.sizeMin);
      p.length = opts.length ?? p.size * 3.8;
      p.color = opts.color;
      p.coreColor = opts.coreColor ?? PALETTE.ivory;
      p.age = 0;
      p.life = opts.lifeMin + Math.random() * (opts.lifeMax - opts.lifeMin);
      p.drag = opts.drag ?? 4.5;
      p.gravity = opts.gravity ?? 0;
      p.rotation = a;
      p.spin = (Math.random() - 0.5) * 14;
      p.glow = opts.glow ?? true;
    }
  }

  public ingestEvents(events: CombatEvent[], snapshot?: RenderSnapshot): void {
    if (snapshot) {
      const key = `${snapshot.act}-${snapshot.roomInAct}-${snapshot.totalRoomIndex}`;
      if (this.lastRoomKey && this.lastRoomKey !== key) {
        this.resetRoom();
      }
      this.lastRoomKey = key;
    }

    for (const ev of events) {
      switch (ev.type) {
        case 'slash': {
          const isFinisher = ev.comboStep === 2;
          // Slash ribbon sparks along swing arc
          this.emitBurst({
            x: ev.x + Math.cos(ev.angle) * 32,
            y: ev.y + Math.sin(ev.angle) * 32,
            count: isFinisher ? 14 : 6,
            kind: 'spark',
            color: ev.color || PALETTE.crimson,
            coreColor: PALETTE.ivory,
            angle: ev.angle,
            spread: isFinisher ? Math.PI * 1.4 : Math.PI * 0.85,
            speedMin: 120,
            speedMax: isFinisher ? 360 : 240,
            sizeMin: 1.8,
            sizeMax: isFinisher ? 3.5 : 2.6,
            lifeMin: 0.14,
            lifeMax: isFinisher ? 0.34 : 0.24,
            drag: 6,
          });
          // Subtle floor slash groove on combo finishers
          if (isFinisher) {
            this.addDecal(
              ev.x + Math.cos(ev.angle) * 44,
              ev.y + Math.sin(ev.angle) * 44,
              'slash',
              ev.angle + Math.PI * 0.5,
              34,
              0.38,
            );
            this.addShake(0.16, Math.cos(ev.angle), Math.sin(ev.angle));
          }
          break;
        }

        case 'hit': {
          const col = ev.element ? elementToColor(ev.element) : PALETTE.emberHot;
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 9,
            kind: 'spark',
            color: col,
            angle: ev.angle,
            spread: Math.PI * 0.75,
            speedMin: 150,
            speedMax: 340,
            sizeMin: 1.8,
            sizeMax: 3.2,
            lifeMin: 0.14,
            lifeMax: 0.3,
            drag: 6.5,
          });
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 5,
            kind: 'blood',
            color: PALETTE.crimson,
            coreColor: PALETTE.crimsonBright,
            angle: ev.angle,
            spread: Math.PI * 0.9,
            speedMin: 70,
            speedMax: 185,
            sizeMin: 2.2,
            sizeMax: 4.0,
            lifeMin: 0.2,
            lifeMax: 0.4,
            drag: 5.5,
            glow: false,
          });
          this.addShake(0.12, Math.cos(ev.angle), Math.sin(ev.angle));
          this.spawnFloatingText(
            ev.x,
            ev.y,
            `${Math.round(ev.damage)}`,
            ev.element ? col : PALETTE.ivory,
            15,
            false,
            0.58,
          );
          break;
        }

        case 'crit': {
          const col = ev.element ? elementToColor(ev.element) : PALETTE.gold;
          this.triggerHitstop(0.042);
          this.addShake(0.34, Math.cos(ev.angle), Math.sin(ev.angle));
          this.zoomPunch = Math.max(this.zoomPunch, 0.018);
          this.addFlash(PALETTE.ivory, 0.18, 0.08, 'normal');

          this.spawnRing(ev.x, ev.y, 6, 54, col, 0.24, 3.5, 0.1);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 22,
            kind: 'spark',
            color: col,
            coreColor: PALETTE.ivory,
            angle: ev.angle,
            spread: Math.PI * 1.15,
            speedMin: 180,
            speedMax: 490,
            sizeMin: 2.4,
            sizeMax: 4.4,
            lifeMin: 0.18,
            lifeMax: 0.42,
            drag: 5.5,
          });
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 8,
            kind: 'blood',
            color: PALETTE.crimson,
            angle: ev.angle,
            spread: Math.PI,
            speedMin: 90,
            speedMax: 240,
            sizeMin: 2.8,
            sizeMax: 5.0,
            lifeMin: 0.24,
            lifeMax: 0.46,
            drag: 5,
            glow: false,
          });
          this.addDecal(ev.x, ev.y, 'blood_mark', ev.angle, 18, 0.45);
          this.spawnFloatingText(
            ev.x,
            ev.y - 6,
            `CRIT ${Math.round(ev.damage)}!`,
            PALETTE.gold,
            21,
            true,
            0.84,
          );
          break;
        }

        case 'parry': {
          // Iconic Sekiro-style visceral impact!
          this.triggerHitstop(0.058);
          this.addShake(0.46, Math.cos(ev.angle), Math.sin(ev.angle));
          this.zoomPunch = Math.max(this.zoomPunch, 0.032);
          this.addFlash(PALETTE.gold, 0.45, 0.14, 'parry_invert');
          this.addFlash(PALETTE.ivory, 0.32, 0.075, 'normal');
          this.triggerCinematicFocus(ev.x, ev.y, 0.18, PALETTE.gold, PALETTE.ivory, 'player', 0.92);

          this.spawnRing(ev.x, ev.y, 10, 96, PALETTE.gold, 0.32, 5.5, 0.16);
          this.spawnRing(ev.x, ev.y, 4, 62, PALETTE.ivory, 0.2, 3, 0);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 34,
            kind: 'spark',
            color: PALETTE.gold,
            coreColor: PALETTE.ivory,
            angle: ev.angle,
            spread: Math.PI * 2,
            speedMin: 200,
            speedMax: 620,
            sizeMin: 2.5,
            sizeMax: 5.2,
            lifeMin: 0.2,
            lifeMax: 0.48,
            drag: 4.8,
            length: 22,
          });
          this.spawnFloatingText(
            ev.x,
            ev.y - 18,
            ev.count > 1 ? `PARRY ×${ev.count}!` : 'PARRY!',
            PALETTE.gold,
            24,
            true,
            0.95,
          );
          break;
        }

        case 'perfect_dodge': {
          this.triggerHitstop(0.038);
          this.addShake(0.24);
          this.zoomPunch = Math.max(this.zoomPunch, 0.024);
          this.addFlash(PALETTE.volt, 0.3, 0.28, 'radial_edge');
          this.triggerCinematicFocus(ev.x, ev.y, 0.32, PALETTE.volt, PALETTE.frostBright, 'player', 0.88);
          this.spawnRing(ev.x, ev.y, 14, 115, PALETTE.volt, 0.38, 4.5, 0.12);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 22,
            kind: 'spark',
            color: PALETTE.volt,
            coreColor: PALETTE.ivory,
            speedMin: 160,
            speedMax: 420,
            sizeMin: 2,
            sizeMax: 4,
            lifeMin: 0.22,
            lifeMax: 0.45,
            drag: 4.5,
          });
          this.spawnFloatingText(
            ev.x,
            ev.y - 24,
            'PERFECT DODGE!',
            PALETTE.voltBright,
            21,
            true,
            1.05,
          );
          break;
        }

        case 'dash': {
          const weaponId = snapshot?.player.weaponId ?? 'katana';
          this.spawnAfterimage(ev.x, ev.y, ev.angle, weaponId, ev.color || PALETTE.crimson, 1.04);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 10,
            kind: 'ember',
            color: ev.color || PALETTE.crimson,
            angle: ev.angle + Math.PI,
            spread: 0.9,
            speedMin: 60,
            speedMax: 220,
            sizeMin: 2,
            sizeMax: 4,
            lifeMin: 0.16,
            lifeMax: 0.34,
            drag: 5,
          });
          break;
        }

        case 'burrow_dive': {
          this.addShake(0.2, 0, 1);
          this.spawnRing(ev.x, ev.y, 8, 42, PALETTE.ember, 0.24, 3, 0.08, false);
          this.addDecal(ev.x, ev.y, 'crater', 0, 22, 0.48);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 16,
            kind: 'rock',
            color: PALETTE.basaltStone,
            coreColor: PALETTE.ember,
            speedMin: 80,
            speedMax: 230,
            sizeMin: 3,
            sizeMax: 6.5,
            lifeMin: 0.25,
            lifeMax: 0.5,
            drag: 4.5,
            glow: false,
          });
          break;
        }

        case 'burrow_erupt': {
          this.triggerHitstop(ev.hitCount > 0 ? 0.052 : 0.035);
          this.addShake(0.52, 0, -1);
          this.zoomPunch = Math.max(this.zoomPunch, 0.026);
          this.addFlash(ev.color || PALETTE.ember, 0.24, 0.14, 'normal');

          this.addDecal(ev.x, ev.y, 'crater', Math.random() * Math.PI * 2, ev.radius * 0.48, 0.65);
          this.addDecal(ev.x, ev.y, 'scorch', 0, ev.radius * 0.72, 0.42);
          this.spawnRing(ev.x, ev.y, 12, ev.radius, ev.color || PALETTE.ember, 0.36, 6, 0.18, false);
          this.spawnRing(ev.x, ev.y, 6, ev.radius * 0.75, PALETTE.gold, 0.26, 3.5, 0, true);

          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 26,
            kind: 'rock',
            color: PALETTE.basaltStone,
            coreColor: PALETTE.emberHot,
            speedMin: 140,
            speedMax: 390,
            sizeMin: 3.5,
            sizeMax: 7.5,
            lifeMin: 0.3,
            lifeMax: 0.6,
            drag: 4.2,
            glow: false,
          });
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 24,
            kind: 'spark',
            color: ev.color || PALETTE.ember,
            coreColor: PALETTE.gold,
            speedMin: 180,
            speedMax: 520,
            sizeMin: 2.5,
            sizeMax: 5,
            lifeMin: 0.22,
            lifeMax: 0.46,
            drag: 4.6,
          });
          if (ev.hitCount > 0) {
            this.spawnFloatingText(
              ev.x,
              ev.y - 22,
              `ERUPT ×${ev.hitCount}!`,
              PALETTE.emberHot,
              21,
              true,
              0.86,
            );
          }
          break;
        }

        case 'ultimate': {
          this.triggerHitstop(0.064);
          this.addShake(0.68);
          this.zoomPunch = Math.max(this.zoomPunch, 0.04);
          this.addFlash(PALETTE.crimson, 0.45, 0.26, 'radial_edge');
          this.addFlash(PALETTE.ivory, 0.35, 0.09, 'normal');

          this.addDecal(ev.x, ev.y, 'scorch', 0, ev.radius * 0.65, 0.55);
          this.spawnRing(ev.x, ev.y, 18, ev.radius * 1.08, PALETTE.crimson, 0.48, 8, 0.2, false);
          this.spawnRing(ev.x, ev.y, 10, ev.radius * 0.85, PALETTE.gold, 0.34, 4.5, 0, true);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 52,
            kind: 'spark',
            color: PALETTE.crimson,
            coreColor: PALETTE.gold,
            speedMin: 220,
            speedMax: 680,
            sizeMin: 3,
            sizeMax: 6,
            lifeMin: 0.28,
            lifeMax: 0.62,
            drag: 3.8,
            length: 26,
          });
          this.spawnFloatingText(ev.x, ev.y - 34, '血月奥义 · 斩!', PALETTE.crimsonBright, 26, true, 1.15);
          break;
        }

        case 'lightning_arc': {
          this.spawnLightning(ev.fromX, ev.fromY, ev.toX, ev.toY, PALETTE.volt, 3.2);
          this.emitBurst({
            x: ev.toX,
            y: ev.toY,
            count: 10,
            kind: 'spark',
            color: PALETTE.volt,
            coreColor: PALETTE.ivory,
            speedMin: 120,
            speedMax: 320,
            sizeMin: 1.8,
            sizeMax: 3.2,
            lifeMin: 0.14,
            lifeMax: 0.3,
            drag: 6,
          });
          if (ev.damage > 0) {
            this.spawnFloatingText(ev.toX, ev.toY - 8, `${Math.round(ev.damage)}`, PALETTE.voltBright, 15, false, 0.56);
          }
          break;
        }

        case 'explosion': {
          const col = ev.color || PALETTE.ember;
          this.addShake(0.36);
          this.addDecal(ev.x, ev.y, 'scorch', 0, ev.radius * 0.65, 0.52);
          this.spawnRing(ev.x, ev.y, 10, ev.radius, col, 0.34, 5.5, 0.2, true);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 24,
            kind: 'ember',
            color: col,
            coreColor: PALETTE.emberHot,
            speedMin: 110,
            speedMax: 420,
            sizeMin: 2.5,
            sizeMax: 5.5,
            lifeMin: 0.22,
            lifeMax: 0.52,
            drag: 4.5,
          });
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 10,
            kind: 'smoke',
            color: '#2A201E',
            coreColor: '#4A3630',
            speedMin: 30,
            speedMax: 110,
            sizeMin: 8,
            sizeMax: 16,
            lifeMin: 0.35,
            lifeMax: 0.65,
            drag: 3,
            glow: false,
          });
          break;
        }

        case 'frost_shatter': {
          this.addShake(0.28);
          this.spawnRing(ev.x, ev.y, 8, ev.radius, PALETTE.frost, 0.34, 4.5, 0.16, true);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 24,
            kind: 'shard',
            color: PALETTE.frost,
            coreColor: PALETTE.frostBright,
            speedMin: 140,
            speedMax: 420,
            sizeMin: 4,
            sizeMax: 9,
            lifeMin: 0.24,
            lifeMax: 0.52,
            drag: 4.4,
          });
          this.spawnFloatingText(ev.x, ev.y - 16, 'SHATTER!', PALETTE.frostBright, 19, true, 0.8);
          break;
        }

        case 'enemy_die': {
          const isBoss = ev.isBoss;
          if (isBoss) {
            this.triggerHitstop(0.065);
            this.addShake(0.82);
            this.addFlash(PALETTE.gold, 0.42, 0.35, 'normal');
            this.spawnRing(ev.x, ev.y, 16, 220, PALETTE.crimson, 0.6, 8, 0.22);
            this.spawnRing(ev.x, ev.y, 8, 150, PALETTE.gold, 0.42, 5, 0);
          } else {
            this.addShake(0.2);
            this.spawnRing(ev.x, ev.y, 6, 46, ev.color || PALETTE.crimson, 0.24, 3, 0.08);
          }
          this.addDecal(ev.x, ev.y, 'blood_mark', Math.random() * Math.PI * 2, isBoss ? 48 : 22, 0.55);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: isBoss ? 56 : 18,
            kind: 'ember',
            color: ev.color || PALETTE.crimson,
            coreColor: PALETTE.gold,
            speedMin: 80,
            speedMax: isBoss ? 520 : 280,
            sizeMin: 2.5,
            sizeMax: isBoss ? 6.5 : 4.5,
            lifeMin: 0.26,
            lifeMax: isBoss ? 0.82 : 0.5,
            drag: 3.8,
          });
          break;
        }

        case 'player_hit': {
          if (ev.blockedByShield) {
            this.addShake(0.24);
            this.addFlash(PALETTE.frost, 0.22, 0.16, 'radial_edge');
            this.spawnRing(ev.x, ev.y, 12, 56, PALETTE.frost, 0.28, 4, 0.12);
            this.emitBurst({
              x: ev.x,
              y: ev.y,
              count: 14,
              kind: 'shard',
              color: PALETTE.frost,
              speedMin: 120,
              speedMax: 300,
              sizeMin: 3,
              sizeMax: 6,
              lifeMin: 0.2,
              lifeMax: 0.4,
              drag: 5,
            });
            this.spawnFloatingText(ev.x, ev.y - 16, `-${Math.round(ev.damage)} SHIELD`, PALETTE.frostBright, 15, true, 0.65);
          } else {
            this.triggerHitstop(0.04);
            this.addShake(0.45);
            this.addFlash(PALETTE.crimson, 0.36, 0.24, 'radial_edge');
            this.emitBurst({
              x: ev.x,
              y: ev.y,
              count: 16,
              kind: 'blood',
              color: PALETTE.crimson,
              speedMin: 90,
              speedMax: 260,
              sizeMin: 2.5,
              sizeMax: 5,
              lifeMin: 0.24,
              lifeMax: 0.48,
              drag: 5,
              glow: false,
            });
            this.spawnFloatingText(ev.x, ev.y - 18, `-${Math.round(ev.damage)}`, PALETTE.crimsonBright, 19, true, 0.75);
          }
          break;
        }

        case 'boss_phase': {
          this.triggerHitstop(0.062);
          this.addShake(0.72);
          this.zoomPunch = Math.max(this.zoomPunch, 0.036);
          this.addFlash(PALETTE.crimson, 0.42, 0.32, 'radial_edge');
          this.addFlash(PALETTE.ivory, 0.26, 0.09, 'normal');
          this.triggerCinematicFocus(ev.x, ev.y, 0.55, PALETTE.crimson, PALETTE.gold, 'boss', 1.0);

          this.spawnRing(ev.x, ev.y, 18, 240, PALETTE.crimson, 0.56, 7.5, 0.2);
          this.spawnRing(ev.x, ev.y, 10, 175, PALETTE.gold, 0.4, 4.5, 0);
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 42,
            kind: 'spark',
            color: PALETTE.crimson,
            coreColor: PALETTE.gold,
            speedMin: 180,
            speedMax: 560,
            sizeMin: 2.8,
            sizeMax: 5.8,
            lifeMin: 0.28,
            lifeMax: 0.65,
            drag: 3.6,
          });
          this.spawnFloatingText(
            ev.x,
            ev.y - 46,
            `PHASE ${ev.phase} · ${ev.title}`,
            PALETTE.gold,
            23,
            true,
            1.45,
          );
          break;
        }

        case 'room_clear': {
          this.addFlash(PALETTE.gold, 0.22, 0.34, 'radial_edge');
          this.addShake(0.22);
          this.spawnFloatingText(480, 185, '试炼清空 · 传送门开启!', PALETTE.gold, 24, true, 1.5);
          break;
        }

        case 'door_enter': {
          this.roomTransitionTimer = this.roomTransitionDuration;
          break;
        }

        case 'pickup': {
          const col =
            ev.kind === 'gold'
              ? PALETTE.gold
              : ev.kind === 'heal'
                ? PALETTE.emerald
                : PALETTE.crimsonBright;
          const label =
            ev.kind === 'gold'
              ? `+${ev.value}g`
              : ev.kind === 'heal'
                ? `+${ev.value} HP`
                : `+${ev.value}% ULT`;
          this.emitBurst({
            x: ev.x,
            y: ev.y,
            count: 7,
            kind: 'ember',
            color: col,
            speedMin: 40,
            speedMax: 130,
            sizeMin: 1.8,
            sizeMax: 3.2,
            lifeMin: 0.16,
            lifeMax: 0.34,
            drag: 4,
          });
          this.spawnFloatingText(ev.x, ev.y - 10, label, col, 14, false, 0.62);
          break;
        }

        default:
          break;
      }
    }
  }

  public update(dt: number, snapshot?: RenderSnapshot): void {
    const safeDt = clamp(dt, 0, 0.05);

    if (this.roomTransitionTimer > 0) {
      this.roomTransitionTimer = Math.max(0, this.roomTransitionTimer - safeDt);
    }

    // Visual hitstop countdown (keeps flashes & shake snappy while briefly freezing motion)
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - safeDt);
    }
    const simDt = this.hitstopTimer > 0 ? safeDt * 0.12 : safeDt;

    // Detect boss room entrance to trigger a brief ~0.55s dramatic camera focus lock on the boss
    if (snapshot && snapshot.phase === 'playing' && snapshot.arena.isBossArena) {
      const bossRoomKey = `${snapshot.act}-${snapshot.roomInAct}-${snapshot.totalRoomIndex}`;
      if (this.lastBossIntroRoomKey !== bossRoomKey) {
        const liveBoss = snapshot.bosses.find((b) => b.alive);
        if (liveBoss) {
          this.lastBossIntroRoomKey = bossRoomKey;
          const primary =
            liveBoss.bossId === 'storm_twins'
              ? PALETTE.volt
              : liveBoss.bossId === 'iron_reaper'
                ? PALETTE.ember
                : PALETTE.crimson;
          this.triggerCinematicFocus(
            liveBoss.x,
            liveBoss.y,
            0.55,
            primary,
            PALETTE.gold,
            'boss',
            0.94,
          );
        }
      }
    }

    // Spawn continuous afterimages during player dash
    if (snapshot && snapshot.phase === 'playing' && snapshot.player.dashTimer > 0) {
      if (Math.random() < safeDt * 34) {
        const p = snapshot.player;
        const dashCol =
          p.weaponId === 'daggers'
            ? PALETTE.volt
            : p.weaponId === 'scythe'
              ? PALETTE.ember
              : PALETTE.crimson;
        this.spawnAfterimage(p.x, p.y, p.aimAngle, p.weaponId, dashCol, 0.98);
      }
    }

    // Spawn drifting Bloodmoon ash embers during Final Boss Eclipse
    if (snapshot && snapshot.eclipseIntensity > 0.05) {
      this.eclipseEmberAcc += safeDt * snapshot.eclipseIntensity * (this.mobileMode ? 16 : 26);
      while (this.eclipseEmberAcc >= 1) {
        this.eclipseEmberAcc -= 1;
        const p = this.allocParticle();
        p.active = true;
        p.kind = 'ember';
        p.x = Math.random() * snapshot.arena.width;
        p.y = snapshot.arena.height + 10;
        p.vx = (Math.random() - 0.3) * 48;
        p.vy = -55 - Math.random() * 85;
        p.size = 1.6 + Math.random() * 2.8;
        p.length = 4;
        p.color = Math.random() < 0.7 ? PALETTE.crimson : PALETTE.gold;
        p.coreColor = PALETTE.emberHot;
        p.age = 0;
        p.life = 1.6 + Math.random() * 1.4;
        p.drag = 0.2;
        p.gravity = 0;
        p.rotation = 0;
        p.spin = 0;
        p.glow = true;
      }
    }

    // Update pooled illuminated dust motes (slow lazy drift across skylight shafts & braziers)
    const moteCount = this.mobileMode ? 28 : MAX_DUST_MOTES;
    const moteDt = this.reducedMotion ? safeDt * 0.25 : safeDt;
    const tNow = snapshot ? snapshot.elapsedTime : this.shakeTime * 0.02;
    for (let i = 0; i < moteCount; i++) {
      const m = this.dustMotes[i];
      const swayX = Math.sin(tNow * m.driftFreq + m.phase) * 9;
      const swayY = Math.cos(tNow * (m.driftFreq * 0.7) + m.phase * 1.3) * 5;
      m.x += (m.vx + swayX) * moteDt;
      m.y += (m.vy + swayY) * moteDt;
      if (m.x > ARENA_WIDTH - 24) m.x = 24;
      if (m.x < 24) m.x = ARENA_WIDTH - 24;
      if (m.y < 32) m.y = ARENA_HEIGHT - 32;
      if (m.y > ARENA_HEIGHT - 32) m.y = 32;
    }

    // Update momentary cinematic DOF burst (tracks live player or boss target cleanly)
    if (this.dofBurst) {
      this.dofBurst.age += safeDt;
      if (this.dofBurst.age >= this.dofBurst.life) {
        this.dofBurst = null;
      } else if (snapshot) {
        const followRate = Math.min(1, safeDt * 14);
        if (this.dofBurst.track === 'player' && snapshot.player.alive) {
          this.dofBurst.x += (snapshot.player.x - this.dofBurst.x) * followRate;
          this.dofBurst.y += (snapshot.player.y - this.dofBurst.y) * followRate;
        } else if (this.dofBurst.track === 'boss') {
          const liveBoss = snapshot.bosses.find((b) => b.alive);
          if (liveBoss) {
            this.dofBurst.x += (liveBoss.x - this.dofBurst.x) * followRate;
            this.dofBurst.y += (liveBoss.y - this.dofBurst.y) * followRate;
          }
        }
      }
    }

    // Update screen shake
    this.shakeTime += safeDt * 58;
    this.trauma = Math.max(0, this.trauma - safeDt * 2.6);
    const decay = Math.exp(-safeDt * 18);
    this.kickX *= decay;
    this.kickY *= decay;
    this.zoomPunch *= Math.exp(-safeDt * 14);

    if (
      this.screenShakeEnabled &&
      !this.reducedMotion &&
      (this.trauma > 0.001 || Math.abs(this.kickX) > 0.1 || Math.abs(this.kickY) > 0.1)
    ) {
      const shakePower = this.trauma * this.trauma * 14;
      this.shakeOffsetX =
        this.kickX + Math.sin(this.shakeTime * 1.7) * shakePower + (Math.random() - 0.5) * shakePower * 0.6;
      this.shakeOffsetY =
        this.kickY + Math.cos(this.shakeTime * 2.3) * shakePower + (Math.random() - 0.5) * shakePower * 0.6;
    } else {
      this.shakeOffsetX = 0;
      this.shakeOffsetY = 0;
    }

    // Update particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      p.age += simDt;
      if (p.age >= p.life) {
        p.active = false;
        continue;
      }
      const damp = Math.exp(-p.drag * simDt);
      p.vx *= damp;
      p.vy = p.vy * damp + p.gravity * simDt;
      p.x += p.vx * simDt;
      p.y += p.vy * simDt;
      p.rotation += p.spin * simDt;
    }

    // Update lightning bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += safeDt;
      if (b.age >= b.life) this.bolts.splice(i, 1);
    }

    // Update shockwave rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.age += simDt;
      if (r.age >= r.life) this.rings.splice(i, 1);
    }

    // Update afterimages
    for (let i = this.afterimages.length - 1; i >= 0; i--) {
      const a = this.afterimages[i];
      a.age += safeDt;
      if (a.age >= a.life) this.afterimages.splice(i, 1);
    }

    // Update floating text
    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const f = this.floatingTexts[i];
      f.age += safeDt;
      if (f.age >= f.life) {
        this.floatingTexts.splice(i, 1);
        continue;
      }
      f.x += f.vx * safeDt;
      f.y += f.vy * safeDt;
      f.vx *= Math.exp(-safeDt * 5);
      f.vy *= Math.exp(-safeDt * 3.8);
    }

    // Update flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const fl = this.flashes[i];
      fl.age += safeDt;
      if (fl.age >= fl.life) this.flashes.splice(i, 1);
    }
  }

  private drawSingleDecal(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    kind: FloorDecal['kind'],
    angle: number,
    radius: number,
    alpha: number,
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.globalAlpha = clamp(alpha, 0, 0.85);

    if (kind === 'scorch') {
      const grad = ctx.createRadialGradient(0, 0, radius * 0.12, 0, 0, radius);
      grad.addColorStop(0, 'rgba(10, 6, 6, 0.82)');
      grad.addColorStop(0.55, 'rgba(34, 16, 12, 0.55)');
      grad.addColorStop(0.82, 'rgba(255, 94, 26, 0.16)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();
    } else if (kind === 'crater') {
      // Cracked volcanic fissure crater
      const grad = ctx.createRadialGradient(0, 0, 2, 0, 0, radius);
      grad.addColorStop(0, 'rgba(9, 5, 5, 0.92)');
      grad.addColorStop(0.65, 'rgba(24, 17, 15, 0.72)');
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(255, 110, 32, 0.42)';
      ctx.lineWidth = 1.6;
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.3;
        ctx.beginPath();
        ctx.moveTo(Math.cos(a) * radius * 0.18, Math.sin(a) * radius * 0.18);
        ctx.lineTo(Math.cos(a + 0.12) * radius * 0.58, Math.sin(a + 0.12) * radius * 0.58);
        ctx.lineTo(Math.cos(a - 0.08) * radius * 0.95, Math.sin(a - 0.08) * radius * 0.95);
        ctx.stroke();
      }
    } else if (kind === 'slash') {
      // Gouged stone slash groove
      ctx.strokeStyle = 'rgba(8, 5, 5, 0.78)';
      ctx.lineWidth = 4.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-radius, 0);
      ctx.quadraticCurveTo(0, -radius * 0.22, radius, 0);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 176, 32, 0.25)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(-radius * 0.75, 0);
      ctx.quadraticCurveTo(0, -radius * 0.18, radius * 0.75, 0);
      ctx.stroke();
    } else {
      // blood_mark
      const grad = ctx.createRadialGradient(0, 0, 1, 0, 0, radius);
      grad.addColorStop(0, 'rgba(130, 12, 28, 0.75)');
      grad.addColorStop(0.65, 'rgba(92, 10, 20, 0.45)');
      grad.addColorStop(1, 'rgba(70, 8, 16, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(0, 0, radius, radius * 0.76, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  public renderFloorLayer(ctx: CanvasRenderingContext2D, snapshotDecals: FloorDecal[]): void {
    for (let i = 0; i < snapshotDecals.length; i++) {
      const d = snapshotDecals[i];
      this.drawSingleDecal(ctx, d.x, d.y, d.kind, d.angle, d.radius, d.alpha);
    }
    for (let i = 0; i < this.localDecals.length; i++) {
      const d = this.localDecals[i];
      this.drawSingleDecal(ctx, d.x, d.y, d.kind, d.angle, d.radius, d.alpha);
    }
  }

  public renderUnderEntityLayer(ctx: CanvasRenderingContext2D): void {
    // Ground shockwaves
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (!r.overEntities) this.drawShockwaveRing(ctx, r);
    }

    // Ghost dash afterimages
    for (let i = 0; i < this.afterimages.length; i++) {
      const g = this.afterimages[i];
      const t = 1 - g.age / g.life;
      ctx.save();
      ctx.translate(g.x, g.y);
      ctx.rotate(g.angle);
      ctx.scale(g.scale * (0.9 + t * 0.16), g.scale * (0.85 + t * 0.15));
      ctx.globalAlpha = t * 0.48;
      ctx.globalCompositeOperation = 'lighter';

      // Cloaked ghost silhouette
      ctx.fillStyle = g.color;
      ctx.beginPath();
      ctx.moveTo(-22, -10);
      ctx.lineTo(14, 0);
      ctx.lineTo(-22, 10);
      ctx.lineTo(-14, 0);
      ctx.closePath();
      ctx.fill();

      ctx.beginPath();
      ctx.arc(0, 0, 12, 0, Math.PI * 2);
      ctx.fillStyle = PALETTE.ivory;
      ctx.globalAlpha = t * 0.25;
      ctx.fill();

      ctx.restore();
    }
  }

  private drawShockwaveRing(ctx: CanvasRenderingContext2D, r: ShockwaveRing): void {
    const progress = clamp(r.age / r.life, 0, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    const radius = r.startRadius + (r.endRadius - r.startRadius) * eased;
    const alpha = 1 - progress;

    ctx.save();
    if (r.fillAlpha > 0) {
      ctx.globalAlpha = r.fillAlpha * alpha;
      ctx.fillStyle = r.color;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * 0.9;
    ctx.strokeStyle = r.color;
    ctx.lineWidth = Math.max(1, r.lineWidth * (1 - progress * 0.65));
    ctx.beginPath();
    ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
    ctx.stroke();

    // Inner bright ivory highlight ring
    ctx.globalAlpha = alpha * 0.45;
    ctx.strokeStyle = PALETTE.ivory;
    ctx.lineWidth = Math.max(0.8, r.lineWidth * 0.35 * (1 - progress * 0.5));
    ctx.beginPath();
    ctx.arc(r.x, r.y, Math.max(1, radius - 2), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  public renderOverEntityLayer(ctx: CanvasRenderingContext2D): void {
    // Upper shockwave rings
    for (let i = 0; i < this.rings.length; i++) {
      const r = this.rings[i];
      if (r.overEntities) this.drawShockwaveRing(ctx, r);
    }

    // Particles
    for (let i = 0; i < MAX_PARTICLES; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      const t = clamp(1 - p.age / p.life, 0, 1);

      ctx.save();
      if (p.glow) ctx.globalCompositeOperation = 'lighter';

      if (p.kind === 'spark') {
        const speed = Math.hypot(p.vx, p.vy);
        const angle = speed > 5 ? Math.atan2(p.vy, p.vx) : p.rotation;
        const len = Math.max(p.size * 2, Math.min(p.length, speed * 0.048));
        ctx.translate(p.x, p.y);
        ctx.rotate(angle);
        ctx.globalAlpha = t;
        ctx.strokeStyle = p.color;
        ctx.lineWidth = p.size * (0.45 + t * 0.65);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(-len, 0);
        ctx.lineTo(len * 0.35, 0);
        ctx.stroke();

        ctx.strokeStyle = p.coreColor;
        ctx.lineWidth = Math.max(1, p.size * 0.42 * t);
        ctx.beginPath();
        ctx.moveTo(-len * 0.45, 0);
        ctx.lineTo(len * 0.35, 0);
        ctx.stroke();
      } else if (p.kind === 'shard') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = t * 0.95;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.moveTo(p.size * 1.4, 0);
        ctx.lineTo(-p.size * 0.6, p.size * 0.65);
        ctx.lineTo(-p.size * 1.1, 0);
        ctx.lineTo(-p.size * 0.6, -p.size * 0.65);
        ctx.closePath();
        ctx.fill();

        ctx.strokeStyle = p.coreColor;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (p.kind === 'rock') {
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rotation);
        ctx.globalAlpha = t;
        ctx.fillStyle = p.color;
        const s = p.size * (0.6 + t * 0.4);
        ctx.beginPath();
        ctx.moveTo(-s, -s * 0.6);
        ctx.lineTo(s * 0.4, -s);
        ctx.lineTo(s, s * 0.3);
        ctx.lineTo(-s * 0.3, s);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = p.coreColor;
        ctx.lineWidth = 1;
        ctx.stroke();
      } else if (p.kind === 'smoke') {
        const radius = p.size * (1.7 - t * 0.7);
        ctx.globalAlpha = t * 0.42;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // ember / blood
        ctx.globalAlpha = t;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + t * 0.6), 0, Math.PI * 2);
        ctx.fill();
        if (p.glow) {
          ctx.fillStyle = p.coreColor;
          ctx.globalAlpha = t * 0.7;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 0.45 * t, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }

    // Jagged Lightning Bolts
    if (this.bolts.length > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (let i = 0; i < this.bolts.length; i++) {
        const b = this.bolts[i];
        const t = clamp(1 - b.age / b.life, 0, 1);

        // Outer glow stroke
        ctx.globalAlpha = t * 0.55;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width * 3.1 * t;
        this.strokePolyline(ctx, b.points);

        // Mid bolt
        ctx.globalAlpha = t * 0.95;
        ctx.strokeStyle = b.color;
        ctx.lineWidth = b.width * 1.35 * t;
        this.strokePolyline(ctx, b.points);

        // White-hot core
        ctx.globalAlpha = t;
        ctx.strokeStyle = b.coreColor;
        ctx.lineWidth = Math.max(1, b.width * 0.52 * t);
        this.strokePolyline(ctx, b.points);

        // Sub-branches
        for (let k = 0; k < b.branches.length; k++) {
          ctx.globalAlpha = t * 0.75;
          ctx.strokeStyle = b.color;
          ctx.lineWidth = Math.max(1, b.width * 0.65 * t);
          this.strokePolyline(ctx, b.branches[k]);
        }
      }
      ctx.restore();
    }

    // Crisp floating combat text
    if (this.floatingTexts.length > 0) {
      ctx.save();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const fontMult = this.mobileMode ? 1.2 : 1;
      const strokeMult = this.mobileMode ? 1.18 : 1;
      for (let i = 0; i < this.floatingTexts.length; i++) {
        const f = this.floatingTexts[i];
        const progress = clamp(f.age / f.life, 0, 1);
        const popT = clamp(f.age / 0.11, 0, 1);
        const scale =
          popT < 1 ? 0.6 + (f.popScale - 0.6) * Math.sin(popT * Math.PI * 0.5) : 1 + (f.popScale - 1) * Math.max(0, 1 - (f.age - 0.11) * 5.5);
        const alpha = progress > 0.68 ? 1 - (progress - 0.68) / 0.32 : 1;
        const fontSize = this.mobileMode ? Math.round(f.size * fontMult) : f.size;

        ctx.save();
        ctx.translate(f.x, f.y);
        ctx.scale(scale, scale);
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.font = `900 ${fontSize}px "Cinzel", "Noto Sans SC", system-ui, sans-serif`;
        ctx.lineJoin = 'round';
        ctx.lineWidth = (f.isCallout ? 5 : 3.6) * strokeMult;
        ctx.strokeStyle = f.strokeColor;
        ctx.strokeText(f.text, 0, 0);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, 0, 0);
        ctx.restore();
      }
      ctx.restore();
    }
  }

  private strokePolyline(ctx: CanvasRenderingContext2D, pts: Vec2[]): void {
    if (pts.length < 2) return;
    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
    ctx.stroke();
  }

  /**
   * Soft low-contrast ground mist wisps hugging outer stone walls & abyssal perimeter.
   * Deliberately leaves the central battle pit crystal-clear for combat readability.
   */
  public renderPerimeterMist(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    const time = snapshot.elapsedTime;
    const count = this.mobileMode ? 8 : this.mistWisps.length;
    const speedScale = this.reducedMotion ? 0.18 : 1;

    // Strictly zero purple/violet: Act 1 warm charcoal ash, Act 2 cool dark slate-teal, Act 3 deep crimson obsidian
    const coreRgb =
      snapshot.act === 2
        ? '14, 26, 32'
        : snapshot.act === 3
          ? '32, 12, 15'
          : '34, 24, 20';
    const edgeRgb =
      snapshot.act === 2
        ? '0, 145, 175'
        : snapshot.act === 3
          ? '128, 18, 34'
          : '112, 46, 20';

    ctx.save();
    for (let i = 0; i < count; i++) {
      const w = this.mistWisps[i];
      const drift = Math.sin(time * 0.28 * speedScale + w.phase) * 24;
      const breath = 0.85 + 0.15 * Math.sin(time * 0.55 * speedScale + w.phase * 1.7);
      const cx =
        w.edge === 'top' || w.edge === 'bottom'
          ? w.x + drift * (w.speed >= 0 ? 1 : -1)
          : w.x + Math.cos(time * 0.22 * speedScale + w.phase) * 6;
      const cy =
        w.edge === 'left' || w.edge === 'right'
          ? w.y + drift * (w.speed >= 0 ? 1 : -1)
          : w.y + Math.sin(time * 0.24 * speedScale + w.phase) * 4;

      const r = Math.max(w.rx, w.ry);
      ctx.save();
      ctx.translate(cx, cy);
      ctx.scale(w.rx / r, w.ry / r);
      const grad = ctx.createRadialGradient(0, 0, r * 0.08, 0, 0, r);
      const a = w.alpha * breath;
      grad.addColorStop(0, `rgba(${coreRgb}, ${a})`);
      grad.addColorStop(0.55, `rgba(${edgeRgb}, ${a * 0.34})`);
      grad.addColorStop(1, `rgba(${coreRgb}, 0)`);
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.restore();
  }

  /**
   * Pooled illuminated dust motes & slow drifting embers (48 desktop / 28 mobile)
   * that brighten noticeably as they drift through volumetric light shafts or near braziers.
   */
  public renderDustMotes(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    shafts: VolumetricShaft[],
  ): void {
    const count = this.mobileMode ? 28 : MAX_DUST_MOTES;
    const time = snapshot.elapsedTime;
    const braziers = snapshot.arena.braziers;
    const actGlowColor =
      snapshot.act === 2
        ? PALETTE.frost
        : snapshot.act === 3
          ? PALETTE.crimsonBright
          : PALETTE.emberHot;
    const actWarmColor =
      snapshot.act === 2
        ? PALETTE.volt
        : snapshot.act === 3
          ? PALETTE.gold
          : PALETTE.gold;

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    for (let i = 0; i < count; i++) {
      const m = this.dustMotes[i];
      let lit = 0.14 + snapshot.eclipseIntensity * 0.25;

      // Test illumination inside each slanted volumetric skylight shaft
      for (let s = 0; s < shafts.length; s++) {
        const sh = shafts[s];
        const dx = sh.botX - sh.topX;
        const dy = sh.botY - sh.topY;
        const lenSq = dx * dx + dy * dy;
        if (lenSq < 1) continue;
        const t = ((m.x - sh.topX) * dx + (m.y - sh.topY) * dy) / lenSq;
        if (t < 0 || t > 1) continue;
        const px = sh.topX + dx * t;
        const py = sh.topY + dy * t;
        const dist = Math.hypot(m.x - px, m.y - py);
        const w = sh.halfWidth * (0.85 + t * 0.35);
        if (dist < w) {
          const factor = (1 - dist / w) * (1 - Math.abs(t - 0.45) * 0.85);
          lit = Math.max(lit, 0.2 + factor * 0.82);
        }
      }

      // Test proximity to flickering wall braziers
      for (let b = 0; b < braziers.length; b++) {
        const br = braziers[b];
        const d = Math.hypot(m.x - br.x, m.y - br.y);
        const r = br.radius * 1.05;
        if (d < r) {
          const prox = 1 - d / r;
          lit = Math.max(lit, 0.22 + prox * prox * 0.86);
        }
      }

      const twinkle = 0.72 + 0.28 * Math.sin(time * (2.6 + m.driftFreq) + m.phase);
      const alpha = clamp(lit * twinkle * 0.82, 0.08, 0.88);
      const size = m.baseSize * (0.85 + lit * 0.42);
      const color = m.warmBias > 0.48 ? actWarmColor : actGlowColor;

      // Soft outer illumination halo when lit inside a light shaft or near a brazier
      if (lit > 0.32) {
        ctx.globalAlpha = alpha * 0.24;
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(m.x, m.y, size * 2.8, 0, Math.PI * 2);
        ctx.fill();
      }

      // Crisp luminous dust core
      ctx.globalAlpha = alpha;
      ctx.fillStyle = lit > 0.56 ? PALETTE.ivory : color;
      ctx.beginPath();
      ctx.arc(m.x, m.y, size, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  /**
   * Momentary 3A Cinematic Focus / Shallow-DOF Pass.
   * ONLY renders during peak moments (perfect_dodge ~0.32s, parry ~0.18s, boss_phase / boss entrance ~0.55s).
   * Zero expensive ctx.filter blur — uses fast layered peripheral radial softening, crisp focal spotlight,
   * golden/cyan focal ring, subtle peripheral bokeh discs, and sleek horizontal anamorphic lens glint at 60fps.
   */
  private renderCinematicDof(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void {
    const burst = this.dofBurst;
    if (!burst) return;

    const progress = clamp(burst.age / Math.max(0.001, burst.life), 0, 1);
    const rampIn = clamp(progress / 0.16, 0, 1);
    const fadeOut = 1 - Math.pow(clamp((progress - 0.16) / 0.84, 0, 1), 1.65);
    const env = rampIn * fadeOut * burst.strength * (this.reducedMotion ? 0.52 : 1);
    if (env <= 0.01) return;

    const fx = clamp(burst.x, 40, width - 40);
    const fy = clamp(burst.y, 40, height - 40);

    ctx.save();

    // 1. Peripheral shallow-DOF radial edge softening centered on focal subject (keeps center 125px razor-sharp!)
    const maxDist = Math.hypot(
      Math.max(fx, width - fx),
      Math.max(fy, height - fy),
    );
    const dofGrad = ctx.createRadialGradient(
      fx,
      fy,
      burst.track === 'boss' ? 115 : 102,
      fx,
      fy,
      Math.max(360, maxDist * 0.98),
    );
    dofGrad.addColorStop(0, 'rgba(6, 4, 4, 0)');
    dofGrad.addColorStop(0.45, `rgba(8, 5, 5, ${0.11 * env})`);
    dofGrad.addColorStop(1, `rgba(5, 3, 4, ${0.36 * env})`);
    ctx.fillStyle = dofGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Subtle subject spotlight contrast lift so hero/boss pops against softened periphery
    ctx.globalCompositeOperation = 'lighter';
    const spotGrad = ctx.createRadialGradient(fx, fy, 8, fx, fy, 118);
    spotGrad.addColorStop(0, burst.accentColor);
    spotGrad.addColorStop(0.45, burst.primaryColor);
    spotGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.globalAlpha = 0.095 * env;
    ctx.fillStyle = spotGrad;
    ctx.beginPath();
    ctx.arc(fx, fy, 118, 0, Math.PI * 2);
    ctx.fill();

    // 3. Crisp contracting golden/cyan cinematic focal ring around subject
    const ringBase = burst.track === 'boss' ? 66 : 46;
    const ringR = ringBase + (1 - rampIn) * 34 + progress * 10;
    ctx.globalAlpha = 0.62 * env;
    ctx.strokeStyle = burst.primaryColor;
    ctx.lineWidth = burst.track === 'boss' ? 2.4 : 2.0;
    ctx.beginPath();
    ctx.arc(fx, fy, ringR, 0, Math.PI * 2);
    ctx.stroke();

    // Secondary delicate broken aperture ring
    ctx.globalAlpha = 0.42 * env;
    ctx.strokeStyle = burst.accentColor;
    ctx.lineWidth = 1.25;
    ctx.setLineDash([12, 16]);
    ctx.beginPath();
    ctx.arc(fx, fy, ringR + 8, progress * 1.4, progress * 1.4 + Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    // 4. Sleek horizontal anamorphic lens flare streak across focal peak
    if (!this.reducedMotion) {
      const flareHalfW = (burst.track === 'boss' ? 220 : 165) * (0.65 + 0.35 * rampIn);
      const flareGrad = ctx.createLinearGradient(fx - flareHalfW, fy, fx + flareHalfW, fy);
      flareGrad.addColorStop(0, 'rgba(244, 237, 226, 0)');
      flareGrad.addColorStop(0.32, burst.primaryColor);
      flareGrad.addColorStop(0.5, PALETTE.ivory);
      flareGrad.addColorStop(0.68, burst.primaryColor);
      flareGrad.addColorStop(1, 'rgba(244, 237, 226, 0)');
      ctx.globalAlpha = 0.44 * env * (1 - progress * 0.45);
      ctx.fillStyle = flareGrad;
      ctx.fillRect(fx - flareHalfW, fy - 1.6, flareHalfW * 2, 3.2);
    }

    // 5. Soft peripheral optical lens bokeh discs (fast additive circles, zero blur filter)
    if (!this.reducedMotion && !this.mobileMode) {
      const bokehSpecs = [
        { ox: -0.36, oy: -0.32, r: 34 },
        { ox: 0.38, oy: -0.28, r: 26 },
        { ox: -0.34, oy: 0.35, r: 28 },
        { ox: 0.36, oy: 0.33, r: 36 },
      ];
      for (let i = 0; i < bokehSpecs.length; i++) {
        const bk = bokehSpecs[i];
        const bx = width * 0.5 + bk.ox * width;
        const by = height * 0.5 + bk.oy * height;
        ctx.globalAlpha = 0.055 * env;
        ctx.fillStyle = i % 2 === 0 ? burst.primaryColor : burst.accentColor;
        ctx.beginPath();
        ctx.arc(bx, by, bk.r, 0, Math.PI * 2);
        ctx.fill();

        ctx.globalAlpha = 0.1 * env;
        ctx.strokeStyle = burst.accentColor;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  public renderScreenOverlay(
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    snapshot: RenderSnapshot,
  ): void {
    // 1. Bloodmoon Eclipse atmospheric overlay (Final Boss Phase 2+)
    if (snapshot.eclipseIntensity > 0.01) {
      const intensity = clamp(snapshot.eclipseIntensity, 0, 1);
      const pulse = 0.88 + 0.12 * Math.sin(snapshot.elapsedTime * 3.4);

      ctx.save();
      // Deep crimson peripheral eclipse shroud
      const vig = ctx.createRadialGradient(
        width * 0.5,
        height * 0.45,
        height * 0.24,
        width * 0.5,
        height * 0.5,
        width * 0.66,
      );
      vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
      vig.addColorStop(0.6, `rgba(90, 8, 18, ${0.18 * intensity * pulse})`);
      vig.addColorStop(1, `rgba(184, 20, 44, ${0.42 * intensity * pulse})`);
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, width, height);

      // Eclipsed Bloodmoon celestial corona projected subtly over the upper arena
      const moonX = width * 0.5;
      const moonY = 128;
      const moonR = 54 + 6 * pulse;
      ctx.globalCompositeOperation = 'lighter';
      const corona = ctx.createRadialGradient(moonX, moonY, moonR * 0.72, moonX, moonY, moonR * 2.4);
      corona.addColorStop(0, `rgba(255, 42, 75, ${0.34 * intensity})`);
      corona.addColorStop(0.45, `rgba(255, 176, 32, ${0.14 * intensity})`);
      corona.addColorStop(1, 'rgba(255, 42, 75, 0)');
      ctx.fillStyle = corona;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 2.4, 0, Math.PI * 2);
      ctx.fill();

      ctx.globalCompositeOperation = 'source-over';
      ctx.globalAlpha = 0.26 * intensity;
      ctx.fillStyle = '#0B0708';
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 0.85, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = PALETTE.crimson;
      ctx.lineWidth = 2.4;
      ctx.globalAlpha = 0.52 * intensity * pulse;
      ctx.beginPath();
      ctx.arc(moonX, moonY, moonR * 0.88, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 2. Perfect Dodge Bullet-Time Glacial Edge Vignette
    if (snapshot.bulletTimeTimer > 0.01) {
      const bt = clamp(snapshot.bulletTimeTimer / 0.8, 0, 1);
      ctx.save();
      const grad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        height * 0.3,
        width * 0.5,
        height * 0.5,
        width * 0.62,
      );
      grad.addColorStop(0, 'rgba(0, 229, 255, 0)');
      grad.addColorStop(0.75, `rgba(0, 229, 255, ${0.12 * bt})`);
      grad.addColorStop(1, `rgba(125, 249, 255, ${0.32 * bt})`);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // 2.25. Low-HP Deep Crimson Heartbeat Vignette (respects prefers-reduced-motion)
    if (
      snapshot.phase === 'playing' &&
      snapshot.player.alive &&
      snapshot.player.maxHp > 0 &&
      snapshot.player.hp / snapshot.player.maxHp <= 0.28
    ) {
      const hpRatio = clamp(snapshot.player.hp / snapshot.player.maxHp, 0, 0.28);
      const severity = clamp(0.38 + ((0.28 - hpRatio) / 0.28) * 0.62, 0.38, 1);
      let beat = 0.56;
      if (!this.reducedMotion) {
        const cycle = (snapshot.elapsedTime * 1.15) % 1;
        const lub = Math.exp(-Math.pow((cycle - 0.14) / 0.08, 2));
        const dub = 0.65 * Math.exp(-Math.pow((cycle - 0.34) / 0.09, 2));
        beat = 0.36 + 0.64 * Math.min(1, lub + dub);
      }
      const strength = severity * beat;

      ctx.save();
      const lowGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        height * 0.34,
        width * 0.5,
        height * 0.5,
        width * 0.64,
      );
      lowGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
      lowGrad.addColorStop(0.68, `rgba(107, 13, 28, ${0.14 * strength})`);
      lowGrad.addColorStop(1, `rgba(184, 20, 44, ${0.4 * strength})`);
      ctx.fillStyle = lowGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }

    // 2.5. Momentary 3A Cinematic Focus / Shallow-DOF Pass (parry / perfect_dodge / boss_phase / boss intro)
    this.renderCinematicDof(ctx, width, height);

    // 3. Impact & Parry Flashes
    for (let i = 0; i < this.flashes.length; i++) {
      const fl = this.flashes[i];
      const t = clamp(1 - fl.age / fl.life, 0, 1);
      ctx.save();

      if (fl.mode === 'parry_invert') {
        // Dramatic high-contrast Sekiro parry ring + bright gold sheen
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fl.alpha * t;
        const grad = ctx.createRadialGradient(
          snapshot.player.x,
          snapshot.player.y,
          12,
          snapshot.player.x,
          snapshot.player.y,
          width * 0.55,
        );
        grad.addColorStop(0, PALETTE.ivory);
        grad.addColorStop(0.22, PALETTE.gold);
        grad.addColorStop(0.7, 'rgba(255, 42, 75, 0.2)');
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      } else if (fl.mode === 'radial_edge') {
        ctx.globalAlpha = fl.alpha * t;
        const grad = ctx.createRadialGradient(
          width * 0.5,
          height * 0.5,
          height * 0.22,
          width * 0.5,
          height * 0.5,
          width * 0.65,
        );
        grad.addColorStop(0, 'rgba(0,0,0,0)');
        grad.addColorStop(1, fl.color);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, width, height);
      } else {
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = fl.alpha * t;
        ctx.fillStyle = fl.color;
        ctx.fillRect(0, 0, width, height);
      }

      ctx.restore();
    }

    // 4. Smooth 240ms Obsidian-Gold Portal Threshold Fade-In on door_enter
    if (this.roomTransitionTimer > 0.001) {
      const t = clamp(this.roomTransitionTimer / this.roomTransitionDuration, 0, 1);
      const ease = t * t;
      ctx.save();

      // Deep obsidian veil smoothly opening into the newly entered chamber
      ctx.fillStyle = `rgba(11, 8, 8, ${0.86 * ease})`;
      ctx.fillRect(0, 0, width, height);

      // Warm gilded portal threshold shimmer
      const openR = this.reducedMotion
        ? width * 0.45
        : width * (0.14 + (1 - t) * 0.62);
      ctx.globalCompositeOperation = 'lighter';
      const goldGrad = ctx.createRadialGradient(
        width * 0.5,
        height * 0.48,
        Math.max(8, openR * 0.45),
        width * 0.5,
        height * 0.48,
        Math.max(60, openR),
      );
      goldGrad.addColorStop(0, `rgba(255, 212, 102, ${0.14 * t})`);
      goldGrad.addColorStop(0.55, `rgba(255, 176, 32, ${0.24 * t})`);
      goldGrad.addColorStop(1, 'rgba(255, 176, 32, 0)');
      ctx.fillStyle = goldGrad;
      ctx.fillRect(0, 0, width, height);
      ctx.restore();
    }
  }
}
