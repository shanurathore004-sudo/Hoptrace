# AffiliTest — Teardown & Rebuild Blueprint

Source: public pages, client JS (`/js/index.js`, `/js/app.js`, `/js/general.js`), public S3 templates, and anonymous probes of endpoints, captured 2026-11-27. Nothing behind login was accessed.

## 1. What the product is

AffiliTest (by Phonder Technologies LTD, Jerusalem) is an **affiliate / tracking-link tester** for CPI ad networks. You paste a tracking link (or an HTML/JS ad tag). It "clicks" the link from a real residential/mobile IP in a chosen **country (and city, or 3G carrier ASN)** with a chosen **device UA / OS version**. It then reports:

- the full **redirect chain**, with HTTP status codes for each hop
- the **final destination**: app store (name, icon, package ID) or an unknown landing page
- a **logo per hop** for known ad networks (about 3,047 domains in `images.json`)
- **optional screenshot** of the final page
- the **last page's raw HTML**
- a **"Payout Scanner"** chart: historical payouts other networks offer for the same app/geo/device, split into incentive and non‑incentive. "Featured" (paying) networks are highlighted, which is a monetization hook.
- a **share link**: `affilitest.com/#u=<base64(form data)>`

Paid tiers (role names from `constants.js`): `testing` (manual tester), `autotesting` (HasOffers integration that auto-tests offers), `affilitestapi` (API access with usage stats), plus enterprise/super seats (max 3 or 10 users) and a "promote" plan where networks pay to be featured.

## 2. Tech stack (observed)

| Layer | Evidence |
|---|---|
| Edge | `server: nginx`; JSON envelope `{data, error, meta}` |
| Backend | Probably Node/Express (Browserify bundle, `res.data`/`res.error` envelope, `cache-control: no-store`). PascalCase fields (`CityCode`, `AsnName`, `Data`) suggest some Go or .NET services behind it. |
| Frontend | jQuery 3.1, Bootstrap 3.3.7 + Milligram, Browserify CommonJS bundle, Flot (payout chart), Plotly (API stats), Magnific Popup, clipboard.js, moment + daterangepicker |
| Static / templates | S3 `affilitest-static` (eu-central-1). Login, register, about and forgot-password forms are HTML fragments fetched at runtime. |
| Auth | Cookie session; `/authorized/*` prefix gated. reCAPTCHA v2 on register. |
| Payments | `/authorized/payment/redirectionPage` returns a hosted-checkout URL |
| Tracking | GA (UA-80300819-1), Facebook Pixel, Google Ads conversion |

## 3. API surface (from client code)

### Public / session
| Method | Path | Purpose |
|---|---|---|
| POST | `/user/login`, `/user/register`, `/user/forgotPassword`, `/user/logout` | auth |
| GET | `/siteMessage` | banner (204 when empty) |
| GET | `/images.json` | `{Data: {"<host>": "<logo url>"}}` known-network map |
| GET | `/testerHelper?helperType=cities\|asns&countryCode=XX` | `[{CityCode, CityDisplay}]` / `[{Asn, AsnName}]` |

### Requires login
| Method | Path | Body / query | Response |
|---|---|---|---|
| POST | `/test` | `inputType=urlInput\|htmlInput`, `mainInput`, `country`, `device` (+ advanced: `city`, `netType=wifi\|3g`, `asn`) | `data: [url…]`, `meta: {codes:[…], lastHTML, asn, asnName}` |
| POST | `/api/v1/screenshot` | same | `data: {uploadPath, redirections:[…]}` |
| GET | `/appsdata/url?url=&country=` | store URL | `{icon, name, package}` |
| GET | `/company/logo?host=&protocol=` | | logo URL or "" |
| GET | `/promotion?domain=` | | `{found, html}` hover ad for a network |
| POST | `/company/suggestion` | `name, url, domain` | crowd-sourced network DB |
| GET | `/authorized/pricingData?destination=&country=&device=` | | `[{payout, incentive, createdAt, paying, name, logo, signupURL}]` |
| GET | `/authorized/user/apiStatistics?group=day&start=&end=` | | `[{Date, Total}]` |
| POST | `/authorized/user/promote`, `/authorized/payment/redirectionPage` | | billing |

Error contract: `400 {"error":"Invalid parameters supplied…"}`, `403-ish {"error":"Access Forbidden. Please Login."}`. On failure the server can send `response.callback`, which the client runs with **`eval()`**.

## 4. How the core engine most likely works

```
client ──POST /test──▶ API ──enqueue──▶ worker pool
                                        │
                     ┌──────────────────┴───────────────────┐
                     │ 1. pick proxy: residential (country/city)│
                     │    or mobile (country + ASN) from a      │
                     │    provider (Luminati/Bright Data-style  │
                     │    — the city/ASN pickers match those    │
                     │    providers' targeting options exactly) │
                     │ 2. set UA for device + OS version        │
                     │ 3. follow redirects manually, hop by hop:│
                     │    - HTTP 3xx Location                   │
                     │    - <meta refresh>                      │
                     │    - JS location changes (needs headless │
                     │      browser: Puppeteer/Playwright)      │
                     │    - stop at market:// / itms-apps:// or │
                     │      play.google.com / apps.apple.com    │
                     │ 4. record url+status per hop, lastHTML   │
                     │ 5. optional screenshot → S3 → uploadPath │
                     └──────────────────────────────────────────┘
```

Enrichment after the chain comes back (the browser does it in parallel):
- **Store detection**: done client-side (`isStoreURL`: scheme `market`/`itms-apps` or host `play.google.com`/`apps.apple.com`). Then `/appsdata` scrapes the store listing for name, icon and package.
- **Network ID**: host lookup against the logo DB. Unknown hosts get a "suggest this network" form.
- **Payout intel**: every test logs `(destination app, country, device, payout, network)`. Aggregated across all users, this becomes the Payout Scanner. **That shared dataset is the real moat, not the redirect follower.**

## 5. Rebuild blueprint (MVP)

**Stack:** Node/TypeScript (Fastify) API, BullMQ + Redis queue, Playwright workers, Postgres, S3/R2 for screenshots, and a Next.js or plain front end.

1. **Redirect engine** (`/v1/test`)
   - Stage A: raw HTTP follower (undici, `redirect: 'manual'`, max 20 hops, 15 s budget). Record `{url, status, headers.location}` for each hop. Parse `<meta http-equiv=refresh>` and simple `window.location=` / `location.href=` patterns.
   - Stage B fallback: if stage A ends on a 200 HTML page that isn't a store, load it in Playwright with the device's viewport and UA. Listen to `page.on('framenavigated')` and `request` events to capture JS redirects. Block `market://` / `itms-apps://` navigation and record it as the terminal hop.
   - HTML-tag input: render the tag in a blank page and capture the first click-through or auto-navigation.
2. **Geo/device targeting**: integrate a residential + mobile proxy provider that supports country/city/ASN targeting through the username (for example `-country-us-city-newyork-asn-21928`). Keep a UA table per device and OS version. The helper endpoints just serve that provider's city and ASN lists.
3. **Enrichment**: store parser (Play: `id=` param; App Store: `/id(\d+)`), metadata cached 24 h. Seed a network-domain → name/logo table and allow user suggestions.
4. **Payout data**: let users (or HasOffers/Affise/Everflow integrations) attach payout and incentive flags to tests. Aggregate by `(app_id, country, platform, day)`.
5. **Accounts & billing**: session auth plus API keys, per-plan rate limits (tests/day), Stripe Checkout, and a usage-stats endpoint.
6. **Auto-testing**: a cron pulls offers from network APIs (HasOffers `Affiliate_Offer.findAll`), tests each geo/device, and alerts on broken offers or a changed destination.

Costs to plan for: residential/mobile proxy bandwidth (the largest cost), headless browser CPU, and app-store scraping blocks.

## 6. Weaknesses spotted (if you're competing — or responsibly disclosing)

- `eval(response.callback)` on error responses: the server can run arbitrary JS in the user's page.
- Many `innerHTML` sinks with server or third-party data (redirect URLs, `/promotion` HTML, destination link in `appInfoParagraph`). A crafted tracking-link redirect chain could produce stored or reflected XSS. **Not tested.**
- Very dated front end (2016-era libs, `plotly-latest`, jsdelivr `momentjs/latest`). The UX is easy to beat.
- Share link is just base64 form data, so the results are re-run rather than persisted.

These are observations from reading client code only. Don't probe them without authorization.

## 7. Where to differentiate

Persisted shareable reports, bulk/CSV testing, webhook alerts on destination change, Slack integration (they push "paste into Skype"), modern SKAN/attribution-link awareness (AppsFlyer/Adjust/Branch link parsing), and clear fraud signals (cookie stuffing, hidden iframes, auto-redirect without click).
