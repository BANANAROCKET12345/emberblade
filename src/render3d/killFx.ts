import * as THREE from 'three';
import { KillStyle, PALETTE } from '../types';
import type { CombatEffects } from './effects';
import { clamp, HALF_D, HALF_W, wx, wz } from './space';

const mat4 = new THREE.Matrix4();
const quat = new THREE.Quaternion();
const spin = new THREE.Quaternion();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const axis = new THREE.Vector3();
const col = new THREE.Color();
const X = new THREE.Vector3(1, 0, 0);

const MAX_SHARDS = 160;
const MAX_BLADES = 40;
const MAX_WISPS = 24;
const MAX_SHAPES = 6;
/** Kills closer together than this, in real seconds, count as one chain. */
export const CHAIN_WINDOW = 1.5;

export interface KillLook {
  /** Light, edge and spark colour. */
  hot: string;
  /** Colour of the solid pieces. */
  chunk: string;
  /** How strongly the pieces glow when they break off. */
  heat: number;
}

export const KILL_LOOKS: Record<KillStyle, KillLook> = {
  steel: { hot: '#ffd9a0', chunk: '#4a4650', heat: 1.6 },
  ember: { hot: PALETTE.ember, chunk: '#2a1a14', heat: 4 },
  volt: { hot: PALETTE.volt, chunk: '#3a3a52', heat: 3 },
  frost: { hot: PALETTE.frostBright, chunk: '#9fdcf5', heat: 0.7 },
  blood: { hot: PALETTE.crimsonBright, chunk: '#5c0a16', heat: 1.8 },
};

/** The callout for a chain of kills, or null while it is too short to mention. */
export function chainTitle(n: number): string | null {
  if (n < 2) return null;
  return n === 2 ? '双斩' : n === 3 ? '三连斩' : n === 4 ? '四连斩' : `无双 ×${n}`;
}

/** Counts kills that follow each other quickly. */
export class KillChain {
  count = 0;
  private left = 0;

  add(): number {
    this.count = this.left > 0 ? this.count + 1 : 1;
    this.left = CHAIN_WINDOW;
    return this.count;
  }

  tick(dt: number): void {
    this.left = Math.max(0, this.left - dt);
  }

  clear(): void {
    this.count = this.left = 0;
  }
}

interface Shard {
  p: THREE.Vector3;
  v: THREE.Vector3;
  q: THREE.Quaternion;
  axis: THREE.Vector3;
  rate: number;
  size: THREE.Vector3;
  color: THREE.Color;
  heat: number;
  age: number;
  life: number;
}

interface Blade {
  p: THREE.Vector3;
  dir: THREE.Vector3;
  length: number;
  width: number;
  color: THREE.Color;
  age: number;
  life: number;
}

interface Wisp {
  p: THREE.Vector3;
  v: THREE.Vector3;
  color: string;
  age: number;
  trail: number;
}

interface Shape {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  size: number;
  tall: number;
  age: number;
  life: number;
}

interface Cue {
  at: number;
  run: () => void;
}

export interface KillOptions {
  x: number;
  y: number;
  style: KillStyle;
  angle: number;
  cut: boolean;
  elite: boolean;
  boss: boolean;
  color: string;
}

/**
 * What an enemy leaves behind in 3D: tumbling pieces, blades of light, pillars, shock domes and souls
 * that fly to the hero. Everything comes from fixed pools, so a crowd dying at once costs no allocation spike.
 */
export class KillFx {
  readonly root = new THREE.Group();
  /** 0..1, lowered by the quality tier and the calm-motion setting. */
  amount = 1;
  /** Lowered when the player asked for fewer flashes. */
  light = 1;
  private readonly shardMesh: THREE.InstancedMesh;
  private readonly shardHeat: THREE.InstancedBufferAttribute;
  private readonly bladeMesh: THREE.InstancedMesh;
  private readonly wispMesh: THREE.InstancedMesh;
  private readonly pillars: Shape[];
  private readonly domes: Shape[];
  private shards: Shard[] = [];
  private blades: Blade[] = [];
  private wisps: Wisp[] = [];
  private cues: Cue[] = [];

  constructor(private readonly fx: CombatEffects, noise: THREE.Texture) {
    // An uneven splinter: a stretched tetrahedron reads as broken plate, not as a cube
    const splinter = new THREE.TetrahedronGeometry(1).scale(1, 0.55, 0.7);
    this.shardHeat = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHARDS), 1);
    this.shardHeat.setUsage(THREE.DynamicDrawUsage);
    splinter.setAttribute('aHeat', this.shardHeat);
    const solid = new THREE.MeshStandardMaterial({ flatShading: true, metalness: 0.45, roughness: 0.32 });
    solid.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aHeat; varying float vHeat;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHeat = aHeat;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vHeat;')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += (vColor.rgb*1.6 + vec3(0.03))*vHeat;');
    };
    solid.customProgramCacheKey = () => 'ember-shard';
    this.shardMesh = this.pool(splinter, solid, MAX_SHARDS, 0);
    this.shardMesh.castShadow = true;

    const light = () => new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    this.bladeMesh = this.pool(new THREE.OctahedronGeometry(1), light(), MAX_BLADES, 13);
    this.wispMesh = this.pool(new THREE.OctahedronGeometry(0.085), light(), MAX_WISPS, 13);

    const shell = (fragmentShader: string) => new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uPow: { value: 1 }, uC: { value: new THREE.Color() }, uNoise: { value: noise } },
      vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 mv = modelViewMatrix*vec4(position,1.0); vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }',
      fragmentShader,
    });
    const pillar = shell(/* glsl */ `
      uniform float uT,uPow; uniform vec3 uC; uniform sampler2D uNoise; varying vec2 vUv; varying vec3 vN,vV;
      void main(){
        float face = clamp(abs(dot(normalize(vN),normalize(vV))), 0.0, 1.0);
        float low = clamp(1.0-vUv.y, 0.0, 1.0);   // a negative base in pow() is NaN, which bloom turns into a white blob
        float n = texture2D(uNoise, vec2(vUv.x*2.0, vUv.y*0.5 - uT*1.4)).r;
        float body = pow(face,2.5)*(0.35+n*1.2)*pow(low,1.6);
        float fade = smoothstep(0.0,0.08,uT)*pow(1.0-uT,1.7);
        gl_FragColor = vec4((uC*body*1.5 + vec3(1.0,0.95,0.85)*pow(face,9.0)*pow(low,2.5)*0.7)*fade*uPow, 1.0);
      }`);
    const dome = shell(/* glsl */ `
      uniform float uT,uPow; uniform vec3 uC; uniform sampler2D uNoise; varying vec2 vUv; varying vec3 vN,vV;
      void main(){
        float rim = pow(clamp(1.0-abs(dot(normalize(vN),normalize(vV))),0.0,1.0),3.5);
        float n = texture2D(uNoise, vUv*vec2(3.0,1.5) + uT*0.2).r;
        gl_FragColor = vec4(uC*rim*(0.5+n)*pow(1.0-uT,2.0)*1.5*uPow, 1.0);
      }`);
    this.pillars = this.shapes(new THREE.CylinderGeometry(1, 1.15, 1, 28, 1, true).translate(0, 0.5, 0), pillar);
    this.domes = this.shapes(new THREE.SphereGeometry(1, 32, 12, 0, Math.PI * 2, 0, Math.PI / 2), dome);
    this.root.add(this.shardMesh, this.bladeMesh, this.wispMesh);
  }

  private pool(geo: THREE.BufferGeometry, material: THREE.Material, n: number, order: number): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, material, n);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    m.count = 0;
    m.frustumCulled = false;
    m.renderOrder = order;
    return m;
  }

  private shapes(geo: THREE.BufferGeometry, proto: THREE.ShaderMaterial): Shape[] {
    const noise = proto.uniforms.uNoise.value;
    return Array.from({ length: MAX_SHAPES }, () => {
      const own = proto.clone();
      own.uniforms.uNoise.value = noise;
      const mesh = new THREE.Mesh(geo, own);
      mesh.visible = false;
      mesh.frustumCulled = false;
      mesh.renderOrder = 11;
      mesh.layers.set(1);
      this.root.add(mesh);
      return { mesh, size: 1, tall: 1, age: 1, life: 0 };
    });
  }

  get busy(): number {
    return this.shards.length + this.blades.length + this.wisps.length + this.cues.length;
  }

  // ---------------------------------------------------------------- Building blocks

  burst(x: number, z: number, n: number, look: KillLook, force: number, size: number, angle?: number): void {
    const count = Math.round(n * this.amount);
    for (let i = 0; i < count; i++) {
      if (this.shards.length >= MAX_SHARDS) this.shards.shift();
      const a = angle === undefined || Math.random() < 0.3 ? Math.random() * Math.PI * 2 : angle + (Math.random() - 0.5) * 1.7;
      const f = force * (0.35 + Math.random() * 0.65);
      const s = size * (0.45 + Math.random() * 0.85);
      this.shards.push({
        p: new THREE.Vector3(x + Math.cos(a) * 0.15, 0.3 + Math.random() * 1.1, z + Math.sin(a) * 0.15),
        v: new THREE.Vector3(Math.cos(a) * f, 2.2 + Math.random() * force * 0.7, Math.sin(a) * f),
        q: new THREE.Quaternion().random(),
        axis: new THREE.Vector3().randomDirection(),
        rate: 5 + Math.random() * 12,
        size: new THREE.Vector3(s * (1 + Math.random()), s, s),
        color: new THREE.Color(look.chunk).lerp(col.set(look.hot), Math.random() * 0.4),
        heat: look.heat * (0.5 + Math.random()),
        age: 0,
        life: 0.9 + Math.random() * 0.8,
      });
    }
  }

  /** A spindle of light through a point. */
  blade(x: number, y: number, z: number, dir: THREE.Vector3, length: number, width: number, color: string, life: number): void {
    if (this.blades.length >= MAX_BLADES) this.blades.shift();
    this.blades.push({ p: new THREE.Vector3(x, y, z), dir: dir.clone().normalize(), length, width, color: new THREE.Color(color), age: 0, life });
  }

  private shape(list: Shape[], x: number, z: number, size: number, tall: number, color: string, life: number, power: number): void {
    const s = list.find((k) => !k.mesh.visible) ?? list.reduce((a, b) => (b.age / b.life > a.age / a.life ? b : a));
    Object.assign(s, { size, tall, age: 0, life });
    s.mesh.visible = true;
    s.mesh.position.set(x, 0.03, z);
    s.mesh.scale.setScalar(0.001);
    s.mesh.material.uniforms.uT.value = 0;
    s.mesh.material.uniforms.uC.value.set(color);
    s.mesh.material.uniforms.uPow.value = power * this.light;
  }

  pillar(x: number, z: number, radius: number, tall: number, color: string, life = 0.6, power = 1): void {
    this.shape(this.pillars, x, z, radius, tall, color, life, power);
  }

  dome(x: number, z: number, radius: number, color: string, life = 0.5, power = 1): void {
    this.shape(this.domes, x, z, radius, radius * 0.75, color, life, power);
  }

  private souls(x: number, z: number, n: number, color: string): void {
    for (let i = 0; i < n && this.wisps.length < MAX_WISPS; i++) {
      const a = Math.random() * Math.PI * 2;
      this.wisps.push({ p: new THREE.Vector3(x, 0.8, z), v: new THREE.Vector3(Math.cos(a) * 3.2, 3 + Math.random() * 2.5, Math.sin(a) * 3.2), color, age: -i * 0.05, trail: 0 });
    }
  }

  // ---------------------------------------------------------------- Kills

  kill(k: KillOptions): void {
    const x = wx(k.x);
    const z = wz(k.y);
    const look = KILL_LOOKS[k.style];
    const big = k.boss ? 1.9 : k.elite ? 1.35 : 1;
    const fx = this.fx;

    if (k.cut) {
      // The blade's path hangs in the air for a moment, across the blow
      const side = k.angle + Math.PI / 2;
      axis.set(Math.cos(side), 0.55 * (Math.random() < 0.5 ? 1 : -1), Math.sin(side));
      this.blade(x, 0.8 * big, z, axis, 2.1 * big, 0.055, look.hot, 0.24);
      this.blade(x, 0.8 * big, z, axis, 1.5 * big, 0.025, '#ffffff', 0.17);
    }
    switch (k.style) {
      case 'frost':
        this.burst(x, z, k.elite ? 26 : 17, look, 5.2, 0.15 * big);
        this.dome(x, z, 1.5 * big, look.hot, 0.4, 0.9);
        fx.sparks.burst({ x, y: 0.6, z, count: 22, color: look.hot, speed: [0.4, 3.4], size: [0.035, 0.08], life: [0.5, 1.2], lift: 2, gravity: 1.2, drag: 2.4, power: 1.5 }, this.amount);
        break;
      case 'ember':
        this.burst(x, z, 9, look, 3.8, 0.1 * big);
        this.pillar(x, z, 0.5 * big, 3 * big, look.hot, 0.5, 0.75);
        // Ash keeps rising from where the body burned away
        fx.sparks.burst({ x, y: 0.5, z, count: 26, color: look.hot, speed: [0.2, 1.3], size: [0.05, 0.12], life: [0.7, 1.6], lift: 3, gravity: -0.9, drag: 1.4, power: 2 }, this.amount);
        break;
      case 'volt':
        this.burst(x, z, 9, look, 5, 0.09 * big);
        for (let i = 0; i < (k.elite ? 2 : 1); i++) fx.addBolt(k.x + (Math.random() - 0.5) * 90, k.y - 60, 8, k.x, k.y, look.hot);
        for (let i = 0; i < 2; i++) {
          const a = Math.random() * Math.PI * 2;
          fx.addBolt(k.x, k.y, 0.8, k.x + Math.cos(a) * 62, k.y + Math.sin(a) * 62, look.hot);
        }
        this.pillar(x, z, 0.28 * big, 6, look.hot, 0.28, 0.9);
        break;
      case 'blood':
        this.burst(x, z, 11, look, 5, 0.1 * big, k.angle);
        fx.dust.burst({ x, y: 0.8, z, count: 16, color: '#7a0a18', speed: [2, 7], size: [0.09, 0.2], life: [0.35, 0.8], angle: k.angle, spread: 0.7, lift: 3 }, this.amount);
        fx.addRing(k.x, k.y, 62 * big, look.hot, 0.4, 1.2);
        break;
      default:
        this.burst(x, z, 12, look, 5.4, 0.105 * big, k.angle);
        fx.sparks.burst({ x, y: 0.8, z, count: 12, color: look.hot, speed: [5, 11], size: [0.06, 0.12], life: [0.16, 0.38], angle: k.angle, spread: 0.5, power: 2 }, this.amount);
    }
    if (k.boss) this.finale(k, look);
    else {
      if (k.elite) {
        this.pillar(x, z, 0.75, 5.5, PALETTE.gold, 0.8, 0.95);
        this.dome(x, z, 2.6, PALETTE.gold, 0.55);
        this.burst(x, z, 14, { ...look, hot: PALETTE.gold }, 6.5, 0.13);
      }
      this.souls(x, z, k.elite ? 5 : 2, k.color);
    }
  }

  /** A boss comes apart in steps: light breaks out of the body, small blasts, then the whole thing goes. */
  private finale(k: KillOptions, look: KillLook): void {
    const x = wx(k.x);
    const z = wz(k.y);
    const later = (at: number, run: () => void) => this.cues.push({ at, run });
    for (let i = 0; i < 9; i++) {
      later(i * 0.035, () => {
        axis.randomDirection();
        axis.y = Math.abs(axis.y) * 0.9 + 0.1;
        this.blade(x + axis.x * 1.3, 1.1 + axis.y * 1.3, z + axis.z * 1.3, axis, 2.6, 0.07, i % 2 ? k.color : PALETTE.gold, 0.4);
      });
    }
    for (let i = 0; i < 4; i++) {
      later(0.1 + i * 0.07, () => {
        const a = i * 2.4;
        const bx = x + Math.cos(a) * 0.9;
        const bz = z + Math.sin(a) * 0.9;
        this.burst(bx, bz, 8, look, 5, 0.13);
        this.dome(bx, bz, 1.2, k.color, 0.3, 0.7);
      });
    }
    later(0.42, () => {
      this.pillar(x, z, 1.5, 11, k.color, 1.3, 1.1);
      this.pillar(x, z, 0.6, 12, PALETTE.gold, 1, 1);
      this.dome(x, z, 6.5, k.color, 0.9, 1.2);
      this.burst(x, z, 60, { ...look, hot: k.color, heat: 3.5 }, 10, 0.19);
      this.fx.addRing(k.x, k.y, 330, k.color, 0.9, 1.8);
      this.fx.addRing(k.x, k.y, 210, PALETTE.gold, 0.6, 1.5);
      this.souls(x, z, 14, k.color);
    });
  }

  /** The room's last enemy, or a long chain, gets a wider answer from the ground. */
  flourish(px: number, py: number, color: string): void {
    this.dome(wx(px), wz(py), 3.2, color, 0.6, 0.8);
    this.fx.addRing(px, py, 150, color, 0.55, 1.2);
  }

  // ---------------------------------------------------------------- Frame

  update(dt: number, heroX: number, heroY: number): void {
    if (this.cues.length) {
      const due = this.cues.filter((c) => (c.at -= dt) <= 0);
      if (due.length) {
        this.cues = this.cues.filter((c) => c.at > 0);
        due.forEach((c) => c.run());
      }
    }

    this.shards = this.shards.filter((s) => (s.age += dt) < s.life);
    this.shards.forEach((s, i) => {
      s.v.y -= 15 * dt;
      s.p.addScaledVector(s.v, dt);
      if (s.p.y < 0.06 && s.v.y < 0) {
        s.p.y = 0.06;
        s.v.y *= -0.38;
        s.v.x *= 0.62;
        s.v.z *= 0.62;
        s.rate *= 0.55;
      }
      if (Math.abs(s.p.x) > HALF_W) { s.p.x = clamp(s.p.x, -HALF_W, HALF_W); s.v.x *= -0.5; }
      if (Math.abs(s.p.z) > HALF_D) { s.p.z = clamp(s.p.z, -HALF_D, HALF_D); s.v.z *= -0.5; }
      s.q.premultiply(spin.setFromAxisAngle(s.axis, s.rate * dt));
      const left = 1 - s.age / s.life;
      this.shardMesh.setMatrixAt(i, mat4.compose(s.p, s.q, scl.copy(s.size).multiplyScalar(Math.min(1, left * 3.5))));
      this.shardMesh.setColorAt(i, s.color);
      this.shardHeat.setX(i, s.heat * left * left * this.light);
    });
    this.shardHeat.needsUpdate = true;
    this.commit(this.shardMesh, this.shards.length);

    this.blades = this.blades.filter((b) => (b.age += dt) < b.life);
    this.blades.forEach((b, i) => {
      const t = b.age / b.life;
      const open = Math.min(1, t * 6 + 0.25);
      const thin = b.width * (1 - t) * (1 - t);
      quat.setFromUnitVectors(X, b.dir);
      this.bladeMesh.setMatrixAt(i, mat4.compose(b.p, quat, scl.set(b.length * open, thin, thin)));
      this.bladeMesh.setColorAt(i, col.copy(b.color).multiplyScalar(4.5 * (1 - t * 0.6) * this.light));
    });
    this.commit(this.bladeMesh, this.blades.length);

    const hx = wx(heroX);
    const hz = wz(heroY);
    this.wisps = this.wisps.filter((w) => {
      w.age += dt;
      if (w.age < 0) return true;
      // They drift up first, then home in harder and harder so none is left circling
      const pull = clamp((w.age - 0.22) / 0.5, 0, 1);
      pos.set(hx, 0.9, hz).sub(w.p);
      const d = pos.length();
      if ((pull > 0 && d < 0.45) || w.age > 2) {
        this.fx.sparks.burst({ x: w.p.x, y: w.p.y, z: w.p.z, count: 3, color: w.color, speed: [0.5, 2], size: [0.05, 0.1], life: [0.15, 0.3], power: 1.6 });
        return false;
      }
      w.v.multiplyScalar(Math.exp(-3 * dt));
      w.v.addScaledVector(pos, ((pull * 75) / Math.max(0.5, d)) * dt);
      w.p.addScaledVector(w.v, dt);
      w.p.y = Math.max(0.2, w.p.y);
      w.trail += dt;
      if (w.trail > 0.028) {
        w.trail = 0;
        this.fx.sparks.burst({ x: w.p.x, y: w.p.y, z: w.p.z, count: 1, color: w.color, speed: [0, 0.15], size: [0.09, 0.14], life: [0.2, 0.36], lift: 0.1, gravity: 0, power: 1.3 });
      }
      return true;
    });
    let n = 0;
    for (const w of this.wisps) {
      if (w.age < 0) continue;
      this.wispMesh.setMatrixAt(n, mat4.compose(w.p, quat.identity(), scl.setScalar(1)));
      this.wispMesh.setColorAt(n++, col.set(w.color).multiplyScalar(3.5));
    }
    this.commit(this.wispMesh, n);

    for (const s of this.pillars) this.grow(s, dt, (t) => [s.size * (0.5 + 0.5 * t) * (1 - t * 0.35), s.tall * Math.min(1, t * 7)]);
    for (const s of this.domes) this.grow(s, dt, (t) => { const e = 1 - (1 - t) ** 3; return [s.size * e, s.tall * e]; });
  }

  private grow(s: Shape, dt: number, size: (t: number) => [number, number]): void {
    if (!s.mesh.visible) return;
    s.age += dt;
    const t = s.age / s.life;
    if (t >= 1) { s.mesh.visible = false; return; }
    const [r, h] = size(t);
    s.mesh.scale.set(Math.max(0.001, r), Math.max(0.001, h), Math.max(0.001, r));
    s.mesh.material.uniforms.uT.value = t;
  }

  private commit(m: THREE.InstancedMesh, n: number): void {
    m.count = n;
    if (!n) return;
    m.instanceMatrix.needsUpdate = true;
    m.instanceColor!.needsUpdate = true;
  }

  /** Puts one of each on stage, so no kill is the first to compile a shader. */
  warmUp(): void {
    this.burst(0, 0, 4, KILL_LOOKS.steel, 1, 0.05);
    this.blade(0, 1, 0, X, 0.2, 0.01, '#ffffff', 1);
    for (const s of [...this.pillars, ...this.domes]) {
      Object.assign(s, { size: 0.1, tall: 0.1, age: 0, life: 1 });
      s.mesh.visible = true;
      s.mesh.material.uniforms.uPow.value = 0.01;
    }
    this.wisps.push({ p: new THREE.Vector3(0, 1, 0), v: new THREE.Vector3(), color: '#ffffff', age: 0, trail: 0 });
    this.update(0.001, 480, 300);
  }

  clear(): void {
    this.shards = [];
    this.blades = [];
    this.wisps = [];
    this.cues = [];
    for (const s of [...this.pillars, ...this.domes]) s.mesh.visible = false;
    for (const m of [this.shardMesh, this.bladeMesh, this.wispMesh]) m.count = 0;
  }

  dispose(): void {
    this.clear();
    for (const m of [this.shardMesh, this.bladeMesh, this.wispMesh]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
    for (const list of [this.pillars, this.domes]) {
      list[0].mesh.geometry.dispose();
      list.forEach((s) => s.mesh.material.dispose());
    }
  }
}
