import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, session } from '../api';
import { createT, errCode, errText, useLang, useT } from '../i18n';
import { BrandMark, Icon, TopBar } from '../components/ui';
import '../components/lanyard-badge.css';
import './checkin.css';

function hash32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
}

const useL = createT({
  zh: {
    eyebrow: 'CHECK-IN',
    title: '签到，生成你的选手通行证',
    lead: '填写基本信息与擅长方向，立即进入选手大厅寻找队友。',
    name: '姓名', namePh: import.meta.env.VITE_DEMO ? '演示版：随便起个昵称就好，不要填真实姓名' : '真实姓名，方便队友和评委认出你',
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
    passPlaceholder: '你的名字',
    passMetaPh: '专业 · 班级',
    passPending: '待填写',
    passReady: '待入场',
    passStatusReady: 'READY',
    passStatusDraft: 'PREVIEW',
    s1: '前端', s2: '后端', s3: 'Python', s4: 'AI / LLM', s5: '设计', s6: '产品', s7: '算法', s8: '演讲',
  },
  en: {
    eyebrow: 'CHECK-IN',
    title: 'Check in & claim your Builder Pass',
    lead: 'Fill in four quick fields to enter the builder hub and find your teammate.',
    name: 'Name', namePh: import.meta.env.VITE_DEMO ? 'Demo: any nickname, please not your real name' : 'Your real name',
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
    passPlaceholder: 'Your Name',
    passMetaPh: 'Major · Class',
    passPending: 'Draft',
    passReady: 'Ready to enter',
    passStatusReady: 'READY',
    passStatusDraft: 'PREVIEW',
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
  const [closed, setClosed] = useState(false);
  const composing = useRef(false);

  useEffect(() => {
    const stateP = api.state().then((s) => {
      setClosed(!s.settings.checkinOpen);
      return s.settings.screenMode === 'showcase' || s.settings.showcaseOpen;
    }).catch(() => false);
    if (session.token()) {
      Promise.all([api.me(), stateP])
        .then(([, isShowcase]) => nav(isShowcase ? '/showcase' : '/universe', { replace: true }))
        .catch(() => {});
    }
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
        nav('/universe', { replace: true, state: { fresh: true, participant: r.participant } });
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
  const ready = Boolean(mode === 'checkin' ? name.trim() && major.trim() && cls.trim() : name.trim() && cls.trim());

  return (
    <div className="page ck">
      <TopBar />
      <main className="ck-wrap">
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

          {/* Right: Live 3D Physical Lanyard TRAE Pass Preview (identical hardware & layout to post-check-in badge) */}
          <aside className="ck-pass-col">
            <CheckinLanyardPreview
              name={name.trim()}
              major={major.trim()}
              cls={cls.trim()}
              skills={skills}
              ready={ready}
              placeholder={t('passPlaceholder')}
              metaPh={t('passMetaPh')}
              statusText={ready ? t('passReady') : t('passPending')}
              pillText={ready ? t('passStatusReady') : t('passStatusDraft')}
              host={tc('brand.host')}
            />
          </aside>
        </div>
      </main>
    </div>
  );
}

function CheckinLanyardPreview(props: {
  name: string;
  major: string;
  cls: string;
  skills: string[];
  ready: boolean;
  placeholder: string;
  metaPh: string;
  statusText: string;
  pillText: string;
  host: string;
}) {
  const { name, major, cls, skills, ready, placeholder, metaPh, statusText, pillText, host } = props;
  const pendRef = useRef<HTMLDivElement>(null);
  const strapRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const prevReady = useRef(ready);
  const kickRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const pend = pendRef.current;
    const strap = strapRef.current;
    const card = cardRef.current;
    if (!pend || !strap || !card) return;
    if (reduced) return;

    const s = {
      y: -38, vy: 210,
      sa: -4.5, vsa: 42,
      ca: -7.5, vca: 72,
      ry: -14, vry: 120,
      rx: 7, vrx: -45,
      tx: 0, ty: 0,
    };

    kickRef.current = () => {
      s.vsa += 26;
      s.vca -= 58;
      s.vry += 130;
      s.vy += 90;
    };

    let dragging = false;
    let dragId = -1;
    let lastX = 0;
    let lastY = 0;
    let dragOffX = 0;
    let dragOffY = 0;
    let raf = 0;
    let last = performance.now();

    const onDown = (e: PointerEvent) => {
      if (e.button && e.button !== 0) return;
      dragging = true;
      dragId = e.pointerId;
      lastX = e.clientX;
      lastY = e.clientY;
      dragOffX = 0;
      dragOffY = 0;
      card.setPointerCapture(e.pointerId);
      card.dataset.drag = 'true';
    };

    const onMove = (e: PointerEvent) => {
      if (dragging && e.pointerId === dragId) {
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;
        dragOffX = Math.max(-110, Math.min(110, dragOffX + dx));
        dragOffY = Math.max(-24, Math.min(48, dragOffY + dy));
        s.sa = -dragOffX * 0.13;
        s.ca = -dragOffX * 0.1;
        s.y = dragOffY * 0.36;
        s.ry = Math.max(-26, Math.min(26, dragOffX * 0.24));
        s.rx = Math.max(-14, Math.min(16, -dragOffY * 0.2));
        s.vsa = Math.max(-220, Math.min(220, -dx * 12));
        s.vca = Math.max(-280, Math.min(280, -dx * 18));
        s.vry = Math.max(-360, Math.min(360, dx * 20));
        s.vy = Math.max(-420, Math.min(420, dy * 10));
        return;
      }
      if (e.pointerType === 'mouse') {
        const r = card.getBoundingClientRect();
        const nx = ((e.clientX - r.left) / Math.max(1, r.width) - 0.5) * 2;
        const ny = ((e.clientY - r.top) / Math.max(1, r.height) - 0.5) * 2;
        s.tx = Math.max(-1, Math.min(1, nx));
        s.ty = Math.max(-1, Math.min(1, ny));
      }
    };

    const onUp = (e: PointerEvent) => {
      if (!dragging || e.pointerId !== dragId) return;
      dragging = false;
      dragId = -1;
      delete card.dataset.drag;
    };

    const onLeave = () => { s.tx = 0; s.ty = 0; };

    card.addEventListener('pointerdown', onDown);
    card.addEventListener('pointermove', onMove);
    card.addEventListener('pointerup', onUp);
    card.addEventListener('pointercancel', onUp);
    card.addEventListener('pointerleave', onLeave);

    const tick = (now: number) => {
      const dt = Math.min(0.032, (now - last) / 1000);
      last = now;

      if (!dragging) {
        const ay = -180 * s.y - 16 * s.vy;
        s.vy += ay * dt;
        s.y += s.vy * dt;

        const asa = -86 * s.sa - 7.4 * s.vsa;
        s.vsa += asa * dt;
        s.sa += s.vsa * dt;

        const aca = -112 * s.ca - 8.2 * s.vca - asa * 0.26;
        s.vca += aca * dt;
        s.ca += s.vca * dt;

        const tgtRy = s.tx * 9;
        const tgtRx = -s.ty * 7;
        const ary = -104 * (s.ry - tgtRy) - 8.4 * s.vry;
        const arx = -108 * (s.rx - tgtRx) - 8.8 * s.vrx;
        s.vry += ary * dt;
        s.ry += s.vry * dt;
        s.vrx += arx * dt;
        s.rx += s.vrx * dt;
      }

      const stretch = 1 + Math.max(-0.14, Math.min(0.22, s.y / 220));
      pend.style.transform = `translate3d(0, ${s.y.toFixed(2)}px, 0) rotate(${s.sa.toFixed(2)}deg)`;
      strap.style.transform = `scaleY(${stretch.toFixed(3)})`;
      card.style.transform = `rotateZ(${s.ca.toFixed(2)}deg) rotateY(${s.ry.toFixed(2)}deg) rotateX(${s.rx.toFixed(2)}deg)`;

      const gx = 50 + s.ry * 1.9 + s.ca * 0.8;
      const gy = 45 - s.rx * 2.1;
      const energy = Math.min(1, (Math.abs(s.ry) + Math.abs(s.ca) + Math.abs(s.rx)) / 22);
      card.style.setProperty('--gx', `${gx.toFixed(1)}%`);
      card.style.setProperty('--gy', `${gy.toFixed(1)}%`);
      card.style.setProperty('--sheen', (0.18 + energy * 0.6).toFixed(3));

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      kickRef.current = null;
      card.removeEventListener('pointerdown', onDown);
      card.removeEventListener('pointermove', onMove);
      card.removeEventListener('pointerup', onUp);
      card.removeEventListener('pointercancel', onUp);
      card.removeEventListener('pointerleave', onLeave);
    };
  }, []);

  useEffect(() => {
    if (ready && !prevReady.current) kickRef.current?.();
    prevReady.current = ready;
  }, [ready]);

  const seed = name ? `${name}|${cls}` : '';
  const avatarIdx = seed ? hash32(seed) % 18 : 0;
  const avCol = avatarIdx % 6;
  const avRow = Math.floor(avatarIdx / 6);
  const serial = name ? `#${String((hash32(seed) % 899) + 100)}` : '#---';
  const meta = [major, cls].filter(Boolean).join(' · ');

  return (
    <div className="ck-pendulum" ref={pendRef}>
      <div className="lanyard-strap ck-strap" ref={strapRef} aria-hidden="true">
        <span className="lanyard-strap-txt mono">TRAE · NTU</span>
      </div>

      <div className="lanyard-clasp" aria-hidden="true">
        <span className="lanyard-clasp-bar" />
        <span className="lanyard-clasp-neck" />
        <span className="lanyard-clasp-hook" />
      </div>

      <div className="lanyard-card ck-badge-card" ref={cardRef} data-accent={ready || undefined}>
        <div className="lanyard-foil" aria-hidden="true" />

        <div className="lanyard-top">
          <span className="lanyard-tag mono">TRAE PASS</span>
          <div className="lanyard-slot" aria-hidden="true" />
          <div className="lanyard-top-r">
            <span className="lanyard-pill mono" data-accent={ready || undefined}>{pillText}</span>
          </div>
        </div>

        <div className="lanyard-body">
          <header className="ck-badge-head">
            {name ? (
              <div
                className="ck-badge-ava"
                data-accent={ready || undefined}
                style={{ backgroundPosition: `${(avCol / 5) * 100}% ${(avRow / 2) * 100}%` }}
                aria-hidden="true"
              />
            ) : (
              <div className="ck-badge-ava ck-badge-ava-empty" aria-hidden="true">
                <BrandMark size={28} />
              </div>
            )}
            <div className="ck-badge-id">
              <h2 className="ck-badge-name" data-empty={!name || undefined}>{name || placeholder}</h2>
              <p className="ck-badge-meta" data-empty={!meta || undefined}>{meta || metaPh}</p>
            </div>
          </header>

          <div className="ck-badge-skills">
            {(skills.length ? skills : ['AI CODING', 'HACKATHON']).map((s) => (
              <span className="ck-badge-skill" data-real={skills.length > 0 || undefined} key={s}>{s}</span>
            ))}
          </div>

          <section className="ck-badge-box" data-ready={ready || undefined}>
            <div className="ck-badge-box-top">
              <div className="ck-badge-event">
                <i className="ck-badge-dot" data-ready={ready || undefined} />
                <strong className="mono">TRAE ON CAMPUS @ NTU</strong>
              </div>
              <span className="ck-badge-status mono" data-ready={ready || undefined}>{statusText}</span>
            </div>
            <p className="ck-badge-host">{host}</p>
          </section>
        </div>

        <footer className="lanyard-foot mono" aria-hidden="true">
          <span className="lanyard-serial">{serial}</span>
          <span className="lanyard-barcode" />
        </footer>
      </div>
    </div>
  );
}
