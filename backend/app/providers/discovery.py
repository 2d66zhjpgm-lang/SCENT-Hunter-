"""Web discovery providers: they return candidate retailer pages (URLs), not prices.
Prices are then read from each page's own structured data by extract.py."""
from urllib.parse import urlparse

from .. import http
from ..config import settings

# Sites that talk about perfume but do not sell it (or cannot be read automatically)
NON_SHOPS = {
    "fragrantica", "basenotes", "parfumo", "reddit", "youtube", "wikipedia", "pinterest", "instagram", "facebook",
    "tiktok", "twitter", "x.com", "quora", "medium", "nstperfume", "kafkaesqueblog", "fragrancex.com/blog",
    "perfumeposse", "boisdejasmin", "theperfumedcourt", "olfactoryodyssey", "linkedin", "google", "bing",
    "duckduckgo", "wikidata", "imdb", "trustpilot", "glamour", "vogue", "allure", "byrdie", "gq", "esquire",
    "elle", "harpersbazaar", "cosmopolitan", "parfumdreams.de/blog", "perfumesociety", "scentbird",
}


def is_shop_candidate(url: str) -> bool:
    host = urlparse(url).netloc.lower()
    return bool(host) and not any(n in host or n in url.lower() for n in NON_SHOPS)


def build_query(q: str) -> str:
    return f"{q} perfume buy"


async def brave(q: str, country: str) -> list[dict]:
    j = await http.get_json(
        "https://api.search.brave.com/res/v1/web/search",
        params={"q": build_query(q), "count": 20, "safesearch": "off"},
        headers={"X-Subscription-Token": settings.brave_api_key},
    )
    res = ((j or {}).get("web") or {}).get("results") or []
    return [{"url": r.get("url"), "title": r.get("title"), "snippet": r.get("description")} for r in res if r.get("url")]


async def searxng(q: str, country: str) -> list[dict]:
    j = await http.get_json(
        settings.searxng_url.rstrip("/") + "/search",
        params={"q": build_query(q), "format": "json", "categories": "general", "language": "all"},
        allow_private=True,
    )
    res = (j or {}).get("results") or []
    return [{"url": r.get("url"), "title": r.get("title"), "snippet": r.get("content")} for r in res if r.get("url")]
