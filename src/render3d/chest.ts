import * as THREE from 'three';
import { CursedChest, PALETTE } from '../types';
import { createActorMaterial, PartBuilder, Surface } from './parts';
import { damp, lerp, wx, wz } from './space';

const WOOD: Surface = { color: '#2b1a17', rough: 0.72 };
const IRON: Surface = { color: '#4a4340', metal: 0.9, rough: 0.42 };
const GOLD: Surface = { color: '#d9a441', metal: 0.95, rough: 0.28 };
const CURSE: Surface = { color: PALETTE.emerald, glow: 4.5 };

/** The cursed chest: sealed and pulsing, then thrown open with a column of light. */
export class ChestModel {
  readonly root = new THREE.Group();
  private readonly lid = new THREE.Group();
  private readonly glow: { value: number };
  private readonly material: THREE.Material;
  private readonly geos: THREE.BufferGeometry[];
  private open = 0;

  constructor() {
    const { material, uniforms } = createActorMaterial('#5fd6a4');
    this.material = material;
    this.glow = uniforms.uGlow;
    uniforms.uFill.value = 0.16;
    const box = new PartBuilder();
    box.add(new THREE.BoxGeometry(1.5, 0.62, 0.95, 2, 2, 2), WOOD, [0, 0.4, 0]);
    box.add(new THREE.BoxGeometry(1.3, 0.05, 0.75), CURSE, [0, 0.7, 0]);
    box.add(new THREE.BoxGeometry(1.62, 0.1, 1.07), GOLD, [0, 0.08, 0]);
    box.add(new THREE.BoxGeometry(1.58, 0.07, 1.03), GOLD, [0, 0.68, 0]);
    const lid = new PartBuilder();
    // Half barrel, hinged at the back edge
    lid.add(new THREE.CylinderGeometry(0.49, 0.49, 1.5, 28, 1, false, 0, Math.PI), WOOD, [0, 0, 0.48], [0, 0, Math.PI / 2]);
    lid.add(new THREE.BoxGeometry(1.56, 0.07, 1.0), GOLD, [0, 0.02, 0.48]);
    for (const x of [-0.62, 0, 0.62]) {
      box.add(new THREE.BoxGeometry(0.13, 0.66, 1.02), IRON, [x, 0.4, 0]);
      lid.add(new THREE.TorusGeometry(0.5, 0.045, 8, 28, Math.PI), IRON, [x, 0, 0.48], [0, Math.PI / 2, 0]);
    }
    for (const x of [-0.76, 0.76]) {
      for (const z of [-0.48, 0.48]) box.add(new THREE.OctahedronGeometry(0.13), GOLD, [x, 0.12, z]);
    }
    lid.add(new THREE.OctahedronGeometry(0.17), CURSE, [0, -0.02, 1.0], [0, 0, 0], [1, 1.35, 0.6]);
    lid.add(new THREE.TorusGeometry(0.2, 0.035, 8, 24), GOLD, [0, -0.02, 0.99]);
    this.geos = [box.build(), lid.build()];
    const base = new THREE.Mesh(this.geos[0], material);
    const top = new THREE.Mesh(this.geos[1], material);
    this.lid.add(top);
    this.lid.position.set(0, 0.72, -0.48);
    for (const m of [base, top]) m.castShadow = m.receiveShadow = true;
    this.root.add(base, this.lid);
    this.root.visible = false;
  }

  update(chest: CursedChest | null, time: number, dt: number): void {
    this.root.visible = Boolean(chest);
    if (!chest) {
      this.open = 0;
      return;
    }
    this.root.position.set(wx(chest.x), 0, wz(chest.y));
    this.open = lerp(this.open, chest.state === 'ready' ? 0 : 1, damp(7, dt));
    this.lid.rotation.x = -this.open * 1.9;
    this.glow.value = chest.state === 'done' ? 0.12 : 1 + Math.sin(time * 3.2) * 0.45 + this.open;
    // A restless rattle invites the hero to strike it
    const rattle = chest.state === 'ready' ? Math.max(0, Math.sin(time * 1.7) - 0.82) * 5 : 0;
    this.root.rotation.set(0, Math.sin(time * 46) * 0.03 * rattle, 0);
  }

  dispose(): void {
    this.geos.forEach((g) => g.dispose());
    this.material.dispose();
  }
}
