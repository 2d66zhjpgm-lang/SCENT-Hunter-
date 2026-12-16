// Smart search helpers: autocomplete, typo correction ("did you mean"), and a local product catalogue
// learned from your own past results (stored on the phone).
import type { Offer } from '../types';
import { read, write } from './storage';

export const BRANDS = [
  'Acqua di Parma', 'Aedes de Venustas', 'Aesop', 'Affinessence', 'Amouage', 'Andy Tauer', 'Angela Ciampagna', 'Annick Goutal',
  'Antonio Alessandria', 'Areej Le Doré', 'Arquiste', 'Atelier Cologne', 'Atelier des Ors', 'Bdk Parfums', 'Beaufort London',
  'Berdoues', 'Bogue', 'Bond No. 9', 'Bortnikoff', 'Boadicea the Victorious', 'Byredo', 'Carner Barcelona', 'Caron',
  'Chabaud', 'Chanel', 'Clive Christian', 'Comme des Garçons', 'Creed', 'Cristiano Fissore', 'D.S. & Durga', 'Dior',
  'Diptyque', 'Dusita', 'Electimuss', 'Eris Parfums', 'Etat Libre d\'Orange', 'Essential Parfums', 'Ex Nihilo', 'Fueguia 1833',
  'Filippo Sorcinelli', 'Floraïku', 'Francesca Bianchi', 'Frapin', 'Frederic Malle', 'Fugazzi', 'Giardini di Toscana',
  'Goldfield & Banks', 'Gritti', 'Guerlain', 'Hermès', 'Hiram Green', 'Histoires de Parfums', 'Houbigant', 'House of Oud',
  'Initio', 'Jardins d\'Écrivains', 'Jo Malone', 'Jovoy', 'Juliette Has a Gun', 'Kajal', 'Kilian', 'L\'Artisan Parfumeur',
  'Le Labo', 'Les Indémodables', 'Liquides Imaginaires', 'Lorenzo Villoresi', 'Louis Vuitton', 'Lubin', 'Maison Crivelli',
  'Maison Francis Kurkdjian', 'Maison Margiela', 'Mancera', 'Marc-Antoine Barrois', 'Masque Milano', 'Matière Première',
  'MDCI', 'Memo Paris', 'Meo Fusciuni', 'Mizensir', 'Montale', 'Nasomatto', 'Naomi Goodsir', 'Nishane', 'Olfactive Studio',
  'Orto Parisi', 'Ormonde Jayne', 'Papillon Artisan Perfumes', 'Parfums de Marly', 'Parfum d\'Empire', 'Penhaligon\'s',
  'Profumum Roma', 'Roja Parfums', 'Rogue Perfumery', 'Room 1015', 'Serge Lutens', 'Sospiro', 'Stéphane Humbert Lucas 777',
  'Tauer Perfumes', 'The Different Company', 'Thameen', 'Tiziana Terenzi', 'Tom Ford', 'Unum', 'Vilhelm Parfumerie',
  'Xerjoff', 'Zoologist', 'Yves Saint Laurent', 'Viktor & Rolf', 'Giorgio Armani', 'Prada', 'Jean Paul Gaultier',
  'Dolce & Gabbana', 'Versace', 'Givenchy', 'Valentino', 'Gucci', 'Narciso Rodriguez', 'Lancôme', 'Carolina Herrera',
  'Rasasi', 'Lattafa', 'Ajmal', 'Arabian Oud', 'Abdul Samad Al Qurashi', 'Swiss Arabian', 'Ensar Oud', 'Agarscents Bazaar',
  'Afnan', 'Armaf', 'Al Haramain', 'Maison Alhambra', 'French Avenue', 'Fragrance World', 'Khadlaj', 'Ard Al Zaafaran',
  'Paris Corner', 'Nabeel', 'Al Rehab', 'Zimaya', 'Emper', 'Rayhaan', 'Orientica', 'Asdaaf', 'Mamlakat Al Oud', 'Lattafa Pride',
  'Afnan 9PM', 'Lattafa Khamrah', 'Lattafa Asad', 'Lattafa Yara', 'Armaf Club de Nuit', 'Rasasi Hawas', 'Al Haramain Amber Oud',
  'Imaginary Authors', 'Sixteen92', 'Slumberhouse', 'BeauFort', 'Ella K', 'Perris Monte Carlo', 'Bruno Fazzolari',
  'Hiram Green', 'Pekji', 'Nicolaï', 'Le Galion', 'Ramon Monegal', 'Jusbox', 'Boy Smells', 'Sora Dora', 'Fragrance du Bois',
];

export const norm = (s: string) =>
  s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’`]/g, '').replace(/[^a-z0-9& ]+/g, ' ').replace(/\s+/g, ' ').trim();

/** Edit distance counting a swap of two neighbouring letters as one typo ("Jayen" → "Jayne"). */
function lev(a: string, b: string) {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m || !n) return m || n;
  const d: number[][] = Array.from({ length: m + 1 }, (_, i) => [i, ...Array(n).fill(0)]);
  for (let j = 0; j <= n; j++) d[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[m][n];
}
export const similarity = (a: string, b: string) => 1 - lev(a, b) / Math.max(a.length, b.length, 1);

// ---------- local catalogue learned from results ----------
const CAT_KEY = 'catalog';
export function learnFromOffers(offers: Offer[]) {
  const cat = read<string[]>(CAT_KEY, []);
  const seen = new Set(cat.map(norm));
  for (const o of offers) {
    if (!o.brand || o.flags?.includes('dupe') || o.flags?.includes('other_product')) continue;
    const title = o.title.replace(/\b\d+(?:[.,]\d+)?\s?(ml|oz)\b/gi, '').replace(/\b(eau de parfum|eau de toilette|extrait( de parfum)?|edp|edt|sample|tester|decant)\b/gi, '').replace(/\s+/g, ' ').trim();
    const name = norm(title).startsWith(norm(o.brand)) ? title : `${o.brand} ${title}`;
    if (name.length < 4 || seen.has(norm(name))) continue;
    seen.add(norm(name));
    cat.unshift(name);
  }
  write(CAT_KEY, cat.slice(0, 2000));
}
export const catalog = () => read<string[]>(CAT_KEY, []);

export interface Suggestion { text: string; kind: 'history' | 'saved' | 'product' | 'brand' | 'fix'; label?: string }

/** Rank candidates for what the user is typing: prefix on any word > contains > fuzzy (typos). */
function score(query: string, cand: string): number {
  const q = norm(query), c = norm(cand);
  if (!q || !c || q === c) return 0;
  if (c.startsWith(q)) return 100 - c.length / 100;
  const qWords = q.split(' '), cWords = c.split(' ');
  // every typed word must match the start of some candidate word (last word may be partial)
  let ok = 0, fuzzy = 0;
  for (const w of qWords) {
    if (cWords.some((cw) => cw.startsWith(w))) ok++;
    else if (w.length >= 4 && cWords.some((cw) => similarity(w, cw.slice(0, Math.max(w.length, cw.length))) >= 0.75)) fuzzy++;
  }
  if (ok + fuzzy < qWords.length) return 0;
  return 60 + ok * 5 - fuzzy * 8 - c.length / 100;
}

export function suggest(q: string, history: string[], saved: string[]): Suggestion[] {
  if (norm(q).length < 2) return [];
  const pool: Suggestion[] = [
    ...saved.map((t) => ({ text: t, kind: 'saved' as const })),
    ...history.map((t) => ({ text: t, kind: 'history' as const })),
    ...catalog().map((t) => ({ text: t, kind: 'product' as const })),
    ...BRANDS.map((t) => ({ text: t, kind: 'brand' as const })),
  ];
  const seen = new Set<string>();
  const ranked = pool
    .map((s) => ({ s, raw: score(q, s.text) }))
    .filter((x) => x.raw > 0) // only real matches; the bonus below just orders them
    .map(({ s, raw }) => ({ s, sc: raw + (s.kind === 'saved' ? 6 : s.kind === 'history' ? 4 : s.kind === 'product' ? 2 : 0) }))
    .sort((a, b) => b.sc - a.sc)
    .map((x) => x.s)
    .filter((s) => { const k = norm(s.text); if (seen.has(k)) return false; seen.add(k); return true; });
  const fix = didYouMean(q);
  const out = fix ? [{ text: fix, kind: 'fix' as const, label: 'Did you mean' }, ...ranked.filter((s) => norm(s.text) !== norm(fix))] : ranked;
  return out.slice(0, 7);
}

// words that belong to the search language itself, never "corrected"
const QUERY_WORDS = new Set(('busco buscar quiero comprar perfume perfumes parfum parfums colonia eau toilette cologne extrait extracto '
  + 'tester testers muestra muestras sample samples decant decants menos hasta euros euro maximo presupuesto under below less than '
  + 'stock disponible disponibles barato barata precio oferta envio original intense intenso elixir absolu absolute edition '
  + 'cheap cheapest with without full size bottle botella completa sealed precintado caja homme femme pour').split(' '));

/** Correct misspelt brand / product words using the brand list and your local catalogue. */
export function didYouMean(q: string): string | null {
  const words = q.trim().split(/\s+/);
  const vocab = new Set<string>();
  [...BRANDS, ...catalog()].forEach((t) => norm(t).split(' ').forEach((w) => w.length >= 4 && vocab.add(w)));
  let changed = false;
  const fixed = words.map((w, i) => {
    const n = norm(w);
    if (n.length < 4 || vocab.has(n) || QUERY_WORDS.has(n) || /\d/.test(n)) return w;
    // the last word may still be being typed: a prefix of a known word is not a typo
    if (i === words.length - 1 && [...vocab].some((v) => v.startsWith(n))) return w;
    let best = '', bs = 0;
    vocab.forEach((v) => { const s = similarity(n, v); if (s > bs) { bs = s; best = v; } });
    if (bs >= 0.78 && best) { changed = true; return best.charAt(0).toUpperCase() + best.slice(1); }
    return w;
  });
  return changed ? fixed.join(' ') : null;
}
