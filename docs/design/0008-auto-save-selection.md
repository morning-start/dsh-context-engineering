# 0008 · 选择即保存：移除「保存选择」，恢复默认设置移到页头右上角

- 日期：2026-12-26
- 状态：已实现并在沙盒验证
- 触发：用户指出「这个保存按钮没有必要了……切换时自动保存，跟下面那些工具的操作是一样的，不用再单点保存按钮了」；并要求「把恢复默认设置的按钮扔到整个页面的右上角去」。
- 关系：改 [0005](0005-ui-ia-role-split.md) / [0006](0006-ui-visual-finish.md) / [0007](0007-algorithm-lifecycle.md) 中的选择交互：不再有草稿和「保存选择」。算法、生命周期、推荐默认、Provider 开关和设置页职责均不变；后端写接口不变（仍是 `POST /context-engineering/api/config?setting=…&value=…`）。
- 后续 [0009](0009-card-select-detail.md)：卡片拆成「上半选择 / 下半详情」，Provider 从 switch 改为 checkbox 多选并共用卡片样式；自动保存与页头恢复默认不变。

## 1. 交互

### 切换即保存

- 点击任意算法卡片（radio 的 `onChange`）→ 立即 POST 该类别对应的一个配置项（`compression.algorithmId` / `memory.recallerId` / `memory.extractorId`）→ `load()` 重读 `/api/overview`。
- 页面先做乐观选中（`draft` 显示目标 id），同时在页头下方显示「保存中…」；成功后 `draft` 清空，选择跟随服务端回读的基线，显示 `已保存 · <算法中文标题>`（与 Provider 开关的 `已保存 · <名称>: <启用/停用>` 同一套 `saved` 文案与 `role=status`）。失败时清空 draft 回到上次已加载的基线，并显示 `操作失败: <原因>`。
- 同一时刻只允许一个选择/工具写操作：`controlsBusy = selectionBusy || providerBusy !== null`。写入期间 18 个算法 radio 都 `disabled`、恢复默认按钮 disabled、Provider switch disabled；`aria-busy=true` 标在 radio 所在分区的 `<section>`（`data-engineering-choice-kind=…`）上。这样两个 `/overview` reload 不会互相覆盖 UI 快照。
- 移除「保存选择」按钮、`dirty` 草稿差异判断、`有未保存的更改` 状态；副标题改为「选择算法与工具 · 切换即自动保存，全局生效」；页脚改为「… · 切换即自动保存，对应能力会重新加载。」英文 locale 同步更新。

### 恢复默认设置

- 按钮从底部操作条移到 `SurfaceHeader` 的 `actions`，位于「刷新」左侧，即整个页面右上角。中文「恢复默认设置」，英文 `Restore default settings`；`data-engineering-restore-defaults=true` 供验收定位。
- 在 `selectionBusy` / `providerBusy` / `loading` 时 disabled。点击仍按 0007 的推荐档恢复：压缩写回推荐压缩算法 id（若当前显式值不同）；召回/提取的显式配置写空值让后端按推荐档解析；随后 reload 并显示「已恢复默认设置」。成功/失败提示从原来的底部操作条移到 header 下方 `role=status` / `role=alert`，仍贴在页头可见区域。
- 页头布局保持 `更新时间 | 恢复默认设置 | 刷新`，没有新增弹窗或确认步骤。

## 2. 修改范围

- `packages/context-engineering/client.js`：
- 删除 `saveSelection`、`dirty`、`saveSelection/selectionHint/unsaved/selectionSaved` 词条；成功提示复用 `saved`（`已保存`），恢复默认提示为 `selectionRestored`（`已恢复默认设置`）。
  - `select()` 改为自动保存（上面状态机）；`restoreDefaults` 增加 `controlsBusy` 防护；`toggleProvider` 增加对 selection busy 的互斥。
  - `SurfaceHeader.actions` 接入恢复默认按钮；算法区与 Provider 开关使用 `controlsBusy` 禁用。
  - `AlgorithmChoice` / `AlgorithmSection` 增 `disabled`/`busy` 属性与 `.cs-algo-card-disabled`；删除不再使用的 `.cs-action-bar` / `.cs-btn-primary` 与 `actionBar` / `primaryButton` 内联样式。
- 后端、SDK、配置写路径与 settings 页均未改；测试脚本与文档更新见验证段。

## 3. 验证

- `node --check packages/context-engineering/client.js` 通过。
- `pnpm build`、`pnpm typecheck`、`pnpm test` 通过：112 项。
- `dsh_plugin_check` 0 fail / 2 既有 warn；`dsh_project_check packages/context-engineering` 11 pass。
- 沙盒 3101（重启后，1440×1100，真实鼠标事件）：
  - 选择面 18 卡 / 7 Provider；`保存选择` 按钮计数 `0`；`[data-engineering-restore-defaults]` 在页头右上（`top=4, right=1280`，文案「恢复默认设置」）；`切换即自动保存` 文案可见。
  - 点击 `lexical-recall`（不点任何保存按钮）：选中 `GFC / lexical-recall / UCE`；页头状态 `已保存 · 词面召回（LCR）`；`/api/overview` 回读 `details.memory.config.recallerId = "lexical-recall"`。再点右上恢复默认：`GFC / hybrid-recall / UCE`，提示 `已恢复默认设置`。
  - 注入 config fetch 失败（延迟 300ms reject）：`aria-busy=true`，`input[type=radio]:disabled` 为 18，恢复默认按钮 `disabled=true`，乐观选中 `intent-aware-recall`；失败后选中回滚到 `hybrid-recall`，页面 alert 为 `操作失败: mock auto-save failure`，`aria-busy` 清除；恢复 fetch 后点恢复默认可回到推荐三档。
  - Provider `context7` 启停、设置页 4 个 switch `true→false→true`、自动压缩重新加载、滚轮 `scrollTop=500` 均仍通过；`Runtime.exceptionThrown` 为空。
  - 截图：`tmp/ui/selection-panel-cdp.png`、`selection-legacy-cdp.png`、`selection-tools-cdp.png` 与对应 `-dark.png` 重拍并人工查看。

## 4. 边界

- 写入期间再次点击卡片不会排队——radio disabled，点击无效；失败后用户重新点一次即可，不新增独立重试按钮。
- 自动保存仍沿用原后端写路径与 reload 语义；`load()` 自身的错误由既有 `error` banner 处理。没有新增跨标签页即时同步（仍依赖打开/聚焦/手动刷新）。
- 设置页（配置项）仍使用原有的逐项保存交互；本轮只改左侧选择面与恢复默认按钮位置。
