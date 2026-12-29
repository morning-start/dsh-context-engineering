# @morning-start/dsh-context-tool-output

Context Engineering 的 row 5（可选，控制面），提供 `contextToolOutput` 服务：

- `truncateOutput(text, { maxChars, maxLines, mode })`：先按行、再按字符截断；`mode: head | tail | head-tail`；带省略标记
- `ToolOutputPipeline`：按 `order` 升序执行拦截器；单个拦截器抛错只记录并跳过
- 内置 `truncate` 拦截器（order 100），默认 `maxChars: 40000` / `maxLines: 2000` / `head-tail`
- 扩展方通过 `registerInterceptor({ id, order, intercept })` 接入
- **DSH 钩子**：`tools/post-execute` waterfall。`next()` 返回 `kind: 'accept'` 且工具未被排除时，把文本块交给管线；有变化就替换文本块（保留图片等非文本块原始位置），无变化/非 accept 决策不动
- 运行统计（`status().stats`）：`processed` / `changed` / `errors` / `savedChars`，供 bundle 状态接口查看
- **Context Store 垂直切片（可选，默认关）**：`contextStore` 启用后，大输出先由 `context-core` 的策略管线保存原文并替换为 `context_retrieve` 指针；小输出、策略失败、Store 失败仍回退到截断/Context Mode。默认排除 `context_retrieve` / `context_restore`，避免把恢复结果再次存成指针。
- **Context Mode 外置（可选，默认关）**：`context-mode` 拦截器（order 50，先于 truncate）在文本超过 `replaceTriggerBytes` 时调用 `mcp__<serverName>__ctx_index` 索引全文，把工具结果替换成指向 `mcp__<serverName>__ctx_search` 的短指针；错误输出带首段预览。`ctx_index` 失败时只记录错误并跳过，truncate 仍会兜底。工具无 `agent`、来自同一个 MCP server 自身或未超过阈值时跳过。`context-moon` 直接注册的工具使用相同的 `mcp__context-mode__ctx_*` 名称，因此指针与建议不变
- **会话 hooks**：hook runner 每次调用都读取当前 `context-provider` 选中的实现：`context-mode`（默认，上游 MCP）或 `context-moon`（原生二进制）；两者共用同一 session id

不写会话历史、不写 claim store；与历史压缩不争 writer。

## Context Mode 前置条件

需要先通过 `context-provider` 启用 `context-mode`（或宿主自己的 MCP 配置）并让 `ctx_index` / `ctx_search` 可调用，且 `contextMode.serverName` 与工具名一致（默认 `context-mode`）。默认实现使用上游 MCP；`context-moon` 选项直接注册 9 个 `ctx_*` 工具。插件注册时用 `ctx.inject(['tools'])` 等待 tools 服务，避免因服务晚激活而静默漏注册。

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
  },
  contextStore?: {
    enabled?: boolean,                 // 默认 false
    minChars?: number,                 // 默认 4096
    previewChars?: number,             // 默认 500
    maxInlineTokens?: number,          // 默认 1200
    excludeTools?: string[]             // 默认 ['context_retrieve', 'context_restore']
  }
}
```
