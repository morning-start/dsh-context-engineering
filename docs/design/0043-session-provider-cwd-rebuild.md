# 0043 · Session Provider cwd 变化时重建

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0029](0029-session-provider-instances.md) 后剩余的 session provider cwd 变化重建。
- 关系：lifecycle ensureStarted 对 session-scope 记录保存归一化 projectRoot；同 session 以不同 root 再次 ensure 时先 stop 旧实例再 start 新实例；无 UI 变更。

## 1. 行为

`ProviderLifecycleManager.ensureStarted`：

- 从 context.projectRoot（如有）计算 `normalizeProjectRoot` 的 `normalizedContextRoot`；
- 所有 scoped（session 或 project）effectiveContext.projectRoot 都写归一化值（之前 session 保留原值）；
- 在 scope 校验后：
  - 若 sessionId 存在，record.state=ready，且 normalizedContextRoot 非空，且 record.context.projectRoot 非空、归一化后不同：
    - 调 `stopRecord(id, record)` 停掉旧实例（driver.stop 使用旧 context）；
  - 之后如果 ready 返回；
  - 再进入正常 start（新 projectRoot）。
- 只有新 context 明确提供 projectRoot 时才判断变化；后续 ctx 没带 root 的调用仍复用旧实例。
- 起始中的 pending 不会因新 root 立即中断（仍复用 pending；后续需 cancel/rebuild 加强）。

## 2. 修改文件

- `packages/context-provider/src/lifecycle.ts`：normalizedContextRoot、effectiveContext 写归一化 root、ready 时 root 变化 stopRecord。
- `packages/context-provider/test/provider.test.mjs`：session-scoped 测试增加 s1 从 `C:/p1` 到 `C:/p1-moved` 的重建断言（starts 3、stops 1，旧 context root c:/p1，新 start root c:/p1-moved；随后 stopSession/ s2 stop 计数更新）。
- 文档：本文件、README、migration-status。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **160 tests / 0 fail**（无新增 test 数量）；provider **23 pass**。
- 既有 session 独立实例工具 visibility、project 实例、bootstrap 测试保持通过。
- 新断言：
  - s1 初始 projectRoot C:/p1 ready；
  - s1 以 `C:/p1-moved` 再 start → 旧实例 stop 一次（context.projectRoot 归一化 c:/p1），新 start 使用 c:/p1-moved；
  - 之后 stopSession s1/s2 计数与 ready 数正确。
- 无 UI 变更，未重启沙盒。

## 4. 边界 / 后续

- skills 的 per-session 注册/重建仍未做（当前 driver skills 注册走 host root，不是 session-scope 专属）；session provider cwd 变化只重建 MCP 实例，不重建 skills。
- starting 中收到新 root 尚未触发取消后重建；无 cwd 变变化检测的定时器。
- 仍有 bootstrap install auth、真实 Agent scope restrict E2E、direct 在线重启等未迁。
