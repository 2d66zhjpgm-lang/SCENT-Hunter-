import type { Alert, LocalAlert, Lead, Offer, ParsedQuery, Retailer, ShippingRule, SourceStatus, Status, Cost } from '../types';
import { deviceId, getSettings } from './storage';

export class ApiError extends Error {
  status: number;
  constructor(status: number, msg: string) { super(msg); this.status = status; }
}

function base() {
  return getSettings().apiBase.replace(/\/$/, '');
}

function headers(extra: Record<string, string> = {}) {
  const t = getSettings().token;
  return { ...(t ? { 'X-Access-Token': t } : {}), ...extra };
}

async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  let r: Response;
  try {
    r = await fetch(base() + path, { ...init, headers: headers({ 'Content-Type': 'application/json', ...(init.headers as Record<string, string>) }) });
  } catch {
    throw new ApiError(0, 'Cannot reach the Scent Hunter backend. Is it running, and is the server address in Settings correct?');
  }
  if (!r.ok) {
    let msg = `HTTP ${r.status}`;
    try { const j = await r.json(); msg = typeof j.detail === 'string' ? j.detail : msg; } catch { /* ignore */ }
    throw new ApiError(r.status, msg);
  }
  return r.json();
}

export type SearchEvent =
  | { type: 'start'; query: string; parsed: ParsedQuery; sources: SourceStatus[]; cached_at: number | null }
  | { type: 'source'; source: SourceStatus; offers: Offer[] }
  | { type: 'done'; offers: Offer[]; leads: Lead[]; sources: SourceStatus[]; fx: { as_of: string | null; source: string | null }; cached_at: number | null; checked_at: number }
  | { type: 'error'; message: string };

export function vatFor(country: string, status: Status | null, override: number | null) {
  if (override !== null && override !== undefined) return override;
  return status?.vat_standard?.[country] ?? 0;
}

export async function streamSearch(q: string, opts: { refresh?: boolean; vat: number }, onEvent: (e: SearchEvent) => void, signal: AbortSignal) {
  const s = getSettings();
  const params = new URLSearchParams({ q, country: s.country, vat: String(opts.vat), zip: s.zip, paid: String(s.usePaid), refresh: String(!!opts.refresh) });
  let r: Response;
  try {
    r = await fetch(`${base()}/api/search/stream?${params}`, { headers: headers(), signal });
  } catch (e) {
    if ((e as Error).name === 'AbortError') throw e;
    throw new ApiError(0, 'Cannot reach the Scent Hunter backend. Check that it is running and the server address in Settings.');
  }
  if (!r.ok || !r.body) {
    let msg = `HTTP ${r.status}`;
    try { const j = await r.json(); msg = j.detail || msg; } catch { /* ignore */ }
    throw new ApiError(r.status, msg);
  }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (line) onEvent(JSON.parse(line));
    }
  }
}

export const api = {
  status: () => req<Status>('/api/status'),
  health: () => req<{ ok: boolean }>('/api/health'),
  quote: (domain: string, variant_id: string, country: string, zip: string) =>
    req<Cost>('/api/shipping-quote', { method: 'POST', body: JSON.stringify({ domain, variant_id, country, zip }) }),
  retailers: () => req<Retailer[]>('/api/retailers'),
  addRetailer: (domain: string, tier?: string) => req<Retailer>('/api/retailers', { method: 'POST', body: JSON.stringify({ domain, tier }) }),
  setRetailer: (domain: string, enabled: boolean) => req<Retailer>(`/api/retailers/${encodeURIComponent(domain)}`, { method: 'PATCH', body: JSON.stringify({ enabled }) }),
  redetect: (domain: string) => req<Retailer>(`/api/retailers/${encodeURIComponent(domain)}/redetect`, { method: 'POST' }),
  deleteRetailer: (domain: string) => req(`/api/retailers/${encodeURIComponent(domain)}`, { method: 'DELETE' }),
  rules: () => req<ShippingRule[]>('/api/shipping-rules'),
  putRule: (r: Omit<ShippingRule, 'updated_at'>) => req('/api/shipping-rules', { method: 'PUT', body: JSON.stringify(r) }),
  deleteRule: (domain: string, country: string) => req(`/api/shipping-rules/${encodeURIComponent(domain)}/${country}`, { method: 'DELETE' }),
  alerts: () => req<Alert[]>(`/api/alerts?device_id=${deviceId()}`),
  syncAlerts: (alerts: LocalAlert[]) => req<Alert[]>('/api/alerts/sync', { method: 'POST', body: JSON.stringify({
    device_id: deviceId(), alerts: alerts.map(({ created_at: _c, ...a }) => a) }) }),
  createAlert: (a: { query: string; target_eur: number; size_ml: number | null; concentration: string | null; country: string; vat_rate: number }) =>
    req<{ id: number }>('/api/alerts', { method: 'POST', body: JSON.stringify({ ...a, device_id: deviceId() }) }),
  checkAlert: (id: number) => req<{ triggered: boolean; best: { total_eur: number; retailer_name: string } | null }>(`/api/alerts/${id}/check?device_id=${deviceId()}`, { method: 'POST' }),
  patchAlert: (id: number, body: { active?: boolean; target_eur?: number }) => req(`/api/alerts/${id}?device_id=${deviceId()}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteAlert: (id: number) => req(`/api/alerts/${id}?device_id=${deviceId()}`, { method: 'DELETE' }),
  pushKey: () => req<{ key: string }>('/api/push/key'),
  pushSubscribe: (subscription: PushSubscriptionJSON) => req('/api/push/subscribe', { method: 'POST', body: JSON.stringify({ device_id: deviceId(), subscription }) }),
  pushTest: () => req<{ sent: number }>(`/api/push/test?device_id=${deviceId()}`, { method: 'POST' }),
};
