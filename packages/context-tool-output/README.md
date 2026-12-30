# @morning-start/dsh-context-tool-output

Context Engineering 的工具输出核心（host-independent，不依赖 DSH 插件上下文、宿主 hook 或工具）：

- `truncateOutput(text, { maxChars, maxLines, mode })`：先按行、再按字符截断；`mode: head | tail | head-tail`；带省略标记
- `ToolOutputPipeline`：按 `order` 升序执行拦截器；单个拦截器抛错只记录并跳过
- `createToolOutputService({ config, pipeline?, contextPipeline? })`：`contextToolOutput` 服务本体；内置 `truncate` 拦截器（order 100），默认 `maxChars: 40000` / `maxLines: 2000` / `head-tail`；扩展方通过 `registerInterceptor({ id, order, intercept })` 接入
- 运行统计（`status().stats`）：`processed` / `changed` / `errors` / `savedChars`，供 bundle 状态接口查看
- **Context Store 垂直切片（可选，默认关）**：`contextStore` 启用后，大输出先由 `context-core` 的策略管线保存原文并替换为 `context_retrieve` 指针；小输出、策略失败、Store 失败仍回退到截断/Context Mode。默认排除 `context_retrieve` / `context_restore`，避免把恢复结果再次存成指针
- `createToolOutputContextStrategy({ minChars?, previewChars? })`、`TOOL_OUTPUT_CONTEXT_STAGE`、`TOOL_OUTPUT_CONTEXT_STRATEGY_ID`：注册到共享 `ContextPipeline` 的 `tool-output` 阶段策略

不写会话历史、不写 claim store；与历史压缩不争 writer。

## DSH 接线

`tools/post-execute` waterfall（`createToolPostExecuteHook`）、`tools/pre-execute` 整文件大读取拒绝（`createReadDenyHook`）、Context Mode 外置拦截器（`createContextModeIndexInterceptor`）、Context Mode hook runner 与会话 hooks（`createContextModeSessionHooks`）、session phase，以及 `contextToolOutput` 服务与 `contextStore` 策略的注册、`ctx.inject`/`on`/`effect` 语义都在 `@morning-start/dsh-context-dsh-adapter` 的 `src/tool-output/*` 与 `src/rows/tool-output.ts`；bundle 的 `./tool-output` 子路径导出该 row（`name` / `inject` / `apply` 及上述 helper）。

## Context Mode 前置条件

需要先通过 `context-provider` 启用 `context-mode`（或宿主自己的 MCP 配置）并让 `ctx_index` / `ctx_search` 可调用，且 `contextMode.serverName` 与工具名一致（默认 `context-mode`）。未配置实现时，受支持平台检测到 context-moon 二进制就默认用其直接注册的 9 个 `ctx_*` 工具，否则回退上游 MCP；hooks 跟随同一解析。row 注册时用 `ctx.inject(['tools'])` 等待 tools 服务，避免因服务晚激活而静默漏注册。

## 配置

传给 service / row 的 config：

```ts
{
  truncate?: { enabled?: boolean, maxChars?: number, maxLines?: number, mode?: 'head' | 'tail' | 'head-tail' },
  hook?: { enabled?: boolean, excludeTools?: string[] },  // 默认 enabled: true；excludeTools 里的工具名不经过管线
  contextMode?: {
    enabled?: boolean,                 // 默认 false；需先挂载提供 ctx_index/ctx_search 的 MCP server
    serverName?: string,               // 默认 'context-mode'
    replaceTriggerBytes?: number,      // 默认 4096
    errorPreviewChars?: number,        // 默认 300
    readDenyBytes?: number             // 默认 16384；超过此大小的整文件 read 被拒绝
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
