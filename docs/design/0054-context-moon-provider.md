# 0054 · context-mode Provider 切换到 context-moon（Windows x64）

> 更新（2026-12-28）：context-moon 已停止 npm 发布，改为 GitHub Releases 原生二进制；bundle 现在默认仍用上游 context-mode，可在 context-mode 配置里可选切换到 context-moon（Windows x64 / Linux x64，直接注册工具），见 [0055](0055-direct-tool-provider.md)。本文的 npm / 每会话 MCP 描述保留为历史记录。
>
> 更新（2026-12-29）：默认实现改为“支持的平台且检测到 context-moon 二进制时优先 context-moon，否则上游 MCP”，见 [0090](0090-context-moon-default.md)。

- 日期：2026-12-27
- 触发：确认当前项目的 `context-mode` 能否改用 [morning-start/context-moon](https://github.com/morning-start/context-moon) 的实现。
- 结论：可以。`context-moon@0.1.0` 是 Context Mode 的 drop-in replacement，保留 `context-mode` 调用名、MCP server 名、9 个 `ctx_*` 工具和 `~/.context-mode` 数据格式。npm 发布的 0.1.0 来自仓库提交 `4b085f7`；仓库 master 的 `d8b087d` 之后只追加了发布文档。采用 npm 发布物作为安装源，不直接把 GitHub URL 填进 npx。

## 1. 分发选择（单一来源）

`packages/context-core/src/context-mode.ts` 提供 `contextModeDistribution(platform, arch)`：

| 平台 | 实现 | 包 | 入口 | Node 最低版本 |
| --- | --- | --- | --- | --- |
| `win32` / `x64` | `context-moon` | `context-moon@0.1.0` | `bin/context-mode.js` | 18.0.0 |
| 其他平台 | 上游 `context-mode` | `context-mode@2.2.24` | `cli.mjs` | 24.15.0 |

原因：`context-moon@0.1.0` 的 package.json 只有 `os: ["win32"]`、`cpu: ["x64"]`，二进制包也只带 `bin/win32-x64/context-moon.exe`。保留上游回退，避免 macOS/Linux/Windows arm64 被这次切换破坏。

## 2. 接线

- `packages/context-provider/src/builtins.ts`：内置 `context-mode` provider 的 title/version/package/entry/minVersion，以及 MCP 的 npx package spec 全部来自 `contextModeDistribution`。provider id 仍为 `context-mode`，serverName 仍为 `context-mode`，`tools.deny` 仍为 `ctx_upgrade` / `ctx_doctor`，现有配置与工具前缀不变。
- `packages/context-tool-output/src/context-mode-hooks.ts`：hook runner 使用同一个 `contextModeDistribution`，因此 hook 与 MCP 不会落到不同实现或不同版本。
- 没有加入 context-moon 的 `hosts/dsh` 伴生插件：它直接注册 9 个 `ctx_*` 工具，与本 bundle 的 provider 生命周期/工具可见性会重复；这里走现有 Provider → stdio MCP 路径。
- 没有改成 context-moon 的自定义共享 daemon RPC provider：context-moon 文档明确该 DSH Provider 路线尚未实现。当前切换仍保留每会话 stdio MCP 薄桥与 npx wrapper，但底层引擎已经是 context-moon 的共享 daemon。

## 3. 实测兼容性

2026-12-27 用 node v24.22.3 直接运行 `context-moon@0.1.0` 的 npm 包验证：

- `--version` 输出 `context-moon 0.1.0`。
- MCP `initialize` 返回 `serverInfo.name = context-mode`、`version = 0.1.0`；`tools/list` 包含 9 个 `ctx_*` 工具；`ctx_index` 后 `ctx_search` 能检索到。
- `hook --agent claude-code` 的 `SessionStart` 输出 `hookSpecificOutput.additionalContext`，`UserPromptSubmit` 退出 0；与现有 `extractAdditionalContext` 解析路径一致。
- 测试隔离使用 `CONTEXT_MODE_DATA_DIR`，未污染用户 `~/.context-mode`。

## 4. 验证与边界

- `pnpm build`、`pnpm typecheck` 通过；全量测试 **166 pass / 0 fail**（新增 core 分发选择测试；provider 28 pass，tool-output 15 pass）。
- 未做真实 DSH Agent + context-moon provider 的完整回合 E2E；未验证 `ctx_execute`/`ctx_batch` 在 DSH 沙箱中的行为。
- 目前用 npx 的 Node wrapper；若目标是完全消除每会话 Node/MCP 桥，下一步应实现 context-moon 的 RPC provider driver，而不是继续改 package spec。
- GitHub 源码目录也可以通过 direct runtime override 指向本地 clone 的 `bin/context-mode.js` 使用；默认安装路径仍优先 npm，避免依赖 git 与手工构建。
