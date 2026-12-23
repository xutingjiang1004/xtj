# XTJ

当前版本：`v0.96.0`

> **关于付费业务**：本站全面免费，不再收费。支付宝支付、VIP 订单、Pro 会员激活等相关业务代码已移除（`alipay-sdk` 依赖、`alipay_private_key.pem` 私钥文件均已删除）。

> **关于仓库历史（2026-08-10 维护）**：历史中曾误提交 `node_modules`，`.git` 一度达 408MB。已用 git-filter-repo 剔除所有 >10MB 大文件，`.git` 瘦身至 43MB，2121 个提交时间线完整保留。清理前完整历史保存在 `backup/pre-cleanup-20260810` 分支；main 提交 hash 已全部改变（内容不变），本地与远端已分叉，暂未强推远端。详见 `CHANGELOG.md` v0.93.1。

> **关于回退（2026-09-02）**：main 已硬回退至 `fba7a3f`（2026-09-02）。因引入「思考胶囊（Liquid Orb）」的 `e1e95dd` 与后续修复提交 `fedec10`（思考胶囊显示时机 + Code 读取文件修复）与当前使用无法配套，已执行硬回退并 force push，从 main 移除这两个提交。如需找回被移除内容，提交对象仍保留在本地仓库，可执行 `git show e1e95dd` / `git show fedec10` 查看。



## 核心功能

### 🐱 小猫 AI 评论助手
- 评论区 `@小猫` 触发 AI 自动回复，流式输出，支持失败重试与状态轮询。
- 前端：前台活跃计时（名义超时不再空转）、进行中气泡防重绘冲掉、切回页面立即重连、Realtime 订阅去重。
- 后端：统一回复查询并对历史重复数据容错、服务端失败返还配额、主触发前校验封禁、Worker 按空闲补满、全/半角 @ 正则统一。
- 数据层：部分唯一索引防重复、孤儿回复清理、咨询锁哈希升级防碰撞（见 `supabase/migrations/052_cat_ai_hardening.sql`）。

### 🤖 第三方自定义模型
- 可接入任意 OpenAI 兼容服务，配置服务商、显示名、API Key、模型名、接口地址；API Key 经 AES-256-GCM 加密存储。
- **配置写入用户账号**，换设备 / 刷新页面不丢失：后端采用“先立后破 + 多行快照合并”，根除旧版“先全删再插”失败即清空的问题。
- 全字段可编辑（旧版仅能删除）、内置模型候选下拉、启动即从账号同步，并统一驼峰 / 下划线字段避免跨端丢失。

### 🧠 思考档位
- 固定五档：关闭 / 轻度 / 中度 / 深度 / 极致，由网站预设，不再被后端“系统默认”覆盖。
- 极致（max）只向厂商传递原生 reasoning effort，**不再被强制拐入“深入研究 / deep-stream”**；思考 Max 只负责最大上下文、更多搜索与工具协作。

### 💻 Code 云端代码工作区（`js/code-workbench.js`）
- 在线连接 GitHub 仓库：文件树浏览、查看 / 新建 / 删除 / 编辑文件、分支切换、修改历史。
- AI 读码改 Bug：一键**批量读取整库代码**、单文件或**多文件同时修改**、多文件一次性提交。
- 提交通道：小文件走 Contents API；超过约 1MB 自动改走 Git Database（blobs → tree → commit），避免大文件无法提交；支持直接提交或创建 Pull Request。
- 分支直接合并，合并前用 compare 接口预检领先 / 落后 / 分叉与变更文件数。
- 安全：服务端为白名单 GitHub 代理，`DELETE` 仅限 contents 删文件、`PATCH` 仅限 git/refs 更新引用，封堵删库 / 删分支等越权调用；Token 默认仅存浏览器本地，可选“仅本次会话保留”。

## 项目结构

- `index.html`
  前台主站入口。
- `admin.html`
  后台管理入口。
- `js/core.js`
  前台主逻辑，包括帖子、聊天、主题切换、站内更新日志、照片墙懒加载入口等。
- `js/photo-wall/`
  照片墙模块，当前活跃链路主要包括：
  - `data.min.js`
  - `render.min.js`
  - `preview.min.js`
  - `preview-hotfix.js`
  - `photo-wall.min.js`
- `js/ai-agent.js`
  AI 聊天助手前端：内置 / 自定义模型、思考档位、第三方模型账号同步与编辑。
- `js/code-workbench.js`
  Code 云端代码工作区前端：GitHub 文件浏览 / 编辑 / 提交、整库读取、AI 改码、分支合并（构建产物为 `js/code-workbench.min.js`）。
- `js/core-parts/`
  `core.js` 的分片源码（IIFE 片段，不能单独运行），由 `scripts/assemble-core.js` 拼接为 `js/core.js`，再经 `scripts/build.js` 压缩为 `core.min.js`。
- `js/admin/admin.js`
  后台管理前端逻辑。
- `render-api/server.js`
  后端 API 与 Render 部署入口。
- `render.yaml`
  Render Web Service 部署配置。
- `scripts/build.js`
  前端压缩构建脚本。
- `CHANGELOG.md`
  仓库版本更新日志。
- `supabase/migrations/`
  数据库迁移文件（幂等，可重复执行），代码部署后需手动在 Supabase 执行，见下方“部署后注意事项”。
- `tests/`
  单元 / 契约 / 回归测试，`npm test` 运行。
- `miniprogram/`
  微信小程序端（内嵌网页方案），见 [miniprogram/README.md](miniprogram/README.md)。
- `ios/`
  原生 iPhone / iPad App 壳（WKWebView 打开现有网站），见 [ios/README.md](ios/README.md)。
- `project.config.json`
  微信开发者工具项目配置（`miniprogramRoot` 指向 `miniprogram/`）。

## OpenRouter MiniMax M3.1 Flash 免费模型（2026-10-19）

接入现有小猫 AI，不改变默认 DeepSeek。站长在 Render 的 XTJ 服务 Environment 中设置 `OPENROUTER_API_KEY`，保存后重新部署；本机可通过进程环境注入同名变量。不要写进 HTML、公开 JS、仓库、公开配置或日志。本次无需数据库迁移，原有 Supabase 账号／聊天存储仍须正常可用。

- 登录现有站长账号 `xxz` → 小猫 AI → 输入框旁「＋」→ 模型 →「添加自定义模型」→ 选择「OpenRouter · 站长专用」→「保存并使用」。已配置时也能直接从模型列表选择「MiniMax M3.1 Flash 免费版」。深入研究在原有模型下拉菜单另行选择；两处不会自动改动默认档位。
- 只允许 `minimax/minimax-m3.1-flash:free` 与 `https://openrouter.ai/api/v1/chat/completions`。模型、地址锁定；前端只发送模型引用，Key 不返回浏览器，不进入 localStorage、待同步快照、账号配置、聊天记录或断点。权限依据服务端认证账号，其他账号与匿名请求不能使用该环境变量。
- 每次请求固定 `provider.allow_fallbacks=false`、`provider.require_parameters=true`，输入／输出／请求／图片最高价格均为 0，显式禁用 web、file-parser、response-healing、fusion、pareto-router 插件（仅传空数组不能覆盖账号默认插件），不使用付费后备模型。此模式搜索只走既有 Bing / SearXNG 免费路径，网页正文使用安全读取器；不消耗已配置的 DeepSeek Search、Tavily 等付费搜索 Key；原失败步骤的工具重试也保留此限制。搜索不可用时如实报告。
- 复用多轮上下文、SSE、取消、历史、现有模型工具及研究编排。文件使用受限解析器提取文本；普通对话和图片研究保留原生图片输入，服务商拒绝工具或图片时明确报错，不去掉附件冒充读图成功。免费模型仍有频率／每日请求限制，研究会发出多次免费请求。
- 模型官网声明支持图片与工具调用；这不是本站实测结论。可在原表单手动「检测模型能力」，最多发出 5 个真实短请求，占免费请求次数，分别验证对话、工具、图片、思考与流式，不把 HTTP 200 当作支持。自动回归均使用 Mock，不向模型发送生产内容。当前执行环境无法直连 OpenRouter，真实厂商能力与实体 iPhone/iPad 尚未验收。
- 401 检查后端 Key，403 检查账户权限／隐私设置，402 检查账户余额或预算（负余额也可能限制免费模型），429 等待免费额度或频率恢复，404／503 表示免费模型或零价格路由暂不可用。不会自动改用收费版。限额以 OpenRouter 账号当前规则为准，换 Key 不会重置账号限额。
- 停止会取消本站连接并保留中断历史。OpenRouter 文档当前将 MiniMax 列为不支持服务端取消生成的供应商，不能保证远端生成立即停止或退还已发送的免费请求次数。OpenRouter 账号若对付费插件启用了「Prevent overrides」，请求无法关闭该插件，须在其账号设置关闭强制插件；本站无法越过供应商账号政策。零价格限制仅保护此接入的推理与路由；Render／Supabase 原有托管、存储和其他手动选择的模型费用仍按各自配置计费。

个人第三方模型也已使用后端加密保存与 `model_uid` 引用：模型目录、聊天请求与浏览器持久化缓存均不包含已保存的 Key。升级后清理旧本机明文；未同步的 Key 只在当前页面内存暂留，保存失败时请在刷新前重试。旧设备未同步配置需要重新输入 Key；服务器模型和永久删除记录保持权威，不反向导入陈旧配置。编辑时 Key 留空保持原密钥，更换服务商／地址必须重新输入。

## 小猫 AI 六项优化（2026-10-21）

- 附件通过现有认证代理注册临时引用，后续对话复用原字节和提取结果。引用绑定账号与会话，最多缓存 64MiB，20 分钟失效；每轮仍有 10 份／54MiB 限额。进程重启或过期时重新提交本页持有的文件，刷新后缺少原文件时需重新选择。没有把附件变成公开链接，也不改变原图。
- 对话中的 AI 可用 `search_document` 和 `read_document_section` 查找／继续读取已提供文件。每文件最多检索已提取的 200000 字符，Office 提取仍有原有限额；引用 `F1:P12` 表示真实提取段落，不能当作 PDF 页码或全文阅读证明。
- 普通对话的 `generate_pdf` 复用研究导出器生成带中文字体的真实 PDF，不再要求用户用 HTML 打印转换。
- 历史会话展开“搜索与收藏”，可按内容／自定义标题、模型、日期、普通／研究类型筛选并查看确切消息原文。重命名保存到账号并检查设备冲突；收藏最多 200 条，可导出所选会话或收藏的 Markdown 文字（8MiB 上限），不批量下载原附件。删除会话会一并清理对应标题和收藏。
- 输入框“＋ → 网页搜索”在自动、必须检索、仅当前资料之间切换；单次任务可另设检索动作和耗时上限，从下一次发送生效。仅资料模式仍会把当前输入发送给用户选择的模型，但禁止工具读取外部网页、实时信息和其他站内记录。检索动作、服务商请求次数和实际费用并不相同；限额与停止不能保证供应商立即停止计费。
- 默认模型、OpenRouter 零价格限制、研究与普通对话历史、模型能力手动检测均保留；没有新增手动工具台或付费模型回退。

官方参考：[免费模型](https://openrouter.ai/minimax/minimax-m3.1-flash%3Afree)、[路由与价格限制](https://openrouter.ai/docs/guides/routing/provider-selection)、[流式与取消](https://openrouter.ai/docs/api_reference/streaming)、[账号限制](https://openrouter.ai/docs/api_reference/limits)。

## DeepSeek 网页工具与估算费用（2026-10-19）

内置 Flash 显示为 `DeepSeek-V4.1-Flash-1017`，实际请求 ID 仍为官方 `deepseek-flash`。新版本全名和历史别名会归一化。普通对话、深入研究继续由模型调用 `search_web` / `read_web_page`，不增加手动工具台。

- 配置 `DEEPSEEK_API_KEY` 后，网页搜索优先使用官方 Search，失败时沿现有供应商链降级；网页读取优先使用 Fetch，失败或无法取得付费工具额度时回退既有安全读取器。可用 `DEEPSEEK_WEB_API_KEY` 单独配置网页工具凭据，`DEEPSEEK_WEB_ENABLED=false` 可关闭官方网页接口。
- 用户自定义 DeepSeek 只有在其已验证的接口是 `https://api.deepseek.com` 时，网页工具才使用该用户的 Key，费用由该 Key 承担；其他自定义接口使用已配置的平台搜索能力。Key 不进入前端结果、缓存键明文或日志。
- Search 与 Fetch 都先通过现有原子业务搜索额度；供应商费用独立记录为 `usage.web_usage`。业务额度不是厂商账单，缓存命中不会再次计厂商调用费用。官方 REST 成功且非空请求按每次 ¥0.005 估算；中断后无法确定服务商是否完成的调用标为费用待确认。Harness / Claude Code / Codex 的免费期不用于推定本站 REST 免费。
- 每个服务进程对 Search、Fetch 分别限制 5 次/秒、最多 5 个在途、50 个排队请求。取消会清除排队项并中止在途连接；不自动重试付费请求。目标域名的额外限制由厂商执行，429 会走已有回退。多实例共享同一厂商账号时还需在网关统一限速，当前进程限流不宣称跨实例精确协调。
- 每轮官方网页请求默认最多 40 次、保守费用预算 ¥0.20（失败与结果未知的尝试也占预算）；可用 `DEEPSEEK_WEB_MAX_REQUESTS_PER_TURN`（1–200）及 `DEEPSEEK_WEB_MAX_COST_CNY` 调整。所有排队、正文读取均受取消和超时控制，Markdown 最多提供 24,000 字符；URL 沿用公网 DNS、协议和凭据检查。
- 模型费用按 Flash / Pro、缓存命中、北京时间工作日高峰（9–12、14–18）估算，保存价格版本和所用费率；2026 节假日按国办发明电〔2025〕7号，未来年份日历未确认会写入元数据。可用逗号分隔的 `DEEPSEEK_OFF_PEAK_DATES` 补充空闲日期。历史已存费用不会重算。
- 费率可显式覆盖：`DEEPSEEK_FLASH_INPUT_PRICE_PER_1M` / `CACHE_HIT_PRICE_PER_1M` / `OUTPUT_PRICE_PER_1M`（后三段都带 `DEEPSEEK_FLASH_` 前缀），Pro 对应 `DEEPSEEK_PRO_`；旧的全局 `DEEPSEEK_INPUT_PRICE_PER_1M` 等显式配置继续生效，零值有效。官方默认使用 CNY，也支持 `DEEPSEEK_CURRENCY=USD` 的官方美元表；其他币种需完整配置三类费率。模型与网页费用分开显示，均以服务商账单为准。

官方参考：[模型与价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)、[Search / Fetch](https://api-docs.deepseek.com/zh-cn/guides/search/)。

## 启动与构建

根目录可用脚本：

```bash
npm install
npm run build
npm start
```

说明：

- `npm start`
  直接启动 `render-api/server.js`
- `npm run build`
  执行 `scripts/build.js`，用于压缩 CSS / JS

`render-api/package.json` 还保留了后端单独启动脚本：

```bash
cd render-api
npm install
npm start
```

## Render 部署

当前 Render 部署入口由 [render.yaml](render.yaml) 定义：

- 服务类型：`web`
- 运行时：`node`
- 构建命令：`npm install`
- 启动命令：`node render-api/server.js`

这意味着 Render 线上实际走的是：

- 前端静态资源：仓库根目录
- 后端入口：`render-api/server.js`

### 部署（Render + Supabase）

生产环境**只用 Render（应用）+ Supabase（数据库）**：

- 前端静态资源：仓库根目录
- 后端入口：`render-api/server.js`
- Render 配置：`render.yaml`；推送到 `main` 后 Render 自动重新部署
- 数据库迁移：`supabase/migrations/` 下的文件（幂等）需在 Supabase SQL Editor 手动执行

> **Vercel 已弃用（2026-09-22）**：`vercel.json` 已删除，`xtj.vercel.app` 也已无任何部署（实测 404）。
> 早期那套「Vercel 反代到 Render」的链路不再使用 —— 这一点对 IP 属地很关键：
> 反代会让 `X-Forwarded-For` 多一跳，属地可能被解析成中间节点机房位置。

> 部署生效有 1–5 分钟构建延迟，页面未更新时先强刷（`Ctrl/Cmd + Shift + R`）排除本地缓存，再到部署平台查看构建状态；构建产物带内容指纹（`?v=hash`），`npm run build` 会自动刷新。

### 免费服务保活

`.github/workflows/render-keepalive.yml` 在默认分支上北京时间每天 06:00 至次日 02:00，每 10 分钟请求一次 `https://xtj.onrender.com/health`（保活时段内每小时第 3、13、23、33、43、53 分钟），也可在 GitHub Actions 的 **Render Keep Alive → Run workflow** 手动运行。无需额外账号或密钥，失败或仍在唤醒时最多尝试 3 次；不请求首页，不新增网站访问统计。

Render 免费服务连续 15 分钟无请求就会休眠，定时访问可减少因此产生的冷启动。GitHub 定时任务可能延迟或漏跑，公开仓库连续 60 天无活动会自动停用定时工作流，因此这个免费方案不保证永不休眠；需要时到 Actions 重新启用。Render 每个工作区每月共用 750 个免费实例小时，每天安排主站保活 20 小时，31 天约 620 小时，另留约 130 小时给唤醒尾段和其他服务。其余时段仍能正常访问，但可能需要唤醒。保活只针对主站，不同时保活 `xtj-ov3u`；其他免费服务的运行时间仍会占用同一额度。

暂停保活：在 GitHub Actions 中选择 **Render Keep Alive → Disable workflow**。限制说明见 [Render 免费实例文档](https://render.com/docs/free) 与 [GitHub 定时任务文档](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)。

## 最近重点更新

### v0.94 - 2026-09-01 小猫AI全量加固 + 第三方模型账号同步/可编辑 + 思考档回归原生 + Code工作区增强
**小猫 AI 评论助手（18 项问题全量修复）**
- 前端 F1–F7：轮询改为“前台活跃计时”（保留后台挂起不耗超时的设计，修复名义 90s 实际空转）、进行中气泡防全量重绘冲掉、页面切回立即轮询、not_triggered 窗口加固、异常分支补清定时器、Realtime 订阅去重、AI 行补 post_id 清理。
- 后端 B1–B9：统一 `fetchCatReplyByParent` 查询（全字段、过滤 user_name、多行容错，不再用 maybeSingle 被重复数据卡死）、反泄露正则不再误杀、blocked 不再静默、服务端失败返还配额、completed 补用户过滤、主触发补封禁校验、限流插入处理 23505、Worker 每轮按空闲补满、全/半角提及与清洗正则统一。
- 数据库 D1–D2：迁移 052 清理 SET NULL 孤儿 AI 评论、建部分唯一索引 `idx_comments_unique_ai_reply`、咨询锁哈希升级为 hashtextextended 防碰撞、新增配额返还 RPC。

**第三方自定义模型**
- 配置写入账号并跨设备 / 刷新同步：后端 GET 改为多行快照合并（单行损坏容错）、PUT 改为“先立后破”（先插入完整快照并取回 id，成功后再删旧行），根除旧版“先全删再插”失败即整份清空。
- 新增完整编辑能力：显示名、服务商、API Key、模型名、接口地址全字段可改；新增模型候选 datalist；本地与账号合并改为“字段完整度优先”，避免残缺本地覆盖完整云端配置。

**思考档位回归厂商原生**
- 主聊天思考强度固定为网站预设五档，移除后端 `default_thinking_mode` 对主聊天的覆盖（深度思考二级页仍独立同步）。
- 删除自定义模型 + 极致档被强制拐入 `/custom-chat/deep-stream`（“深入研究”）的分支：任何档位都走 `/custom-chat/stream`，thinking_mode 传厂商原生 effort；thinkMax 仅做最大上下文 / 更多搜索与工具，不改走研究模式。

**Code 云端代码工作区（P0–P3 全量修复 + 能力增强）**
- P0：整库批量注入预算与后端上限对齐（内置 / 自定义通道统一到 20 万字符，文件清单按预算截断）；AI 输出 max_tokens 按档位放大（8k/16k/32k）并检测未闭合代码块，半截代码不再自动覆盖；>1MB 文件自动走 Git Database（blobs→tree→commit），不再能看不能存；AI 应用前检测未保存手改、应用前快照并新增“撤销AI”。
- P1：openFile/loadTree/switchBranch 加请求代次消除快速切换竞态；提交后同步整库缓存、刷新重载当前文件；统一 ghErr（原后端 error 为字符串，前端取 `.error.message` 恒显示“未知错误”）；PR 模式每次取基线最新 SHA、失败 / 残留分支明确提示；分支分页拉全、大目录树剪枝并发遍历。
- P2：代理最小授权（DELETE 仅限 contents、PATCH 仅限 git/refs，已加断言验证）；Token 增加“记住 / 仅本次会话”选项。
- P3 + 能力：新建 / 删除文件、合并前 compare 预检、批量读取失败清单、默认分支直接提交二次确认、二进制识别、首屏并行加载；AI 一次改多文件（解析多个 path 代码块）并支持多文件一次性提交。
- 验证：`node --check` 通过；全量 425 node:test + 99 项回归全过、退出码 0；构建一致性 0 错 0 警；DOM 冒烟构建无异常。

### v0.93 - 2026-08-24 Code 云端工作区初版 + 思考 Max + 小猫AI移动端接入
- 新增 Code 云端代码工作区：连接 GitHub 仓库、文件树浏览、在线查看 / 编辑、分支切换、Contents API 提交（直接推送或创建 PR）、AI 基于单文件上下文改码。
- 新增思考 Max（极致）档位：最大上下文窗口与消息长度、更多搜索与工具调用，可与自定义模型搭配。
- 移动端 Dock 中间 Tab 接入小猫 AI 入口，评论区 `@小猫` 触发自动回复与流式输出。
- 移除付费业务：删除 `alipay-sdk` 依赖与 `alipay_private_key.pem`，全站转为免费。

### v0.92 - 2026-06-27 AI 括号动作清洗 + 搜索 Provider 架构 + 流式加固 + 长期记忆

**括号动作全面清洗（render-api/server.js sanitizeAssistantVisibleText）**：
- 删除所有独立成行或内联的括号动作（全角/半角/方括号）
- 删除以明显动作描写词开头的裸行
- 保留合法括号内容（API、价格、技术术语）
- 流式/非流式回复均强制清洗，done 事件返回 sanitized_content

**搜索 Provider 架构（render-api/server.js searchWeb）**：
- Tavily > Brave > Serper > Custom API > Bing HTML > SearXNG 六层降级链
- 统一返回值格式 `{ results, diagnostics }`，含 provider 错误追踪
- search-health 端点返回完整 Provider 状态与环境变量配置

**AI 配置系统 V2（js/admin/admin.js + render-api/server.js）**：
- 12 模块后台配置 UI：人设/语气/回复风格/角色扮演/输出规则/搜索/记忆/模型/调试
- buildAiCorePrompt 完全从 migrateConfig 读取，硬性禁止项放在 Prompt 最后

**长期用户记忆系统（render-api/server.js）**：
- 基于 DeepSeek 提取用户偏好，存入 posts 表
- 对话摘要异步生成 + 关键词匹配注入
- 管理后台可查看/管理用户记忆

**流式回复加固（render-api/server.js finishStream + js/ai-agent.js）**：
- 统一 finishStream 函数处理所有结束路径
- 20 秒 Idle Timeout 保底
- 前端保留已输出内容 + 显示"回复中断"提示
- 支持 sanitized_content 替换气泡正文 + filtered 标记

**照片墙预览安全兜底（js/photo-wall/preview-hotfix.js）**：
- 图片加载失败显示"图片加载失败"占位文字
- 关闭时重置所有状态（transform/scale/translate/currentIndex/loading）
- 打开新预览前调用 resetPreviewState()

### v0.90 - 2026-06-25 邮件发送记录重构 + 历史邮箱双保险

**邮件发送记录展示（js/admin/admin.js loadEmailHistory）**：
- 表格结构改为 时间 / 接收邮件账号 / 接收人 / 主题 / 结果
- 删除 from_email 列（不再展示发件邮箱）
- 删除"详情"列与展开区域（不再使用 emailToggleDetail）
- 删除"收件人"合计列（已由"接收人"列承载）
- 新增 getRecipientDisplayName helper：网站用户显示用户名，外部邮箱显示邮箱号
- 新增 formatRecipientsList helper：单收件人直接展示；多收件人显示"第一个 + 等 N 人"，title 放完整列表
- 新增 extractRecipientsFromRecord helper：兼容旧数据（recipients / emails / recipient_email / to_email / total_recipients）
- 接收邮件账号列 max-width 180px / 接收人列 max-width 140px / overflow ellipsis

**历史邮箱双保险持久化（js/admin/admin.js emailSend）**：
- 发送成功 / 部分失败 / 全部失败 / 网络异常 都调用 `saveRecipientsHistorySafe()`
- 双保险：后端 `/admin/send-email` 内部已保存，前端再主动 `POST /admin/email-recipient-history` 一次
- 失败只 console.warn，不影响发送结果显示

**后端 helper 抽取（render-api/server.js）**：
- `normalizeEmailAddress(email)`：trim + lowercase
- `isValidEmailAddress(email)`：邮箱格式校验
- `normalizeRecipientUserName(recipient, email)`：外部邮箱时 user_name == email
- `saveEmailRecipientHistory(recipients)`：统一去重 + 一次性查 + 已有更新 / 新增
  - 新增时补齐 actor_key 与 media_url
  - 失败只 console.warn，不阻断邮件发送

**后端 API 兼容（render-api/server.js）**：
- `POST /admin/email-recipient-history` 兼容 `recipients: [{ email, user_name }]` 新格式和 `emails: []` 旧格式
- `GET /admin/email-recipient-history` 兼容 `info.email / row.media_url / info.user_name / info.last_sent_at / info.sent_at`，按 email 去重，created_at desc 顺序

**不影响**：邮件发送主流程（SMTP / SendGrid / GAS）、`/admin/send-email` 接口、`/admin/email-history` 接口、手动添加邮箱、选择用户、删除/清空历史邮箱、照片墙 / 聊天 / 底部 Dock / 普通帖子 / 登录

### v0.89 - 2026-06-25 Pro 会员改为限量/限定/限时活动模式

**前端**：
- 删除 vipModal 中的常驻 ¥3/月 套餐卡（vipPlanCard / vipPayBtn / vipCancelArea）
- 删除 vip-modal-footer（订阅即表示同意服务条款 + 取消订阅）
- 删除个人资料卡 vipCard 中"¥3/月 · 解锁更多特权"，改为"活动由管理员限时发布"
- `updateVipModalUI` 重构：只显示当前 Pro 状态条 + 加载活动列表
- `handleVipPurchase` 改为只 toast 提示，不再调用 `__xtjDirectPurchasePro`
- `loadProGiftCampaigns`：无活动时显示"暂无可领取的 Pro 活动"空状态
- 活动卡片支持：专属标签、剩余名额、截止时间、功能权益
- 按钮状态：未领取 / 已领取 / 名额满 / 已结束
- pro-gifts 接口调用附带 Authorization Bearer token

**后端**：
- `/api/pro-gifts/available` 与 `/api/pro-gifts/claim` 加 authenticateUser 中间件
- claim 接口强制以 req.userName 为准，避免 body 任意 user_name 替别人领
- `/admin/pro-gifts/save` 支持 claim_limit / allowed_users / exclusive / start_at / end_at
- available/claim 严格过滤（已发布、未禁用、start_at/end_at/claim_expire_at、白名单、claim_limit、重复领取）

**admin**：
- 活动编辑器增加限量名额、限定用户（逗号分隔）、是否专属、活动起止时间字段
- saveProGift 提交 allowed_users 数组、exclusive 标志、claim_limit
- 活动列表显示"限量/已领"、"限定/专属"两列

**deprecated**：前端直接开通 Pro 入口已禁用，Pro 只能由管理员发布的活动领取

### v0.88c - 2026-06-24 邮件历史邮箱账户保存修复

- 后端 `/admin/send-email` 路由发送前先调用统一 `saveEmailRecipientHistory` 保存收件人历史
- 新增 `saveEmailRecipientHistory(recipients)` helper：去重 / 一次性查询 / 已有更新 / 新增插入
- 新增 `actor_key` + `media_url` 字段补齐，避免数据库字段限制或后续查询不稳定
- 邮件发送记录新增 `from_email` 与 `recipients_detail` 字段
- 前端 `loadEmailHistory` 改为显示：发件邮箱 / 主题 / 收件人 / 结果 / 详情（含展开）
- 前端 `loadEmailRecipientHistory` 展示 用户名 <邮箱> / 邮箱 两种形式
- 发送成功后自动清空已选 + 刷新历史 + 刷新记录
- `emailClearSelected` 添加到发送成功链

### v0.88b - 2026-06-24 邮件配置健康检查端点

- 新增 `/health/mail` 端点：返回 active_provider（GAS / SendGrid / Gmail_SMTP）以及 env 加载状态
- 修复 `SENDGRID_API_KEY` 误用 var 声明被覆盖的隐患
- 修复 `/admin/report/:id/delete-post` 和 `/admin/report/:id/ban-user` 端点缺少顶层 try-catch
- 修复 index.html / README.md / CHANGELOG.md 版本号不一致
- 升级 pro-upgrade.js query string 版本号到 20260624_progift

### v0.88a - 2026-06-24 Google Apps Script (GAS) 邮件中转

- 新增 GAS (HTTPS 443) 邮件中转通道，绕过 Render SMTP 465/587 端口封锁
- 邮件发送优先级：GAS (HTTPS 443) > SendGrid > Gmail SMTP（最终兜底）
- 失败链：GAS 失败 → SendGrid → Gmail SMTP
- 新增 `GMAIL_GAS_URL` 环境变量支持（IANA 不带空格）
- GAS Web App 部署权限必须设为"任何人"（Anyone）以允许未认证请求

### v0.87 - 2026-06-24 Pro赠送系统全面升级

**后端 (render-api/server.js)**：
- 🔴 **领取事务一致性**：Pro赠送领取时，VIP记录写入失败会回滚领取记录，避免"已领取但没拿到Pro"
- ✨ **手动赠送接口**：新增 `/admin/pro-gifts/manual-gift`，管理员可直接给指定用户赠送Pro，支持自定义天数/权限/备注
- 📊 **历史记录来源扩展**：新增 `admin_gift` 来源识别，区分"活动领取"、"管理员赠送"、"自主开通"、"付费购买"

**后台管理 (admin.html + js/admin/admin.js)**：
- 🎨 **Pro赠送页全面美化**：子Tab按钮、状态徽章、统计卡片、表格样式全部重做，与其他tab风格统一
- 🎁 **新增手动赠送功能**：工具栏加"手动赠送给用户"按钮，弹窗支持用户名/天数/权限/备注
- 📝 **活动列表升级**：新增"截止领取"列、描述预览、状态徽章（已发布/草稿）
- ✨ **编辑弹窗重做**：modal头/体/底三段式布局、form-row双列、feature-grid权限网格、焦点态动效

**前端用户端 (js/core.js + css/style.css + index.html)**：
- 🎨 **赠送活动卡片重做**：金色渐变边框、扫光动效、悬停抬升、时钟图标、剩余天数显示
- ⏳ **领取loading状态**：点击后按钮变"领取中..."，防止重复点击
- 🎉 **领取成功庆祝动画**：调用 `__xtjShowProCelebration` 弹出Pro升级庆祝弹窗
- ✅ **已领取卡片灰化**：已领取的活动卡片加 `.claimed` 类，半透明+灰度+不可点击
- 🏷️ **限时徽章**：标题区加"限时"金色渐变徽章，提升吸引力

### v0.86 - 2026-06-23 全面Bug修复

**后端 (render-api/server.js)**：
- **B1 VIP支付事务保护**：`processVipPayment` 先写VIP记录再更新订单状态，避免"钱付了VIP没开通"
- **M7 visitCache清理优化**：改为 `setTimeout` 异步延迟清理，避免同步 `forEach` 阻塞事件循环

**前端 (js/core.js)**：
- **B2 头像上传回滚**：先插入新头像记录，成功后再删除旧记录，避免"旧头像删了新头像插入失败" → 头像空
- **M1 doLogout彻底清理**：登出时遍历所有 `xtj_*` 前缀的 localStorage 键并清除，避免用户A登出后用户B看到A的缓存
- **M4 Observer内存泄漏**：`cleanupObservers()` 函数在 `beforeunload` 时 disconnect 所有 IntersectionObserver 并清理定时器
- **M5 restrictionPollTimer停止**：`doLogout` 时调用 `stopRestrictionPolling()` 避免轮询泄漏
- **M6 Supabase初始化检查**：`createClient` 前检查 `SUPABASE_URL` 和 `SUPABASE_ANON_KEY` 是否有效，无效时 `sb = null` 并输出错误

**前端 (js/features.js)**：
- **L1 乱码修复初始化**：`_buildMjRegex()` 在 IIFE 加载时立即执行，确保 `window.xtjFixText` 在任意调用时机都可用

**前端 (js/performance.js)**：
- **L4 浏览器兼容性**：`navigator.deviceMemory` 和 `navigator.hardwareConcurrency` 加 `typeof` 检查，兼容 Safari/Firefox

**前端 (js/photo-wall/upload-ui.js)**：
- **L5 deviceId 回退确认**：已有 `window.deviceId || ('photo_' + Date.now())` 回退，无需修改

**前端 (js/core-animations.js / js/ui-effects.js)**：
- 确认所有 `gsap` 调用已有 `hasGSAP()` 守卫，`isDockTab` 为局部函数——无需修改

**版本升级**：
- `index.html` 中 `desktop.css`、`core.js`、`core-animations.js`、`features.js`、`ui-effects.js`、`performance.js` 全部升级 query string 版本号

### v0.85

- **Pro 赠送活动系统**：管理员后台创建/编辑/发布 Pro 赠送活动，用户一键免费领取，每个活动限领一次；后台完整历史记录（来源/时间/次数）
- Pro 领取庆祝动画重做：暗色渐变卡片、来源展示、GSAP 分段入场
- 全量安全审计修复：XSS 高危漏洞修复（safeJsStr 全转义 + 注册字符限制）、Storage 路径遍历防护、后端错误信息不返回前端、RateLimit 边界修复、currentUser TDZ 修复、fetch 超时保护
- 设备型号识别全面升级：新增 UA 标识符映射表（30+ 型号），15 Pro Max 不再误判为 16 Plus
- 聊天列表头像即时更新：hydrateDockChatAvatars 改为全量检查，去掉 dockChatActiveUser 限制
- 地区中文显示：China·Guangdong·Guangzhou → 广东广州
- 用户详情卡片数据回填：最近访问/IP/地区/设备从登录事件自动回填，去掉安全提醒区块
- 举报弹窗 × 按钮独立样式修复
- 点赞/评论记录显示被操作人
- 未登录用户隐藏三大数据版块
- 管理员登出清理定时器与事件监听
- 邮箱发件地址修正确认
- 详细变更见 CHANGELOG.md

### v0.84

- 管理后台新增"安全中心"：同 IP 多账号、同设备多账号、多 IP 同账号、地区变化、高频访问五类安全提醒，支持已读/忽略/误报标记
- 后台用户列表新增"地区"列、"风险评分"列，最近 IP 显示完整 IP 不再打码
- IP 地区解析改为多源 fallback（ip-api.com / ipapi.co / ipwho.is），失败有日志
- 登录事件写入后同步更新 `__user_info__` 的 last_login、last_visit、last_device、last_ip、last_ip_location
- 客户端温和浏览器指纹（SHA-256 hash）+ Canvas 指纹（仅保存 hash，无原始像素/图像），受后台安全开关控制
- 客户端错误监控：JS error、unhandledrejection、fetch 失败、图片加载失败、白屏检测自动上报
- 管理员操作审计日志：删除帖子/照片、封禁/解封、禁言/解禁、清理日志、修改安全设置等操作全记录
- 用户详情弹窗（点击用户名打开）：注册时间、IP、地区、设备、指纹 hash、发帖/点赞/评论/照片统计、最近登录记录、安全提醒、处罚历史
- 指纹与 Canvas hash 仅保存截断值，浏览器阻止时优雅降级，不做跨站追踪，不采集剪贴板/通讯录/麦克风/摄像头
- 帖子流和 `/admin/data` 排除 `__login_event__` 与 `__security_alert__`，前台不泄露登录和安全数据
- 页面访问冷却改为 15 秒

### v0.83

- 统计弹窗恢复到旧版记录布局，不再继续沿用 `statHero` / `stat-row` 面板化样式
- “总动态”恢复为按用户分组的横向帖子记录结构，图片帖与视频帖重新显示正确缩略图 / 占位
- “总浏览”“点赞和评论”统一改回图文记录卡，评论内容独立显示，原帖缺失时明确回退为“原帖已删除”
- 关于页版本号、站内 changelog、仓库 `CHANGELOG.md` 与构建产物同步更新到 `v0.83`

### v0.82

- 首页三大统计卡片入口修复，“总动态 / 总浏览 / 点赞和评论” 现在都可正常打开统计详情弹窗
- 修复 `js/core.js` 运行时中断问题：`applyPerformanceMode()` 的作用域错误与旧 header 绑定入口干扰已处理
- 首页入口排查改为以浏览器真实点击结果为准，不再只依赖静态搜索或函数名检查

### v0.81

- 后台用户统计口径统一：
  - `/admin/stats/users` 现在合并 `__auth__`、`__user_info__`、`__user_visit__`
  - `/admin/stats/daily` 的 `new_users` 改为按 `user_name` 去重后统计最早注册时间
  - `/admin/stats` 的 `total_users` 改为按注册用户名去重
- 后台新增“新用户注册提醒”：
  - `GET /admin/users/register-alerts`
  - `POST /admin/users/register-alerts/read`
  - “用户数据”按钮支持红点数字提醒
- 照片墙移动端全屏预览手势修复：
  - 双指 pinch / 单指 pan / 左右切图 / 下滑关闭互斥
  - pinch 后不会再立刻被单击逻辑缩回原图
  - pinch 结束后松开一根手指会重建 pan 起点，不再突然跳回旧坐标
  - 预览层补齐移动端 `touch-action` / `overscroll-behavior` / `user-select` 保护样式

### v0.80

- 照片墙首屏加载数量提升到 60
- 上传后即时追加与实时重取链路收口
- 多处 XSS 与前端调试残留清理

## 当前维护注意点

- 照片墙预览的未压缩源文件 `js/photo-wall/preview.js` 已补齐，仓库内同时维护：
  - `preview.js`（源文件，改完需执行 `npm run build`）
  - `preview.min.js`（构建产物）
  - `preview-hotfix.js`（历史热修复入口，仍保留引用）
- `npm run build` 的构建清单中，`js/photo-wall/*` 源文件（`data.js`、`render.js`、`photo-wall.js`、`upload-ui.js`、`preview.js`、`preview-hotfix.js`）当前均已就位，不再存在"跳过缺失源文件"的情况。
- `scripts/build.js` 仍保留 3 个 optional 条目（`upload-ui.js`、`preview.js`、`preview-hotfix.js`），仅作为未来源文件可能缺省时的降级保护；一旦缺失，构建日志会输出 `[SKIP]` 提示。

这表示：

- 照片墙构建链已完整，可直接修改上述源文件后执行 `npm run build` 重新产出 minified 产物。

## 环境与配置注意

- 项目使用 Supabase。
- Render 部署的环境变量来自 `render.yaml` 声明 + Render Dashboard 手动配置，**不依赖**仓库内的 `render-api/.env`（该文件不存在，也不应提交）。
- `render.yaml` 中要求手动配置的关键变量包括：
  - `ADMIN_PASSWORD`
  - `SUPABASE_SERVICE_KEY`
  - `API_SECRET`
  - `SUPABASE_URL`
  - `ADMIN_USERNAME`

额外提醒：

- `API_SECRET` 如果在部署更新后被重置，会导致后台登录态失效。
- 仓库内不存在 `render-api/.env` 或任何支付/密钥文件（已核对），密钥一律通过 Render Dashboard、CI secrets 或环境变量注入，不要将密钥文件提交到仓库。

## 部署后注意事项（重要）
- **数据库迁移不会随代码自动执行**：涉及表结构 / RPC / 索引的变更，需要到 Supabase 的 SQL Editor 手动执行 `supabase/migrations/` 下对应文件。当前版本关键迁移：
  - `052_cat_ai_hardening.sql`：小猫 AI 唯一部分索引、孤儿回复清理、配额返还 RPC、咨询锁哈希升级。
  - 迁移语句均为幂等设计，可重复执行；执行后再部署对应后端代码。
- **改前端源码必须重新构建**：线上 `index.html` 只加载压缩产物。修改 `js/core-parts/`、`js/ai-agent.js`、`js/code-workbench.js`、`css/*.css` 后，必须依次执行 `node scripts/assemble-core.js`（仅改 core 分片时需要）与 `npm run build`，由构建刷新 `*.min.js`、`*.min.css` 以及 HTML 里的 `?v=` 内容指纹；可再跑 `node scripts/check-build-consistency.js`，期望 Errors 0 / Warnings 0。
- **Code 工作区 Token 安全**：GitHub Personal Access Token 只保存在浏览器本地，用于服务端白名单代理；建议使用仅对目标仓库 Contents / Pull requests 授权的 fine-grained token，公共设备上取消“记住 Token”，用完及时在 GitHub 撤销。
- **自定义模型 API Key**：经 AES-256-GCM 加密后随账号存储，加密密钥来自服务端环境变量；更换密钥会导致历史密文无法解密，需重新填写。
- **提交前自测**：`npm run test:syntax` 做全量语法检查，`npm test` 跑单元 + 契约 + 回归，避免把好的功能改坏。

## 文档同步约定

每次发版建议至少同步这三处：

1. `CHANGELOG.md`
2. `index.html` 中关于页版本号（当前 `v0.94.1`）
3. `js/core.js` 中站内 changelog 数据

这样可以避免“仓库版本、站内版本、关于页版本”再次分裂。

### Cloudflare Pages 独立预览（迁移中）

此阶段发布前端、公开配置与登录会话接口，不是可替代正式站的完整部署。
`GET/HEAD /api/config/public` 已迁到 Pages Worker，只返回公开 URL 与经过分类的 anon／publishable 配置；未绑定公开密钥时返回 null，绝不回退到 service-role 或签名密钥。此接口不读取或修改用户数据。
`GET/HEAD /admin/verify` 的只读校验使用既有 HMAC 签名及当前令牌的数据库吊销记录。
原 Render 配置现已实际逐页读取，仅将缺失的原签名、数据库、公开配置及管理员口令安全转入独立预览的绑定；密钥未重新生成、输出或落盘，原服务配置和生产环境保持。

`POST /api/user/login`、`/api/user/refresh`、`/api/user/logout`、`/admin/login`、`/admin/logout`，以及 `GET/HEAD /api/user/profile`、`/api/user/restrictions` 已适配 Worker。沿用原 scrypt／PBKDF2／SHA 历史密码验证、旧口令升级、HMAC 格式、15 分钟 access／90 天滑动 refresh、账号生命周期、数据库封禁与持久限流，以及数据库原子刷新轮换和吊销记录；不创建替代账号、表或密钥。Cookie 仍为 HttpOnly／Secure，同源写入检查不放宽。数据库失败返回可重试 503，不清 Cookie；并发刷新返回 409，不删除另一请求已更新的会话。只读身份接口不会写入数据库。

登录／退出接口仅在用户主动请求时写入相应凭证升级、会话、限流和登录安全记录；部署与验收不登录真实账号、不创建测试内容、不执行数据迁移或清理。普通密码登录复用真实认证事件 RPC，刷新不冒充新登录。后台 IP 地区富化和自动安全提醒仍待适配；注册、其他管理功能、媒体、聊天和 AI 仍未迁移。没有把 Node 端测试通过当成线上完整恢复：本地 workerd 另用隔离出站数据验证密码派生、登录、刷新与管理员校验，线上成功登录仍需用户主动验证。免费 Workers 的每请求 CPU 预算对原强密码哈希有风险，本地运行时不模拟云端预算；保持原哈希强度、不擅自启用付费，云端密码派生的 CPU 余量仍未验收，不能宣称登录已完整恢复。
其余未迁移的
`/api`、`/health`、`/share` 及其子路径、`/admin/*` 返回 HTTP 503 JSON；`/admin.html`（Pages 中规范化为 `/admin`）仍是静态入口。不代理已暂停的 Render，
不运行生产清理、数据迁移或启动任务。上传、私密媒体、分享及 AI 等功能须等后端迁移后验收。
未知路径返回 404，不回退成成功的首页。预览设置 noindex，但这不代替访问控制。

构建与校验：

```sh
npm ci
npm run build:pages
npm run test:pages
```

Pages 构建命令为 `npm run build:pages`，发布目录只能选择
`output/cloudflare-pages`，不能选择仓库根目录。使用 Node 22 或以上版本。
构建复用现有资源生成和一致性校验；导出仅包含受版本控制的前端
JS/CSS、两个 HTML 入口、图标及两个 Service Worker，不复制用户上传内容。
产物继承服务器 CSP 等安全头，保留原图与私密访问机制。

先创建独立的免费 Pages 项目 `xtj-preview`，不要附加正式域名或启用付费功能。
使用 Git 集成时选择迁移分支，避免生产 main 的自动部署；也可以在授权后的
Wrangler CLI 中向该独立项目上传预览分支。`wrangler.jsonc` 声明预览项目和仅供 preview 的公开 Supabase URL，
不包含账号 ID、密钥、存储绑定或生产资源。Pages 会移除未在 Wrangler 中声明的明文变量，因此公开 URL 必须显式声明；发布工具遇到其他未声明的既有明文绑定会停止，并在上传后核对绑定保留及生产配置未改变。加密密钥仍由运行时绑定保存，不写入 Wrangler 文件。

部署前必须完成 Cloudflare 账号授权，并确认执行环境可访问 Cloudflare API。
浏览器里已登录 Cloudflare 不代表远端命令行已授权。不要把 service-role 或
AI 提供商密钥填入静态构建变量。后端绑定、访问控制和真实在线验证尚未完成，
不要将这个阶段的前端预览切换为正式站。

回退此阶段：停止使用独立预览链接即可，现有 Render、Supabase 和正式域名
不受影响；独立预览未向现有 Render 发布新版本。

已授权的现有独立预览可用一条命令发布：

```sh
# 凭据由受保护的环境注入；在干净的迁移分支执行。
npm run cloudflare:deploy
```

Account ID 是 32 位十六进制账号标识，不是 API Token。账户 API 令牌的验证接口是
`/client/v4/accounts/{account_id}/tokens/verify`；用户级 `/user/tokens/verify`
返回 401 不能据此判定账户令牌失效。需要目标账号的 Cloudflare Pages 编辑权限，
不能把浏览器或控制台里的全选权限等同于执行环境已经正确绑定凭据。

账号、项目与预览分支由 `cloudflare/preview-target.js` 记录已核实的公开资源标识；
Account ID 本身不是密钥。工具自动处理缺失或代理占位的账号变量，只在命令
子进程中使用该标识，不再要求人工覆盖长期绑定；不同的明确账号选择会被拒绝。
令牌仍只从受保护的环境读取，代理与 CA 配置保留。完整发布先运行构建、
`npm test` 与语法检查，再重建允许清单并扫描凭据；源码变化、正式域名或生产
部署出现时停止上传。日志经脱敏写入系统临时目录，不回显服务商错误正文。
发布后核对 API 返回的预览分支、提交及成功阶段；HTTP 验收状态单独报告。

可先运行只读预检 `npm run cloudflare:preflight`。它检查已核实的 Account ID、
账户／用户令牌作用域、独立预览项目边界与公开配置接口连通性，不创建资源或
修改配置，也不输出密钥或服务商原始错误。

原 Render 配置可直接转入独立预览，无需逐项复制或重新生成密钥：

```sh
npm run cloudflare:sync-config
npm run cloudflare:sync-config -- --apply
npm run cloudflare:deploy
```

第一条只检查；`--apply` 只补充 `xtj-preview` 缺少的预览绑定，之后须重新部署
才能验证运行时。需要安全绑定 `RENDER_API_KEY`（目标域名 `api.render.com`）
与既有 Cloudflare 凭据。只读访问已核实的原 Render 服务，逐页读取配置，核对
仓库、账号与 Supabase 来源；仅复制原 URL、签名、服务端、公开及历史加密配置。
密钥在同一个进程内转入 Pages 的加密绑定，不输出、不写本地文件，不传入命令
参数；登录阶段另补充原管理员口令／哈希和会话时长，不复制 Render／Cloudflare 管理令牌或其他供应商凭据。已有绑定及生产
配置保持原样，不能据此认定已有密钥值正确；异常分页或项目边界变化时停止。
这不会启动已暂停的 Render，不执行数据库写入，也不代表其他后端已适配。

发布环境配置后，仍须核对当前任务运行实例是否加载了新版绑定。若实例仍缺少
`RENDER_API_KEY` 或所需网络域名，应将新版环境应用到任务，或使用该环境启动
新任务；重新创建 Cloudflare 令牌、编辑本地网络策略文件都不能替代这一步。

若预检报告 `proxy_connect_denied`，说明执行环境代理在建立 HTTPS 连接前拒绝
目标主机。应在执行环境的网络设置中加入
`migration-preview.xtj-preview.pages.dev`，应用设置后重新运行预检；Cloudflare
控制台的 API 权限、Worker URL 开关与 WAF 设置不控制这个代理。实际站点返回的
HTTP 403 会单独报告，不能一律当作代理拒绝。预检成功也仅代表预览可访问，
不代表登录、私有媒体或 AI 后端已经迁移；缺少的原后端绑定会单独列出。
此限制不阻止通过已允许的 Cloudflare API 上传预览；自动发布继续完成上传，
并明确报告页面 HTTP 验收尚未通过，不绕过代理。

Cloudflare 控制台中的 Workers Builds 与 Pages 是不同的发布流程。
不要从尚无 Pages 配置的 `main` 运行 `npx wrangler deploy`，让自动配置把
`assets.directory` 设为 `.`：这会把依赖和后端文件一同扫描，可能报
`Asset too large`，也违反本项目的发布范围。应使用此迁移分支、
`npm run cloudflare:deploy`，其内部使用 `wrangler pages deploy`；现有 Worker
`xtj` 的 URL 开关不代表 Pages 预览或完整后端已经部署成功。
该旧 Worker 构建设置已通过 API 核实，并把生产构建的 `path_excludes` 设为
`["*"]`，暂停因仓库文件变化触发的错误自动构建；既有 Worker、构建命令、
正式域名和 Pages 预览均保留。需要恢复该旧流水线时，可将其路径排除列表恢复
为原来的 `[]`；恢复前仍须先修正其发布目标和资源目录。

生产分支使用未部署的占位名称，上传只生成独立项目的预览部署。工具仅使用
已核实的独立项目。执行环境须允许访问 `api.cloudflare.com`；再允许
实际返回的预览主机，逐项验证 HTTP 状态、安全头和权限；不能用本地通过替代云端验收。

后续迁移需保留既有会话签名与加密密钥的有效值／派生关系，避免已有会话或
加密供应商密钥失效。Supabase 数据及私有桶先保持原处；Cloudflare 页面本身
不会消除 Supabase 出站额度。Express 的 HTTP 适配与原生依赖是不同问题：
`sharp`、`isolated-vm`、文档／正则工作线程和常驻任务都需单独替代及验证，
不能通过关闭强隔离、公开私密图片或减少功能来完成迁移。

此迁移分支还将闪照孤儿文件列表扫描限制为每五分钟一次，列表失败同样退避；
孤儿候选仍须超过 24 小时，分页和重试语义保留。撤销／删除记录仍由原有
15 秒清理周期处理，原图加密、解密和授权不变。这减少列表请求，不代表已
证实历史图片流量归因或等比例减少总带宽。正式后端尚未部署此变更。

现有 `render.yaml` 声明 `plan: starter`，与用户说明的现有 Free 服务不同。
本迁移不使用它重建服务或调整套餐；后续操作须核对 Dashboard 的实际方案，
不能用该蓝图意外创建付费实例。
