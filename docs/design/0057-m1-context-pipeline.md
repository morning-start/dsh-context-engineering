# 0057 · M1：Context 契约与工具输出垂直切片

- 日期：2026-12-28
- 状态：已完成
- 范围：按 [0056](0056-context-engineering-framework.md) 的 M1 实现最小上下文契约、共享 Store、核心策略管线，并接通工具输出到 Store/检索的第一条完整链路；不迁移压缩、记忆和社区加载器。
- 结论：`ContextItem / Store / Budget / Proposal / Trace` 已有可运行实现；工具输出可以通过 `contextStore` opt-in 配置进入「原文入 Store → 策略 proposal → 核心预算/commit → pointer → `context_retrieve`」链路。旧截断和 Context Mode 仍是默认回退。

## 1. 新增包

### `sdk/context-sdk`

公开的公共契约包（当前仍为 `private`，M2 再发布）：

- `ContextItem`：id、source、kind、content、tokens、priority、scope、provenance、derivedFrom、recoverable、retention、metadata；
- `ContextProposal`：`add / replace / remove / reorder / annotate` 五种操作；
- `ContextStorePort`：`put / get`；
- `ContextBudget` / `ContextTrace`；
- `ContextStrategy` / `runContextStrategy`：策略 `plan` 只返回 proposal，失败被隔离；
- `defineContextStrategy`、`validateContextItem`、`validateContextProposal` 等契约校验。

策略的 `plan` 不持有 session 写入权；核心决定是否 commit。

### `packages/context-store`

- `InMemoryContextStore`：测试和自定义宿主；
- `FileContextStore`：一个 item 一个 JSON 文件，文件名是 id 的 SHA-256，因此 id 中的 `../` 等片段不会造成路径穿越；
- 默认路径：`<DSH_HOME>/context-engineering/context-store`。

M1 只实现 `put/get`；检索索引、去重、TTL/retention 留给后续里程碑。

## 2. `context-core` 策略管线

新增 `ContextPipeline`（`createContextPipeline`）：

```text
策略.plan(context, ports) -> ContextProposal
core: proposal 校验 -> 预算裁决 -> commit -> trace
```

一次 `run` 的流程：

1. 按 stage 选择注册策略，按 `order` 升序；
2. recoverable 原始 item 先写入 Store；
3. 策略逐个运行，proposal 经操作校验；
4. 检查 token 预算（`limitTokens - reserveTokens`）；
5. 仅当全部校验通过后替换 items；派生项写入 Store；
6. 返回 `ContextRunResult` 和 trace；策略失败、无效 proposal、超预算或 Store 失败都回退到原始 items。

`ContextCore` 增加 `context` 属性；DSH 插件默认注入文件 Store，并注册 `context_retrieve` 工具。`context_retrieve` 只读、按当前 session scope 隐藏跨会话 item；缺少参数、无 session、未命中、跨会话都有明确 envelope。

## 3. 工具输出接入

`context-tool-output` 新增配置：

```ts
{
  contextStore?: {
    enabled?: boolean                 // 默认 false
    minChars?: number                 // 默认 4096
    previewChars?: number             // 默认 500
    maxInlineTokens?: number          // 默认 1200
    excludeTools?: string[]           // 默认 [context_retrieve, context_restore]
  }
}
```

行为：

- `enabled=true` 且输出达到 `minChars` 时，先构造 `tool-output` item 交给核心管线；
- 内置策略 `tool-output-context-store`（stage `tool-output`）把大输出替换为短指针：原文留在 Store，模型看到 `context_retrieve {"id":"..."}` 与预览；
- 指针文本、预算和 trace 都由核心管线处理；
- 小输出、策略失败、Store 失败或未启用时，继续走现有 `truncate` / Context Mode 管线；
- `context_retrieve` / `context_restore` 的结果默认不被再次存成指针，避免 retrieve 循环。

插件通过 `ctx.effect` 注册/释放策略；`context-core` 注册 `context_retrieve`。当前配置只能通过 row/profile config 设置，尚无设置页字段。

## 4. 验证

- `pnpm build`：通过；
- `pnpm typecheck`：通过；
- `pnpm -r --if-present test`：**187 pass / 0 fail**；
  - context-sdk 4、context-store 3、context-core 20、context-tool-output 18；
  - 原有 compression 40、memory 40、provider 30、bundle 11、其余四个 SDK 21；
- 真实 headless 入口（mock OpenAI，provider 行关闭）：
  - 命令：`dsh --profile sb-headless --patch tmp/m1-tool-output-overlay.yml --json 'M1_TOOL_PROBE'`
  - 工具结果变成 `[context-store] read output was saved as ...`；
  - 模型调用 `context_retrieve`，最终输出 `M1_RETRIEVE_OK marker=M1_ORIGINAL_MARKER originalChars=2032`；
  - 说明：该 smoke 在第一次运行时暴露并修复了 retrieve 循环；为绕过既有 `context-provider` 的 `scope.ctx.tools` 报错，overlay 暂时禁用了 provider 行。

## 5. 已知边界

- `contextStore.enabled` 默认关闭，旧行为不变；还没有 bundle 设置页控件；
- Store 没有检索/索引、TTL、压缩字节存储优化；`context-sdk` 仍是 private；
- 压缩、记忆还没有迁到 `ContextPipeline`，也没有跨来源全局预算；
- `context-tool-output` 目前只对“大输出替换为指针”这一种策略做了真实接入，未实现按内容类型选择的 JSON/日志 codec；
- 开启 `context-provider` 的 headless E2E 未验证：当前宿主版本会在 provider 的 `scope.ctx.tools` 访问处报 `cannot get property "tools" without inject`，这是既有 Provider 路径问题，未在本里程碑修改；
- 真实 smoke 使用的 Store 中会累积 item，尚无清理策略。

## 6. 下一步

1. M2：发布 `context-sdk`，补策略包 manifest/loader、示例包和 conformance；
2. 给 `ContextPipeline` 增加跨来源预算、搜索/索引和 retention；
3. 用同一个管线迁移压缩/记忆，再接 Context Mode / Headroom adapter；
4. 单独修复并验证 `context-provider` 的 scope/tools 注入问题，恢复 provider 开启状态下的真实 E2E。
