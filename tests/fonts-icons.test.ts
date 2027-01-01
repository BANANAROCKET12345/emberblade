import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BOONS } from '../src/data/boons';
import { hasIcon } from '../src/ui/icons';
// @ts-expect-error plain script without types
import { charset } from '../scripts/font-charset.mjs';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('display lettering and icons', () => {
  it('ships every character the headings need (rebuild src/fonts when this fails)', () => {
    const shipped = new Set(read('src/fonts/charset.txt'));
    const missing = [...(charset as string)].filter((c) => !shipped.has(c));
    expect(missing.join('')).toBe('');
  });

  it('draws every icon named in the page and the boon list', () => {
    const names = [...read('index.html').matchAll(/data-icon="([^"]+)"/g)].map((m) => m[1]);
    names.push(...BOONS.map((b) => b.icon));
    expect(names.length).toBeGreaterThan(20);
    expect(names.filter((n) => !hasIcon(n))).toEqual([]);
  });

  it('keeps system emoji out of the interface', () => {
    const files = ['index.html', 'src/ui/overlays.ts', 'src/main.ts', 'src/data/boons.ts', 'src/data/weapons.ts', 'src/data/enemies.ts'];
    for (const file of files) expect(read(file).match(/\p{Extended_Pictographic}/gu) ?? [], file).toEqual([]);
  });
});
