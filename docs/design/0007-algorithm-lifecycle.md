# 0007 · 算法生命周期与推荐默认：补回 recommended / stable / experimental / deprecated / retired

- 日期：2026-12-26
- 状态：已实现并在沙盒验证
- 触发：视觉再修后，用户问「我设计的推荐，从那个实验推荐稳定之类的那一套东西呢，怎么也没了？」。上一轮把生命周期误判为「bundle 没有这项数据」而没有接入；这一轮按 forge 的成熟度体系补回。
- 参考：`dsh-context-forge/packages/sdk/contract/provider.mjs` 的 lifecycle 字段与校验；`dsh-context-forge/packages/sdk/contract/selection.mjs` 的 recommended → stable → experimental 默认规则；forge 选择页的生命周期徽标 / 弃用折叠组。
- 关系：在 [0005](0005-ui-ia-role-split.md)、[0006](0006-ui-visual-finish.md) 之上新增元数据与默认选择规则；不改三处入口的职责、不改配置字段形状、不改 Provider 开关。后续 [0008](0008-auto-save-selection.md) 取消保存按钮、改为切换自动保存并把「恢复默认设置」移到页头右上；[0009](0009-card-select-detail.md) 把生命周期徽标放进卡片上半选择区并在详情页展示详细生命周期；推荐档与本文档位表在 0079 之前保持不变，其后由 [0079](0079-multiple-recommendations-tool-tags-icon.md) 修订。

## 1. 契约

`compression-sdk` 与 `memory-sdk` 各自导出同样的类型（SDK 互不依赖，少量重复换取边界清楚）：

```ts
type LifecycleStage = 'experimental' | 'stable' | 'recommended' | 'deprecated' | 'retired'
interface AlgorithmLifecycle {
  stage: LifecycleStage
  since: string
  replacedBy?: string | null
  removeAfter?: string | null
  note?: string | null
}
```

- `CompressionAlgorithmDefinition`、`MemoryExtractorDefinition`、`MemoryRecallerDefinition` 增可选 `lifecycle`；缺省按 `stable` 处理，第三方算法不必立刻补元数据。
- 校验：stage 必须在五态内；`since` 非空；`replacedBy` 为 kebab-case id 或 null；`removeAfter` 非空字符串或 null；`note` 为字符串；`deprecated` 必须提供 `replacedBy` 或 `note`。
- `AlgorithmSummary` 及 memory 的 extractor/recaller summary 增可选 `lifecycle`；`/context-engineering/api/overview` 的算法目录原样带出。`/api/session` 与配置写路径不变。

## 2. 内置算法档位（bundle 当前判断）

| 类别 | 算法 | stage | 说明 |
|---|---|---|---|
| 压缩 | `window-digest` | stable | 基础确定性折叠，低依赖基线 |
| 压缩 | `user-constraint-first` | deprecated | 替代 `goal-failure-constraint` |
| 压缩 | `failure-first-extractive` | deprecated | 替代 `goal-failure-constraint` |
| 压缩 | `tool-output-compact` | stable | 长工具输出关键行 |
| 压缩 | `observation-masking` | stable | 旧工具输出掩码 |
| 压缩 | `goal-and-recent-decisions` | deprecated | bundle 尚未移植分层摘要；替代目标留空，note 说明优先 GFC |
| 压缩 | `goal-failure-constraint` | **recommended** | 日常默认，零模型 |
| 压缩 | `model-summary` | stable | 需模型；失败回退确定性摘要 |
| 召回 | `lexical-recall` | stable | 轻量关键词召回 |
| 召回 | `rule-recency-recall` | deprecated | 替代 `hybrid-recall` |
| 召回 | `evidence-consensus-recall` | deprecated | 替代 `hybrid-recall` |
| 召回 | `hybrid-recall` | **recommended** | 日常默认，综合词面/证据/新近/实体 |
| 召回 | `intent-aware-recall` | experimental | 意图重排，先与 HR A/B |
| 召回 | `tiered-verified-recall` | experimental | 验证元数据，暂不替代 HR |
| 召回 | `graph-anchored-recall` | deprecated | 替代 `hybrid-recall` |
| 提取 | `ruled-extractor` | stable | 零模型基础写入 |
| 提取 | `user-constraint-extractive` | **recommended** | 默认提取，零模型 |
| 提取 | `user-model-evidence-extraction` | stable | 有模型时抽取逐字引文 |

档位集中在 `packages/context-compression/src/algorithms.ts` 与 `packages/context-memory/src/algorithms.ts` 的 `lifecycle` 字段里；后续提升/退役只需改这一处（ID/行为/配置不联动变化）。

## 3. 默认选择：推荐档优先

`CompressionAlgorithmRegistry.select()` 与 `MemoryAlgorithmRegistry.selectExtractor()/selectRecaller()` 现在按下面顺序决定「没有显式配置」时的结果：

1. `recommended`
2. `stable`
3. `experimental`
4. 任一不是 `deprecated`/`retired` 的
5. 最后回退首个注册项

显式传入的 id 永远优先——即使它是 deprecated，也尊重用户/旧配置的选择；只有 id 不存在时才走上述默认。因此：

- 未配置时：压缩 `goal-failure-constraint`（GFC）、记忆召回 `hybrid-recall`（HR）、记忆提取 `user-constraint-extractive`（UCE）。
- 旧的、显式写了 `window-digest` / `lexical-recall` / `ruled-extractor` 的配置不会被静默改写。
- 左侧「恢复默认设置」同步改为写回上述推荐档（压缩仍显式写 id；召回/提取仍回空值让服务取默认）；0008 起该按钮位于页头右上。
- 客户端 `algorithmSelectionOf` 与「恢复默认设置」用同一规则，避免 UI 选中项和后端实际选择不一致。

这改变了此前「第一个注册算法即默认」的行为，相关服务测试的默认期望已随之更新（自动压缩 GFC、默认提取 UCE）。

## 4. 选择面

- 每张卡在等宽 id 旁显示生命周期徽标：`推荐`（绿）/ `稳定`（蓝）/ `实验`（黄）/ `弃用`（棕）/ `已退役`（灰）；tooltip 带 `生命周期：… · 自 0.1.0 · note`。
- `recommended → stable → experimental` 排序后展示；deprecated 收进 `<details>`「弃用（兼容）N 个」，默认收起；如果当前选中的是 deprecated，则自动展开。retired 独立成「已退役」组。
- 弃用卡附迁移提示：有 `replacedBy` 时显示「替代：…」（按本地化标题查表），否则显示 `note`。bundle 的 `goal-and-recent-decisions` 不属于「已被同库算法替代」，所以只显示 note。
- 卡片不再显示上一轮的临时 `默认` 徽标（生命周期徽标 + 默认页脚取代它）；`✓ 当前使用` 保留。
- 页脚按真实默认显示：`默认 = 压缩 目标 + 失败 + 约束（GFC） / 记忆 混合召回（HR） / 提取 用户约束抽取（UCE） · 切换即自动保存，对应能力会重新加载。`（0008 更新；英文 locale 有对应文本）。
- 当前 18 个内置算法的徽标分布：推荐 3、稳定 7、实验 2、弃用 6、已退役 0。

## 5. 验证

- `pnpm build`、`pnpm typecheck`、`pnpm test` 通过：112 项（新增压缩 registry 生命周期/默认测试、memory lifecycle 默认测试、两套 SDK 契约测试；bundle overview 补 lifecycle 断言）。
- `dsh_plugin_check` 0 fail / 2 既有 warn；`dsh_project_check packages/context-engineering` 11 pass。
- 沙盒 3101 重启后 CDP（1440×1100，真实鼠标）：
  - 选择面 18 卡；lifecycle 计数 `{recommended:3, stable:7, experimental:2, deprecated:6, retired:0}`；18 个 lifecycle badge；两个「弃用（兼容）3 个」折叠组；6 条迁移提示。
  - 默认选中 / 页脚 / 恢复默认：GFC + HR + UCE；点 `lexical-recall` → 自动保存（无保存按钮）→ 选中 `GFC / lexical-recall / UCE` + 页头「已保存 · 词面召回（LCR）」；点右上「恢复默认设置」→ `GFC / HR / UCE` + 「已恢复默认设置」。
  - 展开压缩的弃用组：3 张卡，UCF/FFE 显示「替代：目标 + 失败 + 约束（GFC）」，GRD 显示无替代 note；`data-engineering-lifecycle=deprecated`。
  - 滚轮仍能滚：`scrollTop 0→500`，`height=100%, overflowY=auto`；`Runtime.exceptionThrown` 为空。
- 截图：`tmp/ui/selection-panel-cdp.png`、`tmp/ui/selection-legacy-cdp.png`、`tmp/ui/selection-tools-cdp.png`；深色对应图 `selection-panel-dark.png` / `selection-legacy-dark.png` / `selection-tools-dark.png` / `settings-config-only-dark.png` 重拍并人工查看通过。

## 6. 已知边界

- 迁移阶段沿用 forge 对同名算法的判断；bundle 独有的 `window-digest` / `model-summary` / `ruled-extractor` 先定 stable。`goal-and-recent-decisions` 的 forge 替代 hierarchical-summary 尚未移植，`replacedBy` 留空并以 note 说明，不指向不存在的算法。
- 未做生命周期变更历史/晋升流程的自动化：目前是静态元数据 + UI 呈现；算法参数详情页仍不在本轮（bundle 没有参数写接口）。
- 旧的显式配置不被改写；用户如果此前保存过 window-digest，需要点「恢复默认设置」或手动选 GFC 才会切换到推荐默认。

## 7. 后续修订（0079）

[0079](0079-multiple-recommendations-tool-tags-icon.md) 把 `recommended` 从「每类默认唯一档」拆成可同时存在的推荐标签，并新增 `lifecycle.default` 承接默认选择。当前推荐档为压缩 TOC / OM / GFC / HS、召回 LCR / HR、提取 UCE / MEE；默认仍是 GFC / HR / UCE。本文档第 2 节的档位表、总数统计和「推荐档不变」等表述只适用于 0007 当时，不再作为当前目录状态；当前状态以 0079 与 README 为准。
