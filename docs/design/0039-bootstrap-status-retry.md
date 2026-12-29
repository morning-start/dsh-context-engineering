# 0039 · Bootstrap 状态 UI 与重试 API

- 日期：2026-12-27
- 状态：已实现，单测与沙盒 CDP 验证通过
- 触发：补 [0037](0037-provider-bootstrap-core.md)/[0038](0038-bootstrap-cocoindex-sidegraph.md) 后的 bootstrap 状态展示与手动重试。
- 关系：bootstrap service 增 retry；provider service status 暴露 bootstrap 列表；bundle API 增 retry endpoint；Provider 详情页显示状态/message/command/log 与失败态重试按钮。无 schema/算法变更。

## 1. Bootstrap retry

`ProviderBootstrap.retry(providerId, root)`：

- 用归一化 root 计算 key；
- 若该 key 没有 pending，则删除旧 record；
- 调 `ensure(providerId, root)` 重新 probe/setup；若仍有 pending，ensure 会复用。
- 返回 `Promise<BootstrapProgress|undefined>`。
- 尚无 cancel/abort 运行中命令；retry 不会抢占进行中的同 key 任务。

## 2. Provider service

- `ProviderService.retryBootstrap(providerId, root)`：
  - 未配置 bootstrap → resolved undefined；
  - 否则调 bootstrap.retry。
- `ProviderService.status()` 增 `bootstrap: readonly BootstrapProgress[]`（provider plugin apply 传入 createProviderBootstrap 实例；index 创建顺序调整为先 bootstrap 再 service）。
- `CreateProviderServiceOptions.bootstrap?` 供注入/测试。

## 3. Engineering API

`POST /context-engineering/api/providers/bootstrap/retry?providerId=<id>&root=<root>`：

- 参数缺失 → 400 engineering/invalid-request；
- providerService.retryBootstrap 不可用 → 503；
- 返回 undefined → 404 engineering/bootstrap-unsupported（未知/无 definition provider）；
- 成功 → 200 `{ok:true,progress}`。
- handler 等 retry 完成（初次 setup 可能耗时），后续可改 wait:false；无 auth 额外逻辑沿用既有 POST API。

## 4. Provider 详情 UI

ProviderDetailView 读取 overview `provider.bootstrap`（全局 status 列表）并过滤 providerId===entry.id：

- 有记录时新增「项目初始化 / Project bootstrap」section（`data-engineering-bootstrap=true`）：
  - 每 row 显示 `data-engineering-bootstrap-row=<state>`，文本 `<state> · <step>`；
  - 项目根；
  - message、command、可折叠 log；
  - state 为 failed / needs-install / skipped 时显示「重试初始化」按钮 `data-engineering-bootstrap-retry`：
    - POST retry API，参数 providerId/root；busy 期间禁用；成功后 load overview。
- 中英 labels：bootstrapTitle / bootstrapRoot / bootstrapCommand / bootstrapRetry / bootstrapLog。
- 没有 bootstrap 记录时不显示 section；ready 状态不显示重试按钮。

## 5. 修改文件

- `packages/context-provider/src/bootstrap.ts`：ProviderBootstrap.retry。
- `packages/context-provider/src/service.ts`：import BootstrapProgress/ProviderBootstrap；options.bootstrap；retryBootstrap；status.bootstrap。
- `packages/context-provider/src/index.ts`：bootstrap 先创建并注入 service（原 pre-step ensure 引用不变）。
- `packages/context-engineering/src/index.ts`：POST route + handleProviderBootstrapRetryRequest。
- `packages/context-engineering/client.js`：中英 labels；bootstrapRows、section、retry 按钮。
- 文档：本文件、README、migration-status。

## 6. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **157 tests / 0 fail**（无新增单测数量）；provider 20 pass。
- 沙盒 CDP（3101）：
  - 调 POST retry `providerId=codegraph&root=<tmp/bootstrap-ui-root>` → 200 state ready（真实 codegraph init 在空 temp root 上跑完并生成 .codegraph）；
  - 打开 codegraph Provider 详情 → `data-engineering-bootstrap` section 出现，row state ready，文本『ready · 已就绪 / 项目根: … / 初始化日志』，ready 不显示 retry 按钮；
  - cdp-verify 全链路通过，`Runtime.exceptionThrown=[]`；
  - temp root 测试后清理。
- 本轮有 UI 改动并已重启沙盒验证。
- 未用 sandbox 验证 failed/needs-install 状态的 retry 按钮显示（需要缺 CLI 或失败项目）；分支代码直接按 state 条件渲染。

## 7. 边界 / 后续

- no cancel/abort running bootstrap；retry API 同步等待（可能长）；无装工具授权问答（needs-install 只有命令）。
- bootstrap 状态仅在 Provider 详情展示，选择卡片/总览没有状态徽标；没有自动轮询刷新（需 load/刷新）。
- 仍待真实 Agent scope restrict E2E、session skills/cwd 重建、direct 在线重启、bootstrap refresh/TTL/git root。
