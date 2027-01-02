import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { fetchModelFile, modelsReachable, releaseModelFile } from './modelFiles';
import { ActorUniforms, actorClock, actorNoise, NOISE_GLSL } from './parts';
import { smooth } from './motion';
import { clamp, damp } from './space';

// ---------------------------------------------------------------- Manifest

export type ClipRole = 'idle' | 'run' | 'attack' | 'dash' | 'hit' | 'death';
const ROLES: ClipRole[] = ['idle', 'run', 'attack', 'dash', 'hit', 'death'];

export interface ModelEntry {
  file: string;
  /** Standing height in world units, crown of the head; horns and halos do not count. */
  height: number;
  /** Extra size on top of the height fit. */
  scale: number;
  /** Degrees around Y that turn the model to glTF's usual +Z front. Worked out from the skeleton when left out. */
  facing?: number;
  /** Multiplied into the base colour and the emissive colour. */
  tint?: string;
  glow?: string;
  /** Clip names that win over the automatic match. */
  clips: Partial<Record<ClipRole, string[]>>;
  /** Fine adjustment of the weapon in the hand: metres, degrees and size. */
  grip: { position: [number, number, number]; rotation: [number, number, number]; scale: number };
  /** Draw the game's own cape. Detected from the model when left out. */
  cape?: boolean;
  /** Cel shading: flat colour with one band of shade, as drawn animation has. */
  toon: boolean;
  /** Width of the ink line around the figure in metres; 0 draws none. */
  outline: number;
}

export interface ModelManifest {
  animations: string | null;
  characters: Record<string, ModelEntry>;
}

const num = (v: unknown, fallback: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : fallback);
const triple = (v: unknown): [number, number, number] => (Array.isArray(v) && v.length === 3 && v.every((n) => Number.isFinite(n)) ? [v[0], v[1], v[2]] : [0, 0, 0]);
/** Plain file names only: a manifest cannot point outside its own folder. */
const fileName = (v: unknown): string | null => (typeof v === 'string' && /^[\w-][\w.-]*\.(glb|gltf)$/i.test(v) ? v : null);
const colour = (v: unknown): string | undefined => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : undefined);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** Reads a manifest, dropping whatever is malformed so one typo cannot take the rest down. */
export function parseManifest(raw: unknown): ModelManifest {
  const top = record(raw);
  const characters: Record<string, ModelEntry> = {};
  for (const [id, value] of Object.entries(record(top.characters))) {
    const e = record(value);
    const file = fileName(e.file);
    if (!file) continue;
    const grip = record(e.grip);
    const clips: ModelEntry['clips'] = {};
    for (const role of ROLES) {
      const names = [record(e.clips)[role]].flat().filter((n): n is string => typeof n === 'string' && n.length > 0);
      if (names.length) clips[role] = names;
    }
    characters[id] = {
      file,
      height: num(e.height, 1.72, 0.2, 12),
      scale: num(e.scale, 1, 0.05, 20),
      facing: typeof e.facing === 'number' ? num(e.facing, 0, -360, 360) : undefined,
      tint: colour(e.tint),
      glow: colour(e.glow),
      clips,
      grip: { position: triple(grip.position), rotation: triple(grip.rotation), scale: num(grip.scale, 1, 0.1, 10) },
      cape: typeof e.cape === 'boolean' ? e.cape : undefined,
      toon: e.toon === true,
      outline: num(e.outline, e.toon === true ? 0.011 : 0, 0, 0.08),
    };
  }
  return { animations: fileName(top.animations), characters };
}

// ---------------------------------------------------------------- Bones

export type BoneRole =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head'
  | 'clavicleL' | 'upperArmL' | 'lowerArmL' | 'handL' | 'clavicleR' | 'upperArmR' | 'lowerArmR' | 'handR'
  | 'thighL' | 'calfL' | 'footL' | 'toeL' | 'thighR' | 'calfR' | 'footR' | 'toeR';

const SIDED: Array<[string, RegExp]> = [
  ['clavicle', /^(clavicle|shoulder|collar(bone)?)$/],
  ['upperArm', /^(upperarm|uparm|arm)$/],
  ['lowerArm', /^(lowerarm|forearm|lowarm)$/],
  ['hand', /^(hand|wrist|weapon|handslot|palm)$/],
  ['thigh', /^(thigh|upleg|upperleg)$/],
  ['calf', /^(calf|shin|leg|lowerleg|lowleg)$/],
  ['foot', /^(foot|ankle)$/],
  ['toe', /^(toe|toebase|ball|toes)$/],
];

/** Understands Mixamo, Unreal, Blender/Rigify, VRoid and most generator naming styles. */
export function boneRole(name: string): BoneRole | 'spineN' | null {
  let n = name.replace(/^.*[:|]/, '').replace(/^mixamorig\d*_?/i, '').replace(/^(bip\d*|def|org|j|b|cc_base)[_\s.-]+/i, '').replace(/^bip_/i, '');
  let side = '';
  const ends = /^(.*?)[\s_.-]+(l|r|left|right)(?:[\s_.-]?0*1?)?$/i.exec(n);
  const starts = /^(left|right|l|r)[\s_.-]+(.*)$/i.exec(n) ?? /^(left|right|Left|Right)([A-Za-z].*)$/.exec(n) ?? /^(L|R)([A-Z].*)$/.exec(n);
  const tail = /^(.*[a-z])(Left|Right|L|R)$/.exec(n);
  if (ends) [n, side] = [ends[1], ends[2]];
  else if (starts) [side, n] = [starts[1], starts[2]];
  else if (tail) [n, side] = [tail[1], tail[2]];
  const key = n.toLowerCase().replace(/[\s_.-]|0+1$/g, '');
  if (side) {
    const s = /^l/i.test(side) ? 'L' : 'R';
    const hit = SIDED.find(([, re]) => re.test(key));
    return hit ? ((hit[0] + s) as BoneRole) : null;
  }
  if (/^(hips?|pelvis|cog)$/.test(key)) return 'hips';
  if (/^(spine|chest|upperchest|torso)\d*$/.test(key)) return 'spineN';
  if (/^neck\d*$/.test(key)) return 'neck';
  if (key === 'head') return 'head';
  return null;
}

export type BoneMap = Partial<Record<BoneRole, THREE.Object3D>>;

export function findBones(root: THREE.Object3D): BoneMap {
  const map: BoneMap = {};
  const spines: THREE.Object3D[] = [];
  const weapons: Array<[BoneRole, THREE.Object3D]> = [];
  root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) return;
    const role = boneRole(o.name);
    if (role === 'spineN') spines.push(o);
    else if (role && /weapon|slot/i.test(o.name)) weapons.push([role, o]);
    else if (role && !map[role]) map[role] = o;
  });
  // A dedicated weapon bone only stands in when the hand itself was not found
  for (const [role, o] of weapons) map[role] ??= o;
  if (spines.length) {
    map.spine = spines[0];
    map.chest = spines[spines.length - 1];
  }
  return map;
}

/** Bones that belong to the legs; everything else follows the upper-body layer. */
function isLowerBody(name: string): boolean {
  const role = boneRole(name);
  return role === 'hips' || (!!role && /^(thigh|calf|foot|toe)/.test(role)) || /^root$/i.test(name);
}

// ---------------------------------------------------------------- Clips

const CLIP_PATTERNS: Record<ClipRole, RegExp[]> = {
  idle: [/idle/i, /stand|breath/i],
  run: [/(^|[^a-z])(run|jog)|running/i, /walk/i, /sprint|locomotion|move/i],
  attack: [/attack|slash|swing/i, /sword|strike|punch|hit_?combo|melee/i],
  dash: [/dash|dodge/i, /roll|evade/i],
  hit: [/hit|hurt|damage|impact|flinch/i],
  death: [/death|die|dying|dead|defeat/i],
};
/** Words that disqualify a clip although its pattern matches, such as "Sword_Idle" for attacks. */
const CLIP_NOT: Partial<Record<ClipRole, RegExp>> = {
  idle: /attack|crouch|sit|swim/i,
  run: /attack|back|left|right|crouch|swim/i,
  attack: /idle|walk|run|block|dash|hit_?react|hurt|death/i,
  dash: /attack/i,
  hit: /attack|combo|death/i,
};

/** Clips that suit a role, best first. Names listed in the manifest win. */
export function matchClips(names: readonly string[], role: ClipRole, wanted: readonly string[] = []): string[] {
  const exact = wanted.flatMap((w) => names.filter((n) => n.toLowerCase() === w.toLowerCase()).slice(0, 1));
  if (exact.length) return exact;
  for (const re of CLIP_PATTERNS[role]) {
    const hits = names.filter((n) => re.test(n) && !CLIP_NOT[role]?.test(n));
    if (hits.length) return role === 'attack' ? hits.sort().slice(0, 3) : hits.sort((a, b) => a.length - b.length || a.localeCompare(b)).slice(0, 1);
  }
  return [];
}

interface Rest { q: THREE.Quaternion; p: THREE.Vector3 }

/** Orientation and position of every bone in the model's own space, in the pose it is standing in. */
function restPose(root: THREE.Object3D, bones: BoneMap): Map<BoneRole, Rest> {
  root.updateWorldMatrix(true, true);
  const inv = root.matrixWorld.clone().invert();
  const out = new Map<BoneRole, Rest>();
  for (const [role, bone] of Object.entries(bones) as Array<[BoneRole, THREE.Object3D]>) {
    const q = new THREE.Quaternion(), p = new THREE.Vector3();
    inv.clone().multiply(bone.matrixWorld).decompose(p, q, new THREE.Vector3());
    out.set(role, { q, p });
  }
  return out;
}

const NEXT: Partial<Record<BoneRole, BoneRole>> = {
  upperArmL: 'lowerArmL', lowerArmL: 'handL', upperArmR: 'lowerArmR', lowerArmR: 'handR',
  thighL: 'calfL', calfL: 'footL', thighR: 'calfR', calfR: 'footR', spine: 'chest', neck: 'head',
};

/**
 * Moves a clip onto a skeleton with other bone names, proportions or rest pose. Each bone keeps
 * the turn it makes away from its rest direction, so a T-pose rig can drive an A-pose one.
 */
export function retargetClip(clip: THREE.AnimationClip, source: THREE.Object3D, target: THREE.Object3D): THREE.AnimationClip | null {
  const from = findBones(source), to = findBones(target);
  const shared = (Object.keys(from) as BoneRole[]).filter((r) => to[r]);
  if (!from.hips || !to.hips || shared.length < 9) return null;
  const a = restPose(source, from), b = restPose(target, to);
  const align = new Map<BoneRole, THREE.Quaternion>();
  for (const r of shared) {
    const next = NEXT[r];
    const q = new THREE.Quaternion();
    if (next && a.has(next) && b.has(next)) {
      const da = a.get(next)!.p.clone().sub(a.get(r)!.p).normalize(), db = b.get(next)!.p.clone().sub(b.get(r)!.p).normalize();
      if (da.lengthSq() > 0.5 && db.lengthSq() > 0.5) q.setFromUnitVectors(db, da);
    }
    align.set(r, q.multiply(b.get(r)!.q));
  }
  const saved: Array<[THREE.Object3D, THREE.Quaternion, THREE.Vector3]> = [];
  for (const root of [source, target]) root.traverse((o) => saved.push([o, o.quaternion.clone(), o.position.clone()]));
  const mixer = new THREE.AnimationMixer(source);
  mixer.clipAction(clip).play();
  const count = Math.max(2, Math.round(clip.duration * 24) + 1);
  const times = new Float32Array(count);
  const rot = new Map(shared.map((r) => [r, new Float32Array(count * 4)]));
  const hips = new Float32Array(count * 3);
  const ratio = b.get('hips')!.p.y / Math.max(1e-4, a.get('hips')!.p.y);
  // Parents first, because each bone is solved against the parent's finished pose
  const depth = (o: THREE.Object3D): number => (o.parent ? 1 + depth(o.parent) : 0);
  const order = [...shared].sort((x, y) => depth(to[x]!) - depth(to[y]!));
  const srcInv = source.getWorldQuaternion(new THREE.Quaternion()).invert();
  const dstRoot = target.getWorldQuaternion(new THREE.Quaternion());
  const q = new THREE.Quaternion(), pq = new THREE.Quaternion(), v = new THREE.Vector3(), last = new THREE.Quaternion();
  for (let i = 0; i < count; i++) {
    times[i] = (clip.duration * i) / (count - 1);
    mixer.setTime(Math.min(times[i], clip.duration - 1e-4));
    source.updateWorldMatrix(true, true);
    for (const r of order) {
      const bone = to[r]!;
      // turn = now * rest⁻¹, in model space
      from[r]!.getWorldQuaternion(q).premultiply(srcInv).multiply(pq.copy(a.get(r)!.q).invert()).multiply(align.get(r)!);
      if (r === 'hips') {
        source.worldToLocal(from.hips.getWorldPosition(v)).sub(a.get('hips')!.p).multiplyScalar(ratio).add(b.get('hips')!.p);
        bone.parent!.updateWorldMatrix(true, false);
        bone.parent!.worldToLocal(target.localToWorld(v));
        bone.position.copy(v);
        v.toArray(hips, i * 3);
      }
      bone.parent!.getWorldQuaternion(pq).invert();
      bone.quaternion.copy(pq).multiply(dstRoot).multiply(q).normalize();
      const out = rot.get(r)!;
      if (i && last.fromArray(out, (i - 1) * 4).dot(bone.quaternion) < 0) bone.quaternion.set(-bone.quaternion.x, -bone.quaternion.y, -bone.quaternion.z, -bone.quaternion.w);
      bone.quaternion.toArray(out, i * 4);
      bone.updateMatrixWorld(true);
    }
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(source);
  for (const [o, oq, op] of saved) { o.quaternion.copy(oq); o.position.copy(op); }
  source.updateMatrixWorld(true);
  target.updateMatrixWorld(true);
  const tracks: THREE.KeyframeTrack[] = shared.map((r) => new THREE.QuaternionKeyframeTrack(`${to[r]!.name}.quaternion`, times as unknown as number[], rot.get(r)! as unknown as number[]));
  tracks.push(new THREE.VectorKeyframeTrack(`${to.hips.name}.position`, times as unknown as number[], hips as unknown as number[]));
  return new THREE.AnimationClip(clip.name, clip.duration, tracks);
}

/** True when both skeletons share names and rest pose, so clips can be used as they are. */
function sameSkeleton(a: THREE.Object3D, b: THREE.Object3D): boolean {
  const from = findBones(a), to = findBones(b);
  const x = restPose(a, from), y = restPose(b, to);
  if (x.size < 9) return false;
  for (const [role, r] of x) {
    const o = y.get(role);
    if (!o || from[role]!.name !== to[role]!.name || o.q.angleTo(r.q) > 0.02 || o.p.distanceTo(r.p) > 0.02) return false;
  }
  return true;
}

/** Keeps the root where the game put it: only the vertical bob of the hips survives. */
function stayInPlace(clip: THREE.AnimationClip): THREE.AnimationClip {
  const c = clip.clone();
  c.tracks = c.tracks.filter((t) => /\.(quaternion|position)$/.test(t.name) && !/^root\./i.test(t.name) && (!t.name.endsWith('.position') || boneRole(t.name.replace(/\.position$/, '')) === 'hips'));
  return c;
}

/** Fraction of an attack at which the blade starts and stops cutting, read from the hand's speed. */
export function strikeWindow(root: THREE.Object3D, clip: THREE.AnimationClip, hand: THREE.Object3D | undefined): [number, number] {
  const fallback: [number, number] = [0.25, 0.6];
  if (!hand) return fallback;
  const saved: Array<[THREE.Object3D, THREE.Quaternion, THREE.Vector3]> = [];
  root.traverse((o) => saved.push([o, o.quaternion.clone(), o.position.clone()]));
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const N = 32, speed: number[] = [];
  let prev: THREE.Vector3 | null = null;
  for (let i = 0; i <= N; i++) {
    mixer.setTime((clip.duration * i) / N * 0.9999);
    root.updateWorldMatrix(true, true);
    const p = root.worldToLocal(hand.getWorldPosition(new THREE.Vector3()));
    if (prev) speed.push(p.distanceTo(prev));
    prev = p;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  for (const [o, q, p] of saved) { o.quaternion.copy(q); o.position.copy(p); }
  root.updateMatrixWorld(true);
  const peak = speed.indexOf(Math.max(...speed));
  if (!(speed[peak] > 1e-4)) return fallback;
  let lo = peak, hi = peak;
  while (lo > 0 && speed[lo - 1] > speed[peak] * 0.42) lo--;
  while (hi < N - 1 && speed[hi + 1] > speed[peak] * 0.42) hi++;
  // A long clip peaks briefly; give the follow-through at least a third of a second
  hi = Math.min(N - 1, Math.max(hi, lo + Math.round((0.34 / clip.duration) * N) - 1));
  return [clamp(lo / N, 0.04, 0.8), clamp((hi + 1) / N, 0.12, 0.96)];
}

const MOTION_STEPS = 48;

/**
 * How far the body has turned by each point of a clip, in degrees of its fastest joint. Recorded
 * swings rest, whip round within a few frames and rest again; played by this measure instead of by
 * time, the game's own curves decide how fast the blade travels.
 */
export function measureMotion(root: THREE.Object3D, clip: THREE.AnimationClip): Float32Array {
  const bones = Object.values(findBones(root));
  const saved: Array<[THREE.Object3D, THREE.Quaternion, THREE.Vector3]> = [];
  root.traverse((o) => saved.push([o, o.quaternion.clone(), o.position.clone()]));
  const mixer = new THREE.AnimationMixer(root);
  mixer.clipAction(clip).play();
  const total = new Float32Array(MOTION_STEPS + 1);
  const last = bones.map(() => new THREE.Quaternion()), q = new THREE.Quaternion();
  for (let i = 0; i <= MOTION_STEPS; i++) {
    mixer.setTime((clip.duration * i * 0.9999) / MOTION_STEPS);
    root.updateMatrixWorld(true);
    let most = 0;
    bones.forEach((b, j) => {
      b.getWorldQuaternion(q);
      if (i) most = Math.max(most, last[j].angleTo(q));
      last[j].copy(q);
    });
    // The small constant keeps time flowing through a clip that stands still
    if (i) total[i] = total[i - 1] + (most * 180) / Math.PI + 0.5;
  }
  mixer.stopAllAction();
  mixer.uncacheRoot(root);
  for (const [o, oq, p] of saved) { o.quaternion.copy(oq); o.position.copy(p); }
  root.updateMatrixWorld(true);
  return total;
}

/** Degrees turned by a fraction of the clip. */
export function motionAt(motion: Float32Array, at: number): number {
  const x = clamp(at, 0, 1) * MOTION_STEPS, i = Math.min(MOTION_STEPS - 1, Math.floor(x));
  return motion[i] + (motion[i + 1] - motion[i]) * (x - i);
}

/** Fraction of the clip by which the body has turned that many degrees. */
export function atMotion(motion: Float32Array, degrees: number): number {
  let i = 0;
  while (i < MOTION_STEPS - 1 && motion[i + 1] < degrees) i++;
  return clamp((i + (degrees - motion[i]) / (motion[i + 1] - motion[i])) / MOTION_STEPS, 0, 1);
}

/**
 * Fraction of an attack clip for a swing's `reach`: -1 to 0 coils up, 0 to 1 cuts, 1 to 2 follows
 * through. `lead` and `follow` cap the degrees spent before and after the cut.
 */
export function reachToClip(clip: Pick<ActorClip, 'strike' | 'motion'>, reach: number, lead: number, follow: number): number {
  const { motion, strike } = clip;
  const from = motionAt(motion, strike[0]), end = motion[MOTION_STEPS];
  // Some clips end with the cut; its last stretch then serves as the follow-through
  const to = Math.min(motionAt(motion, strike[1]), Math.max(from, end - Math.min(follow, (end - from) * 0.2)));
  if (reach < 0) return atMotion(motion, from + reach * Math.min(lead, from));
  if (reach <= 1) return atMotion(motion, from + (to - from) * reach);
  return atMotion(motion, to + (reach - 1) * Math.min(follow, end - to));
}

// ---------------------------------------------------------------- Fitting

export interface Fit { scale: number; offset: THREE.Vector3; yaw: number }

/**
 * Size, position and turn that bring a model to the game's convention: +X is the front, the soles
 * rest on y = 0 and the head is `entry.height` up. The head bone gives the height when there is
 * one, because horns, crowns and halos would otherwise shrink the body.
 */
export function fitModel(box: THREE.Box3, entry: Pick<ModelEntry, 'height' | 'scale'>, headY?: number, hips?: THREE.Vector3): Fit {
  const whole = Math.max(1e-4, box.max.y - box.min.y);
  const byHead = headY === undefined ? 0 : (headY - box.min.y) * 1.155;
  const height = byHead > whole * 0.45 && byHead < whole * 1.1 ? byHead : whole;
  const scale = (entry.height / height) * entry.scale;
  const yaw = Math.PI / 2;
  const centre = hips ?? box.getCenter(new THREE.Vector3());
  const offset = new THREE.Vector3(centre.x, box.min.y, centre.z).multiplyScalar(-scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
  return { scale, offset, yaw };
}

/** Turn in degrees that brings a skeleton's front to +Z: the front lies at a right angle to the line from right to left. */
export function detectFacing(root: THREE.Object3D): number {
  const b = findBones(root);
  const pair = b.upperArmL && b.upperArmR ? [b.upperArmL, b.upperArmR] : b.thighL && b.thighR ? [b.thighL, b.thighR] : null;
  if (!pair) return 0;
  root.updateWorldMatrix(true, true);
  const [l, r] = pair.map((o) => root.worldToLocal(o.getWorldPosition(new THREE.Vector3())));
  const front = l.sub(r).cross(new THREE.Vector3(0, 1, 0));
  if (Math.hypot(front.x, front.z) < 1e-5) return 0;
  // Files are authored square to an axis; a slightly twisted rest pose should not tilt the model
  return -Math.round(Math.atan2(front.x, front.z) / (Math.PI / 2)) * 90 + 0;
}

/** Bounds of the skinned surface in the pose the file was saved in. */
function surfaceBounds(root: THREE.Object3D): THREE.Box3 {
  // Not updateWorldMatrix: only this one refreshes the bind matrix of skinned meshes
  root.updateMatrixWorld(true);
  const box = new THREE.Box3(), v = new THREE.Vector3();
  root.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    if (mesh.isSkinnedMesh) mesh.skeleton.update();
    const n = mesh.geometry.attributes.position.count;
    const step = Math.max(1, Math.floor(n / 6000));
    for (let i = 0; i < n; i += step) box.expandByPoint(mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld));
  });
  return box;
}

// ---------------------------------------------------------------- Material

/** Splits a body along a plane in world space; each half is drawn by its own copy of the mesh. */
export interface CutUniforms {
  /** Normal and distance of the plane. */
  uPlane: { value: THREE.Vector4 };
  /** 0 = whole, 1 = the part above the plane, -1 = the part below. */
  uHalf: { value: number };
  uShift: { value: THREE.Vector3 };
}

/**
 * Cel shading. The surface keeps its own colour, lit or shaded by which way it faces the key light;
 * the scene's light only lifts it a little, so a figure reads the same in a dark room and on the title.
 */
const TOON_GLSL = `
  vec3 base = diffuseColor.rgb;
  float lum = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.3, 0.59, 0.11))/max(dot(base, vec3(0.3, 0.59, 0.11)), 0.03);
  #if NUM_DIR_LIGHTS > 0
    float ndl = dot(normal, directionalLights[0].direction);
  #else
    float ndl = normal.y;
  #endif
  float band = smoothstep(-0.03, 0.05, ndl + 0.18);
  vec3 shade = mix(vec3(0.66, 0.60, 0.74), vec3(1.0), band);
  float level = 0.56 + 0.22*smoothstep(0.0, 2.0, lum);
  outgoingLight = base*min(shade*level + uFill*0.32, 0.76) + totalEmissiveRadiance + uRim*pow(1.0 - facing, 4.0)*0.22;`;
const INK_GLSL = 'outgoingLight = diffuseColor.rgb*vec3(0.05, 0.03, 0.045) + vec3(0.018, 0.008, 0.014);';

/** Adds the game's hit flash, frost, charge glow, dissolve and rim light to a loaded material. */
function actorise(source: THREE.Material, uniforms: ActorUniforms & CutUniforms, size: number, entry: ModelEntry, ink = false): THREE.MeshStandardMaterial {
  const std = source as THREE.MeshStandardMaterial;
  const m = std.isMeshStandardMaterial ? std.clone() : new THREE.MeshStandardMaterial({ map: (source as THREE.MeshBasicMaterial).map ?? null });
  if (entry.tint) m.color.multiply(new THREE.Color(entry.tint));
  if (entry.glow) m.emissive.multiply(new THREE.Color(entry.glow));
  // Blended hair cards and skins sort badly in a crowd; cut-outs and solids do not
  if (m.transparent) { m.transparent = false; m.alphaTest = Math.max(m.alphaTest, 0.4); m.depthWrite = true; }
  const uSize = { value: size };
  // The ink line is the same body drawn inside out and a little larger
  if (ink) { m.side = THREE.BackSide; m.map = null; m.normalMap = null; }
  const grow = ink ? `transformed += normalize(objectNormal)*${(entry.outline / Math.max(size, 1e-6)).toFixed(6)};` : '';
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, { uTime: actorClock, uSize, uNoise3: actorNoise });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vObj; varying float vCut; uniform float uSize, uHalf; uniform vec4 uPlane; uniform vec3 uShift;')
      .replace('#include <project_vertex>', `#include <project_vertex>
        vCut = 1.0;
        if (uHalf != 0.0) {
          vCut = (dot((modelMatrix*vec4(transformed,1.0)).xyz, uPlane.xyz) - uPlane.w)*uHalf;
          mvPosition.xyz += (viewMatrix*vec4(uShift,0.0)).xyz;
          gl_Position = projectionMatrix*mvPosition;
        }`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvObj = position*uSize; ${grow}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec3 vObj; varying float vCut; uniform float uTime, uFlash, uFrost, uGlow, uDissolve, uFill; uniform vec3 uFlashColor, uRim, uEdge;
        ${NOISE_GLSL}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wear = en(vObj*9.0);
        if (vCut < 0.0) discard;
        if (uDissolve > 0.0) { if (en(vObj*7.0) < uDissolve) discard; }
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.45,0.8,0.95), uFrost*(0.45+0.4*wear));`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor - uFrost*0.4, 0.08, 1.0);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1.0 - uFrost*0.8;')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float flow = en(vObj*vec3(5.0,8.0,6.0) - vec3(uTime*2.2, uTime*0.7, uTime*0.4));
        totalEmissiveRadiance *= uGlow*(0.6 + flow*flow*1.8);
        if (uDissolve > 0.0) totalEmissiveRadiance += uEdge*(1.0-smoothstep(0.0, 0.07, vCut))*step(vCut, 0.5);
        if (uDissolve > 0.0) totalEmissiveRadiance += uEdge*(1.0-smoothstep(uDissolve, uDissolve+0.09, en(vObj*7.0)));`)
      .replace('#include <opaque_fragment>', `float facing = clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0);
        ${ink ? INK_GLSL : entry.toon ? TOON_GLSL : 'outgoingLight = outgoingLight*1.45 + diffuseColor.rgb*uFill + uRim*pow(1.0 - facing, 2.6)*(0.8 + metalnessFactor*0.7);'}
        outgoingLight = mix(outgoingLight, uFlashColor*0.95, uFlash);
        #include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => `ember-glb${ink ? '-ink' : entry.toon ? '-toon' : ''}${grow}`;
  return m;
}

// ---------------------------------------------------------------- Library

export interface ActorClip { upper: THREE.AnimationClip; lower: THREE.AnimationClip; duration: number; strike: [number, number]; motion: Float32Array }

export interface ActorAsset {
  id: string;
  entry: ModelEntry;
  scene: THREE.Object3D;
  fit: Fit;
  clips: Partial<Record<ClipRole, ActorClip[]>>;
  /** Any shared clip by name, for poses outside the usual roles. */
  named: (name: string) => ActorClip | undefined;
  /** World size of one unit of the vertex data, so surface noise keeps its scale. */
  vertexSize: number;
  hasCape: boolean;
}

interface SharedClips { scene: THREE.Object3D; clips: THREE.AnimationClip[] }

function splitClip(clip: THREE.AnimationClip): [THREE.AnimationClip, THREE.AnimationClip] {
  const low = (t: THREE.KeyframeTrack) => isLowerBody(t.name.replace(/\.[^.]+$/, ''));
  return [
    new THREE.AnimationClip(`${clip.name}/upper`, clip.duration, clip.tracks.filter((t) => !low(t))),
    new THREE.AnimationClip(`${clip.name}/lower`, clip.duration, clip.tracks.filter(low)),
  ];
}

/** Turns a parsed file into something the game can place, animate and clone. */
export function prepareAsset(id: string, entry: ModelEntry, scene: THREE.Object3D, own: THREE.AnimationClip[], shared: SharedClips | null): ActorAsset {
  const turn = entry.facing ?? detectFacing(scene);
  if (turn) {
    // From here on every model faces +Z, which the clip transfer and the weapon grip rely on
    const turned = cloneSkinned(scene);
    turned.rotation.y += (turn * Math.PI) / 180;
    scene = new THREE.Group().add(turned);
  }
  let meshes = 0, cape = false, unit = 1;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (/cape|cloak|mantle/i.test(o.name)) cape = true;
    if (!mesh.isMesh) return;
    meshes++;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.frustumCulled = false; // Bounds of a skinned mesh do not follow its pose
    mesh.geometry.computeBoundingBox();
    unit = Math.max(unit, mesh.geometry.boundingBox!.getSize(new THREE.Vector3()).y);
  });
  if (!meshes) throw new Error(`${id}: the file holds no mesh`);
  const bones = findBones(scene);
  const box = surfaceBounds(scene);
  const local = (b?: THREE.Object3D) => b && b.getWorldPosition(new THREE.Vector3());
  const fit = fitModel(box, entry, local(bones.head)?.y, local(bones.hips));
  const direct = shared ? sameSkeleton(shared.scene, scene) : false;
  const cache = new Map<string, ActorClip | undefined>();
  const make = (clip: THREE.AnimationClip): ActorClip => {
    const still = stayInPlace(clip);
    const [upper, lower] = splitClip(still);
    return { upper, lower, duration: Math.max(0.05, clip.duration), strike: strikeWindow(scene, still, bones.handR), motion: measureMotion(scene, still) };
  };
  const named = (name: string): ActorClip | undefined => {
    if (!cache.has(name)) {
      const mine = own.find((c) => c.name === name);
      const theirs = mine ? undefined : shared?.clips.find((c) => c.name === name);
      const clip = mine ?? (theirs && (direct ? theirs : retargetClip(theirs, shared!.scene, scene)));
      cache.set(name, clip ? make(clip) : undefined);
    }
    return cache.get(name);
  };
  const clips: ActorAsset['clips'] = {};
  for (const role of ROLES) {
    // The model's own clips come first; the shared library fills the gaps
    let names = matchClips(own.map((c) => c.name), role, entry.clips[role]);
    if (!names.length && shared) names = matchClips(shared.clips.map((c) => c.name), role, entry.clips[role]);
    const found = names.map(named).filter((c): c is ActorClip => !!c);
    if (found.length) clips[role] = found;
  }
  return { id, entry, scene, fit, clips, named, hasCape: cape, vertexSize: (box.max.y - box.min.y) / unit };
}

/** Loads the models named in the manifest. Everything here fails quietly: callers keep the sculpted figures. */
export class GlbLibrary {
  private readonly assets = new Map<string, ActorAsset>();
  private readonly pending = new Map<string, Promise<ActorAsset | null>>();
  private readonly parsed = new Map<string, Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }>>();
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  private setup: Promise<[ModelManifest, SharedClips | null]> | null = null;

  constructor(private readonly read: (name: string) => Promise<ArrayBuffer> = fetchModelFile, private readonly enabled = modelsReachable()) {}

  get(id: string): ActorAsset | null {
    return this.assets.get(id) ?? null;
  }

  private begin(): Promise<[ModelManifest, SharedClips | null]> {
    this.setup ??= (async () => {
      const manifest = parseManifest(JSON.parse(new TextDecoder().decode(await this.read('manifest.json'))));
      let shared: SharedClips | null = null;
      if (manifest.animations) {
        try {
          const g = await this.parse(manifest.animations);
          shared = { scene: g.scene, clips: g.animations };
        } catch (err) {
          console.info('Shared animations unavailable:', err);
        }
      }
      return [manifest, shared];
    })();
    return this.setup;
  }

  private parse(file: string): Promise<{ scene: THREE.Object3D; animations: THREE.AnimationClip[] }> {
    let job = this.parsed.get(file);
    if (!job) {
      job = this.read(file).then((data) => this.loader.parseAsync(data, '')).then((g) => {
        releaseModelFile(file);
        return { scene: g.scene, animations: g.animations };
      });
      this.parsed.set(file, job);
    }
    return job;
  }

  /** Resolves to null when the model is missing or broken. */
  load(id: string): Promise<ActorAsset | null> {
    if (!this.enabled) return Promise.resolve(null);
    let job = this.pending.get(id);
    if (!job) {
      job = (async () => {
        try {
          const [manifest, shared] = await this.begin();
          // "storm_twins" stands for both twins unless each has an entry of its own
          const entry = manifest.characters[id] ?? manifest.characters[id.replace(/_\d$/, '')];
          if (!entry) return null;
          const g = await this.parse(entry.file);
          const asset = prepareAsset(id, entry, g.scene, g.animations, shared);
          this.assets.set(id, asset);
          return asset;
        } catch (err) {
          console.info(`Model "${id}" unavailable, using the built-in figure:`, err);
          return null;
        }
      })();
      this.pending.set(id, job);
    }
    return job;
  }

  /** Every texture a model brings, so it can be uploaded before the fight needs it. */
  textures(asset: ActorAsset): THREE.Texture[] {
    const out = new Set<THREE.Texture>();
    asset.scene.traverse((o) => {
      const mat = (o as THREE.Mesh).material;
      for (const m of mat ? [mat].flat() : []) for (const v of Object.values(m)) if ((v as THREE.Texture)?.isTexture) out.add(v as THREE.Texture);
    });
    return [...out];
  }
}

export const glbLibrary = new GlbLibrary();

// ---------------------------------------------------------------- Actor

interface Layer { action: THREE.AnimationAction; weight: number; goal: number; on: boolean }
const UP = new THREE.Vector3(0, 1, 0);
const NONE = new THREE.Quaternion();
const Q = new THREE.Quaternion();

/** Local rotation of every bone, plus where the hips are. No clip moves any other bone. */
interface Pose { turns: THREE.Quaternion[]; hips: THREE.Vector3 }

/** Values of a clip's tracks at one moment, by track name. */
function sampleClip(clip: ActorClip, at: number): Map<string, ArrayLike<number>> {
  const time = clamp(at, 0, 0.999) * clip.duration;
  return new Map([...clip.upper.tracks, ...clip.lower.tracks].map((t) => [t.name, (t as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant().evaluate(time) as ArrayLike<number>]));
}

/** One placed copy of a model. Upper and lower body run on separate layers, so the legs keep running through a swing. */
export class GlbActor {
  /** Put this in the scene; +X is the front and the soles are at y = 0. */
  readonly root = new THREE.Group();
  readonly bones: BoneMap;
  private readonly mixer: THREE.AnimationMixer;
  private readonly layers = { upper: new Map<ActorClip, Layer>(), lower: new Map<ActorClip, Layer>() };
  private readonly materials: THREE.Material[] = [];
  private readonly inks = new Set<THREE.Material>();
  private readonly sources = new Map<THREE.Material, THREE.Material>();
  private readonly half: CutUniforms = { uPlane: { value: new THREE.Vector4(0, 1, 0, 0) }, uHalf: { value: 0 }, uShift: { value: new THREE.Vector3() } };
  private readonly model: THREE.Object3D;
  private readonly rest: Map<BoneRole, Rest>;
  private readonly joints: THREE.Object3D[] = [];
  /** What the clips alone produced, what ended up on screen, and what is left of an older pose. */
  private readonly mixed: Pose;
  private readonly shown: Pose;
  private readonly residue: Pose;
  private readonly stance: Pose;
  private readonly stances = new Map<string, Pose>();
  private inStance = false;
  private blendSpan = 0;
  private blendLeft = 0;
  private captured = false;
  private posed = false;
  private cut = false;
  private readonly bindHand = new Map<'handL' | 'handR', THREE.Matrix4>();

  constructor(readonly asset: ActorAsset, readonly uniforms: ActorUniforms) {
    this.model = cloneSkinned(asset.scene);
    const made = new Map<THREE.Material, THREE.Material>();
    this.model.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const swap = (m: THREE.Material) => {
        let own = made.get(m);
        if (!own) {
          own = actorise(m, { ...uniforms, ...this.half }, asset.vertexSize, asset.entry);
          made.set(m, own);
          this.sources.set(own, m);
          this.materials.push(own);
        }
        return own;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
    });
    if (asset.entry.outline > 0) {
      const bodies: THREE.SkinnedMesh[] = [];
      this.model.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && bodies.push(o as THREE.SkinnedMesh));
      for (const body of bodies) {
        const source = this.sources.get((Array.isArray(body.material) ? body.material[0] : body.material))!;
        const line = actorise(source, { ...uniforms, ...this.half }, asset.vertexSize, asset.entry, true);
        this.sources.set(line, source);
        this.inks.add(line);
        this.materials.push(line);
        const hull = new THREE.SkinnedMesh(body.geometry, line);
        hull.bind(body.skeleton, body.bindMatrix);
        hull.frustumCulled = false;
        body.parent!.add(hull);
      }
    }
    const { scale, offset, yaw } = asset.fit;
    const holder = new THREE.Group();
    holder.scale.setScalar(scale);
    holder.rotation.y = yaw;
    holder.position.copy(offset);
    holder.add(this.model);
    this.root.add(holder);
    this.bones = findBones(this.model);
    this.rest = restPose(this.root, this.bones);
    for (const side of ['handL', 'handR'] as const) {
      if (this.bones[side]) this.bindHand.set(side, this.root.matrixWorld.clone().invert().multiply(this.bones[side]!.matrixWorld));
    }
    this.mixer = new THREE.AnimationMixer(this.model);
    this.model.traverse((o) => void ((o as THREE.Bone).isBone && this.joints.push(o)));
    [this.mixed, this.shown, this.residue, this.stance] = [0, 1, 2, 3].map(() => this.blankPose());
    this.save(this.mixed);
  }

  private blankPose(): Pose {
    return { turns: this.joints.map(() => new THREE.Quaternion()), hips: new THREE.Vector3() };
  }

  private save(pose: Pose): void {
    this.joints.forEach((b, i) => pose.turns[i].copy(b.quaternion));
    if (this.bones.hips) pose.hips.copy(this.bones.hips.position);
  }

  private restore(pose: Pose): void {
    this.joints.forEach((b, i) => b.quaternion.copy(pose.turns[i]));
    this.bones.hips?.position.copy(pose.hips);
  }

  get height(): number {
    return this.asset.entry.height * this.asset.entry.scale;
  }

  has(role: ClipRole): boolean {
    return !!this.asset.clips[role];
  }

  clip(role: ClipRole, index = 0): ActorClip | undefined {
    const list = this.asset.clips[role];
    return list?.[index % list.length];
  }

  /** Height at which the chest rests, for hanging cloth. */
  restOf(role: BoneRole): THREE.Vector3 | null {
    return this.rest.get(role)?.p ?? null;
  }

  /**
   * Hangs an object in a hand. The object uses the game's axes: blade along +X, grip at its origin.
   * The hand's bind pose tells how those axes sit in the palm, whatever the rig's bone roll is.
   */
  hold(side: 'handL' | 'handR', object: THREE.Object3D): boolean {
    const bone = this.bones[side], bind = this.bindHand.get(side);
    if (!bone || !bind) return false;
    const elbow = this.rest.get(side === 'handR' ? 'lowerArmR' : 'lowerArmL');
    const hand = this.rest.get(side)!.p;
    const along = elbow ? hand.clone().sub(elbow.p).normalize() : new THREE.Vector3(0, 0, side === 'handR' ? 1 : -1);
    const { grip } = this.asset.entry;
    const size = this.height / 1.72;
    // Blade leaves the fist on the thumb side; in a T- or A-pose that is the model's front
    const x = new THREE.Vector3(1, 0, 0).addScaledVector(along, -along.x).normalize();
    const z = along.clone().multiplyScalar(side === 'handR' ? 1 : -1);
    const y = z.clone().cross(x).normalize();
    const place = new THREE.Matrix4().makeBasis(x, y, z).setPosition(hand.clone().addScaledVector(along, 0.095 * size).addScaledVector(y, -0.03 * size));
    const tweak = new THREE.Matrix4().compose(
      new THREE.Vector3(...grip.position), new THREE.Quaternion().setFromEuler(new THREE.Euler(...(grip.rotation.map((d) => (d * Math.PI) / 180) as [number, number, number]))), new THREE.Vector3().setScalar(grip.scale));
    const mount = new THREE.Group();
    mount.matrixAutoUpdate = false;
    mount.matrix.copy(bind).invert().multiply(place).multiply(tweak);
    mount.add(object);
    bone.add(mount);
    return true;
  }

  private layer(part: 'upper' | 'lower', clip: ActorClip): Layer {
    const map = this.layers[part];
    let l = map.get(clip);
    if (!l) {
      const action = this.mixer.clipAction(clip[part]);
      action.setLoop(THREE.LoopRepeat, Infinity);
      action.clampWhenFinished = true;
      l = { action, weight: 0, goal: 0, on: false };
      map.set(clip, l);
    }
    return l;
  }

  /**
   * Fades to a clip. `at` scrubs it to a fraction; without it the clip plays at `speed`. A `weight`
   * below 1 lays it over whatever was asked for earlier in the same frame.
   */
  play(part: 'upper' | 'lower', clip: ActorClip | undefined, o: { speed?: number; at?: number; weight?: number } = {}): void {
    const weight = clamp(o.weight ?? 1, 0, 1);
    if (!clip || weight < 0.001) return;
    const l = this.layer(part, clip);
    for (const other of this.layers[part].values()) other.goal *= 1 - weight;
    l.goal += weight;
    if (!l.on) {
      l.action.reset().play();
      l.on = true;
      // Join the other half of the body in step, or the arms would swing against the legs
      const twin = this.layers[part === 'upper' ? 'lower' : 'upper'].get(clip);
      if (twin?.on) l.action.time = twin.action.time;
    }
    l.action.timeScale = o.at === undefined ? (o.speed ?? 1) : 0;
    if (o.at !== undefined) l.action.time = clamp(o.at, 0, 0.999) * clip.duration;
  }

  /** Blends and poses. `rate` is how fast a new clip takes over; 0 `dt` holds the pose. */
  step(dt: number, rate = 14): void {
    const k = this.cut ? 1 : damp(rate, dt);
    this.cut = false;
    for (const map of Object.values(this.layers)) {
      // The very first clip has nothing to blend from
      const first = [...map.values()].every((l) => l.weight === 0);
      let sum = 0;
      for (const l of map.values()) {
        l.weight = first ? l.goal : l.weight + (l.goal - l.weight) * k;
        if (l.goal === 0 && l.weight < 0.01) l.weight = 0;
        sum += l.weight;
      }
      for (const l of map.values()) {
        if (l.weight > 0) l.action.setEffectiveWeight(l.weight / sum);
        else if (l.on) {
          l.action.stop();
          l.on = false;
        }
      }
    }
    // The mixer skips bones whose value has not changed, so everything added on top is undone by hand
    this.restore(this.mixed);
    this.mixer.update(dt);
    this.save(this.mixed);
  }

  /**
   * Remembers the pose on screen and lets it melt into the new one over `seconds`. Call it before
   * `play` whenever a move starts. `cut` drops the old clips at once, since this blend covers for them.
   */
  capture(seconds: number, cut = false): void {
    if (!this.posed) return;
    this.blendSpan = this.blendLeft = seconds;
    this.captured = true;
    this.cut ||= cut;
  }

  /** Last call of a frame, after every `turn`: blends the captured pose in and notes the result. */
  settle(dt: number): void {
    const hips = this.bones.hips;
    if (this.captured) {
      this.captured = false;
      // Kept as a difference, so the new move already plays underneath while the old pose fades
      this.joints.forEach((b, i) => this.residue.turns[i].copy(this.shown.turns[i]).multiply(Q.copy(b.quaternion).invert()));
      if (hips) this.residue.hips.subVectors(this.shown.hips, hips.position);
    }
    if (this.blendLeft > 0) {
      this.blendLeft = Math.max(0, this.blendLeft - dt);
      const w = smooth(this.blendLeft / this.blendSpan);
      this.joints.forEach((b, i) => b.quaternion.premultiply(Q.slerpQuaternions(NONE, this.residue.turns[i], w)));
      hips?.position.addScaledVector(this.residue.hips, w);
    }
    this.save(this.shown);
    this.posed = true;
  }

  /**
   * Holds the body in a frame of `clip` while the `base` clip keeps breathing underneath: every joint
   * carries the difference between the two. Changing or dropping (`null`) the stance glides.
   */
  wear(clip: ActorClip | null, at: number, base: ActorClip | undefined, rate: number, dt: number): void {
    if (!clip && !this.inStance) return;
    const goal = clip && this.stanceOf(clip, at, base);
    const k = goal && !this.inStance ? 1 : damp(rate, dt);
    this.inStance = !!goal;
    this.joints.forEach((b, i) => {
      const s = this.stance.turns[i].slerp(goal ? goal.turns[i] : NONE, k);
      b.quaternion.multiply(s);
      this.inStance ||= Math.abs(s.w) < 0.99999;
    });
    if (goal) this.stance.hips.lerp(goal.hips, k);
    else this.stance.hips.multiplyScalar(1 - k);
    this.bones.hips?.position.add(this.stance.hips);
  }

  private stanceOf(clip: ActorClip, at: number, base: ActorClip | undefined): Pose {
    const key = `${clip.upper.name}@${at}`;
    let pose = this.stances.get(key);
    if (!pose) {
      pose = this.blankPose();
      const to = sampleClip(clip, at), from = base ? sampleClip(base, 0) : to;
      this.joints.forEach((b, i) => {
        const name = `${b.name}.quaternion`, a = from.get(name), z = to.get(name);
        if (a && z) pose!.turns[i].fromArray(a as number[]).invert().multiply(Q.fromArray(z as number[])).normalize();
      });
      const name = `${this.bones.hips?.name}.position`, a = from.get(name), z = to.get(name);
      if (a && z) pose.hips.set(z[0] - a[0], z[1] - a[1], z[2] - a[2]);
      this.stances.set(key, pose);
    }
    return pose;
  }

  /** Turns a bone about an axis given in the actor's own space (x front, y up, z right). */
  turn(role: BoneRole, axis: THREE.Vector3, angle: number): void {
    const bone = this.bones[role];
    if (!bone?.parent || Math.abs(angle) < 1e-4) return;
    const q = new THREE.Quaternion();
    for (let o: THREE.Object3D | null = bone.parent; o && o !== this.root; o = o.parent) q.premultiply(o.quaternion);
    const spin = new THREE.Quaternion().setFromAxisAngle(axis, angle);
    bone.quaternion.premultiply(q.clone().invert().multiply(spin).multiply(q));
  }

  /** Points the legs along the direction of travel while the chest keeps facing the target. */
  steer(angle: number): void {
    this.turn('hips', UP, -angle);
    this.turn('spine', UP, angle);
  }

  /** Position of a bone in the actor's own space. */
  locate(role: BoneRole, out: THREE.Vector3): boolean {
    const bone = this.bones[role];
    if (!bone) return false;
    const m = new THREE.Matrix4();
    for (let o: THREE.Object3D | null = bone; o && o !== this.root; o = o.parent) {
      if (o.matrixAutoUpdate) o.updateMatrix();
      m.premultiply(o.matrix);
    }
    out.setFromMatrixPosition(m);
    return true;
  }

  /** Cuts the body in two. The returned vector moves the upper half away from the lower one. */
  sever(normal: THREE.Vector3, through: THREE.Vector3): THREE.Vector3 {
    this.half.uPlane.value.set(normal.x, normal.y, normal.z, normal.dot(through));
    const lower: ActorUniforms & CutUniforms = { ...this.uniforms, ...this.half, uHalf: { value: -1 }, uShift: { value: new THREE.Vector3() } };
    const meshes: THREE.Mesh[] = [];
    this.model.traverse((o) => (o as THREE.Mesh).isMesh && this.covers(o as THREE.Mesh) && meshes.push(o as THREE.Mesh));
    const made = new Map<THREE.Material, THREE.Material>();
    const swap = (own: THREE.Material) => {
      let m = made.get(own);
      if (!m) {
        m = actorise(this.sources.get(own)!, lower, this.asset.vertexSize, this.asset.entry, this.inks.has(own));
        made.set(own, m);
        this.materials.push(m);
      }
      return m;
    };
    for (const mesh of meshes) {
      const twin = mesh.clone(false);
      twin.material = Array.isArray(mesh.material) ? mesh.material.map(swap) : swap(mesh.material);
      twin.castShadow = false;
      mesh.parent!.add(twin);
    }
    this.half.uHalf.value = 1;
    return this.half.uShift.value;
  }

  /** Weapons hung on a hand are not part of the loaded body. */
  private covers(mesh: THREE.Mesh): boolean {
    return (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).every((m) => this.sources.has(m));
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.model);
    this.materials.forEach((m) => m.dispose());
    // Geometry and textures belong to the library; only the bone textures are ours
    this.model.traverse((o) => (o as THREE.SkinnedMesh).isSkinnedMesh && (o as THREE.SkinnedMesh).skeleton.dispose());
  }
}
