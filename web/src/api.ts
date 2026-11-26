import type {
  AdminJudge, AdminKeyword, AdminOverview, Category, Criterion, DrawEvent, DrawResult,
  InterpretAdminStatus, InterpretLine, InterpretPublicState, Invite, JudgeMe,
  Keyword, KeywordPool, Me, PublicParticipant, PublicTeam, Results, ScreeningResults, ScreeningVerdict, Settings, ShowcaseItem, State, Submission,
} from './types';

export const TOKEN_KEY = 'hk.token';
export const ADMIN_KEY = 'hk.admin';

const ls = {
  get(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } },
  set(k: string, v: string) { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del(k: string) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};
export const session = {
  token: () => ls.get(TOKEN_KEY),
  setToken: (t: string) => ls.set(TOKEN_KEY, t),
  clear: () => ls.del(TOKEN_KEY),
  admin: () => ls.get(ADMIN_KEY),
  setAdmin: (t: string) => ls.set(ADMIN_KEY, t),
  clearAdmin: () => ls.del(ADMIN_KEY),
};
export { ls };

export class ApiError extends Error {
  code: string;
  status: number;
  constructor(code: string, message: string, status: number) {
    super(message || code);
    this.code = code;
    this.status = status;
  }
}

type Auth = 'none' | 'p' | 'a' | { bearer: string };

function authHeader(auth: Auth): Record<string, string> {
  const tok = auth === 'p' ? session.token() : auth === 'a' ? session.admin() : auth === 'none' ? null : auth.bearer;
  return tok ? { Authorization: `Bearer ${tok}` } : {};
}

async function parseError(res: Response): Promise<ApiError> {
  let code = `HTTP_${res.status}`;
  let message = '';
  try {
    const j = await res.json();
    if (j && typeof j.error === 'string') code = j.error;
    if (j && typeof j.message === 'string') message = j.message;
  } catch { /* non-JSON error body */ }
  return new ApiError(code, message, res.status);
}

async function req<T>(method: string, path: string, auth: Auth = 'none', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      method,
      headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...authHeader(auth) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('NETWORK', '', 0);
  }
  if (!res.ok) throw await parseError(res);
  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** multipart upload with progress (fetch has no upload progress, so XHR). */
function upload<T>(path: string, form: FormData, onProgress?: (ratio: number) => void): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', path);
    const h = authHeader('p');
    Object.keys(h).forEach((k) => xhr.setRequestHeader(k, h[k]));
    xhr.upload.onprogress = (e) => { if (e.lengthComputable && onProgress) onProgress(e.loaded / e.total); };
    xhr.onerror = () => reject(new ApiError('NETWORK', '', 0));
    xhr.onload = () => {
      let j: any = null;
      try { j = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      if (xhr.status >= 200 && xhr.status < 300) resolve(j as T);
      else reject(new ApiError(j?.error || `HTTP_${xhr.status}`, j?.message || '', xhr.status));
    };
    xhr.send(form);
  });
}

export type CheckinBody = { name: string; major: string; className: string; skills: string[] };
type Session = { token: string; participant: PublicParticipant };

export const api = {
  state: () => req<State>('GET', '/api/state'),
  keywords: () => req<KeywordPool>('GET', '/api/keywords'),
  checkin: (b: CheckinBody) => req<Session>('POST', '/api/checkin', 'none', b),
  resume: (b: { name: string; className: string }) => req<Session>('POST', '/api/resume', 'none', b),
  participants: () => req<PublicParticipant[]>('GET', '/api/participants'),
  teams: () => req<PublicTeam[]>('GET', '/api/teams'),
  me: () => req<Me>('GET', '/api/me', 'p'),
  createTeam: (name: string) => req<PublicTeam>('POST', '/api/teams', 'p', { name }),
  renameTeam: (name: string) => req<PublicTeam>('PATCH', '/api/teams/mine', 'p', { name }),
  leaveTeam: () => req<unknown>('POST', '/api/teams/mine/leave', 'p', {}),
  invite: (toId: string) => req<Invite>('POST', '/api/invites', 'p', { toId }),
  acceptInvite: (id: string) => req<{ team: PublicTeam }>('POST', `/api/invites/${id}/accept`, 'p', {}),
  declineInvite: (id: string) => req<{ ok: true }>('POST', `/api/invites/${id}/decline`, 'p', {}),
  cancelInvite: (id: string) => req<{ ok: true }>('DELETE', `/api/invites/${id}`, 'p'),
  draw: () => req<DrawResult>('POST', '/api/teams/mine/draw', 'p', {}),
  submit: (form: FormData, onProgress?: (r: number) => void) =>
    upload<Submission>('/api/teams/mine/submission', form, onProgress),
  showcase: () => req<ShowcaseItem[]>('GET', '/api/showcase'),
  recentDraws: () => req<DrawEvent[]>('GET', '/api/draws/recent'),
  interpret: () => req<InterpretPublicState>('GET', '/api/interpret'),

  judge: {
    me: (token: string) => req<JudgeMe>('GET', '/api/judge/me', { bearer: token }),
    screen: (token: string, teamId: string, verdict: ScreeningVerdict | null) =>
      req<{ ok: true; verdict: ScreeningVerdict | null }>('PUT', `/api/judge/screenings/${teamId}`, { bearer: token }, { verdict }),
    score: (token: string, teamId: string, scores: Record<string, number>, comment: string) =>
      req<{ ok: true; total: number }>('PUT', `/api/judge/scores/${teamId}`, { bearer: token }, { scores, comment }),
  },

  admin: {
    login: (password: string) => req<{ token: string }>('POST', '/api/admin/login', 'none', { password }),
    overview: () => req<AdminOverview>('GET', '/api/admin/overview', 'a'),
    settings: (patch: Partial<Settings>) => req<Settings>('PATCH', '/api/admin/settings', 'a', patch),
    keywords: () => req<AdminKeyword[]>('GET', '/api/admin/keywords', 'a'),
    addKeyword: (category: Category, zh: string, en: string) =>
      req<Keyword>('POST', '/api/admin/keywords', 'a', { category, zh, en }),
    bulkKeywords: (category: Category, lines: string) =>
      req<Keyword[]>('POST', '/api/admin/keywords/bulk', 'a', { category, lines }),
    patchKeyword: (id: string, patch: Partial<Pick<Keyword, 'zh' | 'en' | 'active'>>) =>
      req<Keyword>('PATCH', `/api/admin/keywords/${id}`, 'a', patch),
    deleteKeyword: (id: string) => req<unknown>('DELETE', `/api/admin/keywords/${id}`, 'a'),
    putCriteria: (list: (Omit<Criterion, 'id'> & { id?: string })[]) =>
      req<Criterion[]>('PUT', '/api/admin/criteria', 'a', list),
    createJudge: (name: string) =>
      req<Pick<AdminJudge, 'id' | 'name' | 'token' | 'url'>>('POST', '/api/admin/judges', 'a', { name }),
    revokeJudge: (id: string, dropScores: boolean) =>
      req<unknown>('POST', `/api/admin/judges/${id}/revoke`, 'a', { dropScores }),
    results: () => req<Results>('GET', '/api/admin/results', 'a'),
    screening: () => req<ScreeningResults>('GET', '/api/admin/screening', 'a'),
    setFinalists: (teamIds: string[]) => req<{ finalists: string[] }>('PUT', '/api/admin/finalists', 'a', { teamIds }),
    patchParticipant: (id: string, patch: Partial<Pick<PublicParticipant, 'name' | 'major' | 'className' | 'skills'>>) =>
      req<unknown>('PATCH', `/api/admin/participants/${id}`, 'a', patch),
    deleteParticipant: (id: string) => req<unknown>('DELETE', `/api/admin/participants/${id}`, 'a'),
    patchTeam: (id: string, patch: { name?: string; captainId?: string }) =>
      req<unknown>('PATCH', `/api/admin/teams/${id}`, 'a', patch),
    removeMember: (id: string, participantId: string) =>
      req<unknown>('POST', `/api/admin/teams/${id}/remove-member`, 'a', { participantId }),
    addMember: (id: string, participantId: string) =>
      req<unknown>('POST', `/api/admin/teams/${id}/add-member`, 'a', { participantId }),
    redraw: (id: string) => req<unknown>('POST', `/api/admin/teams/${id}/redraw`, 'a', {}),
    deleteTeam: (id: string) => req<unknown>('DELETE', `/api/admin/teams/${id}`, 'a'),
    deleteSubmission: (teamId: string) => req<unknown>('DELETE', `/api/admin/submissions/${teamId}`, 'a'),
    reset: (keepJudges: boolean) => req<unknown>('POST', '/api/admin/reset', 'a', { confirm: 'RESET', keepJudges }),
    interpret: {
      status: () => req<InterpretAdminStatus>('GET', '/api/admin/interpret', 'a'),
      saveConfig: (patch: { apiKey?: string; baseUrl?: string; model?: string; sourceLang?: string; targetLang?: string; glossary?: string; replacements?: string }) =>
        req<InterpretAdminStatus>('PATCH', '/api/admin/interpret/config', 'a', patch),
      start: () => req<InterpretAdminStatus>('POST', '/api/admin/interpret/start', 'a', {}),
      stop: () => req<InterpretAdminStatus>('POST', '/api/admin/interpret/stop', 'a', {}),
      manual: (source: string, translation: string) =>
        req<InterpretLine>('POST', '/api/admin/interpret/manual', 'a', { source, translation }),
      clear: () => req<{ ok: true }>('DELETE', '/api/admin/interpret/lines', 'a'),
      async pushAudio(pcm: ArrayBuffer) {
        const res = await fetch('/api/admin/interpret/audio', {
          method: 'POST',
          headers: { ...authHeader('a'), 'content-type': 'application/octet-stream' },
          body: pcm,
        });
        if (!res.ok) throw await parseError(res);
        return res.json() as Promise<{ ok: boolean; live: boolean; connected?: boolean; taskStarted?: boolean; lastError?: string }>;
      },
    },
    /** CSV needs the Bearer header, so fetch → blob → download. */
    async exportCsv(type: 'participants' | 'teams' | 'screening' | 'results') {
      const res = await fetch(`/api/admin/export.csv?type=${type}`, { headers: authHeader('a') });
      if (!res.ok) throw await parseError(res);
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `hackathon-${type}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
  },
};
