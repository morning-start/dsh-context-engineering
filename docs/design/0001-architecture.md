# 0001 · Context Engineering 架构基线

- 日期：2026-12-26
- 状态：已接受；目标范围与非目标已部分被 [0056](0056-context-engineering-framework.md) 修订
- 范围：`dsh-context-engineering` 仓库；替代“两个独立项目各自安装”的长期形态，但保留既有包名与边界。

## 决策

1. **一个代码库**：所有包放在一个 monorepo；不把实现塞进一个 `index.js`。
2. **一个安装入口**：对外发布一个 bundle `@morning-start/dsh-context-engineering`；内部通过多个 row 挂载小插件。
3. **多个 SDK**：按扩展者和生命周期拆：`compression-sdk`、`memory-sdk`、`provider-sdk`、`tool-output-sdk`；SDK 不依赖宿主、不依赖引擎、互不依赖。边界决策见 `0003-sdk-boundaries.md`。
4. **第一阶段只用 TypeScript**：插件壳、UI、配置、生命周期、SDK、算法编排全部用 TS；不引入 Rust / MoonBit 构建链。
5. **为多语言保留边界**：纯计算内核写成不依赖宿主的函数，输入输出可序列化；未来可在 `ContextKernel` 接口后替换实现。

## 目标包图

```text
packages/
  context-engineering/           # bundle patch + 统一设置/状态；一次安装
  context-core/            # 共享协议、预算、冲突检测、single-writer 仲裁
  context-compression/     # 压缩引擎 + 算法注册表
  context-memory/          # claim store / 提取 / 召回 / 注入
  context-provider/        # MCP / CLI / skills Provider 生命周期
  context-tool-output/     # 可选：工具层输出拦截
sdk/
  compression-sdk/
  memory-sdk/
  provider-sdk/
  tool-output-sdk/
```

依赖方向：

```text
context-core
  -> SDK contracts
  -> engines
  -> context-engineering bundle
```

SDK 不依赖 engine，也不互相硬依赖。

## 运行时边界

- `context-engineering`：唯一安装入口；统一配置、状态、健康检查和冲突检测；不承载具体压缩/Provider 实现。
- `context-compression` / `context-memory`：数据面，拥有 digest 与 claim store 的写入权。
- `context-provider`：控制面，负责外部 MCP / CLI / skills 的发现、启动、生命周期与授权；不写 claim store。
- `context-tool-output`：工具层可选能力；归控制面，不与历史压缩争用 writer。

## 冲突规则

- 同一个会话同一时刻只有一个自动压缩 writer 和一个 memory writer；
- bundle 启动时检测其他压缩/记忆插件（如 `dsh-headroom`、`dsh-active-compression`）并提示或禁用；
- 多个 row 的 `agent/pre-step` 注入必须由 `context-core` 统一排序、预算和去重。

## TS-only 的退出条件

只有满足以下条件才考虑多语言内核：

1. 代表性工作负载有可复现的 profile 和基准；
2. 热点是纯计算，不是 LLM 调用、事件循环或存储 I/O；
3. 目标内核在至少一个真实场景稳定达到约 2× 收益；
4. 跨平台构建、安装体积、崩溃/回退、调试成本可接受；
5. 接口保持不变，TS fallback 始终可用。

## 非目标

- 第一阶段不实现 Rust / MoonBit；
- 不把 Provider 生命周期搬进压缩/记忆引擎；
- 不引入第二个 claim store 或一般 memory provider；
- 不复制 Headroom 的 proxy / Persistent Memory；**0056 修订**：不复制其实现，但允许将其作为可选 backend/transport 接入；
- 不发布“每模块一个 SDK”。

## 后续修订（2026-12-28）

- [0056](0056-context-engineering-framework.md) 将目标从“DSH 上下文插件套件”扩展为“上下文工程框架 + DSH 适配器”：核心与 DSH 解耦，新增共享 Context Store、统一预算和公开 `context-sdk`。
- 本文的“一个安装入口”仍是当前发行形态；框架核心不再依赖 DSH，DSH bundle 是第一个 adapter，不是核心本体。
- 本文“不把 Provider 生命周期搬进压缩/记忆引擎”“不发布每模块一个 SDK”等边界继续有效；与 0056 冲突的范围以 0056 为准。
- `context-core`、压缩/记忆/Provider/工具输出的现有实现是迁移资产，不要求在架构调整时重写算法。

## v0 实现状态（2026-12-26）

- **压缩**：`context-compression` 注册 `compression:auto`（order 10）与 `context_compress_now`；通过 `contextCore` 的 phase 运行时拿 usage/session，按 surface 安全区间做 `surfaceOp: replace`。冷却状态当前仅在进程内。
- **记忆**：`context-memory` 注册 `memory:recall`（order 20），JSON 持久化 claim；`agent/turn-stopping` 自动提取并按 scope+文本去重；提供 `memory_search` / `memory_mark` / `memory_extract_now`。召回与 digest 注入的 user 消息必须带 `id`（持久化 session 校验要求）。memory-sdk 契约已补可选 `ClaimSupport.edgeId/nodeId`、`RecallRequest.graph`、`RecallHit.signals/intentSignals/verification`，供 graph-anchored、intent-aware 与 tiered-verified 召回复用；service 的 `RecallInput.graph` 原样透传。
- **工具输出**：`context-tool-output` 注册 `tools/post-execute`，对 `kind: 'accept'` 的文本结果跑拦截器管线（默认 40k 字符 / 2000 行截断），保留非文本块；`hook.enabled=false` 可关闭，`hook.excludeTools` 排除工具名；`contextMode.enabled` 时先用 `mcp__<serverName>__ctx_index` 外置大输出并以 `ctx_search` 指针替换，失败则回落到截断。memory / compression / tool-output 的工具注册都通过 `ctx.inject(['tools'])` 等待 tools 服务。
- **SDK 边界**：`tool-output-sdk` 只导出单结果 interceptor 的描述、校验与失败隔离运行包装；管线排序、截断、Context Mode、hook 注册仍由 `context-tool-output` 拥有。压缩、记忆、Provider 三个 SDK 不合并：它们的生命周期分别是每次窗口调用、围绕 claim store 的提取/召回、宿主管理的资源启动/回收。
- **Provider**：`context-provider` 通过宿主 `mcpClientHost.validate/mount` 挂载 MCP provider，并通过宿主 `skills.register()` 注册 manifest `skills` 指向的 SKILL.md 目录/文件（或校验已存在的技能名）；两部分随 provider 启动/停止一起清理；提供内置 manifest 清单（opt-in）、仅在 `agent/pre-step` 的 enter 决策懒启动（激活与 agent-created 不启动，被拒绝步骤不启动）与定时 `idleSweep`。
- **bundle**：`GET /context-engineering/api` 返回各 service 就绪情况、phase 列表、writer、活动插件、冲突与各行详情；活动插件由宿主 Loader 的 live entries 推导，`webServer` 不存在时不注册该路由。另注册 `exact` 路由 `/context-engineering/detail`（auth required）返回独立详情 HTML，页面按 `view=overview|session` 与 `capability` 读取现有 overview/session 接口。写接口为白名单：`POST /context-engineering/api/settings` 通过宿主 `configEditor.editRow()` 持久化 4 个开关（自动压缩/记忆召回/记忆提取/工具输出 Hook），`POST /context-engineering/api/config` 持久化范围校验过的数值与字符串配置（默认压缩算法、压缩策略、记忆默认范围/提取算法/召回算法/召回优先级、记忆召回、工具输出截断模式/字数/行数、Context Mode 替换阈值/错误预览、Provider 空闲回收）并重载 row；`POST /context-engineering/api/conflicts/disable` 通过 `pluginManager.setPluginEnabled()` 禁用 competing 插件。Web 半边（`client.js`，由 bundle 根包声明 `dsh.client`）注册 `settings.section`，展示统一卡片、详情与配置，详情带独立页链接。
- **打包**：三个 SDK 与所有内部实现包暂不单独发版（`private: true`）；对外目标是 `@morning-start/dsh-context-engineering`。未来发布 bundle 前必须决定如何携带这些私有依赖（bundle 依赖内联或打包进产物）。
- **未接**：更多 bundle 配置项写入与 bundle 级冲突操作。
