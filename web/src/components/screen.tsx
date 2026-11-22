import { useEffect, type ReactNode } from 'react';
import { useLang, useT } from '../i18n';
import { BrandMark, LangToggle } from './ui';
import './screen.css';

/** Shared chrome for the projected pages: brand line, a right slot, discreet language toggle (or press L), F = fullscreen. */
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
          <BrandMark size={44} />
          <div>
            <div className="scr-brand-name">{t('brand.name')}</div>
            <div className="scr-brand-sub">{t('brand.sub')} · {t('brand.host')}</div>
          </div>
        </div>
        <div className="scr-right">{right}</div>
      </header>
      <div className="scr-lang"><LangToggle /></div>
    </div>
  );
}
