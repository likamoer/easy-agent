// ============================================================
// 搭建篇 5 · 路径安全：所有文件工具的第一行
// ------------------------------------------------------------
// 工具接到的路径是模型写的，不是用户写的。模型没有恶意，
// 但它没有边界感：会读 ../other-project/package.json，会写 ~/.npmrc。
//
// 所以要有一个统一的守门员，干三件事：
//   1. 展开 ~            —— path.resolve 不认识 ~，会拼出 cwd/~/xxx
//   2. 解析成绝对路径     —— 相对路径必须有基准目录
//   3. 校验仍在工作区内   —— 这才是真正的边界
//
// 为什么集中在一个函数里，而不是每个工具自己写一遍？
//   · 漏一个就全漏了，而且漏得静默（代码能跑、测试能过）
//   · 规则会变（以后可能要放行只读的 ~/.gitconfig），集中改一处
//   · 纯函数可测试：../、~、绝对路径、软链接都能单独测
//   · 它把"安全"变成一件不依赖记性的事 —— 每个工具开头调一次
//
// 五个文件工具（Read / Write / Edit / Grep / Glob）第一行都是它。
// 这不是重复，是同一个边界被引用了五次。
// ============================================================

import os from "node:os";
import path from "node:path";

/**
 * 把 `~` 展开成家目录。
 *
 * 只处理两种最常见的形式：`~` 和 `~/xxx`（Windows 上 `~\xxx`）。
 * `~user/xxx` 这种不做支持 —— 那是 shell 的语法，不是路径的一部分。
 */
export function expandHome(filePath: string): string {
  if (filePath === "~") return os.homedir();
  if (filePath.startsWith("~/") || filePath.startsWith("~\\")) {
    return path.join(os.homedir(), filePath.slice(2));
  }
  return filePath;
}

/**
 * 校验 target 真的落在 cwd 里面。
 *
 * 为什么不用 `target.startsWith(cwd)`？
 *   工作区是 /work/project 时，/work/project-old/secrets.env 的前缀一模一样，
 *   startsWith 会放行 —— 可它根本不是你的工作区。
 *   **路径比较要用路径的方式比，不能用字符串的方式比。**
 *
 * path.relative(root, target) 的结果有三种：
 *   · 在内部：`src/x.ts` 这种相对路径
 *   · 在外部：一定以 `..` 开头
 *   · 换了个盘（Windows）：直接返回绝对路径
 * 后两种都要拦。返回空字符串表示 target 就是 root 自己，允许。
 */
export function ensureInsideCwd(target: string, cwd: string): void {
  const root = path.resolve(cwd);
  const rel = path.relative(root, target);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Path escapes workspace: ${target}`);
  }
}

/**
 * 模型给的路径 → 可以放心使用的绝对路径。
 *
 * 三行，每一行挡一类风险：
 *   expandHome —— `~/.ssh/config` 这类想去机器别处看看的路径
 *   path.resolve —— 相对/绝对混写；注意绝对路径会把 cwd 整个吃掉，所以它只管算清楚，不管该不该
 *   ensureInsideCwd —— 最后一道闸，跑出工作区就抛错
 *
 * 抛错而不是返回 null：调用方在 catch 里统一转成 `Error: ...` 的 ToolResult，
 * 模型看到错误才能下一轮修正路径。
 */
export function resolveWorkspacePath(filePath: string, cwd: string): string {
  const resolvedPath = path.resolve(cwd, expandHome(filePath));
  ensureInsideCwd(resolvedPath, cwd);
  return resolvedPath;
}
