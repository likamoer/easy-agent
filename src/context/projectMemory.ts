// ============================================================
// 搭建篇 6 · AGENT.md 多级加载：把项目约定教给模型
// ------------------------------------------------------------
// 加载顺序（从全局到局部，后者更近、更具体）：
//   1. ~/.agent/AGENT.md            用户级：个人全局偏好
//   2. <projectRoot>/AGENT.md       项目级：整个仓库共享的规范
//   3. <cwd 链路上的每一级>/AGENT.md 子目录级：模块局部约束
//      （projectRoot 到 cwd 之间，从根往下逐层叠加）
//
// 两个细节：
//   · 每份内容前带 `# Source: <绝对路径>` —— dump 时能知道是哪份文件生效
//   · 加载时清掉 HTML 注释（`<!-- ... -->`）—— 那是给人看的，给模型是噪音
//
// 读不到 / 读失败一律跳过，不抛错：项目记忆是"有就注入，没有就降级"。
// ============================================================

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

export const MEMORY_FILE_NAME = "AGENT.md";
/** 单份记忆最多注入多少字符，防止一份巨型文档把上下文打爆 */
export const MAX_MEMORY_CHARS = 12_000;

export type MemoryScope = "user" | "project" | "subdirectory";

export interface LoadedMemory {
  /** 来源文件的绝对路径（写入 `# Source:` 行） */
  source: string;
  /** 已经清掉 HTML 注释、裁剪后的正文 */
  content: string;
  scope: MemoryScope;
  /** 清掉了几块 `<!-- -->` 注释 */
  removedComments: number;
  /** 是否因为超过 MAX_MEMORY_CHARS 被截断 */
  truncated: boolean;
}

export interface MemoryLoadOptions {
  cwd: string;
  /** 项目根目录；不传时默认取 cwd（调用方通常传 git 根） */
  projectRoot?: string;
  /** 是否加载用户级 `~/.agent/AGENT.md`，默认 true；演示可关掉 */
  includeUserMemory?: boolean;
}

export interface StrippedText {
  text: string;
  removed: number;
}

/** 清掉 HTML 注释，顺便压缩连续空行 */
export function stripHtmlComments(raw: string): StrippedText {
  let removed = 0;
  const stripped = raw.replace(/<!--[\s\S]*?-->/g, () => {
    removed++;
    return "";
  });
  return {
    text: stripped.replace(/\n{3,}/g, "\n\n").trim(),
    removed,
  };
}

/**
 * 从 projectRoot 到 cwd 的目录链（含两端）。
 * 如果 cwd 不在 projectRoot 下面，就只返回 [cwd]。
 */
function directoryChain(projectRoot: string, cwd: string): string[] {
  const dirs: string[] = [];
  let current = cwd;

  while (true) {
    dirs.unshift(current);
    const rel = path.relative(projectRoot, current);
    if (rel === "") break;
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return [cwd];
    }
    const parent = path.dirname(current);
    if (parent === current) break;
    current = parent;
  }

  return dirs;
}

function samePathKey(filePath: string): string {
  const resolved = path.resolve(filePath);
  return process.platform === "win32" ? resolved.toLowerCase() : resolved;
}

export async function loadProjectMemories(
  options: MemoryLoadOptions,
): Promise<LoadedMemory[]> {
  const cwd = path.resolve(options.cwd);
  const projectRoot = path.resolve(options.projectRoot ?? cwd);

  interface Candidate {
    filePath: string;
    scope: MemoryScope;
  }
  const candidates: Candidate[] = [];

  if (options.includeUserMemory !== false) {
    candidates.push({
      filePath: path.join(os.homedir(), ".agent", MEMORY_FILE_NAME),
      scope: "user",
    });
  }

  for (const dir of directoryChain(projectRoot, cwd)) {
    candidates.push({
      filePath: path.join(dir, MEMORY_FILE_NAME),
      scope: dir === cwd && cwd !== projectRoot ? "subdirectory" : "project",
    });
  }

  const seen = new Set<string>();
  const memories: LoadedMemory[] = [];

  for (const candidate of candidates) {
    const key = samePathKey(candidate.filePath);
    if (seen.has(key)) continue;
    seen.add(key);

    if (!existsSync(candidate.filePath)) continue;

    let raw: string;
    try {
      raw = await readFile(candidate.filePath, "utf-8");
    } catch {
      continue;
    }

    const stripped = stripHtmlComments(raw);
    let content = stripped.text;
    if (content.length === 0) continue;

    let truncated = false;
    if (content.length > MAX_MEMORY_CHARS) {
      content = content.slice(0, MAX_MEMORY_CHARS).trimEnd();
      truncated = true;
    }

    memories.push({
      source: candidate.filePath,
      content,
      scope: candidate.scope,
      removedComments: stripped.removed,
      truncated,
    });
  }

  return memories;
}

/** 把加载到的记忆排成注入 Prompt 的文本（每份带来源） */
export function formatMemories(memories: LoadedMemory[]): string {
  if (memories.length === 0) {
    return "(no AGENT.md found)";
  }

  const blocks = memories.map((memory) => {
    const lines = [`# Source: ${memory.source}`, memory.content];
    if (memory.truncated) {
      lines.push(`[truncated to ${MAX_MEMORY_CHARS} characters]`);
    }
    return lines.join("\n");
  });

  return blocks.join("\n\n");
}
