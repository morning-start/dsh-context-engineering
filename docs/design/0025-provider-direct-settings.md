# 0025 · Provider direct runtime 设置 UI / API

- 日期：2026-12-27
- 状态：已实现，沙盒 CDP 验证通过
- 触发：补齐 [0020](0020-provider-direct-runtime.md) 留下的 Provider direct runtime 设置控件与保存前 probe。
- 关系：本轮新增 bundle API `/context-engineering/api/providers/direct`、overview/catalog direct 元数据、Provider 详情页直连运行时表单；有效保存会写 provider row config.direct 并由 configEditor 重载。无新增单元测试（复用 provider direct 单测 + CDP 验证）。仍无自动重启/在线 probe 测试接口。

## 1. 数据 / overview

- Provider registry `ProviderSummary` 增可选 `direct`（manifest direct spec）；service status 的 provider entry 通过 summary spread 携带 direct。
- Provider service `status()` 增 `direct: config.direct`（当前 per-provider override map，原始对象）。
- bundle `buildProviderCatalog` 为每个 catalog entry 增：
  - `direct`: manifest direct spec 或 null；
  - `directOverride`: 当前 config.direct[id]（无则 null）。
- ProviderDetail 的 `entry` 因此可直接展示 direct 控件与回填当前 override。

## 2. API

新增 `POST /context-engineering/api/providers/direct?providerId=<id>&runtime=<auto|node|python>&executable=<path>&entry=<path>`：

1. 解析 providerId；先查已注册 provider service.registry，未知则回退 `BUILTIN_PROVIDER_PACKS`（这样未启用/未注册的 builtin 也可先设置 direct）。找不到 → 404 provider-not-found。
2. manifest 无 direct → 400 direct-unsupported。
3. `normalizeDirectOverride(manifest, {runtime, executable, entry})`；校验失败 → 400 invalid-direct。
4. runtime≠auto 时调用 `probeDirectRuntime(manifest, normalized)`（不启动 MCP server）；失败 → 400 direct-probe-failed，message 为 probe.message，并返回 probe 详情；不写 config。
5. loader 找 `dsh-context-provider` row，configEditor.editRow 合并 config：
   - auto：删除 `config.direct[providerId]`；
   - 否则写 `config.direct[providerId] = normalized`。
6. 返回 200 `{ok:true,providerId,direct,probe?}`。
7. 路由在 createEngineeringStatusHandler 的 POST 分支注册（在通用 write 分支之后/GET 405 之前）；异常转 engineering/write-failed。

`configEditor.editRow` 沿用现有配置写入/重载机制；保存成功后的在线 provider 重启依赖该编辑重载行为（本轮没有单独的 restart/status 编排，且未做 `/providers/direct-test` 单独探测端点——保存即 probe）。

## 3. UI

ProviderDetailView：

- 读取 `entry.direct` / `entry.directOverride`；
- 仅当 manifest 有 direct 时显示「直连运行时（可选）」区块（`data-engineering-direct-runtime`）：
  - 运行时 select：auto（Manifest 命令）或该 provider 的 node/python；
  - 选非 auto 时显示解释器可执行文件 input（必填）；node 额外显示入口脚本（可留空，走 package/npm cache 解析）；
  - 保存按钮 `data-engineering-direct-save`：POST 上述 API；成功后 `load()` + 通知「已保存」，失败显示 API message（如「找不到解释器：…」）；
  - 保存期间禁用控件。
- 中英标签：
  - 直连运行时（可选） / Direct runtime (optional)
  - 使用指定解释器…保存前校验依赖与入口
  - 运行时 / Runtime；自动（Manifest 命令）/ Auto；解释器可执行文件 / Interpreter executable；入口脚本（Node，可留空）/ Entry script (Node, optional)；保存直连运行时 / Save direct runtime。
- 原 idleMs 设置保持不变；Provider 详情 number input 数仍为 1（direct 控件用 select/text）。

## 4. 修改文件

- `packages/context-provider/src/registry.ts`：summary.direct。
- `packages/context-provider/src/service.ts`：status.direct + entry.direct 类型。
- `packages/context-provider/src/index.ts`：export type ProviderPack/ProviderDirectSpec 供 bundle 使用。
- `packages/context-engineering/src/index.ts`：imports normalize/probe/type；catalog direct/directOverride；`handleProviderDirectRequest`；POST route。
- `packages/context-engineering/client.js`：中英 labels；ProviderDetail direct state/useEffect/saveDirectRuntime；direct 表单。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **148 tests / 0 fail**（未新增单测）。
- 沙盒 CDP（3101，1440×1100）：
  - 7 个 Provider catalog；打开未启用的 codegraph 详情有 `data-engineering-direct-runtime`，运行时 select 初始 `auto`，options `auto/node`，保存按钮存在；
  - 切到 node，填不存在的解释器 → 保存后显示「操作失败: 找不到解释器：C:\\definitely\\missing\\node.exe」，overview `details.provider.direct.codegraph = null`（未写入）；
  - 切回 auto 保存 → notice 已保存，runtime 回 auto，overview direct 仍 null（删除 override）；
  - 既有 cdp-verify 全链路通过（23 卡 / settings / Provider idle config / exceptions []）。
- 未在 UI 完成 valid direct 保存（尝试用临时 entry + 真实 node 的 CDP 脚本因页面 eval 组合语法错误未跑成）；probe 成功路径由 provider 单测（[0020](0020-provider-direct-runtime.md)）与 API 逻辑共用 `probeDirectRuntime` 覆盖。

## 6. 边界 / 后续

- 无独立 direct-test 端点；保存前 probe 可能耗时（Python import / Node package 解析）。
- 没有单独的在线 provider 重启/重新 mount 编排与状态提示；依赖 configEditor.editRow 后现有重载路径。
- per-session / per-project Provider 隔离、未启用 Provider 的工具可见性、bootstrap 仍未迁。
- 默认 host embedding/rerank 适配器仍未迁；Context Mode tools/result observer 仍未迁。
