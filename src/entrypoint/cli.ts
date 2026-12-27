#!/usr/bin/env node
// ============================================================
// 搭建篇 2 · CLI 入口：延迟加载
// ------------------------------------------------------------
// 关键设计：--version / --help 是高频快查命令，
// 如果在顶部静态 import React、Ink、Anthropic SDK，
// 用户只想看个版本号也要等几百毫秒的模块加载。
// 所以快路径先返回，重模块用动态 import() 按需加载。
// ============================================================

import "dotenv/config";

import type { PermissionMode } from "../permissions/index.js";

const VERSION = "0.1.0";

async function main(): Promise<void> {
  // ---------- 快路径：不加载 React / Ink ----------
  if (process.argv.includes("--version") || process.argv.includes("-v")) {
    console.log(`easy-agent v${VERSION}`);
    process.exit(0);
  }

  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    console.log(
      [
        `easy-agent v${VERSION} — Terminal-native agentic coding system`,
        "",
        "用法:",
        "  agent                    启动交互式终端对话",
        "  agent --model <model>    指定模型（默认读 ANTHROPIC_MODEL）",
        "  agent --permission-mode <default|plan|auto>  指定权限模式（覆盖 settings.json）",
        "  agent --dump-system-prompt  打印当前组装好的 System Prompt 并退出",
        "  agent --version          查看版本",
        "  agent --help             查看帮助",
        "",
        "交互快捷键:",
        "  Enter         发送消息",
        "  Ctrl+C        中断当前请求（空闲时无效）",
        "  Ctrl+D        退出程序",
        "",
        "本地命令:",
        "  /clear        清空会话历史",
        "  /history      查看当前会话消息条数",
        "  /tools        列出已注册的工具",
        "  /mode [default|plan|auto]  查看或切换权限模式",
        "  /permissions  查看当前权限配置与 session 规则",
        "  /exit /quit   退出",
        "",
        "课堂演示脚本:",
        "  npm run demo:tool   一次工具调用的全过程（搭建篇 3）",
        "  npm run demo:loop   Agentic Loop 的七种事件（搭建篇 4）",
        "  npm run demo:core   六件工具的闭环：Write + Bash（搭建篇 5）",
        "  npm run demo:prompt System Prompt 动态组装（搭建篇 6）",
        "  npm run demo:perm   权限模型 Allow / Ask / Deny（搭建篇 7）",
        "  五个都支持 --fake 离线演示，--help 看选项",
      ].join("\n"),
    );
    process.exit(0);
  }

  // ---------- --dump-system-prompt：不启动 UI，也不需要 API key ----------
  if (process.argv.includes("--dump-system-prompt")) {
    const { buildSystemPrompt } = await import("../context/systemPrompt.js");
    console.log(await buildSystemPrompt({ cwd: process.cwd() }));
    process.exit(0);
  }

  // ---------- 解析 --model ----------
  const modelIndex = process.argv.indexOf("--model");
  const model = modelIndex !== -1 ? process.argv[modelIndex + 1] : undefined;

  // ---------- 解析 --permission-mode ----------
  let permissionMode: PermissionMode | undefined;
  const permissionModeIndex = process.argv.indexOf("--permission-mode");
  if (permissionModeIndex !== -1) {
    const raw = process.argv[permissionModeIndex + 1];
    const { isPermissionMode } = await import("../permissions/index.js");
    if (!isPermissionMode(raw)) {
      console.error("Invalid --permission-mode value. Use default | plan | auto.");
      process.exit(1);
    }
    permissionMode = raw;
  }

  // ---------- 动态加载 React / Ink ----------
  const React = await import("react");
  const { render } = await import("ink");
  const { App } = await import("../ui/App.js");
  const { DEFAULT_MODEL, getAnthropicClient } = await import("../services/api/client.js");

  const resolvedModel = model ?? DEFAULT_MODEL;

  // 启动前先校验一次密钥，避免用户输完消息才看到难看的 SDK 报错
  getAnthropicClient();

  // 每轮请求前重新组装：日期、Git 状态、AGENT.md 都会跟着最新状态走
  const { buildSystemPrompt } = await import("../context/systemPrompt.js");
  // const system = "You are a helpful AI coding assistant. Be concise and direct.";
  const system = () => buildSystemPrompt({ cwd: process.cwd() });

  const { waitUntilExit } = render(
    React.createElement(App, { model: resolvedModel, system, permissionMode }),
    { exitOnCtrlC: false },
  );
  await waitUntilExit();
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Fatal: ${message}`);
  process.exit(1);
});
