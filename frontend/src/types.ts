export type Signal = { kind: 'good' | 'info' | 'warn' | 'bad'; text: string };

export interface Cost {
  status: 'known' | 'unknown' | 'not_shipped' | 'included' | 'estimated' | 'error';
  amount_eur: number | null;
  note: string;
  source?: string;
  can_quote?: boolean;
  options?: { name: string; price: string; currency: string }[];
}

export interface Offer {
  id: string;
  provider: 'shopify' | 'woocommerce' | 'web' | 'google_shopping';
  title: string;
  brand: string | null;
  variant_title: string;
  url: string;
  image: string | null;
  amount: number;
  currency: string | null;
  compare_at?: number | null;
  price_eur: number | null;
  fx: { currency: string; per_eur: number; as_of: string; source: string } | null;
  available: boolean | null;
  variant_id: string | null;
  retailer_domain: string | null;
  retailer_name: string | null;
  retailer_country: string | null;
  retailer_tier: string | null;
  retailer_origin: string | null;
  retailer_platform: string | null;
  size_ml: number | null;
  concentration: string | null;
  concentration_label: string | null;
  flags: string[];
  shipping: Cost;
  taxes: Cost;
  total_eur: number | null;
  total_is_complete: boolean;
  price_per_ml_eur: number | null;
  match: { size: string; concentration: string; score: number };
  trust: { score: number; level: 'high' | 'medium' | 'low'; signals: Signal[]; disclaimer: string };
  fetched_at: number;
  _src: string;
}

export interface SourceStatus {
  id: string;
  name: string;
  kind: 'store' | 'web';
  status: 'ok' | 'no_results' | 'error' | 'skipped' | 'pending';
  detail?: string;
  offers?: number;
  ms?: number;
  country?: string;
  platform?: string;
}

export interface Lead { url: string; domain: string; title: string | null; snippet: string | null; reason: string }

export interface ParsedQuery {
  raw: string; tokens: string[]; name?: string; size_ml: number | null; concentration: string | null; flags: string[];
  budget_eur?: number | null; intents?: string[]; aliases?: Record<string, string>;
}

export interface SearchResult {
  query: string;
  parsed: ParsedQuery | null;
  sources: SourceStatus[];
  offers: Offer[];
  leads: Lead[];
  done: boolean;
  error?: string;
  cached_at?: number | null;
  checked_at?: number;
  fx?: { as_of: string | null; source: string | null };
}

export interface Settings {
  country: string;
  vatRate: number | null; // null = automatic for country
  zip: string;
  apiBase: string; // '' = same origin
  token: string;
  usePaid: boolean;
}

export interface Filters {
  sort: 'total' | 'per_ml' | 'trust' | 'match';
  size: number | null;
  concentration: string | null;
  inStock: boolean;
  shipsToMe: boolean;
  hideSamples: boolean;
  hideTesters: boolean;
  showHidden: boolean;
  maxTotal: number | null;
}

export interface Favorite {
  id: string;
  query: string;
  savedAt: number;
  offer: Pick<Offer, 'id' | 'title' | 'brand' | 'variant_title' | 'url' | 'image' | 'retailer_name' | 'retailer_country' |
    'total_eur' | 'total_is_complete' | 'size_ml' | 'concentration_label' | 'amount' | 'currency' | 'fetched_at'>;
}

export interface SavedSearch { id: string; query: string; createdAt: number }

export interface HistoryEntry {
  id: string;
  query: string;
  at: number;
  offerCount: number;
  bestTotal: number | null;
  bestRetailer: string | null;
  bestComplete: boolean;
  sourcesChecked: number;
  sourcesOk: number;
  snapshot?: Offer[];
}

export interface LocalAlert {
  client_id: string;
  query: string;
  target_eur: number;
  size_ml: number | null;
  concentration: string | null;
  country: string;
  vat_rate: number;
  active: boolean;
  created_at: number;
}

export interface Alert {
  id: number;
  client_id: string | null;
  query: string;
  size_ml: number | null;
  concentration: string | null;
  target_eur: number;
  country: string;
  active: number;
  created_at: number;
  last_checked_at: number | null;
  last_best_eur: number | null;
  last_best_url: string | null;
  last_best_retailer: string | null;
  last_best_is_complete: number | null;
  triggered_at: number | null;
  last_error: string | null;
  history: { checked_at: number; best_eur: number | null }[];
}

export interface Retailer {
  domain: string;
  name: string | null;
  country: string | null;
  currency: string | null;
  platform: string | null;
  tier: string | null;
  origin: string;
  ships_to: string[] | null;
  enabled: number;
  last_error: string | null;
  last_ok_at: number | null;
}

export interface ShippingRule {
  domain: string; country: string; cost: number; currency: string; free_over: number | null; note: string | null;
  source_url: string | null; updated_at: number;
}

export interface Status {
  providers: { id: string; name: string; configured: boolean; cost: string; note?: string; env?: string }[];
  retailers: { total: number; by_platform: Record<string, number> };
  fx: { as_of: string | null; source: string | null };
  limitations: string[];
  vat_standard: Record<string, number>;
  eu_countries: string[];
  auth_required: boolean;
  alert_interval_hours: number;
}
