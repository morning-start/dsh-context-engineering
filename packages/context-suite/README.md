# @morning-start/dsh-context-suite

DeepSeek Harness 上下文工程套件的统一安装入口。

bundle 的 `cordis.patch.yml` 挂载 6 个 Host row（按顺序）：

1. `dsh-context-core` → `contextCore`：注入协议/仲裁、single-writer、统一 `agent/pre-step` 管线
2. `dsh-context-compression` → `contextCompression`：算法注册表、压力策略、引擎；`compression:auto` phase 做 surface 原位替换，另提供 `context_compress_now` 工具
3. `dsh-context-memory` → `contextMemory`：claim store（JSON 持久化）、提取/召回、`memory:recall` phase、`agent/turn-stopping` 自动提取及 `memory_search` / `memory_mark` / `memory_extract_now` 工具
4. `dsh-context-provider` → `contextProvider`：Provider 注册表 + 懒启动生命周期（v0 无内置 Provider）
5. `dsh-context-tool-output` → `contextToolOutput`：输出拦截器管线 + 截断（v0 不接工具钩子）
6. `dsh-context-suite` → `contextSuite`：统一状态（`status(activePluginIds?)`）与冲突插件检测；只读状态接口 `GET /context-suite/api`（需宿主 `webServer`，缺失时自动跳过）

## 开发

源码在 `src/`，编译产物在 `dist/`；宿主加载 `dist/index.js`。

```bash
pnpm install
pnpm --filter @morning-start/dsh-context-suite build
pnpm --filter @morning-start/dsh-context-suite test
```

## 检查

```text
dsh_plugin_check <this directory>
dsh_project_check <this directory>
```

`bundle:entry` 指向 `dist/index.js`；新增内部包或改动 bundle 结构后同步 `package.json`、`cordis.patch.yml` 与 `checks.json`。

## 范围

- 只做统一入口、编排和状态，不在这里实现具体压缩/记忆算法；
- `GET /context-suite/api` 返回各行 service 是否就绪、已注册 phase、writer、压缩/记忆详情，供沙盒与故障排查使用；
- 内部插件按 `context-core`、`context-compression`、`context-memory`、`context-provider`、`context-tool-output` 拆分；
- 第一阶段只使用 TypeScript。

## 安装

开发期只装沙盒；不要直接装进正在使用的宿主环境。沙盒安装与 headless 数据面验证见根 README 的「沙盒校验」；尚未迁移的部分见根 README 的「尚未完成」。
