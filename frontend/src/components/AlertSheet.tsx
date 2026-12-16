import { useState } from 'react';
import type { Offer } from '../types';
import { useApp } from '../lib/app';
import { api } from '../lib/api';
import { read, useLocalAlerts, useSettings } from '../lib/storage';
import type { LocalAlert } from '../types';
import { CONC_SHORT, fmtEur } from '../lib/format';
import { Sheet } from './ui';
import { IBell } from './Icons';

export function AlertSheet({ query, offer }: { query: string; offer?: Offer }) {
  const { closeSheet, toast, vat } = useApp();
  const [settings] = useSettings();
  const suggested = offer?.total_eur ? Math.floor(offer.total_eur * 0.9) : '';
  const [target, setTarget] = useState(String(suggested));
  const [size, setSize] = useState(offer?.size_ml ? String(offer.size_ml) : '');
  const [conc, setConc] = useState(offer?.concentration ?? '');
  const [q, setQ] = useState(offer && offer.brand ? `${offer.brand} ${offer.title}`.replace(/\s+/g, ' ').trim() : query);
  const [busy, setBusy] = useState(false);
  const [, setLocal] = useLocalAlerts();

  const save = async () => {
    const t = parseFloat(target.replace(',', '.'));
    if (!t || t <= 0) return toast('Enter a target price');
    setBusy(true);
    try {
      const a: LocalAlert = { client_id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}${Math.random()}`.replace('.', ''),
        query: q.trim(), target_eur: t, size_ml: size ? parseFloat(size) : null, concentration: conc || null,
        country: settings.country, vat_rate: vat, active: true, created_at: Date.now() / 1000 };
      const next = [a, ...read<LocalAlert[]>('alerts', [])];
      setLocal(next); // kept on the phone even if the server is asleep or restarted
      try { await api.syncAlerts(next); toast('Price alert created'); } catch { toast('Alert saved on your iPhone — it will sync when the server is reachable'); }
      closeSheet();
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet title="New price alert">
      <div className="muted small" style={{ marginBottom: 14 }}>
        The server re-runs this search in the background and notifies you when the lowest <b>total</b> (in-stock, matching size and
        concentration, ships to {settings.country}, not low-reliability) drops to your target.
        {offer?.total_eur ? ` Currently ${fmtEur(offer.total_eur)} at ${offer.retailer_name}.` : ''}
      </div>
      <div className="list">
        <div className="field"><label>Search</label><input value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <div className="field"><label>Target (EUR)</label><input value={target} onChange={(e) => setTarget(e.target.value)} inputMode="decimal" placeholder="e.g. 180" /></div>
        <div className="field"><label>Size (ml)</label><input value={size} onChange={(e) => setSize(e.target.value)} inputMode="decimal" placeholder="any" /></div>
        <div className="field"><label>Concentration</label>
          <select value={conc} onChange={(e) => setConc(e.target.value)}>
            <option value="">Any</option>
            {Object.entries(CONC_SHORT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
      </div>
      <button className="btn primary" style={{ marginTop: 20 }} onClick={save} disabled={busy}><IBell size={20} /> Create alert</button>
    </Sheet>
  );
}
