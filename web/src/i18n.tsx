import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ApiError, ls } from './api';
import type { Category, Keyword, Settings } from './types';

export type Lang = 'zh' | 'en';
const LANG_KEY = 'hk.lang';

type Ctx = { lang: Lang; setLang: (l: Lang) => void; toggle: () => void };
const LangCtx = createContext<Ctx>({ lang: 'zh', setLang: () => {}, toggle: () => {} });

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => (ls.get(LANG_KEY) === 'en' ? 'en' : 'zh'));
  const setLang = useCallback((l: Lang) => { setLangState(l); ls.set(LANG_KEY, l); }, []);
  const toggle = useCallback(() => setLang(lang === 'zh' ? 'en' : 'zh'), [lang, setLang]);
  useEffect(() => { document.documentElement.lang = lang === 'zh' ? 'zh-CN' : 'en'; }, [lang]);
  const value = useMemo(() => ({ lang, setLang, toggle }), [lang, setLang, toggle]);
  return <LangCtx.Provider value={value}>{children}</LangCtx.Provider>;
}
export const useLang = () => useContext(LangCtx);

type Vars = Record<string, string | number>;
const fill = (s: string, vars?: Vars) => (vars ? s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? '')) : s);

/** Tiny typed i18n: each chunk declares its own dictionary; keys are checked at compile time. */
export function createT<K extends string>(dict: { zh: Record<K, string>; en: Record<K, string> }) {
  return function useT() {
    const { lang } = useLang();
    return useCallback((key: K, vars?: Vars) => fill(dict[lang][key], vars), [lang]);
  };
}

/* ───────── Shared copy ───────── */
const zh = {
  'brand.name': 'TRAE on Campus @南通大学',
  'brand.sub': 'AI 编程黑客松',
  'brand.host': 'DeepLearner Club × TRAE',
  'cat.scene': '主题领域',
  'cat.action': '产品玩法',
  'cat.twist': '风格与加分',
  'phase.waiting': '即将开始',
  'phase.checkin': '签到中',
  'phase.teaming': '组队中',
  'phase.draw': '抽题进行中',
  'phase.build': '开发与提交',
  'phase.showcase': '路演展示',
  'common.loading': '加载中…',
  'common.cancel': '取消',
  'common.confirm': '确定',
  'common.save': '保存',
  'common.saved': '已保存',
  'common.close': '关闭',
  'common.back': '返回',
  'common.retry': '重试',
  'common.captain': '队长',
  'common.me': '我',
  'common.offline': '连接已断开，正在重连…',
  'common.needCheckin': '请先签到',
  'nav.universe': '选手宇宙',
  'nav.draw': '抽题',
  'nav.submit': '提交作品',
  'nav.interpret': '实时同声传译',
  'nav.interpretShort': '同传',
  'nav.gallery': '活动现场相册',
  'nav.galleryShort': '相册',
} as const;
type K = keyof typeof zh;
const en: Record<K, string> = {
  'brand.name': 'TRAE on Campus @南通大学',
  'brand.sub': 'AI Coding Hackathon · Nantong University',
  'brand.host': 'DeepLearner Club × TRAE',
  'cat.scene': 'Theme & Domain',
  'cat.action': 'Core Mechanic',
  'cat.twist': 'Style & Twist',
  'phase.waiting': 'Starting soon',
  'phase.checkin': 'Check-in open',
  'phase.teaming': 'Teaming up',
  'phase.draw': 'Topic draw open',
  'phase.build': 'Build & submit',
  'phase.showcase': 'Demos & showcase',
  'common.loading': 'Loading…',
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.save': 'Save',
  'common.saved': 'Saved',
  'common.close': 'Close',
  'common.back': 'Back',
  'common.retry': 'Retry',
  'common.captain': 'Captain',
  'common.me': 'Me',
  'common.offline': 'Connection lost — reconnecting…',
  'common.needCheckin': 'Please check in first',
  'nav.universe': 'Universe',
  'nav.draw': 'Draw',
  'nav.submit': 'Submit',
  'nav.interpret': 'Live Translation',
  'nav.interpretShort': 'Live',
  'nav.gallery': 'Event Gallery',
  'nav.galleryShort': 'Photos',
};
export const useT = createT<K>({ zh, en });

/* ───────── Keywords ───────── */
export const kwText = (k: Keyword, lang: Lang) => (lang === 'zh' ? k.zh || k.en : k.en || k.zh);
export const kwAlt = (k: Keyword, lang: Lang) => (lang === 'zh' ? k.en : k.zh);
export const catKey = (c: Category) => `cat.${c}` as const;

/* ───────── Phase derived from settings ───────── */
export type Phase = 'waiting' | 'checkin' | 'teaming' | 'draw' | 'build' | 'showcase';
export function phaseOf(s: Settings | null | undefined): Phase {
  if (!s) return 'waiting';
  if (s.screenMode === 'showcase' || s.showcaseOpen) return 'showcase';
  if (s.submissionOpen) return 'build';
  if (s.drawOpen) return 'draw';
  if (s.teamingOpen) return 'teaming';
  if (s.checkinOpen) return 'checkin';
  return 'waiting';
}

/* ───────── Backend error codes → both languages ───────── */
const ERR: Record<string, [zh: string, en: string]> = {
  NETWORK: ['网络不太通畅，请稍后再试', 'Network hiccup — please try again'],
  ALREADY_CHECKED_IN: ['这个姓名和班级已经签到过了，用下方“找回身份”继续', 'This name and class is already checked in — use “Recover” below'],
  CHECKIN_CLOSED: ['签到还没开放，或已经结束', 'Check-in is not open right now'],
  NOT_FOUND: ['没有找到对应的记录', 'Nothing found'],
  ALREADY_IN_TEAM: ['你已经在一支队伍里了', 'You are already in a team'],
  DUPLICATE_TEAM_NAME: ['这个队名已经被其他队伍使用了，请换一个', 'That team name is already taken — please choose another'],
  TEAM_LOCKED: ['队伍抽题后已锁定，如需调整请联系工作人员', 'The team is locked after drawing — ask staff for help'],
  TEAM_FULL: ['队伍已满（最多 2 人）', 'The team is full (2 people max)'],
  TARGET_IN_TEAM: ['对方已经有队友了', 'They already have a teammate'],
  NEED_TEAM: ['先给队伍起个名字，再发出邀请', 'Name your team first, then send the invite'],
  NOT_CAPTAIN: ['只有队长可以进行这个操作', 'Only the captain can do this'],
  TEAMING_CLOSED: ['组队环节还没开放，或已经结束', 'Teaming is not open right now'],
  DRAW_CLOSED: ['抽题还没开放，请留意现场主持人的提示', 'The draw is not open yet — watch for the host’s cue'],
  ALREADY_DRAWN: ['你的队伍已经抽过题了', 'Your team has already drawn'],
  NOT_DRAWN: ['请先完成抽题', 'Draw your keywords first'],
  NO_KEYWORDS: ['题库还没准备好，请联系工作人员', 'The keyword pool is not ready — ask staff'],
  SUBMISSION_CLOSED: ['作品提交还没开放，或已经截止', 'Submissions are not open right now'],
  COVER_REQUIRED: ['请上传一张封面截图', 'Please add a cover screenshot'],
  BAD_FILE: ['封面仅支持 JPG / PNG / WebP，且不超过 5MB', 'Cover must be JPG / PNG / WebP, up to 5 MB'],
  FILE_TOO_LARGE: ['图片太大了，请换一张不超过 5MB 的', 'The image is too large (5 MB max)'],
  BAD_URL: ['演示链接需要以 http:// 或 https:// 开头', 'The demo link must start with http:// or https://'],
  INVALID_JUDGE: ['评委链接无效或已作废，请联系工作人员', 'This judge link is invalid or revoked — ask staff'],
  BAD_SCORES: ['每一项都需要打分（0–10，步长 0.5）', 'Every criterion needs a score (0–10, steps of 0.5)'],
  BAD_PASSWORD: ['密码不正确', 'Wrong password'],
  RATE_LIMITED: ['操作太频繁，请稍等片刻', 'Too many attempts — wait a moment'],
  KEYWORD_IN_USE: ['该关键词已被抽中，不能删除，可改为停用', 'This keyword has been drawn — deactivate it instead of deleting'],
  BAD_WEIGHTS: ['各维度权重之和必须等于 100', 'Weights must add up to 100'],
  BAD_REQUEST: ['填写的内容有误，请检查后再试', 'Please check your input and try again'],
  INVITE_INVALID: ['这个邀请已经失效了', 'This invite is no longer valid'],
  DUPLICATE: ['已经存在相同的内容', 'That already exists'],
  BAD_IMAGE: ['封面仅支持 JPG / PNG / WebP 图片', 'Cover must be a JPG, PNG or WebP image'],
  PAYLOAD_TOO_LARGE: ['内容太大了，请压缩后再试', 'That is too large — please shrink it and retry'],
  ADMIN_DISABLED: ['服务器未配置管理员密码', 'No admin password is configured on the server'],
  CONFIRM_REQUIRED: ['请输入 RESET 确认', 'Type RESET to confirm'],
  INTERNAL: ['服务器开小差了，请稍后再试', 'Server error — please try again'],
  UNAUTHORIZED: ['身份已失效，请重新进入', 'Your session has expired — please sign in again'],
  FORBIDDEN: ['没有权限进行这个操作', 'You are not allowed to do this'],
  HTTP_401: ['身份已失效，请重新进入', 'Your session has expired — please sign in again'],
  HTTP_413: ['文件太大了', 'The file is too large'],
  HTTP_429: ['操作太频繁，请稍等片刻', 'Too many attempts — wait a moment'],
  HTTP_502: ['服务器正在重启，请稍后再试', 'The server is restarting — try again shortly'],
};
const FALLBACK: [string, string] = ['出了点问题，请稍后再试', 'Something went wrong — please try again'];

export function errText(e: unknown, lang: Lang): string {
  if (e instanceof ApiError) {
    const hit = ERR[e.code];
    // BAD_REQUEST carries a field-specific Chinese message from the server — more useful than ours.
    if (e.code === 'BAD_REQUEST' && lang === 'zh' && e.message) return e.message;
    if (hit) return hit[lang === 'zh' ? 0 : 1];
    // Unknown code: the server's Chinese message is the fallback for zh; generic text for en.
    if (lang === 'zh' && e.message) return e.message;
    return lang === 'zh' ? FALLBACK[0] : `${FALLBACK[1]} (${e.code})`;
  }
  return FALLBACK[lang === 'zh' ? 0 : 1];
}
export const errCode = (e: unknown) => (e instanceof ApiError ? e.code : '');
export const errStatus = (e: unknown) => (e instanceof ApiError ? e.status : 0);
