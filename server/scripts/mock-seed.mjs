#!/usr/bin/env node
// Seed 60 mock participants (+ teams) through the PUBLIC API only.
//   node scripts/mock-seed.mjs https://8.133.236.193 [--fast]
// Resumable: everything created is recorded in scripts/.mock-ids.json; re-running skips what exists.
// Remove with scripts/mock-clean.mjs.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const BASE = (process.argv[2] || process.env.BASE_URL || 'http://127.0.0.1:4100').replace(/\/+$/, '');
const FAST = process.argv.includes('--fast');
const SPREAD_MS = FAST ? 0 : 30_000;
const IDS_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '.mock-ids.json');

// [name, major, className, skills]
const PEOPLE = [
  ['陈思远', '计算机科学与技术', '计科231', ['前端', 'React', '交互设计']],
  ['林雨桐', '软件工程', '软工221', ['后端', 'Node.js']],
  ['王浩然', '电子信息工程', '电信232', ['嵌入式', '硬件', 'Arduino', 'PCB']],
  ['张可欣', '数字媒体技术', '数媒231', ['UI 设计', '动效', 'Figma']],
  ['刘子轩', '临床医学', '临医221', ['医学知识', '用户访谈']],
  ['赵一诺', '纺织工程', '纺织231', ['材料', '产品思维']],
  ['黄嘉怡', '建筑学', '建筑221', ['空间设计', '建模', '手绘']],
  ['周明哲', '英语', '英语231', ['文案', '英文路演']],
  ['吴欣妍', '法学', '法学222', ['合规', '产品文档']],
  ['徐天宇', '经济学', '经济231', ['数据分析', '商业模式', 'Excel']],
  ['孙梦琪', '艺术设计', '艺设221', ['插画', '品牌视觉', '海报']],
  ['马俊杰', '计算机科学与技术', '计科222', ['算法', 'Python', '机器学习', 'PyTorch', 'LLM 应用']],
  ['朱语嫣', '软件工程', '软工231', ['测试', '项目管理']],
  ['胡博文', '医学', '医学231', ['科研', '统计']],
  ['郭晓雯', '数字媒体技术', '数媒222', ['视频剪辑', 'AE', '3D']],
  ['何俊熙', '电子信息工程', '电信221', ['信号处理', 'MATLAB']],
  ['高诗涵', '计算机科学与技术', '计科232', ['小程序', 'Vue', 'TypeScript']],
  ['罗宇航', '软件工程', '软工222', ['DevOps', 'Docker', 'Linux']],
  ['梁静怡', '经济学', '经济221', ['市场调研', '用户增长']],
  ['宋子墨', '建筑学', '建筑231', ['Rhino', '参数化设计']],
  ['郑雅琳', '英语', '英语221', ['翻译', '演讲']],
  ['谢承泽', '法学', '法学231', ['辩论', '逻辑']],
  ['韩若曦', '艺术设计', '艺设232', ['UI 设计', '品牌']],
  ['唐逸飞', '计算机科学与技术', '计科221', ['全栈', 'Go', 'PostgreSQL', 'Redis']],
  ['冯紫萱', '临床医学', '临医231', ['健康科普']],
  ['于晨阳', '纺织工程', '纺织221', ['可穿戴', '传感器', '3D 打印']],
  ['董欣然', '数字媒体技术', '数媒232', ['游戏设计', 'Unity']],
  ['萧景行', '电子信息工程', '电信231', ['物联网', 'ESP32']],
  ['程沐阳', '软件工程', '软工232', ['Android', 'Kotlin']],
  ['曹佳琪', '经济学', '经济232', ['财务模型', 'PPT']],
  ['袁浩宇', '计算机科学与技术', '计科233', ['网络安全', 'CTF']],
  ['邓晓萌', '艺术设计', '艺设231', ['摄影', '排版']],
  ['许云帆', '医学', '医学221', ['生物信息', 'R 语言']],
  ['傅思琪', '英语', '英语232', ['内容运营', '社媒']],
  ['沈奕辰', '建筑学', '建筑232', ['可视化', 'Blender']],
  ['曾雨萱', '法学', '法学221', ['知识产权']],
  ['彭俊宇', '软件工程', '软工233', ['iOS', 'Swift', 'SwiftUI']],
  ['吕安琪', '数字媒体技术', '数媒221', ['动效', 'Lottie']],
  ['苏铭轩', '电子信息工程', '电信222', ['FPGA', 'Verilog']],
  ['蒋诗雨', '临床医学', '临医232', ['护理流程', '用户研究']],
  ['蔡子豪', '计算机科学与技术', '计科234', ['Prompt 工程', 'Agent', 'RAG']],
  ['贾欣怡', '经济学', '经济222', ['调研', '定价策略']],
  ['丁一鸣', '纺织工程', '纺织232', ['智能面料']],
  ['魏佳宁', '艺术设计', '艺设222', ['角色设计', '漫画', '周边设计']],
  ['薛晨曦', '软件工程', '软工223', ['数据库', 'SQL']],
  ['叶清扬', '英语', '英语222', ['口译']],
  ['阎书瑶', '医学', '医学232', ['医学影像']],
  ['潘宇哲', '计算机科学与技术', '计科224', ['Rust', 'WebAssembly', '性能优化']],
  ['杜若彤', '数字媒体技术', '数媒233', ['声音设计']],
  ['戴子健', '电子信息工程', '电信233', ['无人机', '控制算法']],
  ['夏梓涵', '法学', '法学232', ['隐私政策', '合同']],
  ['钟睿', '建筑学', '建筑222', ['城市研究']],
  ['汪雪', '经济学', '经济233', ['产品经理']],
  ['田野', '软件工程', '软工224', ['前端', 'CSS']],
  ['任萱', '艺术设计', '艺设233', ['字体设计']],
  ['姜皓', '计算机科学与技术', '计科225', ['后端']],
  ['Emily Johnson', '英语', '留学生231', ['Presentation', 'Storytelling', 'Copywriting']],
  ['Ahmed Hassan', '计算机科学与技术', '留学生221', ['Data Science', 'Vision Model', 'Python']],
  ['Lucas Martin', '建筑学', '留学生232', ['Architecture', 'Sketching']],
  ['Priya Sharma', '临床医学', '留学生222', ['Clinical R&D', 'Data Viz', 'Healthcare', 'Statistics', 'Prototyping']],
];

const PAIR_TEAMS = [
  '星火燎原', '南通夜猫子', 'Byte Busters', '食堂排队终结者', '不会写代码的我们', 'Midnight Debuggers',
  '啟东海风', '濠河边的灵感', 'Quick Brown Foxes Go', '量子豆浆', '图书馆三楼靠窗', 'Null Pointer Club',
  '十二点前不睡觉', '赛博纺织厂', '一键三连', 'Hello 南通', '临床思维小组', 'Pixel & Pulse',
];
const SOLO_TEAMS = [
  '独行侠', 'One Person Army Lab', '孤勇者', 'Solo Leveling', '还在找队友', '一个人也要发光', 'Lone Wolf Labs', '再来一个人就满了',
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const load = () => { try { return JSON.parse(fs.readFileSync(IDS_FILE, 'utf8')); } catch { return { base: BASE, participants: [], teams: [] }; } };
const ids = load();
if (ids.base && ids.base !== BASE) { console.error(`.mock-ids.json belongs to ${ids.base}; refusing to mix with ${BASE}`); process.exit(1); }
ids.base = BASE;
const save = () => fs.writeFileSync(IDS_FILE, JSON.stringify(ids, null, 2));

async function api(method, url, { token, body } = {}) {
  const headers = {};
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

// ---- 1. check-ins, spread over ~30s
const gap = Math.floor(SPREAD_MS / PEOPLE.length);
let created = 0;
for (const [name, major, className, skills] of PEOPLE) {
  if (ids.participants.some((p) => p.name === name && p.className === className)) continue;
  const r = await api('POST', '/api/checkin', { body: { name, major, className, skills } });
  if (r.status === 200) {
    ids.participants.push({ id: r.data.participant.id, token: r.data.token, name, className });
    save(); created++;
    process.stdout.write(`\r签到 ${ids.participants.length}/${PEOPLE.length}`);
  } else {
    console.warn(`\n跳过 ${name}/${className}: ${r.status} ${r.data.error}`);
  }
  if (gap) await sleep(gap);
}
console.log(`\n新签到 ${created} 人，共 ${ids.participants.length} 个 mock 选手`);

// ---- 2. teams (captain creates → invites partner → partner accepts)
const P = ids.participants;
const hasTeam = (name) => ids.teams.some((t) => t.name === name);
for (let i = 0; i < PAIR_TEAMS.length; i++) {
  const name = PAIR_TEAMS[i]; const cap = P[i * 2]; const mate = P[i * 2 + 1];
  if (!cap || !mate || hasTeam(name)) continue;
  const t = await api('POST', '/api/teams', { token: cap.token, body: { name } });
  if (t.status !== 200) { console.warn(`建队失败 ${name}: ${t.data.error}`); continue; }
  ids.teams.push({ id: t.data.id, name }); save();
  const inv = await api('POST', '/api/invites', { token: cap.token, body: { toId: mate.id } });
  const acc = inv.status === 200 ? await api('POST', `/api/invites/${inv.data.id}/accept`, { token: mate.token }) : inv;
  if (acc.status !== 200) console.warn(`组队失败 ${name}: ${acc.data.error}`);
  if (!FAST) await sleep(300);
}
const soloStart = PAIR_TEAMS.length * 2;
for (let i = 0; i < SOLO_TEAMS.length; i++) {
  const name = SOLO_TEAMS[i]; const cap = P[soloStart + i];
  if (!cap || hasTeam(name)) continue;
  const t = await api('POST', '/api/teams', { token: cap.token, body: { name } });
  if (t.status !== 200) { console.warn(`建队失败 ${name}: ${t.data.error}`); continue; }
  ids.teams.push({ id: t.data.id, name }); save();
  if (!FAST) await sleep(300);
}

const teams = (await api('GET', '/api/teams')).data;
const mine = teams.filter((t) => ids.teams.some((x) => x.id === t.id));
console.log(`mock 队伍 ${mine.length}（双人 ${mine.filter((t) => t.members.length === 2).length}，单人 ${mine.filter((t) => t.members.length === 1).length}），未组队 ${P.length - soloStart - SOLO_TEAMS.length} 人`);
console.log(`ids → ${IDS_FILE}`);
