# 0003 · SDK 边界与能力生命周期

- 日期：2026-12-26
- 状态：已接受；SDK 边界已部分被 [0056](0056-context-engineering-framework.md) 修订
- 范围：`dsh-context-engineering` 的扩展契约边界；不改变对外只发布一个 bundle 的安装形态。

## 结论

只给“外部作者要替换一种能力”的扩展面发 SDK。每个 SDK 对应一种**执行生命周期**，而不是一个内部包或一个算法文件。当前划为四个 SDK：

| 能力 | SDK | 扩展单元 | 调用/生命周期 | 宿主/引擎保留 | 明确不进 SDK |
| --- | --- | --- | --- | --- | --- |
| 上下文压缩 | `compression-sdk` | `CompressionAlgorithm` | 每次压缩窗口调用一次 `run()`；无状态；可带模型端口 | 选算法、判断压力、writer 仲裁、apply/replace、冷却 | session/phase 调度、surface replace、内置算法 |
| 记忆提取/召回 | `memory-sdk` | `MemoryExtractor` / `MemoryRecaller` | 提取在 turn-stopping，召回在 pre-step；围绕 claim store 工作；可带模型/时钟端口 | claim 持久化、去重、状态迁移、召回注入、session 归属 | 文件存储、phase 注册、原文证据取回 |
| 外部 Provider | `provider-sdk` | `ProviderPack` / `ProviderManifest` | 声明后由宿主启动、挂载、空闲回收、停止；SDK 只做声明与校验 | MCP 挂载、技能注册、启动/重试/回收、权限 | 进程/连接生命周期、内置 Provider |
| 工具输出拦截 | `tool-output-sdk`（本次新增） | `ToolOutputInterceptor` | 每次 `tools/post-execute` 按 order 顺序调用；单次调用可异步；错误隔离；可返回替换文本 | 注册/卸载、hook 开关、工具名排除、截断配置、Context Mode 桥接 | 工具调用本身、session 历史写入、压缩 writer |

## 为什么不合并

- **压缩与记忆不合并为一个算法 SDK**：两者都有 `id/version/run`，但压缩是纯窗口变换，记忆围绕 claim store 有提取/召回两条流程，端口也不同（模型 vs 模型+时钟）。强行共用 descriptor 会把无关的生命周期耦合在一起；目前宁可保留少量重复的校验/包装代码。
- **Provider 保持独立**：Provider 没有“每次调用 run”的模型，它的核心是资源生命周期和声明约束（scope/transport/requires/permissions/skills）；把它并进算法 SDK 会制造错误的抽象。
- **工具输出不并进压缩**：工具输出拦截发生在 `tools/post-execute`，每次只处理一次工具结果，不写 digest、不拥有历史 writer；压缩发生在会话上下文窗口。两者触发点、所有权和失败隔离边界不同，因此单独成 SDK。
- **不新建 `context-sdk` 大包**：一个包同时导出压缩/记忆/Provider/工具输出契约，会让作者必须安装并理解无关生命周期，也破坏“SDK 互不依赖”的边界。

> 0056 修订（2026-12-28）：新增公开 `context-sdk` 作为共享的 `ContextItem / ContextProposal / ContextBudget / ContextStore / ContextStrategy` 契约；四个域 SDK 不合并，继续作为各自的校验与特化门面。社区作者优先依赖 `context-sdk`。

## 不单独做 SDK 的能力

- `context-core`：phase、注入预算、writer 冲突仲裁是运行时编排协议，不是当前给外部作者的扩展面；内部包保留。只有将来明确开放第三方 phase/context 注入作者时，才考虑单独的 `runtime-sdk`。

> 0056 修订（2026-12-28）：`context-core` 提升为宿主无关的框架核心；第三方通过 `context-sdk` 的策略/后端/传输契约扩展。runtime/adapter 契约纳入 `context-sdk`，不再单列 `runtime-sdk`，直到出现独立于上下文策略的运行面需求。
- `context-engineering` 的状态 API、设置页、侧边栏、会话 `Context` tab：宿主 UI/控制面，不构成扩展契约。
- 单独算法（如某个 memory recaller 或 compression algorithm）：它们是实现，属于对应 SDK 的使用者，不各发一个 SDK。

## 生命周期归属

```text
工具结果 -> host hook -> tool-output interceptor 管线 -> 工具结果返回
会话结束 -> memory extractor -> claim store
pre-step -> memory recall -> 注入预算 -> 模型调用
pre-step -> compression algorithm -> digest / surface replace
Provider 配置 -> manifest 校验 -> host 启动/MCP 挂载/技能注册 -> idle sweep / stop
```

SDK 只定义每一步的输入输出和失败边界；谁决定何时调用、何时重试、何时回收、谁有写权限，始终归宿主/引擎。

## 依赖规则

```text
sdk/*（无宿主、无引擎、SDK 之间不互相依赖）
        ^
        | 仅通过公开类型/校验/运行包装
packages/*（引擎/控制面/实现）
        ^
        |
context-engineering（唯一安装入口）
```

`context-core` 也不 import 某个 SDK；共享的只是底层运行时协议。新增 SDK 时必须同时满足：

1. 外部作者能替换一种能力，而不是只替换一个内部函数；
2. 有独立于其它能力的生命周期或输入输出形状；
3. SDK 自身可被单测、可独立构建、不依赖宿主或引擎；
4. README 明确列出“不负责什么”。

## 本次实现边界

- 新增 `sdk/tool-output-sdk`：只导出 interceptor 描述、校验、定义、单次运行包装与输入/结果类型，不包含 `ToolOutputPipeline`、截断器、Context Mode 或 hook 注册。
- `context-tool-output` 继续拥有运行时管线、截断、Context Mode 和 `tools/post-execute` hook；它依赖 SDK 类型并复用 SDK 的单次运行包装。
- 其余三个 SDK 的职责与边界保持不变；`context-memory` / `context-compression` / `context-provider` 不因本次拆分改变运行时职责。
