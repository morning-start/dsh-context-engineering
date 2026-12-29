# 0052 · Direct runtime 保存时停止活动 Provider（下一次 pre-step 重启）

- 日期：2026-12-27
- 状态：已实现并通过构建/全量测试（在线重启 E2E 未做）
- 触发：补 [0025](0025-provider-direct-settings.md) 后剩余 direct valid 保存的在线实例自动重启/重挂载。
- 关系：direct API 保存路径显式 stop active provider；依赖 configEditor.editRow 重载 provider row；下一次 pre-step 按新 config 启动。无 UI 变更。

## 1. 保存流程

`handleProviderDirectRequest`：

1. probe/normalize 成功后，editRow 前调用 `stopActiveProvider()`：
   - getService(contextProvider).stopProvider(providerId)（存在则 await；失败/无实例 catch 忽略）；
   - 主动停止当前 service 上的活动实例，避免旧 direct 命令继续运行。
2. `editor.editRow` 写 provider row config.direct（auto 删除）。
3. editRow 后再调用一次 `stopActiveProvider()`（配置重载后的新 service 若已有实例也停掉；best-effort）。
4. 返回原来的 200 `{ok,providerId,direct,probe}`。
- 随后 Provider 在下一个 `agent/pre-step` enter 步骤按新 config/direct 启动。非活动 provider / disabled provider 的 stop 返回 false，无副作用。

## 2. 修改文件

- `packages/context-engineering/src/index.ts`：direct handler 内 stopActiveProvider + editRow 前后调用。
- 文档：本文件、README、migration-status。
- 无新增单测（在线 provider 重启需要启用 provider + agent pre-step E2E；本轮只做构建/既有 tests）。

## 3. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **165 tests / 0 fail**（无新增 test 数量）；provider 28 pass。
- 既有 direct API invalid probe / valid save / cdp-verify 保持通过（上一轮曾验证 valid save probe+config 写入）。
- 本轮无 UI 变更、未重启沙盒；在线运行实例自动重启/重挂载 E2E 仍未做。
- 说明：这是 best-effort stop + 下一 pre-step 再启动，不是同步 restart；保存成功后活动实例会被停下（Provider 在下一次模型步骤前恢复）。

## 4. 边界 / 后续

- 未在当前 sandbox E2E 验证：开启 codegraph + 活动实例 + direct valid save → old instance stop → next pre-step new direct start；需真实 session/agent。
- 若 editRow 重载失败，stop 已发生可能导致 Provider 暂不可用，下一次 pre-step/重试可恢复。
- 其它待迁：userQuestions、非-CodeGraph refresh、project/global skills 隔离、真实 scope restrict E2E、进程树真实 E2E。
