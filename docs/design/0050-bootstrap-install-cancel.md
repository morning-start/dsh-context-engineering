# 0050 · Bootstrap install 阶段支持取消

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0040](0040-bootstrap-cancel.md) 与 [0045](0045-bootstrap-install.md) 之间的边界：cancel 之前只覆盖 setup，install 阶段没有 AbortSignal。
- 关系：不改 UI/API；Provider 详情中 running 行已有的 cancel 按钮现在也能中止 install 阶段的固定安装命令。

## 1. install 内 signal / controller

`ProviderBootstrap.install`：

- 在记录 running 后创建 AbortController，controllers.set(key, controller)；
- 固定 install exec 接收 `signal`（timeout 10m 不变）；
- exec 返回后读取 controller.signal.aborted 并清理 controllers；
- 若 aborted → 记录 `state:'skipped', step:'已取消', message:'依赖安装已取消'`，不继续 ensure；
- 若未 aborted → 原失败/成功逻辑；成功后 refreshInstallPath + ensure（ensure 自己会新建 controller 用于 setup）。

`cancel(providerId, root)` 原本仅 controllers 命中即可，现在 install 期间也命中；返回 true，abort 安装命令。

## 2. 修改文件

- `packages/context-provider/src/bootstrap.ts`：install AbortController/signal/aborted -> skipped，controller 清理。
- `packages/context-provider/test/provider.test.mjs`：install 取消测试（codegraph needs-install → install fake exec 等待 abort → cancel → skipped/依赖安装已取消）。
- 文档：本文件、README、migration-status。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **165 tests / 0 fail**（164 + 1）；provider **28 pass**。
- 新测试：
  - codegraph ensure → needs-install（install 命令为 npm）；
  - bootstrap.install 开始后 step=正在安装 codegraph 依赖…；
  - cancel 返回 true；
  - install 返回 skipped + message=依赖安装已取消。
- 既有 bootstrap cancel（setup 阶段）、install、TTL、路径刷新测试保持通过。
- 无 UI 变更，未重启沙盒；上一轮 CDP 保持有效。

## 4. 边界 / 后续

- child.kill 仍只杀直接子进程，不杀进程树（npm/uv 包装器可能残留子进程）；taskkill 进程树后续。
- install 取消后没有回滚已部分安装的文件（交给安装器自身）；状态 skipped 可 retry/consent 重试。
- userQuestions 多选项、非 CodeGraph refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启仍未迁。
