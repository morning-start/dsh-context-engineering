# 0071 · M4d：记忆写入纳入 core single-writer

- 日期：2026-12-28
- 状态：M4d 完成；`remember`/`memory_mark` 等手动写入仍无会话 writer 约束
- 范围：memory 的 `ingest` / `ingestUnique` 在提取 + reconcile 写入期间占用 core 的 `memory` writer。

## 1. 行为

`createMemoryService` 内部新增 `ingestWithWriter(input)`：

1. 以 `core.writers.acquire('memory', 'dsh-context-memory', { sessionId, now })` 申请 writer；`sessionId` 为空时不带会话参数（global slot）；
2. 申请失败（被其他 owner 占用）→ 直接返回 `{ ok: false, added: [], error: 'writer-conflict' }`，不提取、不写入；
3. 成功后在 `try/finally` 内执行 `service.extract(input)` 与 `writeExtractedClaims(outcome, scope)`；
4. `finally` 释放 writer，异常路径也释放。

`ingest` 与 `ingestUnique` 都走这条路径（两者原本就是同一套提取 + 写入实现）。

## 2. 保留的路径

- `remember()`（同步、手动 API，无会话上下文）不申请 writer；
- `memory_mark` / `service.mark()` 仍是直接更新 claim 状态；
- 召回、注入 phase、共享 Store 证据镜像不变。

## 3. 与压缩的对称性

compression 在 `attempt()` 开头已占用 `compression` writer，并在整次摘要 + surface replacement 期间持有；memory 现在对 `ingest` 采用同样的“先占 writer、再执行、finally 释放”的模式。两类 writer 的 kind 不同，互不阻塞；同一会话被其他 memory owner 占用时，新的 ingest 快速失败而不是覆盖 claim。

## 4. 验证

- `pnpm build` / `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**209 pass / 0 fail**（memory 48，新增 1 条：writer 冲突快速失败 + 释放后写入成功且 writer 已归还）；
- `git diff --check`：通过。

## 5. 边界

- 手动 `remember` 与 `memory_mark` 未纳入 writer（没有 sessionId 上下文）；
- 提取前的 `persistEvidence()` 在 writer 之内（对同一会话的共享 Store 写入也被串行化）；
- 没有真实 headless / 浏览器验证。
