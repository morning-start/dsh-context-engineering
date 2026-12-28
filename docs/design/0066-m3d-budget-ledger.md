# 0066 · M3d：pre-step 预算账本

- 日期：2026-12-28
- 状态：M3d 完成；完整跨来源预算仍未完成
- 范围：core 的 pre-step phase 预算账本、`PhaseReport.budget`、memory recall 按剩余预算裁剪。

## 1. 预算账本

新增：

```ts
interface ContextBudgetLedger {
  readonly limitTokens: number
  readonly usedTokens: number
  remainingTokens(): number
  spend(source: string, tokens: number): boolean
  snapshot(): ContextBudgetSnapshot
}
```

`runPhases` 每次运行创建 ledger，并在每个 phase 返回 injections 后：

1. 用 `mergeInjections` 估算该 phase 注入的 tokens；
2. 调用 `budget.spend(phase.id, tokens)`；
3. 把 ledger 作为 `PreStepRunContext.budget` 传给后续 phase；
4. 在 `PhaseReport.budget` 返回最终快照。

最终 `mergeInjections` 仍负责真正的保留/丢弃决策。账本提供的是“到当前 phase 为止已经占用了多少注入预算”的共享视角。

## 2. Memory recall

`recallInjection` 增加可选 `budgetTokens`：

```ts
recallInjection(query, scopeKey, sessionId, evidenceBySeq, resolver, budgetTokens)
```

`memory:recall` phase 使用：

```text
min(config.recallBudgetTokens, context.budget.remainingTokens())
```

如果剩余预算 ≤ 0，phase 不产生注入。

## 3. 验证

- core：24 pass，新增账本测试；
- memory：42 pass，既有 recall budget 测试继续通过；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**199 pass / 0 fail**；
- `git diff --check`：通过。

## 4. 边界

这不是完整的 M3 统一预算：

- tool-output 的 `maxInlineTokens` 仍是每结果独立预算；
- compression policy / surface replacement 还未接入 ledger；
- RAG 还没有实际 adapter；
- token 估算仍主要依赖 heuristics，不是宿主真实 usage 的逐项分摊；
- 真实 headless 的预算裁剪未验证。
