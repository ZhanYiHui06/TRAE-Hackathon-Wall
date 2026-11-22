import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { catKey, createT, errText, kwText, useLang, useT } from '../i18n';
import { useMeLive } from '../live';
import { CATEGORIES, type Submission } from '../types';
import { Icon, Loading, TopBar, Triad, toast } from '../components/ui';
import './submit.css';

const useL = createT({
  zh: {
    eyebrow: 'SUBMISSION',
    title: '提交你的作品',
    lead: '截止前可反复覆盖更新，评委与大屏始终展示最新版本。',
    noTeam: '还没有队伍。请先回到选手大厅组队并完成抽题。',
    notDrawn: '请先完成抽题，再提交作品。',
    toUniverse: '返回选手大厅', toDraw: '前往抽题',
    closed: '作品提交通道暂未开放，或已经截止。',
    topic: '本队命题',
    previewLabel: 'STAGE PREVIEW // 大屏实时预览',
    previewTitlePh: '你的作品名称',
    previewDescPh: '填写作品简介后，这里会实时预览大屏展示卡片的排版效果…',
    fTitle: '作品名', fTitlePh: '一句能让人记住的产品名',
    fDesc: '作品简介', fDescPh: '解决什么问题？三个关键词分别体现在哪里？',
    fDemo: '演示链接', fDemoPh: 'https://', fDemoHint: '选填',
    fCover: '封面截图', fCoverHint: '建议 16:10 横图，自动压缩',
    pick: '选择封面截图', change: '更换图片', remove: '撤销更换', clear: '移除', dropHint: '或拖拽图片到此处',
    compressing: '正在压缩图片…',
    compressed: '已压缩 · {w}×{h} · {size}',
    uploading: '上传中 {p}%',
    submit: '提交作品', update: '更新作品',
    done: '已提交，评委与大屏将看到最新版本。',
    updatedAt: '最近更新 {time}',
    needCover: '请先选择一张封面截图',
    badUrl: '演示链接必须以 http:// 或 https:// 开头',
    badImage: '图片无法读取，请换一张 JPG / PNG / WebP',
    readOnly: '仅队长 {name} 可提交与修改，当前为只读视图。',
    nothingYet: '队长尚未提交作品。',
    openDemo: '打开演示',
  },
  en: {
    eyebrow: 'SUBMISSION',
    title: 'Ship your project',
    lead: 'Update anytime before deadline — judges and the stage always show the latest build.',
    noTeam: 'No team yet. Head back to the hub to team up and draw.',
    notDrawn: 'Draw your topic first before submitting.',
    toUniverse: 'Back to hub', toDraw: 'Go to draw',
    closed: 'Submissions are closed right now.',
    topic: 'Your brief',
    previewLabel: 'STAGE PREVIEW',
    previewTitlePh: 'Project Title',
    previewDescPh: 'Your pitch appears here as you type…',
    fTitle: 'Title', fTitlePh: 'A memorable project name',
    fDesc: 'Description', fDescPh: 'What does it solve, and how are the three keywords woven in?',
    fDemo: 'Demo URL', fDemoPh: 'https://', fDemoHint: 'Optional',
    fCover: 'Cover screenshot', fCoverHint: 'Landscape works best · auto-compressed',
    pick: 'Choose a screenshot', change: 'Replace', remove: 'Undo', clear: 'Clear', dropHint: 'or drop an image here',
    compressing: 'Compressing…',
    compressed: 'Compressed · {w}×{h} · {size}',
    uploading: 'Uploading {p}%',
    submit: 'Submit project', update: 'Update project',
    done: 'Submitted — judges and big screen updated.',
    updatedAt: 'Last updated {time}',
    needCover: 'Please upload a cover screenshot',
    badUrl: 'Demo URL must start with http:// or https://',
    badImage: 'Could not decode image — try JPG / PNG / WebP',
    readOnly: 'Only captain {name} can edit. Read-only view.',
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
  g.fillStyle = '#0a0b0e';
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
    if (cover) form.append('cover', cover.blob, `cover.${cover.ext}`);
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

  const shell = (body: React.ReactNode, wide?: boolean) => (
    <div className="page">
      <TopBar to="/universe">
        <Link to="/universe" className="icon-btn" aria-label={tc('nav.universe')} title={tc('nav.universe')}><Icon name="back" size={18} /></Link>
      </TopBar>
      <main className={wide ? 'sb-wrap sb-wrap-wide' : 'wrap'}>
        <div className="sb-head">
          <div className="eyebrow">{t('eyebrow')}</div>
          <h1 className="h-xl">{t('title')}</h1>
          {team && <p className="sb-team"><strong>{team.name}</strong><span> · {team.members.map((m) => m.name).join(' & ')}</span></p>}
        </div>
        {body}
      </main>
    </div>
  );

  if (!team) return shell(<div className="card sb-empty"><p className="lead">{t('noTeam')}</p><Link className="btn btn-primary btn-block" to="/universe">{t('toUniverse')}</Link></div>);
  if (!team.keywords) return shell(<div className="card sb-empty"><p className="lead">{t('notDrawn')}</p><Link className="btn btn-primary btn-block" to="/draw">{t('toDraw')}</Link></div>);

  const kws = team.keywords;
  if (!isCaptain || !open) {
    return shell(
      <div className="sb-view-grid">
        <div>
          {!open && <p className="notice notice-warm" style={{ marginBottom: 14 }}>{t('closed')}</p>}
          {!isCaptain && <p className="notice" style={{ marginBottom: 14 }}>{t('readOnly', { name: captain?.name ?? '' })}</p>}
          <Triad result={kws} />
        </div>
        <div>
          {sub ? (
            <article className="card sb-view-card">
              {sub.coverUrl && <img className="sb-view-img" src={sub.coverUrl} alt="" />}
              <h2 className="h-lg">{sub.title}</h2>
              {sub.description && <p className="lead">{sub.description}</p>}
              {sub.demoUrl && <a className="btn btn-sm" href={sub.demoUrl} target="_blank" rel="noreferrer noopener"><Icon name="external" size={14} />{t('openDemo')}</a>}
            </article>
          ) : <p className="card muted">{t('nothingYet')}</p>}
        </div>
      </div>,
      true,
    );
  }

  const shownCover = preview || sub?.coverUrl || '';
  const uploading = progress !== null;

  return shell(
    <div className="sb-studio">
      <form onSubmit={submit} noValidate className="sb-form">
        <p className="lead" style={{ marginBottom: 18 }}>{t('lead')}</p>

        <div className="field">
          <label htmlFor="sb-title">{t('fTitle')}<span className="hint">{title.length}/30</span></label>
          <input id="sb-title" className="input" value={title} maxLength={30} placeholder={t('fTitlePh')} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="sb-desc">{t('fDesc')}<span className="hint">{desc.length}/300</span></label>
          <textarea id="sb-desc" className="textarea" value={desc} maxLength={300} placeholder={t('fDescPh')} onChange={(e) => setDesc(e.target.value)} />
        </div>

        <div className="field">
          <label htmlFor="sb-demo">{t('fDemo')}<span className="hint">{t('fDemoHint')}</span></label>
          <input id="sb-demo" className="input" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" value={demo} maxLength={300}
            placeholder={t('fDemoPh')} onChange={(e) => setDemo(e.target.value)} />
        </div>

        <div className="field">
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
                  <div className="sb-cover-status mono">
                    <span>{t('uploading', { p: progress ?? 0 })}</span>
                    <i className="sb-cover-prog"><b style={{ transform: `scaleX(${(progress ?? 0) / 100})` }} /></i>
                  </div>
                )}
                <div className="sb-cover-bar">
                  <span className="muted mono">{cover ? t('compressed', { w: cover.w, h: cover.h, size: fmtSize(cover.blob.size) }) : ''}</span>
                  <span className="sb-cover-act">
                    {cover && (
                      <button type="button" className="btn btn-sm btn-ghost" onClick={() => { setCover(null); setPreview(''); }} disabled={uploading}>{sub?.coverUrl ? t('remove') : t('clear')}</button>
                    )}
                    <button type="button" className="btn btn-sm" onClick={() => fileRef.current?.click()} disabled={compressing || uploading}>{t('change')}</button>
                  </span>
                </div>
              </div>
            ) : (
              <button type="button" className="sb-drop" onClick={() => fileRef.current?.click()} disabled={compressing}>
                {compressing ? <><span className="spinner" />{t('compressing')}</> : <><Icon name="upload" size={22} /><strong>{t('pick')}</strong><span>{t('dropHint')}</span></>}
              </button>
            )}
          </div>
        </div>

        {err && <p key={errSeq} className="notice notice-danger shake" role="alert" style={{ marginBottom: 14 }}>{err}</p>}
        <button className="btn btn-primary btn-lg btn-block" disabled={!title.trim() || uploading || compressing}>
          {uploading ? <span className="mono">{t('uploading', { p: progress ?? 0 })}</span> : sub ? t('update') : t('submit')}
        </button>
        {sub && (
          <p className="sb-foot mono">
            {justSaved && <span className="pop sb-ok"><Icon name="check" size={13} /></span>}
            {t('updatedAt', { time: new Date(sub.updatedAt).toLocaleTimeString(lang === 'zh' ? 'zh-CN' : 'en-GB', { hour: '2-digit', minute: '2-digit' }) })}
          </p>
        )}
      </form>

      {/* Right: Live Big-Screen Showcase Preview */}
      <aside className="sb-preview-col">
        <div className="sb-preview-head mono">{t('previewLabel')}</div>
        <div className="sb-prev-card">
          <div className="sb-prev-img">
            {shownCover ? <img src={shownCover} alt="" /> : <div className="sb-prev-ph mono">16:10 COVER</div>}
          </div>
          <div className="sb-prev-body">
            <div className="sb-prev-meta">
              <strong>{team.name}</strong>
              <span>{team.members.map((m) => m.name).join(' · ')}</span>
            </div>
            <h3 data-empty={!title.trim()}>{title.trim() || t('previewTitlePh')}</h3>
            <p data-empty={!desc.trim()}>{desc.trim() || t('previewDescPh')}</p>
            <div className="sb-prev-kws">
              {CATEGORIES.map((c) => (
                <div className="sb-prev-kw" data-cat={c} key={c}>
                  <span className="mono">{tc(catKey(c))}</span>
                  <b>{kwText(kws[c], lang)}</b>
                </div>
              ))}
            </div>
          </div>
        </div>
      </aside>
    </div>,
    true,
  );
}
