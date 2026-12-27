#!/usr/bin/env node
// 片场 · 一键启动：拉起本地服务 → 等它就绪 → 打开浏览器
// 用法：node studio/start.mjs        （可选：$env:PORT=4321; node studio/start.mjs）
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || process.env.STUDIO_PORT || 4317);
const url = `http://127.0.0.1:${port}`;
const serverPath = path.join(__dirname, 'server.mjs');
const noOpen = Boolean(process.env.STUDIO_NO_OPEN);

async function healthy() {
  try {
    const r = await fetch(`${url}/api/health`);
    return r.ok;
  } catch {
    return false;
  }
}

function openBrowser(target) {
  if (noOpen) return;
  let cmd;
  let args;
  if (process.platform === 'win32') {
    cmd = 'cmd';
    args = ['/c', 'start', '', target];
  } else if (process.platform === 'darwin') {
    cmd = 'open';
    args = [target];
  } else {
    cmd = 'xdg-open';
    args = [target];
  }
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
  } catch {
    // 打不开浏览器也没关系，地址已经打印出来了
  }
}

console.log(' 片场 · 自媒体工作台');
console.log(` 启动地址：${url}`);

// 已经有实例在跑？直接把浏览器叫过来。
if (await healthy()) {
  console.log(' 片场已经在运行，直接为你打开。');
  openBrowser(url);
  process.exit(0);
}

const child = spawn(process.execPath, [serverPath], {
  env: { ...process.env, PORT: String(port) },
  stdio: 'inherit',
});
let opened = false;
const startedAt = Date.now();

child.on('exit', (code) => {
  if (!opened) console.error('\n 服务没有启动成功，请查看上面的报错。');
  process.exit(code ?? 0);
});

for (let i = 0; i < 60; i += 1) {
  await new Promise((r) => setTimeout(r, 250));
  if (await healthy()) {
    opened = true;
    console.log(`\n ✔ 片场已就绪：${url}`);
    console.log(' 数据保存在 studio/data/studio.json，只在这台电脑上。');
    console.log(' 使用期间请不要关闭这个窗口（Ctrl+C 即可停止）。\n');
    openBrowser(url);
    break;
  }
  if (Date.now() - startedAt > 15000) break;
}
if (!opened) {
  console.error('\n 等待服务就绪超时，请手动访问上面的地址或查看报错。');
  child.kill();
  process.exit(1);
}

// 窗口关闭 / Ctrl+C：连同子进程一起收掉
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    try {
      child.kill();
    } catch {
      /* ignore */
    }
    process.exit(0);
  });
}
