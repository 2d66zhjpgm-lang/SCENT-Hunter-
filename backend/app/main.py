import asyncio
import json
import logging
import time
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import Depends, FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from . import alerts, fx, http, push, retailers, search, shipping
from .config import settings
from .db import connect, init_db
from .enrich import EU, VAT_STANDARD

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"


@asynccontextmanager
async def lifespan(app: FastAPI):
    await init_db()
    await retailers.seed()
    task = asyncio.create_task(alerts.loop())
    yield
    task.cancel()
    await http.close()


app = FastAPI(title="Scent Hunter API", lifespan=lifespan)
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])


def auth(x_access_token: str | None = Header(default=None), token: str | None = Query(default=None)):
    if settings.public_deploy and len(settings.access_token) < 8:
        raise HTTPException(503, "Server misconfigured: set ACCESS_TOKEN (at least 8 characters) in the hosting settings")
    if settings.access_token and (x_access_token or token) != settings.access_token:
        raise HTTPException(401, "Access token required (Settings → Access token)")


LIMITATIONS = [
    "Direct store search works only for stores exposing a public product search (Shopify storefront JSON or the "
    "WooCommerce Store API). Other stores are reached only through web discovery and are listed as 'skipped'.",
    "Without BRAVE_API_KEY, SEARXNG_URL or SERPAPI_KEY there is no open-web discovery: only the retailer list is searched.",
    "Web-discovered pages are priced only if the page publishes structured product data (schema.org / OpenGraph). "
    "Otherwise the store is shown as a lead without a price.",
    "Google Shopping prices (SerpAPI) are Google's listing prices for your country; they are not re-checked on the store page.",
    "Shipping is known only from your own shipping rules, live Shopify quotes, or Google Shopping delivery info. "
    "Otherwise totals are marked '+ shipping'.",
    "Import VAT for non-EU stores is an estimate (your VAT rate; perfume duty 0%). Carrier handling fees are not included.",
    "Currency conversion uses ECB daily reference rates; your card's exchange rate and fees will differ slightly.",
    "Authenticity indicators are heuristics from public signals, not a guarantee.",
    "Stock status comes from the store's data at the time of the search and can change.",
    "Stores may block automated requests, rate-limit, or change their site; such failures are shown per source.",
]


@app.get("/api/health")
async def health():
    return {"ok": True, "time": time.time()}


@app.get("/api/status", dependencies=[Depends(auth)])
async def status():
    await fx.ensure_fresh()
    rets = await retailers.all_retailers()
    by_platform: dict[str, int] = {}
    for r in rets:
        by_platform[r.get("platform") or "not yet checked"] = by_platform.get(r.get("platform") or "not yet checked", 0) + 1
    return {
        "providers": [
            {"id": "stores", "name": "Direct retailer search (Shopify / WooCommerce)", "configured": True,
             "cost": "free", "note": f"{len(rets)} retailers in list"},
            {"id": "brave", "name": "Brave Search API (web discovery)", "configured": bool(settings.brave_api_key),
             "cost": "API key; free tier has a monthly quota", "env": "BRAVE_API_KEY"},
            {"id": "searxng", "name": "SearXNG (self-hosted web discovery)", "configured": bool(settings.searxng_url),
             "cost": "free, self-hosted", "env": "SEARXNG_URL"},
            {"id": "serpapi", "name": "Google Shopping via SerpAPI", "configured": bool(settings.serpapi_key),
             "cost": "API key; small free monthly quota", "env": "SERPAPI_KEY"},
            {"id": "ecb", "name": "ECB euro reference rates", "configured": True, "cost": "free"},
        ],
        "retailers": {"total": len(rets), "by_platform": by_platform},
        "fx": fx.info(),
        "limitations": LIMITATIONS,
        "eu_countries": sorted(EU),
        "vat_standard": VAT_STANDARD,
        "auth_required": bool(settings.access_token),
        "alert_interval_hours": settings.alert_check_interval_hours,
    }


def _search_params(q: str, country: str, vat: float | None, zip_code: str):
    q = q.strip()
    if not 2 <= len(q) <= 120:
        raise HTTPException(400, "Query must be 2–120 characters")
    country = (country or "FR").upper()[:2]
    if vat is None:
        vat = VAT_STANDARD.get(country, 0)
    return q, country, max(0.0, min(40.0, vat)), zip_code.strip()[:12]


@app.get("/api/search/stream", dependencies=[Depends(auth)])
async def search_stream(q: str, country: str = "FR", vat: float | None = None, zip: str = "",
                        paid: bool = True, refresh: bool = False):
    q, country, vat, zip_code = _search_params(q, country, vat, zip)

    async def gen():
        try:
            async for ev in search.stream(q, country=country, vat_rate=vat, zip_code=zip_code, use_paid=paid,
                                          refresh=refresh):
                yield json.dumps(ev, ensure_ascii=False) + "\n"
        except Exception as e:  # noqa: BLE001
            logging.exception("search failed")
            yield json.dumps({"type": "error", "message": str(e)[:300]}) + "\n"

    return StreamingResponse(gen(), media_type="application/x-ndjson",
                             headers={"Cache-Control": "no-store", "X-Accel-Buffering": "no"})


@app.get("/api/search", dependencies=[Depends(auth)])
async def search_once(q: str, country: str = "FR", vat: float | None = None, zip: str = "", paid: bool = True,
                      refresh: bool = False):
    q, country, vat, zip_code = _search_params(q, country, vat, zip)
    return await search.run(q, country=country, vat_rate=vat, zip_code=zip_code, use_paid=paid, refresh=refresh)


class QuoteIn(BaseModel):
    domain: str
    variant_id: str = Field(pattern=r"^\d{1,20}$")
    country: str = Field(min_length=2, max_length=2)
    zip: str = Field(min_length=2, max_length=12)


@app.post("/api/shipping-quote", dependencies=[Depends(auth)])
async def shipping_quote(body: QuoteIn):
    r = await retailers.get(retailers.norm_domain(body.domain))
    if not r or r.get("platform") != "shopify":
        raise HTTPException(400, "Live quotes are only available for Shopify stores in your retailer list")
    await fx.ensure_fresh()
    try:
        return await shipping.quote(r["domain"], body.variant_id, body.country.upper(), body.zip.strip())
    except Exception as e:  # noqa: BLE001
        return {"status": "error", "note": f"Quote failed: {str(e)[:150]}"}


# ---------------- retailers ----------------
@app.get("/api/retailers", dependencies=[Depends(auth)])
async def list_retailers():
    return await retailers.all_retailers()


class RetailerIn(BaseModel):
    domain: str = Field(min_length=4, max_length=120)
    tier: str | None = None


@app.post("/api/retailers", dependencies=[Depends(auth)])
async def add_retailer(body: RetailerIn):
    r = await retailers.add(body.domain, origin="user", tier=body.tier)
    if not r:
        raise HTTPException(400, "Invalid domain")
    return r


class RetailerPatch(BaseModel):
    enabled: bool


@app.patch("/api/retailers/{domain}", dependencies=[Depends(auth)])
async def patch_retailer(domain: str, body: RetailerPatch):
    await retailers.set_enabled(domain, body.enabled)
    return await retailers.get(domain)


@app.post("/api/retailers/{domain}/redetect", dependencies=[Depends(auth)])
async def redetect(domain: str):
    r = await retailers.get(domain)
    if not r:
        raise HTTPException(404)
    r["meta_fetched_at"] = None
    await retailers.ensure_detected([r])
    return await retailers.get(domain)


@app.delete("/api/retailers/{domain}", dependencies=[Depends(auth)])
async def delete_retailer(domain: str):
    await retailers.remove(domain)
    return {"ok": True}


# ---------------- shipping rules ----------------
class RuleIn(BaseModel):
    domain: str
    country: str = Field(min_length=2, max_length=2)
    cost: float = Field(ge=0, le=500)
    currency: str = Field(min_length=3, max_length=3)
    free_over: float | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=200)
    source_url: str | None = Field(default=None, max_length=300)


@app.get("/api/shipping-rules", dependencies=[Depends(auth)])
async def get_rules():
    async with connect() as db:
        return [dict(r) for r in await (await db.execute("SELECT * FROM shipping_rules ORDER BY domain")).fetchall()]


@app.put("/api/shipping-rules", dependencies=[Depends(auth)])
async def put_rule(body: RuleIn):
    async with connect() as db:
        await db.execute("INSERT OR REPLACE INTO shipping_rules VALUES (?,?,?,?,?,?,?,?)",
                         (retailers.norm_domain(body.domain), body.country.upper(), body.cost, body.currency.upper(),
                          body.free_over, body.note, body.source_url, time.time()))
        await db.commit()
    return {"ok": True}


@app.delete("/api/shipping-rules/{domain}/{country}", dependencies=[Depends(auth)])
async def delete_rule(domain: str, country: str):
    async with connect() as db:
        await db.execute("DELETE FROM shipping_rules WHERE domain=? AND country=?", (domain, country.upper()))
        await db.commit()
    return {"ok": True}


# ---------------- alerts ----------------
class AlertIn(BaseModel):
    device_id: str = Field(min_length=8, max_length=64)
    query: str = Field(min_length=2, max_length=120)
    target_eur: float = Field(gt=0, le=100000)
    size_ml: float | None = None
    concentration: str | None = None
    country: str = Field(min_length=2, max_length=2)
    vat_rate: float = Field(ge=0, le=40)


@app.get("/api/alerts", dependencies=[Depends(auth)])
async def get_alerts(device_id: str):
    return await alerts.list_for(device_id)


@app.post("/api/alerts", dependencies=[Depends(auth)])
async def create_alert(body: AlertIn):
    async with connect() as db:
        cur = await db.execute(
            "INSERT INTO alerts(device_id, query, size_ml, concentration, target_eur, country, vat_rate, created_at) "
            "VALUES (?,?,?,?,?,?,?,?)",
            (body.device_id, body.query, body.size_ml, body.concentration, body.target_eur, body.country.upper(),
             body.vat_rate, time.time()))
        await db.commit()
        aid = cur.lastrowid
    return {"id": aid}


class SyncAlert(BaseModel):
    client_id: str = Field(min_length=4, max_length=64)
    query: str = Field(min_length=2, max_length=120)
    target_eur: float = Field(gt=0, le=100000)
    size_ml: float | None = None
    concentration: str | None = None
    country: str = Field(min_length=2, max_length=2)
    vat_rate: float = Field(ge=0, le=40)
    active: bool = True


class SyncIn(BaseModel):
    device_id: str = Field(min_length=8, max_length=64)
    alerts: list[SyncAlert] = Field(max_length=100)


@app.post("/api/alerts/sync", dependencies=[Depends(auth)])
async def sync_alerts(body: SyncIn):
    """The phone is the source of truth for alert definitions (survives server restarts on free hosting).
    Upsert what the phone has, delete what it no longer has, return server-side status (last prices, history)."""
    ids = [a.client_id for a in body.alerts]
    async with connect() as db:
        for a in body.alerts:
            r = await (await db.execute("SELECT id, target_eur FROM alerts WHERE device_id=? AND client_id=?",
                                        (body.device_id, a.client_id))).fetchone()
            if r:
                await db.execute(
                    "UPDATE alerts SET query=?, target_eur=?, size_ml=?, concentration=?, country=?, vat_rate=?, active=?, "
                    "triggered_at=CASE WHEN ?<>target_eur THEN NULL ELSE triggered_at END WHERE id=?",
                    (a.query, a.target_eur, a.size_ml, a.concentration, a.country.upper(), a.vat_rate, int(a.active),
                     a.target_eur, r["id"]))
            else:
                await db.execute(
                    "INSERT INTO alerts(device_id, client_id, query, size_ml, concentration, target_eur, country, vat_rate, "
                    "created_at, active) VALUES (?,?,?,?,?,?,?,?,?,?)",
                    (body.device_id, a.client_id, a.query, a.size_ml, a.concentration, a.target_eur, a.country.upper(),
                     a.vat_rate, time.time(), int(a.active)))
        rows = await (await db.execute("SELECT id, client_id FROM alerts WHERE device_id=?", (body.device_id,))).fetchall()
        for r in rows:
            if r["client_id"] not in ids:
                await db.execute("DELETE FROM alerts WHERE id=?", (r["id"],))
                await db.execute("DELETE FROM price_history WHERE alert_id=?", (r["id"],))
        await db.commit()
    return await alerts.list_for(body.device_id)


@app.post("/api/alerts/{aid}/check", dependencies=[Depends(auth)])
async def check_alert(aid: int, device_id: str):
    async with connect() as db:
        r = await (await db.execute("SELECT * FROM alerts WHERE id=? AND device_id=?", (aid, device_id))).fetchone()
    if not r:
        raise HTTPException(404)
    res = await alerts.check(dict(r), use_paid=True)
    best = res["best"]
    return {"triggered": res["triggered"], "best": {k: best[k] for k in (
        "total_eur", "total_is_complete", "retailer_name", "url", "title", "variant_title")} if best else None}


class AlertPatch(BaseModel):
    active: bool | None = None
    target_eur: float | None = Field(default=None, gt=0)


@app.patch("/api/alerts/{aid}", dependencies=[Depends(auth)])
async def patch_alert(aid: int, device_id: str, body: AlertPatch):
    async with connect() as db:
        if body.active is not None:
            await db.execute("UPDATE alerts SET active=? WHERE id=? AND device_id=?", (int(body.active), aid, device_id))
        if body.target_eur is not None:
            await db.execute("UPDATE alerts SET target_eur=?, triggered_at=NULL WHERE id=? AND device_id=?",
                             (body.target_eur, aid, device_id))
        await db.commit()
    return {"ok": True}


@app.delete("/api/alerts/{aid}", dependencies=[Depends(auth)])
async def delete_alert(aid: int, device_id: str):
    async with connect() as db:
        await db.execute("DELETE FROM alerts WHERE id=? AND device_id=?", (aid, device_id))
        await db.execute("DELETE FROM price_history WHERE alert_id=?", (aid,))
        await db.commit()
    return {"ok": True}


# ---------------- push ----------------
@app.get("/api/push/key", dependencies=[Depends(auth)])
async def push_key():
    return {"key": push.public_key()}


class SubIn(BaseModel):
    device_id: str
    subscription: dict


@app.post("/api/push/subscribe", dependencies=[Depends(auth)])
async def push_subscribe(body: SubIn):
    if "endpoint" not in body.subscription or "keys" not in body.subscription:
        raise HTTPException(400, "invalid subscription")
    await push.subscribe(body.device_id, body.subscription)
    return {"ok": True}


@app.post("/api/push/test", dependencies=[Depends(auth)])
async def push_test(device_id: str):
    n = await push.send_to_device(device_id, {"title": "Scent Hunter", "body": "Notifications are working.", "url": "/"})
    return {"sent": n}


# ---------------- frontend (built PWA) ----------------
if FRONTEND_DIST.exists():
    app.mount("/assets", StaticFiles(directory=FRONTEND_DIST / "assets"), name="assets")

    @app.get("/{path:path}", include_in_schema=False)
    async def spa(path: str, request: Request):
        if path.startswith("api/"):
            return JSONResponse({"detail": "Not found"}, status_code=404)
        f = (FRONTEND_DIST / path).resolve()
        if path and f.is_file() and FRONTEND_DIST in f.parents:
            headers = {"Cache-Control": "no-cache"} if path in ("sw.js", "manifest.webmanifest") else {}
            return FileResponse(f, headers=headers)
        return FileResponse(FRONTEND_DIST / "index.html", headers={"Cache-Control": "no-cache"})
