// ============================================================
// 搭建篇 5 · 第四个工具：GrepTool（按内容找）
// ------------------------------------------------------------
// 为什么搜索要独立成工具，而不是让模型 `bash: grep -rn xxx src`？
//
// 短期看，Bash 什么都能干，最省事。长期看，两笔债：
//   1. 工具语义混乱：模型要自己拼引号、转义、平台差异，每次都在
//      重新发明一个不可靠的 grep
//   2. 权限变粗：Bash 是一个"能干任何事"的黑盒，只读判定只能一刀切；
//      Grep 是明确的只读操作，接权限系统时可以放心放行
//
// 实现三层：
//   rg（首选，快一个数量级）→ 系统 grep（第二选择）→ 纯 Node 兜底（哪台机器都能跑）
// 第三层不是"多余的"，它是让这套代码在没有装 rg 的教室电脑上也能演示的原因。
// ============================================================

import { stat } from "node:fs/promises";

import { resolveWorkspacePath } from "./pathUtils.js";
import { runProcess } from "./procUtils.js";
import {
  clipLine,
  displayPath,
  globMatch,
  MAX_MATCHES,
  readTextSafe,
  toPosix,
  walkFiles,
} from "./searchUtils.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

type Engine = "ripgrep" | "grep" | "builtin";

interface SearchResult {
  lines: string[];
  engine: Engine;
}

function readString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function errorResult(content: string): ToolResult {
  return { content, isError: true };
}

/** 把 rg / grep 的输出行截成 `路径:行号:内容` 的可读形式 */
function clipMatchLine(line: string): string {
  const withoutCr = line.replace(/\r$/, "");
  return withoutCr.length > 320 ? `${withoutCr.slice(0, 320)}…` : withoutCr;
}

/**
 * 用外部二进制搜。
 * 返回值里 unavailable 表示"这台机器没装这个命令"，调用方据此决定回退。
 */
async function searchWithBinary(
  engine: "ripgrep" | "grep",
  pattern: string,
  scopeArg: string,
  include: string | undefined,
  context: ToolContext,
): Promise<{ result: SearchResult } | { unavailable: true } | { error: string }> {
  const isRg = engine === "ripgrep";

  const args = isRg
    ? [
        "--line-number",
        "--no-heading",
        "--color",
        "never",
        "--with-filename",
        "--max-columns",
        "320",
        ...(include ? ["--glob", include] : []),
        "-e",
        pattern,
        scopeArg,
      ]
    : [
        "-rn",
        "-E",
        "--color=never",
        ...(include ? [`--include=${include}`] : []),
        pattern,
        scopeArg,
      ];

  const command = isRg ? "rg" : "grep";
  const proc = await runProcess(command, args, {
    cwd: context.cwd,
    signal: context.abortSignal,
    timeoutMs: 20_000,
  });

  if (proc.unavailable) return { unavailable: true };
  if (proc.aborted) return { error: "Error: Grep cancelled." };

  // rg/grep：0 = 有匹配，1 = 没有匹配，2 = 出错
  if (proc.code !== 0 && proc.code !== 1) {
    const detail = proc.stderr.trim() || `exit code ${proc.code}`;
    return { error: `Error: grep failed: ${detail}` };
  }

  const lines = proc.stdout
    .split("\n")
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0)
    .map(clipMatchLine);

  return { result: { lines, engine: isRg ? "ripgrep" : "grep" } };
}

/** 纯 Node 兜底：走目录、逐行 test 正则。慢，但没有依赖 */
async function searchBuiltin(
  pattern: string,
  scope: string,
  include: string | undefined,
  context: ToolContext,
): Promise<{ result: SearchResult } | { error: string }> {
  let regex: RegExp;
  try {
    regex = new RegExp(pattern);
  } catch (err: unknown) {
    const detail = err instanceof Error ? err.message : String(err);
    return { error: `Error: Invalid regular expression: ${detail}` };
  }

  const scopeInfo = await stat(scope).catch(() => null);
  const isSingleFile = scopeInfo?.isFile() ?? false;

  const files = isSingleFile
    ? [scope]
    : (await walkFiles(scope, { signal: context.abortSignal })).files;

  const lines: string[] = [];

  for (const file of files) {
    if (context.abortSignal?.aborted) return { error: "Error: Grep cancelled." };
    if (lines.length >= MAX_MATCHES) break;

    const relative = displayPath(context.cwd, file);
    if (include) {
      const matchesInclude = include.includes("/")
        ? globMatch(relative, include)
        : globMatch(relative.split("/").pop() ?? relative, include);
      if (!matchesInclude) continue;
    }

    const text = await readTextSafe(file);
    if (text === null) continue;

    const fileLines = text.split("\n");
    for (let index = 0; index < fileLines.length; index += 1) {
      if (lines.length >= MAX_MATCHES) break;
      const line = fileLines[index];
      if (line !== undefined && regex.test(line)) {
        lines.push(`${relative}:${index + 1}:${clipLine(line)}`);
      }
    }
  }

  return { result: { lines, engine: "builtin" } };
}

export const grepTool: Tool = {
  name: "Grep",
  description:
    "Search file contents with a regular expression. Returns matching lines as `path:line:text`. " +
    "Use `include` to limit to a glob (e.g. \"*.ts\"). Prefer this over running grep through Bash.",

  inputSchema: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "Regular expression to search for (ripgrep syntax).",
      },
      path: {
        type: "string",
        description: "File or directory to search. Defaults to the working directory.",
      },
      include: {
        type: "string",
        description: "Only search files matching this glob, e.g. \"*.ts\" or \"src/**/*.ts\".",
      },
    },
    required: ["pattern"],
  },

  isReadOnly(): boolean {
    // 只读：权限系统可以跳过确认
    return true;
  },

  isEnabled(): boolean {
    return true;
  },

  async call(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const pattern = readString(input, "pattern");
    if (!pattern) {
      return errorResult('Error: Missing required parameter "pattern" (a non-empty string).');
    }

    const pathInput = readString(input, "path") ?? ".";
    const include = readString(input, "include");

    let resolved: string;
    try {
      resolved = resolveWorkspacePath(pathInput, context.cwd);
    } catch (err: unknown) {
      return errorResult(err instanceof Error ? `Error: ${err.message}` : `Error: ${String(err)}`);
    }

    if (context.abortSignal?.aborted) {
      return errorResult("Error: Grep cancelled.");
    }

    // 传给外部命令的 scope 用相对路径：输出里的路径也就是相对的，模型读起来干净
    const relativeScope = toPosix(displayPath(context.cwd, resolved));

    // 1. rg
    const viaRg = await searchWithBinary("ripgrep", pattern, relativeScope, include, context);
    let searched: SearchResult | undefined;
    if ("result" in viaRg) searched = viaRg.result;
    else if ("error" in viaRg) return errorResult(viaRg.error);

    // 2. 系统 grep
    if (!searched) {
      const viaGrep = await searchWithBinary("grep", pattern, relativeScope, include, context);
      if ("result" in viaGrep) searched = viaGrep.result;
      else if ("error" in viaGrep) return errorResult(viaGrep.error);
    }

    // 3. 纯 Node 兜底
    if (!searched) {
      const viaBuiltin = await searchBuiltin(pattern, resolved, include, context);
      if ("error" in viaBuiltin) return errorResult(viaBuiltin.error);
      searched = viaBuiltin.result;
    }

    if (searched.lines.length === 0) {
      return {
        content: `No matches for /${pattern}/ in ${relativeScope}${include ? ` (include: ${include})` : ""} [${searched.engine}]`,
      };
    }

    const shown = searched.lines.slice(0, MAX_MATCHES);
    const footer =
      searched.lines.length > MAX_MATCHES
        ? `\n\n(... ${searched.lines.length - MAX_MATCHES} more matches not shown)`
        : "";

    return {
      content:
        `${searched.lines.length} matches for /${pattern}/ in ${relativeScope} ` +
        `[${searched.engine}]\n\n${shown.join("\n")}${footer}`,
    };
  },
};
