// ============================================================
// 搭建篇 5 · 第六个工具：BashTool（最强，也最需要克制）
// ------------------------------------------------------------
// 前面五个工具都在"文件"这个盒子里：读、写、改、搜、找。
// Bash 把盒子打开了 —— 它能跑测试、装依赖、git 提交、起服务。
// 一个 Agent 有没有"真的能干活"的感觉，八成来自这一个工具。
//
// 但它是唯一一个"能删库"的工具。所以这一章真正的重点不是"怎么执行"，
// 而是执行外面的四道护栏：
//   1. stdout / stderr 分开收 —— 错误信息和正常输出混在一起，模型会误判
//   2. 默认超时 120000ms —— dev server 这种永不退出的命令必须能杀掉
//   3. 接 AbortSignal —— 用户按 Ctrl+C，子进程也要跟着死，不能留孤儿
//   4. 输出上限 30000 字符，且**明确标记截断** ——
//      悄悄截断比不截断更危险：模型以为输出就这么多，会基于残缺信息下结论
//
// 原版 Claude Code 还有 sandbox、后台任务、持久 shell、权限规则匹配。
// 这里只留"跑一条命令并收干净"，因为上面四条已经能挡住 90% 的坑。
// ============================================================

import path from "node:path";

import { resolveWorkspacePath } from "./pathUtils.js";
import { runProcess } from "./procUtils.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

/** 两分钟。超过这个时间还没结束的命令，要么本来就不该这么跑，要么它出问题了 */
export const DEFAULT_BASH_TIMEOUT_MS = 120_000;
/** 单次命令最多回传多少字符。上下文很贵，一次 `cat` 就能把它烧掉 */
export const MAX_OUTPUT_CHARS = 30_000;

/**
 * 只读命令白名单（9 项）。
 * 这是给第 8 篇的权限系统留的钩子：命中白名单的命令可以不问用户直接跑。
 * 为什么是这 9 个？它们只读不写、不改状态、不联网。
 */
const READ_ONLY_COMMANDS = new Set(["ls", "cat", "grep", "rg", "find", "pwd"]);
const READ_ONLY_GIT_SUBCOMMANDS = new Set(["status", "log", "diff"]);

function readString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (typeof value !== "string") return undefined;
  return value;
}

function errorResult(content: string): ToolResult {
  return { content, isError: true };
}

/**
 * 单条命令是否只读。
 *
 * 为什么要逐段拆？因为 `ls && rm -rf /` 的第一段是只读的，
 * 但整条命令不是。`&&`、`||`、`|`、`;` 都要拆开，每一段都只读才算只读。
 *
 * 为什么要拦重定向和命令替换？`cat a > b` 的第一段是 cat（只读），
 * 可整体在写文件；`echo $(rm x)` 更直接。这类语法一律判为"不可判定"。
 */
export function isReadOnlyCommand(command: string): boolean {
  const trimmed = command.trim();
  if (trimmed.length === 0) return false;

  // 重定向 / 反引号 / 命令替换：静态看根本不知道它要干什么，一律不放行
  if (/[><`]|\$\(/.test(trimmed)) return false;

  const segments = trimmed
    .split(/(?:&&|\|\||[|;])/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);

  if (segments.length === 0) return false;
  return segments.every(isReadOnlySegment);
}

function isReadOnlySegment(segment: string): boolean {
  const tokens = segment.split(/\s+/);
  const first = tokens[0];
  if (first === undefined) return false;

  // 用 basename：/bin/ls 和 ls 是同一条命令
  const executable = path.basename(first).replace(/\.exe$/i, "");
  if (executable === "git") {
    const subcommand = tokens[1];
    return subcommand !== undefined && READ_ONLY_GIT_SUBCOMMANDS.has(subcommand);
  }
  return READ_ONLY_COMMANDS.has(executable);
}

/** 平台相关的 shell 与参数。POSIX 用 -lc，Windows 用 cmd /c */
function shellInvocation(command: string): { shell: string; args: string[] } {
  if (process.platform === "win32") {
    return {
      shell: process.env.ComSpec ?? "cmd.exe",
      args: ["/d", "/s", "/c", command],
    };
  }
  return {
    shell: process.env.SHELL ?? "/bin/sh",
    args: ["-lc", command],
  };
}

/**
 * 拼最终回传：先拼完整文本，再统一截断。
 * 先截断会丢掉 stderr 的结尾，而错误信息往往就在结尾。
 */
function formatOutput(stdout: string, stderr: string, exitCode: number | null): string {
  const parts: string[] = [];
  const body = stdout.trimEnd();
  if (body.length > 0) parts.push(body);
  if (stderr.trim().length > 0) parts.push(`[stderr]\n${stderr.trimEnd()}`);

  let content = parts.join("\n\n");
  if (content.length === 0) content = "(no output)";

  if (content.length > MAX_OUTPUT_CHARS) {
    // 必须明确告诉模型："你看到的不是全部"
    content =
      content.slice(0, MAX_OUTPUT_CHARS) +
      `\n\n[output truncated: showing first ${MAX_OUTPUT_CHARS} of ${content.length} characters]`;
  }

  if (exitCode !== null && exitCode !== 0) {
    content += `\n\n(exit code ${exitCode})`;
  }

  return content;
}

export const bashTool: Tool = {
  name: "Bash",
  description:
    `Run a shell command in the working directory and return its combined output. ` +
    `Use for build/test/git/system tasks that the other tools cannot do. ` +
    `Times out after ${DEFAULT_BASH_TIMEOUT_MS} ms and output is capped at ${MAX_OUTPUT_CHARS} characters. ` +
    (process.platform === "win32"
      ? `The shell is cmd.exe: use && and ||, but avoid POSIX-only syntax such as $(...), 2>/dev/null and parentheses. `
      : `The shell is /bin/sh. `) +
    `Prefer Read/Grep/Glob over cat/grep/find when possible.`,

  inputSchema: {
    type: "object",
    properties: {
      command: {
        type: "string",
        description: "The shell command to run. Runs in the working directory.",
      },
      timeout_ms: {
        type: "integer",
        description: `Timeout in milliseconds. Defaults to ${DEFAULT_BASH_TIMEOUT_MS}. Use a smaller value for commands that may hang.`,
      },
    },
    required: ["command"],
  },

  isReadOnly(): boolean {
    // Bash 整体不可判定：同一条命令既可能是 `ls`，也可能是 `rm`。
    // 接口层面的 isReadOnly() 没有 input，所以只能保守返回 false；
    // 命令级判定走下面的 isReadOnlyCommand()，由权限层在拿到命令后再问一次。
    return false;
  },

  isEnabled(): boolean {
    return true;
  },

  async call(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const command = readString(input, "command");
    if (command === undefined || command.trim().length === 0) {
      return errorResult('Error: Missing required parameter "command" (a non-empty string).');
    }

    // Bash 的工作目录是 cwd 本身；这里不解析 command 里的路径（shell 自己会做）。
    // 但至少确认 cwd 在存在，避免 spawn 时报一句难懂的 ENOENT。
    try {
      resolveWorkspacePath(".", context.cwd);
    } catch (err: unknown) {
      return errorResult(err instanceof Error ? `Error: ${err.message}` : `Error: ${String(err)}`);
    }

    if (context.abortSignal?.aborted) {
      return errorResult("Error: Bash cancelled.");
    }

    const requestedTimeout = input["timeout_ms"];
    const timeoutMs =
      typeof requestedTimeout === "number" && Number.isFinite(requestedTimeout) && requestedTimeout > 0
        ? Math.min(Math.floor(requestedTimeout), 600_000)
        : DEFAULT_BASH_TIMEOUT_MS;

    const { shell, args } = shellInvocation(command);
    const proc = await runProcess(shell, args, {
      cwd: context.cwd,
      timeoutMs,
      // 收集上限给到截断线的 4 倍：够判断"到底被截了多少"，又不至于吃内存
      maxBuffer: MAX_OUTPUT_CHARS * 4,
      signal: context.abortSignal,
      // 非交互模式：有些工具会等 TTY 输入，等不到就卡死
      env: { ...process.env, CI: "1", NO_COLOR: "1", TERM: "dumb" },
    });

    if (proc.aborted) {
      return errorResult(
        `Error: Command aborted by user.\n\n${formatOutput(proc.stdout, proc.stderr, null)}`,
      );
    }

    if (proc.timedOut) {
      return errorResult(
        `Error: Command timed out after ${timeoutMs} ms and was killed.\n\n` +
          formatOutput(proc.stdout, proc.stderr, null),
      );
    }

    const content = formatOutput(proc.stdout, proc.stderr, proc.code);
    const failed = proc.code !== 0;
    return failed ? { content, isError: true } : { content };
  },
};
