# 0029 · Provider session-scoped 实例：按 session 独立启动 / 唯一 serverName / 释放

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：继续迁移 Provider per-session 生命周期（round 13）；本轮先完成 session-scope provider 的多实例、唯一 MCP serverName、按 session 停止与 agent/disposed 清理。
- 关系：仍使用现有 tools.restrict 合并 deny（本轮把 deny 前缀改为实例 serverName）；per-session 工具可见性隔离/allow-list 尚未实现。无 UI 变动。

## 1. 生命周期实例键

`ProviderLifecycleManager`：

- 对 `context.scope === 'session'` 且 `sessionId` 非空：
  - key = `<providerId>\0session:<sessionId>`；
  - 每 session 一个独立 `InstanceRecord`；
  - 自动生成唯一 serverName：`<prefix>-<sha256(providerId\0sessionId) 前 12 hex>`，总长 ≤ 32（来自 lighten `sessionServerName` 思路）；
  - context.serverName 写入实例 context。
- 非 session 或无 sessionId：仍按 provider id 单实例（保留 global/project 旧行为）。
- `instancesSnapshot()` 新增：返回所有实例（含多个 session）。
- `snapshot()` 保持 per-provider 代表实例（ready > starting > first），供现有 status/UI 兼容；
- `stateOf(id)` 代表实例 state；`ensureStarted` 单飞 pending 按实例 key（不同 session 可并行启动）。
- `ProviderInstance` 新增 optional `instanceKey` / `serverName`。

## 2. Driver / MCP serverName

- `mcpInputOf(pack, serverName?)` 支持 serverName 覆盖；`startMcp` 使用 `context.serverName`，session 实例向 `mcpClientHost.mount` 传的唯一 serverName（否则 manifest id）。
- mcpClientHost 的不同 session MCP 工具前缀因此为 `mcp__<unique>__*`，不会在同一 serverName 上冲突。
- session provider 若有 skills：本轮的 skills 注册逻辑仍按 pack manifest 原样（builtin context-mode 没有 skills；带 skills 的 session provider 的实例隔离后续需完整 host 能力）。

## 3. 停止 / 清理

- `stop(id)`：停止该 provider 的所有实例（不再只一个）；任一 ready 返回 true。
- `stopSession(sessionId)` 新 API：停止该 session 的所有 session-scope 实例，返回停止的 provider id 去重列表。
- `stopAll` / `idleSweep`：遍历所有实例记录，按实例 stop；返回 provider id 去重列表。
- provider plugin index：
  - `agent/disposed` listener：取 agent.id（或 agent.session.id），调用 `service.stopSession(sessionId)`；释放该 session 的 session-scope 实例。
  - `agent/pre-step` 的 startProvider context 增加 `projectRoot`（从 agent.cwd / session.cwd / workingDirectory 取，供未来与 lighten 的 cwd 语义对齐；当前实例键仅用 sessionId）。
- `ProviderService.refreshRestrictions()`：使用 `lifecycle.instancesSnapshot()`，对每个 ready 实例取其 `serverName ?? id` 作为错误前缀（`mcp__<serverName>__<deny>`），因此 session 实例的 tools.deny 仍可匹配；但该 restrict 仍在 host 根 tools 上下文，**没有 per-session allow/visibility 隔离**。

## 4. 修改文件

- `packages/context-provider/src/lifecycle.ts`：InstanceRecord key/providerId/serverName；session key/serverName helper；ensureStarted 多实例/pending 按 key；representative view/instancesSnapshot；stop/stopSession/stopAll/idleSweep 遍历所有实例。
- `packages/context-provider/src/driver.ts`：mcpInputOf serverName 参数；startMcp 使用 context.serverName。
- `packages/context-provider/src/service.ts`：stopSession、instancesSnapshot 的 deny 前缀。
- `packages/context-provider/src/index.ts`：isObject/cwdOfAgent；pre-step projectRoot；agent/disposed cleanup。
- `packages/context-provider/test/provider.test.mjs`：新增 session provider 两 session 独立实例、唯一 serverName、复用同 session、stopSession s1 只停 s1、tools.deny 使用 unique prefix 断言。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **152 tests / 0 fail**（151 + 1）；provider **15 pass / 0 fail**。
- 新测试：session-prov 的 s1/s2 启动 → 两个 ready 实例，serverName `session-prov-<12hex>` 不同且与 handle 一致；同 session 再 start 复用不新起；tools.restrict 收到 `mcp__<s1 serverName>__secret` 与 s2 前缀；stopSession('s1') 只停 s1 并返回 ['session-prov']，s2 保持 ready；stopSession('s2') 再停。
- 既有 provider 测试（global/project lazy start/scope mismatch/idle/direct/tools.deny/skills）保持通过。
- 无 UI 变更，未重启沙盒；上一轮 CDP 保持有效。

## 6. 已知边界 / 后续

- 还不是完整的 per-session 工具可见性隔离：没有按 agent 的 `tools.restrict(allow/deny)` 做 own/all-instance 过滤，也没有未启用 Provider 的工具隐藏；当前 tools.deny 仍是根 scope 合并 deny，只在前缀上适配 unique serverName。
- project scope 仍按 id 单实例（未按 projectRoot 多实例）；session provider 的 skills 可见性、cwd 重建、bootstrap 未迁。
- sessionProviders 仍返回按 provider 汇总的 status（representative），未暴露每个 session 实例详细状态；UI 仍只显示单状态。
- 仍需迁：per-session 工具可见性、Provider bootstrap、可选的 embedding/rerank UI；下一步可在现有实例 key/serverName 基础上加 agent-scope restrictions。
