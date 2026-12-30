# 0086 — 自动记忆提取恢复阈值、游标和增量分批

## 背景

旧 forge 的自动记忆写入按会话累计轮次、步数和压缩次数，只有任一阈值达到才在
`agent/turn-stopping` 提取自上次成功游标之后的事件；提取成功才清零计数并前移
游标，失败保留状态。当前 0.1.0 迁移版在每回合把整段会话重新交给
`ingestUnique()`，虽然最终文本去重了，但会重复扫描旧消息，也没有“核心记忆”之外的
自动写入节奏。

## 策略

策略由 memory row 的 `memoryAuto` 配置提供，默认值与旧 forge 一致：

```json
{
  "enabled": true,
  "afterTurns": 10,
  "afterSteps": 100,
  "afterCompressions": 5,
  "afterMinutes": 0,
  "onSessionEnd": true,
  "onAgentCall": true
}
```

- 任一非零阈值达到即触发（OR）；阈值 `0` 关闭该条件；`enabled=false` 关闭自动调用。
- `afterMinutes` 使用成功提取的 `lastRunAt`；初始没有基线时为 `null`，需由其他阈值先建立基线。
- 兼容旧 `extractOnTurnEnd` 布尔：未在 `memoryAuto` 显式设置 `enabled` 时，它提供默认值。
  非法或不完整的 `memoryAuto` 对象按旧行为回退到上述默认值。
- 设置页与 API 的同一开关同时写 `extractOnTurnEnd` 和 `memoryAuto.enabled`；字段映射和旧 profile 兼容见 [0089](0089-memory-auto-settings.md)。

## 计数来源

- `agent/turn-stopping`：轮次加一，然后判定阈值。
- `agent/pre-step` 且 decision 为 `enter`：步数加一。
- `agent/disposed`：`enabled && onSessionEnd` 时立即做一次增量提取，不看阈值。
- `memory_extract_now`：立即增量提取，不看阈值，但必须 `enabled && onAgentCall`。
- 压缩次数读取当前公开的 `contextCompression.recentRuns()`：只计
  `manual=false`、`result.ok=true`、`result.reason='compressed'` 且属于当前会话的记录；
  同一进程里按记录对象身份去重。`recentRuns()` 是控制器的内存环形记录，压缩次数
  不写回压缩状态，因此本能力依赖该公开端口；若其余插件卸载了压缩服务、或超过
  `recentRuns()` 保留窗口都没有被观察，本切片不会伪造次数。

## 每会话状态

持久化状态版本为 1，包含：

```json
{
  "version": 1,
  "lastSeq": 12,
  "sinceLast": { "turns": 0, "steps": 2, "compressions": 0 },
  "lastRunAt": 1790000000000,
  "lastResult": { "ok": true, "at": 1790000000000, "reasons": ["steps"] }
}
```

- 键同时包含会话 id 和当前工作区 scope；同一会话切换 cwd 不使用另一个工作区的游标/计数。
- `persist=true` 时默认写入与 `claims.json` 同级的 `memory-auto/`，文件名由会话安全前缀和
  `sha256(sessionId + NUL + scope)` 摘要组成；可用 `memoryAutoStateDir` 覆盖。
- `persist=false` 使用进程内状态，不写磁盘。
- 成功提取（包括 0 条草稿）才清零计数、更新 `lastRunAt` 并把 `lastSeq` 单调前移到本次快照
  的最大事件 seq；失败只记录 `lastResult`，不移动计数或游标。
- 状态文件原子替换；损坏或未知版本按空状态读取，不抛出到宿主事件链。

## 增量与分批

1. 从会话快照提取真实对话消息（user、assistant、tool），过滤掉宿主注入的 user 和
   digest；只保留 `seq` 大于成功游标的消息，按 seq 排序。
2. 每次最多把 `memoryAutoBatchMessages`（默认 40）条最新消息组成一个窗口。
3. 调用 `service.ingestUnique()`；`IngestOutcome.extracted` 报告 reconcile 前的原始草稿数，
   `oldestSupportSeq` 报告该批草稿最老的第一条 support seq。
4. 原始草稿数达到 `memoryAutoBatchLimit`（默认 12）且 `oldestSupportSeq` 能严格缩小当前
   批次时，只向更早的事件继续提取；否则结束窗口并向更早窗口推进。窗口边界按 seq 前进，
   所以不会因 `lastSeq` 一次推到最新而漏掉更早消息。
5. 同一逻辑 ingest 仍由 memory single-writer + 执行期 lease 保护；跨批文本由现有
   reconcile 按 scope 归一化文本合并，不新增第二套 claim 去重规则。

若后续批次失败，之前成功写入的 claims 保留，状态游标/计数不前移；下次重试从同一游标
开始，已写入草稿由 reconcile 幂等合并。`lastResult.batches` 与 `extracted` 用于诊断本次
增量批次数和原始草稿数。

## 验证

- context-memory 纯策略测试：默认值、旧开关兼容、非法回退、OR 阈值、分钟阈值、
  失败保留/成功清零与游标单调性、损坏状态。
- adapter 集成测试：默认 10 轮不提前写、游标持久化与只提取新事件、pre-step 步数、
  公开压缩记录计数/去重、session end、手动调用门、失败重试同事件、limit 分批覆盖
  15 条消息无漏无重。
- 全仓 build、typecheck、test 与 `git diff --check` 在合并前由本分支执行。

未验证：未启动真实 DSH 宿主的页面/进程 E2E；设置项由 0089 补充，视觉验收仍未执行。
压缩计数只覆盖当前进程中公开 `recentRuns()` 能观察到的自动成功记录。
