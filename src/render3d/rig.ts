import * as THREE from 'three';
import { PartBuilder, Surface } from './parts';

export const IRON: Surface = { color: '#4a4643', metal: 0.85, rough: 0.42 };
export const DARK_IRON: Surface = { color: '#2a2726', metal: 0.8, rough: 0.5 };
export const STEEL: Surface = { color: '#b9c0c6', metal: 0.95, rough: 0.22 };
export const BRONZE: Surface = { color: '#a8682c', metal: 0.9, rough: 0.35 };
export const LEATHER: Surface = { color: '#3a2720', rough: 0.72 };
export const BONE: Surface = { color: '#c9bda6', rough: 0.62 };
export const glow = (color: string, power = 3): Surface => ({ color, glow: power, rough: 0.4 });

export interface Rig {
  body: THREE.Group;
  head?: THREE.Group;
  armR?: THREE.Group;
  armL?: THREE.Group;
  legR?: THREE.Group;
  legL?: THREE.Group;
  cape?: THREE.Group;
  orbit?: THREE.Group;
  propR?: THREE.Group;
  propL?: THREE.Group;
}

type RigPart = keyof Rig;
type PartDef = { at: [number, number, number]; parent?: RigPart; share?: string; make: (b: PartBuilder) => void };
export type RigDef = Partial<Record<RigPart, PartDef>> & { body: PartDef };

const geometryCache = new Map<string, THREE.BufferGeometry>();

/** One job per part, so the sculpting can be spread over several frames. */
export type SculptJob = () => THREE.BufferGeometry;

export function rigJobs(key: string, def: RigDef): SculptJob[] {
  return (Object.keys(def) as RigPart[]).map((name) => () => partGeometry(key, name, def[name]!));
}

function partGeometry(key: string, name: RigPart, part: PartDef): THREE.BufferGeometry {
  const cacheKey = part.share ?? `${key}/${name}`;
  let geo = geometryCache.get(cacheKey);
  if (!geo) {
    const b = new PartBuilder();
    part.make(b);
    geo = b.build();
    geometryCache.set(cacheKey, geo);
  }
  return geo;
}

export function buildRig(key: string, def: RigDef, material: THREE.Material, root: THREE.Group): Rig {
  const rig: Partial<Rig> = {};
  for (const name of Object.keys(def) as RigPart[]) {
    const part = def[name]!;
    const geo = partGeometry(key, name, part);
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
