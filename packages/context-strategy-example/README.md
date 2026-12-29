# @morning-start/dsh-context-strategy-example

一个独立社区策略包示例，不依赖 `context-core`：

- 导出 `contextStrategyPackage`，带 `manifest` 与 `strategies`；
- 策略 `tool-output-secret-redaction` 只通过 bundle 的 `./sdk` 公开契约定义；
- 由 `context-strategy-loader` 从包路径加载后注册进 `ContextPipeline`。

它演示社区包的最小形状：一个 manifest、一个策略、一个 `plan`；策略只提交 proposal，不直接写 session。
