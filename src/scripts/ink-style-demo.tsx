// ============================================================
// 搭建篇 2 · 附加小节：Ink 样式速查（可交互 demo）
// ------------------------------------------------------------
// 一句话结论：
//   Ink 的样式 = CSS Flexbox 的子集（<Box> 的 props）
//              + ANSI 文字效果（<Text> 的 props）
//   没有 class、没有 style 对象、没有 CSS 文件 —— 全靠 props。
//
// 用法：
//   npm run style-demo            可交互：1~5 切页、←/→ 翻页、q 退出
//   npm run style-demo -- --all   一次性打印全部（讲课/截图用）
//
// 讲课时建议顺序：
//   ① 文字样式 → ② 颜色 → ③ 边框 → ④ 布局 → ⑤ 本项目真实用法
//   最后落回一句话：样式在这里是「语义」不是「装饰」——
//   绿色 = 用户、品红 = AI、红 = 错误、淡化 = 次要信息。
// ============================================================

import React, { useState } from "react";
import { Box, render, renderToString, Text, useApp, useInput } from "ink";

// ============================================================
// 通用小零件
// ============================================================

/** 一节内容：标题 + 说明 + 主体 */
function Section({
  no,
  title,
  hint,
  children,
}: {
  no: string;
  title: string;
  hint?: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Box marginBottom={1}>
        <Text bold color="cyan">
          {no} {title}
        </Text>
        {hint ? <Text dimColor> {"  "}{hint}</Text> : null}
      </Box>
      {children}
    </Box>
  );
}

/** 一行：左列是属性名，右列是效果，第三列是写法提示 */
function PropRow({
  name,
  prop,
  children,
}: {
  name: string;
  prop: string;
  children: React.ReactNode;
}): React.ReactNode {
  return (
    <Box>
      <Box width={14}>
        <Text dimColor>{name}</Text>
      </Box>
      <Box width={32}>{children}</Box>
      <Text dimColor>{prop}</Text>
    </Box>
  );
}

/** 分隔线 */
function Divider(): React.ReactNode {
  return <Text dimColor>{"─".repeat(56)}</Text>;
}

// ============================================================
// ① <Text> 的文字样式
// ============================================================

const TEXT_STYLES: Array<{ name: string; prop: string; node: React.ReactNode }> = [
  { name: "bold", prop: "<Text bold>", node: <Text bold>加粗文字</Text> },
  { name: "dimColor", prop: "<Text dimColor>", node: <Text dimColor>淡化文字</Text> },
  { name: "italic", prop: "<Text italic>", node: <Text italic>斜体文字</Text> },
  { name: "underline", prop: "<Text underline>", node: <Text underline>下划线文字</Text> },
  { name: "strikethrough", prop: "<Text strikethrough>", node: <Text strikethrough>删除线文字</Text> },
  { name: "inverse", prop: "<Text inverse>", node: <Text inverse>反色文字</Text> },
  {
    name: "叠加",
    prop: "<Text bold color>",
    node: (
      <Text bold color="yellow" underline>
        可任意组合
      </Text>
    ),
  },
];

function TextStyles(): React.ReactNode {
  return (
    <Section no="①" title="Text 文字样式" hint="7 个布尔 prop，等价于 ANSI 转义码">
      <Box flexDirection="column">
        {TEXT_STYLES.map((item) => (
          <PropRow key={item.name} name={item.name} prop={item.prop}>
            {item.node}
          </PropRow>
        ))}
      </Box>
    </Section>
  );
}

// ============================================================
// ② 颜色：chalk 的颜色名直接当字符串传
// ============================================================

const COLORS = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "gray",
  "redBright",
  "greenBright",
  "yellowBright",
  "blueBright",
  "magentaBright",
  "cyanBright",
  "whiteBright",
];

function ColorStyles(): React.ReactNode {
  return (
    <Section no="②" title="颜色" hint="color / backgroundColor，底层是 chalk">
      <Box flexDirection="column">
        {/* 每行 4 个，共 4 行 */}
        {[0, 1, 2, 3].map((row) => (
          <Box key={row}>
            {COLORS.slice(row * 4, row * 4 + 4).map((color) => (
              <Box key={color} width={16}>
                <Text color={color}>{"■ "}{color}</Text>
              </Box>
            ))}
          </Box>
        ))}
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Box>
          <Box width={16}>
            <Text dimColor>背景色</Text>
          </Box>
          <Box gap={1}>
            <Text backgroundColor="blue" color="white">{" 白字蓝底 "}</Text>
            <Text backgroundColor="yellow" color="black">{" 黑字黄底 "}</Text>
            <Text backgroundColor="red" color="white" bold>{" 重要提示 "}</Text>
          </Box>
        </Box>
        <Box>
          <Box width={16}>
            <Text dimColor>十六进制</Text>
          </Box>
          <Text color="#ff8c00">{"#ff8c00 橙色"}</Text>
        </Box>
      </Box>
    </Section>
  );
}

// ============================================================
// ③ 边框：<Box> 的 borderStyle
// ============================================================

const BORDERS: Array<{ style: string; color: string }> = [
  { style: "single", color: "gray" },
  { style: "double", color: "cyan" },
  { style: "round", color: "green" },
  { style: "bold", color: "yellow" },
  { style: "singleDouble", color: "blue" },
  { style: "doubleSingle", color: "magenta" },
  { style: "classic", color: "red" },
  { style: "arrow", color: "white" },
];

function BorderStyles(): React.ReactNode {
  return (
    <Section no="③" title="边框" hint="8 种内置 borderStyle + borderColor">
      <Box flexDirection="column" gap={0}>
        {[0, 1].map((row) => (
          <Box key={row}>
            {BORDERS.slice(row * 4, row * 4 + 4).map((item) => (
              <Box
                key={item.style}
                borderStyle={item.style as "round"}
                borderColor={item.color}
                paddingX={1}
                marginRight={1}
                width={16}
              >
                <Text>{item.style}</Text>
              </Box>
            ))}
          </Box>
        ))}
      </Box>
      <Box marginTop={1}>
        <Text dimColor>{"borderDimColor 可让边框变淡；borderTop={false} 可只留左右"}</Text>
      </Box>
    </Section>
  );
}

// ============================================================
// ④ 布局：这就是 Flexbox，只是语法变成了 props
// ============================================================

function LayoutStyles(): React.ReactNode {
  return (
    <Section no="④" title="布局" hint="Yoga 引擎 → 和 CSS Flexbox 同一套心智模型">
      <Box flexDirection="column" gap={1}>
        {/* row + gap */}
        <Box>
          <Box width={30}>
            <Text dimColor>row + gap=2</Text>
          </Box>
          <Box gap={2}>
            <Text backgroundColor="green" color="black">{" 甲 "}</Text>
            <Text backgroundColor="yellow" color="black">{" 乙 "}</Text>
            <Text backgroundColor="cyan" color="black">{" 丙 "}</Text>
          </Box>
        </Box>

        {/* column */}
        <Box>
          <Box width={30}>
            <Text dimColor>column</Text>
          </Box>
          <Box flexDirection="column">
            <Text>第一行</Text>
            <Text>第二行</Text>
            <Text>第三行</Text>
          </Box>
        </Box>

        {/* space-between */}
        <Box>
          <Box width={30}>
            <Text dimColor>justifyContent=space-between</Text>
          </Box>
          <Box
            width={30}
            justifyContent="space-between"
            borderStyle="single"
            borderDimColor
            paddingX={1}
          >
            <Text>左</Text>
            <Text>中</Text>
            <Text>右</Text>
          </Box>
        </Box>

        {/* padding */}
        <Box>
          <Box width={30}>
            <Text dimColor>padding · margin</Text>
          </Box>
          <Box
            borderStyle="round"
            borderColor="green"
            paddingX={2}
            marginLeft={1}
            width={20}
          >
            <Text>内边距</Text>
          </Box>
        </Box>
      </Box>

      <Box marginTop={1}>
        <Text dimColor>{"width 可写数字或 \"50%\"；flexGrow 撑满剩余空间（配合 <Spacer />）"}</Text>
      </Box>
    </Section>
  );
}

// ============================================================
// ⑤ 落回本项目：App.tsx 里的样式都是「语义色」
// ============================================================

function RealUsage(): React.ReactNode {
  return (
    <Section no="⑤" title="本项目里的真实用法" hint="样式 = 语义，不是装饰">
      <Box flexDirection="column" gap={0}>
        <PropRow name="用户消息" prop="green + bold 的 ❯ 前缀">
          <Box>
            <Text color="green" bold>{"❯ "}</Text>
            <Text>解释 async generator</Text>
          </Box>
        </PropRow>

        <PropRow name="AI 回复" prop="magenta 竖条 ▎">
          <Box>
            <Text color="magenta">{"▎ "}</Text>
            <Text>AsyncGenerator 是…</Text>
          </Box>
        </PropRow>

        <PropRow name="加载中" prop="dimColor（见 Spinner.tsx）">
          <Text dimColor>{"⠋ Thinking…"}</Text>
        </PropRow>

        <PropRow name="工具执行中" prop="yellow + ⚡">
          <Text color="yellow">{"⚡ Using tool: "}Read</Text>
        </PropRow>

        <PropRow name="工具成功" prop="green + ✓">
          <Text color="green">{"✓ "}Read (1024 chars)</Text>
        </PropRow>

        <PropRow name="错误" prop="red + ✗">
          <Text color="red">{"✗ "}缺少 API 密钥</Text>
        </PropRow>

        <PropRow name="提示信息" prop="dimColor（不抢视线）">
          <Text dimColor>Interrupted.</Text>
        </PropRow>

        <PropRow name="token 用量" prop="dimColor">
          <Text dimColor>tokens: 120 in / 45 out</Text>
        </PropRow>
      </Box>

      <Box marginTop={1} flexDirection="column">
        <Divider />
        <Text dimColor>{"两条硬规矩：文字必须在 <Text> 里；<Text> 里不能放 <Box>。"}</Text>
      </Box>
    </Section>
  );
}

// ============================================================
// 组装
// ============================================================

const SECTIONS: Array<{ no: string; short: string; render: () => React.ReactNode }> = [
  { no: "1", short: "文字", render: () => <TextStyles /> },
  { no: "2", short: "颜色", render: () => <ColorStyles /> },
  { no: "3", short: "边框", render: () => <BorderStyles /> },
  { no: "4", short: "布局", render: () => <LayoutStyles /> },
  { no: "5", short: "本项目", render: () => <RealUsage /> },
];

/** 静态全量版：一次画完所有分节（--all 模式 / 截图用） */
function AllSections(): React.ReactNode {
  return (
    <Box flexDirection="column" paddingX={1}>
      <Box marginBottom={1}>
        <Text bold color="cyan">Ink 样式速查</Text>
        <Text dimColor>{"  —— 用 props 写样式，等价于 CSS + ANSI"}</Text>
      </Box>
      {SECTIONS.map((section, index) => (
        <Box key={section.no} flexDirection="column">
          {section.render()}
          {index < SECTIONS.length - 1 ? (
            <Box marginBottom={1}>
              <Divider />
            </Box>
          ) : null}
        </Box>
      ))}
    </Box>
  );
}

/** 交互版：数字键切页，左右方向键翻页，q 退出 */
function InteractiveDemo(): React.ReactNode {
  const { exit } = useApp();
  const [active, setActive] = useState(0);

  useInput((input, key) => {
    if (input === "q" || input === "Q") {
      exit();
      return;
    }
    if (key.ctrl && input === "c") {
      exit();
      return;
    }
    const num = Number(input);
    if (Number.isInteger(num) && num >= 1 && num <= SECTIONS.length) {
      setActive(num - 1);
      return;
    }
    if (key.leftArrow) {
      setActive((prev) => (prev - 1 + SECTIONS.length) % SECTIONS.length);
    } else if (key.rightArrow) {
      setActive((prev) => (prev + 1) % SECTIONS.length);
    }
  });

  const current = SECTIONS[active]!;

  return (
    <Box flexDirection="column" paddingX={1}>
      {/* 顶栏 */}
      <Box marginBottom={1}>
        <Text bold color="cyan">Ink 样式速查</Text>
        <Text dimColor>{"  —— 用 props 写样式，等价于 CSS + ANSI"}</Text>
      </Box>

      {/* 分页标签 */}
      <Box marginBottom={1} gap={1}>
        {SECTIONS.map((section, index) =>
          index === active ? (
            <Text key={section.no} inverse color="cyan" bold>
              {` ${section.no} ${section.short} `}
            </Text>
          ) : (
            <Text key={section.no} dimColor>
              {` ${section.no} ${section.short} `}
            </Text>
          ),
        )}
      </Box>

      {/* 当前分节 */}
      <Box flexDirection="column" key={current.no}>
        {current.render()}
      </Box>

      {/* 底栏 */}
      <Box marginTop={1}>
        <Text dimColor>{"按 1~5 切页 · ←/→ 翻页 · q 退出（Ctrl+C 也可）"}</Text>
      </Box>
    </Box>
  );
}

// ============================================================
// 入口
// ============================================================

const showAll = process.argv.includes("--all") || !process.stdout.isTTY;

if (showAll) {
  // 非 TTY（管道 / 重定向）时自动降级成静态全量版，避免 useInput 拿不到终端
  const columns = Math.max(60, Math.min(process.stdout.columns ?? 80, 100));
  const output = renderToString(<AllSections />, { columns });
  process.stdout.write(`${output}\n`);
} else {
  render(<InteractiveDemo />);
}
