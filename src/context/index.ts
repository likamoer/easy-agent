// ============================================================
// 上下文层门面
// ------------------------------------------------------------
// 外部只认 context/index.js 这一个入口：
//     import { buildSystemPrompt } from "../context/index.js";
// 里面分三块：
//   · environment.ts    —— 当前环境快照（目录 / 日期 / OS / Git）
//   · projectMemory.ts  —— AGENT.md 多级加载与 HTML 注释清理
//   · systemPrompt.ts   —— 静态区 + 动态区组装
// ============================================================

export {
  buildSystemPrompt,
  assembleSystemPrompt,
  STATIC_SYSTEM_PROMPT,
} from "./systemPrompt.js";

export type {
  SystemPromptOptions,
  SystemPromptResult,
} from "./systemPrompt.js";

export {
  collectEnvironment,
  formatEnvironment,
  localDate,
} from "./environment.js";

export type {
  EnvironmentInfo,
  GitInfo,
} from "./environment.js";

export {
  loadProjectMemories,
  formatMemories,
  stripHtmlComments,
  MEMORY_FILE_NAME,
  MAX_MEMORY_CHARS,
} from "./projectMemory.js";

export type {
  LoadedMemory,
  MemoryLoadOptions,
  MemoryScope,
} from "./projectMemory.js";
