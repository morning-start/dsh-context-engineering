# 0068 · M4a：压缩摘要进入 core 策略管线

- 日期：2026-12-28
- 状态：M4a 完成；记忆提取/召回与 tool-output 仍走各自路径
- 范围：session 压缩的“生成 digest”一步改由 core `ContextStrategy` / `ContextProposal` 完成；算法、surface replacement、bookmarks、净省门槛保持不变。

## 1. 策略

`packages/context-compression/src/context-strategy.ts` 新增：

```ts
export const COMPRESSION_CONTEXT_STAGE = 'compression'
export const COMPRESSION_CONTEXT_STRATEGY_ID = 'compression:digest'
```

`createCompressionDigestStrategy({ engine, registry, config })` 返回一个 `ContextStrategy`：

- `stage: 'compression'`，`order: 100`；
- `plan(input)` 从 `input.item.metadata` 读 `sessionId`、`messages`、`usage`；
- 用 `registry.select(config.algorithmId)` 选中同一个算法，按 `compressionAlgorithmSettings()` 算 settings（每算法 override 优先，否则 legacy flat settings；算法声明了 `keepRecent` 且未显式设置时置 0）；
- 调 `engine.compress()` 拿到 digest，返回一个 `replace` proposal：把 transcript item 换成 digest item。

digest item：

```text
id:   compression:digest:<sessionId>:<firstSeq>-<lastSeq>
source: compression
kind:   digest
scope:  sessionId
recoverable: true
derivedFrom: [transcriptId]
metadata: { sessionId, algorithm, replacedSeqs, keptSeqs?, compressionMeta? }
```

因此 digest 会由 core pipeline 写进共享 Store（M3 的 Store 统一视图），`context_search` 可以按 `compression:digest:` 前缀检索到。

## 2. 适配器保留的部分

`createSessionCompressionController` 的 `attempt()` 改为：

1. 准入、选安全区间、选算法、覆盖率/净省门槛、surface replacement、bookmarks 仍在 controller；
2. 生成 digest 一步：
   - 服务注册了策略时走 `core.context.run({ stage: 'compression', item: transcript, budget: { limitTokens: windowTokens } })`；
   - 未注册（`registerPhase: false` 或 id 已被占用）时回退旧的 `engine.compress()` 直连路径。

策略失败通过 trace 传回：策略在 engine 失败时抛出 `compression-failed:<reason>[:<message>]`，controller 从 `run.trace.events` 的 `strategy-error` 事件里取回原 reason（如 `algorithm-failed`、`empty-digest`、`invalid-replacement`），保持旧的 `SessionCompressionOutcome.reason` 语义。

core 的预算裁决也生效：`budget.limitTokens = usage.windowTokens`，若 digest 超过窗口大小，proposal 被 `over-budget` 拒绝，返回同名 reason。

## 3. 注册与释放

`createCompressionService` 在 `registerPhase !== false` 时向 `core.context` 注册策略；已有同 id 策略时不重复注册并回退直连路径。`service.dispose()` 同时释放 phase 与策略。

## 4. 验证

- `pnpm build` / `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**204 pass / 0 fail**（compression 42，新增 2 条：成功路径 trace + 共享 Store digest；失败路径 reason 透传）；
- `git diff --check`：通过。

## 5. 边界

- 只是压缩 digest 一步进入 core pipeline；记忆的提取/召回、tool-output 的拦截器仍未迁移；
- 没有改 `CompressionEngine` / 算法契约，旧算法和旧 bookmarks/state 继续可读；
- 压缩的 surface replacement 仍由 DSH session adapter 执行，core 目前没有统一的 session writer 端口；
- 未做真实 headless / 浏览器验证。
