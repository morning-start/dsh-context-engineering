# 0089 — 自动记忆提取策略的设置 API 与 UI

## 背景

0086 恢复了自动提取的阈值、游标和分批，但策略只能直接改 memory row 配置，
设置页仍只有旧的“回合结束提取”开关。直接改配置不能让用户看到默认值，也容易出现
`extractOnTurnEnd` 与 `memoryAuto.enabled` 两套开关显示和运行时不一致。

## 单一真源与兼容

- `memoryAuto.enabled` 是运行时策略的显式开关；`extractOnTurnEnd` 保留为旧 profile
  和旧客户端路由的兼容字段。
- 设置页和 `/settings?setting=memory.extract` 继续作为主开关，但保存时同时写
  `extractOnTurnEnd` 和 `memoryAuto.enabled`。新增的
  `/settings?setting=memoryAuto.enabled` 是同一语义的别名，也只写这一对字段。
- 读取时按运行时规则解析：`memoryAuto.enabled` 显式存在时优先；否则从
  `extractOnTurnEnd !== false` 推导。因此只带旧字段的 profile 仍可显示和关闭；
  `features.memory.extract`、read model 和 memory row 使用同一解析结果。
- 策略对象内的阈值和布尔写入前先把当前策略规范化为完整的七个字段，保留旧配置的
  有效值并修复损坏值。`memoryAutoBatchLimit` / `memoryAutoBatchMessages` 仍直接写
  row 根字段，避免创建第二套持久字段。

## 字段与 API

读取来自 `GET /context-engineering/api/overview` 的 `details.memoryAuto`：

```json
{
  "enabled": true,
  "afterTurns": 10,
  "afterSteps": 100,
  "afterCompressions": 5,
  "afterMinutes": 0,
  "onSessionEnd": true,
  "onAgentCall": true,
  "batchLimit": 12,
  "batchWindow": 40
}
```

| 设置键 | 写入位置 | 范围 / 值 |
| --- | --- | --- |
| `memory.extract` / `memoryAuto.enabled` | `extractOnTurnEnd` + `memoryAuto.enabled` | boolean |
| `memoryAuto.afterTurns` | `memoryAuto.afterTurns` | 0–10000 整数，0 关闭该条件 |
| `memoryAuto.afterSteps` | `memoryAuto.afterSteps` | 0–1000000 整数，0 关闭该条件 |
| `memoryAuto.afterCompressions` | `memoryAuto.afterCompressions` | 0–100000 整数，0 关闭该条件 |
| `memoryAuto.afterMinutes` | `memoryAuto.afterMinutes` | 0–525600 整数，0 关闭该条件 |
| `memoryAuto.onSessionEnd` | `memoryAuto.onSessionEnd` | boolean |
| `memoryAuto.onAgentCall` | `memoryAuto.onAgentCall` | boolean |
| `memoryAuto.batchLimit` | `memoryAutoBatchLimit` | 1–200 整数 |
| `memoryAuto.batchWindow` | `memoryAutoBatchMessages` | 1–200 整数 |

开关走既有白名单 `/context-engineering/api/settings`；数值走白名单
`/context-engineering/api/config`。写入仍由宿主 `configEditor.editRow` 持久化，
非法值、未知设置或越界值在任何 `editRow` 调用前返回 400。核心策略逻辑、游标和
分批规则不在此切片修改。

## UI 与验证

- 设置 →「上下文工程」→「记忆」保留主开关，标签改为“自动记忆提取”；其下增加
  “自动提取策略”小节，显示阈值、会话结束/主动调用开关和批量窗口。
- 中英文标签成对添加；使用现有 NumberSetting / SettingRow，不新增宽控件或价格信息。
- 测试覆盖默认值回读、旧 `extractOnTurnEnd` profile、两种启用路由的同步、每个字段
  保存/回读、非法值不落盘、读取模型与 feature 一致性，以及客户端双语标签/写路径。

未验证：本切片以 API、read model 和客户端静态断言为主；没有启动真实浏览器做
1440/390、浅/深主题或视觉验收。
