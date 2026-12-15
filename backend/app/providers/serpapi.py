"""Google Shopping results via SerpAPI (requires SERPAPI_KEY).
Prices are those shown in Google Shopping for the chosen country; they are not re-verified on the store page."""
import re

from .. import http
from ..config import settings
from ..providers.extract import _num

SYMBOLS = {"€": "EUR", "£": "GBP", "¥": "JPY", "₹": "INR", "₩": "KRW", "zł": "PLN", "kr": "SEK", "CHF": "CHF",
           "A$": "AUD", "C$": "CAD", "CA$": "CAD", "AU$": "AUD", "US$": "USD", "Kč": "CZK", "Ft": "HUF"}
COUNTRY_CUR = {"us": "USD", "gb": "GBP", "ca": "CAD", "au": "AUD", "jp": "JPY", "ch": "CHF", "se": "SEK", "dk": "DKK",
               "no": "NOK", "pl": "PLN", "cz": "CZK", "hu": "HUF", "ro": "RON", "in": "INR", "ae": "AED"}
EURO = {"at", "be", "hr", "cy", "ee", "fi", "fr", "de", "gr", "ie", "it", "lv", "lt", "lu", "mt", "nl", "pt", "sk",
        "si", "es"}


def _currency(price: str, gl: str) -> str | None:
    for sym, cur in sorted(SYMBOLS.items(), key=lambda kv: -len(kv[0])):
        if sym in price:
            return cur
    if "$" in price:
        return COUNTRY_CUR.get(gl, "USD") if gl in ("us", "ca", "au") else None
    return "EUR" if gl in EURO else COUNTRY_CUR.get(gl)


def _delivery(text: str | None, cur: str | None) -> dict | None:
    if not text:
        return None
    t = text.lower()
    if "free" in t and ("delivery" in t or "shipping" in t):
        return {"amount": 0.0, "currency": cur, "text": text}
    m = re.search(r"([\d.,]+)", text)
    if m and ("delivery" in t or "shipping" in t):
        v = _num(m.group(1))
        if v is not None:
            return {"amount": v, "currency": cur, "text": text}
    return None


async def search(q: str, country: str) -> list[dict]:
    gl = (country or "fr").lower()
    j = await http.get_json("https://serpapi.com/search.json", params={
        "engine": "google_shopping", "q": q, "gl": gl, "hl": "en", "api_key": settings.serpapi_key, "num": 40})
    if j.get("error"):
        raise http.FetchError(f"SerpAPI: {j['error']}")
    out = []
    for r in (j.get("shopping_results") or []) + (j.get("inline_shopping_results") or []):
        price_s = r.get("price") or ""
        amount = r.get("extracted_price")
        cur = _currency(price_s, gl)
        if amount is None or cur is None:
            continue
        out.append({
            "provider": "google_shopping",
            "title": r.get("title"),
            "brand": None,
            "variant_title": "",
            "url": r.get("link") or r.get("product_link"),
            "image": r.get("thumbnail"),
            "amount": float(amount),
            "currency": cur,
            "available": None,
            "retailer_name": r.get("source"),
            "shipping_hint": _delivery(r.get("delivery"), cur),
            "listing_country": gl.upper(),
            "condition": r.get("second_hand_condition"),
            "parse_text": f"{r.get('title')} {r.get('second_hand_condition') or ''}",
        })
    return out
