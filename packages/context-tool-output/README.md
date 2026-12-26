# @morning-start/dsh-context-tool-output

Context Suite 的 row 5（可选，控制面），提供 `contextToolOutput` 服务：

- `truncateOutput(text, { maxChars, maxLines, mode })`：先按行、再按字符截断；`mode: head | tail | head-tail`；带省略标记
- `ToolOutputPipeline`：按 `order` 升序执行拦截器；单个拦截器抛错只记录并跳过
- 内置 `truncate` 拦截器（order 100），默认 `maxChars: 40000` / `maxLines: 2000` / `head-tail`
- 扩展方通过 `registerInterceptor({ id, order, intercept })` 接入

不写会话历史、不写 claim store；与历史压缩不争 writer。

## 当前未接线

v0 **没有**注册 DSH 工具调用钩子（工具输出拦截还没接上宿主），也**没有**把大输出外置到 Context Mode 索引；这些在从 `dsh-context-enhance` 迁移 `builtin/pipelines/` 时接上。

配置：`{ truncate?: { enabled?, maxChars?, maxLines?, mode? } }`。
