import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, session } from '../api';
import { catKey, createT, kwAlt, kwText, useLang, useT } from '../i18n';
import { throttle, useSSE } from '../sse';
import { CATEGORIES, type ScreenMode, type ShowcaseItem } from '../types';
import { Icon, Loading, Sheet, TopBar } from '../components/ui';
import './showcase.css';

const useL = createT({
  zh: {
    eyebrow: 'SHOWCASE',
    title: '全场作品展示',
    lead: '浏览全部已提交的黑客松作品，点击任意卡片查看详情或体验在线演示。',
    count: '{n} 个作品',
    searchPh: '搜索作品名、队名、成员或关键词…',
    noMatch: '没有找到匹配的作品',
    waitingTitle: '作品展示尚未开启',
    waitingLead: '目前已有 {n} 支队伍提交作品，开发结束后将在此开放浏览。',
    backHub: '选手大厅',
    goCheckin: '签到 / 找回',
    openDemo: '打开演示',
    detail: '查看详情',
    prev: '上一个',
    next: '下一个',
    liveDemo: 'DEMO',
    noDesc: '暂无作品简介',
  },
  en: {
    eyebrow: 'SHOWCASE',
    title: 'Project Showcase',
    lead: 'Explore every submitted build — tap any card for details or launch the live demo.',
    count: '{n} builds',
    searchPh: 'Search title, team, builder, or keyword…',
    noMatch: 'No matching builds found',
    waitingTitle: 'Showcase hasn’t started yet',
    waitingLead: '{n} teams have submitted so far. Check back right after the build sprint.',
    backHub: 'Builder Hub',
    goCheckin: 'Check in',
    openDemo: 'Open Demo',
    detail: 'Details',
    prev: 'Previous',
    next: 'Next',
    liveDemo: 'DEMO',
    noDesc: 'No description provided',
  },
});

const CAT_TAG = { scene: '01', action: '02', twist: '03' } as const;

export default function Showcase() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const nav = useNavigate();
  const hasToken = !!session.token();

  const [items, setItems] = useState<ShowcaseItem[] | null>(null);
  const [submitted, setSubmitted] = useState(0);
  const [open, setOpen] = useState<boolean | null>(null);
  const [q, setQ] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const prevModeRef = useRef<ScreenMode | null>(null);

  const load = useCallback(() => {
    api.state().then((st) => {
      const m = st.settings.screenMode;
      const isOpen = m === 'showcase' || st.settings.showcaseOpen;
      setSubmitted(st.counts.submitted);
      setOpen(isOpen);
      if (prevModeRef.current === 'showcase' && !isOpen) {
        nav(session.token() ? '/universe' : '/checkin', { replace: true });
      }
      prevModeRef.current = m;
    }).catch(() => {});
    api.showcase().then(setItems).catch(() => {});
  }, [nav]);

  const soon = useMemo(() => throttle(load, 900), [load]);
  useEffect(load, [load]);
  useSSE({
    submission: soon,
    teams: soon,
    settings: (s) => {
      const m = s?.screenMode;
      const isOpen = m === 'showcase' || !!s?.showcaseOpen;
      setOpen(isOpen);
      if (prevModeRef.current === 'showcase' && !isOpen) {
        nav(session.token() ? '/universe' : '/checkin', { replace: true });
        return;
      }
      if (m) prevModeRef.current = m;
      if (isOpen) soon();
    },
    reset: load,
    reconnect: load,
  });

  const list = items ?? [];
  const query = q.trim().toLowerCase();
  const filtered = useMemo(() => {
    if (!query) return list;
    return list.filter((it) => {
      const kws = CATEGORIES.flatMap((c) => [it.keywords[c]?.zh ?? '', it.keywords[c]?.en ?? '']);
      return it.title.toLowerCase().includes(query)
        || it.teamName.toLowerCase().includes(query)
        || it.description.toLowerCase().includes(query)
        || it.members.some((m) => m.toLowerCase().includes(query))
        || kws.some((k) => k.toLowerCase().includes(query));
    });
  }, [list, query]);

  const activeIdx = activeId ? filtered.findIndex((x) => x.teamId === activeId) : -1;
  const activeItem = activeIdx >= 0 ? filtered[activeIdx] : null;

  const stepActive = useCallback((delta: number) => {
    if (!filtered.length || activeIdx < 0) return;
    const next = ((activeIdx + delta) % filtered.length + filtered.length) % filtered.length;
    setActiveId(filtered[next].teamId);
  }, [filtered, activeIdx]);

  useEffect(() => {
    if (!activeItem) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowRight') { e.preventDefault(); stepActive(1); }
      else if (e.key === 'ArrowLeft') { e.preventDefault(); stepActive(-1); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeItem, stepActive]);

  const idxById = useMemo(() => new Map(list.map((it, i) => [it.teamId, i + 1])), [list]);

  return (
    <div className="page sw">
      <TopBar to="/showcase">
        <Link className="btn btn-sm" to={hasToken ? '/universe' : '/checkin'}>
          <Icon name={hasToken ? 'globe' : 'userPlus'} size={14} />
          <span>{hasToken ? t('backHub') : t('goCheckin')}</span>
        </Link>
      </TopBar>

      <main className="sw-main">
        {open === null || items === null ? (
          <Loading />
        ) : !open && list.length === 0 ? (
          <section className="sw-wait">
            <div className="eyebrow">{t('eyebrow')}</div>
            <h1 className="h-xl">{t('waitingTitle')}</h1>
            <p className="lead">{t('waitingLead', { n: submitted })}</p>
            <div className="sw-wait-act">
              <Link className="btn btn-primary" to={hasToken ? '/universe' : '/checkin'}>
                {hasToken ? t('backHub') : t('goCheckin')}
              </Link>
            </div>
          </section>
        ) : (
          <>
            <header className="sw-head">
              <div className="sw-head-l">
                <div className="eyebrow">{t('eyebrow')}</div>
                <div className="sw-title-row">
                  <h1 className="h-xl">{t('title')}</h1>
                  <span className="sw-count mono">{t('count', { n: list.length })}</span>
                </div>
                <p className="sw-lead">{t('lead')}</p>
              </div>
              {list.length > 0 && (
                <div className="sw-search">
                  <Icon name="search" size={16} />
                  <input
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                    placeholder={t('searchPh')}
                    enterKeyHint="search"
                    aria-label={t('searchPh')}
                  />
                  {q && (
                    <button type="button" className="sw-search-x" onClick={() => setQ('')} aria-label={tc('common.close')}>
                      <Icon name="close" size={14} />
                    </button>
                  )}
                </div>
              )}
            </header>

            {filtered.length === 0 ? (
              <div className="card sw-empty">
                <p className="muted">{t('noMatch')}</p>
              </div>
            ) : (
              <div className="sw-grid">
                {filtered.map((it) => {
                  const num = idxById.get(it.teamId) ?? 1;
                  return (
                    <article
                      className="sw-card"
                      key={it.teamId}
                      onClick={() => setActiveId(it.teamId)}
                    >
                      <div className="sw-cover">
                        {it.coverUrl && <img src={it.coverUrl} alt={it.title} loading="lazy" decoding="async" />}
                        <span className="sw-idx mono">#{String(num).padStart(2, '0')}</span>
                        {it.demoUrl && <span className="sw-demo-badge mono">{t('liveDemo')}</span>}
                      </div>

                      <div className="sw-body">
                        <div className="sw-team">
                          <strong>{it.teamName}</strong>
                          <span>{it.members.join(' · ')}</span>
                        </div>

                        <h2 className="sw-card-title">{it.title}</h2>
                        <p className="sw-card-desc">{it.description || t('noDesc')}</p>

                        <div className="sw-kws">
                          {CATEGORIES.map((c) => (
                            <span className="sw-kw" data-cat={c} key={c}>
                              <i className="mono">{CAT_TAG[c]}</i>
                              <em>{kwText(it.keywords[c], lang)}</em>
                            </span>
                          ))}
                        </div>

                        <div className="sw-card-foot" onClick={(e) => e.stopPropagation()}>
                          {it.demoUrl ? (
                            <a
                              className="btn btn-sm btn-primary"
                              href={it.demoUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <Icon name="external" size={13} />
                              <span>{t('openDemo')}</span>
                            </a>
                          ) : <span />}
                          <button type="button" className="sw-more" onClick={() => setActiveId(it.teamId)}>
                            <span>{t('detail')}</span>
                            <Icon name="arrow" size={13} />
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </>
        )}
      </main>

      {activeItem && (
        <Sheet
          title={(
            <span className="sw-sheet-head">
              <span className="mono sw-sheet-num">#{String(idxById.get(activeItem.teamId) ?? activeIdx + 1).padStart(2, '0')}</span>
              <span>{activeItem.teamName}</span>
            </span>
          )}
          onClose={() => setActiveId(null)}
          className="sw-sheet"
        >
          <div className="sw-sheet-cover">
            {activeItem.coverUrl && <img src={activeItem.coverUrl} alt={activeItem.title} />}
          </div>

          <h2 className="sw-sheet-title">{activeItem.title}</h2>
          <div className="sw-sheet-members">{activeItem.teamName} · {activeItem.members.join(' · ')}</div>
          <p className="sw-sheet-desc">{activeItem.description || t('noDesc')}</p>

          <div className="sw-sheet-kws">
            {CATEGORIES.map((c) => (
              <div className="sw-sheet-kw" data-cat={c} key={c}>
                <div className="sw-sheet-kw-top">
                  <span className="mono">{CAT_TAG[c]}</span>
                  <em>{tc(catKey(c))}</em>
                </div>
                <b>{kwText(activeItem.keywords[c], lang)}</b>
                {kwAlt(activeItem.keywords[c], lang) && <small>{kwAlt(activeItem.keywords[c], lang)}</small>}
              </div>
            ))}
          </div>

          <div className="sw-sheet-foot">
            {activeItem.demoUrl && (
              <a
                className="btn btn-primary sw-sheet-demo"
                href={activeItem.demoUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <Icon name="external" size={15} />
                <span>{t('openDemo')}</span>
              </a>
            )}
            {filtered.length > 1 && (
              <div className="sw-sheet-nav">
                <button type="button" className="btn btn-sm" onClick={() => stepActive(-1)}>
                  <Icon name="chevronLeft" size={15} />
                  <span>{t('prev')}</span>
                </button>
                <span className="mono sw-sheet-pos">{activeIdx + 1} / {filtered.length}</span>
                <button type="button" className="btn btn-sm" onClick={() => stepActive(1)}>
                  <span>{t('next')}</span>
                  <Icon name="chevronRight" size={15} />
                </button>
              </div>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
