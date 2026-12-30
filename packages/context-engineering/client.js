window.__ModuleLoader__.load({
  id: `@morning-start/dsh-context-engineering`,
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    const React = require('react')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const NS = 'contextEngineering'
    const inject = ['slots', 'locale']

    const zh = {
      title: '上下文工程',
      subtitle: '选择算法与工具，统一管理上下文增强',
      refresh: '刷新',
      refreshing: '刷新中…',
      updated: '更新于',
      loading: '正在读取状态…',
      loadError: '读取状态失败',
      retry: '重试',
      conflicts: '检测到写入冲突',
      conflictHint: '以下插件与本插件争夺同一类写入器，建议只保留一侧启用。',
      noConflicts: '未检测到冲突插件。',
      services: '服务',
      present: '已就绪',
      missing: '缺失',
      required: '必需',
      phases: 'Phase 顺序',
      writers: 'Writer 占用',
      noWriters: '当前没有 writer 占用',
      compression: '压缩',
      algorithm: '算法',
      policy: '策略',
      runs: '最近压缩次数',
      memory: '记忆',
      claims: 'Claim 数量',
      algorithms: '算法数量',
      provider: 'Provider',
      idle: '空闲回收',
      providers: '已配置 Provider',
      noProviders: '未配置 Provider。可在插件配置的 providers 中启用内置清单。',
      toolOutput: '工具输出',
      interceptors: '拦截器',
      stats: '统计',
      hookEnabled: 'Hook 启用',
      contextModeEnabled: 'Context Mode 外置',
      activePlugins: '活动插件',
      configHint: '此页显示当前生效配置；开关会写入对应 Host row 的配置并触发重载，其他值请编辑 row 配置。',
      settings: '设置',
      settingsHint: '开关会写入对应 Host row 的配置；保存后该 row 会重载。',
      switches: '功能开关',
      health: '健康状态',
      healthReady: '就绪',
      healthDegraded: '需要处理',
      healthSummary: '服务就绪',
      featuresSummary: '功能启用',
      subsystems: '子系统状态',
      advanced: '高级：生效配置与运行状态',
      notAvailable: '未启用或服务缺失',
      lastRuns: '最近运行',
      configured: '已配置',
      ready: '就绪',
      panelHint: '本面板只读；全局开关与冲突处理请在「设置 → 上下文工程」中修改。',
      openSettings: '打开设置',
      tabLabel: 'Context',
      usage: '上下文用量',
      usageUnavailable: '暂无会话用量数据',
      budget: '注入预算',
      introBudget: '最近一次 pre-step 注入预算：全局上限、已用、剩余与来源配额。',
      budgetLimit: '预算上限',
      budgetUsed: '已用',
      budgetRemaining: '剩余',
      budgetSources: '按来源',
      budgetQuotas: '来源配额',
      budgetAt: '预算时间',
      pipeline: '策略管线',
      introPipeline: '最近策略运行记录（全局最近 10 条）。',
      noTraces: '暂无策略运行记录',
      scope: '范围',
      lastRecall: '最近召回',
      lastExtract: '最近提取',
      hits: '命中',
      extracted: '抽取',
      noActivity: '暂无记录',
      lastRun: '最近一次',
      noRuns: '暂无运行记录',
      copyDiagnostics: '复制诊断',
      copied: '已复制',
      copyFailed: '复制失败',
      globalScope: '全局统计',
      sessionScope: '会话范围',
      compressionAuto: '自动压缩',
      memoryRecall: '记忆召回',
      memoryExtract: '自动记忆提取',
      memoryAutoTitle: '自动提取策略',
      memoryAutoHint: '达到任一非零阈值才在回合结束时提取，0 关闭该条件。启用开关同时控制自动提取和 memory_extract_now。',
      memoryAutoAfterTurns: '轮次阈值',
      memoryAutoAfterSteps: '步数阈值',
      memoryAutoAfterCompressions: '压缩次数阈值',
      memoryAutoAfterMinutes: '分钟阈值（0 关闭）',
      memoryAutoOnSessionEnd: '会话结束时补提取',
      memoryAutoOnAgentCall: '允许 memory_extract_now 主动提取',
      memoryAutoBatchLimit: '每批最多提取草稿数',
      memoryAutoBatchWindow: '单批最多消息数',
      toolOutputHook: '工具输出处理 Hook',
      toolOutputContextStore: '工具输出入 Context Store',
      frameworkStrategies: '框架策略',
      frameworkStrategiesHint: '已加载的社区策略，按 stage / order 自动运行；参数保存到 context-core。',
      noStrategies: '还没有加载框架策略。',
      strategyPackages: '策略包路径或包名（逗号/换行分隔）',
      strategyNoSettings: '这个策略没有可调参数。',
      enabled: '已启用',
      disabled: '已停用',
      saving: '保存中…',
      openInNewPage: '在新页面打开',
      saved: '已保存',
      disablePlugin: '禁用该插件',
      disabling: '正在禁用…',
      actionFailed: '操作失败',
      none: '无',
      yes: '是',
      no: '否',
      raw: '原始状态',
      status: '状态',
      viewDetails: '查看详情',
      back: '返回',
      runtimeDetails: '运行详情',
      system: '系统',
      introCompression: '折叠旧上下文，保留关键约束、失败线索与最近消息。',
      introMemory: '持久化规则、偏好与事实，在需要时按范围召回。',
      introProvider: '管理 MCP 与技能来源的启动、挂载和空闲回收。',
      introToolOutput: '拦截并压缩工具输出，支持大输出外置与文本替换。',
      introSystem: '查看服务、阶段、写入器和活动插件的全局诊断信息。',
      introUsage: '当前会话的上下文占用与最近一次计量。',
      providerConfigHint: 'Provider 清单在对应 Host row 的 providers 配置中维护。',
      configuration: '配置',
      save: '保存',
      modelConfigCompression: '压缩模型',
      modelConfigMemory: '记忆模型',
      modelConfigHint: '跟随会在每次调用时读取 DSH 当前默认模型；固定只保存 provider 和模型名，鉴权与请求仍由 DSH 处理。',
      modelMode: '模式',
      modelFollow: '跟随 DSH 当前默认模型',
      modelFixed: '固定模型',
      modelProvider: 'Provider',
      modelName: '模型',
      modelMaxTokens: '最大输出 tokens',
      modelTemperature: '温度 (0–2)',
      triggerRatio: '触发阈值',
      targetRatio: '目标上下文比例（算法提示）',
      retainRatio: '保留最近上下文比例',
      yieldRatio: '让给宿主压缩阈值',
      cooldownMs: '冷却时间 (ms)',
      ceilingRatio: '硬顶比例',
      growthFloorTokens: '增长闸 (tokens)',
      growthFloorRatio: '增长闸窗口比例',
      minStepsBetween: '两次自动压缩最少步数',
      autoRuns: '自动运行',
      autoSteps: '当前步数',
      autoGrown: '距上次增长 (tokens)',
      recallLimit: '召回条数',
      recallBudgetTokens: '召回预算 (tokens)',
      truncateMaxChars: '截断字符上限',
      truncateMaxLines: '截断行数上限',
      idleMs: '空闲回收 (ms)',
      directRuntimeTitle: '直连运行时（可选）',
      directRuntimeHint: '使用指定的 Node/Python 解释器绕过 npx/uvx；保存前会校验依赖与入口。',
      directRuntime: '运行时',
      directRuntimeAuto: '自动（Manifest 命令）',
      directRuntimeExecutable: '解释器可执行文件',
      directRuntimeEntry: '入口脚本（Node，可留空）',
      directRuntimeSave: '保存直连运行时',
      implementationTitle: '实现方式',
      implementationHint: 'Windows x64 / Linux x64 在找到 context-moon 二进制（PATH 或 CONTEXT_MOON_BIN）时默认使用 Context Moon，直接注册 9 个 ctx_* 工具；找不到时回退上游 Context Mode 的 MCP 服务。',
      implementation: '实现',
      implementationContextMode: 'Context Mode（上游 MCP）',
      implementationContextMoon: 'Context Moon（原生直注册工具）',
      implementationSave: '保存实现方式',
      implementationUnavailable: '当前平台不支持 Context Moon',
      bootstrapTitle: '项目初始化',
      bootstrapRoot: '项目根',
      bootstrapCommand: '命令',
      bootstrapRetry: '重试初始化',
      bootstrapCancel: '取消初始化',
      bootstrapInstall: '安装依赖后重试',
      bootstrapAlwaysInstall: '总是自动安装',
      bootstrapLog: '初始化日志',
      algorithmSetting: '默认压缩算法',
      scopeKey: '默认范围',
      memoryRecaller: '默认召回算法',
      defaultAlgorithm: '默认（不指定）',
      memoryExtractor: '默认提取算法',
      truncateMode: '截断模式',
      truncateHead: '保留头部',
      truncateTail: '保留尾部',
      truncateHeadTail: '保留头尾',
      recallPriority: '召回优先级',
      reconcileUpdateSimilarity: '记忆对账：更新相似度阈值',
      reconcileRelatedSimilarity: '记忆对账：关联相似度阈值',
      reconcileMaxRelated: '记忆对账：最多关联数',
      memoryHttpTitle: 'HTTP Embedding / Rerank（可选）',
      memoryHttpHint: '填写完整 endpoint URL；留空时回退环境变量 DSH_CONTEXT_*，都没有则不启用对应信号。',
      embeddingUrl: 'Embedding 服务 URL',
      embeddingModel: 'Embedding 模型',
      embeddingApiKeyEnv: 'Embedding API Key 环境变量名',
      embeddingTimeoutMs: 'Embedding 超时 (ms)',
      testEmbedding: '测试 Embedding 连接',
      rerankUrl: 'Rerank 服务 URL',
      rerankModel: 'Rerank 模型',
      rerankApiKeyEnv: 'Rerank API Key 环境变量名',
      rerankTimeoutMs: 'Rerank 超时 (ms)',
      testRerank: '测试 Rerank 连接',
      testing: '测试中…',
contextReplaceTriggerBytes: 'Context Mode 替换阈值 (bytes)',
contextReadDenyBytes: 'Context Mode 整文件读取拦截阈值 (bytes)',
      contextErrorPreviewChars: 'Context Mode 错误预览 (chars)',
      contextStoreMinChars: 'Context Store 最小字符数',
      contextStorePreviewChars: 'Context Store 指针预览 (chars)',
      contextStoreMaxInlineTokens: 'Context Store 指针预算 (tokens)',
      selectionSubtitle: '选择算法与工具 · 切换即自动保存，全局生效',
      settingsSubtitle: '全局配置 · 算法与工具选择在左侧「上下文工程」',
      restoreDefaults: '恢复默认设置',
      selectionRestored: '已恢复默认设置',
      algorithmsCompression: '压缩算法',
      algorithmsRecall: '记忆读取（召回）算法',
      algorithmsExtract: '记忆写入（提取）算法',
      tools: '上下文工具',
      toolsHint: '启用后，对应 MCP 工具与技能会随会话按需启动；打开开关即表示允许 Provider 自动完成初始化。',
      toolsUnavailable: 'Provider 服务未启用，暂时不能选择工具。',
      noAlgorithms: '暂无已注册算法。',
      noTools: '没有可用的内置工具 Provider。',
      needsModel: '需模型',
      deterministic: '确定性',
      customProvider: '自定义 Provider，请在对应的 row 配置中维护。',
      settingsOnlyHint: '这里只放全局配置。算法与工具选择请到左侧「上下文工程」。',
      providerIdleHint: '空闲回收是全局配置；工具开关在左侧「上下文工程」。',
      selectionFoot: '算法与工具选择全局生效；阈值与策略在 设置 → 上下文工程 中配置。',
      compressionHint: '先选 · 决定旧消息如何折叠',
      recallHint: '怎么找回 · 从记忆里召回相关 claim',
      extractHint: '可选 · 会话结束时如何写入记忆',
      selectedBadge: '当前使用',
      detailBack: '← 返回选择',
      detailSubtitle: '查看详情与相关配置',
      detailOpen: '点开查看详情 ›',
      detailConfigTitle: '相关配置（全局）',
      detailConfigHint: '以下是这类能力的全局策略，会影响同类所有算法，并非仅此算法生效。',
      detailProviderConfigTitle: '工具配置（全局）',
      detailProviderConfigHint: '空闲回收是所有工具共享的全局设置；是否启用此工具请在上半部选择区切换。',
      detailLifecycle: '生命周期',
      detailVersion: '版本',
      detailScope: '归属范围',
      detailStatus: '当前状态',
      detailRuntime: '运行方式',
      detailLastError: '最近错误',
      detailMcp: 'MCP 工具',
      detailSkills: '技能',
      algorithmSettingsTitle: '这个算法的设置',
      algorithmSettingsHint: '只对此算法生效；每次修改保存后，下一次运行使用新值。',
      algorithmSettingsReset: '恢复此算法默认值',
      algorithmSettingsResetDone: '已恢复此算法默认值',
      algorithmSettingsNone: '这个算法没有声明可调参数。',
      providerReady: '就绪',
      providerStarting: '启动中',
      providerFailed: '启动失败',
      providerStopped: '未启动',
      scopeSession: '会话',
      scopeGlobal: '全局',
      scopeProject: '项目',
      scopeSkills: '技能',
    }
    const en = {
      title: 'Context Engineering',
      subtitle: 'Choose algorithms and tools for context enhancement',
      refresh: 'Refresh',
      refreshing: 'Refreshing…',
      updated: 'Updated',
      loading: 'Reading status…',
      loadError: 'Could not read status',
      retry: 'Retry',
      conflicts: 'Writer conflicts detected',
      conflictHint: 'These plugins compete with this bundle for the same writer. Keep only one side enabled.',
      noConflicts: 'No conflicting plugins detected.',
      services: 'Services',
      present: 'ready',
      missing: 'missing',
      required: 'required',
      phases: 'Phase order',
      writers: 'Writer claims',
      noWriters: 'No writer claims',
      compression: 'Compression',
      algorithm: 'Algorithm',
      policy: 'Policy',
      runs: 'Recent runs',
      memory: 'Memory',
      claims: 'Claims',
      algorithms: 'Algorithms',
      provider: 'Provider',
      idle: 'Idle recycle',
      providers: 'Configured providers',
      noProviders: 'No providers configured. Add built-in ids to the row providers list.',
      toolOutput: 'Tool output',
      interceptors: 'Interceptors',
      stats: 'Stats',
      hookEnabled: 'Hook enabled',
      contextModeEnabled: 'Context Mode externalization',
      activePlugins: 'Active plugins',
      configHint: 'This page shows the effective values; switches write the Host row configuration and reload it, edit other values in the row config.',
      settings: 'Settings',
      settingsHint: 'Switches write the Host row configuration and reload that row.',
      switches: 'Feature switches',
      health: 'Health',
      healthReady: 'Ready',
      healthDegraded: 'Needs attention',
      healthSummary: 'Services ready',
      featuresSummary: 'Features enabled',
      subsystems: 'Subsystems',
      advanced: 'Advanced: effective configuration and runtime state',
      notAvailable: 'Not enabled or service missing',
      lastRuns: 'Recent runs',
      configured: 'configured',
      ready: 'ready',
      panelHint: 'This panel is read-only. Edit global switches and conflicts in Settings → Context Engineering.',
      openSettings: 'Open settings',
      tabLabel: 'Context',
      usage: 'Context usage',
      usageUnavailable: 'No session usage data',
      budget: 'Injection budget',
      introBudget: 'Latest pre-step injection budget: global limit, used, remaining and per-source quotas.',
      budgetLimit: 'Budget limit',
      budgetUsed: 'Used',
      budgetRemaining: 'Remaining',
      budgetSources: 'By source',
      budgetQuotas: 'Source quotas',
      budgetAt: 'Budget time',
      pipeline: 'Strategy pipeline',
      introPipeline: 'Recent strategy runs (latest 10, global).',
      noTraces: 'No strategy runs yet',
      scope: 'Scope',
      lastRecall: 'Last recall',
      lastExtract: 'Last extract',
      hits: 'hits',
      extracted: 'claims',
      noActivity: 'no activity',
      lastRun: 'Last run',
      noRuns: 'No runs yet',
      copyDiagnostics: 'Copy diagnostics',
      copied: 'Copied',
      copyFailed: 'Copy failed',
      globalScope: 'Global',
      sessionScope: 'Session',
      compressionAuto: 'Auto compression',
      memoryRecall: 'Memory recall',
      memoryExtract: 'Automatic memory extraction',
      memoryAutoTitle: 'Automatic extraction policy',
      memoryAutoHint: 'Extract at turn end only when any non-zero threshold is reached; 0 disables a condition. The enable switch also gates automatic extraction and memory_extract_now.',
      memoryAutoAfterTurns: 'Turn threshold',
      memoryAutoAfterSteps: 'Step threshold',
      memoryAutoAfterCompressions: 'Compression threshold',
      memoryAutoAfterMinutes: 'Minute threshold (0 disables)',
      memoryAutoOnSessionEnd: 'Extract remaining messages at session end',
      memoryAutoOnAgentCall: 'Allow memory_extract_now calls',
      memoryAutoBatchLimit: 'Max extracted drafts per batch',
      memoryAutoBatchWindow: 'Max messages per batch',
      toolOutputHook: 'Tool-output Hook',
      toolOutputContextStore: 'Tool output into Context Store',
      frameworkStrategies: 'Framework strategies',
      frameworkStrategiesHint: 'Loaded community strategies run by stage / order; settings are stored in context-core.',
      noStrategies: 'No framework strategies loaded.',
      strategyPackages: 'Strategy package paths or package names (comma/newline separated)',
      strategyNoSettings: 'This strategy has no configurable settings.',
      enabled: 'Enabled',
      disabled: 'Disabled',
      saving: 'Saving…',
      openInNewPage: 'Open in new page',
      saved: 'Saved',
      disablePlugin: 'Disable plugin',
      disabling: 'Disabling…',
      actionFailed: 'Action failed',
      none: 'none',
      yes: 'yes',
      no: 'no',
      raw: 'Raw status',
      status: 'Status',
      viewDetails: 'View details',
      back: 'Back',
      runtimeDetails: 'Runtime details',
      system: 'System',
      introCompression: 'Fold older context while keeping constraints, failure clues and recent messages.',
      introMemory: 'Persist rules, preferences and facts and recall them by scope when needed.',
      introProvider: 'Manage startup, mounting and idle recycling of MCP and skill sources.',
      introToolOutput: 'Intercept and compact tool output, with externalized large results and text replacement.',
      introSystem: 'Inspect services, phases, writers and active plugins for global diagnostics.',
      introUsage: 'Context occupancy and the latest measurement for this session.',
      providerConfigHint: 'Provider entries live in the providers config of the related Host row.',
      configuration: 'Configuration',
      save: 'Save',
      modelConfigCompression: 'Compression model',
      modelConfigMemory: 'Memory model',
      modelConfigHint: 'Follow reads the current DSH default model on every call. Fixed stores only a provider and model name; DSH still handles authentication and requests.',
      modelMode: 'Mode',
      modelFollow: 'Follow current DSH default model',
      modelFixed: 'Fixed model',
      modelProvider: 'Provider',
      modelName: 'Model',
      modelMaxTokens: 'Max output tokens',
      modelTemperature: 'Temperature (0–2)',
      triggerRatio: 'Trigger ratio',
      targetRatio: 'Target ratio (algorithm hint)',
      retainRatio: 'Recent context retention ratio',
      yieldRatio: 'Host compaction handoff ratio',
      cooldownMs: 'Cooldown (ms)',
      ceilingRatio: 'Hard ceiling ratio',
      growthFloorTokens: 'Growth floor (tokens)',
      growthFloorRatio: 'Growth floor (window ratio)',
      minStepsBetween: 'Minimum steps between auto runs',
      autoRuns: 'Auto runs',
      autoSteps: 'Steps since last',
      autoGrown: 'Grown since last (tokens)',
      recallLimit: 'Recall limit',
      recallBudgetTokens: 'Recall budget (tokens)',
      truncateMaxChars: 'Max chars',
      truncateMaxLines: 'Max lines',
      idleMs: 'Idle recycle (ms)',
      directRuntimeTitle: 'Direct runtime (optional)',
      directRuntimeHint: 'Use a chosen Node/Python interpreter instead of npx/uvx; dependencies and entry are probed before saving.',
      directRuntime: 'Runtime',
      directRuntimeAuto: 'Auto (manifest command)',
      directRuntimeExecutable: 'Interpreter executable',
      directRuntimeEntry: 'Entry script (Node, optional)',
      directRuntimeSave: 'Save direct runtime',
      implementationTitle: 'Implementation',
      implementationHint: 'On Windows x64 / Linux x64, Context Moon is used by default when its binary is found (PATH or CONTEXT_MOON_BIN), registering all 9 ctx_* tools directly; otherwise it falls back to the upstream Context Mode MCP server.',
      implementation: 'Implementation',
      implementationContextMode: 'Context Mode (upstream MCP)',
      implementationContextMoon: 'Context Moon (native direct tools)',
      implementationSave: 'Save implementation',
      implementationUnavailable: 'Context Moon is not available on this platform',
      bootstrapTitle: 'Project bootstrap',
      bootstrapRoot: 'Project root',
      bootstrapCommand: 'Command',
      bootstrapRetry: 'Retry initialization',
      bootstrapCancel: 'Cancel initialization',
      bootstrapInstall: 'Install dependency and retry',
      bootstrapAlwaysInstall: 'Always auto-install',
      bootstrapLog: 'Bootstrap log',
      algorithmSetting: 'Default compression algorithm',
      scopeKey: 'Default scope',
      memoryRecaller: 'Default recaller',
      defaultAlgorithm: 'Default (unset)',
      memoryExtractor: 'Default extractor',
      truncateMode: 'Truncate mode',
      truncateHead: 'Keep head',
      truncateTail: 'Keep tail',
      truncateHeadTail: 'Keep head and tail',
      recallPriority: 'Recall priority',
      reconcileUpdateSimilarity: 'Memory reconcile: update similarity',
      reconcileRelatedSimilarity: 'Memory reconcile: related similarity',
      reconcileMaxRelated: 'Memory reconcile: max related links',
      memoryHttpTitle: 'HTTP Embedding / Rerank (optional)',
      memoryHttpHint: 'Use full endpoint URLs; blank falls back to DSH_CONTEXT_* env vars, and no URL disables that signal.',
      embeddingUrl: 'Embedding endpoint URL',
      embeddingModel: 'Embedding model',
      embeddingApiKeyEnv: 'Embedding API key env var',
      embeddingTimeoutMs: 'Embedding timeout (ms)',
      testEmbedding: 'Test Embedding connection',
      rerankUrl: 'Rerank endpoint URL',
      rerankModel: 'Rerank model',
      rerankApiKeyEnv: 'Rerank API key env var',
      rerankTimeoutMs: 'Rerank timeout (ms)',
      testRerank: 'Test Rerank connection',
      testing: 'Testing…',
contextReplaceTriggerBytes: 'Context Mode replace threshold (bytes)',
contextReadDenyBytes: 'Context Mode whole-file read deny threshold (bytes)',
      contextErrorPreviewChars: 'Context Mode error preview (chars)',
      contextStoreMinChars: 'Context Store minimum chars',
      contextStorePreviewChars: 'Context Store pointer preview (chars)',
      contextStoreMaxInlineTokens: 'Context Store pointer budget (tokens)',
      selectionSubtitle: 'Choose algorithms and tools · auto-saved, applies globally',
      settingsSubtitle: 'Global configuration · choose algorithms and tools in Context Engineering on the left',
      restoreDefaults: 'Restore default settings',
      selectionRestored: 'Default settings restored',
      algorithmsCompression: 'Compression algorithm',
      algorithmsRecall: 'Memory recall algorithm',
      algorithmsExtract: 'Memory extraction algorithm',
      tools: 'Context tools',
      toolsHint: 'When enabled, its MCP tools and skills start on demand with the session. Turning it on is consent for the provider to set itself up.',
      toolsUnavailable: 'The Provider service is unavailable; tools cannot be chosen here.',
      noAlgorithms: 'No algorithms registered.',
      noTools: 'No built-in tool providers available.',
      needsModel: 'uses model',
      deterministic: 'deterministic',
      customProvider: 'Custom provider — edit it in its row config.',
      settingsOnlyHint: 'This page only holds global configuration. Choose algorithms and tools in Context Engineering on the left.',
      providerIdleHint: 'Idle recycle is a global setting; tool switches live in Context Engineering on the left.',
      selectionFoot: 'Algorithm and tool choices apply globally; thresholds and policy live in Settings → Context Engineering.',
      compressionHint: 'Choose first · how old messages are folded',
      recallHint: 'How to find · recall relevant claims from memory',
      extractHint: 'Optional · how memory is written at turn end',
      selectedBadge: 'In use',
      detailBack: '← Back to selection',
      detailSubtitle: 'Details and related settings',
      detailOpen: 'Details ›',
      detailConfigTitle: 'Related settings (global)',
      detailConfigHint: 'These global settings affect every algorithm in this category, not only this one.',
      detailProviderConfigTitle: 'Tool settings (global)',
      detailProviderConfigHint: 'Idle recycle is shared by all tools; enable or disable this tool in the selection area above.',
      detailLifecycle: 'Lifecycle',
      detailVersion: 'Version',
      detailScope: 'Scope',
      detailStatus: 'Status',
      detailRuntime: 'Runtime',
      detailLastError: 'Last error',
      detailMcp: 'MCP tools',
      detailSkills: 'Skills',
      algorithmSettingsTitle: 'Settings for this algorithm',
      algorithmSettingsHint: 'Applies only to this algorithm; changes take effect on the next run.',
      algorithmSettingsReset: "Reset this algorithm's settings",
      algorithmSettingsResetDone: 'Algorithm defaults restored',
      algorithmSettingsNone: 'This algorithm declares no tunable settings.',
      providerReady: 'ready',
      providerStarting: 'starting',
      providerFailed: 'failed',
      providerStopped: 'stopped',
      scopeSession: 'session',
      scopeGlobal: 'global',
      scopeProject: 'project',
      scopeSkills: 'skills',
    }

    const styles = {
      root: { display: 'flex', flexDirection: 'column', gap: '16px', maxWidth: '960px', padding: '4px 4px 28px', color: 'var(--dsw-alias-label-primary, inherit)', fontSize: '13px', lineHeight: 1.5 },
      header: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '16px' },
      titleRow: { display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' },
      title: { margin: 0, fontSize: '22px', fontWeight: 700 },
      version: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)', border: '1px solid var(--dsw-alias-border-l2, #ccc)', borderRadius: '999px', padding: '1px 8px' },
      subtitle: { margin: '3px 0 0', color: 'var(--dsw-alias-label-secondary, #777)', fontSize: '12px' },
      card: { border: '1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d5d5d5))', background: 'var(--dsw-alias-settings-card-fill, transparent)', borderRadius: 'var(--dsw-radius-md, 10px)', padding: '14px 16px' },
      sectionTitle: { margin: '0 0 10px', fontSize: '13px', fontWeight: 600 },
      muted: { color: 'var(--dsw-alias-label-secondary, #777)', fontSize: '12px' },
      grid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '10px' },
      service: { border: '1px solid var(--dsw-alias-border-l2, #d5d5d5)', borderRadius: 'var(--dsw-radius-sm, 8px)', padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: '4px' },
      row: { display: 'flex', alignItems: 'center', gap: '8px' },
      dot: { width: '8px', height: '8px', borderRadius: '50%', flex: '0 0 auto' },
      ok: { color: 'var(--dsw-alias-state-success-primary, #1a7f37)' },
      bad: { color: 'var(--dsw-alias-state-error-primary, #c0392b)' },
      warn: { border: '1px solid var(--dsw-alias-state-error-primary, #c0392b)', background: 'color-mix(in srgb, var(--dsw-alias-state-error-primary, #c0392b) 8%, transparent)', borderRadius: 'var(--dsw-radius-md, 10px)', padding: '12px 14px' },
      warningLine: { color: 'var(--dsw-alias-state-error-primary, #c0392b)', fontSize: '12px', marginTop: '4px' },
      chip: { display: 'inline-block', padding: '2px 8px', margin: '0 6px 6px 0', borderRadius: '999px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', fontSize: '11px' },
      button: { padding: '5px 12px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '12px' },
      table: { width: '100%', borderCollapse: 'collapse', fontSize: '12px' },
      td: { padding: '4px 8px 4px 0', verticalAlign: 'top' },
      tdValue: { padding: '4px 0', verticalAlign: 'top', wordBreak: 'break-word' },
      pre: { margin: '6px 0 0', padding: '10px', borderRadius: '8px', background: 'var(--dsw-alias-bg-layer-1, rgba(127,127,127,0.08))', fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: '11px', overflow: 'auto', maxHeight: '260px', whiteSpace: 'pre-wrap', wordBreak: 'break-word' },
      summary: { cursor: 'pointer', fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)' },
      providerRow: { padding: '5px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      settingRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '14px', flexWrap: 'wrap', padding: '8px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      conflictRow: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' },
      smallButton: { padding: '3px 9px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: '11px', flexShrink: 0 },
      healthCard: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px', flexWrap: 'wrap' },
      healthValues: { display: 'flex', alignItems: 'center', gap: '14px', flexWrap: 'wrap', fontSize: '12px' },
      viewRoot: { display: 'flex', flexDirection: 'column', gap: '14px', width: '100%', maxWidth: '960px', margin: '0 auto', padding: '24px 20px 40px', boxSizing: 'border-box', color: 'var(--dsw-alias-label-primary, inherit)', fontSize: '13px', lineHeight: 1.5 },
      mono: { fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)' },
      errorRow: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' },
      cardGrid: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(220px, 100%), 1fr))', gap: '12px', alignItems: 'stretch' },
      contextCard: { ...{ border: '1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d5d5d5))', background: 'var(--dsw-alias-settings-card-fill, transparent)', borderRadius: 'var(--dsw-radius-md, 10px)' }, display: 'flex', flexDirection: 'column', minWidth: 0, overflow: 'hidden' },
      cardButton: { border: 'none', background: 'transparent', color: 'inherit', font: 'inherit', textAlign: 'left', cursor: 'pointer', padding: '14px 16px', display: 'flex', flexDirection: 'column', gap: '8px', width: '100%', minWidth: 0 },
      cardHeader: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '10px' },
      cardTitle: { fontSize: '14px', fontWeight: 600, lineHeight: 1.35 },
      cardIntro: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)', lineHeight: 1.5 },
      cardSummary: { display: 'flex', flexDirection: 'column', gap: '3px', fontSize: '12px', lineHeight: 1.45 },
      cardFooter: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '2px', fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)' },
      cardConfig: { borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)', padding: '2px 16px 10px', display: 'flex', flexDirection: 'column' },
      statusText: { fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)', whiteSpace: 'nowrap', flexShrink: 0 },
      detailView: { display: 'flex', flexDirection: 'column', gap: '12px' },
      detailNav: { display: 'flex', alignItems: 'center', gap: '8px' },
      detailIntro: { fontSize: '13px', color: 'var(--dsw-alias-label-secondary, #777)', lineHeight: 1.55, marginTop: '8px' },
      input: { width: '92px', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', fontSize: '12px', fontFamily: 'inherit' },
      fieldInput: { width: '100%', maxWidth: '100%', minWidth: 0, boxSizing: 'border-box', padding: '4px 8px', borderRadius: '8px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', background: 'transparent', color: 'inherit', fontSize: '12px', fontFamily: 'inherit' },
      sectionBlock: { display: 'flex', flexDirection: 'column', gap: '10px' },
      sectionHead: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' },
      sectionHint: { margin: '-4px 0 0', color: 'var(--dsw-alias-label-secondary, #777)', fontSize: '12px' },
      choiceList: { display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(270px, 100%), 1fr))', gap: '8px', alignItems: 'stretch' },
      choiceCard: { display: 'flex', alignItems: 'flex-start', gap: '10px', padding: '11px 14px', border: '1px solid var(--dsw-alias-settings-card-stroke, var(--dsw-alias-border-l2, #d5d5d5))', borderRadius: 'var(--dsw-radius-md, 10px)', cursor: 'pointer', background: 'transparent', minWidth: 0, boxSizing: 'border-box', height: '100%' },
      choiceSelected: { borderColor: 'var(--dsw-alias-brand-primary, #3b82f6)', boxShadow: 'inset 0 0 0 1px var(--dsw-alias-brand-primary, #3b82f6)' },
      choiceBody: { display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0, flex: '1 1 auto' },
      choiceTitleLine: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
      choiceTitle: { fontWeight: 600, fontSize: '13px' },
      choiceId: { fontFamily: 'var(--dsw-font-mono, ui-monospace, monospace)', fontSize: '11px', color: 'var(--dsw-alias-label-secondary, #777)' },
      choiceDesc: { fontSize: '12px', color: 'var(--dsw-alias-label-secondary, #777)', lineHeight: 1.5 },
      badge: { display: 'inline-flex', alignItems: 'center', padding: '1px 7px', borderRadius: '999px', border: '1px solid var(--dsw-alias-border-l2, #ccc)', fontSize: '10px', lineHeight: 1.6, color: 'var(--dsw-alias-label-secondary, #777)', whiteSpace: 'nowrap' },
      providerCard: { display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: '14px', padding: '11px 0', borderTop: '1px solid var(--dsw-alias-border-l2, #e2e2e2)' },
      providerMain: { display: 'flex', flexDirection: 'column', gap: '3px', minWidth: 0 },
      noticeText: { fontSize: '12px', color: 'var(--dsw-alias-state-success-primary, #1a7f37)' },
    }

    const ALGORITHM_ZH = {
      'window-digest': {
        title: '窗口摘要（WD）',
        description: '把最旧的消息折成确定性的要点摘要，同时逐字保留最近几条消息。',
        tags: ['通用', '零模型', '逐字摘要'],
      },
      'user-constraint-first': {
        title: '用户约束优先（UCF）',
        description: '在 token 预算内优先逐字保留最新的用户约束，其余窗口内容折叠；确定性、离线。',
        tags: ['用户约束', '零模型', '逐字保留'],
      },
      'failure-first-extractive': {
        title: '失败优先抽取（FFE）',
        description: '优先逐字保留错误行，其次是最近用户消息，其余内容折叠；适合失败、报错多的长任务。',
        tags: ['失败诊断', '零模型', '逐字保留'],
      },
      'tool-output-compact': {
        title: '工具输出压缩（TOC）',
        description: '从长工具输出里逐字挑出错误、退出码、摘要与头尾关键行；适合构建/测试日志很长的会话。',
        tags: ['工具输出', '构建/测试日志', '零模型'],
      },
      'observation-masking': {
        title: '观测掩码（OM）',
        description: '较早的工具输出整条掩码，只保留最近工具输出的关键行与锚点；适合工具输出刷屏的长会话。',
        tags: ['工具输出', '长会话', '零模型'],
      },
      'goal-and-recent-decisions': {
        title: '目标 + 最近决定（GRD）',
        description: '保留最初用户目标与最近几条助手结论的逐字前缀；适合需要快速接上上次结论的会话。',
        tags: ['目标锚点', '最近决定', '零模型'],
      },
      'goal-failure-constraint': {
        title: '目标 + 失败 + 约束（GFC）',
        description: '同时逐字保留最初目标、失败线索与最近用户补充，共用同一份 token 预算；适合长任务。',
        tags: ['通用', '失败诊断', '零模型', '逐字保留'],
      },
'model-summary': {
title: '模型摘要（MS）',
description: '请宿主模型对窗口做结构化摘要；模型不可用时回退到确定性的记录摘要。',
tags: ['生成式', '需模型', '失败回退'],
},
'structured-handoff': {
title: '结构化交接摘要（SHS）',
description: '逐字锚点保住目标、约束、失败和最近决定；有模型时补充概括句，模型不可用时只用确定性锚点。',
tags: ['交接摘要', '逐字锚点', '有模型更佳'],
},
'recoverable-cascade': {
title: '可恢复级联（RC）',
description: '旧工具观察与较早助手推理换成可恢复书签，保留最近工具关键行与决策锚点；被折叠的原文可用 context_restore 按 seq 取回。',
tags: ['可恢复', '上下文书签', '零模型'],
},
'self-governing-context': {
title: '自治理上下文（SGC）',
description: '把用户回合与工具跨度当作对象，规则 planner 折叠旧回合、掩码旧工具并剪掉重复工具；对象动作可核对，原文可用 context_restore 取回。',
tags: ['对象规划', '规则 planner', '可恢复'],
},
'self-governing-context-model': {
title: '自治理上下文·模型规划（SGCM）',
description: '可选模型为回合与工具对象选择 keep/fold/mask/prune，最新对象受保护，动作必须落在真实对象上；模型不可用时回退规则 planner。',
tags: ['对象规划', '需模型', '规则回退'],
},
'hierarchical-summary': {
title: '分层摘要（HS）',
description: '在结构化交接摘要上维护按会话保存的摘要树：同一层 3 个节点合并成上层节点，较上层摘要会在后续步骤重新注入，避免长会话越压越薄。',
tags: ['分层摘要', '需模型', '重注入'],
},
      'lexical-recall': {
        title: '词面召回（LCR）',
        description: '按查询词与中文双字组的重叠加权，为有效 claim 打分；不需要模型，离线可用。',
        tags: ['关键词', '轻量', '零模型'],
      },
      'rule-recency-recall': {
        title: '规则与偏好·近因召回（RPR）',
        description: '按词面命中、claim 类型权重与时间衰减排序；只召回规则、偏好、事实与做法，不抢失败教训。',
        tags: ['规则偏好', '近因', '零模型'],
      },
      'evidence-consensus-recall': {
        title: '证据共识召回（ECR）',
        description: '在词面匹配基础上，按 claim 类型、额外出处数量与语义状态加权；多条确认过的记忆更靠前。',
        tags: ['多证据', '类型加权', '零模型'],
      },
'hybrid-recall': {
title: '混合召回（HR）',
description: '融合词面、证据、新近、实体、重要度与链接传播进行归一化打分；宿主提供 embedding / rerank 时再叠加向量相似度与重排，否则仍确定性运行。',
tags: ['综合召回', '链接传播', '可选向量'],
},
      'intent-aware-recall': {
        title: '意图感知召回（IAR）',
        description: '先做混合召回，再按问题意图（近期、排障、规则、偏好、流程、实体）给匹配类型加分并重排。',
        tags: ['意图重排', '复用混合召回', '零模型'],
      },
      'tiered-verified-recall': {
        title: '分层验证召回（TVR）',
        description: '在混合召回上附加证据验证元数据：缺失实体或候选记忆会被标记为需要核对原文。',
        tags: ['验证标记', '混合召回', '零模型'],
      },
      'graph-anchored-recall': {
        title: '图锚定召回（GAR）',
        description: '在词面 IDF 召回基础上，为支撑里仍存在于图的 edgeId/nodeId 锚点加权；没有图时退回词面召回。',
        tags: ['图锚定', '词面召回', '零模型'],
      },
      'ruled-extractor': {
        title: '规则抽取（RULED）',
        description: '按关键词从用户消息中抽取指令句；确定性、离线，适合零模型的基础写入。',
        tags: ['规则', '轻量', '零模型'],
      },
      'user-constraint-extractive': {
        title: '用户约束抽取（UCE）',
        description: '逐句抽取用户的硬约束与软约束，跳过问句和引用行；确定性、离线。',
        tags: ['用户约束', '零模型', '逐字摘录'],
      },
      'user-model-evidence-extraction': {
        title: '模型证据抽取（MEE）',
        description: '请宿主模型从用户消息、助手结论与工具结果中抽取有据可查的事实、规则、偏好与模式；引文必须来自原文。',
        tags: ['事实/规则', '需模型', '原文校验'],
      },
    }

    const LIFECYCLE_ZH = { recommended: '推荐', stable: '稳定', experimental: '实验', deprecated: '弃用', retired: '已退役' }
    const LIFECYCLE_EN = { recommended: 'Recommended', stable: 'Stable', experimental: 'Experimental', deprecated: 'Deprecated', retired: 'Retired' }
    const LIFECYCLE_ACTIVE_ORDER = ['recommended', 'stable', 'experimental']

    function lifecycleOf(algorithm) {
      const raw = algorithm && typeof algorithm.lifecycle === 'object' && algorithm.lifecycle !== null ? algorithm.lifecycle : null
      const stage = raw && typeof raw.stage === 'string' && Object.prototype.hasOwnProperty.call(LIFECYCLE_ZH, raw.stage)
        ? raw.stage
        : 'stable'
      return { ...(raw || {}), stage }
    }

    function lifecycleStage(algorithm) {
      return lifecycleOf(algorithm).stage
    }

    function lifecycleLabel(stage, lang) {
      return (lang === 'zh' ? LIFECYCLE_ZH : LIFECYCLE_EN)[stage] || stage
    }

    function lifecycleTitle(algorithm, lang) {
      const lifecycle = lifecycleOf(algorithm)
      const parts = [lang === 'zh' ? `生命周期：${lifecycleLabel(lifecycle.stage, lang)}` : `Lifecycle: ${lifecycleLabel(lifecycle.stage, lang)}`]
      if (lifecycle.default === true) parts.push(lang === 'zh' ? '类别默认' : 'category default')
      if (typeof lifecycle.since === 'string' && lifecycle.since !== '') parts.push((lang === 'zh' ? '自 ' : 'since ') + lifecycle.since)
      if (typeof lifecycle.note === 'string' && lifecycle.note !== '') parts.push(lifecycle.note)
      return parts.join(' · ')
    }

    function defaultAlgorithm(list) {
      const marked = list.find((algorithm) => lifecycleStage(algorithm) === 'recommended' && lifecycleOf(algorithm).default === true)
      if (marked !== undefined) return marked
      for (const stage of LIFECYCLE_ACTIVE_ORDER) {
        const found = list.find((algorithm) => lifecycleStage(algorithm) === stage)
        if (found !== undefined) return found
      }
      return list.find((algorithm) => lifecycleStage(algorithm) !== 'deprecated' && lifecycleStage(algorithm) !== 'retired') ?? list[0]
    }

    function algorithmTitle(algorithm, lang) {
      if (!algorithm) return ''
      const zh = lang === 'zh' ? ALGORITHM_ZH[algorithm.id] : null
      return zh && zh.title ? zh.title : (typeof algorithm.title === 'string' && algorithm.title !== '' ? algorithm.title : algorithm.id)
    }

    function algorithmDescription(algorithm, lang) {
      if (!algorithm) return ''
      const zh = lang === 'zh' ? ALGORITHM_ZH[algorithm.id] : null
      return zh && zh.description ? zh.description : (typeof algorithm.description === 'string' ? algorithm.description : '')
    }

    function algorithmTags(algorithm, lang, t) {
      if (!algorithm) return []
      const zh = lang === 'zh' ? ALGORITHM_ZH[algorithm.id] : null
      if (zh && Array.isArray(zh.tags) && zh.tags.length > 0) return zh.tags
      return algorithm.usesModel === true ? [t('needsModel')] : algorithm.deterministic === true ? [t('deterministic')] : []
    }

    const PROVIDER_ZH = {
      'context-mode': '把大段工具输出留在上下文窗口之外：在本地运行或索引数据，再用 SQLite FTS5 搜索。',
      codegraph: '代码图谱 MCP 工具：查询已索引仓库的符号、调用路径与影响范围。',
      context7: '通过 Context7 MCP 获取最新的库文档。',
      deepwiki: '通过 DeepWiki MCP 对公开 GitHub 仓库做问答。',
      serena: '语义代码工具与按项目隔离的编辑辅助工具。',
      sidegraph: '面向仓库的决策记忆与代码图谱 MCP 工具。',
      'cocoindex-code': '通过 CocoIndex Code MCP 做代码索引与搜索。',
      'context-engineering': '纯技能 Provider：选择高信号上下文、分层管理项目规则并保持工作状态新鲜。',
    }

    const PROVIDER_META_ZH = {
      'context-mode': { group: '上下文外置', tags: ['大输出', '本地检索'] },
      codegraph: { group: '代码理解', tags: ['代码图谱', '调用路径'] },
      context7: { group: '外部资料', tags: ['库文档', '最新版本'] },
      deepwiki: { group: '外部资料', tags: ['GitHub 仓库', '仓库问答'] },
      serena: { group: '代码理解', tags: ['语义代码', '项目编辑'] },
      sidegraph: { group: '代码理解', tags: ['决策记忆', '代码图谱'] },
      'cocoindex-code': { group: '代码理解', tags: ['代码索引', '语义搜索'] },
      'context-engineering': { group: '工作流', tags: ['上下文选择', '项目规则'] },
    }

    const PROVIDER_META_EN = {
      'context-mode': { group: 'Context offload', tags: ['Large output', 'Local search'] },
      codegraph: { group: 'Code understanding', tags: ['Code graph', 'Call paths'] },
      context7: { group: 'External reference', tags: ['Library docs', 'Current versions'] },
      deepwiki: { group: 'External reference', tags: ['GitHub repositories', 'Repository Q&A'] },
      serena: { group: 'Code understanding', tags: ['Semantic code', 'Project editing'] },
      sidegraph: { group: 'Code understanding', tags: ['Decision memory', 'Code graph'] },
      'cocoindex-code': { group: 'Code understanding', tags: ['Code index', 'Semantic search'] },
      'context-engineering': { group: 'Workflow', tags: ['Context selection', 'Project rules'] },
    }

    const SETTING_ZH = {
      keepRecent: '保留最近消息数',
      perMessageChars: '每条折叠消息最多字符数',
      maxDigestChars: '摘要最多字符数',
      maxQuoteChars: '每处引用最多字符数',
      maxBookmarks: '最多保留可恢复书签',
      keepRecentTurns: '最近保留几个 turn',
      keepRecentToolObjects: '最近保留几个工具对象',
      foldOldTurns: '折叠旧 turn',
      maskOldTools: '掩码旧工具对象',
      pruneDuplicates: '剪掉重复工具对象',
      keepSkillObjects: '保留几个最近 skill state',
      maxLinesPerTool: '每条工具对象最多几行',
      useModelPlanner: '用模型规划对象动作',
      maxPlanObjects: '模型最多看到多少对象',
      summaryChars: '每个上层节点的摘要字数',
      budgetTokens: 'Token 预算',
      recentUserMessages: '额外保留的最近用户消息数',
      minEventChars: '最小处理事件字符数',
      maxLinesPerEvent: '每个事件最多保留行数',
      keepRecentToolEvents: '保留最近工具事件数',
      maxLinesPerRecentEvent: '每个最近工具事件最多行数',
      preserveOldFailures: '保留旧失败锚点',
      maxOldFailureAnchors: '最多旧失败锚点数',
      dedupeRepeated: '合并重复工具输出',
      recentAssistantMessages: '保留最近助手结论数',
      recentDecisions: '保留最近助手结论数',
      maxChars: '最多字符数',
      maxInputChars: '输入最多字符数',
      useModel: '使用模型',
      modelItems: '让模型补充概括',
      minScore: '最低相关得分',
      halfLifeDays: '时间半衰期（天）',
      supportBoost: '额外支持加权',
      embeddingWeight: '向量相似度权重',
      minEmbeddingSimilarity: '向量命中阈值',
      importanceWeight: '重要度权重',
      linkWeight: '链接传播权重',
      hopWeight: '每跳衰减',
      maxHops: '链接最多几跳',
      evidenceWeight: '证据权重',
      recencyWeight: '新近权重',
      entityWeight: '实体权重',
      enableIntentPlanning: '启用意图重排',
      intentBoost: '意图匹配加权',
      verifyEnabled: '启用证据验证',
      verifyLimit: '最多证据验证数',
      verifyMaxChars: '验证原文最多字符数',
      graphBoost: '图谱锚点加权',
      maxClaims: '最多提取条数',
      minChars: '最小长度',
      maxMessages: '最多发送消息数',
      maxMessageChars: '每条消息最多字符数',
      minMessageChars: '最小消息字符数',
    }

    function providerDescription(entry, lang) {
      if (!entry) return ''
      return lang === 'zh' && typeof PROVIDER_ZH[entry.id] === 'string'
        ? PROVIDER_ZH[entry.id]
        : (typeof entry.description === 'string' ? entry.description : '')
    }

    function providerTags(entry, t, lang) {
      if (!entry) return []
      const tags = []
      const seen = new Set()
      const add = (label, group) => {
        if (typeof label !== 'string' || label === '' || seen.has(label)) return
        seen.add(label)
        tags.push({ label, group: group === true })
      }
      const meta = (lang === 'zh' ? PROVIDER_META_ZH : PROVIDER_META_EN)[entry.id]
      if (meta && typeof meta.group === 'string' && meta.group !== '') {
        add(meta.group, true)
        for (const tag of Array.isArray(meta.tags) ? meta.tags : []) add(tag, false)
      }
      if (typeof entry.scope === 'string' && entry.scope !== '') add(scopeText(entry.scope, t), false)
      if (entry.hasMcp === true) add(t('detailMcp'), false)
      if (typeof entry.skillCount === 'number' && entry.skillCount > 0) add(`${entry.skillCount} ${t('detailSkills')}`, false)
      return tags
    }

    const UI_CSS = `
.cs-ui-root { color: var(--dsw-alias-label-primary, inherit); font-size: 13px; line-height: 1.55; }
.cs-scroll-surface { height: 100%; min-height: 0; overflow-y: auto; overflow-x: hidden; box-sizing: border-box; overscroll-behavior: contain; }
.cs-scroll-surface > .cs-page { margin-left: auto; margin-right: auto; }
.cs-ui-root button { transition: filter .12s ease, background-color .12s ease, border-color .12s ease, opacity .12s ease; }
.cs-ui-root button:hover:not(:disabled) { filter: brightness(1.05); }
.cs-ui-root button:focus-visible { outline: 2px solid var(--dsw-alias-state-focus-ring, var(--dsw-alias-brand-primary, #4c8bf5)); outline-offset: 2px; }
.cs-ui-root button:disabled { opacity: .48; cursor: default; }
.cs-ui-root input:focus-visible, .cs-ui-root select:focus-visible { outline: 2px solid var(--dsw-alias-state-focus-ring, var(--dsw-alias-brand-primary, #4c8bf5)); outline-offset: 1px; }
.cs-section-head { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; padding-bottom: 8px; border-bottom: 1px solid rgba(127,127,127,.2); }
.cs-section-title { font-size: 15px; font-weight: 650; margin: 0; line-height: 1.4; }
.cs-section-hint { font-size: 12px; font-weight: 400; color: var(--dsw-alias-label-secondary, #777); line-height: 1.5; }
.cs-section-count { margin-left: auto; font-size: 11px; color: var(--dsw-alias-label-secondary, #777); white-space: nowrap; }
.cs-group-head { display: flex; align-items: center; gap: 10px; padding-top: 12px; margin-top: 2px; border-top: 1px solid rgba(127,127,127,.2); }
.cs-group-title { font-size: 16px; font-weight: 700; margin: 0; line-height: 1.35; }
.cs-cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(250px, 1fr)); gap: 12px; align-items: stretch; }
.cs-algo-card { display: flex; flex-direction: column; gap: 8px; padding: 14px 16px; border: 1px solid rgba(127,127,127,.3); border-radius: 12px; cursor: default; background: transparent; min-width: 0; box-sizing: border-box; height: 100%; transition: border-color .12s ease, box-shadow .12s ease, background-color .12s ease; }
.cs-algo-card:hover { border-color: rgba(76,139,245,.65); }
.cs-algo-card-on { border-color: #4c8bf5; box-shadow: 0 0 0 1px #4c8bf5 inset; background: rgba(76,139,245,.045); }
.cs-algo-card-disabled { cursor: default; }
.cs-card-select { display: flex; flex-direction: column; gap: 8px; min-width: 0; cursor: pointer; border-radius: 8px; margin: -6px -8px; padding: 6px 8px; }
.cs-card-select-disabled { cursor: default; }
.cs-card-detail { display: flex; flex-direction: column; gap: 8px; flex: 1 1 auto; min-width: 0; cursor: pointer; border-radius: 8px; margin: -4px -8px; padding: 4px 8px; color: inherit; text-align: left; }
.cs-card-detail:hover { background: rgba(127,127,127,.045); }
.cs-card-detail:hover .cs-card-open { text-decoration: underline; }
.cs-card-detail:focus-visible { outline: 2px solid var(--dsw-alias-state-focus-ring, var(--dsw-alias-brand-primary, #4c8bf5)); outline-offset: 1px; }
.cs-card-detail-disabled { cursor: default; }
.cs-card-detail-disabled:hover { background: transparent; }
.cs-card-detail-disabled:hover .cs-card-open { text-decoration: none; }
.cs-card-foot { display: flex; align-items: center; gap: 8px; margin-top: auto; min-height: 16px; }
.cs-card-open { margin-left: auto; font-size: 12px; color: #3f7fe8; white-space: nowrap; }
.cs-algo-head { display: flex; align-items: flex-start; gap: 8px; min-width: 0; }
.cs-algo-radio { accent-color: #4c8bf5; margin: 2px 0 0; flex: none; width: 15px; height: 15px; }
.cs-algo-title { font-size: 14px; font-weight: 600; line-height: 1.4; }
.cs-algo-idline { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }
.cs-algo-id { font-size: 11px; font-weight: 400; opacity: .55; font-family: var(--dsw-font-mono, ui-monospace, SFMono-Regular, Consolas, monospace); word-break: break-all; }
.cs-pill { display: inline-flex; align-items: center; box-sizing: border-box; font-size: 11px; line-height: 1.5; padding: 1px 8px; border-radius: 999px; border: 1px solid rgba(127,127,127,.35); white-space: nowrap; }
.cs-pill-selected { color: #3f7fe8; border-color: rgba(76,139,245,.45); background: rgba(76,139,245,.08); font-weight: 600; }
.cs-lifecycle-badge { display: inline-flex; align-items: center; box-sizing: border-box; font-size: 11px; font-weight: 600; line-height: 1.5; padding: 1px 8px; border-radius: 999px; border: 1px solid rgba(127,127,127,.4); white-space: nowrap; }
.cs-lifecycle-recommended { color: #2f7d4f; border-color: rgba(47,125,79,.5); background: rgba(47,125,79,.1); }
.cs-lifecycle-stable { color: #3f7fe8; border-color: rgba(76,139,245,.45); background: rgba(76,139,245,.08); }
.cs-lifecycle-experimental { color: #8b6b1f; border-color: rgba(139,107,31,.45); background: rgba(139,107,31,.08); }
.cs-lifecycle-deprecated { color: #a05a3a; border-color: rgba(160,90,58,.5); background: rgba(160,90,58,.1); }
.cs-lifecycle-retired { color: #777; border-color: rgba(127,127,127,.4); background: rgba(127,127,127,.1); }
.cs-tags { display: flex; flex-wrap: wrap; gap: 5px; }
.cs-tag { display: inline-block; font-size: 11px; line-height: 1.5; padding: 1px 8px; border-radius: 999px; border: 1px solid rgba(127,127,127,.35); opacity: .88; white-space: nowrap; }
.cs-tag-group { font-weight: 600; opacity: 1; color: #3f7fe8; border-color: rgba(76,139,245,.4); background: rgba(76,139,245,.07); }
.cs-algo-desc { font-size: 12px; line-height: 1.62; color: var(--dsw-alias-label-secondary, #777); flex: 1 1 auto; }
.cs-lifecycle-note { font-size: 11px; line-height: 1.5; color: var(--dsw-alias-label-secondary, #777); border-left: 2px solid rgba(160, 90, 58, .35); padding-left: 6px; }
.cs-legacy { margin-top: 2px; padding-top: 8px; border-top: 1px dashed rgba(127,127,127,.24); }
.cs-legacy > summary { cursor: pointer; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary, #777); padding: 2px 0; }
.cs-legacy-count { margin-left: 6px; font-size: 11px; opacity: .72; }
.cs-legacy .cs-cards { margin-top: 10px; }
.cs-legacy .cs-algo-card { opacity: .82; border-style: dashed; }
.cs-legacy .cs-algo-card:hover { opacity: 1; }
.cs-legacy .cs-algo-card-on { opacity: 1; border-style: solid; }
.cs-btn { box-sizing: border-box; padding: 6px 14px; border-radius: 8px; border: 1px solid rgba(127,127,127,.4); background: transparent; color: inherit; cursor: pointer; font-size: 12px; line-height: 1.5; }
.cs-action-msg { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-label-secondary, #777); }
.cs-action-msg.is-error { color: var(--dsw-alias-state-error-primary, #c0392b); }
.cs-action-msg.is-ok { color: var(--dsw-alias-state-success-primary, #1a7f37); }
.cs-notice { display: inline-flex; align-items: center; font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-success-primary, #1a7f37); }
.cs-provider-state { display: inline-flex; align-items: center; gap: 6px; font-size: 11px; color: var(--dsw-alias-label-secondary, #777); }
.cs-state-dot { width: 7px; height: 7px; border-radius: 50%; background: rgba(127,127,127,.5); flex: none; }
.cs-state-dot-on { background: #2f7d4f; }
.cs-state-dot-error { background: var(--dsw-alias-state-error-primary, #c0392b); }
.cs-switch { position: relative; flex: none; box-sizing: border-box; width: 38px; height: 22px; margin: 0; padding: 0; border: none; border-radius: 999px; background: rgba(127,127,127,.45); cursor: pointer; transition: background-color .15s ease; }
.cs-switch[aria-checked="true"] { background: var(--dsw-alias-brand-primary, #4c8bf5); }
.cs-switch:disabled { opacity: .55; cursor: default; }
.cs-switch-thumb { position: absolute; top: 3px; left: 3px; width: 16px; height: 16px; border-radius: 50%; background: #fff; box-shadow: 0 1px 2px rgba(0,0,0,.25); transition: transform .15s ease; }
.cs-switch[aria-checked="true"] .cs-switch-thumb { transform: translateX(16px); }
.cs-setting-control { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.cs-switch-label { min-width: 42px; text-align: right; font-size: 12px; color: var(--dsw-alias-label-secondary, #777); }
.cs-switch-label-on { color: var(--dsw-alias-state-success-primary, #1a7f37); }
.cs-detail { display: flex; flex-direction: column; gap: 14px; }
.cs-detail-back { align-self: flex-start; }
.cs-detail-card { display: flex; flex-direction: column; gap: 10px; padding: 16px 18px; border: 1px solid rgba(127,127,127,.3); border-radius: 12px; min-width: 0; box-sizing: border-box; }
.cs-detail-head { display: flex; flex-direction: column; gap: 8px; min-width: 0; }
.cs-detail-title { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin: 0; font-size: 20px; font-weight: 700; line-height: 1.35; }
.cs-detail-desc { margin: 0; font-size: 13px; line-height: 1.7; }
.cs-detail-meta { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-label-secondary, #777); }
.cs-detail-status { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; font-size: 12px; color: var(--dsw-alias-label-secondary, #777); }
.cs-detail-section-head { display: flex; flex-direction: column; gap: 4px; }
.cs-detail-section-title { margin: 0; font-size: 15px; font-weight: 650; }
.cs-detail-section-hint { margin: 0; font-size: 12px; line-height: 1.55; color: var(--dsw-alias-label-secondary, #777); }
.cs-detail-fields { display: flex; flex-direction: column; }
.cs-detail-kv { display: flex; gap: 10px; font-size: 12px; line-height: 1.6; }
.cs-detail-k { flex: 0 0 72px; color: var(--dsw-alias-label-secondary, #777); }
.cs-detail-v { flex: 1 1 auto; min-width: 0; overflow-wrap: anywhere; }
.cs-detail-actions { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.cs-detail-message { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-state-success-primary, #1a7f37); }
.cs-foot { font-size: 11px; line-height: 1.55; color: var(--dsw-alias-label-secondary, #777); opacity: .85; }
`

    function json(value, fallback) {
      try {
        return JSON.stringify(value ?? fallback, null, 2)
      } catch {
        return String(value)
      }
    }

    function errorText(error) {
      return error && typeof error.message === 'string' ? error.message : String(error)
    }

    function Dot({ tone }) {
      return h('span', { style: { ...styles.dot, background: tone === 'ok' ? styles.ok.color : tone === 'bad' ? styles.bad.color : 'var(--dsw-alias-label-tertiary, #999)' } })
    }

    function ServiceCard({ service, t }) {
      const present = service.present === true
      return h('div', { style: styles.service },
        h('div', { style: styles.row },
          h(Dot, { tone: present ? 'ok' : 'bad' }),
          h('strong', null, service.id),
          h('span', { style: { ...styles.muted, marginLeft: 'auto' } }, service.version ? `v${service.version}` : ''),
        ),
        h('div', { style: styles.muted }, present ? t('present') : t('missing')),
        service.required ? h('div', { style: styles.muted }, t('required')) : null,
      )
    }

    function KV({ label, children }) {
      return h('tr', null,
        h('td', { style: { ...styles.td, color: 'var(--dsw-alias-label-secondary, #777)', width: '150px' } }, label),
        h('td', { style: styles.tdValue }, children),
      )
    }

    function ToggleSwitch({ label, checked, busy, disabled, onChange, t }) {
      return h('button', {
        type: 'button',
        role: 'switch',
        className: 'cs-switch',
        'aria-checked': checked,
        'aria-label': `${label}: ${busy ? t('saving') : checked ? t('enabled') : t('disabled')}`,
        disabled: disabled || busy,
        onClick: onChange,
      }, h('span', { className: 'cs-switch-thumb', 'aria-hidden': 'true' }))
    }

    function SettingRow({ label, value, busy, disabled, onToggle, t, hint }) {
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: 0, flex: '1 1 160px' } },
          h('div', { style: { fontWeight: 500 } }, label),
          hint ? h('div', { style: styles.muted }, hint) : null,
        ),
        h('div', { className: 'cs-setting-control' },
          h('span', { className: value ? 'cs-switch-label cs-switch-label-on' : 'cs-switch-label', 'aria-hidden': 'true' },
            busy ? t('saving') : value ? t('enabled') : t('disabled')),
          h(ToggleSwitch, { label, checked: value, busy, disabled, onChange: onToggle, t }),
        ),
      )
    }

    function NumberSetting({ label, value, min, max, step, integer, busy, disabled, onSave, t }) {
      const [draft, setDraft] = useState(value === undefined || value === null ? '' : String(value))
      useEffect(() => {
        setDraft(value === undefined || value === null ? '' : String(value))
      }, [value])
      const parsed = Number(draft)
      const valid = draft.trim() !== '' &&
        Number.isFinite(parsed) &&
        parsed >= min &&
        parsed <= max &&
        (!integer || Number.isInteger(parsed))
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: 0 } },
          h('div', null, label),
          h('div', { style: styles.muted }, `${min}–${max}`),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
          h('input', {
            type: 'number',
            value: draft,
            min,
            max,
            step: step ?? 1,
            disabled: disabled || busy,
            style: styles.input,
            'aria-label': label,
            onChange: (event) => setDraft(event.target.value),
          }),
          h('button', {
            type: 'button',
            style: styles.smallButton,
            disabled: disabled || busy || !valid,
            onClick: () => onSave(parsed),
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    function SelectSetting({ label, value, options, busy, disabled, onSave, t }) {
      const [draft, setDraft] = useState(value ?? '')
      useEffect(() => {
        setDraft(value ?? '')
      }, [value])
      const allowEmpty = options.some((option) => option.value === '')
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: '96px', flex: '1 1 96px' } }, h('div', null, label)),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
          h('select', {
            value: draft,
            disabled: disabled || busy,
            style: { ...styles.input, width: '240px', maxWidth: '60vw' },
            'aria-label': label,
            onChange: (event) => setDraft(event.target.value),
          }, options.map((option) => h('option', { key: option.value, value: option.value }, option.label))),
          h('button', {
            type: 'button',
            style: styles.smallButton,
            disabled: disabled || busy || (!allowEmpty && draft === ''),
            onClick: () => onSave(draft),
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    function TextSetting({ label, value, maxLength, busy, disabled, onSave, t, allowEmpty = false, allowWhitespace = false }) {
      const [draft, setDraft] = useState(value ?? '')
      useEffect(() => {
        setDraft(value ?? '')
      }, [value])
      const trimmed = draft.trim()
      const valid = (allowEmpty || trimmed !== '') && (allowWhitespace || !/\s/.test(trimmed)) && trimmed.length <= maxLength
      return h('div', { style: styles.settingRow },
        h('div', { style: { minWidth: '96px', flex: '1 1 96px' } },
          h('div', null, label),
          h('div', { style: styles.muted }, `≤ ${maxLength}`),
        ),
        h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 } },
          h('input', {
            type: 'text',
            value: draft,
            maxLength,
            disabled: disabled || busy,
            style: { ...styles.input, width: '160px', maxWidth: '48vw' },
            'aria-label': label,
            onChange: (event) => setDraft(event.target.value),
          }),
          h('button', {
            type: 'button',
            style: styles.smallButton,
            disabled: disabled || busy || !valid,
            onClick: () => onSave(trimmed),
          }, busy ? t('saving') : t('save')),
        ),
      )
    }

    function ErrorBanner({ error, t, onRetry }) {
      return h('div', { style: styles.errorRow },
        h('span', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
        h('button', { type: 'button', style: styles.smallButton, onClick: onRetry }, t('retry')),
      )
    }

    function SurfaceHeader({ t, title, subtitle, version, at, loading, onRefresh, actions }) {
      return h(React.Fragment, null,
        h('style', null, UI_CSS),
        h('div', { style: styles.header },
          h('div', { style: { minWidth: '96px', flex: '1 1 96px' } },
            h('div', { style: styles.titleRow },
              h('h1', { style: styles.title }, title),
              version !== undefined && version !== null && version !== '' ? h('span', { style: styles.version }, `v${version}`) : null,
            ),
            subtitle ? h('p', { style: styles.subtitle }, subtitle) : null,
          ),
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', flexShrink: 0 } },
            at !== null ? h('span', { style: styles.muted }, `${t('updated')} ${at.toLocaleTimeString()}`) : null,
            ...(actions ?? []),
            h('button', { type: 'button', className: 'cs-btn', style: styles.button, disabled: loading, onClick: () => { void onRefresh() } }, loading ? t('refreshing') : t('refresh')),
          ),
        ),
      )
    }

    function ContextCard({ model, t, onOpen }) {
      const openLabel = t('viewDetails')
      return h('div', { style: styles.contextCard, 'data-engineering-card': model.id },
        h('button', {
          type: 'button',
          style: styles.cardButton,
          'aria-label': `${model.title} — ${openLabel}`,
          onClick: onOpen,
        },
          h('div', { style: styles.cardHeader },
            h('div', { style: { ...styles.row, minWidth: 0 } },
              h(Dot, { tone: model.tone }),
              h('strong', { style: styles.cardTitle }, model.title),
            ),
            h('span', { style: styles.statusText }, model.status),
          ),
          h('div', { style: styles.cardIntro }, model.intro),
          model.summary && model.summary.length > 0
            ? h('div', { style: styles.cardSummary }, model.summary.map((line, index) => h('div', { key: index }, line)))
            : null,
          h('div', { style: styles.cardFooter },
            h('span', { style: styles.muted }, openLabel),
            h('span', { 'aria-hidden': 'true' }, '→'),
          ),
        ),
        model.config ? h('div', { style: styles.cardConfig }, model.config) : null,
      )
    }

    function CapabilityDetail({ model, t, onBack, detailHref }) {
      return h('div', { style: styles.detailView },
        h('div', { style: styles.detailNav },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
            h('button', { type: 'button', style: styles.smallButton, onClick: onBack }, `← ${t('back')}`),
            detailHref
              ? h('a', {
                  href: detailHref,
                  target: '_blank',
                  rel: 'noreferrer',
                  style: { ...styles.smallButton, textDecoration: 'none', color: 'inherit', display: 'inline-flex', alignItems: 'center' },
                }, t('openInNewPage'))
              : null,
          ),
        ),
        h('section', { style: styles.card },
          h('div', { style: styles.cardHeader },
            h('div', { style: { ...styles.row, minWidth: 0 } },
              h(Dot, { tone: model.tone }),
              h('h2', { style: { ...styles.sectionTitle, margin: 0 } }, model.title),
            ),
            h('span', { style: styles.statusText }, model.status),
          ),
          h('div', { style: styles.detailIntro }, model.intro),
          model.summary && model.summary.length > 0
            ? h('div', { style: { ...styles.cardSummary, marginTop: '8px' } }, model.summary.map((line, index) => h('div', { key: index }, line)))
            : null,
        ),
        model.settings ? h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('configuration')),
          model.settings,
        ) : null,
        model.detail ? h('section', { style: styles.card },
          h('h2', { style: styles.sectionTitle }, t('runtimeDetails')),
          model.detail,
        ) : null,
        model.raw !== undefined ? h('details', { style: { ...styles.card, display: 'block' } },
          h('summary', { style: styles.summary }, t('raw')),
          h('pre', { style: styles.pre }, json(model.raw, null)),
        ) : null,
      )
    }

    function buildSessionModels(data, t) {
      const compression = asRecord(data.compression) || {}
      const memory = asRecord(data.memory) || {}
      const provider = asRecord(data.provider) || {}
      const toolOutput = asRecord(data.toolOutput) || {}
      const runs = Array.isArray(compression.runs) ? compression.runs : []
      const autoState = asRecord(compression.autoState)
      const providerRows = Array.isArray(provider.providers) ? provider.providers : []
      const toolStats = asRecord(toolOutput.stats)
      const usage = asRecord(data.usage)
      const lastRecall = asRecord(memory.lastRecall)
      const lastExtract = asRecord(memory.lastExtract)
      const usageText = usage ? `${usage.promptTokens ?? '—'} / ${usage.windowTokens ?? '—'}` : t('usageUnavailable')
      const budget = data.budget !== null && typeof data.budget === 'object' ? asRecord(data.budget) : null
      const budgetAt = typeof data.budgetAt === 'number' ? data.budgetAt : null
      const budgetSources = (budget && asRecord(budget.bySource)) || {}
      const budgetQuotas = (budget && asRecord(budget.quotas)) || {}
      const budgetSourceLines = Object.keys(budgetSources).map((key) => `${key}: ${budgetSources[key]}`)
      const budgetQuotaLines = Object.keys(budgetQuotas).map((key) => `${key}: ${budgetQuotas[key]}`)
      const pipeline = asRecord(data.pipeline) || {}
      const traces = Array.isArray(pipeline.traces) ? pipeline.traces : []
      const models = [
        {
          id: 'usage',
          title: t('usage'),
          intro: t('introUsage'),
          tone: usage ? 'ok' : 'none',
          status: usage ? t('sessionScope') : t('usageUnavailable'),
          summary: [usageText, usage && typeof data.usageAt === 'number' ? `${t('updated')} ${clockOf(data.usageAt)}` : null].filter(Boolean),
          detail: h('table', { style: styles.table }, h('tbody', null,
            h(KV, { label: t('usage') }, usageText),
            h(KV, { label: t('updated') }, usage && typeof data.usageAt === 'number' ? clockOf(data.usageAt) : t('none')),
          )),
          raw: data.usage ?? undefined,
        },
        {
          id: 'budget',
          title: t('budget'),
          intro: t('introBudget'),
          tone: budget ? 'ok' : 'none',
          status: budget ? `${budget.usedTokens ?? '—'} / ${budget.limitTokens ?? '—'}` : t('noActivity'),
          summary: budget
            ? [
                `${t('budgetUsed')}: ${budget.usedTokens ?? '—'} / ${budget.limitTokens ?? '—'}`,
                `${t('budgetRemaining')}: ${budget.remainingTokens ?? '—'}`,
                budgetAt !== null ? `${t('budgetAt')}: ${clockOf(budgetAt)}` : null,
              ].filter(Boolean)
            : [],
          detail: budget
            ? h('table', { style: styles.table }, h('tbody', null,
                h(KV, { label: t('budgetLimit') }, String(budget.limitTokens ?? '—')),
                h(KV, { label: t('budgetUsed') }, String(budget.usedTokens ?? '—')),
                h(KV, { label: t('budgetRemaining') }, String(budget.remainingTokens ?? '—')),
                h(KV, { label: t('budgetAt') }, budgetAt !== null ? clockOf(budgetAt) : t('none')),
                h(KV, { label: t('budgetSources') }, budgetSourceLines.length > 0 ? budgetSourceLines.join(', ') : t('none')),
                h(KV, { label: t('budgetQuotas') }, budgetQuotaLines.length > 0 ? budgetQuotaLines.join(', ') : t('none')),
              ))
            : h('div', { style: styles.muted }, t('noActivity')),
          raw: data.budget ?? undefined,
        },
        {
          id: 'compression',
          title: t('compression'),
          intro: t('introCompression'),
          tone: compression.available === true ? 'ok' : 'bad',
          status: compression.available === true ? t('ready') : t('notAvailable'),
          summary: compression.available === true
            ? [
                `${t('algorithm')}: ${compression.algorithmId ?? t('none')}`,
                `${t('runs')}: ${runs.length}`,
                ...(autoState
                  ? [`${t('autoRuns')}: ${autoState.autoRuns ?? 0}`, `${t('autoSteps')}: ${autoState.stepsSinceLast ?? 0}`]
                  : []),
              ]
            : [],
          detail: compression.available === true
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('table', { style: styles.table }, h('tbody', null,
                  h(KV, { label: t('algorithm') }, compression.algorithmId ?? t('none')),
                  h(KV, { label: t('runs') }, String(runs.length)),
                  ...(autoState
                    ? [
                        h(KV, { key: 'auto-runs', label: t('autoRuns') }, String(autoState.autoRuns ?? 0)),
                        h(KV, { key: 'auto-steps', label: t('autoSteps') }, String(autoState.stepsSinceLast ?? 0)),
                        h(KV, { key: 'auto-grown', label: t('autoGrown') }, String(autoState.tokensGrownSinceLast ?? 0)),
                      ]
                    : []),
                )),
                runs.length === 0
                  ? h('div', { style: styles.muted }, t('noRuns'))
                  : h('div', { style: { display: 'flex', flexDirection: 'column', gap: '3px' } }, runs.map((run, index) => h('div', { key: `${run.at}-${index}`, style: styles.mono },
                      `${clockOf(run.at)} · ${run.ok ? t('healthReady') : run.reason ?? 'failed'} · ${run.algorithm ?? '—'} · -${run.removedTokens ?? 0}/+${run.digestTokens ?? 0}`,
                    ))),
              )
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: compression,
        },
        {
          id: 'memory',
          title: t('memory'),
          intro: t('introMemory'),
          tone: memory.available === true ? 'ok' : 'bad',
          status: memory.available === true ? t('ready') : t('notAvailable'),
          summary: memory.available === true
            ? [
                `${t('scope')}: ${memory.scopeKey ?? '—'}`,
                `${t('claims')}: ${memory.claimCount ?? '—'}`,
                lastRecall ? `${t('lastRecall')}: ${lastRecall.hits ?? 0} ${t('hits')}` : `${t('lastRecall')}: ${t('noActivity')}`,
              ]
            : [],
          detail: memory.available === true
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('table', { style: styles.table }, h('tbody', null,
                  h(KV, { label: t('scope') }, memory.scopeKey ?? '—'),
                  h(KV, { label: t('claims') }, String(memory.claimCount ?? '—')),
                  h(KV, { label: t('algorithms') }, String(memory.algorithmCount ?? memoryAlgorithmCountOf(memory))),
                  h(KV, { label: t('lastRecall') }, lastRecall ? `${clockOf(lastRecall.at)} · ${lastRecall.hits ?? 0} ${t('hits')}` : t('noActivity')),
                  h(KV, { label: t('lastExtract') }, lastExtract ? (lastExtract.ok ? `${lastExtract.claims ?? 0} ${t('extracted')}` : lastExtract.error ?? 'failed') : t('noActivity')),
                )),
              )
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: memory,
        },
        {
          id: 'provider',
          title: t('provider'),
          intro: t('introProvider'),
          tone: provider.available === true ? 'ok' : 'bad',
          status: provider.available === true ? `${providerRows.length} · ${provider.sessionScoped === false ? t('globalScope') : t('sessionScope')}` : t('notAvailable'),
          summary: provider.available === true
            ? [`${t('providers')}: ${providerRows.length}`, ...providerRows.slice(0, 2).map((entry) => `${entry.id} · ${entry.state ?? '—'}`)]
            : [],
          detail: provider.available === true
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px' } },
                h('div', { style: styles.muted }, `${t('providers')}: ${providerRows.length} · ${provider.sessionScoped === false ? t('globalScope') : t('sessionScope')}`),
                providerRows.length === 0
                  ? h('div', { style: styles.muted }, t('noProviders'))
                  : h('div', null, providerRows.map((entry, index) => h('div', { key: `${entry.id}-${index}`, style: styles.mono },
                      `${entry.id} · ${entry.scope ?? '—'} · ${entry.state ?? '—'}`,
                    ))),
              )
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: provider,
        },
        {
          id: 'toolOutput',
          title: t('toolOutput'),
          intro: t('introToolOutput'),
          tone: toolOutput.available === true ? (toolOutput.hookEnabled ? 'ok' : 'none') : 'bad',
          status: toolOutput.available === true ? (toolOutput.hookEnabled ? t('enabled') : t('disabled')) : t('notAvailable'),
          summary: toolOutput.available === true
            ? [
                `${t('hookEnabled')}: ${toolOutput.hookEnabled ? t('yes') : t('no')}`,
                `${t('stats')}: ${toolStats ? `saved ${toolStats.savedChars} chars` : t('none')}`,
              ]
            : [],
          detail: toolOutput.available === true
            ? h('table', { style: styles.table }, h('tbody', null,
                h(KV, { label: t('hookEnabled') }, toolOutput.hookEnabled ? t('yes') : t('no')),
                h(KV, { label: t('contextModeEnabled') }, toolOutput.contextModeEnabled ? t('yes') : t('no')),
                h(KV, { label: t('stats') }, toolStats ? `saved ${toolStats.savedChars} chars` : t('none')),
                h(KV, { label: t('scope') }, toolOutput.sessionScoped === false ? t('globalScope') : t('sessionScope')),
              ))
            : h('div', { style: styles.muted }, t('notAvailable')),
          raw: toolOutput,
        },
        {
          id: 'pipeline',
          title: t('pipeline'),
          intro: t('introPipeline'),
          tone: traces.length > 0 ? 'ok' : 'none',
          status: traces.length > 0 ? `${traces.length} · ${t('globalScope')}` : t('noTraces'),
          summary: traces.length > 0
            ? traces.slice(0, 3).map((trace) => {
                const row = asRecord(trace)
                const strategies = Array.isArray(row.strategyIds) ? row.strategyIds : []
                return `${row.stage ?? '—'} · ${row.decision ?? '—'} · ${strategies.join(', ')}`
              })
            : [],
          detail: traces.length > 0
            ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '6px' } },
                h('div', { style: styles.muted }, t('introPipeline')),
                traces.map((trace, index) => {
                  const row = asRecord(trace)
                  const strategies = Array.isArray(row.strategyIds) ? row.strategyIds : []
                  const errors = Array.isArray(row.errors) ? row.errors : []
                  return h('div', { key: `${row.at}-${index}`, style: styles.mono },
                    `${clockOf(row.at)} · ${row.stage ?? '—'} · ${row.decision ?? '—'} · ${row.inputTokens ?? 0}→${row.outputTokens ?? 0} tokens · ${strategies.join(', ')}${errors.length > 0 ? ` · ${errors.join(' | ')}` : ''}`,
                  )
                }),
              )
            : h('div', { style: styles.muted }, t('noTraces')),
          raw: data.pipeline ?? undefined,
        },
      ]
      return models
    }

    function SettingsSection({ title, hint, children }) {
      return h('section', { style: { ...styles.card, ...styles.sectionBlock } },
        h('div', { className: 'cs-section-head' },
          h('h2', { className: 'cs-section-title' }, title),
          hint ? h('span', { className: 'cs-section-hint' }, hint) : null,
        ),
        children,
      )
    }

    function ModelRoleSettings({ role, config, t, busy, disabled, saveConfig }) {
      const value = config && typeof config === 'object' ? config : {}
      const prefix = `model.${role}`
      const saving = (field) => busy === `config:${prefix}.${field}`
      const save = (field, next) => saveConfig(`${prefix}.${field}`, next)
      return h(React.Fragment, null,
        h('div', { style: { ...styles.sectionTitle, marginTop: '14px' } },
          t(role === 'compression' ? 'modelConfigCompression' : 'modelConfigMemory')),
        h('div', { style: { ...styles.muted, marginBottom: '6px' } }, t('modelConfigHint')),
        h(SelectSetting, {
          label: t('modelMode'),
          value: value.mode === 'fixed' ? 'fixed' : 'follow',
          options: [
            { value: 'follow', label: t('modelFollow') },
            { value: 'fixed', label: t('modelFixed') },
          ],
          busy: saving('mode'),
          disabled,
          onSave: (next) => save('mode', next),
          t,
        }),
        h(TextSetting, {
          label: t('modelProvider'),
          value: typeof value.provider === 'string' ? value.provider : '',
          maxLength: 200,
          allowEmpty: true,
          busy: saving('provider'),
          disabled,
          onSave: (next) => save('provider', next),
          t,
        }),
        h(TextSetting, {
          label: t('modelName'),
          value: typeof value.model === 'string' ? value.model : '',
          maxLength: 200,
          allowEmpty: true,
          busy: saving('model'),
          disabled,
          onSave: (next) => save('model', next),
          t,
        }),
        h(NumberSetting, {
          label: t('modelMaxTokens'),
          value: Number(typeof value.maxTokens === 'number' ? value.maxTokens : 1024),
          min: 1,
          max: 1000000,
          step: 1,
          integer: true,
          busy: saving('maxTokens'),
          disabled,
          onSave: (next) => save('maxTokens', next),
          t,
        }),
        h(NumberSetting, {
          label: t('modelTemperature'),
          value: Number(typeof value.temperature === 'number' ? value.temperature : 0),
          min: 0,
          max: 2,
          step: 0.1,
          busy: saving('temperature'),
          disabled,
          onSave: (next) => save('temperature', next),
          t,
        }),
      )
    }

    function EngineeringSettings({ t }) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const [busy, setBusy] = useState(null)
      const [actionError, setActionError] = useState(null)
      const [savedNotice, setSavedNotice] = useState(false)
      const [adapterTest, setAdapterTest] = useState(null)
      const alive = useRef(true)

      const load = useCallback(async () => {
        setLoading(true)
        setSavedNotice(false)
        try {
          const response = await fetch('/context-engineering/api/overview', {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const jsonBody = await response.json()
          if (!alive.current) return
          setData(jsonBody)
          setError(null)
          setAt(new Date())
        } catch (failure) {
          if (!alive.current) return
          setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [])

      useEffect(() => {
        alive.current = true
        void load()
        const onFocus = () => { void load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])

      useEffect(() => {
        if (!savedNotice) return undefined
        const timer = setTimeout(() => {
          if (alive.current) setSavedNotice(false)
        }, 2600)
        return () => clearTimeout(timer)
      }, [savedNotice])

      const mutate = useCallback(async (busyKey, path) => {
        setBusy(busyKey)
        setActionError(null)
        setSavedNotice(false)
        try {
          const response = await fetch(path, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          let payload = null
          try {
            payload = await response.json()
          } catch {
            /* non-JSON error body */
          }
          if (!response.ok) {
            const detail = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`
            throw new Error(detail)
          }
          await load()
          if (alive.current) setSavedNotice(true)
        } catch (failure) {
          if (alive.current) setActionError(errorText(failure))
        } finally {
          if (alive.current) setBusy(null)
        }
      }, [load])
      const testAdapter = useCallback(async (kind) => {
        setBusy(`test:${kind}`)
        setActionError(null)
        setAdapterTest(null)
        try {
          const response = await fetch(`/context-engineering/api/memory-adapters/test?kind=${encodeURIComponent(kind)}`, {
            method: 'POST',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          let payload = null
          try { payload = await response.json() } catch { /* ignore */ }
          if (!response.ok) {
            const detail = payload && payload.error && typeof payload.error.message === 'string' ? payload.error.message : `HTTP ${response.status}`
            throw new Error(detail)
          }
          if (alive.current) setAdapterTest({ kind, ok: true, message: payload && typeof payload.message === 'string' ? payload.message : 'OK' })
        } catch (failure) {
          if (alive.current) setAdapterTest({ kind, ok: false, message: errorText(failure) })
        } finally {
          if (alive.current) setBusy(null)
        }
      }, [])

      if (data === null && error !== null) {
        return h('div', { style: styles.root },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { style: styles.root }, h('div', { style: styles.muted }, t('loading')))
      }

      const conflicts = Array.isArray(data.conflicts) ? data.conflicts : []
      const details = asRecord(data.details) || {}
      const compression = asRecord(details.compression)
      const memory = asRecord(details.memory)
      const provider = asRecord(details.provider)
      const toolOutput = asRecord(details.toolOutput)
      const toolConfig = toolOutput && asRecord(toolOutput.config)
      const memoryConfig = memory && asRecord(memory.config)
      const memoryEmbedding = asRecord(memoryConfig.embedding)
      const memoryRerank = asRecord(memoryConfig.rerank)
      const memoryAuto = asRecord(details.memoryAuto) || {}
      const memoryAutoEnabled = typeof memoryAuto.enabled === 'boolean'
        ? memoryAuto.enabled
        : !!(memoryConfig && memoryConfig.extractOnTurnEnd !== false)
      const modelConfig = asRecord(details.model)
      const compressionModel = asRecord(modelConfig.compression)
      const memoryModel = asRecord(modelConfig.memory)
      const features = Array.isArray(data.features)
        ? data.features
        : [
            { id: 'compression.auto', enabled: !!(compression && compression.policy && compression.policy.enabled === true), available: compression !== null },
            { id: 'memory.recall', enabled: !!(memoryConfig && memoryConfig.recallEnabled === true), available: memory !== null },
            { id: 'memory.extract', enabled: memoryAutoEnabled, available: memory !== null },
            { id: 'toolOutput.hook', enabled: !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true), available: toolOutput !== null },
            { id: 'toolOutput.contextStore', enabled: !!(toolConfig && toolConfig.contextStore && toolConfig.contextStore.enabled === true), available: toolOutput !== null },
          ]
      const featureEnabled = (id, fallback) => {
        const found = features.find((entry) => entry && entry.id === id)
        return found && typeof found.enabled === 'boolean' ? found.enabled : fallback
      }
      const compressionAutoOn = featureEnabled('compression.auto', !!(compression && compression.policy && compression.policy.enabled === true))
      const memoryRecallOn = featureEnabled('memory.recall', !!(memoryConfig && memoryConfig.recallEnabled === true))
      const memoryExtractOn = featureEnabled('memory.extract', memoryAutoEnabled)
      const hookEnabledOn = featureEnabled('toolOutput.hook', !!(toolConfig && toolConfig.hook && toolConfig.hook.enabled === true))
      const storeEnabledOn = featureEnabled('toolOutput.contextStore', !!(toolConfig && toolConfig.contextStore && toolConfig.contextStore.enabled === true))

      const setSetting = (setting, current) => {
        const value = current ? 'false' : 'true'
        void mutate(`setting:${setting}`, `/context-engineering/api/settings?setting=${encodeURIComponent(setting)}&value=${value}`)
      }
      const saveConfig = (setting, value) => {
        void mutate(`config:${setting}`, `/context-engineering/api/config?setting=${encodeURIComponent(setting)}&value=${encodeURIComponent(String(value))}`)
      }
      const saveStrategySetting = (strategyId, field, value) => {
        void mutate(`strategy:${strategyId}:${field}`, `/context-engineering/api/algorithm-setting?kind=strategy&id=${encodeURIComponent(strategyId)}&field=${encodeURIComponent(field)}&value=${encodeURIComponent(String(value))}`)
      }

      const compressionPolicy = compression && asRecord(compression.policy)
      const toolTruncate = toolConfig && asRecord(toolConfig.truncate)
      const toolContextMode = toolConfig && asRecord(toolConfig.contextMode)
      const toolContextStore = toolConfig && asRecord(toolConfig.contextStore)
      const strategies = Array.isArray(details.strategies)
        ? details.strategies.map(asRecord).filter((entry) => entry !== null && typeof entry.id === 'string')
        : []
      const strategyPackages = Array.isArray(details.strategyPackages)
        ? details.strategyPackages.filter((entry) => typeof entry === 'string')
        : []
      const strategySettingRows = (strategy) => {
        const settings = asRecord(strategy.settings) || {}
        const fields = asRecord(settings.fields) || {}
        const values = asRecord(strategy.settingsValues) || {}
        const entries = Object.keys(fields)
          .map((field) => [field, asRecord(fields[field])])
          .filter((entry) => entry[1] !== null)
        if (entries.length === 0) return h('div', { style: styles.muted }, t('strategyNoSettings'))
        return entries.map(([field, schema]) => {
          const key = `strategy:${strategy.id}:${field}`
          const label = typeof schema.description === 'string' && schema.description !== '' ? schema.description : field
          const rawValue = values[field] !== undefined ? values[field] : schema.default
          if (schema.type === 'number') {
            return h(NumberSetting, {
              key: field,
              label,
              value: Number(rawValue !== undefined ? rawValue : 0),
              min: typeof schema.min === 'number' ? schema.min : -1000000,
              max: typeof schema.max === 'number' ? schema.max : 1000000,
              step: 1,
              integer: Number.isInteger(Number(schema.min)) && Number.isInteger(Number(schema.max)),
              busy: busy === key,
              disabled: busy !== null,
              onSave: (value) => saveStrategySetting(strategy.id, field, value),
              t,
            })
          }
          if (schema.type === 'boolean') {
            const checked = rawValue === true
            return h(SettingRow, {
              key: field,
              label,
              value: checked,
              busy: busy === key,
              disabled: busy !== null,
              onToggle: () => saveStrategySetting(strategy.id, field, !checked),
              t,
            })
          }
          if (Array.isArray(schema.enum)) {
            return h(SelectSetting, {
              key: field,
              label,
              value: rawValue !== undefined ? String(rawValue) : '',
              options: schema.enum.map((option) => ({ value: String(option), label: String(option) })),
              busy: busy === key,
              disabled: busy !== null,
              onSave: (value) => saveStrategySetting(strategy.id, field, value),
              t,
            })
          }
          return h(TextSetting, {
            key: field,
            label,
            value: rawValue !== undefined ? String(rawValue) : '',
            maxLength: 160,
            busy: busy === key,
            disabled: busy !== null,
            onSave: (value) => saveStrategySetting(strategy.id, field, value),
            t,
          })
        })
      }
      const header = h(SurfaceHeader, {
        t,
        title: t('title'),
        subtitle: t('settingsSubtitle'),
        version: data.version,
        at,
        loading,
        onRefresh: load,
      })

      return h('div', { className: 'cs-ui-root', style: styles.root, 'data-engineering-settings': 'true' },
        header,
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        actionError !== null ? h('div', { style: styles.warningLine }, `${t('actionFailed')}: ${actionError}`) : null,
        savedNotice ? h('div', { role: 'status', style: { ...styles.muted, ...styles.ok, fontSize: '12px', marginTop: '4px' } }, t('saved')) : null,
        conflicts.length > 0
          ? h('div', { style: styles.warn },
              h('div', { style: { fontWeight: 600, color: styles.bad.color } }, t('conflicts')),
              h('div', { style: styles.muted }, t('conflictHint')),
              conflicts.map((hit, index) => {
                const busyKey = `conflict:${hit.active}`
                return h('div', { key: `${hit.active}-${index}`, style: styles.conflictRow },
                  h('div', { style: styles.warningLine },
                    h('strong', null, hit.active), ` → ${hit.known}`, hit.reason ? ` — ${hit.reason}` : '',
                  ),
                  h('button', {
                    type: 'button',
                    style: styles.smallButton,
                    disabled: busy !== null,
                    onClick: () => {
                      void mutate(busyKey, `/context-engineering/api/conflicts/disable?plugin=${encodeURIComponent(hit.active)}`)
                    },
                  }, busy === busyKey ? t('disabling') : t('disablePlugin')),
                )
              }),
            )
          : null,

        h(SettingsSection, { title: t('compression'), hint: t('introCompression') },
          h(SettingRow, {
            label: t('compressionAuto'),
            value: compressionAutoOn,
            busy: busy === 'setting:compression.auto',
            disabled: busy !== null || compression === null,
            onToggle: () => setSetting('compression.auto', compressionAutoOn),
            t,
          }),
          compression === null
            ? h('div', { style: styles.muted }, t('notAvailable'))
            : h(React.Fragment, null,
                h(NumberSetting, {
                  label: t('triggerRatio'),
                  value: Number(compressionPolicy && compressionPolicy.triggerRatio !== undefined ? compressionPolicy.triggerRatio : 0.35),
                  min: 0.05,
                  max: 0.95,
                  step: 0.01,
                  busy: busy === 'config:compression.triggerRatio',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.triggerRatio', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('targetRatio'),
                  value: Number(compressionPolicy && compressionPolicy.targetRatio !== undefined ? compressionPolicy.targetRatio : 0.3),
                  min: 0.05,
                  max: 0.95,
                  step: 0.01,
                  busy: busy === 'config:compression.targetRatio',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.targetRatio', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('retainRatio'),
                  value: Number(compressionPolicy && compressionPolicy.retainRatio !== undefined ? compressionPolicy.retainRatio : 0.16),
                  min: 0.02,
                  max: 0.95,
                  step: 0.01,
                  busy: busy === 'config:compression.retainRatio',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.retainRatio', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('yieldRatio'),
                  value: Number(compressionPolicy && compressionPolicy.yieldRatio !== undefined ? compressionPolicy.yieldRatio : 0.8),
                  min: 0.05,
                  max: 1,
                  step: 0.01,
                  busy: busy === 'config:compression.yieldRatio',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.yieldRatio', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('cooldownMs'),
                  value: Number(compressionPolicy && compressionPolicy.cooldownMs !== undefined ? compressionPolicy.cooldownMs : 60000),
                  min: 0,
                  max: 86400000,
                  step: 1000,
                  integer: true,
                  busy: busy === 'config:compression.cooldownMs',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.cooldownMs', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('ceilingRatio'),
                  value: Number(compressionPolicy && compressionPolicy.ceilingRatio !== undefined ? compressionPolicy.ceilingRatio : 0.5),
                  min: 0.05,
                  max: 1,
                  step: 0.01,
                  busy: busy === 'config:compression.ceilingRatio',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.ceilingRatio', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('growthFloorTokens'),
                  value: Number(compressionPolicy && compressionPolicy.growthFloorTokens !== undefined ? compressionPolicy.growthFloorTokens : 0),
                  min: 0,
                  max: 10000000,
                  step: 1000,
                  integer: true,
                  busy: busy === 'config:compression.growthFloorTokens',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.growthFloorTokens', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('growthFloorRatio'),
                  value: Number(compressionPolicy && compressionPolicy.growthFloorRatio !== undefined ? compressionPolicy.growthFloorRatio : 0.05),
                  min: 0,
                  max: 1,
                  step: 0.01,
                  busy: busy === 'config:compression.growthFloorRatio',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.growthFloorRatio', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('minStepsBetween'),
                  value: Number(compressionPolicy && compressionPolicy.minStepsBetween !== undefined ? compressionPolicy.minStepsBetween : 0),
                  min: 0,
                  max: 1000,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:compression.minStepsBetween',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('compression.minStepsBetween', value),
                  t,
                }),
                h(ModelRoleSettings, {
                  role: 'compression',
                  config: compressionModel,
                  t,
                  busy,
                  disabled: busy !== null,
                  saveConfig,
                }),
              ),
        ),

        h(SettingsSection, { title: t('memory'), hint: t('introMemory') },
          h(SettingRow, {
            label: t('memoryRecall'),
            value: memoryRecallOn,
            busy: busy === 'setting:memory.recall',
            disabled: busy !== null || memory === null,
            onToggle: () => setSetting('memory.recall', memoryRecallOn),
            t,
          }),
          h(SettingRow, {
            label: t('memoryExtract'),
            value: memoryExtractOn,
            busy: busy === 'setting:memory.extract',
            disabled: busy !== null || memory === null,
            onToggle: () => setSetting('memory.extract', memoryExtractOn),
            t,
          }),
          memory === null
            ? h('div', { style: styles.muted }, t('notAvailable'))
            : h(React.Fragment, null,
                h('div', { style: { width: '100%', fontWeight: 600 } }, t('memoryAutoTitle')),
                h('div', { style: { width: '100%', ...styles.muted } }, t('memoryAutoHint')),
                h(NumberSetting, {
                  label: t('memoryAutoAfterTurns'),
                  value: Number(memoryAuto.afterTurns !== undefined ? memoryAuto.afterTurns : 10),
                  min: 0,
                  max: 10000,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memoryAuto.afterTurns',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memoryAuto.afterTurns', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('memoryAutoAfterSteps'),
                  value: Number(memoryAuto.afterSteps !== undefined ? memoryAuto.afterSteps : 100),
                  min: 0,
                  max: 1000000,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memoryAuto.afterSteps',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memoryAuto.afterSteps', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('memoryAutoAfterCompressions'),
                  value: Number(memoryAuto.afterCompressions !== undefined ? memoryAuto.afterCompressions : 5),
                  min: 0,
                  max: 100000,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memoryAuto.afterCompressions',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memoryAuto.afterCompressions', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('memoryAutoAfterMinutes'),
                  value: Number(memoryAuto.afterMinutes !== undefined ? memoryAuto.afterMinutes : 0),
                  min: 0,
                  max: 525600,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memoryAuto.afterMinutes',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memoryAuto.afterMinutes', value),
                  t,
                }),
                h(SettingRow, {
                  label: t('memoryAutoOnSessionEnd'),
                  value: memoryAuto.onSessionEnd !== false,
                  busy: busy === 'setting:memoryAuto.onSessionEnd',
                  disabled: busy !== null,
                  onToggle: () => setSetting('memoryAuto.onSessionEnd', memoryAuto.onSessionEnd !== false),
                  t,
                }),
                h(SettingRow, {
                  label: t('memoryAutoOnAgentCall'),
                  value: memoryAuto.onAgentCall !== false,
                  busy: busy === 'setting:memoryAuto.onAgentCall',
                  disabled: busy !== null,
                  onToggle: () => setSetting('memoryAuto.onAgentCall', memoryAuto.onAgentCall !== false),
                  t,
                }),
                h(NumberSetting, {
                  label: t('memoryAutoBatchLimit'),
                  value: Number(memoryAuto.batchLimit !== undefined ? memoryAuto.batchLimit : 12),
                  min: 1,
                  max: 200,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memoryAuto.batchLimit',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memoryAuto.batchLimit', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('memoryAutoBatchWindow'),
                  value: Number(memoryAuto.batchWindow !== undefined ? memoryAuto.batchWindow : 40),
                  min: 1,
                  max: 200,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memoryAuto.batchWindow',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memoryAuto.batchWindow', value),
                  t,
                }),
                h(TextSetting, {
                  label: t('scopeKey'),
                  value: memoryConfig && typeof memoryConfig.defaultScopeKey === 'string' ? memoryConfig.defaultScopeKey : '*',
                  maxLength: 160,
                  busy: busy === 'config:memory.scopeKey',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.scopeKey', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('recallLimit'),
                  value: Number(memoryConfig && memoryConfig.recallLimit !== undefined ? memoryConfig.recallLimit : 5),
                  min: 1,
                  max: 50,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memory.recallLimit',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.recallLimit', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('recallPriority'),
                  value: Number(memoryConfig && memoryConfig.recallPriority !== undefined ? memoryConfig.recallPriority : 20),
                  min: -10000,
                  max: 10000,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memory.recallPriority',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.recallPriority', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('recallBudgetTokens'),
                  value: Number(memoryConfig && memoryConfig.recallBudgetTokens !== undefined ? memoryConfig.recallBudgetTokens : 800),
                  min: 1,
                  max: 100000,
                  step: 100,
                  integer: true,
                  busy: busy === 'config:memory.recallBudgetTokens',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.recallBudgetTokens', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('reconcileUpdateSimilarity'),
                  value: Number(memoryConfig && memoryConfig.reconcile && memoryConfig.reconcile.updateSimilarity !== undefined ? memoryConfig.reconcile.updateSimilarity : 0.6),
                  min: 0,
                  max: 1,
                  step: 0.05,
                  busy: busy === 'config:memory.reconcileUpdateSimilarity',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.reconcileUpdateSimilarity', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('reconcileRelatedSimilarity'),
                  value: Number(memoryConfig && memoryConfig.reconcile && memoryConfig.reconcile.relatedSimilarity !== undefined ? memoryConfig.reconcile.relatedSimilarity : 0.25),
                  min: 0,
                  max: 1,
                  step: 0.05,
                  busy: busy === 'config:memory.reconcileRelatedSimilarity',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.reconcileRelatedSimilarity', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('reconcileMaxRelated'),
                  value: Number(memoryConfig && memoryConfig.reconcile && memoryConfig.reconcile.maxRelated !== undefined ? memoryConfig.reconcile.maxRelated : 3),
                  min: 0,
                  max: 20,
                  step: 1,
                  integer: true,
                  busy: busy === 'config:memory.reconcileMaxRelated',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.reconcileMaxRelated', value),
                  t,
                }),
                h('div', { style: { width: '100%', fontWeight: 600 } }, t('memoryHttpTitle')),
                h('div', { style: { width: '100%', ...styles.muted } }, t('memoryHttpHint')),
                h(TextSetting, {
                  label: t('embeddingUrl'),
                  value: String(memoryEmbedding.url !== undefined ? memoryEmbedding.url : ''),
                  maxLength: 500,
                  allowEmpty: true,
                  busy: busy === 'config:memory.embeddingUrl',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.embeddingUrl', value),
                  t,
                }),
                h(TextSetting, {
                  label: t('embeddingModel'),
                  value: String(memoryEmbedding.model !== undefined ? memoryEmbedding.model : ''),
                  maxLength: 160,
                  allowEmpty: true,
                  busy: busy === 'config:memory.embeddingModel',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.embeddingModel', value),
                  t,
                }),
                h(TextSetting, {
                  label: t('embeddingApiKeyEnv'),
                  value: String(memoryEmbedding.apiKeyEnv !== undefined ? memoryEmbedding.apiKeyEnv : ''),
                  maxLength: 80,
                  allowEmpty: true,
                  busy: busy === 'config:memory.embeddingApiKeyEnv',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.embeddingApiKeyEnv', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('embeddingTimeoutMs'),
                  value: Number(memoryEmbedding.timeoutMs !== undefined ? memoryEmbedding.timeoutMs : 20000),
                  min: 1000,
                  max: 600000,
                  step: 1000,
                  integer: true,
                  busy: busy === 'config:memory.embeddingTimeoutMs',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.embeddingTimeoutMs', value),
                  t,
                }),
                h(TextSetting, {
                  label: t('rerankUrl'),
                  value: String(memoryRerank.url !== undefined ? memoryRerank.url : ''),
                  maxLength: 500,
                  allowEmpty: true,
                  busy: busy === 'config:memory.rerankUrl',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.rerankUrl', value),
                  t,
                }),
                h(TextSetting, {
                  label: t('rerankModel'),
                  value: String(memoryRerank.model !== undefined ? memoryRerank.model : ''),
                  maxLength: 160,
                  allowEmpty: true,
                  busy: busy === 'config:memory.rerankModel',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.rerankModel', value),
                  t,
                }),
                h(TextSetting, {
                  label: t('rerankApiKeyEnv'),
                  value: String(memoryRerank.apiKeyEnv !== undefined ? memoryRerank.apiKeyEnv : ''),
                  maxLength: 80,
                  allowEmpty: true,
                  busy: busy === 'config:memory.rerankApiKeyEnv',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.rerankApiKeyEnv', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('rerankTimeoutMs'),
                  value: Number(memoryRerank.timeoutMs !== undefined ? memoryRerank.timeoutMs : 20000),
                  min: 1000,
                  max: 600000,
                  step: 1000,
                  integer: true,
                  busy: busy === 'config:memory.rerankTimeoutMs',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('memory.rerankTimeoutMs', value),
                  t,
                }),
                h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', width: '100%' } },
                  h('button', {
                    type: 'button', style: styles.smallButton,
                    'data-engineering-adapter-test': 'embedding',
                    disabled: busy !== null,
                    onClick: () => { void testAdapter('embedding') },
                  }, busy === 'test:embedding' ? t('testing') : t('testEmbedding')),
                  h('button', {
                    type: 'button', style: styles.smallButton,
                    'data-engineering-adapter-test': 'rerank',
                    disabled: busy !== null,
                    onClick: () => { void testAdapter('rerank') },
                  }, busy === 'test:rerank' ? t('testing') : t('testRerank')),
                ),
                adapterTest !== null
                  ? h('div', {
                      role: 'status',
                      style: { width: '100%', ...(adapterTest.ok ? styles.ok : styles.warningLine), fontSize: '12px' },
                      'data-engineering-adapter-test-result': adapterTest.kind,
                    }, adapterTest.message)
                  : null,
                h(ModelRoleSettings, {
                  role: 'memory',
                  config: memoryModel,
                  t,
                  busy,
                  disabled: busy !== null,
                  saveConfig,
                }),
              ),
        ),

        h(SettingsSection, { title: t('provider'), hint: t('providerIdleHint') },
          provider === null
            ? h('div', { style: styles.muted }, t('notAvailable'))
            : h(NumberSetting, {
                label: t('idleMs'),
                value: Number(provider.idleMs !== undefined ? provider.idleMs : 300000),
                min: 0,
                max: 86400000,
                step: 1000,
                integer: true,
                busy: busy === 'config:provider.idleMs',
                disabled: busy !== null,
                onSave: (value) => saveConfig('provider.idleMs', value),
                t,
              }),
        ),

        h(SettingsSection, { title: t('toolOutput'), hint: t('introToolOutput') },
          h(SettingRow, {
            label: t('toolOutputHook'),
            value: hookEnabledOn,
            busy: busy === 'setting:toolOutput.hook',
            disabled: busy !== null || toolOutput === null,
            onToggle: () => setSetting('toolOutput.hook', hookEnabledOn),
            t,
          }),
          h(SettingRow, {
            label: t('toolOutputContextStore'),
            value: storeEnabledOn,
            busy: busy === 'setting:toolOutput.contextStore',
            disabled: busy !== null || toolOutput === null,
            onToggle: () => setSetting('toolOutput.contextStore', storeEnabledOn),
            t,
          }),
          toolOutput === null
            ? h('div', { style: styles.muted }, t('notAvailable'))
            : h(React.Fragment, null,
                h(SelectSetting, {
                  label: t('truncateMode'),
                  value: toolTruncate && typeof toolTruncate.mode === 'string' ? toolTruncate.mode : 'head-tail',
                  options: [
                    { value: 'head', label: t('truncateHead') },
                    { value: 'tail', label: t('truncateTail') },
                    { value: 'head-tail', label: t('truncateHeadTail') },
                  ],
                  busy: busy === 'config:toolOutput.truncateMode',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.truncateMode', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('contextReplaceTriggerBytes'),
                  value: Number(toolContextMode && toolContextMode.replaceTriggerBytes !== undefined ? toolContextMode.replaceTriggerBytes : 4096),
                  min: 1,
                  max: 10000000,
                  step: 1024,
                  integer: true,
                  busy: busy === 'config:toolOutput.contextReplaceTriggerBytes',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.contextReplaceTriggerBytes', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('contextReadDenyBytes'),
                  value: Number(toolContextMode && toolContextMode.readDenyBytes !== undefined ? toolContextMode.readDenyBytes : 16384),
                  min: 1024,
                  max: 1048576,
                  step: 1024,
                  integer: true,
                  busy: busy === 'config:toolOutput.contextReadDenyBytes',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.contextReadDenyBytes', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('contextErrorPreviewChars'),
                  value: Number(toolContextMode && toolContextMode.errorPreviewChars !== undefined ? toolContextMode.errorPreviewChars : 300),
                  min: 0,
                  max: 100000,
                  step: 50,
                  integer: true,
                  busy: busy === 'config:toolOutput.contextErrorPreviewChars',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.contextErrorPreviewChars', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('contextStoreMinChars'),
                  value: Number(toolContextStore && toolContextStore.minChars !== undefined ? toolContextStore.minChars : 4096),
                  min: 1,
                  max: 1000000,
                  step: 1024,
                  integer: true,
                  busy: busy === 'config:toolOutput.contextStoreMinChars',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.contextStoreMinChars', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('contextStorePreviewChars'),
                  value: Number(toolContextStore && toolContextStore.previewChars !== undefined ? toolContextStore.previewChars : 500),
                  min: 0,
                  max: 100000,
                  step: 50,
                  integer: true,
                  busy: busy === 'config:toolOutput.contextStorePreviewChars',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.contextStorePreviewChars', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('contextStoreMaxInlineTokens'),
                  value: Number(toolContextStore && toolContextStore.maxInlineTokens !== undefined ? toolContextStore.maxInlineTokens : 1200),
                  min: 1,
                  max: 100000,
                  step: 100,
                  integer: true,
                  busy: busy === 'config:toolOutput.contextStoreMaxInlineTokens',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.contextStoreMaxInlineTokens', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('truncateMaxChars'),
                  value: Number(toolTruncate && toolTruncate.maxChars !== undefined ? toolTruncate.maxChars : 40000),
                  min: 1,
                  max: 1000000,
                  step: 1000,
                  integer: true,
                  busy: busy === 'config:toolOutput.maxChars',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.maxChars', value),
                  t,
                }),
                h(NumberSetting, {
                  label: t('truncateMaxLines'),
                  value: Number(toolTruncate && toolTruncate.maxLines !== undefined ? toolTruncate.maxLines : 2000),
                  min: 1,
                  max: 100000,
                  step: 100,
                  integer: true,
                  busy: busy === 'config:toolOutput.maxLines',
                  disabled: busy !== null,
                  onSave: (value) => saveConfig('toolOutput.maxLines', value),
                  t,
                }),
          ),
        ),

        h(SettingsSection, { title: t('frameworkStrategies'), hint: t('frameworkStrategiesHint') },
          h(TextSetting, {
            label: t('strategyPackages'),
            value: strategyPackages.join(', '),
            maxLength: 4000,
            allowEmpty: true,
            allowWhitespace: true,
            busy: busy === 'config:core.strategyPackages',
            disabled: busy !== null,
            onSave: (value) => saveConfig('core.strategyPackages', value),
            t,
          }),
          strategies.length === 0
            ? h('div', { style: styles.muted }, t('noStrategies'))
            : strategies.map((strategy) => h('div', {
                key: strategy.id,
                style: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '8px 0', borderBottom: '1px solid rgba(127,127,127,0.15)' },
                'data-engineering-strategy': strategy.id,
              },
              h('div', { style: { fontWeight: 600 } }, strategy.title || strategy.id),
              h('div', { style: { ...styles.muted, fontSize: '12px' } },
                `${strategy.id} · ${strategy.stage}${strategy.order !== undefined ? ` · order ${strategy.order}` : ''}${strategy.usesModel === true ? ' · uses model' : ''}`),
              strategySettingRows(strategy),
            )),
        ),

        h('div', { style: styles.muted }, t('settingsOnlyHint')),
      )
    }

    function asRecord(value) {
      return value && typeof value === 'object' && !Array.isArray(value) ? value : null
    }

    function memoryAlgorithmCountOf(memory) {
      const algorithms = memory && memory.algorithms
      if (!algorithms) return 0
      if (Array.isArray(algorithms)) return algorithms.length
      return (Array.isArray(algorithms.extractors) ? algorithms.extractors.length : 0) +
        (Array.isArray(algorithms.recallers) ? algorithms.recallers.length : 0)
    }

    function compressionAlgorithmOf(compression) {
      if (!compression) return null
      if (typeof compression.algorithmId === 'string' && compression.algorithmId !== '') return compression.algorithmId
      return Array.isArray(compression.algorithms) && compression.algorithms.length > 0
        ? compression.algorithms[0].id
        : null
    }

    function clockOf(value) {
      if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
      try {
        return new Date(value).toLocaleTimeString()
      } catch {
        return '—'
      }
    }

    function useOverviewData() {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const alive = useRef(true)
      const load = useCallback(async () => {
        setLoading(true)
        try {
          const response = await fetch('/context-engineering/api/overview', {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const body = await response.json()
          if (!alive.current) return
          setData(body)
          setError(null)
          setAt(new Date())
        } catch (failure) {
          if (!alive.current) return
          setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [])
      useEffect(() => {
        alive.current = true
        void load()
        const onFocus = () => { void load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])
      return { data, error, loading, at, load }
    }

    function useSessionData(sessionId) {
      const [data, setData] = useState(null)
      const [error, setError] = useState(null)
      const [loading, setLoading] = useState(true)
      const [at, setAt] = useState(null)
      const alive = useRef(true)
      const load = useCallback(async () => {
        if (typeof sessionId !== 'string' || sessionId === '') return
        setLoading(true)
        try {
          const response = await fetch(`/context-engineering/api/session?sessionId=${encodeURIComponent(sessionId)}`, {
            method: 'GET',
            credentials: 'same-origin',
            headers: { accept: 'application/json' },
          })
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const body = await response.json()
          if (!alive.current) return
          setData(body)
          setError(null)
          setAt(new Date())
        } catch (failure) {
          if (!alive.current) return
          setError(errorText(failure))
        } finally {
          if (alive.current) setLoading(false)
        }
      }, [sessionId])
      useEffect(() => {
        alive.current = true
        setData(null)
        setError(null)
        void load()
        const onFocus = () => { void load() }
        window.addEventListener('focus', onFocus)
        return () => {
          alive.current = false
          window.removeEventListener('focus', onFocus)
        }
      }, [load])
      return { data, error, loading, at, load }
    }

    function EngineeringPanelIcon({ size }) {
      const dimension = typeof size === 'number' ? size : 16
      return h('svg', {
        width: dimension,
        height: dimension,
        viewBox: '0 0 16 16',
        fill: 'none',
        'aria-hidden': 'true',
        focusable: 'false',
      },
        h('path', {
          d: 'M2.25 4.1h7.1M2.25 8h4.9M2.25 11.9h3.1',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
        }),
        h('path', {
          d: 'M11.1 5.2l2.7 2.8-2.7 2.8',
          stroke: 'currentColor',
          strokeWidth: 1.5,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
        }),
      )
    }

    function algorithmListOf(value) {
      return Array.isArray(value)
        ? value.map(asRecord).filter((entry) => entry !== null && typeof entry.id === 'string' && entry.id !== '')
        : []
    }

    function algorithmSelectionOf(data) {
      const details = asRecord(data.details) || {}
      const compression = asRecord(details.compression)
      const memory = asRecord(details.memory)
      const compressionAlgorithms = algorithmListOf(compression && compression.algorithms)
      const memoryAlgorithms = asRecord(memory && memory.algorithms)
      const recallers = algorithmListOf(memoryAlgorithms && memoryAlgorithms.recallers)
      const extractors = algorithmListOf(memoryAlgorithms && memoryAlgorithms.extractors)
      const memoryConfig = asRecord(memory && memory.config)
      const defaultId = (list) => {
        const picked = defaultAlgorithm(list)
        return picked ? picked.id : ''
      }
      const resolvedId = (raw, list) => raw !== '' && list.some((algorithm) => algorithm.id === raw) ? raw : defaultId(list)
      const rawCompression = compression && typeof compression.algorithmId === 'string' ? compression.algorithmId : ''
      const rawRecaller = memoryConfig && typeof memoryConfig.recallerId === 'string' ? memoryConfig.recallerId : ''
      const rawExtractor = memoryConfig && typeof memoryConfig.extractorId === 'string' ? memoryConfig.extractorId : ''
      return {
        compressionAlgorithms,
        recallers,
        extractors,
        raw: { compression: rawCompression, recaller: rawRecaller, extractor: rawExtractor },
        selection: {
          compression: resolvedId(rawCompression, compressionAlgorithms),
          recaller: resolvedId(rawRecaller, recallers),
          extractor: resolvedId(rawExtractor, extractors),
        },
      }
    }

    function lifecycleNotice(algorithm, lang) {
      const lifecycle = lifecycleOf(algorithm)
      if (lifecycle.stage !== 'deprecated' && lifecycle.stage !== 'retired') return ''
      const pieces = []
      if (lifecycle.replacedBy) {
        const replacement = lang === 'zh' && ALGORITHM_ZH[lifecycle.replacedBy]
          ? ALGORITHM_ZH[lifecycle.replacedBy].title
          : lifecycle.replacedBy
        pieces.push((lang === 'zh' ? '替代：' : 'Replacement: ') + replacement)
      }
      if (lifecycle.removeAfter) pieces.push((lang === 'zh' ? '计划退役 ' : 'remove after ') + lifecycle.removeAfter)
      if (pieces.length === 0 && lifecycle.note) return lifecycle.note
      return pieces.join(' · ')
    }

    function AlgorithmChoice({ algorithm, name, checked, onSelect, onOpen, t, lang, disabled }) {
      const title = algorithmTitle(algorithm, lang)
      const description = algorithmDescription(algorithm, lang)
      const tags = algorithmTags(algorithm, lang, t)
      const stage = lifecycleStage(algorithm)
      const legacyNotice = lifecycleNotice(algorithm, lang)
      const open = () => {
        if (disabled !== true) onOpen(algorithm.id)
      }
      return h('div', {
        className: 'cs-algo-card' + (checked ? ' cs-algo-card-on' : '') + (disabled ? ' cs-algo-card-disabled' : ''),
        'data-engineering-algorithm': algorithm.id,
        'data-engineering-checked': checked ? 'true' : 'false',
        'data-engineering-lifecycle': stage,
      },
        h('label', {
          className: 'cs-card-select' + (disabled ? ' cs-card-select-disabled' : ''),
          'data-engineering-algorithm-select': algorithm.id,
        },
          h('span', { className: 'cs-algo-head' },
            h('input', {
              className: 'cs-algo-radio',
              type: 'radio',
              name,
              value: algorithm.id,
              checked,
              disabled: disabled === true,
              onChange: () => onSelect(algorithm.id),
            }),
            h('span', { className: 'cs-algo-title' }, title),
          ),
          h('span', { className: 'cs-algo-idline' },
            h('span', { className: 'cs-algo-id' }, algorithm.id),
            h('span', {
              className: `cs-lifecycle-badge cs-lifecycle-${stage}`,
              title: lifecycleTitle(algorithm, lang),
              'data-engineering-lifecycle-badge': stage,
            }, lifecycleLabel(stage, lang)),
          ),
          tags.length > 0
            ? h('span', { className: 'cs-tags' }, tags.map((tag) => h('span', { key: tag, className: 'cs-tag' }, tag)))
            : null,
          legacyNotice !== '' ? h('span', { className: 'cs-lifecycle-note' }, legacyNotice) : null,
        ),
        h('div', {
          className: 'cs-card-detail' + (disabled ? ' cs-card-detail-disabled' : ''),
          role: 'button',
          tabIndex: disabled ? -1 : 0,
          'aria-disabled': disabled === true ? 'true' : undefined,
          'aria-label': `${title} — ${t('detailOpen')}`,
          'data-engineering-algorithm-open': algorithm.id,
          onClick: open,
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              open()
            }
          },
        },
          description !== '' ? h('span', { className: 'cs-algo-desc' }, description) : null,
          h('span', { className: 'cs-card-foot' },
            h('span', { className: 'cs-card-open' }, t('detailOpen')),
          ),
        ),
      )
    }

    function AlgorithmSection({ t, title, hint, name, algorithms, value, onSelect, onOpen, lang, busy }) {
      const active = LIFECYCLE_ACTIVE_ORDER.flatMap((stage) => algorithms.filter((algorithm) => lifecycleStage(algorithm) === stage))
      const deprecated = algorithms.filter((algorithm) => lifecycleStage(algorithm) === 'deprecated')
      const retired = algorithms.filter((algorithm) => lifecycleStage(algorithm) === 'retired')
      const card = (algorithm) => h(AlgorithmChoice, {
        key: algorithm.id,
        algorithm,
        name,
        checked: value === algorithm.id,
        onSelect,
        onOpen,
        t,
        lang,
        disabled: busy === true,
      })
      const legacy = (list, stage) => {
        const label = lifecycleLabel(stage, lang) + (stage === 'deprecated' ? (lang === 'zh' ? '（兼容）' : ' (compat)') : '')
        return h('details', {
          key: stage,
          className: 'cs-legacy',
          'data-engineering-lifecycle-group': stage,
          open: list.some((algorithm) => algorithm.id === value) ? true : undefined,
        },
          h('summary', null,
            label,
            h('span', { className: 'cs-legacy-count' }, lang === 'zh' ? `${list.length} 个` : `${list.length} items`),
          ),
          h('div', { role: 'radiogroup', 'aria-label': `${title} · ${lifecycleLabel(stage, lang)}`, className: 'cs-cards' },
            list.map(card),
          ),
        )
      }
      return h('section', {
        style: { ...styles.card, ...styles.sectionBlock },
        'data-engineering-choice-kind': name,
        'aria-busy': busy === true ? 'true' : undefined,
      },
        h('div', { className: 'cs-section-head' },
          h('h2', { className: 'cs-section-title' }, title),
          hint ? h('span', { className: 'cs-section-hint' }, hint) : null,
        ),
        algorithms.length === 0
          ? h('div', { style: styles.muted }, t('noAlgorithms'))
          : [
              active.length > 0
                ? h('div', { key: 'active', role: 'radiogroup', 'aria-label': title, className: 'cs-cards' }, active.map(card))
                : null,
              deprecated.length > 0 ? legacy(deprecated, 'deprecated') : null,
              retired.length > 0 ? legacy(retired, 'retired') : null,
            ],
      )
    }

    function scopeText(scope, t) {
      if (scope === 'session') return t('scopeSession')
      if (scope === 'global') return t('scopeGlobal')
      if (scope === 'project') return t('scopeProject')
      if (scope === 'skills') return t('scopeSkills')
      return scope
    }

    function providerStateText(state, t) {
      if (state === 'ready') return t('providerReady')
      if (state === 'starting') return t('providerStarting')
      if (state === 'failed') return t('providerFailed')
      if (state === 'registered') return t('enabled')
      if (state === 'stopped' || state === 'disabled' || typeof state !== 'string' || state === '') return t('providerStopped')
      return state
    }

    function ProviderChoice({ entry, busy, disabled, onToggle, onOpen, t, lang }) {
      const enabled = entry.enabled === true
      const canToggle = entry.canToggle !== false
      const title = typeof entry.title === 'string' && entry.title !== '' ? entry.title : entry.id
      const description = providerDescription(entry, lang)
      const tags = providerTags(entry, t, lang)
      const [pending, setPending] = useState(null)
      useEffect(() => {
        if (busy !== true) setPending(null)
      }, [busy])
      const shownEnabled = pending !== null ? pending : enabled
      const failed = shownEnabled && (entry.state === 'failed' || (typeof entry.lastError === 'string' && entry.lastError !== ''))
      const dotClass = 'cs-state-dot' + (failed ? ' cs-state-dot-error' : shownEnabled ? ' cs-state-dot-on' : '')
      const open = () => {
        if (disabled !== true && busy !== true) onOpen(entry)
      }
      return h('div', {
        className: 'cs-algo-card cs-provider-card' + (shownEnabled ? ' cs-algo-card-on' : '') + (disabled ? ' cs-algo-card-disabled' : ''),
        'data-engineering-provider': entry.id,
        'data-engineering-provider-on': shownEnabled ? 'true' : 'false',
      },
        h('label', {
          className: 'cs-card-select' + (disabled ? ' cs-card-select-disabled' : ''),
          'data-engineering-provider-select': entry.id,
        },
          h('span', { className: 'cs-algo-head' },
            h('input', {
              className: 'cs-algo-radio',
              type: 'checkbox',
              checked: shownEnabled,
              disabled: disabled || busy || !canToggle,
              'aria-label': title,
              onChange: () => {
                const next = !shownEnabled
                setPending(next)
                onToggle(entry, next)
              },
            }),
            h('span', { className: 'cs-algo-title' }, title),
          ),
          h('span', { className: 'cs-algo-idline' },
            h('span', { className: 'cs-algo-id' }, entry.id),
          ),
          tags.length > 0
            ? h('span', { className: 'cs-tags', 'data-engineering-provider-tags': entry.id },
                tags.map((tag) => h('span', {
                  key: tag.label,
                  className: 'cs-tag' + (tag.group ? ' cs-tag-group' : ''),
                  'data-engineering-provider-group': tag.group ? 'true' : undefined,
                }, tag.label)),
              )
            : null,
        ),
        h('div', {
          className: 'cs-card-detail' + (disabled ? ' cs-card-detail-disabled' : ''),
          role: 'button',
          tabIndex: disabled ? -1 : 0,
          'aria-disabled': disabled === true ? 'true' : undefined,
          'aria-label': `${title} — ${t('detailOpen')}`,
          'data-engineering-provider-open': entry.id,
          onClick: open,
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              open()
            }
          },
        },
          description !== '' ? h('span', { className: 'cs-algo-desc' }, description) : null,
          h('span', { className: 'cs-card-foot' },
            h('span', { className: 'cs-provider-state' },
              h('span', { className: dotClass }),
              busy ? t('saving') : shownEnabled ? providerStateText(entry.state, t) : t('disabled'),
            ),
            h('span', { className: 'cs-card-open' }, t('detailOpen')),
          ),
        ),
      )
    }

    function DetailMetaRow({ label, value }) {
      return h('div', { className: 'cs-detail-kv' },
        h('span', { className: 'cs-detail-k' }, label),
        h('span', { className: 'cs-detail-v' }, value),
      )
    }

    function AlgorithmDetailView({ t, lang, kind, algorithm, selected, data, onBack, post, load }) {
      const [busyKey, setBusyKey] = useState(null)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const [messageScope, setMessageScope] = useState('global')
      const alive = useRef(true)
      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const details = asRecord(data.details) || {}
      const compression = asRecord(details.compression) || {}
      const compressionConfig = asRecord(compression.config) || {}
      const compressionPolicy = asRecord(compressionConfig.policy || compression.policy) || {}
      const memory = asRecord(details.memory) || {}
      const memoryConfig = asRecord(memory.config) || {}
      const memoryAuto = asRecord(details.memoryAuto) || {}
      const title = algorithmTitle(algorithm, lang)
      const description = algorithmDescription(algorithm, lang)
      const tags = algorithmTags(algorithm, lang, t)
      const stage = lifecycleStage(algorithm)
      const lifecycle = lifecycleOf(algorithm)
      const legacyNotice = lifecycleNotice(algorithm, lang)
      const extraLegacy = legacyNotice !== '' && legacyNotice !== lifecycle.note ? legacyNotice : ''
      const numberOr = (value, fallback) => typeof value === 'number' && Number.isFinite(value) ? value : fallback
      const schemaFields = asRecord(asRecord(algorithm.settings)?.fields) || {}
      const settingsGroup = kind === 'compression'
        ? asRecord(compressionConfig.algorithmSettingsById) || {}
        : kind === 'recaller' ? asRecord(memoryConfig.recallerSettingsById) || {} : asRecord(memoryConfig.extractorSettingsById) || {}
      const algorithmOverrides = asRecord(settingsGroup[algorithm.id]) || {}
      const overrideCount = Object.keys(algorithmOverrides).length

      const saveDetail = async (key, path, options) => {
        if (busyKey !== null) return
        const scope = options && typeof options.scope === 'string' ? options.scope : 'global'
        const success = options && typeof options.success === 'string' ? options.success : t('saved')
        setBusyKey(key)
        setMessageScope(scope)
        setError(null)
        setNotice(null)
        try {
          await post(path)
          await load()
          if (alive.current) setNotice(success)
        } catch (failure) {
          if (alive.current) setError(errorText(failure))
        } finally {
          if (alive.current) setBusyKey(null)
        }
      }

      const fields = []
      if (kind === 'compression') {
        fields.push(
          h(NumberSetting, {
            key: 'triggerRatio',
            label: t('triggerRatio'),
            value: numberOr(compressionPolicy.triggerRatio, 0.35),
            min: 0.05, max: 0.95, step: 0.01,
            busy: busyKey === 'config:compression.triggerRatio',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.triggerRatio', `/context-engineering/api/config?setting=compression.triggerRatio&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'targetRatio',
            label: t('targetRatio'),
            value: numberOr(compressionPolicy.targetRatio, 0.3),
            min: 0.05, max: 0.95, step: 0.01,
            busy: busyKey === 'config:compression.targetRatio',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.targetRatio', `/context-engineering/api/config?setting=compression.targetRatio&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'retainRatio',
            label: t('retainRatio'),
            value: numberOr(compressionPolicy.retainRatio, 0.16),
            min: 0.02, max: 0.95, step: 0.01,
            busy: busyKey === 'config:compression.retainRatio',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.retainRatio', `/context-engineering/api/config?setting=compression.retainRatio&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'yieldRatio',
            label: t('yieldRatio'),
            value: numberOr(compressionPolicy.yieldRatio, 0.8),
            min: 0.05, max: 1, step: 0.01,
            busy: busyKey === 'config:compression.yieldRatio',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.yieldRatio', `/context-engineering/api/config?setting=compression.yieldRatio&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'cooldownMs',
            label: t('cooldownMs'),
            value: numberOr(compressionPolicy.cooldownMs, 60000),
            min: 0, max: 86400000, step: 1000, integer: true,
            busy: busyKey === 'config:compression.cooldownMs',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.cooldownMs', `/context-engineering/api/config?setting=compression.cooldownMs&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'ceilingRatio',
            label: t('ceilingRatio'),
            value: numberOr(compressionPolicy.ceilingRatio, 0.5),
            min: 0.05, max: 1, step: 0.01,
            busy: busyKey === 'config:compression.ceilingRatio',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.ceilingRatio', `/context-engineering/api/config?setting=compression.ceilingRatio&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'growthFloorTokens',
            label: t('growthFloorTokens'),
            value: numberOr(compressionPolicy.growthFloorTokens, 0),
            min: 0, max: 10000000, step: 1000, integer: true,
            busy: busyKey === 'config:compression.growthFloorTokens',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.growthFloorTokens', `/context-engineering/api/config?setting=compression.growthFloorTokens&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'growthFloorRatio',
            label: t('growthFloorRatio'),
            value: numberOr(compressionPolicy.growthFloorRatio, 0.05),
            min: 0, max: 1, step: 0.01,
            busy: busyKey === 'config:compression.growthFloorRatio',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.growthFloorRatio', `/context-engineering/api/config?setting=compression.growthFloorRatio&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'minStepsBetween',
            label: t('minStepsBetween'),
            value: numberOr(compressionPolicy.minStepsBetween, 0),
            min: 0, max: 1000, step: 1, integer: true,
            busy: busyKey === 'config:compression.minStepsBetween',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:compression.minStepsBetween', `/context-engineering/api/config?setting=compression.minStepsBetween&value=${encodeURIComponent(value)}`) },
            t,
          }),
        )
      } else if (kind === 'recaller') {
        fields.push(
          h(NumberSetting, {
            key: 'recallLimit',
            label: t('recallLimit'),
            value: numberOr(memoryConfig.recallLimit, 5),
            min: 1, max: 50, step: 1, integer: true,
            busy: busyKey === 'config:memory.recallLimit',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:memory.recallLimit', `/context-engineering/api/config?setting=memory.recallLimit&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'recallBudgetTokens',
            label: t('recallBudgetTokens'),
            value: numberOr(memoryConfig.recallBudgetTokens, 800),
            min: 1, max: 100000, step: 100, integer: true,
            busy: busyKey === 'config:memory.recallBudgetTokens',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:memory.recallBudgetTokens', `/context-engineering/api/config?setting=memory.recallBudgetTokens&value=${encodeURIComponent(value)}`) },
            t,
          }),
          h(NumberSetting, {
            key: 'recallPriority',
            label: t('recallPriority'),
            value: numberOr(memoryConfig.recallPriority, 20),
            min: -10000, max: 10000, step: 1, integer: true,
            busy: busyKey === 'config:memory.recallPriority',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:memory.recallPriority', `/context-engineering/api/config?setting=memory.recallPriority&value=${encodeURIComponent(value)}`) },
            t,
          }),
        )
      } else if (kind === 'extractor') {
        const extractOn = typeof memoryAuto.enabled === 'boolean'
          ? memoryAuto.enabled
          : memoryConfig.extractOnTurnEnd !== false
        fields.push(
          h(SettingRow, {
            key: 'memory.extract',
            label: t('memoryExtract'),
            value: extractOn,
            busy: busyKey === 'setting:memory.extract',
            disabled: busyKey !== null,
            onToggle: () => { void saveDetail('setting:memory.extract', `/context-engineering/api/settings?setting=memory.extract&value=${extractOn ? 'false' : 'true'}`) },
            t,
          }),
          h(TextSetting, {
            key: 'scopeKey',
            label: t('scopeKey'),
            value: typeof memoryConfig.defaultScopeKey === 'string' ? memoryConfig.defaultScopeKey : '*',
            maxLength: 160,
            busy: busyKey === 'config:memory.scopeKey',
            disabled: busyKey !== null,
            onSave: (value) => { void saveDetail('config:memory.scopeKey', `/context-engineering/api/config?setting=memory.scopeKey&value=${encodeURIComponent(value)}`) },
            t,
          }),
        )
      }

      const algorithmSettingPath = (field, value) =>
        `/context-engineering/api/algorithm-setting?kind=${kind}&id=${encodeURIComponent(algorithm.id)}&field=${encodeURIComponent(field)}&value=${encodeURIComponent(String(value))}`
      const algorithmFields = []
      for (const [key, rawField] of Object.entries(schemaFields)) {
        const field = asRecord(rawField)
        const label = lang === 'zh' ? (SETTING_ZH[key] || key) : key
        const hasStored = Object.prototype.hasOwnProperty.call(algorithmOverrides, key)
        const stored = algorithmOverrides[key]
        const busy = busyKey === `algorithm:${key}`
        if (field.type === 'number') {
          const fallback = typeof field.default === 'number' ? field.default : 0
          const value = hasStored && typeof stored === 'number' && Number.isFinite(stored) ? stored : fallback
          const min = typeof field.min === 'number' ? field.min : 0
          const max = typeof field.max === 'number' ? field.max : 1_000_000
          const step = typeof field.default === 'number' && Number.isInteger(field.default) ? 1 : 0.05
          algorithmFields.push(h(NumberSetting, {
            key,
            label,
            value,
            min,
            max,
            step,
            busy,
            disabled: busyKey !== null,
            onSave: (next) => { void saveDetail(`algorithm:${key}`, algorithmSettingPath(key, next), { scope: 'algorithm' }) },
            t,
          }))
        } else if (field.type === 'boolean') {
          const value = hasStored && typeof stored === 'boolean' ? stored : field.default === true
          algorithmFields.push(h(SettingRow, {
            key,
            label,
            value,
            busy,
            disabled: busyKey !== null,
            onToggle: () => { void saveDetail(`algorithm:${key}`, algorithmSettingPath(key, !value), { scope: 'algorithm' }) },
            t,
          }))
        } else if (field.type === 'string') {
          const value = hasStored && typeof stored === 'string' ? stored : typeof field.default === 'string' ? field.default : ''
          algorithmFields.push(h(TextSetting, {
            key,
            label,
            value,
            maxLength: 2000,
            busy,
            disabled: busyKey !== null,
            onSave: (next) => { void saveDetail(`algorithm:${key}`, algorithmSettingPath(key, next), { scope: 'algorithm' }) },
            t,
          }))
        }
      }
      const messageNode = (scope) => {
        if (messageScope !== scope) return null
        if (error !== null) return h('div', { style: styles.warningLine, role: 'alert' }, `${t('actionFailed')}: ${error}`)
        if (notice !== null) return h('div', { className: 'cs-detail-message', role: 'status' }, notice)
        return null
      }

      return h('div', { className: 'cs-detail', 'data-engineering-detail': `${kind}:${algorithm.id}` },
        h('button', {
          type: 'button',
          className: 'cs-btn cs-detail-back',
          'data-engineering-detail-back': 'true',
          onClick: onBack,
        }, t('detailBack')),
        h('section', { className: 'cs-detail-card', 'data-engineering-detail-info': 'true' },
          h('div', { className: 'cs-detail-head' },
            h('h2', { className: 'cs-detail-title' },
              title,
              h('span', { className: 'cs-algo-id' }, algorithm.id),
              h('span', { className: `cs-lifecycle-badge cs-lifecycle-${stage}` }, lifecycleLabel(stage, lang)),
              selected ? h('span', { className: 'cs-pill cs-pill-selected' }, `✓ ${t('selectedBadge')}`) : null,
            ),
            tags.length > 0
              ? h('div', { className: 'cs-tags' }, tags.map((tag) => h('span', { key: tag, className: 'cs-tag' }, tag)))
              : null,
          ),
          description !== '' ? h('p', { className: 'cs-detail-desc' }, description) : null,
          h('div', { className: 'cs-detail-meta' }, lifecycleTitle(algorithm, lang)),
          extraLegacy !== '' ? h('div', { className: 'cs-lifecycle-note' }, extraLegacy) : null,
          h('div', { className: 'cs-detail-meta' }, `${t('detailVersion')} v${algorithm.version}`),
        ),
        h('section', { className: 'cs-detail-card', 'data-engineering-algorithm-settings': 'true' },
          h('div', { className: 'cs-detail-section-head' },
            h('h3', { className: 'cs-detail-section-title' }, t('algorithmSettingsTitle')),
            h('p', { className: 'cs-detail-section-hint' }, t('algorithmSettingsHint')),
          ),
          algorithmFields.length > 0
            ? h(React.Fragment, null,
                h('div', { className: 'cs-detail-fields' }, algorithmFields),
                h('div', { className: 'cs-detail-actions' },
                  h('button', {
                    type: 'button',
                    className: 'cs-btn',
                    'data-engineering-algorithm-settings-reset': 'true',
                    disabled: busyKey !== null || overrideCount === 0,
                    onClick: () => {
                      void saveDetail('algorithm:reset', `/context-engineering/api/algorithm-setting?kind=${kind}&id=${encodeURIComponent(algorithm.id)}&reset=true`, {
                        scope: 'algorithm',
                        success: t('algorithmSettingsResetDone'),
                      })
                    },
                  }, t('algorithmSettingsReset')),
                ),
              )
            : h('div', { style: styles.muted }, t('algorithmSettingsNone')),
          messageNode('algorithm'),
        ),
        fields.length > 0
          ? h('section', { className: 'cs-detail-card', 'data-engineering-detail-config': 'true' },
              h('div', { className: 'cs-detail-section-head' },
                h('h3', { className: 'cs-detail-section-title' }, t('detailConfigTitle')),
                h('p', { className: 'cs-detail-section-hint' }, t('detailConfigHint')),
              ),
              h('div', { className: 'cs-detail-fields' }, fields),
              messageNode('global'),
            )
          : null,
      )
    }

    function ProviderDetailView({ t, lang, entry, provider, onBack, post, load }) {
      const [busyKey, setBusyKey] = useState(null)
      const [error, setError] = useState(null)
      const [notice, setNotice] = useState(null)
      const alive = useRef(true)
      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const enabled = entry.enabled === true
      const canToggle = entry.canToggle !== false
      const title = typeof entry.title === 'string' && entry.title !== '' ? entry.title : entry.id
      const description = providerDescription(entry, lang)
      const tags = providerTags(entry, t, lang)
      const failed = enabled && (entry.state === 'failed' || (typeof entry.lastError === 'string' && entry.lastError !== ''))
      const dotClass = 'cs-state-dot' + (failed ? ' cs-state-dot-error' : enabled ? ' cs-state-dot-on' : '')
      const stateText = busyKey !== null ? t('saving') : enabled ? providerStateText(entry.state, t) : t('disabled')
      const runtime = []
      if (entry.hasMcp === true) runtime.push(t('detailMcp'))
      if (typeof entry.skillCount === 'number' && entry.skillCount > 0) runtime.push(`${entry.skillCount} ${t('detailSkills')}`)
      const providerStatus = asRecord(provider) || {}
      const idleMs = typeof providerStatus.idleMs === 'number' && Number.isFinite(providerStatus.idleMs) ? providerStatus.idleMs : 300000
      const bootstrapRows = Array.isArray(providerStatus.bootstrap)
        ? providerStatus.bootstrap.filter((row) => row && typeof row === 'object' && row.providerId === entry.id)
        : []
      const directSpec = entry.direct !== null && typeof entry.direct === 'object' ? entry.direct : null
      const directOverride = entry.directOverride !== null && typeof entry.directOverride === 'object' ? entry.directOverride : {}
      const implementation = typeof entry.implementation === 'string' ? entry.implementation : 'context-mode'
      const implementationOptions = Array.isArray(entry.implementationOptions)
        ? entry.implementationOptions.filter((value) => value === 'context-mode' || value === 'context-moon')
        : []
      const [directRuntime, setDirectRuntime] = useState(directSpec !== null && directOverride.runtime === directSpec.runtime ? directSpec.runtime : 'auto')
      const [directExecutable, setDirectExecutable] = useState(typeof directOverride.executable === 'string' ? directOverride.executable : '')
      const [directEntry, setDirectEntry] = useState(typeof directOverride.entry === 'string' ? directOverride.entry : '')
      const [implementationDraft, setImplementationDraft] = useState(implementation)
      useEffect(() => {
        setDirectRuntime(directSpec !== null && directOverride.runtime === directSpec.runtime ? directSpec.runtime : 'auto')
        setDirectExecutable(typeof directOverride.executable === 'string' ? directOverride.executable : '')
        setDirectEntry(typeof directOverride.entry === 'string' ? directOverride.entry : '')
      }, [entry.id])
      useEffect(() => {
        setImplementationDraft(implementation)
      }, [entry.id, implementation])

      const saveDetail = async (key, path) => {
        if (busyKey !== null) return
        setBusyKey(key)
        setError(null)
        setNotice(null)
        try {
          await post(path)
          await load()
          if (alive.current) setNotice(t('saved'))
        } catch (failure) {
          if (alive.current) setError(errorText(failure))
        } finally {
          if (alive.current) setBusyKey(null)
        }
      }
      const saveDirectRuntime = async () => {
        if (busyKey !== null) return
        setBusyKey('direct-runtime')
        setError(null)
        setNotice(null)
        try {
          const params = new URLSearchParams({
            providerId: entry.id,
            runtime: directRuntime,
            executable: directRuntime === 'auto' ? '' : directExecutable.trim(),
            entry: directRuntime === 'node' ? directEntry.trim() : '',
          })
          await post(`/context-engineering/api/providers/direct?${params.toString()}`)
          await load()
          if (alive.current) setNotice(t('saved'))
        } catch (failure) {
          if (alive.current) setError(errorText(failure))
        } finally {
          if (alive.current) setBusyKey(null)
        }
      }
      const saveImplementation = async () => {
        if (busyKey !== null) return
        setBusyKey('implementation')
        setError(null)
        setNotice(null)
        try {
          const params = new URLSearchParams({ providerId: entry.id, value: implementationDraft })
          await post(`/context-engineering/api/providers/implementation?${params.toString()}`)
          await load()
          if (alive.current) setNotice(t('saved'))
        } catch (failure) {
          if (alive.current) setError(errorText(failure))
        } finally {
          if (alive.current) setBusyKey(null)
        }
      }
      const saveConsentInstall = async (row) => {
        if (busyKey !== null) return
        const key = `bootstrap-consent:${String(row.root)}`
        setBusyKey(key)
        setError(null)
        setNotice(null)
        try {
          const query = `providerId=${encodeURIComponent(String(row.providerId))}&root=${encodeURIComponent(String(row.root))}`
          await post(`/context-engineering/api/providers/bootstrap/consent?${query}&value=true`)
          await post(`/context-engineering/api/providers/bootstrap/install?${query}`)
          await load()
          if (alive.current) setNotice(t('saved'))
        } catch (failure) {
          if (alive.current) setError(errorText(failure))
        } finally {
          if (alive.current) setBusyKey(null)
        }
      }

      return h('div', { className: 'cs-detail', 'data-engineering-detail': `provider:${entry.id}` },
        h('button', {
          type: 'button',
          className: 'cs-btn cs-detail-back',
          'data-engineering-detail-back': 'true',
          onClick: onBack,
        }, t('detailBack')),
        h('section', { className: 'cs-detail-card', 'data-engineering-detail-info': 'true' },
          h('div', { className: 'cs-detail-head' },
            h('h2', { className: 'cs-detail-title' },
              title,
              h('span', { className: 'cs-algo-id' }, entry.id),
            ),
            tags.length > 0
              ? h('div', { className: 'cs-tags', 'data-engineering-provider-tags': entry.id },
                  tags.map((tag) => h('span', {
                    key: tag.label,
                    className: 'cs-tag' + (tag.group ? ' cs-tag-group' : ''),
                    'data-engineering-provider-group': tag.group ? 'true' : undefined,
                  }, tag.label)),
                )
              : null,
          ),
          description !== '' ? h('p', { className: 'cs-detail-desc' }, description) : null,
          h('div', { className: 'cs-detail-status' },
            h('span', { className: dotClass }),
            stateText,
          ),
          !canToggle ? h('div', { className: 'cs-detail-meta' }, t('customProvider')) : null,
          h('div', { className: 'cs-detail-meta' },
            h(DetailMetaRow, { label: t('detailScope'), value: scopeText(entry.scope, t) }),
            h(DetailMetaRow, { label: t('detailVersion'), value: entry.version ? `v${entry.version}` : '—' }),
            h(DetailMetaRow, { label: t('detailRuntime'), value: runtime.length > 0 ? runtime.join(' · ') : '—' }),
            h(DetailMetaRow, { label: t('detailStatus'), value: stateText }),
            entry.lastError ? h(DetailMetaRow, { label: t('detailLastError'), value: entry.lastError }) : null,
          ),
        ),
        h('section', { className: 'cs-detail-card', 'data-engineering-detail-config': 'true' },
          h('div', { className: 'cs-detail-section-head' },
            h('h3', { className: 'cs-detail-section-title' }, t('detailProviderConfigTitle')),
            h('p', { className: 'cs-detail-section-hint' }, t('detailProviderConfigHint')),
          ),
          h('div', { className: 'cs-detail-fields' },
            implementationOptions.length > 0
              ? h('div', {
                  style: { display: 'flex', flexDirection: 'column', gap: '8px', paddingBottom: '8px', borderBottom: '1px solid rgba(127,127,127,.2)' },
                  'data-engineering-context-implementation': 'true',
                },
                  h('div', { style: { fontWeight: 600 } }, t('implementationTitle')),
                  h('div', { style: styles.muted }, t('implementationHint')),
                  h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, t('implementation'),
                    h('select', {
                      style: styles.fieldInput,
                      value: implementationDraft,
                      disabled: busyKey !== null,
                      'aria-label': t('implementation'),
                      'data-engineering-context-implementation-select': 'true',
                      onChange: (event) => setImplementationDraft(event.target.value),
                    },
                      h('option', { value: 'context-mode' }, t('implementationContextMode')),
                      implementationOptions.includes('context-moon')
                        ? h('option', { value: 'context-moon' }, t('implementationContextMoon'))
                        : null,
                    ),
                  ),
                  implementationOptions.includes('context-moon')
                    ? null
                    : h('div', { style: styles.muted }, t('implementationUnavailable')),
                  h('div', null,
                    h('button', {
                      type: 'button',
                      className: 'cs-btn',
                      'data-engineering-context-implementation-save': 'true',
                      disabled: busyKey !== null,
                      onClick: () => { void saveImplementation() },
                    }, busyKey === 'implementation' ? t('saving') : t('implementationSave')),
                  ),
                )
              : null,
            h(NumberSetting, {
              label: t('idleMs'),
              value: idleMs,
              min: 0, max: 86400000, step: 1000, integer: true,
              busy: busyKey === 'config:provider.idleMs',
              disabled: busyKey !== null,
              onSave: (value) => { void saveDetail('config:provider.idleMs', `/context-engineering/api/config?setting=provider.idleMs&value=${encodeURIComponent(value)}`) },
              t,
            }),
            directSpec !== null
              ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: '8px', paddingTop: '8px', borderTop: '1px solid rgba(127,127,127,.2)' }, 'data-engineering-direct-runtime': 'true' },
                  h('div', { style: { fontWeight: 600 } }, t('directRuntimeTitle')),
                  h('div', { style: styles.muted }, t('directRuntimeHint')),
                  h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, t('directRuntime'),
                    h('select', {
                      style: styles.fieldInput,
                      value: directRuntime,
                      disabled: busyKey !== null,
                      'aria-label': t('directRuntime'),
                      onChange: (event) => setDirectRuntime(event.target.value),
                    },
                      h('option', { value: 'auto' }, t('directRuntimeAuto')),
                      h('option', { value: directSpec.runtime }, directSpec.runtime === 'node' ? 'Node' : 'Python'),
                    ),
                  ),
                  directRuntime !== 'auto'
                    ? h(React.Fragment, null,
                        h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, t('directRuntimeExecutable'),
                          h('input', {
                            type: 'text',
                            style: styles.fieldInput,
                            value: directExecutable,
                            disabled: busyKey !== null,
                            'aria-label': t('directRuntimeExecutable'),
                            onChange: (event) => setDirectExecutable(event.target.value),
                          }),
                        ),
                        directRuntime === 'node'
                          ? h('label', { style: { display: 'flex', flexDirection: 'column', gap: '4px' } }, t('directRuntimeEntry'),
                              h('input', {
                                type: 'text',
                                style: styles.fieldInput,
                                value: directEntry,
                                disabled: busyKey !== null,
                                'aria-label': t('directRuntimeEntry'),
                                onChange: (event) => setDirectEntry(event.target.value),
                              }),
                            )
                          : null,
                      )
                    : null,
                  h('div', null,
                    h('button', {
                      type: 'button',
                      className: 'cs-btn',
                      'data-engineering-direct-save': 'true',
                      disabled: busyKey !== null || (directRuntime !== 'auto' && directExecutable.trim() === ''),
                      onClick: () => { void saveDirectRuntime() },
                    }, busyKey === 'direct-runtime' ? t('saving') : t('directRuntimeSave')),
                  ),
                )
              : null,
          ),
          error !== null
            ? h('div', { style: styles.warningLine, role: 'alert' }, `${t('actionFailed')}: ${error}`)
            : notice !== null
              ? h('div', { className: 'cs-detail-message', role: 'status' }, notice)
              : null,
        ),
        bootstrapRows.length > 0
          ? h('section', { className: 'cs-detail-card', 'data-engineering-bootstrap': 'true' },
              h('div', { className: 'cs-detail-section-head' },
                h('h3', { className: 'cs-detail-section-title' }, t('bootstrapTitle')),
              ),
              ...bootstrapRows.map((row, index) => h('div', {
                key: `${String(row.providerId)}-${String(row.root)}-${index}`,
                'data-engineering-bootstrap-row': String(row.state),
                style: { display: 'flex', flexDirection: 'column', gap: '4px', padding: '8px 0', borderTop: index === 0 ? 'none' : '1px solid rgba(127,127,127,.2)' },
              },
                h('div', { style: { fontWeight: 600 } }, `${String(row.state)} · ${String(row.step ?? '')}`),
                h('div', { style: styles.muted }, `${t('bootstrapRoot')}: ${String(row.root ?? '')}`),
                row.message ? h('div', { style: styles.warningLine }, String(row.message)) : null,
                row.command ? h('div', { style: { ...styles.muted, wordBreak: 'break-all' } }, `${t('bootstrapCommand')}: ${String(row.command)}`) : null,
                row.log ? h('details', null,
                  h('summary', null, t('bootstrapLog')),
                  h('pre', { style: { whiteSpace: 'pre-wrap', maxHeight: '200px', overflow: 'auto', fontSize: '12px' } }, String(row.log)),
                ) : null,
                String(row.state) === 'needs-install' && row.install
                  ? h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                      h('button', {
                        type: 'button',
                        className: 'cs-btn',
                        'data-engineering-bootstrap-install': 'true',
                        disabled: busyKey !== null,
                        onClick: () => {
                          void saveDetail(`bootstrap-install:${String(row.root)}`, `/context-engineering/api/providers/bootstrap/install?providerId=${encodeURIComponent(String(row.providerId))}&root=${encodeURIComponent(String(row.root))}`)
                        },
                      }, busyKey === `bootstrap-install:${String(row.root)}` ? t('saving') : t('bootstrapInstall')),
                      h('button', {
                        type: 'button',
                        className: 'cs-btn',
                        'data-engineering-bootstrap-consent': 'true',
                        disabled: busyKey !== null,
                        onClick: () => { void saveConsentInstall(row) },
                      }, busyKey === `bootstrap-consent:${String(row.root)}` ? t('saving') : t('bootstrapAlwaysInstall')),
                    )
                  : null,
                ['failed', 'needs-install', 'skipped'].includes(String(row.state))
                  ? h('div', null, h('button', {
                      type: 'button',
                      className: 'cs-btn',
                      'data-engineering-bootstrap-retry': 'true',
                      disabled: busyKey !== null,
                      onClick: () => {
                        void saveDetail(`bootstrap:${String(row.root)}`, `/context-engineering/api/providers/bootstrap/retry?providerId=${encodeURIComponent(String(row.providerId))}&root=${encodeURIComponent(String(row.root))}`)
                      },
                    }, busyKey === `bootstrap:${String(row.root)}` ? t('saving') : t('bootstrapRetry')))
                  : null,
                String(row.state) === 'running'
                  ? h('div', null, h('button', {
                      type: 'button',
                      className: 'cs-btn',
                      'data-engineering-bootstrap-cancel': 'true',
                      disabled: busyKey !== null,
                      onClick: () => {
                        void saveDetail(`bootstrap-cancel:${String(row.root)}`, `/context-engineering/api/providers/bootstrap/cancel?providerId=${encodeURIComponent(String(row.providerId))}&root=${encodeURIComponent(String(row.root))}`)
                      },
                    }, busyKey === `bootstrap-cancel:${String(row.root)}` ? t('saving') : t('bootstrapCancel')))
                  : null,
              )),
            )
          : null,
      )
    }

    function useActiveLanguage(locale) {
      const snapshot = React.useSyncExternalStore(
        (callback) => locale.subscribe(callback),
        () => locale.getSnapshot(),
        () => locale.getSnapshot(),
      )
      return String(snapshot && snapshot.active || 'en').toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }

    function ContextEngineeringPanel({ t, locale }) {
      const { data, error, loading, at, load } = useOverviewData()
      const lang = useActiveLanguage(locale)
      const [draft, setDraft] = useState(null)
      const [selectionBusy, setSelectionBusy] = useState(false)
      const [selectionError, setSelectionError] = useState(null)
      const [selectionNotice, setSelectionNotice] = useState(null)
      const [providerBusy, setProviderBusy] = useState(null)
      const [providerError, setProviderError] = useState(null)
      const [providerNotice, setProviderNotice] = useState(null)
      const [detail, setDetail] = useState(null)
      const alive = useRef(true)

      useEffect(() => {
        alive.current = true
        return () => { alive.current = false }
      }, [])

      const post = useCallback(async (path) => {
        const response = await fetch(path, {
          method: 'POST',
          credentials: 'same-origin',
          headers: { accept: 'application/json' },
        })
        let payload = null
        try {
          payload = await response.json()
        } catch {
          /* non-JSON error body */
        }
        if (!response.ok) {
          const detail = payload && payload.error && typeof payload.error.message === 'string'
            ? payload.error.message
            : `HTTP ${response.status}`
          throw new Error(detail)
        }
        return payload
      }, [])

      if (data === null && error !== null) {
        return h('div', { className: 'cs-ui-root', style: styles.root },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', className: 'cs-btn', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { className: 'cs-ui-root', style: styles.root }, h('div', { style: styles.muted }, t('loading')))
      }

      const algorithms = algorithmSelectionOf(data)
      const baseline = algorithms.selection
      const effective = draft !== null ? draft : baseline
      const details = asRecord(data.details) || {}
      const provider = asRecord(details.provider)
      const providerCatalog = provider && Array.isArray(provider.catalog)
        ? provider.catalog.map(asRecord).filter((entry) => entry !== null && typeof entry.id === 'string')
        : []
      const controlsBusy = selectionBusy || providerBusy !== null
      const detailAlgorithm = detail !== null && detail.kind !== 'provider'
        ? (detail.kind === 'compression'
            ? algorithms.compressionAlgorithms
            : detail.kind === 'recaller' ? algorithms.recallers : algorithms.extractors).find((algorithm) => algorithm.id === detail.id) || null
        : null
      const detailProvider = detail !== null && detail.kind === 'provider'
        ? providerCatalog.find((entry) => entry.id === detail.id) || null
        : null
      const detailOpen = detailAlgorithm !== null || detailProvider !== null
      const openDetail = (kind, id) => {
        if (controlsBusy) return
        setDetail({ kind, id })
        setSelectionNotice(null)
        setSelectionError(null)
        setProviderNotice(null)
        setProviderError(null)
      }
      const closeDetail = () => { setDetail(null) }

      const select = (kind, id) => {
        if (controlsBusy || effective[kind] === id) return
        const setting = kind === 'compression'
          ? 'compression.algorithmId'
          : kind === 'recaller' ? 'memory.recallerId' : 'memory.extractorId'
        const list = kind === 'compression'
          ? algorithms.compressionAlgorithms
          : kind === 'recaller' ? algorithms.recallers : algorithms.extractors
        const picked = list.find((algorithm) => algorithm.id === id)
        const target = { ...effective, [kind]: id }
        setSelectionBusy(true)
        setSelectionNotice(null)
        setSelectionError(null)
        setDraft(target)
        void (async () => {
          try {
            await post(`/context-engineering/api/config?setting=${setting}&value=${encodeURIComponent(id)}`)
            await load()
            if (alive.current) {
              setDraft(null)
              setSelectionNotice(`${t('saved')} · ${algorithmTitle(picked, lang)}`)
            }
          } catch (failure) {
            if (alive.current) {
              setDraft(null)
              setSelectionError(errorText(failure))
            }
          } finally {
            if (alive.current) setSelectionBusy(false)
          }
        })()
      }

      const restoreDefaults = async () => {
        if (controlsBusy) return
        const defaultId = (list) => {
          const picked = defaultAlgorithm(list)
          return picked ? picked.id : ''
        }
        const defaults = {
          compression: defaultId(algorithms.compressionAlgorithms),
          recaller: defaultId(algorithms.recallers),
          extractor: defaultId(algorithms.extractors),
        }
        setSelectionBusy(true)
        setSelectionNotice(null)
        setSelectionError(null)
        try {
          if (algorithms.raw.compression !== '' && algorithms.raw.compression !== defaults.compression) {
            await post(`/context-engineering/api/config?setting=compression.algorithmId&value=${encodeURIComponent(defaults.compression)}`)
          }
          if (algorithms.raw.recaller !== '') {
            await post('/context-engineering/api/config?setting=memory.recallerId&value=')
          }
          if (algorithms.raw.extractor !== '') {
            await post('/context-engineering/api/config?setting=memory.extractorId&value=')
          }
          await load()
          if (alive.current) {
            setDraft(defaults)
            setSelectionNotice(t('selectionRestored'))
          }
        } catch (failure) {
          if (alive.current) setSelectionError(errorText(failure))
        } finally {
          if (alive.current) setSelectionBusy(false)
        }
      }

      const toggleProvider = async (entry, enabled) => {
        if (controlsBusy) return
        setProviderBusy(entry.id)
        setSelectionNotice(null)
        setProviderNotice(null)
        setProviderError(null)
        try {
          await post(`/context-engineering/api/providers/toggle?id=${encodeURIComponent(entry.id)}&enabled=${enabled}`)
          await load()
          if (alive.current) {
            setProviderNotice(`${t('saved')} · ${entry.title || entry.id}: ${enabled ? t('enabled') : t('disabled')}`)
          }
        } catch (failure) {
          if (alive.current) setProviderError(errorText(failure))
        } finally {
          if (alive.current) setProviderBusy(null)
        }
      }

      const header = h(SurfaceHeader, {
        t,
        title: t('title'),
        subtitle: detailOpen ? t('detailSubtitle') : t('selectionSubtitle'),
        version: data.version,
        at,
        loading,
        onRefresh: load,
        actions: [
          h('button', {
            key: 'restore-defaults',
            type: 'button',
            className: 'cs-btn',
            style: styles.button,
            'data-engineering-restore-defaults': 'true',
            disabled: controlsBusy || loading,
            onClick: () => { void restoreDefaults() },
          }, t('restoreDefaults')),
        ],
      })
      const compressionDefault = algorithmTitle(defaultAlgorithm(algorithms.compressionAlgorithms), lang)
      const recallDefault = algorithmTitle(defaultAlgorithm(algorithms.recallers), lang)
      const extractDefault = algorithmTitle(defaultAlgorithm(algorithms.extractors), lang)
      const defaultFooter = lang === 'zh'
        ? `默认 = 压缩 ${compressionDefault} / 记忆 ${recallDefault} / 提取 ${extractDefault} · 切换即自动保存，对应能力会重新加载。`
        : `Defaults = compression ${compressionDefault} / memory ${recallDefault} / extraction ${extractDefault} · changes auto-save and reload the capability.`

      if (detailOpen) {
        return h('div', {
          className: 'cs-ui-root cs-scroll-surface',
          'data-engineering-selection': 'true',
          'data-engineering-detail-mode': 'true',
        },
          h('div', { className: 'cs-page', style: styles.root },
            header,
            error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
            detailProvider !== null
              ? h(ProviderDetailView, {
                  t,
                  lang,
                  entry: detailProvider,
                  provider,
                  onBack: closeDetail,
                  post,
                  load,
                })
              : h(AlgorithmDetailView, {
                  t,
                  lang,
                  kind: detail.kind,
                  algorithm: detailAlgorithm,
                  selected: effective[detail.kind] === detailAlgorithm.id,
                  data,
                  onBack: closeDetail,
                  post,
                  load,
                }),
          ),
        )
      }

      return h('div', { className: 'cs-ui-root cs-scroll-surface', 'data-engineering-selection': 'true' },
        h('div', { className: 'cs-page', style: styles.root },
          header,
          selectionError !== null
            ? h('div', { style: styles.warningLine, role: 'alert' }, `${t('actionFailed')}: ${selectionError}`)
            : selectionBusy
              ? h('div', { style: styles.muted, role: 'status' }, t('saving'))
              : selectionNotice !== null
                ? h('div', { role: 'status', style: styles.noticeText }, selectionNotice)
                : null,
          error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,

          h(AlgorithmSection, {
            t,
            lang,
            busy: controlsBusy,
            title: t('algorithmsCompression'),
            hint: t('compressionHint'),
            name: 'context-engineering-compression',
            algorithms: algorithms.compressionAlgorithms,
            value: effective.compression,
            onSelect: (id) => select('compression', id),
            onOpen: (id) => openDetail('compression', id),
          }),
          h('div', { className: 'cs-group-head' },
            h('h2', { className: 'cs-group-title' }, t('memory')),
          ),
          h(AlgorithmSection, {
            t,
            lang,
            busy: controlsBusy,
            title: t('algorithmsRecall'),
            hint: t('recallHint'),
            name: 'context-engineering-recaller',
            algorithms: algorithms.recallers,
            value: effective.recaller,
            onSelect: (id) => select('recaller', id),
            onOpen: (id) => openDetail('recaller', id),
          }),
          h(AlgorithmSection, {
            t,
            lang,
            busy: controlsBusy,
            title: t('algorithmsExtract'),
            hint: t('extractHint'),
            name: 'context-engineering-extractor',
            algorithms: algorithms.extractors,
            value: effective.extractor,
            onSelect: (id) => select('extractor', id),
            onOpen: (id) => openDetail('extractor', id),
          }),
          h('div', { className: 'cs-foot', 'data-engineering-defaults': 'true' }, defaultFooter),

          h('section', { style: { ...styles.card, ...styles.sectionBlock }, 'data-engineering-tools': 'true' },
            h('div', { className: 'cs-section-head' },
              h('h2', { className: 'cs-section-title' }, t('tools')),
              h('span', { className: 'cs-section-hint' }, t('toolsHint')),
            ),
            providerNotice !== null ? h('div', { className: 'cs-notice', role: 'status' }, providerNotice) : null,
            providerError !== null ? h('div', { className: 'cs-action-msg is-error', role: 'alert' }, `${t('actionFailed')}: ${providerError}`) : null,
            provider === null
              ? h('div', { style: styles.muted }, t('toolsUnavailable'))
              : providerCatalog.length === 0
                ? h('div', { style: styles.muted }, t('noTools'))
                : h('div', { className: 'cs-cards', 'data-engineering-provider-grid': 'true' }, providerCatalog.map((entry) => h(ProviderChoice, {
                    key: entry.id,
                    entry,
                    busy: providerBusy === entry.id,
                    disabled: controlsBusy,
                    onToggle: (target, enabled) => { void toggleProvider(target, enabled) },
                    onOpen: (target) => openDetail('provider', target.id),
                    t,
                    lang,
                  }))),
          ),

          h('div', { className: 'cs-foot' }, t('selectionFoot')),
        ),
      )
    }

    function ContextTabView({ t, sessionId }) {
      const { data, error, loading, at, load } = useSessionData(sessionId)
      const [copyState, setCopyState] = useState(null)
      const [selected, setSelected] = useState(null)
      useEffect(() => {
        setSelected(null)
      }, [sessionId])
      if (data === null && error !== null) {
        return h('div', { className: 'cs-ui-root', style: styles.viewRoot },
          h('div', { style: styles.warningLine }, `${t('loadError')}: ${error}`),
          h('button', { type: 'button', style: styles.button, onClick: () => { void load() } }, t('retry')),
        )
      }
      if (data === null) {
        return h('div', { className: 'cs-ui-root', style: styles.viewRoot }, h('div', { style: styles.muted }, t('loading')))
      }
      const copy = async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify({ sessionId, data }, null, 2))
          setCopyState('copied')
        } catch {
          setCopyState('failed')
        }
      }
      const models = buildSessionModels(data, t)
      const selectedModel = selected !== null ? models.find((model) => model.id === selected) : null
      const header = h(SurfaceHeader, {
        t,
        title: t('tabLabel'),
        subtitle: sessionId,
        at,
        loading,
        onRefresh: load,
        actions: [
          h('button', { key: 'copy', type: 'button', style: styles.button, onClick: () => { void copy() } },
            copyState === 'copied' ? t('copied') : copyState === 'failed' ? t('copyFailed') : t('copyDiagnostics'),
          ),
        ],
      })
      return h('div', { className: 'cs-ui-root', style: styles.viewRoot },
        header,
        error !== null ? h(ErrorBanner, { error, t, onRetry: () => { void load() } }) : null,
        selectedModel
          ? h(CapabilityDetail, {
              model: selectedModel,
              t,
              onBack: () => setSelected(null),
              detailHref: selected !== null
                ? `/context-engineering/detail?view=session&sessionId=${encodeURIComponent(sessionId)}&capability=${encodeURIComponent(selected)}`
                : undefined,
            })
          : h('div', { style: styles.cardGrid },
              models.map((model) => h(ContextCard, { key: model.id, model, t, onOpen: () => setSelected(model.id) })),
            ),
      )
    }

    function apply(ctx) {
      const locale = ctx.locale
      const t = ctx.locale.bind(NS)
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'context-engineering: dictionaries')
      ctx.slots.inject('settings.section', () => ctx.slots.register({
        name: 'settings.section',
        id: 'context-engineering',
        order: 40,
        label: () => t('title'),
        locale: NS,
      }, EngineeringSettings))
      ctx.slots.inject('settings.section.icon', () => ctx.slots.register({
        name: 'settings.section.icon',
        id: 'context-engineering',
        order: 40,
        label: () => t('title'),
        locale: NS,
      }, EngineeringPanelIcon))
      ctx.slots.inject('main', () => ctx.slots.register({
        name: 'main',
        key: 'context-engineering',
        locale: NS,
        inject: () => ({ t, locale }),
      }, ContextEngineeringPanel))
      ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
        name: 'sidebar.panellist',
        id: 'context-engineering',
        order: 80,
        label: () => t('title'),
        locale: NS,
      }, EngineeringPanelIcon))
      ctx.slots.inject('conversation.view', () => ctx.slots.register({
        name: 'conversation.view',
        id: 'context-engineering',
        order: 20,
        label: () => t('tabLabel'),
        locale: NS,
        inject: (sessionId) => ({ sessionId, t }),
      }, ContextTabView))
    }

    exports.apply = apply
    exports.inject = inject
    return module.exports
  },
})
