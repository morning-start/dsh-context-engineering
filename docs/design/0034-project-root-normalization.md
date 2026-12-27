# 0034 · Project root 路径归一化（实例 key / 工具可见性）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0031](0031-project-provider-instances.md)/[0032](0032-project-agent-tool-visibility.md) 留下的 project 路径大小写/分隔符匹配细节。
- 关系：无 UI/API 变更；只影响 project scope 的实例 key/serverName 与 per-agent 项目可见性比较。

## 1. 归一化规则

新增 `normalizeProjectRoot(value)`（从 lifecycle 导出）：

1. trim；
2. 反斜杠统一为正斜杠；
3. 去掉末尾多余 `/`（保留根 `/`）；
4. Windows (`process.platform === 'win32'`) 转小写；其它平台保持大小写（Unix 大小写敏感）。

## 2. 使用处

- lifecycle `ensureStarted` project scope：
  - 对 `context.projectRoot` 先 normalize 再生成 project instance key 与唯一 serverName；
  - effectiveContext.projectRoot 也写回归一化后的值，使 ProviderInstance.projectRoot 一致；
  - 因此 `C:/p1`、`c:\p1\` 复用同一 project 实例（Windows）。
- tool-visibility `computeAgentToolDeny`：
  - 对每个 project instance.projectRoot 和 input.agentProjectRoot 都 normalize 后比较；
  - 工具可见性 own-project 判定在同路径不同大小写/分隔符下稳定。

## 3. 修改文件

- `packages/context-provider/src/lifecycle.ts`：export normalizeProjectRoot、ensureStarted projectRoot/effectiveContext 归一化。
- `packages/context-provider/src/tool-visibility.ts`：project-root 比较归一化。
- `packages/context-provider/test/provider.test.mjs`：
  - project 实例测试增加 `c:\p1\` 变体复用断言；
  - project 工具可见性测试 agentProjectRoot 使用 `c:\p1\` 变体验证。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **155 tests / 0 fail**（无新增 test 数量，新增断言）；provider **18 pass / 0 fail**。
- 既有 project instances/serverName/tool visibility 测试保持通过；新增断言确认：
  - `C:/p1` 与 `c:\p1\` 得到同一 project serverName、不重复 start；
  - agent cwd 变体仍匹配 own project（deny 结果与之前相同）。
- 无 UI 变更，未重启沙盒；上一轮 CDP 保持有效。

## 5. 边界 / 后续

- 仅字符串归一化，不做 realpath/symlink 解析；不同盘符或映射路径不相等。
- 真实 DSH Agent scope restrict E2E、session skills/cwd 重建、bootstrap、direct 在线重启验证仍未迁。
