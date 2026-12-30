# 0080 · 自动压缩策略能力迁移（opt-in）

日期：2026-12-29

## 决策

用户确认旧 forge 的算法本体已经全部迁入，并选择**只补自动压缩策略能力，保留当前 0.1.0 的默认值**。因此本轮迁入增长闸、硬顶、最小步数、每算法 `autoTrigger` 和按会话持久化的自动状态，但不把旧 forge 的默认数字直接设为新默认。

默认行为保持不变：`growthFloorTokens = 0` 关闭增长闸，`minStepsBetween = 0` 关闭步数闸；`ceilingRatio` 只有在增长闸实际启用且存在上一条增长基线时才会产生硬顶放行效果。`triggerRatio` / `targetRatio` / `retainRatio` / `yieldRatio` / `cooldownMs` 的默认值不变。

## 策略字段

| 字段 | 默认 | 说明 |
| --- | --- | --- |
| `ceilingRatio` | `0.50` | 增长闸未满足但压力达到该比例时放行；增长闸关闭时无效果 |
| `growthFloorTokens` | `0` | 增长闸绝对上限；`0` 关闭增长闸 |
| `growthFloorRatio` | `0.05` | 窗口缩放比例；`0` 关闭缩放，只用绝对上限 |
| `minStepsBetween` | `0` | 两次自动尝试之间最少 pre-step 数；`0` 关闭 |

有效增长闸为 `min(绝对上限, ceil(windowTokens × growthFloorRatio))`，与旧 forge 相同。`autoTrigger.growthFloorTokens` 只覆盖绝对上限，比例仍取策略值。

判定顺序保持当前安全边界并加入新闸：disabled → usage 不可用 → 宿主 compaction 可用的高水位让路 → 有效压力阈值 → 最小步数 → 时间冷却 → 增长闸（未满足且未到硬顶）→ triggered。达到 `ceilingRatio` 时增长闸放行并记录 `ceilingBypassed`。最小步数和时间冷却都满足后才进入增长闸。

策略仍要求 `0 < retainRatio < targetRatio < triggerRatio < yieldRatio <= 1`；新增字段只做类型/范围校验，没有额外改动既有策略关系。

## 每算法 autoTrigger

压缩算法描述符可以声明：

```ts
autoTrigger?: {
  pressureThreshold?: number // (0,1)
  growthFloorTokens?: number // 非负整数
}
```

SDK 校验这两个字段，注册表 summary 透传原始 `autoTrigger`。自动路径使用当前选中算法的 `pressureThreshold` 覆盖 `policy.triggerRatio`，使用其 `growthFloorTokens` 覆盖绝对增长闸；手动压缩不走这些闸。

## 自动状态

每个会话的自动状态持久化在同一个 `CompressionStateStore` 的 `auto-policy:v1` key 下，文件宿主写入 `<DSH_HOME>/context-engineering/compression/state.json`。状态包含：

`autoRuns`、`stepsSinceLast`、`tokensGrownSinceLast`、`consecutiveNoBenefit`、`baselinePromptTokens`、`windowTokens`、`lastRunAt`、`lastOutcome`。

- 每次有效 `agent/pre-step` 自动调用先 `stepsSinceLast + 1`，并按 baseline 计算新增 token。
- 一次真正进入压缩尝试的调用（成功或可记账失败）会 `autoRuns + 1`、清零步数与增长、把 baseline 更新为本次压缩前的 `promptTokens`；`not-enough-net-saving` 等记一次无收益，`consecutiveNoBenefit` 只作诊断，不单独触发挂起。
- 规划失败、写者冲突、不可用会话等不改变运行基线。
- 宿主 compaction 新 epoch 会清空自动状态（`auto-policy:v1`）、内存冷却和 HS 摘要树，避免交接后仍被旧增长基线卡住。

会话 read model 的 `compression.autoState` 暴露该状态；Context 会话卡展示自动运行次数、当前步数和距上次增长。设置页和选择面详情新增四个策略输入，中英文标签：`硬顶比例` / `Hard ceiling ratio`、`增长闸 (tokens)` / `Growth floor (tokens)`、`增长闸窗口比例` / `Growth floor (window ratio)`、`两次自动压缩最少步数` / `Minimum steps between auto runs`。

## 与旧 forge 的关系

要近似旧 forge 的 standard 数值，可手动设置：

```text
ceilingRatio = 0.50
growthFloorTokens = 40000
growthFloorRatio = 0.05
minStepsBetween = 5
cooldownMs = 0
```

但这不是自动默认值。仍有两类有意未迁：

- 旧 forge 的模型算法准入（`modelAlgorithmsAllowed`）、单次超时、`maxDropRatio` / `minRetainRatio` 和三档预设；当前仍使用现有 net-saving 与 `targetRatio` 语义。
- 当前 `yieldRatio` 只在宿主确实提供 compaction 时生效；旧 forge 的无条件让路没有恢复。默认 DSH Web 继续禁用 `compaction-basic`，该组合下 `hostCompaction=false`，长期旧 digest 摘要栈的收拢限制仍在。

`keepRecentTurns` / `tailProtectMessages` 继续只作旧配置解析兼容，尾部仍由 `retainRatio` 决定。

## 验证

确定性测试覆盖：策略默认不因新字段改变、增长闸/硬顶/最小步数顺序、每算法阈值的 SDK 校验与 summary、自动状态的步数/增长/baseline 迁移、持久化后的重启读取、bundle 设置写入与非法值拒绝、会话 read model 的 `autoState`。UI 输入字段的实际页面验证与截图见本轮验收记录。
