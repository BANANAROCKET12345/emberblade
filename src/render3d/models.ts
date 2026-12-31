import * as THREE from 'three';
import { getBossDef, getEnemyDef } from '../data/enemies';
import { getWeaponDef } from '../data/weapons';
import { EnemyArchetypeId, EnemyInstance, PALETTE, PlayerState, WeaponId } from '../types';
import {
  ActorUniforms,
  ball,
  blade,
  box,
  cone,
  createActorMaterial,
  cyl,
  gem,
  PartBuilder,
  rock,
  Surface,
  torus,
} from './parts';
import { clamp, damp, lerp, lerpAngle, wl, wx, wz } from './space';

const IRON: Surface = { color: '#4a4643', metal: 0.85, rough: 0.42 };
const DARK_IRON: Surface = { color: '#2a2726', metal: 0.8, rough: 0.5 };
const STEEL: Surface = { color: '#b9c0c6', metal: 0.95, rough: 0.22 };
const BRONZE: Surface = { color: '#a8682c', metal: 0.9, rough: 0.35 };
const LEATHER: Surface = { color: '#3a2720', rough: 0.72 };
const BONE: Surface = { color: '#c9bda6', rough: 0.62 };
const glow = (color: string, power = 3): Surface => ({ color, glow: power, rough: 0.4 });

interface Rig {
  body: THREE.Group;
  head?: THREE.Group;
  armR?: THREE.Group;
  armL?: THREE.Group;
  legR?: THREE.Group;
  legL?: THREE.Group;
  cape?: THREE.Group;
  orbit?: THREE.Group;
}

type RigPart = keyof Rig;
type PartDef = { at: [number, number, number]; parent?: RigPart; make: (b: PartBuilder) => void };
type RigDef = Partial<Record<RigPart, PartDef>> & { body: PartDef };

const geometryCache = new Map<string, THREE.BufferGeometry>();

function buildRig(key: string, def: RigDef, material: THREE.Material, root: THREE.Group): Rig {
  const rig: Partial<Rig> = {};
  for (const name of Object.keys(def) as RigPart[]) {
    const part = def[name]!;
    const cacheKey = `${key}/${name}`;
    let geo = geometryCache.get(cacheKey);
    if (!geo) {
      const b = new PartBuilder();
      part.make(b);
      geo = b.build();
      geometryCache.set(cacheKey, geo);
    }
    const mesh = new THREE.Mesh(geo, material);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    const pivot = new THREE.Group();
    pivot.position.set(...part.at);
    pivot.add(mesh);
    rig[name] = pivot;
  }
  for (const name of Object.keys(def) as RigPart[]) {
    const parent = def[name]!.parent;
    (parent ? rig[parent]! : name === 'body' ? root : rig.body!).add(rig[name]!);
  }
  return rig as Rig;
}

// ---------------------------------------------------------------- Hero

function heroWeapon(b: PartBuilder, id: WeaponId): void {
  if (id === 'katana') {
    b.add(cyl(0.035, 0.035, 0.34, 6), LEATHER, [0.46, -0.32, 0], [0, 0, Math.PI / 2]);
    b.add(cyl(0.1, 0.1, 0.03, 8), BRONZE, [0.64, -0.32, 0], [0, 0, Math.PI / 2]);
    b.add(blade([[0, -0.045], [1.15, -0.02], [1.42, 0.1], [1.12, 0.075], [0, 0.045]], 0.025), STEEL, [0.66, -0.32, 0], [Math.PI / 2, 0, 0]);
    b.add(box(1.15, 0.012, 0.018), glow(PALETTE.crimson, 4), [1.22, -0.32, -0.035]);
  } else if (id === 'daggers') {
    b.add(cyl(0.035, 0.035, 0.2, 6), LEATHER, [0.42, -0.32, 0], [0, 0, Math.PI / 2]);
    b.add(blade([[0, -0.07], [0.42, -0.04], [0.68, 0.03], [0.4, 0.08], [0, 0.05]], 0.025), STEEL, [0.52, -0.32, 0], [Math.PI / 2, 0, 0]);
    b.add(box(0.46, 0.014, 0.02), glow(PALETTE.volt, 4), [0.76, -0.32, 0]);
  } else {
    b.add(cyl(0.035, 0.045, 1.9, 6), LEATHER, [0.62, -0.32, 0], [0, 0, Math.PI / 2]);
    b.add(blade([[0, -0.08], [0.3, -0.42], [0.72, -0.86], [1.0, -1.2], [0.9, -0.76], [0.52, -0.16], [0.22, 0.12], [0, 0.12]], 0.035), IRON, [1.42, -0.32, 0], [Math.PI / 2, 0, 0]);
    b.add(blade([[0.3, -0.42], [0.72, -0.86], [1.0, -1.2], [0.68, -0.78], [0.34, -0.34]], 0.045), glow(PALETTE.ember, 3), [1.42, -0.32, 0], [Math.PI / 2, 0, 0]);
    b.add(gem(0.09), glow(PALETTE.gold, 3), [1.42, -0.32, 0]);
  }
}

function heroRig(weapon: WeaponId): RigDef {
  const accent = getWeaponDef(weapon).color;
  const cloth: Surface = { color: '#241a1c', rough: 0.9 };
  const arm = (b: PartBuilder) => {
    b.add(ball(0.13), IRON, [0, 0.02, 0], [0, 0, 0], [1.1, 0.9, 1.1]);
    b.add(cyl(0.07, 0.06, 0.34, 6), cloth, [0.1, -0.13, 0], [0, 0, 0.75]);
    b.add(cyl(0.075, 0.055, 0.26, 6), DARK_IRON, [0.27, -0.28, 0], [0, 0, 1.35]);
    b.add(ball(0.065, 6, 5), LEATHER, [0.4, -0.32, 0]);
  };
  return {
    body: {
      at: [0, 0.62, 0],
      make: (b) => {
        b.add(cyl(0.2, 0.16, 0.42, 8), LEATHER, [0, 0.2, 0]);
        b.add(box(0.26, 0.26, 0.34), DARK_IRON, [0.05, 0.28, 0], [0, 0, -0.08]);
        b.add(box(0.05, 0.2, 0.05), glow(accent, 2.5), [0.19, 0.28, 0]);
        b.add(torus(0.18, 0.035), BRONZE, [0, 0.02, 0], [Math.PI / 2, 0, 0]);
        b.add(cone(0.3, 0.34, 8), cloth, [0, -0.08, 0]);
        b.add(torus(0.15, 0.06), { color: '#8a1526', rough: 0.85 }, [0, 0.46, 0], [Math.PI / 2, 0, 0]);
      },
    },
    head: {
      at: [0, 0.6, 0],
      make: (b) => {
        b.add(ball(0.19, 10, 8), cloth, [-0.02, 0.06, 0], [0, 0, 0], [1.05, 1.1, 1]);
        b.add(cone(0.15, 0.3, 7), cloth, [-0.14, 0.18, 0], [0, 0, 1.0]);
        b.add(ball(0.13, 8, 6), { color: '#0b0909', rough: 1 }, [0.08, 0.04, 0]);
        b.add(box(0.02, 0.028, 0.055), glow(accent, 6), [0.205, 0.07, 0.055]);
        b.add(box(0.02, 0.028, 0.055), glow(accent, 6), [0.205, 0.07, -0.055]);
      },
    },
    armR: { at: [0.02, 0.4, 0.25], make: (b) => { arm(b); heroWeapon(b, weapon); } },
    armL: { at: [0.02, 0.4, -0.25], make: (b) => { arm(b); if (weapon === 'daggers') heroWeapon(b, weapon); } },
    legR: { at: [0, 0.02, 0.1], make: (b) => { b.add(cyl(0.08, 0.06, 0.5, 6), cloth, [0, -0.28, 0]).add(box(0.24, 0.12, 0.13), DARK_IRON, [0.04, -0.56, 0]); } },
    legL: { at: [0, 0.02, -0.1], make: (b) => { b.add(cyl(0.08, 0.06, 0.5, 6), cloth, [0, -0.28, 0]).add(box(0.24, 0.12, 0.13), DARK_IRON, [0.04, -0.56, 0]); } },
    cape: {
      at: [-0.12, 0.46, 0],
      make: (b) => {
        const red: Surface = { color: '#7a1022', rough: 0.88 };
        b.add(box(0.03, 0.42, 0.44), red, [-0.05, -0.2, 0], [0, 0, -0.14]);
        b.add(box(0.03, 0.4, 0.5), red, [-0.15, -0.56, 0], [0, 0, -0.3]);
        for (const z of [-0.18, 0, 0.18]) b.add(cone(0.085, 0.22, 4), red, [-0.25, -0.82, z], [0, 0, Math.PI - 0.35], [0.35, 1, 1]);
      },
    },
  };
}

export class HeroModel {
  readonly root = new THREE.Group();
  private readonly uniforms: ActorUniforms;
  private readonly material: THREE.MeshStandardMaterial;
  private rig!: Rig;
  private weapon: WeaponId | null = null;
  private yaw = -Math.PI / 2;
  private phase = 0;
  private capeLift = 0;

  constructor() {
    const { material, uniforms } = createActorMaterial('#8fa3b8');
    this.material = material;
    this.uniforms = uniforms;
  }

  setWeapon(id: WeaponId): void {
    if (this.weapon === id) return;
    this.weapon = id;
    this.root.clear();
    this.rig = buildRig(`hero-${id}`, heroRig(id), this.material, this.root);
  }

  update(p: PlayerState, time: number, dt: number, title: boolean): void {
    this.setWeapon(p.weaponId);
    const r = this.rig;
    const speed = title ? 0 : Math.hypot(p.vx, p.vy);
    const dashing = p.dashTimer > 0;
    this.phase += dt * clamp(speed / 22, 0, 16);

    this.root.position.set(wx(p.x), 0, wz(p.y));
    // The body leads with the aim while attacking and with movement otherwise
    const attacking = p.attackState !== 'idle';
    const target = title ? 0.95 : dashing ? Math.atan2(p.dashDirY, p.dashDirX) : p.aimAngle;
    this.yaw = lerpAngle(this.yaw, target, damp(attacking ? 40 : 18, dt));
    this.root.rotation.set(0, -this.yaw, 0);

    let sink = 0;
    if (p.burrowState === 'diving') sink = clamp(p.burrowTimer / 0.15, 0, 1);
    else if (p.burrowState === 'underground') sink = 1;
    else if (p.burrowState === 'erupting') sink = -Math.sin(clamp(p.burrowTimer / 0.14, 0, 1) * Math.PI) * 0.5;
    this.root.position.y = -sink * 1.7;
    this.root.visible = sink < 0.98;

    const swing = Math.sin(this.phase);
    const moving = clamp(speed / 180, 0, 1);
    r.legR!.rotation.z = swing * 0.8 * moving;
    r.legL!.rotation.z = -swing * 0.8 * moving;
    r.body.position.y = 0.62 + Math.abs(Math.cos(this.phase)) * 0.05 * moving + Math.sin(time * 2.1) * 0.012;
    r.body.rotation.set(0, 0, dashing ? -0.75 : -0.16 * moving);
    r.head!.rotation.y = Math.sin(time * 0.7) * 0.08;

    const lift = clamp(speed / 380, 0, 1.4) + (dashing ? 0.5 : 0);
    this.capeLift = lerp(this.capeLift, lift, damp(9, dt));
    r.cape!.rotation.z = -this.capeLift * 0.85 + Math.sin(time * 5 + this.phase) * (0.04 + this.capeLift * 0.09);
    r.cape!.rotation.x = Math.sin(time * 3.1) * 0.05;

    this.poseArms(p, r, swing * moving);

    this.uniforms.uFlash.value = clamp(p.hitFlash / 0.22, 0, 1) * 0.75;
    this.uniforms.uGlow.value = p.guaranteedCritTimer > 0 ? 2.1 + Math.sin(time * 14) * 0.6 : 1;
    this.uniforms.uDissolve.value = p.alive ? 0 : clamp(this.uniforms.uDissolve.value + dt * 0.8, 0.05, 1);
  }

  private poseArms(p: PlayerState, r: Rig, walk: number): void {
    const R = r.armR!;
    const L = r.armL!;
    const scythe = p.weaponId === 'scythe';
    let yaw = scythe ? 0.5 : 0.35;
    let lift = scythe ? 0.35 : -0.15;
    let torso = 0;
    if (p.attackState !== 'idle') {
      const t = clamp(p.attackTimer / Math.max(0.001, p.attackDuration), 0, 1);
      const step = p.comboIndex;
      const dir = step === 1 ? -1 : 1;
      const reach = step === 2 ? 2.4 : 1.9;
      // Blade starts behind one shoulder and follows through past the other
      const from = -reach * dir;
      const to = reach * dir;
      if (p.attackState === 'windup') {
        yaw = lerp(yaw, from, t);
        lift = lerp(lift, 0.35, t);
        torso = lerp(0, -0.5 * dir, t);
      } else if (p.attackState === 'active') {
        const e = 1 - (1 - t) ** 2;
        yaw = lerp(from, to, e);
        lift = lerp(0.35, 0.05, e);
        torso = scythe && step === 2 ? e * Math.PI * 2 : lerp(-0.5, 0.6, e) * dir;
      } else {
        const e = t * t;
        yaw = lerp(to, yaw, e);
        lift = lerp(0.05, lift, e);
        torso = lerp(0.6 * dir, 0, e);
      }
    }
    // Positive arm yaw sweeps from the right side of the body to the left
    R.rotation.set(0, yaw * 0.85, lift + walk * 0.15);
    r.body.rotation.y = torso;
    if (p.weaponId === 'daggers') L.rotation.set(0, -yaw * 0.85, lift - walk * 0.15);
    else if (scythe) L.rotation.set(0, yaw * 0.85 - 0.5, lift);
    else L.rotation.set(0, -0.25, -0.75 - walk * 0.6);
  }

  revive(): void {
    this.uniforms.uDissolve.value = 0;
  }

  dispose(): void {
    this.material.dispose();
  }
}

// ---------------------------------------------------------------- Enemies

const leg = (s: Surface, h: number, w = 0.09): ((b: PartBuilder) => void) => (b) => {
  b.add(cyl(w, w * 0.75, h, 6), s, [0, -h / 2, 0]);
  b.add(box(w * 2.6, w * 1.2, w * 1.7), s, [w * 0.6, -h, 0]);
};

const ENEMY_RIGS: Record<EnemyArchetypeId, RigDef> = {
  thrall: {
    body: { at: [0, 0.6, 0], make: (b) => {
      b.add(cyl(0.2, 0.13, 0.4, 7), BONE, [0, 0.2, 0]);
      for (const y of [0.1, 0.2, 0.3]) b.add(torus(0.18, 0.025, Math.PI * 1.5), { ...BONE, color: '#8f836f' }, [0, y, 0], [Math.PI / 2, 0, -Math.PI * 0.75]);
      b.add(gem(0.09), glow(PALETTE.ember, 5), [0.1, 0.24, 0]);
      b.add(box(0.24, 0.12, 0.3), LEATHER, [0, 0, 0]);
      b.add(box(0.2, 0.1, 0.2), IRON, [0, 0.42, 0.22], [0.4, 0, 0]);
    } },
    head: { at: [0.02, 0.52, 0], make: (b) => {
      b.add(ball(0.16, 8, 7), BONE, [0, 0.08, 0], [0, 0, 0], [1.1, 1, 0.9]);
      b.add(box(0.13, 0.07, 0.15), BONE, [0.08, -0.05, 0]);
      for (const z of [0.06, -0.06]) b.add(ball(0.035, 6, 5), glow(PALETTE.ember, 7), [0.14, 0.09, z]);
      b.add(cone(0.05, 0.22, 5), DARK_IRON, [-0.02, 0.27, 0]);
    } },
    armR: { at: [0.02, 0.36, 0.24], make: (b) => {
      b.add(cyl(0.045, 0.04, 0.42, 5), BONE, [0.18, -0.1, 0], [0, 0, 1.2]);
      b.add(blade([[0, -0.05], [0.75, -0.12], [0.92, 0.02], [0.7, 0.1], [0, 0.05]], 0.035), IRON, [0.38, -0.18, 0], [Math.PI / 2, 0, 0]);
      b.add(box(0.6, 0.02, 0.025), glow(PALETTE.ember, 2.5), [0.8, -0.18, -0.1], [0, 0.08, 0]);
    } },
    armL: { at: [0.02, 0.36, -0.24], make: (b) => { b.add(cyl(0.045, 0.04, 0.42, 5), BONE, [0.14, -0.14, 0], [0, 0, 0.8]); } },
    legR: { at: [0, 0, 0.1], make: leg(BONE, 0.52, 0.055) },
    legL: { at: [0, 0, -0.1], make: leg(BONE, 0.52, 0.055) },
  },
  acolyte: {
    body: { at: [0, 0.55, 0], make: (b) => {
      const robe: Surface = { color: '#5a0f1c', rough: 0.9 };
      b.add(cone(0.36, 1.0, 9), robe, [0, 0.02, 0]);
      b.add(torus(0.23, 0.03), BRONZE, [0, 0.12, 0], [Math.PI / 2, 0, 0]);
      b.add(cone(0.24, 0.3, 8), { ...robe, color: '#3d0a13' }, [0, 0.44, 0]);
    } },
    head: { at: [0, 0.62, 0], make: (b) => {
      b.add(cone(0.22, 0.5, 8), { color: '#3d0a13', rough: 0.9 }, [-0.04, 0.12, 0], [0, 0, 0.2]);
      b.add(ball(0.13, 9, 7), { color: '#e8d9d0', rough: 0.3 }, [0.08, 0.03, 0]);
      b.add(ball(0.075, 8, 6), glow(PALETTE.crimson, 7), [0.17, 0.03, 0]);
    } },
    orbit: { at: [0, 0.35, 0], make: (b) => {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        b.add(gem(0.08), glow(PALETTE.crimson, 5), [Math.cos(a) * 0.52, 0, Math.sin(a) * 0.52], [0, a, 0], [0.7, 1.5, 0.7]);
      }
    } },
  },
  charger: {
    body: { at: [0, 0.55, 0], make: (b) => {
      b.add(box(0.95, 0.5, 0.62), IRON, [-0.05, 0.12, 0]);
      b.add(rock(0.36), DARK_IRON, [-0.3, 0.28, 0], [0, 0.4, 0], [1.1, 0.8, 1]);
      for (const x of [-0.42, -0.2, 0.02]) b.add(cone(0.08, 0.28, 5), BRONZE, [x, 0.5, 0], [0, 0, 0.35]);
      b.add(box(0.5, 0.06, 0.66), glow(PALETTE.gold, 1.6), [-0.1, 0.02, 0]);
    } },
    head: { at: [0.5, 0.12, 0], make: (b) => {
      b.add(box(0.4, 0.4, 0.46), DARK_IRON, [0.05, 0, 0]);
      b.add(box(0.14, 0.44, 0.5), BRONZE, [0.24, 0, 0]);
      for (const s of [1, -1]) {
        b.add(cone(0.09, 0.62, 7), BONE, [0.4, 0.08, 0.26 * s], [0, -0.25 * s, -Math.PI / 2 + 0.25]);
        b.add(box(0.04, 0.05, 0.09), glow(PALETTE.gold, 7), [0.32, 0.08, 0.12 * s]);
      }
    } },
    legR: { at: [0.22, 0, 0.26], make: leg(DARK_IRON, 0.46, 0.1) },
    legL: { at: [0.22, 0, -0.26], make: leg(DARK_IRON, 0.46, 0.1) },
    armR: { at: [-0.32, 0, -0.26], make: leg(DARK_IRON, 0.46, 0.1) },
    armL: { at: [-0.32, 0, 0.26], make: leg(DARK_IRON, 0.46, 0.1) },
  },
  obelisk: {
    body: { at: [0, 0.95, 0], make: (b) => {
      const slate: Surface = { color: '#22333b', metal: 0.4, rough: 0.35 };
      b.add(cyl(0.2, 0.32, 1.0, 4), slate, [0, 0.12, 0], [0, Math.PI / 4, 0]);
      b.add(cone(0.285, 0.36, 4), slate, [0, 0.8, 0], [0, Math.PI / 4, 0], [0.99, 1, 0.99]);
      b.add(cone(0.45, 0.5, 4), slate, [0, -0.62, 0], [Math.PI, Math.PI / 4, 0]);
      for (const y of [-0.15, 0.12, 0.4]) b.add(box(0.36, 0.035, 0.36), glow(PALETTE.volt, 4), [0, y, 0], [0, 0, 0], [1.08 - y * 0.3, 1, 1.08 - y * 0.3]);
      b.add(gem(0.12), glow(PALETTE.voltBright, 6), [0, 1.12, 0]);
    } },
    orbit: { at: [0, 0.05, 0], make: (b) => {
      b.add(torus(0.6, 0.03), BRONZE, [0, 0, 0], [Math.PI / 2, 0, 0]);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        b.add(gem(0.09), glow(PALETTE.volt, 5), [Math.cos(a) * 0.6, 0, Math.sin(a) * 0.6]);
      }
    } },
  },
  crusher: {
    body: { at: [0, 0.75, 0], make: (b) => {
      b.add(box(0.6, 0.62, 0.86), BRONZE, [0, 0.32, 0], [0, 0, -0.1]);
      b.add(box(0.5, 0.3, 0.6), DARK_IRON, [0, -0.02, 0]);
      b.add(box(0.06, 0.22, 0.3), glow(PALETTE.ember, 4), [0.31, 0.34, 0]);
      for (const s of [1, -1]) b.add(ball(0.28, 8, 6), IRON, [0, 0.6, 0.5 * s], [0, 0, 0], [1, 0.8, 1]);
      for (const s of [1, -1]) b.add(cone(0.08, 0.3, 5), DARK_IRON, [0, 0.88, 0.52 * s]);
    } },
    head: { at: [0.12, 0.72, 0], make: (b) => {
      b.add(box(0.32, 0.3, 0.32), DARK_IRON, [0, 0.06, 0]);
      b.add(box(0.05, 0.05, 0.24), glow(PALETTE.emberHot, 7), [0.16, 0.08, 0]);
    } },
    armR: { at: [0.05, 0.48, 0.56], make: (b) => {
      b.add(cyl(0.13, 0.15, 0.6, 7), IRON, [0.22, -0.18, 0], [0, 0, 1.1]);
      b.add(cyl(0.05, 0.05, 1.3, 6), LEATHER, [0.75, -0.3, 0], [0, 0, Math.PI / 2]);
      b.add(box(0.42, 0.42, 0.72), DARK_IRON, [1.4, -0.3, 0]);
      b.add(box(0.44, 0.1, 0.74), glow(PALETTE.ember, 2.5), [1.4, -0.3, 0]);
    } },
    armL: { at: [0.05, 0.48, -0.56], make: (b) => { b.add(cyl(0.13, 0.17, 0.66, 7), IRON, [0.16, -0.24, 0], [0, 0, 0.7]); } },
    legR: { at: [0, -0.05, 0.22], make: leg(DARK_IRON, 0.6, 0.15) },
    legL: { at: [0, -0.05, -0.22], make: leg(DARK_IRON, 0.6, 0.15) },
  },
  splitter: {
    body: { at: [0, 0.4, 0], make: (b) => {
      b.add(new THREE.IcosahedronGeometry(0.48, 1), { color: '#4a1808', rough: 0.55 }, [0, 0, 0], [0, 0, 0], [1.05, 0.82, 1.05]);
      b.add(new THREE.IcosahedronGeometry(0.44, 0), glow(PALETTE.ember, 2.6), [0, 0.04, 0], [0.5, 0.4, 0], [1.05, 0.88, 1.05]);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        b.add(rock(0.13), { color: '#1d1310', rough: 0.9 }, [Math.cos(a) * 0.38, 0.2, Math.sin(a) * 0.38], [a, a, 0]);
      }
      for (const z of [0.14, -0.14]) b.add(ball(0.07, 7, 5), glow(PALETTE.emberHot, 8), [0.43, 0.12, z]);
    } },
  },
  bomber: {
    body: { at: [0, 0.55, 0], make: (b) => {
      b.add(ball(0.3, 9, 7), LEATHER, [0, 0.14, 0], [0, 0, 0], [0.95, 1.05, 1.05]);
      b.add(torus(0.29, 0.035), BRONZE, [0, 0.08, 0], [Math.PI / 2, 0, 0]);
      b.add(cyl(0.2, 0.24, 0.5, 8), IRON, [-0.3, 0.3, 0], [0, 0, 0.2]);
      for (const [y, z] of [[0.58, 0.08], [0.6, -0.08], [0.64, 0]]) b.add(ball(0.11, 7, 5), glow(PALETTE.ember, 2.8), [-0.36, y, z]);
    } },
    head: { at: [0.06, 0.48, 0], make: (b) => {
      b.add(ball(0.17, 8, 7), BRONZE, [0, 0.06, 0]);
      b.add(cone(0.1, 0.26, 6), DARK_IRON, [0.18, -0.01, 0], [0, 0, -Math.PI / 2 - 0.3]);
      for (const z of [0.09, -0.09]) b.add(cyl(0.05, 0.05, 0.05, 8), glow(PALETTE.emberHot, 6), [0.15, 0.1, z], [0, 0, Math.PI / 2]);
    } },
    armR: { at: [0, 0.32, 0.3], make: (b) => {
      b.add(cyl(0.06, 0.06, 0.44, 6), LEATHER, [0.18, -0.08, 0], [0, 0, 1.2]);
      b.add(ball(0.13, 8, 6), DARK_IRON, [0.44, -0.12, 0]).add(ball(0.06, 6, 5), glow(PALETTE.ember, 8), [0.44, 0.02, 0]);
    } },
    armL: { at: [0, 0.32, -0.3], make: (b) => { b.add(cyl(0.06, 0.06, 0.4, 6), LEATHER, [0.12, -0.14, 0], [0, 0, 0.7]); } },
    legR: { at: [0, 0, 0.13], make: leg(DARK_IRON, 0.46, 0.08) },
    legL: { at: [0, 0, -0.13], make: leg(DARK_IRON, 0.46, 0.08) },
  },
  warden: {
    body: { at: [0, 0.72, 0], make: (b) => {
      const plate: Surface = { color: '#2f4650', metal: 0.85, rough: 0.32 };
      b.add(box(0.46, 0.6, 0.6), plate, [0, 0.26, 0], [0, 0, -0.06]);
      b.add(cone(0.4, 0.5, 6), DARK_IRON, [0, -0.1, 0]);
      for (const s of [1, -1]) b.add(box(0.36, 0.16, 0.26), plate, [0, 0.56, 0.38 * s], [0.35 * s, 0, 0]);
      // Exposed core on the back marks the weak side
      b.add(gem(0.15), glow(PALETTE.gold, 6), [-0.28, 0.3, 0]);
    } },
    head: { at: [0.02, 0.62, 0], make: (b) => {
      b.add(cyl(0.15, 0.17, 0.32, 6), IRON, [0, 0.08, 0]);
      b.add(box(0.05, 0.04, 0.2), glow(PALETTE.volt, 7), [0.15, 0.1, 0]);
      b.add(cone(0.06, 0.34, 4), BRONZE, [0, 0.38, 0]);
    } },
    armL: { at: [0.18, 0.3, 0], make: (b) => {
      b.add(blade([[-0.62, -0.42], [0.45, -0.46], [0.72, 0], [0.45, 0.46], [-0.62, 0.42], [-0.8, 0]], 0.07), IRON, [0.36, 0, 0], [0, Math.PI / 2, Math.PI / 2]);
      b.add(torus(0.28, 0.035), glow(PALETTE.volt, 4), [0.44, 0.02, 0], [0, Math.PI / 2, 0]);
      b.add(gem(0.11), glow(PALETTE.voltBright, 6), [0.45, 0.02, 0]);
    } },
    armR: { at: [0, 0.42, 0.4], make: (b) => {
      b.add(cyl(0.08, 0.08, 0.46, 6), DARK_IRON, [0.16, -0.12, 0], [0, 0, 1.1]);
      b.add(cyl(0.035, 0.035, 1.5, 6), LEATHER, [0.55, -0.2, 0], [0, 0, Math.PI / 2]);
      b.add(cone(0.09, 0.4, 5), glow(PALETTE.volt, 3), [1.45, -0.2, 0], [0, 0, -Math.PI / 2]);
    } },
    legR: { at: [0, -0.05, 0.16], make: leg(DARK_IRON, 0.58, 0.11) },
    legL: { at: [0, -0.05, -0.16], make: leg(DARK_IRON, 0.58, 0.11) },
  },
  wraith: {
    body: { at: [0, 0.75, 0], make: (b) => {
      const veil: Surface = { color: '#2a070f', rough: 0.95 };
      b.add(cone(0.34, 1.1, 7), veil, [-0.08, -0.05, 0], [0, 0, -0.2]);
      for (const z of [-0.2, 0, 0.2]) b.add(cone(0.1, 0.62, 4), veil, [-0.34, -0.42, z], [0, 0, Math.PI - 0.7]);
      b.add(gem(0.1), glow(PALETTE.crimson, 6), [0.14, 0.24, 0], [0, 0, 0], [1, 1.6, 1]);
    } },
    head: { at: [0, 0.6, 0], make: (b) => {
      b.add(ball(0.18, 8, 7), { color: '#18050a', rough: 1 }, [0, 0, 0], [0, 0, 0], [1.1, 1.1, 1]);
      b.add(blade([[-0.18, 0], [0, 0.17], [0.2, 0], [0, -0.17]], 0.03), BONE, [0.16, 0, 0], [0, Math.PI / 2, Math.PI / 2]);
      for (const z of [0.06, -0.06]) b.add(box(0.03, 0.03, 0.07), glow(PALETTE.crimson, 9), [0.2, 0.03, z], [z * 5, 0, 0]);
      for (const s of [1, -1]) b.add(cone(0.05, 0.4, 5), BONE, [-0.06, 0.22, 0.12 * s], [0.45 * s, 0, 0.35]);
    } },
    armR: { at: [0.05, 0.34, 0.22], make: (b) => {
      b.add(blade([[0, -0.03], [0.5, -0.18], [1.0, -0.1], [0.5, 0.0], [0, 0.05]], 0.025), glow(PALETTE.crimson, 2.2), [0.18, -0.05, 0], [Math.PI / 2, 0, 0]);
    } },
    armL: { at: [0.05, 0.34, -0.22], make: (b) => {
      b.add(blade([[0, 0.03], [0.5, 0.18], [1.0, 0.1], [0.5, 0.0], [0, -0.05]], 0.025), glow(PALETTE.crimson, 2.2), [0.18, -0.05, 0], [Math.PI / 2, 0, 0]);
    } },
  },
};

// ---------------------------------------------------------------- Bosses

const twinRig = (core: string, bright: string): RigDef => ({
  body: { at: [0, 1.15, 0], make: (b) => {
    const shell: Surface = { color: '#25343c', metal: 0.9, rough: 0.28 };
    b.add(new THREE.IcosahedronGeometry(0.5, 0), shell, [0, 0.15, 0], [0, 0.3, 0], [0.9, 1.15, 0.9]);
    b.add(gem(0.3), glow(core, 5), [0.24, 0.2, 0]);
    b.add(cone(0.34, 0.95, 6), shell, [0, -0.7, 0], [Math.PI, 0, 0]);
    b.add(torus(0.5, 0.05), BRONZE, [0, -0.22, 0], [Math.PI / 2, 0, 0]);
    for (const s of [1, -1]) b.add(blade([[0, 0], [0.7, 0.35], [1.15, 0.95], [0.4, 0.5], [0, 0.3]], 0.05), shell, [-0.15, 0.3, 0.3 * s], [0, -Math.PI / 2 * s, 0]);
  } },
  head: { at: [0.05, 0.86, 0], make: (b) => {
    b.add(cone(0.24, 0.5, 6), STEEL, [0, 0.12, 0]);
    b.add(box(0.05, 0.05, 0.26), glow(bright, 9), [0.18, 0.02, 0]);
    b.add(cone(0.05, 0.6, 4), glow(core, 3), [-0.05, 0.5, 0]);
  } },
  armR: { at: [0.1, 0.35, 0.62], make: (b) => { b.add(gem(0.2), IRON).add(blade([[0, -0.12], [1.1, -0.08], [1.5, 0.1], [0.9, 0.16], [0, 0.12]], 0.05), glow(core, 1.8), [0.15, 0, 0], [Math.PI / 2, 0, 0]); } },
  armL: { at: [0.1, 0.35, -0.62], make: (b) => { b.add(gem(0.2), IRON).add(blade([[0, 0.12], [1.1, 0.08], [1.5, -0.1], [0.9, -0.16], [0, -0.12]], 0.05), glow(core, 1.8), [0.15, 0, 0], [Math.PI / 2, 0, 0]); } },
  orbit: { at: [0, 0.1, 0], make: (b) => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      b.add(gem(0.12), glow(bright, 4), [Math.cos(a) * 1.05, 0, Math.sin(a) * 1.05], [0, a, 0], [0.6, 1.6, 0.6]);
    }
  } },
});

const BOSS_RIGS: Record<string, RigDef> = {
  iron_reaper: {
    body: { at: [0, 1.25, 0], make: (b) => {
      b.add(box(0.95, 1.0, 1.3), IRON, [0, 0.45, 0], [0, 0, -0.1]);
      b.add(box(0.75, 0.45, 0.9), DARK_IRON, [0, -0.15, 0]);
      b.add(box(0.1, 0.5, 0.62), DARK_IRON, [0.5, 0.45, 0]);
      for (const z of [-0.2, 0, 0.2]) b.add(box(0.08, 0.44, 0.09), glow(PALETTE.ember, 6), [0.55, 0.45, z]);
      for (const s of [1, -1]) {
        b.add(ball(0.42, 9, 7), BRONZE, [0, 0.92, 0.78 * s], [0, 0, 0], [1.05, 0.85, 1]);
        for (const x of [-0.18, 0.1]) b.add(cone(0.1, 0.42, 5), DARK_IRON, [x, 1.3, 0.86 * s], [0.3 * s, 0, 0]);
        b.add(cyl(0.12, 0.15, 0.7, 7), DARK_IRON, [-0.5, 1.05, 0.34 * s], [0, 0, 0.25]);
        b.add(cyl(0.09, 0.09, 0.06, 7), glow(PALETTE.ember, 7), [-0.59, 1.41, 0.34 * s], [0, 0, 0.25]);
      }
    } },
    head: { at: [0.28, 1.05, 0], make: (b) => {
      b.add(box(0.46, 0.42, 0.44), DARK_IRON, [0, 0.08, 0]);
      b.add(box(0.05, 0.07, 0.32), glow(PALETTE.emberHot, 9), [0.24, 0.12, 0]);
      for (const s of [1, -1]) b.add(cone(0.09, 0.6, 6), BONE, [0, 0.4, 0.28 * s], [0.6 * s, 0, 0]);
      b.add(box(0.14, 0.12, 0.3), IRON, [0.2, -0.1, 0]);
    } },
    armR: { at: [0.05, 0.75, 0.9], make: (b) => {
      b.add(cyl(0.2, 0.24, 0.9, 8), IRON, [0.32, -0.28, 0], [0, 0, 1.1]);
      b.add(cyl(0.08, 0.08, 0.7, 6), LEATHER, [0.95, -0.45, 0], [0, 0, Math.PI / 2]);
      b.add(blade([[0, -0.2], [1.8, -0.5], [2.0, 0.05], [1.6, 0.34], [0, 0.22]], 0.1), DARK_IRON, [1.2, -0.45, 0], [Math.PI / 2, 0, 0]);
      b.add(blade([[0.1, -0.24], [1.8, -0.56], [1.8, -0.42], [0.1, -0.14]], 0.12), glow(PALETTE.ember, 4), [1.2, -0.45, 0], [Math.PI / 2, 0, 0]);
    } },
    armL: { at: [0.05, 0.75, -0.9], make: (b) => {
      b.add(cyl(0.2, 0.26, 1.0, 8), IRON, [0.24, -0.38, 0], [0, 0, 0.7]);
      for (const z of [-0.14, 0, 0.14]) b.add(cone(0.07, 0.36, 5), BONE, [0.68, -0.8, z], [0, 0, -2.3]);
    } },
    legR: { at: [0, -0.2, 0.36], make: leg(DARK_IRON, 0.95, 0.22) },
    legL: { at: [0, -0.2, -0.36], make: leg(DARK_IRON, 0.95, 0.22) },
  },
  storm_twins_0: twinRig(PALETTE.volt, PALETTE.voltBright),
  storm_twins_1: twinRig(PALETTE.frostDeep, PALETTE.frostBright),
  crimson_sovereign: {
    body: { at: [0, 1.35, 0], make: (b) => {
      const robe: Surface = { color: '#3a0711', rough: 0.85 };
      b.add(cone(0.72, 1.9, 10), robe, [-0.05, -0.32, 0]);
      b.add(box(0.5, 0.62, 0.78), { color: '#4a0d18', metal: 0.8, rough: 0.3 }, [0.02, 0.5, 0], [0, 0, -0.06]);
      b.add(gem(0.2), glow(PALETTE.crimson, 7), [0.3, 0.55, 0], [0, 0, 0], [0.7, 1.4, 0.8]);
      b.add(torus(0.36, 0.05), BRONZE, [0, 0.1, 0], [Math.PI / 2, 0, 0]);
      for (const s of [1, -1]) {
        b.add(cone(0.24, 0.7, 5), BRONZE, [-0.05, 0.92, 0.56 * s], [0.9 * s, 0, 0]);
        b.add(cone(0.12, 0.5, 5), BRONZE, [-0.1, 0.74, 0.7 * s], [1.3 * s, 0, 0]);
      }
    } },
    head: { at: [0.03, 1.05, 0], make: (b) => {
      b.add(ball(0.21, 9, 8), { color: '#e6dccf', rough: 0.4 }, [0, 0.05, 0]);
      for (const z of [0.08, -0.08]) b.add(box(0.04, 0.035, 0.09), glow(PALETTE.crimson, 10), [0.2, 0.08, z], [z * 4, 0, 0]);
      b.add(cyl(0.22, 0.2, 0.12, 8), BRONZE, [0, 0.2, 0]);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        b.add(cone(0.045, 0.42, 4), i % 2 ? BRONZE : glow(PALETTE.gold, 2.5), [Math.cos(a) * 0.2, 0.42, Math.sin(a) * 0.2]);
      }
    } },
    armR: { at: [0.05, 0.72, 0.58], make: (b) => {
      b.add(cyl(0.09, 0.11, 0.7, 6), { color: '#4a0d18', metal: 0.7, rough: 0.35 }, [0.24, -0.18, 0], [0, 0, 1.15]);
      b.add(blade([[0, -0.07], [1.3, -0.16], [1.9, 0.12], [1.2, 0.08], [0, 0.07]], 0.05), glow(PALETTE.crimson, 2.4), [0.55, -0.3, 0], [Math.PI / 2, 0, 0]);
    } },
    armL: { at: [0.05, 0.72, -0.58], make: (b) => {
      b.add(cyl(0.09, 0.11, 0.7, 6), { color: '#4a0d18', metal: 0.7, rough: 0.35 }, [0.24, -0.18, 0], [0, 0, 1.15]);
      b.add(blade([[0, 0.07], [1.3, 0.16], [1.9, -0.12], [1.2, -0.08], [0, -0.07]], 0.05), glow(PALETTE.crimson, 2.4), [0.55, -0.3, 0], [Math.PI / 2, 0, 0]);
    } },
    orbit: { at: [-0.5, 0.75, 0], make: (b) => {
      b.add(torus(0.95, 0.045, Math.PI * 2, 40), glow(PALETTE.crimson, 4), [0, 0, 0], [0, Math.PI / 2, 0]);
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        b.add(gem(0.1), glow(PALETTE.gold, 4), [0, Math.sin(a) * 0.95, Math.cos(a) * 0.95], [a, 0, 0], [0.6, 2, 0.6]);
      }
    } },
  },
};

const HOVERS = new Set<string>(['acolyte', 'obelisk', 'wraith', 'storm_twins', 'crimson_sovereign']);
const DEATH_TIME = 0.55;

function rigKey(e: EnemyInstance): string {
  return e.defId === 'storm_twins' ? `storm_twins_${e.bossTwinIndex ?? 0}` : e.defId;
}

export class EnemyModel {
  readonly root = new THREE.Group();
  readonly uid: number;
  private readonly rig: Rig;
  private readonly uniforms: ActorUniforms;
  private readonly material: THREE.MeshStandardMaterial;
  private readonly baseScale: number;
  private readonly bodyY: number;
  private yaw: number;
  private phase = Math.random() * 6;
  private spawnT = 0;
  private deathT = 0;

  constructor(e: EnemyInstance) {
    const { material, uniforms } = createActorMaterial(e.elite ? PALETTE.gold : '#5f7488');
    this.material = material;
    this.uniforms = uniforms;
    this.uid = e.uid;
    const key = rigKey(e);
    this.rig = buildRig(key, e.isBoss ? BOSS_RIGS[key] : ENEMY_RIGS[e.defId as EnemyArchetypeId], material, this.root);
    const baseRadius = e.isBoss && e.bossId ? getBossDef(e.bossId).radius : getEnemyDef(e.defId as EnemyArchetypeId).radius;
    this.baseScale = e.radius / baseRadius;
    this.bodyY = this.rig.body.position.y;
    this.yaw = e.facing;
  }

  /** World height of the model, used to place health bars and text. */
  get height(): number {
    return (this.bodyY + 1.15) * this.baseScale;
  }

  get dead(): boolean {
    return this.deathT >= DEATH_TIME;
  }

  /** Plays the dissolve after the simulation has dropped this enemy. */
  updateDeath(dt: number): void {
    this.deathT += dt;
    const t = clamp(this.deathT / DEATH_TIME, 0, 1);
    this.uniforms.uDissolve.value = t;
    this.root.position.y += dt * 0.35;
    this.root.rotation.z = t * 0.35;
  }

  update(e: EnemyInstance, time: number, dt: number): void {
    const r = this.rig;
    const frozen = e.frozenTimer > 0;
    const step = frozen ? 0 : dt;
    this.spawnT = Math.min(1, this.spawnT + dt * 2.6);
    const speed = Math.hypot(e.vx, e.vy);
    this.phase += step * clamp(speed / 16, 0, 14);
    this.yaw = lerpAngle(this.yaw, e.facing, damp(14, step));

    const hover = HOVERS.has(e.defId);
    const t = clamp(e.stateTimer / Math.max(0.01, e.stateDuration), 0, 1);
    const windup = e.state === 'windup' ? t : 0;
    const attack = e.state === 'attack' ? t : 0;
    const stunned = e.state === 'stunned';

    let y = (this.spawnT - 1) * 0.5;
    if (hover && !stunned) y += Math.sin(time * 2.4 + e.uid) * 0.09;
    if (e.defId === 'splitter' && e.state === 'attack') y += Math.sin(t * Math.PI) * 1.3;
    if (e.attackPattern === 'leap_slam' && e.state === 'attack') y += Math.sin(t * Math.PI) * 2.6;
    const shiver = frozen ? 0 : windup > 0 ? Math.sin(time * 70) * 0.018 * windup : 0;
    this.root.position.set(wx(e.x) + shiver, y, wz(e.y));
    this.root.rotation.set(0, -this.yaw, 0);
    this.root.scale.setScalar(1.1 * this.baseScale * lerp(0.6, 1, this.spawnT));

    const sw = Math.sin(this.phase);
    const moving = clamp(speed / 90, 0, 1);
    if (r.legR) r.legR.rotation.z = sw * 0.7 * moving;
    if (r.legL) r.legL.rotation.z = -sw * 0.7 * moving;

    let lean = -0.1 * moving + windup * 0.32 - (attack > 0 ? 0.42 * (1 - attack) : 0);
    let roll = 0;
    if (stunned) {
      lean = 0.3;
      roll = Math.sin(time * 5) * 0.16;
    }
    r.body.rotation.z = lerp(r.body.rotation.z, lean, damp(18, step));
    r.body.rotation.x = roll;
    r.body.position.y = this.bodyY + Math.abs(Math.cos(this.phase)) * 0.06 * moving;

    if (e.defId === 'splitter') {
      const squash = 1 + Math.sin(time * 6 + e.uid) * 0.06 - windup * 0.3;
      r.body.scale.set(2 - squash, squash, 2 - squash);
    } else if (e.defId === 'charger') {
      if (r.armR) r.armR.rotation.z = -sw * 0.7 * moving;
      if (r.armL) r.armL.rotation.z = sw * 0.7 * moving;
      if (r.head) r.head.rotation.z = -windup * 0.5;
    } else {
      this.poseArms(e, r, windup, attack, sw * moving, step);
    }
    if (r.orbit) {
      const spin = 1.1 + windup * 9 + (e.bossPhase - 1) * 0.8;
      if (e.defId === 'crimson_sovereign') r.orbit.rotation.x += step * spin * 0.5;
      else r.orbit.rotation.y += step * spin;
    }

    this.uniforms.uFlash.value = clamp(e.hitFlash / 0.14, 0, 1) * 0.85;
    this.uniforms.uFrost.value = lerp(this.uniforms.uFrost.value, frozen ? 1 : e.chillTimer > 0 ? 0.45 : 0, damp(12, dt));
    this.uniforms.uGlow.value = 1 + windup * 1.3 + (e.isBoss ? (e.bossPhase - 1) * 0.4 : 0) - (stunned ? 0.7 : 0);
  }

  private poseArms(e: EnemyInstance, r: Rig, windup: number, attack: number, walk: number, dt: number): void {
    const k = damp(attack > 0 ? 34 : 14, dt);
    const slam = e.defId === 'crusher' || e.attackPattern === 'cleave_sweep' || e.attackPattern === 'leap_slam';
    let ry = 0.15;
    let rz = -0.1 + walk * 0.35;
    if (windup > 0) {
      ry = slam ? 0 : -1.5 * windup;
      rz = slam ? 2.0 * windup : 0.5 * windup;
    } else if (attack > 0 || e.state === 'attack') {
      ry = slam ? 0 : lerp(-0.6, 1.7, attack);
      rz = slam ? -0.55 : 0;
    } else if (e.state === 'stunned') {
      rz = -0.9;
    }
    if (r.armR) {
      r.armR.rotation.y = lerp(r.armR.rotation.y, ry, k);
      r.armR.rotation.z = lerp(r.armR.rotation.z, rz, k);
    }
    if (!r.armL) return;
    if (e.defId === 'warden') {
      // Shield lowers whenever the guard is actually down, so the opening is visible
      const open = e.state === 'recover' || e.state === 'stunned';
      r.armL.rotation.y = lerp(r.armL.rotation.y, open ? -1.35 : 0, damp(12, dt));
      r.armL.position.x = lerp(r.armL.position.x, e.state === 'attack' ? 0.5 : open ? 0 : 0.18, damp(20, dt));
    } else {
      const mirror = e.defId === 'wraith' || e.isBoss;
      r.armL.rotation.y = lerp(r.armL.rotation.y, mirror ? -ry : -0.1, k);
      r.armL.rotation.z = lerp(r.armL.rotation.z, mirror ? rz : -0.1 - walk * 0.35, k);
    }
  }

  dispose(): void {
    this.root.removeFromParent();
    this.material.dispose();
  }
}
