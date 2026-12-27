// ============================================================
// 搭建篇 4 · Agentic Loop：AI 自主循环的核心引擎
// ------------------------------------------------------------
// 这一层只干三件事：
//   1. 把「问模型 → 它要工具 → 执行 → 把结果喂回去 → 再问」写成循环
//   2. 把循环里的每一步变成事件，UI 自己决定怎么画
//   3. 不管怎么结束，都交回一份完整的 LoopResult（消息 + 用量 + 终止原因）
//
// 纯度要求：这个文件不许 import React，也不许 import ink。
// 引擎不认识界面 —— 明天换成 Web 前端、Electron、甚至跑在服务器上，
// 直接 import { query } 就能用。这是「薄壳」的分界线。
// ============================================================

import type Anthropic from "@anthropic-ai/sdk";

import { streamMessage } from "../services/api/streaming.js";
import type { StreamRequestParams } from "../services/api/types.js";
import { findToolByName } from "../tools/index.js";
import {
  buildAlwaysAllowRule,
  denyAllAsk,
  describeRisk,
  evaluatePermission,
  loadPermissionSettings,
  summarizeInput,
} from "../permissions/permissions.js";
import type {
  PermissionContext,
  PermissionOptions,
  PermissionPromptRequest,
} from "../permissions/permissions.js";
import type {
  ContentBlock,
  StreamEvent,
  StreamResult,
  ToolDefinition,
  Usage,
} from "../types/message.js";
import type { ToolContext, ToolResult } from "../types/tool.js";

/** 安全阀：最多跑几轮，防止模型无限调工具把 token 烧光 */
export const DEFAULT_MAX_TURNS = 50;

/**
 * 流式调用的形状。默认就是 streamMessage。
 * 允许从外面换掉它，是为了测试和离线演示（--fake）：
 * 剧本里写死「模型说了什么」，但循环、工具执行、事件流全部是真的。
 */
export type StreamFn = (
  params: StreamRequestParams,
) => AsyncGenerator<StreamEvent, StreamResult>;

/**
 * System Prompt 的来源：
 *   · 字符串：固定不变，兼容旧调用
 *   · 函数：每轮请求前调用一次，重新组装动态区（环境、日期、AGENT.md）
 * 第 7 篇「动态组装」就是用函数形态把 System Prompt 变成「运行时上下文」。
 */
export type SystemPromptSource = string | (() => string | Promise<string>);

// ============================================================
// 1. 入参与结果
// ============================================================

export interface QueryParams {
  /** 对话历史（会被拷一份，不会改动调用方传进来的数组） */
  messages: Anthropic.MessageParam[];
  model?: string;
  system?: SystemPromptSource;
  /** 工具菜单。不传 = 纯聊天，循环一轮就结束 */
  tools?: ToolDefinition[];
  /** 最多几轮，默认 DEFAULT_MAX_TURNS */
  maxTurns?: number;
  signal?: AbortSignal;
  /** 工具执行的基准目录，默认 process.cwd() */
  cwd?: string;
  /** 测试/演示注入点，默认 streamMessage */
  streamFn?: StreamFn;
  /** 权限闸门（第 8 篇）。不传 = 不启用，保持纯聊天/离线脚本兼容 */
  permission?: PermissionOptions;
}

/** 循环的内部状态。每次变化都造新对象 —— 出问题时可以回看每一步的快照 */
export interface LoopState {
  /** 从头到现在的全部消息（含 user / assistant / tool_result） */
  messages: Anthropic.MessageParam[];
  turnCount: number;
  aborted: boolean;
}

/**
 * 循环为什么停下来。
 * 这四种不是一回事，所以不能用一句「出错了吗」来概括：
 * Ctrl+C 不该显示成红色报错，触顶也不是模型的错。
 */
export type LoopTerminationReason =
  | "completed"
  | "aborted"
  | "model_error"
  | "max_turns";

/** 循环的最终产物：UI 拿它收尾，测试拿它断言 */
export interface LoopResult {
  messages: Anthropic.MessageParam[];
  usage: Usage;
  terminationReason: LoopTerminationReason;
  turnCount: number;
}

// ============================================================
// 2. 七种事件
// ------------------------------------------------------------
// 按用途分三类：
//   流       text                    —— 一个个字往外冒，UI 要立刻显示
//   过程节点 tool_use_start / done    —— 工具要跑了 / 跑完了，UI 更新那一行
//            turn_complete            —— 一轮结束，UI 收 loading、更新用量
//   消息     assistant_message /      —— 这些是要追加进消息数组的「真实产物」
//            tool_result_message
//   异常     error                   —— 唯一会让 UI 变红的东西
// ============================================================

export interface QueryTextEvent {
  type: "text";
  text: string;
}

export interface QueryToolUseStartEvent {
  type: "tool_use_start";
  id: string;
  name: string;
}

/** 单个工具执行完的通知 */
export interface ToolDoneInfo {
  id: string;
  name: string;
  /** 交回给模型的文本有多长（UI 显示 "N chars"） */
  contentLength: number;
  isError: boolean;
  durationMs: number;
}

export interface QueryToolUseDoneEvent extends ToolDoneInfo {
  type: "tool_use_done";
}

export interface QueryAssistantMessageEvent {
  type: "assistant_message";
  message: Anthropic.MessageParam;
}

export interface QueryToolResultMessageEvent {
  type: "tool_result_message";
  message: Anthropic.MessageParam;
}

export interface QueryTurnCompleteEvent {
  type: "turn_complete";
  turnCount: number;
  stopReason: string;
  /** 这一轮的用量（最终的总用量在 LoopResult 里） */
  usage: Usage;
}

export interface QueryErrorEvent {
  type: "error";
  error: {
    message: string;
    code?: string;
  };
}

export type QueryEvent =
  | QueryTextEvent
  | QueryToolUseStartEvent
  | QueryToolUseDoneEvent
  | QueryAssistantMessageEvent
  | QueryToolResultMessageEvent
  | QueryTurnCompleteEvent
  | QueryErrorEvent;

// ============================================================
// 3. 工具执行：把一条 assistant 消息里的 tool_use 全部跑完
// ------------------------------------------------------------
// 五步：过滤 tool_use → 按名字查工具 → 串行执行 → 包成 tool_result
//       → 组成一条 role:"user" 的消息返回
//
// 为什么必须是 user 角色？API 只认 user / assistant 交替。
// 用户提问是 user，模型说话是 assistant，而「工具结果」是外部世界对模型说的话，
// 站在用户这一侧 —— 所以它是 user。配对靠 tool_use_id，不靠顺序。
//
// 为什么串行？这四个理由按重要性排：
//   1. 接权限系统时确认框一次只弹一个（最硬的约束）
//   2. 工具少，并行省不下多少时间
//   3. 出问题看日志，一次只有一件事
//   4. 顺序固定，重放可复现
// ============================================================

export async function runTools(
  contentBlocks: ContentBlock[],
  toolContext: ToolContext,
  onToolDone?: (info: ToolDoneInfo) => void,
): Promise<Anthropic.MessageParam> {
  const results: Anthropic.ToolResultBlockParam[] = [];

  for (const block of contentBlocks) {
    if (block.type !== "tool_use") continue;

    const startedAt = Date.now();
    let result: ToolResult;

    const tool = findToolByName(block.name);

    if (!tool) {
      // 最常见的坑：工具写了但忘了注册。不能崩 —— 回一条错误，让模型自己看着办。
      result = {
        content: `Error: Unknown tool "${block.name}"`,
        isError: true,
      };
    } else {
      try {
        const permission = toolContext.permission;
        let allowed = true;
        let denyReason = "";

        if (permission) {
          const check = evaluatePermission(tool, block.input, permission);

          if (check.decision === "deny") {
            allowed = false;
            denyReason = check.reason;
          } else if (check.decision === "ask") {
            const request: PermissionPromptRequest = {
              toolName: block.name,
              input: block.input,
              reason: check.reason,
              risk: describeRisk(block.name, block.input),
              argsSummary: summarizeInput(block.name, block.input),
            };
            // 确认框是用户输入，不参与工具计时之外的逻辑；中断优先
            const response = toolContext.abortSignal?.aborted
              ? "deny"
              : await permission.ask(request);

            if (response === "deny") {
              allowed = false;
              denyReason = "denied by user";
            } else if (response === "always") {
              const rule = buildAlwaysAllowRule(block.name, block.input);
              if (!permission.sessionRules.includes(rule)) {
                permission.sessionRules.push(rule);
                permission.onRuleAdded?.(rule);
              }
            }
          }
        }

        if (!allowed) {
          result = {
            content: `Error: Permission denied for ${block.name}: ${denyReason}`,
            isError: true,
          };
        } else {
          result = await tool.call(block.input, toolContext);
        }
      } catch (error) {
        // 工具炸了不是循环的错，也不能让循环停摆：把它变成一条错误结果。
        // 中断也走这里 —— 必须留下配对的 tool_result，否则下一轮请求会因为
        // 「assistant 里的 tool_use 没有对应结果」被 API 直接拒绝，
        // 「Ctrl+C 之后还能继续问」就不成立了。
        result = {
          content: toolContext.abortSignal?.aborted
            ? "Error: Tool execution aborted by user."
            : `Error: Tool "${block.name}" failed: ${
                error instanceof Error ? error.message : String(error)
              }`,
          isError: true,
        };
      }
    }

    const durationMs = Date.now() - startedAt;
    const isError = Boolean(result.isError);

    results.push({
      type: "tool_result",
      tool_use_id: block.id, // 配对的关键：模型靠它把「结果」对上「请求」
      content: result.content, // 原样放进去 —— 这就是 ToolResult.content 是字符串的原因
      ...(isError ? { is_error: true } : {}),
    });

    onToolDone?.({
      id: block.id,
      name: block.name,
      contentLength: result.content.length,
      isError,
      durationMs,
    });
  }

  return {
    role: "user",
    content: results as unknown as Anthropic.ContentBlockParam[],
  };
}

// ============================================================
// 4. 一轮流式调用：把通信层的事件二传给 UI，最后交出完整结果
// ------------------------------------------------------------
// 循环层只做二传手：text 照转，tool_use_start 照转。
// message_start / tool_use_input / message_done 属于通信层的内部细节，
// 循环层和 UI 都不需要知道。
// ============================================================

async function* streamTurn(
  streamFn: StreamFn,
  params: QueryParams,
  messages: Anthropic.MessageParam[],
  system: string | undefined,
): AsyncGenerator<QueryEvent, StreamResult> {
  const stream = streamFn({
    messages: messages as unknown as StreamRequestParams["messages"],
    model: params.model,
    system,
    tools: params.tools,
    signal: params.signal,
  });

  while (true) {
    const step = await stream.next();

    if (step.done) {
      const final = step.value;
      if (!final) throw new QueryError("流结束了，但没有拿到最终结果");
      return final;
    }

    const event = step.value;
    switch (event.type) {
      case "text":
        yield { type: "text", text: event.text };
        break;
      case "tool_use_start":
        yield { type: "tool_use_start", id: event.id, name: event.name };
        break;
      case "error":
        // 通信层把错误做成了事件（为了不打断流），循环层必须把它变回 throw，
        // 否则会带着半个 assistant 消息继续跑，收不到 model_error 这个出口。
        throw new QueryError(event.error.message, event.error.code);
      default:
        break;
    }
  }
}

// ============================================================
// 5. 主循环
// ------------------------------------------------------------
// 消费方（UI）这样用：
//   const loop = query({...});
//   while (true) {
//     const { value, done } = await loop.next();
//     if (done) { result = value; break; }
//     handleEvent(value);
//   }
// ============================================================

export async function* query(
  params: QueryParams,
): AsyncGenerator<QueryEvent, LoopResult> {
  const maxTurns = params.maxTurns ?? DEFAULT_MAX_TURNS;
  const streamFn = params.streamFn ?? streamMessage;

  const toolContext: ToolContext = {
    cwd: params.cwd ?? process.cwd(),
    abortSignal: params.signal,
  };

  if (params.permission) {
    const settings =
      params.permission.settings ?? (await loadPermissionSettings(toolContext.cwd));
    const permissionContext: PermissionContext = {
      mode: params.permission.mode ?? settings.mode,
      settings,
      sessionRules: params.permission.sessionRules ?? [],
      ask: params.permission.ask ?? denyAllAsk,
      onRuleAdded: params.permission.onRuleAdded,
    };
    toolContext.permission = permissionContext;
  }

  // 拷一份：调用方的数组是它的，我们不往里塞东西
  let state: LoopState = {
    messages: [...params.messages],
    turnCount: 0,
    aborted: false,
  };

  // 用量在循环外累加，跨轮累加
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };

  while (state.turnCount < maxTurns) {
    // ① 每轮开头先看要不要停。放在 turnCount++ 之前，
    //    所以中断时的 turnCount 是「已经完整的轮数」，不含被打断的那一轮。
    if (params.signal?.aborted) {
      state = { ...state, aborted: true };
      return resultOf(state, usage, "aborted");
    }

    state = { ...state, turnCount: state.turnCount + 1 };

    // 每轮请求前重新解析 System Prompt：
    //   · 传字符串 → 原样使用
    //   · 传函数   → 这里 await 一次，动态区（日期 / AGENT.md / 环境）就是最新的
    // 组装失败也按 model_error 出口处理，不把半截 prompt 发给 API。
    let system: string | undefined;
    try {
      system = await resolveSystem(params.system);
    } catch (error) {
      yield { type: "error", error: { message: describeError(error) } };
      return resultOf(state, usage, "model_error");
    }

    // ②③④ 发一轮请求，边收边转发事件，最后拿到完整结果
    let result: StreamResult;
    try {
      result = yield* streamTurn(streamFn, params, state.messages, system);
    } catch (error) {
      if (params.signal?.aborted || isAbortLike(error)) {
        // 用户按了 Ctrl+C：这不是错误，别显示红字
        state = { ...state, aborted: true };
        return resultOf(state, usage, "aborted");
      }
      yield { type: "error", error: { message: describeError(error), code: errorCode(error) } };
      return resultOf(state, usage, "model_error");
    }

    usage.input_tokens += result.usage.input_tokens;
    usage.output_tokens += result.usage.output_tokens;

    // ⑤ 先把 assistant 消息落进消息数组，再发事件
    //    顺序不能反：UI 收到事件时，真相已经更新了
    const assistantMessage: Anthropic.MessageParam = {
      role: "assistant",
      content: result.assistantMessage.content as unknown as Anthropic.ContentBlockParam[],
    };
    state = { ...state, messages: [...state.messages, assistantMessage] };
    yield { type: "assistant_message", message: assistantMessage };

    // ⑥ 收尾判断：不能用 stop_reason === "end_turn"！
    //    max_tokens 截断、工具调用失败等都会给出别的 stop_reason，
    //    只要不是 tool_use，这一轮就该结束。
    if (result.stopReason !== "tool_use") {
      yield {
        type: "turn_complete",
        turnCount: state.turnCount,
        stopReason: result.stopReason,
        usage: result.usage,
      };
      return resultOf(state, usage, "completed");
    }

    const toolBlocks = (result.assistantMessage.content as ContentBlock[]).filter(
      (block): block is Extract<ContentBlock, { type: "tool_use" }> => block.type === "tool_use",
    );

    if (toolBlocks.length === 0) {
      // 防御：说要调工具却没给工具块，再循环也是空转
      yield {
        type: "turn_complete",
        turnCount: state.turnCount,
        stopReason: result.stopReason,
        usage: result.usage,
      };
      return resultOf(state, usage, "completed");
    }

    // ⑦⑧ 执行工具，逐个发完成通知，再把结果消息落进数组
    const doneInfos: ToolDoneInfo[] = [];
    const toolResultMessage = await runTools(toolBlocks, toolContext, (info) => {
      doneInfos.push(info);
    });

    for (const info of doneInfos) {
      yield { type: "tool_use_done", ...info };
    }

    state = { ...state, messages: [...state.messages, toolResultMessage] };
    yield { type: "tool_result_message", message: toolResultMessage };

    // ⑨ 回到 while ---------- 带着工具结果再问一次
  }

  return resultOf(state, usage, "max_turns");
}

// ============================================================
// 6. 小助手
// ============================================================

async function resolveSystem(
  source: SystemPromptSource | undefined,
): Promise<string | undefined> {
  if (typeof source === "function") return await source();
  return source;
}

function resultOf(
  state: LoopState,
  usage: Usage,
  terminationReason: LoopTerminationReason,
): LoopResult {
  return {
    messages: state.messages,
    usage: { ...usage },
    terminationReason,
    turnCount: state.turnCount,
  };
}

/** 循环层的错误：带 code，方便 UI 区分「是不是服务端 5xx」 */
class QueryError extends Error {
  readonly code?: string;

  constructor(message: string, code?: string) {
    super(message);
    this.name = "QueryError";
    this.code = code;
  }
}

function isAbortLike(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const name = String((err as { name?: unknown }).name ?? "");
  return name === "AbortError" || name === "APIUserAbortError";
}

function describeError(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}

function errorCode(err: unknown): string | undefined {
  return err instanceof QueryError ? err.code : undefined;
}
