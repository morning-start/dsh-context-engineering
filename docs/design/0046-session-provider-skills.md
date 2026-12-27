# 0046 · Session Provider 使用 agent-scoped skills registry

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0043](0043-session-provider-cwd-rebuild.md) 后剩余的 session Provider skills 注册隔离。
- 关系：bootstrap/工具可见性不影响；ProviderRuntimeContext 新增 `skills`；driver 优先使用 context.skills；provider index pre-step 把 agent binding scope.ctx.skills 传给 session-scope provider start。无 UI 变更。

## 1. RuntimeContext / Driver

- `ProviderRuntimeContext.skills?: unknown`：可选 agent-scoped skills registry（来自 `createScope(ctx, agent).ctx.skills`）。
- Driver `start` 对 hasSkills provider：
```
const skills = (context.skills !== undefined ? context.skills : getService(ctx,'skills')) as SkillsServiceLike | undefined
```
- 有 context.skills 时完全不调用/不要求 root skills 服务；registerDeclaredSkills 仍按原 pack skills 清单注册（skill registration 的 source/provider/path 等不变）。
- stop handle 的 skillDisposers 仍负责注销。

## 2. Provider index pre-step

- 在 started tasks 之前先 `ensureAgentBinding(agent)`（createScope）。
- AgentBinding.scope.ctx 类型增加 `skills?: unknown`（dsh-scope.d.ts 同步）。
- 对 `pack.manifest.scope === 'session'` 且 binding scope.ctx.skills 非空：
  - startProvider context 增加 `skills: agentBinding.scope.ctx.skills`；
  - 否则保持旧逻辑（driver 用 root skills）。
- 因此 session provider 的 skills 注册进入该 agent 自己的 scope（与 createScope 生命周期一致）；cwd 变化重建实例时 stop handle 会先 dispose 旧 skills，新 start 再注册。
- 非 session provider（skills / global / project）不使用 scoped skills override。

## 3. 修改文件

- `packages/context-provider/src/lifecycle.ts`：ProviderRuntimeContext.skills?。
- `packages/context-provider/src/driver.ts`：context.skills 优先于 root skills service。
- `packages/context-provider/src/index.ts`：AgentBinding.scope.ctx.skills 类型；pre-step 提前 ensureAgentBinding；session start 传 skills。
- `packages/context-provider/src/dsh-scope.d.ts`：scope.ctx.skills 类型。
- `packages/context-provider/test/provider.test.mjs`：driver 使用 context scoped skills 注册/注销、root skills 未访问 的测试。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **162 tests / 0 fail**（161 + 1）；provider **25 pass**。
- 新测试：
  - 临时 skill 目录 SKILL.md；pack scope=session skills=[dir]；
  - driver.start(context.skills=scopedSkills) → ok，scopedSkills.register 收到 scoped-skill；
  - root ctx.get('skills') 未被调用；
  - driver.stop → scopedSkills disposer 触发 unregistered=['scoped-skill']。
- 既有 skills 测试（skills provider 用 root registry）保持通过。
- 无 UI 变更，未重启沙盒。

## 5. 边界 / 后续

- 仅 session-scope provider 传 scoped skills；project/global skills 仍走 root skills（per-agent project skill isolation 未做）。
- 依赖真实 DSH createScope(ctx,agent).ctx.skills 存在；若不存在 fallback 到 root skills（无 scoped override）——真实 Agent E2E 未做。
- Bootstrap userQuestions/uv 安装授权、非 CodeGraph 专门 refresh、真实 Agent scope restrict E2E、direct 在线重启仍未迁。
