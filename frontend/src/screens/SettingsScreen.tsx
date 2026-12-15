import { useCallback, useEffect, useState } from 'react';
import type { Retailer, ShippingRule } from '../types';
import { useApp } from '../lib/app';
import { api } from '../lib/api';
import { useSettings, write } from '../lib/storage';
import { COUNTRIES, TIER_LABEL, ago, flag } from '../lib/format';
import { isStandalone } from '../lib/push';
import { Page, Toggle } from '../components/ui';
import { IChevR, IPlus, IRefresh, IShare, ITrash } from '../components/Icons';

export function SettingsScreen() {
  const { push, status, statusError, refreshStatus, vat, toast } = useApp();
  const [s, set] = useSettings();
  const [api_, setApi] = useState(s.apiBase);
  const [tok, setTok] = useState(s.token);
  const autoVat = status?.vat_standard?.[s.country];

  return (
    <Page title="Settings" large>
      {!isStandalone() && (
        <button className="row card" style={{ marginBottom: 22 }} onClick={() => push({ key: 'install', render: () => <InstallScreen /> })}>
          <IShare size={22} /><div className="grow"><b>Install on your iPhone</b><div className="sub">Add to Home Screen for the full-screen app</div></div><IChevR size={18} />
        </button>
      )}

      <div className="sectiontitle">Delivery & taxes</div>
      <div className="list">
        <div className="field"><label>Country</label>
          <select value={s.country} onChange={(e) => set({ ...s, country: e.target.value, vatRate: null })}>
            {COUNTRIES.map(([c, n]) => <option key={c} value={c}>{flag(c)} {n}</option>)}
          </select>
        </div>
        <div className="field"><label>Import VAT %</label>
          <input inputMode="decimal" value={s.vatRate ?? ''} placeholder={autoVat !== undefined ? `${autoVat} (standard)` : '0'}
            onChange={(e) => { const v = e.target.value.replace(',', '.'); set({ ...s, vatRate: v === '' ? null : Math.min(40, Math.max(0, parseFloat(v) || 0)) }); }} />
        </div>
        <div className="field"><label>Postal code</label>
          <input value={s.zip} placeholder="for live shipping quotes" onChange={(e) => set({ ...s, zip: e.target.value.slice(0, 12) })} />
        </div>
      </div>
      <div className="hint">Totals use {vat}% VAT on imports from outside the EU. Leave empty for your country’s standard rate; check it is current.</div>

      <div className="section">
        <div className="sectiontitle">Search sources</div>
        <div className="list">
          <div className="row"><div className="grow">Use paid / quota APIs<div className="sub">Brave Search and SerpAPI, if configured</div></div><Toggle on={s.usePaid} onChange={(v) => set({ ...s, usePaid: v })} /></div>
          <button className="row" onClick={() => push({ key: 'retailers', render: () => <RetailersScreen /> })}><div className="grow">Retailers</div><div className="val">{status?.retailers.total ?? '…'}</div><IChevR size={18} className="faint" /></button>
          <button className="row" onClick={() => push({ key: 'rules', render: () => <ShippingRulesScreen /> })}><div className="grow">Shipping rules</div><IChevR size={18} className="faint" /></button>
          <button className="row" onClick={() => push({ key: 'about', render: () => <AboutScreen /> })}><div className="grow">Data sources & limitations</div><IChevR size={18} className="faint" /></button>
        </div>
      </div>

      <div className="section">
        <div className="sectiontitle">Server</div>
        <div className="list">
          <div className="field"><label>Address</label><input value={api_} placeholder="same as this app" onChange={(e) => setApi(e.target.value.trim())} onBlur={() => set({ ...s, apiBase: api_ })} autoCapitalize="none" /></div>
          <div className="field"><label>Access token</label><input value={tok} type="password" placeholder={status?.auth_required ? 'required' : 'not required'} onChange={(e) => setTok(e.target.value.trim())} onBlur={() => set({ ...s, token: tok })} autoCapitalize="none" /></div>
          <button className="row" onClick={() => { set({ ...s, apiBase: api_, token: tok }); setTimeout(refreshStatus, 50); }}>
            <div className="grow">Status</div>
            <div className="val" style={{ color: statusError ? 'var(--bad)' : undefined }}>{statusError ? 'Not reachable' : status ? 'Connected' : 'Checking…'}</div>
            <IRefresh size={18} className="faint" />
          </button>
        </div>
        {statusError && <div className="hint" style={{ color: 'var(--bad)' }}>{statusError}</div>}
        <div className="hint">Leave the address empty when the app is served by your Scent Hunter backend (recommended).</div>
      </div>

      <div className="section">
        <div className="sectiontitle">Privacy</div>
        <div className="list">
          <button className="row" onClick={() => {
            if (confirm('Delete favorites, saved searches, history and settings stored on this iPhone?')) {
              ['favorites', 'saved', 'history', 'settings'].forEach((k) => write(k, k === 'settings' ? {} : []));
              toast('Local data deleted');
            }
          }}><div className="grow" style={{ color: 'var(--bad)' }}>Delete local data</div></button>
        </div>
        <div className="hint">Favorites, saved searches and history never leave this iPhone. Price alerts are stored on your own server so it can check them in the background.</div>
      </div>
      <div className="hint" style={{ textAlign: 'center', marginTop: 28 }}>Scent Hunter 1.0</div>
    </Page>
  );
}

const PLATFORM: Record<string, string> = { shopify: 'Searched directly', woocommerce: 'Searched directly', unsupported: 'Web discovery only', unreachable: 'Unreachable', unknown: 'Unknown' };

export function RetailersScreen() {
  const { toast, refreshStatus } = useApp();
  const [list, setList] = useState<Retailer[] | null>(null);
  const [domain, setDomain] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { api.retailers().then(setList).catch((e) => toast(e.message)); }, [toast]);
  useEffect(load, [load]);
  const add = async () => {
    if (!domain.trim()) return;
    setBusy(true);
    try {
      const r = await api.addRetailer(domain.trim());
      toast(r.platform === 'shopify' || r.platform === 'woocommerce' ? `${r.name} added — searchable directly` : `${r.domain} added — ${PLATFORM[r.platform ?? 'unknown']}`);
      setDomain(''); load(); refreshStatus();
    } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const groups: [string, Retailer[]][] = list ? [
    ['Searched directly', list.filter((r) => r.platform === 'shopify' || r.platform === 'woocommerce')],
    ['Not yet checked', list.filter((r) => !r.platform)],
    ['Web discovery only / unreachable', list.filter((r) => r.platform && !['shopify', 'woocommerce'].includes(r.platform))],
  ] : [];
  return (
    <Page title="Retailers" back="Settings">
      <div className="sectiontitle">Add a store</div>
      <form className="searchbox compact" onSubmit={(e) => { e.preventDefault(); add(); }}>
        <input value={domain} onChange={(e) => setDomain(e.target.value)} placeholder="www.example-perfumery.com" autoCapitalize="none" autoCorrect="off" inputMode="url" />
        <button className="searchgo" disabled={busy}>{busy ? <span className="spinner" style={{ borderTopColor: '#000' }} /> : <IPlus size={18} />}</button>
      </form>
      <div className="hint">Scent Hunter detects whether the store has a public catalogue it can search (Shopify or WooCommerce). Stores found through web discovery are added automatically.</div>
      {!list && <div className="skeleton" style={{ height: 200, marginTop: 20 }} />}
      {groups.map(([title, rs]) => rs.length > 0 && (
        <div className="section" key={title}>
          <div className="sectiontitle">{title} · {rs.length}</div>
          <div className="list">
            {rs.map((r) => (
              <div className="row" key={r.domain} style={{ alignItems: 'flex-start' }}>
                <div className="grow">
                  <div className="ellipsis">{flag(r.country)} {r.name ?? r.domain}</div>
                  <div className="sub ellipsis">{r.domain} · {TIER_LABEL[r.tier ?? 'unverified'] ?? r.tier} · {r.origin}{r.currency ? ` · ${r.currency}` : ''}</div>
                  {r.last_error && <div className="note">{r.last_error}</div>}
                  {r.last_ok_at && <div className="note">Last answered {ago(r.last_ok_at)}</div>}
                  <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                    <button className="chip" style={{ height: 28 }} onClick={() => api.redetect(r.domain).then(() => { load(); toast('Re-checked'); })}>Re-check</button>
                    {r.origin !== 'curated' && <button className="chip" style={{ height: 28 }} aria-label="Remove" onClick={() => api.deleteRetailer(r.domain).then(load)}><ITrash size={14} /></button>}
                  </div>
                </div>
                <Toggle on={!!r.enabled} label="Enabled" onChange={(v) => api.setRetailer(r.domain, v).then(load)} />
              </div>
            ))}
          </div>
        </div>
      ))}
    </Page>
  );
}

export function ShippingRulesScreen() {
  const { toast } = useApp();
  const [s] = useSettings();
  const [rules, setRules] = useState<ShippingRule[]>([]);
  const [f, setF] = useState({ domain: '', cost: '', currency: 'EUR', free_over: '', source_url: '' });
  const load = useCallback(() => { api.rules().then(setRules).catch((e) => toast(e.message)); }, [toast]);
  useEffect(load, [load]);
  const save = async () => {
    try {
      await api.putRule({ domain: f.domain, country: s.country, cost: parseFloat(f.cost.replace(',', '.')), currency: f.currency.toUpperCase(),
        free_over: f.free_over ? parseFloat(f.free_over.replace(',', '.')) : null, note: null, source_url: f.source_url || null });
      setF({ domain: '', cost: '', currency: 'EUR', free_over: '', source_url: '' }); load(); toast('Rule saved');
    } catch (e) { toast((e as Error).message); }
  };
  return (
    <Page title="Shipping rules" back="Settings">
      <div className="muted small" style={{ marginBottom: 14 }}>
        Most stores don’t publish shipping costs in a machine-readable way. Enter a store’s shipping price to {flag(s.country)} {s.country} from its shipping page, and totals will include it.
      </div>
      <div className="list">
        <div className="field"><label>Store domain</label><input value={f.domain} onChange={(e) => setF({ ...f, domain: e.target.value })} placeholder="www.store.com" autoCapitalize="none" /></div>
        <div className="field"><label>Cost</label><input value={f.cost} onChange={(e) => setF({ ...f, cost: e.target.value })} inputMode="decimal" placeholder="15" /></div>
        <div className="field"><label>Currency</label><input value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.slice(0, 3) })} autoCapitalize="characters" /></div>
        <div className="field"><label>Free over</label><input value={f.free_over} onChange={(e) => setF({ ...f, free_over: e.target.value })} inputMode="decimal" placeholder="optional" /></div>
        <div className="field"><label>Source URL</label><input value={f.source_url} onChange={(e) => setF({ ...f, source_url: e.target.value })} placeholder="optional" autoCapitalize="none" /></div>
      </div>
      <button className="btn primary" style={{ marginTop: 14 }} disabled={!f.domain || !f.cost} onClick={save}>Save rule</button>
      {rules.length > 0 && (
        <div className="section">
          <div className="sectiontitle">Your rules</div>
          <div className="list">
            {rules.map((r) => (
              <div className="row" key={r.domain + r.country}>
                <div className="grow"><div className="ellipsis">{r.domain} → {flag(r.country)} {r.country}</div>
                  <div className="sub">{r.cost} {r.currency}{r.free_over !== null ? ` · free over ${r.free_over} ${r.currency}` : ''} · {ago(r.updated_at)}</div></div>
                <button className="iconbtn" aria-label="Delete" onClick={() => api.deleteRule(r.domain, r.country).then(load)}><ITrash size={20} /></button>
              </div>
            ))}
          </div>
        </div>
      )}
    </Page>
  );
}

export function AboutScreen() {
  const { status } = useApp();
  return (
    <Page title="Sources & limits" back="Settings">
      <div className="sectiontitle">Providers</div>
      <div className="list">
        {status?.providers.map((p) => (
          <div className="row" key={p.id} style={{ alignItems: 'flex-start' }}>
            <div className="grow"><div>{p.name}</div><div className="sub">{p.cost}{p.env && !p.configured ? ` · set ${p.env} on the server` : ''}{p.note ? ` · ${p.note}` : ''}</div></div>
            <span className={`badge ${p.configured ? 'inv' : 'outline'}`}>{p.configured ? 'Active' : 'Off'}</span>
          </div>
        ))}
      </div>
      {status?.fx.as_of && <div className="hint">Exchange rates: {status.fx.source}, {status.fx.as_of}.</div>}
      <div className="section">
        <div className="sectiontitle">Honest limitations</div>
        <div className="card" style={{ padding: '4px 16px' }}>
          {status?.limitations.map((l, i) => <div key={i} className="signal"><span className="ic">·</span><span className="small">{l}</span></div>)}
        </div>
      </div>
      <div className="section">
        <div className="sectiontitle">Our promise</div>
        <div className="card" style={{ padding: 16 }} >
          <div className="small">Every price shown was read from a store’s own catalogue, structured page data or a named listing service during your search. Every store checked is listed under “Sources checked”, with what happened. Unknown costs are shown as unknown, never estimated silently.</div>
        </div>
      </div>
    </Page>
  );
}

export function InstallScreen() {
  return (
    <Page title="Install" back="Settings">
      <div className="largetitle" style={{ fontSize: 26 }}>Add Scent Hunter to your Home Screen</div>
      {[
        'Open this page in Safari on your iPhone (use the HTTPS address for notifications).',
        'Tap the Share button in the toolbar.',
        'Scroll and tap “Add to Home Screen”. Keep “Open as Web App” on.',
        'Tap Add. Launch Scent Hunter from its icon: it opens full screen, like a native app.',
      ].map((t, i) => <div className="install-step" key={i}><div className="n">{i + 1}</div><div style={{ paddingTop: 3 }}>{t}</div></div>)}
      <div className="hint" style={{ margin: '12px 0' }}>Price-alert notifications on iPhone need iOS 16.4+, the Home Screen app, and an HTTPS address.</div>
    </Page>
  );
}
