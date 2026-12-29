# 0045 · Bootstrap needs-install 一键安装（固定命令 + 显式点击授权）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0039](0039-bootstrap-status-retry.md) 后 bootstrap 安装授权问答的替代方案（无 userQuestions，改为 needs-install 状态下显式按钮）。
- 关系：SetupResult/BootstrapProgress 增 structured install command；BootstrapService.install；bundle API + Provider 详情按钮。无 schema/算法变更。

## 1. Install command 数据

`SetupResult` / `BootstrapProgress` 增 optional `install: {command,args}`。

- CodeGraph 缺 CLI：command 仍显示 `npm install -g @colbymchenry/codegraph@1.6.7`；新增 `install={command:'npm',args:['install','-g','@colbymchenry/codegraph@1.6.7']}`。
- Sidegraph 缺 graphify：command 仍显示 uv tool install；新增 `install={command:'uv',args:['tool','install','graphifyy==0.9.90']}`。
- 其他 needs-install（uvx 缺失）暂无 structured install（无按钮）。
- ensure 结果会带 install 字段；成功/失败状态不带。

## 2. ProviderBootstrap.install

`install(providerId, root)`：

1. definition 不存在 → undefined；
2. 当前记录 state=running → 返回记录（不重入）；
3. 无 install command → 返回当前记录（undefined 若无记录）；
4. 设 running「正在安装 <provider> 依赖…」；
5. 用固定 argv exec 执行 install.command/args（timeout 10m，无 shell）；
6. 失败/超时 → failed「依赖安装失败」，command=format 后展示，log；
7. 成功 → 调 `service.ensure(providerId, normalized)`（会重新 probe/setup）；返回最终进度。

注意：安装命令是内置定义的固定值，非用户自由文本；点击按钮即授权执行这一次命令，不持久化"总是允许"。不杀进程树仍同 0040（install 未接 abort signal；后续可加）。

## 3. ProviderService/API/UI

- `ProviderService.installBootstrap(providerId, root)`（无 bootstrap resolved undefined）。
- `POST /context-engineering/api/providers/bootstrap/install?providerId=&root=`：
  - 参数缺失 400；service 不可用 503；
  - progress undefined → 404 bootstrap-unsupported；
  - 200 `{ok:true,progress}`；同步等待安装+setup（可能长）。
- Provider 详情 bootstrap row：
  - state=`needs-install` 且 row.install 存在 → 显示「安装依赖后重试 / Install dependency and retry」按钮 (`data-engineering-bootstrap-install=true`)；
  - POST install API，busy=`bootstrap-install:<root>`，之后 load；
  - 原有 retry 按钮在 needs-install 也仍显示（手动安装后可重试）。

## 4. 修改文件

- `packages/context-provider/src/bootstrap.ts`：install field、codegraph/sidegraph install commands、BootstrapProgress.install、ProviderBootstrap.install。
- `packages/context-provider/src/service.ts`：installBootstrap。
- `packages/context-engineering/src/index.ts`：POST install route + handler。
- `packages/context-engineering/client.js`：bootstrapInstall label + needs-install install 按钮。
- `packages/context-provider/test/provider.test.mjs`：install 流程单测（codegraph 缺命令→needs-install 带 install→install() 执行 npm→marker→ready）。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **161 tests / 0 fail**（160 + 1）；provider **24 pass**。
- 新单测：
  - codegraph 先 needs-install，install deepEqual `{command:'npm',args:['install','-g','@colbymchenry/codegraph@1.6.7']}`；
  - install() 调用 npm 后 installed=true，再调 codegraph init 并生成 marker → ready；
  - calls 顺序 npm → codegraph。
- 沙盒重启 + cdp-verify 全链路通过，`Runtime.exceptionThrown=[]`；UI needs-install 安装按钮分支未在 sandbox 实际触发（本机 codegraph 已安装，无法制造 needs-install；由单测/API 覆盖）。
- 本轮 UI 有改动并已重启沙盒。

## 6. 边界 / 后续

- 这是 "显式一键安装" 授权，不是 lighten 的 userQuestions 交互卡 / 总是允许持久化 / 多选项（agent 安装/我自己安装/skip）。
- 未覆盖 uv/uvx 的安装授权（缺 uvx 仍只显示命令），只有 codegraph 与 graphify 两条固定安装命令有按钮。
- install 未接 abort signal；同步等待、无进度轮询。
- 真实 Agent scope restrict E2E、非 CodeGraph refresh、direct 在线重启仍未迁。
