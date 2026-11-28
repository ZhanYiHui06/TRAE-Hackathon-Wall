import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore, type ReactNode, type SVGProps } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { catKey, kwAlt, kwText, useLang, useT } from '../i18n';
import { CATEGORIES, type DrawResult } from '../types';

/* ───────── Icons (inline SVG, crisp 1.65 stroke) ───────── */
const PATHS = {
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14Zm9 16-3.6-3.6',
  close: 'M6 6l12 12M18 6 6 18',
  team: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Zm-6.5 9a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18.5 14.6a6.5 6.5 0 0 1 3 5.4',
  plus: 'M12 5v14M5 12h14',
  minus: 'M5 12h14',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  arrow: 'M5 12h14m-6-6 6 6-6 6',
  back: 'M19 12H5m6 6-6-6 6-6',
  upload: 'M12 16V4m0 0-4.5 4.5M12 4l4.5 4.5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  target: 'M12 3v3m0 12v3M3 12h3m12 0h3M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z',
  replay: 'M4 12a8 8 0 1 0 2.6-5.9M4 4v4.5h4.5',
  edit: 'M4 20h4L19 9l-4-4L4 16v4Zm10-14 4 4',
  trash: 'M5 7h14M10 7V4h4v3m-7 0 1 13h8l1-13',
  star: 'M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8L12 3.5Z',
  sparkles: 'M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6L12 3ZM19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8L19 15ZM5 15l.6 1.6L7.2 17l-1.6.6L5 19.2l-.6-1.6L2.8 17l1.6-.6L5 15Z',
  grid: 'M4 4h6.5v6.5H4zM13.5 4H20v6.5h-6.5zM4 13.5h6.5V20H4zM13.5 13.5H20V20h-6.5z',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 0c2.6 2.3 4.1 5.4 4.1 9s-1.5 6.7-4.1 9m0-18c-2.6 2.3-4.1 5.4-4.1 9s1.5 6.7 4.1 9M3.4 9h17.2M3.4 15h17.2',
  zap: 'M13 2 4 14h7l-1 8 10-12h-7l0-8Z',
  chevronLeft: 'M15 6l-6 6 6 6',
  chevronRight: 'M9 6l6 6-6 6',
  userPlus: 'M15 19v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M8.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7ZM19 8v6M16 11h6',
  external: 'M14 4h6v6M20 4 10 14M18 13v6a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h6',
  captions: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm3 6h4m3 0h3m-10 4h6m3 0h1',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 1 1-6 0V6a3 3 0 0 1 3-3Zm6 9a6 6 0 0 1-12 0m6 6v3m-4 0h8',
  image: 'M4 5h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Zm14 11-4.5-4.5-3.5 3.5-2-2L4 17m5-8a1.5 1.5 0 1 0 0 .01',
  download: 'M12 4v12m0 0-4.5-4.5M12 16l4.5-4.5M4 17v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2',
  play: 'M8 5.5v13l11-6.5-11-6.5Z',
  pause: 'M8 5v14M16 5v14',
} as const;

export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 18, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.65}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function BrandMark({ size = 28, color = '#32f08c' }: { size?: number; color?: string }) {
  return (
    <svg className="brand-mark" width={size} height={Math.round((size * 86) / 119)} viewBox="0 0 119 86" fill="none" aria-hidden="true">
      <path
        fill={color}
        fillRule="evenodd"
        clipRule="evenodd"
        d="M0 0H119V86H17V69H0V0ZM17 17V69H102V17H17ZM46.5 31L58 42.5L46.5 54L35 42.5L46.5 31ZM81.5 31L93 42.5L81.5 54L70 42.5L81.5 31Z"
      />
    </svg>
  );
}

export function LangToggle() {
  const { lang, toggle } = useLang();
  return (
    <button type="button" className="lang-toggle" onClick={toggle}
      aria-label={lang === 'zh' ? 'Switch to English' : '切换到中文'}>
      <span data-on={lang === 'zh'}>中</span>
      <span data-on={lang === 'en'}>EN</span>
    </button>
  );
}

export function Brand({ to = '/' }: { to?: string }) {
  const t = useT();
  const content = (
    <>
      <BrandMark size={30} />
      <span className="brand-name">{t('brand.name')}</span>
    </>
  );
  if (to === '#') return <span className="brand">{content}</span>;
  return <Link to={to} className="brand">{content}</Link>;
}

type TopBarCtxValue = {
  slot: HTMLDivElement | null;
  setTo: (to: string | null) => void;
};
const TopBarCtx = createContext<TopBarCtxValue | null>(null);

function defaultBrandTo(pathname: string) {
  if (pathname.startsWith('/judge/')) return '#';
  if (pathname.startsWith('/admin')) return '/admin';
  if (pathname.startsWith('/showcase')) return '/showcase';
  return '/';
}

export function TopBarHost({ children }: { children: ReactNode }) {
  const t = useT();
  const { pathname } = useLocation();
  const isScreen = pathname.startsWith('/screen/');
  const [slot, setSlot] = useState<HTMLDivElement | null>(null);
  const [overrideTo, setOverrideTo] = useState<string | null>(null);

  useEffect(() => {
    setOverrideTo(null);
  }, [pathname]);

  const ctx = useMemo(() => ({ slot, setTo: setOverrideTo }), [slot]);
  const brandTo = overrideTo ?? defaultBrandTo(pathname);

  return (
    <TopBarCtx.Provider value={ctx}>
      {!isScreen && (
        <header className="topbar">
          <Brand to={brandTo} />
          <div className="topbar-actions">
            <div ref={setSlot} className="topbar-slot" />
            <Link
              to="/gallery"
              className="topbar-interpret"
              data-on={pathname === '/gallery' || undefined}
              title={t('nav.gallery')}
              aria-label={t('nav.gallery')}
            >
              <Icon name="image" size={14} />
              <span>{t('nav.galleryShort')}</span>
            </Link>
            <Link
              to="/interpret"
              className="topbar-interpret"
              data-on={pathname === '/interpret' || undefined}
              title={t('nav.interpret')}
              aria-label={t('nav.interpret')}
            >
              <Icon name="captions" size={14} />
              <span>{t('nav.interpretShort')}</span>
            </Link>
            <LangToggle />
          </div>
        </header>
      )}
      {children}
    </TopBarCtx.Provider>
  );
}

export function TopBar({ children, to }: { children?: ReactNode; to?: string }) {
  const ctx = useContext(TopBarCtx);
  useEffect(() => {
    if (!ctx) return;
    ctx.setTo(to ?? null);
    return () => ctx.setTo(null);
  }, [ctx, to]);

  if (!ctx) {
    return (
      <header className="topbar">
        <Brand to={to} />
        <div className="topbar-actions">
          {children}
          <LangToggle />
        </div>
      </header>
    );
  }
  return children && ctx.slot ? createPortal(children, ctx.slot) : null;
}

/* ───────── Sheet ───────── */
export function Sheet({ title, onClose, children, side, className }: { title?: ReactNode; onClose: () => void; children: ReactNode; side?: boolean; className?: string }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" data-side={side || undefined} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`sheet${className ? ` ${className}` : ''}`} role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        {title !== undefined ? (
          <div className="sheet-head">
            <div className="sheet-title">{title}</div>
            <button type="button" className="sheet-close" onClick={onClose} aria-label={t('common.close')}>
              <Icon name="close" size={18} />
            </button>
          </div>
        ) : (
          <button type="button" className="sheet-close sheet-close-float" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="close" size={18} />
          </button>
        )}
        {children}
      </div>
    </div>
  );
}

/* ───────── Toast ───────── */
type Toast = { id: number; text: string; kind: 'info' | 'error' | 'ok'; out?: boolean };
let toasts: Toast[] = [];
let seq = 0;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
export function toast(text: string, kind: Toast['kind'] = 'info') {
  const id = ++seq;
  toasts = [...toasts.slice(-2), { id, text, kind }];
  emit();
  const life = kind === 'error' ? 4200 : 2600;
  window.setTimeout(() => { toasts = toasts.map((x) => (x.id === id ? { ...x, out: true } : x)); emit(); }, life);
  window.setTimeout(() => { toasts = toasts.filter((x) => x.id !== id); emit(); }, life + 220);
}
export function Toasts() {
  const list = useSyncExternalStore((cb) => { subs.add(cb); return () => subs.delete(cb); }, () => toasts);
  return (
    <div className="toasts" aria-live="polite">
      {list.map((x) => <div key={x.id} className="toast" data-kind={x.kind} data-out={!!x.out}>{x.text}</div>)}
    </div>
  );
}

/* ───────── Keyword triad ───────── */
const CAT_NUM = { scene: '01', action: '02', twist: '03' } as const;
export function Triad({ result, bilingual = true }: { result: DrawResult; bilingual?: boolean }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="triad">
      {CATEGORIES.map((c) => (
        <div className="triad-item" data-cat={c} key={c}>
          <span className="triad-cat">{CAT_NUM[c]} · {t(catKey(c))}</span>
          <span className="triad-main">{kwText(result[c], lang)}</span>
          {bilingual && kwAlt(result[c], lang) && <span className="triad-alt">{kwAlt(result[c], lang)}</span>}
        </div>
      ))}
    </div>
  );
}

export function Loading() {
  return <div className="center-fill"><div className="spinner" /></div>;
}

export function useDelayed(on: boolean, ms = 250) {
  const [v, setV] = useState(false);
  useEffect(() => {
    if (!on) { setV(false); return; }
    const id = window.setTimeout(() => setV(true), ms);
    return () => window.clearTimeout(id);
  }, [on, ms]);
  return v;
}
