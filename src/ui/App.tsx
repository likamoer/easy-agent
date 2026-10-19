// ============================================================
// 搭建篇 2 · 主应用组件 App.tsx
// ------------------------------------------------------------
// 整个 UI 层都在这里：键盘输入、流式输出、Agentic Loop、声明式渲染。
//
// 状态分工（本篇第一个重点）：
//   useState —— 值变了要更新 UI 的：消息、输入框、loading、流式文本
//   useRef   —— 值变了不需要重渲染的：AbortController、messages 最新快照
//
// 为什么同时有 messages 和 messagesRef？
//   handleSubmit 是 useCallback，捕获的 messages 可能是旧值；
//   messagesRef.current 永远指向最新数组，异步流程里读它才不会出错。
// ============================================================

import React, { useCallback, useRef, useState } from "react";
import { Box, Text, useApp, useInput } from "ink";

import type Anthropic from "@anthropic-ai/sdk";

import { streamMessage } from "../services/api/streaming.js";
import type {
  ContentBlock,
  StreamEvent,
  StreamResult,
  ToolDefinition,
} from "../types/message.js";
import { Spinner } from "./components/Spinner.js";

type MessageParam = Anthropic.MessageParam;

interface AppProps {
  model?: string;
  system?: string;
}

interface ToolCallInfo {
  name: string;
  resultLength?: number;
}

/** Agentic Loop 最多跑几轮，防止工具调用死循环 */
const MAX_TOOL_TURNS = 8;

/**
 * 传给 API 的工具定义。
 * 第 3 篇（搭建篇 2）还没有工具系统，所以这里是空数组 —— 第 4 篇往里填。
 */
const TOOLS_API_PARAMS: ToolDefinition[] = [];

/** 从 assistant message 里把纯文字抽出来，用于渲染历史 */
function extractAssistantText(msg: MessageParam): string {
  const { content } = msg;
  if (typeof content === "string") return content;
  return content
    .filter((block): block is Extract<ContentBlock, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("");
}

export function App({ model, system }: AppProps): React.ReactNode {
  const { exit } = useApp();

  // ---------- 对话数据 ----------
  const [messages, setMessages] = useState<MessageParam[]>([]);
  const [inputValue, setInputValue] = useState("");

  // ---------- UI 状态 ----------
  const [isLoading, setIsLoading] = useState(false);
  const [spinnerLabel, setSpinnerLabel] = useState("Thinking");
  const [streamingText, setStreamingText] = useState("");
  const [toolCalls, setToolCalls] = useState<ToolCallInfo[]>([]);
  const [lastUsage, setLastUsage] = useState<{ input: number; output: number } | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  // ---------- 中断控制（不触发重渲染，用 useRef） ----------
  const abortRef = useRef<AbortController | null>(null);
  const messagesRef = useRef<MessageParam[]>([]);
  messagesRef.current = messages;

  // ==========================================================
  // 流式输出：消费 streamMessage 异步生成器
  // ==========================================================
  const runStreamingTurn = useCallback(
    async (
      currentMessages: MessageParam[],
      signal?: AbortSignal,
    ): Promise<StreamResult | null> => {
      const generator = streamMessage({
        messages: currentMessages as Parameters<typeof streamMessage>[0]["messages"],
        model,
        system,
        tools: TOOLS_API_PARAMS.length > 0 ? TOOLS_API_PARAMS : undefined,
        signal,
      });

      let accumulatedText = "";

      while (true) {
        const { value, done } = await generator.next();
        if (done) return value ?? null;

        const event = value as StreamEvent;
        switch (event.type) {
          case "text":
            accumulatedText += event.text;
            // 触发重渲染 → Ink 对比差异 → 终端实时更新（打字机效果）
            setStreamingText(accumulatedText);
            break;
          case "tool_use_start":
            setToolCalls((prev) => [...prev, { name: event.name }]);
            break;
          case "error":
            setErrorText(event.error.message);
            return null;
          default:
            break;
        }
      }
    },
    [model, system],
  );

  // ==========================================================
  // 工具执行（第 4 篇实现，这里先占位保证 Agentic Loop 结构完整）
  // ==========================================================
  const executeTools = useCallback(async (blocks: ContentBlock[]): Promise<MessageParam> => {
    const toolUses = blocks.filter(
      (block): block is Extract<ContentBlock, { type: "tool_use" }> => block.type === "tool_use",
    );

    const results: ContentBlock[] = toolUses.map((block) => ({
      type: "tool_result",
      tool_use_id: block.id,
      content: "工具系统尚未实现（将在第 4 篇「设计 Tool 接口」中实现）",
      is_error: true,
    }));

    setToolCalls((prev) =>
      prev.map((call) => (call.resultLength === undefined ? { ...call, resultLength: 0 } : call)),
    );

    return { role: "user", content: results as unknown as MessageParam["content"] };
  }, []);

  // ==========================================================
  // 提交与 Agentic Loop
  // ==========================================================
  const handleSubmit = useCallback(
    async (text: string) => {
      if (!text.trim()) return;
      const trimmed = text.trim();

      // ---------- Slash commands 本地拦截 ----------
      if (trimmed === "/exit" || trimmed === "/quit") {
        exit();
        return;
      }
      if (trimmed === "/clear") {
        setMessages([]);
        messagesRef.current = [];
        setInfoMessage("Conversation cleared.");
        return;
      }
      if (trimmed === "/history") {
        setInfoMessage(`${messagesRef.current.length} messages in conversation.`);
        return;
      }

      // ---------- 重置 UI 状态 ----------
      setStreamingText("");
      setToolCalls([]);
      setErrorText(null);
      setInfoMessage(null);
      setIsLoading(true);
      setSpinnerLabel("Thinking");

      // ---------- 追加 user message ----------
      const userMsg: MessageParam = { role: "user", content: trimmed };
      let loopMessages = [...messagesRef.current, userMsg];
      setMessages(loopMessages);
      messagesRef.current = loopMessages;

      const abort = new AbortController();
      abortRef.current = abort;

      let totalIn = 0;
      let totalOut = 0;

      try {
        let turnCount = 0;

        // Agentic Loop：AI 调工具 → 执行 → 结果喂回去 → 继续
        while (turnCount < MAX_TOOL_TURNS) {
          turnCount++;
          setStreamingText("");

          const result = await runStreamingTurn(loopMessages, abort.signal);
          if (!result || abort.signal.aborted) break;

          totalIn += result.usage.input_tokens;
          totalOut += result.usage.output_tokens;

          // 追加 assistant message（只在完整拿到结果后追加，中断不会留下脏数据）
          const assistantMsg: MessageParam = {
            role: "assistant",
            // 我们的 ContentBlock 是 SDK 类型的子集，这里做一次收口转换
            content: result.assistantMessage
              .content as unknown as MessageParam["content"],
          };
          loopMessages = [...loopMessages, assistantMsg];
          setMessages(loopMessages);
          messagesRef.current = loopMessages;

          // AI 想调工具 → 执行 → 追加 tool_result → 继续循环
          if (result.stopReason === "tool_use") {
            const contentBlocks = result.assistantMessage.content;
            if (Array.isArray(contentBlocks)) {
              const toolResultMsg = await executeTools(contentBlocks);
              loopMessages = [...loopMessages, toolResultMsg];
              setMessages(loopMessages);
              messagesRef.current = loopMessages;
              setSpinnerLabel("Thinking");
              continue;
            }
          }

          break; // stop_reason 不是 tool_use → 本轮对话结束
        }

        // 中断时不更新 token 统计，避免出现 "0 in / 0 out" 的误导信息
        if (!abort.signal.aborted) {
          setLastUsage({ input: totalIn, output: totalOut });
        }
      } catch (err: unknown) {
        if (abort.signal.aborted || isAbortLike(err)) {
          setErrorText(null); // 中断不是错误，不要把 SDK 的 aborted 报错显示给用户
          setInfoMessage("Interrupted.");
        } else {
          setErrorText(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setIsLoading(false);
        abortRef.current = null;
      }
    },
    [exit, runStreamingTurn, executeTools],
  );

  // ==========================================================
  // 键盘输入
  // ==========================================================
  useInput((input, key) => {
    // Ctrl+C：中断当前请求
    if (key.ctrl && input === "c") {
      if (abortRef.current) {
        abortRef.current.abort();
        abortRef.current = null;
        setIsLoading(false);
        setStreamingText("");
        setErrorText(null);
        setInfoMessage("Interrupted.");
      }
      return;
    }

    // Ctrl+D：退出程序
    if (key.ctrl && input === "d") {
      exit();
      return;
    }

    // 正在加载时忽略普通输入
    if (isLoading) return;

    // 回车：提交消息
    if (key.return) {
      const text = inputValue;
      setInputValue("");
      void handleSubmit(text);
      return;
    }

    // 退格 / 删除
    if (key.backspace || key.delete) {
      setInputValue((prev) => prev.slice(0, -1));
      return;
    }

    // 普通字符追加到输入框
    if (input && !key.ctrl && !key.meta) {
      setInputValue((prev) => prev + input);
    }
  });

  // ==========================================================
  // 声明式渲染：哪块显示、哪块隐藏，全由状态驱动
  // ==========================================================
  return (
    <Box flexDirection="column" paddingX={1}>
      {/* 头部 */}
      <Box marginBottom={1}>
        <Text bold color="cyan">Easy Agent</Text>
        <Text dimColor> ({model ?? "default"})</Text>
      </Box>
      <Text dimColor>Type a message to start. Ctrl+C to interrupt, Ctrl+D to exit.</Text>

      {/* 对话历史 */}
      {messages.map((msg, i) => {
        if (msg.role === "user" && typeof msg.content === "string") {
          return (
            <Box key={`u${i}`} marginTop={1}>
              <Text color="green" bold>{"❯ "}</Text>
              <Text>{msg.content}</Text>
            </Box>
          );
        }
        if (msg.role === "assistant") {
          const text = extractAssistantText(msg);
          if (text) {
            return (
              <Box key={`a${i}`}>
                <Text color="magenta">{"▎ "}</Text>
                <Text>{text}</Text>
              </Box>
            );
          }
        }
        return null;
      })}

      {/* 工具调用指示器 */}
      {toolCalls.map((tc, i) => (
        <Box key={`tc${i}`} marginLeft={2}>
          {tc.resultLength !== undefined ? (
            <Text color="green">{"✓ "}{tc.name} ({tc.resultLength} chars)</Text>
          ) : (
            <Text color="yellow">{"⚡ Using tool: "}{tc.name}</Text>
          )}
        </Box>
      ))}

      {/* Spinner：等待首字时显示 */}
      {isLoading && !streamingText && <Spinner label={spinnerLabel} />}

      {/* 流式文本：打字机效果 */}
      {isLoading && streamingText && (
        <Box>
          <Text color="magenta">{"▎ "}</Text>
          <Text>{streamingText}</Text>
        </Box>
      )}

      {/* 错误 / 信息 / token 用量 */}
      {errorText && (
        <Text color="red">{"✗ "}{errorText}</Text>
      )}
      {infoMessage && <Text dimColor>{"  "}{infoMessage}</Text>}
      {lastUsage && !isLoading && (
        <Text dimColor>
          {"  tokens: "}{lastUsage.input} in / {lastUsage.output} out
        </Text>
      )}

      {/* 输入行 */}
      {!isLoading && (
        <Box marginTop={1}>
          <Text color="green" bold>{"❯ "}</Text>
          <Text>{inputValue}</Text>
          <Text dimColor>▋</Text>
        </Box>
      )}
    </Box>
  );
}

function isAbortLike(err: unknown): boolean {
  if (typeof err !== "object" || err === null) return false;
  const name = String((err as { name?: unknown }).name ?? "");
  return name === "AbortError" || name === "APIUserAbortError";
}
