# 0059 · M2b：设置页、策略列表与 Provider 注入

- 日期：2026-12-28
- 状态：M2b 已完成；M2c 另见 [0060](0060-m2c-strategy-config.md)
- 范围：补齐 `contextStore` 的 bundle 设置页控件与 API、把已注册框架策略暴露到 bundle overview、修复 `context-provider` 的 `tools` inject；不做通用策略 UI/按策略配置保存/实际 npm publish。
- 结论：用户现在可以在设置页打开工具输出入 Context Store，并调整阈值；overview 能读到已注册策略清单；provider 开启状态下的 headless 入口恢复通过。

## 1. ContextStore 设置页与 API

settings API 新增：

| 操作 | key | 写入 |
|---|---|---|
| 布尔开关 | `toolOutput.contextStore` | `toolOutput.config.contextStore.enabled` |
| 数值 | `toolOutput.contextStoreMinChars` | `contextStore.minChars` |
| 数值 | `toolOutput.contextStorePreviewChars` | `contextStore.previewChars` |
| 数值 | `toolOutput.contextStoreMaxInlineTokens` | `contextStore.maxInlineTokens` |

UI 设置页在工具输出区域提供对应开关和三个数值输入；`deriveEngineeringFeatures` 新增 `toolOutput.contextStore`。

## 2. 策略列表

`buildEngineeringOverview`/`collectDetails` 的 `details.strategies` 现在返回：

```ts
{
  id, version, stage, title, description,
  deterministic, usesModel, order?
}
```

列表来自 `contextCore.context.listStrategies()`；当前只提供数据，不做通用策略卡片/按策略配置保存。

## 3. Provider 注入修复

`packages/context-provider/src/index.ts` 的 `inject` 从 `[]` 改为 `['tools']`。

原因：provider 在 `refreshAgentBinding()` 中通过 `binding.scope.ctx.tools` 应用 per-agent tools restriction；较新宿主会在未声明 inject 时拒绝该访问，报：

```text
cannot get property "tools" without inject
```

修复后，provider 保持开启也能启动。

## 4. 验证

- 全量 `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**193 pass / 0 fail**；
- `node --check packages/context-engineering/client.js`：通过；
- `dsh_plugin_check packages/context-engineering`：0 fail / 2 个既有 warn / 20 pass；
- `dsh_project_check packages/context-engineering`：11 pass / 0 warn / 0 fail；
- provider 开启的 headless smoke：
  - `dsh --profile sb-headless --patch tmp/m2b-provider-overlay.yml --json 'M1_TOOL_PROBE'`
  - 输出 `M1_RETRIEVE_OK marker=M1_ORIGINAL_MARKER originalChars=2032`。

## 5. 未完成

- 没有通用策略 UI：`details.strategies` 尚未渲染为可选择/可配置的算法卡片；
- 没有按策略保存 settings，也没有策略包安装/启用入口；
- `context-sdk` 仍未实际 npm publish；
- M2 验收中的“社区示例出现在算法列表并保存配置”仍缺，留到 M2c。
