# @morning-start/dsh-context-compression

Context Engineering 的压缩域核心（host-independent）：只包含算法、引擎、策略、注册表、bookmark、每会话算法状态、digest 策略与配置，不包含 DSH row、插件上下文、host port、工具或 session 接线。DSH 接线位于 `@morning-start/dsh-context-dsh-adapter`。

## 核心内容

- `CompressionAlgorithmRegistry`：校验 + 去重 + 选择（优先指定 id，否则第一个注册的）
- `CompressionPolicy`：`enabled` / `triggerRatio`（默认 0.35）/ `targetRatio`（默认 0.30）/ `retainRatio`（默认 0.16）/ `yieldRatio`（默认 0.80）/ `cooldownMs`（默认 60000）；关系为 `0 < retainRatio < targetRatio < triggerRatio < yieldRatio <= 1`。opt-in 策略字段：`ceilingRatio`（默认 0.50）、`growthFloorTokens`（默认 0，关闭增长闸）、`growthFloorRatio`（默认 0.05）、`minStepsBetween`（默认 0，关闭步数闸）
- `evaluateCompressionPolicy`：undefined usage → 不压缩（不猜）；宿主 compaction 可用且达到 `yieldRatio` → `yield-to-host-compaction`；低于有效压力阈值（可被算法 `autoTrigger.pressureThreshold` 覆盖）→ below-trigger；最小步数未到 → min-steps-cooldown；冷却 → cooldown；增长不足且未到硬顶 → growth-floor-not-met；`targetRatio` 是算法提示，不是硬后置条件
- `validateCompressionPolicyInput` / `readCompressionPolicy`：写接口拒绝不合法关系；读路径规范化旧配置
- 内置算法：`window-digest`、`user-constraint-first`、`failure-first-extractive`、`tool-output-compact`、`observation-masking`、`goal-and-recent-decisions`、`goal-failure-constraint`、`model-summary`、`structured-handoff`、`recoverable-cascade`、`self-governing-context`、`self-governing-context-model`、`hierarchical-summary`
- `CompressionEngine`：`compress()` 走算法并校验结果（空 digest、未知 seq 均判失败）；`plan()` 是自动路径的完整决策
- `compression:digest` 策略（`context-strategy.ts`）：transcript 作为 `ContextItem`，算法结果作为 `replace` proposal，由 core 校验/预算/commit/trace
- `FileCompressionBookmarkStore` / `InMemoryCompressionBookmarkStore`（`bookmarks.ts`）
- `FileCompressionStateStore` / `InMemoryCompressionStateStore`（`state.ts`）
- `auto-state.ts`：`auto-policy:v1` 的自动状态（步数、增长、baseline、无收益连击）；由适配层通过同一 `CompressionStateStore` 持久化，宿主 compaction 新 epoch 会清空
- `config.ts`：`CONTEXT_COMPRESSION_SERVICE`、`COMPRESSION_OWNER`、`COMPRESSION_VERSION`、phase id、`CompressionServiceConfig`、`readCompressionServiceConfig`

## 宿主接线（在 dsh-context-dsh-adapter）

- row `dsh-context-compression`（`src/rows/compression.ts`）提供 `contextCompression` 服务，并保持 `name` / `inject` / `apply`、`ctx.inject(['tools'])` 与 `ctx.effect` 清理语义；
- `contextCompression` 在 `contextCore` 上注册 `compression:auto` phase（order 10）：读 `session.surface`，按 H/M/T 选安全区间（保护 system/developer 头、按 `retainRatio × windowTokens` 选 token 尾部、工具调用与结果的配对，已有 digest 作为折叠边界跳过，原生 checkpoint 作为硬边界不折叠）；
- 区间经 `CompressionEngine` 摘要并校验后，通过 `session.append('user/message', digestMessage, { surfaceOp: { op: 'replace', startSeq, endSeq }, sourceEventSeqs })` 原位替换历史；digest 同时写入共享 Store；未注册策略时回退 `engine.compress()` 直连；
- single-writer：`claimWriter()` / `releaseWriter()` 通过 `contextCore.writers` 占用压缩 writer；执行期 lease 在每次 attempt 在 owner claim 之外申请 `compression` lease，同 owner 并发 attempt 返回 `writer-busy`，`finally` 只结束 lease、不改动 claim；
- 净省门槛：`droppedTokens = removedTokens - digestTokens` 必须 ≥ `max(minNetSavingTokens, ceil(windowTokens × minNetSavingRatio))`；冷却按会话记录在进程内，重启后清空；
- 自动状态：每次有效 pre-step 先累计步数和相对上次基线的增长；真正记账的运行会重置步数/增长、更新 baseline 与 `consecutiveNoBenefit`。默认增长闸与步数闸关闭，因此不改变当前自动节奏；开启后按策略判定，宿主 compaction 新 epoch 会同时清空自动状态。
- 宿主 compaction：每次 pre-step 按发起该步的 agent scope 检测 `compaction.compactIfNeeded`，可用时才打开 `yieldRatio` gate；达到阈值不写 session。默认 DSH Web 组合禁用 `compaction-basic`，该组合下 gate 不打开。新原生 `compact-checkpoint` 的 seq 作为每会话 epoch（`host-compaction-seq:v1`），变化时清空 `hierarchical-summary:tree:v1` 与内存冷却，相同 seq 幂等；启用宿主 compaction 的部署里长期摘要栈由它收拢。
- 工具 `context_compress_now`（手动，跳过压力与冷却，仍走同一算法/校验/净省）通过 `tokenMeter` 读 usage，`context_restore` 读 bookmark / 共享 Store；`tools` 缺失时只是不注册工具，不影响 phase；
- 算法拿到的 `keepRecent` 在自动路径默认置 0（尾部保护由 `retainRatio` 负责），因此自动路径要求算法覆盖整个被选中区间；`keepRecentTurns` / `tailProtectMessages` 已弃用，仅为旧配置解析兼容；
- 策略失败会抛 `compression-failed:<reason>[:<message>]`，controller 从 trace 的 `strategy-error` 事件恢复旧 `reason` 语义；digest 超过窗口预算时返回 `over-budget`。

配置：

```ts
{
  policy?: Partial<CompressionPolicy>,   // enabled / triggerRatio / targetRatio / retainRatio / yieldRatio / cooldownMs / ceilingRatio / growthFloorTokens / growthFloorRatio / minStepsBetween
  algorithmId?: string,
  algorithmSettings?: Record<string, unknown>,
  keepRecentTurns?: number,              // @deprecated 自动路径不再使用
  tailProtectMessages?: number,          // @deprecated 自动路径不再使用
  minNetSavingTokens?: number,           // 默认 1000
  minNetSavingRatio?: number,            // 默认 0.02
  debug?: boolean                        // 自动尝试结果打到日志/stderr，默认 false
}
```

## 测试

纯算法、engine、policy、registry、bookmark/state、digest strategy 的测试在本包 `test/compression.test.mjs`；依赖 `apply`、`contextCompression` 服务、工具和 DSH session surface 的测试位于 `packages/context-dsh-adapter/test/compression-adapter.test.mjs`。
