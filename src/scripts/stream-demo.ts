// ============================================================
// 搭建篇 1 · 消费端验证脚本
// ------------------------------------------------------------
// 作用：不启动 UI，直接跑通「请求 → 流式事件 → 逐字打印」整条链路。
// 学员第一次配置好 .env 后，先跑这个确认通信层没问题：
//
//     npm run demo
//
// 看到文字一个一个蹦出来，就说明第 2 篇的管道通了。
// ============================================================

import "dotenv/config";

import { streamMessage } from "../services/api/streaming.js";

const gen = streamMessage({
  messages: [{ role: "user", content: "用一句话解释什么是 Agentic Loop" }],
  system: "You are a helpful assistant. Reply in Chinese.",
});

let result;
while (true) {
  const { value, done } = await gen.next();
  if (done) {
    result = value;
    break;
  }

  switch (value.type) {
    case "text":
      process.stdout.write(value.text); // 逐字输出到终端
      break;
    case "message_start":
      break;
    case "message_done":
      console.log(
        `\nTokens: ${value.usage.input_tokens} in / ${value.usage.output_tokens} out`,
      );
      break;
    case "error":
      console.error(`\n流式调用失败: ${value.error.message}`);
      process.exit(1);
  }
}

if (!result || (result.assistantMessage.content as unknown[]).length === 0) {
  console.log("\n(本次没有收到任何内容块)");
}
