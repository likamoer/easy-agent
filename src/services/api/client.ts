// ============================================================
// 搭建篇 1 · 第二步：封装 API Client
// ------------------------------------------------------------
// 设计要点：
//   1. 单例，但可绕过 —— 传 options 就新建实例（给后面的 verifyApiKey 留口子）
//   2. 环境变量三件套：ANTHROPIC_AUTH_TOKEN / ANTHROPIC_BASE_URL / ANTHROPIC_MODEL
//      baseURL 让你能接任何 Anthropic 兼容的中转服务，不止官方
// ============================================================

import Anthropic from "@anthropic-ai/sdk";

export const DEFAULT_MODEL = process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514";
export const DEFAULT_MAX_TOKENS = 8096;

let clientInstance: Anthropic | null = null;

export interface ClientOptions {
  apiKey?: string;
  baseURL?: string;
}

export function getAnthropicClient(options?: ClientOptions): Anthropic {
  if (clientInstance && !options) {
    return clientInstance;
  }

  const apiKey = options?.apiKey ?? process.env.ANTHROPIC_AUTH_TOKEN;
  const baseURL = options?.baseURL ?? process.env.ANTHROPIC_BASE_URL;

  if (!apiKey) {
    throw new Error(
      [
        "缺少 API 密钥：没有读到 ANTHROPIC_AUTH_TOKEN。",
        "请把 .env.example 复制成 .env，然后填入你的 key：",
        "    cp .env.example .env      # Windows: copy .env.example .env",
        "改完后重新运行。注意 .env 必须放在项目根目录（和 package.json 同一层）。",
      ].join("\n"),
    );
  }

  const client = new Anthropic({
    apiKey,
    ...(baseURL ? { baseURL } : {}),
  });

  if (!options) {
    clientInstance = client;
  }

  return client;
}
