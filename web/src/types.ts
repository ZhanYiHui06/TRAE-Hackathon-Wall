export type Category = 'scene' | 'action' | 'twist';
export const CATEGORIES: Category[] = ['scene', 'action', 'twist'];

export type Keyword = { id: string; category: Category; zh: string; en: string; active: boolean };
export type DrawResult = { scene: Keyword; action: Keyword; twist: Keyword; drawnAt: number };
export type KeywordPool = Record<Category, Keyword[]>;

export type PublicParticipant = {
  id: string; name: string; major: string; className: string; skills: string[];
  teamId: string | null; teamName: string | null; createdAt: number;
};

export type PublicTeam = {
  id: string; name: string; captainId: string;
  members: { id: string; name: string; isCaptain: boolean }[];
  keywords: DrawResult | null;
  hasSubmission: boolean; createdAt: number;
};

export type Submission = {
  teamId: string; title: string; description: string; demoUrl: string;
  coverUrl: string; updatedAt: number;
};

export type TeamWithSubmission = PublicTeam & { submission: Submission | null };

export type Invite = {
  id: string; teamId: string; teamName: string;
  fromId: string; fromName: string; toId: string; toName: string;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled'; createdAt: number;
};

export type JudgeStage = 'screening' | 'finals';
export type ScreeningVerdict = 'pass' | 'maybe' | 'reject';

export type Settings = {
  checkinOpen: boolean; teamingOpen: boolean; drawOpen: boolean;
  submissionOpen: boolean; showcaseOpen: boolean;
  judgeStage: JudgeStage;
};

export type Counts = { participants: number; teams: number; drawn: number; submitted: number };
export type State = { settings: Settings; counts: Counts };

export type Criterion = { id: string; nameZh: string; nameEn: string; descZh: string; descEn: string; weight: number };

export type Me = {
  participant: PublicParticipant;
  team: TeamWithSubmission | null;
  invitesIn: Invite[];
  invitesOut: Invite[];
};

export type DrawEvent = { teamId: string; teamName: string; members: string[]; keywords: DrawResult };

export type ShowcaseItem = {
  teamId: string; teamName: string; members: string[]; keywords: DrawResult;
  title: string; description: string; demoUrl: string; coverUrl: string;
};

export type JudgeTeam = {
  teamId: string; teamName: string; members: string[];
  keywords: DrawResult | null; submission: Submission | null;
  myScores: Record<string, number> | null; comment: string;
  myVerdict: ScreeningVerdict | null;
  isFinalist: boolean;
};
export type JudgeMe = {
  judge: { id: string; name: string };
  stage: JudgeStage;
  finalists: string[];
  criteria: Criterion[];
  teams: JudgeTeam[];
};

export type AdminJudge = {
  id: string; name: string; token: string; url: string; revoked: boolean;
  scoredCount: number; screenedCount: number; createdAt: number;
};
export type AdminOverview = {
  settings: Settings; counts: Counts;
  participants: PublicParticipant[]; teams: TeamWithSubmission[];
  judges: AdminJudge[]; criteria: Criterion[];
  finalists: string[];
};
export type AdminKeyword = Keyword & { drawCount: number };
export type ScreeningRow = {
  rank: number; teamId: string; teamName: string; title: string; members: string[]; coverUrl: string;
  passCount: number; maybeCount: number; rejectCount: number; voteCount: number; points: number;
  isFinalist: boolean;
  perJudge: Record<string, ScreeningVerdict | null>;
};
export type ScreeningResults = {
  judges: { id: string; name: string }[];
  finalists: string[];
  rows: ScreeningRow[];
};
export type ResultRow = {
  rank: number; teamId: string; teamName: string; title: string; members: string[];
  judgeCount: number; avgTotal: number;
  perCriterion: Record<string, number>; perJudge: Record<string, number | null>;
};
export type Results = { criteria: Criterion[]; judges: { id: string; name: string }[]; rows: ResultRow[] };

export type InterpretLine = { id: string; source: string; translation: string; createdAt: number };
export type InterpretDraft = { sentenceId: string; source: string; translation: string; createdAt: number };
export type InterpretStateEvent = { live: boolean; connected: boolean; sourceLang: string; targetLang: string };
export type InterpretPublicState = InterpretStateEvent & { lines: InterpretLine[]; draft: InterpretDraft | null };
export type InterpretAdminStatus = InterpretStateEvent & {
  taskStarted: boolean;
  hasApiKey: boolean;
  maskedKey: string;
  baseUrl: string;
  model: string;
  glossary: string;
  replacements: string;
  lastError: string;
  lineCount: number;
  recentLines: InterpretLine[];
  draft: InterpretDraft | null;
};
