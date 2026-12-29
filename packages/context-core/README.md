# @morning-start/dsh-context-core

宿主无关的 Context Engineering 核心，提供 `contextCore` 服务；DSH 的 row 入口、`agent/pre-step` 监听和工具注册在 `@morning-start/dsh-context-dsh-adapter`：

- 注入契约：`Injection` / `makeInjection` / `mergeInjections` / `applyInjections`
    - 合并规则与旧 context-forge 一致：priority 降序（稳定）→ slot 去重 → 共享预算截断（整条丢弃，不切半条）
    - 可按 `message.source.kind` 推导类别（`dsh-context-memory` → `memory`）并执行来源配额；超配额整条丢弃，`reason: 'quota'`
    - `applyInjections` 按 `placement` 把注入消息插进本步新认领的消息（`prepend` / `after-claimed` / `append`）
- single-writer 仲裁：`WriterRegistry`（每个会话一个压缩 writer、一个 memory writer）；`acquire` 是注册期 owner 仲裁（返回 `created`），`beginLease` 是执行期 lease（同 owner 并发执行返回 `busy`，`end()` 不触碰 claim）；全局 `*` 与 session claim 跨 owner 互斥
- 冲突插件清单：`detectCompetingPlugins`（`dsh-headroom`、`dsh-active-compression`、旧 `dsh-context-forge` / `dsh-context-enhance` 等）
- pre-step 阶段管线：`registerPhase({ id, order, run })`，phase 返回 `{ injections }`，由 core 统一排序、预算、去重、插入；`applyPreStep(PreStepInput)` 接收宿主无关的一次 turn 输入，DSH adapter 负责事件解码。
- Context 策略管线：`core.context.registerStrategy()` / `run()`；策略返回 `ContextProposal`，core 负责原文入 Store、proposal 校验、预算、commit 和 trace。
- `context_retrieve` / `context_search` 工具由适配层注册；工具定义不在 core 内。
- 会话观测：`lastUsage(sessionId)` 与 `lastBudget(sessionId)` 返回最近一次 pre-step 的真实 usage 与预算快照（`limitTokens` / `usedTokens` / `remainingTokens` / `bySource` / `byCategory` / `quotas`）。

数据面适配 row（压缩、记忆）使用适配层的 plugin context 拿到 `contextCore` 后 `registerPhase()`；不要自己再注册 `agent/pre-step` 写消息。核心算法/引擎不接收 DSH plugin context。

配置：

- `injectionBudgetTokens`（默认 4000，正数；估算值，非真实 token）；
- `injectionQuotas`（按来源类别的可选配额，如 `{ memory: 800, compression: 1200 }`）：与总预算同时生效，未配置的类别只受总预算约束；
- `strategyPackages`（字符串数组，默认空）：显式加载的社区策略包 specifier，支持包名、绝对/相对路径和 URL；由适配层用 strategy loader 校验后注册进 `context` 管线。
