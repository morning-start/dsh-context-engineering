# @morning-start/dsh-context-store

Context Engineering 的共享上下文存储。保存 `ContextItem` 原文与派生项，按稳定 id 读取。

- `InMemoryContextStore`：测试与自定义宿主；
- `FileContextStore`：每个 item 一个 JSON 文件，文件名是 id 的 SHA-256，id 中的路径片段不会跳出 root；
- `defaultContextStorePath()`：`<DSH_HOME>/context-engineering/context-store`。

当前 M1 只提供 `put/get`；检索索引和内容寻址策略留给后续里程碑的 Store 后端。
