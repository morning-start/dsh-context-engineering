# Caption: 左侧边栏面板与会话 Context Tab

- Task: 按 `docs/design/0002-ui-management.md` 实现剩余的两处 UI：左侧边栏 `Context Suite` 只读总览面板（Batch B）与会话顶部 `Context` View tab（Batch C），并完成真实沙盒入口验收。
- Criteria:
  - 左侧边栏出现 `Context Suite` 入口，点击能打开只读全局总览，展示健康、冲突、压缩、记忆、Provider、工具输出摘要；不侵入 Workspaces/Session 行，不复制全局配置写操作。
  - 非空会话顶部出现 `Context` tab，显示本会话的压缩运行、记忆 scope/claims、Provider 与工具输出摘要；切换会话不串数据；空会话不出现。
  - 现有设置页与 Batch A 快照 API 保持正常；客户端语法、构建、测试与插件检查通过。
- Gate: `node --check packages/context-suite/client.js` 且 `pnpm build`、`pnpm typecheck`、`pnpm test` 通过；`dsh_plugin_check` 无新增失败；沙盒浏览器实际点开侧边栏面板与会话 `Context` tab。
- Flow: code change
- Approved: 2026-12-26，用户已批准 `docs/design/0002-ui-management.md` 并说「可以开始改吧」「继续」；Batch A 已完成，本 ledger 落实已批准设计中的 Batch B/C。

## Plan

1. [x] 左侧边栏 `Context Suite` 只读面板（`sidebar.panellist` + `main`） | gate: 沙盒侧边栏入口出现且点开显示全局快照 | done: 1
2. [x] 会话 `Context` View tab（`conversation.view` + `/api/session`） | gate: 沙盒非空会话出现 tab，显示本会话快照 | done: 2
3. [x] 真实入口与回归验收（设置页、空会话、切换会话、窄屏） | gate: 浏览器状态记录 + 全量门禁 | done: 3
4. [x] 文档回填与提交 | gate: README/设计状态更新，工作区干净 | done: 4

## Entries

## 1. 左侧边栏只读面板

- Saw: DSH `sidebar.panellist` 列表项由 `id` 与 `main` keyed slot 同名关联；`ui-plugin-manager` 用 `sidebar.panellist` + `main` + `ctx.layout.selectPanel` 完成面板入口，`sidebar` 自己管理选中与折叠。插件客户端当前只有设置页，没有全局面板。
- Decided: 新增 `ContextSuitePanel`，注册 `main`（key `context-suite`）与 `sidebar.panellist`（id `context-suite`、order 80）只读全局总览；不碰 Workspaces、Session 行和 DSH 的固定/折叠状态。面板不写配置，只保留刷新与打开设置。
- Did: 在 `packages/context-suite/client.js` 新增 overview 读取 hook、全局面板、`SuitePanelIcon` 与两个 slot 注册；面板显示健康、冲突、压缩、记忆、Provider、工具输出摘要。打开设置按钮通过 DSH 设置快捷键（Ctrl+Alt+,）触发，因为当前没有公开的客户端 openSettings 服务。
- Evidence: 沙盒 `suite-check` 浏览器侧边栏出现 `Context Suite`；点击后页面文本显示服务就绪 5/5、功能启用 4/4、冲突 0，压缩 `window-digest`，记忆 `Claim 数量: 3`、`算法数量: 4`；点击「打开设置」后 `通用设置` 出现。
- Outcome: done

## 2. 会话 Context View tab

- Saw: DSH `conversation.view` 是 session-scoped list slot，注入回调可拿到 `sessionId`；Tab 由该 slot 的注册项派生，DSH 负责排序、选中与空会话隐藏。`/api/session` 已能按 sessionId 返回压缩 runs、记忆 scope/claims、Provider 与工具输出摘要（usage 暂为 null，provider/toolOutput 显式标 `sessionScoped: false`）。
- Decided: 只注册一个 `conversation.view` 项（id/order 20，label `Context`），组件直接读 `/api/session?sessionId=`；不维护第二份 tab 状态，不把全局配置放进 tab。会话卡里对 `sessionScoped: false` 的数据标「全局统计」。
- Did: 新增 `ContextTabView` 与 `useSessionData`；渲染 usage 空态、最近压缩 runs、记忆 scope/claims/算法数、Provider 列表、工具输出统计与「复制诊断」；修复 session 快照默认算法名（`window-digest`）与记忆算法数统计。
- Evidence: 沙盒非空会话头部出现 `对话 / 轨迹 / Context` 三个 tab；点击 `Context` 后显示 `session-c90a386d-90f3-4225-bd65-1e4d68039c17`，算法 `window-digest`，记忆 Claim 3 / 算法 4；切换到另一个会话后 sessionId 变为 `session-a5067d4d-e6b4-48ff-87d6-0f4480830908`，内容随会话刷新。
- Outcome: done

## 3. 真实入口与边界回归

- Saw: 空白新会话不渲染 View tabs；点击「新建会话」后 `对话 / 轨迹 / Context` 全部消失。切换两个已有会话，`Context` tab 可点击且显示不同 sessionId。设置页仍显示 `Context Suite` 分区。
- Decided: 空会话不显示 suite tab，复用 DSH 原生行为；不通过客户端伪造空数据。窄屏本轮未单独做视觉截图，列为本 ledger 的未验证项，留待下一轮视觉验收。
- Did: 在沙盒浏览器完成侧边栏入口、打开设置、非空会话 tab、空会话、切换会话五种状态检查。
- Evidence: 见条目 1、2 的浏览器文本记录；空会话检查得到 `tabs: []`、`hasNewSession: true`；切换会话得到不同 sessionId。
- Outcome: done（窄屏未验证）

## 4. 文档回填与提交

- Saw: `docs/design/0002-ui-management.md` 仍标 Batch B/C 待做；README 的 suite 行与沙盒记录还写着侧边栏/会话 tab 未做；`git status` 仅剩本轮代码、文档和 ledger。
- Decided: 更新设计状态为 Batch A/B/C 已实现，并在备注中记录会话 usage 空态、Provider/工具输出全局标记、侧边栏打开设置按钮依赖 DSH 设置快捷键的事实；README 与 migration-status 按已观测的浏览器结果回填。
- Did: 更新设计文档、README、migration-status；执行最终门禁并提交 `16b58a0 feat(suite): add sidebar overview panel and conversation context tab` 与 `f6fe8d7 docs: record sidebar panel and Context tab verification`；本 ledger 随后单独提交。
- Evidence: `node --check packages/context-suite/client.js` 退出 0；`pnpm build`、`pnpm typecheck`、`pnpm test` 全部退出 0（79 项通过）；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——侧边栏 `Context Suite` 只读总览、会话 `Context` View tab、设置页回归和沙盒真实入口均已验证；客户端语法、构建、测试和插件检查通过。
- Gate: 通过（见条目 4 的 Evidence）。
- Unverified: 窄屏/键盘/加载错误态的视觉验收；会话级 usage、最近召回/提取、会话级工具输出尚未有数据源（UI 已显示空态/全局标记）；侧边栏「打开设置」依赖 DSH 设置快捷键 Ctrl+Alt+, 的当前绑定。
- Plan: 无 open item；本轮提交 `16b58a0`、`f6fe8d7`，工作区随后仅剩本 ledger 提交。
