#!/usr/bin/env node
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, resolve, sep } from 'node:path';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.wasm': 'application/wasm',
  '.map': 'application/json; charset=utf-8',
};

function readArg(flag, fallback) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

const host = readArg('--host', process.env.HOST || '127.0.0.1');
const port = Number(readArg('--port', process.env.PORT || '8081'));
const distDir = resolve(readArg('--dir', process.env.WEB_DIST_DIR || 'apps/mobile/dist'));
const indexFile = resolve(distDir, 'index.html');

if (!existsSync(indexFile)) {
  console.error(`Missing web bundle: ${indexFile}. Run expo export --platform web first.`);
  process.exit(1);
}

const server = createServer((req, res) => {
  const method = req.method || 'GET';
  if (method !== 'GET' && method !== 'HEAD') {
    res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Method Not Allowed');
    return;
  }

  let pathname = '/';
  try {
    pathname = decodeURIComponent(new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`).pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const relPath = pathname.replace(/^\/+/, '');
  const candidate = relPath ? resolve(distDir, relPath) : indexFile;
  if (candidate !== indexFile && !candidate.startsWith(distDir + sep)) {
    res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  let fileToServe = null;
  if (existsSync(candidate) && statSync(candidate).isFile()) {
    fileToServe = candidate;
  } else {
    const htmlCandidate = resolve(distDir, `${relPath}.html`);
    if (relPath && htmlCandidate.startsWith(distDir + sep) && existsSync(htmlCandidate) && statSync(htmlCandidate).isFile()) {
      fileToServe = htmlCandidate;
    } else if (!extname(pathname)) {
      fileToServe = indexFile;
    }
  }

  if (!fileToServe) {
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = extname(fileToServe).toLowerCase();
  const isImmutableAsset = pathname.startsWith('/_expo/static/') || pathname.startsWith('/assets/');
  res.writeHead(200, {
    'content-type': MIME_TYPES[ext] || 'application/octet-stream',
    'cache-control': isImmutableAsset ? 'public, max-age=31536000, immutable' : 'no-store',
  });
  if (method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(fileToServe).pipe(res);
});

server.on('error', (err) => {
  console.error(`Failed to bind student web server on ${host}:${port}: ${err.message}`);
  process.exit(1);
});

server.listen(port, host, () => {
  console.log(`Student web SPA serving ${distDir} on http://${host}:${port}`);
});
