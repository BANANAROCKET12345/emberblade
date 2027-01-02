import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry } from './space';

/** PBR parameters for one primitive inside a merged part. */
export interface Surface {
  color: string | number;
  metal?: number;
  rough?: number;
  /** Emission strength; the surface glows in its own colour. */
  glow?: number;
  /** Selects a dedicated shading style. */
  kind?: 'hair' | 'cloth' | 'skin';
}

const KIND = { none: 0, hair: 1, cloth: 2, skin: 3 } as const;

/** Clock shared by every actor; drives the energy that runs along glowing edges. */
export const actorClock = { value: 0 };

type V3 = [number, number, number];

/** Collects primitives and merges them into one draw call per animated part. */
export class PartBuilder {
  private geos: THREE.BufferGeometry[] = [];

  add(geo: THREE.BufferGeometry, s: Surface, pos: V3 = [0, 0, 0], rot: V3 = [0, 0, 0], scale: V3 | number = 1, trim?: Surface): this {
    const g = geo.clone();
    g.deleteAttribute('uv');
    if (!g.index) g.setIndex(Array.from({ length: g.attributes.position.count }, (_, i) => i));
    const ao = g.attributes.aAo;
    g.deleteAttribute('aAo');
    // `aTrim` marks vertices that take the second surface, for example a gold hem
    const mark = g.attributes.aTrim;
    g.deleteAttribute('aTrim');
    // `aTint` fades smoothly into the second surface's colour, for example along hair
    const tint = g.attributes.aTint;
    g.deleteAttribute('aTint');
    const mixed = new THREE.Color();
    const c2 = trim && new THREE.Color(trim.color);
    const sc: V3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    g.applyMatrix4(
      new THREE.Matrix4().compose(
        new THREE.Vector3(...pos),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
        new THREE.Vector3(...sc),
      ),
    );
    const n = g.attributes.position.count;
    const c = new THREE.Color(s.color);
    const col = new Float32Array(n * 3);
    const mre = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      const shade = ao ? ao.getX(i) : 1;
      const on = c2 && mark && mark.getX(i) > 0.5;
      const q = on ? c2 : c2 && tint ? mixed.copy(c).lerp(c2, tint.getX(i)) : c;
      const m = on ? trim! : s;
      const glow = tint && trim ? (s.glow ?? 0) + ((trim.glow ?? 0) - (s.glow ?? 0)) * tint.getX(i) : (m.glow ?? 0);
      col.set([q.r * shade, q.g * shade, q.b * shade], i * 3);
      mre.set([m.metal ?? 0, m.rough ?? 0.8, glow, KIND[m.kind ?? 'none']], i * 4);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aMre', new THREE.BufferAttribute(mre, 4));
    this.geos.push(g);
    geo.dispose();
    return this;
  }

  build(): THREE.BufferGeometry {
    const out = mergeGeometries(this.geos, false);
    this.geos.forEach((g) => g.dispose());
    if (!out) throw new Error('PartBuilder: could not merge geometry');
    return out;
  }
}

export interface ActorUniforms {
  uFlash: { value: number };
  uFlashColor: { value: THREE.Color };
  uFrost: { value: number };
  uGlow: { value: number };
  uDissolve: { value: number };
  /** Colour of the burning edge while dissolving. */
  uEdge: { value: THREE.Color };
  uRim: { value: THREE.Color };
  /** Flat fill light that keeps dark costumes readable in the darker acts. */
  uFill: { value: number };
  /** Colour that takes over the glowing parts, with its strength in w. */
  uInfuse: { value: THREE.Vector4 };
}

/**
 * One slice of random values per integer height: green holds the red channel shifted by
 * (37, 17), so a single filtered read returns a cell on two neighbouring slices at once.
 */
function bakeActorNoise(): THREE.DataTexture {
  const size = 256;
  const rnd = mulberry(4177);
  const red = new Uint8Array(size * size);
  for (let i = 0; i < red.length; i++) red[i] = rnd() * 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      data[o] = red[y * size + x];
      data[o + 1] = red[((y + 17) & 255) * size + ((x + 37) & 255)];
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

/** Shared by every material that includes NOISE_GLSL, as `uNoise3`. */
export const actorNoise = { value: bakeActorNoise() };

/**
 * Smooth 3D noise from one texture read. Computing it from hashes cost eight of them per call and
 * made these shaders about twice as slow to compile, which the first load had to wait for.
 */
export const NOISE_GLSL = /* glsl */ `
uniform sampler2D uNoise3;
float en(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  vec2 rg = textureLod(uNoise3, (i.xy + vec2(37.0,17.0)*i.z + f.xy + 0.5)/256.0, 0.0).rg;
  return mix(rg.r, rg.g, f.z); }
`;

/** Gold blood-moon crest, border lines and rays woven into the cape. */
const EMBLEM_GLSL = /* glsl */ `
float line(float d, float w){ float a = fwidth(d) + 1e-4; return 1.0 - smoothstep(w - a, w + a, abs(d)); }
float fillIn(float d){ float a = fwidth(d) + 1e-4; return 1.0 - smoothstep(-a, a, d); }
float emblem(vec2 c){
  if (abs(c.x) > 1.5) return 0.0;
  vec2 p = vec2(c.x*0.29, (c.y - 0.47)*0.98);
  float len = length(p), a = atan(p.y, p.x);
  float moon = fillIn(max(len - 0.118, -(length(p - vec2(0.038,-0.03)) - 0.1)));
  float ring = max(line(len - 0.148, 0.0035), line(len - 0.162, 0.0016));
  float ray = fillIn(abs(fract(a/6.28318*16.0) - 0.5)*len*0.39 - 0.0075*(1.0 - smoothstep(0.17, 0.225, len)))*step(0.17, len)*step(len, 0.225);
  float blade = fillIn(max(abs(p.x + p.y*0.0) - 0.0075*smoothstep(0.215, 0.12, p.y), abs(p.y - 0.02) - 0.19));
  float guard = fillIn(max(abs(p.y + 0.09) - 0.006, abs(p.x) - 0.042));
  float edge = line(abs(c.x) - 0.83, 0.012)*step(0.06, c.y) + line(c.y - 0.885, 0.006)*step(abs(c.x), 0.83);
  float swirl = line(sin(c.y*42.0)*0.035 + abs(c.x) - 0.76, 0.012)*step(0.1, c.y)*step(c.y, 0.87);
  return clamp(max(max(max(moon, ring), max(ray, max(blade, guard))), max(edge, swirl*0.7)), 0.0, 1.0);
}
`;

/**
 * Shared PBR actor material. Metalness, roughness and glow come from vertex attributes, and
 * object-space noise adds scratches and wear so flat primitives do not look like plastic.
 */
export function actorUniforms(rim: THREE.ColorRepresentation = '#5a6f86'): ActorUniforms {
  return {
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color('#ffffff') },
    uFrost: { value: 0 },
    uGlow: { value: 1 },
    uDissolve: { value: 0 },
    uEdge: { value: new THREE.Color(4, 1.1, 0.25) },
    uRim: { value: new THREE.Color(rim) },
    uFill: { value: 0.04 },
    uInfuse: { value: new THREE.Vector4(1, 1, 1, 0) },
  };
}

export function createActorMaterial(rim: THREE.ColorRepresentation = '#5a6f86', opt: { flat?: boolean; cloth?: boolean; uniforms?: ActorUniforms } = {}): {
  material: THREE.MeshStandardMaterial;
  uniforms: ActorUniforms;
} {
  const uniforms: ActorUniforms = opt.uniforms ?? actorUniforms(rim);
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: opt.flat ?? false,
    side: opt.cloth ? THREE.DoubleSide : THREE.FrontSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uTime: actorClock, uNoise3: actorNoise });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 aMre; varying vec4 vMre; varying vec3 vObj;${opt.cloth ? ' attribute vec2 aCloth; varying vec2 vCloth;' : ''}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvMre = aMre; vObj = position;${opt.cloth ? ' vCloth = aCloth;' : ''}`);
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec4 vMre; varying vec3 vObj; uniform float uTime;
        ${opt.cloth ? `varying vec2 vCloth; ${EMBLEM_GLSL}` : ''}
        uniform float uFlash, uFrost, uGlow, uDissolve, uFill; uniform vec3 uFlashColor, uRim, uEdge; uniform vec4 uInfuse;
        ${NOISE_GLSL}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float wear = en(vObj*9.0);
        const float flatWear = ${opt.flat ? '0.28' : '0.05'};
        float scratch = smoothstep(0.72, 0.9, en(vec3(vObj.x*6.0, vObj.y*46.0, vObj.z*6.0)));
        if (uDissolve > 0.0) { if (en(vObj*7.0) < uDissolve) discard; }
        diffuseColor.rgb *= ${opt.flat ? '0.78 + wear*0.4' : '0.9 + wear*0.18'};
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb*1.8 + 0.04, scratch*vMre.x*0.6);
        float metalMask = smoothstep(0.6, 0.8, vMre.x);
        // Folded-steel grain on metal, a fine weave on cloth
        float steel = en(vObj*vec3(9.0,13.0,9.0))*6.0;
        float grain = abs(fract(steel) - 0.5);
        // Fades out once the pattern gets smaller than a few pixels, so distant armour does not shimmer
        float damask = (1.0 - smoothstep(0.05, 0.16, grain))*metalMask*(1.0 - smoothstep(0.08, 0.3, fwidth(steel)));
        diffuseColor.rgb *= 1.0 + damask*0.55;
        bool isHair = abs(vMre.w-1.0) < 0.5, isCloth = abs(vMre.w-2.0) < 0.5, isSkin = vMre.w > 2.5;
        float gilt = 0.0;
        ${opt.cloth ? `gilt = emblem(vCloth); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.72,0.36,0.09), gilt);` : ''}
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45,0.8,0.95), uFrost*(0.45+0.4*wear));`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = clamp(vMre.y + (wear-0.5)*0.3 + damask*0.16 - gilt*0.4 - scratch*0.2*vMre.x - uFrost*0.4, 0.08, 1.0);',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = max(vMre.x, gilt*0.9)*(1.0-uFrost*0.8);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(normal + (vec3(en(vObj*22.0), en(vObj*22.0+7.0), en(vObj*22.0+13.0)) - 0.5)*(flatWear + vMre.x*0.1));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `float flow = en(vObj*vec3(5.0,8.0,6.0) - vec3(uTime*2.2, uTime*0.7, uTime*0.4));
        flow = vMre.z > 1.0 ? 0.5 + flow*flow*2.0 : 1.0;
        // The build's main element takes over whatever glows
        vec3 hot = mix(vColor.rgb, uInfuse.rgb, uInfuse.a);
        totalEmissiveRadiance += hot*vMre.z*uGlow*0.55*flow + vec3(1.0,0.28,0.08)*gilt*0.14*uGlow;
        if (uDissolve > 0.0) totalEmissiveRadiance += uEdge*(1.0-smoothstep(uDissolve, uDissolve+0.09, en(vObj*7.0)));`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        float rimF = pow(1.0 - facing, 3.0);
        float lit = dot(outgoingLight, vec3(0.3,0.5,0.2));
        if (isHair) {
          // Soft halo band across the strands
          float up = dot(normal, normalize((viewMatrix*vec4(0.0,1.0,0.0,0.0)).xyz));
          float band = exp(-pow((up - 0.38 + (wear-0.5)*0.22)*6.5, 2.0));
          outgoingLight += (diffuseColor.rgb + 0.12)*band*(0.1 + lit*1.6);
        } else if (isCloth) {
          outgoingLight += diffuseColor.rgb*pow(1.0 - facing, 2.2)*(0.3 + lit*4.0);
        } else if (isSkin) {
          outgoingLight += diffuseColor.rgb*vec3(0.55,0.16,0.09)*(1.0 - facing)*(0.25 + lit*1.5);
        }
        outgoingLight = outgoingLight*1.45 + diffuseColor.rgb*uFill + uRim*rimF*(0.8 + vMre.x*0.7);
        outgoingLight = mix(outgoingLight, uFlashColor*0.95, uFlash);
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => (opt.flat ? 'ember-actor-flat' : opt.cloth ? 'ember-actor-cloth' : 'ember-actor');
  return { material, uniforms };
}

// Short geometry helpers keep the model definitions readable
export const box = (x: number, y: number, z: number) => new THREE.BoxGeometry(x, y, z);
export const cyl = (rt: number, rb: number, h: number, seg = 8, open = false) =>
  new THREE.CylinderGeometry(rt, rb, h, seg, 1, open);
export const cone = (r: number, h: number, seg = 8) => new THREE.ConeGeometry(r, h, seg);
export const ball = (r: number, w = 10, h = 8) => new THREE.SphereGeometry(r, w, h);
export const gem = (r: number, detail = 0) => new THREE.OctahedronGeometry(r, detail);
export const rock = (r: number, detail = 0) => new THREE.DodecahedronGeometry(r, detail);
export const torus = (r: number, t: number, arc = Math.PI * 2, seg = 24) =>
  new THREE.TorusGeometry(r, t, 6, seg, arc);

/** Turned shape from [radius, height] pairs. */
export const lathe = (pts: Array<[number, number]>, seg = 28) =>
  new THREE.LatheGeometry(pts.map(([x, y]) => new THREE.Vector2(x, y)), seg);

/** Gives every face its own normal, for shapes that should look cut like a gem. */
export function facet(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = geo.toNonIndexed();
  g.computeVertexNormals();
  geo.dispose();
  return g;
}

/** Flat blade cut from a 2D outline (x = length, y = width), bevelled so edges catch light. */
export function blade(points: Array<[number, number]>, thickness = 0.04, bevel = thickness * 0.6): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([x, y]) => new THREE.Vector2(x, y)));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelSize: bevel,
    bevelThickness: thickness * 0.5,
    bevelSegments: 1,
    curveSegments: 6,
  });
  g.translate(0, 0, -thickness / 2);
  return g;
}
