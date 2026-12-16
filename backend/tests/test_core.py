from selectolax.lexbor import LexborHTMLParser as HTMLParser

from app.enrich import enrich, score_trust
from app.parse import is_relevant, parse_concentration, parse_flags, parse_query, parse_size_ml
from app.providers.extract import _num, _offers_from_jsonld, _offers_from_meta

JSONLD = """<html><head><script type="application/ld+json">
{"@context":"https://schema.org","@graph":[{"@type":"Product","name":"Taif Eau de Parfum 100ml",
"brand":{"@type":"Brand","name":"Ormonde Jayne"},"image":["https://x.test/i.jpg"],
"offers":{"@type":"Offer","price":"215.00","priceCurrency":"GBP","availability":"https://schema.org/InStock"}}]}
</script></head><body></body></html>"""


def test_jsonld():
    offers = _offers_from_jsonld(HTMLParser(JSONLD), "https://shop.test/p")
    assert offers[0]["amount"] == 215.0 and offers[0]["currency"] == "GBP" and offers[0]["available"] is True
    assert offers[0]["brand"] == "Ormonde Jayne"


def test_meta_and_numbers():
    html = '<meta property="product:price:amount" content="1.234,50"><meta property="product:price:currency" content="EUR">'
    o = _offers_from_meta(HTMLParser(html), "https://s.test/x")
    assert o[0]["amount"] == 1234.5
    assert _num("89,90") == 89.9 and _num("1,299.00") == 1299.0
    assert _offers_from_meta(HTMLParser("<title>x</title>"), "u") == []


def test_parse():
    assert parse_size_ml("3.4 oz") == 100 and parse_size_ml("Size 7,5 ml") == 7.5 and parse_size_ml("no size") is None
    assert parse_concentration("Eau de Toilette 50ml") == "edt" and parse_concentration("Extrait de Parfum") == "extrait"
    assert "dupe" in parse_flags("Inspired by Baccarat Rouge 540")
    q = parse_query("MFK Baccarat Rouge 540 extrait 70ml")
    assert q["size_ml"] == 70 and q["concentration"] == "extrait" and "540" in q["tokens"]
    assert is_relevant(["ormonde", "jayne", "taif"], "Ormonde Jayne", "Ta'if EDP")
    assert not is_relevant(["ormonde", "jayne"], "Atelier Des Ors", "Novae Vanilla")


def _ctx(country="FR", vat=20):
    return {"country": country, "vat_rate": vat, "rules": {}, "quotes": {}, "parsed": parse_query("taif edp 100ml")}


def test_enrich_eu_vs_import(monkeypatch):
    from app import fx
    monkeypatch.setattr(fx, "_mem", {"EUR": {"per_eur": 1.0, "as_of": "", "source": "x"},
                                     "GBP": {"per_eur": 0.8, "as_of": "d", "source": "ECB"}})
    base = {"title": "Taif Eau de Parfum", "variant_title": "100ml", "amount": 200.0, "url": "https://a.test/p",
            "provider": "web", "retailer_tier": "boutique"}
    uk = enrich({**base, "currency": "GBP", "retailer_country": "GB"}, _ctx())
    assert uk["price_eur"] == 250.0 and uk["taxes"]["status"] == "estimated" and uk["taxes"]["amount_eur"] == 50.0
    assert uk["shipping"]["status"] == "unknown" and uk["total_is_complete"] is False
    de = enrich({**base, "currency": "EUR", "retailer_country": "DE"}, _ctx())
    assert de["taxes"]["status"] == "included" and de["total_eur"] == 200.0
    assert de["match"]["size"] == "match" and de["match"]["concentration"] == "match"
    unknown = enrich({**base, "currency": "EUR"}, _ctx())
    assert unknown["taxes"]["status"] == "unknown"
    rule = {"a.test": {"cost": 10, "currency": "EUR", "free_over": 150, "note": None, "source_url": None}}
    ruled = enrich({**base, "currency": "EUR", "retailer_country": "DE", "retailer_domain": "a.test"},
                   {**_ctx(), "rules": rule})
    assert ruled["shipping"]["amount_eur"] == 0.0 and ruled["total_is_complete"] is True
    score_trust([uk, de, unknown, ruled], _ctx())
    assert all("trust" in o for o in (uk, de))


def test_smart_query():
    q = parse_query("busco Ormonde Jayne Ta'if extracto 50 ml menos de 200€ sin tester")
    assert q["tokens"] == ["ormonde", "jayne", "taif"] and q["size_ml"] == 50 and q["concentration"] == "extrait"
    assert q["budget_eur"] == 200 and "exclude_testers" in q["intents"]
    q = parse_query("MFK Baccarat Rouge 540 200€ max en stock")
    assert q["tokens"][:3] == ["maison", "francis", "kurkdjian"] and q["budget_eur"] == 200 and "in_stock" in q["intents"]
    q = parse_query("PDM Layton 125ml por menos de 180 euros")
    assert q["tokens"] == ["parfums", "marly", "layton"] and q["budget_eur"] == 180 and q["size_ml"] == 125
    q = parse_query("Areej Le Doré Russian Oud muestra")
    assert q["tokens"] == ["areej", "dore", "russian", "oud"] and "sample" in q["flags"]
    assert parse_query("Baccarat Rouge 540 under 250")["budget_eur"] == 250
    assert parse_query("Hiram Green Moon Bloom")["budget_eur"] is None


def test_no_mid_word_matches():
    assert not is_relevant(["asad"], "Casadei", "Profumo Casadei Uomo")
    assert is_relevant(["lattafa", "asad"], "Lattafa", "Asad Eau de Parfum 100ml")
    assert is_relevant(["taif"], "Ormonde Jayne", "Ta if")
