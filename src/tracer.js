// Redirect-chain tracer: follows HTTP 3xx, Refresh headers, <meta refresh> and simple JS redirects,
// hop by hop, optionally through a geo-targeted proxy.
import http from 'node:http';
import https from 'node:https';
import tls from 'node:tls';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { safeLookup, assertPublicHost } from './safety.js';
import { identifyNetwork } from './networks.js';
import { isAppScheme, detectStore, inferStoreFromMmp } from './store.js';
import { acceptLanguage } from './devices.js';

const MAX_HOPS = 25;
const HOP_TIMEOUT_MS = 12000;
const TOTAL_BUDGET_MS = 60000;
const MAX_BODY = 1.5 * 1024 * 1024;

export function buildProxyUrl(country, city) {
  const tpl = process.env.PROXY_URL_TEMPLATE;
  if (!tpl) return null;
  const session = crypto.randomBytes(5).toString('hex');
  return tpl
    .replaceAll('{country}', (country || 'us').toLowerCase())
    .replaceAll('{city}', (city || '').toLowerCase().replace(/[^a-z0-9]/g, ''))
    .replaceAll('{session}', session);
}

function proxyAuthHeader(p) {
  if (!p.username) return {};
  const creds = `${decodeURIComponent(p.username)}:${decodeURIComponent(p.password)}`;
  return { 'proxy-authorization': 'Basic ' + Buffer.from(creds).toString('base64') };
}

function decompress(buf, encoding) {
  try {
    switch ((encoding || '').toLowerCase()) {
      case 'gzip': case 'x-gzip': return zlib.gunzipSync(buf);
      case 'deflate': try { return zlib.inflateSync(buf); } catch { return zlib.inflateRawSync(buf); }
      case 'br': return zlib.brotliDecompressSync(buf);
      default: return buf;
    }
  } catch { return buf; }
}

// One raw GET with no automatic redirect following.
export function rawGet(url, headers, proxyUrl) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const isHttps = u.protocol === 'https:';
    const port = Number(u.port) || (isHttps ? 443 : 80);
    const base = {
      method: 'GET',
      hostname: u.hostname.replace(/^\[|\]$/g, ''),
      port,
      path: u.pathname + u.search,
      headers: { ...headers, host: u.host },
      timeout: HOP_TIMEOUT_MS,
      lookup: safeLookup,
      servername: u.hostname,
    };

    const onResponse = (res) => {
      const ct = String(res.headers['content-type'] || '');
      const wantBody = res.statusCode < 300 || res.statusCode >= 400
        ? /html|text|javascript|json|^$/i.test(ct)
        : false;
      if (!wantBody) {
        res.resume();
        return resolve({ status: res.statusCode, statusText: res.statusMessage, headers: res.headers, body: '' });
      }
      const chunks = [];
      let size = 0;
      res.on('data', (c) => {
        size += c.length;
        if (size > MAX_BODY) { res.destroy(); return; }
        chunks.push(c);
      });
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        const buf = decompress(Buffer.concat(chunks), res.headers['content-encoding']);
        resolve({ status: res.statusCode, statusText: res.statusMessage, headers: res.headers, body: buf.toString('utf8') });
      };
      res.on('end', done);
      res.on('close', done);
      res.on('error', reject);
    };

    const send = (opts, mod) => {
      const req = mod.request(opts, onResponse);
      req.on('timeout', () => req.destroy(new Error(`Timed out after ${HOP_TIMEOUT_MS / 1000}s`)));
      req.on('error', reject);
      req.end();
    };

    if (!proxyUrl) return send({ ...base, agent: false }, isHttps ? https : http);

    const p = new URL(proxyUrl);
    const pPort = Number(p.port) || 80;
    if (!isHttps) {
      // Plain HTTP through proxy: absolute-URI request to the proxy.
      return send({ hostname: p.hostname, port: pPort, path: url, method: 'GET', timeout: HOP_TIMEOUT_MS, agent: false,
        headers: { ...base.headers, ...proxyAuthHeader(p) } }, http);
    }
    // HTTPS through proxy: CONNECT tunnel, then TLS end-to-end to the target.
    const connectReq = http.request({
      hostname: p.hostname, port: pPort, method: 'CONNECT', path: `${base.hostname}:${port}`, timeout: HOP_TIMEOUT_MS,
      headers: { host: `${base.hostname}:${port}`, ...proxyAuthHeader(p) },
    });
    connectReq.on('connect', (cres, socket) => {
      if (cres.statusCode !== 200) {
        socket.destroy();
        return reject(new Error(`Proxy refused tunnel (HTTP ${cres.statusCode})`));
      }
      const { agent, lookup, ...rest } = base;
      send({ ...rest, createConnection: () => tls.connect({ socket, servername: u.hostname }) }, https);
    });
    connectReq.on('timeout', () => connectReq.destroy(new Error('Proxy connection timed out')));
    connectReq.on('error', (e) => reject(new Error(`Proxy error: ${e.message}`)));
    connectReq.end();
  });
}

// --- tiny cookie jar (trackers often rely on cookies between hops) ---
class CookieJar {
  constructor() { this.cookies = []; }
  store(host, setCookie) {
    for (const line of [].concat(setCookie || [])) {
      const [pair, ...attrs] = line.split(';');
      const eq = pair.indexOf('=');
      if (eq < 1) continue;
      const name = pair.slice(0, eq).trim();
      const value = pair.slice(eq + 1).trim();
      let domain = host;
      for (const a of attrs) {
        const [k, v] = a.split('=');
        if (k && k.trim().toLowerCase() === 'domain' && v) domain = v.trim().replace(/^\./, '').toLowerCase();
      }
      this.cookies = this.cookies.filter((c) => !(c.name === name && c.domain === domain));
      this.cookies.push({ name, value, domain });
    }
  }
  header(host) {
    const h = host.toLowerCase();
    return this.cookies.filter((c) => h === c.domain || h.endsWith('.' + c.domain)).map((c) => `${c.name}=${c.value}`).join('; ');
  }
}

const decodeEntities = (s) => s.replace(/&amp;/gi, '&').replace(/&#x2F;/gi, '/').replace(/&#47;/g, '/').replace(/&quot;/gi, '"').replace(/&#39;/g, "'");
const unescapeJs = (s) => s.replace(/\\\//g, '/').replace(/\\u0026/gi, '&').replace(/\\x26/gi, '&').replace(/\\u003d/gi, '=');

function parseAttrs(tag) {
  const attrs = {};
  const re = /([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  let m;
  while ((m = re.exec(tag))) attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4];
  return attrs;
}

function refreshTarget(value) {
  const m = String(value || '').match(/url\s*=\s*['"]?([^'"]+)['"]?/i);
  return m ? decodeEntities(m[1].trim()) : null;
}

// Finds the next URL in an HTML/JS body. Returns { url, reason } or null.
export function findClientRedirect(body) {
  if (!body) return null;
  for (const tag of body.match(/<meta\b[^>]*>/gi) || []) {
    const a = parseAttrs(tag);
    if ((a['http-equiv'] || '').toLowerCase() === 'refresh') {
      const t = refreshTarget(a.content);
      if (t) return { url: t, reason: 'meta refresh' };
    }
  }
  const scripts = [...body.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  if (!/<html|<body|<head/i.test(body) && !scripts.length) scripts.push(body); // raw JS response
  const patterns = [
    [/(?:window|document|top|self|parent)?\.?location\.(?:replace|assign)\(\s*(["'`])([^"'`]+)\1\s*\)/, 'JS location.replace()'],
    [/(?:window|document|top|self|parent)\.location(?:\.href)?\s*=\s*(["'`])([^"'`]+)\1/, 'JS window.location'],
    [/(?:^|[\s;{(])location(?:\.href)?\s*=\s*(["'`])([^"'`]+)\1/, 'JS location ='],
  ];
  for (const src of scripts) {
    for (const [re, reason] of patterns) {
      const m = src.match(re);
      if (m && m[2] && !m[2].includes('${')) return { url: unescapeJs(m[2]), reason };
    }
  }
  return null;
}

function hopInfo(url) {
  try {
    const u = new URL(url);
    const protocol = u.protocol.replace(':', '');
    if (protocol !== 'http' && protocol !== 'https') {
      const labels = { intent: 'Android intent', market: 'Play Store deep link', 'itms-apps': 'App Store deep link', 'itms-appss': 'App Store deep link' };
      return { host: labels[protocol] || `${protocol}:// app link`, protocol };
    }
    return { host: u.hostname, protocol };
  } catch { return { host: '', protocol: '' }; }
}

// Main entry: trace a link. Returns { hops, final, viaProxy, flags, durationMs }.
export async function trace(startUrl, { device, country, city }) {
  const started = Date.now();
  const proxyUrl = buildProxyUrl(country, city);
  const jar = new CookieJar();
  const hops = [];
  const seen = new Map();
  let url = startUrl;
  let final = null;
  let referer = null;

  while (!final) {
    const info = hopInfo(url);
    const hop = { index: hops.length + 1, url, ...info, network: identifyNetwork(info.host) };
    hops.push(hop);

    if (isAppScheme(url)) { hop.reason = 'App deep link (opens store on device)'; final = { type: 'app-store', url }; break; }
    if (!/^https?:$/.test(info.protocol + ':')) { hop.reason = `Unsupported scheme "${info.protocol}"`; final = { type: 'custom-scheme', url }; break; }
    if (hops.length > MAX_HOPS) { hop.reason = 'Stopped'; final = { type: 'max-hops', url }; break; }
    if (Date.now() - started > TOTAL_BUDGET_MS) { hop.reason = 'Stopped'; final = { type: 'timeout', url }; break; }

    const visits = (seen.get(url) || 0) + 1;
    seen.set(url, visits);
    if (visits > 2) { hop.reason = 'Redirect loop detected'; final = { type: 'loop', url }; break; }

    const store = detectStore(url);
    if (store) { hop.reason = 'Reached app store'; final = { type: 'app-store', url }; break; }

    const headers = {
      'user-agent': device.ua,
      accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
      'accept-language': acceptLanguage(country),
      'accept-encoding': 'gzip, deflate, br',
      'upgrade-insecure-requests': '1',
    };
    const cookie = jar.header(info.host);
    if (cookie) headers.cookie = cookie;
    if (referer) headers.referer = referer;

    const t0 = Date.now();
    let res;
    try {
      if (!proxyUrl) await assertPublicHost(info.host);
      res = await rawGet(url, headers, proxyUrl);
    } catch (err) {
      hop.ms = Date.now() - t0;
      hop.error = err.message;
      hop.reason = 'Request failed';
      final = { type: 'error', url, error: err.message };
      break;
    }
    hop.ms = Date.now() - t0;
    hop.status = res.status;
    hop.statusText = res.statusText;
    hop.contentType = String(res.headers['content-type'] || '').split(';')[0];
    hop.server = res.headers.server || null;
    jar.store(info.host, res.headers['set-cookie']);

    let next = null;
    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      next = { url: res.headers.location, reason: `HTTP ${res.status} Location` };
    } else if (res.headers.refresh && refreshTarget(res.headers.refresh)) {
      next = { url: refreshTarget(res.headers.refresh), reason: 'Refresh header' };
    } else if (res.status >= 200 && res.status < 300) {
      next = findClientRedirect(res.body);
    }

    if (next) {
      let resolved;
      try { resolved = new URL(next.url.trim(), url).href; } catch { resolved = null; }
      if (!resolved) { hop.reason = `Unparseable redirect target: ${next.url}`; final = { type: 'error', url, error: 'Bad redirect target' }; break; }
      hop.reason = next.reason;
      if (!/^https?:/.test(resolved)) {
        // non-http target (market://, itms-apps://, intent://, custom scheme) – keep as raw string
        resolved = next.url.trim();
      }
      if (/^https?:/.test(url)) referer = url;
      url = resolved;
      continue;
    }

    if (res.status >= 400) { hop.reason = `HTTP ${res.status} error`; final = { type: 'error', url, error: `HTTP ${res.status} ${res.statusText || ''}`.trim() }; break; }
    if (res.status >= 300) { hop.reason = `HTTP ${res.status} without Location`; final = { type: 'error', url, error: 'Redirect without target' }; break; }

    // Attribution link that recorded the click but didn't redirect: infer the store from the URL.
    const mmp = inferStoreFromMmp(url);
    if (mmp) {
      const bodyText = res.body.trim().slice(0, 40);
      hop.reason = `Click recorded by ${mmp.mmp} (responded "${bodyText || res.status}"), no redirect` +
        (mmp.redirectDisabled ? ' because the link has redirect=false' : '');
      const info2 = hopInfo(mmp.storeUrl);
      hops.push({ index: hops.length + 1, url: mmp.storeUrl, ...info2, network: null, inferred: true,
        reason: `Store destination inferred from the app ID in the ${mmp.mmp} link` });
      final = { type: 'app-store', url: mmp.storeUrl, inferred: true, mmp: mmp.mmp, redirectDisabled: mmp.redirectDisabled };
      break;
    }

    const isHtml = /html/i.test(hop.contentType) || /<html|<body/i.test(res.body.slice(0, 2000));
    hop.reason = isHtml ? 'Final page' : `Final response (${hop.contentType || 'unknown type'})`;
    const titleMatch = res.body.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    final = {
      type: isHtml ? 'landing' : 'file',
      url,
      title: titleMatch ? decodeEntities(titleMatch[1].trim()).slice(0, 200) : null,
      html: isHtml ? res.body.slice(0, 200000) : null,
      jsHeavy: isHtml && /<script/i.test(res.body) && res.body.replace(/<script[\s\S]*?<\/script>/gi, '').replace(/<[^>]+>/g, '').trim().length < 200,
    };
  }

  return { hops, final, viaProxy: Boolean(proxyUrl), durationMs: Date.now() - started };
}

// Heuristic warnings shown alongside a result.
const regionNames = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
const countryLabel = (cc) => (cc && regionNames && regionNames.of(cc)) || cc || 'this country';

export function buildFlags(result, app) {
  const flags = [];
  const { hops, final, viaProxy } = result;
  const redirects = hops.length - 1;
  if (!viaProxy) flags.push({ level: 'info', text: 'No proxy configured. This test ran from your server\'s own IP, so geo targeting was not applied.' });
  const where = countryLabel(result.country);
  if (final.type === 'geo-unavailable') {
    flags.push({ level: 'bad', text: `${app.name || 'This app'} is not available in ${where} (${app.availabilityCheck}). Users from ${where} can't install it, so this link fails for that country.` });
  }
  if (final.type === 'app-store') {
    if (final.inferred) {
      flags.push({ level: 'warn', text: final.redirectDisabled
        ? `This link has redirect=false, so ${final.mmp} only records the click and returns "OK". A real user tapping it would NOT be sent to the store. That suits server-to-server click reporting, but not links people actually click. The store destination was inferred from the app ID.`
        : `${final.mmp} recorded the click without redirecting. The store destination was inferred from the app ID in the link.` });
    }
    if (app && app.available === true) flags.push({ level: 'good', text: `Available in ${where}.` });
    else if (app && app.available == null) flags.push({ level: 'warn', text: `Could not confirm the app is available in ${where}: ${(app.availabilityCheck || 'store lookup failed').replace(/^./, (c) => c.toLowerCase())}.` });
  }
  if (final.type === 'error') flags.push({ level: 'bad', text: `Chain broke: ${final.error}` });
  if (final.type === 'loop') flags.push({ level: 'bad', text: 'Redirect loop: the chain returns to a URL it already visited.' });
  if (final.type === 'max-hops') flags.push({ level: 'bad', text: `Gave up after ${MAX_HOPS} hops.` });
  if (final.type === 'timeout') flags.push({ level: 'bad', text: 'Total test time budget exceeded.' });
  if (final.type === 'landing') flags.push({ level: 'warn', text: 'Ended on a web page, not an app store. Check this is the intended landing page.' });
  if (final.type === 'landing' && final.jsHeavy) flags.push({ level: 'warn', text: 'The final page is mostly JavaScript. It may redirect further in a real browser.' });
  if (final.type === 'file') flags.push({ level: 'warn', text: 'Ended on a non-HTML response (download or API).' });
  if (redirects >= 8) flags.push({ level: 'warn', text: `Long chain (${redirects} redirects). Each hop adds latency and drop-off.` });
  if (hops.some((h) => h.protocol === 'http')) flags.push({ level: 'warn', text: 'Chain contains insecure http:// hops.' });
  const slow = hops.filter((h) => h.ms > 3000);
  if (slow.length) flags.push({ level: 'warn', text: `${slow.length} slow hop(s) over 3s.` });
  const mmps = [...new Set(hops.filter((h) => h.network && h.network.category === 'MMP').map((h) => h.network.name))];
  if (mmps.length > 1) flags.push({ level: 'warn', text: `Multiple attribution providers in one chain (${mmps.join(', ')}). Possible attribution conflict.` });
  if (hops.some((h) => /JS|meta/.test(h.reason || ''))) flags.push({ level: 'info', text: 'Chain uses client-side (JS/meta) redirects.' });
  return flags;
}
