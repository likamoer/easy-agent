// ============================================================
// 搭建篇 6 · 课堂演示脚本：System Prompt 动态组装
// ------------------------------------------------------------
// 这一篇讲完，学生最容易问的是：
//   「System Prompt 不就是一段写死的文字吗？为什么还要组装？」
//   「AGENT.md 改了，为什么要重启？」
// 这个脚本把这两件事演给学生看：
//
//   ① 静态区  —— 身份 / 风格 / 工具规则，跨会话不变
//   ② 动态区  —— Workspace / 日期 / OS / Git，每轮重建
//   ③ AGENT.md —— 全局 → 项目根 → 子目录，逐层合并，HTML 注释被清掉
//   ④ 每轮重建 —— 改完 AGENT.md，不重启，下一次组装立刻生效
//   ⑤ 问模型   —— 不传任何工具，模型只靠 System Prompt 里的上下文回答
//
// 用法：
//     npm run demo:prompt                          # 真实调用模型
//     npm run demo:prompt -- --fake                # 离线：模型换剧本，组装是真的
//     npm run demo:prompt -- --keep                # 演示后保留临时 AGENT.md 工作区
//     npm run demo:prompt -- --dump                # 结尾打印最终 system prompt
//     npm run demo:prompt -- --ask "你现在在哪个目录？"  # 自定义提问
// ============================================================

import "dotenv/config";

import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type Anthropic from "@anthropic-ai/sdk";

import { query } from "../core/index.js";
import type { LoopResult, QueryEvent, StreamFn } from "../core/index.js";
import { streamMessage } from "../services/api/streaming.js";
import type { StreamRequestParams } from "../services/api/types.js";
import {
  assembleSystemPrompt,
  buildSystemPrompt,
  formatEnvironment,
} from "../context/index.js";
import type { StreamEvent, StreamResult, Usage } from "../types/message.js";

// ============================================================
// 1. 颜色与排版（与 demo:tool / demo:loop / demo:core 同一套，不引入依赖）
// ============================================================

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

function paint(code: string, text: string): string {
  return useColor ? `\x1b[${code}m${text}\x1b[0m` : text;
}

const dim = (text: string): string => paint("2", text);
const bold = (text: string): string => paint("1", text);
const cyan = (text: string): string => paint("36", text);
const green = (text: string): string => paint("32", text);
const red = (text: string): string => paint("31", text);
const yellow = (text: string): string => paint("33", text);

function tag(kind: "assistant" | "user" | "turn" | "check"): string {
  return dim(`[${kind.padEnd(9)}]`);
}

function oneLine(value: unknown, maxWidth = 160): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const single = (text ?? "").replace(/\s+/g, " ").trim();
  return single.length > maxWidth ? `${single.slice(0, maxWidth)}…` : single;
}

const DEFAULT_ASK =
  "请只根据你的系统上下文回答：你现在在哪个目录工作？今天是几号？" +
  "项目约定里要求你怎么回答？不要调用任何工具。";

const ROOT_RULE_1 = "回答先给结论，再给细节；不确定时先读文件，不要猜。";
const ROOT_RULE_2 = "所有回答末尾附上一句：以上规则来自 AGENT.md。";
const SUB_RULE = "修改 src 下的文件前，先读一遍对应测试。";

const ROOT_AGENT_MD = `# 项目约定（演示用）
<!-- 这是写给维护者看的注释，模型不需要看到：演示时会被清掉 -->

- ${ROOT_RULE_1}
`;

const SUB_AGENT_MD = `# src 目录约定
<!-- 同样会被清掉 -->

- ${SUB_RULE}
`;

// ============================================================
// 2. 参数
// ============================================================

interface Options {
  ask: string;
  fake: boolean;
  keep: boolean;
  dump: boolean;
}

function printHelp(): void {
  process.stdout.write(
    [
      "",
      bold("npm run demo:prompt -- [选项]"),
      "",
      `  ${yellow("--ask")} "问题"   本轮要问模型的问题`,
      `  ${yellow("--fake")}        离线演示：模型用写死的剧本，Prompt 组装是真的`,
      `  ${yellow("--keep")}        演示结束保留临时 AGENT.md 工作区（默认删除）`,
      `  ${yellow("--dump")}        结尾打印最终 system prompt`,
      "",
      "  演示内容：静态区 → 动态环境 → AGENT.md 多级加载 → 每轮重建 → 模型问答",
      "",
    ].join("\n"),
  );
}

function parseOptions(argv: string[]): Options {
  const options: Options = {
    ask: DEFAULT_ASK,
    fake: false,
    keep: false,
    dump: false,
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === undefined) continue;

    switch (arg) {
      case "--ask":
        options.ask = argv[++i] ?? options.ask;
        break;
      case "--fake":
        options.fake = true;
        break;
      case "--keep":
        options.keep = true;
        break;
      case "--dump":
        options.dump = true;
        break;
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
        break;
      default:
        if (arg.startsWith("--ask=")) options.ask = arg.slice("--ask=".length);
        break;
    }
  }

  return options;
}

// ============================================================
// 3. 开场
// ============================================================

function printBanner(options: Options): void {
  process.stdout.write(`\n${bold("╭─ 搭建篇 6 · System Prompt 动态组装 ───────────────────────╮")}\n`);
  process.stdout.write(
    `│ ${cyan("静态区")} 人设规则   ${cyan("动态区")} 环境 / 日期 / Git   ${cyan("AGENT.md")} 项目记忆   ${cyan("每轮重建")}\n`,
  );
  process.stdout.write(`╰──────────────────────────────────────────────────────────╯\n`);
  process.stdout.write(
    dim(
      options.fake
        ? "模式：离线剧本（模型回复是写死的；②③④ 是真实的组装结果）\n"
        : "模式：真实模型（会用你 .env 里的 ANTHROPIC_AUTH_TOKEN）\n",
    ),
  );
  process.stdout.write(dim(`提问：${options.ask}\n`));
}

// ============================================================
// 4. 假模型：真正能证明「模型收到的是最新 prompt」
// ============================================================

function makeFakeStream(): StreamFn {
  return async function* fakeStream(params: StreamRequestParams) {
    const system = params.system ?? "";

    const workspace = /^Workspace: (.+)$/m.exec(system)?.[1] ?? "(unknown)";
    const date = /^Today's date: (.+)$/m.exec(system)?.[1] ?? "(unknown)";
    const hasRootRule = system.includes(ROOT_RULE_1);
    const hasAddedRule = system.includes(ROOT_RULE_2);

    const parts = [
      `我现在在 ${workspace} 工作；今天是 ${date}。`,
      `AGENT.md 的约定要求：${hasRootRule ? ROOT_RULE_1 : "(没有读到 AGENT.md)"}`,
    ];
    if (hasAddedRule) parts.push("以上规则来自 AGENT.md。");
    const answer = parts.join("");

    yield { type: "message_start", messageId: "msg_fake_prompt" };
    for (let offset = 0; offset < answer.length; offset += 8) {
      yield { type: "text", text: answer.slice(offset, offset + 8) };
      await new Promise((resolve) => setTimeout(resolve, 10));
    }

    const usage: Usage = { input_tokens: 900, output_tokens: answer.length };
    yield { type: "message_done", stopReason: "end_turn", usage };

    return {
      assistantMessage: { role: "assistant", content: [{ type: "text", text: answer }] },
      usage,
      stopReason: "end_turn",
    };
  };
}

function formatUsage(usage: Usage): string {
  return `${usage.input_tokens} in / ${usage.output_tokens} out`;
}

/** 把动态区里「Project instructions」之后的部分截出来，单独展示 */
function memorySectionOf(dynamicText: string): string {
  const marker = "Project instructions";
  const index = dynamicText.indexOf(marker);
  if (index === -1) return dynamicText;
  return dynamicText.slice(index).replace(/\n?<\/SYSTEM_DYNAMIC_CONTEXT>\s*$/, "");
}

// ============================================================
// 5. 主流程
// ============================================================

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));

  printBanner(options);

  const demoRoot = await mkdtemp(path.join(os.tmpdir(), "easy-agent-prompt-demo-"));
  const demoCwd = path.join(demoRoot, "src");
  await mkdir(demoCwd, { recursive: true });
  await writeFile(path.join(demoRoot, "AGENT.md"), ROOT_AGENT_MD, "utf-8");
  await writeFile(path.join(demoCwd, "AGENT.md"), SUB_AGENT_MD, "utf-8");

  let exitCode = 0;
  try {
    // ---------- ① 静态区 ----------
    const base = await assembleSystemPrompt({
      cwd: demoCwd,
      projectRoot: demoRoot,
      includeUserMemory: false,
    });

    process.stdout.write(`\n${bold("① 静态区（跨会话、跨项目都不变）")}\n`);
    for (const line of base.staticText.split("\n")) {
      process.stdout.write(`  ${dim(line)}\n`);
    }
    process.stdout.write(
      dim(`  共 ${base.staticText.split("\n").length} 行 / ${base.staticText.length} 字符\n`),
    );
    process.stdout.write(
      dim("  放在最前面：它是稳定前缀，prefix cache 可以命中；变的都放后面。\n"),
    );

    // ---------- ② 动态区：真实项目环境 ----------
    const live = await assembleSystemPrompt({ cwd: process.cwd() });
    process.stdout.write(`\n${bold("② 动态区：当前真实环境（每轮请求前重建）")}\n`);
    for (const line of formatEnvironment(live.environment).split("\n")) {
      process.stdout.write(`  ${dim(line)}\n`);
    }

    // ---------- ③ AGENT.md 多级加载 ----------
    process.stdout.write(`\n${bold("③ AGENT.md 多级加载（全局 → 项目根 → 子目录）")}\n`);
    process.stdout.write(dim(`  演示工作区：${demoRoot}\n`));
    for (const memory of base.memories) {
      process.stdout.write(
        `  ${cyan(`[${memory.scope}]`)} ${memory.source}\n` +
          `    ${dim(`清掉注释 ${memory.removedComments} 处${memory.truncated ? "，已截断" : ""}`)}\n`,
      );
    }
    process.stdout.write(`  ${green("✓")} 合并顺序：用户级 → 项目根 → 当前目录\n`);
    process.stdout.write(
      memorySectionOf(base.dynamicText)
        .split("\n")
        .map((line) => `  ${dim(line)}`)
        .join("\n") + "\n",
    );

    // ---------- ④ 每轮重建：改 AGENT.md 不用重启 ----------
    process.stdout.write(`\n${bold("④ 每轮重建：改完 AGENT.md，不重启就生效")}\n`);
    const beforeLength = base.text.length;

    await writeFile(
      path.join(demoRoot, "AGENT.md"),
      `${ROOT_AGENT_MD}- ${ROOT_RULE_2}\n`,
      "utf-8",
    );

    const after = await assembleSystemPrompt({
      cwd: demoCwd,
      projectRoot: demoRoot,
      includeUserMemory: false,
    });
    const staticUnchanged = after.staticText === base.staticText;
    const dynamicChanged = after.dynamicText !== base.dynamicText;
    process.stdout.write(
      `  prompt 长度：${beforeLength} → ${after.text.length} 字符\n`,
    );
    process.stdout.write(
      `  ${staticUnchanged ? green("✓") : red("✗")} 静态区没变（稳定前缀可缓存）  ` +
        `${dynamicChanged ? green("✓") : red("✗")} 动态区已更新（下一轮请求直接生效）\n`,
    );
    process.stdout.write(
      `  ${after.text.includes(ROOT_RULE_2) ? green("✓") : red("✗")} 新增的 AGENT.md 规则已出现在 prompt 里\n`,
    );

    // ---------- ⑤ 问模型：不传任何工具 ----------
    process.stdout.write(`\n${bold("⑤ 问模型（不传工具，模型只能靠 system 回答）")}\n`);
    process.stdout.write(`${tag("user")} ${options.ask}\n`);

    const controller = new AbortController();
    process.on("SIGINT", () => {
      controller.abort();
    });

    let systemCalls = 0;
    const capturedSystem: string[] = [];
    const innerStream: StreamFn = options.fake ? makeFakeStream() : streamMessage;
    const capturingStream: StreamFn = async function* capturing(params) {
      capturedSystem.push(params.system ?? "");
      return yield* innerStream(params);
    };

    const system = async (): Promise<string> => {
      systemCalls++;
      return buildSystemPrompt({
        cwd: demoCwd,
        projectRoot: demoRoot,
        includeUserMemory: false,
      });
    };

    const loop = query({
      messages: [{ role: "user", content: options.ask }],
      system,
      signal: controller.signal,
      cwd: demoCwd,
      streamFn: capturingStream,
    });

    let result: LoopResult | undefined;
    let inText = false;

    function handleEvent(event: QueryEvent): void {
      switch (event.type) {
        case "text":
          if (!inText) {
            process.stdout.write(`${tag("assistant")} `);
            inText = true;
          }
          process.stdout.write(event.text);
          break;

        case "assistant_message":
          if (inText) {
            process.stdout.write("\n");
            inText = false;
          }
          break;

        case "turn_complete":
          process.stdout.write(
            `${tag("turn")} stop_reason=${yellow(event.stopReason)} ` +
              `usage=${formatUsage(event.usage)}\n`,
          );
          break;

        case "error":
          process.stdout.write(`${tag("turn")} ${red(event.error.message)}\n`);
          break;

        default:
          break;
      }
    }

    while (true) {
      const step = await loop.next();
      if (step.done) {
        result = step.value;
        break;
      }
      handleEvent(step.value);
    }

    if (inText) process.stdout.write("\n");

    if (!result) {
      process.stdout.write(red("循环没有返回结果。\n"));
      exitCode = 1;
    } else {
      process.stdout.write(
        `\n${bold("⑥ 校验：发给模型的就是最新组装的 prompt")}\n`,
      );
      process.stdout.write(
        `  组装函数被调用 ${systemCalls} 次；api 层收到 system 字符串 ${capturedSystem.length} 次\n`,
      );
      process.stdout.write(
        `  ${capturedSystem.some((text) => text.includes(ROOT_RULE_2)) ? green("✓") : red("✗")} 发给模型的 system 里含新增的 AGENT.md 规则\n`,
      );
      process.stdout.write(
        `  ${green("✓")} 循环结束：terminationReason=${yellow(result.terminationReason)}  turns=${result.turnCount}\n`,
      );

      if (options.dump) {
        process.stdout.write(`\n${bold("⑦ 最终 system prompt（完整文本）")}\n`);
        process.stdout.write(`${capturedSystem[0] ?? ""}\n`);
      }
    }
  } finally {
    if (!options.keep) {
      await rm(demoRoot, { recursive: true, force: true });
      process.stdout.write(`\n${dim("已清理临时 AGENT.md 工作区（加 --keep 可保留）")}\n`);
    } else {
      process.stdout.write(`\n${dim(`已保留演示工作区：${demoRoot}`)}\n`);
    }
    process.stdout.write(`\n${dim("一句话总结：System Prompt 不是一段死文字，而是每轮现装的上下文。")}\n\n`);
  }

  if (exitCode !== 0) process.exitCode = exitCode;
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`\n${red(`演示失败：${message}`)}\n`);
  if (message.includes("ANTHROPIC_AUTH_TOKEN") || message.includes("API 密钥")) {
    process.stderr.write(
      yellow("没有读到 API 密钥。可以先用离线模式：npm run demo:prompt -- --fake\n"),
    );
  }
  process.exitCode = 1;
});
