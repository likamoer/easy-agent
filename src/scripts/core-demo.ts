// ============================================================
// 搭建篇 5 · 课堂演示脚本：六件工具的闭环（Write → Bash → 结论）
// ------------------------------------------------------------
// 这一篇讲完，Agent 第一次「能干活」了。学生最容易问的一句是：
//   「它真的写文件了吗？还是只是说它写了？」
// 这个脚本就是为这个问题做的：让模型自己创建 hello.ts、自己运行、
// 然后脚本**不经过模型**再跑一次，把磁盘上的文件内容打出来对照。
//
// 演示要看到的三件事：
//   1. 一句话 → 模型先 Write 再 Bash，两轮，中间没有人工干预
//   2. tool_result 里是真实的执行结果（"Created file" / "Hello, World!"）
//   3. 结束后 hello.ts 真的在磁盘上，`node hello.ts` 真的能跑
//
// 用法：
//     npm run demo:core                          # 真实调用模型
//     npm run demo:core -- --fake                # 离线：模型换剧本，工具真的执行
//     npm run demo:core -- --keep                # 演示后保留 hello.ts（默认删掉）
//     npm run demo:core -- --dump                # 结尾打印最终 messages JSON
// ============================================================

import "dotenv/config";

import { spawnSync } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import type Anthropic from "@anthropic-ai/sdk";

import { query } from "../core/index.js";
import type { LoopResult, QueryEvent } from "../core/index.js";
import { getAllTools, getToolsApiParams } from "../tools/index.js";
import type { StreamRequestParams } from "../services/api/types.js";
import type {
  ContentBlock,
  StreamEvent,
  StreamResult,
  Usage,
} from "../types/message.js";

// ============================================================
// 1. 颜色与排版（与 demo:tool / demo:loop 同一套，不引入依赖）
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
const magenta = (text: string): string => paint("35", text);

function tag(kind: "assistant" | "tool" | "result" | "turn" | "loop"): string {
  return dim(`[${kind.padEnd(9)}]`);
}

/** 把任意值压成一行，喂给终端 */
function oneLine(value: unknown, maxWidth = 120): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const single = (text ?? "").replace(/\s+/g, " ").trim();
  return single.length > maxWidth ? `${single.slice(0, maxWidth)}…` : single;
}

/** 工具结果的预览：只显示前几行，避免刷屏 */
function preview(text: string, maxLines = 4): string {
  const lines = text.split("\n");
  const shown = lines.slice(0, maxLines).map((line) => dim(`│ ${line}`));
  if (lines.length > maxLines) {
    shown.push(dim(`│ … (${lines.length - maxLines} more lines)`));
  }
  return shown.join("\n");
}

const HELLO_FILE = "hello.ts";
const HELLO_CONTENT = 'const greeting = "Hello, World!";\nconsole.log(greeting);\n';

const SYSTEM_PROMPT =
  "You are a helpful AI coding assistant working in a local project. Reply in Chinese. " +
  "Actually use the tools to do the work instead of describing what you would do. " +
  "When asked to create a file and run it, use Write first, then Bash. " +
  "Run the file with `node <path>` (this Node version runs .ts directly); do not install packages " +
  "or try other runtimes. Do not explore the environment, check versions, or list directories; " +
  "do exactly the requested task in as few tool calls as possible. Keep the final answer under 5 lines.";

// ============================================================
// 2. 参数
// ============================================================

interface Options {
  ask: string;
  fake: boolean;
  keep: boolean;
  dump: boolean;
  maxTurns: number;
}

function parseOptions(argv: string[]): Options {
  const options: Options = {
    ask: `在当前目录创建 ${HELLO_FILE}，打印 Hello World，然后运行它，把运行结果告诉我。`,
    fake: false,
    keep: false,
    dump: false,
    maxTurns: 8,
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
      case "--max-turns":
        options.maxTurns = Number(argv[++i] ?? "8") || 8;
        break;
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
        break;
      default:
        if (arg.startsWith("--ask=")) options.ask = arg.slice("--ask=".length);
        else if (arg.startsWith("--max-turns=")) {
          options.maxTurns = Number(arg.slice("--max-turns=".length)) || 8;
        }
        break;
    }
  }

  return options;
}

function printHelp(): void {
  process.stdout.write(
    [
      "",
      bold("npm run demo:core -- [选项]"),
      "",
      `  ${yellow("--ask")} "问题"     本轮要问模型的问题`,
      `  ${yellow("--fake")}          离线演示：模型用写死的剧本，工具仍然真的执行`,
      `  ${yellow("--keep")}          演示结束保留 ${HELLO_FILE}（默认删除）`,
      `  ${yellow("--dump")}          结尾打印最终 messages 的 JSON`,
      `  ${yellow("--max-turns")} N   循环上限（默认 8）`,
      "",
      "  演示内容：一句话 → Write 创建 hello.ts → Bash 运行 → 脚本独立验证磁盘上的文件",
      "",
    ].join("\n"),
  );
}

// ============================================================
// 3. 开场：工具菜单 + 任务
// ============================================================

function printBanner(options: Options): void {
  process.stdout.write(`\n${bold("╭─ 搭建篇 5 · 六件工具的闭环 ─────────────────────────────╮")}\n`);
  process.stdout.write(
    `│ ${cyan("Read")} 读   ${cyan("Write")} 写   ${cyan("Edit")} 改   ${cyan("Glob")} 找   ${cyan("Grep")} 搜   ${cyan("Bash")} 跑\n`,
  );
  process.stdout.write(`╰──────────────────────────────────────────────────────────╯\n`);
  process.stdout.write(
    dim(
      options.fake
        ? "模式：离线剧本（模型回复是写死的，Write / Bash 真的执行）\n"
        : "模式：真实模型（会用你 .env 里的 ANTHROPIC_AUTH_TOKEN）\n",
    ),
  );
  process.stdout.write(dim(`提问：${options.ask}\n`));
}

/** 打印发给 API 的菜单：模型每轮都靠这份 description 决定用哪个工具 */
function printMenu(): void {
  process.stdout.write(`\n${bold("① 发给 API 的菜单")}\n`);

  for (const tool of getAllTools()) {
    const firstLine = tool.description.split(".")[0] ?? "";
    process.stdout.write(`  ${cyan(tool.name.padEnd(6))} ${oneLine(firstLine, 90)}.\n`);

    const schema = tool.inputSchema;
    const required = new Set(schema.required ?? []);
    const params = Object.entries(schema.properties).map(([name, property]) => {
      const mark = required.has(name) ? "*" : "";
      return `${name}${mark}:${property.type}`;
    });
    process.stdout.write(`         ${dim(params.join("  "))}\n`);
  }

  process.stdout.write(dim("\n  * = required。参数和 description 就是模型的全部说明书。\n"));
}

// ============================================================
// 4. 假模型：三幕剧本（--fake）
// ============================================================

interface FakeStep {
  text: string;
  tool?: { id: string; name: string; input: Record<string, unknown> };
  stopReason: string;
}

const FAKE_STEPS: FakeStep[] = [
  {
    text: "我先创建 hello.ts。",
    tool: {
      id: "toolu_core_write",
      name: "Write",
      input: { file_path: HELLO_FILE, content: HELLO_CONTENT },
    },
    stopReason: "tool_use",
  },
  {
    text: "文件建好了，运行看看。",
    tool: {
      id: "toolu_core_bash",
      name: "Bash",
      input: { command: `node ${HELLO_FILE}` },
    },
    stopReason: "tool_use",
  },
  {
    text: "运行结果是 Hello, World! —— 文件确实写到了磁盘上，并且被 Node 执行了。",
    stopReason: "end_turn",
  },
];

/**
 * 造一个假的 streamMessage。
 * 关键点：query() 完全不知道它是假的 —— 循环、runTools、事件流都是真的。
 * 这样演示时既不用等 API，也不会因为网络问题翻车。
 */
function makeFakeStream(): (
  params: StreamRequestParams,
) => AsyncGenerator<StreamEvent, StreamResult> {
  return async function* fakeStream(params: StreamRequestParams) {
    // 第几轮：数一下 assistant 消息有几条
    const turnIndex = params.messages.filter((message) => message.role === "assistant").length;
    const step = FAKE_STEPS[turnIndex] ?? FAKE_STEPS[FAKE_STEPS.length - 1];
    if (step === undefined) throw new Error("fake script exhausted");

    yield { type: "message_start", messageId: `msg_fake_${turnIndex}` };

    const blocks: ContentBlock[] = [];

    if (step.text.length > 0) {
      for (let offset = 0; offset < step.text.length; offset += 8) {
        const piece = step.text.slice(offset, offset + 8);
        yield { type: "text", text: piece };
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      blocks.push({ type: "text", text: step.text });
    }

    if (step.tool) {
      yield { type: "tool_use_start", id: step.tool.id, name: step.tool.name };
      yield { type: "tool_use_input", partialJson: JSON.stringify(step.tool.input) };
      blocks.push({
        type: "tool_use",
        id: step.tool.id,
        name: step.tool.name,
        input: step.tool.input,
      });
    }

    const usage: Usage = {
      input_tokens: 420 + turnIndex * 160,
      output_tokens: 24 + step.text.length,
    };
    yield { type: "message_done", stopReason: step.stopReason, usage };

    return {
      assistantMessage: { role: "assistant", content: blocks },
      usage,
      stopReason: step.stopReason,
    };
  };
}

// ============================================================
// 5. 消息描述（收尾时画「消息数组长什么样」）
// ============================================================

function describeBlocks(blocks: string | ContentBlock[]): string {
  if (typeof blocks === "string") return `"${blocks.slice(0, 40)}"`;

  return blocks
    .map((block) => {
      if (block.type === "text") return `text(${block.text.length} 字)`;
      if (block.type === "tool_use") return `tool_use(${block.name})`;
      const length = typeof block.content === "string" ? block.content.length : 0;
      return `tool_result(${length} 字${block.is_error ? ", is_error" : ""})`;
    })
    .join(" + ");
}

function describeMessages(messages: Anthropic.MessageParam[]): string[] {
  return messages.map((message, index) => {
    const number = dim(String(index + 1).padStart(2, " ") + ".");
    const role = message.role === "assistant" ? magenta("assistant") : green("user     ");
    return `${number} ${role} ${describeBlocks(message.content as string | ContentBlock[])}`;
  });
}

function formatUsage(usage: Usage): string {
  return `${usage.input_tokens} in / ${usage.output_tokens} out`;
}

/**
 * 独立跑一次 hello.ts，把输出读回来。
 *
 * 为什么不用 spawnSync 的 encoding 直接收？因为有些沙箱 / CI 不允许创建管道
 * （spawn 直接 EPERM）。写到临时文件再读，任何环境都能跑。
 */
function runNodeScript(
  filePath: string,
  cwd: string,
): { code: number | null; stdout: string; stderr: string } {
  const dir = mkdtempSync(path.join(os.tmpdir(), "core-demo-"));
  const outPath = path.join(dir, "stdout.txt");
  const errPath = path.join(dir, "stderr.txt");
  const outFd = openSync(outPath, "w");
  const errFd = openSync(errPath, "w");

  let code: number | null = null;
  try {
    const run = spawnSync(process.execPath, [filePath], {
      cwd,
      stdio: ["ignore", outFd, errFd],
    });
    code = run.status;
  } finally {
    closeSync(outFd);
    closeSync(errFd);
  }

  const stdout = readFileSync(outPath, "utf-8").trim();
  const stderr = readFileSync(errPath, "utf-8").trim();
  rmSync(dir, { recursive: true, force: true });

  return { code, stdout, stderr };
}

// ============================================================
// 6. 主流程
// ============================================================

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const cwd = process.cwd();
  const helloPath = path.join(cwd, HELLO_FILE);

  printBanner(options);
  printMenu();

  // 清场：确保这次演示走的是 "Created file" 而不是 "Updated file"
  await rm(helloPath, { force: true });
  process.stdout.write(`\n${bold("② 清场")}\n  ${dim(`已删除旧的 ${HELLO_FILE}（如果存在），确保这次是"创建"`)}\n`);

  const controller = new AbortController();
  process.on("SIGINT", () => {
    controller.abort();
  });

  process.stdout.write(`\n${bold("③ 开始循环")}\n`);

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: options.ask }];

  const loop = query({
    messages,
    system: SYSTEM_PROMPT,
    tools: getToolsApiParams(),
    maxTurns: options.maxTurns,
    signal: controller.signal,
    cwd,
    streamFn: options.fake ? makeFakeStream() : undefined,
  });

  let turn = 0;
  let turnHeaderShown = false;
  let inText = false;

  function flushTextLine(): void {
    if (inText) {
      process.stdout.write("\n");
      inText = false;
    }
  }

  function ensureTurnHeader(): void {
    if (turnHeaderShown) return;
    turn += 1;
    turnHeaderShown = true;
    process.stdout.write(`\n${bold(`── 第 ${turn} 轮 ──`)}\n`);
  }

  function handleEvent(event: QueryEvent): void {
    if (event.type !== "text") flushTextLine();
    // 一轮的横幅放在"这一轮的第一件事"前面：可能是文本，也可能直接就是工具调用
    ensureTurnHeader();

    switch (event.type) {
      case "text": {
        if (!inText) {
          process.stdout.write(`${tag("assistant")} `);
          inText = true;
        }
        process.stdout.write(event.text);
        break;
      }

      case "assistant_message": {
        // 一条 assistant 消息可能带多个 tool_use：把每个的入参打出来
        const blocks = event.message.content;
        if (typeof blocks === "string") break;
        for (const block of blocks) {
          if (block.type !== "tool_use") continue;
          process.stdout.write(
            `${tag("tool")} ${bold(block.name)} ${dim(oneLine(block.input, 100))}\n`,
          );
        }
        break;
      }

      case "tool_use_done":
        process.stdout.write(
          `${tag("result")} ${event.isError ? red("✗") : green("✓")} ${bold(event.name)} ` +
            `${event.contentLength} 字符 · ${event.durationMs} ms\n`,
        );
        break;

      case "tool_result_message": {
        const blocks = event.message.content;
        if (typeof blocks === "string") break;
        for (const block of blocks) {
          if (block.type !== "tool_result") continue;
          if (typeof block.content === "string") {
            process.stdout.write(`${preview(block.content)}\n`);
          }
        }
        turnHeaderShown = false;
        break;
      }

      case "turn_complete":
        process.stdout.write(
          `${tag("turn")} stop_reason=${yellow(event.stopReason)} ` +
            `usage=${formatUsage(event.usage)}\n`,
        );
        turnHeaderShown = false;
        break;

      case "error":
        process.stdout.write(`${tag("turn")} ${red(event.error.message)}\n`);
        break;

      default:
        break;
    }
  }

  let result: LoopResult | undefined;

  while (true) {
    const step = await loop.next();
    if (step.done) {
      result = step.value;
      break;
    }
    handleEvent(step.value);
  }

  flushTextLine();

  if (!result) {
    process.stdout.write(red("循环没有返回结果。\n"));
    return;
  }

  // ---- 收尾：循环的四个数字 ----
  process.stdout.write(`\n${bold("④ 循环收尾")}\n`);
  process.stdout.write(
    `  terminationReason=${yellow(result.terminationReason)}  ` +
      `turns=${result.turnCount}  messages=${result.messages.length}  ` +
      `usage=${formatUsage(result.usage)}\n`,
  );

  // ---- 独立验证：不经过模型，直接看磁盘 ----
  process.stdout.write(`\n${bold("⑤ 独立验证（不经过模型）")}\n`);

  const onDisk = await readFile(helloPath, "utf-8").catch(() => null);
  if (onDisk === null) {
    process.stdout.write(`  ${red(`✗ 磁盘上没有 ${HELLO_FILE}`)}\n`);
  } else {
    process.stdout.write(`  ${green(`✓ 磁盘上确实有 ${HELLO_FILE}`)}（${onDisk.length} 字符）\n`);
    process.stdout.write(
      onDisk
        .split("\n")
        .slice(0, 6)
        .map((line) => dim(`  │ ${line}`))
        .join("\n") + "\n",
    );

    const run = runNodeScript(helloPath, cwd);
    if (run.code === 0 && run.stdout.length > 0) {
      process.stdout.write(`  ${green("✓ 直接执行 node hello.ts 的输出：")} ${run.stdout}\n`);
    } else {
      process.stdout.write(`  ${red("✗ 执行失败：")} ${run.stderr || `exit ${run.code}`}\n`);
    }
  }

  // ---- 最终回答 ----
  const lastAssistant = [...result.messages]
    .reverse()
    .find((message) => message.role === "assistant");
  if (lastAssistant && typeof lastAssistant.content !== "string") {
    const text = lastAssistant.content
      .filter((block) => block.type === "text")
      .map((block) => (block.type === "text" ? block.text : ""))
      .join("\n")
      .trim();
    if (text.length > 0) {
      process.stdout.write(`\n${bold("⑥ 模型的最终回答")}\n  ${oneLine(text, 200)}\n`);
    }
  }

  // ---- 消息数组 ----
  process.stdout.write(`\n${bold("⑦ 消息数组形状")}\n`);
  for (const line of describeMessages(result.messages)) {
    process.stdout.write(`  ${line}\n`);
  }

  if (options.dump) {
    process.stdout.write(`\n${bold("⑧ 最终 messages（JSON）")}\n`);
    process.stdout.write(`${JSON.stringify(result.messages, null, 2)}\n`);
  }

  // ---- 收场 ----
  if (!options.keep) {
    await rm(helloPath, { force: true });
    process.stdout.write(`\n${dim(`已清理 ${HELLO_FILE}（加 --keep 可保留）`)}\n`);
  }

  process.stdout.write(`\n${dim("一句话总结：它不是在描述操作，它是在执行操作。")}\n\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`\n${red(`演示失败：${message}`)}\n`);
  if (message.includes("ANTHROPIC_AUTH_TOKEN") || message.includes("API 密钥")) {
    process.stderr.write(
      yellow("没有读到 API 密钥。可以先用离线模式：npm run demo:core -- --fake\n"),
    );
  }
  process.exitCode = 1;
});
