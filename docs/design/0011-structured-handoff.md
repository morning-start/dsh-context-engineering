# 0011 · 迁移 structured-handoff（SHS）压缩算法

- 日期：2026-12-27
- 状态：已实现并在沙盒验证
- 触发：用户「继续迁移功能」，承接 [migration-status](../migration-status.md) 的剩余压缩算法清单。
- 关系：在 [0010](0010-per-algorithm-settings.md) 的逐算法设置/schema 表单之上新增内置算法；不改 SDK 契约、不加依赖、不改 UI 结构。默认仍为 GFC；SHS 在 0011 时为 experimental，[0015](0015-hierarchical-summary.md) 迁移 HS 后已按 forge 改为 `deprecated`（`replacedBy:'hierarchical-summary'`）。
- 选择此切片的原因：在尚未迁移的压缩算法中，SHS 最自包含（只需要 message + 现有 `CompressionPorts.model`）。HS 依赖 session state（摘要树/重注入）、RC/SGC 依赖 bookmark/sidecar 恢复、SGCM 依赖 SGC，均比 SHS 涉及更多新契约；本轮先把 SHS 的 message-level 版本迁完并验证。

## 1. Forge SHS → Engineering 适配

Forge 源：`dsh-context-forge/algorithms/compression-structured-handoff.mjs`。Engineering 只消费 `CompressionRequest.messages`（`seq/role/text`），模型口是 `ports.model.complete({system,user,maxTokens})`，没有 event 对象或 `model.invoke`。

### 1.1 确定性逐字锚点（不调模型也能用）

- `goal`：第一条 `role==='user'` 消息；优先错误行，否则归一化后的消息前缀，截断 `maxQuoteChars`。
- `constraint`：所有 user 消息逐行匹配 `SHS_HARD_RE`（必须/不要/never/must/always…），最多 6 条，逐字前缀。
- `user`：除最初 goal 外最近 `recentUserMessages` 条 user 消息。
- `failure`：`isToolMessage` 消息里第一条错误行（复用 `FFE_ERROR_LINE_RE`，跳过 `CategoryInfo` 等样板行/`~` 行）。
- `decision`：最近 2 条 assistant 消息，按 `anchorText` 取错误行或原文前缀。
- 所有锚点都带 `{seq, role, text, reason, quoted:true}`；去重键为 `seq + role + text`。只使用 message 的 `seq`，不猜测原始 event id（适配说明）。

### 1.2 可选模型归纳

- `modelItems`（boolean，默认 true）且 `ports.model` 存在时，把消息组成带 `[seq N | role]` 的 corpus；优先首条 user、最近 user、含错误的 tool、最近 6 条 assistant，再按新→旧补其余消息，`maxInputChars` 限制总长度（每条先限 `max(200, maxInputChars/4)`）。
- 提示词要求只输出 JSON 数组：`{seq, role, text, quoted, reason}`，role ∈ `goal|user|constraint|failure|decision|unverified`。
- 解析容忍 ```json 包裹/前后闲聊/`{items:[…]}`；宽松 JSON 解析失败则 `modelError='model-output-not-json'`，只用锚点。
- `shsNormalizeModelItems`：seq 必须在本次输入消息里、role 必须在集合里、text 归一化后非空；`quoted` 只有 text 是原消息归一化文本的子串时才保留 true，否则强制 false（模型自己写 quoted:true 不采信）。summary 项仍挂在真实 seq 上。
- `modelItems=false` / 无 model / 模型异常 / 非 JSON → `modelUsed:false, fallback:true`，确定性锚点仍产出可用摘要；`meta.modelError` 记录原因。

### 1.3 预算、渲染与返回

- settings schema（全部自动进入 0010 的详情表单）：
  - `maxQuoteChars` number 20–2000 默认 200
  - `recentUserMessages` number 0–10 默认 2
  - `maxInputChars` number 500–50000 默认 6000
  - `budgetTokens` number 40–40000 默认 500
  - `modelItems` boolean 默认 true
- 候选按 role rank（goal 0 → user 1 → constraint 2 → failure 3 → decision 4 → unverified 5）再 seq 排序；逐项装入，`estimateTokens(renderItems)` 超 `budgetTokens` 则丢弃（记录 `dropped.failures/users/count`）。
- `kept` 再按 rank/seq 排序；digest 头为 `[context-compression · structured-handoff] kept N item(s); model items included|anchors only; dropped N. Use the history if a detail is missing.`，正文 `[seq N · role] text`。
- 全空返回 `digest:'' / replacedSeqs:[]`，不替换窗口。
- `meta`: `foldedCount` / `anchorCandidates` / `modelItems` 数 / `modelUsed` / `fallback` / `modelError?` / `kept` / `dropped` / `items` / `tokensEstimate`。`items` 保留 `quoted` 供诊断/未来结构化渲染；当前 bundle 的 digest 协议仍是一段文本。
- 新增测试导出 `structuredHandoffAlgorithm`，加入 `BUILTIN_COMPRESSION_ALGORITHMS`；不改变 `model-summary` 等已有算法。

### 1.4 生命周期

Forge 里 SHS 被标记 deprecated（replacedBy HS）。在 0011 当时 Engineering 尚未迁 HS（依赖 session state），也没有 HS 可替代，因此当时以 **experimental** 迁入，`replacedBy:null`，note 写明「forge SHS 的消息级版本；摘要树（HS）尚未迁移」；[0015](0015-hierarchical-summary.md) 迁移 HS 后已改为 `deprecated` / `replacedBy:'hierarchical-summary'`。默认选择仍是 GFC。

## 2. UI

- `ALGORITHM_ZH['structured-handoff']`：标题「结构化交接摘要（SHS）」、中文描述、tags `交接摘要 / 逐字锚点 / 有模型更佳`。
- `SETTING_ZH.modelItems = '让模型补充概括'`；其它字段复用既有中文映射。
- 无需新 UI 代码：0010 的 schema 表单自动生成 4 个 number + 1 个 boolean（`SettingRow` switch）字段。沙盒实测 SHS 详情：`numberInputs=4`、`switches=1`、label「让模型补充概括」存在；开启时 switch `aria-checked=true`。
- 列表卡自动出现在压缩实验组；无「当前使用」默认变化（默认 GFC/HR/UCE 不变）。

## 3. 修改文件

- `packages/context-compression/src/algorithms.ts`：SHS schema/regex/锚点/corpus/JSON 解析/normalize/run/export + 注册进 BUILTIN。
- `packages/context-compression/test/compression.test.mjs`：3 个 SHS 测试；内置算法列表期望加 `structured-handoff`。
- `packages/context-engineering/client.js`：SHS 中文标题/描述/标签；`SETTING_ZH.modelItems`。
- 文档：本文件、caption `docs/caption/structured-handoff.md`、README / migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；`pnpm -r --if-present test` **118 pass / 0 fail**（115 → 118，3 个 SHS 测试）。
- `dsh_plugin_check packages/context-engineering`：0 fail / 2 既有 warn；`dsh_project_check`：11 pass（在最终门禁中复跑）。
- 单测：
  - 无 model：digest 包含 `[seq 1 · goal]`、`[seq 2 · failure] Error: ENOENT missing file`、`[seq 3 · constraint] Do not change the public API.`、`[seq 4 · decision]`、`[seq 5 · user]`；`modelUsed=false/fallback=true`，全部 item quoted=true；过滤 CategoryInfo/preface。
  - 有 model：返回含 `SQLite for the local cache`（引文原串，quoted=true）与 `Need to verify migration cost`（概括句，quoted=false）；`seq 99` / role `unknown` 被丢弃；模型标 quoted:true 但不是原文子串的项会被判 quoted=false。
  - 非法模型输出/异常/`modelItems=false`：fallback，`modelError='model-output-not-json'` or 模型错误；false 时不调用模型。
- 沙盒 3101 (`suite-check`, 1440×1100) CDP：
  - selection：`cards=19`（压缩 9），`lifecycleBadges=19`，`lifecycle={recommended:3, stable:7, experimental:3, deprecated:6}`，tags 58；默认仍 GFC/HR/UCE。
  - SHS 卡片：`lifecycle=experimental`，标题「结构化交接摘要（SHS）」，tags 三个；详情标题/id/实验；per-alg 表单 `numberInputs=4`、`switches=1`，label「让模型补充概括」。
  - 切换 SHS 的 `modelItems` switch：`true→false` → overview `algorithmSettingsById['structured-handoff'] = {modelItems:false}`、notice「已保存」；reset → true / override null / notice「已恢复此算法默认值」。`exceptions=[]`。
  - 既有 cdp-verify 全链路回归（选择自动保存、mock fail 回滚、详情设置保存/重置、Provider 多选、设置页 toggle、wheel、生命周期、GFC/HR/UCE 字段）通过。
- 截图：`tmp/ui/selection-panel-{cdp,dark}.png`（19 卡）等重拍；SHS 详情结构化卡在 UI 中由同一 schema 表单呈现。

## 5. 已知边界 / 剩余

- 只迁了 SHS 的 message-level 版本：原 forge 的 `quoted:true` item 校验/结构化摘要数组/DigestMessage JSON 在 Engineering 里压缩为文本 digest + meta.items；`quoted` 不直接显示在 digest 正文。
- HS 的摘要树/跨次压缩 session state/重注入仍未迁移；RC 的 bookmark/`context_restore` 已于 [0012](0012-recoverable-cascade.md) 迁移，SGC 规则版于 [0013](0013-self-governing-context.md) 迁移，SGCM 模型 planner 于 [0014](0014-self-governing-context-model.md) 迁移。
- 没有真实模型下对 SHS 摘要质量做评估；沙盒测试用 deterministic fallback 与伪模型端口。
- SHS 在 0011 时是 experimental，不抢默认；[0015](0015-hierarchical-summary.md) 迁移 HS 后改为 deprecated（replacedBy HS），进入兼容折叠组。
