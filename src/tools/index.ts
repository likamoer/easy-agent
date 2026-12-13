// ============================================================
// 搭建篇 3 · 工具注册表
// ------------------------------------------------------------
// 工具多了就需要一个"工具都放在哪"的地方。循环层不该知道"有哪些工具"，
// 它只该知道两件事：发菜单（getToolsApiParams）、按名字找（findToolByName）。
// 这就是"工具层"和"循环层"的边界。
//
// 加一个工具 = 往 ALL_TOOLS 里 push 一行，循环层一个字节都不用改。
// 第六章把六件工具补齐了：读、写、改、搜内容、找文件、跑命令。
// ============================================================

import type { ToolDefinition } from "../types/message.js";
import { bashTool } from "./bashTool.js";
import { fileEditTool } from "./fileEditTool.js";
import { fileReadTool } from "./fileReadTool.js";
import { fileWriteTool } from "./fileWriteTool.js";
import { globTool } from "./globTool.js";
import { grepTool } from "./grepTool.js";
import type { Tool } from "./Tool.js";

/** 所有已实现的工具。注意：这里放的是"全部"，不管当前可不可用 */
const ALL_TOOLS: Tool[] = [
  fileReadTool,
  fileWriteTool,
  fileEditTool,
  globTool,
  grepTool,
  bashTool,
  // 后续: webFetchTool, taskTool, mcpTool, ...
];

/**
 * 当前可用的工具。
 * 就地消费 isEnabled()：不可用的工具不发给 API —— 一出现模型就会用，一用就报错。
 */
export function getAllTools(): Tool[] {
  return ALL_TOOLS.filter((tool) => tool.isEnabled());
}

/**
 * 按名字找工具。
 * 返回 Tool | undefined，那个 undefined 很重要：找不到时不能崩，要回一条错误给模型。
 */
export function findToolByName(name: string): Tool | undefined {
  return ALL_TOOLS.find((tool) => tool.name === name);
}

/**
 * 把内部的 Tool 转成 API 要的形状。
 *
 * 为什么需要转？内部的 Tool 有 call / isReadOnly / isEnabled，API 不认识；
 * API 只认 name / description / input_schema，其余字段全部丢掉。
 * 纯函数，输入一个工具，输出一个 API 参数对象。
 *
 * 返回类型用本地的 ToolDefinition（types/message.ts）而不是 SDK 的 Anthropic.Tool：
 * 两者的这三个字段完全一致，而 SDK 那边是联合类型（还包含 bash / text_editor 等），
 * 用它反而要在通信层来回 cast。
 */
export function toolToApiParam(tool: Tool): ToolDefinition {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  };
}

/** 发给 API 的"菜单" */
export function getToolsApiParams(): ToolDefinition[] {
  return getAllTools().map(toolToApiParam);
}
