// xtj automated checks
var assert = require('assert');
var fs = require('fs');
var crypto = require('crypto');
var cp = require('child_process');
var vm = require('vm');
var path = require('path');
var ROOT = path.resolve(__dirname, '..');

var passed = 0, failed = 0;
function test(name, fn) { try { fn(); passed++; console.log('  ✅ ' + name); } catch(e) { failed++; console.log('  ❌ ' + name + ': ' + e.message); } }
// ★ 所有读取都相对仓库根，避免依赖进程 cwd（在子目录/CI 中运行导致假通过/假失败）
function read(p){ return fs.readFileSync(path.join(ROOT, p),'utf8'); }
function hash(p){ return crypto.createHash('sha256').update(fs.readFileSync(path.join(ROOT, p))).digest('hex').slice(0,10); }

console.log('\n=== Syntax Checks ===');
['render-api/server.js','render-api/db-result.js','scripts/build.js','js/core.js','js/login-device.js','js/ai-agent.js','js/features.js','js/photo-wall/preview.js'].forEach(function(f){
  test(f, function(){ cp.execSync('node --check '+f, {stdio:'pipe'}); });
});

console.log('\n=== Build Hash Checks ===');
test('index.html CSS/JS query hashes match file content', function(){
  var html = read('index.html');
  var re = /\b(?:href|src|content)="((?:css|js)\/[^"?#]+\.(?:css|js))\?v=([a-f0-9]{10})"/g;
  var m, count=0;
  while ((m = re.exec(html))) {
    assert.ok(fs.existsSync(m[1]), 'missing '+m[1]);
    assert.strictEqual(m[2], hash(m[1]), m[1]+' hash mismatch');
    count++;
  }
  assert.ok(count > 10, 'too few hashed local assets');
});
test('no manual date version query remains for local CSS/JS', function(){
  var html = read('index.html');
  // 手工日期版本号形如 ?v=20260923 —— 恒为「纯数字且长度 ≥8」。
  // 注意不能直接写 /20\d{6,}/：构建生成的 hash 是 10 位十六进制，完全可能
  // 恰好以 "20" 开头（例如 20295505c6），会被误判成日期版本号。
  // 这里逐个取出 ?v= token，只有"纯数字 + 长度≥8"才判定为遗留的手工版本号。
  var re = /\b(?:css|js)\/[^"?#]+\.(?:css|js)\?v=([^"&#\s]*)/g;
  var m, offenders = [];
  while ((m = re.exec(html))) {
    var token = m[1] || '';
    if (/^20\d{6,}$/.test(token)) offenders.push(token);
  }
  assert.strictEqual(offenders.length, 0,
    'found manual date-style version queries: ' + offenders.join(', '));
});
test('index.html uses minified local assets when a min build exists', function(){
  var html = read('index.html');
  var refs = [];
  html.replace(/\b(?:href|src|content)="((?:css|js)\/[^"?#]+\.(?:css|js))(?:\?v=[^"#]*)?"/g, function(_, assetPath) {
    refs.push(assetPath);
    return _;
  });
  refs.forEach(function(assetPath) {
    if (/\.min\.(css|js)$/.test(assetPath)) return;
    var minPath = assetPath.replace(/\.css$/, '.min.css').replace(/\.js$/, '.min.js');
    if (fs.existsSync(minPath)) assert.strictEqual(assetPath, minPath, assetPath + ' should use ' + minPath);
  });
});
test('build CSS list includes ui-shell and photo-preview', function(){
  var s = read('scripts/build.js');
  assert.ok(s.indexOf("'css/ui-shell.css'") >= 0, 'ui-shell.css missing from CSS_FILES');
  assert.ok(s.indexOf("'css/photo-preview.css'") >= 0, 'photo-preview.css missing from CSS_FILES');
});
test('photo upload sheet keeps keyboard focus and announces persistent results', function(){
  var html = read('index.html');
  var upload = read('js/photo-wall/upload-ui.js');
  assert.ok(/id="pwUploadResult"[^>]*role="alert"/.test(html), 'upload result alert missing');
  assert.ok(upload.indexOf('function focusUploadButton()') >= 0, 'upload button focus restore missing');
  assert.ok(upload.indexOf("byId('pwUploadReselectBtn') || byId('pwStartUploadBtn')") >= 0, 'sheet initial focus missing');
  assert.ok(upload.indexOf("event.key !== 'Escape' || state.uploading") >= 0, 'Escape upload guard missing');
  assert.ok(upload.indexOf('window.setPhotoUploadResult = setUploadResult') >= 0, 'upload result API missing');
});

test('retired Pro endpoints and standalone assets are absent', function(){
  var server = read('render-api/server.js');
  assert.ok(!/["']\/(?:api\/vip|api\/pro-gifts|admin\/pro-gifts)/.test(server), 'retired Pro endpoint remains');
  ['js/pro-upgrade.js','js/pro-style.js','css/pro-style.css'].forEach(function(file){
    assert.ok(!fs.existsSync(path.join(ROOT, file)), file + ' is still shipped');
  });
});

console.log('\n=== RLS Static Checks ===');
test('anon posts writes revoked and public read allowlisted', function(){
  var s = read('supabase/migrations/005_harden_rpc_rls.sql');
  assert.ok(/REVOKE ALL ON posts FROM anon/.test(s));
  assert.ok(/CREATE POLICY anon_posts_public_read/.test(s));
  ['__auth__','__vip__','__pro_gift_claim__'].forEach(function(marker){
    var policy = s.slice(s.indexOf('CREATE POLICY anon_posts_public_read'), s.indexOf('DROP POLICY IF EXISTS bans'));
    assert.ok(policy.indexOf(marker) < 0, 'system marker allowlisted: '+marker);
  });
  assert.ok(!/ON bans[\s\S]{0,120}(USING \(true\)[\s\S]{0,80}WITH CHECK \(true\)|WITH CHECK \(true\)[\s\S]{0,80}USING \(true\))/.test(s));
});

test('likes/comments anonymous mutations are revoked', function(){
  var s = read('supabase/migrations/012_harden_pro_claim_and_interactions.sql');
  assert.ok(s.indexOf('DROP POLICY IF EXISTS anon_likes_insert') >= 0);
  assert.ok(s.indexOf('DROP POLICY IF EXISTS anon_comments_insert') >= 0);
  assert.ok(/REVOKE INSERT, UPDATE, DELETE ON public\.likes FROM PUBLIC, anon, authenticated/.test(s));
  assert.ok(/REVOKE INSERT, UPDATE, DELETE ON public\.comments FROM PUBLIC, anon, authenticated/.test(s));
});

console.log('\n=== CSS Surface / Motion Checks ===');
test('ui-shell and desktop CSS parse cleanly with no dangling fragments', function(){
  var csstree = require('css-tree');
  ['css/ui-shell.css', 'css/desktop.css', 'css/ui-shell.min.css'].forEach(function(file) {
    csstree.parse(read(file));
  });
  var uiShell = read('css/ui-shell.css');
  assert.ok(!/,\s*@media\b/.test(uiShell), 'selector list falls through into @media');
  assert.ok(!/@media[^{]+\{\s*\}/.test(uiShell), 'empty media query remains');
});
test('chat responsive split keeps phones single-pane and all 768px+ layouts split', function(){
  var uiShell = read('css/ui-shell.css');
  var desktop = read('css/desktop.css');
  assert.ok(/@media \(max-width: 767\.98px\)[\s\S]*?#panelChat \.chat-view\.hidden[\s\S]*?display: none !important;/.test(uiShell), 'phone chat exclusivity missing');
  assert.ok(/@media \(min-width: 768px\)[\s\S]*?#panelChat \.dock-chat-container[\s\S]*?display: grid(?: !important)?;/.test(desktop), 'tablet and desktop chat split missing');
  assert.ok(/#panelChat \.dock-chat-container \{[\s\S]*?grid-template-columns:\s*340px minmax\(0,\s*1fr\)/.test(desktop), 'desktop chat split source missing');
});
test('profile shell cancels legacy named-grid tracks on wide layouts', function(){
  var uiShell = read('css/ui-shell.css');
  assert.ok(/#panelProfile \.profile-main-view \{[\s\S]*?display: block;/.test(uiShell), 'profile wide layout does not reset to block flow');
  assert.ok(/#panelProfile \.profile-header,[\s\S]*?#panelProfile \.profile-settings \{[\s\S]*?grid-area: auto;[\s\S]*?grid-column: auto;/.test(uiShell), 'profile children still rely on legacy grid placement');
});
test('desktop chat layout helper switches at the phone boundary', function(){
  var source = read('js/core.js');
  assert.ok(source.indexOf('function shouldUseDesktopChatSplitLayout()') >= 0, 'missing desktop chat layout helper');
  // Keyboard height must not turn an already active tablet shell into a phone shell.
  var helper = source.match(/function shouldUseDesktopChatSplitLayout\(\)[\s\S]*?\n            }/)[0];
  [[390,844,false,false],[844,390,false,false],[1024,768,false,true],[1024,350,false,false],[1024,350,true,true],[390,350,true,false]].forEach(function(c){
    var result=vm.runInNewContext('('+helper+')()', {window:{innerWidth:c[0],innerHeight:c[1]},document:{documentElement:{clientWidth:c[0],clientHeight:c[1],classList:{contains:function(name){return name==='xtj-tablet-layout'&&c[2];}}}}});
    assert.strictEqual(result,c[3], 'desktop boundary and tablet keyboard exception at '+c[0]+'x'+c[1]);
  });
  assert.ok(source.indexOf('function syncDockChatLayoutState()') >= 0, 'missing chat layout state sync');
  assert.ok(source.indexOf('选择一条会话开始聊天') >= 0, 'desktop chat empty state missing');
});
test('coarse pointer touch target overrides and fine-pointer hover gate remain in source', function(){
  var css = read('css/style.css');
  assert.ok(/@media \(hover: hover\) and \(pointer: fine\)[\s\S]*?:where\([\s\S]*?\.chat-header \.back-btn[\s\S]*?\):not\(:disabled\):hover/.test(css), 'global button hover lift is not fine-pointer gated');
  assert.ok(/@media \(pointer: coarse\)[\s\S]*?#photoPreviewOverlay \.photo-preview-close[\s\S]*?min-width: 44px !important;[\s\S]*?\.chat-header \.back-btn[\s\S]*?min-height: 44px !important;/.test(css), 'coarse pointer touch target override missing');
});
test('chat list and main chat surfaces stay flat', function(){
  var css = read('css/style.css') + '\n' + read('css/ui-enhance.css');
  assert.ok(css.indexOf('#panelChat .chat-list-item') >= 0);
  assert.ok(!/#panelChat \.chat-list-item[\s\S]{0,180}backdrop-filter:\s*blur/.test(css));
  function cssBlock(sel){ var i=css.indexOf(sel+' {'); assert.ok(i>=0, sel+' missing'); return css.slice(i, css.indexOf('}', i)); }
  assert.ok(cssBlock('.chat-header').indexOf('backdrop-filter') < 0);
  assert.ok(cssBlock('.chat-input-area').indexOf('backdrop-filter') < 0);
});
test('invisible shimmer and blur-heavy list entry animations are removed', function(){
  var css = read('css/style.css') + '\n' + read('css/ui-enhance.css');
  assert.ok(!/xtjFloatIn[\s\S]{0,140}filter:\s*blur\(5px\)/.test(css));
  assert.ok(!/post\.visible[\s\S]{0,180}filter:\s*blur\(6px\)/.test(css));
  assert.ok(/\.btn-primary:hover::before|\.btn-primary:focus-visible::before/.test(css), 'shimmer not gated by interaction');
});

test('ui-effects keeps only compatibility stubs with removed effect names absent', function(){
  var s = read('js/ui-effects.js');
  // js/ui-effects.js is now an intentional empty shim: it must keep the
  // XTJEffects / xtjHeartBurst compatibility API while the removed effect
  // names (rippleButtonSelector, getPerfMode, motionReduced) stay absent.
  assert.ok(s.indexOf('XTJEffects') >= 0, 'XTJEffects compatibility object missing');
  assert.ok(s.indexOf('xtjHeartBurst') >= 0, 'xtjHeartBurst compatibility API missing');
  ['rippleButtonSelector','getPerfMode','motionReduced'].forEach(function(x){ assert.ok(s.indexOf(x)<0, x+' remains'); });
});



console.log('\n=== Targeted Performance Optimization Static Checks ===');
test('photo preview pointermove visual work is coalesced with rAF', function(){
  var s = read('js/photo-wall/preview-hotfix.js');
  assert.ok(s.indexOf('schedulePointerMoveVisual') >= 0, 'missing scheduler');
  assert.ok(s.indexOf('requestAnimationFrame(flushPendingMoveFrame)') >= 0, 'missing rAF flush');
  assert.ok(s.indexOf('cancelPendingMoveFrame') >= 0, 'missing pending rAF cleanup');
});
test('photo preview pending swipe-dismiss flushes before pointerup end logic', function(){
  var s = read('js/photo-wall/preview-hotfix.js');
  assert.ok(/function flushPendingMoveBeforePointerEnd\(\) \{[\s\S]*state\.pendingMove[\s\S]*cancelAnimationFrame\(state\.moveRaf\)[\s\S]*flushPendingMoveFrame\(\);[\s\S]*\}/.test(s), 'missing synchronous pending-move flush helper');
  var i = s.indexOf('function finishPointer(event)');
  assert.ok(i >= 0, 'missing finishPointer');
  var body = s.slice(i, s.indexOf("if (event.pointerType === 'touch')", i));
  assert.ok(body.indexOf('flushPendingMoveBeforePointerEnd();') >= 0, 'pointerup does not flush pending move first');
  assert.ok(body.indexOf('cancelPendingMoveFrame();') < 0, 'pointerup still discards pending move');
});
test('btn-primary hidden shimmer has no infinite animation', function(){
  var css = read('css/ui-enhance.css');
  var i = css.indexOf('.btn-primary::before');
  var block = css.slice(i, css.indexOf('}', i));
  assert.ok(/animation:\s*none/.test(block), 'base shimmer still animates');
  assert.ok(/\.btn-primary:hover::before,[\s\S]*\.btn-primary:focus-visible::before[\s\S]*xtjBtnShimmer/.test(css), 'interaction shimmer gate missing');
});
test('performance profile skips duplicate class mutations', function(){
  var s = read('js/performance.js');
  assert.ok(s.indexOf('var currentProfile = null') >= 0, 'missing current profile cache');
  assert.ok(s.indexOf('if (profile === currentProfile) return;') >= 0, 'missing no-op same-profile guard');
  assert.ok(s.indexOf('resizeApplyFrameId = requestAnimationFrame') >= 0, 'missing resize rAF coalescing');
});
test('features observer repairs only explicitly marked added nodes', function(){
  var s = read('js/features.js');
  assert.ok(s.indexOf("data-xtj-legacy-text") >= 0, 'explicit legacy marker missing');
  assert.ok(s.indexOf('record.addedNodes') >= 0, 'observer does not use addedNodes');
  assert.ok(s.indexOf('createTreeWalker') < 0, 'broad TreeWalker remains');
  assert.ok(s.indexOf('REPAIR_TARGET_SELECTORS') < 0, 'feed/chat root scans remain');
  assert.ok(s.indexOf('REPAIR_ATTRS') >= 0, 'attribute repair helper missing');
});
test('photo preview css is sourced from css file rather than features injection', function(){
  var features = read('js/features.js');
  assert.ok(features.indexOf('#photoPreviewOverlay.photo-preview-overlay') < 0, 'preview overlay CSS still injected in features');
  assert.ok(features.indexOf('#photoPreviewOverlay .pp-rotate-btn .ui-icon') < 0, 'preview button CSS still injected in features');
  var css = read('css/photo-preview.css');
  assert.ok(css.indexOf('.pp-preview-toolbar') >= 0, 'photo preview toolbar CSS missing');
  assert.ok(css.indexOf('transform-origin: center center;') >= 0, 'photo preview info modal transform origin missing');
});
test('research card animator honors perf profiles and viewport visibility', function(){
  var s = read('js/ai-agent.js');
  assert.ok(s.indexOf("mode: 'lite'") >= 0 && s.indexOf('canvas: false') >= 0, 'lite research profile missing');
  assert.ok(s.indexOf("mode: 'balanced'") >= 0 && s.indexOf('maxNodes: 24') >= 0 && s.indexOf('fps: 24') >= 0, 'balanced research profile missing');
  assert.ok(s.indexOf("mode: 'full'") >= 0 && s.indexOf('maxNodes: 32') >= 0, 'full research profile missing');
  assert.ok(s.indexOf('IntersectionObserver') >= 0, 'viewport observer missing');
  assert.ok(s.indexOf('state.canToggle && card.classList.contains(\'collapsed\')') >= 0, 'collapsed-card pause guard missing');
});
test('each local JavaScript entry module is statically referenced once', function(){
  var html = read('index.html');
  var refs = [];
  html.replace(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/gi, function(_, src) {
    if (!/^https?:\/\//i.test(src)) refs.push(src.split('?')[0]);
    return _;
  });
  var seen = Object.create(null);
  refs.forEach(function(src) { seen[src] = (seen[src] || 0) + 1; });
  Object.keys(seen).forEach(function(src) {
    assert.strictEqual(seen[src], 1, src + ' is referenced more than once');
  });
});
test('core has no legacy loaders for static entry modules', function(){
  var core = read('js/core.js');
  [
    'login-device', 'core-animations', 'features', 'ui-effects',
    'ai-agent', 'upload-ui',
    'preview-hotfix'
  ].forEach(function(moduleName) {
    var loader = new RegExp("(?:xtjLoadScriptOnce|xtjLoadScriptSequence)[\\s\\S]{0,260}['\"][^'\"]*" + moduleName.replace(/[-/]/g, '\\$&') + "[^'\"]*['\"]");
    assert.ok(!loader.test(core), 'legacy loader remains for ' + moduleName);
  });
  assert.ok(core.indexOf('function scheduleInteractiveEnhancements') < 0, 'interactive enhancement scheduler remains');
  assert.ok(core.indexOf('function armCoreAnimationLoader') < 0, 'core animation loader remains');
  // ★ 2026-09-11 更新：gsap 条目已从"字符串 URL"升级为"对象 + SRI 子资源完整性校验"
  //   （见 js/core-parts/01-bootstrap.js 的 gsap.externalScripts）。
  //   原断言写死了字符串形态，属于"把实现细节固化进测试"；改为断言语义不变的部分：
  //   gsap 仍由模块加载器（而非旧式 xtjLoadScriptOnce）接管，且 URL 未被迁移走。
  assert.match(core, /gsap:\s*\{[\s\S]{0,400}cdn\.jsdelivr\.net\/npm\/gsap@[\d.]+\/dist\/gsap\.min\.js/,
    'GSAP is not owned by the module loader');
});

test('feature modules have one retryable CSS-first loader', function(){
  var html = read('index.html');
  var core = read('js/core.js');
  assert.match(core, /window\.XTJModuleLoader\s*=\s*\{\s*load:\s*loadXtjModule/, 'public module loader missing');
  assert.ok(core.indexOf('if (xtjModulePromises[moduleName]) return xtjModulePromises[moduleName]') >= 0, 'module promise dedupe missing');
  assert.ok(core.indexOf('delete xtjModulePromises[moduleName]') >= 0, 'failed module cannot retry');
  assert.ok(core.indexOf('definition.styles') < core.indexOf('definition.scripts'), 'CSS is not loaded before scripts');
  ['ai-agent','photo-wall/preview','photo-wall/preview-hotfix','photo-wall/upload-ui'].forEach(function(asset) {
    var escaped = asset.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.ok(!(new RegExp('<script[^>]+src="js/' + escaped + '\\.min\\.js')).test(html), asset + ' remains a static script');
  });
  assert.ok(!/<script[^>]+gsap@/.test(html), 'GSAP remains a first-load script');
});

test('legacy feature loaders and broad text scans are removed', function(){
  var source = read('js/features.js');
  ['xtj-echo-loader','xtj-sigil-loader','xtj-chat-loader--sigil','xtj-echo-particle','installSpellLoaderPatch','installMagicInteraction','spawnParticles','createTreeWalker','repairObservedRoots'].forEach(function(token) {
    assert.strictEqual(source.indexOf(token), -1, 'legacy feature token remains: ' + token);
  });
  assert.ok(source.indexOf("data-xtj-legacy-text") >= 0, 'legacy marker scope missing');
  assert.ok(/record\.addedNodes/.test(source), 'observer does not stay within addedNodes');
});

test('photo preview has maintainable source and no global error suppression', function(){
  var source = read('js/photo-wall/preview.js');
  var html = read('index.html');
  assert.ok(source.indexOf('function handleLoad()') >= 0 && source.indexOf('function handleError()') >= 0, 'slide preview handlers missing');
  assert.ok(source.indexOf('function handleOpenLoad()') >= 0 && source.indexOf('function handleOpenError()') >= 0 && source.indexOf('function cleanupOpenListeners(') >= 0, 'open preview handlers missing');
  assert.strictEqual(source.indexOf('function onLoad()'), -1, 'legacy onLoad handler remains');
  assert.strictEqual(source.indexOf('function onErr()'), -1, 'legacy onErr handler remains');
  assert.ok(source.indexOf('onErr is not defined') < 0 && source.indexOf('onLoad is not defined') < 0, 'preview source contains known error');
  assert.ok(html.indexOf('Suppressed preview.min.js known bug') < 0, 'preview error suppression remains');
  assert.ok(read('scripts/build.js').indexOf("'js/photo-wall/preview.js'") >= 0, 'preview source is not built');
});

test('debug performance metrics are opt-in and local-only', function(){
  var source = read('js/performance.js');
  assert.ok(source.indexOf("get('perf') === '1'") >= 0, 'perf query gate missing');
  ['dom-content-loaded','load','first-post-render','longtask','largest-contentful-paint','totalBytes'].forEach(function(metric) {
    assert.ok(source.indexOf(metric) >= 0, 'performance metric missing: ' + metric);
  });
  assert.ok(source.indexOf('fetch(') < 0 && source.indexOf('localStorage') < 0, 'performance metrics leave the browser');
  assert.ok(read('js/core.js').indexOf("mark('ai-first-open')") >= 0, 'AI first-open mark missing');
});

test('hashed assets and dynamic APIs have explicit cache policies', function(){
  var source = read('render-api/server.js');
  assert.ok(source.indexOf("public, max-age=31536000, immutable") >= 0, 'immutable asset cache policy missing');
  assert.ok(source.indexOf("res.setHeader('Cache-Control', 'no-cache')") >= 0, 'HTML no-cache policy missing');
  assert.ok(source.indexOf("res.setHeader('Cache-Control', 'no-store')") >= 0, 'dynamic API no-store policy missing');
});
test('login-device executes only from its single static entry', function(){
  var html = read('index.html');
  var core = read('js/core.js');
  assert.strictEqual((html.match(/<script[^>]+src="js\/login-device\.min\.js\?v=/g) || []).length, 1, 'login-device static script count');
  assert.ok(!/xtjLoadScript(?:Once|Sequence)[\s\S]{0,260}login-device/.test(core), 'core can load login-device twice');
});
test('photo upload progress tracks settled items and reports safe batch outcomes', function(){
  var source = read('js/photo-wall/upload-ui.js');
  assert.ok(source.indexOf('var processed = 0;') >= 0, 'processed counter missing');
  assert.ok(source.indexOf('processed += 1;') >= 0, 'every settled item must advance progress');
  assert.ok(source.indexOf('updateUploadBatchProgress(processed, total, ok, fail') >= 0, 'batch progress helper unused');
  assert.ok(source.indexOf('uploadBatchPercent(processed, total)') >= 0, 'progress must not be success-based');
  // 守卫已升级为 isBusy()（覆盖 uploading 与 retrying 双重状态，防止重试期间并发新批次）
  assert.ok(source.indexOf("if (isBusy()) { toast('正在上传，请等待'); return; }") >= 0, 'duplicate start feedback missing');
  assert.ok(source.indexOf("setUploadResult(summary") >= 0, 'persistent batch result missing');
  assert.ok(source.indexOf("'文件类型不支持'") >= 0, 'safe type failure reason missing');
  assert.ok(source.indexOf("'图片已上传，但记录保存失败'") >= 0, 'safe record failure reason missing');
  assert.ok(source.indexOf("'后端不可达'") >= 0, 'safe network failure reason missing');
  // The persistent result replaces the progress overlay immediately; no artificial finish delay.
  assert.ok(source.indexOf('doneBytes / totalBytes') >= 0, 'file-size weighted progress missing');
});
test('Dock changes stay inside the approved selection-feedback scope', function(){
  // 删除大文件批量时 diff 输出可能超过 execSync 默认 1MB 缓冲上限（ENOBUFS），显式扩容
  // Code retirement removes its own data-tab controls; those are unrelated to the Dock.
  var diff = cp.execSync('git diff -- . ":(exclude)*.min.js" ":(exclude)*.min.css" ":(exclude)*.bak" ":(exclude)tests/**" ":(exclude)js/code-workbench.js"', {encoding:'utf8', maxBuffer: 50 * 1024 * 1024});
  var changedLines = diff.split(/\r?\n/).filter(function(line) {
    return /^[+-](?!\+\+\+|---)/.test(line);
  });
  // This audit authorizes the missing accessible name. Require the exact
  // replacement pair; removing a button or changing its selector still fails.
  var oldPhotoTab = changedLines.find(function(line) { return /^-\s*<button class="dock-tab" data-tab="ai">$/.test(line); });
  var namedPhotoTab = changedLines.find(function(line) { return /^\+\s*<button class="dock-tab" data-tab="ai" aria-label="照片墙">$/.test(line); });
  var forbidden = changedLines.filter(function(line) {
    if (oldPhotoTab && namedPhotoTab && (line === oldPhotoTab || line === namedPhotoTab)) return false;
    if (/\.dock-tab\.is-switch-feedback\s+\.dt-icon/.test(line)) return false;
    if (/^-.*html\.xtj-pro-active\s+\.dock-tab\.active/.test(line)) return false;
    // 桌面端 Dock 间距优化（用户明确要求）
    if (/@media\s*\(min-width:\s*900px\)/.test(line)) return false;
    if (/\.dock-bar\s*\{/.test(line)) return false;
    if (/\.dock-bar\s+\.dock-tab\s*\{/.test(line)) return false;
    if (/\.dock-bar\s+\.dock-tab\.active\s*\{/.test(line)) return false;
    if (/\.dock-bar\s+\.dock-tab\[data-tab="ai"\]/.test(line)) return false;
    // 清理过期浏览器前缀（Firefox 已不再需要 ::-moz-focus-inner）
    if (/:?-moz-focus-inner/.test(line)) return false;
    // 2026-12-07 Dock 外层胶囊液态玻璃折射透镜（用户明确要求：只改外层胶囊，不动图标/字体/动画）
    if (/#dockBar(?:\[data-glass-webgl="1"\])?(?:\[data-glass-moving="1"\]|\.is-dragging)?\s*>\s*\.dock-indicator\b/.test(line)) return false;
    if (/ONLY styles #dockBar > \.dock-indicator/.test(line)) return false;
    if (/classList\.contains\('dock-indicator'\)|optionsSelector:\s*'\.dock-tab'|selectedSelector:\s*'\.dock-tab\.active'/.test(line)) return false;
    return /\.dock-(?:bar|tab|indicator|liquid-lens|liquid-shine)\b|data-tab/.test(line);
  });
  assert.deepStrictEqual(forbidden, [], 'Dock structure, geometry or navigation selector changed');
});
test('Playwright UI validation uses installed Edge channel and a dedicated test script', function(){
  var pkg = JSON.parse(read('package.json'));
  var config = read('playwright.config.js');
  assert.strictEqual(pkg.scripts['test:ui'], 'playwright test', 'missing npm run test:ui');
  assert.ok(config.indexOf("channel: process.env.PW_CHANNEL || (process.env.CI ? undefined : 'msedge')") >= 0, 'Playwright must use system Edge locally and bundled Chromium in CI');
  assert.ok(config.indexOf("outputDir: 'output/playwright/test-results'") >= 0, 'Playwright output dir missing');
});

console.log('\n=== Photo Upload Failure Behavior ===');
test('upload has centralized cleanupStorage helper', function(){
  var s = read('js/photo-wall/upload-ui.js');
  assert.ok(s.indexOf('function cleanupStorage(path, uploadId, options)') >= 0, 'cleanupStorage helper missing');
  assert.ok(s.indexOf("console.error('[photo-upload] Backend cleanup could not be confirmed'") >= 0, 'cleanupStorage logs errors');
  assert.ok(s.indexOf("apiUrl('/api/photo/cleanup')") >= 0, 'backend cleanup endpoint missing');
});
test('Storage upload success but fetch network error preserves file for reconciliation', function(){
  var s = read('js/photo-wall/upload-ui.js');
  assert.ok(s.indexOf("await cleanupStorage(path, uploadId, cleanupAfterCreateOptions)") >= 0, 'ambiguous create failure must use backend cleanup');
  assert.ok(s.indexOf('savePendingPhotoUpload') >= 0, 'ambiguous create failure must be reconciled');
  assert.match(s, /fetchError\.photoUploadCode\s*=\s*(?:fetchError\.photoUploadCode\s*\|\|\s*)?'backend_unreachable'/, 'network error code missing');
});
test('fetch throws timeout sets AbortController and clears timer', function(){
  var s = read('js/photo-wall/upload-ui.js');
  assert.ok(s.indexOf('var controller = new AbortController()') >= 0, 'AbortController missing');
  assert.ok(s.indexOf('setTimeout(function() { controller.abort()') >= 0, 'timeout abort missing');
  assert.ok(s.indexOf('clearTimeout(timeoutTimer)') >= 0, 'timeout timer not cleaned up');
  assert.ok(s.indexOf("fetchError.photoUploadCode = 'timeout'") >= 0, 'timeout code missing');
  assert.ok(s.indexOf('PHOTO_UPLOAD_TIMEOUT_MS') >= 0, 'timeout constant missing');
});
test('HTTP non-2xx response cleans the uploaded file', function(){
  var s = read('js/photo-wall/upload-ui.js');
  var httpOkBlock = s.slice(s.indexOf('if (!createRes.ok)'), s.indexOf('var createData;'));
  assert.ok(httpOkBlock.indexOf('await cleanupStorage(path, uploadId, cleanupAfterCreateOptions)') >= 0, 'HTTP error must use backend cleanup');
  assert.ok(httpOkBlock.indexOf("photoUploadStage = 'record'") >= 0, 'record stage marker missing');
});
test('JSON parse failure after HTTP response preserves a confirmable upload', function(){
  var s = read('js/photo-wall/upload-ui.js');
  var parseCatch = s.slice(s.indexOf('catch (parseError)'), s.indexOf('if (!createData || !createData.data)'));
  assert.match(parseCatch, /savePendingPhotoUpload\(cleanupAfterCreateOptions\.pendingInfo\)/, 'unreadable success must retain its reconciliation identity');
  assert.match(parseCatch, /photoUploadStage\s*=\s*'pending'/, 'unreadable success must remain pending');
  assert.match(parseCatch, /_pendingRetry\s*=\s*true/, 'unreadable success must remain retryable');
  assert.doesNotMatch(parseCatch, /cleanupStorage\(/, 'unreadable success must not delete a potentially committed original');
});
test('response with missing data field preserves a confirmable upload', function(){
  var s = read('js/photo-wall/upload-ui.js');
  assert.ok(s.indexOf("if (!createData || !createData.data)") >= 0, 'missing data guard missing');
  var guardBlock = s.slice(s.indexOf("if (!createData || !createData.data)"), s.indexOf('return createData.data;'));
  assert.match(guardBlock, /savePendingPhotoUpload\(cleanupAfterCreateOptions\.pendingInfo\)/, 'missing data must retain its reconciliation identity');
  assert.match(guardBlock, /photoUploadStage\s*=\s*'pending'/, 'missing data must remain pending');
  assert.match(guardBlock, /_pendingRetry\s*=\s*true/, 'missing data must remain retryable');
  assert.doesNotMatch(guardBlock, /cleanupStorage\(/, 'missing data must not delete a potentially committed original');
});

test('photo create headers always retain JSON content type', function(){
  var source = read('js/photo-wall/upload-ui.js');
  var match = source.match(/function buildPhotoCreateHeaders\(authHeaders\)\s*\{[\s\S]*?\n  \}/);
  assert.ok(match, 'missing photo create header helper');
  var buildHeaders = vm.runInNewContext('(' + match[0] + ')', { Object: Object });
  function plain(value) { return JSON.parse(JSON.stringify(value)); }
  assert.deepStrictEqual(plain(buildHeaders({ 'Content-Type': 'application/custom', Authorization: 'Bearer test' })), {
    'Content-Type': 'application/custom', Authorization: 'Bearer test'
  });
  assert.deepStrictEqual(plain(buildHeaders({ Authorization: 'Bearer test' })), {
    'Content-Type': 'application/json', Authorization: 'Bearer test'
  });
  assert.deepStrictEqual(plain(buildHeaders(null)), { 'Content-Type': 'application/json' });
  assert.deepStrictEqual(plain(buildHeaders({})), { 'Content-Type': 'application/json' });
});

test('photo create request sends only controlled metadata', function(){
  var source = read('js/photo-wall/upload-ui.js');
  var start = source.search(/createRes\s*=\s*await\s+(?:photoFetch|fetch)\(apiUrl\('\/api\/photo\/create'\)/);
  assert.ok(start >= 0, 'missing photo create request');
  var request = source.slice(start, source.indexOf('var createData;', start));
  ['content:', 'actor_key:'].forEach(function(field) {
    assert.strictEqual(request.indexOf(field), -1, 'legacy client field remains: ' + field);
  });
  ['media_url:', 'file_size:', 'original_size:', 'mime_type:'].forEach(function(field) {
    assert.ok(request.indexOf(field) >= 0, 'missing controlled client field: ' + field);
  });
});
test('batch upload refresh failure does not swallow upload results', function(){
  var s = read('js/photo-wall/upload-ui.js');
  assert.ok(s.indexOf('var refreshFailed = false;') >= 0, 'refresh error boundary missing');
  assert.ok(s.indexOf('refreshFailed = true') >= 0, 'refresh failure flag missing');
  assert.ok(s.indexOf('列表刷新失败，请点击重试') >= 0, 'refresh failure message missing');
  assert.ok(s.indexOf("window.loadPhotoWallData") >= 0, 'list refresh code missing');
});
test('storage cleanup failure preserves original upload error and logs', function(){
  var s = read('js/photo-wall/upload-ui.js');
  assert.ok(s.indexOf("console.error('[photo-upload] Backend cleanup could not be confirmed'") >= 0, 'cleanup failure not logged');
});
test('refresh failure does not re-upload files', function(){
  var s = read('js/photo-wall/upload-ui.js');
  var start = s.indexOf('async function uploadPhotoWallFiles()');
  var end = s.indexOf('async function retryFailedUploads()', start);
  var upload = s.slice(start, end);
  assert.ok(start >= 0 && end > start, 'upload function boundaries missing');
  assert.ok(upload.indexOf('await performUpload(jobs);') >= 0, 'upload must await result refresh before cleanup');
  assert.ok(upload.indexOf('state.photoFiles = [];') > upload.indexOf('await performUpload(jobs);'), 'photoFiles must clear after result refresh');
});

test('showToast suppresses empty feedback and forwards literal user text with all arguments', function(){
  var source = read('js/features.js'), calls = [];
  var start = source.indexOf('  function patchToast()'), end = source.indexOf('  function patchChat()', start);
  assert.ok(start >= 0 && end > start, 'toast function boundaries missing');
  var context = { window: { showToast: function() { calls.push(Array.prototype.slice.call(arguments)); } } };
  vm.runInNewContext(source.slice(start, end) + '; patchToast();', context);
  context.window.showToast(''); context.window.showToast('   ');
  var options = { retained: true };
  context.window.showToast(' 鍔犺浇 ', 'info', options);
  assert.strictEqual(calls.length, 1, 'empty feedback must not display');
  assert.strictEqual(calls[0][0], ' 鍔犺浇 ', 'user text must remain verbatim');
  assert.strictEqual(calls[0][1], 'info'); assert.strictEqual(calls[0][2], options);
});

test('wide Dock and iPad post layout use explicit visible and single-column overrides', function(){
  var source = read('css/ui-shell.css');
  assert.ok(/@media \(min-width: 1024px\)[\s\S]*?transform: translate\(-50%, 0\) !important/.test(source), 'wide Dock remains hidden');
  // ★ 2026-09-23 修复：此断言原写死 `max-width: 1279px`，但 css/ui-shell.css:1112 实际为
  //   `max-width: 1279.98px`。二者自同一提交（a90273e）落地起就不一致，本测试**从未通过过**。
  //   .98 后缀是更正确的写法：用整 1279px 会在 1279.01~1279.99px 区间漏掉断点。
  //   故修正断言以匹配正确的 CSS，而非反向改 CSS 迁就过时断言。
  assert.ok(/@media \(min-width: 1024px\) and \(max-width: 1279\.98px\)[\s\S]*?grid-template-areas: "stats" "publish" "filter" "feed"/.test(source), 'iPad post layout is not single-column');
  assert.ok(source.indexOf('grid-template-columns: repeat(3, minmax(0, 1fr)) !important') >= 0, 'iPad stats are not three columns');
});

test('narrow active posts retain the original horizontal statistics row', function(){
  var source = read('css/ui-shell.css');
  assert.ok(/@media \(max-width: 767\.98px\)[\s\S]*?#panelPosts\.active \.stats \{[\s\S]*?display: grid !important;[\s\S]*?grid-template-columns: repeat\(3, minmax\(0, 1fr\)\) !important/.test(source), 'active mobile post statistics do not stay horizontal');
});

console.log('\n=== English Module Regression Guards ===');
test('server.js public post filter excludes retired English marker', function(){
  var s = read('render-api/server.js');
  var pq = read('render-api/post-query.js');
  // white-list approach: only NORMAL_POST_MEDIA_TYPES are allowed, __ai_english_learning__ is inherently excluded
  assert.ok(s.indexOf("__ai_english_learning__") >= 0, 'server.js missing __ai_english_learning__ filter');
  assert.ok(s.indexOf("applyNormalPostAllowlist") >= 0, 'server.js filter chain uses white-list (applyNormalPostAllowlist) instead of exclusion-based neq');
  // verify __ai_english_learning__ is NOT in the white-list (defined in post-query.js)
  var normalTypes = pq.match(/NORMAL_POST_MEDIA_TYPES\s*=\s*\[([^\]]+)\]/);
  assert.ok(normalTypes, 'NORMAL_POST_MEDIA_TYPES array not found');
  assert.ok(normalTypes[1].indexOf('__ai_english_learning__') < 0, 'NORMAL_POST_MEDIA_TYPES must not include __ai_english_learning__');
});

test('core.js Supabase query excludes retired English marker', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('neq("media_type", "__ai_english_learning__")') >= 0, 'core.js Supabase query missing English marker');
});

test('core.js cache filter excludes retired English marker', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf("p.media_type !== '__ai_english_learning__'") >= 0 || s.indexOf('!isSystemPost(post)') >= 0, 'core.js cachePosts filter missing English marker');
  assert.ok(s.indexOf("post.media_type !== \"__ai_english_learning__\"") >= 0 || s.indexOf('!isSystemPost(') >= 0, 'core.js stat filter missing English marker');
});

test('refresh token rows never enter feed cache, rendering, or statistics', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('neq("media_type", "__refresh_token__")') >= 0, 'feed query missing refresh token exclusion');
  assert.ok(/SYSTEM_MARKERS[\s\S]*?"__refresh_token__"/.test(s), 'client render filter missing refresh token marker');
  assert.ok(/normalizeFeedSnapshotCache[\s\S]*?isSystemPost\(post\)/.test(s), 'cache hydration does not remove system rows');
  assert.ok(/function applyStatSnapshot[\s\S]*?!isSystemPost\(p\)/.test(s), 'statistics do not reuse the system-row filter');
});

test('retired English source files do not exist', function(){
  assert.ok(!fs.existsSync('render-api/english-generate.js'), 'english-generate.js still exists');
  assert.ok(!fs.existsSync('js/english-learning.js'), 'english-learning.js still exists');
  assert.ok(!fs.existsSync('js/english-dict.js'), 'english-dict.js still exists');
  assert.ok(!fs.existsSync('css/english-learning.css'), 'english-learning.css still exists');
  assert.ok(!fs.existsSync('tests/english-generate.test.js'), 'english-generate.test.js still exists');
});

test('index.html contains no English module references', function(){
  var s = read('index.html');
  assert.ok(s.indexOf('panelEnglishLearning') < 0, 'index.html contains panelEnglishLearning');
  assert.ok(s.indexOf('xtj-module-english-style') < 0, 'index.html contains xtj-module-english-style');
  assert.ok(s.indexOf('xtj-module-english-script') < 0, 'index.html contains xtj-module-english-script');
  assert.ok(s.indexOf('xtj-english-dict-src') < 0, 'index.html contains xtj-english-dict-src');
});

test('server.js contains no English API routes', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf('/api/agent/english/state') < 0, 'server.js contains /api/agent/english/state');
  assert.ok(s.indexOf('/api/agent/english/parse-batch') < 0, 'server.js contains /api/agent/english/parse-batch');
  assert.ok(s.indexOf('/api/agent/english/generate') < 0, 'server.js contains /api/agent/english/generate');
  assert.ok(s.indexOf('registerEnglishGenerateRoute') < 0, 'server.js contains registerEnglishGenerateRoute');
});

console.log('\n=== Feed Pagination Guards ===');

test('/api/feed filters system markers and visibility at database level before pagination', function(){
  var s = read('render-api/server.js');
  var feedSection = s.slice(s.indexOf("app.get('/api/feed'"), s.indexOf('// ===================== 照片墙'));
  assert.ok(feedSection.indexOf('.range(from, from + limit - 1)') >= 0, '/api/feed missing first-page pagination');
  // System rows must be excluded before pagination. The current implementation
  // uses a safe media-type allowlist so NULL post rows are retained.
  var rangeIdx = feedSection.indexOf('.range(from, from + limit - 1)');
  var neqIdx = feedSection.indexOf(".neq('media_type',");
  var allowlistIdx = feedSection.indexOf('media_type.in.');
  assert.ok((neqIdx >= 0 || allowlistIdx >= 0) && Math.max(neqIdx, allowlistIdx) < rangeIdx, '/api/feed system marker filter must appear before range pagination');
  // 不能使用 JS 层 filter 做二次过滤
  var jsFilterIdx = feedSection.indexOf('SYSTEM_MARKERS.indexOf');
  assert.ok(jsFilterIdx < 0 || jsFilterIdx > rangeIdx, '/api/feed must not use JS-level filter for system markers');
});

test('/api/feed returns next_offset from server', function(){
  var s = read('render-api/server.js');
  var feedSection = s.slice(s.indexOf("app.get('/api/feed'"), s.indexOf('// ===================== 照片墙'));
  assert.ok(feedSection.indexOf('next_offset') >= 0, '/api/feed missing next_offset in response');
});

test('/api/feed advances by consumed rows and fills pages after legacy telemetry filtering', function(){
  var s = read('render-api/server.js');
  var feedSection = s.slice(s.indexOf("app.get('/api/feed'"), s.indexOf('// ===================== 照片墙'));
  assert.ok(feedSection.indexOf('endReached') >= 0, '/api/feed missing endReached');
  assert.ok(feedSection.indexOf('endReached = rawPosts.length < limit') >= 0, '/api/feed endReached must use the raw database page');
  assert.ok(feedSection.indexOf('next_offset: requestedOffset + scannedCount') >= 0, '/api/feed next_offset must advance by consumed database rows');
  assert.ok(feedSection.indexOf('posts.length < limit && rawPosts.length === limit') >= 0, '/api/feed must scan beyond filtered telemetry rows to fill the first page');
  assert.ok(feedSection.indexOf('var maxScans = 20;') >= 0, '/api/feed cursor path must bound telemetry scan work');
});

test('/api/feed uses optionalAuth for unauthenticated access', function(){
  var s = read('render-api/server.js');
  var feedSection = s.slice(s.indexOf("app.get('/api/feed'"), s.indexOf("app.get('/api/feed'") + 200);
  assert.ok(feedSection.indexOf('optionalAuth') >= 0, '/api/feed must use optionalAuth for public access');
});

test('/api/feed unauthenticated users only see public posts', function(){
  var s = read('render-api/server.js');
  var feedSection = s.slice(s.indexOf("app.get('/api/feed'"), s.indexOf('// ===================== 照片墙'));
  assert.ok(feedSection.indexOf("eq('visibility', 'public')") >= 0, '/api/feed must filter to public only for unauthenticated users');
});

test('/api/feed has optionalAuth middleware defined', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf('async function optionalAuth') >= 0, 'server.js missing optionalAuth middleware');
});

test('core.js fetchFeedPageChunk uses server next_offset when API available', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('apiData.next_offset') >= 0, 'core.js feed must use server next_offset');
});

test('persistFeedCacheSnapshotNow uses isSystemPost for filtering', function(){
  var s = read('js/core.js');
  var cacheSection = s.slice(s.indexOf('function persistFeedCacheSnapshotNow'), s.indexOf('function hydrateDeferredFeedRelations'));
  assert.ok(cacheSection.indexOf('!isSystemPost(post)') >= 0, 'cache snapshot must use isSystemPost');
});

test('post create degradation does not silently drop visibility', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf('post_schema_migration_required') >= 0, 'server.js must return post_schema_migration_required for missing visibility');
  assert.ok(s.indexOf("CORE_COLS = ['visibility'") >= 0, 'server.js must treat visibility as core column');
  assert.ok(s.indexOf('missingCols.some') >= 0, 'server.js must check missing columns before degrading');
});

test('post create degraded_fields reflects actual removed columns', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf('OPTIONAL_FIELDS') >= 0, 'server.js must define optional field categories');
  assert.ok(s.indexOf('Object.keys(removedCategories)') >= 0, 'server.js must report actual degraded categories');
});

console.log('\n=== IP Region & Data Leak Acceptance Tests ===');

// 一、服务端 IP 状态优先，历史内容元数据不能冒充核对结果。
function postLocationTestScope(){
  var s = read('js/core.js');
  var fn = s.slice(s.indexOf('function buildPostLocationHtml'), s.indexOf('function looksLikeSystemTelemetry'));
  assert.match(fn, /window\.XtjIpLocation\.postIpView\(normalized\)/, 'post renderer must use the shared IP rules');
  var scope={window:{XtjIpLocation:require('../js/ip-location')},escapeHtml:String};
  vm.runInNewContext(fn,scope);
  return scope;
}
test('1. 历史内容自报 IP 标为未核对，服务端空值不复活旧地区', function(){
  var scope=postLocationTestScope();
  assert.strictEqual(scope.buildPostLocationHtml({}), '');
  assert.match(scope.buildPostLocationHtml({_contentMeta:{ip_province:'浙江',ip_city:'湖州'}}), /历史未核对/);
  assert.strictEqual(scope.buildPostLocationHtml({ip_region_status:null,ip_region_text:null,ip_province:null,_contentMeta:{ip_province:'浙江',ip_city:'湖州'}}), '');
});

test('2. 服务端 pending/failed 覆盖旧省市，且不依赖遗留时间列', function(){
  var scope=postLocationTestScope();
  var pending=scope.buildPostLocationHtml({ip_region_status:'pending',ip_province:'广东',_contentMeta:{ip_city:'深圳'}});
  assert.match(pending,/解析中/);assert.doesNotMatch(pending,/广东|深圳/);
  var failed=scope.buildPostLocationHtml({ip_region_status:'failed',ip_region_text:'浙江 湖州'});
  assert.match(failed,/未知/);assert.doesNotMatch(failed,/浙江|湖州/);
});

test('3. 新帖子创建时写入 ip_lookup_started_at', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf('ip_lookup_started_at') >= 0, 'server.js must set ip_lookup_started_at');
  // 确保 pending 状态时设置了 ip_lookup_started_at
  var createIdx = s.indexOf("app.post('/api/post/create'");
  var createSection = s.slice(createIdx, s.indexOf("app.post('/api/location/reverse'", createIdx));
  assert.ok(/ip_lookup_started_at:\s*ipLookupStartedAt/.test(createSection), 'POST /api/post/create must persist the actual lookup start timestamp');
});

test('4. 解析成功显示省份+城市', function(){
  var s = read('render-api/server.js');
  // resolveIpRegion 返回 province + city + text
  assert.ok(s.indexOf('ip_province') >= 0, 'server.js must save ip_province');
  assert.ok(s.indexOf('ip_city') >= 0, 'server.js must save ip_city');
  assert.ok(s.indexOf('ip_region_text') >= 0, 'server.js must save ip_region_text');
});

test('5. 解析失败显示未知并保存失败原因', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf('setIpRegionFailed') >= 0, 'server.js must have setIpRegionFailed helper');
  assert.ok(s.indexOf('ip_region_error') >= 0, 'server.js must save ip_region_error on failure');
  // 确保失败时 ip_region_text 设为 '未知'
  var failFn = s.slice(s.indexOf('async function setIpRegionFailed'), s.indexOf('async function setIpRegionFailed') + 300);
  assert.ok(failFn.indexOf('未知') >= 0, 'setIpRegionFailed must set ip_region_text to 未知');
});

// 二、定位 JSON 泄漏修复
test('6. __user_info__ 标记在 SYSTEM_MARKERS 中，被 /api/feed 排除', function(){
  var s = read('render-api/server.js');
  assert.ok(s.indexOf("'__user_info__'") >= 0, '__user_info__ must be in SYSTEM_MARKERS');
});

test('7. looksLikeSystemTelemetry 在前后端均存在并检测定位 JSON', function(){
  var serverJs = read('render-api/server.js');
  var coreJs = read('js/core.js');
  assert.ok(serverJs.indexOf('function looksLikeSystemTelemetry') >= 0, 'server.js must have looksLikeSystemTelemetry');
  assert.ok(coreJs.indexOf('function looksLikeSystemTelemetry') >= 0, 'core.js must have looksLikeSystemTelemetry');
  // 检测 page_load_id 等定位字段
  assert.ok((serverJs.indexOf('page_load_id') >= 0 && serverJs.indexOf('resolved_address') >= 0) ||
    (coreJs.indexOf('page_load_id') >= 0 && coreJs.indexOf('resolved_address') >= 0),
    'looksLikeSystemTelemetry must detect page_load_id + resolved_address');
});

test('8. /api/feed 白名单过滤只允许正常帖子 media_type', function(){
  var s = read('render-api/server.js');
  var feedSection = s.slice(s.indexOf("app.get('/api/feed'"), s.indexOf('// ===================== 照片墙'));
  assert.ok(feedSection.indexOf('media_type.is.null') >= 0, '/api/feed must whitelist null media_type');
  assert.ok(feedSection.indexOf('media_type.eq.') >= 0, '/api/feed must whitelist legacy empty media_type');
  assert.ok(feedSection.indexOf('media_type.in.') >= 0, '/api/feed must whitelist normal media_types');
  assert.ok(feedSection.indexOf('looksLikeSystemTelemetry') >= 0, '/api/feed must filter telemetry content');
});

// 三、缓存升级
test('9. 缓存版本已从 v6 升级到 v7', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('xtj_feed_cache_v8') >= 0, 'v8 must invalidate cover-only Feed caches after attachment hydration changes');
  assert.ok(s.indexOf('xtj_feed_cache_v6') === -1, 'old cache version v6 must be removed');
});

// 四、不修改底部四大 Dock
test('10. 底部四大 Dock HTML 未被修改', function(){
  var html = read('index.html');
  // 确保四个 Dock 按钮都存在
  var dockBtns = ['帖子', '聊天', 'AI', '我的'];
  dockBtns.forEach(function(label) {
    assert.ok(html.indexOf(label) >= 0, 'index.html must keep Dock button: ' + label);
  });
});

console.log('\n=== Avatar & Photo Wall Regression Guards ===');
test('renderAvatarContent 统一函数存在', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('function renderAvatarContent(') >= 0, 'renderAvatarContent function must exist');
});
test('getAvatarHtml 使用 data-user-name 属性', function(){
  var s = read('js/core.js');
  var fnStart = s.indexOf('function getAvatarHtml(');
  var fnEnd = s.indexOf('function getPostFilterUserAvatar', fnStart);
  var fn = s.slice(fnStart, fnEnd > 0 ? fnEnd : fnStart + 2000);
  assert.ok(fn.indexOf('data-user-name=') >= 0, 'getAvatarHtml must use data-user-name attribute');
  // 不再解析 onclick 获取用户名
  assert.ok(fn.indexOf('renderAvatarContent(') >= 0, 'getAvatarHtml must call renderAvatarContent');
});
test('getAvatarHtml img 包含 onerror 兜底', function(){
  var s = read('js/core.js');
  var fn = s.slice(s.indexOf('function renderAvatarContent('), s.indexOf('function renderAvatarContent(') + 1200);
  assert.ok(fn.indexOf('onerror=') >= 0, 'renderAvatarContent must have onerror fallback');
  assert.ok(fn.indexOf('avatar-fallback') >= 0, 'renderAvatarContent must have fallback class');
});
test('批量头像请求后写入 localStorage', function(){
  var s = read('js/core.js');
  var fnStart = s.indexOf('var resp = await fetch(API_BASE + \'/api/avatar/batch\'');
  var fnEnd = s.indexOf('function getAvatarHtml', fnStart);
  var fn = s.slice(fnStart, fnEnd > 0 ? fnEnd : fnStart + 1500);
  assert.ok(fn.indexOf('writeAvatarCacheToStorage') >= 0, 'batch avatar must write to localStorage');
});
test('hydrateDockChatAvatars 也写入 localStorage', function(){
  var s = read('js/core.js');
  var fnStart = s.indexOf('function hydrateDockChatAvatars(');
  var fnEnd = s.indexOf('function getDockChatCacheKey', fnStart);
  var fn = s.slice(fnStart, fnEnd > 0 ? fnEnd : fnStart + 2500);
  assert.ok(fn.indexOf('writeAvatarCacheToStorage') >= 0, 'hydrateDockChatAvatars must write to localStorage');
});
test('后台头像DOM替换使用 data-user-name 而非 onclick 解析', function(){
  var s = read('js/core.js');
  var fnStart = s.indexOf('var username = avatarEl.getAttribute');
  var fn = s.slice(fnStart, fnStart + 1200);
  assert.ok(fn.indexOf('data-user-name') >= 0, 'background avatar replacement must use data-user-name');
  assert.ok(fn.indexOf('renderAvatarContent(') >= 0, 'background avatar replacement must use renderAvatarContent');
});
test('照片墙 fetchPhotoPage 超时从15秒改为10秒', function(){
  var s = read('js/photo-wall/data.js');
  assert.ok(s.indexOf('10000') >= 0, 'fetchPhotoPage timeout must be 10000ms');
  assert.ok(s.indexOf('15000') === -1, 'fetchPhotoPage must not use 15000ms timeout');
});
test('照片墙 loadPhotoWallData 使用 stale-while-revalidate', function(){
  var s = read('js/photo-wall/data.js');
  assert.ok(s.indexOf('stale-while-revalidate') >= 0, 'loadPhotoWallData must have stale-while-revalidate comment');
  // 立即展示本地缓存
  assert.ok(s.indexOf('loadLocalPhotoWallData()') >= 0, 'must call loadLocalPhotoWallData');
  // 缓存存在时立即渲染
  assert.ok(s.indexOf('renderPhotoWallWithoutReload') >= 0 || s.indexOf('renderPhotoWall') >= 0, 'must render cached data immediately');
});
test('照片墙云端请求失败时保留缓存', function(){
  var s = read('js/photo-wall/data.js');
  var catchStart = s.indexOf('catch (err) {');
  var catchBlock = s.slice(catchStart, catchStart + 600);
  assert.ok(catchBlock.indexOf('window.photoWallData = mergePhotoLists(local, [])') >= 0, 'must keep cache on failure');
});
test('照片墙合并时按 id/cloudId 去重', function(){
  var s = read('js/photo-wall/data.js');
  assert.ok(s.indexOf('function mergePhotoLists') >= 0 && s.indexOf('map.has(identity)') >= 0 && s.indexOf('cloudId') >= 0, 'must deduplicate by id/cloudId');
  assert.ok(s.indexOf('Tombstones must therefore reject stale cloud') >= 0, 'must have deduplication comment');
});

console.log('\n=== Photo Wall Init Guards ===');
test('initPhotoWall 不在成功前设置 initialized=true', function(){
  var s = read('js/photo-wall/photo-wall.js');
  var lines = s.split('\n');
  var initLine = -1, renderLine = -1, initTrueLine = -1;
  for (var i = 0; i < lines.length; i++) {
    if (lines[i].indexOf('window.initPhotoWall') >= 0 && initLine < 0) initLine = i;
    if (lines[i].indexOf('renderPhotoWall') >= 0 && renderLine < 0) renderLine = i;
    if (lines[i].indexOf('initialized = true') >= 0 && initTrueLine < 0) initTrueLine = i;
  }
  // initialized = true must be inside the function body, AFTER renderPhotoWall succeeds
  assert.ok(initTrueLine > renderLine, 'initialized=true must be after renderPhotoWall, found at line ' + (initTrueLine + 1) + ' but renderPhotoWall at ' + (renderLine + 1));
  // initialized = true must NOT be at module level (before the function definition)
  assert.ok(initTrueLine > initLine, 'initialized=true must be inside function, not at module level');
  assert.ok(s.indexOf('initializingPromise') >= 0, 'must have initializingPromise for dedup');
  assert.ok(s.indexOf('initialized = false') >= 0, 'must reset initialized on failure');
});
test('initPhotoWall 错误时显示重新加载按钮', function(){
  var s = read('js/photo-wall/photo-wall.js');
  assert.ok(s.indexOf('重新加载') >= 0, 'must show retry button on error');
  assert.ok(s.indexOf('window.initPhotoWall(true)') >= 0, 'must call initPhotoWall(true) on retry');
});
test('renderPhotoWall 错误时显示重新加载按钮', function(){
  var s = read('js/photo-wall/render.js');
  assert.ok(s.indexOf('重新加载') >= 0 && s.indexOf('window.initPhotoWall(true)') >= 0, 'renderPhotoWall error must have retry button');
});
test('Dock 打开照片墙有自动兜底检查', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('auto-fallback') >= 0 || s.indexOf('自动兜底') >= 0, 'must have auto-fallback check');
  assert.ok(s.indexOf('photoGrid') >= 0 && s.indexOf('children.length') >= 0, 'must check grid children');
});
test('fetchPhotoPage 支持 timeoutMs 参数', function(){
  var s = read('js/photo-wall/data.js');
  assert.ok(s.indexOf('function fetchPhotoPage(pageIndex, timeoutMs') >= 0, 'fetchPhotoPage must accept timeoutMs');
  assert.ok(s.indexOf('hasCache ? 10000 : 25000') >= 0, 'must use 25s first load, 10s cached');
});
test('Dock 调用链 sequence: ensurePhotoWallLoaded → initPhotoWall', function(){
  var s = read('js/core.js');
  assert.ok(s.indexOf('ensurePhotoWallLoaded()') >= 0 && s.indexOf('initPhotoWall') >= 0, 'must call ensurePhotoWallLoaded then initPhotoWall');
});

console.log('\n=== Results ===');
console.log('  Passed: ' + passed); console.log('  Failed: ' + failed);
if (failed) process.exit(1);
