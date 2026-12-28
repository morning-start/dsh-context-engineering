# dsh-context-suite

DeepSeek Harness（DSH）的上下文工程套件。

目标形态：**一个上下文工程框架：宿主无关的核心服务、可插拔策略/后端、一个可安装的 DSH adapter；当前仓库的 DSH bundle 是第一个发行入口。**

当前阶段（2026-12-28）：**M1、M2a、M2b、M2c 已完成；M2d 外部安装已验证，真实 npm 发布阻塞；M3a–M3e 已完成，M3 仍剩跨 history/tool/RAG 的预算统一**——6 个 row 已接线；新增 `context-sdk` / `context-store`，工具输出可通过 opt-in `contextStore` 配置进入 Store → 策略 → Proposal → 预算/commit 链路，并可用 `context_retrieve` 取回原文；M2a 新增可发布 `context-sdk`、策略包加载器、示例策略包与 `strategyPackages` 配置；M2b 增加设置页 `contextStore` 控件、`details.strategies` 清单，并修复 provider 的 `tools` inject；M2c 增加按策略 settings、设置页策略字段与 `strategyPackages` 配置入口；M2d 用 tarball 安装 SDK 并跑通仓库外策略包，npm 发布因没有 GitHub remote/Trusted Publisher 目标而暂停；M3a 让记忆消息证据与压缩 bookmark 原文进入共享 Store，TVR 可在 live session 缺失时按 support episode/seq 取证据；M3b 让 `context_restore` 在 bookmark store 缺失时从共享 Store 恢复；M3c 增加统一 `ContextPipeline.search` 与 `context_search` 工具；M3d 增加 pre-step 预算账本，memory recall 按剩余预算裁剪；M3e 增加注入来源配额 `injectionQuotas`，merge/账本按来源类别裁决并记账。框架目标与后续计划见 [0056](docs/design/0056-context-engineering-framework.md)，M1 记录见 [0057](docs/design/0057-m1-context-pipeline.md)，M2a 记录见 [0058](docs/design/0058-m2-strategy-loader.md)，M2b 记录见 [0059](docs/design/0059-m2b-settings-and-provider.md)，M2c 记录见 [0060](docs/design/0060-m2c-strategy-config.md)，M2d 记录见 [0061](docs/design/0061-m2d-external-install.md)，M3a 记录见 [0063](docs/design/0063-m3a-shared-evidence.md)，M3b 记录见 [0064](docs/design/0064-m3b-restore-fallback.md)，M3c 记录见 [0065](docs/design/0065-m3c-unified-search.md)，M3d 记录见 [0066](docs/design/0066-m3d-budget-ledger.md)，M3e 记录见 [0067](docs/design/0067-m3e-injection-quotas.md)。

## 设计原则

- 对外只有一个安装入口：`dsh-context-suite` bundle；
- bundle 内部按 row 拆成 context-core、压缩、记忆、Provider、工具输出等小插件；
- 框架核心与 DSH 解耦；DSH bundle 是第一个 adapter，不是框架本体；
- 插件壳、UI、配置、生命周期和 SDK 用 TypeScript；
- 压缩/记忆/Provider/工具输出保留域 SDK；社区统一通过公开 `context-sdk` 扩展，域 SDK 作为特化门面；
- 未来高性能内核只替换纯计算层，不改变插件/SDK 契约；
- 保留 single-writer、`context-enhance` / `context-forge` 的职责边界。

## 包与状态

| 包 | 路径 | 角色 | v0 状态 |
|---|---|---|---|
| `@morning-start/dsh-context-suite` | `packages/context-suite` | 唯一安装入口 bundle（6 个 Host row）+ `contextSuite` 状态/冲突检测 | 已接线；左侧边栏选算法/工具、设置页只放配置、会话 `Context` View tab 只看运行详情；统一快照 + `/overview`、`/session`、`/providers/toggle` 白名单写接口 |
| `@morning-start/dsh-context-core` | `packages/context-core` | 注入协议/仲裁、single-writer、冲突清单、统一 `agent/pre-step` 管线、Context Pipeline | 已实现并接线；含 Host model port（`llm` + `agentDefaultModel`）；M1 增加策略注册/校验/预算/commit/trace 与 `context_retrieve` |
| `@morning-start/dsh-context-store` | `packages/context-store` | 共享 ContextItem 原文/派生项 Store（内存、文件） | M1 新增；文件 Store 以 id 的 SHA-256 作为文件名 |
| `@morning-start/dsh-context-strategy-loader` | `packages/context-strategy-loader` | 社区策略包 manifest/加载/注册/失败隔离 | M2a 新增；显式 specifier 加载，不扫描 node_modules |
| `@morning-start/dsh-context-strategy-example` | `packages/context-strategy-example` | 社区策略包示例（tool-output 脱敏） | M2a 新增；独立包，不依赖 core |
| `@morning-start/dsh-context-compression` | `packages/context-compression` | 压缩算法注册表、压力策略、内置 `window-digest` / `user-constraint-first` / `failure-first-extractive` / `tool-output-compact` / `observation-masking` / `goal-and-recent-decisions` / `goal-failure-constraint` / `model-summary` / `structured-handoff` / `recoverable-cascade` / `self-governing-context` / `self-governing-context-model` / `hierarchical-summary`、引擎；可恢复 bookmark 的 `context_restore` 工具 | 已接线：`compression:auto` phase、`context_compress_now`、`context_restore`、surface replace；已做沙盒验证；新算法为样例迁移，单测覆盖 |
| `@morning-start/dsh-context-memory` | `packages/context-memory` | claim store（JSON 持久化）、提取/召回注册表、内置 `ruled-extractor` / `user-constraint-extractive` / `user-model-evidence-extraction` / `lexical-recall` / `rule-recency-recall` / `evidence-consensus-recall` / `hybrid-recall` / `intent-aware-recall` / `tiered-verified-recall` / `graph-anchored-recall`、召回注入 phase | 已接线：`agent/turn-stopping` 提取、`memory_search` / `memory_mark` / `memory_extract_now`；hybrid-recall v3 可消费可选 embedding / rerank 端口（默认 host 新增可配置 HTTP embedding/rerank adapter；设置页可填 URL/模型/apiKeyEnv/timeout 并提供 Test connection，也支持 DSH_CONTEXT_* env），并融合 claim 重要度与链接传播（无端口时确定性回退）；TVR 召回注入按 cite seq 取回 live session 原文证据，取不到时标「需要核对原文」；提取写入 ingest/ingestUnique 走 reconcileClaims 写侧对账（support 合并、相似更新失效旧 claim、related/supersedes links；阈值可在全局设置页配置）；写侧 importance 可由 remember / extractor draft / MEE 模型输出提供，reconcile UPDATE 继承旧 importance；已做沙盒验证；新算法为样例迁移，单测覆盖 |
| `@morning-start/dsh-context-provider` | `packages/context-provider` | Provider 注册表 + 懒启动/空闲回收生命周期 | 已接线：MCP via `mcpClientHost`、skills（SKILL.md 目录/已存在技能名）via `skills`、内置 manifest 清单（opt-in）、首个 enter 模型步骤懒启动、拒绝步骤不启动、定时回收；direct runtime 核心已迁（validate/override/node entry/python launch/probe；driver 可用 config.direct override command/args；内置 4 个 stdio provider 的 direct 描述；context-mode 实现可在 Provider 详情选择：默认 context-mode@2.2.24（MCP）；Windows x64 / Linux x64 可选 context-moon 0.1.0（原生二进制，直接注册 9 个 ctx_* 工具））；tools.deny 对 ready provider/实例合并应用 tools.restrict（按生命周期更新；session-scoped provider 现按 session 独立实例 + 唯一 serverName，agent/disposed 释放，cwd 变化时重建实例，skills 使用 agent-scoped registry；project/global shared provider 也按 agent scoped skills 注册/释放；project-scoped provider 按归一化 projectRoot 独立实例 + 唯一 serverName；新增 per-agent tools.restrict：经 @deepseek-ai/dsh-scope createScope 隐藏其他 session 的 MCP 工具，并按 agent cwd/projectRoot 隐藏其他 project 的 MCP 工具，同时应用自身 manifest tools.deny）；bootstrap 核心已迁（codegraph/serena/cocoindex-code/sidegraph 固定命令单飞、needs-install、gated 启动；Provider 详情显示 bootstrap 状态/log，支持失败态重试与运行中取消（setup/install）；bootstrap ready TTL（10m）与 CodeGraph sync 刷新；bootstrap 根解析到最近 .git / Serena project.yml；needs-install 提供固定命令一键安装按钮（codegraph/graphify/uv），安装成功后给当前进程 PATH 前插 ~/.local/bin 与 ~/.cargo/bin；可持久化「总是自动安装」consent 并在后续 pre-step 自动装）；Provider 详情页已提供直连运行时设置（auto/node/python、解释器、Node 入口，保存前 probe，保存前后停止活动实例、下次 pre-step 重启），catalog 暴露 direct/directOverride |
| `@morning-start/dsh-context-tool-output` | `packages/context-tool-output` | 工具输出拦截器管线 + 截断 + M1 Context Store 接入 | 已接线：`tools/post-execute` 钩子、截断 + 非文本块保留、Context Mode `ctx_index`/`ctx_search` 外置（可选）、Context Mode `tools/pre-execute` 整文件大读取拦截（readDenyBytes，默认 16 KiB，ranged/ctx_execute 建议）；Context Mode 会话 hooks：UserPromptSubmit prompt journal、SessionStart 首次 notice、compaction/end 后 SessionStart compact / ctx_resume fallback 并注入（hook runner 每次读取 provider 当前选择（context-mode 默认 / context-moon 可选））；`tools/result` observer 记录 results/errorResults（只读统计，不改结果）；运行时管线复用 tool-output SDK 契约；M1 新增 opt-in `contextStore`（默认关）：大输出入 Store 并替换为 `context_retrieve` 指针，旧截断/Context Mode 继续兜底 |
| `@morning-start/dsh-context-compression-sdk` | `sdk/compression-sdk` | 压缩算法契约（含 `lifecycle`）+ `defineCompressionAlgorithm` + 校验 | 已完成（`private`，暂不单独发版） |
| `@morning-start/dsh-context-sdk` | `sdk/context-sdk` | 统一 `ContextItem / Proposal / Budget / Trace / Store / Strategy` 契约 | M1 新增；M2a 改为可发布公开包；M2d 已用 tarball 做外部安装验证；npm publish 因无 GitHub remote/Trusted Publisher 暂停 |
| `@morning-start/dsh-context-memory-sdk` | `sdk/memory-sdk` | Claim / store 端口 / 提取器 / 召回器契约（含 `lifecycle`） | 已完成（`private`，暂不单独发版） |
| `@morning-start/dsh-context-provider-sdk` | `sdk/provider-sdk` | Provider manifest / scope×transport 规则 | 已完成（`private`，暂不单独发版） |
| `@morning-start/dsh-context-tool-output-sdk` | `sdk/tool-output-sdk` | 工具输出拦截器单结果契约 + 校验 + 失败隔离运行包装 | 已完成（`private`，暂不单独发版） |

详细决策见 [docs/design/0001-architecture.md](docs/design/0001-architecture.md)；框架目标、契约与迁移计划见 [docs/design/0056-context-engineering-framework.md](docs/design/0056-context-engineering-framework.md)；M1 实现记录见 [docs/design/0057-m1-context-pipeline.md](docs/design/0057-m1-context-pipeline.md)；M2a 实现记录见 [docs/design/0058-m2-strategy-loader.md](docs/design/0058-m2-strategy-loader.md)；M2b 实现记录见 [docs/design/0059-m2b-settings-and-provider.md](docs/design/0059-m2b-settings-and-provider.md)；M2c 实现记录见 [docs/design/0060-m2c-strategy-config.md](docs/design/0060-m2c-strategy-config.md)；SDK 边界见 [docs/design/0003-sdk-boundaries.md](docs/design/0003-sdk-boundaries.md)；三处 UI 管理设计见 [docs/design/0002-ui-management.md](docs/design/0002-ui-management.md)；UI 卡片化方向见 [docs/design/0004-ui-card-redesign-notes.md](docs/design/0004-ui-card-redesign-notes.md)；**最新 UI 职责划分（左侧选择 / 设置配置 / 会话运行详情）见 [docs/design/0005-ui-ia-role-split.md](docs/design/0005-ui-ia-role-split.md)**；视觉完成度见 [docs/design/0006-ui-visual-finish.md](docs/design/0006-ui-visual-finish.md)；**生命周期与推荐默认见 [docs/design/0007-algorithm-lifecycle.md](docs/design/0007-algorithm-lifecycle.md)**；样例迁移进度见 [docs/migration-status.md](docs/migration-status.md)。

## 框架方向（2026-12-28）

- 目标：核心提供服务、内置一批策略、社区按同一契约接入；重量级能力只做 adapter。
- 当前状态：M1 已完成“工具输出 → Store → 策略 → Proposal → 预算/commit → 文本/指针 → `context_retrieve`”切片；M2a 已完成公开 `context-sdk`、策略包加载器与示例包；M2b 已完成设置页 `contextStore` 控件、策略清单 API 和 Provider 注入修复；M2c 已完成按策略 settings、设置页策略字段和 `strategyPackages` 配置入口；M2d 已完成 tarball 外部安装验证，真实 npm 发布等待 GitHub remote/Trusted Publisher；M3a–M3e 已完成共享证据、恢复 fallback、统一检索、pre-step 预算账本和注入来源配额，M3 还剩 history/tool/RAG 的预算统一。
- 不是重写现有算法：压缩、记忆、Provider、工具输出和 UI 都作为迁移资产保留。

## 命令

```bash
pnpm install
pnpm build
pnpm test
pnpm check
pnpm typecheck
```

`pnpm test` 会先构建再跑各包的 `node --test`。bundle 级检查：

```text
dsh_plugin_check packages/context-suite
dsh_project_check packages/context-suite
```

## 沙盒校验（2026-12-26）

- `dsh_sandbox create suite-check --plugin packages/context-suite`（`link:` 安装）→ `start` 后 6 个 row 全部提供 service；`GET /context-suite/api` 返回 `ok: true`，`phases = compression:auto@10, memory:recall@20`。
- 用 `tmp/` 下的本地 mock OpenAI 服务 + 沙盒内 `sb-headless` profile 跑真实 headless 回合：首轮在 `agent/turn-stopping` 提取 claim 并写入 `<DSH_HOME>/context-suite/memory/claims.json`；新会话的 pre-step 把 claim 以 `[context-memory · recall]` 注入模型请求；`--session-id` 续跑后自动压缩把旧消息折成 `[context-compression · window-digest]` digest（下一次压缩会跳过已有 digest 做增量折叠）。
- tools/post-execute：mock 模型让 agent 调 `read` 读一个 443,889 字节 / 5000 行的文件；`context-tool-output` 把工具结果截到 40,060 字符（含 `tool output truncated: 14188 chars / 152 lines omitted` 标记），下一轮模型请求里看到的就是截断后的内容。
- Context Mode 外置：在沙盒配置里开启 `contextMode.enabled` 并把 `serverName` 指向本地探针 MCP 后，`read` 的 54,188 字节结果经 `mcp__probe__ctx_index` 索引，下一轮模型请求里的工具结果变成 300 字符指针（指向 `mcp__probe__ctx_search`，不再携带全文）。
- context-provider：在沙盒 headless profile 里补上 `mcp-manager` / `credentials` row 后，内联 `probe` provider 经 `mcpClientHost` 挂载本地 stdio MCP server；第 2 步模型请求的工具列表出现 `mcp__probe__echo`，agent 调用它并收到 `echo:provider-probe-ok`，随后 provider 正常 dispose。
- context-provider skills：在沙盒 patch 加一个 skills-only `probe-skill` provider 指向本地 `SKILL.md` 目录，headless 日志出现 `registered skill provider-probe-skill`，provider 状态为 `ready`，模型请求标记 `probeSkill=true`（系统提示/工具描述中出现了该技能名）。
- suite 设置页：浏览器打开沙盒「设置 → 上下文工程」，页面从 `/context-suite/api` 读到 5 个服务就绪、phase `compression:auto@10` / `memory:recall@20`、活动插件数量和生效配置；临时插入一个名为 `dsh-context-enhance` 的 dummy row 后，API 报出冲突且页面出现红色「检测到写入冲突」横幅（含 competing 插件与原因），移除后恢复无冲突。
- suite 设置写入：通过设置页/API 关闭再开启 `toolOutput.hook`，对应 profile patch 写入 `config.hook.enabled` 且 row 重载后状态正确；把 `memory.extract` 设为 `false` 后跨重启仍生效。行重载暴露了 memory/compression phase 未释放导致 duplicate phase 的缺陷，已改为 `service.dispose()` + `ctx.effect` 清理；随后再切回 `true` 时 memory 服务正常恢复。
- suite 冲突快捷操作：重新放入 dummy `dsh-context-enhance` 后调用 `POST /context-suite/api/conflicts/disable`，经宿主 `pluginManager.setPluginEnabled()` 返回 `applied`，冲突清零并在 profile patch 持久化 `disabled: true`；随后清理 dummy 与沙盒配置。
- suite 设置页（2026-12-26 修订后）：只放配置——4 个功能开关，压缩触发/目标比例/冷却，记忆默认范围/条数/优先级/预算，工具输出截断模式/字数/行数、Context Mode 替换阈值/错误预览、Provider 空闲回收，以及冲突处理；不再放算法选择/工具开关/健康卡/运行详情。保存走白名单 `/context-suite/api/config` 并由宿主 `configEditor.editRow()` 持久化。
- 会话 `Context` tab 的卡片详情提供「在新页面打开」，跳转只读独立详情页 `/context-suite/detail?view=session&capability=...`；overview 详情路由保留但不再从主界面链接。
- suite 左侧边栏（2026-12-27 逐算法设置后）：`上下文工程` 是算法与工具的选择面——23 张中文算法单选卡（中文标题/缩写、特性标签、等宽 id、`推荐` / `稳定` / `实验` / `弃用` 生命周期徽标，压缩 13 / 记忆召回 7 / 记忆提取 3）+ 7 个内置 Provider 多选卡（checkbox）。两类卡片统一样式：**上半部分是选择区**（算法单选 / Provider 多选），**下半部分是描述 + 「点开查看详情 ›」**；点详情在当前面板进入详情页（返回选择可回列表）。算法详情展示简介、生命周期、版本、标签，并按 SDK schema 提供「这个算法的设置」（number / boolean / string 字段、保存、恢复此算法默认值；按算法 id 落库），下方另设「相关配置（全局）」（压缩策略 / 召回策略 / 提取开关与默认范围）；Provider 详情展示范围、版本、运行方式、状态与 lastError，以及全局空闲回收（idleMs）；context-mode 详情可选择实现方式（默认 Context Mode 上游 MCP，Windows/Linux x64 可选 Context Moon 原生直注册工具）。active 算法按推荐→稳定→实验排序，弃用算法收进 `弃用（兼容）N 个` 折叠组（当前选中时自动展开）并给出替代/说明。未指定或「恢复默认设置」用推荐档：压缩 `goal-failure-constraint`（GFC）、记忆 `hybrid-recall`（HR）、提取 `user-constraint-extractive`（UCE）；旧显式配置不被改写。**选择任一算法即自动保存，没有单独的「保存选择」按钮**；「恢复默认设置」在页头右上角紧邻刷新；写入期间控件禁用，失败回滚并提示。设置页布尔项仍用 `role=switch`；内容根自带 `height:100%; overflow-y:auto` 滚动层。`/config` 写操作由选择/恢复/全局配置自动发起，逐算法参数走 `/algorithm-setting`（只存 override，值回默认时删除；reset 清空该算法 entry），Provider 开关走 `/providers/toggle`。沙盒 CDP 实测：生命周期计数 3 推荐 / 8 稳定 / 5 实验 / 7 弃用、23 个徽标、两处弃用折叠组、`保存选择` 按钮计数 0、23 个算法选择区 + 23 个详情入口 + 7 个 Provider checkbox + 7 个 Provider 详情入口；点选择区 `lexical-recall` 自动保存并回读 `recallerId="lexical-recall"`、不打开详情；GFC `maxQuoteChars` 200→180 保存回读 `algorithmSettingsById...`、恢复后 200 且 entry 消失；HR `evidenceWeight` 0.3→0.35→0.3；UCE 渲染 2 个 extractor 字段；值域非法/未知 field/kind 分别 400/404；SHS（structured-handoff）卡片与详情出现，per-alg 表单 4 number + 1 boolean，modelItems true→false 保存回读、reset 回 true；RC（recoverable-cascade）第 20 卡/详情出现，7 number，keepRecentToolEvents 2→1 保存回读、reset 回 2；headless 真实压缩后模型调用 context_restore，取回 2200 字符原文；SGC（self-governing-context）第 21 卡/详情出现，7 number + 3 boolean，keepRecentTurns 2→1 与 foldOldTurns true→false 保存回读、reset 恢复全部默认；SGCM（self-governing-context-model）第 22 卡/详情出现，8 number + 4 boolean，maxPlanObjects 24→12 与 useModelPlanner true→false 保存回读、reset 恢复默认；HS（hierarchical-summary）第 23 卡/详情出现（stable），5 number + 1 boolean，summaryChars 500→400 保存回读、reset 回 500；SHS 进入弃用组；HR v3 详情 10 number（embeddingWeight / minEmbeddingSimilarity / importanceWeight / linkWeight / hopWeight / maxHops），evidenceWeight 0.3→0.35 与 importanceWeight 0.2→0.3 保存回读、reset 恢复；Provider `context7` 顶部多选切换回读一致；明暗截图可读，`Runtime.exceptionThrown` 为空。视觉细节见 `docs/design/0006-ui-visual-finish.md`，生命周期见 `docs/design/0007-algorithm-lifecycle.md`，自动保存见 `docs/design/0008-auto-save-selection.md`，卡片分区与详情页见 `docs/design/0009-card-select-detail.md`，逐算法设置见 `docs/design/0010-per-algorithm-settings.md`，SHS 迁移见 `docs/design/0011-structured-handoff.md`，RC 与 `context_restore` 迁移见 `docs/design/0012-recoverable-cascade.md`，SGC 迁移见 `docs/design/0013-self-governing-context.md`，SGCM 迁移见 `docs/design/0014-self-governing-context-model.md`，HS 迁移见 `docs/design/0015-hierarchical-summary.md`，HR embedding/rerank 端口迁移见 `docs/design/0016-hybrid-embedding-rerank.md`，HR importance/链接传播迁移见 `docs/design/0017-hybrid-importance-links.md`，TVR 原文证据注入见 `docs/design/0018-tvr-evidence-injection.md`，写侧记忆对账见 `docs/design/0019-claim-reconcile.md`，Provider direct runtime 核心见 `docs/design/0020-provider-direct-runtime.md`，tools.deny 执行见 `docs/design/0021-provider-tools-deny.md`，Context Mode read deny 见 `docs/design/0022-context-mode-read-deny.md`，memory 写侧 importance 见 `docs/design/0023-write-side-importance.md`，Context Mode 会话 hooks 见 `docs/design/0024-context-mode-session-hooks.md`，Provider direct runtime 设置见 `docs/design/0025-provider-direct-settings.md`，Context Mode tools/result observer 见 `docs/design/0026-context-mode-result-observer.md`，HTTP embedding/rerank 适配器见 `docs/design/0027-host-http-embedding-rerank.md`，reconcile 阈值设置见 `docs/design/0028-reconcile-settings.md`，session provider 实例见 `docs/design/0029-session-provider-instances.md`，per-agent 工具可见性见 `docs/design/0030-provider-agent-tool-visibility.md`，project provider 实例见 `docs/design/0031-project-provider-instances.md`，project 工具可见性见 `docs/design/0032-project-agent-tool-visibility.md`，HTTP adapter 设置见 `docs/design/0033-http-adapter-settings.md`，project 路径归一化见 `docs/design/0034-project-root-normalization.md`，HTTP timeout 设置见 `docs/design/0035-http-adapter-timeouts.md`，HTTP adapter Test connection 见 `docs/design/0036-http-adapter-test-connection.md`，Provider bootstrap 核心见 `docs/design/0037-provider-bootstrap-core.md`，CocoIndex/Sidegraph bootstrap 见 `docs/design/0038-bootstrap-cocoindex-sidegraph.md`，bootstrap 状态/重试见 `docs/design/0039-bootstrap-status-retry.md`，bootstrap cancel 见 `docs/design/0040-bootstrap-cancel.md`，bootstrap refresh 见 `docs/design/0041-bootstrap-refresh.md`，bootstrap 根解析见 `docs/design/0042-bootstrap-project-roots.md`，session provider cwd 重建见 `docs/design/0043-session-provider-cwd-rebuild.md`，direct valid 保存验证见 `docs/design/0044-direct-valid-save-verification.md`，bootstrap install 见 `docs/design/0045-bootstrap-install.md`，session provider skills 见 `docs/design/0046-session-provider-skills.md`，bootstrap uv install 见 `docs/design/0047-bootstrap-uv-install.md`，bootstrap PATH 刷新见 `docs/design/0048-bootstrap-path-refresh.md`，bootstrap install consent 见 `docs/design/0049-bootstrap-install-consent.md`，install cancel 见 `docs/design/0050-bootstrap-install-cancel.md`，进程树 kill 见 `docs/design/0051-bootstrap-process-tree-kill.md`，direct runtime restart 见 `docs/design/0052-direct-runtime-restart.md`，shared provider scoped skills 见 `docs/design/0053-shared-provider-scoped-skills.md`，context-moon Provider 切换见 `docs/design/0054-context-moon-provider.md`，Provider 直接注册工具与 context-mode 实现选择见 `docs/design/0055-direct-tool-provider.md`。
- suite 会话 Context tab：非空会话头部出现第三个 `Context` tab（与「对话」「轨迹」并列）；点开后显示当前 sessionId、`window-digest`、记忆 Claim 3 / 算法 4 与 Provider/工具输出摘要；切换会话后 sessionId 与内容刷新，空白新会话不显示任何 View tabs。
- suite 会话数据源：core 记录每个 session 最近一次 pre-step 的真实 usage，memory 记录最近召回/提取，tool-output 记录按 agent/session 的处理统计；会话 tab 增加「最近召回 / 最近提取」行，390px 窄屏下无横向溢出（`scrollWidth = innerWidth = 390`）。
- suite Provider 归属：provider service 按 `startProvider` 的 sessionId 记录会话触达的 provider；会话快照在存在归属时只返回该会话的 provider 并标「会话范围」，否则回退全局列表并标「全局统计」。
- suite UI 状态与键盘：设置页、侧边栏面板、会话 `Context` tab 在注入失败请求后都显示「读取状态失败」和「重试」按钮，重试成功后恢复内容；注入延迟请求时按钮进入「刷新中…」。四个设置开关带 `aria-label`（如「自动压缩: 已启用」）和 `aria-checked`（`role=switch`），可聚焦；390px 下 `scrollWidth = innerWidth = 390`。
- 沙盒实测暴露并修复：memory / compression / tool-output 在插件 apply 时 `tools` 服务可能尚未激活，直接 `get('tools')` 会静默漏注册工具；改用 `ctx.inject(['tools'])` 等待后，模型请求的工具列表确认出现 `context_compress_now`、`memory_search`、`memory_mark`、`memory_extract_now`。
- 沙盒实测暴露并修复：注入的 `user/message` 与 digest 消息必须带 `id`，否则持久化的 session 在 `--session-id` 恢复时校验失败（`lacks an identified message`）。
- 需要真实模型能力时在沙盒里配一次 model；全局测试模型目前只有 refs、没有 `magpie` 私有记录，沙盒不会自动带上真实 key。

## 尚未完成（下一步）

1. **UI 继续验收**：选择面中文/蓝边视觉、深色截图与鼠标点击验收已完成；新版卡片的 390px 与真实键盘逐项回归仍待补；
2. **继续样例迁移**：forge 其余压缩/记忆算法，MEE 需要的助手/工具消息自动输入，lighten 的 provider/工具输出剩余管线；
3. **长会话与多模型验证**：当前沙盒数据面用本地 mock OpenAI 验证，真实模型下的长话行为与模型摘要/提取质量还没跑；
4. **发布前打包决策**：SDK 与内部实现包当前 `private`，不单独发版；bundle 发布需要决定依赖内联/打包策略。

## 发布

发布流程暂未配置；仓库当前没有 GitHub remote，也没有 `.github/workflows`，因此首次发布无法配置 Trusted Publisher。`@morning-start/dsh-context-sdk` 已通过 tarball 外部安装验证，但尚未 npm publish；内部实现包仍为 `private: true`。bundle 的对外发布还需要先确定如何携带内部的私有依赖。
