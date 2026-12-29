# 0012 · 迁移 recoverable-cascade（RC）与 context_restore

- 日期：2026-12-27
- 状态：已实现并在沙盒真实入口验证
- 触发：用户「继续完成迁移」，承接 [migration-status](../migration-status.md) 的剩余压缩算法清单。
- 关系：在 [0011](0011-structured-handoff.md) 的 SHS 之后新增第 10 个压缩算法 / 第 20 张算法卡；复用 0010 的逐算法 schema 表单；给 bundle 增加首个 bookmark 持久化与恢复工具。
- 选择此切片的原因：RC 是剩余算法中最能形成完整用户能力闭环的一项——`[bookmarks]` 不再只是提示文本，而能通过 `context_restore` 真正取回原文；HS 需要新的 session state，SGC/SGCM 需要额外的对象 planner，memory embedding/rerank 需要新端口。

## 1. RC 消息级算法

Forge 源：`dsh-context-forge/algorithms/compression-recoverable-cascade.mjs` + `context-bookmarks.mjs`。Engineering 的 `CompressionRequest` 只有 `seq/role/text`，没有 event 类型/对象图，因此按消息角色适配。

### 1.1 settings

`recoverable-cascade`（experimental, deterministic, usesModel=false）新增 schema：

| key | 类型/范围 | 默认 |
|---|---|---|
| `keepRecentToolEvents` | number 0–12 | 2 |
| `maxQuoteChars` | number 20–2000 | 200 |
| `maxLinesPerRecentEvent` | number 1–10 | 3 |
| `maxBookmarks` | number 0–64 | 16 |
| `recentUserMessages` | number 0–10 | 2 |
| `recentDecisions` | number 0–6 | 2 |
| `budgetTokens` | number 40–40000 | 500 |

（`budgetTokens` 是 bundle 算法的显式设置；forge 由引擎传 budget。）

### 1.2 锚点

- `goal`：第一条 user 的归一化前缀（截断 `maxQuoteChars`）。
- `failure`：全部 tool 消息按新→旧找错误行（`FFE_ERROR_LINE_RE` / 样板行过滤），最多 8 条。
- `constraint`：user 逐行匹配 `SHS_HARD_RE`，最多 6 条。
- `user`：除 goal 外最近 N 条。
- `decision`：最近 N 条 assistant 的 `quoteLineOf` 前缀。
- 所有锚点 `quoted:true`。

### 1.3 Stage 0/1/2 与 bookmarks

- 最近 `keepRecentToolEvents` 条工具消息用 `keyLinesForMessage` 取关键行（错误/退出码/摘要/头尾）。
- 旧工具消息（不在最近 N 条）进入 Stage 0：以 `p<seq>.<kind>` bookmark 代替正文；kind 由 `rcToolPointerKind` 识别 search/read/test/edit/other；最近工具本身也生成 bookmark（因为只保留了关键行）；更早的 assistant 进入 Stage 1 bookmark。
- Stage 2：候选按 goal → failure → constraint → user → decision → 最近工具关键行逐项装入，超出 `budgetTokens` 的项记入 `dropped`（failure/user 单独记录）；bookmarks 只在 `items + [bookmarks]` 能放进同一预算时保留。
- digest 头：`[context-compression · recoverable-cascade] kept N item(s); bookmarks N; dropped N. Use context_restore with a bookmark seq to recover the original message.`；正文 `[seq N · role] text`；末尾 `[bookmarks] p<seq>.<kind>=<seq> ...`。
- `meta`: `foldedCount/items/bookmarks/dropped{...}/stats.cascade{stage0MaskedTools,stage1FoldedAssistants,stage2BudgetDropped}/tokensEstimate`。
- 没有足够 kept 且没有 bookmark 时返回空 digest / 不替换；有 bookmark 但 kept 为空仍可输出只含书签的 digest。

## 2. Bookmark 持久化

- 新文件 `packages/context-compression/src/bookmarks.ts`：
  - `CompressionBookmarkRecord {seq, role, text, bookmark, capturedAt}`；
  - `CompressionBookmarkStore` 接口（save/restore/list）；
  - `InMemoryCompressionBookmarkStore` 供单测/自定义宿主；
  - `FileCompressionBookmarkStore` 默认路径 `<DSH_HOME>/context-engineering/compression/bookmarks.json`，结构 `{version:1, sessions:{sessionId:{seq:record}}}`；写入 mkdir + tmp + rename；读取时校验并丢弃非法记录。
- `session-compression.ts` 的 `attempt()` 在 net-saving 通过、`applySurfaceReplacement` 成功之后，用 `result.meta.bookmarks` 的 `seq/id` 从本次 middle messages 取回完整 `text/role`，写 store（`capturedAt=now()`）。`not-enough-net-saving`、plan/覆盖失败、apply 失败等都在此之前 return，不落盘。
- 原文不进入 digest；digest 只含 bookmark 的 seq 指针。store 只按 `sessionId` 隔离。
- `CompressionService.restoreBookmark(sessionId, seq)` 仅查询 store，返回 record 或 null；`CreateCompressionServiceOptions.bookmarkStore` 可注入自己的 store。

## 3. `context_restore` 工具

- 在 `context-compression/src/tools.ts` 新增 `createRestoreTool(service)`，并在 plugin `mount()` 中与 `context_compress_now` 一起注册；注册失败单独 warn，不影响另一个工具。
- 参数（`additionalProperties:false`）：`seq` integer≥0（也容忍纯数字字符串）、可选 `bookmark` 字符串 `p<seq>.<kind>`；两者都给时要求 seq 一致；至少给一个。
- 成功：`{ok:true, seq, role, bookmark, text}`；失败：`{ok:false, reason}`，reason 有 `missing-seq | invalid-seq | invalid-bookmark | bookmark-seq-mismatch | no-session | not-found`（异常时 `internal-error`）。
- 从 `exec.agent.session` / `exec.agent.id` 取当前 live session（与 `context_compress_now` 同一约定）；只读、幂等、`isConcurrencySafe: true`；不改 surface/store。
- registration/schema 测试与真实 sandbox tool_call 已验证。

## 4. UI

- `ALGORITHM_ZH['recoverable-cascade']`：标题「可恢复级联（RC）」、中文描述、tags `可恢复 / 上下文书签 / 零模型`。
- `SETTING_ZH` 补 `maxBookmarks: 最多保留可恢复书签`、`recentDecisions: 保留最近助手结论`（复用已有 keepRecentToolEvents/maxQuoteChars/maxLinesPerRecentEvent/recentUserMessages/budgetTokens）。
- lifecycle=experimental，`replacedBy:null`；不抢默认，默认仍是 GFC/HR/UCE。卡片自动在第 20 位出现，详情页自动生成 7 个 number 设置（无 boolean）并可保存/重置；不新增专门 UI 代码。

## 5. 修改文件

- `packages/context-compression/src/algorithms.ts`：RC schema / 锚点 / pointerKind / bookmark 预算 / run / 注册。
- `packages/context-compression/src/bookmarks.ts`：新文件，store 实现。
- `packages/context-compression/src/session-compression.ts`：成功后持久化 hook。
- `packages/context-compression/src/service.ts`：`restoreBookmark` / bookmarkStore option。
- `packages/context-compression/src/tools.ts`：`createRestoreTool` / args 解析。
- `packages/context-compression/src/index.ts`：导出 bookmarks + 注册 `context_restore`。
- `packages/context-engineering/client.js`：RC 中文元数据 + 2 个 setting 标签。
- `packages/context-compression/test/compression.test.mjs`：RC / FileStore / session 成功失败持久化 / restore tool / registered order 测试。
- docs：本文件、migration-status、README；测试临时 mock/overlay 位于 `tmp/`（非产品代码）。

## 6. 验证

- 全量：`pnpm build`、`pnpm typecheck`、`pnpm -r --if-present test` 通过，**123 tests / 0 fail**（原 118 + RC 5）；compression 包 **32 pass / 0 fail**（原 27 + 5）：
  - RC 输出 goal/constraint/decision/user/failure、`[bookmarks] ... p2.s=2`、stage0=1 / stage1=1、`tokensEstimate<=1000`、`maxBookmarks=1` 上限。
  - FileStore 跨实例 round-trip、错 session/seq 返回 null。
  - 成功 RC compression → `restoreBookmark('rc-session',2)` 返原文 tool / bookmark p2.s，seq1 assistant 也有记录；failed `not-enough-net-saving` 不 append / store 空 / restore null。
  - `context_restore` seq / bookmark / 双参；not-found / no-session / missing-seq / invalid-seq / invalid-bookmark / mismatch 的精确 envelope。
  - tools 注册顺序 `['context_compress_now','context_restore']`。
- 沙盒 UI（3101，1440×1100 CDP）：selection `cards=20`, lifecycle `{recommended:3,stable:7,experimental:4,deprecated:6}`, tags=61, 20 select + 20 detail zones，默认仍 GFC/HR/UCE；RC detail 7 个 number + 0 switch，中文 labels 齐全；`keepRecentToolEvents 2→1` 保存回读 override，reset 回 2 / override null；既有 cdp-verify 全链路通过，`exceptions=[]`。
- 真实入口（headless `dsh --profile sb-headless --patch tmp/rc-headless-overlay.yml --json`，本地 mock OpenAI 3199，session `session-ad9a282e-78af-453a-ac74-f66d320934da`）：
  - RC 自动压缩日志 `algorithm=recoverable-cascade`、`replacedSeqs=[8,9,10,11,16]`；模型请求包含 `[bookmarks] ... p16.a=16`；
  - mock 模型实际发起 `tool_call context_restore {"seq":16}`；tool message `{ok:true, seq:16, role:"assistant", bookmark:"p16.a", textLength:2200, repeatedReplies:200}`，即原 assistant 的 200 次 `mock reply ` 完整 2200 字符；final 为 `RESTORE_OK ...`；
  - `<sandbox DSH_HOME>/context-engineering/compression/bookmarks.json` 存在，本 session 3 条、含 seq16。
- 注：headless 第 2 轮未触发压缩属正常（当时还没有可替换 middle）；第 3 轮出现真实 digest 并触发压缩。第 1 次 mock 误把末尾 system reminder 当用户文本而返回 `RESTORE_SETUP_NOT_READY`；改为扫描全部 user 文本后恢复成功（记录为 dead end，不是产品失败）。

## 7. 已知边界 / 后续

- 仍只迁了 RC 的 message-level 版本：没有 forge 的 skill 事件识别/Skill 锚点；bookmark kind 用简化角色+关键字检测；`quoted` 仅用于诊断，digest 正文仍是文本。
- `bookmarks.json` 没有 TTL/自动清理，会随压缩会话增长；`seq` 只在当前 sessionId 下有效。`context_restore` 返回完整原文给调用方，这是工具本意；使用方需遵守本地 DSH_HOME 的访问边界。
- 持久化失败目前不会回滚已替换的 surface（`save` 返回 false 仅吞掉，不改变压缩成功结果）；后续可记录 warning / 将失败暴露到运行记录。
- 未迁 HS（session state 摘要树/重注入）、memory embedding/rerank/consolidate、provider direct runtime/tools.deny、lighten 会话级工具管线；SGC 规则版已于 [0013](0013-self-governing-context.md) 迁移，SGCM 模型 planner 于 [0014](0014-self-governing-context-model.md) 迁移。
- 未在真实模型上评测 RC 的关键行/书签质量；本轮验证用确定性 mock 模型 + 真实 headless tool 链。
