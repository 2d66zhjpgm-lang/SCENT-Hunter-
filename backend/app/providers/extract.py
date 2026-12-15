"""Read real product data from a retailer page found by web discovery.

Only structured data published by the store itself is used:
  1. Shopify product pages -> the store's /products/<handle>.json (exact variant prices)
  2. schema.org Product/Offer JSON-LD
  3. schema.org microdata (itemprop=price / priceCurrency)
  4. OpenGraph product price tags (product:price:amount / og:price:amount)
If none is present the page is reported as a "lead" (store found, price not readable) - never guessed."""
import json
import re
from urllib.parse import urljoin, urlparse

from selectolax.lexbor import LexborHTMLParser as HTMLParser

from .. import http
from . import shopify

SHOPIFY_PRODUCT_RE = re.compile(r"^(?:/[a-z]{2}(?:-[a-z]{2})?)?(?:/collections/[^/]+)?/products/([^/?#]+)", re.I)


def _types(node) -> set[str]:
    t = node.get("@type")
    if isinstance(t, list):
        return {str(x).lower() for x in t}
    return {str(t).lower()} if t else set()


def _walk(obj):
    if isinstance(obj, list):
        for x in obj:
            yield from _walk(x)
    elif isinstance(obj, dict):
        yield obj
        for k in ("@graph", "mainEntity", "itemListElement", "item"):
            if k in obj:
                yield from _walk(obj[k])


def _num(v):
    if v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(" ", "").replace(" ", "")
    if re.match(r"^\d{1,3}(\.\d{3})+(,\d+)?$", s):  # 1.234,56
        s = s.replace(".", "").replace(",", ".")
    elif re.match(r"^\d+,\d{1,2}$", s):
        s = s.replace(",", ".")
    else:
        s = s.replace(",", "")
    try:
        return float(re.sub(r"[^\d.]", "", s))
    except ValueError:
        return None


def _avail(v):
    if not v:
        return None
    v = str(v).lower()
    if "instock" in v or "limitedavailability" in v or "preorder" in v:
        return True
    if "outofstock" in v or "soldout" in v or "discontinued" in v:
        return False
    return None


def _offers_from_jsonld(doc: HTMLParser, page_url: str) -> list[dict]:
    out = []
    for s in doc.css('script[type="application/ld+json"]'):
        try:
            data = json.loads(s.text(strip=True) or "null")
        except (json.JSONDecodeError, ValueError):
            continue
        for node in _walk(data):
            types = _types(node)
            if not ({"product", "productgroup"} & types):
                continue
            name = node.get("name")
            brand = node.get("brand")
            if isinstance(brand, dict):
                brand = brand.get("name")
            elif isinstance(brand, list) and brand:
                brand = brand[0].get("name") if isinstance(brand[0], dict) else str(brand[0])
            img = node.get("image")
            if isinstance(img, list):
                img = img[0] if img else None
            if isinstance(img, dict):
                img = img.get("url")
            variants = [node] + [v for v in (node.get("hasVariant") or []) if isinstance(v, dict)]
            for prod in variants:
                offers = prod.get("offers")
                if isinstance(offers, dict):
                    offers = [offers]
                for off in offers or []:
                    if not isinstance(off, dict):
                        continue
                    price = _num(off.get("price") or off.get("lowPrice"))
                    if price is None and isinstance(off.get("priceSpecification"), dict):
                        price = _num(off["priceSpecification"].get("price"))
                    cur = off.get("priceCurrency") or (off.get("priceSpecification") or {}).get("priceCurrency")
                    if price is None or price <= 0 or not cur:
                        continue
                    vname = prod.get("name") if prod is not node else ""
                    out.append({
                        "title": name or vname,
                        "brand": brand,
                        "variant_title": (vname if vname and vname != name else "") or
                                         (f"{prod.get('size')}" if prod.get("size") else ""),
                        "url": urljoin(page_url, off.get("url") or page_url),
                        "image": img if isinstance(img, str) else None,
                        "amount": price,
                        "currency": str(cur).upper()[:3],
                        "available": _avail(off.get("availability")),
                        "is_low_price": "lowPrice" in off and "price" not in off,
                    })
    return out


def _offers_from_meta(doc: HTMLParser, page_url: str) -> list[dict]:
    def meta(*names):
        for n in names:
            el = doc.css_first(f'meta[property="{n}"]') or doc.css_first(f'meta[name="{n}"]')
            if el and el.attributes.get("content"):
                return el.attributes["content"]
        return None

    price = meta("product:price:amount", "og:price:amount")
    cur = meta("product:price:currency", "og:price:currency")
    if not price:
        el = doc.css_first('[itemprop="price"]')
        if el:
            price = el.attributes.get("content") or el.text(strip=True)
        el = doc.css_first('[itemprop="priceCurrency"]')
        if el:
            cur = el.attributes.get("content") or el.text(strip=True)
    p = _num(price)
    if not p or not cur or len(cur.strip()) != 3:
        return []
    title = meta("og:title") or (doc.css_first("title").text(strip=True) if doc.css_first("title") else page_url)
    return [{
        "title": title, "brand": meta("product:brand", "og:brand"), "variant_title": "", "url": page_url,
        "image": meta("og:image"), "amount": p, "currency": cur.strip().upper(),
        "available": _avail(meta("product:availability", "og:availability")),
    }]


async def extract(url: str) -> tuple[list[dict], dict]:
    """Returns (offers, page_info). page_info has platform hints for retailer discovery."""
    parsed = urlparse(url)
    domain = parsed.netloc.lower()
    m = SHOPIFY_PRODUCT_RE.match(parsed.path)
    r = await http.get(url, accept="text/html,application/xhtml+xml")
    if r.status_code != 200:
        raise http.FetchError(f"HTTP {r.status_code}")
    final = str(r.url)
    text = r.text
    info = {"domain": urlparse(final).netloc.lower() or domain, "title": None,
            "is_shopify": "cdn.shopify.com" in text or "Shopify.shop" in text,
            "is_woocommerce": "woocommerce" in text.lower()}
    if info["is_shopify"] and m:
        try:
            offers = await shopify.product_offers({"domain": info["domain"], "currency": None}, m.group(1),
                                                  base_url=f"https://{info['domain']}")
            # Shopify product JSON has no currency; read the page's own currency declaration
            cm = re.search(r'Shopify\.currency\s*=\s*\{"active":"([A-Z]{3})"', text) or \
                re.search(r'"currency(?:Code)?"\s*:\s*"([A-Z]{3})"', text)
            if offers and cm:
                for o in offers:
                    o["currency"] = cm.group(1)
                return offers, info
        except http.FetchError:
            pass
    doc = HTMLParser(text)
    t = doc.css_first("title")
    info["title"] = t.text(strip=True) if t else None
    offers = _offers_from_jsonld(doc, final) or _offers_from_meta(doc, final)
    for o in offers:
        o["provider"] = "web"
        o.setdefault("parse_text", f"{o['title']} {o.get('variant_title') or ''}")
    return offers, info
