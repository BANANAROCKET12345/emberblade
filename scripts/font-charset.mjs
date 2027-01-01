// Collects every character the display fonts must contain: headings, names, buttons, banners and arena text.
import fs from 'node:fs';

const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const cjk = (s) => s.match(/[　-〿一-鿿＀-￯·—×…「」]/g) ?? [];
const chars = new Set(cjk('一二三四五六七八九十百千万'));
const take = (s) => cjk(s).forEach((c) => chars.add(c));

for (const f of ['boons', 'weapons', 'enemies', 'upgrades', 'arenas', 'rooms']) {
  const src = read(`src/data/${f}.ts`);
  for (const m of src.matchAll(/\b(?:name|title|label|tag|playstyle|ultName|brief):\s*'([^']*)'/g)) take(m[1]);
}
for (const m of read('src/types.ts').matchAll(/\b(?:name|patron):\s*'([^']*)'/g)) take(m[1]);
for (const f of ['src/engine/gameController.ts', 'src/engine/ai.ts', 'src/render3d/renderer3d.ts', 'src/render3d/killFx.ts', 'src/render3d/overlay.ts']) {
  for (const m of read(f).replace(/\/\/.*|\/\*[\s\S]*?\*\//g, '').matchAll(/'[^'\n]*'|`[^`]*`/g)) take(m[0]);
}
const page = read('index.html');
for (const m of page.matchAll(/<(h1|h2|h3|button|strong)\b[\s\S]*?<\/\1>/g)) take(m[0].replace(/<[^>]*>/g, ''));
take(read('src/ui/overlays.ts').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''));
take(read('src/main.ts').replace(/\/\/.*|\/\*[\s\S]*?\*\//g, ''));

export const charset = [...chars].sort().join('');
if (process.argv[1]?.endsWith('font-charset.mjs')) process.stdout.write(charset);
