# Caption: 卡片分区与详情页（算法单选 / 工具多选）

- Task: 用户指出当前卡片整卡选择、没有详情入口的 UI 问题，要求参考 `dsh-context-forge` 的「压缩记忆」卡片：上半部分负责选择，下半部分进入详情查看具体细节并进行特殊配置；工具卡片也改成同样式多选卡片。
- Criteria:
  - 18 个算法卡统一为「上半单选区 + 下半简介/详情入口」；点上半只选择（自动保存），点下半只进入详情；
  - 7 个 Provider 卡改为 checkbox 多选，选择/详情两区与算法卡一致；原来的 switch 从卡片移除（设置页 switch 保留）；
  - 详情页可在当前面板返回，算法详情显示 info/lifecycle/tags/version + 相关全局配置并能保存回读；Provider 详情显示状态/范围/版本/运行方式/lastError + idleMs 并能保存回读；
  - 自动保存、恢复默认、生命周期、滚动、设置页与 Provider toggle 回归；build/typecheck/112 tests/plugin checks 通过；浅深截图。
- Gate: `node --check packages/context-suite/client.js`、`pnpm build`、`pnpm typecheck`、`pnpm test`（112 项）、`dsh_plugin_check`（0 fail / 2 既有 warn）、`dsh_project_check`（11 pass）；沙盒 3101 CDP 数据 + 截图。
- Flow: code change
- Approved: 2026-12-26，用户原话：「这个 UI 还是有问题啊。这个卡片上半部分应该是选项，下面部分是进入详情。这个卡片的设置还是要参考之前“压缩记忆”那部分 Forge 的卡片。这些工具的卡片也应该改成卡片选择的形式。这个工具无非就是支持多选就好了，整体样式统一化即可：上半部分是选择，下半部分是进入详情，去查看具体细节并进行一些特殊配置」

## Plan

1. [x] 算法卡拆成 select 区 + detail 区，同时保留自动保存和生命周期分组 | gate: 选择区点击自动保存且不打开详情 | done: 1
2. [x] Provider 卡改为 checkbox 多选卡并共用两段式样式 | gate: 顶部点击切换启停且不打开详情 | done: 2
3. [x] 详情页（算法/Provider）与返回、全局配置保存回读 | gate: 详情打开/保存/返回 CDP | done: 3
4. [x] 回归、截图、文档 | gate: build/typecheck/112 tests/checks/CDP 全通过 | done: 4

## Entries

## 1. 算法卡分区

- Saw: 旧算法卡整卡是 `<label>`，点卡片任何位置都是选中；没有详情入口；只有列表没有详情。
- Decided: 参考 forge `AlgorithmCard` 的 `forge-card-select` / `forge-card-detail` 结构：外层 `div.cs-algo-card`；上半 `<label class="cs-card-select" data-suite-algorithm-select>` 只包 radio、标题、id、徽标、标签、弃用说明；下半 `<div class="cs-card-detail" role=button data-suite-algorithm-open>` 包简介与「点开查看详情 ›」。去掉列表上的 `✓ 当前使用` 胶囊，只在详情保留。
- Did: `AlgorithmChoice` 改结构；`algorithmDescription`/`algorithmTags` 抽出；`.cs-card-select*`/`.cs-card-detail*`/`.cs-card-foot`/`.cs-card-open` CSS；`data-suite-algorithm-open` 串到 `onOpen`。
- Evidence: 选择区 18、详情入口 18；点击 lexical 选择区后 `detailOpened:false` 且自动保存成功；算法卡截图见 `tmp/ui/selection-panel-cdp.png`。
- Outcome: done

## 2. Provider 多选卡

- Saw: 旧 Provider 卡是 `cs-provider-*` + 底部 `ToggleSwitch`（`role=switch`），与算法卡外观不一致，也不能从卡片进详情。
- Decided: 用同一 `cs-algo-card` 外壳与两段式结构；上半 checkbox（`data-suite-provider-select`，`aria-label`）支持多选，沿用 `/providers/toggle` 和 `controlsBusy` 互斥；下半描述 + 状态点/状态 + 「点开查看详情 ›」。Provider 标签显示 scope / `MCP 工具` / 技能数。lastError 放详情。
- Did: `ProviderChoice` 重写，新增 `providerDescription`/`providerTags`；移除旧 provider card CSS；Provider grid 用 `.cs-cards` + `data-suite-provider-grid`；`ToggleSwitch` 仅设置页使用。
- Evidence: `providerCheckboxes:7`、`providerSelectZones:7`、`providerDetailZones:7`；点击 `[data-suite-provider-select="context7"]` 顶部切换 checkbox `false→true→false`，启用时卡片状态「已启用」、`detailOpened:false`、停用提示「已保存 · Context7: 已停用」；截图 `tmp/ui/selection-tools-cdp.png`。
- Outcome: done

## 3. 详情页

- Saw: 用户要求下半部分进入详情看具体细节并进行特殊配置；suite 当前可写配置是全局策略（压缩阈值/目标比例/冷却；召回条数/预算/优先级；提取开关和默认范围；Provider idleMs），算法 SDK 的逐算法 settings 还没透出/落库。
- Decided: 在当前左侧面板内切换详情（`detail` state + `detailOpen`），header 保留但副标题改详情，正文顶部放 `← 返回选择`；算法详情展示 info + 生命周期 + tags + version，并放明确标注「全局」的可写相关配置；Provider 详情展示 manifest/运行时信息 + idleMs 全局设置。配置保存走既有接口 + `load()`，保存中禁用，成功显示「已保存」，失败显示 `actionFailed`；返回后回到原列表/选中状态。
- Did: 新增 `DetailMetaRow`、`AlgorithmDetailView`、`ProviderDetailView`；`.cs-detail*` CSS；i18n keys `detail*`；`openDetail` 清零 notices；`detailOpen` 分支；返回 `closeDetail`；`AlgorithmDetailView` key 由当前详情决定并自带 alive 防卸载后 setState。
- Evidence: `4 algorithm detail`: detailMode=true、hasBack、title含 GFC/推荐/当前使用、相关配置（全局）、全局提示、3 number 输入、3 保存按钮；点保存后 notice「已保存」stillDetail=true；返回 detailGone=true、cards=18、checked仍 GFC/HR/UCE。`5 provider detail`: Context7 detail 出现、描述/归属范围/工具配置/1 number 输入；保存 → 已保存；返回 providers=7/checkboxes=7。截图 `algorithm-detail-cdp.png`、`provider-detail-cdp.png`。
- Outcome: done

## 4. 回归

- 自动保存套件：选择 lexical 后 overview `recallerId="lexical-recall"`；恢复默认回 GFC/HR/UCE；mock 保存失败回滚/alert/恢复；滚轮 `scrollTop:0→500`；设置页 0 radio/1 select/4 switch + 自动压缩 toggle 回读；`exceptions=[]`。
- `node --check packages/context-suite/client.js` 通过；`pnpm build` / `pnpm typecheck` / 112 tests 通过；`dsh_plugin_check` 0 fail / 2 既有 warn；`dsh_project_check` 11 pass。
- 截图重拍：算法列表、弃用展开、工具多选卡、算法详情、Provider 详情、设置页（浅色 + 深色对应图）。

## Close

- Criteria: 已满足——两类卡片两段式统一（算法单选 / Provider checkbox 多选），选择区与详情区互不误触；详情可返回，展示 info 并可对相关全局配置保存回读；原有自动保存/恢复默认/生命周期/设置/Provider toggle/滚动回归通过。
- Gate: 通过。
- Unverified / 设计边界: 逐算法专属参数（forge `algo.settings`）尚未接入 suite（summary 无 schema、无 per-alg 存储/写入接口），所以详情配置卡只是已可写的全局策略并明确标注；Provider 无 per-provider 自定义参数，只有全局 idleMs；未做 390px 与逐键回归。
- Plan: 无 open item；设计见 `docs/design/0009-card-select-detail.md`。
