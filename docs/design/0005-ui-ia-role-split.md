# 0005 · UI 职责再划分：左侧选择、设置配置、会话看运行详情

- 日期：2026-12-26
- 状态：已实现并在沙盒验证
- 触发：用户查看 Sandbox 实际 UI 后指出：设置页里不应放算法选择卡片；具体用什么算法、什么工具应在左侧边栏控制，设置页只放配置，只有会话级 tab 展示具体运行信息。
- 参考：`dsh-context-forge` 的「压缩与记忆」左侧算法选择页；`dsh-context-lighten` 的 Provider 开关页与「高级设置」页。
- 关系：本文修订 [0002](0002-ui-management.md) 中「侧边栏只读总览」「设置页是唯一全局写入口」与 [0004](0004-ui-card-redesign-notes.md) 中「设置页含算法选择、阈值与运行详情」的职责划分；三处入口的卡片/详情视觉继续沿用。
- 后续视觉细修见 [0006](0006-ui-visual-finish.md)：职责边界不变，左侧选择面改用中文标题/简介/标签、蓝边选中态与真正的 `role=switch` 开关。生命周期与推荐默认由 [0007](0007-algorithm-lifecycle.md) 补回：0006 的临时 `默认` 徽标被 `推荐/稳定/实验/弃用` 生命周期徽标取代。自动保存与页头恢复默认见 [0008](0008-auto-save-selection.md)：不再有草稿和「保存选择」。 
- 后续 [0078](0078-auto-compression-long-session.md)：压缩设置增加最近上下文保留比例和宿主压缩交接阈值；职责边界不变。

## 一页结论

| 入口 | 唯一职责 | 放什么 | 不放什么 |
|---|---|---|---|
| 左侧边栏 `Context Engineering`（`main` + `sidebar.panellist`） | **选择** | 压缩算法、记忆召回算法、记忆提取算法（单选卡片）；上下文工具 Provider 开关（启用/停用） | 运行指标、最近运行、Claim 数量、阈值表单 |
| 设置 → `Context Engineering`（`settings.section`） | **配置** | 功能开关、触发阈值、目标比例、冷却、召回条数/优先级/预算、默认范围、截断策略与上限、Context Mode 阈值、Provider 空闲回收、冲突处理 | 算法选择、工具开关、健康卡、运行详情 |
| 会话顶部 `Context` tab（`conversation.view`） | **运行详情** | 本会话 usage、压缩最近运行、记忆范围/Claim/最近召回与提取、Provider 归属、工具输出统计、复制诊断 | 全局配置、算法选择 |

同一件事只出现一次主要操作：算法/工具在左侧选，行为参数在设置里改，本会话发生了什么只在会话 tab 里看。

## 1. 左侧边栏 = 选择面

- 标题副标题：`Context Engineering` /「选择算法与工具 · 全局生效」。
- 三个算法区（单选、`role=radiogroup`）：
  - 压缩算法：8 个内置算法；
  - 记忆读取（召回）算法：7 个内置召回器；
  - 记忆写入（提取）算法：3 个内置提取器。
- 每张卡片：radio、中文标题（内置算法有 zh 标题/简介/标签，未知回退服务端 `title`/`description`）、等宽 id、`推荐` / `稳定` / `实验` / `弃用` 生命周期徽标与 `✓ 当前使用`、特性标签、算法描述。
  - 卡片用 `auto-fill minmax(250px, 1fr)` 网格，选中时为蓝色描边；视觉细节以 [0006](0006-ui-visual-finish.md) 为准。
- 选择**不再有草稿**（[0008](0008-auto-save-selection.md)）：点卡片即自动调用 `POST /context-engineering/api/config` 写入对应单项（`compression.algorithmId`、`memory.recallerId`、`memory.extractorId`），并重读快照；「恢复默认设置」在页头右上角，按 [0007](0007-algorithm-lifecycle.md) 的推荐档写回（压缩写 GFC 的 id；召回/提取写回空值，服务按推荐档解析）。
- 工具区：`上下文工具` 列出内置 Provider（Context Mode / CodeGraph / Context7 / DeepWiki / Serena / Sidegraph / CocoIndex Code），每项显示标题、id、scope、中文描述、当前状态与 `role=switch` 开关；点击开关立即调用新接口 `POST /context-engineering/api/providers/toggle?id=<builtin-id>&enabled=<true|false>`，写入 `dsh-context-provider` row 的 `providers` 数组并重载该 row。自定义（非内置）Provider 只读显示，提示去 row 配置维护。
- 侧边栏不再展示服务就绪数、冲突数、Claim 数量、最近压缩次数等运行时统计（避免变成第二个总览页）。

## 2. 设置页 = 只放配置

- 标题副标题：`Context Engineering` /「全局配置 · 算法与工具选择在左侧「Context Engineering」」。
- 四个配置区（同一套 `NumberSetting` / `SelectSetting` / `TextSetting` / `SettingRow`）：
  - 压缩：自动压缩开关、触发阈值、目标上下文比例、冷却时间；
  - 记忆：召回开关、回合结束提取开关、默认范围、召回条数、召回优先级、召回预算；
  - Provider：空闲回收（工具开关在左侧）；
  - 工具输出：Hook 开关、截断模式（`head` / `tail` / `head-tail`，唯一的配置型下拉）、Context Mode 替换阈值与错误预览、截断字符/行数上限。
- 保留冲突处理横幅（有 competing 插件时）与「禁用该插件」写操作：它是配置/治理动作；没有健康卡与运行详情。
- 移除：算法下拉（默认压缩算法、默认召回算法、默认提取算法）、健康卡、`ContextCard` 总览、详情里的「运行详情 / 原始状态 / 在新页面打开」入口；`buildOverviewModels`、`HealthCard` 随之删除。

## 3. 会话 `Context` tab 不变

- 继续只读本会话快照：usage、压缩 runs、记忆 scope/claims/最近召回/最近提取、Provider、工具输出；卡片可进详情，详情可跳独立只读页（`view=session`）。
- 不向会话 tab 放任何配置或算法选择。

## 4. 读模型与接口增补

- `packages/context-compression/src/registry.ts`：`AlgorithmSummary` 新增 `description`。
- `packages/context-memory/src/registry.ts`：extractor/recaller summary 新增 `description`。
- `packages/context-engineering/src/index.ts`：
  - `buildEngineeringOverview` 的 `details.provider` 新增 `catalog`：内置 Provider 的 `id/title/description/scope/version/hasMcp/skillCount/enabled/state/lastError/canToggle`；已配置但非内置的 Provider 以 `canToggle:false` 列出。
  - 新增 `POST /context-engineering/api/providers/toggle`（白名单仅 `BUILTIN_PROVIDER_IDS`；`enabled` 仅 true/false）。启用：若 `providers` 中已有同 id（字符串或 manifest 对象）不改写；否则追加 id 字符串。停用：按 id 过滤掉对应条目，其余条目原样保留。
  - 其余既有 `/settings`、`/config`、`/conflicts/disable` 行为不变。

## 5. 验证（沙盒 `suite-check`，端口 3101）

- `dsh_plugin_check`：0 fail / 2 既有 warn / 20 pass；`dsh_project_check`：11 pass。全量 build + test：108 项通过（bundle 10 项，含新增 provider catalog 与 toggle 测试）。
- CDP 实测（1440×1100，真实鼠标事件）：
  - 左侧 `Context Engineering` 渲染 18 张算法卡（压缩 8 / 召回 7 / 提取 3）+ 7 个 Provider；页面不含「最近压缩次数 / Claim 数量」。
  - 当轮（0007 之前）选择 `hybrid-recall` →「保存选择」→ 选中态与 `已保存` 提示；overview/config 回读 `recallerId: "hybrid-recall"`；「恢复默认」→ 当时回到 `lexical-recall` + `已恢复默认选择`。0007 之后推荐默认改为 hybrid-recall，最终验证见 0007 / caption。
  - 设置页：0 个 radio、1 个 select（仅截断模式）；无「健康状态 / 服务就绪」、无「默认压缩/召回/提取算法」；4 个开关仍在。
  - 在设置页把第一个开关（自动压缩）由 `true → false → true`，`aria-checked` 与 row 配置均回读一致。
  - Provider：`codegraph` 启用 → `aria-checked=true` 且「已保存 · CodeGraph: 已启用」；停用 → `false` 且「已保存 · CodeGraph: 已停用」；最终 `providers: []` 恢复。
  - 全程 `Runtime.exceptionThrown` 捕获为空。
- 截图：`tmp/ui/selection-panel-cdp.png`、`tmp/ui/settings-config-only-cdp.png`（工作区临时产物，不入库）。

## 6. 已知边界

- 算法的 per-algorithm settings（如 `maxQuoteChars`）尚未有 bundle 写接口，本轮只做算法选择；参数仍在 row 配置维护。
- 启用 Provider 即同意它按自身策略初始化；真实 MCP 启动质量未在本次 UI 验证中覆盖（只验证开关写配置与状态回读）。
- 未重新做窄屏/键盘专项验收；本轮重点为桌面端职责划分。
