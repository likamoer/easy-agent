// ============================================================
// 搭建篇 4 · 课堂演示脚本：看见 Agentic Loop 的每一次「呼吸」
// ------------------------------------------------------------
// 上一篇的 demo:tool 是「协议的显微镜」——看一次工具调用怎么发生。
// 这一篇的 demo:loop 换成「循环的示波器」——看 query() 一共吐了哪些事件。
//
// 为什么要专门做这个脚本？
//   Ink 界面把循环藏起来了：学生只看到文字出现、工具跑完。
//   但这一篇的核心是「循环 + 事件」，而事件是看不见的。
//   这个脚本把七种事件按顺序打印出来，学生能亲眼看到：
//     一次问答 = 2 次模型请求、4 条消息、若干事件
//     哪一条消息是 assistant、哪一条是 user（tool_result 为什么是 user）
//     Ctrl+C 之后循环是「aborted」而不是「报错」
//
// 用法：
//     npm run demo:loop                              # 真实调用模型
//     npm run demo:loop -- --fake                    # 离线：模型换剧本，循环和工具是真的
//     npm run demo:loop -- --ask "先读 README.md 再总结这个项目" --max-turns 2
//     npm run demo:loop -- --dump                    # 结尾打印最终 messages 的 JSON
// ============================================================

import "dotenv/config";

import type Anthropic from "@anthropic-ai/sdk";

import { query } from "../core/index.js";
import type { LoopResult, QueryEvent } from "../core/index.js";
import { getToolsApiParams } from "../tools/index.js";
import type { StreamRequestParams } from "../services/api/types.js";
import type {
  ContentBlock,
  StreamEvent,
  StreamResult,
  Usage,
} from "../types/message.js";

// ============================================================
// 1. 颜色与排版（和 demo:tool 一样的极简做法，不引入依赖）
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

/** [text  ] / [event ] / [result] */
function tag(kind: "text" | "event" | "result"): string {
  return dim(`[${kind.padEnd(6)}]`);
}

// ============================================================
// 2. 参数
// ============================================================

interface Options {
  ask: string;
  fake: boolean;
  dump: boolean;
  maxTurns: number;
}

function parseOptions(argv: string[]): Options {
  const options: Options = {
    ask: "先读 package.json，再告诉我这个项目用了哪些依赖。",
    fake: false,
    dump: false,
    maxTurns: 6,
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
      case "--dump":
        options.dump = true;
        break;
      case "--max-turns":
        options.maxTurns = Number(argv[++i] ?? "6") || 6;
        break;
      case "--help":
      case "-h":
        printHelp();
        process.exit(0);
        break;
      default:
        if (arg.startsWith("--ask=")) options.ask = arg.slice("--ask=".length);
        else if (arg.startsWith("--max-turns=")) {
          options.maxTurns = Number(arg.slice("--max-turns=".length)) || 6;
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
      bold("npm run demo:loop -- [选项]"),
      "",
      `  ${yellow("--ask")} "问题"     本轮要问模型的问题`,
      `  ${yellow("--fake")}          离线演示：模型用写死的剧本，循环和工具仍然真的跑`,
      `  ${yellow("--max-turns")} N   最多跑几轮（默认 6；设成 2 可以看到 max_turns 出口）`,
      `  ${yellow("--dump")}          结束时打印最终 messages 的 JSON`,
      "",
      "例：",
      '  npm run demo:loop -- --fake',
      '  npm run demo:loop -- --ask "先读 README.md，再总结这个项目的用途"',
      "  npm run demo:loop -- --fake --max-turns 2",
      "",
    ].join("\n"),
  );
}

// ============================================================
// 3. 开场：先说清楚要看什么
// ============================================================

const SYSTEM_PROMPT = [
  "你是这个项目的助教。用中文回答，尽量简短。",
  "需要看文件时使用 Read 工具；一轮只读一个文件，不要猜文件名。",
].join("");

function printBanner(options: Options): void {
  process.stdout.write(
    [
      "",
      bold("Agentic Loop 演示：query() 的事件流"),
      dim("─".repeat(64)),
      dim("七种事件（按用途分三类）："),
      `  ${cyan("text")}                 文本增量，一个字一个字来（流）`,
      `  ${cyan("tool_use_start")}       模型决定调工具（过程节点）`,
      `  ${cyan("tool_use_done")}        工具执行完了，带字符数和耗时（过程节点）`,
      `  ${cyan("turn_complete")}        一轮结束，带 stop_reason 和本轮用量（过程节点）`,
      `  ${magenta("assistant_message")}  这一轮模型的完整消息 → 追加进 messages（消息）`,
      `  ${magenta("tool_result_message")} 工具结果，role 是 user → 追加进 messages（消息）`,
      `  ${red("error")}                出错了，唯一会让界面变红的事件（异常）`,
      "",
      `提问：${bold(options.ask)}`,
      options.fake
        ? dim("模式：离线剧本（--fake）。模型那一侧是写死的，循环、工具执行、事件流都是真的。")
        : dim("模式：真实调用（需要 .env 里的 key）。Ctrl+C 可以中途打断，观察 aborted 出口。"),
      "",
    ].join("\n"),
  );
}

// ============================================================
// 4. 离线剧本：一个和 streamMessage 同形状的 streamFn
// ------------------------------------------------------------
// 这就是 QueryParams.streamFn 存在的意义：
// 换掉「模型说了什么」，循环本身一行都不用改。
// ============================================================

interface ScriptedStep {
  text: string;
  toolUse?: {
    id: string;
    name: string;
    input: Record<string, unknown>;
  };
  stopReason: "tool_use" | "end_turn";
}

const FAKE_STEPS: ScriptedStep[] = [
  {
    text: "我先读一下 package.json 看看依赖。",
    toolUse: { id: "toolu_fake_1", name: "Read", input: { file_path: "packge.json" } },
    stopReason: "tool_use",
  },
  {
    text: "文件名写错了（packge 少了个 a），我重试一次。",
    toolUse: { id: "toolu_fake_2", name: "Read", input: { file_path: "package.json", limit: 15 } },
    stopReason: "tool_use",
  },
  {
    text: "这个项目用了 4 个依赖：@anthropic-ai/sdk、dotenv、ink、react。启动方式是 npm run dev。",
    stopReason: "end_turn",
  },
];

/** 把一句话切成小段，模拟流式输出 */
function chunkText(text: string, size = 6): string[] {
  const chunks: string[] = [];
  for (let i = 0; i < text.length; i += size) {
    chunks.push(text.slice(i, i + size));
  }
  return chunks;
}

function makeFakeStream(): (params: StreamRequestParams) => AsyncGenerator<StreamEvent, StreamResult> {
  let turn = 0;

  return async function* fakeStream(): AsyncGenerator<StreamEvent, StreamResult> {
    const step = FAKE_STEPS[Math.min(turn, FAKE_STEPS.length - 1)];
    if (!step) throw new Error("剧本是空的");
    turn += 1;

    yield { type: "message_start", messageId: `msg_fake_${turn}` };

    for (const chunk of chunkText(step.text)) {
      yield { type: "text", text: chunk };
    }

    const content: ContentBlock[] = [{ type: "text", text: step.text }];

    if (step.toolUse) {
      yield {
        type: "tool_use_start",
        id: step.toolUse.id,
        name: step.toolUse.name,
      };
      yield {
        type: "tool_use_input",
        partialJson: JSON.stringify(step.toolUse.input),
      };
      content.push({
        type: "tool_use",
        id: step.toolUse.id,
        name: step.toolUse.name,
        input: step.toolUse.input,
      });
    }

    const usage: Usage = {
      input_tokens: 120 + turn * 40,
      output_tokens: 12 + step.text.length,
    };
    yield { type: "message_done", stopReason: step.stopReason, usage };

    return {
      assistantMessage: { role: "assistant", content },
      usage,
      stopReason: step.stopReason,
    };
  };
}

// ============================================================
// 5. 事件打印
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
  return messages.map((msg, index) => {
    const role = dim(String(index + 1).padStart(2, " ") + ".");
    const roleName = msg.role === "assistant" ? magenta("assistant") : green("user     ");
    return `${role} ${roleName} ${describeBlocks(msg.content as string | ContentBlock[])}`;
  });
}

function formatUsage(usage: Usage): string {
  return `${usage.input_tokens} in / ${usage.output_tokens} out`;
}

// ============================================================
// 6. 主流程
// ============================================================

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  printBanner(options);

  const controller = new AbortController();
  process.on("SIGINT", () => {
    // 第一次 Ctrl+C：让循环自己收尾（aborted 出口），而不是直接杀进程
    controller.abort();
  });

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: options.ask }];

  const loop = query({
    messages,
    system: SYSTEM_PROMPT,
    tools: getToolsApiParams(),
    maxTurns: options.maxTurns,
    signal: controller.signal,
    streamFn: options.fake ? makeFakeStream() : undefined,
  });

  // ---- 打印状态：一轮的标题、流式文本是否在行内、事件序列 ----
  let turn = 0;
  let turnHeaderShown = false;
  let inText = false;
  const sequence: string[] = [];
  const counts: Record<string, number> = {};
  let textChars = 0;

  function flushTextLine(): void {
    if (inText) {
      process.stdout.write("\n");
      inText = false;
    }
  }

  /** 一轮的开头：第一件事发生时才打印标题（没有开头事件就不知道轮次） */
  function ensureTurnHeader(): void {
    if (turnHeaderShown) return;
    turn += 1;
    turnHeaderShown = true;
    process.stdout.write(`\n${bold(`── 第 ${turn} 轮 ──`)}\n`);
  }

  function record(label: string): void {
    counts[label] = (counts[label] ?? 0) + 1;
    if (sequence[sequence.length - 1] !== label) sequence.push(label);
  }

  function handleEvent(event: QueryEvent): void {
    if (event.type !== "text") flushTextLine();

    switch (event.type) {
      case "text": {
        ensureTurnHeader();
        if (!inText) {
          process.stdout.write(`${tag("text")} `);
          inText = true;
          record("text");
        }
        textChars += event.text.length;
        process.stdout.write(event.text);
        break;
      }

      case "tool_use_start":
        ensureTurnHeader();
        process.stdout.write(
          `${tag("event")} ${"tool_use_start".padEnd(20)} ${bold(event.name)}  ${dim(event.id)}\n`,
        );
        record("tool_use_start");
        break;

      case "tool_use_done":
        process.stdout.write(
          `${tag("event")} ${"tool_use_done".padEnd(20)} ${bold(event.name)} ${
            event.isError ? red("✗") : green("✓")
          } ${event.contentLength} 字符 · ${event.durationMs} ms\n`,
        );
        record("tool_use_done");
        break;

      case "assistant_message":
        process.stdout.write(
          `${tag("event")} ${"assistant_message".padEnd(20)} ${magenta(
            describeBlocks(event.message.content as string | ContentBlock[]),
          )}\n`,
        );
        record("assistant_message");
        break;

      case "tool_result_message":
        process.stdout.write(
          `${tag("event")} ${"tool_result_message".padEnd(20)} ${green(
            describeBlocks(event.message.content as string | ContentBlock[]),
          )}\n`,
        );
        record("tool_result_message");
        turnHeaderShown = false; // 下一条事件就是下一轮了
        break;

      case "turn_complete":
        process.stdout.write(
          `${tag("event")} ${"turn_complete".padEnd(20)} turn=${event.turnCount}  stop_reason=${yellow(
            event.stopReason,
          )}  usage=${formatUsage(event.usage)}\n`,
        );
        record("turn_complete");
        turnHeaderShown = false;
        break;

      case "error":
        process.stdout.write(
          `${tag("event")} ${"error".padEnd(20)} ${red(event.error.message)}\n`,
        );
        record("error");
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

  // ---- 收尾：LoopResult 的四个字段 ----
  process.stdout.write(`\n${dim("─".repeat(64))}\n`);
  process.stdout.write(`${tag("result")} terminationReason: ${bold(result.terminationReason)}\n`);
  process.stdout.write(
    `${tag("result")} turnCount: ${result.turnCount}   messages: ${result.messages.length}\n`,
  );
  process.stdout.write(`${tag("result")} usage: ${formatUsage(result.usage)}\n`);

  if (result.terminationReason === "model_error") {
    process.stdout.write(
      dim("\n提示：没有可用 key 时，用 npm run demo:loop -- --fake 可以离线看完整流程。\n"),
    );
  }

  // ---- 事件序列：课堂板书用这一行 ----
  const sequenceText = sequence
    .map((label) => (label === "text" ? `${cyan(label)}${dim(`×${counts["text"] ?? 0}`)}` : label))
    .join(dim(" → "));
  process.stdout.write(`\n${bold("事件序列")}（text 按连续段合并）：\n  ${sequenceText}\n`);
  process.stdout.write(`  ${dim(`text 共 ${textChars} 字`)}\n`);

  // ---- 消息数组形状：学生最该记住的一张图 ----
  process.stdout.write(`\n${bold("最终消息数组")}（role 交替，tool_result 属于 user）：\n`);
  for (const line of describeMessages(result.messages)) {
    process.stdout.write(`  ${line}\n`);
  }

  if (options.dump) {
    process.stdout.write(`\n${bold("messages JSON")}：\n`);
    process.stdout.write(`${JSON.stringify(result.messages, null, 2)}\n`);
  }

  process.stdout.write("\n");
  if (result.terminationReason === "model_error") {
    process.exitCode = 1;
  }
}

main().catch((error: unknown) => {
  process.stdout.write(`\n${red("演示中断")}：${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
