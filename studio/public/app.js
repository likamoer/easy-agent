// 片场 · 自媒体工作台 — 前端逻辑（零依赖，原生 ES module）
// 数据只和 local Node 服务打交道：GET /api/playbook、GET/PUT /api/state、GET /api/samples。

/* ============================================================
   基础工具
   ============================================================ */

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ESC_MAP[c]);
const pad2 = (n) => String(n).padStart(2, '0');

const ICONS = {
  overview: '<rect x="3" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6"/>',
  board: '<rect x="3" y="4" width="4.6" height="16" rx="1.2"/><rect x="9.7" y="4" width="4.6" height="11" rx="1.2"/><rect x="16.4" y="4" width="4.6" height="14" rx="1.2"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6.5 6.5 0 0 0-4 11.6c.8.7 1.2 1.5 1.3 2.4h5.4c.1-.9.5-1.7 1.3-2.4A6.5 6.5 0 0 0 12 3z"/>',
  rules: '<path d="M4 7h9M19 7h1M4 17h1M11 17h9M4 12h3M13 12h7"/><circle cx="16" cy="7" r="2.2"/><circle cx="8" cy="17" r="2.2"/><circle cx="10" cy="12" r="2.2"/>',
  chart: '<path d="M4 4v16h16"/><path d="M8 16v-4M12.5 16V8M17 16v-6"/>',
  book: '<path d="M4 5.5C4 4.7 4.7 4 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z"/><path d="M20 5.5C20 4.7 19.3 4 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z"/>',
  target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.6"/><circle cx="12" cy="12" r="1" fill="currentColor" stroke="none"/>',
  pen: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>',
  camera: '<rect x="3" y="7" width="12.5" height="10" rx="2"/><path d="m15.5 11 5.5-3.5v9L15.5 13z"/>',
  scissors: '<circle cx="6" cy="6.5" r="2.6"/><circle cx="6" cy="17.5" r="2.6"/><path d="M8.2 8 20 19M8.2 16 20 5"/>',
  sparkles: '<path d="M11 3.5l1.7 4.6 4.6 1.7-4.6 1.7L11 16.1l-1.7-4.6L4.7 9.8l4.6-1.7z"/><path d="M18.5 14.5l.9 2.3 2.3.9-2.3.9-.9 2.3-.9-2.3-2.3-.9 2.3-.9z"/>',
  send: '<path d="M21 3 10.5 13.5"/><path d="M21 3l-6.5 18-4-8-8-4z"/>',
  signal: '<path d="M5 20v-5M10 20v-8M15 20V8M20 20V4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  'chev-right': '<path d="m9 6 6 6-6 6"/>',
  'arrow-right': '<path d="M4 12h15M13 6l6 6-6 6"/>',
  copy: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6"/><path d="M6 7l1 12a2 2 0 0 0 2 1.8h6A2 2 0 0 0 17 19l1-12"/><path d="M9 7V4.5h6V7"/>',
  search: '<circle cx="11" cy="11" r="6.5"/><path d="m20 20-4.2-4.2"/>',
  download: '<path d="M12 4v11M7.5 11.5 12 16l4.5-4.5M4 20h16"/>',
  upload: '<path d="M12 16V5M7.5 9.5 12 5l4.5 4.5M4 20h16"/>',
  external: '<path d="M14 4h6v6M20 4 11 13"/><path d="M18 14v4.5a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6H10"/>',
  note: '<rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M8.5 8.5h7M8.5 12h7M8.5 15.5h4"/>',
  grip: '<circle cx="9" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="9" cy="18" r="1.3" fill="currentColor" stroke="none"/><circle cx="15" cy="18" r="1.3" fill="currentColor" stroke="none"/>',
  edit: '<path d="M4 20h4L19.5 8.5a2 2 0 0 0-3-3L5 17z"/><path d="m14.5 7.5 2.5 2.5"/>',
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M17 9h4M3 15h4M17 15h4"/>',
  bolt: '<path d="M13 2.5 4.5 13.5H11L10 21.5l8.5-11H12z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.3-4.9L4 8M4 4v4h4"/><path d="M4 13a8 8 0 0 0 14.3 4.9L20 16M20 20v-4h-4"/>',
};

function icon(name, cls = '') {
  return `<svg class="ic ${cls}" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] || ''}</svg>`;
}

const BRAND_MARK = '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="13" width="24" height="14" rx="2.5"/><path d="M4 12.4 6.4 6.4l22 6.2-.9 3.2z"/><path d="m11 8.4 2.4 5.2M17.6 10.2l2.4 5.2"/></svg>';

const ROUTES = [
  { id: 'overview', label: '总览', icon: 'overview' },
  { id: 'auto', label: '自动化', icon: 'bolt' },
  { id: 'board', label: '内容管线', icon: 'board' },
  { id: 'topics', label: '选题打分', icon: 'bulb' },
  { id: 'rules', label: '规则库', icon: 'rules' },
  { id: 'review', label: '复盘数据', icon: 'chart' },
  { id: 'manual', label: '工作手册', icon: 'book' },
];

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

const app = {
  playbook: null,
  state: null,
  dataFile: '',
  route: 'overview',
  saving: 'idle',
  savedAt: null,
  saveError: null,
  _errToastShown: false,
  drawer: null,        // { id, tab: 'tasks' | 'content' | 'review' }
  dialog: null,        // { type: 'new-video' } | { type: 'confirm', ... }
  videoDraft: null,    // 新建视频弹窗
  topicDraft: null,    // 选题打分表单
  topicFilter: 'all',
  editingRuleId: null,
  ruleDraft: null,
  ruleFilter: '全部',
  boardQuery: '',
  boardPlatform: '全部',
  reviewPlatform: '全部',
  highlightStage: null,
  scrollDrawerTop: false,
  toastTimer: null,
  auto: null,           // /api/automation 的最近一次快照
  autoFp: '',           // 快照指纹，避免轮询无变化时重绘
  autoError: null,
  autoField: '',        // 选题雷达的赛道输入
  autoPick: '',         // 一键自动生产选中的视频
  autoOpen: {},         // 展开的执行记录 id
  autoPolling: false,
};

/* ============================================================
   日期 / 计算
   ============================================================ */

function today() { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); }
function fmtDate(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`; }
function parseDay(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso));
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function dayDiff(iso) { const d = parseDay(iso); if (!d) return null; return Math.round((d - today()) / 86400000); }
function fmtMD(iso) { const d = parseDay(iso); return d ? `${d.getMonth() + 1}-${pad2(d.getDate())}` : ''; }
function fmtCN(iso) { const d = parseDay(iso); return d ? `${d.getMonth() + 1}月${d.getDate()}日` : ''; }
function fmtCNFull(d = new Date()) { return `${d.getMonth() + 1}月${d.getDate()}日 · ${WEEKDAYS[d.getDay()]}`; }
function fmtTime(d) { return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`; }
function fmtNum(n) { return Number(n || 0).toLocaleString('zh-CN'); }
function dueLabel(iso) {
  const n = dayDiff(iso); if (n === null) return '';
  if (n === 0) return '今天到期'; if (n === 1) return '明天到期'; if (n > 1) return `${n} 天后到期`;
  if (n === -1) return '昨天到期'; return `逾期 ${-n} 天`;
}
function dueShort(iso) {
  const n = dayDiff(iso); if (n === null) return '';
  if (n === 0) return '今天'; if (n === 1) return '明天'; if (n > 1) return `${n} 天后`;
  if (n === -1) return '昨天'; return `逾期 ${-n} 天`;
}
function weekBounds() {
  const t = today(); const dow = (t.getDay() + 6) % 7;
  const start = new Date(t); start.setDate(t.getDate() - dow);
  const end = new Date(start); end.setDate(start.getDate() + 6);
  return { start, end };
}
function inThisWeek(iso) { const d = parseDay(iso); if (!d) return false; const { start, end } = weekBounds(); return d >= start && d <= end; }

function stages() { return (app.playbook && app.playbook.stages) || []; }
function stageById(id) { return stages().find((s) => s.id === id) || stages()[0]; }
function stageIndex(id) { return stages().findIndex((s) => s.id === id); }
function findVideo(id) { return app.state.videos.find((v) => v.id === id); }
function findTopic(id) { return app.state.topics.find((t) => t.id === id); }
function findRule(id) { return app.state.rules.find((r) => r.id === id); }
function uid(prefix) { return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`; }

function stageProgress(v, stageId) {
  const st = stageById(stageId); const total = (st && st.tasks && st.tasks.length) || 0;
  let done = 0;
  for (let i = 0; i < total; i++) if (v.checks && v.checks[`${stageId}:${i}`]) done++;
  return { done, total };
}
function nextTask(v) {
  const st = stageById(v.stage); if (!st) return null;
  const idx = st.tasks.findIndex((_, i) => !(v.checks && v.checks[`${v.stage}:${i}`]));
  if (idx < 0) return null;
  return { stage: st, idx, text: st.tasks[idx] };
}
function activeVideos() { return app.state.videos.filter((v) => v.stage !== 'reviewed'); }
function publishedThisWeek() { return app.state.videos.filter((v) => v.publishedAt && inThisWeek(v.publishedAt)).length; }
function enabledRules() { return app.state.rules.filter((r) => r.enabled !== false); }
function pendingReview() { return app.state.videos.filter((v) => v.stage === 'published'); }

function pickNext() {
  const act = activeVideos();
  const withDue = act.filter((v) => v.dueDate).sort((a, b) => (dayDiff(a.dueDate) ?? 0) - (dayDiff(b.dueDate) ?? 0));
  const rest = act.filter((v) => !v.dueDate);
  for (const v of [...withDue, ...rest]) { const nt = nextTask(v); if (nt) return { v, nt }; }
  return null;
}

function weighted(scores) {
  let s = 0;
  for (const d of app.playbook.dimensions) s += (Number(scores && scores[d.key]) || 0) * d.weight;
  return Math.round(s * 10) / 10;
}
function topicScore(t) { return weighted(t.scores || {}); }
function scoreClass(s) { return s >= 8.5 ? 'high' : s >= 7.5 ? 'mid' : 'low'; }
function scoreVerdict(s) { return s >= 8.5 ? '这周就做' : s >= 7.5 ? '值得一做' : '先放一放'; }
function formulaText(scores) {
  return app.playbook.dimensions.map((d) => `${d.label} ${Number((scores || {})[d.key]) || 0}×${Math.round(d.weight * 100)}%`).join(' + ') + ' · 满分 10';
}
function biasOf(v) {
  const p = Number(v.prediction && v.prediction.plays); const a = Number(v.metrics && v.metrics.plays);
  if (!(p > 0) || !(a > 0)) return null;
  return Math.round(((a - p) / p) * 100);
}
function verdictChip(verdict) {
  if (!verdict) return '<span class="chip">待复盘</span>';
  const cls = verdict === '超预期' ? 'chip--good' : verdict === '低于预期' ? 'chip--bad' : 'chip--accent';
  return `<span class="chip ${cls}">${esc(verdict)}</span>`;
}

/* ============================================================
   提示词 / 规则包
   ============================================================ */

function rulesText() {
  const on = enabledRules();
  if (!on.length) return '（规则库为空：先去「规则库」写两条你自己的口味）';
  return on.map((r, i) => `${i + 1}. [${r.category}] ${r.text}`).join('\n');
}

function rulesPack() {
  const on = enabledRules();
  const lines = ['# 我的内容风格规则（片场导出）', '', '请严格按以下规则工作；与你的一般习惯冲突时，以这些规则为准。', ''];
  if (!on.length) { lines.push('（规则库为空）'); return lines.join('\n'); }
  const cats = app.playbook.ruleCategories;
  const groups = [...cats, ...new Set(on.map((r) => r.category).filter((c) => !cats.includes(c)))];
  for (const cat of groups) {
    const list = on.filter((r) => r.category === cat);
    if (!list.length) continue;
    lines.push(`## ${cat}`);
    for (const r of list) lines.push(`- ${r.text}`);
    lines.push('');
  }
  lines.push('—— 来自「片场」规则库。每次复盘后更新它。');
  return lines.join('\n');
}

function fillPrompt(tpl, v) {
  const num = (n, fallback) => (n === null || n === undefined || n === '' ? fallback : fmtNum(n));
  const map = {
    title: (v && v.title) || '（未命名）',
    pitch: (v && v.pitch) || '（还没写：补一句你的观点）',
    script: (v && v.script && v.script.trim()) ? v.script : '（还没有脚本：把口喷粗稿或口播稿粘贴在下方）',
    rules: rulesText(),
    plays: v ? num(v.metrics && v.metrics.plays, '（还没填）') : '（填你的实际数字）',
    predPlays: v ? num(v.prediction && v.prediction.plays, '（还没填）') : '（填你的预测数字）',
    favorites: v ? num(v.metrics && v.metrics.favorites, '（还没填）') : '（填你的收藏数）',
    followers: v ? num(v.metrics && v.metrics.followers, '（还没填）') : '（填你的涨粉数）',
    comments: v ? num(v.metrics && v.metrics.comments, '（还没填）') : '（填你的评论数）',
  };
  return String(tpl).replace(/\{\{(\w+)\}\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(map, k) ? map[k] : m));
}

/* ============================================================
   保存 / 提示
   ============================================================ */

let saveTimer = null;

function saveStatusHtml() {
  if (app.saving === 'error') return `<span class="save-dot save-dot--err"></span>保存失败 · <button class="save-retry" data-action="retry-save">重试</button>`;
  if (app.saving === 'saving') return `<span class="save-dot save-dot--busy"></span>保存中…`;
  if (app.saving === 'saved') return `<span class="save-dot"></span>已保存${app.savedAt ? ' · ' + fmtTime(app.savedAt) : ''}`;
  return `<span class="save-dot"></span>已加载`;
}
function renderSaveStatus() { const el = document.getElementById('save-status'); if (el) el.innerHTML = saveStatusHtml(); }

function scheduleSave() {
  clearTimeout(saveTimer);
  app.saving = 'saving';
  renderSaveStatus();
  saveTimer = setTimeout(() => { saveNow(); }, 450);
}

async function saveNow() {
  clearTimeout(saveTimer);
  app.saving = 'saving';
  renderSaveStatus();
  try {
    const res = await fetch('/api/state', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state: app.state }),
    });
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (res.status === 409 && data.conflict) {
      const stRes = await fetch('/api/state');
      const stData = await stRes.json();
      if (stData.ok) app.state = stData.state;
      app.autoFp = ''; app.saving = 'saved'; app.savedAt = new Date(); app.saveError = null;
      toast('AI 刚写回了新内容，已重新加载'); renderSaveStatus(); render();
      return;
    }
    if (!res.ok || !data.ok) throw new Error(data.error || `保存失败（HTTP ${res.status}）`);
    if (typeof data.rev === 'number') app.state.meta = { ...(app.state.meta || {}), rev: data.rev };
    app.saving = 'saved'; app.savedAt = new Date(); app.saveError = null; app._errToastShown = false;
  } catch (err) {
    app.saving = 'error'; app.saveError = (err && err.message) || '保存失败';
    if (!app._errToastShown) { toast('保存失败，请检查本地服务是否还在运行', 'error'); app._errToastShown = true; }
  }
  renderSaveStatus();
}

function toast(msg, kind = '') {
  const root = document.getElementById('toast-root');
  if (!root) return;
  root.innerHTML = `<div class="toast${kind === 'error' ? ' toast--error' : ''}" role="status">${esc(msg)}</div>`;
  clearTimeout(app.toastTimer);
  app.toastTimer = setTimeout(() => { root.innerHTML = ''; }, 3000);
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* fallthrough */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text; ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
    document.body.appendChild(ta); ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  } catch { return false; }
}

/* ============================================================
   渲染入口
   ============================================================ */

function pageHead(eyebrow, title, desc, actions = '') {
  return `<div class="page-head">
    <div>
      <div class="eyebrow">${eyebrow}</div>
      <h1 class="page-title">${esc(title)}</h1>
      <p class="page-desc">${desc}</p>
    </div>
    ${actions ? `<div class="page-actions">${actions}</div>` : ''}
  </div>`;
}

function ownerTag(type, label) {
  const t = type === 'ai' || type === 'human' || type === 'hybrid' ? type : 'hybrid';
  return `<span class="owner owner--${t}">${esc(label || t)}</span>`;
}

function emptyHtml({ iconName = 'film', title, text, actions = '', inline = false }) {
  return `<div class="empty${inline ? ' empty--inline' : ''}">
    <div class="empty-ic">${icon(iconName, 'ic--lg')}</div>
    <h3>${esc(title)}</h3>
    <p>${esc(text)}</p>
    ${actions ? `<div class="empty-actions">${actions}</div>` : ''}
  </div>`;
}

function syncBodyLock() { document.body.style.overflow = (app.drawer || app.dialog) ? 'hidden' : ''; }

function render() {
  if (!app.state || !app.playbook) return;

  const act = document.activeElement;
  const focusKey = act && act.dataset && act.dataset.focus ? act.dataset.focus : null;
  let selStart = null, selEnd = null;
  if (act && typeof act.selectionStart === 'number') { try { selStart = act.selectionStart; selEnd = act.selectionEnd; } catch { /* ignore */ } }

  const prevBody = $('.drawer-body');
  const prevScroll = prevBody ? prevBody.scrollTop : 0;

  document.getElementById('app').innerHTML = shellHtml();
  renderOverlay();

  const nextBody = $('.drawer-body');
  if (nextBody) nextBody.scrollTop = app.scrollDrawerTop ? 0 : prevScroll;
  app.scrollDrawerTop = false;

  if (focusKey) {
    const el = $$('[data-focus]').find((n) => n.dataset.focus === focusKey);
    if (el && el !== document.activeElement) {
      try { el.focus({ preventScroll: true }); } catch { /* ignore */ }
      if (selStart !== null && typeof el.setSelectionRange === 'function') { try { el.setSelectionRange(selStart, selEnd); } catch { /* ignore */ } }
    }
  }
  syncBodyLock();

  if (app.highlightStage) {
    const target = $(`[data-col="${app.highlightStage}"]`);
    if (target) requestAnimationFrame(() => { try { target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch { /* ignore */ } });
    const hl = app.highlightStage;
    setTimeout(() => { if (app.highlightStage === hl) app.highlightStage = null; }, 1300);
  }
}

function renderOverlay() {
  if (app.drawer && !findVideo(app.drawer.id)) app.drawer = null;
  const root = document.getElementById('overlay-root');
  if (root) root.innerHTML = drawerHtml() + dialogHtml();
}

/* ============================================================
 外壳：顶栏 + 视图（DawnUI 式浅色顶栏：品牌 + 胶囊导航 + 本周目标）
   ============================================================ */

function shellHtml() {
  return `<div class="app">
    <header class="topbar">${topHtml()}</header>
    <main id="view" class="view" tabindex="-1">${viewHtml()}</main>
  </div>`;
}

function topHtml() {
  const s = app.state;
  const counts = {
    board: activeVideos().length,
    topics: s.topics.filter((t) => t.status !== 'adopted').length,
    rules: enabledRules().length,
  };
  const nav = ROUTES.map((r) => {
    const on = app.route === r.id;
    const badge = Object.prototype.hasOwnProperty.call(counts, r.id) ? `<span class="nav-count">${counts[r.id]}</span>` : '';
    return `<a class="nav-item${on ? ' is-active' : ''}" href="#/${r.id}"${on ? ' aria-current="page"' : ''}>${icon(r.icon)}<span>${r.label}</span>${badge}</a>`;
  }).join('');
  const goal = Number(s.settings && s.settings.weeklyGoal) || 2;
  const done = publishedThisWeek();
  return `<div class="topbar-inner">
      <a class="brand" href="#/overview" aria-label="片场 · 回总览">
        <span class="brand-mark">${BRAND_MARK}</span>
        <span class="brand-text"><span class="brand-name">片场</span><span class="brand-sub">PIANCHANG STUDIO</span></span>
      </a>
      <nav class="nav" aria-label="主导航">${nav}</nav>
      <div class="topbar-right">
        <span id="save-status" class="save-status">${saveStatusHtml()}</span>
        <span class="topbar-date">${fmtCNFull()}</span>
        <span class="week-pill" title="本周发布目标：${done} / ${goal}"><span class="week-dot"></span>本周 <b>${done}</b><i>/ ${goal}</i></span>
        <button class="btn btn--primary btn--sm" data-action="open-new-video">${icon('plus')}新建一条</button>
      </div>
    </div>`;
}

function viewHtml() {
  switch (app.route) {
    case 'auto': return autoHtml();
    case 'board': return boardHtml();
    case 'topics': return topicsHtml();
    case 'rules': return rulesHtml();
    case 'review': return reviewHtml();
    case 'manual': return manualHtml();
    default: return overviewHtml();
  }
}

/* ============================================================
   视图：总览
   ============================================================ */

function overviewHtml() {
  const s = app.state;
  const active = activeVideos();
  const next = pickNext();
  const goal = Number(s.settings && s.settings.weeklyGoal) || 2;
  const done = publishedThisWeek();
  const pct = Math.min(100, Math.round((done / goal) * 100));
  const inMaking = active.filter((v) => v.stage !== 'published').length;
  const pending = pendingReview().length;
  const hasSamples = s.videos.some((v) => v.sample) || s.topics.some((t) => t.sample) || s.rules.some((r) => r.sample);

  const hero = next ? `
    <div class="hero-kicker"><span class="pulse-dot"></span>下一件事 · ${esc(next.nt.stage.name)}${next.nt.stage.owner ? ' · ' + esc(next.nt.stage.owner) : ''}</div>
    <h2 class="hero-title">${esc(next.nt.text)}</h2>
    <p class="hero-sub"><strong>${esc(next.v.title || '未命名')}</strong>${next.v.dueDate ? `<span class="hero-due">${esc(dueLabel(next.v.dueDate))}</span>` : '<span>没设截止日期</span>'}${next.v.sample ? '<span class="chip chip--sample">示例</span>' : ''}</p>
    <div class="hero-actions">
      <button class="btn btn--primary" data-action="open-video" data-id="${esc(next.v.id)}" data-tab="tasks">打开这条 ${icon('arrow-right')}</button>
      <a class="hero-link" href="#/board">看全部管线</a>
    </div>` : `
    <div class="hero-kicker"><span class="pulse-dot"></span>下一件事</div>
    <h2 class="hero-title">${active.length ? '当前阶段的清单都勾完了，可以推进到下个阶段。' : '没有卡住的事。去写下下一个想法吧。'}</h2>
    <p class="hero-sub">${active.length ? '打开任意一条，把阶段往前推。' : '选题池不需要很满，一条值得讲的就够了。'}</p>
    <div class="hero-actions">
      <a class="btn btn--primary" href="#/${active.length ? 'board' : 'topics'}">${active.length ? '看全部管线' : '去选题打分'} ${icon('arrow-right')}</a>
      <button class="hero-link" data-action="open-new-video" style="background:none;border:0;border-bottom:1px solid var(--line-2);border-radius:0;padding:0 0 1px;cursor:pointer;font-weight:600;color:var(--ink-2)">新建一条</button>
    </div>`;

  const stats = `<div class="stats">
    <div class="stat"><div class="stat-label">在制视频</div><div class="stat-num">${active.length}</div><div class="stat-note">还没走到复盘</div></div>
    <div class="stat"><div class="stat-label">本周已发</div><div class="stat-num">${done}<span class="stat-unit">/ ${goal}</span></div><div class="stat-note">${done >= goal ? '目标已达成' : `还差 ${goal - done} 条`}</div></div>
    <div class="stat"><div class="stat-label">生效规则</div><div class="stat-num">${enabledRules().length}</div><div class="stat-note">来自复盘与视频方法</div></div>
    <div class="stat"><div class="stat-label">待复盘</div><div class="stat-num">${pending}</div><div class="stat-note">${pending ? '数据回来了，就写三句话' : '都复盘完了'}</div></div>
  </div>`;

  const rail = stages().map((st, i) => {
    const n = s.videos.filter((v) => v.stage === st.id).length;
    return `<button class="rail-step" data-action="goto-stage" data-stage="${st.id}" aria-label="${esc(st.name)}阶段，${n} 条，跳到管线">
      <span class="rail-idx">${pad2(i + 1)}</span>
      <span class="rail-name">${esc(st.name)}</span>
      <span class="rail-count${n ? '' : ' is-zero'}">${n}</span>
      <span class="rail-owner">${esc(st.owner)}</span>
    </button>`;
  }).join('');

  const activeSorted = [...active].sort((a, b) => {
    const da = a.dueDate ? (dayDiff(a.dueDate) ?? 0) : 9999;
    const db = b.dueDate ? (dayDiff(b.dueDate) ?? 0) : 9999;
    return da - db;
  });
  const recent = activeSorted.slice(0, 6);
  const recentHtml = recent.length ? `<div class="list">${recent.map((v) => {
    const st = stageById(v.stage); const d = v.dueDate ? dayDiff(v.dueDate) : null;
    const dcls = d === null ? '' : (d <= 0 ? ' is-over' : d <= 1 ? ' is-soon' : '');
    return `<button class="row" data-action="open-video" data-id="${esc(v.id)}">
      <span class="row-main">
        <span class="row-title">${esc(v.title || '未命名')}</span>
        <span class="row-sub"><span class="chip">${esc(v.platform)}</span>${ownerTag(st.ownerType, st.owner)}<span class="muted" style="font-size:11.5px">${esc(st.name)} · ${stageProgress(v, v.stage).done}/${stageProgress(v, v.stage).total}</span>${v.sample ? '<span class="chip chip--sample">示例</span>' : ''}</span>
      </span>
      <span class="row-right"><span class="due${dcls}">${v.dueDate ? esc(dueShort(v.dueDate)) : '未设截止'}</span>${icon('chev-right')}</span>
    </button>`;
  }).join('')}</div>` : emptyHtml({ iconName: 'film', title: '管线是空的', text: '写下本周想做的第一条。只有一个标题也行。', inline: true, actions: `<button class="btn btn--sm btn--primary" data-action="open-new-video">${icon('plus')}新建一条</button>` });

  const onRules = enabledRules();
  const topRules = onRules.slice(0, 3);
  const rulesBlock = topRules.length ? `<div>${topRules.map((r) => `<div class="rule-mini"><span class="chip">${esc(r.category)}</span><span class="rule-mini-text">${esc(r.text)}</span></div>`).join('')}</div>
      <div class="mini-actions"><button class="btn btn--sm" data-action="copy-rules">${icon('copy')}复制规则包</button><a class="link-more" href="#/rules">管理规则 →</a></div>`
    : `<p class="muted" style="font-size:13px;line-height:1.7">规则库还是空的。先记一条：什么样的剪辑、什么样的开头，是你绝不能接受的。AI 才能照着做。</p>
       <div class="mini-actions"><a class="link-more" href="#/rules">去写第一条规则 →</a></div>`;

  const pend = pendingReview();
  const pendBlock = pend.length ? `<div class="pending-review">${pend.map((v) => {
    const b = biasOf(v); const pred = v.prediction && v.prediction.plays; const plays = v.metrics && v.metrics.plays;
    return `<div class="pending-item">
      <button class="row" style="padding:0;border:0;" data-action="open-video" data-id="${esc(v.id)}" data-tab="review">
        <span class="row-main"><span class="row-title">${esc(v.title || '未命名')}</span></span>
        <span class="row-right"><span class="chip chip--accent">写复盘</span>${icon('chev-right')}</span>
      </button>
      <span class="muted" style="font-size:12px">${pred ? `预测 ${fmtNum(pred)}` : '还没做盲预测'}${plays ? ` · 实际 ${fmtNum(plays)}${b !== null ? ` · ${b >= 0 ? '+' : ''}${b}%` : ''}` : ' · 数据还没回填'}</span>
    </div>`;
  }).join('')}</div>` : `<p class="muted" style="font-size:13px;line-height:1.7">没有待复盘的内容。${s.videos.some((v) => v.metrics && v.metrics.plays > 0) ? '可以去「复盘数据」看整体。' : '等第一条视频发布、数据回填后，它会出现在这里。'}</p>`;

  return `${pageHead('OVERVIEW · 今天做什么', '总览', active.length ? '先看「下一件事」，做完再说别的。别的都在下面，跑不掉。' : '没有在制的内容。从选题池挑一个能打的，或者休息。', `<a class="btn btn--sm btn--accent" href="#/auto">${icon('bolt')}打开自动化</a>` + (hasSamples ? `<button class="btn btn--sm" data-action="clear-samples">${icon('trash')}清空示例数据</button>` : ''))}
    <section class="hero" aria-label="下一件事">
      <div class="hero-main">${hero}</div>
      <div class="hero-side">
        <div class="hero-side-label">本周发布目标</div>
        <div class="hero-side-num">${done}<span> / ${goal}</span></div>
        <div class="goal-bar"><i style="width:${pct}%"></i></div>
        <div class="hero-side-note">${done >= goal ? '目标已达成。剩下的时间留给下一条。' : `还差 ${goal - done} 条。每周一条，也是在涨。`}</div>
        <div class="hero-side-foot"><span>在制 ${inMaking}</span><span>待复盘 ${pending}</span></div>
      </div>
    </section>
    ${stats}
    <section class="section">
      <div class="section-head"><h2>一条视频的八个阶段</h2><span class="section-meta">点任一阶段，跳到管线里看</span></div>
      <div class="rail">${rail}</div>
    </section>
    <div class="overview-grid">
      <section class="section">
        <div class="section-head"><h2>最近的片子</h2><a class="link-more" href="#/board">全部 ${s.videos.length} 条 →</a></div>
        ${recentHtml}
        <div class="section-head" style="margin-top:24px"><h2>待复盘</h2><a class="link-more" href="#/review">数据总览 →</a></div>
        ${pendBlock}
      </section>
      <section class="section">
        <div class="section-head"><h2>规则速览</h2><span class="section-meta">复制给 AI，让它照做</span></div>
        ${rulesBlock}
      </section>
    </div>`;
}

/* ============================================================
   视图：内容管线
   ============================================================ */

function boardVideos() {
  const q = (app.boardQuery || '').trim().toLowerCase();
  const pf = app.boardPlatform || '全部';
  return app.state.videos.filter((v) => {
    if (pf !== '全部' && v.platform !== pf) return false;
    if (!q) return true;
    return `${v.title || ''} ${v.pitch || ''}`.toLowerCase().includes(q);
  });
}

function boardHtml() {
  const s = app.state; const sts = stages();
  const visible = boardVideos();
  const filtering = (app.boardQuery || '').trim() !== '' || app.boardPlatform !== '全部';
  const platforms = ['全部', ...app.playbook.platforms];
  const rows = sts.length === 8
    ? [{ label: '制作线 · 把内容做出来', list: sts.slice(0, 4), offset: 0 }, { label: '发布线 · 发出去，再复盘', list: sts.slice(4), offset: 4 }]
    : [{ label: '全部阶段', list: sts, offset: 0 }];

  const emptyNew = emptyHtml({ iconName: 'film', title: '管线还是空的。', text: '先写下一个你真正想讲的话题。哪怕只有一句话，它也可以成为第一条。也可以先载入示例数据，看看一条视频是怎么走完八个阶段的。', actions: `<button class="btn btn--primary" data-action="open-new-video">${icon('plus')}新建第一条</button><button class="btn" data-action="load-samples">载入示例数据</button>` });
  const emptyFilter = emptyHtml({ iconName: 'search', title: '没有匹配的视频。', text: '换个关键词，或者清除筛选看全部。', actions: `<button class="btn" data-action="clear-board-filter">清除筛选</button>` });

  const body = s.videos.length === 0;
  return `${pageHead('BOARD · 一条视频从想法走到复盘', '内容管线', '八个阶段，每张卡片现在只属于一个阶段。点开卡片做事，做完就推进到下一格；也可以直接拖拽卡片。', `<button class="btn btn--primary" data-action="open-new-video">${icon('plus')}新建一条</button>`)}
    ${body ? '' : `<div class="toolbar">
      <div class="search">${icon('search')}<input class="input" type="search" placeholder="搜索标题或承诺…" aria-label="搜索视频" data-focus="board-search" data-board-search value="${esc(app.boardQuery)}"></div>
      <select class="input" aria-label="按平台筛选" data-board-platform data-focus="board-platform">${platforms.map((p) => `<option value="${esc(p)}"${p === app.boardPlatform ? ' selected' : ''}>${p === '全部' ? '全部平台' : esc(p)}</option>`).join('')}</select>
      ${filtering ? '<button class="filter-clear" data-action="clear-board-filter">清除筛选</button>' : ''}
      <span class="board-meta">${filtering ? `匹配 ${visible.length} / ${s.videos.length} 条` : `共 ${s.videos.length} 条在管线里`}</span>
    </div>`}
    ${body ? emptyNew : (filtering && visible.length === 0 ? emptyFilter : rows.map((row) => `<div class="board-row">
      <div class="board-rowhead"><span class="row-label">${row.label}</span><span class="row-line"></span></div>
      <div class="board">${row.list.map((st, i) => colHtml(st, row.offset + i, visible)).join('')}</div>
    </div>`).join(''))}
    ${body ? '' : `<p class="drawer-tip" style="margin-top:4px">${icon('note')}<span>没勾完当前阶段的任务也可以推进——但卡里的「2/4」会提醒你还有事没做。任务、提示词都在点开的抽屉里。</span></p>`}`;
}

function colHtml(st, idx, visible) {
  const list = visible.filter((v) => v.stage === st.id).sort((a, b) => {
    const da = a.dueDate ? (dayDiff(a.dueDate) ?? 0) : 9999;
    const db = b.dueDate ? (dayDiff(b.dueDate) ?? 0) : 9999;
    return da - db;
  });
  const copy = idx === 0 ? '还没有选题。新建一条，或把选题池里的想法转过来。' : idx === 1 ? '把上一步的卡片拖到这里，开始写稿。' : '把上一格的卡片拖到这里。';
  return `<section class="col${app.highlightStage === st.id ? ' is-pulse' : ''}" data-col="${st.id}" aria-label="${esc(st.name)}阶段，${list.length} 条">
    <header class="col-head"><span class="col-num">${pad2(idx + 1)}</span><h3 class="col-name">${esc(st.name)}</h3><span class="col-count">${list.length}</span></header>
    <div class="col-owner">${ownerTag(st.ownerType, st.owner)}</div>
    ${list.map(cardHtml).join('') || `<div class="col-empty">${copy}</div>`}
  </section>`;
}

function cardHtml(v) {
  const st = stageById(v.stage); if (!st) return '';
  const p = stageProgress(v, v.stage);
  const dots = Array.from({ length: p.total }, (_, i) => `<i class="${i < p.done ? 'on' : ''}"></i>`).join('');
  let dueHtml = '';
  if (v.stage === 'reviewed') {
    if (v.publishedAt) dueHtml = `<span class="card-due">${fmtMD(v.publishedAt)} 发布</span>`;
  } else if (v.dueDate) {
    const d = dayDiff(v.dueDate);
    const cls = d <= 0 ? ' is-over' : d <= 1 ? ' is-soon' : '';
    dueHtml = `<span class="card-due${cls}">${esc(dueShort(v.dueDate))}</span>`;
  }
  return `<article class="card" draggable="true" tabindex="0" role="button" data-action="open-video" data-id="${esc(v.id)}" data-focus="card-${esc(v.id)}" aria-label="${esc(v.title || '未命名')}，${esc(st.name)}阶段，${p.done}/${p.total}">
    <div class="card-top"><span class="chip">${esc(v.platform)}</span>${v.sample ? '<span class="chip chip--sample">示例</span>' : ''}<span class="grip" aria-hidden="true">${icon('grip')}</span></div>
    <h4 class="card-title">${esc(v.title || '未命名')}</h4>
    ${v.pitch ? `<p class="card-pitch">${esc(v.pitch)}</p>` : ''}
    <div class="card-foot"><span class="mini-prog" aria-hidden="true">${dots}</span><span class="prog-text">${p.done}/${p.total}</span>${dueHtml}</div>
  </article>`;
}

/* ============================================================
   抽屉：视频详情（任务 / 内容 / 复盘）
   ============================================================ */

function drawerHtml() {
  if (!app.drawer) return '';
  const v = findVideo(app.drawer.id);
  if (!v) return '';
  const st = stageById(v.stage);
  const idx = stageIndex(v.stage);
  const p = stageProgress(v, v.stage);
  const tab = app.drawer.tab || 'tasks';
  const tabs = [{ id: 'tasks', label: '任务' }, { id: 'content', label: '内容' }, { id: 'review', label: '复盘' }];
  let body = '';
  if (tab === 'content') body = drawerContentHtml(v, st);
  else if (tab === 'review') body = drawerReviewHtml(v);
  else body = drawerTasksHtml(v, st, idx, p);

  return `<div class="scrim" data-action="close-drawer" aria-hidden="true"></div>
  <aside class="drawer" role="dialog" aria-modal="true" aria-labelledby="drawer-title">
    <header class="drawer-head">
      <div class="drawer-head-main">
        <div class="drawer-crumb">${icon(st.icon)}<span>第 ${pad2(idx + 1)} 站 · ${esc(st.name)}</span>${ownerTag(st.ownerType, st.owner)}</div>
        <h2 id="drawer-title" class="drawer-title">${esc(v.title || '未命名')}</h2>
      </div>
      <button class="btn btn--icon btn--ghost" data-action="close-drawer" data-focus="drawer-close" aria-label="关闭详情">${icon('x')}</button>
    </header>
    <div class="drawer-tabs" role="tablist" aria-label="视频详情分区">
      ${tabs.map((t) => `<button role="tab" id="dtab-${t.id}" aria-selected="${tab === t.id}" aria-controls="drawer-panel" class="dtab${tab === t.id ? ' is-active' : ''}" data-action="drawer-tab" data-tab="${t.id}" data-focus="dtab-${t.id}">${t.label}${t.id === 'tasks' ? ` <span class="dtab-count">${p.done}/${p.total}</span>` : ''}</button>`).join('')}
    </div>
    <div class="drawer-body" id="drawer-panel" role="tabpanel" aria-labelledby="dtab-${tab}">${body}</div>
  </aside>`;
}

function drawerTasksHtml(v, st, idx, p) {
  const sts = stages();
  const pct = p.total ? Math.round((p.done / p.total) * 100) : 0;
  const tasks = st.tasks.map((t, i) => {
    const key = `${st.id}:${i}`; const on = !!(v.checks && v.checks[key]);
    return `<label class="task${on ? ' is-done' : ''}">
      <input type="checkbox" class="sr-only" data-focus="task-${esc(v.id)}-${st.id}-${i}" data-change="toggle-task" data-vid="${esc(v.id)}" data-key="${esc(key)}"${on ? ' checked' : ''}>
      <span class="task-box" aria-hidden="true">${icon('check')}</span>
      <span class="task-text">${esc(t)}</span>
    </label>`;
  }).join('');
  const autoK = autoKindForVideo(v);
  const autoBusy = autoK ? autoBusyFor(v.id, autoK.kind) : null;
  const autoBar = autoK ? `<section class="dsec auto-drawer">
    <div class="dsec-head"><h3>让片场替你做</h3><span class="dsec-note">AI 直连 · 结果自动写回</span></div>
    <div class="auto-drawer-row">
      <button class="btn btn--primary auto-drawer-btn" data-action="auto-step" data-kind="${esc(autoK.kind)}" data-vid="${esc(v.id)}" data-focus="auto-step"${autoBusy ? ' disabled' : ''}>${icon('bolt')}${autoBusy ? 'AI 正在处理…' : esc(autoK.label)}</button>
      <p class="auto-hint">${esc(autoK.hint)}</p>
    </div>
  </section>` : '';
  const prompts = (st.prompts && st.prompts.length) ? `<section class="dsec">
    <div class="dsec-head"><h3>这一阶段的提示词</h3><span class="dsec-note">已自动填入这条视频的信息与启用规则</span></div>
    <div class="prompt-list">${st.prompts.map((pr, pi) => `<div class="prompt">
      <div class="prompt-head"><span class="prompt-label">${esc(pr.label)}</span><button class="btn btn--sm" data-action="copy-prompt" data-vid="${esc(v.id)}" data-stage="${st.id}" data-idx="${pi}" data-focus="copy-${esc(v.id)}-${st.id}-${pi}">${icon('copy')}复制</button></div>
      <details class="prompt-view"><summary>查看内容</summary><pre>${esc(fillPrompt(pr.text, v))}</pre></details>
    </div>`).join('')}</div>
    <p class="dsec-note" style="margin-top:8px">复制后直接粘贴给任意 AI 对话框。脚本为空时，会先给你留出粘贴位。</p>
  </section>` : '';
  const prev = idx > 0 ? sts[idx - 1] : null; const nxt = idx < sts.length - 1 ? sts[idx + 1] : null;
  return `<section class="dsec">
      <p class="stage-q">${esc(st.question)}</p>
      <p class="stage-sum">${esc(st.summary)}</p>
    </section>
    <section class="dsec">
      <div class="dsec-head"><h3>本阶段清单</h3><span class="dsec-note">${p.done} / ${p.total} 已完成</span></div>
      <div class="progline" aria-hidden="true"><i style="width:${pct}%"></i></div>
      <div class="tasklist">${tasks}</div>
    </section>
    ${autoBar}
    ${prompts}
    <section class="stage-nav">
      <button class="btn" data-action="move-stage" data-dir="prev" data-vid="${esc(v.id)}" data-focus="stage-prev"${prev ? '' : ' disabled'}>${prev ? `${icon('chev-right', 'flip')}上一阶段 · ${esc(prev.name)}` : '已是第一阶段'}</button>
      <button class="btn btn--primary" data-action="move-stage" data-dir="next" data-vid="${esc(v.id)}" data-focus="stage-next"${nxt ? '' : ' disabled'}>${nxt ? `下一阶段 · ${esc(nxt.name)} ${icon('chev-right')}` : '已在最后一站'}</button>
    </section>
    <p class="drawer-tip">${icon('note')}<span>小提示：在管线里把卡片拖到别的阶段也可以。阶段只是状态，不是死规矩；卡住时也可以退回去补作业。</span></p>`;
}

function options(list, cur) {
  return list.map((o) => `<option value="${esc(o)}"${o === cur ? ' selected' : ''}>${esc(o)}</option>`).join('');
}

function drawerContentHtml(v, st) {
  const platforms = app.playbook.platforms, formats = app.playbook.formats;
  return `${autoOutputsHtml(v)}<section class="dsec">
      <div class="field"><label for="d-title">标题</label><input id="d-title" class="input input--lg" data-bind="title" data-vid="${esc(v.id)}" data-focus="d-title" value="${esc(v.title)}" placeholder="给这条视频起个工作标题" maxlength="120"></div>
      <div class="field"><label for="d-pitch">一句话承诺 · 观众看完能带走什么</label><textarea id="d-pitch" class="input" rows="2" data-bind="pitch" data-vid="${esc(v.id)}" data-focus="d-pitch" placeholder="例如：一套 0 元的工具链，今天录、明天发">${esc(v.pitch)}</textarea></div>
      <div class="form-grid">
        <div class="field"><label for="d-platform">平台</label><select id="d-platform" class="input" data-bind="platform" data-vid="${esc(v.id)}" data-focus="d-platform">${options(platforms, v.platform)}</select></div>
        <div class="field"><label for="d-format">形式</label><select id="d-format" class="input" data-bind="format" data-vid="${esc(v.id)}" data-focus="d-format">${options(formats, v.format)}</select></div>
        <div class="field"><label for="d-due">计划截止日期</label><input type="date" id="d-due" class="input" data-bind="dueDate" data-vid="${esc(v.id)}" data-focus="d-due" value="${esc(v.dueDate || '')}"></div>
        <div class="field"><label for="d-pub">实际发布日期</label><input type="date" id="d-pub" class="input" data-bind="publishedAt" data-vid="${esc(v.id)}" data-focus="d-pub" value="${esc(v.publishedAt || '')}"></div>
      </div>
      <div class="field"><label for="d-script">脚本 / 口播稿</label><textarea id="d-script" class="input" rows="9" data-bind="script" data-vid="${esc(v.id)}" data-focus="d-script" placeholder="把「口喷」粗稿或最终口播稿贴在这里。复制提示词时会自动带上它。">${esc(v.script)}</textarea></div>
      <div class="field"><label for="d-notes">制作笔记</label><textarea id="d-notes" class="input" rows="3" data-bind="notes" data-vid="${esc(v.id)}" data-focus="d-notes" placeholder="素材在哪、还差什么、发布时的提醒……">${esc(v.notes)}</textarea></div>
      <p class="dsec-note" style="margin-top:10px">当前阶段：${esc(st.name)}。把所有内容写在这里，换设备也能接着做。</p>
    </section>
    <div class="danger-zone">
      <div><strong>删除这条视频</strong><span>任务勾选、脚本、预测与数据一并删除，不能撤销。</span></div>
      <button class="btn btn--sm btn--danger" data-action="delete-video" data-vid="${esc(v.id)}">${icon('trash')}删除</button>
    </div>`;
}

function drawerReviewHtml(v) {
  const pred = v.prediction || {}; const m = v.metrics || {}; const rv = v.review || {};
  const b = biasOf(v);
  const numField = (id, label, bind, val, nullable, focusKey) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" class="input" type="number" min="0" step="1" inputmode="numeric" data-bind="${bind}" data-vid="${esc(v.id)}" data-nullable="${nullable ? '1' : '0'}" data-focus="${focusKey}" value="${val === null || val === undefined ? '' : esc(val)}" placeholder="${nullable ? '例如 5000' : '0'}"></div>`;
  return `<section class="dsec">
      <div class="dsec-head"><h3>发布前 · 盲预测</h3><span class="dsec-note">先写下，发布后才知道自己偏在哪</span></div>
      <div class="form-grid">
        ${numField('d-pp', '预测播放量', 'prediction.plays', pred.plays, true, 'd-pp')}
        ${numField('d-pf', '预测收藏数', 'prediction.favorites', pred.favorites, true, 'd-pf')}
      </div>
    </section>
    <section class="dsec">
      <div class="dsec-head"><h3>发布后 · 真实数据</h3><span class="dsec-note">发布 3 天、7 天各回填一次</span></div>
      <div class="form-grid form-grid--4">
        ${numField('d-mp', '播放', 'metrics.plays', m.plays, false, 'd-mp')}
        ${numField('d-mf', '收藏', 'metrics.favorites', m.favorites, false, 'd-mf')}
        ${numField('d-mg', '涨粉', 'metrics.followers', m.followers, false, 'd-mg')}
        ${numField('d-mc', '评论', 'metrics.comments', m.comments, false, 'd-mc')}
      </div>
      <p class="bias" id="bias-line"${b === null ? ' hidden' : ''}>${b !== null ? `实际播放比预测${b >= 0 ? '高' : '低'} ${Math.abs(b)}%。` : ''}</p>
    </section>
    <section class="dsec">
      <div class="dsec-head"><h3>复盘 · 三句话</h3><span class="dsec-note">给下一条的自己看</span></div>
      <div class="field"><label for="d-verdict">结论</label><select id="d-verdict" class="input" data-bind="review.verdict" data-vid="${esc(v.id)}" data-focus="d-verdict"><option value="">还没复盘</option>${options(app.playbook.verdicts, rv.verdict || '')}</select></div>
      <div class="field"><label for="d-note">关键发现 · 数据为什么是这样</label><textarea id="d-note" class="input" rows="3" data-bind="review.note" data-vid="${esc(v.id)}" data-focus="d-note" placeholder="哪一段留住了人？哪一句让人划走？和预测的差距在哪？">${esc(rv.note || '')}</textarea></div>
      <div class="field"><label for="d-reuse">下次可复用的做法</label><textarea id="d-reuse" class="input" rows="2" data-bind="review.reusable" data-vid="${esc(v.id)}" data-focus="d-reuse" placeholder="写成一句 AI 能照着做的规则，例如：封面用否定句 + 数字做主标题。">${esc(rv.reusable || '')}</textarea></div>
      <div class="review-save">
        <select class="input" id="d-rulecat" aria-label="规则分类">${options(app.playbook.ruleCategories, '流程')}</select>
        <button class="btn btn--primary btn--sm" data-action="save-review-rule" data-vid="${esc(v.id)}" data-focus="save-rule-${esc(v.id)}"${rv.savedRule ? ' disabled' : ''}>${icon('rules')}${rv.savedRule ? '已存进规则库' : '存进规则库'}</button>
        <span class="dsec-note">存进去后，复制提示词时它会自动带上。</span>
      </div>
    </section>`;
}

/* ============================================================
   弹窗：新建视频 / 确认
   ============================================================ */

function dialogHtml() {
  const d = app.dialog; if (!d) return '';
  if (d.type === 'new-video') {
    const draft = app.videoDraft || { title: '', pitch: '', platform: 'B站', format: '口播', dueDate: '' };
    return `<div class="scrim scrim--dialog" data-action="close-dialog" aria-hidden="true"></div>
    <div class="dialog" role="dialog" aria-modal="true" aria-labelledby="dialog-title">
      <form data-form="new-video" novalidate>
        <header class="dialog-head">
          <div><p class="eyebrow">新的一条</p><h2 id="dialog-title">从选题开始。</h2></div>
          <button type="button" class="btn btn--icon btn--ghost" data-action="close-dialog" aria-label="关闭">${icon('x')}</button>
        </header>
        <p class="dialog-desc">先不用想完。写下一个你真正想说的角度，后面每一步都有清单和提示词。</p>
        <div class="field"><label for="nv-title">标题 / 话题 <span class="req">必填</span></label><input id="nv-title" class="input input--lg" data-dialog-field="title" data-focus="nv-title" value="${esc(draft.title)}" placeholder="例如：我为什么不再追求日更了" maxlength="120" autocomplete="off"><p class="field-error" id="nv-error" role="alert"></p></div>
        <div class="field"><label for="nv-pitch">一句话承诺 · 观众能带走什么</label><textarea id="nv-pitch" class="input" rows="2" data-dialog-field="pitch" data-focus="nv-pitch" placeholder="例如：日更 30 天后的真实数据，以及我为什么停下来">${esc(draft.pitch)}</textarea></div>
        <div class="form-grid form-grid--3">
          <div class="field"><label for="nv-platform">平台</label><select id="nv-platform" class="input" data-dialog-field="platform" data-focus="nv-platform">${options(app.playbook.platforms, draft.platform)}</select></div>
          <div class="field"><label for="nv-format">形式</label><select id="nv-format" class="input" data-dialog-field="format" data-focus="nv-format">${options(app.playbook.formats, draft.format)}</select></div>
          <div class="field"><label for="nv-due">截止日期</label><input type="date" id="nv-due" class="input" data-dialog-field="dueDate" data-focus="nv-due" value="${esc(draft.dueDate || '')}"></div>
        </div>
        <footer class="dialog-foot"><button type="button" class="btn" data-action="close-dialog">取消</button><button type="submit" class="btn btn--primary">加入「选题」阶段 ${icon('arrow-right')}</button></footer>
      </form>
    </div>`;
  }
  return `<div class="scrim scrim--dialog" data-action="close-dialog" aria-hidden="true"></div>
  <div class="dialog dialog--sm" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title" aria-describedby="dialog-desc">
    <header class="dialog-head"><h2 id="dialog-title">${esc(d.title || '确认')}</h2></header>
    <p id="dialog-desc" class="dialog-desc">${esc(d.message || '')}</p>
    <footer class="dialog-foot"><button class="btn" data-action="close-dialog" data-focus="confirm-cancel">取消</button><button class="btn ${d.danger ? 'btn--danger-solid' : 'btn--primary'}" data-action="confirm-yes" data-focus="confirm-yes">${esc(d.confirmLabel || '确认')}</button></footer>
  </div>`;
}

function openConfirm(opts) {
  app.dialog = { type: 'confirm', ...opts };
  renderOverlay(); syncBodyLock();
  setTimeout(() => {
    const el = $$('#overlay-root [data-focus]').find((n) => n.dataset.focus === (opts.danger ? 'confirm-cancel' : 'confirm-yes'));
    if (el) el.focus();
  }, 20);
}

function closeDialog() { app.dialog = null; renderOverlay(); syncBodyLock(); }

function openNewVideoDialog(prefill = null, topicId = null) {
  app.videoDraft = { title: (prefill && prefill.title) || '', pitch: (prefill && prefill.pitch) || '', platform: 'B站', format: '口播', dueDate: '', topicId: topicId || null };
  app.dialog = { type: 'new-video' };
  renderOverlay(); syncBodyLock();
  setTimeout(() => { const el = document.getElementById('nv-title'); if (el) el.focus(); }, 30);
}

/* ============================================================
   视图：选题打分
   ============================================================ */

function freshTopicDraft() {
  const scores = {};
  for (const d of app.playbook.dimensions) scores[d.key] = 6;
  return { title: '', angle: '', scores };
}

function updateTopicScoreUI() {
  const d = app.topicDraft; if (!d || !app.playbook) return;
  const s = weighted(d.scores);
  const num = document.getElementById('topic-score');
  if (num) { num.textContent = s.toFixed(1); num.className = `score-big score--${scoreClass(s)}`; }
  const chipEl = document.getElementById('topic-verdict');
  if (chipEl) { chipEl.textContent = scoreVerdict(s); chipEl.className = `chip${s >= 8.5 ? ' chip--good' : s >= 7.5 ? ' chip--accent' : ''}`; }
  const f = document.getElementById('topic-formula'); if (f) f.textContent = formulaText(d.scores);
  for (const dim of app.playbook.dimensions) { const vEl = document.getElementById(`tpv-${dim.key}`); if (vEl) vEl.textContent = d.scores[dim.key]; }
}

function topicsHtml() {
  const all = app.state.topics;
  const adopted = all.filter((t) => t.status === 'adopted').length;
  const open = all.length - adopted;
  const filters = [{ id: 'all', label: '全部', n: all.length }, { id: 'open', label: '待定', n: open }, { id: 'adopted', label: '已立项', n: adopted }];
  const shown = all.filter((t) => app.topicFilter === 'all' ? true : app.topicFilter === 'adopted' ? t.status === 'adopted' : t.status !== 'adopted');
  const sorted = [...shown].sort((a, b) => topicScore(b) - topicScore(a) || String(b.createdAt || '').localeCompare(String(a.createdAt || '')));
  const d = app.topicDraft || freshTopicDraft();
  const score = weighted(d.scores);
  const dims = app.playbook.dimensions.map((dim) => `<div class="dim">
      <div class="dim-top"><label for="tp-${dim.key}">${esc(dim.label)}<span class="dim-weight">${Math.round(dim.weight * 100)}%</span></label><span class="dim-val" id="tpv-${dim.key}">${d.scores[dim.key]}</span></div>
      <input type="range" id="tp-${dim.key}" min="0" max="10" step="1" value="${d.scores[dim.key]}" data-draft-score="${dim.key}" data-focus="tp-${dim.key}" aria-describedby="tph-${dim.key}">
      <p class="dim-hint" id="tph-${dim.key}">${esc(dim.hint)}</p>
    </div>`).join('');

  const list = sorted.length ? `<div class="topic-list">${sorted.map((t, i) => topicCardHtml(t, i + 1)).join('')}</div>`
    : emptyHtml({ iconName: 'bulb', title: app.topicFilter === 'all' ? '选题池还是空的。' : '这里暂时没有选题。', text: app.topicFilter === 'all' ? '把脑子里第一个想法拖到左边的滑杆上，给它打个分。' : '切回「全部」看看，或者写下一个新的。' });

  return `${pageHead('TOPICS · 选题不打分，不开工', '选题打分', '五个维度、一个加权分。分数只是参照，最后拍板的是你——但它能拦住 80% 一时兴起的选题。')}
    <div class="topics-grid">
      <form class="panel topic-form" data-form="new-topic" novalidate>
        <p class="eyebrow">新选题</p>
        <h2 class="panel-title">这个想法，值多少分？</h2>
        <div class="field"><label for="tp-title">选题</label><input id="tp-title" class="input" data-draft="title" data-focus="tp-title" value="${esc(d.title)}" placeholder="一句话说清这条讲什么" maxlength="120"></div>
        <div class="field"><label for="tp-angle">你的角度 / 观点</label><textarea id="tp-angle" class="input" rows="2" data-draft="angle" data-focus="tp-angle" placeholder="别人都在讲什么，你不一样在哪？">${esc(d.angle)}</textarea></div>
        <div class="dims">${dims}</div>
        <div class="score-preview">
          <div><div class="eyebrow">加权得分</div><div class="score-big score--${scoreClass(score)}" id="topic-score">${score.toFixed(1)}</div></div>
          <div class="score-meta"><span class="chip${score >= 8.5 ? ' chip--good' : score >= 7.5 ? ' chip--accent' : ''}" id="topic-verdict">${scoreVerdict(score)}</span><p class="score-formula" id="topic-formula">${formulaText(d.scores)}</p></div>
        </div>
        <p class="field-error" id="tp-error" role="alert"></p>
        <button class="btn btn--primary btn--block" type="submit">${icon('plus')}加入选题池</button>
        <p class="panel-note">低于 7.5 分的先放一放。不丢人，是省时间。</p>
      </form>
      <div>
        <div class="topic-list-head">
          <div class="seg" role="group" aria-label="筛选选题">
            ${filters.map((f) => `<button type="button" class="seg-btn" data-action="topic-filter" data-filter="${f.id}" aria-pressed="${app.topicFilter === f.id}">${f.label} <span>${f.n}</span></button>`).join('')}
          </div>
          <span class="section-meta">按加权分从高到低</span>
        </div>
        ${list}
      </div>
    </div>`;
}

function topicCardHtml(t, rank) {
  const sc = topicScore(t); const cls = scoreClass(sc);
  const dims = app.playbook.dimensions.map((d) => `<span class="tdim"><span class="tdim-k">${esc(d.label)}</span><span class="tdim-v">${Number(t.scores && t.scores[d.key]) || 0}</span></span>`).join('');
  const adopted = t.status === 'adopted';
  return `<article class="topic-card">
    <div class="topic-rank">${pad2(rank)}</div>
    <div class="topic-main">
      <h3 class="topic-title">${esc(t.title)}</h3>
      ${t.angle ? `<p class="topic-angle">${esc(t.angle)}</p>` : ''}
      <div class="topic-dims">${dims}</div>
      <div class="topic-meta">${adopted ? '<span class="chip chip--good">已立项</span>' : '<span class="chip">待定</span>'}${t.sample ? '<span class="chip chip--sample">示例</span>' : ''}${t.createdAt ? `<span class="rule-date">${esc(t.createdAt)}</span>` : ''}</div>
    </div>
    <div class="topic-side">
      <div class="score-pill score--${cls}"><small>加权分</small>${sc.toFixed(1)}</div>
      <div class="topic-actions">
        ${adopted ? '' : `<button class="btn btn--sm btn--primary" data-action="topic-convert" data-id="${esc(t.id)}">${icon('arrow-right')}转为视频</button>`}
        <button class="btn btn--sm btn--icon btn--ghost btn--danger-ghost" data-action="topic-delete" data-id="${esc(t.id)}" aria-label="删除选题「${esc(t.title)}」">${icon('trash')}</button>
      </div>
    </div>
  </article>`;
}

/* ============================================================
   视图：规则库
   ============================================================ */

function rulesHtml() {
  const all = app.state.rules;
  const cats = app.playbook.ruleCategories;
  const filter = app.ruleFilter || '全部';
  const shown = all.filter((r) => filter === '全部' || r.category === filter);
  const on = enabledRules().length;

  const chips = ['全部', ...cats].map((c) => {
    const n = c === '全部' ? all.length : all.filter((r) => r.category === c).length;
    return `<button type="button" class="fchip${filter === c ? ' is-active' : ''}" data-action="rule-filter" data-cat="${esc(c)}" aria-pressed="${filter === c}">${esc(c)} <span>${n}</span></button>`;
  }).join('');

  const list = shown.length ? `<div class="rule-list">${shown.map((r) => ruleRowHtml(r, cats)).join('')}</div>`
    : emptyHtml({ iconName: 'rules', title: filter === '全部' ? '规则库还是空的。' : '这个分类下还没有规则。', text: filter === '全部' ? '从一次真实的「这里不对」开始。把这句话写下来，AI 下次就知道该怎么剪。' : '换个分类看看，或者在上面的表单里添加一条。' });

  return `${pageHead('RULES · 把你的口味，写成 AI 能执行的句子', '规则库', '每次审片时说的「这里不对」，都值得变成一条规则。规则库会随每条提示词、整个规则包一起交给 AI。', `<button class="btn" data-action="copy-rules">${icon('copy')}复制规则包</button>`)}
    <div class="rules-grid">
      <div>
        <form class="panel rule-add" data-form="new-rule">
          <div class="rule-add-row">
            <div class="field"><label for="nr-cat">分类</label><select id="nr-cat" name="category" class="input">${options(cats, '写稿')}</select></div>
            <div class="field"><label for="nr-text">规则 · 写成 AI 能照做的动作</label><textarea id="nr-text" name="text" class="input" rows="2" placeholder="例如：口播里的「嗯、那个、就是」一律剪掉；句尾向下走的气口不要剪。"></textarea></div>
            <button class="btn btn--primary" type="submit">${icon('plus')}添加规则</button>
          </div>
        </form>
        <div class="rule-filters" role="group" aria-label="按分类筛选规则">${chips}</div>
        ${list}
      </div>
      <aside class="rules-aside">
        <div class="aside-card">
          <h3>规则包</h3>
          <div class="aside-count">${on}<span> / ${all.length} 条生效中</span></div>
          <p>一键复制所有开启的规则，按分类排好。粘贴进任何 AI 的提示词开头，或者说「按我的规则来」再贴给它。</p>
          <button class="btn btn--primary" data-action="copy-rules">${icon('copy')}复制规则包</button>
        </div>
        <div class="aside-card">
          <h3>怎么写才有用</h3>
          <ul class="tip-list">
            <li>写具体动作，不写形容词。不要写「有质感一点」，写「渐入渐出、缓动、留白充足」。</li>
            <li>把「什么情况不要做什么」写清楚，比如「句尾的气口是情绪，不要剪」。</li>
            <li>每期复盘只改一条。规则不是一次写完的，是被反馈磨出来的。</li>
          </ul>
        </div>
      </aside>
    </div>`;
}

function ruleRowHtml(r, cats) {
  const editing = app.editingRuleId === r.id;
  const off = r.enabled === false;
  let main;
  if (editing) {
    main = `<div class="rule-main">
      <textarea class="input" id="rule-edit-${esc(r.id)}" data-focus="rule-edit-${esc(r.id)}" data-rule-edit="${esc(r.id)}" rows="3" aria-label="编辑规则内容">${esc((app.ruleDraft && app.ruleDraft.text) ?? r.text)}</textarea>
      <div class="rule-edit-row">
        <select class="input input--sm" id="rule-cat-${esc(r.id)}" data-focus="rule-cat-${esc(r.id)}" data-rule-cat="${esc(r.id)}" aria-label="规则分类">${options(cats, (app.ruleDraft && app.ruleDraft.category) || r.category)}</select>
        <button class="btn btn--primary btn--sm" data-action="rule-save" data-id="${esc(r.id)}" data-focus="rule-save-${esc(r.id)}">保存</button>
        <button class="btn btn--sm" data-action="rule-cancel" data-focus="rule-cancel-${esc(r.id)}">取消</button>
        <button class="btn btn--sm btn--danger" data-action="rule-delete" data-id="${esc(r.id)}">${icon('trash')}删除</button>
      </div>
    </div>`;
  } else {
    main = `<div class="rule-main">
      <p class="rule-text">${esc(r.text)}</p>
      <div class="rule-meta"><span class="chip">${esc(r.category)}</span><span class="rule-source">${esc(r.source || '我的经验')}</span>${r.sample ? '<span class="chip chip--sample">示例</span>' : ''}${r.createdAt ? `<span class="rule-date">${esc(r.createdAt)}</span>` : ''}${off ? '<span class="chip">已关闭</span>' : ''}</div>
    </div>
    <div class="rule-actions">
      <button class="btn btn--icon btn--ghost btn--sm" data-action="rule-edit" data-id="${esc(r.id)}" aria-label="编辑这条规则" data-focus="rule-edit-btn-${esc(r.id)}">${icon('edit')}</button>
      <button class="btn btn--icon btn--ghost btn--sm btn--danger-ghost" data-action="rule-delete" data-id="${esc(r.id)}" aria-label="删除这条规则" data-focus="rule-del-${esc(r.id)}">${icon('trash')}</button>
    </div>`;
  }
  return `<div class="rule${off ? ' is-off' : ''}${editing ? ' is-editing' : ''}">
    <label class="switch" aria-label="启用这条规则"><input type="checkbox" data-change="rule-toggle" data-id="${esc(r.id)}" data-focus="rule-toggle-${esc(r.id)}"${r.enabled === false ? '' : ' checked'}><span class="switch-track" aria-hidden="true"></span></label>
    ${main}
  </div>`;
}

/* ============================================================
   视图：复盘数据
   ============================================================ */

function reviewRows() {
  return app.state.videos.filter((v) => Number(v.metrics && v.metrics.plays) > 0)
    .sort((a, b) => String(b.publishedAt || '').localeCompare(String(a.publishedAt || '')));
}

function reviewHtml() {
  const rows = reviewRows();
  if (!rows.length) {
    return `${pageHead('REVIEW · 发布不是终点', '复盘数据', '把预测和真实数据放在一起看，才知道该改什么。')}
      ${emptyHtml({ iconName: 'chart', title: '还没有可复盘的数据。', text: '去管线把一条视频推到「已发布」，在抽屉的「复盘」页填上播放、收藏这些数字，这里就会替你把它们画出来。', actions: `<a class="btn btn--primary" href="#/board">去内容管线 ${icon('arrow-right')}</a>` })}`;
  }
  const platforms = ['全部', ...new Set(rows.map((r) => r.platform).filter(Boolean))];
  const pf = platforms.includes(app.reviewPlatform) ? app.reviewPlatform : '全部';
  const shown = pf === '全部' ? rows : rows.filter((r) => r.platform === pf);

  const sumPlays = shown.reduce((a, v) => a + Number(v.metrics.plays || 0), 0);
  const sumFav = shown.reduce((a, v) => a + Number(v.metrics.favorites || 0), 0);
  const sumFans = shown.reduce((a, v) => a + Number(v.metrics.followers || 0), 0);
  const withPred = shown.filter((v) => biasOf(v) !== null);
  const hits = withPred.filter((v) => Math.abs(biasOf(v)) <= 50).length;
  const maxPlays = Math.max(1, ...shown.map((v) => Math.max(Number(v.metrics.plays) || 0, Number(v.prediction && v.prediction.plays) || 0)));

  const bars = shown.map((v) => {
    const pred = Number(v.prediction && v.prediction.plays) || 0; const plays = Number(v.metrics.plays) || 0;
    const wPred = Math.max(0.5, (pred / maxPlays) * 100); const wAct = Math.max(0.5, (plays / maxPlays) * 100);
    return `<div class="pv-row">
      <div><div class="pv-name">${esc(v.title || '未命名')}</div><div class="pv-sub">${esc(fmtMD(v.publishedAt) || '—')} · ${esc(v.platform)}</div></div>
      <div class="pv-bars">
        ${pred > 0 ? `<div class="pv-bar-row"><div class="pv-track"><div class="pv-fill pv-fill--pred" style="width:${wPred.toFixed(1)}%"></div></div><span class="pv-val pv-val--muted">预测 ${fmtNum(pred)}</span></div>` : ''}
        <div class="pv-bar-row"><div class="pv-track"><div class="pv-fill pv-fill--actual" style="width:${wAct.toFixed(1)}%"></div></div><span class="pv-val">实际 ${fmtNum(plays)}</span></div>
      </div>
    </div>`;
  }).join('');

  const table = `<div class="table-wrap"><table class="data-table">
      <thead><tr><th scope="col">视频</th><th scope="col">平台</th><th scope="col">发布</th><th scope="col">预测播放</th><th scope="col">实际播放</th><th scope="col">偏差</th><th scope="col">收藏率</th><th scope="col">涨粉</th><th scope="col">结论</th></tr></thead>
      <tbody>${shown.map((v) => {
        const b = biasOf(v); const pred = v.prediction && v.prediction.plays;
        const favRate = Number(v.metrics.plays) > 0 ? ((Number(v.metrics.favorites || 0) / Number(v.metrics.plays)) * 100).toFixed(1) + '%' : '—';
        return `<tr tabindex="0" data-action="open-video" data-id="${esc(v.id)}" data-tab="review" data-focus="review-row-${esc(v.id)}" aria-label="打开「${esc(v.title || '未命名')}」的复盘">
          <td class="t-title">${esc(v.title || '未命名')}${v.sample ? ' <span class="chip chip--sample">示例</span>' : ''}<small>${esc(v.format || '')}</small></td>
          <td>${esc(v.platform || '—')}</td>
          <td class="num">${esc(fmtMD(v.publishedAt) || '—')}</td>
          <td class="num">${pred ? fmtNum(pred) : '—'}</td>
          <td class="num">${fmtNum(v.metrics.plays)}</td>
          <td>${b === null ? '<span class="bias-chip bias-chip--na">未预测</span>' : `<span class="bias-chip ${b >= 0 ? 'bias-chip--over' : 'bias-chip--under'}">${b >= 0 ? '+' : ''}${b}%</span>`}</td>
          <td class="num">${favRate}</td>
          <td class="num">+${fmtNum(v.metrics.followers)}</td>
          <td>${verdictChip(v.review && v.review.verdict)}</td>
        </tr>`;
      }).join('')}</tbody>
    </table></div>`;

  const notes = shown.filter((v) => v.review && (v.review.verdict || v.review.note || v.review.reusable));
  const notesHtml = notes.length ? `<section class="section">
      <div class="section-head"><h2>复盘笔记</h2><span class="section-meta">${notes.length} 条 · 下次可复用的已经标出来</span></div>
      <div class="review-notes">${notes.map((v) => `<article class="review-note">
        <div class="review-note-head">${verdictChip(v.review.verdict)}<span class="rule-date">${esc(fmtMD(v.publishedAt))} · ${esc(v.platform)}</span></div>
        <h4>${esc(v.title || '未命名')}</h4>
        ${v.review.note ? `<p>${esc(v.review.note)}</p>` : ''}
        ${v.review.reusable ? `<div class="reuse-line">${icon('sparkles')}<div><div class="rn-label">下次可复用</div><p style="margin-top:2px">${esc(v.review.reusable)}</p></div></div>` : ''}
      </article>`).join('')}</div>
    </section>` : '';

  return `${pageHead('REVIEW · 发布不是终点', '复盘数据', '把预测和真实数据放在一起看，才知道该改什么。点表格任意一行，回到那条视频的复盘页。', `<select class="input" style="width:auto;min-width:118px" aria-label="按平台筛选复盘数据" data-review-platform>${platforms.map((p) => `<option value="${esc(p)}"${p === pf ? ' selected' : ''}>${p === '全部' ? '全部平台' : esc(p)}</option>`).join('')}</select>`)}
    <div class="review-stats">
      <div class="stat"><div class="stat-label">已发布</div><div class="stat-num">${shown.length}<span class="stat-unit">条</span></div><div class="stat-note">有回填数据</div></div>
      <div class="stat"><div class="stat-label">累计播放</div><div class="stat-num">${fmtNum(sumPlays)}</div><div class="stat-note">${pf === '全部' ? '全部平台' : esc(pf)}</div></div>
      <div class="stat"><div class="stat-label">平均收藏率</div><div class="stat-num">${sumPlays ? ((sumFav / sumPlays) * 100).toFixed(1) + '<span class="stat-unit">%</span>' : '—'}</div><div class="stat-note">收藏 ÷ 播放</div></div>
      <div class="stat"><div class="stat-label">粉丝净增</div><div class="stat-num">+${fmtNum(sumFans)}</div><div class="stat-note">各平台合计</div></div>
      <div class="stat"><div class="stat-label">预测命中</div><div class="stat-num">${hits}<span class="stat-unit">/ ${withPred.length}</span></div><div class="stat-note">实际在预测 ±50% 内</div></div>
    </div>
    <section class="section" style="margin-top:0">
      <div class="section-head"><h2>预测 vs 实际 · 播放量</h2><span class="section-meta">灰条是发布前的盲预测，橙条是真实数据</span></div>
      <div class="chart">
        <div class="chart-head"><span class="chart-title">每一条的偏差</span><span class="legend"><span><i class="lg-pred"></i>预测</span><span><i class="lg-actual"></i>实际</span></span></div>
        ${bars}
      </div>
    </section>
    <section class="section">
      <div class="section-head"><h2>数据明细</h2><span class="section-meta">偏差 =（实际 − 预测）÷ 预测</span></div>
      ${table}
    </section>
    ${notesHtml}
    <p class="manual-note">复盘不是写报告给自己看。挑一条「下次可复用的做法」，在抽屉里点「存进规则库」，它才会在下一条视频里起作用。</p>`;
}

/* ============================================================
   视图：工作手册
   ============================================================ */

const SOURCES = [
  { bvid: 'BV1hjCezrEvs', title: '120万播放的视频，我是这样做的｜一个人跑通 AI 自媒体全流程，选题到发布 8 步全拆', author: '麦当mdldm', core: true },
  { bvid: 'BV1t9sJ6NEMc', title: '被问爆的AI自媒体工作台，我直接开源了｜一个人管7个平台的发布+监控系统', author: '麦当mdldm', core: true },
  { bvid: 'BV17i1MzSE5f', title: '别被AI全自动剪辑制造焦虑了：实剪50多期后，这套工作流怎么跑通的？', author: '微醺kkkkk', core: true },
  { bvid: 'BV1gfktzRECP', title: '别再找全自动剪辑了：AI剪视频，得先教它懂你的口味', author: '丹尼张_深度思考', core: true },
  { bvid: 'BV1W7421f7oX', title: '这套独家AI自媒体工作流，让我52天涨粉8w', author: '半撇老师' },
  { bvid: 'BV13YmZzXErS', title: '粉丝一年涨8倍，月更变周更：我的AI自媒体工作流全公开！', author: '望州wz' },
  { bvid: 'BV1TwyNzpEmc', title: 'AI 视频工作流，每天 4 条，一周跑出 10 万播放', author: 'oil欧呦' },
  { bvid: 'BV1Tw11zBEoW', title: '不用手动剪片：4 个 AI Skill，让我一年更了 300 期', author: 'oil欧呦' },
  { bvid: 'BV1dmsZ6XE9C', title: '我们把Claude自动剪辑工作流打通了！直接开源', author: '大象学长_' },
  { bvid: 'BV1GXe768Ez2', title: '0到10万粉 私藏工作流全分享 超干货的自媒体创作流程', author: '香草特累' },
  { bvid: 'BV1RiUizPEbA', title: '边上学 5 天 4 更！我用 AI Agent + Skills 搭了一套全自动视频工作流', author: '老陈爱刷机' },
  { bvid: 'BV1ie4y1Y7aD', title: '「剪辑干货」让你少犯错的超高效的剪辑工作流！', author: '无限边疆Infinite' },
];

function manualHtml() {
  const sts = stages();
  const division = [
    { title: '交给 AI', type: 'ai', items: ['扫热点、找同类内容，给选题打分', '把「口喷」粗稿改成口播稿', '粗剪：删口误、删重复、收紧停顿', '字幕：改错字、断行、中英双语', '找 B-roll，给画面与配乐建议', '给标题 / 封面 / 简介候选', '汇总数据，写周复盘初稿'] },
    { title: '人机一起', type: 'hybrid', items: ['写稿：AI 出结构，你把话改回人话', '包装：AI 给方案，你选风格和节奏', '封面：AI 出候选，你点最后一下', '剪辑：AI 粗剪，你审片给反馈'] },
    { title: '只能你来', type: 'human', items: ['给观点：你的经历、判断和态度', '出镜 / 口播 / 真实操作录屏', '审片：哪一拍要停、哪里不对', '点下「发布」：不由 AI 代劳'] },
  ];
  const divisionHtml = division.map((d) => `<div><h3>${esc(d.title)} ${ownerTag(d.type, d.type === 'ai' ? 'AI 主做' : d.type === 'hybrid' ? '配合' : '必须由人')}</h3><ul>${d.items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('');

  const acc = sts.map((st, i) => `<details class="acc"${i === 0 ? ' open' : ''}>
      <summary>
        <span class="acc-idx">${pad2(i + 1)}</span>
        <span><span class="acc-name">${esc(st.name)}</span><span class="acc-q">${esc(st.question)}</span></span>
        <span class="acc-meta">${ownerTag(st.ownerType, st.owner)}${icon('chev-right', 'acc-chev')}</span>
      </summary>
      <div class="acc-body">
        <p class="acc-sum">${esc(st.summary)}</p>
        <ol class="acc-tasks">${st.tasks.map((t) => `<li>${esc(t)}</li>`).join('')}</ol>
        ${(st.prompts && st.prompts.length) ? `<div class="acc-prompts">${st.prompts.map((pr, pi) => `<div class="acc-prompt">
            <div class="prompt-head"><span class="prompt-label">提示词 · ${esc(pr.label)}</span><button class="btn btn--sm" data-action="copy-prompt" data-stage="${st.id}" data-idx="${pi}">${icon('copy')}复制</button></div>
            <details class="prompt-view"><summary>查看内容</summary><pre>${esc(fillPrompt(pr.text, null))}</pre></details>
          </div>`).join('')}</div>` : ''}
      </div>
    </details>`).join('');

  const rhythm = [
    ['周一 · 定题', '从选题池挑一条 7.5 分以上的', '写下本周唯一一条的标题与一句话承诺。'],
    ['周二 · 写稿', '先口喷，再让 AI 改', '语音输入粗稿 → 发给 AI 改成口播稿 → 一定自己改回人话。'],
    ['周三 · 录制', '一次录完', '口播说错就重说一句，不要重来。补录屏和 B-roll，素材按固定文件夹归档。'],
    ['周四 · 粗剪', '先定节奏，再加包装', 'ChatCut / 剪映 + AI Agent：删口误、删重复、收紧停顿；把字幕改对。'],
    ['周五 · 发布', '先盲预测，再定封面标题', '人审核、人点发布。把实际发布时间与平台填回来。'],
    ['周日 · 复盘', '三句话 + 一条规则', '回填播放、收藏、涨粉、评论。写三句话，把一句「下次这样做」存进规则库。'],
  ];
  const rhythmHtml = rhythm.map(([d, t, p]) => `<li><div class="rhythm-day">${esc(d)}</div><h4>${esc(t)}</h4><p>${esc(p)}</p></li>`).join('');

  const firstWeek = [
    ['清掉示例，写下第一条', '在总览点「清空示例数据」，然后新建一条：标题、一句承诺、一个截止日期。'],
    ['把规则库改成你自己的口味', '示例规则只是起点。删掉不符合你的，用「我的经验」加两条——先从气口或字幕开始。'],
    ['走完一条，包括复盘', '从选题一路推到已发布，填上真实数据，写三句复盘，把一句「下次这样做」存进规则库。'],
  ];
  const firstWeekHtml = firstWeek.map(([t, p]) => `<li><strong>${esc(t)}</strong><p>${esc(p)}</p></li>`).join('');

  const sourcesHtml = SOURCES.map((s, i) => `<li>
      <span class="source-idx">${pad2(i + 1)}</span>
      <div class="source-main">
        <a class="source-title" href="https://www.bilibili.com/video/${s.bvid}/" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>
        <div class="source-by"><span>${esc(s.author)}</span>${s.core ? '<span class="core">核心方法来源</span>' : ''}<span>· B站 ${s.bvid}</span></div>
      </div>
    </li>`).join('');

  return `${pageHead('MANUAL · 遇到分歧时翻这一页', '工作手册', '八个阶段、谁做什么、提示词全文，以及每周的节奏。这个工作台只是把它们放在了一起，方法本身来自 12 条公开的视频分享。')}
    <section class="section" style="margin-top:0">
      <div class="section-head"><h2>谁做什么</h2><span class="section-meta">把重复劳动交出去，把判断留给自己</span></div>
      <div class="division">${divisionHtml}</div>
    </section>
    <section class="section">
      <div class="section-head"><h2>八个阶段 · 任务与提示词</h2><span class="section-meta">点开看细节，提示词可一键复制</span></div>
      <div style="border-top:1px solid var(--line-2)">${acc}</div>
    </section>
    <section class="section">
      <div class="section-head"><h2>一周的节奏</h2><span class="section-meta">每周只发一条，也算数</span></div>
      <ol class="rhythm">${rhythmHtml}</ol>
    </section>
    <section class="section">
      <div class="section-head"><h2>第一周，只做三件事</h2></div>
      <ol class="week-one">${firstWeekHtml}</ol>
    </section>
    <section class="section">
      <div class="section-head"><h2>方法从哪里来</h2><span class="section-meta">12 条公开视频 · 转写后提炼</span></div>
      <ol class="sources">${sourcesHtml}</ol>
      <p class="manual-note">以上视频字幕由本机语音转写自动生成，个别产品名、人名、数字可能有误，以原视频为准。方法被拆成了四块并做了取舍：「麦当的 8 步主干」+「微醺的 ChatCut 免费方案」+「丹尼张的规则库」+「麦田 / 复盘 的免费闭环」。要复制谁的方案，请去原视频和支持原作者。</p>
    </section>
    <section class="section">
      <div class="data-bar">
        <div><h3>你的数据，只在这台电脑上。</h3><p>每次修改都会自动保存到 <code>${esc(app.dataFile || 'studio/data/studio.json')}</code>。换电脑或备份时导出 JSON 即可。</p></div>
        <div class="data-actions"><button class="btn" data-action="export-data">${icon('download')}导出数据</button><button class="btn" data-action="import-data">${icon('upload')}导入备份</button></div>
      </div>
    </section>
    <p class="manual-foot">片场 · 自媒体工作台 · 纯本地运行 · 无需登录</p>`;
}

/* ============================================================
   动作：打开 / 关闭 / 移动 / 增删改
   ============================================================ */

function openDrawer(id, tab = 'tasks') {
  if (!findVideo(id)) return;
  app.drawer = { id, tab: ['tasks', 'content', 'review'].includes(tab) ? tab : 'tasks' };
  app.scrollDrawerTop = true;
  render();
  setTimeout(() => {
    const el = $$('[data-focus]').find((n) => n.dataset.focus === 'drawer-close');
    if (el) el.focus({ preventScroll: true });
  }, 30);
}

function closeDrawer() {
  const prev = app.drawer && app.drawer.id;
  app.drawer = null;
  render();
  if (prev) {
    const el = $$('[data-focus]').find((n) => n.dataset.focus === `card-${prev}`);
    if (el) el.focus({ preventScroll: true });
  }
}

function moveVideo(id, stageId) {
  const v = findVideo(id); if (!v) return;
  const st = stageById(stageId); if (!st) return;
  const was = v.stage;
  if (was === stageId) { render(); return; }
  v.stage = stageId;
  let msg = `已移到「${st.name}」`;
  if ((stageId === 'published' || stageId === 'reviewed') && !v.publishedAt) {
    v.publishedAt = fmtDate(new Date());
    msg = `已标为已发布 · 发布日设为今天（可在「内容」里改）`;
  }
  if (app.editingRuleId) { app.editingRuleId = null; app.ruleDraft = null; }
  scheduleSave();
  render();
  toast(msg);
}

function setRoute(route) {
  app.route = route;
  app.drawer = null; app.dialog = null; app.editingRuleId = null; app.ruleDraft = null;
  renderOverlay();
  render();
  window.scrollTo(0, 0);
}

function currentRouteFromHash() {
  const h = location.hash.replace(/^#\/?/, '');
  return ROUTES.some((r) => r.id === h) ? h : 'overview';
}

function go(route) {
  if (location.hash === `#/${route}`) { setRoute(route); return; }
  location.hash = `#/${route}`;
}

/* ============================================================
   事件：点击
   ============================================================ */

async function handleClick(e) {
  const target = e.target && e.target.closest ? e.target.closest('[data-action]') : null;
  if (!target) return;
  const action = target.dataset.action;

  switch (action) {
    case 'goto-stage': {
      app.highlightStage = target.dataset.stage;
      if (app.route === 'board') { render(); } else { go('board'); }
      break;
    }
    case 'open-video': openDrawer(target.dataset.id, target.dataset.tab || 'tasks'); break;
    case 'close-drawer': closeDrawer(); break;
    case 'drawer-tab': {
      if (!app.drawer) break;
      app.drawer.tab = target.dataset.tab; app.scrollDrawerTop = true; render();
      const el = $$('[data-focus]').find((n) => n.dataset.focus === `dtab-${target.dataset.tab}`); if (el) el.focus({ preventScroll: true });
      break;
    }
    case 'copy-prompt': {
      const v = target.dataset.vid ? findVideo(target.dataset.vid) : null;
      const st = stageById(target.dataset.stage); const pr = st && st.prompts && st.prompts[Number(target.dataset.idx)];
      if (!pr) break;
      const ok = await copyText(fillPrompt(pr.text, v));
      toast(ok ? `已复制提示词 · ${pr.label}` : '复制失败：请展开「查看内容」手动复制', ok ? '' : 'error');
      break;
    }
    case 'copy-rules': {
      const ok = await copyText(rulesPack());
      toast(ok ? `已复制规则包 · ${enabledRules().length} 条生效规则` : '复制失败：请检查浏览器剪贴板权限', ok ? '' : 'error');
      break;
    }
    case 'move-stage': {
      const v = findVideo(target.dataset.vid); if (!v) break;
      const i = stageIndex(v.stage); const sts = stages();
      const next = sts[i + (target.dataset.dir === 'next' ? 1 : -1)]; if (!next) break;
      moveVideo(v.id, next.id);
      break;
    }
    case 'open-new-video': openNewVideoDialog(); break;
    case 'close-dialog': closeDialog(); break;
    case 'confirm-yes': {
      const d = app.dialog; if (!d) break;
      const fn = d.onConfirm; app.dialog = null; renderOverlay(); syncBodyLock();
      if (typeof fn === 'function') await fn();
      break;
    }
    case 'delete-video': {
      const v = findVideo(target.dataset.vid); if (!v) break;
      openConfirm({
        title: '删除这条视频？', danger: true, confirmLabel: '删除',
        message: `「${v.title || '未命名'}」的任务勾选、脚本、预测与数据都会被删掉，不能撤销。`,
        onConfirm: () => { app.state.videos = app.state.videos.filter((x) => x.id !== v.id); app.drawer = null; scheduleSave(); render(); toast('已删除'); },
      });
      break;
    }
    case 'topic-filter': app.topicFilter = target.dataset.filter; render(); break;
    case 'topic-convert': {
      const t = findTopic(target.dataset.id); if (!t) break;
      openNewVideoDialog({ title: t.title, pitch: t.angle }, t.id);
      break;
    }
    case 'topic-delete': {
      const t = findTopic(target.dataset.id); if (!t) break;
      openConfirm({
        title: '删除这个选题？', danger: true, confirmLabel: '删除',
        message: `「${t.title}」会从选题池里移除，不影响已经创建的视频。`,
        onConfirm: () => { app.state.topics = app.state.topics.filter((x) => x.id !== t.id); scheduleSave(); render(); toast('选题已删除'); },
      });
      break;
    }
    case 'rule-filter': app.ruleFilter = target.dataset.cat; render(); break;
    case 'rule-edit': {
      const r = findRule(target.dataset.id); if (!r) break;
      app.editingRuleId = r.id; app.ruleDraft = { text: r.text, category: r.category };
      render();
      setTimeout(() => { const el = $$('[data-focus]').find((n) => n.dataset.focus === `rule-edit-${r.id}`); if (el) { el.focus(); try { el.setSelectionRange(el.value.length, el.value.length); } catch { /* ignore */ } } }, 20);
      break;
    }
    case 'rule-cancel': app.editingRuleId = null; app.ruleDraft = null; render(); break;
    case 'rule-save': {
      const r = findRule(target.dataset.id); if (!r) break;
      const text = ((app.ruleDraft && app.ruleDraft.text) || '').trim();
      if (text.length < 2) { toast('规则不能为空', 'error'); break; }
      r.text = text; if (app.ruleDraft && app.ruleDraft.category) r.category = app.ruleDraft.category;
      app.editingRuleId = null; app.ruleDraft = null;
      scheduleSave(); render(); toast('规则已更新');
      break;
    }
    case 'rule-delete': {
      const r = findRule(target.dataset.id); if (!r) break;
      openConfirm({
        title: '删除这条规则？', danger: true, confirmLabel: '删除',
        message: `「${r.text.length > 48 ? r.text.slice(0, 48) + '…' : r.text}」会从规则库里移除，之后复制规则包不再包含它。`,
        onConfirm: () => { app.state.rules = app.state.rules.filter((x) => x.id !== r.id); app.editingRuleId = null; app.ruleDraft = null; scheduleSave(); render(); toast('规则已删除'); },
      });
      break;
    }
    case 'save-review-rule': {
      const v = findVideo(target.dataset.vid); if (!v) break;
      const text = ((v.review && v.review.reusable) || '').trim();
      if (!text) { toast('先在「下次可复用的做法」里写一句，再存进规则库', 'error'); const el = $$('[data-focus]').find((n) => n.dataset.focus === 'd-reuse'); if (el) el.focus(); break; }
      const catEl = document.getElementById('d-rulecat'); const category = (catEl && catEl.value) || '流程';
      app.state.rules.unshift({ id: uid('r'), category, text, enabled: true, source: `复盘 · ${v.title || '未命名'}`, sample: false, createdAt: fmtDate(new Date()) });
      v.review.savedRule = true;
      scheduleSave(); render(); toast('已存进规则库 · 之后的提示词会自动带上它');
      break;
    }
    case 'clear-board-filter': app.boardQuery = ''; app.boardPlatform = '全部'; render(); break;
    case 'retry-save': saveNow(); break;
    case 'export-data': exportData(); break;
    case 'import-data': { const f = document.getElementById('import-file'); if (f) f.click(); break; }
    case 'load-samples': await addSamples(); break;
    case 'auto-refresh': await refreshAutomation(true); break;
    case 'auto-produce': {
      await saveNow();
      const making = app.state.videos.filter((v) => !['published', 'reviewed'].includes(v.stage));
      const pick = app.autoPick && making.some((v) => v.id === app.autoPick) ? app.autoPick : (making[0] && making[0].id);
      if (!pick) { toast('还没有在制的视频，先新建一条', 'error'); break; }
      try {
        await postJson('/api/automation/run', { kind: 'produce', videoId: pick });
        toast('已交给 AI · 它会自己跑完，结果自动写回');
        await refreshAutomation();
        setTimeout(() => refreshAutomation(), 600);
      } catch (err) { toast(err.message || '发起任务失败', 'error'); }
      break;
    }
    case 'auto-step': {
      await saveNow();
      try {
        await postJson('/api/automation/run', { kind: target.dataset.kind, videoId: target.dataset.vid });
        toast('已交给 AI · 完成后会自动写回并刷新');
        await refreshAutomation();
        setTimeout(() => refreshAutomation(), 600);
      } catch (err) { toast(err.message || '发起任务失败', 'error'); }
      break;
    }
    case 'auto-radar': {
      await saveNow();
      try {
        await postJson('/api/automation/run', { kind: 'topics', field: String(app.autoField || '').trim() });
        toast('选题雷达已开跑 · 生成的选题会出现在「选题打分」');
        await refreshAutomation();
        setTimeout(() => refreshAutomation(), 600);
      } catch (err) { toast(err.message || '发起任务失败', 'error'); }
      break;
    }
    case 'auto-review': {
      await saveNow();
      try {
        await postJson('/api/automation/run', { kind: 'review', videoId: target.dataset.vid });
        toast('AI 正在复盘 · 结果会自动写回这条视频');
        await refreshAutomation();
        setTimeout(() => refreshAutomation(), 600);
      } catch (err) { toast(err.message || '发起任务失败', 'error'); }
      break;
    }
    case 'auto-cancel': {
      try {
        await postJson('/api/automation/cancel', { id: target.dataset.id });
        await refreshAutomation();
        toast('已请求取消任务');
      } catch (err) { toast(err.message || '取消失败', 'error'); }
      break;
    }
    case 'clear-samples': clearSamples(); break;
    default: break;
  }
}

function exportData() {
  try {
    const blob = new Blob([JSON.stringify(app.state, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `片场-数据-${fmtDate(new Date())}.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    toast('已导出数据文件');
  } catch { toast('导出失败', 'error'); }
}

async function addSamples() {
  try {
    const res = await fetch('/api/samples');
    if (!res.ok) throw new Error('bad response');
    const data = await res.json();
    let added = 0;
    for (const v of data.videos || []) if (!app.state.videos.some((x) => x.id === v.id)) { app.state.videos.push(v); added++; }
    for (const t of data.topics || []) if (!app.state.topics.some((x) => x.id === t.id)) app.state.topics.push(t);
    for (const r of data.rules || []) if (!app.state.rules.some((x) => x.id === r.id)) app.state.rules.push(r);
    scheduleSave(); render();
    toast(added ? `已恢复示例数据（${added} 条视频）` : '示例数据已经在这里了');
  } catch { toast('恢复示例失败，请检查本地服务', 'error'); }
}

function clearSamples() {
  const n = app.state.videos.filter((v) => v.sample).length + app.state.topics.filter((t) => t.sample).length + app.state.rules.filter((r) => r.sample).length;
  if (!n) { toast('已经没有示例数据了'); return; }
  openConfirm({
    title: '清空示例数据？', danger: false, confirmLabel: '清空示例',
    message: '只删除带「示例」标记的演示视频、选题和规则；你自己添加的内容会保留。',
    onConfirm: () => {
      app.state.videos = app.state.videos.filter((v) => !v.sample);
      app.state.topics = app.state.topics.filter((t) => !t.sample);
      app.state.rules = app.state.rules.filter((r) => !r.sample);
      if (app.drawer && !findVideo(app.drawer.id)) app.drawer = null;
      scheduleSave(); render(); toast('示例数据已清空，可以开始写你自己的了');
    },
  });
}

/* ============================================================
   事件：输入 / 变更 / 提交
   ============================================================ */

function updateBound(el) {
  const v = findVideo(el.dataset.vid); if (!v) return;
  const path = el.dataset.bind.split('.');
  let val;
  if (el.type === 'number') {
    if (String(el.value).trim() === '') val = el.dataset.nullable === '1' ? null : 0;
    else { const n = Number(el.value); val = Number.isFinite(n) ? Math.max(0, Math.round(n)) : (el.dataset.nullable === '1' ? null : 0); }
  } else val = el.value;
  let obj = v;
  for (let i = 0; i < path.length - 1; i++) { if (!obj[path[i]] || typeof obj[path[i]] !== 'object') obj[path[i]] = {}; obj = obj[path[i]]; }
  obj[path[path.length - 1]] = val;
  if (path[0] === 'title' && app.drawer && app.drawer.id === v.id) { const t = document.getElementById('drawer-title'); if (t) t.textContent = val || '未命名'; }
}

function updateDerived() {
  const v = app.drawer ? findVideo(app.drawer.id) : null; if (!v) return;
  const el = document.getElementById('bias-line'); if (!el) return;
  const b = biasOf(v);
  if (b === null) { el.hidden = true; el.textContent = ''; }
  else { el.hidden = false; el.textContent = `实际播放比预测${b >= 0 ? '高' : '低'} ${Math.abs(b)}%。`; }
}

let composing = false;

function handleInput(e) {
  const el = e.target; if (!el || !el.dataset) return;
  if (el.matches('[data-board-search]')) {
    app.boardQuery = el.value;
    if (!composing) render();
    return;
  }
  if (el.matches('[data-auto-field]')) { app.autoField = el.value; return; }
  if (el.matches('[data-bind]')) { updateBound(el); scheduleSave(); if (el.type === 'number') updateDerived(); return; }
  if (el.matches('[data-draft]')) { app.topicDraft[el.dataset.draft] = el.value; return; }
  if (el.matches('[data-draft-score]')) { app.topicDraft.scores[el.dataset.draftScore] = Number(el.value); updateTopicScoreUI(); return; }
  if (el.matches('[data-dialog-field]')) { app.videoDraft[el.dataset.dialogField] = el.value; return; }
  if (el.matches('[data-rule-edit]')) { if (app.ruleDraft) app.ruleDraft.text = el.value; return; }
}

function handleChange(e) {
  const el = e.target; if (!el || !el.dataset) return;
  const ch = el.dataset.change;
  if (el.matches('[data-auto-pick]')) { app.autoPick = el.value; render(); return; }
  if (el.matches('[data-auto-model]')) {
    const m = el.value;
    fetch('/api/automation/settings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ model: m }) })
      .then(async (r) => { const d = await r.json(); if (!r.ok || !d.ok) throw new Error(d.error || '设置失败'); toast('模型已切换 · ' + m); app.autoFp = ''; return refreshAutomation(); })
      .catch((err) => toast(err.message || '设置失败', 'error'));
    return;
  }
  if (ch === 'toggle-task') {
    const v = findVideo(el.dataset.vid); if (!v) return;
    v.checks = v.checks || {};
    if (el.checked) v.checks[el.dataset.key] = true; else delete v.checks[el.dataset.key];
    scheduleSave(); render();
    return;
  }
  if (ch === 'rule-toggle') {
    const r = findRule(el.dataset.id); if (!r) return;
    r.enabled = !!el.checked; scheduleSave(); render();
    return;
  }
  if (el.matches('select[data-bind], input[type="date"][data-bind]')) { updateBound(el); scheduleSave(); render(); return; }
  if (el.matches('[data-bind]')) { updateBound(el); scheduleSave(); return; }
  if (el.matches('[data-board-platform]')) { app.boardPlatform = el.value; render(); return; }
  if (el.matches('[data-review-platform]')) { app.reviewPlatform = el.value; render(); return; }
  if (el.matches('[data-dialog-field]')) { app.videoDraft[el.dataset.dialogField] = el.value; return; }
  if (el.matches('[data-rule-cat]')) { if (app.ruleDraft) app.ruleDraft.category = el.value; return; }
  if (el.matches('[data-draft-score]')) { app.topicDraft.scores[el.dataset.draftScore] = Number(el.value); updateTopicScoreUI(); return; }
  if (el.matches('[data-draft]')) { app.topicDraft[el.dataset.draft] = el.value; return; }
}

function blankVideoBrowser() {
  return {
    id: '', title: '', pitch: '', platform: 'B站', format: '口播', stage: 'topic',
    createdAt: fmtDate(new Date()), dueDate: '', publishedAt: '', checks: {}, script: '', notes: '',
    prediction: { plays: null, favorites: null }, metrics: { plays: 0, favorites: 0, followers: 0, comments: 0 },
    review: { verdict: '', note: '', reusable: '' }, sample: false,
  };
}

function handleSubmit(e) {
  const form = e.target && e.target.closest ? e.target.closest('form[data-form]') : null;
  if (!form) return;
  e.preventDefault();
  const kind = form.dataset.form;

  if (kind === 'new-video') {
    const d = app.videoDraft || {};
    const title = String(d.title || '').trim();
    const errEl = document.getElementById('nv-error');
    if (!title) {
      if (errEl) errEl.textContent = '先给它起一个工作标题——哪怕只是暂定的。';
      const t = document.getElementById('nv-title'); if (t) t.focus();
      return;
    }
    const v = blankVideoBrowser();
    v.id = uid('v'); v.title = title; v.pitch = String(d.pitch || '').trim();
    v.platform = d.platform || 'B站'; v.format = d.format || '口播'; v.dueDate = d.dueDate || ''; v.stage = 'topic';
    app.state.videos.unshift(v);
    if (d.topicId) { const t = findTopic(d.topicId); if (t) t.status = 'adopted'; }
    app.dialog = null; app.videoDraft = null;
    app.route = 'board'; app.highlightStage = null;
    app.drawer = { id: v.id, tab: 'tasks' }; app.scrollDrawerTop = true;
    try { history.replaceState(null, '', '#/board'); } catch { /* ignore */ }
    scheduleSave();
    render();
    window.scrollTo(0, 0);
    toast('已加入「选题」阶段');
    return;
  }

  if (kind === 'new-topic') {
    const d = app.topicDraft || {};
    const title = String(d.title || '').trim();
    const errEl = document.getElementById('tp-error');
    if (!title) {
      if (errEl) errEl.textContent = '先写下选题，一句话就够。';
      const el = document.getElementById('tp-title'); if (el) el.focus();
      return;
    }
    app.state.topics.unshift({ id: uid('t'), title, angle: String(d.angle || '').trim(), scores: { ...d.scores }, createdAt: fmtDate(new Date()), status: 'open', sample: false });
    const scores = {}; for (const dim of app.playbook.dimensions) scores[dim.key] = 6;
    app.topicDraft = { title: '', angle: '', scores };
    app.topicFilter = 'all';
    scheduleSave(); render();
    setTimeout(() => { const el = $$('[data-focus]').find((n) => n.dataset.focus === 'tp-title'); if (el) el.focus(); }, 20);
    toast('已加入选题池');
    return;
  }

  if (kind === 'new-rule') {
    const fd = new FormData(form);
    const text = String(fd.get('text') || '').trim();
    const category = String(fd.get('category') || app.playbook.ruleCategories[0]);
    if (text.length < 4) { toast('写一条 AI 能照着做的规则，至少一句完整的话', 'error'); const ta = form.querySelector('textarea'); if (ta) ta.focus(); return; }
    app.state.rules.unshift({ id: uid('r'), category, text, enabled: true, source: '我的经验', sample: false, createdAt: fmtDate(new Date()) });
    app.ruleFilter = '全部';
    scheduleSave(); render();
    toast('规则已添加');
    return;
  }
}

/* ============================================================
   事件：键盘 / 拖拽 / 导入
   ============================================================ */

function trapFocus(e, container) {
  const focusables = $$('a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', container);
  if (!focusables.length) return;
  const first = focusables[0]; const last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

function handleKeydown(e) {
  if (e.key === 'Escape') {
    if (app.dialog) { closeDialog(); e.preventDefault(); }
    else if (app.drawer) { closeDrawer(); e.preventDefault(); }
    return;
  }
  if (e.key === 'Tab') {
    const container = app.dialog ? $('.dialog') : app.drawer ? $('.drawer') : null;
    if (container) trapFocus(e, container);
    return;
  }
  if (e.key === 'Enter' || e.key === ' ') {
    const el = e.target;
    if (el && el.matches && el.matches('article.card, tr[data-action]')) { e.preventDefault(); el.click(); }
  }
}

let dragId = null;

function registerEvents() {
  document.addEventListener('click', handleClick);
  document.addEventListener('input', handleInput);
  document.addEventListener('change', handleChange);
  document.addEventListener('submit', handleSubmit);
  document.addEventListener('keydown', handleKeydown);
  document.addEventListener('toggle', (e) => { const d = e.target; if (d && d.matches && d.matches('details[data-job-id]')) app.autoOpen[d.dataset.jobId] = d.open; }, true);
  document.addEventListener('compositionstart', () => { composing = true; });
  document.addEventListener('compositionend', (e) => {
    composing = false;
    const el = e.target;
    if (el && el.matches && el.matches('[data-board-search]')) { app.boardQuery = el.value; render(); }
  });

  document.addEventListener('dragstart', (e) => {
    const card = e.target && e.target.closest ? e.target.closest('article.card') : null;
    if (!card) return;
    dragId = card.dataset.id;
    card.classList.add('is-dragging');
    try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragId); } catch { /* ignore */ }
  });
  document.addEventListener('dragend', () => {
    dragId = null;
    $$('.card.is-dragging').forEach((c) => c.classList.remove('is-dragging'));
    $$('.col.is-over').forEach((c) => c.classList.remove('is-over'));
  });
  document.addEventListener('dragover', (e) => {
    const col = e.target && e.target.closest ? e.target.closest('[data-col]') : null;
    if (!col || !dragId) return;
    e.preventDefault();
    try { e.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
    $$('.col.is-over').forEach((c) => { if (c !== col) c.classList.remove('is-over'); });
    col.classList.add('is-over');
  });
  document.addEventListener('drop', (e) => {
    const col = e.target && e.target.closest ? e.target.closest('[data-col]') : null;
    if (!col) return;
    e.preventDefault();
    let id = dragId;
    if (!id) { try { id = e.dataTransfer.getData('text/plain'); } catch { id = null; } }
    dragId = null;
    $$('.col.is-over').forEach((c) => c.classList.remove('is-over'));
    const v = findVideo(id);
    if (!v) return;
    if (v.stage !== col.dataset.col) moveVideo(id, col.dataset.col); else render();
  });

  const importInput = document.getElementById('import-file');
  if (importInput) importInput.addEventListener('change', async () => {
    const f = importInput.files && importInput.files[0];
    importInput.value = '';
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      if (!data || !Array.isArray(data.videos) || !Array.isArray(data.topics) || !Array.isArray(data.rules)) throw new Error('文件里缺少 videos / topics / rules 数组');
      openConfirm({
        title: '用备份替换当前数据？', danger: true, confirmLabel: '导入并覆盖',
        message: `将导入 ${data.videos.length} 条视频、${data.topics.length} 个选题、${data.rules.length} 条规则，并覆盖当前全部数据。建议先导出当前数据。`,
        onConfirm: () => {
          app.state = normalizeState(data);
          app.drawer = null; app.dialog = null; app.editingRuleId = null; app.ruleDraft = null; app.topicFilter = 'all'; app.ruleFilter = '全部'; app.boardQuery = ''; app.boardPlatform = '全部'; app.reviewPlatform = '全部';
          app.route = 'overview';
          try { history.replaceState(null, '', '#/overview'); } catch { /* ignore */ }
          app.saving = 'saved'; app.savedAt = new Date();
          saveNow(); render();
          toast('已导入备份');
        },
      });
    } catch (err) {
      toast('导入失败：' + ((err && err.message) || '不是合法的 JSON 文件'), 'error');
    }
  });

  window.addEventListener('hashchange', () => {
    const r = currentRouteFromHash();
    if (r === app.route) return;
    setRoute(r);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && app.saving === 'saving') saveNow(); });
  window.addEventListener('beforeunload', (e) => { if (app.saving === 'saving') { e.preventDefault(); e.returnValue = ''; } });
}

function normalizeState(data) {
  const goal = Number(data.settings && data.settings.weeklyGoal);
  return {
    schema: 1,
    meta: { ...(data.meta || {}), name: '片场' },
    settings: { weeklyGoal: goal > 0 ? goal : 2 },
    videos: data.videos.map((v) => ({
      ...v,
      title: String(v.title || ''), pitch: String(v.pitch || ''), script: String(v.script || ''), notes: String(v.notes || ''),
      platform: v.platform || 'B站', format: v.format || '口播', stage: stageById(v.stage) ? v.stage : 'topic',
      createdAt: v.createdAt || fmtDate(new Date()), dueDate: v.dueDate || '', publishedAt: v.publishedAt || '',
      checks: v.checks && typeof v.checks === 'object' ? v.checks : {},
      prediction: { plays: null, favorites: null, ...(v.prediction || {}) },
      metrics: { plays: 0, favorites: 0, followers: 0, comments: 0, ...(v.metrics || {}) },
      review: { verdict: '', note: '', reusable: '', ...(v.review || {}) },
      sample: !!v.sample,
    })),
    topics: data.topics.map((t) => ({ id: t.id || uid('t'), title: String(t.title || ''), angle: String(t.angle || ''), scores: t.scores || {}, createdAt: t.createdAt || '', status: t.status === 'adopted' ? 'adopted' : 'open', sample: !!t.sample })),
    rules: data.rules.map((r) => ({ id: r.id || uid('r'), category: r.category || '流程', text: String(r.text || ''), enabled: r.enabled !== false, source: r.source || '我的经验', sample: !!r.sample, createdAt: r.createdAt || '' })),
  };
}

/* ============================================================
   启动
   ============================================================ */

/* ============================================================
   自动化：真实执行（opencode CLI 后端） + 执行记录
   ============================================================ */

async function postJson(url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
  let data = {};
  try { data = await res.json(); } catch { /* ignore */ }
  if (!res.ok || !data.ok) throw new Error(data.error || `请求失败（HTTP ${res.status}）`);
  return data;
}

function autoWhen(iso) {
  if (!iso) return '';
  const d = new Date(iso); if (Number.isNaN(d.getTime())) return '';
  return `${d.getMonth() + 1}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}
function autoStatusLabel(status) {
  return ({ queued: '排队中', running: '执行中', done: '已完成', error: '失败', cancelled: '已取消' })[status] || status;
}
function autoJobsFor(videoId) {
  return ((app.auto && app.auto.jobs) || []).filter((j) => j.videoId === videoId);
}
function autoBusyFor(videoId, kind) {
  return autoJobsFor(videoId).find((j) => (j.status === 'running' || j.status === 'queued') && (!kind || j.kind === kind || j.kind === 'produce'));
}
function autoKindForVideo(v) {
  if (!v) return null;
  if (v.stage === 'topic') return { kind: 'research', label: 'AI 写调研简报', hint: '按你的规则和承诺，写一份 500–700 字的策划简报，写回「内容」页签。' };
  if (v.stage === 'script') return { kind: 'script', label: 'AI 写口播稿', hint: '直接写成口播稿并推进到「录制」。写完记得用你自己的口语改一遍。' };
  if (v.stage === 'published') return { kind: 'review', label: 'AI 写复盘', hint: '读盲预测和真实数据，写三句话复盘，并把可复用的一条存进规则库。' };
  if (['record', 'roughcut', 'package', 'ready'].includes(v.stage)) {
    if (!String(v.script || '').trim()) return { kind: 'script', label: 'AI 写口播稿', hint: '还没有口播稿。先让 AI 写一版，再去录。' };
    return { kind: 'package', label: 'AI 生成发布包', hint: '从口播稿出 3 个标题、封面文案、简介、标签和分镜建议。' };
  }
  return null;
}

async function refreshAutomation(showErrors = false) {
  if (app.autoPolling) return;
  app.autoPolling = true;
  try {
    const res = await fetch('/api/automation');
    let data = {};
    try { data = await res.json(); } catch { /* ignore */ }
    if (!res.ok || !data.ok) throw new Error(data.error || `自动化接口不可用（HTTP ${res.status}）`);
    const fp = JSON.stringify({
      engine: data.engine, settings: data.settings, rev: data.rev, counts: data.counts,
      jobs: (data.jobs || []).map((j) => ({ id: j.id, status: j.status, error: j.error, steps: (j.steps || []).map((s) => ({ k: s.key, st: s.status, e: s.error })) })),
    });
    if (fp !== app.autoFp) {
      const first = !app.auto;
      app.autoFp = fp; app.auto = data; app.autoError = null;
      const serverRev = Number(data.rev) || 0;
      const localRev = Number(app.state.meta && app.state.meta.rev) || 0;
      if (serverRev > localRev && app.saving !== 'saving') {
        const stRes = await fetch('/api/state');
        const st = await stRes.json();
        if (st.ok && st.state) {
          app.state = st.state;
          app.savedAt = new Date(); app.saving = 'saved';
          if (app.drawer && !findVideo(app.drawer.id)) app.drawer = null;
        }
      }
      if (app.route === 'auto' || app.drawer || first) render(); else renderSaveStatus();
    }
  } catch (err) {
    const msg = (err && err.message) || '自动化接口连接失败';
    if (app.autoError !== msg) { app.autoError = msg; if (app.route === 'auto') render(); }
    if (showErrors) toast(msg, 'error');
  } finally { app.autoPolling = false; }
}

function autoJobHtml(j) {
  const steps = (j.steps || []).map((s) => `<span class="auto-step is-${esc(s.status)}" title="${esc(autoStatusLabel(s.status))}"><i></i>${esc(s.label)}</span>`).join('<em class="auto-step-sep">›</em>');
  const outputs = (j.steps || []).filter((s) => s.output);
  const outHtml = outputs.length ? `<details class="auto-out" data-job-id="${esc(j.id)}"${app.autoOpen && app.autoOpen[j.id] ? ' open' : ''}>
      <summary>查看 AI 输出（${outputs.length} 步）</summary>
      ${(j.steps || []).map((s) => s.output ? `<div class="auto-out-block"><div class="auto-out-label">${esc(s.label)}${s.meta && s.meta.advanced ? ' · 已推进到下一阶段' : ''}</div><pre>${esc(s.output)}</pre></div>` : '').join('')}
    </details>` : '';
  const live = j.status === 'running' || j.status === 'queued';
  return `<article class="auto-job is-${esc(j.status)}">
    <div class="auto-job-head">
      <span class="auto-badge is-${esc(j.status)}"><i></i>${esc(autoStatusLabel(j.status))}</span>
      <strong class="auto-job-title">${esc(j.label)}${j.title ? ` · ${esc(j.title)}` : ''}</strong>
      <span class="auto-job-when">${esc(autoWhen(j.createdAt))}${j.finishedAt ? ` → ${esc(autoWhen(j.finishedAt))}` : ''}</span>
      ${live ? `<button class="btn btn--sm btn--ghost auto-cancel" data-action="auto-cancel" data-id="${esc(j.id)}">取消</button>` : ''}
    </div>
    <div class="auto-job-steps">${steps}</div>
    ${j.error ? `<p class="auto-job-error">${esc(j.error)}</p>` : ''}
    ${outHtml}
  </article>`;
}

function autoHtml() {
  const s = app.state;
  const a = app.auto || {};
  const engine = a.engine || null;
  const online = !!(engine && engine.available);
  const jobs = a.jobs || [];
  const activeJobs = jobs.filter((j) => j.status === 'running' || j.status === 'queued');
  const doneJobs = jobs.filter((j) => j.status === 'done');
  const todayStr = new Date().toDateString();
  const doneToday = doneJobs.filter((j) => j.finishedAt && new Date(j.finishedAt).toDateString() === todayStr).length;
  const making = s.videos.filter((v) => !['published', 'reviewed'].includes(v.stage));
  const pick = app.autoPick && making.some((v) => v.id === app.autoPick) ? app.autoPick : (making[0] ? making[0].id : '');
  const pickVideo = pick ? findVideo(pick) : null;
  const pickJob = pick ? jobs.find((j) => j.videoId === pick && j.kind === 'produce' && (j.status === 'running' || j.status === 'queued')) : null;
  const pending = pendingReview();
  const model = (a.settings && a.settings.model) || (engine && engine.model) || 'deepseek/deepseek-flash';
  const models = (engine && engine.models) || ['deepseek/deepseek-flash'];
  const radarBusy = activeJobs.find((j) => j.kind === 'topics');
  const stepStatus = (k) => { if (!pickJob) return ''; const st = (pickJob.steps || []).find((x) => x.key === k); return st ? ` is-${st.status}` : ''; };
  const flowDefs = [
    { k: 'research', t: '调研简报', d: '角度、钩子、大纲、要补的画面', ic: 'search' },
    { k: 'script', t: '口播稿', d: '按规则库写成能直接念的稿子', ic: 'pen' },
    { k: 'package', t: '发布包', d: '标题 / 封面文案 / 简介 / 标签 / 分镜', ic: 'send' },
  ];

  const banner = `<section class="auto-banner${online ? '' : ' is-offline'}">
    <div class="auto-banner-main">
      <div class="hero-kicker"><span class="pulse-dot"></span>本机引擎 · ${online ? '已就绪' : '未找到'} · opencode CLI</div>
      <h2 class="auto-banner-title">${online ? '它真的会在后台动手。' : '引擎还没就绪。'}</h2>
      <p class="auto-banner-sub">${online
        ? '每次任务都在本机起一个真实进程：读你的规则库，把调研、口播稿、发布包和复盘直接写回。关掉这个页面它也会继续跑。'
        : '没有找到 opencode CLI。先在终端确认 <code>opencode --version</code> 可用，或设置环境变量 OPENCODE_BIN 后重启服务。'}</p>
      <div class="auto-banner-meta">
        <span>模型 <b>${esc(model)}</b></span>
        <span>每步超时 <b>${engine ? engine.timeoutSec : 240}s</b></span>
        <span>数据 <b>本机 · 不外发</b></span>
      </div>
    </div>
    <div class="auto-banner-stats">
      <div class="auto-big"><b>${activeJobs.length}</b><span>正在跑 / 排队</span></div>
      <div class="auto-big"><b>${doneToday}</b><span>今天完成</span></div>
      <div class="auto-big"><b>${doneJobs.length}</b><span>累计完成</span></div>
    </div>
  </section>`;

  const produce = `<section class="panel auto-panel">
    <div class="auto-panel-head">
      <div>
        <p class="eyebrow">一键自动生产</p>
        <h2 class="panel-title">选一条，剩下的交出去。</h2>
      </div>
      <span class="chip chip--accent">${icon('bolt')}跑完自动推进到「录制」</span>
    </div>
    <p class="panel-note">按顺序跑完三步。每一步的产物都写回这条视频，在抽屉的「内容」页签能看到；中途进度在下面的执行记录里。</p>
    <div class="auto-flow">
      ${flowDefs.map((st, i) => `<div class="auto-flow-step${stepStatus(st.k)}">
        <span class="auto-flow-ic">${icon(st.ic)}</span>
        <div><strong>${st.t}</strong><span>${st.d}</span></div>
        <em>${pickJob && stepStatus(st.k) === ' is-done' ? icon('check') : `0${i + 1}`}</em>
      </div>${i < flowDefs.length - 1 ? `<span class="auto-flow-arrow">${icon('arrow-right')}</span>` : ''}`).join('')}
    </div>
    ${making.length ? `<div class="auto-run-row">
      <div class="field auto-run-field"><label for="auto-pick">要生产哪一条？</label>
        <select id="auto-pick" class="input" data-auto-pick data-focus="auto-pick">${making.map((v) => {
          const st = stageById(v.stage); const busy = autoBusyFor(v.id);
          return `<option value="${esc(v.id)}"${v.id === pick ? ' selected' : ''}>${esc(v.title || '未命名')} · ${esc(st.name)}${busy ? ' · AI 处理中' : ''}</option>`;
        }).join('')}</select>
      </div>
      ${pickJob
        ? `<button class="btn btn--primary auto-run-btn" disabled>${icon('bolt')}${pickJob.status === 'queued' ? '排队中…' : 'AI 正在生产…'}</button>`
        : `<button class="btn btn--primary auto-run-btn" data-action="auto-produce" data-focus="auto-produce"${online ? '' : ' disabled'}>${icon('bolt')}开始自动生产</button>`}
    </div>
    <p class="auto-run-note">${pickJob
      ? `<span class="pulse-dot"></span>${esc(pickVideo ? (pickVideo.title || '未命名') : '')} 正在跑：${esc((pickJob.steps || []).filter((x) => x.status === 'done').map((x) => x.label).join(' → ') || '准备中')}。不用守着，完成会自动刷新。`
      : (online ? '通常 1–3 分钟一条，耗时取决于模型和已有内容。生产完会从「选题」推进到「录制」，口播稿和发布包都已写好。' : '引擎未就绪，暂时不能发起任务。')}</p>`
      : emptyHtml({ iconName: 'film', title: '还没有在制的视频', text: '先新建一条，或从选题池转一条进来。', actions: `<button class="btn btn--primary" data-action="open-new-video" data-focus="auto-new-video">${icon('plus')}新建一条</button>`, inline: true })}
  </section>`;

  const radar = `<article class="panel auto-tool">
    <div class="auto-tool-head">
      <span class="auto-tool-ic">${icon('bulb')}</span>
      <div><h3 class="auto-tool-title">选题雷达</h3><p class="auto-tool-desc">按规则库想 6 个选题，自动按五维打分，直接进选题池。</p></div>
    </div>
    <div class="auto-radar-form">
      <input id="auto-field" class="input" data-auto-field data-focus="auto-field" maxlength="80" placeholder="你的赛道，例如：AI 工具与视频剪辑" value="${esc(app.autoField || '')}" aria-label="你的赛道">
      ${radarBusy
        ? `<button class="btn btn--primary" disabled>${icon('sparkles')}正在想…</button>`
        : `<button class="btn btn--primary" data-action="auto-radar" data-focus="auto-radar"${online ? '' : ' disabled'}>${icon('sparkles')}生成选题</button>`}
    </div>
    <p class="auto-hint">当前待做选题 ${s.topics.filter((t) => t.status !== 'adopted').length} 个。生成的选题会出现在「选题打分」里，不用刷新页面。</p>
  </article>`;

  const reviewList = pending.length ? pending.map((v) => {
    const b = biasOf(v); const busy = autoBusyFor(v.id);
    const pred = Number(v.prediction && v.prediction.plays) || 0; const act = Number(v.metrics && v.metrics.plays) || 0;
    return `<div class="auto-review-row">
      <div class="auto-review-main"><strong>${esc(v.title || '未命名')}</strong><span>${esc(v.platform || '')} · 预测 ${fmtNum(pred)} / 实际 ${fmtNum(act)}${b === null ? '' : ` · 偏差 ${b >= 0 ? '+' : ''}${b}%`}</span></div>
      ${busy
        ? `<button class="btn btn--sm btn--primary" disabled>${icon('bolt')}AI 复盘中…</button>`
        : `<button class="btn btn--sm btn--primary" data-action="auto-review" data-vid="${esc(v.id)}" data-focus="auto-review-${esc(v.id)}">${icon('bolt')}AI 复盘</button>`}
    </div>`;
  }).join('') : `<p class="auto-hint auto-hint--empty">${icon('chart')}暂无待复盘。<br>把一条视频移到「已发布」并在抽屉的复盘页填上真实播放数据后，这里会出现「AI 复盘」。</p>`;

  const reviewTool = `<article class="panel auto-tool">
    <div class="auto-tool-head">
      <span class="auto-tool-ic">${icon('chart')}</span>
      <div><h3 class="auto-tool-title">自动复盘</h3><p class="auto-tool-desc">读预测与真实数据，写偏差发现、下期可复用的做法，并把那一条自动存进规则库。</p></div>
    </div>
    <div class="auto-review-list">${reviewList}</div>
  </article>`;

  const enginePanel = `<article class="panel auto-engine">
    <div class="auto-engine-head"><h3 class="panel-title">引擎与模型</h3><span class="auto-engine-state${online ? ' is-on' : ''}"><i></i>${online ? '在线' : '离线'}</span></div>
    <div class="field"><label for="auto-model">推理模型</label>
      <select id="auto-model" class="input" data-auto-model data-focus="auto-model">${models.map((m) => `<option value="${esc(m)}"${m === model ? ' selected' : ''}>${esc(m)}</option>`).join('')}</select>
    </div>
    <p class="auto-hint">通过本机 opencode CLI 调用。换模型只影响之后的新任务，正在跑的步骤不受影响。</p>
    <ul class="auto-boundary">
      <li><b>它会做</b><span>选题雷达、调研简报、口播稿、发布包、复盘并写规则。</span></li>
      <li><b>留给你</b><span>出镜、录音、审片（好不好看由你定）、在平台点发布。</span></li>
      <li><b>记录在哪</b><span>数据写回 studio.json；任务记录在数据目录的 automation.json。</span></li>
    </ul>
    <div class="auto-engine-foot"><button class="btn btn--sm" data-action="auto-refresh" data-focus="auto-refresh">${icon('refresh')}刷新状态</button><span class="auto-hint">${app.autoError ? esc(app.autoError) : '每 2 秒自动刷新'}</span></div>
  </article>`;

  const jobsPanel = `<section class="panel auto-jobs">
    <div class="auto-jobs-head"><div><p class="eyebrow">执行记录</p><h2 class="panel-title">AI 做了什么，都留在这里。</h2></div><span class="dsec-note">最近 30 条 · 关掉页面也会继续执行</span></div>
    ${jobs.length ? `<div class="auto-job-list">${jobs.map(autoJobHtml).join('')}</div>` : emptyHtml({ iconName: 'bolt', title: '还没有自动任务', text: '用上面的按钮发起第一条：一键生产、选题雷达或单步 AI。', inline: true })}
  </section>`;

  return `${pageHead('AUTOMATION · 不是提醒你，是替你做', '自动化', '选题雷达、调研、口播稿、发布包和复盘，都由本机 AI 在后台跑完并把结果写回。你只留下拍摄、审片和点发布。')}
    ${banner}
    <div class="auto-grid">
      <div class="auto-col">${produce}</div>
      <div class="auto-col auto-col--side">${enginePanel}</div>
    </div>
    <div class="auto-tools">${radar}${reviewTool}</div>
    ${jobsPanel}`;
}

function autoSavedResearchHtml(v) {
  if (!v.research) return '';
  return `<details class="auto-out auto-saved"><summary>${icon('search')}AI 调研简报${v.researchAt ? ` · ${esc(autoWhen(v.researchAt))}` : ''}</summary><pre>${esc(v.research)}</pre></details>`;
}
function autoSavedPackHtml(v) {
  const p = v.pack; if (!p) return '';
  return `<details class="auto-out auto-saved" open><summary>${icon('send')}AI 发布包${v.packAt ? ` · ${esc(autoWhen(v.packAt))}` : ''}</summary>
    <div class="auto-pack">
      ${(p.titles && p.titles.length) ? `<div class="auto-pack-row"><span class="auto-pack-k">标题候选</span><ol class="auto-pack-titles">${p.titles.map((t) => `<li>${esc(t)}</li>`).join('')}</ol></div>` : ''}
      ${(p.coverTexts && p.coverTexts.length) ? `<div class="auto-pack-row"><span class="auto-pack-k">封面主文案</span><div class="auto-pack-chips">${p.coverTexts.map((t) => `<span class="chip chip--accent">${esc(t)}</span>`).join('')}</div></div>` : ''}
      ${p.description ? `<div class="auto-pack-row"><span class="auto-pack-k">简介 / 文案</span><p class="auto-pack-text">${esc(p.description)}</p></div>` : ''}
      ${(p.tags && p.tags.length) ? `<div class="auto-pack-row"><span class="auto-pack-k">话题标签</span><div class="auto-pack-chips">${p.tags.map((t) => `<span class="chip">#${esc(t)}</span>`).join('')}</div></div>` : ''}
      ${(p.shots && p.shots.length) ? `<div class="auto-pack-row"><span class="auto-pack-k">分镜建议</span><ul class="auto-pack-shots">${p.shots.map((s) => `<li><span>「${esc(s.line)}」</span><i>${icon('arrow-right')}</i><em>${esc(s.broll)}</em></li>`).join('')}</ul></div>` : ''}
      ${p.notes ? `<p class="auto-pack-notes">${icon('note')}<span>${esc(p.notes)}</span></p>` : ''}
    </div>
  </details>`;
}
function autoOutputsHtml(v) {
  const r = autoSavedResearchHtml(v); const p = autoSavedPackHtml(v);
  if (!r && !p) return '';
  return `<section class="dsec auto-saved-wrap"><div class="dsec-head"><h3>AI 产物</h3><span class="dsec-note">已写回本地文件 · 自动生效</span></div>${r}${p}</section>`;
}

async function boot() {
  registerEvents();
  try {
    const [pbRes, stRes] = await Promise.all([fetch('/api/playbook'), fetch('/api/state')]);
    if (!pbRes.ok || !stRes.ok) throw new Error('本地服务返回了错误');
    app.playbook = await pbRes.json();
    const st = await stRes.json();
    if (!st.ok) throw new Error(st.error || '读取数据失败');
    app.state = st.state;
    app.dataFile = st.dataFile || '';
    app.route = currentRouteFromHash();
    app.topicDraft = freshTopicDraft();
    render();
    refreshAutomation();
    setInterval(() => { if (!document.hidden) refreshAutomation(); }, 2200);
    if (!app.state.videos.length && !app.state.topics.length) {
      // 空数据时保持静默：各页已有空状态引导
    }
  } catch (err) {
    const host = document.getElementById('app');
    if (host) host.innerHTML = `<div class="boot boot--err"><strong>片场打不开。</strong><br>${esc((err && err.message) || '未知错误')}<br><br>请确认本地服务仍在运行：在项目目录执行 <code>node studio/server.mjs</code>，然后刷新本页。<br><br><button class="btn" type="button" onclick="location.reload()">重新加载</button></div>`;
  }
}

boot();
