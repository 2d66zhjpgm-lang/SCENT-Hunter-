"""Direct search of a Shopify store via its public storefront JSON endpoints:
/search/suggest.json (predictive search) -> /products/<handle>.json (all variants with exact prices).
Prices are in the store's base currency published in /meta.json."""
import asyncio
import re

from .. import http
from ..parse import is_relevant, norm

MAX_PRODUCTS_PER_STORE = 5


def _clean_html(s: str | None) -> str:
    return re.sub(r"<[^>]+>", " ", s or "")[:600]


async def product_offers(retailer: dict, handle: str, available_hint=None, base_url=None) -> list[dict]:
    base = base_url or f"https://{retailer['domain']}"
    j = await http.get_json(f"{base}/products/{handle}.json")
    p = j.get("product") or {}
    img = (p.get("image") or {}).get("src")
    tags = p.get("tags") if isinstance(p.get("tags"), str) else ", ".join(p.get("tags") or [])
    out = []
    for v in p.get("variants") or []:
        try:
            amount = float(v.get("price"))
        except (TypeError, ValueError):
            continue
        vt = v.get("title") if v.get("title") not in (None, "Default Title") else ""
        compare = v.get("compare_at_price")
        out.append({
            "provider": "shopify",
            "title": p.get("title") or handle,
            "brand": p.get("vendor"),
            "variant_title": vt,
            "url": f"{base}/products/{handle}" + (f"?variant={v['id']}" if v.get("id") else ""),
            "image": img,
            "amount": amount,
            "compare_at": float(compare) if compare not in (None, "", "0.00") else None,
            "currency": retailer.get("currency"),
            "available": v.get("available", available_hint),
            "variant_id": str(v.get("id")) if v.get("id") else None,
            "sku": v.get("sku"),
            "extra_text": f"{p.get('product_type') or ''} {tags} {_clean_html(p.get('body_html'))[:200]}",
            "parse_text": f"{p.get('title')} {vt} {p.get('product_type') or ''} {tags}",
        })
    return out


async def search(retailer: dict, q: str, tokens: list[str]) -> list[dict]:
    base = f"https://{retailer['domain']}"
    j = await http.get_json(
        f"{base}/search/suggest.json",
        params={"q": q, "resources[type]": "product", "resources[limit]": 10,
                "resources[options][unavailable_products]": "last"},
    )
    products = (((j or {}).get("resources") or {}).get("results") or {}).get("products") or []
    relevant = [p for p in products if is_relevant(tokens, p.get("vendor"), p.get("title"), p.get("type"))]
    # prefer full bottles over samples when we must cap the count
    relevant.sort(key=lambda p: ("sample" in norm(p.get("title")) or "sample" in (p.get("handle") or "")))
    relevant = relevant[:MAX_PRODUCTS_PER_STORE]
    results = await asyncio.gather(
        *(product_offers(retailer, p["handle"], p.get("available"), base) for p in relevant), return_exceptions=True
    )
    offers: list[dict] = []
    errors = 0
    for p, res in zip(relevant, results):
        if isinstance(res, Exception):
            errors += 1
            continue
        for o in res:
            if o["available"] is None:
                o["available"] = p.get("available")
        offers.extend(res)
    if relevant and errors == len(relevant):
        raise http.FetchError("search worked but product pages could not be read")
    return offers
