# Caption: 左侧选择面视觉完成度（按 forge 算法卡）

- Task: 职责边界确认后，按用户贴出的 `dsh-context-forge`「压缩与记忆」页把 Context Suite 左侧选择面做出同等完成度：中文标题/简介/标签、蓝边选中卡、清晰分区、Provider 开关与设置开关视觉统一。不改职责、接口和写路径。
- Criteria:
  - 18 张算法卡都有中文标题、简介与特性标签；默认/当前使用状态可见；选中态明确；
  - 左侧选择面的内容超出视口时，鼠标滚轮能滚动到最底部的 Provider 与保存区；
  - 保存/恢复默认/Provider 开关的提示出现在操作附近；设置页只留配置；
  - 明暗两套配色都可读；构建、类型、测试、插件检查通过；沙盒真实点击后恢复默认配置。
- Gate: `node --check` + `pnpm build` + `pnpm typecheck` + `pnpm test`（108 项）；`dsh_plugin_check`（0 fail / 2 既有 warn）；`dsh_project_check`（11 pass）；沙盒 CDP 真点击 + `Runtime.exceptionThrown` 为空 + 截图人工查看。
- Flow: code change
- Approved: 2026-12-26，用户原话：「差不多，还需要优化，目前UI的完成度很低，但是整体的分工边界倒是正确」「按照这样，开始」，并附 forge 选择页截图。

> 后续：用户指出生命周期被漏掉后，已由 `docs/design/0007-algorithm-lifecycle.md` 与 `docs/caption/algorithm-lifecycle.md` 补回；`docs/design/0008-auto-save-selection.md` 又取消了保存按钮并改为切换自动保存。本文中的「不伪造/生命周期未做/默认徽标/保存按钮」等描述是 0006 当轮状态，最终行为以 0007、0008 为准。

## Plan

1. [x] 补 18 个内置算法的中文标题/简介/标签与 Provider 中文描述 | gate: 卡片文本可读、未知回退 | done: 1
2. [x] 重做选择面视觉与操作反馈 | gate: 蓝边选中、分区层级、提示贴按钮 | done: 2
3. [x] Provider 与设置开关统一为 `role=switch`，补 hover/focus/disabled 样式 | gate: 真实点击读写一致 | done: 3
4. [x] 门禁、深浅色截图、文档回填 | gate: 全通过 | done: 4

## Entries

## 1. 中文元数据与卡片结构

- Saw: 上一版选择页虽是选择面，但算法标题/简介仍是服务端英文，只有 `确定性/需模型` 两枚小徽标；视觉与 forge 参考页相比层级弱。
- Decided: 客户端只读 `ALGORITHM_ZH` 为 18 个内置算法提供中文展示（标题含缩写 + 一句准确描述 + 2–4 个标签），不改 SDK 描述符；`PROVIDER_ZH` 与 scope/status 文案同理；未知算法/Provider 回退服务端值，不丢第三方内容。
- Did: 在 `packages/context-suite/client.js` 增加 `ALGORITHM_ZH`、`PROVIDER_ZH`、scope/state 映射；`AlgorithmChoice` 改为「radio+标题 → id+默认+当前使用 → 标签 → 简介」；不伪造 suite 没有的「推荐/稳定/实验」生命周期。
- Evidence: 沙盒 `[data-suite-selection]` 18 张卡、55 个 `.cs-tag`、3 个 `.cs-pill-default`、`localizedTitle=true`。
- Outcome: done

## 2. 选择面视觉与反馈

- Saw: 参考页用蓝边选中卡、带底边的分区标题、等宽 id、特性标签；旧实现是 inline style，无 hover/focus、禁用主按钮看不出禁用；保存提示在页首，滚到底点保存时看不到。
- Decided: 增加 scoped `UI_CSS`（`.cs-ui-root` 下），卡片改 class；网格 `auto-fill minmax(250px, 1fr)`；选中蓝边 + 轻着色，hover 蓝边；分区头「标题 + 短提示 + 底边」；「记忆」组标题；保存提示/错误移到按钮右侧；禁用按钮降透明度。
- Did: 重写 `AlgorithmSection` / `AlgorithmChoice` / `ContextSuitePanel` 的渲染；`SurfaceHeader` 注入一次样式；选择时清掉旧提示；Provider 操作也清掉旧选择提示；`registered` 状态映射为「已启用」。
- Evidence: 选 `hybrid-recall` → 保存 → 选中 `window-digest / hybrid-recall / ruled-extractor` 且按钮旁「选择已保存」；恢复默认 → 原默认 + 「已恢复默认选择」；保存按钮初始 `opacity=0.48`；截图 `tmp/ui/selection-panel-cdp.png`、`selection-tools-cdp.png` 人工查看通过。
- Outcome: done

## 3. 工具区与设置开关

- Saw: 旧工具区是 7 行按钮文字；设置页布尔开关是「已启用」文字按钮，视觉不像参考项目的 switch。
- Decided: 提取 `ToggleSwitch`（button、`role=switch`、`aria-checked`、`aria-label`），同时用于 Provider 与设置布尔项；Provider 改三列卡片，展示本地化 scope/描述、状态点与状态文案。
- Did: 改 `SettingRow`、`ProviderChoice`；新增 `.cs-switch` / `.cs-provider-card` / `.cs-setting-control`；`SettingRow` 的 `aria-pressed` 被 `aria-checked` 取代。
- Evidence: Provider `context7` 真实点击 `aria-checked false→true→false`，启用状态「已启用」，停用提示「已保存 · Context7: 已停用」；设置页 4 个 switch，自动压缩 `true→false→true` 回读一致；页面仍 0 radio / 1 select。
- Outcome: done

## 4. 门禁与文档

- Saw: 视觉改动仅涉及客户端与文档；需要确认没有破坏服务端测试与插件结构。
- Decided: 跑全量门禁；新建设计 0006 与 caption；更新 0005 中已过期的 `aria-pressed` 与卡片/开关描述；更新根 README 与包 README 的选择面说明。
- Did: `node --check`、build、typecheck、108 项测试全部通过；`dsh_plugin_check` 0 fail（2 既有 warn）；`dsh_project_check packages/context-suite` 11 pass；更新 `README.md`、`packages/context-suite/README.md`、`docs/design/0005-ui-ia-role-split.md`、`docs/design/0006-ui-visual-finish.md`。
- Evidence: 命令输出见会话工具记录；`tmp/cdp-verify.mjs` 最后一次输出含 18 卡/7 provider/0 exceptions/默认已恢复。
- Outcome: done

## 5. 左侧栏滚轮修复（用户复测反馈）

- Saw: 用户复测说「这左侧栏怎么不能滑动呀？」。CDP 查 DOM：`mainPanel` 高度 1100 / `overflow-y: visible`，`centerCol` 为 `overflow-y: hidden`；`.cs-ui-root` 高度 2210、`overflow-y: visible`，滚轮 `deltaY=500` 后祖先 scrollTop 全为 0。
- Decided: 不由宿主改全局布局；给 `ContextSuitePanel` 自己的外层滚动层，使其成为可滚动容器；内容页仍限制 960px 并居中。
- Did: 在 `UI_CSS` 加 `.cs-scroll-surface` / `.cs-page`；`ContextSuitePanel` 改为外层 `cs-ui-root cs-scroll-surface`，内层 `.cs-page` 包裹；`[data-suite-selection]` 保留在外层。
- Evidence: `clientHeight=1100, scrollHeight=2210, overflowY=auto`；真实 `mouseWheel deltaY=500` 后 `scrollTop=500`；底部截图可见；`cdp-verify` 新增 scrollTop>0 断言并通过；保存/恢复/Provider/设置开关全部回读一致，`Runtime.exceptionThrown` 为空。
- Outcome: done

## Close

- Criteria: 已满足——选择面按参考页做成中文算法卡 + 蓝边选中 + 分层分区；提示贴近操作；设置开关与 Provider 开关统一为 switch；明暗截图可读；左侧选择面能真实滚轮滚动到 Provider 与保存区；全量门禁通过；沙盒状态恢复默认。
- Gate: 通过。
- Unverified: 未做新版 390px 截图与逐键 Tab/Space 回归；算法参数详情仍未做；生命周期后由 0007 补回。
- Plan: 无 open item；设计细节见 `docs/design/0006-ui-visual-finish.md`。
