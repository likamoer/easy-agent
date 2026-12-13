// ============================================================
// 搭建篇 5 · 第二个工具：FileWriteTool（写文件）
// ------------------------------------------------------------
// 从"能看"到"能改"，这一步跨得比看起来大：
// 读错了，模型顶多答得不对；写错了，磁盘上真的多了/少了一段代码。
//
// 原版 Claude Code 的 Write 工具会做权限匹配、写前快照、LSP 诊断、
// 并发写入检测。这里只留它最日常的三件事：
//   1. 自动建父目录 —— 模型说"写 src/foo/bar.ts"，foo 不存在是常态
//   2. 区分创建/更新 —— 返回值里告诉模型"这是新文件"还是"覆盖了旧文件"
//   3. 写失败不抛异常 —— 权限、只读盘、路径是目录，都变成一句模型能读懂的错
//
// 为什么 Write 必须存在，而不是让模型用 Bash 的 echo？
//   因为工具语义要清楚：写文件就是写文件，不需要模型去拼引号、转义、
//   跨平台换行。用 Bash 写文件，模型每次都在重新发明一个不可靠的 Write。
// ============================================================

import { mkdir, stat, writeFile } from "node:fs/promises";
import path from "node:path";

import { resolveWorkspacePath } from "./pathUtils.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

/** 成功回执里预览几行，让模型确认自己写对了（太多了反而挤占上下文） */
const PREVIEW_LINES = 5;

function readString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (typeof value !== "string") return undefined;
  return value;
}

function errorResult(content: string): ToolResult {
  return { content, isError: true };
}

/** 把写文件的异常翻译成模型能据此修正的一句话 */
function describeWriteError(err: unknown, filePath: string, resolved: string): string {
  const code =
    typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;

  switch (code) {
    case "EACCES":
    case "EPERM":
      return `Error: Permission denied: ${filePath}`;
    case "EISDIR":
      return `Error: ${filePath} is a directory, not a file.`;
    case "ENOTDIR":
      return `Error: Not a directory in path: ${filePath}`;
    case "ENOSPC":
      return `Error: No space left on device while writing ${resolved}`;
    case "EROFS":
      return `Error: Read-only file system: ${resolved}`;
    default: {
      const detail = err instanceof Error ? err.message : String(err);
      return `Error: Failed to write ${resolved}: ${detail}`;
    }
  }
}

/** 文件是否已经存在（存在且是目录要单独报错，不然 writeFile 会给一句难懂的 EISDIR） */
async function inspectTarget(resolved: string): Promise<{ existed: boolean } | { error: string }> {
  try {
    const info = await stat(resolved);
    if (info.isDirectory()) {
      return { error: `Error: ${resolved} is a directory, not a file.` };
    }
    return { existed: true };
  } catch (err: unknown) {
    const code =
      typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
    if (code === "ENOENT") return { existed: false };
    // 其他错误（比如路径中间某段不是目录）交给后面 writeFile 的 catch 统一翻译
    return { existed: false };
  }
}

export const fileWriteTool: Tool = {
  name: "Write",
  description:
    "Write a file to the local filesystem, creating parent directories as needed. " +
    "Overwrites the file if it already exists; use Edit instead for small changes to existing files. " +
    "Returns whether the file was created or updated, with a short preview.",

  inputSchema: {
    type: "object",
    properties: {
      file_path: {
        type: "string",
        description: "Path to the file to write. Relative paths are resolved against the working directory.",
      },
      content: {
        type: "string",
        description: "The full content to write. Use an empty string to create an empty file.",
      },
    },
    required: ["file_path", "content"],
  },

  isReadOnly(): boolean {
    // 写操作永远不是只读：第 8 篇接权限系统时，这类工具必须问用户
    return false;
  },

  isEnabled(): boolean {
    return true;
  },

  async call(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const filePath = readString(input, "file_path")?.trim();
    if (!filePath) {
      return errorResult('Error: Missing required parameter "file_path" (a non-empty string).');
    }

    const content = readString(input, "content");
    if (content === undefined) {
      return errorResult('Error: Missing required parameter "content" (a string).');
    }

    let resolved: string;
    try {
      resolved = resolveWorkspacePath(filePath, context.cwd);
    } catch (err: unknown) {
      return errorResult(err instanceof Error ? `Error: ${err.message}` : `Error: ${String(err)}`);
    }

    if (context.abortSignal?.aborted) {
      return errorResult("Error: Write cancelled.");
    }

    const target = await inspectTarget(resolved);
    if ("error" in target) {
      return errorResult(target.error);
    }

    try {
      // 1. 建父目录：recursive 会在已存在时静默成功，正是我们要的
      await mkdir(path.dirname(resolved), { recursive: true });

      // 2. 写文件。指定 utf-8，避免 Windows 上默认编码带来的乱码
      await writeFile(resolved, content, { encoding: "utf-8", signal: context.abortSignal });
    } catch (err: unknown) {
      return errorResult(describeWriteError(err, filePath, resolved));
    }

    // 3. 回执：created / updated 是模型判断"下一步该验证什么"的关键信息
    const lineCount = content === "" ? 0 : content.split("\n").length;
    const byteCount = Buffer.byteLength(content, "utf-8");
    const header = target.existed ? `Updated file: ${resolved}` : `Created file: ${resolved}`;

    const preview = content
      .split("\n")
      .slice(0, PREVIEW_LINES)
      .map((line, index) => `${index + 1}\t${line}`)
      .join("\n");

    return {
      content:
        `${header} (${lineCount} lines, ${byteCount} bytes)` +
        (preview ? `\n\n${preview}` : ""),
    };
  },
};
