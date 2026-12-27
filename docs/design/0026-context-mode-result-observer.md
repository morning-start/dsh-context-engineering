# 0026 · Context Mode `tools/result` observer 与结果计数

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补齐 [0024](0024-context-mode-session-hooks.md) 留下的 `tools/result` observer。
- 关系：只记录结果/错误计数，不修改 tool 内容；无 UI 变更。

## 1. 实现

- `ToolOutputStats` 新增：
  - `results`: tools/result observer 观察到的结果数；
  - `errorResults`: 其中 `result.isError === true` 的数量。
  原 processed/changed/errors/savedChars 语义不变。
- `ToolOutputService.observeResult({isError?,meta?})`：
  - 全局 stats.results++，isError 时 errorResults++；
  - 通过 meta.agent 的 id / session.id 找 session（同 sessionIdOfMeta）；
  - 为该 session 建/更新 stats（含 results/errorResults），Map 上限 100。
- 初始化/逐 session `process` 生成的 stats 对象都补齐 results/errorResults（保持结构一致）。
- tool-output index 在 contextMode.enabled 时注册 `tools/result` listener（与 session hooks 同 effect 生命周期）：
  - `(exec,result) => service.observeResult({isError: result.isError===true, meta:{agent: exec.agent}})`
  - exec 无 agent 时仍计全局，不计 session。
- 不修改结果、不抛错、不参与拦截管线；仅观察计数。

## 2. 修改文件

- `packages/context-tool-output/src/service.ts`：stats 字段、observeResult。
- `packages/context-tool-output/src/index.ts`：tools/result listener。
- `packages/context-tool-output/test/tool-output.test.mjs`：插件注册测试断言 tools/result listener 并验证 stats；tool-output 服务测试增加 observeResult per-session 计数断言。
- 文档：本文件、README、migration-status。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **148 tests / 0 fail**（无新增 test 数量，新增断言）；tool-output **15 pass / 0 fail**。
- 单测断言：contextMode 插件 apply 后存在 `tools/result` listener；调用 `{agent:{id:'s1'}}` + `{isError:true}` → service.status().stats.results=1 / errorResults=1；`observeResult({isError:true,meta:{agent:{id:'s1'}}})` → sessionStats('s1').results=1 / errorResults=1。
- 无 UI 改动，未重启沙盒；上一轮 CDP 保持有效。

## 4. 边界 / 后续

- observer 只记录计数，不持久化、不用于评分/告警；全局/session 上限同现有 stats。
- Provider per-session 工具隔离/多实例、bootstrap、默认 host embedding/rerank 适配器仍未迁。
