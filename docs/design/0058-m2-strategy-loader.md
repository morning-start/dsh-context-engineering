# 0058 · M2a：公开 SDK 与社区策略包加载器

- 日期：2026-12-28
- 状态：M2a 已完成；M2b 未开始
- 范围：把 `context-sdk` 变成可发布包，增加策略包 manifest/loader、示例包和 core 的 `strategyPackages` 接线；不做设置页、通用策略 UI、实际 npm publish 与 Provider E2E。
- 结论：外部策略包可以不改 `context-core`，通过显式路径/包名加载，经校验后注册到 `ContextPipeline`；坏包/重复 id 只影响自身。

## 1. 公开 SDK

`sdk/context-sdk/package.json`：

- `private: false`；
- `publishConfig.access: "public"`；
- 仍不依赖 DSH、engine 或存储实现。

本机已用以下命令确认能产出 tarball，**尚未执行 npm publish**：

```text
pnpm --filter @morning-start/dsh-context-sdk pack --pack-destination tmp
→ morning-start-dsh-context-sdk-0.1.0.tgz
```

## 2. 策略包形状

社区包是一个普通 npm 包，导出 `contextStrategyPackage`（或 default）：

```ts
export const contextStrategyPackage = {
  manifest: {
    id: 'acme-pack',
    title: 'Acme pack',
    version: '0.1.0',
    description: '...',
  },
  strategies: [
    defineContextStrategy({
      id: 'acme-json-compact',
      version: 1,
      stage: 'tool-output',
      title: '...',
      deterministic: true,
      usesModel: false,
      plan(input) { /* return ContextProposal */ },
    }),
  ],
}
```

`context-strategy-loader` 提供：

- `loadContextStrategyPackage(specifier, options?)`：加载并校验一个包，失败返回 `{ok:false, failure}`；
- `loadContextStrategyPackages(specifiers, options?)`：逐个加载，失败隔离；
- `registerContextStrategyPackages(registrar, specifiers, options?)`：加载并注册，逐策略隔离重复 id/注册失败；
- `validateContextStrategyPackage(value)`：conformance 校验。

`specifier` 支持包名、绝对/相对路径与 `file:`/`data:` URL；相对路径基于 `baseDir`（默认 `process.cwd()`），裸包名按 Node 解析规则解析。M2a 没有自动扫描 `node_modules` 或安装入口。

## 3. 示例包

`packages/context-strategy-example` 是独立示例包：

- 只依赖 `context-sdk`，不依赖 `context-core`；
- manifest id：`context-strategy-example`；
- 策略：`tool-output-secret-redaction`，将 tool-output/pointer 文本中的 `SECRET_*` 替换为 `[REDACTED]`，保持原始 item 在 Store，不直接写 session；
- loader 测试从包路径加载它，并验证能注册到策略注册器。

## 4. core 接线

`context-core` 配置新增：

```ts
{
  strategyPackages?: string[] // 显式加载的包名/路径/URL
}
```

插件激活时：

1. 先同步提供 `contextCore` 服务并注册 pre-step/tools；
2. `apply` 变成 async，`await registerContextStrategyPackages(...)`；
3. 单包失败只 `logger.warn`，不影响 core 启动；加载完成后策略出现在 `core.context.listStrategies()`。

`ContextCore.config.strategyPackages` 始终是归一化后的字符串数组。

## 5. 验证

- `pnpm --filter @morning-start/dsh-context-sdk build/test`：4 pass；
- `pnpm --filter @morning-start/dsh-context-strategy-loader build/test`：4 pass；
- `pnpm --filter @morning-start/dsh-context-strategy-example build/test`：1 pass；
- `pnpm --filter @morning-start/dsh-context-core test`：21 pass（含从示例包加载策略）；
- 全量 `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**193 pass / 0 fail**；
- `git diff --check`、`dsh_plugin_check`、`dsh_project_check` 结果见提交前门禁记录。

## 6. 边界与下一步

- 未执行 npm publish；仅验证 `context-sdk` 可 pack；
- 没有策略包安装 UI、设置页控件、通用策略列表或按策略保存配置；
- 示例包仅用于验证 loader/contract，不在当前设置页中展示；
- 没有自动发现/安装；`strategyPackages` 需要显式配置；
- M2 5 项中的“算法列表并保存配置”尚未完成，留到 M2b；
- Provider 开启状态的 E2E 当时受 `scope.ctx.tools` 注入错误阻塞；后续已在 [0059](0059-m2b-settings-and-provider.md) 修复并验证。
