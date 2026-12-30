# 0090 · context-moon 成为支持平台上的默认实现

- 日期：2026-12-29（2026-12-30 从旧分支移植并入 master）
- 触发：0055 的原生直注册方案已有 9 个 `ctx_*` 工具、会话 hooks 与上游回退；context-moon 占用内存更少，用户希望默认使用它。
- 结论：**Windows x64 / Linux x64 上，检测到 context-moon 二进制（`CONTEXT_MOON_BIN` 或 PATH）且配置未显式指定实现时，默认使用 `context-moon` 的 direct tools**（`scope: "global"`，9 个 `mcp__context-mode__ctx_*` 工具）；检测不到二进制或平台不支持时仍默认上游 `context-mode@2.2.24` 的 MCP。显式 `contextModeImplementation` 始终优先，可直接切回 `context-mode`。
- 合并说明：该能力原先在独立分支开发（文档编号占用 0081），master 后来把 0081 用于 [DSH 兼容范围](0081-dsh-compatibility-range.md)。本次按当前代码结构移植，设计记录改编号为 0090；代码差异与旧分支一致（核心纯函数、适配层可用性判定、pack/hook/catalog 解析、实现保存写入显式值）。

## 1. 实现解析

- 新增核心纯函数 `selectContextModeImplementation(value, platform, arch, nativeAvailable)`（`packages/context-core/src/context-mode.ts`）：显式值优先；未配置或未知值仅在 `platform/arch` 受支持且 `nativeAvailable` 时选 `context-moon`；不支持平台的 `context-moon` 值仍归一为上游。
- 可用性由适配层 `packages/context-dsh-adapter/src/provider/context-mode-native.ts` 判定：`contextModeNativeAvailable()` 在受支持平台上按 `CONTEXT_MOON_BIN` 或 PATH 查找 context-moon 可执行文件（`context-moon.exe` / `context-moon`）。核心里不引入 Node 文件系统依赖，保持宿主无关。
- `contextModeDefaultImplementation()` / `resolveContextModeImplementation(value)` 是适配层的默认解析入口；`contextModeProviderPack()`、`findBuiltinProviderPack()`、provider row 的 pack 选择、`context-tool-output` 的 hook runner 与 bundle 的 overview/catalog 都使用它。
- `contextModeDistribution(platform, arch, implementation)` 保持纯分发选择：显式 `context-moon` 在受支持平台仍返回原生分发；未传实现时保持上游默认，由调用方先解析默认实现。

## 2. 配置与 UI

- Provider 行配置 `contextModeImplementation` 缺省即“按可用性默认”；显式 `context-mode` 固定上游，显式 `context-moon` 在受支持平台固定原生实现。
- 保存接口 `POST /context-engineering/api/providers/implementation` 会把所选值写入配置（不再删除 `context-mode` 的 key）；此前删除 key 的写法会让新默认重新变回 moon。
- Provider 详情页的实现方式选项不再把上游标为“默认”；提示说明 Windows x64 / Linux x64 在找到 context-moon 二进制时默认用原生直注册工具，否则回退上游 MCP。

## 3. 工具与 hooks

- 默认选中 context-moon 时，`context-mode` Provider 的 pack 为 `scope: "global"`、无 MCP、无 Node direct runtime，通过 `directTools` 注册 9 个 `mcp__context-mode__ctx_*` 工具；每次调用仍是到共享 daemon 的 `context-moon tool --agent dsh ...` 短命 CLI 桥。
- `context-tool-output` 的 hook runner 在未指定实现时也按同一默认解析选择 context-moon 或上游，不再硬编码上游。
- Provider 未注册（例如 context-mode 没有启用）时，`context-tool-output` 的注册 pack 判断保持原样，hook 仍回退上游分发。

## 4. 验证

- 移植后（2026-12-30，基线为 0082–0089 全部合入后的 master）：`pnpm build`、`pnpm typecheck` 通过；全量测试 **315 pass / 0 fail**（与移植前同为 315，原实现选择测试按新默认语义替换断言，未删除覆盖）。旧分支当轮记录为 251 pass。
- 核心测试覆盖：支持平台且 `nativeAvailable` 为真时默认 moon、不可用或非支持平台默认上游、显式 `context-mode` 永远上游、显式 `context-moon` 在不支持平台归一上游。
- Provider 测试覆盖：无显式实现时按可用性解析 pack；设置 `CONTEXT_MOON_BIN` 为存在的可执行文件（`process.execPath`）后默认 pack 切为 `global` direct tools；显式 `context-moon` 仍可选择；实现保存接口写入显式值。
- 旧分支当轮用隔离的 `context-moon.exe 0.1.0`（`CONTEXT_MOON_BIN` 指向临时安装、`CONTEXT_MODE_DATA_DIR` 指向 `tmp/cm-default-probe-data`）验证默认解析为 `context-moon`、pack 为 `Context Moon` 的 global direct tools，并经 9 个工具工厂实际调用 `ctx_index` → `ctx_search` → `ctx_stats` 成功。**该实测属于旧分支证据**；合并时机器上没有 context-moon 二进制，未重跑真实二进制探测。
- 移植后的隔离宿主复核：未设置 `CONTEXT_MOON_BIN`、PATH 无二进制时，overview 默认解析为上游 `context-mode`（`scope=session`、`hasMcp=true`）；显式保存 `context-moon` 后 overview 与实现保存接口都报 `context-moon`，再切回 `context-mode` 恢复上游。

## 5. 边界

- **context-moon 二进制不随 bundle 分发，也不会自动下载安装**：需要用户先按 context-moon 的 Releases/install 脚本安装到 PATH，或用 `CONTEXT_MOON_BIN` 指定路径。检测不到时默认回退上游，不会让 Provider 暴露 9 个必然 spawn 失败的工具。
- 显式选择 `context-moon` 不会被可用性自动回退；二进制缺失时工具调用会报 spawn 失败，这是显式选择的结果。
- 未做真实 DSH Agent 回合的完整 E2E（模型调用已注册的 9 个工具）；本轮只做了构建、单元/契约测试与真实二进制的直接工具探测。
- macOS / Windows arm64 / Linux arm64 不在 context-moon 支持范围，继续默认上游 MCP。
