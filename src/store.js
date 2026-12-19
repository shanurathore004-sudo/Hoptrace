// App-store detection and metadata lookup.

const APP_SCHEMES = ['market:', 'itms-apps:', 'itms-appss:', 'itms:', 'itmss:', 'intent:'];

export function isAppScheme(url) {
  const lower = url.toLowerCase();
  return APP_SCHEMES.some((s) => lower.startsWith(s));
}

// Returns { platform: 'android'|'ios', appId } or null.
export function detectStore(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const proto = u.protocol.toLowerCase();
  const host = u.hostname.toLowerCase();

  if (proto === 'market:') {
    const id = u.searchParams.get('id') || new URLSearchParams(u.search).get('id');
    return id ? { platform: 'android', appId: id } : { platform: 'android', appId: null };
  }
  if (proto === 'intent:') {
    // intent://details?id=com.foo#Intent;scheme=market;package=com.foo;end
    const pkg = url.match(/[;#]package=([\w.]+)/) || url.match(/[?&]id=([\w.]+)/);
    return { platform: 'android', appId: pkg ? pkg[1] : null };
  }
  if (host === 'play.google.com' && u.pathname.startsWith('/store/apps')) {
    return { platform: 'android', appId: u.searchParams.get('id') };
  }
  if (proto.startsWith('itms') || host === 'apps.apple.com' || host === 'itunes.apple.com') {
    const m = url.match(/\/id(\d{5,})/) || url.match(/[?&]id=(\d{5,})/);
    return { platform: 'ios', appId: m ? m[1] : null };
  }
  return null;
}

// Attribution links that encode the app ID in the URL, so the store can be inferred even when the
// MMP records the click without redirecting (e.g. AppsFlyer with redirect=false, server-to-server clicks).
// Returns { storeUrl, platform, appId, mmp, redirectDisabled } or null.
export function inferStoreFromMmp(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  const host = u.hostname.toLowerCase();
  if (host === 'appsflyer.com' || host.endsWith('.appsflyer.com')) {
    const seg = decodeURIComponent(u.pathname.split('/').filter(Boolean)[0] || '');
    const redirectDisabled = (u.searchParams.get('redirect') || '').toLowerCase() === 'false';
    const ios = seg.match(/^id(\d{5,})$/i);
    if (ios) return { platform: 'ios', appId: ios[1], storeUrl: `itms-apps://itunes.apple.com/app/id${ios[1]}`, mmp: 'AppsFlyer', redirectDisabled };
    if (/^[a-z][\w]*(\.[\w]+)+$/i.test(seg)) return { platform: 'android', appId: seg, storeUrl: `market://details?id=${seg}`, mmp: 'AppsFlyer', redirectDisabled };
  }
  return null;
}

export function storeWebUrl({ platform, appId }, country = 'US') {
  if (!appId) return null;
  return platform === 'android'
    ? `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}&gl=${country}`
    : `https://apps.apple.com/${country.toLowerCase()}/app/id${appId}`;
}

const cache = new Map();
const TTL = 6 * 3600 * 1000;

async function fetchWithTimeout(url, ms = 8000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetch(url, { signal: ctrl.signal, headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0 Safari/537.36', 'accept-language': 'en-US,en;q=0.9' } });
  } finally { clearTimeout(t); }
}

const decodeEntities = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

function meta(html, prop) {
  const re = new RegExp(`<meta[^>]+(?:property|name)=["']${prop}["'][^>]*content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:property|name)=["']${prop}["']`, 'i');
  const m = html.match(re) || html.match(re2);
  return m ? decodeEntities(m[1]) : null;
}

const PLAY_BUY_BUTTON_RE = />\s*(Install|Pre-register|Buy)\s*<\/|aria-label="[^"]*\bBuy\b[^"]*"/;
const NOT_AVAILABLE_RE =/(isn['’]t|is not|not) available (in your country|in your region|for your country)|item isn['’]t available/i;

async function itunesLookup(appId, country) {
  const res = await fetchWithTimeout(`https://itunes.apple.com/lookup?id=${appId}&country=${country.toLowerCase()}`);
  const json = await res.json();
  return json.results && json.results[0];
}

// Looks up app name/icon and whether it is available in the given country.
//   available: true | false | null (null = could not be verified)
//   availabilityCheck: how it was decided
// opts.fetchViaProxy(url) -> { status, body }: fetch from an IP in `country` (needed for Google Play).
export async function lookupApp(store, country = 'US', opts = {}) {
  if (!store || !store.appId) return { ...store, found: null, available: null };
  const viaProxy = typeof opts.fetchViaProxy === 'function';
  const key = `${store.platform}:${store.appId}:${country}:${viaProxy}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.value;

  let value = { ...store, found: null, available: null, availabilityCheck: null, storeUrl: storeWebUrl(store, country) };
  try {
    if (store.platform === 'ios') {
      // Apple's lookup API is country-specific: no result = not sold in that country's store.
      const local = await itunesLookup(store.appId, country);
      let app = local;
      // Not sold here: still fetch name/icon from another storefront for display.
      for (const cc of ['US', 'GB', 'IN']) {
        if (app || cc === country) continue;
        app = await itunesLookup(store.appId, cc);
      }
      if (app) value = { ...value, found: true, name: app.trackName, icon: app.artworkUrl100, developer: app.sellerName, bundleId: app.bundleId };
      else value = { ...value, found: false };
      value.available = Boolean(local);
      value.availabilityCheck = 'App Store lookup for this country';
    } else {
      const playUrl = `https://play.google.com/store/apps/details?id=${encodeURIComponent(store.appId)}&hl=en&gl=${country}`;
      const res = await fetchWithTimeout(playUrl);
      if (res.status === 404) {
        value = { ...value, found: false, available: false, availabilityCheck: 'Google Play listing does not exist' };
      } else if (res.ok) {
        const html = await res.text();
        const title = (meta(html, 'og:title') || '').replace(/\s*-\s*Apps on Google Play\s*$/i, '');
        value = { ...value, found: true, name: title || store.appId, icon: meta(html, 'og:image'), bundleId: store.appId };
        // With gl=<country>, Google Play only renders the Install / Buy / Pre-register button
        // when the app is distributed in that country (verified: GCash shows it for PH not IN,
        // BBC iPlayer only for GB, Pokémon GO everywhere except CN).
        value.available = PLAY_BUY_BUTTON_RE.test(html);
        value.availabilityCheck = `Google Play ${country} storefront`;
        // If a proxy is configured, double-check from an IP in that country.
        if (viaProxy && value.available) {
          try {
            const r = await opts.fetchViaProxy(playUrl);
            if (r.status === 404 || NOT_AVAILABLE_RE.test(r.body || '')) {
              value.available = false;
              value.availabilityCheck = 'Google Play opened from an IP in this country';
            }
          } catch { /* keep storefront result */ }
        }
      }
    }
  } catch {
    // network failure: leave as unknown
  }
  cache.set(key, { at: Date.now(), value });
  return value;
}
