# 0075 · 更名为 dsh-context-engineering

- 日期：2026-12-29
- 状态：完成；这是发布前的清理性重命名，不保留旧名称的兼容别名。
- 范围：bundle 包名与目录、DSH row 与 service、HTTP 路由、持久化目录、DOM 验收属性、tool-output 标识、UI 名称与当前文档。

## 命名

- npm 包：`@morning-start/dsh-context-engineering`；workspace 根包：`@morning-start/dsh-context-engineering-workspace`。
- 目录：`packages/context-engineering`。
- 英文名：`dsh-context-engineering` / `Context Engineering`。
- 中文名：`上下文工程`。插件清单的 `locale/zh.json` 标题是「上下文工程」，不再使用「上下文套件」。

## 标识迁移

| 对象 | 旧值 | 新值 |
| --- | --- | --- |
| bundle package / DSH row | `@morning-start/dsh-context-suite` / `dsh-context-suite` | `@morning-start/dsh-context-engineering` / `dsh-context-engineering` |
| 服务与符号 | `contextSuite`、`CONTEXT_SUITE_SERVICE`、`Suite*` | `contextEngineering`、`CONTEXT_ENGINEERING_SERVICE`、`Engineering*` |
| HTTP 路由 | `/context-suite/api`、`/context-suite/detail` | `/context-engineering/api`、`/context-engineering/detail` |
| 数据目录 | `<DSH_HOME>/context-suite` | `<DSH_HOME>/context-engineering` |
| 错误码 | `suite/*` | `engineering/*` |
| UI 验收属性 | `data-suite-*` | `data-engineering-*` |
| tool-output source / 内部 id | `context-suite:*` / `context-suite-*` | `context-engineering:*` / `context-engineering-*` |

Slots（`settings.section`、`main`、`sidebar.panellist`、`conversation.view`）的 id/key 同步为 `context-engineering`，中英文 locale namespace 为 `contextEngineering`。CSS 的 `cs-` 前缀是内部样式命名，不属于对外名称，保持不变。

## 兼容性边界

- 这是预发布改名：不注册旧路由别名，不接受旧 bundle row/service 名，也不把旧数据目录自动搬到新目录。已有旧安装应移除旧 bundle 后安装新包；旧数据目录需手动迁移或重新生成。
- 历史验收记录与 caption 账本保留当时的名称，不用新名改写既有证据；历史设计记录只同步名称与路径，不改变原结论。当前入口文档、包清单、源码与测试使用新名。
- 验收沙盒改为 `engineering-check` / profile `sb-engineering-check` / 端口 `3100`；它只用于隔离验证，不触及当前用户 GUI。

## 验证

- `pnpm install` 更新 workspace 链接与 lockfile；`pnpm build`、`pnpm typecheck` 通过。
- `pnpm -r --if-present test`：230 pass / 0 fail；`node --test scripts/migration/check.test.mjs`：16 pass / 0 fail；`node scripts/migration/runtime.mjs --self-test`：22 checks pass。
- `dsh_plugin_check packages/context-engineering`：0 fail / 2 既有 warn / 20 pass；`dsh_project_check packages/context-engineering`：11 pass。
- 新包在隔离沙盒 `engineering-check` 中加载；经宿主鉴权，`/context-engineering/api` 与 `/context-engineering/api/overview` 均返回 200，`ok: true`，5 个服务就绪。UI 源码与 `data-engineering-*` 选择器已同步，`node --check` 通过；本次未重跑完整浏览器验收，历史 UI 证据属于改名前的运行。
- 旧 `migration-closure` 证据记录的是改名前的 `f3bb276` 运行，不把旧运行冒充新包名的验收；本次以构建、测试、插件检查与隔离宿主加载作为改名回归。
