# 0083 · Provider MCP 启动上下文与宿主字段透传

- 日期：2026-12-30
- 状态：已实现并通过确定性测试
- 触发：迁移审计发现旧 lighten 传给 MCP 的 project/session 工作目录、会话环境变量与启动/调用超时，在当前适配层中被丢弃。

## 宿主依据

实现按运行安装的 DSH `0.4.0-rc.2` 核对，而不是按旧 mcpManager 表单猜测：

- `@deepseek-ai/dsh-mcp-client` 的 `StdioSchema` / `StreamableHttpSchema` 在 `serverName` 之外接受 `cwd`（仅 stdio）、`env`、`headers`、`toolLoading`、`toolCallTimeoutMs`、`startupTimeoutMs`、`closeTimeoutMs`、`expandTemplates`、`failOnStartupError`、`maxInstructionBytes`、`reconnect` 和 `catalogDescriptionMaxLength`。
- `McpClientHost.validate()` 是最终校验入口；`McpClientHost.mount()` 接收校验后的完整配置。重连由宿主 MCP client 执行，本插件不自己维护重连循环。
- 本切片不透传 OAuth 配置：旧内置 Provider 没有声明 OAuth，且显式授权属于宿主凭据/授权流程，应与普通清单字段分开设计。

## 修改

### Manifest 契约

`ProviderMcpDeclaration` 增加上述宿主支持的启动上下文与生命周期字段，`reconnect` 使用与宿主一致的四个可选字段。SDK 在定义清单时校验字段类型、正数、整型和取值下界，并冻结 `reconnect`，避免无效配置到 `mount` 才失败。

`mcpInputOf()` 只复制 manifest 中显式定义的值：

- stdio：`command` / `args` / `env` / `cwd`；
- HTTP：`url` / `headers`；
- 两种 transport 共用：`toolLoading`、三项 timeout、模板开关、启动失败策略、指令上限、重连策略和按需工具目录描述上限。

### 运行时上下文

`startMcp()` 在 `host.validate()` 前完成合并：

- project 和 session 实例用规范化后的 `context.projectRoot` 覆盖 manifest 的 `cwd`；未提供运行时根目录时仍使用 manifest 值，global 行为不变。
- session 实例合并旧 Context Mode 约定的 `CLAUDE_PROJECT_DIR` 与 `CLAUDE_CODE_SESSION_ID`，运行时值覆盖同名 manifest 值，同时保留其它变量。
- direct runtime 只替换 `command` / `args`；此前已合并的 `cwd`、`env`、timeouts、模板策略和 reconnect 字段不会丢失。
- `host.validate()` 仍是最终裁决者，返回的配置再交给 `host.mount()`。

### 内置 Provider

按旧 lighten 清单恢复已有超时值，不改变版本或依赖：

- Context Mode、Serena、Sidegraph、CocoIndex Code：`startupTimeoutMs = 300000`；
- Context7、DeepWiki：`startupTimeoutMs = 60000`、`toolCallTimeoutMs = 120000`。

## 验证

- provider SDK 契约测试覆盖字段透传、冻结及非法 `cwd` / timeout / reconnect 拒绝。
- driver 测试断言 `mcpClientHost.mount(config)` 收到的实际值：两个 project 根目录互不串用；session 注入会话环境并保留 manifest 变量；global 不被运行时覆盖；direct override 后仍保留这些字段。
- 完整构建、类型检查和相关包测试由本次修复提交的执行记录提供。

## 边界

本轮没有启动真实 MCP 子进程或 Provider 专属服务，也未验证真实 Agent 会话中的项目目录、Context Mode journal 或断线重连；确定性测试证明的是传给宿主的最终配置正确。旧 Provider 的 homepage、风险徽标、requirements 与初始化询问流程不在本切片内。
