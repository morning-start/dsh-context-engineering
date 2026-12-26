# @morning-start/dsh-context-provider

Context Suite 的 row 4（控制面），提供 `contextProvider` 服务：

- `ProviderRegistry`：校验 + 去重 + 按 scope 列出 Provider
- `ProviderLifecycleManager`：懒启动（首次 `ensureStarted` 才启动）、single-flight、失败可重试、`idleSweep` 回收、`stop` / `stopAll`
- `ProviderDriver` 端口：引擎不自己 spawn 进程；真实 MCP / skills 驱动由后续迁移阶段提供（当前默认 `unavailableDriver` 返回 `no-driver`）
- scope 校验：启动时传入的 scope 必须等于 manifest 的 scope，否则 `failed` 且不调 driver

不写会话历史、不写 claim store、不 import 压缩/记忆引擎。

## 当前未接线

v0 **没有**发现 `providers/` 目录、**没有**内置 Provider 清单、**没有**接 DSH 的 MCP / skills 注册表，也**没有**空闲回收定时器（需要宿主事件或后台任务，由后续迁移接上）。`registerProvider()` 目前是给扩展方/下一个迁移阶段用的入口。
