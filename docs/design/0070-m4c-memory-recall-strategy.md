# 0070 · M4c：记忆召回进入 core 策略管线

- 日期：2026-12-28
- 状态：M4c 完成；记忆的注入渲染、证据核对与 reconcile 写入未迁移
- 范围：memory 的 recaller 一步改由 core `ContextStrategy` / `ContextProposal` 完成；召回结果渲染、TVR 证据、注入与 claim store 不变。

## 1. 策略

`packages/context-memory/src/context-strategy.ts` 新增：

```ts
export const MEMORY_RECALL_STAGE = 'memory-recall'
export const MEMORY_RECALL_STRATEGY_ID = 'memory:recall-hits'
```

`createMemoryRecallStrategy({ registry, config, store, ports })`：

- `stage: 'memory-recall'`，`order: 100`；
- `plan(input)` 从 `input.item.metadata` 读 `query`、`scopeKey`、`recallerId`、`limit`、`budgetTokens` 与可选 `graph`；
- 用 `registry.selectRecaller(...)` 选中同一个 recaller，合并每算法 settings 与 `input.settings`；
- 调 `runMemoryRecaller(recaller, request, store, ports)`，把每个 `RecallHit` 变成一个 `add` proposal：

```text
id:   memory:hit:<index>:<claimId>
source: memory
kind:   recall-hit
content: renderClaimLine(hit.claim)
scope:  hit.claim.scopeKey
recoverable: false
derivedFrom: [queryItemId]
provenance: [recaller.id]
metadata: { hit: {...}, recaller: { id, version } }
```

- recaller 失败时抛出 `memory-recall-failed:<message>`。

## 2. 适配器保留的部分

`createMemoryService` 的 `recall()` 改为：

1. 选中 recaller 后：
   - 注册了策略（`registerPhase !== false` 且 id 未被占用）时，构造 query `ContextItem` 并 `core.context.run({ stage: 'memory-recall', item, settings })`；
   - 否则回退旧的 `runMemoryRecaller()` 直连路径；
2. 从 `run.items` 里的 `recall-hit` item 读回 `RecallHit[]`（`recallHitsOf`）；
3. `lastRecalls` 记录、`recallInjection`（含 TVR 证据）、`memory_search` 工具与 claim store 均不变。

召回失败时返回空数组（与旧的 `outcome.ok ? hits : []` 行为一致），trace 里留下 `strategy-error`。`noop`（零命中）同样返回空数组。

## 3. 注册与释放

`createMemoryService` 在 `registerPhase !== false` 时向 `core.context` 注册 `memory:recall-hits`，与 `memory:extract` 独立；同 id 已注册时不重复注册并回退直连。`service.dispose()` 同时释放 phase、提取策略与召回策略。

## 4. 预算

召回策略调用自己的 recaller 并传入 `limit` / `budgetTokens`（来自 service 的解析值）；pipeline 本身不另设预算，避免与 `recallInjection` 的注入预算重复。真正进入模型的注入仍由 `memory:recall` phase 的 `min(recallBudgetTokens, remainingTokens('memory'))` 控制。

## 5. 验证

- `pnpm build` / `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**208 pass / 0 fail**（memory 47，新增 2 条：成功路径 trace + 命中；失败路径隔离与 trace）；
- `git diff --check`：通过。

## 6. 边界

- 只有 recaller 进入 pipeline；注入渲染、TVR 证据解析、reconcile 写入仍是原路径；
- hit item `recoverable: false`，不写共享 Store；
- 记忆的 recaller 失败仍被静默视为“无命中”，没有向调用方暴露错误（与迁移前一致）；
- 没有真实 headless / 浏览器验证。
