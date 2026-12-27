# 0020 · Provider 直连运行时（direct runtime）核心与驱动接入

- 日期：2026-12-27
- 状态：核心/驱动已实现并通过单测
- 触发：继续迁移 Provider；承接 round 4 后的剩余「Provider direct runtime/tools.deny」。
- 关系：本轮先迁 **direct runtime 的解析、override、探测、启动命令覆盖和内置 manifest 描述**；Provider Settings 页的 direct 控件与 `tools.deny` 执行仍未完成（见边界）。无 UI 变更。

## 1. SDK manifest

`sdk/provider-sdk` 增加（向后兼容）：

- `DIRECT_RUNTIMES = ['python','node']`、`ProviderDirectRuntime`；
- `ProviderDirectSpec { runtime; package?; version?; minVersion?; entry?; module?; call?; args }`（node 用 package+entry，python 用 package+module+call）；
- `ProviderDirectOverride { runtime:'auto'|ProviderDirectRuntime; executable:string; entry:string }`；
- `ProviderToolsPolicy { deny?: readonly string[] }`；
- `ProviderManifest.direct?`、`tools?`、`upstreamVersion?`。

`defineProviderPack` 仍 spread manifest，保留新字段。

## 2. direct.ts（从 lighten `packages/sdk/src/direct.js` 迁入）

新增 `packages/context-provider/src/direct.ts`，导出：

1. `validateDirectSpec(direct,id,mcp)`：只允许 stdio；runtime node/python；args string[]；node 要求 package+安全相对 entry；python 要求 dotted module + identifier call；校验 version/minVersion 格式；返回规范化 spec。
2. `readDirectOverride(provider, value)`：仅 runtime 匹配且 executable 非空时视为有效 override，否则 auto。
3. `normalizeDirectOverride(provider,value)`：Settings 写入形状验证；auto/null → auto；runtime 必须匹配；executable 必填；node 保留 entry，python 清空 entry。
4. `resolveNodeEntry(provider, override, opts)`：
   - override.entry 非空：按绝对路径或 cwd 解析并向上查找 package.json（最多 12 层）确认包名/版本；
   - 否则在 node 可执行目录/上级 node_modules、Windows APPDATA/LOCALAPPDATA npm 全局目录、npm/npm_config_cache 的 `_npx` 缓存下搜索 package；返回原版本匹配项，找不到匹配则退到首个 fallback，再找不到抛带指引的错误。
5. `buildDirectLaunch(provider,value,opts)`：auto 返回 null（保留 manifest 的 command）；python 返回 `{command:executable,args:['-I','-c', import code, ...spec.args]}`；node 返回 `{command:executable,args:[resolvedEntry,...spec.args]}`；解释器不存在抛错。
6. `probeDirectRuntime(provider,value,opts)`：不启动 MCP server，只校验解释器/依赖/入口：
   - 通用：normalize、可执行文件存在；
   - python：`-I -c` 探测脚本导入 module、读取 package version、minVersion 比较；
   - node：`-e process.stdout.write(process.version)` 获取版本、minVersion 比较、resolveNodeEntry、版本匹配 warning；
   - 返回 `{ok,message,warnings,...details}`，统一中文可读 message。

（未迁 `upstreamVersion` 之外的 provider package 版本清单逻辑；内置 manifest 的 version/upstreamVersion 已填。）

## 3. Driver / service 接入

### 3.1 Driver

`ProviderDriverOptions` 新增 `directOf?: (providerId)=>unknown`。`startMcp` 在 `mcpInputOf(pack)` 后、host.validate 前调用：

```ts
const launch = buildDirectLaunch(manifest, options.directOf(manifest.id))
if (launch !== null) config = { ...config, command: launch.command, args: launch.args }
```

如果 override 无效/解析失败，返回 `{ok:false,reason:'direct-runtime-failed',message}`，不会 mount 原始 npx/uvx 命令。

### 3.2 Service / plugin config

- `ProviderServiceConfig` 新增 `direct: Readonly<Record<string,unknown>>`，`readProviderServiceConfig` 从 `config.direct` 按 provider id 读取对象条目（只保留 object 条目）。
- `packages/context-provider/src/index.ts` 在创建 driver 时传 `directOf: id => direct[id]`，service 仍使用同一份 raw config。
- 因而在插件配置中写：
  `direct: { "context-mode": { "runtime":"node", "executable":"...\\node.exe", "entry":"...\\cli.mjs" } }`
  即会让 driver 用 override 的 command/args mount MCP。当前没有 `/direct` HTTP/API/设置页控件——只能由 config/host 注入。

### 3.3 内置 manifest

为 `builtins.ts` 的 4 个 stdio Provider 填入 forge/lighten 的 direct 描述与 `upstreamVersion`：

- context-mode：node，package `context-mode@2.2.24`，entry `cli.mjs`，args `server --agent claude-code`，minVersion `24.15.0`，tools.deny `ctx_upgrade,ctx_doctor`（仅声明，尚未执行）；
- codegraph：node，`@colbymchenry/codegraph@1.6.7`，entry `npm-shim.js`，args `serve --mcp`；
- serena：python，`serena-agent@2.1.0`，module `serena.cli`，call `top_level`，args 与 lighten 相同；
- sidegraph：python，`sidegraph@0.41.0`，module `sidegraph.host.mcp_entry`，call `main`，args `--repo-root`。

context7/deepwiki（streamable-http）没有 direct。

## 4. 修改文件

- `sdk/provider-sdk/src/index.ts`：direct/tools/upstreamVersion 类型。
- `packages/context-provider/src/direct.ts`（新）：校验/override/node entry/python launch/probe。
- `packages/context-provider/src/builtins.ts`：4 个 direct 描述 + upstreamVersion + context-mode tools.deny。
- `packages/context-provider/src/driver.ts`：directOf option、startMcp 覆盖 command/args、direct-runtime-failed。
- `packages/context-provider/src/service.ts`：config.direct。
- `packages/context-provider/src/index.ts`：directOf 接线、导出 direct。
- `packages/context-provider/test/provider.test.mjs`：新增 direct 单测（validate/normalize/resolve/probe/driver mount override）；既有 provider 测试保持。
- 文档：本文件、README、migration-status。

## 5. 验证

- `pnpm build`、`pnpm typecheck` 通过；全量 **142 tests / 0 fail**（141 + 1）；provider 包 **13 pass / 0 fail**。
- 新 provider 单测：
  - fake node package（`package.json` name/version、`entry.mjs`）在 temp 目录；
  - validateDirectSpec 返回 node 规范 spec；
  - normalize override（runtime node、executable=process.execPath、entry=绝对 entry）；
  - buildDirectLaunch 返回 `{command:process.execPath,args:[entryFile,'serve']}`；
  - probeDirectRuntime 返回 `ok:true,versionMatch:true` 且 message「检查通过」；
  - 用真实 `createProviderDriver` + fake `mcpClientHost` + directOf 启动 pack：host.mount 收到的 config.command/args 被 override 替换。
- 未做真实 npx/uvx 包解析/真实 Python 运行时探测测试（仅 fake node package + process.execPath 路径）；未做 UI/CDP（无 UI 控件）；上一轮 UI 回归保持有效。

## 6. 已知边界 / 后续

- 未实现 Settings 页/HTTP API 的 direct 运行时配置、保存前 probe/setDirect、自动重启在线实例。当前只能通过插件的 `direct` config 对象注入。
- `tools.deny` 目前只在 manifest 类型和 context-mode 数据中声明，**尚未在执行层调用 tools.restrict**；session/project 级隔离、按会话启动/停止、工具可见性过滤仍在后续切片。
- 未迁 lighten 的 project/session scope 多实例策略、技能可见性限制、Context Mode 工具管线/hook。
- direct 只支持 lighten 的 node/python 两种运行时与依赖解析；未做平台 package 二进制/版本自动安装。
