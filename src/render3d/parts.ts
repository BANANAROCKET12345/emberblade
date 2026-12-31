import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** PBR parameters for one primitive inside a merged part. */
export interface Surface {
  color: string | number;
  metal?: number;
  rough?: number;
  /** Emission strength; the surface glows in its own colour. */
  glow?: number;
}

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
    const mre = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const shade = ao ? ao.getX(i) : 1;
      const on = c2 && mark && mark.getX(i) > 0.5;
      const q = on ? c2 : c;
      const m = on ? trim! : s;
      col.set([q.r * shade, q.g * shade, q.b * shade], i * 3);
      mre.set([m.metal ?? 0, m.rough ?? 0.8, m.glow ?? 0], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('aMre', new THREE.BufferAttribute(mre, 3));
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
  uRim: { value: THREE.Color };
  /** Flat fill light that keeps dark costumes readable in the darker acts. */
  uFill: { value: number };
}

const NOISE_GLSL = /* glsl */ `
float eh(vec3 p){ p = fract(p*0.3183099+.1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
float en(vec3 x){ vec3 i=floor(x), f=fract(x); f=f*f*(3.0-2.0*f);
  return mix(mix(mix(eh(i),eh(i+vec3(1,0,0)),f.x),mix(eh(i+vec3(0,1,0)),eh(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(eh(i+vec3(0,0,1)),eh(i+vec3(1,0,1)),f.x),mix(eh(i+vec3(0,1,1)),eh(i+vec3(1,1,1)),f.x),f.y),f.z); }
`;

/**
 * Shared PBR actor material. Metalness, roughness and glow come from vertex attributes, and
 * object-space noise adds scratches and wear so flat primitives do not look like plastic.
 */
export function createActorMaterial(rim: THREE.ColorRepresentation = '#5a6f86', opt: { flat?: boolean; cloth?: boolean; uniforms?: ActorUniforms } = {}): {
  material: THREE.MeshStandardMaterial;
  uniforms: ActorUniforms;
} {
  const uniforms: ActorUniforms = opt.uniforms ?? {
    uFlash: { value: 0 },
    uFlashColor: { value: new THREE.Color('#ffffff') },
    uFrost: { value: 0 },
    uGlow: { value: 1 },
    uDissolve: { value: 0 },
    uRim: { value: new THREE.Color(rim) },
    uFill: { value: 0.04 },
  };
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    flatShading: opt.flat ?? false,
    side: opt.cloth ? THREE.DoubleSide : THREE.FrontSide,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aMre; varying vec3 vMre; varying vec3 vObj;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvMre = aMre; vObj = position;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vMre; varying vec3 vObj;
        uniform float uFlash, uFrost, uGlow, uDissolve, uFill; uniform vec3 uFlashColor, uRim;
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
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45,0.8,0.95), uFrost*(0.45+0.4*wear));`,
      )
      .replace(
        '#include <roughnessmap_fragment>',
        'float roughnessFactor = clamp(vMre.y + (wear-0.5)*0.3 - scratch*0.2*vMre.x - uFrost*0.4, 0.08, 1.0);',
      )
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vMre.x*(1.0-uFrost*0.8);')
      .replace(
        '#include <normal_fragment_maps>',
        `#include <normal_fragment_maps>
        normal = normalize(normal + (vec3(en(vObj*22.0), en(vObj*22.0+7.0), en(vObj*22.0+13.0)) - 0.5)*(flatWear + vMre.x*0.1));`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `totalEmissiveRadiance += vColor.rgb*vMre.z*uGlow*0.55;
        if (uDissolve > 0.0) totalEmissiveRadiance += vec3(4.0,1.1,0.25)*(1.0-smoothstep(uDissolve, uDissolve+0.09, en(vObj*7.0)));`,
      )
      .replace(
        '#include <opaque_fragment>',
        `float rimF = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.0);
        outgoingLight = outgoingLight*1.45 + diffuseColor.rgb*uFill + uRim*rimF*(0.55 + vMre.x*0.7);
        outgoingLight = mix(outgoingLight, uFlashColor*0.95, uFlash);
        #include <opaque_fragment>`,
      );
  };
  material.customProgramCacheKey = () => (opt.flat ? 'ember-actor-flat' : 'ember-actor');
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
