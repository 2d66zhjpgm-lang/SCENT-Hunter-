import { useMemo, useRef, useState } from 'react';
import type { Filters, Offer, SearchResult } from '../types';
import { useApp } from '../lib/app';
import { useHistory, useSavedSearches, useSettings } from '../lib/storage';
import { CONC_SHORT, ago, flag, fmtEur, sizeLabel } from '../lib/format';
import { NavBar } from '../components/ui';
import { OfferCard, OfferSheet, SourcesSheet } from '../components/Offer';
import { AlertSheet } from '../components/AlertSheet';
import { IBell, IChevR, IGlobe, IRefresh, ISearch, IStar, IStore, IX } from '../components/Icons';

const DEFAULT_FILTERS: Filters = { sort: 'total', size: null, concentration: null, inStock: false, shipsToMe: false, hideSamples: true, hideTesters: false, showHidden: false };
const EXAMPLES = ['Ormonde Jayne Ta’if', 'Areej Le Doré Russian Oud', 'Bortnikoff Oud Maximus', 'Hiram Green Moon Bloom 50ml', 'Papillon Salome'];

function SearchField({ value, onChange, onSubmit, compact, autoFocus }: { value: string; onChange: (v: string) => void; onSubmit: () => void; compact?: boolean; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <form className={`searchbox ${compact ? 'compact' : ''}`} onSubmit={(e) => { e.preventDefault(); ref.current?.blur(); onSubmit(); }} role="search">
      <ISearch size={compact ? 20 : 24} />
      <input ref={ref} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Brand, perfume, size…" enterKeyHint="search"
        autoCapitalize="words" autoCorrect="off" spellCheck={false} autoFocus={autoFocus} aria-label="Search perfumes" />
      {value && <button type="button" className="clearbtn" onClick={() => { onChange(''); ref.current?.focus(); }} aria-label="Clear"><IX size={20} /></button>}
      <button className="searchgo" type="submit">Search</button>
    </form>
  );
}

function TokenCard() {
  const [s, set] = useSettings();
  const { refreshStatus } = useApp();
  const [v, setV] = useState(s.token);
  return (
    <form className="card" style={{ padding: 16, marginTop: 16 }} onSubmit={(e) => { e.preventDefault(); set({ ...s, token: v.trim() }); setTimeout(refreshStatus, 50); }}>
      <b>Enter your access password</b>
      <div className="note">Your server is protected. Type the ACCESS_TOKEN you chose when you set up the hosting. It is stored only on this iPhone.</div>
      <div className="searchbox compact" style={{ marginTop: 12 }}>
        <input type="password" value={v} onChange={(e) => setV(e.target.value)} placeholder="Access password" autoCapitalize="none" autoCorrect="off" />
        <button className="searchgo" type="submit">Unlock</button>
      </div>
      {s.token && <div className="note" style={{ color: 'var(--bad)', marginTop: 8 }}>The saved password was not accepted.</div>}
    </form>
  );
}

function hiddenReason(o: Offer) {
  if (o.flags.includes('dupe')) return true;
  if (o.flags.includes('other_product')) return true;
  return false;
}

function applyFilters(r: SearchResult, f: Filters, country: string) {
  let list = r.offers;
  const hidden = list.filter(hiddenReason);
  if (!f.showHidden) list = list.filter((o) => !hiddenReason(o));
  if (f.size !== null) list = list.filter((o) => o.size_ml === f.size);
  if (f.concentration) list = list.filter((o) => o.concentration === f.concentration);
  if (f.inStock) list = list.filter((o) => o.available !== false);
  if (f.shipsToMe) list = list.filter((o) => o.shipping.status !== 'not_shipped');
  if (f.hideSamples && !(r.parsed?.flags ?? []).includes('sample')) list = list.filter((o) => !o.flags.includes('sample'));
  if (f.hideTesters) list = list.filter((o) => !o.flags.includes('tester'));
  const key: Record<Filters['sort'], (o: Offer) => number> = {
    total: (o) => o.total_eur ?? 1e9,
    per_ml: (o) => o.price_per_ml_eur ?? 1e9,
    trust: (o) => -o.trust.score * 1e6 + (o.total_eur ?? 1e5),
    match: (o) => -o.match.score * 1e6 + (o.total_eur ?? 1e5),
  };
  list = [...list].sort((a, b) => key[f.sort](a) - key[f.sort](b));
  void country;
  return { list, hiddenCount: hidden.length };
}

export function SearchScreen() {
  const { result, searching, runSearch, clearSearch, openSheet, status, statusError, statusCode, toast } = useApp();
  const [q, setQ] = useState(result?.query ?? '');
  const [history] = useHistory();
  const [saved, setSaved] = useSavedSearches();
  const [settings] = useSettings();
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [scrolled, setScrolled] = useState(false);
  const lastQuery = useRef<string | null>(null);

  if (result && result.query !== lastQuery.current) {
    lastQuery.current = result.query;
    if (q !== result.query) setQ(result.query);
    const p = result.parsed;
    setFilters({ ...DEFAULT_FILTERS, hideSamples: !(p?.flags ?? []).includes('sample') });
  }

  const submit = () => { if (q.trim().length >= 2) runSearch(q); };
  const isSaved = !!result && saved.some((s) => s.query.toLowerCase() === result.query.toLowerCase());

  if (!result) {
    const recent = history.slice(0, 8);
    return (
      <>
        <NavBar title="" scrolled={scrolled} />
        <div className="scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}>
          <div className="wordmark" style={{ marginTop: 18 }}>Scent Hunter</div>
          <h1 className="largetitle" style={{ fontSize: 32, lineHeight: 1.1, margin: '10px 0 22px' }}>Find any bottle.<br /><span className="muted">Anywhere.</span></h1>
          <SearchField value={q} onChange={setQ} onSubmit={submit} />
          <div className="hint" style={{ margin: '10px 4px 0' }}>Add a size or concentration to match exactly, e.g. “Hiram Green Moon Bloom 50ml EDP”.</div>

          {statusCode === 401 ? <TokenCard /> : statusError && (
            <div className="errorbox"><b>Backend not reachable</b><div className="note" style={{ color: 'inherit' }}>{statusError}</div>
              <div className="note" style={{ color: 'inherit' }}>On free hosting the server may be waking up — wait 30–60 s and reopen the app.</div></div>
          )}

          {recent.length > 0 && (
            <div className="section">
              <div className="sectiontitle">Recent</div>
              <div className="chips">{recent.map((h) => <button key={h.id} className="chip" onClick={() => runSearch(h.query)}>{h.query}</button>)}</div>
            </div>
          )}
          {saved.length > 0 && (
            <div className="section">
              <div className="sectiontitle">Saved searches</div>
              <div className="list">
                {saved.slice(0, 5).map((s) => (
                  <button key={s.id} className="row" onClick={() => runSearch(s.query)}><IStar size={20} filled /><div className="grow ellipsis">{s.query}</div><IChevR size={18} className="faint" /></button>
                ))}
              </div>
            </div>
          )}
          <div className="section">
            <div className="sectiontitle">Where we look</div>
            <div className="card" style={{ padding: 16 }}>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                <IStore size={22} />
                <div className="grow"><b>{status ? status.retailers.total : '…'} independent retailers</b><div className="note">Searched directly in their own catalogues when they expose one: live prices, every size.</div></div>
              </div>
              <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start', marginTop: 14 }}>
                <IGlobe size={22} />
                <div className="grow">
                  <b>Open-web discovery</b>
                  <div className="note">
                    {status ? (status.providers.filter((p) => ['brave', 'searxng', 'serpapi'].includes(p.id) && p.configured).map((p) => p.name).join(', ') || 'Not configured: add a Brave, SearXNG or SerpAPI source on your server to find obscure shops anywhere.') : '…'}
                  </div>
                </div>
              </div>
            </div>
          </div>
          <div className="section">
            <div className="sectiontitle">Try</div>
            <div className="chips">{EXAMPLES.map((e) => <button key={e} className="chip" onClick={() => { setQ(e); runSearch(e); }}>{e}</button>)}</div>
          </div>
        </div>
      </>
    );
  }

  const { list, hiddenCount } = applyFilters(result, filters, settings.country);
  const done = result.sources.filter((s) => s.status !== 'pending').length;
  const total = result.sources.length || 1;
  const searched = result.sources.filter((s) => ['ok', 'no_results'].includes(s.status)).length;
  const withResults = result.sources.filter((s) => s.status === 'ok').length;
  const failed = result.sources.filter((s) => s.status === 'error').length;
  const skipped = result.sources.filter((s) => s.status === 'skipped').length;
  const deliverable = list.find((o) => o.total_eur !== null && o.shipping.status !== 'not_shipped');
  const best = deliverable ?? list.find((o) => o.total_eur !== null);
  const isSnapshot = !result.parsed && result.done && result.sources.length === 0;

  return (
    <>
      <div className={`navbar ${scrolled ? 'scrolled' : ''}`} style={{ flexDirection: 'column', alignItems: 'stretch', gap: 0 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="iconbtn" onClick={() => { clearSearch(); setQ(''); }} aria-label="Close results" style={{ marginLeft: -8 }}><IX size={24} /></button>
          <div style={{ flex: 1, minWidth: 0 }}><SearchField compact value={q} onChange={setQ} onSubmit={submit} /></div>
        </div>
        {!result.done && <div className="progress"><div style={{ width: `${Math.max(6, (done / total) * 100)}%` }} /></div>}
      </div>
      <div className="scroll" onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}>
        <div className="card summary">
          {isSnapshot ? (
            <><div className="kicker">Saved snapshot · {ago(result.checked_at)}</div>
              <div className="note">Prices as they were then — tap refresh for live prices.</div></>
          ) : (
            <>
              <div className="kicker">{result.done ? (result.cached_at ? `Checked ${ago(result.cached_at)}` : 'Live prices') : `Searching… ${done}/${total} sources`}</div>
              {best ? (
                <>
                  <div className="big" style={{ marginTop: 6 }}>{fmtEur(best.total_eur)}{!best.total_is_complete ? <span className="muted" style={{ fontSize: 18, fontWeight: 500 }}> + shipping</span> : null}</div>
                  <div className="muted small" style={{ marginTop: 2 }}>{deliverable ? 'Lowest shown' : 'Lowest found — but the store does not ship to you'} · {flag(best.retailer_country)} {best.retailer_name}{best.size_ml ? ` · ${sizeLabel(best.size_ml)}` : ''}</div>
                </>
              ) : (
                <div style={{ marginTop: 8, fontSize: 17 }}>{result.done ? (result.offers.length ? 'No offers match your filters.' : 'No priced offers found.') : 'Checking retailers…'}</div>
              )}
            </>
          )}
          <button className="statline" style={{ width: '100%', textAlign: 'left' }} onClick={() => openSheet(<SourcesSheet sources={result.sources} leads={result.leads} />)} disabled={isSnapshot}>
            <div><b>{result.offers.length}</b><span>offers</span></div>
            <div><b>{withResults}/{searched}</b><span>stores with match</span></div>
            <div><b>{failed + skipped}</b><span>not searched ›</span></div>
          </button>
        </div>

        <div className="btnrow" style={{ marginTop: 12 }}>
          <button className="chip" onClick={() => {
            if (isSaved) { setSaved((s) => s.filter((x) => x.query.toLowerCase() !== result.query.toLowerCase())); toast('Search removed'); }
            else { setSaved((s) => [{ id: `${Date.now()}`, query: result.query, createdAt: Date.now() / 1000 }, ...s]); toast('Search saved'); }
          }}><IStar size={16} filled={isSaved} /> {isSaved ? 'Saved' : 'Save search'}</button>
          <button className="chip" onClick={() => openSheet(<AlertSheet query={result.query} offer={best} />)}><IBell size={16} /> Alert</button>
          <button className="chip" onClick={() => runSearch(result.query, { refresh: true })} disabled={searching}><IRefresh size={16} /> Refresh</button>
        </div>

        {result.error && <div className="errorbox"><b>Search failed</b><div className="note" style={{ color: 'inherit' }}>{result.error}</div></div>}

        <FilterBar result={result} filters={filters} setFilters={setFilters} />

        {list.length > 0 && (
          <div className="card" style={{ marginTop: 12, overflow: 'hidden' }}>
            {list.map((o) => <OfferCard key={o.id} o={o} onOpen={() => openSheet(<OfferSheet offer={o} query={result.query} />)} />)}
          </div>
        )}
        {!result.done && list.length === 0 && (
          <div style={{ marginTop: 12 }}>{[0, 1, 2].map((i) => <div key={i} className="skeleton" style={{ height: 96, marginBottom: 10 }} />)}</div>
        )}
        {hiddenCount > 0 && (
          <button className="chip" style={{ marginTop: 12 }} onClick={() => setFilters({ ...filters, showHidden: !filters.showHidden })}>
            {filters.showHidden ? 'Hide' : 'Show'} {hiddenCount} “inspired-by” / non-perfume item{hiddenCount > 1 ? 's' : ''}
          </button>
        )}
        {result.done && result.leads.length > 0 && (
          <button className="row card" style={{ marginTop: 12 }} onClick={() => openSheet(<SourcesSheet sources={result.sources} leads={result.leads} />)}>
            <IGlobe size={22} /><div className="grow"><div>{result.leads.length} more store{result.leads.length > 1 ? 's' : ''} found</div><div className="sub">Price not machine-readable — open to check</div></div><IChevR size={18} />
          </button>
        )}
        {result.done && result.offers.length === 0 && !result.error && (
          <div className="empty" style={{ paddingTop: 30 }}>
            <h3>Nothing priced yet</h3>
            <div>{searched} store catalogues were searched without a match. {skipped > 0 && `${skipped} sources were not searched — tap “not searched” to see why.`} Try fewer words (brand + name), or configure web discovery on the server for obscure shops.</div>
          </div>
        )}
        {result.done && result.fx?.as_of && <div className="hint" style={{ textAlign: 'center', marginTop: 18 }}>EUR via {result.fx.source} reference rates of {result.fx.as_of}. Totals marked “+” are incomplete.</div>}
      </div>
    </>
  );
}

function FilterBar({ result, filters: f, setFilters }: { result: SearchResult; filters: Filters; setFilters: (f: Filters) => void }) {
  const sizes = useMemo(() => [...new Set(result.offers.map((o) => o.size_ml).filter((x): x is number => !!x && x > 10))].sort((a, b) => a - b), [result.offers]);
  const concs = useMemo(() => [...new Set(result.offers.map((o) => o.concentration).filter((x): x is string => !!x))], [result.offers]);
  const set = (p: Partial<Filters>) => setFilters({ ...f, ...p });
  const sortLabels: [Filters['sort'], string][] = [['total', 'Lowest total'], ['per_ml', '€ / ml'], ['match', 'Best match'], ['trust', 'Most reliable']];
  return (
    <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <div className="chips">
        {sortLabels.map(([k, l]) => <button key={k} className={`chip ${f.sort === k ? 'on' : ''}`} onClick={() => set({ sort: k })}>{l}</button>)}
      </div>
      {(sizes.length > 1 || concs.length > 1) && (
        <div className="chips">
          {sizes.length > 1 && <button className={`chip ${f.size === null ? 'on' : ''}`} onClick={() => set({ size: null })}>All sizes</button>}
          {sizes.length > 1 && sizes.map((s) => <button key={s} className={`chip ${f.size === s ? 'on' : ''}`} onClick={() => set({ size: f.size === s ? null : s })}>{sizeLabel(s)}</button>)}
          {concs.length > 1 && concs.map((c) => <button key={c} className={`chip ${f.concentration === c ? 'on' : ''}`} onClick={() => set({ concentration: f.concentration === c ? null : c })}>{CONC_SHORT[c] ?? c}</button>)}
        </div>
      )}
      <div className="chips">
        <button className={`chip ${f.inStock ? 'on' : ''}`} onClick={() => set({ inStock: !f.inStock })}>In stock</button>
        <button className={`chip ${f.shipsToMe ? 'on' : ''}`} onClick={() => set({ shipsToMe: !f.shipsToMe })}>Ships to me</button>
        <button className={`chip ${f.hideSamples ? 'on' : ''}`} onClick={() => set({ hideSamples: !f.hideSamples })}>No samples</button>
        <button className={`chip ${f.hideTesters ? 'on' : ''}`} onClick={() => set({ hideTesters: !f.hideTesters })}>No testers</button>
      </div>
    </div>
  );
}
