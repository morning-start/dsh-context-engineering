# 0051 · Bootstrap timeout/cancel 杀进程树

- 日期：2026-12-27
- 状态：已实现并通过构建/全量测试（无自动化进程树测试）
- 触发：补 [0040](0040-bootstrap-cancel.md)/[0050](0050-bootstrap-install-cancel.md) 后边界：child.kill 只杀直接子进程，npm/uv 包装器子进程可能残留。
- 关系：仅 bootstrap exec；无 UI/API 变化。

## 1. killBootstrapTree

新增 `killBootstrapTree(child)`：

- Windows：`spawn('taskkill', ['/pid', String(child.pid), '/t', '/f'], {stdio:'ignore', windowsHide:true})`，taskkill 启动失败 fallback `child.kill()`；
- 非 Windows：`child.kill('SIGKILL')`（POSIX 直接信号）；
- 用于：
  - spec.signal 已 aborted 时立即杀；
  - abort listener；
  - timeout timer。
- 仍不保证所有平台/代理进程都被杀；Windows 依赖 taskkill /t。

## 2. 修改文件

- `packages/context-provider/src/bootstrap.ts`：killBootstrapTree helper；三处 child.kill 调用替换。
- 文档：本文件、README、migration-status。
- 无新增单测（真实进程树测试需要跨平台子进程与 taskkill 验证，暂未加入）。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **165 tests / 0 fail**（无新增 test 数量）；provider 28 pass。
- 既有 exec/timeout/cancel/install-cancel 单测保持通过。
- 未做真实进程树 E2E（验证 grandchild 是否退出），只确认编译/既有测试无回归。
- 无 UI/API 变更，未重启沙盒。

## 4. 边界 / 后续

- POSIX 仅 SIGKILL 直接 child，未做进程组隔离（未来可 detached + kill(-pid)）。
- Windows taskkill 进程树是 best-effort；安装器自己拉起的 daemon 可能不受控。
- 仍待 userQuestions 多选项、非 CodeGraph refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启。
