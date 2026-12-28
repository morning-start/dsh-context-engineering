# @morning-start/dsh-context-provider-sdk

上下文 Provider 作者面向的契约 SDK：

- `ProviderManifest` / `ProviderPack`、`defineProviderManifest` / `defineProviderPack` / `validateProviderManifest`
- `ProviderDirectTool` / `ProviderDirectTools`：`ProviderPack.directTools` 声明直接注册到宿主 tools registry 的模型工具；只允许 `global` scope，数组或工厂函数
- `ProviderScope`：`global | project | session | skills`
- 作用域 × 传输约束：`streamable-http` 只允许 `global`；`project` / `session` 只允许 `stdio`；`skills` 不允许声明 `mcp`
- `requires` / `permissions` / `skills` 的声明校验

边界：不 import 宿主、不负责发现/启动/回收、不含内置 Provider。
