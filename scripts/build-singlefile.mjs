import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');
const distDir = path.join(projectRoot, 'dist');

const DEFAULT_OUTPUT = path.join(projectRoot, 'dist', 'emberblade-standalone.html');

const outputPath = process.argv[2] ? path.resolve(process.argv[2]) : DEFAULT_OUTPUT;

function resolveLocalAsset(hrefOrSrc) {
  if (!hrefOrSrc || /^https?:\/\//i.test(hrefOrSrc) || hrefOrSrc.startsWith('data:')) {
    return null;
  }
  const clean = hrefOrSrc.replace(/^\.\//, '').replace(/^\/+/, '');
  const fullPath = path.resolve(distDir, clean);
  if (!fullPath.startsWith(distDir + path.sep)) {
    throw new Error(`Refusing to inline path outside dist/: ${hrefOrSrc}`);
  }
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Referenced dist asset not found: ${fullPath}`);
  }
  return fullPath;
}

function escapeInlineScript(js) {
  return js.replace(/<\/script/gi, '<\\/script');
}

function escapeInlineStyle(css) {
  return css.replace(/<\/style/gi, '<\\/style');
}

function buildSingleFile() {
  const indexPath = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexPath)) {
    throw new Error(`Missing ${indexPath}. Run "npm run build" first.`);
  }

  const chunks = fs.readdirSync(path.join(distDir, 'assets')).filter((f) => f.endsWith('.js'));
  if (chunks.length > 1) {
    throw new Error('dist/ has split chunks that cannot be inlined. Run "npm run build:single" instead.');
  }

  let html = fs.readFileSync(indexPath, 'utf8');

  // Remove modulepreload links for local assets (since JS is being inlined)
  html = html.replace(
    /<link\b[^>]*\brel=["']modulepreload["'][^>]*>/gi,
    (tag) => {
      const hrefMatch = tag.match(/\bhref=["']([^"']+)["']/i);
      if (hrefMatch && resolveLocalAsset(hrefMatch[1])) {
        return '';
      }
      return tag;
    }
  );

  // Inline local stylesheets
  html = html.replace(
    /<link\b[^>]*\brel=["']stylesheet["'][^>]*>/gi,
    (tag) => {
      const hrefMatch = tag.match(/\bhref=["']([^"']+)["']/i);
      if (!hrefMatch) return tag;
      const assetPath = resolveLocalAsset(hrefMatch[1]);
      if (!assetPath) return tag;
      const css = fs.readFileSync(assetPath, 'utf8');
      return `<style>\n${escapeInlineStyle(css)}\n</style>`;
    }
  );

  // Inline local SVG/icon data URIs if any local favicon exists
  html = html.replace(
    /<link\b[^>]*\brel=["'](?:shortcut )?icon["'][^>]*>/gi,
    (tag) => {
      const hrefMatch = tag.match(/\bhref=["']([^"']+)["']/i);
      if (!hrefMatch) return tag;
      const assetPath = resolveLocalAsset(hrefMatch[1]);
      if (!assetPath) return tag;
      const ext = path.extname(assetPath).toLowerCase();
      const mime =
        ext === '.svg'
          ? 'image/svg+xml'
          : ext === '.png'
            ? 'image/png'
            : ext === '.ico'
              ? 'image/x-icon'
              : 'application/octet-stream';
      const b64 = fs.readFileSync(assetPath).toString('base64');
      return tag.replace(hrefMatch[1], `data:${mime};base64,${b64}`);
    }
  );

  // Inline local scripts
  html = html.replace(
    /<script\b([^>]*)>\s*<\/script>/gi,
    (tag, attrs) => {
      const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
      if (!srcMatch) return tag;
      const assetPath = resolveLocalAsset(srcMatch[1]);
      if (!assetPath) return tag;
      const js = fs.readFileSync(assetPath, 'utf8');
      const isModule = /\btype=["']module["']/i.test(attrs);
      const typeAttr = isModule ? ' type="module"' : '';
      return `<script${typeAttr}>\n${escapeInlineScript(js)}\n</script>`;
    }
  );

  // Sanity check: ensure no lingering ./assets/ references
  const leftoverAssets = html.match(/(?:src|href)=["']\.?\/?assets\/[^"']+["']/gi);
  if (leftoverAssets && leftoverAssets.length > 0) {
    throw new Error(`Unresolved local asset references remain: ${leftoverAssets.join(', ')}`);
  }

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, html, 'utf8');

  const stats = fs.statSync(outputPath);
  const kb = (stats.size / 1024).toFixed(1);
  console.log(`Single-file bundle written to ${outputPath} (${kb} KB)`);
}

buildSingleFile();
