#!/usr/bin/env node
// 片场 · 本地工作台服务
// 零依赖：只用 Node 内置模块。默认 http://127.0.0.1:4317
// 数据保存在 studio/data/studio.json（每次写入前保留一份 studio.backup.json）。

import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDefaultState } from './seed.mjs';
import { STAGES, TOPIC_DIMENSIONS, RULE_CATEGORIES, PLATFORMS, FORMATS, VERDICTS } from './playbook.mjs';
import { createAutomation } from './automation.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = process.env.STUDIO_DATA_DIR
  ? path.resolve(process.env.STUDIO_DATA_DIR)
  : path.join(__dirname, 'data');
const DATA_FILE = path.join(DATA_DIR, 'studio.json');
const BACKUP_FILE = path.join(DATA_DIR, 'studio.backup.json');
const HOST = process.env.HOST || '127.0.0.1';
const PORT = Number(process.env.PORT || process.env.STUDIO_PORT || 4317);
const MAX_BODY = 8 * 1024 * 1024;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.woff2': 'font/woff2',
};

const PLAYBOOK = {
  stages: STAGES.map(({ id, name, owner, ownerType, icon, question, summary, tasks, prompts }) => ({
    id, name, owner, ownerType, icon, question, summary, tasks, prompts,
  })),
  dimensions: TOPIC_DIMENSIONS,
  ruleCategories: RULE_CATEGORIES,
  platforms: PLATFORMS,
  formats: FORMATS,
  verdicts: VERDICTS,
};

function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function loadState() {
  ensureDataDir();
  if (!fs.existsSync(DATA_FILE)) {
    const fresh = createDefaultState();
    writeStateFile(JSON.stringify(fresh, null, 2));
    return fresh;
  }
  try {
    return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (err) {
    const broken = path.join(DATA_DIR, `studio.broken-${Date.now()}.json`);
    try { fs.copyFileSync(DATA_FILE, broken); } catch { /* ignore */ }
    if (fs.existsSync(BACKUP_FILE)) {
      const restored = JSON.parse(fs.readFileSync(BACKUP_FILE, 'utf8'));
      writeStateFile(JSON.stringify(restored, null, 2));
      console.warn(`[片场] studio.json 读取失败，已从备份恢复。损坏文件另存为 ${path.basename(broken)}`);
      return restored;
    }
    const fresh = createDefaultState();
    writeStateFile(JSON.stringify(fresh, null, 2));
    console.warn(`[片场] studio.json 读取失败，已用示例数据重新初始化。损坏文件另存为 ${path.basename(broken)}`);
    return fresh;
  }
}

function writeStateFile(text) {
  ensureDataDir();
  const tmp = `${DATA_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, DATA_FILE);
}

function saveState(raw) {
  if (!isValidState(raw)) return { ok: false, status: 400, error: '数据格式不正确：需要一个包含 videos / topics / rules 的对象。' };
  ensureDataDir();
  const now = new Date().toISOString();
  const state = { ...raw, schema: 1, meta: { ...(raw.meta || {}), name: '片场', updatedAt: now, rev: (Number(raw.meta && raw.meta.rev) || 0) + 1 } };
  if (fs.existsSync(DATA_FILE)) {
    try { fs.copyFileSync(DATA_FILE, BACKUP_FILE); } catch { /* ignore backup failure */ }
  }
  writeStateFile(JSON.stringify(state, null, 2));
  return { ok: true, status: 200, state, savedAt: now };
}

function isValidState(s) {
  return Boolean(s) && typeof s === 'object' && !Array.isArray(s)
    && Array.isArray(s.videos) && Array.isArray(s.topics) && Array.isArray(s.rules);
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('数据太大（超过 8MB）'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }
  if (rel === '/') rel = '/index.html';
  const abs = path.resolve(PUBLIC_DIR, `.${rel}`);
  const within = abs === PUBLIC_DIR || abs.startsWith(PUBLIC_DIR + path.sep);
  if (!within) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  fs.stat(abs, (err, stat) => {
    if (err || !stat.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('404 · 这里没有你要的文件');
      return;
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(abs).toLowerCase()] || 'application/octet-stream',
      'Content-Length': stat.size,
      'Cache-Control': 'no-cache',
      'X-Content-Type-Options': 'nosniff',
    });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(abs).pipe(res);
  });
}

let state = loadState();

// 自动化引擎：把提示词交给本机已登录的 opencode CLI，结果自动写回状态文件。
const automation = createAutomation({
  dataDir: DATA_DIR,
  readState: () => { state = loadState(); return state; },
  saveState: (next) => { const r = saveState(next); if (r.ok) state = r.state; return r; },
  log: (...args) => console.log(...args),
});

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const { pathname } = url;

    if (pathname === '/api/health') {
      sendJson(res, 200, { ok: true, app: '片场', time: new Date().toISOString() });
      return;
    }
    if (pathname === '/api/playbook' && req.method === 'GET') {
      sendJson(res, 200, PLAYBOOK);
      return;
    }
    if (pathname === '/api/samples' && req.method === 'GET') {
      sendJson(res, 200, createDefaultState());
      return;
    }
    if (pathname === '/api/automation' || pathname.startsWith('/api/automation/')) {
      await automation.handle(req, res, pathname, sendJson, readBody);
      return;
    }
    if (pathname === '/api/state' && req.method === 'GET') {
      const fresh = loadState();
      state = fresh;
      sendJson(res, 200, { ok: true, state, dataFile: DATA_FILE, rev: (fresh.meta && fresh.meta.rev) || 0 });
      return;
    }
    if (pathname === '/api/state' && req.method === 'PUT') {
      const text = await readBody(req);
      let parsed;
      try { parsed = JSON.parse(text); } catch { sendJson(res, 400, { ok: false, error: '请求不是合法的 JSON。' }); return; }
      const incoming = parsed && parsed.state !== undefined ? parsed.state : parsed;
      const incomingRev = incoming && incoming.meta ? (Number(incoming.meta.rev) || 0) : 0;
      const latest = loadState();
      const latestRev = latest && latest.meta ? (Number(latest.meta.rev) || 0) : 0;
      if (incomingRev < latestRev) {
        state = latest;
        sendJson(res, 409, { ok: false, conflict: true, error: '后台已更新，请重新加载', rev: latestRev });
        return;
      }
      const result = saveState(incoming);
      if (!result.ok) { sendJson(res, result.status, { ok: false, error: result.error }); return; }
      state = result.state;
      sendJson(res, 200, { ok: true, savedAt: result.savedAt, rev: result.state.meta.rev });
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, pathname);
      return;
    }
    res.writeHead(405, { Allow: 'GET, HEAD, PUT', 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Method not allowed');
  } catch (err) {
    console.error('[片场] 请求出错：', err);
    if (!res.headersSent) sendJson(res, err.status || 500, { ok: false, error: err.message || '服务器内部错误' });
    else res.end();
  }
});

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(`[片场] 端口 ${PORT} 已被占用。可以换一个端口启动，例如：$env:PORT=4321; node studio/server.mjs`);
  } else {
    console.error('[片场] 服务启动失败：', err);
  }
  process.exit(1);
});

server.listen(PORT, HOST, () => {
  console.log('');
  console.log('  片场 · 自媒体工作台');
  console.log(`  → http://${HOST}:${PORT}`);
  console.log(`  数据文件：${DATA_FILE}`);
  const eng = automation.engineInfo();
  console.log(`  自动化引擎：${eng.available ? '已就绪' : '未找到 opencode'} · ${eng.name} · ${eng.model}`);
  console.log('  按 Ctrl + C 停止服务');
  console.log('');
});
