# @morning-start/dsh-context-tool-output

Context Suite 的 row 5（可选，控制面），提供 `contextToolOutput` 服务：

- `truncateOutput(text, { maxChars, maxLines, mode })`：先按行、再按字符截断；`mode: head | tail | head-tail`；带省略标记
- `ToolOutputPipeline`：按 `order` 升序执行拦截器；单个拦截器抛错只记录并跳过
- 内置 `truncate` 拦截器（order 100），默认 `maxChars: 40000` / `maxLines: 2000` / `head-tail`
- 扩展方通过 `registerInterceptor({ id, order, intercept })` 接入
- **DSH 钩子**：`tools/post-execute` waterfall。`next()` 返回 `kind: 'accept'` 且工具未被排除时，把文本块交给管线；有变化就替换文本块（保留图片等非文本块原始位置），无变化/非 accept 决策不动
- 运行统计（`status().stats`）：`processed` / `changed` / `errors` / `savedChars`，供 suite 状态接口查看

不写会话历史、不写 claim store；与历史压缩不争 writer。

## 尚未迁移

大输出的 Context Mode 外置（调用 MCP `ctx_index` 并把输出替换成搜索指针）还没迁移；当前只有截断与自定义拦截器管线。

配置：

```ts
{
  truncate?: { enabled?: boolean, maxChars?: number, maxLines?: number, mode?: 'head' | 'tail' | 'head-tail' },
  hook?: { enabled?: boolean, excludeTools?: string[] }  // 默认 enabled: true；excludeTools 里的工具名不经过管线
}
```
