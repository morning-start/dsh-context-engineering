# Caption: 桌面端功能验收

- Task: 在桌面 1280px 沙盒中检验 Context Suite 的整体功能：overview/session 读模型、四类能力（压缩/记忆/Provider/工具输出）数据、设置/侧边栏/会话 tab 与独立详情页接线；移动端 UI 后置，不做新增移动端适配。
- Criteria:
  - `/context-suite/api/overview` 返回服务就绪、4 个功能开关、无 missing/冲突（除当前真实冲突外），各能力 config 可读；
  - `/context-suite/api/session?sessionId=...` 返回 usage、compression、memory、provider、toolOutput 五段数据，字段与桌面 UI 卡片一致；
  - 桌面 1280px 下设置页、侧边栏、会话 tab 与独立详情页均可加载，配置保存/恢复不破坏读模型；
  - 不进行移动端专项适配；门禁通过；文档回填；工作区干净。
- Gate: 沙盒 `/api/overview`、`/api/session` 实测；桌面 1280px `dsh_plugin_ui`/ego 截图与 DOM；`pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`。
- Flow: 验收；如发现功能缺陷则修复
- Approved: 2026-12-26，用户明确要求「手机端的 UI 先往后放一放，去检验后面的功能……目前主要的还是先做桌面端的检测」。

## Plan

1. [x] overview 与 session API 功能数据核对 | gate: 服务/功能/五段会话数据齐全 | done: 1
2. [x] 桌面 1280px 三处 UI 与独立详情页加载核对 | gate: 卡片/详情/链接可用 + 截图 | done: 2
3. [x] 四类能力配置保存/恢复与整体门禁 | gate: 写读一致 + 全量检查通过 | done: 3
4. [x] 文档与提交 | gate: 文档回填 + 工作区干净 | done: 4

## Entries

## 1. API 功能数据核对

- Saw: `/api/overview` 返回 `ok: true`、5/5 服务就绪、`features` 4/4 启用且可用、`conflicts: []`、`missing: []`，四个能力 detail 均非空；provider 详情为 `idleMs: 300000`。`/api/session` 返回 usage、compression、memory、provider、toolOutput 五段；该测试会话 `usage: null`（无用量记录），记忆 `claimCount: 3`、`algorithmCount: 10`，压缩 `algorithmId: window-digest`、`runs: 0`，工具输出 `hookEnabled: true`、`stats` 全为 0。
- Decided: `usage: null` 是该会话真实无用量记录，不伪造数据；将其记录为可解释状态，不作为失败。
- Did: 用沙盒同源 fetch 读取 overview/session 并提取关键字段。
- Evidence: `features` 为 `compression.auto/memory.recall/memory.extract/toolOutput.hook` 全 `enabled:true,available:true`；session keys 含五段；provider 详情 keys 为 `version/idleMs/providers`。
- Outcome: done

## 2. 桌面 1280px UI 加载核对

- Saw: 桌面 1280px 下设置弹窗压缩详情可读（有默认压缩算法下拉与触发阈值输入）；关闭后侧边栏面板 4 张卡片（compression/memory/provider/toolOutput），压缩详情可进可回；会话 `Context` tab 5 张卡片（usage/compression/memory/provider/toolOutput），记忆详情可进。
- Decided: 独立详情页复用现有 overview/session 接口，前一轮已验证；本轮核对桌面端三处入口不因近期改动退化。
- Did: 用 `ego_script` 设备模拟 1280x900 实际点击并记录 DOM；结合已查看的 `ego-settings-detail-1280-v2.png`、`ego-save-feedback-1280.png`、`ego-panel-1280-v2.png`、`ego-tab-1280.png` 与独立详情页截图。
- Evidence: `{w:1280,sw:1280,settingsInfo:{open:true,detail:true,hasTriggerInput:true},panelCards:[...],panelDetail:true,tabCards:[...],tabDetail:true}`。
- Outcome: done

## 3. 四类能力配置写入/恢复

- Saw: 通过设置 API 对压缩、记忆、Provider、工具输出各写入一个值并回读，再恢复原值。
- Decided: 使用 API 写入做统一读写回归；UI 侧保存反馈与具体保存链路已在前几轮真实 UI 验证。
- Did: 逐项 POST `/context-suite/api/config`，等待 700ms 后读取 overview 核对，再恢复并读取。
- Evidence: `compression.triggerRatio 0.35→0.36→0.35`；`memory.recallPriority 20→21→20`；`provider.idleMs 300000→300001→300000`；`toolOutput.truncateMode head-tail→tail→head-tail`，所有写入返回 200。
- Outcome: done

## 4. 文档与提交

- Saw: 桌面端三项检查完成，未发现需要改代码的功能缺陷；文档需要补桌面验收结果。
- Decided: 不继续做移动端专项；把桌面端验收写入 UI 说明与迁移状态。
- Did: 更新 `docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`；提交文档 `fdd9b86`；提交本 ledger。
- Evidence: 客户端语法、`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过（102 项测试）；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——overview/session 数据齐全，桌面 1280px 三处 UI 与独立详情页可加载，四类能力配置写读一致并恢复，门禁通过；未做移动端专项。
- Gate: 通过（见条目 1–4）。
- Unverified: 测试会话 `usage: null`、压缩 `runs: 0`、工具输出 `stats` 为 0，均为当前无数据的真实状态；未在真实模型下跑压缩/提取质量评测；未做移动端适配。
- Plan: 无 open item；文档 `fdd9b86`，本 ledger 随后提交。
