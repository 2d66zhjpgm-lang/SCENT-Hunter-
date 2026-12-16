# SCENT HUNTER

An iPhone-first, installable web app (PWA) that finds perfumes at independent retailers worldwide and compares the **real
total price in EUR**: item price, shipping, and import VAT/duties. It shows reliability signals for each offer and tells you
exactly which stores were checked.

```
iPhone (Home Screen app, React + TypeScript PWA)
   │  favorites · saved searches · history · settings  → stored on the phone (localStorage)
   ▼
Your computer: FastAPI backend (Python) + SQLite        ← free, no hosting needed
   ├─ direct store search: Shopify storefront JSON, WooCommerce Store API
   ├─ web discovery: Brave Search API / self-hosted SearXNG (optional)
   ├─ Google Shopping via SerpAPI (optional)
   ├─ price reader for discovered pages: schema.org JSON-LD / microdata / OpenGraph
   ├─ ECB euro reference rates (+ open.er-api.com fallback for non-ECB currencies)
   ├─ live Shopify shipping quotes, user shipping rules, EU import-VAT estimator
   └─ price alerts (background checks) + Web Push (VAPID, self-generated keys)
```

API keys stay in `backend/.env` on your computer and are never sent to the phone.

---

## 0. Phone only, no computer

Deploy the server for free on Render with `render.yaml` (Docker). Step-by-step guide in Spanish, all doable from
the iPhone: **[DESPLIEGUE_MOVIL.md](DESPLIEGUE_MOVIL.md)**.

## 1. Run it (Mac)

Requirements: **Python 3.11+** and **Node.js 20+**.

```bash
cd scent-hunter
./start.sh
```

This creates the Python environment, installs everything, builds the app, and starts the server on port 8000. It prints
two addresses: one for this computer and one for your iPhone.

For hot-reload development use `./dev.sh` instead (API on :8000, Vite on :5173, also reachable from the iPhone).

Tests: `cd backend && .venv/bin/python -m pytest`

## 2. Open it on your iPhone 17 Pro

### Option A: same Wi-Fi (quickest, works right away)
1. Run `./start.sh` and note the `http://192.168.x.x:8000` address it prints.
2. Open that address in **Safari** on the iPhone.
3. Share → **Add to Home Screen** → Add.

You get the full-screen app, icon and launch screen, and search works fully.
**Limits of plain HTTP:** iOS only enables service workers on HTTPS. So there is no offline app shell and **no push
notifications**. Price alerts are still checked, and their results appear in the Alerts tab.
If macOS asks whether Python may accept incoming connections, choose **Allow**.

### Option B: HTTPS with Tailscale (recommended: stable, private, free for personal use)
1. Install Tailscale on the Mac and the iPhone and sign in to both with the same account.
2. In the Tailscale admin console, enable **MagicDNS** and **HTTPS certificates**.
3. On the Mac: `tailscale serve --bg 8000`
4. On the iPhone, open `https://<your-mac>.<your-tailnet>.ts.net` in Safari → Add to Home Screen.

You get offline support and push notifications for price alerts (iOS 16.4+, opened from the Home Screen icon →
Alerts → Enable notifications). It works on mobile data too, and only your own devices can reach it.

### Option C: Cloudflare quick tunnel (HTTPS, no account)
```bash
brew install cloudflared
cloudflared tunnel --url http://localhost:8000
```
Open the printed `https://….trycloudflare.com` address. **This address is public and changes every run.** Set
`ACCESS_TOKEN` in `backend/.env` (then enter it in Settings → Access token) so nobody else can use your server.

> Favorites and history are stored per web address. If you switch from address A to address B, you will start with
> empty local data, so pick one address and keep it (Tailscale gives a permanent one).

## 3. Search providers and API keys

| Source | Key | Cost | What it does |
|---|---|---|---|
| Direct retailer search | none | free | Searches each store's own catalogue (Shopify `/search/suggest.json` + `/products/<handle>.json`, or the WooCommerce Store API). Exact variant prices and sizes, live. |
| Brave Search API | `BRAVE_API_KEY` | free tier with a monthly quota (check Brave's current plans) | Finds shop pages anywhere on the web, including obscure independents. Each page is then read for structured price data. |
| SearXNG | `SEARXNG_URL` | free, self-hosted (`docker run -p 8888:8080 searxng/searxng`, JSON output enabled in `settings.yml`) | Same discovery without an API key. |
| Google Shopping via SerpAPI | `SERPAPI_KEY` | small free monthly quota, then paid | Google Shopping listings for your country, including delivery cost when Google shows it. |
| ECB reference rates | none | free | EUR conversion (daily). |

Copy `backend/.env.example` to `backend/.env` (start.sh does this for you), add any keys, and restart.
**Without any key** the app still works, but searches only the retailer list. For truly obscure perfumes, configure at
least one discovery source.

**Retailer discovery:** when web discovery finds a shop that runs Shopify or WooCommerce, the shop is added to your
retailer list automatically. From then on it is searched directly, for free, on every search. You can also add any
store yourself (Settings → Retailers).

## 4. What is real, and what is not

The app never invents a price, and never claims to have checked a store it didn't.

* **Prices** come only from the store's own catalogue API, the structured data on its product page, or Google Shopping
  (labelled as such). If a store page has no machine-readable price, it appears as a *lead* ("store found, price not
  readable"), never with a guessed price.
* **Sources checked** (tap the stats on the results screen) lists every source for that search, with its status:
  results, no match, failed (with the error), or skipped (with the reason, e.g. "no public search API" or "no API key").
* **Shipping** is included only when it is actually known:
  1. a **live Shopify quote** (offer → *Live quote*, using your postal code, through the store's own cart endpoint);
  2. a **shipping rule** you entered (Settings → Shipping rules);
  3. the **delivery price shown on Google Shopping**.

  Otherwise the total is marked **"+ shipping"**. Shopify stores publish their shipping countries, so "doesn't ship to
  you" is real store data.
* **Taxes:** EU/domestic retailer → VAT already included. Non-EU retailer → **estimated** import VAT at your rate (France
  defaults to 20%, overridable). Customs duty on perfume (HS 3303) is 0% in the EU. Carrier handling fees are not
  included. UK prices may include 20% UK VAT that some shops remove for export.
* **Reliability indicators** are transparent heuristics: retailer type (niche boutique, discounter/grey market, decants,
  marketplace, unreviewed), HTTPS, whether the store ships to you, a price far below the median per ml of other
  results, and "tester", "inspired by"/dupe, "used" or "vintage" wording. They are **not an authenticity guarantee**.
* **Size and concentration matching:** sizes are parsed in ml/cl/oz (3.4 oz → 100 ml) and concentrations as Extrait,
  Parfum, EDP, EDT, Cologne or Oil. If your query includes them ("… 50ml EDP"), matching offers are highlighted and
  mismatches marked. Samples are hidden by default, and "inspired-by" and non-perfume items are hidden unless you choose
  to show them.

### Known limitations
* Many large stores (Notino, Douglas, FragranceNet…) have no public search API, and are reachable only through web
  discovery or Google Shopping.
* Stores can rate-limit, block automated requests, or change their site. Failures are shown per source.
* The built-in retailer list is a starting point. On first use each store is auto-detected; stores without a
  searchable catalogue are marked "web discovery only".
* Exchange rates are ECB daily reference rates; your card's rate and fees will differ slightly.
* Price alerts run only while the backend is running on your computer (default every 6 h; free sources only, unless
  `ALERTS_USE_PAID_PROVIDERS=true`).
* Being polite: results are cached for 30 minutes, at most 2 requests run per store at a time, requests carry an
  identifying user agent, and local/private network addresses are refused (SSRF protection).

## 5. Project layout

```
backend/
  app/main.py            FastAPI routes, serves the built PWA
  app/search.py          orchestration + NDJSON streaming (sources appear live on the phone)
  app/providers/         shopify · woocommerce · discovery (Brave/SearXNG) · extract (page price reader) · serpapi
  app/enrich.py          EUR conversion, shipping, import VAT, totals, matching, reliability scoring
  app/retailers.py       curated retailer list, platform detection, auto-discovery
  app/shipping.py        live Shopify shipping quotes
  app/alerts.py, push.py price alerts + Web Push
  app/fx.py              ECB rates
  tests/
frontend/
  src/screens/           Search · Saved · Alerts · History · Settings (Retailers, Shipping rules, Sources, Install)
  src/components/        offer card, offer detail sheet, sources sheet, alert sheet, UI kit, icons
  src/lib/               API client (streaming), local-first storage, push helpers
  src/sw.ts              service worker (offline shell, image cache, push)
  scripts/make-icons.mjs app icon + iPhone 17 Pro / Pro Max / Air launch screens
```
