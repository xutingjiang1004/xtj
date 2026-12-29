(function() {
    // ===================== 安全配置（从 window.XTJ_CONFIG 读取） =====================
    // 重要：禁止在本文件中硬编码 API_BASE
    // API_BASE 由 js/config.js 注入，或由 Render 部署环境动态设置
    var AUTH_MARKER = "__auth__";
    var ADMIN_AUTH_MARKER = "__admin_auth__";
    var DM_MARKER = "__dm__";
    var ANN_MARKER = "__ann__";
    var REPORT_MARKER = '__report__';
    var SECURITY_ALERT_MARKER = '__security_alert__';
    var AUDIT_LOG_MARKER = '__admin_audit__';
    var CLIENT_ERROR_MARKER = '__client_error__';
    var SESSION_KEY = "xtj_admin_session";
    var USER_ACCESS_TOKEN_KEY = "xtj_admin_user_access_token";
    var TAB_KEY = "xtj_admin_tab";
    var ADMIN = '';


    // 根据 iOS/Safari 可见参数推测 iPhone 疑似型号；仅供管理员后台辅助判断，非精确识别
    // 从 User-Agent 提取 iOS 主版本号
    function getIosMajorVersion(ua) {
        var match = ua.match(/iPhone OS (\d+)_/);
        if (match) return parseInt(match[1], 10);
        return null;
    }

    // 根据 iOS/Safari 暴露的屏幕参数推测 iPhone 疑似型号；结合 iOS 版本号缩小猜测范围
    function getPossibleDeviceModel(info) {
        info = info || {};
        var meta = info.device_meta || info;
        var ua = String(info.user_agent || meta.user_agent || '');
        var platform = String(meta.platform || info.platform || '');
        var maxTouchPoints = Number(meta.max_touch_points || info.max_touch_points || 0);
        var sw = Number(meta.screen_width || info.screen_width || (meta.screen && String(meta.screen).split('x')[0])) || 0;
        var sh = Number(meta.screen_height || info.screen_height || (meta.screen && String(meta.screen).split('x')[1])) || 0;
        if (!sw || !sh) {
            sw = Number(meta.visual_viewport_width || info.visual_viewport_width) || Number(meta.inner_width || info.inner_width) || 0;
            sh = Number(meta.visual_viewport_height || info.visual_viewport_height) || Number(meta.inner_height || info.inner_height) || 0;
        }
        var dpr = Number(meta.device_pixel_ratio || meta.dpr || info.device_pixel_ratio || info.dpr) || 0;
        var isIPhone = /iPhone/i.test(ua) || String(info.device_type || '').toLowerCase() === 'iphone' || (/Mac/i.test(platform) && maxTouchPoints > 1 && Math.min(sw, sh) < 600);
        if (!isIPhone) return '';

        var key = Math.min(sw, sh) + 'x' + Math.max(sw, sh) + '@' + (dpr || '');
        if (!sw || !sh) return '';
        var iosVer = getIosMajorVersion(ua);
        // 优先用 UA 中的设备型号标识符精确匹配
        var uaModel = (ua.match(/iPhone\d+,\d+/) || [''])[0];
        // UA 设备型号标识符 → 型号名称映射（优先于分辨率推断）
        var uaModelMap = {
            'iPhone17,4': 'iPhone 16 Plus',
            'iPhone17,3': 'iPhone 16',
            'iPhone17,2': 'iPhone 16 Pro Max',
            'iPhone17,1': 'iPhone 16 Pro',
            'iPhone16,2': 'iPhone 15 Pro Max',
            'iPhone16,1': 'iPhone 15 Pro',
            'iPhone15,5': 'iPhone 15 Plus',
            'iPhone15,4': 'iPhone 15',
            'iPhone15,3': 'iPhone 14 Pro Max',
            'iPhone15,2': 'iPhone 14 Pro',
            'iPhone14,8': 'iPhone 14 Plus',
            'iPhone14,7': 'iPhone 14',
            'iPhone15,1': 'iPhone 13 mini',
            'iPhone14,6': 'iPhone SE (3rd gen)',
            'iPhone14,5': 'iPhone 13',
            'iPhone14,4': 'iPhone 13 mini',
            'iPhone14,2': 'iPhone 13 Pro',
            'iPhone14,3': 'iPhone 13 Pro Max',
            'iPhone13,4': 'iPhone 12 Pro Max',
            'iPhone13,3': 'iPhone 12 Pro',
            'iPhone13,2': 'iPhone 12',
            'iPhone13,1': 'iPhone 12 mini',
            'iPhone12,8': 'iPhone SE (2nd gen)',
            'iPhone12,5': 'iPhone 11 Pro Max',
            'iPhone12,3': 'iPhone 11 Pro',
            'iPhone12,1': 'iPhone 11',
            'iPhone11,8': 'iPhone XR',
            'iPhone11,6': 'iPhone XS Max',
            'iPhone11,2': 'iPhone XS',
            'iPhone10,6': 'iPhone X',
            'iPhone10,3': 'iPhone X',
            'iPhone10,5': 'iPhone 8 Plus',
            'iPhone10,2': 'iPhone 8 Plus',
            'iPhone10,4': 'iPhone 8',
            'iPhone10,1': 'iPhone 8',
            'iPhone9,4': 'iPhone 7 Plus',
            'iPhone9,3': 'iPhone 7',
            'iPhone9,2': 'iPhone 7 Plus',
            'iPhone9,1': 'iPhone 7',
            'iPhone8,4': 'iPhone SE (1st gen)',
            'iPhone8,2': 'iPhone 6s Plus',
            'iPhone8,1': 'iPhone 6s'
        };
        var uaModelName = uaModelMap[uaModel];
        if (uaModelName) return uaModelName;
        var modelMap = {
            '440x956@3': function() {
                if (iosVer !== null && iosVer < 19) return 'iPhone 16 Pro Max';
                return 'iPhone 16 Pro Max / iPhone 17 Pro Max';
            },
            '402x874@3': function() {
                if (iosVer !== null && iosVer < 19) return 'iPhone 16 Pro';
                if (iosVer !== null && iosVer >= 19) return 'iPhone 17 / iPhone 17 Pro';
                return 'iPhone 16 Pro / iPhone 17 / iPhone 17 Pro';
            },
            '393x852@3': function() {
                if (iosVer !== null && iosVer === 16) return 'iPhone 14 Pro';
                if (iosVer !== null && iosVer === 17) return 'iPhone 15 / iPhone 15 Pro';
                if (iosVer !== null && iosVer >= 18) return 'iPhone 16';
                return 'iPhone 14 Pro / iPhone 15 / iPhone 15 Pro / iPhone 16';
            },
            '430x932@3': function() {
                if (iosVer !== null && iosVer === 16) return 'iPhone 14 Pro Max';
                if (iosVer !== null && iosVer === 17) return 'iPhone 15 Plus / iPhone 15 Pro Max';
                if (iosVer !== null && iosVer >= 18) return 'iPhone 16 Plus';
                return 'iPhone 14 Pro Max / iPhone 15 Plus / iPhone 15 Pro Max / iPhone 16 Plus';
            },
            '428x926@3': function() {
                if (iosVer !== null && iosVer <= 15) return 'iPhone 12 Pro Max / iPhone 13 Pro Max';
                if (iosVer !== null && iosVer >= 16) return 'iPhone 14 Plus';
                return 'iPhone 12 Pro Max / iPhone 13 Pro Max / iPhone 14 Plus';
            },
            '390x844@3': function() {
                if (iosVer !== null && iosVer <= 14) return 'iPhone 12 / iPhone 12 Pro';
                if (iosVer !== null && iosVer === 15) return 'iPhone 13 / iPhone 13 Pro';
                if (iosVer !== null && iosVer >= 16) return 'iPhone 14';
                return 'iPhone 12 / iPhone 12 Pro / iPhone 13 / iPhone 13 Pro / iPhone 14';
            },
            '375x812@3': function() {
                if (iosVer !== null && iosVer <= 11) return 'iPhone X';
                if (iosVer !== null && iosVer === 12) return 'iPhone XS';
                if (iosVer !== null && iosVer === 13) return 'iPhone 11 Pro';
                if (iosVer !== null && iosVer === 14) return 'iPhone 12 mini';
                if (iosVer !== null && iosVer >= 15) return 'iPhone 13 mini';
                return 'iPhone X / iPhone XS / iPhone 11 Pro / iPhone 12 mini / iPhone 13 mini';
            },
            '414x896@3': function() {
                if (iosVer !== null && iosVer <= 12) return 'iPhone XS Max';
                if (iosVer !== null && iosVer >= 13) return 'iPhone 11 Pro Max';
                return 'iPhone XS Max / iPhone 11 Pro Max';
            },
            '414x896@2': function() {
                if (iosVer !== null && iosVer <= 12) return 'iPhone XR';
                if (iosVer !== null && iosVer >= 13) return 'iPhone 11';
                return 'iPhone XR / iPhone 11';
            },
            '414x736@3': 'iPhone 6 Plus / 6s Plus / 7 Plus / 8 Plus',
            '375x667@2': 'iPhone 6 / 6s / 7 / 8 / SE（第 2/3 代）',
            '320x568@2': 'iPhone 5 / 5s / SE（第 1 代）'
        };
        var matcher = modelMap[key];
        if (typeof matcher === 'function') return matcher();
        return matcher || '';
    }

    // ===================== API_BASE 安全检测 =====================
    // 取全局配置，若未配置则拒绝进入管理后台
    var API_BASE = (window.XTJ_CONFIG && window.XTJ_CONFIG.API_BASE) || "";
    if (!API_BASE) {
        console.error('[admin] 后台 API 未配置（window.XTJ_CONFIG.API_BASE 为空），已拒绝进入管理后台');
        // 页面加载后显示错误
        document.addEventListener('DOMContentLoaded', function() {
            var container = document.getElementById('loginContainer') || document.body;
            if (container) {
                container.innerHTML = '<div style="padding:40px;text-align:center;font-size:18px;color:#e74c3c;">'
                    + '<h2>安全拒绝</h2>'
                    + '<p>后台 API 未配置，已拒绝进入管理后台。</p>'
                    + '<p style="font-size:14px;color:#888;">请联系管理员配置 <code>window.XTJ_CONFIG.API_BASE</code></p>'
                    + '</div>';
            }
        });
    }

    // 禁止创建 Supabase 直连客户端 — 所有管理操作必须通过 API_BASE
    // 不移除 window.sb，避免影响前台页面功能

    // ===================== Token 管理（前后端共享，仅用于 API 鉴权） =====================
    // ★ 安全加固：不再使用硬编码盐。每次写入 token 时生成随机盐并随密文存储，
    // 攻击者仅凭公开源码无法逆向出 token（硬编码盐 + 可逆 XOR 等于没有保护）。
    // 这仍是"混淆"而非加密（token 必须可逆取出用于请求头），真正的边界在后端签名校验。
    var TOKEN_SALT_KEY = 'xtj_admin_token_salt';

    // 生成随机盐（字母数字，避免特殊字符破坏 storage）
    // ★ 安全加固：salt 是本地 token 混淆的关键材料，不能用可被预测的 Math.random()。
    //   改用 crypto.getRandomValues（CSPRNG）；仅在环境不支持时回退到 Math.random()，
    //   保持旧浏览器/非安全上下文兼容。真正的鉴权边界仍在后端签名校验，此处只提升本地混淆强度。
    function _generateTokenSalt() {
        var chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
        var out = '';
        var cryptoObj = (typeof crypto !== 'undefined' && crypto) || (typeof window !== 'undefined' && window.crypto);
        if (cryptoObj && typeof cryptoObj.getRandomValues === 'function') {
            var bytes = new Uint8Array(24);
            cryptoObj.getRandomValues(bytes);
            for (var i = 0; i < bytes.length; i++) out += chars.charAt(bytes[i] % chars.length);
        } else {
            for (var j = 0; j < 24; j++) out += chars.charAt(Math.floor(Math.random() * chars.length));
        }
        return out;
    }

    function _obfuscateToken(raw, salt) {
        if (!raw) return '';
        var result = '';
        for (var i = 0; i < raw.length; i++) {
            result += String.fromCharCode(raw.charCodeAt(i) ^ salt.charCodeAt(i % salt.length));
        }
        return btoa(result);
    }

    function _deobfuscateToken(encoded, salt) {
        if (!encoded || !salt) return '';
        try {
            var raw = atob(encoded);
            var result = '';
            for (var i = 0; i < raw.length; i++) {
                result += String.fromCharCode(raw.charCodeAt(i) ^ salt.charCodeAt(i % salt.length));
            }
            return result;
        } catch(e) { return ''; }
    }

    // ===================== Session 超时管理（24小时无操作自动登出） =====================
    // TTL 口径说明：ADMIN_SESSION_TTL_MS 控制 localStorage 会话标记有效期（72h），
    // 页面打开期间由 SESSION_TIMEOUT_MS（24h）无操作自动登出；
    // 因此"页面一直开着 24h 无操作"会强制登出，但关闭页面 24h 后再打开仍可凭服务器 cookie 恢复会话。
    // 若产品要求"24h 无操作必须重新登录"，需在 hasSession() 同时校验不活动标记（当前为有意设计）。
    var ADMIN_SESSION_TTL_MS = 72 * 60 * 60 * 1000; // 72小时
    var SESSION_TIMEOUT_MS = 24 * 60 * 60 * 1000; // 24小时无操作自动退出
    // ★ P2-23 审计修复：登录请求的超时上限（15s）。
    // 之前是散落在 doAdminLogin 里的魔法数（20s）且不具名，慢连接会让登录按钮长时间保持禁用；
    // 这里提为常量，配合 AbortController 使用，超时/失败统一在 finally 里恢复按钮。
    var ADMIN_LOGIN_TIMEOUT_MS = 15 * 1000;
    var lastActivityTime = Date.now();
    var sessionTimeoutMonitorStarted = false;
    var _adminSessionTimer = null;
    var _adminReportPollTimer = null;
    function resetActivityTimer() { lastActivityTime = Date.now(); }
    function startSessionTimeoutMonitor() {
        if (sessionTimeoutMonitorStarted) return;
        sessionTimeoutMonitorStarted = true;
        ['click', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach(function(evt) {
            document.addEventListener(evt, resetActivityTimer, { passive: true });
        });
        _adminSessionTimer = setInterval(function() {
            if (Date.now() - lastActivityTime > SESSION_TIMEOUT_MS) {
                console.warn('[admin] 会话超时，自动登出');
                window.doAdminLogout();
            }
        }, 30000); // 每30秒检查一次
    }

    var allPosts = [], allLikes = [], allComments = [], allUsers = [], annList = [], allLoginEvents = [], allBehaviorEvents = [], allSecurityAlerts = [], allAuditLogs = [], allErrorLogs = [];
    var adminAvatarCache = Object.create(null);
    var adminDataLoadedAt = 0;
    var adminDataLoading = false;
    var adminTabDataLoaded = {};
    var adminDataLoadPromises = {};
    var _allDataLoadPromise = null; // ★ M51：loadAllData in-flight Promise（复用，替代仅布尔锁）
    var _allDataLoadGeneration = 0;
    var _allDataAbortController = null;
    var _adminSessionGeneration = 0;
    var _adminRequests = new Set();
    var _adminLogoutPromise = null;
    var _adminDetailGeneration = 0;
    var _adminDetailAbortController = null;
    var adminTabSwitchGeneration = 0;
    var searchUser = '', searchPost = '';
    var ADMIN_POSTS_PAGE_SIZE = 100;
    var ADMIN_POST_HIDDEN_TYPES = new Set([ANN_MARKER, '__photo_wall__', REPORT_MARKER, '__vip__', '__vip_order__', '__vip_plan__', '__pro_gift__', '__pro_gift_claim__', '__user_style__', '__auth__', '__admin_auth__', '__user_info__', '__user_visit__', '__login_event__', '__user_behavior__', '__security_alert__', '__admin_audit__', '__client_error__', '__email_sent__', '__email_recipient_history__']);
    var adminPostsFiltered = [], adminPostsRendered = 0;
    // 主 Tab 白名单：refreshAdminTab / switchTab / initAdminClient 共用，避免三份名单漂移
    // （blacklist 已下线并入 bans，不出现在名单中）
    var allowedTabs = ['ann','stats','users','security','posts','likes','comments','reports','bans','mutes','photos','email','audit','behavior','errorlog','ai','online','profile','support'];

    function getTabDomName(tab) {
        if (tab === 'errorlog') return 'ErrorLog';
        return tab.charAt(0).toUpperCase() + tab.slice(1);
    }
    var userFilterStatus = 'all';
    var userSortBy = 'reg';
    // 筛选/排序状态只能通过暴露的 setter 修改：内联 onclick/onchange 运行在全局作用域，
    // 直接赋值会写 window.userFilterStatus（全局），而 IIFE 闭包变量不会变，导致筛选/排序失效。
    window.setUserFilterStatus = function(v) { userFilterStatus = v; };
    window.setUserSortBy = function(v) { userSortBy = v; };
    var confirmCallback = null;
    var confirmPreviousFocus = null;
    var currentTab = 'ann';
    var registerAlertState = {
        data: null,
        pollTimer: null,
        pollInFlight: false,
        readInFlight: false
    };

    function ensureRegisterAlertBadge() {
        var btn = document.getElementById('tabUsersBtn');
        if (!btn) return null;
        btn.style.position = 'relative';
        btn.style.overflow = 'visible';
        var badge = document.getElementById('registerAlertBadge');
        if (!badge) {
            badge = document.createElement('span');
            badge.id = 'registerAlertBadge';
            badge.className = 'notif-badge';
            badge.style.display = 'none';
            btn.appendChild(badge);
        }
        return badge;
    }

    function renderRegisterAlertBadge(unreadCount) {
        var badge = ensureRegisterAlertBadge();
        if (!badge) return;
        var count = Number(unreadCount || 0);
        if (count > 0) {
            badge.textContent = count > 99 ? '99+' : String(count);
            badge.style.display = '';
        } else {
            badge.style.display = 'none';
        }
    }

    function clearRegisterAlertBadge() {
        renderRegisterAlertBadge(0);
    }

    async function fetchRegisterAlerts() {
        if (!API_BASE) return null;
        try {
            return await apiCall('GET', '/admin/users/register-alerts');
        } catch (e) {
            console.warn('[admin] 新用户注册提醒加载失败:', e.message);
            return null;
        }
    }

    async function markRegisterAlertsRead() {
        if (!API_BASE || registerAlertState.readInFlight) return false;
        registerAlertState.readInFlight = true;
        try {
            var res = await apiCall('POST', '/admin/users/register-alerts/read');
            registerAlertState.data = {
                ok: true,
                unread_count: 0,
                last_seen_at: (res && res.last_seen_at) || new Date().toISOString(),
                latest_register_at: null,
                users: []
            };
            clearRegisterAlertBadge();
            return true;
        } catch (e) {
            console.warn('[admin] 新用户注册提醒已读写入失败:', e.message);
            return false;
        } finally {
            registerAlertState.readInFlight = false;
        }
    }

    async function refreshRegisterAlerts() {
        if (registerAlertState.pollInFlight) return;
        registerAlertState.pollInFlight = true;
        try {
            var data = await fetchRegisterAlerts();
            if (!data || data.ok !== true) return;
            registerAlertState.data = data;
            var unreadCount = Number(data.unread_count || 0);
            if (currentTab === 'users' && unreadCount > 0) {
                var didRead = await markRegisterAlertsRead();
                if (!didRead) renderRegisterAlertBadge(unreadCount);
                return;
            }
            renderRegisterAlertBadge(unreadCount);
        } finally {
            registerAlertState.pollInFlight = false;
        }
    }

    function startRegisterAlertPolling() {
        ensureRegisterAlertBadge();
        if (registerAlertState.pollTimer) {
            clearInterval(registerAlertState.pollTimer);
        }
        refreshRegisterAlerts().catch(function() {});
        registerAlertState.pollTimer = setInterval(function() {
            // ★ 修复：页面隐藏时跳过轮询（后台标签/最小化时暂停网络与 CPU）
            if (document.hidden) return;
            refreshRegisterAlerts().catch(function() {});
        }, 60000);
    }

    function stopRegisterAlertPolling() {
        if (registerAlertState.pollTimer) {
            clearInterval(registerAlertState.pollTimer);
            registerAlertState.pollTimer = null;
        }
        registerAlertState.pollInFlight = false;
        registerAlertState.readInFlight = false;
        registerAlertState.data = null;
        clearRegisterAlertBadge();
    }

    (function installAdminButtonMotion() {
        if (window.__xtjAdminButtonMotionV1) return;
        window.__xtjAdminButtonMotionV1 = true;
        var selector = [
            'button',
            '[role="button"]',
            'input[type="button"]',
            'input[type="submit"]',
            'input[type="reset"]',
            '.admin-tab',
            '.filter-chip',
            '.action-pill',
            '.user-option'
        ].join(',');

        function getMotionTarget(event) {
            var target = event.target && event.target.closest ? event.target.closest(selector) : null;
            if (!target || target.disabled || target.getAttribute('aria-disabled') === 'true') return null;
            return target;
        }

        document.addEventListener('pointerdown', function(event) {
            var target = getMotionTarget(event);
            if (!target) return;
            target.classList.remove('xtj-btn-release');
            target.classList.add('xtj-btn-pressing');
        }, true);

        ['pointerup', 'pointercancel', 'pointerleave'].forEach(function(type) {
            document.addEventListener(type, function(event) {
                var target = getMotionTarget(event);
                if (!target || !target.classList.contains('xtj-btn-pressing')) return;
                target.classList.remove('xtj-btn-pressing');
                target.classList.add('xtj-btn-release');
                setTimeout(function() {
                    target.classList.remove('xtj-btn-release');
                }, 240);
            }, true);
        });

        document.addEventListener('click', function(event) {
            var target = getMotionTarget(event);
            if (!target) return;
            target.classList.add('xtj-btn-clicked');
            try {
                var rect = target.getBoundingClientRect();
                var ripple = document.createElement('span');
                var size = Math.max(rect.width, rect.height) * 1.35;
                ripple.className = 'xtj-btn-ripple';
                ripple.style.width = size + 'px';
                ripple.style.height = size + 'px';
                ripple.style.left = (event.clientX - rect.left - size / 2) + 'px';
                ripple.style.top = (event.clientY - rect.top - size / 2) + 'px';
                target.appendChild(ripple);
                setTimeout(function() {
                    if (ripple && ripple.parentNode) ripple.parentNode.removeChild(ripple);
                }, 360);
            } catch (e) {}
            setTimeout(function() {
                target.classList.remove('xtj-btn-clicked');
            }, 260);
        }, true);
    })();

    // ===================== API 辅助函数 =====================
    function getToken() {
        try {
            var salt = sessionStorage.getItem(TOKEN_SALT_KEY) || '';
            return _deobfuscateToken(sessionStorage.getItem(USER_ACCESS_TOKEN_KEY) || '', salt);
        } catch(e) { return ''; }
    }

    function setToken(t) {
        try {
            var salt = _generateTokenSalt();
            sessionStorage.setItem(TOKEN_SALT_KEY, salt);
            sessionStorage.setItem(USER_ACCESS_TOKEN_KEY, _obfuscateToken(t, salt));
        } catch(e) {}
    }

    function clearToken() {
        try { sessionStorage.removeItem(USER_ACCESS_TOKEN_KEY); } catch(e) {}
        try { sessionStorage.removeItem(TOKEN_SALT_KEY); } catch(e) {}
    }

    async function refreshUserAccessToken() {
        var generation = _adminSessionGeneration;
        var controller = new AbortController();
        var timer = setTimeout(function() { controller.abort(); }, 15000);
        try {
            var response = await fetch(API_BASE + '/api/user/refresh', {
                method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' }, signal: controller.signal
            });
            var data = await response.json().catch(function() { return {}; });
            if (generation !== _adminSessionGeneration || !response.ok || !data || !data.token) return '';
            setToken(data.token);
            return data.token;
        } catch (e) {
            return '';
        } finally {
            clearTimeout(timer);
        }
    }

    function isFetchAbortError(e) {
        var msg = String((e && e.message) || e || '').toLowerCase();
        return (e && e.name === 'AbortError') || msg.indexOf('abort') >= 0 || msg.indexOf('fetch is aborted') >= 0;
    }

    function formatAdminErrorMessage(raw, fallback) {
        var fb = fallback || '请稍后重试';
        if (raw == null || raw === '') return fb;
        if (typeof raw === 'string') return raw.trim() || fb;
        if (typeof raw === 'number' || typeof raw === 'boolean') return String(raw);
        if (typeof raw === 'object') {
            if (typeof raw.message === 'string' && raw.message.trim()) return raw.message.trim();
            if (typeof raw.error === 'string' && raw.error.trim()) return raw.error.trim();
            if (raw.error && typeof raw.error === 'object') {
                var nestedErr = formatAdminErrorMessage(raw.error, '');
                if (nestedErr) return nestedErr;
            }
            if (typeof raw.detail === 'string' && raw.detail.trim()) return raw.detail.trim();
            if (typeof raw.code === 'string' && raw.code.trim()) return raw.code.trim();
            try {
                var serialized = JSON.stringify(raw);
                if (serialized && serialized !== '{}') return serialized.slice(0, 300);
            } catch (_) {}
        }
        return fb;
    }

    function adminApiError(message, status, data) {
        var text = typeof formatAdminErrorMessage === 'function'
            ? formatAdminErrorMessage(message, '请求失败')
            : (typeof message === 'string' ? message : (message && typeof message.message === 'string' ? message.message : '请求失败'));
        var error = new Error(text); data = data || {};
        error.status = status || 0; error.code = data.code || (status ? 'http_' + status : 'network_error');
        error.retryable = typeof data.retryable === 'boolean' ? data.retryable : !status || status === 408 || status === 429 || status >= 500;
        error.data = data; return error;
    }

    async function apiCall(method, path, body, options) {
        options = options || {};
        var generation = _adminSessionGeneration;
        if (!API_BASE) {
            throw new Error('API_BASE 未配置');
        }
        var useUserAccessToken = options.authMode === 'user_access';
        var opts = {
            method: method,
            headers: { 'Content-Type': 'application/json' },
            credentials: 'include'
        };
        var token = useUserAccessToken ? getToken() : '';
        if (useUserAccessToken && !token) token = await refreshUserAccessToken();
        if (generation !== _adminSessionGeneration) throw new DOMException('会话已改变', 'AbortError');
        if (useUserAccessToken && !token) throw new Error('用户访问凭证不可用');
        if (token) opts.headers['Authorization'] = 'Bearer ' + token;
        if (body) opts.body = JSON.stringify(body);
        var timeoutMs = Number(options.timeoutMs) || 30000;
        var ac = new AbortController();
        _adminRequests.add(ac);
        var externalSignal = options.signal;
        var forwardAbort = function() { ac.abort(); };
        if (externalSignal) {
            if (externalSignal.aborted) ac.abort();
            else externalSignal.addEventListener('abort', forwardAbort, { once: true });
        }
        var at = setTimeout(function() { ac.abort(); }, timeoutMs);
        opts.signal = ac.signal;
        var res;
        try {
            res = await fetch(API_BASE + path, opts);
            if (useUserAccessToken && res.status === 401 && !options._retriedUserAccess) {
                clearTimeout(at);
                if (externalSignal) externalSignal.removeEventListener('abort', forwardAbort);
                var renewed = await refreshUserAccessToken();
                // ★ 补齐「刷新后校验」：刷新期间会话可能已被登出/切换（generation 变化），
                //   此时不得用刷新得到的 token 重试，否则旧会话凭证可绕过本地锁继续发请求。
                if (generation !== _adminSessionGeneration) throw new DOMException('会话已改变', 'AbortError');
                if (renewed) {
                    _adminRequests.delete(ac);
                    return apiCall(method, path, body, Object.assign({}, options, {
                        authMode: 'user_access',
                        _retriedUserAccess: true
                    }));
                }
            }
            // Keep the deadline and cancellation active while reading the body.
            if (generation !== _adminSessionGeneration) throw new DOMException('会话已改变', 'AbortError');
        } catch (fetchErr) {
            _adminRequests.delete(ac);
            clearTimeout(at);
            if (externalSignal) externalSignal.removeEventListener('abort', forwardAbort);
            if (generation !== _adminSessionGeneration || externalSignal && externalSignal.aborted) throw new DOMException('请求已取消', 'AbortError');
            if (fetchErr && fetchErr.name === 'AbortError') {
                var timeoutError = adminApiError('请求超时（' + (timeoutMs / 1000) + '秒），请稍后重试', 408, { code:'request_timeout', retryable:true });
                if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
                    console.error('[XTJ Admin API Error]', method, path, { status: 408, code: timeoutError.code, message: timeoutError.message });
                }
                throw timeoutError;
            }
            var netError = adminApiError('网络连接失败，请稍后重试', 0, {code:'network_error',retryable:true});
            if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
                console.error('[XTJ Admin API Error]', method, path, { status: 0, code: netError.code, message: netError.message, cause: fetchErr });
            }
            throw netError;
        }
        // ★ 401 会话清理前置：后端返回非 JSON（HTML 网关错误页）时也能正确清理会话
        if (res.status === 401 && !useUserAccessToken) {
            clearTimeout(at);
            if (externalSignal) externalSignal.removeEventListener('abort', forwardAbort);
            _adminRequests.delete(ac);
            clearAdminClientState();
            throw adminApiError('登录已过期，请重新登录',401,{code:'session_expired',retryable:false});
        }
        var data;
        try {
            data = await res.json();
        } catch (jsonErr) {
            if (ac.signal.aborted || generation !== _adminSessionGeneration) throw new DOMException('请求已取消或超时', 'AbortError');
            var parseErr = adminApiError('服务响应无法解析，请稍后重试',res.status,{code:'invalid_response',retryable:true});
            if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
                console.error('[XTJ Admin API Error]', method, path, { status: res.status, code: parseErr.code, message: parseErr.message, cause: jsonErr });
            }
            throw parseErr;
        } finally {
            _adminRequests.delete(ac);
            clearTimeout(at);
            if (externalSignal) externalSignal.removeEventListener('abort', forwardAbort);
        }
        if (generation !== _adminSessionGeneration) throw new DOMException('会话已改变', 'AbortError');
        if (data.audit_pending) {
            showToast(data.audit_warning || '审计结果待确认，请勿重复执行', 'error');
            var notice = document.getElementById('adminAuditNotice');
            if (notice) {
                notice.textContent='本次操作结果已返回，审计结果待确认。请勿重复执行。请求编号：'+(data.audit_request_id || '未提供')+' ';
                var review = document.createElement('button'); review.className='btn-sm'; review.textContent='核对本次审计';
                review.onclick=function() { window.openAdminAuditRequest(data.audit_request_id); };
                notice.appendChild(review); notice.hidden=false;
            }
        }
        if (!res.ok || (!options.allowBusinessFailure && data.ok === false)) {
            var errText = typeof formatAdminErrorMessage === 'function'
                ? formatAdminErrorMessage(data && (data.error || data.message), '操作未完成 (HTTP ' + res.status + ')')
                : ((typeof (data && data.error) === 'string' && data.error) || '操作未完成 (HTTP ' + res.status + ')');
            var apiErr = adminApiError(errText, res.status, data);
            if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
                console.error('[XTJ Admin API Error]', method, path, { status: res.status, code: apiErr.code, message: apiErr.message, detail: data && data.detail, data: data });
            }
            throw apiErr;
        }
        saveSession();
        return data;
    }

    function showToast(msg, type) {
        var wrap = document.getElementById('toastWrap');
        if (!wrap) return;
        var item = document.createElement('div');
        item.className = 'toast-item toast-' + (type || 'info');
        item.textContent = msg;
        wrap.appendChild(item);
        setTimeout(function() {
            if (item.parentNode) item.parentNode.removeChild(item);
        }, 2600);
    }

    window.showConfirm = function(title, msg, btnText, cb) {
        // ★ DOM 缺失时降级原生 confirm，避免管理页局部渲染失败导致完全无法操作
        var _titleEl = document.getElementById('confirmTitle');
        var _msgEl = document.getElementById('confirmMsg');
        var _okBtn = document.getElementById('confirmOkBtn');
        var _modal = document.getElementById('confirmModal');
        if (!_titleEl || !_msgEl || !_okBtn || !_modal) {
            if (typeof window.confirm === 'function' && window.confirm(title + '\n\n' + msg)) {
                if (typeof cb === 'function') cb();
            }
            return;
        }
        _titleEl.textContent = title || '确认操作';
        _msgEl.textContent = msg || '确定要执行此操作吗？';
        _okBtn.textContent = btnText || '确认删除';
        confirmPreviousFocus = document.activeElement;
        confirmCallback = cb;
        _modal.classList.add('active');
        _modal.setAttribute('aria-hidden', 'false');
        _okBtn.focus();
    };

    function restoreConfirmFocus() {
        var previous = confirmPreviousFocus;
        confirmPreviousFocus = null;
        if (previous && typeof previous.focus === 'function' && document.contains(previous)) previous.focus();
    }

    window.closeConfirm = function() {
        var modal = document.getElementById('confirmModal');
        if (modal) {
            modal.classList.remove('active');
            modal.setAttribute('aria-hidden', 'true');
        }
        confirmCallback = null;
        restoreConfirmFocus();
    };

    window.execConfirm = function() {
        var modal = document.getElementById('confirmModal');
        if (modal) {
            modal.classList.remove('active');
            modal.setAttribute('aria-hidden', 'true');
        }
        var cb = confirmCallback;
        confirmCallback = null;
        restoreConfirmFocus();
        if (typeof cb === 'function') cb();
    };

    document.addEventListener('keydown', function(e) {
        var modal = document.getElementById('confirmModal');
        if (!modal || !modal.classList.contains('active')) return;
        if (e.key === 'Escape') {
            e.preventDefault();
            window.closeConfirm();
        } else if (e.key === 'Tab') {
            var focusable = modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])');
            if (!focusable.length) return;
            var first = focusable[0];
            var last = focusable[focusable.length - 1];
            if (e.shiftKey && (document.activeElement === first || !modal.contains(document.activeElement))) {
                e.preventDefault();
                last.focus();
            } else if (!e.shiftKey && (document.activeElement === last || !modal.contains(document.activeElement))) {
                e.preventDefault();
                first.focus();
            }
        }
    });

    function saveSession() {
        try { localStorage.setItem(SESSION_KEY, JSON.stringify({ t: Date.now() })); } catch(e) {}
    }

    var adminDialogs = [];
    function dialogFocusable(modal) {
        return Array.from(modal.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function(node) { return node.getClientRects().length; });
    }
    function openAdminDialog(modal, close, label) {
        var existing = adminDialogs.find(function(entry) { return entry.modal === modal; });
        modal.setAttribute('role', 'dialog'); modal.setAttribute('aria-modal', 'true');
        modal.setAttribute('aria-label', label || (modal.querySelector('h3') || {}).textContent || '管理操作');
        modal.setAttribute('tabindex', '-1');
        if (!existing) adminDialogs.push({modal: modal, close: close, previous: document.activeElement});
        var focus = dialogFocusable(modal)[0] || modal;
        if (!modal.contains(document.activeElement)) focus.focus();
    }
    function releaseAdminDialog(modal) {
        var index = adminDialogs.findIndex(function(entry) { return entry.modal === modal; });
        if (index < 0) return;
        var entry = adminDialogs.splice(index, 1)[0];
        var top = adminDialogs[adminDialogs.length - 1];
        var focus = entry.previous;
        if (top && (!focus || !top.modal.contains(focus))) focus = dialogFocusable(top.modal)[0] || top.modal;
        if (focus && focus.isConnected && focus.getClientRects().length) focus.focus();
    }
    function closeAdminActionDialog(modal) {
        if (!modal) return;
        modal.remove(); releaseAdminDialog(modal);
    }
    window.closeAdminActionDialog = closeAdminActionDialog;
    document.addEventListener('keydown', function(e) {
        if (e.defaultPrevented) return;
        var confirm = document.getElementById('confirmModal');
        if (confirm && confirm.classList.contains('active')) return;
        var entry = adminDialogs[adminDialogs.length - 1];
        if (!entry) return;
        if (e.key === 'Escape') { e.preventDefault(); entry.close(); }
        if (e.key === 'Tab') {
            var items = dialogFocusable(entry.modal), first = items[0] || entry.modal, last = items[items.length - 1] || entry.modal;
            if (e.shiftKey && (document.activeElement === first || !entry.modal.contains(document.activeElement))) { e.preventDefault(); last.focus(); }
            else if (!e.shiftKey && (document.activeElement === last || !entry.modal.contains(document.activeElement))) { e.preventDefault(); first.focus(); }
        }
    });
    document.addEventListener('focusin', function(e) {
        var confirm = document.getElementById('confirmModal');
        if (confirm && confirm.classList.contains('active')) return;
        var entry = adminDialogs[adminDialogs.length - 1];
        if (entry && !entry.modal.contains(e.target)) (dialogFocusable(entry.modal)[0] || entry.modal).focus();
    });

    function saveCurrentTab() {
        try { localStorage.setItem(TAB_KEY, currentTab); } catch(e) {}
    }

    function clearSession() {
        try { localStorage.removeItem(SESSION_KEY); } catch(e) {}
        try { localStorage.removeItem(TAB_KEY); } catch(e) {}
        currentTab = 'ann';
        clearToken();
    }

    function clearAdminClientState() {
        _adminSessionGeneration++;
        _allDataLoadGeneration++;
        adminTabSwitchGeneration++;
        _aiAdminSubTabGeneration++;
        ADMIN = null;
        _adminRequests.forEach(function(controller) { controller.abort(); });
        _adminRequests.clear();
        if (_allDataAbortController) _allDataAbortController.abort();
        _allDataAbortController = null;
        stopRegisterAlertPolling();
        if (_adminSessionTimer) clearInterval(_adminSessionTimer);
        if (_adminReportPollTimer) clearInterval(_adminReportPollTimer);
        if (onlineRefreshTimer) clearInterval(onlineRefreshTimer);
        _adminSessionTimer = _adminReportPollTimer = onlineRefreshTimer = null;
        clearTimeout(_userSearchTimer); clearTimeout(_postSearchTimer);
        sessionTimeoutMonitorStarted = false;
        document.removeEventListener('visibilitychange', _handleAdminVisibilityChange);
        ['click', 'keydown', 'scroll', 'mousemove', 'touchstart'].forEach(function(evt) {
            document.removeEventListener(evt, resetActivityTimer);
        });
        window.closeConfirm();
        document.getElementById('confirmTitle').textContent='确认操作';
        document.getElementById('confirmMsg').textContent='确定要执行此操作吗？';
        window.closeAdminDetailModal();
        window.adminClosePhotoPreview();
        document.querySelectorAll('.report-detail-modal').forEach(function(modal) { closeAdminActionDialog(modal); });
        allowedTabs.forEach(function(tab) {
            var panel = document.getElementById('tab' + getTabDomName(tab));
            if (panel) { panel.innerHTML = ''; panel.__xtjLastSuccessfulHtml = ''; panel.__xtjLastSuccessfulNodes = null; }
        });
        allPosts = []; allLikes = []; allComments = []; allUsers = []; annList = [];
        allLoginEvents = []; allBehaviorEvents = []; allSecurityAlerts = []; allAuditLogs = []; allErrorLogs = [];
        reportsData = []; reportsLoading = false; reportsLoadError = '';
        resetReportsPage();
        bansData = []; mutesData = []; blacklistData = []; photosAdminData = [];
        adminAvatarCache = Object.create(null);
        _userActivityCache = _userFlagsCache = _flagDataRefs = null;
        _aiAdminConvUser = _aiAdminConvId = null;
        profileCurrentUser = ''; searchUser = ''; searchPost = '';
        adminTabDataLoaded = {}; adminDataLoadPromises = {};
        _allDataLoadPromise = null; adminDataLoading = false; adminDataLoadedAt = 0;
        registerAlertState.data = null;
        clearRegisterAlertBadge(); updateReportBadge();
        // Keep only the opaque pending mail job identity: it prevents duplicate
        // delivery after an uncertain response. Private drafts are discarded.
        try {
            sessionStorage.removeItem('xtj_email_draft_subject'); sessionStorage.removeItem('xtj_email_draft_content');
            var pendingMail=JSON.parse(sessionStorage.getItem('xtj_email_pending_job') || 'null');
            if (pendingMail && pendingMail.id) sessionStorage.setItem('xtj_email_pending_job',JSON.stringify({id:pendingMail.id}));
        } catch (_) {}
        clearSession();
        document.getElementById('dashboard').style.display = 'none';
        document.getElementById('loginWrap').style.display = 'flex';
        document.getElementById('loginName').value = '';
        document.getElementById('loginPw').value = '';
        var header = document.querySelector('.dash-header');
        if (header) header.classList.remove('admin-nav-open');
        var toggle = document.getElementById('adminNavToggle');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        document.getElementById('toastWrap').textContent = '';
        var auditNotice = document.getElementById('adminAuditNotice');
        if (auditNotice) { auditNotice.textContent=''; auditNotice.hidden=true; }
        document.getElementById('loginName').focus();
    }

    function hasSession() {
        try {
            var raw = localStorage.getItem(SESSION_KEY);
            if (!raw) return false;
            var s = JSON.parse(raw);
            return !!s && (Date.now() - Number(s.t || 0)) < ADMIN_SESSION_TTL_MS;
        } catch(e) { return false; }
    }

    async function tryRestoreAdminSession() {
        if (!API_BASE || !hasSession()) {
            clearSession();
            return false;
        }

        try {
            var res = await apiCall('GET', '/admin/verify');
            if (res && res.ok === true) {
                if (res.username) ADMIN = res.username;
                await initAdminClient();
                return true;
            }
            if (res && res.code === 'session_expired') clearSession();
        } catch (e) {
            if (e && e.status === 401) clearSession();
            else {
                var message='会话暂时无法验证：'+(e.message || '请稍后重试');
                showToast(message,'error');
                var errorEl=document.getElementById('loginErr');
                if (errorEl) {
                    errorEl.textContent=message+'。保留登录状态，恢复后可重试。';
                    var retry=document.createElement('button');retry.type='button';retry.textContent='重试恢复会话';
                    retry.onclick=function(){retry.disabled=true;tryRestoreAdminSession().finally(function(){retry.disabled=false;});};
                    errorEl.appendChild(retry);
                }
            }
        }

        return false;
    }

    // 安全说明：不再创建 Supabase 客户端，所有管理操作通过 API_BASE 执行
    // 独立 Tab 清单：不依赖 /admin/data 全量帖子/评论/点赞数组，打开或刷新时只拉取自身所需接口，避免首屏卡顿。
    var _ADMIN_INDEPENDENT_TAB_KEYS = {
        'ai': [],
        'stats': ['stats'],
        'online': [],
        'profile': [],
        'email': [],
        'support': [],
        'reports': ['reports'],
        'security': ['security-alerts', 'security-settings'],
        'audit': ['audit-logs'],
        'errorlog': ['error-logs'],
        'photos': ['photos'],
        'mutes': ['mutes'],
        'blacklist': ['blacklist'],
        'bans': ['bans'],
        'behavior': ['logins', 'login-events']
    };

    // ===================== 双击 Tab 刷新数据 =====================
    window.refreshAdminTab = async function(tab) {
        var normalized = tab || currentTab || 'ann';
        try {
            currentTab = normalized;
            saveCurrentTab();
            showToast('正在刷新数据...', 'info');

            var allTabs = allowedTabs;
            allTabs.forEach(function(t) {
                var panel = document.getElementById('tab' + getTabDomName(t));
                var btn = document.getElementById('tab' + getTabDomName(t) + 'Btn');
                if (panel) panel.classList.remove('active');
                if (btn) btn.classList.remove('active');
            });

            var panel = document.getElementById('tab' + getTabDomName(normalized));
            var btn = document.getElementById('tab' + getTabDomName(normalized) + 'Btn');
            if (panel) panel.classList.add('active');
            if (btn) btn.classList.add('active');
            syncAdminTabSemantics(normalized);

            if (normalized === 'ai' && _aiAdminSubTab === 'users' && (_aiAdminConvUser || _aiAdminConvId) && document.getElementById('aiAdminContent')) {
                renderAiAdminContent();
                showToast('数据已刷新', 'success');
            } else if (Object.prototype.hasOwnProperty.call(_ADMIN_INDEPENDENT_TAB_KEYS, normalized)) {
                _ADMIN_INDEPENDENT_TAB_KEYS[normalized].forEach(function(k) { adminTabDataLoaded[k] = false; });
                await loadTabDataIfNeeded(normalized);
                await window.renderTab(normalized);
                showToast('数据已刷新', 'success');
            } else {
                // loadAllData(true) 内部已清理懒加载缓存并执行 loadTabDataIfNeeded(currentTab) + renderTab(currentTab)
                await loadAllData(true);
                showToast('数据已刷新', 'success');
            }
        } catch(e) {
            showToast('刷新失败：' + e.message, 'error');
        }
    };

    function installAdminTabDoubleClickRefresh() {
        if (window.__xtjAdminTabDblRefresh) return;
        window.__xtjAdminTabDblRefresh = true;

        document.addEventListener('dblclick', function(e) {
            var btn = e.target && e.target.closest ? e.target.closest('.dash-header .dh-right button[id^="tab"]') : null;
            if (!btn) return;

            var onclickText = btn.getAttribute('onclick') || '';
            var match = onclickText.match(/switchTab\('([^']+)'\)/);
            if (!match || !match[1]) return;

            e.preventDefault();
            e.stopPropagation();
            window.refreshAdminTab(match[1]);
        }, true);
    }

    // ★ M48：visibilitychange 改为命名处理函数（保存引用），登录时可先移除再注册、
    // logout 时能精确 removeEventListener，避免匿名监听器随每次登录累积造成泄漏
    function _handleAdminVisibilityChange() {
        if (!document.hidden) {
            refreshRegisterAlerts().catch(function() {});
            if (_adminReportPollTimer) {
                loadReportsData({background:true}).then(function() {
                    if (currentTab === 'reports') {
                        var el = document.getElementById('tabReports');
                        if (el) renderReportsTab(el);
                    }
                }).catch(function() {});
            }
        }
    }

    async function initAdminClient() {
        document.getElementById('loginWrap').style.display = 'none';
        document.getElementById('dashboard').style.display = 'block';
        resetActivityTimer();
        saveSession();
        ensureRegisterAlertBadge();
        startSessionTimeoutMonitor();
        installAdminTabDoubleClickRefresh();
        
        // ★ 修复：与全局 allowedTabs 白名单对齐（含 online/profile/behavior），会话恢复时不再回落到默认 tab
        var savedTab = null;
        try { savedTab = localStorage.getItem(TAB_KEY); } catch(e) {}
        if (savedTab && allowedTabs.indexOf(savedTab) !== -1) {
            currentTab = savedTab;
            syncAdminTabSemantics(savedTab);
            allowedTabs.forEach(function(t) {
                var panel = document.getElementById('tab' + getTabDomName(t));
                var btn = document.getElementById('tab' + getTabDomName(t) + 'Btn');
                if (panel) panel.classList.remove('active');
                if (btn) btn.classList.remove('active');
            });
            var activePanel = document.getElementById('tab' + getTabDomName(savedTab));
            var activeBtn = document.getElementById('tab' + getTabDomName(savedTab) + 'Btn');
            if (activePanel) activePanel.classList.add('active');
            if (activeBtn) activeBtn.classList.add('active');
            if (Object.prototype.hasOwnProperty.call(_ADMIN_INDEPENDENT_TAB_KEYS, savedTab)) {
                // 独立 Tab 秒开：优先加载当前页，后台静默预热 /admin/data（skipTabReload 避免二次重绘）
                if (savedTab !== 'behavior' && activePanel) renderAdminTabLoading(activePanel, savedTab);
                try {
                    await loadTabDataIfNeeded(savedTab);
                    if (activePanel) activePanel.removeAttribute('aria-busy');
                    await window.renderTab(savedTab);
                } catch (tabErr) {
                    renderAdminTabLoadError(activePanel, savedTab, tabErr);
                }
                loadAllData(true, { skipTabReload: true }).catch(function() {});
            } else {
                // loadAllData(true) 已完成当前 Tab 的依赖加载与单次渲染，不再二次重复调用
                await loadAllData(true);
            }
        } else {
            await loadAllData();
        }
        startRegisterAlertPolling();

        // 首屏立即拉一次举报待处理徽标（非 reports 页后台加载），不再干等 30 秒才出现红点
        if (currentTab !== 'reports') {
            loadReportsData({ background: true }).catch(function() {});
        }

        if (_adminReportPollTimer) clearInterval(_adminReportPollTimer);
        _adminReportPollTimer = setInterval(async function() {
            try {
                // ★ 修复：页面隐藏时跳过轮询，恢复可见时由 visibilitychange 立即补一次
                if (document.hidden) return;
                await loadReportsData({background:true});
                if (currentTab === 'reports') {
                    var el = document.getElementById('tabReports');
                    if (el) renderReportsTab(el);
                }
            } catch (e) {
                // ★ P2-5 审计修复：轮询失败不再完全静默。数据仍保留上一次成功的（loadReportsData 保证），
                // 但停留在举报 Tab 时要刷新出失败提示与重试入口，否则徽标/列表会一直显示过期数据。
                if (currentTab === 'reports') {
                    var errEl = document.getElementById('tabReports');
                    if (errEl) renderReportsTab(errEl);
                }
            }
        }, 30000);
        // 恢复可见时立即补一轮（此前隐藏期间的变更要等下一个轮询周期）
        // ★ M48：先移除再注册，防止同页面多次登录/初始化叠加重复监听器
        document.removeEventListener('visibilitychange', _handleAdminVisibilityChange);
        document.addEventListener('visibilitychange', _handleAdminVisibilityChange);
    }

    // ===================== 管理员登录（通过 API 或本地回退） =====================
    window.doAdminLogin = async function() {
        var name = document.getElementById('loginName').value.trim();
        var pw = document.getElementById('loginPw').value;
        var err = document.getElementById('loginErr');
        var btn = document.querySelector('#loginWrap button');
        
        if (!API_BASE) {
            err.textContent = '后台 API 未配置，拒绝登录';
            return;
        }
        if (!name) { err.textContent = '请输入管理员账号'; return; }
        if (!pw) { err.textContent = '请输入密码'; return; }
        
        err.textContent = '';
        
        // 仅通过 API 认证 — 禁止直连 Supabase
        if (btn.disabled) return;
        btn.disabled = true;
        btn.textContent = '验证中...';
        var loginAbortController = new AbortController();
        // ★ P2-23 审计修复：超时值改用具名常量 ADMIN_LOGIN_TIMEOUT_MS（15s），
        // 便于与后端/其它超时统一调优；超时触发 abort 后由 catch 提示、finally 恢复按钮。
        var loginTimeout = setTimeout(function() { loginAbortController.abort(); }, ADMIN_LOGIN_TIMEOUT_MS);
        try {
            if (_adminLogoutPromise) await _adminLogoutPromise;
            var loginGeneration = ++_adminSessionGeneration;
            var res = await fetch(API_BASE + '/admin/login', {
                method: 'POST',
                credentials: 'include',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: name, password: pw }),
                signal: loginAbortController.signal
            });
            var data = await res.json().catch(function() { return {}; });
            if (loginGeneration !== _adminSessionGeneration) return;
            if (!res.ok || !data || data.ok !== true) {
                err.textContent = data && data.error ? data.error : '登录失败 (' + res.status + ')';
                btn.disabled = false;
                btn.textContent = '登录';
                return;
            }
            var loginToken = data.user_token;
            ADMIN = name;
            if (typeof loginToken === 'string' && loginToken.trim()) setToken(loginToken);
            else clearToken(); // The administrator Cookie remains valid during user-session outages.
            try {
                await initAdminClient();
            } catch (initErr) {
                ADMIN = null;
                clearToken();
                err.textContent = '初始化失败：' + (initErr && initErr.message || '未知错误');
                btn.disabled = false;
                btn.textContent = '登录';
                document.getElementById('loginWrap').style.display = 'flex';
                document.getElementById('dashboard').style.display = 'none';
                return;
            }
        } catch(e) {
            ADMIN = null;
            var errMsg = (e && e.message) || '未知网络错误';
            if (isFetchAbortError(e) || errMsg.indexOf('超时') >= 0) {
                err.textContent = '连接超时，请检查网络后重试';
            } else if (errMsg.indexOf('Failed to fetch') >= 0 || errMsg.indexOf('NetworkError') >= 0) {
                err.textContent = '无法连接后端API，请检查网络或API地址';
            } else {
                err.textContent = '登录失败: ' + errMsg;
            }
        } finally {
            clearTimeout(loginTimeout);
            btn.disabled = false;
            btn.textContent = '登录';
        }
    };

    window.confirmLogout = function() {
        showConfirm('退出管理后台', '确定要退出当前管理账号吗？', '确定退出', function() {
            window.doAdminLogout();
        });
    };

    window.doAdminLogout = async function() {
        if (_adminLogoutPromise) return _adminLogoutPromise;
        var companionToken = getToken();
        clearAdminClientState();
        var loginError = document.getElementById('loginErr');
        var controller = new AbortController();
        var timer = setTimeout(function() { controller.abort(); }, 15000);
        _adminLogoutPromise = (async function() {
            try {
                if (!API_BASE) throw new Error('后台 API 未配置');
                // The refresh Cookie is scoped to /api/user. Authenticate the
                // companion logout with the administrator Cookie before revoking it.
                var companionHeaders = { 'Content-Type': 'application/json' };
                if (companionToken) companionHeaders.Authorization = 'Bearer ' + companionToken;
                var companionResponse = await fetch(API_BASE + '/api/user/logout', {
                    method: 'POST', credentials: 'include', signal: controller.signal,
                    headers: companionHeaders, body: JSON.stringify({ admin_companion_logout: true })
                });
                var companionBody = await companionResponse.json().catch(function() { return {}; });
                // Retain the administrator credential for a retry until its
                // same-browser companion has been durably revoked.
                if (!companionResponse.ok || companionBody.ok !== true) throw new Error(companionBody.error || '附带站点会话退出尚未确认');
                var response = await fetch(API_BASE + '/admin/logout', {
                    method: 'POST', credentials: 'include', signal: controller.signal
                });
                var body = await response.json().catch(function() { return {}; });
                if (!response.ok || body.ok !== true) throw new Error(body.error || '退出状态尚未确认');
                if (loginError) loginError.textContent = '';
                return true;
            } catch (error) {
                if (loginError) loginError.textContent = '管理界面已退出，服务端撤销未确认：' + (error.name === 'AbortError' ? '请求超时' : error.message) + '。请重试退出。';
                if (loginError) {
                    var retry = document.createElement('button');
                    retry.type = 'button';
                    retry.textContent = '重试退出';
                    retry.onclick = function() { window.doAdminLogout(); };
                    loginError.appendChild(retry);
                }
                showToast('服务端退出未确认，请重试', 'error');
                return false;
            } finally {
                clearTimeout(timer);
                _adminLogoutPromise = null;
            }
        })();
        return _adminLogoutPromise;
    };

    // 登录表单键盘导航：Enter 切换到下一栏/提交
    var loginNameEl = document.getElementById('loginName');
    var loginPwEl = document.getElementById('loginPw');
    if (loginNameEl) loginNameEl.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            if (loginPwEl) loginPwEl.focus();
        }
    });
    if (loginPwEl) loginPwEl.addEventListener('keydown', function(e) {
        if (e.key === 'Enter') {
            e.preventDefault();
            window.doAdminLogin();
        }
    });

    // Event delegation for admin action buttons (safe alternative to inline onclick)
    document.addEventListener('click', function(e) {
        var btn = e.target && e.target.closest ? e.target.closest('[data-action="delete-comment"]') : null;
        if (btn) {
            e.preventDefault();
            var commentId = btn.getAttribute('data-comment-id') || '';
            if (commentId && typeof window.deleteAdminComment === 'function') {
                window.deleteAdminComment(commentId);
            }
        }
    });

    async function loadAllData(keepTab) {
        var opts = arguments[1] || {};
        // ★ M51：加载中重复调用不再直接 return（否则并发触发的刷新会被静默丢弃），
        // 改为复用 in-flight Promise，与 _loadSingleDataType 的 adminDataLoadPromises 模式保持一致。
        if (_allDataLoadPromise) return _allDataLoadPromise;
        var generation = ++_allDataLoadGeneration;
        var controller = new AbortController();
        _allDataAbortController = controller;
        adminDataLoading = true;
        var lockTimeout = setTimeout(function() {
            // 30s 安全阀除了释放占用，也使过期响应失效并中止网络请求。
            if (_allDataLoadGeneration !== generation) return;
            _allDataLoadGeneration++;
            if (_allDataAbortController === controller) _allDataAbortController = null;
            controller.abort();
            adminDataLoading = false;
            _allDataLoadPromise = null;
        }, 30000);
        var pending = (async function() {
        try {
            if (!API_BASE) {
            throw new Error('API 未配置或未登录，拒绝加载数据');
        }
        var apiData = await apiCall('GET', '/admin/data', null, { signal: controller.signal });
            if (generation !== _allDataLoadGeneration) return;
            
            var postData = apiData.posts || [];
                allPosts = postData.filter(function(p) { return p && p.is_deleted !== true && p.media_type !== AUTH_MARKER && p.media_type !== ADMIN_AUTH_MARKER && p.media_type !== DM_MARKER && p.media_type !== REPORT_MARKER && p.media_type !== '__user_info__' && p.media_type !== SECURITY_ALERT_MARKER && p.media_type !== AUDIT_LOG_MARKER && p.media_type !== CLIENT_ERROR_MARKER; });
            annList = apiData.announcements || [];
            allLikes = apiData.likes || [];
            allComments = apiData.comments || [];
            bansData = apiData.bans || [];
            adminTabDataLoaded.posts = true;
            adminTabDataLoaded.likes = true;
            adminTabDataLoaded.comments = true;
            adminTabDataLoaded.anns = true;
            adminTabDataLoaded.bans = true;

            var userMap = Object.create(null);
            allPosts.forEach(function(p) { if (p && p.user_name) userMap[p.user_name] = true; });
            allLikes.forEach(function(l) { if (l && l.user_name) userMap[l.user_name] = true; });
            allComments.forEach(function(c) { if (c && c.user_name) userMap[c.user_name] = true; });

            // ★ M50：重建 allUsers 时按 name 合并已有对象，保留此前合并的 info
            //（如 /admin/users 拉取、用户详情弹窗补充的授权/注册信息），避免刷新后被置空导致详情闪烁
            var prevUserByName = Object.create(null);
            allUsers.forEach(function(u) {
                if (u && u.name && !prevUserByName[u.name]) prevUserByName[u.name] = u;
            });
            Object.keys(prevUserByName).forEach(function(name){userMap[name]=true;});
            allUsers = Object.keys(userMap).sort().map(function(u) {
                return prevUserByName[u] || { name: u, info: null };
            });

            if (!keepTab) {
                switchTab('ann');
            } else if (!opts.skipTabReload) {
                // ★ 修复：刷新语义下清空 tab 级懒加载缓存（reports/mutes/blacklist 等），
                // 避免 loadTabDataIfNeeded 命中旧缓存导致刷新后仍显示过期数据。
                adminTabDataLoaded.reports = false;
                adminTabDataLoaded.mutes = false;
                adminTabDataLoaded.blacklist = false;
                adminTabDataLoaded.stats = false;
                adminTabDataLoaded['security-settings'] = false;
                adminTabDataLoaded['audit-logs'] = false;
                adminTabDataLoaded['error-logs'] = false;
                adminTabDataLoaded['login-events'] = false;
                adminTabDataLoaded.logins = false;
                adminTabDataLoaded.users = false;
                adminTabDataLoaded['security-alerts'] = false;
                adminTabDataLoaded.behavior = false;
                adminTabDataLoaded.photos = false;
                await loadTabDataIfNeeded(currentTab);
                if (generation !== _allDataLoadGeneration) return;
                window.renderTab(currentTab);
            }
            if (generation !== _allDataLoadGeneration) return;
            adminDataLoadedAt = Date.now();
        } catch(e) {
            if (generation === _allDataLoadGeneration && !isFetchAbortError(e)) {
                showToast('数据加载失败：'+e.message, 'error');
            }
            throw e;
        } finally {
            try { clearTimeout(lockTimeout); } catch (e) {}
            if (generation === _allDataLoadGeneration) {
                adminDataLoading = false;
                if (_allDataAbortController === controller) _allDataAbortController = null;
            }
        }
        })();
        _allDataLoadPromise = pending;
        try {
            return await pending;
        } finally {
            if (_allDataLoadPromise === pending) _allDataLoadPromise = null;
        }
    }

    async function loadTabDataIfNeeded(tab) {
        var normalized = tab; // blacklist 保持原样，不 normalize 为 bans
        var tabDataMap = {
            'ann': { key: 'anns' },
            'posts': { key: 'posts' },
            'likes': { key: 'likes' },
            'comments': { key: 'comments' },
            'bans': { key: 'bans' },
            'mutes': { key: 'mutes' },
            'reports': { key: 'reports' },
            'blacklist': { key: 'blacklist' },
            'stats': { key: 'stats' },
            'users': { key: 'users', loaders: ['users', 'logins', 'security-alerts', 'mutes'] },
            'uservisit': { key: 'users', loaders: ['users', 'logins', 'security-alerts', 'mutes'] },
            'security': { key: 'security-alerts', loaders: ['security-alerts', 'security-settings'] },
            'audit': { key: 'audit-logs' },
            'behavior': { key: 'behavior', loaders: ['logins'] },
            'errorlog': { key: 'error-logs' },
            'photos': { key: 'photos' },
            'logins': { key: 'login-events' },
            'errors': { key: 'error-logs' }
        };
        var info = tabDataMap[normalized];
        if (!info) return;
        if (info.loaders) {
            await Promise.all(info.loaders.map(function(dataType) {
                return _loadSingleDataType(dataType);
            }));
        } else {
            await _loadSingleDataType(info.key);
        }
    }

    async function _loadSingleDataType(dataType) {
        if (adminTabDataLoaded[dataType]) return;
        if (adminDataLoadPromises[dataType]) return adminDataLoadPromises[dataType];
        var pending = _loadSingleDataTypeUncached(dataType);
        adminDataLoadPromises[dataType] = pending;
        try {
            return await pending;
        } finally {
            if (adminDataLoadPromises[dataType] === pending) {
                delete adminDataLoadPromises[dataType];
            }
        }
    }

    async function _loadSingleDataTypeUncached(dataType) {
        try {
            if (dataType === 'users') {
                var userRes = await apiCall('GET', '/admin/users');
                if (!userRes || !Array.isArray(userRes.data)) throw new Error('用户目录响应无效');
                var previousUsers=Object.create(null);allUsers.forEach(function(user){previousUsers[user.name]=user;});
                var refreshedUsers=userRes.data.map(function(row){
                    // 修复：单条脏数据不应打断整批用户目录加载
                    var info={};try {info=JSON.parse(row.content || '{}');} catch (_) {}
                    return {name:row.user_name,info:mergeAdminUserInfo(previousUsers[row.user_name] && previousUsers[row.user_name].info,info)};
                });
                allUsers=refreshedUsers;
                adminTabDataLoaded.users=true;
            } else if (dataType === 'logins' || dataType === 'login-events') {
                var loginRes = await apiCall('GET', '/admin/login-events');
                allLoginEvents = (loginRes && loginRes.data) || [];
                allBehaviorEvents = (loginRes && loginRes.behavior) || [];
                adminTabDataLoaded.logins = true;
                adminTabDataLoaded['login-events'] = true;
            } else if (dataType === 'security-alerts') {
                var secRes = await apiCall('GET', '/admin/security-alerts');
                allSecurityAlerts = secRes.data || [];
                adminTabDataLoaded['security-alerts'] = true;
            } else if (dataType === 'security-settings') {
                var settingsRes = await apiCall('GET', '/admin/security-settings');
                if (settingsRes && settingsRes.settings) securitySettings = settingsRes.settings;
                adminTabDataLoaded['security-settings'] = true;
            } else if (dataType === 'audit-logs') {
                var auditRes = await apiCall('GET', '/admin/audit-logs');
                allAuditLogs = auditRes.data || [];
                adminTabDataLoaded['audit-logs'] = true;
            } else if (dataType === 'error-logs') {
                var errorRes = await apiCall('GET', '/admin/error-logs');
                allErrorLogs = errorRes.data || [];
                adminTabDataLoaded['error-logs'] = true;
            } else if (dataType === 'photos') {
                await loadPhotosAdminData();
                adminTabDataLoaded.photos = true;
            } else if (dataType === 'reports') {
                // ★ P2-5 审计修复：统一走 loadReportsData()。
                // 旧分支会把格式异常/空响应当成"没有举报"直接写进 reportsData，
                // 与 loadReportsData 的行为不一致；共用一条路径后，失败绝不覆盖上次成功的数据。
                await loadReportsData();
                adminTabDataLoaded.reports = true;
            } else if (dataType === 'mutes') {
                var muteRes = await apiCall('GET', '/admin/mutes');
                mutesData = muteRes.data || [];
                adminTabDataLoaded.mutes = true;
            } else if (dataType === 'bans') {
                await loadBansData();
                adminTabDataLoaded.bans = true;
            } else if (dataType === 'anns' || dataType === 'posts' || dataType === 'likes' || dataType === 'comments') {
                await loadAllData(true, { skipTabReload: true });
            } else if (dataType === 'blacklist') {
                var blacklistRes = await apiCall('GET', '/admin/blacklist');
                blacklistData = blacklistRes.data || [];
                adminTabDataLoaded.blacklist = true;
            }
        } catch(e) {
            console.warn('[admin] 懒加载数据失败:', dataType, e.message);
            throw e;
        }
    }

    function escapeHtml(s) {
        var d = document.createElement('div');
        d.textContent = s == null ? '' : String(s);
        // DOM textContent 转义不覆盖引号（引号只在属性上下文危险），
        // 手动补转义引号，保证 value="..."/data-*="..." 等属性拼接场景安全。
        return d.innerHTML.replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }

    function safeJsStr(s) {
        if (s == null) return '';
        // 对齐 core.js：先转义 &，再 \、'，双引号用 &quot;（HTML 属性解析器不认 \"）
        return String(s).replace(/&/g, '&amp;').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;').replace(/</g, '\\x3C').replace(/>/g, '\\x3E').replace(/\n/g, '\\n');
    }

    // ★ 2026-09-13 修复（M-10）：敏感信息默认遮罩。
    //   管理后台的「实时在线」「用户画像」等页面此前把 IP 与地理位置完整明文渲染，
    //   任何时刻打开后台（包括投屏、录屏、他人旁观、共享屏幕排查问题时）都会
    //   无差别暴露全体用户的精确位置，属于典型的最小必要原则违背。
    //   策略：默认遮罩关键位，提供「显示」按钮按需展开，展开状态仅存内存（刷新即复原），
    //   既满足日常排查（一眼扫过不需要精确 IP），也满足定位问题（点一下就能看全）。
    function maskIp(v) {
        var ip = String(v == null ? '' : v).trim();
        if (!ip || ip === '未记录') return ip || '未记录';
        if (ip.indexOf(':') >= 0) return ip.slice(0, Math.min(10, ip.length)) + '…';   // IPv6
        var parts = ip.split('.');
        if (parts.length === 4) return parts[0] + '.' + parts[1] + '.*.*';
        return ip.slice(0, 3) + '…';
    }
    function maskGeo(v) {
        var t = String(v == null ? '' : v).trim();
        if (!t || t === '未解析') return t || '未解析';
        // 保留到"市"一级足够排查（如「四川省成都市」），把区县/街道等精确信息遮掉。
        // 无法识别层级时只保留前 4 个字符。
        var m = t.match(/^(.*?[省市自治区](?:.*?[市区县])?)/);
        if (m && m[1] && m[1].length >= 3) return m[1] + (m[1].length < t.length ? '***' : '');
        return t.length > 4 ? t.slice(0, 4) + '***' : t;
    }
    // 经认证的管理员按用户要求完整显示 IP 和位置。
    var _showSensitiveInSession = true;
    function revealSensitive() {
        _showSensitiveInSession = true;
        try { showToast('已显示完整 IP 与位置'); } catch (e) {}
        if (typeof window.renderTab === 'function' && currentTab) { try { window.renderTab(currentTab); } catch (e) {} }
    }
    window.revealSensitive = revealSensitive;

    function getDisplayContent(content) {
        if (!content) return '';
        try {
            var parsed = JSON.parse(content);
            if (parsed && typeof parsed === 'object') {
                if (parsed.type === 'photo_wall') {
                    return '[照片] ' + (parsed.fileSize ? (parsed.fileSize / 1024).toFixed(0) + 'KB' : '');
                }
                if (parsed.text) return parsed.text;
                if (parsed.content) return parsed.content;
                if (parsed.title) return parsed.title;
            }
        } catch(e) {}
        return content;
    }

    function getAdminPostSummary(post) {
        var mediaType = String(post && post.media_type || '').toLowerCase();
        var hasImage = mediaType.indexOf('image') === 0 && !!(post && post.media_url);
        var rawContent = post && typeof post.content === 'string' ? post.content : '';
        var displayText = getDisplayContent(rawContent);
        var trimmedText = String(displayText || '').trim();
        try {
            var parsed = JSON.parse(rawContent || '{}');
            if (parsed && typeof parsed === 'object' && parsed.__type === '__xtj_post_v2__') {
                var parsedText = String(parsed.text || parsed.content || parsed.title || '').trim();
                return {
                    text: parsedText,
                    hasImage: hasImage,
                    isStructured: true
                };
            }
        } catch(e) {}
        return {
            text: trimmedText,
            hasImage: hasImage,
            isStructured: false
        };
    }

    function formatTime(d) {
        if (!d) return '';
        return new Date(d).toLocaleString();
    }

    function toAdminTimeMs(value) {
        var time = value ? new Date(value).getTime() : NaN;
        return Number.isFinite(time) ? time : 0;
    }

    function pickEarlierAdminIso(a, b) {
        if (!a) return b || null;
        if (!b) return a || null;
        return toAdminTimeMs(a) <= toAdminTimeMs(b) ? a : b;
    }

    function pickLaterAdminIso(a, b) {
        if (!a) return b || null;
        if (!b) return a || null;
        return toAdminTimeMs(a) >= toAdminTimeMs(b) ? a : b;
    }

    function getAdminUserEffectiveRegTime(info) {
        if (!info) return '';
        return info.reg_time || info.auth_created_at || '';
    }

    function mergeAdminUserInfo(base, next) {
        var left = base || {}, right = next || {};
        var merged = Object.assign({}, left, right);
        merged.reg_time = pickEarlierAdminIso(left.reg_time, right.reg_time);
        merged.auth_created_at = pickEarlierAdminIso(left.auth_created_at, right.auth_created_at);
        merged.last_visit = right.last_visit || null;
        var older = right.last_login && left.last_login && Date.parse(right.last_login) < Date.parse(left.last_login);
        var facts = older ? left : right;
        ['last_login','last_ip','last_ip_location','last_ip_location_ip','last_auth_event_id','last_device','last_device_id'].forEach(function(key) {
            merged[key] = facts[key] == null ? null : facts[key];
        });
        return merged;
    }

    // ★ 修复：头像请求去重 + 并发上限。
    // 此前 adminLoadAvatars 每次渲染都会对未缓存的用户重复发起请求（数百并发），
    // 且无 pending 占位。这里用 _adminAvatarFetching 记录 in-flight promise 复用。
    var _adminAvatarFetching = Object.create(null);
    var _adminAvatarInflight = 0;
    var _adminAvatarQueue = [];
    var ADMIN_AVATAR_MAX_CONCURRENCY = 8;

    function adminMediaSource(value) {
        if (!value) return '';
        return String(value).indexOf('/api/')===0 ? API_BASE.replace(/\/$/,'')+value : value;
    }
    function adminVersionedMedia(value,version) {
        var url=adminMediaSource(value);return url+(url.indexOf('?')>=0?'&':'?')+'v='+encodeURIComponent(version || 0);
    }

    async function fetchAdminAvatar(userName) {
        if (!userName) return null;
        if (adminAvatarCache[userName]) return adminAvatarCache[userName];
        // 复用 in-flight promise，避免同一用户重复请求
        if (_adminAvatarFetching[userName]) return _adminAvatarFetching[userName];
        var generation = _adminSessionGeneration;
        var p = (async function() {
            if (_adminAvatarInflight >= ADMIN_AVATAR_MAX_CONCURRENCY) {
                // 超出并发上限时排队等待，避免打爆服务端
                await new Promise(function(resolve) { _adminAvatarQueue.push(resolve); });
            }
            _adminAvatarInflight++;
            try {
                var resp = await fetch(API_BASE + '/api/avatar/public/' + encodeURIComponent(userName));
                if (!resp.ok) return null;
                var result = await resp.json();
                if (generation !== _adminSessionGeneration) return null;
                if (result.ok && result.avatar_url) {
                    adminAvatarCache[userName] = adminMediaSource(result.avatar_url);
                    return adminAvatarCache[userName];
                }
            } catch(e) {}
            return null;
        })();
        _adminAvatarFetching[userName] = p;
        try {
            return await p;
        } finally {
            delete _adminAvatarFetching[userName];
            _adminAvatarInflight--;
            var next = _adminAvatarQueue.shift();
            if (next) next();
        }
    }

    function _applyAdminAvatarEl(el, userName, url) {
        if (!el || !el.isConnected) return;
        if (url) {
            el.innerHTML = '<img src="' + escapeHtml(url) + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display=\'none\';this.parentElement.textContent=\'' + safeJsStr((userName || '?').slice(0, 1).toUpperCase()) + '\'">';
        } else {
            el.textContent = (userName || '?').slice(0, 1).toUpperCase();
            el.style.cssText = 'display:flex;align-items:center;justify-content:center;font-weight:600;font-size:14px;color:#fff;';
        }
    }

    function adminLoadAvatars() {
        var generation = _adminSessionGeneration;
        var avatars = document.querySelectorAll('.tab-panel.active [data-avatar-user], .modal-overlay.active [data-avatar-user], .report-detail-modal [data-avatar-user], #userDetailModal [data-avatar-user]');
        var elsByUser = Object.create(null);
        var missingNames = [];
        avatars.forEach(function(el) {
            var userName = el.getAttribute('data-avatar-user');
            if (!userName) return;
            if (adminAvatarCache[userName] !== undefined) {
                if (adminAvatarCache[userName] === null || !el.querySelector('img')) {
                    _applyAdminAvatarEl(el, userName, adminAvatarCache[userName]);
                }
                return;
            }
            if (!elsByUser[userName]) {
                elsByUser[userName] = [];
                missingNames.push(userName);
            }
            elsByUser[userName].push(el);
        });
        if (!missingNames.length) return;

        function fallbackChunk(chunk) {
            chunk.forEach(function(userName) {
                fetchAdminAvatar(userName).then(function(url) {
                    if (generation !== _adminSessionGeneration) return;
                    var finalUrl = url || null;
                    adminAvatarCache[userName] = finalUrl;
                    (elsByUser[userName] || []).forEach(function(el) { _applyAdminAvatarEl(el, userName, finalUrl); });
                }).catch(function() {
                    if (generation !== _adminSessionGeneration) return;
                    adminAvatarCache[userName] = null;
                    (elsByUser[userName] || []).forEach(function(el) { _applyAdminAvatarEl(el, userName, null); });
                });
            });
        }

        for (var i = 0; i < missingNames.length; i += 50) {
            (function(chunk) {
                if (!API_BASE) { fallbackChunk(chunk); return; }
                fetch(API_BASE + '/api/avatar/batch', {
                    method: 'POST',
                    credentials: 'include',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ users: chunk })
                }).then(function(resp) {
                    if (!resp.ok) throw new Error('batch ' + resp.status);
                    return resp.json();
                }).then(function(result) {
                    if (generation !== _adminSessionGeneration) return;
                    if (!result || !result.ok || !result.avatars || typeof result.avatars !== 'object') {
                        fallbackChunk(chunk);
                        return;
                    }
                    chunk.forEach(function(userName) {
                        var raw = result.avatars[userName];
                        var finalUrl = raw ? adminMediaSource(raw) : null;
                        adminAvatarCache[userName] = finalUrl;
                        (elsByUser[userName] || []).forEach(function(el) { _applyAdminAvatarEl(el, userName, finalUrl); });
                    });
                }).catch(function() {
                    if (generation !== _adminSessionGeneration) return;
                    fallbackChunk(chunk);
                });
            })(missingNames.slice(i, i + 50));
        }
    }

    function getSelectableAdminUsers() {
        return allUsers
            .map(function(u) { return (u && u.name ? String(u.name).trim() : ''); })
            .filter(function(name) { return !!name && name !== ADMIN; })
            .sort(function(a, b) { return a.localeCompare(b, 'zh-CN'); });
    }

    function isSelectableAdminUser(userName) {
        var normalized = String(userName || '').trim();
        if (!normalized || normalized === ADMIN) return false;
        return getSelectableAdminUsers().indexOf(normalized) !== -1;
    }

    function getAdminUserPickerElements(inputId) {
        return {
            root: document.getElementById(inputId + 'Picker'),
            hidden: document.getElementById(inputId),
            search: document.getElementById(inputId + 'Search'),
            list: document.getElementById(inputId + 'List')
        };
    }

    function buildAdminUserOptionsMarkup(inputId, query, selectedName) {
        var normalizedQuery = String(query || '').trim().toLowerCase();
        var selected = String(selectedName || '').trim();
        var users = getSelectableAdminUsers().filter(function(name) {
            return !normalizedQuery || name.toLowerCase().indexOf(normalizedQuery) !== -1;
        });
        if (!users.length) {
            return '<div class="admin-user-option admin-user-option-empty">无匹配用户</div>';
        }
        return users.map(function(name) {
            var activeClass = name === selected ? ' is-selected' : '';
            var escapedName = safeJsStr(name);
            return '<button type="button" class="admin-user-option' + activeClass + '" onclick="selectAdminUserOption(\'' + safeJsStr(inputId) + '\', \'' + escapedName + '\')">' + escapeHtml(name) + '</button>';
        }).join('');
    }

    window.filterAdminUserOptions = function(inputId) {
        var els = getAdminUserPickerElements(inputId);
        if (!els.search || !els.hidden || !els.list) return;
        var query = els.search.value || '';
        var selected = els.hidden.value || '';
        if (query.trim() !== selected.trim()) {
            els.hidden.value = '';
            if (els.root) els.root.classList.remove('has-selection');
        }
        els.list.innerHTML = buildAdminUserOptionsMarkup(inputId, query, selected);
    };

    window.selectAdminUserOption = function(inputId, userName) {
        var els = getAdminUserPickerElements(inputId);
        if (!els.search || !els.hidden || !els.list) return;
        els.hidden.value = userName;
        els.search.value = userName;
        if (els.root) els.root.classList.add('has-selection');
        els.list.innerHTML = buildAdminUserOptionsMarkup(inputId, userName, userName);
    };

    function buildAdminUserPicker(inputId, placeholder) {
        var users = getSelectableAdminUsers();
        var placeholderText = users.length ? (placeholder || '选择用户') : '暂无可选用户';
        return [
            '<div class="admin-user-picker' + (users.length ? '' : ' is-disabled') + '" id="' + inputId + 'Picker">',
            '<input type="hidden" id="' + inputId + '" value="">',
            '<div class="admin-user-picker-shell">',
            '<input id="' + inputId + 'Search" class="admin-user-input" placeholder="' + escapeHtml(placeholderText) + '" autocomplete="off" spellcheck="false" oninput="filterAdminUserOptions(\'' + inputId + '\')"' + (users.length ? '' : ' disabled') + '>',
            '<div class="admin-user-list" id="' + inputId + 'List">' + buildAdminUserOptionsMarkup(inputId, '', '') + '</div>',
            '</div>',
            '</div>'
        ].join('');
    }

    function validateAdminTargetUser(userName, inputId) {
        var normalized = String(userName || '').trim();
        var els = getAdminUserPickerElements(inputId);
        var input = els.search || els.hidden || document.getElementById(inputId);
        if (!normalized) {
            showToast('请选择用户', 'error');
            if (input) input.focus();
            return false;
        }
        if (normalized === ADMIN) {
            showToast('管理员不能在这里对自己执行操作', 'error');
            if (input) input.focus();
            return false;
        }
        if (!isSelectableAdminUser(normalized)) {
            showToast('请从用户列表中选择真实用户', 'error');
            if (input) input.focus();
            return false;
        }
        return true;
    }

    var _userFlagsCache = null;
    var _flagDataRefs = null;
    function getUserStateFlags(userName) {
        // ★ M49：失效键不再用“数组长度”——封禁/禁言/黑名单状态翻转但长度不变时标签会陈旧。
        // 本文件内三个名单数组只在接口加载后整体重新赋值（无 push / 原地 is_active 翻转），
        // 因此以“数组引用 + 30 秒过期重算”做失效指纹：引用变化或时效到期即重建缓存。
        var now = Date.now();
        if (!_userFlagsCache || !_flagDataRefs || _flagDataRefs.bans !== bansData || _flagDataRefs.mutes !== mutesData || _flagDataRefs.blacklist !== blacklistData || (now - (_userFlagsCache.ts || 0) > 30000)) {
            _userFlagsCache = { ts: now, bans: Object.create(null), mutes: Object.create(null), blacklist: Object.create(null) };
            _flagDataRefs = { bans: bansData, mutes: mutesData, blacklist: blacklistData };
            (bansData || []).forEach(function(b) { if (isModerationActive(b) && b.user_name) _userFlagsCache.bans[b.user_name] = true; });
            (mutesData || []).forEach(function(m) { if (isModerationActive(m) && m.user_name) _userFlagsCache.mutes[m.user_name] = true; });
            (blacklistData || []).forEach(function(bl) { if (isModerationActive(bl) && bl.user_name) _userFlagsCache.blacklist[bl.user_name] = true; });
        }
        return {
            isAdmin: userName === ADMIN,
            isBanned: !!_userFlagsCache.bans[userName],
            isMuted: !!_userFlagsCache.mutes[userName],
            isBlacklisted: !!_userFlagsCache.blacklist[userName]
        };
    }

    function isModerationActive(item) {
        if (!item || !item.is_active) return false;
        if (!item.expires_at) return true;
        var expMs = Date.parse(item.expires_at);
        return !Number.isFinite(expMs) || expMs > Date.now();
    }

    var _userActivityCache = null;
    function getUserActivityStats(userName) {
        var photosRef = (typeof photosAdminData !== 'undefined' && Array.isArray(photosAdminData)) ? photosAdminData : null;
        if (!_userActivityCache || _userActivityCache.postSource !== allPosts || _userActivityCache.likeSource !== allLikes || _userActivityCache.commentSource !== allComments || _userActivityCache.photoSource !== photosRef) {
            _userActivityCache = { posts: Object.create(null), likes: Object.create(null), comments: Object.create(null), photos: Object.create(null) };
            _userActivityCache.postSource = allPosts;
            _userActivityCache.likeSource = allLikes;
            _userActivityCache.commentSource = allComments;
            _userActivityCache.photoSource = photosRef;
            for (var i = 0; i < allPosts.length; i++) {
                var p = allPosts[i];
                if (!p || p.is_deleted === true || !p.user_name) continue;
                _userActivityCache.posts[p.user_name] = (_userActivityCache.posts[p.user_name] || 0) + 1;
            }
            for (var i = 0; i < allLikes.length; i++) {
                var l = allLikes[i];
                if (!l || !l.user_name) continue;
                _userActivityCache.likes[l.user_name] = (_userActivityCache.likes[l.user_name] || 0) + 1;
            }
            for (var i = 0; i < allComments.length; i++) {
                var c = allComments[i];
                if (!c || !c.user_name) continue;
                if (typeof c.content === 'string' && c.content.indexOf('__DELETED_BY_') === 0) continue;
                _userActivityCache.comments[c.user_name] = (_userActivityCache.comments[c.user_name] || 0) + 1;
            }
            if (photosRef) {
                for (var i = 0; i < photosRef.length; i++) {
                    var ph = photosRef[i];
                    if (!ph || !ph.user_name || ph.is_deleted === true) continue;
                    if (ph.media_url === '__deleted__' || ph.media_url === '__pw_del__') continue;
                    _userActivityCache.photos[ph.user_name] = (_userActivityCache.photos[ph.user_name] || 0) + 1;
                }
            }
        }
        return {
            posts: _userActivityCache.posts[userName] || 0,
            likes: _userActivityCache.likes[userName] || 0,
            comments: _userActivityCache.comments[userName] || 0,
            photos: _userActivityCache.photos[userName] || 0
        };
    }

    function buildUserTagMarkup(flags) {
        var html = '';
        if (flags.isBanned) html += '<span class="tag tag-banned">封禁中</span>';
        if (flags.isMuted) html += '<span class="tag tag-muted">禁言中</span>';
        if (flags.isBlacklisted) html += '<span class="tag tag-banned">黑名单</span>';
        return html;
    }

    function findActiveRecordByUser(list, userName) {
        return (list || []).find(function(item) {
            return item && item.user_name === userName && isModerationActive(item);
        }) || null;
    }

    function buildAdminActionToolbar(inputId, durationId, reasonId, durationLabel, reasonLabel, reasonPlaceholder) {
        return [
            '<input type="hidden" id="' + inputId + '" value="">',
            '<div class="admin-action-note">先设置时长和原因，再直接点击下方用户执行。</div>',
            '<div class="admin-action-toolbar">',
            '<div class="admin-field"><label>' + durationLabel + '</label><select id="' + durationId + '">',
            '<option value="1">1小时</option><option value="6">6小时</option><option value="12">12小时</option><option value="24" selected>1天</option><option value="72">3天</option><option value="168">7天</option><option value="720">30天</option><option value="0">永久</option>',
            '</select></div>',
            '<div class="admin-field"><label>' + reasonLabel + '</label><input id="' + reasonId + '" placeholder="' + escapeHtml(reasonPlaceholder) + '"></div>',
            '</div>'
        ].join('');
    }

    function buildAdminActionUserCards(kind) {
        var users = allUsers.filter(function(u) { return u.name !== ADMIN; }).slice();
        var activeList = kind === 'ban' ? bansData : (kind === 'mute' ? mutesData : blacklistData);
        users.sort(function(a, b) {
            var aActive = findActiveRecordByUser(activeList, a.name) ? 1 : 0;
            var bActive = findActiveRecordByUser(activeList, b.name) ? 1 : 0;
            if (bActive !== aActive) return bActive - aActive;
            var aStats = getUserActivityStats(a.name);
            var bStats = getUserActivityStats(b.name);
            return (bStats.posts - aStats.posts) || a.name.localeCompare(b.name);
        });
        if (!users.length) return '<div class="empty-state"><div class="text">暂无可操作用户</div></div>';
        return '<div class="admin-action-grid">' + users.map(function(u) {
            var stats = getUserActivityStats(u.name);
            var flags = getUserStateFlags(u.name);
            var info = u.info || {};
            var safeName = safeJsStr(u.name);
            var activeRecord = findActiveRecordByUser(activeList, u.name);
            var primaryLabel = kind === 'ban' ? '执行封禁' : (kind === 'mute' ? '执行禁言' : '加入黑名单');
            var primaryAction = kind === 'ban' ? 'applyBanToUser' : (kind === 'mute' ? 'applyMuteToUser' : 'applyBlacklistToUser');
            var liftAction = kind === 'ban' ? 'liftBanByUser' : (kind === 'mute' ? 'liftMuteByUser' : 'liftBlacklistByUser');
            var activeText = kind === 'ban' ? '当前封禁中' : (kind === 'mute' ? '当前禁言中' : '当前在黑名单');
            return [
                '<div class="user-card admin-action-card' + (flags.isBanned ? ' is-banned' : '') + (flags.isMuted ? ' is-muted' : '') + '">',
                '<div class="user-card-head">',
                '<div class="user-avatar' + (flags.isBanned ? ' banned-avatar' : (flags.isMuted ? ' muted-avatar' : '')) + '" data-avatar-user="' + escapeHtml(u.name) + '">' + (adminAvatarCache[u.name] ? '<img src="' + escapeHtml(adminAvatarCache[u.name]) + '" style="width:100%;height:100%;object-fit:cover;border-radius:50%;" onerror="this.style.display=\'none\';this.parentElement.textContent=\'' + safeJsStr((u.name || '?').slice(0, 1).toUpperCase()) + '\'">' : escapeHtml((u.name || '?').slice(0, 1).toUpperCase())) + '</div>',
                '<div class="user-card-name"><strong>' + escapeHtml(u.name) + '</strong><div class="user-tags">' + buildUserTagMarkup(flags) + '</div></div>',
                '</div>',
                '<div class="user-card-stats"><div class="user-stat-item"><div class="num">' + stats.posts + '</div><div class="lbl">帖子</div></div><div class="user-stat-item"><div class="num">' + stats.likes + '</div><div class="lbl">点赞</div></div><div class="user-stat-item"><div class="num">' + stats.comments + '</div><div class="lbl">评论</div></div></div>',
                '<div class="user-card-meta">',
                '<div class="meta-row"><span class="label">最近登录</span><span class="value">' + escapeHtml((info.last_login || info.last_visit) ? formatTime(info.last_login || info.last_visit) : '-') + '</span></div>',
                '<div class="meta-row"><span class="label">注册时间</span><span class="value">' + escapeHtml(getAdminUserEffectiveRegTime(info) ? formatTime(getAdminUserEffectiveRegTime(info)) : '-') + '</span></div>',
                '<div class="meta-row"><span class="label">当前状态</span><span class="value">' + escapeHtml(activeRecord ? activeText : '可执行操作') + '</span></div>',
                '</div>',
                '<div class="user-card-actions">',
                activeRecord
                    ? '<button class="btn-sm del" onclick="' + liftAction + '(\'' + safeName + '\')">解除</button>'
                    : '<button class="btn-sm primary" onclick="' + primaryAction + '(\'' + safeName + '\')">' + primaryLabel + '</button>',
                '</div>',
                '</div>'
            ].join('');
        }).join('') + '</div>';
    }

    window.applyBanToUser = function(userName) {
        // ★ 修复：快捷封禁卡片此前依赖只存在于"添加封禁"弹窗里的
        // #banUserName/#banDuration/#banReason，弹窗未打开时 addBan() 会因
        // null.value 抛 TypeError 崩溃。弹窗元素不存在时回退 quickBanUser
        // （prompt + 确认框，不依赖弹窗 DOM）。
        var input = document.getElementById('banUserName');
        if (input && document.getElementById('banDuration') && document.getElementById('banReason')) {
            input.value = userName;
            window.addBan();
        } else if (typeof window.quickBanUser === 'function') {
            window.quickBanUser(userName);
        } else {
            showToast('请先在封禁管理页打开添加封禁弹窗', 'error');
        }
    };

    window.applyMuteToUser = function(userName) {
        var input = document.getElementById('muteUserName');
        if (input && document.getElementById('muteDuration') && document.getElementById('muteReason')) {
            input.value = userName;
            window.addMute();
        } else if (typeof window.quickMuteUser === 'function') {
            window.quickMuteUser(userName);
        } else {
            showToast('请先在禁言管理页打开添加禁言弹窗', 'error');
        }
    };

    window.applyBlacklistToUser = function(userName) {
        var input = document.getElementById('blacklistUserName');
        if (input && document.getElementById('blacklistReason')) {
            input.value = userName;
            window.addBlacklist();
        } else if (typeof window.quickBlacklistUser === 'function') {
            window.quickBlacklistUser(userName);
        } else {
            showToast('请先打开添加黑名单弹窗', 'error');
        }
    };

    window.liftBanByUser = function(userName) {
        var activeRecord = findActiveRecordByUser(bansData, userName);
        if (activeRecord) window.liftBan(activeRecord.id);
    };

    window.liftMuteByUser = function(userName) {
        var activeRecord = findActiveRecordByUser(mutesData, userName);
        if (activeRecord) window.liftMute(activeRecord.id);
    };

    window.liftBlacklistByUser = function(userName) {
        var activeRecord = findActiveRecordByUser(blacklistData, userName);
        if (activeRecord) window.liftBlacklist(activeRecord.id);
    };

    function renderTab(tab) {
        return window.renderTab(tab);
    }

    function renderAnnTab(el) {
        var h = '<div class="card"><h3>发布新公告</h3>';
        h += '<input type="text" id="adminAnnTitleInp" placeholder="输入公告标题（可选）" style="width:100%;margin-bottom:8px;padding:10px 12px;border-radius:12px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:14px;outline:none;box-sizing:border-box;">';
        h += '<textarea id="adminAnnInp" placeholder="输入公告内容（可选）" maxlength="2000"></textarea>';
        h += '<div class="publish-row"><button class="btn-sm primary" onclick="publishAdminAnn()">发布公告</button></div></div>';
        h += '<div class="card"><h3>公告列表（' + annList.length + '条）</h3>';
        if (!annList.length) {
            h += '<div class="empty">暂无公告</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>标题</th><th>内容</th><th>发布者</th><th>发布时间</th><th>操作</th></tr></thead><tbody>';
            annList.forEach(function(a) {
                var displayTitle = '-', displayContent = a.content || '';
                if (a.content) {
                    try { var p = JSON.parse(a.content); if (p.title !== undefined) { displayTitle = p.title || '-'; displayContent = p.content || ''; } } catch(e) {}
                }
                var titlePreview = displayTitle ? escapeHtml(displayTitle) : '-';
                var preview = (displayContent || '').slice(0, 60);
                if (displayContent && displayContent.length > 60) preview += '...';
                h += '<tr><td>' + titlePreview + '</td><td>' + escapeHtml(preview || '-') + '</td><td>' + escapeHtml(a.user_name) + '</td><td>' + formatTime(a.created_at) + '</td>';
                h += '<td><button class="btn-sm del" onclick="deleteAdminAnn(\'' + safeJsStr(a.id) + '\')">删除</button></td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    }

    // ===================== 用户列表一键操作（通过 API） =====================
    window.quickMuteUser = function(userName) {
        if (userName === ADMIN) { showToast('不能对管理员执行此操作', 'error'); return; }
        var hours = prompt('请输入禁言时长（小时），0=永久禁言：', '24');
        if (hours === null) return;
        hours = parseInt(hours);
        if (isNaN(hours) || hours < 0) { showToast('请输入有效的小时数', 'error'); return; }
        showConfirm('禁言用户', '确认禁言 ' + userName + (hours > 0 ? ' ' + hours + '小时' : ' 永久') + '？', '确认禁言', async function() {
            try {
                await apiCall('POST', '/admin/mute', {
                        user_name: userName,
                        duration_hours: hours,
                        reason: '管理员操作'
                    });
                await loadMutesData();
                renderTab(currentTab);
                showToast('已禁言 ' + userName, 'success');
            } catch(e) { showToast('禁言失败: ' + e.message, 'error'); }
        });
    };

    window.quickBanUser = function(userName) {
        if (userName === ADMIN) { showToast('不能对管理员执行此操作', 'error'); return; }
        var hours = prompt('请输入拉黑封禁时长（小时），0=永久拉黑封禁：', '24');
        if (hours === null) return;
        hours = parseInt(hours);
        if (isNaN(hours) || hours < 0) { showToast('请输入有效的小时数', 'error'); return; }
        showConfirm('拉黑封禁', '确认拉黑封禁 ' + userName + (hours > 0 ? ' ' + hours + '小时' : ' 永久') + '？', '确认拉黑封禁', async function() {
            try {
                await apiCall('POST', '/admin/ban', {
                    user_name: userName,
                    duration_hours: hours,
                    reason: '管理员操作'
                });
                await loadBansData();
                renderTab(currentTab);
                showToast('已拉黑封禁 ' + userName, 'success');
            } catch(e) { showToast('拉黑封禁失败: ' + e.message, 'error'); }
        });
    };

    window.confirmDeleteUser = function(userName) {
        if (userName === ADMIN) { showToast('不能对管理员执行此操作', 'error'); return; }
        showConfirm('注销用户账号', '确认注销用户「' + userName + '」吗？账号将无法再登录，登录信息、邮箱、设备与位置记录、自定义模型密钥和 AI 私有数据会被清除，昵称也不能再被别人注册。他发过的帖子、照片、视频、评论、点赞和聊天消息都会保留。', '确认注销', function() {
            window.deleteUserAccount(userName);
        });
    };

    window.deleteUserAccount = async function(userName) {
        // ★ 修复：删除动作此前只靠 confirmDeleteUser 里的 ADMIN 判断保护，
        //   而 deleteUserAccount 本身是全局可调用的（控制台/其他代码路径可绕过确认层）。
        //   这里补同样的兜底，避免唯一管理员账号被直接删除。
        if (String(userName || '') === String(ADMIN)) { showToast('不能对管理员执行此操作', 'error'); return; }
        try {
            await apiCall('DELETE', '/admin/user/' + encodeURIComponent(userName));
            showToast('用户账号已注销（发布的内容已保留）', 'success');
            await loadAllData(true);
            renderTab('users');
        } catch(e) {
            showToast('删除用户失败：' + e.message, 'error');
        }
    };

    async function renderCommentsTab(el) {
        var h = '<div class="card"><h3>评论记录（' + allComments.length + '条）</h3>';
        if (!allComments.length) { h += '<div class="empty">暂无评论数据</div>'; }
        else {
            h += '<div class="table-wrap"><table><thead><tr><th>用户</th><th>评论内容</th><th>时间</th><th>状态</th><th>操作</th></tr></thead><tbody>';
            var recentComments = allComments.slice(0, 500);
            recentComments.forEach(function(c) {
                var isDeleted = c.content && c.content.startsWith('__DELETED_BY_');
                var displayContent = c.content || '';
                var deletedBy = '';
                if (isDeleted) {
                    var m = c.content.match(/^__DELETED_BY_(.+?)__/);
                    deletedBy = m ? m[1] : 'unknown';
                    displayContent = c.content.replace(/^__DELETED_BY_.+?__/, '');
                }
                h += '<tr><td>' + escapeHtml(c.user_name || '') + '</td>';
                h += '<td style="max-width:300px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(displayContent) + '</td>';
                h += '<td>' + formatTime(c.created_at) + '</td>';
                if (isDeleted) {
                    h += '<td><span class="badge badge-red">已删除</span><br><span style="font-size:11px;color:var(--text-muted);">by ' + escapeHtml(deletedBy) + '</span></td>';
                    h += '<td>-</td>';
                } else {
                    h += '<td><span class="badge badge-green">正常</span></td>';
                    h += '<td><button type="button" class="btn-sm del" data-action="delete-comment" data-comment-id="' + escapeHtml(String(c.id)) + '">删除</button></td>';
                }
                h += '</tr>';
            });
            h += '</tbody></table></div>';
            if (allComments.length > 500) h += '<div class="empty">仅显示最近500条记录</div>';
        }
        h += '</div>';
        el.innerHTML = h;
    }

    // ===================== 公告：通过 API 发布 =====================
    window.publishAdminAnn = async function() {
        var titleInp = document.getElementById('adminAnnTitleInp');
        var contentInp = document.getElementById('adminAnnInp');
        var title = (titleInp.value || '').trim();
        var content = (contentInp.value || '').trim();
        
        if (!title && !content) { showToast('请至少填写标题或内容', 'error'); return; }
        
        try {
            await apiCall('POST', '/admin/announcement', { title: title, content: content });
            titleInp.value = '';
            contentInp.value = '';
            await loadAllData(true);
            showToast('公告已发布', 'success');
        } catch(e) { showToast('发布失败: ' + e.message, 'error'); }
    };

    // ===================== 通过 API 删除 =====================
    window.deleteAdminAnn = function(id) {
        var ann = annList.find(function(x) { return x.id === id; });
        var rawAnnContent = ann && ann.content ? String(ann.content) : '';
        var annText = rawAnnContent;
        if (rawAnnContent && rawAnnContent.charAt(0) === '{') {
            try {
                var parsedAnn = JSON.parse(rawAnnContent);
                if (parsedAnn && typeof parsedAnn === 'object') {
                    annText = [parsedAnn.title, parsedAnn.content].filter(Boolean).join('：') || rawAnnContent;
                }
            } catch (_) {}
        }
        var preview = annText.slice(0, 50);
        if (preview && annText.length > 50) preview += '...';
        
        showConfirm('删除公告', '您确定要删除此公告吗？\n\n' + (preview ? '公告内容：' + preview + '\n\n' : '') + '删除后所有用户将无法查看此公告，此操作不可恢复。', '确认删除', async function() {
            try {
                if (!API_BASE) throw new Error('未配置 API_BASE，无法删除');
                await apiCall('DELETE', '/admin/announcement/' + encodeURIComponent(id));
                await loadAllData(true);
                showToast('公告已成功删除', 'success');
            } catch(e) { showToast('删除失败: ' + e.message, 'error'); }
        });
    };

    window.deleteAdminPost = function(id) {
        var post = allPosts.find(function(x) { return x.id === id; });
        var displayText = post ? getDisplayContent(post.content) : '';
        var preview = (displayText || '').slice(0, 50);
        if (displayText && displayText.length > 50) preview += '...';
        
        showConfirm('删除帖子', '您确定要删除此帖子吗？\n\n' + (post ? '发布者：' + (post.user_name || '') + '\n' : '') + (preview ? '内容：' + preview + '\n\n' : '') + '删除后此帖子及相关的点赞和评论都会被移除，此操作不可恢复。', '确认删除', async function() {
            try {
                if (!API_BASE) throw new Error('未配置 API_BASE，无法删除');
                await apiCall('DELETE', '/admin/post/' + encodeURIComponent(id));
                // The delete already succeeded; a failed list refresh must not be
                // reported as "删除失败" or leave the deleted row on screen.
                allPosts = (allPosts || []).filter(function(x) { return String(x.id) !== String(id); });
                try { if (typeof window.renderTab === 'function') window.renderTab(currentTab); } catch (_) {}
                showToast('帖子已成功删除', 'success');
                try { await loadAllData(true); } catch (_) { showToast('已删除，但列表刷新失败，请手动刷新', 'error'); }
            } catch(e) { showToast('删除失败: ' + e.message, 'error'); }
        });
    };

    window.deleteAdminComment = function(id) {
        var idStr = String(id);
        var comment = allComments.find(function(c) { return String(c.id) === idStr; });
        var preview = comment ? (comment.content || '').slice(0, 50) : '';
        if (preview && comment.content && comment.content.length > 50) preview += '...';
        
        showConfirm('删除评论', '您确定要删除此评论吗？\n\n' + (comment ? '发布者：' + (comment.user_name || '') + '\n' : '') + (preview ? '内容：' + preview + '\n\n' : '') + '评论及其回复将从数据库中彻底删除，无法恢复。', '确认删除', async function() {
            try {
                if (!API_BASE) throw new Error('未配置 API_BASE，无法删除');
                await apiCall('DELETE', '/admin/comment/' + encodeURIComponent(idStr));
                await loadAllData(true);
                showToast('评论及其回复已彻底删除', 'success');
            } catch(e) { showToast('删除失败: ' + e.message, 'error'); }
        });
    };

    // ★ 修复：搜索框 200ms 防抖 + 重绘后 rAF 恢复焦点并置光标尾部，
    // 避免每敲一个字符整表重渲染导致输入框被替换、焦点丢失（多关键字搜索不可用）
    var _userSearchTimer = null;
    var _postSearchTimer = null;
    window.searchUserInp = function() {
        var inp = document.getElementById('userSearchInp');
        searchUser = (inp ? inp.value : searchUser).trim();
        if (_userSearchTimer) clearTimeout(_userSearchTimer);
        _userSearchTimer = setTimeout(function() {
            renderTab('users');
            requestAnimationFrame(function() {
                var el = document.getElementById('userSearchInp');
                if (el) {
                    var len = el.value.length;
                    try { el.focus(); el.setSelectionRange(len, len); } catch(e) {}
                }
            });
        }, 200);
    };
    window.searchPostInp = function() {
        var inp = document.getElementById('postSearchInp');
        searchPost = (inp ? inp.value : searchPost).trim();
        if (_postSearchTimer) clearTimeout(_postSearchTimer);
        _postSearchTimer = setTimeout(function() {
            adminPostsFiltered = filterAdminPosts();
            adminPostsRendered = 0;
            var count = document.getElementById('adminPostsCount');
            if (count) count.textContent = String(adminPostsFiltered.length);
            var host = document.getElementById('adminPostsTableHost');
            if (host) host.replaceChildren();
            renderAdminPostsPage();
        }, 200);
    };

    window.toggleTheme = function() {
        var html = document.documentElement;
        var isDark = html.getAttribute('data-theme') === 'dark';
        if (isDark) { html.removeAttribute('data-theme'); try { localStorage.setItem('xtj-admin-theme', 'light'); } catch(e) {} }
        else { html.setAttribute('data-theme', 'dark'); try { localStorage.setItem('xtj-admin-theme', 'dark'); } catch(e) {} }
    };

    function applySavedAdminTheme() {
        var saved = null;
        try { saved = localStorage.getItem('xtj-admin-theme'); } catch(e) {}
        if (saved === 'dark' || (!saved && window.matchMedia('(prefers-color-scheme: dark)').matches)) {
            document.documentElement.setAttribute('data-theme', 'dark');
        }
    }

    var adminSessionRestoreStarted = false;

    (function bootAdminSessionRestore() {
        function runRestore() {
            if (adminSessionRestoreStarted) return;
            adminSessionRestoreStarted = true;
            applySavedAdminTheme();
            tryRestoreAdminSession().then(function(restored) {
                if (!restored) {
                    try {
                        document.getElementById('loginWrap').style.display = 'flex';
                        document.getElementById('dashboard').style.display = 'none';
                    } catch (e) {}
                }
            }).catch(function() {
                clearSession();
                try {
                    document.getElementById('loginWrap').style.display = 'flex';
                    document.getElementById('dashboard').style.display = 'none';
                } catch (e) {}
            });
        }

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', runRestore, { once: true });
            return;
        }
        runRestore();
    })();

    var reportsData = [];
    var reportsPage = {status:'all',total:null,pending:null,actioned:null,filtered:null,cursor:null,hasMore:false,extended:false};
    var reportsRequestGeneration = 0;
    function resetReportsPage(status) {
        reportsRequestGeneration++;
        reportsPage = {status:status || 'all',total:null,pending:null,actioned:null,filtered:null,cursor:null,hasMore:false,extended:false};
    }
    // ★ P2-5 审计修复：举报列表的 loading / error / data 三态。
    // 旧实现失败时把 reportsData 清空，渲染层于是显示"暂无举报"——
    // 请求失败被伪装成"确实没有举报"，管理员会漏掉真实待处理举报。
    // 现在：失败保留上一次成功的数据，只记录 reportsLoadError，由渲染层显示失败 + 重试入口。
    var reportsLoading = false;
    var reportsLoadError = '';

    function updateReportBadge() {
        var badge = document.getElementById('reportBadge');
        if (!badge) return;
        var pending = reportsPage.pending === null ? reportsData.filter(function(r) { return r.status === 'pending'; }).length : reportsPage.pending;
        if (pending > 0 && currentTab !== 'reports') {
            badge.textContent = pending > 99 ? '99+' : pending;
            badge.style.display = '';
        } else {
            badge.style.display = 'none';
        }
    }

    // ★ 修复：此处的旧版 window.handleReportDetail 为重复定义（被后文覆盖，永不生效），
    // 已删除；仅保留后文完整版本（含「分类 report_category」字段、escapeHtml 转义）。

    window.doDeleteReportPost = function(id) {
        var r = reportsData.find(function(x) { return String(x.id) === String(id); });
        showConfirm('删除内容', '确认删除被举报的' + (r && r.target_type === 'photo' ? '照片' : '帖子') + '？此操作不可撤销。', '确认删除', async function() {
            try {
                await apiCall('POST', '/admin/report/' + id + '/delete-post');
                await loadReportsData();
                closeAdminActionDialog(document.querySelector('.report-detail-modal'));
                renderTab('reports');
                showToast('内容已删除，举报已处理', 'success');
            } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        });
    };

    window.doBanReportUser = function(id) {
        var r = reportsData.find(function(x) { return String(x.id) === String(id); });
        if (!r || !r.target_user) { showToast('无法确定被举报用户', 'error'); return; }
        showConfirm('封禁用户', '确认封禁用户 ' + r.target_user + '？\n\n将封禁 72 小时（3 天）。', '确认封禁', async function() {
            try {
                if (!API_BASE) {
                    throw new Error('API 未配置，拒绝操作');
                }
                await apiCall('POST', '/admin/report/' + id + '/ban-user', { duration_hours: 72 });
                await loadReportsData();
                await loadBansData();
                closeAdminActionDialog(document.querySelector('.report-detail-modal'));
                renderTab('reports');
                showToast('用户已封禁，举报已处理', 'success');
            } catch(e) { showToast('操作失败: ' + (e && e.message ? e.message : '请重试'), 'error'); }
        });
    };

    window.doMarkReportActioned = function(id) {
        showConfirm('标记处理', '确认将此举报标记为已处理？', '确认', async function() {
            try {
                await apiCall('PUT', '/admin/report/' + id, { status: 'actioned' });
                await loadReportsData();
                closeAdminActionDialog(document.querySelector('.report-detail-modal'));
                renderTab('reports');
                showToast('举报已处理', 'success');
            } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        });
    };

    // G9 修复：in-flight 锁，防止慢网络下双击重复提交
    var _respondReportLock = false;
    window.doRespondReport = async function(id) {
        if (_respondReportLock) return;
        var textarea = document.getElementById('reportResponse_' + id);
        if (!textarea) return;
        var response = textarea.value.trim();
        if (!response) { showToast('请输入回复内容', 'error'); return; }
        _respondReportLock = true;
        try {
            await apiCall('PUT', '/admin/report/' + id + '/respond', { response: response });
            await loadReportsData();
            closeAdminActionDialog(document.querySelector('.report-detail-modal'));
            renderTab('reports');
            showToast('已回复并处理', 'success');
        } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        finally { _respondReportLock = false; }
    };

    window.dismissReport = function(id) {
        showConfirm('驳回举报', '确认将此举报标记为已驳回？', '确认驳回', async function() {
            try {
                await apiCall('PUT', '/admin/report/' + id, { status: 'dismissed' });
                await loadReportsData();
                renderTab('reports');
                showToast('举报已驳回', 'success');
            } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        });
    };

    var bansData = [];

    async function loadBansData() {
        try {
            var data = await apiCall('GET', '/admin/bans');
            bansData = data.data || [];
            if (typeof adminTabDataLoaded === 'object' && adminTabDataLoaded) adminTabDataLoaded.bans = true;
        } catch(e) { throw e; }
    }

    window.showAddBanModal = function() {
        var modal = document.createElement('div');
        modal.className = 'report-detail-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:20px;';
        modal.onclick = function(e) { if (e.target === modal) closeAdminActionDialog(modal); };

        var box = document.createElement('div');
        box.className = 'admin-modal-card';
        box.style.cssText = 'max-width:460px;';
        box.onclick = function(e) { e.stopPropagation(); };

        var html = '<h3 style="margin:0 0 16px;">添加拉黑封禁</h3>';
        html += '<div style="margin-bottom:12px;"><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">用户名</label>';
        html += buildAdminUserPicker('banUserName', '选择拉黑封禁用户');
        html += '</div>';
        html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">';
        html += '<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">拉黑封禁时长</label><select id="banDuration" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;">';
        html += '<option value="1">1小时</option><option value="6">6小时</option><option value="12">12小时</option><option value="24" selected>1天</option><option value="72">3天</option><option value="168">7天</option><option value="720">30天</option><option value="0">永久</option>';
        html += '</select></div>';
        html += '<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">原因</label><input id="banReason" placeholder="违反社区规定" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;"></div>';
        html += '</div>';
        html += '<div style="display:flex;gap:8px;justify-content:flex-end;">';
        html += '<button class="btn-sm" onclick="closeAdminActionDialog(this.closest(\'.report-detail-modal\'))">取消</button>';
        // ★ 审计修复：确认按钮补 id（弹窗与举报详情弹窗共用 .report-detail-modal 类名，
        //   旧 addBan 用全局 querySelector 取按钮/关闭弹窗，堆叠时会命中错误弹窗）。
        html += '<button class="btn-sm primary" id="banConfirmBtn" onclick="addBan()">确认拉黑封禁</button>';
        html += '</div>';

        box.innerHTML = html;
        modal.appendChild(box);
        document.body.appendChild(modal);
        openAdminDialog(modal, function() { closeAdminActionDialog(modal); });
    };

    // ★ 审计修复：addBan 此前无 in-flight 锁（G9 已给 mute/blacklist 加锁，此处遗漏），
    //   双击可重复提交封禁；且经全局 querySelector 取按钮/关弹窗，与举报详情弹窗
    //   共用类名时会命中错误弹窗。现对齐 mute 模式加布尔锁，并用确认按钮 id +
    //   closest 精确持有本次弹窗引用。
    var _addBanLock = false;
    window.addBan = async function() {
        if (_addBanLock) return;
        var userName = document.getElementById('banUserName').value.trim();
        var duration = parseInt(document.getElementById('banDuration').value);
        var reason = document.getElementById('banReason').value.trim();
        if (!validateAdminTargetUser(userName, 'banUserName')) return;
        _addBanLock = true;
        var btn = document.getElementById('banConfirmBtn') || document.querySelector('.report-detail-modal button.primary');
        var modal = (btn && btn.closest('.report-detail-modal')) || null;
        if (btn) btn.disabled = true;
        try {
            await apiCall('POST', '/admin/ban', { user_name: userName, duration_hours: duration, reason: reason || '违反社区规定' });
            if (modal) closeAdminActionDialog(modal);
            else closeAdminActionDialog(document.querySelector('.report-detail-modal'));
            await loadBansData();
            renderTab('bans');
            showToast('已拉黑封禁 ' + userName, 'success');
        } catch(e) {
            showToast('拉黑封禁失败: ' + e.message, 'error');
            if (btn) btn.disabled = false;
        } finally {
            _addBanLock = false;
        }
    };

    window.liftBan = function(id) {
        showConfirm('解除拉黑封禁', '确认解除该用户的拉黑封禁？', '确认解除', async function() {
            try {
                await apiCall('PUT', '/admin/ban/' + id + '/lift');
                await loadBansData();
                renderTab('bans');
                showToast('已解除拉黑封禁', 'success');
            } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        });
    };

    var mutesData = [];

    var blacklistData = [];

    async function loadMutesData() {
        try {
            var data = await apiCall('GET', '/admin/mutes');
            mutesData = data.data || [];
            if (typeof adminTabDataLoaded === 'object' && adminTabDataLoaded) adminTabDataLoaded.mutes = true;
        } catch(e) { throw e; }
    }

    window.showAddMuteModal = function() {
        var modal = document.createElement('div');
        modal.className = 'report-detail-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:20px;';
        modal.onclick = function(e) { if (e.target === modal) closeAdminActionDialog(modal); };

        var box = document.createElement('div');
        box.className = 'admin-modal-card';
        box.style.cssText = 'max-width:460px;';
        box.onclick = function(e) { e.stopPropagation(); };

        var html = '<h3 style="margin:0 0 16px;">添加禁言</h3>';
        html += '<div style="margin-bottom:12px;"><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">用户名</label>';
        html += buildAdminUserPicker('muteUserName', '选择禁言用户');
        html += '</div>';
        html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">';
        html += '<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">禁言时长</label><select id="muteDuration" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;">';
        html += '<option value="1">1小时</option><option value="6">6小时</option><option value="12">12小时</option><option value="24" selected>1天</option><option value="72">3天</option><option value="168">7天</option><option value="720">30天</option><option value="0">永久</option>';
        html += '</select></div>';
        html += '<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">原因</label><input id="muteReason" placeholder="违反社区规定" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;"></div>';
        html += '</div>';
        html += '<div style="display:flex;gap:8px;justify-content:flex-end;">';
        html += '<button class="btn-sm" onclick="closeAdminActionDialog(this.closest(\'.report-detail-modal\'))">取消</button>';
        html += '<button class="btn-sm primary" onclick="addMute()">确认禁言</button>';
        html += '</div>';

        box.innerHTML = html;
        modal.appendChild(box);
        document.body.appendChild(modal);
        openAdminDialog(modal, function() { closeAdminActionDialog(modal); });
    };

    function formatDuration(hours) {
        if (hours >= 720) return Math.floor(hours / 720) + '个月';
        if (hours >= 168) return Math.floor(hours / 168) + '周';
        if (hours >= 24) return Math.floor(hours / 24) + '天';
        return hours + '小时';
    }

    // G9 修复：in-flight 锁，防止双击重复禁言
    var _addMuteLock = false;
    window.addMute = async function() {
        if (_addMuteLock) return;
        var userName = document.getElementById('muteUserName').value.trim();
        var duration = parseInt(document.getElementById('muteDuration').value, 10);
        var reason = document.getElementById('muteReason').value.trim();
        if (!validateAdminTargetUser(userName, 'muteUserName')) return;
        _addMuteLock = true;
        try {
            await apiCall('POST', '/admin/mute', { user_name: userName, duration_hours: duration, reason: reason || '违反社区规定' });
            var muteInput = document.getElementById('muteUserName');
            closeAdminActionDialog(muteInput ? muteInput.closest('.report-detail-modal') : document.querySelector('.report-detail-modal'));
            await loadMutesData();
            renderTab('mutes');
            showToast('已禁言 ' + userName, 'success');
        } catch(e) { showToast('禁言失败: ' + e.message, 'error'); }
        finally { _addMuteLock = false; }
    };

    window.liftMute = function(id) {
        showConfirm('解除禁言', '确认解除该用户的禁言？', '确认解除', async function() {
            try {
                await apiCall('PUT', '/admin/mute/' + id + '/lift');
                await loadMutesData();
                renderTab('mutes');
                showToast('已解除禁言', 'success');
            } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        });
    };

    // ===================== 黑名单管理 =====================
    async function loadBlacklistData() {
        try {
            if (API_BASE) {
                var data = await apiCall('GET', '/admin/blacklist');
                blacklistData = data.data || [];
                if (typeof adminTabDataLoaded === 'object' && adminTabDataLoaded) adminTabDataLoaded.blacklist = true;
            }
        } catch(e) { throw e; }
    }

    window.showAddBlacklistModal = function() {
        var modal = document.createElement('div');
        modal.className = 'report-detail-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:20px;';
        modal.onclick = function(e) { if (e.target === modal) closeAdminActionDialog(modal); };

        var box = document.createElement('div');
        box.className = 'admin-modal-card';
        box.style.cssText = 'max-width:460px;';
        box.onclick = function(e) { e.stopPropagation(); };

        var html = '<h3 style="margin:0 0 16px;">添加黑名单</h3>';
        html += '<div style="margin-bottom:12px;"><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">用户名</label>';
        html += buildAdminUserPicker('blacklistUserName', '选择黑名单用户');
        html += '</div>';
        html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">';
        html += '<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">时长</label><select id="blacklistDuration" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;">';
        html += '<option value="1">1小时</option><option value="6">6小时</option><option value="12">12小时</option><option value="24" selected>1天</option><option value="72">3天</option><option value="168">7天</option><option value="720">30天</option><option value="0">永久</option>';
        html += '</select></div>';
        html += '<div><label style="font-size:12px;font-weight:600;display:block;margin-bottom:4px;">原因</label><input id="blacklistReason" placeholder="违反社区规定" style="width:100%;padding:8px 12px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;"></div>';
        html += '</div>';
        html += '<div style="display:flex;gap:8px;justify-content:flex-end;">';
        html += '<button class="btn-sm" onclick="closeAdminActionDialog(this.closest(\'.report-detail-modal\'))">取消</button>';
        html += '<button class="btn-sm primary" onclick="addBlacklist()">加入黑名单</button>';
        html += '</div>';

        box.innerHTML = html;
        modal.appendChild(box);
        document.body.appendChild(modal);
        openAdminDialog(modal, function() { closeAdminActionDialog(modal); });
    };

    // G9 修复：in-flight 锁，防止双击重复添加黑名单
    var _addBlacklistLock = false;
    window.addBlacklist = async function() {
        if (_addBlacklistLock) return;
        var userName = document.getElementById('blacklistUserName').value.trim();
        var duration = parseInt(document.getElementById('blacklistDuration').value, 10);
        var reason = document.getElementById('blacklistReason').value.trim();
        if (!validateAdminTargetUser(userName, 'blacklistUserName')) return;
        _addBlacklistLock = true;
        try {
            await apiCall('POST', '/admin/blacklist', { user_name: userName, duration_hours: duration, reason: reason || '违反社区规定' });
            var blacklistInput = document.getElementById('blacklistUserName');
            closeAdminActionDialog(blacklistInput ? blacklistInput.closest('.report-detail-modal') : document.querySelector('.report-detail-modal'));
            await loadBlacklistData();
            renderTab('bans');
            showToast('已加入黑名单 ' + userName, 'success');
        } catch(e) { showToast('加入黑名单失败: ' + e.message, 'error'); }
        finally { _addBlacklistLock = false; }
    };

    window.liftBlacklist = function(id) {
        showConfirm('解除黑名单', '确认解除该用户的黑名单？', '确认解除', async function() {
            try {
                await apiCall('PUT', '/admin/blacklist/' + id + '/lift');
                await loadBlacklistData();
                renderTab('bans');
                showToast('已解除黑名单', 'success');
            } catch(e) { showToast('操作失败: ' + e.message, 'error'); }
        });
    };

    var photosAdminData = [];

    async function loadPhotosAdminData() {
        try {
            var res = await apiCall('GET', '/admin/photos');
            if (!res || !Array.isArray(res.data)) throw new Error('照片列表响应无效');
            photosAdminData = res.data;
        } catch(e) { throw e; }
    }

    async function renderPhotosTab(el) {
        var h = '<div class="card"><h3>\u7167\u7247\u7ba1\u7406\uff08\u6570\u91cf\uff1a' + photosAdminData.length + '\uff09</h3>';
        if (!photosAdminData.length) {
            h += '<div class="empty">\u6682\u65e0\u7167\u7247\u6570\u636e</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>\u7f29\u7565\u56fe</th><th>\u7528\u6237</th><th>\u5927\u5c0f</th><th>\u6d4f\u89c8</th><th>\u4e0a\u4f20\u65f6\u95f4</th><th>\u64cd\u4f5c</th></tr></thead><tbody>';
            photosAdminData.forEach(function(p) {
                var extra = {};
                try { extra = JSON.parse(p.content || '{}'); } catch(e) {}
                var thumbUrl = adminMediaSource(extra.thumb || p.media_url || '');
                var fullUrl = adminMediaSource(p.media_url || extra.thumb || '');
                var previewUrl = fullUrl || thumbUrl;
                var thumbHtml = thumbUrl ? '<img src="' + escapeHtml(thumbUrl) + '" style="width:44px;height:44px;object-fit:cover;border-radius:6px;cursor:pointer;" loading="lazy" onclick="previewAdminPhoto(\'' + safeJsStr(previewUrl) + '\', \'' + safeJsStr(thumbUrl) + '\', \'' + safeJsStr(p.user_name || '') + '\', \'' + safeJsStr(p.created_at || '') + '\')" title="\u70b9\u51fb\u9884\u89c8\u5927\u56fe">' : '-';
                var actions = '<button class="btn-sm del" onclick="deleteAdminPhoto(\'' + safeJsStr(p.id) + '\')">\u5220\u9664</button>';
                h += '<tr><td>' + thumbHtml + '</td>';
                h += '<td>' + escapeHtml(p.user_name || '') + '</td>';
                h += '<td>' + (extra.fileSize ? (extra.fileSize / (1024 * 1024)).toFixed(2) + 'MB' : '-') + '</td>';
                h += '<td>' + (p.views || 0) + '</td>';
                h += '<td>' + formatTime(p.created_at) + '</td>';
                h += '<td>' + actions + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    }

    window.previewAdminPhoto = function(url, fallbackUrl, username, time) {
        var modal = document.getElementById('photoPreviewModal');
        var img = document.getElementById('photoPreviewImg');
        var info = document.getElementById('photoPreviewInfo');
        if (!modal || !img) return;
        if (typeof time === 'undefined') {
            time = username;
            username = fallbackUrl;
            fallbackUrl = '';
        }
        img.onerror = function() {
            if (fallbackUrl && img.src !== fallbackUrl) {
                img.onerror = null;
                img.src = fallbackUrl;
                return;
            }
            img.onerror = null;
            img.removeAttribute('src');
        };
        img.src = url || fallbackUrl || '';
        img.alt = username + ' - ' + time;
        info.textContent = '用户: ' + (username || '未知') + ' | 时间: ' + (time || '未知');
        modal.style.display = 'flex';
        openAdminDialog(modal, window.adminClosePhotoPreview, '照片预览');
    };

    window.adminClosePhotoPreview = function() {
        var modal = document.getElementById('photoPreviewModal');
        if (modal) {
            modal.style.display = 'none';
            var img = document.getElementById('photoPreviewImg');
            img.onerror = null; img.removeAttribute('src'); img.alt = '';
            document.getElementById('photoPreviewInfo').textContent = '';
            releaseAdminDialog(modal);
        }
    };

    window.deleteAdminPhoto = function(id) {
        showConfirm('彻底删除照片', '删除后将从全站照片墙、数据库和存储中移除，且无法恢复。', '确认删除', async function() {
            try {
                await apiCall('DELETE', '/admin/photo/' + encodeURIComponent(id));
                await loadPhotosAdminData();
                renderTab('photos');
                showToast('照片已删除', 'success');
            } catch(e) { showToast('删除失败: ' + e.message, 'error'); }
        });
    };

    // ===================== 数据统计仪表盘 =====================
    window.statsDateStart = window.statsDateStart || '';
    window.statsDateEnd = window.statsDateEnd || '';

    // 安全设置
    var securitySettings = { record_device: false, browser_fingerprint: false, canvas_fingerprint: false, security_alerts: true };

    window.saveSecuritySetting = async function(key, value) {
        if (key !== 'security_alerts') { showToast('设备和指纹采集已退役','info'); return; }
        var body = {};
        body[key] = value;
        try {
            var saved = await apiCall('POST', '/admin/security-settings', body);
            securitySettings = saved.settings;
            renderTab('security');
            showToast('设置已保存', 'success');
        } catch(e) {
            showToast('保存失败', 'error');
        }
    }

    window.cleanupOldLogs = async function() {
        if (!confirm('确定要清理过期日志吗？\n- 90天前的登录/安全日志\n- 30天前的错误日志\n此操作不会影响帖子、照片、评论、点赞。')) return;
        var resultEl = document.getElementById('cleanupResult');
        if (resultEl) resultEl.textContent = '清理中...';
        try {
            var res = await apiCall('POST', '/admin/cleanup-logs', { types: ['login','security','error'] }, {allowBusinessFailure:true});
            var succeeded=Number(res.total_succeeded) || 0, failed=Number(res.total_failed) || 0;
            var detail=Object.keys(res.results || {}).map(function(key){var item=res.results[key];return key+': 成功 '+(item.succeeded || 0)+' / 失败 '+(item.failed || 0);}).join('；');
            var message='已清理 '+succeeded+' 条记录'+(failed?'，失败 '+failed+' 条':'')+(detail?'（'+detail+'）':'');
            if(resultEl)resultEl.textContent=message;
            showToast(message,res.ok===true && !failed?'success':res.partial?'info':'error');
        } catch(e) {
            if (resultEl) resultEl.textContent = '清理失败';
            showToast('清理失败', 'error');
        }
    };

    window.setSecurityTypeFilter = function(type) {
        securityTypeFilter = type;
        renderTab('security');
    };

    // 安全中心
    var securityTypeFilter = 'all';
    window.renderSecurityTab = function(el) {
        var alerts = allSecurityAlerts.slice();
        var now = new Date();
        // Local midnight already represents the correct absolute instant.
        var localTodayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
        var todayStart = localTodayMidnight.toISOString();

        var todayAlerts = alerts.filter(function(a) { return a.created_at >= todayStart; });
        var highRiskCount = todayAlerts.filter(function(a) { return a.level === 'high' || a.level === 'critical'; }).length;
        var isAlertRead = function(a) { return !!(a && (a.is_read || a.read)); };
        var unreadCount = alerts.filter(function(a) { return !isAlertRead(a); }).length;

        var typeLabels = {
            'same_ip_multi_users': '同 IP 多账号',
            'same_device_multi_users': '同设备多账号',
            'multi_ip_same_user': '同账号多 IP',
            'geo_change': '地区变化',
            'high_frequency_visit': '高频访问',
            'same_browser_fp_multi_users': '同浏览器指纹多账号',
            'same_canvas_fp_multi_users': '同 Canvas 指纹多账号'
        };

        var typeLevelClass = {
            'same_ip_multi_users': 'warn',
            'same_device_multi_users': 'danger',
            'multi_ip_same_user': 'danger',
            'geo_change': '',
            'high_frequency_visit': '',
            'same_browser_fp_multi_users': 'warn',
            'same_canvas_fp_multi_users': 'warn'
        };

        if (securityTypeFilter !== 'all') {
            alerts = alerts.filter(function(a) { return a.type === securityTypeFilter; });
        }

        var h = '';
        // 安全设置卡片
        h += '<div class="card" style="margin-bottom:12px;"><h3>⚙️ 安全提醒设置</h3>';
        h += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:8px;">';
        h += '<div><label style="display:flex;align-items:center;gap:8px;cursor:pointer;"><input type="checkbox" ' + (securitySettings.security_alerts ? 'checked' : '') + ' onchange="saveSecuritySetting(\'security_alerts\',this.checked)" /> 安全提醒生成</label></div>';
        h += '</div></div>';

        // 日志清理按钮
        h += '<div class="card" style="margin-bottom:12px;">';
        h += '<h3>🗑️ 日志清理</h3>';
        h += '<p style="font-size:12px;color:var(--text-muted);margin-bottom:8px;">登录/安全日志保留90天，错误日志保留30天</p>';
        h += '<button class="btn-sm del" onclick="cleanupOldLogs()">一键清理过期日志</button>';
        h += '<span id="cleanupResult" style="margin-left:8px;font-size:12px;"></span>';
        h += '</div>';

        h += '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + todayAlerts.length + '</div><div class="lbl">今日异常数</div></div>';
        h += '<div class="stat-box danger"><div class="val">' + highRiskCount + '</div><div class="lbl">高风险</div></div>';
        h += '<div class="stat-box warn"><div class="val">' + unreadCount + '</div><div class="lbl">未读</div></div>';
        h += '<div class="stat-box"><div class="val">' + alerts.length + '</div><div class="lbl">总提醒数</div></div>';
        h += '</div>';

        h += '<div class="card"><h3>安全提醒</h3>';

        // 类型筛选
        h += '<div class="filter-chips" style="margin-bottom:10px;">';
        h += '<span class="filter-chip' + (securityTypeFilter === 'all' ? ' active' : '') + '" onclick="window.setSecurityTypeFilter(\'all\')">全部</span>';
        Object.keys(typeLabels).forEach(function(k) {
            h += '<span class="filter-chip' + (securityTypeFilter === k ? ' active' : '') + '" onclick="window.setSecurityTypeFilter(\'' + k + '\')">' + typeLabels[k] + '</span>';
        });
        h += '</div>';

        if (!alerts.length) {
            h += '<div class="empty">暂无安全提醒</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>时间</th><th>类型</th><th>等级</th><th>用户</th><th>说明</th><th>关联</th><th>操作</th></tr></thead><tbody>';
            alerts.forEach(function(a) {
                var alertRead = isAlertRead(a);
                var levelBadge = (a.level === 'high' || a.level === 'critical')
                    ? '<span class="badge badge-red">高风险</span>'
                    : ((a.level === 'warning' || a.level === 'medium')
                        ? '<span class="badge" style="background:rgba(245,158,11,0.15);color:var(--warning,#f59e0b);">' + (a.level === 'medium' ? '中风险' : '警告') + '</span>'
                        : '<span class="badge badge-green">信息</span>');
                var typeLabel = typeLabels[a.type] || a.type;
                var relatedHtml = (a.related_users || []).slice(0, 3).map(function(u) { return escapeHtml(u); }).join(', ');
                if ((a.related_users || []).length > 3) relatedHtml += ' ...';
                var actionsHtml = '';
                if (!alertRead) {
                    actionsHtml += '<button class="btn-sm" onclick="markSecurityAlertRead(\'' + safeJsStr(a.id) + '\')">已读</button>';
                }
                var ignored = a.ignored || false;
                var fpVal = a.false_positive || false;
                if (!fpVal) {
                    actionsHtml += '<button class="btn-sm" onclick="setSecurityAlertStatus(\'' + safeJsStr(a.id) + '\',\'ignored\')">忽略</button>';
                    actionsHtml += '<button class="btn-sm del" onclick="setSecurityAlertStatus(\'' + safeJsStr(a.id) + '\',\'false_positive\')">误报</button>';
                }
                if (ignored || fpVal) {
                    actionsHtml += '<span style="font-size:10px;color:var(--text-muted);">' + (fpVal ? '已标记误报' : '已忽略') + '</span>';
                }
                var rowClass = !alertRead ? ' style="background:rgba(255,59,96,0.03);"' : '';
                h += '<tr' + rowClass + '><td class="col-nowrap">' + escapeHtml(formatTime(a.created_at)) + '</td><td class="col-nowrap">' + escapeHtml(typeLabel) + '</td><td class="col-nowrap">' + levelBadge + '</td><td class="col-nowrap"><strong>' + escapeHtml(a.user_name) + '</strong></td><td style="max-width:240px;white-space:normal;word-break:break-word;">' + escapeHtml(a.reason || '-') + '</td><td style="font-size:11px;max-width:160px;white-space:normal;word-break:break-word;">' + relatedHtml + '</td><td class="col-nowrap">' + actionsHtml + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    // 标记安全提醒已读
    window.markSecurityAlertRead = async function(alertId) {
        if (!alertId) return;
        try {
            await apiCall('POST', '/admin/security-alerts/status', { id: alertId, status: 'read' });
            var alert = allSecurityAlerts.find(function(a) { return a.id === alertId; });
            if (alert) alert.is_read = true;
            renderTab('security');
        } catch(e) {
            showToast('操作失败', 'error');
        }
    };

    window.setSecurityAlertStatus = async function(alertId, status) {
        if (!alertId) return;
        try {
            await apiCall('POST', '/admin/security-alerts/status', { id: alertId, status: status });
            // Reload alerts
            var secRes = await apiCall('GET', '/admin/security-alerts');
            allSecurityAlerts = secRes.data || [];
            renderTab('security');
            showToast(status === 'ignored' ? '已忽略' : '已标记误报', 'success');
        } catch(e) {
            showToast('操作失败', 'error');
        }
    };

    window.renderBlacklistTab = async function(el) {
        if (!adminTabDataLoaded.blacklist) await loadBlacklistData();
        var active = blacklistData.filter(isModerationActive).length;
        var h = '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + blacklistData.length + '</div><div class="lbl">总黑名单记录</div></div>';
        h += '<div class="stat-box"><div class="val" style="color:var(--danger)">' + active + '</div><div class="lbl">当前黑名单</div></div>';
        h += '</div>';
        h += '<div class="card"><h3>快速拉黑用户</h3>' + buildAdminActionToolbar('blacklistUserName', 'blacklistDuration', 'blacklistReason', '拉黑时长', '拉黑原因', '输入拉黑原因') + buildAdminActionUserCards('blacklist') + '</div>';
        h += '<div class="card"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;"><h3>黑名单记录</h3><button class="btn-sm primary" onclick="showAddBlacklistModal()">+ 添加黑名单</button></div>';
        if (!blacklistData.length) {
            h += '<div class="empty">暂无黑名单记录</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>用户名</th><th>时长</th><th>原因</th><th>操作人</th><th>加入时间</th><th>过期时间</th><th>状态</th><th>解除</th></tr></thead><tbody>';
            blacklistData.forEach(function(b) {
                var isActive = isModerationActive(b);
                var isExpired = !!(b && b.is_active && !isActive);
                var statusBadge = isActive ? '<span class="badge badge-red">黑名单中</span>' : (isExpired ? '<span class="badge">已过期</span>' : '<span class="badge badge-green">已解除</span>');
                var liftTime = !b.is_active && b.lifted_at ? formatTime(b.lifted_at) : (isExpired ? '已到期' : '-');
                h += '<tr><td><strong>' + escapeHtml(b.user_name) + '</strong></td><td>' + (b.duration_hours > 0 ? formatDuration(b.duration_hours) : '永久') + '</td><td style="max-width:150px;">' + escapeHtml(b.reason || '-') + '</td><td>' + escapeHtml(b.added_by || '-') + '</td><td>' + formatTime(b.created_at) + '</td><td>' + (b.expires_at ? formatTime(b.expires_at) : '永久') + '</td><td>' + statusBadge + '</td><td>' + (isActive ? '<button class="btn-sm" onclick="liftBlacklist(\'' + safeJsStr(b.id) + '\')">解除</button>' : liftTime) + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    // ★ 修复：buildUserTagMarkup 收敛为文件首处（1336 行附近）的唯一局部定义，删除此重复 window 赋值，
    // 避免两份实现漂移（该函数仅内部调用，无需暴露到全局）

    window.renderUsersTab = function(el) {
        var activeCommentsCount = allComments.filter(function(c) { return c && (!c.content || c.content.indexOf('__DELETED_BY_') !== 0); }).length;
        var h = '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + allUsers.length + '</div><div class="lbl">注册用户</div></div>';
        h += '<div class="stat-box"><div class="val">' + allPosts.length + '</div><div class="lbl">帖子总数</div></div>';
        h += '<div class="stat-box"><div class="val">' + allLikes.length + '</div><div class="lbl">点赞总数</div></div>';
        h += '<div class="stat-box"><div class="val">' + activeCommentsCount + '</div><div class="lbl">评论总数</div></div>';
        h += '</div>';

        var filtered = allUsers.slice();
        if (searchUser) {
            var sq = searchUser.toLowerCase();
            filtered = filtered.filter(function(u) { return u.name.toLowerCase().includes(sq); });
        }
        if (userFilterStatus === 'admin') {
            filtered = filtered.filter(function(u) { return u.name === ADMIN; });
        } else if (userFilterStatus === 'banned') {
            filtered = filtered.filter(function(u) { return bansData.some(function(b) { return b.user_name === u.name && isModerationActive(b); }); });
        } else if (userFilterStatus === 'muted') {
            filtered = filtered.filter(function(u) { return mutesData.some(function(m) { return m.user_name === u.name && isModerationActive(m); }); });
        }
        filtered.sort(function(a, b) {
            if (userSortBy === 'posts') return getUserActivityStats(b.name).posts - getUserActivityStats(a.name).posts;
            if (userSortBy === 'login') return toAdminTimeMs(b.info && (b.info.last_login || b.info.last_visit)) - toAdminTimeMs(a.info && (a.info.last_login || a.info.last_visit));
            return toAdminTimeMs(getAdminUserEffectiveRegTime(b.info)) - toAdminTimeMs(getAdminUserEffectiveRegTime(a.info));
        });

        h += '<div class="card"><h3>用户列表（' + filtered.length + '位）</h3>';
        h += '<div class="search-bar"><input id="userSearchInp" placeholder="搜索用户名..." oninput="searchUserInp()" value="' + escapeHtml(searchUser) + '" /></div>';
        h += '<div class="users-toolbar-row">';
        h += '<div class="filter-chips">';
        h += '<span class="filter-chip' + (userFilterStatus === 'all' ? ' active' : '') + '" onclick="setUserFilterStatus(\'all\');renderTab(\'users\')">全部</span>';
        h += '<span class="filter-chip' + (userFilterStatus === 'banned' ? ' active active-del' : '') + '" onclick="setUserFilterStatus(\'banned\');renderTab(\'users\')">封禁中</span>';
        h += '<span class="filter-chip' + (userFilterStatus === 'muted' ? ' active active-warn' : '') + '" onclick="setUserFilterStatus(\'muted\');renderTab(\'users\')">禁言中</span>';
        h += '</div>';
        h += '<select onchange="setUserSortBy(this.value);renderTab(\'users\')" aria-label="排序方式">';
        h += '<option value="reg"' + (userSortBy === 'reg' ? ' selected' : '') + '>按注册时间</option>';
        h += '<option value="login"' + (userSortBy === 'login' ? ' selected' : '') + '>按最近登录</option>';
        h += '<option value="posts"' + (userSortBy === 'posts' ? ' selected' : '') + '>按帖子数</option>';
        h += '</select>';
        h += '</div>';
        if (!filtered.length) { h += '<div class="empty">没有匹配用户</div>'; }
        else {
            h += '<div class="table-wrap"><table><thead><tr><th>用户名</th><th>状态</th><th>注册时间</th><th>最近登录</th><th>最近设备</th><th>地区</th><th>最近IP</th><th>帖子</th><th>点赞</th><th>评论</th><th>操作</th></tr></thead><tbody>';
            // ★ 修复：按 user_name 一次性建索引，避免循环内 filter(allLoginEvents) 的 O(用户数×事件数)
            var loginEventsByUser = Object.create(null);
            allLoginEvents.forEach(function(ev) {
                if (!loginEventsByUser[ev.user_name]) loginEventsByUser[ev.user_name] = [];
                loginEventsByUser[ev.user_name].push(ev);
            });
            filtered.forEach(function(u) {
                var stats = getUserActivityStats(u.name);
                var flags = getUserStateFlags(u.name);
                var statusText = flags.isBanned
                        ? '封禁中'
                        : (flags.isMuted
                            ? '禁言中'
                            : '正常');
                var safeName = safeJsStr(u.name);
                var actions = flags.isAdmin
                    ? '-'
                    : '<button class="btn-sm" onclick="quickMuteUser(\'' + safeName + '\')">禁言</button><button class="btn-sm del" onclick="quickBanUser(\'' + safeName + '\')">封禁</button><button class="btn-sm del" onclick="confirmDeleteUser(\'' + safeName + '\')">删除账号</button>';
                var regTime = getAdminUserEffectiveRegTime(u.info);

                // 最近登录设备 & IP（从 allLoginEvents 索引取该用户事件并排序）
                var userEvents = loginEventsByUser[u.name] || [];
                var currentEvent = adminLatestLoginEvent(userEvents);
                var snapshot = window.XtjIpLocation.ipSnapshot(u.info, currentEvent);
                var latestEvent = currentEvent.ip ? currentEvent : null;
                var deviceCell = '-';
                var regionCell = '-';
                var ipCell = '-';
                var latestLoginTime = '';
                if (latestEvent) {
                    try {
                        var lc = latestEvent;
                        var deviceText = escapeHtml(snapshot.source === 'user_info' ? (u.info.last_device || '-') : (lc.device_type || '?') + ' · ' + (lc.os || '?') + ' · ' + (lc.browser || '?'));
                        // ★ M-10：默认遮罩（点表头「显示」可展开完整值）
                        ipCell = escapeHtml(_showSensitiveInSession ? (snapshot.ip || '-') : maskIp(snapshot.ip));
                        var _geoRaw = adminFormatLocation(snapshot.location);
                        // ★ M-10：区域默认遮罩到市级，避免精确位置在后台被无差别暴露
                        regionCell = escapeHtml(_showSensitiveInSession ? _geoRaw : maskGeo(_geoRaw)) || '-';
                        latestLoginTime = snapshot.at || '';
                        var escapedName = safeJsStr(u.name);
                        deviceCell = '<a href="#" onclick="showUserLoginDetail(\'' + escapedName + '\');return false;" style="color:var(--primary);text-decoration:underline;">' + deviceText + '</a>';
                    } catch(ex) {}
                }

                if (!latestEvent && snapshot.ip) {
                    ipCell = escapeHtml(_showSensitiveInSession ? snapshot.ip : maskIp(snapshot.ip));
                    var _geo2 = adminFormatLocation(snapshot.location);
                    regionCell = escapeHtml(_showSensitiveInSession ? _geo2 : maskGeo(_geo2)) || '-';
                    deviceCell = escapeHtml(u.info.last_device || '-');
                }
                // Current IP/time/location come from one server snapshot.
                var displayLastLogin = latestLoginTime || (u.info && (u.info.last_login || u.info.last_visit));
                var lastLogin = displayLastLogin ? formatTime(displayLastLogin) : '-';

                h += '<tr><td class="col-nowrap"><strong><a href="#" onclick="showUserDetailModal(\'' + safeName + '\');return false;" style="color:var(--primary);font-weight:700;text-decoration:underline;text-underline-offset:3px;">' + escapeHtml(u.name) + '</a></strong></td><td class="col-nowrap">' + escapeHtml(statusText) + '</td><td class="col-nowrap">' + escapeHtml(regTime ? formatTime(regTime) : '-') + '</td><td class="col-nowrap">' + escapeHtml(lastLogin) + '</td><td class="col-device">' + deviceCell + '</td><td class="col-region">' + regionCell + '</td><td class="col-nowrap">' + ipCell + '</td><td class="col-nowrap">' + stats.posts + '</td><td class="col-nowrap">' + stats.likes + '</td><td class="col-nowrap">' + stats.comments + '</td><td class="col-nowrap">' + actions + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        h += '<div id="userLoginDetail" style="display:none;margin-top:12px;"></div>';
        el.innerHTML = h;
    };

    window.renderBansTab = async function(el) {
        if (!adminTabDataLoaded.bans) await loadBansData();
        var active = bansData.filter(isModerationActive).length;
        var h = '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + bansData.length + '</div><div class="lbl">总封禁记录</div></div>';
        h += '<div class="stat-box"><div class="val" style="color:var(--danger)">' + active + '</div><div class="lbl">当前封禁</div></div>';
        h += '</div>';
        h += '<div class="card"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;"><h3>封禁记录（' + bansData.length + '条）</h3><button class="btn-sm primary" onclick="showAddBanModal()">+ 添加封禁</button></div>';
        if (!bansData.length) { h += '<div class="empty">暂无封禁记录</div>'; }
        else {
            h += '<div class="table-wrap"><table><thead><tr><th>用户名</th><th>时长</th><th>原因</th><th>操作人</th><th>封禁时间</th><th>到期时间</th><th>状态</th><th>操作</th></tr></thead><tbody>';
            bansData.forEach(function(b) {
                var isActive = isModerationActive(b);
                var isExpired = !!(b && b.is_active && !isActive);
                var statusBadge = isActive ? '<span class="badge badge-red">封禁中</span>' : (isExpired ? '<span class="badge">已过期</span>' : '<span class="badge badge-green">已解除</span>');
                var liftInfo = !b.is_active && b.lifted_at ? formatTime(b.lifted_at) : (isExpired ? '已到期' : '-');
                h += '<tr><td><strong>' + escapeHtml(b.user_name) + '</strong></td><td>' + (b.ban_type === 'permanent' ? '永久' : formatDuration(b.ban_duration_hours || 0)) + '</td><td style="max-width:150px;">' + escapeHtml(b.ban_reason || '-') + '</td><td>' + escapeHtml(b.banned_by || '-') + '</td><td>' + formatTime(b.banned_at) + '</td><td>' + (b.expires_at ? formatTime(b.expires_at) : '永久') + '</td><td>' + statusBadge + '</td><td>' + (isActive ? '<button class="btn-sm del" onclick="liftBan(\'' + safeJsStr(b.id) + '\')">解除</button>' : liftInfo) + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    window.renderMutesTab = async function(el) {
        if (!adminTabDataLoaded.mutes) await loadMutesData();
        var active = mutesData.filter(isModerationActive).length;
        var h = '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + mutesData.length + '</div><div class="lbl">总禁言记录</div></div>';
        h += '<div class="stat-box"><div class="val" style="color:var(--danger)">' + active + '</div><div class="lbl">当前禁言</div></div>';
        h += '</div>';
        h += '<div class="card"><div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:12px;"><h3>禁言记录（' + mutesData.length + '条）</h3><button class="btn-sm primary" onclick="showAddMuteModal()">+ 添加禁言</button></div>';
        if (!mutesData.length) { h += '<div class="empty">暂无禁言记录</div>'; }
        else {
            h += '<div class="table-wrap"><table><thead><tr><th>用户名</th><th>时长</th><th>原因</th><th>操作人</th><th>开始时间</th><th>到期时间</th><th>状态</th><th>操作</th></tr></thead><tbody>';
            mutesData.forEach(function(m) {
                var isActive = isModerationActive(m);
                var isExpired = !!(m && m.is_active && !isActive);
                var statusBadge = isActive ? '<span class="badge badge-red">禁言中</span>' : (isExpired ? '<span class="badge">已过期</span>' : '<span class="badge badge-green">已解除</span>');
                var liftInfo = !m.is_active && m.lifted_at ? formatTime(m.lifted_at) : (isExpired ? '已到期' : '-');
                h += '<tr><td><strong>' + escapeHtml(m.user_name) + '</strong></td><td>' + ((m.duration_hours || 0) > 0 ? formatDuration(m.duration_hours) : '永久') + '</td><td style="max-width:150px;">' + escapeHtml(m.reason || '-') + '</td><td>' + escapeHtml(m.muted_by || '-') + '</td><td>' + formatTime(m.created_at) + '</td><td>' + (m.expires_at ? formatTime(m.expires_at) : '永久') + '</td><td>' + statusBadge + '</td><td>' + (isActive ? '<button class="btn-sm" onclick="liftMute(\'' + safeJsStr(m.id) + '\')">解除</button>' : liftInfo) + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    function renderAdminTabLoading(panel, tab) {
        // ★ 修复：切换回已渲染过的 Tab 也先清空再显示骨架屏，避免旧数据停留而无加载提示（慢网络下易误判）
        if (!panel) return;
        panel.setAttribute('aria-busy', 'true');
        panel.innerHTML = '<div class="admin-tab-loading" role="status" aria-live="polite">' +
            '<div class="admin-tab-loading-card skeleton-pulse"></div>' +
            '<div class="admin-tab-loading-card skeleton-pulse"></div>' +
            '</div>';
    }

    function renderAdminTabLoadError(panel, tab, failure) {
        if (!panel) return;
        panel.removeAttribute('aria-busy');
        var message = typeof formatAdminErrorMessage === 'function'
            ? formatAdminErrorMessage(failure, '请稍后重试')
            : (failure && typeof failure.message === 'string' && failure.message) || (typeof failure === 'string' && failure) || '请稍后重试';
        if (typeof console !== 'undefined' && console && typeof console.error === 'function') {
            console.error('[XTJ Admin Load Error]', { tab: tab, message: message, status: failure && failure.status, code: failure && failure.code, detail: failure && failure.data && failure.data.detail, failure: failure });
        }
        var action=failure && failure.retryable===false ? '<div class="text">请等待服务恢复</div>' : '<button class="btn-sm primary" type="button" onclick="refreshAdminTab(\''+safeJsStr(tab)+'\')">重新加载</button>';
        var lastData=panel.__xtjLastSuccessfulHtml || '';
        var lastNodes=panel.__xtjLastSuccessfulNodes;
        panel.innerHTML='<div class="empty-state" role="alert" aria-live="assertive"><div class="icon" aria-hidden="true">!</div><div class="text">数据加载失败：'+escapeHtml(message)+(lastData?'。下方为最后一次成功获取的数据':'')+'</div>'+action+'</div>';
        // Reattach the successful nodes so event listeners and entered values
        // survive a failed refresh. HTML alone cannot preserve those bindings.
        if(lastNodes && lastNodes.length)lastNodes.forEach(function(node){panel.appendChild(node);});
        else if(lastData)panel.innerHTML+=lastData;
    }

    // 供模板内联 onclick 使用（如统计页「刷新缓存」），必须导出，否则全局作用域 ReferenceError
    window.apiCall = apiCall;

    function syncAdminTabSemantics(selectedTab) {
        allowedTabs.forEach(function(tab) {
            var button = document.getElementById('tab' + getTabDomName(tab) + 'Btn');
            var panel = document.getElementById('tab' + getTabDomName(tab));
            if (!button || !panel) return;
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', panel.id);
            button.setAttribute('aria-selected', tab === selectedTab ? 'true' : 'false');
            button.setAttribute('tabindex', tab === selectedTab ? '0' : '-1');
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', button.id);
            panel.setAttribute('aria-hidden', tab === selectedTab ? 'false' : 'true');
            panel.setAttribute('tabindex', '0');
        });
    }

    window.toggleAdminNavigation = function() {
        var header = document.querySelector('.dash-header');
        var open = header.classList.toggle('admin-nav-open');
        document.getElementById('adminNavToggle').setAttribute('aria-expanded', String(open));
    };
    var adminNavigation = document.getElementById('adminNav');
    if (adminNavigation) adminNavigation.addEventListener('click', function(e) {
        var tab = e.target.closest('[role="tab"]');
        if (!tab || !window.matchMedia('(max-width: 640px)').matches) return;
        document.querySelector('.dash-header').classList.remove('admin-nav-open');
        document.getElementById('adminNavToggle').setAttribute('aria-expanded', 'false');
        document.getElementById('adminNavToggle').focus();
    });
    var adminTablist = document.querySelector('.dash-header .dh-right [role="tablist"]');
    if (adminTablist) {
        adminTablist.querySelectorAll('button[id^="tab"][id$="Btn"]').forEach(function(button) {
            var inferred = button.id.replace(/^tab/, '').replace(/Btn$/, '');
            var inferredTab = inferred.charAt(0).toLowerCase() + inferred.slice(1);
            if (inferredTab === 'errorLog') inferredTab = 'errorlog';
            if (allowedTabs.indexOf(inferredTab) === -1) return;
            button.setAttribute('type', 'button');
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', 'tab' + getTabDomName(inferredTab));
        });
        adminTablist.addEventListener('keydown', function(e) {
            var currentButton = e.target && e.target.closest ? e.target.closest('[role="tab"]') : null;
            if (!currentButton || !adminTablist.contains(currentButton)) return;
            var tabName = currentButton.id.replace(/^tab/, '').replace(/Btn$/, '');
            var tabIndex = allowedTabs.indexOf(tabName.charAt(0).toLowerCase() + tabName.slice(1));
            if (currentButton.id === 'tabErrorLogBtn') tabIndex = allowedTabs.indexOf('errorlog');
            if (tabIndex < 0) return;
            var nextIndex;
            if (e.key === 'ArrowRight' || e.key === 'ArrowDown') nextIndex = (tabIndex + 1) % allowedTabs.length;
            else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') nextIndex = (tabIndex - 1 + allowedTabs.length) % allowedTabs.length;
            else if (e.key === 'Home') nextIndex = 0;
            else if (e.key === 'End') nextIndex = allowedTabs.length - 1;
            else return;
            e.preventDefault();
            var nextButton = document.getElementById('tab' + getTabDomName(allowedTabs[nextIndex]) + 'Btn');
            if (nextButton) {
                nextButton.focus();
                window.switchTab(allowedTabs[nextIndex]);
            }
        });
    }
    syncAdminTabSemantics(currentTab);

    function isAdminTabDataMissing(tab) {
        var reqMap = {
            'ann': ['anns'],
            'posts': ['posts'],
            'likes': ['likes'],
            'comments': ['comments'],
            'bans': ['bans'],
            'mutes': ['mutes'],
            'reports': ['reports'],
            'blacklist': ['blacklist'],
            'users': ['users', 'logins', 'security-alerts', 'mutes'],
            'uservisit': ['users', 'logins', 'security-alerts', 'mutes'],
            'security': ['security-alerts', 'security-settings'],
            'audit': ['audit-logs'],
            'behavior': ['logins'],
            'errorlog': ['error-logs'],
            'photos': ['photos'],
            'logins': ['login-events'],
            'errors': ['error-logs']
        };
        var keys = reqMap[tab];
        if (!keys) return false;
        return keys.some(function(k) { return !adminTabDataLoaded[k]; });
    }

    window.switchTab = async function(tab) {
        var normalized = tab;
        var allTabs = allowedTabs;
        if (allTabs.indexOf(normalized) === -1) return;
        syncAdminTabSemantics(normalized);
        var switchGeneration = ++adminTabSwitchGeneration;
        currentTab = normalized;
        saveCurrentTab();
        if (normalized === 'reports') {
            var badge = document.getElementById('reportBadge');
            if (badge) badge.style.display = 'none';
        }
        allTabs.forEach(function(t) {
            var panel = document.getElementById('tab' + getTabDomName(t));
            var btn = document.getElementById('tab' + getTabDomName(t) + 'Btn');
            if (panel) panel.classList.remove('active');
            if (btn) btn.classList.remove('active');
        });
        var panel = document.getElementById('tab' + getTabDomName(normalized));
        var btn = document.getElementById('tab' + getTabDomName(normalized) + 'Btn');
        if (panel) panel.classList.add('active');
        if (btn) btn.classList.add('active');
        if (panel && panel.innerHTML && panel.innerHTML.indexOf('skeleton-pulse')<0 && panel.innerHTML.indexOf('role="alert"')<0) {panel.__xtjLastSuccessfulHtml=panel.innerHTML;panel.__xtjLastSuccessfulNodes=Array.from(panel.childNodes || []);}
        if (normalized !== 'behavior' && (!panel || !panel.__xtjLastSuccessfulHtml || isAdminTabDataMissing(normalized))) renderAdminTabLoading(panel, normalized);

        // 视觉切换不能等待提醒写入；后台完成即可。
        if (normalized === 'users') markRegisterAlertsRead().catch(function() {});

        try {
            await loadTabDataIfNeeded(normalized);
            if (switchGeneration !== adminTabSwitchGeneration || currentTab !== normalized) return;
            if (panel) panel.removeAttribute('aria-busy');
            window.renderTab(normalized);
        } catch (e) {
            if (switchGeneration !== adminTabSwitchGeneration || currentTab !== normalized) return;
            renderAdminTabLoadError(panel, normalized, e);
        }
    };

    async function renderAuthorSupportTab(el) {
        el.innerHTML = '<div class="admin-support"><h2>作者打赏</h2><p>上传微信、支付宝收款码，用户可在与你的聊天顶部打开打赏页面。支持静态 PNG、JPEG、WebP，单张不超过 2MB。</p><div id="adminSupportCodes" class="admin-support-codes"></div><p id="adminSupportStatus" role="status"></p></div>';
        var container = el.querySelector('#adminSupportCodes'), status = el.querySelector('#adminSupportStatus');
        try {
            var config = await apiCall('GET','/admin/author-support');
            if (!container.isConnected) return;
            ['wechat','alipay'].forEach(function(provider) {
                var card=document.createElement('section'), heading=document.createElement('h3');
                heading.textContent=provider==='wechat' ? '微信收款码' : '支付宝收款码'; card.appendChild(heading);
                var preview=document.createElement('img'); preview.alt=heading.textContent; var initialUrl=adminMediaSource(config[provider+'_url']); preview.hidden=!initialUrl; if (!preview.hidden) preview.src=initialUrl; card.appendChild(preview);
                var label=document.createElement('label'), input=document.createElement('input'); label.textContent='上传或更换收款码'; input.type='file'; input.accept='image/png,image/jpeg,image/webp'; input.setAttribute('aria-label',heading.textContent); label.appendChild(input); card.appendChild(label);
                input.addEventListener('change',async function() {
                    var file=input.files[0]; if (!file) return;
                    if (file.size>2*1024*1024) { status.textContent='图片不超过 2MB'; input.value=''; return; }
                    input.disabled=true; status.textContent='正在保存'+heading.textContent+'…';
                    try {
                        var encoded=await new Promise(function(resolve,reject){var reader=new FileReader();reader.onload=function(){resolve(String(reader.result).split(',')[1]);};reader.onerror=reject;reader.readAsDataURL(file);});
                        var saved=await apiCall('POST','/admin/author-support',{provider:provider,image:encoded});
                        if (!container.isConnected) return;
                        preview.src=adminMediaSource(saved[provider+'_url']); preview.hidden=false; status.textContent=heading.textContent+'已保存';
                    } catch(error) { if (container.isConnected) status.textContent=error.message || '保存失败，请重试'; }
                    finally { input.disabled=false; input.value=''; }
                }); container.appendChild(card);
            });
            var disclaimer=document.createElement('p'); disclaimer.className='admin-support-disclaimer'; disclaimer.textContent=config.disclaimer; container.after(disclaimer);
        } catch(error) { if (status.isConnected) { status.textContent=error.message || '收款码加载失败'; var retry=document.createElement('button');retry.textContent='重试';retry.onclick=function(){renderAuthorSupportTab(el);};status.appendChild(retry); } }
    }

    window.renderTab = function(tab) {
        var normalized = tab;
        var el = document.getElementById('tab' + getTabDomName(normalized));
        if (!el) return;
        switch(normalized) {
            case 'ann': renderAnnTab(el); break;
            case 'users': renderUsersTab(el); break;
            case 'security': renderSecurityTab(el); break;
            case 'posts': renderPostsTab(el); break;
            case 'likes': renderLikesTab(el); break;
            case 'comments': renderCommentsTab(el); break;
            case 'reports': renderReportsTab(el); break;
            case 'bans': renderBansTab(el); break;
            case 'mutes': renderMutesTab(el); break;
            case 'photos': renderPhotosTab(el); break;
            case 'support': renderAuthorSupportTab(el); break;
            case 'stats': renderStatsTab(el); break;
            case 'audit': renderAuditTab(el); break;
            case 'behavior': renderBehaviorTab(el); break;
            case 'errorlog': renderErrorLogTab(el); break;
            case 'email': renderEmailTab(el); break;
            case 'ai': renderAiTab(el); break;
            case 'online': renderOnlineTab(el); break;
            case 'profile': renderProfileTab(el); break;
        }
        var windowedTabs = ['users','posts','likes','comments','photos','bans','mutes','security','audit','errorlog','behavior'];
        if (windowedTabs.indexOf(normalized) >= 0 && !el.querySelector('.admin-record-scope')) {
            var scope = document.createElement('p'); scope.className='admin-record-scope';
            scope.textContent='此页展示最近加载的记录；列表数量及关联统计仅针对已加载数据，不代表全部历史。';
            el.prepend(scope);
        }
        el.querySelectorAll('.table-wrap').forEach(function(wrap) { wrap.tabIndex=0; wrap.setAttribute('role','region'); wrap.setAttribute('aria-label','数据表格，可左右滚动'); });
        // 延迟加载用户头像
        setTimeout(function() { adminLoadAvatars(); }, 100);
    };

    (function retireBlacklistUi() {
        var btn = document.getElementById('tabBlacklistBtn');
        var panel = document.getElementById('tabBlacklist');
        if (btn) btn.remove();
        if (panel) panel.remove();
        try {
            if (localStorage.getItem(TAB_KEY) === 'blacklist') {
                localStorage.setItem(TAB_KEY, 'bans');
            }
        } catch(_) {}
    })();

    function buildAdminMediaThumb(post, username, createdAt) {
        if (!post) return '-';
        var items=Array.isArray(post.media_items) && post.media_items.length ? post.media_items : [{media_url:post.media_url,media_type:post.media_type}];
        var shown = items.slice(0, 3);
        var html = shown.map(function(item){
            var url=adminMediaSource(item.media_url);if(!url)return '';
            if (!/^https?:\/\//.test(url) && url.indexOf('/api/')!==0) return '📎';
            if (item.media_type==='video' || item.media_type==='audio') return '<a href="'+escapeHtml(url)+'" target="_blank" rel="noopener">查看'+(item.media_type==='video'?'视频':'音频')+'</a>';
            return '<img src="'+escapeHtml(url)+'" loading="lazy" decoding="async" width="48" height="48" style="width:48px;height:48px;object-fit:cover;border-radius:6px;cursor:pointer;" onclick="previewAdminPhoto(\''+safeJsStr(url)+'\',\''+safeJsStr(username || post.user_name || '')+'\',\''+safeJsStr(createdAt || post.created_at || '')+'\')" title="点击预览原图">';
        }).filter(Boolean).join(' ');
        if (items.length > shown.length) html += ' <span class="admin-media-more">+' + (items.length - shown.length) + '</span>';
        return html || '-';
    }

    function filterAdminPosts() {
        var q = searchPost.toLowerCase();
        return allPosts.filter(function(p) {
            if (ADMIN_POST_HIDDEN_TYPES.has(p.media_type)) return false;
            if (!q) return true;
            return (p.user_name || '').toLowerCase().includes(q) || (p.content || '').toLowerCase().includes(q);
        });
    }
    function adminPostRowHtml(p) {
        var summary = getAdminPostSummary(p);
        var content = summary.hasImage && !summary.text ? '' : String(summary.text || '').slice(0, 60);
        if (summary.text && summary.text.length > 60) content += '...';
        return '<tr><td>' + escapeHtml(p.user_name || '') + '</td>' +
            '<td>' + escapeHtml(content) + '</td>' +
            '<td>' + buildAdminMediaThumb(p) + '</td>' +
            '<td>' + (p.views || 0) + '</td>' +
            '<td>' + formatTime(p.created_at) + '</td>' +
            '<td><button class="btn-sm del" onclick="deleteAdminPost(\'' + safeJsStr(p.id) + '\')">删除</button></td></tr>';
    }
    function adminPostsTableHtml() {
        return '<div class="table-wrap"><table><thead><tr><th>用户</th><th>内容</th><th>附件</th><th>浏览</th><th>时间</th><th>操作</th></tr></thead><tbody id="adminPostsTbody"></tbody></table></div>';
    }
    function renderAdminPostsPage() {
        var host = document.getElementById('adminPostsTableHost');
        var footer = document.getElementById('adminPostsFooter');
        var hadFocus = !!(footer && document.activeElement && footer.contains(document.activeElement));
        if (!host) return;
        if (!adminPostsFiltered.length) {
            host.innerHTML = '<div class="empty">无匹配帖子</div>';
            if (footer) footer.textContent = '';
            return;
        }
        if (!document.getElementById('adminPostsTbody')) host.innerHTML = adminPostsTableHtml();
        var tbody = document.getElementById('adminPostsTbody');
        if (!tbody) return;
        var page = adminPostsFiltered.slice(adminPostsRendered, adminPostsRendered + ADMIN_POSTS_PAGE_SIZE);
        if (page.length) tbody.insertAdjacentHTML('beforeend', page.map(adminPostRowHtml).join(''));
        adminPostsRendered += page.length;
        var more = adminPostsRendered < adminPostsFiltered.length;
        if (footer) {
            footer.innerHTML = '显示 ' + adminPostsRendered + ' / ' + adminPostsFiltered.length + (more ? ' <button type="button" class="btn-sm" onclick="loadMoreAdminPosts()">加载更多</button>' : ' 条');
            if (hadFocus && more) { var next = footer.querySelector('button'); if (next) { try { next.focus(); } catch (_) {} } }
        }
    }
    window.loadMoreAdminPosts = function() { renderAdminPostsPage(); };

    window.renderPostsTab = async function(el) {
        adminPostsFiltered = filterAdminPosts();
        adminPostsRendered = 0;
        var h = '<div class="card"><h3>帖子管理（<span id="adminPostsCount">' + adminPostsFiltered.length + '</span>条）</h3>';
        h += '<div class="search-bar"><input id="postSearchInp" placeholder="搜索帖子内容或用户名..." oninput="searchPostInp()" value="' + escapeHtml(searchPost) + '" /></div>';
        h += '<div id="adminPostsTableHost"></div><div id="adminPostsFooter" class="empty" style="padding:10px 0;"></div>';
        h += '</div>';
        el.innerHTML = h;
        renderAdminPostsPage();
    };

    window.renderLikesTab = async function(el) {
        var h = '<div class="card"><h3>点赞记录（' + allLikes.length + '条）</h3>';
        if (!allLikes.length) {
            h += '<div class="empty">暂无点赞数据</div>';
        } else {
            var postById = Object.create(null);
            for (var pi = 0; pi < allPosts.length; pi++) {
                if (allPosts[pi] && allPosts[pi].id != null) postById[String(allPosts[pi].id)] = allPosts[pi];
            }
            h += '<div class="table-wrap"><table><thead><tr><th>用户</th><th>帖子作者</th><th>帖子内容</th><th>附件</th><th>时间</th></tr></thead><tbody>';
            allLikes.slice(0, 500).forEach(function(l) {
                var post = l.post_id != null ? postById[String(l.post_id)] : null;
                var summary = post ? getAdminPostSummary(post) : { text: '(已删除)', hasImage: false };
                var postContent = summary.hasImage && !summary.text ? '' : String(summary.text || '').slice(0, 30);
                if (summary.text && summary.text.length > 30) postContent += '...';
                h += '<tr><td>' + escapeHtml(l.user_name || '') + '</td>';
                h += '<td>' + escapeHtml((post && post.user_name) || '') + '</td>';
                h += '<td style="max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(postContent) + '</td>';
                h += '<td>' + (post ? buildAdminMediaThumb(post) : '-') + '</td>';
                h += '<td>' + formatTime(l.created_at) + '</td></tr>';
            });
            h += '</tbody></table></div>';
            if (allLikes.length > 500) h += '<div class="empty">仅显示最近500条记录</div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    window.loadReportsData = async function() {
        // ★ P2-5 审计修复：只有请求成功才覆盖 reportsData，失败时保留上一次成功的列表并单独记录错误态。
        // 这样轮询/刷新失败不会把"加载失败"伪装成"暂无举报"，徽标也停留在最后一次成功的数据上。
        var options = arguments[0] || {};
        var more = options.more === true;
        if (options.background && reportsLoading) return reportsData;
        if (more && (reportsLoading || !reportsPage.hasMore)) return reportsData;
        var generation = ++reportsRequestGeneration;
        var query = new URLSearchParams({status:reportsPage.status,limit:'100'});
        if (more && reportsPage.cursor) { query.set('before_at',reportsPage.cursor.before_at); query.set('before_id',reportsPage.cursor.before_id); }
        reportsLoading = true;
        try {
            var data = await apiCall('GET', '/admin/reports?' + query.toString());
            if (generation !== reportsRequestGeneration) return reportsData;
            if (!data || !Array.isArray(data.data)) throw new Error('举报数据格式无效，请重试');
            var preservePage = options.background && reportsPage.extended;
            if (!preservePage) reportsData = more ? Array.from(new Map(reportsData.concat(data.data).map(function(row) { return [row.id,row]; })).values()) : data.data;
            reportsPage.total = typeof data.total === 'number' ? data.total : null;
            reportsPage.pending = typeof data.pending_count === 'number' ? data.pending_count : null;
            reportsPage.actioned = typeof data.actioned_count === 'number' ? data.actioned_count : null;
            reportsPage.filtered = typeof data.filtered_total === 'number' ? data.filtered_total : null;
            if (!preservePage) {
                reportsPage.cursor = data.next_cursor || null;
                reportsPage.hasMore = data.has_more === true;
                reportsPage.extended = more;
            }
            reportsLoadError = '';
            updateReportBadge();
            return reportsData;
        } catch (e) {
            if (generation !== reportsRequestGeneration) throw e;
            reportsLoadError = (e && e.message) || '举报数据加载失败，请重试';
            throw e; // 不吞异常：调用方（轮询/Tab 渲染）据此展示失败态与重试入口
        } finally {
            if (generation === reportsRequestGeneration) reportsLoading = false;
        }
    };
    window.loadMoreAdminReports = async function() {
        var button = document.getElementById('reportsMore');
        if (button) { button.disabled=true; button.textContent='加载中…'; }
        try { await loadReportsData({more:true}); } catch (_) {}
        if (currentTab==='reports') renderTab('reports');
    };
    window.filterAdminReports = async function(status) {
        resetReportsPage(status); reportsData=[]; reportsLoadError='';
        try { await loadReportsData(); } catch (_) {}
        if (currentTab==='reports') renderTab('reports');
    };

    var _statsTabGeneration = 0;
    window.loadUserVisitStats = async function(el, prefetchedData) {
        var container = document.createElement('div');
        container.id = 'userVisitStatsCard';
        container.className = 'card';
        container.innerHTML = '<h3>用户访问明细 <span style="font-weight:400;font-size:12px;color:var(--text-muted);">加载中...</span></h3><div class="loading">加载用户访问数据中...</div>';
        var placeholder = document.getElementById('userVisitStatsContainer');
        if (placeholder) placeholder.replaceWith(container);
        else el.appendChild(container);
        try {
            var userData = prefetchedData;
            if (!userData && API_BASE) {
                userData = await apiCall('GET', '/admin/stats/users');
            }
            if (!userData || !userData.users) {
                container.innerHTML = '<h3>用户访问明细</h3><div class="empty">暂无用户访问数据</div>';
                return;
            }
            var users = userData.users;
            var totalUsers = userData.total != null ? userData.total : (userData.total_users != null ? userData.total_users : users.length);
            var h = '<h3>用户访问明细 <span style="font-weight:400;font-size:12px;color:var(--text-muted);">共 ' + totalUsers + ' 个用户</span></h3>';
            if (users.length === 0) {
                h += '<div class="empty">暂无用户访问数据</div>';
            } else {
                h += '<div class="table-wrap"><table><thead><tr><th>用户</th><th>总访问次数</th><th>今日访问</th><th>最近登录</th><th>注册时间</th></tr></thead><tbody>';
                var today = new Date().toISOString().slice(0, 10);
                users.forEach(function(u) {
                    var todayVisits = u.daily_visits && u.daily_visits[today] ? u.daily_visits[today] : 0;
                    var lastLogin = u.last_login || u.last_visit || '';
                    var regTime = u.reg_time || '';
                    h += '<tr><td><strong>' + escapeHtml(u.user_name) + '</strong></td>';
                    h += '<td><span style="color:var(--primary);font-weight:600;">' + escapeHtml(String(u.total_visits == null ? '' : u.total_visits)) + '</span></td>';
                    h += '<td>' + (todayVisits > 0 ? '<span style="color:#059669;font-weight:600;">' + escapeHtml(String(todayVisits)) + '</span>' : '0') + '</td>';
                    h += '<td style="font-size:11px;color:var(--text-muted);">' + (lastLogin ? formatTime(lastLogin) : '--') + '</td>';
                    h += '<td style="font-size:11px;color:var(--text-muted);">' + (regTime ? formatTime(regTime) : '--') + '</td></tr>';
                });
                h += '</tbody></table></div>';
            }
            container.innerHTML = h;
        } catch(e) {
            container.innerHTML = '<h3>用户访问明细</h3><div class="empty">用户访问数据加载失败: ' + escapeHtml(e.message) + '</div>';
        }
    };

    window.renderStatsTab = async function(el) {
        var statsGen = ++_statsTabGeneration;
        var skeletonHtml = '<div class="card"><div class="date-filter-row"><div class="skeleton-pulse" style="height:36px;width:100%;background:rgba(255,255,255,0.05);border-radius:12px;"></div></div></div>';
        skeletonHtml += '<div class="stats-row">';
        ['用户数量', '帖子数量', '评论数量', '点赞数量', '照片数量', '访问总次数'].forEach(function(l) {
            skeletonHtml += '<div class="stat-box skeleton-pulse"><div class="val" style="height:28px;width:60%;background:rgba(255,255,255,0.08);border-radius:6px;">&nbsp;</div><div class="lbl">' + l + '</div></div>';
        });
        skeletonHtml += '</div>';
        skeletonHtml += '<div class="card"><h3>用户访问明细</h3><div class="skeleton-pulse" style="height:100px;background:rgba(255,255,255,0.05);border-radius:12px;margin:12px 0;"></div></div>';
        if(el.innerHTML && el.innerHTML.indexOf('skeleton-pulse')<0 && el.innerHTML.indexOf('role="alert"')<0) {el.__xtjLastSuccessfulHtml=el.innerHTML;el.__xtjLastSuccessfulNodes=Array.from(el.childNodes || []);}
        el.innerHTML = skeletonHtml;
        try {
            var summary, mediaStats, prefetchedUsers = null;
            if (API_BASE) {
                var summaryQuery = '/admin/stats';
                if (window.statsDateStart || window.statsDateEnd) {
                    summaryQuery += '?';
                    if (window.statsDateStart) summaryQuery += 'start=' + encodeURIComponent(window.statsDateStart);
                    if (window.statsDateEnd) summaryQuery += (window.statsDateStart ? '&' : '') + 'end=' + encodeURIComponent(window.statsDateEnd);
                }
                var [summaryRes, mediaRes, usersRes] = await Promise.allSettled([
                    apiCall('GET', summaryQuery),
                    apiCall('GET', '/admin/media-traffic'),
                    apiCall('GET', '/admin/stats/users')
                ]);
                if (statsGen !== _statsTabGeneration || currentTab !== 'stats') return;
                if (summaryRes.status === 'rejected') throw summaryRes.reason;
                summary = summaryRes.value;
                if (mediaRes.status === 'fulfilled' && mediaRes.value) mediaStats = mediaRes.value.media_traffic;
                if (usersRes.status === 'fulfilled' && usersRes.value) prefetchedUsers = usersRes.value;
            }
            if (statsGen !== _statsTabGeneration || currentTab !== 'stats') return;
            if (!summary) {
                el.innerHTML = '<div class="empty-state"><div class="icon">📳</div><div class="text">统计数据加载失败：API返回为空</div><div style="font-size:12px;color:var(--text-muted);margin-top:8px;">请检查后端服务是否正常运行</div></div>';
                return;
            }
            var h = '<div class="card"><div class="date-filter-row">';
            h += '<span style="font-weight:600;font-size:14px;">日期筛选：</span>';
            h += '<input type="date" id="statsDateStart" value="' + escapeHtml(window.statsDateStart) + '" onchange="window.statsDateStart=this.value;renderTab(\'stats\')" title="开始日期">';
            h += '<span style="color:var(--text-muted);">至</span>';
            h += '<input type="date" id="statsDateEnd" value="' + escapeHtml(window.statsDateEnd) + '" onchange="window.statsDateEnd=this.value;renderTab(\'stats\')" title="结束日期">';
            if (window.statsDateStart || window.statsDateEnd) h += '<button onclick="window.statsDateStart=\'\';window.statsDateEnd=\'\';renderTab(\'stats\')">清除筛选</button>';
            if (API_BASE) h += '<button class="btn-sm primary" style="margin-left:auto;" onclick="apiCall(\'POST\',\'/admin/stats/refresh\').then(function(){renderTab(\'stats\');}).catch(function(){})">刷新缓存</button>';
            h += '</div></div>';
            if(summary.truncated)h+='<p role="status">当前统计达到记录上限，部分历史数据未计入；可缩小日期范围查看。</p>';
            h += '<div class="stats-row">';
            h += '<div class="stat-box"><div class="val">' + (summary.total_users || 0) + '</div><div class="lbl">用户数量</div></div>';
            h += '<div class="stat-box"><div class="val">' + (summary.total_posts || 0) + '</div><div class="lbl">帖子数量</div></div>';
            h += '<div class="stat-box"><div class="val">' + (summary.total_comments || 0) + '</div><div class="lbl">评论数量</div></div>';
            h += '<div class="stat-box"><div class="val">' + (summary.total_likes || 0) + '</div><div class="lbl">点赞数量</div></div>';
            h += '<div class="stat-box"><div class="val">' + (summary.total_photos || 0) + '</div><div class="lbl">照片数量</div></div>';
            h += '<div class="stat-box"><div class="val">' + (summary.total_visits || 0) + '</div><div class="lbl">访问总次数</div></div>';
            h += '</div>';
            h += '<div id="userVisitStatsContainer"></div>';
            if (mediaStats && Array.isArray(mediaStats.days)) {
                var mediaDay = mediaStats.days[mediaStats.days.length - 1] || {};
                h += '<div class="card"><h3>媒体流量观察（北京时间）</h3><p>' + escapeHtml(mediaStats.note || '') + '</p>';
                h += '<p>今日读取文件约 <strong>' + (Number(mediaDay.source_bytes || 0) / 1000000).toFixed(2) + ' MB</strong> · 条件复用 ' + Number(mediaDay.revalidated || 0) + ' 次 · 服务端预览命中 ' + Number(mediaDay.preview_hits || 0) + ' 次</p>';
                if (mediaDay.budget_warning) h += '<p role="status">今日媒体读取已达到建议日预算的 80%，请检查下方重复下载；此提示不限制账号登录。</p>';
                h += '<p>建议日预算 ' + (Number(mediaStats.daily_budget_bytes || 0) / 1000000).toFixed(0) + ' MB；当前进程自 ' + escapeHtml(mediaStats.started_at || '') + ' 开始统计。</p>';
                h += '<div class="table-wrap"><table><thead><tr><th>文件指纹</th><th>对应内容 ID</th><th>读取请求</th><th>读取 MB</th></tr></thead><tbody>';
                (mediaDay.top_resources || []).forEach(function (item) { h += '<tr><td>' + escapeHtml(item.resource) + '</td><td>' + escapeHtml(item.content_id || '其他媒体') + '</td><td>' + Number(item.requests || 0) + '</td><td>' + (Number(item.bytes || 0) / 1000000).toFixed(2) + '</td></tr>'; });
                h += '</tbody></table></div></div>';
            }
            if (summary.cached_at) h += '<div style="text-align:center;font-size:11px;color:var(--text-muted);padding:8px;">数据缓存时间: ' + formatTime(summary.cached_at) + '（每60秒刷新）</div>';
            el.innerHTML = h;
            el.__xtjLastSuccessfulHtml=h;
            el.__xtjLastSuccessfulNodes=Array.from(el.childNodes || []);
            loadUserVisitStats(el, prefetchedUsers);
        } catch(e) {
            if (statsGen !== _statsTabGeneration) return;
            renderAdminTabLoadError(el,'stats',e);
        }
    };

    function getAdminReportDisplayReason(report) {
        var reason = String(report && report.report_reason || '').trim();
        var category = String(report && report.report_category || '').trim();
        if (reason) return reason;
        if (category) return category;
        return '-';
    }

    window.renderReportsTab = async function(el) {
        // ★ P2-5 审计修复：loading / error / data 三态分开。
        // 只有「加载成功且确实为空」才展示"暂无举报"；失败时给出明确提示 + 重新加载按钮，
        // 若手里还有上一次成功的数据则继续展示旧列表（顶部标注刷新失败），避免误判为"没有举报"。
        try {
            if (!reportsData.length && !adminTabDataLoaded.reports && !reportsLoadError) {
                await _loadSingleDataType('reports');
            }
        } catch (e) {
            renderAdminTabLoadError(el, 'reports', (e && e.message) || reportsLoadError);
            return;
        }
        if (reportsLoading) { renderAdminTabLoading(el, 'reports'); return; }
        if (reportsLoadError && !reportsData.length) {
            renderAdminTabLoadError(el, 'reports', reportsLoadError);
            return;
        }
        var pending = reportsPage.pending === null ? reportsData.filter(function(r) { return r.status === 'pending'; }).length : reportsPage.pending;
        var h = '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + (reportsPage.total === null ? reportsData.length : reportsPage.total) + '</div><div class="lbl">' + (reportsPage.total === null ? '当前加载举报' : '总举报数') + '</div></div>';
        h += '<div class="stat-box"><div class="val" style="color:var(--danger)">' + pending + '</div><div class="lbl">待处理</div></div>';
        h += '<div class="stat-box"><div class="val" style="color:var(--primary)">' + (reportsPage.actioned === null ? reportsData.filter(function(r) { return r.status === 'actioned'; }).length : reportsPage.actioned) + '</div><div class="lbl">已处理' + (reportsPage.actioned === null ? '（已加载）' : '') + '</div></div>';
        h += '</div>';
        if (reportsLoadError) {
            h += '<div class="empty-state" role="alert" aria-live="assertive"><div class="icon" aria-hidden="true">!</div>' +
                '<div class="text">刷新失败，以下为最后一次成功获取的举报（' + escapeHtml(reportsLoadError) + '）</div>' +
                '<button class="btn-sm primary" type="button" onclick="refreshAdminTab(\'reports\')">重新加载</button></div>';
        }
        h += '<div class="card"><h3>举报管理</h3>';
        h += '<div class="users-toolbar-row"><label style="display:inline-flex;align-items:center;gap:8px;font-size:13px;color:var(--text-muted);">状态筛选 <select id="reportsStatus" onchange="filterAdminReports(this.value)">';
        [['all','全部'],['pending','待处理'],['reviewed','已审核'],['actioned','已处理'],['dismissed','已驳回']].forEach(function(option) { h+='<option value="'+option[0]+'"'+(reportsPage.status===option[0]?' selected':'')+'>'+option[1]+'</option>'; });
        h += '</select></label><p style="margin:0;font-size:12px;color:var(--text-muted);">已加载 '+reportsData.length+(reportsPage.filtered===null?' 条；服务端总数暂未提供':' / '+reportsPage.filtered+' 条')+'</p></div>' + (reportsPage.extended ? '<p style="margin:0 0 10px;font-size:12px;color:var(--text-muted);">翻页期间保留当前列表；点击刷新获取最新记录。</p>' : '');
        if (!reportsData.length) {
            h += '<div class="empty">暂无举报</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>举报人</th><th>类型</th><th>被举报人</th><th>原因</th><th>时间</th><th>状态</th><th>操作</th></tr></thead><tbody>';
            reportsData.forEach(function(r) {
                var statusBadge = r.status === 'pending' ? '<span class="badge badge-red">待处理</span>' :
                    r.status === 'reviewed' ? '<span class="badge badge-green">已审核</span>' :
                    r.status === 'dismissed' ? '<span class="badge" style="background:rgba(128,128,128,0.15);color:var(--text-muted)">已驳回</span>' :
                    '<span class="badge badge-green">已处理</span>';
                var typeLabel = r.target_type === 'photo' ? '照片墙' : r.target_type === 'group' ? '群聊' : '帖子';
                h += '<tr><td>' + escapeHtml(r.reporter_name || '-') + '</td>';
                h += '<td>' + escapeHtml(typeLabel) + '</td>';
                h += '<td><strong>' + escapeHtml(r.target_user || '-') + '</strong></td>';
                h += '<td style="max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + escapeHtml(getAdminReportDisplayReason(r)) + '</td>';
                h += '<td>' + formatTime(r.created_at) + '</td>';
                h += '<td>' + statusBadge + '</td>';
                h += '<td style="white-space:nowrap;">';
                if (r.status === 'pending') {
                    h += '<button class="btn-sm primary" onclick="handleReportDetail(\'' + safeJsStr(String(r.id)) + '\')">处理</button> ';
                    h += '<button class="btn-sm" onclick="dismissReport(\'' + safeJsStr(String(r.id)) + '\')">驳回</button>';
                } else {
                    h += '<button class="btn-sm" onclick="handleReportDetail(\'' + safeJsStr(String(r.id)) + '\')">详情</button>';
                }
                h += '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        if (reportsPage.hasMore) h += '<button type="button" class="btn-sm primary" id="reportsMore" onclick="loadMoreAdminReports()">加载更多举报</button>';
        h += '</div>';
        el.innerHTML = h;
    };

    window.handleReportDetail = function(id) {
        var r = reportsData.find(function(x) { return String(x.id) === String(id); });
        if (!r) return;
        var modal = document.createElement('div');
        modal.className = 'report-detail-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:20px;';
        modal.onclick = function(e) { if (e.target === modal) closeAdminActionDialog(modal); };

        var box = document.createElement('div');
        box.className = 'admin-modal-card';
        box.style.cssText = 'max-width:560px;max-height:85vh;overflow-y:auto;';
        box.onclick = function(e) { e.stopPropagation(); };

        var typeLabel = r.target_type === 'photo' ? '照片墙' : r.target_type === 'group' ? '群聊' : '帖子';
        var statusLabel = r.status === 'pending' ? '待处理' : r.status === 'actioned' ? '已处理' : r.status === 'dismissed' ? '已驳回' : r.status;

        var html = '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:16px;"><h3 style="margin:0;">举报详情</h3><button onclick="closeAdminActionDialog(this.closest(\'.report-detail-modal\'))" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted);padding:4px;line-height:1;">×</button></div>';
        html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;font-size:13px;margin-bottom:16px;">';
        html += '<div><strong>举报人：</strong>' + escapeHtml(r.reporter_name || '-') + '</div>';
        html += '<div><strong>被举报人：</strong>' + escapeHtml(r.target_user || '-') + '</div>';
        html += '<div><strong>类型：</strong>' + escapeHtml(typeLabel) + '</div>';
        html += '<div><strong>分类：</strong>' + escapeHtml(r.report_category || '-') + '</div>';
        html += '<div><strong>状态：</strong>' + escapeHtml(statusLabel) + '</div>';
        html += '<div><strong>时间：</strong>' + formatTime(r.created_at) + '</div>';
        html += '</div>';
        html += '<div style="margin-bottom:12px;"><strong>目标ID：</strong><code>' + escapeHtml(r.target_id || '-') + '</code></div>';
        html += '<div style="margin-bottom:12px;padding:10px;background:var(--bg-secondary);border:1px solid var(--border-subtle);border-radius:8px;"><strong>举报原因：</strong>' + escapeHtml(getAdminReportDisplayReason(r)) + '</div>';
        if (r.admin_response) {
            html += '<div style="margin-bottom:12px;padding:10px;background:rgba(5,150,105,0.08);border-radius:8px;"><strong>管理员回复：</strong>' + escapeHtml(r.admin_response) + '</div>';
        }
        if (r.reviewed_by) {
            html += '<div style="margin-bottom:12px;font-size:12px;color:var(--text-muted);">处理人：' + escapeHtml(r.reviewed_by) + ' · 处理时间：' + formatTime(r.reviewed_at) + '</div>';
        }
        html += '<div style="display:flex;flex-wrap:wrap;gap:8px;margin-bottom:12px;">';
        if (r.status === 'pending') {
            // 群聊投诉没有可删除的单条内容（被举报人一栏是群主）。
            if (r.target_type !== 'group') html += '<button class="btn-sm primary" onclick="doDeleteReportPost(\'' + safeJsStr(String(r.id)) + '\')">删除内容</button>';
            html += '<button class="btn-sm" style="background:rgba(255,59,96,0.1);color:#ff3b60;border:1px solid rgba(255,59,96,0.3);" onclick="doBanReportUser(\'' + safeJsStr(String(r.id)) + '\')">封禁用户</button>';
            html += '<button class="btn-sm" onclick="doMarkReportActioned(\'' + safeJsStr(String(r.id)) + '\')">标记已处理</button>';
        }
        html += '<button class="btn-sm" style="margin-left:auto;" onclick="closeAdminActionDialog(this.closest(\'.report-detail-modal\'))">关闭</button>';
        html += '</div>';
        if (r.status === 'pending') {
            html += '<div style="border-top:1px solid var(--border-subtle);padding-top:12px;margin-top:8px;">';
            html += '<label style="font-size:12px;font-weight:600;display:block;margin-bottom:6px;">回复举报人（选填）</label>';
            html += '<textarea id="reportResponse_' + escapeHtml(String(r.id)) + '" rows="2" style="width:100%;padding:8px 10px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;resize:vertical;font-family:inherit;" placeholder="输入回复内容..."></textarea>';
            html += '<button class="btn-sm primary" style="margin-top:8px;" onclick="doRespondReport(\'' + safeJsStr(String(r.id)) + '\')">回复并处理</button>';
            html += '</div>';
        }
        box.innerHTML = html;
        modal.appendChild(box);
        document.body.appendChild(modal);
        openAdminDialog(modal, function() { closeAdminActionDialog(modal); });
    };

    // 登录记录设备型号文案（不显示“需重新登录后记录”）
    function getLoginRecordModelText(info) {
        info = info || {};
        if (info.exact_device_model) return info.exact_device_model;
        var savedModel = info.possible_device_model || (info.device_meta && info.device_meta.possible_device_model);
        if (savedModel) return savedModel;

        var deviceType = String(info.device_type || '').toLowerCase();
        var ua = String(info.user_agent || '');
        var meta = info.device_meta || {};
        var platform = String(meta.platform || info.platform || '');

        var isIPhone = deviceType.indexOf('iphone') >= 0 || /iPhone/i.test(ua);
        if (isIPhone) {
            var modelGuess = getPossibleDeviceModel(info);
            if (modelGuess && modelGuess.indexOf('未匹配') !== 0) return modelGuess;
            if (modelGuess) return modelGuess;
            var sw = Number(meta.screen_width || info.screen_width) || 0;
            var sh = Number(meta.screen_height || info.screen_height) || 0;
            var dpr = Number(meta.device_pixel_ratio || info.device_pixel_ratio || meta.dpr || info.dpr) || 0;
            if (sw && sh) {
                return 'iPhone（未匹配尺寸：' + Math.min(sw, sh) + 'x' + Math.max(sw, sh) + '@' + dpr + '）';
            }
            return 'iPhone（Safari 不提供具体型号）';
        }

        var isDesktop = deviceType.indexOf('desktop') >= 0 || /Windows|Macintosh|Linux/i.test(ua) || /Win|Mac|Linux/i.test(platform);
        if (isDesktop) return '-';

        return '-';
    }

    function adminLatestLoginEvent(rows) {
        return (rows || []).map(function(row) {
            var info = {};try {info = JSON.parse(row.content || '{}');} catch (_) {}
            return Object.assign({},info,{id:row.id,created_at:row.created_at});
        }).filter(window.XtjIpLocation.isAuthenticationEvent).sort(function(a,b) {
            return (Date.parse(b.created_at) || 0) - (Date.parse(a.created_at) || 0);
        })[0] || {};
    }

    // IP geography must describe the same address; GPS is a separate fact.
    function adminGetIpLocation(info, event, ip) {
        info = info || {}; event = event || {};
        var tools = window.XtjIpLocation;
        var currentIp = tools.normalizeIpAddress(ip || info.last_ip || event.ip);
        if (!currentIp) return null;
        return tools.locationForIp(info.last_ip_location,currentIp,info.last_ip_location_ip)
            || tools.locationForIp(event.ip_location,currentIp,event.ip);
    }

    function adminIpLocationNote(location) {
        if (!location || typeof location !== 'object') return '';
        if (location.city && !window.XtjIpLocation.normalizeIpCity(location.city,window.XtjIpLocation.normalizeIpGeoName(location.region),location.country || '中国')) return '城市待核实：省市组合不一致';
        if (location.city_confidence === 'conflict') return '城市待核实：来源不一致';
        if (location.city_confidence === 'single_source') return '城市为单一来源推测';
        if (location.city_confidence === 'corroborated') return location.has_conflict ? '城市多数来源一致，仍有分歧' : '城市多源一致，仍为 IP 推测';
        if (location.city_confidence === 'unavailable' && !['北京','上海','天津','重庆','香港','澳门'].includes(location.region)) return '未获得可靠城市';
        if (!location.city_confidence && location.city) return '历史城市未经多源核对';
        return '';
    }

    function adminFormatLocation(location) {
        var text = adminFormatLocationText(location);
        var note = adminIpLocationNote(location);
        return text + (note ? '（' + note + '）' : '');
    }

    // 格式化地区显示：China · Guangdong · Guangzhou → 广东广州
    function adminFormatLocationText(location) {
        if (!location) return '';
        var text = location.text || location;
        if (typeof text !== 'string') return '';
        var parts = text.split(' · ');
        var provinceMap = {
            'Guangdong': '广东', 'Zhejiang': '浙江', 'Shanghai': '上海', 'Beijing': '北京',
            'Jiangsu': '江苏', 'Fujian': '福建', 'Sichuan': '四川', 'Chongqing': '重庆',
            'Hunan': '湖南', 'Hubei': '湖北', 'Henan': '河南', 'Hebei': '河北',
            'Shandong': '山东', 'Shanxi': '山西', 'Shaanxi': '陕西', 'Anhui': '安徽',
            'Jiangxi': '江西', 'Guangxi': '广西', 'Guizhou': '贵州', 'Yunnan': '云南',
            'Hainan': '海南', 'Liaoning': '辽宁', 'Jilin': '吉林', 'Heilongjiang': '黑龙江',
            'Inner Mongolia': '内蒙古', 'Xinjiang': '新疆', 'Tibet': '西藏',
            'Ningxia': '宁夏', 'Qinghai': '青海', 'Gansu': '甘肃', 'Tianjin': '天津',
            'Macau': '澳门', 'Macao': '澳门', 'Hong Kong': '香港', 'Taiwan': '台湾'
        };
        var cityMap = {
            'Guangzhou': '广州', 'Shenzhen': '深圳', 'Hangzhou': '杭州', 'Ningbo': '宁波',
            'Suzhou': '苏州', 'Nanjing': '南京', 'Wuxi': '无锡', 'Xiamen': '厦门',
            'Fuzhou': '福州', 'Chengdu': '成都', 'Wuhan': '武汉', 'Changsha': '长沙',
            'Zhengzhou': '郑州', 'Jinan': '济南', 'Qingdao': '青岛', 'Hefei': '合肥',
            'Dongguan': '东莞', 'Foshan': '佛山', 'Zhuhai': '珠海', 'Shanghai': '上海',
            'Beijing': '北京', 'Chongqing': '重庆', 'Tianjin': '天津', 'Jilin': '吉林'
        };
        var countryMap = {
            'Japan': '日本', 'South Korea': '韩国', 'Singapore': '新加坡',
            'United States': '美国', 'Thailand': '泰国', 'Malaysia': '马来西亚',
            'United Kingdom': '英国', 'Canada': '加拿大', 'Australia': '澳大利亚',
            'Germany': '德国', 'France': '法国', 'Italy': '意大利', 'Spain': '西班牙',
            'Russia': '俄罗斯', 'Brazil': '巴西', 'India': '印度', 'Vietnam': '越南',
            'Philippines': '菲律宾', 'Indonesia': '印度尼西亚'
        };
        function translated(map, key) {
            return Object.prototype.hasOwnProperty.call(map, key) ? map[key] : key;
        }
        var isChina = false;
        var pp = parts.map(function(p) {
            var trimmed = p.trim();
            var lower = trimmed.toLowerCase();
            if (lower === '中国' || lower === 'china' || lower === "people's republic of china" || lower === 'cn') {
                isChina = true;
                return '';
            }
            return trimmed;
        }).filter(Boolean);
        if (isChina && pp.length) {
            var provinceName = window.XtjIpLocation.normalizeIpGeoName(pp[0]);
            var cityName = pp.length > 1 ? window.XtjIpLocation.normalizeIpCity(pp[1],provinceName) : '';
            if (provinceName === '吉林' && cityName === '吉林') return '吉林省吉林市';
            if (provinceName === cityName || (pp.length === 1 && (pp[0] === 'Shanghai' || pp[0] === 'Beijing' || pp[0] === 'Chongqing' || pp[0] === 'Tianjin'))) {
                return provinceName;
            }
            return provinceName + (cityName || '');
        }
        if (parts.length === 1) {
            return translated(countryMap, parts[0].trim());
        }
        var outParts = [];
        parts.forEach(function(p) {
            var trimmed = p.trim();
            if (!trimmed) return;
            var label = translated(provinceMap, translated(cityMap, translated(countryMap, trimmed)));
            if (label && outParts[outParts.length - 1] !== label) outParts.push(label);
        });
        return outParts.join(' · ');
    }

    // 登录设备详情展示
    window.showUserLoginDetail = function(userName) {
        // 从 allLoginEvents 筛选该用户的全部登录记录
        var userEvents = allLoginEvents.filter(function(ev) {
            return ev.user_name === userName;
        }).map(function(ev) {
            var info = {};
            try { info = JSON.parse(ev.content || '{}'); } catch(e) {}
            return { raw: ev, info: info };
        }).sort(function(a, b) {
            return toAdminTimeMs((b.info && b.info.login_at) || (b.raw && b.raw.created_at))
                 - toAdminTimeMs((a.info && a.info.login_at) || (a.raw && a.raw.created_at));
        });

        if (!userEvents.length) {
            showToast('暂无登录记录');
            return;
        }

        // 获取最新指纹信息
        var latestFpEvent = null;
        for (var i = 0; i < userEvents.length; i++) {
            if (userEvents[i].info.browser_fingerprint_hash || userEvents[i].info.canvas_fingerprint_hash) {
                latestFpEvent = userEvents[i];
                break;
            }
        }
        var bfHash = latestFpEvent ? (latestFpEvent.info.browser_fingerprint_hash || null) : null;
        var cfHash = latestFpEvent ? (latestFpEvent.info.canvas_fingerprint_hash || null) : null;

        // 查找关联账号（同一 IP 或同一 device_id）
        var userIps = Object.create(null);
        var userDevices = Object.create(null);
        userEvents.forEach(function(ev) {
            if (ev.info.ip) userIps[ev.info.ip] = true;
            if (ev.info.device_id) userDevices[ev.info.device_id] = true;
        });

        var relatedAccounts = Object.create(null);
        allLoginEvents.forEach(function(ev) {
            if (ev.user_name === userName) return;
            var info = {};
            try { info = JSON.parse(ev.content || '{}'); } catch(e) {}
            if (info.ip && userIps[info.ip]) relatedAccounts[ev.user_name] = (relatedAccounts[ev.user_name] || 0) + 1;
            if (info.device_id && userDevices[info.device_id]) relatedAccounts[ev.user_name] = (relatedAccounts[ev.user_name] || 0) + 1;
        });
        var relatedList = Object.keys(relatedAccounts).sort(function(a, b) { return relatedAccounts[b] - relatedAccounts[a]; }).slice(0, 10);

        // 查找该用户的安全提醒
        var userAlerts = allSecurityAlerts.filter(function(a) {
            return a.user_name === userName || (a.related_users && a.related_users.indexOf(userName) >= 0);
        }).slice(0, 5);

        var sourceLabels = {
            'login_success': '登录成功',
            'page_visit': '页面访问',
            'register_success': '注册成功',
            'admin_login': '管理员登录'
        };

        var html = '<div class="card" style="max-width:860px;margin:0 auto;">' +
            '<div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;"><h3 style="margin:0;">设备详情：' + escapeHtml(userName) + '</h3><button onclick="closeAdminActionDialog(this.closest(\'.report-detail-modal\'))" style="background:none;border:none;font-size:22px;cursor:pointer;color:var(--text-muted);padding:4px;line-height:1;">×</button></div>';

        // 设备指纹信息
        html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:10px;margin-bottom:14px;padding:12px;background:var(--bg-secondary);border:1px solid var(--border-subtle);border-radius:10px;">';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">浏览器指纹</span><br><span style="font-size:12px;font-family:monospace;">' + (bfHash ? escapeHtml(bfHash.slice(0, 16)) + '...' : '-') + '</span></div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">Canvas 指纹</span><br><span style="font-size:12px;font-family:monospace;">' + (cfHash ? escapeHtml(cfHash.slice(0, 16)) + '...' : '-') + '</span></div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">登录记录</span><br><span style="font-size:12px;font-weight:600;">' + userEvents.length + ' 条</span></div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">关联账号</span><br><span style="font-size:12px;font-weight:600;">' + relatedList.length + ' 个</span></div>';
        html += '</div>';

        // 关联账号
        if (relatedList.length > 0) {
            html += '<div style="margin-bottom:12px;"><span style="font-size:12px;font-weight:600;color:var(--text-muted);">关联账号：</span>';
            relatedList.forEach(function(r) {
                html += '<span style="display:inline-block;margin:2px 4px;padding:2px 8px;background:rgba(5,150,105,0.08);border-radius:99px;font-size:11px;">' + escapeHtml(r) + '</span>';
            });
            html += '</div>';
        }

        // 安全提醒
        if (userAlerts.length > 0) {
            html += '<div style="margin-bottom:14px;"><span style="font-size:12px;font-weight:600;color:var(--danger);">最近安全提醒：</span>';
            html += '<div style="margin-top:4px;">';
            userAlerts.forEach(function(a) {
                var alertTypeLabels = { 'same_ip_multi_users': '同IP多账号', 'same_device_multi_users': '同设备多账号', 'multi_ip_same_user': '多IP同账号', 'geo_change': '地区变化', 'high_frequency_visit': '高频访问', 'same_browser_fp_multi_users': '同浏览器指纹多账号', 'same_canvas_fp_multi_users': '同Canvas指纹多账号' };
                html += '<div style="font-size:11px;padding:4px 0;border-bottom:1px solid var(--border-subtle);"><span style="color:var(--danger);">' + escapeHtml(alertTypeLabels[a.type] || a.type) + '</span> ' + escapeHtml(a.reason) + ' <span style="color:var(--text-muted);">' + escapeHtml(formatTime(a.created_at)) + '</span></div>';
            });
            html += '</div></div>';
        }

        // 登录记录表格（带指纹列）
        html += '<h4 style="margin-bottom:8px;">登录记录（共 ' + userEvents.length + ' 条）</h4>' +
            '<div class="table-wrap">' +
            '<table class="admin-login-detail-table" style="width:100%;font-size:13px;border-collapse:collapse;">' +
            '<thead><tr style="border-bottom:1px solid var(--border-subtle);">' +
            '<th style="padding:6px 8px;text-align:left;">登录时间</th>' +
            '<th style="padding:6px 8px;text-align:left;">来源</th>' +
            '<th style="padding:6px 8px;text-align:left;">设备类型</th>' +
            '<th style="padding:6px 8px;text-align:left;">疑似型号</th>' +
            '<th style="padding:6px 8px;text-align:left;">系统</th>' +
            '<th style="padding:6px 8px;text-align:left;">浏览器</th>' +
            '<th style="padding:6px 8px;text-align:left;">IP</th>' +
            '<th style="padding:6px 8px;text-align:left;">地区</th>' +
            '<th style="padding:6px 8px;text-align:left;">ASN/ISP</th>' +
            '<th style="padding:6px 8px;text-align:left;">指纹Hash</th>' +
            '</tr></thead><tbody>';

        userEvents.forEach(function(ev) {
            var loginTime = ev.info.login_at || (ev.raw && ev.raw.created_at) || '';
            var srcLabel = sourceLabels[ev.info.source] || '登录记录';
            var evLoc = ev.info.ip_location;
            var locText = evLoc ? escapeHtml(adminFormatLocation(evLoc)) : '暂未解析';
            var fullIp = ev.info.ip || '-';
            var possibleModel = getLoginRecordModelText(ev.info);
            var asnSource = (ev.info.asn_info && typeof ev.info.asn_info === 'object')
                ? ev.info.asn_info
                : (evLoc && typeof evLoc === 'object' ? evLoc : null);
            var asnIsp = '-';
            if (asnSource && (asnSource.isp || asnSource.org || asnSource.asn)) {
                var ispLabel = String(asnSource.isp || asnSource.org || asnSource.asn);
                asnIsp = escapeHtml(ispLabel.slice(0, 24));
                if (asnSource.asn && ispLabel.indexOf(String(asnSource.asn)) === -1) {
                    asnIsp += ' <span style="color:var(--text-muted);font-size:11px;">(' + escapeHtml(String(asnSource.asn)) + ')</span>';
                }
                if (asnSource.is_proxy) asnIsp += ' <span style="color:var(--warning);">[代理]</span>';
                if (asnSource.is_vpn) asnIsp += ' <span style="color:var(--warning);">[VPN]</span>';
                if (asnSource.is_tor) asnIsp += ' <span style="color:var(--danger);">[Tor]</span>';
                if (asnSource.is_hosting) asnIsp += ' <span style="color:var(--danger);">[机房]</span>';
                if (asnSource.is_mobile) asnIsp += ' [移动]';
            }
            var fpShort = '-';
            if (ev.info.webgl_fingerprint_hash) fpShort = 'W:' + escapeHtml(ev.info.webgl_fingerprint_hash.slice(0, 10)) + '...';
            else if (ev.info.browser_fingerprint_hash) fpShort = 'B:' + escapeHtml(ev.info.browser_fingerprint_hash.slice(0, 10)) + '...';
            else if (ev.info.canvas_fingerprint_hash) fpShort = 'C:' + escapeHtml(ev.info.canvas_fingerprint_hash.slice(0, 10)) + '...';
            html += '<tr style="border-bottom:1px solid var(--border-subtle);">' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + (loginTime ? escapeHtml(formatTime(loginTime)) : '-') + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + escapeHtml(srcLabel) + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + escapeHtml(ev.info.device_type || '-') + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + escapeHtml(possibleModel) + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + escapeHtml(ev.info.os || '-') + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + escapeHtml(ev.info.browser || '-') + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;">' + escapeHtml(fullIp) + '</td>' +
                '<td class="col-region" style="padding:6px 8px;">' + locText + '</td>' +
                '<td style="padding:6px 8px;font-size:11px;min-width:130px;">' + asnIsp + '</td>' +
                '<td class="col-nowrap" style="padding:6px 8px;font-size:11px;font-family:monospace;">' + fpShort + '</td>' +
                '</tr>';
        });

        html += '</tbody></table></div></div>';

        // 创建模态框展示
        var modal = document.createElement('div');
        modal.className = 'report-detail-modal';
        modal.style.cssText = 'position:fixed;inset:0;z-index:10002;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;padding:20px;';
        modal.onclick = function(e) { if (e.target === modal) closeAdminActionDialog(modal); };

        var box = document.createElement('div');
        box.className = 'admin-modal-card';
        box.style.cssText = 'max-width:920px;max-height:90vh;overflow-y:auto;';
        box.onclick = function(e) { e.stopPropagation(); };
        box.innerHTML = html;
        modal.appendChild(box);
        document.body.appendChild(modal);
        openAdminDialog(modal, function() { closeAdminActionDialog(modal); });
    };

    var auditTypeFilter = 'all';
    window.openAdminAuditRequest = async function(id) {
        if (!id) return;
        try {
            await window.switchTab('audit');
            var result=await apiCall('GET','/admin/audit-logs?request_id='+encodeURIComponent(id));
            if (!Array.isArray(result.data)) throw Error('审计记录格式无效');
            allAuditLogs=result.data;
            if (currentTab==='audit') renderTab('audit');
        } catch (e) { showToast(e.message || '审计记录暂不可用，请稍后核对', 'error'); }
    };
    window.renderAuditTab = function(el) {
        var h = '<div class="card"><h3>📋 操作审计日志</h3>';
        if (!allAuditLogs.length) {
            h += '<div class="empty">暂无审计记录</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>时间</th><th>操作</th><th>操作人</th><th>结果</th><th>详情</th></tr></thead><tbody>';
            var actionLabels = {
                'delete_post': '删除帖子',
                'delete_photo': '删除照片',
                'ban_user': '封禁用户',
                'unban_user': '解除封禁',
                'mute_user': '禁言用户',
                'unmute_user': '解除禁言',
                'cleanup_logs': '清理日志',
                'update_security_settings': '修改安全设置',
                'review_security_alert': '审查安全提醒',
                'delete_user': '注销用户账号',
                'configure_flash_limits': '修改闪图额度',
                'view_user_gps_history': '查看授权 GPS 历史'
            };
            allAuditLogs.forEach(function(log) {
                h += '<tr><td>' + escapeHtml(formatTime(log.created_at)) + '</td><td>' + escapeHtml(actionLabels[log.action] || log.action) + '</td><td>' + escapeHtml(log.operator) + '</td><td>' + escapeHtml(log.outcome === 'succeeded' ? '成功' : log.outcome === 'failed' ? '失败' : log.outcome === 'partial' ? '部分完成' : log.request_id ? '结果待确认，请勿重复执行' : '历史记录') + '</td><td style="max-width:300px;white-space:normal;word-break:break-word;">' + escapeHtml(log.detail || '-') + (log.request_id ? '<br>请求编号：' + escapeHtml(log.request_id) : '') + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    // ===================== 用户行为 Tab =====================
    var behaviorTypeLabels = {
        'photo_delete': '删除照片', 'post_update': '编辑帖子', 'message_withdraw': '撤回消息',
        'control_click': '点击操作',
        'visibility': '页面可见性',
        'page_view': '浏览页面',
        'scroll': '滚动页面',
        'input_focus': '输入框操作',
        'input_blur': '输入框操作',
        'toggle': '切换开关',
        'navigation': '页面跳转',
        'login': '用户登录',
        'login_success': '登录成功',
        'login_failed': '登录失败',
        'register': '用户注册',
        'register_success': '注册成功',
        'password_change': '修改密码',
        'admin_login': '管理员登录',
        'logout': '退出登录',
        'flash_send':'发送闪图','flash_open':'查看闪图','action_denied':'操作被拒绝','data_export':'导出数据','location_authorized':'授权定位','content_delete':'删除内容','content_like':'点赞内容','content_comment':'评论内容',
        'post_create': '发布帖子',
        'post_view': '浏览帖子',
        'post_like': '点赞帖子',
        'post_unlike': '取消点赞',
        'post_comment': '发表评论',
        'post_delete': '删除帖子',
        'comment_delete': '删除评论',
        'message_send': '发送消息',
        'message_read': '查看消息',
        'ai_chat': 'AI聊天',
        'profile_view': '查看资料',
        'profile_edit': '编辑资料',
        'photo_upload': '上传照片',
        'photo_view': '浏览照片',
        'avatar_upload': '上传头像',
        'search': '搜索内容',
        'settings_change': '修改设置',
        'report': '举报内容',
        'share': '分享内容'
    };
    var behaviorVisibilityLabels = {
        'visible': '页面可见（前台）',
        'hidden': '页面隐藏（后台切换）',
        'prerender': '预渲染中'
    };
    var behaviorTargetLabels = {
        'button': '按钮',
        'a': '链接',
        'input': '输入框',
        'textarea': '文本域',
        'select': '下拉框'
    };

    function formatBehaviorType(type) {
        if (behaviorTypeLabels[type]) return behaviorTypeLabels[type];
        if (type && type.startsWith('visibility_')) return '可见性: ' + (behaviorVisibilityLabels[type.replace('visibility_','')] || type.replace('visibility_',''));
        return type || '-';
    }

    function formatBehaviorTarget(type, target) {
        if (!target) return '-';
        if (type === 'visibility') {
            return behaviorVisibilityLabels[target] || target;
        }
        if (type === 'page_view') {
            if (target === '/') return '首页';
            if (target === '/admin.html') return '管理后台';
            return '路径: ' + target;
        }
        if (behaviorTargetLabels[target]) return behaviorTargetLabels[target];
        var idLabels = {
            'loginSubmitBtn': '登录按钮', 'registerSubmitBtn': '注册按钮',
            'postSubmitBtn': '发帖按钮', 'postTextarea': '发帖输入框',
            'themeToggle': '主题切换', 'searchInput': '搜索框',
            'navHome': '导航-首页', 'navExplore': '导航-探索',
            'postSearchInput': '帖子搜索', 'postUserFilter': '用户筛选',
            'dmToggle': '私信开关', 'dmPanel': '私信面板',
            'profileSettingsBtn': '设置按钮', 'logoutBtn': '退出登录',
            'adminLoginBtn': '管理登录', 'closeModal': '关闭弹窗',
            'likeBtn': '点赞按钮', 'commentBtn': '评论按钮',
            'shareBtn': '分享按钮', 'deleteBtn': '删除按钮',
            'reportBtn': '举报按钮', 'editBtn': '编辑按钮',
            'refreshBtn': '刷新按钮', 'loadMoreBtn': '加载更多',
            'navToggle': '导航切换', 'sidebarToggle': '侧栏切换',
            'notificationBtn': '通知按钮', 'photoUploadBtn': '上传照片',
            'avatarUploadBtn': '上传头像', 'filterBtn': '筛选按钮',
            'sortBtn': '排序按钮', 'exportBtn': '导出按钮',
            'importBtn': '导入按钮', 'saveBtn': '保存按钮',
            'cancelBtn': '取消按钮', 'confirmBtn': '确认按钮',
            'retryBtn': '重试按钮', 'dismissBtn': '关闭按钮',
            'annDismiss': '公告关闭', 'annReadBtn': '公告已读',
            'aiChatToggle': 'AI聊天切换', 'aiChatSend': 'AI发送',
            'banBtn': '封禁按钮', 'muteBtn': '禁言按钮',
            'unbanBtn': '解封按钮', 'unmuteBtn': '解除禁言',
            'deletePostBtn': '删除帖子', 'deletePhotoBtn': '删除照片',
            'deleteUserBtn': '删除用户', 'deleteCommentBtn': '删除评论',
            'ipDetailBtn': 'IP详情', 'reResolveBtn': '重新解析',
            'behaviorBtn': '行为查看', 'securityBtn': '安全查看',
            'userDetailBtn': '用户详情', 'userEditBtn': '编辑用户',
            'postDetailBtn': '帖子详情', 'photoDetailBtn': '照片详情',
            'dmSendBtn': '发送私信', 'dmCloseBtn': '关闭私信',
            'pageTopBtn': '回到顶部', 'pageBottomBtn': '滚动到底部',
            'prevPageBtn': '上一页', 'nextPageBtn': '下一页',
            'tabAnnBtn': '公告管理Tab', 'tabStatsBtn': '数据统计Tab',
            'tabSecurityBtn': '安全中心Tab', 'tabAuditBtn': '操作审计Tab',
            'tabBehaviorBtn': '用户行为Tab', 'tabErrorLogBtn': '错误日志Tab',
            'tabPostsBtn': '帖子管理Tab', 'tabLikesBtn': '点赞数据Tab',
            'tabCommentsBtn': '评论数据Tab', 'tabReportsBtn': '举报管理Tab',
            'tabBansBtn': '拉黑封禁Tab', 'tabMutesBtn': '禁言管理Tab',
            'tabPhotosBtn': '照片管理Tab', 'tabEmailBtn': '邮件通知Tab',
            'tabAiBtn': 'AI管理Tab', 'tabBlacklistBtn': '黑名单Tab'
        };
        if (idLabels[target]) return idLabels[target];
        return target;
    }

    window.renderBehaviorTab = function(el) {
        var allBehaviorItems = [];
        allBehaviorEvents.forEach(function(row) {
            try {
                var parsedBehavior = JSON.parse(row.content || '{}');
                (parsedBehavior.events || []).forEach(function(event) {
                    allBehaviorItems.push({
                        user_name: row.user_name,
                        type: event.type,
                        target: event.target,
                        at: event.at, status:event.status, ip:event.ip, authority:event.authority, ip_source:event.ip_source
                    });
                });
            } catch (e) {}
        });
        allBehaviorItems.sort(function(a, b) { return toAdminTimeMs(b.at) - toAdminTimeMs(a.at); });

        var h = '<div class="card"><h3>用户行为追踪</h3>';
        h += '<p style="font-size:11px;color:var(--text-muted);margin-bottom:12px;">记录服务端确认的安全操作，不采集输入文字或剪贴板，共 ' + allBehaviorItems.length + ' 条记录</p>';

        if (!allBehaviorItems.length) {
            h += '<div class="empty">暂无用户行为记录</div>';
        } else {
            var uniqueUsers = [];
            var seenUsers = Object.create(null);
            allBehaviorItems.forEach(function(item) {
                if (!seenUsers[item.user_name]) {
                    seenUsers[item.user_name] = true;
                    uniqueUsers.push(item.user_name);
                }
            });
            uniqueUsers.sort();

            h += '<div class="filter-chips" style="margin-bottom:10px;">';
            h += '<span class="filter-chip' + (behaviorFilterUser === 'all' ? ' active' : '') + '" id="behaviorFilterAll" onclick="window.setBehaviorFilter(\'all\')">全部用户</span>';
            uniqueUsers.slice(0, 20).forEach(function(u) {
                h += '<span class="filter-chip' + (behaviorFilterUser === u ? ' active' : '') + '" data-user="' + escapeHtml(u) + '" onclick="window.setBehaviorFilter(\'' + safeJsStr(u) + '\')">' + escapeHtml(u) + '</span>';
            });
            if (uniqueUsers.length > 20) {
                h += '<span class="filter-chip" style="opacity:0.5">+ ' + (uniqueUsers.length - 20) + ' 更多...</span>';
            }
            h += '</div>';

            var filteredItems = behaviorFilterUser === 'all' ? allBehaviorItems : allBehaviorItems.filter(function(item) { return item.user_name === behaviorFilterUser; });

            h += '<div class="table-wrap"><table><thead><tr><th style="width:140px;">时间</th><th style="width:100px;">用户</th><th style="width:110px;">行为类型</th><th>目标/详情</th></tr></thead><tbody>';
            filteredItems.slice(0, 200).forEach(function(item) {
                var typeLabel = formatBehaviorType(item.type);
                var targetLabel = item.authority==='server_action'?formatBehaviorType(item.target):formatBehaviorTarget(item.type, item.target);
                if(item.authority==='server_action')targetLabel+=' · 服务端 · HTTP '+String(item.status)+' · IP '+String(item.ip||'未知')+'（'+String(item.ip_source||'未知')+'）';
                var typeColor = item.type === 'control_click' ? 'var(--accent)' : (item.type === 'page_view' ? 'var(--success)' : (item.type === 'visibility' ? 'var(--text-muted)' : 'var(--text-muted)'));
                h += '<tr>';
                h += '<td class="col-nowrap" style="font-size:11px;">' + escapeHtml(formatTime(item.at || '')) + '</td>';
                h += '<td class="col-nowrap"><b>' + escapeHtml(item.user_name) + '</b></td>';
                h += '<td class="col-nowrap"><span style="color:' + typeColor + ';">' + escapeHtml(typeLabel) + '</span></td>';
                h += '<td style="max-width:300px;white-space:normal;word-break:break-word;">' + escapeHtml(targetLabel) + '</td>';
                h += '</tr>';
            });
            h += '</tbody></table></div>';
            if (filteredItems.length > 200) {
                h += '<p style="font-size:11px;color:var(--text-muted);margin-top:8px;">仅显示最近 200 条记录（共 ' + filteredItems.length + ' 条）</p>';
            }
        }
        h += '</div>';
        el.innerHTML = h;
    };

    window.setBehaviorFilter = function(user) {
        behaviorFilterUser = user || 'all';
        renderTab('behavior');
    };

    var behaviorFilterUser = 'all';

    window.setErrorLogTypeFilter = function(type) {
        errorLogTypeFilter = type;
        renderTab('errorlog');
    };

    var errorLogTypeFilter = 'all';
    window.renderErrorLogTab = function(el) {
        var errors = allErrorLogs.slice();
        if (errorLogTypeFilter !== 'all') {
            errors = errors.filter(function(e) { return e.type === errorLogTypeFilter; });
        }

        var typeCounts = Object.create(null);
        allErrorLogs.forEach(function(e) { typeCounts[e.type] = (typeCounts[e.type] || 0) + 1; });
        var types = Object.keys(typeCounts).sort(function(a, b) { return typeCounts[b] - typeCounts[a]; });

        var h = '<div class="stats-row">';
        h += '<div class="stat-box"><div class="val">' + allErrorLogs.length + '</div><div class="lbl">总错误数</div></div>';
        h += '<div class="stat-box"><div class="val">' + types.length + '</div><div class="lbl">错误类型</div></div>';
        h += '</div>';

        h += '<div class="card"><h3>🐛 前端错误日志（保留30天）</h3>';
        h += '<div class="filter-chips" style="margin-bottom:10px;">';
        h += '<span class="filter-chip' + (errorLogTypeFilter === 'all' ? ' active' : '') + '" onclick="window.setErrorLogTypeFilter(\'all\')">全部</span>';
        types.slice(0, 8).forEach(function(t) {
            var label = t === 'js_error' ? 'JS错误' : (t === 'unhandled_rejection' ? 'Promise异常' : (t === 'fetch_error' ? '请求失败' : (t === 'img_error' ? '图片失败' : (t === 'blank_page' ? '白屏' : t))));
            h += '<span class="filter-chip' + (errorLogTypeFilter === t ? ' active' : '') + '" onclick="window.setErrorLogTypeFilter(\'' + safeJsStr(t) + '\')">' + escapeHtml(label) + ' (' + typeCounts[t] + ')</span>';
        });
        h += '</div>';

        if (!errors.length) {
            h += '<div class="empty">暂无错误记录</div>';
        } else {
            h += '<div class="table-wrap"><table><thead><tr><th>时间</th><th>类型</th><th>消息</th><th>页面</th></tr></thead><tbody>';
            errors.forEach(function(e) {
                var typeLabel = e.type === 'js_error' ? 'JS错误' : (e.type === 'unhandled_rejection' ? 'Promise异常' : (e.type === 'fetch_error' ? '请求失败' : (e.type === 'img_error' ? '图片失败' : (e.type === 'blank_page' ? '白屏' : e.type))));
                h += '<tr><td>' + escapeHtml(formatTime(e.created_at || e.timestamp)) + '</td><td><span class="badge badge-red">' + escapeHtml(typeLabel) + '</span></td><td style="max-width:300px;white-space:normal;word-break:break-word;">' + escapeHtml(e.message || '-') + '</td><td style="max-width:200px;white-space:normal;word-break:break-word;font-size:10px;">' + escapeHtml(e.url || '-') + '</td></tr>';
            });
            h += '</tbody></table></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    };

    window.closeAdminDetailModal = function() {
        _adminDetailGeneration++;
        if (_adminDetailAbortController) _adminDetailAbortController.abort();
        _adminDetailAbortController = null;
        var overlay = document.getElementById('detailModal');
        if (overlay) { overlay.classList.remove('active'); overlay.innerHTML = ''; }
        if (overlay) releaseAdminDialog(overlay);
    };

    function showModal(title, contentHtml) {
        var overlay = document.getElementById('detailModal');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'detailModal';
            overlay.className = 'modal-overlay admin-detail-overlay';
            document.body.appendChild(overlay);
        }

        overlay.onclick = function(e) {
            if (e.target === overlay) {
                window.closeAdminDetailModal();
            }
        };

        overlay.innerHTML =
            '<div class="modal-dialog admin-detail-dialog" onclick="event.stopPropagation()">' +
                '<div class="admin-detail-head">' +
                    '<h3>' + escapeHtml(String(title || '')) + '</h3>' +
                    '<button class="admin-detail-close" aria-label="关闭用户详情" onclick="window.closeAdminDetailModal()">&times;</button>' +
                '</div>' +
                '<div class="admin-detail-body">' + contentHtml + '</div>' +
            '</div>';

        overlay.classList.add('active');
        openAdminDialog(overlay, window.closeAdminDetailModal, String(title || '用户详情'));
    }


    function bindAdminGpsHistory(userName,firstPage){
        var host=document.getElementById('adminGpsHistoryRows'),more=document.getElementById('adminGpsHistoryMore'),error=document.getElementById('adminGpsHistoryError');if(!host||!more)return;
        var cursor=null,busy=false,seen=new Map(),polls=0;
        function paint(body,refresh){
            var retained=new Set((body.items||[]).map(function(row){return row.id;}));seen.forEach(function(previous,id){if(!retained.has(id)){previous.line.remove();seen.delete(id);}});
            (body.items||[]).forEach(function(row){var previous=seen.get(row.id);var line=document.createElement('div');line.style.cssText='padding:8px 0;border-bottom:1px solid rgba(148,163,184,.12);font-size:12px;';
                var lat=Number(row.latitude),lng=Number(row.longitude),link=document.createElement('a');link.target='_blank';link.rel='noopener noreferrer';link.href='https://uri.amap.com/marker?position='+encodeURIComponent(lng+','+lat)+'&name='+encodeURIComponent('用户定位')+'&coordinate=wgs84&callnative=1&src=xtj';link.textContent=String(row.latitude)+', '+String(row.longitude);line.appendChild(link);
                var detail=document.createElement('span');detail.textContent=' · '+(row.accuracy_m==null?'精度未提供':'精度 '+Math.round(row.accuracy_m)+' 米')+' · '+formatTime(row.captured_at)+' · '+(row.capture_reason==='post_location'?'发布帖子定位':row.capture_reason==='legacy_retained'?'保留历史':row.capture_reason||'主动定位')+' · '+(row.resolved_address|| (row.resolution_status==='failed'?'地址解析失败':'地址解析中'));line.appendChild(detail);
                if(row.resolution_status!=='resolved'){var retry=document.createElement('button');retry.type='button';retry.textContent='重新解析';retry.style.cssText='min-height:44px;padding:0 8px;border:0;background:none;color:var(--primary)';retry.onclick=function(){window.adminReResolveLocation(userName,'',row.id);};line.appendChild(retry);}
                var latest=document.getElementById('adminGpsLatestStatus');if(latest&&latest.dataset.locationId===row.id){latest.textContent=row.resolved_address||(row.resolution_status==='failed'?'解析失败':'解析中');}
                if(previous)previous.line.remove();host.appendChild(line);seen.set(row.id,{line:line,pending:row.resolution_status==='pending'});
            });if(!refresh){cursor=body.next_cursor;more.hidden=!body.has_more;}more.textContent='加载更多';error.textContent='';
        }
        async function load(){if(busy||!host.isConnected)return;busy=true;more.disabled=true;try{var body=await apiCall('GET','/admin/user-location-history?user_name='+encodeURIComponent(userName)+(cursor?'&cursor='+encodeURIComponent(cursor):''));if(host.isConnected)paint(body);}catch(e){if(host.isConnected){error.textContent=e.message||'读取失败，请重试';more.hidden=false;}}finally{busy=false;more.disabled=false;}}
        more.onclick=load;if(firstPage)paint(firstPage);else load();
        async function poll(){var modal=host.closest('.modal-overlay');if(!host.isConnected||document.getElementById('adminGpsHistoryRows')!==host||(modal&&!modal.classList.contains('active'))||polls++>=12)return;
            if(Array.from(seen.values()).some(function(row){return row.pending;})){try{var body=await apiCall('GET','/admin/user-location-history?user_name='+encodeURIComponent(userName));if(host.isConnected&&document.getElementById('adminGpsHistoryRows')===host)paint(body,true);}catch(e){/* Keep existing evidence during transient failures. */}}
            if(Array.from(seen.values()).some(function(row){return row.pending;}))setTimeout(poll,10000);
        }
        setTimeout(poll,10000);
    }

    async function bindAdminFlashLimits(userName){
        var host=document.getElementById('adminFlashLimits');if(!host)return;
        try{var body=await apiCall('GET','/admin/flash-photos?user_name='+encodeURIComponent(userName));if(document.getElementById('adminFlashLimits')!==host)return;var q=body&&body.quota||null,s=body&&body.settings;
            if(!q||q.ok===false||q.limit===undefined){host.innerHTML='<h4>闪图额度</h4><p>该账号暂不可配置闪图额度</p>';return;}
            host.innerHTML='<h4>闪图额度</h4><p>今日 '+escapeHtml(String(q.used||0))+' / '+escapeHtml(q.limit<0?'不限':String(q.limit))+' 张 · '+(q.is_pro?'Pro':'普通用户')+'</p><label>个人每日额度（留空沿用统一设置，-1 不限）<input id="adminFlashUserLimit" type="number" min="-1" max="10000" value="'+(q.override==null?'':escapeHtml(String(q.override)))+'"></label><label><input id="adminFlashPro" type="checkbox" '+(q.is_pro?'checked':'')+'> Pro 会员（与站内 Pro 共用）</label><button id="adminFlashUserSave">保存个人设置</button><details><summary>统一每日额度</summary><label>普通用户<input id="adminFlashFree" type="number" min="0" max="10000" value="'+s.free_daily+'"></label><label>Pro 用户<input id="adminFlashProDefault" type="number" min="0" max="10000" value="'+s.pro_daily+'"></label><label><input id="adminFlashApplyAll" type="checkbox">覆盖所有个人额度，所有账号（包括管理员）统一使用普通额度</label><button id="adminFlashDefaultSave">保存统一设置</button><p>个人自定义额度优先；清空个人额度后采用统一设置。每日北京时间零点重置。</p></details>';
            host.querySelector('#adminFlashUserSave').onclick=async function(){try{var value=host.querySelector('#adminFlashUserLimit').value,pro=host.querySelector('#adminFlashPro').checked;var params={user_name:userName,daily_limit:value===''?null:Number(value)};if(pro!==!!q.is_pro)params.pro=pro;await apiCall('POST','/admin/flash-photos',params);showToast('闪图设置已保存','success');await bindAdminFlashLimits(userName);}catch(e){showToast(e.message,'error');}};
            host.querySelector('#adminFlashDefaultSave').onclick=async function(){try{await apiCall('POST','/admin/flash-photos',{free_daily:Number(host.querySelector('#adminFlashFree').value),pro_daily:Number(host.querySelector('#adminFlashProDefault').value),apply_all:host.querySelector('#adminFlashApplyAll').checked});showToast('统一额度已保存','success');await bindAdminFlashLimits(userName);}catch(e){showToast(e.message,'error');}};
        }catch(e){if(host.isConnected)host.querySelector('p').textContent='额度读取失败，请重新打开详情重试';}
    }

    window.showUserDetailModal = async function(userName) {
        window.closeAdminDetailModal();
        var detailGeneration = _adminDetailGeneration;
        var sessionGeneration = _adminSessionGeneration;
        var detailController = new AbortController();
        _adminDetailAbortController = detailController;
        function isCurrentDetail() {
            return detailGeneration === _adminDetailGeneration && sessionGeneration === _adminSessionGeneration && !detailController.signal.aborted;
        }
        // Find user info
        var userObj = null;
        for (var i = 0; i < allUsers.length; i++) {
            if (allUsers[i].name === userName) { userObj = allUsers[i]; break; }
        }
        showModal('用户详情', '<div class="empty">正在加载用户授权数据…</div>');
        var apiFailed = false;
        var apiErrorText = '';
        var gpsFirstPage = null;
        var detailResults = await Promise.allSettled([
            apiCall('GET', '/admin/user-data?user_name=' + encodeURIComponent(userName), null, { signal: detailController.signal }),
            apiCall('GET', '/admin/user-location-history?user_name=' + encodeURIComponent(userName), null, { signal: detailController.signal })
        ]);
        if (!isCurrentDetail()) return;
        if (detailResults[0].status === 'fulfilled') {
            var sensitive = detailResults[0].value || {};
            if (userObj) userObj.info = mergeAdminUserInfo(userObj.info, sensitive.info || {});
            else {
                // userObj 不在 allUsers 中（例如搜索了不在当前页的用户），构建临时对象
                userObj = { name: userName, info: sensitive.info || {} };
                allUsers.push(userObj);
            }
            allLoginEvents = (sensitive.login_events || []).concat(allLoginEvents.filter(function(row) { return row.user_name !== userName; }));
            allBehaviorEvents = (sensitive.behavior_events || []).concat(allBehaviorEvents.filter(function(row) { return row.user_name !== userName; }));
        } else {
            var error = detailResults[0].reason;
            apiFailed = true;
            apiErrorText = error && error.message ? error.message : '接口请求失败';
            showToast('授权数据加载失败：' + apiErrorText + '，显示缓存摘要', 'error');
            if (!userObj) userObj = { name: userName, info: {} };
        }
        var userInfo = (userObj && userObj.info) || {};
        if (detailResults[1].status === 'fulfilled' && detailResults[1].value) {
            gpsFirstPage = detailResults[1].value;
            if (gpsFirstPage.items && gpsFirstPage.items.length) {
                userInfo = Object.assign({}, userInfo, { last_precise_location: gpsFirstPage.items[0], precise_location_history: gpsFirstPage.items });
            }
        }
        if (!isCurrentDetail()) return;
        var stats = getUserActivityStats(userName);
        var flags = getUserStateFlags(userName);

        // Get login events for this user
        var userEvents = allLoginEvents.filter(function(ev) { return ev.user_name === userName; })
            .map(function(ev) {
                var info = {};
                try { info = JSON.parse(ev.content || '{}'); } catch(e) {}
                return { raw: ev, info: info };
            }).sort(function(a, b) {
                return toAdminTimeMs((b.info && b.info.login_at) || (b.raw && b.raw.created_at))
                     - toAdminTimeMs((a.info && a.info.login_at) || (a.raw && a.raw.created_at));
            });

        // Get fingerprint from latest event
        var latestFp = {};
        for (var j = 0; j < userEvents.length; j++) {
            if (userEvents[j].info.browser_fingerprint_hash || userEvents[j].info.canvas_fingerprint_hash) {
                latestFp = userEvents[j].info;
                break;
            }
        }

        // Get security alerts
        var userAlerts = allSecurityAlerts.filter(function(a) {
            return a.user_name === userName || (a.related_users && a.related_users.indexOf(userName) >= 0);
        }).slice(0, 10);

        // Get bans/mutes
        var userBans = bansData.filter(function(b) { return b.user_name === userName; });
        var userMutes = mutesData.filter(function(m) { return m.user_name === userName; });

        // Build modal HTML
        var html = '<div class="admin-user-detail-content">';
        html += '<h2 style="margin-top:0;">' + escapeHtml(userName) + '</h2>';
        html += buildUserTagMarkup(flags) + '<br><br>';

        if (apiFailed) {
            html += '<div style="background:rgba(239,68,68,0.12);border:1px solid rgba(239,68,68,0.3);border-radius:8px;padding:8px 12px;margin-bottom:12px;font-size:12px;color:var(--danger);">';
            html += '&#9888; 授权数据加载失败（' + escapeHtml(apiErrorText) + '），以下显示可能为缓存数据。';
            html += ' <button onclick="showUserDetailModal(\'' + safeJsStr(userName) + '\');return false;" style="font-size:11px;padding:2px 8px;background:var(--primary);color:#fff;border:none;border-radius:4px;cursor:pointer;">重试</button>';
            html += '</div>';
        }

        // 从最新登录事件回填信息（userInfo 可能为空）
        var latestEvent = adminLatestLoginEvent(allLoginEvents.filter(function(row){return row.user_name === userName;}));
        var ipSnapshot = window.XtjIpLocation.ipSnapshot(userInfo,latestEvent);
        var fallbackVisit = userInfo.last_visit || latestEvent.login_at || latestEvent.created_at || '';
        var fallbackIp = ipSnapshot.ip;
        var fallbackLocation = ipSnapshot.location;
        var fallbackDevice = ipSnapshot.source === 'user_info' ? userInfo.last_device || '' : ((latestEvent.device_type || '') + ' · ' + (latestEvent.os || '') + ' · ' + (latestEvent.browser || ''));

        // Basic info grid
        html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(280px,1fr));gap:10px;margin-bottom:16px;">';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">注册时间</span><br>' + escapeHtml(getAdminUserEffectiveRegTime(userInfo) ? formatTime(getAdminUserEffectiveRegTime(userInfo)) : '-') + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">最近登录</span><br>' + escapeHtml(ipSnapshot.at ? formatTime(ipSnapshot.at) : '-') + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">最近访问</span><br>' + escapeHtml(fallbackVisit ? formatTime(fallbackVisit) : '-') + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">最近IP</span><br>' + escapeHtml(fallbackIp || '-') + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">IP 粗略地区</span><br>' + escapeHtml(adminFormatLocation(fallbackLocation) || '暂未解析') + ' <span style="font-size:10px;color:var(--text-muted);">（IP 推测）</span>';
        if (fallbackIp) {
            html += ' <button onclick="adminReResolveIp(\'' + safeJsStr(userName) + '\');return false;" style="font-size:10px;padding:2px 6px;background:var(--primary);color:#fff;border:none;border-radius:3px;cursor:pointer;margin-left:4px;">重新解析IP</button>';
        }
        html += '</div>';
        if (fallbackLocation && Array.isArray(fallbackLocation.providers)) {
            html += '<div><span style="font-size:11px;color:var(--text-muted);">IP 地区来源 / 查询时间</span><br>' + escapeHtml(fallbackLocation.providers.join('、')) + ' · ' + escapeHtml(formatTime(fallbackLocation.resolved_at)) + '</div>';
        }
        html += '<div><span style="font-size:11px;color:var(--text-muted);">最近设备</span><br>' + escapeHtml(fallbackDevice.slice(0, 40)) + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">设备ID</span><br><span style="font-size:11px;font-family:monospace;">' + escapeHtml((userInfo.last_device_id || (userEvents[0] && userEvents[0].info.device_id) || '-').slice(0, 16)) + '...</span></div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">浏览器指纹</span><br><span style="font-size:11px;font-family:monospace;">' + (latestFp.browser_fingerprint_hash ? escapeHtml(latestFp.browser_fingerprint_hash.slice(0, 16)) + '...' : '-') + '</span></div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">Canvas指纹</span><br><span style="font-size:11px;font-family:monospace;">' + (latestFp.canvas_fingerprint_hash ? escapeHtml(latestFp.canvas_fingerprint_hash.slice(0, 16)) + '...' : '-') + '</span></div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">WebGL指纹</span><br><span style="font-size:11px;font-family:monospace;">' + (latestFp.webgl_fingerprint_hash ? escapeHtml(latestFp.webgl_fingerprint_hash.slice(0, 16)) + '...' : '-') + '</span></div>';
        if (latestFp.webgl_meta) {
            html += '<div><span style="font-size:11px;color:var(--text-muted);">GPU</span><br><span style="font-size:10px;font-family:monospace;word-break:break-all;">' + escapeHtml((latestFp.webgl_meta.gpu_renderer || '').slice(0, 40)) + '</span></div>';
        }
        var detailAsn = latestFp.asn_info || latestEvent.asn_info || (fallbackLocation && typeof fallbackLocation === 'object' ? fallbackLocation : null);
        var detailIspText = detailAsn ? String(detailAsn.isp || detailAsn.org || '').trim() : '';
        if (detailIspText || (detailAsn && detailAsn.asn)) {
            var asnBadge = '';
            if (detailAsn.is_proxy) asnBadge += ' <span style="color:var(--warning);">[代理]</span>';
            if (detailAsn.is_vpn) asnBadge += ' <span style="color:var(--danger);">[VPN]</span>';
            if (detailAsn.is_tor) asnBadge += ' <span style="color:var(--danger);">[Tor]</span>';
            if (detailAsn.is_hosting) asnBadge += ' <span style="color:var(--danger);">[机房]</span>';
            html += '<div><span style="font-size:11px;color:var(--text-muted);">运营商 / ASN</span><br><span style="font-size:11px;">' + escapeHtml([detailIspText.slice(0, 30), detailAsn.asn ? ('AS' + String(detailAsn.asn).replace(/^AS/i, '')) : ''].filter(Boolean).join(' · ')) + asnBadge + '</span></div>';
        }
        if (latestFp.webrtc_local_ips && latestFp.webrtc_local_ips.length) {
            html += '<div><span style="font-size:11px;color:var(--text-muted);">内网IP</span><br><span style="font-size:10px;font-family:monospace;">' + escapeHtml(latestFp.webrtc_local_ips.slice(0, 3).join(', ')) + '</span></div>';
        }
        var latestDeviceMeta = Object.assign({},latestEvent.device_meta || latestEvent,userInfo.browser_context || {});
        var latestNetwork = latestDeviceMeta.network || {};
        var screenText = latestDeviceMeta.screen_width && latestDeviceMeta.screen_height
            ? latestDeviceMeta.screen_width + '×' + latestDeviceMeta.screen_height + (latestDeviceMeta.device_pixel_ratio ? ' @' + latestDeviceMeta.device_pixel_ratio + 'x' : '') : '-';
        var networkText = [latestNetwork.effective_type, latestNetwork.downlink_mbps != null ? latestNetwork.downlink_mbps + ' Mbps' : '', latestNetwork.rtt_ms != null ? latestNetwork.rtt_ms + ' ms' : '', latestNetwork.save_data ? '省流量' : ''].filter(Boolean).join(' · ') || (latestNetwork.supported===false?'浏览器未提供网络类型':'暂未收到');
        html += '<div><span style="font-size:11px;color:var(--text-muted);">屏幕</span><br>' + escapeHtml(screenText) + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">网络</span><br>' + escapeHtml(networkText) + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">语言 / 时区</span><br>' + escapeHtml([latestDeviceMeta.language || '-', latestDeviceMeta.timezone || '-'].join(' · ')) + '</div>';
        html += '<div><span style="font-size:11px;color:var(--text-muted);">硬件</span><br>' + escapeHtml([latestDeviceMeta.hardware_concurrency ? latestDeviceMeta.hardware_concurrency + ' 线程' : '-', latestDeviceMeta.device_memory_gb ? latestDeviceMeta.device_memory_gb + ' GB' : '-'].join(' · ')) + '</div>';
        if (latestDeviceMeta.user_agent || latestEvent.user_agent) {
            html += '<div style="grid-column:1/-1;"><span style="font-size:11px;color:var(--text-muted);">User-Agent</span><br><span style="font-size:10px;word-break:break-all;">' + escapeHtml(String(latestDeviceMeta.user_agent || latestEvent.user_agent).slice(0, 500)) + '</span></div>';
        }
        html += '</div>';

        // ========== 用户授权 GPS 精确定位 ==========
        var lastPrecise = userInfo.last_precise_location || null;
        var locationHistory = Array.isArray(userInfo.precise_location_history) ? userInfo.precise_location_history.slice() : [];
        if (!locationHistory.length && lastPrecise) locationHistory.push(lastPrecise);
        locationHistory = locationHistory.filter(function(location) {
            return location && Number.isFinite(Number(location.latitude)) && Number.isFinite(Number(location.longitude));
        }).sort(function(a, b) { return toAdminTimeMs(b.captured_at || b.received_at) - toAdminTimeMs(a.captured_at || a.received_at); });

        html += '<section id="adminFlashLimits"><h4>闪图额度</h4><p>正在读取额度…</p></section>';
        html += '<h4 style="margin:12px 0 8px;">用户授权 GPS 精确定位</h4>';
        html += '<div style="background:rgba(255,255,255,0.04);border-radius:10px;padding:12px;margin-bottom:12px;">';

        if (!lastPrecise && !locationHistory.length) {
            // 从未授权
            html += '<div style="color:var(--text-muted);font-size:12px;">从未授权 GPS 定位</div>';
        } else {
            // 显示最新定位详情
            var latestLoc = locationHistory.length > 0 ? locationHistory[0] : lastPrecise;
            var latitude = Number(latestLoc.latitude);
            var longitude = Number(latestLoc.longitude);
            var accuracyM = latestLoc.accuracy_m == null ? null : Math.round(Number(latestLoc.accuracy_m));
            var capturedAt = latestLoc.captured_at || '';
            var receivedAt = latestLoc.received_at || '';
            var resolutionStatus = latestLoc.resolution_status || 'pending';
            var resolvedAddress = latestLoc.resolved_address || null;
            var resolveError = latestLoc.resolve_error || null;
            var resolvedAt = latestLoc.resolved_at || null;
            var pageLoadId = latestLoc.page_load_id || '';
            var captureReason = latestLoc.capture_reason || '';
            // 国内直连 openstreetmap.org 基本打不开（地图瓦片被墙/极慢），
            // 改用高德 URI：手机可直接唤起高德 App，桌面打开网页版；coordinate=wgs84 让它自行纠偏。
            var mapUrl = 'https://uri.amap.com/marker?position=' + encodeURIComponent(longitude + ',' + latitude) + '&name=' + encodeURIComponent('用户定位') + '&coordinate=wgs84&callnative=1&src=xtj';

            html += '<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(180px,1fr));gap:8px;font-size:12px;">';
            html += '<div><span style="color:var(--text-muted);">纬度</span><br>' + escapeHtml(String(latestLoc.latitude)) + '</div>';
            html += '<div><span style="color:var(--text-muted);">经度</span><br>' + escapeHtml(String(latestLoc.longitude)) + '</div>';
            html += '<div><span style="color:var(--text-muted);">精度</span><br>' + (accuracyM===null?'未提供':escapeHtml(String(accuracyM))+' 米') + '</div>';
            html += '<div><span style="color:var(--text-muted);">采集时间</span><br>' + escapeHtml(capturedAt ? formatTime(capturedAt) : '-') + '</div>';
            html += '<div><span style="color:var(--text-muted);">接收时间</span><br>' + escapeHtml(receivedAt ? formatTime(receivedAt) : '-') + '</div>';
            if (captureReason) {
                var reasonLabel = captureReason === 'post_location' ? '发布帖子定位' : captureReason === 'legacy_retained' ? '保留历史' : captureReason === 'login' ? '登录时' : (captureReason === 'register' ? '注册时' : (captureReason === 'page_refresh' ? '刷新时' : escapeHtml(captureReason)));
                html += '<div><span style="color:var(--text-muted);">触发场景</span><br>' + reasonLabel + '</div>';
            }
            html += '<div><span style="color:var(--text-muted);">地址解析</span><br><span id="adminGpsLatestStatus" data-location-id="'+escapeHtml(latestLoc.id||'')+'">';
            if (resolutionStatus === 'resolved' && resolvedAddress) {
                html += '<span style="color:var(--success);">已解析</span> · ' + escapeHtml(String(resolvedAddress));
            } else if (resolutionStatus === 'pending') {
                html += '<span style="color:var(--warning);">解析中</span>';
            } else if (resolutionStatus === 'failed') {
                html += '<span style="color:var(--danger);">解析失败</span>';
                if (resolveError) html += ' · ' + escapeHtml(String(resolveError));
            } else {
                html += '<span style="color:var(--text-muted);">未知</span>';
            }
            html += '</span></div>';
            if (resolutionStatus !== 'resolved' && (latestLoc.id||latestLoc.page_load_id)) {
                html += '<div><span style="color:var(--text-muted);">操作</span><br><button onclick="adminReResolveLocation(\'' + safeJsStr(userName) + '\',\'' + safeJsStr(latestLoc.page_load_id || '') + '\',\'' + safeJsStr(latestLoc.id || '') + '\');return false;" style="font-size:11px;padding:3px 10px;background:var(--primary);color:#fff;border:none;border-radius:4px;cursor:pointer;">重新解析</button></div>';
            }
            if (pageLoadId) {
                html += '<div><span style="color:var(--text-muted);">Page ID</span><br><span style="font-size:10px;font-family:monospace;">' + escapeHtml(pageLoadId.slice(0, 20)) + '</span></div>';
            }
            html += '</div>';
            html += '<div style="margin-top:8px;"><a href="' + escapeHtml(mapUrl) + '" target="_blank" rel="noopener noreferrer" style="font-size:12px;color:var(--primary);">在地图查看</a></div>';
        }
        html += '</div>';

        html += '<section><h4 style="margin:12px 0 8px;">最近 50 条 GPS 定位历史</h4><div id="adminGpsHistoryRows" style="max-height:260px;overflow:auto;"></div><button type="button" id="adminGpsHistoryMore" style="background:none;border:0;min-height:44px;">加载记录</button><span id="adminGpsHistoryError" role="status"></span></section>';

        var behaviorRows = allBehaviorEvents.filter(function(row) { return row.user_name === userName; }).slice(0, 20);
        if (behaviorRows.length) {
            var behaviorItems = [];
            behaviorRows.forEach(function(row) {
                try {
                    var parsedBehavior = JSON.parse(row.content || '{}');
                    (parsedBehavior.events || []).forEach(function(event) { behaviorItems.push(event); });
                } catch (e) {}
            });
            behaviorItems.sort(function(a, b) { return toAdminTimeMs(b.at) - toAdminTimeMs(a.at); });
            html += '<h4 style="margin:12px 0 8px;">最近用户行为</h4><div style="max-height:180px;overflow:auto;font-size:11px;">';
            behaviorItems.slice(0, 50).forEach(function(event) {
                var typeLabel = formatBehaviorType(event.type);
                var targetLabel = event.authority==='server_action'?formatBehaviorType(event.target):formatBehaviorTarget(event.type, event.target);
                if(event.authority==='server_action')targetLabel+=' · 服务端 · HTTP '+String(event.status)+' · IP '+String(event.ip||'未知')+'（'+String(event.ip_source||'未知')+'）';
                html += '<div style="padding:4px 0;border-bottom:1px solid rgba(148,163,184,.12);"><span style="color:var(--text-muted);">' + escapeHtml(formatTime(event.at || '')) + '</span> · ' + escapeHtml(typeLabel) + ' · ' + escapeHtml(targetLabel) + '</div>';
            });
            html += '</div>';
        }

        // Activity stats
        html += '<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:16px;padding:10px;background:rgba(255,255,255,0.05);border-radius:10px;">';
        html += '<div style="text-align:center;"><div style="font-size:20px;font-weight:700;">' + stats.posts + '</div><div style="font-size:10px;color:var(--text-muted);">帖子</div></div>';
        html += '<div style="text-align:center;"><div style="font-size:20px;font-weight:700;">' + stats.likes + '</div><div style="font-size:10px;color:var(--text-muted);">点赞</div></div>';
        html += '<div style="text-align:center;"><div style="font-size:20px;font-weight:700;">' + stats.comments + '</div><div style="font-size:10px;color:var(--text-muted);">评论</div></div>';
        html += '<div style="text-align:center;"><div style="font-size:20px;font-weight:700;">' + (stats.photos || 0) + '</div><div style="font-size:10px;color:var(--text-muted);">照片</div></div>';
        html += '</div>';

        // Login records (recent 10)
        html += '<h4 style="margin-bottom:8px;">最近登录记录</h4>';
        if (userEvents.length === 0) {
            html += '<div class="empty">暂无登录记录</div>';
        } else {
            html += '<div style="margin-bottom:12px;"><table style="width:100%;font-size:11px;border-collapse:collapse;">';
            html += '<thead><tr style="border-bottom:1px solid rgba(0,0,0,0.1);"><th style="padding:4px 6px;text-align:left;">时间</th><th style="padding:4px 6px;text-align:left;">来源</th><th style="padding:4px 6px;text-align:left;">设备</th><th style="padding:4px 6px;text-align:left;">疑似型号</th><th style="padding:4px 6px;text-align:left;">IP</th><th style="padding:4px 6px;text-align:left;">地区</th></tr></thead><tbody>';
            var sourceLabelsV2 = { 'login_success': '登录', 'page_visit': '访问', 'register_success': '注册', 'admin_login': '管理' };
            userEvents.slice(0, 10).forEach(function(ev) {
                var lt = ev.info.login_at || (ev.raw && ev.raw.created_at) || '';
                var vm = getLoginRecordModelText(ev.info);
                html += '<tr style="border-bottom:1px solid rgba(0,0,0,0.03);">';
                html += '<td style="padding:4px 6px;">' + (lt ? escapeHtml(formatTime(lt)) : '-') + '</td>';
                html += '<td style="padding:4px 6px;">' + escapeHtml(sourceLabelsV2[ev.info.source] || ev.info.source || '-') + '</td>';
                html += '<td style="padding:4px 6px;">' + escapeHtml(((ev.info.device_type || '') + ' ' + (ev.info.os || '')).slice(0, 20)) + '</td>';
                html += '<td style="padding:4px 6px;">' + escapeHtml(vm) + '</td>';
                html += '<td style="padding:4px 6px;">' + escapeHtml(ev.info.ip || '-') + '</td>';
                var evLocV2 = ev.info.ip_location;
                html += '<td style="padding:4px 6px;">' + escapeHtml(evLocV2 ? adminFormatLocation(evLocV2) : '未记录') + '</td>';
                html += '</tr>';
            });
            html += '</tbody></table></div>';
        }

        // Ban/Mute history
        if (userBans.length > 0 || userMutes.length > 0) {
            html += '<h4 style="margin-bottom:8px;">处罚历史</h4>';
            html += '<div style="font-size:11px;">';
            userBans.forEach(function(b) {
                var banLive = isModerationActive(b);
                var banStatus = banLive ? '<span style="color:var(--danger);">生效中</span>' : (b.is_active ? '已过期' : '已解除');
                html += '<div style="padding:2px 0;">🔒 封禁: ' + escapeHtml(b.ban_reason || b.reason || '无原因') + ' | ' + escapeHtml(formatTime(b.banned_at || b.created_at)) + ' | ' + banStatus + '</div>';
            });
            userMutes.forEach(function(m) {
                var muteLive = isModerationActive(m);
                var muteStatus = muteLive ? '<span style="color:#f59e0b;">生效中</span>' : (m.is_active ? '已过期' : '已解除');
                html += '<div style="padding:2px 0;">🤐 禁言: ' + escapeHtml(m.reason || '无原因') + ' | ' + escapeHtml(formatTime(m.created_at)) + ' | ' + muteStatus + '</div>';
            });
            html += '</div>';
        }

        html += '</div>';

        // Show in modal
        showModal('用户详情', html);
        bindAdminGpsHistory(userName,gpsFirstPage);
        bindAdminFlashLimits(userName);
    };

    // 管理员手动重新解析 GPS 地址
    window.adminReResolveLocation = async function(userName, pageLoadId, locationId) {
        try {
            showToast('正在重新解析地址…', 'info');
            var res = await apiCall('POST', '/admin/user/resolve-location', {
                user_name: userName,
                page_load_id: pageLoadId || '',
                location_id: locationId || ''
            });
            if (res && res.ok) {
                showToast('地址解析成功：' + (res.address || '已更新'), 'success');
                // 刷新用户详情
                if (typeof showUserDetailModal === 'function') {
                    await showUserDetailModal(userName);
                }
            } else {
                showToast('解析失败：' + ((res && res.error) || '未知错误'), 'error');
            }
        } catch (e) {
            showToast('解析请求失败：' + (e.message || '网络错误'), 'error');
        }
    };

    // 管理员手动重新解析用户 IP 地区
    window.adminReResolveIp = async function(userName) {
        try {
            showToast('正在重新解析 IP 地区…', 'info');
            var res = await apiCall('POST', '/admin/user/resolve-ip', {
                user_name: userName
            });
            if (res && res.ok) {
                showToast('IP 登录记录解析成功：' + (res.location && res.location.text || '已更新')+(res.current_updated===false?'（最新登录已变化，未覆盖当前资料）':''), 'success');
                adminTabDataLoaded.users = false;
                adminTabDataLoaded.logins = false;
                adminTabDataLoaded['login-events'] = false;
                if (typeof showUserDetailModal === 'function') {
                    await showUserDetailModal(userName);
                }
                if (currentTab === 'users') {
                    loadTabDataIfNeeded('users').then(function() {
                        if (currentTab === 'users') renderTab('users');
                    }).catch(function() {});
                }
            } else {
                showToast('IP 解析失败：' + ((res && res.error) || '未知错误'), 'error');
            }
        } catch (e) {
            var diags = (e && Array.isArray(e.diagnostics)) ? e.diagnostics : (e && e.data && Array.isArray(e.data.diagnostics) ? e.data.diagnostics : []);
            var diagText = diags.length
                ? '（' + diags.map(function(d) { return (d.provider || '?') + ':' + (d.error_code || d.http_status || '?'); }).join(', ') + '）'
                : '';
            showToast('IP 解析请求失败：' + (e.message || '网络错误') + diagText, 'error');
        }
    };

    // ===================== 邮件通知标签页 =====================
    window.renderEmailTab = function(el) {
        el.innerHTML = '<div class="email-section card"><h3>📧 邮件通知</h3>' +
            '<p style="font-size:13px;color:var(--text-muted);margin-bottom:12px;">选择收件人，编辑邮件内容后发送。支持批量发送和单独发送。标题和内容会自动保存草稿，切换页面不会丢失。</p>' +
            '<div id="emailDraftBar" style="display:none;padding:8px 12px;background:rgba(251,191,36,0.12);border:1px solid rgba(251,191,36,0.3);border-radius:8px;margin-bottom:10px;font-size:13px;align-items:center;gap:8px;">' +
            '💾 你有未发送的草稿 <button class="btn-sm" onclick="emailRestoreDraft()" style="margin-left:8px;">恢复草稿</button>' +
            '<button class="btn-sm" onclick="emailClearDraft()" style="margin-left:4px;">放弃</button></div>' +
            '<div id="emailUserListWrap"><div class="empty">正在加载用户列表...</div></div>' +
            '<div id="emailFormWrap" style="display:none;">' +
            '<div class="batch-bar">' +
            '<button class="btn-sm" onclick="emailToggleAll()">全选/反选</button>' +
            '<span style="font-size:12px;color:var(--text-muted);" id="emailSelectedCount">已选 0 人</span>' +
            '<span style="font-size:12px;color:var(--text-muted);" id="emailTotalCount"></span>' +
            '</div>' +
            '<div class="form-group" style="margin-bottom:8px;">' +
            '<label style="display:flex;align-items:center;gap:6px;">手动输入邮箱</label>' +
            '<div style="display:flex;gap:6px;">' +
            '<textarea id="emailManualInp" rows="2" placeholder="输入邮箱地址" style="flex:1;padding:8px 10px;border-radius:8px;border:1px solid var(--input-border);background:var(--input-bg);color:var(--text);font-size:13px;outline:none;resize:none;"></textarea>' +
            '<button class="btn-sm" onclick="emailAddManual()" style="align-self:flex-end;">添加</button>' +
            '</div>' +
            '<div id="emailManualList" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;min-height:0;"></div>' +
            '<div id="emailSuffixList" style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px;min-height:0;"></div>' +
            '<div style="margin-top:6px;"><h4 style="font-size:13px;margin:0 0 4px 0;">📇 历史邮箱账户</h4>' +
            '<div id="emailRecipientHistory" style="display:flex;flex-wrap:wrap;gap:6px;min-height:26px;padding:4px 0 8px;">加载中...</div>' +
            '<div style="margin-top:10px;padding-top:8px;border-top:1px solid rgba(148,163,184,0.16);">' +
            '<button class="btn-sm" onclick="emailClearRecipientHistory()" style="font-size:11px;opacity:0.65;">清空历史</button>' +
            '</div></div>' +
            '</div>' +
            '<div class="form-group"><label>邮件主题</label><input id="emailSubjectInp" oninput="emailAutoSaveDraft()" placeholder="输入邮件主题" /></div>' +
            '<div class="form-group"><label>邮件内容</label><textarea id="emailContentInp" oninput="emailAutoSaveDraft()" placeholder="输入邮件内容...&#10;支持换行，发送时将转为 HTML 格式"></textarea></div>' +
            '<button class="btn-sm primary" onclick="emailSend()" id="emailSendBtn">📤 发送邮件</button>' +
            '<p id="emailPendingJob" hidden>上批发送结果尚未确认。<button type="button" class="btn-sm" onclick="emailQueryPendingJob()">查询本批次结果</button></p>' +
            '<div id="emailResult"></div>' +
            '</div></div>' +
            '<div class="card"><h4>📨 发送记录</h4><div id="emailHistoryWrap"><div class="empty" style="padding:12px;">正在加载...</div></div></div>';

        var pendingEl=document.getElementById('emailPendingJob');
        if(pendingEl){try{pendingEl.hidden=!sessionStorage.getItem('xtj_email_pending_job');}catch(_){}}
        // 检查是否有草稿
        var draftSubject = null, draftContent = null;
        try {
            draftSubject = sessionStorage.getItem('xtj_email_draft_subject');
            draftContent = sessionStorage.getItem('xtj_email_draft_content');
        } catch(e) {}
        if (draftSubject || draftContent) {
            var bar = document.getElementById('emailDraftBar');
            if (bar) bar.style.display = 'flex';
        }

        loadEmailUsers();
        loadEmailHistory();
        loadEmailRecipientHistory();
        setupEmailAutoComplete();
    };

    window.emailAutoSaveDraft = function() {
        var sub = (document.getElementById('emailSubjectInp') || {}).value || '';
        var con = (document.getElementById('emailContentInp') || {}).value || '';
        try {
            if (sub) sessionStorage.setItem('xtj_email_draft_subject', sub);
            else sessionStorage.removeItem('xtj_email_draft_subject');
            if (con) sessionStorage.setItem('xtj_email_draft_content', con);
            else sessionStorage.removeItem('xtj_email_draft_content');
            // 有草稿时显示恢复栏
            var bar = document.getElementById('emailDraftBar');
            if (bar) {
                if (sub || con) { bar.style.display = 'flex'; } else { bar.style.display = 'none'; }
            }
        } catch(e) {}
    };

    window.emailRestoreDraft = function() {
        var sub = null, con = null;
        try {
            sub = sessionStorage.getItem('xtj_email_draft_subject');
            con = sessionStorage.getItem('xtj_email_draft_content');
        } catch(e) {}
        var subInp = document.getElementById('emailSubjectInp');
        var conInp = document.getElementById('emailContentInp');
        if (subInp && sub) subInp.value = sub;
        if (conInp && con) conInp.value = con;
        emailUpdateDraftBarVisibility();
    };

    window.emailClearDraft = function() {
        try {
            sessionStorage.removeItem('xtj_email_draft_subject');
            sessionStorage.removeItem('xtj_email_draft_content');
        } catch(e) {}
        emailUpdateDraftBarVisibility();
    };

    // 清空所有已选收件人（手动输入 + 用户列表勾选）
    window.emailClearSelected = function() {
        var manualList = document.getElementById('emailManualList');
        if (manualList) manualList.innerHTML = '';
        document.querySelectorAll('.email-checkbox:checked').forEach(function(cb) { cb.checked = false; });
        emailUpdateCount();
    };

    function emailUpdateDraftBarVisibility() {
        var bar = document.getElementById('emailDraftBar');
        if (!bar) return;
        var sub = null, con = null;
        try {
            sub = sessionStorage.getItem('xtj_email_draft_subject');
            con = sessionStorage.getItem('xtj_email_draft_content');
        } catch(e) {}
        bar.style.display = (sub || con) ? 'flex' : 'none';
    }

    window.loadEmailUsers = async function() {
        var wrap = document.getElementById('emailUserListWrap');
        var formWrap = document.getElementById('emailFormWrap');
        if (!wrap) return;
        try {
            var data = await apiCall('GET', '/admin/users-with-email');
            var totalEl = document.getElementById('emailTotalCount');
            if (!data.users || data.users.length === 0) {
                wrap.innerHTML = '<div class="empty">暂无用户填写邮箱（仍可手动输入或从历史收件人选择发送）</div>';
                if (totalEl) totalEl.textContent = '共 0 人';
                if (formWrap) formWrap.style.display = 'block';
                emailUpdateCount();
                return;
            }
            var h = '<div class="user-list" id="emailUserList">';
            data.users.forEach(function(u) {
                var safeName = escapeHtml(u.user_name);
                var safeEmail = escapeHtml(u.email);
                h += '<label class="user-item"><input type="checkbox" class="email-checkbox" data-email="' + safeEmail + '" data-name="' + safeName + '" />' +
                    '<span class="user-name">' + safeName + '</span>' +
                    '<span class="user-email">' + safeEmail + '</span></label>';
            });
            h += '</div>';
            wrap.innerHTML = h;
            if (totalEl) totalEl.textContent = '共 ' + data.users.length + ' 人';
            if (formWrap) formWrap.style.display = 'block';
            // 为 checkbox 添加 change 事件
            document.querySelectorAll('.email-checkbox').forEach(function(cb) {
                cb.addEventListener('change', emailUpdateCount);
            });
            emailUpdateCount();
        } catch(e) {
            wrap.innerHTML = '<div class="empty">加载失败: ' + escapeHtml(e.message) + '</div>';
            if (formWrap) formWrap.style.display = 'block';
        }
    };

    window.emailUpdateCount = function() {
        var checked = document.querySelectorAll('.email-checkbox:checked').length;
        var manualCount = document.querySelectorAll('#emailManualList .email-manual-tag').length;
        var total = checked + manualCount;
        var el = document.getElementById('emailSelectedCount');
        if (el) el.textContent = '已选 ' + total + ' 人';
    };

    // 添加手动输入的邮箱
    window.emailAddManual = function() {
        var inp = document.getElementById('emailManualInp');
        var list = document.getElementById('emailManualList');
        if (!inp || !list) return;
        var raw = inp.value.trim();
        if (!raw) { showToast('请输入邮箱地址', 'error'); return; }
        // 按换行或逗号或分号分割
        var emails = raw.split(/[\n,;，；]+/).map(function(s) { return s.trim(); }).filter(Boolean);
        var added = 0;
        emails.forEach(function(email) {
            // 简单验证邮箱格式
            if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return;
            // 查重
            var existing = list.querySelectorAll('.email-manual-tag');
            var dup = false;
            existing.forEach(function(tag) {
                if (tag.dataset.email === email) dup = true;
            });
            if (dup) return;
            var tag = document.createElement('span');
            tag.className = 'email-manual-tag';
            tag.dataset.email = email;
            tag.style.cssText = 'display:inline-flex;align-items:center;gap:4px;padding:3px 8px;background:rgba(47,109,246,0.1);border:1px solid rgba(47,109,246,0.2);border-radius:6px;font-size:11px;';
            tag.innerHTML = escapeHtml(email) + ' <span onclick="emailRemoveManual(this)" style="cursor:pointer;opacity:0.5;font-size:14px;line-height:1;">×</span>';
            list.appendChild(tag);
            added++;
        });
        inp.value = '';
        if (added === 0) { showToast('邮箱无效或已存在', 'error'); return; }
        showToast('已添加 ' + added + ' 个邮箱');
        emailUpdateCount();
    };

    window.emailRemoveManual = function(el) {
        var tag = el.parentElement;
        if (tag) tag.remove();
        emailUpdateCount();
    };

    window.emailToggleAll = function() {
        var cbs = document.querySelectorAll('.email-checkbox');
        var someUnchecked = Array.from(cbs).some(function(cb) { return !cb.checked; });
        cbs.forEach(function(cb) { cb.checked = someUnchecked; });
        emailUpdateCount();
    };

    window.emailQueryPendingJob = async function() {
        var pending;
        try{pending=JSON.parse(sessionStorage.getItem('xtj_email_pending_job') || 'null');}catch(_){}
        if(!pending)return;
        try{
            var result=await apiCall('GET','/admin/email-job/'+encodeURIComponent(pending.id),null,{allowBusinessFailure:true});
            var el=document.getElementById('emailResult');
            if(el){el.className=result.ok?'send-result success':'send-result error';el.textContent='本批次成功 '+result.sent_count+' 人，失败 '+result.failed_count+' 人，待确认 '+((result.unknown_count || 0)+(result.pending_count || 0))+' 人。';}
            if(result.status==='completed' && !result.unknown_count){
                sessionStorage.removeItem('xtj_email_pending_job');
                var sentEmails=new Set((result.recipients_detail || []).filter(function(r){return r.status==='sent';}).map(function(r){return r.email.toLowerCase();}));
                document.querySelectorAll('.email-checkbox:checked').forEach(function(cb){if(sentEmails.has(cb.dataset.email.toLowerCase()))cb.checked=false;});
                document.querySelectorAll('#emailManualList .email-manual-tag').forEach(function(tag){if(sentEmails.has(tag.dataset.email.toLowerCase()))tag.remove();});
                emailUpdateCount();loadEmailHistory();
            }
        }catch(error){
            if (error && (error.status === 404 || error.code === 'not_found')) {
                try { sessionStorage.removeItem('xtj_email_pending_job'); } catch(_) {}
                showToast('上一批次记录不存在，已解除发送锁定', 'info');
            } else {
                showToast(error.message,'error');
            }
        }
        var pendingEl=document.getElementById('emailPendingJob');if(pendingEl){try{pendingEl.hidden=!sessionStorage.getItem('xtj_email_pending_job');}catch(_){}}
    };

    window.emailSend = async function() {
        var btn = document.getElementById('emailSendBtn');
        if (btn && btn.disabled) return;
        var resultEl = document.getElementById('emailResult');
        var subject = document.getElementById('emailSubjectInp').value.trim();
        var content = document.getElementById('emailContentInp').value.trim();

        if (!subject) { showToast('请输入邮件主题'); return; }
        if (!content) { showToast('请输入邮件内容'); return; }

        var checkedCbs = document.querySelectorAll('.email-checkbox:checked');
        var manualTags = document.querySelectorAll('#emailManualList .email-manual-tag');
        if (checkedCbs.length === 0 && manualTags.length === 0) { showToast('请至少选择一个收件人'); return; }

        var recipients = [];
        checkedCbs.forEach(function(cb) {
            recipients.push({ email: cb.dataset.email, user_name: cb.dataset.name });
        });
        manualTags.forEach(function(tag) {
            recipients.push({ email: tag.dataset.email, user_name: tag.dataset.email });
        });

        var signature=JSON.stringify({subject:subject,content:content,recipients:recipients.map(function(r){return r.email.toLowerCase();}).sort()});
        var pendingRequest=null;
        try{pendingRequest=JSON.parse(sessionStorage.getItem('xtj_email_pending_job') || 'null');}catch(_){}
        if(pendingRequest && pendingRequest.signature!==signature){showToast('上批发送结果尚未确认，请先查询原批次结果，避免重复发送','error');await emailQueryPendingJob();return;}
        var requestId=pendingRequest && pendingRequest.id || crypto.randomUUID();

        // 批量发送前二次确认，防止误操作群发
        showConfirm('发送邮件', '确认向 ' + recipients.length + ' 位收件人发送邮件？\n\n主题：' + subject + '\n\n发送后不可撤回。', '确认发送', async function() {
        btn.disabled = true;
        btn.textContent = '⏳ 发送中...';
        resultEl.className = '';
        resultEl.textContent = '';

        // 不论发送成功/部分失败/全部失败，都要保存历史邮箱
        // 双保险：后端 /admin/send-email 内部已经会保存，前端这里再主动保存一次
        async function saveRecipientsHistorySafe() {
            try {
                await apiCall('POST', '/admin/email-recipient-history', { recipients: recipients });
            } catch(es) {
                console.warn('[email] 保存历史邮箱失败:', es.message || es);
            }
        }

        try {
            sessionStorage.setItem('xtj_email_pending_job',JSON.stringify({id:requestId,signature:signature}));
            var pendingEl=document.getElementById('emailPendingJob');if(pendingEl)pendingEl.hidden=false;
            var data = await apiCall('POST', '/admin/send-email', { request_id:requestId,recipients: recipients, subject: subject, content: content, content_type: 'text' }, { timeoutMs: 120000,allowBusinessFailure:true });
            // 无论成功/部分失败/全部失败，都尝试保存历史邮箱
            await saveRecipientsHistorySafe();
            if (data.ok) {
                var msg = '✅ 发送完成：成功 ' + data.sent_count + ' 人';
                if (data.failed_count > 0) msg += '，失败 ' + data.failed_count + ' 人';
                resultEl.className = 'send-result success';
                var detailHtml = msg;
                if (data.failed && data.failed.length) {
                    detailHtml += '<div style="margin-top:6px;font-size:12px;color:var(--danger);">';
                    data.failed.forEach(function(f) {
                        detailHtml += '<div style="padding:2px 0;">❌ ' + escapeHtml(f.user) + ': ' + escapeHtml(f.error || '未知错误') + '</div>';
                    });
                    detailHtml += '</div>';
                }
                resultEl.innerHTML = detailHtml;
                showToast(msg);
                sessionStorage.removeItem('xtj_email_pending_job');
                emailClearDraft();
                // 发送成功后清空已选收件人（手动+勾选），刷新历史邮箱和发送记录
                emailClearSelected();
                loadEmailRecipientHistory();
                loadEmailHistory();
            } else if (data.partial || data.unknown_count || data.pending_count) {
                resultEl.className='send-result error';
                resultEl.textContent='成功 '+(data.sent_count || 0)+' 人，失败 '+(data.failed_count || 0)+' 人，待确认 '+((data.unknown_count || 0)+(data.pending_count || 0))+' 人。保留草稿；再次点击只查询本批次结果。';
                if(data.status==='completed' && !data.unknown_count){
                    var failedEmails=new Set((data.recipients_detail || []).filter(function(r){return r.status==='failed';}).map(function(r){return r.email;}));
                    checkedCbs.forEach(function(cb){if(!failedEmails.has(cb.dataset.email.toLowerCase()))cb.checked=false;});
                    manualTags.forEach(function(tag){if(!failedEmails.has(tag.dataset.email.toLowerCase()))tag.remove();});
                    sessionStorage.removeItem('xtj_email_pending_job');emailUpdateCount();
                }
                loadEmailHistory();
            } else if (data.hint) {
                resultEl.className = 'send-result error';
                var hintHtml = '⚠️ 全部发送失败';
                if (data.failed && data.failed.length) {
                    hintHtml += '<div style="margin-top:6px;font-size:12px;">';
                    data.failed.forEach(function(f) {
                        hintHtml += '<div style="padding:2px 0;">❌ ' + escapeHtml(f.user) + ': ' + escapeHtml(f.error || '未知错误') + '</div>';
                    });
                    hintHtml += '</div>';
                }
                hintHtml += '<div style="margin-top:8px;padding:8px;background:rgba(47,109,246,0.06);border-radius:6px;font-size:12px;color:var(--text-secondary);">💡 ' + escapeHtml(data.hint) + '</div>';
                resultEl.innerHTML = hintHtml;
                if (data.status === 'completed' && !data.unknown_count) sessionStorage.removeItem('xtj_email_pending_job');
                // 全部失败也刷新历史邮箱（用户输入过的收件人）
                loadEmailRecipientHistory();
            } else {
                resultEl.className = 'send-result error';
                resultEl.textContent = '发送失败: ' + (data.error || '未知错误');
                if(data.status==='completed' && !data.unknown_count) sessionStorage.removeItem('xtj_email_pending_job');
                // 业务错误也刷新历史邮箱
                loadEmailRecipientHistory();
            }
        } catch(e) {
            // 网络异常/超时也要尝试保存历史邮箱
            await saveRecipientsHistorySafe();
            try { await loadEmailRecipientHistory(); } catch(_) {}
            resultEl.className = 'send-result error';
            if (isFetchAbortError(e)) {
                resultEl.textContent = '发送结果尚未确认：请保留当前批次，再次点击查询；不要新建相同批次。';
            } else {
                resultEl.textContent = '发送异常: ' + e.message;
                if (e.code === 'email_daily_limit' || e.status === 400 || e.status === 401 || e.status === 403 || e.status === 429) {
                    sessionStorage.removeItem('xtj_email_pending_job');
                }
            }
        } finally {
            btn.disabled = false;
            btn.textContent = '📤 发送邮件';
            var pendingEl=document.getElementById('emailPendingJob');if(pendingEl){try{pendingEl.hidden=!sessionStorage.getItem('xtj_email_pending_job');}catch(_){}}
        }
        });
    };

    // 加载邮件发送记录
    // helper: 提取收件人显示名（网站用户显示用户名，外部邮箱显示邮箱号）
    function getRecipientDisplayName(detail, allUsersMap) {
        if (!detail) return '-';
        var email = String(detail.email || '').trim();
        var name = String(detail.user_name || '').trim();
        // 兼容：手动外部邮箱 user_name 可能被保存成邮箱本身
        var nameIsEmail = name && name.indexOf('@') >= 0;
        // 优先用 allUsers 判断（更准确，因为后端有时把 user_name 设为邮箱字符串）
        if (allUsersMap && name && !nameIsEmail && allUsersMap[name]) {
            return name;
        }
        // 字段规则：user_name 存在且不是邮箱 → 显示用户名
        if (name && !nameIsEmail && name !== email) {
            return name;
        }
        // 否则显示邮箱
        return email || name || '-';
    }

    // helper: 格式化收件人列表为"第一个 + 等 N 人"，鼠标 title 放完整列表
    function formatRecipientsList(details, mode, allUsersMap) {
        var list = Array.isArray(details) ? details : [];
        if (!list.length) return { display: '共 0 人', title: '' };
        var fullLines = [];
        var firstText = '';
        list.forEach(function(d, i) {
            var email = String(d && d.email || '').trim();
            var name = getRecipientDisplayName(d, allUsersMap);
            if (mode === 'email') {
                fullLines.push(email || name);
                if (i === 0) firstText = email || name;
            } else {
                fullLines.push(name + (email && name !== email ? ' <' + email + '>' : ''));
                if (i === 0) firstText = name;
            }
        });
        var display = firstText || '-';
        if (list.length > 1) display += ' 等 ' + list.length + ' 人';
        return { display: display, title: fullLines.join('\n') };
    }

    // helper: 旧数据兜底（没有 recipients_detail 时从其他字段解析）
    function extractRecipientsFromRecord(r) {
        if (Array.isArray(r.recipients_detail) && r.recipients_detail.length) {
            return r.recipients_detail;
        }
        if (Array.isArray(r.recipients) && r.recipients.length) {
            return r.recipients.map(function(x) {
                return typeof x === 'string' ? { email: x, user_name: x } : x;
            });
        }
        if (Array.isArray(r.emails) && r.emails.length) {
            return r.emails.map(function(x) { return { email: x, user_name: x }; });
        }
        if (r.recipient_email) {
            return [{ email: String(r.recipient_email), user_name: String(r.recipient_email) }];
        }
        if (r.to_email) {
            return [{ email: String(r.to_email), user_name: String(r.to_email) }];
        }
        if (r.total_recipients && r.total_recipients > 0) {
            return []; // 让上层用"共 N 人"展示
        }
        return [];
    }

    window.loadEmailHistory = async function() {
        var wrap = document.getElementById('emailHistoryWrap');
        if (!wrap) return;
        try {
            var data = await apiCall('GET', '/admin/email-history?limit=30');
            var records = data.records || [];
            if (!records.length) {
                wrap.innerHTML = '<div class="empty">暂无发送记录</div>';
                return;
            }
            // 构建 allUsers 索引（用于判断邮箱是否对应网站用户）
            var allUsersMap = Object.create(null);
            (allUsers || []).forEach(function(u) { if (u && u.name) allUsersMap[u.name] = true; });

            var h = '<div class="table-wrap" style="max-height:400px;overflow-y:auto;"><table style="width:100%;border-collapse:collapse;font-size:12px;"><thead><tr style="position:sticky;top:0;z-index:1;background:var(--card-bg,var(--bg));"><th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);">时间</th><th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);">接收邮件账号</th><th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);">接收人</th><th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);">主题</th><th style="padding:6px 8px;text-align:left;border-bottom:1px solid var(--border);">结果</th></tr></thead><tbody>';
            records.forEach(function(r) {
                var resultText = r.failed_count > 0
                    ? '<span style="color:var(--danger);">' + r.sent_count + '/' + r.total_recipients + '（失败' + r.failed_count + '）</span>'
                    : '<span style="color:var(--success);">✅ ' + r.sent_count + '/' + r.total_recipients + '</span>';
                var detailList = extractRecipientsFromRecord(r);
                var emailCol, recipientCol;
                if (!detailList.length) {
                    var totalN = r.total_recipients || 0;
                    emailCol = '<span style="color:var(--text-muted);">共 ' + totalN + ' 人</span>';
                    recipientCol = '<span style="color:var(--text-muted);">共 ' + totalN + ' 人</span>';
                } else {
                    var e1 = formatRecipientsList(detailList, 'email', allUsersMap);
                    var n1 = formatRecipientsList(detailList, 'name', allUsersMap);
                    emailCol = '<span title="' + escapeHtml(e1.title) + '" style="display:inline-block;max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle;">' + escapeHtml(e1.display) + '</span>';
                    recipientCol = '<span title="' + escapeHtml(n1.title) + '" style="display:inline-block;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;vertical-align:middle;">' + escapeHtml(n1.display) + '</span>';
                }
                h += '<tr style="border-bottom:1px solid var(--border);">';
                h += '<td style="padding:6px 8px;white-space:nowrap;">' + formatTime(r.sent_at) + '</td>';
                h += '<td style="padding:6px 8px;">' + emailCol + '</td>';
                h += '<td style="padding:6px 8px;">' + recipientCol + '</td>';
                h += '<td style="padding:6px 8px;max-width:200px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="' + escapeHtml(r.subject || '') + '">' + escapeHtml(r.subject || '') + '</td>';
                h += '<td style="padding:6px 8px;">' + resultText + '</td>';
                h += '</tr>';
            });
            h += '</tbody></table></div>';
            wrap.innerHTML = h;
        } catch(e) {
            wrap.innerHTML = '<div class="empty">加载失败: ' + escapeHtml(e.message) + '</div>';
        }
    };

    // 兼容保留：emailToggleDetail 不再从邮件发送记录表格调用
    window.emailToggleDetail = function(idx) {
        var el = document.getElementById('emailDetail_' + idx);
        if (!el) return;
        el.style.display = el.style.display === 'none' ? 'block' : 'none';
    };

    var EMAIL_SUFFIXES = ['@qq.com','@163.com','@gmail.com','@outlook.com','@hotmail.com','@icloud.com','@foxmail.com','@126.com','@sina.com'];

    window.emailUpdateSuffixes = function() {
      var inp = document.getElementById('emailManualInp');
      var list = document.getElementById('emailSuffixList');
      if (!inp || !list) return;
      var val = inp.value.trim();
      var atIdx = val.indexOf('@');
      var prefix = atIdx >= 0 ? val.substring(0, atIdx) : val;
      var partialDomain = atIdx >= 0 ? val.substring(atIdx).toLowerCase() : '';
      if (!prefix) { list.innerHTML = ''; return; }
      var suggestions = [];
      EMAIL_SUFFIXES.forEach(function(suf) {
        var full = prefix + suf;
        if (!partialDomain || suf.indexOf(partialDomain) === 0) {
          suggestions.push({ display: full, full: full });
        }
      });
      if (!suggestions.length) { list.innerHTML = ''; return; }
      var h = '';
      suggestions.forEach(function(s) {
        h += '<span class="email-suffix-item" onclick="emailSelectSuggestion(\'' + safeJsStr(s.full) + '\')" style="cursor:pointer;padding:3px 8px;background:rgba(47,109,246,0.08);border:1px solid rgba(47,109,246,0.15);border-radius:6px;font-size:12px;">' + escapeHtml(s.display) + '</span>';
      });
      list.innerHTML = h;
    };

    window.emailSelectSuggestion = function(email) {
      var inp = document.getElementById('emailManualInp');
      if (!inp) return;
      inp.value = email;
      var list = document.getElementById('emailSuffixList');
      if (list) list.innerHTML = '';
      emailAddManual();
    };

    window.setupEmailAutoComplete = function() {
      var inp = document.getElementById('emailManualInp');
      if (inp) {
        inp.addEventListener('input', window.emailUpdateSuffixes);
      }
    };

    window.loadEmailRecipientHistory = async function() {
      var wrap = document.getElementById('emailRecipientHistory');
      if (!wrap) return;
      try {
        var data = await apiCall('GET', '/admin/email-recipient-history?limit=100');
        var recipients = data.recipients || [];
        if (!recipients.length) {
          wrap.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">暂无历史邮箱</span>';
          return;
        }
        var h = '';
        recipients.forEach(function(r) {
          var displayName = (r.user_name && r.user_name !== r.email) ? r.user_name : '';
          var label = displayName ? (displayName + ' <' + r.email + '>') : r.email;
          h += '<span class="email-manual-tag" data-email="' + escapeHtml(r.email) + '" title="' + escapeHtml(r.email) + '" onclick="emailAddFromHistory(\'' + safeJsStr(r.email) + '\')" style="cursor:pointer;display:inline-flex;align-items:center;gap:4px;padding:3px 8px;background:rgba(47,109,246,0.1);border:1px solid rgba(47,109,246,0.2);border-radius:6px;font-size:11px;">' + escapeHtml(label) + ' <span class="email-history-remove" onclick="event.stopPropagation();emailConfirmDeleteRecipientHistory(\'' + safeJsStr(r.email) + '\',\'' + safeJsStr(label) + '\')" style="cursor:pointer;opacity:0.55;font-size:14px;line-height:1;padding:0 2px;border-radius:999px;" title="删除此历史邮箱">×</span></span>';
        });
        wrap.innerHTML = h;
      } catch(e) {
        wrap.innerHTML = '<span style="font-size:12px;color:var(--text-muted);">加载失败</span>';
      }
    };

    window.emailAddFromHistory = function(email) {
      emailAddManualFromString(email);
    };

    window.emailAddManualFromString = function(email) {
      var list = document.getElementById('emailManualList');
      if (!list) return;
      var existing = list.querySelectorAll('.email-manual-tag');
      var dup = false;
      existing.forEach(function(tag) {
        if (tag.dataset.email === email) dup = true;
      });
      if (dup) { showToast('该邮箱已在列表中'); return; }
      var tag = document.createElement('span');
      tag.className = 'email-manual-tag';
      tag.dataset.email = email;
      tag.style.cssText = 'display:inline-flex;align-items:center;gap:4px;padding:3px 8px;background:rgba(47,109,246,0.1);border:1px solid rgba(47,109,246,0.2);border-radius:6px;font-size:11px;';
      // XSS 修复：email 为用户可控输入（历史邮箱/手动添加），必须转义后再拼 innerHTML
      tag.innerHTML = escapeHtml(email) + ' <span onclick="emailRemoveManual(this)" style="cursor:pointer;opacity:0.5;font-size:14px;line-height:1;">×</span>';
      list.appendChild(tag);
      emailUpdateCount();
    };

    // 二次确认：删除单个历史邮箱
    // 优先使用项目内的 showConfirm 模态框；不可用时降级为 window.confirm
    window.emailConfirmDeleteRecipientHistory = function(email, label) {
      var display = label || email || '';
      var msg = '确定要从历史邮箱账户中删除「' + display + '」吗？\n\n删除后不会影响已经发送过的邮件记录。';
      if (typeof window.showConfirm === 'function') {
        window.showConfirm('删除历史邮箱', msg, '确认删除', function() {
          emailDeleteRecipientHistory(email);
        });
      } else if (typeof confirm === 'function') {
        if (confirm(msg)) emailDeleteRecipientHistory(email);
      } else {
        // 极端降级：直接删除
        emailDeleteRecipientHistory(email);
      }
    };

    window.emailDeleteRecipientHistory = async function(email) {
      try {
        await apiCall('POST', '/admin/email-recipient-history/delete', { email: email });
        loadEmailRecipientHistory();
      } catch(e) {
        showToast('删除失败: ' + e.message, 'error');
      }
    };

    window.emailClearRecipientHistory = async function() {
      if (!confirm('确定清空所有历史邮箱账户？')) return;
      try {
        await apiCall('POST', '/admin/email-recipient-history/clear', {});
        loadEmailRecipientHistory();
        showToast('已清空');
      } catch(e) {
        showToast('清空失败: ' + e.message, 'error');
      }
    };

    // ===================== AI 管理 Tab =====================
    var _aiAdminSubTab = 'settings'; // 'settings' | 'users' | 'invite'
    var _aiAdminSubTabGeneration = 0; // ★ 修复：AI 子 Tab 代数计数，防快速切换被旧请求覆盖
    var _aiAdminAbortController = null;
    var _aiAdminConvUser = null;
    var _aiAdminConvId = null;

    function _resetAiAdminAbortSignal() {
        if (_aiAdminAbortController) {
            try { _aiAdminAbortController.abort(); } catch (_) {}
            _aiAdminAbortController = null;
        }
        if (typeof AbortController !== 'undefined') {
            _aiAdminAbortController = new AbortController();
            return _aiAdminAbortController.signal;
        }
        return undefined;
    }

    function _getAiAdminSignal() {
        return _aiAdminAbortController ? _aiAdminAbortController.signal : undefined;
    }

    function renderAiTab(el) {
        if (!el) return;
        var icoSettings = '<span class="ai-admin-tab-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></span>';
        var icoUsers = '<span class="ai-admin-tab-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M21 15a4 4 0 0 1-4 4H8l-5 3V7a4 4 0 0 1 4-4h10a4 4 0 0 1 4 4z"/></svg></span>';
        var icoInvite = '<span class="ai-admin-tab-ico" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M12 3.2l1.8 4.2 4.5.4-3.4 2.9 1 4.4L12 12.9 8.1 15.1l1-4.4-3.4-2.9 4.5-.4L12 3.2z"/></svg></span>';
        el.innerHTML = [
            '<div class="ai-admin-tabs">',
            '<button type="button" class="ai-admin-tab' + (_aiAdminSubTab === 'settings' ? ' active' : '') + '" id="aiSubTabSettingsBtn" onclick="window._switchAiAdminSubTab(\'settings\')">' + icoSettings + '<span>智能体设置</span></button>',
            '<button type="button" class="ai-admin-tab' + (_aiAdminSubTab === 'users' ? ' active' : '') + '" id="aiSubTabUsersBtn" onclick="window._switchAiAdminSubTab(\'users\')">' + icoUsers + '<span>用户对话记录</span></button>',
            '<button type="button" class="ai-admin-tab' + (_aiAdminSubTab === 'invite' ? ' active' : '') + '" id="aiSubTabInviteBtn" onclick="window._switchAiAdminSubTab(\'invite\')">' + icoInvite + '<span>邀请码</span></button>',
            '</div>',
            '<div id="aiAdminContent"></div>'
        ].join('');

        if (!window._switchAiAdminSubTab) {
            window._switchAiAdminSubTab = function(sub) {
                _aiAdminSubTab = sub;
                _aiAdminConvUser = null;
                _aiAdminConvId = null;
                var settingsBtn = document.getElementById('aiSubTabSettingsBtn');
                var usersBtn = document.getElementById('aiSubTabUsersBtn');
                var inviteBtn = document.getElementById('aiSubTabInviteBtn');
                if (settingsBtn) settingsBtn.className = 'ai-admin-tab' + (sub === 'settings' ? ' active' : '');
                if (usersBtn) usersBtn.className = 'ai-admin-tab' + (sub === 'users' ? ' active' : '');
                if (inviteBtn) inviteBtn.className = 'ai-admin-tab' + (sub === 'invite' ? ' active' : '');
                renderAiAdminContent();
            };
        }

        window._switchAiAdminSubTab(_aiAdminSubTab);
    }

    function renderAiAdminContent() {
        var content = document.getElementById('aiAdminContent');
        if (!content) return;
        // ★ 修复：每次子视图切换/刷新都递增代数并中止上一子页在途请求，防止慢请求占连接并覆盖新子 Tab
        _aiAdminSubTabGeneration++;
        _resetAiAdminAbortSignal();
        if (_aiAdminSubTab === 'settings') {
            renderAiAdminSettings(content);
        } else if (_aiAdminSubTab === 'invite') {
            renderAiAdminInvite(content);
        } else if (_aiAdminSubTab === 'users') {
            if (_aiAdminConvId && _aiAdminConvUser) {
                renderAiAdminConvDetail(content);
            } else if (_aiAdminConvUser) {
                renderAiAdminUserConvs(content);
            } else {
                renderAiAdminUsageSummary(content);
            }
        }
    }

    function getCfgVal(cfg, path, def) {
        var parts = path.split('.');
        var cur = cfg;
        for (var i = 0; i < parts.length; i++) {
            if (cur == null || typeof cur !== 'object') return def;
            cur = cur[parts[i]];
        }
        return cur !== undefined && cur !== null ? cur : def;
    }

    function selOpts(selected, options) {
        var html = '';
        for (var i = 0; i < options.length; i++) {
            html += '<option value="' + escapeHtml(String(options[i].val)) + '"' + (selected === options[i].val ? ' selected' : '') + '>' + escapeHtml(String(options[i].label || '')) + '</option>';
        }
        return html;
    }

    // ★ 2026-09-13 修复（M-12）：AI 配置表单读取的 null 兜底。
    //   「保存配置」原先直接用 document.getElementById('xxx').value 读取约 30 个字段，
    //   任一元素不存在（配置渲染失败、Tab 切换竞态、后端下发结构缺少某段配置导致
    //   对应控件未渲染）都会抛出 TypeError: Cannot read properties of null，
    //   用户只能看到笼统的「保存异常」，完全无法定位是哪个字段。
    //   统一走 cfgVal/cfgValInt/cfgChecked 读取：元素缺失时回退到默认值并记一条
    //   精确的缺失清单，保存成功后由调用方以警告形式提示，便于定位而不阻塞保存。
    function _cfgMissingIds() {
        if (!window.__xtjCfgMissing) window.__xtjCfgMissing = [];
        return window.__xtjCfgMissing;
    }
    function _cfgNote(id) {
        var list = _cfgMissingIds();
        if (list.indexOf(id) < 0) list.push(id);
    }
    function cfgVal(id, def) {
        // 文本/数值/select 控件统一取值；元素缺失返回 def（默认 ''）
        var el = document.getElementById(id);
        if (!el || el.value === undefined) { _cfgNote(id); return def === undefined ? '' : def; }
        return el.value;
    }
    function cfgChecked(id, def) {
        var el = document.getElementById(id);
        if (!el || el.checked === undefined) { _cfgNote(id); return !!def; }
        return el.checked;
    }
    function cfgInt(id, def) {
        var v = parseInt(cfgVal(id, ''), 10);
        return isNaN(v) ? def : v;
    }

    async function renderAiAdminSettings(content) {
        if (!content) return;
        if (content.__xtjAiSnapshotKey !== 'renderAiAdminSettings') {
            content.__xtjAiSnapshotKey = 'renderAiAdminSettings';
            content.__xtjLastSuccessfulHtml = '';
            content.__xtjLastSuccessfulNodes = null;
        }
        content.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted)">加载中...</div>';
        var _aiGen = _aiAdminSubTabGeneration; // ★ 代数守卫：捕获当前代数
        try {
            var _sig = typeof _getAiAdminSignal === 'function' ? _getAiAdminSignal() : undefined;
            var data = await apiCall('GET', '/admin/ai-agent/config', null, _sig ? { signal: _sig } : undefined);
            var cfg = data && data.config ? data.config : {
                name: 'AI', avatar: '🐱', description: '', persona: '',
                tone: '', system_prompt: '', welcome_message: ''
            };
            var rs = cfg.reply_style || {};
            var rp = cfg.roleplay || {};
            var or = cfg.output_rules || {};
            var sc = cfg.search || {};
            var mdl = cfg.model || {};
            var dt = cfg.deep_think || {};  // ★ P 新增: 深度思考子配置
            var sec = cfg.security || {};
            var dbg = cfg.admin_debug || {};
            var taskBudget = cfg.task_budget || {max_searches:30,max_duration_seconds:600};

            var html = [
                '<div class="ai-admin-settings">',

                // ★ 2026-12-02：站点 DeepSeek 官方余额（异步加载，失败静默隐藏）
                '<div class="ai-settings-section" id="aiDeepSeekBalanceSection" style="display:none">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">DeepSeek 官方余额</h4>',
                '<div id="aiDeepSeekBalanceBody" style="font-size:13px;line-height:1.7;color:var(--text-muted)"></div>',
                '</div>',

                // ---- 模块1: 基础信息 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">基础信息</h4>',
                '<div class="form-group"><label>AI 名称</label><input id="aiCfgName" value="' + escapeHtml(cfg.name) + '" maxlength="30" /></div>',
                '<div class="form-group"><label>头像图片</label>',
                '<div style="display:flex;align-items:center;gap:12px;">',
                '<div id="aiAvatarPreview" style="width:60px;height:60px;border-radius:50%;overflow:hidden;background:#f0f8ef;display:flex;align-items:center;justify-content:center;font-size:28px;flex-shrink:0;">',
                (cfg.avatar_url ? '<img src="' + escapeHtml(adminVersionedMedia(cfg.avatar_url,cfg.avatar_version)) + '" style="width:100%;height:100%;object-fit:cover;" onerror="this.style.display=\'none\';this.parentElement.textContent=\'' + safeJsStr(cfg.avatar || '🐱') + '\'">' : escapeHtml(cfg.avatar || '🐱')),
                '</div>',
                '<input type="file" id="aiAvatarFileInput" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none" />',
                '<button class="btn" id="aiAvatarUploadBtn" style="padding:6px 12px;border:1px solid var(--border);border-radius:8px;cursor:pointer;background:transparent;">选择图片</button>',
                '<span id="aiAvatarStatus" style="font-size:12px;color:var(--text-muted)"></span>',
                '</div>',
                '<div style="font-size:11px;color:var(--text-muted);margin-top:4px;">支持 png/jpg/webp/gif，最大 5MB。上传后保存配置才会生效。</div>',
                '</div>',
                '<div class="form-group"><label>头像文字（如 🐱）</label><input id="aiCfgAvatar" value="' + escapeHtml(cfg.avatar) + '" maxlength="10" /></div>',
                '<div class="form-group"><label>简介 description</label><input id="aiCfgDesc" value="' + escapeHtml(cfg.description || '') + '" maxlength="200" /></div>',
                '<div class="form-group"><label>欢迎语 welcome_message</label><input id="aiCfgWelcome" value="' + escapeHtml(cfg.welcome_message || '') + '" maxlength="200" /></div>',
                '</div>',

                // ---- 模块2: 人设与语气 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">人设与语气</h4>',
                '<div class="form-group"><label>性格设定 persona（最多 500 字）</label><textarea id="aiCfgPersona" maxlength="500">' + escapeHtml(cfg.persona || '') + '</textarea></div>',
                '<div class="form-group"><label>说话风格 tone（最多 200 字）</label><input id="aiCfgTone" value="' + escapeHtml(cfg.tone || '') + '" maxlength="200" /></div>',
                '<div class="form-group"><label>回复直接程度</label><select id="styleDirectness">' + selOpts(rs.directness, [{val:'direct',label:'直接'},{val:'gentle',label:'委婉'},{val:'balanced',label:'适中'}]) + '</select></div>',
                '<div class="form-group"><label>详细程度</label><select id="styleDetail">' + selOpts(rs.detail_level, [{val:'brief',label:'简洁'},{val:'medium',label:'适中'},{val:'detailed',label:'详细'}]) + '</select></div>',
                '<div class="form-group"><label>幽默程度</label><select id="styleHumor">' + selOpts(rs.humor_level, [{val:'low',label:'低'},{val:'medium',label:'中'},{val:'high',label:'高'}]) + '</select></div>',
                '<div class="form-group"><label>毒舌程度</label><select id="styleSarcasm">' + selOpts(rs.sarcasm_level, [{val:'low',label:'低'},{val:'medium',label:'中'},{val:'high',label:'高'}]) + '</select></div>',
                '<div class="form-group"><label>温暖程度</label><select id="styleWarmth">' + selOpts(rs.warmth_level, [{val:'low',label:'低'},{val:'medium',label:'中'},{val:'high',label:'高'}]) + '</select></div>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="styleMarkdown"' + (rs.use_markdown ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 使用 Markdown</label>',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="styleEmoji"' + (rs.use_emoji ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 使用 emoji</label>',
                '</div>',
                '<div class="form-group"><label>最大回复字数</label><input type="number" id="styleMaxChars" value="' + (rs.max_reply_chars || 1200) + '" min="100" max="8000" /></div>',
                '</div>',

                // ---- 模块3: 最终回复规则 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">最终回复规则</h4>',
                '<div class="form-group"><label>【必须遵守】（每行一条）</label><textarea id="orMust" style="min-height:60px;">' + escapeHtml((or.must || []).join('\n')) + '</textarea></div>',
                '<div class="form-group"><label>【禁止】（每行一条）</label><textarea id="orAvoid" style="min-height:60px;">' + escapeHtml((or.avoid || []).join('\n')) + '</textarea></div>',
                '<div class="form-group"><label>【格式要求】（每行一条）</label><textarea id="orFormat" style="min-height:60px;">' + escapeHtml((or.format || []).join('\n')) + '</textarea></div>',
                '</div>',

                // ---- 模块4: 角色扮演控制 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">角色扮演控制</h4>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="rpEnabled"' + (getCfgVal(cfg,'roleplay.enabled') ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 允许角色扮演</label>',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="rpStage"' + (getCfgVal(cfg,'roleplay.allow_stage_directions') ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 允许括号动作</label>',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="rpCat"' + (getCfgVal(cfg,'roleplay.allow_cat_actions') ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 允许猫咪动作</label>',
                '</div>',
                '<div class="form-group"><label>禁止动作关键词（逗号分隔）</label><input id="rpPatterns" value="' + escapeHtml((rp.forbidden_action_patterns || []).join(',')) + '" placeholder="例如: 摇尾巴,蹭蹭" /></div>',
                '</div>',

                // ---- 模块5: 联网搜索 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">联网搜索</h4>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="searchEnabled"' + (getCfgVal(cfg,'search.allow_web_search') || cfg.allow_web_search ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 开启联网搜索</label>',
                '</div>',
                '<div class="form-group"><label><input type="checkbox" id="searchOfficialOnly"' + (sc.official_only === true ? ' checked' : '') + ' /> 仅使用 DeepSeek 官方搜索（不回退第三方）</label></div>',
                '<p style="font-size:12px;color:var(--text-muted);line-height:1.6;">默认优先使用 DeepSeek 官方 Search API，复用服务端 DeepSeek Key。关闭官方限定时，官方不可用才使用已配置的第三方备用服务；搜索结果显示实际服务商。免费模型不会因此调用收费搜索。</p>',
                '<div class="form-group"><label>最大结果数</label><input type="number" id="searchMaxResults" value="' + (sc.max_results || 5) + '" min="1" max="20" /></div>',
                '<div class="form-group"><label>搜索超时(ms)</label><input type="number" id="searchTimeout" value="' + (sc.timeout_ms || 4000) + '" min="1000" max="30000" step="500" /></div>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="searchWeather"' + (sc.use_weather_tool ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 开启天气工具</label>',
                '</div>',
                '<div style="margin:8px 0;"><button onclick="checkSearchHealth()" style="font-size:12px;padding:4px 10px;border:1px solid var(--border,rgba(140,196,158,0.3));border-radius:4px;background:transparent;cursor:pointer;">检查搜索健康状态</button> <span id="searchHealthResult" style="font-size:11px;color:#888;"></span></div>',
                '</div>',

                // ---- 模块7: 模型与思考模式 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">模型与思考模式</h4>',
                '<div class="form-group"><label>主模型名</label><input id="modelReasoner" value="' + escapeHtml(mdl.reasoner_model || 'deepseek-flash') + '" placeholder="deepseek-flash / deepseek-v4-pro" /></div>',
                '<div style="font-size:11px;color:#888;margin:-4px 0 8px 0;line-height:1.4;">当前主模型 deepseek-flash 即 DeepSeek-V4.1-Flash（2026-09-10 GA，原生多模态）。旧模型名 deepseek-chat / deepseek-reasoner / deepseek-v4-flash / deepseek-v4-flash-vision-exp 等已下线，会在保存和加载时自动迁移到 deepseek-flash。</div>',
                '<div class="form-group"><label>默认思考模式</label><select id="modelThinkingMode">' + selOpts(mdl.default_thinking_mode, [{val:'off',label:'关闭'},{val:'low',label:'低'},{val:'medium',label:'中'},{val:'high',label:'高'},{val:'max',label:'极高 (max)'}]) + '</select></div>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="modelMultiAgent"' + (mdl.multi_agent ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 多Agent协作（拆解问题→多关键词并行搜索→合成回答，思考/非思考模式均可）</label>',
                '</div>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="modelUserSwitch"' + (mdl.allow_user_thinking_switch ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 允许用户切换（已禁用，由后台统一控制）</label>',
                '</div>',
                '</div>',

                // ★ P 新增: 模块7.5: 深度思考模式 (Deep Think)
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">深度思考模式 (Deep Think)</h4>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="dtEnabled"' + (dt.enabled !== false ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 启用深度思考模式</label>',
                '</div>',
                '<div class="form-group"><label>默认思考程度</label><select id="dtThinkingMode">' + selOpts(dt.default_thinking_mode, [{val:'low',label:'低'},{val:'medium',label:'中'},{val:'high',label:'高'},{val:'max',label:'极高 (max)'}]) + '</select></div>',

                '<h5 style="font-size:12px;font-weight:600;margin:12px 0 6px 0;color:var(--text-muted);">多智能体参数 (max 模式)</h5>',
                '<div class="form-group"><label>最大并行 agent 数</label><input type="number" id="dtMaxWorkers" value="' + (dt.max_workers || 6) + '" min="1" max="10" /></div>',
                '<div class="form-group"><label>最小 agent 数 (0=允许直接回答)</label><input type="number" id="dtMinWorkers" value="' + (dt.min_workers || 0) + '" min="0" max="5" /></div>',
                '<div class="form-group"><label>强制拆分最小字数 (超过则强制拆 agent)</label><input type="number" id="dtForceSplitLen" value="' + (dt.force_split_min_length || 24) + '" min="10" max="200" /></div>',
                '<div class="form-group"><label>Worker 最大工具轮数</label><input type="number" id="dtWorkerToolRounds" value="' + (dt.worker_max_tool_rounds || 5) + '" min="1" max="10" /></div>',

                '<h5 style="font-size:12px;font-weight:600;margin:12px 0 6px 0;color:var(--text-muted);">单智能体参数 (low/medium/high 模式)</h5>',
                '<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:8px;">',
                '<div><label style="font-size:11px;">low 最大 token</label><input type="number" id="dtLowTokens" value="' + (dt.low_max_tokens || 4096) + '" min="512" max="32768" style="width:100%;" /></div>',
                '<div><label style="font-size:11px;">medium 最大 token</label><input type="number" id="dtMedTokens" value="' + (dt.medium_max_tokens || 16384) + '" min="512" max="65536" style="width:100%;" /></div>',
                '<div><label style="font-size:11px;">high 最大 token</label><input type="number" id="dtHighTokens" value="' + (dt.high_max_tokens || 32768) + '" min="512" max="65536" style="width:100%;" /></div>',
                '<div><label style="font-size:11px;">low 工具轮数</label><input type="number" id="dtLowToolRounds" value="' + (dt.low_max_tool_rounds || 0) + '" min="0" max="3" style="width:100%;" /></div>',
                '<div><label style="font-size:11px;">medium 工具轮数</label><input type="number" id="dtMedToolRounds" value="' + (dt.medium_max_tool_rounds || 2) + '" min="0" max="5" style="width:100%;" /></div>',
                '<div><label style="font-size:11px;">high 工具轮数</label><input type="number" id="dtHighToolRounds" value="' + (dt.high_max_tool_rounds || 4) + '" min="0" max="8" style="width:100%;" /></div>',
                '</div>',

                '<div style="font-size:11px;color:#888;margin:4px 0;line-height:1.5;padding:6px 8px;background:rgba(46,148,101,0.06);border-radius:4px;">',
                '<strong>📌 深度思考说明:</strong><br>',
                '• max 模式 = Planner 拆解 + Worker 并行 + Synthesizer 整合 (多智能体)<br>',
                '• high/medium/low = 单智能体自行决定是否搜索 (参数区别见上)<br>',
                '• 景点/地点/旅游类问题会自动触发搜索获取最新信息<br>',
                '• 聊天记录 30 天后彻底删除，不可恢复',
                '</div>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="dtRequireHistory"' + (dt.require_history_injection !== false ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 注入历史对话上下文</label>',
                '</div>',
                '</div>',

                // ---- 模块8: 访客与登录 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">访客与登录</h4>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="guestAiEnabled"' + (cfg.allow_guest_ai === true ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 访客用户可使用AI</label>',
                '</div>',
                '<div style="font-size:11px;color:#888;margin:4px 0 0 0;line-height:1.5;padding:6px 8px;background:rgba(46,148,101,0.06);border-radius:4px;">',
                '当前版本已在服务端关闭访客 AI：即使勾选此项，也必须在服务器环境变量设置 XTJ_ALLOW_GUEST_AI=1 并重新部署才会生效。未开启时，访客可以打开小猫 AI 页面，但发送消息会提示「请先登录」。',
                '</div>',
                '</div>',

                '<div class="ai-settings-section">',
                '<h4>单次任务限额</h4>',
                '<div class="form-group"><label for="aiTaskMaxSearches">最多检索次数</label><input type="number" id="aiTaskMaxSearches" min="1" max="30" step="1" value="' + (Number.isInteger(taskBudget.max_searches) ? taskBudget.max_searches : 30) + '" /></div>',
                '<div class="form-group"><label for="aiTaskMaxSeconds">最长耗时（秒）</label><input type="number" id="aiTaskMaxSeconds" min="30" max="600" step="1" value="' + (Number.isInteger(taskBudget.max_duration_seconds) ? taskBudget.max_duration_seconds : 600) + '" /></div>',
                '<p style="font-size:12px;color:var(--text-muted);line-height:1.6;">统一管理普通聊天、深入研究和双模型对比；默认最大 30 次检索、600 秒。保存后对新请求生效，账号额度与服务商超时仍适用。</p>',
                '</div>',
                // ---- 模块8: 安全 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">安全规则</h4>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="secHidePrompt"' + (sec.hide_system_prompt_in_reasoning !== false ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 禁止在AI思考过程中复述系统提示词（防止深度思考模式泄露配置规则）</label>',
                '</div>',
                '</div>',

                // ---- 模块9: 管理员调试 ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">管理员调试</h4>',
                '<div class="form-group" style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="debugPrompt"' + (dbg.show_effective_prompt ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 显示当前生效 prompt</label>',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="debugModelInfo"' + (dbg.show_model_info ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 显示模型信息</label>',
                '<label style="display:flex;align-items:center;gap:4px;font-weight:400;cursor:pointer;"><input type="checkbox" id="debugReasonLen"' + (dbg.show_reasoning_length ? ' checked' : '') + ' style="width:16px;height:16px;accent-color:var(--primary,#2E9465);" /> 显示 reasoning_length</label>',
                '</div>',
                '</div>',

                // ---- 模块9: system_prompt（保留旧字段） ----
                '<div class="ai-settings-section">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">系统提示词</h4>',
                '<div class="form-group"><label>system_prompt（最多 2000 字）</label><textarea id="aiCfgSysPrompt" maxlength="2000" style="min-height:120px;">' + escapeHtml(cfg.system_prompt || '') + '</textarea></div>',
                '</div>',

                // ---- 模块10: 保存按钮 ----
                '<div class="ai-admin-savebar"><button class="save-btn" id="aiCfgSaveBtn">保存配置</button></div>',

                // ---- 模块11: 当前生效 Prompt 预览 ----
                '<div class="ai-settings-section" style="margin-top:20px;">',
                '<h4 style="font-size:14px;font-weight:700;margin:16px 0 10px 0;padding-bottom:6px;border-bottom:1px solid var(--border,rgba(140,196,158,0.25));">当前生效 Prompt 预览</h4>',
                '<div id="aiEffectivePrompt">',
                '<button id="aiLoadEffectiveBtn" class="save-btn" style="background:transparent;color:var(--primary);">查看当前生效 Prompt</button>',
                '<pre id="aiEffectivePromptContent" style="display:none;white-space:pre-wrap;font-size:12px;padding:8px;border-radius:4px;max-height:400px;overflow-y:auto;"></pre>',
                '</div>',
                '</div>',



                '</div>'
            ].join('\n');
            if (_aiGen !== _aiAdminSubTabGeneration) return; // ★ 过期请求丢弃
            content.innerHTML = html;

            // ★ 2026-12-02：异步加载站点 DeepSeek 余额，失败静默隐藏（不打断设置页）。
            (function loadBalance() {
                var sec = document.getElementById('aiDeepSeekBalanceSection');
                var body = document.getElementById('aiDeepSeekBalanceBody');
                if (!sec || !body) return;
                var sig = typeof _getAiAdminSignal === 'function' ? _getAiAdminSignal() : undefined;
                apiCall('GET', '/admin/deepseek/balance', null, sig ? { signal: sig } : undefined).then(function(res) {
                    if (_aiGen !== _aiAdminSubTabGeneration || !body.isConnected) return;
                    if (!res || !res.ok || !res.balance_infos || !res.balance_infos.length) return;
                    sec.style.display = '';
                    var lines = res.balance_infos.map(function(bi) {
                        return '<div>' + escapeHtml(bi.currency || '') + '：总额 <strong>' + escapeHtml(bi.total_balance || '0') +
                            '</strong> · 赠金 ' + escapeHtml(bi.granted_balance || '0') + ' · 充值 ' + escapeHtml(bi.topped_up_balance || '0') + '</div>';
                    });
                    body.innerHTML = '<div style="margin-bottom:4px">状态：' + (res.is_available ? '<span style="color:var(--primary,#2E9465)">正常</span>' : '<span style="color:#c66">余额不足</span>') + '</div>' + lines.join('') + (res.cached ? '<div style="opacity:.6;font-size:11px;margin-top:4px">（45 秒缓存）</div>' : '');
                }).catch(function() { /* 静默失败，保持隐藏 */ });
            })();

            // 头像上传
            var uploadBtn = document.getElementById('aiAvatarUploadBtn');
            var fileInput = document.getElementById('aiAvatarFileInput');
            var statusEl = document.getElementById('aiAvatarStatus');
            var previewEl = document.getElementById('aiAvatarPreview');
            if (uploadBtn && fileInput) {
                uploadBtn.addEventListener('click', function() { fileInput.click(); });
                fileInput.addEventListener('change', async function() {
                    var file = fileInput.files && fileInput.files[0];
                    if (!file) return;
                    if (!file.type.match(/^image\/(png|jpeg|webp|gif)$/)) {
                        if (statusEl) statusEl.textContent = '只支持 png/jpg/webp/gif';
                        return;
                    }
                    if (file.size > 5 * 1024 * 1024) {
                        if (statusEl) statusEl.textContent = '图片不能超过 5MB';
                        return;
                    }
                    if (statusEl) statusEl.textContent = '上传中...';
                    try {
                        var reader = new FileReader();
                        var ext = (file.name.split('.').pop() || 'png').toLowerCase();
                        var base64Data = await new Promise(function(resolve, reject) {
                            reader.onload = function() { resolve(reader.result); };
                            reader.onerror = reject;
                            reader.readAsDataURL(file);
                        });
                        var result = await apiCall('POST', '/admin/ai-agent/avatar', { image: base64Data, ext: ext });
                        if (result && result.ok && result.avatar_url) {
                            var safeAvatarUrl = /^(https?:\/\/|\/)/i.test(String(result.avatar_url).trim()) ? String(result.avatar_url).trim() : '';
                            if (previewEl && safeAvatarUrl) previewEl.innerHTML = '<img src="' + escapeHtml(adminVersionedMedia(safeAvatarUrl, result.avatar_version || 0)) + '" style="width:100%;height:100%;object-fit:cover;" onerror="this.style.display=\'none\';this.parentElement.textContent=\'🐱\'">';
                            if (statusEl) statusEl.textContent = '上传成功，记得保存配置';
                            showToast('头像上传成功，请点击保存配置');
                        } else {
                            if (statusEl) statusEl.textContent = '上传失败: ' + (result && result.error ? result.error : '未知错误');
                        }
                    } catch(e) {
                        if (statusEl) statusEl.textContent = '上传异常';
                        showToast('头像上传失败', 'error');
                    }
                });
            }

            // 保存按钮
            var saveBtn = document.getElementById('aiCfgSaveBtn');
            if (saveBtn) {
                saveBtn.addEventListener('click', async function() {
                    saveBtn.textContent = '保存中...';
                    saveBtn.disabled = true;
                    // ★ M-12：本次读取前清空缺失清单，避免上一次的残留误报
                    window.__xtjCfgMissing = [];
                    try {
                        var configPayload = {
                            name: cfgVal('aiCfgName').trim(),
                            description: cfgVal('aiCfgDesc').trim(),
                            welcome_message: cfgVal('aiCfgWelcome').trim(),
                            persona: cfgVal('aiCfgPersona').trim(),
                            tone: cfgVal('aiCfgTone').trim(),
                            system_prompt: cfgVal('aiCfgSysPrompt').trim(),
                            avatar: cfgVal('aiCfgAvatar').trim(),
                            reply_style: {
                                directness: cfgVal('styleDirectness'),
                                detail_level: cfgVal('styleDetail'),
                                humor_level: cfgVal('styleHumor'),
                                sarcasm_level: cfgVal('styleSarcasm'),
                                warmth_level: cfgVal('styleWarmth'),
                                use_markdown: cfgChecked('styleMarkdown'),
                                use_emoji: cfgChecked('styleEmoji'),
                                max_reply_chars: cfgInt('styleMaxChars', 1200)
                            },
                            roleplay: {
                                enabled: cfgChecked('rpEnabled'),
                                allow_stage_directions: cfgChecked('rpStage'),
                                allow_cat_actions: cfgChecked('rpCat'),
                                forbidden_action_patterns: cfgVal('rpPatterns').split(',').map(function(s) { return s.trim(); }).filter(Boolean)
                            },
                            output_rules: {
                                must: cfgVal('orMust').split('\n').map(function(s) { return s.trim(); }).filter(Boolean),
                                avoid: cfgVal('orAvoid').split('\n').map(function(s) { return s.trim(); }).filter(Boolean),
                                format: cfgVal('orFormat').split('\n').map(function(s) { return s.trim(); }).filter(Boolean)
                            },
                            allow_web_search: cfgChecked('searchEnabled'),
                            search: {
                                allow_web_search: cfgChecked('searchEnabled'),
                                search_provider: 'auto',
                                official_only: cfgChecked('searchOfficialOnly'),
                                max_results: cfgInt('searchMaxResults', 5),
                                timeout_ms: cfgInt('searchTimeout', 4000),
                                use_weather_tool: cfgChecked('searchWeather')
                            },

                            model: {
                                reasoner_model: cfgVal('modelReasoner').trim(),
                                default_thinking_mode: cfgVal('modelThinkingMode'),
                                allow_user_thinking_switch: cfgChecked('modelUserSwitch'),
                                multi_agent: cfgChecked('modelMultiAgent')
                            },
                            // ★ P 新增: 深度思考子配置
                            deep_think: {
                                enabled: cfgChecked('dtEnabled'),
                                default_thinking_mode: cfgVal('dtThinkingMode'),
                                max_workers: cfgInt('dtMaxWorkers', 6),
                                min_workers: cfgInt('dtMinWorkers', 0),
                                force_split_min_length: cfgInt('dtForceSplitLen', 24),
                                worker_max_tool_rounds: cfgInt('dtWorkerToolRounds', 5),
                                low_max_tokens: cfgInt('dtLowTokens', 4096),
                                medium_max_tokens: cfgInt('dtMedTokens', 16384),
                                high_max_tokens: cfgInt('dtHighTokens', 32768),
                                low_max_tool_rounds: cfgInt('dtLowToolRounds', 0),
                                medium_max_tool_rounds: cfgInt('dtMedToolRounds', 2),
                                high_max_tool_rounds: cfgInt('dtHighToolRounds', 4),
                                require_history_injection: cfgChecked('dtRequireHistory')
                            },
                            security: {
                                hide_system_prompt_in_reasoning: cfgChecked('secHidePrompt')
                            },
                            allow_guest_ai: cfgChecked('guestAiEnabled'),
                            task_budget: {max_searches:cfgInt('aiTaskMaxSearches',30),max_duration_seconds:cfgInt('aiTaskMaxSeconds',600)},
                            admin_debug: {
                                show_effective_prompt: cfgChecked('debugPrompt'),
                                show_model_info: cfgChecked('debugModelInfo'),
                                show_reasoning_length: cfgChecked('debugReasonLen')
                            }
                        };
                        if (!configPayload.name || configPayload.name.length > 30) { showToast('名称不能为空且不超过30字'); saveBtn.textContent = '保存配置'; saveBtn.disabled = false; return; }
                        if (configPayload.description.length > 200) { showToast('描述不超过200字'); saveBtn.textContent = '保存配置'; saveBtn.disabled = false; return; }
                        if (configPayload.welcome_message.length > 200) { showToast('欢迎语不超过200字'); saveBtn.textContent = '保存配置'; saveBtn.disabled = false; return; }
                        if (configPayload.persona.length > 500) { showToast('人设不超过500字'); saveBtn.textContent = '保存配置'; saveBtn.disabled = false; return; }
                        if (configPayload.system_prompt.length > 2000) { showToast('系统提示词不超过2000字'); saveBtn.textContent = '保存配置'; saveBtn.disabled = false; return; }
                        if (!configPayload.model.reasoner_model) { showToast('请填写模型名称'); saveBtn.textContent = '保存配置'; saveBtn.disabled = false; return; }
                        var r = await apiCall('POST', '/admin/ai-agent/config', configPayload);
                        if (r && r.ok) {
                            // ★ M-12：若取值时有控件缺失，保存虽成功但部分字段可能被默认值覆盖，
                            //   必须明确告知缺失清单，否则用户会以为"全都保存好了"。
                            var _miss = _cfgMissingIds();
                            if (_miss.length) {
                                showToast('配置已保存，但 ' + _miss.length + ' 个控件未找到（已用默认值）: ' + _miss.slice(0, 5).join(', ') + (_miss.length > 5 ? ' 等' : ''), 'error');
                            } else {
                                showToast('配置已保存，用户端刷新后生效');
                            }
                            // ★ 修复：保存成功后重新拉取配置回填，保证模型名迁移等字段与页面同步
                            await renderAiAdminSettings(content);
                        } else {
                            showToast('保存失败');
                        }
                    } catch(e) {
                        showToast('保存异常: ' + (e && e.message ? e.message : ''), 'error');
                    } finally {
                        saveBtn.textContent = '保存配置';
                        saveBtn.disabled = false;
                    }
                });
            }

            // 检查搜索健康状态
            var _searchHealthChecking = false;
            async function checkSearchHealth() {
                if (_searchHealthChecking) return;
                _searchHealthChecking = true;
                var resultEl = document.getElementById('searchHealthResult');
                if (!resultEl) { _searchHealthChecking = false; return; }
                resultEl.textContent = '检查中...';
                function renderDiagnostics(payload) {
                    var done = (payload && payload.diagnostics) || {};
                    if (!payload || (payload.ok === false && !payload.diagnostics)) {
                        resultEl.textContent = '搜索异常: ' + (payload && payload.error || '无有效结果');
                        return;
                    }
                    var parts = [];
                    if (payload.ok === false) {
                        parts.push('搜索异常' + (payload.error ? ': ' + formatAdminErrorMessage(payload.error, '无有效结果') : ''));
                    }
                    var envs = done.env_status || {};
                    var enabledLower = Array.isArray(done.enabled_providers) ? done.enabled_providers.map(function(p) { return String(p || '').toLowerCase(); }) : [];
                    var hasStable = Boolean(envs.TAVILY_API_KEY || envs.BRAVE_SEARCH_API_KEY || envs.SERPER_API_KEY || envs.DEEPSEEK_API_KEY || enabledLower.some(function(p) { return p === 'tavily' || p === 'brave' || p === 'serper' || p === 'deepseek'; }));
                    if (hasStable) {
                        parts.push('已配置稳定 API');
                    } else {
                        parts.push('无稳定 API');
                    }
                    if (done.enabled_providers && done.enabled_providers.length) {
                        parts.push('可用: ' + done.enabled_providers.join(','));
                    } else {
                        parts.push('无可用的搜索提供商');
                    }
                    if (done.provider_errors && done.provider_errors.length) {
                        parts.push('失败: ' + done.provider_errors.map(function(p) { return p.provider + '(' + (p.error || '').slice(0, 40) + ')'; }).join(','));
                    }
                    if (done.missing_env && done.missing_env.length) {
                        parts.push('缺少: ' + done.missing_env.join(','));
                    }
                    if (payload.used_provider) {
                        parts.push('当前使用: ' + payload.used_provider);
                    }
                    resultEl.textContent = parts.join(' | ');
                }
                try {
                    var query = encodeURIComponent('测试搜索健康');
                    var data = await apiCall('GET', '/api/agent/search-health?q=' + query, null, { authMode: 'user_access' });
                    renderDiagnostics(data);
                } catch (e) {
                    if (e && e.data && typeof e.data === 'object' && e.data.diagnostics) {
                        renderDiagnostics(e.data);
                        return;
                    }
                    // ★ 修复：健康检查走用户侧 /api/agent/* 鉴权，凭证不可用时给出可执行的友好提示
                    var _healthErr = (e && e.message) || '网络错误';
                    if (String(_healthErr).indexOf('用户访问凭证') >= 0) {
                        resultEl.textContent = '检查失败：用户访问凭证不可用（健康检查走用户侧接口），请重新登录后重试。';
                    } else {
                        resultEl.textContent = '检查失败: ' + _healthErr;
                    }
                } finally {
                    _searchHealthChecking = false;
                }
            }
            // 函数声明提升保证 onclick 渲染时可访问；此处显式挂到 window 供内联 onclick 调用
            window.checkSearchHealth = checkSearchHealth;

            // 查看当前生效 Prompt
            var loadEffectiveBtn = document.getElementById('aiLoadEffectiveBtn');
            var effectiveContent = document.getElementById('aiEffectivePromptContent');
            if (loadEffectiveBtn && effectiveContent) {
                loadEffectiveBtn.addEventListener('click', async function() {
                    if (effectiveContent.style.display !== 'none') {
                        effectiveContent.style.display = 'none';
                        loadEffectiveBtn.textContent = '查看当前生效 Prompt';
                        return;
                    }
                    try {
                        var r = await apiCall('GET', '/admin/ai-agent/effective-prompt');
                        if (r && r.core_prompt) {
                            effectiveContent.textContent = r.core_prompt;
                            effectiveContent.style.display = 'block';
                            loadEffectiveBtn.textContent = '收起';
                        } else {
                            showToast('无法获取生效 prompt');
                        }
                    } catch (e) {
                        showToast('获取失败: ' + (e && e.message ? e.message : ''), 'error');
                    }
                });
            }

        } catch(e) {
            if (_aiGen !== _aiAdminSubTabGeneration || (e && e.name === 'AbortError')) return; // ★ 过期/已取消请求丢弃
            if (typeof renderAdminTabLoadError === 'function') {
                renderAdminTabLoadError(content, 'ai', e);
            } else {
                content.innerHTML = '<div style="text-align:center;padding:24px;color:var(--danger,#ef4444)">加载失败: ' + escapeHtml(e.message) + '<div style="margin-top:12px;"><button type="button" class="btn-sm" onclick="window._switchAiAdminSubTab(\'settings\')">重新加载</button></div></div>';
            }
        }
    }

    async function renderAiAdminUsageSummary(content) {
        if (!content) return;
        content.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted)">加载中...</div>';
        var _aiGen = _aiAdminSubTabGeneration; // ★ 代数守卫：捕获当前代数
        // ★ M-05/M-06：时间窗状态（由下拉切换）。此前页面无控件，窗口写死在后端默认值，
        //   用户既改不了也看不到自己看的是哪段时间的数据。
        var _win = (window._aiUsageDays === undefined) ? '30' : window._aiUsageDays;
        var snapshotKey='renderAiAdminUsageSummary|'+String(_win);
        if(content.__xtjAiSnapshotKey!==snapshotKey){content.__xtjAiSnapshotKey=snapshotKey;content.__xtjLastSuccessfulHtml='';content.__xtjLastSuccessfulNodes=null;}
        try {
            // 加载统计 + 用户列表
            // ★ 关键修复（M-05）：两个接口统一传同一个 days，消除"统计 30 天 / 用户 90 天"的口径分裂
            var _q = '?days=' + encodeURIComponent(_win);
            var _usageOpts = typeof _getAiAdminSignal === 'function' && _getAiAdminSignal() ? { signal: _getAiAdminSignal() } : undefined;
            var [summaryData, usersData] = await Promise.all([
                apiCall('GET', '/admin/ai-agent/usage-summary' + _q, null, _usageOpts),
                apiCall('GET', '/admin/ai-agent/users' + _q, null, _usageOpts)
            ]);
            if (!summaryData || !summaryData.summary || !usersData || !Array.isArray(usersData.users)) throw adminApiError('AI统计响应不完整',503,{code:'invalid_response',retryable:true});
            var summary = summaryData && summaryData.summary ? summaryData.summary : null;
            var users = usersData && usersData.users ? usersData.users : [];
            // ★ 2026-09-13（M-05/M-06 增强）：展示后端真实生效的时间窗，
            //   并透出截断事实。后端 usage-summary 默认 30 天 / 上限 10000 条，
            //   users 默认 90 天 / 上限 50000 条；两个接口窗口不同，页面必须说清楚，
            //   否则用户会以为"统计口径不一致是 bug"。
            var summaryWin = summaryData && summaryData.window_days ? summaryData.window_days : 30;
            var usersWin = usersData && usersData.window_days ? usersData.window_days : 90;
            var summaryTruncated = summaryData && summaryData.truncated === true;
            var usersTruncated = usersData && usersData.truncated === true;
            var usersWindowLabel = String(usersWin) === 'all' ? '全部历史' : '近 ' + usersWin + ' 天';

            var html = [];

            // ★ M-05/M-06：时间窗切换控件 + 训练数据导出控件。放在最前，让用户明确知道自己看的是哪段时间的数据。
            var _selectedExportUser = (typeof window._aiExportUser === 'string') ? window._aiExportUser : '';
            if (_selectedExportUser && !users.some(function(u) { return u && u.user_name === _selectedExportUser; })) {
                _selectedExportUser = '';
                window._aiExportUser = '';
            }
            html.push('<div class="ai-usage-toolbar" style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;padding:8px 12px;border-radius:8px;">');
            html.push('<span style="font-size:12px;color:var(--text-muted)">统计时间窗</span>');
            html.push('<select id="aiUsageDaysSel" style="padding:5px 10px;border-radius:6px;border:1px solid var(--border);font-size:13px;">');
            [['1', '今日'], ['7', '近 7 天'], ['30', '近 30 天'], ['90', '近 90 天'], ['365', '近 365 天'], ['all', '全部']].forEach(function(opt) {
                html.push('<option value="' + opt[0] + '"' + (String(_win) === opt[0] ? ' selected' : '') + '>' + opt[1] + '</option>');
            });
            html.push('</select>');
            html.push('<span style="font-size:12px;color:var(--text-muted)">（统计与用户列表已统一为同一时间窗）</span>');
            html.push('<div class="ai-export-controls">');
            html.push('<span style="font-size:12px;color:var(--text-muted)">训练数据</span>');
            html.push('<select id="aiExportUserSel" aria-label="按用户筛选导出训练数据">');
            html.push('<option value="">全部用户</option>');
            users.forEach(function(u) {
                if (!u || !u.user_name) return;
                var safeExportName = escapeHtml(u.user_name);
                html.push('<option value="' + safeExportName + '"' + (_selectedExportUser === u.user_name ? ' selected' : '') + '>' + safeExportName + '</option>');
            });
            html.push('</select>');
            html.push('<button type="button" class="btn-sm primary" id="aiExportTrainingBtn">导出训练数据</button>');
            html.push('</div>');
            html.push('</div>');

            // 统计卡片
            if (summary) {
                html.push('<div class="ai-usage-cards">');
                html.push('<div class="ai-usage-card"><div class="lbl">今日调用</div><div class="val">' + summary.today_calls + '</div></div>');
                html.push('<div class="ai-usage-card"><div class="lbl">今日 Token</div><div class="val">' + (summary.today_total_tokens || 0).toLocaleString() + '</div></div>');
                html.push('<div class="ai-usage-card"><div class="lbl">今日模型估算</div><div class="val">' + (summary.currency==='USD'?'$':summary.currency==='CNY'?'¥':'') + (summary.today_cost || 0).toFixed(6) + '</div><div class="sub">' + (summary.currency || 'CNY') + '</div></div>');
                html.push('<div class="ai-usage-card"><div class="lbl">累计调用</div><div class="val">' + (summary.total_calls || 0).toLocaleString() + '</div></div>');
                html.push('<div class="ai-usage-card"><div class="lbl">累计 Token</div><div class="val">' + (summary.total_tokens || 0).toLocaleString() + '</div></div>');
                html.push('<div class="ai-usage-card"><div class="lbl">累计模型估算</div><div class="val">' + (summary.currency==='USD'?'$':summary.currency==='CNY'?'¥':'') + (summary.total_cost || 0).toFixed(6) + '</div><div class="sub">用户 ' + (summary.total_users || 0) + ' 人</div></div>');
                html.push('</div>');
                html.push('<p style="font-size:12px;color:var(--text-muted)">网页调用估算：今日 ¥' + Number(summary.today_web_cost_cny || 0).toFixed(3) + '，本窗口 ¥' + Number(summary.total_web_cost_cny || 0).toFixed(3) + '（CNY）；' + Number(summary.total_web_requests || 0) + ' 次请求，另有 ' + Number(summary.unknown_web_requests || 0) + ' 次费用待确认。以服务商账单为准。</p>');
                // ★ M-05/M-06：标注统计窗口；"今日"卡片始终是当日，与窗口无关，需说明避免误读
                html.push('<div style="margin:-4px 0 12px;font-size:11px;color:var(--text-muted);">「今日」按北京时间统计，与时间窗无关；「累计」统计范围为 <b>' + (String(summaryWin) === 'all' ? '全部历史' : '近 ' + summaryWin + ' 天') + '</b>。</div>');
                if (summaryTruncated) {
                    html.push('<div class="ai-partial-warning" style="margin:0 0 12px;padding:8px 12px;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.28);border-radius:8px;font-size:12px;">⚠️ 部分消息未计入当前结果，统计可能偏低（数据库或接口返回数量受限）。请缩短时间窗后查看。</div>');
                }
            }

            // 用户列表
            if (!users.length) {
                html.push('<div style="text-align:center;padding:30px;color:var(--text-muted)">暂无用户 AI 聊天记录（' + usersWindowLabel + '）</div>');
            } else {
                // ★ M-06：显式标注两个接口各自的时间窗，并在到达上限时给出截断提示
                html.push('<div class="ai-section-header">用户列表（' + users.length + ' 人 · ' + usersWindowLabel + '）</div>');
                if (usersTruncated) {
                    html.push('<div class="ai-partial-warning" style="margin:0 0 10px;padding:8px 12px;background:rgba(245,158,11,0.10);border:1px solid rgba(245,158,11,0.28);border-radius:8px;font-size:12px;">⚠️ 当前返回的记录未覆盖全部匹配消息，列表与统计可能不完整。请缩短上方时间窗后重试。</div>');
                }
                html.push('<ul class="ai-conv-users-list">');
                users.forEach(function(u) {
                    var lastAt = u.last_at ? new Date(u.last_at).toLocaleString() : '未知';
                    var safeName = escapeHtml(u.user_name);
                    html.push('<li data-user-name="' + safeName + '">');
                    html.push('<span class="user-name">' + safeName + '</span>');
                    var metaParts = [];
                    metaParts.push(u.message_count + ' 条');
                    if (u.conversation_count) metaParts.push(u.conversation_count + ' 会话');
                    if (u.total_tokens) metaParts.push((u.total_tokens || 0).toLocaleString() + ' tokens');
                    if (u.total_cost) metaParts.push('¥' + u.total_cost.toFixed(6));
                    metaParts.push(lastAt);
                    html.push('<span class="user-meta">' + metaParts.join(' · ') + '</span>');
                    html.push('</li>');
                });
                html.push('</ul>');
            }
            html.push('');

            if (_aiGen !== _aiAdminSubTabGeneration) return; // ★ 过期请求丢弃
            content.innerHTML = html.join('\n');

            // ★ M-05/M-06：时间窗下拉事件。改变窗口后重新拉数据（同一 days 传给两个接口）。
            content.__xtjLastSuccessfulHtml=content.innerHTML;
            content.__xtjLastSuccessfulNodes=Array.from(content.childNodes || []);
            var _daysSel = document.getElementById('aiUsageDaysSel');
            if (_daysSel) {
                _daysSel.addEventListener('change', function() {
                    window._aiUsageDays = _daysSel.value;
                    renderAiAdminContent();
                });
            }

            var _exportSel = document.getElementById('aiExportUserSel');
            if (_exportSel) {
                _exportSel.addEventListener('change', function() {
                    window._aiExportUser = _exportSel.value || '';
                });
            }
            var _exportBtn = document.getElementById('aiExportTrainingBtn');
            if (_exportBtn) {
                _exportBtn.addEventListener('click', function() {
                    var target = _exportSel ? _exportSel.value : '';
                    exportAiTrainingDataset(target, _exportBtn);
                });
            }

            // 绑定点击
            content.querySelectorAll('.ai-conv-users-list li').forEach(function(li) {
                var un = li.dataset.userName;
                if (un) {
                    li.addEventListener('click', function() {
                        _aiAdminConvUser = un;
                        _aiAdminConvId = null;
                        renderAiAdminContent();
                    });
                }
            });
        } catch(e) {
            if (_aiGen !== _aiAdminSubTabGeneration || (e && e.name === 'AbortError')) return; // ★ 过期/已取消请求丢弃
            console.error('[XTJ Admin AI History Error]', { view: 'usage-summary', error: e, detail: e && e.data && e.data.detail });
            renderAdminTabLoadError(content,'ai',e);
        }
    }

    // ===================== AI 邀请码管理 =====================
    async function exportAiTrainingDataset(targetUser, btnEl) {
        if (!API_BASE) { showToast('导出失败：API_BASE 未配置', 'error'); return; }
        var user = String(targetUser || '').trim();
        var origText = btnEl ? btnEl.textContent : '';
        if (btnEl) { btnEl.disabled = true; btnEl.textContent = '导出中...'; }
        var generation = _adminSessionGeneration;
        var ac = new AbortController();
        _adminRequests.add(ac);
        var timer = setTimeout(function() { ac.abort(); }, 60000);
        try {
            var url = API_BASE + '/admin/ai-agent/export-training' + (user ? '?user_name=' + encodeURIComponent(user) : '');
            var res = await fetch(url, { method: 'GET', credentials: 'include', signal: ac.signal });
            if (generation !== _adminSessionGeneration) return;
            if (res.status === 401) {
                console.error('[XTJ Admin AI Export Error]', { status: 401, user: user || 'all', message: '登录已过期' });
                clearAdminClientState();
                showToast('登录已过期，请重新登录', 'error');
                return;
            }
            if (!res.ok) {
                var errPayload = null;
                var rawErrText = '';
                try {
                    rawErrText = await res.text();
                    errPayload = rawErrText ? JSON.parse(rawErrText) : null;
                } catch (_) {}
                var errMsg = formatAdminErrorMessage(errPayload || rawErrText, 'HTTP ' + res.status);
                console.error('[XTJ Admin AI Export Error]', { status: res.status, user: user || 'all', message: errMsg, detail: errPayload && errPayload.detail, payload: errPayload });
                showToast('导出失败：' + errMsg, 'error');
                return;
            }
            var text = await res.text();
            var lines = text ? text.split('\n').filter(function(line) { return line.trim().length > 0; }) : [];
            if (!lines.length) {
                showToast('暂无可导出的纯文字对话数据', 'info');
                return;
            }
            var blob = new Blob([text], { type: 'application/x-ndjson;charset=utf-8' });
            var blobUrl = URL.createObjectURL(blob);
            var a = document.createElement('a');
            a.href = blobUrl;
            a.download = 'dataset-export.jsonl';
            a.style.display = 'none';
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(function() { URL.revokeObjectURL(blobUrl); }, 1000);
            showToast('已导出 ' + lines.length + ' 条纯文字对话（dataset-export.jsonl）', 'success');
        } catch (e) {
            if (generation !== _adminSessionGeneration) return;
            var msg = formatAdminErrorMessage(e, '网络错误');
            console.error('[XTJ Admin AI Export Error]', { user: user || 'all', error: e, message: msg });
            showToast('导出失败：' + msg, 'error');
        } finally {
            clearTimeout(timer);
            _adminRequests.delete(ac);
            if (btnEl && btnEl.isConnected) { btnEl.disabled = false; btnEl.textContent = origText || '导出训练数据'; }
        }
    }
    function fmtAdminNum(n) {
        n = Math.max(0, Math.floor(Number(n) || 0));
        if (n >= 1000000) return (n / 1000000).toFixed(1) + 'M';
        if (n >= 1000) return (n / 1000).toFixed(1) + 'k';
        return String(n);
    }

    function fmtAdminSearchLimit(v) {
        if (v === -1) return '无限';
        if (v == null) return '无限(Pro)';
        return v + ' 次/天';
    }

    function fmtAdminTokenLimit(v) {
        if (v === -1) return '无限';
        if (v == null) return '默认 Pro';
        return fmtAdminNum(v) + '/天';
    }

    // ★ 2026-11-28：双窗口自定义额度（每 5 小时 / 每周）
    function fmtAdminWindowLimit(v) {
        if (v === -1) return '无限';
        if (v === 0) return '禁用';
        if (v == null) return '默认';
        return fmtAdminNum(v);
    }

    function fmtAdminExpiry(iso) {
        if (!iso) return '永不过期';
        try { return new Date(iso).toLocaleString(); } catch(e) { return iso; }
    }

    function fmtAdminCodeStatus(row) {
        if (row.expires_at && new Date(row.expires_at).getTime() < Date.now()) {
            return '<span class="ai-status-pill is-bad">已过期</span>';
        }
        if (row.used_count >= row.max_uses) {
            return '<span class="ai-status-pill is-warn">已用完</span>';
        }
        return '<span class="ai-status-pill is-ok">可用</span>';
    }

    /** 前端同款：5小时 + 每周双窗口 token 进度条 + 网页搜索用量 */
    function renderAdminQuotaUsageBlock(quota, opts) {
        opts = opts || {};
        if (!quota || typeof quota !== 'object') {
            return '<div class="ai-usage-mini ai-usage-mini--empty">暂无额度用量</div>';
        }
        function buildBar(label, usedVal, limitVal, unlimitedFlag, pctVal) {
            var used = Math.max(0, Number(usedVal) || 0);
            var limit = limitVal == null ? 0 : Number(limitVal);
            var unlimitedTok = limit < 0 || unlimitedFlag === true;
            var pct = unlimitedTok
                ? 0
                : (typeof pctVal === 'number'
                    ? Math.min(100, Math.max(0, pctVal))
                    : (limit > 0 ? Math.min(100, Math.round((used * 1000) / limit) / 10) : 0));
            var barCls = 'ai-usage-mini-bar-fill';
            if (!unlimitedTok && pct >= 92) barCls += ' is-danger';
            else if (!unlimitedTok && pct >= 70) barCls += ' is-warn';
            var tokenText = unlimitedTok
                ? (fmtAdminNum(used) + ' tokens · 无限')
                : (fmtAdminNum(used) + ' / ' + fmtAdminNum(Math.max(0, limit)) + ' tokens');
            var pctText = unlimitedTok ? '∞' : (pct + '%');
            return [
                label ? '<div class="ai-usage-mini-meta" style="margin-top:4px;font-weight:600;"><span>' + escapeHtml(label) + '</span><span>' + pctText + '</span></div>' : '',
                '<div class="ai-usage-mini-bar" aria-hidden="true"><i class="' + barCls + '" style="width:' + (unlimitedTok ? 8 : pct) + '%"></i></div>',
                '<div class="ai-usage-mini-meta"><span>' + tokenText + '</span><span>' + (label ? '' : pctText) + '</span></div>'
            ].join('');
        }
        var w5h = quota.window_5h || null;
        var wWeek = quota.window_week || null;
        var sUsed = Math.max(0, Number(quota.search_used) || 0);
        var sLimit = quota.search_limit == null ? 0 : Number(quota.search_limit);
        var sUnlim = quota.search_unlimited === true || sLimit < 0;
        var searchText = sUnlim
            ? ('网页搜索：' + sUsed + ' · 无限')
            : ('网页搜索：' + sUsed + ' / ' + Math.max(0, sLimit) + ' 次');
        var plan = quota.is_pro ? 'Pro' : '免费';
        var planCls = quota.is_pro ? 'is-pro' : '';
        var defaultTitle = w5h ? '每 5 小时 / 每周额度' : '当前额度';
        var barsHtml = w5h
            ? buildBar('每 5 小时', w5h.used, w5h.limit, w5h.unlimited, w5h.percent)
              + (wWeek ? buildBar('每周', wWeek.used, wWeek.limit, wWeek.unlimited, wWeek.percent) : '')
            : buildBar('每 5 小时', quota.tokens_used, quota.tokens_limit, quota.tokens_unlimited, quota.tokens_percent);
        return [
            '<div class="ai-usage-mini">',
            '<div class="ai-usage-mini-head">',
            '<span class="ai-usage-mini-title">' + escapeHtml(opts.title || defaultTitle) + '</span>',
            '<span class="ai-usage-mini-badge ' + planCls + '">' + plan + '</span>',
            '</div>',
            barsHtml,
            '<div class="ai-usage-mini-search">' + searchText + '</div>',
            '</div>'
        ].join('');
    }

    async function renderAiAdminInvite(content) {
        if (!content) return;
        if (content.__xtjAiSnapshotKey !== 'renderAiAdminInvite') {
            content.__xtjAiSnapshotKey = 'renderAiAdminInvite';
            content.__xtjLastSuccessfulHtml = '';
            content.__xtjLastSuccessfulNodes = null;
        }
        content.innerHTML = '<div class="ai-invite-empty">加载中...</div>';
        var _aiGen = _aiAdminSubTabGeneration; // ★ 代数守卫：捕获当前代数
        try {
            var _invOpts = typeof _getAiAdminSignal === 'function' && _getAiAdminSignal() ? { signal: _getAiAdminSignal() } : undefined;
            var [codesRes, redemptionsRes, proUsersRes] = await Promise.allSettled([
                apiCall('GET', '/admin/ai-agent/invite-codes?page=1&page_size=50', null, _invOpts),
                apiCall('GET', '/admin/ai-agent/invite-redemptions?page=1&page_size=30', null, _invOpts),
                apiCall('GET', '/admin/ai-agent/pro-users', null, _invOpts)
            ]);
            if (_aiGen !== _aiAdminSubTabGeneration) return;
            if (codesRes.status === 'rejected' && redemptionsRes.status === 'rejected' && proUsersRes.status === 'rejected') {
                throw codesRes.reason || redemptionsRes.reason || proUsersRes.reason;
            }
            var codesData = codesRes.status === 'fulfilled' ? codesRes.value : null;
            var redemptionsData = redemptionsRes.status === 'fulfilled' ? redemptionsRes.value : null;
            var proUsersData = proUsersRes.status === 'fulfilled' ? proUsersRes.value : null;
            var codesErr = codesRes.status === 'rejected' ? codesRes.reason : null;
            var redemptionsErr = redemptionsRes.status === 'rejected' ? redemptionsRes.reason : null;
            var proUsersErr = proUsersRes.status === 'rejected' ? proUsersRes.reason : null;

            var codes = (codesData && codesData.list) || [];
            var redemptions = (redemptionsData && redemptionsData.list) || [];
            var proUsers = (proUsersData && proUsersData.list) || [];

            var html = ['<div class="ai-invite-page">'];

            html.push(
                '<div class="ai-invite-card">',
                '<div class="ai-invite-card-head"><h3>生成邀请码</h3></div>',
                '<div class="ai-invite-form-grid">',
                '<div class="ai-invite-field"><label>数量</label><input type="number" id="aiInviteCount" value="1" min="1" max="100"></div>',
                '<div class="ai-invite-field"><label>有效天数</label><input type="number" id="aiInviteDays" value="30" min="1" max="3650"></div>',
                '<div class="ai-invite-field"><label>每日 Token（旧字段，空=默认Pro，-1=无限）</label><input type="number" id="aiInviteTokenLimit" placeholder="留空即可" min="-1"></div>',
                '<div class="ai-invite-field"><label>每5小时 Token（空=档位默认，-1=无限，0=禁用）</label><input type="number" id="aiInviteToken5h" placeholder="10000000" min="-1"></div>',
                '<div class="ai-invite-field"><label>每周 Token（空=档位默认，-1=无限，0=禁用）</label><input type="number" id="aiInviteTokenWeek" placeholder="100000000" min="-1"></div>',
                '<div class="ai-invite-field"><label>每日搜索（空=无限）</label><input type="number" id="aiInviteSearchLimit" placeholder="50 或 -1" min="-1"></div>',
                '<div class="ai-invite-field"><label>每人可用次数</label><input type="number" id="aiInviteMaxUses" value="1" min="1" max="10000"></div>',
                '<div class="ai-invite-field"><label>码过期天数（空=不过期）</label><input type="number" id="aiInviteExpiresDays" placeholder="如 90" min="1"></div>',
                '<div class="ai-invite-field ai-invite-field--wide"><label>备注</label><input type="text" id="aiInviteNote" placeholder="给谁 / 用途"></div>',
                '<div class="ai-invite-actions"><button type="button" class="ai-invite-gen-btn" onclick="window._aiAdminGenInvite()">生成</button></div>',
                '</div>',
                '<div class="ai-invite-result" id="aiInviteGenResult"></div>',
                '</div>'
            );

            html.push(
                '<div class="ai-invite-card">',
                '<div class="ai-invite-card-head"><h3>邀请码列表</h3><span class="count-pill">' + codes.length + '</span></div>'
            );
            if (codesErr) {
                html.push('<div class="ai-invite-empty" style="color:var(--danger,#ef4444)">邀请码列表加载失败：' + escapeHtml(codesErr.message || '请重试') + ' <button type="button" class="btn-sm" style="margin-left:8px" onclick="window._switchAiAdminSubTab(\'invite\')">重试</button></div>');
            } else if (!codes.length) {
                html.push('<div class="ai-invite-empty">暂无邀请码，先在上方生成</div>');
            } else {
                html.push('<div class="ai-invite-table-wrap"><table><thead><tr>' +
                    '<th>邀请码</th><th>天数</th><th>每日Token</th><th>每5小时</th><th>每周</th><th>每日搜索</th><th>已用/总</th><th>状态</th><th>过期时间</th><th>备注</th><th>创建</th><th>操作</th>' +
                    '</tr></thead><tbody>');
                codes.forEach(function(c) {
                    var maxUses = c.max_uses != null ? c.max_uses : '—';
                    var used = (c.used_count || 0) + '/' + maxUses;
                    var daysVal = c.days != null ? c.days : (c.duration_days != null ? c.duration_days : (c.valid_days != null ? c.valid_days : null));
                    var daysText = daysVal !== null && daysVal !== '' ? escapeHtml(String(daysVal)) : '—';
                    var codeSafe = escapeHtml(c.code);
                    html.push(
                        '<tr>' +
                        '<td><div class="ai-invite-code-cell"><span class="ai-invite-code">' + codeSafe + '</span>' +
                        '<button type="button" class="ai-invite-copy-btn" data-code="' + codeSafe + '">复制</button></div></td>' +
                        '<td>' + daysText + '</td>' +
                        '<td>' + fmtAdminTokenLimit(c.token_limit_daily) + '</td>' +
                        '<td>' + fmtAdminWindowLimit(c.token_limit_5h) + '</td>' +
                        '<td>' + fmtAdminWindowLimit(c.token_limit_week) + '</td>' +
                        '<td>' + fmtAdminSearchLimit(c.search_limit_daily) + '</td>' +
                        '<td>' + used + '</td>' +
                        '<td>' + fmtAdminCodeStatus(c) + '</td>' +
                        '<td>' + fmtAdminExpiry(c.expires_at) + '</td>' +
                        '<td>' + escapeHtml(c.note || '—') + '</td>' +
                        '<td>' + escapeHtml(c.created_by || '—') + '</td>' +
                        '<td><button type="button" class="ai-invite-del-btn" onclick="window._aiAdminDeleteInvite(\'' + safeJsStr(c.code) + '\')">删除</button></td>' +
                        '</tr>'
                    );
                });
                html.push('</tbody></table></div>');
            }
            html.push('</div>');

            // ---- 最近激活记录和使用情况 ----
            html.push(
                '<div class="ai-invite-card">',
                '<div class="ai-invite-card-head"><h3>最近激活记录和使用情况</h3><span class="count-pill">' + redemptions.length + '</span></div>'
            );
            if (redemptionsErr) {
                html.push('<div class="ai-invite-empty" style="color:var(--danger,#ef4444)">激活记录加载失败：' + escapeHtml(redemptionsErr.message || '请重试') + ' <button type="button" class="btn-sm" style="margin-left:8px" onclick="window._switchAiAdminSubTab(\'invite\')">重试</button></div>');
            } else if (!redemptions.length) {
                html.push('<div class="ai-invite-empty">暂无激活记录</div>');
            } else {
                html.push('<div class="ai-usage-user-list">');
                redemptions.forEach(function(r) {
                    var redeemedAt = r.redeemed_at ? new Date(r.redeemed_at).toLocaleString() : '';
                    var codeMeta = r.ai_invite_codes || {};
                    var note = codeMeta.note ? (' · ' + codeMeta.note) : '';
                    html.push(
                        '<div class="ai-usage-user-card">',
                        '<div class="ai-usage-user-top">',
                        '<div class="ai-usage-user-who">',
                        '<span class="ai-usage-user-name">' + escapeHtml(r.user_name || '—') + '</span>',
                        '<span class="ai-usage-user-sub">邀请码 <span class="ai-invite-code">' + escapeHtml(r.code || '') + '</span>' + escapeHtml(note) + '</span>',
                        '<span class="ai-usage-user-sub">激活于 ' + escapeHtml(redeemedAt) + '</span>',
                        '</div>',
                        '</div>',
                        renderAdminQuotaUsageBlock(r.quota, { title: '当前额度' }),
                        '</div>'
                    );
                });
                html.push('</div>');
            }
            html.push('</div>');

            // 「今日用户使用情况」与上方「最近激活记录和使用情况」重复，已移除

            html.push(
                '<div class="ai-invite-card">',
                '<div class="ai-invite-card-head"><h3>Pro 会员</h3><span class="count-pill">' + proUsers.length + '</span></div>'
            );
            if (proUsersErr) {
                html.push('<div class="ai-invite-empty" style="color:var(--danger,#ef4444)">Pro 会员加载失败：' + escapeHtml(proUsersErr.message || '请重试') + ' <button type="button" class="btn-sm" style="margin-left:8px" onclick="window._switchAiAdminSubTab(\'invite\')">重试</button></div>');
            } else if (!proUsers.length) {
                html.push('<div class="ai-invite-empty">暂无 Pro 会员</div>');
            } else {
                html.push('<div class="ai-invite-table-wrap"><table><thead><tr>' +
                    '<th>用户名</th><th>到期时间</th><th>每5小时</th><th>每周</th><th>每日Token</th><th>每日搜索</th><th>操作</th>' +
                    '</tr></thead><tbody>');
                proUsers.forEach(function(u) {
                    var expired = u.pro_expires_at && new Date(u.pro_expires_at).getTime() < Date.now();
                    var expHtml = u.pro_expires_at
                        ? ('<span class="ai-status-pill ' + (expired ? 'is-bad' : 'is-ok') + '">' + escapeHtml(new Date(u.pro_expires_at).toLocaleString()) + '</span>')
                        : '<span class="ai-status-pill is-ok">永久</span>';
                    html.push(
                        '<tr>' +
                        '<td>' + escapeHtml(u.user_name) + '</td>' +
                        '<td>' + expHtml + '</td>' +
                        '<td>' + fmtAdminWindowLimit(u.token_limit_5h) + '</td>' +
                        '<td>' + fmtAdminWindowLimit(u.token_limit_week) + '</td>' +
                        '<td>' + fmtAdminTokenLimit(u.token_limit_daily) + '</td>' +
                        '<td>' + fmtAdminSearchLimit(u.search_limit_daily) + '</td>' +
                        '<td><button type="button" class="ai-invite-del-btn" onclick="window._aiAdminCancelPro(\'' + safeJsStr(u.user_name) + '\')">取消 Pro</button></td>' +
                        '</tr>'
                    );
                });
                html.push('</tbody></table></div>');
            }
            html.push('</div></div>');

            if (_aiGen !== _aiAdminSubTabGeneration) return; // ★ 过期请求丢弃
            content.innerHTML = html.join('');
            content.__xtjLastSuccessfulHtml = content.innerHTML;
            content.__xtjLastSuccessfulNodes = Array.from(content.childNodes || []);

            function copyText(text) {
                text = String(text || '');
                if (!text) return Promise.reject(new Error('empty'));
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    return navigator.clipboard.writeText(text);
                }
                return new Promise(function(resolve, reject) {
                    try {
                        var ta = document.createElement('textarea');
                        ta.value = text;
                        ta.setAttribute('readonly', '');
                        ta.style.position = 'fixed';
                        ta.style.left = '-9999px';
                        document.body.appendChild(ta);
                        ta.select();
                        var ok = document.execCommand('copy');
                        document.body.removeChild(ta);
                        if (ok) resolve();
                        else reject(new Error('copy failed'));
                    } catch (e) { reject(e); }
                });
            }

            function bindInviteCopyButtons(root) {
                if (!root) return;
                root.querySelectorAll('.ai-invite-copy-btn').forEach(function(btn) {
                    btn.addEventListener('click', function(e) {
                        e.preventDefault();
                        e.stopPropagation();
                        var code = btn.getAttribute('data-code') || '';
                        copyText(code).then(function() {
                            var old = btn.textContent;
                            btn.textContent = '已复制';
                            btn.classList.add('is-copied');
                            showToast('已复制：' + code);
                            setTimeout(function() {
                                btn.textContent = old || '复制';
                                btn.classList.remove('is-copied');
                            }, 1200);
                        }).catch(function() {
                            showToast('复制失败，请手动选择');
                        });
                    });
                });
            }
            bindInviteCopyButtons(content);

            function fillInviteGenResult(codes) {
                var resultBox = document.getElementById('aiInviteGenResult');
                if (!resultBox) return;
                codes = codes || [];
                if (!codes.length) {
                    resultBox.innerHTML = '';
                    return;
                }
                var rows = codes.map(function(code) {
                    var safe = escapeHtml(code);
                    return '<div class="ai-invite-gen-row">' +
                        '<span class="ai-invite-code">' + safe + '</span>' +
                        '<button type="button" class="ai-invite-copy-btn" data-code="' + safe + '">复制</button>' +
                        '</div>';
                }).join('');
                resultBox.innerHTML =
                    '<div class="ai-invite-gen-head">已生成 ' + codes.length + ' 个邀请码，点复制即可粘贴到前端</div>' +
                    rows +
                    (codes.length > 1
                        ? '<button type="button" class="ai-invite-copy-all-btn" data-codes="' + escapeHtml(codes.join('\\n')) + '">全部复制</button>'
                        : '');
                bindInviteCopyButtons(resultBox);
                var allBtn = resultBox.querySelector('.ai-invite-copy-all-btn');
                if (allBtn) {
                    allBtn.addEventListener('click', function() {
                        var all = (allBtn.getAttribute('data-codes') || '').replace(/\\n/g, '\n');
                        copyText(all).then(function() {
                            allBtn.textContent = '已全部复制';
                            showToast('已复制全部邀请码');
                            setTimeout(function() { allBtn.textContent = '全部复制'; }, 1200);
                        }).catch(function() { showToast('复制失败'); });
                    });
                }
            }

            // 注册全局操作函数
            window._aiAdminGenInvite = async function() {
                var count = parseInt(document.getElementById('aiInviteCount').value, 10) || 1;
                var days = parseInt(document.getElementById('aiInviteDays').value, 10) || 30;
                var tokenLimit = document.getElementById('aiInviteTokenLimit').value;
                var token5hEl = document.getElementById('aiInviteToken5h');
                var tokenWeekEl = document.getElementById('aiInviteTokenWeek');
                var token5h = token5hEl ? token5hEl.value : '';
                var tokenWeek = tokenWeekEl ? tokenWeekEl.value : '';
                var searchLimit = document.getElementById('aiInviteSearchLimit').value;
                var maxUses = parseInt(document.getElementById('aiInviteMaxUses').value, 10) || 1;
                var expiresDays = document.getElementById('aiInviteExpiresDays').value;
                var note = document.getElementById('aiInviteNote').value;

                var body = {
                    count: count,
                    days: days,
                    token_limit_daily: tokenLimit === '' ? null : Number(tokenLimit),
                    token_limit_5h: token5h === '' ? null : Number(token5h),
                    token_limit_week: tokenWeek === '' ? null : Number(tokenWeek),
                    search_limit_daily: searchLimit === '' ? null : Number(searchLimit),
                    max_uses: maxUses,
                    expires_days: expiresDays === '' ? null : Number(expiresDays),
                    note: note
                };
                try {
                    var res = await apiCall('POST', '/admin/ai-agent/invite-codes', body);
                    if (res && res.ok) {
                        var genCodes = res.codes || [];
                        showToast('邀请码生成成功');
                        // 先刷新列表，再回填「可复制」结果区（避免被重绘清掉）
                        await renderAiAdminInvite(content);
                        fillInviteGenResult(genCodes);
                    } else {
                        showToast((res && res.error) || '生成失败');
                    }
                } catch(e) {
                    showToast('生成失败: ' + e.message);
                }
            };

            window._aiAdminDeleteInvite = async function(code) {
                // ★ 修复 M-14：降级分支此前【无任何确认】直接删除邀请码（破坏性操作）。
                //   改为回退到原生 confirm()，保证「降级」只影响弹窗样式、不影响安全语义。
                if (!window.showConfirm) {
                    if (!window.confirm('确定删除邀请码 ' + code + ' 吗？')) return;
                    try {
                        await apiCall('DELETE', '/admin/ai-agent/invite-codes/' + encodeURIComponent(code));
                        showToast('已删除');
                        renderAiAdminInvite(content);
                    } catch(e) { showToast('删除失败: ' + e.message); }
                    return;
                }
                window.showConfirm('删除邀请码', '确定删除邀请码 ' + code + ' 吗？', '删除', async function() {
                    try {
                        await apiCall('DELETE', '/admin/ai-agent/invite-codes/' + encodeURIComponent(code));
                        showToast('已删除');
                        renderAiAdminInvite(content);
                    } catch(e) { showToast('删除失败: ' + e.message); }
                });
            };

            window._aiAdminCancelPro = async function(userName) {
                async function doCancel() {
                    try {
                        // 管理端走 verifyToken 的专用接口，不要调用户侧 /api/agent/pro/activate
                        var res = await apiCall('POST', '/admin/ai-agent/pro-users/cancel', { user_name: userName });
                        if (res && res.ok === false) throw new Error(res.error || '取消失败');
                        showToast('已取消 Pro');
                        renderAiAdminInvite(content);
                    } catch(e) { showToast('取消失败: ' + e.message); }
                }
                if (!window.showConfirm) {
                    // ★ 修复 M-15：同 M-14，降级分支此前无确认直接取消 Pro（影响付费权益）。
                    if (!window.confirm('确定取消 ' + userName + ' 的 Pro 会员吗？')) return;
                    await doCancel();
                    return;
                }
                window.showConfirm('取消 Pro', '确定取消 ' + userName + ' 的 Pro 会员吗？', '取消Pro', function() {
                    doCancel();
                });
            };
        } catch(e) {
            if (_aiGen !== _aiAdminSubTabGeneration || (e && e.name === 'AbortError')) return; // ★ 过期/已取消请求丢弃
            if (typeof renderAdminTabLoadError === 'function') {
                renderAdminTabLoadError(content, 'ai', e);
            } else {
                content.innerHTML = '<div style="text-align:center;padding:24px;color:var(--danger,#ef4444)">加载失败: ' + escapeHtml(e.message) + '<div style="margin-top:12px;"><button type="button" class="btn-sm" onclick="window._switchAiAdminSubTab(\'invite\')">重新加载</button></div></div>';
            }
        }
    }

    async function renderAiAdminUserConvs(content) {
        if (!content || !_aiAdminConvUser) return;
        var _convDaysRaw = window._aiUsageDays === undefined ? '30' : String(window._aiUsageDays);
        var _convDays = _convDaysRaw === 'all' ? 'all' : _convDaysRaw;
        var snapshotKey='renderAiAdminUserConvs|'+(_aiAdminConvUser || '')+'|'+(_aiAdminConvId || '')+'|'+_convDays;
        if(content.__xtjAiSnapshotKey!==snapshotKey){content.__xtjAiSnapshotKey=snapshotKey;content.__xtjLastSuccessfulHtml='';content.__xtjLastSuccessfulNodes=null;}
        content.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted)">加载中...</div>';
        var _aiGen = _aiAdminSubTabGeneration; // ★ 代数守卫：捕获当前代数
        try {
            var _convOpts = typeof _getAiAdminSignal === 'function' && _getAiAdminSignal() ? { signal: _getAiAdminSignal() } : undefined;
            var data = await apiCall('GET', '/admin/ai-agent/conversations?user_name=' + encodeURIComponent(_aiAdminConvUser) + '&days=' + encodeURIComponent(_convDays), null, _convOpts);
            var convs = data && data.conversations ? data.conversations : [];
            var _winVal = data && data.window_days ? String(data.window_days) : _convDays;
            var _winLabel = _winVal === 'all' ? '全部历史' : ('近 ' + _winVal + ' 天');

            var html = [
                '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:8px;">' +
                '<button class="ai-admin-back" style="margin:0;" onclick="window._backAiUserList()">← 返回用户列表</button>' +
                '<button type="button" class="btn-sm primary" id="aiExportCurrentUserBtn">导出该用户训练数据</button>' +
                '</div>',
                '<div class="ai-conv-header"><h3>' + escapeHtml(_aiAdminConvUser) + ' 的会话</h3><div class="conv-stat-line">共 ' + convs.length + ' 个会话（' + escapeHtml(_winLabel) + '）</div></div>'
            ];

            if(data.truncated)html.push('<p role="status">仅显示本次已加载消息中的会话，早期统计可能不完整。</p>');
            if (!convs.length) {
                html.push('<div style="text-align:center;padding:30px;color:var(--text-muted)">该用户暂无 AI 聊天记录</div>');
            } else {
                html.push('<div class="ai-conversation-list">');
                convs.forEach(function(c) {
                    var cid = escapeHtml(c.conversation_id);
                    var created = c.created_at ? new Date(c.created_at).toLocaleString() : '';
                    var lastAt = c.last_at ? new Date(c.last_at).toLocaleString() : '';
                    html.push('<div class="ai-conversation-item" data-conv-id="' + cid + '">');
                    html.push('<div class="conv-id">' + (c.conversation_id === 'legacy' ? '旧数据' : (c.conversation_id ? escapeHtml(String(c.conversation_id).slice(0, 14)) : '-')) + '</div>');
                    html.push('<div class="ai-conv-time">' + created + '</div>');
                    html.push('<div class="conv-stats">');
                    html.push('<span>' + c.message_count + ' 条</span>');
                    if (c.total_tokens) html.push('<span>' + (c.total_tokens || 0).toLocaleString() + ' tokens</span>');
                    if (c.total_cost) html.push('<span>¥' + (c.total_cost || 0).toFixed(6) + '</span>');
                    if (c.last_thinking_mode && c.last_thinking_mode !== 'off') html.push('<span>思考：' + escapeHtml(c.last_thinking_mode) + '</span>');
                    html.push('</div>');
                    html.push('</div>');
                });
                html.push('</div>');
            }

            if (_aiGen !== _aiAdminSubTabGeneration) return; // ★ 过期请求丢弃
            content.innerHTML = html.join('\n');
            content.__xtjLastSuccessfulHtml=content.innerHTML;
            content.__xtjLastSuccessfulNodes=Array.from(content.childNodes || []);

            var exportUserBtn = content.querySelector('#aiExportCurrentUserBtn');
            if (exportUserBtn) {
                var targetForExport = _aiAdminConvUser;
                exportUserBtn.addEventListener('click', function() {
                    exportAiTrainingDataset(targetForExport, exportUserBtn);
                });
            }

            // 绑定点击
            content.querySelectorAll('.ai-conversation-item').forEach(function(item) {
                var cid = item.dataset.convId;
                if (cid) {
                    item.addEventListener('click', function() {
                        _aiAdminConvId = cid;
                        renderAiAdminContent();
                    });
                }
            });

            if (!window._backAiUserList) {
                window._backAiUserList = function() {
                    _aiAdminConvUser = null;
                    _aiAdminConvId = null;
                    renderAiAdminContent();
                };
            }
        } catch(e) {
            if (_aiGen !== _aiAdminSubTabGeneration || (e && e.name === 'AbortError')) return; // ★ 过期/已取消请求丢弃
            console.error('[XTJ Admin AI History Error]', { view: 'conversations', user: _aiAdminConvUser, convId: _aiAdminConvId, error: e, detail: e && e.data && e.data.detail });
            renderAdminTabLoadError(content,'ai',e);
        }
    }

    async function renderAiAdminConvDetail(content, olderCursor) {
        if (!content || !_aiAdminConvUser || !_aiAdminConvId) return;
        var snapshotKey='renderAiAdminConvDetail|'+(_aiAdminConvUser || '')+'|'+(_aiAdminConvId || '');
        if(content.__xtjAiSnapshotKey!==snapshotKey){content.__xtjAiSnapshotKey=snapshotKey;content.__xtjLastSuccessfulHtml='';content.__xtjLastSuccessfulNodes=null;}
        content.innerHTML = '<div style="text-align:center;padding:30px;color:var(--text-muted)">加载中...</div>';
        var _aiGen = _aiAdminSubTabGeneration; // ★ 代数守卫：捕获当前代数
        try {
            var url='/admin/ai-agent/conversation?user_name='+encodeURIComponent(_aiAdminConvUser)+'&conversation_id='+encodeURIComponent(_aiAdminConvId);
            if(olderCursor)url+='&before_id='+encodeURIComponent(olderCursor.before_id)+'&before_at='+encodeURIComponent(olderCursor.before_at);
            var _detailOpts = typeof _getAiAdminSignal === 'function' && _getAiAdminSignal() ? { signal: _getAiAdminSignal() } : undefined;
            var data=await apiCall('GET',url,null,_detailOpts);
            var fresh=data && Array.isArray(data.messages) ? data.messages : [];
            var msgs=olderCursor ? fresh.concat(content.__xtjAiMessages || []) : fresh;
            var ids=new Set();msgs=msgs.filter(function(m){if(ids.has(m.id))return false;ids.add(m.id);return true;});
            content.__xtjAiMessages=msgs;

            // 统计
            var totalTokens = 0, totalCost = 0;
            msgs.forEach(function(m) {
                if (m.role === 'assistant' && m.usage) {
                    totalTokens += m.usage.total_tokens || 0;
                    if (m.usage.cost) totalCost += m.usage.cost;
                }
            });

            var html = [
                '<button class="ai-admin-back" onclick="window._backAiConvList()">← 返回会话列表</button>',
                '<div class="ai-conv-header"><h3>' + escapeHtml(_aiAdminConvUser) + ' · ' + escapeHtml(_aiAdminConvId.slice(0, 14)) + '</h3><div class="conv-stat-line">' + msgs.length + ' 条消息 · ' + (totalTokens || 0).toLocaleString() + ' tokens · ¥' + totalCost.toFixed(6) + '</div></div>',
                '<div class="ai-conv-view">'
            ];

            msgs.forEach(function(m) {
                var role = m.role === 'assistant' ? 'assistant' : 'user';
                var label = role === 'assistant' ? 'AI' : escapeHtml(_aiAdminConvUser);
                var time = m.created_at ? new Date(m.created_at).toLocaleString() : '';
                html.push('<div class="msg-row ' + role + '">');
                html.push('<div class="msg-content-wrap">');
                // 思考过程（与前端一致的可折叠样式）
                if (m.reasoning) {
                    var rIdRaw = String(m.id || '') || Math.random().toString(36).slice(2, 8);
                    // ★ 修复：id 属性用 escapeHtml，onclick JS 字符串参数用 safeJsStr，两端取同一原始 id
                    var rIdAttr = 'think_' + escapeHtml(rIdRaw);
                    var rIdJs = 'think_' + safeJsStr(rIdRaw);
                    html.push('<div class="ai-thinking-admin" id="' + rIdAttr + '">');
                    html.push('<button type="button" class="ai-thinking-toggle-admin" onclick="var p=document.getElementById(\'' + rIdJs + '\');if(p){var exp=p.classList.toggle(\'expanded\');this.setAttribute(\'aria-expanded\',exp?\'true\':\'false\');}" aria-expanded="false">');
                    html.push('<span class="ai-thinking-label-admin">思考</span>');
                    html.push('<span class="ai-thinking-caret-admin">▾</span>');
                    html.push('</button>');
                    html.push('<div class="ai-thinking-panel-admin">' + escapeHtml(m.reasoning) + '</div>');
                    html.push('</div>');
                }
                html.push('<div class="msg-bubble">' + escapeHtml(m.content || '') + '</div>');
                html.push('<div class="msg-role-label">' + label + ' · ' + time + '</div>');
                // token 信息
                if (m.role === 'assistant' && m.usage) {
                    html.push('<div class="ai-token-meta">');
                    if (m.usage.total_tokens) html.push('<span>输入 ' + m.usage.prompt_tokens + '</span><span>输出 ' + m.usage.completion_tokens + '</span><span>合计 ' + m.usage.total_tokens + '</span>');
                    if (m.usage.cost !== null && m.usage.cost !== undefined) html.push('<span>¥' + Number(m.usage.cost).toFixed(6) + '</span>');
                    if (m.usage.thinking_mode && m.usage.thinking_mode !== 'off') html.push('<span>思考：' + escapeHtml(m.usage.thinking_mode) + '</span>');
                    html.push('</div>');
                }
                html.push('</div></div>');
            });

            html.push('</div>');
            if(data.next_cursor)html.push('<button type="button" id="aiAdminOlderMessages">加载更早消息</button>');
            if(data.truncated)html.push('<p role="status">仅显示最近的旧格式消息。</p>');
            if (_aiGen !== _aiAdminSubTabGeneration) return; // ★ 过期请求丢弃
            content.innerHTML = html.join('\n');
            content.__xtjLastSuccessfulHtml=content.innerHTML;
            content.__xtjLastSuccessfulNodes=Array.from(content.childNodes || []);
            var olderButton=content.querySelector('#aiAdminOlderMessages');
            if(olderButton)olderButton.onclick=function(){olderButton.disabled=true;renderAiAdminConvDetail(content,data.next_cursor).finally(function(){if(olderButton.isConnected)olderButton.disabled=false;});};

            if (!window._backAiConvList) {
                window._backAiConvList = function() {
                    _aiAdminConvId = null;
                    renderAiAdminContent();
                };
            }
        } catch(e) {
            if (_aiGen !== _aiAdminSubTabGeneration || (e && e.name === 'AbortError')) return; // ★ 过期/已取消请求丢弃
            console.error('[XTJ Admin AI History Error]', { view: 'conversation', user: _aiAdminConvUser, convId: _aiAdminConvId, error: e, detail: e && e.data && e.data.detail });
            renderAdminTabLoadError(content,'ai',e);
        }
    }

    const adminIcons = {
        user: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path><circle cx="12" cy="7" r="4"></circle></svg>',
        device: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="2" width="14" height="20" rx="2" ry="2"></rect><line x1="12" y1="18" x2="12.01" y2="18"></line></svg>',
        network: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="2" y1="12" x2="22" y2="12"></line><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"></path></svg>',
        chart: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg>',
        mapPin: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z"></path><circle cx="12" cy="10" r="3"></circle></svg>',
        warning: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>',
        fingerprint: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><path d="M9 10v1a3 3 0 0 0 6 0v-1"></path><path d="M9 14v1a3 3 0 0 0 6 0v-1"></path></svg>',
        history: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><polyline points="12 6 12 12 16 14"></polyline></svg>',
        battery: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><rect x="2" y="7" width="16" height="10" rx="2" ry="2"></rect><line x1="22" y1="11" x2="22" y2="13"></line></svg>',
        disk: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><ellipse cx="12" cy="5" rx="9" ry="3"></ellipse><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"></path><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"></path></svg>',
        wifi: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align:middle"><path d="M5 12.55a11 11 0 0 1 14.08 0"></path><path d="M1.42 9a16 16 0 0 1 21.16 0"></path><path d="M8.53 16.11a6 6 0 0 1 6.95 0"></path><line x1="12" y1="20" x2="12.01" y2="20"></line></svg>'
    };

    // ===================== 实时在线仪表盘 =====================
    var onlineRefreshTimer = null;
    function renderOnlineTab(el) {
        loadOnlineData(el);
        if (onlineRefreshTimer) clearInterval(onlineRefreshTimer);
        onlineRefreshTimer = setInterval(function() {
            if (currentTab === 'online') {
                if (!document.hidden) loadOnlineData(el);
            } else {
                clearInterval(onlineRefreshTimer);
                onlineRefreshTimer = null;
            }
        }, 30000);
    }
    async function loadOnlineData(el) {
        try {
            // The standalone admin page owns its authenticated request path.
            // Do not depend on the frontend-only xtjProtectedFetch helper here.
            var data = await apiCall('GET', '/admin/stats/online');
            var h = '<div class="card" style="border:none;box-shadow:none;background:transparent;padding:0">';
            h += '<div style="display:flex;align-items:center;gap:10px;margin-bottom:8px"><div style="width:10px;height:10px;border-radius:50%;background:#10b981;box-shadow:0 0 8px rgba(16,185,129,0.8)"></div><h3 style="margin:0;font-size:20px;font-weight:600">实时在线</h3></div>';
            h += '<p style="color:var(--text-secondary);font-size:14px;margin-bottom:24px">最近 5 分钟有活动的用户 · 每 30 秒自动刷新</p>';
            
            h += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;margin-bottom:24px">';
            h += '<div class="card" style="margin:0;display:flex;align-items:center;gap:16px;padding:20px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px"><div style="padding:12px;border-radius:12px;background:rgba(16,185,129,0.1);color:#10b981;display:flex">' + adminIcons.user + '</div><div><div style="font-size:28px;font-weight:700;line-height:1;font-family:system-ui">' + (data.online_count || 0) + '</div><div style="font-size:13px;color:var(--text-secondary);margin-top:6px;font-weight:500">在线人数</div></div></div>';
            var ds = data.device_stats || {};
            h += '<div class="card" style="margin:0;display:flex;align-items:center;gap:16px;padding:20px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px"><div style="padding:12px;border-radius:12px;background:rgba(59,130,246,0.1);color:#3b82f6;display:flex">' + adminIcons.device + '</div><div style="display:flex;gap:20px;flex-wrap:wrap">';
            h += '<div><div style="font-size:20px;font-weight:700;line-height:1;font-family:system-ui">' + (ds.mobile || 0) + '</div><div style="font-size:12px;color:var(--text-secondary);margin-top:4px">手机</div></div>';
            h += '<div><div style="font-size:20px;font-weight:700;line-height:1;font-family:system-ui">' + (ds.desktop || 0) + '</div><div style="font-size:12px;color:var(--text-secondary);margin-top:4px">电脑</div></div>';
            if (ds.tablet) h += '<div><div style="font-size:20px;font-weight:700;line-height:1;font-family:system-ui">' + ds.tablet + '</div><div style="font-size:12px;color:var(--text-secondary);margin-top:4px">平板</div></div>';
            if (ds.unknown) h += '<div><div style="font-size:20px;font-weight:700;line-height:1;font-family:system-ui">' + ds.unknown + '</div><div style="font-size:12px;color:var(--text-secondary);margin-top:4px">未知</div></div>';
            h += '</div></div>';
            h += '</div>';
            
            if (data.users && data.users.length > 0) {
                h += '<div class="card" style="padding:0;overflow:hidden;border:1px solid var(--border);border-radius:12px"><div class="table-wrap" style="margin:0"><table style="margin:0;width:100%;border-collapse:collapse"><thead style="background:var(--bg-secondary)"><tr><th style="padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500">用户</th><th style="padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500">设备</th><th style="padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500">IP' + (_showSensitiveInSession ? '' : '<button class="btn-sm" type="button" style="margin-left:6px;font-size:11px;padding:1px 7px;border-radius:5px;" onclick="window.revealSensitive()">显示</button>') + '</th><th style="padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500">位置</th><th style="padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500">最后活动</th><th style="padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500">操作</th></tr></thead><tbody>';
                data.users.forEach(function(u) {
                    var ipLocation = window.XtjIpLocation.locationForIp(u.ip_location, u.ip, u.ip);
                    var ipLocationText = adminFormatLocation(ipLocation);
                    h += '<tr style="border-bottom:1px solid var(--border)">';
                    h += '<td style="padding:12px 16px"><b>' + escapeHtml(u.user_name) + '</b></td>';
                    h += '<td style="padding:12px 16px;color:var(--text-secondary)">' + escapeHtml(u.device_label || [u.device_type, u.os, u.browser, u.model].filter(Boolean).join(' · ') || '浏览器未提供设备信息') + '</td>';
                    // ★ M-10：默认遮罩，需精确值时点「显示完整 IP」
                    h += '<td style="padding:12px 16px;font-family:var(--font-mono, monospace);font-size:13px;color:var(--text-secondary)">' + escapeHtml(_showSensitiveInSession ? (u.ip || '未记录') : maskIp(u.ip)) + '</td>';
                    h += '<td style="padding:12px 16px;color:var(--text-secondary)">' + escapeHtml(_showSensitiveInSession ? (ipLocationText || '未解析') : maskGeo(ipLocationText)) + '</td>';
                    h += '<td style="padding:12px 16px;color:var(--text-secondary)">' + formatTime(u.last_active) + '</td>';
                    h += '<td style="padding:12px 16px"><button class="btn-sm" style="border-radius:6px; white-space:nowrap" onclick="loadUserProfile(\'' + safeJsStr(u.user_name) + '\')">画像</button></td></tr>';
                });
                h += '</tbody></table></div></div>';
            } else {
                h += '<div class="card" style="text-align:center;padding:40px;color:var(--text-secondary);background:var(--bg-secondary);border:1px dashed var(--border);border-radius:12px">当前没有在线用户</div>';
            }
            h += '</div>';
            el.innerHTML = h;
        } catch(e) {
            if (isFetchAbortError(e)) return;
            el.innerHTML = '<div class="card"><div class="empty">加载失败: ' + escapeHtml(formatAdminErrorMessage(e, '网络错误')) + '</div></div>';
        }
    }

    // ===================== 用户画像聚合页 =====================
    var profileCurrentUser = '';
    var _profileLoadGeneration = 0;
    window.clearUserProfile = function() {
        _profileLoadGeneration++;
        profileCurrentUser = '';
        var panel = document.getElementById('tabProfile');
        if (panel) renderProfileTab(panel);
    };
    window.loadUserProfile = function(userName, skipOuterRender) {
        userName = String(userName || '').trim();
        if (!userName) {
            window.clearUserProfile();
            return;
        }
        profileCurrentUser = userName;
        
        if (!skipOuterRender) {
            if (currentTab !== 'profile') {
                switchTab('profile');
            } else {
                var panel = document.getElementById('tabProfile');
                if (panel) renderProfileTab(panel);
            }
            return;
        }

        var dir = document.getElementById('profileDirectory');
        if (!dir) return;
        var gen = ++_profileLoadGeneration;

        apiCall('GET', '/admin/user-profile?user_name=' + encodeURIComponent(userName))
            .then(function(profile) {
                if (gen !== _profileLoadGeneration || document.getElementById('profileDirectory') !== dir) return;
                renderUserProfile(dir, profile);
                dir.style.animation = 'fadeIn 0.3s ease';
            })
            .catch(function(e) {
                if (gen !== _profileLoadGeneration || document.getElementById('profileDirectory') !== dir) return;
                dir.innerHTML = '<div class="empty">加载失败: ' + escapeHtml(e.message || '') + '</div>';
            });
    };
    function renderUserProfile(el, p) {
        p = Object.assign({},p,{latest_location:window.XtjIpLocation.locationForIp(p.latest_location,p.latest_ip,p.latest_ip)});
        var cardStyle = 'margin:0;padding:20px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px;display:flex;flex-direction:column;gap:12px;font-size:14px;color:var(--text-secondary)';
        var rowStyle = 'display:flex;justify-content:space-between;align-items:center;border-bottom:1px dashed var(--border);padding-bottom:8px';
        var valStyle = 'color:var(--text);font-weight:500;font-family:system-ui';
        var titleStyle = 'display:flex;align-items:center;gap:8px;font-size:16px;font-weight:600;color:var(--text);margin-bottom:8px';

        var h = '<div class="card" style="border:none;box-shadow:none;background:transparent;padding:0">';
        h += '<div style="display:flex;align-items:center;gap:12px;margin-bottom:24px"><div style="padding:10px;border-radius:12px;background:rgba(99,102,241,0.1);color:#6366f1;display:flex">' + adminIcons.user + '</div><h3 style="margin:0;font-size:22px;font-weight:600">' + escapeHtml(p.user_name) + ' 的画像</h3></div>';
        h += '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(300px,1fr));gap:20px;margin-bottom:32px">';
        
        // 设备卡片
        h += '<div class="card" style="' + cardStyle + '">';
        h += '<div style="' + titleStyle + '"><span style="color:#3b82f6;display:flex">' + adminIcons.device + '</span>最新设备</div>';
        var dev = p.latest_device || {};
        var devTypeRaw = String(dev.type || '').trim().toLowerCase();
        var devTypeLabel = devTypeRaw === 'mobile' ? '手机' : (devTypeRaw === 'desktop' ? '电脑' : (devTypeRaw === 'tablet' ? '平板' : (!devTypeRaw || devTypeRaw === 'unknown' ? '未知' : dev.type)));
        h += '<div style="' + rowStyle + '"><span>类型</span><span style="' + valStyle + '">' + escapeHtml(devTypeLabel) + '</span></div>';
        h += '<div style="' + rowStyle + '"><span>OS</span><span style="' + valStyle + '">' + escapeHtml(dev.os || '-') + '</span></div>';
        h += '<div style="' + rowStyle + '"><span>浏览器</span><span style="' + valStyle + '">' + escapeHtml(dev.browser || '-') + '</span></div>';
        h += '<div style="' + rowStyle + '"><span>型号</span><span style="' + valStyle + '">' + escapeHtml(dev.model || '未知') + '</span></div>';
        if (dev.device_meta) {
            var dm = dev.device_meta;
            if (dm.screen) h += '<div style="' + rowStyle + '"><span>屏幕</span><span style="' + valStyle + '">' + escapeHtml(dm.screen) + '</span></div>';
            if (dm.hardware_concurrency) h += '<div style="' + rowStyle + '"><span>CPU/内存</span><span style="' + valStyle + '">' + escapeHtml(String(dm.hardware_concurrency)) + '核 / ' + escapeHtml(String(dm.device_memory_gb || '?')) + 'GB</span></div>';
            if (dm.battery_info) {
                var bat = dm.battery_info;
                h += '<div style="' + rowStyle + '"><span>电量 ' + adminIcons.battery + '</span><span style="' + valStyle + '">' + Math.round((Number(bat.level) || 0) * 100) + '% ' + (bat.charging ? '充电中' : '') + '</span></div>';
            }
            if (dm.storage_estimate) h += '<div style="' + rowStyle + '"><span>存储 ' + adminIcons.disk + '</span><span style="' + valStyle + '">' + ((Number(dm.storage_estimate.quota) || 0) / 1073741824).toFixed(1) + 'GB</span></div>';
            if (dm.network) h += '<div style="' + rowStyle + '"><span>网络 ' + adminIcons.wifi + '</span><span style="' + valStyle + '">' + escapeHtml(dm.network.effective_type || '') + ' / ' + escapeHtml(String(dm.network.downlink_mbps || '?')) + 'Mbps</span></div>';
            if (dm.media_devices) {
                var md = dm.media_devices;
                h += '<div style="' + rowStyle + '"><span>媒体设备</span><span style="' + valStyle + '">\ud83c\udf99\ufe0f' + escapeHtml(String(md.audioinput || 0)) + ' \ud83d\udd0a' + escapeHtml(String(md.audiooutput || 0)) + ' \ud83d\udcf7' + escapeHtml(String(md.videoinput || 0)) + '</span></div>';
            }
        }
        h += '</div>';

        // 网络卡片
        h += '<div class="card" style="' + cardStyle + '">';
        h += '<div style="' + titleStyle + '"><span style="color:#10b981;display:flex">' + adminIcons.network + '</span>网络信息</div>';
        // ★ M-10：画像页含 IP / 精确地址 / GPS 坐标 / 邮编，均为高敏感字段，默认全部遮罩。
        //   排查需要精确值时点标题栏「显示完整信息」（仅本次会话有效，刷新即复原）。
        h += '<div style="' + rowStyle + '"><span>IP' + (_showSensitiveInSession ? '' : ' <button class="btn-sm" type="button" style="font-size:11px;padding:1px 7px;border-radius:5px;" onclick="window.revealSensitive()">显示</button>') + '</span><span class="ip-text">' + escapeHtml(_showSensitiveInSession ? (p.latest_ip || '未记录') : (p.latest_ip ? maskIp(p.latest_ip) : '未记录')) + '</span></div>';
        if (p.latest_location) {
            var ipLocationLabel = adminFormatLocation(p.latest_location);
            h += '<div style="' + rowStyle + ';flex-direction:column;align-items:flex-start;gap:6px"><span>IP 推测地区</span><span style="' + valStyle + ';align-self:flex-end;text-align:right">' + escapeHtml(_showSensitiveInSession ? ipLocationLabel : maskGeo(ipLocationLabel)) + '</span></div>';
            if (Number.isFinite(p.latest_location.latitude) && Number.isFinite(p.latest_location.longitude)) {
                // These are the provider's IP estimates, never device GPS.
                h += '<div style="' + rowStyle + '"><span>IP 估计坐标</span><span style="' + valStyle + '">' + (_showSensitiveInSession ? (String(p.latest_location.latitude) + ', ' + String(p.latest_location.longitude)) : '***.***, ***.***（已遮罩）') + '</span></div>';
            }
            if (p.latest_location.country_code) h += '<div style="' + rowStyle + '"><span>国家代码</span><span style="' + valStyle + '">' + escapeHtml(p.latest_location.country_code) + '</span></div>';
            if (p.latest_location.postal) h += '<div style="' + rowStyle + '"><span>邮编</span><span style="' + valStyle + '">' + (_showSensitiveInSession ? escapeHtml(p.latest_location.postal) : escapeHtml(String(p.latest_location.postal).slice(0, 2) + '***')) + '</span></div>';
        }
        var profileAsn = p.latest_asn || (p.latest_location && (p.latest_location.isp || p.latest_location.asn || p.latest_location.org) ? p.latest_location : null);
        if (profileAsn) {
            if (profileAsn.isp || profileAsn.org) h += '<div style="' + rowStyle + ';flex-direction:column;align-items:flex-start;gap:6px;border-top:1px dashed var(--border);padding-top:8px"><span>ISP</span><span style="' + valStyle + ';align-self:flex-end;text-align:right">' + escapeHtml(profileAsn.isp || profileAsn.org || '') + '</span></div>';
            if (profileAsn.asn) h += '<div style="' + rowStyle + '"><span>ASN</span><span style="' + valStyle + '">' + escapeHtml(String(profileAsn.asn)) + '</span></div>';
            if (profileAsn.is_proxy) h += '<div style="' + rowStyle + '"><span>代理</span><span style="color:var(--danger);font-weight:600;display:flex;align-items:center;gap:4px">' + adminIcons.warning + ' 是</span></div>';
            if (profileAsn.is_vpn) h += '<div style="' + rowStyle + '"><span>VPN</span><span style="color:var(--danger);font-weight:600">是</span></div>';
            if (profileAsn.is_tor) h += '<div style="' + rowStyle + '"><span>Tor</span><span style="color:var(--danger);font-weight:600">是</span></div>';
            if (profileAsn.is_hosting) h += '<div style="' + rowStyle + '"><span>数据中心</span><span style="color:var(--warning);font-weight:600">是</span></div>';
        }
        h += '</div>';

        // 统计卡片
        h += '<div class="card" style="' + cardStyle + '">';
        h += '<div style="' + titleStyle + '"><span style="color:#f59e0b;display:flex">' + adminIcons.chart + '</span>活动概览</div>';
        h += '<div style="' + rowStyle + '"><span>总访问</span><span style="' + valStyle + '">' + (p.total_visits || 0) + ' 次</span></div>';
        h += '<div style="' + rowStyle + '"><span>注册时间</span><span style="' + valStyle + '">' + escapeHtml(formatTime(p.registered_at) || '-') + '</span></div>';
        h += '<div style="' + rowStyle + '"><span>确认登录</span><span style="' + valStyle + '">' + (p.total_logins || 0) + ' 次</span></div>';
        h += '<div style="' + rowStyle + ';border-bottom:none;flex-direction:column;align-items:flex-start;gap:6px"><span>首次登录</span><span style="' + valStyle + ';align-self:flex-end">' + escapeHtml(formatTime(p.first_login) || '-') + '</span></div>';
        h += '<div style="' + rowStyle + ';border-top:1px dashed var(--border);padding-top:8px;border-bottom:none;flex-direction:column;align-items:flex-start;gap:6px"><span>最近登录</span><span style="' + valStyle + ';align-self:flex-end">' + escapeHtml(formatTime(p.last_login) || '-') + '</span></div>';
        h += '</div></div>';
        // 代理警报
        if (p.proxy_alerts && p.proxy_alerts.length > 0) {
            h += '<div class="card" style="margin:12px 0;border-left:3px solid var(--danger)"><h4>\u26a0\ufe0f 代理/VPN 警报 (' + p.proxy_alerts.length + ')</h4>';
            h += '<div class="table-wrap"><table><thead><tr><th>风险</th><th>IP</th><th>触发信号</th><th>时间</th></tr></thead><tbody>';
            p.proxy_alerts.forEach(function(a) {
                var color = a.risk_level === 'critical' ? 'var(--danger)' : 'var(--warning)';
                var signals = a.risk_signals ? a.risk_signals.join(', ') : (a.timezone_match || a.reason || '');
                h += '<tr><td style="color:' + color + ';font-weight:600">' + escapeHtml(a.risk_level) + '</td>';
                h += '<td>' + escapeHtml(a.ip || '') + '</td>';
                h += '<td style="font-size:12px">' + escapeHtml(signals) + '</td>';
                h += '<td>' + formatTime(a.time) + '</td></tr>';
            });
            h += '</tbody></table></div></div>';
        }
        // IP 历史
        var tableWrapStyle = 'padding:0;overflow:hidden;border:1px solid var(--border);border-radius:12px;margin-bottom:24px';
        var thStyle = 'padding:12px 16px;text-align:left;border-bottom:1px solid var(--border);color:var(--text-secondary);font-weight:500;background:var(--bg-secondary)';
        var tdStyle = 'padding:12px 16px;color:var(--text-secondary);border-bottom:1px solid var(--border)';
        
        if (p.unique_ips && p.unique_ips.length > 0) {
            h += '<h4 style="margin:0 0 12px 0;font-size:16px;display:flex;align-items:center;gap:8px"><span style="color:#8b5cf6;display:flex">' + adminIcons.mapPin + '</span> IP 历史 <span style="font-size:12px;background:var(--bg-secondary);padding:2px 8px;border-radius:10px;color:var(--text-secondary)">' + p.unique_ips.length + '</span></h4>';
            h += '<div class="card" style="' + tableWrapStyle + '"><div class="table-wrap" style="margin:0"><table style="margin:0;width:100%;border-collapse:collapse"><thead><tr><th style="'+thStyle+'">IP</th><th style="'+thStyle+'">位置</th><th style="'+thStyle+'">次数</th><th style="'+thStyle+'">首次</th><th style="'+thStyle+'">最后</th></tr></thead><tbody>';
            p.unique_ips.forEach(function(ip) {
                h += '<tr style="border-bottom:1px solid var(--border)"><td style="' + tdStyle + '"><span class="ip-text">' + escapeHtml(ip.ip) + '</span></td>';
                h += '<td style="' + tdStyle + '">' + escapeHtml(adminFormatLocation(window.XtjIpLocation.locationForIp(ip.location,ip.ip,ip.ip))) + '</td>';
                h += '<td style="' + tdStyle + ';font-family:system-ui;font-weight:500;color:var(--text)">' + ip.count + '</td>';
                h += '<td style="' + tdStyle + ';font-size:13px">' + formatTime(ip.first_seen) + '</td>';
                h += '<td style="' + tdStyle + ';font-size:13px">' + formatTime(ip.last_seen) + '</td></tr>';
            });
            h += '</tbody></table></div></div>';
        }
        // 设备历史
        if (p.unique_devices && p.unique_devices.length > 0) {
            h += '<h4 style="margin:0 0 12px 0;font-size:16px;display:flex;align-items:center;gap:8px"><span style="color:#3b82f6;display:flex">' + adminIcons.history + '</span> 设备历史 <span style="font-size:12px;background:var(--bg-secondary);padding:2px 8px;border-radius:10px;color:var(--text-secondary)">' + p.unique_devices.length + '</span></h4>';
            h += '<div class="card" style="' + tableWrapStyle + '"><div class="table-wrap" style="margin:0"><table style="margin:0;width:100%;border-collapse:collapse"><thead><tr><th style="'+thStyle+'">设备</th><th style="'+thStyle+'">OS</th><th style="'+thStyle+'">浏览器</th><th style="'+thStyle+'">型号</th><th style="'+thStyle+'">次数</th></tr></thead><tbody>';
            p.unique_devices.forEach(function(d) {
                h += '<tr style="border-bottom:1px solid var(--border)"><td style="' + tdStyle + '">' + escapeHtml(d.device_type || '') + '</td>';
                h += '<td style="' + tdStyle + '">' + escapeHtml(d.os || '') + '</td>';
                h += '<td style="' + tdStyle + '">' + escapeHtml(d.browser || '') + '</td>';
                h += '<td style="' + tdStyle + '">' + escapeHtml(d.model || '') + '</td>';
                h += '<td style="' + tdStyle + ';font-family:system-ui;font-weight:500;color:var(--text)">' + d.count + '</td></tr>';
            });
            h += '</tbody></table></div></div>';
        }
        // 指纹
        if (p.fingerprints && Object.keys(p.fingerprints).length > 0) {
            h += '<h4 style="margin:0 0 12px 0;font-size:16px;display:flex;align-items:center;gap:8px"><span style="color:#f59e0b;display:flex">' + adminIcons.fingerprint + '</span> 指纹信息</h4>';
            h += '<div class="card" style="margin:0 0 24px 0;padding:20px;background:var(--bg-secondary);border:1px solid var(--border);border-radius:12px;display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px">';
            Object.keys(p.fingerprints).forEach(function(key) {
                var label = key.replace(/_hash$/, '').replace(/_/g, ' ').toUpperCase();
                h += '<div><p style="margin:0 0 8px 0;font-size:12px;color:var(--text-secondary);font-weight:600;letter-spacing:0.5px">' + escapeHtml(label) + '</p>';
                p.fingerprints[key].forEach(function(fp) {
                    h += '<div class="code-hash" style="display:block;margin:4px 0;padding:8px 12px;background:var(--bg);border:1px solid var(--border);border-radius:8px;color:var(--text)">' + escapeHtml(fp) + '</div>';
                });
                h += '</div>';
            });
            h += '</div>';
        }
        // 位置历史
        if (p.location_history && p.location_history.length > 0) {
            h += '<h4 style="margin:0 0 12px 0;font-size:16px;display:flex;align-items:center;gap:8px"><span style="color:#10b981;display:flex">' + adminIcons.mapPin + '</span> 位置历史 <span style="font-size:12px;background:var(--bg-secondary);padding:2px 8px;border-radius:10px;color:var(--text-secondary)">' + p.location_history.length + '</span></h4>';
            h += '<div class="card" style="' + tableWrapStyle + '"><div class="table-wrap" style="margin:0"><table style="margin:0;width:100%;border-collapse:collapse"><thead><tr><th style="'+thStyle+'">位置</th><th style="'+thStyle+'">IP</th><th style="'+thStyle+'">时间</th></tr></thead><tbody>';
            p.location_history.forEach(function(loc) {
                h += '<tr style="border-bottom:1px solid var(--border)">';
                h += '<td style="' + tdStyle + ';font-weight:500;color:var(--text)">' + escapeHtml(loc.location || '') + '</td>';
                h += '<td style="' + tdStyle + '"><span class="ip-text">' + escapeHtml(loc.ip || '') + '</span></td>';
                h += '<td style="' + tdStyle + ';font-size:13px">' + formatTime(loc.time) + '</td></tr>';
            });
            h += '</tbody></table></div></div>';
        }
        h += '</div>';
        el.innerHTML = h;
    }
    function renderProfileTab(el) {
        var h = '<div class="card">';
        h += '<h3>\ud83d\udc64 用户画像查询</h3>';
        h += '<div class="search-bar profile-search-bar" style="margin-bottom:16px">';
        h += '<input id="profileSearchInp" placeholder="输入用户名查看完整画像..." value="' + escapeHtml(profileCurrentUser) + '" ';
        h += 'onkeydown="if(event.key===\'Enter\')loadUserProfile(this.value)" />';
        h += '<button type="button" class="btn-sm primary" onclick="loadUserProfile(document.getElementById(\'profileSearchInp\').value)" style="white-space:nowrap;flex-shrink:0">查询</button>';
        if (profileCurrentUser) h += '<button type="button" class="btn-sm" onclick="clearUserProfile()" style="white-space:nowrap;flex-shrink:0">← 返回全部用户</button>';
        h += '</div>';

        if (profileCurrentUser) {
            h += '<div id="profileDirectory"><div class="skeleton-block" style="height:400px"></div></div>';
            h += '</div>';
            el.innerHTML = h;
            loadUserProfile(profileCurrentUser, true);
        } else {
            h += '<div class="empty">输入用户名并点击查询，查看完整的用户画像聚合数据</div>';
            h += '<p style="margin:0 0 14px;color:var(--text-secondary);font-size:13px">选择用户即可查看完整画像，支持按用户名筛选。</p>';
            h += '<div id="profileDirectory"><div class="skeleton-block" style="height:180px"></div></div>';
            h += '</div>';
            el.innerHTML = h;
            loadProfileDirectory();
        }
    }

    async function loadProfileDirectory() {
        var target = document.getElementById('profileDirectory');
        if (!target) return;
        try {
            var users;
            if (adminTabDataLoaded.users && Array.isArray(allUsers) && allUsers.length) {
                users = allUsers.map(function(u) {
                    return { user_name: u.name, info: u.info || {}, created_at: getAdminUserEffectiveRegTime(u.info) };
                });
            } else {
                var response = await apiCall('GET', '/admin/users');
                var rawList = Array.isArray(response && response.data) ? response.data : [];
                users = rawList.map(function(row) {
                    var parsed = {};
                    try { parsed = JSON.parse(row.content || '{}'); } catch (_) {}
                    return { user_name: row.user_name, info: parsed, created_at: row.created_at };
                });
            }
            var h = '<div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px"><b>全部用户（' + users.length + '）</b><input id="profileDirectoryFilter" type="search" placeholder="筛选用户名" style="max-width:220px" oninput="filterProfileDirectory(this.value)" /></div>';
            h += '<div class="table-wrap" style="max-height:420px;overflow:auto"><table><thead><tr><th>用户</th><th>最近活动</th><th>位置</th><th></th></tr></thead><tbody id="profileDirectoryRows">';
            users.forEach(function(user) {
                var info = user.info || {};
                var location = adminFormatLocation(adminGetIpLocation(info, null, info.last_ip)) || '未记录';
                var userName = String(user.user_name || '');
                h += '<tr data-profile-user="' + escapeHtml(userName.toLowerCase()) + '"><td><b>' + escapeHtml(userName) + '</b></td><td>' + escapeHtml(formatTime(info.last_visit || info.last_login || user.created_at)) + '</td><td>' + escapeHtml(location) + '</td><td><button class="btn-sm" style="white-space:nowrap" onclick="loadUserProfile(\'' + safeJsStr(userName) + '\')">查看画像</button></td></tr>';
            });
            h += '</tbody></table></div>';
            if (!users.length) h += '<div class="empty">暂时没有可查询的用户</div>';
            if (document.getElementById('profileDirectory') === target) target.innerHTML = h;
        } catch (error) {
            if (document.getElementById('profileDirectory') === target) target.innerHTML = '<div class="empty">用户列表加载失败: ' + escapeHtml(error.message || '') + '</div>';
        }
    }

    window.filterProfileDirectory = function(value) {
        var query = String(value || '').trim().toLowerCase();
        Array.prototype.forEach.call(document.querySelectorAll('#profileDirectoryRows tr'), function(row) {
            row.style.display = !query || String(row.getAttribute('data-profile-user') || '').indexOf(query) >= 0 ? '' : 'none';
        });
    };

})();
