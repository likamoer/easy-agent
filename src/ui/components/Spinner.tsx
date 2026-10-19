// ============================================================
// 搭建篇 2 · 第一个组件：Spinner
// ------------------------------------------------------------
// 三个关键点：
//   1. useState 驱动帧动画 —— frameIndex 每 80ms +1，Ink 自动重绘
//   2. useEffect 管理定时器 —— 返回的 cleanup 在组件卸载时清掉 setInterval
//   3. <Text dimColor> —— 等价于 ANSI \x1b[90m，但你不用记转义码
// ============================================================

import React, { useEffect, useState } from "react";
import { Text } from "ink";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

interface SpinnerProps {
  label?: string;
}

export function Spinner({ label = "Thinking" }: SpinnerProps): React.ReactNode {
  const [frameIndex, setFrameIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setFrameIndex((prev) => (prev + 1) % FRAMES.length);
    }, 80);
    return () => clearInterval(timer);
  }, []);

  return (
    <Text dimColor>
      {FRAMES[frameIndex]} {label}…
    </Text>
  );
}
