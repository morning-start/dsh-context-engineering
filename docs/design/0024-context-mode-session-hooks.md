# 0024 · Context Mode 会话 hooks：prompt journal / SessionStart / compaction resume

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：继续补齐 lighten Context Mode 会话级工具管线（承接 [0022](0022-context-mode-read-deny.md) 的 pre-execute read deny）。
- 关系：本轮新增 hook runner、会话状态管理器、DSH 事件接线、pre-step 注入；`tools/result` observer 仍未迁。无 UI/配置项变更。

## 1. Hook runner（`context-mode-hooks.ts`）

从 lighten `builtin/pipelines/context-mode-hooks.js` 迁入：

- `CONTEXT_MODE_HOOK_ARGS = ['--yes','context-mode@2.2.24','hook','--agent','claude-code']`；
- `rewriteToolPrefix(text, serverName)`：把上游的 `mcp__context-mode__` 等外站前缀改为 `mcp__<serverName>__`；
- `extractAdditionalContext(stdout)`：解析 `hookSpecificOutput.additionalContext` / 顶层 `additionalContext`，否则纯文本；空/非对象返回 ''；
- `runContextModeHook({cwd,sessionId,event,fields,serverName,signal?,timeoutMs?})`：
  - stdin 写 JSON `{session_id,cwd,hook_event_name,...fields}`；
  - Windows 用固定 `npx.cmd --yes context-mode@2.2.24 hook --agent claude-code`（shell，payload 只走 stdin）；其他平台直接 spawn npx；
  - 15s 默认 timeout，可 abort；任何错误 / 无 cwd / signal aborted 都返回 ''；
  - stdout 经 extract + prefix rewrite 后返回。

## 2. Session hooks state（`session-hooks.ts`）

`createContextModeSessionHooks({runHook?, callTool?})`：

- 按 `sessionId` 存 `{sessionStarted, compactionPending, prompts, compactions, resumed, cwd}`，Map 上限 100。
- `onPrompt(sessionId,prompt,cwd?)`：非空时 prompts++，若有 runHook 则 fire-and-forget 调 `runHook({event:'UserPromptSubmit',fields:{prompt},sessionId,cwd})`；错误吞掉。
- `onCompaction(sessionId,cwd?)`：compactions++，compactionPending=true。
- `messagesFor(sessionId,{cwd?,agent?})`：
  1. 每 session 首次：`sessionStarted=true`；调 `runHook(SessionStart,{source:'startup'})`，非空文本加入返回数组（只一次）；
  2. 若 compactionPending：清除标记；调 `runHook(SessionStart,{source:'compact'})`；若返回空且提供 callTool，则调 `callTool({sessionId,toolName:'ctx_resume',arguments:{},agent})`；非空则 resumed++ 并加入返回；
  3. 返回文本数组；异常 fail-open。
- `stats()` / `sessionStats(sessionId)` 提供 prompts/compactions/resumed/sessionStarted/compactionPending 计数。

## 3. DSH 集成（tool-output index）

当 `contextMode.enabled === true`：

- `agent/inbox/claimed` listener：
  - 取 `payload.agent` 与 `payload.message`；仅 `message.source.kind === 'user'` 且文本非空；
  - 文本支持 content string 或 text blocks；
  - 用 `sessionIdOf(payload)` 作为 session id，cwd 从 agent.cwd / agent.session.cwd/workingDirectory 取；调用 `onPrompt`。
- `session/event` listener：
  - `event.type === 'compaction/end'` 时取 session.id（或字符串 session），cwd 从 session 字段取；调用 `onCompaction`。
- 通过 `ctx.effect` 注册/释放两个 listener。
- 若 host 提供 `contextCore`，注册 pre-step phase `context-tool-output:context-mode-session`（order 40）：
  - 从 payload.agent 取 cwd/agent，调用 `messagesFor`；
  - 有消息时生成单条 `makeInjection`：`slot:'context-mode:session'`、`id:'context-mode-session-<uuid>'`、`kind:'dsh-context-tool-output'`、`form:'context-mode-session'`、`priority:15`、text 为消息数组 `\n\n` 拼接；
  - phase 注册同样走 effect disposer。
- `callTool` 桥：通过 `contextModeTools.execute` 调 `mcp__<serverName>__ctx_resume`（`call agent` 来自 phase payload），解析 `results[0].result.content` 文本；失败/错误/无 agent 返回 ''。
- 若 `tools` 尚未挂载，read/index 的 mount 流程仍保持原有等待注入逻辑；session hook 的 ctx_resume fallback 要等 tools 出现后才可用。

## 4. 修改文件

- `packages/context-tool-output/src/context-mode-hooks.ts`（新）：runner/parse/rewrite。
- `packages/context-tool-output/src/session-hooks.ts`（新）：状态管理/消息生成/stats。
- `packages/context-tool-output/src/index.ts`：imports/exports、event listeners、phase 注册、ctx_resume 工具桥与 helper。
- `packages/context-tool-output/test/tool-output.test.mjs`：解析/prefix 测试；session hooks 测试（prompt journal、startup 一次、compaction hook 空 → ctx_resume fallback、stats）；plugin 注册 listener/phase 测试。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **148 tests / 0 fail**（145 + 3）；tool-output 包 **15 pass / 0 fail**。
- 新单测：
  - `rewriteToolPrefix` / `extractAdditionalContext` 形状解析；
  - manager：onPrompt 异步触发 UserPromptSubmit 且字段/cwd 正确；第一次 messagesFor 返回 startup notice，第二次为空；compaction 后 SessionStart compact 返回空 → callTool ctx_resume 被调用（agent 传递），返回 block，resumed++；再次为空；stats prompts=1/compactions=1/resumed=1/sessionStarted=1/compactionPending=0；
  - plugin 注册：存在 `agent/inbox/claimed`、`session/event` listener 与 `context-tool-output:context-mode-session` phase。
- 无 UI 改动，未重启沙盒；上一轮 CDP 保持有效。

## 6. 已知边界 / 后续

- 未迁 `tools/result` observer（stats 的 errors 仍只来自 post-execute 等已有路径）；未做 lighten 的 state 限额/排序细节外更多诊断。
- 没有真实执行 npx context-mode hook E2E（单测只测解析/manager/注册，避免测试时启动外部 npm 包）；runtime 依赖 npx 与已安装版本。
- 会话 hooks 仅挂在 tool-output 插件实例，Context Mode 未启用时不注册 event/phase；tools 服务缺失时 ctx_resume fallback 为空但 hook SessionStart/UserPrompt 仍可工作（若 cwd 可取得）。
- 没有 Provider 的 per-session provider/工具可见性隔离、direct runtime 设置 UI、bootstrap、默认 host embedding/rerank 适配器。
