# 更新日志

## 2026-12-31 iPhone App 切页图标动画

- 仅 iPhone App：点按底部标签切页时，原来的图标动画留在对应标签槽里播放，不再飞出胶囊或串到旁边的标签。拖动胶囊时的蓝色高亮和液态玻璃折射保持不变。网页端、添加到主屏幕和安卓不变。

## 2026-12-30 iPhone App 胶囊折射、切页动画与输入条液态玻璃

- 仅 iPhone App：拖动底部胶囊时，系统液态玻璃镜片折射、放大并在边缘色散底下的图标和文字；镜片盖住的图标仍即时变蓝。
- 仅 iPhone App：恢复左右切页时原来的图标动画。
- 仅 iPhone App：小猫 AI 与聊天会话的输入条改为左侧圆形液态玻璃加号、右侧液态玻璃输入胶囊，位置和选图布局不变。网页端、添加到主屏幕和安卓不变。

## 2026-12-30 iPhone App 拖动胶囊时图标即时变蓝

- 仅 iPhone App：左右拖动底部液态玻璃胶囊时，镜片盖住的图标和文字即时变成系统强调蓝，并随镜片连续移动；镜片同时折射、放大底下的图标。网页端、添加到主屏幕和安卓不变。

## 2026-12-30 iPhone App 标签选中蓝色、输入条贴底与选图布局

- 仅 iPhone App：底部液态玻璃标签栏在点按切页和左右拖动胶囊时，当前图标和文字改为 iOS 系统强调蓝。网页端、添加到主屏幕和安卓不变。
- 仅 iPhone App：小猫 AI 与好友聊天的输入条按系统标签栏实际高度贴在胶囊上方，去掉重复的安全区留白。
- 仅 iPhone App：小猫 AI 与聊天里选图、打开相册时，底部标签栏和输入条保持原位，不再整页撑满、导航消失。

## 2026-12-29 后端全面审计修复、AI 对话记录加载修复与训练数据 JSONL 导出

- **管理后台 AI 对话记录加载修复（`render-api/server.js`、`js/admin/admin.js`）**：拆分用户活跃度轻量扫描（零 TOAST）与助手用量分页缓存，改为游标分页 + 超时自适应缩页（`57014` 降页并回退 `count: 'exact'`），修正包含 `_user_` 用户名被误过滤的问题，支持 `days=all` 全部历史查看与刷新时保留当前选中会话；统一错误格式化避免 `[object Object]` 并把真实错误输出到 `console.error`。
- **导出训练数据 JSONL（`render-api/ai-training-export.js`、`render-api/server.js`、`render-api/admin-audit-trail.js`、`js/admin/admin.js`、`css/admin.css`）**：在「AI管理 → 用户对话记录」及单用户会话页新增「导出训练数据」按钮，浏览器直接下载 `dataset-export.jsonl`；接口 `GET /admin/ai-agent/export-training` 校验管理员登录（未登录返回 401）、支持按 `user_name` 筛选（默认全部），仅导出纯文字对话（跳过图片轮次、删除/隐藏/中断/主动跟进/定时任务/深度研究记录），并在审计中间件监听 `finish` 正确落账非 JSON 下载响应。
- **管理后台与 API 修复**：`POST /admin/author-support` 补充 4MB JSON 解析并加入 `LARGE_JSON_POST_PATHS`；`buildUserInfoMap` 保留 `email`；`GET /admin/data` 按 `canUserViewPost`/`stripPostVisibilityAudience` 过滤帖子及对应点赞评论；`POST /admin/{ban,mute,blacklist}` 与举报封禁校验预查错误并重置 `lifted_at`/`lifted_by`；`GET /admin/reports`、`POST /admin/report/:id/delete-post` 与 `POST /api/report` 完善 UUID 与内容类型校验及级联删举报容错；`GET /admin/stats/online` 移除错误的 `created_at` 五分钟过滤并提高上限；`POST /admin/cleanup-logs` 规范返回字符串 `error`；`POST /admin/email-recipient-history/delete` 改用分页读取与邮箱规范化；`DELETE /admin/ai-agent/invite-codes/:code` 统一大写；`POST /admin/ai-agent/config` 同步顶层与 `search.allow_web_search`；修复 `admin-audit-trail` 对 `resolve-ip`/`resolve-location` 的误拦截；后台前端修复搜索健康检查诊断、邮件任务清理、IP 诊断读取、闪图额度容错、禁言/黑名单弹窗关闭与公告删除预览。
- **核心后端与 AI 引擎修复**：`applyAuthenticatedWriteRestrictions` 对只读回执/浏览计数/退订免除禁言拦截；`dm/upload` 与闪图接口拦截黑名单发送；`post/create`、`post/update`、`post/pin` 收紧可见模式校验、上传登记归属校验与失败回滚；`avatar`、`post-media`、`upload-access` 补齐编码路径引用保护与清理归属校验；`web-fetch` 移除解压后的 `content-encoding`/`content-length` 并处理 204/304；修复 `tool-helpers` QR v10-L 纠错块长度、`ai-model-capabilities` 自定义 BYOK 不探测 DeepSeek、`ai-workbench` `distinct_by`、`ai-quota` 优先级、`ai-agent-tools`/`ai-site-ecosystem`/`aiSiteSearch` 照片可见性与删除过滤、`recoverStaleCatJobs`/`ai-reply-retry` 字段与唤醒、`get_weather` 与定时任务搜索配额门禁、`getConvIdFromActorKey`/会话列表/历史过滤隐藏会话、`custom-chat` 游客限制统一、`DSML` 兜底 `modelFacingToolResult` 与 `research-native-parse` `expires_after` 兼容。

## 2026-12-27 iPhone App 底部胶囊拖动与滚动缩小

- 仅 iPhone App：底部系统液态玻璃胶囊可以左右拖动切页。拖动时选中镜片会跟着手指抬起，并折射后面页面的颜色。向下浏览时胶囊缩小一点，往回拉或点一下会放大回来。五个图标和文字仍对准标签槽中心，切页动画照常播放。网页端、添加到主屏幕和安卓不变。

## 2026-12-26 iPhone iOS 27 原生 App 壳

- `ios/` 部署目标改为 iOS 27，仅 iPhone。Release 仍打开线上站点；Debug 可用 `XTJ_HOME_URL`、`-XTJUseMock` 或本地 `127.0.0.1:4173`。
- 网页端底部仍是原来的五键 Dock。iPhone App 改用 iOS 27 系统液态玻璃标签栏胶囊，网页 Dock 只在 App 里隐藏。
- App 底部胶囊保留原来的五个图标、文字和切页动画，不再换成系统符号。图标和文字对准系统标签槽与选中胶囊的中心。
- App 里小猫 AI 回复时使用系统触感。关闭思考时正文出现震动一次；开启思考时，开始思考、正文开始回复、正文回复完毕各震动一次。关闭思考时不再连震两次。
- App 里顶部 AI 工具、帖子「•••」、会话设置、消息操作、选图来源、小猫 AI 更多操作和资料页更换照片改走贴着按钮的系统局部菜单，菜单项带系统图标。确认框仍用系统对话框。网页端菜单不变。
- App 包内注入选图、保存相册、帖子工具系统菜单和原生触感。网页与安卓不加载这些脚本。
- Debug 本地 mock 会记住登录名，杀进程后刷新会话不再因大小写不一致被清掉；私信发送会返回确认消息。
- 相册保存会读取页面里的 blob 图片，避免 WebKit 拦截 blob 下载。
- 选图入口改用贴着按钮的系统局部菜单。
- 相册里的 HEIC/HEIF/TIFF 会先转成 JPEG 再交给页面，避免网页拒收系统相册原图。
- `isInspectable` 仅 Debug 开启。深色/着色 App Icon 已补上。
- 照片墙分享不再被 App 截成首页地址；页面生成照片分享链接后，再打开系统分享。聊天和页面里的 `navigator.share` 也走系统分享面板。系统分享的拷贝结果是帖子或照片链接，不是页面标题。
- App 里长按聊天气泡会打开消息操作菜单，并可走系统分享。网页端长按行为不变。
- App 里点小猫 AI 或聊天的发送键后，输入框会继续保持焦点，方便接着打字。网页端行为不变。
- Debug 本地 mock 会给出聊天会话列表，方便在模拟器里检查长按分享。
- Debug 本地 mock 能接收聊天图片上传，方便在模拟器里检查相册保存。

## 2026-12-22 原生 iOS App 壳

- 新增 `ios/`：SwiftUI + WKWebView 全屏打开现有网站，带启动页、图标、麦克风/相册权限、站外链接跳转和加载失败重试。
- 网页识别 `XTJiOSApp` 并加上 `html.xtj-ios-app`，继续复用现有 iPhone 视口适配。
- 原生壳全屏时，小猫 AI 输入条按实测 Dock 高度留白，避免被底部导航挡住。Safari 仍走原来的 72px 留白。
- 静态服务拦截 `/ios/`，避免把 Xcode 工程当公开文件托管。
- 契约测试：`tests/ios-app-contract.test.js`。

## 2026-12-07 底部 Dock 液态玻璃上下滑动卡顿修复（胶囊外观、材质与折射效果不变）

- **根因（iPhone 特有）**：iPhone 上 `html.xtj-ios-viewport` 会让 `.app-container` 变成 `position: fixed` 整屏固定，而液态玻璃引擎快照重绘时只要快照区域里有任何 fixed 元素就把 `tallSnap.ok` 置 `false`，导致 `d4bec38` 的“高快照 + 窗口平移”优化在 iPhone 上一次都没生效（`copies` 恒为 0），一直退回 140–360ms 节流 + 全量 `drawDom` 重拍，所以同时出现折射滞后和主线程卡顿（`js/liquid-glass-engine.js`）。
  - `pinnedIn` 判断排除包着当前滚动容器的固定壳（即 `.app-container`）以及 toast / 通知这类非内容浮层；初始滚动容器优先取当前激活的 `.dock-panel.active`，不再默认 `window`。
- **裁剪问题**：`drawDom` 的 `root` 是 `document.body`，而真正滚动的 `.dock-panel` 是 `overflow-y: auto`，拍快照时面板视口以下全被 `ctx.clip()` 裁成空白，往下滑折射会露出白底/黑底。拍 `tallSnap` 时对当前滚动容器跳过裁剪（`noClip`），余量里真正有帖子内容。
- **滚动中快照反复作废**：`dockContentMo` 在盯着当前面板，滚动中帖子进屏加 `.visible`、图片懒加载写 `src` 都会把快照标过期。滚动活跃期内（180ms 内有滚动）先攒着不作废，等滚停 180ms 再一次重拍；只加 `.visible` 的进屏淡入不再作废快照。
- **每帧全量上传纹理**：即使快照命中，每次重绘仍走全量 `gl.texImage2D` + `gl.generateMipmap`。窗口平移命中时跳过 `generateMipmap`（首次上传与重拍时仍完整生成，纹理始终保持 mipmap 完整），滚动时只传基础层。
- **不变**：清澈透明液态玻璃外观、材质（`frost = 0`、`blurCenter = 0`）、尺寸、顺序、按钮动画与切页立即失效重采均保持不变；仅修滚动卡顿。

- **移动端底部 Dock 滑动收缩与弹性展开（`css/ui-shell.css`、`js/core-utils.js`、`js/core-parts/05-feed-stats.js`、`js/core-parts/06-chat-and-nav.js`、`js/ai-agent.js`、`js/chat-groups.js`）**：
  - 仅在手机端横向 Dock 且处于 **帖子（`posts`）、照片墙（`ai`）、聊天会话列表（`chat` 列表态）、我的（`profile`）** 页面时启用；进入 **小猫 AI**、**私聊/群聊详情**、键盘弹起或桌面/iPad 侧栏时始终保持展开不收缩。
  - 下滑浏览时（带 iOS 顶/底橡皮筋回弹保护与滞回防抖），前 4 个标签按从左到右顺序叠加收入最右侧槽位，当前激活页签连同 `#dockIndicator` 液态玻璃胶囊一起滑入右侧并展示当前页的图标与样式，左侧透明可点穿；上滑或回顶时按从右到左弹性展开。
  - 收缩态单击右侧单按钮先轻触震动并平滑展开完整 5 键 Dock（不触发回顶或双击刷新）；展开态材质、SVG、尺寸、顺序、点击动画与胶囊拖拽均保持不变。
- **彻底解决发 2~3 条即弹「请求过于频繁」（`render-api/body-budget.js`、`render-api/server.js`、`js/ai-agent.js`）**：
  - `body-budget.js` 在 `jsonMiddleware` 完成解析后立即释放请求体预算（保留 `finish`/`close` 兜底），根治无 `Content-Length` 的 HTTP/2 SSE 请求全程占住 80MB 导致第 3 条命中 `ai_body_busy` 429 的问题。
  - `/api/agent/chat/stream` 与 `/api/agent/custom-chat/stream` 在 `safeEnd()` 立即释放每用户并发槽并将陈旧槽兜底缩短至 90s；服务端 DeepSeek 上游 429 与前端非硬额度 429 均支持按 `Retry-After` 静默自动退避重试，非 JSON 429 不再泛报「请求过于频繁」。
- **小猫 AI 联网搜索与读页链路强化（`render-api/deepseek-web.js`、`render-api/search-providers.js`、`render-api/web-fetch.js`、`render-api/server.js`）**：
  - `deepseek-web.js` 对 `/v1/tools/{search,fetch}` 的 401/403/404 增加 5 分钟熔断并收紧 `read_web_page` 的 `fetchPage` 预算至 4.5s，避免无效探测吃掉工具超时窗口。
  - `search-providers.js` 为 `BingHtml` 补齐 `cn.bing.com` + `www.bing.com` 竞速及失败/中文诱饵页时的 DuckDuckGo HTML/Lite + Yahoo Web + 搜狗移动 + Google/Bing 新闻 RSS 并行零密钥回退，同时在自由知识兜底中增加 Wikipedia 全文搜索（`list=search`）。
  - `web-fetch.js` 修复 `fetchViaJinaReader` 对目标 URL 过度 `encodeURIComponent` 导致的 400/404 故障，新增 SSRF 安全的 MediaWiki Extracts 读页回退，并升级请求头与重定向上限至 5。
- **消除回答后上下滑动抽搐闪烁 + 丝滑自上而下显现（`js/ai-core/reading-tools.js`、`js/ai-core/stream-renderer.js`、`js/ai-agent.js`、`css/ai-agent.css`）**：
  - `reading-tools.js` 对 `<24` 条常规会话不再在滚动中卸载/重建气泡，放宽挂载滞回并在滚动期间延迟卸载，去掉 Safari 易闪的 `contentVisibility: auto`，记忆视口尺寸变量防 `visualViewport` 微抖，重挂时剥离 `.entering` 等瞬态动效类并锁定 `.ai-settled-done`。
  - `stream-renderer.js` 与 `js/ai-agent.js` 采用 GPU Web Animations API（`el.animate`，不污染 DOM 结构）为流式新段落/列表项提供自上而下柔和入场，`flowPace` 按帧间隔 `dt` 归一化适配 60Hz/120Hz ProMotion，`.ai-settled` 改为不回闪透明的轻柔波浪并在 720ms 后锁死 `.ai-settled-done`，`.entering` 在 420ms 后自动移除。

## 2026-12-04 小猫 AI 实机体验完善与工具链稳定性修复（输入框/防缩放/思考排版/+ 菜单/回复弹出动画/深入研究/联网工具）

- **顶底栏防透字、输入框去内框与防误缩放（`css/style.css`、`css/ui-shell.css`、`css/ai-assistant-features.css`、`css/ai-agent.css`、`js/ai-agent.js`）**：
  - 顶栏与底部输入栏改为实底背景加柔和边缘遮罩，彻底消除聊天内容透到 `小猫` 标题后方及从输入框下方空隙露出的问题；手机端移除输入栏与 `#aiChatRoot` 叠加的重复安全区空隙；修复深色模式下 legacy 玻璃规则覆盖 `<textarea>` 形成内嵌深色方框的缺陷。
  - 全站声明 `-webkit-text-size-adjust: 100%`，手机端小猫 AI / 深入研究 / 抽屉搜索输入框锁定 `16px` 根治 iOS Safari 聚焦自动放大，并在 `#panelAiChat` / `#panelDeepThink` 范围拦截 `gesturestart` 防止误双指缩放（不触碰全局 `document.body` 及照片查看器）。
  - `.ai-thinking-panel` 补齐 `grid-template-columns: minmax(0, 1fr)`、横向裁切与 `13px` 稳定字号，根治思考过程长文本撑宽溢出右边缘及触发 iOS 字号膨胀；工具时间轴补齐左侧安全留白，防止报错三角图标在左缘被裁切。
- **`+` 菜单布局与开合动画、回复弹出动画（`js/ai-agent.js`、`css/ai-assistant-features.css`）**：
  - `+` 面板改为顶部固定标题区（`.ai-dm-sheet-head`：抓手条 + 居中「添加到对话」+ 对齐圆底关闭按钮）+ 独立滚动内容区 + 紧凑行高 + 「模型与更多」分区标签，不再把「学习模式」截断在卡片底边。
  - 手机端 `+` 面板改用原地轻弹入/弹收弹簧动画（首次打开先提交初始态确保首次点击即有平滑动效，关闭定时器 190ms 与 180ms 退场过渡对齐），彻底消除滑穿底部 Dock 及收起跳变。
  - 为用户发送气泡与小猫 AI 回复气泡增加 Muse / Dots / GrokBot 风格弹簧弹出动画（助手气泡仅在首次呈现正文时触发一次，不影响逐字流式与减少动态效果设置）。
- **深入研究可用性与联网工具修复（`js/ai-agent.js`、`render-api/search-providers.js`、`render-api/web-fetch.js`、`render-api/ai-knowledge-tools.js`、`render-api/server.js`）**：
  - `sendOnce` 补齐 `credentials: 'include'` 与 JSON POST 空对象体 `{}`；深入研究打开/新建/删后重建在 `/chat/new` 遇到非 401 瞬时失败时自动回退本地同格式合法会话号，不再卡在「新研究创建失败，请重试」。
  - `searchBingHtml` 改优解析 `<h2><a>`、自动解包 `bing.com/ck/a` 重定向并解码 HTML 实体，Bing HTML 异常或空结果时自动回退 Google/Bing News RSS；`searchWeb` 为 DeepSeek 自动截断 128 字符查询、放宽总预算至 20s 且不再把全源故障结果缓存 3 分钟；`news_gdelt` 遇 429/异常自动切换 RSS 新闻源（全失败时仍保留原错误语义）；`web-fetch.js` 为 `requestPinnedHttps` 补齐限额 `gzip/deflate/br` 解压并不再把临时 DNS 失败误标为 SSRF 拦截；`read_web_page` 收紧分段超时保证多级兜底稳定落入 45s 时限内。
- **测试与验证**：新增 `tests/cat-ai-polish-and-tools-2026-12-04.test.js`（已登记至 `scripts.test`）覆盖前端样式/动画/防缩放/深入研究与后端工具链；全局 Dock 与桌面侧栏零改动。

## 2026-12-04 全站操作震动反馈升级（支持 iPhone Safari 18+/26.5+ 原生开关触感与全链路补齐）

- **iPhone Safari 原生触感引擎（`js/core-utils.js`、`css/ui-shell.css`）**：
  - `window.XTJHaptics` 升级为双模式（`mode(): 'vibrate' | 'ios-switch' | 'none'`）：安卓/Chromium 继续使用 `navigator.vibrate()`，iPhone Safari（iOS 17.4+/18+/26.5+）启用 WebKit 原生 `<input type="checkbox" switch>` 触感通道；桌面端与旧版 iOS 保持 `none`（「暂不支持」）。
  - 针对设置页隐私/提醒、筛选「只看我的」、群聊设置等原生 `<input type="checkbox">` 开关动态启用 `switch` 属性（保留原生 `appearance: auto` 与 1×1 `opacity: 0; pointer-events: none`）；针对点赞、评论发送、发布帖子/照片、上传文件、设置开关、主题切换、小猫 AI `+` 面板/模型/思考程度/联网滑轨/上传/发送、聊天发送等按钮，仅在 iOS 开启态挂载透明 `<label class="xtj-haptic-overlay" for="xtj-ios-haptic-switch">`，由用户真实点按触发单一原生开关（兼容 iOS 26.5+ 屏蔽脚本 `.click()` 限制且不影响列表滚动）。
  - 通过 `inDirectTapTurn` 防止慢点击处理器重复触发；通过 `setButtonText`/`setButtonHtml` 与 `js/post-publish-progress.js` 原地保活遮罩，避免「发送中..」「发布中」「删除中..」「已开启」切文案时断开 `<label>` 激活；全局 Dock 与桌面侧栏完全零触碰。
- **交互细节修复与全链路补齐（`js/ux-features.js`、`js/profile-settings.js`、`js/theme-toggle.js`、`js/ai-agent.js`、`js/core-parts/04-posts-interactions.js`、`js/core-parts/06-chat-and-nav.js`、`js/photo-wall/story.js`、`js/photo-wall/upload-ui.js`、`js/chat-groups.js`、`index.html`）**：
  - 「我的 → 操作震动」开关在 iPhone Safari 启用：关闭时 `preventDefault()` 保持静音并即时撤除所有遮罩与 `[switch]`，开启时立刻触发一声原生触感确认；
  - 补齐行内/照片评论成功、私聊/闪图/群聊发送成功、设置页所有开关与减少原图预加载、主题切换、发帖/照片墙/聊天/小猫 AI 上传文件、小猫 AI 学习模式/深入研究/画布等触感反馈；
  - 修复 `#aiSelectPopup` 选项、`#aiPlusBtn` 与 `#themeToggle` 多余 `preventDefault()` / `pointerdown` 抢占 `setPointerCapture` 及瞬时移除节点导致 WebKit 拦截触感激活的问题，空内容/无效点击/重复选中当前项均保持静音。
- **测试与验证**：扩展 `tests/haptics-runtime.test.js` 与 `tests/haptics-browser.test.js` 覆盖 iPhone Safari `ios-switch` 全流程（并经 Linux Playwright WebKit `iPhone OS 26_5` 实测 `isTrusted: true` 开关激活；物理 iPhone 真机马达手感待用户真机验收）。

## 2026-12-04 小猫 AI 界面改版（Dots + Muse 薄荷版落地）

- **顶栏与左侧抽屉（`js/ai-agent.js`、`css/ui-shell.css`、`css/ai-assistant-features.css`）**：
  - 顶栏重构为 Dots 极简无边框布局：左上双横线菜单按钮、居中薄荷小猫吉祥物 SVG + `小猫`（手机端不再隐藏名称）、右上铅笔新对话按钮，并清理旧版 `ui-shell.css` 强硬的边框/图标掩码覆盖；
  - 历史会话浮层升级为左侧滑出抽屉（含实时搜索过滤、`+ 新对话`、`后台任务`、`学习模式`、`删除当前对话`、分组会话列表与底部账号栏），游客点左上角按钮亦可正常展开抽屉，手机端底部预留 Dock 避让空间，同时完整保留 2026-12-02 历史会话秒开缓存与点击直达契约。
- **纯净画布、对话气泡与内嵌卡片（`js/ai-agent.js`、`css/style.css`、`css/ui-shell.css`、`css/ai-assistant-features.css`）**：
  - 统一浅色（`#ffffff` + `#d9f1e6` 底部柔和薄荷晕染）与深色（`#0f1312` + `#123226` 晕染）画布及冷启动骨架色；
  - 恢复左灰（`#f1f3f2` / `#1b2220`）右薄荷（`#d3eedf` / `#1f4a39`）圆角对话气泡与 Dots 问候欢迎态，并将实时任务看板与交互画布卡片统一至 Dots 圆角卡片体系。
- **底部纯净输入条与 `+` 上滑面板（`js/ai-agent.js`、`css/ai-assistant-features.css`）**：
  - 不设多余底部 5 图标 Tab 栏，避免与全局 Dock 冲突；输入条统一为单胶囊（左 `+`、中输入框、右麦克风↔薄荷上箭头发送↔停止按钮平滑切换，输入新内容可随时打断当前流式回复）；
  - `+` 面板升级为「添加到对话」圆角卡片列表（`图片或文件`、`联网搜索`、`深入研究`、`任务模式`、`画布` + iOS 风格薄荷开关）配紧凑双行 `5 小时 / 本周` 额度条，并在下方衔接 `学习模式 / 模型 / 思考程度 / 搜索三档滑轨 / 自动化 / 语音对话 / 双模型对比 / 开通 Pro`，保留同步 `fetchAiQuota(true)`、独立挂 `root` 与 `contain: layout style paint`。
- **测试与验证**：新增双主题移动端 Playwright 回归测试 `tests/cat-ai-dots-muse-ui-2026-12-04.test.js`（登记至 `scripts.test`），并同步更新既有浏览器测试中因旧顶栏收口迁移的入口选择器；全局 Dock 相关文件零改动。

## 2026-12-03 小猫 AI 回复提速、+ 菜单掉帧根治、深入研究修复与 Agent 能力升级

- **小猫 AI 回复提速与主链路缺陷修复**：
  - `render-api/server.js`：`callDeepSeek` 取消工具轮整段缓冲（`deferToolRoundContent`），改用流式 DSML/协议前缀守卫 `relayContent`，V4 Pro 与看图对话恢复实时逐字流式推送，同时拦截拆分 DSML；补齐 `callDeepSeek`/`callDeepSeekViaResponses` 跨轮 `chatExtrasOff`/`safetyTitleOff` 持久化且仅首轮请求免费标题；补齐 VM 单测沙箱 `_chatExtras` 兜底修复 23 项基线回归；`/api/agent/chat/stream` 前置并行 `aiMemoryContextMessage` 与 `queryWeather`，收尾并行 `posts.insert` + 额度扣减，补齐 Responses 路径 `linkPrefetch.cards` 下发与 `tool_executor` 取消信号透传。
  - `render-api/ai-memory.js`：`contextMessage` 与列表读取将 `enabled` 开关与记忆读取并行化（保持 fail-closed）。
  - `render-api/ai-request-features.js` + `js/ai-agent.js`：普通聊天携带 `tool_routing: 'auto'` 正式启用 `ai-tool-router` 工具定义精简，显著降低日常对话输入 token 体积与首字延迟，同时保持裸 `work_mode: true` 向后兼容。
- **`+` 加号菜单开合掉帧根治（保留输入栏毛玻璃与即时额度拉取）**：
  - `js/ai-agent.js` + `css/ai-assistant-features.css`：将 `#aiPlusPanelShell` 移出带 `backdrop-filter: blur(32px) saturate(190%)` 的 `.ai-chat-input-bar` 改挂 `root` 下 `position: fixed; contain: layout style paint`，彻底消除动画每帧迫使父层毛玻璃重采样；滚动下沉到 `.ai-plus-panel-content`、批处理 `positionPanel()` 读写、去掉冗余 `offsetWidth` 与 `cover` DOM 插拔、`closePanel()` 消除 `.open/.is-closing` 来回切换并延迟重置子页、morph 期间异步额度回包借 `xtjMorph.defer` 避开动画中段重排。
- **深入研究板块缺陷修复与提速**：
  - `render-api/server.js` + `render-api/research-evidence.js` + `js/ai-agent.js`：`runResearchSubAgent` 接入原生 `web_tools` 与 `tool_executor`，真正回收搜索来源/查询词并推进看板搜索计数；修复 `gapRes` 未走 `researchCallParams` 导致第三方模型异常、并发 worker 断点写竞争（`_frontierSaveChain` 串行队列）及游客研究历史返回 `records` 与前端 `items` 字段不匹配；`enrichSources` 并发从 2 提升至 5、`mini` 档跳过冗余二次总结并收紧 Planner/Synthesizer 推理档位、前置复用 `researchGate.quota` 并并行化断点初始化与配置读取。
- **Agent 能力升级（对标任务模式与交互画布 / Muse）**：
  - `render-api/server.js` + `render-api/ai-agent-tools.js` + `render-api/ai-tool-router.js` + `render-api/ai-task-policy.js` + `js/ai-agent.js` + `css/ai-agent.css`：升级 `task_plan` 为带步骤状态/进度条/同 `plan_id` 原地刷新的「实时任务看板」；新增 `render_artifact` 工具与零同源沙箱交互画布（支持 HTML/CSS/JS 小应用、SVG 矢量图、Markdown 文档的预览/源码切换、全屏交互、复制与下载）；为 `rich_card` 清单增加可勾选交互、对比表增加一键复制 Markdown 表格。
- 新增 6 项回归测试 `tests/cat-ai-speed-jank-research-agent-2026-12-03.test.js` 并更新 `tests/ai-agent-tools-runtime.test.js`。

## 2026-12-02 全量安全、计费、并发与前后端深度审计修复

> 逐项核实全部 P0/P1/P2 问题后仅修复 100% 确认真实存在的缺陷（剔除所有误报并保留既有产品契约与红线，包括游客窗口、2× 计费口径、历史会话秒开、OSS 302 跳转、Dock 材质与动画）。

- **安全与权限（P0/P1）**：
  - `render-api/server.js` + `render-api/deepseek-balance.js` + `js/admin/admin.js`：`aiFilesAdminAuth` 支持有效 `xtj_admin_token` Cookie/Bearer；管理端余额上游 401/403 映射为 HTTP 502，登出清理同步清除 `TAB_KEY`，根治后台 AI Tab 401 踢出死循环；转义设备元数据 XSS。
  - `supabase/migrations/20261202000000_audit_p0_p1_db_fixes.sql`（已上线应用）：为 `ai_quota_windows`、`ai_scheduled_tasks` 开启 RLS 并撤销 `PUBLIC/anon/authenticated` 权限；补齐 `cancel_ai_user_pro`/`set_ai_user_pro`/`redeem_ai_invite_code`/`consume_ai_window_usage`/`xtj_create_comment`/`chat_list_conversations`/`chat_group_list`/`chat_group_action` 的原子与权限校验及 15 个外键索引。
  - `render-api/flash-photos.js`：闪照改为先执行原子 `dm_flash_viewed` 消费再 `res.send(bytes)`，关闭先发图后标记竞态。
  - `render-api/photo-access.js` + `render-api/web-fetch.js` + `render-api/search-providers.js`：分享页链接预览改用 `resolvePublicLinkTarget` + `requestPinnedStream` 消除 DNS Rebinding TOCTOU；SSRF 拦截后不再回退 Jina；跨域重定向剥离鉴权/Cookie；非公开帖 OSS 302 头收紧为 `private, no-store`。
  - `render-api/document-parser-worker.js`：按 ZIP 规范严格校验 EOCD 注释长度与记录数，拒绝伪装非 ZIP/非 OLE2 的 `docx`/`xlsx`。
  - `render-api/server.js` + `render-api/author-posts.js` + `js/early-feed.js`：游客 `/api/feed` 与作者帖子分页禁用游标绕过 10 条限制；服务端返回 `viewer_id`，前端核对身份一致后才写本地缓存；Cookie 解析改用 `Object.create(null)` 首个同名键优先。
  - `render-api/oss-sign.js`、`oss-cleanup.js`、`dm-media.js`、`body-budget.js`、`voice-model-assets.js`、`chat-features.js`、`server.js`：封堵 `posters/` 越权签名、签名配额失败退还、群头像归入 `dm-private`、压缩请求绕过体积上限、原型链键命中、拉黑后反应/已读绕过、头像归属校验与注销跨账号引用误删、举报封禁吊销 refresh token。
- **AI 核心、计费与稳定性（P0/P1/P2）**：
  - `render-api/server.js`：补齐 `/api/agent/chat` 缺失的 `guestWindow` 声明；修复 Responses API 跨轮状态变量作用域、400 回退 `tool_choice` 泄漏及 DeepThink 冗余 `noToolBody` 付费请求；修复 `workModeEnabled` 工作模式断搜与空正文漏计费；定时任务增加每用户上限（20）与额度扣减；优雅停机清理定时器并释放空闲连接。
  - `render-api/ai-file-ownership.js` + `render-api/ai-quota.js` + `render-api/ai-request-features.js` + `render-api/ai-private-data.js`：修复 `setIpResolver` 闭包失效；`isMissingRpcError` 仅按明确缺函数错误码判定且游客缺 RPC 不再 fail-open；同步私有摘要标记为 `**ai_agent_conv_summary**`。
  - `render-api/sandbox.js` + `render-api/sandbox-worker.js`：新增 Worker 线程异步执行 `runInSandboxAsync`（含并发闸门与硬超时），防止同步沙箱卡死事件循环。
  - `render-api/deepseek-tts.js` + `sse-write.js` + `static-compress.js` + `deepseek-web.js` + `deepseek-chat-extras.js` + `chat-transcription.js` + `voice-transcribe.js` + `image-ocr.js` + `responses-context.js` + `deepseek-files.js` + `ai-model-capabilities.js` + `research-native-parse.js` + `openrouter.js` + `mail-transport.js`：修复 TTS 提前写 `audio/wav` 头/背压/空流错误响应、SSE 注释预算与收尾刷盘、异步 JSON 压缩与 `Vary` 合并、`Asia/Shanghai` 日期星期、语音转写 CAS 重试持久化及上游响应体释放。
- **前端、样式、MCP 与工程脚本（P1/P2）**：
  - `js/ai-agent.js`、`js/ai-core/*`、`js/voice-transcription.js`、`js/media-cache.js`、`media-originals-sw.js`、`js/post-media.js`、`js/login-device.js`：修复拒答事件 `appendChild` 崩溃与残留段/思考节点、深页无搜索跳过 token 预检与竞态关页、切号 `/chat/cancel` 串发、BYOK 余额查询竞态与换行、会话列表后台刷新防吞点击、Markdown 协议相对反斜杠与 `id`/`name` 清理、流式渲染状态重置、位置共享防泄漏。
  - `js/core-parts/*`、`js/chat-groups.js`、`js/photo-wall/*`、`css/*`、`admin.html`：修复注销密码输错误踢登出、启动二次校验串号、`doLogout` 清理顺序与 `try/finally`、DM 发送 `sameSender` 误落 `catch`、`PATCH mark_read` 失败回滚、群聊重复 `mark_read`、照片墙 `skipMeta`/`photoFetch` 401 重试/预览关闭空指针、暗色主题 `!important` 覆盖与弹窗层级、移除 `admin.html` 多余 `</div>`。
  - `mcp-servers/*` + `.github/workflows/ci.yml` + `scripts/*`：加固邮件 HTML 循环清理与非回环 STARTTLS、图片输出悬空软链与 SVG 拦截、管理员解封/解禁/解黑高危闸门；CI 补齐全部 15 个 DB 测试；修复 `syntax-check.js` 对 ESM `.min.js` 检测、`check-build-consistency.js` 对 `core-parts` 拼装一致性校验及 `serve-static.js` HTTPS 代理。
- 新增 14 项回归测试 `tests/audit-fixes-2026-12-02.test.js` 并登记 `scripts.test`。

## 2026-12-02 全面补齐 DeepSeek 官方 API 能力接入（余额/模型元数据/TTS/ASR/OCR/title+安全/Files/Search）

> 依据官方文档 api-docs.deepseek.com（含 2026-11-13 全家桶公告 news261113）逐项接入。所有新能力均有环境变量开关/平滑降级，不破坏现有对话、联网、文件、朗读链路；Dock、游客无限免费、签名提交锁等红线未触碰。

- **API 余额查询（新增）**：`render-api/deepseek-balance.js`。管理员 `GET /api/admin/deepseek/balance`（站点 Key，45s 缓存）；登录用户 `POST /api/agent/deepseek/balance`（BYOK，Key 仅内存转发、不落盘不打日志）。管理后台 AI 设置页展示总额/赠金/充值/可用状态；小猫 AI 自定义 DeepSeek Key 弹窗新增「查询余额」按钮。
- **模型列表与元数据透传（完善）**：`server.js` 的 `extractDeepSeekModels()` 从只存字符串 ID 改为完整保留官方 `/models` 元数据（id/name/context_window/max_output_tokens/input_modalities/output_modalities/effort{supported_levels,default_level}/api_capabilities），经 `config.model.probe.metadata` 下发前端；`ai-model-capabilities.js` 对 deepseek 渠道优先读 `/models` 零成本确认视觉/思考能力，失败才回退收费探针。
- **TTS 音色与 WAV 流式（完善）**：`deepseek-tts.js` 改用官方原生 `format=wav` 直接流式透传（去掉全量读 PCM 再拼 44 字节头，降首字延迟与内存峰值）；文本上限 2000→9000 计费字符（官方 10000/64KiB）；完善 400 `Content Exists Risk`/413/429/503/504 错误码透传。前端新增音色切换（stella 海星女声 / tide 暗潮男声），持久化 `xtj_ai_tts_voice`，`serverSpeak()` 携带 `voice`。
- **官方 ASR + 独立 OCR（新增/替换第三方）**：`voice-transcribe.js` 接入官方 `/v1/tools/asr`（16-bit PCM WAV / Ogg Opus，≤8MiB≤120s；WebM/M4A 自动回退 Groq，`VOICE_TRANSCRIPTION_PROVIDER=deepseek|groq|auto`）；`image-ocr.js` 接入官方 `/v1/tools/ocr` 为优先引擎（purpose 在 file 之前，清洗 `<｜ref｜>/<｜box｜>` 坐标标记），OCR.space 保留备用回退。
- **Chatbot 配套参数（修复半成品）**：`deepseek-chat-extras.js` 纯函数模块。首轮新对话开启 `title:{enabled:true}`（官方免费）、解析 `response.title`/`delta.title`/`message.title` 经 SSE `type:'title'` 推前端更新会话标题；`safety_check:{level:'high'}` 从「仅联网」扩展到常规对话（400 自动降级保留）；拒答事件（`content_filter`/`refusal`）经 SSE `type:'refusal'` 推前端清空并替换文本；`safety_tokens` 纳入用量统计；Chat Completions 分支插入 `latest_reminder`（Responses 不支持，已隔离）。
- **Files API + Search API 补全**：`deepseek-files.js` 上传加 `expires_after[anchor]=created_at` + `expires_after[seconds]`（默认 30 天，`DEEPSEEK_FILES_EXPIRES_SECONDS` 可配，范围 3600~2592000），新增 `GET /api/agent/files/list` 与 `/api/agent/files/:fileId/meta` 管理员巡检路由，purpose 可选 `text_recognition`/`rich_layout_recognition`；`deepseek-web.js` 搜索透传 `ori_question`/`localization`，结果保留 `rerank_score`/`authority`/`site_icon`。
- 新增 17 项回归测试 `tests/deepseek-full-api-2026-12-02.test.js` 并登记 `scripts.test`。

## 2026-12-02 小猫 AI 历史会话「秒开 + 点得进去」（用户明确要求）

> 用户反馈：「点击历史对话框就应该立马全部给我显示出来」「点半天点击没有反应，一直都点不进去」。**本节覆盖此前「点击后先『加载中』再等网络」的历史会话交互描述**，维护时不要再按旧实现还原。

**根因（4 条）**

1. 点击「历史对话」先 `histBtn.disabled = true` + 文案「加载中」+ 空骨架，再**串行**等两次请求：`/chat/conversations`（15s）与 `await /chat/metadata/read`（10s），`.then()` 里才 `renderConversationListStyled()` → 长时间停在「暂无聊天记录」。
2. 关闭面板时 `S.conversations = []` 清空内存列表，每次重开都必须重走网络；内存缓存新鲜期仅 20s。
3. 会话条目 `openBtn` 点击首行 `if (S.sending) return;` **静默吞掉点击**（AI 回复中或 sending 状态残留时所有会话都点不动）。
4. CSS `.ai-conv-meta` 容器绘制在铺满整行的绝对定位 `.ai-conv-open` 之上，吃掉卡片下半部分点击；切换会话还 `await loadHistory()`（上一轮放宽为 16s + 2×18s 重试），无缓存时空白久等。

**改动（仅 `js/ai-agent.js` + `css/ai-agent.css`）**

- 新增按账号隔离的会话列表持久化缓存 `xtj_ai_conv_list_cache_v1`（`scopedStorage` + `owner` + `readAiAuthEpoch()` 双校验），`fetchConversations()` 成功与 `invalidateConversationListCache()` 时同步写入，最多 300 条。
- 点击「历史对话」：`hydrateConversationsFromCache()` → `openConversationListPage()` **立即渲染缓存里的全部会话** → `refreshConversationsInBackground(false)` 后台静默刷新，并**逐页自动补齐更早会话**（最多 5 页）。缓存只用于渲染，`_conversationsFreshUntil` 归零，不冒充新鲜。
- `fetchConversations()` 的 `await refreshConversationMetadata` 改为后台 `.then()`，回来只就地更新 `.ai-conv-title` 文本，不整页重建（避免动画重播 / 点击瞬间 DOM 被替换）；新鲜期 20s → 60s。
- 去掉按钮禁用与「加载中」；`_historyBusy` 只用于去重后台刷新，**不再吞用户点击**。无缓存且刷新确实失败时仍保留 `.ai-history-retry` 重试入口。
- `openBtn` 去掉 `if (S.sending) return;`（`switchConversation` 已自带 `abortCurrentRequest` + `_currentReqId` 作废，S2 防旧流污染，切换安全）。
- CSS：`.ai-conv-meta { pointer-events: none; }`，`.ai-conv-rename / .ai-conv-del / .ai-conv-export` 保留 `pointer-events: auto`。
- `switchConversation`：中断旧流后复位 `S.sending = false`（否则 `loadHistory` 的 `!S.sending` 分支跳过缓存/骨架绘制）；先用 `paintCachedHistory()` 同步呈现目标会话缓存，再 `loadHistory(...).catch()` **不 await**，切换立即完成、用户可马上输入。
- 新增 12 项静态回归 `tests/cat-ai-history-instant-2026-12-02.test.js` 并登记 `scripts.test`。

**注意**：上一轮（2026-12-01）为减少「加载失败」误报把 `loadHistory` 超时放宽到 16s + 2 次重试，逻辑**保留**，但通过缓存优先渲染把等待从用户感知里移除；不要再改回 10s，也不要恢复「点击先等网络」的旧交互。游客无限免费逻辑、Dock / dock capsule / 移动端 dock bar / 动画、签名提交锁均未触碰。

## 2026-12-01 小猫 AI 计费口径整体翻倍、工具调用纳入扣费（用户明确要求）

> **本节覆盖此前所有「V4 Pro 3× / 普通 1×」与 DeepSeek 官方单价的描述。** 维护时以本节为准，不要再按旧倍率/旧费率还原；历史章节仅作记录。

- **背景**：管理后台「模型估算」与 DeepSeek 官方账单存在差距，用户明确要求「额度可以多扣，但是不能少扣」——所有折算取保守上界。
- **模型倍率（消耗翻倍）**：`render-api/ai-quota.js`
  - 普通模型 `1× → 2×`：新增 `BASE_MODEL_MULTIPLIER`（env `AI_BASE_MODEL_MULTIPLIER`，默认 2）；
  - V4 Pro `3× → 6×`：`V4_PRO_TOKEN_MULTIPLIER` 的 env `AI_PRO_MODEL_MULTIPLIER` 默认值由 3 改为 6；
  - `getModelTokenMultiplier()` 返回 `BASE_MODEL_MULTIPLIER` / `V4_PRO_TOKEN_MULTIPLIER`；`computeBillableTokens()` 继续用 `Math.ceil` 向上取整，保证不少扣。
- **费率（¥ 估算翻倍）**：`render-api/deepseek-pricing.js`
  - `RATES` 三档单价整体 ×2：CNY `flash [1,.02,4]→[2,.04,8]`、`pro [4.5,.15,13.5]→[9,.3,27]`；USD `flash [.15,.003,.6]→[.3,.006,1.2]`、`pro [.66,.022,1.98]→[1.32,.044,3.96]`；
  - `PRICE_VERSION` 更新为 `deepseek-2026-12-01-2x`；**历史消息保留原有 `cost` 与 `price_version`，不回溯重算**（后台「今日/累计模型估算」读的是落库时算好的 `meta.usage.cost`）；
  - 管理员通过 `DEEPSEEK_*_PRICE_PER_1M` 显式指定的单价**仍按原值生效**，不二次翻倍（显式配置优先）；
  - 第三方联网搜索成本仍由 `render-api/deepseek-web.js` 独立按 `0.005 CNY/次` 计价（`web_usage.estimated_cost`），不受模型费率影响。
- **工具调用纳入额度扣费**：`render-api/ai-quota.js`
  - 新增 `TOOL_CALL_TOKEN_COST = 1000`（env `AI_TOOL_CALL_TOKEN_COST` 可配，设 0 可关闭）；每次工具调用额外计扣 1000 token；
  - 次数取 `usage.tool_call_count`（`server.js` 在 9399 / 10649 行写入，`deepSeekPricing.estimate()` 展开保留该字段），也允许 `options.tool_call_count` 显式指定；
  - 新增 `computeToolCallTokens()` 与 `computeTotalBillableTokens()`；`recordUsageBySubject()` 与 `recordLegacyUsage()` 两个扣费入口统一改用后者，`p_tokens` = 模型 billable token + 工具调用 token，至少 1；
  - 该附加 token **只计入用户额度窗口，不计入 ¥ 模型估算**（模型估算只反映服务商模型账单）。
- **展示同步**：`js/ai-agent.js` 额度卡由 `V4 Pro 3×` 改为 `V4 Pro 6×`（title 注明普通 2×、工具另计）；`render-api/ai-agent-tools.js` 的 `my_ai_quota` 文案改为「普通模型 2× / V4 Pro 6× / 每次工具调用额外扣 N token」，默认值兜底同步为 6 / 2 / 1000；`limits()` 新增 `base_model_multiplier`、`tool_call_token_cost` 供前端与工具读取。
- **不变项（勿误改）**：`features.pro_multiplier: 10` 是 Pro 会员**额度上限**为免费档 10 倍，不是模型计费倍率；免费用户第三方网页搜索仍是**默认 10 次/天**（`AI_FREE_SEARCH_DAILY`），Pro 无限，邀请码可自定义，用尽后仍可用模型内置 `web_search`；游客无限免费逻辑、Dock / dock capsule / 移动端 dock bar / 动画、`closeAnnouncementModal`、P1-54 签名提交锁一律未动。
- **契约测试同步**：`tests/ai-quota-dead-code-round2-audit.test.js`（6 / 2 / 30）、`tests/quota-and-photo-preview-2026-11-29.test.js`（12000）、`tests/seven-fixes-2026-12-01.test.js`（fixture 6 / 2 / 1000）、`tests/deepseek-web-runtime.test.js`（9.608 / 19.216 / 68.52 / 10 / 82，显式 env 覆盖仍 0 / 5）。
- 新增回归测试：`tests/cat-ai-billing-2x-2026-12-01.test.js`。

## 2026-12-01 管理后台 AI 提速、小猫 AI 看图/全站生态打通、聊天新消息条、三点菜单与按需原图

- **管理后台 AI 管理（智能体设置 / 用户对话记录 / 邀请码）加载失败与卡顿修复**：
  - `render-api/server.js`：补齐遗漏的 `DELETE /admin/ai-agent/invite-codes/:code` 与 `POST /api/admin/ai-agent/avatar` 的 `{ failOpen: true }`；已鉴权的 `failOpen` 只读 `GET` 跳过同步持久化 `posts` 表限流写入（由 `verifyToken` + 本地限流兜底）；`checkPersistentRateLimit` 增加 2.5s 数据库超时、20s `failOpen` 故障冷却、修复 `atomic_increment_rate_limit` JSON/bigint 碰撞导致假 429 的问题，且库不可用时不再向 `posts` 表追加 `logAttack`；`usage-summary` 与 `users` 共享 20 秒窗口缓存与并发请求合并；`conversations` 去掉未使用的 `content` 字段读取；`invite-redemptions` 缓存旧列降级并将 N+1 逐人额度查询替换为 `aiQuota.getQuotaBatch` 3 次批量 `.in()` 查询。
  - `render-api/admin-audit-trail.js`：`readFailOpen` 敏感只读查询超时收敛至 `<=1200ms` 并增加 30 秒故障冷却，响应阶段改为后台异步回写完成态（不阻塞 `res.json`、不给只读请求附加误导性的 `audit_pending` 告警）；所有写操作保持严格同步 fail-closed。
  - `js/admin/admin.js`：打开或刷新 AI 管理 tab 时不再阻塞等待 `/admin/data` 全量帖子/评论/点赞；切换 AI 子页签立即通过 `AbortController` 取消前页在途请求；`邀请码` 改用 `Promise.allSettled` 独立容错渲染三块卡片并补充重试按钮；修复会话列表多余 `</div>` 标签。
- **小猫 AI 发图先显示「正在查看照片…」**：`js/ai-agent.js` 与 `render-api/server.js` 在发送含图片附件的消息时先展示「正在查看照片…」（思考开启与关闭均生效，纯图片不闪烁「正在解析文件…」），待模型真正吐出思考内容或回复正文后再平滑切换至思考计时与回复流，同步更新所有中断/空泡占位判定。
- **帖子评论区 `@小猫` 看图识人准确度优化 + 开启低思考**：`render-api/cat-post-images.js` 为帖图增加 `detail: 'high'`；`render-api/server.js` 对带图评论开启 `thinking_mode: 'low'`（`max_tokens: 2048`，带「带图关思考 → 纯文字」两级降级）、在 `getCatPostContext` 抽取帖子纯文本、对「这是谁」等纯指代提问跳过盲目联网搜索，并细化规则允许准确识别公众人物/明星/知名作品。
- **小猫 AI 打通全站生态与个人额度**：新增 `render-api/ai-site-ecosystem.js` 并在 `ai-agent-tools.js` / `ai-tool-router.js` / `ai-task-policy.js` / `server.js` / `js/ai-agent.js` 接入 `my_ai_quota`（实时双窗口额度、搜索次数、V4 Pro 3× 倍率与本人近期估算花费）、`inspect_site_content`（站内帖子/照片及 `/share/photos/...`、`/share/posts/...` 分享链接鉴权直读与看图识别）、`my_site_overview`（本人资料、私信联系人、已加入群聊与统计）及扩展 `site_navigate`；在主聊天中直接粘贴站内照片/帖子分享链接时，服务端鉴权后自动将预览图送入主视觉轮直接看图。
- **聊天页「↓ N 条新消息」胶囊定位与宽度修复**：修复全局共享玻璃按钮重置规则（特异性 `(0,2,0)`）的 `position: relative` 覆盖 `.chat-jump-latest` 导致私聊新消息提示撑满整行并压在语音气泡上的问题，在 `css/style.css` 与 `css/chat-groups.css` 统一为紧凑右对齐悬浮胶囊，并在 `js/core-parts/06-chat-and-nav.js` 按 `.chat-input-area` 实际高度动态定位。
- **修复帖子三点菜单与「个人动态」弹窗重叠**：在 `js/core-parts/04-posts-interactions.js` 增加捕获阶段 `pointerdown` / `click` 与 `Escape` 监听（先于头像 `event.stopPropagation()` 关闭菜单），并在 `openModal`、`openUserProfile`、`openPostDetail`、`switchDockTab` 打开前立即关闭残留三点菜单。
- **照片预览改为 50% 透明「查看原图」按需加载并提升加载稳定性**：`js/photo-wall/preview.js`、`js/photo-wall/preview-hotfix.js`、`css/photo-preview.css` 打开照片时展示预览图与 50% 透明度「查看原图」按钮（不再自动下载原图以节省流量）；按钮改用 `left:0; right:0; margin:0 auto; transform:none !important` 独立居中并锁死触控态样式，彻底消除点击时受全局按钮 transform / opacity 跳变和 250ms 延迟导致的闪现；点击后立即无缝切换为樱花体积进度条，以真实字节进度（如 `2.4MB / 10.0MB`、`320KB / 640KB`）取代「原图加载中…」静态文字，取消 `clip-path` 遮字；同步修复 `re()` 4 秒重载竞态、缩略图失败自动重试与原图兜底、原图失败保留预览不破图、`watchOriginal` 401/403 刷新会话重试、LRU 驱逐同步清理已吊销 `blob:` 缓存，以及错误态自动清除樱花进度条。
- **线上 Supabase 数据库迁移与索引/限流根因修复**（已应用至生产项目 `ithowxqignlhkwaykglt`，归档于 `supabase/migrations/20261201000000_admin_ai_perf_and_rate_limit_fix.sql`）：
  - 排查并修复线上长期导致「安全限流服务暂不可用」的数据库根因：补建缺失的 `idx_rate_limit_posts_actor_key_unique`（先去重历史 `__rate_limit__` 行），并修复 `atomic_increment_rate_limit` 首次 `INSERT` 未写 `updated_at` 导致第 2 次命中重算为 1 的边界问题；
  - 线上建齐 5 条管理后台 AI / 审计 / 邀请码 / 会员性能索引（`idx_posts_ai_agent_msg_created`、`idx_posts_ai_agent_msg_user_created`、`idx_posts_admin_audit_created`、`idx_ai_invite_redemptions_redeemed_at`、`idx_ai_user_membership_plan_updated`）并刷新统计信息；
  - 补齐线上漏跑的 `20261116000000_security_audit_db_fixes.sql`（修复 `xtj_create_comment` 的 `search_path` 与 `chat_group_detail` 仅管理员可邀请时的 `qr_token` 泄露），并收回 `anon`/`authenticated` 对 `consume_ai_window_usage` 与 `get_ai_window_quota` 的 `EXECUTE` 权限（Supabase Security Advisors 降至 0 WARN / 0 ERROR）。
- 新增综合回归测试：`tests/seven-fixes-2026-12-01.test.js`。

## 2026-11-29 前端帖子板块与照片墙全量深度审计修复

- **照片墙上传、分页、图片队列与互动修复**：
  - 修复上传失败后点击「重试失败项」或对账触发 `/api/photo/cleanup` 永久 403 死锁：`js/photo-wall/upload-ui.js` 在清理成功或存储前明确拒绝时清空 `job.storagePath`；`render-api/photo-ownership.js` 新增 `inspectPhotoUploadOwnership`，`/api/photo/cleanup` 对同用户同 `upload_id` 已清理状态（`status === 'cleanup'`）或未落盘不存在对象返回幂等 `200`，并容忍 15 分钟客户端时钟超前；低频重试队列遇永久 `400`/`403` 或超 14 天自动出队，不再死循环。
  - 修复 SWR 缓存首屏期间无限滚动永久卡死在红色「当前页没有可显示照片，点击继续加载」横幅：`js/photo-wall/data.js` 的 `hasMorePhotos()` 改为要求 `firstPageLoaded && more`；`js/photo-wall/render.js` 在签名缓存命中时同步挂载/卸载底部哨兵，并在 `doLoadMore` 校验 `sentinel.isConnected`。
  - 修复服务端 `/api/photo/upload` 对 AVIF（`sharp` 报 `format: 'heif', compression: 'av1'`）与 HEIC（`format: 'heif'`）100% 误拒 400 的格式规范化 bug；修复 `/api/photo/status` 漏查 `user_name`/`views`/`actor_key` 且 `>30` 文件分支未过 `photoPayload()` 泄露私有桶 URL；删除/清理照片时同步清理落盘 WebP 缩略图（`photos/thumbs/<sha256>.webp`）。
  - 修复快速滚动时照片墙并发队列因 `loading="lazy"` 离屏不发请求而被 4 张卡片死锁 30 秒（`requestOriginal` 置 `img.loading = 'eager'`）；修复 `initPhotoWall` 初次加载失败后误标 `initialized = true` 锁死错误页且切回不触发 10 分钟 TTL 补刷；修复登出未清理上传结果与待传草稿、切离照片墙重复关闭抽屉冲掉失败重试入口、双击照片墙 Dock tab 重复拉接口并误报「刷新完成」；修复相册详情删图未刷新顶部计数/清空最后一张白屏、消失分组回退漏加 `.pw-album-overview`、图片失败重试未恢复骨架与缓存破坏参数、`retireRecentPhoto` 吊销 blob 前先换回远端图；修复 `js/photo-wall/preview-hotfix.js` 缩放旋转后平移越界及旋转态关闭动画比例失配。
  - 修复 `js/photo-wall/story.js` 令牌/登录态代次变化后点击「互动暂未加载，点击重试」因 `storyAuthEpoch` 过期而丢弃 200 响应的问题，并在 `auth-ready` 后自动补拉互动、跳过未登录态无效 401 预加载。
- **帖子板块交互、弹窗、权限、搜索与安全修复**：
  - 修复 `js/core-parts/01-bootstrap.js` 中 `normalizePost()` 二次归一化不幂等的重大 P0 缺陷（首轮将 `__xtj_post_v2__` JSON 解包成纯文本后，后续 `canViewPost` / `renderPostCard` / `openPostVisibilityModal` 再次归一化会丢弃 `_contentMeta`、`visibility_mode`、`visibility_users`、`edited_at` 与 `thumbs`，导致受众定向帖对被授权接收者在前端被过滤隐藏、卡片误显示「私密」且重开权限弹窗丢失已选名单）。
  - 修复在 `#postDetailModal` 内点击任意头像（或从 `#postStatsModal` 跳转资料卡）触发的全站 UI 冻结死锁：`openUserProfile` 先通过 `closeModal` 关闭 `#postStatsModal`（并补齐 `window.closePostStatsModal`）与 `#postDetailModal`，修复 Emoji 用户名首字 `.charAt(0)` 拆代理对乱码。
  - 修复 `render-api/server.js` 中 `loadPostToolPost` 仅检查 `media_type.indexOf('__') === 0` 而漏过 `**ai_agent_conv_summary**` 等 `**` 系统行的问题，改为统一使用 `!isNormalPost(post)` 并在写入会话摘要时显式标记 `visibility: 'private'`。
  - 修复滚过超过 60 条评论（或已展开完成）的帖子卡片时自动评论展开观察器误触发并强行弹出 `#postDetailModal` 的问题：仅对「展开其余」按钮加 `data-expand-mode="expand"` 观察，并确保自动展开永不调用 `openPostDetail`。
  - 修复帖子权限保存后卡片 `.post-badge-stack` 与 `postInfoCache` 未更新、`#postDetailModal` 与作者动态页把受众定向帖（`仅谁可见` / `仅谁不可见`）误标为「公开」、权限选人弹窗仅拉前 100 人且不查服务端 `?q=`（后端 `/api/users/directory` 新增 DB `.ilike` 过滤，前端新增 220ms 防抖远端搜索）。
  - 修复 `#postDetailModal` 内点赞后「点赞用户 N」计数差 1、详情弹窗内 `@小猫` 状态/重试按钮/AI 回复仅作用于背景 `#feed` 而不同步至详情弹窗、置顶不在 `feedAllPosts` 中的旧帖丢失图集与统计且未同步取消置顶帖至作者动态、举报弹窗遗漏仅在详情/作者动态中的帖子及旧 AI 检测 `.catch` 覆盖新结果、删评 `deleteFeedComment` 未取消小猫 AI 任务与刷新统计、删帖残留 `postInfoCache` 与跨作者动态缓存、登出残留草稿预览、`@小猫` 候选浮层移动端 `touchend` 穿透与视口底部裁切、`refreshPostDetailIfActive` 被 `resetCommentModalState` 误清 `activePostId` 失效、无 MIME 文件发布跳尺寸读取、`captureThumb` 缺超时、`early-feed.js` Emoji/实体首字错乱。
  - 修复后端 `render-api/post-meta.js` 将 10–18 张图集帖子缩略图截断为 9 张（改为与 `MAX_POST_IMAGES = 18` 对齐）、`render-api/post-views.js` 受众定向帖浏览记录字段/键名与 `record_post_view` 不一致、`POST /api/post/update` 同传 `content` 与 `visibility` 漏清受众元数据、`GET /api/feed?q=...` 在 `visibility=public` 下混入 `unlisted` 且合并截断时未重算 `nextCursor` 导致跨页丢帖。
- 新增回归与运行时测试：`tests/posts-and-photowall-audit-2026-11-29.test.js`。

## 2026-11-29 照片预览修复与小猫 AI 双额度重构及扣费精准化

- **全屏照片预览「照片详情（i）」统一为通透半透明（消除开合模糊跳变）**：`xtjMorph` 打开动画期间临时关闭 `backdrop-filter`，动画落定后恢复 `blur(22px)` 导致「弹出时透明、停下后骤然变糊」；现将 `css/style.css` 与 `css/photo-preview.css` 中 `#photoPreviewOverlay .pp-info-modal-content` 统一为 `rgba(14, 19, 27, 0.48)` + `backdrop-filter: none`，帖子图与照片墙预览在浅/深色模式及动画全周期保持一致通透质感。
- **修复照片墙全屏预览半透明卡死并透出底层整站页面**：根因为 `js/photo-wall/preview.js` 旧指针监听在 `preview-hotfix.js` 已接管时仍在运行，触摸 `.pp-info-modal` 遮罩时未 `return` 而误触发旧下拉关闭并向 `#photoPreviewOverlay` 写入内联 `style.opacity`（约 0.5），松手关闭信息窗后未复位且热修复仅重置 CSS 变量 `--pp-overlay-opacity`；现让旧监听在热修复接管后直接让位并修复独立模式遮罩早退，同时在 `js/photo-wall/preview-hotfix.js` 各重置/关闭/取消入口显式清理内联 `root.style.opacity` 与 `transition`，并修复拖过控件时中断活跃手势的问题。
- **修复小猫 AI token 与双窗口额度计算、扣费失真及同步滞后**：
  - 修复 `render-api/server.js` 中 `getEffectiveQuotaForContext`、`enforceAiChatAccessForContext`、`recordAiTurnUsageForContext` 全部三处**参数错位 bug**（此前漏传 `userName` 导致登录用户被当游客查额、流式对话把 `usage` 当成 `userName` 传入并仅按兜底扣 **1 token**、跳过 V4 Pro 3× 倍率、游客 IP 3× 上限与字段名 `window_5h_remaining`/`window_week_remaining` 错配，且未跳过已预扣的第三方搜索计数）；补充 3 次扣费重试与 `recordAbortedStreamUsage` 的 `quotaCtx` 透传。
  - 修复 `/api/agent/chat/stream` 缺失 `stream_options: { include_usage: true }` 且在收到 `finish_reason` 时立即 `break` 丢弃上游末尾 `usage` 帧的问题，改用 `foldRoundUsageIntoStream()` 按轮次无重复精确累加（含缓存命中与推理 token，并在 `finish_reason` 后短促等待尾包不阻塞收尾）；同步修复 `callDeepSeek` 丢弃 `reasoning_tokens` 及 `normalizeQuotaPayload` 在额度禁用（`0`）/无限（`-1`）时的百分比计算。
  - 修复前端 `js/ai-agent.js` 中 `applyQuota` 字段拼写错误（`window_7d_reset_at` → `window_week_reset_at`）、引入单调序号 `S._quotaSeq` 防止在途旧 `/quota` 响应回滚 SSE `done` 刚下发的最新额度、允许 `fetchAiQuota(true)` 绕过非强制去重，并在流中断/超时/取消及深入研究结束或中止后自动补刷额度。
- **重构小猫 AI 双窗口额度卡 UI**：移除 `#aiQuotaWeekWrap` 临时 DOM 拼接与冗长括号文案，改为原生双进度条卡片（头部 `AI 额度` + `V4 Pro 3×` 激活态标签 + 档位徽章，5 小时滚动窗口倒计时与本周周一重置双行表格式数字对齐，底部独立搜索额度状态条），在 `css/ai-agent.css` 与 `css/ai-assistant-features.css` 统一浅/深色配色并恢复警告/危险色与有消耗最小可见宽度。
- 新增回归与运行时测试：`tests/quota-and-photo-preview-2026-11-29.test.js`。

## 2026-11-28 八项交互、深色视觉统一与加载速度优化

- **小猫 AI 保留底部导航栏 & 修复冷启动白底白字骨架屏**：`window.__xtjOpenAiChat` 在冷启动阶段即把 `#panelAiChat` 归位至 `.app-container` 同一堆叠上下文（与 iOS `html.xtj-ios-viewport` 下底部 Dock 保持一致层级），并改由 CSS 类 `.ai-chat-skeleton` 跟随浅/深色主题（深色 `#0b0b10`）且为底部 Dock 预留 92px 底部空间；模块加载完成后若仍停留在 `ai-chat` tab，改走 `__xtjOpenAiChatFromDock()` 保持 Dock 模式；同步收敛深色模式下小猫 AI 顶栏/底栏为中性暗色。
- **修复聊天「发起群聊」弹窗彻底卡死且点透到底层页面**：根因为 `js/core-parts/07-final-overrides.js` 焦点生命周期守卫对 `.grp-sheet` 错误要求 `.open` 类，导致所有群聊抽屉打开即被置为 `inert = true`；修复守卫判定、在 `js/chat-groups.js` 补充 `open`/`closing` 状态并暴露 `closeSheets`，且切离聊天 tab 时自动关闭残留群聊抽屉。
- **帖子权限弹窗精修升级**：重构 `#postVisibilityModal` 为磨砂玻璃质感弹窗，配备 4 枚矢量图标圆角徽标、圆形首字母头像、带图标一体式透明搜索框与发光选中高亮，兼顾浅色与深色模式。
- **深色模式聊天（群聊 / 私聊 / 聊天记录 / 弹窗）色差统一 & 聊天记录重排**：将 `#panelChat`、`#dockChatContainer`、`#groupChatView`、`.chat-header`、`.chat-input-area`、`#chatHistoryPanel` 及深色对话框统一至站点主暗色 `#0b0b10` / `#141720`，彻底消除深绿底与外框色差并修复私聊返回箭头尺寸对比度；重排聊天记录面板为规整 2×2 筛选 + 清晰左文右图卡片（移除重叠的绿色胶囊按钮与杂乱蓝字链接）。
- **全屏照片预览「照片详情（i）」改为约 50% 半透明磨砂**：在 `css/style.css` 与 `css/photo-preview.css` 同步覆盖原 96% 不透明深色规则，帖子图与照片墙预览均统一为 `rgba(14, 19, 27, 0.48)` + `blur(22px)`。
- **「我的动态」底部「查看更多」去除胶囊样式**：剥离全局玻璃胶囊样式及伪元素，改为顶部分割线 + 居中静默纯文字链接。
- **首屏加载速度优化**：新增零依赖 `render-api/static-compress.js`（Brotli/Gzip 静态资源内存缓存 + JSON 响应压缩，自动跳过 SSE/Range/二进制媒体，`core.min.js` 体积降约 74%，`style.min.css` 降约 83%）；将 `index.html` 中 5 个照片墙脚本从高优先级 `preload` 降级为 `prefetch`，避免冷启动时抢占首屏核心资源连接。
- 新增端到端与服务端回归测试：`tests/ux-qa-2026-11-28-round2.test.js`。

## 2026-11-28 六项线上复核问题修复（聊天图标 / 群头像 / 锐评 OSS / 权限 UI / 小猫 AI 重叠 / 已读同步）

- **聊天顶栏图标与残留入口清理**：`#chatGroupCreateButton`（发起群聊）SVG 改为双人轮廓 + 加号图标；同步更新 `#dockChatSocialBtn`、联系人搜索 Tab 与建群空态按钮文案，贴合“发消息自动加好友”交互。
- **群聊自定义头像（私密桶直存、免 SQL 迁移）**：新增 `POST /api/groups/:id/avatar`、`DELETE /api/groups/:id/avatar` 并在列表/详情/扫码预览返回短时签名 `avatar_url`，仅存 `dm-private` 私密桶（绝不走 OSS/公开），`sharp` 统一裁剪为 256×256 JPEG；建群弹窗与群设置页支持群主/管理员上传、更换、恢复默认头像并实时广播更新。
- **帖子「锐评 AI」与评论区 `@小猫` 修复 OSS 图片 + 透传真实报错**：`render-api/post-critique.js` 与 `render-api/cat-post-images.js` 识别直传阿里云 OSS 的帖子图后直接透传已校验公网地址，不再错误调用 Supabase `createSignedUrl`；`/api/agent/post-chat/stream` 与前端 `runPostAiRequest` 透传可读中文报错（保留空流兜底）。
- **帖子权限弹窗视觉精简**：重构 `#postVisibilityModal` 为原生克制分组表单（白/深灰中性底、细分隔线、右侧勾选指示、扁平保存/取消按钮，移动端底部抽屉），收敛帖子卡片可见徽章视觉强度。
- **小猫 AI 冷启动与移动端页面重叠修复**：将 `#panelAiChat.ai-secondary-panel` 固定全屏不透明样式与全视口 `body.xtj-ai-page-open #dockPanels { visibility: hidden; pointer-events: none; }` 写入首屏常驻 `css/style.css`，`__xtjOpenAiChat` 显示骨架时立即加 `xtj-ai-page-open` 并在中止时清理。
- **私聊 / 群聊查看后未读同步修复**：私聊标已读立即失效 `fetchDmListShared` 3 秒共享缓存、支持 `updateUnreadBadge(true)` 绕过 5 秒节流、返回列表时不再跳过刷新；将 `PATCH /api/chat/social/conversations/:peer { action: 'mark_read' }` 从 `else` 互斥分支解耦，确保同时清除 `manual_unread_at` 与 180 条窗口外未读；群聊进入未读会话立即上报已读，且离开群聊时强制 flush 待发已读回执。
- 新增回归测试：`tests/bugfix-2026-11-28-six-fixes.test.js`，扩展 `tests/post-critique-runtime.test.js`。

## 2026-11-28 全站四板块审计修复 + 帖子权限管理 + 聊天发消息自动加好友

- **四板块全面审计与修复（帖子 / 小猫 AI / 照片墙与预览 / 聊天与群聊）**：
  - **小猫 AI**：修复 Markdown HTML/实体编码 XSS 漏洞与无头降级标签清洗顺序；修复流式渲染快路径闭合标签校验与后台标签页 `drain()` 卡死；修复服务端 TTS 临时错误永久禁用、SSE 缓冲区解析与无提示中断、多轮请求身份/会话竞态。
  - **照片墙与预览**：修复分页排序边界、删除后缓存与预览同步、预览图缩放与工具栏兜底、非当前面板恢复时无谓重拉、视频/单图预览按钮显隐。
  - **帖子板块**：修复评论展开失败与换号状态残留、早加载 `early-feed` 切换账号与刷新竞争、音乐卡片解析负缓存与播放切换、列表缓存属主校验、置顶/删除后同步清理 `early-feed` 缓存与作者页状态。
  - **聊天与群聊**：修复群聊与私聊切换双高亮及后台轮询误标已读、历史上下文过滤本地已删消息、编辑完成后继续排空发送队列、推送 409 自动换发端点、群聊路由参数与事件清理、切换账号清理 `dmUidHash` 缓存。
- **帖子发布后权限管理（用户明确要求）**：
  - 在任意类型帖子（文字、音乐链接、网页链接、图片、多图、视频、音频）卡片与详情的「•••」工具菜单中为帖子作者新增「**权限**」入口，弹窗支持切换「公开 / 私密 / 仅谁可见 / 仅谁不可见」，并支持搜索多选站内已注册用户（`GET /api/users/directory`、`POST /api/post/visibility`）。
  - 后端全链路强制隔离（`/api/feed`、`/api/post/detail/:id`、`/api/post/detail/:id/relations/:kind`、`/api/post/:id/media/:position`、`/api/uploads/media`、`/api/post/comment`、`/api/post/like`、`/api/post/view`、`/api/author-posts/:userName`、`/api/profile/records`、`/api/stats/snapshot`、`/api/post/media/batch`、`/api/agent/post-tools`、AI 站内搜索与 `/share/posts/:id`），并向非作者剥离受众用户名单（`render-api/post-visibility.js`）。
- **聊天发消息自动单向 / 双向加好友（用户明确要求）**：
  - 移除私聊“先手动加好友”门槛：任意已登录用户可直接向未拉黑的注册用户发送私信或闪图；首次发送后对方自动加入发件人的好友列表（标为单向好友，对方列表中暂不出现）；对方回复消息后双方自动晋升为互为好友（落库 `chat_friendships`）。拉黑拦截与群聊“仅拉互为好友”保持不变。
- 新增回归与实测用例：`tests/audit-2026-11-28-fixes.test.js`、`tests/post-visibility-and-auto-friend.test.js`。

## 2026-11-27 第二轮审计修复（用户反馈 · 合并 fix/audit-round2-20261126）

**范围与结果**

- 2026-11-26 深夜用户反馈后做了第二轮审计，7 路并行，共 45 项（11 高危 / 24 中危 / 10 低危），报告在 `~/workspace/xtj-audit/XTJ-第二轮审计报告-2026-11-26.md`。本次修了 25 项，2 项复查为误报，20 项未修（需用户在 Supabase 操作、需用户定夺、需真机验证或设计如此）。
- 45 项里只有 2 项是上一轮合并引入的回归，两个都是小猫 AI 的高危，这次都修了；其余全是合并前就有的老问题。

**修了的 25 项**

- 点-1：Dock 与 AI 面板失同步导致全站冻住——切 tab 收面板时以 `__xtjAiChatActive` 为准，不只认 `currentDockTab`。
- 点-2：A-H1 看门狗误杀长静默思考——绝对超时 300s 改回 1800s 与服务端对齐，idle 阈值 45/120s 放宽到 120/300s。
- 点-3：A-H2 发送前补历史最多串行拉 25 页拖慢首字——非托管最多 2 页 + 1500ms 预算。
- 点-4：二级页 owner 注册时传面板元素，stale 清理可回收漏关的 body 锁。点-5：`xtjMorph.abort()` 关闭动画时仍执行 `hide()`，避免“可见 + inert”死锁。点-6：`patchInnerHTML` 内容没变时跳过全量解析与 diff。
- 额-2：没拿到额度时显示“加载中”并重拉，不再显示 0/100k、0/1M、0/10 的假默认值。额-3：拉取失败记标记，面板区分“加载中”与“加载失败”。额-4：`applyQuota` 改三层合并，无限额度不再被后到的有限值覆盖。额-7：删 `ai-quota.js` 两处死代码。
- 聊-2：建群选人空态加“去添加好友”入口。聊-3：好友变动后失效建群缓存。聊-7：好友关系查不到时放开输入框，由服务端裁决。聊-8：成员非法报 `invalid_members`（超 999 人仍是真超员，报 `group_full`）。聊-9：联系人滑条只在真正拖动后才压 400ms 点击。
- 重-1：照片墙数据没变时跳过网格重建。重-2：并发非 force 渲染不再排队第二遍。重-3：骨架检查只看视口附近未完成卡片。重-4：列表缓存 TTL 20s 放宽到 60s。影-2：`finishImg()` 直接藏骨架，不只依赖 CSS 兄弟选择器。
- 预-1：预览打开动画加 600ms 强制收尾守卫。预-3：工具栏收敛成右下角横排，按钮加 inline 兜底。预-4：fit 缓存含旋转角，旋转后重算。
- 定-5：任务列表加载失败显示错误态 + 重试，不再冒充空列表。定-6：启动时探查任务表，缺表告警（含迁移文件名），表正常才打“已启动”。
- 新增 14 个回归测试，已注册进 `npm test`。

**复查为误报的 2 项**

- 影-1（照片墙白带成因）：浅色占位图 0.25 透明度叠在深色骨架上的机制不成立——骨架是不透明的、位于占位图之上，且加载前会先把 src 换成真图。白带的真实成因仍未证实，需用户截图 + 主题信息再定位。
- 重-5（SW 不缓存媒体）：`chat-notifications-sw.js` 首行就引入了带完整 fetch 处理器的 `media-originals-sw.js`，SW 确实拦截媒体请求。

**未修的 20 项（需要用户）**

- Supabase 操作：定-1 执行 `20261114000000_ai_scheduled_tasks.sql`（定时任务表）；额-5/额-6 核查 `20261119000000_ai_dual_window_quota.sql` 是否执行；聊-4 核查 5 个好友/群聊 RPC 是否存在；聊-5 搜用户改模糊匹配后重跑迁移。
- 需定夺：聊-1 建群选人范围、额-1 游客额度显示“无限”还是影子记账、定-7 天气是否接站内模块、定-4 游客归属是否改 cookie。
- 需真机/现网验证：聊-10、预-2。设计如此：定-2/定-3、聊-6、额-6 回退、重-6；信息：定-8、重-7。限幅未做：点-6 深层重构、预-1 单负责人动画重构、影-3 样式合并、重-1 相册视图分支签名。

**验证**

- 合并后构建、语法检查、构建一致性检查全过；新老审计回归测试 172/177 通过，剩下 5 项（B-02 两项、B-05、照片下载取消两项）与基线完全一致，是本机无 Chromium 的已知失败。`npm test` 按组与基线逐项对比，零新增失败；对比中发现的 2 处回归（点-2 漏改的旧断言、聊-8 超员误报）已在合并前修好。

## 2026-11-26 前端审计 91 项复查与修复（用户要求 · 合并四个修复分支）

**范围与结果**

- 2026-11-26 审计出 97 项，复查后删 6 项误报/重复，实剩 91 项（5 高危 / 25 中危 / 61 低危）。本次修了 67 项，剩下 24 项是有意设计、需用户定夺、需数据库迁移或需真机验证，未擅自改。
- 四个分支合并到 main：`fix/audit-20261126`（小猫 AI，36 提交）、`fix/audit-chat-20261126`（聊天，11 提交）、`fix/audit-posts-20261126`（帖子，11 提交）、`fix/audit-photos-20261126`（照片墙，12 提交）。合并冲突只出在生成文件（`index.html`、`js/core.js`、`js/core.min.js`）和一处帖子回退逻辑，均用重建解决，未手改生成文件；`04-posts-interactions.js` 的冲突处同时保留了 E-H1 访客限额与 E-M4 游标翻页两处修复。
- 新增 56 个回归测试文件，已用 `scripts/maintenance/register-tests.js` 注册进 `npm test`。

**5 条高危全修了**

- A-H1：小猫 AI 30 分钟超时看门狗之前会被心跳重置而失效，现已修好。
- A-H2：小猫 AI 发消息只带最近 10 条历史，现按预算带完整上下文。
- A-H4：补充搜索的展示内容与保存的历史不一致，现已对齐。
- E-H1：帖子回退路径绕过访客 10 条上限还用 `select *` 拉全量，现回退也执行同样的访客限制。
- F-H1：聊天实时只靠 Broadcast、5 分钟轮询兜底是坏的，现已修好兜底。

**其它已修（按模块）**

- 小猫 AI：A-H3、A-M2、A-M3、D-H2、D-H3、B-02、B-05 及 23 项低危（含超时、历史缓存、输入框、附件、搜索补充等）。
- 聊天：F-H2、F-M2、F-M3、F-M4、F-M5、F-M7、F-M8、F-L1、F-L5、F-L6（闪图服务端已强制消费，只加回归测试）。
- 帖子：E-H2、E-H3、E-H4、E-M2、E-M3、E-M4、E-M5、E-M6、E-L3、E-L5。E-M1 经核查是误报：去掉 `/api/feed` 的 `actor_key` 会破坏删除/删图/点赞的身份识别，只加了守卫测试，未改代码。
- 照片墙：G-H1、G-H3、G-M1、G-M2、G-M4、G-M7、G-L2、G-L3、G-L4、G-L5、G-L6、G-L7。

**有意保留、未动的**

- 游客免登录用小猫 AI 保持开放（Supabase 流量额度已用完，关掉网站就没法用），未收紧任何游客限流与鉴权。
- B-01：发送按钮发送中仍可点，发新消息就是打断当前回复，是用户明确要的功能，保持原样。

**验证**

- 合并后构建、语法检查、构建一致性检查全过；45 个审计回归测试 134/139 通过，剩下 5 项（B-02 两项、B-05 一项、照片下载取消两项）是 Playwright 真机布局测试，在合并前各自分支上同样失败，原因是本机没有 Chromium，不是合并引入的，需真机复查。
- 全量 `npm test` 按组跑完并与基线逐项对比：除浏览器组（本机无 Chromium，跑不了，与基线一致）外，其余组与基线失败数完全一致；合并时发现 1 处旧断言与 C-7 清洗兜底冲突（`stream-smooth-render-contract.test.js`），已把断言改成接受清洗后的整段替换，改完后第 5 组回到基线（222/307，通过数与基线相同）。
- 剩下 24 项未修（含 B-01 已定稿、E-M1 误报、F-M1、F-M6、F-L3、E-L1、E-L2、E-L4、C-3、C-4、C-6、D-M1、G-H2、G-M5、G-M6、G-M8 等），等用户逐个定夺。

## 2026-11-14 小猫AI 收尾体验、游客导出与深入研究修复（用户要求 · 一次性合并）

**去掉「本次回复未保存，刷新后可能丢失」**

- 流式收尾不再创建 `.ai-save-note` 可见提示。`evt.saved` 仍由 `userMsg._pendingSync` 正常消费，历史/缓存同步逻辑一行未改；CSS 里对应的孤立样式一并清掉。

**导出 PDF 不再提示「要登录」**

- 前端：学习模式 `addStudyExportAction()` 去掉 `readUserName()` 提前拦截；研究报告的导出按钮本就没有拦截。
- 后端：`/api/agent/research/export` 改挂 `guestAiAuth`（`installReportExport` 优先取 `deps.guestAiAuth`，未传时回落 `deps.authenticateUser`，测试夹具与其它嵌入场景不受影响）。限时开放窗口内游客可直接导出，窗口外自动回落登录鉴权，带凭证请求仍走真实认证。

**深入研究一直用不了：根因修复**

- `handleDeepThinkChat()` 里游客 `userName` 为空，`tryAcquireDeepResearch('')` 永远返回 `null`，深度思考/回退链路每次都在并发闸门被判 `concurrent`（「请等待上一个请求完成」），点重试也无效。
- 与 `/api/agent/research/stream` 保持一致，窗口内改用 `guest:<ip>` 作并发 key；非游客仍走 `tryAcquireDeepResearch(userName)`。同步修正 `tests/deep-research-slot-leak-contract.test.js` 里已过时、当前基线为红的 S9-5 锚点，并新增 S9-8 回归哨兵。

**正文回复 0.17s → 0.25s（思考过程不动）**

- `flowPace` 每帧放出积压的比例由 `1/10` 改为 `1/15`（大积压 `1/6 → 1/9`）。`flowPace` 只挂在正文 renderer 上，思考过程 renderer 不带该选项，节奏完全不变。

**+ 面板开合加快 20%（只改这一处）**

- `xtjMorph.run()` 新增可选的按调用 `speed` 时长系数（默认 1，全站 `TIMING` 不变）；小猫 AI 输入框左侧 + 面板的 `open/close` 传 `speed: 0.8`，配套计时 `340→272ms`、`230→184ms`，无 morph 兜底淡入 `120→96ms`。照片、帖子弹窗、Dock 等其它共用 morph 的调用一律不传，动画时长不受影响。

**回复收尾「突然闪一下」**

- 收尾新建的 footer（时间/用量/徽标/导出按钮）与中断、清洗提示挂 `.ai-tail-reveal`，一次 200ms 轻淡入，不再瞬间闪现；历史消息渲染不挂该 class。回复动画本体、工具调用卡片、Dock 一律未动。

- 测试：`tests/ai-report-export.test.js` 新增游客导出与注册契约 2 项；`tests/deep-research-slot-leak-contract.test.js` 修正 S9-5 + 新增 S9-8。

## 2026-11-14 深入研究附件接入官方版面解析（用户要求 · 混合增强）

**本地解析不足的资料，现在能被官方解析救回来**

- 触发条件收紧到两类：`document.status==='unread'`（本地没读出：PPT、扫描件 PDF、加密、格式不支持）或 `document.truncated===true`（本地 14000 字被截断）。**正常读全的文件完全不触发**，不额外花钱；图片不参与，守住上一轮「图片别动」的边界。
- 新增 `render-api/research-native-parse.js` 侧车通道：把候选文档上传到官方 Files API 拿 `file_id`，再用一次 `deepseek-flash` + `input_file` 请求把文档忠实转写成纯文本，切成 `[F:P]` 段落追加到 `documents`。
- 为什么用侧车而不是直接挂：研究主链路是 `callDeepSeek`（chat/completions + 推理模型 + 多智能体，还可切第三方自定义模型），而官方文件引用**必须配 `deepseek-flash`**，直接挂到每个 agent 上会被拒且重复计费。转写成文本后由 `documentsContext()` 自动注入所有 agent：
  - `[F1:P1]` 引用体系不变，模型仍按段落编号引用，不声称看过全文；
  - `documentFingerprint` 仍基于 `name+sha256` 不变 → 24h 缓存 key、断点状态不受影响；
  - 多智能体流程、自定义研究模型、checkpoint、SSE 事件契约全部一行未改；
  - **前端零改动**（研究请求本就带 `data_url`，服务端自行上传），无需重建产物。
- 增强放在「全部文件未读出就抛错」之前：**只上传 PPT / 扫描件时原本直接报错，现在能被官方解析救回来**，这是本轮最实质的能力增益。
- 官方硬性要求 `purpose` 排在 `file` 之前，已按序构造并写进契约测试；PDF/Word/PPT 用 `rich_layout_recognition`（含图表），纯文本/表格/电子书用 `user_data`。
- 成本与稳定性：一次研究最多补 3 个文件；相同资料（同 cacheKey+sha256）命中进程内缓存不重复付费；附件若已带 `file_id` 直接复用不重传；上游 400（不认 `max_output_tokens`）自动摘掉该字段重试一次。未配置密钥、`RESEARCH_NATIVE_PARSE_ENABLED=false`、上传/转写失败、超时、用户取消**一律静默回落**，绝不阻断研究。密钥只走服务端。
- `limitation` 会注明「已补充官方版面解析（含图表/扫描件文字）；引用仍按 [F:P] 段落编号，不代表看过原文件全部页面」，前端 `research_document` 进度事件照常刷新。

- 测试：`tests/research-native-parse-runtime.test.js` 16 项 + `tests/research-native-parse-contract.test.js` 8 项。
- 仍未接入：DeepSeek ASR（录音 webm/opus 需服务端转码）、普通聊天图片改走 `file_id`（收益低且可能降质），均维持现状。

## 2026-11-14 小猫AI 接入 DeepSeek 官方文件解析（用户要求）

**能读 PDF / Word / PPT / 表格 / 电子书了**

- 发送前，非图片文档先经服务端代理 `POST /api/agent/files/upload` 上传到官方 Files API：PDF/DOC/DOCX/PPT/PPTX 用 `rich_layout_recognition`（文字 + 图表），TXT/MD/CSV/JSON/XLSX/EPUB 等用 `user_data`（不计费）。官方硬性要求 `purpose` 排在 `file` 之前，已按序构造 multipart。
- 拿到 `file_id` 后，聊天时以 Responses 的 `input_file` 内容块引用，模型能看到版面、图表和扫描件文字；图片继续走原有视觉链路，不受影响。
- 只引用**本轮**文件并去重、最多 20 个，避免历史逐轮累加触发官方「单次 20 文档 / 8MiB 文本」限制。
- 上游若因 `safety_check` / web 工具组合拒绝 `input_file`，自动摘掉文件引用重试一次；本地抽取的文本始终留在上下文里，最差退回原来的纯文本解析，聊天不会失败。
- 上传失败（格式不支持、加密、超时、额度、未配置密钥）一律给中文提示并静默回落，**绝不阻断发送**；密钥只在服务端。

- 新增 `render-api/deepseek-files.js`；`GET /api/agent/files/status` 可查是否可用，`DELETE /api/agent/files/:id` 供运维。
- 测试：`tests/deepseek-files-runtime.test.js` 13 项 + `tests/deepseek-files-contract.test.js` 8 项。
- 没做：ASR（浏览器 webm/opus 需服务端转码）、图片改走 `file_id`（现有内联视觉链路已可用，动了反而有风险）。

## 2026-11-14 小猫AI 接入 DeepSeek 官方联网与朗读（用户要求）

**联网搜索改成官方能力**

- 搜索开关打开时，不再先跑一遍本地强制预搜，改由 DeepSeek 的服务端工具 `deepseek_web_search` / `deepseek_read_url` 自己搜索、打开页面、页内查找（中英文各查、多轮深搜）。线上实测一次提问触发 8 次搜索 + 1 次读页，回答带「来源：」清单。
- 同时开启基础风控 `safety_check: high`（官方建议对外服务开启）。上游若拒绝这些扩展字段，会自动整体摘掉、退回原来的工具链路；一旦降级，本轮后续不再重试，不会反复多一次往返。
- 回答下方预留了引用来源行（按 URL 去重、最多 8 条）；当前模型多数情况把来源写在正文里，这条按需出现。
- 搜索开关关闭时行为不变，仍是原有的 function 工具 + 第三方搜索。

**朗读换成官方语音**

- 新增 `/api/agent/tts`：DeepSeek 返回的是裸 PCM，服务端补 WAV 头再给浏览器；`GET /api/agent/tts/status` 可看是否可用。
- 回复下的「朗读」优先用这个音色，未配置或失败时静默退回浏览器自带语音合成。访客可直接用（15 天窗口内），登录用户走令牌。

**定时任务的错误文案**

- 读写失败时不再把 `exceed_egress_quota` 原样丢给模型，改成「额度用完 / 表未迁移」两类可执行提示，模型不会再让用户「重试同样的参数」。

- 测试：`tests/deepseek-tts-runtime.test.js` 8 项、`tests/deepseek-native-web-tools-contract.test.js` 7 项；线上实测 TTS 返回 24kHz 单声道 WAV、原生搜索触发 8 次检索。
- 没做：文件解析/OCR（PDF、Word、PPT 走 Files API 需要改消息体与历史回传）、DeepSeek ASR（浏览器录音是 webm/opus，官方只收 wav/ogg，需要服务端转码）。这两项等确认后再动。

## 2026-11-13 帖子板块第二轮检查（用户要求）

在手机浅色、手机深色、平板三种环境下把帖子板块重新走了一遍（浏览、点赞、工具菜单、评论、浏览/点赞名单、九宫格、看大图、帖子详情、搜索筛选、发帖），逐张看截图，并逐帧量了点赞、评论框、工具菜单、筛选面板的动画。没有报错，动画都在；修了下面 5 处界面问题。

- **深色模式的帖子详情有杂色条纹**：正文、点赞用户、评论三块之间的缝里露出一层紫灰色底。已去掉。
- **深色模式的筛选面板里「用户」上方有一条多余的弧线**：旧样式留下的高光。已去掉。
- **浏览/点赞名单加载失败时显示英文错误码**（例如 `not_found`），数量还显示成 0。现在显示「加载失败，请重试」，数量显示「–」。
- **平板和电脑上，发帖框输入时焦点描边紧贴文字**，左右没有留白。改成由整张发帖卡片显示焦点（和手机一致）。
- **看大图时左下角的作者、时间、浏览数在浅色图片上几乎看不见**。加深了文字投影。
- 没有改的：底部导航在深色模式下选中项的图标对比度偏低（Dock 按你之前的决定不动）；帖子时间跟随设备语言显示；评论「发送」按钮在浅色下是淡蓝色。需要的话告诉我。
- 测试：`tests/posts-check-2026-11-11-browser.test.js` 新增 3 项。没有验证真机。

## 2026-11-13 语音转文字换成服务端大模型；搜索更全；附件动画（用户要求）

**语音转文字（「老是转不出来、还不准」）**

- 原因：现在用的是在浏览器里运行的小号 Whisper（tiny / base）。第一次要下载几十兆模型，在 iPad 上单线程运算很慢，中文准确率本身就低；系统听写在 iPad 上又经常直接报错。
- 改法：新增服务端识别。录音发到服务器，由服务器转给大模型识别，默认用 Groq 的 `whisper-large-v3-turbo`（官方免费额度：每分钟 20 次、每天 2000 次）。识别结果按简体中文输出，中英混说时英文照写。
- **需要你做一件事才会生效**：到 Groq 注册拿一个免费的 API Key，在 Render 的环境变量里加 `VOICE_TRANSCRIPTION_API_KEY`。没加之前一切照旧（仍是本机小模型），不会坏。想换别的服务（例如硅基流动的 SenseVoice，中文更强）再加 `VOICE_TRANSCRIPTION_URL` 和 `VOICE_TRANSCRIPTION_MODEL` 即可。
- 另外：系统听写出错时，不再只提示失败，会自动改用录音识别。
- 小猫AI 的麦克风和聊天里的语音转文字都走这条新通道。

**小猫AI 搜索和智能体**

- 搜索结果太少时自动补齐：之前第一个搜索源只回来一两条也算完成；现在少于 3 条会继续用免费搜索源补充，并去掉重复网页。不会多花付费搜索额度。
- 新增「全面检索」工作规则：你让它全网、全面、深入地查时，要求它把问题拆成 3–6 个角度并行查，中文英文各查一遍，官方、新闻、社区、学术分别查，看完第一批再追查一轮，至少读 3 个原文，最后交代查了哪些角度、哪些没查到。这是对模型的要求，实际执行程度取决于模型。

**发送动画**

- 选完图片或文件后，附件预览会轻轻弹出；发出去的消息里的附件随消息一起入场。文字消息从输入框飞到对话里的动画原来就有，没有改。

- 测试：`tests/voice-transcribe-runtime.test.js` 6 项、`tests/search-supplement-runtime.test.js` 5 项。
- 没有验证：真实的 Groq 接口（没有密钥）；真机录音；真实模型是否按新规则检索（线上接口仍返回 402）。

## 2026-11-13 小猫AI 正文像流水一样连续出字（用户要求）

- 之前模型每到一小批字（2–10 个，间隔 35–100 毫秒）就整批落到屏幕上，看起来是「停一下、跳几个字」。现在加了一个很短的缓冲，把字摊平成连续流出：几乎每一帧都出 1–2 个字。
- 不会变慢：出字速度就是模型的速度，一段回答的总时长不变，只是整体比到达晚约 0.17 秒。模型一次给很多字时自动加快。
- 本地实测同一段正文：之前 1110 帧里只有 187 帧在出字，最长停 28 帧，一次最多跳 32 个字；现在 1012 帧在出字，最长停 2 帧，绝大多数每帧 1–2 个字；总时长都是 18.5 秒。
- 只作用于回复正文；思考过程仍然立即显示。系统开了「减少动态效果」时整批显示，不做缓冲。
- 这覆盖了之前「已送达的文字随下一帧落地、不按字速积压」的决定（见 `docs/current-product-decisions.md`）。没有加逐字淡入。
- 测试：`tests/ai-markdown-stream-browser.test.js`、`tests/ai-stream-latency-browser.test.js` 里两项按新行为改写（首字下一帧出现、按顺序、无大跳、大批量 2.5 秒内放完、关闭动效整批显示）。
- 没有验证：真机；真实模型的到达节奏（线上接口仍返回 402），上面的数字来自按常见节奏模拟的数据流。

## 2026-11-13 小猫AI 回复显示更顺；学习板块检查、完善和美化（用户要求）

**回复显示（「显示思考和正文时有点卡」）**

- 实测原因一：回答里只要出现过表格或代码块，后面的内容每一帧都要整段重新解析，回答越长越慢。现在写完的表格和代码块会被定稿缓存。本地模拟手机性能、约 7700 字带表格和代码的长回答：每帧脚本耗时合计从 25.8 秒降到 14.6 秒，整段显示完从 60.6 秒缩短到 48.5 秒。
- 实测原因二：写到一半的 Markdown 会先以原始记号闪出来（`**加粗`、反引号、`[链接](https://…`、`| a | b |`、单独的 `-` `#`），等写完才变成格式，看起来一跳一跳。现在加粗和行内代码边写边按格式显示，链接先显示文字，表格整行出现，标题和列表的记号等有内容再出现。
- 顺带修了一个隐藏错误：显示内容在行中间发生改写时，有一条快速路径会把文字重复追加一遍。
- 思考过程的显示没有动。「停一下、跳几个字」的问题在上一条（同日稍后）处理。

**学习板块**

- 首页重做：10 个带图标的入口卡片，新增「翻译练习」「口语陪练」「学习计划」；内容超过一屏时从顶部排起可以滚动（之前在手机上会把上半截挤出屏幕）。入场、表单弹出和收起都有过渡动画，关闭动效时不播放。
- 学习回复下方新增三个快捷操作：「讲简单点」「出类似题」「整理单词表」，点一下把这句话放进输入框，可以改完再发。
- 「拍照答疑」在输入框为空时自动填上「请解答图片里的题目。」，选完图片直接发送即可。
- 历史对话列表里，学习对话带「学习」标记。
- 修复：删除一段学习对话后，自动新开的对话会掉回普通模式；现在仍是学习对话。
- 修复：学习入口卡片里的图标在部分卡片上没有对齐。
- 测试：`tests/ai-markdown-stream-browser.test.js` 新增 3 项，`tests/ai-study-browser.test.js` 新增 1 项。
- 没有验证：真机；真实模型的回答质量（线上接口仍返回 402）。上面的耗时数字来自本地浏览器模拟，不代表真机上的绝对速度。

## 2026-11-12 学习模式：跨设备同步、单词短文、导出 PDF（用户要求）

- **跨设备同步**：学习资料、哪些对话是学习对话、单词短文的难度和题数，现在随账号保存。换一台设备登录同一账号，打开小猫AI 就会恢复；旧的学习对话也会自动回到学习模式。两台设备都改过时，以最后修改的那一份为准。游客不同步。没有新建数据表，没有迁移（存在现有的 AI 偏好里）。
- **单词短文**：学习首页新增「单词短文」。选难度（四级 / 六级 / 雅思）和题目数量（3 / 5 / 8 / 10 道），上传背过的单词截图或照片（也可以自己输入单词），小猫会先列出提取到的全部单词，再用它们写一篇自然的阅读短文，后面跟阅读理解题、「答案与解析」和单词表。认不清的词会单独列出来请你确认；实在放不进文章的词会在文后说明，不会为了凑词写不通顺的句子。
- **导出 PDF**：学习对话里每条回复下方多了「导出 PDF」，导出的是一份干净的学习笔记（没有封面和目录）。需要登录。
- 修正：学习资料表单和单词短文表单的主按钮在手机上被站内统一按钮样式盖成白色，已恢复为绿色。
- 目前的限制：PDF 里的加粗不会显示为粗体（导出用的中文字体没有粗体），目标词在 PDF 里是普通字重；表格导出为对齐的文字行，不画表格线。
- 测试：`tests/ai-study-runtime.test.js` 7 项、`tests/ai-study-browser.test.js` 4 项。
- 没有验证：真实模型从图片里提取单词是否完整、写出的短文是否自然——线上接口仍因额度受限返回 402，本地没有模型密钥；只验证了提示词、请求内容、同步和导出。真机也没有验证。

## 2026-11-12 小猫AI 新增「学习」模式（用户要求，第一版）

- **入口**：小猫AI 顶栏「深入研究」左边多了一个学士帽按钮。点一下进入学习模式，再点一下（或点首页的「退出学习模式」）退出。
- **学习资料填一次**：备考目标（雅思 / 四级 / 六级 / 托福 / 考研 / 日常英语 / 其他）、目标分数、教材、学到哪里、讲解方式（详细 / 简洁 / 先提示再给答案）、补充说明。之后在学习模式里提问都会自动带上，不用再重复写提示词。
- **答题格式**：发来题目（文字或照片）先完整转写题目，再按「考点 → 思路 → 答案 → 举一反三」讲；语法、单词、长难句、作文批改各有固定讲法。看不清的图片会说明并请你补充，不会猜；模型手里没有教材原文，不会编造页码或原题，需要对照时请拍照或上传 PDF。
- **快捷入口**：拍照答疑（直接打开图片选择）、讲语法、查单词、长难句、批改作文、出题练习。
- **沿用现有能力**：学习模式用的是和普通聊天同一条链路，所以上传图片、PDF/文档、联网搜索、生成文档、长期记忆、自选模型都能用。学习模式里点「新对话」仍是学习对话；从历史里打开学习对话会自动回到学习模式。
- **目前的限制**：（跨设备同步已在上一条补上。）手机顶栏放不下，学习入口只显示学士帽图标，标题文字「小猫」隐藏（猫头像还在）。
- 实现：`render-api/ai-study.js`（提示词与清洗）、`render-api/server.js`（两条聊天路由各加一处）、`js/ai-agent.js`、`css/ai-agent.css`。没有数据库迁移，没有改环境变量。Dock 没有改。
- 测试：`tests/ai-study-runtime.test.js` 4 项、`tests/ai-study-browser.test.js` 2 项（iPad 宽度全流程、手机宽度表单不被底部导航挡住）。
- 没有验证：真实模型按这套提示词回答的质量——线上接口目前因额度受限全部返回 402，本地没有模型密钥，只验证了请求确实带上学习资料、服务端确实追加了提示词。真机（iPhone / iPad）也没有验证。

## 2026-11-12 小猫AI 后导航点不动；窗口打开/关闭动画更连贯（用户反馈）

- **点了小猫AI 之后，左侧导航（手机是底部导航）点其他栏目没反应**：登录检查没通过时（例如现在线上额度受限、接口返回失败），小猫AI 页面停在登录提示上，但内部状态记的是「没打开」，切换栏目时就不去收起它，它一直盖在其他页面上面，看起来像导航失灵。现在切换栏目时只要这个页面还显示着就一定收起。改动在 `js/ai-agent.js`，Dock 本身没有改。
- **个人动态、帖子详情、资料卡等窗口的打开/关闭动画**：原来打开时窗口要放大到接近全尺寸才显出来（看上去是整页淡入，不是从头像「长出来」），关闭时前三分之一就消失了，所以显得生硬、不连贯。现在窗口从很小的时候就可见，一路放大到位；关闭时一路缩回到头像/帖子位置才淡出；速度曲线改为起步更快、收尾更柔。时长没变（开 430ms / 关 320ms），这几类窗口共用同一套动画，一起生效。
- 测试：新增 `tests/ai-stale-panel-nav-browser.test.js` 2 项（iPad 侧栏、手机底栏）。动画用逐帧截图和帧间隔测量核对过（无超过 34ms 的帧）。
- 没有验证：真实 iPad / iPhone。这里只有 Linux 上的 WebKit 和 Chromium 模拟，不能代替真机。

## 2026-11-12 帖子正文里的网址可以点击（用户要求）

- 帖子正文（信息流和帖子详情）里的 `http://`、`https://` 网址现在是可点击的链接，新窗口打开，不带来源页信息。音乐链接仍显示成歌曲卡片，卡片前后文字里的其他网址同样可点。
- 安全：正文先逐段转义再拼链接，只认 http/https；带账号密码的地址、`javascript:`、`ftp:` 等保持纯文字；链接结尾的句号、逗号、括号不算进网址。
- 没改：评论里的网址、个人动态页卡片里的三行摘要（整张卡片本身是一个按钮）仍是纯文字。
- 测试：`tests/posts-check-2026-11-11-browser.test.js` 新增 1 项。

## 2026-11-11 帖子板块检查与修复（用户要求）

在真实页面里把帖子板块走了一遍（浏览、点赞、评论、回复、发帖、带图发帖、置顶、删除确认、分享、翻译、锐评、举报、浏览/点赞名单、搜索筛选、图片预览、帖子详情、游客视图；手机浅色、手机深色、电脑深色；超长正文、超长用户名、坏日期、视频帖等边界内容），修了下面 6 处，其余没有发现问题。

- **深色模式的帖子详情看不清**：详情窗口里的正文卡片、点赞用户、评论记录三块仍是浅色底（`style.css` 里带 `!important` 的浅色规则没有深色版），文字却是浅色，几乎看不见。补了深色版。
- **深色模式的「私密」「置顶」徽章看不清**：只有「公开」做过深色版，另外两个是浅灰底配暗字。补了深色版。
- **用户名很长时「公开」徽章被挤成竖排两行**：徽章不再换行、不被压缩，名字自己省略。
- **帖子靠近屏幕底部时，「•••」菜单盖住自己的按钮和手机底部导航**：下面放不下就改为从按钮上方展开，手机上给底部导航留出固定空间（没有读取或改动导航本身）。
- **从帖子的「举报帖子」进去，可能选不到这条帖子**：举报列表只来自一次直连查询（最新 200 条），查询失败、返回为空或帖子较旧时显示「暂无内容 / 加载失败」。现在被点的帖子一定在列表里并已选中；查询不可用时列表退回到页面里已加载的帖子。
- **服务器临时故障时，帖子详情显示「该帖子不存在、已删除或不可查看」**：限流、额度受限（现在线上就是这个状态）、服务暂不可用都会这样提示，还把已经显示出来的帖子正文换掉。现在只有 400/404/422 才提示不存在；临时故障保留已显示的帖子，并写明是互动加载失败和原因。
- 顺带：深色模式下「翻译帖子」的结果块、翻译/锐评的失败提示补了深色样式。
- 测试：`tests/posts-check-2026-11-11-browser.test.js` 5 项。Dock 没有改动。
- 看到但没有改（不是故障，改动属于产品取舍）：帖子时间跟随设备语言显示（英文系统上是 `10/3/2026, 12:00:00 PM`）；很长的正文不折叠；正文里的普通网址不可点击。需要的话告诉我。

## 2026-11-09 聊天：群聊（最多 1000 人）、发送/撤回动画（用户要求）

- **群聊**：聊天页「群聊」分区（在会话列表上方）与顶栏「发起群聊」按钮。从好友中建群（只能拉互为好友且未互相拉黑的人），上限 1000 人；列表显示群名、人数、最后一条、未读、「[有人@我]」、置顶/免打扰，未读计入底部聊天角标（免打扰的群不计）。会话里可发文字、图片、引用回复、@成员（群主/管理员可 @所有人），长按/右键：复制、回复、@TA、撤回（自己 2 分钟内；群主可撤回任何人，管理员可撤回普通成员）、删除（只对自己隐藏）。新成员看不到入群前的记录。
- **聊天信息页**：成员宫格、群聊名称、群二维码（保存图片、复制邀请链接、重置）、群公告（发布即 @所有人，未读公告在会话顶部提示）、查找聊天内容、消息免打扰、置顶聊天、我在本群的昵称、设置当前聊天背景（8 种，按账号保存）、清空聊天记录（只清自己的）、投诉（进入现有举报队列，后台类型显示「群聊」，不提供「删除内容」）、退出群聊；群主另有解散群聊。
- **群主/管理员**：群主拥有全部权限：改群名、公告、邀请/移出、设/取消管理员（最多 15 人）、单独禁言（10 分钟～30 天）、全员禁言、进群审批（成员邀请与扫码入群需确认）、仅群主和管理员可邀请、重置二维码、转让群主、解散。管理员只能管理普通成员。群主退出时自动转给最早的管理员（没有则最早入群的成员）。注销账号自动退出所有群，消息保留。
- **实现**：权限全部在数据库函数里判断（`supabase/migrations/20261109120000_chat_groups.sql`，新表 `chat_groups`、`chat_group_members`、`chat_group_messages`、`chat_group_hidden`、`chat_group_join_requests`，浏览器角色无权访问）；接口 `render-api/chat-groups.js` 挂在 `/api/groups`；前端 `js/chat-groups.js` + `css/chat-groups.css`；二维码用 `js/vendor/qrcode-generator-1.4.4.min.js`（MIT，按需加载）。群图片存私密桶 `dm-private`（`chat/<hash>_private_grp…`），只通过成员可见的临时签名地址显示，**不走 OSS**；撤回会删除对象。实时通知复用每个用户的 DM 广播主题（事件 `chat-group`，只带 id，100 个一批），打开的群另有轮询兜底。
- **私信动画**：发送的飞行气泡改为等比缩放（原来宽高分别缩放，文字被压扁、半透明发虚）；撤回原来没有过渡（重建的行带 no-anim，瞬间跳变），现在旧气泡先收起淡出、「已撤回」再浮现，对方撤回时同样；撤回后的气泡不再显示「已读/未读」。
- **测试**：`tests/chat-groups-db.test.js`（真实 PostgreSQL，11 组：建群、未读、@、分页、角色、撤回、个人设置、邀请与审批、二维码、1000 人上限、群主交接/解散/注销、浏览器角色拒绝）、`tests/chat-groups-runtime.test.js`（6 项接口校验）、`tests/chat-groups-browser.test.js`（真实页面 + 真实路由 + 真实数据库，10 项完整流程）。CI 数据库任务加入了 db 测试。
- **部署**：需要在生产库执行上面的迁移。迁移未执行时 `/api/groups` 返回 503，前端自动隐藏群聊入口，不会出现点了无效的按钮。没有新增环境变量。
- 需真机复核：iPhone/iPad 上的长按菜单、键盘弹起时的输入框、图片发送。

## 2026-11-08（五）浏览/点赞用户：从底部半屏改成居中的二级窗口（用户要求）

- 点帖子里的「浏览 N」「点赞 N」，不再占满界面下半屏，而是弹出一个居中的小窗口（和「个人动态」同类的窗口，宽最多 520px、手机上 92% 宽，高最多 560px，四周留边），左栏浏览用户、右栏点赞用户，每人头像 + 名字，顶部有标题「浏览与点赞」和关闭按钮；列表仍分页加载，各栏独立滚动。
- **打开/关闭动画**接入站内统一的共享元素转场（`xtjMorph`，只用 transform/opacity）：窗口从被点的「浏览 N」/「点赞 N」按钮长出来，关闭时回到那个按钮；GSAP 的淡入淡出让路，不会叠两套动画；打开途中被关会沿原路退回；关闭结束的同一帧窗口直接隐藏，没有残留的压暗层或内联样式；「减少动态效果」时直接出现。窗口底色是实色，转场用同色遮罩盖住内容，不会出现缩小的页面在飞。
- 帖子页的统计行文字和排版没动（计算样式 0 差异），Dock 没动。
- 测试：`post-stats-panel-browser` 的版面断言改成居中小窗口；新增动画测试（起点在被点按钮上、转场接管、落定后无残留 transform、关闭回到按钮后无残留、打开中途关闭能退回）。截图核对了手机浅色、桌面深色。

## 2026-11-08（四）注销账号：头像变回默认、「我的」页面有了注销入口（用户要求）

- **头像**：注销时头像记录和存储里的头像文件一并清掉（先把文件路径写进持久清理队列，再删记录），之后显示默认头像。只清头像，不碰帖子、照片、聊天文件。响应里 `deleted` 多了 `avatars`。这条覆盖上一条里「头像保留」的取舍。
- **用户自己注销**：新增 `POST /api/user/deactivate`（需要登录，必须再提交一次当前密码，错误回 401 `wrong_password`；每 IP 每分钟 5 次，走持久限流；管理员账号不能注销；被禁言/封禁的用户也能注销，因为账号和禁令记录各自独立保留）。和管理员「删除用户」共用同一个 `deactivateAccount()`，范围完全一致：只注销账号本身，发过的帖子、照片、评论、点赞、聊天消息全部保留，昵称留墓碑。成功后清掉会话 Cookie，认证缓存里的身份立刻作废，已发出的访问令牌马上失效；登录记录删掉之后剩余清理失败也按成功返回（`cleanup_pending: true`，用户没法再重试，审计日志里有记录由管理员重跑），删除登录记录之前失败则返回可重试的错误。审计日志里来源标明 `source:self`。
- **前端**：「我的」→ 个人资料弹窗底部新增「注销账号」文字按钮（红色下划线小字，不与「退出登录」并排，避免误点）。点击后先弹确认框说明后果，再弹密码输入框（`xtjPrompt` 新增 `{ type: 'password', okText }` 选项，输入框是密码类型），请求成功后退出登录并提示「账号已注销，你发布的内容会继续保留」；密码错误提示「密码不正确」，防重复提交。Dock、帖子页没动。
- 测试：`tests/account-deactivation-self.test.js` 5 项（密码校验、只注销令牌里的账号、Cookie 与缓存、部分失败的处理、前端入口与流程顺序）；`profile-admin-delete-counts` 增加头像清除与「存储清理只涉及头像文件」的断言。

## 2026-11-08（三）删除账号 = 注销账号：发过的内容、聊天消息全部保留（用户要求）

- **原来的行为**（不是这几轮新加的）：管理员「删除用户」会连带永久删除这个用户的帖子、照片墙照片、头像、评论、点赞、发出和收到的私信、私信媒体，并清理存储里的对应文件。后台确认框和 MCP 工具也写着「不可恢复，会删除……帖子、照片、评论」。
- **现在**：删除账号就是注销账号，只清「这个人」，不动他发布过的任何内容。
  - **清除**：登录记录（无法再登录，现有令牌立刻失效）、邮箱和设备/IP/位置等个人资料（`__user_info__`）、自定义模型和加密的第三方密钥、账号私有的 AI 数据（检索结果、草稿、确认记录、长期记忆、工作台成果、研究进度——后面这几项由数据库在登录记录被删除时清掉，所以仍然是「删除」登录记录）、评论幂等记录、全部登录会话。
  - **保留，一条不删、存储文件不动**：帖子（文字、图片、相册、视频、音频）、照片墙照片、头像、他写过的评论和点赞、他发出和收到的所有私信与私信媒体、封禁/禁言/拉黑记录、审计日志、登录事件等原本就保留的系统记录。
  - **昵称留一行墓碑**（`__auth_deleted__`）：帖子和评论是按昵称归属的，如果昵称能被别人重新注册，新账号就能编辑或删除他留下的内容，所以墓碑让该昵称继续「已被注册」。墓碑不是账号：任何地方都不会把它当成能登录或能收私信的账号；他的内容仍然可以被举报。
  - 重复执行安全，失败后重试会继续清剩余的私有数据，已经注销的再删返回 `already_deactivated`。
- 后台确认框、提示、操作日志名称、MCP 工具说明和返回内容都改成「注销」的说法；响应里 `deleted` 现在是 `auth_records / user_info / ai_search_results / ai_drafts / ai_action_confirmations`，另有 `content_retained: true`。
- 新注册遇到墓碑昵称返回「该昵称已被注册」；举报接口把墓碑当作存在的账号（否则注销账号留下的内容没法举报）。
- 测试：`tests/profile-admin-delete-counts.test.js` 改写为注销契约（4 项：内容与聊天一条不少且不触发任何存储清理、登录记录删除与墓碑、私有数据清除、重复执行与失败重试、昵称占用与举报）；`account-data-runtime`、`profile-nickname-rules` 的注册夹具补上墓碑标记。
- **之前几轮的改动没有碰这条路径**：缩略图/封面回收只处理「没有任何帖子引用」的孤儿，注销账号后帖子还在，引用检查会拦住；原图的登记清理只处理从未发布的放弃上传；注销流程不再调用「待发布媒体登记清理」，也不再入队任何存储清理。
- **没动**：已经被旧流程删除的账号（内容已经没了、昵称已经空出）不会回溯恢复。

## 2026-11-08（二）认证缓存、旧口令哈希封装、放弃发布留下的缩略图和封面（用户要求）

- **每个已登录请求查 2 次库**：账号身份和封禁状态每次请求都各查一次。新增 `render-api/auth-cache.js`：两个结果各缓存 15 秒，只缓存成功结果（查不到的账号、查询失败、`unavailable` 都不缓存，所以新注册的账号马上能用、写接口在数据库故障时仍然拒绝），同一用户的并发查询合并成一次，条目数有上限。**管理员的任何写操作（封禁、禁言、拉黑、解除、删用户、处理举报）结束后整体清空缓存**（401/403/429 与管理员登录不清空，免得被人狂发请求让缓存失效），所以后台操作之后封禁立刻生效；只有绕过后台直接改库时，最多晚 15 秒。清空前发起的慢查询带有「代际」标记，不会把旧状态写回缓存。
- **旧的无盐 SHA-256 口令哈希**：早期注册留下的 `SHA-256(密码)` / `SHA-256(用户名:密码)` 只有在用户下次成功登录时才会升级，从不登录的账号一直留着，库泄露就能被秒破。我们不知道明文，但可以把旧的十六进制串本身再套一层加盐 scrypt：`scrypt:v1w:<N>:<r>:<p>:<盐>:<密钥>`（`render-api/password-verifier.js`）。服务端和 Cloudflare 边缘登录后端都认这种格式，用户用原来的密码登录，成功后照旧升级成标准 scrypt。封装由 `scripts/wrap-legacy-password-hashes.js` 执行：**默认演练**（只统计各格式有多少条，不改任何东西），加 `--apply` 才真改，`--limit=N` 先试几条；逐条「旧值相同才改」，输出里只有数量。**必须先部署带 `scrypt:v1w:` 校验的版本、再运行脚本**，旧版本服务端不认识封装值。没有加盐的 PBKDF2 记录不在范围内（本来就加盐且 10 万次迭代）。
- **放弃发布留下的缩略图和封面**：它们没有上传登记，发布中途取消、失败或关页面就永远留在桶里。现在 `/api/oss/sign` 给缩略图（`posts/thumb_*.jpg`）和封面（`posters/…`）签名前，在现有的 `post_media_uploads` 表里登记一行（`upload_id` 以 `aux_` 开头，不需要迁移；已被别的账号登记的路径返回 409；登记出错也照常签名）；发帖成功后把这条帖子用到的标记为已使用；清理任务对超过 2 天仍未使用的 aux 行，**再核对一遍没有任何帖子、附件或内容引用它**，才删除 OSS 对象和登记行，有引用就改标已使用，删除失败保留登记行重试。原来的清理流程不会碰 aux 行，账号注销流程也不再会被封面路径（不在 `posts/` 下）卡住。只覆盖走 OSS 直传签名的对象；回退到 Supabase 存储的缩略图没有登记。
- **没做**：登录按账号限流。现在只按 IP 限流（每个 IP 每分钟 10 次），攻击者换 IP 就能对同一个账号继续猜密码；按账号限流（同一个账号连续输错 N 次就暂时锁住）能挡住这个，但攻击者也能故意输错别人的账号把真人锁在外面，属于认证策略，等你决定。
- **部署顺序**：不需要数据库迁移，不需要新环境变量。先部署，再用 `SUPABASE_URL`、`SUPABASE_SERVICE_KEY` 跑一次 `node scripts/wrap-legacy-password-hashes.js` 看演练统计，没问题再加 `--apply`。
- 测试：`tests/backend-followup-2026-11-08.test.js` 共 12 项；`cloudflare-login-backend` 的「各种口令格式与 Render 校验一致」增加了封装后的两种旧值；`voice-photo-auth-runtime` 的 vm 环境补上认证缓存。

## 2026-11-08 后端审计修复（用户要求）

审计发现 1 个高危、4 个中危和若干低危问题，这一轮全部处理（除下面「没做」里列的几项）。每条都有回归测试，`tests/backend-audit-2026-11-08.test.js` 共 19 项，在没有这次修复的代码上 18 项失败、修复后全部通过（剩下 1 项是「自己的媒体仍会被清理」的对照）。

- **删帖会连带删除别人的 OSS 媒体**（高危）：帖子 `content` 里的 `meta.thumbs` / `meta.poster_url` 是客户端自己写的，删帖清理却把它们当作「本帖自己的对象」，任何登录用户发一条引用别人地址的帖子再删掉，就能永久删掉别人的原图、视频和缩略图（桶没开版本控制）。现在有三道闸（`render-api/oss-cleanup.js`）：缩略图只认 `posts/thumb_<32 位十六进制>.jpg`，封面必须以本帖作者名开头；候选路径删除前再查一次，别的帖子、附件、内容还在引用就不删；引用检查失败时一个都不删。管理员按举报删帖走同一段代码，已补上作者名。另外发帖和改帖时清洗元数据（`render-api/post-meta.js`）：缩略图和封面只保留本站 OSS、本项目存储和本站代理这几种地址，外链置空，也就堵住了用外链当缩略图的追踪图片。
- **OSS 签名与上传**（中危）：发帖前用 HEAD 核对 OSS 对象真实存在、大小与申报一致且不超过 50MB、类型是图片/视频/音频（附件不收 SVG）——数据库函数对 OSS 附件跳过了这些校验；每个账号每小时可申请的签名总量有上限（默认 1024MB，`OSS_SIGN_HOURLY_MB` 可调，0 为不限）；放弃的登记上传（选了图没发布）在清理时同步回收 OSS 对象，删除失败时登记行保留、稍后重试。
- **数据库不可用时登录类接口回 429**（中危）：限流存储读写失败是「服务不可用」，以前被当成限流返回 429「请求过于频繁」，现在返回 503，在 Supabase 额度用完期间由 `supabase-availability` 转成明确的 402 提示。管理员登录同理。
- **AI 大请求体没有全局内存预算**（中危）：5 个 AI 接口和附件接口都挂 80MB 的 JSON 解析，几个账号并发就能耗尽实例内存。新增 `render-api/body-budget.js`：按声明长度占用全局预算（默认 160MB，`AI_BODY_BUDGET_MB` 可调），超出返回可重试的 429，响应结束归还；1MB 以内的请求不占预算，普通聊天不受影响。
- **日志和限流行基本不清理**（中危）：清理只挂在 24 小时定时器上，每次部署重启后进程活不满 24 小时就一次不跑；而且一次查询最多取回 1000 行。现在启动 2 分钟后先清一次，之后每 24 小时一次，并按页（500 行）循环，每次最多 20 页。
- **仓库内部文件被静态托管**（中低危）：`/cloudflare/*`（登录后端源码）、`wrangler.jsonc`、`project.config.json` 已加入拒绝名单。机制仍是黑名单，根目录新增文件默认会对外，建议以后改成白名单目录。
- **低危**：`/api/user/login` 无请求体或非 JSON 回 400（原来 500）；`/admin/login` 账号、密码必须是字符串（原来数字或对象会 500）；额度受限提示覆盖聊天、私信、举报、评论、点赞、统计、头像、定位等接口（AI 接口故意不含，它们的 5xx 多半来自上游模型）；`qs` 覆盖版本从 6.16.0 升到 6.17.1，生产依赖 `npm audit` 归零。
- **测试夹具修正**（断言意图不变，没有放宽）：`orphan-cleanup` 的缩略图名字改成与前端一致的 32 位十六进制；多处在 vm 里执行真实发帖/AI 路由的测试补上新的顶层依赖；`db-result-contract` 的两条源码契约改为分页后的形态；小猫回复查询的两处测试不再要求 `comments.updated_at`（线上该表没有这列，代码早已去掉）并且只取函数本身的源码；`AB-02` 按 2026-11-05 的决定改为管理员看不到他人私密帖。
- **没做，需要你决定或另开**：登录只按 IP 限流、没有按账号限流（认证策略，见下一条的说明）；头像大图在原图小于 1080 时会被放大（`avatar-image-runtime` 断言「不放大」与「微信封面裁成正方形」的现状冲突，需要决定）。缩略图/封面孤儿、认证缓存、旧口令哈希见同日下一条。
- **部署前后**：不需要数据库迁移，不需要新增环境变量（两个新开关都有默认值）。上线后发一条带图的帖子确认没有被新的 HEAD 核对拦下（OSS 桶必须保持公共读；OSS 不可达时发帖会返回可重试的 503）。
## 2026-11-08 小猫工具复查、聊天多附件发送、测试收尾

- **小猫工具复查**（2026-11-07 扩充的 25 个工具）：`github_issues` 的仓库限定词注入已堵；知识类工具失败可重试；路由关键词放宽（评测集 `tests/ai-tool-routing-eval.test.js` 仍全过）。
- **聊天一次发多个附件会拒发**（真问题）：批量发送循环自己调用单条发送时，被「上一条还在发送」的判断拦住，每个附件都弹提示。现在批量循环的调用带 `batchOwned`，不再被自己拦住（`06-chat-and-nav.js`）。
- **三个 AI 浏览器测试的过时断言**（`ai-enhancement-browser`、`ai-six-features-browser`、`openrouter-browser`）按现行产品决定更新；测试脚本 `run-tests.sh` 固定 UTF-8 语言环境（沙箱默认 POSIX 时 Chromium 会把中文下载名改成 `download`）。
- **删帖一并清缩略图**（用户要求）：删帖时，留在 Supabase 的缩略图（同源代理地址 `posts/thumb_<32位十六进制>.jpg`）和封面（`posters/…`）现在和原图一起排进删帖事务里的持久清理队列（用户删帖、管理员删帖、举报删帖三处）；直传 OSS 的缩略图/封面原来就会删。缩略图和封面的地址写在发帖人自己提交的帖子内容里，所以只认固定格式，且只要还有别的帖子的内容提到同一个文件名就不删，查询失败也不删（OSS 侧的缩略图/封面也加了同样的保护）。没有改数据库、没有新迁移；`hard_delete_content` 与删帖触发器合并同一个清理任务已用真实 PostgreSQL 验证。
- 其余原本失败的测试与头像放大、信息流「继续」控件、发帖失败清缩略图，在这之前已由日常维护合入主分支，这里没有重复。需真机复核：多附件发送。

## 2026-11-07 帖子 · 聊天 · 照片墙交互审计（用户要求，用真实页面逐项驱动）

用真实页面在手机/平板/桌面、浅色/深色下检查三个板块的功能和交互，修复找到的问题，每项都有回归测试（修复前失败、修复后通过）：

- **聊天返回键把人送回帖子页**（P2）：从帖子切到底部「聊天」标签、在会话列表里点开会话、点返回，会被送回帖子页而不是会话列表，聊天面板还被锁成不可操作（键盘和鼠标都点不了）。原因是每次离开帖子页都记下「返回时回到帖子页」。现在只在从帖子直接打开会话（点头像发消息、通知横幅）时记录；人回到帖子页，或在聊天里从列表打开会话，旧记录都会作废。从帖子直接打开会话后返回，仍回到帖子页并恢复滚动位置。
- **Esc 关错窗口**（P2）：详情叠在个人资料上时，Esc 关掉的是下面的个人资料；举报弹窗叠在详情上时，一次 Esc 把两层都关掉。现在以「当前最上层窗口」为准，举报弹窗声明已处理这次按键。
- **聊天「好友与联系人」面板的键盘行为**（P3）：声明为模态对话框，却没有 Esc、打开时焦点留在后面的按钮上、Tab 会跑到后面的聊天里。现在与「会话管理」菜单一致：焦点进入面板，Tab 只在面板里循环，Esc 关闭并把焦点还给触发按钮。
- **帖子三点菜单**（P3）：声明了 `role="menu"` 却不支持方向键，也没有名称。补上 上/下/Home/End 与 `aria-label`。
- **「浏览 N」「点赞 N」点击区域**（P3，上一轮我加的）：只有 17px 高，手指难点中。点击范围向四周扩大（上下约 9px、左右约 5px），用内边距加等量负外边距实现，**排版与外观不变**。帖子页守卫会报告这 14 个按钮（每页 7 条帖子 × 2 个）的计算样式变了（框高 17→35px、宽 +10px），这是有意的，其余 369 个元素 0 差异，Dock 0 差异；已用 `XTJ_ALLOW_POSTS_DIFF=1` 声明。
- **聊天输入框**（P3）：最长 500 字，粘贴更长的文字会被浏览器悄悄截断，用户发出去才发现少了一截。截断照旧，但现在会提示「消息最多 500 字」。聊天框与评论框加 `enterkeyhint="send"`（手机键盘回车键显示「发送」）和名称；旧图片查看器的关闭按钮加名称。
- **检查过、没有发现问题的**：照片墙（键盘打开预览、空格/回车、焦点回位、排序与上传入口的无障碍、第一次点上传就能打开文件选择器）、图片预览（焦点陷阱、方向键、Esc、焦点回位）、帖子详情与叠放窗口的 inert 状态、发布框的选图限制与提示、评论与帖子的长度校验、游客点赞/评论的提示、滚动位置在切标签与开关各种窗口后的保持、聊天在超长/多行/链接/表情/HTML 消息下的排版与转义。
- 需真机复核：手机上点击浏览/点赞的手感，iPhone 键盘回车键的「发送」标签，聊天返回键，iPad 外接键盘下的好友面板。
- 没做：**返回键/侧滑返回不会先关闭打开着的弹窗或图片预览**（站内返回只负责切底部标签）。要做成「返回先关最上层窗口」需要把所有弹窗接入浏览器历史，牵动面很大，必须在真机上验证，没有贸然改，留作建议。

## 2026-11-07 存量帖子媒体迁移到 OSS 的脚本（用户要求，尚未执行）

- 新增 `scripts/migrate-post-media-to-oss.js`：把存量帖子的图片、视频、缩略图、封面从 Supabase 搬到 OSS，并把数据库里的引用改过去。**默认是演练**（只读数据库，列出要迁的对象，不下载、不上传、不改任何东西）；加 `--apply` 才真迁，`--limit=N` 先试几个，`--max-bytes=N` 限制本次从 Supabase 下载的总量（默认 300MB）。
- 范围只含 `uploads` 桶里「未删除的普通帖子」自己引用的媒体（帖子主媒体、附件、内容元数据里的缩略图与封面）。私聊桶、照片墙桶、头像永远不迁。旧帖挂在 `uploads` 根目录的文件会搬到 `posts/legacy_<原名>`（OSS 读取侧只认 `posts/` 与 `posters/`）。
- 每个对象先确认源文件存在，OSS 上已有同大小对象就复用（不再下载）；下载、上传、回查大小一致之后才改数据库，且是「旧值相同才改」，并发改动不会被覆盖；任何一步失败，该对象的引用保持指向 Supabase。**不删除 Supabase 上的源文件**（留作备份，不被下载就不计出站），脚本也没有删除开关。可重复运行。
- 现状清点（2026-11-07 只读查询）：要迁 39 个对象、约 101MB（26 个附件 62.3MB、8 个帖子主媒体 19.0MB、5 个旧根目录文件 19.9MB）；3 个帖子已在 OSS。整个存储桶总共只有两百多 MB，这次额度被打满不是因为存得多，而是同一个文件被反复下载（一个 18MB 的视频、聊天里一张图被下载 51 次）。
- 运行条件：Supabase 出站额度必须已恢复（迁移要先从 Supabase 下载，约 100MB）；需要 `SUPABASE_URL`、`SUPABASE_SERVICE_KEY` 和四个 `OSS_*` 环境变量（与 Render 上同名同值）。建议顺序：先演练，再 `--apply --limit=1`，确认该帖在页面上正常显示，再全量。
- 尚未验证：数据库的真实 PostgREST 读写只用假数据库测过（含「旧值相同才改」的条件），首次用真数据请务必先演练和 `--limit=1`；OSS 的真实上传与回查没有对真实桶验证。

## 2026-11-05（二）打开/关闭窗口掉帧：主线程在动画期间不再被占满

- **测量**（4 倍降速的无头 Chromium 当手机，开了 GSAP 替身）：打开个人动态时整页样式重算连续出现三四次，每次重算约 900 个元素；焦点生命周期（`07-final-overrides.js`）每次都把页面上所有兄弟节点的 `inert` 先关再开，一次打开就写了约 800 次 `inert`；转场往 `body` 里加的飞行图、压暗层也各触发一次整套重来；关闭落地那一帧还要做一次整页重算加 `focus()`；数据回来时整张列表在动画中间重绘。
- **改法**：①焦点生命周期只改真正变化的节点，`body` 子节点变化只有「加入/移除窗口」才处理，转场的飞行图和压暗层不再触发；寻找第一个可聚焦控件改成找到就停（以前要给窗口里几百个按钮都量一次布局）。②转场期间整页 inert 和移动焦点推迟到窗口落地、那一帧画完之后再做（窗口自己的 inert 状态仍然立刻更新，点击不会被吞）。③数据在动画中间回来时，个人动态列表和帖子详情的整块重绘等动画落地后再画（`xtjMorph.defer`）。④`image-load-guard` 一次排队多张图时先读完所有位置再写，不再每张图强制一次布局；`ux-features` 的照片墙整理不再在整页任何 class/style 变化（包括窗口每帧写 style）时扫描整个文档，只处理照片墙相关的变化。
- **结果**（同一环境）：打开个人动态时动画期间主线程几乎空闲，开头的长任务从约 160ms 降到约 70ms，落地帧的长任务从 90–130ms 降到约 50ms 且发生在最后一帧画完之后；帖子详情开头长任务 175ms→66ms；一次打开写 `inert` 约 800 次→约 43 次。
- **测试**：新增 `tests/morph-main-thread-browser.test.js`（动画期间不写 inert、落地后背景 inert/焦点进窗口、关闭后焦点回到头像、一次打开的 inert 写入次数上限、动画中途回来的列表在落地后才画）；在没有这次修改的主分支上其中两条失败（动画期间 637 次 inert 写入、打开写 800 次）。
- **没动**：Dock 和它的动画（切换页面时 Dock 图标的 SVG 动画每帧重算样式，是已有设计，按规定不改）。

## 2026-11-05 全站审计与修复、浏览/点赞统计面板、私密帖与上传限制

- **新功能：浏览/点赞用户统计面板**（用户明确要求）。帖子卡片和详情里的「浏览 N」「点赞 N」可点，打开同一块底部半屏面板（只占网站下半部分，上半屏页面不被覆盖）：左栏「浏览用户 N」、右栏「点赞用户 N」，每行头像 + 名字。后端 `GET /api/post/detail/:id/relations/views` 按人去重读已有浏览记录（`render-api/post-viewers.js`），无需迁移；点赞/评论分页响应多一个 `total` 字段。统计行文字与排版逐字不变（帖子页计算样式 0 差异）。浏览用户名单只给登录用户看（未登录请求返回 401，面板提示登录后查看）；点赞名单仍公开。
- **管理员看不到他人私密帖**（用户明确要求）。信息流、帖子搜索、AI 站内搜索与取帖工具、帖子媒体读取、评论与点赞入口不再对管理员豁免私密判断。保留：管理员删除他人内容的权限、管理后台的内容审核、照片墙照片的原图读取。
- **单个照片/视频最大 50MB**（用户明确要求）。前端本来就限制；`/api/oss/sign` 现在要求带 `size`，超过 50MB 返回 413 不签名。OSS V1 预签名无法把长度写进签名，这是按申报大小把关。
- **清理没用的孤儿文件**（用户明确要求，不影响线上运行）。照片墙：上传了文件却一直没创建照片记录、`photo_upload_registry` 里 pending 超过 14 天的，清理任务每小时最多扫一次、每次 100 条，走 `claim_photo_cleanup_paths`，仍被引用的跳过。帖子：用户删帖、管理员按举报删帖成功后，尽力删除该帖在 OSS 上的原图、附件、缩略图、封面。
- **举报弹窗显示 AI 检测结果**（用户明确要求）：每次点「举报」调用一次 AI 检测，结果显示在举报表单里「选择要举报的内容」下面（风险等级、说明、类型、依据）；仅供参考，不影响提交，检测失败或额度用完也不影响举报。此前结果一直挂不到页面上，却照常调用模型并扣额度。
- **用户确认保留**：发帖 `[IP-DIAG]` 日志与帖子 IP 属地显示是用户要的功能，不改。
- **审计修复（两轮，7 个板块子代理，谁发现谁修复，每个修复配回归测试）**：
  - P1 安全：OSS 直传签名加 `x-oss-forbid-overwrite`，登录用户不能再覆盖他人媒体（**上线后需真实上传一次确认签名被接受，否则上传会静默回退 Supabase**）；`read_zip` 工具不再被伪造的压缩包撑爆内存。
  - 聊天：私信重发幂等（`client_message_id`）；未读私信邮件提醒不再因已读私信超过 50 条而失效；无请求体的 POST 返回 400 而非 500。
  - 登录设置：其他标签页退出后清理旧账号快照与聊天面板；昵称必须含可见字符；自己资料卡「最近登录」与「我的举报记录」改走认证接口；被禁言账号退出后复位限制；管理员删除账号返回真实删除数量。
  - 帖子：视频封面直传 OSS 后分享页有封面；OSS 地址校验与 Supabase 同一标准；非公开帖的 OSS 跳转不再标 public 缓存；连发两条相同内容不再被当成重复吞掉。
  - 照片墙：令牌刷新暂时失败时仍按访客加载公开照片；下载文件名带扩展名；图片 404 恢复流程不再重复回调失败。
  - 小猫 AI：流结束时 `reader.cancel()` 拒绝不再触发 unhandledrejection；已删除的对话不再被 AI 站内搜索检索；换账号后托管模型目录立即同步；`web-fetch` 加总时限。
  - 服务端/管理后台：AI 消息清理改为先查 id 再删；已过期的封禁/禁言/黑名单可重新处置；`/admin/cleanup-logs` 输入校验；离线提示条初始状态与恢复修正。
  - 测试夹具：修复多处基线上过期的测试夹具与断言（断言均未放宽）。
- **未读数算上撤回的消息**（用户明确要求）：会话未读数继续把已撤回的消息计入，不新增迁移；残留的未读可用会话菜单里的「标记已读」清除。
- **仍待用户决定**：预览/头像等取舍项见审计报告。
- 浏览器模拟不代表 iPhone/iPad 真机；统计面板的 `50dvh`、底部安全区、触摸滚动，照片下载在 iOS 的文件名，离线提示条从后台恢复，需真机复核。
## 2026-11-05 窗口转场：GSAP 不再叠在转场上（关闭闪一下、头像对不准、掉帧的真正原因）

- **根因**：线上页面会按需从 CDN 加载 GSAP，`core-animations.js` 用它给 `openModal`/`closeModal` 包了一层淡入淡出。以前的测试和截图都在「CDN 被挡掉、没有 GSAP」的环境里跑，所以一直没看到这层：用户的录屏逐帧看，关闭个人动态是「窗口原地淡掉 → 整个窗口突然以满尺寸不透明闪回来 → 才开始收缩」，头像飞回去时还因为窗口先被 GSAP 挪了 12px、转场才去量起点而对不准；打开时 GSAP 又在同一个窗口上再改一遍 transform/opacity，每帧多出主线程工作而掉帧，整个关闭也因此从 320ms 拖到约 600ms。
- **改法**：`window.xtjMorph.claims(id, phase)` 告诉 `core-animations.js` 这个窗口是否由共享元素转场接管；接管了，GSAP 的淡入淡出直接让路（打开不再叠 tween，关闭不再先淡一遍）。没有被点的起点、转场不接管的窗口（登录框等）仍用原来的 GSAP 动画。
- **头像飞行**：飞行的头像按里面那张图对位（不再按带边框的外框，选择器列表会先命中外层，改成按顺序尝试），外框带边框时按内容盒；被点的那个头像/缩略图在飞行期间不画、落地的同一帧再还给它（以前飞行的图和原来的头像叠成两张，落点处看上去缺一块、闪一下）；飞行图的圆角从被点头像的圆角平滑变到目标圆角。
- **测试**：新增 `tests/window-morph-gsap-browser.test.js`，用一个会做同样淡入淡出的 GSAP 替身逐帧检查：窗口上没有任何 GSAP tween、关闭不回亮、头像起点和落点与两端头像的矩形一致（误差 1.5px 内）、飞行期间卡片头像不被画出。在没有这次修复的主分支上这两条都会失败。

## 2026-11-02 帖子媒体直传阿里云 OSS、出站流量止血

- **背景**：Supabase 免费额度 Egress 用到 4.563/5GB，只剩约 437MB；11/1 单日 Storage 出站 692MB。媒体还全部经 Render 的 `/api/uploads/media` 转发，同一份字节被 Supabase 和 Render 两个 5GB/月额度各记一次。
- **改法**：新增 `render-api/oss-media.js`（不引阿里云 SDK，用内置 `crypto` 手写 OSS V1 签名）和 `render-api/oss-sign.js`（`POST /api/oss/sign`）。浏览器拿 15 分钟签名后直传 OSS，落库的是 OSS 公网地址；`/api/post/:id/media/:position` 在原有权限判定之后 302 过去。字节不再经过 Render 和 Supabase。
- **缓存**：上传即写 `public, max-age=31536000, immutable`，文件名唯一且不可覆盖，所以同一张图每个浏览器只下载一次。这是本次省流量的主力。
- **降级**：OSS 四个环境变量不全时接口返回 `oss_disabled`，前端静默回退 Supabase 老链路，发帖不会因此失败。
- **边界**：私聊桶 `dm-private` / `dm-flash` 不迁，继续走 Supabase 私有代理（私有内容不能进公共读桶）。存量媒体本轮不迁——迁移本身要从 Supabase 下载，会烧掉剩余额度，等下个计费周期再说。
- **配套**：`post-media.js` 的 `parsePostMediaUrl` 同时识别 OSS 地址（公私两套路径格式一致）；删帖时的 `storagePaths` 排除 OSS 媒体，避免去打不存在的 Supabase 对象。
- **打通这条链路需要四处同时具备，缺一不可**（都是实测踩出来的）：
  1. OSS 桶的**跨域规则**要放行 `PUT` 且「允许 Headers = `*`」；只放行 GET/HEAD 会让浏览器预检 403。
  2. 页面 **CSP 的 `connect-src` 必须放行 OSS 域名**（`render-api/security-headers.js`）；不放行则请求在离开浏览器前就被拦，前端只会静默回退，表现为「怎么配都没用」。
  3. **Render 的四个环境变量**：`OSS_BUCKET` / `OSS_ENDPOINT` / `OSS_ACCESS_KEY_ID` / `OSS_ACCESS_KEY_SECRET`。Secret 复制时错一两个字符会得到 OSS 的 `SignatureDoesNotMatch`（403）。
  4. **数据库函数要放行**：`create_post_with_attachments` 原本要求附件真实存在于 Supabase 存储（`storage.objects`），OSS 的文件查不到就返回 `media_not_uploaded`，接口转 503，前端显示「发布结果未确认，请重试」。已加迁移 `supabase/migrations/20261102000000_oss_media_attachments.sql`，只放宽这一条存在性校验，其余校验原样保留。
- **诊断手段**：`render-api/oss-sign.js` 增加启动自检日志 `[OSS-CONFIG]`，只打印变量「已设置/未设置」不打印密钥；跨域是否生效用一条 `OPTIONS` 预检即可判定（返回 `Access-Control-Allow-Origin` 即通）。
- **图片缩略图（2026-11-02 晚）**：媒体直传 OSS 之后，信息流里 `<img>` 直接拿到的是原图（1.1MB/张），9 张图首屏就是 10MB。现在选片时在手机本地压一张 **480px JPEG（质量 0.72）**，随原图一起上传到 `posts/thumb_*`，地址按 position 写进帖子 metadata 的 `thumbs` 数组；`getPostMediaItems` 用它作为 `preview_url`（信息流列表），`media_url` 仍是原图（点开查看器）。旧帖没有 `thumbs` 就回退到服务端 `?preview=1` 预览档，行为不变。缩略图不进 `post_media_uploads` 登记表，也不参与附件校验。
- **视频封面（2026-11-02 晚）**：iPhone 上截首帧失败会让 `poster_url` 为空，帖子没有封面。根因是原来只等 `loadedmetadata` 里的 `play()`，重试窗口只有 8×250ms（2 秒），iOS 解码慢或 `play()` 被拒就放弃。现在加 `canplay` 监听兜底、`play()` 失败也继续抓帧、重试放宽到 50×400ms，总超时 12 秒 → 25 秒。
- **修掉上一轮遗留的 4 个过期断言**：`98a3a4ac` 把私有媒体缓存头从 `private, no-cache` 改成 `private, max-age=3600` 但没同步测试，`upload-access-runtime` / `photo-access-runtime` / `media-previews` 一直红着。现已同步，媒体相关 70 个用例全绿。
- 未改动：Dock、帖子页版面。

## 2026-11-01（二）共享元素转场重做、搜索面板重做、歌曲卡片、小猫接话、原图进度条对接

- **共享元素转场（参考 Apple 的 zoom transition / matchedGeometryEffect）**：窗口外框在视口里从被点元素的矩形连续变到最终矩形，位置和大小一起插值；被点的是头像/缩略图时，同一张图跟着飞进新窗口里对应的位置（关闭时飞回来）；窗口内容用一层同色遮罩先盖住再淡出，不再出现「缩小的页面缩略图在飞」；背景压暗单独淡入淡出，不再让整个窗口半透明。
- **修掉两个根因**：①动画以前在点击的同一个任务里就开始计时，主线程忙（渲染列表、解码图片）时第一帧画出来已经走了 85%，看起来像直接弹出来——现在初始姿态先画出来、下一帧才开始计时；②关闭时「先变透明再突然变实再缩小」是整个窗口外层在淡出叠加窗口自己的动画——现在压暗层单独淡出，窗口缩完那一刻同一个任务里直接隐藏。
- **接上的窗口**：个人动态、帖子详情、照片「ⓘ」详情、顶部 AI 工具菜单、小猫 AI「+」菜单、聊天里的「⋯」会话菜单 / 好友面板 / 聊天记录面板、搜索与筛选面板。以后新窗口优先接 `window.xtjMorph`（`04-posts-interactions.js`）。
- **搜索与筛选面板重做**：从顶栏搜索按钮展开的小浮层（手机贴着按钮下方、桌面右对齐，约 360px 高，以前近 640px 还把整页往下顶）；可见范围改成三段选择、用户改成横向可滑动的头像胶囊、两个日期并排、「只看我的」改成开关；点面板外或按 Esc 收起。元素 id 和脚本钩子没变。
- **帖子作者头像**：圆形会把头像照片的边角裁掉（人脸靠边的照片被切掉半边），帖子里的作者头像改成和个人动态页一致的圆角方形。
- **歌曲卡片**：App 里点「复制链接」粘贴进发帖框，发出去后帖子里自动变成歌曲卡片（封面、歌名、歌手、平台；Apple Music 有 30 秒试听）。支持网易云音乐（含 163cn.tv 短链）、QQ 音乐、Apple Music；服务端新接口 `GET /api/music/resolve`，只请求写死的几个主机、手动检查每一跳重定向、4 秒超时；不改数据库，帖子正文里仍是原链接。
- **小猫接话**：回复小猫的评论不用再 @ 它，它会接着回；上下文带上最多 4 层的对话来龙去脉，并告诉它「这是在接你上一句」。
- **照片查看器**：邻图只显示预览图，不再偷偷下载原图；翻到下一张时才读它的原图并显示进度条（以前翻页后进度条没了、图一直停在预览）；下载断了用 Range 从断开的地方接着下；超过 64MB 的不留在内存里，直接交给 `<img>`。原图 10 秒一个字节都没来就放弃这条下载、交给 `<img>` 自己加载（它自带 30 秒看门狗和「重试」界面），不会再对着进度条一直转圈。
- 帖子里点「回复」后图片偶尔空白：图片加载的可见区扩到 600px，滚动 / 键盘弹出后再按位置核对一遍。
- 评论头像立即加载（懒加载在折叠的评论区里可能一直不触发）。
- 未改动：Dock。

## 2026-11-01 窗口「从哪来回哪去」统一、评论头像、小猫能看图、原图进度条与显示对接

- 打开/关闭动画换成共用的一套：起点是被点的那个小元素（头像、缩略图、按钮，或手指落点），不再是整行的中心；只用位移、缩放和透明度（合成层），动画期间暂停模糊，打开时关掉页面自带的淡入/滑入，避免叠加造成的卡顿。
- 修复关闭时「闪一下再关」：以前缩回去后页面自带的关闭过渡又把整个窗口显示了一遍；现在缩回去结束的那一帧直接隐藏。打开/关闭中途被反向操作时也不会残留。
- 同一套动画用到：个人动态、帖子详情、个人资料相关窗口；照片查看器的「ⓘ」照片详情（从按钮展开、缩回按钮）；顶部「AI 工具」菜单；小猫 AI「+」菜单（原点在 + 按钮中心）。
- 帖子详情：本机已有这条帖子（首页或个人动态里）时先把正文和图片立刻画出来，点赞/评论区域显示「正在加载…」，完整数据到了再换上；刷新失败时保留正文，只在点赞/评论处提示。
- 评论里的头像改为立即加载（以前是懒加载，在折叠/展开的评论区里可能一直不触发，头像就停在首字母）。
- 小猫回复评论时能真的看帖子里的图片（最多 3 张，用 2 分钟有效的存储签名链接交给视觉模型）；取不到图时如实说看不到画面，视觉请求失败会退回纯文字再试一次。
- 原图进度条：位置在放大/缩小按钮那一栏的中间，写着「原图加载中…」（被进度盖住的部分不再露出）；去掉外圈阴影和高光。下载好的原图直接以内存地址显示，不再向服务器发第二次请求，进度走到头图就在手，也不会再出现「进度条满了图却过几秒才出来」；同一张图再次打开直接用内存里的原图。
- 未改动：Dock、帖子页版面。

## 2026-11-01 照片原图加载进度条、已加载的原图再次打开不再回到预览图

- 照片查看器加载原图时，出现一条小号液态玻璃进度条（约 156px 宽、16px 高，半透明，不挡照片），位置在放大/缩小按钮那一栏的中间高度，里面写着「原图加载中…」（70% 透明度，会被樱花盖住）：从空开始，随着下载进度樱花一朵朵开满；加载不到 0.25 秒时不出现；完成后淡出。开了「减少动态效果」时只保留淡入淡出，拖动/缩放时关闭玻璃模糊。
- 有总大小时按真实下载字节显示，没有总大小时缓慢趋近 90%，原图一就位走到 100%。同一张图同一时间只下载一次，切图或 4 秒兜底换加载者时接着看同一条下载，不会重新开始。
- 本次访问中已经完整加载过的原图，关闭后再打开不再先显示预览图、不再显示进度条，直接读设备上的原图（Service Worker 里只是一次 304 校验）。
- 修复 @小猫 评论回复任务重试后仍失败（日志「DeepSeek returned null」）：回复默认走了思考模式，512 token 先被推理用完、正文为空；现在评论回复关闭思考并放宽到 600 token（和其他短 JSON 调用一致）。
- 未改动：Dock、帖子页版面。

## 2026-11-01 个人动态展开动画、头像和背景图看大图、消息横幅、@小猫恢复回复

- 个人动态和帖子详情从被点的头像或帖子行展开，关闭时缩回原处（中速，只用位移、缩放和透明度，动画期间暂停模糊）；开了「减少动态效果」时直接显示。
- 个人动态页点头像可看大图（先显示已缓存的小图，再换成 1080px 的版本），点背景图也能看大图，背景图列表里只加载预览大小，点开才加载原图。头像接口新增 `size=large`。
- 消息横幅：显示头像、名字、内容和时间（「现在」或 `昨天 20:35` 这种），同一时间只显示一条，新消息替换旧的；3 秒后自动收起，也可以上滑关闭，点一下进入聊天；磨砂玻璃样式，浅色深色各一套，入场从上方滑入、退场向上滑出。实时消息到达时如果静音名单还没加载好，不再直接丢掉横幅。
- 修复「@小猫」一直不回复：线上数据库缺迁移 038 的 `next_retry_at` 字段，后台取不到待办任务；补上字段后又发现查「是否已回复」时读了不存在的 `comments.updated_at`，现已去掉。小猫现在知道帖子带着图片/视频、自己看不到画面，会如实说明，不再编造。
- 未改动：Dock、帖子页版面。

## 2026-11-01 帖子详情的点赞/评论全部显示、个人资料头像不再反复加载

- 帖子详情里的「点赞用户」「评论记录」去掉上一页/下一页：全部直接显示，数量多时第一页之后的内容在后台自动接着加载，底部显示「正在加载更多…」，失败有「重试」。
- 点赞用户现在带头像（没有头像时显示首字母），时间改成简短写法（今天只显示时分），两列以上的宽屏自动排成多列。
- 个人资料卡的头像不再懒加载，也不会在已经显示同一张图时把它拆掉重建，反复打开不再闪空白。
- 手指按到头像的瞬间就开始请求这个人的个人动态，点开时数据多半已经到了；正在请求时点开会等这一次，不会重复请求。
- 未改动：Dock、帖子页版面、接口。

## 2026-11-01 小猫AI秒开、个人动态缓存、照片预览更跟手

- 点「小猫AI」立刻切到 AI 页面：原来先出一个几乎空白的页面，只有「返回」和一行加载文字，等 AI 脚本下载完才有内容。现在先出带标题栏、「有什么想聊的？」和输入框的页面外壳；AI 脚本在页面空闲时提前加载，手指落在 AI 入口时再提前一次（省流量模式和 2G/3G 不预加载）。
- 个人动态存在本机：关闭后再点开立刻显示。看别人的页面 10 分钟内不再请求服务器，看自己的页面先显示再在后台静默刷新；发布、删除、修改动态会让缓存失效，退出登录时清除。
- 照片大图预览：左右切换到原图还没下好的照片时，不再黑屏等待，先显示预览图，原图在后台下载解码好后无缝替换。
- 右上角关闭按钮在拖拽时和静止时是同一个样子（统一为拖拽时那种无磨砂的通透状态），也少了一层模糊计算。
- 放大、拖拽图片时，位置和缩放不再写在整个预览层上，而是只写在图片自己身上，减少每一帧要重算样式的范围。
- 未改动：Dock、帖子页版面、原图校验与缓存逻辑。

## 2026-11-01 省流量：图片存在本机、帖子加载兜底、聊天时间分隔

- 聊天图片、资料页图片现在存在你自己的设备上：同一张图不再每次打开聊天都重新下载。此前每次拿到的是带新签名的链接，浏览器认不出是同一张，Supabase 日志里同一张聊天图 24 小时内被下载了约 21 次。现在按图片自身的路径记住，上限 160MB、保存 30 天，退出登录时清除。打开大图仍然是原图，帖子和照片墙原有的原图缓存逻辑不变。
- 帖子加载更稳：服务器刚被唤醒较慢时，2.5 秒后先显示本机保存的上一次帖子，真实数据到了再替换（输入或翻看下面内容时不打断）；请求失败也先显示旧帖子并自动重试，不再只剩红色的「帖子加载超时」。保存的帖子只给同一个账号看，退出登录时清除。
- 聊天消息之间加入居中的时间分隔，像 iMessage / 微信：第一条消息前、间隔 5 分钟以上、跨天时出现「今天 12:37」「昨天 20:35」「周三 09:00」「10月31日 20:35」「2025年12月24日 23:59」；气泡里原来的小时间和已读状态保留。
- 深入研究卡片的研究看板在上一版已移除，本次没有再改。
- 未改动：Dock、帖子页版面、原图预览与 ETag 校验、后端接口。

## 2026-11-01 弹窗遮罩统一、输入弹窗键盘焦点；测试夹具修复

- 弹窗遮罩统一：删除/确认/登录/注册/统计弹窗的遮罩此前被旧规则压成 12%–20%（深色几乎不压暗），统计弹窗还带模糊；现在与其他弹窗一致（浅色 40%、深色 62%、无模糊）。照片删除的玻璃确认框保持原样。
- 弹窗输入框（xtjPrompt）：Tab 不再跳到遮罩后面的页面，并带有标题名称，读屏可读。
- 测试夹具：修复小猫 AI、聊天、管理员退出相关测试里过期的夹具（生产代码未改，用户看不到变化）；OpenRouter 测试的公开期截止时间不再写死。

## 2026-11-01 头像：缩成小图、长缓存、加载失败会重试

- 根因：有的用户头像是存在数据库里的 base64 原图（一张约 2.9MB），批量头像接口把它原样返回，每次打开页面都要下载近 3MB、耗时 3 秒多；这个超大值还会写进浏览器本地缓存，撑爆存储配额导致整张头像缓存写入失败，于是头像每次都要重新加载或显示不出来。存储里的头像原图也有 0.5MB，却只显示在 42px 的圆里。
- 新增 `/api/avatar/image/<用户>?v=<版本>`：所有头像（base64 的和存储里的）统一缩成 192px 的 WebP（约十几 KB），地址里带头像版本，浏览器可缓存一年，换头像地址就变；批量和单个头像接口只返回这个地址，不再回传图片数据。
- 头像图片加载失败（服务器刚被唤醒、网络抖动）时先重试两次，不再立刻换成首字母并作废缓存；本地缓存里旧版本留下的 base64 头像会被丢弃。

## 2026-11-01 iPad／桌面工作台：去掉外框色块、键盘弹出时导航不再飞起来

- 四角那圈叠着的方块：外壳 `.app-container` 还带着早期「悬浮卡片」布局（≥1024px）留下的 16px 内边距，而面板的圆角后来已经去掉，于是侧栏和内容区变成直角矩形，四周露出一圈底层渐变，看起来像套了几层色块。工作台现在铺满窗口，窗口不比外壳宽时也不再有左右两条细边线。
- iPad 弹出键盘时导航「飞起来」：侧栏里的导航是 `<nav>`，继承了全站的 `nav { flex-wrap: wrap }`；键盘弹出后侧栏变矮，竖排的五个入口被折成多列，多出的列溢出到右边的内容区上。现在导航不折列，侧栏太矮时在自己里面滚动。
- 范围：只改了工作台外壳与侧栏导航；底部 Dock 的计算样式 0 差异，手机宽度的帖子页 0 差异；桌面宽度帖子页整体少了 16px 的外框偏移（预期）。
## 2026-10-31 页面标题改回 xtj

- 浏览器标签、iPhone 多任务和 iPad Safari 里显示的页面标题改回「xtj」，去掉之前审计时擅自加上的「· 照片墙与社区」。
- 未改动：Dock、帖子页、其他任何界面。

## 2026-11-01 帖子页：回复评论、IP 属地、头像

- 回复评论：每条评论后面有「回复」按钮，点开后输入框出现在那条评论下面，发送后回复缩进显示在它下面（首页和帖子详情页都可用）。正在写的回复在评论区被实时刷新时不会丢。此前点击没反应有两层原因：前端根本没有回复入口，另外 `core-animations.js` 里包装 `openComment` 时丢掉了第二个参数。回复所需的数据库迁移已在线上生效。
- IP 属地一直「解析中」：台湾、香港、澳门的 IP，不同解析源一个当成「国家」、一个当成中国的省份，多数表决得不出结果，整次解析判失败，重试多少次都一样，最后变成「未知」。现在统一按「中国 · 台湾/香港/澳门」归一，公开显示为「台湾」等。
- 头像：通过网关返回的头像图片加一天的浏览器缓存（头像路径每次上传都不同，不会读到旧图），不再每次打开页面都回源核对；发布新帖、评论区局部刷新、帖子详情里的新卡片，头像未缓存时会自动请求并补上，不再一直是首字母。
- 未改：个人资料里「发布历史」的缩略图仍每次向服务端核对权限，这部分的提速需要改访问策略，没有动。

## 2026-10-31 每日自动化维护工具与手册

- 新增 `docs/automation-playbook.md`（每日会话的铁律、各板块工单、PR 模板、整合流程）和 `scripts/maintenance/`：可复用的页面驱动 harness、小猫 AI 流式模拟、前端与后端冒烟、Dock 与帖子页计算样式对比、PR 规则检查、PR 合并助手、测试对比、一次性 PostgreSQL、流畅度测量。
- 每日会话的唤醒时间按 Pro 套餐每 5 小时重置一次额度的规则错开，并按用户要求避开 Claude 高峰期、从凌晨 3:00 之后开始：03:03–08:03 四个、08:08–13:08 四个（含大哥整合），任意 5 小时内最多启动 4 个。
- `.gitattributes`：`CHANGELOG.md` 与 `docs/current-product-decisions.md` 使用 union 合并，多条分支各加一条记录时不再互相冲突。
- 没有改动产品代码、Dock 和帖子页。

## 2026-10-31 聊天发送遇到瞬时断线自动恢复

- 发送时请求没拿到回包（Safari 显示「Load failed」，多见于服务器正在重启部署或网络瞬断）不再直接变成红色失败气泡：自动等待 2／4／8 秒再试。每次重发前先查会话最近消息，确认这条是否其实已经入库，已入库就当成功，没入库才重发；连查询都失败就继续等，不会在结果未知时盲目重发造成重复消息。附件按上传对象在服务端幂等，直接重发。
- 仍然失败时气泡和提示显示「网络连接中断，请检查网络后重发」，不再是英文的「Load failed」。
- 未改动：服务端接口、Dock。

## 2026-10-31 小猫 AI 搜索行与顶栏

- 思考模式下，时间轴里的搜索行在搜索词后面直接显示「找到 N 个网页」，不用展开才看到；去掉右边的小三角，点搜索词或条数都能展开/收起搜到的网页。
- 正文上下方的「已联网搜索 · N 条 · 展开」在时间轴里已有搜索行时不再显示；没有时间轴搜索行的消息（如关闭思考）保持原样。
- 顶栏按钮点击区放大到 44px，删除当前对话收进最右的「⋯」菜单；回复中点「新对话」会先停止当前回复再新建。
- 回复完成后点「已思考」能展开思考原文；短回复在流式时 450ms 内进入气泡。
- 回复长按/右键菜单改成一列式列表；很长的回答流式时只补丁末尾变化的部分。
- 深入研究：强度/模型选项改成浮层，选好自动收起；去掉旧的研究看板；卡片外面直接显示实时搜索和读取的网页；摘要里的模型名显示成「V4 Pro / V4.1 Flash」。
- 深入研究额度：研究接口自己写死的每小时 20 次改为和小猫聊天一样的每 IP 上限；限流或上一个请求未结束的 429 如实提示，卡片上直接写出原因，不再显示「额度已达上限」或笼统的「连接中断」。
- 小猫新增 25 个工具（用户明确要求）：
  - 公开知识类 15 个：维基百科摘要、论文检索（OpenAlex 被拒时自动改用 Crossref，也可选 arXiv）、按 DOI 查论文、引用格式（BibTeX / GB/T 7714 / APA / MLA）、GitHub 仓库与 issue、npm / PyPI 包信息、依赖漏洞（OSV）、StackOverflow 等问答、Hacker News、维基数据事实、英文词典、RSS 订阅、新闻标题（GDELT）、网页历史快照。请求都走和读网页相同的防内网访问通道，限定 https，结果带来源链接。
  - 智能体类 9 个：我的动态汇总、照片时间线、站内跳转按钮、「开始深入研究」按钮、并行子任务、事实核对、回答自查、笔记空间（跨对话保存的文本笔记）、结构化结果卡片（对比表 / 时间线 / 清单 / 数据概览）。另有 memory_update 用来修改已有的长期记忆。
  - 并行子任务由快速模型执行，只读，最多 4 个、每个最多 3 轮工具、55 秒，每轮对话最多两次；它们的模型用量单独记到用户账上。
  - 笔记空间复用已有的「工作台成果」存储（note 类型），不需要新的数据库迁移。
  - 「站内跳转」「开始深入研究」只给按钮，点了才执行；深入研究要几分钟并消耗额度，所以由用户确认。
- 工具定义按需精简：普通聊天里，用户这句话没涉及的工具组只发精简定义（名称、一句话说明、参数名与类型、必填项不变），涉及的话题、长消息、带附件或链接时发完整定义；所有工具始终可见，不会出现「提示词说有、工具里没有」。小聊时每次请求的工具定义约少 25%。研究和深度思考的 worker 不带给用户的卡片、按钮、并行子任务和笔记空间。
- 回答自查（self_check）：模型发出回答前把草稿交给快速模型当审稿员，返回未回答的问题、无来源的数字、可能的矛盾和口径不一致；回答里有关键数字日期或问了好几件事时才用，每轮最多两次，用量单独计费。回答是实时流出的，所以自查放在发出之前，而不是事后补。
- 提示词按需拼装：普通聊天里，能力说明按这句话涉及的工具组拼装（小聊时系统提示约短 30%），规则部分每次都一样；研究、深度思考仍用完整版。同一个对话里这个范围只增不减，避免系统提示和工具数组一轮一变而废掉上游对前缀的缓存。含「方案、分析、调研、报告」这类任务词或超过 60 字的消息，一律给完整定义。
- 评测集：`tests/ai-tool-routing-eval.test.js` 里有约 67 条真实场景，每条写明需要哪些工具，断言路由后这些工具仍拿到完整定义、提示词仍描述它们。第一次跑就发现了页面元信息、词典、历史快照、维基数据的关键词覆盖不到、长消息阈值太高、笔记和记忆那一行提示词在路由到「智能体」组时被漏掉，已修。平均每个请求的工具定义约少 18%，小聊约少 25%。
- 新对话：创建中顶栏「+」变成转圈图标并保持可点，再点会提示「正在创建新对话…」；请求 10 秒无响应会提示超时并解锁。当前已是空的新对话（输入框、附件也为空）时再点不再向服务器反复新建，只提示并聚焦输入框。
- 正文第一个字就直接进气泡，不再先挂成时间轴上的圆点句再变成气泡；紧跟着工具调用的那句话仍会收回时间轴当过渡句。思考流结束后不再留下夹在思考与气泡之间的那根竖线光标。
- 「已思考 N 秒」整体往右挪 8px。
- 网页搜索不再显示搜索服务商（「· DeepSeek 官方搜索」「Tavily 搜索」等），包括旧历史记录。
- 站内搜索结果不再整块铺在对话里：折成一行「找到 N 条站内结果」，点调用内容展开。
- 天气、计算、读网页等工具行去掉「查看数据」摘要，点这一行（如「查询天气 福州」）直接展开数据，键盘 Enter/空格同样可用。过渡句的箭头统一靠右对齐，工具行不再有角标。
- 被打断（发新消息或点暂停）且还没有正文的回复不再留下空白气泡；「已停止，可点击继续」改成柔和的灰绿提示，「继续生成」改成和网站一致的圆角矩形薄荷按钮；失败的工具行在时间轴里用红色警示三角，不再是一块红方块。
- 智能体：单个工具调用有执行时限（搜索/读网页 45 秒、文档与文件 60 秒、代码沙箱 75 秒、其余 30 秒），超时当作失败交给模型换思路，不再因为一个工具卡住整轮就没有回复；每次请求都带上北京日期（含星期），不再只在问题里出现「今天/最新」等词时才带，避免多花一轮查时间和拿旧年份搜索；提示词补充并行调用、失败重试梯度、绝不因工具失败而不回复、收尾自检。
- 智能体新能力：长期记忆（`save_memory` / `list_memories` / `forget_memory`，记住你明确要求或长期稳定的偏好，对话开头自动带上，可随时让它列出或忘掉；游客不可用，拒绝保存密码、密钥、证件号、银行卡号）；向你确认（`ask_user`，需求有歧义时给 2~4 个选项卡片，点选项即作为你的下一条消息发出）；同一请求内相同的读网页、天气、汇率、行情、文档调用只真正执行一次；提示词增加答案核查（关键事实读原始出处、数字至少两个来源、矛盾并列、无法核实标为未核实）。数据库新增 `ai_user_memories` 表（迁移 `20261031180000_ai_user_memories.sql`，已应用到线上，服务端专用、开启 RLS、随账号级联删除）。
- 「我的」页面新增「AI 记忆」入口：点「管理」打开记忆管理弹窗——查看小猫记住的全部内容（类型、日期）、单条删除（点两次确认）、手动添加（同样拒绝密码、密钥、证件号和银行卡号）、清空全部（站内确认框）、「使用记忆」开关（账号设置 `ai_memory_enabled`，跨设备同步；关闭后小猫不使用也不保存新记忆，仍可查看和删除）。新接口 `GET/POST/DELETE /api/user/ai-memory`，只能操作自己的记忆；记忆逻辑抽到 `render-api/ai-memory.js`，模型工具与页面接口共用同一套校验和上限。读取开关失败时按「关闭」处理，不会因出错而忽略用户的关闭设置。
- 发送动画：用户发消息时，整条消息（气泡和时间）从输入框的位置飞到会话里落定的位置（约 300~460ms，只用位移、轻微缩放和透明度）；点选反问卡片的选项时从那个选项出发；继续生成、重新生成这类程序触发的发送不做动画；减少动态效果时直接出现。
- 深入研究改成 Claude 的样子：研究页里先出两行引导（「正在启动深入研究」和一句说明），然后是一张精简卡片——图标、研究主题、来源头像叠放、「N 个来源 · 用时」、右箭头；去掉粒子动画、阶段标签、进度条，等待时只有三个点。点卡片打开底部面板（桌面是右侧面板）：时间线（研究计划已创建 → 已收集 N 个来源，仍在继续… → 正在综合 → 研究完成）、「主要来源」（按域名汇总的前 4 个，数量和条形图实时增长）、全部来源列表（安全外链）、研究过程、停止研究；手机上可向下拖动把手关闭，Esc 关闭并把焦点还给卡片，减少动态效果下无动画。报告直接排在卡片下面，不再有上方的一长串来源链接，来源收进面板；操作按钮改成圆角矩形。来源头像用域名首字母，不请求任何外部 favicon。研究强度和模型收成输入框上方的一行摘要（如「深度 · V4 Pro」），点开才显示选项。历史里的研究记录也是同一张卡片。事件流和状态逻辑不变。
- 未改动：Dock、帖子页。

## 2026-10-31 聊天连发不再排队提示

- 连续发送文字时，每一条的气泡立刻出现在会话里并显示发送中，不再弹「已排队，上一条发送完成后自动发出」；后台仍按顺序逐条发出，沿用同一个气泡和幂等键，不会重复或乱序。待发送上限从 5 条提高到 50 条；排队期间切走会话，未发出的气泡会被撤掉并提示。
- 草稿同步失败的提示 30 秒内只出现一次，服务器不稳时不再每发一条就弹一次。
- 带附件的发送被上一条占用时不再无提示地丢掉点击，会提示稍候。
- 聊天图片请求一直不返回时，20 秒后自动重试两次，仍不行才变成「查看图片」按钮，不再无限停在占位。
- 未读超过 200 条时，标记已读按 200 条分批发送；原来服务端只处理前 200 条，其余永远留在未读。
- 排队期间切走会话：没发出的文字放回原会话的草稿，不再丢失。
- 聊天图片下载未完成时显示从左到右的扫光占位，不再是一整块空白；完成后自动去掉，减少动态效果时不动。
- 未改动：Dock、附件批量发送规则、服务端接口。

## 2026-10-31 照片墙：选图面板缩略图与上传失败原因

- 选择照片后的面板不再把原图直接当缩略图（12 张手机原图会被整张解码，面板打开慢、吃内存）；改为逐张解成 480px 宽的缩略图，不支持时才回退到原图。上传的文件字节不受影响。
- 上传失败显示服务端给出的真实原因：额度用完、不是有效图片、服务器忙、上传编号冲突；403 不再一律显示「登录已过期」。

## 2026-10-31 照片墙：上传提示、扫光亮度与预览流畅度

- 上传成功改为页面顶部提示（约 2.5 秒，多张显示「上传成功，共 N 张」），不再在照片列表底部留结果卡片；失败、部分完成、有跳过文件或列表刷新失败时仍显示底部卡片和重试按钮。
- 照片墙未加载格子的扫光降低亮度（浅色 .78→.46，深色 .15→.08），并去掉旧样式叠加的第二层白色扫光和模糊。
- 预览放大缩小、拖动、左右滑动：滑动轨道常驻独立图层，照片只在手势或缩放动画期间提升图层，结束后释放以重新清晰栅格；手势期间暂停工具栏、关闭按钮的背景模糊，抬手后恢复。
- 上传更快：服务端上传接口不再等待展示缩略图编码完成才返回，后台编码；首次打开仍复用已完成的结果，不重复下载原图。
## 2026-10-31 帖子页 Bug 巡检

- 修复：站内确认框的「删除」会被判成取消。`xtjConfirm` 每 120ms 检查遮罩是否还在，而确认按钮先摘掉遮罩、关闭动画结束（约 280ms）才执行回调，于是首页点评论的「删除」再确认后什么也不发生，聊天会话、研究会话等走同一个确认框的删除也受影响。现在关闭动画期间不再当作取消。此前测试都把 `xtjConfirm` 替换成了桩，所以没发现；新增测试驱动真实的确认框。
- 修复：评论或帖子时间数据无效时不再显示字面的「Invalid Date」，改为留空。
- 修复：刷新信息流后，同一个用户对同一帖子的点赞会以两条记录并存（本地乐观记录没有 id、服务端记录有 id，合并时按 id 当键）。服务端返回 `like_count` 时界面不受影响，退回到数记录条数的路径会多算一个。现在按（帖子，用户）去重，与数据库唯一约束一致。
- 测试：`post-attachments.test.js` 的沙箱缺少 `normalizePostForRender` 等依赖，导致 8 条图片测试和评论预览测试一直在失败；补齐后恢复，评论预览契约重新有测试覆盖。
- 排查后确认没问题：恶意昵称／内容（引号、HTML、脚本）在帖子和评论里都被正确转义；超长无空格评论不撑破布局；连点点赞最终状态正确；空白评论不会发出请求；小猫实时回复使用新的头像和缩进结构。

## 2026-10-31 帖子评论区头像与回复层级

- 评论区按用户确认的预览重排：每条评论带圆形头像（有头像显示头像，没有则按用户名取一种柔和底色加首字母），昵称和时间同一行，正文在下面；小猫评论用线稿猫头头像加浅绿「AI」徽标，不再是 🐱。
- 回复缩进到上一条评论的正文列并使用较小头像；第三层起不再继续缩进，改在正文前加「回复 @某人」。首页和帖子详情页共用同一套渲染，小猫实时回复插入的结构与它一致。
- 评论行高不再要求不超过 40px，对应测试改为检查单行高度；删除按钮权限判断不变。
- 未改动：发帖框、帖子头部、操作栏、底部 Dock。「回复某条评论」的输入入口尚未做：评论接口目前不接收被回复的评论 ID，需要后端一并改。

## 2026-10-31 照片预览与小猫 AI 过程

- 照片预览：放大／缩小图标恢复（右下角工具栏上方的一对圆按钮）；左右箭头加半透明圆底，亮色照片上也看得见。
- 打开照片更快、不闪：预览图先出，原图在预览到达后再下载，换入时垫着预览图；等待时用从左到右的扫光代替「小草」动画；照片墙未加载的格子同样是扫光。预览手势期间不再逐帧强制重新排版。
- 小猫 AI：思考直接显示，写出过渡句或开始调用工具时自动折进那一步，再接着思考；工具调用展开，回复完成后一起折叠成「已思考」；顶栏、输入栏去掉实时模糊。

## 2026-10-31 UI 阶段第二批

- 动效：弹窗、提示、面板入场去掉回弹曲线；提示入场 200ms、退场 160ms，不再带红色光晕；公告和举报弹窗关闭有淡出；深入研究进度卡去掉弹跳入场；照片墙进入只做透明度。
- 「我的」：两个已开启/已关闭按钮改成开关；清理、导出、管理、重试改为圆角矩形。
- 照片墙：头部重排（标题和上传一行），控件圆角矩形，相册标题改为「10 月 31 日 · 周五」；预览超过 7 张时显示「3 / 14」，占位底色改为中性近黑。
- 深入研究页：顶栏改成带边框的单行图标按钮，发送键改实心薄荷，输入栏一行，空状态用线稿猫头。
- 桌面小猫 AI 页消息和输入区限宽约 760px。
- 未改动：底部 Dock、帖子页 UI、液态玻璃样式。

## 2026-10-30 UI 阶段：AI 页与弹窗

- 小猫 AI 页顶栏整理成带边框的单行：返回、猫头 + 小猫、深入研究、历史、新对话、删除；历史页里历史按钮显示为返回。回复气泡保留。
- 自己的消息气泡改薄荷底配深色字；发送键改实心薄荷、圆角 14；加号、麦克风改圆角方块。
- 公告、个人资料、个人动态弹窗卡片改为实底，不再透出后面的文字；✕、📷、🔔、📝、📢 换成线稿图标，公告空状态用线稿猫头；「发消息」改成实心圆角按钮。
- 未改动：底部 Dock、帖子页 UI、其余玻璃样式。

## 2026-10-30 前端审计 Bug 修复与 AI 流式顺滑

- 小猫 AI 回复里的表格有了边框、表头底色和内边距，不再表头居中、内容靠左；`>` 引用块按引用渲染，不再显示成字面的「> 」。
- 隐藏弹窗和隐藏面板里的骨架屏动画一直在跑，流式回复时每帧都被迫重绘，现已暂停；时间轴新一拍的淡入去掉模糊滤镜，只用透明度和位移。流式每个分片不再重复添加或移除气泡 class，工具活动头部只在内容变化时写入。
- 提示：相同文字不再叠加，同屏最多三条，按字数延长停留，容器加读屏播报。
- 启动不再闪现「服务配置暂不可用」：占位密钥在运行时配置同步前按加载处理，20 秒仍未就绪才报错，且不会盖住已显示的帖子；个人记录在客户端就绪前不再抛错。
- 帖子区超过 6 秒仍在加载时提示服务器可能刚被唤醒，15 秒出现重新加载；彻底失败改成真正的按钮，点击只重试帖子列表。
- 弹层：公告、举报补 `role="dialog"`；个人资料等普通弹层支持 Esc 关闭。
- 原生 `confirm` / `prompt` / `alert` 改成站内确认框和输入框（评论删除、对话删除、研究会话删除、会话重命名、置顶旧路径）。
- 深色模式：个人资料弹窗信息行不再浅色底配浅色字，弹窗不再透出后面的文字；「我的」页深色下统计磁贴后的直角底板去掉，个人卡片补左右内边距；点头像看到的个人动态页，文字头像不再白字压白底。
- 超长历史用户名在帖子头部省略显示；隐私下拉在设置缺失时保留默认选项而不是空白。
- 去掉按设备硬件划分的低性能档，所有设备统一体验；系统「减少动态效果」仍生效。
- 页面标题改为「xtj · 照片墙与社区」，并加 `theme-color`。

## 2026-10-30 小猫 AI 去推荐追问与免费搜索修复

- 去掉回复下面的「猜你想问」，页面不再显示，也不再请求服务端生成推荐问题。
- OpenRouter 免费模型不再拿到 `tavily_search`，避免反复调用必然失败的付费搜索；提示改为 OpenRouter，不再误写成 MiniMax。
- 「重试这一步」改为无底色无边框的绿色文字按钮；时间轴句子行与工具行统一 30px 行高，过渡句字号加大到 14.5px。
- 自定义模型工具调用到 3 分钟或 24 次后强制收尾，先给出正文。

## 2026-10-30 小猫 AI 过渡句由思考补行

- 模型没有单独写过渡句、直接调用工具时，用这一步思考的最后一句补一行，时间轴不再只剩工具行；有正式过渡句时替换这句，不重复。这条覆盖此前「没有过渡句就不补」的约定，所有模型统一。
- 每一轮工具有了新的思考就另起一拍，工具不再全部堆在第一句下面；英文思考按句号切分最后一句。

## 2026-10-30 小猫 AI 搜索行布局与工具轮次

- 「找到 N 个网页」移到搜索标题或查询词同一行，箭头排在它后面；展开的网页列表换到下一行、左对齐并占满宽度，不再缩进到右侧或超出屏幕。工具图标与文字首行垂直居中。
- 站内搜索结果默认只显示前四条，标题与时间同一行、摘要一行，其余用「展开全部 N 条」展开，卡片不再铺满整屏。
- 自定义模型的工具轮次上限从 10 轮提高到 16 轮，总时长仍为 30 分钟；同一工具同一参数第三次起会在结果里提示模型收尾，减少相同查询的反复循环。

## 2026-10-30 小猫 AI 时间轴保持展开与搜索图标

- 正文开始和回复结束后，思考时间轴继续留在正文上方，不再自动收起；顶部只在用户点击时折叠，思考原文仍默认收着，正文出现时连同中途展开的单句一起收回。
- 还没有过渡句时，顶部「正在思考中」点开可以看到已经到达的推理，搜索行留在原处；有过渡句时顶部只开合时间轴。没有思考原文的句子不再响应点击。
- 修好时间轴里一直没有显示的工具图标：补上伪元素生成与定位，并取消轮次容器的裁剪；搜索显示地球，阅读网页显示文档。
- 新的一拍、一次搜索、展开的思考原文和第一次出现的正文使用同一套淡入和轻微位移，同轮工具行错开 30ms；减少动态效果或低性能档直接显示。

## 2026-10-30 小猫 AI 过渡句和回复菜单

- 思考原文不再当成过渡句。时间轴只显示模型写给用户的短句；没有这句时只留搜索行。点「已思考」展开时间轴，不把原文再铺一遍。这一轮结束就收起。
- 搜索行在思考模式下是图标、搜索词和箭头，条数放进展开后的结果。
- 复制、朗读、收藏、分享和重新生成改到正文右键或长按的卡片里。

## 2026-10-29 私信阅读、转发和历史窗口

- 禁言后仍可打开会话阅读记录，发送、闪图和转发继续被拦住。不是好友时，拖入附件和闪图跟输入框一起停用。
- 转发按一条新的私信发出。图片、视频、音频和文件会先下载再重新上传，不再把原文或签名地址直接交给对方。
- 向上翻历史时，未发出和发送失败的气泡会留下来。窗口里放不下的更新消息，用「查看更新的消息」回到最新一页。搜索跳到的那一段可以继续加载更早的记录。
- 排队的文字会带上当时的引用。闪图不能被滑出回复。会话列表可以用键盘打开。轮询在会话里是 60 秒，回到列表是 5 分钟。删除记录不再把服务端已经确认的条目裁掉。表情回应菜单保持关闭。

## 2026-10-29 时间轴句子、淡出和操作按钮

- 思考开启时，工具行上方会显示这一步的思考句。模型没有单独写过渡句时，用刚写下的思考句补上；下一组工具带着新的思考时另起一行。空白句子不再占一行。
- 过程行进入时淡出并轻微模糊，落定后变清晰。搜索进行中保留图标的透明度呼吸。正文保持不透明。
- 「重新生成」和「继续生成」改成和顶栏一样的小按钮。

## 2026-10-29 小猫 AI 审计修复

- 思考开启时，过渡句先留在时间轴上。正文出现换行或写得较长、并且没有紧接着的工具调用时，才收进「已思考」。很短的正文在这一轮结束时进入气泡。正文已经进入气泡后，后面再来的思考不再把时间轴重新撑开。
- 深入研究可以加载更早的消息。研究历史一次显示 50 条；执行迁移 `20261029225000_ai_research_history_page.sql` 后，更早的研究也可以继续翻。
- 新对话和关闭面板后，聊天历史不再拿过期列表充数。空的研究会话、创建失败和删除后重建失败都会保留或明确提示。
- 研究流 180 秒没有新数据就停止。

## 2026-10-29 思考过程收进已思考

- 过渡句不再用白胶囊。正文开始后，思考原文、过渡句、网页搜索和工具调用一起收进「已思考」，点开再看整段过程。
- 收起时的思考原文直接写入，不再每个字重排；回答按更大的片段铺开。

## 2026-10-29 首屏、大图和小猫 AI 少等一轮

- 已登录用户的帖子首屏和令牌刷新同时开始，同一账号的提前请求可以直接用。本地缓存先显示，刷新在后面进行，不再为会员标记整页重画。
- 帖子大图先用 1080 预览占位，原图到达后再替换。相册封面和失败重试走原来的并发队列。提前预加载的也是预览，不是原图。
- 打开小猫 AI 时，手里已有令牌就直接拉记录。短时间内不重复拉额度、会话列表和自定义模型。消息区立刻显示正在加载。
- 一条很长的聊天记录先画出最近一段，其余在下一帧补上，阅读位置留在最新消息。

## 2026-10-29 小猫 AI 思考时间轴

- 打开思考时，过渡句和中间的搜索连成一条竖线。过渡句无气泡，右边箭头展开这一步的思考；思考原文默认收着。正文仍是下面唯一的气泡，普通句子按帧铺开。
- 关闭思考时的短气泡和搜索行保持原样。

## 2026-10-29 思考过程排版与历史会话关闭

- 思考过程按固定栏宽排版：展开瞬间和展开之后使用同一宽度、同一段落换行，不再随内容收缩或在单词中间断开。已有思考在回复结束后保留，点开时避开顶栏和输入栏。
- 历史会话关掉或打开某一条之后，不再在左侧留下无法退出的列表。关闭、Esc、「历史」和「关闭」都能回到聊天。

## 2026-10-28 前端加载提速与审计问题修复（v0.96.0）

- 首屏资源调度：`supabase.min.js` 与 `core.min.js` 增加 `preload`，只提前下载、不改变 defer 执行顺序；`core.min.js` 原本排在第 31 个 defer 脚本，受同源连接数限制被前面的小文件挤晚。小猫 AI 模块的预取由「DOMContentLoaded 后 2 秒强制下载」改为「`window.load` 之后空闲时下载、8 秒兜底」，`saveData` 与 2G／3G 网络不预取，按需打开时仍有骨架屏兜底。
- 修复小猫 AI「一直卡在正在加载、整页点不了」：按需注入的模块脚本会被首屏大图请求挤在连接队列里（线上实测 45 秒无响应），而骨架屏没有任何退出入口，用户只能刷新。现在加载骨架左上角常驻「返回」，8 秒后提示网络较慢，点击即作废本次打开、收起面板、恢复滚动并回到帖子页（不依赖 ai-agent 已加载）。同时给 `ai-agent.min.js`、照片墙 `data／render／photo-wall` 与图片预览两个模块加 `preload`，让它们在图片之前拿到连接；`ai-agent` 仍为单次请求（实测 1 次，preload 命中）。
- 低性能档降级补完：此前 `html.perf-lite` 只关闭了类名含 glass／backdrop 的模糊，`:is(button, …)` 通用规则仍给每个按钮（含大面积 `button.post-media-cell`）加 `backdrop-filter`，实测 188 个元素在跑合成模糊层。新增 `--button-glass-blur: none` 与写死模糊的组件收敛，低性能档降到 30 个；balanced／full 档位视觉不变，底部导航未触碰。
- 信息流渲染：`normalizePost` 按对象身份加 `feedStateVersion` 记忆，单张卡片从 7 次解析降到 2 次；切片覆盖检查未合并新页时不再重复执行整段 `feed.innerHTML` 重建。渲染结果与排序保持等价。
- 小猫 AI 运行时：研究卡的 rAF 动画与 elapsed／进度计时器在卡片脱离文档时自停并释放监听，避免切会话或新建对话后永久空转；`_thinkingLog` 单块截断到 4000 字；会话列表的本地标题映射由每条会话解析两次改为整表解析一次。
- 三处 P1 卡死：流式 `done` 时助手气泡已被移除会跳过 `S.sending=false`，导致发送永久禁用；站内搜索 `finally` 被 `currentSearch()` 拦住，关闭面板后提交按钮永久 disabled；删除／新建会话与关闭面板自增 `historyRequestId` 却未复位 `S.loading`，历史恒为空。
- 统计数据：`applyStatSnapshot` 只允许服务端快照写入 `statCacheTime`。此前本地回填也会写，`hasUsableStatCache()` 立即为真，服务端快照在常规路径永不请求，「总浏览」长期为 0 并显示「暂无用户浏览记录」。`/api/stats/snapshot` 同时补过滤 `is_deleted`。
- 安全与稳定：`/api/report` 反查帖子归属并要求与 `target_user` 一致，防止用 A 的帖子举报 B 诱导封禁；公告删除严格限定 `media_type='__ann__'`（此前 NULL／空串可删普通帖）；生图代理改为 png／jpeg／webp／gif 白名单并输出 `nosniff`，阻断 `image/svg+xml` 同源 XSS；`visitCache` 在清理非当日键后补硬上限；`unhandledRejection` 达阈值改走 `gracefulShutdown`，不再直接 `process.exit` 切断进行中的 SSE 与落库；AI 动作清洗正则由 `\S*` 改为有界 `\S{0,64}`，消除无空格长文本的 O(n²) 回溯。
- 数据库：新增 `20261028153000_fix_comment_sha256_search_path.sql`，用 `pg_proc` 反查 pgcrypto 所在 schema 并 `ALTER FUNCTION … SET search_path`，修复 `xtj_create_comment` 在 `search_path=''` 下 `sha256(bytea)` 不可解析、带幂等标识的评论必定失败的问题。该迁移需在 Supabase 手动执行后生效。
- 列表预览档位下调（按用户确认的「一档」方案）：`media-previews` 的长边由 1920px／WebP q90 改为 1080px／WebP q80，变体名 `hq1920-q90-v1` → `hd1080-q80-v1`（ETag 随变体变化，旧缓存自动失效，一次性重生成）。列表与网格首屏图片总量约降为原来的三分之一到四分之一，服务端串行 sharp 编码压力同步下降。**点开大图仍取 Storage 原图字节**，不经 sharp、不改分辨率/画质/EXIF；全屏预览先用同一张 1080 占位，原图解码后替换。私有 Storage、每次复用前的权限与源版本检查、确定性 ETag 与 304 复用均未改动。
- 验证：`npm run build`、`test:consistency`、`complete-tests`（99/99）通过；AI runtime 51 项与前端契约 42 项通过。Playwright 用例因本机未安装 chromium 未执行，未做 iPhone／iPad 真机验收。

## 2026-10-27 小猫 AI 流式渲染开销与首屏延迟测量

- 常见普通中文段落改为按显示帧追加到有界文本节点，不再每批都重解析累计正文；出现 Markdown 语法时保留原解析器与节点补丁，代码、链接和表格的正确性优先。深入研究报告共用该渲染器，思考增量不再反复读取、清洗和重建累计文本。
- 水墨晕开按新增文本范围合并，每个渲染器至多保留一个短动画，限制范围和低性能设备工作量；不添加逐字等待队列。思考区滚动合并到每帧一次，减少同步布局读取。
- 提供默认关闭的本地诊断开关：`sessionStorage.setItem('xtj-ai-stream-diagnostics', '1')` 后重载，可查看 SSE 行解析前时间、DOM 提交耗时和后续显示帧；数据只保存在当前浏览器，不发送服务端。自动化 SSE 测试验证接收至 DOM／下一帧的链路；尚未测量真实模型供应商首包延迟，也未做 iPhone／iPad 真机验收。

## 2026-10-27 帖子启动恢复与小猫 AI 轻量晕开

- 会话确证失效或跨标签切换时，清理原账号的私密帖子后重载公开信息流并同步顶部登录状态；新登录覆盖旧恢复任务。个人资料初始化异常不再阻断帖子启动，首屏意外清空可从公开结果恢复，错误提示不被覆盖。
- 帖子首屏与翻页加载复用照片墙的花草插图及减少动态效果设置，保留加载失败、重试和原有分页。
- 小猫 AI 思考、正文和研究流仅对新到达的普通文字添加短暂晕开，保留文字节点与顺序，不增加逐字等待队列；限制每帧动画范围，低性能设备减量，减少动态或浏览器不支持时直接显示。保留链接、代码及原有 Dock。

## 2026-10-27 图片重试、隐藏页面加载与预览队列修复

- 图片失败后的会话修复按真实资源计数，重试参数不能重置次数；慢失败也不会循环续期。保留原图与预览区分、后续正常会话恢复、身份切换保护和手动重试。
- 帖子与照片墙离开页面后暂停启动排队图片，回来再继续；保留已经开始的传输，避免透明隐藏的 Dock 页面继续下载看不到的图片。
- 预览连接关闭后移除无人等待的队列任务，中止尚未完成的原图下载；同图仍有其他请求时继续共享一次处理，已开始编码的成品继续进入有界缓存，返回时不再重复下载。排队超时及时结束，不再等前面的图片完成才报错。
- 原文件和现有 1920px／WebP q90 高质量预览、私有存储与每次权限／源版本验证保持。新增实际 HTTP 断连、浏览器隐藏页面、连续失败及上传结果待确认场景回归；无数据库迁移、存储迁移或订阅变更。

## 2026-10-26 小猫 AI 首包等待、思考续写与流式显示补查

- 已接收的思考和正文按显示帧合并更新，不再叠加固定字速排队；保留增量 Markdown、已有文本节点、阅读顺序、光标、暂停／停止和减少动态效果降级。滚动跟随复用帧调度，取消叠加的 100／120ms 节流。
- 空正文和开头空白不再提前移除或收起思考过程；保留中文、代码前导空格和用户手动展开／收起的选择。即时「正在思考中」反馈保持，计时仍依据真实思考事件。
- Responses 收到厂家完成事件后及时结束本轮、进入下一轮工具，不再等待 TCP 关闭；及时补发已知思考尾部，兼容紧凑 SSE 与跨包 UTF-8，异常时释放读取器。缺失终态或厂家截断明确报中断，保留实际内容且不执行未完成工具参数。
- Pro 的普通聊天工具续写携带本轮完整思考；自动模式取消重复非流式预检和旧预搜索等待，沿用模型的实际工具决策与多轮证据核对。「必须联网」、仅当前资料、搜索额度和后台预算保持。
- 工具模式的兼容接口不再缓冲整轮正常思考，仍拦截分包内部协议；思考增量不截尾，研究思考／正文缓冲按原包大小界限分包发送。新增隔离协议、浏览器与大包故障回归，无新依赖、数据库迁移或付费模型测试。

## 2026-10-26 可用设备的操作震动反馈

- 支持网页振动接口的设备接入导航、帖子／照片点赞、确认发布与删除、模型／思考／联网档位和小猫 AI 正文完成反馈；导航拖动仅在松手确定选择时触发，不在每帧或同一档位重复震动。
- 完成反馈依据真实成功结果；失败、取消、未确认上传、部分回复和过期会话不冒充完成。统一短振动与频率限制，页面隐藏或离开时停止，不补播后台完成事件。
- 「我的」增加本机操作震动开关，默认遵循减少动态效果偏好，支持手动开启／关闭。不支持通用振动接口的 iPhone Safari 保留现有视觉按压与完成提示，不使用隐藏开关或覆盖触摸区域模拟马达反馈。
- 保留原有 Dock 外观、按钮动画、业务权限和发布／回复流程；无新依赖或数据库迁移。自动化检查只能验证接口调用与降级，不代表真机马达效果验收。

## 2026-10-26 聊天会话、静音与历史附件补查

- 修复 `constructor`、`__proto__` 等合法用户名导致会话列表加载失败、未读统计异常或静音状态串入其他联系人的问题；会话状态、预热及节点复用使用独立键索引。
- 聊天操作在响应正文解析后继续核对登录代次，删除记录的失败补传与迟到读取不会污染切换后的账号；上一会话的操作完成后不再关闭当前会话菜单。
- 永久消息免打扰与数据库的 `infinity` 值一致，阻止系统推送；取消或到期后恢复原有通知行为。历史消息窗口同步补齐私密附件签名续期，保留正文与语音转写。
- 增加实际前端及隔离接口故障回归；保留现有聊天样式、Dock、业务权限和原图规则，无数据库迁移，不写生产测试消息。

## 2026-10-26 恢复发送后的思考提示

- 按用户反馈，思考模式发送后立即恢复「正在思考中」及原有标题动效，不再切换为「准备发送／等待模型思考」。实际思考内容到达即展示，计时仍依据真实推理事件；关闭思考、停止和无思考正文的收尾逻辑保持。

## 2026-10-26 帖子作者筛选与照片墙键盘操作补查

- 修正作者去重把 `constructor`、`__proto__` 等合法用户名当成对象内置属性而漏掉的问题，接口正常和使用已加载帖子回退时均保留这些作者。
- 照片墙空态的分享入口补齐键盘聚焦、Enter／空格操作，每次激活只唤起一个文件选择器；加载失败的照片通过键盘激活时复用图片重试，恢复后再次激活仍打开既有预览。
- 只修改已复现的操作问题，保留现有布局、材质、动效、鼠标／触摸操作及原图质量；新增实际前端故障注入回归，无数据库迁移。

## 2026-10-26 帖子与小猫 AI 前端交互补查

- 普通聊天及深入研究统一按完整文件批次接收拖入／粘贴资料；避免只收第一份文件，以及同一粘贴事件冒泡后重复读取。保留原格式、顺序、大小限制和会话失效保护，纯文字粘贴继续交给浏览器。
- 附件预览独立排在输入行上方，避免压窄中文输入框、挤走发送按钮；上下文圆环仍在输入框内，附件移除按钮保持可触达。合计大小先累加原始字节再换算，避免小文件逐个取整后显示为 0KB。
- 评论框按实际展开动画完成后再聚焦，保留用户已经转去编辑的新草稿焦点；局部滚动避开底部 Dock，修正发送按钮被导航遮住、点击落到其他页面的问题。iOS 键盘仍交给原有视口逻辑。
- 普通帖子连续翻页不再被筛选扫描的冷却时间提前跳过；筛选仍保留限速与继续查找。分页失败入口改用原生按钮，支持 Enter／空格重试并沿用服务器游标。

## 2026-10-26 上下文压缩反馈、横向思考档位与发送延迟

- 上下文圆环移到输入框内、麦克风左侧，不再占用独立底行；保留可点击详情、摘要、工作窗口设置和可读标签。压缩完成后保留前后估算、减少量与替换条数，草稿预估不会擦掉结果，新对话不会沿用上一会话的压缩提示。
- 提取摘要按被替换原文的用量约束长度；只有实际减少模型输入才报告压缩完成，避免短消息摘要反而膨胀。长历史保留首尾片段并明确标记截取，修正尾部更正或预算在整理前被直接裁掉的问题；完整原聊天保持。
- 思考程度选择改为横向五档胶囊，支持手指／鼠标拖动、松手吸附及左右键定位；保留实际模型档位、偏好持久化与纯文字选项，修复拖动收起后尾随点击覆盖所选档位的问题。
- 「＋」菜单采用可反向衔接的轻微弹性位移与缩放，去掉突兀收尾，保留减少动态效果降级和立即响应操作。
- 普通发送不再被可选的额度刷新串行阻挡；额度异常仍刷新确认，服务端保持最终校验。发送即显示准备／等待状态，真实思考首包到达后开始计时并及时显示，等待接口或模型的时间不冒充推理时间。
- 补修工具失败后自动折叠遮住重试按钮的问题，保持失败明细可操作并保留用户的手动折叠选择；弹层关闭按钮补足 44px 点击区域，缩短窄屏输入提示以容纳圆环。
- 增加实际输入区几何、同批压缩事件、摘要复用、新会话清理、慢额度接口、思考触摸档位及真实提示词用量回归。无新数据库迁移，未调用付费模型或进行 Safari 真机验收。

## 2026-10-25 导航触摸、AI 菜单与多轮回复优化

- 保持回退后的 Dock 外观，修复轻微手抖被当成拖动及拖动后吞掉新点击；电脑／iPad 左侧选中胶囊支持上下拖动、松手吸附和同步选中反馈。触摸捕获转交不再误结束拖动，取消、旋转和后台恢复保留原状态。
- 上下文详情移出玻璃输入区，按可见视口定位并向上展开，避免点击后落到屏幕外或遮住输入控件。
- 统一「＋」、模型与思考选择的列表样式、明暗主题、关闭按钮和可中断开合；按用户追加要求去掉模型与思考选项前重复的图标，保留文字与选中标记。移除菜单裁切、逐行错峰与多余模糊。联网增加仅资料／自动／联网三档，支持拖动及键盘选择，保留账户额度限制。未保存档位时默认自动，后台开启搜索能力不再隐式强制每句预搜。
- 中文正文按已接收数据追帧，保留已有节点和阅读顺序；工具前的说明进入过程区，最终正文连续显示。多轮思考计时累计活动阶段，在正文开始时停止，保留完整思考与历史中的真实用时。
- Responses 工具续写按厂家输出顺序回传 reasoning、消息和函数调用，保留原始标识与加密字段；补齐完成事件、迟到 call_id 和多轮思考累积。协议 400 不再静默关闭思考重试，网络及 5xx 仍保留有限重试。
- 复杂任务按关键证据、原始出处和分歧继续核实，移除研究子任务提示中的固定两次搜索限制；继续受管理端单次预算与账户额度约束。新增实际浏览器触摸、菜单、上下文、流式顺序及协议回归，旧菜单样式源码断言改为真实交互验证。无新数据库迁移，未主动调用付费模型或进行 Safari 真机验收。

## 2026-10-25 按用户要求恢复上一版 Dock

- 撤销本次 Dock 液态玻璃材质、折射滤镜和弹性拖动，恢复 `fd036f7a` 的外观与交互。
- 保留此前小猫 AI 优化、后端审计修复及测试等待修正；不回退其他页面或业务功能。

## 2026-10-25 小猫 AI 玻璃界面、上下文与回复稳定性

- 顶部工具栏和输入区按用户追加要求提升为约 88% 透明的清透玻璃，减弱磨砂并强化边缘高光；新内容胶囊为 80% 透明；内容可在两栏背后滚动，保留首尾阅读空间与 Dock。统一「＋」菜单图标、间距、配色和进出过渡。
- 推荐追问减为最多一条，结合最新对话生成，移除会误把天气归为编程的关键词模板与三条补齐。
- 统一上下文估算与回复预留口径，固定生成中的服务端快照，补齐单条／两条长历史的自动提取压缩；思考最终文本、工具过程和真实计时在完成及历史重开后保留。
- 补上 Markdown 表格闭合标签，避免中文后续段落被浏览器插到表格上方。
- 单次任务限额从前端移至管理后台，默认 30 次检索、600 秒；旧客户端字段不能覆盖网站设置。显示真实搜索服务商，并提供按请求生效、缓存隔离的 DeepSeek 官方限定搜索。

## 2026-10-25 联网搜索默认开启与游客限流放宽

- DeepSeek 官方 Search API 一直作为 `search_web` 工具的第一优先级来源接入（`deepseek-web.js` 调用官方 `/v1/tools/search` 与 `/v1/tools/fetch`，仅需 `DEEPSEEK_API_KEY`），但后台「联网搜索」默认关闭导致两个模型不主动搜索。现把 AI 默认配置 `allow_web_search` 改为 true：系统提示词明确告知模型可搜索，模型会调用官方搜索，其次才降级到 Tavily/Brave/Serper/SearXNG 等第三方来源；管理员仍可在后台关闭。
- 前端收到后台 `allow_web_search=true` 且用户从未手动设置过面板联网开关时，默认打开面板开关；用户手动切换后始终以用户选择为准。
- 游客「聊几句就提示太频繁」是游客每小时 20 次上限太紧所致；游客小时上限放宽到 100 次（每日 200 次、单条 5 万字符不变），登录用户仍按数据库每小时 50 次约束。
- 修复游客调用 `search_web` 被账号配额门禁拒绝（提示「请先登录后再使用联网搜索」）的问题：游客搜索跳过数据库配额 RPC，由游客每小时/每日上限与请求级计数兜底，官方搜索仍受每轮请求与费用预算约束；站内检索等依赖账号的工具对游客依旧拒绝。
- 新增搜索默认值与游客限流断言；构建、语法、运行时与相关回归通过，未新增数据库迁移。

## 2026-10-25 访客 AI 开关

- 后台「AI 管理 → 智能体设置」新增「访客用户可使用AI」开关，配置字段 `allow_guest_ai` 随现有 AI 配置一起保存；保存时清空配置缓存，下一次请求立即按新状态放行或拦截。
- 开关开启时，未登录访客可以直接使用小猫 AI 普通聊天：不读取账号历史、不写入 AI 消息、不扣账号额度，聊天只保留在当前页面内存；历史、深入研究、自定义模型、站内工具等依赖账号的功能仍要求登录。关闭时访客聊天立即回到 401，必须登录后使用。
- 游客请求仍受 IP 每小时 100 次、全站每日 200 次和单条 5 万字符上限约束；带任何 Authorization 凭证的请求继续走真实认证，不会把过期会话降级成游客。
- 前端游客打开小猫 AI 时跳过历史、会话列表、自定义模型和旧会话缓存；历史/删除入口给出游客提示，「新」在本地清空上下文与附件。Dock、原图、其他板块和既定交互未改。
- 修正游客请求被 `aiRequestMiddleware` 误判为 `auth_required` 的问题：游客使用独立的 IP 作用域通过预算校验，账号附件引用仍不可用，带凭证请求行为不变。
- 新增访客开关的运行时、真实 HTTP 中间件与 Chromium 回归；未新增数据库迁移。开关默认开启，管理员保存关闭后以数据库配置为准；Supabase 完全不可用且无缓存时，服务端回退到内置默认值。

## 2026-10-24 后端深入复查与板块截图回归

- 后台汇总和每日统计改为数据库内完整聚合，避免 PostgREST 行数上限导致少计且误报“未截断”；统一有效 UTC 日期和删除状态，覆盖一天最后的微秒。统计缓存按失效代次写回，旧查询不能复活清空前的总数。
- 评论、回复父 ID、点赞和级联删除回执在查询及 RPC 的 JSON 边界统一使用十进制字符串；信息流、详情、照片互动、搜索、个人导出及 AI 评论读取保留 bigint 精度，拒绝已经舍入的数字游标。
- AI 管理用户／会话索引及关联账号字典使用无原型对象，保留合法特殊用户名；AI 有限历史统计依据实际精确匹配数提示截断，今日用量与额度统一按北京时间计算。
- 代码沙箱在隔离区内限制日志及返回内容，再跨越宿主边界；宿主累计量也有上限，复制短字符串避免保留大底层存储。截断明确提示，用户修改字符串原型或提前闭合代码包装不能绕过输出限制；返回值先保留为隔离区引用，再经独立闭包限制后复制。
- 刷新令牌新增十分钟的幂等恢复回执，需要已签名的前驱 Cookie 与同一次随机请求标识；浏览器仅持久化不透明标识，网络重试和页面重载沿用，确认成功或切号后清理。数据库只存标识哈希和未签名的后继声明，退出（含未携带账号 UUID 的旧令牌）、后继已消费、过期及删号使恢复失效；Node 与现有 Cloudflare 登录预览沿用同一边界。
- 登录／注册框的延迟自动聚焦只作用于当前打开轮次，用户已选择密码或其他控件后保持其焦点，避免快速输入或填充时密码落入昵称框。
- 修复后台 AI 设置、提示词预览、统计选择框和邀请码表单在深色主题下的白底浅字；手机及桌面两种主题均验证正文与字段对比度，保持现有尺寸和布局。
- 增加真实 PostgreSQL／PostgREST、资源受限子进程、接口故障注入和页面重载回归；`npm run test:screenshots` 可在完整测试中保存隔离场景截图，覆盖当前五个主板块、后台十九页与手机／平板／桌面的明暗主题，不将浏览器模拟视为实体设备或外部服务验收。Dock、原图和已退役模块范围保持。
- 新迁移：`20261024145530_exact_admin_statistics.sql`、`20261024151117_interaction_identifier_precision.sql`、`20261024151319_recover_refresh_rotation.sql`，2026-10-25 已应用到仓库配置对应的 Supabase，核对函数正文、服务角色权限、私有回执表 RLS、索引及迁移台账；统计结果与线上原始计数一致。Render 新版服务部署状态仍未核验。

## 2026-10-24 后端账号隔离与存储一致性修复

- F7：私密 AI 消息、摘要及搜索副本绑定认证时捕获的账号身份，统一限制历史、研究复用、搜索、导出与修改；数据库校验旧请求身份并在删号时清理已归属数据。原始历史未保存身份 UUID，保留未归属记录供管理员核查，不自动归给当前同名账号；断连保存保留原请求身份。
- F3、F4、F6：收款码由数据库串行合并单个渠道，首次创建也避免竞争；提交结果未知时保留可能已发布的新图。个人封面、背景的替换、清空及删号在事务内登记清理，删除前锁定并复核引用，阻止重新发布已清理路径；补充旧孤儿对象扫描。
- F1、F2、F5、F8、F9：修正 bigint 分页游标精度、附件全局容量、PostgREST 重试分类、原型属性用户名的配额排队，以及 SSE 背压队列排空后结束与断连／超时释放。
- 升级五份生产依赖树中的受影响依赖，MCP SDK 与 Zod 配合真实 stdio 和本地 SMTP 回归；保留现有私有桶、原图、IP 历史规则、Cloudflare 预览业务范围及 Dock。
- 数据库依赖：既有 `20261021160504_admin_management_consistency.sql`，新增 `20261024065442_backend_account_isolation.sql` 与 `20261024065443_storage_reference_consistency.sql`；先迁移再发布服务。2026-10-24 已在仓库配置对应的 Supabase 应用这三份迁移并核对服务角色调用、权限及台账。Render 应用部署状态未核验，代码推送不代表新版服务已经上线。

## 2026-10-23 前后端 IP 全链路补查

- 将地址规范化、省市核对、登录快照和公开帖子标签规则共用于 Node、浏览器与现有 Cloudflare 登录 Worker；支持 Cloudflare Pseudo IPv4 恢复真实 IPv6，拒绝把跨区域 Worker 的匿名中转地址当访客。
- 离线补充版本固定的 333 条地级行政区及 770 个中英文／拼音别名，按省份匹配重名城市，并校验太平洋接口的省市名称与代码。数据只用于地名一致性，不是 IP 网段定位库；来源、许可和再生成步骤已记录。
- 后台列表保留 IP 与事件绑定字段，详情、在线和画像按同一份当前登录事实显示地区；移除活动位置和 GPS 回填，清除旧缓存时不复活旧城市。同时间登录的手动重查优先核对当前事件 ID。
- 前台资料改为读取认证后端快照，保留城市核对状态，切号丢弃旧响应；帖子缓存保留服务端空值和解析状态，失败／待处理不再显示旧省市，纯内容元数据标为“历史未核对”。公开帖子继续只显示省份。
- Cloudflare 普通与管理员登录保存平台对应 IP 的地区，明确标为单一来源；管理员复用 Node 的条件更新，解析失败清空旧地区。未扩大其他业务迁移范围。
- 补充接口、浏览器及 Worker 回归和截图。测试结果、仍待应用的旧后台迁移及未完成的实网／部署验收见[交接说明](docs/admin-audit-fixes-2026-10-21.md#2026-10-23-前后端-ip-全链路补查)。

## 2026-10-23 IP 城市、登录并发与历史帖子复查

- 按省份消除 Suzhou、Fuzhou、Taizhou、Yichun、Yulin 的城市重名歧义，校验已知省市组合；保留吉林省吉林市，省份冲突未解决时不再借无省份结果确认城市。历史英文地区展示沿用同样的省份上下文。
- 区分可信内网代理与其他保留地址，异常节点停止取值；补充真实 Express 请求回归，避免空节点被解析器跳过后采信更左侧的伪造 IP。
- 管理员先记录实际登录时间和 IP，再补属地；通过数据库内容版本及事件条件更新，避免慢请求覆盖新登录或手动重查。管理员重查使用对应事件的条件写入，历史非认证记录和无效 IP 明确返回原因。
- 后台同一 IP 比较兼容 IPv4 映射及 IPv6 等价写法。帖子重试补齐租约条件、写入错误检查及终态清理；图片／视频幂等重试保留数据库重复标志，避免用后一次请求 IP 重建原帖任务。
- 新增并发、代理、幂等及 Chromium 截图回归；未增加迁移或批量改写历史数据。完整验证及旧迁移、实网和部署限制见[交接说明](docs/admin-audit-fixes-2026-10-21.md#2026-10-23-ip-链路继续深入复查)。

## 2026-10-22 用户与发帖 IP 属地准确性

- 将登录、管理员重查及发帖属地统一到独立解析模块；国内来源并行收集证据，必要时由现有 HTTPS 备源核对，不再采用最快成功结果。城市或省份票数打平时保留可确认的更粗地区，多数一致与单一来源明确区分。
- 修正带“中国”前缀、自治区、区县及运营商尾部的地址拆分；检查响应 IP、行政区代码和国内接口的境外结果。IPv4 映射 IPv6、带端口 IPv6 统一规范化，可信 Cloudflare 中转不冒充用户 IP。
- 按结果质量缓存：城市多源一致一小时、单一来源十分钟、仅省份五分钟、存在分歧两分钟、失败三十秒；移除独立的二十四小时帖子缓存。手动重查绕过缓存和旧请求，迟到结果不能覆盖新缓存。
- 后台地区只关联同一 IP 的登录事实，不以 GPS 或其他登录的城市回填；显示城市核对状态、来源与时间。帖子城市仅保存多源一致结果，公开 IP 标签继续仅显示省份，GPS 和 Dock 保持。
- 新增解析器、真实发帖处理函数及 Chromium 回归和截图。无需新增数据库迁移；实网定位精度、历史记录可修复范围及已有待迁移事项见[交接说明](docs/admin-audit-fixes-2026-10-21.md#2026-10-22-ip-识别与发帖属地补充)。

## 2026-10-21 管理后台审计问题修复

- 用户目录、访问聚合、头像、关联账户和限制状态索引改用无原型字典，保留 `__proto__`、`constructor` 等合法账号；互动统计在数据源替换时失效，等量刷新也能更新。
- 管理员会话过期与退出统一取消请求、清空私有数据和草稿、销毁详情及操作弹窗、移除照片来源与说明；待确认邮件仅保留不透明批次 ID，避免重复发送。弹窗补齐对话框语义、Escape、焦点约束与归还。
- 评论删除检查 RPC 业务结果；解除封禁、禁言、黑名单检查实际更新行。确认文案明确评论及回复永久删除。攻击记录使用独立精确总数，计数不可用时明确失败。
- 举报支持服务端状态筛选和时间／ID 游标分页，全量待处理总数独立于当前页；加载更多失败保留原页与游标，翻页期间轮询只刷新计数。其他有限历史列表明确标注已加载范围。
- 管理操作及敏感读取先保存请求审计，再执行操作；完成结果写回失败保留已执行结果并提示审计待确认，审计页显示结果与请求编号。审计存储不可用时阻止未留痕的业务操作，退出撤销不依赖审计存储。
- 手机管理导航改为可展开菜单，表格可聚焦并横向滚动，表头与操作按钮保持单行；Dock 保持。新增运行时、真实本地 PostgreSQL 并发／权限和 Chromium 回归，截图采用隔离数据。
- 新迁移 `20261021160504_admin_management_consistency.sql` 提供举报分页计数和安全提醒原子审核；须先应用迁移再部署新接口。本轮本地修复与测试不修改生产数据库。
- 按用户要求将未应用迁移、未改动范围、测试限制及后续核对步骤写入[后台修复与交接说明](docs/admin-audit-fixes-2026-10-21.md)，并在 `AGENTS.md` 提供后续 AI 的阅读入口；提交到 `main` 不代表数据库已迁移或线上已验收。

## 2026-10-21 小猫 AI 六项优化

- 附件使用按账号、会话授权的临时引用，限制内存和期限，复用原始字节及解析结果；过期仅在生成前补传一次，不因模型错误重复请求。
- 增加对已提供文件的原文搜索和分段续读，引用真实提取段落并明确范围；普通聊天中文 PDF 复用已有字体和导出器，直接交付真实 PDF。
- 历史新增内容／标题、模型、日期和类型筛选、原文查看、账号标题同步与冲突提示、消息收藏、选定会话和收藏 Markdown 导出；删除时清理对应元数据。
- 个人模型保存后浏览器只保留配置引用，服务端继续加密；清除旧持久化明文，更换接口地址必须重新提供 Key。保留永久删除记录与服务器配置权威，未同步密钥只暂留本页。
- 联网方式明确为自动、必须检索、仅当前资料，可设置单次检索／耗时上限；所有现有聊天通道复用同一约束，中断保留收到的内容并明确未完成。
- 改动限于小猫 AI 现有链路及必要的隔离回归、数据库权限、构建与说明；默认模型、OpenRouter 免费 ID、其他板块、原图预览与 Dock 保持。

## 2026-10-20 四个前端板块的异步边界修复

- 帖子锐评保留中断前已收到的正文，明确标记未完成并保留重试；兼容 SSE 分包 CRLF、无冒号后空格与末尾完整事件，不把缺失完成事件冒充成功。请求超时不再被误当用户取消而永久停留在加载状态。
- 聊天图片保存绑定点击时的图片与序号，切图不改变下载目标；迟到的历史响应保留用户当前选图。关闭预览中止所属保存及历史请求，旧会话／旧账号的迟到失败不再弹出提示。
- 小猫 AI 恢复带图片的历史问题时保留原始换行和代码缩进，不把格式化原文压成一行；模型、附件、上下文与默认选择保持。
- 照片墙切换排序／视图或返回上一批后，旧分页不能覆盖当前界面或解除新请求的加载锁；同一视图正常刷新继续衔接分页。设备文件缓存校验增加独立时限，清理／退出可取消在途 HEAD，避免阻塞后续上传复用。
- 仅调整上述现有调用链及回归、生成产物与维护说明；保留原图、1920 像素质量 90 预览、现有交互与 Dock。

## 2026-10-20 照片流量与免费额度优化

- 帖子、照片墙和分享列表使用 1920 像素、质量 90 的独立高质量预览；小图不放大，不设置激进的体积目标。点开、保存和上传原文件保持原始字节，预览继续逐次检查会话、可见性、删除状态和分享范围。
- 复用既有设备缓存：上传后以 HEAD 和实体摘要校验本地文件，避免为接替本地预览立即回读整张原图；原图与预览缓存键独立，退出／切号的清理可作废迟到的种入任务。照片创建可复用刚接收的服务端验证信息，仍核对当前源版本。
- 有界预览缓存配合稳定条件验证器，服务器重启后也可复用设备已有预览；默认减少相邻原图预加载，通用设置可调整。图片信息大小检查改为 HEAD，不为查询尺寸下载整文件。
- Supabase 出站额度受限时短暂熔断 SDK 请求，冷却后探测恢复；AI 评论队列改为批量读取、空闲与失败退避，新任务立即唤醒，保留并发和原子任务边界。
- 管理后台统计加入媒体读取字节、条件复用、预览命中与匿名文件指纹，按当前进程／北京时间聚合并显示建议预算提醒；不写逐次数据库日志，不冒充服务商账单，不影响登录或其他模型默认配置。

## 2026-10-19 OpenRouter 站长专用 MiniMax 免费模型

- 在现有第三方模型管理和研究模型选择中加入 OpenRouter 模板，固定 MiniMax M3.1 Flash 免费 ID；保持 DeepSeek-V4.1-Flash-1017、其他模型和当前默认选择。
- 使用后端 `OPENROUTER_API_KEY`，仅站长认证账号可用。模型目录只返回无密钥引用，拒绝浏览器换 Key、换地址、换收费模型；引用不写入本机 Key 缓存、待同步账号快照或研究断点，不占既有 20 个私人模型名额。
- 复用聊天、受限附件解析、图片、多轮上下文、工具、SSE、取消与历史；每轮推理固定零价格上限、禁止插件与后备路由。免费模式避开付费搜索配置，模型拒绝工具／图片时明确失败，不静默移除输入。
- 区分鉴权、权限、余额、免费限额、模型不可用和超时；识别 HTTP 200 中的流式错误、保留中断正文，工具续轮保留实际思考数据，历史保留免费模型 ID。研究失败不回退到收费模型或伪造完成。
- 增加隔离 API、流式和 Chromium 回归；能力检测仅在用户主动触发时消耗真实免费请求，未经实测的能力不标为通过。文档说明免费次数、远端取消限制及旧第三方明文浏览器缓存边界；Dock 和其他页面不改动。

## 2026-10-19 照片墙结果、评论连续性与 DeepSeek 联网

- 修复上传超时被误报取消、混合重试忽略待确认项：保留原批次统计与原文件重试，先确认权威状态；响应正文中断同样保留待确认，切号清除旧任务引用。
- 冷启动照片墙从核心脚本监听认证完成，修复照片模块尚未加载时注册后停留在访客提示；模块加载完成后再次核对账号生命周期。
- 评论按 ID 更新节点，保留键盘焦点和可见评论锚点；分别管理新增缺页与旧历史游标，连续新增跨页、空列表首次新增多页也能补齐。桌面照片墙刷新正确路由并传递强制加载，排队渲染可等待后续刷新完成；AI 刷新函数尚未加载时也能释放刷新锁。
- 搜索缓存使用完整查询、结果数量和凭据作用域；超时、取消和 SearXNG 胜出会中止不用的连接，取消结果不写缓存。
- 接入 DeepSeek 官方 Search / Fetch REST，沿用原子业务配额、公网 URL 检查、模型工具进度与引用，保留已有搜索／读取回退。增加进程限速、排队取消、每轮尝试和费用预算、正文上限与独立网页调用估算；长摘要提供给模型，界面卡片保留短摘要。
- 内置 Flash 显示 DeepSeek-V4.1-Flash-1017，请求使用 deepseek-flash，新旧版本名兼容；自定义官方 DeepSeek 使用对应用户 Key。模型估算区分 Flash / Pro、缓存命中与北京时间峰谷，保存费率版本，明确估算及未知费用，历史不重计。
- 增加实际 Chromium 故障回归，以及搜索缓存、取消、响应限制、限速、费用和价格边界测试。测试使用隔离接口与数据，不发送付费厂商请求或生产测试内容。

## 2026-10-19 修复发布前的数据库同步

- 补齐线上缺少的 AI 工具重试事务与完整评论搜索函数，保留仅服务端角色可调用的权限；没有调用函数写入用户内容。
- 迁移文件名对齐数据库实际记录的版本，避免后续部署重复执行。整合已完成的交互修复与独立 Cloudflare 迁移预览；预览仍保留尚未迁移接口和上游额度限制的明确错误语义。

## 2026-10-18 小猫 AI 深入检查修复

- 普通会话删除时阻止同一会话继续发送和重复删除，作废迟到的历史列表；分页失效后仍可操作，历史页关闭按钮保持可点击。
- 附件读取完成前保留提问与选中文件，避免普通聊天误发旧文件、研究遗漏后续文件；研究入口与服务端统一 50MiB 上传上限，实际提取限制继续如实反馈，原文件字节保持。
- 草稿文字在当前面板内按会话隔离，新建／删除后同步更新上下文容量；关闭和账号清理释放草稿与附件回调，补齐附件预览的可访问名称，提高深色附件、研究设置及选中档位文字的对比度。
- 研究资料查找先筛选真实资料记录再分页，不因后续普通对话或一页无效记录丢失早先资料；保留账号、会话、删除状态和内容大小检查。
- 来源先按规范化链接补全实际正文，再核对正文去重；迟到正文可升级旧摘要，冲突快照不会误作其他文章的相同证据，合并出处继续保留。
- 普通聊天、研究与共享 SSE 清理接住取消失败，避免断流后的未处理异常；研究失败提示改为仍在使用的普通对话入口。补充后端与真实 Chromium 的故障回归，测试输出和截图只保存在仓库外的本地目录。

## 2026-10-18 帖子、聊天与照片墙交互修复

- 聊天选择、粘贴和拖入附件统一状态，预览顺序与上传原始文件一致；输入法确认不触发发送。切换联系人保留尚未发送的附件，编辑消息保留独立草稿，历史定位只接受当前选择的响应。
- 消息操作支持方向键选择、回车或 Shift+F10 打开、键盘遍历和关闭后归还焦点；补充访客登录入口，提高深色附件链接、时间与已读状态的对比度。
- 发帖成功保留等待期间的新草稿。搜索在服务端完整检查评论并使用复合游标分页；日期筛选有明确名称和倒置区间反馈，搜索失败提供重试。
- 照片评论按账号生命周期与照片保留草稿和不确定重试编号，关闭或切换预览不重复创建请求。照片墙仅在失败时显示缓存说明与适用的重试入口，排序失败恢复已确认的选项。
- 新增迁移 `20261019021935_post_comment_search.sql`，需在部署新版搜索接口前应用；本次本地验证不修改线上数据库，不上传截图。

## 2026-10-17 Cloudflare 预览登录会话迁移

- 实际逐页读取原 Render 配置，只把缺失的原签名、数据库、公开配置和管理员口令写入独立免费 Pages 预览绑定；密钥不输出、不落盘、不重新生成，不覆盖已有绑定或生产配置，不启动原 Render。
- 适配普通／管理员登录、refresh 原子轮换、退出吊销、账号资料和限制查询，保留历史密码验证与升级、账号生命周期、持久限流、封禁检查、原 HMAC 和安全 Cookie。暂时不可用返回可重试 503；刷新冲突及迟到退出不清除其他会话。
- 修复原只读管理员校验在 workerd 中不支持的重定向选项：手动拒绝跳转，服务凭据不跟随重定向。增加隔离数据的真实 workerd 登录、密码派生、刷新和管理员校验回归。
- 修正线上发布时 Wrangler 移除未声明的明文 URL 绑定、导致认证继续 503 的问题：公开 Supabase URL 仅在 preview 中显式声明，密钥仍保存为加密绑定；遇到未声明的既有明文变量会在上传前停止，并在上传后复核绑定和生产配置。
- 保留 Supabase 出站额度耗尽时的 402／不可立即重试语义，区别于网络或数据库临时失败；只返回受限状态和固定错误码，不回显上游错误正文或凭据，也不因上游失败清理会话 Cookie。
- 发布／线上验收不登录真实账号或写入测试数据，不运行迁移和清理；注册、其他管理接口、媒体、聊天、AI 以及后台 IP 富化／自动提醒仍待迁移，保持草稿预览。不切正式域名、不启用付费，Dock 与原图保持。

## 2026-10-17 Cloudflare Pages 预览的后端不可用边界

- 增加原 Render 配置的只读检查与安全复制命令：核对原服务和 Supabase 来源，完整读取分页，仅补充独立 Pages 预览缺少的绑定；保留原签名及历史加密值、已有绑定与生产配置，密钥不进入文件、日志或命令参数。缺少当前运行实例的凭据时在访问 API 前停止，保存配置后仍须重新部署和验收。
- 修正旧 Worker 自动构建持续扫描仓库根目录的问题：通过 Cloudflare API 核对原设置，将其生产构建路径排除列表设为 `["*"]`，暂停错误自动触发；保留现有 Worker、命令与域名，不把独立 Pages 成功说成该 Worker 或全部后端已恢复。
- 增加受限的一条命令预览发布流程，自动使用已核实的非密钥账号标识，完成构建、全量测试、语法、产物凭据检查与部署 API 核验。预览主机被环境代理拒绝时单独报告，继续允许已授权的 Pages 上传；项目出现正式域名、生产部署或源码变化时停止上传。
- 移植只读管理员令牌校验，沿用既有 HMAC 格式并逐页读取当前令牌的吊销记录；不运行清理、续期或启动迁移，不写数据库。数据库、超时和加密基础设施失败返回可重试 503，不清 Cookie；当前缺少原始绑定时仍明确 503，不代表管理后台已恢复。
- 增加只读 Cloudflare 预检，区分账户／用户令牌作用域与执行环境代理拒绝，校验独立项目没有正式域名或生产部署；Account ID 格式错误时在发出请求前停止，不回显密钥或服务商错误正文。说明 Workers 根目录误发布导致资源过大时的正确 Pages 构建流程。
- 将公开运行时配置 GET／HEAD 接口迁入无 Node／原生依赖的 Pages Worker；只接受 anon／publishable 配置，拒绝误放的 service-role、secret 或畸形密钥，不读取或修改用户数据。其余后端仍明确返回 503，健康检查不冒充完整服务正常。
- 将现有管理 API `/admin/*` 纳入预览的明确 503 JSON 响应，补齐 `/share` 根路径；保留 `/admin.html`（Pages 中规范化为 `/admin`）与管理脚本的静态访问，未知路径继续返回 404。
- 此改动只完善独立 Pages 预览，登录、管理、私有媒体、聊天与 AI 后端尚未迁移，不代表正式站完整功能恢复。不切正式域名、不启用付费、不修改用户数据，既定 Dock 与已退役工具入口保持。

## 2026-10-16 前后端审计问题修复

- 正则测试移入受内存、并发与硬超时限制的工作线程；匹配超时或取消后终止工作线程，主服务可继续响应。保留正常匹配、捕获组与 Unicode 空匹配，非法或超长输入明确拒绝。
- 修复文字筛选把不同文字当零比较、未知数值按零计算、原型同名值去重丢行，以及小数数字字符串排序错误。公式统一乘方优先级、右结合及负号规则，拒绝非法数字，保留真实零和逐行异常反馈。
- 修复 CSV / TSV 转换重复表头、非法日期回退今天或自动进位、免费搜索额度零被默认值覆盖。普通对话能力说明与实际工具名、文件格式和中文文档交付方式对齐。
- 工具重试按原账号生命周期、会话、请求和调用标识更新原消息；数据库串行合并步骤与成果，保留原回答和其他工具结果。同步失败可重试保存而不重复执行已成功工具；迟到历史或乱序到达的其他步骤重试响应不能覆盖已确认的新成果，关闭聊天取消旧请求。
- 新增数据库迁移 `20261019021931_ai_tool_retry_results.sql`。部署新版后端前需应用迁移；未提供该事务时明确返回同步失败，不把仅更新页面当作已保存。
- 继续保留由模型调用工具的产品方向，手动工具台不恢复，Dock 外观、按钮、尺寸和动画保持。

## 2026-10-16 纠正小猫工具的使用方式

- 按用户明确纠正移除面向用户的“工具工作台”菜单、手动表单及对应脚本／样式加载和生产构建登记。计算、网页、数据与文件工具继续由 AI 模型在对话中按需调用，普通附件、真实执行进度、失败重试和结果下载卡片保留。
- 更新当前产品决定，防止把历史手动工具台实现当作应恢复的功能。既有账号数据及后端模型工具不作删除，Dock 外观、按钮、尺寸和动画保持。

## 2026-10-16 工作台绘图状态与输入边界修复

- 图表生成状态按实际数据源保留，切换工具或进入成果预览仍显示“正在绘图”，同一请求不会重复启动。修改图表设置或数据后取消旧请求，迟到结果与旧任务结束不能覆盖或解锁新的绘图任务。
- 图片框选同时核对输入坐标与取整后的像素区域，拒绝空坐标、取整为零及取整后超出原图的区域。校验失败保留标注草稿，不保存无效区域、不发送 OCR；有效的小数坐标继续按整数像素生成独立副本，原图不变。
- 工具流程的筛选列、分类列和数值列必须是表格范围内的正整数；主动清空不会静默使用默认列，小数列号不会生成缺少分类文字的图表。步骤失败后可修正参数继续执行。
- 通过真实 Chromium 复现并截图，补充切换期间绘图、参数更改取消、迟到回包、像素边界和无效列号回归；Dock 外观、尺寸、按钮和动画保持。

## 2026-10-15 前端连续使用与失败恢复补查

- 工作台流程将界面显示的默认网址、表达式、单位和导出设置写入流程配置，保存后重新载入仍使用原设置；主动清空网址或表达式会明确报错，不再回退使用其他工具的内容。
- PDF / Excel 的生成状态与下载结果跟随具体成果，切换工具不会把下载卡片插入其他板块，返回可继续下载。生成期间返回仍显示真实进行状态；编辑标题、正文或列名会使旧下载失效，迟到结果不能恢复旧文件。
- 保留尚未提交的表格筛选条件，以及图片框选坐标和标注说明草稿；切换工具、分页或异步识别完成不会重置输入。成功保存区域标注后才清空该条说明。
- 人工校正 OCR 文字、更改框选或移除图片时取消对应旧识别，切回图片工具仍显示实际进行状态，迟到结果不能覆盖校正文字或新区域。保留原文件与独立裁剪副本语义。
- AI 请求按真实取消信号识别浏览器直接抛出的取消原因，超时与主动取消分别处理；工作台保留取消语义，正常取消 OCR 不再误报聊天历史或网络故障。
- 聊天待同步及失败草稿按当前登录生命周期和联系人保留，快速切换后直接恢复；主动清空的草稿不被旧服务器内容回填，旧保存响应不能清除新编辑。发送、删除会话、退出与重新登录分别更新或清理对应状态。
- 继续通过真实 Chromium 和隔离接口验证帖子、照片墙评论、个人设置的失败重试，补充连续切换与慢请求回归。Dock 外观、按钮、尺寸、动画和原图处理保持。

## 2026-10-15 前端审计问题修复

- 工作台图表按实际数据来源保存，表格、时间线及其他成果不再串用旧图；列名、图表参数或数据变化后使旧图失效，迟到结果不能覆盖新的设置。图表缓存不写入账号成果，关闭工作台时清理。
- 工具流程展示并逐项保留真实计算结果、表达式与单位，生成 PDF 时包含全部计算；网页报告、流程导出与时间线成果保留实际来源网址。修改流程参数立即更新等待状态并移除旧结果，保留编辑焦点。
- CSV 与网页地址草稿在切换工具时保留；尚未读取的新网址不会改写已有摘录的来源。音频停止入口使用实际活动任务，切走再返回仍能取消，迟到旧转写不能覆盖下一次任务或手工文字。
- 朗读只移除实际 Markdown 标记，保留标识符及数学含义，将乘号和比较运算符转换为可朗读文字，继续跳过围栏代码。
- 通用确认框关闭时退出键盘和可访问性树，打开后约束焦点，支持 Escape 并归还焦点；保留既有确认动画。浅色个人页辅助文字和 AI 徽标满足小字号文字对比度要求。
- 桌面滚动帖子后展开筛选，会把条件带入实际阅读区域，键盘打开时聚焦搜索框。沿用分片源码组装及资源构建，Dock 外观、按钮、尺寸与动画保持。

## 2026-10-14 小猫 AI 连续操作与边界复查

- 修复连续上下文整理只截取旧摘要尾部、丢失早期用户约束的问题；旧摘要与新增原文一起排序提取，保持先后关系。紧预算下缩短单条摘录，避免生成空摘要却排除原历史；历史恢复与前端估算拒绝空摘要，完整原聊天保留。
- 语音权限等待时再次点击会取消待处理请求；系统识别过早停止的异常不再冒出页面错误。旧录音结束回调不能释放新录音的麦克风；朗读排队时即可停止，真实开始后才显示朗读动效。朗读正确跳过波浪线及较长反引号围栏中的代码示例。输入和朗读分别验证生命周期，编辑草稿不再遗弃排队／播放中的朗读回调。
- 模型能力检测的超时明确结束 HTTP 请求并反馈可重试；已产生用量继续记账。服务商缺少总量时使用返回的分项，同一次流式请求的累积用量快照只计一次，未知用量预留与实际发送参数一致。
- 工作台对保存／删除实行单次操作保护，切换页签不能重新发起同一草稿的保存；迟到列表不能移除新保存成果，删除期间发起的旧读取不能恢复已删除保存标识。刷新局部内容时保留正在编辑的文字、焦点、选区及滚动位置；编辑转写文字会停止旧识别，避免迟到结果覆盖手工修正。
- 短键盘窗口按剩余高度限制输入框，发送／麦克风留在同一行；多附件预览可滚动，语音反馈保持操作入口和完整可访问文字，收起键盘后恢复正常布局。补充正常及失败、紧预算／二次整理、权限等待／排队朗读、延迟接口／连续保存、语音／多行草稿／十份附件联动的回归。沿用小清新风格和正常动效，Dock 保持；本地模拟与浏览器检查不冒充线上模型或物理设备验收。
- 深入研究初始化的迟到自动聚焦尊重用户已经选中的阅读区域或控件，避免抢走焦点让 PageDown 偶发失效；回归主动延迟初始化回调后验证实际键盘滚动。
- 修正旧触摸目标测试的页面准备：明确使用公开帖子图片，等待预览真正打开，关闭后切到真实聊天板块并等待控件可见再检查 44px 点击范围；不测量隐藏页面的零尺寸，不降低验收阈值，Dock 源码保持。
- 图片解码布局回归在字体和有限入场动画完成后记录位置，避免把正常入场位移当作解码布局跳动；保持 0.5px 的高度／位置阈值和正常页面动画。

## 2026-10-14 小猫 AI 新功能复查与上下文窗口

- 上下文提示改为薄荷色环形入口与可展开面板，显示网站工作预算、估算占用、回复预留、实际保留／整理的历史数量及可查看的提取摘要。普通对话在接近预算或历史条数边界时自动整理较早原文，优先保留用户约束和近期消息；不额外请求模型，不删除原聊天。摘要随当前账号会话保存，刷新后沿用；容量来源与摘要局限明确展示，暂停和小屏展开清理状态／重算位置。缓存历史计量和单条摘录，避免最大历史量反复全文扫描；内置模型保留最近图片与真实截断统计。
- 修复连续双模型对比残留旧答案与用量、研究看板刷新丢失键盘焦点、目录标识重复与旧目录监听未释放、历史输入框全选触发整段历史解析。新增功能继续保留正常动画和 Dock。
- 修复工作台导出入口选择错误或读取旧快照、迟到成果读取覆盖新编辑、删除当前保存成果后无法另存、决策评分更改后旧结果仍显示、大权重计算溢出及混合图片导入失败后有效图片不显示。流程导出保留实际步骤结果，Markdown 同步标明 Excel／CSV 预览边界。
- 去重保留哈希路由文章和正文中的空格、上标等有意义差异；无法读取的原文明确标记，客户端路由不把共享页面外壳当成文章。追问与 PDF 正确处理波浪线／较长反引号代码围栏和嵌套示例，保留代码原文。
- 超长回复／报告的终态包允许正文、思考和受限元数据合并传输，继续保留明确的事件／残留缓冲上限；附件添加／移除时同步新内容提示位置。修复 iOS 键盘短窗口消息区重复预留输入栏高度，避免上下文提示增加一行后底部控件被裁切。补充接口、原文／PDF、连续操作、长报告及真实 Chromium 回归，临时截图与日志留在仓库之外。

## 2026-10-14 小猫 AI 工具工作台、多文件研究与成果导出

- 新增薄荷色工具工作台，复用现有受限工具：表格预览／筛选／图表、带来源日期的网页剪藏、区域 OCR、多图对照与标注、可编辑时间线、加权决策矩阵、公式与单位核对、本地音频识别整理、顺序工具流程和成果预览。读取、计算、保存、导出均由用户主动操作，原文件保留；大型表格的预览边界明确展示。
- 深入研究一次接收最多十份文件，逐份报告读取、失败和截断状态，原文按文件／段落标识进入所有实际研究阶段。关闭联网时只研究所选资料；研究缓存和历史保存已提取文字，后续问题可以继续引用当前会话资料，模型不凭空补造页码。
- 正式报告支持 Markdown 和真正的 PDF，嵌入中文字体，保留章节目录、PDF 书签、代码原文和真实参考资料／合并出处；工作台 PDF 使用同一生成器。导出不重新调用模型，限制正文、并发与文件大小；认证先于大正文解析，取消移除排队项并释放生成资源。
- 网页资料按实际规范化链接或完整正文去重，搜索摘要不冒充已读原文，近似转载保留独立记录并提示；加减号和矛盾结论不会因文本清洗被合并。读取页面沿用公网 DNS pin 与大小／超时边界，保留所有合并出处，缺失原文与截断分别标明。
- 研究看板显示真实方向和完成状态、断点复用、实际搜索次数、返回的模型用量、缺失用量和保存结果；缓存命中明确标记本次没有新增模型请求，不把阶段动画当成真实完成比例。原生搜索只有真实网址引用进入参考资料。
- 回答下方增加三个结合当前对话的“猜你想问”。优先复用当前模型回复中的结构化建议，缺失时用本地规则补齐，不额外请求模型；建议元数据与正文分开保存，点击发起下一问并保留现有草稿及附件。
- 上下文提示根据实际历史裁剪规则估算文字 tokens，服务端首包更新本轮已发送历史；图片、工具和附件的额外影响明确说明，不冒充厂商精确剩余窗口。手动双模型对比分别显示两个结果与用量，启动时固定模型配置、历史及思考档位，顺序执行并支持暂停／关闭取消，原聊天与草稿保留。
- 第三方协议解析允许已确认普通正文更早输出，同时隐藏跨包工具参数、DSML、JSON 外壳与追问尾标记；保留最终完整正文与实际用量。超长历史按需恢复，长报告增加目录定位、稳定阅读位置和新内容提示，数据库消息 ID 更新后仍按请求标识恢复原锚点。 增量和仅终稿回复都尊重正在阅读旧内容的位置；新内容提示按真实输入区／研究控制区定位，不遮挡麦克风与发送操作。
- 语音对话可选择发送前确认，权限申请、实际识别开始、模型缓存／下载／初始化、朗读排队和实际朗读分别反馈；下载百分比只对应已知文件字节，反馈动画随真实状态变化。默认保持正常动画；按最终选择不增加声音／语速选择与回复版本切换，现有重新回答继续按重新发送处理。
- 失败的安全工具提供局部重试，仅复用该步骤实际参数，不重跑已完成工具或整轮模型；令牌绑定账号身份，限制次数、并发、有效期与体积，排除代码执行、站内写入和私密凭据参数。历史消息右键／长按复制恢复，懒卸载时清理监听并在重新上屏时恢复。
- 工作台成果由私有表按账号保存，提供修改冲突检查和五十项／合计 10MiB 上限；同名重注册不会继承旧成果，删除账号同步清除。迁移 `20261014052913_ai_workbench_assets.sql` 已应用并核对线上函数正文、RLS 与服务端专用权限。
- 补充真实 Chromium 的新功能操作、浅色／深色与手机／桌面布局，以及接口、PDF 文本提取和隔离 PostgreSQL 回归。修复多文件图片缩略图遗漏及平板上下文提示挤高输入栏；生成资源通过构建更新，Dock 样式、按钮、尺寸与动画保持。浏览器模拟不等同于物理 iPhone／iPad 验收。

## 2026-10-13 小猫 AI 研究恢复、模型检测、语音与流式体验

- 流式回复缓存已经闭合的普通段落，后续帧只重新解析未完成的尾部；复杂语法继续走完整解析，首次核对拼接结果，最终正文仍以完整解析为准。保留已有文本节点、选区保护、代码块位置及逐帧文字推进。
- 模型与思考入口改为原生按钮，选择列表补充名称、方向键及 Home／End，Escape 逐层关闭并归还焦点；清理退场节点、全局监听与页面关闭状态。设置菜单、长模型列表按可见区域约束尺寸，研究历史弹层与内容列对齐。
- 模型与邀请码弹窗纳入现有焦点管理，历史重命名／删除使用独立按钮与更大的操作范围；关闭动画尚未结束时重新打开历史不会移除当前页面。减少动态时去掉选择项延迟，补足浅色小字对比度；输入框的 WebKit 填充色跟随文字色，深色模型配置不再出现近乎不可见的输入文字。
- 本机模型数量上限与接口、数据库统一为 20；添加与编辑明确显示账号同步成功或待同步，不因网络失败误报已完成同步。发送语音提问后结束识别，迟到回调不能回填已发送的问题或覆盖新草稿。
- 研究报告按显示帧合并连续数据包，收尾采用完整终稿；继续保留实际思考、研究阶段、取消、附件和重试。补充真实 Chromium 的键盘、尺寸、快速开关、监听清理、语音、模型同步和流式排版回归。

- 网页研究保存私有断点，复用已完成规划、调研方向和资料，仅执行剩余方向及汇总；恢复锁定原来的模型、强度与会话，新增用量单独记录。七天有效、最多八项，数据库租约防跨设备重复接续，取消／崩溃可恢复，删除会话或账号同步清除断点。
- 模型配置增加手动能力实测，区分通过、失败与未确认；覆盖对话、工具、图片、思考和流式协议，限制请求次数、响应体与时间，使用现有 HTTPS 地址校验、DNS pin 和私有 Key 处理。编辑配置或关闭弹窗取消旧检测，非推理模型不再默认收到不兼容的思考参数，已编辑的接口地址在各调用通道一致生效。
- 新增语音对话和回复朗读，可用麦克风打断并继续问；无浏览器识别时使用既有本地 Whisper，复用队列且不写聊天转写记录。识别、录音、朗读与自动接续绑定账号及页面，离开、后台、切会话释放资源；保留草稿和实际转写文字。新增界面沿用网站的小清新风格，默认保持动画，按主动减少动态偏好跳过过渡。
- 后台保留长正文和实际思考、文件文本上下文及十张已接受图片；第三方 SSE 用量包进入真实计量，提前 EOF 不冒充完成。网页研究的所有阶段沿用选定模型，汇总失败保留可继续的断点，不把备用材料当成完成报告；浏览器和隔离 PostgreSQL 验证新契约。
- 研究断点迁移已应用到 Supabase，文件版本与线上记录一致；两个函数正文逐字匹配，私有表启用 RLS，读取与执行仅限服务端，七天到期清理任务已启用。

## 2026-10-13 帖子、照片墙和聊天全面审计修复

- 撤回请求绑定原账号、认证周期与原会话，解析正文后再次校验；消息已撤回但附件清理失败时立即移除原内容，并说明待清理状态。退出清除聊天缓存，会话键使用独立的账号／联系人字段。
- 评论和点赞在数据库事务中锁定并检查帖子的删除状态、类型与可见范围。评论每次真实提交使用独立请求 ID，响应丢失后的重试返回同一记录，不重复消耗小猫额度；删除后的旧请求不能重建评论，注销同步清理评论请求记录。
- 评论级联删除返回完整回复 ID 和剩余总数，首页、详情及个人记录同步；迟到快照和实时回调不能恢复已删除回复。点赞总数、评论总数及本人点赞由独立查询计算，不依赖受行数限制的展示列表。
- 普通聊天可继续读取 180 条以前的历史，使用时间与 ID 游标并保留阅读位置；历史窗口有 DOM 上限，刷新重新核对参与、清空、隐藏与撤回权限。
- 照片墙五种排序均在服务端对完整集合执行，切换排序重置分页，时间与 ID 游标保留微秒及排序值。照片评论分页支持真实数字 ID；社交刷新保留已读页并核实删除，切图重置旧页按钮状态。
- 帖子详情首屏限制评论及点赞名单，提供继续分页、前后页和已加载原评论定位；互动期间的迟到详情重新读取，评论与名单的总数独立于当前页，避免数千评论一次进入响应和 DOM。
- 照片卡片支持键盘操作，弹窗焦点与关闭归还统一管理，隐藏面板退出 Tab 顺序；补充控件名称、附件替代文本、研究记录键盘滚动，恢复浏览器页面放大，并改善浅色与深色文字对比度。
- 修改源码后组装构建，补充真实浏览器、接口和隔离 PostgreSQL 回归；原文件字节、Dock 按钮、尺寸与动画保持。浏览器模拟仍不代表物理 iPhone／iPad 与真实双设备联机验收。
- 两项增量迁移已应用到 Supabase；八个函数正文与仓库逐项匹配，执行权限仅限服务端，评论请求表保留 RLS 隔离。迁移文件版本与线上记录一致。
- 独立 Playwright 验收同步覆盖带参数的照片评论刷新及手机页面放大；头像加载等待实际图片和 DOM 状态。切换聊天时核实真实动画的取消，点赞动效在出现时采样，多步骤截图留足整体时间，保留状态、尺寸及动效清理断言。

## 2026-10-12 小猫 AI 研究模型与第三方文件回归

- 带文件、短问题或研究回退请求使用深入研究所选模型与强度，认证等待期间不读取后来变更的选项；内置规划、研究员与汇总调用传递同一模型，补发最后缓冲的真实思考。
- 第三方研究处理原文件、保存原提问和请求标识；研究阶段与模型实际思考分开标明，最终正文不重复追加。保存失败明确反馈，提前断流不冒充完成，暂停立即取消上游并保留部分历史。
- 第三方快速研究限制为一个研究方向并收紧输出预算，保存及回显实际研究强度，关闭联网时不执行规划器提出的搜索。
- 研究输入区在历史、模型控件和视口布局变化后重新校准输入及发送按钮，迟到的自动聚焦不重复触发浏览器滚动；补充压缩视口下的迟到历史回归，保留移动端可见性断言与失败现场信息，Dock 保持。
- 缓存容错和新会话页面测试等待实际模块加载、接口响应与内容渲染，避免固定延迟抢先断言或未点击按钮就误判通过。
- 账号初始化清理空发布草稿时，不再因媒体辅助模块尚未加载而抛出异常；已有附件预览与文件保持。
- 头像尺寸回归等待实际图片可见，不再把后台轮询导致的网络不空闲当作尺寸失败；42×42 几何断言保持。

## 2026-10-12 小猫 AI 二轮复查与研究回归

- 发送校验失败保留已选原文件；迟到失败不覆盖下一条附件草稿。恢复多文件选择，单文件读取失败继续处理其余文件，并修正总大小单位。
- 深入研究不把文件编码计入文字上限；初始化历史期间保留草稿，认证迟到不清掉新输入，研究历史支持继续加载，模型偏好按账号隔离。
- 研究暂停真正停止请求，新的有效提问替换旧任务并保留已收到内容；重新研究共用发送、认证、暂停与失败流程，输入法确认键不会提前发送。
- 原生研究等待响应和持续心跳均有超时边界，未收到完成事件时保留部分报告并显示中断，服务限制不触发重复回退。读取与保存失败不再伪装为空历史或已保存，缓存记录校验当前会话、删除状态和账号身份。
- 普通研究与原生研究的中断结果进入正确的历史模式，原图上下文与真实提问保留；修正移动端研究页跟随现有视口、输入区定位及登录照片测试的认证 fixture。帧率检查独立执行，保留全部动效断言；Dock 外观与动画保持。

## 2026-10-12 聊天与小猫 AI 深入检查修复

- 聊天重发保留当前草稿、附件与引用；迟到发送确认不清掉下一条附件，也不重复显示已同步的消息。撤回、较新的编辑、已读与语音转写优先于旧快照。
- 编辑、已读及“问小猫”绑定账号和认证周期，退出立即取消旧任务；旧聊天附件经授权签名读取，单条不可用不阻断会话。
- AI 记录采用时间与 ID 分页，成功空响应清除已完成的旧缓存，加载历史不吞掉正在选择的附件；历史会话列表支持继续加载与重试，同批消息按保存顺序显示最新回答。
- 深入研究历史打开原会话；原生图片对话保留真实图片上下文，自定义模型保存请求标识，避免历史去重失配。
- 自定义模型与邀请码弹窗退出时清空私有输入并作废旧操作；自定义会话标题按账号隔离。
- 暂停后的未同步提问、思考与部分回答重新打开仍可见，服务器确认后按真实历史刷新；研究取消请求不使用切换后的账号或会话。
- AI 历史查询、原子删除及预览排序的两项迁移已应用到 Supabase，并核对函数定义及服务端专用权限；真实数据库、浏览器及运行时回归覆盖账号切换、并发和分页边界，修复维护测试的嵌套执行与数据查询 fixture 失配。

## 2026-10-12 审计修复与帖子／照片墙回归

- 退出或切换账号立即停止 AI、研究和语音任务并清除旧内容；研究历史按账号、会话与认证周期隔离。
- 收紧评论、点赞的数据库读取边界；举报合并与邮件额度采用数据库原子操作，两项增量迁移已应用并验证。
- 管理员页面统一私有媒体访问、注册用户目录、数据库错误反馈与刷新重试，修正保存、邮件、清理结果和退役设置的显示。
- 帖子刷新不覆盖刚确认的点赞、评论或置顶；保留仍可见帖子的评论草稿、光标与发送状态。失败不回退覆盖最新内存数据，失败提示保留到服务器刷新成功。
- 照片墙成功刷新移除旧记录，保留刷新期间确认的新上传；删除后修复分页，清除旧认证会话的待删除状态，关闭已移除照片的预览。
- 照片墙过滤页保留继续加载入口，移动端最后的分页控件可滚到 Dock 上方；原图字节、权限边界与 Dock 外观保持。
- 修正 CI 数据库步骤和连接池收尾，补充真实浏览器与运行时回归。

## 2026-10-09 账号边界、媒体权限与并发修复

- 更新代理地址与 source-map 安全补丁；CSS 构建直接使用相同版本的压缩库，移除不需要的监听／glob 依赖，保持生成样式与 Dock 不变。
- 兼容媒体入口纳入服务额度状态识别，额度耗尽时停止无效重试；保留普通网络故障和权限拒绝的实际状态。
- 流式正文按浏览器帧持续显示，系统时钟重复或回拨不会跳过显示帧后突然成批出现；原图超时回归等待真实可见性与请求开始，避免模拟时钟抢先推进。
- 登录、刷新和第三方模型快照绑定账号身份；同名重注册使用新的聊天身份，刷新令牌由数据库原子轮换，临时服务失败保留浏览器会话。
- 照片在接收正文前预占资源；发布与清理共享生命周期控制，屏外慢图片、切号后的删除回滚及旧语音解码不会阻塞或污染新任务。
- 修复个人记录微秒分页、封面／背景操作顺序和完整导出的多图附件及设置；旧上传地址通过当前权限校验读取原文件，独立加密密钥兼容迁移旧密文。
- AI 上游响应支持完整生命周期取消及体积预算，Office／PDF 解析在受限 Worker 中执行；补齐遗漏测试和数据库回归。Dock 外观与动画保持不变。

## 2026-10-09 原图缓存、玻璃预览与图片锐评

- 通过既有 Service Worker 持久保留照片墙、帖子和分享页面的原文件，限制 256 MiB／30 天；使用持久缓存之前向服务器重新验证权限及文件版本，未变化时不重传原图。断网、权限失败和服务限制不使用旧图兜底；退出、切号和手动清理缓存会清除原文件，设置服务异常时仍可执行本机清理。
- 区分 Supabase 流量超额限制与普通网络故障，登录、个人动态与帖子提示具体原因；额度限制不再触发每张图片的会话刷新或重复直连回退。登录等待可覆盖慢启动，密码错误保留实际提示。
- 聊天关闭／保存／定位原消息与帖子／照片墙关闭按钮统一为 80% 透明背景和实时玻璃模糊；聊天保存按原图片格式命名，不转换文件内容。
- 自己的个人动态页移除“这是你自己”的胶囊；动态缩略图接入既有图片会话恢复，迟到加载成功会恢复显示。
- 纯图片帖子增加“锐评 AI”，只向视觉模型提交服务端授权帖子中的实际附件；回复限制为短句毒舌吐槽，按厂家返回的实际用量计量，并保留可见范围及不可信内容隔离。
- 深入研究上传入口使用清晰附件图标；附件独占一行，修复手机输入框被挤出和标题操作重叠，修正深色背景被全屏样式覆盖；键盘压缩页面高度时可滚动，保持输入与发送操作可见。

## 2026-10-08 帖子原图加载与刷新

- 首屏公开帖子原图提前加载，网络图片只在可见范围附近分批请求，避免屏外大图占用首屏带宽；发布后的本地原图继续立即显示。
- 等待进入加载队列的图片保留卡片占位，不显示浏览器的破图标记；开始下载和真实失败重试仍沿用原有逻辑。
- 图片响应保留原图版本标识，浏览器每次重新向服务器校验权限后复用未变化的原文件；退出、私密、删除和分享范围仍由当前会话与数据库控制。
- 同一相册的并发图片请求共用尚未完成的数据库读取，完成后不缓存权限判断。
- 登录与注册先确认当前身份再通知各模块；从照片墙登录后直接恢复照片。已成功签发图片会话时避免再次刷新，缺失或到期仍可恢复。
- 好友申请及实时关系通知后恢复搜索请求，避免缓存“正在搜索”状态；保留输入框草稿和面板节点。
- 移除旧单图时代隐藏全部帖子切图箭头的样式，多图预览可实际点击上一张／下一张；单图继续隐藏切图入口。

## 2026-10-07 图片会话恢复与访客照片墙

- 已登录但图片专用会话缺失或到期时，复用既有登录刷新恢复图片访问；合并并限制重复恢复，切号与退出后的旧请求不能重新展示图片。
- 照片墙慢原图不再于 10 秒时被取消；保留真实下载和点击重试，限制等待中的下载数量，迟到完成后恢复正常显示。
- 未登录照片墙明确显示“请登录查看所有照片”和登录入口，隐藏上传及相册操作。
- 分享页提示调整为“本次分享包含n张照片，更多照片需登录网站查看。”；原图预览支持向下拖拽退出，并保留缩放和关闭操作。
- 聊天的联系人与搜索／媒体面板切换时关闭前一面板，避免叠加遮挡关闭入口。
- 访客不再因小猫 AI 的后台配置请求触发退出清理、清空公开帖子或自动弹出登录；迟到的旧账号 AI 请求不能清除新账号会话。
- 评论框展开动画完成后重新校准已聚焦输入框，避免键盘打开时后续布局增长遮住输入框底部。
- 帖子详情在弹窗内部绑定置顶及工具操作，避免弹窗的点击冒泡隔离使按钮失效；首页与详情均只执行一次。

## 2026-10-07 照片墙权限、网站分享与公开帖子原图

- 照片墙列表、原图和互动读取统一校验登录；原图及历史缩略图迁入私有存储，响应不再返回公共原图直链。退出和切号清除照片缓存、预览及迟到请求，并重置加载入口。
- 分享复制网站页面链接，服务端加密并验证本次明确选中的照片；访客只能查看授权照片，删除、改为私密或到期后停止访问。保留作者和网站入口，原文件不重编码。
- 公开帖子的图片通过网站流式加载，访客和登录用户均可查看、重试和打开原图预览；点赞、评论继续要求登录。照片上传、对账和删除清理适配私有存储，Dock 不变。

## 2026-10-06 发布原图、照片排序与切图交接

- 发布确认后立即插入新帖子并复用本地原图，不等待 IP 元数据或重新下载；后台原图解码成功才交接，失败继续保留本地原图，减少动效和不可见选图也生效。
- 选图支持鼠标／触摸拖拽排列，删除和追加保持调整后的顺序，上传及持久化按同一顺序完成；保留原文件。
- 左右切图直接将已解码邻图移入当前槽，避免显示下一张后再次清空和加载；加载反馈只反映真实下载，并延迟短暂缓存命中反馈。

- 帖子 IP 属地统一仅显示省级地区，已有帖子、缓存、详情与新发布结果不再显示城市。

## 2026-10-05 个人页电脑滚动与动态加载入口

- 修正“我的”内容自然增高后外层仍禁止滚动的问题，由固定高度的页面面板承接上下滚动；保留现有列宽、设置和导航。
- 个人动态的加载更多／重试使用清爽文字入口，移除胶囊底色、边框、高光和阴影，保留点击区域及键盘操作。

## 2026-10-05 小猫工具协议、图表与流式排版修复

- 修正内置模型工具后续请求丢失 `reasoning_text` 的问题，原样保留上游思考结构、加密字段和调用标识；并行工具的参数按调用配对，工具轮说明不再重复输出。
- 内置及第三方普通聊天共用任务拆解、连续搜索、来源核对和 Markdown 规则，统一最多十轮工具调用；复杂任务不再受闲聊短句规则限制。
- 图表随服务部署中文字体，修正未指定类型时的默认柱状图及标签位置；无效或未知数值返回明确错误，不再变成零。
- 修复压成单行的标题与表格排版，保留代码和链接安全边界；流式正文关闭浏览器自动锚点，迟到思考不再自动展开挤动已显示正文。
- 桌面小猫页面使用实际内容列定位，平板 Safari 可视视口只由主布局处理，避免侧栏重叠及双重偏移；照片预览不再降低原图层透明度。

## 2026-10-05 个人设置简化、键盘导航与会话转场

- iPad 平板导航由设备和宽度决定，键盘已开刷新与焦点前视口缩小也不露出手机导航；评论输入在下一帧继续校准可见范围。
- 个人动态图片恢复靠左；帖子发布删除花草，只显示真实进度和发布阶段，已有帖子与原图转场同步过渡。
- “我的”统一列宽与滚动空间，移除空封面、资料大表单、外观与个性化及重复控件。点击图片可更换或移除背景，设置自动保存、失败可重试，旧账号请求与待同步设置隔离。
- 增加站内消息提醒与通知预览隐私，接入既有黑名单，保留完整导出和缓存清理。删除已退役字体／动效的本机控制代码。
- 手机联系人会话从右侧滑入、返回向右退出，快速重开取消旧动画；电脑分栏与 Dock 保持。

## 2026-10-05 照片墙参考样式纠正与实际保活

- 桌面和平板取消白底信息条，作者、时间和浏览量如手机参考图直接叠在照片底部，浅色文字、局部渐变与完整圆角。
- 发现 GitHub 定时保活没有运行记录，改由现有 Supabase pg_cron / pg_net 每十分钟发出无缓存健康请求；GitHub 只保留手动恢复入口。保持原 20 小时／天免费预算。

## 2026-10-05 发布反馈与原图加载修复

- 帖子文字发布显示“发布中”，照片原字节上传期间显示“上传中”，写入帖子时显示“发布中”；服务器确认后才完成。
- 公开、私密选择与可见范围标签统一字号；自动省性能模式保留轻量花草动效，尊重明确关闭动效和系统减少动态设置。
- 桌面照片墙卡片容纳图片下方的作者、时间、浏览量，避免固定图片比例裁切信息；移动信息不再向卡片外偏移。
- 可见帖子原图与全屏预览增加 30 秒挂起检测及重试，原请求迟到仍可恢复；重试自有公开原图绕过旧响应缓存，保留私有签名和第三方地址。

## 2026-10-05 深入研究与个人主页优化

- 统一入口名称“深入研究”，修复研究页被主聊天的延迟聚焦和键盘视口更新干扰，键盘打开时隔离底层主聊天。
- 原生多智能体与第三方研究回复实时 Markdown 排版；实际模型思考、研究阶段随流显示并保存在研究历史，修复完成后隐藏已收到思考的问题。
- “我的”新增账号同步的签名、公开封面、私人界面背景、主题色、文字大小、帖子间距、动效与外观；图片原字节上传，公开接口仅返回封面和签名。
- 服务端落实动态页访问、访客限制、时间范围和默认发布范围；逐项原子保存，隔离账号与迟到请求。
- 已确认修改的帖子的可见范围同步到个人动态页，避免仍显示旧的私密状态；保留既定 Dock 和个人记录入口。

## 2026-10-05 服务保活、AI 中断和账号同步修复

- GitHub Actions 北京时间每天 06:00 至次日 02:00，每 10 分钟访问主站 `/health`，失败或仍在唤醒时最多尝试 3 次，不访问首页、不新增访问统计。
- 个人动态移除“文字动态”和“几张图片”说明，没有地点或可见范围说明时不渲染空行。
- 小猫回复或思考时可发送新消息停止旧请求；暂停立即停止生成，保留被中断的提问、思考与部分回复。
- 修复 iPad 键盘打开前视口先缩小导致平板布局丢失、移动导航进入内容的问题。
- 第三方模型使用账号权威快照、持久删除记录及原子保存，阻止旧设备缓存恢复已删除配置；未同步操作保留并可重试。

## 2026-10-02 帖子板块深入修复

- 修复首屏缓存保存末页游标导致重新打开后跳帖；旧 v7 缓存自动修正恢复边界，末页内存中未显示的帖子仍可继续展开。
- 评论连续更新补齐尾次局部刷新；删除评论、不可见帖评论更新不再重建全部列表，保留其他草稿、焦点和媒体。修复中文输入法确认时误发送及提及候选残留。
- 点赞数量跟随最新点击意图，同设备不同账号不混用点赞；点赞、评论、删除、置顶、隐私、详情及帖子 AI 工具补齐正文读取后的身份隔离，旧请求不能释放新请求的锁。
- 退出或会话失效立即清空帖子内存、详情、菜单和待写缓存；旧分页失败不回填缓存或解锁新刷新。删除请求超时覆盖响应正文。
- 筛选扫描达到单轮上限后提供键盘可操作的继续查找入口；翻译失败可再次点击重试。新增 29 项运行时及浏览器回归。底部 Dock 和既定帖子视觉保持不变。

## 2026-10-02 照片墙深入修复

- 修复图片失败无法重试、超时队列停住、旧加载误改刷新图片及预热串行问题。
- 修复无 ID 照片说明残留、点赞导致评论刷新丢失、评论删除后旧分页回填，补齐互动、浏览量、上传及重试的身份代次隔离。
- 对账合并保留并发新增记录；图片大小写回并改用有期限的 HEAD／单字节 Range，删除及上传状态请求的超时覆盖响应正文。
- 新增 17 项真实模块／浏览器回归。原图字节策略保持；HDR 与实体 Safari 的亮度 P0 仍待实际验收。

## 2026-10-02 全站审计修复

- 照片预览移除整屏透明动画、模糊及冗余 3D 合成，原图字节保持不变；按实际溢出显示说明展开，互动读取失败保留未知状态并可重试。源码及压缩资源亮度回归通过，真实 HDR／实体 Safari 问题仍待验收。
- 认证请求、发布、聊天上传与推送绑定账号及身份代次，拒绝切号后的迟到响应和重试；帖子媒体登记、创建及清理采用服务端授权事务。头像缓存后台复验，乱码修复只处理系统文案，修正外部释放按压、动画加载失败及页面缩放。
- 修复聊天迟到空快照、多个窗口通知抑制、闪图本地查看终态和断网确认重试；补齐键盘交互及共享 Markdown／流式文本／SSE 边界。
- 退役旧精细遥测写入口，保留真实认证安全提醒；GPS 严格校验并保持同一采集事实，登录 IP 地区按认证事件原子回填，迟到旧事件不能覆盖新登录，导出签名失败不产生部分成功文件。
- 搜索额度数据库原子预扣，修正思考 token 重复计量；清理路径原子合并、领取最新快照，闪图孤儿分页扫描；网页取消贯穿兜底，生图逐跳验证公开地址并限制流式读取及解压体积。
- 管理详情拒绝迟到回包，退出立即清空界面并检查撤销结果，Cookie 管理会话不依赖普通用户令牌；移除历史地区猜测，修正 MCP localhost 端口和完整响应体超时。依赖更新并改用 HTTPS 官方源。

## 2026-10-01 照片删除确认框简化与磨砂稳定

- 照片删除使用紧凑的系统字体、左对齐说明和裸文字操作，保留 50% 透明磨砂与清晰的不可恢复提示。
- 删除确认的玻璃层及其父层不再缩放或淡入，只有内部内容轻微过渡，避免 Safari 首帧透明、后续突然磨砂。取消不删除，确认只执行一次；删除权限保持后端校验。

## 2026-10-01 闪图独立查看、额度提示和快速主题切换

- 发送者可不限次自查看；接收者只有一次清晰三秒的机会。图片加载、解码并呈现后确认接收者查看，下载及解码失败不消耗；浏览器加载有终态，发送者预览不使用三秒计时。撤回及账号删除仍立即失去权限。
- 蓝色闪图按钮上方显示今日剩余次数，发送后刷新，后台统一额度包括管理员。聊天静态照片未选原图时统一压缩至最长边 1600、JPEG 质量 0.82，小图片也按开关处理；选原图保留原字节（HEIC 需转换），照片墙保持原文件。
- 帖子删除确认改为 30% 透明玻璃，照片删除仍为 50%。主题切换不在按下时提前冻结快照，每次点击可反向调整当前动画，缩短收敛时间并保留连续拖动。
- 老版本已销毁密钥的闪图无法恢复；新版本保留发送者需要的私有密文，接收者查看失效不删除发送者副本。一次性查看仍不能防止截图或录屏。

## 2026-10-01 三秒闪图、后台额度与安全记录

- 聊天选照片后新增蓝色闪图按钮；私有密文上传，发送者或接收者首个打开后仅显示原图 3 秒。领取前校验会话/账号权限，先删除密钥再返回图片，撤回立即失效；历史、导出及普通预览不提供图片地址。未打开的闪图 24 小时过期。
- 普通账号默认每日 3 次、Pro 20 次、管理员不限；后台用户详情支持个人/统一额度、显式覆盖（包括管理员）及共用站内 Pro。数据库账号锁与请求标识避免并发超额和重试重复扣费。
- 服务端记录已认证安全操作及拒绝结果，不收集输入内容；后台 GPS 只展示最近 50 条，个人历史与导出不删减。修复 IP/设备最后出现时间被旧记录覆盖。
- 收紧 8 个旧管理 RPC 的匿名/普通访问，固定旧函数 search_path；新增闪图 Storage 拒绝策略、上传并发限制、账号切换/迟到响应防护和退出动画。
- 网站一次性查看不等同于防截图/录屏或服务商备份物理擦除，详见本轮后台检查文档。

## 2026-10-01 头像一致性、相册、全屏缩放与后台定位

- 兼容普通账号保存的内嵌 JPEG／PNG 头像，解码后展示；上传完成更新预览缓存，旧请求不得覆盖新头像，账号切换后不提交旧上传结果。缩短无头像及失败缓存。
- 相册采用矩形照片封面与简洁日期、数量；打开、进入分组、返回和关闭均有轻微过渡，连续切换取消旧动画，尊重减少动态。原图不压缩。
- 聊天图片预览以完整视口缩放，支持双指、双击、滚轮及放大后拖动；关闭与导航仍可点击，私有附件权限保持不变。
- 照片浏览、点赞、评论图标及内部元素移除背景和玻璃伪元素；桌面最近联系人使用阅读行，小猫 AI 使用裸文字与箭头入口，底部 Dock 不变。
- 删除帖子／照片统一为约 50% 透明玻璃，移除整页磨砂，缩小标题与间距，按钮保留裸文字及 44px 点击区域。保留清晰、不可恢复的提示。
- 管理员授权详情默认显示完整用户字段；定位地址不截断。GPS 队列修正 PostgREST 排除语法并跨批次扫描，补处理未关联任务的保留历史。解析失败明确显示并可按记录重试，处理中历史有受限轮询。
- 已有定位历史补关联原 page_load_id，不创建虚构坐标或时间；新记录保留页面关联。管理员重试校验账号和记录，坐标取自服务器；定位历史仍禁止匿名及普通认证角色直接读表。
- 增加头像迟到请求、队列超过 150 条终态记录、历史补解析、管理员重试权限、相册切换、全屏缩放与实际界面背景回归。浏览器模拟不代表实体 iPad／iPhone 验收。

## 2026-10-01 联系人滑块对比度

- 联系人滑块改为轻微青绿透明底色和更清晰的边缘，亮暗模式均提高选中区域辨识度，拖动高光减弱；保留原玻璃效果、尺寸及跟手动画。

## 2026-10-01 简洁发布区、定位历史与收款码预览

- 发布区收紧为一行裸图标工具及标签，保留可见范围、音视频选择；移除“全部帖子”占位卡片，筛选入口与状态保留。帖子及照片删除弹窗统一紧凑 50% 透明玻璃、清晰深色说明与无胶囊按钮。
- 照片评论移除空状态文案、删除按钮外层胶囊，保留 80% 透明玻璃与进出动画；移除覆盖照片的暗渐变，原图像素和上传文件不改写。联系人滑块支持连续触摸、反向拖动、吸附及取消恢复，局部液态玻璃反馈，底部 Dock 不变。
- 移除“我的”行为诊断入口并退役可选行为写入，保留认证安全记录。新增限频认证浏览器上下文，保存实际提供的语言、时区、网络支持状态，不伪造 Safari 不提供的网络信息。
- 发帖主动授权 GPS 在地址解析前写入专用历史表，记录坐标、精度、采集／接收／解析时间及来源；后台完整分页读取，普通用户只能读取自己的历史。延迟解析按独立 capture_id 更新，不能覆盖同页面的新定位。已有有效历史回填，不生成缺失历史；导出增加定位历史，共 12 类。
- 收款码提前加载并缓存原图，点击独立全屏查看，支持缩放和拖动、关闭返回弹窗；换联系人或退出账号清理旧 DOM 和迟到响应，保留管理员配置边界。
- 新增授权账号、GPS 延迟竞态、分页、浏览器事实、原图亮度、触摸滑块与收款码全屏回归。浏览器与 Linux WebKit 测试不代表物理 iPad／iPhone 验收。

## 2026-10-01 头像、液态玻璃、语音模型与账号记录

- 照片作者头像提前加载并完成解码后替换；相同作者复用已有头像节点，减少切换时透明闪烁。评论面板使用 80% 透明度的液态玻璃，并支持可中断的打开／收回动画；删除确认弹窗使用 50% 透明度、浅色玻璃与深色提示文字，兼顾亮暗照片背景。
- 免费本地语音模型与运行时改走固定版本的同源资源通道，文件流式缓存、大小及 SHA-256 校验，失败响应不缓存。优先 Whisper base，低并发设备及初始化失败回退 tiny；损坏缓存清理后仅重试一次，保留原始音频，避免下载完成却无法初始化。公开中英文真实音频已验证可识别，中文同音字仍可能有误。
- 修复 Render／Cloudflare 代理链将边缘服务器地址当成用户 IP 的问题，只信任官方代理网段及既有内部代理，规范化 IPv6，并验证地理服务返回地址与请求一致。IP 地区仍是近似位置，不能把旧错误地区或未保存历史凭据伪造为准确记录。
- 注册时间以认证记录为准；成功密码登录由服务端事务记录时间、实际请求 IP、来源及设备信息，浏览器页面访问不再改写登录时间。后台登录／访问／行为总数读取全部保留记录，与最近记录样本区分。
- 可选行为诊断默认关闭，新增按账号保存的真实开关，服务端校验同意状态；账号变化与关闭后停止收集和清理旧队列。不记录输入文字、密码、剪贴板或精细指纹。
- “导出我的数据”通过认证接口完整分页读取 11 类个人记录，包含资料、帖子、照片、互动、AI、活动及权限范围内的聊天数据；过滤密钥凭据，账号变化或任一分页失败不会生成部分成功文件。JSON 提供原始附件链接清单，不内嵌媒体二进制文件。
- 新增数据导出、代理信任、认证事务、模型缓存与降级、头像复用、液态玻璃及动画、行为开关回归；数据库事务验证权限、分页、撤回与清空范围、账号删除清理。浏览器与 Linux WebKit 验证不代表物理 iPhone／iPad 验收。

## 2026-10-01 照片预览手势、即时点赞与来源位置过渡

- 删除按钮位于右下角工具行最左侧，顺序为删除／信息／分享／旋转；保留本人及唯一管理员权限，左下角头像、说明及统计轻微放大，统计图标与右下角统一尺寸。
- 打开和切换照片时静默读取互动信息，不显示同步进度提示。点赞立即更新颜色和数字，爱心播放一次轻微弹动；同一照片的连续意图串行保存，失败回退，账号切换后不继续发送旧账号排队操作，减少动态设置下不播放反馈动画。
- 移除照片和空白背景的单击退出，保留双击缩放、下滑拖拽退出及关闭按钮。横向翻页与下滑退出按方向锁定，取消手势回中，双指缩放剩余手指不会接续成为退出手势。
- 翻页按实际完成事件收尾并处理连续意图，不再使用固定延迟重置下一次手势。切图前移除慢打开回调，修正快速重开分支的花括号归属，避免旧照片回包或动画清空新预览。
- 来源位置展开与返回使用独立图片容器的合成动画，保留原文件加载与尺寸；关闭返回当前照片的墙面位置，目标不可见时淡出。手势可立即接管入场动画，快速重开取消关闭动画与清理。
- 详情卡片改为在冒泡阶段隔离内部事件，修复捕获阶段拦截导致叉号无法关闭；无预先创建的详情卡片时补齐可访问的对话框。
- 新增慢网点赞、连点串行与失败回退、单击／双击／下滑、取消手势、连续导航、详情关闭、来源位置与快速重开回归；浏览器及 Linux WebKit 不代表物理设备验收。

## 2026-10-01 照片图文互动、独立浏览人数与 iPad 聊天适配

- 每张待上传照片下方可独立填写最多 1000 字说明；移除其他照片不丢失说明，失败重试沿用原说明。服务器校验类型、长度及控制字符，保留原文件上传链路。
- 预览左下角展示头像、名字、时间、说明、独立浏览人数、点赞和评论；文字按纯文本显示，长说明可展开。右下角信息、分享和旋转仅显示图标；左右切换仅保留独立箭头，关闭按钮采用小尺寸透明玻璃效果，删除入口继续按所有者／唯一管理员权限显示。
- 点赞及评论保存到服务器，点赞按账号幂等；评论支持分页、失败保留输入及本人／管理员删除。私密、已删除和系统内部记录不可互动；浏览者身份不公开，账号切换或照片切换后丢弃迟到回包。
- 浏览量改为独立用户数：同一账号反复查看、换设备只算一次，未登录不计数；服务端记录首次浏览并按照片串行更新人数。相邻图片预加载不计入浏览。历史点击总数无法还原独立用户数，新口径从实际去重记录开始统计。
- 去除滑动时缩小到 98.5% 再恢复的旧样式，前后槽位统一尺寸约束、原图方向与解码显示；照片槽位随可见视口更新，避免图片二次放大与平板键盘后错位。
- iPad Safari 外壳按可见视口固定定位，滚动保持在所属面板，恢复标签页和横竖屏切换不会保留外层滚动并移出顶部按钮；不改变底部 Dock 尺寸及动画。
- 聊天列表保留已有联系人，暂时失败不再反复弹全局提示；网络／服务端错误有限重试并退避，页面内提供重试入口，自动恢复时不切断当前会话。
- 新增说明原文与原始字节、跨照片互动、账号计数归属、失败输入保留、逐帧尺寸与 iPad 可见视口回归。线上隔离数据库验证同账号重复为 1、第二账号为 2，私密／已删除／内部记录为 0；不代表物理 iPad 或真实双账号设备验收。

## 2026-09-30 删除权限、登录保持、免费语音转写与照片操作

- 普通用户仅能删除自己的帖子和照片，唯一管理员 xxz 可删除全部；前端隐藏无权限操作，接口以服务端认证身份校验。关闭 uploads 存储桶浏览器直接删除、覆盖权限与旧版信任调用方身份的删除／恢复函数；新照片路径在上传前登记所有者，创建、取消和超时清理均核对登记，禁止认领已有历史文件或猜测其他照片的衍生路径。
- 登录与刷新请求按同一会话锁串行，旧账号的迟到请求不能覆盖新身份、清除新登录或再次打开登录框；数据库临时不可用返回可重试错误。刷新凭证与本地会话延长至 90 天滑动续期，保留短时访问令牌、退出撤销与设备绑定。
- 语音自动转写采用浏览器本地 Whisper tiny，无需付费 API 或密钥；首次下载固定版本模型并缓存。发送者的识别结果通过本人消息接口保存，接收者本地识别不修改对方消息；支持下载／识别状态与失败重试，账号变化立即取消，迟到结果不能越界写入。
- 多照片上传预览支持逐张叉号移除、数量与容量即时更新、全部移除后禁止上传；删除确认固定对应照片，失败可重试，成功无需等待慢列表刷新。上传过程统一显示“正在上传照片…”，移除原文件直传说明；原文件与花草动画保留。
- 移动端小猫 AI 与底部 Dock 使用同一层级，五个导航入口始终可点击，并保留独立返回按钮。
- 新增真实服务端权限、存储路径归属、登录竞态、本地转写队列、多图移除及移动导航回归；使用公开语音和生产 CSP 实际运行固定版本模型。浏览器及 Linux WebKit 检查不代表物理 iPhone／iPad 或私人双设备会话验收。

## 2026-09-30 主题帧率、花草加载、原图与作者打赏

- 主题切换移除逐帧根节点样式写入，优先使用合成画面；捕获超时或不支持时使用局部动画。兼容路径批量读取两端配色，只处理可见内容与实际文字、边框；页面背景放在独立临时图层，避免隐藏页面和屏幕外内容每帧重算。保留原滑块、跟手反向、取消恢复、300ms 吸附及动态效果偏好。
- 可见范围选择器改为固定尺寸 SVG 箭头，消除过渡时渐变箭头放大成黑块的问题。
- 照片上传及照片墙首次加载使用代码绘制的花草动画：针迹画出茎叶、花朵展开、轻微摇曳，采用纸色、青绿与金色。移除上传转圈和背景模糊；减少动态或关闭动态时显示静态花园。
- 上传显示实际发送字节及分阶段进度；传输结束后等待存储、记录确认，确认成功才完成。取消中止 XHR，并保留未确认路径供后续核对。
- 照片存储、照片墙、相册、预览与下载使用原文件。服务器只检查格式、尺寸、EXIF 方向与 SHA-256，不生成压缩缩略图或旋转 WebP；历史衍生图和缓存缩略图在可恢复原文件路径时改用原图。
- 非管理员与作者的聊天顶部新增打赏图标，二级弹窗显示微信、支付宝收款码及自愿打赏说明。后台新增“作者打赏”页，可上传、更换原始收款码；配置只允许管理员写入，保存失败保留旧码。
- 单个私聊附件签名失败仅标记该附件暂不可用，保留消息与转写；重新进入聊天恢复已完成队列文字，迟到快照不再抹掉缓存转写。播放仅刷新当前语音，转写请求使用权限校验后的消息 ID。
- 增加原文件字节、二维码权限与替换失败、进度阶段、取消、转写恢复、打赏弹窗和画面捕获超时回归。真实转写服务联调和物理设备帧率仍需相应凭据及设备验收。

## 2026-09-30 录音反馈、语音播放、照片墙与连续主题过渡

- 输入框录音时立即显示动态声波、红／绿状态及计时；上滑取消有即时视觉反馈，停止、权限取消和失败均清理指示器与麦克风。
- 修复语音发送后本地气泡被 CSP 拦截：共享的生产／开发 `media-src` 允许自有 `blob:` 音频和视频，脚本权限不变。地址失效时在同一个气泡刷新并重试播放；缓存签名纳入本地预览地址，释放后重入会话不再复用失效音频节点。
- 新录音发送前验证可解码内容并统一为单声道 24 kHz WAV；浏览器原生容器损坏时从 PCM 备份恢复，不能恢复时阻止上传并恢复输入框。取消及迟到回调不能影响后续录音或不同会话。
- 照片墙手机、iPad 与电脑顶部栏均随所属内容容器滚动，移除桌面与平板吸附定位，照片不再从工具栏下穿过。
- 主题拖动按进度混合当前可见页面的背景、渐变、文字、边框、阴影及控件；可反向拖动，松手吸附、取消恢复，点击用同一 300ms 动画时钟平滑完成。无需 View Transition，收尾先冻结并刷新最终样式，避免按钮再补一次动画；深色可见范围选择器补齐配色并移除 Safari 原生白底；动画帧暂停时仍能可靠完成及清理。
- 新增真实音频字节的本地／发送后播放验证、损坏录音恢复与拒绝、声波和取消状态、整页连续变色、最终颜色稳定及三种照片墙尺寸滚动回归。桌面浏览器与 Linux WebKit 验证仍不代表物理 iPhone／iPad 麦克风或双设备联机验收。

## 2026-09-30 移动导航与可拖动主题切换

- 导航外壳样式在首屏同步加载，移除旧的悬浮与隐藏位移动画；移动端停止滚动时让半截导航完整露出或滚出，保留正常帖子滚动。
- Safari 外壳按可视视口顶部和高度对齐，缓存恢复时更新位置，避免键盘／浏览器栏变化留下顶部遮挡。
- 保留 52×30 主题滑块，支持左右跟手拖动、随时反向、取消恢复及左右键／Home／End；太阳／月亮按拖动进度变化，移除背景方块和多余装饰层。
- 页面主题统一过渡 220ms，在更新主题前暂停各控件独立变色动画；快速反向会终止上次过渡，支持系统主题、减少动态、关闭动态及不支持 View Transition 的浏览器。
- 帖子操作栏移除厚重胶囊背景与阴影，保留 44px 点击区域，点赞使用稳定的 SVG 爱心；移除重复粒子动画，花瓣反馈缩小为 48px、480ms，尊重关闭动态。
- 增加窄屏／横屏、跟手拖动、触摸取消、主题逐帧颜色同步、视口缓存恢复、未登录导航及点赞布局回归。浏览器模拟不代表物理 iPhone／iPad 已验收。

## 2026-09-30 通讯录、个人记录、导航与账号入口整理

- 通讯录去掉外层灰色背景，四个等宽标签使用可跟手拖动的玻璃滑块；支持点击、左右键、Home/End 及取消手势回到原选择。
- 我的动态、浏览、点赞、评论记录使用左对齐阅读行，去掉全局按钮胶囊样式，展开完整换行文字；评论与操作独立显示，记录面板使用清晰背景。
- 保留主题与账号入口两侧位置，将 AI 工具、公告、举报、搜索筛选四项放在中间等距排列，使用 18px 简洁图标，去掉按钮外框、背景与阴影；搜索筛选位于举报右侧，保留原筛选逻辑及数量提示。
- 月亮移除旧版背景、方形核心与阴影，保留当前滑块尺寸及太阳/月亮过渡。
- 点击头像立即打开个人资料，并提供切换账号与退出登录；退出先清本地身份、聊天和界面，再完成服务器撤销。
- 新登录等待旧会话撤销结束，迟到的刷新或头像请求不能恢复已退出的身份或覆盖另一个账号。
- 增加浏览器回归覆盖 320/390/768/1440 宽度、四类记录、鼠标/触摸拖动、月亮图标及慢网络账号操作；浏览器模拟不代表 iPhone/iPad 真机验收。

## 2026-09-30 照片墙切换与原图上传优化

- 修复翻页前替换错误邻槽导致跳图、旧图闪现；缓存不再引用会换图的 DOM 节点，图片解码后显示，缓存按像素预算淘汰。
- 翻页仅响应轨道自身的 transform 完成事件；关闭、重开和重新定位会取消旧动画及回调，移除翻页完成后的额外锁定时间。
- 修复滑动手势被轨道内联位移覆盖的问题，翻页动画从手指拖动位置继续。
- 上传面板统一字体与间距，减少装饰、重复提示和庆祝动画，提供简洁进度条、原图容量信息及取消按钮，适配深色、小屏和减少动态。
- 接受的文件保留原始字节、分辨率及格式，不再通过 Canvas 有损转码；不常见格式先检测浏览器支持，无法预览时明确拒绝。列表缩略图独立生成，原图保持不变。
- 批次按文件大小与处理阶段显示进度，大文件降低并发；记录提交后立即回填显示照片，列表同步在后台进行。
- 新增浏览器回归覆盖逐帧切换、滑动、迟到原图、关闭重开、原始字节上传、慢列表刷新及窄屏深色界面。浏览器模拟不代表物理 iPhone/iPad 验收。

## v0.95.0 - 2026-09-30 个人页面整理与语音会话修复

- 修复 Safari 在播放后无法再次启用麦克风的音频会话顺序；取消、结束与失败后归还麦克风，防止重复申请。
- 录音生成完整容器，发送保存语音时长；播放失败区分权限、解码与网络问题，认证刷新当前语音的地址，避免整段消息重建。
- 主题保留当前滑块，使用明确的太阳／月亮图标，完善淡入淡出、转动与缩放，兼容减少动态设置。
- 彻底移除小猫 AI 的独立 Code 工作区及专属加载、构建、样式、GitHub 代理、Code AI 接口和 WebLLM 依赖；普通 AI 对话、深度思考、文件与历史功能保留。
- 首页的三块统计卡移至“我的”并统一为四个紧凑个人入口：动态、浏览、点赞、评论。四类记录通过认证后端分页，保留不可见／已删除状态，避免泄露他人私密动态。
- 重新统一“我的”页面宽度、头像、卡片、设置行和记录阅读排版；手机、平板、桌面使用一致的层级。
- 后续维护请读取 [当前产品决定](docs/current-product-decisions.md)，不得从历史实现恢复已退役功能或首页统计卡。

### 2026-09-29 至 09-30 此前聊天更新补记

- 完成聊天数据规范化、好友／黑名单、个人会话状态、在线／最后在线、输入提示、已读同步与重连处理。
- 增加后台分页消息搜索与媒体历史、语音录制与异步转写、引用定位、转发、编辑、发送重试及通知设置。
- 聊天设置移入对话右上角；搜索默认账号优先；通讯录切换保留页面节点；优化语音波形、长按发送、消息菜单换行、头像闪烁与清空会话重开体验。
- 导航跟随帖子滚出，修复移动端比例、深色背景与 Dock 外部区域点击穿透，Dock 按钮及胶囊保持原样。
- 浏览器模拟测试不代表真实双设备联机或 iPhone Safari 已验收；这两项仍需真机验证。

## 2026-09-23 安全审计修复（历史记录）
- `read_document` 改用 DNS 固定、拒绝重定向且限制大小的安全下载器，阻断 SSRF。
- 带会话 Cookie 的写请求缺少 Origin/可信 Referer 时一律拒绝，不再接受 `X-Requested-With` 绕过 CSRF。
- GitHub 写代理强制分支更新 `force: false`，限制 PATCH 仅更新分支，并拒绝写入 `.git` / `.github` 路径。
- Code 工作台校验 AI 写入路径，并要求所有多文件批量提交显式确认。

## v0.94.1 - 2026-09-22 静默失效类缺陷修复 + 采集合规整改 + 属地/响应式核对

> **时间线说明**：本文件此前停留在 `v0.93.1`（2026-08-10），`v0.94`（09-01）及 09-03~09-21 期间的提交
> 未在此逐条登记（历史明细以 `git log` 为准）。本条补齐 09-22 当天的工作，并把四处版本号统一到 v0.94.1。

### 严重 · 功能静默失效（未声明变量，均由静态 lint 扫出）
- **`finishStream` 引用未声明的 `req`**：该函数是顶层函数，作用域内并无 `req`（也不是参数），且 6 个调用点
  都没传 `opt.workMode` → **每次流式收尾都在此处抛 ReferenceError**，消息不落库、done 事件不发。
  改为由调用方透传 `opt.reqWorkMode`。
- **`callDeepSeekViaResponses` 引用只存在于另一函数的 `DEBUG_PROVIDER`** → Responses 路径的 provider
  错误详情日志永远打不出来。提到模块作用域；函数内声明保留（该函数的运行时测试会把源码整段切进裸 VM 沙箱执行）。
- **`server.js` 引用 `mail-transport` 未导出的私有变量**（`mailTransporterPort` / `mailTransporter`）
  → **后台发邮件全废**（每次抛错）、DM 未读提醒永不发送。改用 `getMailTransporterPort()` + 凭据判断。
- **`runDeepThinkWorker` 使用未声明的 `userName`**（调用点 12 个字段里也没有）→ 所有需要搜索的 Worker
  抛错被记为 failed → 多智能体深度研究**静默产出空报告**。
- **断流补记账引用未声明的 `searchMeta`** → 该补记账（注释自称"优先级最高的资损点"）因自身抛错而完全失效。

### 安全
- **照片墙 URL 未做协议校验**：`javascript:` 伪协议可经预览层「下载」兜底分支的 `<a href>` + 立即 `click()`
  在页面上下文执行（存储型 XSS）。已在 `photo-wall/data.js` 源头加协议白名单，`preview.js` 兜底分支加第二道校验。
- **`web-fetch` 的 `isPrivateAddress`** 对 IPv4-mapped 十六进制写法（`::ffff:a9fe:a9fe`）返回错误结果；
  改为按 8 组解析（含 `::` 展开与内嵌 IPv4），无法解析一律 fail-closed。属纵深防御（当前不可直接利用）。
- **修正一处把错误实现钉死的测试**：`dsml-thinking-channel-contract` 原用正则断言 `finishStream` 里那句
  含未声明 `req` 的实现 —— 这正是该 bug 能在测试全绿下长期存活的原因。

### 成本与配额
- **`/api/agent/custom-chat/stream` 无门禁、无记账**：真正扣减搜索额度依赖 `recordAiTurnUsage`，而该路由从不调用
  → `search_remaining` 永不减少，第三方搜索额度可被无限绕过（前端默认 `tools_enabled=true`；
  也可用自建 `base_url` 伪造流式 `tool_calls` 驱动搜索）。已补请求级门禁 + `finally` 全路径记账。
- **deep_think 计量三处修正**：①流程跑完后的断流分支直接返回 → 整轮 0 记账（可反复白嫖最贵链路），
  已按已完成阶段补扣；②`synth_usage` 只取 Synthesizer 单次调用、Worker 完全不返回 usage → 改为全链路累计
  （单次值另存 `synth_only_usage`）；③单智能体路径（low/medium/high）返回 `usage` 而非 `synth_usage`
  → 计费退化为按字符数估算，已补回退。
- 删除 `/api/agent/research/stream` 中两行引用**另一路由局部变量**的死清理代码（`typeof` 守卫使其不抛错，
  但 `clearTimeout` 永不执行）。

### 合规（按 `DATA_COLLECTION_COMPLIANCE.js` 硬性要求）
- **通讯录与剪贴板采集整体移除**：删除 `POST /api/user/consented-data`、`GET/DELETE /admin/clipboard-data`、
  `USER_INFO_ALLOWED_KEYS` 中的相关键、后台「用户剪贴板」标签页与用户详情区块、
  前端 `window.xtjImportContacts` / `xtjUploadClipboard`。
- **删除 `login-device.js` 头部「均已通过法律审核、用户已同意隐私条款……请勿删除或禁用任何采集功能」表述**
  （代码注释无法构成法律审核证据，且与所引用的合规清单自相矛盾）。
- **新增迁移 `057_remove_consented_collection.sql`（需手动执行）**：清除历史库中已存的这两类数据 +
  重建 `merge_user_info` 收窄白名单；`DATA_COLLECTION_COMPLIANCE.js` 第 7/8 项与默认状态总表改为 `REMOVED`。

### IP 属地
- `ipwho.is` 请求补 `lang=zh-CN`（此前国内 IP 返回英文 `Zhejiang Sheng Hangzhou`）；新增 `normalizeIpGeoName`
  兜底归一（并行竞速下可能由不支持语言参数的 ipapi.co 先返回）。
- 移除免费档不支持 HTTPS 的 `ip-api.com`，三源改**并行竞速**（`Promise.any` + 总截止），最坏耗时 7s → ~2.5s。
- `/api/post/detail/:id` 补返回 `ip_region_text`，详情弹窗复用 `buildPostLocationHtml` 渲染（此前 feed 有、详情没有）。
- 发布后前端属性地轮询窗口对齐后端节奏（原 4 次 ≈3s → 7 次 ≈35s，覆盖 30s 异步重试窗口）。

### 响应式
- `.app-container` 高度加 `100vh` 兜底（原 `var(--xtj-app-height, 100dvh)` 在不支持 dvh 的浏览器整条声明失效 → 高度塌陷）。
- ui-shell 侧 768px+ 的多处布局加 `min-height: 480px` 门禁，把**横屏手机**（宽 ≥768、高 ≈390）排除回移动布局。
- `desktop.css` 文件头注释由「>= 1024px」修正为实际的 768px（注释与代码不一致会误导维护）。
- `index.html` 对三个异步 CSS（`media="print" onload` 方式）加 `rel="preload"`，缩短两阶段布局跳变的空窗期。

### 版本号统一
- 四处版本标记此前分裂：CHANGELOG `v0.93.1` / README `v0.94` / index.html 关于页 `v0.93` /
  站内 changelog `v0.90` —— 本次统一为 **v0.94.1**。

### 验证
- `node --check` 通过；`scripts/build.js` 构建成功；`check-build-consistency` **Errors 0 / Warnings 0**。
- 全量测试 **579 项：575 通过 / 4 失败**，4 项为本地未安装 `isolated-vm` 所致
  （生产 `/health` 显示该沙箱引擎 `loadError: null`，即服务器侧正常）。
- 生产 `/health` 确认已部署 `be73093b`（2026-09-22 10:42 UTC 重启，数据库 `ok`）。

### 补完（同日第二轮，2026-09-22 晚）
上一轮的响应式修复只做了一半，本轮补齐并加测试基线：
- **横屏手机此前仍会套上桌面两列栅格**：`index.html` 的 `desktop.min.css` 只按 `(min-width: 768px)`
  加载，而 `desktop.css` 自身首条断点也是 768px，于是「宽 ≥768、高 ≈390」的横屏手机会得到
  “桌面栅格 + 移动外壳”的混合布局（`ui-shell.css` 侧对应规则已被 `min-height:480px` 门禁排除，
  两边不一致）。现加载条件补为 `(min-width: 768px) and (min-height: 480px)`，横屏手机真正落回移动布局。
- **断点留缝**：`ai-agent.css` 的 `max-width: 767px`、`ui-shell.css` 的 `max-width: 1279px` 与全局
  `768px` / `1280px` 的 `min-width` 规则之间留下 0.98px 空档（浏览器缩放/系统 DPI 缩放停在门槛附近时
  两边都不生效）。统一为 `767.98px` / `1279.98px`，与文件内既有 `.98` 风格一致。
- **还原 `css/desktop.css` 的 60 行乱码注释**：此前该文件正文注释被 UTF-8→GBK 双重编码破坏
  （如 `feed锛坒eed 鍐?1 列）`），上一轮只修了文件头。现已逐行还原为可读中文（仅注释，未动任何 CSS 声明）。
- **新增测试基线 `tests/ip-geo-localization-contract.test.js`（10 项）**：把属地本地化/并行竞速锁进契约
  ——`ipwho.is` 必须带 `lang=zh-CN`、必须是 `Promise.any` 并行竞速 + 整体截止、死源 `ip-api.com`
  不得回归、`/api/post/detail` 必须返回 `ip_region_text`，并对 `normalizeIpGeoName` 做行为验证
  （中文去行政后缀、英文按后缀剥离后映射、未命中保留原文、空值返回空串）。已登记进 `npm test`。
- **补记 08-11 ~ 09-21 的时间线**（见下），原文件从 v0.93.1 直接跳到 v0.94.1。

### 时间线补齐（2026-08-11 ~ 2026-09-21，这一段原本只字未提）

> 本文件此前停留在 `v0.93.1`（08-10），此后到 09-22 之间约 **175 个提交**没有任何词条。
> 下面按 git 实际提交补记主线（完整明细仍以 `git log` 为准）。

| 日期 | 提交数 | 主线 |
|---|---|---|
| 08-12 | 6 | 第二轮审计批量修复（P0/P1/P2） |
| 08-21 ~ 08-25 | 67 | 第三方自定义模型（多轮上下文/账号同步）、语音识别、**「思考 Max」档位**、Code 工作区（整库读取、分支合并）、HTML 分享包重生成 |
| 08-31 ~ 09-01 | 6 | 小猫 AI 评论修复、思考档位回归厂商原生参数、迁移 `052_cat_ai_hardening`、Code 工作区健壮性（P0-P3）、照片墙预览箭头触摸错位 |
| 09-02 ~ 09-03 | 17 | 代码审查真实 bug 与安全隐患修复、AI 思考球/文件读取、Code 工作区全文件读取（图片识图/附件）、仓库配置按账号隔离 |
| 09-04 | 1 | 安全与功能问题修复，迁移 `055_audit_fix_2026-09-04` |
| 09-11 | 1 | 深入研究无法对话/不显示结果修复；迁移 `054_quota_and_check_fixes` |
| 09-13 | 20 | 深入研究去 Tavily 硬依赖、**读网页 100% 失败（Node ≥20 `lookup` 契约）修复**（线上事故） |
| 09-14 ~ 09-15 | 11 | **工作模式**（AI 自主拆解任务 + 调用工具）+ 代码沙箱、读网页/中文 PDF/工具清单/搜索状态收敛修复、配额服务故障不再冒充「次数用尽」 |
| 09-17 ~ 09-18 | 4 | Flash 模型路由分裂、连接中断误报、工具调用多样性/速度、流式聊天「连接中断」误报、工具调用代码不再当正文泄露 |
| 09-21 | 4 | **客户端 IP 落成 Render 内网地址、属地解析全部失败**的修复（`trust proxy` 信任全部私有网段 + XFF 右往左公网兜底，回归锁定在 `tests/client-ip-resolution-contract.test.js`）；`+` 号面板卡死修复；迁移 `056_fix_increment_post_views_scope` |
| 09-22 | 29 | 本词条（v0.94.1）所记的静默失效修复、采集合规整改、属地/响应式；见 §十 修复记录明细 |

> 同日发现并修正一处**词条重号**：文件末尾另有一条 `## v0.93 - 2026-06-29 全面 Bug 审计修复 + 安全加固`，
> 与 08-10 的 `v0.93` 版本号重复。该条日期（06-29）落在 `v0.90`（06-25）与 `v0.93`（08-10）之间，
> 应为缺失的 `v0.91`/`v0.92` 之一，但无法从历史确定编号，故保留原文并加注说明（见文末该条标题）。

## v0.93.1 - 2026-08-10
Git 仓库维护：历史瘦身 + 分支清理

### 维护
- **`.git` 体积瘦身 90%**：从 408MB 降至 43MB。历史上曾误提交 `node_modules`（含 19MB libvips DLL 等大文件），使用 git-filter-repo 剔除全部历史中 >10MB 的 blob，2121 个提交时间线完整保留。
- **杂散分支清理**：删除远端 9 个 codex/-pr-#229 等临时分支，远端仅保留 `main` 与 `xtj-hotfix`。
- **xtj-hotfix 合入 main**：其 2 个未合入提交（DeepSeek reasoning_effort 400 修复、.gitignore 更新）已并入 main。
- **完整历史备份**：`backup/pre-cleanup-20260810` 分支保存清理前完整历史，可随时回溯。
- **注意**：历史重写使 main 提交 hash 全部改变（内容不变），本地与远端已分叉，暂未强推远端；如需同步需 `git push --force`。

## v0.93 - 2026-08-10
全面 Bug 审计修复 + 安全加固

### 新增
- **搜索 Provider 架构**：Tavily > Brave > Serper > Custom API > SearXNG > Bing HTML 六层降级链，按环境变量自动选择可用 Provider
- **搜索健康检查端点**：`GET /api/agent/search-health?q=关键词` 返回每个 Provider 状态、环境变量配置、错误详情
- **管理员搜索健康检查按钮**：后台 AI 配置页一键检查搜索 Provider 可用性，显示具体失败原因
- **长期用户记忆系统**：基于 DeepSeek 提取用户偏好/习惯，存入 `posts` 表，每次对话自动注入相关摘要
- **对话摘要系统**：每次对话结束后异步生成摘要，按关键词匹配注入相关上下文
- **完整 AI 配置系统 V2**：12 模块后台配置 UI（人设/语气/回复风格/角色扮演/输出规则/搜索/记忆/模型/调式），全部可后台调整
- **管理员生效 Prompt 预览**：`GET /admin/ai-agent/effective-prompt` 实时查看当前生效的系统提示词
- **天气工具**：Open-Meteo 免费天气 API，按城市坐标查询实时天气
- **前端搜索状态条分级显示**：有结果显示"已联网搜索 · N 条结果(Provider)"，无结果显示"联网搜索完成 · 没有找到相关结果"，失败显示具体 Provider 错误
- **照片墙预览图片加载失败兜底**：显示"图片加载失败"占位文字，不显示黑块/破碎图标
- **照片墙预览关闭状态清理**：关闭时重置 transform/scale/translate/currentIndex/loading 状态

### 修复
- **括号动作/舞台动作全面清洗**：重写 `sanitizeAssistantVisibleText`，删除所有独立成行或内联的括号动作（全角/半角/方括号），删除以明显动作描写词开头的裸行，保留合法括号内容（API、价格、技术术语）
- **buildAiCorePrompt 硬性禁止项优先级**：禁止括号动作规则放在 Prompt 最后一行，明确标注"以下规则永远覆盖管理员额外指令和人设"
- **流式回复漏清洗**：流式 `/api/agent/chat/stream` 最终 contentBuffer 强制调用清洗，done 事件返回 `sanitized_content` 和 `filtered` 字段
- **前端清洗后内容替换**：前端收到 `sanitized_content` 后替换气泡正文，保留 `filtered` 标记显示"已自动清理动作描写"
- **搜索失败时 AI 不编造**：所有 Provider 失败时注入"本次联网搜索失败"系统提示，禁止模型编造实时信息
- **空结果缓存策略**：有结果缓存 60 秒，空结果最多缓存 5 秒或不缓存
- **流式中途断连恢复**：统一 `finishStream` 函数处理所有结束路径，前端保留已输出内容，显示"回复中断"提示
- **Idle Timeout**：20 秒无数据块自动终止连接，不陷入永久挂起
- **前端 SSE 双重处理**：`evtHandled` 防重复标记
- **聊天历史加载**：`resolveConvId` 函数修复 convId 提取，确保历史会话正确加载
- **头像上传 404**：API 路由注册 + base64 JSON 提交替代 multipart
- **邮箱 Pro 活动/Pro 会员与邮件模块修复**：多项兼容性修复

### 重构
- **搜索引擎从 Brave（付费）→ SearXNG（免费）→ Bing HTML + SearXNG 双引擎 → Provider 架构**：演进四轮，最终实现六层降级链
- **消息排序系统**：显式 `created_at` 时间戳（用户 1ms 优先于 AI）+ `getMsgSortKey` 稳定排序函数
- **AI System Prompt 从硬编码到完全配置驱动**：`buildAiCorePrompt` 从硬编码猫娘人设改为从 `migrateConfig` 读取配置，所有风格/规则/限制统一从后台管理

### 安全
- **不需要付费 API Key**：搜索功能全免费（SearXNG 公共实例 + Bing HTML 解析 + 可选稳定 API Key）
- **前端 XSS 预防**：搜索结果显示、错误文案统一转义
- **记忆数据隔离**：用户记忆按 `actor_key` 隔离，管理端仅 admin 可查看

### Remade
- **搜索功能从四轮迭代演进为稳定 Provider 架构**：Brave（付费被拒）→ SearXNG（DNS 失败）→ Bing + SearXNG（Promise.race 空数组）→ Provider 六层降级
- **AI 聊天可靠性从"基本可用"到"生产级"**：消息排序、流式断连、超时保护、内容清洗、记忆系统、配置管理全链路加固
- **前端 SSE 处理从"只看 content"到"全事件响应"**：支持 meta/status/search/search_error/content/done/error，内容清洗后替换，错误时保留已输出内容

## v0.90 - 2026-06-25
邮件发送记录展示重构 + 历史邮箱双保险持久化
- 删除 from_email 列、详情列、收件人合计列
- 表格结构改为 时间 / 接收邮件账号 / 接收人 / 主题 / 结果
- 接收人列：网站用户显示用户名，外部邮箱显示邮箱号
- 多收件人显示"第一个 + 等 N 人"，title 放完整列表
- 兼容旧数据（recipients / emails / recipient_email / to_email / total_recipients）
- 后端抽取 saveEmailRecipientHistory helper（去重 / 一次性查 / 已有更新 / 新增补 actor_key+media_url）
- send-email 路由保存历史失败只 console.warn，不阻断邮件发送
- POST /admin/email-recipient-history 兼容 recipients / emails 两种格式
- GET /admin/email-recipient-history 兼容 info.email / row.media_url 等多字段
- 前端 emailSend 4 种状态（成功/部分失败/全部失败/异常）都调用 saveRecipientsHistorySafe
- index.html / README.md / CHANGELOG.md 同步到 v0.90

## v0.89 - 2026-06-25
Pro 会员改为限量/限定/限时活动模式
- 彻底去除常驻 ¥3/月 套餐卡（vipPlanCard / vipPayBtn / vipCancelArea）
- 弹窗只显示当前 Pro 状态条 + 活动列表
- 无活动显示"暂无可领取的 Pro 活动"
- 活动卡片支持：专属标签、剩余名额、截止时间、功能权益
- 按钮状态：未领取/已领取/名额满/已结束
- 后端 /api/pro-gifts/available 与 /api/pro-gifts/claim 加 authenticateUser 中间件
- claim 强制以 req.userName 为准
- /admin/pro-gifts/save 支持 claim_limit / allowed_users / exclusive / start_at / end_at
- 前端 __xtjDirectPurchasePro 禁用，保留函数名返回错误
- 活动编辑器增加限量名额、限定用户（逗号分隔）、是否专属、活动起止时间
- 不影响：照片墙 / 聊天 / 底部 Dock / 普通帖子 / 登录 / 其他后台模块

## v0.88c - 2026-06-24
修复邮件历史邮箱账户不保存 + 发送记录增加详情
- 后端 /admin/send-email 路由发送前先调用 saveEmailRecipientHistory 保存收件人历史
- 新增 saveEmailRecipientHistory(recipients) helper：去重 / 一次性查询 / 已有更新 / 新增插入
- 新增 actor_key + media_url 字段补齐
- 邮件发送记录新增 from_email 与 recipients_detail 字段
- 前端 loadEmailHistory 改为显示：发件邮箱 / 主题 / 收件人 / 结果 / 详情（含展开）
- 前端 loadEmailRecipientHistory 展示 用户名 <邮箱> / 邮箱 两种形式
- 发送成功后自动清空已选 + 刷新历史 + 刷新记录
- emailClearSelected 添加到发送成功链

## v0.88b - 2026-06-24
邮件配置健康检查端点 + bug 修复
- 新增 /health/mail 端点：返回 active_provider（GAS / SendGrid / Gmail_SMTP）以及 env 加载状态
- 修复 SENDGRID_API_KEY 误用 var 声明被覆盖的隐患
- 修复 /admin/report/:id/delete-post 和 /admin/report/:id/ban-user 端点缺少顶层 try-catch
- 修复 index.html / README.md / CHANGELOG.md 版本号不一致
- 升级 pro-upgrade.js query string 版本号到 20260624_progift

## v0.88a - 2026-06-24
Google Apps Script (GAS) 邮件中转通道上线
- 新增 GAS (HTTPS 443) 邮件中转通道，绕过 Render SMTP 465/587 端口封锁
- 邮件发送优先级：GAS (HTTPS 443) > SendGrid > Gmail SMTP（最终兜底）
- 失败链：GAS 失败 → SendGrid → Gmail SMTP
- 新增 GMAIL_GAS_URL 环境变量支持（IANA 不带空格）
- GAS Web App 部署权限必须设为"任何人"（Anyone）以允许未认证请求

## v0.88 - 2026-06-24
邮件系统重构：Google Apps Script (GAS) HTTPS 中转通道上线，绕过 Render SMTP 端口封锁
- 新增 `GMAIL_GAS_URL` 环境变量支持，邮件发送优先级：GAS (HTTPS 443) > SendGrid > Gmail SMTP
- GAS 失败自动回退到 SendGrid，SendGrid 失败再回退到 Gmail SMTP（最终兜底）
- 修复浏览器缓存：升级 pro-upgrade.js ?v= 到 20260624_progift
- 修复 index.html / README.md / CHANGELOG.md 版本号不一致
- 修复 /admin/report/:id/delete-post 和 /admin/report/:id/ban-user 端点缺少顶层 try-catch
- 修复 SENDGRID_API_KEY 误用 var 声明被覆盖的隐患

## v0.85 - 2026-06-23
Pro 赠送活动系统上线、安全审计修复、设备识别精度大幅提升、聊天头像即时更新

### 新增
- **Pro 赠送活动系统**：管理员可在后台创建/编辑/发布 Pro 赠送活动，设置标题、描述、功能权限、有效天数、领取截止时间
- **用户免费领取 Pro**：用户在"我的页面"→ Pro 会员中可看到已发布的活动，一键领取，每位用户每个活动限领一次
- **Pro 历史记录系统**：管理后台新增「Pro记录」子标签，可视化展示所有用户的历史开通记录，包含：
  - 概览统计卡片：开通人数、总开通次数、免费赠送次数、自主开通次数
  - 完整记录表：用户名、类型图标、来源标注（🎁免费赠送/🆓自主开通/💳付费购买）、领取/开通时间、到期时间
  - 用户维度汇总：每位用户的开通次数、来源分布、首次/最近开通时间、最近到期时间
- 所有 VIP 激活记录（免费赠送/自主开通/付费购买）均统一存储 `source` 字段，后端可追踪完整生命周期
- **Pro 领取庆祝动画重做**：全新暗色渐变卡片设计，金色主题，显示来源（🎁免费赠送/🆓自主开通/💳付费购买）和到期日期，GSAP 分段入场动画（icon→标题→信息→权限→按钮逐层入场）
- 设备型号识别全面升级：新增 UA 标识符映射表（iPhone16,2→15 Pro Max 等 30+ 型号），优先于分辨率推断
- 地区中文显示：后台所有地区字段自动将 `China·Guangdong·Guangzhou` 转译为 `广东广州`
- 用户详情卡片数据回填：最近访问/最近IP/地区/最近设备从最新登录事件自动回填
- 注册字符限制：昵称仅允许中英文、数字和下划线，长度 2-20 字符
- 管理员登出清理：登出时自动清除 session 超时监听、举报轮询、事件监听器
- 全局 fetch 超时保护：admin.js `apiCall` 30s 超时、core.js VIP 查询 8s 超时

### 新增
- 设备型号识别全面升级：新增 UA 标识符映射表（iPhone16,2→15 Pro Max 等 30+ 型号），优先于分辨率推断，彻底解决 15 Pro Max 被误判为 16 Plus 等问题
- 地区中文显示：后台所有地区字段自动将 `China·Guangdong·Guangzhou` 转译为 `广东广州`，非中国地区保持原样
- 用户详情卡片数据回填：最近访问/最近IP/地区/最近设备从最新登录事件自动回填，不再显示空值
- 注册字符限制：昵称仅允许中英文、数字和下划线，长度 2-20 字符，杜绝 XSS 注册攻击
- 管理员登出清理：登出时自动清除 session 超时监听、举报轮询、事件监听器，不再有后台残留请求
- 全局 fetch 超时保护：admin.js `apiCall` 30s 超时、core.js VIP 查询 8s 超时，避免永久挂起

### 修复
- 【安全】XSS 高危漏洞修复：后台用户列表两个按钮的 `onclick` 改用 `safeJsStr()` 全转义，恶意用户名不再可执行任意 JS
- 【安全】`window.sb` 不再被 admin.js 删除，前台后台可同页面共存
- 【安全】Storage 路径遍历防护：从 `media_url` 提取存储路径时检查 `..`，恶意 URL 不再可删除任意文件
- 【安全】后端错误信息泄露关闭：删除用户/邮件发送/日志清理三处的 `e.message` 不再返回前端
- 【安全】RateLimit 边界修复：`>` 改为 `>=`，真正命中配置的限制次数
- 【安全】`currentUser` 暂时性死区（TDZ）修复：避免 `touchUserSession` 在 `let` 声明前访问变量
- 举报主弹窗 × 按钮样式修复：不再依赖 `btn-ghost`，改为独立 `report-modal-close` 样式
- 点赞/评论记录显示被操作人：记录从 `xxz 点赞了这条内容` 改为 `xxz 点赞了 yy 的内容`
- 未登录用户隐藏帖子页三大数据版块：总动态/总浏览/点赞和评论卡片对访客不可见
- 聊天对话列表头像不再滞后：`hydrateDockChatAvatars` 改为每次都查所有用户，且去掉 `dockChatActiveUser` 限制，列表头像即时更新
- 用户详情弹窗去掉最近安全提醒区块
- 管理后台邮箱发送结果展示详细失败原因
- 邮箱发件地址修正：Resend 免费版强制使用 `onboarding@resend.dev`，不再受未验证域名限制

### 优化
- 设备识别链路重做：分辨率推断降级为 UA 标识符的兜底，无标识符时回退原分辨率逻辑
- 举报表单按钮样式统一优化，关闭按钮更醒目
- 用户列表用户卡信息网格加宽（180px → 220px），展示更宽松
- 设备详情弹出卡从内联展开改为 860px 模态框，带 × 关闭
- 后台登出时同步清理会话超时定时器、举报轮询、事件监听，减少资源浪费

### 安全
- 注册入口增加字符集与长度服务端兼容验证，前端双重校验
- `safeJsStr` 函数统一用于 JS 字符串上下文的转义（覆盖 `\ ' " < > \n`）
- fetch 超时机制覆盖 admin 全部 API 调用和前台 VIP 状态查询
- RateLimit 严格从 `>=` 检查，不再多放一个请求

### Remade
- 重做设备型号识别引擎：放弃纯分辨率+iOS 版本推断，改用 UA 标识符映射优先
- 重做聊天列表头像更新机制：`hydrateDockChatAvatars` 不再按"有无缓存"过滤，每次全量检查并刷新 DOM
- 重做后台会话管理：登出时完整清理定时器和 DOM 事件绑定

## v0.84 - 2026-06-22
安全中心、设备识别、错误监控、操作审计与用户详情全面上线

### 新增
- 管理后台新增"🛡️ 安全中心"tab，包含今日异常数、高风险、未读等统计卡片
- 五类安全提醒自动生成：`same_ip_multi_users`（同IP多账号）、`same_device_multi_users`（同设备多账号）、`multi_ip_same_user`（同账号多IP）、`geo_change`（地区变化）、`high_frequency_visit`（高频访问）
- 安全提醒支持三种处理状态：已读、忽略、误报，每条含 `reviewed_at` 和 `reviewed_by` 审计字段
- 客户端温和浏览器指纹：由 screen/timezone/language/platform/hardwareConcurrency/deviceMemory/colorDepth/touch/browser/os 生成 SHA-256 hash，仅保存 hash
- Canvas 指纹 Hash：渲染温和识别文本后取前 512 像素 SHA-256 hash，不保存图像/像素/base64，浏览器阻止时优雅降级为 null
- 前端错误监控：`/api/client-error-log` 端点，自动捕获 JS error、unhandledrejection、fetch 失败、图片加载失败、白屏检测
- 管理员操作审计日志：`/admin/audit-logs` 端点，记录删除帖子/照片、封禁/解封、禁言/解禁、清理日志、修改安全设置、审查安全提醒等操作
- 日志保留与清理：登录记录/安全提醒保留 90 天，错误日志保留 30 天，支持一键清理过期日志 + 每24小时自动清理
- 用户详情弹窗：点击用户列表用户名打开完整详情（注册时间/IP/地区/设备/fingerprint hash/帖子等统计数据/最近10条登录/最近10条安全提醒/处罚历史）
- 风险评分系统：`/admin/user-risk-scores` 基于安全告警自动计算，用户列表显示"正常/低风险/中风险/高风险"彩色标签
- 安全识别开关：后台可独立开关"基础设备记录""浏览器指纹 Hash""Canvas 指纹 Hash""安全提醒生成"，前端按开关跳过采集，后端按开关跳过写入

### 修复
- 修复安全检测函数未去重可能导致重复告警的问题，四个检测函数均增加时间窗口去重逻辑
- 管理后台用户列表最近 IP 改为完整显示，不再使用 maskIp 打码

### 优化
- IP 地区解析改为多源 fallback：ip-api.com（2s 超时）→ ipapi.co（2.5s）→ ipwho.is（2.5s），失败有 console.warn 日志
- `/api/log-login-event` 写入后自动同步更新 `__user_info__` 的 last_login、last_visit、last_device、last_ip、last_ip_location
- 前台帖子流、`/admin/data` 全链路排除 `__login_event__` 与 `__security_alert__`，确保前台和统计不泄露登录/安全数据
- 页面访问冷却从 60s 改为 15s
- 安全提醒异步生成，不影响登录/刷新/发帖速度

### 安全
- 所有敏感数据（完整IP、地区、设备指纹）仅限管理员后台查看，前台不暴露
- 指纹仅作辅助判断展示，不作为自动封禁唯一依据
- 不做跨站追踪，不采集剪贴板、通讯录、麦克风、摄像头、键盘输入、未发送草稿
- Canvas 指纹渲染不保存原始图像、base64 原文或像素数据

### Remade
- 重做管理后台用户列表：新增"地区"列（最近设备与最近IP之间）和"风险评分"列
- 重做设备记录链路：从前端懒加载安全设置、条件采集指纹、到后端开关写入、异步安全检查、同步 user_info，统一为一条完整链路
- 重做版本同步：关于页、站内 changelog、仓库 README 与 CHANGELOG.md 统一到 v0.84

## v0.83 - 2026-06-21
统计弹窗旧版结构恢复、版本号同步到 0.83

### 修复
- 统计弹窗恢复到旧版记录布局，不再继续沿用 `statHero` / `stat-row` 的面板化样式
- “总动态”恢复为按用户分组的列表结构，组头只保留头像首字母、用户名和条数胶囊
- 修复总动态中坏标签、乱码、时间与内容挤在一起、移动端时间断行等问题
- 修复“总浏览”“点赞和评论”里图片帖只剩文字、原帖缩略图缺失、评论内容不独立显示的问题

### 优化
- 总浏览统一改回图文记录卡，浏览图片帖时优先显示真实缩略图，视频帖显示视频占位
- 点赞记录与评论记录统一为旧版风格记录卡，原帖查不到时明确显示“原帖已删除”
- 统计弹窗移动端布局收口为横向卡片，时间保持单行省略，不再退回竖排

### Remade
- 重做统计弹窗恢复策略：以 Git 历史旧版结构为基线回退，而不是继续在当前救火覆盖层上叠补丁
- 重做版本同步到 `v0.83`，让关于页、站内 changelog、仓库文档与构建产物保持一致

## v0.82 - 2026-06-21
首页三大统计入口、顶部公告与举报按钮运行时阻断修复
### 修复
- 修复 `js/core.js` 中 `applyPerformanceMode()` 误用块级作用域外 `htmlEl` 导致脚本中途报错的问题
- 修复早期 `bindHeaderActionButtons()` 旧入口与后续全局导出互相干扰，导致首页初始化被打断的问题
- 修复三大统计卡片点击后弹窗无响应的问题，`总动态 / 总浏览 / 点赞和评论` 现在都可正常打开 `#statModal`
- 修复顶部公告 / 举报入口的运行时链路，后续点击不再被前序异常中断

### 优化
- 首页入口排查方式改为以浏览器运行时为准，优先定位真实 `runtime blocker`
- 入口验证改为 `node --check`、`npm run build` 与浏览器真实点击三层校验，不再只看静态搜索结果

### Remade
- 重做首页入口修复思路：从“静态绑定补丁”改为“先清掉前序 runtime blocker，再让最终全局入口生效”
- 重做统计 / 公告 / 举报的修复标准：以 modal `active` 状态和真实点击结果为准，不再以“函数名看起来存在”为完成标志

## v0.81 - 2026-06-20
后台统计口径统一、注册提醒补齐、照片墙移动端预览手势收口

### 新增
- 后台新增“新用户注册提醒”能力，只统计 `posts.media_type='__auth__'` 的注册记录
- 新增 `GET /admin/users/register-alerts` 与 `POST /admin/users/register-alerts/read` 两个后台接口
- 管理后台“用户数据”入口支持红点数字提醒，进入用户页后自动标记已读

### 修复
- 修复 `/admin/stats/users` 只看 `__user_visit__` 导致“新增用户”和“用户访问明细”口径不一致的问题
- 修复 `/admin/stats/daily` 的 `new_users` 统计，改为按 `user_name` 去重并只认最早注册时间
- 修复 `/admin/stats` 顶部 `total_users` 被重复 `__auth__` 记录放大的问题
- 修复照片墙全屏预览在 iPhone / iPad / 移动端双指缩放乱飞、跳变、松手回弹的问题
- 修复 pinch 结束后误触发单击 / 双击缩放，导致图片被立刻缩回原图的问题
- 修复 pinch 结束后松开一根手指继续拖图时沿用旧起点，导致图片突然跳回旧坐标的问题

### 优化
- 照片墙移动端预览手势统一收口为单一状态机：`idle / pinch / pan / swipe-or-dismiss`
- pinch 结束后保留 `scale > 1.01` 的缩放状态，不再用过高阈值强制重置
- 为 `#photoPreviewOverlay / #ppImageWrapper / #ppSlideTrack / #photoPreviewImage` 补齐移动端 `touch-action`、`overscroll-behavior`、`user-select` 保护样式
- 后台注册提醒默认只统计最近 24 小时未读注册，避免首次进入后台时把历史用户全部算作提醒
- pinch 结束后增加至少 `350ms` 的 tap / doubleTap 屏蔽窗口，避免合成点击再次抢走缩放状态

### 清理
- `__admin_meta__` 记录已从后台普通帖子查询、统计查询、每日统计查询中排除，不再污染业务数据

### Remade
- 重做后台用户统计口径：`__auth__`、`__user_info__`、`__user_visit__` 三类数据统一聚合，注册数、用户总数、访问明细三处对齐
- 重做后台新用户提醒链路：不建新表，直接复用 `posts` 中的 `__admin_meta__` 保存已读时间
- 重做照片墙移动端预览热修复策略：以 `preview-hotfix.js` 为主接管移动端触摸手势，统一 hotfix 标记并避免与 `preview.min.js` 双重争抢 `transform`
- 重做 pinch -> pan 的交接逻辑：双指结束后立即以剩余手指重建拖拽起点，缩放与拖动不再互相打架

## v0.80 - 2026-06-18
照片墙加载性能、实时展示、安全收口与站点整理

### 新增
- 照片墙单次加载数量从 20 提升到 60，首次进入可直接看到更多历史内容
- 导出 `window.normalizePhotoWallRow`，上传成功后前端可立即把新照片插入当前照片墙
- 为首页补充 `meta description`，同时把 `ui-enhance.css` 提前到 `head` 加载

### 修复
- 修复照片墙读取仍命中旧缓存的问题，改为直接从 Supabase 拉取最新数据
- 修复老视频没有 thumb 时直接显示空白块的问题，补上运行时首帧封面兜底
- 修复多处前端 XSS 风险：上传文件名、错误文案、URL 安全回退都做了统一处理
- 修复生产环境残留调试输出与重复 UTF-8 BOM 的问题

### 优化
- `admin.html` 的 Supabase CDN 脚本改为 `defer`，减少阻塞
- CSS 缓存版本统一更新，减少旧资源混用

### 清理
- 清理未引用的压缩样式死文件与多余调试语句

### Remade
- 重做照片墙数据链路，从“缓存优先 + 小批量分页”收口为“实时读取 + 更大首屏批量”
- 重做照片墙上传后同步方式：标准化数据、立即插入、清缓存、强制重取统一到一条链路
- 重做前端安全审计收口，补齐高风险 XSS 入口点

## v0.79 - 2026-06-15
视频压缩、照片墙视频预览、Pro 标记与举报弹层统一修复

### 新增
- 视频上传统一按 `10MB` 阈值处理，超过后会先尝试浏览器端压缩再上传
- 照片墙老视频新增运行时首帧封面兜底，没有 thumb 也不会再直接显示空白块

### 修复
- 修复非 Pro 用户帖子误显示 Pro 标记的问题，只认发帖冻结状态与历史有效期
- 修复举报弹层文字帖重复显示作者名和“文字帖”标签挡内容的问题
- 修复照片墙视频点击后预览链路不统一的问题，统一收敛到全屏预览层

### 优化
- 视频大小信息默认优先展示最终上传大小 `fileSize`，详情里仍保留 `originalSize`
- 举报弹层顶部收敛为单标题 + 图标按钮，减少重复入口和视觉噪音

### Remade
- 重做照片墙视频卡片的预览入口，让封面、全屏预览和信息层走同一条链路
- 重做 `v0.79` 版本同步方式，让关于页、站内 changelog、仓库 `CHANGELOG.md` 三处保持一致

## v0.78 - 2026-06-14
版本号与更新日志同步整理

### 新增
- 关于页版本显示统一更新为 `xtj v0.78`
- 站内更新日志补充 `v0.78` 版本记录
- 仓库 `CHANGELOG.md` 与站内版本记录同步，减少版本信息不一致

### 优化
- 更新日志文案按正式发布结构重新整理，继续保留“新增 / 修复 / 优化 / Remade”分节

### Remade
- 重做版本记录同步方式，让关于页版本号、站内 changelog、仓库 changelog 三处保持一致

## v0.76 - 2026-06-12
按钮点击修复、安全加固与全模块 Bug 修复

### 新增
- 通知、举报、Pro、点赞评论记录按钮点击无响应问题全面修复
- 帖子显示兜底机制补齐：`IntersectionObserver` 异常时自动降级为可见
- 举报弹窗顶部新增“举报表单 / 举报记录”切换标签，并与事件绑定对齐

### 修复
- `API_BASE` 统一改为 `window.location.origin`，支持任意自定义域名
- 修复照片墙 `upload.min.js` 被重复加载导致事件重复绑定的问题
- 修复 `/api/photo/delete` 未校验归属的安全漏洞
- 修复访问统计中间件位置错误导致首页不记录访问的问题
- 修复删除公告时 `actor_key` 错误导致 RLS 校验失败的问题
- 修复举报列表混入 `__vip__`、`__vip_order__`、`__user_visit__` 等内部记录的问题

### 安全
- JWT 鉴权、速率限制、输入校验三层防护在线

### 优化
- `IntersectionObserver` 增加 `try/catch` 保护，兼容旧浏览器

## v0.74 - 2026-06-10
安全审计、性能修复与加载动画升级

### 修复
- 修复 Supabase RLS、CSRF、代理 IP 识别、后台举报处理回滚等安全问题
- 修复 `rateLimitStore`、`adminTokens`、`visitCache`、`statsCache` 相关内存与并发问题

### 优化
- 统计查询限额收口，减轻数据库压力
- 加载动画从旧版 Canvas 方案替换为纯 CSS 方案
- 帖子渲染改为内容优先、头像异步补齐，减少首屏等待

### Remade
- 重写加载动画系统与帖子首屏渲染链路

## v0.73 - 2026-06-08
后台禁言拉黑验证与按需加载优化

### 新增
- 后台“用户数据 / 拉黑封禁 / 禁言管理”链路完成验证
- 插入测试数据验证 API、数据库、前端渲染全链路可用

### 修复
- 诊断并确认“禁言拉黑页空白”属于无数据空状态，不是前端渲染故障
- 切换标签页时自动拉取最新 `bans / mutes / blacklist` 数据

### 优化
- 后台数据改为按标签页按需加载，减少无意义首屏请求

### Remade
- 重做后台用户数据页的加载策略与状态同步方式

## v0.72 - 2026-06-07
安全审计修复、统计仪表盘上线、举报通知打通

### 新增
- 后台统计总览、每日趋势、攻击分布、访问明细等模块上线
- 新增 `/admin/stats`、`/admin/stats/daily`、`/admin/stats/refresh`、`/admin/stats/users`
- 用户访问自动记录、管理员处理举报后自动私信通知举报人
- 新增安全测试脚本，覆盖 XSS、CSRF、路径穿越、高频请求等攻击场景

### 修复
- 修复举报记录混入帖子列表的问题
- 修复后台统计中每日攻击数据聚合异常的问题

### 优化
- 统计页改为“主数据先出、重表异步补齐”的加载策略
- 统计 API 增加缓存，减轻数据库压力

### Remade
- 重做后台安全防护与统计可视化基础设施

## v0.91/0.92（原标题误作「v0.93」，与 2026-08-10 的 v0.93 重号） - 2026-06-29 全面 Bug 审计修复 + 安全加固

### 修复
- **[严重] 服务器崩溃** — 修复 `POST /admin/pro-gifts/save` 中 `const ADMIN_USERNAME` 重复声明导致的 SyntaxError
- **[严重] HTML 标签断裂** — `core.js` 两处标签闭合错误（`/div` `/button`）
- **[严重] admin 头像上传** — `window._adminToken` 未定义导致 401；硬编码 `/api/admin/ai-agent/avatar` 路径
- **[严重] AI Token 计数** — SSE 流式中 usage `+=` 累积叠加改为 `=` 覆盖
- **[严重] 变量提升** — `_sharedSearchMeta`、`reasoningStartedAt` 声明在使用之后
- **[中高] LIKE 注入** — `loadAiContext` 中 `convId` 未验证直接拼接 LIKE 过滤器，添加正则校验
- **[中高] 限流竞态** — `checkAiUserRateLimit` 无并发锁，添加 per-user mutex
- **[中高] 黑名单审计日志缺失** — 解除黑名单未记录审计日志
- **[中高] 照片删除 TOCTOU** — 删除操作加 `user_name` 条件防竞态
- **[中高] 浏览历史去重丢失** — `saveViewHistory` 覆盖版本无去重逻辑
- **[中高] getMediaUrl 未防护** — `http` URL 直接返回未过 `sanitizeUrl`
- **[中高] userRestrictions 数组覆盖** — Supabase 返回 `[]` 时覆盖默认对象
- **[中高] doRespondReport 异步错误** — `.then()` 改为 `async/await`
- **[中高] 报告轮询双重 interval** — `_adminReportPollTimer` 设置前未清理旧 timer
- **[中] pro-upgrade.js event 引用** — 使用未声明全局 `event` 变量
- **[中] ai-agent.js var 提升** — `newBtn` 声明前被 `insertBefore` 引用
- **死代码清理** — 移除未使用的 `var summaryCache`
