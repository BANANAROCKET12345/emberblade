import * as THREE from 'three';
import { ArenaLayoutDef, PALETTE, PillarObstacle, PortalDoor, RenderSnapshot } from '../types';
import { ball, box, cone, createActorMaterial, cyl, gem, PartBuilder, rock, Surface, torus } from './parts';
import { clamp, damp, HALF_D, HALF_W, hashString, lerp, mulberry, wl, wx, wz } from './space';
import { bakeFloorMask, bakeNoiseTexture, bakeStoneMaps, STONE_TILE, StoneMaps } from './textures';

export const MAX_RIPPLES = 10;

export interface ActLook {
  stone: THREE.Color;
  wall: THREE.Color;
  rune: THREE.Color;
  fire: THREE.Color;
  fireHot: THREE.Color;
  moon: THREE.Color;
  sky: THREE.Color;
  ground: THREE.Color;
  haze: THREE.Color;
}

const c = (hex: string): THREE.Color => new THREE.Color(hex);

export const ACT_LOOKS: Record<1 | 2 | 3, ActLook> = {
  1: { stone: c('#6b625e'), wall: c('#5c514b'), rune: c(PALETTE.ember), fire: c('#ff8a3a'), fireHot: c('#ffd58a'), moon: c('#bcd0e6'), sky: c('#4c5d70'), ground: c('#2a1b14'), haze: c('#2b3138') },
  2: { stone: c('#54646e'), wall: c('#495862'), rune: c(PALETTE.volt), fire: c('#1f8fc4'), fireHot: c('#7fd4f2'), moon: c('#a9dcff'), sky: c('#4b6b7d'), ground: c('#101c22'), haze: c('#1f3540') },
  3: { stone: c('#66575a'), wall: c('#58474a'), rune: c(PALETTE.crimson), fire: c('#ff4a22'), fireHot: c('#ffb070'), moon: c('#ff9a8c'), sky: c('#5f5a62'), ground: c('#24100f'), haze: c('#35272a') },
};

interface Ripple {
  x: number;
  z: number;
  age: number;
  strength: number;
}

/** Everything static in a room: floor, masonry, pillars, braziers, doors and the abyss outside. */
export class Environment {
  readonly root = new THREE.Group();
  readonly floor: THREE.Mesh;
  /** Pillar boxes in world space (min xz, max xz) for the volumetric shadow test. */
  readonly pillarBoxes: THREE.Vector4[] = Array.from({ length: 6 }, () => new THREE.Vector4(99, 99, 99, 99));
  readonly noise = bakeNoiseTexture();
  look: ActLook = ACT_LOOKS[1];

  readonly floorUniforms = {
    uMask: { value: null as THREE.Texture | null },
    uNoise: { value: this.noise as THREE.Texture },
    uReflect: { value: null as THREE.Texture | null },
    uReflectMatrix: { value: new THREE.Matrix4() },
    uReflectOn: { value: 0 },
    uRune: { value: new THREE.Color() },
    uRunePulse: { value: 1 },
    uTime: { value: 0 },
    uRipples: { value: Array.from({ length: MAX_RIPPLES }, () => new THREE.Vector4(0, 0, 9, 0)) },
  };

  private readonly maps: StoneMaps;
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly propMat = createActorMaterial('#46535f', { flat: true });
  private readonly flameMat: THREE.ShaderMaterial;
  private readonly portalMats: THREE.ShaderMaterial[] = [];
  private readonly brazierLights: THREE.PointLight[];
  private lightBase: number[] = [];
  private roomGroup = new THREE.Group();
  private pillars: Array<{ mesh: THREE.Mesh; mat: THREE.MeshStandardMaterial; def: PillarObstacle; fade: number }> = [];
  private doorSlabs: THREE.Mesh[] = [];
  private doorLights: THREE.PointLight[] = [];
  private ripples: Ripple[] = Array.from({ length: MAX_RIPPLES }, () => ({ x: 0, z: 0, age: 9, strength: 0 }));
  private rippleCursor = 0;
  private key = '';

  constructor(textureSize: number, anisotropy: number, lightCount: number) {
    this.maps = bakeStoneMaps(textureSize, anisotropy);
    this.floorMat = this.createFloorMaterial();
    this.wallMat = this.createWallMaterial();

    const floorGeo = new THREE.PlaneGeometry(HALF_W * 2, HALF_D * 2);
    floorGeo.rotateX(-Math.PI / 2);
    this.floor = new THREE.Mesh(floorGeo, this.floorMat);
    this.floor.receiveShadow = true;
    this.floor.layers.set(1); // The mirror camera must not see the mirror
    this.root.add(this.floor, this.roomGroup);

    this.flameMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uTime: { value: 0 }, uNoise: { value: this.noise }, uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        attribute float aSeed; varying vec2 vUv; varying float vSeed;
        void main(){ vUv = uv; vSeed = aSeed;
          vec4 mv = modelViewMatrix * instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          vec3 up = normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);
          mv.xyz += vec3(1.0,0.0,0.0)*position.x + up*position.y;
          gl_Position = projectionMatrix*mv; }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uTime; uniform vec3 uA, uB; varying vec2 vUv; varying float vSeed;
        void main(){
          vec2 p = vUv; float t = uTime + vSeed*7.0;
          float n = texture2D(uNoise, vec2(p.x*0.35+vSeed, p.y*0.3 - t*0.55)).r;
          float n2 = texture2D(uNoise, vec2(p.x*0.8-vSeed, p.y*0.55 - t*0.95)).g;
          float x = (p.x-0.5)*2.0 + (n-0.5)*1.1*p.y;
          float w = mix(0.62, 0.06, pow(p.y, 0.8));
          float body = smoothstep(w, w*0.25, abs(x)) * smoothstep(0.0,0.1,p.y) * smoothstep(1.0,0.45,p.y+n2*0.45);
          float core = smoothstep(0.35,0.95, body*(1.15-p.y));
          gl_FragColor = vec4(mix(uA*1.3, uB*1.9, core)*body, 1.0); }`,
    });

    this.brazierLights = Array.from({ length: lightCount }, () => {
      const l = new THREE.PointLight('#ffffff', 0, 8.5, 1.7);
      this.root.add(l);
      return l;
    });
    for (let i = 0; i < 2; i++) {
      const l = new THREE.PointLight('#ffffff', 0, 7, 1.6);
      this.doorLights.push(l);
      this.root.add(l);
    }
  }

  private createFloorMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({
      map: this.maps.map,
      normalMap: this.maps.normalMap,
      roughnessMap: this.maps.ormMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      metalness: 0,
    });
    for (const t of [this.maps.map, this.maps.normalMap, this.maps.ormMap]) t.repeat.set((HALF_W * 2) / STONE_TILE, (HALF_D * 2) / STONE_TILE);
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.floorUniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec4 vRefl; uniform mat4 uReflectMatrix;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix*vec4(position,1.0)).xyz; vRefl = uReflectMatrix*vec4(vWPos,1.0);');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          `#include <common>
          varying vec3 vWPos; varying vec4 vRefl;
          uniform sampler2D uMask, uNoise, uReflect; uniform float uReflectOn, uTime, uRunePulse; uniform vec3 uRune;
          uniform vec4 uRipples[${MAX_RIPPLES}];
          float gWet; vec2 gRip; vec3 gMask;
          vec2 rippleSlope(vec2 p){
            vec2 s = (texture2D(uNoise, p*0.11 + vec2(uTime*0.012, uTime*0.009)).rg - 0.5)*0.05
                   + (texture2D(uNoise, p*0.31 - vec2(uTime*0.02, uTime*0.013)).gb - 0.5)*0.035;
            for (int i=0;i<${MAX_RIPPLES};i++){
              vec4 r = uRipples[i]; vec2 d = p - r.xy; float l = length(d) + 1e-4;
              float w = l - r.z*2.6;
              s += (d/l) * sin(w*15.0) * exp(-w*w*7.0) * r.w * exp(-r.z*2.4) * 0.34;
            }
            return s;
          }`,
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          vec2 mUv = vec2(vWPos.x/${(HALF_W * 2).toFixed(1)}+0.5, vWPos.z/${(HALF_D * 2).toFixed(1)}+0.5);
          vec2 mWarp = (texture2D(uNoise, vWPos.xz*0.16).rg-0.5)*0.03 + (texture2D(uNoise, vWPos.xz*0.6).ba-0.5)*0.008;
          gMask = texture2D(uMask, mUv + mWarp).rgb;
          float carve = texture2D(uMask, mUv).g;
          float macro = texture2D(uNoise, vWPos.xz*0.045).r;
          float hgt = texture2D(roughnessMap, vRoughnessMapUv).r;
          gWet = smoothstep(0.36, 0.62, gMask.r + (0.55-hgt)*0.22);
          float damp = smoothstep(0.08, 0.5, gMask.r);
          gRip = rippleSlope(vWPos.xz)*gWet;
          diffuseColor.rgb *= 0.55 + macro*0.8;
          diffuseColor.rgb *= 1.0 - gMask.b*0.45;
          diffuseColor.rgb *= mix(1.0, 0.45, max(damp*0.7, gWet));
          diffuseColor.rgb *= 1.0 - carve*0.7;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          `float roughnessFactor = texture2D(roughnessMap, vRoughnessMapUv).g;
          roughnessFactor = mix(roughnessFactor, 0.42, smoothstep(0.08,0.5,gMask.r)*0.7);
          roughnessFactor = mix(roughnessFactor, 0.16, gWet);`,
        )
        .replace(
          '#include <normal_fragment_maps>',
          `#include <normal_fragment_maps>
          vec3 upV = normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz);
          vec3 slopeV = (viewMatrix*vec4(-gRip.x, 0.0, -gRip.y, 0.0)).xyz;
          normal = normalize(mix(normal, upV, gWet*0.93) + slopeV*1.6);`,
        )
        .replace(
          '#include <emissivemap_fragment>',
          `float breathe = 0.55 + 0.45*texture2D(uNoise, vWPos.xz*0.12 + uTime*0.03).r;
          totalEmissiveRadiance += uRune * smoothstep(0.35,0.9,carve) * uRunePulse * breathe;`,
        )
        .replace(
          '#include <opaque_fragment>',
          `if (uReflectOn > 0.5) {
            vec2 ruv = vRefl.xy/vRefl.w + gRip*0.42 + (normal.xz - upV.xz)*0.02*(1.0-gWet);
            vec3 refl = texture2D(uReflect, clamp(ruv, 0.002, 0.998)).rgb;
            float fres = 0.12 + 0.88*pow(1.0 - clamp(dot(normalize(vViewPosition), normal),0.0,1.0), 3.0);
            float sheen = gWet + (1.0-gWet)*smoothstep(0.08,0.5,gMask.r)*0.16;
            outgoingLight = mix(outgoingLight, outgoingLight*0.35, gWet) + refl * sheen * (fres*1.6 + 0.1);
          }
          #include <opaque_fragment>`,
        );
    };
    return mat;
  }

  /** Masonry projected along the dominant world axis, so any box size keeps the stone scale. */
  private createWallMaterial(): THREE.MeshStandardMaterial {
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.85 });
    this.patchTriplanar(mat);
    return mat;
  }

  private patchTriplanar(mat: THREE.MeshStandardMaterial): { uFade: { value: number } } {
    const uFade = { value: 1 };
    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, { tMap: { value: this.maps.map }, tNor: { value: this.maps.normalMap }, tOrm: { value: this.maps.ormMap }, uFade });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;')
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          mat4 wm = modelMatrix;
          #ifdef USE_INSTANCING
            wm = modelMatrix*instanceMatrix;
          #endif
          vWP = (wm*vec4(position,1.0)).xyz; vWN = normalize(mat3(wm)*normal);`,
        );
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform sampler2D tMap, tNor, tOrm; uniform float uFade; vec2 gUv; vec3 gT; vec3 gB;')
        .replace(
          '#include <map_fragment>',
          `diffuseColor.a = uFade;
          vec3 an = abs(vWN);
          if (an.y > an.x && an.y > an.z) { gUv = vWP.xz; gT = vec3(1,0,0); gB = vec3(0,0,1); }
          else if (an.x > an.z) { gUv = vWP.zy; gT = vec3(0,0,1); gB = vec3(0,1,0); }
          else { gUv = vWP.xy; gT = vec3(1,0,0); gB = vec3(0,1,0); }
          gUv /= 4.5;
          diffuseColor.rgb *= texture2D(tMap, gUv).rgb;
          diffuseColor.rgb *= 0.5 + 0.5*smoothstep(-0.1, 1.1, vWP.y);`,
        )
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = texture2D(tOrm, gUv).g;')
        .replace(
          '#include <normal_fragment_maps>',
          `vec3 tn = texture2D(tNor, gUv).xyz*2.0-1.0;
          normal = normalize(normal + (viewMatrix*vec4(gT*tn.x + gB*tn.y, 0.0)).xyz*1.1);`,
        );
    };
    mat.customProgramCacheKey = () => 'ember-triplanar';
    return { uFade };
  }

  private portalMaterial(): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uNoise: { value: this.noise }, uColor: { value: new THREE.Color() }, uOpen: { value: 0 }, uHover: { value: 0 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: /* glsl */ `
        uniform sampler2D uNoise; uniform float uTime, uOpen, uHover; uniform vec3 uColor; varying vec2 vUv;
        void main(){
          vec2 p = (vUv-vec2(0.5,0.45))*vec2(1.0,1.15); float r = length(p); float a = atan(p.y,p.x);
          vec2 sw = vec2(a/6.2831*2.0 + r*1.4 - uTime*0.09, r*0.9 - uTime*0.2);
          float n = texture2D(uNoise, sw).r*0.6 + texture2D(uNoise, sw*2.3+0.4).g*0.4;
          float f = pow(clamp(n*1.55-0.25,0.0,1.0), 2.0);
          float core = smoothstep(0.55, 0.0, r);
          vec3 col = uColor*(0.25 + f*2.6 + core*0.9*(1.0+uHover)) + vec3(1.0)*pow(f,4.0)*1.2;
          gl_FragColor = vec4(col*(0.7+uHover*0.6), uOpen*smoothstep(0.0,0.08,1.0-vUv.y)); }`,
    });
  }

  /** Rebuilds geometry when the room or act changes. Returns true if it did. */
  setArena(arena: ArenaLayoutDef): boolean {
    const key = `${arena.id}|${arena.act}`;
    if (key === this.key) return false;
    this.key = key;
    this.look = ACT_LOOKS[arena.act];
    this.disposeRoom();
    const look = this.look;

    this.floorMat.color.copy(look.stone);
    this.wallMat.color.copy(look.wall);
    this.floorUniforms.uMask.value?.dispose();
    this.floorUniforms.uMask.value = bakeFloorMask(arena);
    this.floorUniforms.uRune.value.copy(look.rune);
    this.flameMat.uniforms.uA.value.copy(look.fire);
    this.flameMat.uniforms.uB.value.copy(look.fireHot);

    this.buildWalls(arena);
    this.buildPillars(arena);
    this.buildBraziers(arena);
    this.buildAbyss(arena);
    return true;
  }

  private addWall(x0: number, x1: number, z0: number, z1: number, h: number, base = 0): void {
    const m = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0, h, z1 - z0), this.wallMat);
    m.position.set((x0 + x1) / 2, base + h / 2, (z0 + z1) / 2);
    m.castShadow = m.receiveShadow = true;
    this.roomGroup.add(m);
  }

  private buildWalls(arena: ArenaLayoutDef): void {
    const t = wl(arena.wallThickness);
    const back = -HALF_D;
    const face = back + wl(arena.topWallThickness);
    const H = 3.1;
    const doors = [arena.doors.left, arena.doors.right].map((d) => [wx(d.x), wx(d.x + d.width)] as const);
    const doorH = 2.35;

    // Back wall with two real door openings
    let x = -HALF_W;
    for (const [a, b] of doors) {
      this.addWall(x, a, back, face - 0.1, H);
      this.addWall(a, b, back, face - 0.1, H - doorH, doorH);
      x = b;
    }
    this.addWall(x, HALF_W, back, face - 0.1, H);
    this.addWall(-HALF_W - 0.1, HALF_W + 0.1, back - 0.1, face + 0.06, 0.24, H);
    this.addWall(-HALF_W, -HALF_W + t, face, HALF_D, 1.0);
    this.addWall(HALF_W - t, HALF_W, face, HALF_D, 1.0);
    this.addWall(-HALF_W, HALF_W, HALF_D - t, HALF_D, 0.5);
    for (const s of [-1, 1]) this.addWall(s * (HALF_W - t / 2) - t / 2 - 0.07, s * (HALF_W - t / 2) + t / 2 + 0.07, face, HALF_D + 0.05, 0.14, 1.0);
    this.addWall(-HALF_W - 0.05, HALF_W + 0.05, HALF_D - t - 0.07, HALF_D + 0.1, 0.12, 0.5);

    // Trim merged into one mesh: buttresses, door frames, chains and banners
    const iron: Surface = { color: '#3b3634', metal: 0.85, rough: 0.42 };
    const bronze: Surface = { color: '#8a5a2a', metal: 0.9, rough: 0.35 };
    const stone: Surface = { color: '#4b423d', rough: 0.88 };
    const b = new PartBuilder();
    for (const bx of [-11.4, -8.1, -1.7, 1.7, 8.1, 11.4]) {
      b.add(box(0.5, H + 0.5, 0.5), stone, [bx, (H + 0.5) / 2, face]);
      b.add(box(0.66, 0.2, 0.66), stone, [bx, 0.1, face]);
      b.add(cone(0.36, 0.7, 4), stone, [bx, H + 0.85, face], [0, Math.PI / 4, 0]);
    }
    for (const [a, d] of doors) {
      const mid = (a + d) / 2;
      const half = (d - a) / 2;
      for (const s of [-1, 1]) {
        b.add(cyl(0.16, 0.2, doorH, 8), iron, [mid + s * (half + 0.08), doorH / 2, face]);
        b.add(ball(0.2), bronze, [mid + s * (half + 0.08), doorH + 0.05, face]);
      }
      b.add(torus(half + 0.06, 0.13, Math.PI, 20), iron, [mid, doorH - 0.35, face + 0.02], [0, 0, 0], [1, 0.55, 1]);
      b.add(gem(0.2), { color: look(arena), glow: 3, rough: 0.3 }, [mid, doorH + 0.5, face + 0.08]);
      b.add(box(half * 2 + 0.5, 0.08, 0.9), stone, [mid, 0.04, face + 0.2]);
    }
    const flag = arena.act === 1 ? '#6d2410' : arena.act === 2 ? '#123f52' : '#6b0d1c';
    for (const bx of [-9.8, 0, 9.8]) {
      b.add(cyl(0.04, 0.04, 1.2, 6), bronze, [bx, 2.75, face + 0.12], [0, 0, Math.PI / 2]);
      b.add(box(0.95, 1.45, 0.035), { color: flag, rough: 0.95 }, [bx, 2.0, face + 0.12]);
      for (const s of [-0.3, 0, 0.3]) b.add(cone(0.17, 0.36, 4), { color: flag, rough: 0.95 }, [bx + s, 1.14, face + 0.12], [Math.PI, 0, 0], [1, 1, 0.12]);
      b.add(torus(0.24, 0.035), bronze, [bx, 2.05, face + 0.16]);
      b.add(gem(0.13), { color: look(arena), glow: 1.6 }, [bx, 2.05, face + 0.16]);
    }
    this.addProp(b.build());

    // Portal planes and rising stone slabs
    this.portalMats.length = 0;
    this.doorSlabs = [];
    doors.forEach(([a, d], i) => {
      const mat = this.portalMaterial();
      this.portalMats.push(mat);
      const plane = new THREE.Mesh(new THREE.PlaneGeometry(d - a, doorH), mat);
      plane.position.set((a + d) / 2, doorH / 2, face - 0.45);
      const slab = new THREE.Mesh(new THREE.BoxGeometry(d - a, doorH, 0.22), this.wallMat);
      slab.position.set((a + d) / 2, doorH / 2, face - 0.25);
      slab.castShadow = true;
      this.doorSlabs.push(slab);
      this.doorLights[i].position.set((a + d) / 2, 1.2, face + 0.8);
      this.roomGroup.add(plane, slab);
    });
  }

  private addProp(geo: THREE.BufferGeometry): THREE.Mesh {
    const m = new THREE.Mesh(geo, this.propMat.material);
    m.castShadow = m.receiveShadow = true;
    this.roomGroup.add(m);
    return m;
  }

  private buildPillars(arena: ArenaLayoutDef): void {
    this.pillars = [];
    this.pillarBoxes.forEach((v) => v.set(99, 99, 99, 99));
    const rnd = mulberry(hashString(arena.id));
    arena.pillars.forEach((p, i) => {
      const w = wl(p.width);
      const d = wl(p.height);
      const x = wx(p.x + p.width / 2);
      const z = wz(p.y + p.height / 2);
      if (i < 6) this.pillarBoxes[i].set(x - w / 2, z - d / 2, x + w / 2, z + d / 2);

      const parts: THREE.BufferGeometry[] = [];
      const put = (g: THREE.BufferGeometry, y: number, ry = 0, dx = 0, dz = 0) => {
        g.rotateY(ry);
        g.translate(dx, y, dz);
        parts.push(g.index ? g.toNonIndexed() : g);
        if (g.index) g.dispose();
      };
      const wide = w / d > 1.6;
      const h = p.kind === 'brazier_pedestal' ? 0.85 : wide ? 1.15 : 1.7;
      put(new THREE.BoxGeometry(w * 1.02, 0.24, d * 1.02), 0.12);
      if (p.kind === 'brazier_pedestal' || wide) {
        put(new THREE.BoxGeometry(w * 0.9, h - 0.3, d * 0.86), 0.12 + h / 2);
        put(new THREE.BoxGeometry(w * 1.04, 0.16, d * 1.04), h);
      } else {
        put(new THREE.CylinderGeometry(w * 0.4, w * 0.45, h - 0.4, 8), 0.05 + h / 2, Math.PI / 8);
        put(new THREE.BoxGeometry(w * 0.98, 0.2, d * 0.98), h - 0.1);
        // Broken crown
        for (let k = 0; k < 4; k++) put(new THREE.DodecahedronGeometry(0.16 + rnd() * 0.13), h + 0.08 + rnd() * 0.12, rnd() * 6, (rnd() - 0.5) * w * 0.6, (rnd() - 0.5) * d * 0.6);
      }
      for (let k = 0; k < 5; k++) {
        const a = rnd() * Math.PI * 2;
        put(new THREE.DodecahedronGeometry(0.07 + rnd() * 0.1), 0.05, rnd() * 6, Math.cos(a) * w * 0.68, Math.sin(a) * d * 0.68);
      }
      // Part of the pillar itself, so the statue fades together with what carries it
      if (p.kind === 'statue') {
        put(new THREE.CylinderGeometry(0.06, 0.34, 1.0, 10), h + 0.5);
        put(new THREE.SphereGeometry(0.17, 12, 8), h + 1.08);
        for (const s of [1, -1]) put(new THREE.ConeGeometry(0.12, 0.9, 4).scale(1, 1, 0.4).rotateZ(-0.5 * s), h + 0.85, 0, 0.3 * s, -0.08);
        put(new THREE.BoxGeometry(0.05, 0.9, 0.05), h + 0.55, 0, 0, 0.3);
      }
      const geo = mergePlain(parts);
      const mat = new THREE.MeshStandardMaterial({ color: this.look.wall });
      const { uFade } = this.patchTriplanar(mat);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, 0, z);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.userData.uFade = uFade;
      this.roomGroup.add(mesh);
      this.pillars.push({ mesh, mat, def: p, fade: 1 });
    });
  }

  private buildBraziers(arena: ArenaLayoutDef): void {
    const iron: Surface = { color: '#352f2d', metal: 0.85, rough: 0.45 };
    const b = new PartBuilder();
    const flames: THREE.Vector3[] = [];
    for (const br of arena.braziers) {
      const pedestal = arena.pillars.find((p) => p.kind === 'brazier_pedestal' && br.x > p.x && br.x < p.x + p.width && br.y > p.y && br.y < p.y + p.height);
      const x = wx(br.x);
      let z = wz(br.y);
      let y = 1.05;
      if (pedestal) y = 1.05;
      else if (br.y < 80) {
        z += 0.45;
        y = 1.55;
        b.add(box(0.1, 0.1, 0.7), iron, [x, y - 0.1, z - 0.25]);
      } else if (br.y > 500) y = 0.85;
      else y = 1.35;
      b.add(cyl(0.3, 0.16, 0.24, 9, false), iron, [x, y, z]);
      b.add(torus(0.3, 0.035), iron, [x, y + 0.12, z], [Math.PI / 2, 0, 0]);
      b.add(rock(0.2), { color: look(arena), glow: 1.1 }, [x, y + 0.08, z], [0, 1, 0], [1.1, 0.5, 1.1]);
      if (!pedestal && br.y > 80) b.add(cyl(0.05, 0.09, y, 6), iron, [x, y / 2, z]);
      flames.push(new THREE.Vector3(x, y + 0.05, z));
    }
    this.addProp(b.build());

    const plane = new THREE.PlaneGeometry(0.95, 1.35);
    plane.translate(0, 0.6, 0);
    const inst = new THREE.InstancedMesh(plane, this.flameMat, flames.length);
    const seeds = new Float32Array(flames.length);
    flames.forEach((f, i) => {
      inst.setMatrixAt(i, new THREE.Matrix4().makeTranslation(f.x, f.y, f.z));
      seeds[i] = (i * 0.618) % 1;
    });
    plane.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
    inst.frustumCulled = false;
    this.roomGroup.add(inst);

    // The light budget is fixed per quality level; on low budgets keep the lights spread out
    const n = this.brazierLights.length;
    if (n < flames.length) flames.sort((a, b) => a.x - b.x);
    this.lightBase = [];
    for (let i = 0; i < n; i++) {
      const f = flames[n >= flames.length ? i : Math.floor(((i + 0.5) * flames.length) / n)];
      const l = this.brazierLights[i];
      if (!f) {
        l.intensity = 0;
        this.lightBase.push(0);
        continue;
      }
      l.position.set(f.x * 0.97, f.y + 0.75, f.z + (f.z < 0 ? 0.35 : -0.35));
      l.color.copy(this.look.fire);
      this.lightBase.push(15 * Math.sqrt(8 / Math.max(n, 4)));
    }
  }

  /** Ruined towers standing in the haze below, so the arena reads as a high platform. */
  private buildAbyss(arena: ArenaLayoutDef): void {
    const rnd = mulberry(hashString(arena.id) ^ 0x51ed);
    const count = 46;
    const inst = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), this.wallMat, count * 2 + 1);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    let n = 0;
    m.compose(new THREE.Vector3(0, -4.05, 0), q.identity(), new THREE.Vector3(HALF_W * 2 + 0.3, 8, HALF_D * 2 + 0.3));
    inst.setMatrixAt(n++, m);
    for (let i = 0; i < count; i++) {
      const side = i % 4;
      const far = 1.8 + rnd() * 13;
      const along = (rnd() - 0.5) * 2;
      const x = side === 0 ? -HALF_W - far : side === 1 ? HALF_W + far : along * (HALF_W + 9);
      const z = side === 2 ? -HALF_D - far : side === 3 ? HALF_D + 1.5 + far * 0.4 : along * (HALF_D + 5);
      const w = 0.9 + rnd() * 1.9;
      const top = side === 3 ? -3.4 - rnd() * 3 : side === 2 ? rnd() * 6 - 1 : -0.8 - rnd() * 3.6;
      q.setFromAxisAngle(up, rnd() * 0.8 - 0.4);
      m.compose(new THREE.Vector3(x, top - 8, z), q, new THREE.Vector3(w, 16, w));
      inst.setMatrixAt(n++, m);
      m.compose(new THREE.Vector3(x, top + 0.1, z), q, new THREE.Vector3(w * 1.25, 0.3, w * 1.25));
      inst.setMatrixAt(n++, m);
    }
    inst.layers.set(1); // Below the floor, so never in its reflection
    inst.frustumCulled = false;
    this.roomGroup.add(inst);
  }

  /** Both pillar variants, so fading one mid-fight does not compile a shader. */
  setPillarsTransparent(on: boolean): void {
    for (const p of this.pillars) {
      p.mat.transparent = on;
      p.mat.needsUpdate = true;
    }
  }

  addRipple(x: number, z: number, strength: number): void {
    const r = this.ripples[this.rippleCursor];
    this.rippleCursor = (this.rippleCursor + 1) % MAX_RIPPLES;
    r.x = x;
    r.z = z;
    r.age = 0;
    r.strength = strength;
  }

  update(s: RenderSnapshot, time: number, dt: number, calm: boolean): void {
    this.floorUniforms.uTime.value = time;
    this.flameMat.uniforms.uTime.value = calm ? time * 0.4 : time;
    this.floorUniforms.uRunePulse.value =
      0.7 + Math.sin(time * 1.3) * 0.18 + (s.roomCleared ? 0.9 : 0) + s.eclipseIntensity * 1.6 + (s.style.rank === 'SSS' ? 0.8 : 0);

    this.ripples.forEach((r, i) => {
      r.age = Math.min(9, r.age + dt);
      this.floorUniforms.uRipples.value[i].set(r.x, r.z, r.age, r.age > 2.2 ? 0 : r.strength);
    });

    this.brazierLights.forEach((l, i) => {
      const f = calm ? 1 : 0.88 + Math.sin(time * 9.1 + i * 4) * 0.06 + Math.sin(time * 23.7 + i * 9) * 0.05;
      l.intensity = (this.lightBase[i] ?? 0) * f;
    });

    // Doors
    for (let i = 0; i < 2; i++) {
      const door: PortalDoor | undefined = s.doors.find((d) => d.side === (i === 0 ? 'left' : 'right'));
      const open = door ? clamp(door.openProgress, 0, 1) : 0;
      const slab = this.doorSlabs[i];
      if (slab) slab.position.y = 1.175 + open * 2.3;
      const u = this.portalMats[i]?.uniforms;
      if (u) {
        u.uTime.value = time;
        u.uOpen.value = open;
        u.uHover.value = lerp(u.uHover.value, door?.hovered ? 1 : 0, damp(10, dt));
        if (door) u.uColor.value.set(door.accent);
      }
      const dl = this.doorLights[i];
      dl.intensity = open * (15 + Math.sin(time * 4 + i) * 2);
      if (door) dl.color.set(door.accent);
    }

    // Pillars dissolve when they would hide the hero or an enemy
    const actors = [s.player, ...s.enemies];
    for (const p of this.pillars) {
      const d = p.def;
      // A statue on top hides more of the floor behind it
      const reach = d.kind === 'statue' ? 92 : 50;
      const hides = actors.some((a) => a.x > d.x - 12 && a.x < d.x + d.width + 12 && a.y < d.y + 4 && a.y > d.y - reach);
      p.fade = lerp(p.fade, hides ? 0.34 : 1, damp(12, dt));
      const solid = p.fade > 0.98;
      if (p.mat.transparent === solid) {
        p.mat.transparent = !solid;
        // A faded pillar must not punch holes into the glow behind it
        p.mat.depthWrite = solid;
        p.mat.needsUpdate = true;
      }
      p.mesh.userData.uFade.value = solid ? 1 : p.fade;
    }
  }

  private disposeRoom(): void {
    this.roomGroup.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        if (o instanceof THREE.InstancedMesh) o.dispose();
      }
    });
    this.pillars.forEach((p) => p.mat.dispose());
    this.portalMats.forEach((m) => m.dispose());
    this.roomGroup.clear();
  }

  dispose(): void {
    this.disposeRoom();
    this.floor.geometry.dispose();
    for (const t of [this.maps.map, this.maps.normalMap, this.maps.ormMap, this.noise]) t.dispose();
    this.floorUniforms.uMask.value?.dispose();
    this.floorMat.dispose();
    this.wallMat.dispose();
    this.flameMat.dispose();
    this.propMat.material.dispose();
  }
}

function look(arena: ArenaLayoutDef): string {
  return `#${ACT_LOOKS[arena.act].rune.getHexString()}`;
}

function mergePlain(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const total = parts.reduce((n, g) => n + g.attributes.position.count, 0);
  const pos = new Float32Array(total * 3);
  const nor = new Float32Array(total * 3);
  let o = 0;
  for (const g of parts) {
    pos.set(g.attributes.position.array as Float32Array, o);
    nor.set(g.attributes.normal.array as Float32Array, o);
    o += g.attributes.position.count * 3;
    g.dispose();
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  return out;
}
