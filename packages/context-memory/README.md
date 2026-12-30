# @morning-start/dsh-context-memory

Context Engineering 的宿主无关记忆核心，提供 `contextMemory` 服务，并在 `contextCore` 上注册 `memory:recall` phase（order 20）：

- **claim store**（v0 进程内 `InMemoryClaimStore`）：`list` / `get` / `put` / `update` / `mark` / `delete`；`scoreKey '*'` 对所有 scope 可见
- **提取器注册表** + 内置 `ruled-extractor` v1：确定性、离线；只从 user 消息里按指令词（必须/记得/不要/…）提取 claim
- **召回器注册表** + 内置 `lexical-recall` v1：ASCII 词 + 中文 bigram 重叠打分，过滤非 active claim，限条数 + 预算
- **召回注入**：`recallInjection()` 生成 `slot: memory:recall` / `kind: dsh-context-memory` / `priority: 20` / `placement: append` 的注入，由 core 统一仲裁；`memory:recall` phase 读取 `context.evidenceBySeq`（host adapter 提供的 seq → 原文只读 Map），本包不再解析 DSH 事件
- **single-writer**：`claimWriter()` / `releaseWriter()` 占用 memory writer
- **写入权**：M4d 起 `ingest` / `ingestUnique` 在提取 + reconcile 写入期间通过 `contextCore.writers` 占用 `memory` writer，第三方占用时返回 `writer-conflict`；0074 起同时申请执行期 lease，同服务并发 ingest 返回 `writer-busy`，且只释放本次调用新建的 claim（`claimWriter()` 预先持有的同 owner claim 不会被打断）；`remember` / `memory_mark` 等手动写入不申请 writer；

## 宿主接线

DSH 专属接线位于 `@morning-start/dsh-context-adapter` 的 memory row（`src/rows/memory.ts`、`src/memory/tools.ts`）：

- **持久化**：默认写入 `<DSH_HOME>/context-engineering/memory/claims.json`（原子写）；插件启动时读回，重启不丢；`persist: false` 关闭，`storagePath` 可覆盖路径；
- **自动提取**：`agent/turn-stopping` 时按 `memoryAuto` 的 10 轮 / 100 步 / 5 次压缩（任一）阈值提取增量会话消息，成功推进每会话/工作区游标并清零计数，失败保留；批次数超过上限时向更早事件分批，按「scope + 归一化文本」reconcile 去重。`agent/disposed` 可按 `onSessionEnd` 补提取；
- **工具**：`memory_search`（召回查询）、`memory_mark`（改 claim 状态）、`memory_extract_now`（绕过阈值，遵守 `onAgentCall` 的即时增量提取）；
- 本包只保留 store / 算法 / context-strategy / registry / reconcile / http-adapters / persistence / service 等纯核心能力，不引用 DSH 插件上下文。

提取与召回策略：

- **提取策略**：M4b 起 extractor 通过 core 的 `memory-extract` stage 策略（`memory:extract`）运行：transcript 作为 `ContextItem`，提取出的 claims 作为 `add` proposal 的 `claim-draft` item，由 core 校验/commit/trace；未注册策略时回退 `runMemoryExtractor()` 直连；失败通过 trace 的 `strategy-error` 消息 `memory-failed:<message>` 传回；
- **召回策略**：M4c 起 recaller 通过 core 的 `memory-recall` stage 策略（`memory:recall-hits`）运行：query 作为 `ContextItem`，命中作为 `add` proposal 的 `recall-hit` item，由 core 校验/commit/trace；未注册策略时回退 `runMemoryRecaller()` 直连；召回失败仍返回空命中，trace 留下 `memory-recall-failed:<message>`；
- **召回注入**：`memory:recall` phase 在 `agent/pre-step` 里注入；注入的 user 消息带唯一 `id`（否则持久化 session 恢复校验会失败；digest 消息同理）；

配置（由 adapter 的 memory row 读取并传给 `createMemoryService`）：

```ts
{
  scopeKey?: string,
  extractorId?: string,
  recallerId?: string,
  recall?: { enabled?: boolean, limit?: number, budgetTokens?: number, priority?: number },
  extractOnTurnEnd?: boolean,  // 兼容旧开关；默认 true，未显式设置 memoryAuto.enabled 时作为其默认值
  memoryAuto?: {
    enabled?: boolean,
    afterTurns?: number, afterSteps?: number, afterCompressions?: number, afterMinutes?: number,
    onSessionEnd?: boolean, onAgentCall?: boolean
  },
  memoryAutoBatchLimit?: number,    // 原始草稿达到该数时继续向更早批次；默认 12
  memoryAutoBatchMessages?: number, // 单次提取最多消息数；默认 40
  memoryAutoStateDir?: string,      // 默认与 claims.json 同级的 memory-auto/
  persist?: boolean,           // 默认 true
  storagePath?: string         // 默认 <DSH_HOME>/context-engineering/memory/claims.json
}
```
