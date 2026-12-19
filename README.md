# Hoptrace

A tracking/affiliate link tester. Paste a link and Hoptrace follows every hop, by country and device, until the link reaches an app store, a landing page, or breaks.

## Run

```bash
cd hoptrace
cp .env.example .env    # optional
npm start               # http://localhost:3000
```

Needs Node 20+. No dependencies.

### Turn on country testing (proxy)

1. Get a residential proxy plan (Bright Data, Oxylabs or Smartproxy/Decodo).
2. In `.env`, uncomment your provider's `PROXY_URL_TEMPLATE` line and replace the CAPITAL placeholders with your proxy username and password.
3. Check it: `npm run check-proxy -- PT IN US` should print ✓ with an exit IP in each country.
4. Restart with `npm start`. The badge changes from "No proxy" to "Geo proxy on".

## Deploy on Vercel

1. Push this folder to GitHub (see below), then in Vercel choose **Add New → Project** and import the repo. No build settings are needed.
2. Optional: under **Settings → Environment Variables** add `PROXY_URL_TEMPLATE` (same format as `.env.example`) to turn on country testing.
3. Deploy. `public/` is served as the site and `api/*.js` become functions (60 s limit, the maximum on the Hobby plan).

Without a proxy, tests run from Vercel's servers (US), so the country picker only changes the language headers and the store availability check.

```bash
git init -b main && git add . && git commit -m "Hoptrace"
git remote add origin <your repo url> && git push -u origin main
```

Never commit `.env`; it is git-ignored. Hoptrace needs no Claude or other AI service to run.

## Features

- **Redirect tracing:** HTTP 3xx, `Refresh` headers, `<meta refresh>`, and common JS redirects (`location.href = …`, `location.replace(…)`). Keeps a cookie jar between hops. Detects loops and stops after 25 hops / 60 s.
- **Device emulation:** Android, iPhone, iPad, Desktop, Windows Phone or Blackberry user agent, plus a per-country `Accept-Language`.
- **Geo testing:** set `PROXY_URL_TEMPLATE` in `.env` to route each test through a residential/mobile proxy in the chosen country (and city, if your template uses `{city}`). Each test gets a fresh `{session}`, so it uses a new IP.
- **Store detection:** recognises Play / App Store web URLs, `market://`, `itms-apps://` and `intent://`. Looks up the app's name, icon and developer, and flags apps that aren't available in that country.
- **Network recognition:** labels about 70 known MMPs, trackers, networks and shorteners on each hop (`src/networks.js`).
- **Health flags:** broken chains, loops, long chains, slow hops, insecure http hops, multiple attribution providers, JS-only final pages.
- **Logos:** each hop shows the network's logo (the brand site's favicon, cached for 24 h), or a letter badge if none exists. To use your own, put a file named after the network in `public/logos/`, for example `public/logos/sapphyre.png` (png, svg, jpg or webp).
- **Share links** (`/?u=<link>&d=<device>&c=<country>`): nothing is stored on the server; opening one re-runs the test.

## API

```
POST /api/test        {"url": "...", "device": "android", "country": "IN", "city": ""}
GET  /api/logo?domain=&name=
GET  /api/meta        devices, countries, proxy status
```

## Security

- Every hop is checked against private, loopback and link-local addresses, both before connecting and at DNS-lookup time (prevents SSRF and DNS rebinding). Set `ALLOW_PRIVATE=1` only for local testing.
- The front end renders all data with `textContent` and never runs `eval`. "View final page HTML" opens it as plain text.

## Not yet built (next steps)

- **Headless-browser mode** (Playwright) for redirects that need JavaScript to run, plus screenshots.
- User accounts, API keys, rate limits, billing.
- Scheduled re-testing of offers with alerts when the destination changes, and imports from HasOffers / Affise / Everflow.
- A payout dataset per app, country and device.
