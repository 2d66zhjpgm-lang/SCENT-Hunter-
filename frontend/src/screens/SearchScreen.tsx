import { useMemo, useRef, useState } from 'react';
import type { Filters, Offer, SearchResult } from '../types';
import { useApp } from '../lib/app';
import { useHistory, useSavedSearches, useSettings } from '../lib/storage';
import { CONC_SHORT, ago, flag, fmtEur, sizeLabel } from '../lib/format';
import { NavBar } from '../components/ui';
import { OfferCard, OfferSheet, SourcesSheet } from '../components/Offer';
import { AlertSheet } from '../components/AlertSheet';
import { IBell, IBottle, IChevR, IClock, IGlobe, IRefresh, ISearch, ISpark, IStar, IStore, IX } from '../components/Icons';
import { didYouMean, norm, suggest } from '../lib/smart';

const DEFAULT_FILTERS: Filters = { sort: 'total', size: null, concentration: null, inStock: false, shipsToMe: false, hideSamples: true, hideTesters: false, showHidden: false, maxTotal: null };
const EXAMPLES = ['Ormonde Jayne Ta’if 50ml extracto', 'MFK Baccarat Rouge 540 menos de 250€', 'Areej Le Doré Russian Oud', 'Hiram Green Moon Bloom 50ml sin tester', 'Papillon Salome en stock'];

function SearchField({ value, onChange, onSubmit, compact, autoFocus }: { value: string; onChange: (v: string) => void; onSubmit: (q?: string) => void; compact?: boolean; autoFocus?: boolean }) {
  const ref = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const [typed, setTyped] = useState(false);
  const [history] = useHistory();
  const [saved] = useSavedSearches();
  const sugg = useMemo(() => (focused && typed ? suggest(value, history.map((h) => h.query), saved.map((x) => x.query)) : []),
    [focused, typed, value, history, saved]);
  const pick = (t: string) => { onChange(t); setTyped(false); ref.current?.blur(); onSubmit(t); };
  return (
    <div style={{ position: 'relative' }}>
      <form className={`searchbox ${compact ? 'compact' : ''}`} onSubmit={(e) => { e.preventDefault(); setTyped(false); ref.current?.blur(); onSubmit(); }} role="search">
        <ISearch size={compact ? 20 : 24} />
        <input ref={ref} value={value} onChange={(e) => { onChange(e.target.value); setTyped(true); }} placeholder="Perfume, size, budget…" enterKeyHint="search"
          autoCapitalize="words" autoCorrect="off" spellCheck={false} autoFocus={autoFocus} aria-label="Search perfumes"
          onFocus={() => setFocused(true)} onBlur={() => setTimeout(() => setFocused(false), 150)} />
        {value && <button type="button" className="clearbtn" onClick={() => { onChange(''); ref.current?.focus(); }} aria-label="Clear"><IX size={20} /></button>}
        <button className="searchgo" type="submit">Search</button>
      </form>
      {sugg.length > 0 && (
        <div className="suggest" role="listbox">
          {sugg.map((x) => (
            <button key={x.kind + x.text} role="option" className="row" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(x.text)}>
              <span className="faint" style={{ width: 22, display: 'grid', placeItems: 'center' }}>
                {x.kind === 'history' ? <IClock size={18} /> : x.kind === 'saved' ? <IStar size={18} filled /> : x.kind === 'fix' ? <ISpark size={18} /> : x.kind === 'brand' ? <IStore size={18} /> : <IBottle size={18} />}
              </span>
              <div className="grow ellipsis">{x.label && <span className="muted">{x.label}: </span>}<b style={{ fontWeight: x.kind === 'fix' ? 650 : 450 }}>{x.text}</b></div>
              <span className="tiny faint">{x.kind === 'brand' ? 'brand' : x.kind === 'product' ? 'seen before' : ''}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const INTENT_LABEL: Record<string, string> = { exclude_testers: 'No testers', in_stock: 'In stock', ships_to_me: 'Ships to me', exclude_samples: 'Full bottles' };

/** Shows how the query was understood; each chip can be removed. */
function Understood({ result, filters: f, setFilters }: { result: SearchResult; filters: Filters; setFilters: (f: Filters) => void }) {
  const p = result.parsed;
  if (!p) return null;
  const chips: { label: string; off?: () => void }[] = [];
  if (p.name) chips.push({ label: `“${p.name}”` });
  Object.entries(p.aliases ?? {}).forEach(([a, full]) => chips.push({ label: `${a.toUpperCase()} = ${full}` }));
  if (f.size !== null) chips.push({ label: sizeLabel(f.size)!, off: () => setFilters({ ...f, size: null }) });
  if (f.concentration) chips.push({ label: CONC_SHORT[f.concentration] ?? f.concentration, off: () => setFilters({ ...f, concentration: null }) });
  if (f.maxTotal !== null) chips.push({ label: `≤ ${fmtEur(f.maxTotal, true)} total`, off: () => setFilters({ ...f, maxTotal: null }) });
  (p.intents ?? []).forEach((i) => {
    const key = ({ exclude_testers: 'hideTesters', in_stock: 'inStock', ships_to_me: 'shipsToMe', exclude_samples: 'hideSamples' } as const)[i as 'in_stock'];
    if (key && f[key]) chips.push({ label: INTENT_LABEL[i], off: () => setFilters({ ...f, [key]: false }) });
  });
  if (chips.length < 2) return null;
  return (
    <div style={{ marginTop: 14 }}>
      <div className="tiny muted" style={{ textTransform: 'uppercase', letterSpacing: '.08em', margin: '0 4px 8px' }}><ISpark size={13} /> Understood as</div>
      <div className="chips">
        {chips.map((c) => (
          <button key={c.label} className={`chip ${c.off ? 'on' : ''}`} onClick={c.off} disabled={!c.off}>{c.label}{c.off && <IX size={16} />}</button>
        ))}
      </div>
    </div>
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
  if (f.maxTotal !== null) list = list.filter((o) => o.total_eur !== null && o.total_eur <= f.maxTotal!);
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
  const lastParsed = useRef<unknown>(null);

  if (result && result.query !== lastQuery.current) {
    lastQuery.current = result.query;
    if (q !== result.query) setQ(result.query);
    setFilters(DEFAULT_FILTERS);
  }
  if (result?.parsed && result.parsed !== lastParsed.current) {
    // apply what the smart search understood (budget, size, concentration, preferences) as removable filters
    lastParsed.current = result.parsed;
    const p = result.parsed, it = p.intents ?? [];
    setFilters({
      ...DEFAULT_FILTERS,
      size: p.size_ml ?? null,
      concentration: p.concentration ?? null,
      maxTotal: p.budget_eur ?? null,
      inStock: it.includes('in_stock'),
      shipsToMe: it.includes('ships_to_me'),
      hideTesters: it.includes('exclude_testers'),
      hideSamples: !(p.flags ?? []).includes('sample'),
    });
  }

  const submit = (text?: string) => { const t = (text ?? q).trim(); if (t.length >= 2) runSearch(t); };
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
          <div className="hint" style={{ margin: '10px 4px 0' }}>Write it like you’d say it, in Spanish or English: “Ta’if extracto 50 ml menos de 200€ sin tester”. Typos and abbreviations (MFK, PDM…) are understood.</div>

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

        <Understood result={result} filters={filters} setFilters={setFilters} />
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
        {result.done && list.length === 0 && result.offers.length > 0 && (
          <div className="card" style={{ padding: 16, marginTop: 12 }}>
            <b>{result.offers.length} offers found, none match your filters</b>
            <div className="note">Remove a chip above (size, budget…) or reset all filters.</div>
            <button className="chip on" style={{ marginTop: 10 }} onClick={() => setFilters({ ...DEFAULT_FILTERS, hideSamples: false })}>Show all {result.offers.length} offers</button>
          </div>
        )}
        {result.done && result.offers.length === 0 && !result.error && <NoResultHelp result={result} onSearch={(t) => { setQ(t); runSearch(t); }} />}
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

function NoResultHelp({ result, onSearch }: { result: SearchResult; onSearch: (q: string) => void }) {
  const p = result.parsed;
  const ideas: string[] = [];
  const fix = didYouMean(result.query);
  if (fix) ideas.push(fix);
  if (p?.name) {
    if (p.name !== norm(result.query)) ideas.push(p.name); // without size / budget / preferences
    const words = p.name.split(' ');
    if (words.length > 2) ideas.push(words.slice(-2).join(' ')); // just the perfume name, without brand
  }
  suggest(p?.name || result.query, [], []).filter((s) => s.kind !== 'fix').slice(0, 3).forEach((s) => ideas.push(s.text));
  const uniq = [...new Set(ideas.map((i) => i.trim()))].filter((i) => i && norm(i) !== norm(result.query)).slice(0, 5);
  if (!uniq.length) return null;
  return (
    <div className="section">
      <div className="sectiontitle"><span><ISpark size={13} /> Try instead</span></div>
      <div className="chips">{uniq.map((i) => <button key={i} className="chip" onClick={() => onSearch(i)}>{i}</button>)}</div>
    </div>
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
