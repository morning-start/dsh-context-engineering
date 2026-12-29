# @morning-start/dsh-context-compression

Context Engineering 的 row 2，提供 `contextCompression` 服务：

- `CompressionAlgorithmRegistry`：校验 + 去重 + 选择（优先指定 id，否则第一个注册的）
- `CompressionPolicy`：`enabled` / `triggerRatio`（默认 0.35）/ `cooldownMs`（默认 60000）/ `targetRatio`（默认 0.5）
- `evaluateCompressionPolicy`：undefined usage → 不压缩（不猜）；低于阈值 → below-trigger；冷却 → cooldown
- 内置算法 `window-digest` v1：确定性、不调模型；把最老的若干条折成 bullet digest，保留最近 `keepRecent` 条原文
- `CompressionEngine`：`compress()` 走算法并校验结果（空 digest、未知 seq 均判失败）；`plan()` 是自动路径的完整决策
- single-writer：`claimWriter()` / `releaseWriter()` 通过 `contextCore.writers` 占用压缩 writer
- 执行期 lease（0074）：每次 attempt 在 owner claim 之外申请 `compression` lease，同 owner 并发 attempt 返回 `writer-busy`，`finally` 只结束 lease、不改动 claim

## 宿主接线

- `contextCompression` 在 `contextCore` 上注册 `compression:auto` phase（order 10）：读 `session.surface`，按 H/M/T 选安全区间（保护 system/developer 头、最近 `keepRecentTurns` 个真实 user 轮、工具调用与结果的配对，已有 digest 作为折叠边界跳过）；
- 区间经 `CompressionEngine` 摘要并校验后，通过 `session.append('user/message', digestMessage, { surfaceOp: { op: 'replace', startSeq, endSeq }, sourceEventSeqs })` 原位替换历史；M4a 起 digest 生成走 core 的 `compression` stage 策略（`compression:digest`）：transcript 作为 `ContextItem`，算法结果作为 `replace` proposal，由 core 校验/预算/commit/trace，digest 同时写入共享 Store；未注册策略时回退 `engine.compress()` 直连；
- 净省门槛：`droppedTokens = removedTokens - digestTokens` 必须 ≥ `max(minNetSavingTokens, ceil(windowTokens × minNetSavingRatio))`；冷却按会话记录在进程内，重启后清空；
- 工具 `context_compress_now`（手动，跳过压力与冷却，仍走同一算法/校验/净省）通过 `tokenMeter` 读 usage；`tools` 缺失时只是不注册工具，不影响 phase；
- 算法拿到的 `keepRecent` 在自动路径默认置 0（尾部保护由 host 的 `keepRecentTurns` 负责），因此自动路径要求算法覆盖整个被选中区间。
- 策略失败会抛 `compression-failed:<reason>[:<message>]`，controller 从 trace 的 `strategy-error` 事件恢复旧 `reason` 语义；digest 超过窗口预算时返回 `over-budget`。

配置：

```ts
{
  policy?: Partial<CompressionPolicy>,   // enabled / triggerRatio / cooldownMs / targetRatio
  algorithmId?: string,
  algorithmSettings?: Record<string, unknown>,
  keepRecentTurns?: number,              // 默认 2
  tailProtectMessages?: number,          // 默认 8
  minNetSavingTokens?: number,           // 默认 1000
  minNetSavingRatio?: number,            // 默认 0.02
  debug?: boolean                        // 自动尝试结果打到日志/stderr，默认 false
}
```
