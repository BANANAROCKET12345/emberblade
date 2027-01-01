import { drawIcon } from '../ui/icons';
import {
  ARENA_HEIGHT,
  ARENA_WIDTH,
  ArenaLayoutDef,
  BrazierLight,
  CombatEvent,
  GameSettings,
  HazardZone,
  PALETTE,
  PillarObstacle,
  PlayerState,
  PortalDoor,
  Projectile,
  RenderSnapshot,
  Vec2,
} from '../types';
import {
  AutoAimTarget,
  drawAutoAimReticle,
  drawBoss,
  drawDesktopCrosshair,
  drawEnemy,
  drawPickup,
  drawPlayer,
  drawProjectile,
  drawSlashArc,
} from './sprites';
import { VfxManager, VolumetricShaft } from './vfx';

import type { GameRenderer } from './gameRenderer';

export type { AutoAimTarget } from './sprites';

interface ArenaPuddle {
  x: number;
  y: number;
  rx: number;
  ry: number;
  points: Vec2[];
  path: Path2D | null;
  nearestBrazierAngle: number;
  nearestBrazierColor: string;
  phase: number;
}

interface WaterRipple {
  active: boolean;
  puddleIndex: number;
  x: number;
  y: number;
  age: number;
  life: number;
  maxRadius: number;
  strength: number;
  color: string;
}

const MAX_WATER_RIPPLES = 32;

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function hash2d(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

function hashString(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function hexToRgbTuple(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [255, 176, 32];
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function buildOrganicLoop(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  seed: number,
  lobes = 14,
): Vec2[] {
  const pts: Vec2[] = [];
  for (let i = 0; i < lobes; i++) {
    const a = (i / lobes) * Math.PI * 2;
    const n1 = Math.sin(a * 2 + seed * 6.28) * 0.14;
    const n2 = Math.cos(a * 3 - seed * 11.4) * 0.09;
    const n3 = (hash2d(i + Math.round(seed * 97), Math.round(cx + cy)) - 0.5) * 0.08;
    const rScale = 0.88 + n1 + n2 + n3;
    pts.push({
      x: cx + Math.cos(a) * rx * rScale,
      y: cy + Math.sin(a) * ry * rScale,
    });
  }
  return pts;
}

function traceSmoothClosedLoop(ctx: CanvasRenderingContext2D | Path2D, pts: Vec2[]): void {
  const len = pts.length;
  if (len < 3) return;
  const startMidX = (pts[len - 1].x + pts[0].x) * 0.5;
  const startMidY = (pts[len - 1].y + pts[0].y) * 0.5;
  ctx.moveTo(startMidX, startMidY);
  for (let i = 0; i < len; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % len];
    const midX = (curr.x + next.x) * 0.5;
    const midY = (curr.y + next.y) * 0.5;
    ctx.quadraticCurveTo(curr.x, curr.y, midX, midY);
  }
  ctx.closePath();
}

export class ArenaRenderer implements GameRenderer {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private vfx: VfxManager;

  // Responsive viewport transform (maps canonical 960x600 into canvas CSS pixels)
  private cssWidth = ARENA_WIDTH;
  private cssHeight = ARENA_HEIGHT;
  private dpr = 1;
  private scale = 1;
  private offsetX = 0;
  private offsetY = 0;

  // Cached static dungeon PBR basalt floor + wall masonry per (layout.id, layout.act, isBossArena)
  private staticBackdrop: HTMLCanvasElement | null = null;
  private staticBackdropKey = '';
  private cachedPuddles: ArenaPuddle[] = [];
  private cachedPuddlesKey = '';

  // Live pooled water ripples for puddle disturbances
  private ripples: WaterRipple[];
  private rippleCursor = 0;
  private playerRippleCooldown = 0;
  private enemyRippleCooldowns = new Map<number, number>();
  private lastPlayerPos: Vec2 | null = null;

  // Smooth fade for diegetic ground-chalk control hints in Room 1
  private hintAlpha = 1;
  private showHints = true;

  // Mobile/touch readability, reduced-motion preference & auto-aim reticle state
  private mobileMode = false;
  private reducedMotion = false;
  private reducedMotionMql: MediaQueryList | null = null;
  private reducedMotionHandler: ((ev: MediaQueryListEvent) => void) | null = null;
  private autoAimTarget: AutoAimTarget | null = null;

  // Desktop tactical aim crosshair, hit-confirm pulse & smooth under-hero dash pip fade
  private pointerArenaPos: Vec2 | null = null;
  private hitConfirmTimer = 0;
  private hitConfirmDuration = 0.18;
  private hitConfirmKind: 'hit' | 'crit' | 'parry' = 'hit';
  private dashIndicatorAlpha = 0;

  // Resize observer
  private resizeObserver: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('ArenaRenderer: Unable to acquire 2D canvas context');
    }
    this.ctx = ctx;
    this.vfx = new VfxManager();
    this.ripples = Array.from({ length: MAX_WATER_RIPPLES }, () => ({
      active: false,
      puddleIndex: 0,
      x: 0,
      y: 0,
      age: 0,
      life: 0.7,
      maxRadius: 30,
      strength: 0.6,
      color: PALETTE.ivory,
    }));

    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      const mql = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.reducedMotion = mql.matches;
      this.vfx.setReducedMotion(this.reducedMotion);
      this.reducedMotionMql = mql;
      this.reducedMotionHandler = (ev: MediaQueryListEvent) => {
        this.reducedMotion = ev.matches;
        this.vfx.setReducedMotion(ev.matches);
      };
      if (typeof mql.addEventListener === 'function') {
        mql.addEventListener('change', this.reducedMotionHandler);
      }
    }

    this.resize();

    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(canvas);
    }
  }

  public resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    const cssW = Math.max(1, Math.round(rect.width || this.canvas.clientWidth || ARENA_WIDTH));
    const cssH = Math.max(1, Math.round(rect.height || this.canvas.clientHeight || ARENA_HEIGHT));
    const dpr = Math.min(2, window.devicePixelRatio || 1);

    this.cssWidth = cssW;
    this.cssHeight = cssH;
    this.dpr = dpr;

    const targetW = Math.max(1, Math.round(cssW * dpr));
    const targetH = Math.max(1, Math.round(cssH * dpr));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }

    // Fit 960x600 cleanly with maximum arena presence
    const scaleX = cssW / ARENA_WIDTH;
    const scaleY = cssH / ARENA_HEIGHT;
    this.scale = Math.min(scaleX, scaleY);
    this.offsetX = (cssW - ARENA_WIDTH * this.scale) * 0.5;
    this.offsetY = (cssH - ARENA_HEIGHT * this.scale) * 0.5;
  }

  /**
   * Razor-accurate mapping from browser client coordinates to canonical 960x600 arena space.
   */
  public clientToArena(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    const localX = clientX - rect.left;
    const localY = clientY - rect.top;
    const safeScale = this.scale > 0.0001 ? this.scale : 1;
    return {
      x: clamp((localX - this.offsetX) / safeScale, 0, ARENA_WIDTH),
      y: clamp((localY - this.offsetY) / safeScale, 0, ARENA_HEIGHT),
    };
  }

  public setSettings(settings: Partial<GameSettings>): void {
    this.vfx.applySettings(settings);
    if (typeof settings.showHints === 'boolean') {
      this.showHints = settings.showHints;
      if (!this.showHints) {
        this.hintAlpha = 0;
      }
    }
  }

  public setMobileMode(enabled: boolean): void {
    this.mobileMode = enabled;
    this.vfx.setMobileMode(enabled);
  }

  public setAutoAimTarget(
    target: { x: number; y: number; kind: 'enemy' | 'projectile' } | null,
  ): void {
    this.autoAimTarget = target;
  }

  public setPointerArenaPos(pos: Vec2 | null): void {
    this.pointerArenaPos = pos ? { x: pos.x, y: pos.y } : null;
  }

  public ingestEvents(events: CombatEvent[], snapshot?: RenderSnapshot): void {
    this.vfx.ingestEvents(events, snapshot);

    if (snapshot) {
      this.ensureArenaPuddles(snapshot.arena);
    }

    // Trigger dramatic water ripples & desktop crosshair hit-confirm ticks
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'parry') {
        this.hitConfirmKind = 'parry';
        this.hitConfirmDuration = 0.28;
        this.hitConfirmTimer = 0.28;
      } else if (ev.type === 'crit') {
        if (this.hitConfirmTimer <= 0 || this.hitConfirmKind !== 'parry') {
          this.hitConfirmKind = 'crit';
          this.hitConfirmDuration = 0.24;
          this.hitConfirmTimer = 0.24;
        }
      } else if (ev.type === 'hit') {
        if (this.hitConfirmTimer <= 0 || this.hitConfirmKind === 'hit') {
          this.hitConfirmKind = 'hit';
          this.hitConfirmDuration = 0.18;
          this.hitConfirmTimer = 0.18;
        }
      } else if (ev.type === 'dash') {
        this.trySpawnPuddleRipple(ev.x, ev.y, 44, 0.78, ev.color || PALETTE.ivory, 2);
      } else if (ev.type === 'burrow_dive') {
        this.trySpawnPuddleRipple(ev.x, ev.y, 58, 0.9, PALETTE.emberHot, 2);
      } else if (ev.type === 'burrow_erupt') {
        this.trySpawnPuddleRipple(ev.x, ev.y, Math.min(82, ev.radius * 0.72), 1.0, ev.color || PALETTE.gold, 3);
      } else if (ev.type === 'explosion') {
        this.trySpawnPuddleRipple(ev.x, ev.y, Math.min(72, ev.radius * 0.65), 0.9, ev.color || PALETTE.ember, 2);
      } else if (ev.type === 'enemy_die') {
        this.trySpawnPuddleRipple(ev.x, ev.y, ev.isBoss ? 78 : 42, 0.72, ev.color || PALETTE.crimson, 2);
      }
    }
  }

  public resetEffects(): void {
    this.vfx.reset();
    this.hintAlpha = this.showHints ? 1 : 0;
    this.autoAimTarget = null;
    this.pointerArenaPos = null;
    this.hitConfirmTimer = 0;
    this.dashIndicatorAlpha = 0;
    this.lastPlayerPos = null;
    this.playerRippleCooldown = 0;
    this.enemyRippleCooldowns.clear();
    for (let i = 0; i < this.ripples.length; i++) {
      this.ripples[i].active = false;
    }
  }

  public destroy(): void {
    if (this.resizeObserver) {
      this.resizeObserver.disconnect();
      this.resizeObserver = null;
    }
    if (this.reducedMotionMql && this.reducedMotionHandler && typeof this.reducedMotionMql.removeEventListener === 'function') {
      this.reducedMotionMql.removeEventListener('change', this.reducedMotionHandler);
    }
    this.reducedMotionMql = null;
    this.reducedMotionHandler = null;
    this.staticBackdrop = null;
  }

  private findNearestBrazier(
    x: number,
    y: number,
    braziers: BrazierLight[],
  ): { dx: number; dy: number; dist: number; color: string } {
    let bestDist = Infinity;
    let bestDx = -0.5;
    let bestDy = -0.86;
    let bestColor: string = PALETTE.gold;
    for (let i = 0; i < braziers.length; i++) {
      const b = braziers[i];
      const dx = b.x - x;
      const dy = b.y - y;
      const d = Math.hypot(dx, dy);
      if (d < bestDist) {
        bestDist = d;
        bestDx = dx;
        bestDy = dy;
        bestColor = b.color;
      }
    }
    return { dx: bestDx, dy: bestDy, dist: bestDist, color: bestColor };
  }

  private ensureArenaPuddles(arena: ArenaLayoutDef): ArenaPuddle[] {
    const key = `${arena.id}:${arena.act}:${arena.isBossArena ? 1 : 0}`;
    if (this.cachedPuddlesKey === key && this.cachedPuddles.length > 0) {
      return this.cachedPuddles;
    }

    // Artfully placed shallow blood-water / dark-mirror puddles per arena layout
    // (positioned beneath Twin Portal Doors & open lanes, strictly clear of pillar footprints)
    let specs: Array<{ x: number; y: number; rx: number; ry: number }>;
    if (arena.id === 'crypt_twin_pillars') {
      specs = [
        { x: 278, y: 152, rx: 78, ry: 34 },
        { x: 682, y: 154, rx: 76, ry: 33 },
        { x: 218, y: 444, rx: 68, ry: 28 },
      ];
    } else if (arena.id === 'sanctum_four_pillars') {
      specs = [
        { x: 480, y: 146, rx: 88, ry: 33 },
        { x: 136, y: 304, rx: 50, ry: 36 },
        { x: 824, y: 304, rx: 50, ry: 36 },
      ];
    } else if (arena.id === 'altar_crucible') {
      specs = [
        { x: 280, y: 150, rx: 74, ry: 32 },
        { x: 680, y: 150, rx: 74, ry: 32 },
        { x: 744, y: 444, rx: 66, ry: 28 },
      ];
    } else if (arena.id === 'boss_colosseum') {
      specs = [
        { x: 282, y: 152, rx: 82, ry: 35 },
        { x: 678, y: 152, rx: 82, ry: 35 },
        { x: 480, y: 442, rx: 86, ry: 30 },
      ];
    } else {
      specs = [
        { x: 280, y: 154, rx: 74, ry: 32 },
        { x: 680, y: 154, rx: 74, ry: 32 },
      ];
    }

    const seedBase = hashString(key);
    const puddles: ArenaPuddle[] = [];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const pts = buildOrganicLoop(s.x, s.y, s.rx, s.ry, seedBase + i * 0.37, 14);
      let path: Path2D | null = null;
      if (typeof Path2D !== 'undefined') {
        path = new Path2D();
        traceSmoothClosedLoop(path, pts);
      }
      const near = this.findNearestBrazier(s.x, s.y, arena.braziers);
      puddles.push({
        x: s.x,
        y: s.y,
        rx: s.rx,
        ry: s.ry,
        points: pts,
        path,
        nearestBrazierAngle: Math.atan2(near.dy, near.dx),
        nearestBrazierColor: near.color,
        phase: i * 2.15 + seedBase * 5.0,
      });
    }

    this.cachedPuddles = puddles;
    this.cachedPuddlesKey = key;
    return puddles;
  }

  private ensureBackdropCache(arena: ArenaLayoutDef): HTMLCanvasElement {
    const key = `${arena.id}:${arena.act}:${arena.isBossArena ? 1 : 0}`;
    if (this.staticBackdrop && this.staticBackdropKey === key) {
      return this.staticBackdrop;
    }

    this.ensureArenaPuddles(arena);

    const off = document.createElement('canvas');
    off.width = ARENA_WIDTH;
    off.height = ARENA_HEIGHT;
    const bctx = off.getContext('2d');
    if (bctx) {
      this.bakeStaticDungeon(bctx, arena);
    }
    this.staticBackdrop = off;
    this.staticBackdropKey = key;
    return off;
  }

  private bakeStaticDungeon(ctx: CanvasRenderingContext2D, arena: ArenaLayoutDef): void {
    const W = arena.width;
    const H = arena.height;
    const wall = arena.wallThickness;
    const topWall = arena.topWallThickness;
    const puddles = this.ensureArenaPuddles(arena);

    // 1. Deep Obsidian Outer Surround
    ctx.fillStyle = PALETTE.basaltDeep;
    ctx.fillRect(0, 0, W, H);

    // 2. Act-Themed Basalt Floor Base
    ctx.fillStyle = arena.floorTone;
    ctx.fillRect(wall, topWall, W - wall * 2, H - topWall - wall);

    // 3. Handcrafted PBR Basalt Stone Tile Masonry (48x48 staggered slabs with directional micro-bevels, grain, scratches & chipped corners)
    const tileW = 48;
    const tileH = 48;
    const startX = wall;
    const startY = topWall;
    const endX = W - wall;
    const endY = H - wall;
    const cx = W * 0.5;
    const cy = (topWall + (H - wall)) * 0.5;
    const altarOuterR = arena.isBossArena ? 148 : 112;

    ctx.save();
    ctx.beginPath();
    ctx.rect(startX, startY, endX - startX, endY - startY);
    ctx.clip();

    for (let row = 0; row * tileH < endY - startY + tileH; row++) {
      const y = startY + row * tileH;
      const stagger = row % 2 === 1 ? tileW * 0.5 : 0;
      for (let col = -1; col * tileW < endX - startX + tileW; col++) {
        const x = startX + col * tileW + stagger;
        const tcx = x + tileW * 0.5;
        const tcy = y + tileH * 0.5;
        const h = hash2d(col + row * 17, row * 31 + arena.act * 13);
        const h2 = hash2d(col * 29 + 7, row * 19 + arena.act * 23);
        const h3 = hash2d(col * 43 + 3, row * 53 + arena.act * 7);

        // Compute directional normal-like light vector from nearest wall brazier
        const nearB = this.findNearestBrazier(tcx, tcy, arena.braziers);
        const invDist = 1 / Math.max(24, nearB.dist);
        const lx = nearB.dx * invDist;
        const ly = nearB.dy * invDist;
        const lightAtten = clamp(1 - nearB.dist / 360, 0.14, 1);
        const [brR, brG, brB] = hexToRgbTuple(nearB.color);

        // Check surface roughness variation: damp glossy zone near puddles & polished central altar ring
        let dampness = 0;
        for (let p = 0; p < puddles.length; p++) {
          const pd = puddles[p];
          const nx = (tcx - pd.x) / (pd.rx + 36);
          const ny = (tcy - pd.y) / (pd.ry + 30);
          const nd = Math.hypot(nx, ny);
          if (nd < 1.15) {
            dampness = Math.max(dampness, clamp(1.15 - nd, 0, 1));
          }
        }
        const altarDist = Math.hypot(tcx - cx, tcy - cy);
        if (Math.abs(altarDist - altarOuterR * 0.85) < 34) {
          dampness = Math.max(dampness, 0.42);
        }

        // Base basalt stone slab fill with subtle organic tonal variation
        ctx.fillStyle = h > 0.64 ? arena.floorAccent : h < 0.27 ? arena.floorTone : arena.tileTone;
        ctx.fillRect(x + 1.5, y + 1.5, tileW - 3, tileH - 3);

        // Roughness glaze: damp tiles have slightly deeper obsidian albedo & higher specular sheen
        if (dampness > 0.08) {
          ctx.fillStyle = `rgba(7, 5, 6, ${0.24 * dampness})`;
          ctx.fillRect(x + 1.5, y + 1.5, tileW - 3, tileH - 3);
        }

        // Subtle directional warm-brazier surface bounce gradient across tile face
        if (lightAtten > 0.22) {
          const tileGrad = ctx.createLinearGradient(
            tcx + lx * 24,
            tcy + ly * 24,
            tcx - lx * 24,
            tcy - ly * 24,
          );
          const bounceA = (0.045 + dampness * 0.055) * lightAtten;
          tileGrad.addColorStop(0, `rgba(${brR}, ${brG}, ${brB}, ${bounceA})`);
          tileGrad.addColorStop(1, 'rgba(5, 3, 3, 0.04)');
          ctx.fillStyle = tileGrad;
          ctx.fillRect(x + 2, y + 2, tileW - 4, tileH - 4);
        }

        // Procedural basalt micro-grain noise speckles (6–8 deterministic pitted flecks per tile)
        const speckleCount = 7;
        for (let s = 0; s < speckleCount; s++) {
          const sx = x + 4 + hash2d(col * 13 + s * 7, row * 11 + s * 19) * (tileW - 8);
          const sy = y + 4 + hash2d(col * 17 + s * 23, row * 29 + s * 5) * (tileH - 8);
          const isLightDust = s % 3 === 0;
          ctx.fillStyle = isLightDust
            ? `rgba(244, 237, 226, ${0.025 + dampness * 0.025})`
            : 'rgba(5, 3, 3, 0.34)';
          ctx.fillRect(sx, sy, isLightDust ? 1.4 : 2.0, isLightDust ? 1.4 : 1.6);
        }

        // Directional PBR micro-beveled stone edges catching brazier rim-light!
        // Top bevel catches light when brazier is above (ly < 0); bottom when below (ly > 0); same for left/right
        const topRim = clamp(-ly, 0, 1) * lightAtten;
        const botRim = clamp(ly, 0, 1) * lightAtten;
        const leftRim = clamp(-lx, 0, 1) * lightAtten;
        const rightRim = clamp(lx, 0, 1) * lightAtten;
        const rimBoost = 0.05 + dampness * 0.075;

        // Top edge bevel
        ctx.lineWidth = 1.25;
        ctx.strokeStyle =
          topRim > 0.12
            ? `rgba(${brR}, ${brG}, ${brB}, ${0.05 + topRim * (0.14 + rimBoost)})`
            : 'rgba(244, 237, 226, 0.028)';
        ctx.beginPath();
        ctx.moveTo(x + 2, y + 2);
        ctx.lineTo(x + tileW - 2, y + 2);
        ctx.stroke();

        // Left edge bevel
        ctx.strokeStyle =
          leftRim > 0.12
            ? `rgba(${brR}, ${brG}, ${brB}, ${0.045 + leftRim * (0.13 + rimBoost)})`
            : 'rgba(244, 237, 226, 0.022)';
        ctx.beginPath();
        ctx.moveTo(x + 2, y + 2);
        ctx.lineTo(x + 2, y + tileH - 2);
        ctx.stroke();

        // Bottom edge bevel (lit if brazier below, deep shadow recess otherwise)
        ctx.strokeStyle =
          botRim > 0.25
            ? `rgba(${brR}, ${brG}, ${brB}, ${botRim * (0.12 + rimBoost)})`
            : 'rgba(5, 3, 3, 0.48)';
        ctx.beginPath();
        ctx.moveTo(x + 2, y + tileH - 2);
        ctx.lineTo(x + tileW - 2, y + tileH - 2);
        ctx.stroke();

        // Right edge bevel
        ctx.strokeStyle =
          rightRim > 0.25
            ? `rgba(${brR}, ${brG}, ${brB}, ${rightRim * (0.12 + rimBoost)})`
            : 'rgba(5, 3, 3, 0.44)';
        ctx.beginPath();
        ctx.moveTo(x + tileW - 2, y + 2);
        ctx.lineTo(x + tileW - 2, y + tileH - 2);
        ctx.stroke();

        // Weathered dark mortar crevice outline
        ctx.strokeStyle = 'rgba(6, 4, 4, 0.66)';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(x + 0.8, y + 0.8, tileW - 1.6, tileH - 1.6);

        // Chipped basalt tile corners (~22% of slabs)
        if (h2 > 0.78) {
          const corner = Math.floor(h3 * 4) % 4;
          const chip = 5 + h * 4;
          const cx0 = corner === 1 || corner === 2 ? x + tileW - 1.5 : x + 1.5;
          const cy0 = corner === 2 || corner === 3 ? y + tileH - 1.5 : y + 1.5;
          const sx = corner === 1 || corner === 2 ? -1 : 1;
          const sy = corner === 2 || corner === 3 ? -1 : 1;
          ctx.fillStyle = 'rgba(7, 4, 4, 0.76)';
          ctx.beginPath();
          ctx.moveTo(cx0, cy0);
          ctx.lineTo(cx0 + sx * chip, cy0);
          ctx.lineTo(cx0, cy0 + sy * chip);
          ctx.closePath();
          ctx.fill();
          // Subtle chipped bevel catchlight
          ctx.strokeStyle = `rgba(${brR}, ${brG}, ${brB}, ${0.09 * lightAtten})`;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(cx0 + sx * chip, cy0);
          ctx.lineTo(cx0, cy0 + sy * chip);
          ctx.stroke();
        }

        // Fine hairline surface scratches & carved basalt fractures
        if (h > 0.78) {
          const sx1 = x + 7 + h2 * 14;
          const sy1 = y + 8 + h3 * 12;
          const sx2 = sx1 + 10 + h3 * 10;
          const sy2 = sy1 + 8 + h2 * 12;
          const sx3 = sx2 + (h - 0.5) * 14;
          const sy3 = sy2 + 5 + h * 6;
          ctx.strokeStyle = 'rgba(7, 4, 4, 0.65)';
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.moveTo(sx1, sy1);
          ctx.lineTo(sx2, sy2);
          ctx.lineTo(sx3, sy3);
          ctx.stroke();

          // Micro catchlight lip along hairline crack
          ctx.strokeStyle = `rgba(244, 237, 226, ${0.045 * lightAtten})`;
          ctx.lineWidth = 0.75;
          ctx.beginPath();
          ctx.moveTo(sx1 + 0.8, sy1 + 0.8);
          ctx.lineTo(sx2 + 0.8, sy2 + 0.8);
          ctx.stroke();
        } else if (h2 < 0.24) {
          // Hairline battle blade scratch
          ctx.strokeStyle = 'rgba(244, 237, 226, 0.036)';
          ctx.lineWidth = 0.8;
          ctx.beginPath();
          ctx.moveTo(x + 9, y + 14 + h3 * 16);
          ctx.lineTo(x + 28 + h * 10, y + 11 + h2 * 18);
          ctx.stroke();
        }
      }
    }

    // 4. Polished Dark-Obsidian Central Altar Ring + Carved Ritual Runes & Door Approach Paths
    ctx.save();
    // Smooth dark-obsidian polished inlay band around the central ritual arena
    const altarBandInner = arena.isBossArena ? 120 : 84;
    const altarBandOuter = altarOuterR + 4;
    const obsidianGrad = ctx.createRadialGradient(
      cx - 28,
      cy - 28,
      altarBandInner * 0.6,
      cx,
      cy,
      altarBandOuter,
    );
    obsidianGrad.addColorStop(0, 'rgba(12, 9, 10, 0.34)');
    obsidianGrad.addColorStop(0.65, 'rgba(24, 18, 19, 0.42)');
    obsidianGrad.addColorStop(1, 'rgba(9, 6, 7, 0.52)');
    ctx.fillStyle = obsidianGrad;
    ctx.beginPath();
    ctx.arc(cx, cy, altarBandOuter, 0, Math.PI * 2);
    ctx.arc(cx, cy, altarBandInner, 0, Math.PI * 2, true);
    ctx.fill();

    // Subtle specular bevel on the polished obsidian altar curb
    ctx.strokeStyle = 'rgba(244, 237, 226, 0.075)';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.arc(cx, cy, altarBandOuter - 1, -Math.PI * 0.85, Math.PI * 0.15);
    ctx.stroke();

    ctx.strokeStyle = arena.ambientGlow;
    ctx.globalAlpha = arena.isBossArena ? 0.2 : 0.125;
    ctx.lineWidth = arena.isBossArena ? 2.2 : 1.5;

    // Concentric carved ritual circles
    ctx.beginPath();
    ctx.arc(cx, cy, altarOuterR, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, arena.isBossArena ? 134 : 96, 0, Math.PI * 2);
    ctx.setLineDash([14, 10]);
    ctx.stroke();
    ctx.setLineDash([]);

    // 8-point carved compass runes around inner ring
    const ringR = arena.isBossArena ? 140 : 103;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (ringR - 14), cy + Math.sin(a) * (ringR - 14));
      ctx.lineTo(cx + Math.cos(a) * (ringR + 12), cy + Math.sin(a) * (ringR + 12));
      ctx.stroke();
    }

    // Carved stone pathways leading toward Left & Right Twin Portal Doors
    const leftDoorX = arena.doors.left.x + arena.doors.left.width * 0.5;
    const rightDoorX = arena.doors.right.x + arena.doors.right.width * 0.5;
    ctx.globalAlpha = 0.095;
    ctx.lineWidth = 2;
    for (const dx of [leftDoorX, rightDoorX]) {
      ctx.beginPath();
      ctx.moveTo(dx - 24, topWall + 4);
      ctx.lineTo(dx - 24, topWall + 90);
      ctx.moveTo(dx + 24, topWall + 4);
      ctx.lineTo(dx + 24, topWall + 90);
      ctx.stroke();
    }
    ctx.restore();

    // 4.5. Pre-baked Damp Wet-Stone Shoreline Halo around each Shallow Blood-Water Puddle (0ms live cost!)
    for (let i = 0; i < puddles.length; i++) {
      const pd = puddles[i];
      ctx.save();
      const wetGrad = ctx.createRadialGradient(
        pd.x,
        pd.y,
        Math.min(pd.rx, pd.ry) * 0.4,
        pd.x,
        pd.y,
        Math.max(pd.rx, pd.ry) * 1.24,
      );
      wetGrad.addColorStop(0, 'rgba(5, 3, 4, 0.46)');
      wetGrad.addColorStop(0.72, 'rgba(8, 5, 6, 0.34)');
      wetGrad.addColorStop(1, 'rgba(8, 5, 6, 0)');
      ctx.fillStyle = wetGrad;
      ctx.beginPath();
      ctx.ellipse(pd.x, pd.y, pd.rx * 1.22, pd.ry * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Soft perimeter floor ambient occlusion shadow under walls
    const topShadow = ctx.createLinearGradient(0, topWall, 0, topWall + 38);
    topShadow.addColorStop(0, 'rgba(5, 3, 3, 0.78)');
    topShadow.addColorStop(1, 'rgba(5, 3, 3, 0)');
    ctx.fillStyle = topShadow;
    ctx.fillRect(startX, topWall, endX - startX, 38);

    const botShadow = ctx.createLinearGradient(0, endY - 28, 0, endY);
    botShadow.addColorStop(0, 'rgba(5, 3, 3, 0)');
    botShadow.addColorStop(1, 'rgba(5, 3, 3, 0.7)');
    ctx.fillStyle = botShadow;
    ctx.fillRect(startX, endY - 28, endX - startX, 28);

    const leftShadow = ctx.createLinearGradient(startX, 0, startX + 28, 0);
    leftShadow.addColorStop(0, 'rgba(5, 3, 3, 0.7)');
    leftShadow.addColorStop(1, 'rgba(5, 3, 3, 0)');
    ctx.fillStyle = leftShadow;
    ctx.fillRect(startX, topWall, 28, endY - topWall);

    const rightShadow = ctx.createLinearGradient(endX - 28, 0, endX, 0);
    rightShadow.addColorStop(0, 'rgba(5, 3, 3, 0)');
    rightShadow.addColorStop(1, 'rgba(5, 3, 3, 0.7)');
    ctx.fillStyle = rightShadow;
    ctx.fillRect(endX - 28, topWall, 28, endY - topWall);

    ctx.restore();

    // 5. Heavy Basalt Stone Perimeter Walls with Carved Beveled Block Joints
    this.drawDungeonWalls(ctx, arena);
  }

  private drawDungeonWalls(ctx: CanvasRenderingContext2D, arena: ArenaLayoutDef): void {
    const W = arena.width;
    const H = arena.height;
    const wall = arena.wallThickness;
    const topWall = arena.topWallThickness;

    // Top wall masonry facade
    const topGrad = ctx.createLinearGradient(0, 0, 0, topWall);
    topGrad.addColorStop(0, '#191312');
    topGrad.addColorStop(0.58, '#2D221F');
    topGrad.addColorStop(1, '#120D0D');
    ctx.fillStyle = topGrad;
    ctx.fillRect(0, 0, W, topWall);

    // Beveled ashlar masonry blocks along top wall
    const midY = topWall * 0.52;
    for (let x = 0; x < W; x += 64) {
      const h = hash2d(x, arena.act * 11);
      // Warm rim catchlight on top-row wall blocks near braziers
      const near = this.findNearestBrazier(x + 32, midY, arena.braziers);
      const [brR, brG, brB] = hexToRgbTuple(near.color);
      const atten = clamp(1 - near.dist / 260, 0, 1);
      if (atten > 0.1) {
        ctx.fillStyle = `rgba(${brR}, ${brG}, ${brB}, ${0.09 * atten})`;
        ctx.fillRect(x + 2, 2, 60, topWall - 4);
      }

      // Subtle bevel edge highlight on each masonry block
      ctx.strokeStyle = `rgba(244, 237, 226, ${0.045 + h * 0.03})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 2, topWall - 2);
      ctx.lineTo(x + 2, 2);
      ctx.lineTo(x + 62, 2);
      ctx.stroke();

      // Deep vertical mortar seam
      ctx.strokeStyle = 'rgba(7, 4, 4, 0.78)';
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, topWall);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(7, 4, 4, 0.78)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(0, midY);
    ctx.lineTo(W, midY);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(244, 237, 226, 0.05)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, midY + 1.5);
    ctx.lineTo(W, midY + 1.5);
    ctx.stroke();

    // Left, right, bottom basalt walls with masonry stone seams
    ctx.fillStyle = '#1C1615';
    ctx.fillRect(0, topWall, wall, H - topWall);
    ctx.fillRect(W - wall, topWall, wall, H - topWall);
    ctx.fillRect(0, H - wall, W, wall);

    ctx.strokeStyle = 'rgba(7, 4, 4, 0.65)';
    ctx.lineWidth = 1.4;
    for (let y = topWall + 48; y < H - wall; y += 52) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(wall, y);
      ctx.moveTo(W - wall, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }
    for (let x = wall; x < W - wall; x += 64) {
      ctx.beginPath();
      ctx.moveTo(x, H - wall);
      ctx.lineTo(x, H);
      ctx.stroke();
    }

    // Inner stone trim ledge framing the entire playable pit with warm micro-bevel
    ctx.strokeStyle = PALETTE.basaltBorder;
    ctx.lineWidth = 3.2;
    ctx.strokeRect(wall - 1, topWall - 1, W - wall * 2 + 2, H - topWall - wall + 2);

    ctx.strokeStyle = 'rgba(244, 237, 226, 0.095)';
    ctx.lineWidth = 1;
    ctx.strokeRect(wall - 4, topWall - 4, W - wall * 2 + 8, H - topWall - wall + 8);
  }

  private drawGroundHints(ctx: CanvasRenderingContext2D, snapshot: RenderSnapshot): void {
    if (
      !this.showHints ||
      snapshot.act !== 1 ||
      snapshot.roomInAct !== 1 ||
      snapshot.arena.isBossArena ||
      snapshot.roomCleared ||
      snapshot.doorsOpen ||
      this.hintAlpha <= 0.02
    ) {
      return;
    }
    const cx = ARENA_WIDTH * 0.5;

    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    if (this.mobileMode) {
      // Crisp, larger mobile-friendly ground chalk hints (readable even on 360-390px phones)
      const y = 506;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(10, 7, 7, 0.85)';

      ctx.globalAlpha = this.hintAlpha * 0.72;
      ctx.font = '800 19px "Noto Sans SC", system-ui, sans-serif';
      ctx.lineWidth = 4.5;
      const line1 = '左下摇杆移动 · 右下斩击弹反 / 潜地破土 / 闪避';
      ctx.strokeText(line1, cx, y);
      ctx.fillStyle = PALETTE.ivory;
      ctx.fillText(line1, cx, y);

      ctx.globalAlpha = this.hintAlpha * 0.62;
      ctx.font = '700 14.5px "Noto Sans SC", system-ui, sans-serif';
      ctx.lineWidth = 3.6;
      const line2 = '挥斩血红弹幕触发 3× 弹反 · 清场后步入上方传送门';
      ctx.strokeText(line2, cx, y + 26);
      ctx.fillStyle = PALETTE.gold;
      ctx.fillText(line2, cx, y + 26);
    } else {
      const y = 516;
      ctx.globalAlpha = this.hintAlpha * 0.42;
      // Subtle bone-ivory chalk inscriptions etched onto the basalt stones
      ctx.font = '700 12px "Noto Sans SC", system-ui, sans-serif';
      ctx.fillStyle = PALETTE.ivoryMuted;
      ctx.fillText(
        'WASD 移动   ·   左键 / J 斩击弹反   ·   右键 / K 潜地破土   ·   SPACE 幻影冲刺   ·   Q 血月奥义',
        cx,
        y,
      );

      ctx.font = '600 10.5px "Cinzel", "Noto Sans SC", sans-serif';
      ctx.fillStyle = PALETTE.gold;
      ctx.globalAlpha = this.hintAlpha * 0.34;
      ctx.fillText(
        'TIP: 挥斩击中血红弹幕触发 3× 弹反  ·  清场后步入上方双传送门选择神佑',
        cx,
        y + 20,
      );
    }
    ctx.restore();
  }

  private drawPortalDoor(
    ctx: CanvasRenderingContext2D,
    door: PortalDoor,
    time: number,
    playerX: number,
    playerY: number,
  ): void {
    const x = door.x;
    const y = door.y;
    const w = door.width;
    const h = door.height;
    const cx = x + w * 0.5;
    const cy = y + h * 0.56;
    const open = clamp(door.openProgress, 0, 1);
    const isOpen = open > 0.05;

    const distToPlayer = Math.hypot(playerX - cx, playerY - (y + h + 28));
    const nearPlayer = isOpen && (door.hovered || distToPlayer < 88);

    ctx.save();

    // 1. Stone Archway Frame embedded in Top Wall
    ctx.fillStyle = '#120D0D';
    ctx.beginPath();
    ctx.roundRect(x - 6, y - 2, w + 12, h + 6, [18, 18, 4, 4]);
    ctx.fill();

    ctx.strokeStyle = isOpen ? door.accent : PALETTE.basaltStone;
    ctx.lineWidth = nearPlayer ? 3.2 : 2.2;
    ctx.stroke();

    // Clip inner doorway aperture
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x + 2, y + 4, w - 4, h - 2, [14, 14, 2, 2]);
    ctx.clip();

    // 2. Radiant Portal Vortex inside doorway when open
    if (isOpen) {
      const portalGrad = ctx.createRadialGradient(cx, cy, 4, cx, cy, w * 0.65);
      portalGrad.addColorStop(0, PALETTE.ivory);
      portalGrad.addColorStop(0.28, door.accent);
      portalGrad.addColorStop(0.75, '#190E10');
      portalGrad.addColorStop(1, '#0A0707');
      ctx.fillStyle = portalGrad;
      ctx.fillRect(x, y, w, h);

      // Swirling energy rings
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(time * 2.2 * (door.side === 'left' ? 1 : -1));
      ctx.strokeStyle = PALETTE.ivory;
      ctx.globalAlpha = 0.45 * open;
      ctx.lineWidth = 2;
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.arc(0, 0, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = '#0D0909';
      ctx.fillRect(x, y, w, h);
    }

    // 3. Heavy Twin Iron-Bound Basalt Doors sliding open!
    const halfW = (w - 4) * 0.5;
    const slideDist = halfW * 0.92 * open;
    const leftLeafX = x + 2 - slideDist;
    const rightLeafX = x + 2 + halfW + slideDist;

    for (const lx of [leftLeafX, rightLeafX]) {
      ctx.fillStyle = '#2A201E';
      ctx.fillRect(lx, y + 4, halfW, h - 2);
      ctx.strokeStyle = '#473630';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(lx + 1, y + 5, halfW - 2, h - 4);

      // Horizontal bronze reinforcement bands
      ctx.fillStyle = PALETTE.forgeBronze;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(lx + 3, y + 18, halfW - 6, 4);
      ctx.fillRect(lx + 3, y + 42, halfW - 6, 4);
      ctx.globalAlpha = 1;
    }

    // Locked iron seal bar when closed
    if (open < 0.15) {
      ctx.strokeStyle = '#58443C';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(x + 12, cy);
      ctx.lineTo(x + w - 12, cy);
      ctx.stroke();
    }

    ctx.restore(); // end doorway clip

    // 4. Open Portal Light Spill & Pulsing Walk-In Prompt Ring on the Floor!
    if (isOpen) {
      const pulse = 0.72 + 0.28 * Math.sin(time * 5.2 + (door.side === 'left' ? 0 : 1.5));

      // Warm light beam spilling onto floor
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const spillGrad = ctx.createLinearGradient(cx, y + h, cx, y + h + 86);
      spillGrad.addColorStop(0, door.accent);
      spillGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = (nearPlayer ? 0.34 : 0.2) * open * pulse;
      ctx.fillStyle = spillGrad;
      ctx.beginPath();
      ctx.moveTo(x + 8, y + h);
      ctx.lineTo(x + w - 8, y + h);
      ctx.lineTo(x + w + 28, y + h + 86);
      ctx.lineTo(x - 28, y + h + 86);
      ctx.closePath();
      ctx.fill();

      // Floor walk-in prompt ring
      const ringY = y + h + 30;
      ctx.globalAlpha = (nearPlayer ? 0.95 : 0.62) * open;
      ctx.strokeStyle = door.accent;
      ctx.lineWidth = (nearPlayer ? 3.2 : 2.1) * (this.mobileMode ? 1.25 : 1);
      ctx.beginPath();
      ctx.ellipse(cx, ringY, 42 + pulse * 4, 16 + pulse * 2, 0, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = PALETTE.ivory;
      ctx.globalAlpha = 0.45 * open * pulse;
      ctx.lineWidth = this.mobileMode ? 1.9 : 1.4;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.ellipse(cx, ringY, 32, 11.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Floating bobbing Reward Emblem Medallion & Crisp Label
      const bob = Math.sin(time * 4.2 + (door.side === 'left' ? 0 : 1.7)) * 4;

      if (this.mobileMode) {
        // Larger mobile portal medallion without desktop [1]/[2] key suffixes
        const badgeY = y + h + 28 + bob;
        const pillW = 152;
        const pillH = 44;

        ctx.save();
        ctx.shadowColor = door.accent;
        ctx.shadowBlur = nearPlayer ? 14 : 8;
        ctx.fillStyle = 'rgba(17, 14, 14, 0.93)';
        ctx.strokeStyle = nearPlayer ? PALETTE.ivory : door.accent;
        ctx.lineWidth = nearPlayer ? 3.0 : 2.4;
        ctx.beginPath();
        ctx.roundRect(cx - pillW * 0.5, badgeY - pillH * 0.5, pillW, pillH, 16);
        ctx.fill();
        ctx.stroke();
        ctx.shadowBlur = 0;

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = '800 15.5px "Noto Sans SC", system-ui, sans-serif';
        ctx.fillStyle = PALETTE.ivory;
        ctx.fillText(door.label, cx, badgeY - 7);

        ctx.font = '700 11.5px "Noto Sans SC", system-ui, sans-serif';
        ctx.fillStyle = nearPlayer ? PALETTE.gold : door.accent;
        ctx.fillText('步入传送门', cx, badgeY + 11.5);
        ctx.restore();
      } else {
        const badgeY = y + h + 22 + bob;

        // Medallion pill
        ctx.save();
        ctx.fillStyle = 'rgba(17, 14, 14, 0.9)';
        ctx.strokeStyle = nearPlayer ? PALETTE.ivory : door.accent;
        ctx.lineWidth = nearPlayer ? 2.4 : 1.8;
        ctx.beginPath();
        ctx.roundRect(cx - 58, badgeY - 14, 116, 28, 14);
        ctx.fill();
        ctx.stroke();

        // Icon + Label + [1]/[2] key hint
        const keyTag = door.side === 'left' ? '1' : '2';
        ctx.font = '800 12px "Noto Sans SC", system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillStyle = PALETTE.ivory;
        ctx.fillText(`${door.label} [${keyTag}]`, cx, badgeY + 0.5);
        ctx.restore();
      }
    } else {
      // Subtle dormant reward preview medallion etched on closed archway
      ctx.save();
      ctx.globalAlpha = 0.6;
      ctx.fillStyle = '#181212';
      ctx.strokeStyle = PALETTE.basaltBorder;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, y + h * 0.5, 14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.font = '700 13px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      drawIcon(ctx, door.icon, cx, y + h * 0.5, 26, door.accent);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawHazard(ctx: CanvasRenderingContext2D, h: HazardZone, time: number): void {
    const isTelegraph = h.age < h.telegraphDuration;
    const teleProgress =
      h.telegraphDuration > 0 ? clamp(h.age / h.telegraphDuration, 0, 1) : 1;
    const activeAge = Math.max(0, h.age - h.telegraphDuration);
    const activeProgress =
      h.activeDuration > 0 ? clamp(activeAge / h.activeDuration, 0, 1) : 1;
    const lwScale = this.mobileMode ? 1.32 : 1;

    const baseColor =
      h.color ||
      (h.kind === 'frost_ring'
        ? PALETTE.frost
        : h.kind === 'lightning_strike'
          ? PALETTE.volt
          : h.kind === 'fire_trail' || h.kind === 'lava_pool'
            ? PALETTE.ember
            : h.owner === 'player'
              ? PALETTE.gold
              : PALETTE.crimson);

    ctx.save();

    if (h.kind === 'line') {
      // Laser lock line telegraph & active beam!
      const beamW = h.width ?? 22;
      ctx.translate(h.x, h.y);
      ctx.rotate(h.angle);

      if (isTelegraph) {
        // Translucent crimson danger corridor
        ctx.fillStyle = this.mobileMode ? 'rgba(255, 42, 75, 0.2)' : 'rgba(255, 42, 75, 0.14)';
        ctx.fillRect(0, -beamW * 0.5, h.length, beamW);

        // Converging lock-on rails narrowing toward center as fire approaches
        const railOffset = beamW * 0.5 * (1 - teleProgress * 0.72);
        ctx.strokeStyle = baseColor;
        ctx.globalAlpha = 0.65 + teleProgress * 0.35;
        ctx.lineWidth = (1.6 + teleProgress * 1.4) * lwScale;
        ctx.beginPath();
        ctx.moveTo(0, -railOffset);
        ctx.lineTo(h.length, -railOffset);
        ctx.moveTo(0, railOffset);
        ctx.lineTo(h.length, railOffset);
        ctx.stroke();

        // Pulsing center laser sightline
        ctx.strokeStyle = teleProgress > 0.78 ? PALETTE.ivory : baseColor;
        ctx.setLineDash([12, 8]);
        ctx.lineWidth = 2 * lwScale;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(h.length, 0);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const fade = 1 - activeProgress;
        ctx.globalCompositeOperation = 'lighter';
        ctx.fillStyle = baseColor;
        ctx.globalAlpha = 0.78 * fade;
        ctx.fillRect(0, -beamW * 0.55, h.length, beamW * 1.1);
        ctx.fillStyle = PALETTE.ivory;
        ctx.globalAlpha = 0.95 * fade;
        ctx.fillRect(0, -beamW * 0.22, h.length, beamW * 0.44);
      }
    } else if (h.kind === 'ring' || h.kind === 'frost_ring') {
      const innerR = h.innerRadius ?? h.radius * 0.55;
      if (isTelegraph) {
        ctx.fillStyle = baseColor;
        ctx.globalAlpha = (this.mobileMode ? 0.16 : 0.12) + teleProgress * 0.18;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.arc(h.x, h.y, innerR, 0, Math.PI * 2, true);
        ctx.fill();

        // Expanding telegraph wave inside annulus
        const fillR = innerR + (h.radius - innerR) * teleProgress;
        ctx.strokeStyle = baseColor;
        ctx.globalAlpha = 0.92;
        ctx.lineWidth = 2.6 * lwScale;
        ctx.beginPath();
        ctx.arc(h.x, h.y, fillR, 0, Math.PI * 2);
        ctx.stroke();

        ctx.setLineDash([8, 6]);
        ctx.lineWidth = 1.8 * lwScale;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      } else {
        const fade = 1 - activeProgress;
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = baseColor;
        ctx.globalAlpha = 0.85 * fade;
        ctx.lineWidth = Math.max(4, (h.radius - innerR) * 0.65 * fade);
        ctx.beginPath();
        ctx.arc(h.x, h.y, (innerR + h.radius) * 0.5, 0, Math.PI * 2);
        ctx.stroke();
      }
    } else if (h.kind === 'fire_trail' || h.kind === 'lava_pool') {
      const fade = activeProgress > 0.78 ? 1 - (activeProgress - 0.78) / 0.22 : 1;
      const pulse = 0.86 + 0.14 * Math.sin(time * 9 + h.id);
      const grad = ctx.createRadialGradient(h.x, h.y, 2, h.x, h.y, h.radius);
      grad.addColorStop(0, `rgba(255, 212, 102, ${0.58 * fade})`);
      grad.addColorStop(0.5, `rgba(255, 94, 26, ${0.46 * fade})`);
      grad.addColorStop(0.86, `rgba(184, 20, 44, ${0.28 * fade})`);
      grad.addColorStop(1, 'rgba(184, 20, 44, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius * pulse, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = PALETTE.emberHot;
      ctx.globalAlpha = (this.mobileMode ? 0.55 : 0.45) * fade;
      ctx.lineWidth = 1.6 * lwScale;
      ctx.beginPath();
      ctx.arc(h.x, h.y, h.radius * 0.85, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // 'circle' or 'lightning_strike' — iconic red/volt filling danger circle!
      if (isTelegraph) {
        // Outer translucent danger zone
        ctx.fillStyle = baseColor;
        ctx.globalAlpha = this.mobileMode ? 0.16 : 0.12;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.fill();

        // Filling inner circle expanding from center -> rim as impact approaches!
        ctx.fillStyle = baseColor;
        ctx.globalAlpha = 0.26 + teleProgress * 0.22;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius * teleProgress, 0, Math.PI * 2);
        ctx.fill();

        // Crisp outer rim + flashing crosshair near detonation
        ctx.strokeStyle = teleProgress > 0.82 ? PALETTE.ivory : baseColor;
        ctx.globalAlpha = 0.94;
        ctx.lineWidth = (teleProgress > 0.82 ? 3 : 2) * lwScale;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.stroke();

        // Center target X
        const cross = this.mobileMode ? 7.5 : 6;
        ctx.lineWidth = 1.4 * lwScale;
        ctx.globalAlpha = 0.72;
        ctx.beginPath();
        ctx.moveTo(h.x - cross, h.y - cross);
        ctx.lineTo(h.x + cross, h.y + cross);
        ctx.moveTo(h.x + cross, h.y - cross);
        ctx.lineTo(h.x - cross, h.y + cross);
        ctx.stroke();
      } else {
        const fade = 1 - activeProgress;
        ctx.globalCompositeOperation = 'lighter';
        const grad = ctx.createRadialGradient(h.x, h.y, 2, h.x, h.y, h.radius);
        grad.addColorStop(0, PALETTE.ivory);
        grad.addColorStop(0.45, baseColor);
        grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = 0.85 * fade;
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(h.x, h.y, h.radius, 0, Math.PI * 2);
        ctx.fill();

        // Vertical sky bolt flash for lightning_strike
        if (h.kind === 'lightning_strike' && fade > 0.25) {
          ctx.strokeStyle = PALETTE.ivory;
          ctx.lineWidth = 5 * fade * lwScale;
          ctx.beginPath();
          ctx.moveTo(h.x + (Math.random() - 0.5) * 14, 0);
          ctx.lineTo(h.x + (Math.random() - 0.5) * 16, h.y * 0.5);
          ctx.lineTo(h.x, h.y);
          ctx.stroke();
        }
      }
    }

    ctx.restore();
  }

  private isPointInPuddle(p: ArenaPuddle, x: number, y: number, pad = 0): boolean {
    const dx = (x - p.x) / Math.max(1, p.rx + pad);
    const dy = (y - p.y) / Math.max(1, p.ry + pad);
    return dx * dx + dy * dy <= 1.05;
  }

  private trySpawnPuddleRipple(
    x: number,
    y: number,
    maxRadius: number,
    strength: number,
    color: string,
    rings = 1,
  ): void {
    const puddles = this.cachedPuddles;
    for (let pIdx = 0; pIdx < puddles.length; pIdx++) {
      const pd = puddles[pIdx];
      if (!this.isPointInPuddle(pd, x, y, 14)) continue;

      const count = this.reducedMotion ? 1 : rings;
      for (let k = 0; k < count; k++) {
        const slot = this.ripples[this.rippleCursor % MAX_WATER_RIPPLES];
        this.rippleCursor = (this.rippleCursor + 1) % MAX_WATER_RIPPLES;
        slot.active = true;
        slot.puddleIndex = pIdx;
        slot.x = x;
        slot.y = y;
        slot.age = -k * 0.085;
        slot.life = 0.62 + k * 0.12;
        slot.maxRadius = maxRadius * (0.78 + k * 0.24);
        slot.strength = strength * (1 - k * 0.2);
        slot.color = color;
      }
      break;
    }
  }

  private updateWaterRipples(dt: number, snapshot: RenderSnapshot): void {
    const puddles = this.ensureArenaPuddles(snapshot.arena);

    // Advance active ripples
    for (let i = 0; i < MAX_WATER_RIPPLES; i++) {
      const r = this.ripples[i];
      if (!r.active) continue;
      r.age += dt;
      if (r.age >= r.life) {
        r.active = false;
      }
    }

    // Decay per-entity ripple throttle timers
    this.playerRippleCooldown = Math.max(0, this.playerRippleCooldown - dt);
    if (this.enemyRippleCooldowns.size > 0) {
      for (const [uid, rem] of this.enemyRippleCooldowns.entries()) {
        const next = rem - dt;
        if (next <= 0) this.enemyRippleCooldowns.delete(uid);
        else this.enemyRippleCooldowns.set(uid, next);
      }
    }

    if (snapshot.phase !== 'playing' || puddles.length === 0) return;

    // Player footstep / burrow disturbance ripples
    const pl = snapshot.player;
    if (pl.alive) {
      const prev = this.lastPlayerPos;
      const moved = prev ? Math.hypot(pl.x - prev.x, pl.y - prev.y) : 0;
      const speed = Math.hypot(pl.vx, pl.vy);
      if (this.playerRippleCooldown <= 0 && (speed > 26 || moved > 1.8 || pl.dashTimer > 0)) {
        for (let i = 0; i < puddles.length; i++) {
          if (this.isPointInPuddle(puddles[i], pl.x, pl.y + 8, 4)) {
            const isBurrow = pl.burrowState === 'underground';
            this.trySpawnPuddleRipple(
              pl.x,
              pl.y + 8,
              pl.dashTimer > 0 ? 40 : isBurrow ? 46 : 28,
              pl.dashTimer > 0 ? 0.72 : 0.52,
              isBurrow ? PALETTE.emberHot : PALETTE.ivory,
              pl.dashTimer > 0 ? 2 : 1,
            );
            this.playerRippleCooldown = pl.dashTimer > 0 ? 0.08 : 0.19;
            break;
          }
        }
      }
      this.lastPlayerPos = { x: pl.x, y: pl.y };
    }

    // Enemy & Boss puddle footstep ripples
    const allFoes = snapshot.bosses.length > 0 ? [...snapshot.enemies, ...snapshot.bosses] : snapshot.enemies;
    for (let i = 0; i < allFoes.length; i++) {
      const e = allFoes[i];
      if (!e.alive || this.enemyRippleCooldowns.has(e.uid)) continue;
      const spd = Math.hypot(e.vx, e.vy);
      if (spd < 18 && !e.isBoss) continue;
      for (let p = 0; p < puddles.length; p++) {
        if (this.isPointInPuddle(puddles[p], e.x, e.y + e.radius * 0.55, 6)) {
          this.trySpawnPuddleRipple(
            e.x,
            e.y + e.radius * 0.55,
            e.isBoss ? 52 : 26,
            e.isBoss ? 0.68 : 0.42,
            e.isBoss ? PALETTE.gold : PALETTE.ivoryMuted,
            e.isBoss ? 2 : 1,
          );
          this.enemyRippleCooldowns.set(e.uid, e.isBoss ? 0.24 : 0.34);
          break;
        }
      }
    }
  }

  private clipPuddle(ctx: CanvasRenderingContext2D, puddle: ArenaPuddle): void {
    if (puddle.path) {
      ctx.clip(puddle.path);
    } else {
      ctx.beginPath();
      traceSmoothClosedLoop(ctx, puddle.points);
      ctx.clip();
    }
  }

  private strokePuddle(ctx: CanvasRenderingContext2D, puddle: ArenaPuddle): void {
    if (puddle.path) {
      ctx.stroke(puddle.path);
    } else {
      ctx.beginPath();
      traceSmoothClosedLoop(ctx, puddle.points);
      ctx.stroke();
    }
  }

  private fillPuddle(ctx: CanvasRenderingContext2D, puddle: ArenaPuddle): void {
    if (puddle.path) {
      ctx.fill(puddle.path);
    } else {
      ctx.beginPath();
      traceSmoothClosedLoop(ctx, puddle.points);
      ctx.fill();
    }
  }

  /**
   * Renders shallow blood-water / dark-mirror puddles + polished obsidian central altar reflections.
   * Drawn beneath floor hazards and entities so combat telegraphs and sprites remain razor-sharp.
   */
  private drawPuddlesAndReflections(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    time: number,
  ): void {
    const puddles = this.ensureArenaPuddles(snapshot.arena);
    const waveMul = this.reducedMotion ? 0 : 1;

    // Act-themed shallow mirror water tint (strictly ZERO purple/violet!)
    const waterCore =
      snapshot.act === 2
        ? 'rgba(8, 22, 28, 0.74)'
        : snapshot.act === 3
          ? 'rgba(42, 8, 14, 0.72)'
          : 'rgba(18, 11, 11, 0.74)';
    const waterEdge =
      snapshot.act === 2
        ? 'rgba(12, 34, 42, 0.45)'
        : snapshot.act === 3
          ? 'rgba(78, 14, 24, 0.46)'
          : 'rgba(38, 18, 16, 0.44)';

    // 1. Subtle Real-Time Planar Reflection inside the Polished Obsidian Central Altar Ring
    this.drawAltarObsidianReflection(ctx, snapshot, time, waveMul);

    // 2. Organic Shallow Blood-Water Puddles with Clipped Real-Time Planar Reflections & Live Ripples
    for (let pIdx = 0; pIdx < puddles.length; pIdx++) {
      const pd = puddles[pIdx];
      const waveX = Math.sin(time * 3.1 + pd.phase) * 2.1 * waveMul;

      ctx.save();

      // Subtle dark mirror basin depth fill
      const baseGrad = ctx.createRadialGradient(
        pd.x - pd.rx * 0.12,
        pd.y - pd.ry * 0.15,
        4,
        pd.x,
        pd.y,
        Math.max(pd.rx, pd.ry) * 1.08,
      );
      baseGrad.addColorStop(0, waterCore);
      baseGrad.addColorStop(0.76, waterEdge);
      baseGrad.addColorStop(1, 'rgba(8, 5, 6, 0.22)');
      ctx.fillStyle = baseGrad;
      this.fillPuddle(ctx, pd);

      // Clip all reflections, wave glints, and concentric ripples strictly inside the organic puddle contour
      ctx.save();
      this.clipPuddle(ctx, pd);

      // A. Reflected Wall Braziers (shimmering warm fire-light columns dancing in the water!)
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < snapshot.arena.braziers.length; i++) {
        const b = snapshot.arena.braziers[i];
        const dx = Math.abs(b.x - pd.x);
        const dy = pd.y - b.y;
        if (dx > pd.rx + 185 || dy < -40 || dy > 240) continue;
        const flick = 0.86 + 0.14 * Math.sin(time * 8.5 + b.phase);
        const reflX = b.x + waveX * 1.3;
        const reflY = pd.y - pd.ry * 0.12;
        const colH = pd.ry * 1.35;
        const bGrad = ctx.createRadialGradient(reflX, reflY, 2, reflX, reflY, colH);
        bGrad.addColorStop(0, b.color);
        bGrad.addColorStop(0.5, b.color);
        bGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = 0.22 * flick;
        ctx.fillStyle = bGrad;
        ctx.beginPath();
        ctx.ellipse(reflX, reflY, 22, colH * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();

        // Rippled horizontal light slivers on the water
        for (let r = 0; r < 3; r++) {
          const sy = pd.y - pd.ry * 0.45 + r * (pd.ry * 0.42);
          const sw = (15 - r * 3) * flick;
          const sx = reflX + Math.sin(time * 4.8 + b.phase + r * 1.7) * 3.5 * waveMul;
          ctx.globalAlpha = (0.3 - r * 0.06) * flick;
          ctx.fillStyle = r === 0 ? PALETTE.ivory : b.color;
          ctx.fillRect(sx - sw * 0.5, sy, sw, 1.8);
        }
      }

      // B. Reflected Open Twin Portal Doors (gorgeous colored light shimmering in upper puddles!)
      for (let i = 0; i < snapshot.doors.length; i++) {
        const door = snapshot.doors[i];
        const open = clamp(door.openProgress, 0, 1);
        if (open <= 0.05) continue;
        const dcx = door.x + door.width * 0.5;
        const dby = door.y + door.height;
        if (Math.abs(dcx - pd.x) > pd.rx + 115 || pd.y - dby > 180) continue;

        const pulse = 0.78 + 0.22 * Math.sin(time * 5.2 + (door.side === 'left' ? 0 : 1.5));
        const rx = dcx + waveX * 1.4;
        const portalGrad = ctx.createLinearGradient(rx, pd.y - pd.ry, rx, pd.y + pd.ry);
        portalGrad.addColorStop(0, door.accent);
        portalGrad.addColorStop(0.45, door.accent);
        portalGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
        ctx.globalAlpha = 0.34 * open * pulse;
        ctx.fillStyle = portalGrad;
        ctx.fillRect(rx - door.width * 0.46, pd.y - pd.ry, door.width * 0.92, pd.ry * 2);

        // Shimmering horizontal portal reflection ribs
        for (let k = 0; k < 4; k++) {
          const ry = pd.y - pd.ry * 0.6 + k * (pd.ry * 0.36);
          const ox = Math.sin(time * 5.4 + k * 1.9 + pd.phase) * 5 * waveMul;
          const rw = (door.width * 0.62 - k * 8) * open;
          ctx.globalAlpha = (0.34 - k * 0.06) * open * pulse;
          ctx.fillStyle = k === 0 ? PALETTE.ivory : door.accent;
          ctx.fillRect(rx + ox - rw * 0.5, ry, rw, 2.2);
        }
      }
      ctx.restore();

      // C. Vertically Mirrored Real-Time Entity Reflections (Player, Slash Arcs, Enemies, Bosses, Projectiles)
      const reflectAlpha = this.mobileMode ? 0.26 : 0.32;

      // Reflect Player & active Slash Arcs when near/over puddle
      const pl = snapshot.player;
      if (
        snapshot.phase !== 'title' &&
        pl.alive &&
        Math.abs(pl.x - pd.x) < pd.rx + 88 &&
        Math.abs(pl.y - pd.y) < pd.ry + 88
      ) {
        const footY = pl.y + 12;
        ctx.save();
        ctx.globalAlpha = reflectAlpha;
        ctx.translate(waveX, footY * 2);
        ctx.scale(1, -0.78);
        drawPlayer(ctx, pl, time, true);
        ctx.restore();
      }

      // Reflect glowing Slash Arcs over puddle
      for (let i = 0; i < snapshot.slashArcs.length; i++) {
        const arc = snapshot.slashArcs[i];
        if (Math.abs(arc.x - pd.x) > pd.rx + arc.range + 20) continue;
        if (Math.abs(arc.y - pd.y) > pd.ry + arc.range + 20) continue;
        const axisY = arc.y + 14;
        ctx.save();
        ctx.globalAlpha = reflectAlpha * 0.92;
        ctx.translate(waveX * 1.2, axisY * 2);
        ctx.scale(1, -0.75);
        drawSlashArc(ctx, arc);
        ctx.restore();
      }

      // Reflect nearby Enemies
      for (let i = 0; i < snapshot.enemies.length; i++) {
        const e = snapshot.enemies[i];
        if (!e.alive) continue;
        if (Math.abs(e.x - pd.x) > pd.rx + e.radius + 46) continue;
        if (Math.abs(e.y - pd.y) > pd.ry + e.radius + 54) continue;
        const footY = e.y + e.radius * 0.72;
        ctx.save();
        ctx.globalAlpha = reflectAlpha * 0.9;
        ctx.translate(waveX, footY * 2);
        ctx.scale(1, -0.76);
        drawEnemy(ctx, e, time, false, true);
        ctx.restore();
      }

      // Reflect Bosses
      for (let i = 0; i < snapshot.bosses.length; i++) {
        const b = snapshot.bosses[i];
        if (!b.alive) continue;
        if (Math.abs(b.x - pd.x) > pd.rx + b.radius + 70) continue;
        if (Math.abs(b.y - pd.y) > pd.ry + b.radius + 78) continue;
        const footY = b.y + b.radius * 0.78;
        ctx.save();
        ctx.globalAlpha = reflectAlpha * 0.95;
        ctx.translate(waveX * 1.1, footY * 2);
        ctx.scale(1, -0.76);
        drawBoss(ctx, b, time, true);
        ctx.restore();
      }

      // Reflect Glowing Projectiles flying across the puddle
      for (let i = 0; i < snapshot.projectiles.length; i++) {
        const pr = snapshot.projectiles[i];
        if (Math.abs(pr.x - pd.x) > pd.rx + 42) continue;
        if (Math.abs(pr.y - pd.y) > pd.ry + 46) continue;
        ctx.save();
        ctx.globalAlpha = reflectAlpha * 1.05;
        ctx.translate(waveX * 0.8, (pr.y + 10) * 2);
        ctx.scale(1, -0.75);
        drawProjectile(ctx, pr, time, false);
        ctx.restore();
      }

      // D. Subtle Water Surface Wave Shimmer Lines
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = snapshot.act === 2 ? PALETTE.frost : PALETTE.ivory;
      ctx.lineWidth = 1;
      for (let s = 0; s < 3; s++) {
        const sy = pd.y - pd.ry * 0.44 + s * pd.ry * 0.44;
        const drift = Math.sin(time * 2.2 + pd.phase + s * 1.8) * 9 * waveMul;
        const halfLen = pd.rx * (0.38 - s * 0.06);
        ctx.globalAlpha = 0.065 + 0.03 * Math.sin(time * 3.1 + s);
        ctx.beginPath();
        ctx.moveTo(pd.x + drift - halfLen, sy);
        ctx.lineTo(pd.x + drift + halfLen, sy);
        ctx.stroke();
      }
      ctx.restore();

      // E. Live Animated Concentric Water Ripples clipped cleanly inside this puddle!
      for (let rIdx = 0; rIdx < MAX_WATER_RIPPLES; rIdx++) {
        const rp = this.ripples[rIdx];
        if (!rp.active || rp.puddleIndex !== pIdx || rp.age < 0) continue;
        const prog = clamp(rp.age / rp.life, 0, 1);
        const eased = 1 - Math.pow(1 - prog, 2.2);
        const rx = 5 + rp.maxRadius * eased;
        const ry = rx * 0.56;
        const alpha = (1 - prog) * rp.strength * 0.62;
        if (alpha <= 0.01) continue;

        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = rp.color;
        ctx.lineWidth = Math.max(0.8, 1.8 * (1 - prog * 0.55));
        ctx.beginPath();
        ctx.ellipse(rp.x, rp.y, rx, ry, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Secondary trailing inner ring
        if (rx > 12) {
          ctx.globalAlpha = alpha * 0.45;
          ctx.strokeStyle = PALETTE.ivory;
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.ellipse(rp.x, rp.y, rx * 0.66, ry * 0.66, 0, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.restore(); // end puddle clip

      // F. Damp Specular Shoreline Rim Edge (catches warm light from nearest brazier!)
      ctx.save();
      ctx.strokeStyle = 'rgba(6, 4, 4, 0.72)';
      ctx.lineWidth = 2.0;
      this.strokePuddle(ctx, pd);

      const [brR, brG, brB] = hexToRgbTuple(pd.nearestBrazierColor);
      const rimGrad = ctx.createLinearGradient(
        pd.x + Math.cos(pd.nearestBrazierAngle) * pd.rx,
        pd.y + Math.sin(pd.nearestBrazierAngle) * pd.ry,
        pd.x - Math.cos(pd.nearestBrazierAngle) * pd.rx,
        pd.y - Math.sin(pd.nearestBrazierAngle) * pd.ry,
      );
      rimGrad.addColorStop(0, `rgba(${brR}, ${brG}, ${brB}, 0.34)`);
      rimGrad.addColorStop(0.45, 'rgba(244, 237, 226, 0.14)');
      rimGrad.addColorStop(1, 'rgba(244, 237, 226, 0.03)');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 1.3;
      this.strokePuddle(ctx, pd);
      ctx.restore();

      ctx.restore();
    }
  }

  /**
   * Subtle dark-obsidian planar reflection inside the central carved altar ring.
   * Reflects the hero, bosses, brazier pedestal fire, and glowing slash arcs softly on polished stone.
   */
  private drawAltarObsidianReflection(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    time: number,
    waveMul: number,
  ): void {
    const arena = snapshot.arena;
    const cx = arena.width * 0.5;
    const cy = (arena.topWallThickness + (arena.height - arena.wallThickness)) * 0.5;
    const outerR = arena.isBossArena ? 148 : 112;
    const innerR = arena.isBossArena ? 120 : 84;

    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, outerR, 0, Math.PI * 2);
    ctx.arc(cx, cy, innerR, 0, Math.PI * 2, true);
    ctx.clip();

    const altarAlpha = this.mobileMode ? 0.14 : 0.19;

    // Reflect center brazier pedestal glow if present (e.g. altar_crucible)
    for (let i = 0; i < arena.pillars.length; i++) {
      const pil = arena.pillars[i];
      if (pil.kind !== 'brazier_pedestal') continue;
      const pcx = pil.x + pil.width * 0.5;
      const pcy = pil.y + pil.height + 16;
      const flick = 0.86 + 0.14 * Math.sin(time * 14);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const glow = ctx.createRadialGradient(pcx, pcy, 4, pcx, pcy, 76);
      glow.addColorStop(0, PALETTE.gold);
      glow.addColorStop(0.5, PALETTE.ember);
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.24 * flick;
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(pcx, pcy, 76, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Reflect Player on polished obsidian ring
    const pl = snapshot.player;
    if (
      snapshot.phase !== 'title' &&
      pl.alive &&
      Math.hypot(pl.x - cx, pl.y - cy) < outerR + 46
    ) {
      ctx.save();
      ctx.globalAlpha = altarAlpha;
      ctx.translate(Math.sin(time * 2.5) * 0.8 * waveMul, (pl.y + 12) * 2);
      ctx.scale(1, -0.72);
      drawPlayer(ctx, pl, time, true);
      ctx.restore();
    }

    // Reflect Boss on polished obsidian ring
    for (let i = 0; i < snapshot.bosses.length; i++) {
      const b = snapshot.bosses[i];
      if (!b.alive || Math.hypot(b.x - cx, b.y - cy) > outerR + b.radius + 36) continue;
      ctx.save();
      ctx.globalAlpha = altarAlpha * 1.1;
      ctx.translate(0, (b.y + b.radius * 0.78) * 2);
      ctx.scale(1, -0.72);
      drawBoss(ctx, b, time, true);
      ctx.restore();
    }

    // Reflect active Slash Arcs across the obsidian ring
    for (let i = 0; i < snapshot.slashArcs.length; i++) {
      const arc = snapshot.slashArcs[i];
      if (Math.hypot(arc.x - cx, arc.y - cy) > outerR + arc.range + 20) continue;
      ctx.save();
      ctx.globalAlpha = altarAlpha * 0.95;
      ctx.translate(0, (arc.y + 14) * 2);
      ctx.scale(1, -0.72);
      drawSlashArc(ctx, arc);
      ctx.restore();
    }

    ctx.restore();
  }

  private drawPillar(
    ctx: CanvasRenderingContext2D,
    p: PillarObstacle,
    time: number,
    braziers: BrazierLight[],
  ): void {
    const cx = p.x + p.width * 0.5;
    const cyMid = p.y + p.height * 0.5;
    const nearB = this.findNearestBrazier(cx, cyMid, braziers);
    const invDist = 1 / Math.max(24, nearB.dist);
    const lx = nearB.dx * invDist;
    const ly = nearB.dy * invDist;
    const lightAtten = clamp(1 - nearB.dist / 360, 0.2, 1);
    const [brR, brG, brB] = hexToRgbTuple(nearB.color);

    // Shadow casts cleanly away from nearest light source (left or right + downward)
    const shX = clamp(-lx * 20, -18, 18);
    const shY = clamp(-ly * 12 + 12, 8, 22);

    ctx.save();

    // 1. Multi-layered Ambient-Occlusion Contact Shadows + Directional Cast Shadow
    // Outer soft AO penumbra
    ctx.fillStyle = 'rgba(5, 3, 3, 0.34)';
    ctx.beginPath();
    ctx.roundRect(p.x - 7, p.y + 2, p.width + 14, p.height + 10, 8);
    ctx.fill();

    // Angled directional cast shadow on the basalt floor
    ctx.fillStyle = 'rgba(5, 3, 3, 0.52)';
    ctx.beginPath();
    if (shX >= 0) {
      const dx = Math.max(7, shX);
      ctx.moveTo(p.x + 4, p.y + p.height);
      ctx.lineTo(p.x + p.width - 2, p.y + 6);
      ctx.lineTo(p.x + p.width + dx, p.y + 8 + shY * 0.5);
      ctx.lineTo(p.x + p.width + dx, p.y + p.height + shY);
      ctx.lineTo(p.x + dx * 0.65, p.y + p.height + shY);
    } else {
      const dx = Math.max(7, -shX);
      ctx.moveTo(p.x + p.width - 4, p.y + p.height);
      ctx.lineTo(p.x + 2, p.y + 6);
      ctx.lineTo(p.x - dx, p.y + 8 + shY * 0.5);
      ctx.lineTo(p.x - dx, p.y + p.height + shY);
      ctx.lineTo(p.x + p.width - dx * 0.65, p.y + p.height + shY);
    }
    ctx.closePath();
    ctx.fill();

    // Tight dark base contact AO hug
    ctx.fillStyle = 'rgba(4, 2, 2, 0.74)';
    ctx.fillRect(p.x - 2, p.y + p.height - 2, p.width + 4, 6);

    // 2. Front extruded basalt pillar face with ashlar masonry seams & floor-contact AO gradient
    const faceH = 15;
    const faceY = p.y + p.height - faceH;
    const faceGrad = ctx.createLinearGradient(p.x, faceY, p.x, p.y + p.height);
    faceGrad.addColorStop(0, '#271E1C');
    faceGrad.addColorStop(0.55, '#1B1413');
    faceGrad.addColorStop(1, '#0F0B0A');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(p.x, faceY, p.width, faceH);

    // Subtle vertical masonry flute seams on front face
    ctx.strokeStyle = 'rgba(6, 4, 4, 0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(p.x + p.width * 0.34, faceY);
    ctx.lineTo(p.x + p.width * 0.34, p.y + p.height);
    ctx.moveTo(p.x + p.width * 0.68, faceY);
    ctx.lineTo(p.x + p.width * 0.68, p.y + p.height);
    ctx.stroke();

    ctx.strokeStyle = '#0B0808';
    ctx.lineWidth = 1.6;
    ctx.strokeRect(p.x, faceY, p.width, faceH);

    // 3. Elevated beveled stone top cap catching directional warm rim-light
    const capY = p.y - 9;
    const capH = p.height - faceH + 9;
    const capGrad = ctx.createLinearGradient(
      cx + lx * p.width * 0.55,
      capY + capH * 0.5 + ly * capH * 0.55,
      cx - lx * p.width * 0.55,
      capY + capH * 0.5 - ly * capH * 0.55,
    );
    capGrad.addColorStop(0, '#473833');
    capGrad.addColorStop(0.52, '#2C2220');
    capGrad.addColorStop(1, '#1A1413');
    ctx.fillStyle = capGrad;
    ctx.beginPath();
    ctx.roundRect(p.x, capY, p.width, capH, 4);
    ctx.fill();

    // Inner chamfered stone bevel step on top cap
    ctx.strokeStyle = 'rgba(10, 7, 7, 0.55)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(p.x + 3.5, capY + 3.5, p.width - 7, capH - 7, 2.5);
    ctx.stroke();

    // Base stone bevel outline
    ctx.strokeStyle = PALETTE.basaltBorder;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(p.x, capY, p.width, capH, 4);
    ctx.stroke();

    // Directional warm rim-light highlight along the edges facing the nearest brazier!
    const rimA = 0.24 + 0.34 * lightAtten;
    ctx.strokeStyle = `rgba(${brR}, ${brG}, ${brB}, ${rimA})`;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    if (ly <= 0.25) {
      ctx.moveTo(p.x + 3, capY + 1);
      ctx.lineTo(p.x + p.width - 3, capY + 1);
    }
    if (ly >= -0.25) {
      ctx.moveTo(p.x + 3, capY + capH - 1);
      ctx.lineTo(p.x + p.width - 3, capY + capH - 1);
    }
    if (lx <= 0.25) {
      ctx.moveTo(p.x + 1, capY + 3);
      ctx.lineTo(p.x + 1, capY + capH - 3);
    }
    if (lx >= -0.25) {
      ctx.moveTo(p.x + p.width - 1, capY + 3);
      ctx.lineTo(p.x + p.width - 1, capY + capH - 3);
    }
    ctx.stroke();

    // Chipped top cracks with subtle bright inner catchlight lip
    ctx.strokeStyle = 'rgba(7, 4, 4, 0.8)';
    ctx.lineWidth = 1.45;
    ctx.beginPath();
    ctx.moveTo(p.x + p.width * 0.2, capY + 4);
    ctx.lineTo(p.x + p.width * 0.44, capY + capH * 0.44);
    ctx.lineTo(p.x + p.width * 0.33, capY + capH * 0.82);
    ctx.moveTo(p.x + p.width * 0.8, capY + capH - 4);
    ctx.lineTo(p.x + p.width * 0.62, capY + capH * 0.56);
    ctx.stroke();

    ctx.strokeStyle = `rgba(244, 237, 226, ${0.12 * lightAtten})`;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(p.x + p.width * 0.2 + 1, capY + 4.8);
    ctx.lineTo(p.x + p.width * 0.44 + 1, capY + capH * 0.44 + 0.8);
    ctx.stroke();

    // Kind-specific sculpted metallic ornament
    const cy = capY + capH * 0.5;
    if (p.kind === 'brazier_pedestal') {
      // Sculpted metallic bronze altar basin
      ctx.fillStyle = '#150F0E';
      ctx.beginPath();
      ctx.ellipse(cx, cy, p.width * 0.31, capH * 0.29, 0, 0, Math.PI * 2);
      ctx.fill();

      const rimGrad = ctx.createLinearGradient(cx - 16, cy - 10, cx + 16, cy + 10);
      rimGrad.addColorStop(0, PALETTE.emberHot);
      rimGrad.addColorStop(0.5, PALETTE.forgeBronze);
      rimGrad.addColorStop(1, '#5A3214');
      ctx.strokeStyle = rimGrad;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      const flick = 0.85 + 0.15 * Math.sin(time * 14);
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = PALETTE.ember;
      ctx.beginPath();
      ctx.arc(cx, cy - 2, 10.5 * flick, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.gold;
      ctx.beginPath();
      ctx.arc(cx, cy - 3, 5.8 * flick, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = PALETTE.ivory;
      ctx.beginPath();
      ctx.arc(cx, cy - 3.5, 2.5 * flick, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.kind === 'statue') {
      // Chiseled gilded obsidian relic sigil diamond
      const sigilGrad = ctx.createLinearGradient(cx - 9, cy - 9, cx + 9, cy + 9);
      sigilGrad.addColorStop(0, PALETTE.emberHot);
      sigilGrad.addColorStop(0.5, PALETTE.forgeBronze);
      sigilGrad.addColorStop(1, '#5E3416');
      ctx.fillStyle = sigilGrad;
      ctx.globalAlpha = 0.72;
      ctx.beginPath();
      ctx.moveTo(cx, cy - 9.5);
      ctx.lineTo(cx + 9.5, cy);
      ctx.lineTo(cx, cy + 9.5);
      ctx.lineTo(cx - 9.5, cy);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = 'rgba(244, 237, 226, 0.35)';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    ctx.restore();
  }

  private drawBraziers(ctx: CanvasRenderingContext2D, braziers: BrazierLight[], time: number): void {
    const cxArena = ARENA_WIDTH * 0.5;
    const cyArena = ARENA_HEIGHT * 0.5;

    for (let i = 0; i < braziers.length; i++) {
      const b = braziers[i];
      const flicker = this.reducedMotion
        ? 0.94
        : 0.88 +
          0.08 * Math.sin(time * 8.5 + b.phase) +
          0.04 * Math.sin(time * 19.3 + b.phase * 2.1);

      // 1. Iron wall sconce bowl with metallic bronze rim
      ctx.save();
      ctx.fillStyle = '#231A18';
      ctx.strokeStyle = PALETTE.forgeBronze;
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // 2. Dancing flame core
      ctx.globalCompositeOperation = 'lighter';
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y - 1.5, 5.2 * flicker, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = PALETTE.ivory;
      ctx.beginPath();
      ctx.arc(b.x, b.y - 2, 2.3 * flicker, 0, Math.PI * 2);
      ctx.fill();

      // 3. Subtle directional volumetric glow cone projecting inward from wall sconces
      const toCenterAngle = Math.atan2(cyArena - b.y, cxArena - b.x);
      const coneLen = b.radius * 1.05 * flicker;
      const coneSpread = 0.42;
      const tipX = b.x + Math.cos(toCenterAngle) * coneLen;
      const tipY = b.y + Math.sin(toCenterAngle) * coneLen;
      const coneGrad = ctx.createLinearGradient(b.x, b.y, tipX, tipY);
      coneGrad.addColorStop(0, b.color);
      coneGrad.addColorStop(0.42, b.color);
      coneGrad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.062 * flicker;
      ctx.fillStyle = coneGrad;
      ctx.beginPath();
      ctx.moveTo(b.x, b.y);
      ctx.lineTo(
        b.x + Math.cos(toCenterAngle - coneSpread) * coneLen,
        b.y + Math.sin(toCenterAngle - coneSpread) * coneLen,
      );
      ctx.lineTo(
        b.x + Math.cos(toCenterAngle + coneSpread) * coneLen,
        b.y + Math.sin(toCenterAngle + coneSpread) * coneLen,
      );
      ctx.closePath();
      ctx.fill();

      // 4. Warm radial light pool cast onto nearby floor & walls
      const lightR = b.radius * flicker;
      const grad = ctx.createRadialGradient(b.x, b.y, 4, b.x, b.y, lightR);
      grad.addColorStop(0, b.color);
      grad.addColorStop(0.35, b.color);
      grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.globalAlpha = 0.135 * flicker;
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(b.x, b.y, lightR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  /**
   * Computes slanted diagonal volumetric skylight shafts (God Rays) for the current frame.
   * Shared with VfxManager.renderDustMotes so floating dust motes visibly bloom when passing through each ray!
   */
  private computeVolumetricShafts(snapshot: RenderSnapshot, time: number): VolumetricShaft[] {
    const swayMul = this.reducedMotion ? 0 : 1;
    const eclipseBoost = snapshot.eclipseIntensity * 0.032;

    // Strictly zero purple/violet skylight hues per Act
    const primaryColor =
      snapshot.act === 2
        ? PALETTE.volt
        : snapshot.act === 3
          ? PALETTE.crimson
          : PALETTE.emberHot;
    const secondaryColor =
      snapshot.act === 2
        ? PALETTE.frost
        : snapshot.act === 3
          ? PALETTE.gold
          : PALETTE.gold;

    const specs = this.mobileMode
      ? [
          { topX: 190, slantX: 155, halfW: 64, phase: 0.3, alpha: 0.068, col: primaryColor },
          { topX: 488, slantX: 162, halfW: 78, phase: 2.1, alpha: 0.078, col: secondaryColor },
          { topX: 745, slantX: 148, halfW: 58, phase: 4.0, alpha: 0.064, col: primaryColor },
        ]
      : [
          { topX: 150, slantX: 152, halfW: 58, phase: 0.2, alpha: 0.066, col: primaryColor },
          { topX: 390, slantX: 166, halfW: 74, phase: 1.8, alpha: 0.078, col: secondaryColor },
          { topX: 615, slantX: 158, halfW: 66, phase: 3.3, alpha: 0.072, col: primaryColor },
          { topX: 810, slantX: 140, halfW: 52, phase: 4.9, alpha: 0.058, col: secondaryColor },
        ];

    const shafts: VolumetricShaft[] = [];
    for (let i = 0; i < specs.length; i++) {
      const s = specs[i];
      const sway = Math.sin(time * 0.48 + s.phase) * 14 * swayMul;
      const breath = 0.84 + 0.16 * Math.sin(time * 0.82 + s.phase * 1.4) * swayMul;
      shafts.push({
        topX: s.topX + sway * 0.35,
        topY: -16,
        botX: s.topX + s.slantX + sway,
        botY: ARENA_HEIGHT - 64,
        halfWidth: s.halfW,
        color: s.col,
        alpha: clamp((s.alpha + eclipseBoost) * breath, 0.045, 0.13),
      });
    }
    return shafts;
  }

  /**
   * Renders slanted diagonal volumetric skylight God Rays + radiant Twin Portal Door floor beams.
   * Uses soft multi-stop additive gradients at refined low alpha so atmosphere deepens without obscuring combat.
   */
  private drawVolumetricGodRays(
    ctx: CanvasRenderingContext2D,
    snapshot: RenderSnapshot,
    shafts: VolumetricShaft[],
    time: number,
  ): void {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';

    // 1. Slanted overhead dungeon / Bloodmoon skylight shafts
    for (let i = 0; i < shafts.length; i++) {
      const sh = shafts[i];
      const [r, g, b] = hexToRgbTuple(sh.color);
      const topHalf = sh.halfWidth * 0.62;
      const botHalf = sh.halfWidth * 1.38;

      const grad = ctx.createLinearGradient(sh.topX, sh.topY, sh.botX, sh.botY);
      grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, ${sh.alpha * 1.25})`);
      grad.addColorStop(0.28, `rgba(${r}, ${g}, ${b}, ${sh.alpha * 0.92})`);
      grad.addColorStop(0.72, `rgba(244, 237, 226, ${sh.alpha * 0.36})`);
      grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(sh.topX - topHalf, sh.topY);
      ctx.lineTo(sh.topX + topHalf, sh.topY);
      ctx.lineTo(sh.botX + botHalf, sh.botY);
      ctx.lineTo(sh.botX - botHalf, sh.botY);
      ctx.closePath();
      ctx.fill();

      // Soft inner core luminance spine (feathered double-pass avoids hard polygon edges)
      const coreGrad = ctx.createLinearGradient(sh.topX, sh.topY, sh.botX, sh.botY * 0.88);
      coreGrad.addColorStop(0, `rgba(244, 237, 226, ${sh.alpha * 0.55})`);
      coreGrad.addColorStop(0.45, `rgba(${r}, ${g}, ${b}, ${sh.alpha * 0.4})`);
      coreGrad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0)`);
      ctx.fillStyle = coreGrad;
      ctx.beginPath();
      ctx.moveTo(sh.topX - topHalf * 0.42, sh.topY);
      ctx.lineTo(sh.topX + topHalf * 0.42, sh.topY);
      ctx.lineTo(sh.botX + botHalf * 0.46, sh.botY * 0.88);
      ctx.lineTo(sh.botX - botHalf * 0.46, sh.botY * 0.88);
      ctx.closePath();
      ctx.fill();
    }

    // 2. Radiant Volumetric Portal Beams spilling diagonally onto the floor when Twin Portal Doors open!
    for (let i = 0; i < snapshot.doors.length; i++) {
      const door = snapshot.doors[i];
      const open = clamp(door.openProgress, 0, 1);
      if (open <= 0.05) continue;

      const dcx = door.x + door.width * 0.5;
      const dby = door.y + door.height;
      const pulse = this.reducedMotion
        ? 0.9
        : 0.82 + 0.18 * Math.sin(time * 4.4 + (door.side === 'left' ? 0 : 1.7));
      const [dr, dg, db] = hexToRgbTuple(door.accent);
      const beamLen = 185 * open;
      const drift = door.side === 'left' ? 18 : -18;

      const pGrad = ctx.createLinearGradient(dcx, dby - 6, dcx + drift, dby + beamLen);
      pGrad.addColorStop(0, `rgba(244, 237, 226, ${0.14 * open * pulse})`);
      pGrad.addColorStop(0.24, `rgba(${dr}, ${dg}, ${db}, ${0.125 * open * pulse})`);
      pGrad.addColorStop(0.7, `rgba(${dr}, ${dg}, ${db}, ${0.045 * open * pulse})`);
      pGrad.addColorStop(1, `rgba(${dr}, ${dg}, ${db}, 0)`);

      ctx.fillStyle = pGrad;
      ctx.beginPath();
      ctx.moveTo(door.x + 10, dby - 4);
      ctx.lineTo(door.x + door.width - 10, dby - 4);
      ctx.lineTo(door.x + door.width + 44 + drift, dby + beamLen);
      ctx.lineTo(door.x - 44 + drift, dby + beamLen);
      ctx.closePath();
      ctx.fill();
    }

    ctx.restore();
  }

  private resolveAutoAimRadius(snapshot: RenderSnapshot, target: AutoAimTarget): number {
    if (typeof target.radius === 'number') return target.radius;
    if (target.kind === 'projectile') {
      let bestDist = 18;
      let bestR = 9;
      for (let i = 0; i < snapshot.projectiles.length; i++) {
        const p = snapshot.projectiles[i];
        const d = Math.hypot(p.x - target.x, p.y - target.y);
        if (d < bestDist) {
          bestDist = d;
          bestR = p.radius;
        }
      }
      return bestR;
    }
    let bestDist = 24;
    let bestR = 22;
    for (let i = 0; i < snapshot.enemies.length; i++) {
      const e = snapshot.enemies[i];
      if (!e.alive) continue;
      const d = Math.hypot(e.x - target.x, e.y - target.y);
      if (d < bestDist) {
        bestDist = d;
        bestR = e.radius;
      }
    }
    for (let i = 0; i < snapshot.bosses.length; i++) {
      const b = snapshot.bosses[i];
      if (!b.alive) continue;
      const d = Math.hypot(b.x - target.x, b.y - target.y);
      if (d < bestDist) {
        bestDist = d;
        bestR = b.radius;
      }
    }
    return bestR;
  }

  private isProjectileParryReady(proj: Projectile, player: PlayerState): boolean {
    if (proj.owner !== 'enemy' || proj.parried || !player.alive || player.burrowState !== 'none') {
      return false;
    }
    const dx = player.x - proj.x;
    const dy = player.y - proj.y;
    const dist = Math.hypot(dx, dy);
    if (dist > 140 || dist < 1) return false;
    const spd = Math.hypot(proj.vx, proj.vy);
    if (spd < 1) return false;
    const dot = (proj.vx * dx + proj.vy * dy) / (spd * dist);
    return dot > 0.2;
  }

  public render(snapshot: RenderSnapshot, dt = 1 / 60): void {
    const safeDt = clamp(dt, 0, 0.05);
    const liveW = Math.round(this.canvas.clientWidth || 0);
    const liveH = Math.round(this.canvas.clientHeight || 0);
    if (liveW > 0 && liveH > 0 && (liveW !== this.cssWidth || liveH !== this.cssHeight)) {
      this.resize();
    }

    this.vfx.update(safeDt, snapshot);
    this.updateWaterRipples(safeDt, snapshot);

    // Tick desktop hit-confirm pulse & smooth under-hero dash pip visibility
    if (this.hitConfirmTimer > 0) {
      this.hitConfirmTimer = Math.max(0, this.hitConfirmTimer - safeDt);
    }
    if (snapshot.phase === 'playing' && snapshot.player.alive) {
      if (snapshot.player.dashCharges < snapshot.player.maxDashCharges) {
        this.dashIndicatorAlpha = Math.min(1, this.dashIndicatorAlpha + safeDt * 12);
      } else {
        this.dashIndicatorAlpha = Math.max(0, this.dashIndicatorAlpha - safeDt * 2.2);
      }
    } else {
      this.dashIndicatorAlpha = 0;
    }

    // Smoothly fade Room 1-1 ground chalk hints in/out; hide immediately when hints disabled, in later/boss rooms, or once doors open
    const isRoom1Tutorial =
      snapshot.act === 1 && snapshot.roomInAct === 1 && !snapshot.arena.isBossArena;
    if (!this.showHints || !isRoom1Tutorial || snapshot.roomCleared || snapshot.doorsOpen) {
      this.hintAlpha = 0;
    } else {
      const targetHint = snapshot.showGroundHints && snapshot.phase === 'playing' ? 1 : 0;
      this.hintAlpha += (targetHint - this.hintAlpha) * Math.min(1, safeDt * 4.5);
    }

    const ctx = this.ctx;
    ctx.save();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Deep basalt surround fill for any aspect-ratio margin
    ctx.fillStyle = PALETTE.basaltDeep;
    ctx.fillRect(0, 0, this.cssWidth, this.cssHeight);

    // Apply responsive canonical 960x600 transform + directional screen shake + impact zoom punch
    const shake = this.vfx.getShakeOffset();
    const zoom = 1 + (this.reducedMotion ? 0 : this.vfx.getZoomPunch());

    ctx.translate(
      this.offsetX + (ARENA_WIDTH * this.scale) * 0.5 + shake.x * this.scale,
      this.offsetY + (ARENA_HEIGHT * this.scale) * 0.5 + shake.y * this.scale,
    );
    ctx.scale(this.scale * zoom, this.scale * zoom);
    ctx.translate(-ARENA_WIDTH * 0.5, -ARENA_HEIGHT * 0.5);

    // Clip to canonical arena bounds
    ctx.beginPath();
    ctx.rect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);
    ctx.clip();

    const time = snapshot.elapsedTime;

    // 1. Static Pre-Baked PBR Basalt Dungeon Backdrop (directional bevels, grain, scratches, wet rims)
    const backdrop = this.ensureBackdropCache(snapshot.arena);
    ctx.drawImage(backdrop, 0, 0);

    // 1.5. Shallow Blood-Water Puddles & Polished Obsidian Altar with Real-Time Planar Reflections & Ripples
    this.drawPuddlesAndReflections(ctx, snapshot, time);

    // 2. Room 1 Diegetic Ground-Chalk Control Hints
    this.drawGroundHints(ctx, snapshot);

    // 3. Persistent Floor Decals (scorch marks, slash grooves, craters, blood marks)
    this.vfx.renderFloorLayer(ctx, snapshot.decals);

    // 4. Physical Animated Twin Portal Doors on Top Wall
    for (let i = 0; i < snapshot.doors.length; i++) {
      this.drawPortalDoor(ctx, snapshot.doors[i], time, snapshot.player.x, snapshot.player.y);
    }

    // 5. Telegraphed Danger Zones & Floor Hazards (crystal-clear above floor & reflections!)
    for (let i = 0; i < snapshot.hazards.length; i++) {
      this.drawHazard(ctx, snapshot.hazards[i], time);
    }

    // 6. Under-Entity VFX (ghost dash afterimages, ground shockwave rings)
    this.vfx.renderUnderEntityLayer(ctx);

    // 7. Pickups (gold coins, heal crystals, bloodmoon ult orbs)
    for (let i = 0; i < snapshot.pickups.length; i++) {
      drawPickup(ctx, snapshot.pickups[i], time);
    }

    // 8. Y-Sorted Beveled 3D Pillars, Player, Enemies, and Bosses for crisp 2.5D overlap
    type DrawItem = { sortY: number; draw: () => void };
    const drawList: DrawItem[] = [];
    const seenUids = new Set<number>();

    for (let i = 0; i < snapshot.arena.pillars.length; i++) {
      const p = snapshot.arena.pillars[i];
      drawList.push({
        sortY: p.y + p.height,
        draw: () => this.drawPillar(ctx, p, time, snapshot.arena.braziers),
      });
    }

    if (snapshot.phase !== 'title') {
      drawList.push({
        sortY: snapshot.player.y + snapshot.player.radius * 0.6,
        draw: () => drawPlayer(ctx, snapshot.player, time, false, this.dashIndicatorAlpha),
      });
    }

    for (let i = 0; i < snapshot.enemies.length; i++) {
      const e = snapshot.enemies[i];
      if (!e.alive || seenUids.has(e.uid)) continue;
      seenUids.add(e.uid);
      drawList.push({
        sortY: e.y + e.radius * 0.6,
        draw: () => drawEnemy(ctx, e, time, this.mobileMode),
      });
    }

    for (let i = 0; i < snapshot.bosses.length; i++) {
      const b = snapshot.bosses[i];
      if (!b.alive || seenUids.has(b.uid)) continue;
      seenUids.add(b.uid);
      drawList.push({
        sortY: b.y + b.radius * 0.6,
        draw: () => drawBoss(ctx, b, time),
      });
    }

    drawList.sort((a, b) => a.sortY - b.sortY);
    for (let i = 0; i < drawList.length; i++) {
      drawList[i].draw();
    }

    // 9. Sweeping Glowing Crescent Slash Arcs
    for (let i = 0; i < snapshot.slashArcs.length; i++) {
      drawSlashArc(ctx, snapshot.slashArcs[i]);
    }

    // 10. Blazing Projectiles with Trails, Parry-Window Cross-Star Glint & Supercharged Parried Glow
    for (let i = 0; i < snapshot.projectiles.length; i++) {
      const proj = snapshot.projectiles[i];
      const parryReady =
        snapshot.phase === 'playing' && this.isProjectileParryReady(proj, snapshot.player);
      drawProjectile(ctx, proj, time, this.mobileMode, parryReady);
    }

    // 10.5. Auto-Aim / Parry-Lock Target Reticle (works on both mobile touch & desktop smart auto-aim)
    if (this.autoAimTarget && snapshot.phase === 'playing') {
      const targetR = this.resolveAutoAimRadius(snapshot, this.autoAimTarget);
      drawAutoAimReticle(ctx, this.autoAimTarget, time, targetR);
    }

    // 11. Flickering Wall Braziers, Directional Glow Cones & Warm Radial Light Pools
    this.drawBraziers(ctx, snapshot.arena.braziers, time);

    // 11.5. Volumetric Skylight God Rays, Portal Beams & Illuminated Dust Motes
    const shafts = this.computeVolumetricShafts(snapshot, time);
    this.drawVolumetricGodRays(ctx, snapshot, shafts, time);
    this.vfx.renderDustMotes(ctx, snapshot, shafts);

    // 11.8. Atmospheric Perspective Perimeter Mist (hugs outer walls; central combat pit stays crystal-clear!)
    this.vfx.renderPerimeterMist(ctx, snapshot);

    // 12. Over-Entity VFX (sparks, jagged lightning bolts, upper shockwaves, crisp floating combat text)
    this.vfx.renderOverEntityLayer(ctx);

    // 13. Atmospheric Depth Perspective Vignette (softly recedes outer stone walls while keeping center crisp)
    const vig = ctx.createRadialGradient(
      ARENA_WIDTH * 0.5,
      ARENA_HEIGHT * 0.5,
      ARENA_HEIGHT * 0.37,
      ARENA_WIDTH * 0.5,
      ARENA_HEIGHT * 0.5,
      ARENA_WIDTH * 0.65,
    );
    vig.addColorStop(0, 'rgba(0, 0, 0, 0)');
    vig.addColorStop(0.68, 'rgba(8, 5, 5, 0.12)');
    vig.addColorStop(1, 'rgba(6, 3, 4, 0.46)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, ARENA_WIDTH, ARENA_HEIGHT);

    // 14. Screen-Level Post-FX (Bloodmoon Eclipse, Bullet-Time Edge, Low-HP Heartbeat, Cinematic DOF, Flashes, Portal Veil)
    this.vfx.renderScreenOverlay(ctx, ARENA_WIDTH, ARENA_HEIGHT, snapshot);

    // 14.5. Sleek Desktop Tactical Aim Crosshair + Expanding Hit-Confirm Pulse (always crisp above vignettes)
    if (
      !this.mobileMode &&
      this.pointerArenaPos &&
      !this.autoAimTarget &&
      snapshot.phase === 'playing'
    ) {
      const hitConfirm =
        this.hitConfirmTimer > 0 && this.hitConfirmDuration > 0
          ? {
              progress: clamp(1 - this.hitConfirmTimer / this.hitConfirmDuration, 0, 1),
              kind: this.hitConfirmKind,
            }
          : null;
      drawDesktopCrosshair(ctx, this.pointerArenaPos, time, hitConfirm);
    }

    ctx.restore();
  }
}
