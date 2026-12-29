# 0077 · 三层边界：宿主无关核心、DSH 适配层、DSH 插件

- 日期：2026-12-29
- 状态：边界重构已实现；仍是单包发行，`npm publish` 未执行
- 关系：落实 [0056](0056-context-engineering-framework.md) 的宿主无关目标；保持 [0076](0076-single-package-bundle.md) 的单包决策

## 决定

对外仍只发行 `@morning-start/dsh-context-engineering` 一个包。内部把职责拆成三层，先把边界做实，不把三个部分拆成三个发布包：

| 层 | 源码位置 | 负责 | 不负责 |
| --- | --- | --- | --- |
| 核心层 | `context-core`、`context-compression`、`context-memory`、`context-provider`、`context-tool-output`、`context-store`、`sdk/*` | 注入协议/预算、writer、策略、算法、引擎、注册表、Provider 生命周期、Store、领域服务 | DSH/Cordis plugin context、DSH 事件与工具、DSH 模型/token-meter、DSH session surface 写入 |
| DSH 适配层 | `packages/context-dsh-adapter` | plugin context、pre-step 解码、host model/token-meter、DSH tools、压缩 session 重写、记忆事件、Provider driver/builtins、工具输出 hook/Context Mode | 具体压缩/记忆算法、策略规则、Store 实现 |
| DSH 插件层 | `packages/context-engineering` | 本项目的根 Host row、6-row 编排、统一 API/read model、Web UI、冲突检测 | 重复实现核心算法或分散的 DSH 接线 |

依赖方向固定为：插件层 → 适配层 → 核心层；核心层不得 import 适配层、`@deepseek-ai/*` 或 DSH plugin context。`packages/context-dsh-adapter/test/boundary.test.mjs` 用源码扫描守住这条线。

## 核心层的契约变化

- `DshPluginContext`、`LoggerLike`、`ToolRegistryLike`、`getService`、`provideService` 从 `context-core` 移出；`context-core` 不再导出 `name`/`inject`/`apply` 行入口，也不再包含 `context_retrieve` / `context_search` 工具、host model 或 token-meter 读取。
- `ContextCore.applyPreStep` 不再接收 DSH payload/decision，而接收宿主无关的 `PreStepInput`：`sessionId`、`session`、`payload`、`claimed`、`decisionMessages`、`usage`、`evidenceBySeq`。返回 `{ report, messages, changed }`；由适配层转回 DSH decision。
- 记忆 `memory:recall` 阶段不再读取 DSH session events，而是读取 `evidenceBySeq`。DSH 事件解析、assistant/tool 证据拼接和 turn-stopping 读取都在适配层。
- `context-core` 只依赖共享 SDK、Store；`context-provider` 核心只依赖 provider SDK；核心层不再依赖策略加载器或 `@deepseek-ai/dsh-scope`。

## 适配层

新增私有源码包 `@morning-start/dsh-context-dsh-adapter`，包含：

- `src/context.ts`：DSH plugin context 的结构类型、service 存取；
- `src/dsh-payload.ts`：DSH pre-step payload/decision、session events 和 evidence 解码；
- `src/model.ts`、`src/usage.ts`：DSH 模型选择与 token meter 端口；
- `src/rows/*`：`core`、`compression`、`memory`、`provider`、`tool-output` 五个 feature row；
- `src/tools.ts`：`context_retrieve` / `context_search`；
- `src/compression/*`：`contextCompression` 服务、session surface 重写、恢复与压缩工具；
- `src/memory/*`：记忆工具；
- `src/provider/*`：MCP/skills driver、context-moon direct tools、内置 Provider 目录；
- `src/tool-output/*`：post/pre-execute hook、Context Mode 集成、session hooks。

包内 `./dsh` 是适配层给第三方插件使用的入口：DSH context、host model/token ports、pre-step 解码、检索工具和内置 Provider 目录。第三方插件不需要知道核心内部实现；后续如果拆成三个发布包，可以把这个包提升为独立发布包，而不改变核心算法。

## 插件层与发行物

`packages/context-engineering` 继续是唯一的安装入口与 bundle：

- 根入口仍是本项目插件，负责 `contextEngineering` 服务、API/read model、UI 和冲突检测。
- `cordis.patch.yml` 的 6 个 Host row id/顺序不变；row 的 `name` 子路径保持不变。
- `./core`、`./compression`、`./memory`、`./provider`、`./tool-output` 现在映射到 `dist/modules/dsh-adapter/rows/*.js`；row 会重导出对应的核心 API，保持旧子路径的使用面。
- 新增 `./dsh`，映射到 `dist/modules/dsh-adapter/index.js`；`./sdk` 不变。
- 构建脚本把 `context-dsh-adapter` 作为第 14 个内部模块收进 `dist/modules/dsh-adapter/`；运行时仍不依赖任何 `@morning-start/*` 包。
- 不改变 package 名/版本、row id、service 名、HTTP 路由、数据目录或 UI 行为。

## 验证

- `pnpm test`：构建后 **240 / 240** 通过（原 233 条场景全部保留并重新分布；另补 row 兼容与边界断言）。
- `pnpm typecheck`：全部 workspace 通过。
- `dsh_plugin_check packages/context-engineering`：0 fail、2 个既有 warning、20 pass。
- `dsh_project_check packages/context-engineering`：11 pass、0 warning、0 fail。
- 核心层边界扫描测试：通过。
- `pnpm pack`：只产出一个 `@morning-start/dsh-context-engineering@0.1.0` tarball；在干净目录安装后只新增 bundle 一个包，根入口、5 个 row、`./sdk` 与 `./dsh` 均可 import。
- 隔离沙盒 `three-layer-check`（profile `sb-three-layer-check`，端口 3100，link 安装到本 worktree）：
  - `GET /context-engineering/api/overview` 返回 200、`ok=true`；`activePlugins` 含 6 个 `@morning-start/dsh-context-engineering` 子路径/根 row；
  - 通过真实宿主 POST `/context-engineering/api/settings?setting=memory.recall&value=...`，overview 的 `memory.recall` 按 `true → false → true` 变化；
  - sandbox 已停止，数据保留；未触碰用户桌面 profile。

未验证：真实 `npm publish`、Trusted Publisher；本轮未改 `client.js`，不做浏览器视觉验收。

## 后续

如果后续决定拆成三个发布包，优先拆出 `@morning-start/dsh-context-dsh-adapter`，核心包保持内部/独立发布均可；这需要重新评估 `0076` 的单包决策与市场安装入口。当前不预先把内部包改名或发布。
