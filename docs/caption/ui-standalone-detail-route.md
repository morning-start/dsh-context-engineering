# Caption: Context Suite 独立详情路由

- Task: 为 Context Suite 增加只读独立详情页 `/context-suite/detail`，支持 `view=overview|session` 与 `capability` 查询参数；在设置/侧边栏/会话 tab 的详情中提供「在新页面打开」链接。沿用现有读接口，不新增写路径。
- Criteria:
  - suite 注册 exact 路由 `/context-suite/detail`（auth required），返回独立 HTML 页面；
  - 页面能读取 `/context-suite/api/overview` 或 `/context-suite/api/session?sessionId=...`，按 capability 展示标题、运行详情与原始状态，并提供刷新/返回/错误态；
  - 三处 UI 详情可跳转到独立页，URL 带正确的 view/capability/sessionId；
  - 构建、类型检查、测试、插件检查通过；沙盒验证页面可取数与截图；文档回填；工作区干净。
- Gate: `pnpm build`、`pnpm typecheck`、`pnpm test`、`dsh_project_check`、`dsh_plugin_check`；沙盒页面访问与截图。
- Flow: code change
- Approved: 2026-12-26，用户明确要求「继续完成UI」；独立详情路由是此前持续列出的 UI 收尾项。

## Plan

1. [x] 服务端：注册独立详情页路由与只读 HTML | gate: 页面路由可访问、包含取数逻辑 | done: 1
2. [x] 客户端：三处详情增加「在新页面打开」链接 | gate: DOM href 正确、可跳转 | done: 2
3. [x] 沙盒验证、门禁、文档与提交 | gate: 页面取数/截图 + 全量检查通过 | done: 3

## Entries

## 1. 服务端独立详情页

- Saw: `webServer` 支持 `WebRoute` 的 `'exact' | 'prefix'` 路由，且 `auth: 'required'` 可用于独立页面；现有 API 只有 `/context-suite/api` 前缀。
- Decided: 新增 `SUITE_DETAIL_PATH = '/context-suite/detail'`，注册 `exact` 路由并返回只读 HTML；页面按 `view=overview|session` 读取现有 API，不增加新的数据接口。
- Did: 在 `packages/context-suite/src/index.ts` 增加 `sendHtml`、独立详情 HTML（取数、刷新、返回、错误态、运行详情/原始状态）与 `createSuiteDetailPageHandler`；在 `registerStatusRoute` 内同时注册 API 前缀与详情 exact 路由。
- Evidence: 沙盒请求 `/context-suite/detail?view=overview&capability=compression` 返回 `200 text/html; charset=utf-8`，包含页面标题与 `/context-suite/api/overview` 取数逻辑；缺少 sessionId 时页面显示「读取失败：缺少 sessionId 参数」。
- Outcome: done

## 2. 三处 UI 的独立页链接

- Saw: `CapabilityDetail` 是三处共用详情组件，只有返回按钮，没有新页面入口。
- Decided: 给 `CapabilityDetail` 增加可选 `detailHref`，在详情导航中渲染「在新页面打开」链接；设置和侧边栏传 `view=overview`，会话 tab 传 `view=session&sessionId=...`。
- Did: 更新 `packages/context-suite/client.js` 本地化、`CapabilityDetail` 与三处调用点。
- Evidence: DOM 检查设置/侧边栏 href 均为 `/context-suite/detail?view=overview&capability=compression`；会话 tab href 为 `/context-suite/detail?view=session&sessionId=session-c90a386d-90f3-4225-bd65-1e4d68039c17&capability=memory`；链接带 `target="_blank"`。
- Outcome: done

## 3. 沙盒验证、门禁、文档与提交

- Saw: 独立页 overview 压缩、session 记忆均可渲染并显示原始状态；缺 sessionId 显示中文错误；三处链接 href 正确。
- Decided: 页面只读复用现有接口，不添加新的 API 数据契约；文档记录页面参数与验证结果。
- Did: 截图 `tmp/ui/detail-route-overview-1280.png`、`tmp/ui/detail-route-session-1280.png`；更新 `README.md`、`docs/design/0001-architecture.md`、`docs/design/0004-ui-card-redesign-notes.md`、`docs/migration-status.md`；提交代码 `a483e65` 与文档 `9ef5ad7`。
- Evidence: `node --check packages/context-suite/client.js` 通过；`pnpm build`、`pnpm typecheck`、`pnpm test` 全部通过，共 102 项测试；`dsh_project_check` 11 pass / 0 fail；`dsh_plugin_check` 0 fail、2 个既有 warning。
- Outcome: done

## Close

- Criteria: 全部满足——独立详情页路由已注册并可在沙盒打开 overview/session 两种视图；三处详情有正确的新页面链接；门禁通过。
- Gate: 通过（见条目 1–3）。
- Unverified: 设置弹窗 390px 导航截图仍未做；更多配置项未做；独立页只做只读展示，未做写操作。
- Plan: 无 open item；代码 `a483e65`，文档 `9ef5ad7`，本 ledger 随后提交。
