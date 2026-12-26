# Caption: MEE 自动提取事件输入迁移

- Task: 补齐迁移状态中记录的 MEE 事件适配：把真实的助手消息与工具调用/结果加入自动提取输入，使用户消息之外的结论与工具报错也能进入 `user-model-evidence-extraction`；保持 skipped/injected 消息过滤与既有提取器行为。
- Criteria:
  - 新增事件→会话消息转换，包含 real user、assistant、tool result/call，排除 injected user、system/developer 与 digest；
  - `agent/turn-stopping` 自动提取使用完整消息集，MEE 模型输入能看到 `[seq N | assistant]`、`[seq N | tool]`；
  - 默认 ruled extractor 仍只从 user 消息提取，行为不退化；
  - 增加事件转换与 turn-stopping MEE 的测试；全量门禁通过；文档与迁移状态回填；工作区干净。
- Gate: memory 测试新增断言；`pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`。
- Flow: code change
- Approved: 2026-12-26，用户要求「先去继续迁移吧，把整个功能完成是一个主要任务」。

## Plan

1. [x] 事件转换：user/assistant/tool 消息与过滤 | gate: 事件转换测试 | done: 1
2. [x] turn-stopping 接入完整消息集，MEE 自动提取测试 | gate: MEE prompt/claim 验证 + ruled 不退化 | done: 2
3. [x] 门禁、文档与提交 | gate: 全量检查通过 + 工作区干净 | done: 3

## Entries

## 1. 事件转换

- Saw: `userMessagesFromEvents` 只接受真实 `user/message`；`assistant/message`、`tool/result`、`tool/call` 不会进入自动提取，MEE 的自动触发因此缺助手结论与工具报错。
- Decided: 新增 `conversationMessagesFromEvents`，保留真实用户源过滤，加入 assistant/工具消息与 tool-call arguments；跳过 injected user、system/developer 与 `source.form === 'digest'`。
- Did: 扩展 `packages/context-memory/src/events.ts` 的 `messageTextOf`（tool-call arguments）并新增转换函数；`userMessagesFromEvents` 保持原接口。
- Evidence: 新事件转换测试通过，输出只含 `seq 1 user`、`seq 3 assistant`、`seq 4 tool`、`seq 5 tool`，注入 user 与 digest 被排除。
- Outcome: done

## 2. turn-stopping 与 MEE 自动提取

- Saw: turn-stopping 改用 `conversationMessagesFromEvents`；MEE 默认 `minMessageChars=20`，短测试消息会被过滤。
- Decided: 将测试用户/助手消息补到 20 字以上；保留默认 ruled extractor 只处理 user 的断言。
- Did: 更新 `packages/context-memory/src/index.ts` 的 turn-stopping 输入；新增 MEE 自动提取集成测试，使用 fake `llm.stream` + `agentDefaultModel` 端到端触发。
- Evidence: memory 测试 23/23 通过；MEE prompt 同时匹配 `[seq 3 | assistant]` 与 `[seq 4 | tool]`；grounded claim 落在 `seq 4`，quote 为 `pnpm 未安装`；原 ruled turn-stopping 去重测试在加入 assistant 消息后仍只产生 1 条 claim。
- Outcome: done

## 3. 门禁、文档与提交

- Saw: memory 包构建与 23 项测试通过；`docs/migration-status.md` 的记忆行与适配判断需要回填；`packages/context-memory` 不是 bundle，`dsh_project_check` 无 checks 文件、`dsh_plugin_check` 不适用于该子包。
- Decided: 子包以 memory 测试与全量工作区门禁为准，不把非 bundle 的插件检查当作失败；文档记录 MEE 自动输入已完成。
- Did: 更新 `docs/migration-status.md`；提交 `b3c629c`（代码+文档）；提交本 ledger。
- Evidence: `pnpm build`、`pnpm typecheck`、`pnpm -r --if-present test` 全部通过，共 104 项测试（compression 20、memory 23、provider 12、tool-output 11、suite 8、core 12、各 SDK 18）。
- Outcome: done

## Close

- Criteria: 全部满足——事件转换覆盖真实 user/assistant/tool 并过滤注入、system 与 digest；turn-stopping 使用完整消息集；MEE 自动提取见到 assistant/tool；ruled 行为不退化；测试与工作区门禁通过。 
- Gate: 通过（见条目 1–3）。
- Unverified: 未在真实模型上评测 MEE 提取质量；MEE 仍受 `minMessageChars` 默认 20 与 `maxMessages` 上限约束。
- Plan: 无 open item；代码/文档 `b3c629c`，本 ledger 随后提交。
