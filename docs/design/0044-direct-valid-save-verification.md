# 0044 · Direct runtime valid 保存路径沙盒验证

- 日期：2026-12-27
- 状态：验证记录（无代码变更）
- 触发：补 [0025](0025-provider-direct-settings.md) 后未在 UI 跑成的 valid direct 保存路径；本轮修正 CDP 测试脚本的 Windows 路径转义并跑通。
- 关系：不改 provider direct API/UI 实现；确认保存前 probe + configEditor 写入有效 override + auto 删除生效。

## 1. 验证方法

- 准备 fake codegraph package：
  - `tmp/fake-codegraph/package.json`：name `@colbymchenry/codegraph`, version `1.6.7`；
  - `tmp/fake-codegraph/entry.mjs`：空模块；
- 沙盒重启后打开 context bundle → codegraph Provider 详情 → direct runtime：
  - runtime 选 node；
  - 解释器路径：真实 Node（`C:/Users/Hanes/.dsh/dsh-runtimes/.../node.exe`，用正斜杠避免 JS 字符串转义）；
  - 入口脚本：fake package 的 `entry.mjs` 绝对路径（正斜杠）；
  - 点击保存。
- 读取 UI notice / error 与 overview `details.provider.direct.codegraph`；随后切回 auto 保存并再次读取。
- 第一次尝试路径中的反斜杠被 JS/模板字符串转义丢失（报「找不到解释器：C:UsersHanes...」），改用正斜杠后通过；这是测试脚本问题，不是 direct API bug。

## 2. 结果

- 保存成功：
  - notice = `已保存`，无 error；
  - overview `direct.codegraph = { runtime:'node', executable:'C:/Users/Hanes/.../node.exe', entry:'E:/.../tmp/fake-codegraph/entry.mjs' }`；
  - 说明 probeDirectRuntime 成功（node 版本/包入口解析），configEditor 写入 provider row config.direct 生效。
- 切 auto 保存：
  - notice = `已保存`；
  - 详情 runtime 回 auto；
  - overview `direct.codegraph = null`（override 已删除）。
- `Runtime.exceptionThrown=[]`。
- 注意：codegraph 在本次沙盒配置中未处于 enabled（provider state 为 null/不在 providers 列表），因此本次只验证了直接配置持久化/probe，不构成「在线运行中 provider 自动重启/重挂载」E2E；该剩余项仍保留。

## 3. 后续 / 边界

- 仍未验证/迁移：开启 codegraph 后保存 direct override 是否触发在线实例重建；目前依赖 configEditor 重载 provider row，缺少显式状态/重启编排测试。
- 其余剩余：bootstrap 安装授权问答、非 CodeGraph refresh、真实 Agent scope restrict E2E、session Provider skills 重建。
