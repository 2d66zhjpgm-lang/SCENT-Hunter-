"""SQLite storage (single file, no server). Only data that must live server-side is kept here:
exchange rates, retailer metadata, caches, price alerts and push subscriptions.
Favorites, saved searches and history stay on the phone (local-first)."""
import json
import time
from contextlib import asynccontextmanager

import aiosqlite

from .config import settings

SCHEMA = """
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS fx_rates (
  currency TEXT PRIMARY KEY, per_eur REAL NOT NULL, as_of TEXT NOT NULL, source TEXT NOT NULL, fetched_at REAL NOT NULL
);
CREATE TABLE IF NOT EXISTS retailers (
  domain TEXT PRIMARY KEY,
  name TEXT, country TEXT, currency TEXT, platform TEXT, tier TEXT,
  origin TEXT NOT NULL DEFAULT 'curated',          -- curated | discovered
  ships_to TEXT,                                     -- JSON list of ISO country codes, if published by the store
  meta_fetched_at REAL, enabled INTEGER NOT NULL DEFAULT 1,
  notes TEXT, last_error TEXT, last_ok_at REAL, discovered_at REAL
);
CREATE TABLE IF NOT EXISTS shipping_rules (
  domain TEXT NOT NULL, country TEXT NOT NULL,
  cost REAL NOT NULL, currency TEXT NOT NULL, free_over REAL,
  note TEXT, source_url TEXT, updated_at REAL NOT NULL,
  PRIMARY KEY (domain, country)
);
CREATE TABLE IF NOT EXISTS search_cache (key TEXT PRIMARY KEY, created_at REAL NOT NULL, payload TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shipping_quotes (
  domain TEXT NOT NULL, variant_id TEXT NOT NULL, country TEXT NOT NULL, zip TEXT NOT NULL,
  fetched_at REAL NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (domain, variant_id, country, zip)
);
CREATE TABLE IF NOT EXISTS alerts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  device_id TEXT NOT NULL, query TEXT NOT NULL, size_ml REAL, concentration TEXT,
  target_eur REAL NOT NULL, country TEXT NOT NULL, vat_rate REAL NOT NULL,
  created_at REAL NOT NULL, active INTEGER NOT NULL DEFAULT 1,
  last_checked_at REAL, last_best_eur REAL, last_best_url TEXT, last_best_retailer TEXT,
  last_best_is_complete INTEGER, triggered_at REAL, last_error TEXT
);
CREATE TABLE IF NOT EXISTS price_history (
  alert_id INTEGER NOT NULL, checked_at REAL NOT NULL, best_eur REAL, offer_count INTEGER NOT NULL,
  sources_ok INTEGER NOT NULL, sources_total INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  endpoint TEXT PRIMARY KEY, device_id TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, created_at REAL NOT NULL
);
"""


@asynccontextmanager
async def connect():
    db = await aiosqlite.connect(settings.db_path)
    db.row_factory = aiosqlite.Row
    try:
        yield db
    finally:
        await db.close()


async def init_db() -> None:
    async with connect() as db:
        await db.executescript(SCHEMA)
        cols = [r[1] for r in await (await db.execute("PRAGMA table_info(alerts)")).fetchall()]
        if "client_id" not in cols:
            await db.execute("ALTER TABLE alerts ADD COLUMN client_id TEXT")
        await db.commit()


async def cache_get(key: str, max_age_s: float):
    async with connect() as db:
        cur = await db.execute("SELECT created_at, payload FROM search_cache WHERE key=?", (key,))
        row = await cur.fetchone()
    if row and time.time() - row["created_at"] < max_age_s:
        return json.loads(row["payload"]), row["created_at"]
    return None, None


async def cache_put(key: str, payload) -> None:
    async with connect() as db:
        await db.execute(
            "INSERT OR REPLACE INTO search_cache(key, created_at, payload) VALUES (?,?,?)",
            (key, time.time(), json.dumps(payload)),
        )
        await db.execute("DELETE FROM search_cache WHERE created_at < ?", (time.time() - 7 * 86400,))
        await db.commit()
