import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { actorNoise, NOISE_GLSL } from '../src/render3d/parts';
import { bakeStoneData } from '../src/render3d/stoneBake';
import { offerStoneData, takeStoneData } from '../src/render3d/stoneCache';
import { bakeStoneMaps } from '../src/render3d/textures';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('stone textures baked ahead of the renderer', () => {
  it('bakes the same maps every time, at the size asked for', () => {
    const a = bakeStoneData(64);
    const b = bakeStoneData(64);
    expect(a.size).toBe(64);
    for (const key of ['albedo', 'normal', 'orm'] as const) {
      expect(a[key].length).toBe(64 * 64 * 4);
      expect(Array.from(a[key])).toEqual(Array.from(b[key]));
    }
    // Real stone, not a flat fill
    expect(new Set(a.albedo).size).toBeGreaterThan(40);
  });

  it('hands a baked set to the first taker of that size only', () => {
    const data = bakeStoneData(32);
    offerStoneData(data);
    expect(takeStoneData(32)).toBe(data);
    expect(takeStoneData(32)).toBeNull();
    offerStoneData(data);
    expect(takeStoneData(64)).toBeNull();
    expect(takeStoneData(32)).toBeNull();
  });

  it('builds textures from the worker copy when there is one, and bakes otherwise', () => {
    const data = bakeStoneData(32);
    offerStoneData(data);
    const fromWorker = bakeStoneMaps(32, 1);
    expect(fromWorker.map.image.data).toBe(data.albedo);
    const own = bakeStoneMaps(32, 1);
    expect(own.map.image.data).not.toBe(data.albedo);
    expect(Array.from(own.normalMap.image.data as Uint8Array)).toEqual(Array.from(data.normal));
  });
});

describe('noise for character shaders', () => {
  it('reads one texture instead of hashing, which keeps the shaders quick to compile', () => {
    expect(NOISE_GLSL).toContain('uniform sampler2D uNoise3');
    expect(NOISE_GLSL).toContain('textureLod(uNoise3');
    expect(NOISE_GLSL).not.toMatch(/\beh\(/);
  });

  it('stores the next slice in green: red shifted by (37, 17), wrapping', () => {
    const { data, width, height } = actorNoise.value.image as { data: Uint8Array; width: number; height: number };
    expect([width, height]).toEqual([256, 256]);
    for (const [x, y] of [[0, 0], [5, 9], [230, 250], [255, 255]]) {
      const green = data[(y * 256 + x) * 4 + 1];
      const red = data[(((y + 17) & 255) * 256 + ((x + 37) & 255)) * 4];
      expect(green).toBe(red);
    }
    expect(new Set(data.filter((_, i) => i % 4 === 0)).size).toBeGreaterThan(200);
  });
});

describe('menu before stage', () => {
  it('fades the loading screen for as long as the script waits before building the stage', () => {
    const fade = /\.boot-screen \{[^}]*transition: opacity ([\d.]+)s/.exec(read('index.html'));
    const wait = /const BOOT_FADE_MS = (\d+);/.exec(read('src/main.ts'));
    expect(fade && wait).toBeTruthy();
    expect(Number(fade![1]) * 1000).toBe(Number(wait![1]));
  });

  it('names the stage files in the built page at low priority, and the fonts at normal priority', () => {
    const config = read('vite.config.ts');
    expect(config).toContain("rel: 'modulepreload', crossorigin: true, fetchpriority: 'low'");
    expect(config).toContain("as: 'fetch', crossorigin: true, fetchpriority: 'low'");
    expect(config).toMatch(/as: 'font', type: 'font\/woff2', crossorigin: true, href/);
    for (const name of ['manifest.json', 'hero.glb', 'humanoid-anims.glb']) expect(config).toContain(`'${name}'`);
  });

  it('keeps a start pressed during loading instead of dropping it', () => {
    const main = read('src/main.ts');
    expect(main).toContain("document.documentElement.dataset.stage = 'queued'");
    // Every way into a run goes through the gate
    const direct = main.split(' enterRun(').length - 1;
    expect(direct).toBe(3);
    expect(main).not.toMatch(/onStartRun: \(\) => \{[^}]*\n\s*controller\.startNewRun\(\);\n\s*syncAll\(true\);\n\s*\},/);
  });
});
