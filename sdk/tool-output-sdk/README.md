# @morning-start/dsh-context-tool-output-sdk

工具输出拦截器作者面向的契约 SDK：

- `ToolOutputInterceptor`：`id`、可选 `version` / `title` / `description`、`order`、单次 `intercept(input)`
- `ToolOutputInput`：`toolName`、`text`、可选 `meta`
- `ToolOutputResult`：替换后的 `text`、可选 `changed`、`notes`；返回 `null` / `undefined` / `void` 表示不改
- `defineToolOutputInterceptor` / `validateToolOutputInterceptor`
- `runToolOutputInterceptor`：捕获抛错并校验单次结果，返回 `{ ok: true, result } | { ok: false, reason, message }`
- `validateToolOutputResult`

边界：SDK 只负责一个工具结果在拦截器里的契约与单次调用，不包含 `ToolOutputPipeline`、截断器、Context Mode、`tools/post-execute` hook 注册，也不写 session 历史或 claim store。生命周期由宿主/引擎拥有：注册、排序、按 order 运行、错误隔离、卸载。
