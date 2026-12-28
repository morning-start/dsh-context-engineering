# 0067 · M3e：注入来源配额

- 日期：2026-12-28
- 状态：M3e 完成；跨来源预算仍缺 RAG 与 tool-output 的每步预算
- 范围：core 的注入配额配置、merge 层配额裁决、预算账本按来源类别记账，memory recall 按 memory 配额裁剪。

## 1. 配额配置

`CoreConfig` 增加：

```ts
injectionQuotas?: Readonly<Record<string, number>>
```

键是注入类别，由注入的 `message.source.kind` 推导：

| `source.kind` | 类别 |
|---|---|
| `dsh-context-memory` | `memory` |
| `dsh-context-compression` | `compression` |
| `dsh-context-tool-output` | `tool-output` |
| `dsh-context-<name>` | `<name>` |
| 其他字符串 | 原样 |

新增 `injectionCategoryOf(sourceKind)` 做这层映射。负值、非数字、空键会被忽略；配额与总预算同时生效，先到先限。

```json
{
  "injectionBudgetTokens": 4000,
  "injectionQuotas": { "memory": 800, "compression": 1200 }
}
```

没有配置的类别不设上限，只受总预算约束。

## 2. merge 层裁决

`mergeInjections(inputs, { budgetTokens, quotas })` 在 priority 排序、slot 去重之后，依次检查：

1. 总预算：`total + tokens > budgetTokens` → 丢弃，`reason: 'budget'`；
2. 类别配额：`categoryTotal + tokens > quota` → 丢弃，`reason: 'quota'`。

配额裁决发生在 priority 排序之后，所以同一类别里高优先级注入先占用配额。超配额的注入整条丢弃，不切半条。

## 3. 预算账本

`ContextBudgetLedger` 增加配额视角：

- `remainingTokens(category?)`：不传类别返回全局剩余；传类别且该类有配额时返回 `min(全局剩余, 类别剩余)`；
- `spend(source, tokens, category?)`：同时受总预算与类别配额约束；
- `snapshot()` 增加 `byCategory` 与 `quotas`。

`runPhases` 按每条注入的类别分别记账（而不是整个 phase 一个总数），所以同一 phase 里先到的高优先级注入能占满配额，后面的被拒绝；后续 phase 看到的 `remainingTokens(category)` 反映真实剩余。最终 `mergeInjections` 仍用同一份配额做最后裁决。

## 4. Memory recall

`memory:recall` phase 改为：

```ts
const remaining = context.budget?.remainingTokens('memory')
const recallBudget = remaining !== undefined
  ? Math.min(config.recallBudgetTokens, remaining)
  : config.recallBudgetTokens
```

即 memory 自己的 `recallBudgetTokens` 与 core 的 `injectionQuotas.memory` 同时生效，取更小的那个。

## 5. 验证

- core：26 pass（新增 2 条：merge 配额裁决、账本类别视角）；
- memory：43 pass（新增 1 条：core 配额限制 memory 注入）；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**202 pass / 0 fail**；
- `git diff --check`：通过。

## 6. 边界

- 配额只覆盖 pre-step 注入；history 的压缩替换和 tool-output 的 `maxInlineTokens` 仍是各自边界的预算，尚未进入同一份账本；
- RAG 还没有 adapter，`rag` 只是一个保留类别名；
- 配额目前只走 core 配置（profile patch），设置页未提供控件；
- token 仍是 3 字符/1 token 的估算，不是真实 usage。
