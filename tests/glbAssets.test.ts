import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { atMotion, boneRole, findBones, detectFacing, fitModel, GlbActor, GlbLibrary, glbLibrary, matchClips, measureMotion, ModelEntry, motionAt, parseManifest, prepareAsset, reachToClip, retargetClip, strikeWindow } from '../src/render3d/glbAssets';
import { HeroModel } from '../src/render3d/hero';
import { ENEMY_MODEL_IDS, enemyJobs } from '../src/render3d/models';
import { createActorMaterial } from '../src/render3d/parts';
import type { PlayerState } from '../src/types';

const DIR = path.resolve('public/models');
const manifest = parseManifest(JSON.parse(fs.readFileSync(path.join(DIR, 'manifest.json'), 'utf8')));
const entry = (over: object = {}): ModelEntry => parseManifest({ characters: { x: { file: 'x.glb', height: 1.8, ...over } } }).characters.x;

/** Little humanoid in a T-pose facing +Z. `names` decides the naming style, `roll` twists every bone. */
function humanoid(names: Record<string, string>, size = 1, roll = 0): THREE.Group {
  const at: Record<string, [string | null, number, number, number]> = {
    hips: [null, 0, 1, 0], spine: ['hips', 0, 1.15, 0], chest: ['spine', 0, 1.35, 0], neck: ['chest', 0, 1.5, 0], head: ['neck', 0, 1.56, 0],
    upperArmL: ['chest', 0.2, 1.45, 0], lowerArmL: ['upperArmL', 0.45, 1.45, 0], handL: ['lowerArmL', 0.7, 1.45, 0],
    upperArmR: ['chest', -0.2, 1.45, 0], lowerArmR: ['upperArmR', -0.45, 1.45, 0], handR: ['lowerArmR', -0.7, 1.45, 0],
    thighL: ['hips', 0.1, 0.95, 0], calfL: ['thighL', 0.1, 0.5, 0], footL: ['calfL', 0.1, 0.08, 0],
    thighR: ['hips', -0.1, 0.95, 0], calfR: ['thighR', -0.1, 0.5, 0], footR: ['calfR', -0.1, 0.08, 0],
  };
  const root = new THREE.Group();
  const made: Record<string, THREE.Bone> = {};
  for (const [key, [parent, x, y, z]] of Object.entries(at)) {
    const bone = new THREE.Bone();
    bone.name = names[key];
    const world = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z).multiplyScalar(size), new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, roll * 0.7, 0)), new THREE.Vector3(1, 1, 1));
    const holder = parent ? made[parent] : root;
    holder.updateWorldMatrix(true, false);
    holder.matrixWorld.clone().invert().multiply(world).decompose(bone.position, bone.quaternion, bone.scale);
    holder.add(bone);
    made[key] = bone;
  }
  const box = new THREE.BoxGeometry(0.4, 1.8 * size, 0.3).translate(0, 0.9 * size, 0);
  const n = box.attributes.position.count;
  box.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(new Uint16Array(n * 4), 4));
  box.setAttribute('skinWeight', new THREE.Float32BufferAttribute(Array.from({ length: n * 4 }, (_, i) => (i % 4 ? 0 : 1)), 4));
  const body = new THREE.SkinnedMesh(box, new THREE.MeshStandardMaterial());
  root.add(body);
  root.updateMatrixWorld(true);
  body.bind(new THREE.Skeleton([made.hips]));
  return root;
}
const side = (s: 'L' | 'R', long: string) => (s === 'L' ? `Left${long}` : `Right${long}`);
const build = (f: (role: string, s: 'L' | 'R' | '') => string) =>
  Object.fromEntries(['hips', 'spine', 'chest', 'neck', 'head', ...['upperArm', 'lowerArm', 'hand', 'thigh', 'calf', 'foot'].flatMap((r) => [`${r}L`, `${r}R`])].map((k) => {
    const m = /^(upperArm|lowerArm|hand|thigh|calf|foot)([LR])$/.exec(k);
    return [k, m ? f(m[1], m[2] as 'L' | 'R') : f(k, '')];
  }));
const MIX: Record<string, string> = { hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head', upperArm: 'Arm', lowerArm: 'ForeArm', hand: 'Hand', thigh: 'UpLeg', calf: 'Leg', foot: 'Foot' };
const UE: Record<string, string> = { hips: 'pelvis', spine: 'spine_01', chest: 'spine_03', neck: 'neck_01', head: 'Head', upperArm: 'upperarm', lowerArm: 'lowerarm', hand: 'hand', thigh: 'thigh', calf: 'calf', foot: 'foot' };
const mixamo = build((r, s) => `mixamorig${s ? side(s, MIX[r]) : MIX[r]}`);
const unreal = build((r, s) => (s ? `${UE[r]}_${s.toLowerCase()}` : UE[r]));

/** Swings the right arm forward by a quarter turn in the middle of the clip. */
function swingClip(rig: THREE.Object3D, name: string): THREE.AnimationClip {
  const arm = findBones(rig).upperArmR!;
  const parent = arm.parent!.getWorldQuaternion(new THREE.Quaternion());
  const turned = (a: number) => parent.clone().invert().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a)).multiply(parent).multiply(arm.quaternion);
  return new THREE.AnimationClip(name, 1, [new THREE.QuaternionKeyframeTrack(`${arm.name}.quaternion`, [0, 0.4, 0.6, 1], [0, 0, Math.PI / 2, Math.PI / 2].flatMap((a) => turned(a).toArray()))]);
}

describe('model manifest', () => {
  it('reads entries, fills in defaults and drops what is malformed', () => {
    const m = parseManifest({
      animations: 'clips.glb',
      characters: {
        ok: { file: 'ok.glb', height: 2, facing: 180, tint: '#ff0000', clips: { attack: 'Slash', idle: ['A', 3] }, grip: { rotation: [0, 90, 0] } },
        wild: { file: 'w.glb', height: 'tall', tint: 'red', scale: -4 },
        outside: { file: '../../secret.glb' }, remote: { file: 'https://example.com/a.glb' }, empty: null, text: { file: 'notes.txt' },
      },
    });
    expect(Object.keys(m.characters)).toEqual(['ok', 'wild']);
    expect(m.animations).toBe('clips.glb');
    expect(m.characters.ok).toMatchObject({ height: 2, scale: 1, facing: 180, tint: '#ff0000', clips: { attack: ['Slash'], idle: ['A'] }, grip: { position: [0, 0, 0], rotation: [0, 90, 0], scale: 1 } });
    expect(m.characters.wild).toMatchObject({ height: 1.72, scale: 0.05, tint: undefined });
    for (const junk of [null, 7, 'x', [], { characters: [] }]) expect(parseManifest(junk)).toEqual({ animations: null, characters: {} });
  });

  it('turns cel shading on only when asked and gives it an ink outline', () => {
    expect(entry()).toMatchObject({ toon: false, outline: 0 });
    expect(entry({ toon: 'yes' })).toMatchObject({ toon: false, outline: 0 });
    expect(entry({ toon: true })).toMatchObject({ toon: true, outline: 0.011 });
    expect(entry({ toon: true, outline: 0 })).toMatchObject({ toon: true, outline: 0 });
    expect(entry({ toon: true, outline: 9 }).outline).toBe(0.08);
    expect(entry({ outline: 0.02 })).toMatchObject({ toon: false, outline: 0.02 });
    expect(Object.values(manifest.characters).every((c) => c.toon && c.outline > 0)).toBe(true);
  });

  it('ships every file it names, within the size limit and with a licence note', () => {
    const files = [manifest.animations!, ...Object.values(manifest.characters).map((c) => c.file)];
    for (const f of files) {
      const data = fs.readFileSync(path.join(DIR, f));
      expect(data.toString('ascii', 0, 4), f).toBe('glTF');
      expect(data.length, f).toBeLessThan(1.5 * 1024 * 1024);
    }
    expect(Object.keys(manifest.characters)).toEqual(expect.arrayContaining(['hero', 'iron_reaper', 'crimson_sovereign', 'storm_twins_0', 'storm_twins_1', 'thrall']));
    expect(Object.keys(manifest.characters).every((id) => id === 'hero' || ENEMY_MODEL_IDS.includes(id))).toBe(true);
    expect(fs.readFileSync(path.join(DIR, 'LICENSES.md'), 'utf8')).toContain('CC0');
  });

  it('names only clips that exist in the shared library', () => {
    const data = fs.readFileSync(path.join(DIR, manifest.animations!));
    const json = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12))) as { animations: Array<{ name: string }> };
    const names = json.animations.map((a) => a.name);
    for (const [id, c] of Object.entries(manifest.characters)) for (const n of Object.values(c.clips).flat()) expect(names, `${id}: ${n}`).toContain(n);
  });
});

describe('matching bones and clips', () => {
  it('recognises the usual naming styles', () => {
    for (const n of ['mixamorigRightHand', 'mixamorig:RightHand', 'RightHand', 'Hand.R', 'Hand_R', 'hand_r', 'weapon_r', 'R_Hand', 'Bip01 R Hand', 'DEF-hand.R', 'handR', 'J_Bip_R_Hand']) expect(boneRole(n), n).toBe('handR');
    for (const n of ['mixamorigLeftUpLeg', 'thigh_l', 'UpperLeg.L', 'LeftUpLeg', 'thighL']) expect(boneRole(n), n).toBe('thighL');
    for (const n of ['LeftLeg', 'calf_l', 'shin.L', 'LowerLeg.L']) expect(boneRole(n), n).toBe('calfL');
    for (const n of ['LeftArm', 'upperarm_l', 'UpperArm.L']) expect(boneRole(n), n).toBe('upperArmL');
    expect([boneRole('Hips'), boneRole('pelvis'), boneRole('Head'), boneRole('Spine2'), boneRole('neck_01')]).toEqual(['hips', 'hips', 'head', 'spineN', 'neck']);
    for (const n of ['index_01_r', 'RightHandIndex1', 'Sword', 'Armature', 'HeadTop_End', 'ponytail']) expect(boneRole(n), n).toBeNull();
  });

  it('picks clips by meaning, and lets the manifest overrule it', () => {
    const names = ['CharacterArmature|Idle', 'Sword_Idle', 'Walk', 'Run_Fwd', 'Sword_Attack_2', 'Sword_Attack_1', 'Roll', 'HitReact', 'Death', 'Run_Attack', 'Trunk'];
    expect(matchClips(names, 'idle')).toEqual(['Sword_Idle']);
    expect(matchClips(names, 'run')).toEqual(['Run_Fwd']);
    expect(matchClips(names, 'attack')).toEqual(['Sword_Attack_1', 'Sword_Attack_2']);
    expect([matchClips(names, 'dash'), matchClips(names, 'hit'), matchClips(names, 'death')]).toEqual([['Roll'], ['HitReact'], ['Death']]);
    expect(matchClips(names, 'run', ['walk'])).toEqual(['Walk']);
    expect(matchClips(names, 'run', ['Missing'])).toEqual(['Run_Fwd']);
    expect(matchClips(['Trunk', 'Pose'], 'run')).toEqual([]);
  });
});

describe('fitting a model into the world', () => {
  it('puts the soles on the floor, reaches the height and turns the front to +X', () => {
    const box = new THREE.Box3(new THREE.Vector3(-50, -20, 5), new THREE.Vector3(50, 160, 45)); // Centimetres, off centre
    const fit = fitModel(box, entry());
    const place = (v: THREE.Vector3) => v.multiplyScalar(fit.scale).applyAxisAngle(new THREE.Vector3(0, 1, 0), fit.yaw).add(fit.offset);
    expect(fit.scale).toBeCloseTo(0.01);
    const foot = place(new THREE.Vector3(0, -20, 25));
    expect(foot.length()).toBeCloseTo(0);
    expect(place(new THREE.Vector3(0, 160, 25)).y).toBeCloseTo(1.8);
    const front = place(new THREE.Vector3(0, -20, 35));
    expect(front.x).toBeGreaterThan(0.09);
    expect(Math.abs(front.z)).toBeLessThan(1e-6);
    expect(front.y).toBeCloseTo(0);
  });

  it('turns a model that was exported facing another way', () => {
    for (const [angle, want] of [[0, 0], [Math.PI, 180], [Math.PI / 2, 90], [0.2, 0]]) {
      const root = new THREE.Group().add(humanoid(mixamo));
      root.children[0].rotation.y = angle;
      expect(Math.abs(detectFacing(root)), String(angle)).toBe(want);
      if (angle === 0.2) continue;
      const actor = new GlbActor(prepareAsset('x', entry(), root, [], null), createActorMaterial().uniforms);
      expect(actor.asset.fit.scale, String(angle)).toBeCloseTo(1, 1);
      // Facing +X, the left hand is on -Z
      expect(actor.restOf('handL')!.z, String(angle)).toBeLessThan(-0.5);
    }
    expect(detectFacing(new THREE.Group())).toBe(0);
  });

  it('ignores horns and halos when a head bone tells the real height', () => {
    const box = new THREE.Box3(new THREE.Vector3(-1, 0, -1), new THREE.Vector3(1, 2.4, 1));
    expect(fitModel(box, entry(), 1.56).scale).toBeCloseTo(1.8 / (1.56 * 1.155));
    expect(fitModel(box, entry(), 0.1).scale).toBeCloseTo(1.8 / 2.4); // A bone that cannot be the head
  });
});

describe('animation', () => {
  it('carries a clip over to a rig with other names, size and bone roll', () => {
    const source = humanoid(unreal), target = humanoid(mixamo, 100, 0.6);
    const clip = retargetClip(swingClip(source, 'Slash'), source, target)!;
    const mixer = new THREE.AnimationMixer(target);
    mixer.clipAction(clip).play();
    mixer.setTime(0.99);
    target.updateMatrixWorld(true);
    const b = findBones(target);
    const hand = b.handR!.getWorldPosition(new THREE.Vector3()).sub(b.upperArmR!.getWorldPosition(new THREE.Vector3()));
    // The arm pointed to -X at rest; a quarter turn about Y brings it to the front
    expect(hand.z).toBeCloseTo(50, 0);
    expect(Math.abs(hand.x)).toBeLessThan(1);
    expect(b.hips!.getWorldPosition(new THREE.Vector3()).y).toBeCloseTo(100, 0);
    expect(retargetClip(swingClip(source, 'Slash'), source, new THREE.Group())).toBeNull();
  });

  it('finds the moment an attack cuts', () => {
    const rig = humanoid(unreal);
    const [from, to] = strikeWindow(rig, swingClip(rig, 'Slash'), findBones(rig).handR);
    expect(from).toBeGreaterThan(0.33);
    expect(from).toBeLessThan(0.5);
    expect(to).toBeGreaterThan(0.55);
    expect(to).toBeLessThan(0.8);
  });

  it('drives a foreign model with the shared clips, holds a weapon and keeps extra turns from piling up', () => {
    const source = humanoid(unreal);
    const asset = prepareAsset('x', entry(), humanoid(mixamo, 100), [], { scene: source, clips: [swingClip(source, 'Sword_Slash')] });
    expect(asset.clips.attack).toHaveLength(1);
    expect(asset.clips.run).toBeUndefined();
    const actor = new GlbActor(asset, createActorMaterial().uniforms);
    const blade = new THREE.Object3D();
    expect(actor.hold('handR', blade)).toBe(true);
    actor.root.updateMatrixWorld(true);
    const forward = new THREE.Vector3(1, 0, 0).transformDirection(blade.matrixWorld);
    expect(forward.x).toBeCloseTo(1);
    expect(blade.getWorldScale(new THREE.Vector3()).x).toBeCloseTo(1);
    const head = actor.bones.neck!;
    const seen: number[] = [];
    for (let i = 0; i < 5; i++) {
      actor.play('upper', actor.clip('attack'), { at: 0.5 });
      actor.step(1 / 60);
      actor.turn('neck', new THREE.Vector3(0, 0, 1), 0.2);
      seen.push(head.quaternion.w);
    }
    expect(Math.max(...seen) - Math.min(...seen)).toBeLessThan(1e-6);
    actor.dispose();
  });

  it('accepts a model without any skeleton', () => {
    const scene = new THREE.Group();
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(1, 2, 1), new THREE.MeshStandardMaterial()));
    const actor = new GlbActor(prepareAsset('x', entry(), scene, [], null), createActorMaterial().uniforms);
    expect(actor.hold('handR', new THREE.Object3D())).toBe(false);
    expect(() => { actor.play('upper', actor.clip('idle')); actor.step(0.1); actor.steer(1); }).not.toThrow();
  });
});

describe('smooth motion', () => {
  const FRAME = 1 / 60;
  const UP = new THREE.Vector3(0, 1, 0);
  /** Every joint sways a little, so a frozen clip is easy to tell from a playing one. */
  const sway = (rig: THREE.Object3D, name: string, size = 0.1) => {
    const chest = findBones(rig).chest!;
    const turns = [0, size, 0].flatMap((a) => chest.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(UP, a)).toArray());
    return new THREE.AnimationClip(name, 1, [new THREE.QuaternionKeyframeTrack(`${chest.name}.quaternion`, [0, 0.5, 1], turns)]);
  };
  const asset = () => {
    const source = humanoid(unreal);
    const clips = [sway(source, 'Idle'), sway(source, 'Run', 0.2), swingClip(source, 'Attack_A'), swingClip(source, 'Attack_B')];
    return prepareAsset('hero', entry({ clips: { attack: ['Attack_A', 'Attack_B'] } }), humanoid(mixamo), [], { scene: source, clips });
  };

  it('melts a captured pose into the next move instead of jumping', () => {
    const jump = (capture: boolean) => {
      const a = new GlbActor(asset(), createActorMaterial().uniforms);
      const arm = a.bones.upperArmR!, last = new THREE.Quaternion();
      const frame = (at: number, rate = 14) => {
        a.play('upper', a.clip('attack'), { at });
        a.step(FRAME, rate);
        a.turn('neck', UP, 0.2);
        a.settle(FRAME);
        const moved = THREE.MathUtils.radToDeg(arm.quaternion.angleTo(last));
        last.copy(arm.quaternion);
        return moved;
      };
      for (let i = 0; i < 5; i++) frame(0.9);
      if (capture) a.capture(0.1, true);
      const steps = Array.from({ length: 12 }, () => frame(0.1));
      a.dispose();
      return steps;
    };
    expect(jump(false)[0]).toBeGreaterThan(80); // The same clip thrown back to its start
    const soft = jump(true);
    expect(Math.max(...soft)).toBeLessThan(30);
    expect(soft.reduce((x, y) => x + y)).toBeCloseTo(90, 0);
    expect(soft[11]).toBeLessThan(0.01);
  });

  it('measures a clip by how far it turns', () => {
    const rig = humanoid(unreal), clip = swingClip(rig, 'Slash'), rest = findBones(rig).upperArmR!.quaternion.clone();
    const motion = measureMotion(rig, clip);
    expect(findBones(rig).upperArmR!.quaternion.angleTo(rest)).toBeLessThan(1e-6);
    expect(motionAt(motion, 0.35)).toBeLessThan(15);
    expect(motionAt(motion, 1)).toBeGreaterThan(90);
    for (const at of [0.1, 0.45, 0.55, 0.9]) expect(atMotion(motion, motionAt(motion, at))).toBeCloseTo(at, 3);
    const c = { motion, strike: [0.4, 0.6] as [number, number] };
    expect([0, 0.5].map((r) => reachToClip(c, r, 30, 30))).toEqual([expect.closeTo(0.4, 2), expect.closeTo(0.5, 1)]);
    // This clip ends with its cut, so a part of the cut is kept back for the follow-through
    expect(reachToClip(c, 1, 30, 30)).toBeGreaterThan(0.55);
    expect(reachToClip(c, 1, 30, 30)).toBeLessThan(0.6);
    expect(reachToClip(c, 2, 30, 30)).toBeGreaterThan(0.6);
    expect(reachToClip(c, -1, 999, 30)).toBeCloseTo(0);
    expect(reachToClip(c, 2, 30, 999)).toBeCloseTo(1);
  });

  it('keeps the hero breathing on the title screen and glides between weapons', () => {
    const made = asset();
    const get = vi.spyOn(glbLibrary, 'get').mockImplementation((id) => (id === 'hero' ? made : null));
    const hero = new HeroModel();
    const p = {
      x: 480, y: 300, vx: 0, vy: 0, aimAngle: 0, weaponId: 'katana', attackState: 'idle', attackTimer: 0, attackDuration: 1, comboIndex: 0,
      dashTimer: 0, dashDirX: 1, dashDirY: 0, burrowState: 'none', burrowTimer: 0, hitFlash: 0, guaranteedCritTimer: 0, alive: true,
    } as unknown as PlayerState;
    const play = vi.spyOn(GlbActor.prototype, 'play');
    const q = new THREE.Quaternion(), last = new THREE.Quaternion();
    let chest: THREE.Object3D | undefined;
    const frame = (i: number) => {
      hero.update(p, i * FRAME, FRAME, true);
      chest ??= findBones(hero.root).chest;
      const moved = chest!.getWorldQuaternion(q).angleTo(last);
      last.copy(q);
      return moved;
    };
    for (let i = 0; i < 90; i++) frame(i);
    const calm = Array.from({ length: 60 }, (_, i) => frame(90 + i));
    expect(calm.filter((m) => m > 1e-4).length).toBeGreaterThan(50);
    expect(play.mock.calls.length).toBeGreaterThan(0);
    expect(play.mock.calls.every(([, , o]) => o?.at === undefined && (o?.speed ?? 1) > 0)).toBe(true);
    p.weaponId = 'daggers';
    const swap = Array.from({ length: 60 }, (_, i) => frame(150 + i));
    expect(Math.max(...swap)).toBeLessThan(0.35);
    play.mockRestore();
    get.mockRestore();
  });
});

describe('falling back to the sculpted figures', () => {
  const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;
  const lib = (files: Record<string, string>) => new GlbLibrary((n) => (n in files ? Promise.resolve(bytes(files[n])) : Promise.reject(new Error('404'))), true);

  it('answers null for a missing manifest, a missing file, a broken file and an unknown character', async () => {
    const quiet = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const list = JSON.stringify({ animations: 'gone.glb', characters: { a: { file: 'a.glb' }, b: { file: 'b.glb' } } });
    expect(await lib({}).load('hero')).toBeNull();
    expect(await lib({ 'manifest.json': '<html>' }).load('hero')).toBeNull();
    const some = lib({ 'manifest.json': list, 'b.glb': 'not a model' });
    expect(await Promise.all(['a', 'b', 'nobody'].map((id) => some.load(id)))).toEqual([null, null, null]);
    expect(some.get('a')).toBeNull();
    expect(await new GlbLibrary(undefined, false).load('hero')).toBeNull(); // Opened from disk
    quiet.mockRestore();
  });

  it('still sculpts exactly the enemies that have no model', () => {
    const all = enemyJobs().length;
    const rest = enemyJobs((id) => id in manifest.characters).length;
    expect(rest).toBeGreaterThan(0);
    expect(rest).toBeLessThan(all / 2);
  });
});
