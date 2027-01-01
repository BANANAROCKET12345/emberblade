/**
 * Downloads for the character models. Kept free of Three.js, so the page can start fetching them
 * while the renderer chunk itself is still on its way.
 */
const files = new Map<string, Promise<ArrayBuffer>>();

export const MODEL_DIR = 'models/';

export function fetchModelFile(name: string): Promise<ArrayBuffer> {
  let job = files.get(name);
  if (!job) {
    job = fetch(MODEL_DIR + name).then((res) => {
      // A missing file may come back as the page itself (single-page fallback), so check the type too
      if (!res.ok || /text\/html/.test(res.headers.get('content-type') ?? '')) throw new Error(`${name}: not available`);
      return res.arrayBuffer();
    });
    job.catch(() => undefined);
    files.set(name, job);
  }
  return job;
}

/** Frees the downloaded bytes once the model has been parsed. */
export const releaseModelFile = (name: string): void => void files.delete(name);

/** Everything the title screen needs. A page opened from disk cannot fetch, so it does not try. */
export function prefetchTitleModels(): void {
  if (!modelsReachable()) return;
  for (const name of ['manifest.json', 'hero.glb', 'humanoid-anims.glb']) void fetchModelFile(name).catch(() => undefined);
}

export const modelsReachable = (): boolean => typeof location !== 'undefined' && /^https?:$/.test(location.protocol);
