# @morning-start/dsh-context-memory-sdk

记忆提取 / 召回算法作者面向的契约 SDK：

- Claim 形状与状态：`fact | rule | antipattern | preference | pattern`，`observed | candidate | semantic | invalidated | stale | disputed`
- 只读端口 `ClaimStorePort`（`list` / 可选 `get`），写入归引擎
- 提取器契约：`MemoryExtractor` / `defineMemoryExtractor` / `runMemoryExtractor`
- 召回器契约：`MemoryRecaller` / `defineMemoryRecaller` / `runMemoryRecaller`
- `isClaimVisible`：`scopeKey === '*'` 对所有 scope 可见，否则精确匹配

边界：不 import 宿主、不 import 引擎、不含内置算法。
