// ============================================================
// 搭建篇 5 · 第五个工具：GlobTool（按文件名找）
// ------------------------------------------------------------
// Grep 找"内容里有什么"，Glob 找"哪个文件叫这个名字"。
// 两个工具分开，是因为模型问的问题本来就是两种：
//   "谁用了 resolveWorkspacePath？"      → Grep
//   "所有的 .test.ts 在哪？"             → Glob
//
// 如果都塞给 Bash，模型就得记住 `find . -name "*.test.ts"` 还是
// `ls **/*.test.ts`，以及 Windows 上该用什么。工具的存在就是把这些
// 平台差异吃掉，让模型只说意图。
//
// 引擎同样三层：rg --files（首选）→ 纯 Node 走目录（兜底）。
// 不用 find/git ls-files 做第二层：前者在 Windows 上参数不一样，
// 后者依赖 git 仓库；少一层平台分支，代码更好讲。
// ============================================================

import { stat } from "node:fs/promises";

import { resolveWorkspacePath } from "./pathUtils.js";
import { runProcess } from "./procUtils.js";
import { displayPath, globMatch, MAX_MATCHES, toPosix, walkFiles } from "./searchUtils.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

function readString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function errorResult(content: string): ToolResult {
  return { content, isError: true };
}

interface GlobResult {
  files: string[];
  engine: "ripgrep" | "builtin";
}

/** 首选：rg --files -g <pattern>。它连 .gitignore 都替我们读好了 */
async function globWithRipgrep(
  pattern: string,
  relativeScope: string,
  context: ToolContext,
): Promise<{ result: GlobResult } | { unavailable: true } | { error: string }> {
  const proc = await runProcess("rg", ["--files", "--glob", pattern, relativeScope], {
    cwd: context.cwd,
    signal: context.abortSignal,
    timeoutMs: 20_000,
  });

  if (proc.unavailable) return { unavailable: true };
  if (proc.aborted) return { error: "Error: Glob cancelled." };

  // rg --files：0 = 成功（可能是空列表），1 = 没有文件，2 = 出错
  if (proc.code !== 0 && proc.code !== 1) {
    const detail = proc.stderr.trim() || `exit code ${proc.code}`;
    return { error: `Error: glob failed: ${detail}` };
  }

  const files = proc.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(toPosix);

  return { result: { files, engine: "ripgrep" } };
}

/** 兜底：走目录 + path.matchesGlob。没有 rg 的机器靠它 */
async function globBuiltin(
  pattern: string,
  scope: string,
  context: ToolContext,
): Promise<GlobResult> {
  const info = await stat(scope).catch(() => null);
  const files = info?.isFile()
    ? [scope]
    : (await walkFiles(scope, { signal: context.abortSignal })).files;

  const matched = files
    .map((file) => displayPath(context.cwd, file))
    .filter((relative) => globMatch(relative, pattern))
    .sort((a, b) => a.localeCompare(b));

  return { files: matched, engine: "builtin" };
}

export const globTool: Tool = {
  name: "Glob",
  description:
    "Find files by glob pattern, e.g. \"**/*.ts\" or \"src/**/*.test.ts\". " +
    "Returns matching paths relative to the working directory, sorted. " +
    "Use this to discover files when you do not know the exact path.",

  inputSchema: {
    type: "object",
    properties: {
      pattern: {
        type: "string",
        description: "Glob pattern, e.g. \"**/*.ts\", \"src/**/*.test.ts\" or \"*.json\".",
      },
      path: {
        type: "string",
        description: "Directory to search in. Defaults to the working directory.",
      },
    },
    required: ["pattern"],
  },

  isReadOnly(): boolean {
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

    let resolved: string;
    try {
      resolved = resolveWorkspacePath(pathInput, context.cwd);
    } catch (err: unknown) {
      return errorResult(err instanceof Error ? `Error: ${err.message}` : `Error: ${String(err)}`);
    }

    if (context.abortSignal?.aborted) {
      return errorResult("Error: Glob cancelled.");
    }

    const relativeScope = toPosix(displayPath(context.cwd, resolved));

    let found: GlobResult | undefined;
    const viaRg = await globWithRipgrep(pattern, relativeScope, context);
    if ("result" in viaRg) found = viaRg.result;
    else if ("error" in viaRg) return errorResult(viaRg.error);

    if (!found) {
      found = await globBuiltin(pattern, resolved, context);
    }

    if (found.files.length === 0) {
      return { content: `No files matching "${pattern}" in ${relativeScope} [${found.engine}]` };
    }

    const shown = found.files.slice(0, MAX_MATCHES);
    const footer =
      found.files.length > MAX_MATCHES
        ? `\n\n(... ${found.files.length - MAX_MATCHES} more files not shown)`
        : "";

    return {
      content:
        `${found.files.length} files matching "${pattern}" in ${relativeScope} [${found.engine}]\n\n` +
        `${shown.join("\n")}${footer}`,
    };
  },
};
