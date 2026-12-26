# Caption: 设置弹窗 390px 视觉验收与配置行修复

- Task: 在真实 390px 视口完成设置首页与压缩详情的截图验收；修复窄屏下配置项标签被挤成逐字竖排的问题，复验后回填文档。
- Criteria:
  - 390px 设置首页与详情页可截图，页面 `scrollWidth = innerWidth = 390`；
  - 压缩详情标签不再逐字竖排，下拉/输入框与保存按钮仍可见；
  - 1280px 布局不退化；
  - 门禁通过，文档回填，工作区干净。
- Gate: `ego_script` 设备模拟 + `page.screenshot` 截图；`node --check packages/context-suite/client.js`、`pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`。
- Flow: code change
- Approved: 2026-12-26，用户对「设置弹窗 390px 导航截图」等剩余项回应「可以」。

## Plan

1. [x] 在 390px 打开设置首页与详情并截图验收 | gate: 截图可查看 + 无横向溢出 | done: 1
2. [x] 修复配置项标签逐字竖排并复验 | gate: 390px 详情截图 + 1280px 抽查 | done: 2
3. [x] 门禁、文档与提交 | gate: 全量检查通过 + 工作区干净 | done: 3

## Entries

## 1. 390px 设置首页与详情截图

- Saw: 通过 `ego_script` 的 `Emulation.setDeviceMetricsOverride(390x844)` + `page.screenshot` 打开设置弹窗并进入 Context Suite 与压缩详情；首页截图显示卡片单列，详情截图显示「默认压缩算法」标签被挤成逐字竖排。
- Decided: 先记录两处截图与 DOM 尺寸，再修详情配置行布局；首页 `scrollWidth = innerWidth = 390`，卡片宽 345。
- Did: 截图 `tmp/ui/ego-settings-390.png`、`tmp/ui/ego-settings-detail-390.png`；读取 config 卡片与输入/下拉尺寸。
- Evidence: 首页三张配置卡片 `compression/memory/toolOutput` 宽 345、无溢出；修复前详情下拉宽 234、标签逐字竖排，页面 `sw=390`。
- Outcome: done

## 2. 配置行标签修复与复验

- Saw: `settingRow` 未换行，标签 `minWidth: 0` 被下拉挤到单字宽度。
- Decided: 给 `settingRow` 加 `flexWrap: 'wrap'`，标签改为 `minWidth: '96px', flex: '1 1 96px'`；不改输入/下拉宽度。
- Did: 更新 `packages/context-suite/client.js` 三处设置组件标签样式；重启沙盒；390px 复验并对 1280px 抽查。
- Evidence: 390px 标签 `{w:311,h:20}`、下拉 `{w:234}`、`sw=390`；1280px 标签 `{x:485,y:403,w:215,h:20}`、下拉 `{x:714,y:398,w:240,h:28}`，两者同一行；截图 `tmp/ui/ego-settings-detail-390-v2.png`、`tmp/ui/ego-settings-detail-1280-v2.png` 已查看。
- Outcome: done

## 3. 门禁、文档与提交

- Saw: 390 详情修复后截图正常；1280 布局未退化；两处文档需回填。
- Decided: 只回填 390 截图与标签修复记录；移动端其余工作按用户新要求后置。
- Did: 更新 `docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`；提交 `7d09bfb`。
- Evidence: 客户端语法、`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过（102 项测试）；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——390 首页/详情截图已查看且无页面横向溢出；标签不再逐字竖排；1280 抽查未退化；门禁通过。
- Gate: 通过（见条目 1–3）。
- Unverified: 设置弹窗顶部导航在 390px 仍需横向滚动；移动端其余 UI 已按用户要求后置；更多配置项未做。
- Plan: 无 open item；代码/文档提交 `7d09bfb`，本 ledger 随后提交。
