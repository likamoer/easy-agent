// ============================================================
// 搭建篇 4 · 主应用组件 App.tsx（重写）
// ------------------------------------------------------------
// 这一篇最重要的变化：App 不再自己拼消息、自己跑 while 循环。
// 循环搬进了 src/core/agenticLoop.ts，App 只剩「一个消费者」：
//
//     const loop = query({...});
//     while (true) {
//       const { value, done } = await loop.next();
//       if (done) { 收尾; break; }
//       switch (value.type) { ... }   // 七种事件，七个分支
//     }
//
// 为什么要把循环搬出去？因为它跟界面没关系。
// 搬出去之后：UI 只负责画，引擎只负责跑，两边靠事件说话。
// 坑点（讲稿 5.11 的坑点四）：App 里不许再自己拼消息。
// 消息数组的真相只有一份，在引擎的 state.messages 里；App 的 messages
// 只是渲染用的副本 —— 它由事件追加，最后被 result.messages 覆盖一次。
// ============================================================

import React, { useCallback, useRef, useState } from "react";
import { Box, Text, useApp, useInput } from "ink";

import type Anthropic from "@anthropic-ai/sdk";

import { query } from "../core/index.js";
import { getToolsApiParams } from "../tools/index.js";
import type { ContentBlock } from "../types/message.js";
import { Spinner } from "./components/Spinner.js";

type MessageParam = Anthropic.MessageParam;

interface AppProps {
  model?: string;
  system?: string;
}

interface ToolCallInfo {
  /** tool_use 的 id：一条 assistant 消息里可能有多个工具，靠它配对结果 */
  id: string;
  name: string;
  /** 有值 = 已经执行完；没值 = 还在执行 */
  resultLength?: number;
  isError?: boolean;
}

/** 传给 API 的工具菜单。注册表里有什么，模型就能调什么 */
const TOOLS_API_PARAMS = getToolsApiParams();

/** 从 assistant message 里把纯文字抽出来，用于渲染历史 */
function extractAssistantText(msg: MessageParam): string {
  const { content } = msg;
  if (typeof content === "string") return content;
  return content
    .filter((block): block is Extract<ContentBlock, { type: "text" }> => block.type === "text")
    .map((block) => block.text)
    .join("");
}

/** 把某一条工具调用标记为"已执行完" */
function markToolResult(
  calls: ToolCallInfo[],
  id: string,
  resultLength: number,
  isError?: boolean,
): ToolCallInfo[] {
  return calls.map((call) => (call.id === id ? { ...call, resultLength, isError } : call));
}

export function App({ model, system }: AppProps): React.ReactNode {
  const { exit } = useApp();

  // ---------- 对话数据（渲染副本） ----------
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

  /** 往渲染副本里追加一条消息（真相在引擎那边，这里只为了画面） */
  const appendMessage = useCallback((msg: MessageParam) => {
    messagesRef.current = [...messagesRef.current, msg];
    setMessages(messagesRef.current);
  }, []);

  // ==========================================================
  // 提交与事件消费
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
      if (trimmed === "/tools") {
        const names = TOOLS_API_PARAMS.map((tool) => tool.name).join(", ");
        setInfoMessage(`Tools: ${names || "(none)"}`);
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
      const initialMessages = [...messagesRef.current, userMsg];
      messagesRef.current = initialMessages;
      setMessages(initialMessages);

      const abort = new AbortController();
      abortRef.current = abort;

      // 流式文本在事件里是一段段来的，这里攒成完整的一句话给 UI
      let accumulated = "";

      try {
        const loop = query({
          messages: initialMessages,
          model,
          system,
          tools: TOOLS_API_PARAMS,
          signal: abort.signal,
          cwd: process.cwd(),
        });

        while (true) {
          const step = await loop.next();

          // ---------- 循环结束：只在这里干"收尾"的活 ----------
          if (step.done) {
            const result = step.value;

            // 真相只有一份：用引擎交回的消息数组覆盖渲染副本
            messagesRef.current = result.messages;
            setMessages(result.messages);

            if (result.usage.input_tokens + result.usage.output_tokens > 0) {
              setLastUsage({
                input: result.usage.input_tokens,
                output: result.usage.output_tokens,
              });
            }

            switch (result.terminationReason) {
              case "aborted":
                setInfoMessage("Interrupted.");
                break;
              case "max_turns":
                setInfoMessage(`Stopped after ${result.turnCount} turns (max turns guard).`);
                break;
              case "model_error":
                // 具体信息已经由 error 事件显示成红字了
                break;
              default:
                break;
            }

            break;
          }

          // ---------- 七种事件，七个分支 ----------
          const event = step.value;

          switch (event.type) {
            case "text":
              accumulated += event.text;
              setStreamingText(accumulated);
              break;

            case "tool_use_start":
              setToolCalls((prev) => [...prev, { id: event.id, name: event.name }]);
              setSpinnerLabel(`Running ${event.name}`);
              break;

            case "tool_use_done":
              setToolCalls((prev) =>
                markToolResult(prev, event.id, event.contentLength, event.isError),
              );
              setSpinnerLabel("Thinking");
              break;

            case "assistant_message":
              // 这一轮的话已经完整了：清掉打字机文本，追加进历史
              accumulated = "";
              setStreamingText("");
              appendMessage(event.message);
              break;

            case "tool_result_message":
              // role 是 user，里面是 tool_result 块；UI 不直接显示，但它在历史里
              appendMessage(event.message);
              break;

            case "turn_complete":
              // 一轮收尾：UI 可以更新用量、收 loading
              setSpinnerLabel("Thinking");
              break;

            case "error":
              setErrorText(event.error.message);
              break;

            default:
              break;
          }
        }
      } catch (err: unknown) {
        if (abort.signal.aborted || isAbortLike(err)) {
          setErrorText(null); // 中断不是错误
          setInfoMessage("Interrupted.");
        } else {
          setErrorText(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setIsLoading(false);
        setStreamingText("");
        abortRef.current = null;
      }
    },
    [appendMessage, exit, model, system],
  );

  // ==========================================================
  // 键盘输入
  // ==========================================================
  useInput((input, key) => {
    // Ctrl+C：中断当前请求（引擎会以 aborted 收尾，不弹红字）
    if (key.ctrl && input === "c") {
      if (abortRef.current) {
        abortRef.current.abort();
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
        <Text dimColor> · {TOOLS_API_PARAMS.length} tool(s)</Text>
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

      {/* 工具调用指示器：执行中 ⚡ / 完成 ✓ / 失败 ✗ */}
      {toolCalls.map((tc, i) => (
        <Box key={`tc${i}`} marginLeft={2}>
          {tc.resultLength === undefined ? (
            <Text color="yellow">{"⚡ Using tool: "}{tc.name}</Text>
          ) : tc.isError ? (
            <Text color="red">{"✗ "}{tc.name} (error, {tc.resultLength} chars)</Text>
          ) : (
            <Text color="green">{"✓ "}{tc.name} ({tc.resultLength} chars)</Text>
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
