"""Retailer registry.

CURATED is a starting list of independent / specialist perfume retailers in many countries.
Nothing here is assumed about their technology: on first use the backend *detects* whether each
store exposes a public product search it can query (Shopify storefront JSON or the WooCommerce
Store API). Stores without one are reported as "not directly searchable" and are only reached
through web discovery (Brave / SearXNG / Google Shopping). Users can add their own retailers, and
stores found through web discovery are added automatically when they are directly searchable.

tier: boutique (specialist niche perfumery), discounter (grey-market / discount), decants
(splits & samples), department (department store), marketplace.
"""
import asyncio
import json
import logging
import time
from urllib.parse import urlparse

from . import http
from .db import connect

log = logging.getLogger(__name__)

CURATED: list[dict] = [
    # United States
    {"domain": "www.twistedlily.com", "name": "Twisted Lily", "country": "US", "tier": "boutique"},
    {"domain": "www.luckyscent.com", "name": "Luckyscent", "country": "US", "tier": "boutique"},
    {"domain": "www.aedes.com", "name": "Aedes de Venustas", "country": "US", "tier": "boutique"},
    {"domain": "www.minnewyork.com", "name": "MiN New York", "country": "US", "tier": "boutique"},
    {"domain": "www.osswaldnyc.com", "name": "Osswald NYC", "country": "US", "tier": "boutique"},
    {"domain": "www.indigoperfumery.com", "name": "Indigo Perfumery", "country": "US", "tier": "boutique"},
    {"domain": "www.ministryofscent.com", "name": "Ministry of Scent", "country": "US", "tier": "boutique"},
    {"domain": "www.beautyhabit.com", "name": "Beauty Habit", "country": "US", "tier": "boutique"},
    {"domain": "www.scentsplit.com", "name": "Scent Split", "country": "US", "tier": "decants"},
    {"domain": "www.surrendertochance.com", "name": "Surrender to Chance", "country": "US", "tier": "decants"},
    {"domain": "www.maxaroma.com", "name": "MaxAroma", "country": "US", "tier": "discounter"},
    # Canada
    {"domain": "fragrancebuy.ca", "name": "FragranceBuy", "country": "CA", "tier": "discounter"},
    {"domain": "www.etiket.ca", "name": "Etiket", "country": "CA", "tier": "boutique"},
    # United Kingdom
    {"domain": "www.lessenteurs.com", "name": "Les Senteurs", "country": "GB", "tier": "boutique"},
    {"domain": "www.bloomperfume.co.uk", "name": "Bloom Perfumery", "country": "GB", "tier": "boutique"},
    {"domain": "www.roullierwhite.com", "name": "Roullier White", "country": "GB", "tier": "boutique"},
    {"domain": "www.averyperfumegallery.com", "name": "Avery Perfume Gallery", "country": "GB", "tier": "boutique"},
    # France
    {"domain": "www.jovoyparis.com", "name": "Jovoy Paris", "country": "FR", "tier": "boutique"},
    {"domain": "www.nose.fr", "name": "Nose Paris", "country": "FR", "tier": "boutique"},
    # Germany
    {"domain": "www.first-in-fragrance.com", "name": "First in Fragrance", "country": "DE", "tier": "boutique"},
    {"domain": "www.essenza-nobile.de", "name": "Essenza Nobile", "country": "DE", "tier": "boutique"},
    # Italy
    {"domain": "www.mazzolari.com", "name": "Mazzolari", "country": "IT", "tier": "boutique"},
    {"domain": "www.campomarzio70.it", "name": "Campomarzio70", "country": "IT", "tier": "boutique"},
    # Spain
    {"domain": "www.isolee.com", "name": "Isolée", "country": "ES", "tier": "boutique"},
    {"domain": "www.laconicum.com", "name": "Laconicum", "country": "ES", "tier": "boutique"},
    # Netherlands
    {"domain": "www.skins.nl", "name": "Skins Cosmetics", "country": "NL", "tier": "boutique"},
    # Poland
    {"domain": "www.quality-missala.pl", "name": "Quality Missala", "country": "PL", "tier": "boutique"},
    # Australia
    {"domain": "www.libertineparfumerie.com.au", "name": "Libertine Parfumerie", "country": "AU", "tier": "boutique"},
    {"domain": "www.peonymelbourne.com.au", "name": "Peony Melbourne", "country": "AU", "tier": "boutique"},
    # Japan
    {"domain": "noseshop.jp", "name": "Nose Shop", "country": "JP", "tier": "boutique"},
    # Arabic / Middle-Eastern perfumery specialists (Lattafa, Afnan, Armaf, Rasasi, Al Haramain, Maison Alhambra…)
    # Country/currency/shipping countries are taken from each store's own /meta.json when it is detected.
    {"domain": "www.orientfragance.com", "name": "Orient Fragance", "country": "ES", "tier": "boutique"},
    {"domain": "arabicparfums.com", "name": "Arabic Parfums", "country": "ES", "tier": "boutique"},
    {"domain": "shahrazada.com", "name": "Shahrazada", "country": None, "tier": "boutique"},
    {"domain": "www.intenseoud.com", "name": "Intense Oud", "country": "US", "tier": "boutique"},
    {"domain": "swissarabian.com", "name": "Swiss Arabian (brand store)", "country": "AE", "tier": "boutique"},
    {"domain": "www.justmylook.com", "name": "Justmylook", "country": "GB", "tier": "department"},
    {"domain": "www.fragrancehub.co.uk", "name": "Fragrance Hub", "country": "GB", "tier": "discounter"},
    {"domain": "boozyshop.com", "name": "Boozyshop", "country": "NL", "tier": "department"},
]

DETECT_MAX_AGE_S = 7 * 86400
SEARCHABLE = ("shopify", "woocommerce")

# ccTLD -> ISO country (for retailers we only know by URL)
CCTLD = {"uk": "GB", "fr": "FR", "de": "DE", "it": "IT", "es": "ES", "nl": "NL", "be": "BE", "at": "AT", "ch": "CH",
         "pl": "PL", "se": "SE", "dk": "DK", "fi": "FI", "no": "NO", "pt": "PT", "ie": "IE", "cz": "CZ", "gr": "GR",
         "hu": "HU", "ro": "RO", "bg": "BG", "hr": "HR", "si": "SI", "sk": "SK", "lt": "LT", "lv": "LV", "ee": "EE",
         "lu": "LU", "mt": "MT", "cy": "CY", "ca": "CA", "au": "AU", "nz": "NZ", "jp": "JP", "ae": "AE", "sa": "SA",
         "sg": "SG", "hk": "HK", "kr": "KR", "in": "IN", "br": "BR", "mx": "MX", "tr": "TR", "ua": "UA", "ru": "RU",
         "za": "ZA", "il": "IL", "kw": "KW", "qa": "QA"}

MARKETPLACES = {"amazon", "ebay", "walmart", "aliexpress", "etsy", "allegro", "vinted", "mercari", "rakuten", "temu",
                "wish", "noon", "jumia", "bol", "cdiscount", "fruugo", "zalando", "notino"}


def country_from_domain(domain: str) -> str | None:
    tld = domain.rsplit(".", 1)[-1].lower()
    return CCTLD.get(tld)


def is_marketplace(domain: str) -> bool:
    parts = domain.lower().split(".")
    return any(p in MARKETPLACES for p in parts)


def norm_domain(d: str) -> str:
    d = d.strip().lower()
    if "://" in d:
        d = urlparse(d).netloc
    return d.split("/")[0]


async def seed() -> None:
    async with connect() as db:
        for r in CURATED:
            await db.execute(
                "INSERT OR IGNORE INTO retailers(domain, name, country, tier, origin) VALUES (?,?,?,?, 'curated')",
                (r["domain"], r["name"], r["country"], r["tier"]),
            )
        await db.commit()


async def all_retailers(enabled_only: bool = False) -> list[dict]:
    async with connect() as db:
        q = "SELECT * FROM retailers" + (" WHERE enabled=1" if enabled_only else "") + " ORDER BY origin, name"
        rows = await (await db.execute(q)).fetchall()
    out = []
    for r in rows:
        d = dict(r)
        d["ships_to"] = json.loads(d["ships_to"]) if d["ships_to"] else None
        out.append(d)
    return out


async def get(domain: str) -> dict | None:
    async with connect() as db:
        r = await (await db.execute("SELECT * FROM retailers WHERE domain=?", (domain,))).fetchone()
    if not r:
        return None
    d = dict(r)
    d["ships_to"] = json.loads(d["ships_to"]) if d["ships_to"] else None
    return d


async def _update(domain: str, **fields) -> None:
    if "ships_to" in fields and fields["ships_to"] is not None:
        fields["ships_to"] = json.dumps(fields["ships_to"])
    cols = ", ".join(f"{k}=?" for k in fields)
    async with connect() as db:
        await db.execute(f"UPDATE retailers SET {cols} WHERE domain=?", (*fields.values(), domain))
        await db.commit()


async def _probe(url: str, params=None):
    """Returns (json_or_None, reachable: bool)."""
    try:
        r = await http.get(url, params=params, accept="application/json")
    except http.FetchError:
        return None, False
    if r.status_code in (403, 429, 503) and not r.content.strip().startswith(b"{"):
        return None, False  # blocked / rate-limited / bot wall: we cannot tell the platform
    try:
        return (r.json() if r.status_code == 200 else None), True
    except ValueError:
        return None, True


async def detect(domain: str) -> dict:
    """Detect a store's platform and read the store's own published metadata."""
    base = f"https://{domain}"
    # 1) Shopify publishes /meta.json (name, country, currency, ships_to_countries)
    j, reach1 = await _probe(f"{base}/meta.json")
    if isinstance(j, dict) and ("myshopify_domain" in j or ("currency" in j and "ships_to_countries" in j)):
        fields = dict(platform="shopify", currency=j.get("currency"), meta_fetched_at=time.time(),
                      ships_to=j.get("ships_to_countries") or None, last_error=None)
        if j.get("country"):
            fields["country"] = j["country"]
        return fields
    # 2) WooCommerce Store API (public, no key)
    j, reach2 = await _probe(f"{base}/wp-json/wc/store/v1/products", {"per_page": 1})
    if isinstance(j, list):
        cur = None
        try:
            cur = j[0]["prices"]["currency_code"] if j else None
        except (KeyError, IndexError, TypeError):
            pass
        return dict(platform="woocommerce", currency=cur, meta_fetched_at=time.time(), last_error=None)
    if not reach1 and not reach2:
        # transient or blocked: retry in about an hour instead of caching a wrong verdict
        return dict(platform="unreachable", meta_fetched_at=time.time() - DETECT_MAX_AGE_S + 3600,
                    last_error="Store could not be reached (network error or bot protection); will retry")
    return dict(platform="unsupported", meta_fetched_at=time.time(),
                last_error="No public product search API detected — store is only reachable via web discovery")


async def ensure_detected(retailers: list[dict]) -> list[dict]:
    stale = [r for r in retailers if not r.get("meta_fetched_at") or time.time() - r["meta_fetched_at"] > DETECT_MAX_AGE_S]

    async def one(r):
        try:
            fields = await detect(r["domain"])
        except Exception as e:  # noqa: BLE001
            fields = dict(platform="unknown", meta_fetched_at=time.time() - DETECT_MAX_AGE_S + 3600,
                          last_error=f"detection failed: {e}")
        await _update(r["domain"], **fields)
        r.update(fields)

    await asyncio.gather(*(one(r) for r in stale))
    return retailers


async def add(domain: str, *, origin: str, name: str | None = None, country: str | None = None,
              tier: str | None = None) -> dict | None:
    domain = norm_domain(domain)
    if not domain or "." not in domain:
        return None
    async with connect() as db:
        await db.execute(
            "INSERT OR IGNORE INTO retailers(domain, name, country, tier, origin, discovered_at) VALUES (?,?,?,?,?,?)",
            (domain, name or domain, country or country_from_domain(domain),
             tier or ("marketplace" if is_marketplace(domain) else "unverified"), origin, time.time()),
        )
        await db.commit()
    r = await get(domain)
    if r and not r.get("meta_fetched_at"):
        await ensure_detected([r])
    return await get(domain)


async def set_enabled(domain: str, enabled: bool) -> None:
    await _update(domain, enabled=1 if enabled else 0)


async def remove(domain: str) -> None:
    async with connect() as db:
        await db.execute("DELETE FROM retailers WHERE domain=? AND origin!='curated'", (domain,))
        await db.commit()


async def mark(domain: str, ok: bool, error: str | None = None) -> None:
    if ok:
        await _update(domain, last_ok_at=time.time(), last_error=None)
    else:
        await _update(domain, last_error=error)
