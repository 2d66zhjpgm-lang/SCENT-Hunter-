type P = { size?: number; className?: string; strokeWidth?: number };
const S = ({ size = 24, strokeWidth = 1.8, children, className }: P & { children: React.ReactNode }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
    strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{children}</svg>
);
export const ISearch = (p: P) => <S {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></S>;
export const IHeart = ({ filled, ...p }: P & { filled?: boolean }) => <S {...p}><path fill={filled ? 'currentColor' : 'none'} d="M12 20s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.2a4.3 4.3 0 0 1 7.5 2.6C19.5 15.4 12 20 12 20Z" /></S>;
export const IBell = ({ filled, ...p }: P & { filled?: boolean }) => <S {...p}><path fill={filled ? 'currentColor' : 'none'} d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15Z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></S>;
export const IClock = (p: P) => <S {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></S>;
export const IGear = (p: P) => <S {...p}><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></S>;
export const IChevL = (p: P) => <S {...p}><path d="m15 5-7 7 7 7" /></S>;
export const IChevR = (p: P) => <S {...p}><path d="m9 5 7 7-7 7" /></S>;
export const IClose = (p: P) => <S {...p}><path d="M6 6l12 12M18 6 6 18" /></S>;
export const IX = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" fill="currentColor" stroke="none" opacity=".35" /><path d="M9 9l6 6M15 9l-6 6" stroke="#000" /></S>;
export const IStar = ({ filled, ...p }: P & { filled?: boolean }) => <S {...p}><path fill={filled ? 'currentColor' : 'none'} d="m12 3.5 2.6 5.3 5.9.9-4.3 4.1 1 5.8L12 16.8l-5.2 2.8 1-5.8-4.3-4.1 5.9-.9Z" /></S>;
export const IExternal = (p: P) => <S {...p}><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" /></S>;
export const IShare = (p: P) => <S {...p}><path d="M12 15V3M8 7l4-4 4 4M5 12v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7" /></S>;
export const ICheck = (p: P) => <S {...p}><path d="m5 12.5 4.5 4.5L19 7.5" /></S>;
export const IWarn = (p: P) => <S {...p}><path d="M12 4 2.8 19.5h18.4Z" /><path d="M12 10v4M12 17v.01" /></S>;
export const IInfo = (p: P) => <S {...p}><circle cx="12" cy="12" r="8.5" /><path d="M12 11v5M12 8v.01" /></S>;
export const IRefresh = (p: P) => <S {...p}><path d="M20 11a8 8 0 1 0-2.3 5.7M20 5v6h-6" /></S>;
export const IFilter = (p: P) => <S {...p}><path d="M4 6h16M7 12h10M10 18h4" /></S>;
export const ITrash = (p: P) => <S {...p}><path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></S>;
export const IPlus = (p: P) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const IStore = (p: P) => <S {...p}><path d="M4 9.5 5.5 4h13L20 9.5M4 9.5V20h16V9.5M4 9.5h16M9.5 20v-5h5v5" /></S>;
export const IGlobe = (p: P) => <S {...p}><circle cx="12" cy="12" r="8.5" /><path d="M3.5 12h17M12 3.5c2.5 2.6 3.5 5.4 3.5 8.5s-1 5.9-3.5 8.5c-2.5-2.6-3.5-5.4-3.5-8.5s1-5.9 3.5-8.5Z" /></S>;
export const ITruck = (p: P) => <S {...p}><path d="M3 6h11v10H3zM14 9h4l3 3.5V16h-7" /><circle cx="7" cy="17.5" r="1.8" /><circle cx="17.5" cy="17.5" r="1.8" /></S>;
export const IBottle = (p: P) => <S {...p}><rect x="9.5" y="2.5" width="5" height="3" rx=".8" /><path d="M10.5 5.5v2M13.5 5.5v2" /><rect x="6" y="7.5" width="12" height="14" rx="2.5" /><path d="M8 15h8" /></S>;
export const IShield = (p: P) => <S {...p}><path d="M12 3 5 6v5.5c0 4.4 3 7.8 7 9.5 4-1.7 7-5.1 7-9.5V6Z" /></S>;
export const ISpark = (p: P) => <S {...p}><path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" /></S>;
export const IDot = ({ kind }: { kind: 'good' | 'info' | 'warn' | 'bad' }) =>
  kind === 'good' ? <ICheck size={16} strokeWidth={2.4} /> : kind === 'bad' ? <IWarn size={16} strokeWidth={2.2} /> : kind === 'warn' ? <IWarn size={16} /> : <IInfo size={16} />;
