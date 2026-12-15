"""Live shipping quotes from Shopify stores, using the store's own public cart endpoints
(/cart/add.js + /cart/shipping_rates.json) in a throw-away anonymous session.
The result is the store's real shipping price for your country + postal code."""
import json
import time

import httpx

from . import fx
from .config import settings
from .db import connect

COUNTRY_NAMES = {"FR": "France", "DE": "Germany", "IT": "Italy", "ES": "Spain", "NL": "Netherlands", "BE": "Belgium",
                 "AT": "Austria", "PT": "Portugal", "IE": "Ireland", "FI": "Finland", "SE": "Sweden", "DK": "Denmark",
                 "PL": "Poland", "CZ": "Czech Republic", "GR": "Greece", "LU": "Luxembourg", "HU": "Hungary",
                 "RO": "Romania", "BG": "Bulgaria", "HR": "Croatia", "SI": "Slovenia", "SK": "Slovakia",
                 "LT": "Lithuania", "LV": "Latvia", "EE": "Estonia", "CY": "Cyprus", "MT": "Malta",
                 "GB": "United Kingdom", "CH": "Switzerland", "NO": "Norway", "US": "United States", "CA": "Canada"}
MAX_AGE_S = 24 * 3600


async def cached(domain: str, variant_id: str, country: str, zip_code: str) -> dict | None:
    async with connect() as db:
        r = await (await db.execute(
            "SELECT * FROM shipping_quotes WHERE domain=? AND variant_id=? AND country=? AND zip=?",
            (domain, variant_id, country, zip_code))).fetchone()
    if r and time.time() - r["fetched_at"] < MAX_AGE_S:
        return json.loads(r["payload"])
    return None


async def all_cached(country: str, zip_code: str) -> dict:
    async with connect() as db:
        rows = await (await db.execute(
            "SELECT * FROM shipping_quotes WHERE country=? AND zip=? AND fetched_at>?",
            (country, zip_code, time.time() - MAX_AGE_S))).fetchall()
    return {(r["domain"], r["variant_id"]): json.loads(r["payload"]) for r in rows}


async def quote(domain: str, variant_id: str, country: str, zip_code: str) -> dict:
    hit = await cached(domain, variant_id, country, zip_code)
    if hit:
        return hit
    base = f"https://{domain}"
    async with httpx.AsyncClient(timeout=settings.request_timeout_s, follow_redirects=True,
                                 headers={"User-Agent": settings.user_agent, "Accept": "application/json"}) as c:
        r = await c.post(f"{base}/cart/add.js", json={"items": [{"id": int(variant_id), "quantity": 1}]})
        if r.status_code not in (200, 201):
            return {"status": "error", "note": f"Store refused the cart request (HTTP {r.status_code})"}
        result = None
        for ctry in (country, COUNTRY_NAMES.get(country, country)):
            rr = await c.get(f"{base}/cart/shipping_rates.json",
                             params={"shipping_address[zip]": zip_code, "shipping_address[country]": ctry})
            try:
                body = rr.json()
            except ValueError:
                body = {}
            if rr.status_code == 200 and body.get("shipping_rates") is not None:
                result = body
                break
            if rr.status_code == 422 and "country" in body:
                result = {"error_country": body}
                continue
            result = {"error": body or f"HTTP {rr.status_code}"}
    now = time.time()
    if result and "shipping_rates" in result:
        rates = result["shipping_rates"]
        if not rates:
            payload = {"status": "not_shipped", "amount_eur": None, "source": "live store quote",
                       "note": f"The store returned no shipping options to {country} {zip_code}", "at": now}
        else:
            best = min(rates, key=lambda x: float(x.get("price") or 0))
            amt = float(best.get("price") or 0)
            cur = best.get("currency")
            eur = fx.to_eur(amt, cur)
            if eur is None:
                payload = {"status": "error", "note": f"Quote in {cur} could not be converted", "at": now}
            else:
                payload = {"status": "known", "amount_eur": eur, "source": "live store quote", "at": now,
                           "note": f"Live quote from the store: “{best.get('name')}” {amt:.2f} {cur} to {country} {zip_code}",
                           "options": [{"name": x.get("name"), "price": x.get("price"), "currency": x.get("currency")}
                                       for x in rates]}
    elif result and "error_country" in result:
        payload = {"status": "not_shipped", "amount_eur": None, "source": "live store quote", "at": now,
                   "note": f"The store says it does not ship to {country}"}
    else:
        return {"status": "error", "note": f"The store did not return a shipping quote ({str(result.get('error'))[:120]})"}
    async with connect() as db:
        await db.execute("INSERT OR REPLACE INTO shipping_quotes VALUES (?,?,?,?,?,?)",
                         (domain, variant_id, country, zip_code, now, json.dumps(payload)))
        await db.commit()
    return payload
