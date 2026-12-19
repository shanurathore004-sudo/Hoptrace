// Logo endpoint logic shared by the local server and the Vercel function.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './env.js';

const PUBLIC = path.join(ROOT, 'public');
// Logos: custom file in public/logos/<slug>.(png|svg|jpg|webp), else the site's favicon ----
const LOGO_DIR = path.join(PUBLIC, 'logos');
const LOGO_TYPES = { '.png': 'image/png', '.svg': 'image/svg+xml', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
const logoCache = new Map(); // domain -> { status, type, buf, at }

function customLogo(slug) {
  for (const ext of Object.keys(LOGO_TYPES)) {
    const f = path.join(LOGO_DIR, slug + ext);
    if (fs.existsSync(f)) return { file: f, type: LOGO_TYPES[ext] };
  }
  return null;
}

export async function handleLogo(res, searchParams) {
  const domain = String(searchParams.get('domain') || '').toLowerCase();
  const slug = String(searchParams.get('name') || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const local = (slug && customLogo(slug)) || (domain && customLogo(domain.replace(/[^a-z0-9.-]/g, '')));
  if (local) {
    res.writeHead(200, { 'content-type': local.type, 'cache-control': 'public, max-age=300' });
    return fs.createReadStream(local.file).pipe(res);
  }
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/.test(domain) || domain.length > 100) {
    res.writeHead(400); return res.end();
  }
  let hit = logoCache.get(domain);
  if (!hit || Date.now() - hit.at > 24 * 3600 * 1000) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 6000);
      const r = await fetch(`https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=64`, { signal: ctrl.signal });
      clearTimeout(t);
      // The favicon service answers 404 (with a generic globe) when a site has no icon.
      hit = r.ok
        ? { status: 200, type: r.headers.get('content-type') || 'image/png', buf: Buffer.from(await r.arrayBuffer()), at: Date.now() }
        : { status: 404, at: Date.now() };
    } catch {
      hit = { status: 404, at: Date.now() - 23 * 3600 * 1000 }; // retry within the hour
    }
    logoCache.set(domain, hit);
  }
  if (hit.status !== 200) { res.writeHead(404, { 'cache-control': 'no-cache' }); return res.end(); }
  res.writeHead(200, { 'content-type': hit.type, 'cache-control': 'public, max-age=86400' });
  res.end(hit.buf);
}
