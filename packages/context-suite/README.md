# @morning-start/dsh-context-suite

DeepSeek Harness 上下文工程套件的统一安装入口。

bundle 的 `cordis.patch.yml` 挂载 6 个 Host row（按顺序）：

1. `dsh-context-core` → `contextCore`：注入协议/仲裁、single-writer、统一 `agent/pre-step` 管线
2. `dsh-context-compression` → `contextCompression`：算法注册表、压力策略、引擎；`compression:auto` phase 做 surface 原位替换，另提供 `context_compress_now` 工具
3. `dsh-context-memory` → `contextMemory`：claim store（JSON 持久化）、提取/召回、`memory:recall` phase、`agent/turn-stopping` 自动提取及 `memory_search` / `memory_mark` / `memory_extract_now` 工具
4. `dsh-context-provider` → `contextProvider`：Provider 注册表 + 懒启动/空闲回收；MCP via 宿主 `mcpClientHost`，内置 opt-in manifest 清单
5. `dsh-context-tool-output` → `contextToolOutput`：`tools/post-execute` 拦截器管线、截断、可选 Context Mode 外置
6. `dsh-context-suite` → `contextSuite`：统一状态（`status(activePluginIds?)`）与冲突插件检测；`GET /context-suite/api`（含 `activePlugins`、`conflicts`、各行详情）、`POST /context-suite/api/settings` 与 `POST /context-suite/api/conflicts/disable`（需宿主 `webServer`，缺失时自动跳过）

## 浏览器半边

- 根包同时在 `dsh.client` 声明 Web 半边（`client.js`，`./client` 导出）：注册 `settings.section`，在设置里出现 **Context Suite** 页面
- 页面读取 `/context-suite/api`（每 15s 轮询 + 手动刷新），展示：服务就绪状态、phase 顺序、writer 占用、活动插件数量、压缩/记忆/Provider/工具输出生效配置与运行状态
- 冲突提示：API 从宿主 Loader 读取活动插件（`fiber` 存在且未 disabled 的 row），命中 `COMPETING_CONTEXT_PLUGINS` 时以红色横幅列出 competing 插件与原因
- 设置开关：自动压缩（`compression.auto`）、记忆召回（`memory.recall`）、回合结束提取记忆（`memory.extract`）、工具输出 Hook（`toolOutput.hook`）。写入走宿主 `configEditor.editRow()`，持久化到 profile patch 并重载对应 row
- 冲突快捷操作：横幅里每个 competing 插件带「禁用该插件」按钮，走宿主 `pluginManager.setPluginEnabled(id, false)`，持久化 `disabled` 并卸载该 row
- 写入白名单只包含上述 4 个开关与冲突禁用；阈值/算法等其它配置仍需手工编辑 row 配置。row 重载时 memory/compression 通过 `ctx.effect` 释放 phase 注册，避免重复 phase 导致重启失败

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
- `GET /context-suite/api` 返回各行 service 是否就绪、已注册 phase、writer、活动插件、冲突、压缩/记忆/Provider/工具输出详情，供设置页、沙盒与故障排查使用；写接口只接受白名单设置键与当前冲突插件名；
- 内部插件按 `context-core`、`context-compression`、`context-memory`、`context-provider`、`context-tool-output` 拆分；
- 第一阶段只使用 TypeScript。

## 安装

开发期只装沙盒；不要直接装进正在使用的宿主环境。沙盒安装与 headless 数据面验证见根 README 的「沙盒校验」；尚未迁移的部分见根 README 的「尚未完成」。
