// ============================================================
// 搭建篇 6 · 环境信息采集：让模型先知道自己站在哪
// ------------------------------------------------------------
// System Prompt 的动态区里，最少要回答三个问题：
//   · 我在哪个目录？
//   · 今天几号？
//   · 这是个什么系统？在哪个分支？有没有未提交修改？
//
// 这些信息模型不可能自己知道，只能由我们在每轮请求前采集。
// 设计上守住一条：**尽力而为，绝不报错**
//   · 不是 git 仓库 → 跳过 git 段（不让整个 Prompt 组装失败）
//   · git 不可用 → 同上
//   · 某条 git 命令失败 → 这一段留空，其余照常
// 因为环境信息是"锦上添花"，它不该成为 Agent 起不来的理由。
// ============================================================

import os from "node:os";
import path from "node:path";

import { runProcess } from "../tools/procUtils.js";

/** git 信息的快照（没有仓库时整个字段为 undefined） */
export interface GitInfo {
  /** 仓库根目录（`git rev-parse --show-toplevel`） */
  root?: string;
  /** 当前分支名；detached HEAD 时退化成短 commit hash */
  branch?: string;
  /** `git status --porcelain` 的前 N 行 */
  status: string[];
  /** 是否还有更多未显示的改动 */
  statusTruncated: boolean;
  /** 最近一次提交：`<hash> <message>` */
  lastCommit?: string;
}

/** 这一轮运行时的环境快照 */
export interface EnvironmentInfo {
  cwd: string;
  /** 本地日期 YYYY-MM-DD（不是 UTC） */
  date: string;
  /** 操作系统描述，例如 `Windows (win32, 10.0.22631, x64)` */
  os: string;
  /** 交互 shell，例如 `cmd.exe` 或 `/bin/bash` */
  shell: string;
  git?: GitInfo;
}

const GIT_TIMEOUT_MS = 3000;
const GIT_MAX_BUFFER = 64 * 1024;
const MAX_GIT_STATUS_LINES = 20;

/** 本地日期，避免 toISOString() 在东八区晚上差一天 */
export function localDate(now: Date = new Date()): string {
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function describeOs(): string {
  const names: Record<string, string> = {
    win32: "Windows",
    darwin: "macOS",
    linux: "Linux",
  };
  const name = names[process.platform] ?? process.platform;
  return `${name} (${process.platform}, ${os.release()}, ${os.arch()})`;
}

function describeShell(): string {
  if (process.platform === "win32") return process.env.ComSpec ?? "cmd.exe";
  return process.env.SHELL ?? "/bin/sh";
}

async function git(cwd: string, args: string[]): Promise<string | null> {
  const result = await runProcess("git", args, {
    cwd,
    timeoutMs: GIT_TIMEOUT_MS,
    maxBuffer: GIT_MAX_BUFFER,
  });
  if (result.unavailable || result.timedOut || result.aborted || result.code !== 0) {
    return null;
  }
  return result.stdout.trim();
}

async function collectGit(cwd: string): Promise<GitInfo | undefined> {
  const inside = await git(cwd, ["rev-parse", "--is-inside-work-tree"]);
  if (inside !== "true") return undefined;

  const rootRaw = await git(cwd, ["rev-parse", "--show-toplevel"]);
  const root = rootRaw ? path.resolve(rootRaw) : undefined;

  const branchRaw = await git(cwd, ["branch", "--show-current"]);
  const detached = await git(cwd, ["rev-parse", "--short", "HEAD"]);
  const branch = branchRaw || detached || undefined;

  const statusRaw = await git(cwd, ["status", "--porcelain"]);
  const allStatus = statusRaw ? statusRaw.split(/\r?\n/).filter((line) => line.length > 0) : [];

  const lastCommit = (await git(cwd, ["log", "-1", "--pretty=format:%h %s"])) ?? undefined;

  return {
    root,
    branch,
    status: allStatus.slice(0, MAX_GIT_STATUS_LINES),
    statusTruncated: allStatus.length > MAX_GIT_STATUS_LINES,
    lastCommit,
  };
}

/**
 * 采集当前环境。任何一项失败都不会抛错 —— 缺失的东西就不注入。
 */
export async function collectEnvironment(
  cwd: string,
  now: Date = new Date(),
): Promise<EnvironmentInfo> {
  const resolvedCwd = path.resolve(cwd);
  return {
    cwd: resolvedCwd,
    date: localDate(now),
    os: describeOs(),
    shell: describeShell(),
    git: await collectGit(resolvedCwd),
  };
}

/** 把环境快照排成几行可读文本，放进 `<SYSTEM_DYNAMIC_CONTEXT>` */
export function formatEnvironment(environment: EnvironmentInfo): string {
  const lines: string[] = [
    `Workspace: ${environment.cwd}`,
    `Today's date: ${environment.date}`,
    `Operating system: ${environment.os}`,
    `Shell: ${environment.shell}`,
  ];

  if (environment.git) {
    lines.push(`Git branch: ${environment.git.branch ?? "(detached)"}`);
    if (environment.git.lastCommit) {
      lines.push(`Recent commit: ${environment.git.lastCommit}`);
    }
    if (environment.git.status.length === 0) {
      lines.push("Git status: clean");
    } else {
      lines.push("Git status:");
      for (const line of environment.git.status) {
        lines.push(`  ${line}`);
      }
      if (environment.git.statusTruncated) {
        lines.push("  … (more changes not shown)");
      }
    }
  } else {
    lines.push("Git: (not a git repository, or git unavailable)");
  }

  return lines.join("\n");
}
