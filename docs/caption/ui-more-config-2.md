# Caption: Context Suite 继续补充数值配置

- Task: 在设置详情继续补充安全数值配置：记忆召回优先级、工具输出 Context Mode 替换阈值与错误预览长度；沿用现有 `/context-suite/api/config` 白名单。
- Criteria:
  - `memory.recallPriority` 可按整数范围 -10000..10000 保存，写入 memory row 的 `recall.priority`；
  - `toolOutput.contextReplaceTriggerBytes` 可按整数 ≥1 保存，`toolOutput.contextErrorPreviewChars` 可按整数 ≥0 保存，写入 tool-output row 的 `contextMode` 对应字段；
  - 非法值被服务端拒绝；UI 输入可见并能保存回读；
  - 构建、类型检查、测试、插件检查通过；文档回填；工作区干净。
- Gate: suite 单测；沙盒 UI 输入与保存回读；`pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`。
- Flow: code change
- Approved: 2026-12-26，用户对「继续补充配置项」回应「可以」；本 ledger 执行该范围。

## Plan

1. [x] 服务端：新增三个数值白名单项与范围校验 | gate: suite 测试通过 | done: 1
2. [x] 客户端：记忆/工具输出详情增加三个数值输入 | gate: 沙盒 DOM 可见并能保存回读 | done: 2
3. [x] 门禁、文档与提交 | gate: 全量检查通过 + 工作区干净 | done: 3

## Entries

## 1. 服务端数值白名单

- Saw: 记忆配置已有 `recall.priority`（`readMemoryServiceConfig` 读取），工具输出配置已有 `contextMode.replaceTriggerBytes` 与 `contextMode.errorPreviewChars`；这三个字段尚未在 `/config` 白名单开放。
- Decided: 增加三个数值项：`memory.recallPriority` 范围 -10000..10000，`toolOutput.contextReplaceTriggerBytes` 1..10000000，`toolOutput.contextErrorPreviewChars` 0..100000，均为整数；沿用 `section()` 写入子对象。
- Did: 更新 `packages/context-suite/src/index.ts` 的 `CONFIG_PATCHES`；扩展 suite 测试断言合法写入、累计配置形态与超界拒绝。
- Evidence: suite 测试 8/8 通过；新增断言的返回码为 200/200/200/400/400/400。
- Outcome: done

## 2. 客户端数值输入与保存

- Saw: 记忆详情已有召回条数与预算、工具输出详情已有截断配置；缺少召回优先级与 Context Mode 两个数值。
- Decided: 各加一个 `NumberSetting`，展示默认值并为每个设置项独立 loading key；不改现有保存通道。
- Did: 更新 `client.js` 本地化、`toolContextMode` 读取和两个详情的 `NumberSetting`。
- Evidence: 沙盒 DOM 返回记忆输入 `召回条数=5`、`召回优先级=20`、`召回预算=800`；工具输入 `Context Mode 替换阈值=4096`、`Context Mode 错误预览=300`。UI 保存后 overview 回读 `priority=-5`、`replaceTrigger=8192`、`errorPreview=0`；随后 API 恢复并回读 `20 / 4096 / 300`。
- Outcome: done

## 3. 门禁、文档与提交

- Saw: 三个数值项均通过 UI 保存回读并恢复；文档中的配置清单需要同步。
- Decided: 仅更新现有配置清单与验证记录，不改变其他行为。
- Did: 更新 `README.md`、`docs/design/0001-architecture.md`、`docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`；提交代码 `4584402` 与文档 `6beb7fb`。
- Evidence: `node --check packages/context-suite/client.js` 通过；`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过，共 102 项测试；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——三个数值配置在服务端按范围校验，UI 输入可见、可保存并回读，恢复后为 `20 / 4096 / 300`；门禁通过。
- Gate: 通过（见条目 1–3）。
- Unverified: 设置弹窗 390px 导航截图仍未做；更多配置项与独立路由未做。
- Plan: 无 open item；代码 `4584402`，文档 `6beb7fb`，本 ledger 随后提交。
