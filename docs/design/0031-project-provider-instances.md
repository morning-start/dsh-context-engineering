# 0031 · Provider project-scoped 实例按 projectRoot 隔离

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0029](0029-session-provider-instances.md) 后剩余的 Provider project scope 多实例。
- 关系：project-scope provider 现在按 projectRoot 建独立实例和唯一 serverName；per-agent 工具 visibility 仍只隐藏 session-scope 的其他 session 实例，project 实例间的可见性隔离未做。无 UI 变更。

## 1. Lifecycle 变更

`ensureStarted`：

- `context.scope === 'project'` 且 `projectRoot` 非空：
  - key = `<providerId>\0project:<projectRoot>`；
  - 生成唯一 serverName `<id>-<sha256(id\0project:<root>) 前 12 hex>`，总长 ≤ 32；
  - 同 projectRoot 复用已有实例，不重复 start；不同 projectRoot 并行独立。
- session 逻辑保持 [0029](0029-session-provider-instances.md)：key `session:<sid>`，serverName 基于 session key。
- global / skills / 无 projectRoot 的旧调用仍按 provider id 单实例。
- `ProviderRuntimeContext.projectRoot` 已在 [0029](0029-session-provider-instances.md) 由 provider index pre-step 从 agent.cwd/session.cwd 传入；本轮开始被 project-scope 使用。

## 2. Stop / Sweep

- 已有 `stop(id)` 遍历所有实例，因此 `stopProvider('serena')` 会停止全部 project 实例。
- `stopAll` / `idleSweep` 同样遍历所有实例。
- 没有新增 stopProject API；当前 project 实例跟 idle sweep / provider disable / plugin unload 释放（agent 释放只 stopSession，不会停止 project 实例；没有用户引用计数）。

## 3. 修改文件

- `packages/context-provider/src/lifecycle.ts`：projectInstanceKey、instanceServerName（原 sessionServerName 泛化）、ensureStarted 对 project scope key/ServerName 计算。
- `packages/context-provider/test/provider.test.mjs`：project scope 两个 projectRoot 独立实例/唯一 serverName/同 root 复用/stopProvider 停两个 断言。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **154 tests / 0 fail**（153 + 1）；provider **17 pass / 0 fail**。
- 新单测：
  - project-prov（scope=project）C:/p1 与 C:/p2 两次 start → 两个 ready 实例，serverName 不同且格式 `project-prov-<12hex>`；
  - 同 root 再次 start 复用，不新增 starts；
  - stopProvider 返回 true 且 driver.stop 被调两次。
- 既有 session/global/工具限制/direct 测试保持通过。
- 无 UI 变更，未重启沙盒；上一轮 cdp 回归保持有效。

## 5. 已知边界 / 后续

- project 多实例的 per-agent 工具可见性尚未隔离：computeAgentToolDeny 目前只处理 session-scope；project-scope 工具仍可能全部可见，需要类似 own-project vs other-project 过滤（还需 agent cwd → projectRoot 映射）。
- project 实例没有用户引用计数 / agent disposed 时释放；只靠 idle / stop / unload。
- session provider skills 实例隔离、cwd 变化重建、bootstrap 未迁。
- 实际启动 MCP 时 provider 的 cwd 是否传给 mcp host 未在本轮扩展（mcpInputOf 未加 cwd 字段）。
