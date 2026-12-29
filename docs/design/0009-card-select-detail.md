# 0009 · 卡片分区与详情页：上半选择、下半进入详情；Provider 改为多选卡片

- 日期：2026-12-26
- 状态：已实现并在沙盒验证
- 触发：用户指出「这个 UI 还是有问题」——卡片应像 forge 一样上半部分是选项、下半部分进入详情；「这些工具的卡片也应该改成卡片选择的形式……这个工具无非就是支持多选就好了，整体样式统一化即可：上半部分是选择，下半部分是进入详情，去查看具体细节并进行一些特殊配置」。
- 关系：在 [0006](0006-ui-visual-finish.md) 的卡片视觉、[0007](0007-algorithm-lifecycle.md) 的生命周期、[0008](0008-auto-save-selection.md) 的自动保存之上重构卡片结构与左侧 Provider 选择；不改后端接口、配置写路径、自动保存语义与设置页职责。
- 后续 [0078](0078-auto-compression-long-session.md)：压缩全局配置增加 `retainRatio` 与 `yieldRatio`，`targetRatio` 标注为算法提示；卡片/详情分区不变。
- 后续 [0010](0010-per-algorithm-settings.md)：补齐本文标注为边界的逐算法 SDK 设置（schema 透出、按 id 落库、详情页表单）。本文的「相关配置（全局）」保留为独立卡片；Provider 仍只有全局 idleMs。
- 参考：`dsh-context-forge/client.js` 的 `AlgorithmCard`（`forge-card-select` / `forge-card-detail` 两段式）、`AlgorithmDetail` 详情布局与 `openDetail`/`onBack` 面板内导航。

## 1. 两类卡片统一为两段

### 算法单选卡

- 外层改为普通 `div.cs-algo-card`（不再整卡是 `<label>`）。
- 上半区 `<label class="cs-card-select" data-engineering-algorithm-select="<id>">`：radio + 中文标题 → 等宽 id + 生命周期徽标 → 特性标签 → 弃用迁移提示。点这里（含标签、id、徽标）只负责选择，触发 0008 的自动保存；不会打开详情。
- 下半区 `<div class="cs-card-detail" role="button" tabIndex="0" data-engineering-algorithm-open="<id>">`：一句简介 + 底部 `点开查看详情 ›`（`.cs-card-foot` / `.cs-card-open`）。点这里只打开详情，不改变当前选择。Enter/Space 可打开；写入或加载禁用时不可点。
- 去掉列表卡片上的临时 `✓ 当前使用` 胶囊（radio 实心 + 蓝边已经表达选中；与 forge 卡一致），`✓ 当前使用` 移到详情页标题旁。`data-engineering-checked`、生命周期等验收属性保留在外层。
- 卡片等高：`.cs-card-detail { flex:1 }`，`.cs-card-foot { margin-top:auto }`，链接落到同排卡片底部对齐。

### Provider 多选卡

- 旧 `cs-provider-*` 卡 + 底部 `role=switch` 开关替换为与算法卡同一套 `cs-algo-card` / `cs-card-select` / `cs-card-detail`。
- 上半区 checkbox（`input[type=checkbox].cs-algo-radio`，`data-engineering-provider-select`，`aria-label=标题`）：支持同时启用多个；切换即走既有 `POST /context-engineering/api/providers/toggle`，自动保存/reload；不打开详情。
- 上半区同时显示标题、id、标签（本地化 scope、`MCP 工具`、技能数>0 时 `N 技能`）。下半区显示描述、状态点+状态文本（启用 / 已停用 / 就绪 / 启动中 / 失败 / 保存中…）、`点开查看详情 ›`；lastError 不再挤在列表卡上，详见详情页。
- 与算法共用 `controlsBusy`：写入期间 7 个 checkbox、详情入口和恢复默认按钮一起禁用；`canToggle=false` 的自定义 Provider checkbox 禁用但详情入口可点。
- 原有 `ToggleSwitch` 组件仅留在设置页的布尔项；Provider 不再使用 `role=switch`。

## 2. 详情页（当前面板内）

`ContextEngineeringPanel` 新增 `detail` 状态 `{ kind, id }`（`compression` / `recaller` / `extractor` / `provider`），`detailOpen` 时在同一 `.cs-page` 里渲染详情而不是列表；header 保留（副标题改为「查看详情与相关配置」/ Details and related settings），`← 返回选择` 在正文顶部（`data-engineering-detail-back`，复用 forge 的返回姿态）。header 右上「恢复默认设置 / 刷新」保留，返回后选择状态与滚动不受影响。`data-engineering-detail-mode=true` 在根上。

### 算法详情（`data-engineering-detail="<kind>:<id>"`）

- 信息卡：大标题 + 等宽 id + 生命周期徽标 + 当前使用胶囊；本地化标签（复用 `algorithmTags`）；简介（复用 `algorithmDescription`）；`生命周期：<阶段> · 自 <since> · <note>`（`lifecycleTitle`）；有替代时显示替代/退役提示；版本 `v<n>`。
- 配置卡：标题「相关配置（全局）」+ 说明「以下是这类能力的全局策略，会影响同类所有算法，并非仅此算法生效。」——**当前用的是 bundle 已有且可写的那部分全局配置**：
  - 压缩：`触发阈值`（`compression.triggerRatio`）、`目标上下文比例`（`targetRatio`）、`冷却时间 ms`（`cooldownMs`）；
  - 召回：`召回条数`（`memory.recallLimit`）、`召回预算 tokens`（`memory.recallBudgetTokens`）、`召回优先级`（`memory.recallPriority`）；
  - 提取：`回合结束提取记忆`开关（`POST /settings?setting=memory.extract`）与 `默认范围`（`memory.scopeKey`）。
- 字段复用 `NumberSetting` / `TextSetting` / `SettingRow`；保存按钮只写对应单项，成功后 `load()` 重读、`已保存`（`role=status`），失败显示原有 `actionFailed: …`。保存期间字段 disabled；详情组件 unmount 后不 setState（本地 alive）。

### Provider 详情（`data-engineering-detail="provider:<id>"`）

- 信息卡：标题 + id；标签（scope / `MCP 工具` / 技能数）；本地化描述；状态点+状态；只读自定义 Provider 提示；KV 行：归属范围、版本（无则 —）、运行方式（MCP 工具、技能数）、当前状态、lastError（若有）。
- 配置卡「工具配置（全局）」：当前 bundle 的 Provider 可写项只有全局 `空闲回收 (ms)`（`provider.idleMs`，0–86400000，整数）；提示明确它是所有工具共享、是否启用在上半部选择区切换。保存走 `/config?setting=provider.idleMs` 并 reload。

### 明确边界

- **逐算法 SDK 参数（forge 的 `algo.settings`）在 0009 当时尚未接入 bundle**：两个 SDK/内置算法已有 `settings` schema，但当时 summary 没透出 schema，记忆设置也没有落库字段；0009 详情页只放当前可写且有真实回读的全局配置并明确标了「全局」。后续 [0010](0010-per-algorithm-settings.md) 已补齐，见该文档。
- Provider 没有 per-provider 可写参数（除是否启用的多选 checkbox）；详情只显示 manifest/状态信息 + 全局 idleMs。
- 详情页不新增路由/新页面；刷新/切换会话仍走原面板；没有把详情配置拆成单独的保存条。

## 3. 修改范围

- `packages/context-engineering/client.js`：
  - 新增 i18n：`detailBack` / `detailSubtitle` / `detailOpen` / `detailConfigTitle` / `detailConfigHint` / `detailProviderConfigTitle` / `detailProviderConfigHint` / `detailLifecycle` / `detailVersion` / `detailScope` / `detailStatus` / `detailRuntime` / `detailLastError` / `detailMcp` / `detailSkills`（中英各一份）。
  - 抽 `algorithmDescription` / `algorithmTags` / `providerDescription` / `providerTags`；`AlgorithmChoice`、`AlgorithmSection`、`ProviderChoice` 重组；新增 `DetailMetaRow`、`AlgorithmDetailView`、`ProviderDetailView`。
  - 新 CSS：`.cs-card-select` / `.cs-card-detail` / `.cs-card-foot` / `.cs-card-open` / `.cs-detail*`；移除 old `.cs-provider-grid` / `.cs-provider-card*` / `.cs-provider-head/title/desc/foot` 与 `.cs-algo-foot`。
  - `ContextEngineeringPanel`: `detail` 状态、`openDetail` / `closeDetail`、`detailOpen` 分支、`onOpen` 串到三组算法与 Provider 卡片；Provider 列表容器用 `.cs-cards`（`data-engineering-provider-grid`）。
- 后端、SDK、配置写接口、自动保存协议不改。

## 4. 验证（沙盒 3101，1440×1100）

- `node --check packages/context-engineering/client.js` 通过；`pnpm build` / `pnpm typecheck` / `pnpm test` 通过（112 项）；`dsh_plugin_check` 0 fail / 2 既有 warn；`dsh_project_check packages/context-engineering` 11 pass。
- CDP 数据：
  - `1 selection`: 18 算法卡 / 7 Provider / `providerCheckboxes:7` / `algorithmSelectZones:18` / `algorithmDetailZones:18` / `providerSelectZones:7` / `providerDetailZones:7`；生命周期计数 `{recommended:3, stable:7, experimental:2, deprecated:6, retired:0}`、18 badge、两处弃用折叠、55 个算法标签；`saveButtons:0`。
  - `2`: 真实点击 `[data-engineering-algorithm-select="lexical-recall"]` 的上半区 → 自动保存且 `detailOpened:false`；`checked` 变 lexical，overview `recallerId="lexical-recall"`，页头 `已保存 · 词面召回（LCR）`。恢复默认回到 GFC/HR/UCE。
  - `2c/2d`: mock 自动保存失败仍回滚并 alert；恢复后默认正常（0008 回归）。
  - `4`: 点 `[data-engineering-algorithm-open="goal-failure-constraint"]` → `[data-engineering-detail="compression:goal-failure-constraint"]` 出现；详情有返回、`相关配置（全局）`、全局提示、3 个 number 输入 + 3 个保存按钮；点第一个「保存」→ `已保存` 且仍在详情；返回后 detail 消失、18 卡、选中仍为 GFC/HR/UCE。
  - `5`: 点 `[data-engineering-provider-open="context7"]` → provider 详情出现，包含描述「最新的库文档」、`归属范围/全局`、`工具配置（全局）`、1 个 number 输入；保存 → `已保存`；返回后 7 个 Provider 与 7 个 checkbox 恢复。
  - `2b`: 顶部 `[data-engineering-provider-select="context7"]` 真实点击切换 checkbox `false→true→false`，启用时卡片状态「已启用」且 `detailOpened:false`，停用后 tools 区状态「已保存 · Context7: 已停用」。
  - 滚轮 `scrollTop:0→500`；`[data-engineering-selection]` `height=2107` / 详情 `scrollHeight=1100`；设置页 0 radio / 1 select / 4 switch 并 toggle 回读一致；`exceptions=[]`。
- 截图：`tmp/ui/selection-panel-cdp.png`（列表）、`selection-legacy-cdp.png`、`selection-tools-cdp.png`（Provider 多选卡）、`algorithm-detail-cdp.png`、`provider-detail-cdp.png`、`settings-config-only-cdp.png` 与对应 `*-dark.png`（重拍并查看）。

## 5. 已知边界

- 逐算法专属参数未接入（见 §2 边界）；详情中的配置是当前已可写的全局项。下一步若要完全复刻 forge 的「这个算法的设置」，需在 SDK summary 透出 `settings` schema、给 compression/memory 增按算法 id 的配置存储/写入接口，再把 `AlgorithmDetailView` 的配置卡替换为 schema 驱动字段。
- Provider 多选 checkbox 替换了原 switch；设置页的 switch 未变。未做 390px/逐键回归；详情页头部不显示额外面包屑，只用返回按钮 + 根 `data-engineering-detail`。
