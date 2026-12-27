// 片场 · 自动化引擎
// 服务端真实执行：启动本机已登录的 opencode CLI（模型可配，默认 deepseek/deepseek-flash），
// 把提示词交给模型，解析结果并自动写回 studio 状态文件。
// 不依赖任何额外 npm 包；任务记录保存在 <数据目录>/automation.json。

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn } from 'node:child_process';
import { STAGES, TOPIC_DIMENSIONS, RULE_CATEGORIES, VERDICTS } from './playbook.mjs';

export const DEFAULT_MODEL = 'deepseek/deepseek-flash';
export const MODEL_OPTIONS = ['deepseek/deepseek-flash', 'deepseek/deepseek-v4.1-flash', 'deepseek/deepseek-v4-pro'];

export const KIND_META = {
  produce: { label: '一键自动生产', steps: ['research', 'script', 'package'] },
  research: { label: 'AI 选题调研', steps: ['research'] },
  script: { label: 'AI 口播稿', steps: ['script'] },
  package: { label: 'AI 发布包', steps: ['package'] },
  review: { label: 'AI 复盘', steps: ['review'] },
  topics: { label: 'AI 选题雷达', steps: ['topics'] },
};
const STEP_LABEL = { research: '选题调研', script: '口播稿', package: '发布包', review: '复盘', topics: '选题雷达' };
const STEP_TIMEOUT_MS = 240000;

const nowIso = () => new Date().toISOString();
const pad2 = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const rid = (prefix) => `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const stripAnsi = (s) => String(s || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');

function clip(s, n) { s = String(s ?? ''); return s.length > n ? `${s.slice(0, n)}…` : s; }
function clampScore(v) { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(10, Math.round(n))) : 6; }

function weightedScore(scores) {
  let total = 0;
  for (const d of TOPIC_DIMENSIONS) total += clampScore(scores && scores[d.key]) * d.weight;
  return Math.round(total * 10) / 10;
}

function resolveOpencodeBin() {
  if (process.env.OPENCODE_BIN && fs.existsSync(process.env.OPENCODE_BIN)) return process.env.OPENCODE_BIN;
  const home = os.homedir();
  const candidates = [
    path.join(process.env.APPDATA || '', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'),
    path.join(home, '.npm-global', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'),
    path.join(home, 'AppData', 'Roaming', 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'),
    '/usr/local/bin/opencode', '/opt/homebrew/bin/opencode',
  ];
  for (const c of candidates) { if (c && fs.existsSync(c)) return c; }
  return null;
}

/* ---------- 提示词 ---------- */

function rulesBlock(state) {
  const on = (state.rules || []).filter((r) => r.enabled !== false);
  if (!on.length) return '（规则库为空：按你对高质量口播的一般标准来写）';
  return on.map((r, i) => `${i + 1}. [${r.category}] ${r.text}`).join('\n');
}

function buildPrompt(kind, { job, video, state }) {
  const rules = rulesBlock(state);
  if (kind === 'research') {
    return [
      '你是「片场」的内容策划，替一名自媒体创作者做发布前的策划调研。你不能保证联网，所以请凭已有知识推理；不确定的数字、来源、产品名一律标注「待核实」，绝不编造具体数据、引用或链接。',
      '',
      `视频工作标题：${video.title || '（未命名）'}`,
      `一句话承诺 / 创作者的观点：${video.pitch || '（还没写）'}`,
      `平台：${video.platform || 'B站'} ｜ 形式：${video.format || '口播'}`,
      '',
      '创作者的风格规则（必须遵守）：',
      rules,
      '',
      '请写一份简短、可直接照着录制的「策划简报」，严格按以下小节输出，总字数 500–700 字：',
      '【核心角度】一句话说清你和别人不一样的那一点',
      '【开头三个钩子】三句话，分别用反常识 / 结果前置 / 尖锐提问；每句单独一行',
      '【大纲】4 段结构，每段 1–3 个要点并标注大概秒数（合计约 180 秒）',
      '【需要的画面 / B-roll】3–6 条具体的录屏、B-roll、截图或字卡建议',
      '【要核实的数字或事实】1–4 条（没有就写「无」）',
      '',
      '直接输出简报正文，不要任何开场白、解释或代码块。',
    ].join('\n');
  }
  if (kind === 'script') {
    return [
      '你是「片场」的口播稿编剧。请为下面这条视频写一份可以直接对着提词器录制的口播稿。',
      '',
      `视频标题：${video.title || '（未命名）'}`,
      `一句话承诺：${video.pitch || '（还没写）'}`,
      `平台：${video.platform || 'B站'} ｜ 形式：${video.format || '口播'} ｜ 目标时长：2–4 分钟（按约 3 分钟准备，可念约 800–1000 字）`,
      '',
      '创作者的规则（逐条遵守）：',
      rules,
      '',
      '选题简报（可能为空）：',
      clip(video.research || '（无）', 1800),
      '',
      '硬性要求：',
      '1. 前 3 秒必须是钩子（反常识 / 结果前置 / 尖锐提问）。不要「大家好」「今天我们来聊聊」之类的开头。',
      '2. 结构：钩子 → 冲突 → 拆解（3 个左右要点）→ 例子或证据 → 行动或收束。',
      '3. 说人话：短句，每段 1–3 句，段与段之间空一行，方便提词器。',
      '4. 每 40–60 秒在单独一行写一个画面提示：【画面：…】或【录屏：…】。',
      '5. 不要编造具体数据、产品名或来源；不确定的数字写「大概 / 约」，或提醒「此处补你的真实数据」。',
      '6. 只输出口播稿正文（含画面提示），不要标题、不要解释、不要 markdown 代码块。',
    ].join('\n');
  }
  if (kind === 'package') {
    return [
      '你是「片场」的发布运营。请根据口播稿为这条视频生成直接可用的“发布包”。只输出一个 JSON 对象，不要 markdown 代码块，不要任何解释。',
      '',
      `视频标题（工作标题）：${video.title || '（未命名）'}`,
      `一句话承诺：${video.pitch || '（还没写）'}`,
      `平台：${video.platform || 'B站'} ｜ 形式：${video.format || '口播'}`,
      '',
      '口播稿（节选）：',
      clip(video.script || '（还没有口播稿：请根据标题和承诺推断内容）', 5000),
      '',
      '输出 JSON 的字段与要求：',
      '{',
      '  "titles": ["3 个平台标题；每个 ≤ 28 字；带钩子或数字，不用书名号"],',
      '  "coverTexts": ["3 个封面主标题；每个 ≤ 12 字；可以直接印在封面上"],',
      '  "description": "一段 60–120 字的简介/文案，含 2–3 个话题标签",',
      '  "tags": ["4–8 个话题标签，不带 # 号"],',
      '  "shots": [{"line": "口播里的关键句（取原句，≤ 30 字）", "broll": "对应的画面 / 录屏 / 字卡建议（≤ 30 字）"}],',
      '  "notes": "一句发布提醒（最佳发布时间或注意事项）"',
      '}',
      'shots 给 3–6 条。所有内容用简体中文，具体、可执行、不空话。只输出 JSON。',
    ].join('\n');
  }
  if (kind === 'review') {
    const pred = video.prediction || {};
    const m = video.metrics || {};
    const p = Number(pred.plays); const a = Number(m.plays);
    const bias = p > 0 && a > 0 ? Math.round(((a - p) / p) * 100) : null;
    const num = (v) => (v === null || v === undefined || v === '' ? '未填' : String(v));
    return [
      '你是「片场」的复盘教练。下面是一条已发布视频的预测、真实数据和创作者备忘。只根据这些数字与文本做复盘：不要编造平台算法秘密，也不要编造数据里没有的事实；推断处用「可能」。',
      '',
      `标题：${video.title || '（未命名）'}`,
      `平台：${video.platform || 'B站'} ｜ 形式：${video.format || '口播'}`,
      `发布前盲预测：播放 ${num(pred.plays)}，收藏 ${num(pred.favorites)}`,
      `发布后真实数据：播放 ${num(m.plays)}，收藏 ${num(m.favorites)}，涨粉 ${num(m.followers)}，评论 ${num(m.comments)}`,
      `预测偏差（实际相对预测）：${bias === null ? '无法计算（缺预测或实际为 0）' : (bias >= 0 ? '+' : '') + bias + '%'}`,
      `创作者制作笔记：${clip(video.notes || '（无）', 500)}`,
      `创作者已写的复盘：${clip((video.review && video.review.note) || '（无）', 500)}`,
      '',
      '请输出一个 JSON 对象，只输出 JSON，不要 markdown 代码块：',
      '{',
      '  "verdict": "超预期 | 符合预期 | 低于预期 三选一",',
      '  "note": "关键发现：2–4 句，说明数据意味着什么、偏差可能来自哪里",',
      '  "reusable": "下次可复用的一条做法：一句可执行规则，写清什么情况做什么 / 避免什么，≤ 45 字",',
      '  "category": "写稿 | 气口 | 字幕 | 声音 | 画面 | 封面标题 | 流程 里选最贴近的一个"',
      '}',
      'verdict 只能从三个选项里选；如果缺预测数据，选一个最贴近整体表现的并说明。reusable 不许写「保持质量」这类空话。',
    ].join('\n');
  }
  if (kind === 'topics') {
    const field = clip((job.field || '').replace(/\s+/g, ' ').trim(), 80) || '自媒体 / 内容创作（AI 工具、视频剪辑、个人创作工作流）';
    return [
      `你是「片场」的选题雷达。请为一名做「${field}」方向的中文自媒体创作者，想出 6 个值得这周就开做的视频选题。每个选题必须是一个人能讲清楚、有明确观点、标题有钩子的。`,
      '',
      '创作者的风格规则（选题要符合）：',
      rules,
      '',
      '输出一个 JSON 对象，只输出 JSON，不要 markdown 代码块：',
      '{"topics":[{"title":"标题，≤ 28 字，带钩子","angle":"我的角度 / 一句话承诺，≤ 45 字","scores":{"skill":0-10,"demand":0-10,"money":0-10,"feasible":0-10,"timing":0-10}}]}',
      '评分含义：skill=我能讲（个人经验与一手细节）；demand=有人看（需求强度）；money=有价值（信任/合作/变现）；feasible=做得出（一个人一周内能否完成，优先口播 / 录屏）；timing=赶得上（时效性）。',
      '分数要有区分度，不要都给 8 分以上；泛泛而谈的正确废话请给低分。标题用简体中文、口语化。',
    ].join('\n');
  }
  throw new Error('未知的任务类型');
}

/* ---------- 解析 / 写回 ---------- */

function parseJsonLoose(raw) {
  let s = String(raw || '').trim();
  s = s.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = s.indexOf('{');
  const end = s.lastIndexOf('}');
  if (start >= 0 && end > start) s = s.slice(start, end + 1);
  try { return JSON.parse(s); } catch { return null; }
}
const strArr = (v, max = 8, len = 160) => (Array.isArray(v) ? v : []).map((x) => clip(String(x ?? '').trim(), len)).filter(Boolean).slice(0, max);

function markTasks(video, stageId, indices) {
  const st = STAGES.find((s) => s.id === stageId);
  if (!st) return;
  video.checks = video.checks && typeof video.checks === 'object' ? video.checks : {};
  for (const i of indices) { if (i >= 0 && i < st.tasks.length) video.checks[`${stageId}:${i}`] = true; }
}

function applyResult(kind, job, raw, state, video) {
  const at = nowIso();
  if (kind === 'research') {
    video.research = raw.trim();
    video.researchAt = at;
    markTasks(video, 'topic', [1]);
    return { chars: video.research.length };
  }
  if (kind === 'script') {
    video.script = raw.trim();
    video.scriptAt = at;
    markTasks(video, 'script', [1]);
    let advanced = false;
    if (video.stage === 'topic' || video.stage === 'script') { video.stage = 'record'; advanced = true; }
    return { chars: video.script.length, advanced };
  }
  if (kind === 'package') {
    const obj = parseJsonLoose(raw);
    if (!obj || typeof obj !== 'object') throw new Error('发布包解析失败：AI 没有按要求返回 JSON，可以再试一次');
    const pack = {
      titles: strArr(obj.titles, 5, 60),
      coverTexts: strArr(obj.coverTexts, 5, 30),
      description: clip(String(obj.description || '').trim(), 500),
      tags: strArr(obj.tags, 10, 30).map((t) => t.replace(/^#+/, '')),
      shots: (Array.isArray(obj.shots) ? obj.shots : []).map((s) => ({ line: clip(String((s && s.line) || '').trim(), 60), broll: clip(String((s && s.broll) || '').trim(), 60) })).filter((s) => s.line || s.broll).slice(0, 8),
      notes: clip(String(obj.notes || '').trim(), 160),
    };
    if (!pack.titles.length && !pack.description) throw new Error('发布包解析失败：标题和简介都是空的，可以再试一次');
    video.pack = pack;
    video.packAt = at;
    markTasks(video, 'package', [3]);
    return { titles: pack.titles.length, shots: pack.shots.length };
  }
  if (kind === 'review') {
    const obj = parseJsonLoose(raw);
    if (!obj || typeof obj !== 'object') throw new Error('复盘解析失败：AI 没有按要求返回 JSON，可以再试一次');
    const verdict = VERDICTS.includes(obj.verdict) ? obj.verdict : (video.review && video.review.verdict) || '';
    const note = clip(String(obj.note || '').trim(), 600);
    const reusable = clip(String(obj.reusable || '').trim(), 90);
    if (!note || !reusable) throw new Error('复盘解析失败：AI 返回的内容不完整，可以再试一次');
    video.review = video.review && typeof video.review === 'object' ? video.review : {};
    if (verdict) video.review.verdict = verdict;
    video.review.note = note;
    video.review.reusable = reusable;
    video.review.aiAt = at;
    let category = RULE_CATEGORIES.includes(obj.category) ? obj.category : '流程';
    const ruleText = `[AI 复盘] ${reusable}`;
    if (!(state.rules || []).some((r) => String(r.text || '').includes(reusable))) {
      state.rules = state.rules || [];
      state.rules.unshift({ id: rid('r'), category, text: ruleText, enabled: true, source: `AI 复盘 · ${video.title || '未命名'}`, sample: false, createdAt: localDate() });
    }
    video.review.savedRule = true;
    markTasks(video, 'reviewed', [0, 1, 2]);
    let advanced = false;
    if (video.stage === 'published' || video.stage === 'reviewed') { advanced = video.stage === 'published'; video.stage = 'reviewed'; }
    return { verdict: video.review.verdict || '', reusable, category, advanced };
  }
  if (kind === 'topics') {
    const obj = parseJsonLoose(raw);
    const list = obj && Array.isArray(obj.topics) ? obj.topics : null;
    if (!list || !list.length) throw new Error('选题雷达解析失败：AI 没有按要求返回 JSON，可以再试一次');
    const created = [];
    state.topics = Array.isArray(state.topics) ? state.topics : [];
    for (const t of list.slice(0, 8)) {
      const title = clip(String((t && t.title) || '').trim(), 80);
      if (!title) continue;
      const scores = {}; for (const d of TOPIC_DIMENSIONS) scores[d.key] = clampScore(t.scores && t.scores[d.key]);
      const topic = { id: rid('t'), title, angle: clip(String((t && t.angle) || '').trim(), 160), scores, score: weightedScore(scores), createdAt: localDate(), status: 'open', sample: false, source: 'AI 选题雷达' };
      state.topics.unshift(topic);
      created.push({ id: topic.id, title: topic.title, score: topic.score });
    }
    if (!created.length) throw new Error('选题雷达没有产出有效选题，可以再试一次');
    return { added: created.length, titles: created.map((c) => `${c.score} · ${c.title}`) };
  }
  throw new Error('未知的任务类型');
}

/* ---------- 自动化引擎 ---------- */

export function createAutomation({ dataDir, readState, saveState, log = () => {} }) {
  const storeFile = path.join(dataDir, 'automation.json');
  const jobsDir = path.join(dataDir, 'jobs');
  fs.mkdirSync(jobsDir, { recursive: true });

  const defaultStore = () => ({ version: 1, settings: { model: DEFAULT_MODEL }, jobs: [] });
  let store = defaultStore();
  try {
    if (fs.existsSync(storeFile)) {
      const parsed = JSON.parse(fs.readFileSync(storeFile, 'utf8'));
      if (parsed && Array.isArray(parsed.jobs)) {
        store = { version: 1, settings: { model: DEFAULT_MODEL, ...(parsed.settings || {}) }, jobs: parsed.jobs };
        for (const j of store.jobs) {
          if (j.status === 'running' || j.status === 'queued') {
            j.status = 'error'; j.error = '服务重启，任务已中断，可以重新发起';
            j.finishedAt = j.finishedAt || nowIso();
            for (const s of j.steps || []) if (s.status === 'running' || s.status === 'pending') { if (s.status === 'running') s.status = 'error'; }
          }
        }
      }
    }
  } catch { store = defaultStore(); }
  if (!MODEL_OPTIONS.includes(store.settings.model)) store.settings.model = DEFAULT_MODEL;

  let running = false;
  let activeChild = null;

  function saveStore() {
    try {
      const tmp = `${storeFile}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmp, storeFile);
    } catch (err) { log('[片场·自动化] 保存任务记录失败：' + err.message); }
  }

  function engineInfo() {
    const bin = resolveOpencodeBin();
    return {
      name: 'opencode CLI',
      available: Boolean(bin) || Boolean(process.env.OPENCODE_BIN),
      bin: bin ? path.basename(bin) : 'opencode',
      model: store.settings.model,
      models: MODEL_OPTIONS,
      timeoutSec: Math.round(STEP_TIMEOUT_MS / 1000),
    };
  }

  function publicJob(job) {
    return {
      id: job.id, kind: job.kind, label: (KIND_META[job.kind] || {}).label || job.kind,
      videoId: job.videoId || null, title: job.title || '', field: job.field || '',
      model: job.model, status: job.status, error: job.error || '',
      createdAt: job.createdAt, startedAt: job.startedAt || null, finishedAt: job.finishedAt || null,
      steps: (job.steps || []).map((s) => ({ key: s.key, label: s.label, status: s.status, startedAt: s.startedAt || null, finishedAt: s.finishedAt || null, output: s.output || '', error: s.error || '', meta: s.meta || null })),
    };
  }

  function payload() {
    let rev = 0;
    try { const st = readState(); rev = Number(st.meta && st.meta.rev) || 0; } catch { /* ignore */ }
    return {
      ok: true,
      engine: engineInfo(),
      settings: { model: store.settings.model },
      jobs: store.jobs.slice(0, 30).map(publicJob),
      counts: { running: store.jobs.filter((j) => j.status === 'running' || j.status === 'queued').length, done: store.jobs.filter((j) => j.status === 'done').length },
      rev,
    };
  }

  function createJob(body) {
    const kind = String(body.kind || '');
    const meta = KIND_META[kind];
    if (!meta) return { error: '未知的自动化任务类型', status: 400 };
    const active = store.jobs.find((j) => (j.status === 'running' || j.status === 'queued') && j.kind === kind && (j.videoId || '') === (body.videoId || '') && (j.kind !== 'produce' || j.videoId === body.videoId));
    if (active) return { error: '这条已经在排队或执行中了，等它完成再发起', status: 409 };

    let title = ''; let field = '';
    if (kind === 'topics') {
      field = clip(String(body.field || '').replace(/\s+/g, ' ').trim(), 80);
      title = field || '通用赛道';
    } else {
      let state;
      try { state = readState(); } catch { state = null; }
      const video = state && (state.videos || []).find((v) => v.id === body.videoId);
      if (!video) return { error: '没找到这条视频（可能已被删除）', status: 404 };
      title = video.title || '未命名';
      if (kind === 'review' && !(Number(video.metrics && video.metrics.plays) > 0)) {
        return { error: '还没有真实播放数据：先在「复盘数据」或抽屉的复盘页填上数字，AI 才知道该复盘什么。', status: 400 };
      }
      if (kind === 'package' && !String(video.script || '').trim()) {
        return { error: '这条还没有口播稿：先跑「AI 写稿」，或手动粘贴脚本。', status: 400 };
      }
    }

    const job = {
      id: rid('job'), kind, videoId: body.videoId || null, title, field,
      model: store.settings.model, status: 'queued', error: '', createdAt: nowIso(), startedAt: null, finishedAt: null,
      steps: meta.steps.map((key) => ({ key, label: STEP_LABEL[key], status: 'pending', startedAt: null, finishedAt: null, output: '', error: '', meta: null })),
    };
    store.jobs.unshift(job);
    trimJobs();
    saveStore();
    setImmediate(pump);
    return { job };
  }

  function trimJobs() {
    const active = store.jobs.filter((j) => j.status === 'running' || j.status === 'queued');
    const rest = store.jobs.filter((j) => j.status !== 'running' && j.status !== 'queued').slice(0, 30);
    store.jobs = [...active, ...rest].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  function killChild(child) {
    if (!child) return;
    try { child.kill(); } catch { /* ignore */ }
    if (process.platform === 'win32' && child.pid) {
      try { spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* ignore */ }
    }
  }

  function runLLM(prompt, job) {
    return new Promise((resolve, reject) => {
      const bin = resolveOpencodeBin() || 'opencode';
      const args = ['run', '--model', store.settings.model || DEFAULT_MODEL, '--format', 'default', prompt];
      let child;
      try {
        child = spawn(bin, args, {
          cwd: jobsDir, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'],
          env: { ...process.env, HOME: process.env.HOME || os.homedir(), USERPROFILE: process.env.USERPROFILE || os.homedir() },
        });
      } catch (err) { reject(new Error('无法启动 opencode：' + err.message)); return; }
      activeChild = { job, child };
      let stdout = ''; let stderr = ''; let done = false;
      const finish = (err, out) => {
        if (done) return; done = true; clearTimeout(timer);
        if (activeChild && activeChild.child === child) activeChild = null;
        if (err) reject(err); else resolve(out);
      };
      const timer = setTimeout(() => { killChild(child); finish(new Error(`AI 响应超时（${Math.round(STEP_TIMEOUT_MS / 1000)} 秒），可以再试一次`)); }, STEP_TIMEOUT_MS);
      child.stdout.on('data', (d) => { stdout += d.toString('utf8'); if (stdout.length > 500000) stdout = stdout.slice(-500000); });
      child.stderr.on('data', (d) => { stderr += d.toString('utf8'); if (stderr.length > 30000) stderr = stderr.slice(-30000); });
      child.on('error', (err) => finish(new Error('无法启动 opencode CLI：' + err.message)));
      child.on('close', (code) => {
        if (job.cancelRequested) { finish(Object.assign(new Error('已取消'), { cancelled: true })); return; }
        if (code !== 0) {
          const tail = stripAnsi(stderr || stdout).trim().slice(-260);
          finish(new Error(`opencode 退出码 ${code}${tail ? '：' + tail : ''}`)); return;
        }
        const out = stripAnsi(stdout).trim();
        if (!out) finish(new Error('AI 没有返回任何内容' + (stderr ? '：' + stripAnsi(stderr).trim().slice(-160) : '')));
        else finish(null, out);
      });
    });
  }

  async function pump() {
    if (running) return;
    const job = [...store.jobs].reverse().find((j) => j.status === 'queued');
    if (!job) return;
    running = true;
    job.status = 'running'; job.startedAt = nowIso(); job.error = '';
    for (const s of job.steps) { s.status = 'pending'; s.error = ''; s.output = ''; s.meta = null; s.startedAt = null; s.finishedAt = null; }
    saveStore();
    try {
      for (const step of job.steps) {
        if (job.cancelRequested) throw Object.assign(new Error('已取消'), { cancelled: true });
        step.status = 'running'; step.startedAt = nowIso(); saveStore();
        try {
          const state = readState();
          let video = null;
          if (step.key !== 'topics') {
            video = (state.videos || []).find((v) => v.id === job.videoId);
            if (!video) throw new Error('这条视频已经不存在了（可能被删除）');
          }
          const prompt = buildPrompt(step.key, { job, video, state });
          const raw = await runLLM(prompt, job);
          step.output = raw;
          const meta = applyResult(step.key, job, raw, state, video);
          step.meta = meta || {};
          const saved = saveState(state);
          if (!saved || !saved.ok) throw new Error('AI 结果写回失败：' + ((saved && saved.error) || '未知错误'));
        } catch (err) {
          step.status = 'error'; step.error = err.message || '执行失败'; step.finishedAt = nowIso();
          throw err;
        }
        step.status = 'done'; step.finishedAt = nowIso(); saveStore();
      }
      job.status = 'done'; job.finishedAt = nowIso();
      log(`[片场·自动化] 任务完成：${(KIND_META[job.kind] || {}).label} · ${job.title}`);
    } catch (err) {
      if (err && err.cancelled) { job.status = 'cancelled'; job.error = ''; }
      else { job.status = 'error'; job.error = (err && err.message) || '执行失败'; }
      job.finishedAt = nowIso();
      log(`[片场·自动化] 任务失败：${job.title || ''} — ${(err && err.message) || err}`);
    } finally {
      running = false;
      trimJobs(); saveStore();
      setImmediate(pump);
    }
  }

  function cancelJob(id) {
    const job = store.jobs.find((j) => j.id === id);
    if (!job) return { error: '没找到这个任务', status: 404 };
    if (job.status === 'queued') { job.status = 'cancelled'; job.finishedAt = nowIso(); saveStore(); return { ok: true }; }
    if (job.status === 'running') { job.cancelRequested = true; if (activeChild && activeChild.job === job) killChild(activeChild.child); return { ok: true, cancelRequested: true }; }
    return { error: '任务已经结束了', status: 409 };
  }

  // 服务启动时如果有上次服务器残留的 queued 任务（已被标记为 error），无需恢复。
  return {
    payload,
    engineInfo,
    handle: async (req, res, pathname, sendJson, readBody) => {
      try {
        if (pathname === '/api/automation' && req.method === 'GET') { sendJson(res, 200, payload()); return; }
        if (pathname === '/api/automation/settings' && req.method === 'PUT') {
          const body = JSON.parse((await readBody(req)) || '{}');
          const model = String(body.model || '');
          if (!MODEL_OPTIONS.includes(model)) { sendJson(res, 400, { ok: false, error: '不支持的模型' }); return; }
          store.settings.model = model; saveStore();
          sendJson(res, 200, { ok: true, settings: store.settings, engine: engineInfo() });
          return;
        }
        if (pathname === '/api/automation/run' && req.method === 'POST') {
          const body = JSON.parse((await readBody(req)) || '{}');
          const r = createJob(body);
          if (r.error) { sendJson(res, r.status || 400, { ok: false, error: r.error }); return; }
          sendJson(res, 200, { ok: true, job: publicJob(r.job) });
          return;
        }
        if (pathname === '/api/automation/cancel' && req.method === 'POST') {
          const body = JSON.parse((await readBody(req)) || '{}');
          const r = cancelJob(String(body.id || ''));
          if (r.error) { sendJson(res, r.status || 400, { ok: false, error: r.error }); return; }
          sendJson(res, 200, { ok: true });
          return;
        }
        sendJson(res, 404, { ok: false, error: '没有这个自动化接口' });
      } catch (err) {
        sendJson(res, 500, { ok: false, error: (err && err.message) || '自动化服务出错' });
      }
    },
  };
}
