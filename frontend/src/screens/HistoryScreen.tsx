import { useApp } from '../lib/app';
import { useHistory } from '../lib/storage';
import { ago, fmtEur } from '../lib/format';
import { Page } from '../components/ui';
import { IClock, ITrash } from '../components/Icons';

export function HistoryScreen() {
  const [history, setHistory] = useHistory();
  const { runSearch, showSnapshot, toast } = useApp();
  return (
    <Page title="History" large right={history.length > 0 ? <button className="back" onClick={() => {
      if (confirm('Clear all search history on this iPhone?')) { setHistory([]); toast('History cleared'); }
    }}>Clear</button> : undefined}>
      {history.length === 0 ? (
        <div className="empty"><IClock size={48} /><h3>No searches yet</h3><div>Your search history stays on this iPhone only.</div></div>
      ) : (
        <div className="list">
          {history.map((h) => (
            <div key={h.id} className="row" style={{ alignItems: 'flex-start' }}>
              <button className="grow" style={{ textAlign: 'left' }} onClick={() => runSearch(h.query)}>
                <div className="ellipsis" style={{ fontWeight: 600 }}>{h.query}</div>
                <div className="sub">{ago(h.at)} · {h.offerCount} offers · {h.sourcesOk}/{h.sourcesChecked} sources answered</div>
                {h.bestTotal !== null && <div className="sub">Best then: <b style={{ color: '#fff' }}>{fmtEur(h.bestTotal)}{h.bestComplete ? '' : '+'}</b> at {h.bestRetailer}</div>}
                <div style={{ display: 'flex', gap: 6, marginTop: 8 }}>
                  <span className="chip" style={{ height: 30 }}>Search again</span>
                  {h.snapshot && h.snapshot.length > 0 && <span className="chip" style={{ height: 30 }} onClick={(e) => { e.stopPropagation(); showSnapshot(h); }}>View snapshot</span>}
                </div>
              </button>
              <button className="iconbtn" aria-label="Delete" onClick={() => setHistory((x) => x.filter((y) => y.id !== h.id))}><ITrash size={20} /></button>
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}
