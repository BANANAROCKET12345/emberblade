import type { QualityPreset } from '../types';
import { offerStoneData } from './stoneCache';
import StoneWorker from './stoneWorker?worker&inline';
import type { StoneData } from './stoneBake';

/**
 * Work the 3D renderer needs that does not need Three.js. It starts with the page, so it overlaps
 * the download of the renderer instead of queueing behind it.
 */

export interface EarlyGl {
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
}

/** What the renderer asks of its context; an early one must match, since a canvas keeps its first. */
export const GL_ATTRIBUTES: WebGLContextAttributes = {
  alpha: false,
  depth: true,
  stencil: false,
  antialias: false,
  premultipliedAlpha: true,
  preserveDrawingBuffer: false,
  powerPreference: 'high-performance',
  failIfMajorPerformanceCaveat: false,
};

let gl: EarlyGl | null = null;

/**
 * Opens the WebGL context ahead of the renderer. A laptop may take a second to wake its fast GPU
 * for this, and the screen does not update meanwhile, so it is called once the title menu is on
 * screen: the wait then overlaps the renderer's download instead of following it.
 */
export function openEarlyGl(): void {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2', GL_ATTRIBUTES);
    gl = context ? { canvas, context } : null;
  } catch {
    gl = null;
  }
}

export function takeEarlyGl(): EarlyGl | null {
  const taken = gl;
  gl = null;
  return taken;
}

/** Stone texture edge per quality tier; the renderer's tier table reads the same numbers. */
export const STONE_SIZE = { high: 1024, medium: 512, low: 512 } as const;

export function stoneSizeFor(quality: QualityPreset, mobile: boolean): number {
  return STONE_SIZE[quality === 'auto' ? (mobile ? 'medium' : 'high') : quality];
}

let stone: Promise<void> = Promise.resolve();

/** Bakes the floor and wall textures on a worker thread. Any failure just leaves the renderer to bake them itself. */
export function startStoneBake(size: number): void {
  stone = new Promise<void>((resolve) => {
    let worker: Worker | null = null;
    const done = (data: StoneData | null): void => {
      offerStoneData(data);
      worker?.terminate();
      resolve();
    };
    try {
      worker = new StoneWorker();
      worker.onmessage = (e: MessageEvent<StoneData>) => done(e.data);
      worker.onerror = () => done(null);
      worker.postMessage(size);
      // A stalled worker must not hold the stage back
      window.setTimeout(() => done(null), 4000);
    } catch {
      done(null);
    }
  });
}

export function stoneBakeSettled(): Promise<void> {
  return stone;
}
