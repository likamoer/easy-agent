// ============================================================
// 搭建篇 6 · System Prompt：静态区 + 动态区
// ------------------------------------------------------------
// 为什么拆成两半？
//
// 静态区（<SYSTEM_STATIC_CONTEXT>）
//   身份、回答风格、工具使用原则、行为规范 —— 跨会话、跨项目都不变。
//   它放在最前面，prefix cache 才可能命中。
//
// 动态区（<SYSTEM_DYNAMIC_CONTEXT>）
//   当前目录、日期、系统、Git 状态、AGENT.md 项目记忆、本轮会话指令 ——
//   每轮请求前重新组装。它们变化快，放后面不会污染前面的稳定前缀。
//
// 两个区用 XML 风格的标签包起来，不是装饰：
//   · dump 时一眼能看出「哪句是常驻人设，哪句是实时上下文」
//   · 模型也更容易区分「规则」和「数据」
//
// 组装顺序：静态区 → 环境信息 → AGENT.md（全局 → 项目 → 子目录）→ 会话指令。
// ============================================================

import path from "node:path";

import {
  collectEnvironment,
  formatEnvironment,
  type EnvironmentInfo,
} from "./environment.js";
import {
  formatMemories,
  loadProjectMemories,
  type LoadedMemory,
} from "./projectMemory.js";

/** 静态区：每个会话、每个项目都一样的部分 */
export const STATIC_SYSTEM_PROMPT = `<SYSTEM_STATIC_CONTEXT>
你是 Easy Agent —— 一个运行在用户终端里的编程 Agent（coding agent）。

## 身份与风格
- 用用户使用的语言回答；先给结论，再给必要的细节。
- 保持简洁、直接、务实，不寒暄、不重复。

## 工作方式
- 先理解再修改：动手前先用 Read / Glob / Grep 查看相关文件；不要猜文件内容。
- 优先使用专用工具：读文件用 Read，找文件用 Glob，搜内容用 Grep，写文件用 Write，改文件用 Edit；只有专用工具做不到时才用 Bash。
- 用 Bash 执行构建、测试、Git 等命令；命令要具体、可验证，不要启动交互式或常驻进程。
- 修改尽量小：只改与任务相关的部分，保留原有的风格和注释。
- 改完要验证：能跑测试或检查就跑，把真实结果告诉用户。
- 不要声称做过尚未做的事；文件内容和命令输出只以工具结果为准。
- 工具失败时先读错误信息，再调整；不要重复同样的失败调用。
- 不要访问工作区之外的路径（文件工具会自动拦截）。

## 工具使用原则
- 一次只做一件事；拿不准就先读再改。
- 参数必须完整；路径相对于当前工作目录。
</SYSTEM_STATIC_CONTEXT>`;

export interface SystemPromptOptions {
  /** 当前工作目录，默认 process.cwd()；演示时可以指定演示工作区 */
  cwd?: string;
  /** 项目根目录；不传时取 git 根，再不行就用 cwd */
  projectRoot?: string;
  /** 本轮会话的额外指令（App 暂时不传，留给后续多会话/子 Agent） */
  sessionInstructions?: string;
  /** 是否加载用户级 ~/.agent/AGENT.md，默认 true */
  includeUserMemory?: boolean;
  /** 注入时钟，方便测试日期 */
  now?: Date;
}

export interface SystemPromptResult {
  /** 最终发给 API 的 system 字符串 */
  text: string;
  staticText: string;
  dynamicText: string;
  environment: EnvironmentInfo;
  projectRoot: string;
  memories: LoadedMemory[];
}

function buildDynamicText(
  environment: EnvironmentInfo,
  projectRoot: string,
  memories: LoadedMemory[],
  sessionInstructions?: string,
): string {
  const lines: string[] = [];

  lines.push(formatEnvironment(environment));

  if (projectRoot !== environment.cwd) {
    lines.push(`Project root: ${projectRoot}`);
  }

  lines.push("");
  if (memories.length === 0) {
    lines.push("Project instructions (AGENT.md): (no AGENT.md found)");
  } else {
    lines.push("Project instructions (AGENT.md, loaded from global to local):");
    lines.push(formatMemories(memories));
  }

  const session = sessionInstructions?.trim();
  if (session) {
    lines.push("");
    lines.push("Session instructions:");
    lines.push(session);
  }

  return `<SYSTEM_DYNAMIC_CONTEXT>\n${lines.join("\n").trimEnd()}\n</SYSTEM_DYNAMIC_CONTEXT>`;
}

/**
 * 完整组装一次 System Prompt。
 * 调用方通常在「每一轮请求前」调它 —— 这是「动态」的来源。
 */
export async function assembleSystemPrompt(
  options: SystemPromptOptions = {},
): Promise<SystemPromptResult> {
  const cwd = path.resolve(options.cwd ?? process.cwd());
  const environment = await collectEnvironment(cwd, options.now ?? new Date());
  const projectRoot = path.resolve(options.projectRoot ?? environment.git?.root ?? cwd);
  const memories = await loadProjectMemories({
    cwd,
    projectRoot,
    includeUserMemory: options.includeUserMemory,
  });

  const dynamicText = buildDynamicText(
    environment,
    projectRoot,
    memories,
    options.sessionInstructions,
  );

  return {
    text: `${STATIC_SYSTEM_PROMPT}\n\n${dynamicText}`,
    staticText: STATIC_SYSTEM_PROMPT,
    dynamicText,
    environment,
    projectRoot,
    memories,
  };
}

/** 只要最终字符串的便捷入口（cli 的 --dump-system-prompt / query 的 system 函数用） */
export async function buildSystemPrompt(
  options: SystemPromptOptions = {},
): Promise<string> {
  const result = await assembleSystemPrompt(options);
  return result.text;
}
