# Caption: Context Suite 设置详情补充配置

- Task: 在设置详情继续补充两个安全配置：记忆默认提取算法、工具输出截断模式；沿用卡片 UI 与 `/context-suite/api/config` 白名单接口。
- Criteria:
  - 记忆详情可选择默认提取算法，支持「默认（不指定）」；非空值格式合法且存在于当前提取器列表。
  - 工具输出详情可选择截断模式 `head|tail|head-tail`，非法值被服务端拒绝。
  - 配置通过 `/context-suite/api/config` 写入并重载 row；UI 可见、可选、可保存。
  - 构建、类型检查、测试、插件检查通过；文档与迁移状态回填；工作区干净。
- Gate: `pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`；沙盒 DOM 检查两个下拉与选项。
- Flow: code change
- Approved: 2026-12-26，用户连续说「继续」，前一阶段已明确设置详情继续补充配置的方向；本 ledger 执行该范围。

## Plan

1. [x] 服务端：新增 `memory.extractorId` / `toolOutput.truncateMode` 字符串白名单与校验 | gate: suite 测试通过 | done: 1
2. [x] 客户端：记忆/工具输出详情增加下拉配置 | gate: 沙盒 DOM 可见选项与当前值 | done: 2
3. [x] 门禁、文档与提交 | gate: 全量测试/检查通过 + 工作区干净 | done: 3

## Entries

## 1. 服务端白名单与校验

- Saw: `STRING_PATCHES` 已有压缩算法和记忆范围/召回算法，但没有提取器与工具输出截断模式；记忆配置已读取 `extractorId`，工具输出配置已读取 `truncate.mode`（默认 `head-tail`）。
- Decided: 增加 `memory.extractorId`（允许空值恢复默认；非空校验 kebab-case 且在当前提取器列表）与 `toolOutput.truncateMode`（枚举 `head|tail|head-tail`）；其余写入流程沿用 `configEditor.editRow()`。
- Did: 更新 `packages/context-suite/src/index.ts` 的 `STRING_PATCHES` 与字符串校验分支；扩展 suite 测试的假 memory 服务提取器列表，并增加合法/非法提取器与截断模式断言。
- Evidence: suite 测试 8/8 通过（包含 `updates[9]` 提取器、`updates[10]` 截断模式以及两个 400 非法值断言）。
- Outcome: done

## 2. 客户端下拉配置

- Saw: 记忆详情已有范围、召回算法、召回条数与预算；工具输出详情已有截断字数/行数；缺少默认提取算法与截断模式。
- Decided: 在记忆详情加「默认提取算法」下拉（含默认项），在工具输出详情加「截断模式」下拉（头部/尾部/头尾）；复用 `SelectSetting`，只改展示不新建组件。
- Did: 更新 `packages/context-suite/client.js` 的本地化、`memoryExtractors` 选项与两处 `detailSettings`。
- Evidence: 沙盒 DOM 返回 `默认提取算法` 选项 `["","ruled-extractor","user-constraint-extractive","user-model-evidence-extraction"]`，`默认召回算法` 仍为原 7 项；`截断模式` 当前 `head-tail`，选项 `["head","tail","head-tail"]`。
- Outcome: done

## 3. 门禁、文档与提交

- Saw: 两项配置与下拉已验证；README、架构、UI 说明、迁移状态需要同步。
- Decided: 只在现有配置清单中补两项，不新增 API 路径；按代码/文档分组提交。
- Did: 更新 `README.md`、`docs/design/0001-architecture.md`、`docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`；提交 `aff59e2`（代码）与 `1ed2d97`（文档）。
- Evidence: `node --check packages/context-suite/client.js` 通过；`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过，共 102 项测试；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——提取器/截断模式在服务端白名单校验，客户端下拉可见当前值与选项，非法值被拒绝，测试与门禁通过。
- Gate: 通过（见条目 1–3）。
- Unverified: 未在 UI 里实际保存提取器/截断模式（只做了 DOM 选项检查与后端写入单测）；设置弹窗 390px 导航截图仍未做；更多配置项与独立路由未做。
- Plan: 无 open item；代码 `aff59e2`，文档 `1ed2d97`，本 ledger 随后提交。
