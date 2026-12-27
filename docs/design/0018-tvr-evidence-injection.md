# 0018 · TVR 原文证据取回与注入

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：继续迁移 memory 领域；承接 [0017](0017-hybrid-importance-links.md) 之后 migration-status 中的「TVR 的宿主原文证据取回」。
- 关系：TVR 算法本身此前已迁入验证元数据；本轮补的是 **宿主召回注入层** 按 cite `(episode, seq)` 读原始会话事件并把证据附到注入文本，不改 TVR 排序、不改 UI 设置。

## 1. 现状与缺口

`tiered-verified-recall` 会把「query 精确实体不在 claim/support 中」或 `candidate` 状态标为 `verification.needsEscalation=true`，但 `recallInjection` 之前只渲染 claim 行，不读取原文。Forge 的注释说明由宿主召回注入层按 cite 的 `(episode, seq)` 取原始会话证据，取不到时保留 claim 并标「需要核对原文」。

## 2. 实现

### 2.1 证据来源

`packages/context-memory/src/service.ts` 的 `memory:recall` pre-step phase 在构造注入前：

```ts
const evidenceBySeq = new Map(
  conversationMessagesFromEvents(sessionEventsOf(context.payload))
    .map((message) => [message.seq, message.text]),
)
await service.recallInjection(context.query, config.defaultScopeKey, context.sessionId, evidenceBySeq)
```

- 复用已有 `events.ts` 的会话事件解析（真实 user / assistant / tool call & result；跳过 digest 与 host 注入消息）；
- 只读取当前 payload 中 `agent.session.snapshotEvents()` 可见的事件，不直接读 SQLite 或会话日志文件；
- map key 为事件 `seq`，value 为已提取文本。
- 证据查找按命中 claim 的 `support` 中第一个整数 `seq`（取 `support` 的 `episode` 作为显示元数据）；不跨 session 查找。

### 2.2 `recallInjection` 签名与行为

`MemoryService.recallInjection(query, scopeKey?, sessionId?, evidenceBySeq?)` 新增可选第四个参数（向后兼容）。

当当前选中 recaller 是 `tiered-verified-recall` 时，读取 `recallerSettingsById['tiered-verified-recall']`：

- `verifyLimit`（默认 2，0–5）：最多为多少条需要升级的命中附证据/缺失标记；0 不附。
- `verifyMaxChars`（默认 240，60–2000）：原文证据归一化空白后按 **Unicode 码点** 截断的前缀长度。

对每个命中：

1. 先照旧渲染 claim 行（预算不足会 break，保持旧行为）。
2. 若 `hit.verification.needsEscalation === true` 且未超过 verifyLimit：
   - 找到 support 的整数 seq；
   - 若 `evidenceBySeq.get(seq)` 是非空字符串，追加：
     `  ↳ 原文证据 seq=<seq>[ · episode=<episode>]: <clip(raw)>`
   - 否则追加：
     `  ↳ 需要核对原文：未能在当前会话取回 cite seq=<seq> 的原文`
   - 证据行也计入 `recallBudgetTokens`；预算不够时该行跳过且不增加 evidenceSeqs/count（claim 仍在）。
3. `Injection.message.source` 在原 `scopeKey/claimIds` 外，若有证据/缺失标记则带 `evidenceSeqs` 数组（找到原文与找不到都记录本次尝试的 seq；便于审计）。

`recallInjection` 未传 evidenceBySeq 或 seq 无原文时也能工作，只是标缺失；TVR 未启用/不是当前算法时 hits 没有 needsEscalation，与旧注入完全相同。

## 3. 修改文件

- `packages/context-memory/src/service.ts`：imports events helper；`recallInjection` 第四参；TVR 设置解析与证据行/预算/source.evidenceSeqs；phase 从 snapshotEvents 建 map 并传入。
- `packages/context-memory/test/memory.test.mjs`：2 个新测试（直接 recallInjection 找到原文/缺失标记；真实 `core.applyPreStep` phase 从 `snapshotEvents` 取到原文并附 evidenceSeqs）。
- 文档：本文件、README、migration-status。

## 4. UI

本轮无 UI 设置/字段变化；TVR 既有 `verifyEnabled / verifyLimit / verifyMaxChars` 已在设置 schema 中，继续生效。默认算法/卡片计数不变（23 卡 / tags70）。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **137 tests / 0 fail**（135 + 2）；memory 包 **32 pass / 0 fail**（30 + 2）。
- 单测：
  - TVR 召回注入传入 evidence map `{2: '原始证据：src/app.ts 的解析会因空指针崩溃，需要先检查配置。'}`：注入文本包含 `原文证据 seq=2` 和该原文片段；`message.source.evidenceSeqs=[2]`。
  - evidence map 为空：claim 仍注入，文本包含 `需要核对原文` 与 `seq=2`，`evidenceSeqs=[2]`。
  - 真实 phase `core.applyPreStep` 的 fake session `snapshotEvents` 含 seq2 原始 user message 与 seq7 当前 query：注入文本含 seq2 的原始证据（`src/app.ts 的修复需要保留回归测试`）与 `evidenceSeqs=[2]`，决策消息从 1 条变 2 条。
- 本轮未重启/重测 UI（无 UI 文案/代码改动）；既有上一轮 23 卡 CDP 与回归保持有效。

## 6. 已知边界 / 后续

- 证据只来自当前 live session 的 `snapshotEvents`。若原始消息已被压缩替换、超出 snapshot 或 cite seq 不在事件中，只能保留 claim 并标「需要核对原文」；不会读取磁盘会话日志或从 compression bookmark 反查（未来可接 bookmark/restore 源）。
- 证据按 support 中第一个整数 seq 查；多 support 不逐一尝试，与 forge 的 cite 首条语义一致。
- verifyLimit 的计数是「成功放入注入的证据/缺失标记条数」，若预算不足则未计数；没有将缺失尝试写入单独诊断计数器。
- 未开始：memory reconcile/consolidate、embedding/rerank 默认 host 适配器、Provider direct runtime/tools.deny、lighten 会话级工具管线。
