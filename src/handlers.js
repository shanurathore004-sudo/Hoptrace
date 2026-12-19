// Framework-free request logic shared by the local server and the Vercel functions.
import './env.js';
import { DEVICES, COUNTRIES, deviceById } from './devices.js';
import { trace, buildFlags, rawGet, buildProxyUrl } from './tracer.js';
import { detectStore, lookupApp } from './store.js';
import { BlockedHostError } from './safety.js';

const MAX_CONCURRENT = 4;
let running = 0;

export function getMeta() {
  return {
    devices: DEVICES.map(({ id, label, platform }) => ({ id, label, platform })),
    countries: COUNTRIES,
    proxyConfigured: Boolean(process.env.PROXY_URL_TEMPLATE),
    cityTargeting: Boolean(process.env.PROXY_URL_TEMPLATE && process.env.PROXY_URL_TEMPLATE.includes('{city}')),
  };
}

function normalizeUrl(input) {
  let s = String(input || '').trim();
  if (!s) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = 'https://' + s;
  try {
    const u = new URL(s);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    return u.href;
  } catch { return null; }
}

export async function runTest(body) {
  if (!body || typeof body !== 'object') return { status: 400, json: { error: 'Invalid JSON body' } };

  const url = normalizeUrl(body.url);
  if (!url) return { status: 400, json: { error: 'Enter a valid http(s) tracking link.' } };
  const country = COUNTRIES.includes(String(body.country).toUpperCase()) ? String(body.country).toUpperCase() : 'US';
  const device = deviceById(body.device);
  const city = typeof body.city === 'string' ? body.city.slice(0, 60) : '';

  if (running >= MAX_CONCURRENT) return { status: 429, json: { error: 'Too many tests running. Try again in a few seconds.' } };
  running++;
  try {
    const result = await trace(url, { device, country, city });
    const store = detectStore(result.final.url);
    // Google Play availability depends on the visitor's IP, so check it through a proxy in that country.
    const proxyUrl = buildProxyUrl(country, city);
    const fetchViaProxy = proxyUrl
      ? (u) => rawGet(u, { 'user-agent': device.ua, 'accept-language': 'en-US,en;q=0.9', 'accept-encoding': 'gzip, deflate, br' }, proxyUrl)
      : undefined;
    const app = store ? await lookupApp(store, country, { fetchViaProxy }) : null;
    if (app && app.available === false && result.final.type === 'app-store') {
      result.final = { ...result.final, type: 'geo-unavailable' };
    }
    const record = {
      createdAt: new Date().toISOString(),
      input: { url, country, city, device: device.id, deviceLabel: device.label },
      ...result,
      app,
      flags: buildFlags({ ...result, country }, app),
    };
    return { status: 200, json: { data: record } };
  } catch (err) {
    const status = err instanceof BlockedHostError ? 400 : 500;
    return { status, json: { error: err.message || 'Test failed' } };
  } finally {
    running--;
  }
}
