import * as THREE from 'three';
import { AimTarget, GameRenderer } from '../render/gameRenderer';
import { chainTitle, KILL_LOOKS, KillChain, KillFx } from './killFx';
import { ARENA_HEIGHT, ARENA_WIDTH, CombatEvent, ElementId, EnemyInstance, GameSettings, PALETTE, QualityPreset, RenderSnapshot, Vec2 } from '../types';
import { BurstOptions, CombatEffects } from './effects';
import { Environment } from './environment';
import { ChestModel } from './chest';
import { comboTier } from '../engine/combat';
import { heroJobs, HeroModel } from './hero';
import { BloodMoon } from './bloodMoon';
import { createActorMaterial, PartBuilder } from './parts';
import { glbLibrary } from './glbAssets';
import { ENEMY_MODEL_IDS, enemyJobs, EnemyModel } from './models';
import { Overlay } from './overlay';
import { GradeState, PostPipeline, PostQuality } from './post';
import { frameArena } from './framing';
import { EarlyGl, GL_ATTRIBUTES, STONE_SIZE } from './early';
import { AIM_HEIGHT, clamp, damp, HALF_D, HALF_W, lerp, wl, wx, wz } from './space';

type Tier = Exclude<QualityPreset, 'auto'>;

interface TierDef extends PostQuality {
  maxDpr: number;
  shadow: number;
  lights: number;
  reflection: number;
  texture: number;
  particles: number;
}

const TIERS: Record<Tier, TierDef> = {
  high: { maxDpr: 1.5, samples: 4, bloom: true, dofTaps: 28, shaftSteps: 18, shaftOcclusion: true, shadow: 2048, lights: 6, reflection: 0.6, texture: STONE_SIZE.high, particles: 1100 },
  medium: { maxDpr: 1.15, samples: 4, bloom: true, dofTaps: 14, shaftSteps: 10, shaftOcclusion: true, shadow: 1024, lights: 4, reflection: 0.4, texture: STONE_SIZE.medium, particles: 700 },
  low: { maxDpr: 0.8, samples: 0, bloom: true, dofTaps: 0, shaftSteps: 6, shaftOcclusion: false, shadow: 1024, lights: 2, reflection: 0, texture: STONE_SIZE.low, particles: 350 },
};

const ELEMENT_COLORS: Record<ElementId, string> = { ember: PALETTE.ember, volt: PALETTE.volt, frost: PALETTE.frost, blood: PALETTE.crimsonBright };
const FOV = 30;
const TILT = (56 * Math.PI) / 180;
const MOON = new THREE.Vector3(-0.42, 0.78, -0.46).normalize();

/** Software rasterisers cannot run this renderer at a playable speed. */
function isSoftwareGl(gl: WebGLRenderingContext | WebGL2RenderingContext): boolean {
  const ext = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  return /swiftshader|llvmpipe|softpipe|basic render/i.test(name);
}

/** Starts unpacking the hero's model; the renderer's warm-up waits on the same job. */
export function preloadHero(): void {
  void glbLibrary.load('hero');
}

export interface Renderer3DOptions {
  settings: GameSettings;
  mobile: boolean;
  /** Run even on a software rasteriser. */
  force?: boolean;
  /** A context opened while the renderer was still downloading. */
  gl?: EarlyGl | null;
  onLost: () => void;
}

export class Renderer3D implements GameRenderer {
  private readonly glCanvas: HTMLCanvasElement;
  private readonly gl: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1.6, 0.5, 90);
  /** The camera without shake or recoil: what the mouse points through. */
  private readonly aimCamera = new THREE.PerspectiveCamera(FOV, 1.6, 0.5, 90);
  private readonly mirror = new THREE.PerspectiveCamera(FOV, 1.6, 0.5, 90);
  private readonly moon = new THREE.DirectionalLight('#ffffff', 2.4);
  private readonly hemi = new THREE.HemisphereLight('#ffffff', '#222222', 0.9);
  private readonly heroLight = new THREE.PointLight('#ffd9b0', 5, 6.5, 1.6);
  private readonly burstLight = new THREE.PointLight('#ffffff', 0, 11, 1.4);
  private readonly hero = new HeroModel();
  private readonly overlay: Overlay;
  private readonly envMap: THREE.WebGLRenderTarget;
  private readonly enemies = new Map<number, EnemyModel>();
  private dying: EnemyModel[] = [];
  private readonly echo = new HeroModel(true);
  private readonly chest = new ChestModel();
  /** Force of recent killing blows, by enemy. */
  private readonly flings = new Map<number, Extract<CombatEvent, { type: 'enemy_die' }>>();
  private kills!: KillFx;
  private readonly chain = new KillChain();
  private callout: { x: number; y: number; n: number } | null = null;
  private tier3 = 0;

  private tier: Tier = 'high';
  private env!: Environment;
  private fx!: CombatEffects;
  private post!: PostPipeline;
  private bloodMoon?: BloodMoon;
  private moonShow = 0;
  private mirrorRT: THREE.WebGLRenderTarget | null = null;

  private width = 1;
  private height = 1;
  private overlayDpr = 1;
  private settings: GameSettings;
  private mobile: boolean;
  private time = 0;
  private readonly calmMotion: boolean;

  private readonly camTarget = new THREE.Vector3();
  private readonly camOffset = new THREE.Vector3(0, 20, 14);
  private snapCamera = true;
  private portraitShift = -0.03;
  private heroAt: Vec2 = { x: 0, y: 0 };
  private trauma = 0;
  private punch = 0;
  private readonly kick = new THREE.Vector3();
  /** Seconds a menu has covered the arena. */
  private covered = 0;
  /** The last cut of a flurry, shown as a double of the hero. */
  private flicker: { x: number; y: number; angle: number; age: number } | null = null;
  private focusTimer = 0;
  private flashAmount = 0;
  private edgeAmount = 0;
  private aberration = 0;
  private fade = 0;
  private roomKey = '';
  private lastX = 0;
  private lastZ = 0;
  private stepDist = 0;
  private emberClock = 0;

  // Adaptive resolution
  private scale = 1;
  private slowTime = 0;
  private frameAvg = 1 / 60;
  private warmup = 1.5;
  private destroyed = false;

  private readonly grade: GradeState = {
    time: 0, focus: new THREE.Vector3(), blur: 0, flash: new THREE.Color(), flashAmount: 0, edge: new THREE.Color(), edgeAmount: 0,
    desaturate: 0, aberration: 0, fade: 0, haze: new THREE.Color(), shaft: new THREE.Color(), shaftPower: 1,
  };

  constructor(private readonly canvas: HTMLCanvasElement, private readonly options: Renderer3DOptions) {
    this.settings = { ...options.settings };
    this.mobile = options.mobile;
    this.calmMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    this.glCanvas = options.gl?.canvas ?? document.createElement('canvas');
    this.glCanvas.className = 'gl-canvas';
    this.glCanvas.setAttribute('aria-hidden', 'true');
    this.gl = new THREE.WebGLRenderer({ canvas: this.glCanvas, context: options.gl?.context, ...GL_ATTRIBUTES });
    if (!options.force && isSoftwareGl(this.gl.getContext())) {
      this.gl.dispose();
      throw new Error('Software WebGL: using the 2D renderer');
    }
    this.gl.toneMapping = THREE.NoToneMapping;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.gl.shadowMap.autoUpdate = false;
    this.gl.info.autoReset = false;

    this.camera.layers.enable(1);
    this.scene.background = new THREE.Color('#05070a');
    this.envMap = this.bakeEnvironmentMap();
    this.scene.environment = this.envMap.texture;
    this.scene.environmentIntensity = 0.5;

    this.moon.position.copy(MOON).multiplyScalar(24);
    this.moon.castShadow = true;
    const sc = this.moon.shadow.camera;
    sc.left = -14;
    sc.right = 14;
    sc.top = 11;
    sc.bottom = -11;
    sc.near = 4;
    sc.far = 44;
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.03;
    this.moon.shadow.radius = 1.8;
    this.scene.add(this.moon, this.moon.target, this.hemi, this.heroLight, this.burstLight, this.hero.root, this.echo.root, this.chest.root);

    this.tier = this.pickTier();
    this.build();

    // Taking the 2D context last keeps the canvas usable by the fallback if anything above throws
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('2D overlay context unavailable');
    this.overlay = new Overlay(ctx);
    this.overlay.steady = this.projector(this.aimCamera);
    canvas.parentElement?.insertBefore(this.glCanvas, canvas);
    canvas.classList.add('is-overlay');
    this.glCanvas.addEventListener('webglcontextlost', this.handleLost);
    this.setSettings(options.settings);
    this.resize();
  }

  private readonly handleLost = (e: Event): void => {
    e.preventDefault();
    this.options.onLost();
  };

  get info(): { tier: Tier; scale: number; calls: number; triangles: number; frameMs: number } {
    return { tier: this.tier, scale: this.scale, calls: this.gl.info.render.calls, triangles: this.gl.info.render.triangles, frameMs: this.frameAvg * 1000 };
  }

  private pickTier(): Tier {
    if (this.settings.quality !== 'auto') return this.settings.quality;
    return this.mobile ? 'medium' : 'high';
  }

  /** Small studio of soft panels, so metal has something believable to reflect. */
  private bakeEnvironmentMap(): THREE.WebGLRenderTarget {
    const s = new THREE.Scene();
    s.background = new THREE.Color('#0b1016');
    const geo = new THREE.PlaneGeometry(1, 1);
    const mats: THREE.Material[] = [];
    const panel = (color: string, power: number, w: number, h: number, p: [number, number, number]) => {
      const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide });
      const m = new THREE.Mesh(geo, mat);
      mats.push(mat);
      m.position.set(...p);
      m.scale.set(w, h, 1);
      m.lookAt(0, 0, 0);
      s.add(m);
    };
    panel('#b9d4ec', 5, 7, 4, [-5, 9, -6]);
    panel('#ff9a55', 6, 2, 3, [9, 1.5, -3]);
    panel('#ff8040', 5, 2, 3, [-9, 1.5, 3]);
    panel('#5d7690', 1.6, 14, 3, [0, 3, 10]);
    panel('#2a201b', 1, 20, 20, [0, -8, 0]);
    const pmrem = new THREE.PMREMGenerator(this.gl);
    const rt = pmrem.fromScene(s, 0.05);
    pmrem.dispose();
    geo.dispose();
    mats.forEach((m) => m.dispose());
    return rt;
  }

  private build(): void {
    const q = TIERS[this.tier];
    if (this.env) {
      this.env.root.removeFromParent();
      this.fx.root.removeFromParent();
      this.env.dispose();
      this.kills.dispose();
      this.fx.dispose();
      this.post.dispose();
      this.mirrorRT?.dispose();
      this.bloodMoon?.dispose();
    }
    this.env = new Environment(q.texture, Math.min(8, this.gl.capabilities.getMaxAnisotropy()), q.lights);
    this.fx = new CombatEffects(this.env.noise, q.particles);
    this.fx.highContrast = this.settings.highContrastBullets;
    this.kills = new KillFx(this.fx, this.env.noise);
    this.fx.root.add(this.kills.root);
    this.tuneKills();
    this.post = new PostPipeline(this.gl, this.env.noise, this.env.pillarBoxes, MOON, q);
    this.bloodMoon = new BloodMoon(this.env.noise);
    this.scene.add(this.env.root, this.fx.root, this.bloodMoon.root);
    this.mirrorRT = q.reflection > 0 ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType }) : null;
    this.env.floorUniforms.uReflect.value = this.mirrorRT?.texture ?? null;
    this.env.floorUniforms.uReflectOn.value = this.mirrorRT ? 1 : 0;
    this.moon.shadow.mapSize.set(q.shadow, q.shadow);
    this.moon.shadow.map?.dispose();
    this.moon.shadow.map = null;
    this.roomKey = '';
    this.warmup = 1.5;
    this.slowTime = 0;
  }

  // ---------------------------------------------------------------- GameRenderer

  resize(): void {
    const rect = this.canvas.parentElement?.getBoundingClientRect() ?? this.canvas.getBoundingClientRect();
    this.width = Math.max(1, Math.round(rect.width));
    this.height = Math.max(1, Math.round(rect.height));
    this.overlayDpr = Math.min(window.devicePixelRatio || 1, this.mobile ? 1.5 : 2);
    this.covered = 0;
    this.canvas.width = Math.round(this.width * this.overlayDpr);
    this.canvas.height = Math.round(this.height * this.overlayDpr);
    this.applyResolution();
    this.snapCamera = true;
  }

  private applyResolution(): void {
    const q = TIERS[this.tier];
    let dpr = Math.min(window.devicePixelRatio || 1, q.maxDpr) * this.scale;
    // Cap total pixels so 4K monitors do not pay for detail nobody sees
    dpr = Math.min(dpr, Math.sqrt(3_200_000 / (this.width * this.height)));
    const w = Math.max(2, Math.round(this.width * dpr));
    const h = Math.max(2, Math.round(this.height * dpr));
    this.gl.setPixelRatio(1);
    this.gl.setSize(w, h, false);
    this.post.setSize(w, h);
    this.mirrorRT?.setSize(Math.max(2, Math.round(w * q.reflection)), Math.max(2, Math.round(h * q.reflection)));
  }

  clientToArena(clientX: number, clientY: number): Vec2 {
    const rect = this.canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return { x: ARENA_WIDTH / 2, y: ARENA_HEIGHT / 2 };
    const ndc = new THREE.Vector3(((clientX - rect.left) / rect.width) * 2 - 1, 1 - ((clientY - rect.top) / rect.height) * 2, 0.5);
    const eye = this.aimCamera.position;
    ndc.unproject(this.aimCamera).sub(eye);
    const t = ndc.y < -1e-4 ? (AIM_HEIGHT - eye.y) / ndc.y : 200;
    return {
      x: clamp((eye.x + ndc.x * t) * 40 + ARENA_WIDTH / 2, 0, ARENA_WIDTH),
      y: clamp((eye.z + ndc.z * t) * 40 + ARENA_HEIGHT / 2, 0, ARENA_HEIGHT),
    };
  }

  setSettings(partial: Partial<GameSettings>): void {
    this.settings = { ...this.settings, ...partial };
    this.covered = 0;
    this.fx.highContrast = this.settings.highContrastBullets;
    this.tuneKills();
    this.overlay.showNumbers = this.settings.showDamageNumbers;
    if (partial.quality !== undefined) {
      const next = this.pickTier();
      const explicit = partial.quality !== 'auto';
      if (next !== this.tier && (explicit || this.scale === 1)) {
        this.tier = next;
        this.scale = 1;
        this.build();
        this.applyResolution();
      }
    }
  }

  setMobileMode(enabled: boolean): void {
    this.mobile = enabled;
    this.overlay.mobile = enabled;
  }

  setAutoAimTarget(target: AimTarget | null): void {
    this.overlay.aim = target;
  }

  setPointerArenaPos(pos: Vec2 | null): void {
    this.overlay.pointer = pos;
  }

  resetEffects(): void {
    this.fx.clear();
    this.kills.clear();
    this.overlay.clear();
    this.dying.forEach((m) => m.dispose());
    this.dying = [];
    this.covered = 0;
    this.flicker = null;
    this.kick.set(0, 0, 0);
    this.trauma = this.punch = this.focusTimer = this.flashAmount = this.edgeAmount = this.aberration = 0;
    this.chain.clear();
    this.hero.revive();
  }

  destroy(): void {
    this.destroyed = true;
    this.glCanvas.removeEventListener('webglcontextlost', this.handleLost);
    this.resetEffects();
    this.enemies.forEach((m) => m.dispose());
    this.enemies.clear();
    this.hero.dispose();
    this.echo.dispose();
    this.chest.dispose();
    this.env.dispose();
    this.kills.dispose();
    this.fx.dispose();
    this.post.dispose();
    this.mirrorRT?.dispose();
    this.bloodMoon?.dispose();
    this.moon.shadow.map?.dispose();
    this.envMap.dispose();
    this.gl.dispose();
    this.glCanvas.remove();
    this.canvas.classList.remove('is-overlay');
  }

  // ---------------------------------------------------------------- Events

  private tuneKills(): void {
    this.kills.amount = { high: 1, medium: 0.75, low: 0.45 }[this.tier] * (this.calmMotion ? 0.5 : 1);
    this.kills.light = this.settings.reduceFlashes ? 0.35 : 1;
  }

  private shake(amount: number): void {
    if (this.settings.screenShake) this.trauma = Math.min(1, this.trauma + amount);
  }

  /** Recoil of the camera against a blow, in world units, with a slight zoom. */
  private recoil(angle: number, amount: number, zoom = 0.025): void {
    if (!this.settings.screenShake) return;
    const k = this.calmMotion ? 0.3 : 1;
    this.kick.set(-Math.cos(angle) * amount * k, 0, -Math.sin(angle) * amount * k);
    this.punch = Math.max(this.punch, zoom * k);
  }

  private flash(color: string, amount: number): void {
    const k = this.settings.reduceFlashes || this.calmMotion ? 0.12 : 0.5;
    if (amount * k < this.flashAmount) return;
    this.grade.flash.set(color);
    this.flashAmount = amount * k;
  }

  private edge(color: string, amount: number): void {
    this.grade.edge.set(color);
    this.edgeAmount = amount * (this.settings.reduceFlashes ? 0.5 : 1);
  }

  private glow(x: number, y: number, color: string, power: number): void {
    this.burstLight.position.set(wx(x), 1.3, wz(y));
    this.burstLight.color.set(color);
    this.burstLight.intensity = Math.min(18, Math.max(this.burstLight.intensity, power * (this.settings.reduceFlashes ? 0.25 : 0.6)));
  }

  private sparks(x: number, y: number, count: number, color: string, speed: [number, number], extra: Partial<BurstOptions> = {}): void {
    this.fx.sparks.burst({ x: wx(x), y: 0.75, z: wz(y), count, color, speed, size: [0.07, 0.15], life: [0.18, 0.45], power: 1.6, ...extra }, TIERS[this.tier].particles / 1100 + 0.15);
  }

  private debris(x: number, y: number, count: number, color: string, speed: [number, number], extra: Partial<BurstOptions> = {}): void {
    this.fx.dust.burst({ x: wx(x), y: 0.4, z: wz(y), count, color, speed, size: [0.07, 0.17], life: [0.3, 0.7], lift: 4, ...extra });
  }

  private smoke(x: number, y: number, count: number, speed: [number, number]): void {
    this.debris(x, y, count, '#4a4542', speed, { size: [0.5, 1.1], life: [0.4, 0.85], lift: 0.8, gravity: -0.4, y: 0.25 });
  }

  private text(x: number, y: number, text: string, color: string, size: number, bold = false, life = 0.7, h?: number): void {
    this.overlay.addText(x, y, text, color, size, bold, life, h);
  }

  ingestEvents(events: CombatEvent[]): void {
    this.callout = null;
    for (const ev of events) this.ingest(ev);
    const c = this.callout as { x: number; y: number; n: number } | null;
    const title = c && chainTitle(c.n);
    if (c && title) this.text(c.x, c.y, title, c.n >= 5 ? PALETTE.crimsonBright : PALETTE.gold, Math.min(28, 17 + c.n * 1.5), true, 0.85, 2.5);
  }

  private ingest(ev: CombatEvent): void {
    const numbers = this.settings.showDamageNumbers;
    switch (ev.type) {
      case 'slash':
        this.sparks(ev.x + Math.cos(ev.angle) * 40, ev.y + Math.sin(ev.angle) * 40, ev.comboStep === 2 ? 12 : 5, ev.color, [3, 8], { angle: ev.angle, spread: 1.4 });
        if (ev.dashStrike) {
          this.recoil(ev.angle, 0.2, 0.03);
          this.fx.addRing(ev.x, ev.y, 62, ev.color, 0.24, 1.3);
          this.sparks(ev.x, ev.y, 22, ev.color, [5, 13], { angle: ev.angle, spread: 0.5 });
          this.smoke(ev.x, ev.y, 4, [0.6, 2]);
        } else if (ev.comboStep === 2) this.recoil(ev.angle, 0.16);
        break;
      case 'hit':
      case 'crit': {
        const crit = ev.type === 'crit';
        const color = ev.element ? ELEMENT_COLORS[ev.element] : crit ? PALETTE.gold : PALETTE.emberHot;
        this.sparks(ev.x, ev.y, (crit ? 24 : 9) + this.tier3 * 5, color, crit ? [5, 13] : [4, 9], { angle: ev.angle, spread: crit ? 1.1 : 0.7 });
        this.debris(ev.x, ev.y, crit ? 9 : 5, '#5a0610', [2, 5], { angle: ev.angle, spread: 0.8, size: [0.06, 0.13], lift: 2.5, y: 0.8 });
        this.shake(crit ? 0.28 : 0.09);
        this.overlay.confirm(crit ? PALETTE.gold : PALETTE.crimsonBright);
        if (crit) {
          this.fx.addRing(ev.x, ev.y, 54, color, 0.26);
          this.glow(ev.x, ev.y, color, 26);
          this.punch = Math.max(this.punch, 0.02);
          this.aberration = Math.max(this.aberration, 0.02);
        }
        // Numbers leave on the far side of the body, where they do not cover its next move
        if (numbers) this.text(ev.x + Math.cos(ev.angle) * 24, ev.y + Math.sin(ev.angle) * 14, crit ? `${Math.round(ev.damage)}!` : `${Math.round(ev.damage)}`, crit ? PALETTE.gold : ev.element ? color : PALETTE.ivory, crit ? 25 : 16, crit, crit ? 0.84 : 0.58);
        break;
      }
      case 'parry':
        this.shake(0.2);
        this.recoil(Math.atan2(ev.y - this.heroAt.y, ev.x - this.heroAt.x), 0.24, 0.03);
        this.focusTimer = Math.max(this.focusTimer, 0.28);
        this.aberration = 0.07;
        this.flash(PALETTE.gold, 0.5);
        this.glow(ev.x, ev.y, PALETTE.gold, 60);
        this.fx.addRing(ev.x, ev.y, 96, PALETTE.gold, 0.34, 1.4);
        this.fx.addRing(ev.x, ev.y, 60, PALETTE.ivory, 0.2);
        this.sparks(ev.x, ev.y, 38, PALETTE.gold, [5, 16], { size: [0.08, 0.18] });
        this.overlay.confirm(PALETTE.gold);
        this.text(ev.x, ev.y, ev.count > 1 ? `弹反 ×${ev.count}` : '弹反', PALETTE.gold, 27, true, 0.95, 2);
        break;
      case 'perfect_dodge':
        this.shake(0.2);
        this.focusTimer = Math.max(this.focusTimer, 0.7);
        this.aberration = 0.09;
        this.edge(PALETTE.volt, 0.55);
        this.fx.addRing(ev.x, ev.y, 115, PALETTE.volt, 0.45, 1.3);
        this.sparks(ev.x, ev.y, 24, PALETTE.volt, [4, 11]);
        this.text(ev.x, ev.y, '极限闪避', PALETTE.voltBright, 24, true, 1.05, 2);
        break;
      case 'dash':
        this.sparks(ev.x, ev.y, 14, ev.color, [2, 7], { angle: ev.angle + Math.PI, spread: 0.4 });
        this.smoke(ev.x, ev.y, 4, [0.6, 2]);
        this.env.addRipple(wx(ev.x), wz(ev.y), 1);
        break;
      case 'burrow_dive':
        this.shake(0.18);
        this.debris(ev.x, ev.y, 18, '#6b5a4e', [2, 5]);
        this.smoke(ev.x, ev.y, 6, [1, 3]);
        this.fx.addRing(ev.x, ev.y, 44, PALETTE.ember, 0.26);
        this.env.addRipple(wx(ev.x), wz(ev.y), 1.2);
        break;
      case 'burrow_erupt':
        this.shake(0.48);
        this.punch = Math.max(this.punch, 0.035);
        this.glow(ev.x, ev.y, ev.color, 55);
        this.fx.addRing(ev.x, ev.y, ev.radius, ev.color, 0.42, 1.5);
        this.debris(ev.x, ev.y, 34, '#6b5a4e', [2, 8], { lift: 7, size: [0.08, 0.24] });
        this.smoke(ev.x, ev.y, 10, [1, 4]);
        this.sparks(ev.x, ev.y, 28, ev.color, [4, 13], { lift: 6 });
        this.env.addRipple(wx(ev.x), wz(ev.y), 1.8);
        if (ev.hitCount > 0) this.text(ev.x, ev.y, `破土 ×${ev.hitCount}`, PALETTE.emberHot, 23, true, 0.86, 2);
        break;
      case 'ultimate':
        this.shake(0.65);
        this.punch = Math.max(this.punch, 0.06);
        this.focusTimer = Math.max(this.focusTimer, 0.5);
        this.aberration = 0.1;
        this.edge(PALETTE.crimson, 0.7);
        this.text(ev.x, ev.y, '血月奥义', PALETTE.crimsonBright, 32, true, 1.15, 2.4);
        // The scythe draws its breath first; its blow arrives with ult_strike
        if (ev.weaponId === 'scythe') break;
        this.flash(PALETTE.ivory, 0.45);
        this.glow(ev.x, ev.y, PALETTE.crimsonBright, 90);
        this.fx.addRing(ev.x, ev.y, ev.radius * 1.08, PALETTE.crimson, 0.55, 1.8);
        this.fx.addRing(ev.x, ev.y, ev.radius * 0.85, PALETTE.gold, 0.4);
        this.sparks(ev.x, ev.y, 70, PALETTE.crimsonBright, [6, 18], { size: [0.09, 0.22] });
        this.env.addRipple(wx(ev.x), wz(ev.y), 2);
        break;
      case 'ult_strike':
        this.ultStrike(ev);
        break;
      case 'shield_break':
        this.shake(0.3);
        this.recoil(Math.atan2(ev.y - this.heroAt.y, ev.x - this.heroAt.x), 0.18, 0.035);
        this.aberration = Math.max(this.aberration, 0.05);
        this.glow(ev.x, ev.y, PALETTE.gold, 60);
        this.fx.addRing(ev.x, ev.y, 84, PALETTE.gold, 0.34, 1.6);
        this.fx.addRing(ev.x, ev.y, 52, PALETTE.ivory, 0.2);
        this.debris(ev.x, ev.y, 26, '#ffe3a6', [4, 11], { lift: 6, size: [0.09, 0.24], life: [0.4, 0.9], y: 0.9 });
        this.sparks(ev.x, ev.y, 34, PALETTE.gold, [5, 14], { size: [0.08, 0.2] });
        this.text(ev.x, ev.y, '破盾', PALETTE.gold, 25, true, 0.95, 2.1);
        break;
      case 'lightning_arc':
        this.fx.addBolt(ev.fromX, ev.fromY, 0.7, ev.toX, ev.toY, PALETTE.volt);
        this.sparks(ev.toX, ev.toY, 10, PALETTE.volt, [3, 8]);
        this.glow(ev.toX, ev.toY, PALETTE.volt, 18);
        if (numbers && ev.damage > 0) this.text(ev.toX, ev.toY, `${Math.round(ev.damage)}`, PALETTE.voltBright, 16, false, 0.56);
        break;
      case 'guard':
        this.sparks(ev.x, ev.y, 14, '#d8e4ee', [3, 9], { angle: ev.angle + Math.PI, spread: 0.7 });
        this.text(ev.x, ev.y, '格挡', '#d8e4ee', 17, true, 0.6);
        break;
      case 'blink':
        this.smoke(ev.x, ev.y, 8, [0.5, 2]);
        this.sparks(ev.toX, ev.toY, 14, PALETTE.frost, [1.5, 5]);
        this.fx.addRing(ev.toX, ev.toY, 40, PALETTE.frost, 0.3);
        break;
      case 'revive':
        this.chain.clear();
        this.hero.revive();
        this.shake(0.5);
        this.flash(PALETTE.gold, 0.6);
        this.glow(ev.x, ev.y, PALETTE.gold, 90);
        this.fx.addRing(ev.x, ev.y, 200, PALETTE.gold, 0.7, 1.8);
        this.sparks(ev.x, ev.y, 60, PALETTE.gold, [3, 11], { lift: 8, life: [0.4, 1] });
        this.text(ev.x, ev.y, '不灭余烬', PALETTE.gold, 30, true, 1.4, 2.4);
        break;
      case 'explosion':
        this.shake(0.32);
        this.glow(ev.x, ev.y, ev.color, 50);
        this.fx.addRing(ev.x, ev.y, ev.radius, ev.color, 0.38, 1.4);
        this.sparks(ev.x, ev.y, 30, ev.color, [3, 11], { lift: 5, size: [0.1, 0.26] });
        this.smoke(ev.x, ev.y, 10, [0.8, 3]);
        this.env.addRipple(wx(ev.x), wz(ev.y), 1.5);
        break;
      case 'frost_shatter':
        this.shake(0.24);
        this.glow(ev.x, ev.y, PALETTE.frost, 35);
        this.fx.addRing(ev.x, ev.y, ev.radius, PALETTE.frost, 0.36, 1.3);
        this.sparks(ev.x, ev.y, 20, PALETTE.frostBright, [3, 9]);
        this.debris(ev.x, ev.y, 18, '#bfeaff', [3, 8]);
        this.text(ev.x, ev.y, '碎裂', PALETTE.frostBright, 21, true, 0.8);
        break;
      case 'wall_slam':
        this.shake(0.3);
        this.debris(ev.x + Math.cos(ev.angle) * 16, ev.y + Math.sin(ev.angle) * 16, 16, '#6b5a4e', [2, 6], { angle: ev.angle + Math.PI, spread: 1.1, lift: 4 });
        this.smoke(ev.x, ev.y, 5, [0.8, 2.4]);
        this.fx.addRing(ev.x, ev.y, 46, PALETTE.ivory, 0.24);
        this.text(ev.x, ev.y - 26, '撞墙', PALETTE.ivory, 19, true, 0.7);
        break;
      case 'bullet_cut':
        this.sparks(ev.x, ev.y, 10, PALETTE.frostBright, [2, 7]);
        break;
      case 'chest_open':
        this.shake(0.6);
        this.flash(PALETTE.emerald, 0.35);
        this.edge(PALETTE.emerald, 0.6);
        this.glow(ev.x, ev.y, PALETTE.emerald, 90);
        this.fx.addRing(ev.x, ev.y, 230, PALETTE.emerald, 0.7, 1.7);
        this.sparks(ev.x, ev.y, 60, PALETTE.emerald, [2, 9], { lift: 9, life: [0.4, 1.1] });
        break;
      case 'objective':
        this.glow(ev.x, ev.y, ev.won ? PALETTE.gold : PALETTE.crimson, 60);
        if (ev.won) {
          this.edge(PALETTE.gold, 0.5);
          this.fx.addRing(ev.x, ev.y, 170, PALETTE.gold, 0.6, 1.6);
          this.sparks(ev.x, ev.y, 46, PALETTE.gold, [3, 10], { lift: 7, life: [0.4, 1] });
        }
        break;
      case 'enemy_die': {
        this.flings.set(ev.uid, ev);
        // Without a style nobody struck the blow: the room itself burned the body away
        const style = ev.style ?? 'ember';
        const hot = KILL_LOOKS[style].hot;
        this.kills.kill({ x: ev.x, y: ev.y, style, angle: ev.angle ?? 0, cut: Boolean(ev.cut), elite: Boolean(ev.elite), boss: ev.isBoss, color: ev.color });
        this.shake(ev.isBoss ? 0.8 : ev.elite ? 0.34 : 0.18);
        this.glow(ev.x, ev.y, ev.isBoss ? ev.color : hot, ev.isBoss ? 100 : ev.elite ? 45 : 26);
        this.fx.addRing(ev.x, ev.y, ev.isBoss ? 220 : ev.elite ? 90 : 50, ev.isBoss ? ev.color : hot, ev.isBoss ? 0.7 : 0.28, 1.2);
        this.sparks(ev.x, ev.y, ev.isBoss ? 90 : 12, ev.color, [2, ev.isBoss ? 14 : 7], { lift: 4, gravity: 3, life: [0.3, ev.isBoss ? 1.1 : 0.7] });
        this.debris(ev.x, ev.y, ev.isBoss ? 40 : 6, '#3a302c', [1.5, 6]);
        if (ev.isBoss) {
          this.flash(PALETTE.gold, 0.5);
          this.punch = Math.max(this.punch, 0.09);
          this.focusTimer = Math.max(this.focusTimer, 1.1);
          this.aberration = Math.max(this.aberration, 0.09);
        } else if (ev.elite) this.punch = Math.max(this.punch, 0.035);
        const n = ev.style ? this.chain.add() : 0;
        // One callout per frame, so a whole crowd falling together does not stack its titles
        if (!ev.isBoss && n) this.callout = { x: ev.x, y: ev.y, n };
        if (n && n % 5 === 0) this.kills.flourish(ev.x, ev.y, PALETTE.crimsonBright);
        this.env.addRipple(wx(ev.x), wz(ev.y), 1.2);
        break;
      }
      case 'player_hit':
        this.shake(ev.blockedByShield ? 0.2 : 0.42);
        this.aberration = Math.max(this.aberration, 0.035);
        this.edge(ev.blockedByShield ? PALETTE.frost : PALETTE.crimson, 0.42);
        this.debris(ev.x, ev.y, 14, ev.blockedByShield ? '#bfeaff' : '#6d0714', [2, 6]);
        if (numbers) this.text(ev.x, ev.y, `-${Math.round(ev.damage)}`, ev.blockedByShield ? PALETTE.frostBright : PALETTE.crimsonBright, 21, true, 0.75);
        break;
      case 'boss_phase':
        this.shake(0.7);
        this.punch = Math.max(this.punch, 0.05);
        this.focusTimer = Math.max(this.focusTimer, 0.7);
        this.edge(PALETTE.crimson, 0.6);
        this.glow(ev.x, ev.y, PALETTE.crimsonBright, 80);
        this.fx.addRing(ev.x, ev.y, 240, PALETTE.crimson, 0.6, 1.8);
        this.fx.addRing(ev.x, ev.y, 175, PALETTE.gold, 0.42);
        this.sparks(ev.x, ev.y, 50, PALETTE.crimsonBright, [5, 15]);
        this.text(ev.x, ev.y, ev.title, PALETTE.gold, 26, true, 1.45, 3);
        break;
      case 'room_clear':
        this.edge(PALETTE.gold, 0.3);
        break;
      case 'door_enter':
        this.fade = 1;
        break;
      case 'pickup': {
        const heal = ev.kind === 'heal';
        const color = ev.kind === 'gold' ? PALETTE.gold : heal ? PALETTE.emerald : PALETTE.crimsonBright;
        this.sparks(ev.x, ev.y, 8, color, [1, 3.5], { lift: 3 });
        if (heal) this.text(ev.x, ev.y, `+${ev.value}`, color, 15, false, 0.6);
        break;
      }
      default:
        break;
    }
  }

  // ---------------------------------------------------------------- Frame

  /**
   * Compiles every shader while loading; otherwise the first fight stutters. The driver compiles
   * on its own threads, so the hero is sculpted in the meantime.
   */
  async warmUp(s: RenderSnapshot, onProgress: (done: number) => void = () => undefined): Promise<void> {
    // A slow connection must not hold the game back: the sculpted hero starts and the model steps in later
    await Promise.race([glbLibrary.load('hero'), new Promise((resolve) => setTimeout(resolve, 12_000))]);
    onProgress(0.5);
    this.enterRoom(s, 'warm-up');
    this.updateCamera({ ...s, phase: 'playing' }, 0);
    this.fx.warmUp();
    this.kills.warmUp();
    // Stand-ins for everything whose shader is needed before its model exists
    const actor = new PartBuilder().add(new THREE.BoxGeometry(0.01, 0.01, 0.01), { color: '#000000' }).build();
    const mats: THREE.Material[] = [
      createActorMaterial().material,
      createActorMaterial(undefined, { cloth: true }).material,
      new THREE.MeshDepthMaterial({ side: THREE.BackSide }),
      new THREE.MeshDepthMaterial({ side: THREE.DoubleSide }),
    ];
    const stand = new THREE.Group();
    for (const mat of mats) {
      const mesh = new THREE.Mesh(actor, mat);
      mesh.castShadow = mesh.receiveShadow = true;
      stand.add(mesh);
    }
    const many = new THREE.InstancedMesh(actor, mats[2], 1);
    many.setColorAt(0, new THREE.Color());
    stand.add(many);
    this.scene.add(stand);
    this.bloodMoon!.root.visible = true;

    // With the rigged hero on stage its skinned shaders compile along with the rest
    if (glbLibrary.get('hero')) {
      this.syncActors(s, 0);
      this.echo.setWeapon(s.player.weaponId);
    }
    this.gl.setRenderTarget(this.post.sceneRT);
    const jobs: Promise<unknown>[] = [];
    for (const see of [true, false]) {
      this.env.setPillarsTransparent(see);
      jobs.push(this.gl.compileAsync(this.scene, this.camera));
    }
    jobs.push(this.post.compile());
    const ready = Promise.all(jobs);
    onProgress(0.55);
    this.syncActors(s, 0);
    onProgress(0.7);
    await ready;
    onProgress(0.9);
    // Let the loading bar move before the first draw blocks the page
    await new Promise((resolve) => setTimeout(resolve, 0));

    this.grade.blur = 1;
    for (const see of [true, false]) {
      this.env.setPillarsTransparent(see);
      this.gl.shadowMap.needsUpdate = true;
      if (this.mirrorRT) this.renderMirror();
      this.gl.setRenderTarget(this.post.sceneRT);
      this.gl.render(this.scene, this.camera);
      this.post.render(this.camera, this.grade);
    }
    // Reading a pixel waits for the driver, so nothing is left over for the first real frame
    const px = new Uint8Array(4);
    const gl = this.gl.getContext();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    stand.removeFromParent();
    actor.dispose();
    mats.forEach((m) => m.dispose());
    this.fx.clear();
    this.kills.clear();
    this.fade = 0;
    this.roomKey = '';
    this.snapCamera = true;
  }

  /** Loads the enemy models behind the title screen, then sculpts whoever has none, one part per frame. */
  prepareInBackground(): void {
    void this.loadEnemies().then(() => this.sculptRest());
  }

  private async loadEnemies(): Promise<void> {
    const breathe = () => new Promise((resolve) => window.setTimeout(resolve, 12));
    for (const id of ENEMY_MODEL_IDS) {
      const asset = await glbLibrary.load(id);
      if (this.destroyed) return;
      if (!asset) continue;
      // One upload per frame: a whole boss at once would cost a visible hitch
      for (const texture of glbLibrary.textures(asset)) {
        await breathe();
        if (this.destroyed) return;
        this.gl.initTexture(texture);
      }
    }
  }

  private sculptRest(): void {
    const has = (id: string) => !!glbLibrary.get(id);
    const jobs = [...(has('hero') ? [] : heroJobs()), ...enemyJobs(has)];
    const next = (): void => {
      if (this.destroyed) return;
      // Parts that are already cached cost nothing, so keep going until some real time was spent
      const start = performance.now();
      while (jobs.length && performance.now() - start < 6) jobs.shift()!();
      if (jobs.length) window.setTimeout(next, 12);
    };
    next();
  }

  render(s: RenderSnapshot, dt = 1 / 60): void {
    const paused = s.phase !== 'playing' && s.phase !== 'title' && s.phase !== 'game_over' && s.phase !== 'victory';
    this.time += dt;
    const fxDt = paused ? 0 : dt * clamp(s.timeScale, 0.05, 1) * (s.hitstopTimer > 0 ? 0.08 : 1);

    // Behind a full-screen menu the picture settles, then stands still and costs nothing
    const menu = s.phase === 'paused' || s.phase === 'draft' || s.phase === 'shop';
    this.covered = menu ? this.covered + dt : 0;
    if (this.covered > 0.9) return;

    const key = `${s.act}-${s.roomInAct}-${s.totalRoomIndex}-${s.arena.id}`;
    if (key !== this.roomKey) this.enterRoom(s, key);

    this.syncActors(s, fxDt);
    this.env.update(s, this.time, dt, this.calmMotion);
    this.ambient(s, fxDt);
    this.fx.updateDecals(s.decals);
    this.fx.updateHazards(s.hazards, this.time);
    this.fx.updateProjectiles(s.projectiles, this.time, fxDt);
    this.fx.updatePickups(s.pickups, this.time);
    this.fx.updateSlashes(s.slashArcs, s.projectiles, s.player);
    this.fx.updateBlades(s.orbitBlades, s.player, fxDt);
    this.tier3 = comboTier(s.style.comboCount);
    this.fx.update(fxDt);
    this.kills.update(fxDt, s.player.x, s.player.y);
    if (!paused) this.chain.tick(dt);
    this.updateCamera(s, dt);
    this.titleStage(s, dt);
    this.updateGrade(s, dt);

    this.gl.info.reset();
    this.gl.shadowMap.needsUpdate = true;
    if (this.mirrorRT) this.renderMirror();
    this.gl.setRenderTarget(this.post.sceneRT);
    this.gl.render(this.scene, this.camera);
    this.post.render(this.camera, this.grade);

    this.overlay.render(s, dt, this.width, this.height, this.overlayDpr, this.project, (e) => this.enemies.get(e.uid)?.height ?? 1.8);
    this.adapt(dt);
  }

  private enterRoom(s: RenderSnapshot, key: string): void {
    this.roomKey = key;
    this.enemies.forEach((m) => m.dispose());
    this.enemies.clear();
    this.dying.forEach((m) => m.dispose());
    this.dying = [];
    this.fx.clear();
    this.kills.clear();
    this.env.setArena(s.arena);
    const look = this.env.look;
    this.moon.color.copy(look.moon);
    this.hemi.color.copy(look.sky);
    this.hemi.groundColor.copy(look.ground);
    this.grade.haze.copy(look.haze);
    this.grade.shaft.copy(look.moon);
    (this.scene.background as THREE.Color).copy(look.haze);
    if (s.phase !== 'title') this.fade = Math.max(this.fade, 0.9);
    this.snapCamera = true;
    this.warmup = 1;
  }

  private syncActors(s: RenderSnapshot, dt: number): void {
    this.heroAt = { x: s.player.x, y: s.player.y };
    this.hero.element = s.primaryElement && ELEMENT_COLORS[s.primaryElement];
    this.hero.spin = s.ultimate?.weaponId === 'daggers' ? 3.2 : s.ultimate?.weaponId === 'scythe' ? 1.9 : 0;
    this.hero.update(s.player, this.time, dt, s.phase === 'title');
    if (s.ultimate) this.ultAura(s, dt);
    this.hero.root.scale.setScalar(1.14);
    const p = s.player;
    const x = wx(p.x);
    const z = wz(p.y);
    // Above the head: closer in, it burns the silver hair to a white blob
    this.heroLight.position.set(x + 0.4, 3.5, z + 1.5);
    this.heroLight.color.set('#ffd9b0');
    this.heroLight.intensity = p.alive ? 9 : 0;
    this.stepDist += Math.hypot(x - this.lastX, z - this.lastZ);
    this.lastX = x;
    this.lastZ = z;
    if (this.stepDist > 0.85) {
      this.stepDist = 0;
      this.env.addRipple(x, z, 0.75);
      if (p.burrowState === 'underground') this.debris(p.x, p.y, 4, '#6b5a4e', [0.5, 2], { lift: 2.5, y: 0.1 });
    }

    const seen = new Set<number>();
    for (const e of s.enemies) {
      if (!e.alive) continue;
      seen.add(e.uid);
      let m = this.enemies.get(e.uid);
      if (!m) {
        m = new EnemyModel(e);
        this.enemies.set(e.uid, m);
        this.scene.add(m.root);
        this.spawnFx(e);
      }
      m.update(e, this.time, dt);
      if (e.burnStacks > 0 && Math.random() < dt * 14) this.sparks(e.x, e.y, 1, PALETTE.ember, [0.2, 0.8], { lift: 2, gravity: -1, spread: Math.PI });
      if (e.bleedStacks > 0 && Math.random() < dt * 8) this.debris(e.x, e.y, 1, '#6d0714', [0.2, 0.8], { lift: 0.4, y: 0.8 });
    }
    for (const [uid, m] of this.enemies) {
      if (seen.has(uid)) continue;
      this.enemies.delete(uid);
      const f = this.flings.get(uid);
      if (f) {
        m.fall(f.style ?? 'ember', f.angle ?? 0, Boolean(f.cut), f.isBoss);
        if (!f.isBoss) m.launch(f.vx, f.vy);
      }
      this.dying.push(m);
    }
    this.flings.clear();
    this.chest.update(s.chest, this.time, dt);
    if (s.chest && s.chest.state !== 'done' && Math.random() < dt * 9) this.sparks(s.chest.x + (Math.random() - 0.5) * 50, s.chest.y, 1, PALETTE.emerald, [0.1, 0.5], { lift: 1.8, gravity: -0.8, life: [0.5, 1] });
    this.syncEcho(s, dt);
    this.dying = this.dying.filter((m) => {
      m.updateDeath(dt);
      if (m.dead) m.dispose();
      return !m.dead;
    });
  }

  /** The dash echo copies the hero's pose and swings whenever it strikes. */
  private syncEcho(s: RenderSnapshot, dt: number): void {
    const cut = this.flicker;
    if (cut) {
      cut.age += dt;
      if (cut.age > 0.2) this.flicker = null;
    }
    const ph = cut ? { x: cut.x, y: cut.y, angle: cut.angle, swing: Math.max(0.01, 0.2 - cut.age), timeLeft: 0.2 - cut.age * 0.8 } : s.phantom;
    this.echo.ghost = cut ? PALETTE.crimsonBright : PALETTE.volt;
    this.echo.root.visible = Boolean(ph);
    if (!ph) return;
    const p = s.player;
    this.echo.update({
      ...p, x: ph.x, y: ph.y, vx: 0, vy: 0, aimAngle: ph.angle, dashTimer: 0, burrowState: 'none', alive: true,
      attackState: ph.swing > 0 ? 'active' : 'idle', attackTimer: 0.24 - ph.swing, attackDuration: 0.24, comboIndex: 0,
    }, this.time, dt, false);
    this.echo.root.scale.setScalar(1.14 * clamp(ph.timeLeft * 5, 0, 1));
    if (Math.random() < dt * 20) this.sparks(ph.x, ph.y, 1, PALETTE.volt, [0.2, 1.2], { lift: 1.5, spread: Math.PI });
  }

  private ultStrike(ev: Extract<CombatEvent, { type: 'ult_strike' }>): void {
    const { x, y, angle, radius } = ev;
    if (ev.weaponId === 'daggers') {
      this.kick.set(-Math.cos(angle) * 0.05, 0, -Math.sin(angle) * 0.05);
      this.sparks(x + Math.cos(angle) * radius * 0.8, y + Math.sin(angle) * radius * 0.8, 9, PALETTE.volt, [4, 10], { angle: angle + Math.PI / 2, spread: 0.5 });
      this.glow(x, y, PALETTE.volt, 24);
      return;
    }
    if (!ev.final) {
      // A double of the hero stands where the cut lands
      this.flicker = { x: x - Math.cos(angle) * 34, y: y - Math.sin(angle) * 34, angle, age: 0 };
      this.recoil(angle, 0.1, 0.015);
      for (const back of [0, Math.PI]) this.sparks(x, y, 10, PALETTE.crimsonBright, [6, 17], { angle: angle + 0.9 + back, spread: 0.08, size: [0.07, 0.15] });
      this.glow(x, y, PALETTE.crimsonBright, 36);
      return;
    }
    const heavy = ev.weaponId === 'scythe';
    this.shake(heavy ? 0.7 : 0.35);
    this.recoil(angle, heavy ? 0.3 : 0.2, 0.05);
    this.flash(PALETTE.ivory, 0.45);
    this.aberration = Math.max(this.aberration, 0.09);
    this.glow(x, y, PALETTE.crimsonBright, 100);
    this.fx.addRing(x, y, radius * 1.08, PALETTE.crimson, 0.55, 1.8);
    this.fx.addRing(x, y, radius * 0.8, PALETTE.gold, 0.4);
    this.sparks(x, y, 60, PALETTE.crimsonBright, [6, 18], { size: [0.09, 0.22], lift: heavy ? 8 : 2 });
    this.env.addRipple(wx(x), wz(y), 2);
    if (!heavy) return;
    this.debris(x, y, 40, '#6b5a4e', [3, 10], { lift: 8, size: [0.09, 0.28] });
    this.smoke(x, y, 12, [2, 6]);
  }

  /** Winds and sparks around the hero while an art is under way. */
  private ultAura(s: RenderSnapshot, dt: number): void {
    const { x, y } = s.player;
    const scythe = s.ultimate!.weaponId === 'scythe';
    if (s.ultimate!.weaponId === 'katana' || Math.random() > dt * 60) return;
    const a = this.time * (scythe ? 9 : 16);
    for (let i = 0; i < 3; i++) {
      const b = a + (i * Math.PI * 2) / 3;
      const r = scythe ? 210 : 70;
      const at: [number, number] = [x + Math.cos(b) * r, y + Math.sin(b) * r];
      // The scythe drags everything in; the storm throws it round
      this.sparks(...at, 4, scythe ? PALETTE.crimsonBright : PALETTE.volt, scythe ? [9, 14] : [5, 8], { angle: b + (scythe ? Math.PI - 0.55 : Math.PI / 2), spread: 0.12, lift: 0.4, gravity: 0, life: [0.25, 0.45] });
      if (scythe) this.debris(...at, 1, '#4a3f3a', [6, 9], { angle: b + Math.PI - 0.5, spread: 0.1, lift: 1 });
    }
  }

  private spawnFx(e: EnemyInstance): void {
    this.fx.addRing(e.x, e.y, e.radius * 2.4, e.color, 0.45);
    this.smoke(e.x, e.y, 5, [0.5, 2]);
  }

  /** Slow embers drifting through the light shafts. */
  private ambient(s: RenderSnapshot, dt: number): void {
    this.emberClock += dt * (this.calmMotion ? 0.3 : 1);
    if (this.emberClock < 0.09) return;
    this.emberClock = 0;
    const color = s.act === 2 ? '#8fd8ff' : '#ff9a4a';
    this.fx.sparks.burst({ x: (Math.random() - 0.5) * HALF_W * 2, y: 0.2 + Math.random() * 2.4, z: (Math.random() - 0.5) * HALF_D * 2, count: 1, color, speed: [0.1, 0.35], size: [0.035, 0.075], life: [1.6, 3.4], lift: 0.45, gravity: -0.12, drag: 0.1, power: 0.9 });
  }

  private readonly projector = (camera: THREE.Camera) => (x: number, y: number, h: number): Vec2 => {
    const v = new THREE.Vector3(wx(x), h, wz(y)).project(camera);
    return { x: (v.x * 0.5 + 0.5) * this.width, y: (0.5 - v.y * 0.5) * this.height };
  };
  private readonly project = this.projector(this.camera);

  /** Smallest distance at which the given box fits the view. */
  private fitDistance(aspect: number): number {
    const tan = Math.tan((FOV * Math.PI) / 360);
    const dir = new THREE.Vector3(0, Math.sin(TILT), Math.cos(TILT));
    const up = new THREE.Vector3(0, Math.cos(TILT), -Math.sin(TILT));
    let d = 0;
    const centre = new THREE.Vector3(0, 0, -0.35);
    for (const [x, y, z] of [[HALF_W, 0, HALF_D], [HALF_W, 0.4, -HALF_D], [0, 2.7, -HALF_D]]) {
      const v = new THREE.Vector3(x, y, z).sub(centre);
      const depth = v.dot(dir);
      d = Math.max(d, depth + Math.abs(v.x) / (tan * aspect), depth + Math.abs(v.dot(up)) / tan);
    }
    return d;
  }

  private updateCamera(s: RenderSnapshot, dt: number): void {
    const aspect = this.width / this.height;
    const p = s.player;
    const hx = wx(p.x);
    const hz = wz(p.y);
    const target = new THREE.Vector3();
    const offset = new THREE.Vector3();
    let rate = 5;

    if (s.phase === 'title') {
      // Hero portrait: low lens, slow orbit, the hero left clear of the menu
      const a = Math.sin(this.time * 0.12) * (this.calmMotion ? 0 : 0.22) + 0.12;
      const dist = aspect < 1 ? 9.2 : 6.2;
      target.set(hx, aspect < 1 ? 0.75 : 1.15, hz);
      offset.set(Math.sin(a) * dist, 1.7, Math.cos(a) * dist);
      rate = 2.5;
    } else {
      const frame = frameArena(aspect, this.width, this.height, this.fitDistance(aspect), s.doorsOpen, s.enemies.some((e) => e.isBoss && e.alive));
      const dist = frame.dist;
      const halfView = Math.tan((FOV * Math.PI) / 360) * dist * aspect;
      const limX = Math.max(0, HALF_W + frame.padX - halfView);
      // With the doors open both of them belong in the picture, as long as the hero stays in it too
      const side = s.doorsOpen && frame.portrait ? clamp(0, hx - halfView + 1.4, hx + halfView - 1.4) : hx;
      target.set(clamp(side * frame.follow, -limX, limX), 0, clamp(hz * frame.followZ + frame.biasZ, frame.minZ, frame.maxZ) - 0.35);
      const punch = 1 - this.punch - (s.phase === 'game_over' ? 0.25 : 0);
      if (s.phase === 'game_over') target.set(hx, 0.4, hz);
      offset.set(0, Math.sin(TILT), Math.cos(TILT)).multiplyScalar(dist * punch);
    }
    const k = this.snapCamera ? 1 : damp(rate, dt);
    this.camTarget.lerp(target, k);
    this.camOffset.lerp(offset, this.snapCamera ? 1 : damp(s.phase === 'title' ? 2.5 : 9, dt));
    this.snapCamera = false;

    this.trauma = Math.max(0, this.trauma - dt * 1.9);
    this.punch = Math.max(0, this.punch - dt * 0.28);
    const sh = this.trauma * this.trauma * (this.calmMotion ? 0.15 : 0.42);
    const t = this.time * 31;
    // Recoil: the picture jumps against the blow and springs back
    this.kick.multiplyScalar(Math.exp(-dt * 13));
    this.aimCamera.position.copy(this.camTarget).add(this.camOffset);
    this.aimCamera.lookAt(this.camTarget);
    this.camera.aspect = aspect;
    this.camera.position.copy(this.aimCamera.position).add(this.kick);
    this.camera.position.x += Math.sin(t * 1.13) * sh;
    this.camera.position.y += Math.sin(t * 0.91 + 2) * sh;
    this.camera.up.set(Math.sin(t * 0.7 + 1) * sh * 0.05, 1, 0);
    this.camera.lookAt(this.camTarget.x + this.kick.x + Math.sin(t * 1.13) * sh * 0.6, this.camTarget.y, this.camTarget.z + this.kick.z + Math.sin(t * 0.83) * sh * 0.6);
    // Shift the picture so the hero sits in the part of the screen the interface leaves free
    let sx = 0;
    let sy = 0;
    if (s.phase === 'title') {
      if (aspect > 1.2) sx = this.height < 520 ? -0.29 : -0.24;
      else if (aspect < 0.85) sy = 0.19;
    } else if (aspect < 0.85) {
      // Once the doors open their buttons cover the lower arena, so lift the view above them
      this.portraitShift = lerp(this.portraitShift, s.doorsOpen ? 0.07 : -0.03, damp(4, dt));
      sy = this.portraitShift;
    }
    this.aimCamera.aspect = aspect;
    for (const c of [this.camera, this.aimCamera]) {
      if (sx || sy) c.setViewOffset(this.width, this.height, sx * this.width, sy * this.height, this.width, this.height);
      else c.clearViewOffset();
      c.updateProjectionMatrix();
      c.updateMatrixWorld();
    }
    this.aimShadow(s.phase === 'title' ? HALF_W : Math.tan((FOV * Math.PI) / 360) * this.camOffset.length() * aspect);
  }

  /**
   * Points the moon's shadow map at the part of the floor in view. A phone sees half the arena, so its
   * small map gets more detail; whole-texel steps keep the edges still while it follows the hero.
   */
  private aimShadow(halfView: number): void {
    const cam = this.moon.shadow.camera;
    // The light crosses the floor diagonally, so width and depth of the view both count
    const half = Math.min(14, Math.ceil(halfView * 0.74 + 5.9));
    if (cam.right !== half) {
      cam.left = -half;
      cam.right = half;
      cam.updateProjectionMatrix();
    }
    const at = this.moon.target.position.set(half < 14 ? this.camTarget.x : 0, 0, 0);
    const side = new THREE.Vector3(MOON.z, 0, -MOON.x).normalize();
    const up = side.clone().cross(MOON);
    for (const [axis, span] of [[side, half * 2], [up, cam.top - cam.bottom]] as const) {
      const texel = span / this.moon.shadow.mapSize.x;
      const d = at.dot(axis);
      at.addScaledVector(axis, Math.round(d / texel) * texel - d);
    }
    this.moon.position.copy(MOON).multiplyScalar(24).add(at);
    this.moon.target.updateMatrixWorld();
  }

  private renderMirror(): void {
    const c = this.camera;
    const m = this.mirror;
    const look = new THREE.Vector3();
    c.getWorldDirection(look).add(c.position);
    m.position.set(c.position.x, -c.position.y, c.position.z);
    m.up.set(0, 1, 0).applyQuaternion(c.quaternion).multiply(new THREE.Vector3(1, -1, 1)).negate();
    m.lookAt(look.x, -look.y, look.z);
    m.projectionMatrix.copy(c.projectionMatrix);
    m.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    m.updateMatrixWorld();
    this.env.floorUniforms.uReflectMatrix.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);
    this.gl.setRenderTarget(this.mirrorRT);
    this.gl.render(this.scene, m);
  }

  /** Portrait lighting: cool key from the front, crimson rim from the moon behind the hero. */
  private titleStage(s: RenderSnapshot, dt: number): void {
    const title = s.phase === 'title';
    this.moonShow = title ? lerp(this.moonShow, 1, damp(3, dt)) : 0;
    const hero = this.hero.root.position;
    const portrait = this.width / this.height < 0.85;
    this.bloodMoon!.update(this.time, this.moonShow, hero, this.camera.position, portrait ? 2.35 : 2.3, portrait ? 1.95 : 2.15);
    this.scene.environmentIntensity = title ? 0.95 : 0.55;
    if (!title) return;
    const back = this.bloodMoon!.root.position;
    this.burstLight.color.set('#ff2a2a');
    this.burstLight.position.set(lerp(hero.x, back.x, 0.6) + 0.9, 2.5, lerp(hero.z, back.z, 0.6));
    this.burstLight.intensity = 26;
    this.heroLight.color.set('#ffe2c8');
    this.heroLight.position.set(hero.x - 1.5, 2.5, hero.z + 2.1);
    this.heroLight.intensity = 13;
  }

  private updateGrade(s: RenderSnapshot, dt: number): void {
    const g = this.grade;
    const p = s.player;
    this.burstLight.intensity *= Math.exp(-dt * 11);
    this.focusTimer = Math.max(0, this.focusTimer - dt);
    this.flashAmount = Math.max(0, this.flashAmount - dt * 3.2);
    this.edgeAmount = Math.max(0, this.edgeAmount - dt * 1.7);
    this.aberration = Math.max(0, this.aberration - dt * 0.22);
    this.fade = Math.max(0, this.fade - dt * 2.4);

    g.time = this.time;
    g.focus.set(wx(p.x), s.phase === 'title' ? 1.2 : 0.6, wz(p.y));
    const menu = s.phase !== 'playing' && s.phase !== 'title';
    const blur = s.phase === 'title' ? 0.7 : menu ? 0.9 : this.focusTimer > 0 ? 1.1 : 0.4;
    // The title keeps the hero crisp with a soft background
    g.blur = lerp(g.blur, blur, damp(this.focusTimer > 0 ? 18 : 6, dt));
    g.flashAmount = this.flashAmount;
    const low = s.phase === 'playing' && p.alive && p.hp / p.maxHp < 0.3 ? 0.26 + Math.sin(this.time * 4.4) * 0.07 : 0;
    if (low > this.edgeAmount) g.edge.set(PALETTE.crimson);
    g.edgeAmount = Math.max(this.edgeAmount, low);
    const slow = s.bulletTimeTimer > 0 ? 1 : 0;
    g.desaturate = lerp(g.desaturate, s.phase === 'game_over' ? 0.75 : slow * 0.5, damp(9, dt));
    g.aberration = this.settings.reduceFlashes ? 0 : this.aberration + 0.006;
    g.fade = this.fade;
    g.shaftPower = lerp(g.shaftPower, (s.phase === 'title' ? 0.32 : 1) * (1 - s.eclipseIntensity * 0.4), damp(4, dt));
    this.moon.intensity = 1.9 - s.eclipseIntensity * 0.9;
    this.hemi.intensity = 1.0;
    if (s.eclipseIntensity > 0) this.moon.color.copy(this.env.look.moon).lerp(new THREE.Color('#ff3040'), clamp(s.eclipseIntensity, 0, 1) * 0.7);
    g.shaft.copy(this.moon.color);
  }

  /** Trades resolution, then quality tier, for a steady frame rate when quality is automatic. */
  private adapt(dt: number): void {
    if (dt <= 0 || document.hidden) return;
    if (this.warmup > 0) {
      this.warmup -= dt;
      return;
    }
    this.frameAvg = lerp(this.frameAvg, dt, 0.05);
    if (this.settings.quality !== 'auto') return;
    this.slowTime = this.frameAvg > 1 / 48 ? this.slowTime + dt : Math.max(0, this.slowTime - dt * 2);
    if (this.slowTime < 1.2) return;
    this.slowTime = 0;
    if (this.scale > 0.75) this.scale -= 0.15;
    else if (this.tier !== 'low') {
      this.tier = this.tier === 'high' ? 'medium' : 'low';
      this.scale = 0.99; // Remembers that automatic mode already stepped down
      this.build();
    } else if (this.scale > 0.5) this.scale -= 0.1;
    else return;
    this.applyResolution();
    this.warmup = 1;
  }
}
