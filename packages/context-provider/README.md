# @morning-start/dsh-context-provider

Context Engineering 的 host-independent Provider 控制面（纯核心，不依赖 DSH 插件上下文或 `@deepseek-ai/dsh-scope`）：

- `ProviderRegistry`：校验 + 去重 + 按 scope 列出 Provider
- `ProviderLifecycleManager`：懒启动（首次 `ensureStarted` 才启动）、single-flight、失败可重试、`idleSweep` 回收、`stop` / `stopAll`
- `createProviderService` / `CONTEXT_PROVIDER_SERVICE`：`contextProvider` 服务的纯实现，`ProviderDriver` 是宿主要实现的端口，引擎不自己 spawn 进程
- scope 校验：启动时传入的 scope 必须等于 manifest 的 scope，否则 `failed` 且不调 driver
- `direct`：direct runtime 声明校验/归一化、启动命令构造与探针
- `bootstrap` / `roots`：固定项目初始化命令、进度与项目根解析
- `tool-visibility`：`computeAgentToolDeny` 计算 agent 级工具拒绝列表

不写会话历史、不写 claim store、不 import 压缩/记忆引擎。

## DSH 宿主接线

DSH 专属接线已迁入 `@morning-start/dsh-context-dsh-adapter`：`src/rows/provider.ts` 是 row 4 的宿主入口（`name` / `inject` / `apply`、`contextProvider` 服务、scope restrict、agent bindings、bootstrap、idle sweep），`src/provider/{driver,builtins,context-moon-tools,dsh-scope.d.ts}` 承载 MCP/skills/direct 驱动、内置 Provider 目录和 context-moon 直接工具。下面描述的是 adapter 中的宿主行为：

- **MCP 驱动**：`createProviderDriver(ctx)` 把 manifest 的 `mcp` 转成 `mcpClientHost.validate()` 的输入并 `mount()`，await `ready` 后返回 handle；`stop` 调 `instance.dispose()`。宿主不提供 `mcpClientHost` 时以 `mcp-client-host-unavailable` 失败，不静默假成功
- **Skills 驱动**：manifest 的 `skills` 每项可以是（绝对/相对当前工作目录的）技能目录、`.md` 文件，或宿主 `skills` 注册表里已存在的技能名。目录读取 `SKILL.md` 的 YAML frontmatter（`name` / `description` / `when_to_use`）与正文，通过 `skills.register()` 注册，`stop` 时逐个注销；已存在的名称只做校验、不重复注册。provider 同时声明 `mcp` 与 `skills` 时两部分一起启动、一起清理；缺 `skills` 服务或读取/注册失败时以 `skills-service-unavailable` / `skill-register-failed` 失败
- **Direct tools 驱动**：`ProviderPack.directTools` 可传工具数组或工厂；仅限 `scope: "global"`。start 时通过宿主 `tools.register()` 直接注册，stop 时注销；与 MCP / skills 共用失败回滚与生命周期。`manifest.tools.deny` 中的名称不会注册
- **内置清单**（`BUILTIN_PROVIDER_IDS`）：`context-mode`、`codegraph`、`context7`、`deepwiki`、`serena`、`sidegraph`、`cocoindex-code`；默认**不启用**，只有写进配置的 `providers` 才会注册/启动
- **Context Mode 实现选择**：配置 `contextModeImplementation` 可显式选 `context-mode`（上游 `context-mode@2.2.24`，session MCP）或 `context-moon`（Windows x64 / Linux x64，`scope: "global"`，直接注册 9 个 `ctx_*` 工具）。未配置时，受支持平台检测到 context-moon 二进制（PATH 或 `CONTEXT_MOON_BIN`）就默认 context-moon，否则回退上游；不支持的平台只提供上游。provider id、工具前缀和现有配置不变
- **启动**：`autoStart`（默认 true）时插件激活即开始启动已配置 provider，`agent/created` 与每次 `agent/pre-step` 重试/触碰；pre-step 会以 `startTimeoutMs`（默认 15s）为上限等待启动，避免长时间阻塞模型步骤
- **空闲回收**：定时器每 `sweepIntervalMs`（默认 `min(60s, idleMs/2)`）调用 `idleSweep`；插件卸载（`ctx.effect`）时清定时器并 `stopAll`
- **限制**：宿主工具列表如果在 pre-step 之前就已快照，本次启动的 MCP 工具会从下一步起可见（沙盒 headless 实测：第 1 步请求无探针工具，第 2 步出现 `mcp__probe__echo`）；skill 目录暂不支持资源文件搬迁/远程技能源

配置：

```ts
{
  idleMs?: number,             // 默认 300000
  autoStart?: boolean,         // 默认 true
  startTimeoutMs?: number,     // pre-step 等待启动的上限，默认 15000
  sweepIntervalMs?: number,    // 空闲回收定时器间隔
  debug?: boolean,             // 启动/失败细节打到日志与 stderr
  providers?: Array<string | ProviderManifest>  // 内置 id（如 'codegraph'）或内联 manifest（可含 mcp / skills）
}
```
