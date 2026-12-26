# dsh-context-suite

DeepSeek Harness（DSH）的上下文工程套件。

目标形态：**一个代码库、一个可安装的 bundle、多个可独立启停的小插件、多个按扩展者拆分的 SDK**。

当前阶段：项目初始化。第一阶段只使用 TypeScript；Rust / MoonBit 等多语言内核留到有性能数据后再引入。

## 设计原则

- 对外只有一个安装入口：`dsh-context-suite` bundle；
- bundle 内部按 row 拆成 context-core、压缩、记忆、Provider、工具输出等小插件；
- 插件壳、UI、配置、生命周期和 SDK 用 TypeScript；
- 压缩/记忆/提取算法通过 SDK 扩展；第三方作者优先使用 TS；
- 未来高性能内核只替换纯计算层，不改变插件/SDK 契约；
- 保留 single-writer、`context-enhance` / `context-forge` 的职责边界。

## 目录

```text
packages/
  context-suite/           # 唯一安装入口的 bundle + 统一设置/状态
  context-core/            # 共享协议、预算、冲突检测
  context-compression/     # 压缩引擎与算法注册表
  context-memory/          # claim store / 提取 / 召回 / 注入
  context-provider/        # MCP / CLI / skills Provider 生命周期
sdk/
  compression-sdk/
  memory-sdk/
  provider-sdk/
```

详细决策见 [docs/design/0001-architecture.md](docs/design/0001-architecture.md)。

## 命令

```bash
pnpm install
pnpm build
pnpm test
pnpm check
pnpm typecheck
```

当前 `packages/context-suite` 已生成最小 bundle 骨架；`pnpm build` 会把它从 `src/` 编译到 `dist/`。

## 发布

发布流程暂未配置；等 monorepo 的包图、版本策略和发布目标稳定后再补根级 workflow。当前开发期只装沙盒。
