import { useCallback, useEffect, useState } from 'react';
import type { Alert, LocalAlert } from '../types';
import { read, useLocalAlerts } from '../lib/storage';
import { useApp } from '../lib/app';
import { api } from '../lib/api';
import { ago, CONC_SHORT, fmtEur } from '../lib/format';
import { enablePush, isStandalone, pushSupported } from '../lib/push';
import { Page, Spark, Toggle } from '../components/ui';
import { AlertSheet } from '../components/AlertSheet';
import { IBell, IExternal, IPlus, IRefresh, ITrash } from '../components/Icons';

export function AlertsScreen() {
  const { toast, openSheet, sheet, status, runSearch } = useApp();
  const [alerts, setAlerts] = useState<Alert[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<number | null>(null);
  const [perm, setPerm] = useState(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');

  const [local, setLocal] = useLocalAlerts();
  const load = useCallback(() => {
    api.syncAlerts(read<LocalAlert[]>('alerts', [])).then((a) => { setAlerts(a); setErr(null); }).catch((e) => setErr(e.message));
  }, []);
  const update = (client_id: string | null, change: Partial<LocalAlert> | null) => {
    const next = read<LocalAlert[]>('alerts', []).flatMap((x) => (x.client_id !== client_id ? [x] : change ? [{ ...x, ...change }] : []));
    setLocal(next);
    api.syncAlerts(next).then(setAlerts).catch((e) => toast(e.message));
  };
  // show alerts stored on the phone even when the server cannot be reached
  const shown: Alert[] | null = alerts ?? (err ? local.map((l, i) => ({ id: -1 - i, client_id: l.client_id, query: l.query, size_ml: l.size_ml,
    concentration: l.concentration, target_eur: l.target_eur, country: l.country, active: l.active ? 1 : 0, created_at: l.created_at,
    last_checked_at: null, last_best_eur: null, last_best_url: null, last_best_retailer: null, last_best_is_complete: null,
    triggered_at: null, last_error: null, history: [] })) : null);
  useEffect(load, [load, sheet]);

  const check = async (a: Alert) => {
    setBusy(a.id);
    try {
      const r = await api.checkAlert(a.id);
      toast(r.best ? `Best now ${fmtEur(r.best.total_eur)} at ${r.best.retailer_name}` : 'No qualifying offer found right now');
      load();
    } catch (e) { toast((e as Error).message); } finally { setBusy(null); }
  };

  return (
    <Page title="Alerts" large right={<button className="iconbtn" aria-label="New alert" onClick={() => openSheet(<AlertSheet query="" />)}><IPlus size={24} /></button>}>
      {perm !== 'granted' && (
        <div className="card" style={{ padding: 16, marginBottom: 16 }}>
          <div style={{ display: 'flex', gap: 12 }}>
            <IBell size={24} />
            <div className="grow">
              <b>Get notified</b>
              <div className="note">
                {!isStandalone() ? 'On iPhone, notifications require installing the app (Share → Add to Home Screen) and an HTTPS address.' :
                  !pushSupported() ? 'Requires iOS 16.4 or later and an HTTPS address.' : 'Allow notifications so your price alerts can reach you.'}
              </div>
              <button className="chip on" style={{ marginTop: 10 }} onClick={async () => {
                try { const r = await enablePush(); toast(r === 'ok' ? 'Notifications enabled' : r); } catch (e) { toast((e as Error).message); }
                setPerm(typeof Notification !== 'undefined' ? Notification.permission : 'unsupported');
              }}>Enable notifications</button>
            </div>
          </div>
        </div>
      )}
      {perm === 'granted' && (
        <button className="chip" style={{ marginBottom: 14 }} onClick={() => api.pushTest().then((r) => toast(r.sent ? 'Test notification sent' : 'No subscription on server — tap Enable again')).catch((e) => toast(e.message))}>Send test notification</button>
      )}
      {err && <div className="errorbox"><b>Server not reachable — showing alerts saved on this iPhone</b><div className="note" style={{ color: 'inherit' }}>{err}</div></div>}
      {shown && shown.length === 0 && (
        <div className="empty"><IBell size={48} /><h3>No price alerts</h3><div>Set an alert from any search or offer. The server checks prices every {status?.alert_interval_hours ?? 6} h while the backend is running.</div></div>
      )}
      {shown && shown.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {shown.map((a) => {
            const hit = a.last_best_eur !== null && a.last_best_eur <= a.target_eur;
            return (
              <div key={a.id} className="card" style={{ padding: 16, opacity: a.active ? 1 : 0.55 }}>
                <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 17 }} className="ellipsis">{a.query}</div>
                    <div className="sub muted small">
                      Target {fmtEur(a.target_eur, true)}{a.size_ml ? ` · ${a.size_ml} ml` : ''}{a.concentration ? ` · ${CONC_SHORT[a.concentration]}` : ''} · to {a.country}
                    </div>
                  </div>
                  {hit && <span className="badge inv">Target hit</span>}
                  <Toggle on={!!a.active} label="Active" onChange={(v) => update(a.client_id, { active: v })} />
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', marginTop: 14 }}>
                  <div>
                    <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }}>Lowest total</div>
                    <div style={{ fontSize: 26, fontWeight: 700 }}>{a.last_best_eur !== null ? fmtEur(a.last_best_eur) : '—'}{a.last_best_eur !== null && !a.last_best_is_complete ? '+' : ''}</div>
                    <div className="tiny muted">{a.last_best_retailer ? `${a.last_best_retailer} · ` : ''}checked {ago(a.last_checked_at)}</div>
                    {a.last_error && <div className="tiny" style={{ color: 'var(--bad)' }}>{a.last_error}</div>}
                  </div>
                  <Spark values={a.history.map((h) => h.best_eur)} />
                </div>
                <div style={{ display: 'flex', gap: 6, marginTop: 12 }}>
                  <button className="chip" onClick={() => check(a)} disabled={busy === a.id || a.id < 0}>{busy === a.id ? <span className="spinner" /> : <IRefresh size={15} />} Check now</button>
                  <button className="chip" onClick={() => runSearch(a.query)}>Results</button>
                  {a.last_best_url && <a className="chip" href={a.last_best_url} target="_blank" rel="noopener noreferrer"><IExternal size={15} /></a>}
                  <button className="chip" aria-label="Delete" onClick={() => { if (confirm('Delete this alert?')) update(a.client_id, null); }}><ITrash size={15} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="hint" style={{ marginTop: 16 }}>Alerts are kept on this iPhone and re-sent to the server each time you open this tab. Background checks only run while the server is awake and use free sources unless ALERTS_USE_PAID_PROVIDERS is enabled. “Check now” uses all configured sources.</div>
    </Page>
  );
}
