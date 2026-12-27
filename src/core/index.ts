// ============================================================
// 核心层门面
// ------------------------------------------------------------
// 外部只认 core/index.js 这一个入口：
//     import { query } from "../core/index.js";
// 里面是 agenticLoop.ts（搭建篇 4 落地），第 9 篇「QueryEngine」会在这层
// 之上再加会话管理、压缩、检查点。换实现时外部代码不用动。
// ============================================================

export {
  DEFAULT_MAX_TURNS,
  query,
  runTools,
} from "./agenticLoop.js";

export type {
  LoopResult,
  LoopState,
  LoopTerminationReason,
  QueryAssistantMessageEvent,
  QueryErrorEvent,
  QueryEvent,
  QueryParams,
  QueryTextEvent,
  QueryToolResultMessageEvent,
  QueryToolUseDoneEvent,
  QueryToolUseStartEvent,
  QueryTurnCompleteEvent,
  StreamFn,
  SystemPromptSource,
  ToolDoneInfo,
} from "./agenticLoop.js";
