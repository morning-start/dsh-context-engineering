# 0076 · 单包发布：bundle 内包含全部模块

- 日期：2026-12-29
- 状态：打包已实现；初版 `0.1.0` 已发布，Trusted Publisher 已配置
- 范围：把 `@morning-start/dsh-context-engineering` 从“发布包 + 私有依赖闭包”收敛为一个可安装包，保留源码模块边界和 6 个可独立开关的 Host row。

## 决策

对外只发布 `@morning-start/dsh-context-engineering` 一个包。源码包继续按 `packages/*`、`sdk/*` 分开，负责边界、类型和单测；它们不发布到 npm。构建时把内部模块的编译产物收进 bundle 的 `dist/modules/`，使发布物自包含。

公开出口：

| 子路径 | 模块 | 用途 |
| --- | --- | --- |
| `.` | engineering | `contextEngineering` 统一状态、API 与冲突检测（Host row `dsh-context-engineering`） |
| `./core` | core | 注入协议、single-writer、统一 pre-step 管线（`dsh-context-core`） |
| `./compression` | compression | 压缩策略、引擎与 `compression:auto`（`dsh-context-compression`） |
| `./memory` | memory | claim store、提取/召回与 `memory:recall`（`dsh-context-memory`） |
| `./provider` | provider | Provider 注册表与生命周期（`dsh-context-provider`） |
| `./tool-output` | tool-output | 工具输出拦截管线（`dsh-context-tool-output`） |
| `./sdk` | context-sdk | 对外策略契约；替代单独发布 `@morning-start/dsh-context-sdk` |

`store`、`strategy-loader`、四个域 SDK 作为内部模块随包携带，但不作为公开出口；它们只在包内被相对路径引用。

`cordis.patch.yml` 的 6 个 Host row 改用 bundle 子路径：

```text
@morning-start/dsh-context-engineering/core
@morning-start/dsh-context-engineering/compression
@morning-start/dsh-context-engineering/memory
@morning-start/dsh-context-engineering/provider
@morning-start/dsh-context-engineering/tool-output
@morning-start/dsh-context-engineering
```

row id、service 名、HTTP 路由、数据目录和 UI 行为不变。`src/index.ts` 中用于定位 loader row 的 `rowName` 常量同步改为上述子路径。

## 构建与依赖

`packages/context-engineering/scripts/build.mjs`：

1. 校验所有内部模块已有 `dist/index.js`（由 workspace 先构建）；
2. 清空 bundle 的 `dist/`，编译 bundle 入口到 `dist/modules/engineering/`；
3. 复制其余模块的编译产物到 `dist/modules/<module>/`（去掉 sourcemap）；
4. 把 `.js` / `.d.ts` 中指向 `@morning-start/dsh-context-*` 的 import 改写成包内相对路径；
5. 校验没有遗留内部包裸导入，并校验 5 个 row 模块与 bundle 入口存在。

发布物的 `dependencies` 为空；内部包只留在 bundle 的 `devDependencies` 中供本地构建/类型检查。消费者安装 bundle 时不会安装这些 devDependencies（隔离安装验证只新增了 bundle 一个包）。

## 没有改变的部分

- 不重写任何 engine、协议、service 或 writer 语义；
- 不合并源码包，也不把实现塞进 bundle 入口文件；
- 6 个 Host row 仍分别加载、分别开关；
- 不去掉内部源码包；它们仍是开发、测试和类型检查的单位。

## SDK 发布路线

按单包决策，`sdk/context-sdk` 改为 `private`，不再单独发布；公开契约从 bundle 的 `./sdk` 出口提供。仓库内的策略示例改为依赖 bundle 并从 `@morning-start/dsh-context-engineering/sdk` 导入。`0061` 中“单独打包/安装 `context-sdk`”的历史证据保留，但不再是发布路线。

## 验证

- `pnpm test`：构建后 14 个包共 **233 / 233** 通过；新增 3 个打包断言（单包出口、row 子路径、无 workspace 裸导入）。
- `pnpm typecheck`：全部 workspace 通过。
- `dsh_plugin_check packages/context-engineering`：0 fail、2 warn（既有 `patch-scope` 与客户端网络能力提示）。
- `dsh_project_check packages/context-engineering`：11 pass、0 fail。
- 打包 + 干净目录安装：`pnpm pack` 产出一个 tarball；在临时项目安装后只新增 bundle 一个包，根入口、5 个 row 子路径和 `./sdk` 均可 `import`。
- 隔离沙盒 `single-package-check`（profile `sb-single-package-check`，端口 3100，link 安装）：
  - `GET /context-engineering/api/overview` 返回 200，`ok=true`，core/compression/memory/provider/tool-output 全部 present；
  - `activePlugins` 中出现 6 个新的 bundle 子路径 row；
  - 通过真实宿主写入 `memory.recall=false` 再恢复 `true`，两次 POST 均 200，overview 的 feature 值按 `true → false → true` 变化；
  - 沙盒 profile 的依赖只有 bundle 一个包。
  - 本次 `dsh_sandbox` 工具在 worktree 中返回 `paths[0]` 错误，以上用同一沙盒引擎的 `scripts/sandbox.mjs` CLI 执行。

未验证：真实 npm `publish`、Trusted Publisher、带模型的会话级流程。本次没有改 `client.js` 或 UI；浏览器视觉未重跑。

## 发布落地（后续）

- 2026-12-29：`@morning-start/dsh-context-engineering@0.1.0` 作为初版发布到 npm；本地首次发布没有 provenance。
- 同一版本已配置 GitHub Trusted Publisher（repository `morning-start/dsh-context-engineering`，workflow `release.yml`）；仓库新增 tag 驱动的 Release workflow，后续版本由 CI OIDC 发布。
- 初版发布后 registry 的 `latest` 指向 `0.1.0`，tarball 下载返回 200。上面的“未验证”段落是本次打包设计时的历史状态；CI tag 发布路径仍未实际运行。
