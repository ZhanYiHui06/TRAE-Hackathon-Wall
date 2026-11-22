import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { catKey, createT, errText, kwAlt, kwText, useLang, useT } from '../i18n';
import { useMeLive } from '../live';
import { CATEGORIES, type Submission } from '../types';
import { Icon, Loading, TopBar, Triad, toast } from '../components/ui';
import './submit.css';

const useL = createT({
  zh: {
    eyebrow: '提交作品',
    title: '把作品交给舞台',
    lead: '截止前可以反复修改，以最后一次提交为准。',
    noTeam: '还没有队伍。先回到宇宙组队并抽题。',
    notDrawn: '需要先完成抽题，才能提交作品。',
    toUniverse: '回到选手宇宙', toDraw: '去抽题',
    closed: '作品提交通道暂未开放，或已经截止。',
    topic: '你们的题目',
    fTitle: '作品名', fTitlePh: '一句话就能记住的名字',
    fDesc: '作品简介', fDescPh: '它为谁解决什么问题？三枚关键词分别体现在哪里？',
    fDemo: '演示链接', fDemoPh: 'https://', fDemoHint: '选填',
    fCover: '封面截图', fCoverHint: '建议横图，将自动压缩',
    pick: '选择一张截图', change: '更换图片', remove: '撤销更换', clear: '移除', dropHint: '或把图片拖到这里',
    compressing: '正在压缩图片…',
    compressed: '已压缩 · {w}×{h} · {size}',
    uploading: '上传中 {p}%',
    submit: '提交作品', update: '更新作品',
    done: '已提交。评委与大屏会看到最新版本。',
    updatedAt: '上次提交 {time}',
    needCover: '请先选择封面截图',
    badUrl: '演示链接需要以 http:// 或 https:// 开头',
    badImage: '这张图片无法读取，换一张试试',
    readOnly: '只有队长 {name} 可以提交和修改，这里是只读视图。',
    nothingYet: '队长还没有提交作品。',
    openDemo: '打开演示',
  },
  en: {
    eyebrow: 'Submit',
    title: 'Hand your work to the stage',
    lead: 'You can update it until the deadline — the latest version counts.',
    noTeam: 'No team yet. Head back to the universe to team up and draw.',
    notDrawn: 'Draw your topic first, then submit.',
    toUniverse: 'Back to the universe', toDraw: 'Go to the draw',
    closed: 'Submissions are not open right now.',
    topic: 'Your topic',
    fTitle: 'Title', fTitlePh: 'A name people remember',
    fDesc: 'Description', fDescPh: 'Who is it for, what does it solve, and where do the three keywords show up?',
    fDemo: 'Demo link', fDemoPh: 'https://', fDemoHint: 'Optional',
    fCover: 'Cover screenshot', fCoverHint: 'Landscape works best — compressed automatically',
    pick: 'Choose a screenshot', change: 'Replace image', remove: 'Undo replace', clear: 'Remove', dropHint: 'or drop an image here',
    compressing: 'Compressing…',
    compressed: 'Compressed · {w}×{h} · {size}',
    uploading: 'Uploading {p}%',
    submit: 'Submit work', update: 'Update work',
    done: 'Submitted. Judges and the big screen now see the latest version.',
    updatedAt: 'Last submitted {time}',
    needCover: 'Please choose a cover screenshot first',
    badUrl: 'The demo link must start with http:// or https://',
    badImage: 'That image could not be read — try another',
    readOnly: 'Only captain {name} can submit and edit. This view is read-only.',
    nothingYet: 'Your captain has not submitted yet.',
    openDemo: 'Open demo',
  },
});

const MAX_SIDE = 1600;
const QUALITY = 0.82;

type Compressed = { blob: Blob; w: number; h: number; ext: string };

function toBlob(c: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((res) => c.toBlob(res, type, QUALITY));
}

/** canvas → webp (jpeg fallback), longest side 1600 */
async function compressImage(file: File): Promise<Compressed> {
  let src: ImageBitmap | HTMLImageElement;
  let sw: number, sh: number;
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' } as ImageBitmapOptions);
    src = bmp; sw = bmp.width; sh = bmp.height;
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.decoding = 'async';
      img.src = url;
      await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error('decode')); });
      src = img; sw = img.naturalWidth; sh = img.naturalHeight;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  if (!sw || !sh) throw new Error('decode');
  const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
  const w = Math.max(1, Math.round(sw * k)), h = Math.max(1, Math.round(sh * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0b1022'; // flatten transparency (jpeg fallback has no alpha)
  g.fillRect(0, 0, w, h);
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, w, h);
  if ('close' in src) src.close();
  let blob = await toBlob(c, 'image/webp');
  let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') { blob = await toBlob(c, 'image/jpeg'); ext = 'jpg'; }
  if (!blob) throw new Error('encode');
  return { blob, w, h, ext };
}

const fmtSize = (n: number) => (n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

export default function Submit() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const { me, settings, setMe } = useMeLive();
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [demo, setDemo] = useState('');
  const [cover, setCover] = useState<Compressed | null>(null);
  const [preview, setPreview] = useState('');
  const [compressing, setCompressing] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [err, setErr] = useState('');
  const [errSeq, setErrSeq] = useState(0);
  const [justSaved, setJustSaved] = useState(false);
  const [dragging, setDragging] = useState(false);
  const seeded = useRef(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const sub: Submission | null = me?.team?.submission ?? null;
  useEffect(() => {
    if (!me || seeded.current) return;
    seeded.current = true;
    if (sub) { setTitle(sub.title); setDesc(sub.description); setDemo(sub.demoUrl); }
  }, [me, sub]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  if (!me) return <div className="page"><TopBar to="/universe" /><Loading /></div>;
  const team = me.team;
  const isCaptain = team?.captainId === me.participant.id;
  const captain = team?.members.find((m) => m.isCaptain);
  const open = settings?.submissionOpen ?? true;

  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (f) takeFile(f);
  };
  const takeFile = async (f: File) => {
    if (compressing || progress !== null) return;
    setErr('');
    setCompressing(true);
    try {
      if (!/^image\//.test(f.type)) throw new Error('type');
      const c = await compressImage(f);
      setCover(c);
      setPreview(URL.createObjectURL(c.blob));
    } catch {
      setErr(t('badImage'));
      setErrSeq((n) => n + 1);
    } finally {
      setCompressing(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (progress !== null) return;
    setErr('');
    setJustSaved(false);
    const url = demo.trim();
    if (url && !/^https?:\/\/\S+$/i.test(url)) { setErr(t('badUrl')); setErrSeq((n) => n + 1); return; }
    if (!cover && !sub?.coverUrl) { setErr(t('needCover')); setErrSeq((n) => n + 1); return; }
    const form = new FormData();
    form.append('title', title.trim());
    form.append('description', desc.trim());
    form.append('demoUrl', url);
    if (cover) form.append('cover', cover.blob, `cover.${cover.ext}`); // file part last
    setProgress(0);
    try {
      const saved = await api.submit(form, (r) => setProgress(Math.round(r * 100)));
      setMe((m) => (m && m.team ? { ...m, team: { ...m.team, submission: saved, hasSubmission: true } } : m));
      setCover(null);
      setPreview('');
      setJustSaved(true);
      toast(t('done'), 'ok');
    } catch (e2) {
      setErr(errText(e2, lang));
      setErrSeq((n) => n + 1);
    } finally {
      setProgress(null);
    }
  };

  // `wide`: on desktop (≥1024px) the page becomes a two-column, one-screen layout (see submit.css);
  // on phones the DOM order and look are exactly the single column it always was.
  const shell = (body: React.ReactNode, wide?: 'edit' | 'view') => (
    <div className="page">
      <TopBar to="/universe">
        <Link to="/universe" className="icon-btn" aria-label={tc('nav.universe')} title={tc('nav.universe')}><Icon name="back" size={18} /></Link>
      </TopBar>
      <main className={wide ? 'wrap sb-layout' : 'wrap'} data-mode={wide}>
        <div className="sb-head">
          <div className="eyebrow">{t('eyebrow')}</div>
          <h1 className="h-xl">{t('title')}</h1>
          {team && <p className="sb-team">{team.name}<span> · {team.members.map((m) => m.name).join(' & ')}</span></p>}
        </div>
        {body}
      </main>
    </div>
  );

  if (!team) return shell(<div className="card sb-empty"><p className="lead">{t('noTeam')}</p><Link className="btn btn-primary btn-block" to="/universe">{t('toUniverse')}</Link></div>);
  if (!team.keywords) return shell(<div className="card sb-empty"><p className="lead">{t('notDrawn')}</p><Link className="btn btn-primary btn-block" to="/draw">{t('toDraw')}</Link></div>);

  const kws = team.keywords;
  const topic = (
    <>
      <details className="sb-topic" open={!sub}>
        <summary>{t('topic')}</summary>
        <Triad result={kws} />
      </details>
      {/* desktop: the same three keywords as a compact strip */}
      <div className="sb-kw" aria-label={t('topic')}>
        {CATEGORIES.map((c) => (
          <div className="sb-kw-item" data-cat={c} key={c}>
            <span className="sb-kw-cat">{tc(catKey(c))}</span>
            <strong>{kwText(kws[c], lang)}</strong>
            {kwAlt(kws[c], lang) && <span className="sb-kw-alt">{kwAlt(kws[c], lang)}</span>}
          </div>
        ))}
      </div>
    </>
  );

  if (!isCaptain || !open) {
    return shell(
      <>
        <div className="sb-notes">
          {!open && <p className="notice notice-warm sb-gap">{t('closed')}</p>}
          {!isCaptain && <p className="notice sb-gap">{t('readOnly', { name: captain?.name ?? '' })}</p>}
        </div>
        {topic}
        {sub ? (
          <article className="card sb-view">
            {sub.coverUrl && <img className="sb-cover-img" src={sub.coverUrl} alt="" />}
            <h2 className="h-lg">{sub.title}</h2>
            {sub.description && <p className="sb-desc">{sub.description}</p>}
            {sub.demoUrl && <a className="btn btn-sm" href={sub.demoUrl} target="_blank" rel="noreferrer noopener"><Icon name="link" size={15} />{t('openDemo')}</a>}
          </article>
        ) : <p className="card muted sb-nothing">{t('nothingYet')}</p>}
      </>,
      'view',
    );
  }

  const shownCover = preview || sub?.coverUrl || '';
  const uploading = progress !== null;

  return shell(
    <>
      <p className="lead sb-gap sb-lead">{t('lead')}</p>
      {topic}
      <form onSubmit={submit} noValidate className="stagger">
        <div className="field sb-f-title">
          <label htmlFor="sb-title">{t('fTitle')}<span className="hint num">{title.length}/30</span></label>
          <input id="sb-title" className="input" value={title} maxLength={30} placeholder={t('fTitlePh')} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field sb-f-desc">
          <label htmlFor="sb-desc">{t('fDesc')}<span className="hint num">{desc.length}/300</span></label>
          <textarea id="sb-desc" className="textarea" value={desc} maxLength={300} placeholder={t('fDescPh')} onChange={(e) => setDesc(e.target.value)} />
        </div>
        <div className="field sb-f-demo">
          <label htmlFor="sb-demo">{t('fDemo')}<span className="hint">{t('fDemoHint')}</span></label>
          <input id="sb-demo" className="input" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" value={demo} maxLength={300}
            placeholder={t('fDemoPh')} onChange={(e) => setDemo(e.target.value)} />
        </div>
        <div className="field sb-f-cover">
          <span className="label">{t('fCover')}<span className="hint">{t('fCoverHint')}</span></span>
          <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr" tabIndex={-1} onChange={onFile} />
          <div className="sb-cover-box" data-drag={dragging}
            onDragEnter={(e) => { e.preventDefault(); setDragging(true); }}
            onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false); }}
            onDrop={(e) => { e.preventDefault(); setDragging(false); const f = e.dataTransfer.files?.[0]; if (f) takeFile(f); }}>
            {shownCover ? (
              <div className="sb-cover">
                <img className="sb-cover-img" src={shownCover} alt="" />
                {compressing && <div className="sb-cover-status"><span className="spinner" />{t('compressing')}</div>}
                {uploading && (
                  <div className="sb-cover-status num">
                    <span>{t('uploading', { p: progress ?? 0 })}</span>
                    <i className="sb-cover-prog"><b style={{ transform: `scaleX(${(progress ?? 0) / 100})` }} /></i>
                  </div>
                )}
                <div className="sb-cover-bar">
                  <span className="muted num">{cover ? t('compressed', { w: cover.w, h: cover.h, size: fmtSize(cover.blob.size) }) : ''}</span>
                  <span className="sb-cover-act">
                    {cover && (
                      <button type="button" className="btn btn-sm btn-ghost sb-desk" onClick={() => { setCover(null); setPreview(''); }} disabled={uploading}>{sub?.coverUrl ? t('remove') : t('clear')}</button>
                    )}
                    <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={compressing || uploading}>{t('change')}</button>
                  </span>
                </div>
              </div>
            ) : (
              <button type="button" className="sb-drop" onClick={() => fileRef.current?.click()} disabled={compressing}>
                {compressing ? <><span className="spinner" />{t('compressing')}</> : <><Icon name="upload" size={22} />{t('pick')}<span className="sb-drop-hint sb-desk">{t('dropHint')}</span></>}
              </button>
            )}
          </div>
        </div>

        {err && <p key={errSeq} className="notice notice-danger sb-gap shake" role="alert">{err}</p>}
        {uploading && (
          <div className="sb-progress" role="progressbar" aria-valuenow={progress ?? 0} aria-valuemin={0} aria-valuemax={100}>
            <i style={{ transform: `scaleX(${(progress ?? 0) / 100})` }} />
          </div>
        )}
        <button className="btn btn-primary btn-lg btn-block" disabled={!title.trim() || uploading || compressing}>
          {uploading ? <span className="num">{t('uploading', { p: progress ?? 0 })}</span> : sub ? t('update') : t('submit')}
        </button>
        {sub && (
          <p className="sb-foot num">
            {justSaved && <span className="pop sb-ok"><Icon name="check" size={13} /></span>}
            {t('updatedAt', { time: new Date(sub.updatedAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) })}
          </p>
        )}
      </form>
    </>,
    'edit',
  );
}
