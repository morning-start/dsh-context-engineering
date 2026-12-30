# 0055 · Provider 直接注册工具（context-moon 可选实现）

> 更新（2026-12-29）：默认实现已改为按可用性选择——Windows x64 / Linux x64 检测到 context-moon 二进制时默认 context-moon，否则上游 MCP；显式选择仍优先。见 [0090](0090-context-moon-default.md)。下文“默认 context-mode”是当时的记录。

- 日期：2026-12-28
- 触发：`context-moon` 改为 GitHub Releases 原生二进制后，bundle 的 Provider 仍只有 MCP / skills 两种运行时；需要直接注册模型工具，并让用户在 `context-mode` 的 Provider 配置里选择实现。
- 结论：Provider SDK 增加 `directTools` 能力；`context-mode` Provider 增加 `contextModeImplementation` 配置，**默认 `context-mode`（上游 MCP）**，Windows x64 / Linux x64 可切到 `context-moon`（原生二进制，直接注册 9 个工具）。
- 现状核对：`E:\Workplace\extension\dsh\dsh-context-lighten` 也没有 direct model-tool provider。它的 `providers/*` 仍只生成 MCP + skills；`builtin/pipelines/context-mode.js` 是 `tools/pre-execute` / `tools/post-execute` / session 生命周期的工具管线；`defineHostTool` 是 uv/git 等机器依赖的安装检查，不是模型工具。直接注册 `ctx_*` 的现成实现只有 context-moon 自己的 `hosts/dsh` 伴生插件。

## 1. Provider SDK：`directTools`

`ProviderPack` 新增可选的 `directTools`：

- 静态数组，或 `(context) => tools` 工厂；工厂会拿到 `ctx`、manifest、scope 和可选的 session/project 信息。
- 每个工具声明 `name`、`description`、`parameters`、可选 `output` / `isConcurrencySafe`、`execute(args, exec)`。
- 只允许 `manifest.scope = "global"`：全局 Provider 只启动一次，工具只注册一次；避免 session/project 多实例重复注册同名工具。
- `defineProviderPack` 保留并冻结 `directTools`；`validateProviderPack` 校验名称重复、必填字段、执行函数和 global scope。

## 2. Provider driver：注册与释放

`packages/context-provider/src/driver.ts`：

- start 时解析 `directTools`，通过宿主 `tools.register()` 注册；`register()` 返回的 disposer 保存在 ProviderHandle。
- 被 `manifest.tools.deny` 命名的工具不注册。
- direct tools 注册失败或后续 MCP 启动失败时，已注册的工具/skills 全部回滚释放。
- stop 时先注销 direct tools，再释放 skills/MCP；Provider 失败重试、空闲回收和卸载复用同一生命周期。
- 没有 `tools` 服务时以 `tools-service-unavailable` 失败，不静默假成功。

## 3. context-mode 实现选择

Provider 行（`dsh-context-provider`）配置：

```ts
{
  providers: ['context-mode'],
  contextModeImplementation?: 'context-mode' | 'context-moon' // 缺省 = context-mode
}
```

### 默认：context-mode

- 所有平台默认都是上游 `context-mode@2.2.24`：`scope: "session"`、stdio MCP（npx），保留 Node direct runtime 描述和 `tools.deny: ['ctx_upgrade', 'ctx_doctor']`。
- 工具名、MCP server 名、会话生命周期和现有配置不变。

### 可选：context-moon

- 仅 Windows x64 / Linux x64；其他平台的选项由 catalog 省略，保存接口拒绝 `context-moon`，手工配置也会回退默认实现。
- `scope: "global"`；不声明 `mcp`，不声明 Node `direct`；`directTools` 由 `packages/context-provider/src/context-moon-tools.ts` 提供 9 个工具。
- 工具对外名称沿用 bundle 的历史名称：`mcp__context-mode__ctx_*`。它们是宿主 `tools.register()` 直接注册的工具，不经过 MCP；保留这个前缀是为了让现有提示、`context-tool-output` 的 `ctx_index`/`ctx_search` 指针、read-deny 的 `ctx_execute` 建议以及工具可见性逻辑继续工作。
- 直接模式不再设置 `tools.deny`，因此 9 个工具（包括 `ctx_upgrade`、`ctx_doctor`）都可见，和 context-moon 的伴生插件一致。

每次工具调用执行：

```text
context-moon tool --agent dsh --name <ctx_tool> --session <exec.agent.id> --cwd <cwd>
```

stdin 传工具参数 JSON，stdout 读取 `{ text, isError }`。`cwd` 优先取宿主的 `workingDirectory.ensure(agent)`，再回退到 agent/session 字段；`CONTEXT_MOON_BIN` 可覆盖二进制路径。这个 CLI 只是到 context-moon 共享 daemon 的短命桥，Provider 不再为每个会话启动 MCP 进程。

### 配置入口与 UI

- Provider 详情页新增「实现方式」：`Context Mode（上游 MCP，默认）` / `Context Moon（原生直注册工具）`；不支持的平台只显示默认项。
- 保存接口：`POST /context-engineering/api/providers/implementation?providerId=context-mode&value=context-moon|context-mode`。保存前/后停止活动 Provider，写入 Provider 行配置；`context-mode` 时删除该 key，保持默认。
- catalog 的 `context-mode` 条目带当前 `implementation` 和 `implementationOptions`；title、scope、version、`hasMcp` 等随所选实现变化。
- Provider 注册时 `findBuiltinProviderPack(id, contextModeImplementation)` / `contextModeProviderPack(implementation)` 选择 pack；`contextModeImplementationSupported` 与 `contextModeDistribution(platform, arch, implementation)` 由 `packages/context-core/src/context-mode.ts` 提供。

## 4. 兼容性

- `context-tool-output` 的 hook runner 每次调用读取当前 `context-provider` 的 registry：`directTools` pack → `context-moon`，否则 `context-mode`；它不再固定使用某个平台分发。session id 仍来自 bundle，和直接工具使用的 `exec.agent.id` 一致。
- Context Mode 会话 hooks 仍使用 `hook --agent claude-code`；两种实现都支持该协议。
- `context-tool-output` 不需要换工具名：指针仍指向 `mcp__context-mode__ctx_search`，read-deny 仍建议 `mcp__context-mode__ctx_execute`；工具执行时由当前 Provider 工具处理。
- 不再安装 context-moon 的 `hosts/dsh` 伴生插件，否则 `ctx_*` 会重复注册。
- 目前仍是 CLI 桥，不是直接 daemon RPC；后续可在不改变 Provider/工具接口的前提下替换成 RPC client。

## 5. 验证与边界

- `pnpm build`、`pnpm typecheck` 通过；全量测试 **170 pass / 0 fail**：provider-sdk 5 pass（directTools 校验与保留）、provider 30 pass（global direct tools 注册/注销、deny 过滤、默认/context-moon 配置选择、内置 context-moon 9 工具工厂）、core 13 pass（默认上游与可选 context-moon 分发）、tool-output 15 pass、bundle 11 pass（实现选择接口）。
- 用 native `context-moon.exe` 直接调用 `createContextMoonDirectTools` 验证：返回 9 个工具，`ctx_stats`、`ctx_index`、`ctx_search` 均经 `context-moon tool --agent dsh` 访问共享数据；使用 `CONTEXT_MODE_DATA_DIR` 隔离。
- 未做真实 DSH Agent 回合的完整 E2E（Provider 在宿主 tools registry 中注册后由模型调用）；Windows/Linux arm64、macOS 不支持 context-moon 原生包，保持默认上游。
- Provider 选择 `context-moon` 后 scope 会显示为 global；这是直接注册全局工具的结果。
