# Easy Agent

从零构建的**终端原生 Agent CLI**
**搭建篇 0 ~ 搭建篇 7** 八章内容，完成后的整合状态。

> 面向前端学员：整套技术栈就是 TypeScript + React（终端里用 `<Box>` / `<Text>`），
> 没有新语言、没有黑魔法，写法和 Web React 一致。

---

## 一、八章分别实现了什么

| 章节 | 做的事 | 对应文件 |
|---|---|---|
| **搭建篇 0**：项目初始化与工程搭建 | TypeScript + ESM 工程、tsconfig、五层架构目录骨架、CLI 入口 | `package.json`、`tsconfig.json`、`src/entrypoint/cli.ts`、各层占位 `index.ts` |
| **搭建篇 1**：打通 LLM API 通信与流式响应 | 消息类型（ContentBlock 联合类型）、API Client 单例、`AsyncGenerator` 流式封装、验证脚本 | `src/types/message.ts`、`src/services/api/client.ts`、`src/services/api/streaming.ts`、`src/scripts/stream-demo.ts` |
| **搭建篇 2**：用 React/Ink 构建终端 UI | Spinner 动画、App 主组件、打字机效果、Ctrl+C 中断、Ctrl+D 退出、slash 命令、Agentic Loop 骨架 | `src/ui/App.tsx`、`src/ui/components/Spinner.tsx`、`src/entrypoint/cli.ts` |
| **搭建篇 3**：设计 Tool 接口 | Tool 接口（name/description/inputSchema/call/isReadOnly/isEnabled）、`ToolResult` 与 `ToolContext`、FileRead 工具、工具注册表、`executeTools()` 真实分发、`tool_result` 回流 | `src/tools/Tool.ts`、`src/tools/fileReadTool.ts`、`src/tools/index.ts`、`src/types/tool.ts`、`src/ui/App.tsx`、`src/scripts/tool-demo.ts` |
| **搭建篇 4**：Agentic Loop | 把循环从 UI 里抽出来：`query()` 异步生成器（七种事件）、`LoopState` 不可变快照、四种终止原因（completed / aborted / model_error / max_turns）、`runTools()` 串行执行、`stop_reason !== "tool_use"` 的收尾判断、Ctrl+C 走 aborted 出口、`App.tsx` 退化成事件消费者 | `src/core/agenticLoop.ts`、`src/core/index.ts`、`src/ui/App.tsx`、`src/scripts/loop-demo.ts` |
| **搭建篇 5**：实现核心工具集 | 六个工具补齐：工作区边界（`resolveWorkspacePath`）、Write、Edit（唯一匹配 + 引号标准化 + diff 回执）、Grep / Glob（优先 `rg`、回退内置）、Bash（120s 超时 / 30000 字符截断 / AbortSignal / 只读白名单）；Read 补目录列表 | `src/tools/pathUtils.ts`、`fileWriteTool.ts`、`fileEditTool.ts`、`grepTool.ts`、`globTool.ts`、`bashTool.ts`、`searchUtils.ts`、`procUtils.ts`、`src/scripts/core-demo.ts` |
| **搭建篇 6**：System Prompt 动态组装 | 静态区（身份/风格/工具原则）+ 动态区（cwd/日期/OS/Git/AGENT.md/会话指令）分离；`AGENT.md` 多级加载（用户级 → 项目根 → 子目录，清 HTML 注释，单份 12000 字符上限）；`query()` 的 `system` 支持每轮重建函数；CLI `--dump-system-prompt` | `src/context/environment.ts`、`projectMemory.ts`、`systemPrompt.ts`、`index.ts`、`src/scripts/prompt-demo.ts` |
| **搭建篇 7**：权限模型 Allow / Ask / Deny | 两层配置合并（用户级 `~/.agent/settings.json` + 项目级 `.agent/settings.json`）；规则 `Read` / `Bash(git status*)` 匹配；Bash 复合命令逐段判定（deny 任意一段命中即拒，allow 需每段匹配）；`plan` / `auto` / `default` 模式；`runTools` 在 `tool.call` 前集中决策（allow 放行 / ask 弹确认框 / deny 直接拒绝）；`always` 写入 session 规则；App 输入 `y` / `n` / `a` 与 `/mode`、`/permissions`、`--permission-mode` | `src/permissions/permissions.ts`、`src/permissions/index.ts`、`src/core/agenticLoop.ts`、`src/ui/App.tsx`、`src/entrypoint/cli.ts`、`src/scripts/perm-demo.ts` |

> 现在 `src/tools/` 里有**六个真的能用的工具**：`Read` / `Write` / `Edit` / `Glob` / `Grep` / `Bash`。
> 模型第一次能"看见"文件（第 4 篇）、能自己循环（第 5 篇），到这一篇终于能**动手干活**：
> 写文件、改代码、搜仓库、跑命令。一次问答可以是"创建 hello.ts → `node hello.ts` → 汇报输出"。
> 循环也不再长在 `App.tsx` 里了：`src/core/agenticLoop.ts` 的 `query()` 负责"请求 → 攒消息 → 跑工具 → 回填 → 下一轮"，
> 用 `yield` 把每一步暴露成事件；`App.tsx` 只按事件更新界面，自己不再拼消息。
> 想换模型调用方式（真 API / 离线剧本 / 测试桩），换 `streamFn` 就行 —— 循环本身不用改。
> 加新工具也不需要碰循环层：注册进 `ALL_TOOLS`，`getToolsApiParams()` 自动送进菜单。
> 第 8 篇又给 `runTools()` 加了一道执行前的集中决策：权限判断不靠弹窗，靠 `evaluatePermission()`；
> UI 只负责承接 `ask`（`y` / `n` / `a`），`settings.json` 是长期记忆，`always` 是本次会话记忆。

---

## 二、环境要求

- **Node.js ≥ 20**（本项目在 Node 24 上验证通过）
- npm
- 一个 Anthropic 兼容的 API 密钥（官方 `sk-ant-...`，或 any 中转站 / one-api / OpenRouter 的 key）

检查版本：

```bash
node -v
npm -v
```

---

## 三、快速开始（3 步）

```bash
# 1. 装依赖
npm install

# 2. 配置密钥
copy .env.example .env      # macOS / Linux: cp .env.example .env
# 然后编辑 .env，把 ANTHROPIC_AUTH_TOKEN 填成你的 key

# 3. 先验证通信层（第 2 篇的验收点）
npm run demo
```

`npm run demo` 会往终端逐字打印一句回答，最后一行是 token 用量。
看到文字一个一个蹦出来，说明第 2 篇的管道通了。

然后启动真正的终端 UI：

```bash
npm run dev
```

---

## 四、命令清单

| 命令 | 作用 | 对应章节 |
|---|---|---|
| `npm run dev` | tsx 直接跑 TypeScript（开发用，改代码立即生效） | 第 0 章 |
| `npm run build` | `tsc` 编译到 `dist/` | 第 0 章 |
| `npm start` | 运行编译产物 `dist/entrypoint/cli.js` | 第 0 章 |
| `npm run demo` | 不启动 UI，单独验证流式通信 | 第 2 篇 |
| `npm run demo:tool` | 不启动 UI，把「一次工具调用」的全过程摊开打印（课堂演示用） | 第 4 篇 |
| `npm run demo:loop` | 不启动 UI，把 `query()` 吐出的**每一种事件**逐条打印（课堂演示用） | 第 5 篇 |
| `npm run demo:core` | 不启动 UI，演示六件工具的闭环：Write 建文件 → Bash 运行 → 独立验证落盘（课堂演示用） | 第 6 篇 |
| `npm run demo:prompt` | 不启动 UI，演示 System Prompt 动态组装：静态区 / 动态环境 / AGENT.md 多级加载 / 每轮重建（课堂演示用） | 第 7 篇 |
| `npm run demo:perm` | 不启动 UI、不调模型，演示权限模型：两层配置合并 / 规则表 / 真实 `runTools` 闸门 / session 规则（课堂演示用） | 第 8 篇 |
| `npm run style-demo` | Ink 样式速查 demo（加 `-- --all` 一次性打印全部） | 第 2 篇 |
| `npm run typecheck` | 只做类型检查，不产出文件 | 全部 |

全局安装成 `agent` 命令（可选，第 0 章提到）：

```bash
npm link
agent --version
```

---

## 五、交互说明

| 操作 | 效果 |
|---|---|
| 输入文字 + `Enter` | 发送消息，AI 流式回复（打字机效果） |
| `Ctrl + C` | **中断**当前请求（空闲时不退出） |
| `Ctrl + D` | 退出程序 |
| `/clear` | 清空会话历史 |
| `/history` | 查看当前会话消息条数（验证上下文是否在累积） |
| `/tools` | 列出当前注册给模型的工具（验证 `getToolsApiParams()`） |
| `/mode`、`/mode default\|plan\|auto` | 查看或切换权限模式（`plan` 只允许 Read / Grep / Glob；`auto` 自动放行但显式 deny 仍优先） |
| `/permissions` | 打印当前 mode、settings 来源、allow / deny 规则与 session 规则 |
| `/exit`、`/quit` | 退出 |

启动参数：

```bash
agent --model claude-sonnet-4-20250514      # 临时指定模型
agent --dump-system-prompt                  # 打印当前组装好的 System Prompt 并退出
agent --permission-mode default             # 启动时的权限模式：default / plan / auto
agent --version                             # 快路径，不加载 React/Ink
agent --help
```

---

## 六、目录结构（五层架构对照）

```text
src/
├── entrypoint/
│   └── cli.ts            # 交互层入口：参数解析 + 动态加载 Ink + 启动 App
├── ui/
│   ├── App.tsx           # 交互层核心：输入、流式渲染、slash 命令、消费 query() 的事件
│   └── components/
│       └── Spinner.tsx   # loading 动画
├── tools/
│   ├── Tool.ts           # 工具层：Tool 接口 + ToolResult + ToolContext + JSONSchema
│   ├── pathUtils.ts      # 工具层：~ 展开 + 工作区边界校验（所有文件工具的前置条件）
│   ├── fileReadTool.ts   # 工具层：Read（行号 + offset/limit + 目录列表）
│   ├── fileWriteTool.ts  # 工具层：Write（自动建父目录，Created / Updated 回执）
│   ├── fileEditTool.ts   # 工具层：Edit（唯一匹配 + 引号标准化 + diff 回执）
│   ├── grepTool.ts       # 工具层：Grep（rg → 系统 grep → 内置回退）
│   ├── globTool.ts       # 工具层：Glob（rg --files → 内置回退）
│   ├── bashTool.ts       # 工具层：Bash（超时 / 截断 / AbortSignal / 只读白名单）
│   ├── searchUtils.ts    # 工具层：内置搜索共用的遍历与 glob 匹配
│   ├── procUtils.ts      # 工具层：spawn 薄封装（收输出、超时、杀进程树）
│   └── index.ts          # 工具层：注册表 ALL_TOOLS + getToolsApiParams
├── core/
│   ├── agenticLoop.ts    # 核心循环层：query() 的七种事件 + runTools()（第 5 篇）
│   └── index.ts          # 编排层门面（第 9 篇在这里加 queryEngine.ts）
├── services/api/
│   ├── client.ts         # 通信层：SDK 单例 + 环境变量
│   ├── streaming.ts      # 通信层：AsyncGenerator 流式封装
│   └── types.ts          # 通信层参数类型
├── types/
│   ├── message.ts        # ContentBlock / StreamEvent / StreamResult
│   └── tool.ts           # 工具层类型门面（只做重导出，避免循环依赖）
├── permissions/
│   ├── permissions.ts    # 权限控制：settings 合并 + evaluatePermission + session 规则
│   └── index.ts          # 权限控制门面
├── context/
│   ├── environment.ts    # 环境快照：cwd / 日期 / OS / Shell / Git 状态
│   ├── projectMemory.ts  # AGENT.md 多级加载 + HTML 注释清理
│   ├── systemPrompt.ts   # 静态区 + 动态区组装
│   └── index.ts          # 上下文层门面
├── session/              # 会话持久化（第 10 篇）
└── scripts/
    ├── stream-demo.ts      # 第 2 篇验证脚本
    ├── ink-style-demo.tsx  # 第 2 篇：Ink 样式速查 demo
    ├── tool-demo.ts        # 第 4 篇：工具调用全过程演示（课堂用）
    ├── loop-demo.ts        # 第 5 篇：循环事件流演示（课堂用）
    ├── core-demo.ts        # 第 6 篇：六件工具闭环演示（课堂用）
    ├── prompt-demo.ts      # 第 7 篇：System Prompt 动态组装演示（课堂用）
    └── perm-demo.ts        # 第 8 篇：权限模型演示（课堂用，离线）
```

| 目录 | 对应 Claude Code 架构层 |
|---|---|
| `entrypoint/` + `ui/` | 交互层 |
| `core/queryEngine.ts` | 编排层 |
| `core/agenticLoop.ts` | 核心循环层 |
| `tools/` | 工具层 |
| `services/api/` | 通信层 |

> `core/index.ts` 是门面：外层只从 `../core/index.js` 拿 `query` / `runTools` 和类型，
> 不直接引用 `agenticLoop.ts` —— 第 9 篇加 `queryEngine.ts` 时，调用方不用改 import。

---

## 七、给学员的逐章实践路线

本仓库是**八章完成后的整合状态**。如果按教程一章一章跟着敲，建议每完成一章提交一次，
方便回看每一步改了什么（也方便出错时 diff）：

```bash
git init
git add -A && git commit -m "ch0: 工程骨架"
# 跟着第 2 篇做完通信层
git add -A && git commit -m "ch1: 打通流式通信"
# 跟着第 3 篇做完 UI
git add -A && git commit -m "ch2: Ink 终端 UI"
# 跟着第 4 篇做完工具系统
git add -A && git commit -m "ch3: Tool 系统 + Read 工具"
# 跟着第 5 篇把循环抽到 core/
git add -A && git commit -m "ch4: Agentic Loop + 事件流"
# 跟着第 6 篇补齐六个工具
git add -A && git commit -m "ch5: 核心工具集（Write/Edit/Grep/Glob/Bash）"
# 跟着第 7 篇做 System Prompt 动态组装
git add -A && git commit -m "ch6: System Prompt 动态组装 + AGENT.md"
# 跟着第 8 篇做权限模型
git add -A && git commit -m "ch7: 权限模型 Allow/Ask/Deny + settings.json"
```

每章的验收标准：

| 章节 | 验收 |
|---|---|
| 搭建篇 0 | `npm run build` 无报错；`node dist/entrypoint/cli.js --version` 输出版本号；`npm run dev` 能启动 |
| 搭建篇 1 | `npm run demo` 逐字打印回答，并打印 `Tokens: x in / y out` |
| 搭建篇 2 | `npm run dev` 出现输入框；输入消息后有一行 spinner，然后逐字出字；`/history` 数字随对话增长；`Ctrl+C` 中途打断显示 `Interrupted.` |
| 搭建篇 3 | `npm run demo:tool` 能看到「菜单 → tool_use → tool_result → 下一轮回答」完整链路；`npm run demo:tool -- --fake` 不联网也能演示；问"这个项目用了什么依赖"时，界面出现 `⚡ Using tool: Read` 然后 `✓ Read (N chars)`；`/tools` 能列出 `Read` |
| 搭建篇 4 | `npm run demo:loop -- --fake` 能看到七种事件按顺序出现、`terminationReason: completed`、`messages` 条数为 6；`--max-turns 2` 走到 `max_turns` 出口且不报红；`npm run dev` 里问同一句话，工具行和最终答案都和上一篇一样（说明抽离没有改变行为）；生成过程中按 `Ctrl+C` 一秒内回到输入框、提示是灰字 `Interrupted.`，紧接着还能继续提问 |
| 搭建篇 5 | `npm run demo:core -- --fake` 能看到菜单里六个工具、两轮内走完「Write 建 hello.ts → Bash 运行 → 输出 Hello World」，结尾"独立验证"区确认磁盘上真有这个文件且 `node hello.ts` 能跑；`/tools` 列出 6 个工具；问"把 package.json 里的版本号改成 0.2.0"能走 Edit（改动前先 Read）、问"项目里哪些文件用了 tool_use"能走 Grep |
| 搭建篇 6 | `agent --dump-system-prompt` 能同时看到静态区、动态区（cwd / 日期 / OS / Git）和两份标签；在项目根放一个 `AGENT.md` 后再 dump，能看到 `# Source:` 和内容；`npm run demo:prompt -- --fake` 能看到改 `AGENT.md` 后静态区不变、动态区更新、发给模型的 system 里出现新规则；直接问模型"你现在在哪个目录工作？今天的日期是什么？"能不调工具答出来 |
| 搭建篇 7 | `npm run demo:perm` 全程离线跑通并全部校验通过：两层配置合并、8 条规则表、真实 `runTools` 闸门只弹 1 次确认框、`deny` 的 `rm` 没有执行、session 规则 `Bash(echo *)` 放行第二次 echo；`npm run dev` 里让模型写文件能看到确认框，按 `y` / `n` / `a` 分别生效，`/mode plan` 拒绝写文件、`/permissions` 能看到规则 |

---

## 八、常见坑（都是教程里踩过的）

1. **`.env` 不生效**：Node 不会自动读 `.env`。本项目在 `cli.ts` 和 `stream-demo.ts` 的第一行都写了
   `import "dotenv/config"`，且 `.env` 必须放在**项目根目录**（和 `package.json` 同层）。
2. **`NodeNext` 下 import 必须写 `.js` 后缀**：源文件是 `.ts`，但 import 要写 `./xxx.js`，
   否则 `tsc` 报错。这是 Node ESM 的规则，不是笔误。
3. **Ink 的两条硬规矩**：文字必须包在 `<Text>` 里；`<Text>` 里不能放 `<Box>`。
4. **`Ctrl+C` 只中断，不退出**：这是有意设计的（加载中按 = abort 请求，空闲时按无效）。
   要退出请按 `Ctrl+D` 或输入 `/exit`。
5. **`tokens: 0 in / 0 out`**：部分中转站不返回 usage，属正常现象；官方 API 会正常统计。
6. **没有密钥时的报错**：启动会直接提示「缺少 API 密钥：没有读到 ANTHROPIC_AUTH_TOKEN」，
   按提示补 `.env` 即可，不会等到你输完消息才炸。
7. **写了工具但模型不认识**：新工具必须在 `src/tools/index.ts` 的 `ALL_TOOLS` 里注册。
   忘了注册时模型会尝试调用，然后收到 `Error: Unknown tool "xxx"` —— 这是**预期行为**（错误是反馈回路），
   但看到这条错误就该回头检查注册表。
8. **`tool_result` 的 `role` 是 `user`**：这不是 bug。API 里只有 `user` / `assistant` 两种角色，
   工具结果作为"用户方提供的输入"回传；同一批工具结果必须装进**同一条** `user` 消息，
   且每个 `tool_result` 的 `tool_use_id` 必须对应上一轮 assistant 里的 `tool_use.id`。
9. **`Read` 读大文件**：整份塞进上下文既贵又容易挤爆窗口。用 `offset`（从 1 开始）+ `limit`
   分段读；工具在结果末尾会提示"还有更多行，用 offset 继续"。
10. **"一轮"不等于"一次工具调用"**：一轮 = **一次模型请求**。模型可以在一轮里一口气请求三个工具
    （一条 assistant 消息里三个 `tool_use`），`runTools()` 串行跑完，全部结果装进**一条** `user` 消息，
    然后才发下一次请求。日志里 `turn=1` 但工具跑了三次，是正常的。
11. **收尾别写 `stop_reason === "end_turn"`**：触发长度上限时 `stop_reason` 是 `max_tokens`，
    用 `=== "end_turn"` 判断会让循环误以为"还没完"、继续拿旧消息发请求，看起来就像卡死。
    正确写法是 `stop_reason !== "tool_use"` —— 除了"还要调工具"，其余都该收尾。
12. **三种"结束"别混成一个错误**：`completed`（正常答完）、`max_turns`（轮数护栏）、`model_error`（上游/解析出错）
    是三种不同的出口，`aborted`（用户 Ctrl+C）更不是错误。只有 `model_error` 该显示红字；
    `aborted` 显示灰字 `Interrupted.`，`max_turns` 显示灰字提示 —— 混成一个 error 会让"学生按了 Ctrl+C
    却看到报错"，也会让"护栏触发"看起来像 bug。
13. **UI 不许自己拼消息**：`messages` 的真相在 `loop` 返回的 `result.messages` 里，UI 里那份只是渲染副本。
    事件（`assistant_message` / `tool_result_message`）负责"边跑边显示"，`done` 时用 `result.messages` 覆盖。
    一旦 UI 自己往数组里 push 消息，两边就会漂移，出现过"显示 4 条、实际 5 条"的上下文错乱。
14. **`Error: Path escapes workspace` 不是 bug**：所有文件工具都先过 `resolveWorkspacePath()`，
    `../` 和指向工作区外的绝对路径都会被拒。这层边界是后面权限系统的地基 ——
    想操作工作区外的文件，先把它挪进来，或者把 cwd 换到那个目录再启动。
15. **`Edit` 要求 `old_string` 唯一匹配**：0 次和多次都会报错。报错信息在教你"先 Read 一次、
    按原样复制（含缩进和换行）"。弯引号（`“”`）和 CRLF 有标准化兜底，但缩进、空行必须和文件一致；
    一次只改一处，改多处就调多次。
16. **Bash 的截断是"有标记的"**：输出超过 30000 字符时，结尾会有一行
    `[output truncated: showing first 30000 of N characters]` —— 看到它就别把当前输出当完整结果下结论，
    缩小命令范围（`| head`、`--max-count`）或分段跑。命令默认 120 秒超时，会被杀掉并明确告知；
    确实要跑更久就传 `timeout_ms`，别把 dev server 当前台命令跑。
17. **Grep / Glob 的引擎会变**：优先用 `ripgrep`（最快），没有就回退系统 `grep`，两者都没有
    （典型是 Windows 默认环境）就用内置的遍历实现，结果头部会标 `[builtin]`。
    内置实现会跳过 `node_modules` / `.git` 等目录、单文件上限 2MB、最多 200 条结果 ——
    这是"没有外部依赖也能用"的兜底，不是能力缺失。
18. **静态内容和动态内容别混着写**：身份、风格、工具原则放静态区；cwd、日期、Git 状态、
    `AGENT.md` 放动态区。静态区在前、跨轮不变，prefix cache 才能命中；把日期写进静态区，
    等于每轮都让缓存作废。
19. **`system` 传函数才会每轮重建**：`query()` 的 `system` 可以是字符串（固定）或函数
    （每轮请求前 `await` 一次）。如果启动时先拼好一个字符串再传进去，改了 `AGENT.md`
    也不会生效，必须重启进程 —— `--dump-system-prompt` 每次都是现场组装，所以能看出差别。
20. **`AGENT.md` 是逐级叠加的**：`~/.agent/AGENT.md` → 项目根 → 当前目录链路，越近越具体；
    加载时清掉 HTML 注释、单份超过 12000 字符会截断并标记。忘了这件事最容易出现
    "我在根目录写了规则，结果子目录里还有一份更具体的规则把它盖住了"。Git 信息是尽力而为：
    不是仓库 / 没装 git 时只会显示一行提示，不会让启动失败。
21. **权限判断顺序不能反**：`plan` → `deny` 规则 → 只读默认 → `allow` 规则 → `auto` → `ask`。
    把 allow 放在 deny 前面，宽松规则会把显式禁止放过去；`auto` 模式也仍然受 `deny` 约束。
22. **Bash 必须按动作拆段**：`Bash(git status && rm -rf tmp-test)` 会被 `&&` 拆成两段，
    deny 任意一段命中就拒绝，allow 要求每一段都匹配。只看第一段是最容易被学生问倒的漏洞。
23. **session 规则不等于长期配置**：`always` 只在当前进程里生效，不写盘；长期规则写
    `~/.agent/settings.json` 或项目 `.agent/settings.json`。`buildAlwaysAllowRule` 对单段命令
    归纳成前缀（`npm test` → `Bash(npm *)`），复合命令保持精确整条，不放大通配符。

---

## 九、Ink 样式速查 demo

讲「Ink 怎么写样式」这一节时，直接开这个脚本，不用翻文档：

```bash
npm run style-demo            # 交互版：1~5 切页、←/→ 翻页、q 退出
npm run style-demo -- --all   # 一次性打印全部（截图 / 贴讲义用）
```

五个分页就是讲课时按顺序过的五件事：

| 分页 | 讲什么 |
|---|---|
| ① Text | `bold` / `dimColor` / `italic` / `underline` / `strikethrough` / `inverse`，以及随意叠加 |
| ② 颜色 | 16 个 chalk 颜色名、`backgroundColor` + `color` 组合、`#ff8c00` 这种十六进制 |
| ③ 边框 | 8 种内置 `borderStyle`（single / double / round / bold / singleDouble / doubleSingle / classic / arrow）+ `borderColor` |
| ④ 布局 | `flexDirection` / `gap` / `justifyContent="space-between"` / `padding`，都是 Yoga 的 Flexbox |
| ⑤ 本项目 | `App.tsx` 里每一处样式为什么这么写（❯ 前缀、▎ 竖条、dimColor 的提示行） |

一句话讲透：

> Ink 的样式 = **CSS Flexbox 的子集**（`<Box>` 的 props）+ **ANSI 文字效果**（`<Text>` 的 props）。
> 没有 class，没有 style 对象，没有 CSS 文件。

补充两点，被学员问到正好用得上：

- `borderStyle` 也可以传自定义对象（`{topLeft, top, topRight, ...}`），内置的 8 种只是 cli-boxes 的预设。
- `renderToString(<App />)` 不写 stdout、不需要 TTY，可以把界面转成字符串做快照测试 —— `npm run style-demo -- --all` 走的就是这条路（非 TTY 时自动降级成静态输出）。

---

## 十、课堂演示：一次工具调用的全过程

`npm run demo:tool` 是给**上台演示**准备的。它不启动 Ink 界面，而是把一次工具调用拆成
四个可讲的部分逐段打印：菜单 → 模型开口 → `tool_use` → `tool_result` → 下一轮回答。

```bash
npm run demo:tool                                # 真实调用模型（需要 .env 里的 key）
npm run demo:tool -- --ask "src/tools 里有哪些文件？"   # 换个问题
npm run demo:tool -- --fake                      # 离线版：不联网，模型换成写死的剧本
npm run demo:tool -- --dump                      # 结尾打印 messages 的原始 JSON（贴 PPT 用）
```

屏幕上你会依次看到：

| 段落 | 讲什么 |
|---|---|
| ① tool 菜单 | `getToolsApiParams()` 到底把什么发给了 API：name、description、`input_schema`（`*` 是必填） |
| ② 用户提问 | 这一轮的问题 |
| 每一轮 | `[assistant]` 模型的话 → `[tool_use ] Read {"file_path":...}` → `[tool_result] ✓ ok · N 字符 · M ms` + 前 6 行预览 |
| ③ 收尾 | 消息条数、token 用量，以及**消息数组的形状**（`user → assistant(text+tool_use) → user(tool_result) → assistant(text)`） |

三个可以直接说给同学的结论：

1. 模型**没有读文件的能力**，它只会输出「请用 `Read` 读 `package.json`」这种结构化请求；
2. 文件是这个进程读出来、塞回对话里的 —— 所以 `ToolResult.content` 是字符串；
3. `--fake` 模式下第一个工具调用故意把 `package.json` 拼成 `packge.json`，
   你能看到模型**拿到错误、改对文件名、再试一次** —— 错误不是异常，是反馈回路。

> `--fake` 是给"教室网络不稳 / 还没配 key"准备的：模型那侧是剧本，工具那侧仍是真实的
> `fileReadTool`（真的去读磁盘），所以除了"模型在想什么"之外，其余全是真的。

---

## 十一、课堂演示：看见循环的每一次「呼吸」

`npm run demo:loop` 是第 5 篇的演示脚本。它把 `query()` 吐出的**七种事件**逐条打印出来，
用来回答学生最容易卡住的那个问题：「Agentic Loop 到底在循环什么？」

> 上台用的**逐字稿**可以照脚本自己的输出顺序念：时间轴、每段要说的话、屏幕动作、
> 三个高光、学生提问应答、5 分钟精简版和翻车预案，都在 `npm run demo:loop -- --fake` 的屏幕上。

```bash
npm run demo:loop                                   # 真实调用模型（需要 .env 里的 key）
npm run demo:loop -- --fake                         # 离线版：模型换剧本，循环/工具/事件全是真的
npm run demo:loop -- --ask "先读 README.md 再总结项目" --max-turns 2
npm run demo:loop -- --dump                         # 结尾打印最终 messages 的 JSON
```

屏幕上会依次出现：

| 段落 | 讲什么 |
|---|---|
| ① 事件图例 | `text` / `tool_use_start` / `tool_use_done` / `turn_complete` / `assistant_message` / `tool_result_message` / `error`，以及它们分成的三类：流、过程节点、消息 |
| ② 每一轮 | `── 第 N 轮 ──` 分隔线 → `[text  ]` 模型的话逐字流式 → `[event ] tool_use_start Read toolu_xxx` → `[event ] assistant_message ...` → `[event ] tool_use_done Read ✓ N 字符 · M ms` → `[event ] tool_result_message ...` |
| ③ 收尾 | `[result] terminationReason / turnCount / messages / usage`，外加**事件序列**一行和**最终消息数组**（每条 role + 内容摘要） |

三个可以直接说给同学的结论：

1. **一次问答 = 2 次请求、4 条消息**：`user → assistant(text+tool_use) → user(tool_result) → assistant(text)`。
   循环的每一轮只做"发一次请求、收一条消息"；
2. **`text` 是流、`assistant_message` 是界碑**：前者是打字机效果的来源，后者才是"这一轮说完了，可以追加进 messages"；
3. **Ctrl+C 走的是 `aborted` 出口**：`[result] terminationReason: aborted`，不是 `error`。
   `--max-turns 2` 则能看到 `max_turns` 出口 —— 两个护栏都只是"停下来"，不是"坏掉了"。

> `--fake` 模式下模型那侧是剧本（故意先读 `packge.json` 再读对），但 `query()`、`runTools()`、
> `fileReadTool` 全都是真的在跑 —— 事件流、消息数组、终止原因，一条都不是演的。

---

## 十二、课堂演示：六件工具的闭环

`npm run demo:core` 是第 6 篇的演示脚本。前三篇分别讲"能看见"（Read）、"会循环"（query）、
这一篇讲"能干活"：让模型自己**创建文件 → 运行 → 拿真实输出回话**。

学生最常问的是那句：「它真的写文件了吗？还是只是说它写了？」
这个脚本的答案是：最后一段"独立验证"**不经过模型**，直接读磁盘、直接跑 `node hello.ts`。

```bash
npm run demo:core                                  # 真实调用模型（需要 .env 里的 key）
npm run demo:core -- --fake                        # 离线版：模型换剧本，Write/Bash 真的执行
npm run demo:core -- --keep                        # 演示完保留 hello.ts（默认删掉）
npm run demo:core -- --dump                        # 结尾打印最终 messages 的 JSON
```

屏幕上会依次出现：

| 段落 | 讲什么 |
|---|---|
| ① 发给 API 的菜单 | 六个工具的 name / description 首句 / 参数（`*` 是必填）——模型就是靠这份菜单决定用哪个 |
| ② 清场 | 先删旧的 `hello.ts`，保证这次是"创建"不是"更新" |
| ③ 每一轮 | `── 第 N 轮 ──` → `[assistant]` 模型的话 → `[tool] Write {...}` → `[result] ✓ Write 136 字符 · 1 ms` + `Created file: ...` → 下一轮 `[tool] Bash {"command":"node hello.ts"}` → `[result] ✓ Bash 13 字符` + `Hello, World!` |
| ④ 循环收尾 | `terminationReason: completed` / `turns` / `messages` / `usage` —— 和上一篇同一个出口 |
| ⑤ 独立验证 | 读磁盘确认文件存在 + 直接执行 `node hello.ts`，把真实输出打出来 |
| ⑥ 消息数组 | `user → assistant(tool_use Write) → user(tool_result) → assistant(tool_use Bash) → user(tool_result) → assistant(text)` |

三个可以直接说给同学的结论：

1. **`description` 就是模型的全部说明书**：它没有"看代码"的能力，只有这六个字符串和参数 schema。
   所以工具写得好不好，一半在 description；
2. **`tool_result` 里是真实执行结果**，不是模型编的：`Created file:` 来自 `writeFile`，
   `Hello, World!` 来自子进程的 stdout；
3. **"能干活"和"能删库"是同一个能力**：Bash 是唯一能 `rm -rf` 的工具，所以它带着四道护栏
   （超时 / 截断 / AbortSignal / 只读白名单）—— 这也是第 8 篇权限系统要接的地方。

> `--fake` 模式下模型那侧是剧本，但 `Write` 真的写文件、`Bash` 真的起子进程。
> 所以教室里没网也能演"它真的干活了"，而且每次输出都稳定。

---

## 十三、课堂演示：System Prompt 动态组装

`npm run demo:prompt` 是第 7 篇的演示脚本。它回答学生最容易卡住的两个问题：
「System Prompt 不就是一段写死的文字吗？」「改了 `AGENT.md` 为什么要重启？」

```bash
npm run demo:prompt                                # 真实调用模型（需要 .env 里的 key）
npm run demo:prompt -- --fake                      # 离线版：模型换剧本，Prompt 组装是真的
npm run demo:prompt -- --keep                      # 演示完保留临时 AGENT.md 工作区
npm run demo:prompt -- --dump                      # 结尾打印最终 system prompt
npm run demo:prompt -- --ask "你现在在哪个目录？"     # 换个问题
```

屏幕上会依次出现：

| 段落 | 讲什么 |
|---|---|
| ① 静态区 | 身份、风格、工具原则，21 行 / 552 字符 —— 跨会话、跨项目都不变 |
| ② 动态区 | 真实项目的 Workspace / 日期 / OS / Shell / Git 分支 / 最近提交 / 改动状态 |
| ③ AGENT.md 多级加载 | 演示工作区（临时目录）里根部 + `src/` 两份 `AGENT.md`，`[project]` → `[subdirectory]` 顺序、清掉 HTML 注释、两份 `# Source:` |
| ④ 每轮重建 | 往根 `AGENT.md` 追加一条规则，不重启重新组装：静态区 ✓ 没变、动态区 ✓ 已更新、prompt 长度变长 |
| ⑤ 问模型 | 不传任何工具，模型只靠 system 回答"在哪个目录 / 今天几号 / 约定要求什么" |
| ⑥ 校验 | 组装函数每轮被调用一次；API 层收到的 system 里确实含新增规则；terminationReason=completed |

三个可以直接说给同学的结论：

1. **Prompt 不是死文字，是每轮现装的上下文**：静态区放前面（稳定前缀、可缓存），
   日期 / Git / `AGENT.md` 放后面（每轮重建）；
2. **项目约定是文件，不是代码**：`AGENT.md` 里写"先给结论再给细节"，
   模型下一轮就会照做；改文件不用重启、不用改一行代码；
3. **`system` 传函数**（`system: () => buildSystemPrompt(...)`）是"每轮重建"的开关；
   传字符串只会算一次。

> `--fake` 模式下模型那侧是剧本，但 `collectEnvironment` / `loadProjectMemories` /
> `buildSystemPrompt` 全都是真的在跑 —— 目录、日期、两份 `AGENT.md`、注释清理、每轮重建都是真的。

---

## 十四、课堂演示：权限模型（Allow / Ask / Deny）

`npm run demo:perm` 是第 8 篇的演示脚本。它全程**不调模型**（离线、确定性），但权限判断和
工具执行都是真的：回答学生最容易卡住的问题——「权限系统不就是弹个窗吗？」

```bash
npm run demo:perm            # 全程离线，跑完自动清理临时工作区
npm run demo:perm -- --keep  # 保留演示工作区，结尾打印路径
```

上台用的**逐字稿**见 [`docs/demo-perm-逐字稿.md`](docs/demo-perm-逐字稿.md)（10 分钟标准版 + 5 分钟精简版）。

屏幕上会依次出现：

| 段落 | 讲什么 |
|---|---|
| ① 两层配置合并 | 用户级 `~/.agent/settings.json`（demo 指到临时目录）+ 项目级 `.agent/settings.json`；项目 mode 覆盖用户级，allow / deny 取并集 |
| ② 公开规则表 | 8 条调用逐条给决策：只读放行、写文件 ask、`Bash(npm *)` allow、`Bash(rm *)` deny、复合命令 `git status && rm -rf` 被 deny、`plan` 拒写、`auto` 放行 |
| ③ 真实 `runTools` 闸门 | 5 个工具块：只读自动放行、Write 命中用户 allow、Bash 首次 ask 选 `always` 生成 session 规则、第二次 echo 不再弹框、`rm -rf` 命中 deny 不弹框直接拒绝 |
| ④ `always` 规则归纳 | `git status` → `Bash(git status*)`、`npm test` → `Bash(npm *)`、`a && b` 保持 `Bash(a && b)` 不放大 |
| ⑤ 校验 | 只弹 1 次确认框、session 规则 `Bash(echo *)`、sentinel 仍在（rm 没执行）、marker2 已创建（第二次 echo 真执行） |

三个可以直接说给同学的结论：

1. **权限不是弹窗，是执行前的一次集中决策**：`agenticLoop` 在 `tool.call` 之前调用
   `evaluatePermission()`，UI 只承接 `ask`，不做权限判断；
2. **显式 deny 最优先**：`plan` → deny 规则 → 只读默认 → allow 规则 → `auto` → `ask`，
   否则宽松规则会把禁止命令放过去；
3. **Bash 按动作语义判断**：复合命令逐段拆开，`rm -rf` 藏在前面的只读命令后面也拦得住。

---

## 十五、下一篇做什么

第 9 篇「QueryEngine」：`core/queryEngine.ts` 在循环之上加会话、权限、上下文管理；
第 10 篇「会话持久化」：把 messages 存下来，下次接着聊。

循环层（`core/agenticLoop.ts`）在这些章节里**只做向上扩展**：权限判断是第 8 篇新加的
执行前闸门，新工具仍然注册进 `ALL_TOOLS`、自动进菜单、按名字分发。
