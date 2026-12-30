# 内置 Provider 技能包迁移

## 结论

首批迁移 lighten 仓已发布的 Provider 技能资源：8 家 Provider、21 个
`SKILL.md`，以及 Sidegraph 随技能分发的引用、脚本与宿主元数据。资源位于
`packages/context-engineering/providers/`，由唯一发布包携带。

本记录只恢复旧仓已有的技能与运行时替换语义；不改变“Provider 启动时注册
技能、停止时释放”的当前生命周期，也不重做旧 `/enhance` 命令或安装询问。

## 资源与打包

- `providers/<id>/skills/` 来自 `dsh-context-lighten/providers/<id>/skills/`，
  共 38 个文件、21 个 `SKILL.md`；其中 Sidegraph 14 个技能。资源文件按旧仓
  仓库内容原样保留，不依赖旧仓目录运行。
- `packages/context-engineering/package.json` 的 `files` 增加 `providers`、
  `LICENSE`、`THIRD_PARTY_NOTICES.md`；包补上 MIT `license` 字段。
- `docs:links` 项目检查排除 `../../../../` 这样的四层上游相对链接：Sidegraph
  等技能中的链接指向其上游仓库文档，本包不携带那些文档；资源正文保持原样，
  不能为了让本地链接检查通过而改写第三方技能。包内相对资源链接仍会检查。
- `codegraph` 与 `sidegraph` 的上游许可证与 bundle 级 `LICENSE`、
  `THIRD_PARTY_NOTICES.md` 随包分发。
- 技能入口从 bundle 根目录的 `providers/` 解析：打包后的
  `dist/modules/dsh-adapter/provider/builtins.js` 使用发布包内路径；工作区
  adapter 构建从同仓 `packages/context-engineering/providers` 解析，二者不
  写死旧仓绝对路径。

## Manifest 兼容字段

当前 `ProviderManifest.skills` 是技能路径列表，不能表达旧清单的
`skills.dir` / `skills.namePrefix`。本次在现有扁平结构上补两个可选字段：

| 字段 | 语义 |
| --- | --- |
| `skillPrefix?: string` | 每个文件技能 frontmatter `name` 的前缀；例如 Sidegraph 的 `sidegraph-`，`usage` 注册为 `context7-usage`。 |
| `skillNote?: string` | 每份技能正文前追加的运行说明；支持 `{{server}}`，由当前实际 MCP `serverName` 替换。 |

技能正文同时支持旧仓的 `{{server}}` 与 `{{tool:<name>}}`：后者渲染为
`mcp__<serverName>__<tool>`。`registerDeclaredSkills` 可接收当前实例的
`serverName`；Provider 生命周期启动时传入已计算的实例名，agent 作用域再次
注册项目/全局技能时从同一实例快照取名字。这样 project/session 实例使用
唯一后缀时，技能里的工具名仍指向该实例。

`skillPrefix` 只接收不含空白的非空字符串，`skillNote` 必须是字符串；未知
占位符不会被静默解释成工具名。旧 `skills.dir` 不增加运行时扫描：内置清单
已经在加载时把技能目录解析为明确路径，第三方仍可继续声明已有技能名或路径。

## 内置清单

- 既有 7 家 Provider 都声明自己的技能：context-mode、codegraph、context7、
  deepwiki、serena、sidegraph、cocoindex-code。
- 新增纯技能 `context-engineering`（`scope: "skills"`），不声明 MCP 或进程。
- `context-moon` 替代实现同样携带 context-mode 的 usage 技能，避免切换实现后
  文档消失。
- 旧 catalog 的技能顺序和扁平前缀得以保留；运行时说明中的旧产品名改成当前
  Provider 层名称，技能资源本身不改写。

## 验证

- provider-sdk 契约测试接受合法前缀/说明并拒绝非法值。
- adapter 测试检查 8 个内置 Provider、21 个技能、21 个唯一注册名、Sidegraph
  14 个、无未解析占位符、真实实例 `serverName` 的 `{{tool:…}}` 替换，以及
  `context-engineering` 纯技能 Provider 可注册。
- bundle 测试从编译后的 `./provider` 入口检查资源路径位于发布包
  `providers/` 内、21 个技能全部存在，并检查发布字段和许可证文件。
- 实际 `pnpm pack` 后解包：tarball 含 21 个 `SKILL.md` 与 40 个 provider
  文件；从解包后的 dist 加载 catalog 得到 8 家、21 个技能、0 缺失、21 个
  唯一注册名、0 个未解析占位符。解包验证生成物随后删除。

## 未验证 / 未改变

- 未启动真实 DSH 宿主验证工具加载与技能 UI；本轮验证是编译后 catalog、
  driver 注册测试和实际 tarball 内容/加载。
- 未恢复旧仓 `/enhance`、userQuestions 安装卡、持久化初始化 ledger、Provider
  实时重连或展示元数据；这些仍按审计清单分别处理。
