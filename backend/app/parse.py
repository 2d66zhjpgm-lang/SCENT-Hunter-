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
    ("extrait", r"\bextrait(s)?\b|\bpure parfum\b|\bparfum extrait\b|\belixir de parfum\b"),
    ("edp", r"\beau de parfum\b|\bedp\b|\beau du parfum\b"),
    ("edt", r"\beau de toilette\b|\bedt\b"),
    ("edc", r"\beau de cologne\b|\bedc\b|\bcologne\b|\beau fraiche\b"),
    ("oil", r"\bperfume oil\b|\bparfum oil\b|\boil\b|\battar\b|\battar\b|\bhuile\b|\bolio\b"),
    ("parfum", r"\bparfum\b|\bprofumo\b|\bperfume extract\b"),
]

_FLAG_PATTERNS = {
    "tester": r"\btester\b|\bunboxed\b|\bwithout box\b|\bno box\b|\bwhite box\b|\bdemo\b",
    "sample": r"\bsamples?\b|\bdecants?\b|\bvials?\b|\bminiature\b|\bmini\b|\bdiscovery\b|\bsplit\b",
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
}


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
    return {
        "raw": q.strip(),
        "tokens": query_tokens(q),
        "size_ml": parse_size_ml(q),
        "concentration": parse_concentration(q),
        "flags": sorted(parse_flags(q)),
    }


def _token_hit(tok: str, words: list[str], joined: str) -> bool:
    if tok in words:
        return True
    if len(tok) >= 4 and tok in joined.replace(" ", ""):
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
