# 0006 · UI 视觉完成度：按 forge 的算法卡重做选择面

- 日期：2026-12-26
- 状态：已实现并在沙盒验证
- 触发：职责边界确认后，用户指出「UI 的完成度很低」，并贴出 `dsh-context-forge` 的「压缩与记忆」选择页，要求「按照这样，开始」。
- 参考：`dsh-context-forge/client.js` 的算法卡（中文标题、等宽 id、徽标、特性标签、简介、蓝边选中态、分区标题）；`dsh-context-lighten/client.js` 的 switch 与设置字段样式。
- 关系：不改 [0005](0005-ui-ia-role-split.md) 的职责、接口或配置写路径，只补左侧选择面与设置页的视觉/文案完成度。0005 中关于 `aria-pressed` 的验证记录已被本轮的 `role=switch` + `aria-checked` 取代。后续用户指出生命周期被漏掉，已在 [0007](0007-algorithm-lifecycle.md) 补回完整契约与推荐默认；自动保存与页头恢复默认见 [0008](0008-auto-save-selection.md)。本文的保存按钮/底部操作条/默认徽标说法是 0006 当轮状态，最终行为以 0007、0008 为准。

## 改了什么

### 1. 左侧选择面（`ContextEngineeringPanel`）

- **中文元数据**：为 18 个内置算法补 `zh` 标题（含缩写，如「目标 + 失败 + 约束（GFC）」）、一句简介、2–4 个特性标签；未知/自定义算法回退服务端 `title`/`description`，标签回退 `确定性` / `需模型`。0006 当轮未改 SDK；0007 随后在 SDK 增 lifecycle 字段。
- **卡片结构**：radio + 标题 → 等宽 id + `默认`（0006 当时；0007 起改为生命周期徽标）+ `✓ 当前使用` → 特性标签 → 描述。选中时蓝色描边并轻微着色；hover 有蓝色描边；radio 的 `accent-color` 跟随主题。
- **分区层级**：分区头部改为「标题 + 短提示 + 细底边」（如「压缩算法 先选 · 决定旧消息如何折叠」）；压缩区之后出现「记忆」组标题；三个区之间用分隔线收束。
- **网格**：`auto-fill minmax(250px, 1fr)`，等高的三列卡片；文字可换行，窄屏自动降列。
- **操作条**：保存/恢复默认后，成功提示与错误贴在按钮右侧（不再放在页顶，滚到按钮处看不到）；新增 `有未保存的更改` 状态；禁用按钮 `opacity: .48` 且无 hover。底部注明默认值与生效方式。
- 0006 当轮没有硬造「推荐 / 稳定 / 实验」徽标，只显示 `默认` 与 `当前使用`。这是误判：生命周期属于既定设计，不是可省略的数据；0007 已把五态 lifecycle 契约、内置档位与推荐默认补回，`默认` 徽标随之移除。

### 2. 上下文工具（Provider）区

- 7 个内置 Provider 改三列卡片：品牌标题、等宽 id、本地化 scope（会话/全局/项目/技能）、中文描述、状态点与状态文案、右侧开关。
- 开关改为 `button[role=switch][aria-checked]`（与 lighten 一致），显示「已启用」或「已停用」；启用但尚未就绪时显示底层状态，`registered` 归为「已启用」，失败为红点。
- 提示 `已保存 · Context7: 已停用` 放在工具区标题下；自定义只读 Provider 保留「去 row 配置维护」提示。

### 3. 设置页（`EngineeringSettings`）

- 4 个布尔设置从「已启用/已停用」文字按钮换成同一套 `ToggleSwitch`（`role=switch`、`aria-checked`、`aria-label` 保留状态），旁边保留状态文字；点开关仍走原 `/settings`，无接口变化。
- 分区标题同选择面：标题 + 短提示 + 底边；标题字号从 20→22px；保存/恢复/刷新按钮加 hover/focus-visible/disabled 的统一 CSS。
- 新增的 `cs-*` 样式只作用于 `.cs-ui-root` 内，继续使用 DSH token 和 `rgba(127,127,127,…)` 的明暗自适应写法；未引入主题硬编码。

### 4. 保持不变

- 18 张算法卡仍单选到草稿；保存/恢复默认仍按变化项写 `compression.algorithmId`、`memory.recallerId`、`memory.extractorId`；Provider 仍走 `/providers/toggle`。
- 设置页仍 0 个 radio、1 个 select（截断模式）、无健康/运行详情；会话 `Context` tab 仍只读本会话快照。
- 未改服务端、SDK 或测试用例。

## 验证

以下为 0006 当轮结果（当时生命周期尚未补回）；加入 lifecycle 后的最终验证见 0007 与 `docs/caption/algorithm-lifecycle.md`。

- `node --check packages/context-engineering/client.js` 通过。
- `pnpm build`、`pnpm typecheck`、`pnpm test` 通过，共 108 项测试。
- `dsh_plugin_check`：0 fail / 2 既有 warn / 20 pass；`dsh_project_check packages/context-engineering`：11 pass / 0 fail。
- 沙盒 3101 CDP（1440×1100，真实鼠标事件）：
  - 选择面 18 张算法卡 / 7 个 Provider / 7 个 `role=switch`；三个默认项各有 `默认` 徽标，55 个中文标签；`保存选择` 初始 `opacity: 0.48`；页面无「最近压缩次数 / Claim 数量」。
  - 点 `hybrid-recall` → 保存 → 选中态为 `window-digest / hybrid-recall / ruled-extractor`，按钮旁出现「选择已保存」；恢复默认 → 回到原默认并显示「已恢复默认选择」。
  - Provider `context7`：`aria-checked: false → true → false`，启用时卡片状态为「已启用」，停用提示「已保存 · Context7: 已停用」；最终回到停用。
  - 设置页：0 radio / 1 select / 4 个 `role=switch`；自动压缩开关真实点击 `true → false → true`，`aria-checked` 与配置回读一致。
  - 全程 `Runtime.exceptionThrown` 为空。
- 截图（工作区临时产物）：`tmp/ui/selection-panel-cdp.png`、`tmp/ui/selection-tools-cdp.png`、`tmp/ui/settings-config-only-cdp.png`；另用 `prefers-color-scheme: dark` 截图 `tmp/ui/selection-panel-dark.png`、`tmp/ui/selection-tools-dark.png`、`tmp/ui/settings-config-only-dark.png` 查看，明暗两套均可读。
- 验证脚本：`tmp/cdp-shots.mjs`、`tmp/cdp-shots-dark.mjs`、`tmp/cdp-verify.mjs`。

## 5. 后续修复：左侧栏无法用滚轮滑动

- 用户反馈：视觉验收后，选择面内容虽已超出视口，但左侧栏无法用滚轮向下滑动。
- 原因：DSH 的 `mainPanel` 是 `flex:1 1 0%`、高度 1100，但 `overflow-y: visible`；其父级 `centerCol` 为 `overflow-y: hidden`。旧实现的内容根（`.cs-ui-root`）高度 2210、没有自己的滚动层，滚轮没有可滚动的目标。先前 `scrollIntoView()` 能改变父级 `scrollTop`，掩盖了滚轮不可用的问题。
- 修复：为 `ContextEngineeringPanel` 加外层 `.cs-scroll-surface`（`height:100%; min-height:0; overflow-y:auto; box-sizing:border-box; overscroll-behavior:contain`），内层 `.cs-page` 保持 960px 内容宽度并居中；`[data-engineering-selection]` 移到滚动层上，保存/Provider 等事件都不变。
- 复验（CDP 真实 `mouseWheel`，1440×1100）：`[data-engineering-selection]` 现为 `clientHeight=1100`、`scrollHeight=2210`、`overflowY=auto`；在首张算法卡上滚轮 `deltaY=500` 后 `scrollTop: 0→500`，首卡 top 由 130 变 -370；底部 Provider 与保存区可滚动到；`Runtime.exceptionThrown` 仍为空；`cdp-verify` 现在会在 scrollTop 仍为 0 时直接报错。

## 已知边界

- 生命周期与推荐默认已于 0007 补回；「点开调整参数」详情页仍未做：bundle 没有算法级参数写接口，算法参数仍在 row 配置。
- 未做这一版卡片的 390px 专项截图/键盘逐项回归；开关是原生 button，保留既有键盘可达性，但本轮只跑了鼠标真实点击。
- 这是同构的视觉对齐，不是参考页的 1:1 复刻（bundle 使用 DSH 自带的中性外观；卡片中文内容来自本仓库的摘要与描述，不复制 forge 的完整长文）。
