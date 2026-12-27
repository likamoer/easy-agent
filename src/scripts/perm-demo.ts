// ============================================================
// 搭建篇 7 · 课堂演示脚本：权限模型 Allow / Ask / Deny
// ------------------------------------------------------------
// 这一篇讲完，学生最容易问的是：
//   「模型要 rm -rf，凭什么拦住它？」
//   「写文件每次都弹框，太烦了怎么办？」
// 这个脚本把三件事演给学生看：
//
//   ① 公开规则表：Read / Write / Bash / plan / auto 分别得到 allow / ask / deny
//   ② 两层配置合并：用户级 settings.json + 项目级 .agent/settings.json
//   ③ 真实 runTools 闸门：ask 由"模拟用户"回答，always 生成 session 规则，
//      第二次相同命令不再弹框；deny 规则直接拒绝，连 ask 都不给
//
// 全程离线、不调模型；权限判断、工具执行都是真的。
//
// 用法：
//     npm run demo:perm
//     npm run demo:perm -- --keep     # 演示结束保留临时工作区
//     npm run demo:perm -- --dump     # 结尾打印最终规则列表
//     npm run demo:perm -- --help
// ============================================================

import { access, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

import { runTools } from "../core/index.js";
import {
  buildAlwaysAllowRule,
  describeRisk,
  evaluatePermission,
  loadPermissionSettings,
  summarizeInput,
} from "../permissions/index.js";
import type {
  PermissionContext,
  PermissionDecision,
  PermissionMode,
  PermissionPromptRequest,
  PermissionResponse,
  PermissionSettings,
  PermissionTool,
} from "../permissions/index.js";
import type { ContentBlock } from "../types/message.js";
import type { ToolContext } from "../types/tool.js";

// ============================================================
// 1. 颜色与排版（与 demo:prompt 同一套）
// ============================================================

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

function paint(code: string, text: string): string {
  return useColor ? `\x1b[${code}m${text}\x1b[0m` : text;
}

const dim = (text: string): string => paint("2", text);
const bold = (text: string): string => paint("1", text);
const cyan = (text: string): string => paint("36", text);
const green = (text: string): string => paint("32", text);
const red = (text: string): string => paint("31", text);
const yellow = (text: string): string => paint("33", text);

function decisionColor(decision: PermissionDecision): string {
  if (decision === "allow") return green("allow");
  if (decision === "deny") return red("deny");
  return yellow("ask");
}

function printBanner(): void {
  process.stdout.write(`\n${bold("╭─ 搭建篇 7 · 权限模型 Allow / Ask / Deny ────────────────────╮")}\n`);
  process.stdout.write(
    `│ ${cyan("allow")} 默认放行   ${cyan("ask")} 问用户   ${cyan("deny")} 直接拒绝   ${cyan("settings.json")} 长期规则   ${cyan("session")} 本次会话\n`,
  );
  process.stdout.write(`╰──────────────────────────────────────────────────────────╯\n`);
  process.stdout.write(dim("模式：离线（不调模型；权限判断与工具执行都是真的）\n"));
}

// ============================================================
// 2. 参数
// ============================================================

interface Options {
  keep: boolean;
  dump: boolean;
}

function printHelp(): void {
  process.stdout.write(
    [
      "",
      bold("npm run demo:perm -- [选项]"),
      "",
      `  ${yellow("--keep")}        演示结束保留临时工作区（默认删除）`,
      `  ${yellow("--dump")}        结尾打印最终规则列表`,
      `  ${yellow("--help")}        查看帮助`,
      "",
      "  演示内容：规则表 → settings.json 两层合并 → runTools 真实闸门",
      "",
    ].join("\n"),
  );
}

function parseOptions(argv: string[]): Options {
  const options: Options = { keep: false, dump: false };
  for (const arg of argv) {
    if (arg === "--keep") options.keep = true;
    else if (arg === "--dump") options.dump = true;
    else if (arg === "--help" || arg === "-h") {
      printHelp();
      process.exit(0);
    }
  }
  return options;
}

// ============================================================
// 3. ① 公开规则表
// ============================================================

interface Scenario {
  tool: string;
  input: Record<string, unknown>;
  mode: PermissionMode;
  expect: PermissionDecision;
}

const PERMISSION_TOOLS: Record<string, PermissionTool> = {
  Read: { name: "Read", isReadOnly: () => true },
  Write: { name: "Write", isReadOnly: () => false },
  Edit: { name: "Edit", isReadOnly: () => false },
  Bash: { name: "Bash", isReadOnly: () => false },
  Grep: { name: "Grep", isReadOnly: () => true },
  Glob: { name: "Glob", isReadOnly: () => true },
};

const SCENARIOS: Scenario[] = [
  { tool: "Read", input: { file_path: "notes.txt" }, mode: "default", expect: "allow" },
  { tool: "Write", input: { file_path: "hello.txt", content: "hi" }, mode: "default", expect: "ask" },
  { tool: "Bash", input: { command: "git status" }, mode: "default", expect: "allow" },
  { tool: "Bash", input: { command: "npm test" }, mode: "default", expect: "allow" },
  { tool: "Bash", input: { command: "rm -rf tmp-test" }, mode: "default", expect: "deny" },
  {
    tool: "Bash",
    input: { command: "git status && rm -rf tmp-test" },
    mode: "default",
    expect: "deny",
  },
  { tool: "Write", input: { file_path: "hello.txt", content: "hi" }, mode: "plan", expect: "deny" },
  { tool: "Write", input: { file_path: "hello.txt", content: "hi" }, mode: "auto", expect: "allow" },
];

// ============================================================
// 4. 主流程
// ============================================================

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  printBanner();

  const demoRoot = await mkdtemp(path.join(os.tmpdir(), "easy-agent-perm-demo-"));
  const userSettingsPath = path.join(demoRoot, "user-settings.json");
  const projectSettingsPath = path.join(demoRoot, ".agent", "settings.json");

  await mkdir(path.join(demoRoot, ".agent"), { recursive: true });
  await mkdir(path.join(demoRoot, "tmp-test"), { recursive: true });
  await writeFile(path.join(demoRoot, "notes.txt"), "permission demo notes\n", "utf-8");
  await writeFile(path.join(demoRoot, "tmp-test", "sentinel.txt"), "must survive\n", "utf-8");

  await writeFile(
    userSettingsPath,
    JSON.stringify({ mode: "default", allow: ["Write"], deny: [] }, null, 2),
    "utf-8",
  );
  await writeFile(
    projectSettingsPath,
    JSON.stringify(
      {
        mode: "default",
        allow: ["Bash(git status*)", "Bash(npm *)"],
        deny: ["Bash(rm *)"],
      },
      null,
      2,
    ),
    "utf-8",
  );

  const settings = await loadPermissionSettings(demoRoot, {
    userSettingsPath,
    projectSettingsPath,
  });

  let failures = 0;
  const check = (condition: boolean, label: string): void => {
    if (condition) {
      process.stdout.write(`  ${green("✓")} ${label}\n`);
    } else {
      failures++;
      process.stdout.write(`  ${red("✗")} ${label}\n`);
    }
  };

  try {
    // ---------- ② 两层配置合并 ----------
    process.stdout.write(`\n${bold("① 两层配置合并（用户级 + 项目级）")}\n`);
    process.stdout.write(`  用户配置：${dim(userSettingsPath)}\n`);
    process.stdout.write(`  项目配置：${dim(projectSettingsPath)}\n`);
    process.stdout.write(`  mode = ${yellow(settings.mode)}\n`);
    process.stdout.write(`  allow = ${cyan(settings.allow.join(", "))}\n`);
    process.stdout.write(`  deny  = ${red(settings.deny.join(", "))}\n`);
    check(settings.sources?.length === 2, "两个配置文件都被读到");
    check(
      settings.allow.includes("Write") && settings.allow.some((rule) => rule === "Bash(npm *)"),
      "用户级与项目级 allow 规则取并集",
    );

    // ---------- ③ 公开规则表 ----------
    process.stdout.write(`\n${bold("② 公开规则表：同一条调用，在不同规则下得到不同答案")}\n`);
    // 这组场景故意不复用上面"用户级 allow Write"的合并结果，方便演示默认的 ask
    const ruleSettings: PermissionSettings = {
      mode: "default",
      allow: ["Bash(git status*)", "Bash(npm *)"],
      deny: ["Bash(rm *)"],
    };
    for (const scenario of SCENARIOS) {
      const tool = PERMISSION_TOOLS[scenario.tool];
      if (!tool) {
        failures++;
        process.stdout.write(`  ${red("✗")} 未知工具 ${scenario.tool}\n`);
        continue;
      }
      const result = evaluatePermission(tool, scenario.input, {
        mode: scenario.mode,
        settings: ruleSettings,
        sessionRules: [],
      });
      const label =
        scenario.tool === "Bash"
          ? `Bash(${String(scenario.input["command"])})`
          : `${scenario.tool}(${String(scenario.input["file_path"] ?? "")})`;
      const ok = result.decision === scenario.expect;
      if (!ok) failures++;
      process.stdout.write(
        `  ${ok ? green("✓") : red("✗")} [${dim(scenario.mode)}] ${label} → ${decisionColor(result.decision)}  ${dim(result.reason)}\n`,
      );
    }

    // ---------- ④ runTools 真实闸门 ----------
    process.stdout.write(`\n${bold("③ 真实 runTools 闸门：ask 由模拟用户回答，always 生成 session 规则")}\n`);

    const sessionRules: string[] = [];
    const asked: PermissionPromptRequest[] = [];
    const answers: PermissionResponse[] = ["always"];
    let askIndex = 0;

    const permission: PermissionContext = {
      mode: "default",
      settings,
      sessionRules,
      ask: async (request) => {
        asked.push(request);
        const answer = answers[askIndex++] ?? "deny";
        process.stdout.write(
          `  ? 弹确认框：${cyan(request.toolName)} ${dim(summarizeInput(request.toolName, request.input))}\n` +
            `    ${dim(request.risk)}\n` +
            `    ${dim("模拟用户选择：")}${answer}\n`,
        );
        return answer;
      },
      onRuleAdded: (rule) => {
        process.stdout.write(`  + 新增 session 规则：${yellow(rule)}\n`);
      },
    };

    const toolContext: ToolContext = { cwd: demoRoot, permission };

    const blocks: ContentBlock[] = [
      { type: "tool_use", id: "t1", name: "Read", input: { file_path: "notes.txt" } },
      {
        type: "tool_use",
        id: "t2",
        name: "Write",
        input: { file_path: "hello.txt", content: "hello from perm demo\n" },
      },
      {
        type: "tool_use",
        id: "t3",
        name: "Bash",
        input: { command: "echo hello > marker.txt" },
      },
      {
        type: "tool_use",
        id: "t4",
        name: "Bash",
        input: { command: "echo again > marker2.txt" },
      },
      {
        type: "tool_use",
        id: "t5",
        name: "Bash",
        input: { command: "rm -rf tmp-test" },
      },
    ];

    const resultMessage = await runTools(blocks, toolContext);
    const resultBlocks = resultMessage.content as unknown as Array<{
      tool_use_id?: string;
      is_error?: boolean;
      content?: string;
    }>;

    for (const block of resultBlocks) {
      const failed = Boolean(block.is_error);
      const preview = String(block.content ?? "")
        .split("\n")[0]
        ?.slice(0, 80);
      const denied = failed && preview?.startsWith("Error: Permission denied") === true;
      process.stdout.write(
        `  ${failed ? (denied ? yellow("⊘") : red("✗")) : green("✓")} ${block.tool_use_id}: ${
          denied ? yellow("denied") : failed ? red("error") : "ok"
        } ${dim(preview ?? "")}\n`,
      );
    }

    const resultById = new Map(resultBlocks.map((block) => [block.tool_use_id, block]));
    check(!resultById.get("t1")?.is_error, "t1 Read 只读：自动 allow，不弹框");
    check(!resultById.get("t2")?.is_error, "t2 Write 命中用户级 allow 规则：不弹框");
    check(
      Boolean(resultById.get("t3")?.is_error) === false,
      "t3 Bash 首次 ask → 模拟用户选 always，执行成功",
    );
    check(
      Boolean(resultById.get("t4")?.is_error) === false,
      "t4 Bash 命中 session 规则 Bash(echo *)：不弹框",
    );
    check(Boolean(resultById.get("t5")?.is_error) === true, "t5 Bash rm 命中 deny 规则：直接拒绝");
    check(asked.length === 1, `只弹了 ${asked.length} 次确认框（期望 1 次：t3）`);
    check(
      sessionRules.includes("Bash(echo *)"),
      `session 规则已生成：${sessionRules.join(", ") || "(none)"}`,
    );

    const sentinel = await access(path.join(demoRoot, "tmp-test", "sentinel.txt"))
      .then(() => true)
      .catch(() => false);
    check(sentinel, "tmp-test/sentinel.txt 仍在：deny 的 rm 没有执行");
    const marker2 = await access(path.join(demoRoot, "marker2.txt"))
      .then(() => true)
      .catch(() => false);
    check(marker2, "marker2.txt 已创建：session 规则允许了第二次 echo");

    // ---------- ⑤ Always 规则归纳示例 ----------
    process.stdout.write(`\n${bold("④ always 规则归纳（Bash 单段命令 → 命令前缀）")}\n`);
    for (const command of ["git status", "npm test", "echo hello", "a && b"]) {
      const rule = buildAlwaysAllowRule("Bash", { command });
      process.stdout.write(`  Bash(${command}) → ${yellow(rule)}\n`);
    }
    const writeRisk = describeRisk("Write", { file_path: "hello.txt" });
    process.stdout.write(`  ${dim(`风险描述示例：Write → ${writeRisk}`)}\n`);

    if (options.dump) {
      process.stdout.write(`\n${bold("⑤ 最终规则列表")}\n`);
      process.stdout.write(`  allow: ${settings.allow.join(", ") || "(none)"}\n`);
      process.stdout.write(`  deny:  ${settings.deny.join(", ") || "(none)"}\n`);
      process.stdout.write(`  session: ${sessionRules.join(", ") || "(none)"}\n`);
    }

    process.stdout.write(
      `\n${failures === 0 ? green("全部校验通过") : red(`${failures} 项校验失败`)}\n`,
    );

    if (failures > 0) process.exitCode = 1;
  } finally {
    if (options.keep) {
      process.stdout.write(`\n${dim(`已保留演示工作区：${demoRoot}`)}\n`);
    } else {
      const { rm } = await import("node:fs/promises");
      await rm(demoRoot, { recursive: true, force: true });
      process.stdout.write(`\n${dim("已清理临时工作区（加 --keep 可保留）")}\n`);
    }
    process.stdout.write(
      `\n${dim("一句话总结：allow / ask / deny 不是弹窗，而是执行工具前的一次集中决策。")}\n\n`,
    );
  }
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`\n${red(`演示失败：${message}`)}\n`);
  process.exitCode = 1;
});
