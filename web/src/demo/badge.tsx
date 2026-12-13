import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { DEMO_ADMIN_PASSWORD, DEMO_JUDGE_TOKEN, resetDemo } from './server.js';

const LINKS: [string, string, string?][] = [
  ['作品展廊', '/showcase'],
  ['签到 → 组队 → 抽题 → 提交', '/checkin'],
  ['选手宇宙', '/universe'],
  ['投影大屏', '/screen/universe'],
  ['同传字幕回顾', '/interpret'],
  ['评委工作台', `/judge/${DEMO_JUDGE_TOKEN}`],
  ['管理后台', '/admin', `密码 ${DEMO_ADMIN_PASSWORD}`],
];

function Badge() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const box: React.CSSProperties = {
    position: 'fixed', left: 12, bottom: 12, zIndex: 2147483000, fontFamily: 'system-ui,-apple-system,"PingFang SC",sans-serif',
    fontSize: 13, color: '#e5e7eb', maxWidth: 'calc(100vw - 24px)',
  };
  const card: React.CSSProperties = {
    background: 'rgba(10,12,18,.92)', border: '1px solid rgba(255,255,255,.14)', borderRadius: 14,
    boxShadow: '0 10px 30px rgba(0,0,0,.4)', backdropFilter: 'blur(10px)', WebkitBackdropFilter: 'blur(10px)',
  };
  return (
    <div style={box}>
      {open && (
        <div style={{ ...card, padding: 14, marginBottom: 8, width: 280 }}>
          <div style={{ fontWeight: 700, marginBottom: 4 }}>这是一个演示版</div>
          <div style={{ color: '#9ca3af', lineHeight: 1.5, marginBottom: 10 }}>
            页面上的选手、队伍、作品和评分全部是虚构的。你的签到、组队、提交和打分只保存在这个浏览器里，其他人看不到。
          </div>
          {LINKS.map(([label, href, hint]) => (
            <a key={href} href={href} style={{ display: 'flex', justifyContent: 'space-between', gap: 8, padding: '6px 8px', borderRadius: 8, color: '#e5e7eb', textDecoration: 'none' }}
              onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,.08)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent'; }}>
              <span>{label}</span>{hint && <span style={{ color: '#4ade80', fontFamily: 'ui-monospace,Menlo,monospace' }}>{hint}</span>}
            </a>
          ))}
          <button type="button" disabled={busy}
            onClick={async () => {
              setBusy(true);
              try { localStorage.removeItem('hk.token'); localStorage.removeItem('hk.admin'); } catch { /* ignore */ }
              await resetDemo();
              window.location.href = '/';
            }}
            style={{ marginTop: 10, width: '100%', padding: '8px 10px', borderRadius: 8, border: '1px solid rgba(255,255,255,.18)', background: 'transparent', color: '#fca5a5', cursor: 'pointer', font: 'inherit' }}>
            {busy ? '正在重置…' : '重置演示数据'}
          </button>
        </div>
      )}
      <button type="button" onClick={() => setOpen((v) => !v)}
        style={{ ...card, padding: '7px 12px', color: '#e5e7eb', cursor: 'pointer', font: 'inherit', display: 'flex', alignItems: 'center', gap: 6 }}>
        <span style={{ width: 8, height: 8, borderRadius: 4, background: '#4ade80', display: 'inline-block' }} />
        演示版{open ? ' · 收起' : ' · 导览'}
      </button>
    </div>
  );
}

export function mountDemoBadge() {
  const el = document.createElement('div');
  el.id = 'demo-badge';
  document.body.appendChild(el);
  createRoot(el).render(<Badge />);
}
