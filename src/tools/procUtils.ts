// ============================================================
// 搭建篇 5 · 进程工具：spawn 的一层薄封装
// ------------------------------------------------------------
// Grep / Glob / Bash 三个工具都要"起一个子进程，收它的输出"。
// 这件事看起来简单，坑却一模一样地多：
//   · stdout 和 stderr 必须分开收（否则错误信息混进正常结果里）
//   · 输出可能无限长，必须设上限，否则一次 `cat` 就能把内存打爆
//   · 子进程可能永远不结束，必须有超时
//   · 用户可能按 Ctrl+C，必须能被 AbortSignal 打断
//   · Windows 上杀进程要连子进程一起杀（taskkill /T），不然会留孤儿
//
// 所以把这段抽出来，三个工具共用。这不是"过早抽象" ——
// 这是三个真实调用点，而且每个坑都值得只修一次。
//
// 还有一种环境要照顾：有些沙箱 / CI 不允许创建管道（spawn 直接 EPERM），
// 这时退回"把 stdout/stderr 重定向到临时文件"，跑完再读回来。
// 对你自己的终端没有影响，但换个环境就不会莫名其妙整个工具失效。
// ============================================================

import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

/** 把 catch 到的任意错误当成 ErrnoException 用（spawn 的错误带 code） */
function asErrnoException(error: unknown): NodeJS.ErrnoException {
  if (error instanceof Error) return error as NodeJS.ErrnoException;
  return new Error(String(error)) as NodeJS.ErrnoException;
}

export interface ProcResult {
  /** 退出码；被信号杀掉时是 null */
  code: number | null;
  /** 实际收到的 stdout（可能已被截断，见 truncated） */
  stdout: string;
  stderr: string;
  /** 可执行文件不存在（ENOENT）：调用方据此决定要不要回退到下一个引擎 */
  unavailable: boolean;
  /** 超时被杀 */
  timedOut: boolean;
  /** 被 AbortSignal 取消 */
  aborted: boolean;
  /** 输出是否超过 maxBuffer（只保留前半段，避免内存失控） */
  truncated: boolean;
}

export interface ProcOptions {
  cwd: string;
  /** 超过这个毫秒数就杀掉子进程 */
  timeoutMs?: number;
  /** stdout + stderr 各自最多保留多少字符 */
  maxBuffer?: number;
  /** 用户按 Ctrl+C 时传入的信号 */
  signal?: AbortSignal;
  /** 额外环境变量（Bash 会用它把非交互提示关掉） */
  env?: NodeJS.ProcessEnv;
}

const DEFAULT_MAX_BUFFER = 4 * 1024 * 1024;

/** 杀掉子进程。Windows 上要连它的子进程一起杀，否则 taskkill 只能杀到壳 */
function killTree(pid: number | undefined): void {
  if (pid === undefined) return;
  if (process.platform === "win32") {
    const killer = spawn("taskkill", ["/pid", String(pid), "/T", "/F"], {
      stdio: "ignore",
      windowsHide: true,
    });
    killer.on("error", () => {
      /* taskkill 自己失败就算了，主进程已经死了 */
    });
  } else {
    try {
      process.kill(pid, "SIGKILL");
    } catch {
      /* 进程可能已经退出 */
    }
  }
}

/**
 * 跑一个子进程并把它"收干净"。
 *
 * 注意：**永远 resolve，永远不 reject**。
 * 调用方是工具，工具的错误必须变成一句给模型看的话；
 * 如果这里 reject，异常会一路穿到 query() 的 catch，整轮对话就断了。
 */
export async function runProcess(
  command: string,
  args: string[],
  options: ProcOptions,
): Promise<ProcResult> {
  // 已经中止过了就不用 spawn 了
  if (options.signal?.aborted) {
    return {
      code: null,
      stdout: "",
      stderr: "",
      unavailable: false,
      timedOut: false,
      aborted: true,
      truncated: false,
    };
  }

  const piped = await runOnce(command, args, options, "pipe");

  // 受限环境不允许管道：stdin/stdout/stderr 被沙箱拦成 EPERM。
  // 这不是"命令本身失败"，换个采集方式再试一次。
  if (piped.captureDenied) {
    return runOnce(command, args, options, "file");
  }

  return piped;
}

type Capture = "pipe" | "file";

interface AttemptResult extends ProcResult {
  /** 沙箱拒绝创建管道（不是命令的错误，值得换文件采集重试） */
  captureDenied: boolean;
}

function runOnce(
  command: string,
  args: string[],
  options: ProcOptions,
  capture: Capture,
): Promise<AttemptResult> {
  const maxBuffer = options.maxBuffer ?? DEFAULT_MAX_BUFFER;

  return new Promise<AttemptResult>((resolve) => {
    let stdout = "";
    let stderr = "";
    let truncated = false;
    let timedOut = false;
    let aborted = false;
    let settled = false;

    // 文件采集：先开好两个临时文件，把 fd 交给子进程继承
    let tempDir: string | undefined;
    let outFd: number | undefined;
    let errFd: number | undefined;

    if (capture === "file") {
      try {
        tempDir = mkdtempSync(path.join(os.tmpdir(), "easy-agent-proc-"));
        outFd = openSync(path.join(tempDir, "stdout.txt"), "w+");
        errFd = openSync(path.join(tempDir, "stderr.txt"), "w+");
      } catch {
        // 连临时文件都建不了，只能让调用方看到一个明确的失败
        resolve({
          code: null,
          stdout: "",
          stderr: "",
          unavailable: false,
          timedOut: false,
          aborted: false,
          truncated: false,
          captureDenied: true,
        });
        return;
      }
    }

    /** 文件采集模式：先关掉 fd（保证子进程写进去的内容落盘），再读，最后删临时目录 */
    const readCapturedFiles = (): { stdout: string; stderr: string; truncated: boolean } => {
      if (capture !== "file" || tempDir === undefined) {
        return { stdout: "", stderr: "", truncated: false };
      }
      const dir = tempDir;
      for (const fd of [outFd, errFd]) {
        if (fd !== undefined) {
          try {
            closeSync(fd);
          } catch {
            /* 已经关过了 */
          }
        }
      }
      outFd = undefined;
      errFd = undefined;

      const readIfExists = (name: string): string => {
        try {
          return readFileSync(path.join(dir, name), "utf-8");
        } catch {
          return "";
        }
      };
      const rawOut = readIfExists("stdout.txt");
      const rawErr = readIfExists("stderr.txt");
      let clipped = false;
      const clippedOut = rawOut.length > maxBuffer ? rawOut.slice(0, maxBuffer) : rawOut;
      const clippedErr = rawErr.length > maxBuffer ? rawErr.slice(0, maxBuffer) : rawErr;
      if (rawOut.length > maxBuffer || rawErr.length > maxBuffer) clipped = true;

      return { stdout: clippedOut, stderr: clippedErr, truncated: clipped };
    };

    /** 删掉临时目录（读完之后调用） */
    const removeTempDir = (): void => {
      if (tempDir === undefined) return;
      try {
        rmSync(tempDir, { recursive: true, force: true });
      } catch {
        /* Windows 上偶发占用，删不掉就算了 */
      }
      tempDir = undefined;
    };

    let child: ChildProcess | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let onAbort: (() => void) | undefined;

    const finish = (result: AttemptResult): void => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (onAbort !== undefined) options.signal?.removeEventListener("abort", onAbort);
      if (capture === "file") {
        try {
          // 文件采集时，输出在文件里，不在 result 里 —— 读回来再覆盖
          const captured = readCapturedFiles();
          result.stdout = captured.stdout;
          result.stderr = captured.stderr || result.stderr;
          result.truncated = result.truncated || captured.truncated;
        } finally {
          removeTempDir();
        }
      }
      resolve(result);
    };

    /** 把 spawn 的错误（同步抛出或 error 事件）翻译成一次统一的结果 */
    const failWith = (err: NodeJS.ErrnoException): void => {
      const unavailable = err.code === "ENOENT";
      const captureDenied =
        capture === "pipe" && (err.code === "EPERM" || err.code === "EACCES");
      finish({
        code: null,
        stdout,
        stderr: stderr || err.message,
        unavailable,
        timedOut,
        aborted,
        truncated,
        captureDenied,
      });
    };

    // 注意：有些平台（含受限沙箱）spawn 会**同步**抛 EPERM，
    // 而不是发一个 error 事件。两种都要接住，否则异常会穿到上层。
    try {
      child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        windowsHide: true,
        stdio:
          capture === "file"
            ? ["ignore", outFd as number, errFd as number]
            : ["ignore", "pipe", "pipe"],
      });
    } catch (error: unknown) {
      failWith(asErrnoException(error));
      return;
    }

    const append = (chunk: string, target: "stdout" | "stderr"): void => {
      if (target === "stdout") {
        if (stdout.length >= maxBuffer) {
          truncated = true;
          return;
        }
        stdout += chunk;
        if (stdout.length > maxBuffer) {
          stdout = stdout.slice(0, maxBuffer);
          truncated = true;
        }
      } else {
        if (stderr.length >= maxBuffer) {
          truncated = true;
          return;
        }
        stderr += chunk;
        if (stderr.length > maxBuffer) {
          stderr = stderr.slice(0, maxBuffer);
          truncated = true;
        }
      }
    };

    child.stdout?.setEncoding("utf-8");
    child.stderr?.setEncoding("utf-8");
    child.stdout?.on("data", (chunk: string) => append(chunk, "stdout"));
    child.stderr?.on("data", (chunk: string) => append(chunk, "stderr"));

    child.on("error", failWith);

    child.on("close", (code: number | null) => {
      if (timedOut || aborted) {
        // 超时/中断时上面的 finish 已经 resolve 过了，这里只做兜底
        finish({
          code,
          stdout,
          stderr,
          unavailable: false,
          timedOut,
          aborted,
          truncated,
          captureDenied: false,
        });
        return;
      }
      finish({
        code,
        stdout,
        stderr,
        unavailable: false,
        timedOut: false,
        aborted: false,
        truncated,
        captureDenied: false,
      });
    });

    timer =
      options.timeoutMs !== undefined && options.timeoutMs > 0
        ? setTimeout(() => {
            timedOut = true;
            killTree(child?.pid);
            // 不等 close 了：有些子进程杀了也不一定立刻 close（比如卡在 IO 上）
            finish({
              code: child?.exitCode ?? null,
              stdout,
              stderr,
              unavailable: false,
              timedOut: true,
              aborted: false,
              truncated,
              captureDenied: false,
            });
          }, options.timeoutMs)
        : undefined;

    onAbort = (): void => {
      aborted = true;
      killTree(child?.pid);
      finish({
        code: child?.exitCode ?? null,
        stdout,
        stderr,
        unavailable: false,
        timedOut: false,
        aborted: true,
        truncated,
        captureDenied: false,
      });
    };
    options.signal?.addEventListener("abort", onAbort, { once: true });

  });
}
