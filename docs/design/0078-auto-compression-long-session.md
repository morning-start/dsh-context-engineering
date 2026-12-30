# 0078 · 自动压缩：token 尾部与宿主 compaction 交接

日期：2026-12-29

## 触发

自动压缩在长会话（尤其是单个用户轮内包含大量工具调用）运行一段时间后不再产生有效压缩：区间规划按最近用户轮整轮保护尾部，当前轮越长，可压中段越空；默认 `targetRatio` 0.5 又高于 `triggerRatio` 0.35；本插件自己的 digest 消息没有再次折叠，高水位也没有与 DSH 原生 compaction 交接。

本次修复在既有的三层边界内完成，不改变压缩算法、SDK、host 工具参数、HTTP 路由、row id 或包名。

## 1. 区间：token 尾部而不是用户轮

范围仍是 H/M/T：

- H：开头连续的 `system` / `developer` 消息。
- T：从末尾向前累计估算 token，至少保留最后一个消息，目标为 `retainRatio × windowTokens`；若起点落在工具结果上，向前扩到完整工具调用/结果对。
- M：H 和 T 之间，且必须位于工具配对平衡切口。

自动压缩和手动压缩使用同一套区间。它不再以用户轮数为保护单位，因此一个长用户轮内部较早的 assistant/tool 消息也能被摘要。`keepRecentTurns`、`tailProtectMessages` 仍可从旧配置解析，但不再参与范围选择；增加尾部保护应改 `retainRatio`。

宿主 `compact-checkpoint` 是硬边界：范围只从最新 checkpoint 之后开始，绝不把原生 checkpoint 当作普通历史压掉。本插件自己的 digest（`source.form = digest`）仍作为前导折叠边界跳过。

`targetRatio` 仍是算法提示而非硬后置条件；只有 `window-digest` 消费 `targetTokens`。每次成功压缩记录估算的 `pressureBefore` / `pressureAfter` / `targetMet` / `tailTokens`，read model 暴露这些值。不得把目标表述为保证。

## 2. 策略水位

默认策略：

| 字段 | 默认 | 约束 |
| --- | --- | --- |
| `enabled` | `true` | 自动压缩开关 |
| `triggerRatio` | `0.35` | `(0,1)` |
| `targetRatio` | `0.30` | 小于 `triggerRatio` |
| `retainRatio` | `0.16` | 大于 0，小于 `targetRatio` |
| `yieldRatio` | `0.80` | 大于 `triggerRatio`，不大于 1 |
| `cooldownMs` | `60000` | 非负 |

读路径会把旧配置修到满足 `0 < retainRatio < targetRatio < triggerRatio < yieldRatio <= 1`。写接口先用读路径规范旧 policy，再应用新值；关系不合法时返回 400，不调用 `editRow`。用户在旧配置上保存任一压缩设置时，规范化后的 policy 会一并写回。

`yieldRatio` 只有在宿主有可用的 compaction 服务时才生效。存在时，压力达到该比例返回 `yield-to-host-compaction` 并不写 session；不存在时不启用让路，继续走本插件压缩。可用性按**发起本次 pre-step 的 agent scope** 检测：`payload.agent.ctx.get('compaction')` 上存在 `compactIfNeeded` 才算有，结果同时回写到 service 的 `hostCompaction` 只读状态；不只看根 context，也不假设默认组合一定有。手动 `context_compress_now` 继续跳过压力与冷却，但仍受 token 尾部、net-saving 与 checkpoint 边界约束。

## 3. 高水位交给宿主 compaction，HS 重新建树

DSH 0.3.0-rc.5 的 `dsh-compaction-basic` 已提供 token 保留尾部、单 checkpoint 替换、日志锁与后续压缩合并旧 checkpoint 的能力；旧 context-forge 也有 `yieldWatermark = 0.80`。本插件不重写摘要合并：

- 在 `agent/pre-step` 的自动 phase 与 hierarchy phase 之前，读取当前 surface 最新 `compact-checkpoint` 的 seq。
- 以 `host-compaction-seq:v1` 作为每会话 epoch 标记；新 epoch 清空 `hierarchical-summary:tree:v1` 并清空内存冷却。相同 seq 不重复清空。
- 只清派生摘要树，不清 digest、bookmarks、claims 或 session 日志。host checkpoint 之后的摘要会重新建树，旧 checkpoint 之前的树节点不再重注入。

因此，只要宿主组合里启用了 compaction，长期摘要栈就由宿主原生 compaction 收拢；本插件只负责 35%–80% 区间的增量压缩。没有宿主 compaction backend 的部署里，这个兜底不存在，旧 digest 的硬底仍保留，不能被宣称为已解决。

**默认 DSH Web 组合就是后一种。** 实测 `@deepseek-ai/dsh-web-app` 以 `disabled: true` 禁用 `compaction-basic`，该组合下 overview 的 `details.compression.hostCompaction` 为 `false`，`yieldRatio` gate 不触发，本插件继续做中段压缩，旧 digest 摘要栈没有宿主收拢。只有启用原生 compaction 的 profile（例如 headless）才走已验证的交接路径。要让默认 Web 也具备兜底，需要在宿主侧决定是否启用 `compaction-basic`；本插件不替用户改 profile，也不重写摘要合并来代替它。

## 4. Bundle 配置面

`compression` row 新增两个可写设置：

- `compression.retainRatio`
- `compression.yieldRatio`

`/context-engineering/api/config` 对压缩策略做合并后的关系校验。设置页和选择面详情两处配置表单同步提供字段，中英文标签：

- `保留最近上下文比例` / `Recent context retention ratio`
- `让给宿主压缩阈值` / `Host compaction handoff ratio`

`targetRatio` 的界面短标签改为「目标上下文比例（算法提示）」/「Target ratio (algorithm hint)」，避免把算法提示读成硬保证。`keepRecentTurns`、`tailProtectMessages` 不新增 UI。

## 5. 兼容与边界

- 旧 digest、bookmark、claims、compression state 继续可读；数据目录不迁移。
- 旧 `keepRecentTurns`、`tailProtectMessages` 被接受但无自动效果；这是有意的行为变化，用于避免整轮保护重新造成停滞。
- 旧非法 `targetRatio` 在读路径规范化，用户下次保存压缩配置时固化；不在后台静默重写 profile。
- 增长闸、硬顶、最小步数、每算法 `autoTrigger` 与按会话持久化的自动状态在 0080 中作为 opt-in 能力迁入；默认关闭，旧 forge 的完整默认数值、模型算法准入、超时、drop/retain 上限与三档预设仍未迁移。
- 不实现插件自己的旧摘要合并/再压缩，不实现 M3-REQUEST、M6-FUTURE、稳定前缀或成本统计。
- 若宿主自定义了本体 compaction 阈值，应把 `yieldRatio` 调到与之衔接；默认按 DSH 的 0.80。
- 默认 DSH Web 不提供 `compaction-basic`，因此默认 Web 下的交接兜底不可用；这一点是按宿主组合的实际配置记录的限制，不是本插件可以选择关闭的能力。

## 验证

确定性测试在 `context-compression`、`context-dsh-adapter` 和 `context-engineering` 的测试文件中；真实隔离宿主与浏览器验收记录见后续 verification / caption。已实测两条隔离路径：禁用 `compaction-basic` 的 headless profile 出现 token 尾部中段压缩与本插件 digest；启用 `compaction-basic` 的 headless profile 出现 `yield-to-host-compaction`、18 个原生 `compact-checkpoint` 且本插件 digest 为 0。默认 Web profile 的 `hostCompaction` 为 `false`，不是已验证的交接路径。真实模型摘要质量与成本收益不在本轮保证范围。
