# 0079 · 多条推荐、工具标签与统一图标

日期：2026-12-29

## 目标

- 算法「推荐」不再等于每类只有一个默认；当前质量足够、适合特定场景的算法都可以标为推荐。
- 推荐标签与默认选择解耦，恢复默认设置仍然落到 GFC / HR / UCE。
- 上下文工具卡片能看出成组关系和侧重点。
- 左侧边栏与设置导航使用同一个本项目插件图标，便于查找。

## 1. 推荐与默认分开

生命周期阶段仍是 `experimental` / `stable` / `recommended` / `deprecated` / `retired`。`recommended` 只表示当前推荐使用，可以有多个。

两个 SDK 的 `AlgorithmLifecycle` 新增可选的 `default?: boolean`，只允许出现在 `recommended` 上。未显式选择算法时按以下顺序取默认：

1. `recommended` 且 `lifecycle.default === true`；
2. 第一个 `recommended`；
3. 第一个 `stable`；
4. 第一个 `experimental`；
5. 其他仍可选用的算法。

默认规则同时用于压缩与记忆的 registry，以及选择面的 `defaultAlgorithm()` /「恢复默认设置」。客户端生命周期提示会为带 `default` 的算法额外显示「类别默认」。

### 内置分配

| 类别 | 推荐 | 默认 | 稳定 | 实验 | 弃用 |
| --- | --- | --- | --- | --- | --- |
| 压缩 | GFC、TOC、OM、HS | GFC | WD、MS | RC、SGC、SGCM | UCF、FFE、GRD、SHS |
| 记忆召回 | HR、LCR | HR | — | IAR、TVR | RPR、ECR、GAR |
| 记忆提取 | UCE、MEE | UCE | RULED | — | — |

合计 8 个推荐、3 个稳定、5 个实验、7 个弃用。默认仍是 GFC / HR / UCE。

选择依据：

- TOC / OM 是工具输出场景的成熟确定性方案，HS 是有模型时的长会话方案；LCR 适合轻量、可解释召回，MEE 适合有模型时的带引文抽取。它们各自有明确场景，不再因为“每类只留一个推荐”被压成 stable。
- `model-summary` 保持 stable：此前的真实模型探测中首次模型摘要曾回退到确定性摘要，当前不把它标为推荐。
- WD 和 RULED 是低依赖基线；五个 experimental 尚未达到推荐条件；deprecated 不参与默认选择，也不标推荐。

该调整不新增配置项、API 或自动触发生效规则，已有保存的算法 id 不受影响。

## 2. 工具分组与侧重点标签

Provider 选择卡片与 Provider 详情共用 `providerTags()`。内置 Provider 先显示分组标签和侧重点标签，再显示原有的作用域、MCP 与技能数量。

| Provider | 分组 | 侧重点 |
| --- | --- | --- |
| `context-mode` | 上下文外置 | 大输出、本地检索 |
| `codegraph` | 代码理解 | 代码图谱、调用路径 |
| `context7` | 外部资料 | 库文档、最新版本 |
| `deepwiki` | 外部资料 | GitHub 仓库、仓库问答 |
| `serena` | 代码理解 | 语义代码、项目编辑 |
| `sidegraph` | 代码理解 | 决策记忆、代码图谱 |
| `cocoindex-code` | 代码理解 | 代码索引、语义搜索 |

这些是本项目内置 Provider 的本地化展示元数据，放在 `client.js` 的 `PROVIDER_META_ZH` / `PROVIDER_META_EN` 中，和现有 `PROVIDER_ZH` 简介同一层，没有新增 Provider manifest 字段或后端 API。自定义 Provider 仍只显示作用域、MCP 与技能数量。分组标签使用独立的 `.cs-tag-group` 样式；不为卡片做新的物理分组布局。

## 3. 统一图标

`packages/context-engineering/icon.svg` 继续作为包与插件管理器的完整图标资源（深色圆角底、三条蓝/青色横条和右侧箭头），不引入其他项目的图标素材。

左侧边栏与设置导航属于宿主的线性图标列表，不能直接使用带底色和品牌色的方形图。导航图标从本项目插件图标的骨架（三条逐级缩短的横条 + 右侧箭头）派生为单色线性版本：去掉深色底和固定色，改用 `currentColor`、`fill: none` 和圆头描边，16×16 视图。这样在浅色、深色以及选中状态下都继承相邻导航图标的文字色。

左侧边栏 `sidebar.panellist` 与设置导航 `settings.section.icon`（id 与 `settings.section` 同为 `context-engineering`）共用同一个 `EngineeringPanelIcon` 组件。此前设置导航没有注册图标，宿主回退到通用齿轮图标；现在两个位置渲染同一个 16px SVG，视图一致。

## 4. 验证

- 确定性门禁：`pnpm build`、`pnpm test`（251 pass / 0 fail）、`pnpm typecheck`、`pnpm check`、`node --check packages/context-engineering/client.js`、`dsh_plugin_check packages/context-engineering`、`dsh_project_check packages/context-engineering`。
- 隔离 Web 沙盒 `engineering-check`：1440×1200 与 390×1100、浅色与深色；23 张算法卡中 `recommended` 8 / `stable` 3 / `experimental` 5 / `deprecated` 7；默认选中 GFC / HR / UCE；7 个 Provider 均显示分组标签；设置导航图标与左侧图标 `outerHTML` 完全一致；页面横向溢出为 0；运行时异常为 0。
- 导航图标在浅色与深色下都是 `currentColor` 线性描边；设置导航与侧边栏的颜色分别同为深色字和浅色字，且没有深色底或固定品牌色。
- 关键截图留在 `tmp/ui-reco/`（未跟踪）：`selection-1440.png`（浅色）、`settings-light-1440.png`、`settings-dark-1440.png`、`tools-light-1440.png`、`tools-dark-1440.png` 及对应的 390 宽度截图。

## 5. 未做 / 边界

- 自定义 Provider 的分组/侧重点标签仍由第三方自己的 manifest 或后续 SDK 设计决定；本次只覆盖内置 Provider 的展示。
- `lifecycle.default` 的契约校验只保证它只出现在 `recommended` 上；同一 registry 内若出现多个带 `default` 的算法，取注册顺序中的第一个。内置每类恰好一个。
- 需要在宿主重新组合后才会加载新的客户端注册；沙盒已重启验证。
