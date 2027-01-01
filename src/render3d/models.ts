import * as THREE from 'three';
import { GlbActor, glbLibrary, reachToClip } from './glbAssets';
import { Balance, Gait, smooth, swing } from './motion';
import { getBossDef, getEnemyDef } from '../data/enemies';
import { EnemyArchetypeId, EnemyInstance, KillStyle, PALETTE } from '../types';
import { KILL_LOOKS } from './killFx';
import { ActorUniforms, actorUniforms, ball, blade, cone, createActorMaterial, cyl, facet, gem, lathe, PartBuilder, Surface, torus } from './parts';
import { BRONZE, buildRig, DARK_IRON, glow, IRON, LEATHER, Rig, RigDef, rigJobs, SculptJob, STEEL } from './rig';
import { bladeOutline, lock, P3, Sculpt, sculpt, skirt } from './sculpt';
import { clamp, damp, lerp, lerpAngle, wx, wz, HALF_D, HALF_W } from './space';

// ---------------------------------------------------------------- Shared pieces

const GOLD: Surface = { color: '#d9a354', metal: 0.95, rough: 0.28 };
const LACQUER: Surface = { color: '#77727b', metal: 0.72, rough: 0.34 };
const IVORY: Surface = { color: '#cdbfa6', rough: 0.55 };
const IVORY_DARK: Surface = { color: '#8d7f69', rough: 0.65 };
const VOID: Surface = { color: '#0d0809', rough: 1 };

const FLAT: P3 = [Math.PI / 2, 0, 0];
const SEAT: P3 = [0, 0, 0];

/** Pointed armour leaf with a contrasting edge. */
function leaf(b: PartBuilder, pts: P3[], w: number, face: P3, s: Surface = LACQUER, edge: Surface = GOLD, rim = 0.01): void {
  const opt = { root: 0.65, tip: 0.05, bulge: 0.4, seg: 10, radial: 10 };
  const n = new THREE.Vector3(...face).normalize().multiplyScalar(-0.006);
  b.add(lock(pts, w + rim, 0.012, face, opt), edge, [n.x, n.y, n.z]);
  b.add(lock(pts, w, 0.022, face, opt), s);
}

const horn = (b: PartBuilder, pts: P3[], r: number, s: Surface = IVORY): void => {
  b.add(lock(pts, r, r * 0.9, [0.3, 1, 0.2], { root: 1, bulge: 0.02, seg: 12, radial: 10 }), s);
};

/** Overlapping shoulder leaves on one side. */
function pauldron(b: PartBuilder, at: P3, side: number, size: number, count: number, s: Surface = LACQUER, edge: Surface = GOLD): void {
  for (let i = count - 1; i >= 0; i--) {
    const o = i * 0.42;
    const p = ([x, y, z]: P3): P3 => [at[0] + x * size, at[1] + (y - o * 0.95) * size, at[2] + z * side * size];
    leaf(b, [p([0, 0.72, -0.6]), p([0.02, 0.9, 0.25]), p([0.05, 0.5, 0.95]), p([0.08, -0.25, 1.3])], (0.95 - i * 0.08) * size, [0.05, 1, 0.55 * side], s, edge, size * 0.09);
  }
}

/** Armoured leg with calf, knee plate and shaped foot. */
const strongLeg = (s: Surface, armour: Surface, h: number, w: number, edge: Surface = GOLD) => (b: PartBuilder): void => {
  b.add(
    sculpt((q) => {
      q.path([[0, 0, 0], [w * 0.25, -h * 0.45, 0], [-w * 0.1, -h * 0.62, 0], [0, -h * 0.9, 0]], [w * 1.05, w * 0.72, w * 0.8, w * 0.55], w * 0.5)
        .limb([-w * 0.2, -h, 0], [w * 1.25, -h - w * 0.1, 0], w * 0.6, w * 0.48, w * 0.5);
    }, Math.max(0.026, w * 0.28)),
    s,
  );
  leaf(b, [[w * 0.62, -h * 0.55, 0], [w * 0.85, -h * 0.68, 0], [w * 0.6, -h * 0.92, 0]], w * 0.62, [1, 0, 0], armour, edge, w * 0.09);
  leaf(b, [[w * 0.8, -h * 0.55, 0], [w * 1.1, -h * 0.44, 0], [w * 0.95, -h * 0.28, 0]], w * 0.6, [1, 0, 0], armour, edge, w * 0.09);
};

const boneLeg = (b: PartBuilder): void => {
  b.add(
    sculpt((q) => {
      q.path([[0, 0, 0], [0.03, -0.24, 0], [0, -0.48, 0]], [0.045, 0.034, 0.028], 0.03)
        .egg([0.035, -0.25, 0], [0.05, 0.05, 0.048])
        .limb([-0.02, -0.52, 0], [0.12, -0.54, 0], 0.036, 0.026, 0.03);
    }, 0.024),
    IVORY,
  );
};

/** Limb with a bent elbow that ends in a fist around [hand]. */
const arm = (b: PartBuilder, elbow: P3, hand: P3, r: number, s: Surface, glove: Surface): void => {
  b.add(sculpt((q) => q.path([[0, 0, 0], elbow, hand], [r, r * 0.8, r * 0.7], r * 0.4), Math.max(0.022, r * 0.3)), s);
  b.add(sculpt((q) => q.limb([(elbow[0] + hand[0]) / 2, (elbow[1] + hand[1]) / 2, 0], hand, r * 1.12, r * 0.8).egg(hand, [r * 1.05, r, r * 1.05], [0, 0, 0], r * 0.3), Math.max(0.022, r * 0.3)), glove);
};

const edgeOf = (spine: Array<[number, number, number]>, side: number, w: number): Array<[number, number, number]> =>
  spine.map(([x, y, h], i) => [x * 0.97, y + h * 0.88 * side, i === spine.length - 1 ? 0.002 : w]);

// ---------------------------------------------------------------- Enemies

const ENEMY_RIGS: Record<EnemyArchetypeId, RigDef> = {
  thrall: {
    body: { at: [0, 0.6, 0], make: (b) => {
      b.add(sculpt((s) => {
        s.path([[-0.06, 0.0, 0], [-0.08, 0.18, 0], [-0.05, 0.36, 0], [0, 0.46, 0]], [0.045, 0.036, 0.036, 0.034], 0.02)
          .egg([-0.01, 0, 0], [0.085, 0.06, 0.13])
          .limb([-0.02, 0.38, -0.2], [-0.02, 0.38, 0.2], 0.034, 0.034, 0.03)
          .limb([0.125, 0.36, 0], [0.11, 0.17, 0], 0.024, 0.016);
      }, 0.024), IVORY);
      for (let i = 0; i < 4; i++) {
        const y = 0.34 - i * 0.063, w = 0.165 - i * 0.012;
        for (const m of [1, -1]) b.add(lock([[-0.07, y + 0.02, 0.02 * m], [-0.03, y + 0.01, w * m], [0.08, y - 0.02, w * 0.85 * m], [0.13, y - 0.015, 0.02 * m]], 0.02, 0.014, [0, 1, 0], { root: 0.9, tip: 0.5, bulge: 0.4, radial: 6 }), IVORY);
      }
      b.add(gem(0.07, 2), glow(PALETTE.ember, 4), [0.03, 0.24, 0], SEAT, [0.8, 1.2, 0.8]);
      b.add(skirt([[0.1, 0.05], [0.14, -0.04], [0.18, -0.2], [0.2, -0.34]], { gap: 0.9, folds: 6, depth: 0.16, ragged: 0.07, seg: 36 }), { color: '#4a1a1c', rough: 0.9 });
      b.add(torus(0.115, 0.02, Math.PI * 2, 24), LEATHER, [0, 0.04, 0], FLAT, [1, 1.2, 1.4]);
      pauldron(b, [0, 0.37, 0.2], 1, 0.115, 2, IRON, BRONZE);
    } },
    head: { at: [0.02, 0.52, 0], make: (b) => {
      b.add(sculpt((s) => {
        s.egg([-0.02, 0.11, 0], [0.165, 0.15, 0.145]).egg([0.085, 0.0, 0], [0.075, 0.06, 0.08], SEAT, 0.05)
          .both((q, m) => q.egg([0.1, 0.045, 0.085 * m], [0.045, 0.025, 0.03], SEAT, 0.03))
          .both((q, m) => q.carve([0.145, 0.095, 0.06 * m], [0.06, 0.042, 0.04]))
          .carve([0.175, 0.035, 0], [0.03, 0.026, 0.014]);
      }, 0.018), IVORY);
      b.add(sculpt((s) => s.path([[0.0, -0.02, 0.085], [0.11, -0.075, 0.05], [0.125, -0.08, 0], [0.11, -0.075, -0.05], [0, -0.02, -0.085]], [0.02, 0.024, 0.026, 0.024, 0.02], 0.02), 0.018), IVORY_DARK);
      for (const z of [0.058, -0.058]) b.add(ball(0.024, 12, 10), glow(PALETTE.ember, 6), [0.115, 0.095, z]);
      // Broken circlet with a crest
      b.add(torus(0.155, 0.014, Math.PI * 2, 28), BRONZE, [-0.02, 0.165, 0], [Math.PI / 2, 0.12, 0], [1.03, 0.92, 1]);
      for (const [z, h] of [[-0.07, 0.09], [0, 0.15], [0.07, 0.11]]) horn(b, [[0.12, 0.17, z], [0.13, 0.17 + h * 0.6, z], [0.1, 0.17 + h, z]], 0.02, BRONZE);
    } },
    armR: { at: [0.0, 0.37, 0.22], make: (b) => {
      b.add(sculpt((s) => s.path([[0, 0, 0], [0.12, -0.15, 0], [0.34, -0.18, 0]], [0.038, 0.03, 0.026], 0.015).egg([0.12, -0.15, 0], [0.04, 0.04, 0.04]).egg([0.36, -0.18, 0], [0.045, 0.045, 0.045]), 0.022), IVORY);
      b.add(cyl(0.02, 0.022, 0.24, 10), LEATHER, [0.38, -0.18, 0], [0, 0, Math.PI / 2]);
      b.add(lock([[0.49, -0.18, -0.12], [0.51, -0.18, 0], [0.49, -0.18, 0.12]], 0.028, 0.026, [0, 1, 0], { root: 0.3, tip: 0.2, bulge: 0.5 }), BRONZE);
      const spine: Array<[number, number, number]> = [[0, 0, 0.045], [0.32, -0.03, 0.058], [0.62, -0.025, 0.075], [0.84, 0.02, 0.05], [1.02, 0.1, 0.002]];
      b.add(blade(bladeOutline(spine), 0.024, 0.007), STEEL, [0.5, -0.18, 0], FLAT);
      b.add(blade(bladeOutline(edgeOf(spine, -1, 0.008)), 0.034, 0.004), glow(PALETTE.ember, 2.5), [0.5, -0.18, 0], FLAT);
    } },
    armL: { at: [0.0, 0.37, -0.22], make: (b) => {
      b.add(sculpt((s) => {
        s.path([[0, 0, 0], [0.06, -0.2, 0], [0.24, -0.27, 0]], [0.036, 0.028, 0.024], 0.015).egg([0.06, -0.2, 0], [0.038, 0.038, 0.038]);
        for (const z of [-0.03, 0, 0.03]) s.path([[0.24, -0.27, z * 0.5], [0.3, -0.27, z], [0.34, -0.31, z * 1.2]], [0.02, 0.013, 0.009], 0.01);
      }, 0.02), IVORY);
    } },
    legR: { at: [0, 0, 0.09], share: 'thrall/leg', make: boneLeg },
    legL: { at: [0, 0, -0.09], share: 'thrall/leg', make: boneLeg },
  },
  acolyte: {
    body: { at: [0, 0.55, 0], make: (b) => {
      const robe: Surface = { color: '#a31d32', rough: 0.8, kind: 'cloth' };
      const under: Surface = { color: '#4a1420', rough: 0.85 };
      b.add(skirt([[0.12, 0.34], [0.15, 0.14], [0.22, -0.14], [0.33, -0.46]], { folds: 9, depth: 0.12, seg: 56 }), under, SEAT, SEAT, 1, GOLD);
      b.add(skirt([[0.15, 0.4], [0.19, 0.14], [0.27, -0.12], [0.37, -0.34]], { gap: 1.1, folds: 8, depth: 0.12, seg: 56 }), robe, SEAT, SEAT, 1, GOLD);
      b.add(sculpt((s) => s.egg([0, 0.3, 0], [0.14, 0.16, 0.17]).limb([0, 0.4, -0.13], [0, 0.4, 0.13], 0.07, 0.07), 0.03), under);
      b.add(skirt([[0.09, 0.53], [0.18, 0.46], [0.27, 0.32], [0.29, 0.22]], { folds: 5, depth: 0.05, seg: 48 }), robe, SEAT, SEAT, 1, GOLD);
      b.add(torus(0.19, 0.014, Math.PI * 2, 32), GOLD, [0, 0.12, 0], FLAT);
      b.add(lock([[0.2, 0.1, 0], [0.26, -0.1, 0], [0.33, -0.36, 0]], 0.055, 0.01, [1, 0.3, 0], { root: 1, tip: 0.7, bulge: 0.5 }), GOLD);
      b.add(lock([[0.205, 0.1, 0], [0.267, -0.1, 0], [0.335, -0.35, 0]], 0.043, 0.012, [1, 0.3, 0], { root: 1, tip: 0.7, bulge: 0.5 }), robe);
    } },
    head: { at: [0, 0.62, 0], make: (b) => {
      const hood: Surface = { color: '#8a1a2c', rough: 0.8 };
      b.add(sculpt((s) => {
        s.egg([-0.01, 0.06, 0], [0.18, 0.19, 0.175]).limb([-0.08, 0.17, 0], [-0.24, 0.24, 0], 0.09, 0.018, 0.1)
          .egg([-0.02, -0.06, 0], [0.13, 0.09, 0.14], SEAT, 0.08).carve([0.17, 0.02, 0], [0.13, 0.15, 0.118], SEAT, 0.03);
      }, 0.022), hood);
      b.add(sculpt((s) => s.egg([0.04, 0.02, 0], [0.11, 0.14, 0.1]).egg([0.09, -0.06, 0], [0.05, 0.05, 0.045], SEAT, 0.05).carve([0.165, 0.045, 0], [0.04, 0.036, 0.05]), 0.018), { color: '#e2d6cc', rough: 0.28 });
      b.add(ball(0.036, 16, 12), glow(PALETTE.crimson, 6), [0.125, 0.045, 0], SEAT, [0.6, 0.9, 1.1]);
      b.add(lock([[0.16, 0.145, 0], [0.158, 0.1, 0], [0.155, 0.075, 0]], 0.011, 0.008, [1, 0, 0]), GOLD);
      b.add(lock([[0.152, 0.01, 0], [0.152, -0.04, 0], [0.142, -0.09, 0]], 0.009, 0.008, [1, 0, 0]), GOLD);
    } },
    orbit: { at: [0, 0.35, 0], make: (b) => {
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        const at: P3 = [Math.cos(a) * 0.54, 0, Math.sin(a) * 0.54];
        b.add(gem(0.07), glow(PALETTE.crimson, 4), at, [0, a, 0], [0.7, 1.9, 0.7]);
        b.add(torus(0.07, 0.008, Math.PI * 2, 18), GOLD, at, FLAT);
      }
    } },
  },
  charger: {
    body: { at: [0, 0.55, 0], make: (b) => {
      b.add(sculpt((s) => {
        s.egg([0.18, 0.16, 0], [0.32, 0.29, 0.29]).egg([-0.32, 0.08, 0], [0.27, 0.23, 0.24], SEAT, 0.16)
          .limb([0.25, 0.25, 0], [0.48, 0.16, 0], 0.2, 0.17, 0.12)
          .both((q, m) => q.egg([0.2, 0.05, 0.2 * m], [0.16, 0.2, 0.12], SEAT, 0.08).egg([-0.34, 0.0, 0.17 * m], [0.15, 0.17, 0.11], SEAT, 0.08));
      }, 0.036), { color: '#6d544c', rough: 0.7 });
      // Overlapping back plates with spines
      for (let i = 0; i < 5; i++) {
        const x = 0.3 - i * 0.19, r = 0.3 - Math.abs(i - 1) * 0.026;
        b.add(lock([[x, 0.02, -r - 0.03], [x - 0.03, 0.3, -r * 0.7], [x - 0.05, 0.16 + r, 0], [x - 0.03, 0.3, r * 0.7], [x, 0.02, r + 0.03]], 0.125, 0.014, [1, 0.6, 0], { root: 0.3, tip: 0.3, bulge: 0.5, seg: 18 }), GOLD, [-0.012, -0.004, 0]);
        b.add(lock([[x, 0.04, -r - 0.035], [x - 0.03, 0.3, -r * 0.72], [x - 0.05, 0.17 + r, 0], [x - 0.03, 0.3, r * 0.72], [x, 0.04, r + 0.035]], 0.115, 0.02, [1, 0.6, 0], { root: 0.3, tip: 0.3, bulge: 0.5, seg: 18 }), LACQUER);
        horn(b, [[x - 0.05, 0.14 + r, 0], [x - 0.1, 0.26 + r, 0], [x - 0.2, 0.33 + r, 0]], 0.036, GOLD);
      }
      for (const m of [1, -1]) b.add(lock([[0.36, -0.02, 0.27 * m], [0.0, -0.1, 0.29 * m], [-0.42, -0.02, 0.25 * m]], 0.014, 0.012, [0, 0, m], { root: 0.4, bulge: 0.5 }), glow(PALETTE.gold, 2.4));
    } },
    head: { at: [0.5, 0.12, 0], make: (b) => {
      b.add(sculpt((s) => {
        s.egg([0.03, 0.05, 0], [0.2, 0.19, 0.18]).limb([0.1, 0.0, 0], [0.32, -0.09, 0], 0.13, 0.085, 0.08)
          .both((q, m) => q.egg([0.13, 0.1, 0.12 * m], [0.08, 0.04, 0.05], [0, 0, -0.3], 0.04).carve([0.385, -0.08, 0.045 * m], [0.03, 0.025, 0.02]));
      }, 0.026), { color: '#6d544c', rough: 0.65 });
      leaf(b, [[0.0, 0.25, 0], [0.17, 0.2, 0], [0.34, 0.01, 0]], 0.095, [0.5, 1, 0]);
      for (const m of [1, -1]) {
        horn(b, [[0.02, 0.14, 0.13 * m], [0.06, 0.2, 0.32 * m], [0.28, 0.25, 0.42 * m], [0.55, 0.2, 0.34 * m]], 0.062);
        b.add(torus(0.062, 0.012, Math.PI * 2, 18), GOLD, [0.035, 0.165, 0.2 * m], [0.4 * m, 0, 0]);
        horn(b, [[0.24, -0.14, 0.08 * m], [0.33, -0.16, 0.13 * m], [0.4, -0.06, 0.15 * m]], 0.026);
        b.add(lock([[0.12, 0.05, 0.165 * m], [0.18, 0.065, 0.15 * m], [0.23, 0.045, 0.115 * m]], 0.022, 0.016, [0.5, 0.2, m], { root: 0.3, bulge: 0.45 }), glow(PALETTE.gold, 6));
      }
    } },
    legR: { at: [0.22, 0, 0.22], share: 'charger/leg', make: strongLeg({ color: '#58453f', rough: 0.7 }, LACQUER, 0.46, 0.1) },
    legL: { at: [0.22, 0, -0.22], share: 'charger/leg', make: strongLeg({ color: '#58453f', rough: 0.7 }, LACQUER, 0.46, 0.1) },
    armR: { at: [-0.34, 0, -0.18], share: 'charger/leg', make: strongLeg({ color: '#58453f', rough: 0.7 }, LACQUER, 0.46, 0.1) },
    armL: { at: [-0.34, 0, 0.18], share: 'charger/leg', make: strongLeg({ color: '#58453f', rough: 0.7 }, LACQUER, 0.46, 0.1) },
  },
  obelisk: {
    // A cut crystal in a gilded cage; the facets are deliberate here
    body: { at: [0, 0.95, 0], make: (b) => {
      const slate: Surface = { color: '#1d3440', metal: 0.5, rough: 0.18 };
      b.add(facet(cyl(0.17, 0.27, 0.95, 6)), slate, [0, 0.12, 0]);
      b.add(facet(cone(0.17, 0.42, 6)), slate, [0, 0.805, 0]);
      b.add(facet(cone(0.27, 0.62, 6)), slate, [0, -0.665, 0], [Math.PI, 0, 0]);
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * Math.PI * 2;
        const q = (r: number, y: number): P3 => [Math.sin(a) * r, y, Math.cos(a) * r];
        b.add(lock([q(0.24, -0.32), q(0.2, 0.1), q(0.155, 0.55)], 0.022, 0.012, [Math.sin(a), 0, Math.cos(a)], { root: 0.3, bulge: 0.35 }), glow(PALETTE.volt, 3.2));
        const e = (i / 6) * Math.PI * 2;
        const g = (r: number, y: number): P3 => [Math.sin(e) * r, y, Math.cos(e) * r];
        b.add(lock([g(0.29, -0.36), g(0.225, 0.2), g(0.18, 0.62), g(0.03, 1.02)], 0.016, 0.014, [Math.sin(e), 0, Math.cos(e)], { root: 0.9, tip: 0.4, bulge: 0.3, radial: 6 }), GOLD);
      }
      for (const [y, r] of [[-0.35, 0.29], [0.59, 0.185]]) b.add(torus(r, 0.022, Math.PI * 2, 36), GOLD, [0, y, 0], FLAT);
      b.add(gem(0.1), glow(PALETTE.voltBright, 5), [0, 1.2, 0], SEAT, [0.8, 1.5, 0.8]);
    } },
    orbit: { at: [0, 0.05, 0], make: (b) => {
      b.add(torus(0.56, 0.016, Math.PI * 2, 56), GOLD, SEAT, FLAT);
      b.add(torus(0.62, 0.008, Math.PI * 2, 56), GOLD, SEAT, FLAT);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2;
        b.add(gem(0.08), glow(PALETTE.volt, 4), [Math.cos(a) * 0.59, 0, Math.sin(a) * 0.59], [0, a, 0], [0.7, 1.7, 0.7]);
      }
    } },
  },
  crusher: {
    body: { at: [0, 0.75, 0], make: (b) => {
      b.add(sculpt((s) => {
        s.egg([0.0, 0.42, 0], [0.31, 0.29, 0.42]).egg([0.05, 0.1, 0], [0.3, 0.27, 0.33], SEAT, 0.14).egg([-0.1, 0.62, 0], [0.22, 0.16, 0.34], SEAT, 0.12);
      }, 0.038), { color: '#6a514b', rough: 0.7 });
      b.add(sculpt((s) => s.egg([0.1, 0.42, 0], [0.26, 0.22, 0.34]).egg([0.13, 0.18, 0], [0.24, 0.16, 0.26], SEAT, 0.08).carve([0.36, 0.38, 0], [0.09, 0.09, 0.1]), 0.034), LACQUER);
      b.add(gem(0.085, 2), glow(PALETTE.ember, 4), [0.3, 0.38, 0]);
      b.add(torus(0.1, 0.018, Math.PI * 2, 30), GOLD, [0.33, 0.38, 0], [0, Math.PI / 2, 0]);
      for (const m of [1, -1]) {
        b.add(lock([[0.32, 0.46, 0.09 * m], [0.31, 0.55, 0.2 * m], [0.2, 0.55, 0.32 * m]], 0.02, 0.014, [1, 0.3, 0], { root: 0.8 }), GOLD);
        b.add(lock([[0.34, 0.3, 0.08 * m], [0.34, 0.2, 0.17 * m], [0.22, 0.16, 0.29 * m]], 0.02, 0.014, [1, 0, 0], { root: 0.8 }), GOLD);
        pauldron(b, [-0.02, 0.6, 0.42 * m], m, 0.24, 3);
        horn(b, [[-0.02, 0.8, 0.46 * m], [-0.04, 0.95, 0.54 * m], [-0.12, 1.08, 0.52 * m]], 0.045, GOLD);
      }
      b.add(torus(0.29, 0.035, Math.PI * 2, 32), LEATHER, [0.03, -0.02, 0], FLAT, [1, 1.12, 1.3]);
      b.add(skirt([[0.27, 0.0], [0.32, -0.1], [0.36, -0.26]], { gap: 0.8, folds: 7, depth: 0.1, ragged: 0.05, seg: 40 }), { color: '#5a1518', rough: 0.85 }, SEAT, SEAT, 1, GOLD);
    } },
    head: { at: [0.12, 0.72, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([0, 0.08, 0], [0.17, 0.18, 0.155]).egg([0.09, 0.0, 0], [0.09, 0.1, 0.09], SEAT, 0.05).limb([0.17, 0.2, 0], [0.19, -0.04, 0], 0.016, 0.012, 0.03).carve([0.18, 0.085, 0], [0.05, 0.024, 0.13]), 0.024), LACQUER);
      for (const m of [1, -1]) {
        b.add(lock([[0.13, 0.085, 0.02 * m], [0.135, 0.095, 0.065 * m], [0.1, 0.105, 0.11 * m]], 0.016, 0.016, [1, 0, 0], { root: 0.7 }), glow(PALETTE.emberHot, 6));
        horn(b, [[-0.02, 0.16, 0.12 * m], [0.02, 0.22, 0.26 * m], [0.1, 0.38, 0.28 * m]], 0.045);
      }
    } },
    armR: { at: [0.05, 0.48, 0.5], make: (b) => {
      arm(b, [0.2, -0.26, 0], [0.5, -0.3, 0], 0.13, { color: '#6a514b', rough: 0.7 }, LACQUER);
      b.add(cyl(0.036, 0.042, 1.45, 12), LEATHER, [0.78, -0.3, 0], [0, 0, Math.PI / 2]);
      for (const x of [0.12, 0.72, 1.12]) b.add(cyl(0.054, 0.054, 0.06, 16), GOLD, [x, -0.3, 0], [0, 0, Math.PI / 2]);
      // Round-faced war hammer
      b.add(sculpt((s) => s.limb([1.4, -0.3, -0.2], [1.4, -0.3, 0.2], 0.17, 0.17).egg([1.4, -0.3, 0], [0.2, 0.2, 0.14], SEAT, 0.05), 0.04), DARK_IRON);
      for (const m of [1, -1]) {
        b.add(cyl(0.22, 0.2, 0.09, 28), LACQUER, [1.4, -0.3, 0.33 * m], [Math.PI / 2 * m, 0, 0]);
        b.add(torus(0.21, 0.022, Math.PI * 2, 32), GOLD, [1.4, -0.3, 0.3 * m]);
        b.add(torus(0.12, 0.02, Math.PI * 2, 28), glow(PALETTE.ember, 3), [1.4, -0.3, 0.38 * m]);
      }
      horn(b, [[1.55, -0.3, 0], [1.68, -0.3, 0], [1.82, -0.3, 0]], 0.06, GOLD);
    } },
    armL: { at: [0.05, 0.48, -0.5], make: (b) => arm(b, [0.12, -0.28, 0], [0.38, -0.46, 0], 0.13, { color: '#6a514b', rough: 0.7 }, LACQUER) },
    legR: { at: [0, -0.05, 0.2], share: 'crusher/leg', make: strongLeg({ color: '#58453f', rough: 0.7 }, LACQUER, 0.56, 0.15) },
    legL: { at: [0, -0.05, -0.2], share: 'crusher/leg', make: strongLeg({ color: '#58453f', rough: 0.7 }, LACQUER, 0.56, 0.15) },
  },
  splitter: {
    body: { at: [0, 0.4, 0], make: (b) => {
      const jelly = new Sculpt(0.12);
      jelly.egg([0, 0.0, 0], [0.45, 0.38, 0.45]).egg([-0.05, 0.22, 0], [0.26, 0.24, 0.26]);
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.3;
        jelly.egg([Math.cos(a) * 0.4, -0.27, Math.sin(a) * 0.4], [0.13, 0.1, 0.13]);
      }
      b.add(jelly.mesh(0.036), { color: '#7a2208', rough: 0.22, glow: 0.35 });
      // Cooled crust over a molten core, with glowing seams between the plates
      const at = (a: number, y: number, r: number): P3 => [Math.cos(a) * r, y, Math.sin(a) * r];
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + 0.52;
        b.add(lock([at(a, 0.42, 0.12), at(a, 0.28, 0.33), at(a + 0.08, 0.02, 0.46), at(a, -0.18, 0.47)], 0.14, 0.035, [Math.cos(a), 0.5, Math.sin(a)], { root: 0.4, tip: 0.1, bulge: 0.5 }), { color: '#21130f', rough: 0.6 });
        b.add(lock([at(a + 0.52, 0.36, 0.2), at(a + 0.52, 0.2, 0.39), at(a + 0.5, -0.12, 0.475)], 0.02, 0.02, [Math.cos(a), 0.5, Math.sin(a)], { root: 0.3 }), glow(PALETTE.ember, 3));
      }
      for (const m of [1, -1]) {
        b.add(ball(0.082, 18, 14), glow(PALETTE.emberHot, 4), [0.41, 0.1, 0.15 * m], SEAT, [0.55, 1.15, 0.9]);
        b.add(ball(0.036, 14, 10), VOID, [0.452, 0.1, 0.142 * m], SEAT, [0.4, 1.5, 0.8]);
      }
      b.add(lock([[0.45, -0.06, -0.07], [0.462, -0.09, 0], [0.45, -0.06, 0.07]], 0.02, 0.016, [1, 0, 0], { root: 0.2, tip: 0.1, bulge: 0.5 }), VOID);
      horn(b, [[-0.05, 0.42, 0], [-0.04, 0.55, 0.02], [-0.13, 0.66, 0.03]], 0.055, glow(PALETTE.ember, 2.2));
    } },
  },
  bomber: {
    body: { at: [0, 0.55, 0], make: (b) => {
      const coat: Surface = { color: '#4a3324', rough: 0.78 };
      b.add(sculpt((s) => s.egg([0, 0.14, 0], [0.24, 0.25, 0.26]).egg([-0.02, 0.32, 0], [0.18, 0.14, 0.23], SEAT, 0.1), 0.03), coat);
      b.add(skirt([[0.22, 0.12], [0.26, 0.0], [0.3, -0.16], [0.33, -0.28]], { gap: 0.7, folds: 7, depth: 0.08, seg: 48 }), coat, SEAT, SEAT, 1, BRONZE);
      b.add(torus(0.252, 0.026, Math.PI * 2, 32), LEATHER, [0, 0.07, 0], FLAT, [1, 1.05, 1.4]);
      for (let i = -2; i <= 2; i++) b.add(sculpt((s) => s.limb([0, 0.03, 0], [0, -0.05, 0], 0.028), 0.02), i % 2 ? glow(PALETTE.ember, 1.6) : BRONZE, [Math.cos(i * 0.45) * 0.28, 0.07, Math.sin(i * 0.45) * 0.29]);
      // Powder cask on the back
      b.add(sculpt((s) => s.limb([-0.3, 0.12, 0], [-0.36, 0.48, 0], 0.17, 0.17).egg([-0.33, 0.3, 0], [0.19, 0.2, 0.19], SEAT, 0.05), 0.034), LACQUER);
      for (const [x, y] of [[-0.312, 0.18], [-0.352, 0.42]]) b.add(torus(0.185, 0.02, Math.PI * 2, 32), GOLD, [x, y, 0], [Math.PI / 2, 0.16, 0]);
      for (const [x, y, z, r] of [[-0.33, 0.66, 0.1, 0.09], [-0.38, 0.67, -0.08, 0.095], [-0.27, 0.7, -0.02, 0.08]]) {
        b.add(ball(r, 18, 14), DARK_IRON, [x, y, z]);
        b.add(torus(r * 0.98, 0.01, Math.PI * 2, 24), glow(PALETTE.ember, 3), [x, y, z], [0.6, z * 6, 0]);
      }
    } },
    head: { at: [0.06, 0.48, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([-0.03, 0.07, 0], [0.175, 0.17, 0.165]).egg([-0.06, -0.04, 0], [0.14, 0.09, 0.15], SEAT, 0.06).carve([0.15, 0.05, 0], [0.1, 0.13, 0.12]), 0.024), LEATHER);
      b.add(sculpt((s) => s.egg([0.03, 0.05, 0], [0.12, 0.13, 0.115]).path([[0.1, 0.02, 0], [0.24, -0.02, 0], [0.36, -0.12, 0]], [0.07, 0.045, 0.012], 0.05), 0.022), { color: '#b9a88c', rough: 0.5 });
      b.add(lock([[0.14, 0.095, 0], [0.25, 0.028, 0], [0.35, -0.1, 0]], 0.014, 0.01, [0.4, 1, 0]), BRONZE);
      for (const m of [1, -1]) {
        b.add(torus(0.042, 0.012, Math.PI * 2, 22), GOLD, [0.128, 0.09, 0.062 * m], [0, Math.PI / 2 - 0.45 * m, 0]);
        b.add(ball(0.036, 16, 12), glow(PALETTE.emberHot, 4.5), [0.122, 0.09, 0.06 * m], [0, -0.45 * m, 0], [0.5, 1, 1]);
      }
      // Wide brimmed hat
      b.add(skirt([[0.012, 0.36], [0.1, 0.33], [0.13, 0.2], [0.29, 0.155]], { folds: 2, depth: 0.08, seg: 44 }), { color: '#2b1d18', rough: 0.8 }, SEAT, SEAT, 1, BRONZE);
      b.add(torus(0.132, 0.016, Math.PI * 2, 30), BRONZE, [0, 0.215, 0], FLAT);
    } },
    armR: { at: [0, 0.32, 0.24], make: (b) => {
      arm(b, [0.14, -0.14, 0], [0.38, -0.12, 0], 0.06, { color: '#4a3324', rough: 0.78 }, LEATHER);
      b.add(ball(0.125, 22, 16), DARK_IRON, [0.46, -0.03, 0]);
      b.add(torus(0.124, 0.013, Math.PI * 2, 30), glow(PALETTE.ember, 3), [0.46, -0.03, 0], [0.4, 0.5, 0]);
      b.add(cyl(0.035, 0.035, 0.04, 14), GOLD, [0.46, 0.1, 0]);
      b.add(lock([[0.46, 0.11, 0], [0.48, 0.17, 0.01], [0.53, 0.2, 0]], 0.012, 0.012, [0, 0, 1], { root: 1, tip: 0.8 }), LEATHER);
      b.add(ball(0.03, 12, 10), glow(PALETTE.ember, 7), [0.53, 0.2, 0]);
    } },
    armL: { at: [0, 0.32, -0.24], make: (b) => arm(b, [0.1, -0.17, 0], [0.28, -0.24, 0], 0.06, { color: '#4a3324', rough: 0.78 }, LEATHER) },
    legR: { at: [0, 0, 0.12], share: 'bomber/leg', make: strongLeg(LEATHER, LACQUER, 0.47, 0.08, BRONZE) },
    legL: { at: [0, 0, -0.12], share: 'bomber/leg', make: strongLeg(LEATHER, LACQUER, 0.47, 0.08, BRONZE) },
  },
  warden: {
    body: { at: [0, 0.72, 0], make: (b) => {
      const plate: Surface = { color: '#5f8b9c', metal: 0.9, rough: 0.28 };
      b.add(sculpt((s) => s.egg([0, 0.34, 0], [0.19, 0.2, 0.25]).egg([0, 0.08, 0], [0.15, 0.14, 0.18], SEAT, 0.08).limb([0, 0.5, 0], [0, 0.6, 0], 0.09, 0.075), 0.03), { color: '#4a5258', rough: 0.7 });
      b.add(sculpt((s) => s.egg([0.05, 0.36, 0], [0.17, 0.16, 0.22]).egg([0.06, 0.2, 0], [0.13, 0.11, 0.15], SEAT, 0.07).limb([0.22, 0.44, 0], [0.19, 0.16, 0], 0.014, 0.01, 0.04), 0.026), plate);
      for (const m of [1, -1]) {
        b.add(lock([[0.215, 0.36, 0.02 * m], [0.2, 0.45, 0.09 * m], [0.13, 0.46, 0.17 * m]], 0.014, 0.012, [1, 0.3, 0], { root: 0.8 }), GOLD);
        b.add(lock([[0.195, 0.24, 0.02 * m], [0.185, 0.18, 0.08 * m], [0.11, 0.22, 0.17 * m]], 0.012, 0.012, [1, 0, 0], { root: 0.8 }), GOLD);
        pauldron(b, [0, 0.5, 0.25 * m], m, 0.165, 3, plate);
      }
      b.add(skirt([[0.15, 0.1], [0.2, 0.0], [0.27, -0.2], [0.33, -0.44]], { gap: 0.8, folds: 8, depth: 0.09, seg: 56 }), { color: '#2c4a57', rough: 0.8 }, SEAT, SEAT, 1, GOLD);
      b.add(torus(0.16, 0.022, Math.PI * 2, 30), GOLD, [0, 0.07, 0], FLAT, [1, 1.15, 1.3]);
      // Exposed core on the back marks the weak side
      b.add(gem(0.12, 2), glow(PALETTE.gold, 5), [-0.2, 0.34, 0]);
      b.add(torus(0.13, 0.02, Math.PI * 2, 30), GOLD, [-0.19, 0.34, 0], [0, Math.PI / 2, 0]);
    } },
    head: { at: [0.02, 0.62, 0], make: (b) => {
      const plate: Surface = { color: '#6b98a9', metal: 0.9, rough: 0.26 };
      b.add(sculpt((s) => s.egg([0, 0.12, 0], [0.145, 0.165, 0.13]).egg([0.07, 0.03, 0], [0.075, 0.09, 0.075], SEAT, 0.05).limb([0.145, 0.24, 0], [0.155, 0.0, 0], 0.01, 0.01, 0.04).carve([0.155, 0.12, 0], [0.04, 0.017, 0.11]), 0.02), plate);
      for (const m of [1, -1]) {
        b.add(lock([[0.12, 0.12, 0.012 * m], [0.115, 0.125, 0.05 * m], [0.085, 0.135, 0.09 * m]], 0.012, 0.012, [1, 0, 0], { root: 0.8 }), glow(PALETTE.volt, 6));
        // Swept side wings
        leaf(b, [[0.03, 0.13, 0.125 * m], [-0.06, 0.24, 0.17 * m], [-0.2, 0.36, 0.19 * m]], 0.05, [0, 0.2, m], plate, GOLD, 0.008);
      }
      b.add(lock([[0.1, 0.27, 0], [0.0, 0.42, 0], [-0.18, 0.4, 0], [-0.34, 0.2, 0]], 0.035, 0.07, [0, 1, 0], { root: 0.4, bulge: 0.4, seg: 16 }), { color: '#1c7f93', rough: 0.75 });
    } },
    armL: { at: [0.18, 0.3, 0], make: (b) => {
      // Kite shield: a curved plate over a slightly larger gold one
      const plate: Surface = { color: '#4f7b8c', metal: 0.9, rough: 0.28 };
      const kite: P3[] = [[0.27, 0.6, 0], [0.37, 0.36, 0], [0.4, 0.02, 0], [0.3, -0.68, 0]];
      const shape = { root: 0.62, tip: 0.02, bulge: 0.3, seg: 24, radial: 24 };
      b.add(lock(kite, 0.465, 0.05, [1, 0, 0], shape), GOLD, [-0.014, 0, 0]);
      b.add(lock(kite, 0.43, 0.062, [1, 0, 0], shape), plate);
      b.add(lock([[0.375, 0.5, 0], [0.465, 0.02, 0], [0.37, -0.56, 0]], 0.03, 0.016, [1, 0, 0], { root: 0.2, bulge: 0.5 }), GOLD);
      b.add(torus(0.17, 0.02, Math.PI * 2, 40), glow(PALETTE.volt, 3.2), [0.458, 0.04, 0], [0, Math.PI / 2, 0], [1, 1.3, 1]);
      b.add(gem(0.075, 2), glow(PALETTE.voltBright, 4), [0.475, 0.04, 0], SEAT, [0.5, 1.3, 1]);
    } },
    armR: { at: [0, 0.46, 0.3], make: (b) => {
      arm(b, [0.12, -0.2, 0], [0.36, -0.2, 0], 0.075, { color: '#4a5258', rough: 0.7 }, { color: '#5f8b9c', metal: 0.9, rough: 0.28 });
      b.add(cyl(0.024, 0.026, 1.55, 12), LEATHER, [0.55, -0.2, 0], [0, 0, Math.PI / 2]);
      for (const x of [-0.18, 1.24]) b.add(cyl(0.04, 0.04, 0.07, 14), GOLD, [x, -0.2, 0], [0, 0, Math.PI / 2]);
      b.add(blade(bladeOutline([[0, 0, 0.03], [0.12, 0, 0.085], [0.3, 0, 0.05], [0.5, 0, 0.002]]), 0.022, 0.006), STEEL, [1.27, -0.2, 0], FLAT);
      b.add(blade(bladeOutline([[0.04, 0, 0.01], [0.14, 0, 0.026], [0.38, 0, 0.004]]), 0.036, 0.004), glow(PALETTE.volt, 3), [1.27, -0.2, 0], FLAT);
    } },
    legR: { at: [0, -0.05, 0.13], share: 'warden/leg', make: strongLeg({ color: '#4a5258', rough: 0.7 }, { color: '#5f8b9c', metal: 0.9, rough: 0.28 }, 0.58, 0.1) },
    legL: { at: [0, -0.05, -0.13], share: 'warden/leg', make: strongLeg({ color: '#4a5258', rough: 0.7 }, { color: '#5f8b9c', metal: 0.9, rough: 0.28 }, 0.58, 0.1) },
  },
  wraith: {
    body: { at: [0, 0.75, 0], make: (b) => {
      const veil: Surface = { color: '#7d1a2c', rough: 0.85, kind: 'cloth' };
      const dark: Surface = { color: '#43131d', rough: 0.9 };
      b.add(sculpt((s) => s.egg([0, 0.26, 0], [0.13, 0.18, 0.17]).limb([0, 0.4, -0.14], [0, 0.4, 0.14], 0.065, 0.065).egg([-0.02, 0.05, 0], [0.1, 0.16, 0.12], SEAT, 0.08), 0.028), dark);
      b.add(skirt([[0.15, 0.44], [0.2, 0.18], [0.25, -0.15], [0.3, -0.5]], { gap: 1.3, folds: 9, depth: 0.16, ragged: 0.16, seg: 60 }), veil);
      // Trailing shreds instead of legs
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2 + 0.2;
        const x = Math.cos(a), z = Math.sin(a);
        b.add(lock([[x * 0.08, 0.05, z * 0.1], [x * 0.14, -0.22, z * 0.16], [x * 0.1 - 0.12, -0.46, z * 0.14], [x * 0.06 - 0.32, -0.62, z * 0.12]], 0.075, 0.016, [x, 0.2, z], { root: 0.8, bulge: 0.3 }), i % 2 ? veil : dark);
      }
      b.add(gem(0.06, 2), glow(PALETTE.crimson, 5), [0.12, 0.28, 0], SEAT, [0.7, 1.7, 0.9]);
      for (const m of [1, -1]) {
        for (let i = 0; i < 3; i++) b.add(lock([[0.12, 0.34 - i * 0.07, 0.025 * m], [0.11, 0.35 - i * 0.075, 0.09 * m], [0.0, 0.31 - i * 0.075, 0.155 * m]], 0.014, 0.012, [1, 0.3, 0], { root: 0.8 }), IVORY);
        leaf(b, [[-0.05, 0.44, 0.1 * m], [-0.02, 0.53, 0.22 * m], [-0.08, 0.5, 0.4 * m]], 0.09, [0, 1, 0.3 * m], dark, IVORY, 0.008);
      }
    } },
    head: { at: [0, 0.6, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([-0.03, 0.03, 0], [0.17, 0.18, 0.16]).limb([-0.1, 0.1, 0], [-0.27, 0.05, 0], 0.09, 0.02, 0.1).carve([0.15, 0.0, 0], [0.12, 0.15, 0.115], SEAT, 0.03), 0.022), { color: '#7d1a2c', rough: 0.85 });
      // Long bone mask
      b.add(sculpt((s) => s.egg([0.07, 0.05, 0], [0.08, 0.115, 0.095]).limb([0.1, 0.0, 0], [0.13, -0.17, 0], 0.055, 0.012, 0.06).both((q, m) => q.carve([0.145, 0.045, 0.048 * m], [0.04, 0.02, 0.036], [0.5 * m, 0, 0])), 0.017), IVORY);
      for (const m of [1, -1]) {
        b.add(ball(0.018, 12, 10), glow(PALETTE.crimson, 7), [0.128, 0.045, 0.048 * m], [0.5 * m, 0, 0], [0.7, 0.8, 1.5]);
        horn(b, [[0.03, 0.13, 0.08 * m], [0.02, 0.27, 0.19 * m], [-0.08, 0.42, 0.2 * m], [-0.24, 0.5, 0.12 * m]], 0.032);
      }
    } },
    ...wraithArms(),
  },
};

function wraithArms(): Pick<RigDef, 'armR' | 'armL'> {
  const make = (m: number) => (b: PartBuilder): void => {
    b.add(sculpt((s) => s.path([[0, 0, 0], [0.12, -0.1, 0.02 * m], [0.3, -0.06, 0]], [0.045, 0.032, 0.03], 0.02), 0.022), { color: '#43131d', rough: 0.9 });
    // Three scythe-like talons
    for (let i = -1; i <= 1; i++) {
      const pts: P3[] = [[0.28, -0.06, i * 0.03], [0.55, 0.02, (i * 0.1 + 0.08) * m], [0.86, -0.06, (i * 0.13 + 0.05) * m], [1.1 - Math.abs(i) * 0.12, -0.2, (i * 0.13 - 0.06) * m]];
      b.add(lock(pts, 0.032, 0.014, [0, 1, 0], { root: 0.7, bulge: 0.35, seg: 14 }), i ? IVORY : glow(PALETTE.crimson, 2.4));
    }
  };
  return { armR: { at: [0.05, 0.38, 0.19], make: make(1) }, armL: { at: [0.05, 0.38, -0.19], make: make(-1) } };
}

// ---------------------------------------------------------------- Bosses

/** Winged storm knight; the twins differ in colour only. */
const twinRig = (core: string, bright: string): RigDef => {
  const shell: Surface = { color: '#5d8193', metal: 0.92, rough: 0.24 };
  const suit: Surface = { color: '#2f434e', rough: 0.6 };
  const wing = (m: number) => (b: PartBuilder): void => {
    b.add(sculpt((s) => s.path([[-0.62, -0.02, -0.3 * m], [-0.3, -0.12, -0.12 * m], [0.02, 0, 0]], [0.075, 0.06, 0.05], 0.04).egg([0, 0, 0], [0.12, 0.11, 0.11]), 0.034), shell);
    b.add(torus(0.1, 0.016, Math.PI * 2, 24), GOLD, [0.05, 0, 0], [0, Math.PI / 2, 0]);
    const spine: Array<[number, number, number]> = [[0, 0, 0.05], [0.4, -0.05 * m, 0.105], [0.9, -0.03 * m, 0.085], [1.27, 0.05 * m, 0.05], [1.58, 0.17 * m, 0.002]];
    b.add(blade(bladeOutline(spine, 24), 0.035, 0.01), STEEL, [0.08, 0, 0], FLAT);
    b.add(blade(bladeOutline(edgeOf(spine, -m, 0.014), 24), 0.05, 0.005), glow(core, 2.6), [0.08, 0, 0], FLAT);
  };
  return {
    body: { at: [0, 1.15, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([0, 0.3, 0], [0.24, 0.27, 0.32]).egg([0, 0.0, 0], [0.16, 0.2, 0.19], SEAT, 0.12).limb([0, 0.48, -0.26], [0, 0.48, 0.26], 0.11, 0.11).limb([0, 0.5, 0], [0.02, 0.74, 0], 0.1, 0.085), 0.036), suit);
      b.add(sculpt((s) => s.egg([0.07, 0.34, 0], [0.21, 0.2, 0.27]).egg([0.06, 0.12, 0], [0.15, 0.14, 0.17], SEAT, 0.09).carve([0.3, 0.32, 0], [0.09, 0.11, 0.09]), 0.03), shell);
      b.add(gem(0.095, 2), glow(core, 4.5), [0.23, 0.32, 0], SEAT, [0.8, 1.25, 0.95]);
      b.add(torus(0.105, 0.017, Math.PI * 2, 32), GOLD, [0.245, 0.32, 0], [0, Math.PI / 2, 0], [1, 1.25, 1]);
      // Long split war-skirt that ends in a point, since the twins float
      b.add(skirt([[0.17, 0.02], [0.27, -0.16], [0.33, -0.5], [0.24, -0.92]], { gap: 0.9, folds: 9, depth: 0.1, ragged: 0.12, seg: 64 }), suit, SEAT, SEAT, 1, GOLD);
      b.add(torus(0.185, 0.03, Math.PI * 2, 36), GOLD, [0, 0.01, 0], FLAT, [1, 1.12, 1]);
      for (const m of [1, -1]) {
        b.add(lock([[0.26, 0.4, 0.08 * m], [0.22, 0.5, 0.17 * m], [0.1, 0.52, 0.28 * m]], 0.02, 0.015, [1, 0.4, 0], { root: 0.8 }), GOLD);
        pauldron(b, [0, 0.5, 0.32 * m], m, 0.22, 3, shell);
        for (let i = 0; i < 3; i++) leaf(b, [[0.13 - i * 0.12, 0.0, (0.2 + i * 0.01) * m], [0.16 - i * 0.15, -0.25, (0.33 + i * 0.01) * m], [0.12 - i * 0.18, -0.58, (0.37 + i * 0.02) * m]], 0.1, [0.4 - i * 0.4, 0.2, m], shell, GOLD, 0.012);
        // Blade-feather wings
        for (let i = 0; i < 5; i++) {
          const s = 1 - i * 0.1;
          const p: P3[] = [[-0.2, 0.42 - i * 0.05, 0.12 * m], [-0.42, 0.72 - i * 0.2, (0.5 + i * 0.03) * m], [-0.62, (1.0 - i * 0.36) * s + 0.1, (0.98 - i * 0.05) * m], [-0.8, (1.42 - i * 0.52) * s, (1.12 - i * 0.02) * m]];
          b.add(lock(p, 0.085, 0.014, [1, 0.1, 0.3 * m], { root: 0.35, bulge: 0.5, seg: 16 }), shell);
          b.add(lock(p, 0.022, 0.022, [1, 0.1, 0.3 * m], { root: 0.35, bulge: 0.5, seg: 16 }), i % 2 ? GOLD : glow(core, 2.6));
        }
      }
    } },
    head: { at: [0.03, 0.8, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([0, 0.1, 0], [0.155, 0.18, 0.14]).egg([0.075, 0.0, 0], [0.08, 0.1, 0.075], SEAT, 0.06).limb([0.155, 0.24, 0], [0.165, -0.04, 0], 0.012, 0.01, 0.04).carve([0.165, 0.1, 0], [0.045, 0.02, 0.12]), 0.022), STEEL);
      for (const m of [1, -1]) {
        b.add(lock([[0.125, 0.1, 0.012 * m], [0.12, 0.11, 0.055 * m], [0.085, 0.13, 0.1 * m]], 0.015, 0.014, [1, 0, 0], { root: 0.8 }), glow(bright, 7));
        for (let i = 0; i < 3; i++) leaf(b, [[0.04 - i * 0.03, 0.16 - i * 0.05, 0.13 * m], [-0.08, 0.3 - i * 0.09, (0.2 + i * 0.02) * m], [-0.3, 0.52 - i * 0.16, (0.23 + i * 0.04) * m]], 0.045, [0, 0.2, m], STEEL, GOLD, 0.008);
      }
      horn(b, [[0.13, 0.2, 0], [0.15, 0.38, 0], [0.06, 0.6, 0]], 0.03, GOLD);
      b.add(gem(0.032, 2), glow(core, 5), [0.16, 0.22, 0], SEAT, [0.7, 1.5, 1]);
    } },
    armR: { at: [0.32, 0.35, 0.62], make: wing(1) },
    armL: { at: [0.32, 0.35, -0.62], make: wing(-1) },
    orbit: { at: [0, 0.1, 0], make: (b) => {
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const at: P3 = [Math.cos(a) * 1.1, 0, Math.sin(a) * 1.1];
        b.add(gem(0.09), glow(bright, 3.4), at, [0, a, 0], [0.6, 2, 0.6]);
        b.add(torus(0.085, 0.01, Math.PI * 2, 20), GOLD, at, FLAT);
      }
    } },
  };
};

/** Crimson queen's gown and armour colours. */
const WINE: Surface = { color: '#99162c', rough: 0.62, kind: 'cloth' };
const WINE_DARK: Surface = { color: '#5a1220', rough: 0.75, kind: 'cloth' };
const WINE_PLATE: Surface = { color: '#b0283f', metal: 0.7, rough: 0.26 };

const sovereignArm = (m: number) => (b: PartBuilder): void => {
  b.add(sculpt((s) => s.path([[0, 0, 0], [0.16, -0.24, 0], [0.5, -0.3, 0]], [0.08, 0.062, 0.05], 0.03), 0.028), WINE_DARK);
  b.add(sculpt((s) => s.limb([0.2, -0.25, 0], [0.46, -0.295, 0], 0.085, 0.058).egg([0.53, -0.3, 0], [0.065, 0.06, 0.06], SEAT, 0.03), 0.026), WINE_PLATE);
  b.add(torus(0.075, 0.012, Math.PI * 2, 26), GOLD, [0.25, -0.26, 0], [0, Math.PI / 2, 0]);
  leaf(b, [[0.42, -0.23, 0], [0.24, -0.17, 0], [0.02, -0.05, 0.02 * m]], 0.055, [0.3, 1, 0], WINE_PLATE, GOLD, 0.009);
  // Blood sabre
  b.add(lock([[0.62, -0.3, -0.16], [0.66, -0.3, 0], [0.62, -0.3, 0.16]], 0.036, 0.03, [0, 1, 0], { root: 0.2, tip: 0.1, bulge: 0.5 }), GOLD);
  const spine: Array<[number, number, number]> = [[0, 0, 0.05], [0.5, -0.09 * m, 0.075], [1.1, -0.09 * m, 0.075], [1.6, 0.03 * m, 0.05], [1.98, 0.2 * m, 0.002]];
  b.add(blade(bladeOutline(spine, 26), 0.03, 0.008), WINE_PLATE, [0.66, -0.3, 0], FLAT);
  b.add(blade(bladeOutline(edgeOf(spine, -m, 0.018), 26), 0.045, 0.005), glow(PALETTE.crimson, 3), [0.66, -0.3, 0], FLAT);
};

const BOSS_RIGS: Record<string, RigDef> = {
  iron_reaper: {
    body: { at: [0, 1.25, 0], make: (b) => {
      const hide: Surface = { color: '#604a44', rough: 0.7 };
      b.add(sculpt((s) => s.egg([-0.02, 0.62, 0], [0.5, 0.46, 0.72]).egg([0.0, 0.05, 0], [0.38, 0.4, 0.46], SEAT, 0.2).egg([-0.2, 0.9, 0], [0.34, 0.25, 0.5], SEAT, 0.16), 0.06), hide);
      b.add(sculpt((s) => s.egg([0.13, 0.62, 0], [0.42, 0.38, 0.6]).egg([0.14, 0.22, 0], [0.31, 0.24, 0.38], SEAT, 0.12).carve([0.52, 0.55, 0], [0.16, 0.22, 0.25]), 0.05), LACQUER);
      // Furnace heart behind curved grille bars
      b.add(ball(0.22, 24, 18), glow(PALETTE.ember, 3.4), [0.33, 0.55, 0], SEAT, [0.7, 1, 1.05]);
      for (const z of [-0.16, -0.055, 0.055, 0.16]) b.add(lock([[0.42, 0.79, z], [0.58, 0.55, z * 1.1], [0.42, 0.3, z]], 0.024, 0.024, [1, 0, 0], { root: 0.9, tip: 0.8, bulge: 0.5 }), DARK_IRON);
      b.add(torus(0.245, 0.034, Math.PI * 2, 44), GOLD, [0.455, 0.55, 0], [0, Math.PI / 2, 0], [1.06, 1, 1]);
      for (const m of [1, -1]) {
        b.add(lock([[0.5, 0.75, 0.2 * m], [0.42, 0.88, 0.36 * m], [0.22, 0.86, 0.56 * m]], 0.032, 0.022, [1, 0.4, 0], { root: 0.8 }), GOLD);
        b.add(lock([[0.5, 0.33, 0.18 * m], [0.42, 0.2, 0.3 * m], [0.24, 0.24, 0.46 * m]], 0.028, 0.022, [1, 0, 0], { root: 0.8 }), GOLD);
        pauldron(b, [-0.02, 0.92, 0.72 * m], m, 0.38, 4);
        for (const [x, h] of [[-0.18, 0.5], [0.08, 0.36]]) horn(b, [[x, 1.18, 0.82 * m], [x - 0.02, 1.2 + h * 0.6, 0.98 * m], [x - 0.12, 1.18 + h, 0.96 * m]], 0.07, GOLD);
        // Chimneys
        b.add(lathe([[0.1, 0], [0.13, 0.08], [0.105, 0.35], [0.15, 0.6], [0.15, 0.66], [0.1, 0.66], [0.08, 0.5]]), DARK_IRON, [-0.44, 0.85, 0.3 * m], [0, 0, 0.3]);
        b.add(torus(0.148, 0.02, Math.PI * 2, 28), GOLD, [-0.63, 1.46, 0.3 * m], [Math.PI / 2, 0.3, 0]);
        b.add(ball(0.09, 16, 12), glow(PALETTE.ember, 5), [-0.62, 1.44, 0.3 * m]);
      }
      b.add(torus(0.4, 0.05, Math.PI * 2, 40), LEATHER, [0, -0.08, 0], FLAT, [1, 1.15, 1.3]);
      b.add(ball(0.09, 20, 14), GOLD, [0.42, -0.08, 0], SEAT, [0.5, 1, 1.2]);
      b.add(skirt([[0.38, -0.08], [0.46, -0.25], [0.55, -0.62]], { gap: 0.8, folds: 9, depth: 0.1, ragged: 0.1, seg: 60 }), { color: '#4d1214', rough: 0.85 }, SEAT, SEAT, 1, GOLD);
    } },
    head: { at: [0.28, 1.05, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([0, 0.12, 0], [0.24, 0.24, 0.21]).egg([0.12, -0.01, 0], [0.13, 0.13, 0.13], SEAT, 0.08).limb([0.24, 0.28, 0], [0.27, -0.05, 0], 0.022, 0.018, 0.05).carve([0.26, 0.13, 0], [0.08, 0.032, 0.18]), 0.032), LACQUER);
      for (const m of [1, -1]) {
        b.add(lock([[0.19, 0.125, 0.025 * m], [0.19, 0.145, 0.09 * m], [0.13, 0.18, 0.16 * m]], 0.025, 0.022, [1, 0, 0], { root: 0.8 }), glow(PALETTE.emberHot, 7));
        horn(b, [[-0.02, 0.24, 0.16 * m], [0.02, 0.36, 0.38 * m], [0.14, 0.62, 0.46 * m], [0.34, 0.8, 0.38 * m]], 0.08);
        b.add(torus(0.078, 0.018, Math.PI * 2, 24), GOLD, [-0.01, 0.29, 0.24 * m], [0.55 * m, 0, 0]);
        horn(b, [[0.16, -0.1, 0.1 * m], [0.26, -0.13, 0.16 * m], [0.32, 0.0, 0.18 * m]], 0.032);
      }
      leaf(b, [[0.0, 0.4, 0], [0.18, 0.36, 0], [0.29, 0.17, 0]], 0.07, [0.6, 1, 0], LACQUER, GOLD, 0.014);
    } },
    armR: { at: [0.05, 0.75, 0.8], make: (b) => {
      arm(b, [0.3, -0.42, 0], [0.78, -0.45, 0], 0.2, { color: '#604a44', rough: 0.7 }, LACQUER);
      leaf(b, [[0.72, -0.24, 0], [0.45, -0.18, 0], [0.12, -0.02, 0]], 0.15, [0.3, 1, 0], LACQUER, GOLD, 0.018);
      b.add(cyl(0.055, 0.06, 0.75, 14), LEATHER, [0.88, -0.45, 0], [0, 0, Math.PI / 2]);
      b.add(ball(0.085, 18, 14), GOLD, [0.5, -0.45, 0]);
      b.add(lock([[1.2, -0.45, -0.34], [1.28, -0.45, 0], [1.2, -0.45, 0.34]], 0.08, 0.06, [0, 1, 0], { root: 0.2, tip: 0.1, bulge: 0.5 }), GOLD);
      const spine: Array<[number, number, number]> = [[0, 0, 0.15], [0.6, -0.05, 0.22], [1.2, -0.08, 0.29], [1.65, 0.0, 0.21], [2.1, 0.24, 0.002]];
      b.add(blade(bladeOutline(spine, 28), 0.07, 0.02), DARK_IRON, [1.26, -0.45, 0], FLAT);
      b.add(blade(bladeOutline(edgeOf(spine, -1, 0.035), 28), 0.095, 0.01), glow(PALETTE.ember, 3), [1.26, -0.45, 0], FLAT);
      b.add(blade(bladeOutline([[0.15, 0, 0.01], [0.6, -0.02, 0.05], [1.3, -0.03, 0.008]]), 0.13, 0.008), GOLD, [1.26, -0.45, 0], FLAT);
    } },
    armL: { at: [0.05, 0.75, -0.8], make: (b) => {
      arm(b, [0.2, -0.45, 0], [0.6, -0.72, 0], 0.2, { color: '#604a44', rough: 0.7 }, LACQUER);
      leaf(b, [[0.56, -0.5, 0], [0.34, -0.3, 0], [0.08, -0.05, 0]], 0.15, [0.6, 1, 0], LACQUER, GOLD, 0.018);
      for (const z of [-0.13, 0, 0.13]) horn(b, [[0.66, -0.76, z], [0.84, -0.8, z * 1.3], [0.92, -0.98, z * 1.4]], 0.05);
    } },
    legR: { at: [0, -0.2, 0.32], share: 'reaper/leg', make: strongLeg({ color: '#604a44', rough: 0.7 }, LACQUER, 0.9, 0.22) },
    legL: { at: [0, -0.2, -0.32], share: 'reaper/leg', make: strongLeg({ color: '#604a44', rough: 0.7 }, LACQUER, 0.9, 0.22) },
  },
  storm_twins_0: twinRig(PALETTE.volt, PALETTE.voltBright),
  storm_twins_1: twinRig(PALETTE.frostDeep, PALETTE.frostBright),
  crimson_sovereign: {
    body: { at: [0, 1.35, 0], make: (b) => {
      b.add(sculpt((s) => s.egg([0, 0.5, 0], [0.19, 0.21, 0.26]).egg([0, 0.2, 0], [0.13, 0.2, 0.15], SEAT, 0.12).egg([0, 0.02, 0], [0.18, 0.12, 0.21], SEAT, 0.08).limb([0, 0.68, -0.24], [0, 0.68, 0.24], 0.085, 0.085), 0.032), WINE_DARK);
      b.add(sculpt((s) => s.limb([0, 0.68, 0], [0.02, 0.94, 0], 0.085, 0.068).egg([0.05, 0.68, 0], [0.12, 0.08, 0.15], SEAT, 0.05), 0.028), { color: '#d9b3a4', rough: 0.5, glow: 0.05 });
      b.add(sculpt((s) => s.both((q, m) => q.egg([0.1, 0.52, 0.09 * m], [0.115, 0.115, 0.12])).egg([0.04, 0.28, 0], [0.12, 0.17, 0.14], SEAT, 0.09), 0.026), WINE_PLATE);
      b.add(gem(0.06, 2), glow(PALETTE.crimson, 5), [0.19, 0.56, 0], SEAT, [0.7, 1.7, 0.9]);
      for (const m of [1, -1]) {
        b.add(lock([[0.2, 0.62, 0.02 * m], [0.2, 0.65, 0.11 * m], [0.11, 0.66, 0.21 * m]], 0.016, 0.014, [1, 0.4, 0], { root: 0.8 }), GOLD);
        b.add(lock([[0.18, 0.42, 0.01 * m], [0.17, 0.32, 0.07 * m], [0.1, 0.2, 0.13 * m]], 0.014, 0.014, [1, 0, 0], { root: 0.8 }), GOLD);
        pauldron(b, [-0.02, 0.68, 0.3 * m], m, 0.2, 4, WINE_PLATE);
        for (let i = 0; i < 2; i++) horn(b, [[-0.04 - i * 0.05, 0.82 - i * 0.06, (0.34 + i * 0.06) * m], [-0.08, 1.02 - i * 0.08, (0.5 + i * 0.1) * m], [-0.18, 1.22 - i * 0.18, (0.5 + i * 0.16) * m]], 0.042, GOLD);
        // Hip plates over the gown
        for (let i = 0; i < 3; i++) leaf(b, [[0.14 - i * 0.14, 0.04, (0.2 - i * 0.01) * m], [0.18 - i * 0.18, -0.22, 0.36 * m], [0.16 - i * 0.24, -0.6, 0.46 * m]], 0.115, [0.5 - i * 0.45, 0.2, m], WINE_PLATE, GOLD, 0.013);
      }
      // Layered gown and a standing collar
      b.add(skirt([[0.17, 0.06], [0.33, -0.2], [0.5, -0.7], [0.8, -1.26]], { folds: 13, depth: 0.09, seg: 96 }), WINE_DARK, SEAT, SEAT, 1, GOLD);
      b.add(skirt([[0.19, 0.07], [0.36, -0.18], [0.53, -0.62], [0.78, -1.08]], { gap: 1.2, folds: 11, depth: 0.09, seg: 96 }), WINE, SEAT, SEAT, 1, GOLD);
      b.add(torus(0.18, 0.028, Math.PI * 2, 36), GOLD, [0, 0.06, 0], FLAT, [1, 1.12, 1]);
      for (let i = -3; i <= 3; i++) {
        const a = Math.PI + i * 0.36;
        const x = Math.cos(a), z = Math.sin(a);
        leaf(b, [[x * 0.12, 0.72, z * 0.17], [x * 0.24, 0.95, z * 0.31], [x * 0.38, 1.28 - Math.abs(i) * 0.07, z * 0.46]], 0.07, [-x, 0.3, -z], WINE_PLATE, GOLD, 0.011);
      }
    } },
    head: { at: [0.03, 1.05, 0], make: (b) => {
      const skin: Surface = { color: '#e0bfb1', rough: 0.45, glow: 0.05, kind: 'skin' };
      const hair: Surface = { color: '#5c0b1a', rough: 0.36, kind: 'hair' };
      const hairLight: Surface = { color: '#a81d36', rough: 0.32, kind: 'hair' };
      const skull = new Sculpt(0.05);
      skull.egg([0, 0.08, 0], [0.155, 0.175, 0.145]).egg([0.06, -0.02, 0], [0.095, 0.095, 0.085], SEAT, 0.08).egg([0.105, -0.085, 0], [0.034, 0.03, 0.03], SEAT, 0.06).egg([0.156, 0.02, 0], [0.012, 0.02, 0.01], SEAT, 0.025);
      b.add(skull.mesh(0.018), skin);
      const on = (y: number, z: number, lift = 0.004): P3 => {
        const { pos, normal } = skull.front(y, z);
        return [pos[0] + normal.x * lift, pos[1] + normal.y * lift, pos[2] + normal.z * lift];
      };
      for (const m of [1, -1]) {
        b.add(lock([on(0.048, 0.03 * m), on(0.05, 0.062 * m), on(0.062, 0.1 * m)], 0.0165, 0.006, [1, 0, 0.4 * m], { root: 0.3, bulge: 0.45 }), glow(PALETTE.crimson, 4));
        b.add(lock([on(0.058, 0.026 * m, 0.007), on(0.072, 0.06 * m, 0.007), on(0.084, 0.115 * m, 0.007)], 0.0085, 0.006, [1, 0, 0.4 * m], { root: 0.4, bulge: 0.5 }), VOID);
        b.add(lock([on(0.092, 0.024 * m), on(0.112, 0.06 * m), on(0.118, 0.1 * m)], 0.006, 0.005, [1, 0, 0.4 * m], { root: 0.6 }), hair);
        // Long swept hair
        for (const [z, w, len] of [[0.1, 0.05, 0.62], [0.135, 0.06, 0.8], [0.1, 0.075, 1.0]] as const) {
          const back = len - 0.6;
          b.add(lock([[0.05 - back * 0.3, 0.24, 0.03 * m], [0.03 - back * 0.4, 0.16, (z + 0.06) * m], [-0.02 - back * 0.5, -0.12, (z + 0.07) * m], [-0.1 - back * 0.7, -len, (z + 0.12) * m]], w, w * 0.4, [0.3 - back * 2, 0.2, m], { bulge: 0.4, seg: 14, shade: 0.6 }), hair);
          b.add(lock([[0.055 - back * 0.3, 0.25, 0.035 * m], [0.03 - back * 0.4, 0.165, (z + 0.075) * m], [-0.02 - back * 0.5, -0.12, (z + 0.09) * m], [-0.1 - back * 0.7, -len * 0.9, (z + 0.14) * m]], w * 0.3, w * 0.25, [0.3 - back * 2, 0.2, m], { bulge: 0.4, seg: 14 }), hairLight);
        }
        b.add(lock([[0.06, 0.245, 0.01 * m], [0.15, 0.2, 0.05 * m], [0.165, 0.12, 0.105 * m], [0.12, 0.0, 0.14 * m]], 0.036, 0.016, [1, 0.4, 0.3 * m], { seg: 12, shade: 0.6 }), hair);
      }
      b.add(sculpt((s) => s.egg([-0.035, 0.11, 0], [0.165, 0.165, 0.165]).carve([0.17, 0.0, 0], [0.17, 0.17, 0.135]), 0.024), hair);
      for (const z of [-0.09, 0, 0.09]) b.add(lock([[-0.08, 0.24, z * 0.5], [-0.22, 0.12, z], [-0.26, -0.3, z * 1.3], [-0.36, -0.95, z * 1.6]], 0.085, 0.03, [-1, 0.2, 0], { bulge: 0.4, seg: 14, shade: 0.6 }), hair);
      b.add(lock([on(-0.045, -0.022), on(-0.049, 0), on(-0.045, 0.022)], 0.008, 0.005, [1, 0, 0], { root: 0.2, tip: 0.15, bulge: 0.5 }), { color: '#8c0f22', rough: 0.3 });
      // Slender gold crown
      b.add(torus(0.158, 0.015, Math.PI * 2, 40), GOLD, [-0.01, 0.185, 0], [Math.PI / 2, 0.12, 0]);
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * Math.PI * 2;
        const x = Math.cos(a), z = Math.sin(a), h = 0.15 + Math.max(0, x) * 0.16;
        horn(b, [[x * 0.158 - 0.01, 0.185, z * 0.158], [x * 0.19 - 0.01, 0.185 + h * 0.6, z * 0.19], [x * 0.18 - 0.02, 0.185 + h, z * 0.18]], 0.02, GOLD);
      }
      b.add(gem(0.03, 2), glow(PALETTE.crimson, 5), [0.158, 0.215, 0], SEAT, [0.7, 1.5, 1]);
    } },
    armR: { at: [0.0, 0.67, 0.3], make: sovereignArm(1) },
    armL: { at: [0.0, 0.67, -0.3], make: sovereignArm(-1) },
    orbit: { at: [-0.5, 0.75, 0], make: (b) => {
      b.add(torus(0.98, 0.018, Math.PI * 2, 80), GOLD, SEAT, [0, Math.PI / 2, 0]);
      b.add(torus(0.88, 0.014, Math.PI * 2, 80), glow(PALETTE.crimson, 3.4), SEAT, [0, Math.PI / 2, 0]);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const y = Math.sin(a), z = Math.cos(a), len = i % 3 ? 1.12 : 1.34;
        b.add(lock([[0, y * 0.86, z * 0.86], [0, y * 1.0, z * 1.0], [0, y * len, z * len]], i % 3 ? 0.035 : 0.055, 0.016, [1, 0, 0], { root: 0.2, bulge: 0.4 }), i % 3 ? GOLD : glow(PALETTE.crimson, 3));
      }
    } },
  },
};

/** Sculpts every enemy and boss; doing this mid-fight would cost a frame. */
export const enemyJobs = (has: (id: string) => boolean = () => false): SculptJob[] =>
  Object.entries({ ...ENEMY_RIGS, ...BOSS_RIGS }).filter(([key]) => !has(key)).flatMap(([key, def]) => rigJobs(key, def));

/** Everyone who may have a rigged model, in the order the acts bring them on. */
export const ENEMY_MODEL_IDS = [...new Set(['thrall', 'acolyte', 'crusher', 'iron_reaper', ...Object.keys(ENEMY_RIGS), ...Object.keys(BOSS_RIGS)])];

const HOVERS = new Set<string>(['acolyte', 'obelisk', 'wraith', 'storm_twins', 'crimson_sovereign']);
const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(0, 0, 1);
const DEATH_TIME = 0.55;

function rigKey(e: EnemyInstance): string {
  return e.defId === 'storm_twins' ? `storm_twins_${e.bossTwinIndex ?? 0}` : e.defId;
}

export class EnemyModel {
  readonly root = new THREE.Group();
  readonly uid: number;
  private readonly rig: Rig | null;
  private readonly actor: GlbActor | null;
  private swings = 0;
  private wasBusy = false;
  private readonly uniforms: ActorUniforms;
  /** Only sculpted figures need it; rigged models bring their own. */
  private readonly material: THREE.MeshStandardMaterial | null;
  private readonly baseScale: number;
  private readonly bodyY: number;
  private yaw: number;
  private phase = Math.random() * 6;
  private spawnT = 0;
  private deathT = 0;
  private readonly fling = new THREE.Vector3();
  private deathSpan = DEATH_TIME;
  /** Set while the body is in two pieces: where its upper half is, and where that half is going. */
  private sliced: { shift: THREE.Vector3; v: THREE.Vector3 } | null = null;
  private tumble = 0;
  private guard = 0;
  private twist = 0;
  private flinch = 0;
  private lastFlash = 0;
  private stride = 0;
  private sway = 0;
  private wasStunned = false;
  private readonly gait: Gait;
  private readonly balance: Balance;

  constructor(e: EnemyInstance) {
    // Blood-gold edges for the enemy, cold silver for the hero
    const rim = e.elite ? PALETTE.gold : '#a8604a';
    const key = rigKey(e);
    const asset = glbLibrary.get(key);
    const own = asset ? null : createActorMaterial(rim);
    this.material = own?.material ?? null;
    const uniforms = (this.uniforms = own?.uniforms ?? actorUniforms(rim));
    this.uid = e.uid;
    uniforms.uFill.value = e.isBoss ? 0.3 : 0.14;
    this.actor = asset && new GlbActor(asset, uniforms);
    if (this.actor) {
      this.root.add(this.actor.root);
      // Painted textures are darker than the sculpted figures' flat colours
      uniforms.uFill.value = e.isBoss ? 0.55 : 0.38;
    }
    this.rig = this.actor ? null : buildRig(key, e.isBoss ? BOSS_RIGS[key] : ENEMY_RIGS[e.defId as EnemyArchetypeId], this.material!, this.root);
    const baseRadius = e.isBoss && e.bossId ? getBossDef(e.bossId).radius : getEnemyDef(e.defId as EnemyArchetypeId).radius;
    this.baseScale = e.radius / baseRadius;
    this.bodyY = this.rig?.body.position.y ?? 0;
    this.yaw = e.facing;
    this.gait = new Gait({ start: 18, stop: 9, full: 70 * this.baseScale });
    this.balance = new Balance(e.isBoss ? 0.8 : 1.2);
  }

  /** World height of the model, used to place health bars and text. */
  get height(): number {
    return (this.actor ? this.actor.height * 1.1 + 0.1 : this.bodyY + 1.15) * this.baseScale;
  }

  get dead(): boolean {
    return this.deathT >= this.deathSpan;
  }

  /** How this body goes: cut in two, shattered at once, or burnt away in the killer's colour. */
  fall(style: KillStyle, angle: number, cut: boolean, isBoss: boolean): void {
    const hot = KILL_LOOKS[style].hot;
    this.uniforms.uEdge.value.set(hot).multiplyScalar(style === 'frost' ? 1.6 : 3.2);
    if (style === 'frost') this.deathSpan = 0.16;
    else if (isBoss) this.deathSpan = 1.1;
    else if (cut && this.actor) {
      const side = angle + Math.PI / 2;
      const tilt = Math.random() < 0.5 ? 0.5 : -0.5;
      const normal = new THREE.Vector3(Math.cos(side) * tilt, 0.87, Math.sin(side) * tilt).normalize();
      const through = this.root.position.clone();
      through.y += this.height * 0.5;
      // The upper half slides down the slope of the cut and away from the blow
      const v = new THREE.Vector3(Math.cos(side) * tilt * 4.4 + Math.cos(angle) * 2.3, 2.3, Math.sin(side) * tilt * 4.4 + Math.sin(angle) * 2.3);
      this.sliced = { shift: this.actor.sever(normal, through), v };
      this.deathSpan = 0.72;
    } else this.deathSpan = style === 'ember' ? 0.8 : DEATH_TIME;
  }

  /** Sends the body flying with the force of the killing blow (arena pixels per second). */
  launch(vx: number, vy: number): void {
    const v = Math.hypot(vx, vy);
    if (v < 40 || this.sliced) return;
    const k = Math.min(1, 520 / v) / 40;
    this.fling.set(vx * k, 2.2 + Math.min(3.4, v / 150), vy * k);
    this.tumble = (Math.random() < 0.5 ? -1 : 1) * Math.min(7, v / 60);
  }

  /** Plays the dissolve after the simulation has dropped this enemy. */
  updateDeath(dt: number): void {
    if (this.deathT === 0) this.actor?.capture(0.09);
    this.deathT += dt;
    const t = clamp(this.deathT / this.deathSpan, 0, 1);
    if (this.sliced) {
      // Both halves hold the pose they were cut in, and only burn away once the eye has caught the cut
      this.uniforms.uDissolve.value = clamp((t - 0.35) / 0.65, 0, 1);
      this.uniforms.uFlash.value = Math.max(0, 1 - this.deathT / 0.05) * 0.5;
      const { shift, v } = this.sliced;
      v.y -= dt * 8;
      shift.addScaledVector(v, dt);
      shift.y = Math.max(-this.height * 0.42, shift.y);
      return;
    }
    this.uniforms.uDissolve.value = t;
    if (this.actor) {
      const clip = this.actor.clip('death');
      this.actor.play('upper', clip, { at: t * 0.5 });
      this.actor.play('lower', clip, { at: t * 0.5 });
      this.actor.step(dt, 14);
      this.actor.settle(dt);
    }
    if (this.tumble === 0) {
      this.root.position.y += dt * 0.35;
      this.root.rotation.z = t * 0.35;
      return;
    }
    this.fling.y -= dt * 11;
    this.root.position.addScaledVector(this.fling, dt);
    this.root.position.y = Math.max(0.1, this.root.position.y);
    // Bodies stop at the walls instead of sailing through them
    this.root.position.x = clamp(this.root.position.x, -HALF_W, HALF_W);
    this.root.position.z = clamp(this.root.position.z, -HALF_D, HALF_D);
    this.root.rotation.z += dt * this.tumble;
    this.root.rotation.x += dt * this.tumble * 0.6;
  }

  update(e: EnemyInstance, time: number, dt: number): void {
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

    if (this.actor) this.drive(this.actor, e, windup, t, time, step);
    else if (this.rig) this.poseRig(this.rig, e, speed, windup, attack, time, step);

    const exposed = e.exposedTimer ? clamp(e.exposedTimer * 3, 0, 1) * (0.09 + Math.sin(time * 16) * 0.05) : 0;
    const struck = clamp(e.hitFlash / 0.14, 0, 1) * 0.85;
    this.uniforms.uFlashColor.value.set(struck > exposed ? '#ffffff' : PALETTE.gold);
    this.uniforms.uFlash.value = Math.max(struck, exposed);
    if (e.hitFlash > this.lastFlash + 0.02) this.flinch = e.isBoss ? 0.35 : e.elite ? 0.6 : 1;
    this.lastFlash = e.hitFlash;
    this.uniforms.uFrost.value = lerp(this.uniforms.uFrost.value, frozen ? 1 : e.chillTimer > 0 ? 0.45 : 0, damp(12, dt));
    this.uniforms.uGlow.value = 1 + windup * 1.3 + (e.isBoss ? (e.bossPhase - 1) * 0.4 : 0) - (stunned ? 0.7 : 0);
  }

  /** Chooses clips for a rigged model from what the simulation says the enemy is doing. */
  private drive(a: GlbActor, e: EnemyInstance, windup: number, t: number, time: number, dt: number): void {
    const striking = e.state === 'attack';
    const busy = e.state === 'windup' || striking;
    const stunned = e.state === 'stunned';
    if (busy && !this.wasBusy) {
      this.swings++;
      a.capture(0.1);
    } else if (stunned !== this.wasStunned) a.capture(0.11);
    this.wasBusy = busy;
    this.wasStunned = stunned;

    const g = this.gait;
    g.update(e.vx, e.vy, this.yaw, dt);
    const idle = a.clip('idle');
    const run = a.clip('run') ?? idle;
    const warden = e.defId === 'warden';
    let rate = 11;
    a.play('lower', idle);
    a.play('upper', idle);
    a.play('lower', run, { speed: run === idle ? 1 : g.pace, weight: g.blend });
    // The warden keeps his shield up while he walks
    if (!warden) a.play('upper', run, { speed: run === idle ? 1 : g.pace, weight: g.blend });
    const clip = a.clip('attack', this.swings + e.uid);
    let twist = 0;
    if (busy || e.state === 'recover') {
      // The blow lands early in the attack state; the rest of it is follow-through
      const cut = swing(striking ? 'active' : e.state === 'windup' ? 'windup' : 'recover', striking ? Math.min(1, t * 1.4) : t);
      if (clip) {
        const at = reachToClip(clip, cut.reach, 130, 90);
        // Breathing returns while the enemy recovers, instead of a frozen last frame
        const hold = e.state === 'recover' ? 1 - 0.6 * smooth(t) : 1;
        a.play('upper', clip, { at, weight: hold });
        a.play('lower', clip, { at, weight: hold * (striking ? 1 : 1 - g.blend) });
        rate = striking ? 20 : 12;
      } else twist = cut.twist;
    } else if (stunned) {
      a.play('upper', a.clip('hit'), { at: 0.45 + Math.sin(time * 4) * 0.12 });
    }
    a.step(dt, rate);

    a.steer(g.steer);
    this.twist = lerp(this.twist, twist, damp(20, dt));
    a.turn('spine', UP, this.twist * 0.7);
    a.turn('upperArmR', UP, this.twist);
    // A blow snaps the chest and head back over whatever the body is doing
    this.flinch *= Math.exp(-dt * 11);
    if (this.flinch > 0.01) {
      a.turn('spine', SIDE, this.flinch * 0.34);
      a.turn('neck', SIDE, this.flinch * 0.22);
    }
    // Shield lowers whenever the guard is actually down, so the opening is visible
    if (warden) {
      this.guard = lerp(this.guard, stunned || e.state === 'recover' ? 1 : 0, damp(12, dt));
      a.turn('upperArmL', UP, this.guard * 1.2);
    }
    a.settle(dt);

    // Coil back, throw the weight forward, then rock upright; a hit knocks the body back a little
    const weight = e.isBoss ? 1.25 : 1;
    let lean = stunned ? 0.16 : striking ? -0.24 * (1 - t) * weight : windup * 0.14 * weight;
    if (HOVERS.has(e.defId)) lean -= 0.14 * g.blend;
    if (e.hitFlash > 0 && !busy) lean += 0.07 / weight;
    this.balance.update(e.vx, e.vy, this.yaw, dt, lean, striking ? 20 : 10);
    this.sway = lerp(this.sway, stunned ? 0.12 : 0, damp(10, dt));
    a.root.rotation.set(this.balance.bank + Math.sin(time * 5) * this.sway, 0, this.balance.lean);
  }

  /** Moves a sculpted figure, which has rigid limbs instead of a skeleton. */
  private poseRig(r: Rig, e: EnemyInstance, speed: number, windup: number, attack: number, time: number, step: number): void {
    const stunned = e.state === 'stunned';
    const sw = Math.sin(this.phase);
    const moving = (this.stride = lerp(this.stride, clamp(speed / 90, 0, 1), damp(12, step)));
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
    this.actor?.dispose();
    this.material?.dispose();
  }
}
