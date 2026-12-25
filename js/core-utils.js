/** Shared window utils — loaded before core.js */

// Optional hardware feedback.
// - Android/Chromium: uses navigator.vibrate() with distinct selection/impact/success patterns.
// - iPhone Safari (iOS 18+ / 26.5+): Apple WebKit never implemented navigator.vibrate(), but
//   native <input type="checkbox" switch> plays a crisp Taptic Engine tick when toggled by a
//   real user tap (direct switch or transparent <label> wired to a single rendered native switch).
//   Global Dock elements are never touched.
(function () {
    if (window.XTJHaptics) return;
    var key = 'xtj_haptics', preference = null, lastPulse = -Infinity, activeUntil = 0, suspended = false;
    var lastDirectTapAt = -Infinity, inDirectTapTurn = false;
    var SWITCH_ID = 'xtj-ios-haptic-switch';
    var LABEL_ID = 'xtj-ios-haptic-label';
    var OVERLAY_CLASS = 'xtj-haptic-overlay';
    var HOST_CLASS = 'xtj-haptic-host';
    var IOS_NATIVE_SWITCH_SELECTOR = [
        '#panelProfile .profile-switch input[type="checkbox"]',
        '#postFilterPanel #postOnlyMine',
        '.grp-info-row.is-switch input[type="checkbox"]'
    ].join(',');
    var IOS_TAP_OVERLAY_SELECTOR = [
        '.like-btn',
        '#ppLikeBtn',
        '.inline-comment-box button.btn-primary',
        '#commBtn',
        '#ppCommentSend',
        '.action-btn[onclick^="openComment("]',
        '.action-btn.pin',
        '.comment-reply-btn',
        '#pubBtn',
        '.publish-footer .file-label.compose-tool',
        '#photoUploadBtn',
        '#pwStartUploadBtn',
        '#pwUploadReselectBtn',
        '#pwUploadResultRetry',
        '#pwAlbumToggle',
        '#ppDownloadBtn',
        '#ppOriginalBtn',
        // 照片预览：左右切换 / 缩放 / 删除 / 信息 / 分享 / 旋转
        '#ppPrevBtn',
        '#ppNextBtn',
        '#ppZoomInBtn',
        '#ppZoomOutBtn',
        '#ppDeleteBtn',
        '#ppInfoBtn',
        '#ppShareBtn',
        '#ppRotateBtn',
        // 帖子三点菜单：触发器与菜单项
        '.post-tools-trigger',
        '.post-tools-menu [role="menuitem"]',
        '#xtjHapticsBtn',
        '#xtjMediaSaveDataBtn',
        '#themeToggle',
        '#postFilterPanel .pfp-seg button',
        '#delBtn',
        '#ppConfirmOkBtn',
        '.post-vis-save',
        '#aiPlusBtn',
        '#aiPlusPanelShell .ai-panel-row',
        '#aiPlusPanelShell .ai-network-rail button[data-network-mode]',
        '#aiSelectPopup [role="option"]',
        '#aiChatSendBtn',
        '#aiChatPauseBtn',
        '#aiChatVoiceBtn',
        '#aiChatNewBtn',
        '.ai-chat-hist-btn',
        '#dtSendBtn',
        '#dtPauseBtn',
        '.ai-dm-drawer-action',
        '#dockChatSendBtn',
        '#dockChatImgBtn',
        '#chatFlashSendBtn',
        '#groupSendBtn',
        '.grp-icon-btn[data-grp="image"]',
        '.chat-reaction-pick',
        '.chat-reaction-chip',
        // 群聊 / 聊天工具栏
        '.grp-create-btn',
        '#groupChatInfoBtn',
        '#groupAnnounceBar',
        '#groupJumpLatest',
        '#dockChatRelationshipAction',
        '#chatMessageContextClose',
        '#dockChatOrigBtn',
        '#chatVoiceButton',
        '#chatVoiceCancel',
        // 上传流程
        '#pwUploadSheetClose',
        '#pwUploadProgressCancel',
        '#pwUploadResultClose',
        '#pwUploadResultRefreshBtn',
        // 个人页
        '#profilePostsMoreBtn',
        '#profileViewsMoreBtn',
        '#profileLikesMoreBtn',
        '#profileCommentsMoreBtn',
        '#xtjAiMemoryBtn',
        '#profileSettingsRetry',
        '.profile-detail-switch-btn',
        '.profile-detail-logout-btn',
        '.profile-detail-deactivate-btn',
        '#upcMsgBtn',
        // 弹层关闭 / 取消
        '.stat-close-btn',
        '.photo-preview-close',
        '.pp-info-modal-close',
        '#ivClose',
        '.post-stats-close',
        '.report-modal-close',
        // 登录注册
        '#loginSubmitBtn',
        '#registerSubmitBtn',
        '.af-link',
        // 公告 / 举报
        '.announcement-tab',
        '.announcement-admin-btn',
        '.announcement-back-btn',
        '#reportRecordsToggleBtn',
        '.report-type-tab',
        '.report-reason-btn',
        // 桌面 AI
        '#dtBackBtn',
        '#dtNewChatBtn',
        '#dtDeleteChatBtn',
        '#dtFileBtn',
        '.ai-new-content',
        '#aiSiteSearchBack',
        // 顶栏与导航图标（公告/举报/筛选/AI工具/账号/支持）
        '#announcementBtn',
        '.report-btn',
        '.filter-toggle-btn',
        '#aiToolsBtn',
        '#aiToolsMenu button',
        '.nav-account-profile',
        '.nav-account-logout',
        '#authorSupportButton',
        '#authorSupportClose',
        // 帖子筛选、发帖定位与帖子内交互
        '.pfp-clear',
        '#postUserFilterReset',
        '.post-user-chip',
        '.post-location-btn',
        '.post-location-no-btn',
        '.post-location-remove',
        '.post-content-toggle',
        '.post-all-comments',
        /* 2026-12-06 帖子板块 P0-6：这两个选择器写错了，真实类名是 .comment-del-btn /
           .post-media-cell.post-image-failed（原来这两类按钮拿不到 iOS 触感遮罩）。 */
        '.comment-del-btn',
        '.post-media-cell.post-image-failed',
        '.post-share-copy',
        '.post-share-close',
        '.post-vis-option',
        '.back-btn',
        // 聊天与群聊操作
        '.chat-conversation-trigger',
        '.chat-feature-button',
        '.chat-jump-latest',
        '.chat-social-close',
        '.cfp-x',
        '.grp-back-btn',
        '.grp-action-btn',
        '.grp-sheet-close',
        // 照片墙与个人页/举报
        '.photo-wall-btn',
        '.photo-wall-upload-btn',
        '.profile-row-action',
        '.report-view-tab',
        '.report-submit-btn',
        // 小猫 AI 菜单关闭、三点、抽屉、消息操作、思考展开、历史会话按钮、重试与追问
        '.ai-menu-close',
        '.ai-select-pop-close',
        '.ai-chat-more-btn',
        '.ai-chat-more-menu button',
        '.ai-msg-action',
        '.ai-thinking-toggle',
        '.ai-conv-page-close',
        '.ai-conv-open',
        '.ai-conv-rename',
        '.ai-conv-export',
        '.ai-conv-del',
        '.ai-tool-retry-btn',
        '.ai-continue-btn',
        '.ai-followup-chip',
        '.ai-copy-code-btn',
        '.is-selected'
    ].join(',');
    // Dock tab buttons need an explicit opt-in so the transparent overlay is allowed on
    // the tab itself while the dock bar / indicator / capsule / animation layers stay untouched.
    var IOS_DOCK_TAB_SELECTOR = '#dockBar .dock-tab, .dock-bar .dock-tab';
    var IOS_TAP_WITH_DOCK_SELECTOR = IOS_TAP_OVERLAY_SELECTOR + ',' + IOS_DOCK_TAB_SELECTOR;
    var iosSwitchEl = null, iosLabelEl = null, domObserver = null, motionObserver = null, scanRaf = 0, captureBound = false;

    try { preference = localStorage.getItem(key); } catch (_) {}

    function nativeHapticBridge() {
        try {
            return window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.xtjHaptic;
        } catch (_) { return null; }
    }
    function supportsNativeHaptic() {
        return !!nativeHapticBridge();
    }
    function supportsVibrate() {
        return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
    }
    function supportsIosSwitch() {
        if (supportsVibrate()) return false;
        if (typeof navigator === 'undefined' || typeof document === 'undefined' || typeof document.createElement !== 'function') return false;
        var ua = String(navigator.userAgent || '');
        if (!/(iPhone|iPod)/i.test(ua)) return false;
        var osMatch = ua.match(/OS\s+(\d+)(?:_(\d+))?/i);
        if (osMatch) {
            var major = parseInt(osMatch[1], 10);
            var minor = parseInt(osMatch[2] || '0', 10);
            return major >= 18 || (major === 17 && minor >= 4);
        }
        var verMatch = ua.match(/Version\/(\d+)(?:\.(\d+))?/i);
        if (verMatch) {
            var vMajor = parseInt(verMatch[1], 10);
            var vMinor = parseInt(verMatch[2] || '0', 10);
            return vMajor >= 18 || (vMajor === 17 && vMinor >= 4);
        }
        return false;
    }
    function mode() {
        if (supportsNativeHaptic()) return 'native';
        if (supportsVibrate()) return 'vibrate';
        if (supportsIosSwitch()) return 'ios-switch';
        return 'none';
    }
    function supported() { return mode() !== 'none'; }
    function enabled() {
        if (!supported() || preference === 'off') return false;
        if (preference === 'on') return true;
        return document.documentElement.getAttribute('data-xtj-motion') !== 'off' &&
            !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    }

    function applyHiddenSwitchStyle(node, isSwitch) {
        if (!node || !node.style) return;
        node.style.position = 'fixed';
        node.style.top = '50%';
        node.style.left = '0';
        node.style.width = '1px';
        node.style.height = '1px';
        node.style.margin = '0';
        node.style.padding = '0';
        node.style.border = '0';
        node.style.opacity = '0';
        node.style.pointerEvents = 'none';
        node.style.zIndex = '-1';
        if (isSwitch) {
            node.style.appearance = 'auto';
            node.style.webkitAppearance = 'auto';
        }
    }

    function ensureIosSwitchNodes() {
        if (typeof document === 'undefined' || !document.body || typeof document.createElement !== 'function') return null;
        if (!iosSwitchEl || !iosSwitchEl.isConnected) {
            iosSwitchEl = document.getElementById(SWITCH_ID);
            if (!iosSwitchEl) {
                iosSwitchEl = document.createElement('input');
                iosSwitchEl.id = SWITCH_ID;
                iosSwitchEl.type = 'checkbox';
                iosSwitchEl.setAttribute('switch', '');
                iosSwitchEl.tabIndex = -1;
                iosSwitchEl.setAttribute('aria-hidden', 'true');
                iosSwitchEl.className = 'xtj-ios-haptic-switch';
                applyHiddenSwitchStyle(iosSwitchEl, true);
                var swallow = function(ev) { ev.stopPropagation(); };
                iosSwitchEl.addEventListener('click', swallow);
                iosSwitchEl.addEventListener('input', swallow);
                iosSwitchEl.addEventListener('change', function(ev) {
                    ev.stopPropagation();
                    lastPulse = performance.now();
                    inDirectTapTurn = false;
                });
                document.body.appendChild(iosSwitchEl);
            }
        }
        if (!iosLabelEl || !iosLabelEl.isConnected) {
            iosLabelEl = document.getElementById(LABEL_ID);
            if (!iosLabelEl) {
                iosLabelEl = document.createElement('label');
                iosLabelEl.id = LABEL_ID;
                iosLabelEl.setAttribute('for', SWITCH_ID);
                iosLabelEl.tabIndex = -1;
                iosLabelEl.setAttribute('aria-hidden', 'true');
                iosLabelEl.className = 'xtj-ios-haptic-label';
                applyHiddenSwitchStyle(iosLabelEl, false);
                iosLabelEl.addEventListener('click', function(ev) { ev.stopPropagation(); });
                document.body.appendChild(iosLabelEl);
            }
        }
        if (!captureBound && typeof document.addEventListener === 'function') {
            captureBound = true;
            document.addEventListener('click', function(ev) {
                if (!ev || !ev.isTrusted || !ev.target) return;
                var target = ev.target;
                var isDirect = false;
                if (target.classList && target.classList.contains(OVERLAY_CLASS)) {
                    isDirect = true;
                } else if (target.tagName === 'INPUT' && target.type === 'checkbox' && target.id !== SWITCH_ID && target.hasAttribute('switch')) {
                    isDirect = true;
                } else if (typeof target.closest === 'function') {
                    var lbl = target.closest('label');
                    if (lbl && lbl.id !== LABEL_ID && typeof lbl.querySelector === 'function' && lbl.querySelector('input[type="checkbox"][switch]')) {
                        isDirect = true;
                    }
                }
                if (isDirect) {
                    lastDirectTapAt = performance.now();
                    if (typeof setTimeout === 'function') {
                        inDirectTapTurn = true;
                        setTimeout(function() { inDirectTapTurn = false; }, 0);
                    }
                }
            }, true);
        }
        return { sw: iosSwitchEl, label: iosLabelEl };
    }

    function isDockOrUnsafeHost(el, allowDockTab) {
        if (!el || el.nodeType !== 1) return true;
        var tag = el.tagName;
        if (tag === 'LABEL' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return true;
        if (typeof el.closest === 'function') {
            if (el.closest('label')) return true;
            // Only the tab buttons themselves may opt into a transparent Taptic overlay, and only
            // when the caller explicitly opts in for a real .dock-tab. The dock bar container,
            // liquid indicator, capsule and animation layers can never receive an overlay.
            if (el.closest('#dockBar, .dock-bar, .desktop-sidebar')) {
                var isRealDockTab = allowDockTab && tag === 'BUTTON' && el.classList &&
                    el.classList.contains('dock-tab');
                if (!isRealDockTab) return true;
            }
        }
        return false;
    }

    function findDirectOverlay(el) {
        if (!el || !el.children) return null;
        for (var i = 0; i < el.children.length; i++) {
            var child = el.children[i];
            if (child && child.classList && child.classList.contains(OVERLAY_CLASS)) return child;
        }
        return null;
    }

    function ensureHapticHostPositioned(el) {
        if (!el || !el.style || typeof window === 'undefined' || typeof window.getComputedStyle !== 'function') return;
        if (typeof el.closest === 'function' && el.closest('#dockBar, .dock-bar, .desktop-sidebar')) return;
        try {
            if (window.getComputedStyle(el).position === 'static') {
                el.style.position = 'relative';
                el.setAttribute('data-xtj-haptic-pos', '1');
            }
        } catch (_) {}
    }

    function attach(el, options) {
        if (mode() !== 'ios-switch') return false;
        var alwaysOnIos = !!(options && options.alwaysOnIos);
        var allowDockTab = !!(options && options.allowDockTab);
        if (!alwaysOnIos && !enabled()) return false;
        if (isDockOrUnsafeHost(el, allowDockTab)) return false;
        if (!ensureIosSwitchNodes()) return false;
        var existing = findDirectOverlay(el);
        if (existing) {
            if (alwaysOnIos) existing.setAttribute('data-xtj-haptic-always', '1');
            ensureHapticHostPositioned(el);
            return true;
        }
        var ov = document.createElement('label');
        ov.className = OVERLAY_CLASS;
        ov.setAttribute('for', SWITCH_ID);
        ov.setAttribute('aria-hidden', 'true');
        if (alwaysOnIos) ov.setAttribute('data-xtj-haptic-always', '1');
        if (el.classList) el.classList.add(HOST_CLASS);
        el.appendChild(ov);
        ensureHapticHostPositioned(el);
        return true;
    }

    function enhanceSubtree(root) {
        if (mode() !== 'ios-switch' || !root || typeof root.querySelectorAll !== 'function') return;
        var isOn = enabled();
        ensureIosSwitchNodes();
        if (isOn) {
            var checkboxes = root.querySelectorAll(IOS_NATIVE_SWITCH_SELECTOR);
            for (var i = 0; i < checkboxes.length; i++) {
                var cb = checkboxes[i];
                if (!cb || (typeof cb.closest === 'function' && cb.closest('#dockBar, .dock-bar, .desktop-sidebar'))) continue;
                if (!cb.hasAttribute('switch')) cb.setAttribute('switch', '');
                if (cb.getAttribute('data-xtj-native-switch') !== '1') cb.setAttribute('data-xtj-native-switch', '1');
            }
            var targets = root.querySelectorAll(IOS_TAP_WITH_DOCK_SELECTOR);
            for (var j = 0; j < targets.length; j++) {
                var target = targets[j];
                var isDockTab = !!(target.classList && target.classList.contains('dock-tab'));
                attach(target, target.id === 'xtjHapticsBtn' ? { alwaysOnIos: true } : (isDockTab ? { allowDockTab: true } : null));
            }
            if (root.matches && root.matches(IOS_TAP_WITH_DOCK_SELECTOR)) {
                var isDockRoot = !!(root.classList && root.classList.contains('dock-tab'));
                attach(root, root.id === 'xtjHapticsBtn' ? { alwaysOnIos: true } : (isDockRoot ? { allowDockTab: true } : null));
            }
        } else {
            var hapticsBtn = typeof document.getElementById === 'function' ? document.getElementById('xtjHapticsBtn') : null;
            if (hapticsBtn && !hapticsBtn.disabled) attach(hapticsBtn, { alwaysOnIos: true });
        }
    }

    function teardownIosDom(keepAlways) {
        if (typeof document === 'undefined' || typeof document.querySelectorAll !== 'function') return;
        var checkboxes = document.querySelectorAll('input[data-xtj-native-switch="1"]');
        for (var i = 0; i < checkboxes.length; i++) {
            checkboxes[i].removeAttribute('switch');
            checkboxes[i].removeAttribute('data-xtj-native-switch');
        }
        var selector = keepAlways
            ? '.' + OVERLAY_CLASS + ':not([data-xtj-haptic-always="1"])'
            : '.' + OVERLAY_CLASS;
        var overlays = document.querySelectorAll(selector);
        for (var j = 0; j < overlays.length; j++) {
            var ov = overlays[j];
            var host = ov.parentNode;
            if (host) {
                host.removeChild(ov);
                if (host.classList && !findDirectOverlay(host)) {
                    host.classList.remove(HOST_CLASS);
                    if (host.getAttribute && host.getAttribute('data-xtj-haptic-pos') === '1') {
                        host.removeAttribute('data-xtj-haptic-pos');
                        if (host.style) host.style.position = '';
                    }
                }
            }
        }
        if (!keepAlways) {
            if (iosLabelEl && iosLabelEl.parentNode) iosLabelEl.parentNode.removeChild(iosLabelEl);
            if (iosSwitchEl && iosSwitchEl.parentNode) iosSwitchEl.parentNode.removeChild(iosSwitchEl);
            iosLabelEl = null;
            iosSwitchEl = null;
        }
    }

    var pendingScanRoots = [];
    var pendingFullScan = false;
    function scheduleScan(root) {
        if (mode() !== 'ios-switch' || !enabled()) return;
        if (root && root !== document.body && !pendingFullScan) {
            if (pendingScanRoots.length < 20) {
                if (pendingScanRoots.indexOf(root) === -1) pendingScanRoots.push(root);
            } else {
                pendingFullScan = true;
                pendingScanRoots.length = 0;
            }
        } else {
            pendingFullScan = true;
            pendingScanRoots.length = 0;
        }
        if (scanRaf) return;
        var raf = typeof window.requestAnimationFrame === 'function' ? window.requestAnimationFrame : function(cb) { return setTimeout(cb, 16); };
        scanRaf = raf(function() {
            scanRaf = 0;
            var full = pendingFullScan;
            var roots = pendingScanRoots.slice();
            pendingFullScan = false;
            pendingScanRoots.length = 0;
            if (mode() !== 'ios-switch' || !enabled() || !document.body) return;
            if (full) {
                enhanceSubtree(document.body);
                return;
            }
            for (var ri = 0; ri < roots.length; ri++) {
                var target = roots[ri];
                if (!target || target.isConnected === false) continue;
                enhanceSubtree(target);
            }
        });
    }

    function syncIosDom() {
        var rootEl = document.documentElement;
        var currentMode = mode();
        var isOn = currentMode === 'ios-switch' && enabled();
        if (rootEl && typeof rootEl.setAttribute === 'function') {
            if (isOn) rootEl.setAttribute('data-xtj-haptics', 'ios-switch');
            else if (typeof rootEl.removeAttribute === 'function') rootEl.removeAttribute('data-xtj-haptics');
        }
        if (currentMode !== 'ios-switch') {
            if (domObserver) { domObserver.disconnect(); domObserver = null; }
            teardownIosDom(false);
            return;
        }
        if (!document.body) return;
        if (isOn) {
            enhanceSubtree(document.body);
            if (!domObserver && typeof MutationObserver === 'function') {
                domObserver = new MutationObserver(function(records) {
                    for (var i = 0; i < records.length; i++) {
                        var r = records[i];
                        if (r.addedNodes && r.addedNodes.length) {
                            for (var k = 0; k < r.addedNodes.length; k++) {
                                var n = r.addedNodes[k];
                                if (!n || n.nodeType !== 1) continue;
                                if (n.id === SWITCH_ID || n.id === LABEL_ID) continue;
                                if (n.classList && (n.classList.contains(OVERLAY_CLASS) || n.classList.contains('ai-ink') || n.classList.contains('ai-stream-cursor'))) continue;
                                scheduleScan(n);
                            }
                        }
                        if (r.removedNodes && r.removedNodes.length) {
                            for (var m = 0; m < r.removedNodes.length; m++) {
                                var rem = r.removedNodes[m];
                                if (rem && rem.nodeType === 1 && rem.classList && rem.classList.contains(OVERLAY_CLASS)) {
                                    scheduleScan(document.body);
                                    return;
                                }
                            }
                        }
                    }
                });
                domObserver.observe(document.body, { childList: true, subtree: true });
            }
        } else {
            if (domObserver) { domObserver.disconnect(); domObserver = null; }
            teardownIosDom(true);
            ensureIosSwitchNodes();
            var hapticsBtn = typeof document.getElementById === 'function' ? document.getElementById('xtjHapticsBtn') : null;
            if (hapticsBtn && !hapticsBtn.disabled) attach(hapticsBtn, { alwaysOnIos: true });
        }
    }

    function setButtonText(btn, text) {
        if (!btn) return;
        var overlay = findDirectOverlay(btn);
        if (!overlay) { btn.textContent = text; return; }
        var children = Array.prototype.slice.call(btn.childNodes);
        for (var i = 0; i < children.length; i++) {
            if (children[i] !== overlay) btn.removeChild(children[i]);
        }
        btn.insertBefore(document.createTextNode(String(text)), overlay);
    }

    function setButtonHtml(btn, html) {
        if (!btn) return;
        var overlay = findDirectOverlay(btn);
        if (!overlay) { btn.innerHTML = html; return; }
        var children = Array.prototype.slice.call(btn.childNodes);
        for (var i = 0; i < children.length; i++) {
            if (children[i] !== overlay) btn.removeChild(children[i]);
        }
        var tmp = document.createElement('template');
        tmp.innerHTML = String(html);
        var stale = tmp.content.querySelectorAll('.' + OVERLAY_CLASS);
        for (var j = 0; j < stale.length; j++) {
            if (stale[j].parentNode) stale[j].parentNode.removeChild(stale[j]);
        }
        btn.insertBefore(tmp.content, overlay);
    }

    function stop() {
        if (activeUntil > performance.now() && supportsVibrate()) {
            try { navigator.vibrate(0); } catch (_) {}
        }
        activeUntil = 0;
    }

    function isTextInputFocused() {
        var ae = typeof document !== 'undefined' ? document.activeElement : null;
        if (!ae || ae.nodeType !== 1) return false;
        if (ae.isContentEditable) return true;
        var tag = String(ae.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA') return true;
        if (tag === 'INPUT') {
            var t = String(ae.type || 'text').toLowerCase();
            return t !== 'checkbox' && t !== 'radio' && t !== 'button' && t !== 'submit' && t !== 'reset' && t !== 'range' && t !== 'file' && t !== 'color';
        }
        return false;
    }

    function play(kind, options) {
        if (!enabled() || suspended || document.hidden) return false;
        if (!supportsNativeHaptic() && navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
        var isMilestone = !!(options && options.milestone);
        var pattern;
        if (kind === 'selection') pattern = isMilestone ? 14 : 6;
        else if (kind === 'impact') pattern = isMilestone ? 12 : 10;
        else if (kind === 'success') pattern = isMilestone ? [16, 42, 22] : [12, 35, 16];
        else return false;
        var now = performance.now();
        // Never queue delayed pulses or restart the motor on every drag frame.
        if (now - lastPulse < 80) return false;
        if (supportsNativeHaptic()) {
            try {
                nativeHapticBridge().postMessage({ kind: kind, milestone: isMilestone });
                lastPulse = now;
                activeUntil = now + 20;
                return true;
            } catch (_) { return false; }
        }
        if (supportsVibrate()) {
            try {
                if (!navigator.vibrate(pattern)) return false;
                lastPulse = now;
                activeUntil = now + (Array.isArray(pattern) ? pattern.reduce(function(sum, ms) { return sum + ms; }, 0) : pattern);
                return true;
            } catch (_) { return false; }
        }
        if (supportsIosSwitch()) {
            // Direct tap on an overlay <label> or native [switch] already fires Taptic Engine natively.
            if (inDirectTapTurn || now - lastDirectTapAt < 80) {
                lastPulse = now;
                return false;
            }
            // ★ 2026-12-07：用户正在输入框打字（键盘展开）时，绝不能触发隐藏 <label>.click()，
            //   否则 iOS Safari 会把焦点切给隐藏 switch 导致输入法键盘瞬间收起打断打字。
            if (isTextInputFocused()) return false;
            var nodes = ensureIosSwitchNodes();
            if (!nodes || !nodes.label) return false;
            try {
                nodes.label.click();
                lastPulse = now;
                activeUntil = now + 20;
                return true;
            } catch (_) { return false; }
        }
        return false;
    }

    function setEnabled(value) {
        preference = value ? 'on' : 'off';
        try { localStorage.setItem(key, preference); } catch (_) {}
        if (!value) stop();
        syncIosDom();
        window.dispatchEvent(new Event('xtj-haptics-change'));
    }

    window.addEventListener('storage', function(event) {
        if (event.key !== key && event.key !== null) return;
        preference = event.key === null ? null : event.newValue;
        if (!enabled()) stop();
        syncIosDom();
        window.dispatchEvent(new Event('xtj-haptics-change'));
    });
    window.addEventListener('pagehide', function() { suspended = true; stop(); });
    window.addEventListener('pageshow', function() { suspended = false; syncIosDom(); });
    document.addEventListener('visibilitychange', function() { if (document.hidden) stop(); });

    // Android 兜底：给尚未接入 play() 的次要按钮补一次轻反馈。
    // 只处理真实用户点击；已有专属 play() 的元素、取消类操作、禁用态一律跳过，
    // 因此不会重复震动，也不会破坏「取消/失败/重复选择必须静默」的既有契约。
    var GENERIC_TAP_SELECTOR = [
        '.grp-create-btn', '#groupChatInfoBtn', '#groupAnnounceBar', '#groupJumpLatest',
        '#dockChatRelationshipAction', '#chatMessageContextClose', '#dockChatOrigBtn',
        '#chatVoiceButton', '#chatVoiceCancel',
        '#pwUploadSheetClose', '#pwUploadProgressCancel', '#pwUploadResultClose', '#pwUploadResultRefreshBtn',
        '#profilePostsMoreBtn', '#profileViewsMoreBtn', '#profileLikesMoreBtn', '#profileCommentsMoreBtn',
        '#xtjAiMemoryBtn', '#profileSettingsRetry',
        '.profile-detail-switch-btn', '.profile-detail-logout-btn', '.profile-detail-deactivate-btn', '#upcMsgBtn',
        '.stat-close-btn', '.photo-preview-close', '.pp-info-modal-close', '#ivClose', '.post-stats-close', '.report-modal-close',
        '#loginSubmitBtn', '#registerSubmitBtn', '.af-link',
        '.announcement-tab', '.announcement-admin-btn', '.announcement-back-btn',
        '#reportRecordsToggleBtn', '.report-type-tab', '.report-reason-btn', '.report-view-tab', '.report-submit-btn',
        '#dtBackBtn', '#dtNewChatBtn', '#dtDeleteChatBtn', '#dtFileBtn', '.ai-new-content', '#aiSiteSearchBack',
        '#announcementBtn', '.report-btn', '.filter-toggle-btn', '#aiToolsBtn', '#aiToolsMenu button',
        '.nav-account-profile', '.nav-account-logout', '#authorSupportButton', '#authorSupportClose',
        '.pfp-clear', '#postUserFilterReset', '.post-user-chip',
        '.post-location-btn', '.post-location-no-btn', '.post-location-remove',
        '.post-content-toggle', '.post-all-comments', '.comment-delete-btn', '.post-image-retry',
        '.post-share-copy', '.post-share-close', '.post-vis-option', '.back-btn',
        '.chat-conversation-trigger', '.chat-feature-button', '.chat-jump-latest', '.chat-social-close', '.cfp-x',
        '.grp-back-btn', '.grp-action-btn', '.grp-sheet-close',
        '.photo-wall-btn', '.photo-wall-upload-btn', '.profile-row-action',
        '.ai-menu-close', '.ai-select-pop-close', '.ai-chat-more-btn', '.ai-chat-more-menu button',
        '.ai-msg-action', '.ai-thinking-toggle', '.ai-dm-drawer-action', '.ai-conv-page-close',
        '.ai-conv-open', '.ai-conv-rename', '.ai-conv-export', '.ai-conv-del', '.ai-tool-retry-btn',
        '.ai-continue-btn', '.ai-followup-chip', '.ai-copy-code-btn'
    ].join(',');
    // 取消类操作刻意保持静默：它们不是「有效操作」，震动会被误读为完成信号。
    var GENERIC_TAP_SILENT_SELECTOR = '.post-delete-cancel, .pp-confirm-cancel';
    if (typeof document.addEventListener === 'function') {
        document.addEventListener('click', function(ev) {
            if (!ev || !ev.isTrusted || !ev.target || typeof ev.target.closest !== 'function') return;
            var host = ev.target.closest(GENERIC_TAP_SELECTOR);
            if (!host || host.disabled || host.getAttribute('aria-disabled') === 'true') return;
            if (ev.target.closest(GENERIC_TAP_SILENT_SELECTOR)) return;
            // 已有专属 play() 的元素由其自身处理器负责，这里不重复触发。
            if (host.getAttribute('data-xtj-haptic-own') === '1') return;
            play('selection');
        }, true);
    }

    if (typeof window.matchMedia === 'function') {
        try {
            var rmQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
            if (rmQuery && typeof rmQuery.addEventListener === 'function') {
                rmQuery.addEventListener('change', syncIosDom);
            }
        } catch (_) {}
    }
    if (typeof MutationObserver === 'function' && document.documentElement && typeof document.documentElement.getAttribute === 'function' && document.documentElement.nodeType === 1) {
        try {
            motionObserver = new MutationObserver(syncIosDom);
            motionObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-xtj-motion'] });
        } catch (_) {}
    }
    if (typeof document.addEventListener === 'function') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', syncIosDom, { once: true });
        } else {
            syncIosDom();
        }
    }

    window.XTJHaptics = {
        supported: supported,
        mode: mode,
        enabled: enabled,
        setEnabled: setEnabled,
        play: play,
        stop: stop,
        attach: attach,
        refresh: function(root) { enhanceSubtree(root || document.body); },
        sync: syncIosDom,
        setButtonText: setButtonText,
        setButtonHtml: setButtonHtml
    };
}());

window.safeStorage = {
    set: function(key, value) {
        try { localStorage.setItem(key, String(value)); } catch(e) { console.warn('Storage set failed', e); }
    },
    get: function(key) {
        try { return localStorage.getItem(key); } catch(e) { return null; }
    },
    remove: function(key) {
        try { localStorage.removeItem(key); } catch(e) { console.warn('Storage remove failed', e); }
    }
};

/**
 * Network resilience helpers.
 * VPN/TUN/proxy (Clash etc.) can leave TCP half-open so fetch never settles;
 * without a timeout the feed skeleton spins forever.
 */
window.xtjCreateTimeoutSignal = function(timeoutMs) {
    var ms = Math.max(1000, Number(timeoutMs) || 15000);
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
        try { return AbortSignal.timeout(ms); } catch (e) {}
    }
    var controller = new AbortController();
    var timer = setTimeout(function() {
        try { controller.abort(); } catch (e) {}
    }, ms);
    if (controller.signal && typeof controller.signal.addEventListener === 'function') {
        controller.signal.addEventListener('abort', function() {
            clearTimeout(timer);
        }, { once: true });
    }
    return controller.signal;
};

window.xtjMergeAbortSignals = function(primary, secondary) {
    if (!primary) return secondary || null;
    if (!secondary) return primary;
    if (primary.aborted) return primary;
    if (secondary.aborted) return secondary;
    if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.any === 'function') {
        try { return AbortSignal.any([primary, secondary]); } catch (e) {}
    }
    var controller = new AbortController();
    // 任一信号触发时：先从两侧移除本监听（防残留），再中止合并控制器
    var handler = function() {
        try { primary.removeEventListener('abort', handler); } catch (e) {}
        try { secondary.removeEventListener('abort', handler); } catch (e) {}
        try { controller.abort(); } catch (e) {}
    };
    primary.addEventListener('abort', handler, { once: true });
    secondary.addEventListener('abort', handler, { once: true });
    return controller.signal;
};

/**
 * fetch with a hard timeout. Preserves caller AbortSignal when provided.
 */
window.xtjFetch = function(url, options, timeoutMs) {
    options = options || {};
    var ms = timeoutMs == null ? 15000 : timeoutMs;
    var timeoutSignal = window.xtjCreateTimeoutSignal(ms);
    var signal = window.xtjMergeAbortSignals(options.signal, timeoutSignal);
    return fetch(url, Object.assign({}, options, { signal: signal }));
};

/**
 * Race a promise against a timeout; reject with a named Error on timeout.
 */
window.xtjWithTimeout = function(promise, timeoutMs, label) {
    var ms = Math.max(1000, Number(timeoutMs) || 15000);
    var settled = false;
    return new Promise(function(resolve, reject) {
        var timer = setTimeout(function() {
            if (settled) return;
            settled = true;
            var err = new Error((label || 'request') + ' timeout after ' + ms + 'ms');
            err.name = 'TimeoutError';
            err.code = 'timeout';
            reject(err);
        }, ms);
        Promise.resolve(promise).then(function(value) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            resolve(value);
        }, function(err) {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            reject(err);
        });
    });
};


if (!window.throttleRAF) { window.throttleRAF = function(fn) {
    var ticking = false, args, ctx;
    return function() {
        args = arguments;
        ctx = this;
        if (!ticking) {
            ticking = true;
            requestAnimationFrame(function() {
                try {
                    fn.apply(ctx, args);
                } finally {
                    ticking = false;
                }
            });
        }
    };
}; }

// Gesture handling shared by the mobile Dock and the vertical workbench rail.
// Measurements happen at gesture start / resize; movement only writes one pose
// per frame. Native taps, keyboard clicks and the existing business handlers stay
// in charge of normal selection.
window.xtjInstallSelectionRail = function(options) {
    var rail = options.rail, indicator = options.indicator;
    if (!rail || !indicator) return null;
    if (rail.__xtjSelectionRail) return rail.__xtjSelectionRail;
    var lifetime = new AbortController(), gesture = null, frame = 0, suppressed = null, suspended = false;
    var liquidGlass = options.liquidGlass === true, glassTimer = 0;
    function hasWebglLens() {
        return !!(rail && rail.querySelector && rail.querySelector(':scope > .xtj-lg-lens-canvas'));
    }
    function pulseGlassLens(traveling) {
        if (!liquidGlass || hasWebglLens()) return;
        if (glassTimer) { clearTimeout(glassTimer); glassTimer = 0; }
        rail.setAttribute('data-glass-moving', '1');
        if (traveling) rail.setAttribute('data-glass-traveling', '1');
        glassTimer = setTimeout(function() {
            glassTimer = 0;
            if (!gesture && !hasWebglLens()) {
                rail.removeAttribute('data-glass-moving');
                rail.removeAttribute('data-glass-traveling');
            }
        }, 320);
    }
    function axis() { return typeof options.axis === 'function' ? options.axis() : options.axis || 'x'; }
    function measure() {
        var rect = rail.getBoundingClientRect();
        if (!rect.width || !rect.height) return null;
        var sizes = new Map([[rail,{w:rail.offsetWidth,h:rail.offsetHeight}]]);
        var useLayoutCoords = liquidGlass || rail.classList.contains('is-scroll-collapsed') || rail.classList.contains('is-scroll-expanding');
        var buttons = Array.from(rail.querySelectorAll(options.buttons)).map(function(button) {
            sizes.set(button,{w:button.offsetWidth,h:button.offsetHeight});
            if (useLayoutCoords && button.offsetParent === rail) {
                return { button: button, x: button.offsetLeft, y: button.offsetTop, w: button.offsetWidth, h: button.offsetHeight };
            }
            var bounds = button.getBoundingClientRect();
            return { button: button, x: bounds.left - rect.left, y: bounds.top - rect.top, w: bounds.width, h: bounds.height };
        }).filter(function(item) { return item.w > 0 && item.h > 0; });
        return buttons.length ? { rect: rect, buttons: buttons, axis: axis(), sizes:sizes } : null;
    }
    function selected(metrics) {
        var button = options.selected();
        var active = metrics.buttons.find(function(item) { return item.button === button; }) || metrics.buttons[0];
        if (rail.classList.contains('is-scroll-collapsed') && metrics.buttons.length > 1) {
            var anchor = metrics.buttons[metrics.buttons.length - 1];
            var w = active ? active.w : anchor.w;
            var h = active ? active.h : anchor.h;
            return {
                button: active ? active.button : anchor.button,
                x: anchor.x + (anchor.w - w) / 2,
                y: anchor.y + (anchor.h - h) / 2,
                w: w,
                h: h
            };
        }
        return active;
    }
    function paint(item, x, y) {
        indicator.style.width = item.w + 'px'; indicator.style.height = item.h + 'px';
        indicator.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        indicator.style.opacity = '1';
    }
    function syncNow() {
        if (gesture) return;
        var metrics = measure();
        if (!metrics) return;
        var item = selected(metrics); paint(item, item.x, item.y);
    }
    function sync() {
        if (gesture || frame || suspended || document.hidden) return;
        frame = requestAnimationFrame(function() { frame = 0; syncNow(); });
    }
    function position(state) {
        var items = state.metrics.buttons, vertical = state.metrics.axis === 'y';
        var delta = vertical ? state.y - state.sy : state.x - state.sx;
        var first = items[0], last = items[items.length - 1], origin = state.origin;
        var low = vertical ? first.y : first.x;
        var high = vertical ? last.y + last.h - origin.h : last.x + last.w - origin.w;
        var main = Math.max(low, Math.min(high, (vertical ? origin.y : origin.x) + delta));
        return { x: vertical ? origin.x : main, y: vertical ? main : origin.y };
    }
    function render() {
        frame = 0;
        if (!gesture || !gesture.moved) return;
        var pose = position(gesture); paint(gesture.origin, pose.x, pose.y);
    }
    function move(event) {
        var state = gesture;
        if (!state || event.pointerId !== state.id) return;
        state.x = event.clientX; state.y = event.clientY;
        var dx = Math.abs(state.x - state.sx), dy = Math.abs(state.y - state.sy);
        var main = state.metrics.axis === 'y' ? dy : dx, cross = state.metrics.axis === 'y' ? dx : dy;
        if (!state.moved) {
            if (cross > 9 && cross > main * 1.25) { cancel(); return; }
            if (main < 7 || main < cross) return;
            state.moved = true;
            indicator.style.transition = 'none'; indicator.style.willChange = 'transform';
            rail.classList.add('is-dragging');
            if (liquidGlass && !hasWebglLens()) {
                if (glassTimer) { clearTimeout(glassTimer); glassTimer = 0; }
                rail.setAttribute('data-glass-moving', '1');
                rail.setAttribute('data-glass-traveling', '1');
            }
            try { state.button.setPointerCapture(state.id); } catch (_) {}
        }
        if (event.cancelable) event.preventDefault();
        if (!frame) frame = requestAnimationFrame(render);
    }
    function detach(state) {
        document.removeEventListener('pointermove', move);
        document.removeEventListener('pointerup', end);
        document.removeEventListener('pointercancel', cancelEvent);
        if (frame) { cancelAnimationFrame(frame); frame = 0; }
        rail.classList.remove('is-dragging'); indicator.style.transition = ''; indicator.style.willChange = '';
        if (liquidGlass) pulseGlassLens(false);
        if (state) try { if (state.button.hasPointerCapture(state.id)) state.button.releasePointerCapture(state.id); } catch (_) {}
    }
    function cancel() {
        var state = gesture; gesture = null; detach(state); sync();
    }
    function cancelEvent(event) { if (gesture && event.pointerId === gesture.id) cancel(); }
    function end(event) {
        var state = gesture;
        if (!state || event.pointerId !== state.id) return;
        // The release can arrive before the scheduled pointermove frame.
        state.x = event.clientX; state.y = event.clientY;
        var main = state.metrics.axis === 'y' ? state.y - state.sy : state.x - state.sx;
        if (!state.moved && Math.abs(main) >= 7) move(event);
        if (gesture !== state) return;
        gesture = null; detach(state);
        if (state.moved) {
            var pose = position(state), vertical = state.metrics.axis === 'y';
            var center = vertical ? pose.y + state.origin.h / 2 : pose.x + state.origin.w / 2;
            var nearest = state.metrics.buttons.reduce(function(best, item) {
                var distance = Math.abs(center - (vertical ? item.y + item.h / 2 : item.x + item.w / 2));
                return !best || distance < best.distance ? { item: item, distance: distance } : best;
            }, null);
            suppressed = { id: state.id, until: performance.now() + 750 };
            options.select(nearest.item.button);
        }
        sync();
    }
    rail.addEventListener('pointerdown', function(event) {
        if (gesture || rail.classList.contains('is-scroll-collapsed') || event.isPrimary === false || event.pointerType === 'mouse' && event.button !== 0) return;
        var button = event.target.closest && event.target.closest(options.buttons);
        if (!button || !rail.contains(button) || button.disabled) return;
        suppressed = null; // A fresh intentional tap must never inherit a drag's suppression.
        var metrics = measure(); if (!metrics) return;
        if (frame) { cancelAnimationFrame(frame); frame = 0; }
        var origin = metrics.buttons.find(function(item) { return item.button === button; });
        if (liquidGlass && origin) pulseGlassLens(true);
        gesture = { id: event.pointerId, button: button, metrics: metrics, origin: origin, sx: event.clientX, sy: event.clientY, x: event.clientX, y: event.clientY, moved: false };
        document.addEventListener('pointermove', move, { passive: false });
        document.addEventListener('pointerup', end);
        document.addEventListener('pointercancel', cancelEvent);
    }, { signal: lifetime.signal });
    rail.addEventListener('click', function(event) {
        if (!suppressed || event.detail === 0 || performance.now() > suppressed.until) return;
        if (event.pointerId != null && event.pointerId !== suppressed.id) return;
        suppressed = null; event.preventDefault(); event.stopImmediatePropagation();
    }, { capture: true, signal: lifetime.signal });
    rail.addEventListener('lostpointercapture', function(event) {
        // Touch starts with implicit capture on the label/SVG. Transferring it
        // to the owning button emits a loss event for that child, not a cancel.
        if (gesture && event.pointerId === gesture.id && event.target === gesture.button && !gesture.button.hasPointerCapture(event.pointerId)) cancel();
    }, { signal: lifetime.signal });
    window.addEventListener('blur', cancel, { signal: lifetime.signal });
    window.addEventListener('pagehide', function() { suspended = true; cancel(); }, { signal: lifetime.signal });
    window.addEventListener('pageshow', function() { suspended = false; sync(); }, { signal: lifetime.signal });
    document.addEventListener('visibilitychange', function() { if (document.hidden) cancel(); else sync(); }, { signal: lifetime.signal });
    window.addEventListener('resize', cancel, { passive: true, signal: lifetime.signal });
    var observer = typeof ResizeObserver === 'function' ? new ResizeObserver(function(entries) {
        if (!gesture) { sync(); return; }
        // The first observation is delivered even when no resize occurred.
        // Opening a menu and touching it before that delivery must not cancel
        // an otherwise valid drag. Offset sizes ignore compositor transforms.
        if (entries.some(function(entry) { var size=gesture.metrics.sizes.get(entry.target); return size&&(entry.target.offsetWidth!==size.w||entry.target.offsetHeight!==size.h); })) cancel();
    }) : null;
    if (observer) { observer.observe(rail); rail.querySelectorAll(options.buttons).forEach(function(button) { observer.observe(button); }); }
    var api = { sync: sync, dispose: function() { cancel(); if (frame) cancelAnimationFrame(frame); lifetime.abort(); if (observer) observer.disconnect(); delete rail.__xtjSelectionRail; } };
    rail.__xtjSelectionRail = api; sync(); return api;
};

window.safeParseDate = function(val) {
    if (!val) return new Date('Invalid Date');
    if (val instanceof Date) return new Date(val.getTime());
    
    if (typeof val === 'number') {
        return new Date(val > 9999999999 ? val : val * 1000);
    }
    if (typeof val === 'string' && /^\d+$/.test(val.trim())) {
        var num = parseInt(val.trim(), 10);
        return new Date(num > 9999999999 ? num : num * 1000);
    }
    
    var orig = String(val).trim();
    var d = new Date(orig);
    if (!isNaN(d.getTime())) return d;
    
    // 如果带 Z 或者是标准时区（如 +08:00），原样解析失败说明不是标准格式，交给下面处理
    // 把 YYYY-MM-DD 替换成 YYYY/MM/DD（Safari 兼容本地时间格式）
    // 如果存在 'T'，而且没有 'Z' 也没有 '+'，把它换成空格（Safari 兼容）
    var isISOWithTimezone = /Z|[+-]\d{2}:\d{2}$/i.test(orig);
    if (isISOWithTimezone) {
      // 已经带了时区却解析失败，直接原样替换-为/看看
      d = new Date(orig.replace(/-/g, '/'));
      return d;
    }
    
    var formatted = orig.replace(/-/g, '/').replace('T', ' ').replace(/\.\d+/, '');
    d = new Date(formatted);
    return d; // 如果依然是 Invalid Date，也如实返回
};
