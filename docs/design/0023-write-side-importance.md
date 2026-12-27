# 0023 · 写侧 importance 生产（remember / extractor / reconcile）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补齐 [0017](0017-hybrid-importance-links.md) 后 memory 剩余项「写侧 importance 生产」。
- 关系：HR v3 此前只消费 `claim.importance`；本轮让 `remember`、提取器 draft、模型提取器和 reconcile 能产出/保留 importance。无 UI 变更。

## 1. 改动

- memory SDK `ExtractedClaimDraft` 增加可选 `importance?: number | null`。
- `RememberInput` 增加可选 `importance`；`service.remember` 写入 claim。
- `writeExtractedClaims` 将 draft.importance 带入 reconcile incoming claim。
- `reconcileClaims` UPDATE 分支：若新候选没有 importance 而旧 claim 有，则继承旧 importance（其他 reconcile 规则不变）。
- `user-model-evidence-extraction`：
  - prompt 的元素形状加入可选 `"importance": <0~1 可选>`，并说明 0=可忽略、1=必须长期遵守/关键约束，无把握时省略；
  - 解析模型输出时读取 record.importance，数值有限则 clamp 到 0..1 写入 draft；否则忽略。
- 其他既有 extractors 不设 importance（保持可选）；直接 `remember` 或自定义 extractor 可显式提供。

## 2. 修改文件

- `sdk/memory-sdk/src/index.ts`：ExtractedClaimDraft.importance。
- `packages/context-memory/src/service.ts`：RememberInput/remember/writeExtractedClaims 传 importance。
- `packages/context-memory/src/algorithms.ts`：MEE prompt + parse/clamp importance。
- `packages/context-memory/src/reconcile.ts`：UPDATE 继承旧 importance。
- `packages/context-memory/test/memory.test.mjs`：MEE importance 0.8 断言；reconcile 更新继承 0.8；remember/custom extractor importance 进入 HR signal。
- 文档：本文件、README、migration-status。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **145 tests / 0 fail**（144 + 1）；memory 包 **37 pass / 0 fail**。
- 单测：
  - MEE 模型返回 importance 0.8 → `ExtractedClaimDraft.importance=0.8`，grounding/kind 过滤保持；
  - remember importance 0.75 → stored claim importance .75，HR recall 命中 `signals.importance=.75`；
  - custom extractor draft importance 0.6 → ingest 后 stored claim .6；
  - reconcile UPDATE incoming 无 importance、old .8 → 新 claim 继承 .8。
- 无 UI 变更，未重启沙盒；上一轮 CDP 保持有效。

## 4. 边界 / 后续

- 为可选字段与模型建议值，不是强制评分；内置确定性 extractors 不自动打分。
- MEE 解析只在模型自愿返回 importance 时生效，无额外模型调用/重试。
- 仍需迁移：默认 host embedding/rerank 适配器、lighten 剩余 Context Mode 会话 hook（prompt journal / SessionStart / compaction resume / tools/result）、Provider per-session 工具隔离、direct runtime 设置控件、bootstrap 等。
