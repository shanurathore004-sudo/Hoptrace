// Local HTTP server: static front end + the same handlers the Vercel functions use. Zero dependencies.
import { ROOT } from './env.js'; // must be first: loads .env before other modules read settings
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { runTest, getMeta } from './handlers.js';
import { handleLogo } from './logo.js';

const PUBLIC = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png' };

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

function serveFile(res, file) {
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(buf);
  });
}

function readBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const { pathname, searchParams } = new URL(req.url, 'http://localhost');
  try {
    if (req.method === 'POST' && pathname === '/api/test') {
      let body;
      try { body = JSON.parse(await readBody(req)); } catch { return sendJson(res, 400, { error: 'Invalid JSON body' }); }
      const out = await runTest(body);
      return sendJson(res, out.status, out.json);
    }
    if (req.method === 'GET' && pathname === '/api/logo') return await handleLogo(res, searchParams);
    if (req.method === 'GET' && pathname === '/api/meta') return sendJson(res, 200, { data: getMeta() });
    if (req.method === 'GET' && pathname === '/') return serveFile(res, path.join(PUBLIC, 'index.html'));
    if (req.method === 'GET') {
      const file = path.normalize(path.join(PUBLIC, pathname));
      if (!file.startsWith(PUBLIC + path.sep)) { res.writeHead(403); return res.end(); }
      return serveFile(res, file);
    }
    res.writeHead(405); res.end();
  } catch (err) {
    sendJson(res, 500, { error: err.message });
  }
});

server.listen(PORT, () => {
  console.log(`Hoptrace running at http://localhost:${PORT}`);
  console.log(process.env.PROXY_URL_TEMPLATE ? 'Proxy: configured (geo targeting on)' : 'Proxy: not configured (tests use this machine\'s IP)');
});
