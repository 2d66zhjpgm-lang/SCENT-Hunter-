"""Search orchestration. Yields progress events so the phone can show every source as it is checked.

Event types:
  start   {query, parsed, sources:[{id,name,kind}]}
  source  {source:{id,name,kind,status,detail,offers,ms}, offers:[...]}
  done    {offers:[...all, scored...], leads:[...], sources:[...], fx, cached_at, discovered:[...]}
"""
import asyncio
import logging
import time
from urllib.parse import urlparse

from . import fx, retailers, shipping
from .config import settings
from .db import cache_get, cache_put, connect
from .enrich import enrich, score_trust
from .parse import is_relevant, norm, parse_query
from .providers import discovery, extract, serpapi, shopify, woocommerce

log = logging.getLogger(__name__)
SOURCE_TIMEOUT_S = 25


def _retailer_fields(o: dict, r: dict | None, domain: str | None = None) -> dict:
    r = r or {}
    o["retailer_domain"] = r.get("domain") or domain
    o["retailer_name"] = o.get("retailer_name") or r.get("name") or domain
    o["retailer_country"] = r.get("country") or (retailers.country_from_domain(domain) if domain else None)
    o["retailer_tier"] = r.get("tier") or ("marketplace" if domain and retailers.is_marketplace(domain) else "unverified")
    o["retailer_origin"] = r.get("origin") or ("web" if domain else None)
    o["retailer_platform"] = r.get("platform")
    o["ships_to"] = r.get("ships_to")
    return o


async def _run_source(src: dict, fn) -> tuple[dict, list[dict], list[dict]]:
    t0 = time.time()
    try:
        offers, leads, detail = await asyncio.wait_for(fn(), timeout=SOURCE_TIMEOUT_S)
        status = "ok" if offers else "no_results"
        res = {**src, "status": status, "detail": detail, "offers": len(offers), "ms": int((time.time() - t0) * 1000)}
        return res, offers, leads
    except asyncio.TimeoutError:
        return {**src, "status": "error", "detail": f"timed out after {SOURCE_TIMEOUT_S}s", "offers": 0,
                "ms": int((time.time() - t0) * 1000)}, [], []
    except Exception as e:  # noqa: BLE001
        return {**src, "status": "error", "detail": str(e)[:200] or type(e).__name__, "offers": 0,
                "ms": int((time.time() - t0) * 1000)}, [], []


async def _discover(urls: list[dict], tokens: list[str], skip_domains: set[str]) -> tuple[list, list, str, list]:
    """Read prices from web-discovered pages. Returns offers, leads, detail, discovered retailers."""
    seen_domains: dict[str, int] = {}
    candidates = []
    for u in urls:
        if not discovery.is_shop_candidate(u["url"]):
            continue
        d = urlparse(u["url"]).netloc.lower()
        if d in skip_domains or seen_domains.get(d, 0) >= 2:
            continue
        if not is_relevant(tokens, u.get("title"), u.get("snippet"), u["url"].replace("-", " ").replace("/", " ")):
            continue
        seen_domains[d] = seen_domains.get(d, 0) + 1
        candidates.append(u)
    candidates = candidates[: settings.max_pages_to_extract]
    results = await asyncio.gather(*(extract.extract(c["url"]) for c in candidates), return_exceptions=True)
    offers, leads, newly = [], [], []
    read_ok = 0
    for c, res in zip(candidates, results):
        domain = urlparse(c["url"]).netloc.lower()
        if isinstance(res, Exception):
            leads.append({"url": c["url"], "domain": domain, "title": c.get("title"), "snippet": c.get("snippet"),
                          "reason": f"Page could not be read ({str(res)[:80]})"})
            continue
        read_ok += 1
        page_offers, info = res
        r = await retailers.get(info["domain"])
        good = []
        for o in page_offers:
            if is_relevant(tokens, o.get("brand"), o.get("title"), o.get("variant_title")):
                good.append(_retailer_fields(o, r, info["domain"]))
        if good:
            offers.extend(good)
        else:
            leads.append({"url": c["url"], "domain": domain, "title": c.get("title"), "snippet": c.get("snippet"),
                          "reason": "Store page found, but no machine-readable price for this perfume"})
        if not r and (info.get("is_shopify") or info.get("is_woocommerce")) and not retailers.is_marketplace(domain):
            newly.append(info["domain"])
    detail = f"{len(urls)} web results → {len(candidates)} store pages read ({read_ok} ok) → {len(offers)} prices"
    return offers, leads, detail, newly


async def _register_discovered(domains: list[str]) -> None:
    for d in domains:
        try:
            await retailers.add(d, origin="discovered")
        except Exception as e:  # noqa: BLE001
            log.info("discovery registration failed for %s: %s", d, e)


async def collect(q: str, *, use_paid: bool = True, country: str = "FR"):
    """Run all providers. Async generator of ('source', status, offers, leads) and finally ('end', discovered)."""
    parsed = parse_query(q)
    tokens = parsed["tokens"]
    # free-text query for store search: drop size words, keep brand/name/concentration
    store_q = parsed["name"] or q
    if not tokens:
        raise ValueError("Please include a brand or perfume name in your search")
    rets = await retailers.all_retailers(enabled_only=True)
    await retailers.ensure_detected(rets)

    tasks, skipped = [], []
    direct_domains = set()
    for r in rets:
        src = {"id": f"store:{r['domain']}", "name": r["name"] or r["domain"], "kind": "store",
               "country": r.get("country"), "platform": r.get("platform")}
        if r.get("platform") == "shopify":
            direct_domains.add(r["domain"])

            async def fn(r=r):
                offers = await shopify.search(r, store_q, tokens)
                await retailers.mark(r["domain"], True)
                return [_retailer_fields(o, r) for o in offers], [], "Shopify storefront search"
            tasks.append(_run_source(src, fn))
        elif r.get("platform") == "woocommerce":
            direct_domains.add(r["domain"])

            async def fn(r=r):
                offers = await woocommerce.search(r, store_q, tokens)
                await retailers.mark(r["domain"], True)
                return [_retailer_fields(o, r) for o in offers], [], "WooCommerce Store API"
            tasks.append(_run_source(src, fn))
        elif r.get("platform") in ("unreachable", "unknown"):
            skipped.append({**src, "status": "error", "offers": 0, "ms": 0,
                            "detail": r.get("last_error") or "Store could not be reached"})
        else:
            skipped.append({**src, "status": "skipped", "offers": 0, "ms": 0,
                            "detail": r.get("last_error") or "No public search API — reachable only via web discovery"})

    def web_source(sid, name, finder, key_ok, missing):
        src = {"id": sid, "name": name, "kind": "web"}
        if not key_ok:
            skipped.append({**src, "status": "skipped", "offers": 0, "ms": 0, "detail": missing})
            return

        async def fn():
            web_q = " ".join(filter(None, [parsed["name"], f"{parsed['size_ml']:g}ml" if parsed["size_ml"] else None]))
            urls = await finder(web_q or q, country)
            offers, leads, detail, newly = await _discover(urls, tokens, direct_domains)
            if newly:
                asyncio.create_task(_register_discovered(newly))
                detail += f" · {len(newly)} new searchable store(s) discovered"
            return offers, leads, detail
        tasks.append(_run_source(src, fn))

    web_source("web:brave", "Web discovery · Brave Search", discovery.brave,
               bool(settings.brave_api_key) and use_paid, "Not configured — add BRAVE_API_KEY" if not settings.brave_api_key else "Paid sources disabled for this run")
    web_source("web:searxng", "Web discovery · SearXNG", discovery.searxng,
               bool(settings.searxng_url), "Not configured — set SEARXNG_URL to a self-hosted instance")

    gs = {"id": "web:google_shopping", "name": "Google Shopping · SerpAPI", "kind": "web"}
    if settings.serpapi_key and use_paid:
        async def gfn():
            offers = await serpapi.search(parsed["name"] or q, country)
            offers = [o for o in offers if is_relevant(tokens, o.get("title"))]
            for o in offers:
                d = urlparse(o.get("url") or "").netloc.lower()
                r = await retailers.get(d) if d and "google." not in d else None
                _retailer_fields(o, r, d if d and "google." not in d else None)
                o["retailer_name"] = o.get("retailer_name") or d
            return offers, [], f"Google Shopping listings for country {country}"
        tasks.append(_run_source(gs, gfn))
    else:
        skipped.append({**gs, "status": "skipped", "offers": 0, "ms": 0,
                        "detail": "Not configured — add SERPAPI_KEY" if not settings.serpapi_key else "Paid sources disabled for this run"})

    yield ("plan", parsed, [t for t in skipped], len(tasks))
    for s in skipped:
        yield ("source", s, [], [])
    for coro in asyncio.as_completed(tasks):
        status, offers, leads = await coro
        yield ("source", status, offers, leads)


async def build_ctx(country: str, vat_rate: float, zip_code: str, parsed: dict) -> dict:
    async with connect() as db:
        rows = await (await db.execute("SELECT * FROM shipping_rules WHERE country=?", (country,))).fetchall()
    rules = {r["domain"]: dict(r) for r in rows}
    quotes = await shipping.all_cached(country, zip_code) if zip_code else {}
    return {"country": country, "vat_rate": vat_rate, "rules": rules, "quotes": quotes, "parsed": parsed}


def _scored(raw: list[dict], ctx: dict) -> list[dict]:
    """Every offer sent to the phone must be complete (incl. reliability). Scores of streamed batches are
    provisional (compared within the batch); the final 'done' event re-scores across all results."""
    out = [enrich(o, ctx) for o in raw]
    score_trust(out, ctx)
    return out


def cache_key(q: str, use_paid: bool, country: str) -> str:
    return f"v1|{norm(q)}|{int(use_paid)}|{country}"


async def stream(q: str, *, country: str, vat_rate: float, zip_code: str = "", use_paid: bool = True,
                 refresh: bool = False):
    await fx.ensure_fresh()
    parsed = parse_query(q)
    ctx = await build_ctx(country, vat_rate, zip_code, parsed)
    key = cache_key(q, use_paid, country)
    cached, cached_at = (None, None) if refresh else await cache_get(key, settings.search_cache_minutes * 60)

    all_raw, all_leads, sources = [], [], []
    if cached:
        yield {"type": "start", "query": q, "parsed": parsed, "cached_at": cached_at,
               "sources": [{k: s[k] for k in ("id", "name", "kind")} for s in cached["sources"]]}
        for s in cached["sources"]:
            raw = [o for o in cached["offers"] if o["_src"] == s["id"]]
            yield {"type": "source", "source": s, "offers": _scored(raw, ctx)}
        all_raw, all_leads, sources = cached["offers"], cached["leads"], cached["sources"]
    else:
        started = False
        async for ev in collect(q, use_paid=use_paid, country=country):
            if ev[0] == "plan":
                rets = await retailers.all_retailers(enabled_only=True)
                yield {"type": "start", "query": q, "parsed": parsed, "cached_at": None,
                       "sources": [{"id": f"store:{r['domain']}", "name": r["name"], "kind": "store"} for r in rets]
                       + [{"id": i, "name": n, "kind": "web"} for i, n in (
                           ("web:brave", "Web discovery · Brave Search"), ("web:searxng", "Web discovery · SearXNG"),
                           ("web:google_shopping", "Google Shopping · SerpAPI"))]}
                started = True
                continue
            _, status, offers, leads = ev
            for o in offers:
                o["_src"] = status["id"]
                o["fetched_at"] = time.time()
            all_raw.extend(offers)
            all_leads.extend(leads)
            sources.append(status)
            yield {"type": "source", "source": status, "offers": _scored(offers, ctx)}
        if started:
            await cache_put(key, {"offers": all_raw, "leads": all_leads, "sources": sources})

    enriched = [enrich(o, ctx) for o in all_raw]
    # de-duplicate identical offers seen via several sources (e.g. direct store + web discovery)
    uniq: dict[str, dict] = {}
    for o in enriched:
        uniq.setdefault(o["id"], o)
    enriched = list(uniq.values())
    score_trust(enriched, ctx)
    enriched.sort(key=lambda o: (o["total_eur"] is None, o["total_eur"] or 0))
    # leads for domains that also produced prices are redundant
    priced_domains = {o.get("retailer_domain") for o in enriched}
    leads = [l for l in all_leads if l["domain"] not in priced_domains]
    yield {"type": "done", "offers": enriched, "leads": leads, "sources": sources, "fx": fx.info(),
           "cached_at": cached_at, "checked_at": time.time()}


async def run(q: str, **kw) -> dict:
    final = None
    async for ev in stream(q, **kw):
        if ev["type"] == "done":
            final = ev
    return final
