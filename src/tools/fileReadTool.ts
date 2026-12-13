// ============================================================
// 搭建篇 3 · 第一个工具：FileReadTool（读文件）
// ------------------------------------------------------------
// 第一个工具选"读文件"，因为它只读、不会弄坏任何东西，
// 但已经足够让 AI"看见"你的项目：
//   读 package.json 知道依赖，读 README 知道这是什么项目。
// 在"完全动不了手"和"能干活"之间，读文件是最安全的那一级台阶。
//
// Claude Code 原版的 FileReadTool.ts 有 1200 行：图片 base64 + 尺寸压缩、
// PDF 分页、Jupyter cell 解析、重复读取去重、权限匹配、埋点……
// 这里只保留核心：路径解析 → 读文件 → 切片 → 加行号。
//
// 两个设计点值得记住：
//   1. 行号是坐标系。第六章的 Edit 要靠行号定位"改第几行到第几行"。
//   2. offset 是 1-indexed，而数组下标是 0 —— 那一行减一是最容易写错的地方。
// ============================================================

import { readFile, readdir, stat } from "node:fs/promises";

import { resolveWorkspacePath } from "./pathUtils.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

const DEFAULT_OFFSET = 1;
/** 目录列表一次最多展示多少项：防止模型一句 `Read src` 把几万行塞进上下文 */
const MAX_DIRECTORY_ENTRIES = 200;

/**
 * 从 input 里取一个非空字符串。
 * 模型给的 input 是 unknown 的形状（attacker 也可能是模型），
 * 所以在边界上做一次收口，后面就能按 string 放心用。
 */
function readString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** 从 input 里取一个正整数（行号、行数都必须是正数） */
function readPositiveInt(input: Record<string, unknown>, key: string): number | undefined {
  const value = input[key];
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const int = Math.floor(value);
  return int > 0 ? int : undefined;
}

/** 失败的返回也走 ToolResult，不抛异常 —— 错误是反馈回路的一部分 */
function errorResult(content: string): ToolResult {
  return { content, isError: true };
}

/**
 * 把读文件的异常翻译成"模型看得懂的一句话"。
 *
 * 为什么不抛出去？抛出去会让 executeTools 的 await 断掉、整个 while 循环断掉，
 * 一个文件读不到不该让整轮对话崩掉。而且异常只会在终端里打印，模型根本看不到；
 * 只有文本才能进上下文，才有的"下一轮修正"。
 */
function describeReadError(err: unknown, filePath: string, resolved: string): string {
  const code =
    typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;

  switch (code) {
    case "ENOENT":
      // 带上原始路径：模型下一步要修正，得知道是哪个路径错了
      return `Error: File not found: ${filePath}`;
    case "EISDIR":
      return `Error: ${filePath} is a directory, not a file.`;
    case "EACCES":
    case "EPERM":
      return `Error: Permission denied: ${filePath}`;
    case "ENOTDIR":
      return `Error: Not a directory in path: ${filePath}`;
    default: {
      const detail = err instanceof Error ? err.message : String(err);
      return `Error: Failed to read ${resolved}: ${detail}`;
    }
  }
}

/**
 * 传进来的是目录怎么办？
 *
 * 原版 Claude Code 会把目录当"文件读错了"报 EISDIR。可模型传目录时，
 * 它通常不是犯错，是想知道"这里有什么"。所以这里不报错，改成返回一份列表：
 * 目录带 `/` 后缀、按名字排序、最多 200 项。
 * 这类"把错误变成信息"的反馈，是工具设计里最便宜的好事。
 */
async function describeDirectory(resolved: string): Promise<ToolResult> {
  const entries = await readdir(resolved, { withFileTypes: true });
  const sorted = [...entries].sort((a, b) => a.name.localeCompare(b.name));
  const shown = sorted.slice(0, MAX_DIRECTORY_ENTRIES);
  const dirCount = sorted.filter((entry) => entry.isDirectory()).length;

  const lines = shown.map((entry) => (entry.isDirectory() ? `${entry.name}/` : entry.name));
  let content = `Directory: ${resolved} (${sorted.length} entries, ${dirCount} directories)\n`;
  content += lines.length > 0 ? lines.join("\n") : "(empty directory)";

  if (shown.length < sorted.length) {
    content += `\n\n(${sorted.length - shown.length} more entries not shown.)`;
  }

  return { content };
}

/**
 * 给每一行加上行号，模仿 `cat -n`：行号右对齐 + tab 分隔。
 *
 * 两个容易写错的地方：
 *   padWidth 要按"这一段最后一行的行号"算，不是按第一行算 ——
 *   从第 1 行读 100 行时最后一行是 100，宽度 3；按 1 算就只有 1 位，排版全歪。
 *   startLine + i 才是真实行号，不是 i + 1 —— 从第 50 行开始读，第一行是 50。
 */
function addLineNumbers(content: string, startLine: number): string {
  const lines = content.split("\n");
  const padWidth = String(startLine + lines.length - 1).length;

  return lines
    .map((line, index) => {
      const num = String(startLine + index).padStart(padWidth, " ");
      return `${num}\t${line}`;
    })
    .join("\n");
}

export const fileReadTool: Tool = {
  name: "Read",
  // description 是模型唯一的判断依据：它看不到 call 里写了什么
  description:
    "Read a file from the local filesystem. Returns the file content with line numbers, " +
    "prefixed by a header showing the absolute path and the total line count. " +
    "Use `offset` and `limit` to read part of a large file instead of dumping all of it. " +
    "Reading a directory returns the list of entries instead of failing.",

  inputSchema: {
    type: "object",
    properties: {
      file_path: {
        type: "string",
        description: "Path to the file. Relative paths are resolved against the working directory.",
      },
      offset: {
        type: "integer",
        description: "Line number to start reading from (1-indexed). Defaults to 1.",
      },
      limit: {
        type: "integer",
        description: "How many lines to read from `offset`. Omit to read to the end of the file.",
      },
    },
    required: ["file_path"],
  },

  isReadOnly(): boolean {
    // 只读：第 8 篇接权限系统时，这类工具可以直接跑，不用问用户
    return true;
  },

  isEnabled(): boolean {
    // 读文件没有任何外部依赖，永远可用
    return true;
  },

  async call(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
    const filePath = readString(input, "file_path");
    if (!filePath) {
      return errorResult('Error: Missing required parameter "file_path" (a non-empty string).');
    }

    const offset = readPositiveInt(input, "offset") ?? DEFAULT_OFFSET;
    const limit = readPositiveInt(input, "limit");

    // 1. 路径解析 + 工作区校验：第六章的第一道门。
    //    抛错说明模型想读工作区外的文件，转成错误文本让它自己修正。
    let resolved: string;
    try {
      resolved = resolveWorkspacePath(filePath, context.cwd);
    } catch (err: unknown) {
      return errorResult(err instanceof Error ? `Error: ${err.message}` : `Error: ${String(err)}`);
    }

    if (context.abortSignal?.aborted) {
      return errorResult("Error: Read cancelled.");
    }

    // 2. 先看它是文件还是目录：目录不是错误，是"你想看这里有什么"
    try {
      const info = await stat(resolved);
      if (info.isDirectory()) {
        return await describeDirectory(resolved);
      }
    } catch (err: unknown) {
      return errorResult(describeReadError(err, filePath, resolved));
    }

    // 3. 读文件（指定编码，拿到的是字符串而不是 Buffer）
    let raw: string;
    try {
      raw = await readFile(resolved, { encoding: "utf-8", signal: context.abortSignal });
    } catch (err: unknown) {
      return errorResult(describeReadError(err, filePath, resolved));
    }

    // 4. 切片
    const allLines = raw.split("\n");
    const startIdx = offset - 1; // ← 人从第 1 行数，数组从 0 开始

    if (startIdx > 0 && startIdx >= allLines.length) {
      return errorResult(
        `Error: offset ${offset} is beyond the end of the file (${allLines.length} lines): ${resolved}`,
      );
    }

    const endIdx = limit ? startIdx + limit : allLines.length;
    const selected = allLines.slice(startIdx, endIdx); // slice 是左闭右开 [startIdx, endIdx)

    // 5. 加行号
    const numbered = addLineNumbers(selected.join("\n"), startIdx + 1);

    // 6. 返回：绝对路径 + 总行数 + 换行 + 带行号的内容。
    //    文件头同时告诉模型两件事：文件在哪、一共多少行 —— 它是后续所有动作的锚点。
    let content = `${resolved} (${allLines.length} lines)\n${numbered}`;

    const lastLineShown = startIdx + selected.length;
    if (lastLineShown < allLines.length) {
      // 文章里的核心版本没有这一句；加上它模型才知道"后面还有"，才不会以为读完了
      content += `\n\n(file has more lines. Use 'offset' to read beyond line ${lastLineShown})`;
    }

    return { content };
  },
};
