import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, session } from '../api';
import { createT, errCode, errText, useLang, useT } from '../i18n';
import { BrandMark, Icon, TopBar } from '../components/ui';
import { reducedMotion } from '../components/motion';
import './checkin.css';

const useL = createT({
  zh: {
    eyebrow: 'CHECK-IN',
    title: '签到，生成你的选手通行证',
    lead: '填写基本信息与擅长方向，立即进入选手大厅寻找队友。',
    name: '姓名', namePh: '真实姓名，方便队友和评委认出你',
    major: '专业', majorPh: '如：计算机科学与技术',
    cls: '班级', clsPh: '如：计科 231',
    skills: '擅长方向', skillsHint: '最多 5 个，回车添加', skillsPh: '如：前端、设计、AI Agent',
    skillsFull: '已满 5 个',
    go: '签入并进入大厅',
    recoverLink: '已经签到过？找回身份',
    recoverTitle: '找回选手身份',
    recoverLead: '换了设备或清了缓存？输入签到时填写的姓名和班级即可恢复。',
    recoverGo: '找回并进入',
    backToCheckin: '还没签到？返回签到',
    closed: '签到暂未开放。已签到的同学可以直接找回身份。',
    lit: '通行证已激活', litSub: '{name}，欢迎来到 TRAE 黑客松',
    passLabel: 'BUILDER PASS // 2026',
    passPlaceholder: '你的名字',
    passMetaPh: '专业 · 班级',
    passReady: 'READY TO BUILD',
    flow: '签到|组队|抽题|开发提交|初筛|路演颁奖',
    s1: '前端', s2: '后端', s3: 'Python', s4: 'AI / LLM', s5: '设计', s6: '产品', s7: '算法', s8: '演讲',
  },
  en: {
    eyebrow: 'CHECK-IN',
    title: 'Check in & claim your Builder Pass',
    lead: 'Fill in four quick fields to enter the builder hub and find your teammate.',
    name: 'Name', namePh: 'Your real name',
    major: 'Major', majorPh: 'e.g. Computer Science',
    cls: 'Class', clsPh: 'e.g. CS 231',
    skills: 'Skills', skillsHint: 'Up to 5 · Enter to add', skillsPh: 'e.g. Frontend, Design, AI',
    skillsFull: '5 / 5 reached',
    go: 'Enter builder hub',
    recoverLink: 'Already checked in? Recover identity',
    recoverTitle: 'Recover your identity',
    recoverLead: 'New device or cleared cache? Enter the name and class you signed in with.',
    recoverGo: 'Recover & enter',
    backToCheckin: 'Not checked in yet? Back to check-in',
    closed: 'Check-in is not open right now. Returning builders can recover below.',
    lit: 'Pass activated', litSub: 'Welcome to TRAE Hackathon, {name}',
    passLabel: 'BUILDER PASS // 2026',
    passPlaceholder: 'Your Name',
    passMetaPh: 'Major · Class',
    passReady: 'READY TO BUILD',
    flow: 'Check-in|Team up|Draw|Build|Screen|Demos',
    s1: 'Frontend', s2: 'Backend', s3: 'Python', s4: 'AI / LLM', s5: 'Design', s6: 'Product', s7: 'Algorithms', s8: 'Pitching',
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
    if (composing.current || e.nativeEvent.isComposing) return;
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
        setLit(r.participant.name);
        window.setTimeout(() => nav('/universe', { replace: true, state: { fresh: true } }), reducedMotion() ? 400 : 1050);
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
  const steps = t('flow').split('|');

  return (
    <div className="page ck">
      <TopBar />
      <main className="ck-wrap">
        {/* Progress Step Rail */}
        <ol className="ck-steps" aria-hidden="true">
          {steps.map((s, idx) => (
            <li key={s} data-on={idx === 0}>
              <span className="mono">0{idx + 1}</span>
              <em>{s}</em>
            </li>
          ))}
        </ol>

        <div className="ck-grid">
          {/* Left: Form Panel */}
          <section className="ck-form-panel">
            <div className="ck-hero">
              <div className="eyebrow">{mode === 'checkin' ? t('eyebrow') : t('recoverTitle')}</div>
              <h1 className="h-xl">{mode === 'checkin' ? t('title') : t('recoverTitle')}</h1>
              <p className="lead">{mode === 'checkin' ? t('lead') : t('recoverLead')}</p>
            </div>

            {closed && mode === 'checkin' && <p className="notice notice-warm" style={{ marginBottom: 16 }}>{t('closed')}</p>}

            <form onSubmit={submit} noValidate className="ck-form">
              <div className="field">
                <label htmlFor="ck-name">{t('name')}</label>
                <input id="ck-name" className="input" value={name} maxLength={20} autoComplete="name" enterKeyHint="next"
                  placeholder={t('namePh')} onChange={(e) => setName(e.target.value)} />
              </div>

              {mode === 'checkin' ? (
                <div className="ck-row2">
                  <div className="field">
                    <label htmlFor="ck-major">{t('major')}</label>
                    <input id="ck-major" className="input" value={major} maxLength={30} enterKeyHint="next"
                      placeholder={t('majorPh')} onChange={(e) => setMajor(e.target.value)} />
                  </div>
                  <div className="field">
                    <label htmlFor="ck-class">{t('cls')}</label>
                    <input id="ck-class" className="input" value={cls} maxLength={30} enterKeyHint="next"
                      placeholder={t('clsPh')} onChange={(e) => setCls(e.target.value)} />
                  </div>
                </div>
              ) : (
                <div className="field">
                  <label htmlFor="ck-class">{t('cls')}</label>
                  <input id="ck-class" className="input" value={cls} maxLength={30} enterKeyHint="done"
                    placeholder={t('clsPh')} onChange={(e) => setCls(e.target.value)} />
                </div>
              )}

              {mode === 'checkin' && (
                <div className="field">
                  <label htmlFor="ck-skill">
                    {t('skills')}
                    <span className="hint">{full ? t('skillsFull') : t('skillsHint')} · {skills.length}/{MAX_SKILLS}</span>
                  </label>
                  <div className="tag-box" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement | null)?.focus()}>
                    {skills.map((s) => (
                      <span className="tag" key={s}>
                        {s}
                        <button type="button" aria-label={`${tc('common.close')} ${s}`} onClick={() => setSkills(skills.filter((x) => x !== s))}>
                          <Icon name="close" size={12} />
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
                          <Icon name="plus" size={11} />{s}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {err && <p key={errSeq} className="notice notice-danger shake" role="alert" style={{ marginBottom: 16 }}>{err}</p>}

              <button className="btn btn-primary btn-lg btn-block" disabled={!ready || busy}>
                {busy ? <span className="spinner" /> : <>{mode === 'checkin' ? t('go') : t('recoverGo')}<Icon name="arrow" size={17} /></>}
              </button>
            </form>

            <p className="ck-foot">
              <button type="button" className="link-btn" onClick={() => { setErr(''); setMode(mode === 'checkin' ? 'recover' : 'checkin'); }}>
                {mode === 'checkin' ? t('recoverLink') : t('backToCheckin')}
              </button>
            </p>
          </section>

          {/* Right: Live Digital TRAE Builder Pass */}
          <aside className="ck-pass-col" aria-hidden="true">
            <div className="ck-pass" data-ready={!!ready}>
              <div className="ck-pass-glow" />
              <div className="ck-pass-top">
                <BrandMark size={30} />
                <span className="mono">{t('passLabel')}</span>
              </div>
              <div className="ck-pass-body">
                <div className="ck-pass-event mono">TRAE ON CAMPUS @ NTU</div>
                <div className="ck-pass-name" data-empty={!name.trim()}>{name.trim() || t('passPlaceholder')}</div>
                <div className="ck-pass-meta">
                  {[major.trim(), cls.trim()].filter(Boolean).join(' · ') || t('passMetaPh')}
                </div>
                <div className="ck-pass-skills">
                  {(skills.length ? skills : ['AI CODING', 'HACKATHON']).map((s) => (
                    <span className="ck-pass-tag" data-real={skills.length > 0} key={s}>{s}</span>
                  ))}
                </div>
              </div>
              <div className="ck-pass-foot mono">
                <span className="ck-pass-status"><i />{t('passReady')}</span>
                <span>{tc('brand.host')}</span>
              </div>
            </div>
          </aside>
        </div>
      </main>

      {lit && (
        <div className="ck-lit" role="status">
          <div className="ck-lit-ring">
            <BrandMark size={48} />
          </div>
          <strong>{t('lit')}</strong>
          <span>{t('litSub', { name: lit })}</span>
        </div>
      )}
    </div>
  );
}
