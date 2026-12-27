# 0047 · Bootstrap uvx 缺失的结构化安装命令

- 日期：2026-12-27
- 状态：已实现并通过单测
- 触发：补 [0045](0045-bootstrap-install.md) 后，uv/uvx 缺失时只有命令文本、没有可点击安装的 structured install。
- 关系：沿用 0045 的 install()/按钮；为 Serena / CocoIndex / Sidegraph 的 uvx 缺失补 `install={command,args}`，使用平台固定官方安装命令。

## 1. uvInstallCommand

bootstrap.ts 内部 helper：

- Windows：`{command:'powershell', args:['-ExecutionPolicy','ByPass','-c','irm https://astral.sh/uv/install.ps1 | iex']}`
- 其他：`{command:'sh', args:['-c','curl -LsSf https://astral.sh/uv/install.sh | sh']}`

这是固定命令（非用户输入）；由 exec 的 fixed argv 执行。Windows powershell 内固定 pipeline 执行官方脚本；没有额外参数插值。

## 2. 应用位置

- Serena：uvx command not found → needs-install，command=format installer，install=uvInstall。
- CocoIndex：init/index 两次 uvx missing 都带同样的 install。
- Sidegraph：sidegraph-init 阶段 uvx missing → needs-install + install。
- 现有 codegraph npm / sidegraph uv tool graphify 的 install 不变。
- 因此 Provider 详情 needs-install 行对这些 provider 也会显示「安装依赖后重试」按钮；点击 install() 执行固定命令，成功后 ensure 重跑。

## 3. 修改文件

- `packages/context-provider/src/bootstrap.ts`：uvInstallCommand helper；Serena/CocoIndex/Sidegraph missing-uvx returns include install。
- `packages/context-provider/test/provider.test.mjs`：platform-specific uv install command 测试。
- 文档：本文件、README、migration-status。

## 4. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **163 tests / 0 fail**（162 + 1）；provider **26 pass**。
- 新测试：
  - fake exec 始终返回 command not found: uvx；serena ensure → needs-install；
  - progress.install 存在；Windows 期间 command=powershell 且 args 含 astral.sh/uv/install.ps1；其他平台 sh + install.sh；command 文本包含 astral.sh。
- 既有 bootstrap install/cancel/TTL/roots/实例测试保持通过。
- 无 UI 改动（按钮逻辑已在 0045 实现），未重启沙盒。

## 5. 边界 / 后续

- 安装器执行后不自动补 PATH / 重新探测 shell 环境；install 成功后会 ensure uvx，可能仍需重启或 PATH 更新（和 lighten 相比缺少 PATH 注入）。
- 没有 userQuestions 多选项/总是允许持久化；只有显式按钮一键安装。
- Sidegraph 缺 graphify 但 uv 也缺时仍先走 graphify install（uv 不在时安装 fail），未做完整串行安装授权。
- 真实 Agent scope restrict E2E、direct 在线重启未迁。
