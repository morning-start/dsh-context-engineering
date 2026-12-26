# @morning-start/dsh-context-provider

Context Suite 的 row 4（控制面），提供 `contextProvider` 服务：

- `ProviderRegistry`：校验 + 去重 + 按 scope 列出 Provider
- `ProviderLifecycleManager`：懒启动（首次 `ensureStarted` 才启动）、single-flight、失败可重试、`idleSweep` 回收、`stop` / `stopAll`
- `ProviderDriver` 端口：引擎不自己 spawn 进程
- scope 校验：启动时传入的 scope 必须等于 manifest 的 scope，否则 `failed` 且不调 driver

不写会话历史、不写 claim store、不 import 压缩/记忆引擎。

## 宿主接线

- **MCP 驱动**：`createProviderDriver(ctx)` 把 manifest 的 `mcp` 转成 `mcpClientHost.validate()` 的输入并 `mount()`，await `ready` 后返回 handle；`stop` 调 `instance.dispose()`。宿主不提供 `mcpClientHost` 时以 `mcp-client-host-unavailable` 失败，不静默假成功
- **内置清单**（`BUILTIN_PROVIDER_IDS`）：`context-mode`、`codegraph`、`context7`、`deepwiki`、`serena`、`sidegraph`、`cocoindex-code`；默认**不启用**，只有写进配置的 `providers` 才会注册/启动
- **启动**：`autoStart`（默认 true）时插件激活即开始启动已配置 provider，`agent/created` 与每次 `agent/pre-step` 重试/触碰；pre-step 会以 `startTimeoutMs`（默认 15s）为上限等待启动，避免长时间阻塞模型步骤
- **空闲回收**：定时器每 `sweepIntervalMs`（默认 `min(60s, idleMs/2)`）调用 `idleSweep`；插件卸载（`ctx.effect`）时清定时器并 `stopAll`
- **限制**：宿主工具列表如果在 pre-step 之前就已快照，本次启动的 MCP 工具会从下一步起可见（沙盒 headless 实测：第 1 步请求无探针工具，第 2 步出现 `mcp__probe__echo`）。skills-only provider 目前 driver 明确失败 `skills-driver-unavailable`

配置：

```ts
{
  idleMs?: number,             // 默认 300000
  autoStart?: boolean,         // 默认 true
  startTimeoutMs?: number,     // pre-step 等待启动的上限，默认 15000
  sweepIntervalMs?: number,    // 空闲回收定时器间隔
  debug?: boolean,             // 启动/失败细节打到日志与 stderr
  providers?: Array<string | ProviderManifest>  // 内置 id（如 'codegraph'）或内联 manifest
}
```
