// ============================================================
// 搭建篇 1 · 第三步：流式通信核心 —— AsyncGenerator
// ------------------------------------------------------------
// 为什么用 Generator 而不是回调？
//   Generator 的消费端就是一个普通 for 循环，可以随时 break 退出、
//   可以用 yield* 组合、可以取消。回调要写 4 个 onXxx，还不好组合。
//
// 工具参数为什么不能边收边 parse？
//   JSON 是碎片化到达的（先来 {"path": "src/ma，再来 in.ts"}），
//   只有 content_block_stop 时字符串才完整，所以用 currentToolInputJson 累加。
// ============================================================

import type Anthropic from "@anthropic-ai/sdk";

import { DEFAULT_MAX_TOKENS, DEFAULT_MODEL, getAnthropicClient } from "./client.js";
import type {
  AssistantMessage,
  ContentBlock,
  StreamEvent,
  StreamResult,
  ToolDefinition,
  Usage,
} from "../../types/message.js";
import type { StreamRequestParams } from "./types.js";

/**
 * 消费端这样用：
 *
 *   const gen = streamMessage({ messages: [...] });
 *   let result;
 *   while (true) {
 *     const { value, done } = await gen.next();
 *     if (done) { result = value; break; }
 *     if (value.type === "text") process.stdout.write(value.text);
 *   }
 */
export async function* streamMessage(
  params: StreamRequestParams,
): AsyncGenerator<StreamEvent, StreamResult> {
  const client = getAnthropicClient();

  const stream = client.messages.stream(
    {
      model: params.model ?? DEFAULT_MODEL,
      max_tokens: params.maxTokens ?? DEFAULT_MAX_TOKENS,
      messages: params.messages as Anthropic.MessageParam[],
      ...(params.system ? { system: params.system } : {}),
      ...(params.tools && params.tools.length > 0
        ? { tools: params.tools as unknown as Anthropic.Tool[] }
        : {}),
    },
    { signal: params.signal },
  );

  const contentBlocks = new Map<number, ContentBlock>();
  let currentToolInputJson = "";
  const usage: Usage = { input_tokens: 0, output_tokens: 0 };
  let stopReason = "";

  try {
    for await (const event of stream) {
      switch (event.type) {
        case "message_start": {
          usage.input_tokens = event.message.usage.input_tokens;
          yield { type: "message_start", messageId: event.message.id };
          break;
        }

        case "content_block_start": {
          if (event.content_block.type === "text") {
            contentBlocks.set(event.index, { type: "text", text: "" });
          } else if (event.content_block.type === "tool_use") {
            const block = event.content_block;
            contentBlocks.set(event.index, {
              type: "tool_use",
              id: block.id,
              name: block.name,
              input: {},
            });
            currentToolInputJson = "";
            yield { type: "tool_use_start", id: block.id, name: block.name };
          }
          break;
        }

        case "content_block_delta": {
          if (event.delta.type === "text_delta") {
            const block = contentBlocks.get(event.index);
            if (block?.type === "text") {
              block.text += event.delta.text;
              yield { type: "text", text: event.delta.text };
            }
          } else if (event.delta.type === "input_json_delta") {
            currentToolInputJson += event.delta.partial_json;
            yield { type: "tool_use_input", partialJson: event.delta.partial_json };
          }
          break;
        }

        case "content_block_stop": {
          // 工具参数的 JSON 碎片在 block 结束时才完整
          const block = contentBlocks.get(event.index);
          if (block?.type === "tool_use" && currentToolInputJson) {
            try {
              block.input = JSON.parse(currentToolInputJson) as Record<string, unknown>;
            } catch {
              // 参数被截断或格式异常时留空对象，不要炸掉整个流
            }
            currentToolInputJson = "";
          }
          break;
        }

        case "message_delta": {
          usage.output_tokens = event.usage.output_tokens;
          stopReason = event.delta.stop_reason ?? "";
          break;
        }

        case "message_stop": {
          yield { type: "message_done", stopReason, usage };
          break;
        }

        default:
          // ping / 其他暂不关心的事件
          break;
      }
    }
  } catch (err: unknown) {
    // 用户主动中断（Ctrl+C）不算错误，原样抛给调用方处理。
    // 注意：不能只判断 err instanceof Error —— Node 里 fetch 抛的 DOMException
    // 不是 Error 的子类，所以要按 name 判断（并且再看一眼 signal）。
    if (params.signal?.aborted || isAbortError(err)) {
      throw err;
    }
    yield {
      type: "error",
      error: { message: err instanceof Error ? err.message : String(err) },
    };
  }

  const assistantMessage: AssistantMessage = {
    role: "assistant",
    content: [...contentBlocks.entries()]
      .sort(([leftIndex], [rightIndex]) => leftIndex - rightIndex)
      .map(([, block]) => block),
  };

  return { assistantMessage, usage, stopReason };
}

function isAbortError(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const name = String((err as { name?: unknown }).name ?? "");
  return name === "AbortError" || name === "APIUserAbortError";
}
