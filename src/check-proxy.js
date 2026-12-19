// Checks the proxy in .env: for each country code given, shows which IP and country
// the outside world sees.   Usage: npm run check-proxy -- PT IN US
import './env.js';
import { rawGet, buildProxyUrl } from './tracer.js';

const regionNames = new Intl.DisplayNames(['en'], { type: 'region' });
const countries = process.argv.slice(2).map((c) => c.toUpperCase());
if (!countries.length) countries.push('US');

if (!process.env.PROXY_URL_TEMPLATE) {
  console.log('No proxy set. Fill in PROXY_URL_TEMPLATE in hoptrace/.env first (see the examples in that file).');
  process.exit(1);
}

const masked = process.env.PROXY_URL_TEMPLATE.replace(/:([^:@/]+)@/, ':••••••@');
console.log(`Proxy template: ${masked}\n`);

let failures = 0;
for (const cc of countries) {
  const label = `${regionNames.of(cc) || cc} (${cc})`.padEnd(28);
  try {
    const res = await rawGet('https://ipinfo.io/json', { 'user-agent': 'hoptrace-proxy-check', accept: 'application/json' }, buildProxyUrl(cc));
    const info = JSON.parse(res.body || '{}');
    const ok = info.country === cc;
    if (!ok) failures++;
    console.log(`${ok ? '✓' : '✗'} ${label} exit IP ${info.ip || '?'} in ${info.city || '?'}, ${info.country || '?'}${ok ? '' : `  ← expected ${cc}`}`);
  } catch (err) {
    failures++;
    console.log(`✗ ${label} ${err.message}`);
  }
}
console.log(failures ? `\n${failures} check(s) failed. Re-check the username, password, host and port in .env.` : '\nProxy works. Restart Hoptrace and the badge will show "Geo proxy on".');
process.exit(failures ? 1 : 0);
