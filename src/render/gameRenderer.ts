import { CombatEvent, GameSettings, RenderSnapshot, Vec2 } from '../types';

export interface AimTarget {
  x: number;
  y: number;
  kind: 'enemy' | 'projectile';
}

/** Contract shared by the Three.js renderer and the Canvas 2D fallback. */
export interface GameRenderer {
  resize(): void;
  clientToArena(clientX: number, clientY: number): Vec2;
  setSettings(settings: Partial<GameSettings>): void;
  setMobileMode(enabled: boolean): void;
  setAutoAimTarget(target: AimTarget | null): void;
  setPointerArenaPos(pos: Vec2 | null): void;
  ingestEvents(events: CombatEvent[], snapshot?: RenderSnapshot): void;
  resetEffects(): void;
  render(snapshot: RenderSnapshot, dt?: number): void;
  /** Finishes loading work that the title screen does not need. */
  prepareInBackground?(): void;
  destroy(): void;
}
