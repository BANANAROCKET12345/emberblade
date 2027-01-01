import { createHash } from 'node:crypto';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const distDir = path.resolve(__dirname, 'dist');

const port = Number(process.env.PORT) || 8080;
const host = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/plain; charset=utf-8',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
};

const COMPRESSIBLE = new Set(['.html', '.js', '.mjs', '.css', '.json', '.svg', '.txt']);
const brotli = promisify(zlib.brotliCompress);
const gzip = promisify(zlib.gzip);
/** Compressed copies, kept in memory: the build never changes while the server runs. */
const compressed = new Map();

function pickEncoding(header = '') {
  const accepts = (name) => header.split(',').some((part) => {
    const [token, ...params] = part.trim().toLowerCase().split(';');
    return token === name && !params.some((p) => /^\s*q=0(\.0*)?\s*$/.test(p));
  });
  return accepts('br') ? 'br' : accepts('gzip') ? 'gzip' : null;
}

function compress(filePath, encoding, data) {
  const key = `${encoding}:${filePath}`;
  let job = compressed.get(key);
  if (!job) {
    job = encoding === 'br'
      ? brotli(data, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 9, [zlib.constants.BROTLI_PARAM_SIZE_HINT]: data.length } })
      : gzip(data, { level: 9 });
    job.catch(() => compressed.delete(key));
    compressed.set(key, job);
  }
  return job;
}

/** Files that keep their name when they change, so browsers have to ask whether their copy is current. */
const replaceable = (filePath) => filePath.startsWith(path.join(distDir, 'models') + path.sep);

function sendFile(req, res, filePath, isIndex = false) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const cacheControl = isIndex
    ? 'no-cache, no-store, must-revalidate'
    : replaceable(filePath)
      ? 'public, no-cache'
      : 'public, max-age=31536000, immutable';

  fs.readFile(filePath, async (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const headers = {
      'Content-Type': contentType,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    };
    if (replaceable(filePath)) {
      headers.ETag = `"${createHash('sha1').update(data).digest('base64url')}"`;
      if (req.headers['if-none-match']?.split(',').some((tag) => tag.trim().replace(/^W\//, '') === headers.ETag)) {
        res.writeHead(304, headers);
        res.end();
        return;
      }
    }
    let body = data;
    if (COMPRESSIBLE.has(ext)) {
      headers.Vary = 'Accept-Encoding';
      const encoding = pickEncoding(req.headers['accept-encoding']);
      if (encoding) {
        try {
          body = await compress(filePath, encoding, data);
          headers['Content-Encoding'] = encoding;
        } catch {
          body = data; // Send it uncompressed rather than failing the request
        }
      }
    }
    headers['Content-Length'] = body.length;
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : body);
  });
}

const server = http.createServer((req, res) => {
  if (!req.url) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  // Malformed request targets such as "//" make new URL() throw; never let one request kill the process.
  let parsedUrl;
  try {
    parsedUrl = new URL(req.url, `http://localhost:${port}`);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }
  if (parsedUrl.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('ok');
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(parsedUrl.pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relativePath = decodedPath.replace(/^\/+/, '');
  const candidatePath = path.resolve(distDir, relativePath || 'index.html');

  // Guard against directory traversal outside dist/
  if (!candidatePath.startsWith(distDir + path.sep) && candidatePath !== distDir) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  fs.stat(candidatePath, (err, stats) => {
    if (!err && stats.isFile()) {
      const isIndex = path.basename(candidatePath) === 'index.html';
      sendFile(req, res, candidatePath, isIndex);
      return;
    }

    // SPA fallback to dist/index.html for non-file routes
    if (replaceable(candidatePath)) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const indexPath = path.join(distDir, 'index.html');
    sendFile(req, res, indexPath, true);
  });
});

server.listen(port, host, () => {
  console.log(`EMBERBLADE server listening on http://localhost:${port} (bound to ${host})`);
});

function shutdown() {
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
