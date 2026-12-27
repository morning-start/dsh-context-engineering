# Caption: 选择自动保存与页头恢复默认

- Task: 用户要求取消「保存选择」按钮——切换算法时像上下文工具开关一样自动保存；并把「恢复默认设置」按钮移到整个页面右上角。
- Criteria:
  - 选择任一算法立即保存并在配置/overview 回读；不再存在 `保存选择` 按钮或未保存草稿；
  - 恢复默认按钮位于页头右上角、紧邻刷新；点击仍恢复 GFC/HR/UCE；
  - 写入期间控件禁用，失败回滚并提示；Provider/设置/滚轮/生命周期显示不回退；明暗截图；
  - build、typecheck、112 项测试、plugin/project checks 通过。
- Gate: `node --check packages/context-suite/client.js`、`pnpm build`、`pnpm typecheck`、`pnpm test`（112 项）、`dsh_plugin_check`（0 fail / 2 既有 warn）、`dsh_project_check`（11 pass）；沙盒 3101 CDP 自动保存成功/失败/恢复全链路验证 + 截图。
- Flow: code change
- Approved: 2026-12-26，用户原话：「这个保存按钮没有必要了好吧。切换时自动保存，跟下面那些工具的操作是一样的，不用再单点保存按钮了。把“恢复出默认设置”的按钮扔到整个页面的右上角去。」

## Plan

1. [x] 移除保存按钮和草稿状态，radio 切换即 POST + reload | gate: CDP 无需点保存、overview 回读 | done: 1
2. [x] 选择/恢复/Provider 互斥与失败回滚、状态提示 | gate: CDP 注入失败验证 | done: 2
3. [x] 恢复默认设置按钮移到页头 actions，位于刷新左侧 | gate: rect/位置与点击验证 | done: 3
4. [x] 全量门禁、浅深截图、文档更新 | gate: 通过 | done: 4

## Entries

## 1. 切换即自动保存

- Saw: 旧左侧选择面需要先点卡片改 draft，再点底部「保存选择」；Provider 开关是点一下立即 POST。用户认为算法选择也应直接生效。
- Decided: 删除保存按钮与 dirty 状态；`select(kind, id)` 立即对对应单个 setting 发 POST，乐观显示选中目标，`load()` 回读；成功状态 `已保存 · <算法名>`，失败回滚到基线并 alert。写入期间所有算法 radio / 恢复默认 / Provider 开关统一 `controlsBusy` 禁用，避免并发 reload 互相覆盖。
- Did: `ContextSuitePanel` 删 `saveSelection`/`dirty`，重写 `select()`；`AlgorithmChoice`/`AlgorithmSection` 增 disabled/busy；新增 `.cs-algo-card-disabled`；移除 `saveSelection`/`selectionHint`/`unsaved`/`selectionSaved` 词条与未用样式。副标题、页脚改为「切换即自动保存」。
- Evidence: CDP `saveButtons:0`；真实点击 `lexical-recall` 后选中 `GFC / lexical-recall / UCE`，状态 `已保存 · 词面召回（LCR）`，overview `recallerId=lexical-recall`。
- Outcome: done

## 2. 失败回滚与互斥

- Saw: 自动保存一旦失败，不能让选中态假装成功；异步期间重复点击或切换 Provider 可能竞争 overview reload。
- Decided: `controlsBusy = selectionBusy || providerBusy !== null`；失败时 `setDraft(null)` 回滚并显示同位置的 `操作失败: …`，不弹窗。
- Did: `select()` try/catch/finally；`restoreDefaults` 与 `toggleProvider` 都检查 `controlsBusy`；header 的恢复按钮也 disabled=controlsBusy||loading；ProviderChoice `disabled=controlsBusy`。
- Evidence: CDP mock config fetch reject（300ms）：`duringFail` 为 `aria-busy=true`、18 个 radio disabled、恢复默认 disabled、乐观选中 `intent-aware-recall`；`afterFail` 选中回到 `hybrid-recall`、alert `操作失败: mock auto-save failure`、`aria-busy` 清除；恢复 fetch 后点恢复默认可回到 GFC/HR/UCE。
- Outcome: done

## 3. 恢复默认设置移到页头右上

- Saw: 旧按钮在底部操作条，用户要求「扔到整个页面的右上角去」，希望随页面打开即可见。
- Decided: 使用 `SurfaceHeader` 既有 `actions` 槽位，按钮放「刷新」左侧，文案中文「恢复默认设置」；保持原批量写回推荐档的行为和提示。
- Did: selection header 增 `actions:[恢复默认设置]`；移除底部 `.cs-action-bar` 整个区块；成功/失败/保存中提示统一放页头下方；`data-suite-restore-defaults` 属性用于 CDP。修正了最初误把 action 加进 settings header 的 hunk。
- Evidence: selection 查询 `restoreAtTopRight:true`，rect `top=4, right=1280`，文案「恢复默认设置」；点击恢复后 `GFC / hybrid-recall / UCE` + `已恢复默认设置`。settings 页保持 0 radio / 1 select / 4 switch。
- Outcome: done

## 4. 回归

- `pnpm build`、`pnpm typecheck`、`pnpm test` 通过（112 项）；`dsh_plugin_check` 0 fail / 2 既有 warn；`dsh_project_check packages/context-suite` 11 pass。
- CDP 回归：`1 selection` 生命周期 3/7/2/6、18 badge、两处弃用折叠、7 Provider；滚轮 `scrollTop=500`；Provider `context7` on/off 回读；设置页开关 `true→false→true`；`exceptions=[]`。
- 截图重拍：浅色 `selection-panel-cdp.png` / `selection-legacy-cdp.png` / `selection-tools-cdp.png` / `settings-config-only-cdp.png`；深色对应 `*-dark.png`。

## Close

- Criteria: 已满足——无保存按钮，切换即自动保存并回读；恢复默认设置位于页面右上角并可用；写入互斥、失败回滚、Provider/设置/滚动/生命周期均保持正常。
- Gate: 通过。
- Unverified: 未做逐键键盘回归与 390px 新版截图；没有写操作队列（busy 时点击会被忽略）；未新增跨标签页同步。
- Plan: 无 open item；设计见 `docs/design/0008-auto-save-selection.md`。
