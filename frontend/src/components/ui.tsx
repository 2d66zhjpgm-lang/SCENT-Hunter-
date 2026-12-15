import { AnimatePresence, motion, useDragControls } from 'motion/react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../lib/app';
import { IChevL, IBottle } from './Icons';

export function NavBar({ title, left, right, back, scrolled }: { title?: ReactNode; left?: ReactNode; right?: ReactNode; back?: string | boolean; scrolled?: boolean }) {
  const { pop } = useApp();
  return (
    <div className={`navbar ${scrolled ? 'scrolled' : ''}`}>
      <div className="side">
        {back ? <button className="back" onClick={pop}><IChevL size={26} strokeWidth={2.2} />{typeof back === 'string' ? back : 'Back'}</button> : left}
      </div>
      <div className="title">{title}</div>
      <div className="side right">{right}</div>
    </div>
  );
}

/** A scroll container that tells the nav bar when content is under it */
export function Page({ title, large, back, right, left, children, onScrollEnd }: {
  title: string; large?: boolean; back?: string | boolean; right?: ReactNode; left?: ReactNode; children: ReactNode; onScrollEnd?: () => void;
}) {
  const [scrolled, setScrolled] = useState(false);
  return (
    <>
      <NavBar title={large && !scrolled ? '' : title} back={back} right={right} left={left} scrolled={scrolled} />
      <div className="scroll" onScroll={(e) => {
        const t = e.currentTarget;
        setScrolled(t.scrollTop > (large ? 44 : 2));
        if (onScrollEnd && t.scrollTop + t.clientHeight > t.scrollHeight - 300) onScrollEnd();
      }}>
        {large && <h1 className="largetitle">{title}</h1>}
        {children}
      </div>
    </>
  );
}

export function Sheet({ children, title, right }: { children: ReactNode; title?: ReactNode; right?: ReactNode }) {
  const { closeSheet } = useApp();
  const controls = useDragControls();
  return (
    <>
      <motion.div className="backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={closeSheet} />
      <motion.div
        className="sheet" role="dialog" aria-modal="true"
        initial={{ y: '100%' }} animate={{ y: 0 }} exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 34, stiffness: 340 }}
        drag="y" dragControls={controls} dragListener={false} dragConstraints={{ top: 0, bottom: 0 }} dragElastic={{ top: 0, bottom: 0.7 }}
        onDragEnd={(_, i) => { if (i.offset.y > 120 || i.velocity.y > 600) closeSheet(); }}
      >
        <div onPointerDown={(e) => controls.start(e)} style={{ touchAction: 'none' }}>
          <div className="grab" />
          {(title || right) && <div className="sheethead"><h2>{title}</h2>{right}</div>}
        </div>
        <div className="sheetbody">{children}</div>
      </motion.div>
    </>
  );
}

export function SheetHost() {
  const { sheet } = useApp();
  return <AnimatePresence>{sheet && <div key="sheet">{sheet}</div>}</AnimatePresence>;
}

export function Toast() {
  const { toastMsg } = useApp();
  return (
    <AnimatePresence>
      {toastMsg && (
        <motion.div className="toast" initial={{ opacity: 0, y: 20, x: '-50%' }} animate={{ opacity: 1, y: 0, x: '-50%' }} exit={{ opacity: 0, y: 20, x: '-50%' }}>
          {toastMsg}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export const Toggle = ({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label?: string }) => (
  <button role="switch" aria-checked={on} aria-label={label} className={`toggle ${on ? 'on' : ''}`} onClick={() => onChange(!on)} />
);

export function Thumb({ src, size = 72 }: { src: string | null | undefined; size?: number }) {
  const [err, setErr] = useState(false);
  if (!src || err) return <div className="thumb ph" style={{ width: size, height: size }}><IBottle size={size * 0.4} /></div>;
  return <div className="thumb" style={{ width: size, height: size }}><img src={src} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setErr(true)} /></div>;
}

export const TrustDots = ({ level }: { level: 'high' | 'medium' | 'low' }) => {
  const n = level === 'high' ? 3 : level === 'medium' ? 2 : 1;
  return <span className={`trustdots ${level}`} aria-label={`Reliability ${level}`}>{[0, 1, 2].map((i) => <i key={i} className={i < n ? 'on' : ''} />)}</span>;
};

export function Segmented<T extends string>({ value, options, onChange }: { value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return <div className="segmented">{options.map(([v, l]) => <button key={v} className={v === value ? 'on' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}

export function Spark({ values, w = 120, h = 34 }: { values: (number | null)[]; w?: number; h?: number }) {
  const v = values.filter((x): x is number => x !== null);
  if (v.length < 2) return null;
  const min = Math.min(...v), max = Math.max(...v), span = max - min || 1;
  const pts = v.map((x, i) => `${(i / (v.length - 1)) * w},${h - 3 - ((x - min) / span) * (h - 6)}`).join(' ');
  return <svg className="spark" width={w} height={h}><polyline points={pts} fill="none" stroke="#fff" strokeWidth="1.6" strokeLinejoin="round" /></svg>;
}

export function useAutoFocus<T extends HTMLElement>(when = true) {
  const ref = useRef<T>(null);
  useEffect(() => { if (when) setTimeout(() => ref.current?.focus(), 350); }, [when]);
  return ref;
}
