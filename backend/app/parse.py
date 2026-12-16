"""Text normalisation, size / concentration parsing and query relevance matching."""
import re
import unicodedata
from difflib import SequenceMatcher

COMMON_SIZES = [1, 1.5, 2, 3, 4, 5, 7.5, 8, 10, 12, 15, 18, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75,
                80, 85, 90, 100, 110, 120, 125, 150, 160, 180, 200, 250, 300, 500]
OZ_TO_ML = 29.5735

CONCENTRATIONS = {
    "extrait": "Extrait de Parfum",
    "parfum": "Parfum",
    "edp": "Eau de Parfum",
    "edt": "Eau de Toilette",
    "edc": "Eau de Cologne",
    "oil": "Perfume Oil",
}

# order matters: most specific first
_CONC_PATTERNS = [
    ("extrait", r"\bextrait(s)?\b|\bpure parfum\b|\bparfum extrait\b|\belixir de parfum\b|\bextracto( de perfume)?\b"),
    ("edp", r"\beau de parfum\b|\bedp\b|\beau du parfum\b|\bagua de perfume\b"),
    ("edt", r"\beau de toilette\b|\bedt\b|\bagua de tocador\b"),
    ("edc", r"\beau de cologne\b|\bedc\b|\bcologne\b|\beau fraiche\b|\bagua de colonia\b"),
    ("oil", r"\bperfume oil\b|\bparfum oil\b|\boil\b|\battar\b|\battar\b|\bhuile\b|\bolio\b"),
    ("parfum", r"\bparfum\b|\bprofumo\b|\bperfume extract\b"),
]

_FLAG_PATTERNS = {
    "tester": r"\btester\b|\bunboxed\b|\bwithout box\b|\bno box\b|\bwhite box\b|\bdemo\b",
    "sample": r"\bsamples?\b|\bdecants?\b|\bvials?\b|\bminiature\b|\bmini\b|\bdiscovery\b|\bsplit\b|\bmuestras?\b",
    "set": r"\bgift set\b|\bcoffret\b|\bset\b|\bkit\b|\bduo\b|\btrio\b|\bbundle\b",
    "dupe": r"\binspired by\b|\bdupes?\b|\bimpression of\b|\balternative to\b|\bclones?\b|\bsmells like\b|"
            r"\bour version of\b|\btwist on\b|\bcompare to\b",
    "refill": r"\brefills?\b|\brecharge\b",
    "other_product": r"\bbody (lotion|cream|wash|mist|oil|milk)\b|\bshower (gel|oil|cream)\b|\bdeodorant\b|"
                     r"\bcandles?\b|\bsoap\b|\bhair (mist|perfume)\b|\bdiffuser\b|\bhand cream\b|\bscented\b|"
                     r"\bincense\b|\baftershave\b|\bafter shave\b|\bbalm\b",
    "used": r"\bused\b|\bpartial\b|\bpre-?owned\b|\b\d{1,2}\s?% full\b",
    "vintage": r"\bvintage\b|\bdiscontinued\b",
}

STOPWORDS = {
    "de", "la", "le", "les", "by", "the", "a", "an", "and", "et", "of", "for", "pour", "eau", "parfum", "perfume",
    "toilette", "cologne", "extrait", "edp", "edt", "edc", "spray", "vapo", "vaporisateur", "ml", "oz", "fl",
    "fragrance", "scent", "men", "women", "homme", "femme", "unisex", "natural", "buy", "price", "pure",
    # Spanish / natural-language filler
    "quiero", "busco", "buscar", "buscando", "comprar", "compra", "perfumes", "colonia", "el", "los", "las", "un",
    "una", "unos", "del", "para", "con", "en", "mas", "barato", "barata", "baratos", "economico", "economica",
    "original", "originales", "precio", "precios", "mejor", "tienda", "tiendas", "online", "envio", "hombre", "mujer",
    "cheap", "cheapest", "best", "online", "shop", "store", "original", "authentic", "genuine", "deal", "deals",
    "i", "want", "looking", "find", "me", "please", "por", "favor", "que", "y", "o", "agua", "tocador",
    # preference words already captured as flags / intents
    "muestra", "muestras", "sample", "samples", "decant", "decants", "tester", "testers", "vial", "vials",
}

# Common abbreviations used by perfume buyers -> the brand name stores actually use
ALIASES = {
    "mfk": "maison francis kurkdjian", "pdm": "parfums de marly", "tf": "tom ford", "ysl": "yves saint laurent",
    "jpg": "jean paul gaultier", "fm": "frederic malle", "sl": "serge lutens", "adp": "acqua di parma",
    "lv": "louis vuitton", "dg": "dolce gabbana", "ck": "calvin klein", "ajm": "ajmal", "bdk": "bdk parfums",
    "ojd": "ormonde jayne", "ald": "areej le dore", "hg": "hiram green", "ldp": "les destinations parfumees",
}

# Natural-language intents (Spanish + English). Each match is removed from the text before matching product names.
_BUDGET_RE = re.compile(
    r"(?:menos de|por debajo de|por menos de|hasta|maximo|max\.?|no mas de|under|below|less than|up to|max(?:imum)?|"
    r"budget|presupuesto(?: de)?|<=?|≤)\s*(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:euros?|eur|e\b)?"
    r"|(\d{1,5}(?:[.,]\d{1,2})?)\s*(?:euros?|eur)\s*(?:max(?:imo)?|o menos|or less|tops)?")
_INTENTS = [
    ("exclude_testers", r"\bsin testers?\b|\bno testers?\b|\bwithout testers?\b|\bcon caja\b|\bboxed\b|\bsealed\b|\bprecintado\b"),
    ("in_stock", r"\ben stock\b|\bdisponibles?\b|\bin stock\b|\bavailable\b"),
    ("ships_to_me", r"\b(?:que )?(?:envie|envien|envia|envian|envio) a (?:espana|mi pais|casa)\b|\bships? to me\b"),
    ("exclude_samples", r"\bsin muestras?\b|\bno samples?\b|\bbotella completa\b|\bfull (?:size|bottle)\b"),
]
_SIZE_RE = re.compile(r"(\d+(?:[.,]\d+)?)\s*(ml|millilit\w*|mililit\w*|cl|fl\.?\s*oz|oz|ounces?|onzas?)\b")


def norm(s: str | None) -> str:
    if not s:
        return ""
    s = unicodedata.normalize("NFKD", s)
    s = "".join(c for c in s if not unicodedata.combining(c))
    s = s.lower().replace("’", "").replace("'", "").replace("`", "").replace("&", " and ")
    s = re.sub(r"[^a-z0-9.,% ]+", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def snap_size(ml: float) -> float:
    for c in COMMON_SIZES:
        if abs(ml - c) / c <= 0.04:
            return float(c)
    return round(ml, 1)


def parse_size_ml(text: str | None) -> float | None:
    t = norm(text)
    if not t:
        return None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(ml|millilit\w*|cl)\b", t)
    if m:
        v = float(m.group(1).replace(",", "."))
        if m.group(2) == "cl":
            v *= 10
        return snap_size(v) if 0.3 <= v <= 1000 else None
    m = re.search(r"(\d+(?:[.,]\d+)?)\s*(fl\.?\s*oz|oz|ounces?)\b", t)
    if m:
        v = float(m.group(1).replace(",", ".")) * OZ_TO_ML
        return snap_size(v) if 0.3 <= v <= 1000 else None
    return None


def parse_concentration(text: str | None) -> str | None:
    t = norm(text)
    for key, pat in _CONC_PATTERNS:
        if re.search(pat, t):
            return key
    return None


def parse_flags(text: str | None) -> set[str]:
    t = norm(text)
    return {k for k, p in _FLAG_PATTERNS.items() if re.search(p, t)}


def query_tokens(q: str) -> list[str]:
    t = norm(q)
    t = re.sub(r"\d+(?:[.,]\d+)?\s*(ml|cl|fl\.?\s*oz|oz)\b", " ", t)
    toks = [w.strip(".,") for w in t.split()]
    return [w for w in toks if w and w not in STOPWORDS and len(w) > 1]


def parse_query(q: str) -> dict:
    """Understand a free-text query: product name, size, concentration, budget and preferences.
    Example: "busco Ormonde Jayne Taif extracto 50 ml menos de 200€ sin tester"."""
    t = norm(re.sub(r"€", " eur ", q))
    budget = None
    m = _BUDGET_RE.search(t)
    if m:
        budget = float((m.group(1) or m.group(2)).replace(",", "."))
        t = (t[: m.start()] + " " + t[m.end():]).strip()
    intents = []
    for name, pat in _INTENTS:
        if re.search(pat, t):
            intents.append(name)
            t = re.sub(pat, " ", t)
    size = parse_size_ml(t)
    conc = parse_concentration(t)
    flags = parse_flags(t)
    if "exclude_testers" in intents:
        flags.discard("tester")
    if "exclude_samples" in intents:
        flags.discard("sample")
    name = _SIZE_RE.sub(" ", t)
    for _, pat in _CONC_PATTERNS:
        name = re.sub(pat, " ", name)
    tokens = [w.strip(".,") for w in name.split()]
    tokens = [w for w in tokens if w and w not in STOPWORDS and len(w) > 1 and not re.fullmatch(r"[.,%]+", w)]
    expanded = []
    for w in tokens:
        expanded.extend(ALIASES[w].split() if w in ALIASES else [w])
    aliases_used = [w for w in tokens if w in ALIASES]
    tokens = [w for w in expanded if w not in STOPWORDS]
    return {
        "raw": q.strip(),
        "tokens": tokens,
        "name": " ".join(tokens),
        "size_ml": size,
        "concentration": conc,
        "flags": sorted(flags),
        "budget_eur": budget,
        "intents": intents,
        "aliases": {w: ALIASES[w] for w in aliases_used},
    }


def _token_hit(tok: str, words: list[str], joined: str) -> bool:
    """A query word matches a whole product word, the start of a longer word (5+ letters typed),
    two words written together ("taif" ~ "ta if"), or a near-identical word (typo).
    It never matches in the middle of another word ("asad" must not match "Casadei")."""
    if tok in words:
        return True
    if len(tok) >= 5 and any(w.startswith(tok) for w in words):
        return True
    if any(a + b == tok for a, b in zip(words, words[1:])):
        return True
    if len(tok) >= 5:
        for w in words:
            if abs(len(w) - len(tok)) <= 2 and SequenceMatcher(None, tok, w).ratio() >= 0.84:
                return True
    return False


def relevance(tokens: list[str], *fields: str | None) -> float:
    """Fraction of query tokens found in the given text fields (brand, title, ...)."""
    if not tokens:
        return 0.0
    joined = norm(" ".join(f for f in fields if f))
    words = [w.strip(".,") for w in joined.split()]
    hits = sum(1 for t in tokens if _token_hit(t, words, joined))
    return hits / len(tokens)


def is_relevant(tokens: list[str], *fields: str | None) -> bool:
    return relevance(tokens, *fields) >= 0.999
