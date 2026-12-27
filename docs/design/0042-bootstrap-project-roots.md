# 0042 · Bootstrap 项目根解析（git / Serena root）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0037](0037-provider-bootstrap-core.md)/[0041](0041-bootstrap-refresh.md) 后的 bootstrap 根查找：CodeGraph/Sidegraph/CocoIndex 使用最近 git 根，Serena 使用 `.serena/project.yml` 或 `.git` 根。
- 关系：pre-step 对 bootstrap provider 解析项目根后同时用于 bootstrap ensure 和 provider start context.projectRoot；因此 project-scope 实例键/serverName 也使用该根。无 UI 变更。

## 1. roots.ts

- `findGitRoot(start, exists?)`：从 `resolve(start)` 向上最多 100 层，返回第一个存在 `.git`（目录或文件）的目录；找不到返回 undefined。
- `findSerenaRoot(start, exists?)`：向上找 `.serena/project.yml` 或 `.git`，返回第一个；找不到返回 undefined。
- `resolveBootstrapRoot(providerId, start, exists?)`：
  - codegraph / sidegraph / cocoindex-code → findGitRoot(start) ?? start；
  - serena → findSerenaRoot(start) ?? start；
  - 其他 → start。
- exists 可注入（测试）；真实默认 `existsSync`。

## 2. Provider index pre-step

对每个 pack：

```text
providerRoot = (bootstrapId && baseProjectRoot)
  ? resolveBootstrapRoot(bootstrapId, baseProjectRoot)
  : baseProjectRoot
```

- bootstrap.get/ensure 用 providerRoot；
- startProvider context.projectRoot 用 providerRoot；
- 非 bootstrap provider 仍用 agent cwd。
- direct session/project instance key 使用已有 normalizeProjectRoot；现在项目级 key 基于 git/Serena 根，而不是 cwd 子目录。

## 3. 修改文件

- `packages/context-provider/src/roots.ts`（新）：findGitRoot/findSerenaRoot/resolveBootstrapRoot。
- `packages/context-provider/src/index.ts`：导出 roots；pre-step providerRoot 解析并传给 bootstrap/startProvider。
- `packages/context-provider/test/provider.test.mjs`：roots 单测（git 根、Serena marker 根、无 marker 回退 start）。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **160 tests / 0 fail**（159 + 1）；provider **23 pass**。
- 新测试：
  - 临时 repo/packages/nested + repo/.git → codegraph/sidegraph/cocoindex/serena 都解析到 repo；
  - plain/child + plain/.serena/project.yml → serena 解析到 plain，codegraph 无 .git 回退 cwd（plain/child）。
- 既有 bootstrap/实例/工具可见性测试保持通过。
- 无 UI 变更，未重启沙盒。

## 5. 边界 / 后续

- git worktree/submodule 的 `.git` 文件未特殊解析（只按存在返回该目录）；
- 无 realpath/symlink；不同盘符/映射路径不归一；
- 其它 bootstrap 安装授权/refresh、真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启仍未迁。
