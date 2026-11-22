#!/usr/bin/env node
// Remove exactly the mock participants/teams recorded in scripts/.mock-ids.json via the admin API.
//   ADMIN_PASSWORD=... node scripts/mock-clean.mjs [BASE_URL]
// Real data is untouched: only ids from the file are deleted; a mock team is deleted only if
// every remaining member is a mock participant.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const IDS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.mock-ids.json');
if (!fs.existsSync(IDS_FILE)) { console.log('no .mock-ids.json — nothing to clean'); process.exit(0); }
const ids = JSON.parse(fs.readFileSync(IDS_FILE, 'utf8'));
const BASE = (process.argv[2] || ids.base || process.env.BASE_URL).replace(/\/+$/, '');
const PW = process.env.ADMIN_PASSWORD;
if (!PW) { console.error('set ADMIN_PASSWORD in the environment'); process.exit(1); }

async function api(method, url, { token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

const login = await api('POST', '/api/admin/login', { body: { password: PW } });
if (login.status !== 200) { console.error(`admin login failed: ${login.data.error}`); process.exit(1); }
const token = login.data.token;

const mockIds = new Set(ids.participants.map((p) => p.id));
const teams = (await api('GET', '/api/teams')).data;
let teamsDeleted = 0;
for (const t of teams) {
  if (!ids.teams.some((x) => x.id === t.id)) continue;
  if (t.members.some((m) => !mockIds.has(m.id))) { console.warn(`保留队伍 ${t.name}：含真实选手，仅移除 mock 成员`); continue; }
  if ((await api('DELETE', `/api/admin/teams/${t.id}`, { token })).status === 200) teamsDeleted++;
}
let pDeleted = 0; let missing = 0;
for (const p of ids.participants) {
  const r = await api('DELETE', `/api/admin/participants/${p.id}`, { token });
  if (r.status === 200) pDeleted++; else if (r.status === 404) missing++; else console.warn(`删除 ${p.name} 失败: ${r.status} ${r.data.error}`);
}
console.log(`已删除 mock 选手 ${pDeleted}（已不存在 ${missing}），mock 队伍 ${teamsDeleted}`);
fs.renameSync(IDS_FILE, IDS_FILE.replace(/\.json$/, `.cleaned-${Date.now()}.json`));
console.log((await api('GET', '/api/state')).data.counts);
