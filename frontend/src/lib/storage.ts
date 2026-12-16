// Local-first persistence: everything personal lives on the phone (localStorage).
import { useCallback, useEffect, useState } from 'react';
import type { Favorite, HistoryEntry, LocalAlert, SavedSearch, Settings } from '../types';

const PREFIX = 'sh:';
const listeners = new Map<string, Set<() => void>>();

export function read<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function write<T>(key: string, value: T) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    // storage full: drop history snapshots first, then retry once
    const h = read<HistoryEntry[]>('history', []);
    localStorage.setItem(PREFIX + 'history', JSON.stringify(h.map((e) => ({ ...e, snapshot: undefined }))));
    try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* give up silently */ }
  }
  listeners.get(key)?.forEach((fn) => fn());
}

export function useStored<T>(key: string, fallback: T): [T, (v: T | ((prev: T) => T)) => void] {
  const [val, setVal] = useState<T>(() => read(key, fallback));
  useEffect(() => {
    const fn = () => setVal(read(key, fallback));
    if (!listeners.has(key)) listeners.set(key, new Set());
    listeners.get(key)!.add(fn);
    return () => { listeners.get(key)!.delete(fn); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const set = useCallback((v: T | ((prev: T) => T)) => {
    const next = typeof v === 'function' ? (v as (p: T) => T)(read(key, fallback)) : v;
    write(key, next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return [val, set];
}

export const DEFAULT_SETTINGS: Settings = { country: 'FR', vatRate: null, zip: '', apiBase: '', token: '', usePaid: true };

export const useSettings = () => {
  const [s, set] = useStored<Settings>('settings', DEFAULT_SETTINGS);
  return [{ ...DEFAULT_SETTINGS, ...s }, set] as const;
};
export const useFavorites = () => useStored<Favorite[]>('favorites', []);
export const useSavedSearches = () => useStored<SavedSearch[]>('saved', []);
export const useHistory = () => useStored<HistoryEntry[]>('history', []);
export const useLocalAlerts = () => useStored<LocalAlert[]>('alerts', []);

export function deviceId(): string {
  let id = read<string>('device', '');
  if (!id) {
    id = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);
    write('device', id);
  }
  return id;
}

export function getSettings(): Settings {
  return { ...DEFAULT_SETTINGS, ...read<Settings>('settings', DEFAULT_SETTINGS) };
}
