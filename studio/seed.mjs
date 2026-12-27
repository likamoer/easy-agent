// 片场 · 首次启动时的种子数据
// 所有带 sample: true 的条目都是虚构示例，只用来演示每个阶段长什么样；总览页可一键清空。

import { STAGES, SAMPLE_RULES } from './playbook.mjs';

const pad2 = (n) => String(n).padStart(2, '0');

export function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addDays(d, n) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() + n);
  return x;
}

function weekStart(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const dow = (x.getDay() + 6) % 7; // Monday = 0
  x.setDate(x.getDate() - dow);
  return x;
}

/** 之前的阶段全部打勾，当前阶段打勾前 partial 项 */
function checksUpTo(stageId, partial = 0) {
  const checks = {};
  for (const st of STAGES) {
    if (st.id === stageId) {
      st.tasks.forEach((_, i) => {
        if (i < partial) checks[`${st.id}:${i}`] = true;
      });
      break;
    }
    st.tasks.forEach((_, i) => {
      checks[`${st.id}:${i}`] = true;
    });
  }
  return checks;
}

function video(overrides) {
  const base = {
    id: '',
    title: '',
    pitch: '',
    platform: 'B站',
    format: '口播',
    stage: 'topic',
    createdAt: '',
    dueDate: '',
    publishedAt: '',
    checks: {},
    script: '',
    notes: '',
    prediction: { plays: null, favorites: null },
    metrics: { plays: 0, favorites: 0, followers: 0, comments: 0 },
    review: { verdict: '', note: '', reusable: '' },
    sample: true,
  };
  return {
    ...base,
    ...overrides,
    prediction: { ...base.prediction, ...(overrides.prediction || {}) },
    metrics: { ...base.metrics, ...(overrides.metrics || {}) },
    review: { ...base.review, ...(overrides.review || {}) },
  };
}

export function createDefaultState(now = new Date()) {
  const today = localDate(now);
  const day = (offset) => localDate(addDays(now, offset));
  const mon = weekStart(now);
  const pubA = localDate(mon);
  const pubB = localDate(addDays(mon, 2)) > today ? today : localDate(addDays(mon, 2));

  const videos = [
    video({
      id: 'v-s01',
      stage: 'topic',
      title: '0 元起步：一台手机 + 免费工具，做出第一条像样的口播',
      pitch: '把 0 元工具链拆成 6 步：今天录，明天发。',
      platform: '抖音',
      format: '口播',
      createdAt: day(-1),
      dueDate: day(4),
      checks: checksUpTo('topic', 2),
      notes: '参考来源：香草特累「先录声音」的流程、微醺的 ChatCut 免费方案。',
    }),
    video({
      id: 'v-s02',
      stage: 'script',
      title: '我用 $20 的 AI 订阅，搭起每周更新的工作台',
      pitch: '把 AI 当同事，不要当按钮：这条讲清每条视频的钱、时间和人力。',
      platform: 'B站',
      format: '口播 + 录屏',
      createdAt: day(-2),
      dueDate: day(2),
      checks: checksUpTo('script', 2),
      script: '先说结论：把 AI 当同事，不要当按钮。\n\n我每周只花 20 美金……\n\n（示例稿：把这里换成你的「口喷」粗稿，以及 AI 改写后的口播稿）',
      notes: '粗稿已口喷 1 遍；风格规则已加载。',
    }),
    video({
      id: 'v-s03',
      stage: 'record',
      title: '先录声音，再拍画面：为什么声音才是剪辑的骨架',
      pitch: '先定耳朵听到的节奏，画面只是配合它。',
      platform: 'B站',
      format: '口播',
      createdAt: day(-3),
      dueDate: day(3),
      checks: checksUpTo('record', 1),
      notes: '口播已录 1 遍。B-roll 还差：3 段录屏 + 1 张数据图。',
    }),
    video({
      id: 'v-s04',
      stage: 'roughcut',
      title: '3 个提示词，让 AI 真的听懂你的剪辑口味',
      pitch: '别再说「有质感一点」——把偏好翻译成 AI 能执行的规则。',
      platform: 'B站',
      format: '录屏',
      createdAt: day(-4),
      dueDate: day(1),
      checks: checksUpTo('roughcut', 2),
      notes: 'ChatCut 工程已建；粗剪完成约 70%，字幕待纠错。',
    }),
    video({
      id: 'v-s05',
      stage: 'package',
      title: 'AI 剪辑工作流实测：37 分钟素材，剪到 24 分钟',
      pitch: '删了 186 个停顿、42 处重复之后，还剩多少 AI 味？',
      platform: 'B站',
      format: '录屏',
      createdAt: day(-5),
      dueDate: day(5),
      checks: checksUpTo('package', 1),
      script: '（示例）这条讲三件事：\n1. 粗剪：删口误、删重复，保留该有的气口\n2. 字幕：先改转录，再按语义断行\n3. 包装：先定节奏，再加 BGM 和花字',
      notes: 'B-roll 缺 2 处：字幕前后对比截图。',
    }),
    video({
      id: 'v-s06',
      stage: 'ready',
      title: '每周只发一条，为什么反而涨粉了',
      pitch: '少发不是躺平：用「一条讲透」换完播和收藏。',
      platform: 'B站',
      format: '口播',
      createdAt: day(-6),
      dueDate: today,
      checks: checksUpTo('ready', 3),
      notes: '封面 3 选 1 已定；B站定时 20:00。点完发布，记得把实际发布时间填进来。',
      prediction: { plays: 5000, favorites: 300 },
    }),
    video({
      id: 'v-s07',
      stage: 'published',
      title: '我做自媒体前三个月，最后悔买的 5 样东西',
      pitch: '不是省钱清单，是告诉你哪些环节根本不需要花钱。',
      platform: '小红书',
      format: '口播',
      createdAt: day(-8),
      dueDate: day(-3),
      publishedAt: pubB,
      checks: checksUpTo('published', 4),
      notes: '发布后 3 天数据：播放 8.6k，收藏率 5.0%。第 7 天再回收一次。',
      prediction: { plays: 6000, favorites: 300 },
      metrics: { plays: 8600, favorites: 430, followers: 210, comments: 64 },
    }),
    video({
      id: 'v-s08',
      stage: 'reviewed',
      title: '我为什么不再追求日更了',
      pitch: '日更 30 天后的真实数据：播放翻倍，粉丝没动。',
      platform: '抖音',
      format: '口播',
      createdAt: day(-12),
      dueDate: day(-6),
      publishedAt: pubA,
      checks: checksUpTo('reviewed', 4),
      notes: '已归档。这条的封面经验已回写到规则库。',
      prediction: { plays: 12000, favorites: 500 },
      metrics: { plays: 18400, favorites: 960, followers: 320, comments: 128 },
      review: {
        verdict: '超预期',
        note: '「别再日更」的反常识开头带来高完播；第二条封面的点击比第一条高 38%。',
        reusable: '相同观点用「否定句 + 数字」做封面主标题，比陈述句点击高。',
      },
    }),
  ];

  const topics = [
    {
      id: 't-s01',
      title: '0 元起步：一台手机 + 免费工具，做出第一条像样的口播',
      angle: '0 元的 6 步工具链，今天录、明天发。别等买了相机才开始。',
      scores: { skill: 9, demand: 9, money: 5, feasible: 9, timing: 8 },
      createdAt: today,
      status: 'open',
      sample: true,
    },
    {
      id: 't-s02',
      title: '别再找「全自动剪辑」了：AI 剪视频，得先教它懂你',
      angle: '把「有质感一点」翻译成 12 条 AI 能执行的规则，是我少走三个月弯路的起点。',
      scores: { skill: 8, demand: 8, money: 6, feasible: 8, timing: 6 },
      createdAt: today,
      status: 'open',
      sample: true,
    },
    {
      id: 't-s03',
      title: '先录声音再拍画面：声音决定剪辑节奏',
      angle: '香草特累的逆向流程，为什么能省掉一半返工。',
      scores: { skill: 7, demand: 7, money: 5, feasible: 7, timing: 4 },
      createdAt: today,
      status: 'open',
      sample: true,
    },
    {
      id: 't-s04',
      title: '每周复盘 15 分钟：把「这里不对」变成下期的规则',
      angle: '规则库怎么写，才能让 AI 每次都按你的口味剪。',
      scores: { skill: 7, demand: 7, money: 6, feasible: 8, timing: 4 },
      createdAt: today,
      status: 'open',
      sample: true,
    },
    {
      id: 't-s05',
      title: '一条视频只讲一件事：选题打分表的五个维度',
      angle: '擅长、需求、商业、可行、时效——80% 的选题应该在排期前被毙掉。',
      scores: { skill: 8, demand: 6, money: 4, feasible: 9, timing: 4 },
      createdAt: today,
      status: 'open',
      sample: true,
    },
  ];

  const rules = SAMPLE_RULES.map((r, i) => ({
    id: `r-s${pad2(i + 1)}`,
    category: r.category,
    text: r.text,
    enabled: true,
    source: '视频方法',
    sample: true,
    createdAt: today,
  }));

  return {
    schema: 1,
    meta: { name: '片场', createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() },
    settings: { weeklyGoal: 2 },
    videos,
    topics,
    rules,
  };
}

/** 一条全新、真实（非示例）的视频记录 */
export function blankVideo({ title = '', pitch = '', platform = 'B站', format = '口播' } = {}) {
  return {
    id: '',
    title,
    pitch,
    platform,
    format,
    stage: 'topic',
    createdAt: localDate(new Date()),
    dueDate: '',
    publishedAt: '',
    checks: {},
    script: '',
    notes: '',
    prediction: { plays: null, favorites: null },
    metrics: { plays: 0, favorites: 0, followers: 0, comments: 0 },
    review: { verdict: '', note: '', reusable: '' },
    sample: false,
  };
}
