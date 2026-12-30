# AGENTS.md — dsh-context-engineering

本仓是 DeepSeek Harness（DSH）的**上下文工程框架**，对外发行一个 bundle：`@morning-start/dsh-context-engineering`（中文名「上下文工程」）。它把共享上下文 Store、统一 pre-step 管线、压缩、记忆、Provider 中心和工具输出管线合成一个安装入口，内部按 Host row 拆分，可独立开关。

本仓是旧 `dsh-context-suite` 的更名，也是早期 `dsh-context-forge`（压缩/记忆）与 `dsh-context-enhance`（Provider/工具输出）两条线的统一继任者。旧 bundle 名、旧路由、旧 service 名和旧数据目录都不是兼容入口。

## 工作前先读

- 框架目标与边界：[0056-context-engineering-framework.md](docs/design/0056-context-engineering-framework.md)；它修订了 0001 的长期目标，与旧文档冲突时以 0056 为准。
- 当前验收与未完成项：[migration-closure.md](docs/verification/migration-closure.md)；状态为 **`partial`**，不要把部分实现说成整体完成。
- 更名与数据边界：[0075-rename-to-dsh-context-engineering.md](docs/design/0075-rename-to-dsh-context-engineering.md)；旧数据不自动迁移。
- 单包发布与模块子路径：[0076-single-package-bundle.md](docs/design/0076-single-package-bundle.md)；内部包只用于开发/构建，不可再拆成多个发布包。
- 三层边界：[0077-three-layer-boundary.md](docs/design/0077-three-layer-boundary.md)；核心层不依赖 DSH，DSH 适配层持有 plugin context/事件/工具，插件层负责本项目的 bundle/UI。
- 自动压缩尾部和宿主交接：[0078-auto-compression-long-session.md](docs/design/0078-auto-compression-long-session.md)；token 尾部、策略水位、DSH native checkpoint 与 HS 摘要树 epoch。
- 自动压缩策略能力：[0080-auto-compression-policy-capabilities.md](docs/design/0080-auto-compression-policy-capabilities.md)；增长闸、硬顶、最小步数、每算法 `autoTrigger` 与按会话持久化自动状态，默认 opt-in。
- 旧仓能力补齐：[0082 记忆工作区范围](docs/design/0082-memory-workspace-scope.md)、[0083 Provider MCP 启动上下文](docs/design/0083-provider-mcp-launch-context.md)、[0084 内置技能包](docs/design/0084-provider-builtin-skills.md)、[0085 记忆生命周期与核心记忆](docs/design/0085-memory-lifecycle-and-core-memory.md)、[0086 自动提取策略](docs/design/0086-memory-auto-extraction.md)、[0087 模型角色配置](docs/design/0087-role-specific-model-config.md)、[0088 记忆整合](docs/design/0088-memory-consolidation.md)、[0089 自动提取设置](docs/design/0089-memory-auto-settings.md)、[0090 context-moon 默认实现](docs/design/0090-context-moon-default.md)。
- 推荐多条、工具标签与统一图标：[0079-multiple-recommendations-tool-tags-icon.md](docs/design/0079-multiple-recommendations-tool-tags-icon.md)。
- SDK 与依赖规则：[0003-sdk-boundaries.md](docs/design/0003-sdk-boundaries.md)。
- 改 UI、API 或安装流程时，再看 [bundle README](packages/context-engineering/README.md) 和对应 `docs/design/` 记录。

## 本仓负责

| 位置 | 职责 |
| --- | --- |
| `packages/context-core` | 宿主无关核心：注入协议、预算/配额、single-writer 与 lease、pre-step 阶段管线、策略执行/回退/trace、共享 Context Pipeline |
| `packages/context-compression` | 宿主无关压缩核心：算法与引擎、策略、压力策略、bookmarks/restore 存储、压缩状态 |
| `packages/context-memory` | 宿主无关记忆核心：claim store、提取/召回、reconcile、TVR 证据、HTTP embedding/rerank adapter |
| `packages/context-provider` | 宿主无关 Provider 控制面：Provider 注册表/生命周期、bootstrap、direct runtime、工具可见性 |
| `packages/context-tool-output` | 宿主无关工具输出核心：拦截管线、截断、`contextStore` 策略 |
| `packages/context-dsh-adapter` | DSH 适配层：plugin context、pre-step/tool/session/model/token-meter 端口、5 个 feature row 的 `name/inject/apply`、host tools、Provider driver/builtins、Context Mode hooks |
| `packages/context-engineering` | 本项目的 DSH 插件与唯一安装入口 bundle：根 row、统一 API/read model、Web UI、冲突检测；单包内用子路径导出 6 个 Host row |
| `packages/context-strategy-loader`、`context-strategy-example` | 社区策略包加载与示例 |
| `packages/context-store` | ContextItem 内存/文件 Store |
| `sdk/context-sdk` | 公开共享契约（ContextItem / Proposal / Strategy / Budget / Store）；经 bundle 的 `./sdk` 子路径出口提供，不单独发布 |
| `sdk/*-sdk` | 压缩、记忆、Provider、工具输出四个域 SDK；当前为特化门面，均为私有包 |

根目录的 `package.json` 只是私有 pnpm workspace；真正可安装的包是 `packages/context-engineering`。不要把实现塞进 bundle 的入口文件。

## 不要做

- **不要再拆回两个仓库或两个写入者**：本仓同时拥有压缩与记忆的自动写入、Provider 生命周期和工具输出。旧 `context-forge` / `context-enhance` 是迁移来源，不是本仓依赖；不要新增对它们的 import、可选服务假设或“两边都开着”的兼容。
- **不要让策略直接写 session 或 claim**：策略只返回 `ContextProposal`；core 做校验、预算、single-writer、commit、trace。失败必须保留原文/回退，不能因策略异常破坏已有上下文。
- **不要新增无预算的 pre-step 注入**：压缩、记忆、Context Mode 提示都经 core 的 phase/注入管线；新增注入前确认顺序、slot、配额和会话隔离。
- **不要让第二个插件与 bundle 抢压缩/记忆写入**：`COMPETING_CONTEXT_PLUGINS` 已列出常见冲突插件（包括旧 forge/enhance），通过冲突检测暴露，不要在业务代码里静默吞掉。
- **不要把 Provider 生命周期搬进压缩/记忆引擎**：Provider 是控制面，只接外部 MCP、skills、direct tools 和 bootstrap；它不写 digest/claim。
- **不要把工具输出当历史压缩**：`tools/post-execute` 只处理单次工具结果；历史窗口压缩在 pre-step。`contextStore` 是 opt-in，默认保留旧截断和 Context Mode 回退。
- **发布需用户明确要求**：初版 `0.1.0` 已发布，Trusted Publisher 已配置；后续版本必须 bump → 提交 → tag → push，交给 `.github/workflows/release.yml` 用 OIDC 发布，不要在本地发布新版本。对外只发布 `@morning-start/dsh-context-engineering` 一个包，内部实现包和四个域 SDK 保持私有，`context-sdk` 也通过 bundle 的 `./sdk` 子路径出口提供而不单独发布（见 0076）；不要顺手 bump 版本或拆发内部包。
- **不要让核心依赖 DSH**：核心包不得 import `@morning-start/dsh-context-dsh-adapter`、`@deepseek-ai/*`，也不得出现 `DshPluginContext`、`ctx.on/effect/inject`、DSH 行 `apply`。DSH 事件名、payload/decision 解码、工具注册、模型/token-meter 端口、Provider driver/builtins、session surface 写入只属于适配层；插件层只消费适配层与核心库。
- **不要自动迁移用户数据**：旧 `<DSH_HOME>/context-suite` 不会搬到 `<DSH_HOME>/context-engineering`；不要擅自删除或移动用户目录。
- **不要在 mock 证据上宣称真实模型质量或价格/成本**：mock 只证明接线与回退；当前只针对 token 计量/token 口径（预算、trace、压缩与截断的 token 变化），token 估算必须标 `estimated`。价格/货币成本暂时列为后续实现，不要新增价格表、货币换算或成本 UI，除非用户明确要求。
- **不要未经授权改当前用户 profile 做测试**：用隔离沙盒；只有用户明确要求时才动 desktop profile。当前 bundle 可能是 link 安装，`client.js` 改后需要页面刷新/重新组合确认。

## 契约与实现约束

1. **SDK 边界**：SDK 只导出契约、校验和运行包装，不依赖 DSH、Cordis、React 或任何 engine；域 SDK 是特化门面，不要合并成一个“大 SDK”。公开扩展优先走 `context-sdk`（发布时从 bundle 的 `./sdk` 导入）；`context-core` 依赖共享 SDK/Store，SDK 不得反向依赖实现包。
2. **单一写入者**：压缩和记忆各自由 core 的 writer registry 管理；实现使用执行期 lease，冲突快速失败（`writer-conflict` / `writer-busy`），异常和失败要释放 lease、回滚本次操作，不删除此前已经成功的 claim。
3. **会话隔离**：`context_retrieve` / `context_search` 只能读当前会话允许的条目；跨会话必须返回 `forbidden` 或隐藏。共享 Store 是附加证据，不替代原域数据所有权。
4. **Store 与指针**：模型可见内容与原文/派生项用稳定 id 关联；大工具输出被替换为指针时保留非文本块，指针/检索结果不得继续无限指针化。
5. **预算口径**：当前 `lastBudget` 只统计最终保留的 pre-step 注入；slot 替换、配额/预算丢弃不进 used，原因留在 `dropped`。它不是完整模型请求预算；不要把它称为完整请求覆盖。
6. **历史兼容**：旧 `claims`、bookmarks、compression state、Context Mode 和既有 HTTP adapter 继续可读/可用；新 Store 先附加写入，不做破坏性迁移。
7. **名字**：对外的包名、row id、service、HTTP 路由、数据目录、DOM 验收属性使用新名；CSS 的 `cs-` 前缀是内部样式名，不改成产品名。历史验收记录保留当时的 `suite-check`/`context-suite` 名，不用新名改写旧证据。

## UI 约定

- 三个表面各司其职：左侧「上下文工程」是选择面；设置页只放配置；会话 `Context` tab 只读本会话运行详情；独立只读页 `/context-engineering/detail`。
- `packages/context-engineering/client.js` 是手写 JS，没有构建步骤；改后跑 `node --check`、bundle 测试和隔离宿主验证。读取用 `/context-engineering/api/overview` / `/session`，写入只走白名单 POST 路由，由宿主 `configEditor` / `pluginManager` 持久化，不直接改 profile 文件。
- 选择面点选即自动保存；算法与 Provider 卡片的上半区是选择区、下半区是描述 + 「点开查看详情」；保留键盘可达性、`role=switch`/`aria-checked`、可读的 `aria-label` 和中英 locale parity。
- 推荐标签可以有多条；默认选择由 `lifecycle.default` 决定，恢复默认也必须走这个标记，不要再按“第一个 recommended”恢复。Provider 卡片带分组/侧重点标签。左侧边栏与设置导航共用同一个 `EngineeringPanelIcon`（设置侧通过 `settings.section.icon` 注册），改图标时两处一起改。
- 详情表单不是数值输入框：`styles.input` 的 92px 宽度只用于数值；select 和路径输入必须使用 `styles.fieldInput`（占满字段宽度，`box-sizing: border-box`），避免 Provider/算法全局设置在窄面板里截断选项。
- 390px 宽度下必须无横向溢出；改 UI 后至少验证 1440 与 390、浅色与深色、空态、错误重试和页面刷新/切换会话。没有跑过浏览器就不要声称视觉验收通过。

## 开发流程

```powershell
pnpm install
pnpm build
pnpm test          # 构建 + 各包 node --test；当前基线 315 pass
pnpm typecheck
pnpm check
```

bundle 级检查（在具备 DSH agent 工具的环境中）：

```text
dsh_plugin_check packages/context-engineering
dsh_project_check packages/context-engineering
```

- 改代码前先保留基线：先跑 `pnpm test` 或相关包的测试，确认失败是否原本就存在；不要为了通过测试删除断言或放宽检查。
- 新增纯函数/契约测试放各包 `test/*.test.mjs`；涉及真实宿主、页面、安装、Provider 挂载时用隔离沙盒，并记录实际执行和未验证项。
- 改算法/策略/schema：补对应单元测试与 SDK 校验；确认 per-algorithm settings、生命周期、fallback 和 trace 仍然成立。新增设置要同步中英文 UI 标签与默认值。
- 改 API、UI、安装、边界或迁移状态：更新相应 `docs/design/` 记录；必要时更新 `README.md`、本文件和 `docs/verification/`。不要在旧证据里重写历史名称。
- 实施后检查 `git diff --check`、相关测试和实际页面；提交时只暂存本次改动，不要卷入用户工作区里的无关文件。

## 当前范围提醒

- 自动压缩的自动区间按 `policy.retainRatio` 保护 token 尾部；`keepRecentTurns` / `tailProtectMessages` 已弃用、仅为旧配置解析兼容。压力达到 `policy.yieldRatio` 且发起本次 pre-step 的 agent scope 提供 `compaction.compactIfNeeded` 时让给原生 compaction；新 `compact-checkpoint` 会清空 HS 摘要树。默认 DSH Web 组合以 `disabled: true` 禁用 `compaction-basic`，该组合下 `hostCompaction=false`、让路不触发，长期旧摘要栈限制仍在；只有启用原生 compaction 的 profile（如 headless）才走已验证的交接路径。增长闸、硬顶、最小步数、每算法 `autoTrigger` 与按会话持久化的自动状态已按 0080 作为 opt-in 能力迁入（默认 `growthFloorTokens=0`、`minStepsBetween=0`，不改变 0.1.0 的默认节奏）；旧 forge 的模型算法准入、超时、drop/retain 上限、三档预设与旧默认值仍未启用。
- M3-REQUEST（完整请求预算）、M4-WRITER 的手动 `remember` / `memory_mark` 纳入 core writer lease、M5 新运行面/后端、M6 稳定前缀/评测/反馈仍未完成；生命周期/adjudicate 与默认关闭的自动整合已补齐。M2-PUBLISH 的初版 `0.1.0` 已发布，Trusted Publisher 已配置，后续 CI tag 发布尚未实跑。价格/货币成本另列后续实现，当前只做 token。需要独立规格，不要从“已有实现”推断它们已经可做。
- Provider direct tools、真实 Agent scope restrict / scoped skills、direct runtime 在线重启等仍有 E2E 缺口；涉及这些路径时先明确未验证项。
- 数据目录迁移和后续 npm 版本发布仍要用户明确决策后再动；初版 `0.1.0` 与 Trusted Publisher 已完成，单包打包方式已按 0076 决定，不要再拆出新的发布包。
