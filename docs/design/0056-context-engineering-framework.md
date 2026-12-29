# 0056 · 上下文工程框架：目标架构与迁移计划

- 日期：2026-12-28
- 状态：已接受（方向）；契约细节与验收在 M1 冻结
- 触发：当前插件已覆盖压缩、记忆、Provider、工具输出，但仍按功能类别拆成多套 SDK 和写入路径；目标是把套件升级为一个**完整的上下文工程框架**：核心提供服务，内置一批算法策略，社区好用的策略能方便接入，重量级能力只做集成。
- 结论：保留现有算法、Provider、UI 和测试资产，不重写；把 `context-core` 提升为宿主无关的框架核心，DSH 插件降为 adapter，新增公开 `context-sdk`、共享 Store、统一预算和社区策略包机制。Headroom 不作为目标形态，只作为可选 backend。
- 关系：本文修订 [0001-architecture.md](0001-architecture.md) 的目标范围/非目标，以及 [0003-sdk-boundaries.md](0003-sdk-boundaries.md) 的 SDK 边界。与本文冲突处，以本文为准。

## 1. 目标

框架要提供一套稳定的上下文服务，而不是把“所有上下文工程功能”塞进一个插件：

```text
模型调用前的上下文
  收集 → 规范化 → 计量 → 去重/选择 → 压缩/召回 → 预算裁决 → 渲染
  原文、压缩产物、证据、指针进入共享 Store
```

目标形态：

```text
context-sdk                公开契约：ContextItem / Proposal / Strategy / Backend
context-core               框架核心：pipeline、预算、注册表、single-writer、trace、回退
context-store              共享上下文存储、原文/派生内容、检索
context-compression        压缩策略与实现
context-memory             claim memory + 证据层
context-tool-output        工具输出策略与实现
context-runtime            运行面：DSH hooks、MCP server、CLI、proxy adapter
context-engineering              当前 DSH adapter、UI、bundle
```

`context-runtime` 不在第一里程碑实现；先让核心与 DSH adapter 解耦。MCP server、CLI、proxy 是后续运行面，不是 `context-core` 的前置依赖。

### 能力边界

| 层级 | 内容 | 处理方式 |
|---|---|---|
| 框架核心 | ContextItem、预算、Store、检索、策略调度、single-writer、trace、回退 | 原生实现 |
| 内置策略 | 压缩、记忆提取/召回、工具输出、排序、路由、预算策略 | 原生实现，但走社区同一契约 |
| 可选后端 | embedding、rerank、SQLite/向量库、持久记忆、Headroom、Context Mode | adapter 接入 |
| 重量级设施 | RAG 管线、文档服务、可观测性平台、模型网关/proxy | 只接入，不内建 |
| 不在范围 | agent 规划、工具执行、工作流编排、模型训练 | 不进入框架核心 |

“几乎所有”指**上下文工程的来源、操作、存储、运行形态有扩展点**，不指内置所有实现。没有 MCP/HTTP/CLI/SDK 接口的闭源系统无法真正接入，只能做外层包装。

## 2. 现状基线（2026-12-28）

### 已具备

- 压缩 13 个算法，记忆 10 个提取/召回算法，Provider 生命周期与 7 个内置 Provider；
- 压缩/记忆/Provider/工具输出四类 SDK，均有注册表、参数 schema、生命周期和单测；
- `contextCore` 的 pre-step phase、注入合并、注入预算、writer 仲裁、冲突检测；
- 工具输出 hook、Context Mode 外置、可恢复 bookmark、分层摘要、会话 Context tab；
- DSH 内的设置页、算法选择页、Provider 详情页和动态算法列表。

### 关键缺口

| 缺口 | 当前证据 |
|---|---|
| 没有统一上下文模型 | `context-core` 只有 phase/injection；压缩是 messages→digest，记忆是 Claim，工具输出是 text→text |
| 没有全局预算 | 核心只有 `injectionBudgetTokens`；压缩按 usage 触发；工具输出按字节截断 |
| 没有共享 Store | claims、bookmarks、compression state 各自 JSON 持久化；工具输出没有 bundle 级原文存储 |
| 策略不可组合 | 四类生命周期各自运行，缺少统一的 `plan → core commit` 模型 |
| 社区接入未成形 | 四个 SDK 全为 `private`；内置算法静态注册；没有策略包 manifest/loader/示例/conformance |
| 运行面单一 | 只有 DSH 插件；MCP 目前只是 client，不是 server；没有 CLI/proxy |
| 记忆没有证据层 | TVR 依赖 live session 原文；压缩后的原文不可用，只能标“需要核对原文” |
| 观测不统一 | 有局部统计和 runs，没有跨策略 trace、评测和缓存策略 |

## 3. 核心设计

### 3.1 核心拥有状态，策略只提交建议

这是整个框架的安全边界：

```text
策略.plan(context, ports) -> ContextProposal
core: 校验 → 预算裁决 → single-writer → commit → trace
```

策略不能直接写 session、不能绕过预算、不能互相覆盖。社区策略即使有 bug，也只能让本次 proposal 失败并被回退。

### 3.2 v0 契约

实现前只有字段名需要冻结；以下是最小集合，最终以 TypeScript 类型和校验器为准。

```ts
interface ContextItem {
  id: string
  source: string              // history / tool / memory / rag / provider / file / system
  kind: string                // message / tool-output / claim / digest / pointer / ...
  content: string
  tokens: number
  priority: number
  scope: string
  provenance?: readonly string[]
  derivedFrom?: readonly string[]
  recoverable: boolean
  retention?: string
  metadata?: Readonly<Record<string, unknown>>
}

interface ContextProposal {
  ops: readonly (
    | { type: 'add'; item: ContextItem }
    | { type: 'replace'; itemId: string; item: ContextItem }
    | { type: 'remove'; itemId: string }
    | { type: 'reorder'; itemIds: readonly string[] }
    | { type: 'annotate'; itemId: string; metadata: Readonly<Record<string, unknown>> }
  )[]
  evidence?: Readonly<Record<string, unknown>>
}

interface ContextStrategy {
  id: string
  version: number
  stage: string               // compression / memory.extract / memory.recall / ranking / ...
  title: string
  deterministic: boolean
  usesModel: boolean
  settings?: SettingsSchema
  plan(input: ContextPlanInput, ports: ContextPorts): Promise<ContextProposal> | ContextProposal
}
```

配套端口：

- `ContextStore`：`put/get/read/search`；同时保存原文和派生内容，以稳定 id 引用；
- `ContextBudget`：请求总预算、来源配额、保留区、超预算策略；
- `ContextTrace`：每个 stage/strategy 的输入、输出、token、耗时、错误、是否回退；
- `ModelPort / TokenizerPort / EmbeddingPort / RerankPort / RetrieverPort`：由 runtime 注入，策略只依赖接口。

### 3.3 Store 与指针

- 所有模型可见的压缩产物、工具输出、记忆证据和 RAG chunk 都能以 `ContextItem` 进入 Store；
- 原文与原指针使用稳定 id 关联，模型看到的是内容或指针，不直接依赖 session 快照；
- `context_retrieve` 一类工具统一从 Store 取原文，不再为每个 backend 增加一套 `ctx_*` / `headroom_*`；
- 不可恢复的截断是显式策略，不是默认。默认应尽量保留原文并允许 retrieve。

### 3.4 预算与缓存

- 预算必须在**一次模型调用**的范围计算，而不是每个组件各自阈值；
- 至少区分 system/history/memory/tool/RAG 的额度与优先级；
- 保留稳定前缀，只有真正超预算时才改动历史前缀，避免反复重压破坏 prompt cache；
- 没有真实 tokenizer 时使用估算，但必须显式标记 `estimated`，不能伪装精确 usage。

## 4. 扩展模型

### 4.1 社区策略

社区包是普通 npm 包，导出策略定义或 `defineStrategy` 工厂：

```ts
export default defineStrategy({
  id: 'acme-json-compress',
  version: 1,
  stage: 'compression',
  deterministic: true,
  usesModel: false,
  plan(input, ports) {
    return { ops: [{ type: 'replace', itemId: input.item.id, item: compressed }] }
  },
})
```

框架负责发现、配置、排序、预算、回退、UI 展示和 trace。策略作者不需要知道 DSH、session 或 provider 的实现。

### 4.2 后端适配器

Store、embedding、rerank、向量库、记忆服务、模型、可观测性后端通过 Backend port 接入；提供生命周期、健康检查、超时、重试和权限声明。重量级服务可以用 MCP/HTTP/CLI 适配，不要求 TypeScript 实现。

### 4.3 传输适配器

DSH 是第一个 adapter；其他客户端通过 runtime 的 MCP server、CLI 或 proxy adapter 进入。**当前 Provider 的 MCP 是“挂载外部工具”，未来的 MCP server 是“对外提供框架服务”，两者不是同一方向。**

## 5. 迁移计划

### M0 · 记录与基线（已完成）

- 本文；更新 0001、0003 和 README 的当前方向；
- 明确：不重写现有算法，不做大爆炸迁移。

### M1 · 核心契约 + 工具输出垂直切片（已完成，2026-12-28）

实现记录见 [0057-m1-context-pipeline.md](0057-m1-context-pipeline.md)。M1 首次以 opt-in `contextStore` 运行，默认仍走旧截断/Context Mode；压缩摘要、记忆提取与召回后来已在 M4 迁入 core，当前范围与验收见 [migration-closure.md](../verification/migration-closure.md)。

范围：

- `ContextItem / ContextStore / ContextBudget / ContextProposal / ContextTrace` 的最小实现；
- 选工具输出作为第一条完整链路：工具结果 → Store → 压缩策略 → 模型看到文本/指针；
- 失败回退到现有截断；旧 hook 和旧配置继续工作。

验收：

- 工具输出原文可 retrieve；
- 有一个真实策略返回 proposal，核心完成预算裁决和 commit；
- 该链路有 trace；旧测试不回归；不引入第二个 writer。

### M2 · 公开 SDK 与社区策略包（M2a/M2b/M2c 已完成代码，2026-12-28）

M2a 已完成 `context-sdk` 可发布化、`context-strategy-loader`、示例策略包和 core 的 `strategyPackages` 接线，见 [0058-m2-strategy-loader.md](0058-m2-strategy-loader.md)。M2b 补了 `contextStore` 设置页、`details.strategies` 清单和 provider 的 `tools` inject，见 [0059-m2b-settings-and-provider.md](0059-m2b-settings-and-provider.md)。M2c 补了按策略保存 settings、设置页策略字段与 `strategyPackages` 配置入口，见 [0060-m2c-strategy-config.md](0060-m2c-strategy-config.md)。M2d 用 tarball 完成了 SDK 外部安装验证，见 [0061-m2d-external-install.md](0061-m2d-external-install.md)；M2 polish 修正示例策略顺序并验证 headless pointer 脱敏，见 [0062-m2-polish-strategy-order.md](0062-m2-polish-strategy-order.md)；真实 npm publish 当时因仓库没有 GitHub remote/Trusted Publisher 目标而暂停；GitHub remote 已于 2026-12-29 建立，Trusted Publisher 与发布打包决策仍待完成。

> 后续决定（2026-12-29）：发布只保留 `@morning-start/dsh-context-engineering` 一个包，内部模块通过 `./core` 等子路径导出；`context-sdk` 不再单独发布，公开契约走 bundle 的 `./sdk`。见 [0076-single-package-bundle.md](0076-single-package-bundle.md)。上面关于单独发布 SDK 的描述是历史计划。

范围：

- 新增并发布 `context-sdk`；现有四类 SDK 保留为特化门面；
- 策略包 manifest、发现/加载、配置 schema、失败隔离、示例包和 conformance；
- 首个社区策略示例，不改 core 即可出现在算法列表并保存配置。

验收：

- 安装一个外部策略包后，不修改 DSH bundle/core 即可启用；
- 策略不能直接写 session，失败自动回退；
- 新策略/新 backend 的成功接入不以“改核心”为前提。

**M1 + M2 是框架 v0 的最低门槛。**

### M3 · 共享检索与记忆证据（M3a–M3e 部分完成，2026-12-28）

M3a 已让核心提供统一 `put`，并把记忆消息证据、压缩 bookmark 原文镜像进共享 Store；TVR 召回在 live session 缺失时可按 claim support 从 Store 取证据，见 [0063-m3a-shared-evidence.md](0063-m3a-shared-evidence.md)。M3b 让 `context_restore` 在兼容 bookmark store 缺失时从共享 Store 恢复，并补了 memory phase 跨会话 TVR 测试，见 [0064-m3b-restore-fallback.md](0064-m3b-restore-fallback.md)。M3c 让 Store 支持列表/过滤，补 `ContextPipeline.search` 与 `context_search` 工具，见 [0065-m3c-unified-search.md](0065-m3c-unified-search.md)。M3d 增加 pre-step 预算账本并让 memory recall 按剩余预算裁剪，见 [0066-m3d-budget-ledger.md](0066-m3d-budget-ledger.md)。M3e 增加注入来源配额（`injectionQuotas`），merge 与账本都按来源类别裁决并记账，memory recall 改为按 memory 类别剩余预算裁剪，见 [0067-m3e-injection-quotas.md](0067-m3e-injection-quotas.md)。0074 修正预算快照与最终保留注入的一致性（按最终注入记账），见 [0074-budget-snapshot-and-writer-lease.md](0074-budget-snapshot-and-writer-lease.md)。压缩摘要、记忆提取/召回和 opt-in 工具输出 Store 路径后来已迁入 core（见 M4）；跨 history/tool/RAG 的完整请求预算仍未统一，最终注入预算与完整请求预算的边界见 [migration-closure.md](../verification/migration-closure.md)。

范围：

- 统一 retrieve 工具和检索接口；
- 压缩原文、工具输出、claim 证据都进入共享 Store；
- TVR 等记忆召回从 Store 取证据，跨会话不再只依赖 live session；
- 跨 history/tool/memory/RAG 的统一预算。

### M4 · 迁移现有策略与兼容旧数据（M4a–M4d 已完成，2026-12-28）

M4a 把 session 压缩的摘要生成迁入 core 的 `compression` stage 策略（`compression:digest`）；surface replacement、bookmarks、覆盖率与净省门槛仍由 DSH adapter 执行，见 [0068-m4a-compression-strategy.md](0068-m4a-compression-strategy.md)。M4b 把记忆提取迁入 core 的 `memory-extract` stage 策略（`memory:extract`）；claim store、reconcile、证据镜像与召回仍走原路径，见 [0069-m4b-memory-extract-strategy.md](0069-m4b-memory-extract-strategy.md)。M4c 把记忆召回迁入 core 的 `memory-recall` stage 策略（`memory:recall-hits`）；注入渲染、TVR 证据与 reconcile 写入仍走原路径，见 [0070-m4c-memory-recall-strategy.md](0070-m4c-memory-recall-strategy.md)。M4d 让 `ingest`/`ingestUnique` 在提取 + reconcile 写入期间占用 core 的 `memory` writer，冲突时返回 `writer-conflict`，见 [0071-m4d-memory-writer.md](0071-m4d-memory-writer.md)。0074 为 writer 增加执行期 lease（同 owner 并发执行串行化、全局与会话 claim 冲突规则），见 [0074-budget-snapshot-and-writer-lease.md](0074-budget-snapshot-and-writer-lease.md)。工具输出的 opt-in `contextStore` 已进入 core `tool-output` stage 并返回 replace proposal，旧截断/Context Mode 继续作为兼容回退，不能记为“工具输出完全未迁移”。隔离宿主三链路、兼容路径与页面验收见 [migration-closure.md](../verification/migration-closure.md)；writer 仅证实 ingest/compression attempt，手动写入入口及其语义仍待独立规格。

范围：

- 压缩、记忆、工具输出逐步改用 core 的 pipeline 和 proposal；
- 旧算法可保留为策略实现；旧 bookmarks/claims/state 继续可读；
- 压缩/记忆不再是“自己拥有写入权”的特殊模块。

验收：

- 现有算法全量回归；
- 旧数据不迁移也不丢失；新 Store 采用附加写入；
- 同一会话仍只有一个 writer。

### M5 · 运行面与重量级适配器

M5 首期运行面/后端尚未选定。现有 Context Mode 与 HTTP embedding/rerank 接入保留为兼容 adapter，不作为新 M5 能力的完成证据；新对外运行面或后端需独立场景、scope/认证、生命周期和失败隔离验收。

范围：

- DSH adapter 之外的 MCP server、CLI；必要时 proxy adapter；
- Headroom、Context Mode、向量库、embedding/rerank、RAG、外部记忆等服务通过 adapter 接入；
- Headroom 优先作为工具输出/结构化内容压缩后端验证，而不是先迁 Persistent Memory。

### M6 · 观测、缓存与反馈（M6a、M6b 部分完成，2026-12-28）

M6a 增加 `core.lastBudget(sessionId)`，并在 bundle 的 overview/session read model 中暴露 `budgetConfig`、最近策略 trace 摘要与会话预算快照，见 [0072-m6a-observability.md](0072-m6a-observability.md)。M6b 在会话 `Context` tab 增加 `budget` 与 `pipeline` 两张卡（zh/en 文案），见 [0073-m6b-ui-observability.md](0073-m6b-ui-observability.md)；2026-12-29 已在隔离宿主通过真实浏览器 1440/390×浅/深、会话切换/空态与全局 trace 标示验收，见 [migration-closure.md](../verification/migration-closure.md)。token 节省、稳定前缀与反馈闭环仍未实现或定义。**2026-12-29 范围调整：当前只针对 token 计量、预算与 trace；价格/货币成本暂时标为后续实现，不引入价格表、货币换算或成本收益 UI。**

范围：

- 统一 trace、token 节省/计量、检索命中与压缩失败；价格/货币成本统计留待后续；
- prompt cache 友好的稳定前缀策略；
- 评测集和反馈闭环；后续再接 learn/自适应策略。

## 6. 兼容性与不做的事

- 保留现有包、算法 id、用户设置和 DSH 内入口；
- 旧压缩 digest、bookmarks、claims、Context Mode 索引继续可读；
- 新 Store 先附加，不做破坏性数据迁移；
- 不在 M1/M2 期间推翻 UI；框架能力先由 service 驱动，UI 逐步换成动态 schema；
- 不把 Headroom 的完整实现复制进 core；它是可选 backend；
- 不把 agent 规划、工具执行、工作流、模型训练纳入框架；
- 不在未验证前同时迁移所有策略和所有运行面。

## 7. 待决问题

以下问题不阻塞 M1/M2，但应在进入 M3/M5 前定案：

1. 进程边界：核心常驻 DSH 进程，还是独立 runtime 进程？
2. v0 Store 形态：文件内容寻址 + JSON 索引，还是直接 SQLite？向量索引何时作为 adapter？
3. 社区包加载：由 runtime 的 loader 负责，还是 DSH plugin manager 负责？权限和供应链边界在哪？
4. token 计量：宿主真实 usage、tokenizer 端口和估算的回退优先级；
5. 完整请求覆盖：DSH hooks 能覆盖的范围之外，proxy/model gateway 是否作为独立 adapter；
6. scope 映射：DSH 的 session/agent/project 如何映射到框架 scope 和未来的 user/turn 层级；
7. 首个 Headroom 接入目标：先工具输出/JSON，还是先 history/持久记忆。

## 8. 与既有文档的关系

- [0001-architecture.md](0001-architecture.md)：原目标/非目标中与本文冲突的部分按本文执行；DSH 仍是当前发行 adapter。
- [0003-sdk-boundaries.md](0003-sdk-boundaries.md)：原“不新建 context-sdk / runtime-sdk”的边界由本文修订；新增公开 `context-sdk`，四个域 SDK 保留并作为特化门面。
- [README.md](../../README.md)：记录当前插件与框架目标的差异，不再把“Provider / tool-output 待接”当作当前状态。
