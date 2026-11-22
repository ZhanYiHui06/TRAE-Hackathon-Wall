import { useEffect, type ReactNode } from 'react';
import { useLang, useT } from '../i18n';
import { BrandMark, LangToggle } from './ui';
import './screen.css';

/** Shared keynote projection chrome: TRAE brand lockup, live pulse badge, right KPI slot, F = fullscreen, L = language. */
export function ScreenFrame({ right, children, className = '' }: { right?: ReactNode; children: ReactNode; className?: string }) {
  const t = useT();
  const { toggle } = useLang();
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'l' || e.key === 'L') toggle();
      if (e.key === 'f' || e.key === 'F') {
        if (document.fullscreenElement) document.exitFullscreen?.();
        else document.documentElement.requestFullscreen?.().catch(() => {});
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggle]);
  return (
    <div className={`scr ${className}`}>
      {children}
      <header className="scr-top">
        <div className="scr-brand">
          <div className="scr-mark-box"><BrandMark size={38} /></div>
          <div className="scr-brand-txt">
            <div className="scr-brand-row">
              <span className="scr-brand-name">{t('brand.name')}</span>
              <span className="scr-live"><i />LIVE</span>
            </div>
            <div className="scr-brand-sub">{t('brand.sub')} · {t('brand.host')}</div>
          </div>
        </div>
        <div className="scr-right">{right}</div>
      </header>
      <div className="scr-lang"><LangToggle /></div>
    </div>
  );
}
