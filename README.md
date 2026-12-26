# dsh-context-suite

DeepSeek Harness（DSH）的上下文工程套件。

目标形态：**一个代码库、一个可安装的 bundle、多个可独立启停的小插件、多个按扩展者拆分的 SDK**。

当前阶段（2026-12-26）：**v0 骨架已建齐**——全部计划中的包与 SDK 已创建，能构建、能单测、能通过 bundle 检查；还没有在真实宿主里安装验证，也还没有迁移两个旧项目的完整实现。

## 设计原则

- 对外只有一个安装入口：`dsh-context-suite` bundle；
- bundle 内部按 row 拆成 context-core、压缩、记忆、Provider、工具输出等小插件；
- 插件壳、UI、配置、生命周期和 SDK 用 TypeScript；
- 压缩/记忆/提取算法通过 SDK 扩展；第三方作者优先使用 TS；
- 未来高性能内核只替换纯计算层，不改变插件/SDK 契约；
- 保留 single-writer、`context-enhance` / `context-forge` 的职责边界。

## 包与状态

| 包 | 路径 | 角色 | v0 状态 |
|---|---|---|---|
| `@morning-start/dsh-context-suite` | `packages/context-suite` | 唯一安装入口 bundle（6 个 Host row）+ `contextSuite` 状态/冲突检测 | 已接线 |
| `@morning-start/dsh-context-core` | `packages/context-core` | 注入协议/仲裁、single-writer、冲突清单、统一 `agent/pre-step` 管线 | 已实现并接线 |
| `@morning-start/dsh-context-compression` | `packages/context-compression` | 压缩算法注册表、压力策略、内置 `window-digest`、引擎 | 引擎已完成；**尚未**做会话历史替换 |
| `@morning-start/dsh-context-memory` | `packages/context-memory` | claim store（进程内）、提取/召回注册表、内置 `ruled-extractor` / `lexical-recall`、召回注入 phase | 召回注入已接线；**尚未**持久化/自动提取 |
| `@morning-start/dsh-context-provider` | `packages/context-provider` | Provider 注册表 + 懒启动/空闲回收生命周期 | 生命周期已完成；**尚未**接内置 Provider/MCP |
| `@morning-start/dsh-context-tool-output` | `packages/context-tool-output` | 工具输出拦截器管线 + 截断 | 管线已完成；**尚未**接 DSH 工具钩子 |
| `@morning-start/dsh-context-compression-sdk` | `sdk/compression-sdk` | 压缩算法契约 + `defineCompressionAlgorithm` + 校验 | 已完成 |
| `@morning-start/dsh-context-memory-sdk` | `sdk/memory-sdk` | Claim / store 端口 / 提取器 / 召回器契约 | 已完成 |
| `@morning-start/dsh-context-provider-sdk` | `sdk/provider-sdk` | Provider manifest / scope×transport 规则 | 已完成 |

详细决策见 [docs/design/0001-architecture.md](docs/design/0001-architecture.md)。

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

## 尚未完成（下一步）

1. **迁移 context-compression 的宿主接线**：`agent/pre-step` 自动压缩 phase、`session.append(..., { surfaceOp: { op: 'replace' } })`、自动/手动压缩工具；
2. **迁移 context-memory 的持久化与自动提取**：文件型 claim store、`agent/turn-stopping` 提取、`memory_search` / `memory_mark` 工具；
3. **迁移 context-provider**：内置 `providers/` 清单、MCP / skills 驱动、空闲回收定时器；
4. **迁移 context-tool-output**：DSH 工具输出拦截与 Context Mode 索引管线；
5. **suite 设置页 / 状态 API / 冲突提示 UI**；
6. **沙盒安装验证**，再决定发布流程。

## 发布

发布流程暂未配置；等 monorepo 的包图、版本策略和发布目标稳定后再补根级 workflow。当前开发期只装沙盒。
