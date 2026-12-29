# 0019 · 写侧记忆对账 / consolidate（reconcileClaims）

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：继续迁移 memory 写侧生命周期；承接 [0018](0018-tvr-evidence-injection.md) 后 migration-status 中的 reconcile/consolidate。
- 关系：在 [0017](0017-hybrid-importance-links.md) 提供的 Claim importance/links 基础上，把 forge 的确定性写侧对账迁入 bundle；本轮不改 recall、默认算法或 UI。

## 1. 缺口

此前 `ingest` 每个 draft 都 `remember` 新 claim；`ingestUnique` 只做 `scope|text` 精确去重，不合并 support、不处理近似改写/过时替代，也不写 supersedes/related 链接。于是自动提取会不断堆积重复/过时记忆，HR 刚加入的链接信号也没有写侧生成者。

## 2. 纯函数：`packages/context-memory/src/reconcile.ts`

导出 `textSimilarity(a,b)` 与 `reconcileClaims({incoming,existing,now,settings})`（从 package index 导出）。

### 2.1 文本相似

- `normText`: 小写、空白折叠、trim；
- tokens: ASCII 词（`[a-z0-9_]+`，长度≥2）+ 中文连续串的 2-gram（单字保留单字）；
- `textSimilarity` = token Jaccard。

### 2.2 对账规则（对齐 forge `claim-reconcile`）

settings 默认：`updateSimilarity=0.6`、`relatedSimilarity=0.25`、`maxRelated=3`；可在纯函数调用中覆盖，service 本轮用默认值。

针对每个 incoming（`Claim & {op?, targetClaimId?}`）：

1. **显式 delete**（`op:'delete'` + targetClaimId）：目标必须 live 且同 scope；置 `state:'invalidated'` + `validTo:now`，不写候选；目标不存在则 noop+skippedNoop。
2. **NOOP**：
   - 同 scope + 同 kind 且 normalized text 相同（similarity≥0.999）且无显式 update；
   - 或 `op:'noop'` 且有目标；
   - 将新 support 合入旧 claim（新在前，按 episode/seq/quote 去重）；有变化才写回；原 claim 保留 `recordedBy`/id，不覆盖；无新增 claim。
3. **UPDATE**：
   - 显式 `op:'update'` 时找 exact / 同 kind 相似≥updateSimilarity 的目标；
   - 自动：无显式 add 且同 kind 最好匹配 similarity≥0.6；
   - 不同 id：旧 claim → `state:'invalidated'`、`supersededBy:candidate.id`、`validTo:now`、`_store.validToAuto=true`；新 claim 合并 candidate+old support（去重），写 `_store.reconcile={op:'update',targetClaimId,at,similarity}`，并加 `_store.links` `{type:'supersedes',claimId:old.id,at}`；新旧都进 `toWrite`。
   - 同 id：原地更新，state 回到 observed，记录 reconcile in-place。
4. **ADD**：无匹配；新 claim state 默认 observed；对同 scope 中 similarity≥relatedSimilarity 的 live claim 取前 maxRelated，逐个加 `{type:'related',claimId,at,similarity}` 到 `_store.links`；显式 op 时记 `_store.reconcile={op:'add',at}`。

返回值：`{ok:true, operations:[{op,claimId,targetId?,reason}], toWrite, summary:{add,update,delete,noop}, skippedNoop, settings}`。

生命周期字段在同一模块处理：`validTo`、`supersededBy`、state 更新；不自动删除；没有显式 op 永远只做加/更新/忽略。

### 2.3 SDK 契约补充

`Claim` 增加可选 `validTo?: number`；`ClaimLink` 支持 `{claimId,type?,at?,similarity?}`；`Claim._store` 增加 `reconcile?`、`validToAuto?` 及扩展键。向后兼容旧字符串 links 与无这些字段的 claims。

## 3. Service 集成

- `MemoryService.ingest` 与 `ingestUnique` 现在共用 `writeExtractedClaims`：
  1. 给每个提取 draft 分配 `store.nextId()`，填 kind/state=observed/scope/support/tags/pinned/recordedBy；
  2. `reconcileClaims({incoming, existing: store.list(), now})`；
  3. 将 `plan.toWrite` 全部 `store.put`；
  4. `added` 为 add/update 产生的新 active claim（update 时新 claim 在 added；被 invalidated 的旧 claim 不在 added）；NOOP 只合并 support，不返回 added。
- `IngestOutcome` 新增可选 `operations` 和 `summary`，调用方可核对 add/update/delete/noop 计数。
- `ingestUnique` 移除旧的 scope|text 精确去重（它忽略 kind 且不合并 support），统一走 reconcile。
- `remember` 保持原低层创建语义（显式创建不自动 reconcile）；memory tools 的 `memory_extract_now` 走 `ingestUnique`，自动获得对账能力。

## 4. 修改文件

- `sdk/memory-sdk/src/index.ts`：Claim.validTo、ClaimLink 结构扩展、_store.reconcile/validToAuto。
- `packages/context-memory/src/reconcile.ts`（新）：textSimilarity + reconcileClaims + 类型。
- `packages/context-memory/src/index.ts`：导出 reconcile。
- `packages/context-memory/src/service.ts`：writeExtractedClaims + ingest/ingestUnique 接入；IngestOutcome 扩展。
- `packages/context-memory/test/memory.test.mjs`：4 个新测试（exact NOOP 合并 support/保留 recordedBy；相似 UPDATE 失效旧 claim、supersedes link、support 合并；related link ADD；service ingestUnique 三轮 exact→update 集成）。
- 文档：本文件、README、migration-status。

## 5. UI

无 UI 变化：没有新增可调 settings/schema，选择面保持 23 卡 / tags70；默认仍 GFC/HR/UCE。`ingestUnique` 的行为变化通过 memory 服务内部生效。

## 6. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **141 tests / 0 fail**（137 + 4）；memory 包 **36 pass / 0 fail**（32 + 4）。
- 单测：
  - exact match（大小写/多空白差异）：summary.noop=1/add=0，toWrite 无新 claim；旧 claim support 1→2，recordedBy 仍为 first。
  - 相似更新（always use pnpm for tests → …for project tests）：old invalidated + supersededBy=new + validTo=200 + validToAuto；new support 2 条、links 含 supersedes、reconcile.op=update。
  - 低于更新阈值的 related add：新 claim links 含 `{type:'related',claimId:'old'}`。
  - service：自定义 capture extractor 三次 ingestUnique：first add=1；second exact dup added=0/noop=1/store.size=1/support=2；third similar update → old invalidated + supersededBy 新 id、new support=3、links 有 supersedes。
- 本轮无 UI 改动，未重启沙盒/未重拍；上一轮 23 卡 CDP 保持有效。

## 7. 已知边界 / 后续

- 本轮 service 使用默认 reconcile 阈值，未加 UI/配置项；`op/targetClaimId` 只支持纯函数调用/自定义 incoming，built-in extractors 不产生显式 delete/update。
- 对账只在提取写入路径（ingest/ingestUnique）启用；`remember` 与 memory 工具的手动 adjudicate/supersede 仍按既有 API，不自动 consolidate。
- related/supersedes links 现在会由写侧产生，HR v3 可消费；importance 仍无写侧产生者。
- 仍需迁移：默认 host embedding/rerank 适配器、Provider direct runtime/tools.deny、lighten 会话级工具管线与 hook 行为；另有将 reconcile 阈值暴露到设置 UI 的可选后续。
