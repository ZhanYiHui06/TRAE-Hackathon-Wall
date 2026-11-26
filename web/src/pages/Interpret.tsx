import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, session } from '../api';
import { createT, useT } from '../i18n';
import { useSSE } from '../sse';
import type { InterpretDraft, InterpretLine } from '../types';
import { Icon, TopBar } from '../components/ui';
import './interpret.css';

const useL = createT({
  zh: {
    eyebrow: 'LIVE INTERPRETATION',
    title: '现场实时同声传译',
    lead: '主讲人中文发言将实时转写并翻译为英文，每句附带时间戳同步更新。',
    live: '实时同传中',
    standby: '待机中 · 等待主讲人开始',
    pairZhEn: '中文 → English',
    pairEnZh: 'English → 中文',
    pairAutoEn: '自动 → English',
    emptyTitle: '等待现场发言…',
    emptySub: '主讲人开始讲话后，中文原文与英文译文会逐行实时打印在这里。',
    speaking: '正在识别并翻译…',
    jumpLive: '回到最新',
    linesCount: '共 {n} 句',
    smaller: '缩小字号',
    larger: '放大字号',
    back: '返回',
  },
  en: {
    eyebrow: 'LIVE INTERPRETATION',
    title: 'Live Simultaneous Translation',
    lead: 'Chinese stage speech is transcribed and translated into English line by line in real time.',
    live: 'LIVE',
    standby: 'Standby · Waiting for speaker',
    pairZhEn: 'ZH → EN',
    pairEnZh: 'EN → ZH',
    pairAutoEn: 'AUTO → EN',
    emptyTitle: 'Waiting for stage audio…',
    emptySub: 'Original Chinese and English translations will appear here line by line as the speaker talks.',
    speaking: 'Listening & translating…',
    jumpLive: 'Jump to latest',
    linesCount: '{n} lines',
    smaller: 'Smaller text',
    larger: 'Larger text',
    back: 'Back',
  },
});

function fmtTime(ms: number) {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

export default function Interpret() {
  const t = useL();
  const tc = useT();
  const nav = useNavigate();
  const [live, setLive] = useState(false);
  const [sourceLang, setSourceLang] = useState('zh');
  const [targetLang, setTargetLang] = useState('en');
  const [lines, setLines] = useState<InterpretLine[]>([]);
  const [draft, setDraft] = useState<InterpretDraft | null>(null);
  const [fontScale, setFontScale] = useState(1);
  const [pinned, setPinned] = useState(true);
  const pinnedRef = useRef(true);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.interpret().then((st) => {
      setLive(st.live);
      setSourceLang(st.sourceLang);
      setTargetLang(st.targetLang);
      setLines(st.lines);
      setDraft(st.draft);
    }).catch(() => {});
  }, []);

  useEffect(() => { load(); }, [load]);

  useSSE({
    interpret_line: (line) => {
      setDraft(null);
      setLines((prev) => {
        const idx = prev.findIndex((x) => x.id === line.id);
        if (idx >= 0) {
          const next = prev.slice();
          next[idx] = line;
          return next;
        }
        return [...prev.slice(-299), line];
      });
    },
    interpret_draft: ({ draft: d }) => setDraft(d),
    interpret_state: (st) => {
      setLive(st.live);
      setSourceLang(st.sourceLang);
      setTargetLang(st.targetLang);
      if (!st.live) setDraft(null);
    },
    interpret_clear: () => {
      setLines([]);
      setDraft(null);
    },
    reconnect: load,
  });

  // Track whether user is near the bottom so manual reading never gets hijacked
  useEffect(() => {
    const onScroll = () => {
      const gap = document.documentElement.scrollHeight - window.scrollY - window.innerHeight;
      const near = gap < 96;
      pinnedRef.current = near;
      setPinned(near);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    if (!pinnedRef.current) return;
    bottomRef.current?.scrollIntoView({ behavior: lines.length <= 1 ? 'instant' as ScrollBehavior : 'smooth', block: 'end' });
  }, [lines.length, draft?.source, draft?.translation]);

  const jumpToBottom = () => {
    pinnedRef.current = true;
    setPinned(true);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  const goBack = () => {
    if (window.history.length > 1) nav(-1);
    else nav(session.token() ? '/universe' : '/checkin');
  };

  const pairLabel = sourceLang === 'en' && targetLang === 'zh'
    ? t('pairEnZh')
    : sourceLang === 'auto'
      ? t('pairAutoEn')
      : t('pairZhEn');

  return (
    <div className="page it" style={{ '--it-scale': fontScale } as React.CSSProperties}>
      <TopBar to={session.token() ? '/universe' : '/checkin'}>
        <button type="button" className="icon-btn" onClick={goBack} aria-label={tc('common.back')} title={t('back')}>
          <Icon name="back" size={18} />
        </button>
      </TopBar>

      {/* Sticky live status & typography toolbar */}
      <div className="it-bar">
        <div className="it-bar-in">
          <div className="it-status" data-live={live || undefined}>
            <i />
            <strong>{live ? t('live') : t('standby')}</strong>
            <span className="it-pair mono">{pairLabel}</span>
          </div>
          <div className="it-tools">
            {lines.length > 0 && <span className="it-cnt mono">{t('linesCount', { n: lines.length })}</span>}
            <div className="it-zoom" role="group" aria-label="Text size">
              <button type="button" onClick={() => setFontScale((s) => Math.max(0.85, +(s - 0.1).toFixed(2)))} disabled={fontScale <= 0.85} aria-label={t('smaller')}>A-</button>
              <button type="button" onClick={() => setFontScale((s) => Math.min(1.45, +(s + 0.1).toFixed(2)))} disabled={fontScale >= 1.45} aria-label={t('larger')}>A+</button>
            </div>
          </div>
        </div>
      </div>

      <main className="it-wrap">
        <header className="it-head">
          <div className="eyebrow">{t('eyebrow')}</div>
          <h1 className="h-lg">{t('title')}</h1>
          <p className="lead">{t('lead')}</p>
        </header>

        {lines.length === 0 && !draft ? (
          <div className="it-empty">
            <div className="it-empty-dot" data-live={live || undefined} />
            <strong>{t('emptyTitle')}</strong>
            <p>{t('emptySub')}</p>
          </div>
        ) : (
          <ol className="it-feed" aria-live="polite">
            {lines.map((line) => (
              <li className="it-row" key={line.id}>
                <time className="it-time mono" dateTime={new Date(line.createdAt).toISOString()}>
                  {fmtTime(line.createdAt)}
                </time>
                <div className="it-texts">
                  {line.translation && <p className="it-en">{line.translation}</p>}
                  {line.source && <p className="it-zh">{line.source}</p>}
                </div>
              </li>
            ))}

            {draft && (draft.source || draft.translation) && (
              <li className="it-row it-row-draft" key="draft">
                <time className="it-time mono">
                  <span className="it-live-dot" />
                  {fmtTime(draft.createdAt)}
                </time>
                <div className="it-texts">
                  <p className="it-en">
                    {draft.translation || t('speaking')}
                    <span className="it-cursor" aria-hidden="true" />
                  </p>
                  {draft.source && <p className="it-zh">{draft.source}</p>}
                </div>
              </li>
            )}
          </ol>
        )}
        <div ref={bottomRef} className="it-anchor" />
      </main>

      {!pinned && (lines.length > 0 || draft) && (
        <button type="button" className="it-jump" onClick={jumpToBottom}>
          <Icon name="arrow" size={14} style={{ transform: 'rotate(90deg)' }} />
          {t('jumpLive')}
        </button>
      )}
    </div>
  );
}
