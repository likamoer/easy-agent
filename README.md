# Easy Agent

从零构建的**终端原生 Agent CLI** 教学项目 —— 对应飞书知识库「Easy Agent 专题」的
**搭建篇 0 ~ 搭建篇 2** 三章内容，完成后的整合状态。

> 面向前端学员：整套技术栈就是 TypeScript + React（终端里用 `<Box>` / `<Text>`），
> 没有新语言、没有黑魔法，写法和 Web React 一致。

---

## 一、三章分别实现了什么

| 章节 | 做的事 | 对应文件 |
|---|---|---|
| **搭建篇 0**：项目初始化与工程搭建 | TypeScript + ESM 工程、tsconfig、五层架构目录骨架、CLI 入口 | `package.json`、`tsconfig.json`、`src/entrypoint/cli.ts`、各层占位 `index.ts` |
| **搭建篇 1**：打通 LLM API 通信与流式响应 | 消息类型（ContentBlock 联合类型）、API Client 单例、`AsyncGenerator` 流式封装、验证脚本 | `src/types/message.ts`、`src/services/api/client.ts`、`src/services/api/streaming.ts`、`src/scripts/stream-demo.ts` |
| **搭建篇 2**：用 React/Ink 构建终端 UI | Spinner 动画、App 主组件、打字机效果、Ctrl+C 中断、Ctrl+D 退出、slash 命令、Agentic Loop 骨架 | `src/ui/App.tsx`、`src/ui/components/Spinner.tsx`、`src/entrypoint/cli.ts` |

> 工具系统（Tool）是**第 4 篇**的内容，所以 `src/tools/` 目前是占位，
> `App.tsx` 里的 `TOOLS_API_PARAMS` 是空数组、`executeTools()` 是占位实现 ——
> Agentic Loop 的结构已经完整，第 4 篇只需往里填工具。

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
| `/exit`、`/quit` | 退出 |

启动参数：

```bash
agent --model claude-sonnet-4-20250514      # 临时指定模型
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
│   ├── App.tsx           # 交互层核心：输入、流式渲染、Agentic Loop
│   └── components/
│       └── Spinner.tsx   # loading 动画
├── core/                 # 编排层 / 核心循环层（第 4、9 篇填充）
├── tools/                # 工具层（第 4 篇开始实现）
├── services/api/
│   ├── client.ts         # 通信层：SDK 单例 + 环境变量
│   ├── streaming.ts      # 通信层：AsyncGenerator 流式封装
│   └── types.ts          # 通信层参数类型
├── types/
│   └── message.ts        # ContentBlock / StreamEvent / StreamResult
├── permissions/          # 权限控制（第 8 篇）
├── context/              # 上下文管理（第 7、12 篇）
├── session/              # 会话持久化（第 10 篇）
└── scripts/
    └── stream-demo.ts    # 第 2 篇验证脚本
```

| 目录 | 对应 Claude Code 架构层 |
|---|---|
| `entrypoint/` + `ui/` | 交互层 |
| `core/queryEngine.ts` | 编排层 |
| `core/agenticLoop.ts` | 核心循环层 |
| `tools/` | 工具层 |
| `services/api/` | 通信层 |

---

## 七、给学员的逐章实践路线

本仓库是**三章完成后的整合状态**。如果按教程一章一章跟着敲，建议每完成一章提交一次，
方便回看每一步改了什么（也方便出错时 diff）：

```bash
git init
git add -A && git commit -m "ch0: 工程骨架"
# 跟着第 2 篇做完通信层
git add -A && git commit -m "ch1: 打通流式通信"
# 跟着第 3 篇做完 UI
git add -A && git commit -m "ch2: Ink 终端 UI"
```

每章的验收标准：

| 章节 | 验收 |
|---|---|
| 搭建篇 0 | `npm run build` 无报错；`node dist/entrypoint/cli.js --version` 输出版本号；`npm run dev` 能启动 |
| 搭建篇 1 | `npm run demo` 逐字打印回答，并打印 `Tokens: x in / y out` |
| 搭建篇 2 | `npm run dev` 出现输入框；输入消息后有一行 spinner，然后逐字出字；`/history` 数字随对话增长；`Ctrl+C` 中途打断显示 `Interrupted.` |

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

---

## 九、下一篇做什么

第 4 篇「设计 Tool 接口 — 让 AI 拥有双手」开始，会把：

- `src/tools/` 里加上 Read / Write / Bash / Search 等工具；
- `App.tsx` 里 `TOOLS_API_PARAMS` 从空数组变成真实工具定义；
- `executeTools()` 从占位变成真正分发执行；
- Agentic Loop 的 `tool_use` 分支就会第一次真正跑起来。

到那时，这个 CLI 才从「聊天机器人」变成「Agent」。
