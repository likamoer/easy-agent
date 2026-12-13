// ============================================================
// 搭建篇 3 · 课堂演示脚本：把「AI 拿起工具」的全过程摊开给你看
// ------------------------------------------------------------
// 为什么要有这个脚本？
//   Ink 界面很漂亮，但它把一次工具调用压成了一行 ⚡ Using tool: Read。
//   上课时学生看不到：菜单长什么样、模型怎么开口、tool_use 里到底是什么、
//   工具返回的东西怎么回到对话里、下一轮模型又看到了什么。
//
//   这个脚本把每一步都打印出来 —— 它不是 UI，是一台「协议的显微镜」。
//
// 用法：
//     npm run demo:tool                              # 真实调用模型（需要 .env 里的 key）
//     npm run demo:tool -- --ask "src 目录里有什么"    # 换个问题
//     npm run demo:tool -- --fake                    # 离线演示：不调 API，工具真的执行
//     npm run demo:tool -- --dump                    # 结尾打印完整的 messages JSON
//
//   --fake 是给「教室网不好 / 没配 key」准备的：模型那一侧换成写死的剧本，
//   工具那一侧仍然是真实的 fileReadTool。于是「错误反馈回路」照样能演。
// ============================================================

import "dotenv/config";

import type Anthropic from "@anthropic-ai/sdk";

import { DEFAULT_MODEL } from "../services/api/client.js";
import { streamMessage } from "../services/api/streaming.js";
import { findToolByName, getToolsApiParams } from "../tools/index.js";
import type { ContentBlock, StreamEvent, Usage } from "../types/message.js";
import type { ToolContext, ToolResult } from "../types/tool.js";

// ============================================================
// 1. 一点点颜色
// ------------------------------------------------------------
// 不引入 chalk：一个教学脚本不值得为三个色号装一个依赖。
// 非 TTY（比如把输出重定向到文件）或 NO_COLOR 时自动降级成纯文本。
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

// ============================================================
// 2. 小工具：spinner、分隔线、截断
// ============================================================

const SPINNER_FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

interface Spinner {
  stop: () => void;
}

/** 终端里的原地转圈：\r 回到行首，再覆盖写 */
function startSpinner(label: string): Spinner {
  let frame = 0;
  let stopped = false;

  // 不是真终端（比如把输出重定向到文件、或 CI 里跑）就不要画动画：
  // 那些 \r 会变成一堆删不掉的控制字符，日志会糊成一片。
  if (!process.stdout.isTTY) {
    return { stop: () => {} };
  }

  const draw = (): void => {
    const char = SPINNER_FRAMES[frame % SPINNER_FRAMES.length] ?? "-";
    frame++;
    process.stdout.write(`\r${dim(char)} ${dim(label)}`);
  };

  draw();
  const timer = setInterval(draw, 80);

  return {
    stop: () => {
      if (stopped) return;
      stopped = true;
      clearInterval(timer);
      process.stdout.write(`\r${" ".repeat(60)}\r`); // 擦掉这一行
    },
  };
}

function rule(title: string): void {
  const line = "─".repeat(64);
  process.stdout.write(`\n${dim(line)}\n${bold(title)}\n${dim(line)}\n`);
}

function preview(text: string, maxLines = 6, maxWidth = 100): string {
  return text
    .split("\n")
    .slice(0, maxLines)
    .map((line) => {
      const cut = line.length > maxWidth ? `${line.slice(0, maxWidth)}…` : line;
      return `  ${dim("│")} ${dim(cut)}`;
    })
    .join("\n");
}

/** 屏幕上的 JSON 输入：一行，太长就截断（终端里不需要看完整个 schema） */
function oneLine(value: unknown, maxWidth = 88): string {
  const text = JSON.stringify(value);
  return text.length > maxWidth ? `${text.slice(0, maxWidth)}…` : text;
}

function isToolUse(block: ContentBlock): block is Extract<ContentBlock, { type: "tool_use" }> {
  return block.type === "tool_use";
}

function isText(block: ContentBlock): block is Extract<ContentBlock, { type: "text" }> {
  return block.type === "text";
}

function blocksToText(blocks: ContentBlock[]): string {
  return blocks.filter(isText).map((block) => block.text).join("");
}

// ============================================================
// 3. 命令行参数
// ============================================================

interface Options {
  ask: string;
  fake: boolean;
  dump: boolean;
  maxTurns: number;
}

function parseOptions(argv: string[]): Options {
  const options: Options = {
    ask: "这个项目都用了哪些依赖？先读 package.json 再回答。",
    fake: false,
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
      bold("npm run demo:tool -- [选项]"),
      "",
      `  ${yellow("--ask")} "问题"     本轮要问模型的问题`,
      `  ${yellow("--fake")}          离线演示：模型用写死的剧本，工具仍然真的执行`,
      `  ${yellow("--dump")}          结束时打印完整的 messages JSON（配合 4.10 板书）`,
      `  ${yellow("--max-turns")} N   最多跑几轮（默认 8）`,
      "",
      "例：",
      '  npm run demo:tool -- --ask "src/tools 里有哪些文件？"',
      "  npm run demo:tool -- --fake",
      "",
    ].join("\n"),
  );
}

// ============================================================
// 4. 一轮的产出：这次模型说了什么、要调什么工具
// ------------------------------------------------------------
// blocks 就是 assistant message 的 content —— 文字块和 tool_use 块混在一起，
// 顺序就是模型说话的顺序。id 由 API 分配，tool_result 靠它配对。
// ============================================================

interface TurnPlan {
  /** 剧本模式（--fake）下为 true，屏幕上标 [scripted] 以区别于真模型 */
  scripted: boolean;
  blocks: ContentBlock[];
  stopReason: string;
  usage?: Usage;
  /** 文字是否已经在流式过程中打印过（真实模式） */
  streamed: boolean;
}

// ============================================================
// 5. 执行一次工具调用
// ============================================================

interface ToolRun {
  /** 交给 API 的 tool_result 内容（就是 ToolResult.content，原样） */
  content: string;
  isError: boolean;
  ms: number;
}

async function runToolUse(name: string, input: Record<string, unknown>, context: ToolContext): Promise<ToolRun> {
  const startedAt = Date.now();

  const tool = findToolByName(name);
  if (!tool) {
    // 4.8 的第一个坑：忘了注册。不崩，回一条错误让模型自己看着办。
    return {
      content: `Error: Unknown tool "${name}"`,
      isError: true,
      ms: Date.now() - startedAt,
    };
  }

  const result: ToolResult = await tool.call(input, context);
  return {
    content: result.content,
    isError: result.isError === true,
    ms: Date.now() - startedAt,
  };
}

// ============================================================
// 6. 打印菜单：模型到底看见了什么
// ============================================================

function printMenu(): void {
  const params = getToolsApiParams();

  rule("① 每轮请求都带上的 tool 菜单（getToolsApiParams）");
  if (params.length === 0) {
    process.stdout.write(`${red("  （空数组：模型没有工具可用，只能嘴上说说）")}\n`);
    return;
  }

  for (const param of params) {
    process.stdout.write(`  ${green("●")} ${bold(param.name)}\n`);

    // description 会被模型整段读进去，所以写得长；屏上只显示第一句
    const summary = param.description.split("\n")[0] ?? "";
    const shortSummary = summary.length > 96 ? `${summary.slice(0, 96)}…` : summary;
    process.stdout.write(`    ${dim(shortSummary)}\n`);

    const properties = param.input_schema.properties ?? {};
    const required = new Set(param.input_schema.required ?? []);

    for (const [key, schema] of Object.entries(properties)) {
      const mark = required.has(key) ? red("*") : " ";
      const schemaType =
        typeof schema === "object" && schema !== null && "type" in schema
          ? String((schema as { type: unknown }).type)
          : "?";
      process.stdout.write(`    ${mark} ${key}${dim(`: ${schemaType}`)}\n`);
    }
    process.stdout.write(`    ${dim("（* = required）")}\n`);
  }
}

// ============================================================
// 7. 打印一轮：模型说了什么、要调什么、结果是什么
// ============================================================

async function printTurnPlan(
  plan: TurnPlan,
  turn: number,
  context: ToolContext,
  messages: Anthropic.MessageParam[],
): Promise<ToolResultSummary> {
  const text = blocksToText(plan.blocks);
  const toolUses = plan.blocks.filter(isToolUse);

  // ---- 模型说的话（真实模式已经在流式时打印过）----
  if (!plan.streamed) {
    if (text.trim()) {
      const tag = plan.scripted ? magenta("[scripted]") : magenta("[assistant]");
      process.stdout.write(`${tag} ${text.trim()}\n`);
    } else if (toolUses.length > 0) {
      process.stdout.write(`${dim("[assistant] （这一轮没有文字，直接调工具）")}\n`);
    }
  }

  // ---- 追加 assistant 消息（里面有 tool_use，这是下一轮的"请求"）----
  messages.push({
    role: "assistant",
    content: plan.blocks as unknown as Anthropic.MessageParam["content"],
  });

  // ---- 没有工具调用：这一轮就是最终回答 ----
  if (toolUses.length === 0) {
    process.stdout.write(`${dim(`stop_reason: ${plan.stopReason}`)}\n`);
    return { toolResultMsg: null, usage: plan.usage ?? null };
  }

  // ---- 有工具调用：逐个执行，收集 tool_result ----
  const toolResults: ContentBlock[] = [];

  for (const toolUse of toolUses) {
    process.stdout.write(`\n${yellow("[tool_use ]")} ${bold(toolUse.name)} ${dim(oneLine(toolUse.input))}\n`);

    const spinner = startSpinner(`running ${toolUse.name}`);
    const run = await runToolUse(toolUse.name, toolUse.input, context);
    spinner.stop();

    const status = run.isError ? red("✗ is_error: true") : green("✓ ok");
    const lineCount = run.content.split("\n").length;
    process.stdout.write(
      `${yellow("[tool_result]")} ${status} ${dim(`· ${run.content.length} 字符 · ${run.ms} ms`)}\n`,
    );
    process.stdout.write(`${preview(run.content)}\n`);
    if (lineCount > 6) {
      process.stdout.write(`  ${dim("│")} ${dim(`…… 共 ${lineCount} 行，屏上只显示前 6 行`)}\n`);
    }

    toolResults.push({
      type: "tool_result",
      tool_use_id: toolUse.id, // 配对的关键：就是上面那个 tool_use 的 id
      content: run.content, // 原样放进去 —— 这就是 ToolResult.content 是字符串的原因
      ...(run.isError ? { is_error: true } : {}),
    });
  }

  // ---- 工具结果必须装进一条 user 消息（4.10 的重点）----
  const toolResultMsg: Anthropic.MessageParam = {
    role: "user",
    content: toolResults as unknown as Anthropic.MessageParam["content"],
  };
  messages.push(toolResultMsg);

  process.stdout.write(
    `${dim(`（这条 user 消息里装着 ${toolResults.length} 个 tool_result —— 工具结果属于「用户方」）`)}\n`,
  );

  return { toolResultMsg, usage: plan.usage ?? null };
}

interface ToolResultSummary {
  toolResultMsg: Anthropic.MessageParam | null;
  usage: Usage | null;
}

// ============================================================
// 8. 真实模式：流式跑一轮
// ------------------------------------------------------------
// 注意一个细节：tool_use 的 input 在流式过程中只是一段段 JSON 字符串，
// 直到 message_done 才拼成对象。所以这里先把 id/name 记下来，
// 最后从 assistantMessage.content 里取"拼好的"版本 —— 不要自己解析 partialJson。
// ============================================================

async function runRealTurn(messages: Anthropic.MessageParam[], context: ToolContext): Promise<TurnPlan> {
  const spinner = startSpinner("waiting for model");
  let started = false;

  const generator = streamMessage({
    // streamMessage 用的是通信层自己的消息类型（比 SDK 的更窄），这里收口
    messages: messages as unknown as Parameters<typeof streamMessage>[0]["messages"],
    system:
      "You are a helpful AI coding assistant. Reply in Chinese. " +
      "When a question is about this project, use the Read tool to check the files before answering. " +
      // 课堂演示用的收敛规则：工具一次一个、别猜文件名、答案别写论文
      "Read at most one file per turn. Do not guess filenames that were not mentioned, " +
      "and if a file is missing do not try other extensions. " +
      "Keep the final answer within 6 lines.",
    tools: getToolsApiParams(),
    signal: context.abortSignal,
  });

  let stopReason = "end_turn";
  let usage: Usage | undefined;
  let blocks: ContentBlock[] = [];

  while (true) {
    const { value, done } = await generator.next();

    if (done) {
      const final = value;
      stopReason = final?.stopReason ?? "end_turn";
      usage = final?.usage;
      // 拼好的 assistant message：文字 + 参数已解析的 tool_use
      blocks = (final?.assistantMessage.content ?? []) as ContentBlock[];
      break;
    }

    const event = value as StreamEvent;
    if (event.type === "text") {
      if (!started) {
        spinner.stop();
        process.stdout.write(`${magenta("[assistant]")} `);
        started = true;
      }
      process.stdout.write(event.text); // 逐字上屏
    }
  }

  spinner.stop();
  if (started) process.stdout.write("\n");

  return { scripted: false, blocks, stopReason, usage, streamed: started };
}

// ============================================================
// 9. fake 模式：写死的剧本（离线，不联网）
// ------------------------------------------------------------
// 三幕剧，正是 4.8 里那个「错误是反馈回路」的例子：
//   第 1 幕：把 package.json 拼错成 packge.json  → 工具报错
//   第 2 幕：模型看到错误，改对文件名 → 工具成功
//   第 3 幕：模型拿着文件内容作答
// 工具仍然是真实的 fileReadTool —— 假掉的只有"模型在想什么"。
// ============================================================

interface FakeStep {
  text: string;
  toolUses: Array<{ name: string; input: Record<string, unknown> }>;
}

const FAKE_STEPS: FakeStep[] = [
  {
    text: "我先看一下项目根目录的 package.json。",
    toolUses: [{ name: "Read", input: { file_path: "packge.json" } }],
  },
  {
    text: "文件名写错了（packge 少了个 a），我改成 package.json 再读一次。",
    toolUses: [{ name: "Read", input: { file_path: "package.json", limit: 15 } }],
  },
  { text: "", toolUses: [] },
];

function scriptedTurn(turn: number, messages: Anthropic.MessageParam[]): TurnPlan {
  const step = FAKE_STEPS[turn - 1];
  if (!step) {
    return { scripted: true, blocks: [], stopReason: "end_turn", streamed: false };
  }

  const blocks: ContentBlock[] = [];

  let text = step.text;

  // 最后一幕：从上一轮的 tool_result 里把总行数抠出来，证明「模型真的看了结果」
  if (turn === FAKE_STEPS.length) {
    const last = messages[messages.length - 1];
    const lastBlocks = last && typeof last.content !== "string"
      ? (last.content as unknown as ContentBlock[])
      : [];

    const raw = lastBlocks
      .filter((block): block is Extract<ContentBlock, { type: "tool_result" }> => block.type === "tool_result")
      .map((block) => (typeof block.content === "string" ? block.content : ""))
      .join("\n");

    const match = /\((\d+) lines\)/.exec(raw);
    const lines = match?.[1] ?? "?";

    text =
      `package.json 一共 ${lines} 行。核心依赖是 @anthropic-ai/sdk、dotenv、ink、react；` +
      "开发依赖是 typescript、tsx 和两个类型包。" +
      "注意，这里没有引入任何「框架」级依赖 —— 流式通信、Agentic Loop、工具系统都是这个仓库自己写的。";
  }

  if (text) blocks.push({ type: "text", text });

  step.toolUses.forEach((toolUse, index) => {
    blocks.push({
      type: "tool_use",
      id: `toolu_fake_${turn}_${index + 1}`,
      name: toolUse.name,
      input: toolUse.input,
    });
  });

  return {
    scripted: true,
    blocks,
    stopReason: step.toolUses.length > 0 ? "tool_use" : "end_turn",
    streamed: false,
  };
}

// ============================================================
// 10. 结尾：把消息数组的形状画出来（4.10 那块黑板）
// ============================================================

function describeMessages(messages: Anthropic.MessageParam[]): string[] {
  return messages.map((msg) => {
    if (typeof msg.content === "string") {
      const text = msg.content.length > 30 ? `${msg.content.slice(0, 30)}…` : msg.content;
      return `${cyan(msg.role.padEnd(9))} ${dim("text")} ${text}`;
    }

    // SDK 的 ContentBlockParam 比我们的 ContentBlock 更宽（多了 image/document 等），
    // 这里只看自己塞进去的那三种块，所以收窄回 ContentBlock 再判断
    const blocks = msg.content as unknown as ContentBlock[];
    const parts = blocks.map((block) => {
      if (block.type === "text") return dim(`text(${block.text.length} 字)`);
      if (block.type === "tool_use") return yellow(`tool_use(${block.name})`);
      if (block.type === "tool_result") {
        const content = typeof block.content === "string" ? block.content : JSON.stringify(block.content);
        return green(`tool_result(${content.length} 字符${block.is_error ? " ✗" : ""})`);
      }
      return dim(String((block as { type?: string }).type));
    });

    return `${cyan(msg.role.padEnd(9))} ${parts.join(dim(" + "))}`;
  });
}

// ============================================================
// 11. 主流程
// ============================================================

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));

  process.stdout.write(
    `\n${bold("Easy Agent · 第四篇演示")} ${dim(`（模型: ${options.fake ? "scripted（离线剧本）" : DEFAULT_MODEL}）`)}\n`,
  );

  printMenu();

  rule("② 用户提问");
  process.stdout.write(`${green("❯")} ${options.ask}\n`);

  const messages: Anthropic.MessageParam[] = [{ role: "user", content: options.ask }];
  const context: ToolContext = { cwd: process.cwd() };

  let totalIn = 0;
  let totalOut = 0;

  for (let turn = 1; turn <= options.maxTurns; turn++) {
    // 先把这一轮的分隔线打出来，再去请求模型 ——
    // 否则流式文字会跑在「第 N 轮」标题的上面，看着像上一轮说的话
    rule(`第 ${turn} / ${options.maxTurns} 轮`);

    const plan = options.fake
      ? scriptedTurn(turn, messages)
      : await runRealTurn(messages, context);

    // 剧本演完了（最后一幕没有文字也没有工具）
    if (plan.blocks.length === 0) break;

    const { toolResultMsg, usage } = await printTurnPlan(plan, turn, context, messages);

    if (usage) {
      totalIn += usage.input_tokens;
      totalOut += usage.output_tokens;
    }

    // 没有工具调用 = 这一轮就是最终回答，循环结束
    if (!toolResultMsg) break;
  }

  rule("③ 收尾");
  process.stdout.write(`  ${dim("消息条数:")} ${bold(String(messages.length))}`);
  if (!options.fake) {
    process.stdout.write(`   ${dim("tokens:")} ${totalIn} in / ${totalOut} out`);
  }
  process.stdout.write("\n");

  describeMessages(messages).forEach((line, index) => {
    process.stdout.write(`  ${dim(`${index + 1}.`)} ${line}\n`);
  });

  process.stdout.write(
    `\n  ${dim("结论：模型没有「读文件」的能力，它只会说「请用 Read 读 package.json」。")}\n`,
  );
  process.stdout.write(
    `  ${dim("文件内容是我们的进程读出来、塞回对话里的 —— 这就是 tool_result 的全部秘密。")}\n\n`,
  );

  if (options.dump) {
    rule("④ messages 的原始 JSON（可以直接贴进 PPT）");
    process.stdout.write(`${JSON.stringify(messages, null, 2)}\n`);
  }
}

// ============================================================
// 12. 入口：把「没配 key」这类错误翻译成一句人话
// ============================================================

void main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);

  if (message.includes("ANTHROPIC_AUTH_TOKEN")) {
    process.stderr.write(`\n${red("✗ 没有读到 API 密钥。")}\n`);
    process.stderr.write(`  ${dim("想先看效果，不联网也能跑：")}\n`);
    process.stderr.write(`  ${bold("npm run demo:tool -- --fake")}\n\n`);
    return;
  }

  process.stderr.write(`\n${red("✗ 演示失败：")} ${message}\n\n`);
  process.exitCode = 1;
});
