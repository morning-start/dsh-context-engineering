# @morning-start/dsh-context-core

Context Engineering 的 row 1，提供 `contextCore` 服务：

- 注入契约：`Injection` / `makeInjection` / `mergeInjections` / `applyInjections`
    - 合并规则与旧 context-forge 一致：priority 降序（稳定）→ slot 去重 → 共享预算截断（整条丢弃，不切半条）
    - 可按 `message.source.kind` 推导类别（`dsh-context-memory` → `memory`）并执行来源配额；超配额整条丢弃，`reason: 'quota'`
    - `applyInjections` 按 `placement` 把注入消息插进本步新认领的消息（`prepend` / `after-claimed` / `append`）
- single-writer 仲裁：`WriterRegistry`（每个会话一个压缩 writer、一个 memory writer）；`acquire` 是注册期 owner 仲裁（返回 `created`），`beginLease` 是执行期 lease（同 owner 并发执行返回 `busy`，`end()` 不触碰 claim）；全局 `*` 与 session claim 跨 owner 互斥
- 冲突插件清单：`detectCompetingPlugins`（`dsh-headroom`、`dsh-active-compression`、旧 `dsh-context-forge` / `dsh-context-enhance` 等）
- 统一 `agent/pre-step` 管线：`registerPhase({ id, order, run })`，phase 返回 `{ injections }`，由 core 统一排序、预算、去重、插入。
- Context 策略管线：`core.context.registerStrategy()` / `run()`；策略返回 `ContextProposal`，core 负责原文入 Store、proposal 校验、预算、commit 和 trace。
- `context_retrieve` 工具：按稳定 id 读取 Store 中的原文；读取时校验当前 session scope。
- 会话观测：`lastUsage(sessionId)` 与 `lastBudget(sessionId)` 返回最近一次 pre-step 的真实 usage 与预算快照（`limitTokens` / `usedTokens` / `remainingTokens` / `bySource` / `byCategory` / `quotas`）。

数据面插件（压缩、记忆）通过 `ctx.inject(['contextCore'], ...)` 或 `ctx.get('contextCore')` 拿到服务后 `registerPhase()`；不要自己再注册 `agent/pre-step` 写消息。

配置：

- `injectionBudgetTokens`（默认 4000，正数；估算值，非真实 token）；
- `injectionQuotas`（按来源类别的可选配额，如 `{ memory: 800, compression: 1200 }`）：与总预算同时生效，未配置的类别只受总预算约束；
- `strategyPackages`（字符串数组，默认空）：显式加载的社区策略包 specifier，支持包名、绝对/相对路径和 URL；由 strategy loader 校验后注册进 `context` 管线。
