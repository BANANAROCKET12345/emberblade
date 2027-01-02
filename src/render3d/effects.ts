import * as THREE from 'three';
import { FloorDecal, HazardZone, PALETTE, Pickup, Projectile, SlashArc, Vec2 } from '../types';
import { clamp, wl, wx, wz } from './space';

const tmpColor = new THREE.Color();
const tmpMat = new THREE.Matrix4();
const tmpQuat = new THREE.Quaternion();
const tmpPos = new THREE.Vector3();
const tmpScale = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export interface BurstOptions {
  x: number;
  y: number;
  z: number;
  count: number;
  color: string;
  speed: [number, number];
  size: [number, number];
  life: [number, number];
  /** Horizontal direction and half-spread; omit for all directions. */
  angle?: number;
  spread?: number;
  lift?: number;
  gravity?: number;
  drag?: number;
  power?: number;
}

/** Instanced, velocity-stretched billboards simulated on the CPU. */
export class ParticleSystem {
  readonly mesh: THREE.Mesh;
  private readonly cap: number;
  private readonly pos: Float32Array;
  private readonly vel: Float32Array;
  private readonly col: Float32Array;
  private readonly dat: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private readonly phys: Float32Array;
  private readonly baseSize: Float32Array;
  private cursor = 0;
  private readonly geo: THREE.InstancedBufferGeometry;

  constructor(cap: number, additive: boolean) {
    this.cap = cap;
    this.pos = new Float32Array(cap * 3);
    this.vel = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 3);
    this.dat = new Float32Array(cap * 2);
    this.life = new Float32Array(cap);
    this.maxLife = new Float32Array(cap);
    this.phys = new Float32Array(cap * 2);
    this.baseSize = new Float32Array(cap);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geo = new THREE.InstancedBufferGeometry();
    this.geo.index = quad.index;
    this.geo.setAttribute('position', quad.attributes.position);
    this.geo.setAttribute('uv', quad.attributes.uv);
    quad.dispose(); // Only the wrapper: its arrays live on in this.geo
    const attr = (name: string, arr: Float32Array, n: number) => {
      const a = new THREE.InstancedBufferAttribute(arr, n);
      a.setUsage(THREE.DynamicDrawUsage);
      this.geo.setAttribute(name, a);
    };
    attr('iPos', this.pos, 3);
    attr('iVel', this.vel, 3);
    attr('iCol', this.col, 3);
    attr('iDat', this.dat, 2);
    this.geo.instanceCount = cap;
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      vertexShader: /* glsl */ `
        attribute vec3 iPos, iVel, iCol; attribute vec2 iDat; varying vec2 vUv; varying vec3 vCol; varying float vA;
        void main(){
          vUv = uv*2.0-1.0; vCol = iCol; vA = iDat.y;
          vec4 mv = viewMatrix*vec4(iPos,1.0);
          vec2 v = (viewMatrix*vec4(iVel,0.0)).xy; float sp = length(v);
          vec2 dir = sp > 0.4 ? v/sp : vec2(0.0,1.0);
          float len = iDat.x*(1.0 + min(sp*${additive ? '0.32' : '0.06'}, 7.0));
          mv.xy += dir*position.y*len + vec2(dir.y,-dir.x)*position.x*iDat.x;
          gl_Position = iDat.x <= 0.0 ? vec4(2.0,2.0,2.0,1.0) : projectionMatrix*mv;
        }`,
      fragmentShader: /* glsl */ `
        varying vec2 vUv; varying vec3 vCol; varying float vA;
        void main(){ float d = 1.0 - clamp(length(vUv),0.0,1.0);
          ${additive
            ? 'float c = d*d; gl_FragColor = vec4(vCol*(c*1.6 + pow(d,6.0)*5.0)*vA, 1.0);'
            : 'gl_FragColor = vec4(vCol, smoothstep(0.0,0.6,d)*vA);'} }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 12 : 8;
    this.mesh.layers.set(1);
  }

  burst(o: BurstOptions, amount = 1): void {
    const n = Math.max(1, Math.round(o.count * amount));
    tmpColor.set(o.color);
    const power = o.power ?? 1;
    for (let k = 0; k < n; k++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % this.cap;
      const a = (o.angle ?? 0) + (Math.random() * 2 - 1) * (o.spread ?? Math.PI);
      const sp = o.speed[0] + Math.random() * (o.speed[1] - o.speed[0]);
      this.pos.set([o.x, o.y, o.z], i * 3);
      this.vel.set([Math.cos(a) * sp, (o.lift ?? 2) * (0.3 + Math.random()), Math.sin(a) * sp], i * 3);
      this.col.set([tmpColor.r * power, tmpColor.g * power, tmpColor.b * power], i * 3);
      this.maxLife[i] = this.life[i] = o.life[0] + Math.random() * (o.life[1] - o.life[0]);
      this.baseSize[i] = o.size[0] + Math.random() * (o.size[1] - o.size[0]);
      this.phys[i * 2] = o.gravity ?? 9;
      this.phys[i * 2 + 1] = o.drag ?? 3;
    }
  }

  update(dt: number): void {
    for (let i = 0; i < this.cap; i++) {
      if (this.life[i] <= 0) {
        this.dat[i * 2] = 0;
        continue;
      }
      this.life[i] -= dt;
      const j = i * 3;
      const k = Math.exp(-this.phys[i * 2 + 1] * dt);
      this.vel[j] *= k;
      this.vel[j + 1] = this.vel[j + 1] * k - this.phys[i * 2] * dt;
      this.vel[j + 2] *= k;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.04 && this.vel[j + 1] < 0) {
        this.pos[j + 1] = 0.04;
        this.vel[j + 1] *= -0.35;
      }
      const t = clamp(this.life[i] / this.maxLife[i], 0, 1);
      this.dat[i * 2] = this.baseSize[i] * (0.35 + 0.65 * t);
      this.dat[i * 2 + 1] = Math.min(1, t * 2);
    }
    for (const name of ['iPos', 'iVel', 'iCol', 'iDat']) this.geo.attributes[name].needsUpdate = true;
  }

  clear(): void {
    this.life.fill(0);
  }

  dispose(): void {
    this.geo.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const FLAT_VERT = 'varying vec2 vP; void main(){ vP = uv*2.0-1.0; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }';

function flatQuad(): THREE.PlaneGeometry {
  const g = new THREE.PlaneGeometry(1, 1);
  g.rotateX(-Math.PI / 2);
  // uv.y must grow with +z so angles match the simulation
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  return g;
}

/** Fixed pool of quads that each own a set of uniforms. */
class QuadPool {
  readonly group = new THREE.Group();
  private used = 0;

  constructor(
    private readonly geo: THREE.BufferGeometry,
    private readonly proto: THREE.ShaderMaterial,
    private readonly order: number,
    private readonly layer: number,
  ) {}

  begin(): void {
    this.used = 0;
  }

  next(): { mesh: THREE.Mesh; u: Record<string, THREE.IUniform> } {
    let mesh = this.group.children[this.used] as THREE.Mesh | undefined;
    if (!mesh) {
      const mat = this.proto.clone();
      for (const k of Object.keys(this.proto.uniforms)) {
        if (this.proto.uniforms[k].value instanceof THREE.Texture) mat.uniforms[k].value = this.proto.uniforms[k].value;
      }
      mesh = new THREE.Mesh(this.geo, mat);
      mesh.renderOrder = this.order;
      mesh.frustumCulled = false;
      mesh.layers.set(this.layer);
      this.group.add(mesh);
    }
    this.used++;
    mesh.visible = true;
    return { mesh, u: (mesh.material as THREE.ShaderMaterial).uniforms };
  }

  end(): void {
    for (let i = this.used; i < this.group.children.length; i++) this.group.children[i].visible = false;
  }

  dispose(): void {
    this.group.children.forEach((m) => ((m as THREE.Mesh).material as THREE.Material).dispose());
    this.geo.dispose();
    this.proto.dispose();
  }
}

interface Ring {
  x: number;
  z: number;
  r: number;
  color: string;
  age: number;
  life: number;
  power: number;
}

interface Bolt {
  mesh: THREE.Mesh;
  age: number;
}

const DECAL_INDEX: Record<FloorDecal['kind'], number> = { scorch: 0, slash: 1, crater: 2, blood_mark: 3 };
const MAX_DECALS = 48;
const MAX_SHOTS = 96;
const MAX_PICKUPS = 64;

/** Falling cut, rising back-cut, then a nearly level whirl; heavier weapons swing flatter. */
export function slashRoll(s: Pick<SlashArc, 'weaponId' | 'comboStep' | 'arcSpan' | 'dashStrike'>): number {
  if (s.arcSpan > 5) return 0.1;
  const lean = s.weaponId === 'daggers' ? 0.62 : s.weaponId === 'scythe' ? 0.3 : 0.48;
  if (s.dashStrike) return -lean * 0.5;
  return s.comboStep === 0 ? lean : s.comboStep === 1 ? -lean : lean * 0.55;
}

/** All combat effects that are not characters: telegraphs, slashes, shots, bolts, decals. */
export class CombatEffects {
  readonly root = new THREE.Group();
  readonly sparks: ParticleSystem;
  readonly dust: ParticleSystem;
  highContrast = false;
  private readonly slashes: QuadPool;
  private readonly hazards: QuadPool;
  private readonly rings: QuadPool;
  private ringList: Ring[] = [];
  private readonly bolts: Bolt[] = [];
  private readonly shotCore: THREE.InstancedMesh;
  private readonly shotHalo: THREE.InstancedMesh;
  private readonly shotFloor: THREE.InstancedMesh;
  private readonly coins: THREE.InstancedMesh;
  private readonly orbs: THREE.InstancedMesh;
  private readonly blades: THREE.InstancedMesh;
  private readonly decals: THREE.InstancedMesh;
  private readonly decalData: THREE.InstancedBufferAttribute;
  private trailClock = 0;

  constructor(noise: THREE.Texture, particles: number) {
    this.sparks = new ParticleSystem(particles, true);
    this.dust = new ParticleSystem(Math.round(particles / 3), false);

    const common = { transparent: true, depthWrite: false, side: THREE.DoubleSide, vertexShader: FLAT_VERT };
    this.slashes = new QuadPool(flatQuad(), new THREE.ShaderMaterial({
      ...common,
      blending: THREE.AdditiveBlending,
      uniforms: { uA: { value: 0 }, uSpan: { value: 2 }, uT: { value: 0 }, uDir: { value: 1 }, uFull: { value: 0 }, uC: { value: new THREE.Color() }, uC2: { value: new THREE.Color() }, uNoise: { value: noise } },
      fragmentShader: /* glsl */ `
        uniform float uA,uSpan,uT,uDir,uFull; uniform vec3 uC,uC2; uniform sampler2D uNoise; varying vec2 vP;
        void main(){
          float r = length(vP); if (r > 1.0) discard;
          float a = atan(vP.y,vP.x) - uA; a = mod(a+3.14159265,6.2831853)-3.14159265;
          float s = (a*uDir)/uSpan + 0.5;                       // 0 at swing start, 1 at the tip
          if (s < 0.0 || s > 1.0) discard;
          float head = clamp(uT*2.4, 0.0, 1.0);
          float lead = smoothstep(head+0.02, head-0.03, s);
          float tail = mix(smoothstep(0.0, 0.85, s/max(head,0.01)), 1.0, uFull);
          float inner = mix(0.86, 0.42, sin(s*3.14159)) ;
          float band = smoothstep(inner, 0.97, r)*smoothstep(1.0, 0.965, r);
          float n = texture2D(uNoise, vec2(a*0.35, r*1.3 - uT*0.8)).r;
          float fade = pow(1.0-uT, 1.5);
          float edge = smoothstep(0.88,0.96,r)*smoothstep(1.0,0.975,r);
          float body = band*(0.35+n*0.9)*tail*lead*fade;
          gl_FragColor = vec4(uC*body*1.5 + uC2*edge*tail*lead*fade*2.1, 1.0);
        }`,
    }), 10, 0);

    this.hazards = new QuadPool(flatQuad(), new THREE.ShaderMaterial({
      ...common,
      uniforms: { uKind: { value: 0 }, uP: { value: 0 }, uOn: { value: 0 }, uInner: { value: 0 }, uAspect: { value: 1 }, uTime: { value: 0 }, uSeed: { value: 0 }, uHard: { value: 0 }, uC: { value: new THREE.Color() }, uNoise: { value: noise } },
      fragmentShader: /* glsl */ `
        uniform float uKind,uP,uOn,uInner,uAspect,uTime,uSeed,uHard; uniform vec3 uC; uniform sampler2D uNoise; varying vec2 vP;
        void main(){
          float r = length(vP); vec3 col = uC; float a = 0.0;
          float n = texture2D(uNoise, vP*0.35 + uSeed).r;
          if (uKind < 0.5) {                                    // circle
            if (r > 1.0) discard;
            float rim = smoothstep(0.9,0.95,r)*smoothstep(1.0,0.97,r);
            float fill = smoothstep(uP, uP-0.03, r);
            float front = smoothstep(uP-0.09,uP,r)*smoothstep(uP+0.012,uP,r);
            a = 0.13 + fill*0.2 + rim*0.95 + front*0.6;
            float ang = atan(vP.y,vP.x); a += smoothstep(0.93,1.0,cos(ang*12.0+uTime*1.5))*smoothstep(0.72,0.9,r)*0.3;
          } else if (uKind < 1.5) {                             // line
            vec2 q = abs(vP); float edge = smoothstep(0.86,0.95,q.y);
            float s = vP.x*0.5+0.5;
            float chev = smoothstep(0.35,0.5,abs(fract((s*uAspect - abs(vP.y)*0.5 - uTime*1.2))-0.5)*2.0*0.9);
            a = 0.12 + edge*0.85 + step(s,uP)*0.2 + chev*0.16;
          } else if (uKind < 2.5) {                             // ring
            if (r > 1.0 || r < uInner) discard;
            float w = (r-uInner)/(1.0-uInner);
            a = 0.16 + smoothstep(0.9,0.97,w)*0.9 + smoothstep(0.1,0.03,w)*0.9 + step(w,uP)*0.22;
          } else {                                              // burning or frozen ground
            if (r > 1.0) discard;
            float n2 = texture2D(uNoise, vP*0.5 + vec2(uSeed, uTime*0.11)).g;
            float m = smoothstep(1.0, 0.35, r + (n-0.5)*0.7);
            col = mix(uC, vec3(1.0,0.86,0.5), smoothstep(0.55,0.85,n2)*m*0.8);
            a = min(m*(0.25+n2*0.9)*uP, 0.5);   // never a solid lid over whoever stands in it
          }
          // The moment it goes off: bright rim, but the middle stays see-through so the hero is never hidden
          float flash = uOn; col = mix(col, vec3(1.0,0.95,0.85), flash*0.3);
          col *= 1.1 + flash*0.15; a = clamp(a + flash*0.06, 0.0, mix(0.8, 0.42, flash));
          if (uHard > 0.5) { col = mix(col, vec3(1.0,0.15,0.1), 0.5)*1.3; a = clamp(a*1.45,0.0,1.0); }
          gl_FragColor = vec4(col, a);
        }`,
    }), 4, 1);

    this.rings = new QuadPool(flatQuad(), new THREE.ShaderMaterial({
      ...common,
      blending: THREE.AdditiveBlending,
      uniforms: { uT: { value: 0 }, uPow: { value: 1 }, uC: { value: new THREE.Color() } },
      fragmentShader: /* glsl */ `
        uniform float uT,uPow; uniform vec3 uC; varying vec2 vP;
        void main(){ float r = length(vP); float e = 1.0-pow(1.0-uT,3.0); float w = mix(0.22,0.04,uT);
          float b = smoothstep(e-w,e,r)*smoothstep(e+0.02,e,r); float f = (1.0-uT)*(1.0-uT);
          gl_FragColor = vec4(uC*(b*1.9 + smoothstep(e,0.0,r)*0.1)*f*uPow, 1.0); }`,
    }), 5, 1);

    // Projectiles: solid core, soft halo, and a floor glow that shows the true hit position
    this.shotCore = this.instanced(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshBasicMaterial({ color: '#ffffff' }), MAX_SHOTS, 0);
    this.shotHalo = this.instanced(new THREE.PlaneGeometry(1, 1), this.haloMaterial(true), MAX_SHOTS, 0, 11);
    this.shotFloor = this.instanced(flatQuad(), this.haloMaterial(false), MAX_SHOTS, 1, 5);

    this.coins = this.instanced(new THREE.CylinderGeometry(0.13, 0.13, 0.045, 12), new THREE.MeshStandardMaterial({ color: '#ffc34a', metalness: 0.95, roughness: 0.25, emissive: '#7a4300', emissiveIntensity: 0.7 }), MAX_PICKUPS, 0);
    this.coins.castShadow = true;
    this.orbs = this.instanced(new THREE.OctahedronGeometry(0.17), new THREE.MeshBasicMaterial({ color: '#ffffff' }), MAX_PICKUPS, 0);

    // Slim ice shards that circle the hero
    this.blades = this.instanced(new THREE.OctahedronGeometry(0.2).scale(1.9, 0.28, 0.62), new THREE.MeshBasicMaterial({ color: '#ffffff' }), 6, 0);

    const decalGeo = flatQuad();
    this.decalData = new THREE.InstancedBufferAttribute(new Float32Array(MAX_DECALS * 3), 3);
    decalGeo.setAttribute('iD', this.decalData);
    this.decals = this.instanced(decalGeo, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uNoise: { value: noise } },
      vertexShader: 'attribute vec3 iD; varying vec3 vD; varying vec2 vP; void main(){ vD=iD; vP=uv*2.0-1.0; gl_Position=projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; varying vec3 vD; varying vec2 vP;
        void main(){
          float r = length(vP); float n = texture2D(uNoise, vP*0.3+vD.z).r; float n2 = texture2D(uNoise, vP*0.9+vD.z).g;
          vec3 col = vec3(0.012,0.01,0.01); float a;
          if (vD.x < 0.5) a = smoothstep(1.0,0.2,r+(n-0.5)*0.9)*0.8;
          else if (vD.x < 1.5) a = smoothstep(0.14,0.02,abs(vP.y+(n-0.5)*0.12))*smoothstep(1.0,0.4,abs(vP.x));
          else if (vD.x < 2.5) { float c = smoothstep(0.1,0.0,abs(fract(atan(vP.y,vP.x)*1.27+n*1.6)-0.5)-0.02)*smoothstep(1.0,0.3,r); a = max(smoothstep(0.55,0.1,r+(n-0.5)*0.4)*0.75, c); }
          else { col = vec3(0.11,0.004,0.008); a = smoothstep(0.62,0.4,r+(n-0.5)*1.1+(n2-0.5)*0.5); }
          gl_FragColor = vec4(col, clamp(a,0.0,1.0)*vD.y); }`,
    }), MAX_DECALS, 1, 2);

    this.root.add(this.decals, this.hazards.group, this.rings.group, this.shotFloor, this.shotCore, this.shotHalo, this.coins, this.orbs, this.blades, this.slashes.group, this.dust.mesh, this.sparks.mesh);
  }

  private haloMaterial(billboard: boolean): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      vertexShader: billboard
        ? `varying vec2 vP; varying vec3 vC; void main(){ vP = uv*2.0-1.0; vC = instanceColor;
            vec4 mv = modelViewMatrix*instanceMatrix*vec4(0.0,0.0,0.0,1.0); float s = length(instanceMatrix[0].xyz);
            mv.xy += position.xy*s; gl_Position = projectionMatrix*mv; }`
        : 'varying vec2 vP; varying vec3 vC; void main(){ vP = uv*2.0-1.0; vC = instanceColor; gl_Position = projectionMatrix*modelViewMatrix*instanceMatrix*vec4(position,1.0); }',
      fragmentShader: `varying vec2 vP; varying vec3 vC; void main(){ float r = length(vP); float d = 1.0-clamp(r,0.0,1.0); float ring = smoothstep(0.46,0.5,r)*smoothstep(0.6,0.55,r); gl_FragColor = vec4(vC*(d*d*d*1.1 + ring*${billboard ? '1.5' : '0.0'}), 1.0); }`,
    });
  }

  private instanced(geo: THREE.BufferGeometry, mat: THREE.Material, n: number, layer: number, order = 0): THREE.InstancedMesh {
    const m = new THREE.InstancedMesh(geo, mat, n);
    m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3).fill(1), 3);
    m.count = 0;
    m.frustumCulled = false;
    m.layers.set(layer);
    m.renderOrder = order;
    return m;
  }

  addRing(x: number, y: number, radius: number, color: string, life = 0.4, power = 1): void {
    if (this.ringList.length >= 24) this.ringList.shift();
    this.ringList.push({ x: wx(x), z: wz(y), r: wl(radius), color, age: 0, life, power });
  }

  addBolt(x0: number, y0: number, h0: number, x1: number, y1: number, color: string): void {
    const from = new THREE.Vector3(wx(x0), h0, wz(y0));
    const to = new THREE.Vector3(wx(x1), 0.5, wz(y1));
    const seg = 14;
    const pts: THREE.Vector3[] = [];
    const jag = Math.min(0.5, from.distanceTo(to) * 0.09);
    for (let i = 0; i <= seg; i++) {
      const p = from.clone().lerp(to, i / seg);
      if (i > 0 && i < seg) p.add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(jag * 2));
      pts.push(p);
    }
    const curve = new THREE.CurvePath<THREE.Vector3>();
    for (let i = 0; i < seg; i++) curve.add(new THREE.LineCurve3(pts[i], pts[i + 1]));
    const mesh = new THREE.Mesh(
      new THREE.TubeGeometry(curve, seg * 2, 0.035, 4),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(5), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    mesh.renderOrder = 12;
    this.root.add(mesh);
    this.bolts.push({ mesh, age: 0 });
    if (this.bolts.length > 14) this.removeBolt(0);
  }

  private removeBolt(i: number): void {
    const [b] = this.bolts.splice(i, 1);
    b.mesh.removeFromParent();
    b.mesh.geometry.dispose();
    (b.mesh.material as THREE.Material).dispose();
  }

  /** Shows one of everything so the GPU compiles each effect before combat needs it. */
  warmUp(): void {
    this.addRing(480, 300, 60, '#ffffff', 0.4, 0.01);
    this.addBolt(470, 300, 1, 490, 300, '#ffffff');
    const at = { mesh: null as THREE.Mesh | null };
    for (const pool of [this.slashes, this.hazards]) {
      pool.begin();
      at.mesh = pool.next().mesh;
      at.mesh.position.set(0, 0.1, 0);
    }
    for (const m of [this.shotCore, this.shotHalo, this.shotFloor, this.coins, this.orbs, this.blades, this.decals]) {
      m.setMatrixAt(0, tmpMat.identity());
      this.commit(m, 1);
    }
    this.sparks.burst({ x: 0, y: 1, z: 0, count: 2, color: '#ffffff', speed: [0, 1], size: [0.1, 0.1], life: [1, 1] });
    this.dust.burst({ x: 0, y: 1, z: 0, count: 2, color: '#ffffff', speed: [0, 1], size: [0.1, 0.1], life: [1, 1] });
    this.update(0.001);
  }

  updateBlades(blades: Vec2[], hero: Vec2, dt: number): void {
    blades.forEach((b, i) => {
      const a = Math.atan2(b.y - hero.y, b.x - hero.x);
      tmpPos.set(wx(b.x), 0.72, wz(b.y));
      tmpQuat.setFromAxisAngle(UP, -a - Math.PI / 2);
      this.blades.setMatrixAt(i, tmpMat.compose(tmpPos, tmpQuat, tmpScale.setScalar(1.25)));
      this.blades.setColorAt(i, tmpColor.set(PALETTE.frostBright).multiplyScalar(2.1));
      if (dt > 0 && Math.random() < dt * 26) this.sparks.burst({ x: tmpPos.x, y: 0.72, z: tmpPos.z, count: 1, color: PALETTE.frost, speed: [0, 0.3], size: [0.07, 0.13], life: [0.18, 0.34], lift: 0.1, gravity: 0, power: 0.9 });
    });
    this.commit(this.blades, blades.length);
  }

  updateSlashes(arcs: SlashArc[], shots: Projectile[], hero: Vec2): void {
    this.slashes.begin();
    // Sword waves are crescents that keep flying
    for (const p of shots) {
      if (!p.wave) continue;
      const { mesh, u } = this.slashes.next();
      const a = Math.atan2(p.vy, p.vx);
      const range = 62;
      const d = wl(range) * 2.08;
      mesh.position.set(wx(p.x - Math.cos(a) * range * 0.8), 0.6, wz(p.y - Math.sin(a) * range * 0.8));
      mesh.scale.set(d, 1, d);
      mesh.rotation.set(0, 0, 0);
      u.uA.value = a;
      u.uSpan.value = 1.7;
      u.uT.value = 0.22 + clamp(p.age / p.maxAge, 0, 1) * 0.5;
      u.uDir.value = p.id % 2 ? 1 : -1;
      u.uFull.value = 0;
      u.uC.value.set(p.color);
      u.uC2.value.set(PALETTE.ivory);
    }
    for (const s of arcs) {
      const t = clamp(s.age / s.duration, 0, 1);
      const full = s.isParryFlash || (s.isUltimate && s.arcSpan > 6);
      const at = s.fixed || s.isParryFlash ? s : hero;
      const roll = full ? 0 : slashRoll(s);
      this.ribbon(s, at, t, roll, s.comboStep === 1 ? -1 : 1);
      // The off hand follows a beat later and crosses the first cut
      if (s.weaponId === 'daggers' && !full && !s.fixed) this.ribbon(s, at, clamp(t * 1.12 - 0.12, 0, 1), -roll, s.comboStep === 1 ? 1 : -1, 0.86);
    }
    this.slashes.end();
  }

  /** One blade trail. It travels with the hero but keeps the direction and tilt the swing began with. */
  private ribbon(s: SlashArc, at: Vec2, t: number, roll: number, dir: number, size = 1): void {
    const { mesh, u } = this.slashes.next();
    const d = wl(s.range) * (2.08 + (s.tier ?? 0) * 0.13) * size;
    // The low side must stay above the floor, however long the weapon is
    const tilt = Math.sign(roll) * Math.min(Math.abs(roll), Math.asin(Math.min(1, 1.5 / d)));
    mesh.position.set(wx(at.x), s.isUltimate && !roll ? 0.5 : 0.82, wz(at.y));
    mesh.scale.set(d, 1, d);
    mesh.rotation.set(tilt, -s.angle, 0, 'YXZ');
    u.uA.value = 0;
    u.uSpan.value = Math.min(Math.PI * 2, s.arcSpan * 1.08);
    u.uT.value = t;
    u.uDir.value = dir;
    u.uFull.value = s.isParryFlash || (s.isUltimate && s.arcSpan > 6) ? 1 : 0;
    u.uC.value.set(s.color);
    u.uC2.value.set(s.accent);
    if (s.dashStrike) u.uC2.value.multiplyScalar(1.5);
  }

  updateHazards(list: HazardZone[], time: number): void {
    this.hazards.begin();
    for (const h of list) {
      const { mesh, u } = this.hazards.next();
      const burning = h.kind === 'fire_trail' || h.kind === 'lava_pool' || h.kind === 'frost_ring';
      const active = h.age >= h.telegraphDuration;
      const p = h.telegraphDuration > 0 ? clamp(h.age / h.telegraphDuration, 0, 1) : 1;
      const fade = clamp((h.telegraphDuration + h.activeDuration - h.age) / 0.35, 0, 1);
      mesh.rotation.y = 0;
      if (h.kind === 'line') {
        const w = h.width ?? h.radius * 2;
        mesh.position.set(wx(h.x + Math.cos(h.angle) * h.length * 0.5), 0.03, wz(h.y + Math.sin(h.angle) * h.length * 0.5));
        mesh.rotation.y = -h.angle;
        mesh.scale.set(wl(h.length), 1, wl(w));
        u.uKind.value = 1;
        u.uAspect.value = h.length / w;
      } else {
        const d = wl(h.radius) * 2;
        mesh.position.set(wx(h.x), burning ? 0.02 : 0.03, wz(h.y));
        mesh.scale.set(d, 1, d);
        u.uKind.value = burning ? 3 : h.kind === 'ring' ? 2 : 0;
        u.uInner.value = h.kind === 'ring' ? (h.innerRadius ?? h.radius * 0.55) / h.radius : 0;
      }
      u.uP.value = burning ? fade : p;
      u.uOn.value = active && !burning ? 1 : 0;
      u.uTime.value = time;
      u.uSeed.value = (h.id * 0.137) % 1;
      u.uHard.value = this.highContrast && h.owner === 'enemy' ? 1 : 0;
      u.uC.value.set(h.color ?? (h.kind === 'frost_ring' ? PALETTE.frost : PALETTE.ember));
    }
    this.hazards.end();
  }

  updateProjectiles(list: Projectile[], time: number, dt: number): void {
    const n = Math.min(list.length, MAX_SHOTS);
    this.trailClock += dt;
    const emit = this.trailClock > 0.03;
    if (emit) this.trailClock = 0;
    for (let i = 0; i < n; i++) {
      const p = list[i];
      const r = wl(p.radius);
      const enemy = p.owner === 'enemy';
      const pulse = 1 + Math.sin(time * 18 + p.id) * 0.08;
      const angle = Math.atan2(p.vy, p.vx);
      const y = 0.55;
      tmpQuat.setFromAxisAngle(UP, -angle);
      tmpPos.set(wx(p.x), y, wz(p.y));
      tmpScale.set(r * (enemy ? 1.05 : 2.4), r * (enemy ? 1.05 : 0.6), r * (enemy ? 1.05 : p.piercing ? 2.2 : 0.8)).multiplyScalar(p.wave ? 0.001 : pulse);
      this.shotCore.setMatrixAt(i, tmpMat.compose(tmpPos, tmpQuat, tmpScale));
      tmpColor.set(p.color);
      if (this.highContrast && enemy) tmpColor.set('#ffffff').multiplyScalar(3);
      else tmpColor.lerp(new THREE.Color('#ffffff'), 0.6).multiplyScalar(1.6);
      this.shotCore.setColorAt(i, tmpColor);
      tmpColor.set(this.highContrast && enemy ? '#ff2a1a' : p.color);
      // A sword wave is wide: its crescent carries the light, so the halo stays small
      tmpScale.setScalar(r * (p.wave ? 1.3 : enemy ? 5.2 : 6.5) * pulse);
      this.shotHalo.setMatrixAt(i, tmpMat.compose(tmpPos, tmpQuat.identity(), tmpScale));
      this.shotHalo.setColorAt(i, tmpColor.multiplyScalar(1.5));
      tmpPos.y = 0.035;
      tmpScale.set(r * (p.wave ? 2.6 : 7), 1, r * (p.wave ? 2.6 : 7));
      this.shotFloor.setMatrixAt(i, tmpMat.compose(tmpPos, tmpQuat, tmpScale));
      this.shotFloor.setColorAt(i, tmpColor.multiplyScalar(0.55));
      if (emit) this.sparks.burst({ x: wx(p.x), y, z: wz(p.y), count: p.parried ? 2 : 1, color: p.color, speed: [0.1, 0.6], size: [0.09, 0.17], life: [0.15, 0.32], lift: 0.3, gravity: 0.5, power: 0.8 });
    }
    this.commit(this.shotCore, n);
    this.commit(this.shotHalo, n);
    this.commit(this.shotFloor, n);
  }

  updatePickups(list: Pickup[], time: number): void {
    let c = 0;
    let o = 0;
    for (const p of list) {
      const y = 0.32 + Math.abs(Math.sin(time * 3 + p.id)) * 0.12;
      tmpPos.set(wx(p.x), y, wz(p.y));
      if (p.kind === 'gold') {
        if (c >= MAX_PICKUPS) continue;
        tmpQuat.setFromEuler(new THREE.Euler(Math.PI / 2, 0, time * 4 + p.id));
        this.coins.setMatrixAt(c++, tmpMat.compose(tmpPos, tmpQuat, tmpScale.setScalar(1)));
      } else {
        if (o >= MAX_PICKUPS) continue;
        tmpQuat.setFromAxisAngle(UP, time * 2 + p.id);
        this.orbs.setMatrixAt(o, tmpMat.compose(tmpPos, tmpQuat, tmpScale.set(1, 1.5, 1)));
        this.orbs.setColorAt(o++, tmpColor.set(p.kind === 'heal' ? PALETTE.emerald : PALETTE.crimson).multiplyScalar(2.4));
      }
    }
    this.commit(this.coins, c);
    this.commit(this.orbs, o);
  }

  updateDecals(list: FloorDecal[]): void {
    const n = Math.min(list.length, MAX_DECALS);
    for (let i = 0; i < n; i++) {
      const d = list[i];
      const s = wl(d.radius) * 2.4;
      tmpPos.set(wx(d.x), 0.012 + i * 0.0002, wz(d.y));
      this.decals.setMatrixAt(i, tmpMat.compose(tmpPos, tmpQuat.setFromAxisAngle(UP, -d.angle), tmpScale.set(s, 1, s)));
      this.decalData.setXYZ(i, DECAL_INDEX[d.kind], d.alpha, (d.id * 0.173) % 1);
    }
    this.decalData.needsUpdate = true;
    this.commit(this.decals, n);
  }

  private commit(m: THREE.InstancedMesh, n: number): void {
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }

  update(dt: number): void {
    this.sparks.update(dt);
    this.dust.update(dt);
    this.rings.begin();
    this.ringList = this.ringList.filter((r) => (r.age += dt) < r.life);
    for (const r of this.ringList) {
      const { mesh, u } = this.rings.next();
      mesh.position.set(r.x, 0.05, r.z);
      mesh.scale.set(r.r * 2.1, 1, r.r * 2.1);
      u.uT.value = r.age / r.life;
      u.uPow.value = r.power;
      u.uC.value.set(r.color);
    }
    this.rings.end();
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.age += dt;
      (b.mesh.material as THREE.MeshBasicMaterial).opacity = Math.max(0, 1 - b.age / 0.2) * (Math.sin(b.age * 160) > -0.4 ? 1 : 0.35);
      if (b.age > 0.2) this.removeBolt(i);
    }
  }

  clear(): void {
    this.sparks.clear();
    this.dust.clear();
    this.ringList = [];
    while (this.bolts.length) this.removeBolt(0);
  }

  dispose(): void {
    this.clear();
    this.sparks.dispose();
    this.dust.dispose();
    this.slashes.dispose();
    this.hazards.dispose();
    this.rings.dispose();
    for (const m of [this.shotCore, this.shotHalo, this.shotFloor, this.coins, this.orbs, this.blades, this.decals]) {
      m.geometry.dispose();
      (m.material as THREE.Material).dispose();
      m.dispose();
    }
  }
}
