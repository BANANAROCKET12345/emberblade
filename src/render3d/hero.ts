import * as THREE from 'three';
import { getWeaponDef } from '../data/weapons';
import { PALETTE, PlayerState, WeaponId } from '../types';
import { actorClock, ActorUniforms, ball, blade, createActorMaterial, cyl, gem, PartBuilder, Surface, torus } from './parts';
import { ActorAsset, atMotion, GlbActor, motionAt, reachToClip, glbLibrary } from './glbAssets';
import { Balance, Gait, smooth, swing, SwingPhase, wrapAngle } from './motion';
import { BRONZE, buildRig, rigJobs, DARK_IRON, glow, IRON, LEATHER, Rig, RigDef, SculptJob, STEEL } from './rig';
import { bladeOutline, lock, P3, Sculpt, sculpt, skirt } from './sculpt';
import { clamp, damp, lerp, lerpAngle, wx, wz } from './space';

// ---------------------------------------------------------------- Look

/** Hip height; the legs hang from here. */
const LEG_STRETCH = 1.1;
const HIP = 0.76 * LEG_STRETCH;
const COAT: Surface = { color: '#2b2427', rough: 0.72, kind: 'cloth' };
const COAT_DARK: Surface = { color: '#1c1719', rough: 0.8, kind: 'cloth' };
const CRIMSON: Surface = { color: '#9c1228', rough: 0.72, kind: 'cloth' };
const SKIN: Surface = { color: '#e2ab92', rough: 0.66, glow: 0.03, kind: 'skin' };
const HAIR: Surface = { color: '#929daf', rough: 0.46, kind: 'hair' };
const HAIR_SHADE: Surface = { color: '#5a6577', rough: 0.55, kind: 'hair' };
const HAIR_LIGHT: Surface = { color: '#c0cad6', rough: 0.38, kind: 'hair' };
const INK: Surface = { color: '#1a1214', rough: 0.7 };
/** Black lacquered steel; the gold lines carry the detail. */
const PLATE: Surface = { color: '#3f3d42', metal: 0.9, rough: 0.3 };
const GOLD: Surface = { color: '#d9a354', metal: 0.95, rough: 0.26 };

function heroWeapon(b: PartBuilder, id: WeaponId, side = 1): void {
  const lay: P3 = [Math.PI / 2, 0, 0];
  if (id === 'katana') {
    b.add(cyl(0.028, 0.032, 0.36, 14), INK, [0.47, -0.32, 0], [0, 0, Math.PI / 2]);
    for (let i = 0; i < 6; i++) b.add(torus(0.03, 0.008, Math.PI * 2, 12), CRIMSON, [0.33 + i * 0.055, -0.32, 0], [0, Math.PI / 2, 0]);
    b.add(ball(0.036, 14, 10), GOLD, [0.285, -0.32, 0]);
    b.add(cyl(0.085, 0.085, 0.022, 24), GOLD, [0.655, -0.32, 0], [0, 0, Math.PI / 2]);
    const spine: Array<[number, number, number]> = [[0, 0, 0.04], [0.5, -0.025, 0.04], [1.0, 0.005, 0.037], [1.32, 0.06, 0.028], [1.5, 0.11, 0.002]];
    b.add(blade(bladeOutline(spine), 0.018, 0.005), STEEL, [0.665, -0.32, 0], lay);
    b.add(blade(bladeOutline(spine.slice(0, 4).concat([[1.42, 0.078, 0.012]]).map(([x, y, w]) => [x, y - w * 0.9, 0.006])), 0.026, 0.003), glow(PALETTE.crimson, 4), [0.665, -0.32, 0], lay);
  } else if (id === 'daggers') {
    b.add(cyl(0.026, 0.03, 0.2, 14), INK, [0.42, -0.32, 0], [0, 0, Math.PI / 2]);
    b.add(torus(0.045, 0.013, Math.PI * 2, 20), GOLD, [0.275, -0.32, 0], lay);
    b.add(lock([[0.53, -0.32, -0.1], [0.55, -0.32, 0], [0.53, -0.32, 0.1]], 0.028, 0.022, [0, 1, 0], { root: 0.2, tip: 0.1, bulge: 0.5 }), GOLD);
    const spine: Array<[number, number, number]> = [[0, 0, 0.036], [0.2, -0.035 * side, 0.058], [0.48, -0.01 * side, 0.044], [0.76, 0.09 * side, 0.002]];
    b.add(blade(bladeOutline(spine), 0.018, 0.005), STEEL, [0.545, -0.32, 0], lay);
    b.add(blade(bladeOutline(spine.map(([x, y, w]) => [x * 0.82 + 0.03, y * 0.8, w * 0.12])), 0.03, 0.003), glow(PALETTE.volt, 4), [0.545, -0.32, 0], lay);
  } else {
    b.add(cyl(0.028, 0.032, 1.95, 14), INK, [0.6, -0.32, 0], [0, 0, Math.PI / 2]);
    for (const x of [-0.34, 0.2, 0.62, 1.36]) b.add(cyl(0.042, 0.042, 0.05, 16), GOLD, [x, -0.32, 0], [0, 0, Math.PI / 2]);
    const spine: Array<[number, number, number]> = [[-0.12, 0.16, 0.03], [0.03, 0, 0.12], [0.2, -0.34, 0.15], [0.2, -0.78, 0.1], [0.0, -1.2, 0.002]];
    b.add(blade(bladeOutline(spine, 26), 0.028, 0.008), IRON, [1.46, -0.32, 0], lay);
    b.add(blade(bladeOutline(spine.slice(1).map(([x, y, w]) => [x - w * 0.86, y, Math.max(0.002, w * 0.16)]), 26), 0.038, 0.004), glow(PALETTE.ember, 3.2), [1.46, -0.32, 0], lay);
    b.add(ball(0.075, 18, 14), GOLD, [1.48, -0.32, 0]);
    b.add(gem(0.04, 2), glow(PALETTE.ember, 3), [1.48, -0.255, 0]);
  }
}

const weaponCache = new Map<string, THREE.BufferGeometry>();

/** The weapon alone, with its grip at the origin, the blade along +X and the edge away from the wrist. */
export function weaponGeometry(id: WeaponId, side: 1 | -1): THREE.BufferGeometry {
  const key = `${id}${side}`;
  let geo = weaponCache.get(key);
  if (!geo) {
    const b = new PartBuilder();
    heroWeapon(b, id, side);
    geo = b.build().translate(id === 'daggers' ? -0.42 : -0.47, 0.32, 0).rotateX(Math.PI);
    weaponCache.set(key, geo);
  }
  return geo;
}

/** Skull shared by the skin mesh and by the code that places the face on it. */
function face(s: Sculpt): void {
  s.egg([-0.01, 0.15, 0], [0.19, 0.2, 0.185])
    .egg([0.06, 0.035, 0], [0.118, 0.095, 0.1], [0, 0, 0], 0.09)
    .egg([0.115, -0.028, 0], [0.042, 0.034, 0.034], [0, 0, 0], 0.075)
    .egg([0.186, 0.068, 0], [0.014, 0.02, 0.012], [0, 0, 0], 0.03)
    .both((q, m) => q.egg([-0.005, 0.09, 0.182 * m], [0.035, 0.05, 0.018], [0, 0, 0], 0.012))
    .limb([-0.02, 0.0, 0], [-0.03, -0.14, 0], 0.068, 0.074, 0.05);
}

function heroHead(b: PartBuilder, accent: string): void {
  b.add(sculpt(face, 0.017, 0.05), SKIN);
  const skull = new Sculpt(0.05);
  face(skull);

  for (const m of [1, -1]) {
    // Eyes: dark socket line, white, glowing iris, pupil and a highlight, laid on the skull
    const place = (y: number, z: number, lift: number) => {
      const { pos, normal } = skull.front(y, z * m);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), normal);
      const e = new THREE.Euler().setFromQuaternion(q);
      return {
        at: [pos[0] + normal.x * lift, pos[1] + normal.y * lift, pos[2] + normal.z * lift] as P3,
        rot: [e.x, e.y, e.z] as P3,
      };
    };
    const disc = (y: number, z: number, h: number, w: number, lift: number, s: Surface, depth = 0.008) => {
      const p = place(y, z, lift);
      b.add(ball(1, 18, 12), s, p.at, p.rot, [depth, h, w]);
    };
    disc(0.088, 0.079, 0.027, 0.036, 0.0, { color: '#b3a6a2', rough: 0.5 });
    disc(0.089, 0.077, 0.029, 0.0205, 0.004, { color: '#14080a', rough: 0.6 });
    disc(0.085, 0.077, 0.0235, 0.0165, 0.0065, glow(accent, 0.42));
    disc(0.091, 0.0765, 0.013, 0.0075, 0.0115, INK, 0.004);
    disc(0.099, 0.084, 0.0065, 0.0055, 0.0135, glow('#ffffff', 2.2), 0.004);
    const line = (pts: Array<[number, number]>, w: number, s: Surface) =>
      b.add(lock(pts.map(([y, z]) => place(y, z, 0.008).at), w, w * 0.7, [1, 0, 0.4 * m], { root: 0.4, tip: 0.1, bulge: 0.6 }), s);
    line([[0.098, 0.04], [0.113, 0.064], [0.115, 0.096], [0.106, 0.132]], 0.012, INK);
    line([[0.066, 0.058], [0.059, 0.08], [0.069, 0.112]], 0.0045, INK);
    line([[0.134, 0.034], [0.149, 0.07], [0.147, 0.118]], 0.0075, HAIR_SHADE);
  }
  for (const m of [1, -1]) {
    const { pos, normal } = skull.front(0.045, 0.108 * m);
    const e = new THREE.Euler().setFromQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 0, 0), normal));
    b.add(ball(1, 14, 10), { color: '#d07a66', rough: 0.7, kind: 'skin' }, [pos[0] - normal.x * 0.003, pos[1], pos[2] - normal.z * 0.003], [e.x, e.y, e.z], [0.0045, 0.013, 0.024]);
  }
  const mouth = skull.front(0.012, 0);
  b.add(lock([[mouth.pos[0] - 0.003, 0.012, -0.018], [mouth.pos[0] + 0.002, 0.011, 0], [mouth.pos[0] - 0.003, 0.0135, 0.02]], 0.0036, 0.004, [1, 0, 0], { root: 0.3, tip: 0.2, bulge: 0.5 }), { color: '#8a3a38', rough: 0.7 });

  // Hair: a rounded cap, then layered strands
  b.add(
    sculpt((s) => {
      s.egg([-0.035, 0.185, 0], [0.215, 0.205, 0.215])
        .egg([-0.1, 0.08, 0], [0.145, 0.16, 0.18], [0, 0, 0], 0.08)
        .carve([0.18, 0.025, 0], [0.17, 0.155, 0.15], [0, 0, 0], 0.03);
    }, 0.02),
    HAIR_SHADE,
  );
  // Silver roots melt into the weapon's colour at the tips
  const tips: Surface = { color: accent, rough: 0.4, glow: 0.55, kind: 'hair' };
  const strand = (pts: P3[], w: number, s: Surface = HAIR, up: P3 = [1, 0.6, 0]) => {
    b.add(lock(pts, w, w * 0.42, up, { seg: 11, radial: 8, shade: 0.6 }), s, [0, 0, 0], [0, 0, 0], 1, tips);
    // A finer strand rides on each wide one so the hair reads as layered
    if (w > 0.045) {
      const n = new THREE.Vector3(...up).normalize().multiplyScalar(w * 0.34);
      const fine = pts.map(([x, y, z], i): P3 => [x + n.x, y + n.y - i * 0.004, z + n.z + (i - 1) * w * 0.22]);
      b.add(lock(fine, w * 0.36, w * 0.2, up, { seg: 11, radial: 6, shade: 0.75 }), HAIR_LIGHT, [0, 0, 0], [0, 0, 0], 1, tips);
    }
  };
  // Fringe, parted to one side
  strand([[0.03, 0.375, 0.03], [0.16, 0.33, 0.055], [0.212, 0.235, 0.05], [0.205, 0.145, 0.018]], 0.052);
  strand([[0.03, 0.375, 0.02], [0.16, 0.33, -0.03], [0.21, 0.24, -0.045], [0.2, 0.15, -0.05]], 0.052);
  strand([[0.02, 0.37, 0.05], [0.13, 0.33, 0.125], [0.178, 0.24, 0.14], [0.168, 0.14, 0.125]], 0.054);
  strand([[0.02, 0.37, 0.0], [0.13, 0.33, -0.1], [0.178, 0.25, -0.128], [0.165, 0.15, -0.13]], 0.054);
  for (const m of [1, -1]) {
    strand([[0.0, 0.36, 0.09 * m], [0.08, 0.29, 0.19 * m], [0.115, 0.15, 0.2 * m], [0.115, -0.03, 0.165 * m]], 0.05, HAIR, [0.3, 0.3, m]);
    strand([[-0.04, 0.35, 0.1 * m], [-0.01, 0.26, 0.215 * m], [0.0, 0.1, 0.225 * m], [0.03, -0.07, 0.185 * m]], 0.058, HAIR, [0, 0.3, m]);
    strand([[-0.1, 0.34, 0.08 * m], [-0.12, 0.24, 0.205 * m], [-0.13, 0.08, 0.205 * m], [-0.1, -0.1, 0.18 * m]], 0.064, HAIR, [-0.4, 0.3, m]);
    strand([[-0.13, 0.35, 0.05 * m], [-0.23, 0.25, 0.12 * m], [-0.25, 0.08, 0.125 * m], [-0.24, -0.1, 0.13 * m]], 0.066, HAIR, [-1, 0.3, m * 0.6]);
    strand([[-0.02, 0.385, 0.02 * m], [-0.13, 0.38, 0.1 * m], [-0.23, 0.31, 0.16 * m], [-0.31, 0.24, 0.19 * m]], 0.05, HAIR, [-0.3, 1, 0.3 * m]);
  }
  strand([[-0.12, 0.36, 0], [-0.25, 0.27, 0], [-0.27, 0.08, 0], [-0.25, -0.12, 0.01]], 0.07, HAIR, [-1, 0.3, 0]);
  for (const m of [1, -1]) strand([[0.0, 0.33, 0.13 * m], [0.03, 0.2, 0.232 * m], [0.045, -0.02, 0.215 * m], [0.075, -0.235, 0.15 * m]], 0.034, HAIR, [0.1, 0.2, m]);
  strand([[0.0, 0.385, 0], [-0.13, 0.41, -0.01], [-0.25, 0.36, 0.01], [-0.34, 0.31, -0.02]], 0.05, HAIR, [-0.2, 1, 0]);
  strand([[-0.03, 0.385, 0], [-0.01, 0.42, 0.02], [0.05, 0.445, 0.05], [0.11, 0.42, 0.07]], 0.013);
  // Moon hairpin
  b.add(torus(0.036, 0.0085, Math.PI * 1.35, 26), GOLD, [0.075, 0.27, -0.205], [0.12, 0.35, 2.2]);
  b.add(gem(0.016, 1), glow(accent, 3), [0.082, 0.268, -0.21]);
  for (const [y, z] of [[0.215, -0.222], [0.185, -0.226]]) b.add(ball(0.0075, 10, 8), GOLD, [0.085, y, z]);
  // One dyed lock in the weapon's colour
  strand([[0.03, 0.372, 0.075], [0.125, 0.315, 0.165], [0.158, 0.2, 0.178], [0.15, 0.04, 0.15]], 0.024, { color: accent, rough: 0.45, glow: 0.7 }, [0.8, 0.4, 0.8]);
}

function heroTorso(b: PartBuilder, accent: string): void {
  b.add(
    sculpt((s) => {
      s.egg([0, 0.0, 0], [0.13, 0.1, 0.15])
        .egg([0, 0.14, 0], [0.108, 0.12, 0.122], [0, 0, 0], 0.08)
        .egg([0.005, 0.3, 0], [0.132, 0.13, 0.17], [0, 0, 0], 0.08)
        .limb([-0.01, 0.385, -0.16], [-0.01, 0.385, 0.16], 0.07, 0.07, 0.08)
        .limb([-0.01, 0.4, 0], [-0.02, 0.5, 0], 0.075, 0.07, 0.05);
    }, 0.024),
    COAT,
  );
  // Fitted breastplate with a soft centre ridge
  b.add(
    sculpt((s) => {
      s.egg([0.045, 0.3, 0], [0.118, 0.115, 0.15])
        .egg([0.05, 0.19, 0], [0.09, 0.075, 0.1], [0, 0, 0], 0.07)
        .limb([0.158, 0.36, 0], [0.135, 0.17, 0], 0.012, 0.01, 0.04)
        .carve([0.02, 0.45, 0], [0.13, 0.075, 0.09], [0, 0, 0], 0.03);
    }, 0.02),
    PLATE,
  );
  b.add(ball(0.03, 18, 14), glow(accent, 3), [0.165, 0.3, 0], [0, 0, 0], [0.6, 1.25, 1]);
  b.add(torus(0.034, 0.008, Math.PI * 2, 24), GOLD, [0.163, 0.3, 0], [0, Math.PI / 2, 0], [1, 1.25, 1]);
  // Gold filigree laid on the plate
  const chest = new Sculpt(0.05);
  chest.egg([0.045, 0.3, 0], [0.118, 0.115, 0.15]).egg([0.05, 0.19, 0], [0.09, 0.075, 0.1], [0, 0, 0], 0.07);
  const inlay = (pts: Array<[number, number]>, w: number) =>
    b.add(lock(pts.map(([y, z]) => { const { pos } = chest.front(y, z); return [pos[0] + 0.004, pos[1], pos[2]] as P3; }), w, 0.006, [1, 0, 0], { root: 0.5, tip: 0.15, bulge: 0.4, seg: 16 }), GOLD);
  for (const m of [1, -1]) {
    inlay([[0.335, 0.03 * m], [0.36, 0.07 * m], [0.345, 0.115 * m], [0.3, 0.128 * m]], 0.007);
    inlay([[0.265, 0.028 * m], [0.225, 0.06 * m], [0.235, 0.1 * m], [0.275, 0.115 * m]], 0.006);
    inlay([[0.245, 0.01 * m], [0.19, 0.022 * m], [0.145, 0.008 * m]], 0.0055);
  }
  // Belts and buckle
  b.add(torus(0.121, 0.019, Math.PI * 2, 40), LEATHER, [0, 0.095, 0], [Math.PI / 2, 0, 0], [0.98, 1.1, 1.5]);
  b.add(torus(0.128, 0.011, Math.PI * 2, 40), GOLD, [0, 0.055, 0], [Math.PI / 2, 0.12, 0], [1.02, 1.14, 1]);
  b.add(torus(0.03, 0.008, Math.PI * 2, 24), GOLD, [0.137, 0.095, 0], [0, Math.PI / 2, 0], [1.1, 1, 1]);
  b.add(gem(0.017, 2), glow(accent, 2.4), [0.139, 0.095, 0]);
  // Open coat skirt with a red lining and gold hem
  const cut: Array<[number, number]> = [[0.124, 0.1], [0.155, 0.0], [0.205, -0.17], [0.285, -0.44]];
  b.add(skirt(cut, { gap: 1.0, folds: 8, depth: 0.09, seg: 72 }), COAT, [0, 0, 0], [0, 0, 0], 1, GOLD);
  b.add(skirt(cut.map(([r, y]) => [r - 0.021, y - 0.002]), { gap: 1.03, folds: 8, depth: 0.09, seg: 72, thick: 0.006 }), CRIMSON);
  // Armoured hip plates over the coat
  for (const m of [1, -1])
    for (let i = 0; i < 2; i++) {
      const o = i * 0.075;
      const plate: P3[] = [[0.02 - o * 0.5, 0.07 - o, 0.14 * m], [0.03 - o * 0.5, -0.02 - o, (0.185 + o * 0.2) * m], [0.02 - o * 0.5, -0.12 - o, (0.215 + o * 0.25) * m]];
      b.add(lock(plate, 0.082, 0.013, [0, 0.2, m], { root: 0.8, tip: 0.05, bulge: 0.35, seg: 12, radial: 12 }), GOLD, [0, -0.007, -0.003 * m]);
      b.add(lock(plate, 0.074, 0.016, [0, 0.2, m], { root: 0.8, tip: 0.05, bulge: 0.35, seg: 12, radial: 12 }), PLATE);
    }
  // Standing collar with a gold edge
  b.add(skirt([[0.215, 0.62], [0.175, 0.54], [0.13, 0.46], [0.115, 0.4]].map(([q, y]) => [q, y] as [number, number]), { gap: 2.5, folds: 3, depth: 0, seg: 40, thick: 0.012 }), COAT);
  // Scarf: loose wraps with a knot
  b.add(
    sculpt((s) => {
      const wrap = (y: number, r: number, t: number, tilt: number) => {
        for (let i = 0; i < 14; i++) {
          const a = (i / 14) * Math.PI * 2, n = ((i + 1) / 14) * Math.PI * 2;
          const p = (q: number): P3 => [Math.cos(q) * r - 0.01, y - Math.cos(q) * tilt + Math.sin(q * 3) * 0.008, Math.sin(q) * r];
          s.limb(p(a), p(n), t, t, 0.02);
        }
      };
      wrap(0.44, 0.108, 0.038, 0.024);
      wrap(0.485, 0.092, 0.032, 0.012);
      s.egg([-0.125, 0.46, 0.07], [0.045, 0.05, 0.045], [0, 0, 0], 0.03);
    }, 0.02, 0.03),
    CRIMSON,
  );
}

function heroArm(b: PartBuilder, side: 1 | -1): void {
  b.add(sculpt((s) => s.limb([0, 0, 0], [0.155, -0.19, 0], 0.07, 0.054).limb([0.155, -0.19, 0], [0.3, -0.27, 0], 0.056, 0.05), 0.022, 0.03), COAT);
  // Flared gauntlet
  b.add(sculpt((s) => s.limb([0.185, -0.207, 0], [0.335, -0.29, 0], 0.07, 0.048).egg([0.155, -0.185, 0], [0.05, 0.05, 0.055], [0, 0, 0], 0.03), 0.02, 0.03), PLATE);
  b.add(torus(0.049, 0.01, Math.PI * 2, 24), GOLD, [0.335, -0.29, 0], [0, 1.07, 0], 1);
  // Gloved fist closed around the grip
  b.add(
    sculpt((s) => {
      s.egg([0.385, -0.312, 0], [0.056, 0.05, 0.05]);
      for (let i = 0; i < 4; i++) {
        const x = 0.365 + i * 0.026;
        s.path([[x, -0.285, 0.036], [x, -0.33, 0.052], [x, -0.366, 0.012]], [0.0165, 0.0165, 0.014], 0.008);
      }
      s.path([[0.36, -0.29, -0.035], [0.4, -0.27, -0.015], [0.43, -0.275, 0.018]], [0.02, 0.018, 0.015], 0.012);
    }, 0.014, 0.03),
    LEATHER,
  );
  // Leaf-shaped shoulder plates, each with a gold edge; heavier on the sword side
  const layers = side === 1 ? 4 : 2;
  for (let i = layers - 1; i >= 0; i--) {
    const o = i * 0.044;
    const grow = side === 1 ? 1 : 0.86;
    const plate: P3[] = [
      [0.0 + o * 0.45, 0.092 - o * 0.95, -0.055 * side],
      [0.004 + o * 0.5, 0.108 - o * 1.05, 0.03 * side],
      [0.01 + o * 0.6, 0.062 - o * 1.12, 0.1 * side],
      [0.016 + o * 0.7, -0.02 - o * 1.15, 0.137 * side],
    ];
    const w = (0.105 - i * 0.009) * grow;
    const face: P3 = [0.1, 1, 0.55 * side];
    b.add(lock(plate, w + 0.007, 0.01, face, { root: 0.6, tip: 0.04, bulge: 0.45, seg: 16, radial: 14 }), GOLD, [-0.0005, -0.006, -0.0035 * side]);
    b.add(lock(plate, w, 0.018, face, { root: 0.6, tip: 0.04, bulge: 0.45, seg: 16, radial: 14 }), PLATE);
  }
  b.add(sculpt((s) => s.egg([0, 0.0, 0], [0.078, 0.078, 0.075]), 0.022), COAT_DARK);
  // Gold line along the gauntlet
  b.add(lock([[0.155, -0.137, 0], [0.24, -0.18, 0], [0.335, -0.243, 0]], 0.012, 0.007, [0.5, 1, 0], { root: 0.3, tip: 0.2, bulge: 0.4 }), GOLD);
}

function heroLeg(b: PartBuilder): void {
  b.add(sculpt((s) => s.limb([0, 0.02, 0], [0.014, -0.34, 0], 0.08, 0.052).limb([0.014, -0.34, 0], [0, -0.5, 0], 0.052, 0.046), 0.024, 0.03), COAT_DARK);
  b.add(
    sculpt((s) => {
      s.path([[0.006, -0.38, 0], [-0.01, -0.49, 0], [0, -0.68, 0]], [0.056, 0.06, 0.041], 0.04)
        .limb([0.0, -0.722, 0], [0.12, -0.738, 0], 0.047, 0.034, 0.05)
        .egg([-0.02, -0.732, 0], [0.046, 0.04, 0.04], [0, 0, 0], 0.03);
    }, 0.02),
    LEATHER,
  );
  b.add(sculpt((s) => s.limb([-0.035, 0, 0], [0.13, 0, 0], 0.026, 0.022), 0.018), INK, [0, -0.762, 0], [0, 0, 0], [1, 0.8, 1.5]);
  b.add(torus(0.055, 0.009, Math.PI * 2, 28), GOLD, [0.005, -0.385, 0], [Math.PI / 2, 0, 0]);
  // Greave and knee as pointed plates with gold edges
  const greave: P3[] = [[0.045, -0.4, 0], [0.056, -0.5, 0], [0.043, -0.66, 0]];
  const knee: P3[] = [[0.05, -0.4, 0], [0.072, -0.35, 0], [0.066, -0.26, 0]];
  for (const [p, w] of [[greave, 0.047], [knee, 0.046]] as const) {
    b.add(lock(p, w + 0.006, 0.014, [1, 0, 0], { root: 0.6, tip: 0.06, radial: 12 }), GOLD, [-0.004, 0, 0]);
    b.add(lock(p, w, 0.02, [1, 0, 0], { root: 0.6, tip: 0.06, radial: 12 }), PLATE);
  }
}

function heroRig(weapon: WeaponId): RigDef {
  const accent = getWeaponDef(weapon).color;
  return {
    body: { at: [0, HIP, 0], make: (b) => heroTorso(b, accent) },
    head: { at: [0, 0.585, 0], make: (b) => heroHead(b, accent) },
    armR: { at: [0.0, 0.385, 0.2], share: 'hero/armR', make: (b) => heroArm(b, 1) },
    armL: { at: [0.0, 0.385, -0.2], share: 'hero/armL', make: (b) => heroArm(b, -1) },
    legR: { at: [0, 0.02, 0.08], share: 'hero/leg', make: heroLeg },
    legL: { at: [0, 0.02, -0.08], share: 'hero/leg', make: heroLeg },
    propR: { at: [0, 0, 0], parent: 'armR', make: (b) => heroWeapon(b, weapon) },
    ...(weapon === 'daggers' ? { propL: { at: [0, 0, 0] as P3, parent: 'armL' as const, make: (b: PartBuilder) => heroWeapon(b, weapon, -1) } } : {}),
  };
}

/** Sculpts the hero with every weapon, so switching on the title screen is instant. */
export const heroJobs = (): SculptJob[] =>
  (['katana', 'daggers', 'scythe'] as const).flatMap((id) => rigJobs(`hero-${id}`, heroRig(id)));

interface DrapeOptions {
  at: P3;
  length: number;
  /** Half width at the top and at the hem. */
  width: [number, number];
  /** Resting angle away from the body. */
  rest: number;
  /** How strongly wind and speed move it. */
  loose: number;
  phase: number;
  crest: boolean;
}

/** Cloth sheet that trails the hero: every row follows the one above it with a little delay. */
class Drape {
  readonly mesh: THREE.Mesh;
  /** Row and column positions; tight pairs at the borders keep the gold trim crisp. */
  private static readonly T = [0, 0.09, 0.18, 0.27, 0.36, 0.45, 0.54, 0.63, 0.72, 0.8, 0.88, 0.945, 0.95, 1];
  private static readonly U = [-1, -0.925, -0.92, -0.76, -0.6, -0.44, -0.28, -0.12, 0.04, 0.2, 0.36, 0.52, 0.68, 0.82, 0.92, 0.925, 1];
  private static readonly ROWS = Drape.T.length - 1;
  private static readonly COLS = Drape.U.length - 1;
  private readonly swing = new Float32Array(Drape.ROWS + 1);
  private readonly sway = new Float32Array(Drape.ROWS + 1);
  private readonly geo = new THREE.BufferGeometry();
  private gust = 0;

  constructor(material: THREE.Material, private readonly o: DrapeOptions) {
    const { ROWS, COLS } = Drape;
    const n = (ROWS + 1) * (COLS + 1);
    const col = new Float32Array(n * 3);
    const mre = new Float32Array(n * 4);
    const cloth = new Float32Array(n * 2);
    const idx: number[] = [];
    const red = new THREE.Color('#a3142b');
    const deep = new THREE.Color('#4d0a16');
    const trim = new THREE.Color('#d9a354');
    const c = new THREE.Color();
    for (let i = 0; i <= ROWS; i++)
      for (let j = 0; j <= COLS; j++) {
        const o = i * (COLS + 1) + j;
        const edge = Drape.T[i] >= 0.95 || Math.abs(Drape.U[j]) >= 0.925;
        c.copy(red).lerp(deep, Drape.T[i] ** 1.4 * 0.8);
        if (edge) c.copy(trim);
        col.set([c.r, c.g, c.b], o * 3);
        mre.set([edge ? 0.9 : 0, edge ? 0.32 : 0.62, 0.02, edge ? 0 : 2], o * 4);
        cloth.set(this.o.crest ? [Drape.U[j], Drape.T[i]] : [9, 9], o * 2);
        if (i < ROWS && j < COLS) idx.push(o, o + COLS + 1, o + 1, o + 1, o + COLS + 1, o + COLS + 2);
      }
    this.geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.geo.setAttribute('aMre', new THREE.BufferAttribute(mre, 4));
    this.geo.setAttribute('aCloth', new THREE.BufferAttribute(cloth, 2));
    this.geo.setIndex(idx);
    this.mesh = new THREE.Mesh(this.geo, material);
    this.mesh.position.set(...this.o.at);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.swing.fill(this.o.rest);
    this.shape(0, 0);
  }

  update(time: number, dt: number, lift: number, turn: number): void {
    this.gust += dt * lift * 5; // Accumulated, so a change of speed never jumps the wave
    const { ROWS } = Drape;
    this.swing[0] = lerp(this.swing[0], this.o.rest + lift * 0.8 * this.o.loose, damp(16, dt));
    this.sway[0] = lerp(this.sway[0], clamp(-turn * 0.1, -0.9, 0.9), damp(12, dt));
    for (let i = 1; i <= ROWS; i++) {
      this.swing[i] = lerp(this.swing[i], this.swing[i - 1], damp(34, dt));
      this.sway[i] = lerp(this.sway[i], this.sway[i - 1], damp(30, dt));
    }
    this.shape(time, lift);
  }

  private shape(time: number, lift: number): void {
    const { ROWS, COLS } = Drape;
    const pos = this.geo.attributes.position as THREE.BufferAttribute;
    const { length, width, loose, phase, crest } = this.o;
    let x = 0, y = 0, z = 0;
    for (let i = 0; i <= ROWS; i++) {
      const t = Drape.T[i];
      const seg = i ? (t - Drape.T[i - 1]) * length : 0;
      const a = this.swing[i] - t * 0.12 + Math.sin(time * 2.4 + phase + this.gust - i * 0.55) * (0.05 + lift * 0.13) * loose * t;
      if (i) {
        x -= Math.sin(a) * seg;
        y -= Math.cos(a) * seg;
        z += (Math.sin(this.sway[i]) + Math.sin(time * 1.7 + phase * 2 - i * 0.5) * (loose - 1) * 0.35 * t) * seg;
      }
      const half = lerp(width[0], width[1], t ** 0.8);
      for (let j = 0; j <= COLS; j++) {
        const u = Drape.U[j];
        const fold = Math.cos(u * 10.5 + Math.sin(time * 1.3) * 0.3) * 0.028 * t * (crest ? 1 : 0.35);
        const wrap = crest ? u * u * lerp(0.075, 0.13, t) : 0;
        // Swallow-tail cut: long corners, short centre
        const tail = crest ? t * t * t * (Math.abs(u) ** 1.5 * 0.13 - 0.02) : t * t * t * u * 0.07;
        pos.setXYZ(i * (COLS + 1) + j, x + wrap + fold, y - tail - (1 - t) * u * u * 0.03, z + u * half);
      }
    }
    pos.needsUpdate = true;
    this.geo.computeVertexNormals();
  }

  dispose(): void {
    this.geo.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(0, 0, 1);
const INFUSE = new THREE.Color();
const NECK = new THREE.Vector3();

interface Portrait { clip: string; at: number; /** Rolls the weapon in the fist so its blade faces the lens. */ roll?: number; /** Which way the hero stands; a quarter turn faces the lens. */ yaw?: number }
/** Title stances: one frame of a clip, worn over the breathing idle. */
export const PORTRAITS: Record<WeaponId, Portrait> = {
  katana: { clip: 'Idle_Shield', at: 0.2, yaw: 1.4 },
  daggers: { clip: 'Attack_C', at: 0.3 },
  scythe: { clip: 'Attack_Heavy', at: 0.2, roll: -1.79 },
};

export class HeroModel {
  readonly root = new THREE.Group();
  private readonly uniforms: ActorUniforms;
  private readonly material: THREE.MeshStandardMaterial;
  private rig!: Rig;
  private weapon: WeaponId | null = null;
  private yaw = -Math.PI / 2;
  private phase = 0;
  private capeLift = 0;
  /** Runs from 1 to 0 after a weapon change and spins the hero on the title screen. */
  private flourish = 0;
  private readonly drapes: Drape[];
  /** The rigged model; null while the sculpted figure stands in for it. */
  private actor: GlbActor | null = null;
  private readonly arms: THREE.Mesh[] = [];
  /** Hangs the cape from the model's neck without inheriting the bone's twist. */
  private readonly capeMount = new THREE.Group();
  private deadFor = 0;
  private readonly gait = new Gait({ start: 32, stop: 16, full: 165 });
  private readonly balance = new Balance();
  /** Last frame's combo step and phase, or -1; tells a new swing from the same one going on. */
  private stage = -1;
  private wasDashing = false;
  private wasAlive = true;
  private wasHurt = false;
  private dash = 0;
  private twist = 0;
  private offHand = 0;
  private whirl = 0;
  private roll = 0;
  private readonly cloth: THREE.Material;
  /** Colour the weapon burns in; null keeps its own. */
  element: string | null = null;
  /** Turns per second of the body while a Bloodmoon art spins it. */
  spin = 0;
  /** Colour of a see-through double. */
  ghost: string = PALETTE.volt;

  /** `echo` builds the see-through double left behind by a dash. */
  constructor(private readonly echo = false) {
    const { material, uniforms } = createActorMaterial(echo ? PALETTE.volt : '#98b0ca');
    this.material = material;
    this.uniforms = uniforms;
    this.cloth = createActorMaterial('#8fa3b8', { cloth: true, uniforms }).material;
    this.drapes = [
      new Drape(this.cloth, { at: [-0.075, 0.44, 0], length: 0.98, width: [0.15, 0.36], rest: 0.36, loose: 1, phase: 0, crest: true }),
      // Two loose scarf ends that stream behind the shoulders
      new Drape(this.cloth, { at: [-0.125, 0.475, 0.075], length: 0.92, width: [0.03, 0.062], rest: 0.72, loose: 1.7, phase: 1.3, crest: false }),
      new Drape(this.cloth, { at: [-0.125, 0.455, 0.04], length: 0.7, width: [0.028, 0.056], rest: 0.95, loose: 1.8, phase: 3.4, crest: false }),
    ];
  }

  setWeapon(id: WeaponId): void {
    const asset = glbLibrary.get('hero');
    if (this.weapon === id && (this.actor || !asset)) return;
    this.weapon = id;
    this.flourish = 1;
    this.actor?.capture(0.11);
    if (asset) {
      this.armModel(asset, id);
      return;
    }
    this.root.clear();
    this.rig = buildRig(`hero-${id}`, heroRig(id), this.material, this.root);
    this.rig.head!.scale.setScalar(0.82);
    this.rig.legR!.scale.y = this.rig.legL!.scale.y = LEG_STRETCH;
    this.drapes.forEach((d) => this.rig.body.add(d.mesh));
  }

  private armModel(asset: ActorAsset, id: WeaponId): void {
    if (!this.actor) {
      this.root.clear();
      this.actor = new GlbActor(asset, this.uniforms);
      this.uniforms.uFill.value = 0.2;
      this.root.add(this.actor.root);
      if (asset.entry.cape ?? !asset.hasCape) {
        this.root.add(this.capeMount);
        this.drapes.forEach((d) => this.capeMount.add(d.mesh));
      }
      for (const side of ['handR', 'handL'] as const) {
        const mesh = new THREE.Mesh(weaponGeometry('katana', 1), this.material);
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.frustumCulled = false;
        if (!this.actor.hold(side, mesh) && side === 'handR') {
          // No hand bone to be found: carry the weapon at the hip instead of losing it
          mesh.position.set(0.1, this.actor.height * 0.5, 0.35);
          this.actor.root.add(mesh);
        }
        this.arms.push(mesh);
      }
    }
    this.arms[0].geometry = weaponGeometry(id, 1);
    this.arms[1].geometry = weaponGeometry(id, -1);
    this.arms[1].visible = id === 'daggers';
  }

  /** Chooses clips for the rigged model and layers the small touches on top. */
  private drive(a: GlbActor, p: PlayerState, time: number, dt: number, title: boolean): void {
    const attacking = p.attackState !== 'idle';
    const dashing = p.dashTimer > 0 && !attacking;
    const t = clamp(p.attackTimer / Math.max(0.001, p.attackDuration), 0, 1);
    this.deadFor = p.alive ? 0 : this.deadFor + dt;
    const hurt = p.hitFlash > 0 && a.has('hit') && !attacking && !dashing;
    const spinning = attacking && p.weaponId === 'scythe' && p.comboIndex === 2 && p.attackState === 'active';

    // A move that starts inherits the pose it interrupts
    const stage = attacking ? p.comboIndex * 3 + ['windup', 'active', 'recover'].indexOf(p.attackState) : -1;
    const sameSwing = this.stage >= 0 && Math.floor(stage / 3) === Math.floor(this.stage / 3) && stage >= this.stage;
    if (attacking && !sameSwing && (this.stage >= 0 || this.dash > 0)) a.capture(0.075, true);
    else if (dashing && !this.wasDashing) a.capture(0.1, true);
    else if (!dashing && this.wasDashing) a.capture(0.1);
    else if (p.alive !== this.wasAlive) a.capture(0.11);
    else if (hurt && !this.wasHurt) a.capture(0.08);
    [this.stage, this.wasDashing, this.wasAlive, this.wasHurt] = [stage, dashing, p.alive, hurt];

    const still = title || dashing || !p.alive;
    this.gait.update(still ? 0 : p.vx, still ? 0 : p.vy, this.yaw, dt);
    const g = this.gait;
    const idle = (title && a.asset.named('Idle')) || a.clip('idle');
    const run = a.clip('run') ?? idle;
    let rate = 11;
    for (const part of ['lower', 'upper'] as const) {
      a.play(part, idle, { speed: title ? 0.85 : 1 });
      a.play(part, run, { speed: g.pace, weight: g.blend });
    }

    let twist = 0;
    if (attacking) {
      const count = a.asset.clips.attack?.length ?? 0;
      const clip = a.clip('attack', p.comboIndex);
      const cut = swing(p.attackState as SwingPhase, t);
      if (clip) {
        const at = reachToClip(clip, cut.reach, 70, 60);
        // The guard comes back up while the blade coasts, so the body never stands frozen
        const hold = p.attackState === 'recover' ? 1 - 0.5 * smooth(t) : 1;
        a.play('upper', clip, { at, weight: hold });
        a.play('lower', clip, { at, weight: hold * (1 - g.blend) });
        rate = p.attackState === 'recover' ? 14 : 21;
      }
      // Extra body turn: a little to sell the clip, a lot when the model has no swing of its own
      twist = cut.twist * (p.comboIndex === 1 ? -1 : 1) * (!clip ? 1 : count < 3 && p.comboIndex ? 0.5 : 0.22);
    } else if (hurt) {
      a.play('upper', a.clip('hit'), { at: 1 - clamp(p.hitFlash / 0.22, 0, 1), weight: 0.85 });
      rate = 18;
    }
    // The dash pose eases off after the burst instead of ending with it
    this.dash = dashing ? 1 : attacking ? 0 : Math.max(0, this.dash - dt / 0.13);
    if (this.dash > 0) {
      const clip = a.clip('dash');
      const done = dashing ? 1 - clamp(p.dashTimer / 0.17, 0, 1) : 1;
      const at = clip && atMotion(clip.motion, lerp(motionAt(clip.motion, 0.18), motionAt(clip.motion, 0.48), done)) + (dashing ? 0 : (1 - this.dash) * 0.1);
      for (const part of ['lower', 'upper'] as const) a.play(part, clip, { at, weight: smooth(this.dash) });
      rate = dashing ? 21 : 13;
    }
    if (!p.alive) {
      const clip = a.clip('death');
      for (const part of ['lower', 'upper'] as const) a.play(part, clip, { at: clip ? (this.deadFor * 1.5) / clip.duration : 0 });
      rate = 14;
    }
    a.step(dt, rate);

    const portrait = PORTRAITS[p.weaponId];
    a.wear(title ? (a.asset.named(portrait.clip) ?? null) : null, portrait.at, idle, title ? 6 : 14, dt);
    this.roll = lerp(this.roll, title ? (portrait.roll ?? 0) : 0, damp(title ? 7 : 20, dt));
    this.arms[0].rotation.x = this.roll;
    // In the portrait a new weapon grows into the hand while the hero turns
    const drawn = title ? smooth(clamp((1 - this.flourish) * 3.2, 0.001, 1)) : 1;
    this.arms.forEach((m) => m.scale.setScalar(drawn));
    a.steer(g.steer);
    if (title) a.turn('neck', SIDE, 0.1 + Math.sin(time * 1.5) * 0.015);
    this.twist = lerp(this.twist, twist, damp(26, dt));
    a.turn('spine', UP, this.twist * 0.7);
    if (!a.has('attack')) a.turn('upperArmR', UP, this.twist * 1.3);
    // The off hand crosses over with the second dagger, shared between shoulder and elbow
    this.offHand = lerp(this.offHand, attacking && p.weaponId === 'daggers' ? clamp(-twist * 3, -0.62, 0.62) : 0, damp(20, dt));
    a.turn('upperArmL', UP, this.offHand);
    a.turn('lowerArmL', UP, this.offHand * 0.45);
    a.settle(dt);

    // An interrupted whirl turns back by the short way
    if (this.spin) this.whirl += this.spin * Math.PI * 2 * dt;
    else this.whirl = spinning ? swing('active', t).reach * Math.PI * 2 : lerp(wrapAngle(this.whirl), 0, damp(16, dt));
    const tilt = this.dash * (a.has('dash') ? -0.16 : -0.6) + (a.has('run') ? 0 : -0.14 * g.blend) + (a.has('death') || p.alive ? 0 : 1.45);
    this.balance.update(still ? 0 : p.vx, still ? 0 : p.vy, this.yaw, dt, tilt, dashing ? 24 : 13);
    a.root.rotation.set(this.balance.bank, this.whirl, this.balance.lean);

    if (!a.locate('neck', NECK) && !a.locate('chest', NECK)) NECK.set(0, a.height * 0.84, 0);
    this.capeMount.position.set(NECK.x + 0.005, NECK.y - 0.5, NECK.z).applyEuler(a.root.rotation);
    this.capeMount.rotation.y = this.whirl;
  }

  update(p: PlayerState, time: number, dt: number, title: boolean): void {
    this.setWeapon(p.weaponId);
    const speed = title ? 0 : Math.hypot(p.vx, p.vy);
    const dashing = p.dashTimer > 0;
    this.phase += dt * clamp(speed / 22, 0, 16);

    this.root.position.set(wx(p.x), 0, wz(p.y));
    // The body leads with the aim while attacking and with movement otherwise
    const attacking = p.attackState !== 'idle';
    const target = title ? (PORTRAITS[p.weaponId].yaw ?? 1.2) : dashing ? Math.atan2(p.dashDirY, p.dashDirX) : p.aimAngle;
    const before = this.yaw;
    this.yaw = lerpAngle(this.yaw, target, damp(attacking ? 28 : 16, dt));
    this.flourish = title ? Math.max(0, this.flourish - dt * 1.35) : 0;
    const spin = smooth(this.flourish);
    this.root.rotation.set(0, -this.yaw + spin * Math.PI * 2, 0);

    let sink = 0;
    if (p.burrowState === 'diving') sink = clamp(p.burrowTimer / 0.15, 0, 1);
    else if (p.burrowState === 'underground') sink = 1;
    else if (p.burrowState === 'erupting') sink = -Math.sin(clamp(p.burrowTimer / 0.14, 0, 1) * Math.PI) * 0.5;
    this.root.position.y = -sink * 1.7;
    this.root.visible = sink < 0.98;

    actorClock.value = time;
    if (this.actor) this.drive(this.actor, p, time, dt, title);
    else this.poseRig(p, time, title, speed, dashing);

    const lift = clamp(speed / 380, 0, 1.4) + (dashing ? 0.5 : 0);
    this.capeLift = lerp(this.capeLift, lift, damp(9, dt));
    const turned = Math.atan2(Math.sin(this.yaw - before), Math.cos(this.yaw - before));
    // A steady breeze moves the cloth in the portrait
    const breeze = title ? 0.34 + Math.sin(time * 0.9) * 0.12 + Math.sin(time * 2.3) * 0.05 + spin * 0.8 : 0;
    for (const d of this.drapes) d.update(time, dt, this.capeLift + breeze, dt > 0 ? clamp(turned / dt, -14, 14) : 0);

    this.uniforms.uFlash.value = clamp(p.hitFlash / 0.22, 0, 1) * 0.75;
    const infuse = this.uniforms.uInfuse.value;
    if (this.element) {
      INFUSE.set(this.element);
      // Jumps to the first colour, then glides between elements
      const k = infuse.w < 0.01 ? 1 : damp(6, dt);
      infuse.set(lerp(infuse.x, INFUSE.r, k), lerp(infuse.y, INFUSE.g, k), lerp(infuse.z, INFUSE.b, k), infuse.w);
    }
    infuse.w = lerp(infuse.w, this.element ? 0.92 : 0, damp(6, dt));
    this.uniforms.uGlow.value = p.guaranteedCritTimer > 0 ? 2.1 + Math.sin(time * 14) * 0.6 : 1 + spin * 1.6;
    if (this.echo) {
      this.uniforms.uDissolve.value = 0.42 + Math.sin(time * 23) * 0.03;
      this.uniforms.uGlow.value = 2.6;
      this.uniforms.uFlashColor.value.set(this.ghost);
      this.uniforms.uFlash.value = 0.55;
      return;
    }
    this.uniforms.uDissolve.value = p.alive ? 0 : clamp(this.uniforms.uDissolve.value + dt * 0.8, 0.05, 1);
  }

  /** Moves the sculpted figure, which has rigid limbs instead of a skeleton. */
  private poseRig(p: PlayerState, time: number, title: boolean, speed: number, dashing: boolean): void {
    const r = this.rig;
    const swing = Math.sin(this.phase);
    const moving = clamp(speed / 180, 0, 1);
    r.legR!.rotation.z = swing * 0.8 * moving;
    r.legL!.rotation.z = -swing * 0.8 * moving;
    r.body.position.y = HIP + Math.abs(Math.cos(this.phase)) * 0.05 * moving + Math.sin(time * 2.1) * 0.012;
    r.body.rotation.set(0, 0, dashing ? -0.75 : -0.16 * moving);
    r.head!.rotation.y = Math.sin(time * 0.7) * 0.08 - (title ? 0.12 : 0);

    this.poseArms(p, r, swing * moving);
    if (title) this.portrait(p.weaponId, r, time);
  }

  /** Title stance: weight on one leg, chest turned, weapon presented beside the hero. */
  private portrait(weapon: WeaponId, r: Rig, time: number): void {
    const breath = Math.sin(time * 1.6) * 0.02;
    r.body.rotation.set(0.05, -0.22, 0.03);
    r.head!.rotation.set(-0.04, 0.12 + Math.sin(time * 0.7) * 0.06, 0.03);
    r.legR!.rotation.set(-0.13, -0.4, 0.04);
    r.legL!.rotation.set(0.12, 0.15, 0.12);
    r.armL!.rotation.set(0.35, 0.95, -0.42 + breath);
    if (weapon === 'scythe') r.armR!.rotation.set(0, -0.6, 0.8 + breath);
    else if (weapon === 'katana') r.armR!.rotation.set(0, -0.78, 0.98 + breath);
    else {
      r.armR!.rotation.set(0, -0.7, 0.75 + breath);
      r.armL!.rotation.set(0, 0.75, -0.3 - breath);
    }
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
    this.actor?.dispose();
    this.material.dispose();
    this.cloth.dispose();
    this.drapes.forEach((d) => d.dispose());
  }
}

