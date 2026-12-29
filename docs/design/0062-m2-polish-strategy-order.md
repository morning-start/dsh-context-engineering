# 0062 · M2 polish：示例策略顺序与策略设置区

- 日期：2026-12-28
- 状态：已完成；真实浏览器点击仍未验证
- 范围：修正示例策略在 context-store 之后的顺序问题，并补设置页框架策略区的可读性细节。

## 1. 示例策略顺序修复

上一轮 headless 看到的 pointer 预览是 `1: SECRET`，没有 `***`。原因不是脱敏逻辑坏了，而是：

1. `tool-output-secret-redaction` 原来是 `order: 20`；
2. 内置 `tool-output-context-store` 是 `order: 10`，先执行；
3. pointer 只保留 `previewChars` 的截断预览，示例策略拿到的是已经截断的 pointer，完整 `SECRET_ABC123` 已不在输入里。

现在示例策略改为 `order: 5`：先对完整工具输出脱敏，再由 context-store 生成 pointer。原始工具输出仍会进入 Store，pointer 指向脱敏后的 item。

真实 headless 重跑结果：

```text
pointerHasRedaction=True pointerHasFullSecret=False
```

pointer 预览现在是 `1: *** mu`，并且 `context_retrieve` 的 pointer id 带 `:redacted`。

## 2. 设置页框架策略区

`packages/context-engineering/client.js` 做了一轮可读性调整：

- 空态改用专门的 `noStrategies` 文案，不再复用“没有注册算法”；
- 策略行补充 `order` 和 `usesModel` 元信息；
- `strategyPackages` 标签明确支持“路径或包名”，并注明逗号/换行分隔；
- 中文/英文文案同步。

## 3. 验证

- example 测试新增 `order < 10` 断言；
- `pnpm build` / `pnpm typecheck` / `pnpm -r --if-present test`：**194 pass / 0 fail**；
- `node --check packages/context-engineering/client.js`：通过；
- `git diff --check`：通过；
- headless pointer 脱敏预览通过。

## 4. 未验证

- 浏览器里实际点击设置页策略字段仍没有做；
- headless 只验证了 pointer 脱敏预览，不代表所有策略设置字段都做了真实点击验证。
