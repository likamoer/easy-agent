// ============================================================
// 搭建篇 3 · 工具层的接口：Tool / ToolResult / ToolContext
// ------------------------------------------------------------
// 一个工具，本质就六样东西：
//   叫什么（name）、什么时候用（description）、怎么传参（inputSchema）、
//   干什么（call）、安不安全（isReadOnly）、能不能用（isEnabled）。
//
// Claude Code 原版的 Tool.ts 有 793 行：权限检查、并发控制、React 渲染、
// Zod 校验、搜索索引、MCP 集成…… 每一个属性背后都站着一个还没造出来的系统。
// 这里只留骨架 —— 空壳不但不干活，还会骗人（让你以为自己已经有权限检查了）。
//
// 注意这里是 interface 不是 class：工具就是对象字面量，形状对上就能用，
// 不需要 new。readonly 是给 TypeScript 的承诺：工具名写下去就不许再改，
// 名字写错了应该在编译期报错，而不是等运行时 findToolByName 找不到。
// ============================================================

import type { PermissionContext } from "../permissions/permissions.js";

/**
 * JSON Schema 里的一个参数描述。
 * 只覆盖我们实际会写的字段，不是完整规范 —— 完整规范交给 SDK 那边的类型。
 */
export interface JSONSchemaProperty {
  type: "string" | "number" | "integer" | "boolean" | "array" | "object" | "null";
  /** 写给模型看的说明。模型看不到你的代码，只能靠这句话决定怎么传参 */
  description?: string;
  /** 枚举，限制模型只能从这几个值里选 */
  enum?: string[];
  /** 数组元素类型 */
  items?: JSONSchemaProperty;
  default?: unknown;
}

/** 工具参数的整体格式：永远是一个 object */
export interface JSONSchema {
  type: "object";
  properties: Record<string, JSONSchemaProperty>;
  required?: string[];
}

/**
 * 工具执行时需要的上下文。
 *
 * cwd：模型给的路径大概率是相对的，需要一个基准目录来解析。
 *      不写 process.cwd() 而是放进参数里，是为了让"基准在哪"可以被传入 ——
 *      将来要在子目录执行、要开两个会话、要写单元测试，都靠它。
 *
 * abortSignal：第一册的中断机制。用户按 Ctrl+C 时，正在跑的工具也该知道"别跑了"。
 *      现在 Read 用不太上（读文件很快），第六章的 Bash 会非常关键。
 */
export interface ToolContext {
  cwd: string;
  abortSignal?: AbortSignal;
  /**
   * 权限上下文（第 8 篇）。
   * 不传 = 不启用权限闸门（教学/离线脚本的默认行为，保持向后兼容）；
   * App 和 query({ permission }) 会传，工具执行前先过 allow / ask / deny。
   */
  permission?: PermissionContext;
}

/**
 * 工具的执行结果。
 *
 * content 为什么是字符串、不是结构化对象？因为它会被原样塞进 tool_result
 * 发回 API。模型要的是可读文本，JSON.stringify 出来的引号和转义符只会
 * 让 token 变多、可读性变差。
 *
 * isError 为什么可选？因为绝大多数调用是成功的，成功时多一个 false 只是噪音。
 */
export interface ToolResult {
  content: string;
  isError?: boolean;
}

/** 一个工具的完整形状 */
export interface Tool {
  /** 工具名，发给 API。模型点单时写的就是它 */
  readonly name: string;
  /** 一句话描述，模型唯一的判断依据 */
  readonly description: string;
  /** 参数格式（JSON Schema），模型据此生成 input */
  readonly inputSchema: JSONSchema;
  /** 真正干活的地方。接收模型传来的参数 + 上下文，返回 ToolResult */
  call(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult>;
  /** 只读的工具可以跳过权限确认（第 8 篇接权限系统时消费） */
  isReadOnly(): boolean;
  /** 当前是否可用。不可用的工具不该出现在菜单上（比如不在 git 仓库里的 Git 工具） */
  isEnabled(): boolean;
}
