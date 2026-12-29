# 0013 · 迁移 self-governing-context（SGC）压缩算法

- 日期：2026-12-27
- 状态：已实现并在沙盒验证
- 触发：用户「继续完成迁移，每迁移一个，提交一个」，承接 [migration-status](../migration-status.md) 的剩余压缩算法清单。
- 关系：在 [0012](0012-recoverable-cascade.md) 之后新增第 11 个压缩算法 / 第 21 张算法卡；复用 0010 的逐算法 schema 表单，以及 0012 的 bookmark store 与 `context_restore`。本文记录 SGC（规则 planner）；SGCM（模型 planner）已由 [0014](0014-self-governing-context-model.md) 迁移，HS 仍未迁。

## 1. 选择理由与范围

Forge 源：`dsh-context-forge/algorithms/compression-self-governing-context.mjs`。它在 forge 中通过 `buildSelfGoverningSnapshot(events)` 把上下文看成对象：

- user turn：从真人 user message 开始到下一个 user 之前；
- tool span：一个 tool/result 事件；
- skill state：由 skill 注入事件识别。

Engineering 的 `CompressionRequest.messages` 只有 `seq/role/text`，所以本轮用 message-level 适配：

- turn：由 `role==='user'` 的消息起始，累积直到下一条 user；
- tool span：`isToolMessage(message)`；
- skill state：按空集处理（message 契约没有 skill event；`keepSkillObjects` 保留在 schema 中兼容 forge，但当前没有 skill 对象可作用）；
- duplicate：归一化文本相同的旧 tool（保留最新一个）。

目标是确定性规则 planner，不调用模型、不新增持久化格式：SGC 产生的 `p<seq>.<kind>` bookmarks 与 RC 共用 store/restore 链路。

## 2. 对象快照与规则 planner

### 2.1 对象

`sgcSnapshot(messages)` 返回 users / assistants / tools / turns / duplicateSeqs：

- turns 按 seq 扫描，遇 user 新建 `turn-<seq>`，记录 `startSeq/endSeq/userSeq/seqs`；
- 每个 tool 进入 tools；归一化后文本相同的旧 tool 进入 `duplicateSeqs`，最新一个不进入。

### 2.2 planner 动作

settings 预设有 `foldOldTurns=true`、`maskOldTools=true`、`pruneDuplicates=true`：

- turn：最后 `keepRecentTurns` 个为 `keep`；更早的 turn 在 `foldOldTurns` 开启时为 `fold`，否则 `keep`。
- tool：最后 `keepRecentToolObjects` 个为 `keep`；更早的在 `maskOldTools` 开启时为 `mask`，否则 `keep`；若 `pruneDuplicates` 开启且该 tool 在 duplicateSeqs 中，则动作覆盖为 `prune`（即使它本来在最近窗口内）。
- `maskedTools` = action 为 mask 或 prune 的 tool；`keptToolObjects` = action 为 keep 的 tool。
- `foldedAssistants` = seq 落在被 fold turn 内的 assistant。
- `oldTurns` = fold turn；`oldTools` = 仅 mask（不含 prune）。

`planSelfGoverning` 的输出不是持久状态，只是本次 run 内的动作 map。

## 3. 锚点、预算与 bookmarks

候选锚点（均为 `quoted:true`，按 forge 的候选顺序进入）：

- `goal`：第一条 user 的归一化前缀；
- `constraint`：user 行匹配 `SHS_HARD_RE`，最多 6 条；
- `failure`：tools 新→旧找首个错误行，最多 8 条；
- `user`：最近两条 user（跳过 goal）；
- `decision`：最近两条 assistant 的 `quoteLineOf` 前缀。

kept tool 对象（action=keep）按新→旧用 `keyLinesForMessage` 取关键行（错误/退出码/摘要/头尾），最多 `maxLinesPerTool` 行。所有项逐项装入 token 预算，超出记入 `dropped`；`budgetTokens` 为 bundle 显式 setting（forge 由引擎传 budget）。

bookmark 候选顺序与 forge 一致：maskedTools（含 prune，新→旧）→ keptToolObjects（新→旧）→ foldedAssistants（新→旧）；`rcBookmarksWithinBudget` 去重并按 `maxBookmarks`/预算截断，按 seq 排序输出 `[bookmarks] p<seq>.<kind>=<seq> ...`。

digest 头：

`[context-compression · self-governing-context] kept N item(s); bookmarks N; objects N; dropped N. Use context_restore with a bookmark seq to recover the original message.`

正文随后为 items 与 bookmarks 行；`meta` 包含 `items/bookmarks/dropped`、`stats.objects{turns,toolSpans,skillStates,total}`、`stats.actions{keptTurns,foldedTurns,keptToolObjects,maskedTools,prunedDuplicates}`、`bookmarks/kept` 与 `tokensEstimate`。

## 4. 设置 schema

| key | 类型/范围 | 默认 | 说明 |
|---|---|---|---|
| `keepRecentTurns` | number 0–20 | 2 | 最近的 turn 保留为活跃对象 |
| `keepRecentToolObjects` | number 0–20 | 2 | 最近的工具对象保留关键行 |
| `foldOldTurns` | boolean | true | 折叠旧 turn（其 assistant 进入 bookmark） |
| `maskOldTools` | boolean | true | 旧工具对象改为 typed bookmark |
| `pruneDuplicates` | boolean | true | 相同归一化文本的旧工具只留 bookmark，保留最新 |
| `keepSkillObjects` | number 0–4 | 1 | 兼容 forge 的 skill 对象设置；当前 message 契约无 skill 对象 |
| `maxQuoteChars` | number 20–2000 | 200 | 每个锚点/工具行最大字符 |
| `maxLinesPerTool` | number 1–10 | 3 | 每个 kept 工具对象最多关键行 |
| `maxBookmarks` | number 0–64 | 24 | bookmark 上限 |
| `budgetTokens` | number 40–40000 | 500 | items + bookmarks 的 token 预算 |

## 5. UI

- `ALGORITHM_ZH['self-governing-context']`：标题「自治理上下文（SGC）」、中文描述、tags `对象规划 / 规则 planner / 可恢复`。
- `SETTING_ZH` 新增 7 个标签：`最近保留几个 turn`、`最近保留几个工具对象`、`折叠旧 turn`、`掩码旧工具对象`、`剪掉重复工具对象`、`保留几个最近 skill state`、`每条工具对象最多几行`；其余复用现有标签。
- lifecycle `experimental`，`replacedBy:null`，不抢默认（默认仍是 GFC/HR/UCE）。
- 0010 schema 表单自动生成 **7 number + 3 boolean = 10 字段**，无需改详情组件。

## 6. 修改文件

- `packages/context-compression/src/algorithms.ts`：`SGC_SCHEMA`、`sgcSnapshot`、`sgcPlan`、`selfGoverningContextAlgorithm`、built-in 注册。
- `packages/context-compression/test/compression.test.mjs`：两条 SGC 算法单测 + 一条 SGC session 持久化/restore 测试 + built-in id 列表。
- `packages/context-engineering/client.js`：SGC 中文卡与 7 个 setting 标签。
- 文档：本文件、migration-status、README。

## 7. 验证

- `pnpm build`、`pnpm typecheck` 通过；compression 包 **35 pass / 0 fail**（原 32 + 3）；全量 **126 tests / 0 fail**（原 123 + 3）。
- SGC 默认设置（turn/tool 对象）：
  - `stats.objects = {turns:3,toolSpans:3,skillStates:0,total:6}`；
  - `stats.actions = {keptTurns:2,foldedTurns:1,keptToolObjects:1,maskedTools:1,prunedDuplicates:1}`；
  - `bookmarks` 覆盖 seq `[2,3,5,8]`（folded assistant 2、重复 tool 3、旧 tool 5、保留 tool 8）；digest 含 `p3.s=3` / `p5.t=5` / `p8.s=8`；
  - token 估算 ≤ 2000。
- 开关全关：actions `{keptTurns:2,foldedTurns:0,keptToolObjects:2,maskedTools:0,prunedDuplicates:0}`，bookmarks `[2,5]`，turns=2。
- SGC session：`autoCompressSession` 设置 `algorithmId=self-governing-context`、`keepRecentTurns:0`，成功后 `restoreBookmark('sgc-session',2)` 返回原 tool 文本/p2.s，store 含 seq1 assistant；复用 0012 的 store 与 restore。
- 沙盒 CDP（suite-check 3101，1440×1100）：selection `cards=21`, `lifecycle={recommended:3,stable:7,experimental:5,deprecated:6}`, `hasTags=64`, `algorithmSelectZones=21`, `algorithmDetailZones=21`, 默认不变；SGC detail `numberInputs=7`, `switches=3`；保存 `keepRecentTurns 2→1` 回读；切 `foldOldTurns true→false` 回读 `{keepRecentTurns:1,foldOldTurns:false}`；reset 后值 2 / 三 switch true / overrides null；既有 cdp-verify 全链路回归，`Runtime.exceptionThrown=[]`。
- 截图：selection 浅/深截图重拍，SGC 卡在压缩组第 11 位。

## 8. 已知边界 / 后续

- 本文只迁规则版 SGC；`self-governing-context-model`（SGCM，模型 planner）已由 [0014](0014-self-governing-context-model.md) 迁移，HS（session state 摘要树/重注入）仍未迁。
- message 契约没有 skill event，`keepSkillObjects` 只是兼容 schema；skill 对象/锚点在本实现中为空。
- `quoted` 仅在 meta 诊断；digest 仍是文本 + bookmarks。
- 未在真实模型下评估 SGC 对象动作选择质量；本轮用确定性单测 + UI 实测 + 共享 restore 链路测试。
- bookmark store 的 TTL/自动清理和持久化失败回滚问题同 0012，未在本轮解决。
