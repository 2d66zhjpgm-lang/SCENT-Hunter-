import { useCallback, useEffect, useState } from 'react';
import type { Alert } from '../types';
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

  const load = useCallback(() => {
    api.alerts().then((a) => { setAlerts(a); setErr(null); }).catch((e) => setErr(e.message));
  }, []);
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
      {err && <div className="errorbox"><b>Could not load alerts</b><div className="note" style={{ color: 'inherit' }}>{err}</div></div>}
      {alerts && alerts.length === 0 && (
        <div className="empty"><IBell size={48} /><h3>No price alerts</h3><div>Set an alert from any search or offer. Your computer checks prices every {status?.alert_interval_hours ?? 6} h while the backend is running.</div></div>
      )}
      {alerts && alerts.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {alerts.map((a) => {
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
                  <Toggle on={!!a.active} label="Active" onChange={(v) => api.patchAlert(a.id, { active: v }).then(load)} />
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
                  <button className="chip" onClick={() => check(a)} disabled={busy === a.id}>{busy === a.id ? <span className="spinner" /> : <IRefresh size={15} />} Check now</button>
                  <button className="chip" onClick={() => runSearch(a.query)}>Results</button>
                  {a.last_best_url && <a className="chip" href={a.last_best_url} target="_blank" rel="noopener noreferrer"><IExternal size={15} /></a>}
                  <button className="chip" aria-label="Delete" onClick={() => { if (confirm('Delete this alert?')) api.deleteAlert(a.id).then(load); }}><ITrash size={15} /></button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="hint" style={{ marginTop: 16 }}>Background checks use free sources only unless ALERTS_USE_PAID_PROVIDERS is enabled on the server. “Check now” uses all configured sources.</div>
    </Page>
  );
}
