"""Turns raw retailer offers into comparable offers: EUR conversion, shipping, import taxes,
total price, size/concentration matching and transparent reliability signals.

Rules:
* Nothing is invented. A cost we do not know is reported as unknown, and the total is then
  marked incomplete ("+ shipping").
* Tax figures for cross-border orders are ESTIMATES computed from public rules and are labelled so.
"""
import hashlib
import statistics

from . import fx
from .parse import CONCENTRATIONS, parse_concentration, parse_flags, parse_size_ml

EU = {"AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR", "DE", "GR", "HU", "IE", "IT", "LV", "LT", "LU",
      "MT", "NL", "PL", "PT", "RO", "SK", "SI", "ES", "SE"}

# Standard VAT rates (user can override in Settings - rates change, check your own country's current rate).
VAT_STANDARD = {"AT": 20, "BE": 21, "BG": 20, "HR": 25, "CY": 19, "CZ": 21, "DK": 25, "EE": 24, "FI": 25.5, "FR": 20,
                "DE": 19, "GR": 24, "HU": 27, "IE": 23, "IT": 22, "LV": 21, "LT": 21, "LU": 17, "MT": 18, "NL": 21,
                "PL": 23, "PT": 23, "RO": 21, "SK": 23, "SI": 22, "ES": 21, "SE": 25, "GB": 20, "CH": 8.1, "NO": 25}

# EU Common Customs Tariff: perfumes and toilet waters (HS 3303) carry a 0 % third-country duty.
EU_PERFUME_DUTY = 0.0

TIER_LABEL = {
    "boutique": "Specialist perfume retailer",
    "department": "Department store",
    "decants": "Decant / sample specialist",
    "discounter": "Discount / grey-market retailer",
    "marketplace": "Marketplace (third-party sellers)",
    "unverified": "Store found by web discovery (not reviewed)",
}


def offer_id(o: dict) -> str:
    key = f"{o.get('url')}|{o.get('variant_id')}|{o.get('variant_title')}|{o.get('amount')}"
    return hashlib.sha1(key.encode()).hexdigest()[:16]


def _ship_rule(rule: dict | None, amount: float, currency: str | None) -> dict | None:
    if not rule:
        return None
    cost_eur = fx.to_eur(rule["cost"], rule["currency"])
    if rule.get("free_over") is not None:
        thr_eur = fx.to_eur(rule["free_over"], rule["currency"])
        item_eur = fx.to_eur(amount, currency)
        if thr_eur is not None and item_eur is not None and item_eur >= thr_eur:
            cost_eur = 0.0
    if cost_eur is None:
        return None
    note = rule.get("note") or "Shipping rule you entered for this store"
    return {"status": "known", "amount_eur": cost_eur, "note": note, "source": rule.get("source_url") or "your rule"}


def enrich(raw: dict, ctx: dict) -> dict:
    o = dict(raw)
    user_c = ctx["country"].upper()
    vat = ctx["vat_rate"]
    ret_c = (o.get("retailer_country") or "").upper() or None

    o["id"] = offer_id(o)
    o["price_eur"] = fx.to_eur(o.get("amount"), o.get("currency"))
    o["fx"] = fx.info(o.get("currency")) if o.get("currency") and o["currency"] != "EUR" else None

    text = " ".join(filter(None, [o.get("title"), o.get("variant_title"), o.get("parse_text")]))
    size_text = f"{o.get('variant_title') or ''} {o.get('title') or ''}"
    o["size_ml"] = parse_size_ml(size_text) or parse_size_ml(o.get("parse_text"))
    conc = parse_concentration(f"{o.get('title')} {o.get('variant_title') or ''}") or parse_concentration(o.get("parse_text"))
    o["concentration"] = conc
    o["concentration_label"] = CONCENTRATIONS.get(conc) if conc else None
    flags = parse_flags(f"{o.get('title')} {o.get('variant_title') or ''} {o.get('condition') or ''}")
    if o.get("size_ml") and o["size_ml"] <= 10 and "set" not in flags:
        flags.add("sample")
    o["flags"] = sorted(flags)

    # ---------- shipping ----------
    ship = None
    ships_to = o.get("ships_to")
    quote = ctx["quotes"].get((o.get("retailer_domain"), o.get("variant_id")))
    if quote and quote.get("status") == "known":
        ship = quote
    elif quote and quote.get("status") == "not_shipped":
        ship = quote
    if ship is None:
        ship = _ship_rule(ctx["rules"].get(o.get("retailer_domain")), o.get("amount") or 0, o.get("currency"))
    if ship is None and o.get("shipping_hint"):
        h = o["shipping_hint"]
        amt = fx.to_eur(h["amount"], h["currency"])
        if amt is not None:
            ship = {"status": "known", "amount_eur": amt, "note": f"As listed: “{h['text']}”", "source": "Google Shopping"}
    if ship is None and ships_to is not None and user_c not in ships_to:
        ship = {"status": "not_shipped", "amount_eur": None,
                "note": f"The store's published shipping countries do not include {user_c}", "source": "store /meta.json"}
    if ship is None:
        can_quote = o.get("provider") == "shopify" and o.get("variant_id") and o.get("retailer_platform") == "shopify"
        ship = {"status": "unknown", "amount_eur": None, "can_quote": bool(can_quote),
                "note": "Shipping cost not published in a machine-readable way — check at checkout"
                        + (" or tap “Get live shipping quote”." if can_quote else ".")}
    o["shipping"] = ship

    # ---------- taxes / duties ----------
    base = o["price_eur"]
    ship_eur = ship.get("amount_eur") if ship["status"] == "known" else None
    if o.get("provider") == "google_shopping":
        lc = o.get("listing_country")
        if lc == user_c and (user_c in EU or user_c in VAT_STANDARD):
            taxes = {"status": "included", "amount_eur": 0.0, "note": f"Listed for {lc}; consumer prices there include VAT"}
        else:
            taxes = {"status": "unknown", "amount_eur": None, "note": "Retailer location unknown"}
    elif ret_c is None:
        taxes = {"status": "unknown", "amount_eur": None,
                 "note": "Retailer country unknown — import VAT may apply if it ships from outside your customs area"}
    elif ret_c == user_c or (ret_c in EU and user_c in EU):
        taxes = {"status": "included", "amount_eur": 0.0,
                 "note": "Domestic / intra-EU retailer: consumer prices include VAT"}
    elif user_c in EU and ret_c not in EU:
        if base is None:
            taxes = {"status": "unknown", "amount_eur": None, "note": "Price could not be converted"}
        else:
            taxable = base + (ship_eur or 0)
            amount = round(taxable * vat / 100 + taxable * EU_PERFUME_DUTY, 2)
            how = ("Usually collected at checkout via IOSS (orders ≤ €150) or by the carrier on delivery."
                   if taxable <= 150 else
                   "Over €150 the parcel clears customs: the carrier collects VAT on delivery and may add a handling fee (not included).")
            note = (f"Estimated EU import VAT {vat:g}% on item{' + shipping' if ship_eur is not None else ''}; "
                    f"customs duty on perfume (HS 3303) is 0%. {how}")
            if ship_eur is None:
                note += " VAT on shipping not included because shipping is unknown."
            if ret_c == "GB":
                note += " UK prices may include 20% UK VAT that some shops remove for EU delivery — the real total can be lower."
            taxes = {"status": "estimated", "amount_eur": amount, "note": note}
    else:
        if vat > 0:
            taxable = (base or 0) + (ship_eur or 0)
            taxes = {"status": "estimated", "amount_eur": round(taxable * vat / 100, 2),
                     "note": f"Estimated import tax at {vat:g}% (your setting). Duties may also apply."}
        else:
            taxes = {"status": "unknown", "amount_eur": None,
                     "note": "Cross-border order: import taxes/duties depend on your country — set a rate in Settings"}
    o["taxes"] = taxes

    # ---------- total ----------
    if base is None:
        o["total_eur"] = None
        o["total_is_complete"] = False
    else:
        total = base + (ship_eur or 0) + (taxes["amount_eur"] or 0)
        o["total_eur"] = round(total, 2)
        o["total_is_complete"] = ship["status"] == "known" and taxes["status"] in ("included", "estimated")
    size = o.get("size_ml")
    o["price_per_ml_eur"] = round(o["total_eur"] / size, 2) if o.get("total_eur") and size else None

    # ---------- query match ----------
    pq = ctx["parsed"]
    m = {"size": "unknown", "concentration": "unknown"}
    score = 100
    if pq.get("size_ml"):
        if size:
            m["size"] = "match" if abs(size - pq["size_ml"]) < 0.6 else "mismatch"
            score -= 0 if m["size"] == "match" else 30
        else:
            score -= 10
    if pq.get("concentration"):
        if conc:
            m["concentration"] = "match" if conc == pq["concentration"] else "mismatch"
            score -= 0 if m["concentration"] == "match" else 35
        else:
            score -= 10
    qf = set(pq.get("flags") or [])
    for f, pen in (("sample", 25), ("set", 15), ("dupe", 70), ("other_product", 60), ("used", 20), ("refill", 10)):
        if f in flags and f not in qf:
            score -= pen
    m["score"] = max(0, score)
    o["match"] = m
    return o


def score_trust(offers: list[dict], ctx: dict) -> None:
    user_c = ctx["country"].upper()

    def per_ml_comparable(o):
        return (o.get("price_per_ml_eur") is None or o.get("size_ml") is None or o["size_ml"] < 15 or
                {"dupe", "sample", "used", "other_product", "set"} & set(o["flags"]))

    groups: dict[str | None, list[float]] = {}
    for o in offers:
        if not per_ml_comparable(o) and o["price_eur"]:
            groups.setdefault(o.get("concentration"), []).append(o["price_eur"] / o["size_ml"])
    all_vals = [v for vs in groups.values() for v in vs]

    for o in offers:
        s, sig = 60, []
        tier = o.get("retailer_tier") or "unverified"
        delta = {"boutique": 20, "department": 15, "decants": 5, "discounter": -5, "marketplace": -15,
                 "unverified": -5}.get(tier, -5)
        s += delta
        kind = "good" if delta > 0 else ("info" if delta >= 0 else "warn")
        label = TIER_LABEL.get(tier, "Store not reviewed")
        if o.get("retailer_origin") == "curated":
            label += " · on the curated retailer list"
        elif o.get("retailer_origin") == "discovered":
            label += " · auto-discovered"
        elif o.get("retailer_origin") == "user":
            label += " · added by you"
        sig.append({"kind": kind, "text": label})
        if tier == "discounter":
            sig.append({"kind": "info", "text": "Grey-market stock is usually genuine but sold outside authorised distribution; batch codes may be removed."})
        if tier == "decants":
            sig.append({"kind": "info", "text": "Decants are re-bottled portions, not sealed retail bottles."})
        if tier == "marketplace":
            sig.append({"kind": "warn", "text": "Check the individual seller's rating before buying."})
        if (o.get("url") or "").startswith("https://"):
            s += 5
            sig.append({"kind": "good", "text": "Secure connection (HTTPS)"})
        else:
            s -= 30
            sig.append({"kind": "bad", "text": "Store link is not HTTPS"})
        f = set(o["flags"])
        if "dupe" in f:
            s -= 50
            sig.append({"kind": "bad", "text": "Described as “inspired by” / dupe — not the original fragrance"})
        if "used" in f:
            s -= 20
            sig.append({"kind": "warn", "text": "Used / partial bottle"})
        if "tester" in f:
            s -= 5
            sig.append({"kind": "warn", "text": "Tester or unboxed — usually genuine stock without retail packaging"})
        if "other_product" in f:
            sig.append({"kind": "warn", "text": "Looks like a non-perfume product (body care, candle, …)"})
        if "vintage" in f:
            sig.append({"kind": "info", "text": "Vintage / discontinued — formula and condition may vary"})
        if o.get("condition"):
            sig.append({"kind": "warn", "text": f"Condition: {o['condition']}"})
        ships_to = o.get("ships_to")
        if ships_to is not None:
            if user_c in ships_to:
                s += 5
                sig.append({"kind": "good", "text": f"Store lists {user_c} as a shipping destination"})
            else:
                s -= 10
                sig.append({"kind": "warn", "text": f"Store does not list {user_c} as a shipping destination"})
        if o.get("available") is False:
            sig.append({"kind": "warn", "text": "Out of stock at last check"})
        if o.get("compare_at") and o.get("amount") and o["compare_at"] > o["amount"]:
            pct = round(100 * (1 - o["amount"] / o["compare_at"]))
            sig.append({"kind": "info", "text": f"On sale: {pct}% below the store's previous price"})
        if not per_ml_comparable(o) and o["price_eur"]:
            vals = groups.get(o.get("concentration")) or []
            if len(vals) < 3:
                vals = all_vals
            if len(vals) >= 3:
                med = statistics.median(vals)
                ratio = (o["price_eur"] / o["size_ml"]) / med if med else 1
                if ratio < 0.45:
                    s -= 30
                    sig.append({"kind": "bad", "text": f"Price is {round(100 * (1 - ratio))}% below the median of other stores — verify the seller"})
                elif ratio < 0.7:
                    sig.append({"kind": "info", "text": f"{round(100 * (1 - ratio))}% below the median price per ml found"})
        s = max(0, min(100, s))
        o["trust"] = {"score": s, "level": "high" if s >= 75 else "medium" if s >= 50 else "low", "signals": sig,
                      "disclaimer": "Heuristic indicators from public signals — not an authenticity guarantee."}
