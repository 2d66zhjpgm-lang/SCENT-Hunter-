const eur = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', minimumFractionDigits: 2, maximumFractionDigits: 2 });
const eur0 = new Intl.NumberFormat('en-IE', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });

export const fmtEur = (v: number | null | undefined, round = false) => (v === null || v === undefined ? '—' : (round ? eur0 : eur).format(v));

export function fmtMoney(v: number | null | undefined, cur: string | null | undefined) {
  if (v === null || v === undefined) return '—';
  if (!cur) return v.toFixed(2);
  try {
    return new Intl.NumberFormat('en-IE', { style: 'currency', currency: cur }).format(v);
  } catch {
    return `${v.toFixed(2)} ${cur}`;
  }
}

export function flag(cc: string | null | undefined) {
  if (!cc || cc.length !== 2) return '';
  const A = 0x1f1e6;
  return String.fromCodePoint(A + cc.toUpperCase().charCodeAt(0) - 65, A + cc.toUpperCase().charCodeAt(1) - 65);
}

export function ago(ts: number | null | undefined) {
  if (!ts) return 'never';
  const s = Date.now() / 1000 - ts;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return new Date(ts * 1000).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
}

export const sizeLabel = (ml: number | null | undefined) => (ml ? `${ml % 1 ? ml : Math.round(ml)} ml` : null);

export const CONC_SHORT: Record<string, string> = { extrait: 'Extrait', parfum: 'Parfum', edp: 'EDP', edt: 'EDT', edc: 'Cologne', oil: 'Oil' };

export const COUNTRIES: [string, string][] = [
  ['AT', 'Austria'], ['BE', 'Belgium'], ['BG', 'Bulgaria'], ['HR', 'Croatia'], ['CY', 'Cyprus'], ['CZ', 'Czechia'], ['DK', 'Denmark'],
  ['EE', 'Estonia'], ['FI', 'Finland'], ['FR', 'France'], ['DE', 'Germany'], ['GR', 'Greece'], ['HU', 'Hungary'], ['IE', 'Ireland'],
  ['IT', 'Italy'], ['LV', 'Latvia'], ['LT', 'Lithuania'], ['LU', 'Luxembourg'], ['MT', 'Malta'], ['NL', 'Netherlands'], ['PL', 'Poland'],
  ['PT', 'Portugal'], ['RO', 'Romania'], ['SK', 'Slovakia'], ['SI', 'Slovenia'], ['ES', 'Spain'], ['SE', 'Sweden'],
  ['GB', 'United Kingdom'], ['CH', 'Switzerland'], ['NO', 'Norway'], ['US', 'United States'], ['CA', 'Canada'], ['AU', 'Australia'],
  ['AE', 'United Arab Emirates'], ['JP', 'Japan'],
];

export const TIER_LABEL: Record<string, string> = {
  boutique: 'Niche boutique', department: 'Department store', decants: 'Decants', discounter: 'Discounter',
  marketplace: 'Marketplace', unverified: 'Unreviewed store',
};
