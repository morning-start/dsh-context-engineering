# dsh-context-engineering（上下文工程）

DeepSeek Harness（DSH）的上下文工程框架。对外只有一个安装入口：`@morning-start/dsh-context-engineering` bundle；它把共享上下文 Store、统一 pre-step 管线、压缩、记忆、Provider 中心和工具输出管线放在同一个可独立开关的组合里。内部按宿主无关核心、DSH 适配层和本项目的 DSH 插件三层组织（见 [0077](docs/design/0077-three-layer-boundary.md)）。

- 仓库：<https://github.com/morning-start/dsh-context-engineering>
- 当前版本：`0.1.0`
- DSH 要求：`>=0.3.0-rc.3 <1.0.0`（已在 `0.4.0-rc.2` 上验证，兼容策略见 [0081](docs/design/0081-dsh-compatibility-range.md)）
- 中文名：**上下文工程**

本仓库是旧 `dsh-context-suite` 的更名，也是早期 `dsh-context-forge`（压缩与记忆）和 `dsh-context-enhance`（Provider 与工具输出）两条线的统一继任者。旧名称不再作为入口，旧 `context-forge` / `context-enhance` 插件会被 bundle 识别为冲突插件；迁移细节见 [0075](docs/design/0075-rename-to-dsh-context-engineering.md)。

## 当前状态

| 项 | 状态 |
| --- | --- |
| 功能与迁移验收 | `migration-closure` 的七条验收要求通过；20/20 个必需场景、12 个迁移项有实现/验收状态；**整体迁移仍为 `partial`**，见 [迁移验收](docs/verification/migration-closure.md) |
| 基线测试（2026-12-30） | `pnpm test`：315 pass / 0 fail；`pnpm typecheck` 通过；`dsh_plugin_check`：0 fail / 2 既有 warning / 20 pass；`dsh_project_check`：12 pass（含 DSH 版本范围校验） |
| 安装 | npm 已发布初版 `0.1.0`，可在 DSH 中按包名安装；本地目录安装仍可用 |
| 仍待完成 | 完整请求预算（M3-REQUEST）、手动记忆写入纳入 writer（M4-WRITER）、M5 新运行面/后端、M6 稳定前缀/评测/反馈（价格/成本另列后续，当前只做 token） |

验证边界：`mock` 只证明宿主接线、数据流、回退和渲染，不代表真实模型质量、tokenizer 精度或价格/成本收益；改名后完成了构建、类型检查、全量测试和隔离宿主加载，但还没有重跑全部浏览器验收。完整逐项状态见 [migration-closure.md](docs/verification/migration-closure.md)，本次旧仓补齐的门禁与未验证边界见 [worktree-repair-2026-12-30.md](docs/verification/worktree-repair-2026-12-30.md)。

## 能做什么

### 统一管线与共享 Store

- `ContextItem / ContextProposal / ContextStrategy / ContextBudget / ContextTrace` 契约，策略只提交 proposal，`context-core` 负责校验、预算/配额、single-writer、commit 和 trace。
- pre-step 注入由 `context-core` 统一排序、去重和计量；`injectionQuotas` 按来源类别分配配额。
- `context_retrieve` 与 `context_search` 从共享 Store 取回原文或按条件检索；读操作按会话隔离，跨会话条目返回 `forbidden` 或不出现在搜索结果中。
- 共享 Store 支持内存和文件实现；压缩产物、记忆证据和可恢复原文以稳定 id 关联。

### 压缩

- 13 个内置压缩算法：`window-digest`、`user-constraint-first`、`failure-first-extractive`、`tool-output-compact`、`observation-masking`、`goal-and-recent-decisions`、`goal-failure-constraint`（默认 GFC）、`model-summary`、`structured-handoff`（已弃用，替代为 `hierarchical-summary`）、`recoverable-cascade`、`self-governing-context`、`self-governing-context-model`、`hierarchical-summary`。
- 自动压缩在 `agent/pre-step` 按 usage 压力、触发比例、冷却和净省门槛执行 surface 原位替换；区间保留 system/developer 头和按窗口比例计算的 token 尾部，允许在一个长用户轮内压缩较早消息。发起该步的 agent scope 提供宿主 compaction 时，压力达到 `yieldRatio` 交给原生 compaction，并在新 native checkpoint 后清空旧的 HS 摘要树；默认 DSH Web 组合禁用 `compaction-basic`，因此那里只走 token 尾部压缩、不带宿主交接兜底。增长闸、硬顶、最小步数、每算法 `autoTrigger` 与自动状态已作为 opt-in 能力提供，默认不启用；`context_compress_now` 可手动触发。
- `recoverable-cascade` 等算法把原文写入 bookmark；`context_restore` 按 seq 或 bookmark id 取回原文，兼容 bookmark store 和共享 Store 两条路径。
- 分层摘要维护 per-session 摘要树；摘要生成通过 core 的 `compression:digest` 策略执行，模型不可用时回退到确定性结果。

### 记忆

- 10 个内置算法：3 个提取器（`ruled-extractor`、`user-constraint-extractive` 默认、`user-model-evidence-extraction`）和 7 个召回器（`lexical-recall`、`rule-recency-recall`、`evidence-consensus-recall`、`hybrid-recall` 默认、`intent-aware-recall`、`tiered-verified-recall`、`graph-anchored-recall`）。
- claim 以当前会话 cwd 推导的 `w:<canonical path>` 隔离；自动提取、召回与全部管理工具都带 scope 并检查可见性，`*` 只作为显式全局记录，兼容 `u:` 用户范围与 `w:` 祖先路径。
- 自动提取恢复 10 轮 / 100 步 / 5 次压缩的 OR 阈值与会话级持久化游标，只处理新事件，满 limit 时向更早批次回扫；默认策略可在设置页调整，写入经过 reconcile 和 single-writer/lease 约束。claim 持久化到 `<DSH_HOME>/context-engineering/memory/claims.json`。
- 召回结果在 pre-step 注入；`hybrid-recall` 可选消费 embedding / rerank 端口，支持 OpenAI 风格 HTTP adapter，失败时确定性回退。
- 生命周期支持受控 supersede / invalidate / adjudicate、时间有效期与 file-exists 前置条件；pinned 记忆走独立的 `memory:core` 注入和预算，不依赖 query 命中。`consolidate` 会按 scope + kind 聚类生成 candidate 结论，保留来源、support 与 `derived_from`，自动整合默认关闭。
- 工具：`memory_search`、`memory_mark`、`memory_pin`、`memory_supersede`、`memory_invalidate`、`memory_adjudicate`、`memory_consolidate`、`memory_extract_now`。当前 `remember` / `memory_mark` 等手动入口还没有纳入 core writer lease，详见下方“未完成”。

### Provider 中心

- 8 个内置 Provider：CodeGraph、CocoIndex Code、Serena、Sidegraph、Context Mode、Context7、DeepWiki、Context Engineering；随包携带 21 个技能，支持 MCP、skills 和直接注册工具（direct tools）。
- 按 `global` / `project` / `session` 作用域隔离，另有 `skills` 纯技能模式；首次模型步骤懒启动，空闲回收，失败重试；bootstrap 支持依赖检查、固定命令安装、取消、安装后 PATH 刷新和「总是自动安装」授权。project/session MCP 启动会传递项目 cwd、会话环境变量、启动/工具调用/关闭超时与重连配置。
- Context Mode 在 Windows/Linux x64 上检测到 `context-moon@0.1.0` 原生二进制（PATH 或 `CONTEXT_MOON_BIN`）时默认使用其直注册工具；未安装或平台不支持时回退上游 `context-mode@2.2.24` MCP。Provider 详情可手动切换实现，见 [0090](docs/design/0090-context-moon-default.md)。
- Provider 可声明 `tools.deny`，由服务与应用级 scope 合并后通过宿主 `tools.restrict` 生效。

### 工具输出

- `tools/post-execute` 拦截器管线：head / tail / head-tail 截断、非文本块保留、Context Mode `ctx_index` / `ctx_search` 外置、Context Mode 会话 hooks、`tools/result` 统计。
- `tools/pre-execute` 可拒绝整文件大读取（默认 16 KiB），提示改用 ranged read 或 `ctx_execute`。
- 可选 `contextStore`（默认关闭）：大输出写入共享 Store，替换为 `context_retrieve` 指针；旧截断和 Context Mode 继续作为兼容回退。

### UI 与 API

- 左侧边栏「上下文工程」：算法与 Provider 选择面；算法单选、Provider 多选，点选即自动保存；卡片下半区可打开详情；支持逐算法设置与恢复默认。
- 设置 →「上下文工程」：自动压缩、记忆召回、自动记忆提取与工具输出 Hook，压缩/记忆各自的模型角色（跟随默认或固定 provider/model、输出预算、温度）、自动提取阈值/批量设置、Provider/工具输出/Context Mode 配置，以及冲突插件处理。
- 会话顶部 `Context` tab：本会话用量、注入预算、压缩 runs、记忆状态、Provider 归属、工具输出统计、策略管线 trace；详情可跳只读独立页 `/context-engineering/detail`。

主要读写接口：

```text
GET  /context-engineering/api
GET  /context-engineering/api/overview
GET  /context-engineering/api/session?sessionId=
POST /context-engineering/api/settings
POST /context-engineering/api/config
POST /context-engineering/api/algorithm-setting
POST /context-engineering/api/providers/toggle
POST /context-engineering/api/providers/direct
POST /context-engineering/api/providers/implementation
POST /context-engineering/api/providers/bootstrap/{retry,cancel,install,consent}
POST /context-engineering/api/memory-adapters/test
POST /context-engineering/api/conflicts/disable
```

写接口通过宿主 `configEditor` / `pluginManager` 持久化；路由和字段的完整说明见 [bundle README](packages/context-engineering/README.md) 与 [bundle 源码](packages/context-engineering/src/index.ts)。

## 安装

> `@morning-start/dsh-context-engineering@0.1.0` 已发布到 npm，可在 DSH 中按包名安装。下面的本地目录安装流程仍适用于开发和离线环境。内部的实现包和四个域 SDK 仍是 `private`，不要拆发；`context-sdk` 的公开契约通过 bundle 的 `./sdk` 出口提供。

1. 在仓库根目录构建：

   ```powershell
   pnpm install
   pnpm build
   ```

2. 在 DSH 中打开 **Plugins → Add plugin**，选择本仓库的 bundle 目录：

   ```text
   E:\Workplace\extension\dsh\dsh-context-suite\packages\context-engineering
   ```

   也可以在当前会话里让 agent 使用插件管理工具安装这个目录。

3. 确认 6 个 Host row 都已加载：`dsh-context-core`、`dsh-context-compression`、`dsh-context-memory`、`dsh-context-provider`、`dsh-context-tool-output`、`dsh-context-engineering`。

4. 安装后检查冲突。旧 `dsh-context-forge` 和 `@morning-start/dsh-context-enhance` 会触发冲突提示；在 **设置 →「上下文工程」→ 冲突处理** 中禁用它们，不要同时启用多套压缩/记忆写入方。

数据写入 `<DSH_HOME>/context-engineering/`。旧 `<DSH_HOME>/context-suite/` 目录不会自动搬家；如需保留旧数据，手动合并或在新的 bundle 下重新生成。

## 使用

### 1. 先做选择

打开左侧「上下文工程」，选择压缩、记忆召回、记忆提取算法和需要的 Provider。选中即自动保存；卡片下方的「点开查看详情」可查看简介、生命周期、逐算法参数和 Provider 状态。推荐标签可以同时出现在多个适用算法上，默认组合是：

- 压缩：`goal-failure-constraint`
- 记忆召回：`hybrid-recall`
- 记忆提取：`user-constraint-extractive`

Provider 卡片显示分组与侧重点标签；设置导航与左侧边栏共用本项目插件图标。推荐多条、默认标记、工具标签与图标的约定见 [0079](docs/design/0079-multiple-recommendations-tool-tags-icon.md)。

### 2. 在设置页调参数

进入 **设置 →「上下文工程」**。大多数参数都在这里：自动压缩的触发/目标（目标只是算法提示）、最近上下文保留比例、宿主压缩交接阈值和冷却、opt-in 的增长闸/硬顶/最小步数、记忆 scope/条数/预算、工具输出截断模式、Context Mode 阈值、Provider 空闲回收，以及 embedding/rerank HTTP adapter 的 URL、模型、`apiKeyEnv` 和连接测试。

HTTP adapter 也支持环境变量，例如 `DSH_CONTEXT_EMBEDDING_URL`、`DSH_CONTEXT_EMBEDDING_MODEL`、`DSH_CONTEXT_EMBEDDING_API_KEY`，以及对应的 `DSH_CONTEXT_RERANK_*`；API key 不应写进仓库。

### 3. 在会话里观察

打开会话顶部的 `Context` tab。可以看到本会话的注入预算、压缩运行、自动状态计数、claim 数量与最近召回/提取、Provider 归属、工具输出统计和最近策略 trace。空会话不会显示这个 tab。

### 4. 模型可调用的工具

| 工具 | 作用 |
| --- | --- |
| `context_compress_now` | 立即尝试压缩当前会话；忽略自动触发的比例/冷却，但仍走所选算法、校验与净省检查 |
| `context_restore` | 按 bookmark 恢复原文；支持 `seq` 或 bookmark id |
| `context_retrieve` | 按 id 从共享 Store 取回上下文项，读取操作按会话隔离 |
| `context_search` | 按查询、source、kind、id 前缀检索共享 Store（当前会话范围） |
| `memory_search` | 搜索记忆 claim |
| `memory_mark` | 修改 claim 状态 |
| `memory_extract_now` | 立即从当前会话的用户消息提取并写入 claim |

这些工具由插件注册；在已有会话中没有看到时，新开一个会话。

## 架构

实现分三层，仍只发行一个包：

- **核心层**：`context-core`、`context-compression`、`context-memory`、`context-provider`、`context-tool-output`、`context-store`、SDK。只处理协议、算法、引擎、状态和领域服务，不 import DSH 或适配层，也不登记 DSH hook/tool。
- **DSH 适配层**：`packages/context-dsh-adapter`。持有 plugin context、pre-step/session events 解码、host model/token-meter、DSH tools、压缩 session 重写、记忆事件、Provider driver/builtins 和工具输出 hook/Context Mode。包内 `./dsh` 给第三方插件复用；`./core` 等 5 个 feature row 也由它提供。
- **DSH 插件层**：`packages/context-engineering`。本项目的根 row、6-row 编排、API/read model、UI 和冲突检测；消费适配层与核心库。

```text
               模型请求
                  ▲
                  │ 注入 / 上下文
        ┌─────────┴──────────┐
        │     context-core   │  pre-step 阶段、预算/配额、writer、trace
        └────┬──────┬────┬───┘
             │      │    │
    compression  memory  tool-output     ← DSH adapter / 策略与生命周期
             │      │    │
        ┌────┴──────┴────┴───┐
        │   context-store    │  ContextItem 原文与派生内容
        └────────────────────┘
```

- **策略不直接写 session**：压缩/记忆策略提交 `ContextProposal`；core 做校验、预算裁决、writer 和 commit，失败保留原文/回退并记录 trace。
- **一个会话一个写入方**：compression 与 memory 各有 writer；实现使用 core 的 writer registry 和执行期 lease，冲突快速失败，异常释放。
- **Provider 是控制面**：只负责外部 MCP / skills 的生命周期、授权和作用域，不写 digest 或 claim。
- **工具输出与历史压缩分层**：工具输出在 `tools/post-execute` 按结果处理，可外置为 Store/指针；历史压缩在 pre-step 按会话窗口处理，两者不争用同一个 writer。

### 包

| 包 | 角色 |
| --- | --- |
| `packages/context-engineering` | 本项目的 DSH 插件与唯一安装入口 bundle：6 个 Host row、统一 API/read model、UI、冲突检测 |
| `packages/context-dsh-adapter` | DSH 适配层：plugin context、host ports、5 个 feature row 的接线、DSH tools、Provider driver/builtins、工具输出 hook |
| `packages/context-core` | 宿主无关核心：注入协议、预算/配额、single-writer、pre-step 阶段管线、策略执行与 trace |
| `packages/context-store` | 共享 ContextItem Store（内存、文件） |
| `packages/context-compression` | 宿主无关压缩核心：算法注册表/引擎、策略、bookmarks、状态；DSH session 重写在适配层 |
| `packages/context-memory` | 宿主无关记忆核心：claim store、提取/召回、reconcile、TVR、HTTP embedding/rerank adapter；DSH 事件/工具在适配层 |
| `packages/context-provider` | 宿主无关 Provider 控制面：注册表、懒生命周期、bootstrap、direct runtime、工具可见性端口；DSH driver/builtins 在适配层 |
| `packages/context-tool-output` | 宿主无关工具输出核心：拦截管线、截断、contextStore 策略；DSH hook/Context Mode 在适配层 |
| `packages/context-strategy-loader`、`packages/context-strategy-example` | 社区策略包加载器与示例包 |
| `sdk/context-sdk` | 公开的 ContextItem / Proposal / Strategy / Budget / Store 契约 |
| `sdk/*-sdk` | 压缩、记忆、Provider、工具输出四个域 SDK（特化门面） |

依赖方向是核心层 → 适配层 → 插件层；bundle 只做安装和界面编排，不实现具体算法。SDK 不依赖 DSH 宿主或引擎；完整边界见 [0003](docs/design/0003-sdk-boundaries.md) 与 [0077](docs/design/0077-three-layer-boundary.md)。

## 数据与配置

数据目录（默认值，取决于 `DSH_HOME`）：

| 路径 | 内容 |
| --- | --- |
| `<DSH_HOME>/context-engineering/memory/claims.json` | 记忆 claim |
| `<DSH_HOME>/context-engineering/compression/bookmarks.json` | 可恢复原文 bookmark |
| `<DSH_HOME>/context-engineering/compression/state.json` | 分层摘要/压缩状态 |
| `<DSH_HOME>/context-engineering/context-store/<sha256>.json` | 共享 Context Store 的条目 |

配置由 bundle 的 row config、设置页和宿主 profile patch 持久化；不要把 token、API key 或个人数据写进仓库文件。

## 开发

```powershell
pnpm install
pnpm build
pnpm test          # 会先构建，再运行各包 node --test
pnpm typecheck
pnpm check
```

当前基线：**315 tests pass / 0 fail**。

bundle 级检查（DSH agent 环境）：

```text
dsh_plugin_check packages/context-engineering
dsh_project_check packages/context-engineering
```

需要真实页面或宿主行为时，优先使用隔离沙盒；不要把测试用模型/数据写进用户当前 profile。涉及 `client.js` 的改动没有构建步骤，需 `node --check`、跑 bundle 测试，并在隔离宿主验证 1440/390 宽度、浅/深主题及控制台错误。

## 尚未完成

1. **完整请求预算（M3-REQUEST）**：目前只有最终保留的 pre-step 注入预算，还没有统一覆盖 history/tool/memory/RAG 的请求级预算、真实 tokenizer/usage 口径和统一裁决规则。
2. **手动记忆写入语义（M4-WRITER）**：`remember` / `memory_mark` 还没有纳入 core writer；并发时的拒绝/排队/事务策略需要单独规格。
3. **M5 运行面/后端**：对外 MCP server/CLI/proxy、Headroom、向量库、RAG 等新运行面或后端尚未选定首期场景；现有 Context Mode 与 HTTP embedding/rerank 是兼容 adapter。
4. **M6 未来能力**：**价格/货币成本换算暂时列为后续实现**；当前只针对 token 计量（预算、trace、压缩/截断的 token 变化；没有真实 tokenizer 时标注 `estimated`），不做价格表、货币换算或成本收益展示。稳定前缀、评测和反馈闭环仍未定义。
5. **CI 发布尚未实跑**：初版 `0.1.0` 是本地首次发布（无 provenance），Trusted Publisher 已配置，仓库已有 tag 驱动的 `.github/workflows/release.yml`；后续通过 tag 由 CI 用 OIDC 发布，这条路径还没有实际跑过。
6. **端到端验证边界**：Provider 直接工具、真实 Agent scope restrict/scoped skills、direct runtime 在线重启等仍缺真实 Agent E2E；改名后未重跑完整浏览器验收。

## 文档

- [框架目标、契约与迁移计划（0056）](docs/design/0056-context-engineering-framework.md)
- [架构基线（0001）](docs/design/0001-architecture.md)
- [SDK 边界（0003）](docs/design/0003-sdk-boundaries.md)
- [更名到 dsh-context-engineering（0075）](docs/design/0075-rename-to-dsh-context-engineering.md)
- [三层边界：核心 / DSH 适配 / DSH 插件（0077）](docs/design/0077-three-layer-boundary.md)
- [迁移验收收口](docs/verification/migration-closure.md) / [逐项 JSON](docs/verification/migration-closure.json)
- [迁移过程记录](docs/migration-status.md)
- [bundle 开发与接口说明](packages/context-engineering/README.md)
