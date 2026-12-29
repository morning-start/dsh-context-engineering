# 0073 · M6b：Context tab 渲染注入预算与策略管线

- 日期：2026-12-28
- 状态：M6b 完成（服务端数据 + 客户端卡片），未做真实浏览器验收
- 范围：`client.js` 的会话 `Context` tab 增加 `budget` 与 `pipeline` 两张卡；zh/en 文案；不改服务端 read model。

## 1. 卡片

`buildSessionModels(data, t)` 增加到 7 张卡：`usage`、`budget`、`compression`、`memory`、`provider`、`toolOutput`、`pipeline`。

- `budget`（使用 `/api/session` 的 `budget` / `budgetAt`，来自 M6a 的 `core.lastBudget`）：
  - 状态：`已用 / 上限`；无数据时 `暂无记录`；
  - 摘要：已用/上限、剩余、预算时间；
  - 详情表：预算上限、已用、剩余、预算时间、按来源（`bySource`）、来源配额（`quotas`）。
- `pipeline`（使用 `pipeline: { global: true, traces }`）：
  - 状态：trace 数量 + `全局统计`；空时 `暂无策略运行记录`；
  - 摘要：前 3 条的 `stage · decision · strategyIds`；
  - 详情：每条 `时间 · stage · decision · 输入→输出 tokens · strategyIds`，有 `errors` 时附在行尾。
- 新增 zh/en 文案键：`budget`、`introBudget`、`budgetLimit`、`budgetUsed`、`budgetRemaining`、`budgetSources`、`budgetQuotas`、`budgetAt`、`pipeline`、`introPipeline`、`noTraces`。
- 防御：`asRecord` 可能返回 null，`budget.bySource`/`budget.quotas`/`pipeline` 都做了 `|| {}`；trace 行对非数组 `strategyIds`/`errors` 做兜底。

## 2. 验证

- `node --check packages/context-engineering/client.js`：通过；
- 用临时脚本 `tmp/m6b-client-smoke.mjs` 从 `client.js` 中抽出 `buildSessionModels`，以 stub `h`/`KV`/`styles` 对「有预算与 trace」和「空数据」两组输入运行：两次都返回 7 张卡，`budget`/`pipeline` 的 `detail` 均生成；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`（210 pass / 0 fail）/ `git diff --check`：通过；
- 未启动浏览器做真实渲染验收；沙盒 web 未在本轮启动。

## 3. 边界

- 浏览器里的真实点击/视觉/浅深色与 390px 回归未做；
- `pipeline` 卡标为全局，因为 trace 不带 sessionId；
- 独立只读详情页（`/context-engineering/detail`）仍使用自己的简化渲染，没有单独为这两张卡扩展。
