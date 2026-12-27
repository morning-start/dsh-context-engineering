# 0037 · Provider bootstrap 核心（CodeGraph / Serena）与 gated 启动

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：开始迁移 Provider bootstrap；本轮迁固定命令执行器、单飞 project bootstrap 服务、CodeGraph/Serena 的 probe+setup、provider manifest bootstrap 标记与 CodeGraph gated 启动。尚无 bootstrap UI/状态展示与安装授权问题。
- 关系：无 UI 变更；per-agent/project 工具可见性不受影响。

## 1. bootstrap.ts

### 1.1 安全固定命令执行

- `whichSync`：按 PATH/PATHEXT 查文件，无 shell。
- `createBootstrapExec`：
  - fixed argv spawn；Windows `.cmd/.bat` 通过 `cmd.exe /d /s /c` + 显式参数 quoting；
  - stdout/stderr 尾部 16 KiB，timeout 默认 180s；超时 kill child；
  - `command not found: <cmd>` 错误字符串用于 needs-install 判定。
- `formatBootstrapCommand` 仅用于命令展示。

### 1.2 Definitions

- **codegraph**（`gated: true`）：
  - probe: `<root>/.codegraph` 存在 → ready；
  - setup: 运行固定 `codegraph init -y <root>`（cwd root，timeout 300s）；
  - 命令缺失 → `needs-install`，command `npm install -g @colbymchenry/codegraph@1.6.7`；
  - 失败/超时 → failed（带 log ≤2000 字符）；命令成功但 marker 缺失 → failed；
  - 成功后 ready。尚无 sync/refresh/TTL。
- **serena**（`gated: false`）：
  - probe: `<root>/.serena/project.yml`；
  - setup: `uvx --from serena-agent==2.1.0 --python 3.13 serena project index .`；
  - uvx 缺失 → needs-install（command 提示安装 uv/uvx）；
  - 命令失败但 marker 已生成 → ready + message「Serena 符号索引未完成…」；
  - marker 缺失 → failed；成功 → ready。

### 1.3 ProviderBootstrap service

`createProviderBootstrap({exec?, exists?, now?})`：

- `ensure(providerId, root)`：
  - 只支持 definitions 中的 id；root 经 `normalizeProjectRoot`；
  - pending Map 按 `<provider>\0<normalized root>` 单飞；并发 ensure 共用同一 Promise；
  - probe 已 ready 直接记录 ready；
  - 运行前写 `{state:'running',step:'正在初始化 …'}`；
  - setup 结果写 `{state,step,message?,command?,log?,updatedAt}`；异常 → failed；
- `get`, `status`, `isReady`, `isGated`；
- `records` 保留最近一次结果（无 TTL/清理，后续可接 refresh）。

## 2. Manifest 与 gated 启动

- Provider SDK manifest 增 optional `bootstrap?: string`。
- 内置 manifest：codegraph → `bootstrap:'codegraph'`；serena → `bootstrap:'serena'`。
- provider plugin apply 创建 bootstrap service。
- `agent/pre-step`：
  - 对每个 pack，有 bootstrap id 且有 projectRoot：
    - 取当前 progress；非 ready 时 fire-and-forget `ensure`；
    - 若 `isGated` 且非 ready → 本步不 start 该 provider（CodeGraph 等索引 ready 后下一步再启动 MCP）；
    - Serena gated=false → 仍然立即 start MCP，后台跑索引。
  - 其它 provider 与旧逻辑一致。
- 当前 projectRoot 来自 agent cwd；CodeGraph 的 git-root 查找暂未实现（使用 cwd）。

## 3. 修改文件

- `packages/context-provider/src/bootstrap.ts`（新）：exec/which/format、definitions、ProviderBootstrap service。
- `packages/context-provider/src/index.ts`：export bootstrap；import/create bootstrap；pre-step bootstrap ensure + gated skip。
- `sdk/provider-sdk/src/index.ts`：ProviderManifest.bootstrap?。
- `packages/context-provider/src/builtins.ts`：codegraph/serena bootstrap 字段。
- `packages/context-provider/test/provider.test.mjs`：bootstrap 单测（CodeGraph 并发单飞/归一化/ready、缺 CLI needs-install、Serena 失败但 marker ready + warning）。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **156 tests / 0 fail**（155 + 1）；provider **19 pass / 0 fail**。
- 单测：
  - `ensure('codegraph','C:/ProjectA')` 与 `ensure(...,'c:\\projecta\\')` 并发 → 只执行一次 `['codegraph','init','-y','c:/projecta']`，两结果 ready，第二次 ensure 不再执行；
  - 缺 `codegraph`（error command not found）→ needs-install，command 含 `npm install -g @colbymchenry/codegraph@1.6.7`；
  - Serena exec 失败/超时但生成 marker → ready + 警告 message。
- 既有 provider 测试保持通过（19 pass）。
- 无 UI 变更，未重启沙盒；上一轮 CDP/NPM adapter 测试保持有效。

## 5. 已知边界 / 后续

- 只迁 CodeGraph 与 Serena；CocoIndex Code / Sidegraph bootstrap 未迁；无 TTL refresh/sync、无取消/重试 API、无 status UI、无缺工具提问安装授权（仅 needs-install + 命令）。
- CodeGraph 根暂用 cwd，不是最近 `.git`；Serena 非 gated 启动 MCP 与后台索引已对齐大意。
- CodeGraph gated 时如果 CLI 缺失会一直不 start MCP（state registered），UI 无 bootstrap 状态可提示；后续需 status/retry UI。
- Context Mode / direct / HTTP adapter / per-agent visibility 均已在前序迁移。
