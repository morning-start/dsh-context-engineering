# Caption: Context Suite 新配置 UI 保存验证

- Task: 在真实 UI 中保存「记忆默认提取算法」与「工具输出截断模式」两个新配置，确认行配置回读，并恢复原值；验证上一轮未覆盖的 UI 保存链路。
- Criteria:
  - 记忆详情选择默认提取器并点击保存，`/api/overview` 的 memory.config.extractorId 发生对应变化；
  - 工具输出详情选择截断模式并点击保存，`/api/overview` 的 toolOutput.config.truncate.mode 发生对应变化；
  - 保存后恢复原值，最终配置与初始一致；
  - 如发现缺陷修复并复验；门禁通过，文档回填，工作区干净。
- Gate: `dsh_plugin_ui`/浏览器真实 UI 操作 + `/api/overview` 回读；`pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`。
- Flow: 验收；如有真实缺陷才代码修改
- Approved: 2026-12-26，用户连续说「继续」；上一轮 ledger 明确该项为未验证，本 ledger 补验。

## Plan

1. [x] 通过 UI 保存并回读记忆默认提取器，再恢复原值 | gate: overview 值变化 + 恢复 | done: 1
2. [x] 通过 UI 保存并回读工具输出截断模式，再恢复原值 | gate: overview 值变化 + 恢复 | done: 2
3. [x] 修复、门禁、文档与提交 | gate: 门禁通过 + 工作区干净 | done: 3

## Entries

## 1. 记忆提取器 UI 保存与恢复

- Saw: 在设置页记忆详情选择 `user-constraint-extractive` 并保存后，overview 的 `details.memory.config.extractorId` 变为 `user-constraint-extractive`；切回「默认（不指定）」时保存按钮为禁用状态，overview 仍为旧值。
- Decided: 这是真实缺陷——`SelectSetting` 统一在 `draft === ''` 时禁用保存，误伤了含默认项的下拉；改为仅当选项列表不含空值时才禁用空值保存。
- Did: 修改 `packages/context-suite/client.js` 的 `SelectSetting`，新增 `allowEmpty = options.some(option => option.value === '')` 并重载页面；再次通过 UI 选择默认项保存。
- Evidence: 修复前 `{extractor:"user-constraint-extractive"}`；修复后 `{wasDisabled:false,extractor:null}`，恢复默认成功。
- Outcome: done

## 2. 工具输出截断模式 UI 保存与恢复

- Saw: 工具输出详情截断模式初始为 `head-tail`；选择 `tail` 并保存后 overview 回读为 `tail`；再选择 `head-tail` 保存后回读恢复，且记忆提取器保持 `null`。
- Decided: 无需修改；沿用同一保存链路验证即可。
- Did: 通过 UI 切换并保存 `tail`，再切换并保存 `head-tail`。
- Evidence: `{mode:"tail"}`；最终 `{mode:"head-tail",extractor:null}`。
- Outcome: done

## 3. 修复、门禁、文档与提交

- Saw: 默认项无法保存是唯一的真实缺陷；截断模式保存与恢复正常；两项最终均恢复原值。
- Decided: 只改 `SelectSetting` 的保存按钮启用条件，不改后端；将 UI 保存验证与缺陷修复写入设计/迁移文档。
- Did: 提交代码 `acd5e41`（默认项保存修复）与文档 `55d7b83`；更新 `docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`。
- Evidence: `node --check packages/context-suite/client.js` 通过；`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过，共 102 项测试；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——记忆提取器与工具输出截断模式通过 UI 保存并回读，两项恢复原值；过程中发现并修复默认项保存禁用缺陷；门禁通过。
- Gate: 通过（见条目 1–3）。
- Unverified: 设置弹窗 390px 导航截图仍未做；更多配置项与独立路由未做。
- Plan: 无 open item；代码 `acd5e41`，文档 `55d7b83`，本 ledger 随后提交。
