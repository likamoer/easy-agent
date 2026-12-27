// ============================================================
// 搭建篇 7 · 权限模型（Allow / Ask / Deny）
// ------------------------------------------------------------
// 这一层只做两件事：
//   1. 判断一次工具调用该走 allow / ask / deny
//   2. 把"用户点了始终允许"归纳成一条 session 级规则
//
// 它不碰 UI，也不直接执行工具 —— 判断集中在这一个文件里，
// agenticLoop.ts 在 tool.call 之前问它，UI 只负责把 ask 展示出来。
//
// 默认判断顺序（deny 规则优先，避免"宽松 allow 覆盖显式禁止"）：
//   plan 模式：只放行 Read / Grep / Glob
//   命中 deny 规则      -> deny
//   工具只读 / Bash 只读 -> allow
//   命中 allow 规则      -> allow
//   auto 模式           -> allow
//   其他                -> ask
// ============================================================

import { access, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { isReadOnlyCommand } from "../tools/bashTool.js";

export type PermissionMode = "default" | "plan" | "auto";

export type PermissionDecision = "allow" | "ask" | "deny";

/** 用户面对 ask 时的三种选择：允许一次 / 拒绝 / 本次会话始终允许 */
export type PermissionResponse = "allow" | "deny" | "always";

export interface PermissionSettings {
  mode: PermissionMode;
  allow: string[];
  deny: string[];
  /** 实际读到的配置文件路径（演示 / /permissions 用） */
  sources?: string[];
  /** 配置读取/解析告警，不阻塞启动 */
  warnings?: string[];
}

/** permissions 只需要工具的这两个属性，避免反向依赖整个 Tool 模块 */
export interface PermissionTool {
  readonly name: string;
  isReadOnly(): boolean;
}

/** 一次权限判断的结果 */
export interface PermissionCheck {
  decision: PermissionDecision;
  reason: string;
  matchedRule?: string;
}

/** 需要弹确认框时交给 UI 的信息 */
export interface PermissionPromptRequest {
  toolName: string;
  input: Record<string, unknown>;
  reason: string;
  risk: string;
  argsSummary: string;
}

/**
 * 挂在 ToolContext 上的权限上下文：
 *   settings     long-term 规则（settings.json）
 *   mode         本次会话的有效模式（CLI/UI 可覆盖配置）
 *   sessionRules 用户按 a 产生的 session 级 allow 规则（可变数组，跨轮共享）
 *   ask          把 ask 交给 UI 并等用户选择
 */
export interface PermissionContext {
  mode: PermissionMode;
  settings: PermissionSettings;
  sessionRules: string[];
  ask: (request: PermissionPromptRequest) => Promise<PermissionResponse>;
  onRuleAdded?: (rule: string) => void;
}

/** query() 的权限参数，缺省 = 不启用权限闸门（兼容教学/离线脚本） */
export interface PermissionOptions {
  mode?: PermissionMode;
  settings?: PermissionSettings;
  sessionRules?: string[];
  ask?: (request: PermissionPromptRequest) => Promise<PermissionResponse>;
  onRuleAdded?: (rule: string) => void;
}

export interface LoadSettingsOptions {
  /** 演示用：覆盖用户级 settings.json 路径，避免动真实 ~/.agent */
  userSettingsPath?: string;
  /** 演示用：覆盖项目级 settings.json 路径 */
  projectSettingsPath?: string;
}

const VALID_MODES: readonly PermissionMode[] = ["default", "plan", "auto"];
const PLAN_ALLOWED_TOOLS = new Set(["Read", "Grep", "Glob"]);

export function isPermissionMode(value: unknown): value is PermissionMode {
  return typeof value === "string" && (VALID_MODES as readonly string[]).includes(value);
}

// ============================================================
// 1. 配置文件：用户级 + 项目级
// ============================================================

async function pathExists(filePath: string): Promise<boolean> {
  try {
    await access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function findProjectSettingsPath(cwd: string): Promise<string | null> {
  let dir = path.resolve(cwd);
  while (true) {
    const candidate = path.join(dir, ".agent", "settings.json");
    if (await pathExists(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** 展示用：解析当前 cwd 对应用户级 / 项目级配置文件路径 */
export async function resolveSettingsPaths(
  cwd: string,
): Promise<{ user: string; project: string | null }> {
  return {
    user: path.join(os.homedir(), ".agent", "settings.json"),
    project: await findProjectSettingsPath(cwd),
  };
}

interface SettingsFileResult {
  loaded: boolean;
  mode?: PermissionMode;
  allow: string[];
  deny: string[];
  warnings: string[];
}

function emptySettingsFile(): SettingsFileResult {
  return { loaded: false, allow: [], deny: [], warnings: [] };
}

async function readSettingsFile(filePath: string): Promise<SettingsFileResult> {
  let raw: string;
  try {
    raw = await readFile(filePath, "utf-8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return emptySettingsFile();
    return {
      loaded: false,
      allow: [],
      deny: [],
      warnings: [`Cannot read ${filePath}: ${error instanceof Error ? error.message : String(error)}`],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return {
      loaded: false,
      allow: [],
      deny: [],
      warnings: [`Invalid JSON in ${filePath}: ${error instanceof Error ? error.message : String(error)}`],
    };
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      loaded: false,
      allow: [],
      deny: [],
      warnings: [`Ignoring ${filePath}: top-level value must be an object`],
    };
  }

  const record = parsed as Record<string, unknown>;
  const warnings: string[] = [];

  let mode: PermissionMode | undefined;
  if (record["mode"] !== undefined) {
    if (isPermissionMode(record["mode"])) {
      mode = record["mode"];
    } else {
      warnings.push(`Ignoring invalid mode in ${filePath}: ${JSON.stringify(record["mode"])}`);
    }
  }

  const toStringList = (value: unknown, key: string): string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value)) {
      warnings.push(`Ignoring "${key}" in ${filePath}: expected an array of strings`);
      return [];
    }
    const result: string[] = [];
    for (const item of value) {
      if (typeof item === "string" && item.trim().length > 0) {
        result.push(item.trim());
      }
    }
    return result;
  };

  return {
    loaded: true,
    mode,
    allow: toStringList(record["allow"], "allow"),
    deny: toStringList(record["deny"], "deny"),
    warnings,
  };
}

/**
 * 读取并合并两层配置：
 *   ~/.agent/settings.json   （个人长期习惯）
 *   <project>/.agent/settings.json （从 cwd 向上找到的第一份项目级配置）
 * 项目级 mode 覆盖用户级 mode；allow/deny 取并集（用户在前，项目在后）。
 */
export async function loadPermissionSettings(
  cwd: string,
  options: LoadSettingsOptions = {},
): Promise<PermissionSettings> {
  const userPath = options.userSettingsPath ?? path.join(os.homedir(), ".agent", "settings.json");
  const projectPath =
    options.projectSettingsPath !== undefined
      ? options.projectSettingsPath
      : await findProjectSettingsPath(cwd);

  const user = await readSettingsFile(userPath);
  const project = projectPath ? await readSettingsFile(projectPath) : emptySettingsFile();

  const sources: string[] = [];
  if (user.loaded) sources.push(userPath);
  if (project.loaded && projectPath && projectPath !== userPath) sources.push(projectPath);

  return {
    mode: project.mode ?? user.mode ?? "default",
    allow: [...user.allow, ...project.allow],
    deny: [...user.deny, ...project.deny],
    sources,
    warnings: [...user.warnings, ...project.warnings],
  };
}

// ============================================================
// 2. 规则解析：Bash(git status*) / Write / Read
// ============================================================

export interface ParsedRule {
  raw: string;
  tool: string;
  pattern?: string;
}

const RULE_RE = /^([A-Za-z][A-Za-z0-9_-]*)\s*(?:\(([\s\S]*)\))?$/;

export function parseRule(raw: string): ParsedRule | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return null;
  const match = RULE_RE.exec(trimmed);
  if (!match) return null;
  const tool = match[1];
  if (tool === undefined) return null;
  const inner = match[2];
  const pattern = inner === undefined ? undefined : inner.trim();
  return {
    raw: trimmed,
    tool,
    pattern: pattern === undefined || pattern.length === 0 ? undefined : pattern,
  };
}

/** `*` 匹配任意字符（含空格/斜杠），其余按字面量匹配 */
function globToRegExp(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${escaped}$`);
}

/** 与 BashTool 相同口径：&& || | ; 拆段 */
export function splitShellSegments(command: string): string[] {
  return command
    .split(/(?:&&|\|\||[|;])/)
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0);
}

function primaryTarget(toolName: string, input: Record<string, unknown>): string {
  if (toolName === "Bash") {
    return typeof input["command"] === "string" ? input["command"] : "";
  }
  for (const key of ["file_path", "path", "pattern"]) {
    const value = input[key];
    if (typeof value === "string") return value;
  }
  try {
    return JSON.stringify(input);
  } catch {
    return "";
  }
}

function patternMatches(
  pattern: string,
  toolName: string,
  input: Record<string, unknown>,
  purpose: "allow" | "deny",
): boolean {
  const re = globToRegExp(pattern);

  if (toolName === "Bash") {
    const command = typeof input["command"] === "string" ? input["command"].trim() : "";
    if (command.length === 0) return false;
    // 整条命令命中（如规则写的就是完整命令），直接算命中
    if (re.test(command)) return true;
    const segments = splitShellSegments(command);
    if (segments.length === 0) return false;
    // deny：任意一段命中即命中；allow：每一段都要命中，避免 `git status && rm -rf`
    // 因为第一段匹配 allow 就被放行
    return purpose === "deny"
      ? segments.some((segment) => re.test(segment))
      : segments.every((segment) => re.test(segment));
  }

  return re.test(primaryTarget(toolName, input));
}

/** 单条规则是否命中这次工具调用 */
export function ruleMatches(
  rawRule: string,
  toolName: string,
  input: Record<string, unknown>,
  purpose: "allow" | "deny" = "allow",
): boolean {
  const rule = parseRule(rawRule);
  if (!rule || rule.tool !== toolName) return false;
  if (rule.pattern === undefined) return true;
  return patternMatches(rule.pattern, toolName, input, purpose);
}

function findMatch(
  rules: string[],
  toolName: string,
  input: Record<string, unknown>,
  purpose: "allow" | "deny",
): string | undefined {
  for (const rule of rules) {
    if (ruleMatches(rule, toolName, input, purpose)) return rule;
  }
  return undefined;
}

// ============================================================
// 3. 工具调用是否只读
// ============================================================

export function isToolCallReadOnly(
  tool: PermissionTool,
  input: Record<string, unknown>,
): boolean {
  if (tool.name === "Bash") {
    const command = typeof input["command"] === "string" ? input["command"] : "";
    return isReadOnlyCommand(command);
  }
  try {
    return tool.isReadOnly();
  } catch {
    return false;
  }
}

// ============================================================
// 4. 决策：allow / ask / deny
// ============================================================

export function evaluatePermission(
  tool: PermissionTool,
  input: Record<string, unknown>,
  context: Pick<PermissionContext, "mode" | "settings" | "sessionRules">,
): PermissionCheck {
  const { mode, settings, sessionRules } = context;

  if (mode === "plan") {
    if (PLAN_ALLOWED_TOOLS.has(tool.name)) {
      return { decision: "allow", reason: "plan mode: read-only research tool" };
    }
    return {
      decision: "deny",
      reason: `plan mode blocks ${tool.name} (only Read / Grep / Glob are allowed)`,
    };
  }

  const denyMatch = findMatch(settings.deny, tool.name, input, "deny");
  if (denyMatch) {
    return { decision: "deny", reason: `matched deny rule ${denyMatch}`, matchedRule: denyMatch };
  }

  if (isToolCallReadOnly(tool, input)) {
    return {
      decision: "allow",
      reason: tool.name === "Bash" ? "read-only shell command" : "read-only tool",
    };
  }

  const allowMatch = findMatch([...settings.allow, ...sessionRules], tool.name, input, "allow");
  if (allowMatch) {
    return { decision: "allow", reason: `matched allow rule ${allowMatch}`, matchedRule: allowMatch };
  }

  if (mode === "auto") {
    return { decision: "allow", reason: "auto mode" };
  }

  return { decision: "ask", reason: `${tool.name} requires confirmation` };
}

// ============================================================
// 5. 确认框信息 / session 规则归纳
// ============================================================

function oneLine(value: unknown, maxWidth = 160): string {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  const single = (text ?? "").replace(/\s+/g, " ").trim();
  return single.length > maxWidth ? `${single.slice(0, maxWidth)}…` : single;
}

export function summarizeInput(
  _toolName: string,
  input: Record<string, unknown>,
): string {
  const entries = Object.entries(input);
  if (entries.length === 0) return "(no arguments)";
  const joined = entries.map(([key, value]) => `${key}=${oneLine(value)}`).join(", ");
  return joined.length > 240 ? `${joined.slice(0, 240)}…` : joined;
}

const DANGEROUS_COMMAND_RE =
  /(?:^|\s)(rm\s+-[a-z]*[rf][a-z]*|rmdir\s+\/s|del\s+\/[a-z]*[fsq]|format\s+[a-z]:|mkfs\b|shutdown\b|reboot\b|dd\s+if=)/i;

export function describeRisk(toolName: string, input: Record<string, unknown>): string {
  if (toolName === "Read" || toolName === "Grep" || toolName === "Glob") {
    return "Low risk: read-only operation";
  }
  if (toolName === "Write") {
    return "Medium risk: creates or overwrites a workspace file";
  }
  if (toolName === "Edit") {
    return "Medium risk: modifies an existing workspace file";
  }
  if (toolName === "Bash") {
    const command = typeof input["command"] === "string" ? input["command"] : "";
    if (DANGEROUS_COMMAND_RE.test(command)) {
      return "High risk: destructive shell command detected";
    }
    if (isReadOnlyCommand(command)) {
      return "Low risk: read-only shell command";
    }
    return "Medium risk: executes a shell command";
  }
  return `Medium risk: invokes ${toolName}`;
}

/**
 * 用户选 "always allow" 时，把这次调用归纳成一条 session 级规则：
 *   Bash(npm test)   -> Bash(npm *)
 *   Bash(git status) -> Bash(git status*)
 *   Bash(a && b)     -> Bash(a && b)   （复合命令只放行这一条，不放大成 *）
 *   Write            -> Write
 */
export function buildAlwaysAllowRule(toolName: string, input: Record<string, unknown>): string {
  if (toolName !== "Bash") return toolName;

  const command = typeof input["command"] === "string" ? input["command"].trim() : "";
  if (command.length === 0) return "Bash";

  const segments = splitShellSegments(command);
  if (segments.length !== 1) return `Bash(${command})`;

  const tokens = (segments[0] ?? "").split(/\s+/).filter((token) => token.length > 0);
  const executable = tokens[0];
  if (executable === undefined) return "Bash";
  const base = path.basename(executable).replace(/\.exe$/i, "");

  if (base === "git" && tokens[1] !== undefined) {
    return `Bash(git ${tokens[1]}*)`;
  }
  if (tokens.length === 1) return `Bash(${base})`;
  return `Bash(${base} *)`;
}

// ============================================================
// 6. 默认确认：没有 UI 时保守拒绝（非交互场景） 
// ============================================================

export async function denyAllAsk(_request: PermissionPromptRequest): Promise<PermissionResponse> {
  return "deny";
}
