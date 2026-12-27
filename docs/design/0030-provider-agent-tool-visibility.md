# 0030 · Provider per-agent 工具可见性（session-scope）

- 日期：2026-12-27
- 状态：实现并通过单测/既有 UI 回归
- 触发：补 [0029](0029-session-provider-instances.md) 留下的 per-agent 工具可见性隔离；在 session-keyed 实例 + 唯一 serverName 基础上应用 agent-scope tools.restrict。
- 关系：需要 DSH `@deepseek-ai/dsh-scope` 的 `createScope(ctx, agent)` 生成 agent 作用域；加入 peerDependency 并动态 import（失败则跳过，不影响 provider 启动）。无 UI 变更。

## 1. 纯函数 `computeAgentToolDeny`

新增 `packages/context-provider/src/tool-visibility.ts`，导出 `computeAgentToolDeny({agentId,allTools,instances,denyOf})`：

- 取 `scope='session'` 且 `state='ready'` 的实例；
- ownInstances = sessionId === agentId；
- 对每个非 own 的 session 实例，前缀 `mcp__<serverName>__`（serverName 来自 0029 唯一实例名），把 allTools 里匹配该前缀的工具全部加入 deny；
- 对 own 实例，把 manifest `tools.deny` 的原始名转为 `mcp__<own serverName>__<raw>` 加入 deny；
- 去重排序返回；非 session 工具 / 非 MCP 工具不动。
- 不包含 own 的正常工具。

## 2. 插件接线（provider index）

- apply 中动态 `import('@deepseek-ai/dsh-scope')`，取 `createScope`；加载失败返回 undefined 并 fail-open。
- `agentBindings: Map<agentId, {agent, scope, restrictDispose, denyKey}>`：
  - `agent/created`：`ensureAgentBinding(agent)`（createScope(ctx,agent)）后 refresh all；
  - `agent/pre-step`（enter 且 start 完成）：ensure binding + refresh all；
  - `agent/disposed`：stopSession(sessionId) 后 release binding（先 lift restriction，再 scope.dispose）并 refresh others；
  - idleSweep 后 refresh all。
- `refreshAgentBinding(agentId, agent, binding)`：
  - root tools (`getService(ctx,'tools')`) 的 `getAll(agent)` 取得当前 allTools；
  - `service.lifecycle.instancesSnapshot()` 取全部实例；`computeAgentToolDeny` 计算 deny；
  - `binding.scope.ctx.tools.restrict({ deny })` 应用到 agent scope；key 不变时不重复；deny 为空时 dispose 旧 restrict。
  - restrict/scope 失败静默 continue；不阻塞 provider start。
- `ProviderToolsApiLike` 扩 `getAll?(scope?: unknown)`。
- package.json：context-provider 增 peerDependencies `@deepseek-ai/dsh-scope: ^0.3.0-rc.3`；新增 `src/dsh-scope.d.ts` 供类型声明。

## 3. 行为

- session A 的 agent 只保留自己 session 实例的 MCP 工具（以及非 session 的全局/项目工具）；其他 session 实例的 `mcp__<unique>__*` 全部 deny。
- 自己的 manifest tools.deny 依然生效（context-mode 的 ctx_upgrade/ctx_doctor）。
- 没有 session 实例或 agent 不在 session 时，deny 为空，不额外限制。
- 根 scope 的 tools.deny 合并限制仍在（0021）；本层是 agent-scope 增量限制。

## 4. 修改文件

- `packages/context-provider/src/tool-visibility.ts`（新）：computeAgentToolDeny。
- `packages/context-provider/src/index.ts`：动态 scope import、bindings、agent 生命周期事件、refresh、调用纯函数、导出。
- `packages/context-provider/src/service.ts`：ProviderToolsApiLike.getAll?。
- `packages/context-provider/src/lifecycle.ts`：ProviderInstance.sessionId?（view 从 context 暴露）。
- `packages/context-provider/package.json` / `src/dsh-scope.d.ts`：scope peer 与类型声明。
- `packages/context-provider/test/provider.test.mjs`：computeAgentToolDeny 单测（own/other/starting/non-MCP）。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **153 tests / 0 fail**（152 + 1）；provider **16 pass / 0 fail**。
- 单测：s1/s2 两个 ready session 实例 + s3 starting；allTools 含 own/secret、other/second、read；denyOf context-mode ['secret'] → s1 deny = own secret + all s2 MCP tools（不含 own 正常工具/read/s3 starting）；无实例 agent 返回 []。
- 沙盒重启 + cdp-verify 全链路通过（23 卡、设置、Provider 详情等），`Runtime.exceptionThrown=[]`；本轮无 UI 改动。
- 真 agent scope restrict 的动态 import/createScope 路径未用真实 Agent 单测（需要 DSH @deepseek-ai/dsh-scope 运行时）；纯函数与事件接线已通过 provider 插件加载/回归验证。

## 6. 边界 / 后续

- scope 动态 import 在非 DSH 运行时不可用会 fail-open（无 agent 级限制），但插件加载不失败。
- 未按 disabled provider 隐藏工具、未做 projectRoot 多实例；session skills/cwd 重建、bootstrap 仍未迁。
- 需要真实 DSH session 做 E2E 验证 agent-scope restrict 是否按工具列表准确生效（本沙盒 UI 无活跃 session agent 驱动 provider）。HTTP embedding/rerank Web UI 配置仍未做。
