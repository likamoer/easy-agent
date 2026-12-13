// ============================================================
// 搭建篇 5 · 第三个工具：FileEditTool（精确改一段）
// ------------------------------------------------------------
// 有了 Write，为什么还要 Edit？
//
// 因为 Write 是"整份覆盖"。改一行也要把整个文件重新生成一遍，
// 模型得把没改的部分一个字节一个字节复述出来 —— 文件越大，
// 复述走样、漏行、格式漂移的概率越高。真实项目里这是最贵的错误：
// 你只想改个变量名，结果它顺手把缩进和注释都重排了。
//
// Edit 的契约是"只改这一段"：给 old_string（要改的原文）和
// new_string（改成什么），程序去找、去换，其余字节原封不动。
//
// 核心设计只有一条：**old_string 必须唯一匹配。**
//   匹配 0 次 → 报错，让模型重新读文件
//   匹配 3 次 → 报错，让它多带点上下文
// 看起来"不够聪明"，但可预测：宁可失败，也不要悄悄改错第一处。
// 对 Agent 来说，可预测比看起来智能更重要。
//
// 还有一个小细节：模型经常输出弯引号（“ ” ‘ ’），而代码里是直引号。
// 这种字符不是"错了"，是输入法顺手打的。这里做引号标准化：
// 匹配时把两边都归一成直引号，替换时仍然落在原文的真实位置上。
// ============================================================

import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { resolveWorkspacePath } from "./pathUtils.js";
import type { Tool, ToolContext, ToolResult } from "./Tool.js";

/** diff 预览最多显示多少行，防止一次大段替换把上下文挤爆 */
const MAX_PREVIEW_LINES = 8;

/** 弯引号 → 直引号。长度必须一一对应，否则匹配到的下标会和原文错位 */
const QUOTE_PAIRS: Record<string, string> = {
  "\u201c": '"',
  "\u201d": '"',
  "\u201e": '"',
  "\u00ab": '"',
  "\u00bb": '"',
  "\u2018": "'",
  "\u2019": "'",
  "\u201a": "'",
  "\u2039": "'",
  "\u203a": "'",
};

function normalizeQuotes(text: string): string {
  return text.replace(/[\u201c\u201d\u201e\u00ab\u00bb\u2018\u2019\u201a\u2039\u203a]/g, (ch) => {
    return QUOTE_PAIRS[ch] ?? ch;
  });
}

function readString(input: Record<string, unknown>, key: string): string | undefined {
  const value = input[key];
  if (typeof value !== "string") return undefined;
  return value;
}

function errorResult(content: string): ToolResult {
  return { content, isError: true };
}

/** 数一个子串出现了多少次（indexOf 循环，不构造正则，避免特殊字符问题） */
function countOccurrences(haystack: string, needle: string): number {
  let count = 0;
  let index = haystack.indexOf(needle);
  while (index !== -1) {
    count += 1;
    index = haystack.indexOf(needle, index + needle.length);
  }
  return count;
}

/**
 * 把 old_string 里的 `\n` 对齐到文件实际使用的换行符。
 * Windows 上的文件多半是 CRLF，而模型给的 old_string 是 LF；
 * 不先对齐，indexOf 会一直返回 -1 —— 模型就会反复失败，找不到原因。
 */
function alignNewlines(needle: string, fileContent: string): string {
  const usesCrlf = fileContent.includes("\r\n");
  const normalizedLf = needle.replace(/\r\n/g, "\n");
  return usesCrlf ? normalizedLf.replace(/\n/g, "\r\n") : normalizedLf;
}

/** 改完给一段紧凑 diff：模型据此确认"改的是不是我想的那一处" */
function buildDiffPreview(
  before: string,
  after: string,
  matchIndex: number,
  removedText: string,
  addedText: string,
): string {
  const startLine = before.slice(0, matchIndex).split("\n").length;
  const removedLines = removedText.split("\n");
  const addedLines = addedText.split("\n");

  const lines: string[] = [
    `@@ -${startLine},${removedLines.length} +${startLine},${addedLines.length} @@`,
  ];

  const shownRemoved = removedLines.slice(0, MAX_PREVIEW_LINES);
  for (const line of shownRemoved) lines.push(`- ${line.slice(0, 200)}`);
  if (removedLines.length > shownRemoved.length) {
    lines.push(`- ... (${removedLines.length - shownRemoved.length} more removed lines)`);
  }

  const shownAdded = addedLines.slice(0, MAX_PREVIEW_LINES);
  for (const line of shownAdded) lines.push(`+ ${line.slice(0, 200)}`);
  if (addedLines.length > shownAdded.length) {
    lines.push(`+ ... (${addedLines.length - shownAdded.length} more added lines)`);
  }

  return lines.join("\n");
}

function describeReadError(err: unknown, filePath: string): string {
  const code =
    typeof err === "object" && err !== null ? (err as { code?: unknown }).code : undefined;
  switch (code) {
    case "ENOENT":
      return `Error: File not found: ${filePath}`;
    case "EACCES":
    case "EPERM":
      return `Error: Permission denied: ${filePath}`;
    default: {
      const detail = err instanceof Error ? err.message : String(err);
      return `Error: Failed to read ${filePath}: ${detail}`;
    }
  }
}

export const fileEditTool: Tool = {
  name: "Edit",
  description:
    "Replace one exact string in a file. `old_string` must appear exactly once in the file " +
    "(include enough surrounding context to make it unique), otherwise the edit fails and nothing changes. " +
    "Use this instead of Write for small changes, so the rest of the file stays untouched.",

  inputSchema: {
    type: "object",
    properties: {
      file_path: {
        type: "string",
        description: "Path to the file to modify. Relative paths are resolved against the working directory.",
      },
      old_string: {
        type: "string",
        description: "The exact text to replace. Include surrounding context so it appears only once.",
      },
      new_string: {
        type: "string",
        description: "The text to replace it with. Use an empty string to delete it.",
      },
    },
    required: ["file_path", "old_string", "new_string"],
  },

  isReadOnly(): boolean {
    // 改文件不是只读：权限系统必须拦这一下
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

    const oldString = readString(input, "old_string");
    if (oldString === undefined || oldString === "") {
      return errorResult('Error: Missing required parameter "old_string" (a non-empty string).');
    }

    const newString = readString(input, "new_string");
    if (newString === undefined) {
      return errorResult('Error: Missing required parameter "new_string" (a string).');
    }

    if (oldString === newString) {
      return errorResult("Error: old_string and new_string are identical, so nothing would change.");
    }

    let resolved: string;
    try {
      resolved = resolveWorkspacePath(filePath, context.cwd);
    } catch (err: unknown) {
      return errorResult(err instanceof Error ? `Error: ${err.message}` : `Error: ${String(err)}`);
    }

    if (context.abortSignal?.aborted) {
      return errorResult("Error: Edit cancelled.");
    }

    // 1. 读原文。Edit 是"读-改-写"三步，读失败就不要往下走
    let original: string;
    try {
      original = await readFile(resolved, { encoding: "utf-8" });
    } catch (err: unknown) {
      return errorResult(describeReadError(err, filePath));
    }

    // 2. 对齐换行符 + 引号标准化，然后搜索
    const needle = alignNewlines(oldString, original);
    const haystackForMatch = normalizeQuotes(original);
    const needleForMatch = normalizeQuotes(needle);

    const occurrences = countOccurrences(haystackForMatch, needleForMatch);

    if (occurrences === 0) {
      return errorResult(
        `Error: old_string was not found in ${filePath}. ` +
          "Read the file again and copy the exact text, including whitespace and indentation.",
      );
    }

    // 唯一匹配是硬约束：3 处匹配说明模型给的东西不足以定位
    if (occurrences > 1) {
      return errorResult(
        `Error: old_string appears ${occurrences} times in ${filePath}; it must be unique. ` +
          "Include more surrounding lines so it matches exactly once.",
      );
    }

    const index = haystackForMatch.indexOf(needleForMatch);
    const updated =
      original.slice(0, index) + newString + original.slice(index + needleForMatch.length);

    try {
      await writeFile(resolved, updated, { encoding: "utf-8", signal: context.abortSignal });
    } catch (err: unknown) {
      const detail = err instanceof Error ? err.message : String(err);
      return errorResult(`Error: Failed to write ${resolved}: ${detail}`);
    }

    // 3. 回执里带 diff：让模型自己核对"改对了没有"
    const startLine = original.slice(0, index).split("\n").length;
    const relative = path.relative(context.cwd, resolved) || path.basename(resolved);
    const diff = buildDiffPreview(original, updated, index, needle, newString);

    return {
      content: `Updated ${relative} at line ${startLine}.\n\n${diff}`,
    };
  },
};
