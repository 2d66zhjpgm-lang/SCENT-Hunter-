import { useState } from 'react';
import type { Offer, SourceStatus, Lead, Favorite } from '../types';
import { normalizeOffer } from '../lib/normalize';
import { CONC_SHORT, TIER_LABEL, ago, flag, fmtEur, fmtMoney, sizeLabel } from '../lib/format';
import { useApp } from '../lib/app';
import { api } from '../lib/api';
import { useFavorites, useSettings } from '../lib/storage';
import { Sheet, Thumb, TrustDots } from './ui';
import { IBell, IDot, IExternal, IHeart, IShare, ITruck } from './Icons';
import { AlertSheet } from './AlertSheet';

export function totalCaption(o: Offer) {
  if (o.total_eur === null) return o.currency ? `${fmtMoney(o.amount, o.currency)} · not converted` : 'price unreadable';
  if (o.shipping.status === 'not_shipped') return 'doesn’t ship to you';
  const parts: string[] = [];
  if (o.taxes.status === 'estimated') parts.push('incl. est. VAT');
  if (o.taxes.status === 'unknown') parts.push('+ taxes?');
  if (o.shipping.status === 'known') parts.push(o.shipping.amount_eur ? 'incl. shipping' : 'free shipping');
  else parts.push('+ shipping');
  return parts.join(' · ');
}

export function OfferCard({ o: raw, onOpen }: { o: Offer; onOpen: () => void }) {
  const o = normalizeOffer(raw);
  const conc = o.concentration ? CONC_SHORT[o.concentration] : null;
  return (
    <button className="offer" onClick={onOpen}>
      <Thumb src={o.image} />
      <div style={{ flex: 1, minWidth: 0 }}>
        {o.brand && <div className="brand ellipsis">{o.brand}</div>}
        <div className="name">{o.title}</div>
        <div className="meta">
          {sizeLabel(o.size_ml) && <span className={`badge ${o.match.size === 'match' ? 'inv' : ''}`}>{sizeLabel(o.size_ml)}</span>}
          {conc && <span className={`badge ${o.match.concentration === 'match' ? 'inv' : ''}`}>{conc}</span>}
          {!o.size_ml && o.variant_title && <span className="badge outline ellipsis" style={{ maxWidth: 120 }}>{o.variant_title}</span>}
          {o.flags.includes('tester') && <span className="badge outline">Tester</span>}
          {o.flags.includes('sample') && <span className="badge outline">Sample</span>}
          {o.flags.includes('set') && <span className="badge outline">Set</span>}
          {o.flags.includes('dupe') && <span className="badge bad">Inspired-by</span>}
          {o.available === false && <span className="badge outline">Sold out</span>}
          {(o.match.size === 'mismatch' || o.match.concentration === 'mismatch') && <span className="badge outline">≠ query</span>}
        </div>
        <div className="shop ellipsis">{flag(o.retailer_country)} {o.retailer_name} <TrustDots level={o.trust.level} /></div>
      </div>
      <div className="price">
        <b>{o.total_eur !== null ? fmtEur(o.total_eur) : '—'}</b>
        <span>{totalCaption(o)}</span>
        {o.price_per_ml_eur !== null && <span>{fmtEur(o.price_per_ml_eur)}/ml</span>}
      </div>
    </button>
  );
}

function CostRow({ label, c, extra }: { label: string; c: Offer['shipping']; extra?: React.ReactNode }) {
  const v = c.status === 'known' ? (c.amount_eur ? fmtEur(c.amount_eur) : 'Free')
    : c.status === 'included' ? 'Included'
    : c.status === 'estimated' ? `≈ ${fmtEur(c.amount_eur)}`
    : c.status === 'not_shipped' ? 'Not to you' : 'Unknown';
  return (
    <div className="row" style={{ alignItems: 'flex-start' }}>
      <div className="grow">
        <div>{label}</div>
        <div className="note">{c.note}</div>
        {extra}
      </div>
      <div className="val" style={{ color: c.status === 'unknown' || c.status === 'not_shipped' ? 'var(--fg3)' : 'var(--fg)' }}>{v}</div>
    </div>
  );
}

export function OfferSheet({ offer: initialRaw, query }: { offer: Offer; query: string }) {
  const initial = normalizeOffer(initialRaw);
  const { toast, openSheet, runSearch } = useApp();
  const [settings, setSettings] = useSettings();
  const [favs, setFavs] = useFavorites();
  const [o, setO] = useState(initial);
  const [quoting, setQuoting] = useState(false);
  const [zip, setZip] = useState(settings.zip);
  const fav = favs.some((f) => f.id === o.id);

  const toggleFav = () => {
    if (fav) { setFavs((f) => f.filter((x) => x.id !== o.id)); toast('Removed from favorites'); return; }
    const entry: Favorite = {
      id: o.id, query, savedAt: Date.now() / 1000,
      offer: { id: o.id, title: o.title, brand: o.brand, variant_title: o.variant_title, url: o.url, image: o.image, retailer_name: o.retailer_name,
        retailer_country: o.retailer_country, total_eur: o.total_eur, total_is_complete: o.total_is_complete, size_ml: o.size_ml,
        concentration_label: o.concentration_label, amount: o.amount, currency: o.currency, fetched_at: o.fetched_at },
    };
    setFavs((f) => [entry, ...f]);
    toast('Saved to favorites');
  };

  const getQuote = async () => {
    if (!zip.trim()) return;
    if (zip !== settings.zip) setSettings({ ...settings, zip: zip.trim() });
    setQuoting(true);
    try {
      const q = await api.quote(o.retailer_domain!, o.variant_id!, settings.country, zip.trim());
      if (q.status === 'error') toast(q.note);
      else {
        // recompute totals locally with the real shipping figure
        const ship = q;
        const ship_eur = ship.status === 'known' ? ship.amount_eur ?? 0 : 0;
        let taxes = o.taxes;
        if (o.taxes.status === 'estimated' && o.price_eur !== null && ship.status === 'known') {
          const ratio = (o.taxes.amount_eur ?? 0) / o.price_eur;
          taxes = { ...o.taxes, amount_eur: Math.round((o.price_eur + ship_eur) * ratio * 100) / 100, note: o.taxes.note.replace(' VAT on shipping not included because shipping is unknown.', '').replace('on item;', 'on item + shipping;') };
        }
        const total = o.price_eur === null ? null : Math.round((o.price_eur + ship_eur + (taxes.amount_eur ?? 0)) * 100) / 100;
        setO({ ...o, shipping: ship, taxes, total_eur: total, total_is_complete: ship.status === 'known' && taxes.status !== 'unknown' });
        toast(ship.status === 'known' ? 'Live shipping quote added' : 'Store does not ship to you');
      }
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setQuoting(false);
    }
  };

  const share = async () => {
    const text = `${o.brand ? o.brand + ' ' : ''}${o.title} ${o.variant_title || ''} — ${fmtEur(o.total_eur)} at ${o.retailer_name}`;
    try { await navigator.share?.({ title: o.title, text, url: o.url }); } catch { /* cancelled */ }
  };

  return (
    <Sheet title={o.retailer_name ?? 'Offer'} right={
      <div style={{ display: 'flex' }}>
        <button className="iconbtn" onClick={share} aria-label="Share"><IShare size={22} /></button>
        <button className="iconbtn" onClick={toggleFav} aria-label="Favorite"><IHeart size={22} filled={fav} /></button>
      </div>}>
      <HeroImage src={o.image} />
      <div style={{ marginTop: 16 }}>
        {o.brand && <div className="muted small" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }}>{o.brand}</div>}
        <div style={{ fontSize: 22, fontWeight: 700, lineHeight: 1.2, marginTop: 2 }}>{o.title}</div>
        <div className="muted" style={{ marginTop: 4 }}>
          {[o.variant_title, sizeLabel(o.size_ml) && !o.variant_title?.includes('ml') ? sizeLabel(o.size_ml) : null, o.concentration_label].filter(Boolean).join(' · ')}
        </div>
        <div className="muted small" style={{ marginTop: 6 }}>
          {flag(o.retailer_country)} {o.retailer_name} · {o.retailer_domain} · {TIER_LABEL[o.retailer_tier ?? 'unverified'] ?? 'Store'}
        </div>
      </div>

      <div className="section">
        <div className="sectiontitle">Price breakdown</div>
        <div className="list breakdown">
          <div className="row" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div>Item price</div>
              <div className="note">
                {fmtMoney(o.amount, o.currency)}
                {o.fx && ` · 1 EUR = ${o.fx.per_eur} ${o.fx.currency} (${o.fx.source}, ${o.fx.as_of})`}
                {o.compare_at ? ` · was ${fmtMoney(o.compare_at, o.currency)}` : ''}
              </div>
            </div>
            <div className="val" style={{ color: 'var(--fg)' }}>{o.price_eur !== null ? fmtEur(o.price_eur) : 'Not converted'}</div>
          </div>
          <CostRow label="Shipping" c={o.shipping} extra={o.shipping.status === 'unknown' && o.shipping.can_quote ? (
            <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
              <input value={zip} onChange={(e) => setZip(e.target.value)} placeholder="Postal code" inputMode="text"
                style={{ flex: 1, minWidth: 0, height: 38, borderRadius: 10, border: '0.5px solid var(--line2)', background: '#000', padding: '0 12px', outline: 0 }} />
              <button className="chip on" style={{ height: 38 }} onClick={getQuote} disabled={quoting || !zip.trim()}>
                {quoting ? <span className="spinner" style={{ borderTopColor: '#000' }} /> : <ITruck size={18} />} Live quote
              </button>
            </div>) : o.shipping.options && o.shipping.options.length > 1 ? (
              <div className="note">{o.shipping.options.map((x) => `${x.name}: ${x.price} ${x.currency}`).join(' · ')}</div>) : null} />
          <CostRow label="Import VAT & duties" c={o.taxes} />
          <div className="row">
            <div className="grow"><b>Total to your door</b>{!o.total_is_complete && <div className="note">{o.shipping.status === 'not_shipped' ? 'The store does not ship to your country' : `Incomplete — ${o.shipping.status !== 'known' ? 'shipping not included' : 'taxes unknown'}`}</div>}</div>
            <div className="total">{fmtEur(o.total_eur)}{!o.total_is_complete && o.total_eur !== null ? '+' : ''}</div>
          </div>
        </div>
        <div className="hint">Prices read live from the store {ago(o.fetched_at)} via {providerLabel(o.provider)}. Always confirm the final amount at checkout.</div>
      </div>

      <div className="section">
        <div className="sectiontitle"><span>Reliability</span><span style={{ textTransform: 'none', letterSpacing: 0 }}><TrustDots level={o.trust.level} /> {o.trust.level}</span></div>
        <div className="card" style={{ padding: '4px 16px' }}>
          {o.trust.signals.map((s, i) => (
            <div key={i} className={`signal ${s.kind}`}><span className="ic"><IDot kind={s.kind} /></span><span>{s.text}</span></div>
          ))}
        </div>
        <div className="hint">{o.trust.disclaimer}</div>
      </div>

      <div className="section">
        <div className="sectiontitle">Match with your search</div>
        <div className="list">
          <div className="row"><div className="grow">Size</div><div className="val">{sizeLabel(o.size_ml) ?? 'not stated'} {matchMark(o.match.size)}</div></div>
          <div className="row"><div className="grow">Concentration</div><div className="val">{o.concentration_label ?? 'not stated'} {matchMark(o.match.concentration)}</div></div>
          <div className="row"><div className="grow">Stock</div><div className="val">{o.available === true ? 'In stock' : o.available === false ? 'Sold out' : 'Unknown'}</div></div>
        </div>
      </div>

      <div className="btnrow" style={{ marginTop: 24 }}>
        <a className="btn primary" href={o.url} target="_blank" rel="noopener noreferrer"><IExternal size={20} /> Open store</a>
      </div>
      <div className="btnrow" style={{ marginTop: 10 }}>
        <button className="btn secondary" onClick={() => openSheet(<AlertSheet query={query} offer={o} />)}><IBell size={20} /> Price alert</button>
        <button className="btn secondary" onClick={toggleFav}><IHeart size={20} filled={fav} /> {fav ? 'Saved' : 'Favorite'}</button>
      </div>
      {!!o.size_ml && o.brand && (
        <button className="btn ghost" style={{ marginTop: 10 }} onClick={() => runSearch(`${o.brand} ${o.title.replace(/\d+\s?ml/i, '')} ${o.size_ml}ml`)}>
          Compare this exact size everywhere
        </button>
      )}
    </Sheet>
  );
}

function HeroImage({ src }: { src: string | null }) {
  const [err, setErr] = useState(false);
  if (!src || err) return <div className="hero" style={{ background: 'var(--card2)', height: 160 }}><Thumb src={null} size={110} /></div>;
  return <div className="hero"><img src={src} alt="" referrerPolicy="no-referrer" onError={() => setErr(true)} /></div>;
}

const matchMark = (m: string) => (m === 'match' ? '✓' : m === 'mismatch' ? '≠' : '');

export const providerLabel = (p: Offer['provider']) =>
  ({ shopify: 'the store’s Shopify catalogue', woocommerce: 'the store’s WooCommerce catalogue', web: 'structured data on the store page', google_shopping: 'Google Shopping (SerpAPI)' })[p];

const ST: Record<string, string> = { ok: 'Results', no_results: 'No match', error: 'Failed', skipped: 'Skipped', pending: 'Checking…' };

export function SourcesSheet({ sources, leads }: { sources: SourceStatus[]; leads: Lead[] }) {
  const order = ['ok', 'no_results', 'pending', 'error', 'skipped'];
  const sorted = [...sources].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status) || a.name.localeCompare(b.name));
  const count = (s: string) => sources.filter((x) => x.status === s).length;
  return (
    <Sheet title="Sources checked">
      <div className="muted small" style={{ marginBottom: 14 }}>
        Exactly what was searched for this query. {count('ok')} returned matching products, {count('no_results')} were searched with no match,
        {' '}{count('error')} failed and {count('skipped')} were not searched (reason shown). Nothing else was checked.
      </div>
      <div className="list">
        {sorted.map((s) => (
          <div key={s.id} className="row srcrow" style={{ alignItems: 'flex-start' }}>
            <div className="grow">
              <div className="ellipsis">{s.kind === 'web' ? '🌐 ' : flag(s.country) + ' '}{s.name}</div>
              {s.detail && <div className="note">{s.detail}</div>}
            </div>
            <div style={{ textAlign: 'right' }}>
              <div className="st" style={{ color: s.status === 'ok' ? '#fff' : s.status === 'error' ? 'var(--bad)' : 'var(--fg3)' }}>{ST[s.status]}</div>
              {s.status === 'ok' && <div className="tiny muted">{s.offers} offers</div>}
              {!!s.ms && <div className="tiny faint">{(s.ms / 1000).toFixed(1)}s</div>}
            </div>
          </div>
        ))}
      </div>
      {leads.length > 0 && (
        <div className="section">
          <div className="sectiontitle">Stores found without a readable price</div>
          <div className="list">
            {leads.map((l) => (
              <a key={l.url} className="row tap" href={l.url} target="_blank" rel="noopener noreferrer" style={{ alignItems: 'flex-start' }}>
                <div className="grow"><div className="ellipsis">{l.domain}</div><div className="note">{l.title}</div><div className="note">{l.reason}</div></div>
                <IExternal size={18} />
              </a>
            ))}
          </div>
        </div>
      )}
    </Sheet>
  );
}
