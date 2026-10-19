// ============================================================
// 搭建篇 1 · 第一步：定义消息类型
// ------------------------------------------------------------
// 一条 message 的 content 不是 string，而是 ContentBlock[]。
// 因为 Anthropic 允许一条消息里同时包含「文字」和「工具调用」。
// 这个结构直接决定了后面 Agentic Loop 的设计。
// ============================================================

/** 文字块 */
export interface TextBlock {
  type: "text";
  text: string;
}

/** AI 请求调用工具 */
export interface ToolUseBlock {
  type: "tool_use";
  id: string;
  name: string;
  input: Record<string, unknown>;
}

/** 工具执行结果，回传给 AI */
export interface ToolResultBlock {
  type: "tool_result";
  tool_use_id: string;
  content: string | ContentBlock[];
  is_error?: boolean;
}

export type ContentBlock = TextBlock | ToolUseBlock | ToolResultBlock;

// 消息 = role + content blocks
export interface UserMessage {
  role: "user";
  content: string | ContentBlock[];
}

export interface AssistantMessage {
  role: "assistant";
  content: string | ContentBlock[];
}

export type Message = UserMessage | AssistantMessage;

/** Token 用量 */
export interface Usage {
  input_tokens: number;
  output_tokens: number;
}

// ============================================================
// 流事件的抽象层
// ------------------------------------------------------------
// 为什么不直接用 SDK 的 RawMessageStreamEvent？
// 因为那是 Anthropic 专属的。有了这一层，将来接 OpenAI 兼容接口
// 只需要写个 adapter 把 SSE 转成 StreamEvent，上层代码一行不用改。
// ============================================================

/** 文字增量（逐字推送） */
export interface StreamTextEvent {
  type: "text";
  text: string;
}

/** 工具调用开始 */
export interface StreamToolUseStartEvent {
  type: "tool_use_start";
  id: string;
  name: string;
}

/** 工具参数的 JSON 碎片 */
export interface StreamToolUseInputEvent {
  type: "tool_use_input";
  partialJson: string;
}

/** 消息开始 */
export interface StreamMessageStartEvent {
  type: "message_start";
  messageId: string;
}

/** 消息结束（含 stop_reason 与 usage） */
export interface StreamMessageDoneEvent {
  type: "message_done";
  stopReason: string;
  usage: Usage;
}

/** 错误 */
export interface StreamErrorEvent {
  type: "error";
  error: { message: string; code?: string };
}

export type StreamEvent =
  | StreamTextEvent
  | StreamToolUseStartEvent
  | StreamToolUseInputEvent
  | StreamMessageStartEvent
  | StreamMessageDoneEvent
  | StreamErrorEvent;

/**
 * 工具定义（传给 API 的 schema）。
 * 第 3 篇（搭建篇 2）还没有工具，先定义好类型，第 4 篇直接填实现。
 */
export interface ToolDefinition {
  name: string;
  description: string;
  input_schema: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
}

/** 一轮流式调用的最终产出 */
export interface StreamResult {
  assistantMessage: AssistantMessage;
  usage: Usage;
  stopReason: string;
}
