# 0049 · Bootstrap "总是自动安装" 同意持久化

- 日期：2026-12-27
- 状态：已实现并通过单测/契约构建（UI 分支未 sandbox 触发）
- 触发：补 [0045](0045-bootstrap-install.md) 后 bootstrap 安装授权问答的「总是让 Agent 自动安装」等价物：显式按钮 + 持久化 installConsent。
- 关系：复用 0045 install 按钮与 install()；provider row 新增 installConsent map；无 schema/算法变更。

## 1. 配置 / pre-step 自动安装

- Provider row config 新增可选 `installConsent: Record<string, boolean>`。
- provider plugin apply 读取 raw.installConsent（isObject 对象）。
- `agent/pre-step` 对 bootstrap provider ensure：
  - ensure 结果若 `state='needs-install'` 且带结构化 install 且 `installConsent[bootstrapId]===true` → 自动调用 `bootstrap.install(bootstrapId, providerRoot)`（后台，不阻塞 action；gated provider 仍需 ready 后下一步 start）。
  - 未同意则保持 needs-install（用户可点安装/重试）。
- 同一次 apply 读取 consent；修改 consent 通过 configEditor 写 row 后会重载 provider plugin，raw 重新读取。

## 2. API

`POST /context-engineering/api/providers/bootstrap/consent?providerId=<id>&value=true|false`：

- providerId 缺失或 value 非 true/false → 400；
- loader/provider row/editor 不可用 → 503；
- configEditor.editRow 写 provider row config.installConsent[id] = true，或 false 时 delete；
- 返回 `{ok:true,providerId,consent}`。
- 无 root 参数（consent 是 provider 级别的）。

## 3. UI

Provider 详情 bootstrap row 在 state=`needs-install` 且 `row.install` 存在时，除「安装依赖后重试」外新增：

- 「总是自动安装 / Always auto-install」按钮 `data-engineering-bootstrap-consent=true`；
- 点击 `saveConsentInstall(row)`：
  1. POST consent API value=true（写配置并重载 provider plugin）；
  2. POST install API 立即执行固定安装 + ensure；
  3. load overview 并提示「已保存」；busy 时显示 saving。
- 中英 label `bootstrapAlwaysInstall`。
- 无取消/关闭 consent 的 UI（可再次调用 API value=false，或后续加开关）。

## 4. 修改文件

- `packages/context-provider/src/index.ts`：raw installConsent、pre-step ensure `.then` 自动 install。
- `packages/context-engineering/src/index.ts`：POST consent route + handler。
- `packages/context-engineering/client.js`：bootstrapAlwaysInstall label；saveConsentInstall；needs-install install 按钮组新增 consent 按钮。
- 文档：本文件、README、migration-status。
- （无新增单测；本轮只复用既有 build/tests/UI 回归）

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **164 tests / 0 fail**（无新增 test 数量）；provider 27 pass。
- 沙盒重启 + cdp-verify 全链路通过（23 卡、设置、provider 详情等），`Runtime.exceptionThrown=[]`。
- 未在 sandbox 实际触发 consent 按钮 / consent API（需要 needs-install 状态；本机 codegraph/uvx/graphify 均已安装，难以制造）；自动安装 pre-step 分支与 API/配置逻辑通过类型/构建，未单测。诚实边界：该分支仍需真实缺安装环境验证。

## 6. 边界 / 后续

- 未实现 userQuestions 多选项交互（一次性授权/总是/手动/跳过提问），本 consent 是显式按钮版"总是自动安装"。
- consent 仅本次配置持久；修改 config 后 provider plugin 重载，当前正在运行中的 bootstrap 任务会被新实例替换。
- install 仍无 abort signal（0040 的 cancel 不覆盖 install 阶段）；PATH 刷新见 0048。
- 非 CodeGraph 专门 refresh、project/global skills 隔离、真实 Agent scope restrict E2E、direct 在线重启仍未迁。
