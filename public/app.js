// Hoptrace front end. All server data is rendered with textContent (no innerHTML) to avoid XSS.
const $ = (sel) => document.querySelector(sel);

function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

const regionNames = (() => { try { return new Intl.DisplayNames(['en'], { type: 'region' }); } catch { return null; } })();
const countryName = (cc) => (regionNames && regionNames.of(cc)) || cc;
const prefs = {
  get(k) { try { return localStorage.getItem('hoptrace.' + k); } catch { return null; } },
  set(k, v) { try { localStorage.setItem('hoptrace.' + k, v); } catch { /* ignore */ } },
};

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 1800);
}

async function copy(text, msg) {
  try { await navigator.clipboard.writeText(text); toast(msg); } catch { toast('Copy failed'); }
}

async function api(path, opts) {
  const res = await fetch(path, opts);
  let json = {};
  try { json = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new Error(json.error || `Request failed (${res.status})`);
  return json.data;
}

function setStatus(text, kind) {
  const s = $('#status');
  s.replaceChildren();
  s.hidden = !text;
  if (!text) return;
  s.className = 'status' + (kind === 'error' ? ' error' : '');
  if (kind === 'loading') s.append(h('span', { class: 'spinner' }));
  s.append(text);
}

function selectIfValid(select, value) {
  if (value && [...select.options].some((o) => o.value === value)) select.value = value;
}

async function loadMeta() {
  const meta = await api('/api/meta');
  const device = $('#device');
  for (const d of meta.devices) device.append(h('option', { value: d.id }, d.label));
  const country = $('#country');
  const sorted = [...meta.countries].sort((a, b) => countryName(a).localeCompare(countryName(b)));
  for (const cc of sorted) country.append(h('option', { value: cc }, countryName(cc)));
  country.value = 'US';
  selectIfValid(device, prefs.get('device'));
  selectIfValid(country, prefs.get('country'));
  $('#city').hidden = !meta.cityTargeting;

  const pill = $('#proxyPill');
  pill.textContent = meta.proxyConfigured ? 'Geo proxy on' : 'No proxy';
  pill.className = 'pill ' + (meta.proxyConfigured ? 'on' : 'off');
  pill.title = meta.proxyConfigured
    ? 'Tests run through a proxy in the selected country.'
    : 'Tests run from this machine\'s IP. Set PROXY_URL_TEMPLATE in .env to test by country.';
}

const TYPE_LABEL = {
  'app-store': ['Reaches app store', 'k-good'],
  'geo-unavailable': ['App not available in this country', 'k-bad'],
  landing: ['Ends on a web page', 'k-warn'],
  file: ['Ends on a non-HTML response', 'k-warn'],
  'custom-scheme': ['Ends on a custom app link', 'k-warn'],
  error: ['Broken link', 'k-bad'],
  loop: ['Redirect loop', 'k-bad'],
  'max-hops': ['Too many redirects', 'k-bad'],
  timeout: ['Timed out', 'k-bad'],
};

function statusBadge(hop) {
  if (hop.error) return h('span', { class: 'badge serr' }, 'ERR');
  if (hop.inferred) return h('span', { class: 'badge sapp', title: 'Not visited: inferred from the link' }, 'INFERRED');
  if (hop.status == null) return h('span', { class: 'badge sapp' }, 'STORE');
  return h('span', { class: `badge s${String(hop.status)[0]}` }, hop.status);
}

const hostOf = (url) => { try { return new URL(url).hostname; } catch { return ''; } };

// Short name for a hop: known network name, store name, or the site's main domain word.
function hopName(hop) {
  const url = hop.url.toLowerCase();
  if (/^(market|intent):/.test(url) || url.includes('play.google.com')) return 'Play Store';
  if (/^itms/.test(url) || /apps\.apple\.com|itunes\.apple\.com/.test(url)) return 'App Store';
  if (hop.network) return hop.network.name;
  const parts = (hop.host || '').replace(/^www\./, '').split('.');
  const base = parts.length >= 3 && parts[parts.length - 2].length <= 3 ? parts[parts.length - 3] : parts[parts.length - 2] || parts[0];
  return base ? base[0].toUpperCase() + base.slice(1) : hop.host;
}

// Main domain of a host (track.sapp.digital -> sapp.digital, x.co.uk -> x.co.uk).
function baseDomain(host) {
  const parts = (host || '').toLowerCase().replace(/^www\./, '').split('.');
  if (parts.length < 2) return host || '';
  const n = parts.length >= 3 && parts[parts.length - 2].length <= 3 && parts[parts.length - 1].length === 2 ? 3 : 2;
  return parts.slice(-n).join('.');
}

function logoDomain(hop, name) {
  if (name === 'Play Store') return 'play.google.com';
  if (name === 'App Store') return 'apps.apple.com';
  return (hop.network && hop.network.logo) || baseDomain(hop.host);
}

// Logo image with a coloured letter badge as fallback when no logo exists.
function logo(name, domain, cls = 'logo') {
  let hue = 0;
  for (const ch of name) hue = (hue * 31 + ch.charCodeAt(0)) % 360;
  const badge = () => h('span', { class: `${cls} mono`, style: `--hue:${hue}`, 'aria-hidden': 'true' }, (name.match(/[A-Za-z0-9]/) || ['?'])[0].toUpperCase());
  if (!domain) return badge();
  const img = h('img', { class: cls, alt: '', loading: 'lazy', src: `/api/logo?v=2&domain=${encodeURIComponent(domain)}&name=${encodeURIComponent(name)}` });
  img.addEventListener('error', () => img.replaceWith(badge()), { once: true });
  return img;
}

function renderPath(r) {
  const steps = [];
  for (const hop of r.hops) {
    const name = hopName(hop);
    if (!steps.length || steps[steps.length - 1].name !== name) steps.push({ name, hop }); // collapse repeats
  }
  const unverified = r.final.type === 'app-store' && r.app && r.app.available == null;
  const last = r.final.type === 'app-store' ? (unverified ? '' : 'good')
    : ['error', 'loop', 'max-hops', 'timeout', 'geo-unavailable'].includes(r.final.type) ? 'bad' : '';
  const nav = $('#hopPath');
  nav.replaceChildren(...steps.flatMap(({ name, hop }, i) => {
    const chip = h('span', { class: 'chip' + (i === steps.length - 1 ? ` end ${last}` : '') }, logo(name, logoDomain(hop, name)), name);
    return i ? [h('span', { class: 'arrow', 'aria-hidden': 'true' }, '→'), chip] : [chip];
  }));
  nav.hidden = false;
}

function renderResult(r) {
  let [label, cls] = TYPE_LABEL[r.final.type] || [r.final.type, ''];
  const app = r.app;
  const where = countryName(r.input.country);
  if (r.final.type === 'geo-unavailable') label = `App not available in ${where}`;
  else if (r.final.type === 'app-store' && app && app.available === true) label = `Reaches app store · available in ${where}`;
  else if (r.final.type === 'app-store' && app && app.available == null) { label = `Reaches app store · availability in ${where} not verified`; cls = 'k-warn'; }
  let title = r.final.title || hostOf(r.final.url) || r.final.url;
  let sub = r.final.url;
  let icon = null;
  if (app) {
    title = app.name || app.appId || 'Unknown app';
    sub = [app.platform === 'ios' ? 'App Store' : 'Google Play', app.bundleId || app.appId].filter(Boolean).join(' · ');
    if (app.icon) icon = h('img', { class: 'dest-icon', src: app.icon, alt: '', referrerpolicy: 'no-referrer' });
  }
  if (r.final.type === 'error') { title = r.final.error || 'Request failed'; sub = r.final.url; }

  const redirects = r.hops.filter((x) => !x.inferred).length - 1;
  const flags = r.flags.filter((f) => f.level !== 'info' && f.level !== 'good');

  $('#result').replaceChildren(...[
    h('div', { class: 'summary' },
      icon,
      h('div', { class: 'summary-text' },
        h('div', { class: `kicker ${cls}` }, label),
        h('div', { class: 'dest-title' }, title),
        h('div', { class: 'dest-sub' }, sub),
      ),
    ),
    flags.length ? h('ul', { class: 'flags' }, flags.map((f) => h('li', { class: `flag ${f.level}` }, f.text))) : null,
    h('div', { class: 'chain-head' },
      h('span', {}, `${redirects} redirect${redirects === 1 ? '' : 's'} · ${(r.durationMs / 1000).toFixed(1)}s`),
      h('span', { class: 'chain-actions' },
        h('button', { class: 'link-btn', type: 'button', onclick: () => copy(r.hops.map((x) => `${x.index}. ${x.url}`).join('\n'), 'Chain copied') }, 'Copy chain'),
        h('button', { class: 'link-btn', type: 'button', onclick: () => copy(shareUrl(r.input), 'Link copied') }, 'Share'),
      ),
    ),
    h('ol', { class: 'chain' }, r.hops.map((hop) =>
      h('li', { class: 'hop' },
        h('div', { class: 'hop-top' },
          logo(hopName(hop), logoDomain(hop, hopName(hop)), 'logo sm'),
          h('span', { class: 'hop-host' }, hop.host || hop.url),
          statusBadge(hop),
          hop.network ? h('span', { class: 'net' }, hop.network.name) : null,
        ),
        h('div', { class: 'hop-url' }, hop.url),
        hop.reason ? h('div', { class: 'hop-reason' }, hop.error ? `${hop.reason}: ${hop.error}` : hop.reason) : null,
      ),
    )),
  ].filter(Boolean)); // drop empty sections (e.g. no warnings) so nothing renders as "null"
  $('#result').hidden = false;
  renderPath(r);
}

async function onSubmit(e) {
  e.preventDefault();
  const url = $('#urlInput').value.trim();
  if (!url) return setStatus('Paste a tracking link first.', 'error');
  prefs.set('device', $('#device').value);
  prefs.set('country', $('#country').value);
  const btn = $('#submitBtn');
  btn.disabled = true;
  $('#result').hidden = true;
  $('#hopPath').hidden = true;
  setStatus('Following redirects…', 'loading');
  try {
    const r = await api('/api/test', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url, device: $('#device').value, country: $('#country').value, city: $('#city').value.trim() }),
    });
    setStatus('');
    renderResult(r);
    history.replaceState({}, '', shareUrl(r.input));
  } catch (err) {
    setStatus(err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

// Share links carry the test inputs (no server storage), so opening one re-runs the test.
function shareUrl(input) {
  const q = new URLSearchParams({ u: input.url, d: input.device, c: input.country });
  if (input.city) q.set('city', input.city);
  return `${location.origin}/?${q}`;
}

async function loadShared() {
  const q = new URLSearchParams(location.search);
  if (!q.get('u')) return;
  $('#urlInput').value = q.get('u');
  selectIfValid($('#device'), q.get('d'));
  selectIfValid($('#country'), q.get('c'));
  if (q.get('city')) $('#city').value = q.get('city');
  $('#testForm').requestSubmit();
}

$('#testForm').addEventListener('submit', onSubmit);
loadMeta().then(loadShared).catch((e) => setStatus(e.message, 'error'));
