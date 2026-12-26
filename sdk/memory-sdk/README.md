# @morning-start/dsh-context-memory-sdk

记忆提取 / 召回算法作者面向的契约 SDK：

- Claim 形状与状态：`fact | rule | antipattern | preference | pattern`，`observed | candidate | semantic | invalidated | stale | disputed`
- 只读端口 `ClaimStorePort`（`list` / 可选 `get`），写入归引擎
- 提取器契约：`MemoryExtractor` / `defineMemoryExtractor` / `runMemoryExtractor`
- 召回器契约：`MemoryRecaller` / `defineMemoryRecaller` / `runMemoryRecaller`
- 召回输入可带 `graph`（`edges` / `nodes` 快照）；`ClaimSupport` 可带 `edgeId` / `nodeId` 图锚点；`RecallHit` 可带可选的 `signals`、`intentSignals`、`verification` 元数据，供上层意图重排与原文验证复用
- `isClaimVisible`：`scopeKey === '*'` 对所有 scope 可见，否则精确匹配

边界：不 import 宿主、不 import 引擎、不含内置算法。
