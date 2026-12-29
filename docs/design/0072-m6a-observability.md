# 0072 · M6a：预算与策略 trace 可观测

- 日期：2026-12-28
- 状态：M6a 完成；UI 尚未渲染这些字段
- 范围：core 的 per-session pre-step 预算快照；bundle overview/session read model 暴露预算配置与最近策略 trace。

## 1. Core

`ContextCore` 增加：

```ts
lastBudget(sessionId: string): { readonly at: number; readonly budget: ContextBudgetSnapshot } | null
```

`runPhases` 在每轮结束后把最终 `budget.snapshot()` 记到 `sessionId`（最多保留 100 个会话，和 `lastUsage` 同样的淘汰策略）；空 sessionId 不记录。返回的新字段与 `PhaseReport.budget` 是同一份快照（含 `limitTokens` / `usedTokens` / `remainingTokens` / `bySource` / `byCategory` / `quotas`）。

`lastBudget` 使用 core 的 `now` 时钟（与 `lastUsage` 一致）。

## 2. Engineering read model

`collectDetails()` 增加：

- `budgetConfig`: `{ injectionBudgetTokens, injectionQuotas }`（core 当前配置；core 不存在时为 `null`）；
- `traces`: 最近 10 条 `core.context.traces()` 的摘要，字段：`at`、`stage`、`decision`、`inputTokens`、`outputTokens`、`budgetTokens`、`strategyIds`、`errors`（`strategy-error`/`budget-reject` 消息，最多 5 条）。

`buildEngineeringSessionSnapshot()` 增加：

- `budget`: 该会话最近一次 pre-step 预算快照（`core.lastBudget(sessionId)`），无记录时为 `null`；
- `budgetAt`: 对应时间戳；
- `pipeline`: `{ global: true, traces: [...] }` —— trace 不携带 sessionId，所以显式标记为全局，避免误认为按会话归属。

## 3. 验证

- `pnpm build` / `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**210 pass / 0 fail**（core 27，新增 1 条 `lastBudget` 测试；bundle 用例补充 `budgetConfig` / `traces` / `budget` / `pipeline` 断言）；
- `git diff --check`：通过。

## 4. 边界

- UI（client.js）还没有渲染 `budget` / `pipeline` 字段，本轮只扩了服务端 read model；
- `traces` 是全局最近记录（core 最多 200 条，这里取最近 10 条摘要），不是按会话或 stage 过滤的结果；
- 没有真实 headless / 浏览器验证。
