# 0032 · Project-scope 实例的 per-agent 工具可见性

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0031](0031-project-provider-instances.md) 后剩余的 project 实例工具可见性。
- 关系：在 [0030](0030-provider-agent-tool-visibility.md) 的 session 可见性基础上，按 agent 的 cwd/projectRoot 隐藏其他项目的 MCP 工具并应用自己项目的 tools.deny。无 UI 变更。

## 1. ProviderInstance 暴露 projectRoot

`ProviderInstance` 新增 optional `projectRoot`（从 record.context.projectRoot 暴露）；lifecycle view 输出。此字段由 provider pre-step 在 [0029](0029-session-provider-instances.md) 传入的 agent cwd 而来。

## 2. computeAgentToolDeny 扩展

`computeAgentToolDeny({agentId, allTools, instances, agentProjectRoot?, denyOf})`：

- 原 session 逻辑不变（own session 保留 + own tools.deny；其他 session MCP 前缀全部 deny）。
- 新增（仅当 `agentProjectRoot` 非空时）：
  - 取 `scope='project'` 且 `state='ready'` 的实例；
  - own project = projectRoot === agentProjectRoot；
  - 对其他 project 实例的 `mcp__<serverName>__*` 工具全部 deny；
  - 对 own project 实例应用 manifest tools.deny（`mcp__<serverName>__<raw>`）；
  - 非 project / 非 MCP 工具不受影响；
  - 未提供 agentProjectRoot 时跳过 project 隔离（keep old behavior）。
- 返回去重排序 deny 列表。

## 3. Provider index 接线

`refreshAgentBinding` 中：

```ts
const agentProjectRoot = cwdOfAgent(agent)
const denyList = computeAgentToolDeny({
  agentId, allTools,
  instances: service.lifecycle.instancesSnapshot(),
  ...(agentProjectRoot !== undefined ? { agentProjectRoot } : {}),
  denyOf: ...
})
```

agent binding 仍在 agent/created、pre-step、agent/disposed、idleSweep 时 refresh；scope ctx tools.restrict 应用合并 deny（session + project）。

## 4. 修改文件

- `packages/context-provider/src/lifecycle.ts`：ProviderInstance.projectRoot 字段 + view。
- `packages/context-provider/src/tool-visibility.ts`：agentProjectRoot 输入 + project instance 过滤/own deny。
- `packages/context-provider/src/index.ts`：refreshAgentBinding 传 agentProjectRoot。
- `packages/context-provider/test/provider.test.mjs`：新增 computeAgentToolDeny project p1/p2 测试。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **155 tests / 0 fail**（154 + 1）；provider **18 pass / 0 fail**。
- 单测：project-prov p1/p2 两 ready 实例，pj1 own/blocked、pj2 other/second、read；agentProjectRoot='C:/p1'，denyOf project-prov ['blocked'] → deny = pj1 blocked + pj2 other + pj2 second；不含 pj1 own / read；不传 agentProjectRoot → deny=[]。
- 既有 session computeAgentToolDeny、lifecycle provider 测试保持通过。
- 无 UI 变更，未重启沙盒；上一轮 CDP 保持有效。

## 6. 边界 / 后续

- session 实例与 project 实例的 own project 映射依赖 cwdOfAgent 原样字符串；路径大小写/归一化/不同分隔符可能不匹配（后续可规范化 realpath）。
- 仅工具可见性，不改变 project 实例生命周期（仍无引用计数/释放）。
- 真实 DSH Agent scope restrict E2E 未做；Provider bootstrap、HTTP embedding/rerank UI、session skills/cwd 重建未迁。
