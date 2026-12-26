# Caption: Context Suite 设置保存成功反馈

- Task: 为设置页的开关/数值/下拉保存增加明确的成功反馈与自动消失，补齐保存后的 UI 状态；沿用现有 `/context-suite/api/settings` 与 `/context-suite/api/config`。
- Criteria:
  - 保存成功后，在设置页显示绿色「已保存」状态提示（`role="status"`），约 2.6 秒后自动消失；
  - 保存失败时显示原有错误提示，不显示成功提示；
  - 再次保存或刷新时，旧提示被清除/重置；
  - 设置页现有保存、返回、独立详情链接与窄屏布局不退化；
  - 构建、类型检查、测试、插件检查通过；沙盒真实验证保存成功提示；文档回填；工作区干净。
- Gate: suite 测试；`dsh_plugin_ui` 真实 UI 保存后读取提示 + 2.6 秒后消失；`pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`。
- Flow: code change
- Approved: 2026-12-26，用户连续说「继续」；UI 已完成卡片化、配置编辑与独立详情页，当前继续收口保存后的交互反馈。

## Plan

1. [x] 客户端：mutate 成功后显示「已保存」并在 2.6 秒后消失 | gate: 真实 UI 保存后提示出现/消失 | done: 1
2. [x] 门禁、文档与提交 | gate: 全量检查通过 + 工作区干净 | done: 2

## Entries

## 1. 保存成功反馈

- Saw: 设置页保存成功后只更新数据，没有明确的成功状态；失败时有「操作失败」提示。
- Decided: 在 `SuiteSettings` 增加 `savedNotice`：保存成功且 `load()` 完成后显示绿色「已保存」`role="status"`，2.6 秒后清除；`load()` 与下一次 `mutate` 开始时重置，失败只保留原有错误提示。
- Did: 更新 `packages/context-suite/client.js` 本地化、状态、定时器、`load`/`mutate` 与两处详情/列表渲染；沙盒真实 UI 保存召回优先级（保持 20）验证提示出现与自动消失；拦截 `/config` POST 返回 500，验证只出现「操作失败: mock failure」而不出现「已保存」。
- Evidence: 真实 UI 返回 `{status1:["已保存"],status2:[]}`；点击设置页刷新后 `{before:["已保存"],after:[]}`；失败路径返回 `{hasError:true,hasSaved:false}`。
- Outcome: done

## 2. 门禁、文档与提交

- Saw: 成功提示出现/消失、刷新清除、失败不提示均已通过真实 UI 验证；构建与测试通过。
- Decided: 只改客户端提示逻辑，不新增接口；更新设计说明与迁移状态。
- Did: 提交代码 `953f456` 与文档 `56bdf7c`；更新 `docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`；提交本 ledger。
- Evidence: `node --check packages/context-suite/client.js` 通过；`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过，共 102 项测试；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——保存成功显示绿色「已保存」并自动消失；失败只显示错误；刷新/再次保存重置旧提示；门禁通过。
- Gate: 通过（见条目 1–2）。
- Unverified: 设置弹窗 390px 导航截图仍未做；未对保存提示做截图级视觉验收，只做了真实 DOM 状态验证。
- Plan: 无 open item；代码 `953f456`，文档 `56bdf7c`，本 ledger 随后提交。
