# Caption: UI 职责再划分（左侧选择 / 设置配置 / 会话看运行详情）

- Task: 按用户对真实沙盒 UI 的反馈，把算法与工具选择从设置页移到左侧 `Context Suite`；设置页只保留配置；会话 `Context` tab 继续只负责本会话运行详情。参考 `dsh-context-forge` 的算法选择页与 `dsh-context-lighten` 的 Provider 开关/高级设置分工。
- Criteria:
  - 左侧 `Context Suite` 只呈现选择面：算法单选卡（压缩/记忆召回/记忆提取）+ Provider 工具开关，保存/恢复默认可用；
  - 设置 → `Context Suite` 无算法选择、无健康/运行详情，只留功能开关、阈值/范围/预算/截断/空闲回收/冲突处理；
  - 会话 `Context` tab 不含配置或算法选择，仍只显示本会话运行数据；
  - 构建、测试、插件检查通过；沙盒 1440px 真实 UI 验证并截图；最终沙盒配置恢复。
- Gate: `pnpm build` + `pnpm test`（108 项）；`dsh_project_check` 11 pass；`dsh_plugin_check` 0 fail / 2 既有 warn；CDP 真实点击 + `Runtime.exceptionThrown` 为空 + 截图。
- Flow: 用户反馈驱动的 UI 重构与验收
- Approved: 2026-12-26，用户原话：「具体选择用什么算法、用什么工具，应该是在左侧边栏去控制的；设置页面里，只放一些配置相关的内容」「只有在这个绘画级的 tab 里面才应该展示具体信息，左侧边栏应该提供选择」「看那个“压缩记忆”的项目，它的 UI 架构做得会比较好一些」。

> 后续：生命周期与推荐默认见 `docs/design/0007-algorithm-lifecycle.md`；`docs/design/0008-auto-save-selection.md` 取消「保存选择」、切换即自动保存并把「恢复默认设置」移到页头右上。本文的职责划分仍成立，草稿保存与底部恢复默认的描述是当轮状态。

## Plan

1. [x] 读模型补算法描述与 Provider 目录，新增 Provider toggle 白名单接口 | gate: 单测覆盖 | done: 1
2. [x] 左侧面板改为算法选择 + 工具开关 | gate: 沙盒渲染 18 张算法卡 + 7 个 Provider，保存/恢复可用 | done: 2
3. [x] 设置页只留配置；会话 tab 不变 | gate: 设置页 0 radio / 1 select（截断模式），无健康/算法选择 | done: 3
4. [x] 全量门禁、沙盒真实点击、截图与文档 | gate: 见 Evidence | done: 4

## Entries

## 1. 读模型与 Provider toggle 接口

- Saw: `AlgorithmSummary` / memory summary 只有 id/version/title/deterministic/usesModel，没有 `description`；overview 只有已注册 Provider 状态，没有可选目录；侧边栏无法列出可启用工具。
- Decided: summary 增加 `description`；overview 的 `details.provider.catalog` 列出内置 Provider（含描述/scope/状态/enabled/canToggle）；新增 `POST /context-suite/api/providers/toggle`，仅接受内置 id 与 true/false，写 `dsh-context-provider` row 的 `providers`（启用保留已有 manifest 对象；停用按 id 过滤）。
- Did: 修改 `packages/context-compression/src/registry.ts`、`packages/context-memory/src/registry.ts`、`packages/context-suite/src/index.ts`；在 `test/suite.test.mjs` 增加 2 个测试（catalog/description；toggle 正负路径）。
- Evidence: suite 测试 10/10 通过（全量 108 项通过）。
- Outcome: done

## 2. 左侧边栏改为选择面

- Saw: 旧侧边栏是只读总览（健康 + 4 张运行卡），算法下拉在设置页详情里；用户明确要求左侧提供选择。
- Decided: 新 `ContextSuitePanel` 为算法选择草稿 + 保存/恢复默认 + Provider 开关；不使用 `/api/overview` 的运行时统计；卡片网格用 `auto-fit minmax(270px,1fr)`；自定义 Provider 只读。
- Did: 重写 `client.js` 的 `ContextSuitePanel`，新增 `AlgorithmChoice` / `AlgorithmSection` / `ProviderChoice`、`algorithmSelectionOf`；删除旧 `buildOverviewModels` 与 `HealthCard`；补充 zh/en 文案与样式。
- Evidence: CDP 实测 `[data-suite-selection]` 有 18 张 `[data-suite-algorithm]`、7 个 `[data-suite-provider]`，不含「最近压缩次数 / Claim 数量」；点 `hybrid-recall` → 保存 → `选择已保存` 且 checked 含 `hybrid-recall`；恢复默认 → checked 回到 `lexical-recall`、提示 `已恢复默认选择`；Provider `codegraph` 启用/停用均回读 `aria-pressed` 与保存提示，最终 `providers: []`；截图 `tmp/ui/selection-panel-cdp.png`。
- Outcome: done

## 3. 设置页只留配置

- Saw: 旧设置页把健康卡、5 张总览卡、详情（运行详情+原始状态）和算法/召回/提取下拉混在一起，违反用户要求的职责划分。
- Decided: `SuiteSettings` 只渲染四个配置区（压缩/记忆/Provider/工具输出）+ 冲突处理；算法与工具选择只给提示文案；不渲染 health card / 运行详情 / 原始状态 / 在新页面打开入口。
- Did: 重写 `SuiteSettings`，新增 `SettingsSection`；保留原 4 个开关、所有阈值/数值/文本配置、截断模式 select 与冲突禁用；移除三个算法下拉与所有详情展示。
- Evidence: 设置页 DOM：`radios=0`、`selects=1`（截断模式）、无「健康状态/服务就绪」、无「默认压缩/召回/提取算法」；四个开关 aria-label 仍为 `自动压缩: 已启用` 等；真实点击第一项开关 `true → false → true` 成功并恢复；截图 `tmp/ui/settings-config-only-cdp.png`。
- Outcome: done

## 4. 门禁与收尾

- Saw: 全量测试 108 项通过；`dsh_project_check` 11 pass；`dsh_plugin_check` 0 fail / 2 既有 warning；CDP `Runtime.exceptionThrown` 为空。
- Decided: 将设计写入 `docs/design/0005-ui-ia-role-split.md`，在 0002/0004 顶部标注被修订；更新根 README 与包 README。
- Did: 文档更新 + 沙盒配置恢复（压缩 `window-digest`、召回/提取为空即默认、`providers: []`）。
- Evidence: 见上述命令输出与 `tmp/cdp-verify.mjs` 日志。
- Outcome: done

## Close

- Criteria: 三处 UI 职责已按用户要求分开；左侧选择、设置配置、会话运行详情均通过真实沙盒点击验证；最终配置恢复。
- Gate: 通过。
- Unverified: 算法级参数（如 `maxQuoteChars`）仍无 suite 写接口；本轮未做窄屏/键盘专项；启用 Provider 后的真实 MCP 启动质量未验。
- Plan: 无 open item；本轮改动待提交。
