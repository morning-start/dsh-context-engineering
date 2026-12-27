# @morning-start/dsh-context-tool-output

Context Suite 的 row 5（可选，控制面），提供 `contextToolOutput` 服务：

- `truncateOutput(text, { maxChars, maxLines, mode })`：先按行、再按字符截断；`mode: head | tail | head-tail`；带省略标记
- `ToolOutputPipeline`：按 `order` 升序执行拦截器；单个拦截器抛错只记录并跳过
- 内置 `truncate` 拦截器（order 100），默认 `maxChars: 40000` / `maxLines: 2000` / `head-tail`
- 扩展方通过 `registerInterceptor({ id, order, intercept })` 接入
- **DSH 钩子**：`tools/post-execute` waterfall。`next()` 返回 `kind: 'accept'` 且工具未被排除时，把文本块交给管线；有变化就替换文本块（保留图片等非文本块原始位置），无变化/非 accept 决策不动
- 运行统计（`status().stats`）：`processed` / `changed` / `errors` / `savedChars`，供 suite 状态接口查看
- **Context Mode 外置（可选，默认关）**：`context-mode` 拦截器（order 50，先于 truncate）在文本超过 `replaceTriggerBytes` 时调用 `mcp__<serverName>__ctx_index` 索引全文，把工具结果替换成指向 `mcp__<serverName>__ctx_search` 的短指针；错误输出带首段预览。`ctx_index` 失败时只记录错误并跳过，truncate 仍会兜底。工具无 `agent`、来自同一个 MCP server 自身或未超过阈值时跳过
- **会话 hooks**：hook runner 与 `context-provider` 使用同一分发选择：Windows x64 为 `context-moon@0.1.0`，其他平台为 `context-mode@2.2.24`

不写会话历史、不写 claim store；与历史压缩不争 writer。

## Context Mode 前置条件

需要先通过 `context-provider`（或宿主自己的 MCP 配置）挂载提供 `ctx_index` / `ctx_search` 的 MCP server，并让 `contextMode.serverName` 与服务名一致（默认 `context-mode`）。插件注册时用 `ctx.inject(['tools'])` 等待 tools 服务，避免因服务晚激活而静默漏注册。

配置：

```ts
{
  truncate?: { enabled?: boolean, maxChars?: number, maxLines?: number, mode?: 'head' | 'tail' | 'head-tail' },
  hook?: { enabled?: boolean, excludeTools?: string[] },  // 默认 enabled: true；excludeTools 里的工具名不经过管线
  contextMode?: {
    enabled?: boolean,                 // 默认 false；需先挂载提供 ctx_index/ctx_search 的 MCP server
    serverName?: string,               // 默认 'context-mode'
    replaceTriggerBytes?: number,      // 默认 4096
    errorPreviewChars?: number         // 默认 300
  }
}
```
