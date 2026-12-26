# SDKs

按扩展者拆分的 SDK 目录。**SDK 不依赖宿主、不依赖引擎、互不依赖。**

| 包 | 目录 | 面向 |
|---|---|---|
| `@morning-start/dsh-context-compression-sdk` | `compression-sdk/` | 压缩算法作者：`defineCompressionAlgorithm`、settings schema、`runCompressionAlgorithm` |
| `@morning-start/dsh-context-memory-sdk` | `memory-sdk/` | 记忆/提取算法作者：`Claim`、`ClaimStorePort`、`defineMemoryExtractor` / `defineMemoryRecaller` |
| `@morning-start/dsh-context-provider-sdk` | `provider-sdk/` | MCP / CLI / skills Provider 作者：`ProviderManifest`、scope×transport 规则、`defineProviderPack` |

每个 SDK 都是独立 npm 包（`workspace:^` 引用），自带 `README.md` 与 `node --test` 契约测试。
