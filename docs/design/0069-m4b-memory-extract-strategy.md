# 0069 · M4b：记忆提取进入 core 策略管线

- 日期：2026-12-28
- 状态：M4b 完成；记忆召回仍走自己的 recaller 路径，未迁移
- 范围：memory 的 extractor 一步改由 core `ContextStrategy` / `ContextProposal` 完成；claim store、reconcile、证据镜像、召回、注入保持不变。

## 1. 策略

`packages/context-memory/src/context-strategy.ts` 新增：

```ts
export const MEMORY_EXTRACT_STAGE = 'memory-extract'
export const MEMORY_EXTRACT_STRATEGY_ID = 'memory:extract'
```

`createMemoryExtractStrategy({ registry, config, ports })`：

- `stage: 'memory-extract'`，`order: 100`；
- `plan(input)` 从 `input.item.metadata` 读 `sessionId`、`scopeKey`、`messages`、`extractorId`；
- 用 `registry.selectExtractor(...)` 选中同一个 extractor，合并每算法 settings 与 `input.settings`；
- 调 `runMemoryExtractor()`，把每个 `ExtractedClaimDraft` 变成 `add` proposal：

```text
id:   memory:draft:<sessionId>:<index>
source: memory
kind:   claim-draft
scope:  draft.scopeKey ?? scopeKey
recoverable: false
derivedFrom: [transcriptId]
provenance: [extractor.id]
metadata: { draft: {...}, extractor: { id, version } }
```

- extractor 失败时抛出 `memory-failed:<message>`，失败原因通过 trace 透传。

## 2. 适配器保留的部分

`createMemoryService` 的 `extract()` 改为：

1. 先 `persistEvidence()` 把消息镜像进共享 Store（不变）；
2. 选中 extractor 后：
   - 注册了策略（`registerPhase !== false` 且 id 未被占用）时，构造 transcript `ContextItem` 并 `core.context.run({ stage: 'memory-extract', item, settings })`；
   - 否则回退旧的 `runMemoryExtractor()` 直连路径；
3. 从 `run.items` 里的 `claim-draft` item 读回 drafts（`claimDraftsOf`）；
4. `lastExtracts` 记录、`ingest`/`ingestUnique` 的 reconcile 写入路径不变。

策略失败时从 `run.trace.events` 的 `strategy-error` 消息里切掉 `memory-failed:` 前缀作为 `ExtractOutcome.error`。`noop`（提取到 0 条 claim）视为成功、空结果。

## 3. 注册与释放

`createMemoryService` 在 `registerPhase !== false` 时向 `core.context` 注册策略；同 id 已注册时不重复注册并回退直连路径。`service.dispose()` 同时释放 phase 与策略。

## 4. 预算

提取是 1→N 的 proposal，且不进入模型调用上下文；本次没有给 pipeline 传 `budget`，由 core 默认不限预算。core 仍执行 proposal 校验、commit 与 trace。

## 5. 验证

- `pnpm build` / `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**206 pass / 0 fail**（memory 45，新增 2 条：成功路径 trace + drafts；失败路径 error 透传）；
- `git diff --check`：通过。

## 6. 边界

- 仅 extractor 进入 pipeline；recaller/召回注入、reconcile 写入仍是原路径；
- claim store 仍是单一事实来源；draft item `recoverable: false`，不写共享 Store；
- 没有真实 headless / 浏览器验证。
