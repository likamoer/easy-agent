// ============================================================
// 搭建篇 5 · 搜索工具的地基：走目录、比 glob、挑引擎
// ------------------------------------------------------------
// Grep 和 Glob 有一个共同的"脏活"：把工作区里的文件一个个走一遍。
// 这段逻辑放这里，两个工具共用。
//
// 三个原则：
//   1. 跳过噪音目录（node_modules / .git / dist / build …）——
//      不然一次 Grep 会扫十万个第三方文件，慢且没用
//   2. 有上限（文件数、单文件大小、深度）——
//      搜索工具最怕的不是搜不到，是搜太久
//   3. 优先用 ripgrep —— 它是用 Rust 写的，快一个数量级；
//      但**没装 rg 的机器必须能用**，所以底下永远留一条纯 Node 的兜底
// ============================================================

import { readdir, readFile, stat } from "node:fs/promises";
import path from "node:path";

/** 这些目录里的东西几乎不可能是你要找的项目代码 */
const IGNORED_DIRECTORIES = new Set([
  "node_modules",
  ".git",
  ".hg",
  ".svn",
  "dist",
  "build",
  "out",
  "coverage",
  ".next",
  ".nuxt",
  ".cache",
  ".turbo",
  ".venv",
  "venv",
  "__pycache__",
  ".idea",
  ".vscode",
]);

/** 二进制/媒体文件：Grep 读它们只会得到乱码 */
const BINARY_EXTENSIONS = new Set([
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".ico",
  ".bmp",
  ".pdf",
  ".zip",
  ".gz",
  ".tar",
  ".7z",
  ".exe",
  ".dll",
  ".so",
  ".dylib",
  ".woff",
  ".woff2",
  ".ttf",
  ".otf",
  ".mp3",
  ".mp4",
  ".mov",
  ".avi",
  ".sqlite",
  ".db",
]);

export const MAX_WALK_FILES = 20_000;
export const MAX_MATCHES = 200;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

export function toPosix(filePath: string): string {
  return filePath.split(path.sep).join("/");
}

/** 展示用：相对 cwd 的 posix 路径（跨平台统一成 `/`，模型读起来也顺） */
export function displayPath(cwd: string, absolute: string): string {
  const rel = path.relative(cwd, absolute);
  return toPosix(rel === "" ? "." : rel);
}

/** 判断一个文件该不该被 Grep 读：按扩展名跳过二进制，按大小跳过巨型文件 */
export function isSearchableFile(absolute: string, sizeBytes: number): boolean {
  if (sizeBytes > MAX_FILE_BYTES) return false;
  const ext = path.extname(absolute).toLowerCase();
  return !BINARY_EXTENSIONS.has(ext);
}

/**
 * 走一遍目录，返回所有普通文件的绝对路径。
 *
 * 只返回文件、不返回目录：搜索工具要的是"能在里面找东西的东西"。
 * 也跳过符号链接 —— 链接可能指回上级目录，一旦成环就是死循环。
 */
export async function walkFiles(
  root: string,
  options: { maxFiles?: number; signal?: AbortSignal } = {},
): Promise<{ files: string[]; truncated: boolean }> {
  const maxFiles = options.maxFiles ?? MAX_WALK_FILES;
  const files: string[] = [];
  const queue: string[] = [root];

  while (queue.length > 0) {
    if (options.signal?.aborted) break;
    if (files.length >= maxFiles) return { files, truncated: true };

    const current = queue.shift() as string;

    let entries;
    try {
      entries = await readdir(current, { withFileTypes: true });
    } catch {
      // 没有权限的目录直接跳过：搜索是"尽力而为"，不该因为一个目录失败整体失败
      continue;
    }

    // 排序让结果稳定：同样的仓库，每次跑出来的顺序一样，方便讲课时对照
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      if (options.signal?.aborted) break;
      if (entry.isSymbolicLink()) continue;

      const full = path.join(current, entry.name);

      if (entry.isDirectory()) {
        if (IGNORED_DIRECTORIES.has(entry.name)) continue;
        // 顺手跳过课程验证用的临时目录，避免把它们扫进来
        if (entry.name.startsWith(".verify-")) continue;
        queue.push(full);
      } else if (entry.isFile()) {
        files.push(full);
        if (files.length >= maxFiles) return { files, truncated: true };
      }
    }
  }

  return { files, truncated: false };
}

/**
 * glob 匹配。
 *
 * 用 Node 自带的 path.posix.matchesGlob（Node 22.5+），而不是自己写正则：
 * glob 的通配规则比看起来复杂（`**` 跨目录、`*` 不跨、`?` 单字符、`{a,b}` 枚举），
 * 自己写很容易在「中间夹一层任意目录」这种边界上出错。
 *
 * 统一用 posix 形式比较，是为了让同一个 pattern 在 Windows 和 macOS 上行为一致。
 */
export function globMatch(relativePosixPath: string, pattern: string): boolean {
  const normalizedPattern = toPosix(pattern.trim());
  // 不带斜杠的 pattern（如 `*.ts`）按"文件名匹配"理解，这是 rg 的默认行为
  if (!normalizedPattern.includes("/")) {
    return path.posix.matchesGlob(path.posix.basename(relativePosixPath), normalizedPattern);
  }
  return path.posix.matchesGlob(relativePosixPath, normalizedPattern);
}

/** 读一个文本文件，失败就当空文件 —— 搜索不该被一个坏文件打断 */
export async function readTextSafe(absolute: string): Promise<string | null> {
  try {
    const info = await stat(absolute);
    if (!info.isFile() || !isSearchableFile(absolute, info.size)) return null;
    return await readFile(absolute, { encoding: "utf-8" });
  } catch {
    return null;
  }
}

/** 一行结果太长会成为噪音；截一下，但保留前半段足够定位 */
export function clipLine(line: string, maxLength = 240): string {
  const trimmed = line.replace(/\r$/, "").trimEnd();
  return trimmed.length > maxLength ? `${trimmed.slice(0, maxLength)}…` : trimmed;
}
