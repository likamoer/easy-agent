// 通信层的请求参数类型（单独放一个文件，避免 client/streaming 互相 import）

import type { ContentBlock, ToolDefinition } from "../../types/message.js";

export interface StreamRequestParams {
  /** 对话历史。Anthropic 要求 user / assistant 交替 */
  messages: Array<{ role: "user" | "assistant"; content: string | ContentBlock[] }>;
  model?: string;
  maxTokens?: number;
  system?: string;
  /** 工具定义：`getToolsApiParams()` 的返回值，原样透传给 API */
  tools?: ToolDefinition[];
  signal?: AbortSignal;
}
