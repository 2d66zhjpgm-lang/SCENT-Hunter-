import { AnimatePresence, motion } from 'motion/react';
import { useEffect, useRef, type ReactNode } from 'react';
import { AppProvider, useApp, type Tab } from './lib/app';
import { SheetHost, Toast } from './components/ui';
import { ErrorBoundary } from './components/ErrorBoundary';
import { IBell, IClock, IGear, IHeart, ISearch } from './components/Icons';
import { SearchScreen } from './screens/SearchScreen';
import { SavedScreen } from './screens/SavedScreen';
import { AlertsScreen } from './screens/AlertsScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { SettingsScreen } from './screens/SettingsScreen';

const TABS: { id: Tab; label: string; icon: (on: boolean) => ReactNode; root: () => ReactNode }[] = [
  { id: 'search', label: 'Search', icon: () => <ISearch size={25} strokeWidth={2} />, root: () => <SearchScreen /> },
  { id: 'saved', label: 'Saved', icon: (on) => <IHeart size={25} filled={on} />, root: () => <SavedScreen /> },
  { id: 'alerts', label: 'Alerts', icon: (on) => <IBell size={25} filled={on} />, root: () => <AlertsScreen /> },
  { id: 'history', label: 'History', icon: () => <IClock size={25} />, root: () => <HistoryScreen /> },
  { id: 'settings', label: 'Settings', icon: () => <IGear size={25} />, root: () => <SettingsScreen /> },
];

function EdgeSwipe({ onBack }: { onBack: () => void }) {
  // iOS-style back gesture: swipe right starting at the left screen edge
  const start = useRef<{ x: number; y: number } | null>(null);
  return (
    <div
      style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 22, zIndex: 30 }}
      onTouchStart={(e) => { start.current = { x: e.touches[0].clientX, y: e.touches[0].clientY }; }}
      onTouchEnd={(e) => {
        const s = start.current; start.current = null;
        if (!s) return;
        const dx = e.changedTouches[0].clientX - s.x, dy = Math.abs(e.changedTouches[0].clientY - s.y);
        if (dx > 70 && dy < 60) onBack();
      }}
    />
  );
}

function TabView({ tab }: { tab: (typeof TABS)[number] }) {
  const { stacks, pop, clearSearch } = useApp();
  const stack = stacks[tab.id];
  return (
    <div className="tabview">
      <motion.div className="screen" animate={{ x: stack.length ? '-28%' : 0, opacity: stack.length ? 0.6 : 1 }} transition={{ duration: 0.38, ease: [0.32, 0.72, 0, 1] }}>
        <ErrorBoundary onReset={clearSearch}>{tab.root()}</ErrorBoundary>
      </motion.div>
      <AnimatePresence initial={false}>
        {stack.map((e, i) => (
          <motion.div key={e.key + i} className="screen" style={{ zIndex: 10 + i, boxShadow: '-10px 0 30px rgba(0,0,0,.6)' }}
            initial={{ x: '100%' }} animate={{ x: 0 }} exit={{ x: '100%' }} transition={{ duration: 0.38, ease: [0.32, 0.72, 0, 1] }}>
            <ErrorBoundary onReset={pop}>{e.render()}</ErrorBoundary>
            <EdgeSwipe onBack={pop} />
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Shell() {
  const { tab, setTab, status } = useApp();
  void status;
  useEffect(() => {
    // deep links from notifications: /?tab=alerts
    const t = new URLSearchParams(location.search).get('tab');
    if (t) history.replaceState(null, '', '/');
  }, []);
  return (
    <div className="app">
      {TABS.map((t) => (
        <div key={t.id} style={{ display: tab === t.id ? 'block' : 'none' }} aria-hidden={tab !== t.id}>
          <TabView tab={t} />
        </div>
      ))}
      <nav className="tabbar" role="tablist">
        {TABS.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'active' : ''} onClick={() => setTab(t.id)}>
            {t.icon(tab === t.id)}
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
      <ErrorBoundary><SheetHost /></ErrorBoundary>
      <Toast />
    </div>
  );
}

export default function App() {
  return <AppProvider><Shell /></AppProvider>;
}
