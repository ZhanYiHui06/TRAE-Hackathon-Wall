import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { createT } from '../i18n';
import { Icon, TopBar } from '../components/ui';
import './gallery.css';

const TOTAL_PHOTOS = 37;
const SLIDE_MS = 4500;

type PhotoItem = {
  index: number;
  tag: string;
  thumb: string;
  full: string;
  filename: string;
};

const PHOTOS: PhotoItem[] = Array.from({ length: TOTAL_PHOTOS }, (_, idx) => {
  const n = idx + 1;
  const tag = String(n).padStart(2, '0');
  return {
    index: idx,
    tag,
    thumb: `/gallery-media/thumb/${tag}.webp`,
    full: `/gallery-media/full/${tag}.jpg`,
    filename: `TRAE-NTU-Hackathon-2026-${tag}.jpg`,
  };
});

const useL = createT({
  zh: {
    eyebrow: 'EVENT ARCHIVE · 2026.11.28',
    title: '活动现场影像志',
    lead: 'TRAE on Campus @南通大学 · AI Coding Hackathon 现场高清摄影精选（双水印纪念版），点击任意照片可全屏欣赏或保存高清原图。',
    count: '{n} 帧定格',
    slideshow: '幻灯片放映',
    toShowcase: '作品展廊',
    featuredTag: 'FEATURED · 01',
    download: '保存高清图',
    downloadShort: '下载',
    play: '自动放映',
    pause: '暂停放映',
    prev: '上一张',
    next: '下一张',
    close: '关闭',
    keys: '← → 切换 · Space 放映/暂停 · Esc 退出',
    footer: 'TRAE on Campus @南通大学 · DeepLearner Club × TRAE · 感谢每一位到场的 Builder',
  },
  en: {
    eyebrow: 'EVENT ARCHIVE · NOV 28, 2026',
    title: 'Event Photo Gallery',
    lead: 'TRAE on Campus @ Nantong University · AI Coding Hackathon official event highlights. Tap any frame to view full-screen or save in HD.',
    count: '{n} frames',
    slideshow: 'Slideshow',
    toShowcase: 'Showcase',
    featuredTag: 'FEATURED · 01',
    download: 'Download HD',
    downloadShort: 'Save',
    play: 'Play',
    pause: 'Pause',
    prev: 'Previous photo',
    next: 'Next photo',
    close: 'Close',
    keys: '← → browse · Space play/pause · Esc close',
    footer: 'TRAE on Campus @ Nantong University · DeepLearner Club × TRAE · Thank you, Builders',
  },
});

export default function Gallery() {
  const t = useL();
  const [active, setActive] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const stripRef = useRef<HTMLDivElement>(null);
  const swipeStart = useRef<{ x: number; y: number } | null>(null);

  const openAt = useCallback((idx: number, autoPlay = false) => {
    setActive(idx);
    setPlaying(autoPlay);
  }, []);

  const close = useCallback(() => {
    setActive(null);
    setPlaying(false);
  }, []);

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

  // Keyboard shortcuts inside lightbox
  useEffect(() => {
    if (active === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape') { e.preventDefault(); close(); }
      else if (e.key === 'ArrowRight' || e.key === 'PageDown') { e.preventDefault(); setPlaying(false); step(1); }
      else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); setPlaying(false); step(-1); }
      else if (e.key === ' ') { e.preventDefault(); setPlaying((p) => !p); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, close, step]);

  // Slideshow timer
  useEffect(() => {
    if (active === null || !playing) return;
    const id = window.setInterval(() => step(1), SLIDE_MS);
    return () => window.clearInterval(id);
  }, [active, playing, step]);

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

  const leadPhoto = PHOTOS[0];
  const gridPhotos = useMemo(() => PHOTOS.slice(1), []);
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
            <button type="button" className="btn btn-primary" onClick={() => openAt(0, true)}>
              <Icon name="play" size={15} />
              <span>{t('slideshow')}</span>
            </button>
            <Link className="btn" to="/showcase">
              <Icon name="sparkles" size={15} />
              <span>{t('toShowcase')}</span>
            </Link>
          </div>
        </header>

        {/* Lead Featured Frame (#01) — full-width uncropped 4:3 */}
        <section className="gl-hero-wrap" aria-label={t('featuredTag')}>
          <figure className="gl-hero" onClick={() => openAt(leadPhoto.index)}>
            <img
              src={leadPhoto.full}
              alt={`TRAE on Campus Hackathon #${leadPhoto.tag}`}
              loading="eager"
              decoding="async"
            />
            <div className="gl-frame-bar">
              <span className="gl-frame-num mono">{t('featuredTag')}</span>
              <a
                className="gl-dl"
                href={leadPhoto.full}
                download={leadPhoto.filename}
                onClick={(e) => e.stopPropagation()}
                aria-label={t('download')}
              >
                <Icon name="download" size={14} />
                <span>{t('download')}</span>
              </a>
            </div>
          </figure>
        </section>

        {/* Contact-Sheet Grid (#02..#37 = exact 36 frames: 12×3 desktop / 18×2 tablet) */}
        <section className="gl-grid" aria-label={t('title')}>
          {gridPhotos.map((ph) => (
            <figure className="gl-card" key={ph.tag} onClick={() => openAt(ph.index)}>
              <img
                src={ph.thumb}
                alt={`TRAE on Campus Hackathon #${ph.tag}`}
                loading="lazy"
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

      {/* Cinema Lightbox */}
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
              <button
                type="button"
                className="btn btn-sm"
                data-on={playing || undefined}
                onClick={() => setPlaying((p) => !p)}
              >
                <Icon name={playing ? 'pause' : 'play'} size={14} />
                <span>{playing ? t('pause') : t('play')}</span>
              </button>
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
                setPlaying(false);
                step(dx < 0 ? 1 : -1);
              }
            }}
          >
            <button
              type="button"
              className="gl-lb-nav gl-lb-prev"
              onClick={() => { setPlaying(false); step(-1); }}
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
              onClick={() => { setPlaying(false); step(1); }}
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
                  onClick={() => { setPlaying(false); openAt(ph.index, false); }}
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
