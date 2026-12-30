# 0088：记忆整合与离线反思

## 背景

旧 `dsh-context-forge` 的 `memory-consolidate` 把同一工作区、同一 kind、措辞相近的多条记忆交给「记忆」角色模型，生成更短的候选结论。它保留来源 claim 与出处，并用 `derived_from` 记录来源关系。迁移时不能把整合模型塞进 Provider 生命周期，也不能绕过当前的 claim store、scope 可见性、有效性或记忆单一写入者。

本实现恢复的是**受控的派生候选**：整合不删除、不修改来源状态，也不把模型输出当作已经验证的事实。它只新增 `state=candidate` 的 claim，仍由正常召回/生命周期/治理规则决定后续使用。

## 核心与端口边界

- 宿主无关实现位于 `packages/context-memory/src/consolidate.ts`；不读取 DSH 事件、不导入 adapter，也不创建 endpoint 或凭据。
- 模型调用只使用 `MemoryPorts.model`，也就是 memory row 已注入的「记忆」角色模型端口。配置为跟随默认时每次读取宿主当前选择；固定 provider/model 时只携带 provider 与模型名，鉴权仍由宿主 `llm` 负责。
- 没有模型时返回 `skipped: [{ reason: 'no-model' }]`。模型异常、空输出、结构化但缺少 `text` 的输出、没有 support 的簇都安全跳过，不生成编造内容。
- prompt 只包含来源 claim id、kind 与文本，要求模型输出 `{"text":"..."}`；不把会话密钥、工具输出或完整 session 交给整合器。

## 聚类与生成

- 只考虑 `observed` / `candidate` / `semantic` 中仍通过当前 validity 检查的 claim。
- 只合并**完全相同的 `scopeKey` 与 kind**。请求 scope 只决定可见性；父工作区或全局 claim 不会被写成当前子工作区的新来源，避免跨项目继承。
- 词面相似度沿用 `reconcile.textSimilarity` 的确定性 token Jaccard；默认阈值 `0.45`、最多 `5` 个簇、最多扫描 `60` 条 claim。完全相同的措辞由 reconcile 负责，不再单独花一次模型调用。
- 至少两条不同措辞才成为候选簇。已带 `consolidation-reflection` 元数据的派生结论不会立即再次作为来源，避免递归摘要。
- 新 claim 固定使用 `r-<sha256(scope,kind,normText)>` 的稳定 id。`support` 取来源出处并集（去重，最多 8 条）；`_store.consolidation.fromClaimIds` 与 `_store.links[].type = derived_from` 指向来源。
- 同一来源集合已生成过整合结论时，即使模型这次换了措辞，也在调用模型前跳过（`already-exists`）。这比只按输出文本 id 去重更能防止重复候选和重复模型消耗。

## 写入与失败语义

- 模型规划先在 store 外完成；真正写入前获取 memory 写入者 claim 与执行 lease，再重新读取来源。
- 写入前逐簇复核：来源仍存在、状态仍 active、仍通过 validity、kind/scope 未变，且没有被其他写入者改成派生结论。失败簇记为 `source-changed`，不写入。
- `store.commit` 一次提交本次全部新候选；校验失败或提交异常不改变来源、不留下部分候选。`finally` 总是结束 lease，并只释放在本次调用中新建的 writer claim。
- 同一 session slot 的另一个写入者得到 `writer-conflict`，同 owner 的并发执行得到 `writer-busy`；不会删除此前成功的 claim。
- 工具 `memory_consolidate` 只接受 `limit`（1–20，默认 5），从当前会话/配置解析工作区 scope，并传入 sessionId 使用对应 writer slot。

## 自动整合

- 配置位于 memory row：`autoConsolidate: { enabled, limit, threshold, maxClaims }`。默认：

  ```json
  { "enabled": false, "limit": 5, "threshold": 0.45, "maxClaims": 60 }
  ```

  默认关闭，避免在用户未授权时因后台模型调用消耗额度。非法字段逐项回退，不因坏配置影响记忆 row 激活。
- 开启后只在 `agent/disposed` 执行。若自动提取的 session-end 钩子也开启，整合在 `auto.sessionEnd` 完成后运行；如果自动提取或其 session-end 被关闭，整合仍有自己的 session-end 监听。
- 同一 row 实例按 scope 建单飞集合：同 scope 已在整合时不启动第二份，不同 scope 各自独立。异常在行层隔离，不破坏会话结束/清理。
- 自动整合没有独立的持久游标或定时器；它依赖来源集合幂等与派生来源排除，重启后重复触发只会命中 `already-exists`，不会重复写同一来源集合。

## 配置与界面边界

本切片只提供核心/适配器配置与 `memory_consolidate` 工具；bundle 的设置 UI/API、read model 和旧 `context-forge` 的配置文件读取不在本切片内。设置页接线应在后续统一白名单写入与中英文标签，不要直接写 profile。

## 验证

- `packages/context-memory/test/memory-consolidate.test.mjs`：同 kind/scope 聚类、完全重复与派生来源排除、候选/support/`derived_from`、跨 scope 隔离、幂等不重复调用模型、无模型/非法输出/模型异常、writer conflict/busy、commit 异常回滚、模型运行期间来源失效的复核。
- `packages/context-dsh-adapter/test/memory-consolidate.test.mjs`：`memory_consolidate` 工具经固定记忆角色模型端口接线、当前工作区隔离、来源保留、自动关闭默认、开启后 session-end 执行、按 scope 单飞、自动模型异常隔离。
- 既有工具列表断言已更新为包含 `memory_consolidate`，没有删除原有断言。

未验证：没有用真实模型评估整合摘要质量或 token 成本；没有启动真实 DSH 页面点击工具/设置（本切片未改 UI）。自动整合与自动提取同开的真实宿主生命周期排序由同一 listener 内顺序调用保证，真实长会话 E2E 仍应在隔离宿主复验。
