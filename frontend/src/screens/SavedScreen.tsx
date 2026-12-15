import { useState } from 'react';
import { useApp } from '../lib/app';
import { useFavorites, useSavedSearches } from '../lib/storage';
import { ago, flag, fmtEur, sizeLabel } from '../lib/format';
import { Page, Segmented, Thumb } from '../components/ui';
import { IExternal, IHeart, IRefresh, IStar, ITrash } from '../components/Icons';

export function SavedScreen() {
  const [seg, setSeg] = useState<'fav' | 'searches'>('fav');
  const [favs, setFavs] = useFavorites();
  const [saved, setSaved] = useSavedSearches();
  const { runSearch } = useApp();
  return (
    <Page title="Saved" large>
      <Segmented value={seg} onChange={setSeg} options={[['fav', `Favorites (${favs.length})`], ['searches', `Searches (${saved.length})`]]} />
      {seg === 'fav' ? (
        favs.length === 0 ? (
          <div className="empty"><IHeart size={48} /><h3>No favorites yet</h3><div>Tap the heart on any offer to keep it here. Stored only on this iPhone.</div></div>
        ) : (
          <div className="card" style={{ marginTop: 16, overflow: 'hidden' }}>
            {favs.map((f) => (
              <div key={f.id} className="offer" style={{ alignItems: 'flex-start' }}>
                <Thumb src={f.offer.image} size={64} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  {f.offer.brand && <div className="brand ellipsis">{f.offer.brand}</div>}
                  <div className="name">{f.offer.title}</div>
                  <div className="shop">{[f.offer.variant_title || sizeLabel(f.offer.size_ml), f.offer.concentration_label].filter(Boolean).join(' · ')}</div>
                  <div className="shop">{flag(f.offer.retailer_country)} {f.offer.retailer_name}</div>
                  <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                    <a className="chip" href={f.offer.url} target="_blank" rel="noopener noreferrer"><IExternal size={15} /> Store</a>
                    <button className="chip" onClick={() => runSearch(f.query)}><IRefresh size={15} /> Re-check</button>
                    <button className="chip" aria-label="Remove" onClick={() => setFavs((x) => x.filter((y) => y.id !== f.id))}><ITrash size={15} /></button>
                  </div>
                </div>
                <div className="price" style={{ textAlign: 'right' }}>
                  <b style={{ fontSize: 17 }}>{fmtEur(f.offer.total_eur)}{f.offer.total_is_complete ? '' : '+'}</b>
                  <span className="tiny muted">{ago(f.offer.fetched_at)}</span>
                </div>
              </div>
            ))}
          </div>
        )
      ) : saved.length === 0 ? (
        <div className="empty"><IStar size={48} /><h3>No saved searches</h3><div>Save a search from the results screen to re-run it in one tap.</div></div>
      ) : (
        <div className="list" style={{ marginTop: 16 }}>
          {saved.map((s) => (
            <div key={s.id} className="row tap">
              <button className="grow" style={{ textAlign: 'left' }} onClick={() => runSearch(s.query)}>
                <div className="ellipsis">{s.query}</div><div className="sub">Saved {ago(s.createdAt)}</div>
              </button>
              <button className="iconbtn" aria-label="Delete" onClick={() => setSaved((x) => x.filter((y) => y.id !== s.id))}><ITrash size={20} /></button>
            </div>
          ))}
        </div>
      )}
      <div className="hint" style={{ marginTop: 16 }}>Favorite prices are the prices at the moment you saved them. Re-check for live prices.</div>
    </Page>
  );
}
