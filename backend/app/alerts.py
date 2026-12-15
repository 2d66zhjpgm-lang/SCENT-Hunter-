"""Price alerts: checked in the background on the computer running the backend.
Notifications are delivered with Web Push (works on iPhone for Home-Screen web apps, iOS 16.4+, over HTTPS)
and are also visible in the Alerts tab."""
import asyncio
import json
import logging
import time

from .config import settings
from .db import connect
from . import push, search

log = logging.getLogger(__name__)


def best_offer(done: dict, alert: dict) -> dict | None:
    cands = []
    for o in done["offers"]:
        if o.get("total_eur") is None or o.get("available") is False:
            continue
        if o["match"]["score"] < 70:
            continue
        if alert.get("size_ml") and (not o.get("size_ml") or abs(o["size_ml"] - alert["size_ml"]) > 0.6):
            continue
        if alert.get("concentration") and o.get("concentration") != alert["concentration"]:
            continue
        if o["shipping"]["status"] == "not_shipped" or o["trust"]["level"] == "low":
            continue
        cands.append(o)
    return min(cands, key=lambda o: o["total_eur"]) if cands else None


async def check(alert: dict, use_paid: bool) -> dict:
    done = await search.run(alert["query"], country=alert["country"], vat_rate=alert["vat_rate"],
                            use_paid=use_paid, refresh=True)
    best = best_offer(done, alert)
    ok = sum(1 for s in done["sources"] if s["status"] in ("ok", "no_results"))
    total = sum(1 for s in done["sources"] if s["status"] != "skipped")
    now = time.time()
    triggered = bool(best and best["total_eur"] <= alert["target_eur"])
    async with connect() as db:
        await db.execute(
            "UPDATE alerts SET last_checked_at=?, last_best_eur=?, last_best_url=?, last_best_retailer=?, "
            "last_best_is_complete=?, last_error=?, triggered_at=CASE WHEN ? THEN ? ELSE triggered_at END WHERE id=?",
            (now, best["total_eur"] if best else None, best["url"] if best else None,
             best["retailer_name"] if best else None, int(best["total_is_complete"]) if best else None,
             None if total else "no searchable sources", triggered, now, alert["id"]))
        await db.execute("INSERT INTO price_history VALUES (?,?,?,?,?,?)",
                         (alert["id"], now, best["total_eur"] if best else None, len(done["offers"]), ok, total))
        await db.commit()
    if triggered and (not alert.get("triggered_at") or (alert.get("last_best_eur") or 1e9) > best["total_eur"]):
        await push.send_to_device(alert["device_id"], {
            "title": "Price alert · " + alert["query"],
            "body": f"€{best['total_eur']:.2f}{'' if best['total_is_complete'] else ' + shipping'} at "
                    f"{best['retailer_name']} (target €{alert['target_eur']:.0f})",
            "url": f"/?tab=alerts&alert={alert['id']}",
        })
    return {"best": best, "triggered": triggered}


async def run_all() -> None:
    async with connect() as db:
        rows = await (await db.execute("SELECT * FROM alerts WHERE active=1")).fetchall()
    for r in rows:
        try:
            await check(dict(r), settings.alerts_use_paid_providers)
        except Exception as e:  # noqa: BLE001
            log.warning("alert %s failed: %s", r["id"], e)
            async with connect() as db:
                await db.execute("UPDATE alerts SET last_error=?, last_checked_at=? WHERE id=?",
                                 (str(e)[:200], time.time(), r["id"]))
                await db.commit()
        await asyncio.sleep(5)  # be gentle with stores


async def loop() -> None:
    if settings.alert_check_interval_hours <= 0:
        return
    await asyncio.sleep(60)
    while True:
        try:
            await run_all()
        except Exception as e:  # noqa: BLE001
            log.warning("alert loop error: %s", e)
        await asyncio.sleep(settings.alert_check_interval_hours * 3600)


async def list_for(device_id: str) -> list[dict]:
    async with connect() as db:
        rows = await (await db.execute("SELECT * FROM alerts WHERE device_id=? ORDER BY created_at DESC",
                                       (device_id,))).fetchall()
        out = []
        for r in rows:
            h = await (await db.execute(
                "SELECT checked_at, best_eur FROM price_history WHERE alert_id=? ORDER BY checked_at DESC LIMIT 30",
                (r["id"],))).fetchall()
            d = dict(r)
            d["history"] = [dict(x) for x in reversed(h)]
            out.append(d)
    return out


_ = json
