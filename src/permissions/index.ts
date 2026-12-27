// 权限控制层（Allow / Ask / Deny）
// 第 8 篇「权限模型 — Allow/Ask/Deny 三级体系」实现。
// 门面：外部只从 permissions/index.js 引用，内部实现放在 permissions.ts。

export {
  buildAlwaysAllowRule,
  denyAllAsk,
  describeRisk,
  evaluatePermission,
  isPermissionMode,
  isToolCallReadOnly,
  loadPermissionSettings,
  parseRule,
  resolveSettingsPaths,
  ruleMatches,
  splitShellSegments,
  summarizeInput,
} from "./permissions.js";

export type {
  LoadSettingsOptions,
  ParsedRule,
  PermissionCheck,
  PermissionContext,
  PermissionDecision,
  PermissionMode,
  PermissionOptions,
  PermissionPromptRequest,
  PermissionResponse,
  PermissionSettings,
  PermissionTool,
} from "./permissions.js";
