// 通信层的请求参数类型（单独放一个文件，避免 client/streaming 互相 import）

import type { ContentBlock, ToolDefinition } from "../../types/message.js";

export interface StreamRequestParams {
  /** 对话历史。Anthropic 要求 user / assistant 交替 */
  messages: Array<{ role: "user" | "assistant"; content: string | ContentBlock[] }>;
  model?: string;
  maxTokens?: number;
  system?: string;
  /** 工具定义。第 3 篇（搭建篇 2）还没实现工具，传空数组即可 */
  tools?: ToolDefinition[];
  signal?: AbortSignal;
}
