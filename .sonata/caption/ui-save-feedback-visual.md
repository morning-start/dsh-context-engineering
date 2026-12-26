# Caption: 保存成功提示视觉验收

- Task: 用真实 1280px 截图补验上一轮保存成功提示的视觉呈现（绿色「已保存」位于详情顶部）。
- Criteria:
  - 真实 UI 保存后提示可见，位置不与返回/新页面链接重叠；
  - 提示文本为「已保存」，颜色为成功态；
  - 截图留存；文档更新；工作区干净。
- Gate: `ego_script` 截图 + 人工查看；无代码改动时沿用代码门禁结果，文档提交前跑一次全量门禁。
- Flow: 验收
- Approved: 2026-12-26，用户对「保存成功提示未做截图级视觉验收」等剩余项回应「可以」。

## Plan

1. [x] 1280px 真实 UI 保存后截图并查看提示 | gate: 截图可见绿色「已保存」 | done: 1
2. [x] 文档与提交 | gate: 文档更新 + 工作区干净 | done: 2

## Entries

## 1. 1280px 保存反馈截图

- Saw: 在设置页压缩详情保存「触发阈值」0.35 后，详情顶部出现绿色「已保存」；保存按钮短暂显示「保存中…」后恢复。
- Decided: 等到保存完成（约 900ms）再截图，确保提示已经渲染；不改代码。
- Did: 用 `ego_script` 设备模拟 1280x900，点击触发阈值行的保存按钮，等待状态出现后 `page.screenshot`。
- Evidence: 返回 `{status:["已保存"],w:1280,sw:1280}`；截图 `tmp/ui/ego-save-feedback-1280.png` 已查看，提示位于详情标题上方，未与返回/新页面链接重叠。
- Outcome: done

## 2. 文档与提交

- Saw: 文档本轮随 `7d09bfb` 一起提交，包含保存反馈截图记录；该提交也修复了 390 配置行。
- Decided: 仅提交本 ledger，不做额外代码改动。
- Did: 更新 `docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`（已在 `7d09bfb`）；提交本 ledger。
- Evidence: 门禁随 `7d09bfb` 通过：102 项测试、`dsh_project_check` 11 pass、`dsh_plugin_check` 0 fail / 2 既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——1280px 真实截图可见绿色「已保存」，位置正常；文档已更新。
- Gate: 通过（见条目 1–2）。
- Unverified: 未对保存提示做 390px 截图；移动端 UI 按用户新要求后置。
- Plan: 无 open item；本 ledger 随后提交。
