import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, session } from '../api';
import { createT, errCode, errText, useLang, useT } from '../i18n';
import { Icon, TopBar } from '../components/ui';
import { reducedMotion } from '../components/motion';
import './checkin.css';

const useL = createT({
  zh: {
    eyebrow: '签到',
    title: '签到，点亮你的星球',
    lead: '填好下面四项，你就会出现在今天的选手宇宙里，队友也能凭它找到你。',
    name: '姓名', namePh: '真实姓名，方便队友和评委认出你',
    major: '专业', majorPh: '如：计算机科学与技术',
    cls: '班级', clsPh: '如：计科 231',
    skills: '擅长', skillsHint: '最多 5 个，回车添加', skillsPh: '如：前端、设计、讲故事',
    skillsFull: '已经 5 个了',
    go: '进入宇宙',
    recoverLink: '已经签到过？找回身份',
    recoverTitle: '找回身份',
    recoverLead: '换了设备或清了缓存？输入签到时填写的姓名和班级即可。',
    recoverGo: '找回并进入',
    backToCheckin: '还没签到？去签到',
    welcome: '欢迎，{name}',
    welcomeBack: '欢迎回来，{name}',
    closed: '签到暂未开放。已签到的同学可以直接找回身份。',
    lit: '星球已点亮', litSub: '{name}，欢迎来到选手宇宙',
    flow: '签到|产品分享|组队与抽题|开发并提交|评委初评|路演|颁奖',
    s1: '前端', s2: '后端', s3: 'Python', s4: '设计', s5: '产品', s6: '算法', s7: '文案', s8: '演讲',
  },
  en: {
    eyebrow: 'Check-in',
    title: 'Check in and light up your planet',
    lead: 'Four quick fields and you appear in today’s universe — it is also how teammates find you.',
    name: 'Name', namePh: 'Your real name',
    major: 'Major', majorPh: 'e.g. Computer Science',
    cls: 'Class', clsPh: 'e.g. CS 231',
    skills: 'Skills', skillsHint: 'Up to 5 — press Enter to add', skillsPh: 'e.g. Frontend, Design',
    skillsFull: 'That’s five',
    go: 'Enter the universe',
    recoverLink: 'Already checked in? Recover',
    recoverTitle: 'Recover your identity',
    recoverLead: 'New device or cleared cache? Enter the name and class you checked in with.',
    recoverGo: 'Recover and enter',
    backToCheckin: 'Not checked in yet? Check in',
    welcome: 'Welcome, {name}',
    welcomeBack: 'Welcome back, {name}',
    closed: 'Check-in is not open yet. If you already checked in, recover your identity below.',
    lit: 'Your planet is lit', litSub: 'Welcome to the universe, {name}',
    flow: 'Check-in|Product talk|Team up & draw|Build & submit|Judging|Demos|Awards',
    s1: 'Frontend', s2: 'Backend', s3: 'Python', s4: 'Design', s5: 'Product', s6: 'Algorithms', s7: 'Writing', s8: 'Pitching',
  },
});

const MAX_SKILLS = 5;
const SKILL_LEN = 12;

export default function Checkin() {
  const t = useL();
  const tc = useT();
  const { lang } = useLang();
  const nav = useNavigate();
  const [mode, setMode] = useState<'checkin' | 'recover'>('checkin');
  const [name, setName] = useState('');
  const [major, setMajor] = useState('');
  const [cls, setCls] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [errSeq, setErrSeq] = useState(0);
  const [lit, setLit] = useState<string | null>(null);
  const [closed, setClosed] = useState(false);
  const composing = useRef(false);

  useEffect(() => {
    // Already holding a valid token → straight to the universe.
    if (session.token()) api.me().then(() => nav('/universe', { replace: true })).catch(() => {});
    api.state().then((s) => setClosed(!s.settings.checkinOpen)).catch(() => {});
  }, [nav]);

  const addSkill = (raw: string) => {
    const parts = raw.split(/[,，、;；\n]/).map((s) => s.trim().slice(0, SKILL_LEN)).filter(Boolean);
    if (!parts.length) return;
    setSkills((prev) => {
      const next = [...prev];
      for (const p of parts) if (next.length < MAX_SKILLS && !next.some((x) => x.toLowerCase() === p.toLowerCase())) next.push(p);
      return next;
    });
    setDraft('');
  };

  const onSkillKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (composing.current || e.nativeEvent.isComposing) return; // don't steal Enter from the IME
    if (e.key === 'Enter' || e.key === ',' || e.key === '，' || e.key === '、') {
      e.preventDefault();
      addSkill(draft);
    } else if (e.key === 'Backspace' && !draft && skills.length) {
      setSkills(skills.slice(0, -1));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setErr('');
    setBusy(true);
    try {
      if (mode === 'checkin') {
        const pending = draft.trim() ? [draft.trim().slice(0, SKILL_LEN)] : [];
        const all = [...skills, ...pending.filter((p) => !skills.includes(p))].slice(0, MAX_SKILLS);
        const r = await api.checkin({ name: name.trim(), major: major.trim(), className: cls.trim(), skills: all });
        session.setToken(r.token);
        // a brief "planet lit" moment, then into the universe
        setLit(r.participant.name);
        window.setTimeout(() => nav('/universe', { replace: true, state: { fresh: true } }), reducedMotion() ? 500 : 1250);
        return;
      } else {
        const r = await api.resume({ name: name.trim(), className: cls.trim() });
        session.setToken(r.token);
      }
      nav('/universe', { replace: true });
    } catch (e2) {
      setErr(errText(e2, lang));
      setErrSeq((n) => n + 1);
      if (errCode(e2) === 'ALREADY_CHECKED_IN') setMode('recover');
    } finally {
      setBusy(false);
    }
  };

  const suggestions = (['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'] as const).map((k) => t(k)).filter((s) => !skills.includes(s));
  const full = skills.length >= MAX_SKILLS;
  const ready = mode === 'checkin' ? name.trim() && major.trim() && cls.trim() : name.trim() && cls.trim();

  return (
    <div className="page">
      <TopBar />
      <main className="wrap ck-split">
        {/* desktop only: a quiet glimpse of the universe behind the intro */}
        <div className="ck-art" aria-hidden="true">
          <svg viewBox="0 0 400 400">
            <ellipse cx="200" cy="200" rx="178" ry="64" transform="rotate(-24 200 200)" />
            <ellipse cx="200" cy="200" rx="128" ry="46" transform="rotate(-24 200 200)" />
            <circle className="ck-art-core" cx="200" cy="200" r="34" />
            <circle className="ck-art-moon" cx="352" cy="134" r="6" />
            <circle className="ck-art-dot" cx="86" cy="262" r="3" />
            <circle className="ck-art-dot" cx="300" cy="300" r="2" />
            <circle className="ck-art-dot" cx="120" cy="96" r="2.4" />
          </svg>
        </div>
        <div className="ck-hero">
          <div className="eyebrow">{mode === 'checkin' ? t('eyebrow') : t('recoverTitle')}</div>
          <h1 className="h-xl">{mode === 'checkin' ? t('title') : t('recoverTitle')}</h1>
          <p className="lead">{mode === 'checkin' ? t('lead') : t('recoverLead')}</p>
        </div>

        <div className="ck-formcol">
        {closed && mode === 'checkin' && <p className="notice notice-warm" style={{ marginBottom: 16 }}>{t('closed')}</p>}

        <form onSubmit={submit} noValidate className="stagger">
          <div className="field">
            <label htmlFor="ck-name">{t('name')}</label>
            <input id="ck-name" className="input" value={name} maxLength={20} autoComplete="name" enterKeyHint="next"
              placeholder={t('namePh')} onChange={(e) => setName(e.target.value)} />
          </div>
          {mode === 'checkin' && (
            <div className="field">
              <label htmlFor="ck-major">{t('major')}</label>
              <input id="ck-major" className="input" value={major} maxLength={30} enterKeyHint="next"
                placeholder={t('majorPh')} onChange={(e) => setMajor(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor="ck-class">{t('cls')}</label>
            <input id="ck-class" className="input" value={cls} maxLength={30} enterKeyHint="next"
              placeholder={t('clsPh')} onChange={(e) => setCls(e.target.value)} />
          </div>
          {mode === 'checkin' && (
            <div className="field">
              <label htmlFor="ck-skill">
                {t('skills')}
                <span className="hint num">{full ? t('skillsFull') : t('skillsHint')} · {skills.length}/{MAX_SKILLS}</span>
              </label>
              <div className="tag-box" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
                {skills.map((s) => (
                  <span className="tag" key={s}>
                    {s}
                    <button type="button" aria-label={`${tc('common.close')} ${s}`} onClick={() => setSkills(skills.filter((x) => x !== s))}>
                      <Icon name="close" size={13} />
                    </button>
                  </span>
                ))}
                {!full && (
                  <input id="ck-skill" value={draft} maxLength={SKILL_LEN} enterKeyHint="done"
                    placeholder={skills.length ? '' : t('skillsPh')}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={onSkillKey}
                    onCompositionStart={() => { composing.current = true; }}
                    onCompositionEnd={() => { composing.current = false; }}
                    onBlur={() => draft.trim() && addSkill(draft)} />
                )}
              </div>
              {!full && (
                <div className="chips suggest">
                  {suggestions.slice(0, 8).map((s) => (
                    <button type="button" className="chip" key={s} onClick={() => addSkill(s)}>
                      <Icon name="plus" size={12} />{s}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {err && <p key={errSeq} className="notice notice-danger shake" role="alert" style={{ marginBottom: 16 }}>{err}</p>}

          <button className="btn btn-primary btn-lg btn-block" disabled={!ready || busy}>
            {busy ? <span className="spinner" /> : <>{mode === 'checkin' ? t('go') : t('recoverGo')}<Icon name="arrow" size={18} /></>}
          </button>
        </form>

        <p className="ck-foot">
          <button type="button" className="link-btn" onClick={() => { setErr(''); setMode(mode === 'checkin' ? 'recover' : 'checkin'); }}>
            {mode === 'checkin' ? t('recoverLink') : t('backToCheckin')}
          </button>
        </p>
        </div>

        <div className="ck-flow">{t('flow').split('|').map((s) => <span key={s}>{s}</span>)}</div>
        <p className="ck-host">{tc('brand.host')}</p>
      </main>
      {lit && (
        <div className="ck-lit" role="status">
          <div className="ck-lit-planet"><i /><b /></div>
          <strong>{t('lit')}</strong>
          <span>{t('litSub', { name: lit })}</span>
        </div>
      )}
    </div>
  );
}
