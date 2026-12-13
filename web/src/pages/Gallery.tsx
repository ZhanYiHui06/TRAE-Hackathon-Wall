import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createT } from '../i18n';
import { Icon, TopBar } from '../components/ui';
import './gallery.css';

// Real event photos live in backup/data/gallery and are only used when the build opts in
// (VITE_REAL_GALLERY=1 plus a server serving /gallery-media). Default: placeholder art.
const DEMO = !import.meta.env.VITE_REAL_GALLERY;
const TOTAL_PHOTOS = DEMO ? 12 : 36;

/** Abstract placeholder art instead of real event photos (privacy of attendees). */
function demoArt(i: number, w: number, h: number): string {
  const hues = [158, 190, 265, 320, 28, 48];
  const a = hues[i % hues.length]; const b = hues[(i + 2) % hues.length];
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 1200 900">`
    + `<rect width="1200" height="900" fill="hsl(${a} 40% 8%)"/>`
    + `<circle cx="${300 + (i * 173) % 600}" cy="${250 + (i * 97) % 400}" r="420" fill="hsl(${a} 80% 55%)" fill-opacity=".55"/>`
    + `<circle cx="${900 - (i * 131) % 600}" cy="${650 - (i * 61) % 400}" r="360" fill="hsl(${b} 85% 60%)" fill-opacity=".45"/>`
    + `<text x="60" y="840" font-family="ui-monospace,Menlo,monospace" font-size="40" fill="#fff" fill-opacity=".75">DEMO PLACEHOLDER · ${String(i + 1).padStart(2, '0')}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

type PhotoItem = {
  index: number;
  tag: string;
  thumb: string;
  full: string;
  filename: string;
};

const PHOTOS: PhotoItem[] = Array.from({ length: TOTAL_PHOTOS }, (_, idx) => {
  const displayTag = String(idx + 1).padStart(2, '0');
  const fileTag = String(idx + 2).padStart(2, '0'); // 01.jpg (staff group photo) excluded
  return {
    index: idx,
    tag: displayTag,
    thumb: DEMO ? demoArt(idx, 600, 450) : `/gallery-media/thumb/${fileTag}.webp`,
    full: DEMO ? demoArt(idx, 2400, 1800) : `/gallery-media/full/${fileTag}.jpg`,
    filename: `TRAE-NTU-Hackathon-2026-${displayTag}.jpg`,
  };
});

const useL = createT({
  zh: {
    eyebrow: 'EVENT ARCHIVE · 2026.11.28',
    title: '活动现场画廊',
    lead: DEMO
      ? '为保护参与者隐私，这里用抽象占位图代替真实现场照片。点击任意图片体验大图浏览。'
      : 'TRAE on Campus @南通大学 · AI Coding Hackathon 现场高清摄影精选，点击任意照片查看大图或保存高清原图。',
    count: '{n} 张照片',
    toShowcase: '作品展廊',
    download: '保存高清图',
    downloadShort: '下载',
    prev: '上一张',
    next: '下一张',
    close: '关闭',
    keys: '← → 切换 · Esc 退出',
    footer: 'TRAE on Campus @南通大学 · DeepLearner Club × TRAE · 感谢每一位到场的 Builder',
  },
  en: {
    eyebrow: 'EVENT ARCHIVE · NOV 28, 2026',
    title: 'Event Photo Gallery',
    lead: DEMO
      ? 'Abstract placeholders stand in for the real event photos to protect attendees\' privacy. Tap any frame to try the lightbox.'
      : 'TRAE on Campus @ Nantong University · AI Coding Hackathon official event highlights. Tap any frame to view full-screen or save in HD.',
    count: '{n} photos',
    toShowcase: 'Showcase',
    download: 'Download HD',
    downloadShort: 'Save',
    prev: 'Previous photo',
    next: 'Next photo',
    close: 'Close',
    keys: '← → browse · Esc close',
    footer: 'TRAE on Campus @ Nantong University · DeepLearner Club × TRAE · Thank you, Builders',
  },
});

export default function Gallery() {
  const t = useL();
  const [active, setActive] = useState<number | null>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const openAt = useCallback((idx: number) => setActive(idx), []);
  const close = useCallback(() => setActive(null), []);
  const step = useCallback((delta: number) => {
    setActive((cur) => (cur === null ? null : ((cur + delta) % TOTAL_PHOTOS + TOTAL_PHOTOS) % TOTAL_PHOTOS));
  }, []);

  // Lock body scroll while lightbox is open
  useEffect(() => {
    if (active === null) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, [active]);

  // Keyboard navigation inside lightbox
  useEffect(() => {
    if (active === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); step(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); step(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, close, step]);

  // Preload adjacent full-res JPGs for instant navigation
  useEffect(() => {
    if (active === null) return;
    const nextIdx = (active + 1) % TOTAL_PHOTOS;
    const prevIdx = (active - 1 + TOTAL_PHOTOS) % TOTAL_PHOTOS;
    for (const i of [nextIdx, prevIdx]) {
      const img = new Image();
      img.decoding = 'async';
      img.src = PHOTOS[i].full;
    }
  }, [active]);

  // Keep active filmstrip thumbnail centered
  useEffect(() => {
    if (active === null || !stripRef.current) return;
    const btn = stripRef.current.querySelector<HTMLButtonElement>(`[data-strip="${active}"]`);
    btn?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
  }, [active]);

  const current = active !== null ? PHOTOS[active] : null;

  return (
    <div className="page gl">
      <TopBar to="/">
        <Link className="btn btn-sm" to="/showcase">
          <Icon name="sparkles" size={14} />
          <span>{t('toShowcase')}</span>
        </Link>
      </TopBar>

      <div className="gl-glow" aria-hidden="true" />

      <main className="gl-main">
        {/* Editorial Header */}
        <header className="gl-head">
          <div className="gl-head-l">
            <div className="eyebrow">{t('eyebrow')}</div>
            <div className="gl-title-row">
              <h1 className="h-xl">{t('title')}</h1>
              <span className="gl-count mono">{t('count', { n: TOTAL_PHOTOS })}</span>
            </div>
            <p className="gl-lead">{t('lead')}</p>
          </div>
          <div className="gl-head-act">
            <Link className="btn" to="/showcase">
              <Icon name="sparkles" size={15} />
              <span>{t('toShowcase')}</span>
            </Link>
          </div>
        </header>

        {/* Photo Gallery Grid (#01..#37) */}
        <section className="gl-grid" aria-label={t('title')}>
          {PHOTOS.map((ph) => (
            <figure className="gl-card" key={ph.tag} onClick={() => openAt(ph.index)}>
              <img
                src={ph.thumb}
                alt={`TRAE on Campus Hackathon #${ph.tag}`}
                loading={ph.index < 6 ? 'eager' : 'lazy'}
                decoding="async"
              />
              <div className="gl-frame-bar">
                <span className="gl-frame-num mono">#{ph.tag}</span>
                <a
                  className="gl-dl"
                  href={ph.full}
                  download={ph.filename}
                  onClick={(e) => e.stopPropagation()}
                  aria-label={`${t('download')} #${ph.tag}`}
                >
                  <Icon name="download" size={13} />
                  <span>{t('downloadShort')}</span>
                </a>
              </div>
            </figure>
          ))}
        </section>

        <footer className="gl-foot">
          <span className="mono">{t('footer')}</span>
        </footer>
      </main>

      {/* Lightbox Viewer */}
      {current && (
        <div
          className="gl-lb"
          role="dialog"
          aria-modal="true"
          aria-label={`Photo ${current.tag} of ${TOTAL_PHOTOS}`}
          onClick={close}
        >
          <header className="gl-lb-top" onClick={(e) => e.stopPropagation()}>
            <div className="gl-lb-pos mono">
              <b>{current.tag}</b>
              <span> / {String(TOTAL_PHOTOS).padStart(2, '0')}</span>
            </div>
            <div className="gl-lb-act">
              <a
                className="btn btn-sm btn-primary"
                href={current.full}
                download={current.filename}
              >
                <Icon name="download" size={14} />
                <span>{t('download')}</span>
              </a>
              <button
                type="button"
                className="icon-btn gl-lb-x"
                onClick={close}
                aria-label={t('close')}
              >
                <Icon name="close" size={18} />
              </button>
            </div>
          </header>

          <div
            className="gl-lb-stage"
            onClick={(e) => e.stopPropagation()}
            onTouchStart={(e) => {
              const tc = e.touches[0];
              swipeStart.current = { x: tc.clientX, y: tc.clientY };
            }}
            onTouchEnd={(e) => {
              const st = swipeStart.current;
              swipeStart.current = null;
              if (!st) return;
              const tc = e.changedTouches[0];
              const dx = tc.clientX - st.x;
              const dy = tc.clientY - st.y;
              if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                step(dx < 0 ? 1 : -1);
              }
            }}
          >
            <button
              type="button"
              className="gl-lb-nav gl-lb-prev"
              onClick={() => step(-1)}
              aria-label={t('prev')}
            >
              <Icon name="chevronLeft" size={24} />
            </button>

            <div className="gl-lb-img-wrap" onClick={close}>
              <img
                key={current.tag}
                className="gl-lb-img"
                src={current.full}
                alt={`TRAE on Campus Hackathon #${current.tag}`}
                onClick={(e) => e.stopPropagation()}
              />
            </div>

            <button
              type="button"
              className="gl-lb-nav gl-lb-next"
              onClick={() => step(1)}
              aria-label={t('next')}
            >
              <Icon name="chevronRight" size={24} />
            </button>
          </div>

          <footer className="gl-lb-foot" onClick={(e) => e.stopPropagation()}>
            <div className="gl-strip" ref={stripRef}>
              {PHOTOS.map((ph) => (
                <button
                  type="button"
                  key={ph.tag}
                  data-strip={ph.index}
                  data-on={ph.index === active || undefined}
                  className="gl-strip-item"
                  onClick={() => openAt(ph.index)}
                  aria-label={`#${ph.tag}`}
                >
                  <img src={ph.thumb} alt="" loading="lazy" decoding="async" />
                </button>
              ))}
            </div>
            <span className="gl-lb-keys mono">{t('keys')}</span>
          </footer>
        </div>
      )}
    </div>
  );
}
