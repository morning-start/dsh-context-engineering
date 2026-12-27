# 0053 · Project/global shared Provider 的 agent-scoped skills

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0046](0046-session-provider-skills.md) 后剩余的 project/global provider skills 隔离。
- 关系：shared provider（project/global）MCP 实例仍共享，但技能注册改为在请求 agent 的 scoped skills registry 内按 agent 注册；不改变 root skills 旧路径（无 scoped skills 时）。无 UI 变更。

## 1. driver

- `registerDeclaredSkills` 改为 export，供 provider index 按 agent 复用同一注册/解析逻辑。
- `ProviderRuntimeContext.skipSkills?: boolean`：shared provider 用 scoped skills 时 driver 只启动 MCP，不在 root/第一个 agent 直接注册技能。
- hasSkills 且 skipSkills=true → driver 跳过 register，返回 ready（含 mcp handle）不报 skills-service-unavailable。

## 2. provider index pre-step

- AgentBinding 新增 `scopedSkills: Map<providerId,{root,disposers}>`。
- 对 `scope === 'project' || 'global'` 且 manifest.skills 非空且 agentBinding.scope.ctx.skills 有 register 的 pack：
  - startProvider context 传 `skipSkills:true`；
  - tasks settle 后，如生命周期 stateOf(id)==='ready'：
    - root 计算：project 用 providerRoot（bootstrap根系），global 用 undefined；
    - 已注册且 root 相同 → 跳过；
    - root 变化（project cwd 变化）→ 先 dispose 旧 scoped skills 再重新注册；
    - 调 exported registerDeclaredSkills(pack, scopedSkills, disposers, debug)，记录到 AgentBinding.scopedSkills；
    - 注册失败 dispose partial + warn，不影响 turn。
- 没有 scoped skills registry 时保持旧行为（driver 用 root skills）。
- `releaseAgentBinding`（agent/disposed）现在在 scope.dispose 前先 dispose 所有 scopedSkills disposers 并清空 map。

## 3. 修改文件

- `packages/context-provider/src/lifecycle.ts`：ProviderRuntimeContext.skipSkills?。
- `packages/context-provider/src/driver.ts`：export registerDeclaredSkills；skipSkills 跳过注册。
- `packages/context-provider/src/index.ts`：AgentBinding.scopedSkills；pre-step useScopedSkills/skipSkills；tasks 后按 agent 注册/重建；release 清理。
- `packages/context-provider/test/provider.test.mjs`：scoped skills driver 测试增加 skipSkills 不注册、直接 registerDeclaredSkills 注册断言。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **165 tests / 0 fail**（无新增 test 数量）；provider **28 pass**。
- 测试断言：
  - driver.start(context.skills, skipSkills:true) → ok，scoped registration 计数不变；
  - 直接 `registerDeclaredSkills(pack, scopedSkills, disposers,false)` → names=['scoped-skill']，注册计数增加；
  - disposers 调用后注销。
- 既有 session skills/root skills/direct/bootstrap/实例测试保持通过。
- 无 UI 变更，未重启沙盒；真实 DSH createScope(agent).ctx.skills E2E 仍未做。

## 5. 边界 / 后续

- scoped skills 注册依赖真实 createScope scope.ctx.skills；若不存在 fallback root（shared provider 仍 root 注册）。
- skill 'name' 入口只验证存在性，不注册 source；与 driver 原逻辑一致。
- shared provider root 变化时只重注册技能，MCP 仍由 lifecycle 的 bootstrapping 处理（project provider 实例按 root key；global provider 单实例）。
- 仍需：真实 Agent E2E、bootstrap userQuestions 多选项、非-CodeGraph refresh、direct restart E2E。
