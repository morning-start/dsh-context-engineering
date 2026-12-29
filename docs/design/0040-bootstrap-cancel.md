# 0040 · Bootstrap cancel（中止运行中初始化）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0039](0039-bootstrap-status-retry.md) 留下的 bootstrap cancel / 运行中中止。
- 关系：bootstrap exec 接入 AbortSignal；service cancel API 与 Provider 详情 running 状态按钮；无 schema/算法变化。

## 1. Exec signal

`BootstrapExecSpec` 增 optional `signal?: AbortSignal`；`BootstrapExecResult` 增 optional `aborted?: boolean`。

`createBootstrapExec`：

- 若 signal 已 aborted，spawn 后立即 kill；
- 否则 attach abort listener（once），abort 时 child.kill()；
- close/finish 时移除 listener；结果包含 `aborted`，ok=false，error 为 `aborted`；
- 超时与 abort 均会 kill child；仍不保证杀进程树（只 child.kill，后续可 port taskkill）。

## 2. ProviderBootstrap.cancel

- `ensure` 为每个 running key 新建 AbortController，存 controllers Map；setup context 增 signal，所有 definitions 把 signal 传给 exec；
- setup 返回后若 signal.aborted → 记录 `{state:'skipped',step:'已取消',message:'初始化已取消'}`；catch 中 aborted 也记录 skipped；
- `cancel(providerId, root)`：key=归一化 root；有 controller 则 abort 并返回 true；否则 false；
- 任务结束后 pending/controllers delete；
- `retry` 逻辑不变：pending 存在时复用；cancel 后 pending 结束时 record skipped，之后 retry 可删 record 重跑。
- `ProviderBootstrap` 接口增 cancel；ProviderService.cancelBootstrap。

## 3. Engineering API / UI

- `POST /context-engineering/api/providers/bootstrap/cancel?providerId=&root=`：
  - 参数缺失 400；service 不可用 503；
  - 成功返回 `{ok:true,providerId,root,cancelled:boolean}`（false 表示当前没有可取消任务）。
- Provider 详情 bootstrap row 在 state=`running` 时显示「取消初始化 / Cancel initialization」按钮（`data-engineering-bootstrap-cancel=true`）：
  - POST cancel API；
  - busy= `bootstrap-cancel:<root>` 时禁用/显示 saving；
  - 之后 load 刷新，任务完成后状态应转 skipped（需等 exec 结束/下一次刷新）。
- 中英 label bootstrapCancel 新增；failed/needs-install/skipped 的重试按钮不变。

## 4. 修改文件

- `packages/context-provider/src/bootstrap.ts`：exec signal/aborted、SetupContext.signal、definitions 传 signal、controllers/cancel/skipped。
- `packages/context-provider/src/service.ts`：cancelBootstrap。
- `packages/context-engineering/src/index.ts`：POST cancel route + handler。
- `packages/context-engineering/client.js`：bootstrapCancel label + running 按钮。
- `packages/context-provider/test/provider.test.mjs`：bootstrap cancel 单测。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **158 tests / 0 fail**（157 + 1）；provider **21 pass**。
- 新单测：
  - 用永不 resolve 的 fake exec（监听 signal）；
  - ensure running → get.state='running'；
  - cancel('codegraph','c:\\cancel-root\\')（归一化 key 与初始 C:/cancel-root 相同）返回 true；
  - 等 ensure → result.state='skipped'、message='初始化已取消'；再次 cancel 返回 false。
- 沙盒重启 + cdp-verify 全链路通过，`Runtime.exceptionThrown=[]`；本轮 UI 为条件按钮，未在 sandbox 实际触发 running/cancel（真实 codegraph 太快/可能耗时大）；cancel 交互由单测/接口覆盖。
- Provider 详情 ready 状态不显示 cancel/retry；running 才显示 cancel。

## 6. 边界 / 后续

- child.kill 只杀直接子进程，不保证任务树（PowerShell/npx 子进程可能残留）；后续需 port taskkill tree。
- cancel 后 UI 需等 load 才看到 skipped；没有自动轮询。
- 安装授权问答、bootstrap refresh/TTL、git root/仓库检查、真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启仍未迁。
