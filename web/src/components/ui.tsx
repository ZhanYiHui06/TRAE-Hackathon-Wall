import { useEffect, useState, useSyncExternalStore, type ReactNode, type SVGProps } from 'react';
import { Link } from 'react-router-dom';
import { catKey, kwAlt, kwText, useLang, useT } from '../i18n';
import { CATEGORIES, type DrawResult } from '../types';

/* ───────── Icons (inline SVG, 1.6 stroke) ───────── */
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
} as const;
export type IconName = keyof typeof PATHS;
export function Icon({ name, size = 20, ...rest }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...rest}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 70 50" aria-hidden="true">
      {/* the TRAE mark: a pixel frame with a stepped notch and two diamond eyes */}
      <g fill="#32f08c">
        <rect x="0" y="0" width="70" height="9.5" rx="1.5" />
        <rect x="0" y="9.5" width="9.5" height="31" rx="1.5" />
        <rect x="60.5" y="9.5" width="9.5" height="40.5" rx="1.5" />
        <rect x="9.5" y="40.5" width="51" height="9.5" rx="1.5" />
        <path d="M27.5 17.4 35.1 25 27.5 32.6 19.9 25Z" />
        <path d="M47.2 17.4 54.8 25 47.2 32.6 39.6 25Z" />
      </g>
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
  return (
    <Link to={to} className="brand">
      <BrandMark />
      <span className="brand-text">
        <span className="brand-name">{t('brand.name')}</span>
        <span className="brand-sub">{t('brand.sub')}</span>
      </span>
    </Link>
  );
}

export function TopBar({ children, to }: { children?: ReactNode; to?: string }) {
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

/* ───────── Sheet ───────── */
/** `side`: on wide screens (≥1024px) the sheet becomes a right-hand drawer instead of a centred dialog. */
export function Sheet({ title, onClose, children, side }: { title?: ReactNode; onClose: () => void; children: ReactNode; side?: boolean }) {
  const t = useT();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="sheet-backdrop" data-side={side || undefined} onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="sheet" role="dialog" aria-modal="true">
        <div className="sheet-grip" />
        <div className="sheet-head">
          <div className="sheet-title">{title}</div>
          <button type="button" className="sheet-close" onClick={onClose} aria-label={t('common.close')}>
            <Icon name="close" size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* ───────── Toast (tiny external store) ───────── */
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
  // slide out first, then unmount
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
export function Triad({ result, bilingual = true }: { result: DrawResult; bilingual?: boolean }) {
  const t = useT();
  const { lang } = useLang();
  return (
    <div className="triad">
      {CATEGORIES.map((c) => (
        <div className="triad-item" data-cat={c} key={c}>
          <span className="triad-cat">{t(catKey(c))}</span>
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

/** true once the element has been asked to show for `ms` — avoids spinner flashes. */
export function useDelayed(on: boolean, ms = 250) {
  const [v, setV] = useState(false);
  useEffect(() => {
    if (!on) { setV(false); return; }
    const id = window.setTimeout(() => setV(true), ms);
    return () => window.clearTimeout(id);
  }, [on, ms]);
  return v;
}
