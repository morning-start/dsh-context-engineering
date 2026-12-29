# @morning-start/dsh-context-sdk

Context Engineering 的统一上下文契约 SDK。它只导出类型、校验和运行包装，不依赖 DSH、存储实现或任何内置策略。

核心类型：

- `ContextItem`：模型可见的上下文项，带来源、类型、token、优先级、scope、provenance 和 recoverable；
- `ContextProposal`：策略返回的 add/replace/remove/reorder/annotate 操作；
- `ContextStorePort`：按稳定 id 读写的存储端口；
- `ContextBudget` / `ContextTrace`：预算与运行追踪；
- `ContextStrategy`：策略定义与 `plan` 入口。

策略只提交 proposal；校验、预算裁决、single-writer 和 commit 都属于核心。

## 发布

本包从 M2a 起不再是 `private`，并声明 `publishConfig.access = "public"`。本机已验证：

```text
pnpm --filter @morning-start/dsh-context-sdk pack --pack-destination tmp
```

可以产出 `morning-start-dsh-context-sdk-0.1.0.tgz`；实际 npm publish 尚未执行。
