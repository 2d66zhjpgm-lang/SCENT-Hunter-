"""Currency conversion to EUR using the European Central Bank daily reference rates.
Fallback for currencies the ECB does not publish (e.g. AED, SAR): open.er-api.com (free, no key).
If no rate can be obtained, conversion is reported as unavailable - never guessed."""
import logging
import time
import xml.etree.ElementTree as ET

from . import http
from .db import connect

log = logging.getLogger(__name__)
ECB_URL = "https://www.ecb.europa.eu/stats/eurofxref/eurofxref-daily.xml"
ER_API_URL = "https://open.er-api.com/v6/latest/EUR"
MAX_AGE_S = 12 * 3600

_mem: dict[str, dict] = {}
_mem_loaded_at = 0.0


async def _refresh() -> None:
    rates: list[tuple[str, float, str, str]] = []
    try:
        r = await http.get(ECB_URL, accept="application/xml")
        root = ET.fromstring(r.content)
        for cube in root.iter():
            if cube.get("time"):
                as_of = cube.get("time")
                for c in cube:
                    rates.append((c.get("currency"), float(c.get("rate")), as_of, "ECB"))
    except Exception as e:  # noqa: BLE001
        log.warning("ECB rates unavailable: %s", e)
    try:
        j = await http.get_json(ER_API_URL)
        if j.get("result") == "success":
            have = {c for c, *_ in rates}
            as_of = j.get("time_last_update_utc", "")[:16]
            for cur, v in j["rates"].items():
                if cur not in have and cur != "EUR":
                    rates.append((cur, float(v), as_of, "open.er-api.com"))
    except Exception as e:  # noqa: BLE001
        log.info("secondary FX source unavailable: %s", e)
    if not rates:
        return
    now = time.time()
    async with connect() as db:
        await db.executemany(
            "INSERT OR REPLACE INTO fx_rates(currency, per_eur, as_of, source, fetched_at) VALUES (?,?,?,?,?)",
            [(c, v, a, s, now) for c, v, a, s in rates],
        )
        await db.commit()


async def _load() -> None:
    global _mem, _mem_loaded_at
    async with connect() as db:
        cur = await db.execute("SELECT * FROM fx_rates")
        rows = await cur.fetchall()
    _mem = {r["currency"]: dict(r) for r in rows}
    _mem["EUR"] = {"currency": "EUR", "per_eur": 1.0, "as_of": "", "source": "identity", "fetched_at": time.time()}
    _mem_loaded_at = time.time()


async def ensure_fresh() -> None:
    newest = max((r["fetched_at"] for c, r in _mem.items() if c != "EUR"), default=0)
    if time.time() - newest > MAX_AGE_S:
        await _load()
        newest = max((r["fetched_at"] for c, r in _mem.items() if c != "EUR"), default=0)
        if time.time() - newest > MAX_AGE_S:
            await _refresh()
            await _load()


def to_eur(amount: float | None, currency: str | None) -> float | None:
    if amount is None or not currency:
        return None
    r = _mem.get(currency.upper())
    if not r or not r["per_eur"]:
        return None
    return round(amount / r["per_eur"], 2)


def info(currency: str | None = None) -> dict:
    if currency:
        r = _mem.get(currency.upper())
        return {"currency": currency, "per_eur": r["per_eur"], "as_of": r["as_of"], "source": r["source"]} if r else {}
    ecb = _mem.get("USD")
    return {"as_of": ecb["as_of"] if ecb else None, "source": ecb["source"] if ecb else None,
            "currencies": len(_mem)}
