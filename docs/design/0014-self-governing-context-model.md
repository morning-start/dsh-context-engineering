# 0014 · 迁移 self-governing-context-model（SGCM）模型 planner

- 日期：2026-12-27
- 状态：已实现并在沙盒验证
- 触发：用户「继续迁移」，承接 [migration-status](../migration-status.md) 的剩余压缩算法清单。
- 关系：在 [0013](0013-self-governing-context.md) 的规则版 SGC 之上新增模型 planner（第 12 个压缩算法 / 第 22 张算法卡）；复用 SGC 的对象快照、planner、渲染、bookmark store 与 `context_restore`。本轮只迁 SGCM；HS 已由 [0015](0015-hierarchical-summary.md) 迁移。

## 1. 选择理由与范围

Forge 源：`dsh-context-forge/algorithms/compression-self-governing-context-model.mjs`。它与 SGC 共用同一个对象快照，只把「规则 planner」替换为可选的模型 planner：

1. 先用规则版 SGC 得到默认动作，作为 fallback 和给模型的 `defaultAction`；
2. 把最近 `maxPlanObjects` 个对象（turn / tool；bundle 没有 skill 对象）发给模型；
3. 模型输出 `{"actions":[{"id":"...","action":"keep|fold|mask|prune"}]}`；
4. 只接受真实存在对象上的合法动作（turn: keep/fold；tool: keep/mask/prune），其余 ignored；
5. 安全阀：最新 turn 与最新 tool 必须 keep，且 turn/tool 各类至少有一个 keep；
6. 用选中的 plan 走与 SGC 完全相同的 digest / 预算 / bookmarks 渲染。

模型只决定对象动作，不写 digest、不碰原文；无模型、模型异常、非 JSON、没有有效动作时回退规则 planner（与 SGC 的默认 500 预算、`maxBookmarks=24` 等相同）。

## 2. 实现

- `SGC_MODEL_SCHEMA = { ...SGC_SCHEMA.fields, useModelPlanner (bool, default true), maxPlanObjects (number 1–80, default 24) }`，共 12 项设置：8 number + 4 boolean。
- 把 SGC 的 run 核心抽出为共享 `runSgcWithPlan({messages, settings, plan?, headerId?})`；规则版 SGC 调它（`headerId` 默认 `self-governing-context`），SGCM 传入模型计划并设 `headerId='self-governing-context-model'`。共享 runner 用 SGC_SCHEMA 归一 settings，因此 SGCM 传入时先过滤出 SGC 已知字段，避免把 `useModelPlanner` / `maxPlanObjects` 误送进 SGC schema 校验。
- `sgcPlanObjects`：
  - turn 对象：`{id:'turn-<seq>', kind:'turn', startSeq, endSeq, defaultAction, preview}`；preview 来自该 turn 的 user 消息（`quoteLineOf`）。
  - tool 对象：`{id:'tool-<seq>', kind:'tool', seq, defaultAction, duplicate, preview}`；preview 为归一化文本前 180 字符。
  - 按 `startSeq ?? seq` 排序后取最后 `maxPlanObjects` 个。
- `sgcParseModelPlan` 容忍 ```json 包裹和前后文字；`sgcApplyModelPlan` 校验 id/action 并保护最新对象。
- `meta.stats.planner`：`mode` (rules/model)、`modelUsed`、`fallback`、`reason`（applied / disabled / no-model / requested / model-output-not-json / no-valid-actions / model-error）、`accepted`、`ignored`、`protected`、`objectsTotal`、`objectsSent`、`actions`（如 `model-error` 则有 `error`）。
- 生命周期：experimental；`deterministic:false`、`usesModel:true`（虽然有规则 fallback，只要开启模型就是生成式/模型路径，需在 UI 明示「需模型」）。
- 不新增持久化格式：bookmarks 仍由共享 `meta.bookmarks` → session controller store → `context_restore` 路径处理。

## 3. 设置与中文标签

| key | 类型/范围 | 默认 |
|---|---|---|
| 同 SGC 的 10 项 | keepRecentTurns / keepRecentToolObjects / foldOldTurns / maskOldTools / pruneDuplicates / keepSkillObjects / maxQuoteChars / maxLinesPerTool / maxBookmarks / budgetTokens | 同 SGC |
| `useModelPlanner` | boolean | true |
| `maxPlanObjects` | number 1–80 | 24 |

UI：`ALGORITHM_ZH['self-governing-context-model']` 标题「自治理上下文·模型规划（SGCM）」，tags `对象规划 / 需模型 / 规则回退`；`SETTING_ZH` 增 `useModelPlanner='用模型规划对象动作'`、`maxPlanObjects='模型最多看到多少对象'`。详情由 0010 表单自动生成 **8 number + 4 boolean**。

## 4. 修改文件

- `packages/context-compression/src/algorithms.ts`：抽取 `runSgcWithPlan`；新增 `SGC_MODEL_SCHEMA`、`sgcPlanObjects`、`sgcParseModelPlan`、`sgcApplyModelPlan`、`selfGoverningContextModelAlgorithm` 并注册。
- `packages/context-compression/test/compression.test.mjs`：两个 SGCM 单测（模型动作校验/保护最新 tool；disabled/no-model/非 JSON/无有效动作/model-error 回退）+ built-in id 列表。
- `packages/context-engineering/client.js`：SGCM 中文卡与两个 setting 标签。
- 文档：本文件、README、migration-status。

## 5. 验证

- 全量：`pnpm build`、`pnpm typecheck`、`pnpm -r --if-present test` 通过，**128 tests / 0 fail**；compression 包 **37 pass / 0 fail**（原 35 + 2）。
- SGCM 模型规划测试：
  - 模型返回 7 个 action：合法 turn-1 fold / turn-4 keep / tool-8 mask / tool-5 keep / tool-3 prune 接受 5 个；tool-999 与 turn-1 mask 共 2 个 ignored。
  - `tool-8` 是最新 tool（默认 keep），模型 mask 后被安全阀改回 keep，`protected=1`。
  - `objectsTotal=6, objectsSent=6`；digest 头为 `[context-compression · self-governing-context-model]`；`stats.actions = {foldedTurns:1, keptToolObjects:2, prunedDuplicates:1}`；bookmark seq8 仍在。
  - prompt 含 tool-8 对象，系统提示说明 turn 只可用 keep/fold、tool 可用 keep/mask/prune。
- SGCM 回退测试：
  - `useModelPlanner:false` 不调用模型，`reason=disabled/fallback=true`；
  - 无 model port：`reason=no-model`；
  - 非 JSON：`reason=model-output-not-json`；
  - 只有未知 id：`reason=no-valid-actions`、ignored=1、fallback=true；
  - 模型抛错：`reason=model-error`、error 含 `model down`、fallback=true。
- 沙盒 CDP（3101，1440×1100）：selection `cards=22`, `lifecycle={recommended:3,stable:7,experimental:6,deprecated:6}`, `hasTags=67`, 22 select/detail zones，默认不变；SGCM detail `numberInputs=8`, `switches=4`，labels 含「模型最多看到多少对象」「用模型规划对象动作」；`maxPlanObjects 24→12` 保存回读，`useModelPlanner true→false` 保存回读 `{maxPlanObjects:12,useModelPlanner:false}`，reset 后值 24 / switch true / overrides null；既有 cdp-verify 全链路通过，`Runtime.exceptionThrown=[]`。
- 截图：selection 浅/深截图重拍，SGCM 卡在压缩组第 12 位（第 22 张）。

## 6. 已知边界 / 后续

- forge 压缩算法中的 HS 已由 [0015](0015-hierarchical-summary.md) 迁移；未迁 memory embedding/rerank/consolidate、Provider direct runtime/tools.deny、lighten 会话级工具管线。
- 与 SGC 相同：message 契约没有 skill 对象，`keepSkillObjects` 只是 schema 兼容；`quoted` 仅诊断，digest 是文本。
- SGCM 只做「模型选对象动作 + 校验 + 规则回退」；没有真实模型质量评测，也没有 forge 之外的模型侧重试/缓存。
- 安全阀只强制最新 turn/tool 与各类至少一个 keep；模型若把较新的非最新对象 fold/mask 会被接受（这是规划器意图），规则设定仍可用 `useModelPlanner:false` 获得完全确定性行为。
