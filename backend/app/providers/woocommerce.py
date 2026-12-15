"""Direct search of a WooCommerce store via its public Store API (/wp-json/wc/store/v1)."""
import asyncio
import html

from .. import http
from ..parse import is_relevant

MAX_PRODUCTS = 5
MAX_VARIATIONS = 8


def _price(prices: dict) -> tuple[float | None, str | None]:
    try:
        minor = int(prices.get("currency_minor_unit", 2))
        return int(prices["price"]) / (10 ** minor), prices.get("currency_code")
    except (KeyError, TypeError, ValueError):
        return None, None


def _offer(retailer, p, name, variant_title, prices, available, vid=None):
    amount, cur = _price(prices)
    if amount is None:
        return None
    brand = None
    for b in p.get("brands") or []:
        brand = b.get("name")
    cats = " ".join(c.get("name", "") for c in p.get("categories") or [])
    tags = " ".join(t.get("name", "") for t in p.get("tags") or [])
    imgs = p.get("images") or []
    return {
        "provider": "woocommerce",
        "title": html.unescape(name),
        "brand": html.unescape(brand) if brand else None,
        "variant_title": variant_title,
        "url": p.get("permalink"),
        "image": imgs[0].get("src") if imgs else None,
        "amount": amount,
        "currency": cur or retailer.get("currency"),
        "available": available,
        "variant_id": str(vid) if vid else None,
        "extra_text": f"{cats} {tags}",
        "parse_text": f"{name} {variant_title} {cats} {tags}",
    }


async def search(retailer: dict, q: str, tokens: list[str]) -> list[dict]:
    base = f"https://{retailer['domain']}/wp-json/wc/store/v1/products"
    items = await http.get_json(base, params={"search": q, "per_page": 20})
    relevant = [p for p in items or [] if is_relevant(tokens, html.unescape(p.get("name", "")),
                                                     " ".join(b.get("name", "") for b in p.get("brands") or []))]
    relevant = relevant[:MAX_PRODUCTS]
    offers = []
    for p in relevant:
        variations = (p.get("variations") or [])[:MAX_VARIATIONS]
        if not variations:
            o = _offer(retailer, p, p.get("name", ""), "", p.get("prices") or {}, p.get("is_in_stock"))
            if o:
                offers.append(o)
            continue

        async def fetch_var(v, p=p):
            vj = await http.get_json(f"{base}/{v['id']}")
            vt = " ".join(a.get("value", "") for a in v.get("attributes") or [])
            return _offer(retailer, p, p.get("name", ""), vt, vj.get("prices") or {}, vj.get("is_in_stock"), v["id"])

        res = await asyncio.gather(*(fetch_var(v) for v in variations), return_exceptions=True)
        got = [o for o in res if isinstance(o, dict)]
        if not got:  # fall back to the product-level price (lowest variation)
            o = _offer(retailer, p, p.get("name", ""), "", p.get("prices") or {}, p.get("is_in_stock"))
            if o:
                o["variant_title"] = "price shown is the lowest option"
                offers.append(o)
        offers.extend(got)
    return offers
