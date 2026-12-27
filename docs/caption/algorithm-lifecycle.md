# Caption: 补回算法生命周期与推荐默认

- Task: 用户问「我设计的推荐，从那个实验推荐稳定之类的那一套东西呢，怎么也没了？」。上一轮误把 lifecycle 当作 suite 没有的数据而省略；本轮按 forge 的成熟度设计补回完整契约、内置档位、默认规则与选择面展示，并验证不破坏已有保存/滚动/工具开关。
- Criteria:
  - 五种生命周期（推荐/稳定/实验/弃用/已退役）进入 SDK 契约、校验与算法 summary；18 个内置算法都有档位；
  - UI 显示推荐/稳定/实验徽标，弃用折叠且选中时展开并给出替代；默认选择与恢复默认走推荐档（GFC/HR/UCE）；
  - 旧显式配置不被静默改写；保存/恢复/Provider/设置开关/滚轮仍通过；全量门禁与沙盒真实点击验证。
- Gate: `node --check packages/context-suite/client.js`、`pnpm build`、`pnpm typecheck`、`pnpm test`（112 项）、`dsh_plugin_check`、`dsh_project_check`；沙盒 3101 重启后 CDP 真实点击 + `Runtime.exceptionThrown` 为空 + 截图。
- Flow: code change
- Approved: 2026-12-26，用户原话：「哦，我设计的推荐，从那个实验推荐稳定之类的那一套东西呢，怎么也没了？」。上一轮已经承认生命周期的缺口，本轮按用户设计补齐。

> 后续：`docs/design/0008-auto-save-selection.md` 取消「保存选择」、改为切换自动保存并把「恢复默认设置」移到页头右上。本文的档位/默认/生命周期验证仍成立；手动保存按钮与底部恢复默认的交互已由 0008 取代。

## Plan

1. [x] SDK lifecycle 类型/校验 + 18 个内置算法档位 + registry summary | gate: 单测 | done: 1
2. [x] 默认规则 recommended → stable → experimental，显式 id 仍优先 | gate: 默认测试改为 GFC/HR/UCE | done: 2
3. [x] 选择面徽标、排序、弃用折叠、迁移提示与默认页脚 | gate: CDP 计数与展开截图 | done: 3
4. [x] 全量门禁、浅深截图、文档 | gate: 全部通过 | done: 4

## Entries

## 1. 生命周期进入契约与内置算法

- Saw: 上一轮卡片只有 `确定性/需模型` 标签与临时 `默认`；`AlgorithmSummary` 只有 id/version/title/description/deterministic/usesModel；suite SDK 没有 lifecycle 字段，因此 UI 没有推荐/稳定/实验。
- Decided: 按 forge `provider.mjs` 的 lifecycle 形态移植到 suite 两个 SDK（互相独立、可重复类型），可选字段/缺省 stable；校验 stage/since/replacedBy/removeAfter/note，deprecated 必需 replacedBy 或 note。给 18 个内置算法写入档位（见设计 0007 表）。
- Did: 修改 `sdk/compression-sdk/src/index.ts`、`sdk/memory-sdk/src/index.ts`、两份 `packages/context-*/src/algorithms.ts`、`registry.ts`；在 SDK 合同测试加 lifecycle 正反例，suite overview 测试断言 18 个算法都有 lifecycle。
- Evidence: 新 SDK 测试通过；overview lifecycle 全有，recommended=3；档位分布推荐 3 / 稳定 7 / 实验 2 / 弃用 6。
- Outcome: done

## 2. 默认与恢复默认

- Saw: registry.select 以前在无配置时取首个注册项（window-digest / lexical-recall / ruled-extractor）；forge 的 defaultSelection 明确是 recommended → stable → experimental。
- Decided: 用同一规则替换 registry 的回退选择；显式 preferred 仍优先（包括 deprecated）；客户端 baseline 与「恢复默认」同步按该规则。未指定时改为 GFC + HR + UCE；旧显式配置不动。
- Did: 修改 `CompressionAlgorithmRegistry.select()`、`MemoryAlgorithmRegistry.selectExtractor()/selectRecaller()`；客户端 `algorithmSelectionOf` 增加 resolvedId，`restoreDefaults` 用 defaultAlgorithm；更新自动压缩/默认提取测试预期。
- Evidence: 自动压缩默认 `goal-failure-constraint`；默认提取 recordedBy `user-constraint-extractive`；UI 初始/恢复默认选中 GFC/HR/UCE，页脚显示同一组；选 `lexical-recall` 保存后选中变 lexical，再恢复默认回到 HR。
- Outcome: done

## 3. UI 生命周期

- Saw: 参考页的算法卡有带颜色的推荐/稳定/实验徽标，弃用项在底部 details 折叠；旧卡只有 `默认` 徽标。
- Decided: lifecycle 徽标占用原先 `默认` 位置；active 按 recommended→stable→experimental 排序；deprecated 进 details「弃用（兼容）N 个」且选中时自动展开；给出替代或 note；页脚写真实默认。
- Did: `client.js` 增 `LIFECYCLE_ZH/EN`、`lifecycleOf`、`lifecycleStage`、`lifecycleTitle`、`defaultAlgorithm`、`algorithmTitle`、`lifecycleNotice`；`AlgorithmChoice`/`AlgorithmSection` 改结构并加 CSS；移除无用的 `defaultBadge/defaultFooter` 旧键。
- Evidence: CDP 18 徽标；三个推荐（GFC/HR/UCE）、7 稳定、2 实验、6 弃用；两个 fold summary 都是「弃用（兼容）3 个」；展开第一组看到 3 卡、UCF/FFE 提示「替代：目标 + 失败 + 约束（GFC）」、GRD 提示 note；截图 `tmp/ui/selection-legacy-cdp.png`。
- Outcome: done

## 4. 门禁与文档

- Saw: 改默认会影响旧测试；新增 SDK 字段需类型检查；现有文档多处写「suite 没有 lifecycle」「恢复默认回到 lexical」。
- Decided: 更新受影响测试，新增 lifecycle 测试；新建 0007 与本文；更新 0005/0006、两个 README 与 migration-status；保留旧 caption 作为历史但加替代说明。
- Did: build、typecheck、112 项测试全部通过；`dsh_plugin_check` 0 fail/2 既有 warn；`dsh_project_check` 11 pass；重启 suite-check 沙盒后重跑 CDP；浅深截图重拍。
- Evidence: 最终 CDP：`1 selection` lifecycle 3/7/2/6、18 badges、2 groups；`1c` defaults GFC/HR/UCE；`2 after save` lexical；`2 after reset` GFC/HR/UCE；wheel scrollTop=500；provider/settings 回读一致；exceptions=[]。
- Outcome: done

## Close

- Criteria: 已满足——五态生命周期成为契约与内置元数据，UI 显示推荐/稳定/实验并折叠弃用，推荐档驱动默认与恢复默认；所有既有交互和滚动仍通过。
- Gate: 通过（112 项测试与沙盒实测）。
- Unverified: 未做逐键键盘回归与 390px 新版截图；未做生命周期晋升的自动化或参数详情页；suite 独有算法的 stable 判断是当前取舍。
- Plan: 无 open item；设计见 `docs/design/0007-algorithm-lifecycle.md`。
