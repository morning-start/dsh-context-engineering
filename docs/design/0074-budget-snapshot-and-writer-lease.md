# 0074 · 预算快照一致性 + writer 执行期 lease

- 日期：2026-12-29
- 状态：完成；M3 预算账本与 M4 single-writer 的正确性收口
- 范围：`runPhases` 的预算快照改为按最终保留注入记账；`WriterRegistry` 增加执行期 lease 与全局/会话 claim 冲突规则；memory ingest 与 compression attempt 使用 lease。

## 1. 预算快照按最终注入记账

此前 `runPhases` 把每个 phase 的注入逐条 `spend` 进 ledger，并直接用 `ledger.snapshot()` 作为 `PhaseReport.budget`。当最终 `mergeInjections` 因 slot 去重、优先级重排或预算超限丢掉某条注入时，报告里的 `usedTokens` / `bySource` / `byCategory` 会与真正保留的注入不一致。

现在：

1. 每个 phase 的注入先做一次 `mergeInjections`（无限预算）规范化，记录 `originByInjection`（注入对象 → phase id）与 phase 内 dropped/errors；
2. 规范化后的注入进入最终 `mergeInjections(raw, { budgetTokens, quotas })`；
3. `injectedBudgetSnapshot()` 只统计最终保留的注入：`usedTokens`、`bySource`（按 phase id）、`byCategory`（按 `source.kind`）、`quotas`；
4. phase 运行期间拿到的 `context.budget` 仍是增量账本，提供“到这里为止已尝试占用”的保守视角；它可能与最终快照不同（看不到后续 phase），UI/报告使用最终快照；
5. 报告 `dropped` 现在汇总 phase 内与跨 phase 的丢弃（含 `invalid`、`duplicate-slot`、`budget`、`quota`）；phase 内校验错误带 `phaseId`。

## 2. WriterRegistry：执行期 lease

- `acquire()` 保留注册期 owner 仲裁，返回新增 `created: boolean`：本次调用是否真的新建了 claim；
- 新增 `beginLease(kind, owner, { sessionId })`：
  - 与 owner claim 不同，lease 不幂等：同一 owner 同一 slot 已有活跃 lease → `{ ok: false, reason: 'busy' }`；
  - 存在其他 owner 的冲突 claim → `{ ok: false, reason: 'writer-conflict', heldBy }`；
  - 返回的 `lease.end()` 幂等，只移除本次 lease，不创建/删除任何 claim；
  - `leasesSnapshot()` 返回活跃 lease 列表。
- 全局 `*` 与 session claim 的冲突规则明确：
  - 其他 owner 的全局 `*` claim 会阻止任何 session claim；
  - 其他 owner 的任一 session claim 会阻止全局 `*` claim；
  - 同一 owner 可以同时持有全局与 session claim，互不冲突。

## 3. memory / compression 接线

- **memory ingest**：仍先 `acquire` owner claim（其他 owner 占用 → `writer-conflict`），再 `beginLease`；lease 失败返回 `writer-busy`（同服务并发 ingest）。结束时 `lease.end()`；只有 `claim.created === true` 才 `release`，所以调用前已有的同 owner claim（例如 `service.claimWriter(sessionId)`）不会被误释放。
- **compression attempt**：`acquire` 之后 `beginLease`，整个 attempt 包在 `try/finally` 中，`finally` 只结束 lease；owner claim 保持原有“注册后不释放”的语义。lease busy 返回 `writer-busy`。

## 4. 验证

- `pnpm build` / `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**217 pass / 0 fail**
  - core 31：新增 4 条（全局/会话 claim 冲突、lease 串行化与 claim 隔离、slot 去重后的预算快照、预算丢弃后的预算快照）；
  - memory 50：新增 2 条（已有同 owner claim 不被 ingest 释放、并发 ingest 返回 `writer-busy`）；
  - compression 43：新增 1 条（同 owner lease 活跃时 attempt 返回 `writer-busy`）；
- `git diff --check`：通过。

## 5. 边界

- lease 只覆盖 core 内已知的 memory/compression 入口；`remember()`、`memory_mark()` 等手动路径仍不申请 writer/lease；
- phase 运行期的 `context.budget` 仍是增量视角（可能偏保守），与最终快照在 `PhaseReport.budget` / `lastBudget` 中一致；
- 本轮未做真实 headless / 浏览器验证。
