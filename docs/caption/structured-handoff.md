# Caption: 迁移 structured-handoff（SHS）压缩算法

- Task: 用户「继续迁移功能」；从 migration-status 的剩余压缩算法中，选择一个自包含、可立即迁移的切片。SHS 只需 message + 现有 `CompressionPorts.model`，不依赖尚未迁移的 HS session state 或 bookmark restore。
- Criteria:
  - 新增 `structured-handoff` 内置压缩算法；goal/constraint/failure/decision/user 确定性逐字锚点；可选模型 JSON 概括句；预算裁剪与 model fallback；
  - 模型项必须挂真实 seq/role，quoted 校验不盲信；无 model/错误/非 JSON/modelItems=false 均退回锚点；
  - 详情页 schema 自动生成 4 number + 1 boolean 设置，能保存/重置；
  - 不破坏既有 118 tests、UI 19 卡、默认 GFC/HR/UCE、历史 0010 设置回归；
  - UI 中文卡，lifecycle experimental（HS 未迁，不抢默认）；文档/截图同步。
- Gate: build / typecheck / 118 tests；`dsh_plugin_check`（0 fail / 2 既有 warn）；`dsh_project_check`（11 pass）；沙盒 3101 CDP selection 19 卡 + SHS 详情 + boolean 设置保存/重置 + 既有回归 + exceptions=[]。
- Flow: code change
- Approved: 2026-12-27，用户「继续迁移功能」

## Plan

1. [x] Port SHS anchors/corpus/model item validation/budget to suite message contract | gate: compression tests | done: 3 tests
2. [x] Register algorithm, add Chinese UI metadata + setting label | gate: summary + UI card | done: 19 cards
3. [x] Verify UI details/per-alg boolean and regressions | gate: CDP | done: 4-step SHS + full verify
4. [x] Docs / caption / screenshot / final gate | gate: docs links + checks | done

## Entries

## 1. SHS algorithm（`packages/context-compression/src/algorithms.ts`）

- Saw: Forge `compression-structured-handoff.mjs` 335 lines reads event objects (`eventText`, `isRealUser`, `tool/result`); suite has only `messages` and model port `complete(prompt)`.
- Decided: message-level adaptation:
  - goal=first user, constraint=hard-regex lines (max 6), user=recent N excluding goal, failure=error line from `isToolMessage`, decision=last 2 assistant.
  - model JSON prompt/corpus from messages; `shsParseModelItems` tolerant; `shsNormalizeModelItems` requires seq in input, role in set, nonempty normalized text; quoted only when text is substring of normalized source.
  - budget filter by role rank + estimateTokens(rendered items); meta includes items/quoted/dropped/fallback/modelError/tokensEstimate.
  - settings maxQuoteChars, recentUserMessages, maxInputChars, budgetTokens, modelItems.
  - export `structuredHandoffAlgorithm`; add to BUILTIN array; lifecycle experimental, note HS not migrated.
- Evidence: tests 118 pass; test 1 anchors; test 2 model item validation; test 3 fallback/invalid JSON/disabled. Build/typecheck OK.
- Caveat: Forge marks SHS deprecated (HS supersedes), but suite has no HS; use experimental + no replacement rather than pointing at non-existent id.
- Outcome: done

## 2. UI metadata

- Did: `ALGORITHM_ZH['structured-handoff']` title/description/tags; `SETTING_ZH.modelItems='让模型补充概括'`.
- Evidence: cdp SHS card `lifecycle=experimental`, text contains title + tags + description; default selection unchanged.
- Outcome: done

## 3. CDP

- selection: cards=19, lifecycleBadges=19, lifecycle counts {recommended:3,stable:7,experimental:3,deprecated:6}, tags=58; default checked GFC/HR/UCE; 19 select/detail zones.
- SHS detail: title 结构化交接摘要（SHS）/ structured-handoff / 实验; per-alg section has 4 number inputs, 1 switch, label 让模型补充概括; switchChecked true.
- Boolean save: click switch → false, overview `algorithmSettingsById['structured-handoff']={modelItems:false}`, notice 已保存; reset → true, overrides null, notice 已恢复此算法默认值; exceptions=[].
- Full cdp-verify still passes: GFC field 180→200 reset, HR .35→.3 reset, UCE fields 2, global save notice 已保存, detail back 19 cards, provider checkbox, settings toggle, wheel, auto-save failure rollback.
- Outcome: done

## Close

- Criteria: met. New algorithm usable and configurable via generic schema detail; model fallback deterministic; no default changes; docs/tests.
- Gate: build/typecheck/118 tests; plugin check 0 fail 2 existing warn; project check 11 pass; CDP good.
- Unverified / boundaries: no HS state/tree/reinject, no RC bookmark restore, no SGC/SGCM; no real-model quality evaluation; digest is text + meta not rich structured items.
- Plan: next migration candidates HS (needs session state), RC (needs bookmark/restore), SGC/SGCM, or memory embedding/rerank/consolidate and provider direct runtime/tools.deny. None started here.
