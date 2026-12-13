// Fictional demo data. Every name, class, team, project, score and subtitle here is invented:
// nothing comes from the real event archive.

const SURNAMES = ['林', '许', '沈', '顾', '叶', '苏', '陆', '程', '江', '韩', '宋', '唐', '方', '白', '温', '季', '秦', '夏', '纪', '乔', '贺', '容'];
const GIVEN = ['星野', '若溪', '一帆', '知夏', '明川', '听澜', '书言', '予安', '景行', '南乔', '亦舟', '清和', '晚晴', '思齐', '栖迟', '沐阳', '初禾', '远山', '星河', '映雪', '归帆', '未央'];

const MAJORS = [
  ['计算机科学与技术', '计科', ['前端', 'React', 'TypeScript']],
  ['软件工程', '软工', ['后端', 'Node.js', '数据库']],
  ['数字媒体技术', '数媒', ['UI 设计', '动效', 'Figma']],
  ['电子信息工程', '电信', ['嵌入式', '硬件']],
  ['人工智能', '智能', ['Prompt', 'Python', '模型调用']],
  ['视觉传达设计', '视传', ['插画', '品牌', '排版']],
  ['市场营销', '营销', ['用户调研', '路演']],
  ['汉语言文学', '汉语言', ['文案', '故事策划']],
  ['英语', '英语', ['英文路演', '翻译']],
  ['统计学', '统计', ['数据分析', '可视化']],
  ['工业设计', '工设', ['产品思维', '原型']],
];

/** 44 invented participants, deterministic so every visitor sees the same starting wall. */
export function makePeople() {
  const out = [];
  for (let i = 0; i < 44; i++) {
    const name = SURNAMES[i % SURNAMES.length] + GIVEN[(i * 7 + Math.floor(i / SURNAMES.length) * 3) % GIVEN.length];
    const [major, short, skills] = MAJORS[(i * 5) % MAJORS.length];
    const className = `${short}${23 + (i % 3)}${1 + (i % 2)}`;
    out.push({ name, major, className, skills: skills.slice(0, 2 + (i % 2)) });
  }
  return out;
}

// [teamName, [scene, action, twist], title, description] — keyword indices into keywords.json
export const PROJECTS = [
  ['夜猫子联盟', [0, 5, 1], '通宵 OS', '把期末复习做成一台终端风"操作系统"，每完成一个知识点就能解锁新命令，连续打卡还会触发隐藏彩蛋。'],
  ['今天吃什么', [2, 2, 7], '饭搭子盲盒', '不知道吃什么？摇一摇抽一张食堂盲盒卡，附带同学匿名打分和排队时长预测，高饱和配色看着就饿。'],
  ['番茄炒蛋', [3, 3, 6], '专注小苗', '每专注 25 分钟，桌面上的小苗就长高一点；中途切走 App 它会蔫掉。温柔地陪你把时间种回来。'],
  ['情绪气象站', [4, 4, 2], '心情天气图', '用手账风的天气图标记录每天的情绪，月底自动生成一张"心情气象图"，帮你看见自己的情绪规律。'],
  ['操场十圈', [5, 5, 5], 'HP 跑者', '把每天的运动量换算成 HP 和 XP，偷懒会掉血，坚持会升级。和室友组队还能打"周末 Boss 战"。'],
  ['省钱小分队', [6, 4, 3], '月底不吃土', '极简风的记账仪表盘，拍小票自动分类，提前一周预测你会不会"吃土"，并给出温和的省钱建议。'],
  ['破冰船', [7, 6, 4], '社恐模拟器', '一个嘴有点毒的 AI 陪你演练开学自我介绍、小组讨论和加好友，演砸了它会毫不留情地吐槽。'],
  ['图书馆占座', [1, 7, 0], '座位雷达', '像素风的图书馆实时座位小工具，三秒看到哪一层还有空位，顺便提醒你占座超时会被"清场"。'],
  ['考研搭子', [0, 1, 6], '研友匹配', '根据目标院校、作息和薄弱科目帮你匹配学习搭子，匹配成功后两人共享一盏"晚安台灯"。'],
  ['食堂探长', [2, 4, 0], '窗口排行榜', '像素复古风的食堂窗口排行榜，按口味、分量和性价比实时投票，每周评出"最受欢迎窗口"。'],
  ['时间管理局', [3, 6, 1], '拖延症审判庭', '一款终端风的互动剧情：你是被告"拖延症"，要在法庭上为自己辩护，结局取决于你今天真正完成了几件事。'],
  ['晚安电台', [4, 0, 6], '树洞电台', '睡前和温柔的 AI 电台主播聊几句，它会记住你最近在意的事，并为你挑一首今晚的歌。'],
  ['肌肉记忆', [5, 2, 7], '运动抽卡机', '不知道今天练什么？抽一张运动卡：可能是 20 个深蹲，也可能是去操场看一次日落。'],
  ['理财实验室', [6, 6, 5], '第一桶金', '模拟大学四年的收支人生：兼职、奖学金、换手机……每个选择都会影响你的"财务 HP"。'],
  ['社团雷达', [7, 1, 3], '社团相亲角', '回答五个问题，为你匹配最合拍的三个社团，附上真实活动频率和"入坑成本"。'],
  ['校园漫游者', [1, 3, 2], '校园集邮册', '走到校园里的打卡点就能收集一枚手绘邮票，集齐一个片区还能解锁那里的小故事。'],
  ['错题本', [0, 7, 4], '错题毒舌君', '拍一道错题，十秒给出讲解，外加一句扎心但好笑的点评，保证你下次不会再错。'],
  ['早八战士', [3, 5, 7], '早八生存挑战', '连续七天准时到早八教室就能点亮一整面霓虹墙，迟到一次就要重新开始。'],
];

// Teams that formed but did not submit (some not even drawn yet), so the wall looks mid-event.
export const EXTRA_TEAMS = ['代码与咖啡', '两个人的黑客松', '灵感枯竭中', '还没想好名字'];

export const JUDGES = ['示例评委 A', '示例评委 B', '示例评委 C', '示例评委 D'];
export const DEMO_JUDGE_TOKEN = 'j_demo_judge_token_000000001';

export const JUDGE_COMMENTS = [
  '关键词用得很巧，现场演示流畅，建议后续补一下新手引导。',
  '视觉完成度很高，交互细节用心。',
  '想法有意思，但核心流程还可以再打磨。',
  '路演节奏把控得好，问答环节也很从容。',
  '数据可视化部分是亮点，建议增加分享功能。',
  '风格和主题结合得很自然，很想马上用起来。',
];

export const INTERPRET_LINES = [
  ['大家好，欢迎来到 AI Coding 黑客松示例现场。', 'Hello everyone, and welcome to this AI Coding Hackathon demo.'],
  ['今天每支队伍会抽取三个关键词，作为作品的创作方向。', 'Today each team will draw three keywords as the creative direction for their project.'],
  ['关键词分别来自主题领域、产品玩法和风格加分三个类别。', 'The keywords come from three categories: theme, gameplay, and style bonus.'],
  ['开发时间一共六个小时，请大家合理安排节奏。', 'You have six hours of build time, so please pace yourselves.'],
  ['提交作品时需要上传封面、填写简介和 Demo 链接。', 'When submitting, please upload a cover, write a short description and add a demo link.'],
  ['评委会从创意、完成度、体验和路演四个维度打分。', 'Judges will score on creativity, completeness, experience and pitch.'],
  ['现在开始路演，每支队伍有三分钟时间。', 'Pitches start now. Each team has three minutes.'],
  ['感谢所有参赛同学，期待你们的作品！', 'Thank you to all participants. We look forward to your projects!'],
];

const PALETTES = [
  ['#0f172a', '#22d3ee', '#a78bfa'], ['#1e1b4b', '#f472b6', '#facc15'], ['#052e16', '#4ade80', '#a3e635'],
  ['#3b0764', '#c084fc', '#38bdf8'], ['#431407', '#fb923c', '#fde047'], ['#0c4a6e', '#38bdf8', '#f0abfc'],
];
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Generated abstract cover (16:10) as a data URL: no real project screenshots are used. */
export function coverSvg(title, i) {
  const [bg, a, b] = PALETTES[i % PALETTES.length];
  const cx = 200 + ((i * 137) % 900); const cy = 120 + ((i * 89) % 500);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1280" height="800" viewBox="0 0 1280 800">
<defs><radialGradient id="g" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="${a}" stop-opacity=".9"/><stop offset="1" stop-color="${a}" stop-opacity="0"/></radialGradient>
<radialGradient id="h" cx="50%" cy="50%" r="60%"><stop offset="0" stop-color="${b}" stop-opacity=".8"/><stop offset="1" stop-color="${b}" stop-opacity="0"/></radialGradient>
<pattern id="p" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="#fff" stroke-opacity=".06"/></pattern></defs>
<rect width="1280" height="800" fill="${bg}"/><rect width="1280" height="800" fill="url(#p)"/>
<circle cx="${cx}" cy="${cy}" r="420" fill="url(#g)"/><circle cx="${1280 - cx}" cy="${800 - cy}" r="380" fill="url(#h)"/>
<rect x="96" y="560" width="${Math.min(1088, 120 + [...title].length * 92)}" height="150" rx="24" fill="#000" fill-opacity=".35"/>
<text x="140" y="662" font-family="system-ui,-apple-system,'PingFang SC',sans-serif" font-size="80" font-weight="700" fill="#fff">${esc(title)}</text>
<text x="140" y="140" font-family="ui-monospace,Menlo,monospace" font-size="28" fill="#fff" fill-opacity=".7">DEMO PROJECT · ${String(i + 1).padStart(2, '0')}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
