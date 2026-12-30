# @morning-start/dsh-context-engineering

DeepSeek Harness 上下文工程的统一安装入口。对外只有一个 npm 包 `@morning-start/dsh-context-engineering`；内部实现分宿主无关核心层、DSH 适配层和本插件层，仍只发布这一个包。内部模块以子路径导出，安装后仍挂载 6 个可独立开关的 Host row。

支持的 DSH 版本：`>=0.3.0-rc.3 <1.0.0`。bundle 通过 `engines.dsh` 声明，适配层对 `@deepseek-ai/dsh-scope` 的 peer 依赖使用同一范围；宿主启用 prerelease 匹配，范围包含低于 `1.0.0` 的预发布版。升级兼容记录见 [0081](../../docs/design/0081-dsh-compatibility-range.md)。

bundle 的 `cordis.patch.yml` 挂载 6 个 Host row（按顺序）：

1. `dsh-context-core`（包内 `./core`）→ `contextCore`：注入协议/仲裁、single-writer、pre-step 阶段管线；DSH 的 `agent/pre-step` 监听与工具注册在适配层
2. `dsh-context-compression`（包内 `./compression`）→ `contextCompression`：算法注册表、压力策略、引擎；DSH 适配层负责 `compression:auto` phase 的 session surface 原位替换、token 尾部、宿主 compaction 交接与 HS 摘要树 epoch，另提供 `context_compress_now` 工具
3. `dsh-context-memory`（包内 `./memory`）→ `contextMemory`：claim store（JSON 持久化）、提取/召回、`memory:recall` phase；DSH 适配层负责 `agent/turn-stopping` 自动提取及 `memory_search` / `memory_mark` / `memory_extract_now` 工具
4. `dsh-context-provider`（包内 `./provider`）→ `contextProvider`：Provider 注册表 + 懒启动/空闲回收；MCP via 宿主 `mcpClientHost`，内置 opt-in manifest 清单在适配层
5. `dsh-context-tool-output`（包内 `./tool-output`）→ `contextToolOutput`：`tools/post-execute` 拦截器管线、截断、可选 Context Mode 外置；DSH hook 与 Context Mode 状态在适配层
6. `dsh-context-engineering`（包根）→ `contextEngineering`：统一状态（`status(activePluginIds?)`）与冲突插件检测；`GET /context-engineering/api`（含 `activePlugins`、`conflicts`、各行详情）、`POST /context-engineering/api/settings` 与 `POST /context-engineering/api/conflicts/disable`（需宿主 `webServer`，缺失时自动跳过）

包内模块分层：

- **核心层**：`context-core`、`context-compression`、`context-memory`、`context-provider`、`context-tool-output`、`context-store`、SDK；不 import 适配层或 DSH。
- **DSH 适配层**：`packages/context-dsh-adapter`，持有 plugin context、pre-step 解码、host models/token meter、DSH tools、压缩 session 重写、记忆事件、Provider driver/builtins、工具输出 hook/Context Mode。包内出口 `./dsh` 暴露这层给第三方插件；`./core` 等 5 个子路径是它的 feature row 入口。
- **插件层**：本包根入口，负责本项目的 6 个 Host row 编排、API/read model、Web UI、冲突检测；不再把 host 细节散落在核心里。

## 浏览器半边

三处入口各只做一件事（详见 `docs/design/0005-ui-ia-role-split.md`）：

- **左侧边栏 `上下文工程`（`main` + `sidebar.panellist`）= 选择**：压缩 / 记忆召回 / 记忆提取算法单选卡片（内置算法带中文标题/特性标签、等宽 id、`推荐` / `稳定` / `实验` / `弃用` 生命周期徽标；选中为蓝边），推荐可以有多条，默认项由 `lifecycle.default` 标记，推荐→稳定→实验排序，弃用收进兼容折叠组；下方是内置 Provider（上下文工具）多选卡片（checkbox），带分组和侧重点标签。两类卡片统一分区：**上半区负责选择、下半区是简介 + 「点开查看详情 ›」**；进入详情后展示具体细节，算法详情含「这个算法的设置」（按 SDK schema 生成字段、逐字段保存、恢复此算法默认值；按算法 id 存在 `algorithmSettingsById` / `recallerSettingsById` / `extractorSettingsById`）与「相关配置（全局）」（压缩/召回策略、提取开关与默认范围）；Provider 详情显示状态、范围、版本、运行方式与全局 idleMs。逐算法参数写接口为 `/algorithm-setting`（只存 override，值回默认时删除，reset 清空该算法 entry）；选择仍**切换即自动保存**（无「保存选择」按钮），「恢复默认设置」在页头右上角、紧邻刷新，写入期间控件禁用、失败回滚。不显示运行指标。视觉细节见 `docs/design/0006-ui-visual-finish.md`，生命周期与推荐默认见 `docs/design/0007-algorithm-lifecycle.md`，推荐多条、工具标签与统一图标见 `docs/design/0079-multiple-recommendations-tool-tags-icon.md`，自动保存见 `docs/design/0008-auto-save-selection.md`，卡片分区与详情页见 `docs/design/0009-card-select-detail.md`，逐算法设置见 `docs/design/0010-per-algorithm-settings.md`。
- **设置 → `上下文工程`（`settings.section` + `settings.section.icon`）= 配置**：自动压缩、记忆召回、回合结束提取、工具输出 Hook 四个开关；压缩触发/目标（算法提示）/最近上下文保留比例/宿主压缩交接阈值/冷却/opt-in 增长闸、硬顶与最小步数、记忆范围/条数/优先级/预算、工具输出截断模式/上限/Context Mode 阈值、Provider 空闲回收；有冲突时提供「禁用该插件」。设置导航图标与左侧边栏共用同一个本插件图标组件。不放算法选择、工具开关和运行详情。
- **会话顶部 `Context` tab（`conversation.view`）= 运行详情**：本会话 usage、注入预算（上限/已用/剩余/来源/配额/时间）、最近压缩 runs 与自动状态计数、记忆 scope/claims/最近召回与提取、Provider 归属、工具输出统计、最近策略管线 trace（全局）、复制诊断；详情可跳独立只读页。

数据与写路径：

- 读：`GET /context-engineering/api/overview`（全局配置 + 算法目录（含 `lifecycle` 与可选 `autoTrigger`）+ `provider.catalog`）、`GET /context-engineering/api/session?sessionId=`（本会话运行快照，含 `compression.autoState`）；刷新由打开、窗口聚焦或手动点击触发。
- 默认：`compression-sdk` / `memory-sdk` 的算法描述符可带 `lifecycle: { stage, since, default?, replacedBy?, removeAfter?, note? }`（缺省 stable；`default` 只允许出现在 recommended 上）；registry 在未显式指定时先取 recommended + `default: true`，再按 recommended → stable → experimental → 可用的其他档选择一个，显式 id 始终优先。当前推荐 8 个：TOC / OM / GFC / HS、LCR / HR、UCE / MEE；默认项仍是 GFC / hybrid-recall / user-constraint-extractive。
- 写：`POST /context-engineering/api/config`（算法选择与阈值/文本配置，白名单 + 范围校验；压缩策略额外校验 `retain < target < trigger < yield` 关系并在旧配置保存时固化规范化 policy）、`POST /context-engineering/api/settings`（4 个开关）、`POST /context-engineering/api/providers/toggle?id=<内置 id>&enabled=<true|false>`（写 provider row 的 `providers`）、`POST /context-engineering/api/conflicts/disable`（禁用 competing 插件）。全部经宿主 `configEditor.editRow()` / `pluginManager.setPluginEnabled()` 持久化并重载对应 row。
- row 重载时 memory/compression 通过 `ctx.effect` 释放 phase 注册，避免重复 phase 导致重启失败。

## 开发

源码仍按仓库内的 `packages/*`、`sdk/*` 分开；对外发布物是单包。`scripts/build.mjs` 先编译 bundle 入口，再把内部模块（含 `dsh-adapter`）的编译产物收进 `dist/modules/`，并把编译代码中的内部包引用改写为包内相对路径。宿主加载 `dist/modules/engineering/index.js`，各 row 通过本包的 `./core` 等子路径导出加载，实际指向 `dist/modules/dsh-adapter/rows/*.js`；运行时不再依赖其他 `@morning-start/*` 包。公开 SDK 从本包的 `./sdk` 子路径导出，适配层 API 从 `./dsh` 导出。

```bash
pnpm install
pnpm build
pnpm --filter @morning-start/dsh-context-engineering test
```

## 检查

```text
dsh_plugin_check <this directory>
dsh_project_check <this directory>
```

`bundle:entry` 指向 `dist/modules/engineering/index.js`；新增或调整模块时同步 `package.json` 的 `exports`、`cordis.patch.yml`、`scripts/build.mjs` 与 `checks.json`。

## 范围

- 只做统一入口、编排和状态，不在这里实现具体压缩/记忆算法；
- `GET /context-engineering/api` 返回各行 service 是否就绪、已注册 phase、writer、活动插件、冲突、压缩/记忆/Provider/工具输出详情，供设置页、沙盒与故障排查使用；写接口只接受白名单设置键与当前冲突插件名；
- 内部源码按核心包、`context-dsh-adapter` 和本插件包分层，发布时收进同一个包；核心包不得 import 适配层或 DSH；
- 内部实现包只作为开发/构建依赖，不作为独立 npm 包发布；公开契约从本包 `./sdk` 导出；
- 第一阶段只使用 TypeScript。

## 安装

`@morning-start/dsh-context-engineering@0.1.0` 已发布到 npm，可在 DSH 中按包名安装。本地开发或离线安装仍先在仓库根目录执行 `pnpm install && pnpm build`，再在 DSH 的 **Plugins → Add plugin** 选择本目录，或由 agent 使用插件管理工具安装。用户只需安装 `@morning-start/dsh-context-engineering` 一个包，不要拆发内部实现包或 SDK。

安装后旧 `dsh-context-forge` / `@morning-start/dsh-context-enhance` 会被识别为冲突插件，请在 **设置 →「上下文工程」→ 冲突处理** 中禁用它们。开发验证优先使用隔离沙盒，不要直接在用户正在使用的 profile 上调试。旧 `<DSH_HOME>/context-suite/` 数据不会自动迁移到 `<DSH_HOME>/context-engineering/`。
