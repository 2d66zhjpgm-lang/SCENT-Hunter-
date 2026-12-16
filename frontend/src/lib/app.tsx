import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, ApiError, streamSearch, vatFor } from './api';
import { resubscribePush } from './push';
import { normalizeOffer } from './normalize';
import { learnFromOffers } from './smart';
import { read, useHistory, useSettings } from './storage';
import type { HistoryEntry, Offer, SearchResult, SourceStatus, Status } from '../types';

export type Tab = 'search' | 'saved' | 'alerts' | 'history' | 'settings';
export interface StackEntry { key: string; title?: string; render: () => ReactNode }

interface Ctx {
  tab: Tab;
  setTab: (t: Tab) => void;
  stacks: Record<Tab, StackEntry[]>;
  push: (e: StackEntry) => void;
  pop: () => void;
  sheet: ReactNode | null;
  openSheet: (n: ReactNode) => void;
  closeSheet: () => void;
  toast: (m: string) => void;
  toastMsg: string | null;
  status: Status | null;
  statusError: string | null;
  statusCode: number | null;
  refreshStatus: () => void;
  result: SearchResult | null;
  searching: boolean;
  runSearch: (q: string, opts?: { refresh?: boolean }) => void;
  showSnapshot: (h: HistoryEntry) => void;
  clearSearch: () => void;
  vat: number;
}

const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

const emptyStacks = (): Record<Tab, StackEntry[]> => ({ search: [], saved: [], alerts: [], history: [], settings: [] });

export function AppProvider({ children }: { children: ReactNode }) {
  const [tab, setTabRaw] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') as Tab) || 'search');
  const [stacks, setStacks] = useState(emptyStacks);
  const [sheet, setSheet] = useState<ReactNode | null>(null);
  const [toastMsg, setToast] = useState<string | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusCode, setStatusCode] = useState<number | null>(null);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [searching, setSearching] = useState(false);
  const [settings] = useSettings();
  const [, setHistory] = useHistory();
  const abortRef = useRef<AbortController | null>(null);
  const toastTimer = useRef<number>(0);

  const vat = vatFor(settings.country, status, settings.vatRate);

  const refreshStatus = useCallback(() => {
    api.status().then((s) => { setStatus(s); setStatusError(null); setStatusCode(null); resubscribePush(); })
      .catch((e: ApiError) => { setStatusError(e.message); setStatusCode(e.status); });
  }, []);
  useEffect(refreshStatus, [refreshStatus, settings.apiBase, settings.token]);

  const setTab = useCallback((t: Tab) => {
    setTabRaw((cur) => {
      if (cur === t) setStacks((s) => ({ ...s, [t]: [] })); // tapping the active tab pops to root (iOS behaviour)
      return t;
    });
  }, []);
  const push = useCallback((e: StackEntry) => setStacks((s) => ({ ...s, [tab]: [...s[tab], e] })), [tab]);
  const pop = useCallback(() => setStacks((s) => ({ ...s, [tab]: s[tab].slice(0, -1) })), [tab]);
  const toast = useCallback((m: string) => {
    setToast(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 2600);
  }, []);

  const runSearch = useCallback((q: string, opts: { refresh?: boolean } = {}) => {
    q = q.trim();
    if (q.length < 2) return;
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    setTabRaw('search');
    setStacks((s) => ({ ...s, search: [] }));
    setSearching(true);
    setResult({ query: q, parsed: null, sources: [], offers: [], leads: [], done: false });
    const s = read('settings', settings);
    const v = vatFor(s.country, status, s.vatRate);
    let live: Offer[] = [];
    streamSearch(q, { refresh: opts.refresh, vat: v }, (ev) => {
      if (ev.type === 'start') {
        setResult((r) => r && { ...r, parsed: ev.parsed, cached_at: ev.cached_at, sources: ev.sources.map((x) => ({ ...x, status: 'pending' as const })) });
      } else if (ev.type === 'source') {
        live = [...live, ...ev.offers.map(normalizeOffer)].sort((a, b) => (a.total_eur ?? 1e9) - (b.total_eur ?? 1e9));
        const snapshot = live;
        setResult((r) => r && {
          ...r, offers: snapshot,
          sources: r.sources.some((x) => x.id === ev.source.id)
            ? r.sources.map((x) => (x.id === ev.source.id ? ev.source : x))
            : [...r.sources, ev.source],
        });
      } else if (ev.type === 'done') {
        const offers = ev.offers.map(normalizeOffer);
        setResult((r) => r && { ...r, offers, leads: ev.leads, sources: mergeSources(r.sources, ev.sources), done: true, fx: ev.fx, cached_at: ev.cached_at, checked_at: ev.checked_at });
        learnFromOffers(offers);
        const valid = offers.filter((o) => o.total_eur !== null && o.match.score >= 70 && !o.flags.includes('dupe') && o.trust.level !== 'low');
        const best = valid[0] ?? null;
        const entry: HistoryEntry = {
          id: `${Date.now()}`, query: q, at: Date.now() / 1000, offerCount: offers.length,
          bestTotal: best?.total_eur ?? null, bestRetailer: best?.retailer_name ?? null, bestComplete: !!best?.total_is_complete,
          sourcesChecked: ev.sources.filter((x) => x.status !== 'skipped').length,
          sourcesOk: ev.sources.filter((x) => x.status === 'ok' || x.status === 'no_results').length,
          snapshot: offers.slice(0, 25),
        };
        setHistory((h) => [entry, ...h.filter((x) => x.query.toLowerCase() !== q.toLowerCase())].slice(0, 100)
          .map((x, i) => (i < 20 ? x : { ...x, snapshot: undefined })));
      } else if (ev.type === 'error') {
        setResult((r) => r && { ...r, error: ev.message, done: true });
      }
    }, ac.signal)
      .catch((e: Error) => {
        if (e.name !== 'AbortError') setResult((r) => r && { ...r, error: e.message, done: true });
      })
      .finally(() => { if (abortRef.current === ac) setSearching(false); });
  }, [settings, status, setHistory]);

  const showSnapshot = useCallback((h: HistoryEntry) => {
    abortRef.current?.abort();
    setSearching(false);
    setTabRaw('search');
    setStacks((s) => ({ ...s, search: [] }));
    setResult({ query: h.query, parsed: null, sources: [], offers: (h.snapshot ?? []).map(normalizeOffer), leads: [], done: true, checked_at: h.at, cached_at: h.at });
  }, []);

  const clearSearch = useCallback(() => { abortRef.current?.abort(); setSearching(false); setResult(null); }, []);

  return (
    <AppCtx.Provider value={{
      tab, setTab, stacks, push, pop, sheet, openSheet: setSheet, closeSheet: () => setSheet(null), toast, toastMsg,
      status, statusError, statusCode, refreshStatus, result, searching, runSearch, showSnapshot, clearSearch, vat,
    }}>
      {children}
    </AppCtx.Provider>
  );
}

function mergeSources(a: SourceStatus[], b: SourceStatus[]) {
  const m = new Map(a.map((s) => [s.id, s]));
  b.forEach((s) => m.set(s.id, s));
  return [...m.values()].filter((s) => s.status !== 'pending' || b.length === 0);
}
