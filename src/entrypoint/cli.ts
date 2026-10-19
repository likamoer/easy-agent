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
        "  /exit /quit   退出",
      ].join("\n"),
    );
    process.exit(0);
  }

  // ---------- 解析 --model ----------
  const modelIndex = process.argv.indexOf("--model");
  const model = modelIndex !== -1 ? process.argv[modelIndex + 1] : undefined;

  // ---------- 动态加载 React / Ink ----------
  const React = await import("react");
  const { render } = await import("ink");
  const { App } = await import("../ui/App.js");
  const { DEFAULT_MODEL, getAnthropicClient } = await import("../services/api/client.js");

  const resolvedModel = model ?? DEFAULT_MODEL;

  // 启动前先校验一次密钥，避免用户输完消息才看到难看的 SDK 报错
  getAnthropicClient();

  const system = "You are a helpful AI coding assistant. Be concise and direct.";

  const { waitUntilExit } = render(
    React.createElement(App, { model: resolvedModel, system }),
  );
  await waitUntilExit();
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`Fatal: ${message}`);
  process.exit(1);
});
