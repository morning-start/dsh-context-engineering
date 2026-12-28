# @morning-start/dsh-context-strategy-loader

把社区策略包加载进 `ContextPipeline`。不依赖 context-core，只要求注册对象提供 `registerStrategy(strategy)`。

包模块导出 `contextStrategyPackage`（或 default）：

```ts
export const contextStrategyPackage = {
  manifest: { id: 'acme-pack', title: 'Acme pack', version: '0.1.0' },
  strategies: [/* defineContextStrategy(...) */],
}
```

API：

- `loadContextStrategyPackage(specifier, options?)`：加载一个包；失败返回 envelope，不抛错；
- `loadContextStrategyPackages(specifiers, options?)`：逐个加载，失败隔离；
- `registerContextStrategyPackages(pipeline, specifiers, options?)`：加载并逐策略注册，重复 id/坏策略不影响其它策略；
- `validateContextStrategyPackage(value)`：conformance 校验。

`specifier` 支持包名、绝对/相对路径、`file:`/`data:` URL。相对路径基于 `options.baseDir`（默认 `process.cwd()`）；裸包名按 Node 解析规则解析。
