# 压缩与记忆的分角色模型配置

## 背景

旧 `dsh-context-forge` 允许压缩与记忆各自选择模型。新仓的两个 Host row
此前只通过 `createHostModelPort(ctx)` 跟随 Agent 默认模型，无法把成本敏感或
延迟敏感的调用固定到单独模型。

模型选择属于 DSH 宿主产品层，不属于 `ModelPort` 算法核心。该配置不保存
API key、endpoint 或请求实现；鉴权、模型列表和实际请求仍完全由宿主 `llm` /
`agentDefaultModel` 服务负责。

## 配置形状与归属

两个角色分别存放在自身的 Host row config 中，避免跨 row 的隐式共享：

```yaml
# dsh-context-compression
model:
  mode: follow          # follow | fixed
  provider: ""
  model: ""
  maxTokens: 1024
  temperature: 0

# dsh-context-memory
model:
  mode: follow
  provider: ""
  model: ""
  maxTokens: 1024
  temperature: 0
```

- `follow`：每次调用重新读取 `agentDefaultModel.currentSelection()`，沿用
  原来“跟随当前默认模型”的语义。
- `fixed`：只使用本角色配置的 `provider` 与 `model`，不依赖当前默认选择。
  固定的 provider/model 必须都非空。
- `maxTokens`：角色级的默认输出预算，范围为 1–1,000,000。算法在单次
  `complete({ maxTokens })` 中传入具体预算时，单次预算优先。
- `temperature`：范围 0–2。
- 读侧对旧值/坏值容错回落为安全默认；API 写入侧严格拒绝非法模式、空字段、
  超范围数字、空白字符和未知字段。

这是一组 Host 产品设置，没有新增 SDK 契约或端点。适配层把行配置转换为现有
`HostModelPort`；`ModelPort` 仍只看到 `complete(prompt)`。

## 适配与路由

`packages/context-dsh-adapter/src/model.ts` 负责：

1. `normalizeModelRoleConfig()` 读取时归一化角色配置并补默认值。
2. `modelRoleConfigError()` 严格校验完整的角色对象。
3. `createHostModelPort(ctx, { role, config })` 按角色生成独立端口：
   `fixed` 使用行内 provider/model，`follow` 每次读取宿主默认选择；
   角色预算和温度传入 `llm.stream()`。

压缩 row 读取自身 `config.model` 创建 `compression` 端口；记忆 row 读取自身
`config.model` 创建 `memory` 端口。两个端口互不覆盖，也不把任何模型调用从
算法核心直接接到 DSH。

## API、read model 与设置页

现有白名单仍通过 `/context-engineering/api/config` 写入：

- `model.compression.mode|provider|model`
- `model.compression.maxTokens|temperature`
- `model.memory.mode|provider|model`
- `model.memory.maxTokens|temperature`

保存使用宿主 `configEditor.editRow()`，不直接改 profile。数值范围在进入
editor 前校验；字符串/固定模式在写入前用同一模型配置校验器验证。read model
的 `details.model` 暴露两个归一化角色，供设置页和后续诊断读取。

设置页在「压缩」和「记忆」配置区各增加「压缩模型 / 记忆模型」小节，包含
模式、Provider、模型名、最大输出 tokens、温度。Provider 与模型名可先填写，
再切换到固定模式；切回「跟随 DSH 当前默认模型」即恢复跟随默认。由于当前
宿主没有向本插件提供模型枚举接口，字段是文本输入，不伪造可选模型列表。

## 验证与边界

- 适配器测试覆盖默认值、归一化、严格校验、fixed 选择、follow 每次重读、
  单次 `maxTokens` 优先以及固定配置不完整时的拒绝。
- 两个 row 各有一条通过 `llm.stream()` 捕获实际 provider/model 的接线测试，
  证明压缩与记忆端口读取各自 row 配置。
- bundle 测试覆盖 API 合法写入、非法写入拒绝、两个角色互不污染以及 read
  model 回读；另有客户端中英文标签与两个角色入口的静态断言。
- 没有运行真实浏览器/视觉验收；没有连接真实模型质量评测。文本输入是当前
  宿主能力下有意保留的限制。
