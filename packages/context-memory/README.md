# @morning-start/dsh-context-memory

Context Suite 的 row 3，提供 `contextMemory` 服务，并在 `contextCore` 上注册 `memory:recall` phase（order 20）：

- **claim store**（v0 进程内 `InMemoryClaimStore`）：`list` / `get` / `put` / `update` / `mark` / `delete`；`scoreKey '*'` 对所有 scope 可见
- **提取器注册表** + 内置 `ruled-extractor` v1：确定性、离线；只从 user 消息里按指令词（必须/记得/不要/…）提取 claim
- **召回器注册表** + 内置 `lexical-recall` v1：ASCII 词 + 中文 bigram 重叠打分，过滤非 active claim，限条数 + 预算
- **召回注入**：`recallInjection()` 生成 `slot: memory:recall` / `kind: dsh-context-memory` / `priority: 20` / `placement: append` 的注入，由 core 统一仲裁
- **single-writer**：`claimWriter()` / `releaseWriter()` 占用 memory writer

## 当前未接线

v0 的 store 是进程内的，**重启即丢**；**尚未**在 turn 结束时自动提取（`agent/turn-stopping` 还没接），也**尚未**注册 `memory_search` / `memory_mark` 等工具。持久化与自动提取从 `dsh-context-forge` 迁移后接上。

配置：`{ scopeKey?, extractorId?, recallerId?, recall?: { enabled?, limit?, budgetTokens?, priority? } }`。
