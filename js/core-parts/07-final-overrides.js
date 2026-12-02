/**
 * core-parts/07-final-overrides.js
 * Emergency rescue + final UI/data overrides
 * Lines from original core.js: 13871-14624
 * DO NOT edit js/core.js directly — edit this file, then run: node scripts/assemble-core.js
 */
        (function installFocusSurfaceLifecycle() {
            if (typeof MutationObserver !== 'function') return;
            var selector = '.modal-overlay, .announcement-modal-overlay, .report-modal-overlay, #ppConfirmOverlay, #photoPreviewOverlay, #pwUploadSheet, #ppInfoModal, #imgViewer, .pp-download-confirm-overlay, [data-xtj-ai-modal], .xtj-prompt-overlay, #postShareOverlay, #postVisibilityModal, #aiSiteSearchPanel, .grp-sheet, .grp-viewer';
            var surfaces = new Map(), background = new Map(), sequence = 0, top = null, syncing = false;
            function visible(root) {
                if (root.closest && root.closest('.dock-panel:not(.active)')) return false;
                if (root.id === 'ppConfirmOverlay' && root.classList.contains('closing')) return false;
                if (root.hasAttribute('data-xtj-ai-modal')) return !root.hidden && root.classList.contains('is-ready');
                if (root.id === 'ppInfoModal') return root.getAttribute('aria-hidden') === 'false' && root.style.display !== 'none';
                if (root.classList.contains('xtj-prompt-overlay') || root.id === 'postShareOverlay' || root.id === 'postVisibilityModal' || root.classList.contains('grp-viewer')) {
                    return !root.hidden && root.style.display !== 'none' && !root.classList.contains('closing');
                }
                if (root.classList.contains('grp-sheet')) {
                    return !root.hidden && root.style.display !== 'none' && !root.classList.contains('closing');
                }
                return !root.hidden && root.style.display !== 'none' && (root.classList.contains('active') || root.classList.contains('show'));
            }
            var CONTROL_SELECTOR = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';
            function usable(node) {
                return !node.disabled && node.tabIndex >= 0 && !node.closest('[inert], [hidden], [aria-hidden="true"]') && node.getClientRects().length && getComputedStyle(node).visibility !== 'hidden';
            }
            function controls(root) {
                return Array.from(root.querySelectorAll(CONTROL_SELECTOR)).filter(usable);
            }
            // Opening only needs the first one; checking every control of a window with hundreds of buttons forces a layout for each.
            function firstControl(root) {
                var nodes = root.querySelectorAll(CONTROL_SELECTOR);
                for (var i = 0; i < nodes.length; i++) if (usable(nodes[i])) return nodes[i];
                return null;
            }
            function focusFirst(root) {
                var first = firstControl(root);
                if (!first) { root.tabIndex = -1; first = root; }
                first.focus({ preventScroll: true });
            }
            function mayBeSurface(node) {
                return node.nodeType === 1 && (node.matches(selector) || !!node.querySelector(selector));
            }
            function register() {
                document.querySelectorAll(selector).forEach(function(root) {
                    if (surfaces.has(root)) return;
                    surfaces.set(root, { open: false, order: 0, origin: null });
                    new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: root.id === 'ppInfoModal' ? ['class','hidden','aria-hidden'] : ['class','hidden'] });
                });
            }
            function applyBackground(next) {
                background.forEach(function(wasInert, node) {
                    if (next.has(node)) return;
                    // Surfaces and dock panels get their state from the loops in sync(); putting back the value recorded earlier
                    // would make an open window inert again when it was the background of another one.
                    if (surfaces.has(node) || (node.classList && node.classList.contains('dock-panel'))) return;
                    if (node.inert !== wasInert) node.inert = wasInert;
                });
                // An open surface that is only background now (a window under another window) must be inert again even though
                // the surface loop has just made it interactive.
                next.forEach(function(wasInert, node) { if (!node.inert) node.inert = true; });
                background = next;
            }
            function sync() {
                if (syncing) return; syncing = true;
                try {
                    // 窗口正在做转场（打开中，或刚落地的这一帧）：整页 inert 和移动焦点会让整页重算样式（几十毫秒），
                    // 先只更新窗口自己的状态，其余等转场落地、那一帧画完之后再做（见 04 里的 __xtjMorphLanding）。
                    var heavy = !window.__xtjMorphLanding;
                    // Every inert flip invalidates the style of the whole subtree (the whole page for the body's children), so
                    // only the nodes whose state really changes are touched; this used to flip all of them off and on again.
                    var nextBackground = new Map();
                    var research = document.body.classList.contains('xtj-research-open'), ai = document.body.classList.contains('xtj-ai-page-open');
                    if (heavy) document.querySelectorAll('.dock-panel').forEach(function(panel) {
                        var open = panel.classList.contains('active') && !panel.classList.contains('hidden') && (panel.id === 'panelDeepThink' || !research && !ai);
                        if (panel.inert !== !open) panel.inert = !open;
                        if (panel.getAttribute('aria-hidden') !== String(!open)) panel.setAttribute('aria-hidden', String(!open));
                    });
                    var oldTop = top, active = [];
                    surfaces.forEach(function(state,root) {
                        if (!root.isConnected) { surfaces.delete(root); return; }
                        var open = visible(root);
                        if (open && !state.open) { state.order = ++sequence; state.origin = document.activeElement; }
                        state.open = open; if (root.inert !== !open) root.inert = !open;
                        if (root.getAttribute('aria-hidden') !== String(!open)) root.setAttribute('aria-hidden', String(!open));
                        if (open) active.push({ root: root, state: state });
                    });
                    active.sort(function(a,b) { return a.state.order - b.state.order; });
                    if (!heavy) return;
                    top = active.length ? active[active.length - 1].root : null;
                    if (top) {
                        var branch = top;
                        while (branch && branch !== document.body) {
                            var parent = branch.parentElement; if (!parent) break;
                            Array.from(parent.children).forEach(function(sibling) {
                                if (sibling === branch) return;
                                if (sibling.matches('.toast,[role="status"],[role="alert"]')) return;
                                if (!nextBackground.has(sibling)) nextBackground.set(sibling, background.has(sibling) ? background.get(sibling) : sibling.inert);
                            });
                            branch = parent;
                        }
                        applyBackground(nextBackground);
                        if (oldTop !== top && !top.contains(document.activeElement)) {
                            var nestedOrigin = oldTop && surfaces.get(oldTop) && surfaces.get(oldTop).origin;
                            if (nestedOrigin && nestedOrigin.isConnected && top.contains(nestedOrigin) && !nestedOrigin.closest('[inert]')) nestedOrigin.focus({ preventScroll: true });
                            else focusFirst(top);
                        }
                    } else {
                        applyBackground(nextBackground);
                    }
                    if (!top && oldTop && oldTop.contains(document.activeElement)) {
                        var origin = surfaces.get(oldTop) && surfaces.get(oldTop).origin;
                        if (origin && origin.isConnected && !origin.closest('[inert]')) origin.focus({ preventScroll: true });
                    }
                } finally { syncing = false; }
            }
            register();
            document.querySelectorAll('.dock-panel').forEach(function(panel) { new MutationObserver(sync).observe(panel,{ attributes: true, attributeFilter: ['class'] }); });
            new MutationObserver(sync).observe(document.body,{ attributes: true, attributeFilter: ['class'] });
            new MutationObserver(function(records) {
                var relevant = records.some(function(record) {
                    return Array.prototype.some.call(record.addedNodes, mayBeSurface) || Array.prototype.some.call(record.removedNodes, mayBeSurface);
                });
                if (!relevant) return;
                register(); sync();
            }).observe(document.body,{ childList: true });
            window.__xtjSyncFocusSurfaces = sync;
            window.__xtjGetFocusSurface = function() { return top; };
            document.addEventListener('keydown',function(event) {
                if (event.key === 'Escape' && top && top.id === 'ppConfirmOverlay') {
                    event.preventDefault(); event.stopImmediatePropagation(); window.closeConfirm(); return;
                }
                if (event.key !== 'Tab' || !top) return;
                var nodes = controls(top), first = nodes[0], last = nodes[nodes.length - 1], focused = document.activeElement;
                if (!nodes.length || !top.contains(focused) || event.shiftKey && focused === first || !event.shiftKey && focused === last) {
                    event.preventDefault(); event.stopImmediatePropagation();
                    if (!nodes.length) focusFirst(top); else (event.shiftKey ? last : first).focus({ preventScroll: true });
                }
            },true);
            document.addEventListener('focusin',function(event) {
                if (!top || top.contains(event.target) || syncing || window.__xtjMorphLanding) return;
                if (event.target && event.target.closest && event.target.closest('.post-tools-menu, .mention-dropdown, .grp-menu, .grp-mention-pop')) return;
                focusFirst(top);
            });
            sync();
        })();

        (function installEmergencyActionRescue() {
            if (window.__xtjEmergencyActionRescueV1) return;
            window.__xtjEmergencyActionRescueV1 = true;

            function setBodyLockFromVisibleModals() {
                var activeIds = ['announcementModal', 'reportModal', 'reportHistoryModal', 'statModal', 'statRecordsModal'];
                var hasActive = activeIds.some(function(id) {
                    var el = document.getElementById(id);
                    return !!(el && el.classList.contains('active'));
                });
                document.body.style.overflow = hasActive ? 'hidden' : '';
            }

            function getSimpleStatPostMap() {
                var map = {};
                (Array.isArray(statAllPosts) ? statAllPosts : []).forEach(function(post) {
                    if (post && post.id != null) map[String(post.id)] = normalizePost(post);
                });
                Object.keys(postInfoCache || {}).forEach(function(id) {
                    if (!id || map[id]) return;
                    var cached = postInfoCache[id] || {};
                    map[id] = normalizePost({
                        id: cached.id || id,
                        content: cached.content || '',
                        user_name: cached.user_name || '',
                        media_url: cached.media_url || '',
                        media_type: cached.media_type || '',
                        media_items: cached.media_items || [],
                        created_at: cached.created_at || '',
                        views: Number(cached.views || 0)
                    });
                });
                return map;
            }

            function getStatPostById(postId) {
                if (postId == null || postId === '') return null;
                var key = String(postId);
                var direct = (Array.isArray(statAllPosts) ? statAllPosts : []).find(function(post) {
                    return post && String(post.id) === key;
                });
                if (direct) return normalizePost(direct);
                var cached = postInfoCache && postInfoCache[key];
                if (!cached) return null;
                return normalizePost({
                    id: cached.id || key,
                    content: cached.content || '',
                    user_name: cached.user_name || '',
                    media_url: cached.media_url || '',
                    media_type: cached.media_type || '',
                    media_items: cached.media_items || [],
                    created_at: cached.created_at || '',
                    views: Number(cached.views || 0)
                });
            }

            function formatPostSummary(post) {
                var normalized = normalizePost(post || {});
                var text = String(normalized.content || '').trim();
                var hasImg = !!(normalized.media_url && ['image','photo','album'].indexOf(normalized.media_type) >= 0);
                var hasVid = !!(normalized.media_url && normalized.media_type === 'video');
                var summary = text.length > 28 ? text.slice(0, 28) + '...' : text;
                return {
                    display: summary || (hasImg ? '图片动态' : (hasVid ? '视频动态' : '无文字内容')),
                    hasImg: hasImg,
                    hasVid: hasVid,
                    thumbUrl: hasImg ? sanitizeUrl(normalized.media_url) : null,
                    normalized: normalized
                };
            }

            function getStatPostSummary(post) {
                if (!post) return '原帖已删除';
                return formatPostSummary(post).display || '原帖已删除';
            }

            function formatStatDateTime(value) {
                var date = value ? window.safeParseDate(value) : new Date();
                if (Number.isNaN(date.getTime())) date = new Date();
                return date.toLocaleString();
            }

            function renderStatThumb(summary) {
                if (summary && summary.hasImg && summary.thumbUrl) {
                    return '<img class="spi-thumb" loading="lazy" decoding="async" src="' + escapeHtml(summary.thumbUrl) + '" alt="帖子缩略图" loading="lazy">';
                }
                if (summary && summary.hasVid) {
                    return '<div class="spi-thumb spi-thumb--video" aria-hidden="true">视频</div>';
                }
                return '';
            }

            function renderPostItemHTML(post, index) {
                var normalized = normalizePost(post || {});
                var summary = formatPostSummary(normalized);
                var detailOnclick = "openStatPostDetail('" + safeJsStr(String(normalized.id || '')) + "')";
                var thumb = renderStatThumb(summary);
                return [
                    '<article class="stat-post-item' + (thumb ? '' : ' stat-post-item--no-thumb') + '" role="button" tabindex="0" onclick="' + detailOnclick + '" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();' + detailOnclick + '}" style="--xtj-enter-delay:' + Math.min((index || 0) * 20, 180) + 'ms;">',
                    '<div class="spi-main">',
                    '<div class="spi-content">' + escapeHtml(summary.display) + '</div>',
                    '<div class="spi-time">' + escapeHtml(formatStatDateTime(normalized.created_at)) + '</div>',
                    '</div>',
                    thumb,
                    '</article>'
                ].join('');
            }

            function getStatPostMediaHtml(post, postId) {
                var normalized = post ? normalizePost(post) : null;
                if (!normalized || !normalized.media_url) return '';
                if (['image','photo','album'].indexOf(normalized.media_type) >= 0) {
                    // ★ 修复（XSS 防护一致性）：同 03 文件的 profileActivityMedia，
                    //   媒体 URL 需过 sanitizeUrl 协议白名单，拒绝 javascript:/data:text/html。
                    var statMediaUrl = sanitizeUrl(normalized.media_url);
                    if (!statMediaUrl) return '';
                    return '<img class="stat-record-thumb" src="' + escapeHtml(statMediaUrl) + '" alt="记录缩略图" loading="lazy">';
                }
                if (normalized.media_type === 'video') {
                    return '<div class="stat-record-thumb stat-record-thumb--video" aria-hidden="true">视频</div>';
                }
                return '';
            }

            function renderStatRecordCard(options) {
                var title = String(options && options.title || '');
                var copy = String(options && options.copy || '');
                var note = String(options && options.note || '');
                var time = String(options && options.time || '');
                var postId = options && options.postId != null ? String(options.postId) : '';
                var thumbHtml = String(options && options.thumbHtml || '');
                var detailOnclick = postId ? "openStatPostDetail('" + safeJsStr(postId) + "')" : '';
                var clickAttr = detailOnclick ? ' role="button" tabindex="0" onclick="' + detailOnclick + '" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();' + detailOnclick + '}"' : '';
                var enterStyle = String(options && options.enterStyle || '');
                return [
                    '<article class="stat-record-card' + (thumbHtml ? '' : ' stat-record-card--no-thumb') + '"' + clickAttr + enterStyle + '>',
                    '<div class="stat-record-main">',
                    '<div class="stat-record-title">' + escapeHtml(title) + '</div>',
                    '<div class="stat-record-copy">' + escapeHtml(copy || '无文字内容') + '</div>',
                    note ? '<div class="stat-record-note">' + escapeHtml(note) + '</div>' : '',
                    '<div class="stat-record-meta">' + escapeHtml(time) + '</div>',
                    '</div>',
                    thumbHtml,
                    '</article>'
                ].join('');
            }

            function resolveStatRecordPost(item) {
                var postId = item && item.post_id != null ? String(item.post_id) : '';
                var direct = postId ? getStatPostById(postId) : null;
                if (direct) return direct;
                if (!item) return null;
                if (!item.post_content && !item.post_author && !item.media_url && !item.media_type) return null;
                return normalizePost({
                    id: postId || '',
                    content: item.post_content || '',
                    user_name: item.post_author || '',
                    media_url: item.media_url || '',
                    media_type: item.media_type || '',
                    created_at: item.created_at || item.viewed_at || ''
                });
            }

            renderPostStats = window.renderPostStats = function() {
                var body = document.getElementById('statModalBody');
                if (!body) return;
                var userMap = {};
                (Array.isArray(statAllPosts) ? statAllPosts : []).forEach(function(post) {
                    if (!post || !post.user_name) return;
                    if (!userMap[post.user_name]) userMap[post.user_name] = [];
                    userMap[post.user_name].push(post);
                });
                var entries = Object.keys(userMap).map(function(name) {
                    return [name, sortPosts(userMap[name] || [])];
                }).sort(function(a, b) {
                    return b[1].length - a[1].length;
                });
                if (!entries.length) {
                    body.innerHTML = '<div class="stat-empty" style="padding:12px 0;">暂无动态记录</div>';
                    return;
                }
                body.innerHTML = entries.map(function(entry) {
                    var name = entry[0];
                    var posts = entry[1];
                    return [
                        '<section class="stat-user-group">',
                        '<div class="stat-user-header"><div class="suh-left"><div class="suh-avatar">' + escapeHtml(String(name).slice(0, 1).toUpperCase()) + '</div><span class="suh-name">' + escapeHtml(name) + '</span></div><span class="suh-count">' + posts.length + ' 条</span></div>',
                        '<div class="stat-user-posts">' + posts.slice(0, 3).map(function(post, index) { return renderPostItemHTML(post, index); }).join('') + '</div>',
                        (posts.length > 3 ? '<div style="padding-top:8px;"><button type="button" class="stat-view-btn" onclick="loadUserAllPosts(\'' + safeJsStr(name) + '\')">查看全部 ' + posts.length + ' 条</button></div>' : ''),
                        '</section>'
                    ].join('');
                }).join('');
            };

            window.loadUserAllPosts = function(userName) {
                var body = document.getElementById('statModalBody');
                if (!body) return;
                var userPosts = sortPosts((Array.isArray(statAllPosts) ? statAllPosts : []).filter(function(post) {
                    return post && post.user_name === userName;
                }));
                body.innerHTML = [
                    '<div class="stat-history-head"><button type="button" class="back-to-stats-btn" onclick="openStatDetail(\'posts\')">返回总动态</button></div>',
                    '<div class="stat-stack">' + userPosts.map(function(post, index) { return renderPostItemHTML(post, index); }).join('') + '</div>'
                ].join('');
            };

            renderViewStats = window.renderViewStats = function() {
                var body = document.getElementById('statModalBody');
                if (!body) return;
                var history = (Array.isArray(statViewEvents) ? statViewEvents : []).map(function(event) {
                    var detail = {};
                    try { detail = JSON.parse(event && event.content || '{}'); } catch (_) {}
                    return {
                        user_name: event && event.user_name,
                        post_id: detail.post_id || (event && event.media_url),
                        post_author: detail.post_author,
                        post_content: detail.post_content,
                        media_url: detail.media_url,
                        media_type: detail.media_type,
                        viewed_at: detail.viewed_at || (event && event.created_at)
                    };
                });
                if (!history.length) {
                    body.innerHTML = '<div class="stat-empty" style="padding:12px 0;">暂无用户浏览记录</div>';
                    return;
                }
                body.innerHTML = history.map(function(item, index) {
                    var post = resolveStatRecordPost(item);
                    var viewerName = String(item.user_name || '').trim() || '未知用户';
                    var targetAuthor = String(item.post_author || (post && post.user_name) || '该用户').trim();
                    return renderStatRecordCard({
                        title: viewerName + ' 浏览了 ' + targetAuthor + ' 的帖子',
                        copy: String(item.post_content || getStatPostSummary(post)),
                        postId: post && post.id ? String(post.id) : '',
                        time: formatStatDateTime(item.viewed_at),
                        thumbHtml: getStatPostMediaHtml(post, post && post.id ? String(post.id) : ''),
                        enterStyle: ' style="--xtj-enter-delay:' + Math.min(index * 16, 160) + 'ms;"'
                    });
                }).join('');
            };

            renderLikeStats = window.renderLikeStats = function() {
                var body = document.getElementById('statModalBody');
                if (!body) return;
                function renderRecord(kind, item, index) {
                    var post = getStatPostById(item && item.post_id);
                    var copyText = kind === 'likes'
                        ? getStatPostSummary(post)
                        : '原帖：' + getStatPostSummary(post);
                    return renderStatRecordCard({
                        title: String(item.user_name || '匿名用户') + (kind === 'likes' ? ' 点赞了 ' : ' 评论了 ') + (post && post.user_name ? String(post.user_name) : '某用户') + ' 的内容',
                        copy: copyText,
                        note: kind === 'comments' ? ('评论：' + String(item.content || '')) : '',
                        postId: post && post.id ? String(post.id) : '',
                        time: formatStatDateTime(item.created_at),
                        thumbHtml: getStatPostMediaHtml(post, post && post.id ? String(post.id) : ''),
                        enterStyle: ' style="--xtj-enter-delay:' + Math.min(index * 14, 160) + 'ms;"'
                    });
                }
                var likesHtml = statAllLikes.length
                    ? statAllLikes.map(function(item, index) { return renderRecord('likes', item, index); }).join('')
                    : '<div class="stat-empty" style="padding:12px 0;">暂无点赞记录</div>';
                var commentsHtml = statAllComments.length
                    ? statAllComments.slice().reverse().map(function(item, index) { return renderRecord('comments', item, index); }).join('')
                    : '<div class="stat-empty" style="padding:12px 0;">暂无评论记录</div>';
                body.innerHTML = '<div class="stat-two-col stat-two-col--bare"><section class="stat-col stat-col--bare"><div class="stat-section-title">点赞记录</div>' + likesHtml + '</section><section class="stat-col stat-col--bare"><div class="stat-section-title">评论记录</div>' + commentsHtml + '</section></div>';
            };

            window.switchReportView = typeof window.switchReportView === 'function' ? window.switchReportView : function(view) {
                var formBody = document.getElementById('reportModalFormBody');
                var recordsPanel = document.getElementById('reportRecordsPanel');
                if (formBody) formBody.style.display = view === 'records' ? 'none' : 'block';
                if (recordsPanel) recordsPanel.style.display = view === 'records' ? 'block' : 'none';
            };

            window.switchReportType = typeof window.switchReportType === 'function' ? window.switchReportType : function(type) {
                _reportType = type || 'post';
            };

            window.toggleReportRecords = typeof window.toggleReportRecords === 'function' ? window.toggleReportRecords : function() {
                if (typeof window.switchReportView === 'function') window.switchReportView('records');
            };

            window.selectReportReason = typeof window.selectReportReason === 'function' ? window.selectReportReason : function(btn) {
                document.querySelectorAll('.report-reason-btn').forEach(function(node) { node.classList.remove('selected'); });
                if (btn) btn.classList.add('selected');
                _reportSelectedReason = btn ? String(btn.dataset.reason || btn.textContent || '') : null;
                var submitBtn = document.getElementById('reportSubmitBtn');
                if (submitBtn) submitBtn.disabled = false;
            };

            window.submitReport = typeof window.submitReport === 'function' ? window.submitReport : function() {
                showToast('举报功能暂不可用，请稍后重试');
            };


        })();

        (function installFinalUiAndDataOverrides() {
            if (window.__xtjFinalUiOverridesV1) return;
            window.__xtjFinalUiOverridesV1 = true;
            var ANN_CACHE_KEY = "xtj_announcements_cache_v1";
            var ANN_CACHE_DURATION = 3 * 60 * 1000;

            function sleep(ms) {
                return new Promise(function(resolve) { setTimeout(resolve, ms); });
            }

            function readFeedSnapshotCache() {
                try {
                    var raw = window.safeStorage.get(CACHE_KEY);
                    if (!raw) return null;
                    var parsed = JSON.parse(raw);
                    if (!parsed || typeof parsed !== 'object') return null;
                    var age = Date.now() - Number(parsed.timestamp || 0);
                    if (!(age >= 0 && age < CACHE_DURATION)) return null;
                    var expectedOwner = String(window.currentUser || '');
                    if (!Object.prototype.hasOwnProperty.call(parsed, 'owner') || String(parsed.owner) !== expectedOwner) return null;
                    var normalized = normalizeFeedSnapshotCache(parsed);
                    if (normalized && normalized.data && Array.isArray(normalized.data.posts) && typeof canViewPost === 'function') {
                        normalized.data.posts = normalized.data.posts.filter(function(p) { return p && !isSystemPost(p) && canViewPost(p); });
                    }
                    return normalized;
                } catch (e) {
                    return null;
                }
            }

            function readAnnouncementCache() {
                try {
                    var raw = window.safeStorage.get(ANN_CACHE_KEY);
                    if (!raw) return null;
                    var parsed = JSON.parse(raw);
                    if (!parsed || !Array.isArray(parsed.data)) return null;
                    return parsed;
                } catch (e) {
                    return null;
                }
            }

            function writeAnnouncementCache(items) {
                try {
                    localStorage.setItem(ANN_CACHE_KEY, JSON.stringify({
                        data: Array.isArray(items) ? items : [],
                        timestamp: Date.now()
                    }));
                } catch (e) {}
            }

            function applyStatSnapshot(posts, comments, likes, viewEvents, fromServer) {
                var visiblePosts = normalizePosts(Array.isArray(posts) ? posts : []).filter(function(p) {
                    return p && !isSystemPost(p) && canViewPost(p);
                });
                var visiblePostIds = new Set(visiblePosts.map(function(p) { return String(p.id); }));
                statAllPosts = visiblePosts;
                statAllComments = (Array.isArray(comments) ? comments : []).filter(function(c) {
                    return c && visiblePostIds.has(String(c.post_id));
                });
                statAllLikes = (Array.isArray(likes) ? likes : []).filter(function(l) {
                    return l && visiblePostIds.has(String(l.post_id));
                });
                if (Array.isArray(viewEvents)) {
                    // 本人过滤：仅保留"他人浏览了我（当前用户）的帖子"的记录，
                    // 避免泄露全站任意用户间的浏览关系（post_author 存于 content JSON）。
                    var me = String(window.currentUser || '').trim();
                    statViewEvents = viewEvents.filter(function(event) {
                        if (!event) return false;
                        if (!visiblePostIds.has(String(event.media_url))) return false;
                        if (!me) return false; // 未登录时不展示任何浏览记录
                        var author = '';
                        try {
                            var parsed = JSON.parse(String(event.content || '{}'));
                            if (parsed && typeof parsed === 'object') author = String(parsed.post_author || '').trim();
                        } catch (e) {}
                        if (author) return author === me;
                        // content 缺失时按帖子归属兜底
                        var owner = postInfoCache && postInfoCache[String(event.media_url)] && postInfoCache[String(event.media_url)].user_name;
                        return owner ? String(owner) === me : false;
                    });
                } else {
                    statViewEvents = [];
                }
                var postsCountEl = document.getElementById('sPosts');
                var viewsCountEl = document.getElementById('sViews');
                var likesCountEl = document.getElementById('sLikes');
                if (postsCountEl) postsCountEl.textContent = String(visiblePosts.length);
                if (viewsCountEl) viewsCountEl.textContent = String(statViewEvents.length);
                // 只显示点赞数，不再把评论混进"总点赞"
                if (likesCountEl) likesCountEl.textContent = String(statAllLikes.length);
                // ★ 修复（P1 统计缓存被污染）：缓存有效期只能由「服务端快照」建立。
                //   此前无论数据来源都写 statCacheTime，而统计弹窗会先用 feed 内存数据
                //   回填一次，于是 hasUsableStatCache() 立刻为真，
                //   ensureStatDataLoaded(false) 永远短路 —— 服务端统计（含浏览记录、
                //   精确 likes/comments 计数）在常规路径上从不请求，"总浏览"恒为 0。
                if (fromServer === true) {
                    statCacheTime = Date.now();
                    statCacheOwner = String(window.currentUser || '');
                    statCacheEpoch = typeof _authStateEpoch === 'number' ? _authStateEpoch : 0;
                }
            }

            var statRequestId = 0;
            var statDataPromise = null;
            var statDataOwner = '';
            var statDataEpoch = 0;
            var statCacheOwner = '';
            var statCacheEpoch = 0;

            function hasUsableStatCache() {
                var curOwner = String(window.currentUser || '');
                var curEpoch = typeof _authStateEpoch === 'number' ? _authStateEpoch : 0;
                return statCacheTime > 0 && statCacheOwner === curOwner && statCacheEpoch === curEpoch && (Date.now() - statCacheTime < STAT_CACHE_DURATION);
            }

            async function ensureStatDataLoaded(force) {
                var reqOwner = String(window.currentUser || '');
                var reqEpoch = typeof _authStateEpoch === 'number' ? _authStateEpoch : 0;
                if (!force && hasUsableStatCache()) {
                    return {
                        posts: statAllPosts,
                        comments: statAllComments,
                        likes: statAllLikes,
                        view_events: statViewEvents
                    };
                }
                if (!force && statDataPromise && statDataOwner === reqOwner && statDataEpoch === reqEpoch) return statDataPromise;
                var reqPromise = fetchStatSnapshotWithTimeout(5000).then(function(snapshot) {
                    var curOwner = String(window.currentUser || '');
                    var curEpoch = typeof _authStateEpoch === 'number' ? _authStateEpoch : 0;
                    if (curOwner !== reqOwner || curEpoch !== reqEpoch) return null;
                    if (snapshot) {
                        applyStatSnapshot(snapshot.posts, snapshot.comments, snapshot.likes, snapshot.view_events, true);
                    }
                    return snapshot;
                }).finally(function() {
                    if (statDataPromise === reqPromise) {
                        statDataPromise = null;
                        statDataOwner = '';
                        statDataEpoch = 0;
                    }
                });
                statDataPromise = reqPromise;
                statDataOwner = reqOwner;
                statDataEpoch = reqEpoch;
                return reqPromise;
            }

            function syncHeaderModalBodyLock() {
                var activeIds = ['announcementModal', 'reportModal', 'reportHistoryModal', 'statModal', 'statRecordsModal', 'postDetailModal', 'userProfileModal', 'postStatsModal', 'profileDetailModal', 'profileActivityModal', 'delModal', 'photoPreviewOverlay', 'postVisibilityModal'];
                var hasActive = activeIds.some(function(id) {
                    var el = document.getElementById(id);
                    return !!(el && el.classList.contains('active'));
                }) || !!document.querySelector('.pw-upload-sheet.active, #aiSiteSearchPanel.active');
                document.body.style.overflow = hasActive ? 'hidden' : '';
            }
            window.syncHeaderModalBodyLock = syncHeaderModalBodyLock;

            function renderStatByTypeFinal(type) {
                if (type === 'posts') {
                    if (typeof renderPostStats === 'function') renderPostStats();
                    return;
                }
                if (type === 'views') {
                    if (typeof renderViewStats === 'function') renderViewStats();
                    return;
                }
                if (type === 'likes') {
                    if (typeof renderLikeStats === 'function') renderLikeStats();
                }
            }

            function setAnnouncementModalToListMode() {
                currentAnnouncementTab = 'announcements';
                document.querySelectorAll('.announcement-tab').forEach(function(tab) {
                    tab.classList.toggle('active', tab.dataset.tab === 'announcements');
                });
                var adminArea = document.getElementById('announcementAdminArea');
                var listContainer = document.getElementById('announcementListContainer');
                var detail = document.getElementById('announcementDetail');
                var changelog = document.getElementById('changelogContainer');
                var list = document.getElementById('announcementList');
                if (adminArea) adminArea.style.display = isAdmin() ? 'block' : 'none';
                if (listContainer) listContainer.style.display = 'block';
                if (detail) {
                    detail.classList.remove('active');
                    detail.style.display = 'none';
                }
                if (changelog) changelog.style.display = 'none';
                if (list && !String(list.innerHTML || '').trim()) {
                    list.innerHTML = '<div class="stat-empty" style="padding:12px 0;">暂无公告</div>';
                }
            }

            refreshStatModal = window.refreshStatModal = function() {
                var modal = document.getElementById('statModal');
                if (!modal || !modal.classList.contains('active') || !statCurrentType) return;
                var sourcePosts = Array.isArray(feedAllPosts) && feedAllPosts.length ? feedAllPosts : statAllPosts;
                var sourceComments = Array.isArray(feedAllComments) && feedAllComments.length ? feedAllComments : statAllComments;
                var sourceLikes = Array.isArray(feedAllLikes) && feedAllLikes.length ? feedAllLikes : statAllLikes;
                if (sourcePosts.length || sourceComments.length || sourceLikes.length) {
                    applyStatSnapshot(sourcePosts, sourceComments, sourceLikes, statViewEvents);
                }
                renderStatByTypeFinal(statCurrentType);
                ensureStatDataLoaded(false).then(function(snapshot) {
                    if (!snapshot || !modal.classList.contains('active') || !statCurrentType) return;
                    applyStatSnapshot(snapshot.posts, snapshot.comments, snapshot.likes, snapshot.view_events, true);
                    renderStatByTypeFinal(statCurrentType);
                }).catch(function() {});
            };

            window.prefetchStatData = function() {
                // Homepage overview is retired; personal records use their own actor-scoped API.
                if (!document.getElementById('statsSection')) return Promise.resolve(null);
                return ensureStatDataLoaded(false).catch(function() { return null; });
            };

            async function fetchStatSnapshotWithTimeout(timeoutMs) {
                var timeout = new Promise(function(resolve) {
                    setTimeout(function() { resolve(null); }, timeoutMs);
                });
                var request = window.xtjProtectedFetch('/api/stats/snapshot?limit=1000')
                .then(function(response) {
                    return response.json().then(function(result) {
                        if (!response.ok || !result.ok) throw new Error(result.error || '统计加载失败');
                        return {
                            posts: result.posts || [],
                            comments: result.comments || [],
                            likes: result.likes || [],
                            view_events: result.view_events || [],
                            totals: result.totals || {}
                        };
                    });
                }).catch(function() {
                    return null;
                });
                return Promise.race([request, timeout]);
            }

            window.openAnnouncementModal = function() {
                var overlay = document.getElementById('announcementModal');
                if (!overlay) return;
                var list = document.getElementById('announcementList');
                overlay.classList.add('active');
                setAnnouncementModalToListMode();
                syncHeaderModalBodyLock();
                // 立即标记已加载的公告为已读（用稳定 ID）
                // 即使 loadAnnouncements 后续重新拉取也会再次 mark
                try {
                    if (announcements && announcements.length) {
                        var preIds = announcements.map(window.getAnnouncementId).filter(Boolean);
                        if (preIds.length) window.markAnnouncementsRead(preIds);
                    }
                } catch (_) {}
                try {
                    if (typeof loadAnnouncements === 'function') {
                        Promise.resolve(loadAnnouncements()).then(function() {
                            if (typeof renderAnnouncementList === 'function') {
                                renderAnnouncementList();
                                // 重新拉取后再次标记
                                if (announcements && announcements.length) {
                                    var postIds = announcements.map(window.getAnnouncementId).filter(Boolean);
                                    if (postIds.length) window.markAnnouncementsRead(postIds);
                                }
                            } else if (list && !String(list.innerHTML || '').trim()) {
                                list.innerHTML = '<div class="stat-empty" style="padding:12px 0;">暂无公告</div>';
                            }
                        }).catch(function() {
                            if (list && !String(list.innerHTML || '').trim()) {
                                list.innerHTML = '<div class="stat-empty" style="padding:12px 0;">暂无公告</div>';
                            }
                        });
                    }
                } catch (_) {
                    if (list && !String(list.innerHTML || '').trim()) {
                        list.innerHTML = '<div class="stat-empty" style="padding:12px 0;">暂无公告</div>';
                    }
                }
            };

            window.closeAnnouncementModal = function() {
                var overlay = document.getElementById('announcementModal');
                if (!overlay) return;
                overlay.classList.remove('active');
                syncHeaderModalBodyLock();
            };


            renderChatLoadingState = function(el, options) {
                if (!el) return;
                var title = options && options.title ? options.title : '加载中..';
                var subtitle = options && options.subtitle ? options.subtitle : '';
                var variant = options && options.variant ? String(options.variant) : '';
                // ★ 2026-09-27 修复（M6：07 覆盖丢失 06 的 seq 幂等保护 + 文案透传）：
                //   根因：本函数是 07 对 06:451 的覆盖实现。06 版本支持 options.seq——
                //   切换会话时给骨架打序号，同一序号内的后续调用（如 openChat / 缓存命中路径
                //   的补画）不再重绘 DOM，从而消除「骨架→内容两次 innerHTML 替换」造成的闪白；
                //   而 07 覆盖时把 seq 判重整体丢掉，且 title/subtitle 虽被读取，最终却因
                //   优先命中 window.__xtjSharedPhotoLoaderHtml（写死聊天骨架）而被吞掉。
                //   后果：06 修掉的「切换联系人骨架闪烁」回归；调用方自定义文案失效。
                //   修法：补回与 06 完全一致的 seq 判重语义（落后于最新序号 / 同序号已画过则
                //   直接 return，不碰 DOM），并让 title/subtitle 真正参与渲染；07 带来的视觉
                //   改进（xtj-chat-photo-loading 类 + 共享骨架 HTML）保持不变。
                var seq = parseInt(options && options.seq, 10);
                // 去重选择器覆盖实际骨架类名（.xtj-loading 在部分路径并不存在，
                // 会导致 seq 判重失效、骨架反复重绘闪白）
                if (seq > 0 && el.getAttribute('data-loading-seq') === String(seq) && el.querySelector('.xtj-magic-loading, .xtj-loading-skeleton, .xtj-skeleton-card, .xtj-chat-photo-loading, .xtj-loading')) return;
                if (seq > 0) el.setAttribute('data-loading-seq', String(seq));
                if (variant === 'chat-list' && window.__xtjChatListSkeletonHtml) {
                    el.classList.remove('xtj-chat-photo-loading');
                    el.innerHTML = window.__xtjChatListSkeletonHtml();
                    return;
                }
                el.classList.add('xtj-chat-photo-loading');
                // 仅当调用方未提供任何自定义文案时，才复用 07 的共享骨架（写死文案）；
                // 一旦显式传了 title/subtitle，就走 getXtjLoadingHtml 透传，避免文案被吞。
                var hasCustomCopy = !!((options && options.title) || (options && options.subtitle));
                el.innerHTML = (window.__xtjSharedPhotoLoaderHtml && !hasCustomCopy)
                    ? window.__xtjSharedPhotoLoaderHtml
                    : getXtjLoadingHtml(title, subtitle, variant.indexOf('chat') === -1 ? 'chat-list' : variant);
            };

            (function installChatPhotoLoaderFinal() {
                if (window.__xtjChatPhotoLoaderFinalV1) return;
                window.__xtjChatPhotoLoaderFinalV1 = true;
                var originalMagicLoader = window.xtjMagicLoadingHtml;
                // 惰性求值：不在安装时永久缓存空串（若此时 __xtjSkeletonCardHtml 尚未就绪，
                // 后续再也无法生成骨架）。每次取用时若仍为空则重新尝试。
                function sharedLoaderHtml() {
                    if (!window.__xtjSharedPhotoLoaderHtml && typeof window.__xtjSkeletonCardHtml === 'function') {
                        try { window.__xtjSharedPhotoLoaderHtml = window.__xtjSkeletonCardHtml(true) || ''; } catch (e) {}
                    }
                    return window.__xtjSharedPhotoLoaderHtml || '';
                }
                window.xtjMagicLoadingHtml = function(title, subtitle, variant) {
                    var mode = String(variant || '');
                    if (mode.indexOf('chat') !== -1 || /聊天|消息/.test(String(title || '') + String(subtitle || ''))) {
                        return sharedLoaderHtml();
                    }
                    return originalMagicLoader ? originalMagicLoader.apply(this, arguments) : '';
                };
            })();

            (function installButtonMotionFinal() {
                if (window.__xtjButtonMotionFinalV1) return;
                window.__xtjButtonMotionFinalV1 = true;
                var selector = '.user-filter-btn,.search-toggle,.filter-toggle';
                var gsapCache = false;

                function isDock(target) {
                    return !!(target && target.closest && target.closest('#dockBar, .dock-bar, .dock-tab'));
                }

                document.addEventListener('click', function(event) {
                    if (gsapCache === false) gsapCache = typeof window.gsap !== 'undefined';
                    var target = event.target;
                    if (!target) return;
                    var btn = target.closest(selector);
                    if (!btn) return;
                    if (isDock(btn)) return;

                    if (gsapCache) {
                        var icon = btn.querySelector('svg, img, i');
                        if (icon) {
                            gsap.fromTo(icon, {scale:1}, {scale:1.18, duration:0.16, ease:'back.out(2.5)', clearProps:'scale'});
                        }
                    } else {
                        btn.style.transform = 'scale(0.96)';
                        window.setTimeout(function(){btn.style.transform='';}, 120);
                    }
                }, true);

                var pressedBtn = null;
                function releasePressedBtn(animateBack) {
                    var el = pressedBtn;
                    pressedBtn = null;
                    if (!el) return;
                    if (animateBack) {
                        el.style.transition = 'transform 0.25s cubic-bezier(.34,1.4,.64,1)';
                        el.style.transform = 'scale(1)';
                        window.setTimeout(function(){
                            if (el && pressedBtn !== el) { el.style.transition = ''; el.style.transform = ''; }
                        }, 280);
                    } else {
                        el.style.transform = '';
                        el.style.transition = '';
                    }
                }
                document.addEventListener('pointerdown', function(event) {
                    var target = event.target;
                    if (!target || !target.closest || isDock(target)) return;
                    if (target.closest('button:not(.dock-tab),[role="button"]:not(.dock-tab),.action-btn,.send-btn,.chat-img-btn,.photo-wall-btn,.file-label')) {
                        var btn = target.closest('button,[role="button"],.action-btn,.send-btn,.chat-img-btn,.photo-wall-btn,.file-label');
                        if (!btn || isDock(btn)) return;
                        if (pressedBtn && pressedBtn !== btn) releasePressedBtn(false);
                        pressedBtn = btn;
                        btn.style.transition = 'transform 0.12s ease';
                        btn.style.transform = 'scale(0.96)';
                    }
                }, true);

                window.addEventListener('pointerup', function() {
                    if (pressedBtn) releasePressedBtn(true);
                }, true);

                window.addEventListener('pointercancel', function() {
                    if (pressedBtn) releasePressedBtn(false);
                }, true);
            })();

            renderPostFilterUserLoader = function() {
                return '<div class="xtj-magic-loading" style="display:flex;align-items:center;justify-content:center;min-height:140px;padding:16px 0;"><div class="xtj-loading-skeleton" style="width:100%"><div class="xtj-skeleton-card"><div class="xtj-skeleton-header"><div class="xtj-skeleton-avatar"></div><div class="xtj-skeleton-lines"><div class="xtj-skeleton-line medium"></div><div class="xtj-skeleton-line short"></div></div></div><div class="xtj-skeleton-body"><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line"></div><div class="xtj-skeleton-line short"></div></div></div></div></div>';
            };

            window.openStatDetail = async function(type) {
                if (['posts', 'views', 'likes'].indexOf(type) === -1) return;
                statCurrentType = type;
                var requestId = ++statRequestId;
                var titles = {
                    posts: '总动态',
                    views: '总浏览',
                    likes: '点赞和评论'
                };
                var title = document.getElementById('statModalTitle');
                var body = document.getElementById('statModalBody');
                var modal = document.getElementById('statModal');
                if (title) title.textContent = titles[type] || '统计详情';
                if (modal && !modal.classList.contains('active')) modal.classList.add('active');
                syncHeaderModalBodyLock();
                if (body) body.innerHTML = getXtjLoadingHtml('加载中..', '', 'feed');
                // 全面清除GSAP残留在弹窗上的内联样式，并杀死正在运行的GSAP动画
                var box = modal ? modal.querySelector('.stat-detail-modal') : null;
                if (box) {
                    if (typeof gsap !== 'undefined' && gsap.killTweensOf) {
                        gsap.killTweensOf(box);
                        gsap.set(box, { y: 0, scale: 1, opacity: 1, filter: 'blur(0px)', clearProps: 'filter' });
                    }
                    box.style.transform = ''; box.style.opacity = ''; box.style.filter = '';
                    box.style.translate = ''; box.style.scale = ''; box.style.rotate = '';
                }
                if (modal) {
                    if (typeof gsap !== 'undefined' && gsap.killTweensOf) {
                        gsap.killTweensOf(modal);
                        gsap.set(modal, { backdropFilter: '', backgroundColor: '' });
                    }
                    modal.style.backdropFilter = ''; modal.style.backgroundColor = '';
                }

                var sourcePosts = Array.isArray(feedAllPosts) && feedAllPosts.length ? feedAllPosts : statAllPosts;
                var sourceComments = Array.isArray(feedAllComments) && feedAllComments.length ? feedAllComments : statAllComments;
                var sourceLikes = Array.isArray(feedAllLikes) && feedAllLikes.length ? feedAllLikes : statAllLikes;
                if (statPollTimer) {
                    clearInterval(statPollTimer);
                    statPollTimer = null;
                }

                if (sourcePosts.length || sourceComments.length || sourceLikes.length) {
                    applyStatSnapshot(sourcePosts, sourceComments, sourceLikes, statViewEvents);
                    if (requestId !== statRequestId) return;
                    renderStatByTypeFinal(type);
                    ensureStatDataLoaded(false).then(function(snapshot) {
                        if (!snapshot || !modal || !modal.classList.contains('active') || statCurrentType !== type || requestId !== statRequestId) return;
                        applyStatSnapshot(snapshot.posts, snapshot.comments, snapshot.likes, snapshot.view_events, true);
                        renderStatByTypeFinal(type);
                    }).catch(function() {});
                    return;
                }

                var snapshot = await ensureStatDataLoaded(true);
                if (!modal || !modal.classList.contains('active') || statCurrentType !== type || requestId !== statRequestId) return;
                if (snapshot) {
                    applyStatSnapshot(snapshot.posts, snapshot.comments, snapshot.likes, snapshot.view_events, true);
                    renderStatByTypeFinal(type);
                } else if (body) {
                    body.innerHTML = '<div class="stat-empty">加载失败，请重试</div>';
                }
            };

            var originalInitialLoad = initialLoad;
            initialLoad = async function(skipCache) {
                var usedFastSnapshot = false;
                if (!skipCache) {
                    if (Array.isArray(feedAllPosts) && feedAllPosts.length) {
                        usedFastSnapshot = true;
                        await renderFeed({
                            posts: feedAllPosts,
                            comments: feedAllComments || [],
                            likes: feedAllLikes || []
                        });
                    } else {
                        var cachedFeed = readFeedSnapshotCache();
                        if (cachedFeed && cachedFeed.data) {
                            usedFastSnapshot = hydrateFeedStateFromSnapshot(cachedFeed);
                            if (usedFastSnapshot) {
                                await renderFeed({
                                    posts: feedAllPosts,
                                    comments: feedAllComments,
                                    likes: feedAllLikes
                                });
                            }
                        }
                    }
                }
                queueDeferredStartupTasks();
                if (!usedFastSnapshot || skipCache) {
                    return originalInitialLoad.call(this, skipCache);
                }
                // The snapshot is already on screen. Refresh behind it so the
                // first paint does not wait for another full feed round trip.
                loadFeed(true).catch(function(error) {
                    console.warn('[feed] background refresh failed:', error);
                });
            };
            window.initialLoad = initialLoad;

            var originalLoadAnnouncements = loadAnnouncements;
            loadAnnouncements = async function(forceRefresh) {
                var listEl = document.getElementById('announcementList');
                var cachedAnnouncements = readAnnouncementCache();
                var cacheFresh = !!(cachedAnnouncements && cachedAnnouncements.data && cachedAnnouncements.data.length && Date.now() - cachedAnnouncements.timestamp < ANN_CACHE_DURATION);
                // ★ 2026-09-27 修复（M7：realtime 无参调用被缓存短路，公告推送收不到）：
                //   根因：06 的 subscribeToAnnouncements 回调（06:4092）里是**无参**调用
                //   `loadAnnouncements()`——管理员发布/删除公告后由 realtime 推送触发。但本覆盖
                //   在缓存新鲜时 `if (!forceRefresh) return;` 直接短路，于是这次无参刷新被吃掉，
                //   其他在线客户端在 3 分钟缓存期内收不到公告更新（仅能等缓存过期）。
                //   修法：不改 06（realtime 回调在 06 内），在本函数内用 arguments.length 区分调用来源：
                //     · 无参（arguments.length === 0）＝被动/推送触发 → 视为强制刷新，绕过缓存；
                //     · 显式传参（pageInit 的 loadAnnouncements(false)、发布/删除的 loadAnnouncements(true)）
                //       → 维持原缓存语义：false 走缓存、true 强制。
                //   安全性：无参路径只是多一次网络往返（公告接口轻量），无参调用点集中在 realtime
                //   推送与后台预热（03 的 queueDeferredStartupTasks 无参，多一次请求可接受），
                //   不会造成请求风暴。
                var passiveTriggered = arguments.length === 0;
                if (cacheFresh && !forceRefresh && !passiveTriggered) {
                    announcements = cachedAnnouncements.data;
                    updateAnnouncementBadge();
                    if (listEl && !listEl.children.length) {
                        renderAnnouncementList();
                    }
                    // ★ 修复：缓存新鲜时不再无条件发网络请求（此前 3 分钟缓存只是"内容抢先"，
                    // 每次调用都查库）；发布/删除路径会显式传 forceRefresh=true。
                    return;
                }
                if (cacheFresh && passiveTriggered) {
                    // 先用缓存乐观回填（避免列表短暂空白），再继续走网络拉取最新公告覆盖。
                    announcements = cachedAnnouncements.data;
                    updateAnnouncementBadge();
                    if (listEl && !listEl.children.length) {
                        renderAnnouncementList();
                    }
                }
                try {
                    await originalLoadAnnouncements.apply(this, arguments);
                    writeAnnouncementCache(announcements || []);
                    if (listEl && announcements && announcements.length) {
                        renderAnnouncementList();
                    } else if (listEl && Array.isArray(announcements) && announcements.length === 0 && listEl.children.length) {
                        // ★ 修复：服务端已清空公告时清掉旧列表，避免残留旧公告
                        listEl.innerHTML = '';
                    }
                } catch (e) {
                    if (cachedAnnouncements && cachedAnnouncements.data.length) {
                        announcements = cachedAnnouncements.data;
                        updateAnnouncementBadge();
                        if (listEl) renderAnnouncementList();
                        return;
                    }
                    throw e;
                }
            };
            
            // Add sticky header behavior and class
            var _navHeader = document.querySelector('.posts-nav');
            if (_navHeader) _navHeader.classList.add('sticky-header');
            
            if (_navHeader) _navHeader.classList.remove('hidden-header');
            
        })();
