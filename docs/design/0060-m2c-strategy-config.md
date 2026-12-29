# 0060 · M2c：通用策略设置与示例参数

- 日期：2026-12-28
- 状态：M2c 已完成；外部 tarball 安装见 [0061](0061-m2d-external-install.md)，真实 npm publish 阻塞
- 范围：策略 settings schema 的配置保存与运行期合并、设置页策略列表/字段、`strategyPackages` 配置入口；不做策略选择页改造。

## 1. Core：按策略 settings

`CoreConfig` 新增：

```ts
strategySettingsById: Readonly<Record<string, Readonly<Record<string, unknown>>>>
```

配置示例：

```yaml
- id: dsh-context-core
  config:
    strategyPackages:
      - C:/path/to/strategy-package/dist/index.js
    strategySettingsById:
      tool-output-secret-redaction:
        replacement: "***"
```

`ContextPipeline.run` 合并顺序为：

```text
stage settings < strategySettingsById[strategy.id]
```

每项策略只收到自己的覆盖，不串到其他策略。

## 2. 示例策略

`packages/context-strategy-example` 新增 `settings.fields.replacement`（string，默认 `[REDACTED]`），并在 `plan()` 中实际使用。

## 3. Engineering API 与设置页

- `details.strategies` 的每项增加 `settings` schema 与 `settingsValues`；
- `details.strategyPackages` 暴露当前配置路径；
- `/context-engineering/api/algorithm-setting?kind=strategy&id=...&field=...&value=...` 写入 `context-core` 的 `strategySettingsById`；
- `/context-engineering/api/config?setting=core.strategyPackages` 接受逗号/换行分隔的路径并写入 `strategyPackages` 数组；
- 设置页新增“框架策略”区：列出策略 id/stage/title，按 schema 渲染 number/boolean/string/enum 字段，可保存；同时提供“策略包路径”文本框。

## 4. 验证

- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**194 pass / 0 fail**；
- `node --check packages/context-engineering/client.js`：通过；
- `git diff --check`：通过；
- `dsh_plugin_check packages/context-engineering`：0 fail / 2 既有 warn；
- `dsh_project_check packages/context-engineering`：11 pass / 0 warn / 0 fail；
- 新增 core 测试：策略专属 settings 覆盖 stage settings；
- 新增 example 测试：自定义 replacement；
- 新增 bundle 测试：`kind=strategy` 写入 `strategySettingsById`、`core.strategyPackages` 写入数组。

## 5. 未验证/未完成

- 未在真实浏览器点击设置页新控件；
- 当时额外尝试的 headless 策略 redaction smoke 没有从 pointer 预览确认 `***`；后续 [0062](0062-m2-polish-strategy-order.md) 修正了示例策略顺序并确认 `***` 预览；
- 未执行真实 npm publish；M2 的“可发布 SDK / 策略包外部安装”仍需发布和安装验证。
