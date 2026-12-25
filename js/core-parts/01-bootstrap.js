/**
 * core-parts/01-bootstrap.js
 * Config, session bootstrap, secondary-page state
 * Lines from original core.js: 63-2306
 * DO NOT edit js/core.js directly — edit this file, then run: node scripts/assemble-core.js
 */
// console.log('[XTJ] core.js loaded, starting...');

            var XTJ_RUNTIME_CONFIG = window.XTJ_CONFIG || {
                API_BASE: window.location.origin,
                SUPABASE_URL: "https://ithowxqignlhkwaykglt.supabase.co",
                SUPABASE_ANON_KEY: "eyJhbG...yDDA"
            };
            if (!window.XTJ_CONFIG) {
                console.warn('[XTJ] config.js 未加载，使用默认配置');
            }
            window.XTJ_CONFIG = XTJ_RUNTIME_CONFIG;
            // 小猫 AI 统一身份配置
            window.XTJ_AI_IDENTITY = {
              name: '小猫',
              badge: 'AI',
              description: '徐旭泽的犀利毒舌 AI 分身',
              avatar: 'cat_ai',
              username: 'cat_ai'
            };
            var SUPABASE_URL = XTJ_RUNTIME_CONFIG.SUPABASE_URL;
            var SUPABASE_ANON_KEY = XTJ_RUNTIME_CONFIG.SUPABASE_ANON_KEY;
            var API_BASE = XTJ_RUNTIME_CONFIG.API_BASE;
            var sb;
            function _isPublicSupabaseConfig(url, key) {
                try {
                    var parsed = new URL(url);
                    if (!/^https?:$/.test(parsed.protocol) || parsed.username || parsed.password) return false;
                } catch (_) { return false; }
                return /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key) || /^sb_publishable_[\w-]+$/.test(key);
            }
            function initSupabaseClient() {
                if (sb) return true;
                if (!_isPublicSupabaseConfig(SUPABASE_URL, SUPABASE_ANON_KEY) || !window.supabase || typeof window.supabase.createClient !== 'function') return false;
                try {
                    sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
                    window.sb = sb;
                    return !!sb;
                } catch (e) {
                    console.error('[XTJ] Supabase client initialization failed:', e && e.message);
                    return false;
                }
            }
            var _anonKey = String(SUPABASE_ANON_KEY || '');
            var _sbConfigOk = _isPublicSupabaseConfig(SUPABASE_URL, _anonKey);
            function _applySupabaseConfigFailure() {
                _sbConfigOk = false;
                sb = null;
                console.error('[XTJ] Supabase 配置缺失或格式不正确，请检查 config.js 或环境变量');
                function showConfigFailure() {
                    if (_sbConfigOk) return;
                    var feedEl = document.getElementById('feed');
                    // Never replace posts that are already on screen (the early feed does not need this client).
                    if (feedEl && !feedEl.querySelector('.post')) feedEl.innerHTML = '<div class="loading">服务配置暂不可用，请稍后重新加载</div>';
                }
                if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', showConfigFailure, { once: true });
                else showConfigFailure();
            }
            // The build-time key in config.js is a placeholder; the real pair arrives from /api/config/public.
            // Treat "not ready yet" as loading, and only report failure after the runtime sync had its chance.
            var _configFailureTimer = null;
            function _scheduleConfigFailure() {
                if (_configFailureTimer) return;
                _configFailureTimer = setTimeout(function () {
                    _configFailureTimer = null;
                    if (!_sbConfigOk && !sb) _applySupabaseConfigFailure();
                }, 20000);
            }
            // URL and public key are one configuration. Even a valid build-time
            // key must be checked against the authoritative public runtime pair.
            var _runtimeConfigSynced = false;
            var _runtimeConfigSyncPromise = null;
            function _syncRuntimeConfig(done) {
                if (_runtimeConfigSynced) {
                    if (done) done(false);
                    return Promise.resolve(false);
                }
                if (!_runtimeConfigSyncPromise) {
                    _runtimeConfigSyncPromise = (async function () {
                        if (typeof fetch !== 'function' || !window.supabase || typeof window.supabase.createClient !== 'function') return false;
                        var controller = new AbortController();
                        var timeout = setTimeout(function () { controller.abort(); }, 5000);
                        try {
                            var apiBase = String(API_BASE || window.location.origin || '').replace(/\/$/, '');
                            var resp = await fetch(apiBase + '/api/config/public', { method: 'GET', headers: { 'Accept': 'application/json' }, signal: controller.signal });
                            if (!resp || !resp.ok) return false;
                            var cfg = await resp.json();
                            var key = String(cfg && cfg.supabase_anon_key || '');
                            var url = String(cfg && cfg.supabase_url || '').replace(/\/$/, '');
                            if (!_isPublicSupabaseConfig(url, key)) return false;
                            var changed = !sb || url !== SUPABASE_URL || key !== SUPABASE_ANON_KEY;
                            if (changed) {
                                var next = window.supabase.createClient(url, key);
                                if (!next) return false;
                                var previous = sb;
                                sb = next; window.sb = next;
                                SUPABASE_URL = url; SUPABASE_ANON_KEY = key; _anonKey = key;
                                window.XTJ_CONFIG.SUPABASE_URL = url;
                                window.XTJ_CONFIG.SUPABASE_ANON_KEY = key;
                                if (previous && typeof previous.removeAllChannels === 'function') {
                                    try { Promise.resolve(previous.removeAllChannels()).catch(function () {}); } catch (_) {}
                                }
                            }
                            _sbConfigOk = true;
                            _runtimeConfigSynced = true;
                            if (changed && window.currentUser && typeof window.subscribeToDmBroadcast === 'function') window.subscribeToDmBroadcast();
                            return changed;
                        } catch (e) { return false; }
                        finally { clearTimeout(timeout); }
                    })().finally(function () { _runtimeConfigSyncPromise = null; });
                }
                var work = _runtimeConfigSyncPromise;
                if (done) work.then(done);
                return work;
            }
            var _runtimeConfigStartupAttempts = 0;
            function _healAfterSdkReady() {
                _runtimeConfigStartupAttempts++;
                _syncRuntimeConfig(function (healed) {
                    if (healed && typeof window.initialLoad === 'function') {
                        Promise.resolve(window.initialLoad(true)).catch(function (e) {
                            console.warn('[XTJ] 配置同步后的数据加载失败:', e && e.message);
                        });
                    }
                    if (!_runtimeConfigSynced && _runtimeConfigStartupAttempts < 3) {
                        setTimeout(_healAfterSdkReady, 1000 * _runtimeConfigStartupAttempts);
                    }
                });
            }
            if (!_sbConfigOk) _scheduleConfigFailure();
            if (window.supabase && typeof window.supabase.createClient === 'function') {
                initSupabaseClient();
                if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _healAfterSdkReady, { once: true });
                else _healAfterSdkReady();
            } else {
                window.addEventListener('xtj:supabase-ready', function () {
                    initSupabaseClient();
                    _healAfterSdkReady();
                }, { once: true });
            }
            if (sb) window.sb = sb;


(function() {
    if (window.XTJSecondaryPageState && window.restoreMainNavigationState) return;

    // 保存原始 overflow 和 touchAction，用于恢复
    var _origDocOverflow = null;
    var _origBodyOverflow = null;
    var _origBodyTouchAction = null;

    function saveOriginalStyles() {
        if (_origDocOverflow === null) {
            _origDocOverflow = document.documentElement.style.overflow || '';
            _origBodyOverflow = document.body.style.overflow || '';
            _origBodyTouchAction = document.body.style.touchAction || '';
        }
    }

    function restoreOriginalStyles() {
        if (_origDocOverflow !== null) {
            document.documentElement.style.overflow = _origDocOverflow;
            document.body.style.overflow = _origBodyOverflow;
            document.body.style.touchAction = _origBodyTouchAction;
            _origDocOverflow = null;
            _origBodyOverflow = null;
            _origBodyTouchAction = null;
        } else {
            // A bfcache restore or legacy secondary page can leave inline
            // locks behind without going through saveOriginalStyles().
            document.documentElement.style.overflow = '';
            document.body.style.overflow = '';
            document.body.style.touchAction = '';
        }
    }

    function isVisiblePanel(id, activeClass) {
        var panel = document.getElementById(id);
        if (!panel) return false;
        if (panel.hidden || panel.classList.contains('hidden')) return false;
        if (panel.getAttribute('aria-hidden') === 'true') return false;
        if (activeClass && !panel.classList.contains(activeClass)) return false;
        return true;
    }

    function hasVisibleSecondaryPage() {
        // 通用检查：任何 dock-panel 非默认的可见面板
        return isVisiblePanel('panelDeepThink', 'active');
    }

    function clearStaleDockDisplay() {
        var dockBar = document.getElementById('dockBar') || document.querySelector('.dock-bar');
        if (!document.documentElement.classList.contains('xtj-keyboard-open') && dockBar && dockBar.style && dockBar.style.display === 'none') {
            dockBar.style.display = '';
        }
    }

    // Owner 契约：同一 owner 真正幂等，open 多次只需一次 close
    // 每个 owner 记录 { handle: releaseFn, domRef: WeakRef|null }
    var _openOwners = {};
    var _ownerSerial = 0;

    function applySecondaryPageState(locked) {
        try {
            document.body.classList.toggle('secondary-page-open', !!locked);
            if (locked) {
                saveOriginalStyles();
                document.documentElement.style.overflow = 'hidden';
                document.body.style.overflow = 'hidden';
                document.body.style.touchAction = 'none';
            } else {
                restoreOriginalStyles();
                document.body.classList.remove('secondary-page-open');
                clearStaleDockDisplay();
            }
        } catch (e) {}
    }

    function getAllOpenOwners() {
        var owners = [];
        for (var k in _openOwners) {
            if (Object.prototype.hasOwnProperty.call(_openOwners, k) && _openOwners[k]) {
                owners.push(k);
            }
        }
        return owners;
    }

    // 清理 stale owner：DOM 不存在、已断开或隐藏时移除
    function cleanStaleOwners() {
        var changed = false;
        for (var k in _openOwners) {
            if (!Object.prototype.hasOwnProperty.call(_openOwners, k)) continue;
            var entry = _openOwners[k];
            if (!entry) { delete _openOwners[k]; changed = true; continue; }
            // 检查 owner 关联的 DOM 是否仍然连接
            if (entry.domRef) {
                var el = entry.domRef.deref();
                if (!el || !el.isConnected || el.hidden ||
                    el.classList.contains('hidden') ||
                    el.getAttribute('aria-hidden') === 'true') {
                    delete _openOwners[k];
                    changed = true;
                }
            }
        }
        return changed;
    }

    function reconcile() {
        cleanStaleOwners();
        var owners = getAllOpenOwners();
        if (owners.length > 0) {
            applySecondaryPageState(true);
            return true;
        }
        applySecondaryPageState(false);
        return false;
    }

    window.XTJSecondaryPageState = {
        // open 真正幂等：同一 owner 已 open 时不重复计数
        // 返回 release handle，调用后等同于 close(ownerName)
        open: function(ownerName, domElement) {
            if (!ownerName) return function(){};
            ownerName = String(ownerName);
            // 已 open 的 owner 不重复计数
            if (_openOwners[ownerName]) {
                // 返回已存在的 release handle
                return _openOwners[ownerName].handle;
            }
            var released = false;
            var handle = function() {
                if (released) return;
                released = true;
                if (_openOwners[ownerName]) delete _openOwners[ownerName];
                reconcile();
            };
            _openOwners[ownerName] = {
                handle: handle,
                domRef: (domElement && typeof WeakRef !== 'undefined') ? new WeakRef(domElement) : null,
                serial: ++_ownerSerial
            };
            reconcile();
            return handle;
        },
        close: function(ownerName) {
            if (!ownerName) return;
            ownerName = String(ownerName);
            if (_openOwners[ownerName]) delete _openOwners[ownerName];
            reconcile();
        },
        reset: function() {
            _openOwners = {};
            reconcile();
        },
        isActive: function(ownerName) {
            if (!ownerName) return false;
            return !!_openOwners[String(ownerName)];
        },
        hasVisibleSecondaryPage: hasVisibleSecondaryPage,
        getOpenOwners: getAllOpenOwners
    };

    window.restoreMainNavigationState = function() {
        return reconcile();
    };

    function scheduleRestore() {
        setTimeout(function() {
            try { window.restoreMainNavigationState(); } catch (e) {}
        }, 0);
    }

    // ★ 2026-09-11 修复（S-1）：bfcache 恢复时清理陈旧的小猫 AI 轮询状态。
    // 原理：轮询状态（timer / AbortController / 状态缓存）存放在 window 上，页面进入
    // bfcache 时 window 被整体冻结保留。若用户在轮询进行中离开页面再返回，旧 setTimeout
    // 句柄在恢复瞬间已全部失效（属于已销毁的执行上下文），但对象仍在 window.__catAiPollTimers
    // 里"看起来存活"：
    //   1) visibilitychange 恢复分支遍历到这些死句柄 → 调用 pollCatAiReply → 触发新请求
    //      （白跑一次网络请求 + 可能凭空把已结束的任务重新点亮）；
    //   2) 同时旧状态残留会让"进行中"气泡卡在 DOM 上永不消失（用户看到假死）。
    // 这里在 bfcache 恢复路径上先做一次全局取消（清 timer / abort controller / 移除状态
    // DOM / 清状态缓存），把 window 状态归零，再交由后续 reconcile 走正常渲染。
    // 注意：仅在 e.persisted 为真时执行，正常首次加载与 visibilitychange 不受影响。
    window.__xtjResetCatAiPollStateForBfcache = function() {
        try {
            window.__catAiPollTimers = {};
            window.__catAiPollControllers = {};
            window.__catAiPollStatus = {};
            window.__catAiCancelledByComment = {};
            window._catAiCancelled = (window._catAiCancelled || 0) + 1;
        } catch (e) {}
        try {
            if (typeof window.cancelCatAiTask === 'function') {
                window.cancelCatAiTask(null, 'bfcache restore');
            } else {
                var els = document.querySelectorAll('.cat-ai-status');
                Array.prototype.forEach.call(els, function(el) {
                    if (el && el.parentNode) el.parentNode.removeChild(el);
                });
            }
        } catch (e) {}
    };

    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', scheduleRestore);
    else scheduleRestore();
    // pageshow 恢复逻辑：browser back/forward 时重新检测
    window.addEventListener('pageshow', function(e) {
        // 仅当从 bfcache 恢复时才需要重新 reconcile
        if (e.persisted) {
            window.__xtjResetCatAiPollStateForBfcache();
            scheduleRestore();
        }
    });
    document.addEventListener('visibilitychange', function() {
        if (document.visibilityState === 'visible') scheduleRestore();
    });
    // 路由切换时重新对账（popstate 覆盖浏览器后退/前进）
    window.addEventListener('popstate', function() { scheduleRestore(); });
})();

window.safeLocalStorageGetJSON = function(key, fallback) {
    try {
        var v = window.safeStorage.get(key);
        if (v === null) return fallback;
        return JSON.parse(v);
    } catch(e) {
        window.safeStorage.remove(key);
        return fallback;
    }
};
window.safeLocalStorageGet = function(key, fallback) {
    try {
        var v = window.safeStorage.get(key);
        return v !== null ? v : fallback;
    } catch(e) {
        return fallback;
    }
};
window.safeLocalStorageSet = function(key, value) {
    window.safeStorage.set(key, String(value));
};

function xtjLoadingEscapeHtml(str) {
    return String(str == null ? '' : str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}
function buildXtjLoadingHtmlFallback(title, subtitle, type) {
    var safeTitle = xtjLoadingEscapeHtml(title || '加载中..');
    var safeSubtitle = subtitle ? xtjLoadingEscapeHtml(subtitle) : '';
    if (type === 'feed') {
        return '<div class="xtj-loading-skeleton">' +
               '<div class="xtj-skeleton-card"><div class="xtj-skeleton-header"><div class="xtj-skeleton-avatar"></div><div class="xtj-skeleton-lines"><div class="xtj-skeleton-line medium"></div><div class="xtj-skeleton-line short"></div></div></div><div class="xtj-skeleton-body"><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line short"></div></div></div>' +
               '<div class="xtj-skeleton-card"><div class="xtj-skeleton-header"><div class="xtj-skeleton-avatar"></div><div class="xtj-skeleton-lines"><div class="xtj-skeleton-line medium"></div><div class="xtj-skeleton-line short"></div></div></div><div class="xtj-skeleton-body"><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line short"></div></div></div>' +
               '</div>';
    }
    return '<div class="xtj-magic-loading loading" style="display:flex;align-items:center;justify-content:center;min-height:160px;padding:24px;text-align:center;color:var(--text-muted);">'
        + '<div><div style="font-size:28px;line-height:1;margin-bottom:10px;">!</div>'
        + '<div>' + safeTitle + '</div>'
        + (safeSubtitle ? '<div style="font-size:12px;margin-top:6px;opacity:.7;">' + safeSubtitle + '</div>' : '')
        + '</div></div>';
}
function getXtjLoadingHtml(title, subtitle, type) {
    var loader = window.xtjMagicLoadingHtml;
    if (typeof loader === 'function' && loader !== window.__xtjFallbackLoadingHtml) {
        try {
            return loader(title, subtitle, type);
        } catch (_) {}
    }
    return buildXtjLoadingHtmlFallback(title, subtitle, type);
}
window.buildXtjLoadingHtmlFallback = buildXtjLoadingHtmlFallback;
window.getXtjLoadingHtml = getXtjLoadingHtml;
if (typeof window.xtjMagicLoadingHtml !== 'function') {
    window.__xtjFallbackLoadingHtml = function(title, subtitle, type) {
        return buildXtjLoadingHtmlFallback(title, subtitle, type);
    };
    window.xtjMagicLoadingHtml = window.__xtjFallbackLoadingHtml;
}

const ADMIN_NAME = "xxz";
            const AVATAR_CACHE_KEY = "xtj_avatars_v2";
            const AVATAR_CACHE_VERSION = 2;
            const AVATAR_CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24小时 — localStorage 中 has_avatar 的有效期
            // P7: 显式四态头像缓存的内存有效期（has_avatar 重查间隔、confirmed_none/fetch_failed 的 TTL）
            const AVATAR_FETCH_TTL_MS = 5 * 60 * 1000; // 5 分钟
            const USER_SESSION_KEY = "xtj_user_session";
            const USER_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
            const USER_SESSION_TOUCH_INTERVAL_MS = 5 * 60 * 1000;
            var memoryUserToken = '';
            var memoryUserTokenIssuedAt = 0;
            var _protectedAuthFailureHandled = false;
            var _lastRefreshAuthResult = { ok: false, reason: 'not_attempted', status: 0 };
            // ★ 刷新时服务端返回的规范 user_name
            var _lastRefreshUser = '';
            // 会话写入时间戳。声明上移，保证 clearUserToken（TDZ 安全）
            // 及其后续所有引用均在此 let 声明之后。
            let lastUserSessionWriteAt = 0;

            function getUserToken() {
                // 仅从内存读取（会话内缓存；持久化令牌机制已移除）
                // 过期时不主动销毁：由 ensureUserToken / 401 刷新路径处理，
                // 避免同步上报路径静默丢 Authorization 且无法触发 refresh。
                var token = memoryUserToken || '';
                if (token) {
                    var ts = memoryUserTokenIssuedAt;
                    if (ts && (Date.now() - ts > 15 * 60 * 1000)) {
                        // 标记可能过期，仍返回 token 让服务端判定；调用方应优先 ensureUserToken
                        try { window.__xtjAccessTokenMaybeStale = true; } catch (e) {}
                    } else {
                        try { window.__xtjAccessTokenMaybeStale = false; } catch (e) {}
                    }
                }
                return token;
            }

            function setUserToken(token, userName) {
                if (token) {
                    if (userName) _lastRefreshUser = String(userName).trim();
                    // ★ 修复：拿到有效 token 说明会话已就绪，清除 refresh 冷却（登录后立即可刷新）
                    try { _refreshCooldownUntil = 0; } catch (e) {}
                    memoryUserToken = String(token);
                    memoryUserTokenIssuedAt = Date.now();
                    try {
                        if (typeof window.__xtjRememberBehaviorToken === 'function') {
                            window.__xtjRememberBehaviorToken(token);
                        } else {
                            // H-38: 回退分支只记录"已观察到 token"的存在性标志，
                            // 不再把明文 access token 挂到 window（任何脚本都可读）。
                            window.__xtjBehaviorTokenKnown = true;
                        }
                    } catch(e) {}
                    // 通知其他模块用户认证已就绪（用于自动定位等）
                    // ★ 审计修复：事件 detail 不再携带明文 access token（任何脚本均可监听窃取），
                    // 需要 token 的模块直接调 window.getUserToken()。
                    try {
                        window.__xtjAuthReady = true;
                        var _authUser = String(window.currentUser || window._lastKnownUser || '');
                        window.dispatchEvent(new CustomEvent('auth-ready', { detail: { authenticated: true, user_name: _authUser, media_session_ready: true } }));
                        window.dispatchEvent(new CustomEvent('xtj:auth-changed', { detail: { user: _authUser, epoch: _authStateEpoch } }));
                        window.dispatchEvent(new CustomEvent('xtj-auth-changed', { detail: { user: _authUser, epoch: _authStateEpoch } }));
                    } catch(e) {}
                }
            }

            function clearUserToken() {
                memoryUserToken = '';
                memoryUserTokenIssuedAt = 0;
                lastUserSessionWriteAt = 0;
            }

            // Clear all browser-side authentication state in one place. Password
            // hashes are never retained as a session fallback.
            function clearAllAuthState(options) {
                options = options || {};
                clearPendingRefreshRequest();
                _authStateEpoch++;
                var revokeRemote = options.revokeRemote !== false;
                var shouldBroadcast = options.broadcast !== false;
                var reason = options.reason || 'manual';
                // 远端 account_switched 同步：源标签页已清理共享存储，此处只清本标签内存态，
                // 不得再删共享 localStorage（否则新登录标签页刷新后掉线）。
                var preserveShared = options.preserveSharedStorage === true;
                var tokenForRevocation = getUserToken();
                try { if (window.xtjClearOriginalMediaCache) window.xtjClearOriginalMediaCache(); } catch (_) {}
                try { if (typeof window.__xtjAbortAiRequests === 'function') window.__xtjAbortAiRequests(); } catch (_) {}
                _lastRefreshUser = '';
                window.__xtjServerIsAdmin = false;
                window.__xtjServerIsAdminOwner = '';
                clearUserToken();
                lastUserSessionWriteAt = 0;
                try { sessionStorage.removeItem('xtj_pw_hash'); } catch(e) {}
                try { window.safeStorage.remove('xtj_pw_hash'); } catch(e) {}
                if (!preserveShared) {
                    try { window.safeStorage.remove('xtj_user'); } catch(e) {}
                    try { window.safeStorage.remove(USER_SESSION_KEY); } catch(e) {}
                }
                try { sessionStorage.removeItem('xtj_user'); } catch(e) {}
                try { if (typeof window.clearAiHistoryCacheForUser === 'function') window.clearAiHistoryCacheForUser(); } catch(eCache) {}
                // ★ 清理 AI 聊天缓存与启动预热态（即使 ai-agent 尚未加载也能彻底清干净）
                try { window.__xtjAiBootPrefetch = null; } catch(_) {}
                try { window.safeStorage.remove('xtj_ai_history'); } catch(e) {}
                try { sessionStorage.removeItem('xtj_ai_history'); } catch(e) {}
                if (!preserveShared) {
                    try {
                        for (var _hi = localStorage.length - 1; _hi >= 0; _hi--) {
                            var _hk = localStorage.key(_hi);
                            if (_hk && _hk.indexOf('xtj_ai_history:') === 0) localStorage.removeItem(_hk);
                        }
                    } catch(_) {}
                }
                try {
                    for (var _si = sessionStorage.length - 1; _si >= 0; _si--) {
                        var _sk = sessionStorage.key(_si);
                        if (_sk && _sk.indexOf('xtj_ai_history:') === 0) sessionStorage.removeItem(_sk);
                    }
                } catch(_) {}
                // ★ 清理个人资料缓存
                if (!preserveShared) { try { window.safeStorage.remove('xtj_profile_cache'); } catch(e) {} }
                try { sessionStorage.removeItem('xtj_profile_cache'); } catch(e) {}
                // ★ 清理头像缓存
                try { avatarCache = {}; } catch(e) {}
                try { currentUser = ''; window.currentUser = ''; window._lastKnownUser = ''; window._xtjCanonicalUser = ''; window._xtjAuthState = 'unauthenticated'; } catch(e) {}
                try { if (window.__xtjResetPhotoWallAccess) window.__xtjResetPhotoWallAccess(); } catch(e) {}
                try { if (typeof window.__xtjResetDmUidHash === 'function') window.__xtjResetDmUidHash(); } catch(e) {}
                if (!preserveShared) {
                    try {
                        window.safeStorage.remove('xtj_photos');
                        window.safeStorage.remove('xtj_photos_owner');
                        window.safeStorage.remove('xtj_photos_deleted');
                        window.safeStorage.remove('xtj_photos_sort');
                    } catch(e) {}
                }
                try { if (window.__xtjResetPostState) window.__xtjResetPostState(); } catch(e) {}
                try { if (window.__xtjResetDmNotifications) window.__xtjResetDmNotifications(); } catch(e) {}
                try { if (window.XTJVoiceTranscription) window.XTJVoiceTranscription.reset(); } catch(e) {}
                try { if (typeof window.__xtjResetDmBroadcast === 'function') window.__xtjResetDmBroadcast(); } catch(e) {}
                // 其他标签页退出 / 会话过期 / 身份不一致也必须清掉上一个账号的资料快照与聊天渲染态，
                // 不能只有主动退出（doLogout）才清；否则邮箱、属地和私聊气泡会留在游客界面上。
                try { window.currentUserInfoSnapshot = null; } catch(e) {}
                try { if (typeof window.__xtjResetChatPanels === 'function') window.__xtjResetChatPanels(); } catch(e) {}
                // ★ 清理浏览历史与 feed 缓存：不含用户名的缓存键必须随账号切换清空，防止跨用户串扰（隐私泄漏）
                try { window.safeStorage.remove('xtj_view_history'); } catch(e) {}
                try { sessionStorage.removeItem('xtj_view_history'); } catch(e) {}
                if (!preserveShared) { try { window.safeStorage.remove('xtj_feed_cache_v8'); } catch(e) {} }
                try { sessionStorage.removeItem('xtj_feed_cache_v8'); } catch(e) {}
                // ★ 清理 AI 相关的异步请求和 pending 状态
                try {
                    // Phase 3-P0-2: 使用统一清理函数，替代分散的内联清理
                    // 统一清理 timer / AbortController / status DOM / cache 并设置迟到回调防护
                    if (typeof cancelCatAiTask === 'function') cancelCatAiTask();
                } catch(e) {}
                // Explicit logout revokes the refresh cookie. An expired session
                // must not make another request just to report that it expired.
                if (revokeRemote) try {
                    var logoutHeaders = {};
                    if (tokenForRevocation) logoutHeaders.Authorization = 'Bearer ' + tokenForRevocation;
                    // ★ 审计修复：logout 请求复用 xtjFetch 超时封装（8s），
                    // 避免 VPN/半开连接下 fetch 永不 settle（与 doLogout 的 8s 超时对齐）。
                    var logoutFetch = (typeof window.xtjFetch === 'function') ? window.xtjFetch : fetch;
                    // FIX BOOT-01: 身份不匹配分支的 logout 必须登记到 __xtjLogoutPending，
                    // 否则用户立刻重试登录时，旧 logout 晚到会按当前 cookie 撤销新会话的 refresh。
                    var pendingLogout = Promise.resolve(logoutFetch(API_BASE + '/api/user/logout', {
                        method: 'POST', credentials: 'include', headers: logoutHeaders
                    }, 8000)).catch(function(){});
                    window.__xtjLogoutPending = pendingLogout;
                    pendingLogout.then(function() {
                        if (window.__xtjLogoutPending === pendingLogout) window.__xtjLogoutPending = null;
                    });
                } catch(e) {}

                // ★ 广播退出事件到其他标签页（仅当非远程同步触发时）
                if (shouldBroadcast) {
                    try { if (typeof window.__xtjBroadcastLogout === 'function') window.__xtjBroadcastLogout(reason); } catch(e) {}
                }
                // Resetting an expired or externally changed identity clears the
                // old account's feed. Restore the anonymous feed and header once
                // the reset is complete; a newer login must win the race.
                var resetEpoch = _authStateEpoch;
                Promise.resolve().then(function() {
                    if (_authStateEpoch !== resetEpoch || currentUser) return;
                    try { if (typeof initUI === 'function') Promise.resolve(initUI()).catch(function() {}); } catch (_) {}
                    if (typeof window.loadFeed !== 'function') return;
                    var feed = document.getElementById('feed');
                    if (feed && !feed.children.length && typeof window.xtjFeedLoadingHtml === 'function') {
                        var loader = window.xtjFeedLoadingHtml('正在加载帖子');
                        if (loader) feed.innerHTML = loader;
                    }
                    Promise.resolve(window.loadFeed(true)).catch(function(error) {
                        console.warn('[feed] anonymous reload after session reset failed:', error);
                    });
                });
                // ★ 修复(P0-03)：登出/切号后重置封禁遮罩、禁言条与 60 秒轮询，
                //   否则 #blockedOverlay / #muteIndicator 永久残留且后台轮询不止。
                if (typeof window.resetUserRestrictionsState === 'function') {
                    try { window.resetUserRestrictionsState(); } catch (eResetRestrictions) {}
                }
                try {
                    window.dispatchEvent(new CustomEvent('xtj:auth-changed', { detail: { user: '', epoch: _authStateEpoch } }));
                    window.dispatchEvent(new CustomEvent('xtj-auth-changed', { detail: { user: '', epoch: _authStateEpoch } }));
                } catch (_) {}
            }
            window.clearAllAuthState = clearAllAuthState;

            function handleProtectedAuthFailure(opts) {
                var _alreadyHandled = _protectedAuthFailureHandled;
                if (!_alreadyHandled) {
                    _protectedAuthFailureHandled = true;
                    clearAllAuthState({ revokeRemote: false });
                    // ★ 30秒后重置，允许用户关闭弹窗后再次触发
                    setTimeout(function() { _protectedAuthFailureHandled = false; }, 30000);
                }
                // Show the form only for an explicit foreground action. Background
                // requests can fail during startup without taking over Safari's UI.
                try { if (typeof showToast === 'function' && !_alreadyHandled) showToast('登录已失效，请重新登录', 'error'); } catch (e) {}
                // Polling and initial loading never open the iOS password sheet.
                // The login button or a user-initiated protected action can still open the form.
                if (!(opts && opts.background)) {
                    try { if (typeof window.openAuthModal === 'function') window.openAuthModal('login'); } catch (e2) {}
                }
            }
window.handleProtectedAuthFailure = handleProtectedAuthFailure;

            async function ensureUserToken() {
                var existingToken = memoryUserToken || '';
                var ts = memoryUserTokenIssuedAt;
                var maybeStale = !!(existingToken && ts && (Date.now() - ts > 15 * 60 * 1000));
                if (existingToken && !maybeStale) return existingToken;
                // 无 token 或可能过期：用 refresh cookie 刷新
                var result = await refreshUserTokenViaCookie();
                // ★ 修复(P1-07)：await 期间用户可能已登出/切号，existingToken 已陈旧。
                //   返回前重读实时 memoryUserToken，仅在 currentUser 仍存在且未被清空时回退。
                var liveToken = memoryUserToken || '';
                if (!currentUser) return (result && result.token) || '';
                return (result && result.token) || liveToken || '';
            }

            // ★ 2026-09-22：设备标识 —— "本机 30 天免登录"的锚点。
            //   首次访问生成并写入 localStorage；之后每次登录/刷新都带上，
            //   服务端把它写进 refresh token（只存哈希），从而实现
            //   「同一台设备 30 天内不再验证」。写不进去（隐私模式/存储满）时
            //   返回 ''，服务端按"未绑定设备"处理，不影响正常登录。
            var DEVICE_ID_KEY = 'xtj_device_id';
            function getXtjDeviceId() {
                try {
                    var existing = '';
                    try {
                        existing = (window.safeStorage && window.safeStorage.get(DEVICE_ID_KEY))
                            || localStorage.getItem(DEVICE_ID_KEY) || '';
                    } catch (eRead) { existing = ''; }
                    existing = String(existing || '').trim();
                    if (existing) return existing;
                    var generated = '';
                    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
                        generated = window.crypto.randomUUID();
                    } else {
                        generated = 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
                    }
                    try { if (window.safeStorage) window.safeStorage.set(DEVICE_ID_KEY, generated); } catch (eSet) {}
                    try { localStorage.setItem(DEVICE_ID_KEY, generated); } catch (eSet2) {}
                    return generated;
                } catch (e) {
                    return '';
                }
            }
            window.getXtjDeviceId = getXtjDeviceId;

            // 通过 HttpOnly cookie 中的 refresh token 刷新 access token
            var _authStateEpoch = 0;
            window.__xtjGetAuthEpoch = function() { return _authStateEpoch; };
            var _refreshPromise = null;
            var _sessionRequestQueue = Promise.resolve();
            function withSessionRequestLock(task) {
                // Cookies are shared between tabs. Serialize login and refresh
                // so a late refresh response cannot overwrite a newer login.
                if (typeof navigator !== 'undefined' && navigator.locks && typeof navigator.locks.request === 'function') {
                    return navigator.locks.request('xtj-user-session-cookie', task);
                }
                var result = _sessionRequestQueue.then(task, task);
                _sessionRequestQueue = result.catch(function() {});
                return result;
            }
            window.__xtjWithSessionRequestLock = withSessionRequestLock;
            // Persist an opaque nonce only. The signed refresh token remains in
            // its HttpOnly Cookie. Reuse the nonce after a lost response/reload.
            var _pendingRefreshRequestId = '';
            function pendingRefreshRequestId() {
                var stored = '';
                try { stored = localStorage.getItem('xtj_pending_refresh_request') || ''; } catch (_) {}
                if (/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(stored)) _pendingRefreshRequestId = stored;
                if (!_pendingRefreshRequestId && window.crypto && typeof window.crypto.randomUUID === 'function') _pendingRefreshRequestId = window.crypto.randomUUID();
                if (_pendingRefreshRequestId) { try { localStorage.setItem('xtj_pending_refresh_request',_pendingRefreshRequestId); } catch (_) {} }
                return _pendingRefreshRequestId || undefined;
            }
            function clearPendingRefreshRequest(id) {
                if (!id || _pendingRefreshRequestId === id) _pendingRefreshRequestId = '';
                try { if (!id || localStorage.getItem('xtj_pending_refresh_request') === id) localStorage.removeItem('xtj_pending_refresh_request'); } catch (_) {}
            }

            window.__xtjBeginAuthIdentityChange = function() {
                clearPendingRefreshRequest();
                try { if (window.xtjClearOriginalMediaCache) window.xtjClearOriginalMediaCache(); } catch (_) {}
                _authStateEpoch++;
                _refreshPromise = null;
                _refreshCooldownUntil = 0;
            };
            // ★ 修复：未登录/会话失效（401/403）后进入 30 秒冷却期，
            // 避免每次切换导航都重复发起 refresh 请求（此前产生 401 噪音与冗余请求）。
            var _refreshCooldownUntil = 0;
            async function refreshUserTokenViaCookie() {
                if (window.__xtjLogoutPending) return { token: "", user_name: "" };
                var refreshEpoch = _authStateEpoch;
                if (_refreshPromise) return _refreshPromise;
                if (_refreshCooldownUntil && Date.now() < _refreshCooldownUntil) {
                    return { token: '', user_name: '' };
                }
                _refreshPromise = withSessionRequestLock(async function() {
                    // ★★ 2026-09-22：瞬时故障不再判定为「登录已失效」。
                    //   旧实现只要拿到 5xx / 网络异常就返回空 token，上层随即
                    //   clearAllAuthState + 弹登录框 —— 这就是"刷新一下页面
                    //   就要重新登录"的直接触发点。后端抖动一次，用户就被踢。
                    //   现在：5xx / 409（轮换并发冲突）/ 网络异常 → 退避重试 1 次；
                    //   只有 401 / 403（服务端确证未登录）才进入冷却并视为失效。
                    var refreshRequestId = pendingRefreshRequestId();
                    var attempts = 0;
                    while (attempts < 2) {
                        if (refreshEpoch !== _authStateEpoch) return { token: "", user_name: "" };
                        attempts++;
                        try {
                            // VPN/代理下无超时的 refresh 会卡住 ensureUserToken → feed 永久 skeleton
                            var refreshFetch = (typeof window.xtjFetch === 'function') ? window.xtjFetch : fetch;
                            var res = await refreshFetch(API_BASE + '/api/user/refresh', {
                                method: 'POST',
                                credentials: 'include',
                                headers: { 'Content-Type': 'application/json' },
                                body: JSON.stringify({ device_id: getXtjDeviceId(), refresh_request_id: refreshRequestId })
                            }, 10000);
                            if (refreshEpoch !== _authStateEpoch) return { token: "", user_name: "" };
                            if (res.ok) {
                                var data = await res.json().catch(function(){ return {}; });
                                if (refreshEpoch !== _authStateEpoch) return { token: "", user_name: "" };
                                if (data && data.token) {
                                    clearPendingRefreshRequest(refreshRequestId);
                                    setUserToken(data.token, data.user_name);
                                    // ★ 使用服务端返回的规范 user_name
                                    var serverUserName = (data.user_name || '').trim();
                                    if (serverUserName) {
                                        _lastRefreshUser = serverUserName;
                                    }
                                    _lastRefreshAuthResult = { ok: true, reason: 'ok', status: res.status };
                                    return { token: data.token, user_name: serverUserName || '' };
                                }
                                _lastRefreshAuthResult = { ok: false, reason: 'invalid_response', status: res.status };
                                return { token: '', user_name: '' };
                            }
                            if (res.status === 401 || res.status === 403 || res.status === 409) {
                                if (res.status === 401 || res.status === 403) {
                                    clearPendingRefreshRequest(refreshRequestId);
                                    // 服务端确证：没有有效 refresh 会话
                                    _lastRefreshAuthResult = {
                                        ok: false,
                                        reason: res.status === 401 ? 'expired' : 'forbidden',
                                        status: res.status
                                    };
                                    // ★ 修复：401/403（未登录或会话失效）进入冷却期，抑制短时间内的重复刷新请求
                                    _refreshCooldownUntil = Date.now() + 30000;
                                    return { token: '', user_name: '' };
                                }
                                // 409 = 轮换并发/回执尚未落地。必须保留同一个
                                // refresh_request_id 重试：服务端只在 request_hash
                                // 匹配轮换回执时才能补发 successor；清掉 nonce 会把
                                // “响应丢失但已轮换”的唯一恢复凭据一起删掉。
                            }
                            // 5xx / 409 / 429 → 可恢复，标记 retryable 后重试
                            _lastRefreshAuthResult = { ok: false, reason: 'retryable', status: res.status };
                        } catch(e) {
                            _lastRefreshAuthResult = { ok: false, reason: 'network_error', status: 0 };
                        }
                        if (attempts < 2) {
                            await new Promise(function(r) { setTimeout(r, 500); });
                        }
                    }
                    // 两次都失败：仍**不主动登出**——可能只是后端暂时不可用，
                    // 保留本地会话，下次交互/可见性变化时自然重试。
                    // 409 连续失败时做 3 秒短冷却，避免后台轮询每秒重放同一个
                    // 正在轮换的会话（用户主动操作会清零冷却，不阻塞恢复）。
                    if (_lastRefreshAuthResult && _lastRefreshAuthResult.status === 409) {
                        _refreshCooldownUntil = Date.now() + 3000;
                    }
                    return { token: '', user_name: '' };
                });
                // ★ 审计修复（P1）：Promise settle 后必须清空缓存变量。旧实现从不
                //   重置 _refreshPromise，首次刷新完成后所有后续调用永远命中
                //   `if (_refreshPromise) return _refreshPromise`，拿到的都是第一次
                //   的**旧结果** —— access token 过期后 401 重试仍在用旧 token，最终
                //   用户被强制登出，30 秒冷却逻辑也被短路。此处仅保留"在途去重"
                //   语义（settle 前的并发调用共享同一 Promise）。内部实现从不
                //   reject（全路径 try/catch 返回对象），then 双回调为防御性兜底。
                var completedRefresh = _refreshPromise;
                var _clearRefreshPromise = function() { if (_refreshPromise === completedRefresh) _refreshPromise = null; };
                _refreshPromise.then(_clearRefreshPromise, _clearRefreshPromise);
                return _refreshPromise;
            }

            /**
             * 返回统一认证请求头对象。
             * 使用短期 access token，过期时仅通过 HttpOnly refresh cookie 刷新。
             */
            window.getUserAuthHeaders = async function() {
                // 先尝试从 cookie 刷新
                var token = await ensureUserToken();
                if (token) {
                    return {
                        'Content-Type': 'application/json',
                        'Authorization': 'Bearer ' + token
                    };
                }
                return null;
            }
            window.getUserToken = getUserToken;
            window.ensureUserToken = ensureUserToken;
            window.clearUserToken = clearUserToken;

            /**
             * 强制刷新 token。
             * 使用 refresh token cookie 强制刷新。
             */
            window.refreshUserToken = async function(force) {
                try {
                    if (!force) {
                        var existing = getUserToken();
                        if (existing) return existing;
                    }
                    // 优先 cookie 刷新
                    var result = await refreshUserTokenViaCookie();
                    if (result && result.token) return result.token;
                } catch (e) {}
                return '';
            };

            /**
             * ★ 新增：统一鉴权状态检查（AI 模块用）
             *  - 仅当 currentUser + 真实 token 都存在时，返回 ok=true
             *  - 没有 access token 时，仅尝试 HttpOnly refresh cookie
             * 返回 { ok, reason, token, user_name }
             *   - reason: 'ok' | 'no_user' | 'missing_auth_credentials' | 'refresh_failed'
             */
            // ★ 2026-09-27 修复（M15：后台轮询清零 refresh 冷却，导致反复刷 /api/user/refresh）：
            //   根因：本函数每次调用都执行 `_refreshCooldownUntil = 0`，而该冷却的本意是
            //   「refresh 确证失败（401/403）后 30 秒内不再重试」。DM 轮询（startDMPolling
            //   → pollNow → updateUnreadBadge → fetchDmListShared → xtjProtectedFetch）同样
            //   走本函数且不带任何参数，于是每轮轮询都把刚刚设上的冷却清零 —— 30 秒冷却
            //   对后台路径完全失效，服务端持续收到 /api/user/refresh 请求与日志噪音。
            //   修法：用 opts.background 区分调用来源。只有「用户主动操作」才清零冷却
            //   （保证点了按钮能立即刷新）；后台/被动路径保留冷却，冷却期内直接返回
            //   上次失败结果，不再发起刷新。
            var _startupAuthWaiters = [];
            function notifyStartupAuthSettled() {
                if (!_startupAuthWaiters.length) return;
                var list = _startupAuthWaiters.splice(0, _startupAuthWaiters.length);
                for (var wi = 0; wi < list.length; wi++) {
                    try { list[wi](); } catch (_) {}
                }
            }
            window.__xtjNotifyStartupAuthSettled = notifyStartupAuthSettled;
            function waitForStartupAuthStep(maxMs) {
                return new Promise(function(resolve) {
                    var done = false;
                    var finish = function() {
                        if (done) return;
                        done = true;
                        clearTimeout(timer);
                        var idx = _startupAuthWaiters.indexOf(finish);
                        if (idx >= 0) _startupAuthWaiters.splice(idx, 1);
                        resolve();
                    };
                    _startupAuthWaiters.push(finish);
                    var timer = setTimeout(finish, Math.max(10, Math.min(Number(maxMs) || 150, 5000)));
                });
            }
            window.ensureProtectedOperationAuth = async function(opts) {
                // 后台/被动路径显式传 { background: true }；默认（无参）= 用户主动操作。
                var _isBackground = !!(opts && opts.background);
                var operationEpoch = _authStateEpoch;
                // ★ 启动验证未完成时，等待验证完成（最多 5 秒；状态一旦切换立即唤醒，不再 150ms 轮询）
                if (window._xtjAuthState === 'auth_pending') {
                    var waitStart = Date.now();
                    while (window._xtjAuthState === 'auth_pending' && (Date.now() - waitStart) < 5000) {
                        await waitForStartupAuthStep(5000 - (Date.now() - waitStart));
                        if (operationEpoch !== _authStateEpoch) return { ok: false, reason: 'identity_changed', token: '', user_name: '' };
                    }
                }
                try {
                    var userName = '';
                    try {
                        if (typeof currentUser === 'string') userName = currentUser;
                        else if (currentUser && currentUser.user_name) userName = currentUser.user_name;
                    } catch (e) { userName = ''; }
                    if (!userName) {
                        try { userName = window.safeStorage.get('xtj_user') || ''; } catch (e) {}
                    }
                    userName = String(userName || '').trim();
                    if (!userName) return { ok: false, reason: 'no_user', token: '', user_name: '' };

                    // ★ M15：仅在「用户主动操作」时清零冷却（点击需立即刷新，不被后台轮询
                    //   留下的冷却拖住）。后台/被动路径保持冷却有效。
                    try { if (!_isBackground) _refreshCooldownUntil = 0; } catch (_eCd) {}
                    // ★ M15：冷却生效期内，不再发起刷新；直接返回上次失败结果 / 现有 token。
                    //   长冷却（30 秒，仅由 401/403 确证失效设置）只约束后台路径，
                    //   避免 DM 轮询反复请求 /api/user/refresh。
                    try {
                        if (_isBackground && _refreshCooldownUntil && Date.now() < _refreshCooldownUntil) {
                            var _cdToken = getUserToken();
                            if (_cdToken) {
                                return { ok: true, reason: 'ok', token: _cdToken, user_name: userName };
                            }
                            return {
                                ok: false,
                                reason: _lastRefreshAuthResult.reason || 'unavailable',
                                status: _lastRefreshAuthResult.status || 0,
                                token: '',
                                user_name: userName
                            };
                        }
                    } catch (_eCd2) {}
                    var token = await ensureUserToken();
                    // A protected background call may have started for A while
                    // the user was logging in as B. Its late refresh is no
                    // longer evidence about B's session and must not clear it.
                    if (operationEpoch !== _authStateEpoch || String(currentUser || '') !== userName) return { ok: false, reason: 'identity_changed', token: '', user_name: '' };
                    if (token) {
                        // ★ 验证 token 身份与 UI 身份一致
                        // 优先使用刷新时服务端返回的规范 user_name
                        if (_lastRefreshUser && _lastRefreshUser !== userName) {
                            // Token 对应的是另一个账号，UI 身份过期
                            _protectedAuthFailureHandled = true;
                            // ★ 修复：此处置 true 若从不重置，后续真正的会话失效会被去重永久吞掉（有提示无弹窗）。补 30 秒自愈。
                            setTimeout(function() { _protectedAuthFailureHandled = false; }, 30000);
                            clearAllAuthState({ revokeRemote: false, broadcast: false, reason: 'identity_mismatch' });
                            try { if (typeof showToast === 'function') showToast('账号认证状态异常，请重新登录', 'error'); } catch (e) {}
                            if (!_isBackground) {
                                try { if (typeof window.openAuthModal === 'function') window.openAuthModal('login'); } catch (e2) {}
                            }
                            return { ok: false, reason: 'identity_mismatch', token: token, user_name: userName };
                        }
                        _protectedAuthFailureHandled = false;
                        try { touchUserSession(false); } catch (e2) {}
                        return { ok: true, reason: 'ok', token: token, user_name: userName };
                    }
                    if (_lastRefreshAuthResult.reason === 'expired' || _lastRefreshAuthResult.reason === 'forbidden') {
                        handleProtectedAuthFailure({ background: _isBackground });
                        return { ok: false, reason: _lastRefreshAuthResult.reason, status: _lastRefreshAuthResult.status, token: '', user_name: userName };
                    }
                    return {
                        ok: false,
                        reason: _lastRefreshAuthResult.reason || 'unavailable',
                        status: _lastRefreshAuthResult.status || 0,
                        token: '',
                        user_name: userName
                    };
                } catch (e) {
                    return { ok: false, reason: 'exception', status: 0, token: '', user_name: '' };
                }
            };
            window.ensureRealUserAuth = window.ensureProtectedOperationAuth;

            function captureAuthRequestFence(options) {
                var owner = Object.prototype.hasOwnProperty.call(options, 'authOwner') ? options.authOwner : currentUser;
                var epoch = Object.prototype.hasOwnProperty.call(options, 'authEpoch') ? options.authEpoch : _authStateEpoch;
                return { check: function() {
                    if (owner !== currentUser || epoch !== _authStateEpoch) {
                        var error = new Error('账号已切换，操作已停止');
                        error.code = 'identity_changed';
                        throw error;
                    }
                }};
            }
            function normalizedAuthHeaders(options, token) {
                var headers = new Headers(options.headers || {});
                // Headers performs case-insensitive replacement, including caller-supplied arrays.
                headers.delete('Authorization');
                if (token) headers.set('Authorization', 'Bearer ' + token);
                var isFormData = typeof FormData !== 'undefined' && options.body instanceof FormData;
                if (!isFormData && !headers.has('Content-Type') && options.body != null) headers.set('Content-Type', 'application/json');
                return headers;
            }

            window.xtjProtectedFetch = async function(path, options) {
                options = options || {};
                var timeoutMs = options.timeoutMs != null ? options.timeoutMs : 15000;
                var fence = captureAuthRequestFence(options);
                fence.check();
                // ★ 2026-09-26（审计 P2-30）：离线时立即给出明确文案，不再让用户等到超时
                //   之后收到笼统的"网络不稳定"提示（写操作在离线状态注定失败）。
                if (typeof navigator !== 'undefined' && navigator.onLine === false) {
                    try {
                        var _offTs = Date.now();
                        if (_offTs - (window.__xtjOfflineToastAt || 0) > 15000) {
                            window.__xtjOfflineToastAt = _offTs;
                            if (typeof showToast === 'function') showToast('当前处于离线状态，请恢复网络后重试', 'info');
                        }
                    } catch (_eOffToast) {}
                    var offError = new Error('当前处于离线状态');
                    offError.code = 'offline';
                    offError.status = 0;
                    throw offError;
                }
                // ★ 2026-09-27（M15 配套）：把「这是后台/轮询发起的请求」这一事实透传下去。
                //   后台路径若不清零冷却，就能真正享受 30 秒冷却保护 —— 否则 DM 轮询
                //   （pollNow → updateUnreadBadge → fetchDmListShared → 这里）每一轮都会
                //   把冷却重置，服务端持续收到 /api/user/refresh。
                //   调用方通过 options.background = true 声明；默认 undefined = 用户主动操作
                //   （保持既有体验：点按钮能立即刷新 token，不被后台轮询留下的冷却拖住）。
                var auth = await window.ensureProtectedOperationAuth(
                    options.background ? { background: true } : undefined
                );
                fence.check();
                if (!auth.ok) {
                    // ★ 修复「静默无反馈」：确证失效已在 ensureProtectedOperationAuth 内弹窗；
                    //   网络类失败（unavailable/network_error）此前只 throw，调用方多半静默
                    //   吞掉，用户点按钮毫无反应。补 15 秒节流 toast。
                    if (!(auth.reason === 'expired' || auth.reason === 'forbidden' || auth.reason === 'identity_mismatch')) {
                        try {
                            var _nowTs = Date.now();
                            if (_nowTs - (window.__xtjAuthUnavailableToastAt || 0) > 15000) {
                                window.__xtjAuthUnavailableToastAt = _nowTs;
                                if (typeof showToast === 'function') showToast('网络不稳定，操作未完成，请稍后重试', 'info');
                            }
                        } catch (_eToast) {}
                    }
                    var authError = new Error(auth.reason === 'expired' ? '登录已失效' : '认证服务暂时不可用');
                    authError.code = auth.reason || 'auth_unavailable';
                    authError.status = auth.status || 0;
                    throw authError;
                }
                async function send(token) {
                    fence.check();
                    var headers = normalizedAuthHeaders(options, token);
                    var fetchOpts = Object.assign({}, options, {
                        credentials: 'include',
                        headers: headers
                    });
                    delete fetchOpts.timeoutMs;
                    delete fetchOpts.authOwner; delete fetchOpts.authEpoch; delete fetchOpts.background; delete fetchOpts.skipGlobalAuthFailure;
                    var doFetch = (typeof window.xtjFetch === 'function') ? window.xtjFetch : fetch;
                    var result = await doFetch((window.API_BASE || '') + path, fetchOpts, timeoutMs);
                    if (window.xtjObserveServiceResponse) window.xtjObserveServiceResponse(result);
                    fence.check();
                    return result;
                }
                async function isWrongPassword401(res) {
                    if (!res || res.status !== 401 || typeof res.clone !== 'function') return false;
                    try {
                        var body = await res.clone().json();
                        return !!(body && body.code === 'wrong_password');
                    } catch (_) {
                        return false;
                    }
                }
                var response = await send(auth.token);
                var wrongPassword = await isWrongPassword401(response);
                if (response.status === 401) {
                    if (!wrongPassword) {
                        fence.check();
                        var renewed = await window.refreshUserToken(true);
                        fence.check();
                        if (renewed) {
                            response = await send(renewed);
                            wrongPassword = await isWrongPassword401(response);
                        }
                    }
                }
                if (response.status === 401 && !wrongPassword && !options.skipGlobalAuthFailure) {
                    fence.check();
                    window.handleProtectedAuthFailure({ background: !!options.background });
                }
                fence.check();
                return response;
            };

            // Public feed endpoints may use identity when available, but must never force login.
            window.xtjOptionalAuthFetch = async function(path, options) {
                options = options || {};
                var timeoutMs = options.timeoutMs != null ? options.timeoutMs : 15000;
                var fence = captureAuthRequestFence(options);
                fence.check();
                var knownUser = String(currentUser || window.safeStorage.get('xtj_user') || '').trim();

                async function send(token) {
                    fence.check();
                    var headers = normalizedAuthHeaders(options, token);
                    var fetchOpts = Object.assign({}, options, {
                        credentials: 'include',
                        headers: headers
                    });
                    delete fetchOpts.timeoutMs;
                    delete fetchOpts.authOwner; delete fetchOpts.authEpoch; delete fetchOpts.background;
                    var doFetch = (typeof window.xtjFetch === 'function') ? window.xtjFetch : fetch;
                    var result = await doFetch((window.API_BASE || '') + path, fetchOpts, timeoutMs);
                    if (window.xtjObserveServiceResponse) window.xtjObserveServiceResponse(result);
                    fence.check();
                    return result;
                }

                var token = getUserToken();
                // 已登录但无 access token 时 refresh 可能因 VPN 挂起；ensureUserToken 内已有超时
                if (!token && knownUser) {
                    try {
                        token = await ensureUserToken();
                        fence.check();
                    } catch (tokenErr) {
                        fence.check();
                        console.warn('[XTJ] optional-auth token refresh failed:', tokenErr && tokenErr.message);
                        token = '';
                    }
                }
                var response = await send(token);
                if (token && response.status === 401) {
                    fence.check();
                    var renewed = await window.refreshUserToken(true);
                    fence.check();
                    response = await send(renewed || '');
                }
                fence.check();
                return response;
            };

            // P7: 头像缓存改为显式四态结构。
            // 每个条目形如 { state, url, fetched_at }：
            //   state: 'has_avatar' | 'confirmed_none' | 'fetch_failed' | 'not_fetched'
            //   url:   有头像时为 URL 字符串；confirmed_none 为 null；
            //          fetch_failed 保留上一次成功获取的 URL（降级用，可能为 null）
            //   fetched_at: 写入时间戳（ms）
            let avatarCache = {};

            // 读取内存缓存中的头像 URL（用于展示）。返回 string 或 null。
            // - has_avatar     → entry.url
            // - confirmed_none → null（TTL 内不重查）
            // - fetch_failed   → entry.url（旧 URL 降级，可能为 null）
            // - not_fetched    → null
            function getAvatarUrl(userName) {
                if (!userName) return null;
                var entry = avatarCache[userName];
                if (!entry) return null;
                return entry.url && window.xtjUploadDisplayUrl ? window.xtjUploadDisplayUrl(entry.url) : (entry.url || null);
            }

            // 内存缓存是否仍处于 TTL 内（调用方不应重新查询后端）。
            function hasFreshAvatarCache(userName) {
                if (!userName) return false;
                var entry = avatarCache[userName];
                if (!entry || entry.state === 'not_fetched') return false;
                var age = Date.now() - (entry.fetched_at || 0);
                return age < (entry.state==='fetch_failed'?5000:entry.state==='confirmed_none'?30000:AVATAR_FETCH_TTL_MS);
            }

            // 写入内存缓存条目。fetch_failed 时若 url 为空则保留旧 URL（降级）。
            function setAvatarCacheEntry(userName, state, url) {
                if (!userName) return;
                var now = Date.now();
                var prevUrl = (avatarCache[userName] && avatarCache[userName].url) || null;
                var resolvedUrl;
                if (state === 'has_avatar') {
                    resolvedUrl = url || null;
                } else if (state === 'fetch_failed') {
                    resolvedUrl = url || prevUrl;
                } else {
                    resolvedUrl = null;
                }
                avatarCache[userName] = {
                    state: state,
                    url: resolvedUrl && window.xtjUploadDisplayUrl ? window.xtjUploadDisplayUrl(resolvedUrl) : resolvedUrl,
                    fetched_at: now
                };
            }

            // ★ 头像缓存版本化读写（含 TTL 和 fetched_at）
            // 返回 { username: { state, url, fetched_at } } 对象映射。
            function readAvatarCacheFromStorage() {
                try {
                    var raw = window.safeLocalStorageGetJSON(AVATAR_CACHE_KEY, null);
                    var now = Date.now();
                    if (raw && raw.version === AVATAR_CACHE_VERSION && raw.data) {
                        var result = {};
                        var keys = Object.keys(raw.data);
                        for (var i = 0; i < keys.length; i++) {
                            var entry = raw.data[keys[i]];
                            if (!entry || typeof entry !== 'object') continue;
                            // 迁移旧格式：无 state 字段但有 url → 视为 has_avatar
                            var state = entry.state || (entry.url ? 'has_avatar' : null);
                            if (!state) continue;
                            // fetch_failed 不持久化（仅内存），防御性跳过
                            if (state === 'fetch_failed') continue;
                            var fetchedAt = entry.fetched_at || 0;
                            // TTL 按状态区分：has_avatar 24h，confirmed_none 30s
                            var ttl = state === 'confirmed_none' ? 30000 : AVATAR_CACHE_TTL_MS;
                            if ((now - fetchedAt) >= ttl) continue;
                            // has_avatar 必须有 url
                            if (state === 'has_avatar' && !entry.url) continue;
                            // 旧版本把 base64 头像原图（可达几 MB）存进了这里：每次启动都要解析它，还会撑爆存储配额。丢掉，改走小图地址。
                            if (typeof entry.url === 'string' && entry.url.indexOf('data:') === 0) continue;
                            result[keys[i]] = {
                                state: state,
                                url: entry.url || null,
                                fetched_at: fetchedAt
                            };
                        }
                        return result;
                    }
                    // 迁移旧格式 { username: url }
                    var old = window.safeLocalStorageGetJSON("xtj_avatars", null);
                    if (old && typeof old === 'object' && !old.version) {
                        var migrated = { version: AVATAR_CACHE_VERSION, data: {} };
                        var oldKeys = Object.keys(old);
                        for (var j = 0; j < oldKeys.length; j++) {
                            if (typeof old[oldKeys[j]] === 'string') {
                                migrated.data[oldKeys[j]] = {
                                    state: 'has_avatar',
                                    url: old[oldKeys[j]],
                                    fetched_at: Date.now()
                                };
                            }
                        }
                        window.safeStorage.set(AVATAR_CACHE_KEY, JSON.stringify(migrated));
                        // 迁移后删除旧缓存
                        try { window.safeStorage.remove("xtj_avatars"); } catch(e) {}
                        var mResult = {};
                        var mKeys = Object.keys(migrated.data);
                        for (var k = 0; k < mKeys.length; k++) {
                            mResult[mKeys[k]] = migrated.data[mKeys[k]];
                        }
                        return mResult;
                    }
                } catch(e) {}
                return {};
            }
            // data 为 { username: { state, url, fetched_at } } 对象映射。
            // 只持久化 has_avatar 与 confirmed_none；fetch_failed 不写入 localStorage。
            function writeAvatarCacheToStorage(data) {
                try {
                    var now = Date.now();
                    var wrapped = { version: AVATAR_CACHE_VERSION, data: {} };
                    var keys = Object.keys(data || {});
                    for (var i = 0; i < keys.length; i++) {
                        var entry = data[keys[i]];
                        if (!entry || typeof entry !== 'object') continue;
                        // 只持久化 has_avatar 和 confirmed_none
                        if (entry.state !== 'has_avatar' && entry.state !== 'confirmed_none') continue;
                        // 跳过已过期的 confirmed_none（30s TTL）
                        if (entry.state === 'confirmed_none' &&
                            (now - (entry.fetched_at || 0)) >= 30000) continue;
                        // has_avatar 必须有 url
                        if (entry.state === 'has_avatar' && !entry.url) continue;
                        // base64 原图不入本地缓存（体积不可控，会撑爆配额让整张缓存写入失败）
                        if (typeof entry.url === 'string' && entry.url.indexOf('data:') === 0) continue;
                        wrapped.data[keys[i]] = {
                            state: entry.state,
                            url: entry.url || null,
                            fetched_at: entry.fetched_at || now
                        };
                    }
                    window.safeStorage.set(AVATAR_CACHE_KEY, JSON.stringify(wrapped));
                } catch(e) {}
            }
            function invalidateAvatarCacheEntry(username) {
                if (!username) return;
                // P7: 上传头像后立即失效 confirmed_none 缓存（设置为 not_fetched），
                // 这样下次 fetchAvatarUrl 会重新查询后端获取新头像。
                // 清除 url（与原 delete 行为一致），避免 onerror 后重渲染复用已失效的 URL。
                avatarCache[username] = {
                    state: 'not_fetched',
                    url: null,
                    fetched_at: 0
                };
                try {
                    var raw = window.safeLocalStorageGetJSON(AVATAR_CACHE_KEY, null);
                    if (raw && raw.version === AVATAR_CACHE_VERSION && raw.data) {
                        delete raw.data[username];
                        window.safeStorage.set(AVATAR_CACHE_KEY, JSON.stringify(raw));
                    }
                } catch(e) {}
            }
            // ★ 暴露为全局函数，供 inline onerror 调用
            window.__xtjInvalidateAvatarCache = function(username) {
                invalidateAvatarCacheEntry(username);
            };

            window.xtjFetchAvatarUrl = function(username) { return fetchAvatarUrl(username); };

            // 从后端 API 获取用户头像（修复 RLS 权限问题，不再直接查询 __avatar__）
            // P7: 显式四态 — has_avatar / confirmed_none / fetch_failed / not_fetched
            async function fetchAvatarUrl(userName) {
                if (!userName) return null;
                // P7: TTL 内的缓存直接返回，不重新查询后端。
                // - has_avatar     → 返回 url
                // - confirmed_none → 返回 null（TTL 内不重查）
                // - fetch_failed   → 返回旧 url（降级，可能为 null）
                if (hasFreshAvatarCache(userName)) {
                    return getAvatarUrl(userName);
                }
                var requestedEntry=avatarCache[userName];
                try {
                    var resp = await fetch(API_BASE + '/api/avatar/public/' + encodeURIComponent(userName));
                    if(avatarCache[userName]!==requestedEntry)return getAvatarUrl(userName);
                    if (!resp.ok) {
                        // P7: 网络失败 — 设置 fetch_failed，不缓存为无头像。
                        // 保留旧 URL 用于降级展示。
                        setAvatarCacheEntry(userName, 'fetch_failed', null);
                        return getAvatarUrl(userName);
                    }
                    var result = await resp.json();
                    if(avatarCache[userName]!==requestedEntry)return getAvatarUrl(userName);
                    if (result.ok && result.avatar_url) {
                        setAvatarCacheEntry(userName, 'has_avatar', result.avatar_url);
                        return getAvatarUrl(userName);
                    }
                    if (result.ok && result.avatar_url === null) {
                    // P7: 后端确认无头像 — 清除旧缓存并设置 confirmed_none，TTL 内有效。
                    delete avatarCache[userName];
                    setAvatarCacheEntry(userName, 'confirmed_none', null);
                    return null;
                }
                    // 后端返回非预期结构 — 视为失败
                    setAvatarCacheEntry(userName, 'fetch_failed', null);
                    return getAvatarUrl(userName);
                } catch(e) {
                    // P7: 网络异常 — 设置 fetch_failed，降级返回旧缓存 URL。
                    if(avatarCache[userName]!==requestedEntry)return getAvatarUrl(userName);
                    setAvatarCacheEntry(userName, 'fetch_failed', null);
                    return getAvatarUrl(userName);
                }
            }

        function readUserSession() {
            try {
                var raw = window.safeStorage.get(USER_SESSION_KEY);
                if (!raw) return null;
                var parsed = JSON.parse(raw);
                return parsed && typeof parsed === "object" ? parsed : null;
            } catch (e) {
                return null;
            }
        }

        function writeUserSession(userName, options) {
            var name = String(userName || "").trim();
            if (!name) return null;
            var now = Date.now();
            var existing = readUserSession();
            var resetLoginAt = !!(options && options.resetLoginAt);
            var loginAt = resetLoginAt ? now : Number(existing && existing.user_name === name ? existing.login_at : 0);
            if (!Number.isFinite(loginAt) || loginAt <= 0) loginAt = now;
            var next = {
                user_name: name,
                login_at: loginAt,
                last_active_at: now
            };
            window.safeStorage.set(USER_SESSION_KEY, JSON.stringify(next));
            window.safeStorage.set("xtj_user", name);
            lastUserSessionWriteAt = now;
            return next;
        }

        // Remove credentials left by earlier clients; ongoing sessions are renewed
        // exclusively through the HttpOnly refresh cookie.
        try { sessionStorage.removeItem('xtj_pw_hash'); window.safeStorage.remove('xtj_pw_hash'); } catch(e) {}

        function clearUserSessionStorage() {
            try { window.safeStorage.remove(USER_SESSION_KEY); } catch (e) {}
            try { window.safeStorage.remove("xtj_user"); } catch (e) {}
            try { sessionStorage.removeItem("xtj_pw_hash"); } catch (e) {}
            try { window.safeStorage.remove("xtj_pw_hash"); } catch (e) {}
            lastUserSessionWriteAt = 0;
        }

        function restoreCurrentUserFromSession() {
            var now = Date.now();
            var session = readUserSession();
            if (!session) {
                var legacyUser = "";
                try { legacyUser = window.safeStorage.get("xtj_user") || ""; } catch (e) { legacyUser = ""; }
                legacyUser = String(legacyUser || "").trim();
                if (legacyUser) {
                    writeUserSession(legacyUser, { resetLoginAt: true });
                    return legacyUser;
                }
                return "";
            }
            var userName = String(session.user_name || "").trim();
            var lastActiveAt = Number(session.last_active_at || 0);
            if (!userName || !Number.isFinite(lastActiveAt) || lastActiveAt <= 0 || (now - lastActiveAt) > USER_SESSION_TTL_MS) {
                clearUserSessionStorage();
                return "";
            }
            var loginAt = Number(session.login_at || 0);
            if (!Number.isFinite(loginAt) || loginAt <= 0) loginAt = lastActiveAt;
            try {
                localStorage.setItem(USER_SESSION_KEY, JSON.stringify({
                    user_name: userName,
                    login_at: loginAt,
                    last_active_at: now
                }));
                window.safeStorage.set("xtj_user", userName);
            } catch (e) {}
            lastUserSessionWriteAt = now;
            return userName;
        }

        function touchUserSession(force) {
            // ★ 幽灵会话防护：当前认证状态已是登出（显式登出/启动时身份不匹配/会话过期清理后），
            // 直接 return，绝不把残留的 xtj_user 重新写回 storage，避免"UI 未登录但 storage 显示已登录"。
            if (window._xtjAuthState === 'unauthenticated') return;
            var userName = String(window.currentUser || window._lastKnownUser || "").trim();
            if (!userName) return;
            var now = Date.now();
            if (!force && lastUserSessionWriteAt && (now - lastUserSessionWriteAt) < USER_SESSION_TOUCH_INTERVAL_MS) return;
            writeUserSession(userName, { resetLoginAt: false });
        }

        window.touchUserSession = touchUserSession;
        document.addEventListener("visibilitychange", function () {
            if (!document.hidden) touchUserSession(false);
        });
        window.addEventListener("focus", function () {
            touchUserSession(false);
        });

        let currentUser = restoreCurrentUserFromSession();
        window.currentUser = currentUser;
        window._lastKnownUser = currentUser;
        // ★ 认证状态机：auth_pending | authenticated | unauthenticated | offline_unverified
        window._xtjAuthState = currentUser ? 'auth_pending' : 'unauthenticated';
        window._xtjCanonicalUser = ''; // 服务端确认的权威用户名

        // ★ 是否已通过服务端验证（auth_pending 期间禁止所有受保护操作）
        window.isAuthenticated = function() {
            return window._xtjAuthState === 'authenticated';
        };
        window.getCanonicalUser = function() {
            return window._xtjCanonicalUser || window.currentUser || '';
        };

        // ★ 启动时尝试验证会话：如果从 session 恢复了用户，用 refresh cookie 验证
        var _startupAuthVerified = false;
        if (currentUser) {
            loadCurrentUserInfoSnapshot(currentUser).catch(function() {});
            // 异步验证：尝试用 refresh cookie 获取 token 并校验身份
            var startupAuthEpoch = _authStateEpoch;
            (async function() {
                try {
                    var refreshResult = await refreshUserTokenViaCookie();
                    if (startupAuthEpoch !== _authStateEpoch) return;
                    var serverUser = (refreshResult && refreshResult.user_name) || '';
                    if (serverUser && serverUser !== currentUser) {
                        // Token 身份与会话不一致，清除幽灵登录状态
                        clearAllAuthState({ revokeRemote: false, broadcast: false, reason: 'startup_identity_mismatch' });
                        currentUser = '';
                        window.currentUser = '';
                        window._lastKnownUser = '';
                        window._xtjAuthState = 'unauthenticated';
                        window._xtjCanonicalUser = '';
                        // 刷新 UI
                        if (typeof initUI === 'function') initUI().catch(function() {});
                    } else if (serverUser) {
                        _startupAuthVerified = true;
                        window._xtjAuthState = 'authenticated';
                        window._xtjCanonicalUser = serverUser;
                        // 确保内部状态一致
                        if (serverUser !== currentUser) {
                            currentUser = serverUser;
                            window.currentUser = serverUser;
                            window._lastKnownUser = serverUser;
                            writeUserSession(serverUser, { resetLoginAt: false });
                        }
                        try { if (typeof window.__xtjPrefetchAiDataOnBoot === 'function') window.__xtjPrefetchAiDataOnBoot(); } catch (_) {}
                    } else {
                        // ★ 修复：refreshUserTokenViaCookie 对 401/403/网络错误从不 reject（返回空对象），
                        // 此前都没有分支处理：auth_pending 卡死、UI 维持"已登录"幽灵态、受保护操作
                        // 每次经 ensureProtectedOperationAuth 忙等 5 秒后才报失效；
                        // 下方 catch 的 no_cookie/offline_unverified 判定实际不可达。
                        var _rReason = (_lastRefreshAuthResult && _lastRefreshAuthResult.reason) || '';
                        if (_rReason === 'invalid_response') {
                            // ★ 修复：HTTP 200 但响应体缺 token 属于服务端异常/半兼容响应，
                            //   不构成「确证失效」，不再清 30 天本地会话（此前误杀）。
                            window._xtjAuthState = 'offline_unverified';
                        } else if (_rReason === 'expired' || _rReason === 'forbidden') {
                            // ★ 修复「每次部署后掉登录」：Render 部署窗口/边缘抖动可能产生
                            //   一次性 401。清掉 30 天本地会话前先绕过冷却延迟 1.5s 重试一次
                            //   做二次确认；仍确证失效才清。期间恢复成功则直接回到 authenticated。
                            try { _refreshCooldownUntil = 0; } catch (_eCd2) {}
                            await new Promise(function (r) { setTimeout(r, 1500); });
                            if (startupAuthEpoch !== _authStateEpoch) return;
                            var _recheck = await refreshUserTokenViaCookie();
                            if (startupAuthEpoch !== _authStateEpoch) return;
                            if (_recheck && _recheck.token) {
                                if (_recheck.user_name && _recheck.user_name !== currentUser) {
                                    // 二次校验返回了不同账号：绝不静默覆盖 currentUser，直接清理本地状态防止跨账号串台
                                    clearAllAuthState({ revokeRemote: false, broadcast: false, reason: 'startup_recheck_identity_mismatch' });
                                    currentUser = '';
                                    window.currentUser = '';
                                    window._lastKnownUser = '';
                                    window._xtjAuthState = 'unauthenticated';
                                    window._xtjCanonicalUser = '';
                                    if (typeof initUI === 'function') initUI().catch(function() {});
                                } else {
                                    _startupAuthVerified = true;
                                    window._xtjAuthState = 'authenticated';
                                    window._xtjCanonicalUser = _recheck.user_name || currentUser;
                                    try { if (typeof window.__xtjPrefetchAiDataOnBoot === 'function') window.__xtjPrefetchAiDataOnBoot(); } catch (_) {}
                                }
                            } else if (_lastRefreshAuthResult.reason === 'expired' || _lastRefreshAuthResult.reason === 'forbidden') {
                                // 二次确认仍确证失效：清除幽灵登录
                                clearAllAuthState({ revokeRemote: false, broadcast: false, reason: 'startup_refresh_' + _lastRefreshAuthResult.reason });
                                currentUser = '';
                                window.currentUser = '';
                                window._lastKnownUser = '';
                                window._xtjAuthState = 'unauthenticated';
                                window._xtjCanonicalUser = '';
                                if (typeof initUI === 'function') initUI().catch(function() {});
                                // Cold-start expiry is visible without forcing Safari's password UI.
                                try { if (typeof showToast === 'function') showToast('登录已过期，点击登录可继续', 'error'); } catch (_eT) {}
                            } else {
                                // 二次确认时变成网络类失败：不注销本地会话
                                window._xtjAuthState = 'offline_unverified';
                            }
                        } else {
                            // 网络/服务不可用：不注销本地会话，但退出 auth_pending 忙等态
                            window._xtjAuthState = 'offline_unverified';
                        }
                    }
                } catch (e) {
                    // 验证失败，如果 refresh cookie 不存在则清除幽灵状态
                    if (_lastRefreshAuthResult.reason === 'expired' || _lastRefreshAuthResult.reason === 'no_cookie') {
                        clearAllAuthState({ revokeRemote: false, broadcast: false, reason: 'startup_refresh_expired' });
                        currentUser = '';
                        window.currentUser = '';
                        window._lastKnownUser = '';
                        window._xtjAuthState = 'unauthenticated';
                        window._xtjCanonicalUser = '';
                        if (typeof initUI === 'function') initUI().catch(function() {});
                    } else {
                        // 网络暂时失败，保留本地用户名但标记为 offline_unverified
                        window._xtjAuthState = 'offline_unverified';
                    }
                } finally {
                    notifyStartupAuthSettled();
                }
            })();
        }

        // ★ 多标签页账号切换同步 (BroadcastChannel) - 带事件去重
        (function() {
            try {
                // ★ 生成稳定的 sourceTabId
                var _sourceTabId = 'tab_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
                var _processedEventIds = {};
                var _MAX_PROCESSED_EVENTS = 50;

                function _isOwnMessage(msg) {
                    return msg && msg.sourceTabId === _sourceTabId;
                }
                function _isEventProcessed(eventId) {
                    if (!eventId) return false;
                    return !!_processedEventIds[eventId];
                }
                function _markEventProcessed(eventId) {
                    if (!eventId) return;
                    _processedEventIds[eventId] = Date.now();
                    // 清理超过50条旧记录
                    var keys = Object.keys(_processedEventIds);
                    if (keys.length > _MAX_PROCESSED_EVENTS) {
                        keys.sort(function(a, b) { return _processedEventIds[a] - _processedEventIds[b]; });
                        var toRemove = keys.length - _MAX_PROCESSED_EVENTS;
                        for (var i = 0; i < toRemove; i++) { delete _processedEventIds[keys[i]]; }
                    }
                }

                var authChannel = new BroadcastChannel('xtj_auth_sync');
                function _bindAuthChannelListeners() {
                authChannel.addEventListener('message', function(event) {
                    var msg = event && event.data;
                    if (!msg || !msg.type) return;
                    // ★ 忽略自己发出的消息
                    if (_isOwnMessage(msg)) return;
                    // ★ 防止重复消费
                    if (_isEventProcessed(msg.eventId)) return;
                    _markEventProcessed(msg.eventId);

                    if (msg.type === 'account_switched' || msg.type === 'logout') {
                        // 其他标签页切换了账号，本标签页必须清除旧状态
                        // ★ broadcast:false 防止形成循环广播
                        // ★ 修复(P0-02)：account_switched 时不能删共享 localStorage ——
                        //   新登录的标签页可能刚写入新账号的 xtj_user/会话态，源标签页
                        //   已自行清理；此处再删会让新登录标签页刷新后掉线。仅清内存态。
                        clearAllAuthState({ revokeRemote: false, broadcast: false, reason: 'remote_sync', preserveSharedStorage: msg.type === 'account_switched' });
                        currentUser = '';
                        window.currentUser = '';
                        window._lastKnownUser = '';
                        if (typeof initUI === 'function') initUI().catch(function() {});
                        if (typeof showToast === 'function') showToast('账号已在其他窗口切换，请重新登录', 'info');
                    }
                });
                }
                _bindAuthChannelListeners();
                // 登录成功后广播
                window.__xtjBroadcastAuthChange = function(newUser) {
                    try {
                        var eventId = 'auth_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
                        _markEventProcessed(eventId);
                        authChannel.postMessage({
                            type: 'account_switched',
                            eventId: eventId,
                            sourceTabId: _sourceTabId,
                            user: newUser,
                            timestamp: Date.now()
                        });
                    } catch (e) {}
                };
                // 退出时广播
                window.__xtjBroadcastLogout = function(reason) {
                    try {
                        var eventId = 'logout_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
                        _markEventProcessed(eventId);
                        authChannel.postMessage({
                            type: 'logout',
                            eventId: eventId,
                            sourceTabId: _sourceTabId,
                            reason: reason || 'manual',
                            timestamp: Date.now()
                        });
                    } catch (e) {}
                };
                // ★ 审计修复：页面卸载时关闭 BroadcastChannel，避免 bfcache 往返/多实例累积
                // ★ 2026-09-24 修复：pagehide 在进入 bfcache 时同样触发，往返恢复后通道已
                //   closed 且无重建路径 —— 跨 tab 登录态同步在本 tab 生命周期内永久断裂。
                //   pageshow（persisted=true）时重建通道并重新绑定监听。
                try {
                    window.addEventListener('pagehide', function() {
                        try { authChannel.close(); } catch (eClose) {}
                    }, { once: true });
                    window.addEventListener('pageshow', function(eShow) {
                        if (!eShow || !eShow.persisted) return;
                        try { if (authChannel) { try { authChannel.close(); } catch (_) {} } } catch (eC2) {}
                        try {
                            authChannel = new BroadcastChannel('xtj_auth_sync');
                            _bindAuthChannelListeners();
                        } catch (eRebuild) {}
                    });
                } catch (eBind) {}
            } catch (e) {
                // BroadcastChannel 不可用（旧浏览器），静默降级
            }
        })();

        var statsEl = document.getElementById('statsSection');
        if (statsEl && !currentUser) statsEl.style.display = 'none';

        // 记录用户访问到后端统计（API优先，Supabase直连兜底）
        var _visitLoggedToday = false;
        function logUserVisitToApi(userName) {
            if (!userName) return;
            if (typeof API_BASE !== 'undefined' && API_BASE) {
                try {
                    var userToken = getUserToken();
                    if (!userToken) return;
                    var headers = { 'Content-Type': 'application/json' };
                    headers['Authorization'] = 'Bearer ' + userToken;
                    var body = { user_name: userName };
                    fetch(API_BASE + '/api/log-user-visit', {
                        method: 'POST', headers: headers, body: JSON.stringify(body)
                    }).catch(function(){
                        // ★ 2026-09-24 修复：此处原误调 checkReportReplies()（复制粘贴错误）——
                        //   与访问日志无关，还会多发一次幽灵通知请求；改为与"无 API_BASE"
                        //   分支一致的 Supabase 直写兜底（同天只记一次）。
                        try {
                            if (sb && !_visitLoggedToday) {
                                _visitLoggedToday = true;
                                var today = new Date().toISOString().slice(0, 10);
                                sb.from('posts').insert([{
                                    user_name: userName || 'anonymous',
                                    content: JSON.stringify({ date: today }),
                                    media_type: '__user_visit__',
                                    media_url: today,
                                    actor_key: 'uvisit_' + Date.now()
                                }]).then(function(){}, function(){});
                            }
                        } catch (_) {}
                    });
                } catch(e) {}
            } else if (sb && !_visitLoggedToday) {
                // 无后端API时直接写Supabase，同天只记录一次
                _visitLoggedToday = true;
                var today = new Date().toISOString().slice(0, 10);
                try {
                    sb.from('posts').insert([{
                        user_name: userName || 'anonymous',
                        content: JSON.stringify({ date: today }),
                        media_type: '__user_visit__',
                        media_url: today,
                        actor_key: 'uvisit_' + Date.now()
                    }]).then(function(){}, function(){});
                } catch(e) {}
            }
        }

        // IP级访问记录（无后端API时直接写Supabase）
        var _ipVisitDay = '';
        function logIpVisitToSupabase() {
            if (typeof API_BASE !== 'undefined' && API_BASE) return; // 有后端API时不重复记录
            if (!sb) return;
            var today = new Date().toISOString().slice(0, 10);
            if (_ipVisitDay === today) return; // 同天只记一次
            _ipVisitDay = today;
            try {
                sb.from('posts').insert([{
                    user_name: 'visitor',
                    content: JSON.stringify({ date: today }),
                    media_type: '__visit__',
                    media_url: today,
                    actor_key: 'visit_' + Date.now()
                }]).then(function(){}, function(){});
            } catch(e) {}
        }

        // ★ 审计修复：原"前端攻击检测"（RAPID_CLICK >8次/秒 写 Supabase）是死逻辑——
        // logFrontendAttack 首行 `if (typeof API_BASE !== 'undefined' && API_BASE) return;`
        // 而 API_BASE 恒存在，检测从未生效，却长期占用一个全局 capture click 监听。
        // 已删除该死代码与全局监听；如确需攻击检测，应改走后端 API 上报。

        let dockChatListCacheTime = 0;
        const DOCK_CHAT_CACHE_DURATION = 20000;
        let deviceId;
        try { deviceId = window.safeStorage.get("xtj_device_id"); } catch(e) { deviceId = null; }
        if (!deviceId) {
            try { deviceId = crypto.randomUUID(); } catch(e) { deviceId = 'd_' + Date.now() + '_' + Math.random().toString(36).slice(2,9); }
            window.safeStorage.set("xtj_device_id", deviceId);
        }
        window.deviceId = deviceId;

        let delPostId = null, delOwnerKey = null;
        let activePostId = null;
        const viewTracked = new Set();
        // 挂到 window：登出清理 clearAllAuthState 中 window.viewTracked.clear() 依赖此引用
        window.viewTracked = viewTracked;
        let postVisibilityObserver = null;
        let postDwellObserver = null;
        const postDwellTimers = new Map();
        const POST_DWELL_THRESHOLD = 0.5;
        const POST_DWELL_DELAY = 1200;

        // ★ 修复 M4：页面卸载 / 面板切换时清理 Observer 和 Timer
        function cleanupObservers() {
            if (postVisibilityObserver) {
                try { postVisibilityObserver.disconnect(); } catch(e) {}
                postVisibilityObserver = null;
            }
            if (postDwellObserver) {
                try { postDwellObserver.disconnect(); } catch(e) {}
                postDwellObserver = null;
            }
            postDwellTimers.forEach(function(timerId, postId) {
                clearTimeout(timerId);
            });
            postDwellTimers.clear();
        }
        window.addEventListener('beforeunload', cleanupObservers);
        // 在面板切换时也清理（由 switchTab 调用）
        window.__xtjCleanupObservers = cleanupObservers;
        function primePostReveal(nodes) {
            Array.from(nodes || []).forEach(function(post, index) {
                if (!post || post.classList.contains('visible')) return;
                post.style.setProperty('--post-enter-delay', Math.min(index, 5) * 42 + 'ms');
            });
        }
        function clearPostDwellTimer(postId) {
            if (!postId || !postDwellTimers.has(postId)) return;
            clearTimeout(postDwellTimers.get(postId));
            postDwellTimers.delete(postId);
        }
        function schedulePostDwellTracking(postId) {
            if (!postId || postDwellTimers.has(postId) || !canTrackViewNow(postId)) return;
            var dwellOwner = currentUser, dwellEpoch = _authStateEpoch;
            var timerId = setTimeout(function() {
                postDwellTimers.delete(postId);
                if (currentUser === dwellOwner && _authStateEpoch === dwellEpoch) trackView(postId);
            }, POST_DWELL_DELAY);
            postDwellTimers.set(postId, timerId);
        }
        function getPostVisibilityObserver() {
            if (!postVisibilityObserver) {
                try {
                    postVisibilityObserver = new IntersectionObserver(e => {
                        e.forEach(i => {
                            if (i.isIntersecting) {
                                i.target.classList.add('visible');
                            }
                        });
                    }, { threshold: 0.05 });
                } catch(_) {
                    postVisibilityObserver = { observe: function(el) { el.classList.add('visible'); } };
                }
            }
            return postVisibilityObserver;
        }
        function getPostDwellObserver() {
            if (!postDwellObserver) {
                try {
                    postDwellObserver = new IntersectionObserver(function(entries) {
                        entries.forEach(function(entry) {
                            var target = entry && entry.target;
                            var postId = target ? String(target.getAttribute('data-post-id') || '').trim() : '';
                            if (!postId) return;
                            var postHeight = entry.boundingClientRect && entry.boundingClientRect.height;
                            var viewportHeight = entry.rootBounds && entry.rootBounds.height || window.innerHeight;
                            var enoughVisible = postHeight && entry.intersectionRect ? entry.intersectionRect.height >= Math.min(postHeight, viewportHeight) * POST_DWELL_THRESHOLD : entry.intersectionRatio >= POST_DWELL_THRESHOLD;
                            if (entry.isIntersecting && enoughVisible) {
                                schedulePostDwellTracking(postId);
                            } else {
                                clearPostDwellTimer(postId);
                            }
                        });
                    }, { threshold: [0, 0.25, 0.5, 0.75, 1] });
                } catch (_) {
                    postDwellObserver = {
                        observe: function() {},
                        unobserve: function() {}
                    };
                }
            }
            return postDwellObserver;
        }
        function observePostViewportState(nodes) {
            var list = Array.from(nodes || []).filter(Boolean);
            // Paint the first few posts immediately so mobile users never sit on
            // blank opacity-0 cards while IntersectionObserver catches up.
            list.slice(0, 6).forEach(function(post) {
                if (!post.classList.contains('visible')) post.classList.add('visible');
            });
            // ★ 2026-09-27 修复（审计 P3：重复 observe 造成回调风暴）：
            //   IntersectionObserver.observe() 对**同一个元素**重复调用不会新增监听（规范上
            //   是幂等的），但本项目里同一批 .post 节点会被反复交给本函数：
            //     · appendMorePosts 末尾对 `feed.querySelectorAll(".post:not(.visible)")` 调用；
            //     · initPostScrollAnimation 对 `document.querySelectorAll('.post')` **全量**调用；
            //     · renderFeedWithAvatars 全量重建后再次调用。
            //   第二条尤其致命：`document` 级选择器会把所有历史卡片再喂一遍，若节点已经
            //   被 DOM 回收（父节点没了但 JS 里仍持有引用），observe 会让 observer 永久持有
            //   该节点 → 节点无法被 GC，且每次交叉回调仍会执行 classList.add 等逻辑，
            //   长会话下累积成明显卡顿与内存增长。
            //   现在 observe 前先 unobserve，并跳过已脱离文档的节点；同时对每个节点打标记
            //   做短路，保证同一节点在**同一代** observer 上只注册一次。
            //   （标记随节点一起被丢弃，DOM 重建后新节点会重新注册，语义不变。）
            //   ⚠️ 不改动 dock bar / dock capsule 及其动画逻辑，仅收敛 feed 的 observer 注册。
            list.forEach(function(post) {
                if (!post) return;
                // 已脱离文档（被 DOM 回收）→ 不注册，避免 observer 持有不可回收引用
                if (post.isConnected === false) {
                    try { getPostVisibilityObserver().unobserve(post); } catch (_) {}
                    try { getPostDwellObserver().unobserve(post); } catch (_) {}
                    post.__xtjPostObserved = '';
                    return;
                }
                // 本代已注册过 → 跳过（避免重复交回 observer）
                if (post.__xtjPostObserved === 'v1') return;
                var visObs = getPostVisibilityObserver();
                var dwellObs = getPostDwellObserver();
                // 先移除再添加：即使标记因外部克隆/重建而失效，也不会叠加监听
                try { visObs.unobserve(post); } catch (_) {}
                try { dwellObs.unobserve(post); } catch (_) {}
                try { visObs.observe(post); } catch (_) {}
                try { dwellObs.observe(post); } catch (_) {}
                try { post.__xtjPostObserved = 'v1'; } catch (_) {}
            });
            // Failsafe: any remaining hidden posts become visible shortly after.
            if (list.some(function(post) { return !post.classList.contains('visible'); })) {
                setTimeout(function() {
                    list.forEach(function(post) {
                        if (post && post.isConnected && !post.classList.contains('visible')) {
                            post.classList.add('visible');
                        }
                    });
                }, 400);
            }
        }
        const CACHE_KEY = "xtj_feed_cache_v8";
        const CACHE_DURATION = 5 * 60 * 1000; // 5分钟

        const POST_METADATA_MARKER = "__xtj_post_v2__";
        const POST_META_DEFAULTS = {
            visibility: "public",
            is_pinned: false,
            pinned_at: null,
            updated_at: null,
            edited_at: null,
            fileSize: null,
            originalSize: null,
            mimeType: "",
            poster_url: "",
        };
        let postSearchState = {
            keyword: "",
            user: "",
            startDate: "",
            endDate: "",
            visibility: "all",
            onlyMine: false
        };
        let editPostId = null;
        let postFilterUsersLoaded = false;
        let postFilterUsersLoading = false;
        let postFilterUsers = [];
        let postFilterUsersLoadSeq = 0;
        let postFilterUsersLoadTimer = null;

        function stopPostFilterUsersLoading() {
            if (postFilterUsersLoadTimer) {
                clearTimeout(postFilterUsersLoadTimer);
                postFilterUsersLoadTimer = null;
            }
            postFilterUsersLoading = false;
        }

        function renderPostFilterUserLoader() {
            return '<div class="xtj-magic-loading" style="display:flex;align-items:center;justify-content:center;min-height:140px;padding:16px 0;"><div class="xtj-loading-skeleton" style="width:100%"><div class="xtj-skeleton-card"><div class="xtj-skeleton-header"><div class="xtj-skeleton-avatar"></div><div class="xtj-skeleton-lines"><div class="xtj-skeleton-line medium"></div><div class="xtj-skeleton-line short"></div></div></div><div class="xtj-skeleton-body"><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line short"></div></div></div></div></div>';
        }

// ★ 2026-09-26（审计 P1-5）：管理员身份以**服务端下发的权威标志**为准。
//   旧实现只比较 (currentUser || window.currentUser) === ADMIN_NAME，而 currentUser
//   来自 localStorage.xtj_user（用户可在控制台任意改写）——禁言/封禁用户改一个
//   localStorage 值即可让前端门禁放行，管理员入口也会被伪造显示。
//   checkUserRestrictions()（02-auth-restrictions.js）会把服务端返回的 is_admin
//   写入 window.__xtjServerIsAdmin；一旦该标志已被服务端确认过，就以它为准。
//   未收到服务端响应前（首屏、离线）保留旧的名字比较，避免管理员界面直接失效。
function isAdmin() {
    var owner = String(currentUser || window.currentUser || '');
    return owner === ADMIN_NAME && window.__xtjServerIsAdminOwner === owner && window.__xtjServerIsAdmin === true;
}
        function clearFeedCache() {
            try { window.safeStorage.remove(CACHE_KEY); } catch (e) {}
            feedVisiblePostsCache = null;
            feedMapsCache = null;
        }
        window.clearFeedCache = clearFeedCache;

        window.syncProfileUser = window.syncProfileUser || function() {
            var name = document.getElementById('profileName');
            var status = document.getElementById('profileStatus');
            var avatar = document.getElementById('profileAvatar');
            if (!name) return;
            if (window.currentUser) {
                name.textContent = window.currentUser;
                if (status) status.textContent = '查看资料';
                if (avatar) avatar.textContent = window.currentUser[0].toUpperCase();
            } else {
                name.textContent = '未登录';
                if (status) status.textContent = '请先登录';
                if (avatar) avatar.textContent = '?';
            }
        };

        var xtjModuleDefinitions = {
            enhancements: { scripts: ['xtj-module-core-animations', 'xtj-module-features', 'xtj-module-ui-effects'] },
            'ai-agent': { styles: ['xtj-module-ai-style','xtj-module-ai-reading-style','xtj-module-ai-features-style'], scripts: ['xtj-module-ai-script'] },
            'photo-wall': { scripts: ['xtj-module-photo-data', 'xtj-module-photo-render', 'xtj-module-photo-main'] },
            'photo-preview': { styles: ['xtj-module-photo-preview-style'], scripts: ['xtj-module-photo-preview', 'xtj-module-photo-preview-hotfix'] },
            'photo-upload': { dependencies: ['photo-wall'], scripts: ['xtj-module-photo-upload'] },
            // ★ 2026-09-13 安全加固（M-2 短期措施）：gsap 使用固定版本 CDN，补齐 SRI。
            // hash 由 gsap@3.12.5/dist/gsap.min.js 实体文件计算（openssl 与 Node crypto
            // 双路径交叉验证一致）。integrity 校验失败时浏览器拒绝执行该脚本，此时
            // ensureGsap() 会 reject，core-animations 的 runWithGSAP 会走无 GSAP 降级分支
            // （动画幅度降低，功能不受影响），不会导致页面崩溃。
            // 升级 gsap 版本时必须同步重算并替换此处 hash，否则动画会静默降级。
            gsap: {
                externalScripts: [{
                    url: 'https://cdn.jsdelivr.net/npm/gsap@3.12.5/dist/gsap.min.js',
                    integrity: 'sha384-g4NTh/Iv5PPU4xPyhEWqPcwtNXOvdaDI8LLnyYfyNZOjKJeYQyjzQ9X5275eBjpt',
                    crossOrigin: 'anonymous'
                }]
            }
        };
        var xtjModulePromises = Object.create(null);
        var XTJ_MODULE_LOAD_TIMEOUT = 45000;

        function moduleAssetUrl(metaName) {
            var meta = document.querySelector('meta[name="' + metaName + '"]');
            return meta && String(meta.content || '').trim();
        }

        function loadModuleStyle(moduleName, metaName) {
            var url = moduleAssetUrl(metaName);
            if (!url) return Promise.reject(new Error('missing_module_asset:' + metaName));
            return new Promise(function(resolve, reject) {
                var selector = 'link[data-xtj-asset="' + metaName + '"]';
                var existing = document.querySelector(selector);
                if (existing && existing.dataset.xtjLoaded === '1') return resolve(existing);
                if (existing && existing.dataset.xtjFailed === '1') { existing.remove(); existing = null; }
                var node = existing || document.createElement('link');
                var settled = false;
                var timer = null;
                function cleanup() { timer && clearTimeout(timer); timer = null; node.onload = null; node.onerror = null; }
                function fail(code) {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    node.dataset.xtjFailed = '1';
                    if (node.parentNode) node.remove();
                    reject(new Error(code + ':' + moduleName));
                }
                node.onload = function() {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    node.dataset.xtjLoaded = '1';
                    delete node.dataset.xtjFailed;
                    resolve(node);
                };
                node.onerror = function() { fail('module_style_failed'); };
                timer = setTimeout(function() { fail('module_style_timeout'); }, XTJ_MODULE_LOAD_TIMEOUT);
                if (!existing) {
                    node.rel = 'stylesheet';
                    node.href = url;
                    node.dataset.xtjAsset = metaName;
                    node.dataset.xtjModule = moduleName;
                    document.head.appendChild(node);
                }
            });
        }

        function loadModuleScript(moduleName, assetKey, directUrl, sriOpts) {
            var url = directUrl || moduleAssetUrl(assetKey);
            if (!url) return Promise.reject(new Error('missing_module_asset:' + assetKey));
            return new Promise(function(resolve, reject) {
                var selector = 'script[data-xtj-asset="' + assetKey.replace(/"/g, '\\"') + '"]';
                var existing = document.querySelector(selector);
                if (existing && existing.dataset.xtjLoaded === '1') return resolve(existing);
                if (existing && existing.dataset.xtjFailed === '1') { existing.remove(); existing = null; }
                var node = existing || document.createElement('script');
                var settled = false;
                var timer = null;
                function cleanup() { timer && clearTimeout(timer); timer = null; node.onload = null; node.onerror = null; }
                function fail(code) {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    node.dataset.xtjFailed = '1';
                    if (node.parentNode) node.remove();
                    reject(new Error(code + ':' + moduleName));
                }
                node.onload = function() {
                    if (settled) return;
                    settled = true;
                    cleanup();
                    node.dataset.xtjLoaded = '1';
                    delete node.dataset.xtjFailed;
                    resolve(node);
                };
                node.onerror = function() { fail('module_script_failed'); };
                timer = setTimeout(function() { fail('module_script_timeout'); }, XTJ_MODULE_LOAD_TIMEOUT);
                if (!existing) {
                    // ★ 2026-09-13（M-2）：外部脚本可按定义携带 SRI。integrity 不匹配时
                    // 浏览器直接拒绝执行 → 触发 onerror → 该模块加载失败（对 gsap 而言
                    // ensureGsap 会 reject，动画降级但不影响功能）。crossOrigin 是跨源
                    // SRI 校验的前置条件，必须成对设置。
                    if (sriOpts && sriOpts.integrity) {
                        node.integrity = sriOpts.integrity;
                        node.crossOrigin = sriOpts.crossOrigin || 'anonymous';
                    }
                    node.src = url;
                    node.defer = true;
                    node.dataset.xtjAsset = assetKey;
                    node.dataset.xtjModule = moduleName;
                    (document.body || document.head).appendChild(node);
                }
            });
        }

        function loadXtjModule(name) {
            var moduleName = String(name || '');
            var definition = xtjModuleDefinitions[moduleName];
            if (!definition) return Promise.reject(new Error('unknown_module:' + moduleName));
            if (xtjModulePromises[moduleName]) return xtjModulePromises[moduleName];
            var dependencyChain = (definition.dependencies || []).reduce(function(chain, dependency) {
                return chain.then(function() { return loadXtjModule(dependency); });
            }, Promise.resolve());
            xtjModulePromises[moduleName] = dependencyChain.then(function() {
                // 并行加载 CSS 和 JS，避免串行等待
                var cssPromise = (definition.styles || []).length > 0
                    ? Promise.all((definition.styles || []).map(function(metaName) { return loadModuleStyle(moduleName, metaName); }))
                    : Promise.resolve();
                var scripts = (definition.scripts || []).map(function(metaName) { return { key: metaName, url: null }; });
                // ★ 2026-09-13（M-2）：externalScripts 支持两种形态以兼容既有写法：
                //   'https://…'（纯 URL 字符串）或 { url, integrity, crossOrigin }（带 SRI）。
                (definition.externalScripts || []).forEach(function(entry) {
                    var url = (typeof entry === 'string') ? entry : (entry && entry.url);
                    if (!url) return;
                    scripts.push({
                        key: moduleName + '-external-' + url,
                        url: url,
                        integrity: (entry && entry.integrity) || '',
                        crossOrigin: (entry && entry.crossOrigin) || ''
                    });
                });
                var jsPromise = scripts.length > 0
                    ? scripts.reduce(function(chain, item) {
                        return chain.then(function() { return loadModuleScript(moduleName, item.key, item.url, item); });
                    }, Promise.resolve())
                    : Promise.resolve();
                return Promise.all([cssPromise, jsPromise]).then(function() {
                    var valid = true;
                    if (moduleName === 'ai-agent') valid = !!(window.__xtjAiAgent && typeof window.__xtjAiAgent.open === 'function');
                    else if (moduleName === 'photo-preview') valid = !!(typeof window.openPhotoPreview === 'function' && window.openPhotoPreview !== lazyOpenPhotoPreview && window.openPhotoPreview.__xtjHotfixWrapped);
                    if (!valid) throw new Error('module_export_missing:' + moduleName);
                    return { name: moduleName, loadedAt: Date.now() };
                });
            }).catch(function(error) {
                delete xtjModulePromises[moduleName];
                throw error;
            });
            return xtjModulePromises[moduleName];
        }
        window.XTJModuleLoader = {
            load: loadXtjModule,
            diagnose: function(name) {
                var definition = xtjModuleDefinitions[String(name || '')] || {};
                return {
                    name: String(name || ''),
                    scripts: (definition.scripts || []).map(moduleAssetUrl),
                    styles: (definition.styles || []).map(moduleAssetUrl),
                    state: xtjModulePromises[String(name || '')] ? 'loading-or-ready' : 'idle'
                };
            }
        };

        function ensureGsap() {
            if (window.gsap) return Promise.resolve(window.gsap);
            return loadXtjModule('gsap').then(function() { return window.gsap || null; });
        }
        window.ensureGsap = ensureGsap;
        window.__xtjEnsureGsap = ensureGsap;

        function ensurePhotoWallLoaded() {
            return loadXtjModule('photo-wall');
        }

        function ensurePhotoWallPreviewLoaded() {
            return loadXtjModule('photo-preview');
        }

        function ensurePhotoWallUploadLoaded() {
            return loadXtjModule('photo-upload');
        }

        function ensureAiAgentLoaded() {
            return loadXtjModule('ai-agent');
        }
        window.__xtjEnsureAiAgentLoaded = ensureAiAgentLoaded;

        function bindTopAiToolsLauncher() {
            var nav = document.getElementById('aiToolsNav');
            var trigger = document.getElementById('aiToolsBtn');
            var menu = document.getElementById('aiToolsMenu');
            if (!nav || !trigger || !menu || nav.__xtjAiToolsBound) return;
            nav.__xtjAiToolsBound = true;

            // 去掉遗留的 Win 空弹原生 select
            var legacySelect = document.getElementById('aiToolsNativeSelect');
            if (legacySelect && legacySelect.parentNode) {
                try { legacySelect.parentNode.removeChild(legacySelect); } catch (eRem) {}
            }

            trigger.removeAttribute('aria-hidden');
            trigger.removeAttribute('tabindex');
            trigger.setAttribute('aria-haspopup', 'menu');
            trigger.setAttribute('aria-expanded', 'false');
            trigger.setAttribute('aria-controls', 'aiToolsMenu');

            var open = false;

            var menuToken = 0;
            function setOpen(next) {
                var was = open;
                open = !!next;
                var token = ++menuToken, morph = window.xtjMorph;
                menu.setAttribute('aria-hidden', open ? 'false' : 'true');
                trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
                nav.classList.toggle('is-open', open);
                // 菜单从按钮长出来、收回按钮里（共用 xtjMorph）。
                var from = morph && morph.motionOk() ? morph.rectOfElement(trigger) : null;
                if (open) {
                    if (morph) morph.abort(menu);
                    menu.hidden = false;
                    if (from && !was) morph.open(menu, { rect: from });
                } else if (!menu.hidden && from) {
                    var handle = morph.close(menu, { rect: from, hide: function() { if (menuToken === token) menu.hidden = true; } });
                    if (!handle) menu.hidden = true;
                } else menu.hidden = true;
            }

            function runTool(tool) {
                setOpen(false);
                return ensureAiAgentLoaded().then(function() {
                    if (tool === 'research' && window.__xtjAiAgent && typeof window.__xtjAiAgent.openDeepThink === 'function') return window.__xtjAiAgent.openDeepThink();
                    if (tool === 'search' && window.__xtjAiAgent && typeof window.__xtjAiAgent.openSiteSearch === 'function') return window.__xtjAiAgent.openSiteSearch();
                    if (tool === 'chat' && window.__xtjAiAgent && typeof window.__xtjAiAgent.open === 'function') return window.__xtjAiAgent.open();
                    if (typeof window.__xtjOpenAiChat === 'function') return window.__xtjOpenAiChat();
                }).catch(function(error) {
                    console.error('[XTJ] top AI tools load failed:', error);
                    if (typeof window.showToast === 'function') window.showToast('AI 工具加载失败，请重试');
                });
            }

            nav.addEventListener('pointerenter', function() {
                ensureAiAgentLoaded().catch(function() {});
            }, { passive: true });
            nav.addEventListener('focusin', function() {
                ensureAiAgentLoaded().catch(function() {});
            });

            trigger.addEventListener('click', function(event) {
                event.preventDefault();
                event.stopPropagation();
                ensureAiAgentLoaded().catch(function() {});
                setOpen(!open);
            });

            menu.addEventListener('click', function(event) {
                event.stopPropagation();
                var btn = event.target && event.target.closest ? event.target.closest('[data-ai-tool]') : null;
                if (!btn) return;
                var tool = btn.getAttribute('data-ai-tool');
                if (!tool) return;
                runTool(tool);
            });

            document.addEventListener('click', function(event) {
                if (!open) return;
                if (nav.contains(event.target)) return;
                setOpen(false);
            });
            document.addEventListener('keydown', function(event) {
                if (event.key === 'Escape' && open) setOpen(false);
            });
        }
        bindTopAiToolsLauncher();
        scheduleAiPreload();

        function ensureCoreAnimationsLoaded() {
            return loadXtjModule('enhancements');
        }
        window.__xtjEnsureCoreAnimationsLoaded = ensureCoreAnimationsLoaded;

        function loadEnhancementsAfterInteraction() {
            document.removeEventListener('pointerdown', loadEnhancementsAfterInteraction, true);
            document.removeEventListener('keydown', loadEnhancementsAfterInteraction, true);
            ensureCoreAnimationsLoaded().catch(function(error) {
                console.error('[XTJ] enhancement module load failed:', error);
            });
        }
        document.addEventListener('pointerdown', loadEnhancementsAfterInteraction, true);
        document.addEventListener('keydown', loadEnhancementsAfterInteraction, true);

        function lazyAiChatLauncher() {
            var _aiChatOpenInProgress = false;
            var _aiChatOpenPromise = null;
            var _aiChatLastError = null;
            var _aiChatOpenGeneration = 0;

            // A Code navigation must be able to invalidate a lazy AI load.
            // Without this, an old ensureAiAgentLoaded()/ensureUserToken()
            // continuation can re-open panelAiChat over Code after the user
            // has already left it.
            window.__xtjCancelPendingAiChatOpen = function() {
                _aiChatOpenGeneration += 1;
                _aiChatOpenInProgress = false;
                _aiChatOpenPromise = null;
                try { window.__xtjPendingAiChatOpen = false; } catch (_) {}
            };

            // ★ 修复（P1「小猫 AI 卡住打不开，然后哪里都点不了」）：
            //   骨架屏此前没有任何退出入口 —— 一旦模块脚本被前面的图片请求挤住
            //   （实测 45 秒都发不出去），整页被 #panelAiChat 盖住且无法返回，
            //   只能刷新。这里提供最小收尾：作废本次打开、收起面板、归还滚动、
            //   回到帖子页；无需 ai-agent 已加载。
            window.__xtjAbortAiChatOpen = function(opts) {
                var silent = !!(opts && opts.silent);
                var panel = document.getElementById('panelAiChat');
                var hasPendingSkeleton = !!(panel && panel.getAttribute('aria-busy') === 'true');
                var hasVisibleFallbackPanel = !!(panel && !window.__xtjAiChatActive && (panel.classList.contains('active') || !panel.classList.contains('hidden')) && !panel.querySelector('#aiChatRoot'));
                if (silent && !_aiChatOpenInProgress && !window.__xtjPendingAiChatOpen && !hasPendingSkeleton && !hasVisibleFallbackPanel) return;
                try { window.__xtjCancelPendingAiChatOpen(); } catch (eCancel) {}
                if (panel && (!silent || hasPendingSkeleton || hasVisibleFallbackPanel || !window.__xtjAiChatActive)) {
                    panel.classList.remove('active', 'is-entering', 'is-leaving');
                    panel.classList.add('hidden');
                    panel.setAttribute('aria-hidden', 'true');
                    panel.removeAttribute('aria-busy');
                    panel.style.display = '';
                    if (!silent || hasPendingSkeleton || hasVisibleFallbackPanel) panel.innerHTML = '';
                }
                if (!window.__xtjAiChatActive) {
                    try { document.body.classList.remove('xtj-ai-page-open'); } catch (_) {}
                }
                try {
                    if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock();
                    else document.body.style.overflow = '';
                } catch (eOverflow) {}
                if (!silent) {
                    try {
                        var postsTab = document.querySelector('[data-desktop-tab="posts"]');
                        if (postsTab) postsTab.click();
                    } catch (eTab) {}
                }
            };

            window.__xtjOpenAiChat = function() {
                if (_aiChatOpenInProgress) return;
                _aiChatOpenInProgress = true;
                _aiChatLastError = null;
                var openGeneration = ++_aiChatOpenGeneration;

                // 立即进入 AI 页面骨架（300ms 内）
                var aiChatPanel = document.getElementById('panelAiChat');
                if (aiChatPanel) {
                    // iOS 固定 .app-container 会建立独立层叠上下文：骨架阶段就必须把
                    // #panelAiChat 移入 .app-container，确保底部 Dock（z-index:100/70）
                    // 始终叠在 #panelAiChat（z-index:60）上方，不会消失或被遮盖。
                    var appContainer = document.querySelector('.app-container');
                    if (appContainer && aiChatPanel.parentNode !== appContainer) {
                        appContainer.appendChild(aiChatPanel);
                    }
                    // 清理旧状态
                    if (aiChatPanel.classList.contains('is-entering')) aiChatPanel.classList.remove('is-entering');
                    if (aiChatPanel.classList.contains('is-leaving')) aiChatPanel.classList.remove('is-leaving');
                    aiChatPanel.classList.remove('hidden');
                    aiChatPanel.style.display = '';
                    aiChatPanel.innerHTML = getAiChatSkeleton();
                    aiChatPanel.classList.add('active');
                    aiChatPanel.setAttribute('aria-hidden', 'false');
                    aiChatPanel.setAttribute('aria-busy', 'true');
                    try { document.body.classList.add('xtj-ai-page-open'); } catch (_) {}
                }

                // 显示 loading 在 AI 页面内部
                var loadingEl = aiChatPanel ? aiChatPanel.querySelector('.ai-chat-loading') : null;
                if (loadingEl) loadingEl.textContent = '正在加载 AI 模块...';

                // ★ 慢加载提示：模块脚本可能被首屏图片请求挤在队列里（实测可达数十秒）。
                //   至少让用户知道还在走、并且有返回入口，而不是看起来死机。
                var slowTimer = setTimeout(function() {
                    if (openGeneration !== _aiChatOpenGeneration) return;
                    if (loadingEl && loadingEl.style.display !== 'none') {
                        loadingEl.textContent = '网络较慢，仍在加载 AI 模块…可点左上角返回';
                    }
                }, 8000);

                // 初始化分阶段错误状态
                var errorState = { resource: false, auth: false, config: false, sessions: false, history: false };

                _aiChatOpenPromise = ensureAiAgentLoaded().then(function() {
                    if (openGeneration !== _aiChatOpenGeneration) return;
                    var proceedToOpen = function() {
                        if (typeof window.__xtjOpenAiChat === 'function' && window.__xtjOpenAiChat !== lazyAiChatLauncher._realOpen) {
                            if (openGeneration !== _aiChatOpenGeneration) return;
                            var fromDock = (typeof currentDockTab !== 'undefined' && currentDockTab === 'ai-chat');
                            if (fromDock && typeof window.__xtjOpenAiChatFromDock === 'function') {
                                window.__xtjOpenAiChatFromDock();
                            } else {
                                window.__xtjOpenAiChat();
                            }
                            if (window.XTJPerf) window.XTJPerf.mark('ai-first-open');
                            return;
                        }
                        errorState.config = true;
                        throw new Error('ai_module_not_ready');
                    };
                    // 立刻进入真实 AI 页面（openAiChat 会先同步渲染界面与本地缓存历史，再异步鉴权刷新），
                    // 不再卡在「正在恢复登录状态...」等整轮 refresh 往返。
                    if (currentUser && !(typeof getUserToken === 'function' && getUserToken())) {
                        try { ensureUserToken().catch(function() {}); } catch (_) {}
                    }
                    return proceedToOpen();
                }).catch(function(err) {
                    if (openGeneration !== _aiChatOpenGeneration) return;
                    _aiChatLastError = err;
                    _aiChatOpenInProgress = false;
                    if (aiChatPanel) {
                        aiChatPanel.removeAttribute('aria-busy');
                        renderAiChatErrorState(aiChatPanel, errorState, err);
                    }
                    console.error('[XTJ] ai-agent lazy load failed:', err);
                }).finally(function() {
                    clearTimeout(slowTimer);
                    if (openGeneration === _aiChatOpenGeneration) {
                        _aiChatOpenInProgress = false;
                        if (loadingEl) loadingEl.textContent = '';
                    }
                });
            };
            lazyAiChatLauncher._realOpen = window.__xtjOpenAiChat;
        }
        lazyAiChatLauncher();

        function getAiChatSkeleton() {
            // The page shape appears at once (title bar, message area, input bar) while the AI module
            // loads in the background; the module replaces this markup when it is ready.
            // 颜色完全跟随 #panelAiChat 浅/深色主题（不再写死浅色 background），移动端底部预留 Dock 空间。
            return '<div class="ai-chat-container ai-chat-shell ai-chat-skeleton">'
                + '<div class="ai-chat-skeleton-head">'
                + '<button type="button" class="ai-chat-skeleton-back" onclick="window.__xtjAbortAiChatOpen&&window.__xtjAbortAiChatOpen()" aria-label="返回帖子">‹</button>'
                + '<div class="ai-chat-skeleton-title">小猫AI</div></div>'
                + '<div class="ai-chat-skeleton-body">'
                + '<div class="ai-chat-skeleton-hero">有什么想聊的？</div>'
                + '<div class="ai-chat-loading"></div>'
                + '<div class="ai-chat-error" style="display:none;max-width:360px;text-align:center;"></div></div>'
                + '<div class="ai-chat-skeleton-foot"><div aria-hidden="true" class="ai-chat-skeleton-input">问点什么…</div></div>'
                + '</div>';
        }

        function renderAiChatErrorState(panel, errorState, err) {
            var errorEl = panel.querySelector('.ai-chat-error');
            var loadingEl = panel.querySelector('.ai-chat-loading');
            if (loadingEl) loadingEl.style.display = 'none';
            if (!errorEl) return;
            errorEl.style.display = '';

            var msgs = [];
            var errMsg = err && err.message || '';

            if (errorState.resource) {
                msgs.push('<div class="ai-chat-error-item" style="margin-bottom:14px;padding:12px;background:var(--bg-error, #fff0f0);border-radius:8px;">'
                    + '<strong>AI 资源加载失败</strong><br><small style="color:var(--text-secondary);">请检查网络连接后重试</small><br>'
                    + '<button onclick="window.__xtjOpenAiChat()" style="margin-top:8px;padding:6px 16px;background:var(--accent);color:#fff;border:none;border-radius:4px;cursor:pointer;">重试加载</button>'
                    + '</div>');
            }
            if (errorState.auth) {
                msgs.push('<div class="ai-chat-error-item" style="margin-bottom:14px;padding:12px;background:var(--bg-error, #fff0f0);border-radius:8px;">'
                    + '<strong>登录已过期</strong><br><small style="color:var(--text-secondary);">请重新登录后继续使用 AI</small><br>'
                    + '<button onclick="window.openAuthModal(\'login\')" style="margin-top:8px;padding:6px 16px;background:var(--accent);color:#fff;border:none;border-radius:4px;cursor:pointer;">重新登录</button>'
                    + '</div>');
            }
            if (errorState.config) {
                msgs.push('<div class="ai-chat-error-item" style="margin-bottom:14px;padding:12px;background:var(--bg-error, #fff0f0);border-radius:8px;">'
                    + '<strong>AI 配置加载失败</strong><br><small style="color:var(--text-secondary);">服务器暂不可用</small><br>'
                    + '<button onclick="window.__xtjOpenAiChat()" style="margin-top:8px;padding:6px 16px;background:var(--accent);color:#fff;border:none;border-radius:4px;cursor:pointer;">重试</button>'
                    + '</div>');
            }
            if (msgs.length === 0) {
                msgs.push('<div class="ai-chat-error-item" style="padding:12px;background:var(--bg-error, #fff0f0);border-radius:8px;">'
                    + '<strong>加载失败</strong><br><small style="color:var(--text-secondary);">' + escapeHtml(errMsg || '未知错误') + '</small><br>'
                    + '<button onclick="window.__xtjOpenAiChat()" style="margin-top:8px;padding:6px 16px;background:var(--accent);color:#fff;border:none;border-radius:4px;cursor:pointer;">重试</button>'
                    + '</div>');
            }
            errorEl.innerHTML = msgs.join('');
        }

        // 空闲时预加载 AI 模块 + 提前静默预拉取配置/最近聊天记录/会话列表，点击小猫 AI 时直接秒开
        var _aiPreloadScheduled = false;
        function isSlowOrSaveDataNetwork() {
            try {
                var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
                if (conn && (conn.saveData === true || /^(slow-)?2g$|^3g$/i.test(String(conn.effectiveType || '')))) return true;
            } catch (_) {}
            return false;
        }
        function prefetchAiDataOnBoot() {
            if (isSlowOrSaveDataNetwork()) return;
            try {
                var user = currentUser || window.currentUser || '';
                if (!user || typeof user !== 'string') return;
                var token = typeof getUserToken === 'function' ? getUserToken() : '';
                if (!token) return;
                var epoch = typeof window.__xtjGetAuthEpoch === 'function' ? window.__xtjGetAuthEpoch() : 0;
                var prev = window.__xtjAiBootPrefetch;
                if (prev && prev.user === user && prev.epoch === epoch && (Date.now() - prev.createdAt) < 40000) return;
                var rawApiBase = (window.XTJ_CONFIG && (window.XTJ_CONFIG.API_BASE || window.XTJ_CONFIG.apiBase)) || '';
                var apiOrigin = rawApiBase ? String(rawApiBase).replace(/\/$/, '') : '';
                var aiBase = apiOrigin + '/api/agent';
                var savedCid = '';
                try {
                    var rawCid = localStorage.getItem('xtj_ai_last_conversation_id:' + encodeURIComponent(user)) || '';
                    if (/^[A-Z0-9\-]{6,}$/i.test(rawCid)) savedCid = rawCid;
                } catch (_) {}
                var reqHeaders = { 'Accept': 'application/json', 'Authorization': 'Bearer ' + token };
                var fetchFn = window.fetch;
                if (typeof fetchFn !== 'function') return;
                var makeJsonGet = function(path, validate) {
                    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
                    var timer = ctrl ? setTimeout(function() { try { ctrl.abort(); } catch (_) {} }, 7000) : null;
                    var fetchOpts = { method: 'GET', credentials: 'include', headers: reqHeaders };
                    if (ctrl) fetchOpts.signal = ctrl.signal;
                    return fetchFn(aiBase + path, fetchOpts).then(function(res) {
                        if (timer) { clearTimeout(timer); timer = null; }
                        if (!res || !res.ok) return null;
                        return res.json().then(function(data) {
                            if (!validate(data)) return null;
                            return { ok: true, status: res.status, data: data };
                        }).catch(function() { return null; });
                    }).catch(function() {
                        if (timer) { clearTimeout(timer); timer = null; }
                        return null;
                    });
                };
                var pf = {
                    user: user,
                    epoch: epoch,
                    convId: savedCid,
                    fetchRef: fetchFn,
                    createdAt: Date.now(),
                    configData: null,
                    historyData: null,
                    conversationsData: null,
                    configConsumed: false,
                    historyConsumed: false,
                    conversationsConsumed: false,
                    config: null,
                    history: null,
                    conversations: null
                };
                var histQs = '?limit=10&mode=normal' + (savedCid ? '&conversation_id=' + encodeURIComponent(savedCid) : '');
                pf.config = makeJsonGet('/config', function(d) { return !!(d && d.ok && d.config && typeof d.config === 'object'); }).then(function(r) {
                    if (r && window.__xtjAiBootPrefetch === pf) pf.configData = r.data.config;
                    return r;
                });
                pf.history = makeJsonGet('/chat/history' + histQs, function(d) { return !!(d && d.ok && Array.isArray(d.messages)); }).then(function(r) {
                    if (r && window.__xtjAiBootPrefetch === pf) pf.historyData = r.data;
                    return r;
                });
                pf.conversations = makeJsonGet('/chat/conversations?limit=20&mode=normal', function(d) { return !!(d && d.ok && Array.isArray(d.conversations)); }).then(function(r) {
                    if (r && window.__xtjAiBootPrefetch === pf) pf.conversationsData = r.data;
                    return r;
                });
                window.__xtjAiBootPrefetch = pf;
            } catch (_) {}
        }
        window.__xtjPrefetchAiDataOnBoot = prefetchAiDataOnBoot;
        // 关键：首屏 350ms 触发时 access token 通常仍在 refresh，auth-ready 到达后立刻补一次预拉取，
        // 这样点开小猫 AI 时 config/history/conversations 已在内存中就绪。
        window.addEventListener('auth-ready', function() {
            prefetchAiDataOnBoot();
        });
        function scheduleAiPreload() {
            if (_aiPreloadScheduled) return;
            _aiPreloadScheduled = true;
            var preloadFn = function() {
                try {
                    prefetchAiDataOnBoot();
                    ensureAiAgentLoaded().then(function() {
                        console.log('[XTJ] AI module preloaded');
                    }).catch(function(err) {
                        console.warn('[XTJ] AI module preload failed:', err && err.message);
                    });
                } catch(e) {}
            };
            var startEarly = function() {
                if (isSlowOrSaveDataNetwork()) return;
                // 先在首屏挂载后 ~350ms 静默发起轻量的 AI 数据预拉取（不阻塞帖子渲染）
                setTimeout(prefetchAiDataOnBoot, 350);
                // 随后在 900ms–1800ms 空闲窗口提前拉下 ai-agent 模块（旧版在 Safari 上要等 window.load + 8000ms）
                if (typeof requestIdleCallback === 'function') {
                    requestIdleCallback(preloadFn, { timeout: 1800 });
                } else {
                    setTimeout(preloadFn, 900);
                }
            };
            if (document.readyState === 'interactive' || document.readyState === 'complete') startEarly();
            else document.addEventListener('DOMContentLoaded', startEarly, { once: true });
        }
        // 在消息页面加载后触发预加载
        window.__xtjScheduleAiPreload = scheduleAiPreload;
        // The AI module used to be fetched only on the first tap, so the first open showed an empty
        // shell for seconds. Warm it once the page is idle (skipped on data saver / 2G-3G, see above),
        // and again the moment a finger lands on any AI entry, before the click is even delivered.
        scheduleAiPreload();
        ['pointerdown', 'touchstart'].forEach(function(type) {
            document.addEventListener(type, function(event) {
                var target = event.target && event.target.closest ? event.target.closest('[data-tab="ai-chat"],[data-desktop-action="ai-chat"],.desktop-ai-prompt') : null;
                if (target) ensureAiAgentLoaded().catch(function() {});
                var mediaTarget = event.target && event.target.closest ? event.target.closest('.post-media-cell, .pw-photo-item, .chat-img-thumb') : null;
                if (mediaTarget) ensurePhotoWallPreviewLoaded().catch(function() {});
            }, { passive: true, capture: true });
        });

        function lazyPhotoUploadLauncher() {
            ensurePhotoWallUploadLoaded().then(function() {
                // A file picker must be opened in the original user gesture.
                // Async module loading loses that gesture in Safari/iOS, so
                // never replay the click after the promise resolves.
                if (typeof window.showToast === 'function') window.showToast('上传模块已就绪，请再次点击上传');
            }).catch(function(err) {
                if (typeof window.showToast === 'function') window.showToast('上传模块加载失败，请稍后重试');
                console.error('[XTJ] photo upload lazy load failed:', err);
            });
        }
        function lazyPhotoWallSubmitLauncher() {
            ensurePhotoWallUploadLoaded().then(function() {
                if (typeof window.showToast === 'function') window.showToast('上传模块已就绪，请再次点击上传');
            }).catch(function(err) {
                if (typeof window.showToast === 'function') window.showToast('上传模块加载失败，请稍后重试');
                console.error('[XTJ] photo upload submit lazy load failed:', err);
            });
        }
        window.xtjUploadBtn = lazyPhotoUploadLauncher;
        window.triggerPhotoUpload = lazyPhotoUploadLauncher;
        window.triggerPhotoWallUpload = lazyPhotoWallSubmitLauncher;
        // 首屏完全加载后再按需闲时预热照片预览与上传模块，不与首屏 Feed/图片抢带宽；
        // 省流模式或 2G/3G 跳过闲时预取，用户实际点击时再按需加载。
        var startPhotoModulesWhenIdle = function() {
            try {
                var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
                if (conn && (conn.saveData === true || /^(slow-)?2g$|^3g$/i.test(String(conn.effectiveType || '')))) return;
            } catch (eConn) {}
            var warmPreview = function() {
                ensurePhotoWallPreviewLoaded().catch(function(err) {
                    console.warn('[XTJ] photo preview module preload failed:', err && err.message);
                });
            };
            var warmUpload = function() {
                ensurePhotoWallUploadLoaded().catch(function(err) {
                    console.warn('[XTJ] photo upload module preload failed:', err && err.message);
                });
            };
            if (typeof requestIdleCallback === 'function') {
                requestIdleCallback(warmPreview, { timeout: 4500 });
                requestIdleCallback(warmUpload, { timeout: 9000 });
            } else {
                setTimeout(warmPreview, 2500);
                setTimeout(warmUpload, 6000);
            }
        };
        if (document.readyState === 'complete') startPhotoModulesWhenIdle();
        else window.addEventListener('load', startPhotoModulesWhenIdle, { once: true });

        function lazyOpenPhotoPreview() {
            var args = Array.prototype.slice.call(arguments);
            return ensurePhotoWallPreviewLoaded().then(function() {
                if (typeof window.openPhotoPreview === 'function' && window.openPhotoPreview !== lazyOpenPhotoPreview) {
                    return window.openPhotoPreview.apply(window, args);
                }
            }).catch(function(err) {
                console.error('[XTJ] photo preview lazy load failed:', err);
            });
        }
        if (typeof window.openPhotoPreview !== 'function') {
            window.openPhotoPreview = lazyOpenPhotoPreview;
        }

        function parsePostContent(post) {
            var raw = post && typeof post.content === "string" ? post.content : "";
            if (!raw) return { text: "", meta: {}, hasEnvelope: false };
            try {
                var parsed = JSON.parse(raw);
                if (parsed && typeof parsed === "object" && parsed.__type === POST_METADATA_MARKER) {
                    return {
                        text: typeof parsed.text === "string" ? parsed.text : "",
                        meta: parsed.meta && typeof parsed.meta === "object" ? parsed.meta : {},
                        hasEnvelope: true
                    };
                }
            } catch (e) {}
            return { text: raw, meta: {}, hasEnvelope: false };
        }
        window.parsePostContent = parsePostContent;

        function buildPostContentPayload(text, meta) {
            return JSON.stringify({
                __type: POST_METADATA_MARKER,
                text: text || "",
                meta: Object.assign({}, POST_META_DEFAULTS, meta || {})
            });
        }

        function normalizePost(post) {
            var parsed = parsePostContent(post || {});
            var priorMeta = (!parsed.hasEnvelope && post && post._contentMeta && typeof post._contentMeta === "object") ? post._contentMeta : {};
            var meta = Object.assign({}, POST_META_DEFAULTS, priorMeta, parsed.meta || {});
            var realVisibility = post && typeof post.visibility === "string" && post.visibility ? post.visibility : "";
            var effectiveVisibility = realVisibility || meta.visibility || "public";
            var rawModeSource = parsed.hasEnvelope
                ? (typeof meta.visibility_mode === "string" ? meta.visibility_mode : "")
                : (typeof (post && post.visibility_mode) === "string" && post.visibility_mode ? post.visibility_mode : (typeof meta.visibility_mode === "string" ? meta.visibility_mode : ""));
            var rawMode = rawModeSource.trim().toLowerCase();
            var visibilityMode = effectiveVisibility === "private"
                ? "private"
                : (effectiveVisibility === "unlisted"
                    ? ((rawMode === "allow_list" || rawMode === "deny_list" || rawMode === "restricted") ? rawMode : "private")
                    : "public");
            var rawUsersSource = parsed.hasEnvelope
                ? meta.visibility_users
                : (Array.isArray(post && post.visibility_users) ? post.visibility_users : meta.visibility_users);
            var visibilityUsers = (visibilityMode === "allow_list" || visibilityMode === "deny_list") && Array.isArray(rawUsersSource)
                ? rawUsersSource.map(function(u) { return String(u || "").trim(); }).filter(Boolean)
                : [];
            var hasRealPinned = !!(post && (post.is_pinned === true || post.is_pinned === false));
            var hasRealPinnedAt = !!(post && post.pinned_at);
            var hasRealUpdatedAt = !!(post && post.updated_at);
            var metaLocationName = meta.location_name || "";
            var metaLocationProvince = meta.location_province || "";
            var metaLocationCity = meta.location_city || "";
            var metaLocationDistrict = meta.location_district || "";
            var metaLocationLevel = meta.location_level || "";
            return Object.assign({}, post, {
                content: parsed.text || "",
                visibility: effectiveVisibility,
                visibility_mode: visibilityMode,
                visibility_users: visibilityUsers,
                is_pinned: hasRealPinned ? !!post.is_pinned : !!meta.is_pinned,
                pinned_at: hasRealPinnedAt ? post.pinned_at : (meta.pinned_at || null),
                updated_at: hasRealUpdatedAt ? post.updated_at : (meta.updated_at || null),
                location_name: post && post.location_name ? post.location_name : metaLocationName,
                location_province: post && post.location_province ? post.location_province : metaLocationProvince,
                location_city: post && post.location_city ? post.location_city : metaLocationCity,
                location_district: post && post.location_district ? post.location_district : metaLocationDistrict,
                location_level: post && post.location_level ? post.location_level : metaLocationLevel,
                // 视频封面：后端能从帖子内容里解析出来就优先用它，解析不到再退回内容元数据。
                // 封面单独存放而不是当附件，是因为带附件的帖子会被写成图片帖，视频会丢。
                poster_url: (post && post.poster_url) || meta.poster_url || "",
                media_items: window.XtjPostMedia ? window.XtjPostMedia.getPostMediaItems(Object.assign({}, post, { _contentMeta: meta })) : (post && post.media_items),
                _contentMeta: meta
            });
        }
        window.normalizePost = normalizePost;

        function getPostDisplayContent(post) {
            return normalizePost(post).content || "";
        }
        window.getPostDisplayContent = getPostDisplayContent;

        function canViewPost(post) {
            var p = normalizePost(post);
            var viewer = String(window.currentUser || "").trim();
            if (p.visibility === "private") {
                return !!viewer && p.user_name === viewer;
            }
            if (p.visibility === "unlisted") {
                if (!viewer) return false;
                if (p.user_name === viewer) return true;
                if (p.visibility_mode === "allow_list") return p.visibility_users.indexOf(viewer) >= 0;
                if (p.visibility_mode === "deny_list") return p.visibility_users.indexOf(viewer) < 0;
                if (p.visibility_mode === "restricted") return true;
                return false;
            }
            return true;
        }
        window.canViewPost = canViewPost;

        function canEditPost(post) {
            var p = normalizePost(post);
            return !!currentUser && (p.user_name === currentUser || isAdmin());
        }
        window.canEditPost = canEditPost;

        function canPinPost(post) {
            if (!currentUser) return false;
            var p = normalizePost(post);
            return isAdmin() || (!!p && p.user_name === currentUser);
        }
        window.canPinPost = canPinPost;

        // Authors may pin their own post; the server enforces one pinned post per author.
        async function canPinThisPost(post) {
            if (isAdmin()) return true;
            var p = normalizePost(post);
            if (!p || p.user_name !== currentUser) return false;
            try {
                if (!sb) return false;
                var { data: pinnedPosts } = await sb.from('posts')
                    .select('id')
                    .eq('user_name', currentUser)
                    .eq('is_pinned', true);
                return !pinnedPosts || pinnedPosts.length < 1;
            } catch(e) { return false; }
        }

        function canDeletePost(post) {
            var p = normalizePost(post);
            if (!currentUser) return false;
            if (isAdmin()) return true;
            if (p.user_name && p.user_name === currentUser) return true;
            return false;
        }
        window.canDeletePost = canDeletePost;
        window.isAdmin = isAdmin;

        function normalizePosts(posts) {
            return (posts || []).map(normalizePost);
        }

        function sortPosts(posts) {
            return posts.slice().sort(function(a, b) {
                var pa = normalizePost(a);
                var pb = normalizePost(b);
                if (!!pa.is_pinned !== !!pb.is_pinned) return pa.is_pinned ? -1 : 1;
                if (pa.is_pinned && pb.is_pinned) return new Date(pb.pinned_at || pb.created_at || 0) - new Date(pa.pinned_at || pa.created_at || 0);
                return new Date(pb.created_at || 0) - new Date(pa.created_at || 0);
            });
        }
        window.sortPosts = sortPosts;

        function toLocalDateKey(dateLike) {
            if (!dateLike) return "";
            var d = new Date(dateLike);
            if (isNaN(d.getTime())) return "";
            var y = d.getFullYear();
            var m = String(d.getMonth() + 1).padStart(2, "0");
            var day = String(d.getDate()).padStart(2, "0");
            return y + "-" + m + "-" + day;
        }

        function isPostInDateRange(post, startDate, endDate) {
            var key = toLocalDateKey(post && post.created_at);
            if (!key) return false;
            if (startDate && key < startDate) return false;
            if (endDate && key > endDate) return false;
            return true;
        }
        window.isPostInDateRange = isPostInDateRange;

        function getPostSearchState() {
            return Object.assign({}, postSearchState);
        }
        window.getPostSearchState = getPostSearchState;

        function getFilteredPosts(posts, comments) {
            var state = getPostSearchState();
            var keyword = (state.keyword || "").trim().toLowerCase();
            var userFilter = (state.user || "").trim().toLowerCase();
            var visibilityFilter = state.visibility || "all";
            var onlyMine = !!state.onlyMine;
            var matchedCommentPostIds = new Set();

            (comments || []).forEach(function(c) {
                if (!c) return;
                var commentContent = String(c.content || "").toLowerCase();
                var commentUser = String(c.user_name || "").toLowerCase();
                if (keyword && (commentContent.indexOf(keyword) >= 0 || commentUser.indexOf(keyword) >= 0)) {
                    matchedCommentPostIds.add(String(c.post_id));
                }
            });

            return sortPosts(normalizePosts(posts).filter(function(post) {
                if (!post) return false;
                if (typeof isSystemPost === 'function' && isSystemPost(post)) return false;
                if (!post.user_name) return false;
                if (!canViewPost(post)) return false;
                if (onlyMine && (!currentUser || post.user_name !== currentUser)) return false;
                if (visibilityFilter !== "all" && post.visibility !== visibilityFilter) return false;
                if (userFilter && String(post.user_name || "").toLowerCase() !== userFilter) return false;
                if ((state.startDate || state.endDate) && !isPostInDateRange(post, state.startDate, state.endDate)) return false;
                if (!keyword) return true;
                if (post.__searchKeyword === keyword) return true;
                var postContent = String(post.content || "").toLowerCase();
                var postUser = String(post.user_name || "").toLowerCase();
                var dateText = toLocalDateKey(post.created_at);
                return postContent.indexOf(keyword) >= 0 ||
                    postUser.indexOf(keyword) >= 0 ||
                    dateText.indexOf(keyword) >= 0 ||
                    matchedCommentPostIds.has(String(post.id));
            }));
        }
        window.getFilteredPosts = getFilteredPosts;

        function renderFilterSummary(count) {
            var el = document.getElementById("postFilterSummary");
            if (!el) return;
            var state = getPostSearchState();
            var activeCount = 0;
            if (state.keyword) activeCount++;
            if (state.user) activeCount++;
            if (state.startDate || state.endDate) activeCount++;
            if (state.onlyMine) activeCount++;
            if (state.visibility && state.visibility !== "all") activeCount++;
            var badge = document.getElementById("filterActiveBadge");
            if (badge) {
                badge.textContent = activeCount;
                badge.style.display = activeCount > 0 ? "inline-flex" : "none";
            }
            var clearBtn = document.getElementById("filterClearBtn");
            if (clearBtn) clearBtn.style.display = activeCount > 0 ? "" : "none";
            var hasFilters = activeCount > 0;
            if (!hasFilters) {
                el.textContent = "";
            } else if (!count) {
                el.textContent = "没有找到相关帖子";
            } else {
                el.textContent = "找到 " + count + " 条结果";
            }
        }
        window.renderFilterSummary = renderFilterSummary;

        // ========== 应用状态（向后兼容） ==========
        window.appState = {
            get currentUser() { return window.currentUser; },
            set currentUser(v) { window.currentUser = v; },
            get photoWallData() { return window.photoWallData; },
            set photoWallData(v) { window.photoWallData = v; },
            get deviceId() { return window.deviceId; }
        };
        function safeText(str) {
            return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
        }
        window.safeText = safeText;

        function showToast(message, type) {
            const container = document.getElementById('toastContainer');
            if (!container) { console.warn("showToast: toastContainer not found"); return; }
            var msgStr = message == null ? '' : String(message);
            if (typeof window.__xtjUiTextRepair === 'function') {
                try { var _repaired = window.__xtjUiTextRepair(msgStr); if (_repaired != null) msgStr = _repaired; } catch (e) {}
            }
            // 防重复堆叠：已有相同文本且处于可见状态时直接忽略
            var existingToasts = container.querySelectorAll('.toast');
            for (var ti = 0; ti < existingToasts.length; ti++) {
                if (existingToasts[ti].textContent === msgStr && !existingToasts[ti].classList.contains('is-fading')) return;
            }
            const toast = document.createElement('div');
            toast.className = 'toast' + (type === 'error' ? ' toast-error' : '');
            toast.textContent = msgStr;
            container.appendChild(toast);
            setTimeout(() => {
                toast.classList.add('is-fading');
                toast.style.animation = 'toastFade 0.16s ease-out forwards';
                setTimeout(() => toast.remove(), 160);
            }, type === 'error' ? 4000 : 2500);
        }
        window.showToast = showToast;

        function showConfirm(title, message, confirmText, callback) {
            var overlay = document.getElementById('ppConfirmOverlay');
            if (!overlay) return;
            document.getElementById('ppConfirmTitle').textContent = title || '确认操作';
            document.getElementById('ppConfirmMsg').textContent = message || '确定要执行此操作吗？';
            document.getElementById('ppConfirmOkBtn').textContent = confirmText || '确认';
            window._confirmCallback = callback;
            if (overlay._closeTimer) {
                clearTimeout(overlay._closeTimer);
                overlay._closeTimer = null;
                var pendingCb = overlay._pendingConfirmCb;
                overlay._pendingConfirmCb = null;
                if (typeof pendingCb === 'function') {
                    try { pendingCb(); } catch (_) {}
                }
            }
            
            // FLIP Animation: Step 1 - First (记录按钮位置)
            // Keep the photo confirmation glass stationary: transforming/fading its
            // backdrop root makes Safari paint clear glass before the blur resolves.
            var photoDelete = title === '删除照片';
            overlay.classList.toggle('photo-delete-confirm', photoDelete);
            overlay._ppDeleteOrigin = null;
            var origin = photoDelete ? null : window._confirmOrigin;
            
            // FLIP Animation: Step 2 - Last (设置最终状态)
            overlay.classList.remove('closing');
            overlay.classList.add('active');
            var okBtn = document.getElementById('ppConfirmOkBtn');
            okBtn.disabled = false;
            
            var dialog = overlay.querySelector('.pp-confirm-dialog');
            if (dialog) {
                dialog.style.transition = 'none';
                dialog.style.transform = '';
                dialog.style.opacity = '1';
            }
            
            void dialog?.offsetHeight;
            
            // FLIP Animation: Step 3 - Invert (计算反转偏移)
            if (origin && dialog) {
                var dialogRect = dialog.getBoundingClientRect();
                var dx = origin.btnCx - dialogRect.left - dialogRect.width / 2;
                var dy = origin.btnCy - dialogRect.top - dialogRect.height / 2;
                
                var btnSize = Math.sqrt(origin.btnWidth * origin.btnWidth + origin.btnHeight * origin.btnHeight) || 40;
                var dialogSize = Math.sqrt(dialogRect.width * dialogRect.width + dialogRect.height * dialogRect.height);
                var scale = btnSize / dialogSize * 0.6;
                
                dialog.style.transform = 'translate(' + dx + 'px, ' + dy + 'px) scale(' + scale + ')';
                dialog.style.transformOrigin = 'center center';
                dialog.style.opacity = '0';
                
                overlay._ppDeleteOrigin = { 
                    dx: dx, 
                    dy: dy, 
                    scale: scale,
                    btnCx: origin.btnCx,
                    btnCy: origin.btnCy
                };
            }
            
            void dialog?.offsetHeight;
            
            // FLIP Animation: Step 4 - Play (播放动画)
            if (origin && dialog) {
                dialog.style.transition = 'transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease-out';
                dialog.style.transform = 'translate(0, 0) scale(1)';
                dialog.style.opacity = '1';
            }
            
            window._confirmOrigin = null;
        }
        window.showConfirm = showConfirm;
        // Promise wrapper over the site's own confirm dialog (native confirm() only as a fallback).
        window.xtjConfirm = function (title, message, okText) {
            return new Promise(function (resolve) {
                var overlay = document.getElementById('ppConfirmOverlay');
                if (!overlay || typeof window.showConfirm !== 'function') { resolve(!!window.confirm(message)); return; }
                var settled = false;
                function done(value) { if (!settled) { settled = true; clearInterval(timer); resolve(value); } }
                window.showConfirm(title, message, okText, function () { done(true); });
                var timer = setInterval(function () {
                    // execConfirm 先摘掉 active、播放关闭动画，动画结束才回调确认；此时 closing 仍在，
                    // 不能当作取消，否则点「删除」会在回调之前被判成 false。
                    if (!overlay.classList.contains('active') && !overlay.classList.contains('closing')) setTimeout(function () { done(false); }, 0);
                }, 120);
            });
        };
        // Small text-entry dialog replacing window.prompt(); resolves to the text or null when cancelled.
        window.xtjPrompt = function (title, message, initial, maxLength, options) {
            options = options || {};
            return new Promise(function (resolve) {
                var previous = document.activeElement;
                var overlay = document.createElement('div');
                overlay.className = 'xtj-prompt-overlay';
                var dialog = document.createElement('div');
                dialog.className = 'xtj-prompt-dialog';
                dialog.setAttribute('role', 'dialog');
                dialog.setAttribute('aria-modal', 'true');
                var heading = document.createElement('h3'); heading.textContent = title || '请输入';
                heading.id = 'xtjPromptTitle' + Date.now().toString(36);
                dialog.setAttribute('aria-labelledby', heading.id);
                var hint = document.createElement('p'); hint.textContent = message || '';
                var input = document.createElement('input'); input.type = options.type === 'password' ? 'password' : 'text'; input.value = initial || ''; input.maxLength = maxLength || 200;
                if (options.type === 'password') { input.autocomplete = 'current-password'; input.setAttribute('aria-label', title || '请输入'); }
                var row = document.createElement('div'); row.className = 'xtj-prompt-actions';
                var cancel = document.createElement('button'); cancel.type = 'button'; cancel.textContent = '取消';
                var ok = document.createElement('button'); ok.type = 'button'; ok.textContent = options.okText || '保存'; ok.className = 'is-primary';
                row.append(cancel, ok); dialog.append(heading, hint, input, row); overlay.appendChild(dialog); document.body.appendChild(overlay);
                function close(value) {
                    document.removeEventListener('keydown', onKey, true); overlay.remove();
                    if (previous && previous.isConnected && typeof previous.focus === 'function') { try { previous.focus({ preventScroll: true }); } catch (_) {} }
                    resolve(value);
                }
                function onKey(event) {
                    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(null); }
                    else if (event.key === 'Enter' && document.activeElement === input) { event.preventDefault(); close(input.value); }
                    else if (event.key === 'Tab') {
                        // Keep keyboard focus inside the dialog: Tab/Shift+Tab wrap between its controls.
                        var stops = [input, cancel, ok], at = stops.indexOf(document.activeElement);
                        event.preventDefault();
                        stops[(at + (event.shiftKey ? stops.length - 1 : 1)) % stops.length].focus();
                    }
                }
                document.addEventListener('keydown', onKey, true);
                cancel.addEventListener('click', function () { close(null); });
                ok.addEventListener('click', function () { close(input.value); });
                overlay.addEventListener('click', function (event) { if (event.target === overlay) close(null); });
                setTimeout(function () { input.focus(); input.select(); }, 30);
            });
        };

        window.execConfirm = function() {
            var overlay = document.getElementById('ppConfirmOverlay');
            if (!overlay) return;
            if (overlay.classList.contains('closing')) return;
            var cb = window._confirmCallback;
            
            if (overlay._ppDeleteOrigin) {
                var dialog = overlay.querySelector('.pp-confirm-dialog');
                if (dialog) {
                    var o = overlay._ppDeleteOrigin;
                    var okBtn = document.getElementById('ppConfirmOkBtn');
                    if (okBtn) okBtn.disabled = true;
                    overlay.classList.add('closing');
                    
                    // FLIP Animation for Close: 获取删除按钮前位置
                    var dialogRect = dialog.getBoundingClientRect();
                    
                    // 获取删除按钮前位置
                    var deleteBtn = document.getElementById('ppDeleteBtn');
                    var btnRect = deleteBtn ? deleteBtn.getBoundingClientRect() : null;
                    
                    var targetDx = o.dx;
                    var targetDy = o.dy;
                    var targetScale = o.scale || 0.3;
                    
                    if (btnRect) {
                        // 使用按钮前位置，计算变换
                        targetDx = btnRect.left + btnRect.width / 2 - dialogRect.left - dialogRect.width / 2;
                        targetDy = btnRect.top + btnRect.height / 2 - dialogRect.top - dialogRect.height / 2;
                        
                        var btnSize = Math.sqrt(btnRect.width * btnRect.width + btnRect.height * btnRect.height);
                        var dialogSize = Math.sqrt(dialogRect.width * dialogRect.width + dialogRect.height * dialogRect.height);
                        targetScale = btnSize / dialogSize * 0.6;
                    }
                    
                    // Step 3 - Invert: 计算飞回偏移
                    dialog.style.transition = 'none';
                    dialog.style.transform = 'translate(0, 0) scale(1)';
                    dialog.style.opacity = '1';
                    void dialog.offsetHeight;
                    
                    // Step 4 - Play: 播放飞回动画
                    dialog.style.transition = 'transform 0.3s cubic-bezier(0.55, 0, 1, 0.45), opacity 0.2s ease-in';
                    dialog.style.transform = 'translate(' + targetDx + 'px, ' + targetDy + 'px) scale(' + targetScale + ')';
                    dialog.style.opacity = '0';
                    
                    overlay._pendingConfirmCb = cb;
                    overlay._closeTimer = setTimeout(function() {
                        dialog.style.transform = '';
                        dialog.style.opacity = '';
                        dialog.style.transition = '';
                        dialog.style.transformOrigin = '';
                        overlay._ppDeleteOrigin = null;
                        overlay._closeTimer = null;
                        overlay.classList.remove('closing');
                        overlay.classList.remove('active');
                        window._confirmCallback = null;
                        var runCb = overlay._pendingConfirmCb;
                        overlay._pendingConfirmCb = null;
                        if (typeof runCb === 'function') {
                            runCb();
                        }
                    }, 320);
                    return;
                }
            }
            
            overlay.classList.remove('active');
            overlay.classList.add('closing');
            var okBtn = document.getElementById('ppConfirmOkBtn');
            if (okBtn) okBtn.disabled = true;
            overlay._pendingConfirmCb = cb;
            overlay._closeTimer = setTimeout(function() {
                overlay.classList.remove('closing');
                overlay.classList.remove('active');
                window._confirmCallback = null;
                overlay._closeTimer = null;
                var runCb = overlay._pendingConfirmCb;
                overlay._pendingConfirmCb = null;
                if (typeof runCb === 'function') {
                    runCb();
                }
            }, 280);
        };

        window.closeConfirm = function() {
            var overlay = document.getElementById('ppConfirmOverlay');
            if (!overlay) return;
            if (overlay.classList.contains('closing')) return;
            
            if (overlay._ppDeleteOrigin) {
                var dialog = overlay.querySelector('.pp-confirm-dialog');
                if (dialog) {
                    var o = overlay._ppDeleteOrigin;
                    overlay.classList.add('closing');
                    dialog.style.transition = 'none';
                    dialog.style.transform = 'scale(1) translateY(0)';
                    dialog.style.opacity = '1';
                    void dialog.offsetHeight;
                    dialog.style.transition = 'transform 0.35s cubic-bezier(0.5, 0, 0.75, 0), opacity 0.25s ease-in';
                    dialog.style.transform = 'translate(' + o.dx + 'px, ' + o.dy + 'px) scale(' + (o.scale || 0.18) + ')';
                    dialog.style.opacity = '0';
                    overlay._closeTimer = setTimeout(function() {
                        overlay._ppDeleteOrigin = null;
                        overlay._closeTimer = null;
                        overlay.classList.remove('closing');
                        overlay.classList.remove('active');
                        window._confirmCallback = null;
                        var okBtn = document.getElementById('ppConfirmOkBtn');
                        if (okBtn) okBtn.disabled = false;
                    }, 380);
                    return;
                }
            }
            
            overlay.classList.remove('active');
            overlay.classList.add('closing');
            overlay._closeTimer = setTimeout(function() {
                overlay.classList.remove('closing');
                overlay.classList.remove('active');
                window._confirmCallback = null;
                var okBtn = document.getElementById('ppConfirmOkBtn');
                if (okBtn) okBtn.disabled = false;
                overlay._closeTimer = null;
            }, 300);
        };

        // ★ 2026-12-20：iOS Safari 在磁盘缓存命中、BFCache 返回或弱网抖动时，
        //   <link rel="stylesheet" media="print" onload="this.media='all'"> 的内联 onload 可能漏触发，
        //   导致 chat-groups.min.css 等异步样式长期停留在 media="print"（页面呈未样式化状态）。
        //   这里在 DOMContentLoaded / load / pageshow 兜底将其切回 media="all"。
        (function ensureAsyncStylesheetsActivated() {
            function promote() {
                try {
                    var links = document.querySelectorAll('link[rel="stylesheet"][media="print"]');
                    for (var i = 0; i < links.length; i++) {
                        var ln = links[i];
                        var href = ln.getAttribute('href') || '';
                        if (/^(?:css\/)?(?:visual-refinements|ui-enhance|profile-settings|author-posts|chat-groups)\.min\.css(?:\?|$)/.test(href)) {
                            ln.media = 'all';
                        }
                    }
                } catch (_) {}
            }
            if (document.readyState !== 'loading') promote();
            document.addEventListener('DOMContentLoaded', promote, { once: true });
            window.addEventListener('load', promote, { once: true });
            window.addEventListener('pageshow', promote);
        })();

