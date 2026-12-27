# 0048 · Bootstrap 安装后的 PATH 刷新

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0047](0047-bootstrap-uv-install.md) 后，uv 安装器更新 shell profile 但当前 DSH 进程 PATH 不会立即生效。
- 关系：install() 成功后刷新 process.env PATH；不改变安装命令/按钮；无 UI 变更。

## 1. prependPathDirs

导出 `prependPathDirs(pathValue, dirs, exists?)`：

- 按平台 delimiter 拆分非空项；
- Windows 忽略大小写去重，其他平台保持大小写；
- 只加入 exists(dir) 的目录；
- 保持 dirs 传入顺序在 PATH 最前；已有目录不重复追加。

## 2. refreshInstallPath

`install()` 成功执行固定安装命令后调用 `refreshInstallPath()`：

- 候选：`~/.local/bin`、`~/.cargo/bin`（uv 官方 installer 常见位置）；
- 仅当目录存在且不在 PATH 时前插；
- 修改 `process.env.PATH`，Windows 下若存在 `Path` 键也同步（whichSync envPath 优先 PATH）；
- 之后 `service.ensure` 重新 setup 时 `whichSync` 可找到新安装的 uv/uvx/graphify 等。

## 3. 修改文件

- `packages/context-provider/src/bootstrap.ts`：homedir import、prependPathDirs、refreshInstallPath；install 成功后调用。
- `packages/context-provider/test/provider.test.mjs`：prependPathDirs 去重/存在过滤/保持顺序/幂等测试。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **164 tests / 0 fail**（163 + 1）；provider **27 pass**。
- 新测试：
  - temp 两个存在的目录 first/second，PATH 原 existing；prependPathDirs([first,second,first]) → `[first,second,existing]`；
  - 再 prepend first/second 到已包含的 PATH → 原样返回（幂等）。
- 既有 bootstrap install/cancel/TTL/roots/scoped skills 测试保持通过。
- 无 UI 改造，未重启沙盒。

## 5. 边界 / 后续

- 只刷新当前 DSH 进程 PATH；其他进程/后续重启依赖系统 profile，无持久化 PATH 修改（安装器自己会写 profile）。
- 候选目录有限（~/.local/bin、~/.cargo/bin）；npm 全局 bin 由 npm 自身更新/已在 PATH 时无影响。
- 安装后的 uv 可能还需重启/重新打开终端才能被某些 shim 路径识别；本轮只做同进程最佳努力。
- userQuestions 多选项/总是允许、非 CodeGraph refresh、真实 Agent scope restrict E2E、direct 在线重启未迁。
