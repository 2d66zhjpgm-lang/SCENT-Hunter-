"""Shared, polite HTTP client: identifiable UA, timeouts, per-host concurrency limits, size caps."""
import asyncio
import ipaddress
import socket
from collections import defaultdict
from urllib.parse import urlparse

import httpx

from .config import settings

_client: httpx.AsyncClient | None = None
_host_sems: dict[str, asyncio.Semaphore] = defaultdict(lambda: asyncio.Semaphore(settings.per_host_concurrency))
_global_sem = asyncio.Semaphore(24)
MAX_BYTES = 2_500_000


def client() -> httpx.AsyncClient:
    global _client
    if _client is None:
        _client = httpx.AsyncClient(
            timeout=httpx.Timeout(settings.request_timeout_s, connect=6.0),
            follow_redirects=True,
            headers={"User-Agent": settings.user_agent, "Accept-Language": "en;q=0.9,fr;q=0.8,de;q=0.7"},
            limits=httpx.Limits(max_connections=60, max_keepalive_connections=20),
        )
    return _client


async def close() -> None:
    global _client
    if _client is not None:
        await _client.aclose()
        _client = None


class FetchError(Exception):
    pass


_public_cache: dict[str, bool] = {}


async def _is_public(host: str) -> bool:
    """Block requests to localhost / private networks (SSRF protection for user- or web-supplied URLs)."""
    h = host.split(":")[0].strip("[]")
    if h in _public_cache:
        return _public_cache[h]
    if h == "localhost" or h.endswith(".local") or h.endswith(".internal"):
        ok = False
    else:
        try:
            infos = await asyncio.get_running_loop().getaddrinfo(h, 443, type=socket.SOCK_STREAM)
            addrs = {i[4][0] for i in infos}
            ok = bool(addrs) and all(ipaddress.ip_address(a.split("%")[0]).is_global for a in addrs)
        except (OSError, ValueError):
            ok = True  # let the real request fail with a clear network error (e.g. behind a proxy)
    _public_cache[h] = ok
    return ok


async def get(url: str, *, params=None, headers=None, accept="*/*", http=None,
              allow_private: bool = False) -> httpx.Response:
    host = urlparse(url).netloc.lower()
    if urlparse(url).scheme not in ("http", "https"):
        raise FetchError("unsupported URL scheme")
    if not allow_private and not await _is_public(host):
        raise FetchError(f"refusing to contact private/local address {host}")
    c = http or client()
    async with _global_sem, _host_sems[host]:
        try:
            async with c.stream("GET", url, params=params, headers={"Accept": accept, **(headers or {})}) as r:
                chunks, size = [], 0
                async for chunk in r.aiter_bytes():
                    size += len(chunk)
                    if size > MAX_BYTES:
                        break
                    chunks.append(chunk)
                r._content = b"".join(chunks)  # noqa: SLF001 - keep the (capped) body
                return r
        except httpx.TimeoutException as e:
            raise FetchError(f"timeout contacting {host}") from e
        except httpx.HTTPError as e:
            raise FetchError(f"network error contacting {host}: {type(e).__name__}") from e


async def get_json(url: str, **kw):
    r = await get(url, accept="application/json", **kw)
    if r.status_code != 200:
        raise FetchError(f"HTTP {r.status_code} from {urlparse(url).netloc}")
    try:
        return r.json()
    except ValueError as e:
        raise FetchError(f"non-JSON response from {urlparse(url).netloc}") from e
