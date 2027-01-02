import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (path: string): string => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const html = read('index.html');
const overlays = read('src/ui/overlays.ts');
const css = read('src/menus.css');

describe('menu polish', () => {
  it('loads the menu styles after the skin they refine', () => {
    const main = read('src/main.ts');
    expect(main.indexOf("import './menus.css'")).toBeGreaterThan(main.indexOf("import './ui.css'"));
    expect(css).toMatch(/@layer skin \{/);
  });

  it('gives the pause menu one primary action and four equal ones', () => {
    const actions = html.slice(html.indexOf('class="pause-actions"'), html.indexOf('</section>', html.indexOf('class="pause-actions"')));
    const classes = [...actions.matchAll(/<button id="(btn-pause-[a-z]+)"[^>]*class="btn ([a-z-]+)"/g)].map((m) => [m[1], m[2]]);
    expect(classes).toEqual([
      ['btn-pause-resume', 'btn-crimson'],
      ['btn-pause-codex', 'btn-stone'],
      ['btn-pause-settings', 'btn-stone'],
      ['btn-pause-restart', 'btn-stone'],
      ['btn-pause-title', 'btn-stone'],
    ]);
  });

  it('keeps the full name of each codex tab for screen readers when the label is shortened', () => {
    const tabs = [...html.matchAll(/class="codex-tab" data-tab="([a-z]+)" aria-label="([^"]+)"/g)].map((m) => m[1]);
    expect(tabs).toEqual(['weapons', 'boons', 'chaos', 'bestiary']);
    expect(html.match(/class="tab-more"/g)?.length).toBe(5);
    expect(css).toMatch(/\.codex-tab \.tab-more \{ display: none; \}/);
  });

  it('draws its own switches instead of the browser checkbox', () => {
    expect(css).toMatch(/\.toggle-input \{\s+appearance: none;/);
    expect(css).toMatch(/\.toggle-input:focus-visible/);
    expect(html.match(/type="checkbox" class="toggle-input"/g)?.length).toBeGreaterThan(5);
  });

  it('says how much blood ash an upgrade still needs rather than only greying it out', () => {
    expect(overlays).toContain('还差 ${cost - ash}');
    expect(overlays).not.toContain('尚未强化');
    expect(overlays).toMatch(/cost === null \|\| short \? 'disabled'/);
  });

  it('leads the end summary with the style rank and the score', () => {
    const summary = overlays.slice(overlays.indexOf('this.endTelemetry.innerHTML'), overlays.indexOf('const chips: string[]'));
    expect(summary.indexOf('end-rank')).toBeLessThan(summary.indexOf("cell('抵达关卡'"));
    expect(summary.indexOf('end-score')).toBeLessThan(summary.indexOf("cell('抵达关卡'"));
    expect(summary.match(/cell\('/g)?.length).toBe(6);
    for (const rank of ['C', 'B', 'A', 'S', 'SSS']) expect(css).toContain(`.end-rank[data-rank='${rank}']`);
  });

  it('gives every codex entry a medal', () => {
    const codex = overlays.slice(overlays.indexOf('private renderCodexContent'), overlays.indexOf('private syncSettingsInputs'));
    expect(codex).not.toContain('<article class="codex-card" style="--entry-accent: ${w');
    expect(codex.match(/<article class="codex-card"/g)?.length).toBe(1);
    expect(codex.match(/\bentry\(/g)?.length).toBeGreaterThanOrEqual(9);
  });
});
