            function safeRandomUuid() {
                if (window.crypto && typeof window.crypto.randomUUID === 'function') {
                    try { return window.crypto.randomUUID(); } catch (_) {}
                }
                if (window.crypto && typeof window.crypto.getRandomValues === 'function') {
                    var bytes = window.crypto.getRandomValues(new Uint8Array(16));
                    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
                    var hex = Array.from(bytes, function(value) { return value.toString(16).padStart(2, '0'); }).join('');
                    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
                }
                return 'uuid-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
            }

            // ===================== 点赞 =====================
            function getCurrentLikeIdentityValues() {
                var values = [];
                if (deviceId) values.push(String(deviceId));
                if (currentUser) values.push(String(currentUser));
                return Array.from(new Set(values.filter(Boolean)));
            }

            function makeLikeLookupKeys(postId, actorKey, userName) {
                var pid = String(postId || '');
                var keys = [];
                if (actorKey) keys.push(pid + '|' + String(actorKey));
                if (userName) keys.push(pid + '|' + String(userName));
                return Array.from(new Set(keys));
            }

            function isLikeOwnedByCurrentUser(like, postId) {
                if (!like) return false;
                if (postId != null && String(like.post_id || '') !== String(postId)) return false;
                if (like.user_name) return !!currentUser && String(like.user_name) === String(currentUser);
                var actor = String(like.actor_key || '');
                if (!actor) return false;
                return getCurrentLikeIdentityValues().indexOf(actor) >= 0;
            }

            function isPostLikedByCurrentUser(likeUserMap, postId) {
                var keys = makeLikeLookupKeys(postId, currentUser ? null : deviceId, currentUser);
                for (var i = 0; i < keys.length; i++) {
                    if (likeUserMap && likeUserMap[keys[i]]) return true;
                }
                return false;
            }

            function buildLikeButtonContent(liked) {
                return '<svg class="post-like-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/></svg><span class="post-like-label">' + (liked ? '已赞' : '点赞') + '</span>';
            }

            function setLikeButtonState(btn, liked) {
                if (!btn) return;
                btn.classList.toggle('liked', !!liked);
                if (!btn.querySelector('.post-like-icon')) btn.innerHTML = buildLikeButtonContent(liked);
                var label = btn.querySelector('.post-like-label');
                if (label) label.textContent = liked ? '已赞' : '点赞';
                btn.setAttribute('aria-label', liked ? '取消点赞' : '点赞');
                btn.setAttribute('aria-pressed', liked ? 'true' : 'false');
            }

            // ★ 2026-09-27 修复（审计 P10：点赞同步写 localStorage 阻塞主线程）：
            //   根因：updatePostLikeUi 每次点赞都同步 get→JSON.parse→改→JSON.stringify→set
            //   整份 feed 缓存，快速连点时主线程被反复全量序列化打满（卡顿）。
            //   修法：只改写入时机——用 ~400ms 尾沿防抖合并窗口内的多次点赞，
            //   最终只落盘一次；并在页面卸载/隐藏前强制 flush，避免丢数据。
            //   数据结构与语义（parsed.data.likes / timestamp）完全不变。
            var _persistLikesTimer = null;
            var _persistLikesFlushBound = false;
            function _persistFeedLikesCacheNow() {
                try {
                    var raw = window.safeStorage.get(CACHE_KEY);
                    if (!raw) return;
                    var parsed = JSON.parse(raw);
                    if (!parsed || typeof parsed !== 'object') return;
                    if (!parsed.data || typeof parsed.data !== 'object') parsed.data = {};
                    parsed.data.likes = Array.isArray(feedAllLikes) ? feedAllLikes : [];
                    var currentPosts = new Map((feedAllPosts || []).map(function(post) { return [String(post.id), post]; }));
                    if (Array.isArray(parsed.data.posts)) parsed.data.posts = parsed.data.posts.map(function(post) {
                        var latest = currentPosts.get(String(post.id));
                        return latest ? Object.assign({}, post, { like_count: latest.like_count, comment_count: latest.comment_count, liked_by_me: latest.liked_by_me }) : post;
                    });
                    parsed.timestamp = Date.now();
                    window.safeStorage.set(CACHE_KEY, JSON.stringify(parsed));
                } catch (e) {}
            }
            function flushFeedLikesCache() {
                if (_persistLikesTimer) {
                    clearTimeout(_persistLikesTimer);
                    _persistLikesTimer = null;
                }
                _persistFeedLikesCacheNow();
            }
            function persistFeedLikesCache() {
                if (_persistLikesTimer) clearTimeout(_persistLikesTimer);
                _persistLikesTimer = setTimeout(function() {
                    _persistLikesTimer = null;
                    _persistFeedLikesCacheNow();
                }, 400);
                if (!_persistLikesFlushBound) {
                    _persistLikesFlushBound = true;
                    // 页面卸载/切后台前把挂起的写入落盘（pagehide 比 beforeunload 在移动端更可靠）
                    window.addEventListener('pagehide', flushFeedLikesCache);
                    window.addEventListener('beforeunload', flushFeedLikesCache);
                    document.addEventListener('visibilitychange', function() {
                        if (document.visibilityState === 'hidden') flushFeedLikesCache();
                    });
                }
            }
            window.__xtjFlushFeedLikesCache = flushFeedLikesCache;

            function updateLikeStatsText(statsEl, liked) {
                if (!statsEl) return;
                var text = statsEl.textContent || '';
                var match = text.match(/(?:点赞|❤)\s*(\d+)/);
                if (!match) return;
                var current = parseInt(match[1], 10) || 0;
                var next = liked ? current + 1 : Math.max(0, current - 1);
                if (setPostStatCount(statsEl, 'likes', next)) return;
                statsEl.textContent = text.replace(/(点赞|❤)\s*\d+/, '$1 ' + next);
            }

            function updatePostLikeCount(postId, likeCount) {
                var count = Number(likeCount);
                if (window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === String(postId) && Number.isFinite(count)) window.__xtjPostDetailSnapshot.like_count = count;
                if (!Number.isFinite(count) || count < 0) return;
                var pid = String(postId || '');
                (feedAllPosts || []).forEach(function(post) { if (String(post.id) === pid) post.like_count = count; });
                persistFeedLikesCache();
                document.querySelectorAll('.post[data-post-id]').forEach(function(postEl) {
                    if (String(postEl.getAttribute('data-post-id') || '') !== pid) return;
                    var statsEl = postEl.querySelector('.post-stats-text');
                    if (statsEl && !setPostStatCount(statsEl, 'likes', count)) {
                        statsEl.textContent = (statsEl.textContent || '').replace(/(点赞|❤)\s*\d+/, '$1 ' + count);
                    }
                    var detailLikesCount = postEl.querySelector('.post-detail-likes-panel .post-detail-panel-title span');
                    if (detailLikesCount) detailLikesCount.textContent = String(count);
                });
            }

            function getPostLikeButtons(postId) {
                var pid = String(postId || '');
                var buttons = [];
                document.querySelectorAll('.post[data-post-id]').forEach(function(postEl) {
                    if (String(postEl.getAttribute('data-post-id') || '') !== pid) return;
                    var likeBtn = postEl.querySelector('.actions .like-btn');
                    if (likeBtn) buttons.push(likeBtn);
                });
                return buttons;
            }

            function setPostLikePending(postId, pending) {
                getPostLikeButtons(postId).forEach(function(likeBtn) {
                    // Keep the control available so rapid toggles feel immediate while the latest intent syncs.
                    likeBtn.disabled = false;
                    if (pending) likeBtn.setAttribute('aria-busy', 'true');
                    else likeBtn.removeAttribute('aria-busy');
                    if (pending) likeBtn.dataset.likePending = '1';
                    else delete likeBtn.dataset.likePending;
                });
            }

            function updatePostLikeUi(postId, liked, likeRecord) {
                var pid = String(postId || '');
                (feedAllPosts || []).forEach(function(post) {
                    if (String(post.id) !== pid) return;
                    if (typeof post.liked_by_me === 'boolean' && post.liked_by_me !== !!liked && Number.isFinite(post.like_count)) post.like_count = Math.max(0, post.like_count + (liked ? 1 : -1));
                    post.liked_by_me = !!liked;
                });
                var detailPost = window.__xtjPostDetailSnapshot;
                if (detailPost && String(detailPost.id) === pid) {
                    if (typeof detailPost.liked_by_me === 'boolean' && detailPost.liked_by_me !== !!liked && Number.isFinite(Number(detailPost.like_count))) {
                        detailPost.like_count = Math.max(0, Number(detailPost.like_count) + (liked ? 1 : -1));
                    }
                    detailPost.liked_by_me = !!liked;
                    var priorOwn = (window.__xtjPostDetailLikes || []).find(function(row) { return row.user_name === currentUser; });
                    if (priorOwn) detailPost.__ownLikeRecord = priorOwn;
                    window.__xtjPostDetailLikes = (window.__xtjPostDetailLikes || []).filter(function(row) { return row.user_name !== currentUser; });
                    if (liked) window.__xtjPostDetailLikes.unshift(likeRecord && likeRecord.id ? likeRecord : detailPost.__ownLikeRecord || { id: 'local_' + currentUser, post_id: pid, user_name: currentUser, created_at: new Date().toISOString() });
                    if (window.__xtjPatchPostDetailInteractions) window.__xtjPatchPostDetailInteractions(pid);
                }
                if (!Array.isArray(feedAllLikes)) feedAllLikes = [];
                feedAllLikes = feedAllLikes.filter(function(item) {
                    return !isLikeOwnedByCurrentUser(item, pid);
                });
                if (liked) {
                    feedAllLikes.push(likeRecord || {
                        post_id: pid,
                        user_name: currentUser,
                        actor_key: deviceId
                    });
                }
                persistFeedLikesCache();

                document.querySelectorAll('.post[data-post-id]').forEach(function(postEl) {
                    if (String(postEl.getAttribute('data-post-id') || '') !== pid) return;
                    var likeBtn = postEl.querySelector('.actions .like-btn');
                    var statsEl = postEl.querySelector('.post-stats-text');
                    var stateChanged = !!likeBtn && likeBtn.classList.contains('liked') !== !!liked;
                    setLikeButtonState(likeBtn, liked);
                    var alreadyPatchedDetail = !!(detailPost && String(detailPost.id) === pid && postEl.closest && postEl.closest('#postDetailBody'));
                    if (stateChanged && !alreadyPatchedDetail) updateLikeStatsText(statsEl, liked);
                });
            }

            window.__xtjApplyRealtimeLike = function(eventType, row) {
                if (!row || row.id == null || row.post_id == null) return;
                var postId = String(row.post_id);
                if (window.__xtjScheduleEngagementRefresh) window.__xtjScheduleEngagementRefresh(postId);
                var detail = window.__xtjPostDetailSnapshot;
                if (!(feedAllPosts || []).some(function(post) { return String(post && post.id) === postId; }) && !(detail && String(detail.id) === postId)) return;
                // The API response owns the in-flight optimistic update on this device.
                if (likeOperations[postId] && likeOperations[postId].running) return;
                var likes = Array.isArray(feedAllLikes) ? feedAllLikes : (feedAllLikes = []);
                var changed = false;
                var shouldIncrement = false;
                if (eventType === 'INSERT') {
                    if (likes.some(function(item) { return String(item && item.id) === String(row.id); })) return;
                    var sameActorIndex = -1;
                    if (isLikeOwnedByCurrentUser(row, postId)) {
                        sameActorIndex = likes.findIndex(function(item) {
                            return !item.id && isLikeOwnedByCurrentUser(item, postId);
                        });
                    }
                    if (sameActorIndex >= 0) likes.splice(sameActorIndex, 1);
                    else shouldIncrement = true;
                    likes.push(row);
                    changed = true;
                } else if (eventType === 'DELETE') {
                    var before = likes.length;
                    likes = likes.filter(function(item) {
                        if (String(item && item.id) === String(row.id)) return false;
                        if (isLikeOwnedByCurrentUser(row, postId) && isLikeOwnedByCurrentUser(item, postId)) return false;
                        return true;
                    });
                    changed = likes.length !== before;
                    if (!changed) return;
                } else {
                    return;
                }
                feedAllLikes = likes;
                (feedAllPosts || []).forEach(function(post) {
                    if (String(post.id) !== postId) return;
                    if (Number.isFinite(post.like_count) && (eventType === 'DELETE' || shouldIncrement)) post.like_count = Math.max(0, post.like_count + (eventType === 'INSERT' ? 1 : -1));
                    if (isLikeOwnedByCurrentUser(row, postId)) post.liked_by_me = eventType === 'INSERT';
                });
                markFeedInteractionChanged();
                if (detail && String(detail.id) === postId && Number.isFinite(Number(detail.like_count)) && (eventType === 'DELETE' || shouldIncrement)) detail.like_count = Math.max(0, Number(detail.like_count) + (eventType === 'INSERT' ? 1 : -1));
                document.querySelectorAll('.post[data-post-id]').forEach(function(card) {
                    if (String(card.getAttribute('data-post-id') || '') !== postId) return;
                    var stats = card.querySelector('.post-stats-text');
                    if (stats && (eventType === 'DELETE' || shouldIncrement)) updateLikeStatsText(stats, eventType === 'INSERT');
                    var mine = likes.some(function(item) { return isLikeOwnedByCurrentUser(item, postId); });
                    setLikeButtonState(card.querySelector('.actions .like-btn'), mine);
                });
                persistFeedLikesCache();
                scheduleLikeStatRefresh();
                if (typeof updateFeedStats === 'function') updateFeedStats();
            };
            var likeStatRefreshTimer = null;
            function scheduleLikeStatRefresh() {
                var modal = document.getElementById('statModal');
                if (!modal || !modal.classList.contains('active') || statCurrentType !== 'likes') return;
                if (likeStatRefreshTimer) clearTimeout(likeStatRefreshTimer);
                likeStatRefreshTimer = setTimeout(function() {
                    likeStatRefreshTimer = null;
                    refreshStatModal();
                }, 300);
            }

            var likeOperations = Object.create(null);

            function capturePostActionIdentity() {
                return { owner: currentUser, epoch: typeof _authStateEpoch === 'number' ? _authStateEpoch : 0 };
            }
            function postActionIdentityCurrent(identity) {
                return !!identity && identity.owner === currentUser &&
                    identity.epoch === (typeof _authStateEpoch === 'number' ? _authStateEpoch : 0);
            }
            function assertPostActionIdentity(identity) {
                if (!postActionIdentityCurrent(identity)) {
                    var error = new Error('账号已切换，操作已停止');
                    error.code = 'identity_changed';
                    throw error;
                }
            }

            function applyPostLikeIntent(postId, liked, sourceButton) {
                markFeedInteractionChanged();
                updatePostLikeUi(postId, liked, { post_id: postId, user_name: currentUser, actor_key: deviceId });
                updateFeedStats();
                if (liked && sourceButton) createLikeBlossom(sourceButton);
            }

            function flushPostLikeOperation(postId, operation) {
                if (likeOperations[postId] !== operation || !postActionIdentityCurrent(operation.identity)) return Promise.resolve();
                var requestedLiked = operation.desired;
                operation.running = true;
                operation.requested = requestedLiked;
                var normalizedPostId = postId.trim().toLowerCase();
                return window.xtjProtectedFetch('/api/post/like', {
                    method: 'POST',
                    authOwner: operation.identity.owner, authEpoch: operation.identity.epoch,
                    body: JSON.stringify({ post_id: normalizedPostId, liked: requestedLiked })
                }).then(function(likeResponse) {
                    return likeResponse.json().catch(function() { return {}; }).then(function(likeResult) {
                        if (likeOperations[postId] !== operation || !postActionIdentityCurrent(operation.identity)) return;
                        if (!likeResponse.ok || !likeResult.ok || !!likeResult.liked !== requestedLiked) {
                            throw new Error(likeResult.error || 'like_state_sync_failed');
                        }
                        operation.confirmed = requestedLiked;
                        if (likeResult.my_like && operation.desired) updatePostLikeUi(postId, true, likeResult.my_like);
                        var detail = window.__xtjPostDetailSnapshot;
                        if (!requestedLiked && detail && String(detail.id) === String(postId)) delete detail.__ownLikeRecord;
                        markFeedInteractionChanged();
                        // The response describes the sent intent, while the user may already
                        // have reversed it. Keep the count aligned with the visible intent.
                        var intentDelta = Number(operation.desired) - Number(requestedLiked);
                        updatePostLikeCount(postId, Math.max(0, Number(likeResult.like_count) + intentDelta));
                        touchUserSession(false);
                        scheduleLikeStatRefresh();
                        if (currentDockTab === 'profile' && typeof loadProfileActivity === 'function') loadProfileActivity(true);
                        try { if (typeof window.queueBehavior === 'function') window.queueBehavior(requestedLiked ? 'post_like' : 'post_unlike', 'post ' + postId.slice(0, 8)); } catch(e) {}
                        if (operation.desired !== operation.confirmed) return flushPostLikeOperation(postId, operation);
                    });
                }).catch(function(error) {
                    if (likeOperations[postId] !== operation || !postActionIdentityCurrent(operation.identity)) return;
                    console.error(error);
                    if (operation.desired !== operation.confirmed) {
                        applyPostLikeIntent(postId, operation.confirmed);
                        showToast("点赞失败，请重试");
                    }
                    // A failed request must not leave a stale optimistic intent behind.
                    // The next tap is derived from the visible/confirmed state and will
                    // resend that explicit state (the endpoint is idempotent).
                    operation.desired = operation.confirmed;
                    operation.requested = operation.confirmed;
                }).finally(function() {
                    // ★ 修复：无条件复位 running——此前仅当 desired===confirmed 时才删除条目，
                    // 若"请求在途时再点取消 → 第一次成功触发 re-flush → 第二次失败"，条目会永久
                    // 残留在 running=true 状态，此后 toggleLike 不再发起任何请求，点赞态与服务器
                    // 永久失同步（P1）。现在 running 始终复位：状态未同步时下次点击可重新 flush。
                    operation.running = false;
                    if (likeOperations[postId] !== operation) return;
                    if (!postActionIdentityCurrent(operation.identity)) {
                        delete likeOperations[postId];
                        return;
                    }
                    setPostLikePending(postId, false);
                    // ★ 修复（P1 补洞）：re-flush 请求已发出(requested)但响应丢失时，
                    // desired===confirmed 导致条目被删除、UI 与服务器永久失步；
                    // 现在要求 desired 与 requested 都等于 confirmed 才删除条目——
                    // 任一状态不确定时保留条目，用户再点一次即可重新同步。
                    if (likeOperations[postId] === operation &&
                        operation.desired === operation.confirmed &&
                        operation.requested === operation.confirmed) {
                        delete likeOperations[postId];
                    }
                });
            }

            window.toggleLike = function (btn, postId) {
                var ev = window.event;
                if (!currentUser) { if (ev && ev.preventDefault) ev.preventDefault(); showToast("请先登录"); return; }
                if (isUserMuted()) { if (ev && ev.preventDefault) ev.preventDefault(); showToast("您已被禁言，无法点赞"); return; }
                var pid = String(postId || '');
                if (!btn || !pid) { if (ev && ev.preventDefault) ev.preventDefault(); return; }
                var normalizedPostId = pid.trim().toLowerCase();
                if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalizedPostId)) {
                    if (ev && ev.preventDefault) ev.preventDefault();
                    showToast("帖子参数无效");
                    return;
                }
                var operation = likeOperations[pid];
                if (operation && !postActionIdentityCurrent(operation.identity)) {
                    delete likeOperations[pid];
                    operation = null;
                }
                var visibleButton = btn && btn.classList ? btn : getPostLikeButtons(pid)[0];
                var currentLiked = operation ? operation.desired : visibleButton.classList.contains('liked');
                var nextLiked = !currentLiked;
                if (!operation) {
                    operation = { confirmed: currentLiked, desired: currentLiked, running: false, promise: null, identity: capturePostActionIdentity() };
                    likeOperations[pid] = operation;
                }
                operation.desired = nextLiked;
                setPostLikePending(pid, true);
                applyPostLikeIntent(pid, nextLiked, btn);
                if (window.XTJHaptics) window.XTJHaptics.play('impact');
                if (!operation.running) operation.promise = flushPostLikeOperation(pid, operation);
                return operation.promise;
            };

            var likeBlossomSequence = 0;

            function createLikeBlossom(btn) {
                var perfProfile = window.__xtjPerfProfile || 'full';
                if (document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
                    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
                if (!btn || !btn.classList) return;
                if (btn._likeLiteTimer) clearTimeout(btn._likeLiteTimer);
                if (btn._likeLiteFrame != null) {
                    if (window.cancelAnimationFrame) window.cancelAnimationFrame(btn._likeLiteFrame);
                    else clearTimeout(btn._likeLiteFrame);
                }
                btn.classList.remove('like-lite-feedback');
                var startLiteFeedback = function() {
                    btn._likeLiteFrame = null;
                    btn.classList.add('like-lite-feedback');
                    btn._likeLiteTimer = setTimeout(function() {
                        btn._likeLiteTimer = null;
                        btn.classList.remove('like-lite-feedback');
                    }, 240);
                };
                btn._likeLiteFrame = window.requestAnimationFrame
                    ? window.requestAnimationFrame(startLiteFeedback)
                    : setTimeout(startLiteFeedback, 16);
                if (perfProfile === 'lite') return;
                var layer = btn.closest ? btn.closest('.actions') : btn.parentElement;
                if (!layer) return;

                var existing = btn._likeBlossom;
                if (existing) {
                    if (existing.timer) clearTimeout(existing.timer);
                    if (existing.node && existing.node.parentNode) existing.node.remove();
                }

                // 一次性把红心、按钮、容器的几何读完再写样式，避免强制同步重排。
                var heart = btn.querySelector('.post-like-icon') || btn;
                var heartRect = heart.getBoundingClientRect();
                var buttonRect = btn.getBoundingClientRect();
                var layerRect = layer.getBoundingClientRect();
                var centerX = heartRect.width ? heartRect.left + heartRect.width / 2 : buttonRect.left + buttonRect.width / 2;
                var centerY = heartRect.height ? heartRect.top + heartRect.height / 2 : buttonRect.top + buttonRect.height / 2;
                // 红心内部弹簧：1 → 0.84 → 1.24 → 0.96 → 1，只动 transform。
                if (typeof heart.animate === 'function') {
                    var spring = heart.animate([
                        { transform: 'scale(1)' }, { transform: 'scale(0.84)', offset: .18 },
                        { transform: 'scale(1.24)', offset: .48 }, { transform: 'scale(0.96)', offset: .74 },
                        { transform: 'scale(1)' }
                    ], { duration: 380, easing: 'cubic-bezier(.2,.7,.2,1)' });
                    spring.finished.then(function() { spring.cancel(); }, function() {});
                }
                var blossom = document.createElement('span');
                var gradientId = 'xtj-like-blossom-gradient-' + (++likeBlossomSequence);
                blossom.className = 'like-blossom';
                blossom.setAttribute('aria-hidden', 'true');
                blossom.style.left = (centerX - layerRect.left) + 'px';
                blossom.style.top = (centerY - layerRect.top) + 'px';
                blossom.innerHTML = '<svg viewBox="0 0 100 100" focusable="false"><defs><linearGradient id="' + gradientId + '" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffe8f0"/><stop offset=".62" stop-color="#ffb4c8"/><stop offset="1" stop-color="#ff91ad"/></linearGradient></defs><g transform="translate(50 50)"><g transform="rotate(0)"><path d="M0 3 C-13 -2 -19 -16 -13 -28 C-9 -37 -2 -39 0 -31 C2 -39 9 -37 13 -28 C19 -16 13 -2 0 3Z" fill="url(#' + gradientId + ')"/></g><g transform="rotate(72)"><path d="M0 3 C-13 -2 -19 -16 -13 -28 C-9 -37 -2 -39 0 -31 C2 -39 9 -37 13 -28 C19 -16 13 -2 0 3Z" fill="url(#' + gradientId + ')"/></g><g transform="rotate(144)"><path d="M0 3 C-13 -2 -19 -16 -13 -28 C-9 -37 -2 -39 0 -31 C2 -39 9 -37 13 -28 C19 -16 13 -2 0 3Z" fill="url(#' + gradientId + ')"/></g><g transform="rotate(216)"><path d="M0 3 C-13 -2 -19 -16 -13 -28 C-9 -37 -2 -39 0 -31 C2 -39 9 -37 13 -28 C19 -16 13 -2 0 3Z" fill="url(#' + gradientId + ')"/></g><g transform="rotate(288)"><path d="M0 3 C-13 -2 -19 -16 -13 -28 C-9 -37 -2 -39 0 -31 C2 -39 9 -37 13 -28 C19 -16 13 -2 0 3Z" fill="url(#' + gradientId + ')"/></g><circle cx="0" cy="0" r="7.5" fill="#ffd96b"/><circle cx="-2" cy="-1" r="2.2" fill="#fff2ad"/></g></svg>';
                btn.classList.add('like-bloom-origin');
                layer.appendChild(blossom);

                var cleanup = function() {
                    if (btn._likeBlossom && btn._likeBlossom.node === blossom) {
                        if (btn._likeBlossom.timer) clearTimeout(btn._likeBlossom.timer);
                        btn._likeBlossom = null;
                    }
                    if (blossom.parentNode) blossom.remove();
                    btn.classList.remove('like-bloom-origin');
                };
                blossom.addEventListener('animationend', cleanup, { once: true });
                blossom.addEventListener('animationcancel', cleanup, { once: true });
                btn._likeBlossom = {
                    node: blossom,
                    // The compact blossom ends at 480ms; also clean up if animation is cancelled.
                    timer: setTimeout(cleanup, 600)
                };
            }

            // ===================== 帖子操作弹窗 =====================
            const POST_ACTION_MODAL_IDS = ['commentModal', 'delModal'];

            function resetCommentModalState() {
                var input = document.getElementById("commInp");
                var btn = document.getElementById("commBtn");
                activePostId = null;
                if (input) input.value = "";
                if (btn) {
                    btn.disabled = false;
                    if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(btn, "发布评论");
                    else btn.textContent = "发布评论";
                }
            }

            function clearPostActionConfirmOverlay() {
                var overlay = document.getElementById('ppConfirmOverlay');
                var okBtn = document.getElementById('ppConfirmOkBtn');
                if (!overlay) return;
                if (overlay._closeTimer) {
                    clearTimeout(overlay._closeTimer);
                    overlay._closeTimer = null;
                }
                overlay.classList.remove('active');
                overlay.classList.remove('closing');
                overlay.style.opacity = '';
                overlay.style.transition = '';
                overlay.style.pointerEvents = '';
                overlay._ppDeleteOrigin = null;
                window._confirmCallback = null;
                if (okBtn) okBtn.disabled = false;
                var dialog = overlay.querySelector('.pp-confirm-dialog');
                if (dialog) {
                    dialog.style.transition = '';
                    dialog.style.transform = '';
                    dialog.style.opacity = '';
                    dialog.style.transformOrigin = '';
                }
            }

            function isPostActionModalId(id) {
                return POST_ACTION_MODAL_IDS.indexOf(String(id || '')) !== -1;
            }

            function forceClosePostActionModal(id) {
                var el = document.getElementById(id);
                if (el) {
                    el.classList.remove("active");
                    el.classList.remove("closing");
                    el.style.display = '';
                    el.style.pointerEvents = '';
                }
                if (id === 'commentModal') {
                    resetCommentModalState();
                } else if (id === 'delModal') {
                    cleanupDeleteSession({ restoreVisual: true, hideModal: false, resetTarget: true });
                }
            }

            function closeOtherPostActionModals(exceptId) {
                POST_ACTION_MODAL_IDS.forEach(function(id) {
                    if (id !== exceptId) forceClosePostActionModal(id);
                });
                clearPostActionConfirmOverlay();
            }

            function resetPostActionModals() {
                closeOtherPostActionModals('');
            }

            window.openComment = function (postId, replyOpts) {
                // replyOpts: { parentId, parentName, postEl, anchor } —— 回复某条评论时，输入框挂在那条评论下面。
                var reply = replyOpts && replyOpts.parentId ? replyOpts : null;
                if (!currentUser) { showToast("请先登录"); return; }
                if (window.__xtjDeleteInProgress) {
                    if (Date.now() - window.__xtjDeleteStartTime > 12000) {
                        cleanupDeleteSession({ restoreVisual: true, hideModal: true, resetTarget: true });
                    } else {
                        showToast("正在删除中，请稍后..");
                        return;
                    }
                }
                
                var postEl = findBySafePostSelector(postId);
                var detail = document.getElementById('postDetailModal');
                if (detail && detail.classList.contains('active')) { var detailSel = safePostSelector(postId); var detailCard = detailSel && detail.querySelector(detailSel); if (detailCard) postEl = detailCard; }
                if (reply && reply.postEl) postEl = reply.postEl;
                if (!postEl) return;
                
                // 如果已经存在，则收起；点的是同一个目标（同一条评论 / 帖子本身）就只收起，换了目标则继续打开新的
                var existingBox = postEl.querySelector('.inline-comment-box');
                if (existingBox) {
                    existingBox.__xtjClosing = true;
                    existingBox.style.gridTemplateRows = '0fr';
                    existingBox.style.opacity = '0';
                    existingBox.style.marginTop = '0px';
                    setTimeout(() => existingBox.remove(), 300);
                    if ((existingBox.__xtjReplyId || '') === (reply ? String(reply.parentId) : '')) return;
                }
                
                // 移除其他帖子下可能打开的内联输入框，保持界面整洁
                document.querySelectorAll('.inline-comment-box').forEach(function(el) {
                    el.__xtjClosing = true;
                    el.style.gridTemplateRows = '0fr';
                    el.style.opacity = '0';
                    el.style.marginTop = '0px';
                    setTimeout(() => el.remove(), 300);
                });
                
                // 创建内联评论框容器 (带动画)
                var box = document.createElement('div');
                box.className = 'inline-comment-box' + (reply ? ' inline-reply-box' : '');
                box.__xtjReplyId = reply ? String(reply.parentId) : '';
                box.style.display = 'grid';
                box.style.gridTemplateRows = '0fr';
                box.style.opacity = '0';
                box.style.marginTop = '0px';
                box.style.transition = 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)';
                var openingFocus = document.activeElement;
                function revealFocusedComment() {
                    if (!box.isConnected || box.__xtjClosing || document.activeElement !== inp) return;
                    if (document.documentElement.classList.contains('xtj-ios-viewport') && window.__xtjRefreshIOSChatViewport) {
                        window.__xtjRefreshIOSChatViewport({ fitFocus: true });
                        return;
                    }
                    // Native focus cannot see a fixed Dock. Adjust only the local
                    // scroll panel, preserving the surrounding page and modal.
                    var owner = box.parentElement;
                    while (owner && owner !== document.body && !/(auto|scroll)/.test(getComputedStyle(owner).overflowY)) owner = owner.parentElement;
                    if (!owner || owner === document.body) return;
                    var bounds = owner.getBoundingClientRect(), viewport = window.visualViewport;
                    var top = Math.max(bounds.top, viewport ? viewport.offsetTop : 0) + 8;
                    var bottom = Math.min(bounds.bottom, viewport ? viewport.offsetTop + viewport.height : window.innerHeight) - 8;
                    var dock = document.getElementById('dockBar');
                    if (dock && box.closest('.dock-panel') && dock.getClientRects().length) {
                        var dockBounds = dock.getBoundingClientRect(), dockStyle = getComputedStyle(dock);
                        if (dockStyle.visibility !== 'hidden' && Number(dockStyle.opacity) > 0 && dockBounds.top < bottom && dockBounds.bottom > top) bottom = dockBounds.top - 8;
                    }
                    var row = innerWrap.getBoundingClientRect();
                    if (row.bottom > bottom) owner.scrollTop += row.bottom - bottom;
                    else if (row.top < top) owner.scrollTop -= top - row.top;
                }
                function focusRevealedComment() {
                    if (!box.isConnected || box.__xtjClosing) return;
                    var active = document.activeElement;
                    if (active !== openingFocus && active !== document.body && active !== inp) return;
                    try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); }
                    revealFocusedComment();
                }
                box.addEventListener('transitionend', function(event) {
                    if (event.target === box && event.propertyName === 'grid-template-rows' &&
                        document.activeElement === inp) {
                        revealFocusedComment();
                    }
                });
                box.style.background = 'transparent'; // 修复底色不统一的问题
                box.style.borderBottomLeftRadius = '16px';
                box.style.borderBottomRightRadius = '16px';
                
                var gridInner = document.createElement('div');
                gridInner.style.overflow = 'hidden';
                
                var innerWrap = document.createElement('div');
                innerWrap.style.padding = reply ? '0px 0px 6px 0px' : '0px 16px 16px 16px'; // 取消上边距和线，让它自然融入 actions 之下
                innerWrap.style.display = 'flex';
                innerWrap.style.gap = '8px';
                innerWrap.style.alignItems = 'center';
                
                var inp = document.createElement('input');
                inp.type = 'text';
                inp.className = 'inline-comment-inp';
                inp.setAttribute('enterkeyhint', 'send');
                inp.setAttribute('aria-label', reply ? ('回复 ' + (reply.parentName || '') + ' 的评论') : '写评论');
                inp.placeholder = reply ? ('回复 @' + (reply.parentName || '') + '…') : '写下你的想法...';
                inp.style.flex = '1';
                inp.style.minWidth = '0';
                inp.style.minHeight = '44px';
                inp.style.boxSizing = 'border-box';
                inp.style.padding = '8px 12px';
                inp.style.border = '1px solid var(--border)';
                inp.style.borderRadius = '20px';
                inp.style.background = 'var(--bg-secondary)';
                inp.style.outline = 'none';
                inp.style.fontSize = '14px';
                inp.addEventListener('focus', revealFocusedComment);
                
                // ★ @ mention autocomplete
                var mentionDropdown = null;
                var mentionActiveIndex = 0;
                function closeMentionDropdown() {
                    inp.setAttribute('aria-expanded', 'false');
                    inp.removeAttribute('aria-activedescendant');
                    unbindMentionReposition();
                    if (mentionDropdown && mentionDropdown.parentNode) {
                        mentionDropdown.parentNode.removeChild(mentionDropdown);
                    }
                    mentionDropdown = null;
                    mentionActiveIndex = 0;
                }
                // 2026-12-07 P2-4：浮层是 position:fixed，创建后不会跟随输入框。
                // 软键盘弹出（visualViewport resize/scroll）或页面/面板滚动时按帧重定位；
                // 输入框被销毁或不可见时直接收起，避免留下悬空浮层。
                var mentionReposition = null, mentionPlaceFrame = 0;
                function placeMentionDropdown() {
                    if (!mentionDropdown || !mentionDropdown.isConnected) return;
                    if (!inp || !inp.isConnected) { closeMentionDropdown(); return; }
                    var rect = inp.getBoundingClientRect();
                    if (!rect.width && !rect.height) { closeMentionDropdown(); return; }
                    var vpH = (window.visualViewport && window.visualViewport.height) || window.innerHeight || 600;
                    var vpTop = (window.visualViewport && window.visualViewport.offsetTop) || 0;
                    var vpW = (window.visualViewport && window.visualViewport.width) || window.innerWidth || 360;
                    mentionDropdown.style.left = Math.max(8, Math.min(rect.left, vpW - Math.max(rect.width, 180) - 8)) + 'px';
                    mentionDropdown.style.minWidth = Math.min(rect.width, vpW - 16) + 'px';
                    var below = rect.bottom + 4;
                    mentionDropdown.style.top = below + 'px';
                    var ddRect = mentionDropdown.getBoundingClientRect();
                    var above = rect.top - ddRect.height - 4;
                    if (ddRect.height > 0 && below + ddRect.height > vpTop + vpH - 8 && above >= vpTop + 8) {
                        mentionDropdown.style.top = above + 'px';
                    }
                }
                function bindMentionReposition() {
                    if (mentionReposition) return;
                    mentionReposition = function() {
                        if (mentionPlaceFrame) return;
                        mentionPlaceFrame = (window.requestAnimationFrame || setTimeout)(function() {
                            mentionPlaceFrame = 0;
                            placeMentionDropdown();
                        }, 16);
                    };
                    window.addEventListener('scroll', mentionReposition, { passive: true, capture: true });
                    window.addEventListener('resize', mentionReposition, { passive: true });
                    if (window.visualViewport) {
                        window.visualViewport.addEventListener('resize', mentionReposition);
                        window.visualViewport.addEventListener('scroll', mentionReposition);
                    }
                }
                function unbindMentionReposition() {
                    if (mentionPlaceFrame) {
                        try { (window.cancelAnimationFrame || clearTimeout)(mentionPlaceFrame); } catch (_) {}
                        mentionPlaceFrame = 0;
                    }
                    if (!mentionReposition) return;
                    window.removeEventListener('scroll', mentionReposition, true);
                    window.removeEventListener('resize', mentionReposition);
                    if (window.visualViewport) {
                        window.visualViewport.removeEventListener('resize', mentionReposition);
                        window.visualViewport.removeEventListener('scroll', mentionReposition);
                    }
                    mentionReposition = null;
                }
                function insertMentionAtCursor(inp, mentionText) {
                    var start = inp.selectionStart || 0;
                    var text = inp.value;
                    // 找到光标前最近的 @ 位置
                    var atPos = -1;
                    for (var i = start - 1; i >= 0; i--) {
                        if (text[i] === '@' || text[i] === '＠') {
                            // ★ 2026-11-02：@ 不再要求出现在开头/空格后。
                            //   中文输入没有空格，句尾接 "@小猫" 是常态，旧判断会整段失配，
                            //   导致只有开头 @ 才能唤起候选框。误判由下面的前缀匹配兜底。
                            atPos = i;
                            break;
                        }
                    }
                    if (atPos >= 0) {
                        var before = text.slice(0, atPos);
                        var after = text.slice(start);
                        inp.value = before + mentionText + after;
                        var newCursor = atPos + mentionText.length;
                        inp.setSelectionRange(newCursor, newCursor);
                    }
                    closeMentionDropdown();
                    inp.focus();
                }
                function showMentionDropdown(inp) {
                    var start = inp.selectionStart || 0;
                    var text = inp.value;
                    // 查找光标前最近的 @
                    var atPos = -1;
                    for (var i = start - 1; i >= 0; i--) {
                        if (text[i] === '@' || text[i] === '＠') {
                            // 任意位置都能唤起候选（中文语句里 @ 前后通常没有空格）
                            atPos = i;
                            break;
                        }
                    }
                    if (atPos < 0) { closeMentionDropdown(); return; }
                    // 检查 @ 后面是否已经有非空内容（排除空格）
                    var afterAt = text.slice(atPos + 1, start);
                    if (afterAt.length > 0 && !/^\s*$/.test(afterAt)) {
                        // 用户已经开始输入了，检查是否匹配"小猫"的前缀
                        if (!'小猫'.startsWith(afterAt) && !'小猫'.includes(afterAt)) {
                            closeMentionDropdown(); return;
                        }
                    }
                    closeMentionDropdown();
                    mentionDropdown = document.createElement('div');
                    mentionDropdown.className = 'mention-dropdown';
                    mentionDropdown.setAttribute('role', 'listbox');
                    mentionDropdown.setAttribute('aria-label', '提及候选');
                    mentionDropdown.innerHTML = 
                        '<div class="mention-item mention-active" role="option" aria-selected="true" id="mention-cat-ai" data-insert="@小猫 ">' +
                        '<span class="mention-avatar">🐱</span>' +
                        '<span class="mention-name">小猫</span>' +
                        '<span class="mention-badge">AI</span>' +
                        '<span class="mention-desc">犀利毒舌回复</span>' +
                        '</div>';
                    mentionActiveIndex = 0;
                    mentionDropdown.style.position = 'fixed';
                    mentionDropdown.style.zIndex = '99999';
                    document.body.appendChild(mentionDropdown);
                    // 定位在输入框下方；若超出可视视口（含软键盘高度）则翻转到输入框上方；
                    // 之后软键盘 / 滚动变化时按帧重定位。
                    placeMentionDropdown();
                    bindMentionReposition();
                    // 点击选中
                    mentionDropdown.addEventListener('click', function(e) {
                        var item = e.target.closest('.mention-item');
                        if (item) {
                            insertMentionAtCursor(inp, item.getAttribute('data-insert'));
                        }
                    });
                    // 触摸支持（阻止穿透点击底层元素）
                    mentionDropdown.addEventListener('touchend', function(e) {
                        var item = e.target.closest('.mention-item');
                        if (item) {
                            e.preventDefault();
                            e.stopPropagation();
                            insertMentionAtCursor(inp, item.getAttribute('data-insert'));
                        }
                    });
                    // 设置 aria-expanded
                    inp.setAttribute('aria-expanded', 'true');
                    inp.setAttribute('role', 'combobox');
                    inp.setAttribute('aria-activedescendant', 'mention-cat-ai');
                }
                function updateMentionActive(delta) {
                    if (!mentionDropdown) return;
                    var items = mentionDropdown.querySelectorAll('.mention-item');
                    if (!items.length) return;
                    items[mentionActiveIndex].classList.remove('mention-active');
                    items[mentionActiveIndex].setAttribute('aria-selected', 'false');
                    mentionActiveIndex = (mentionActiveIndex + delta + items.length) % items.length;
                    items[mentionActiveIndex].classList.add('mention-active');
                    items[mentionActiveIndex].setAttribute('aria-selected', 'true');
                    inp.setAttribute('aria-activedescendant', items[mentionActiveIndex].id || '');
                }
                inp.addEventListener('input', function(e) {
                    if (e.isComposing) { closeMentionDropdown(); return; }
                    showMentionDropdown(inp);
                });
                inp.addEventListener('keydown', function(e) {
                    if (e.isComposing || e.keyCode === 229) return;
                    // ★ 统一 keydown 处理器：mention dropdown 优先
                    if (mentionDropdown) {
                        if (e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); updateMentionActive(1); return; }
                        if (e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); updateMentionActive(-1); return; }
                        if (e.key === 'Enter' || e.key === 'Tab') {
                            e.preventDefault();
                            e.stopPropagation();
                            e.stopImmediatePropagation();
                            var items = mentionDropdown.querySelectorAll('.mention-item');
                            if (items[mentionActiveIndex]) {
                                insertMentionAtCursor(inp, items[mentionActiveIndex].getAttribute('data-insert'));
                            }
                            return;
                        }
                        if (e.key === 'Escape') { e.preventDefault(); closeMentionDropdown(); return; }
                    }
                    // ★ 没有 mention dropdown 时，Enter 发送评论
                    if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
                        e.preventDefault();
                        e.stopPropagation();
                        btn.click();
                    }
                });
                inp.addEventListener('click', function() {
                    showMentionDropdown(inp);
                });
                // 全局关闭（使用命名函数，注释框销毁时移除）
                var _mentionGlobalClick = function(e) {
                    if (mentionDropdown && e.target !== inp && !mentionDropdown.contains(e.target)) {
                        closeMentionDropdown();
                    }
                };
                document.addEventListener('click', _mentionGlobalClick, true);
                // ★ 修复：监听器泄漏。feed 重渲染会直接替换 #feed.innerHTML，正在
                // 展开的 .inline-comment-box 被整体丢弃，不会触发 box.remove()，导致
                // document 级 capture 点击监听反复累积。这里把清理函数登记到全局
                // 注册表，渲染 feed 前统一执行（见 renderFeed* 入口）。
                window.__xtjMentionCleanups = window.__xtjMentionCleanups || [];
                var _mentionCleanup = function() {
                    closeMentionDropdown();
                    document.removeEventListener('click', _mentionGlobalClick, true);
                };
                window.__xtjMentionCleanups.push(_mentionCleanup);
                box.__xtjMentionCleanup = _mentionCleanup;
                if (!window.__xtjRunMentionCleanups) {
                    window.__xtjRunMentionCleanups = function(preserved) {
                        var _arr = window.__xtjMentionCleanups || [];
                        var retained = [];
                        for (var _ci = 0; _ci < _arr.length; _ci++) {
                            if (preserved && preserved.has(_arr[_ci])) retained.push(_arr[_ci]);
                            else { try { _arr[_ci](); } catch (_ce) {} }
                        }
                        window.__xtjMentionCleanups = retained;
                    };
                }
                // 帖子关闭或重绘时关闭 + 移除全局监听器
                var _origBoxRemove = box.remove;
                box.remove = function() {
                    closeMentionDropdown();
                    _mentionCleanup();
                    var _ri = window.__xtjMentionCleanups ? window.__xtjMentionCleanups.indexOf(_mentionCleanup) : -1;
                    if (_ri !== -1) window.__xtjMentionCleanups.splice(_ri, 1);
                    _origBoxRemove.call(box);
                };
                
                var btn = document.createElement('button');
                btn.type = 'button';
                btn.className = 'btn-sm btn-primary';
                btn.textContent = '发送';
                btn.style.flexShrink = '0';
                btn.style.whiteSpace = 'nowrap';
                btn.style.minHeight = '44px';
                btn.style.borderRadius = '20px';
                btn.style.padding = '6px 14px';
                if (window.XTJHaptics && typeof window.XTJHaptics.attach === 'function') window.XTJHaptics.attach(btn);
                // The key belongs to a logical submit, including retries after an
                // uncertain response. Keep it with the preserved comment draft.
                var commentAttempt = null;
                function newCommentRequestId() {
                    if (typeof safeRandomUuid === 'function') return safeRandomUuid();
                    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
                    var bytes = window.crypto.getRandomValues(new Uint8Array(16));
                    bytes[6] = (bytes[6] & 15) | 64; bytes[8] = (bytes[8] & 63) | 128;
                    var hex = Array.from(bytes, function(value) { return value.toString(16).padStart(2, '0'); }).join('');
                    return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
                }
                
                btn.onclick = async function(ev) {
                    if (btn.disabled) { if (ev && ev.preventDefault) ev.preventDefault(); return; }
                    if (!currentUser) { if (ev && ev.preventDefault) ev.preventDefault(); showToast("请先登录"); return; }
                    var identity = capturePostActionIdentity();
                    if (isUserMuted()) { if (ev && ev.preventDefault) ev.preventDefault(); showToast("您已被禁言，无法发表评论"); return; }
                    var content = inp.value.trim();
                    if (!content) { if (ev && ev.preventDefault) ev.preventDefault(); showToast("请输入评论内容"); return; }
                    // ★ 2026-09-27 修复（审计 P8-①：评论内容无长度上限）：
                    //   与服务端 /api/post/comment 的 content.length > 5000 限制保持一致，
                    //   提前拦截既避免无谓请求，也给用户及时反馈（服务端仍会二次校验）。
                    if (content.length > 5000) { if (ev && ev.preventDefault) ev.preventDefault(); showToast("评论内容不能超过5000字"); return; }
                    var targetPostId = String(postId || '').trim().toLowerCase();
                    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(targetPostId)) {
                        if (ev && ev.preventDefault) ev.preventDefault();
                        showToast("帖子参数无效");
                        return;
                    }
                    if (!commentAttempt || commentAttempt.content !== content || commentAttempt.owner !== identity.owner || commentAttempt.epoch !== identity.epoch) {
                        commentAttempt = { content: content, owner: identity.owner, epoch: identity.epoch, id: newCommentRequestId() };
                    }
                    
                    btn.disabled = true;
                    if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(btn, "发送中..");
                    else btn.textContent = "发送中..";
                    
                    const controller = new AbortController();
                    const timeoutId = setTimeout(() => controller.abort(), 15000);
                    try {
                        var commentRequest = { post_id: targetPostId, content: content, client_request_id: commentAttempt.id };
                        if (reply) commentRequest.parent_comment_id = String(reply.parentId); // 回复时才带，普通评论的请求体保持原样
                        const response = await window.xtjProtectedFetch('/api/post/comment', {
                            authOwner: identity.owner, authEpoch: identity.epoch,
                            signal: controller.signal,
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify(commentRequest)
                        });
                        const result = await response.json().catch(function() { return {}; });
                        if (!postActionIdentityCurrent(identity)) return;
                        if (!response.ok || !result.ok) throw new Error(result.error || '评论失败');
                        
                        touchUserSession(false);
                        showToast(reply ? "回复成功" : "评论成功");
                        if (window.XTJHaptics) window.XTJHaptics.play('success');
                        box.__xtjClosing = true;
                        box.style.gridTemplateRows = '0fr';
                        box.style.opacity = '0';
                        box.style.marginTop = '0px';
                        setTimeout(() => box.remove(), 300);
                        
                        var scrollEl = document.getElementById('panelPosts');
                        var savedScroll = scrollEl ? scrollEl.scrollTop : 0;
                        var insertedComment = result.data && String(result.data.post_id) === targetPostId ? result.data : null;
                        
                        if (insertedComment) {
                            var alreadyKnown = (feedAllComments || []).some(function(item) { return String(item.id) === String(insertedComment.id); });
                            markFeedInteractionChanged();
                            feedAllComments = (feedAllComments || []).filter(function(item) {
                                return !(item && item.id != null && String(item.id) === String(insertedComment.id));
                            }).concat([insertedComment]);
                            (feedAllPosts || []).forEach(function(post) {
                                if (String(post.id) !== targetPostId) return;
                                if (Number.isFinite(result.comment_count)) post.comment_count = result.comment_count;
                                else if (!alreadyKnown && Number.isFinite(post.comment_count)) post.comment_count++;
                            });
                            commentAttempt = null;
                            if (window.__xtjApplyPostDetailComment) window.__xtjApplyPostDetailComment('INSERT', Object.assign({}, insertedComment, { comment_count: result.comment_count }));
                            writeFeedCacheSnapshot();
                            if (typeof window.__xtjSchedulePostCardPatch === 'function') {
                                window.__xtjSchedulePostCardPatch(targetPostId);
                            }
                        } else {
                            await loadFeed(true);
                        }
                        
                        if (!postActionIdentityCurrent(identity)) return;
                        requestAnimationFrame(function() {
                            if (!postActionIdentityCurrent(identity)) return;
                            var p = document.getElementById('panelPosts');
                            if (p && savedScroll > 0) p.scrollTop = savedScroll;
                            var newEl = findBySafePostSelector(targetPostId);
                            if (newEl) newEl.classList.add('visible');
                        });
                        loadProfileActivity(true).catch(function(eProfile) {
                            // ★ 2026-09-27 修复（审计 P8-③）：loadProfileActivity 返回 Promise，
                            //   此前不接 await/catch，抛错会成为未处理的 rejection（静默）。
                            //   评论已发布成功，个人页刷新失败不影响主流程，仅告警不阻断。
                            console.warn('[comment] loadProfileActivity refresh failed', eProfile);
                        });
                        
                        // 小猫 AI 自动回复轮询
                        // Phase 3-P0-1: 修复 @小猫 正则。原 lookahead (?=\s|$|[^\w\u4e00-\u9fa5]) 要求
                        // 小猫后跟非汉字字符，导致 @小猫帮我看看 不匹配（"帮"是汉字）。
                        // 改为负向断言 (?![猫])：仅排除 小猫咪，@小猫帮我看看 可匹配。
                        if (content && insertedComment && (/[@＠]小猫(?![猫咪])/.test(content) || (reply && reply.parentIsAi))) {
                            pollCatAiReply(insertedComment.id, targetPostId);
                        }
                    } catch (e) {
                        if (!postActionIdentityCurrent(identity)) return;
                        showToast("评论失败: " + (e.message || "未知错误"));
                        btn.disabled = false;
                        if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(btn, '发送');
                        else btn.textContent = '发送';
                    } finally {
                        // ★ 2026-09-27 修复（审计 P8-②：失败路径未 clearTimeout(15s)）：
                        //   此前仅成功路径 clearTimeout，请求失败/抛错时定时器仍挂着 15s，
                        //   虽 abort 后无实际影响，但属泄漏。统一在 finally 清理，幂等安全。
                        clearTimeout(timeoutId);
                    }
                };

                // ★ 不再使用独立的 inp.onkeydown，统一由 addEventListener 处理
                
                innerWrap.appendChild(inp);
                innerWrap.appendChild(btn);
                gridInner.appendChild(innerWrap);
                box.appendChild(gridInner);
                
                var actionsEl = postEl.querySelector('.actions');
                var replyRow = reply && reply.anchor ? Array.prototype.find.call(reply.anchor.children, function(child) { return child.classList && child.classList.contains('comment-row'); }) : null;
                if (replyRow) {
                    // 回复框紧跟在被回复评论那一行下面（该评论自己的回复列表之前）
                    replyRow.insertAdjacentElement('afterend', box);
                } else if (actionsEl) {
                    actionsEl.parentNode.insertBefore(box, actionsEl.nextSibling);
                } else {
                    postEl.appendChild(box);
                }
                
                // 2026-12-06 帖子板块 P0-4：iOS 只在用户手势的同步回合里允许弹键盘。
                // 原来等展开动画播完（~330ms）才 focus()，早就脱离手势窗口 → iPhone 要点两次才出键盘。
                try {
                    var _isTouch = window.matchMedia && window.matchMedia('(hover: none) and (pointer: coarse)').matches;
                    if (_isTouch) { try { inp.focus({ preventScroll: true }); } catch (_) { inp.focus(); } }
                } catch (_) {}
                // 触发展开动画
                requestAnimationFrame(() => {
                    requestAnimationFrame(() => {
                        box.style.gridTemplateRows = '1fr';
                        box.style.opacity = '1';
                        box.style.marginTop = '8px';
                        // 回复框一展开页面会被顶着滚动（键盘也会弹出）：稍后核对一下帖子里的图片都在加载，别停在空白。
                        setTimeout(function() { if (typeof window.xtjRecheckPostImages === 'function') window.xtjRecheckPostImages(); }, 450);
                        if (typeof box.getAnimations === 'function') {
                            Promise.all(box.getAnimations().map(function(animation) { return animation.finished.catch(function() {}); })).then(focusRevealedComment);
                        } else {
                            setTimeout(focusRevealedComment, 300);
                        }
                    });
                });
            };

            // 评论行上的「回复」按钮：找到这条评论、所属帖子，把回复框挂在这条评论下面。
            window.openCommentReply = function(btn) {
                var item = btn && btn.closest ? btn.closest('.comment-item') : null;
                if (!item) return;
                var postId = btn.getAttribute('data-post-id') || '';
                var holder = item.closest('.post[data-post-id]') || document.getElementById('postDetailBody');
                window.openComment(postId, {
                    parentId: item.getAttribute('data-comment-id'),
                    parentName: item.getAttribute('data-user-name') || '',
                    // 回复小猫的评论：不用再 @ 它，它也会接着回。
                    parentIsAi: item.classList.contains('cat-ai-comment'),
                    postEl: holder, anchor: item
                });
            };
            // 评论区整块重绘（实时新评论、翻页）会丢掉正在写的回复框。重绘前摘下来，重绘后挂回同一条评论下面。
            function detachReplyBox(root) {
                var box = root && root.querySelector ? root.querySelector('.inline-reply-box') : null;
                if (!box || !box.parentNode) return null;
                var input = box.querySelector('.inline-comment-inp');
                var hadFocus = !!input && document.activeElement === input;
                box.parentNode.removeChild(box); // 不用 box.remove()：它被改写为会清理提及下拉的监听器
                return { box: box, id: box.__xtjReplyId, hadFocus: hadFocus };
            }
            function reattachReplyBox(root, kept) {
                if (!kept) return;
                var items = root.querySelectorAll('.comment-item[data-comment-id]');
                var item = Array.prototype.find.call(items, function(node) { return node.getAttribute('data-comment-id') === kept.id; });
                var row = item && Array.prototype.find.call(item.children, function(child) { return child.classList && child.classList.contains('comment-row'); });
                if (!row) { kept.box.remove(); return; } // 被回复的评论已不存在
                row.insertAdjacentElement('afterend', kept.box);
                var input = kept.box.querySelector('.inline-comment-inp');
                if (kept.hadFocus && input) { try { input.focus({ preventScroll: true }); } catch (_) { input.focus(); } }
            }
            window.__xtjDetachReplyBox = detachReplyBox;
            window.__xtjReattachReplyBox = reattachReplyBox;

            // ===================== 删除帖子 =====================
            // 用 window 挂载，确保不同 IIFE 共享
            if (typeof window.__xtjDeleteInProgress === 'undefined') window.__xtjDeleteInProgress = false;
            if (typeof window.__xtjDeleteStartTime === 'undefined') window.__xtjDeleteStartTime = 0;
            if (!window.__xtjDeleteSession) {
                window.__xtjDeleteSession = {
                    timeoutId: null,
                    postId: null,
                    ownerKey: null,
                    postEl: null,
                    originalOpacity: '',
                    originalPointerEvents: '',
                    originalFilter: ''
                };
            }
            function getDeleteSession() {
                return window.__xtjDeleteSession;
            }
            function restoreDeleteTargetVisual() {
                var session = getDeleteSession();
                if (!session.postEl) return;
                try { session.postEl.style.opacity = session.originalOpacity || ''; } catch (e) {}
                try { session.postEl.style.pointerEvents = session.originalPointerEvents || ''; } catch (e) {}
                try { session.postEl.style.filter = session.originalFilter || ''; } catch (e) {}
                session.postEl = null;
                session.originalOpacity = '';
                session.originalPointerEvents = '';
                session.originalFilter = '';
            }
            function resetDeleteButtonState() {
                var btn = document.getElementById("delBtn");
                if (!btn) return;
                try { btn.disabled = false; } catch (e) {}
                try { btn.textContent = "确认删除"; } catch (e) {}
            }
            function cleanupDeleteSession(options) {
                var opts = options || {};
                var session = getDeleteSession();
                // ★ 修复：取消/清理即标记 cancelled，在途删除请求成功回调据此不再执行乐观删除
                session.cancelled = true;
                if (session.timeoutId) {
                    clearTimeout(session.timeoutId);
                    session.timeoutId = null;
                }
                if (opts.restoreVisual !== false) {
                    restoreDeleteTargetVisual();
                } else {
                    session.postEl = null;
                    session.originalOpacity = '';
                    session.originalPointerEvents = '';
                    session.originalFilter = '';
                }
                if (opts.hideModal !== false) {
                    var modalEl = document.getElementById("delModal");
                    if (modalEl) modalEl.classList.remove("active");
                }
                if (opts.resetTarget !== false) {
                    delPostId = null;
                    delOwnerKey = null;
                    session.postId = null;
                    session.ownerKey = null;
                }
                resetDeleteButtonState();
                window.__xtjDeleteInProgress = false;
                window.__xtjDeleteStartTime = 0;
                if (opts.toast && typeof showToast === 'function') {
                    showToast(opts.toast);
                }
            }
            // ★ 2026-09-27 修复（审计 P12：id 未校验就拼进 querySelector）：
            //   根因：多处直接把 postId 拼进 `.post[data-post-id="' + id + '"]` 选择器，
            //   非法字符（引号/方括号/控制字符等）会抛 SyntaxError，或命中错误元素。
            //   修法：统一走 safePostSelector 生成选择器——优先 CSS.escape（旧浏览器可能
            //   缺失，带 try/catch），否则退化为手工转义引号/反斜杠/控制符（与 03 中
            //   既有写法保持一致）。返回 null 时调用方应跳过查询，避免抛错。
            function escapeCssIdent(value) {
                var s = String(value == null ? '' : value);
                if (window.CSS && typeof window.CSS.escape === 'function') {
                    try { return window.CSS.escape(s); } catch (_) { /* 落到手工转义 */ }
                }
                return s.replace(/["\\\x00-\x1f\x7f]/g, function(ch) {
                    return '\\' + ch;
                });
            }
            function safePostSelector(postId) {
                var raw = String(postId == null ? '' : postId);
                if (!raw) return null;
                return '.post[data-post-id="' + escapeCssIdent(raw) + '"]';
            }
            function findBySafePostSelector(postId) {
                var sel = safePostSelector(postId);
                return sel ? document.querySelector(sel) : null;
            }
            function syncPostCommentCount(postId) {
                var id = String(postId);
                var post = (feedAllPosts || []).find(function(row) { return String(row.id) === id; });
                if (!post) return;
                var previewCount = (feedAllComments || []).filter(function(row) { return String(row.post_id) === id; }).length;
                var currentCount = Number(post.comment_count);
                if (!(Number.isFinite(currentCount) && previewCount < currentCount)) post.comment_count = previewCount;
                try { schedulePostCardPatch(postId); } catch (_) {}
            }
            function findPostCardElement(postId) {
                return findBySafePostSelector(postId);
            }
            var deletedPostIds = new Set();
            function adjustKnownPostTotal(delta) {
                var known = Number(window._xtjTotalPostCount);
                if (!Number.isFinite(known) || known < 0) return;
                window._xtjTotalPostCount = Math.max(0, known + delta);
            }
            function removeDeletedPostFromFeed(postId) {
                var id = String(postId);
                var firstConfirmation = !deletedPostIds.has(id);
                deletedPostIds.add(id);
                if (postInfoCache && Object.prototype.hasOwnProperty.call(postInfoCache, id)) {
                    delete postInfoCache[id];
                }
                if (!Array.isArray(feedAllPosts)) {
                    if (firstConfirmation) adjustKnownPostTotal(-1);
                    return;
                }
                feedAllPosts = feedAllPosts.filter(function(post) {
                    return String(post.id) !== id;
                });
                feedAllComments = (feedAllComments || []).filter(function(row) { return String(row && row.post_id) !== id; });
                feedAllLikes = (feedAllLikes || []).filter(function(row) { return String(row && row.post_id) !== id; });
                if (firstConfirmation) adjustKnownPostTotal(-1);
            }
            function finishDeletedPostElement(el) {
                var finishFlip = typeof captureFeedFlip === 'function' ? captureFeedFlip() : null;
                try { if (el && el.parentNode) el.remove(); } catch (e) {}
                if (finishFlip) finishFlip(el);
                noteFeedEmptyAfterRemoval();
            }
            function noteFeedEmptyAfterRemoval() {
                var feed = document.getElementById('feed');
                if (!feed || countFeedDomPosts(feed) > 0) return;
                if ((Number(window._xtjFeedDomTrimmed) || 0) > 0) {
                    restoreTrimmedFeedPosts(true);
                    if (countFeedDomPosts(feed) > 0) return;
                }
                var filtered = getFilteredPosts(feedAllPosts || [], feedAllComments || []);
                if (filtered.length) return;
                var noMore = document.getElementById('feedNoMore');
                if (noMore && noMore.parentNode) noMore.parentNode.removeChild(noMore);
                for (var i = 0; i < feed.children.length; i++) {
                    var child = feed.children[i];
                    if (child.classList && child.classList.contains('loading') && !child.id) return;
                }
                var state = getPostSearchState();
                var hasFilters = !!(state.keyword || state.user || state.startDate || state.endDate || state.onlyMine || (state.visibility && state.visibility !== 'all'));
                var placeholder = document.createElement('div');
                placeholder.className = 'loading';
                placeholder.textContent = hasFilters ? '暂无匹配的帖子' : '快去发布第一条动态吧~';
                var sentinel = document.getElementById('feedSentinel');
                feed.insertBefore(placeholder, sentinel || null);
            }
            async function confirmPostDeleteStatus(postId, identity) {
                identity = identity || capturePostActionIdentity();
                var controller = typeof AbortController === 'function' ? new AbortController() : null;
                var statusTimeoutMs = Number(window.__xtjPostDeleteStatusTimeoutMs) > 0 ? Number(window.__xtjPostDeleteStatusTimeoutMs) : 8000;
                var timer = setTimeout(function() { if (controller) controller.abort(); }, statusTimeoutMs);
                try {
                    var response = await window.xtjProtectedFetch('/api/post/delete-status', {
                        method: 'POST', authOwner: identity.owner, authEpoch: identity.epoch,
                        body: JSON.stringify({ post_id: postId }),
                        signal: controller ? controller.signal : undefined
                    });
                    var result = await response.json().catch(function() { return {}; });
                    if (!postActionIdentityCurrent(identity)) return { confirmed: false };
                    if (!response.ok || !result.ok) return { confirmed: false };
                    return { confirmed: true, deleted: result.deleted === true && result.exists === false };
                } catch (_) {
                    return { confirmed: false };
                } finally {
                    clearTimeout(timer);
                }
            }
            // 快速本地检查帖子是否存在（不依赖网络，避免二次超时）
            function quickPostExistsCheck(postId) {
                try {
                    var allPosts = normalizePosts(feedAllPosts);
                    var found = allPosts.find(function(p) { return String(p.id) === String(postId); });
                    if (found) return 'exists';
                    // 如果本地feed中已不存在，视为已删除
                    return 'deleted';
                } catch (_) {
                    return 'unknown';
                }
            }
            // E-H4: 写操作（删帖/置顶/改可见性/发布）成功后，v8 由 clearFeedCache()
            // 清掉，但 early-feed 的 v1 缓存（7 天）不受影响，下次回访服务器慢时
            // 已删/已私密的旧帖子会从 v1 里再画出来。写操作走这里同时清 v1；
            // 7 天离线兜底本身不动，搜索/筛选切换仍只清 v8。
            function clearEarlyFeedCacheV1() {
                if (typeof window.__xtjClearEarlyFeedCache === 'function') { try { window.__xtjClearEarlyFeedCache(); } catch (e) {} }
                else { try { localStorage.removeItem('xtj_feed_cache_v1'); } catch (e) {} }
            }
            function invalidateFeedCaches() {
                if (typeof clearFeedCache === 'function') { try { clearFeedCache(); } catch (e) {} }
                clearEarlyFeedCacheV1();
            }
            function resolveDeletedPostAuthor(postId) {
                try {
                    var pidStr = String(postId || '');
                    var cachedInfo = postInfoCache && postInfoCache[pidStr];
                    if (cachedInfo && cachedInfo.user_name) return String(cachedInfo.user_name);
                    if (Array.isArray(feedAllPosts)) {
                        var hit = feedAllPosts.find(function(p) { return p && String(p.id) === pidStr; });
                        if (hit && hit.user_name) return String(hit.user_name);
                    }
                    if (window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === pidStr) {
                        return String(window.__xtjPostDetailSnapshot.user_name || '');
                    }
                } catch (_) {}
                return '';
            }
            function applyConfirmedPostDeletion(postId, session) {
                var deletedAuthor = resolveDeletedPostAuthor(postId);
                removeDeletedPostFromFeed(postId);
                if (typeof window.__xtjRemoveAuthorPost === 'function') window.__xtjRemoveAuthorPost(postId, deletedAuthor);
                if (String(window.__xtjPostDetailCurrentId || '') === String(postId) && typeof window.closeModal === 'function') window.closeModal('postDetailModal');
                invalidateFeedCaches();

                // 删除只过渡合成属性，完成后一次移除节点，避免连续重算整张卡片的布局。
                // P-06 修复：若删除在途关闭过 #delModal，session.postEl 已被清空，按 postId 回查卡片 DOM。
                var el = (session && session.postEl && session.postEl.parentNode) ? session.postEl : findPostCardElement(postId);
                if (el && el.parentNode) {
                    var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
                    if (reducedMotion) {
                        finishDeletedPostElement(el);
                    } else {
                        el.style.transition = 'opacity 180ms ease, transform 180ms cubic-bezier(.2,.7,.25,1)';
                        el.style.opacity = '0';
                        el.style.transform = 'translate3d(0,-6px,0) scale(.99)';
                        el.style.pointerEvents = 'none';
                        var onTransitionEnd = function() {
                            el.removeEventListener('transitionend', onTransitionEnd);
                            finishDeletedPostElement(el);
                        };
                        el.addEventListener('transitionend', onTransitionEnd);
                        // 兜底：transitionend 在后台标签页可能不会触发。
                        setTimeout(function() { finishDeletedPostElement(el); }, 220);
                    }
                } else {
                    noteFeedEmptyAfterRemoval();
                }

                if (typeof updateFeedStats === 'function') { try { updateFeedStats(); } catch (e) {} }
                if (!session || !session.postId || String(session.postId) === String(postId)) {
                    cleanupDeleteSession({ restoreVisual: false, hideModal: true, resetTarget: true });
                }
                if (session && session.reeditSnapshot && typeof showDeletedPostReeditBanner === 'function') {
                    try { showDeletedPostReeditBanner(session.reeditSnapshot); } catch (_) {}
                }
                showToast("帖子已删除");
                if (window.XTJHaptics) window.XTJHaptics.play('success');
                // 不再调用 loadFeed(true)，避免整页重建和闪白
            }
            window.openDelete = function (postId, ownerKey) {
                // ★ 入口强制解锁：超过 12 秒仍处于 in-progress 状态，强制重置（防卡死兜底）
                if (window.__xtjDeleteInProgress && Date.now() - window.__xtjDeleteStartTime > 12000) {
                    console.warn('[openDelete] 检测到上一次删除超时卡死，强制解锁');
                    cleanupDeleteSession({ restoreVisual: true, hideModal: true, resetTarget: true });
                }
                if (window.__xtjDeleteInProgress) {
                    showToast("正在删除中，请稍后..");
                    return;
                }
                // ★ 2026-09-27 修复（审计 P6：删除客户端权限校验 fail-open）：
                //   根因：缓存未命中（targetPost 为 undefined）时下方 `targetPost &&` 短路，
                //   直接放行 → 前端门禁形同虚设（虽有服务端 403 兜底，但前端应 fail-closed）。
                //   修法：先在内存全量数据里找，找不到再从 postInfoCache / xtjGetPostById 兜底
                //   再取一次；仍取不到就不放行，提示刷新后重试并中止，绝不把请求发出去。
                //   正常路径（卡片可见、feedAllPosts 已加载）都能取到，不会卡死正常删除。
                var targetPost = null;
                if (Array.isArray(feedAllPosts)) {
                    targetPost = feedAllPosts.find(function(post) { return String(post && post.id) === String(postId); });
                }
                if (!targetPost) {
                    var cachedForDelete = (window.postInfoCache && window.postInfoCache[String(postId)])
                        || (typeof window.xtjGetPostById === 'function' ? window.xtjGetPostById(postId) : null);
                    if (cachedForDelete) targetPost = cachedForDelete;
                }
                if (!targetPost) {
                    showToast("无法确认删除权限，请刷新后重试");
                    return;
                }
                if (!canDeletePost(targetPost)) {
                    showToast("无权删除这条帖子");
                    return;
                }
                delPostId = postId;
                delOwnerKey = ownerKey;
                var session = getDeleteSession();
                session.postId = postId;
                session.ownerKey = ownerKey;
                closeOtherPostActionModals('delModal');
                openModal("delModal");
            };
            var delBtn = document.getElementById("delBtn");
            if (delBtn) delBtn.onclick = async () => {
                if (!delPostId) return;
                // ★ 入口强制解锁（同 openDelete）
                if (window.__xtjDeleteInProgress && Date.now() - window.__xtjDeleteStartTime > 12000) {
                    cleanupDeleteSession({ restoreVisual: true, hideModal: true, resetTarget: true });
                }
                if (window.__xtjDeleteInProgress) return;
                const btn = document.getElementById("delBtn");
                const session = getDeleteSession();
                session.cancelled = false;
                var identity = capturePostActionIdentity();
                session.flight = identity;
                function currentDelete() {
                    return session.flight === identity && postActionIdentityCurrent(identity);
                }
                const targetPostId = String(delPostId);
                // ★ 2026-09-27 修复（审计 P6）：删除确认入口同样 fail-closed，
                //   取不到帖子记录时不再放行（openDelete 已拦一道，这里再兜一道，
                //   防止 delPostId 被其它路径直接写入或缓存被清空后绕过）。
                var currentPost = null;
                if (Array.isArray(feedAllPosts)) {
                    currentPost = feedAllPosts.find(function(post) { return String(post && post.id) === targetPostId; });
                }
                if (!currentPost) {
                    currentPost = (window.postInfoCache && window.postInfoCache[targetPostId])
                        || (typeof window.xtjGetPostById === 'function' ? window.xtjGetPostById(targetPostId) : null);
                }
                if (!currentPost) {
                    cleanupDeleteSession({ toast: "无法确认删除权限，请刷新后重试" });
                    return;
                }
                if (!canDeletePost(currentPost)) {
                    cleanupDeleteSession({ toast: "无权删除这条帖子" });
                    return;
                }
                window.__xtjDeleteInProgress = true;
                window.__xtjDeleteStartTime = Date.now();
                btn.disabled = true;
                if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(btn, "删除中..");
                else btn.textContent = "删除中..";
                var finished = false;
                session.postEl = findPostCardElement(targetPostId);
                if (session.postEl) {
                    session.originalOpacity = session.postEl.style.opacity || '';
                    session.originalPointerEvents = session.postEl.style.pointerEvents || '';
                    session.postEl.style.opacity = '0.56';
                    session.postEl.style.pointerEvents = 'none';
                }
                session.timeoutId = setTimeout(function() {
                    if (finished || !currentDelete()) return;
                    console.warn('[delBtn] delete flow exceeded safety deadline');
                    finished = true;
                    cleanupDeleteSession({ toast: "删除状态确认超时，请刷新后重试" });
                    // 不再调用 loadFeed(true)，防止整页重建
                }, 30000);

                try {
                    if (typeof captureDeletedPostReeditSnapshot === 'function') {
                        try { session.reeditSnapshot = await captureDeletedPostReeditSnapshot(targetPostId); } catch (_) { session.reeditSnapshot = null; }
                        if (finished || !currentDelete()) return;
                    }
                    var deleteController = typeof AbortController === 'function' ? new AbortController() : null;
                    var deleteTimedOut = false;
                    var deleteTimeoutMs = Number(window.__xtjPostDeleteRequestTimeoutMs) > 0 ? Number(window.__xtjPostDeleteRequestTimeoutMs) : 10000;
                    var deleteTimer = setTimeout(function() {
                        deleteTimedOut = true;
                        if (deleteController) deleteController.abort();
                    }, deleteTimeoutMs);
                    let deleteResponse;
                    let deleteResult;
                    try {
                        deleteResponse = await window.xtjProtectedFetch('/api/post/delete', {
                            method: 'POST', authOwner: identity.owner, authEpoch: identity.epoch,
                            body: JSON.stringify({ post_id: targetPostId }),
                            signal: deleteController ? deleteController.signal : undefined
                        });
                        deleteResult = await deleteResponse.json().catch(function(error) {
                            if (deleteTimedOut || (error && error.name === 'AbortError')) throw error;
                            return {};
                        });
                    } catch (raceErr) {
                        // E-M2: 关弹窗只关确认框，不丢弃在途的删除结果。请求超时后仍以
                        // 权威接口确认一次：服务端已删就从列表移除，否则才恢复。
                        if (finished || !currentDelete()) return;
                        if (deleteTimedOut) {
                            console.warn('[delBtn] delete request timed out; checking locally');
                            // The delete request may have reached the server before this
                            // browser timed out. Confirm with the authoritative endpoint
                            // before deciding whether to restore the optimistic UI.
                            var authoritativeStatus = await confirmPostDeleteStatus(targetPostId, identity);
                            if (finished || !currentDelete()) return;
                            finished = true;
                            if (authoritativeStatus.confirmed && authoritativeStatus.deleted) {
                                applyConfirmedPostDeletion(targetPostId, session);
                            } else {
                                cleanupDeleteSession({ toast: "删除超时，帖子仍然存在，请重试" });
                            }
                            return;
                            // 说明：原先此处有"快速本地检查"兜底，但被上方 return 短路成为死代码。
                            // 超时后必须以权威接口 confirmPostDeleteStatus 的结果为准（避免误删/误恢复），
                            // 本地缓存检查不可靠，故移除。
                            // [dead code removed - quickPostExistsCheck local fallback]
                        }
                        throw raceErr;
                    } finally {
                        clearTimeout(deleteTimer);
                    }
                    // E-M2: 成功回调不再因关过弹窗直接丢弃结果。关弹窗只是关了
                    // 确认框，请求本身仍在途；服务端已确认删除就从列表移除，
                    // 否则用户会看到一条其实已删的帖子，再点一次还报错。
                    if (finished || !currentDelete()) return;
                    if (!deleteResponse.ok || !deleteResult.ok || (!deleteResult.deleted && !deleteResult.already_deleted)) {
                        finished = true;
                        if (!session.cancelled) cleanupDeleteSession({ toast: "删除失败: " + (deleteResult.error || "服务器未确认删除") });
                        return;
                    }
                    if (!currentDelete()) return;
                    finished = true;
                    applyConfirmedPostDeletion(targetPostId, session);
                } catch (e) {
                    if (finished || session.cancelled || !currentDelete()) return;
                    console.error('[delBtn] 删除异常:', e);
                    finished = true;
                    // 恢复目标帖子视觉状态
                    if (session.postEl) {
                        try {
                            session.postEl.style.opacity = session.originalOpacity || '';
                            session.postEl.style.pointerEvents = session.originalPointerEvents || '';
                            session.postEl.style.filter = session.originalFilter || '';
                            session.postEl.style.transition = '';
                            session.postEl.style.transform = '';
                            session.postEl.style.maxHeight = '';
                            session.postEl.style.overflow = '';
                            session.postEl.style.margin = '';
                            session.postEl.style.padding = '';
                            session.postEl.style.border = '';
                        } catch(e) {}
                    }
                    cleanupDeleteSession({ toast: "删除帖子失败: " + (e && e.message || "未知错误"), restoreVisual: false });
                } finally {
                    if (!finished && currentDelete()) {
                        cleanupDeleteSession({ restoreVisual: true, hideModal: false, resetTarget: false });
                    }
                }
            };

            window.openModal = function (id) {
                if (typeof window.closePostToolsMenu === 'function') window.closePostToolsMenu(true);
                var el = document.getElementById(id);
                if (!el) return;
                if (isPostActionModalId(id)) {
                    closeOtherPostActionModals(id);
                }
                el.style.display = '';
                el.inert = false; el.setAttribute('aria-hidden', 'false');
                el.classList.add("active");
                if (window.__xtjSyncFocusSurfaces) window.__xtjSyncFocusSurfaces();
            };

            window.closeModal = function (id) {
                var el = document.getElementById(id);
                if (!el) return;
                if (isPostActionModalId(id)) {
                    forceClosePostActionModal(id);
                } else {
                    el.classList.remove("active");
                    // ★ 修复：关闭即复位 aria-hidden（打开时 02 置 false，关闭从不复位）
                    try { if (el.getAttribute('aria-hidden') !== null) el.setAttribute('aria-hidden', 'true'); } catch (_) {}
                    // ★ 修复：弹窗状态变化后重算 body 滚动锁（statModal 此前所有关闭路径都不解锁）
                    try { if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock(); } catch (_) {}
                }
                // 删除弹窗取消时立即清理，不播放动画
                if (id === 'delModal') {
                    cleanupDeleteSession({ restoreVisual: true, hideModal: true, resetTarget: true });
                }
                // ★ 2026-09-27（P7 配套）：关闭帖子详情弹窗时清空 activePostId，
                //   避免「已关闭但 activePostId 残留」导致 refreshPostDetailIfActive
                //   在后续置顶操作时误判为"详情正开着"。
                //   直接内联在此处而不是外层包装 closeModal —— 包装会引入「谁先谁后」
                //   的隐式依赖，内联版是确定性的。
                if (id === 'postDetailModal') {
                    if (window.__xtjCancelPostDetail) window.__xtjCancelPostDetail();
                    try { window.__xtjSetActivePostId(null); } catch (_) {}
                }
                if (id === 'userProfileModal') {
                    upcRequestSeq++;
                    upcTargetUser = null;
                    if (typeof window.__xtjCloseAuthorPosts === 'function') window.__xtjCloseAuthorPosts();
                }
                if (id === 'loginModal' || id === 'registerModal') {
                    if (el.contains(document.activeElement)) {
                        try { document.activeElement.blur(); } catch (_) {}
                    }
                    el.setAttribute('inert', '');
                    if (authModalFocusOrigin && typeof authModalFocusOrigin.focus === 'function') {
                        if (!el.contains(authModalFocusOrigin) && (!window.matchMedia || window.matchMedia('(hover: hover) and (pointer: fine)').matches)) {
                            try { authModalFocusOrigin.focus(); } catch (_) {}
                        }
                    }
                    authModalFocusOrigin = null;
                }
                if (id === 'statModal' && statPollTimer) {
                    clearInterval(statPollTimer);
                    statPollTimer = null;
                }
            };
            resetPostActionModals();

            // ===== Shared-element window motion (Apple "zoom transition" / matchedGeometryEffect idea) =====
            // 一个窗口从被点的元素长出来，关闭时沿原路回到那个元素：
            //   * 窗口的外框在视口里从「被点元素的矩形」连续变到「最终矩形」（位置和大小一起插值，起点终点都对得上）；
            //   * 被点的是头像/缩略图时，同一张图（ghost）跟着一起飞到新窗口里它对应的位置，窗口内容在它后面渐显；
            //   * 窗口里的内容用一层同色「遮罩」先盖住再淡出，不会出现一张缩得很小的页面缩略图在飞；
            //   * 背景压暗（scrim）单独淡入淡出，不再让整个窗口跟着变半透明；
            //   * 动画在「初始姿态已经画出来」之后的下一帧才开始计时：打开时主线程忙（渲染列表、解码图片）不会把动画吃掉一大截；
            //   * 关闭结束时窗口在同一个任务里直接隐藏，页面自带的关闭过渡不再把窗口再显示一遍（以前会闪一下）。
            // 只用 transform / opacity（合成层），动画期间暂停窗口里的模糊。
            (function() {
                var ORIGIN_PRIORITY = ['.post-stat-link', '.post-media-cell', '.author-post-entry', '.author-post-row', '.comment-item', '[data-user-name]', '.avatar-wrap', '.avatar.clickable', '.photo-wall-item', '.pp-info-btn', '.ai-plus-btn', 'button', '[role="button"]', 'a[href]', '.post'];
                var INNER_VISUAL = 'img, .avatar, .avatar-wrap, canvas, video, svg, .post-media-cell, .upc-avatar';
                var ANIMATED = { userProfileModal: 1, postDetailModal: 1, profileActivityModal: 1, profileDetailModal: 1, statModal: 1, postStatsModal: 1 };
                // 窗口里和「被点的图」对应的那个元素：图飞到它那里。
                // 每项是按顺序尝试的选择器：先找图片本身，找不到才退回外框（外框带 3px 边框，图要落在边框里面）。
                var HERO_TARGET = { userProfileModal: ['#upcAvatar img', '#upcAvatar'], postDetailModal: ['.post-detail-media img', '.post-detail-media-card img'] };
                var lastTap = { spec: null, at: 0 }, origins = Object.create(null);
                var EASE = 'cubic-bezier(.3,.2,.1,1)'; // ★ 2026-11-14 按用户要求恢复 11-12 之前的窗口打开/关闭动画
                var TIMING = { big: { open: 430, close: 320 }, small: { open: 430, close: 320 } };

                function px(value, size) {
                    var v = String(value || '').trim();
                    if (!v) return 0;
                    if (v.slice(-1) === '%') return (parseFloat(v) || 0) / 100 * size;
                    return parseFloat(v) || 0;
                }
                function keyOf(el) {
                    var holder = el.closest && el.closest('[data-post-id],[data-comment-id],[data-id]');
                    if (!holder) return null;
                    var attr = holder.hasAttribute('data-post-id') ? 'data-post-id' : holder.hasAttribute('data-comment-id') ? 'data-comment-id' : 'data-id';
                    var value = holder.getAttribute(attr);
                    if (!value || /["\\]/.test(value)) return null;
                    return { selector: '[' + attr + '="' + value + '"]', sub: holder === el ? '' : (el.classList && el.classList[0] ? '.' + el.classList[0] : '') };
                }
                // 被点元素里的那张图（头像、缩略图）：记下地址、圆角和裁切方式，ghost 要照着画。
                function imageInfo(node, box) {
                    try {
                        var img = node && (node.tagName === 'IMG' ? node : node.querySelector && node.querySelector('img'));
                        if (!img || !img.complete || !img.naturalWidth) return null;
                        var src = img.currentSrc || img.src;
                        if (!src || /^data:image\/svg/i.test(src)) return null;
                        var holder = img.closest('.avatar, .avatar-wrap, .post-media-cell, .upc-avatar') || img;
                        var cs = getComputedStyle(holder), radius = px(cs.borderTopLeftRadius, Math.min(box.w, box.h));
                        if (!radius && holder !== img) radius = px(getComputedStyle(img).borderTopLeftRadius, Math.min(box.w, box.h));
                        return { src: src, radius: radius, fit: getComputedStyle(img).objectFit || 'cover' };
                    } catch (_) { return null; }
                }
                function specFor(el, x, y) {
                    var r = el.getBoundingClientRect(), spec = { el: el, dx: 0, dy: 0, w: r.width, h: r.height, key: keyOf(el), image: null };
                    if (r.width <= 132 && r.height <= 132) { spec.image = imageInfo(el, spec); return spec; }
                    var inner = null, innerNode = null;
                    if (x != null && document.elementsFromPoint) {
                        var stack = document.elementsFromPoint(x, y);
                        for (var i = 0; i < stack.length; i++) {
                            var n = stack[i];
                            if (n !== el && el.contains(n) && n.matches && n.matches(INNER_VISUAL)) {
                                var ir = n.getBoundingClientRect();
                                if (ir.width >= 12 && ir.height >= 12 && ir.width <= 260 && ir.height <= 260) { inner = ir; innerNode = n; break; }
                            }
                        }
                    }
                    if (inner) { spec.dx = inner.left - r.left; spec.dy = inner.top - r.top; spec.w = inner.width; spec.h = inner.height; spec.image = imageInfo(innerNode, spec); return spec; }
                    var side = Math.max(40, Math.min(88, Math.min(r.width, r.height) * .9));
                    var cx = x != null ? x : r.left + r.width / 2, cy = y != null ? y : r.top + r.height / 2;
                    spec.w = spec.h = side;
                    spec.dx = Math.max(0, Math.min(r.width - side, cx - side / 2 - r.left));
                    spec.dy = Math.max(0, Math.min(r.height - side, cy - side / 2 - r.top));
                    return spec;
                }
                function remember(event) {
                    var target = event.target;
                    if (!target || !target.closest) return;
                    var x = typeof event.clientX === 'number' && event.type !== 'keydown' ? event.clientX : null, y = x == null ? null : event.clientY;
                    for (var i = 0; i < ORIGIN_PRIORITY.length; i++) {
                        var el = target.closest(ORIGIN_PRIORITY[i]);
                        if (el) { lastTap = { spec: specFor(el, x, y), at: Date.now() }; return; }
                    }
                }
                document.addEventListener('pointerdown', remember, true);
                document.addEventListener('keydown', function(event) { if (event.key === 'Enter' || event.key === ' ') remember(event); }, true);
                function motionOk() {
                    return !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) && document.documentElement.getAttribute('data-xtj-motion') !== 'off';
                }
                function inView(r) {
                    return r && r.width >= 4 && r.height >= 4 && r.bottom > 0 && r.top < window.innerHeight && r.right > 0 && r.left < window.innerWidth;
                }
                function elementOfSpec(spec) {
                    if (!spec) return null;
                    var el = spec.el;
                    if (!el || !el.isConnected) {
                        el = null;
                        if (spec.key) { try { var holder = document.querySelector(spec.key.selector); el = holder && (spec.key.sub ? holder.querySelector(spec.key.sub) : holder); } catch (_) { el = null; } }
                    }
                    return el || null;
                }
                function rectOfSpec(spec) {
                    var el = elementOfSpec(spec);
                    if (!el) return null;
                    var r = el.getBoundingClientRect();
                    var rect = { left: r.left + spec.dx, top: r.top + spec.dy, width: spec.w, height: spec.h };
                    rect.right = rect.left + rect.width; rect.bottom = rect.top + rect.height;
                    return inView(rect) ? rect : null;
                }
                function rectOfElement(el) {
                    if (!el || !el.isConnected) return null;
                    var r = el.getBoundingClientRect();
                    return inView(r) ? r : null;
                }
                // 外框带边框和内边距时，图落在里面那块：个人动态的头像外框有 3px 边框，图是 66px 而不是 72px。
                function contentRect(el) {
                    var r = el.getBoundingClientRect();
                    if (el.tagName === 'IMG') return r;
                    try {
                        var cs = getComputedStyle(el);
                        var l = (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.paddingLeft) || 0), t = (parseFloat(cs.borderTopWidth) || 0) + (parseFloat(cs.paddingTop) || 0);
                        var rr = (parseFloat(cs.borderRightWidth) || 0) + (parseFloat(cs.paddingRight) || 0), b = (parseFloat(cs.borderBottomWidth) || 0) + (parseFloat(cs.paddingBottom) || 0);
                        if (!(l || t || rr || b)) return r;
                        return { left: r.left + l, top: r.top + t, width: r.width - l - rr, height: r.height - t - b, right: r.right - rr, bottom: r.bottom - b };
                    } catch (_) { return r; }
                }
                function afterPaint(fn) {
                    var ran = false;
                    function run() { if (ran) return; ran = true; fn(); }
                    requestAnimationFrame(function() { requestAnimationFrame(run); });
                    setTimeout(run, 160); // 页面在后台时 rAF 不会来，保证动画不会卡在初始姿态
                }
                function solid(color) {
                    var m = String(color || '').match(/rgba?\(([^)]+)\)/);
                    if (!m) return null;
                    var p = m[1].split(',').map(function(s) { return s.trim(); });
                    if (p.length > 3 && parseFloat(p[3]) === 0) return null;
                    return 'rgb(' + p.slice(0, 3).join(',') + ')';
                }
                var runs = typeof WeakMap === 'function' ? new WeakMap() : null;
                // 转场正在播放时，别的代码里重活（整块列表重绘、重新量布局）会和动画抢主线程，掉帧。
                // defer(cb)：正在播放就等它收尾、画完那一帧之后再跑，返回 true；没在播放返回 false（由调用方自己继续）。
                var playing = 0, deferred = [], flushTimer = 0;
                function motionStarted(handle) { if (handle.__counted) return; handle.__counted = true; playing++; }
                function flushDeferred() {
                    clearTimeout(flushTimer); flushTimer = 0;
                    var list = deferred.splice(0);
                    list.forEach(function(fn) { try { fn(); } catch (_) {} });
                }
                function motionEnded(handle) {
                    if (!handle.__counted || handle.__released) return;
                    handle.__released = true; playing = Math.max(0, playing - 1);
                    if (!playing && deferred.length) requestAnimationFrame(function() { setTimeout(function() { if (!playing) flushDeferred(); }, 0); });
                }

                // kind: 'open' | 'close'.  box 已经在最终位置（关闭时是当前位置）。
                // o.rect: 起点（打开）/终点（关闭）矩形，视口坐标。o.overlay: 带背景压暗的外层（可无）。
                // o.hero: { src, radius, fit, target } 图飞行；o.hide(): 关闭时窗口必须消失的那一刻调用。o.after(): 收尾后调用。
                function run(kind, box, o) {
                    if (!box || !box.animate || !o || !o.rect || !motionOk()) return null;
                    var prior = runs && runs.get(box);
                    if (prior) {
                        if (kind === 'close' && prior.kind === 'open' && !prior.ended) return prior.reverse(o);
                        prior.abort();
                    }
                    // The page's own transition on the window would run on top of the morph (and move the box while it is measured).
                    // 2026-12-07：先读后写——原来先写 transition:none 再 getBoundingClientRect，每帧都强制一次同步布局。
                    var layout = box.getBoundingClientRect();
                    var priorTransition = box.style.transition;
                    box.style.transition = 'none';
                    if (layout.width < 8 || layout.height < 8) { box.style.transition = priorTransition; return null; }
                    var rect = o.rect;
                    var sx = Math.max(.02, rect.width / layout.width), sy = Math.max(.02, rect.height / layout.height);
                    var far = 'translate3d(' + (rect.left - layout.left).toFixed(2) + 'px,' + (rect.top - layout.top).toFixed(2) + 'px,0) scale(' + sx.toFixed(4) + ',' + sy.toFixed(4) + ')';
                    var big = layout.width * layout.height > 90000;
                    var D = TIMING[big ? 'big' : 'small'][kind];
                    // ★ 2026-11-14：允许单次调用用 speed 系数缩短 morph 时长（默认 1，全站节奏不变）。
                    //   小猫 AI 输入框左侧「+」面板传 speed:0.8 → 开/关各加快 20%；照片、帖子弹窗等
                    //   其它共用 xtjMorph 的调用都不传该参数，TIMING 与动画时长完全不受影响。
                    if (o && o.speed > 0 && isFinite(o.speed)) D = Math.max(60, Math.round(D * o.speed));
                    var saved = { transition: priorTransition, origin: box.style.transformOrigin, will: box.style.willChange, position: box.style.position, blur: box.style.getPropertyValue('backdrop-filter'), blurPriority: box.style.getPropertyPriority('backdrop-filter'), blurWebkit: box.style.getPropertyValue('-webkit-backdrop-filter'), blurWebkitPriority: box.style.getPropertyPriority('-webkit-backdrop-filter') };
                    var anims = [], nodes = [], restores = [];
                    var handle = { kind: kind, ended: false, box: box, anims: anims };
                    box.style.transformOrigin = '0 0';
                    box.style.willChange = 'transform, opacity';
                    // Blur behind a moving window is re-rendered every frame (and some windows force it with !important).
                    box.style.setProperty('backdrop-filter', 'none', 'important'); box.style.setProperty('-webkit-backdrop-filter', 'none', 'important');
                    var boxStyle = getComputedStyle(box);
                    try {
                        // 遮罩：和窗口同色的一层，先盖住内容再淡出（打开）/ 先盖上再缩回（关闭）。
                        var coverColor = solid(boxStyle.backgroundColor), cover = null, coverAnim = null;
                        if (coverColor && o.cover !== false) {
                            if (boxStyle.position === 'static') box.style.position = 'relative';
                            cover = document.createElement('div');
                            cover.setAttribute('aria-hidden', 'true');
                            cover.style.cssText = 'position:absolute;left:0;top:0;right:0;bottom:0;z-index:2147483000;pointer-events:none;border-radius:inherit;background:' + coverColor;
                            box.appendChild(cover); nodes.push(cover);
                        }
                        // 背景压暗：把外层的底色挪到一个单独的节点上，由它单独淡入淡出。
                        var scrim = null;
                        if (o.overlay && o.overlay.parentNode) {
                            var os = getComputedStyle(o.overlay), scrimColor = os.backgroundColor;
                            if (scrimColor && !/^rgba?\([^)]*,\s*0\)$/.test(scrimColor) && scrimColor !== 'transparent') {
                                scrim = document.createElement('div');
                                scrim.setAttribute('aria-hidden', 'true');
                                var z = parseInt(os.zIndex, 10);
                                scrim.style.cssText = 'position:' + (os.position === 'absolute' ? 'absolute' : 'fixed') + ';left:0;top:0;right:0;bottom:0;pointer-events:none;background:' + scrimColor + ';z-index:' + (isFinite(z) ? z - 1 : 0);
                                o.overlay.parentNode.insertBefore(scrim, o.overlay);
                                o.overlay.style.setProperty('background', 'transparent', 'important');
                                nodes.push(scrim);
                                restores.push(function() { o.overlay.style.removeProperty('background'); });
                            }
                        }
                        // 飞行的图。
                        var ghost = null, hiddenTarget = null, hiddenOrigin = null, originVisibility = '', flight = false, ghostRadius = null;
                        var hero = o.hero;
                        if (hero && hero.src) {
                            var target = hero.target && hero.target.isConnected ? contentRect(hero.target) : null;
                            var s = o.heroRect || rect;
                            ghost = document.createElement('img');
                            ghost.alt = ''; ghost.setAttribute('aria-hidden', 'true'); ghost.decoding = 'sync';
                            ghost.src = hero.src;
                            var same = target && target.width > 8 && target.height > 8 && Math.abs(Math.log((s.width / s.height) / (target.width / target.height))) < .22;
                            var gr = same ? target : s;
                            var layoutRadius = same && hero.targetRadius != null ? hero.targetRadius : (hero.radius || 0);
                            ghost.style.cssText = 'position:fixed;left:' + gr.left + 'px;top:' + gr.top + 'px;width:' + gr.width + 'px;height:' + gr.height + 'px;margin:0;padding:0;max-width:none;max-height:none;pointer-events:none;z-index:2147483001;transform-origin:0 0;will-change:transform,opacity;object-fit:' + (hero.fit || 'cover') + ';border-radius:' + layoutRadius + 'px;clip-path:inset(0 round ' + layoutRadius + 'px)';
                            document.body.appendChild(ghost); nodes.push(ghost);
                            if (same) {
                                flight = true;
                                hiddenTarget = hero.target;
                                hiddenTarget.style.visibility = 'hidden';
                                restores.push(function() { hiddenTarget.style.visibility = ''; });
                                var kx = s.width / target.width, ky = s.height / target.height;
                                handle.ghostFar = 'translate3d(' + (s.left - target.left).toFixed(2) + 'px,' + (s.top - target.top).toFixed(2) + 'px,0) scale(' + kx.toFixed(4) + ',' + ky.toFixed(4) + ')';
                                // 缩放会把圆角一起缩放：小的一头要显示成「被点的头像」自己的圆角，所以版面圆角在小的一头放大 1/k 倍。
                                if (hero.radius != null && hero.targetRadius != null) ghostRadius = { far: Math.min(Math.min(target.width, target.height) / 2, hero.radius / Math.max(.05, Math.min(kx, ky))), near: hero.targetRadius };
                                // 被点的那个头像/缩略图：飞行期间不画（否则和飞行的图叠成两张，落点处出现缺口和闪烁），落地的同一帧再还给它。
                                if (hero.origin && hero.origin.isConnected && hero.origin !== hero.target) {
                                    hiddenOrigin = hero.origin; originVisibility = hiddenOrigin.style.visibility;
                                    hiddenOrigin.style.visibility = 'hidden';
                                    restores.push(function() { hiddenOrigin.style.visibility = originVisibility; });
                                }
                            }
                        }
                        var open = kind === 'open';
                        function add(el, frames, opts) { var a = el.animate(frames, Object.assign({ fill: 'both' }, opts)); a.__xtjOrigin = true; anims.push(a); return a; }
                        var move = add(box, open ? [{ transform: far }, { transform: 'none' }] : [{ transform: 'none' }, { transform: far }], { duration: D, easing: EASE });
                        // With a flying picture the window's white body must not show around the small picture: it appears once the picture has grown, and is gone before the picture lands.
                        // ★ 2026-11-02：关闭时去掉了「前 12% 保持全不透明」那段保持帧。
                        //   原来关闭最开始约 38ms 里，整张白卡片还是满尺寸、完全不透明地画着，
                        //   iOS 上看起来就是「卡片那一小块白闪一下」。现在白底从第 0 帧就开始退，
                        //   只留飞行的头像图单独飞回去。
                        // ★ 2026-11-14 按用户要求：恢复 11-12 之前的打开/关闭动画（窗口前 1/3 淡出、图片飞回原位）。
                        //   只回滚动画参数；其余逻辑、限时开放与其它修复一律保留。
                        add(box, (flight || (rect && rect.width <= 132 && rect.height <= 132)) ? (open ? [{ opacity: 0 }, { opacity: 0, offset: .22 }, { opacity: 1, offset: .6 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0, offset: .34 }, { opacity: 0 }]) : (open ? [{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 1, offset: .72 }, { opacity: 0 }]), { duration: D, easing: 'linear' });
                        // 关闭时不能再把白色遮盖层从透明「淡入」：那会在动画中段重新画出
                        // 一张不透明白卡片（iOS 上就是用户看到的白闪）。关闭一开始内容就被
                        // 同色层盖稳，之后只让整张卡收缩、淡出；遮盖层自身不再增亮。
                        if (cover) coverAnim = add(cover, open ? [{ opacity: 1 }, { opacity: 1, offset: .14 }, { opacity: 0, offset: .62 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 1 }], { duration: D, easing: 'linear' });
                        // ★ 2026-11-02：关闭时遮罩原来也用 ease-out（开头最快），结果整页在
                        //   卡片还没缩下去时就已经变亮，看起来就是「白闪一下」。
                        //   关闭改成 ease-in（先按住、后面才散），并且跑满整个时长，
                        //   让页面保持暗着，等卡片收干净再亮起来。
                        if (scrim) add(scrim, open ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }], { duration: D * (open ? .7 : 1), easing: open ? 'ease-out' : 'ease-in' });
                        if (ghost) {
                            if (flight) {
                                add(ghost, open ? [{ transform: handle.ghostFar }, { transform: 'none' }] : [{ transform: 'none' }, { transform: handle.ghostFar }], { duration: D, easing: EASE });
                                // 圆角走 clip-path（合成器属性），不再动画 borderRadius 触发主线程重绘；
                                // 静态 border-radius 保留作无 clip-path 环境的兜底。
                                if (ghostRadius) add(ghost, open ? [{ clipPath: 'inset(0 round ' + ghostRadius.far + 'px)' }, { clipPath: 'inset(0 round ' + ghostRadius.near + 'px)' }] : [{ clipPath: 'inset(0 round ' + ghostRadius.near + 'px)' }, { clipPath: 'inset(0 round ' + ghostRadius.far + 'px)' }], { duration: D, easing: EASE });
                            }
                            else add(ghost, open ? [{ opacity: 1 }, { opacity: 1, offset: .12 }, { opacity: 0, offset: .55 }, { opacity: 0 }] : [{ opacity: 0 }, { opacity: 0, offset: .5 }, { opacity: 1 }], { duration: D, easing: 'linear' });
                        }
                        // 初始姿态先停在第 0 帧，等它真的画出来之后再开始走。
                        anims.forEach(function(a) { a.pause(); a.currentTime = 0; });
                        var started = false;
                        afterPaint(function() { if (handle.ended || started) return; started = true; motionStarted(handle); anims.forEach(function(a) { a.play(); }); });
                    } catch (buildError) { cleanup(0); return null; }

                    var cleaned = false, endTimer = 0;
                    function cleanup(delay) {
                        function go() {
                            if (cleaned) return;
                            cleaned = true;
                            anims.forEach(function(a) { try { a.cancel(); } catch (_) {} });
                            nodes.forEach(function(n) { if (n.parentNode) n.parentNode.removeChild(n); });
                            restores.forEach(function(fn) { try { fn(); } catch (_) {} });
                            box.style.transition = saved.transition; box.style.transformOrigin = saved.origin; box.style.willChange = saved.will;
                            box.style.position = saved.position;
                            if (saved.blur) box.style.setProperty('backdrop-filter', saved.blur, saved.blurPriority); else box.style.removeProperty('backdrop-filter');
                            if (saved.blurWebkit) box.style.setProperty('-webkit-backdrop-filter', saved.blurWebkit, saved.blurWebkitPriority); else box.style.removeProperty('-webkit-backdrop-filter');
                            if (runs && runs.get(box) === handle) runs.delete(box);
                            if (o.after) { try { o.after(); } catch (_) {} }
                        }
                        if (delay) setTimeout(go, delay); else go();
                    }
                    function finishOpen() {
                        if (handle.ended) return;
                        handle.ended = true;
                        cleanup(0);
                        motionEnded(handle);
                    }
                    var closeDone = false;
                    function finishClose() {
                        if (closeDone) return;
                        closeDone = true; handle.ended = true;
                        // 窗口、压暗层、飞行的图同一个任务里一起消失；窗口自己的动画停在「已经消失」的最后一帧，稍后再清理，避免合成层先后不一致闪一帧。
                        if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost);
                        if (scrim && scrim.parentNode) scrim.parentNode.removeChild(scrim);
                        if (hiddenTarget) hiddenTarget.style.visibility = '';
                        if (hiddenOrigin) hiddenOrigin.style.visibility = originVisibility;
                        // 落地这一帧只做「飞行图消失、头像出现、窗口隐藏」；焦点/inert 这类会让整页重算样式的收尾等这一帧画完再做。
                        window.__xtjMorphLanding = true;
                        var landed = false;
                        function afterLanding() {
                            if (landed) return; landed = true;
                            window.__xtjMorphLanding = false;
                            if (window.__xtjSyncFocusSurfaces) { try { window.__xtjSyncFocusSurfaces(); } catch (_) {} }
                        }
                        requestAnimationFrame(function() { setTimeout(afterLanding, 0); });
                        setTimeout(afterLanding, 300);
                        if (o.hide) { try { o.hide(); } catch (_) {} }
                        cleanup(140);
                        motionEnded(handle);
                    }
                    var onEnd = open ? finishOpen : finishClose;
                    move.onfinish = onEnd;
                    endTimer = setTimeout(onEnd, D + 260);
                    handle.abort = function() {
                        var opts = arguments[0];
                        clearTimeout(endTimer); handle.ended = true; closeDone = true;
                        // P-05 修复：openModal 重开同一弹窗时传 suppressHide=true，避免刚初始化的新内容被旧关闭的 baseClose 清空。
                        if (opts && opts.suppressHide) { cleanup(0); motionEnded(handle); return; }
                        // ★ 第二轮修复（点-5）：abort 之前跳过 o.hide()。被 abort 的
                        //   若是关闭动画（kind 'close'/'close-reversing'），目标
                        //   面板既不再走 finishClose，又保持可见 + inert——用户
                        //   看得到却点不动。abort 关闭时仍执行 hide（与 finishClose
                        //   一致）；abort 打开时不隐藏（调用方 abort 打开就是为了重显）。
                        if ((handle.kind === 'close' || handle.kind === 'close-reversing') && o.hide) { try { o.hide(); } catch (_) {} }
                        cleanup(0); motionEnded(handle);
                    };
                    // 打开途中被关：沿原路退回（打开用的那些动画反着放），退回到头再按关闭收尾。
                    handle.reverse = function(next) {
                        if (handle.ended) return null;
                        handle.kind = 'close-reversing';
                        clearTimeout(endTimer);
                        o.hide = next.hide; o.after = next.after;
                        // 开场盖板的 opacity 关键帧是 1→0，直接 reverse 会在回退时重新盖上一层纯色，
                        // 手机上就是「反向瞬间闪纯色」。改成一条恒 0 的 opacity 轨道，只反向其余合成动画。
                        if (cover && coverAnim) {
                            try { coverAnim.cancel(); } catch (_) {}
                            var ci = anims.indexOf(coverAnim);
                            if (ci >= 0) anims.splice(ci, 1);
                            cover.style.opacity = '0';
                            var flatCover = add(cover, [{ opacity: 0 }, { opacity: 0 }], { duration: D, easing: 'linear' });
                            flatCover.__xtjOrigin = true;
                        }
                        anims.forEach(function(a) { try { a.reverse(); } catch (_) {} });
                        move.onfinish = function() { finishClose(); };
                        endTimer = setTimeout(finishClose, D + 260);
                        return handle;
                    };
                    if (runs) runs.set(box, handle);
                    return handle;
                }

                window.xtjMorph = {
                    motionOk: motionOk, last: function() { return lastTap.spec && Date.now() - lastTap.at < 6000 ? lastTap.spec : null; },
                    rectOfSpec: rectOfSpec, rectOfElement: rectOfElement,
                    open: function(box, o) { return run('open', box, o); },
                    close: function(box, o) { return run('close', box, o); },
                    abort: function(box, opts) { var h = runs && runs.get(box); if (h) h.abort(opts); },
                    defer: function(cb) {
                        if (!playing) return false;
                        deferred.push(cb);
                        if (!flushTimer) flushTimer = setTimeout(function() { flushTimer = 0; flushDeferred(); }, 1500);
                        return true;
                    },
                    // 这个窗口的打开/关闭是不是由转场接管了（core-animations 的 GSAP 淡入淡出据此让路）。
                    claims: function(id, phase) {
                        var el = document.getElementById(id);
                        if (!el || !ANIMATED[id] || !motionOk()) return false;
                        var box = el.querySelector('.modal-box');
                        if (!box || !box.animate) return false;
                        if (phase === 'open') { var h = runs && runs.get(box); return !!(h && !h.ended); }
                        if (el.__xtjClosing) return true;
                        return !!(el.classList.contains('active') && rectOfSpec(origins[id]));
                    },
                    running: function(box) { var h = runs && runs.get(box); return !!(h && !h.ended); }
                };
                window.xtjOrigin = window.xtjMorph;

                function heroFor(id, spec, box) {
                    var image = spec && spec.image, selectors = [].concat(HERO_TARGET[id] || []);
                    if (!image || !box) return null;
                    var target = null;
                    for (var i = 0; i < selectors.length && !target; i++) { try { target = box.querySelector(selectors[i]); } catch (_) { target = null; } }
                    var radius = null;
                    if (target) {
                        var tr = contentRect(target), tcs = getComputedStyle(target), side = Math.min(tr.width, tr.height);
                        radius = px(tcs.borderTopLeftRadius, side);
                        // 退回到外框时，里面那块的圆角比外框小一个边框宽度。
                        if (target.tagName !== 'IMG') radius = Math.max(0, radius - (parseFloat(tcs.borderTopWidth) || 0));
                    }
                    return { src: image.src, fit: image.fit, radius: image.radius, target: target, targetRadius: radius, origin: elementOfSpec(spec) };
                }

                // ----- modals -----
                var baseOpen = window.openModal, baseClose = window.closeModal;
                window.openModal = function(id) {
                    if (typeof window.closePostToolsMenu === 'function') window.closePostToolsMenu(true);
                    var el = document.getElementById(id), box = el && el.querySelector('.modal-box');
                    var spec = ANIMATED[id] && motionOk() ? window.xtjMorph.last() : null;
                    var from = spec ? rectOfSpec(spec) : null;
                    var wasClosing = !!(el && el.__xtjClosing);
                    var wasActive = !!(el && el.classList.contains('active')) && !wasClosing;
                    if (box) window.xtjMorph.abort(box, { suppressHide: true });
                    if (el) el.__xtjClosing = false;
                    var keepTransition = el ? el.style.transition : '';
                    // The page's own fade on the window would stack on the morph; the scrim and the morph own the motion.
                    if (from && !wasActive && el) el.style.transition = 'none';
                    // The page-wide inert/focus pass (tens of ms of style work) waits until the window has landed.
                    var holdsFocus = !!(from && !wasActive && box && el);
                    if (holdsFocus) { window.__xtjMorphLanding = true; setTimeout(function() { if (window.__xtjMorphLanding && holdsFocus) { window.__xtjMorphLanding = false; if (window.__xtjSyncFocusSurfaces) { try { window.__xtjSyncFocusSurfaces(); } catch (_) {} } } }, 1500); }
                    var result = baseOpen.apply(this, arguments);
                    if (ANIMATED[id]) origins[id] = from ? spec : null;
                    if (from && !wasActive && box && el) {
                        // 不再 void el.offsetWidth：它与 run() 里的读取合成一次，避免开场强制同步布局。
                        var releaseFocusHold = function() {
                            if (!holdsFocus) return; holdsFocus = false;
                            requestAnimationFrame(function() { setTimeout(function() { window.__xtjMorphLanding = false; if (window.__xtjSyncFocusSurfaces) { try { window.__xtjSyncFocusSurfaces(); } catch (_) {} } }, 0); });
                        };
                        var handle = window.xtjMorph.open(box, { rect: from, overlay: el, hero: heroFor(id, spec, box), after: function() { el.style.transition = keepTransition; releaseFocusHold(); } });
                        if (!handle) { el.style.transition = keepTransition; releaseFocusHold(); }
                    } else if (el && from) el.style.transition = keepTransition;
                    return result;
                };
                window.closeModal = function(id) {
                    if (ANIMATED[id] && motionOk()) {
                        var el = document.getElementById(id);
                        if (el && el.__xtjClosing) return;
                        var box = el && el.classList.contains('active') ? el.querySelector('.modal-box') : null;
                        var to = box ? rectOfSpec(origins[id]) : null;
                        if (to) {
                            var args = arguments, self = this, keepTransition = el.style.transition;
                            el.__xtjClosing = true;
                            var handle = window.xtjMorph.close(box, {
                                rect: to, overlay: el, hero: heroFor(id, origins[id], box),
                                hide: function() { el.__xtjClosing = false; el.style.transition = 'none'; baseClose.apply(self, args); },
                                after: function() { el.style.transition = keepTransition; }
                            });
                            if (handle) return;
                            el.__xtjClosing = false;
                        }
                    }
                    return baseClose.apply(this, arguments);
                };
            })();

            // ===================== 图片查看器 =====================
            const ivZoomState = { scale: 1, tx: 0, ty: 0 };
            let ivIsZooming = false;
            let ivIsPanning = false;
            let ivLastDist = 0;
            let ivPanStartX = 0, ivPanStartY = 0;
            let ivStartTx = 0, ivStartTy = 0;
            let ivStartScale = 1;
            let ivPinchAnchorX = 0, ivPinchAnchorY = 0;
            let ivLastTapTime = 0;
            let ivDoubleTapTimer = null;
            let ivHintTimer = null;
            let ivTouchEndTime = 0;

            function ivApplyTransform() {
                const img = document.getElementById('ivImg');
                if (!img) return;
                const v = ivZoomState;
                const t = `translate3d(${v.tx}px, ${v.ty}px, 0) scale(${v.scale})`;
                img.style.transform = t;
                img.style.webkitTransform = t;
            }

            function ivResetZoom(instant = false) {
                const img = document.getElementById('ivImg');
                if (!img) return;
                ivZoomState.scale = 1;
                ivZoomState.tx = 0;
                ivZoomState.ty = 0;
                if (instant) {
                    img.classList.add('instant');
                    img.style.transform = '';
                    img.style.webkitTransform = '';
                    void img.offsetWidth;
                    img.classList.remove('instant');
                } else {
                    img.style.transform = '';
                    img.style.webkitTransform = '';
                }
            }

            function ivZoomAt(clientX, clientY, nextScale) {
                const oldScale = ivZoomState.scale || 1;
                const x = clientX == null ? window.innerWidth / 2 : clientX;
                const y = clientY == null ? window.innerHeight / 2 : clientY;
                const anchorX = (x - window.innerWidth / 2 - ivZoomState.tx) / oldScale;
                const anchorY = (y - window.innerHeight / 2 - ivZoomState.ty) / oldScale;
                ivZoomState.scale = Math.max(1, Math.min(6, nextScale));
                ivZoomState.tx = x - window.innerWidth / 2 - anchorX * ivZoomState.scale;
                ivZoomState.ty = y - window.innerHeight / 2 - anchorY * ivZoomState.scale;
                if (ivZoomState.scale <= 1.01) {
                    ivResetZoom(false);
                } else {
                    ivApplyTransform();
                    ivShowHint();
                }
            }

            function ivShowHint() {
                const h = document.getElementById('ivZoomHint');
                if (!h) return;
                h.classList.add('show');
                clearTimeout(ivHintTimer);
                ivHintTimer = setTimeout(() => h.classList.remove('show'), 2000);
            }

            function buildPostPreviewItemFromTrigger(src, triggerEl) {
                var el = triggerEl && triggerEl.getAttribute ? triggerEl : null;
                // ★ 修复：此前 el 为空直接 return null，导致「无触发元素」的调用
                //   （如兜底按钮、外链图片）也强制退回旧 #imgViewer。
                //   现在只要拿到可用 src 就构造预览项，el 仅用于补充元数据。
                var rawSrc = String(src || (el && (el.getAttribute('data-full-src') || el.getAttribute('data-src') || el.getAttribute('src'))) || '').trim();
                var safeImageUrl = sanitizeUrl(rawSrc);
                if (!safeImageUrl) return null;
                var postId = String((el && el.getAttribute('data-post-id')) || '').trim();
                var previewSource = String((el && el.getAttribute('data-preview-source')) || '').trim();
                var userName = String((el && (el.getAttribute('data-post-user') || el.getAttribute('data-preview-user'))) || '').trim();
                var createdAt = String((el && el.getAttribute('data-post-created-at')) || '').trim();
                var views = Number((el && el.getAttribute('data-post-views')) || 0) || 0;
                var fileSize = Number((el && el.getAttribute('data-file-size')) || 0) || null;
                var originalSize = Number((el && el.getAttribute('data-original-size')) || 0) || null;
                var isPostPhoto = !!postId;
                var sourceKind = isPostPhoto ? 'post' : (previewSource === 'profile' ? 'profile' : 'chat');
                return {
                    id: isPostPhoto ? ('post_' + postId) : (sourceKind + '_' + (el && el.id ? el.id : 'img') + '_' + rawSrc.length),
                    imageUrl: safeImageUrl,
                    // 缩略图与原图同源：聊天图没有独立缩略图，传相同的 URL 会让 preview.js
                    // 走 hasThumb=false 分支（避免多一次无意义预加载）。
                    thumbUrl: (el && sanitizeUrl(String(el.getAttribute('data-thumb-src') || ''))) || safeImageUrl,
                    username: userName || '',
                    timestamp: createdAt || '',
                    views: views,
                    fileSize: fileSize,
                    originalSize: originalSize,
                    __xtjSource: sourceKind,
                    __xtjPostId: postId,
                    __xtjActorKey: String((el && el.getAttribute('data-actor-key')) || ''),
                    __xtjCanDelete: String((el && el.getAttribute('data-can-delete')) || '') === '1'
                };
            }

            function syncPostPhotoPreviewChrome(photo) {
                var overlay = document.getElementById('photoPreviewOverlay');
                if (!overlay || !overlay.classList.contains('active')) return;
                var isPostPhoto = !!(photo && photo.__xtjSource === 'post');
                var isNonWallSingle = !!(photo && (photo.__xtjSource === 'chat' || photo.__xtjSource === 'profile'));
                overlay.classList.toggle('pp-post-mode', isPostPhoto);
                // ★ 修复：单图预览（帖子图 / 聊天图 / 资料头像封面）都隐藏左右翻页箭头
                var singleItem = isNonWallSingle ||
                    (Array.isArray(window.__xtjPreviewExplicitPhotos) && window.__xtjPreviewExplicitPhotos.length <= 1);
                var prevBtn = document.getElementById('ppPrevBtn');
                var nextBtn = document.getElementById('ppNextBtn');
                if (prevBtn) setCtBtnDisplay(prevBtn, singleItem ? 'none' : '');
                if (nextBtn) setCtBtnDisplay(nextBtn, singleItem ? 'none' : '');
                var deleteBtn = document.getElementById('ppDeleteBtn');
                if (deleteBtn) {
                    if (isPostPhoto) {
                        setCtBtnDisplay(deleteBtn, photo.__xtjCanDelete ? 'flex' : 'none');
                        deleteBtn.hidden = !photo.__xtjCanDelete;
                        deleteBtn.title = '删除帖子'; deleteBtn.setAttribute('aria-label', '删除帖子');
                        deleteBtn.__xtjPostDeleteBound = true;
                        deleteBtn.onclick = function() { window.deletePostPhotoFromPreview(); };
                    } else {
                        setCtBtnDisplay(deleteBtn, 'none');
                        deleteBtn.hidden = true;
                        deleteBtn.onclick = function() { window.deletePhotoFromPreview(); };
                    }
                }
                // 聊天/资料头像封面不提供「分享」与「删除」
                var shareBtn = document.getElementById('ppShareBtn');
                if (shareBtn) setCtBtnDisplay(shareBtn, isNonWallSingle ? 'none' : '');
            }

            // 统一用 !important 设置按钮显隐：预览器工具栏按钮在 style.css 里
            // 有一组 display:flex !important 的后置覆盖规则，普通 .style.display
            // 会被压掉，导致「代码里隐藏了、界面仍然显示」。
            function setCtBtnDisplay(btn, value) {
                if (!btn) return;
                if (value) btn.style.setProperty('display', value, 'important');
                else btn.style.removeProperty('display');
            }

            function ensurePhotoPreviewContextHooks() {
                if (window.__xtjPhotoPreviewContextHooked) return;
                if (typeof window.closePhotoPreview !== 'function') return;
                var originalClosePhotoPreview = window.closePhotoPreview;
                window.closePhotoPreview = function() {
                    var overlay = document.getElementById('photoPreviewOverlay');
                    if (overlay) overlay.classList.remove('pp-post-mode');
                    window.__xtjPhotoPreviewContext = null;
                    return originalClosePhotoPreview.apply(this, arguments);
                };
                window.__xtjPhotoPreviewContextHooked = true;
            }

            function openPostImagePreview(src, triggerEl) {
                var photo = buildPostPreviewItemFromTrigger(src, triggerEl);
                if (!photo || !photo.imageUrl || typeof window.openPhotoPreview !== 'function') return false;
                ensurePhotoPreviewContextHooks();
                if (typeof window.closeImageViewer === 'function') {
                    try { window.closeImageViewer(); } catch (e) {}
                }
                // ★ 修复：context.kind 必须跟随真实来源。此前对聊天图片也硬编码 'post'，
                //   会让 deleteCurrentPhoto 把聊天图当成帖子图去调删除帖子接口。
                window.__xtjPhotoPreviewContext = {
                    kind: photo.__xtjSource === 'post' ? 'post' : 'generic',
                    postId: photo.__xtjPostId,
                    actorKey: photo.__xtjActorKey || '',
                    canDelete: !!photo.__xtjCanDelete
                };
                var photos = [photo], index = 0;
                if (photo.__xtjSource === 'post') {
                    var detailPost = window.__xtjPostDetailSnapshot;
                    var post = detailPost && String(detailPost.id) === photo.__xtjPostId ? detailPost :
                        (feedAllPosts || []).find(function(p) { return String(p.id) === photo.__xtjPostId; });
                    var mediaItems = post ? getPostMediaItems(post).filter(function(item) { return item.media_type === 'image' && !!sanitizeUrl(item.media_url); }) : [];
                    if (mediaItems.length) {
                        photos = mediaItems.map(function(item, position) {
                            var originalUrl = sanitizeUrl(item.media_url);
                            var thumbUrl = item.preview_url ? sanitizeUrl(item.preview_url) : '';
                            if (!thumbUrl && originalUrl && window.xtjMediaPreviewUrl) {
                              try { thumbUrl = window.xtjMediaPreviewUrl(originalUrl); } catch (eThumb) { thumbUrl = ''; }
                            }
                            return Object.assign({}, photo, { id: 'post_' + photo.__xtjPostId + '_' + (item.id || position), imageUrl: originalUrl,
                                thumbUrl: thumbUrl || originalUrl, width: item.width || null, height: item.height || null, fileSize: item.file_size || null, views: Number(post.views) || 0, __xtjCanDelete: canDeletePost(post), __xtjMediaIndex: position });
                        });
                        index = Math.max(0, photos.findIndex(function(item) { return item.imageUrl === photo.imageUrl; }));
                        var clickedIndex = Number(triggerEl && triggerEl.getAttribute('data-post-media-index'));
                        if (Number.isInteger(clickedIndex) && photos[clickedIndex] && photos[clickedIndex].imageUrl === photo.imageUrl) index = clickedIndex;
                    }
                }
                photo = photos[index];
                window.openPhotoPreview(index, { photos: photos, originEl: triggerEl && triggerEl.getBoundingClientRect ? triggerEl : null });
                window.photoPreviewCurrent = photo;
                // 同步 chrome 需要等 hotfix 的 afterOpen（双 rAF + 打开动画）走完，
                // 否则按钮会在其后的重置里被改回来。这里在两个时间点各同步一次：
                // 30ms 覆盖快路径，480ms 兜底覆盖慢路径/动画较长的设备。
                setTimeout(function() { if (window.photoPreviewCurrent && window.photoPreviewCurrent.__xtjPostId === photo.__xtjPostId) syncPostPhotoPreviewChrome(window.photoPreviewCurrent); }, 30);
                setTimeout(function() { if (window.photoPreviewCurrent && window.photoPreviewCurrent.__xtjPostId === photo.__xtjPostId) syncPostPhotoPreviewChrome(window.photoPreviewCurrent); }, 480);
                return true;
            }
            window.openPostImagePreview = openPostImagePreview;
            window.syncPostPhotoPreviewChrome = syncPostPhotoPreviewChrome;

            window.openImageViewer = function (src, triggerEl) {
                function fallbackOpen() {
                    if (typeof window.forceClosePhotoPreview === 'function') {
                        try { window.forceClosePhotoPreview(); } catch (e) {}
                    } else if (typeof window.closePhotoPreview === 'function') {
                        try { window.closePhotoPreview(); } catch (e) {}
                    }
                    const viewer = document.getElementById('imgViewer');
                    const img = document.getElementById('ivImg');
                    const wrapper = document.getElementById('ivWrapper');
                    if (!viewer || !img || !wrapper) return;
                    ivResetZoom(true);
                    img.src = src;
                    viewer.removeAttribute('inert');
                    viewer.setAttribute('aria-hidden', 'false');
                    wrapper.classList.add('open-anim');
                    viewer.classList.add('img-transition');
                    img.classList.add('instant');
                    void img.offsetWidth;
                    img.classList.remove('instant');
                    viewer.classList.add('active');
                    setTimeout(function() { viewer.classList.add('show'); }, 10);
                    document.body.style.overflow = 'hidden';
                }
                var previewReady = typeof window.openPhotoPreview === 'function' &&
                    window.openPhotoPreview !== lazyOpenPhotoPreview &&
                    window.openPhotoPreview.__xtjHotfixWrapped === true;
                if (!previewReady && typeof ensurePhotoWallPreviewLoaded === 'function') {
                    ensurePhotoWallPreviewLoaded()
                        .catch(function() {
                            return new Promise(function(resolve) { setTimeout(resolve, 240); })
                                .then(function() { return ensurePhotoWallPreviewLoaded(); });
                        })
                        .then(function() {
                            if (!openPostImagePreview(src, triggerEl)) fallbackOpen();
                        })
                        .catch(function() {
                            fallbackOpen();
                        });
                    return;
                }
                if (openPostImagePreview(src, triggerEl)) return;
                fallbackOpen();
            };

            window.closeImageViewer = function () {
                const viewer = document.getElementById('imgViewer');
                const wrapper = document.getElementById('ivWrapper');
                if (!viewer || !wrapper) return;
                ivResetZoom(true);
                wrapper.classList.remove('open-anim');
                viewer.classList.remove('show');
                setTimeout(function() {
                    viewer.classList.remove('active');
                    viewer.classList.remove('img-transition');
                    viewer.setAttribute('inert', '');
                    viewer.setAttribute('aria-hidden', 'true');
                }, 300);
                document.body.style.overflow = '';
            };

            window.deletePostPhotoFromPreview = function() {
                var ctx = window.__xtjPhotoPreviewContext || null;
                var current = window.photoPreviewCurrent || null;
                if (current && current.__xtjSource === 'post') {
                    if (!ctx || ctx.kind !== 'post' || String(ctx.postId) !== String(current.__xtjPostId) || !ctx.canDelete || !current.__xtjCanDelete) {
                        showToast('仅发布者可删除');
                        return;
                    }
                    var identity = capturePostActionIdentity();
                    if (typeof window.closePhotoPreview === 'function') window.closePhotoPreview();
                    setTimeout(function() {
                        if (postActionIdentityCurrent(identity)) openDelete(ctx.postId, ctx.actorKey || '');
                    }, 60);
                    return;
                }
                if (typeof window.deletePhotoFromPreview === 'function') {
                    window.deletePhotoFromPreview();
                }
            };

            window.deleteCurrentPhoto = window.deletePostPhotoFromPreview;

            document.addEventListener('keydown', function (e) {
                if (e.key !== 'Escape') return;
                var iv = document.getElementById('imgViewer');
                if (iv && iv.classList.contains('active')) { closeImageViewer(); return; }
                var am = document.getElementById('announcementModal');
                if (am && am.classList.contains('active')) { closeAnnouncementModal(); return; }
                var sm = document.getElementById('statModal');
                if (sm && sm.classList.contains('active')) { closeModal('statModal'); return; }
                var cm = document.getElementById('commentModal');
                if (cm && cm.classList.contains('active')) { closeModal('commentModal'); return; }
            });

            const ivViewerEl = document.getElementById('imgViewer');
            const ivImgEl = document.getElementById('ivImg');

            // 判空保护：图片查看器元素缺失时跳过绑定，不得中断 core.js 后续逻辑
            if (ivViewerEl) {
            ivViewerEl.addEventListener('click', function (e) {
                if (Date.now() - ivTouchEndTime < 120) return;
                if (e.target === ivViewerEl || e.target === document.getElementById('ivWrapper')) {
                    closeImageViewer();
                }
            });

            ivViewerEl.addEventListener('contextmenu', function (e) {
                e.preventDefault();
            });

            ivViewerEl.addEventListener('touchstart', function (e) {
                if (e.target.closest('.iv-close')) return;
                if (e.touches.length === 2) {
                    e.preventDefault();
                    ivIsZooming = true;
                    const t = e.touches;
                    ivLastDist = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
                    ivStartTx = ivZoomState.tx;
                    ivStartTy = ivZoomState.ty;
                    ivStartScale = ivZoomState.scale;
                    const cx = (t[0].clientX + t[1].clientX) / 2;
                    const cy = (t[0].clientY + t[1].clientY) / 2;
                    ivPinchAnchorX = (cx - window.innerWidth / 2 - ivStartTx) / ivStartScale;
                    ivPinchAnchorY = (cy - window.innerHeight / 2 - ivStartTy) / ivStartScale;
                    ivImgEl.classList.add('instant');
                } else if (e.touches.length === 1) {
                    const now = Date.now();
                    if (now - ivLastTapTime < 320) {
                        clearTimeout(ivDoubleTapTimer);
                        ivLastTapTime = 0;
                        if (ivZoomState.scale > 1.5) {
                            ivResetZoom(false);
                        } else {
                            ivZoomAt(e.touches[0].clientX, e.touches[0].clientY, 2.5);
                        }
                        return;
                    }
                    ivLastTapTime = now;
                    ivDoubleTapTimer = setTimeout(() => { ivLastTapTime = 0; }, 350);

                    if (ivZoomState.scale > 1) {
                        ivIsPanning = true;
                        ivPanStartX = e.touches[0].clientX;
                        ivPanStartY = e.touches[0].clientY;
                        ivStartTx = ivZoomState.tx;
                        ivStartTy = ivZoomState.ty;
                        ivImgEl.classList.add('instant');
                    }
                }
            }, { passive: false });

            var _ivMoveTicking = false;
            ivViewerEl.addEventListener('touchmove', function (e) {
                if (ivIsZooming && e.touches.length === 2) {
                    e.preventDefault();
                    const t = e.touches;
                    const dist = Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
                    const totalRatio = dist / ivLastDist;
                    const newScale = Math.max(1, Math.min(6, ivStartScale * totalRatio));
                    const cx = (t[0].clientX + t[1].clientX) / 2;
                    const cy = (t[0].clientY + t[1].clientY) / 2;
                    ivZoomState.scale = newScale;
                    ivZoomState.tx = cx - window.innerWidth / 2 - ivPinchAnchorX * newScale;
                    ivZoomState.ty = cy - window.innerHeight / 2 - ivPinchAnchorY * newScale;
                    if (!_ivMoveTicking) {
                        _ivMoveTicking = true;
                        requestAnimationFrame(function() {
                            ivApplyTransform();
                            ivShowHint();
                            _ivMoveTicking = false;
                        });
                    }
                } else if (ivIsPanning && e.touches.length === 1) {
                    e.preventDefault();
                    const dx = e.touches[0].clientX - ivPanStartX;
                    const dy = e.touches[0].clientY - ivPanStartY;
                    ivZoomState.tx = ivStartTx + dx;
                    ivZoomState.ty = ivStartTy + dy;
                    if (!_ivMoveTicking) {
                        _ivMoveTicking = true;
                        requestAnimationFrame(function() {
                            ivApplyTransform();
                            _ivMoveTicking = false;
                        });
                    }
                }
            }, { passive: false });

            ivViewerEl.addEventListener('touchend', function (e) {
                ivTouchEndTime = Date.now();
                if (ivIsZooming) {
                    ivIsZooming = false;
                    if (ivZoomState.scale <= 1) {
                        ivImgEl.classList.remove('instant');
                        ivResetZoom(false);
                    } else {
                        setTimeout(() => ivImgEl.classList.remove('instant'), 50);
                    }
                }
                if (ivIsPanning) {
                    ivIsPanning = false;
                    ivImgEl.classList.remove('instant');
                }
            });

            ivViewerEl.addEventListener('wheel', function (e) {
                if (!ivViewerEl.classList.contains('active')) return;
                e.preventDefault();
                const delta = -e.deltaY * 0.002;
                const newScale = Math.max(1, Math.min(6, ivZoomState.scale * (1 + delta)));
                if (newScale === ivZoomState.scale) return;
                const cx = e.clientX;
                const cy = e.clientY;
                const ratio = newScale / ivZoomState.scale;
                ivZoomState.tx = cx - ratio * (cx - ivZoomState.tx);
                ivZoomState.ty = cy - ratio * (cy - ivZoomState.ty);
                ivZoomState.scale = newScale;
                ivApplyTransform();
                ivShowHint();
                if (ivZoomState.scale <= 1) {
                    ivResetZoom(true);
                }
            }, { passive: false });
            } // end if (ivViewerEl)

            // ===================== 浏览历史缓存 =====================
            // 帖子信息缓存：用于浏览历史与媒体标签
            const postInfoCache = {};
            // 挂到 window：登出清理 clearAllAuthState 中 window.postInfoCache 清理依赖此引用
            window.postInfoCache = postInfoCache;
            const VIEW_HISTORY_KEY = 'xtj_view_history';
            const VIEW_TRACK_TTL = 5 * 60 * 1000;
            const VIEW_HISTORY_MEDIA_LABEL = '(\u56fe\u7247/\u89c6\u9891)';
            const VIEW_HISTORY_DELETED_AUTHOR = '\u5df2\u5220\u9664\u7528\u6237';

            function normalizeViewHistoryText(value, fallback) {
                var text = String(value == null ? '' : value).trim();
                if (!text) return fallback;
                // ★ 修复：媒体标记检测关键词此前为编码损坏的乱码（永不匹配），
                // 替换为正常中文关键词，使媒体帖子的历史标签能正确显示
                if (text.indexOf('图片') !== -1 || text.indexOf('视频') !== -1 || text.indexOf('音频') !== -1 || text.indexOf('(图片/视频)') !== -1) return VIEW_HISTORY_MEDIA_LABEL;
                // ★ 修复：已删除用户标记检测关键词同上（乱码→正常中文）
                if (text.indexOf('已删除') !== -1 || text.indexOf('未知') !== -1) return VIEW_HISTORY_DELETED_AUTHOR;
                // 兼容旧数据：如果存储的是原始 JSON，解析出 text 字段
                if (text.startsWith('{') && text.indexOf('"__type"') !== -1) {
                    try { var pc = JSON.parse(text); if (pc && pc.text !== undefined) return pc.text || fallback; } catch(e) {}
                }
                return text;
            }

            function normalizeViewHistoryEntry(entry) {
                entry = entry || {};
                return Object.assign({}, entry, {
                    user_name: String(entry.user_name || '').trim(),
                    post_id: entry.post_id,
                    post_content: normalizeViewHistoryText(entry.post_content, VIEW_HISTORY_MEDIA_LABEL),
                    post_author: normalizeViewHistoryText(entry.post_author, VIEW_HISTORY_DELETED_AUTHOR),
                    media_url: String(entry.media_url || '').trim(),
                    media_type: String(entry.media_type || '').trim(),
                    viewed_at: entry.viewed_at || new Date().toISOString()
                });
            }

            function shouldKeepViewHistoryEntry(entry) {
                var viewer = String(entry && entry.user_name || '').trim();
                var author = String(entry && entry.post_author || '').trim();
                if (!viewer || !author || viewer === author) return false;
                // 过滤系统日志 marker，不允许在前台总浏览弹窗显示
                var mediaType = String(entry && entry.media_type || '').trim();
                if (/^__.*__$/.test(mediaType)) return false; // 以双下划线开头&结尾的系统记录
                // 过滤原始 JSON 字符串（device_id、ip、user_agent 等敏感信息不应出现在前台）
                var postContent = String(entry && entry.post_content || '');
                if (postContent.indexOf('"device_id"') !== -1 && postContent.indexOf('"ip"') !== -1) return false;
                if (postContent.indexOf('"browser_fingerprint_hash"') !== -1) return false;
                if (postContent.indexOf('"canvas_fingerprint_hash"') !== -1) return false;
                if (postContent.indexOf('"webgl_fingerprint_hash"') !== -1) return false;
                if (postContent.indexOf('"webrtc_local_ips"') !== -1) return false;
                return true;
            }

            function getViewHistory() {
                try {
                    var history = window.safeLocalStorageGetJSON(VIEW_HISTORY_KEY, []);
                    var changed = false;
                    var normalized = Array.isArray(history) ? history.map(function(entry) {
                        var next = normalizeViewHistoryEntry(entry);
                        if (!changed && JSON.stringify(next) !== JSON.stringify(entry || {})) changed = true;
                        return next;
                    }) : [];
                    var filtered = normalized.filter(function(entry) {
                        var keep = shouldKeepViewHistoryEntry(entry);
                        if (!keep) changed = true;
                        return keep;
                    });
                    if (changed) {
                        window.safeStorage.set(VIEW_HISTORY_KEY, JSON.stringify(filtered));
                    }
                    return filtered;
                } catch(e) { return []; }
            }

            // ===================== 浏览历史加载 =====================
            // 保存浏览历史：分页加载相关变量
            // (已收敛单一实现：旧 function saveViewHistory 声明为死代码，删除)
            saveViewHistory = function(entry) {
                const history = getViewHistory();
                var normalized = normalizeViewHistoryEntry(entry);
                var postId = String(normalized.post_id || normalized.postId || '').trim();
                var userName = String(normalized.user_name || normalized.userName || '').trim();
                // 去重：相同 post_id + user_name 的记录不重复添加
                var exists = postId ? history.some(function(h) {
                    return String(h.post_id || h.postId || '') === postId &&
                           String(h.user_name || h.userName || '') === userName;
                }) : false;
                if (!exists) {
                    history.unshift(normalized);
                    if (history.length > 500) history.length = 500;
                    window.safeStorage.set(VIEW_HISTORY_KEY, JSON.stringify(history));
                }
            };

            function canTrackViewNow(postId) {
                const key = `xtj_v_${encodeURIComponent(currentUser || '')}_${postId}`;
                const now = Date.now();
                var last = 0;
                try { last = Number(window.safeStorage.get(key) || 0); } catch (e) { last = 0; }
                if (viewTracked.has(key) && now - last < VIEW_TRACK_TTL) return false;
                if (last && now - last < VIEW_TRACK_TTL) return false;
                return true;
            }

            trackView = function(postId) {
                const key = `xtj_v_${encodeURIComponent(currentUser || '')}_${postId}`;
                if (!canTrackViewNow(postId)) return false;
                // ★ 修复：未登录时不记录浏览——静默返回（此前 throw + console.error
                // 导致每次滚动浏览都报错刷屏，且删除节流标记造成无限重复触发）。
                if (!currentUser || typeof window.xtjProtectedFetch !== 'function') return false;
                var viewOwner = currentUser, viewEpoch = _authStateEpoch;
                var identityCurrent = function() { return currentUser === viewOwner && _authStateEpoch === viewEpoch; };
                viewTracked.add(key);
                // ★ 修复：请求发出前先写节流键，防止键仅成功后写入期间
                // 1 秒内重复触发并发 POST（在途请求保护）
                window.safeStorage.set(key, String(Date.now()));
                setTimeout(async () => {
                    try {
                        if (!identityCurrent()) throw new Error('view_identity_changed');
                        var response = await window.xtjProtectedFetch('/api/post/view', {
                            method: 'POST', authOwner: viewOwner, authEpoch: viewEpoch,
                            body: JSON.stringify({ post_id: String(postId) })
                        });
                        var result = await response.json().catch(function() { return {}; });
                        if (!identityCurrent()) throw new Error('view_identity_changed');
                        if (!response.ok || !result.ok) throw new Error(result.error || 'view_record_failed');
                        var authoritativeViews = Number(result.views);
                        if (Number.isFinite(authoritativeViews)) {
                            var postEl = findBySafePostSelector(postId);
                            var statsEl = postEl && postEl.querySelector('.post-stats-text');
                            // ★ 修复：原用无锚点的 /\d+/ 替换，会命中文案里的**第一个**数字。
                            //   正常文案「浏览 1｜点赞 0｜评论 0」下恰好是浏览数，
                            //   但一旦文案改版（如「3 小时前 · 浏览 1」）就会把时间数字改掉。
                            //   改为锚定「浏览」/👁 后的数字，只替换目标位置。
                            if (statsEl && !setPostStatCount(statsEl, 'views', authoritativeViews)) {
                                statsEl.textContent = statsEl.textContent.replace(
                                    /((?:浏览|👁)\s*)(\d+)/,
                                    function (_m, prefix) { return prefix + String(authoritativeViews); }
                                );
                            }
                            var detailModal = document.getElementById('postDetailModal');
                            var detailStats = document.querySelector('#postDetailBody .post-detail-stats');
                            if (detailModal && detailModal.classList.contains('active') &&
                                String(window.__xtjPostDetailCurrentId || '') === String(postId) && detailStats && !setPostStatCount(detailStats, 'views', authoritativeViews)) {
                                detailStats.textContent = detailStats.textContent.replace(
                                    /((?:浏览|👁)\s*)(\d+)/,
                                    function (_m, prefix) { return prefix + String(authoritativeViews); }
                                );
                            }
                            if (Array.isArray(feedAllPosts)) {
                                feedAllPosts = feedAllPosts.map(function(post) {
                                    return post && String(post.id) === String(postId) ? Object.assign({}, post, { views: authoritativeViews }) : post;
                                });
                                if (typeof writeFeedCacheSnapshot === 'function') writeFeedCacheSnapshot();
                            }
                            var detailSnapshot = window.__xtjPostDetailSnapshot;
                            if (detailSnapshot && String(detailSnapshot.id) === String(postId)) { detailSnapshot.views = authoritativeViews; detailSnapshot.view_count = authoritativeViews; }
                            if (postInfoCache[postId]) postInfoCache[postId].views = authoritativeViews;
                        }
                        window.safeStorage.set(key, String(Date.now()));
                        if (result.recorded && currentUser && postInfoCache[postId]) {
                            var cachedPost = postInfoCache[postId];
                            var rawContent = cachedPost.content || '';
                            var displayContent = rawContent;
                            try { var pc = JSON.parse(rawContent); if (pc && pc.__type && pc.text !== undefined) { displayContent = pc.text; } } catch(e) {}
                            saveViewHistory({ user_name: currentUser, post_id: postId,
                                post_content: displayContent.length > 200 ? displayContent.slice(0, 200) + '...' : (displayContent || VIEW_HISTORY_MEDIA_LABEL),
                                post_author: cachedPost.user_name || VIEW_HISTORY_DELETED_AUTHOR,
                                media_url: cachedPost.media_url || '', media_type: cachedPost.media_type || '',
                                viewed_at: result.viewed_at || new Date().toISOString() });
                        }
                        updateFeedStats();
                    } catch (e) {
                        viewTracked.delete(key);
                        try { window.safeStorage.remove(key); } catch (_) {}
                        if (identityCurrent()) console.error(e);
                    }
                }, 1000);
                return true;
            };
            window.xtjTrackPostView = trackView;
            window.xtjCanTrackPostView = canTrackViewNow;
            window.xtjGetPostById = function(postId) {
                var found = Array.isArray(feedAllPosts) ? feedAllPosts.find(function(post) {
                    return post && String(post.id) === String(postId);
                }) : null;
                var detail = window.__xtjPostDetailSnapshot;
                return (detail && String(detail.id) === String(postId) ? detail : null) || found || postInfoCache[postId] || null;
            };

            let feedPage = 1;
            const FEED_PAGE_SIZE = 20;
            let feedEndReached = false;
            // 未登录访客只能看到最新 10 条；末尾提示改成「登录查看更早的帖子」。
            let feedGuestLimited = false;
            let feedAllPosts = [];
            let feedAllComments = [];
            let feedAllLikes = [];
            let feedScrollObserver = null;
            let feedLoadRequestId = 0;
            let feedStateVersion = 0;
            let feedInteractionMutationVersion = 0;
            var deletedPostCommentIds = new Set();
            var deletedPostIds = deletedPostIds || new Set();
            var engagementRefreshTimers = new Map();
            let feedNextOffset = 0;
            let feedNextCursor = null;
            let feedLoadedPages = [];
            let feedPageFetchPending = false;
            // FIX FEED-STALL-02: feedPageFetchPending 是"有没有分页请求在途"的全局锁。
            //   旧实现在 finally 里用 `requestId === feedLoadRequestId` 判断是否解锁 ——
            //   一旦请求被更新的 loadFeed 顶掉，旧请求的 finally 就不再解锁，而新请求
            //   可能已经结束，于是锁永久为 true：loadMoreFeedPosts 第一行直接 return，
            //   无限滚动彻底失效（用户侧就是"滑到底部再也没有反应/只剩没有更多"）。
            //   改为令牌所有权：只有最后持有锁的那次请求负责解锁。
            //   计数器放在 window 上并就地自增：这段代码会被测试按片段单独执行，
            //   闭包变量/辅助函数都不在片段里，不能依赖。
            //   （用法：lock = window.__xtjFeedFetchLockSeq = (Number(window.__xtjFeedFetchLockSeq)||0)+1）
            // ★ 修复：加载更多失败后置位，哨兵不再自动触发（防无限重复请求），
            // 需用户点击错误提示"重试"才清除并重新加载
            let feedLoadMoreFailed = false;

            window.__xtjResetPostState = function() {
                window.__xtjCoreFeedReady = false;
                feedLoadRequestId++;
                feedInteractionMutationVersion++;
                feedPageFetchPending = false;
                feedLoadMoreFailed = false;
                // 账号切换/重置时取消"哨兵仍在视口就自动续拉"的补拉定时器，
                // 否则它可能在清空后的新账号列表上提前触发一次空跑。
                try { clearTimeout(_feedAutoContinueTimer); } catch (_autoTimerClear) {}
                _feedAutoContinueTimer = 0;
                feedPage = 1;
                feedEndReached = false;
                feedGuestLimited = false;
                feedNextOffset = 0;
                feedNextCursor = null;
                feedLoadedPages = [];
                feedAllPosts = [];
                feedAllComments = [];
                feedAllLikes = [];
                if (typeof _resetCommentExpandState === 'function') _resetCommentExpandState();
                if (typeof closePostVisibilityModal === 'function') closePostVisibilityModal();
                try {
                    if (window.XtjPostComposerMedia && typeof window.XtjPostComposerMedia.clear === 'function') window.XtjPostComposerMedia.clear();
                    if (typeof window.resetPostPreview === 'function') window.resetPostPreview();
                    var _fInp = document.getElementById('fileInp'); if (_fInp) _fInp.value = '';
                    var _pInp = document.getElementById('postInp'); if (_pInp) _pInp.value = '';
                } catch (_) {}
                deletedPostCommentIds.clear();
                engagementRefreshTimers.forEach(function(timer) { clearTimeout(timer); }); engagementRefreshTimers.clear();
                likeOperations = Object.create(null);
                window.isPinningPost = false;
                postPinFlight = null;
                window.isTogglingPostVisibility = false;
                postVisibilityFlight = null;
                if (_persistLikesTimer) clearTimeout(_persistLikesTimer);
                _persistLikesTimer = null;
                if (feedCacheWriteTimer) clearTimeout(feedCacheWriteTimer);
                feedCacheWriteTimer = null;
                Object.keys(_pendingCardPatchTimers || {}).forEach(function(key) {
                    clearTimeout(_pendingCardPatchTimers[key].timer);
                });
                _pendingCardPatchTimers = {};
                if (feedScrollObserver) feedScrollObserver.disconnect();
                if (window.__xtjRunMentionCleanups) window.__xtjRunMentionCleanups();
                resetPostActionModals();
                closePostToolsMenu(true);
                document.querySelectorAll('.post-tool-critique').forEach(function(panel) {
                    if (panel.__aiSession) { panel.__aiSession.isClosed = true; panel.__aiSession.controller.abort(); }
                });
                if (window.__xtjCancelPostDetail) window.__xtjCancelPostDetail();
                upcRequestSeq++;
                upcTargetUser = null;
                if (typeof window.__xtjCloseAuthorPosts === 'function') window.__xtjCloseAuthorPosts();
                var authorModal = document.getElementById('userProfileModal');
                if (authorModal) authorModal.classList.remove('active');
                Object.keys(postInfoCache).forEach(function(key) { delete postInfoCache[key]; });
                resetFeedDomTrimmed();
                markFeedStateChanged();
                var feed = document.getElementById('feed');
                if (feed) feed.textContent = '';
            };

            function markFeedStateChanged() {
                feedStateVersion += 1;
                feedVisiblePostsCache = null;
                feedMapsCache = null;
                return feedStateVersion;
            }

            function markFeedInteractionChanged() {
                feedInteractionMutationVersion++;
                markFeedStateChanged();
            }

            window.__xtjApplyCommentDeletion = function(commentId, result, postId) {
                var rows = (feedAllComments || []).concat(window.__xtjPostDetailComments || [], window.__xtjPostDetailRecentComments || [], profileActivityState.comments || []);
                var removed = new Set((result.deleted_comment_ids || [commentId]).map(String));
                // Also cover older backends and replies already loaded locally.
                var changed = true;
                while (changed) { changed = false; rows.forEach(function(row) {
                    if (removed.has(String(row.parent_comment_id)) && !removed.has(String(row.id))) { removed.add(String(row.id)); changed = true; }
                }); }
                var pid = String(result.post_id || postId || '');
                var newlyRemoved = Array.from(removed).filter(function(id) { return !deletedPostCommentIds.has(id); }).length;
                removed.forEach(function(id) { deletedPostCommentIds.add(id); });
                feedAllComments = (feedAllComments || []).filter(function(row) { return !removed.has(String(row.id)); });
                var ownRemoved = (profileActivityState.comments || []).filter(function(row) { return removed.has(String(row.id)); }).length;
                profileActivityState.comments = (profileActivityState.comments || []).filter(function(row) { return !removed.has(String(row.id)); });
                if (profileActivityState.totals) profileActivityState.totals.comments = Math.max(0, Number(profileActivityState.totals.comments || 0) - ownRemoved);
                (feedAllPosts || []).forEach(function(post) {
                    if (String(post.id) !== pid) return;
                    if (Number.isFinite(Number(result.comment_count))) post.comment_count = Number(result.comment_count);
                    else if (Number.isFinite(post.comment_count)) post.comment_count = Math.max(0, post.comment_count - newlyRemoved);
                });
                if (window.__xtjApplyPostDetailComment) window.__xtjApplyPostDetailComment('DELETE', { id: commentId, post_id: pid || null, deleted_comment_ids: Array.from(removed), comment_count: result.comment_count });
                markFeedInteractionChanged();
                return removed;
            };
            window.__xtjScheduleEngagementRefresh = function(postId) {
                var key=String(postId),owner=currentUser,epoch=_authStateEpoch;
                if(engagementRefreshTimers.has(key))clearTimeout(engagementRefreshTimers.get(key));
                engagementRefreshTimers.set(key,setTimeout(async function(){
                    engagementRefreshTimers.delete(key);
                    var version=feedInteractionMutationVersion;
                    try{
                        var response=await window.xtjOptionalAuthFetch('/api/post/detail/'+encodeURIComponent(key)+'/relations/engagement',{authOwner:owner,authEpoch:epoch,timeoutMs:12000,background:true});
                        var body=await response.json();
                        if(owner!==currentUser||epoch!==_authStateEpoch||version!==feedInteractionMutationVersion||!response.ok||!body.ok||!body.stats||likeOperations[key]&&likeOperations[key].running)return;
                        var stats=body.stats;
                        (feedAllPosts||[]).forEach(function(post){if(String(post.id)===key)Object.assign(post,stats);});
                        var detail=window.__xtjPostDetailSnapshot;if(detail&&String(detail.id)===key)Object.assign(detail,stats);
                        markFeedStateChanged();schedulePostCardPatch(key);
                        if(window.__xtjPatchPostDetailInteractions)window.__xtjPatchPostDetailInteractions(key);
                    }catch(_){}
                },250));
            };

            function syncPostInfoCache(post) {
                var normalized = normalizePost(post || {});
                if (!normalized || !normalized.id) return;
                postInfoCache[normalized.id] = {
                    id: normalized.id,
                    content: normalized.content || '',
                    user_name: normalized.user_name || '',
                    media_url: normalized.media_url || '',
                    media_type: normalized.media_type || '',
                    media_items: normalized.media_items || [],
                    created_at: normalized.created_at || '',
                    views: Number(normalized.views || 0)
                };
                ['ip_region_status','ip_region_text','ip_province','ip_city','ip_lookup_started_at','ip_resolved_at',
                    'location_name','location_province','location_city','location_district','location_level','_contentMeta'].forEach(function(key) {
                    if (Object.prototype.hasOwnProperty.call(normalized,key)) postInfoCache[normalized.id][key] = normalized[key];
                });
            }
            let feedVisiblePostsCache = null; // 缓存过滤后的帖子
            let feedMapsCache = null; // 缓存 buildPostMaps 结果

            // 无限滚动监听

            // 无限滚动监听
            function setupFeedInfiniteScroll() {
                if (feedScrollObserver) feedScrollObserver.disconnect();
                
                const feed = document.getElementById('feed');
                const observer = new IntersectionObserver((entries) => {
                    entries.forEach(entry => {
                        if (entry.isIntersecting && !feedLoadMoreFailed) {
                            loadMoreFeedPosts();
                        }
                    });
                }, { rootMargin: '200px' });
                
                // 在 feed 底部添加哨兵元素（sentinel）
                let sentinel = document.getElementById('feedSentinel');
                if (!sentinel) {
                    sentinel = document.createElement('div');
                    sentinel.id = 'feedSentinel';
                    sentinel.style.height = '1px';
                    feed.appendChild(sentinel);
                }
                observer.observe(sentinel);
                feedScrollObserver = observer;
            }


            // 构建帖子评论/点赞映射（用于渲染）
            function buildPostMaps(comments, likes) {
                const commentMap = {};
                const likeMap = {};
                const likeUserMap = {};

                comments.forEach(c => {
                    if (!commentMap[c.post_id]) commentMap[c.post_id] = [];
                    commentMap[c.post_id].push(c);
                });

                likes.forEach(l => {
                    if (!likeMap[l.post_id]) likeMap[l.post_id] = [];
                    likeMap[l.post_id].push(l);
                    makeLikeLookupKeys(l.post_id, l.actor_key, l.user_name).forEach(function(key) {
                        likeUserMap[key] = true;
                    });
                });

                return { commentMap, likeMap, likeUserMap };
            }

            // 缓存头像 URL

            async function loadAvatarsForUsers(usernames) {
                var normalizedUsers = Array.from(new Set(
                    (usernames || [])
                        .map(function(value) {
                            return String(value || '').trim();
                        })
                        .filter(Boolean)
                ));

                if (normalizedUsers.length === 0) return;
                try {
                    var cachedAvatars = readAvatarCacheFromStorage();
                    normalizedUsers.forEach(function(username) {
                        if (username && cachedAvatars[username] && !avatarCache[username]) {
                            avatarCache[username] = cachedAvatars[username];
                        }
                    });
                } catch (e) {}

                // P7: 只为没有新鲜缓存（TTL 内）的用户发起批量请求。
                // confirmed_none / has_avatar / fetch_failed 在 TTL 内均不重查。
                var uncached = normalizedUsers.filter(function(username) {
                    return !hasFreshAvatarCache(username);
                });
                if (uncached.length === 0) return;
                var requestedEntries={};uncached.forEach(function(name){requestedEntries[name]=avatarCache[name];});
                try {
                    var resp = await fetch(API_BASE + '/api/avatar/batch', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'include',
                        body: JSON.stringify({ users: uncached })
                    });
                    var result = await resp.json();
                    if (resp.ok && result.ok && result.avatars) {
                        var avatars = result.avatars;
                        var keys = Object.keys(avatars);
                        for (var ki = 0; ki < keys.length; ki++) {
                            var k = keys[ki];
                            if(avatarCache[k]!==requestedEntries[k])continue;
                            // P7: null → confirmed_none；有 URL → has_avatar
                            if (avatars[k]) {
                                setAvatarCacheEntry(k, 'has_avatar', avatars[k]);
                            } else if (avatars[k] === null) {
                                setAvatarCacheEntry(k, 'confirmed_none', null);
                            }
                        }
                        // 写入本地缓存，避免下次访问重新请求
                        try {
                            var cachedAvatars = readAvatarCacheFromStorage();
                            for (var ki2 = 0; ki2 < keys.length; ki2++) {
                                var k2 = keys[ki2];
                                if (avatars[k2]) {
                                    cachedAvatars[k2] = { state: 'has_avatar', url: avatars[k2], fetched_at: Date.now() };
                                } else if (avatars[k2] === null) {
                                    cachedAvatars[k2] = { state: 'confirmed_none', url: null, fetched_at: Date.now() };
                                }
                            }
                            writeAvatarCacheToStorage(cachedAvatars);
                        } catch(e) {}
                    } else {
                        // P7: 批量接口失败时降级到旧缓存（与单用户接口一致）
                        uncached.forEach(function(username) {
                            setAvatarCacheEntry(username, 'fetch_failed', null);
                        });
                    }
                } catch(e) {
                    // P7: 网络异常时降级到旧缓存（与单用户接口一致）
                    uncached.forEach(function(username) {
                        setAvatarCacheEntry(username, 'fetch_failed', null);
                    });
                    console.error('批量头像加载失败:', e);
                }
            }

            // eager：评论头像很小又常在折叠/展开动画中的容器里，懒加载在那里可能一直不触发，头像就停在首字母。
            function renderAvatarContent(username, avatarUrl, eager) {
                var safeUser = String(username || '').trim();
                var fallbackInitial = (Array.from(safeUser)[0] || '?').toUpperCase();
                var fallbackSpan = '<span class="avatar-fallback" data-user-name="' + escapeHtml(safeUser) + '">' + escapeHtml(fallbackInitial) + '</span>';
                if (avatarUrl && sanitizeUrl(avatarUrl)) {
                    return '<img class="avatar-image" src="' + escapeHtml(sanitizeUrl(avatarUrl)) +
                        '" alt="' + escapeHtml(safeUser) + '" data-user-name="' + escapeHtml(safeUser) +
                        '" loading="' + (eager ? 'eager' : 'lazy') + '" decoding="async" style="opacity:0;transition:opacity 0.2s"' +
                        ' onload="this.style.opacity=\'1\';var p=this.closest(\'.avatar\')||this.closest(\'.profile-detail-avatar\');if(p){p.classList.add(\'has-image\');}"' +
                        ' onerror="var rn=+this.getAttribute(\'data-retry\')||0;if(rn<2){this.setAttribute(\'data-retry\',rn+1);var re=this,rb=(re.getAttribute(\'src\')||\'\').split(\'#\')[0];setTimeout(function(){re.src=rb+\'#r\'+(rn+1)},800*(rn+1));return}var p=this.closest(\'.avatar\')||this.closest(\'.profile-detail-avatar\');if(p){p.classList.remove(\'has-image\');this.remove();var f=p.querySelector(\'.avatar-fallback\');if(f)f.style.visibility=\'visible\'};var u=this.getAttribute(\'data-user-name\');if(u&&window.__xtjInvalidateAvatarCache)window.__xtjInvalidateAvatarCache(u)">' +
                        fallbackSpan;
                }
                return fallbackSpan;
            }

            function getAvatarHtml(username, post) {
                var safeUser = String(username || '').trim();
                var fallbackInitial = (Array.from(safeUser)[0] || '?').toUpperCase();
                var avatarUrl = getAvatarUrl(safeUser) || '';

                if (!avatarUrl && safeUser) {
                    try {
                        var cachedAvatars = readAvatarCacheFromStorage();
                        if (cachedAvatars[safeUser] && cachedAvatars[safeUser].url) {
                            avatarCache[safeUser] = cachedAvatars[safeUser];
                            avatarUrl = cachedAvatars[safeUser].url;
                        }
                    } catch (e) {}
                }

                var safeName = escapeHtml(safeUser);
                var safeNameJs = safeJsStr(safeUser);
                var authorAttrs = ' role="button" tabindex="0" aria-label="查看 ' + safeName + ' 的动态" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();this.click();}"';

                if (avatarUrl && sanitizeUrl(avatarUrl)) {
                    return '<div class="avatar-wrap"' + authorAttrs + ' onclick="openUserProfile(\'' +
                        safeNameJs +
                        '\')" data-user-name="' + safeName +
                        '"><div class="avatar clickable">' +
                        renderAvatarContent(safeUser, avatarUrl) +
                        '</div></div>';
                }

                return '<div class="avatar clickable"' + authorAttrs + ' onclick="openUserProfile(\'' +
                    safeNameJs +
                    '\')" data-user-name="' + safeName +
                    '">' +
                    escapeHtml(fallbackInitial) +
                    '</div>';
            }

            // DEPRECATED_DO_NOT_EDIT ====== [??????]
            function getPostFilterUserAvatar(username) {
                var safeName = escapeHtml(username || "");
                var avatarUrl = getAvatarUrl(username);
                // ★ 修复（XSS 防护一致性）：此前只做 escapeHtml，未过 sanitizeUrl 协议白名单。
                //   若缓存/服务端下发 `javascript:` 或 `data:text/html` 形态 URL，会直接进 src。
                //   与本文件 renderAvatarContent（1678 行）保持一致，统一走 sanitizeUrl。
                if (avatarUrl && sanitizeUrl(avatarUrl)) {
                    return '<span class="post-user-chip-avatar"><img loading="lazy" decoding="async" src="' + escapeHtml(sanitizeUrl(avatarUrl)) + '" alt="' + safeName + '"></span>';
                }
                try {
                    var cachedAvatars = readAvatarCacheFromStorage();
                    if (cachedAvatars[username] && cachedAvatars[username].url && sanitizeUrl(cachedAvatars[username].url)) {
                        avatarCache[username] = cachedAvatars[username];
                        return '<span class="post-user-chip-avatar"><img loading="lazy" decoding="async" src="' + escapeHtml(sanitizeUrl(cachedAvatars[username].url)) + '" alt="' + safeName + '"></span>';
                    }
                } catch(e) {}
                return '<span class="post-user-chip-avatar">' + escapeHtml((username || "?").slice(0, 1).toUpperCase()) + '</span>';
            }

            function renderPostFilterUsers() {
                var list = document.getElementById("postUserQuickList");
                var input = document.getElementById("postUserFilter");
                var resetBtn = document.getElementById("postUserFilterReset");
                if (!list || !input) return;
                var activeUser = String(input.value || "").trim();
                if (resetBtn) resetBtn.style.visibility = activeUser ? "visible" : "hidden";
                if (postFilterUsersLoading && !postFilterUsers.length) {
                    list.innerHTML = renderPostFilterUserLoader();
                    return;
                }
                var users = Array.isArray(postFilterUsers) ? postFilterUsers : [];
                if (!users.length) {
                    list.innerHTML = '<div class="post-user-chip is-empty">\u6682\u65e0\u53ef\u7b5b\u9009\u7528\u6237</div>';
                    return;
                }
                var html = [
                    '<button type="button" class="post-user-chip' + (!activeUser ? ' is-active' : '') + '" onclick="selectPostFilterUser(\'\')">' +
                        '<span class="post-user-chip-avatar">\u5168</span>' +
                        '<span class="post-user-chip-name">\u5168\u90e8\u7528\u6237</span>' +
                    '</button>'
                ];
                users.forEach(function(username) {
                    var safeJsName = safeJsStr(String(username));
                    html.push(
                        '<button type="button" class="post-user-chip' + (activeUser === username ? ' is-active' : '') + '" onclick="selectPostFilterUser(\'' + safeJsName + '\')">' +
                            getPostFilterUserAvatar(username) +
                            '<span class="post-user-chip-name">' + escapeHtml(username) + '</span>' +
                        '</button>'
                    );
                });
                list.innerHTML = html.join("");
            }

            async function loadPostFilterUsers(forceRefresh) {
                if (postFilterUsersLoading) return;
                if (postFilterUsersLoaded && !forceRefresh) {
                    renderPostFilterUsers();
                    return;
                }
                // ★ 2026-09-26（审计 P2-3）：记录加载时间，供 toggleFilterPanel 做 TTL 判断
                window.__xtjPostFilterUsersLoadedAt = Date.now();
                var loadSeq = ++postFilterUsersLoadSeq;
                postFilterUsersLoading = true;
                renderPostFilterUsers();
                if (postFilterUsersLoadTimer) clearTimeout(postFilterUsersLoadTimer);
                postFilterUsersLoadTimer = setTimeout(function() {
                    if (loadSeq !== postFilterUsersLoadSeq) return;
                    postFilterUsersLoading = false;
                    renderPostFilterUsers();
                }, 2400);
                try {
                    var authRes = await window.xtjOptionalAuthFetch('/api/feed/authors');
                    if (!authRes.ok) throw new Error('authors_query_failed');
                    var authorPayload = await authRes.json();
                    if (!authorPayload || !authorPayload.ok) throw new Error('authors_query_failed');
                    var seen = Object.create(null);
                    postFilterUsers = (authorPayload.authors || []).map(function(name) {
                        return String(name || "").trim();
                    }).filter(function(name) {
                        if (!name || seen[name]) return false;
                        seen[name] = true;
                        return true;
                    }).sort(function(a, b) {
                        return a.localeCompare(b, "zh-Hans-CN");
                    });
                    postFilterUsersLoaded = true;
                    if (postFilterUsers.length) {
                        await Promise.race([
                            loadAvatarsForUsers(postFilterUsers),
                            new Promise(function(resolve) { setTimeout(resolve, 1800); })
                        ]);
                    }
                } catch (e) {
                    console.error("[post-filter-users] load failed", e);
                    if (!postFilterUsers.length) {
                        var fallbackSeen = Object.create(null);
                        postFilterUsers = (feedAllPosts || []).map(function(post) {
                            return post && post.user_name ? String(post.user_name).trim() : "";
                        }).filter(function(name) {
                            if (!name || fallbackSeen[name]) return false;
                            fallbackSeen[name] = true;
                            return true;
                        }).sort(function(a, b) {
                            return a.localeCompare(b, "zh-Hans-CN");
                        });
                    }
                } finally {
                    if (loadSeq === postFilterUsersLoadSeq) {
                        stopPostFilterUsersLoading();
                    }
                    renderPostFilterUsers();
                }
            }

            window.selectPostFilterUser = function(userName) {
                var input = document.getElementById("postUserFilter");
                if (input) input.value = userName || "";
                renderPostFilterUsers();
                window.applyPostFilters();
            };

            // ===== 帖子里的歌曲链接（网易云音乐 / QQ 音乐 / Apple Music）显示成歌曲卡片 =====
            // App 里点「复制链接」，粘贴进发帖框，发出去后这里自动变成卡片；解析由服务端 /api/music/resolve 完成，帖子正文不变。
            var MUSIC_HOST = /^(?:(?:y\.)?music\.163\.com|163cn\.tv|(?:music|embed\.music|itunes)\.apple\.com|(?:(?:i2?|c6?)\.)?y\.qq\.com)$/i;
            function findMusicLink(text) {
                var re = /https?:\/\/[^\s<>"'，。！？、）)\]】]+/gi, m;
                while ((m = re.exec(String(text || '')))) {
                    try { var u = new URL(m[0]); if (MUSIC_HOST.test(u.hostname) && !u.username && !u.password) return m[0]; } catch (_) {}
                }
                return null;
            }
            function musicPlatformName(url) {
                try {
                    var host = new URL(url).hostname.toLowerCase();
                    return /(?:music\.163\.com|163cn\.tv)$/.test(host) ? '网易云音乐' : /apple\.com$/.test(host) ? 'Apple Music' : /qq\.com$/.test(host) ? 'QQ音乐' : '歌曲链接';
                } catch (_) { return '歌曲链接'; }
            }
            function musicCardHtml(link) {
                var safe = escapeHtml(link);
                return '<a class="xtj-music-card is-pending" href="' + safe + '" target="_blank" rel="noopener noreferrer" data-music-url="' + safe + '" onclick="event.stopPropagation()">' +
                    '<span class="xtj-music-cover" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V6l10-2v12"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="16.5" cy="16" r="2.5"/></svg></span>' +
                    '<span class="xtj-music-main"><b class="xtj-music-title">歌曲链接</b><span class="xtj-music-sub">' + escapeHtml(musicPlatformName(link)) + '</span></span></a>';
            }
            // 2026-11-12（用户要求）：正文里的普通网址可以点击。只认 http/https，逐段转义后再拼链接；
            //   带账号密码的地址、解析不了的地址保持纯文字；结尾的标点不算进链接；新窗口打开且不带来源页。
            function linkifyPostText(text) {
                var source = String(text || ''), re = /https?:\/\/[^\s<>"'，。！？、；：（）【】《》「」]+/gi, out = '', last = 0, m;
                while ((m = re.exec(source))) {
                    var raw = m[0].replace(/[.,;:!?)\]}]+$/, ''), ok = false;
                    try { var u = new URL(raw); ok = (u.protocol === 'http:' || u.protocol === 'https:') && !u.username && !u.password && !!u.hostname; } catch (_) { ok = false; }
                    if (!ok) continue;
                    out += escapeHtml(source.slice(last, m.index)) + '<a class="post-content-link" href="' + escapeHtml(raw) + '" target="_blank" rel="noopener noreferrer nofollow" onclick="event.stopPropagation()">' + escapeHtml(raw) + '</a>';
                    last = m.index + raw.length;
                    re.lastIndex = last;
                }
                return (out + escapeHtml(source.slice(last))).replace(/\n/g, '<br>');
            }
            function buildPostContentHtml(content) {
                var text = String(content || ''), link = findMusicLink(text);
                // ★ 修复：多行帖正文换行——转义后把 \n 替换为 <br>（与 early-feed.js 行为一致）；
                // 仅作用于 feed 正文渲染，评论/标题等不走本函数，不受影响。
                if (!link) return linkifyPostText(text);
                // 链接本身换成下面的卡片；链接前后的文字（比如 App 生成的「分享…的单曲」）保留。
                var caption = text.replace(link, '').replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n').replace(/\s*[（(]\s*来自[^)）]*[)）]\s*$/, '').replace(/\s*[：:]\s*$/, '').trim();
                return (caption ? linkifyPostText(caption) : '') + musicCardHtml(link);
            }
            var musicCards = (function() {
                var KEY = 'xtj_music_cards_v1', TTL = 7 * 86400000, memory = Object.create(null), pending = Object.create(null), audio = null, playing = null, progressHandler = null, stateHandler = null;
                try { var saved = JSON.parse(localStorage.getItem(KEY) || '{}'); Object.keys(saved).forEach(function(url) { if (saved[url] && Date.now() - saved[url].at < TTL) memory[url] = saved[url].card; }); } catch (_) {}
                function persist() {
                    try {
                        var out = {}, keys = Object.keys(memory).filter(function(url) { return memory[url]; }).slice(-60);
                        keys.forEach(function(url) { out[url] = { at: Date.now(), card: memory[url] }; });
                        localStorage.setItem(KEY, JSON.stringify(out));
                    } catch (_) {}
                }
                // E-M5: 音乐解析加全局并发上限（同时最多 3 个），不同链接排队等候；
                // 同一链接仍按 pending map 去重，缓存仍只留 60 条。
                var MUSIC_RESOLVE_MAX = 3;
                var resolveActive = 0, resolveQueue = [], negCache = Object.create(null);
                function pumpResolveQueue() {
                    while (resolveActive < MUSIC_RESOLVE_MAX && resolveQueue.length) resolveQueue.shift()();
                }
                function resolve(url) {
                    if (!url) return Promise.resolve(null);
                    if (url in memory) return Promise.resolve(memory[url]);
                    if (negCache[url] && negCache[url] > Date.now()) return Promise.resolve(null);
                    if (pending[url]) return pending[url];
                    var task = new Promise(function(done) {
                        function start() {
                            resolveActive++;
                            fetch(API_BASE + '/api/music/resolve?url=' + encodeURIComponent(url)).then(function(res) { return res.ok ? res.json() : null; })
                                .then(function(data) {
                                    var card = data && data.ok && data.card ? data.card : null;
                                    if (card) { delete negCache[url]; memory[url] = card; persist(); }
                                    else { negCache[url] = Date.now() + 300000; }
                                    return card;
                                })
                                .catch(function() { negCache[url] = Date.now() + 60000; return null; })
                                .then(function(card) { delete pending[url]; resolveActive--; pumpResolveQueue(); done(card); });
                        }
                        if (resolveActive < MUSIC_RESOLVE_MAX) start();
                        else resolveQueue.push(start);
                    });
                    return pending[url] = task;
                }
                // 30s 试听：图标是居中矢量 SVG；进度环由 12 个 transform/opacity 刻度组成，
                // 底条用 scaleX。全程只动合成属性，不写布局属性。
                function musicTicksHtml() {
                    var out = '';
                    for (var i = 0; i < 12; i++) out += '<i style="transform:rotate(' + (i * 30) + 'deg) translateY(-20px)"></i>';
                    return '<span class="xtj-music-ticks" aria-hidden="true">' + out + '</span>';
                }
                function setPlayUi(button, on, buffering) {
                    if (!button) return;
                    button.classList.toggle('on', !!on);
                    button.classList.toggle('is-buffering', !!buffering);
                    button.setAttribute('aria-label', on ? '暂停试听' : '试听 30 秒');
                }
                function resetPreviewProgress(button, bar) {
                    if (bar && bar.firstElementChild) bar.firstElementChild.style.transform = 'scaleX(0)';
                    if (button) Array.prototype.forEach.call(button.querySelectorAll('.xtj-music-ticks i'), function(tick) { tick.style.opacity = ''; });
                }
                function renderPreviewProgress(button, bar) {
                    if (!audio || !isFinite(audio.duration) || audio.duration <= 0) return;
                    var limit = Math.min(30, audio.duration);
                    var ratio = Math.max(0, Math.min(1, (audio.currentTime || 0) / limit));
                    if (bar && bar.firstElementChild) bar.firstElementChild.style.transform = 'scaleX(' + ratio.toFixed(3) + ')';
                    if (!button) return;
                    var ticks = button.querySelectorAll('.xtj-music-ticks i'), active = Math.round(ratio * ticks.length);
                    for (var i = 0; i < ticks.length; i++) ticks[i].style.opacity = i < active ? '1' : '';
                }
                function fill(el, card) {
                    if (!el || !el.isConnected) return;
                    if (!card) {
                        el.classList.remove('is-pending');
                        el.classList.add('is-unresolved');
                        return;
                    }
                    el.classList.remove('is-pending', 'is-unresolved'); el.classList.add('has-card', 'platform-' + card.platform);
                    if (/^https:\/\//.test(card.url || '')) el.setAttribute('href', card.url);
                    var cover = el.querySelector('.xtj-music-cover');
                    if (cover && /^https:\/\//.test(card.cover || '')) cover.innerHTML = '<img src="' + escapeHtml(card.cover) + '" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">';
                    el.querySelector('.xtj-music-title').textContent = card.title || '歌曲链接';
                    el.querySelector('.xtj-music-sub').textContent = [card.artist, card.platformName].filter(Boolean).join(' · ');
                    if (/^https:\/\//.test(card.previewUrl || '') && !el.querySelector('.xtj-music-play')) {
                        var play = document.createElement('button');
                        play.type = 'button'; play.className = 'xtj-music-play'; play.setAttribute('aria-label', '试听 30 秒');
                        play.innerHTML = '<svg class="xtj-music-ico" viewBox="0 0 24 24" aria-hidden="true" focusable="false">' +
                            '<path class="xtj-music-glyph-play" d="M8.5 5.8v12.4L19 12z"/>' +
                            '<path class="xtj-music-glyph-pause" d="M7.5 5.8h3.2v12.4H7.5zm5.8 0h3.2v12.4h-3.2z"/></svg>' + musicTicksHtml();
                        var bar = document.createElement('span');
                        bar.className = 'xtj-music-progress'; bar.setAttribute('aria-hidden', 'true'); bar.innerHTML = '<i></i>';
                        play.addEventListener('click', function(event) {
                            event.preventDefault(); event.stopPropagation();
                            if (playing === play) { audio.pause(); return; }
                            if (!audio) audio = new Audio();
                            audio.onended = audio.onpause = null;
                            if (progressHandler) { audio.removeEventListener('timeupdate', progressHandler); progressHandler = null; }
                            if (stateHandler) { audio.removeEventListener('playing', stateHandler); audio.removeEventListener('waiting', stateHandler); stateHandler = null; }
                            if (playing) { setPlayUi(playing, false, false); resetPreviewProgress(playing, playing.parentNode && playing.parentNode.querySelector('.xtj-music-progress')); }
                            audio.src = card.previewUrl; playing = play; setPlayUi(play, true, true);
                            var currentPlay = play, currentBar = bar;
                            progressHandler = function() { if (playing === currentPlay) renderPreviewProgress(currentPlay, currentBar); };
                            stateHandler = function(ev) { if (playing === currentPlay) setPlayUi(currentPlay, true, ev && ev.type === 'waiting'); };
                            audio.addEventListener('timeupdate', progressHandler);
                            audio.addEventListener('playing', stateHandler);
                            audio.addEventListener('waiting', stateHandler);
                            var releaseAudioHandlers = function() {
                                if (progressHandler) { audio.removeEventListener('timeupdate', progressHandler); progressHandler = null; }
                                if (stateHandler) { audio.removeEventListener('playing', stateHandler); audio.removeEventListener('waiting', stateHandler); stateHandler = null; }
                            };
                            audio.onended = audio.onpause = function() {
                                if (playing !== currentPlay) return;
                                releaseAudioHandlers();
                                setPlayUi(currentPlay, false, false); resetPreviewProgress(currentPlay, currentBar); playing = null;
                            };
                            audio.play().catch(function() {
                                if (playing !== currentPlay) return;
                                releaseAudioHandlers();
                                setPlayUi(currentPlay, false, false); resetPreviewProgress(currentPlay, currentBar); playing = null;
                            });
                        });
                        el.appendChild(play);
                        el.appendChild(bar);
                    }
                }
                function scan(root) {
                    (root || document).querySelectorAll('.xtj-music-card.is-pending:not([data-music-busy])').forEach(function(el) {
                        el.setAttribute('data-music-busy', '1');
                        var url = el.getAttribute('data-music-url');
                        resolve(url).then(function(card) { el.removeAttribute('data-music-busy'); fill(el, card); });
                    });
                }
                // E-M5: 卡片被移除后试听音频要停；同时只监听确实会挂卡片的三个宿主，
                // 不再监听整个 body 的 childList。多次 mutation 由一帧 rAF 合并。
                if (typeof MutationObserver === 'function') {
                    var scanFrame = 0;
                    var scheduleScan = function() {
                        if (scanFrame) return;
                        scanFrame = (window.requestAnimationFrame || setTimeout)(function() {
                            scanFrame = 0;
                            if (playing && !playing.isConnected && audio) audio.pause();
                            scan(document);
                        }, 16);
                    };
                    var musicObserver = new MutationObserver(scheduleScan);
                    var musicRoots = ['#feed', '#postDetailBody', '#authorPostsList']
                        .map(function(sel) { return document.querySelector(sel); }).filter(Boolean);
                    musicRoots.forEach(function(root) { musicObserver.observe(root, { childList: true, subtree: true }); });
                    if (!musicRoots.length && document.body) musicObserver.observe(document.body, { childList: true, subtree: true });
                }
                return { scan: scan, resolve: resolve };
            })();
            window.xtjMusicCards = musicCards;
            window.buildPostContentHtml = buildPostContentHtml;

            function initPostScrollAnimation() {
                var posts = document.querySelectorAll('.post');
                primePostReveal(posts);
                observePostViewportState(posts);
            }

            let _cachedSPosts = null, _cachedSViews = null, _cachedSLikes = null;
            // ★ 2026-09-27 修复（审计 P4：顶部统计两套口径，数字突变）：
            //   根因：renderFeed 把 sPosts 写成 window._xtjTotalPostCount（服务端全站总量，
            //   如 1234），而 updateFeedStats 写 feedAllPosts.length（已加载数，如 40）。
            //   用户点赞一次 → applyPostLikeIntent → updateFeedStats → sPosts 从 1234 突变成 40，
            //   统计区数字不可信。
            //   语义裁定：HTML 中该标签是「总动态」（index.html 的 <b id="sPosts"> 对应
            //   <span>总动态</span>），点击进详情也是全站动态，故统一为「服务端已知总量」，
            //   无该值时退回当前已加载帖子数。两处共用本函数，口径唯一。
            function resolveTotalPostCount() {
                var known = Number(window._xtjTotalPostCount);
                if (Number.isFinite(known) && known >= 0) return known;
                return Array.isArray(feedAllPosts) ? feedAllPosts.length : 0;
            }
            function updateFeedStats() {
    // 统一统计口径：只认内存全量数据（feedAll* 缓存）的精确计数。
    // E-M6: 去掉 DOM 文本正则兜底——筛选/分页后 DOM 只含部分帖子，
    // 正则猜出来的数字与详情页的精确 count 对不上；内存数据缺失时
    // 显示 —，不猜数字。
    var posts = [];
    var totalLikes = 0, totalComments = 0, totalViews = 0;
    // feedAll* 是与 updateFeedStats 同作用域的闭包变量（let 声明），直接访问。
    var hasFullData = Array.isArray(feedAllPosts) && Array.isArray(feedAllLikes) && Array.isArray(feedAllComments);
    // 缓存引用前先校验节点仍在文档中，避免节点被 innerHTML 重写后写入已脱离文档的旧节点
    var sPosts = (_cachedSPosts && document.body.contains(_cachedSPosts)) ? _cachedSPosts : (_cachedSPosts = document.getElementById('sPosts'));
    var sViews = (_cachedSViews && document.body.contains(_cachedSViews)) ? _cachedSViews : (_cachedSViews = document.getElementById('sViews'));
    var sLikes = (_cachedSLikes && document.body.contains(_cachedSLikes)) ? _cachedSLikes : (_cachedSLikes = document.getElementById('sLikes'));
    if (sPosts) sPosts.textContent = resolveTotalPostCount();
    if (!hasFullData) {
        if (sViews) sViews.textContent = '—';
        // 只显示点赞数；互动合计见统计弹层文案
        if (sLikes) sLikes.textContent = '—';
        return;
    }
    posts = feedAllPosts;
    var visibleIds = new Set(feedAllPosts.map(function(post) { return String(post && post.id); }));
    feedAllLikes.forEach(function(like) {
        if (like && visibleIds.has(String(like.post_id)) && !(like.is_like === false || like.like_type === 'unlike')) totalLikes += 1;
    });
    totalComments = feedAllComments.filter(function(comment) { return comment && visibleIds.has(String(comment.post_id)); }).length;
    posts.forEach(function(p) {
        if (p && Number(p.views)) totalViews += Number(p.views);
    });
    if (sViews) sViews.textContent = totalViews;
    // 只显示点赞数；互动合计见统计弹层文案
    if (sLikes) sLikes.textContent = totalLikes;
            }

            async function initialLoad(skipCache = false) {
                if (!skipCache) {
                    const cached = window.safeStorage.get(CACHE_KEY);
                    if (cached) {
                        try {
                            const parsed = JSON.parse(cached);
                            const age = Date.now() - Number(parsed && parsed.timestamp || 0);
                            const ownerOk = !!(parsed && Object.prototype.hasOwnProperty.call(parsed, 'owner') && String(parsed.owner) === String(window.currentUser || ''));
                            if (parsed?.data && ownerOk && age >= 0 && age < CACHE_DURATION) { await renderFeed(parsed.data); loadFeed(true); queueDeferredStartupTasks(); return; }
                        } catch(e){}
                    }
                }
                await loadFeed(false);
                queueDeferredStartupTasks();
            }

            function collectPostMetadata(visibility, overrides) {
                var meta = Object.assign({}, POST_META_DEFAULTS, {
                    visibility: visibility || "public"
                }, overrides || {});
                if (overrides && overrides.location && typeof overrides.location === "object") {
                    meta.location_name = overrides.location.name || "";
                    meta.location_province = overrides.location.province || "";
                    meta.location_city = overrides.location.city || "";
                    meta.location_district = overrides.location.district || "";
                    meta.location_level = overrides.location.level || "";
                }
                return meta;
            }

            async function insertPostRecord(payload, fallbackContent, flight) {
                try {
                    assertPostPublishIdentity(flight);
                    var body = {
                        content: payload.content || fallbackContent || '',
                        media_url: payload.media_url || '',
                        media_type: payload.media_type || '',
                        actor_key: payload.actor_key || '',
                        visibility: payload.visibility || 'public',
                        visibility_mode: payload.visibility_mode || undefined,
                        visibility_users: Array.isArray(payload.visibility_users) && payload.visibility_users.length ? payload.visibility_users : undefined,
                        media_upload_id: payload.media_upload_id || null,
                        media_storage_path: payload.media_storage_path || null,
                        attachments: payload.attachments || undefined
                    };
                    // 位置字段（可选，用户主动选择）
                    if (payload.location && payload.location.name) {
                        body.location = {
                            name: payload.location.name || '',
                            province: payload.location.province || '',
                            city: payload.location.city || '',
                            district: payload.location.district || '',
                            level: payload.location.level || ''
                        };
                    }
                    var response = await window.xtjProtectedFetch('/api/post/create', {
                        method: 'POST',
                        authOwner: flight.owner, authEpoch: flight.epoch,
                        body: JSON.stringify(body)
                    });
                    var result = await response.json().catch(function() { return {}; });
                    assertPostPublishIdentity(flight);
                    if (!response.ok || !result.ok || !result.data) {
                        return { ok: false, error: new Error(result.error || '发布失败'), status: response.status, code: result.code || '' };
                    }
                    var data = normalizePost(result.data);
                    // The create acknowledgement is enough to render the post.
                    // IP metadata is refreshed separately, never on the critical path.
                    assertPostPublishIdentity(flight);
                    return { ok: true, fallback: false, data: data, duplicate: result.duplicate === true };
                } catch (error) {
                    return { ok: false, error: error, status: 0 };
                }
            }

            function removeFeedEmptyPlaceholder(feed) {
                Array.prototype.forEach.call(feed.children, function(node) {
                    if (!node.classList || !node.classList.contains('loading') || node.id) return;
                    if (node.classList.contains('feed-page-loading') || node.classList.contains('feed-load-more-error')) return;
                    var text = (node.textContent || '').trim();
                    if (text === '暂无匹配的帖子' || text === '快去发布第一条动态吧~') node.remove();
                });
            }
            function insertPublishedPostIntoFeed(post, publishingMotion) {
                if (!post || !post.id) return false;
                post = normalizePost(post);
                if (!Array.isArray(feedAllPosts)) feedAllPosts = [];
                var isNew = !feedAllPosts.some(function(item) { return item && String(item.id) === String(post.id); });
                feedAllPosts = feedAllPosts.filter(function(item) { return String(item.id) !== String(post.id); });
                feedAllPosts.unshift(post);
                feedAllPosts = sortPosts(feedAllPosts);
                syncPostInfoCache(post);
                var firstPage = (feedLoadedPages || []).find(function(page) { return page && page.offset === 0; });
                if (firstPage) {
                    firstPage.postIds = [String(post.id)].concat((firstPage.postIds || []).filter(function(id) { return String(id) !== String(post.id); }));
                } else {
                    feedLoadedPages = [{ offset: 0, postIds: [String(post.id)] }].concat(feedLoadedPages || []);
                }
                markFeedStateChanged();
                var feed = document.getElementById('feed');
                if (!feed) return false;
                var filtered = getFilteredPosts(feedAllPosts || [], feedAllComments || []);
                var index = -1;
                for (var filteredIndex = 0; filteredIndex < filtered.length; filteredIndex++) {
                    if (filtered[filteredIndex] && String(filtered[filteredIndex].id) === String(post.id)) { index = filteredIndex; break; }
                }
                var selector = safePostSelector(post.id);
                var previous = selector ? feed.querySelector(selector) : null;
                if (index < 0) {
                    if (previous) previous.remove();
                    noteFeedEmptyAfterRemoval();
                    if (isNew) adjustKnownPostTotal(1);
                    writeFeedCacheSnapshot();
                    updateFeedStats();
                    return true;
                }
                if (previous) previous.remove();
                var anchor = null;
                var anchorIndex = -1;
                for (var childIndex = 0; childIndex < feed.children.length; childIndex++) {
                    var child = feed.children[childIndex];
                    if (!child.classList || !child.classList.contains('post')) continue;
                    var childId = String(child.getAttribute('data-post-id') || '');
                    var childFilteredIndex = -1;
                    for (var scan = 0; scan < filtered.length; scan++) {
                        if (filtered[scan] && String(filtered[scan].id) === childId) { childFilteredIndex = scan; break; }
                    }
                    if (childFilteredIndex > index) { anchor = child; anchorIndex = childFilteredIndex; break; }
                }
                // 顶部卡片已被回收时，新帖属于被回收的前缀。插进当前窗口会在中间留出一段回不来的空洞。
                if (anchor && anchorIndex > index + 1) {
                    if (isNew) window._xtjFeedDomTrimmed = Math.max(0, Number(window._xtjFeedDomTrimmed) || 0) + 1;
                    if (isNew) adjustKnownPostTotal(1);
                    writeFeedCacheSnapshot();
                    updateFeedStats();
                    return true;
                }
                var maps = buildPostMaps(feedAllComments || [], feedAllLikes || []);
                var template = document.createElement('template');
                template.innerHTML = renderPostCard(post, maps.commentMap, maps.likeMap, maps.likeUserMap).trim();
                var postEl = template.content.firstElementChild;
                if (!postEl) return false;
                postEl.classList.add('visible');
                if (!publishingMotion) postEl.classList.add('is-newly-published');
                postEl.style.setProperty('--post-enter-delay', '0ms');
                removeFeedEmptyPlaceholder(feed);
                var tail = anchor || document.getElementById('feedNoMore') || document.getElementById('feedContinueSearch') || document.getElementById('feedStaleNotice') || document.getElementById('feedSentinel') || null;
                feed.insertBefore(postEl, tail);
                observePostViewportState([postEl]);
                ensureAvatarsInFeed([post.user_name], postEl);
                var clearPublishedAnimation = function() { postEl.classList.remove('is-newly-published'); };
                postEl.addEventListener('animationend', clearPublishedAnimation, { once: true });
                setTimeout(clearPublishedAnimation, 420);
                if (isNew) adjustKnownPostTotal(1);
                writeFeedCacheSnapshot();
                updateFeedStats();
                return true;
            }

            function postHasRenderableIpData(post) {
                if (!post) return false;
                return !!(
                    String(post.ip_region_text || "").trim() ||
                    String(post.ip_region_status || "").trim() ||
                    String(post.ip_province || "").trim() ||
                    String(post.ip_city || "").trim() ||
                    String(post.ip_lookup_started_at || "").trim()
                );
            }

            function postNeedsIpRefresh(post) {
                if (!post || !post.id) return false;
                var status = String(post.ip_region_status || "").trim();
                if (status === 'resolved' || status === 'failed') return false;
                var hasLookupStarted = !!String(post.ip_lookup_started_at || "").trim();
                var hasRegionText = !!String(post.ip_region_text || "").trim();
                return status === 'pending' || (hasLookupStarted && !hasRegionText);
            }

            function refreshPublishedPostCard(post) {
                if (!post || !post.id) return false;
                if (!Array.isArray(feedAllPosts)) feedAllPosts = [];
                var postId = String(post.id);
                feedAllPosts = feedAllPosts.map(function(item) {
                    return String(item && item.id) === postId ? post : item;
                });
                syncPostInfoCache(post);
                markFeedStateChanged();
                var feed = document.getElementById('feed');
                if (!feed) return false;
                var existing = (function() {
                    var sel = safePostSelector(postId);
                    return sel ? feed.querySelector(sel) : null;
                })();
                if (!existing) return false;
                var locationHolder = document.createElement('div');
                locationHolder.innerHTML = buildPostLocationHtml(post);
                var nextIp = locationHolder.querySelector('.post-ip-region');
                var oldIp = existing.querySelector('.post-ip-region');
                var oldLocation = existing.querySelector('.post-location-info');
                if (nextIp) {
                    if (oldIp) {
                        oldIp.textContent = nextIp.textContent;
                    } else {
                        if (!oldLocation) {
                            oldLocation = document.createElement('div');
                            oldLocation.className = 'post-location-info';
                            var stats = existing.querySelector('.post-stats-text');
                            if (stats && stats.parentNode) stats.parentNode.insertBefore(oldLocation, stats);
                            else existing.appendChild(oldLocation);
                        }
                        oldLocation.appendChild(nextIp);
                    }
                } else if (oldIp) {
                    oldIp.remove();
                    if (oldLocation && !oldLocation.children.length) oldLocation.remove();
                }
                writeFeedCacheSnapshot();
                updateFeedStats();
                return true;
            }

            var publishedPostIpRefreshTimers = Object.create(null);
            function schedulePublishedPostIpRefresh(postId) {
                if (!postId) return;
                var key = String(postId);
                if (publishedPostIpRefreshTimers[key]) return;
                publishedPostIpRefreshTimers[key] = true;
                var attempts = 0, owner = currentUser, epoch = _authStateEpoch;
                // Track the complete server retry schedule: an immediate retry, then 30s,
                // then 5m. The extra polling margin covers the resolver deadline on the
                // final attempt so a successful backend update is not missed by this card.
                var maxAttempts = 19;
                var attemptDelaysMs = [600, 1200, 2500, 5000, 8000, 15000, 30000, 30000, 30000, 30000, 30000, 30000, 30000, 30000, 30000, 30000, 30000, 30000];
                function nextDelayMs() {
                    return attemptDelaysMs[Math.min(attempts, attemptDelaysMs.length) - 1] || 900;
                }
                function cleanup() {
                    delete publishedPostIpRefreshTimers[key];
                }
                function run() {
                    if (owner !== currentUser || epoch !== _authStateEpoch) { cleanup(); return; }
                    attempts++;
                    fetchPostSnapshot(postId).then(function(freshPost) {
                        if (owner !== currentUser || epoch !== _authStateEpoch) { cleanup(); return; }
                        var normalized = freshPost ? normalizePost(freshPost) : null;
                        var ipText = normalized ? String(normalized.ip_region_text || "").trim() : "";
                        var ipStatus = normalized ? String(normalized.ip_region_status || "").trim() : "";
                        var hasFinalIpDisplay = ipStatus === 'resolved' || ipStatus === 'failed' || (!ipStatus && !!ipText);
                        if (normalized && hasFinalIpDisplay) {
                            refreshPublishedPostCard(normalized);
                            cleanup();
                            return;
                        }
                        if (normalized && (ipStatus === 'pending' || String(normalized.ip_lookup_started_at || "").trim())) {
                            if (attempts < maxAttempts) {
                                setTimeout(run, nextDelayMs());
                            } else {
                                cleanup();
                            }
                            return;
                        }
                        if (attempts < maxAttempts) {
                            setTimeout(run, nextDelayMs());
                        } else {
                            cleanup();
                        }
                    }).catch(function() {
                        if (attempts < maxAttempts) {
                            setTimeout(run, nextDelayMs());
                        } else {
                            cleanup();
                        }
                    });
                }
                setTimeout(run, 450);
            }

            function refreshPendingFeedIpPosts(posts) {
                if (!Array.isArray(posts) || !posts.length) return;
                posts.forEach(function(post) {
                    if (!postNeedsIpRefresh(post)) return;
                    schedulePublishedPostIpRefresh(post.id);
                });
            }

            function resetPostComposer() {
                var postInp = document.getElementById("postInp");
                var fileInp = document.getElementById("fileInp");
                var visibilityEl = document.getElementById("postVisibility");
                if (postInp) postInp.value = "";
                if (fileInp) fileInp.value = "";
                if (window.XtjPostComposerMedia) window.XtjPostComposerMedia.clear();
                if (visibilityEl) visibilityEl.value = window.__xtjDefaultPostVisibility || "public";
                resetPostLocation();
            }

            function buildPostStorageContent(post, text, metaOverrides) {
                var normalized = normalizePost(post || {});
                var meta = Object.assign({}, normalized._contentMeta || POST_META_DEFAULTS, {
                    visibility: normalized.visibility || "public",
                    is_pinned: !!normalized.is_pinned,
                    pinned_at: normalized.pinned_at || null,
                    updated_at: normalized.updated_at || null,
                    edited_at: (normalized._contentMeta && normalized._contentMeta.edited_at) || null
                }, metaOverrides || {});
                var nextText = typeof text === "string" ? text : normalized.content || "";
                return buildPostContentPayload(nextText, meta);
            }

            function matchesPostExpectation(post, expected) {
                if (!post) return false;
                var normalized = normalizePost(post);
                if (typeof expected.content === "string" && String(normalized.content || "") !== String(expected.content)) return false;
                if (expected.visibility != null && String(normalized.visibility || "public") !== String(expected.visibility)) return false;
                if (expected.is_pinned != null && !!normalized.is_pinned !== !!expected.is_pinned) return false;
                if (Object.prototype.hasOwnProperty.call(expected, "pinned_at") && String(normalized.pinned_at || "") !== String(expected.pinned_at || "")) return false;
                return true;
            }

            async function fetchPostSnapshot(postId) {
                var fetched = await sb.from("posts").select("*").eq("id", postId).maybeSingle();
                if (fetched.error) throw fetched.error;
                if (!fetched.data) return null;
                var existing = (feedAllPosts || []).find(function(post) { return String(post.id) === String(postId); });
                if (!existing && window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === String(postId)) existing = window.__xtjPostDetailSnapshot;
                return existing && Array.isArray(existing.media_items) ? Object.assign({}, fetched.data, { media_items: existing.media_items }) : fetched.data;
            }

            async function updatePostRecord(post, updates) {
                var identity = capturePostActionIdentity();
                var normalized = normalizePost(post);
                var nextVisibility = updates.visibility != null ? updates.visibility : normalized.visibility;
                var nextPinned = updates.is_pinned != null ? !!updates.is_pinned : !!normalized.is_pinned;
                var nextPinnedAt = Object.prototype.hasOwnProperty.call(updates, "pinned_at") ? updates.pinned_at : normalized.pinned_at;
                var nextUpdatedAt = Object.prototype.hasOwnProperty.call(updates, "updated_at") ? updates.updated_at : normalized.updated_at;
                var nextEditedAt = Object.prototype.hasOwnProperty.call(updates, "edited_at")
                    ? updates.edited_at
                    : ((normalized._contentMeta && normalized._contentMeta.edited_at) || null);
                var nextContent = typeof updates.content === "string" ? updates.content : normalized.content;

                var newContent = buildPostStorageContent(normalized, nextContent, {
                    visibility: nextVisibility,
                    is_pinned: nextPinned,
                    pinned_at: nextPinnedAt,
                    updated_at: nextUpdatedAt,
                    edited_at: nextEditedAt
                });
                var updatePayload = {
                    post_id: post.id,
                    content: newContent,
                    visibility: nextVisibility
                };
                var resp = await window.xtjProtectedFetch('/api/post/update', {
                    method: 'POST', authOwner: identity.owner, authEpoch: identity.epoch,
                    body: JSON.stringify(updatePayload)
                });
                var result = await resp.json().catch(function() { return {}; });
                assertPostActionIdentity(identity);
                if (!resp.ok || !result.ok) return { ok: false, error: new Error(result.error || '更新失败') };
                // 优先使用后端返回的 data，否则重新查询
                var verified = result.data ? normalizePost(result.data) : null;
                if (!verified) {
                    var verifyRes = await sb.from('posts').select('*').eq('id', post.id).maybeSingle();
                    assertPostActionIdentity(identity);
                    if (!verifyRes.data) return { ok: false, error: new Error('更新失败：数据库没有实际修改任何行') };
                    verified = normalizePost(verifyRes.data);
                }
                var verifiedMeta = (verified && verified._contentMeta) || (parsePostContent(result.data || verified).meta) || {};
                if (String(verified.visibility || "public") !== String(nextVisibility)) {
                    return { ok: false, error: new Error("更新失败：visibility 未实际生效") };
                }
                if (String(verifiedMeta.visibility || "public") !== String(nextVisibility)) {
                    return { ok: false, error: new Error("更新失败：content.meta.visibility 未同步") };
                }
                if (!!verified.is_pinned !== !!nextPinned) {
                    return { ok: false, error: new Error("更新失败：置顶状态未实际生效") };
                }
                if (!!verifiedMeta.is_pinned !== !!nextPinned) {
                    return { ok: false, error: new Error("更新失败：content.meta.is_pinned 未同步") };
                }
                if (Object.prototype.hasOwnProperty.call(updates, "pinned_at") && String(verified.pinned_at || "") !== String(nextPinnedAt || "")) {
                    return { ok: false, error: new Error("更新失败：pinned_at 未实际生效") };
                }
                if (typeof window.__xtjUpdateAuthorPost === "function") window.__xtjUpdateAuthorPost(verified);
                return { ok: true, data: verified };
            }

            function getRenderableComments(comments, visiblePosts) {
                var visibleIds = new Set((visiblePosts || []).map(function(post) { return String(post.id); }));
                return (comments || []).filter(function(comment) {
                    return comment && visibleIds.has(String(comment.post_id));
                });
            }

            // ★ 首屏性能：normalizePost 每次都要 parsePostContent（JSON.parse + try/catch）
            //   并重建 media_items；而 renderPostCard 先把 post normalize 一次，再分别交给
            //   formatPostTime / buildPostBadges / buildPostStatsLine / buildPostActionHtml，
            //   每个函数内部又各自 normalizePost(post) 一次 —— 单张卡片重复 4 次，输出完全相同。
            //   这里按「对象身份」+ feedStateVersion 复用同一轮渲染内的结果：
            //   状态一变（markFeedStateChanged）即整体失效，因此不会读到过期内容，
            //   结果与直接调用 normalizePost 完全等价（normalizePost 对同一对象是幂等的）。
            var _postNormalizeMemo = new WeakMap();
            var _postNormalizeMemoVersion = -1;
            function normalizePostForRender(post) {
                if (!post || typeof post !== 'object') return normalizePost(post);
                if (_postNormalizeMemoVersion !== feedStateVersion) {
                    _postNormalizeMemo = new WeakMap();
                    _postNormalizeMemoVersion = feedStateVersion;
                }
                var cached = _postNormalizeMemo.get(post);
                if (cached) return cached;
                var normalized = normalizePost(post);
                _postNormalizeMemo.set(post, normalized);
                return normalized;
            }

            function formatRelativeTime(dateStr) {
                var d = window.safeParseDate ? window.safeParseDate(dateStr) : new Date(dateStr);
                // 坏数据不能显示成字面的 "Invalid Date"。
                if (!d || !Number.isFinite(d.getTime())) return '';
                var diff = Math.floor((Date.now() - d.getTime()) / 1000);
                if (diff < 60) return "刚刚";
                if (diff < 3600) return Math.floor(diff / 60) + "分钟前";
                if (diff < 86400) return Math.floor(diff / 3600) + "小时前";
                if (diff < 86400 * 30) return Math.floor(diff / 86400) + "天前";
                return d.toLocaleDateString();
            }

            function formatPostTime(post) {
                var normalized = normalizePostForRender(post);
                var parsedTime = normalized.created_at ? window.safeParseDate(normalized.created_at) : null;
                var time = parsedTime && Number.isFinite(parsedTime.getTime()) ? parsedTime.toLocaleString() : "";
                return time;
            }

            function formatPostEditedTime(iso) {
                if (!iso) return "";
                var d = window.safeParseDate ? window.safeParseDate(iso) : new Date(iso);
                if (!d || !Number.isFinite(d.getTime())) return "";
                var pad = function(n) { return n < 10 ? "0" + n : String(n); };
                return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()) + " " + pad(d.getHours()) + ":" + pad(d.getMinutes());
            }

            function buildPostEditedLine(post) {
                var normalized = normalizePostForRender(post);
                var editedAt = normalized._contentMeta && normalized._contentMeta.edited_at ? normalized._contentMeta.edited_at : null;
                if (!editedAt) return "";
                var formatted = formatPostEditedTime(editedAt);
                if (!formatted) return "";
                return '<span class="post-edited-line post-meta-line">已编辑 · 编辑于 ' + escapeHtml(formatted) + '</span>';
            }
            window.__xtjBuildPostEditedLine = buildPostEditedLine;

            function buildPostBadges(post) {
                var normalized = normalizePostForRender(post);
                var bits = [];
                var visMode = normalized.visibility_mode || (normalized.visibility === "private" ? "private" : "public");
                var badgeClass = visMode === "public" ? "public" : "private";
                var badgeLabel = visMode === "private"
                    ? "私密"
                    : (visMode === "allow_list"
                        ? "部分可见"
                        : (visMode === "deny_list"
                            ? "部分不可见"
                            : (visMode === "restricted" ? "部分可见" : "公开")));
                bits.push('<span class="post-visibility-badge ' + badgeClass + '">' + badgeLabel + '</span>');
                if (normalized.is_pinned) bits.push('<span class="post-pin-badge">置顶</span>');
                return bits.join("");
            }

            function buildPostStatsLine(post, likeCount, commentCount) {
                var normalized = normalizePostForRender(post);
                // 浏览、点赞两个数字可点开统计面板；整行仍是一个 flex 子项，文字内容与原来逐字相同。
                return '<span class="post-stats-line">' +
                    '<button type="button" class="post-stat-link" data-stat-kind="views" aria-haspopup="dialog" aria-label="查看浏览用户">浏览 <span class="post-stat-num">' + (normalized.views || 0) + '</span></button>' +
                    ' | <button type="button" class="post-stat-link" data-stat-kind="likes" aria-haspopup="dialog" aria-label="查看点赞用户">点赞 <span class="post-stat-num">' + (likeCount || 0) + '</span></button>' +
                    ' | 评论 ' + (commentCount || 0) + '</span>';
            }

            // 局部改数字：整段 textContent 回写会把可点的浏览／点赞按钮冲成纯文字。
            function statMotionAllowed() {
                return !(document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
                    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
            }
            function rollStatNumber(num) {
                if (!num || !statMotionAllowed() || typeof num.animate !== 'function') return;
                var anim = num.animate([{ opacity: .35, transform: 'translate3d(0,4px,0)' }, { opacity: 1, transform: 'none' }],
                    { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' });
                anim.finished.then(function() { anim.cancel(); }, function() {});
            }
            function setPostStatCount(statsEl, kind, count) {
                if (!statsEl || !statsEl.querySelector) return false;
                var link = statsEl.querySelector('.post-stat-link[data-stat-kind="' + kind + '"]');
                if (!link) return false;
                var num = link.querySelector('.post-stat-num');
                if (!num) {
                    num = document.createElement('span'); num.className = 'post-stat-num';
                    while (link.firstChild) link.removeChild(link.firstChild);
                    link.appendChild(document.createTextNode(kind === 'views' ? '浏览 ' : '点赞 '));
                    link.appendChild(num);
                }
                if (num.textContent !== String(count)) {
                    num.textContent = String(count);
                    rollStatNumber(num);
                }
                return true;
            }

            // ★ 关键修复：删除此处的 buildPostBadges 重新赋值！
            // 原因：上面 line 3765 定义的 buildPostBadges 已经包含 Pro 标志、公开/私密、置顶的完整逻辑。
            //       此处重新赋值为简单版会**覆盖**上面的完整实现，导致 Pro 标志永远不显示。
            // 置顶徽章已经在 line 3784 的 buildPostBadges 内部处理了，无需重复。
            function buildPostActionHtml(post, isLiked, canDelete) {
                var idJs = safeJsStr(String(post.id));
                var idHtml = escapeHtml(String(post.id));
                var actorKeyJs = safeJsStr(String(post.actor_key || ""));
                var actions = [
                    '<button class="action-btn like-btn ' + (isLiked ? 'liked' : '') + '" aria-pressed="' + (isLiked ? 'true' : 'false') + '" aria-label="' + (isLiked ? '取消点赞' : '点赞') + '" onclick="toggleLike(this, \'' + idJs + '\')">' + buildLikeButtonContent(isLiked) + '</button>',
                    '<button class="action-btn" onclick="openComment(\'' + idJs + '\')">评论</button>'
                ];
                if (canPinPost(post)) {
                    actions.push('<button type="button" class="action-btn pin" data-post-id="' + idHtml + '">' + (normalizePostForRender(post).is_pinned ? '取消置顶' : '置顶') + '</button>');
                }
                if (canDelete) {
                    actions.push('<button type="button" class="action-btn del" onclick="openDelete(\'' + idJs + '\', \'' + actorKeyJs + '\')">删除</button>');
                }
                actions.push('<button type="button" class="action-btn post-tools-trigger" data-post-id="' + idHtml + '" aria-haspopup="menu" aria-expanded="false" aria-label="更多帖子工具">•••</button>');
                return actions.join("");
            }

            var activePostToolsMenu = null;
            var closingPostToolsMenus = new Set();
            // 2026-12-07 P2-4：记录最近一次 pointerdown 的指针类型与「本次打开要不要把焦点移进菜单」。
            // 走 window 属性而不是闭包变量：下面的点击委托会被单独切片注入到测试页里执行，
            // 引用切片外的闭包变量会直接 ReferenceError。
            function removePostToolsMenu(entry) {
                closingPostToolsMenus.delete(entry);
                if (entry.animation) { entry.animation.cancel(); entry.animation = null; }
                entry.menu.remove();
            }
            function animatePostToolsMenu(entry, opening, fresh) {
                var menu = entry.menu;
                if (typeof menu.animate !== 'function' || document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
                    (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)) {
                    if (!opening) removePostToolsMenu(entry);
                    return;
                }
                // Snapshot the interrupted frame so rapid close/reopen reverses smoothly.
                // 2026-11-30: 动画方向跟随菜单实际展开方向 —— 菜单翻到按钮上方时，从靠近按钮的下沿进入，
                //   缩放原点同步改为 bottom right；菜单在按钮下方时维持原样（上沿进入 / top right）。
                var style = getComputedStyle(menu);
                var upward = !!entry.openUpward;
                var enterY = upward ? 5 : -5;
                var exitY = upward ? 4 : -4;
                menu.style.transformOrigin = upward ? 'bottom right' : 'top right';
                var from = fresh ? {opacity:0,transform:'translate3d(0,' + enterY + 'px,0) scale(.97)'} : {opacity:style.opacity,transform:style.transform};
                if (entry.animation) entry.animation.cancel();
                var animation = menu.animate([from, opening ? {opacity:1,transform:'translate3d(0,0,0) scale(1)'} : {opacity:0,transform:'translate3d(0,' + exitY + 'px,0) scale(.98)'}],
                    {duration:opening ? 190 : 150,easing:'cubic-bezier(.2,.7,.2,1)',fill:'both'});
                entry.animation = animation;
                animation.finished.then(function() {
                    if (entry.animation !== animation) return;
                    if (opening) { entry.animation = null; animation.cancel(); }
                    else removePostToolsMenu(entry);
                }, function() {});
            }
            function closePostToolsMenu(immediate) {
                if (immediate === true) Array.from(closingPostToolsMenus).forEach(removePostToolsMenu);
                if (!activePostToolsMenu) return;
                var entry = activePostToolsMenu;
                activePostToolsMenu = null;
                if (entry.trigger) entry.trigger.setAttribute('aria-expanded', 'false');
                entry.menu.classList.add('is-closing');
                entry.menu.setAttribute('aria-hidden', 'true'); entry.menu.setAttribute('inert', '');
                closingPostToolsMenus.add(entry);
                if (immediate === true) removePostToolsMenu(entry);
                else animatePostToolsMenu(entry, false);
            }
            function activatePostToolsMenu(entry, fresh) {
                var menu = entry.menu, trigger = entry.trigger;
                var rect = trigger.getBoundingClientRect(), width = menu.offsetWidth || 148, height = menu.offsetHeight;
                menu.style.left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.right - width)) + 'px';
                // 2026-11-11：帖子靠近屏幕底部时，菜单原来被硬夹在视口底边——盖住自己的「•••」按钮和手机底部导航，
                //   最后一项几乎贴着屏幕边。下面放不下就改为从按钮上方展开；手机上给底部导航留出固定空间
                //   （只是一个固定留白，不读取也不改动导航本身）。
                var viewportHeight = window.innerHeight, bottomReserve = window.innerWidth < 768 ? 96 : 8;
                var belowTop = rect.bottom + 6, aboveTop = rect.top - 6 - height, menuTop;
                if (belowTop + height <= viewportHeight - bottomReserve) menuTop = belowTop;
                else if (aboveTop >= 8) menuTop = aboveTop;
                else menuTop = Math.max(8, viewportHeight - bottomReserve - height);
                menu.style.top = menuTop + 'px';
                // 2026-11-30: 记录菜单是翻到按钮上方展开，供 animatePostToolsMenu 决定动画方向。
                //   菜单顶部高于按钮顶部 = 向上展开（从下沿滑入），否则向下展开（从上沿滑入）。
                entry.openUpward = menuTop < rect.top;
                menu.classList.remove('is-closing'); menu.removeAttribute('aria-hidden'); menu.removeAttribute('inert');
                closingPostToolsMenus.delete(entry);
                entry.openedAt = Date.now();
                entry.openedScrollY = (document.getElementById('panelPosts') ? document.getElementById('panelPosts').scrollTop : 0) + (window.scrollY || 0);
                trigger.setAttribute('aria-expanded', 'true'); activePostToolsMenu = entry;
                animatePostToolsMenu(entry, true, fresh);
                // 触摸/手写笔打开时不抢焦点（焦点留在「•••」按钮上，避免多余的焦点环与滚动跳动）；
                // 键盘与鼠标仍聚焦第一项。方向键导航是 document 级监听，焦点不在菜单里也能用。
                if (window.__xtjPostToolsFocusFirst !== false) {
                    var firstToolItem = menu.querySelector('[role="menuitem"]');
                    if (firstToolItem && typeof firstToolItem.focus === 'function') {
                        try { firstToolItem.focus({ preventScroll: true }); } catch (_) {}
                    }
                }
                window.__xtjPostToolsFocusFirst = true;
                // 2026-12-14: 该菜单是动态 append 的，玻璃引擎靠 MutationObserver->rAF 扫描挂载。
                // 扫描若落在入场动画 opacity≈0 阶段，lens() 因 opacity<0.15 跳过绘制，偶发停在 CSS 磨砂兜底。
                // 动画结束后主动补一次挂载（幂等，已挂载则直接返回），消除竞态；只作用于本菜单，不碰其它元素。
                try {
                    if (entry.animation && typeof entry.animation.finished === 'object' && typeof entry.animation.finished.then === 'function') {
                        entry.animation.finished.then(function() {
                            try {
                                if (menu.isConnected && !menu.classList.contains('is-closing') && window.XTJLiquidGlass && typeof window.XTJLiquidGlass.scan === 'function') window.XTJLiquidGlass.scan();
                            } catch (_) {}
                        }, function() {});
                    } else {
                        setTimeout(function() {
                            try {
                                if (menu.isConnected && !menu.classList.contains('is-closing') && window.XTJLiquidGlass && typeof window.XTJLiquidGlass.scan === 'function') window.XTJLiquidGlass.scan();
                            } catch (_) {}
                        }, 220);
                    }
                } catch (_) {}
            }

            function openPostToolsMenu(trigger) {
                if (!trigger) return;
                if (activePostToolsMenu && activePostToolsMenu.trigger === trigger) {
                    closePostToolsMenu();
                    return;
                }
                closePostToolsMenu();
                var returning = Array.from(closingPostToolsMenus).find(function(entry) { return entry.trigger === trigger; });
                if (returning) { activatePostToolsMenu(returning, false); return; }
                var postId = String(trigger.getAttribute('data-post-id') || '');
                if (!postId) return;
                var menu = document.createElement('div');
                menu.className = 'post-tools-menu';
                menu.setAttribute('data-glass-popup', '1');
                menu.setAttribute('role', 'menu');
                menu.setAttribute('aria-label', '帖子工具');
                var svgTranslate = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m5 8 6 6"/><path d="m4 14 6-6 2-3"/><path d="M2 5h12"/><path d="M7 2h1"/><path d="m22 22-5-10-5 10"/><path d="M14 18h6"/></svg>';
                var svgAi = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3l1.9 5.8 1.9-5.8a2 2 0 0 1 1.3-1.3l5.8-1.9-5.8-1.9a2 2 0 0 1-1.3-1.3z"/></svg>';
                var svgReport = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1z"/><line x1="4" x2="4" y1="22" y2="15"/></svg>';
                var svgShare = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" x2="15.42" y1="13.51" y2="17.49"/><line x1="15.41" x2="8.59" y1="6.51" y2="10.49"/></svg>';
                var svgEdit = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4Z"/></svg>';
                var svgLock = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
                var post = feedAllPosts.find(function(p) { return String(p.id) === String(postId); });
                if (!post && window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === String(postId)) post = window.__xtjPostDetailSnapshot;
                if (!post && window.currentPost && String(window.currentPost.id) === String(postId)) post = window.currentPost;
                var isAuthor = !!(post && window.currentUser && String(post.user_name || '') === String(window.currentUser));
                var postText = post ? String(post.content || '') : '';
                try { var toolPayload = JSON.parse(postText); if (toolPayload && toolPayload.__type === '__xtj_post_v2__') postText = String(toolPayload.text || ''); } catch (_) {}
                var hasText = postText.trim().length > 0;
                var hasImages = post && window.XtjPostMedia && window.XtjPostMedia.getPostMediaItems(post).some(function (item) { return /^(image|photo)$/.test(item.media_type); });
                var btnEdit = isAuthor ? '<button type="button" role="menuitem" data-post-tool="edit" data-post-id="' + escapeHtml(postId) + '">' + svgEdit + '<span>编辑</span></button>' : '';
                var btnVisibility = isAuthor ? '<button type="button" role="menuitem" data-post-tool="visibility" data-post-id="' + escapeHtml(postId) + '">' + svgLock + '<span>权限</span></button>' : '';
                var btnTranslate = hasText ? '<button type="button" role="menuitem" data-post-tool="translate" data-post-id="' + escapeHtml(postId) + '">' + svgTranslate + '<span>翻译帖子</span></button>' : '';
                var btnAi = hasText || hasImages ? '<button type="button" role="menuitem" data-post-tool="ask-ai" data-post-id="' + escapeHtml(postId) + '">' + svgAi + '<span>锐评 AI</span></button>' : '';
                var btnShare = '<button type="button" role="menuitem" data-post-tool="share" data-post-id="' + escapeHtml(postId) + '">' + svgShare + '<span>分享帖子</span></button>';
                menu.innerHTML = btnEdit + btnVisibility + btnShare + btnTranslate + btnAi +
                                 '<button type="button" role="menuitem" data-destructive="1" data-post-tool="report" data-post-id="' + escapeHtml(postId) + '">' + svgReport + '<span>举报帖子</span></button>';
                Array.prototype.forEach.call(menu.querySelectorAll('[role="menuitem"]'), function(btn, idx) {
                    btn.style.setProperty('--glass-i', String(idx));
                });
                document.body.appendChild(menu);
                activatePostToolsMenu({ menu: menu, trigger: trigger, animation: null }, true);
            }
            window.closePostToolsMenu = closePostToolsMenu;
            function handlePostToolsScrollClose() {
                if (!activePostToolsMenu) return;
                var now = Date.now();
                if (now < (window.__xtjProgrammaticScrollUntil || 0)) return;
                if (now - (activePostToolsMenu.openedAt || 0) < 220) {
                    var curY = (document.getElementById('panelPosts') ? document.getElementById('panelPosts').scrollTop : 0) + (window.scrollY || 0);
                    if (Math.abs(curY - (activePostToolsMenu.openedScrollY || 0)) < 6) return;
                }
                closePostToolsMenu();
            }
            window.addEventListener('pagehide', function() { closePostToolsMenu(true); });
            window.addEventListener('scroll', handlePostToolsScrollClose, { passive: true });
            window.addEventListener('resize', closePostToolsMenu, { passive: true });
            if (window.visualViewport) {
                window.visualViewport.addEventListener('resize', closePostToolsMenu, { passive: true });
                window.visualViewport.addEventListener('scroll', handlePostToolsScrollClose, { passive: true });
            }
            // Capture scroll from dock panels as well as the document; the menu is appended to body.
            document.addEventListener('scroll', handlePostToolsScrollClose, { capture: true, passive: true });
            // Capture outside taps/clicks before inline onclick handlers (e.g. avatar stopPropagation -> openUserProfile) swallow bubbling.
            function handlePostToolsOutsideInteraction(e) {
                if (e.type === 'pointerdown' && e.pointerType) window.__xtjPostToolsPointerType = e.pointerType;
                if (!activePostToolsMenu) return;
                var t = e && e.target;
                if (t && (t.id === 'xtj-ios-haptic-switch' || t.id === 'xtj-ios-haptic-label')) return;
                if (t && typeof t.closest === 'function') {
                    if (t.closest('.post-tools-menu') || t.closest('.post-tools-trigger')) return;
                }
                closePostToolsMenu();
            }
            document.addEventListener('pointerdown', handlePostToolsOutsideInteraction, true);
            document.addEventListener('click', handlePostToolsOutsideInteraction, true);
            document.addEventListener('keydown', function(e) {
                if (e && e.key === 'Escape' && activePostToolsMenu) closePostToolsMenu(true);
            }, true);
            document.addEventListener('visibilitychange', function() {
                if (document.hidden) closePostToolsMenu(true);
            });

            var activePostAiSession = null;
            function getPostToolAnchor(postId) {
                var esc = escapeCssIdent(postId);
                var detail = document.getElementById('postDetailModal');
                var scope = detail && detail.classList.contains('active') ? detail : document;
                return esc ? scope.querySelector('.post-tools-trigger[data-post-id="' + esc + '"]') : null;
            }
            function postToolFetch(body) {
                var identity = capturePostActionIdentity();
                return window.xtjProtectedFetch('/api/agent/post-tools', {
                    method: 'POST', authOwner: identity.owner, authEpoch: identity.epoch, body: JSON.stringify(body)
                }).then(function(resp) {
                    return resp.json().then(function(data) {
                        assertPostActionIdentity(identity);
                        if (!resp.ok) throw new Error(data.error || 'post_tool_failed');
                        return data;
                    });
                });
            }
            window.requestPostTranslation = function(postId) {
                var anchor = getPostToolAnchor(postId);
                if (!anchor) return;
                var host = anchor.closest('.post');
                if (!host) return;
                var actions = anchor.closest('.actions');
                if (!actions) return;
                var existing = host.querySelector('.post-tool-translation');
                if (existing && !existing.classList.contains('is-error')) { existing.hidden = !existing.hidden; return; }
                if (existing) existing.remove();
                var panel = document.createElement('section');
                panel.className = 'post-tool-translation';
                panel.textContent = '正在翻译...';
                actions.insertAdjacentElement('afterend', panel);
                postToolFetch({ post_id: postId, action: 'translate' }).then(function(data) {
                    panel.textContent = data.translation || '暂时无法翻译该帖子。';
                    panel.classList.toggle('is-original-chinese', !!data.already_chinese);
                    if (data && data.translation && window.XTJHaptics) window.XTJHaptics.play('success');
                }).catch(function(error) {
                    if (error.code === 'identity_changed' || !panel.isConnected) return;
                    panel.textContent = '翻译暂时不可用。'; panel.classList.add('is-error');
                });
            };
            function runPostAiRequest(session, payload) {
                if (!session.identity) session.identity = capturePostActionIdentity();
                if (!postActionIdentityCurrent(session.identity)) return;
                var requestId = ++session.requestId;
                function isCurrentRequest() {
                    return !session.isClosed && requestId === session.requestId &&
                        postActionIdentityCurrent(session.identity) && session.output.isConnected !== false;
                }
                var receivedContent = false, reachedDone = false, failed = false;
                function formatPostAiError(raw) {
                    var msg = String(raw == null ? '' : raw).trim();
                    if (!msg) return 'AI 暂时不可用。';
                    var known = {
                        post_chat_failed: 'AI 暂时不可用。',
                        stream_interrupted: 'AI 回复中断，点击锐评重试。',
                        post_images_unavailable: '帖子图片暂时无法读取，请稍后重试。',
                        post_not_visible: '这篇帖子无权查看，无法锐评。',
                        post_not_found: '帖子不存在或已删除。',
                        post_content_empty: '这篇帖子没有可供锐评的文字或图片。',
                        invalid_post_chat_request: '锐评请求参数无效，请刷新后重试。',
                        quota_unavailable: 'AI 额度校验暂时不可用，请稍后重试。',
                        rate_limited: '请求过于频繁，请稍后再试。',
                        unauthorized: '请先登录后再使用锐评 AI。'
                    };
                    if (known[msg]) return known[msg];
                    if (/[\u4e00-\u9fff]/.test(msg) && msg.length <= 160) return msg;
                    return 'AI 暂时不可用。';
                }
                function showFailure(reason) {
                    if (!isCurrentRequest() || failed) return;
                    failed = true;
                    session.output.textContent = receivedContent ? session.output.textContent + '\n（回复中断，点击锐评重试）' : formatPostAiError(reason);
                    session.output.classList.add('is-error');
                }
                session.output.textContent = 'AI 正在锐评...';
                session.output.classList.remove('is-error');
                session.controller.abort();
                session.controller = new AbortController();
                window.xtjProtectedFetch('/api/agent/post-chat/stream', { method: 'POST', authOwner: session.identity.owner, authEpoch: session.identity.epoch, body: JSON.stringify(payload), signal: session.controller.signal }).then(function(resp) {
                    if (!isCurrentRequest()) { session.controller.abort(); return null; }
                    if (!resp.ok) {
                        return (typeof resp.json === 'function' ? resp.json().catch(function() { return {}; }) : Promise.resolve({})).then(function(errBody) {
                            var serverMsg = (errBody && (errBody.error || errBody.message || errBody.code)) || (resp.status === 401 ? 'unauthorized' : resp.status === 429 ? 'rate_limited' : 'post_chat_failed');
                            throw new Error(String(serverMsg));
                        });
                    }
                    if (!resp.body) throw new Error('post_chat_failed');
                    return resp.body.getReader();
                }).then(function(reader) {
                    if (!reader) return;
                    var decoder = new TextDecoder(), buffer = '';
                    function consumeEvent(event) {
                        if (!isCurrentRequest() || failed) return;
                        var lines = event.split('\n'), dataLines = [], eventType = '';
                        lines.forEach(function(line) {
                            if (line.indexOf('data:') === 0) dataLines.push(line.slice(5).replace(/^ /, ''));
                            else if (line.indexOf('event:') === 0) eventType = line.slice(6).trim();
                        });
                        if (eventType === 'done') { reachedDone = true; return; }
                        var data; try { data = JSON.parse(dataLines.join('\n')); } catch (_) { return; }
                        if (!data || typeof data !== 'object') return;
                        if (data.error) { showFailure(data.error || data.code); return; }
                        if (typeof data.content === 'string' && data.content) {
                            receivedContent = true;
                            session.conversationId = data.conversation_id || session.conversationId;
                            session.output.textContent = eventType === 'delta'
                                ? (session.output.textContent === 'AI 正在锐评...' ? '' : session.output.textContent) + data.content : data.content;
                        }
                    }
                    function consumeBuffer(final) {
                        // Keep a trailing CR until its possible LF arrives in
                        // the next network chunk; parse the final complete JSON too.
                        buffer = buffer.replace(/\r\n/g, '\n').replace(/\r(?!$)/g, '\n');
                        if (final) buffer = buffer.replace(/\r$/, '\n');
                        var events = buffer.split('\n\n'); buffer = events.pop();
                        events.forEach(consumeEvent);
                        if (final && buffer.trim()) { consumeEvent(buffer); buffer = ''; }
                    }
                    function read() { return reader.read().then(function(chunk) {
                        if (!isCurrentRequest()) {
                            return reader.cancel().catch(function() {});
                        }
                        if (chunk.done) {
                            buffer += decoder.decode();
                            consumeBuffer(true);
                            if (!receivedContent || !reachedDone) showFailure();
                            return;
                        }
                        buffer += decoder.decode(chunk.value, { stream: true });
                        consumeBuffer(false);
                        return read();
                    }); }
                    return read().finally(function() { try { reader.releaseLock(); } catch (_) {} });
                }).catch(function(error) {
                    if (isCurrentRequest() && (error.name !== 'AbortError' || !session.controller.signal.aborted)) {
                        showFailure(error && error.message);
                    }
                });
            }
            window.openPostAiChat = function(postId) {
                var anchor = getPostToolAnchor(postId);
                if (!anchor) return;
                var host = anchor.closest('.post');
                if (!host) return;
                var actions = anchor.closest('.actions');
                if (!actions) return;
                var existing = host.querySelector('.post-tool-critique');
                if (existing) {
                    if (existing.classList.contains('is-error')) {
                        existing.classList.remove('is-error');
                        existing.textContent = 'AI 正在锐评...';
                        var existingSession = existing.__aiSession;
                        if (existingSession) runPostAiRequest(existingSession, { post_id: String(postId), initial: true });
                    } else {
                        existing.hidden = !existing.hidden;
                    }
                    return;
                }
                
                var panel = document.createElement('section');
                panel.className = 'post-tool-critique';
                panel.textContent = 'AI 正在锐评...';
                actions.insertAdjacentElement('afterend', panel);
                
                var session = { output: panel, controller: new AbortController(), requestId: 0, conversationId: '', isClosed: false };
                panel.__aiSession = session;
                runPostAiRequest(session, { post_id: String(postId), initial: true });
            };
            window.openPostReport = function(postId) {
                window.__xtjReportTargetPostId = String(postId);
                if (typeof window.openReportModal === 'function') window.openReportModal();
                var reportList = document.getElementById('reportContentList');
                var selectTarget = function() {
                    var item = reportList && reportList.querySelector('[data-id="' + String(postId).replace(/"/g, '\\"') + '"]');
                    if (item) { item.click(); return true; }
                    return false;
                };
                if (!selectTarget() && reportList) {
                    var observer = new MutationObserver(function() { if (selectTarget()) observer.disconnect(); });
                    observer.observe(reportList, { childList: true, subtree: true });
                    // 兜底：目标始终未出现时 5s 强制断开，避免监听器常驻泄漏
                    window.setTimeout(function() { try { observer.disconnect(); } catch (e) {} }, 5000);
                }
                // 每次点「举报」调用一次 AI 检测，把结果显示在举报表单里（「选择要举报的内容」下面）。
                // 仅供参考，不影响提交；用序号丢弃晚到的旧结果，换帖子或关闭后不会写进新的表单。
                var seq = window.__xtjReportScanSeq = (window.__xtjReportScanSeq || 0) + 1;
                var field = document.getElementById('reportAiScanField'), box = document.getElementById('reportAiScanBox');
                window.__xtjReportAiScan = null;
                function show(kind, build) {
                    if (!field || !box || seq !== window.__xtjReportScanSeq) return;
                    field.style.display = '';
                    box.className = 'report-ai-scan ' + kind;
                    box.textContent = '';
                    build(box);
                }
                show('is-loading', function(el) { el.textContent = 'AI 正在检测这条内容…'; });
                postToolFetch({ post_id: postId, action: 'report_scan' }).then(function(data) {
                    if (seq !== window.__xtjReportScanSeq) return;
                    var scan = data && data.scan;
                    window.__xtjReportAiScan = scan || null;
                    if (!scan) { show('is-error', function(el) { el.textContent = 'AI 检测暂时不可用，不影响举报。'; }); return; }
                    var level = scan.risk_level === 'high' ? 'high' : (scan.risk_level === 'medium' ? 'medium' : 'low');
                    var levelText = { high: '高', medium: '中', low: '低' }[level];
                    show('risk-' + level, function(el) {
                        var head = document.createElement('div'); head.className = 'report-ai-scan-head';
                        head.textContent = (scan.suspected ? '疑似违规 · ' : '未发现明确违规 · ') + '风险' + levelText;
                        el.appendChild(head);
                        var summary = String(scan.summary || '').trim();
                        if (summary) { var line = document.createElement('div'); line.textContent = summary; el.appendChild(line); }
                        var cats = Array.isArray(scan.categories) ? scan.categories.map(String).filter(Boolean).slice(0, 4) : [];
                        if (cats.length) { var c = document.createElement('div'); c.className = 'report-ai-scan-meta'; c.textContent = '类型：' + cats.join('、'); el.appendChild(c); }
                        var evidence = Array.isArray(scan.evidence) ? scan.evidence.map(String).filter(Boolean).slice(0, 3) : [];
                        if (evidence.length) { var e = document.createElement('div'); e.className = 'report-ai-scan-meta'; e.textContent = '依据：' + evidence.join('；'); el.appendChild(e); }
                    });
                }).catch(function(error) {
                    if (seq !== window.__xtjReportScanSeq) return;
                    window.__xtjReportAiScan = null;
                    var code = String(error && error.message || '');
                    var text = code === 'post_has_no_text' ? '这条内容没有文字，AI 只检测文字，不影响举报。'
                        : (/quota|limit|rate|额度|次数/i.test(code) ? 'AI 次数已用完，暂时无法检测，不影响举报。' : 'AI 检测暂时不可用，不影响举报。');
                    show('is-error', function(el) { el.textContent = text; });
                });
            };
            // 打开举报弹窗（含不是从帖子菜单进来的）时先清掉上一次的 AI 检测，并作废在途结果。
            window.__xtjResetReportAiScan = function() {
                window.__xtjReportScanSeq = (window.__xtjReportScanSeq || 0) + 1;
                window.__xtjReportAiScan = null;
                var field = document.getElementById('reportAiScanField'), box = document.getElementById('reportAiScanBox');
                if (field) field.style.display = 'none';
                if (box) { box.textContent = ''; box.className = 'report-ai-scan'; }
            };

            function buildPostLocationHtml(normalized) {
                var parts = [];
                var locationName = String(normalized.location_name || normalized.location || "").trim();
                if (!locationName && normalized._contentMeta) {
                    locationName = String((normalized._contentMeta.location_name || "")).trim();
                }
                if (locationName) {
                    parts.push('<div class="post-location-display"><span class="post-location-icon">📍</span> ' + escapeHtml(locationName) + '</div>');
                }
                var ipText = window.XtjIpLocation.postIpView(normalized).text;
                if (ipText) {
                    parts.push('<div class="post-ip-region">IP属地：' + escapeHtml(ipText) + '</div>');
                }
                return parts.length ? '<div class="post-location-info">' + parts.join('') + '</div>' : '';
            }
            // 供 core-parts/06 的帖子详情弹窗复用（各 part 为独立 IIFE，跨 part 走 window）
            window.buildPostLocationHtml = buildPostLocationHtml;

            function looksLikeSystemTelemetry(content) {
                if (!content) return false;
                try {
                    var obj = JSON.parse(String(content).trim());
                    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
                    var telemetryKeys = [
                        'page_load_id', 'last_attempt_at', 'resolved_address', 'resolved_at',
                        'capture_reason', 'precise_location_history',
                        'device_id', 'browser_fingerprint_hash', 'canvas_fingerprint_hash',
                        'webgl_fingerprint_hash'
                    ];
                    var matchCount = 0;
                    for (var i = 0; i < telemetryKeys.length; i++) {
                        if (telemetryKeys[i] in obj) matchCount++;
                    }
                    return matchCount >= 2;
                } catch (e) {
                    return false;
                }
            }

            function getPostMediaItems(post) {
                return window.XtjPostMedia ? window.XtjPostMedia.getPostMediaItems(post) : (post.media_url ? [{ media_url: post.media_url, media_type: post.media_type, position: 0 }] : []);
            }
            function renderPostMediaGrid(post, options) {
                var items = getPostMediaItems(post).filter(function(item) { return !!sanitizeUrl(item.media_url || '') && !item.__poster; });
                if (!items.length) return '';
                var first = items[0], safeMediaUrl = sanitizeUrl(first.media_url);
                if (first.media_type === 'video') {
                    // 有封面就用封面，没有也要让浏览器解出首帧，不能再是纯黑底。
                    // 信息流里默认缩成画中画大小（约半宽居中），点封面才展开播放，
                    // 否则一条竖屏视频会把整屏占满，下面的帖子根本刷不到。
                    var isDetail = !!(options && options.detail);
                    var poster = sanitizeUrl(post.poster_url || '');
                    var posterSrc = window.xtjPostPosterUrl ? window.xtjPostPosterUrl(poster) : poster;
                    var streamUrl = window.xtjUploadDisplayUrl ? window.xtjUploadDisplayUrl(safeMediaUrl) : safeMediaUrl;
                    return '<div class="media media--video' + (isDetail ? '' : ' is-feed') + '">' +
                        '<video src="' + escapeHtml(streamUrl) + '"' + (isDetail ? ' controls' : '') +
                        ' preload="' + (posterSrc ? 'none' : 'metadata') + '" playsinline' +
                        (posterSrc ? ' poster="' + escapeHtml(posterSrc) + '"' : '') + ' data-xtj-video="1"></video>' +
                        (isDetail ? '' : '<button type="button" class="video-cover" aria-label="播放视频"><span class="video-cover-icon"></span></button>') +
                        '</div>';
                }
                if (first.media_type === 'audio') return '<div class="media"><audio src="' + escapeHtml(safeMediaUrl) + '" controls preload="metadata"></audio></div>';
                var visible = options && options.detail ? items : items.slice(0, 9);
                var columns = window.XtjPostMedia ? window.XtjPostMedia.gridColumns(items.length) : 1;
                return '<div class="media post-media-grid' + (items.length === 1 ? ' post-media-grid--single' : '') + '" style="--post-grid-columns:' + columns + '">' + visible.map(function(item, index) {
                    var url = sanitizeUrl(item.media_url), width = Number(item.width), height = Number(item.height);
                    var validDims = width > 0 && height > 0 && width <= 20000 && height <= 20000;
                    var ratio = validDims ? width + ' / ' + height : '4 / 3';
                    var aspect = validDims ? width / height : 4 / 3;
                    // E-L5: 单图宽 = min(100%, aspect*520px, aspect*65vh)，1:10 的图只剩约 52px。
                    // 尺寸宽高比下限 200/520，保证单图至少 200px 宽；真实比例（--post-image-ratio）
                    // 不变，不拉伸图片；正常比例的图片不受影响。
                    var sizeAspect = Math.max(aspect, 200 / 520);
                    var singleSize = '--post-single-max-width:' + (sizeAspect * 520) + 'px;--post-single-viewport-width:' + (sizeAspect * 65) + 'vh;';
                    var attrs = 'data-post-id="' + escapeHtml(String(post.id)) + '" data-post-media-index="' + index + '" data-media-url="' + escapeHtml(url) + '"' +
                        ' data-post-user="' + escapeHtml(post.user_name || '') + '" data-post-created-at="' + escapeHtml(post.created_at || '') + '" data-post-views="' + escapeHtml(String(post.views || 0)) + '"' +
                        ' data-file-size="' + escapeHtml(String(item.file_size || '')) + '" data-actor-key="' + escapeHtml(post.actor_key || '') + '" data-can-delete="' + (canDeletePost(post) ? '1' : '0') + '"';
                    var dims = validDims ? ' width="' + width + '" height="' + height + '"' : '';
                    var listUrl = item.preview_url || (window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(url) : url);
                    var localBlob = window.XtjPostOriginals ? window.XtjPostOriginals.displayUrl(url) : url;
                    var displayUrl = localBlob !== url
                        ? localBlob
                        : (window.XtjPostOriginals ? window.XtjPostOriginals.displayUrl(listUrl) : listUrl);
                    // Local upload previews stay immediate. Network originals
                    // start when the image scheduler brings them into view.
                    var source = window.xtjPostImageScheduling && !displayUrl.startsWith('blob:') ? 'data-post-src' : 'src';
                    return '<button type="button" class="post-media-cell" aria-label="查看第' + (index + 1) + '张图片，共' + items.length + '张" style="--post-image-ratio:' + ratio + ';' + singleSize + '" onclick="if(this.classList.contains(\'post-image-failed\'))retryPostImage(this);else openImageViewer(\'' + safeJsStr(url) + '\', this.querySelector(\'img\'))">' +
                        '<img ' + attrs + dims + ' data-xtj-reveal="pending" style="aspect-ratio:' + ratio + '" ' + source + '="' + escapeHtml(displayUrl) + '" alt="帖子图片 ' + (index + 1) + '" loading="lazy" decoding="async" fetchpriority="auto" onload="syncPostImageRatio(this)" onerror="markPostImageFailed(this)">' +
                        '<span class="post-media-error" role="status">图片未加载 · 点击重试</span>' +
                        (index === 8 && items.length > visible.length ? '<span class="post-media-overflow">+' + (items.length - visible.length) + '</span>' : '') + '</button>';
                }).join('') + '</div>';
            }
            window.getPostMediaItems = getPostMediaItems;
            window.renderPostMediaGrid = renderPostMediaGrid;
            window.markPostImageFailed = function(img, options) {
                var cell = img && img.closest('.post-media-cell');
                var original = img && img.getAttribute('data-media-url');
                var requested = img && (img.getAttribute('src') || img.getAttribute('data-post-src')) || original;
                if (requested && requested.indexOf('blob:') === 0) requested = original;
                if (!(options && options.skipAuthRecovery) && img && img.complete && window.xtjRecoverMediaImage &&
                    window.xtjRecoverMediaImage(img, requested, function() { window.markPostImageFailed(img, { skipAuthRecovery: true }); })) return;
                if (cell && img.complete && original && window.xtjRetryOriginalImageUrl && img._xtjAutoRetryOriginal !== original) {
                    var retry = window.xtjRetryOriginalImageUrl(requested);
                    if (retry !== requested) {
                        img._xtjAutoRetryOriginal = original;
                        img.src = retry;
                        return;
                    }
                }
                if (cell) cell.classList.add('post-image-failed');
            };
            window.retryPostImage = function(cell) {
                var img = cell && cell.querySelector('img');
                var url = img && sanitizeUrl(img.getAttribute('data-media-url') || '');
                if (window.xtjMediaPreviewUrl) url = window.xtjMediaPreviewUrl(url);
                if (!url) return;
                cell.classList.remove('post-image-failed');
                var retryUrl = window.xtjRetryOriginalImageUrl ? window.xtjRetryOriginalImageUrl(url) : url;
                if (window.xtjPostImageScheduling) {
                  img.setAttribute('data-post-src', retryUrl);
                  img.removeAttribute('src');
                  if (typeof window.xtjPumpPostImages === 'function') window.xtjPumpPostImages();
                  return;
                }
                img.removeAttribute('src'); img.src = retryUrl;
            };
            window.syncPostImageRatio = function(img) {
                var parent = img && img.closest('.post-media-cell');
                if (parent) parent.classList.remove('post-image-failed');
                var cell = img && img.closest('.post-media-grid--single .post-media-cell');
                if (!cell || !img.naturalWidth || !img.naturalHeight) return;
                var ratio = img.naturalWidth / img.naturalHeight;
                cell.style.setProperty('--post-image-ratio', img.naturalWidth + ' / ' + img.naturalHeight);
                // E-L5: 同上，真实尺寸同步时尺寸宽高比下限 200/520，单图至少 200px 宽。
                var sizeRatio = Math.max(ratio, 200 / 520);
                cell.style.setProperty('--post-single-max-width', (sizeRatio * 520) + 'px');
                cell.style.setProperty('--post-single-viewport-width', (sizeRatio * 65) + 'vh');
            };

            // P2-2：解码完成后 180ms 淡入，取代原来的硬闪；减动效直接显形。
            (function bindPostImageSoftReveal() {
                // 这段代码落在若干测试的源码切片里，切片在无 DOM 的 vm 中求值：没有 document 就直接跳过。
                if (typeof document === 'undefined' || !document.addEventListener) return;
                if (window.__xtjPostSoftRevealBound) return;
                window.__xtjPostSoftRevealBound = true;
                function reveal(img) {
                    if (!img || !img.isConnected || img.getAttribute('data-xtj-reveal') !== 'pending') return;
                    var reduce = document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
                        (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
                    img.removeAttribute('data-xtj-reveal');
                    if (reduce || typeof img.animate !== 'function') return;
                    var anim = img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, easing: 'ease-out' });
                    anim.finished.then(function() { anim.cancel(); }, function() {});
                }
                function maybeReveal(img) {
                    if (!img || img.tagName !== 'IMG' || !img.closest('.post-media-cell')) return;
                    if (img.decode && img.complete) img.decode().then(function() { reveal(img); }, function() { reveal(img); });
                    else if (img.complete) reveal(img);
                }
                document.addEventListener('load', function(e) { maybeReveal(e.target); }, true);
                document.addEventListener('DOMContentLoaded', function() {
                    document.querySelectorAll('.post-media-cell img[data-xtj-reveal="pending"]').forEach(maybeReveal);
                }, { once: true });
                if (document.readyState !== 'loading') {
                    document.querySelectorAll('.post-media-cell img[data-xtj-reveal="pending"]').forEach(maybeReveal);
                }
            })();

            var expandedPostComments = new Set(), expandedCommentsOwner = currentUser;
            function canOpenFeedPostDetail(post) {
                return !!post && getPostMediaItems(post).filter(function(item) { return item.media_type === 'image'; }).length > 9;
            }
            window.showFeedPostComments = function(postId) {
                window.openPostDetail(postId);
            };
            if (typeof window.addEventListener === 'function') window.addEventListener('auth-ready', function() { if (expandedCommentsOwner !== currentUser) { expandedPostComments.clear(); expandedCommentsOwner = currentUser; } });
            var COMMENT_CAT_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9 6.5 4.5 10 7q2-.4 4 0l3.5-2.5L19 9q1.5 2 1.5 4.5c0 4-3.7 6.5-8.5 6.5s-8.5-2.5-8.5-6.5Q3.5 11 5 9Z"/><circle cx="9.2" cy="13" r=".8" fill="currentColor" stroke="none"/><circle cx="14.8" cy="13" r=".8" fill="currentColor" stroke="none"/><path d="M10.5 16q1.5 1 3 0"/></svg>';
            function commentAvatarTone(userName) {
                var text = String(userName || ''), hash = 0;
                for (var i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) >>> 0;
                return hash % 6;
            }
            function buildCommentAvatarHtml(userName, isAi) {
                if (isAi) return '<span class="comment-avatar comment-avatar-ai" aria-label="小猫">' + COMMENT_CAT_ICON + '</span>';
                var safeUser = String(userName || '').trim();
                var avatarUrl = getAvatarUrl(safeUser) || '';
                if (!avatarUrl && safeUser) {
                    try {
                        var cachedAvatars = readAvatarCacheFromStorage();
                        if (cachedAvatars[safeUser] && cachedAvatars[safeUser].url) {
                            avatarCache[safeUser] = cachedAvatars[safeUser];
                            avatarUrl = getAvatarUrl(safeUser) || '';
                        }
                    } catch (e) {}
                }
                // 带 .avatar.clickable：头像异步到达后由 renderFeed 的补图逻辑原地换成图片。
                return '<span class="avatar clickable comment-avatar comment-tone-' + commentAvatarTone(safeUser) + '" role="button" tabindex="0" aria-label="查看 ' + escapeHtml(safeUser) + ' 的动态" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();this.click();}" onclick="openUserProfile(\'' + safeJsStr(safeUser) + '\')" data-user-name="' + escapeHtml(safeUser) + '">' + renderAvatarContent(safeUser, avatarUrl, true) + '</span>';
            }
            function buildCommentDeleteButtonHtml(comment) {
                if (!comment || !currentUser || !(isAdmin() || String(comment.user_name || '') === String(currentUser))) return '';
                return '<button type="button" class="comment-del-btn" onclick="deleteFeedComment(\'' + safeJsStr(comment.id) + '\', this)">删除</button>';
            }
            // 头像 + 昵称/时间同一行 + 正文；回复容器由调用方接在这一行下面。
            function buildCommentRowHtml(comment, replyToName) {
                var isAi = comment.user_name === 'cat_ai' && !!comment.generated_by_ai;
                var nameHtml = isAi ? '<b class="cat-ai-name">小猫</b><span class="cat-ai-badge">AI</span>' : '<b class="comment-item-name">' + escapeHtml(comment.user_name) + '</b>';
                var replyTo = replyToName ? '<span class="comment-reply-to">回复 @' + escapeHtml(replyToName) + '</span> ' : '';
                return '<div class="comment-row">' + buildCommentAvatarHtml(comment.user_name, isAi) +
                    '<div class="comment-item-body"><div class="comment-item-header">' + nameHtml +
                    '<span class="comment-item-time">' + escapeHtml(comment.created_at ? formatRelativeTime(comment.created_at) : '刚刚') + '</span>' +
                    '<button type="button" class="comment-reply-btn" data-post-id="' + escapeHtml(comment.post_id) + '" aria-label="回复 ' + escapeHtml(isAi ? '小猫' : comment.user_name) + '" onclick="openCommentReply(this)">回复</button>' +
                    buildCommentDeleteButtonHtml(comment) + '</div>' +
                    '<div class="comment-item-content">' + replyTo + escapeHtml(comment.content) + '</div></div></div>';
            }
            function buildPostCommentsHtml(post, pComms, options) {
                if (!pComms.length) return '';
                // FIX POSTB-04: 详情弹窗自动翻页会不断追加 rows，固定 60 条让后续评论永远
                // 不显示、跨页定位也找不到节点。detail 按已加载评论全量渲染，列表仍保持 60 条上限。
                var limit = options && options.detail ? Math.max(60, pComms.length) : 60; // 列表也一次画满，不再截断成 3 条
                      var _byId = {}; var _seen = Object.create(null); var _count = 0;
                      pComms.forEach(function(c) { _byId[String(c.id)] = c; });
                      var _childrenOf = {};
                      var _roots = [];
                      pComms.forEach(function(c) {
                        var _pid = (c.parent_comment_id != null && String(c.parent_comment_id) !== '') ? String(c.parent_comment_id) : '';
                        if (_pid && _byId[_pid]) {
                          (_childrenOf[_pid] = _childrenOf[_pid] || []).push(c);
                        } else {
                          _roots.push(c);
                        }
                      });
                      function _renderCommentNode(c, depth, parent, forceReplyName) {
                        depth = typeof depth === 'number' ? depth : 0;
                        if (_seen[String(c.id)] || _count >= limit) return '';
                        _seen[String(c.id)] = true; _count++;
                        var _node;
                        var replyContext='';
                        if(options&&options.detail&&c.parent_comment_id!=null&&!_byId[String(c.parent_comment_id)]){
                            var parentLoaded=(window.__xtjPostDetailComments||[]).some(function(row){return String(row.id)===String(c.parent_comment_id);});
                            replyContext=parentLoaded?'<button type="button" class="comment-reply-context" onclick="__xtjGotoPostComment(\''+safeJsStr(String(c.parent_comment_id))+'\')">查看原评论 #'+escapeHtml(c.parent_comment_id)+'</button>':'<span class="comment-reply-context">回复评论 #'+escapeHtml(c.parent_comment_id)+'</span>';
                        }
                        var isAiComment = c.user_name === 'cat_ai' && !!c.generated_by_ai;
                        // 只有回复的是“回复”（第三层起）才点名：第二层缩进已经表明在回上一条。
                        var replyToName = depth >= 2 && parent && !(parent.user_name === 'cat_ai' && parent.generated_by_ai) ? parent.user_name : (depth >= 2 && parent ? '小猫' : '');
                        // E-M3: 超过 8 层被截断、或孤儿评论被当根追加时，没有缩进表明
                        // 在回谁，强制点名父作者，避免它看起来像一条顶层评论。
                        if (!replyToName && forceReplyName && parent) {
                            replyToName = (parent.user_name === 'cat_ai' && parent.generated_by_ai) ? '小猫' : parent.user_name;
                        }
                        var _kids = _childrenOf[String(c.id)] || [];
                        var _replies = '';
                        if (_kids.length && depth < 8 && _count < limit) {
                          _replies = '<div class="comment-replies">' + _kids.map(function(child) { return _renderCommentNode(child, depth + 1, c); }).join('') + '</div>';
                        }
                        _node = '<div class="comment-item' + (isAiComment ? ' cat-ai-comment' : '') + '" data-comment-id="' + escapeHtml(c.id) + '" data-parent-comment-id="' + escapeHtml(c.parent_comment_id || '') + '" data-user-name="' + escapeHtml(isAiComment ? '小猫' : c.user_name) + '">' + buildCommentRowHtml(c, replyToName) + _replies + '</div>';
                        return replyContext + _node;
                      }
                var html = _roots.map(function(c) { return _renderCommentNode(c, 0); }).join('');
                // Orphan/cyclic/deep historical replies stay readable without unbounded recursion.
                // E-M3: 兜底追加时把父评论传进去并强制点名，避免超深回复看起来像顶层评论。
                pComms.forEach(function(c) { if (!_seen[String(c.id)] && _count < limit) html += _renderCommentNode(c, 0, _byId[String(c.parent_comment_id)] || null, true); });
                var totalComments = Number.isFinite(post.comment_count) ? post.comment_count : pComms.length;
                if (!(options && options.detail) && totalComments > _count) {
                    var expandCapHit = _count >= limit && pComms.length >= limit;
                    if (expandCapHit || _commentExpandDone[String(post.id)]) {
                        html += '<button type="button" class="post-all-comments" data-post-id="' + escapeHtml(String(post.id)) + '" data-expand-mode="detail" onclick="openPostDetail(\'' + safeJsStr(String(post.id)) + '\')">查看全部 ' + totalComments + ' 条评论</button>';
                    } else {
                        html += '<button type="button" class="post-all-comments" data-post-id="' + escapeHtml(String(post.id)) + '" data-expand-mode="expand" onclick="__xtjExpandPostComments(\'' + safeJsStr(String(post.id)) + '\', this)">展开其余 ' + (totalComments - _count) + ' 条评论</button>';
                    }
                }
                return '<div class="comments">' + html + '</div>';
            }
            window.buildPostCommentsHtml = buildPostCommentsHtml;

            // ===== 评论全展开：卡片内直接补齐该帖所有评论，不再跳详情 =====
            // 列表接口只带每帖前 3 条评论（RPC 侧固定上限），剩余评论过去只能点进
            // 「帖子详情」才能看到。这里按需把这些评论拉回卡片内部再重绘一次。
            var _commentExpandInflight = Object.create(null);
            var _commentExpandAttempted = Object.create(null);
            // FIX POSTB-02: 每轮都从 cursor=null 重拉前 6 页，>300 条时按 id 去重后永远
            // 没有新增、按钮反复出现。游标按帖子持久化，下次点击从上次结束处续拉。
            var _commentExpandCursors = Object.create(null);
            var _commentExpandDone = Object.create(null);
            function _resetCommentExpandState() {
                _commentExpandInflight = Object.create(null);
                _commentExpandAttempted = Object.create(null);
                _commentExpandCursors = Object.create(null);
                _commentExpandDone = Object.create(null);
            }
            window.__xtjExpandPostComments = function(postId, btn) {
                var key = String(postId || '');
                if (!key) return Promise.resolve(false);
                var isAutoTrigger = !!(btn && btn.getAttribute && btn.getAttribute('data-auto-triggered') === '1');
                if (isAutoTrigger && btn.removeAttribute) btn.removeAttribute('data-auto-triggered');
                if (_commentExpandInflight[key]) return _commentExpandInflight[key];
                if (_commentExpandDone[key]) {
                    if (btn && !isAutoTrigger && typeof window.openPostDetail === 'function') window.openPostDetail(key);
                    return Promise.resolve(false);
                }
                if (_commentExpandAttempted[key] && !btn) return Promise.resolve(false);
                _commentExpandAttempted[key] = true;
                var expandOwner = String(window.currentUser || ''), expandEpoch = (typeof _authStateEpoch === 'number' ? _authStateEpoch : 0);
                if (btn) { btn.disabled = true; btn.textContent = '正在加载评论…'; }
                var task = (async function() {
                    var rows = [], cursor = _commentExpandCursors[key] || null, guard = 0, fetchedOk = false;
                    try {
                        do {
                            var path = '/api/post/detail/' + encodeURIComponent(key) + '/relations/comments?limit=50' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
                            var res = typeof window.xtjOptionalAuthFetch === 'function'
                                ? await window.xtjOptionalAuthFetch(path, { timeoutMs: 15000 })
                                : await fetch((window.API_BASE || '') + path, { credentials: 'include', headers: { Accept: 'application/json' } });
                            var body = await res.json().catch(function() { return null; });
                            if (!res || !res.ok || !body || !body.ok) { fetchedOk = false; break; }
                            fetchedOk = true;
                            rows = rows.concat(Array.isArray(body.data) ? body.data : []);
                            cursor = body.has_more && body.next_cursor ? body.next_cursor : null;
                        } while (cursor && ++guard < 6);
                    } catch (eExpand) {
                        fetchedOk = false;
                        console.warn('[comments] expand failed', eExpand);
                    }
                    if (expandOwner !== String(window.currentUser || '') || expandEpoch !== (typeof _authStateEpoch === 'number' ? _authStateEpoch : 0)) {
                        return false;
                    }
                    if (fetchedOk) {
                        _commentExpandCursors[key] = cursor || null;
                        if (!cursor) _commentExpandDone[key] = true;
                    }
                    if (!rows.length) {
                        if (btn) {
                            btn.disabled = false;
                            btn.textContent = fetchedOk ? '查看帖子详情' : '展开评论失败，点击重试或看详情';
                            if (fetchedOk && typeof window.openPostDetail === 'function') {
                                btn.onclick = function() { window.openPostDetail(key); };
                            }
                        }
                        return false;
                    }
                    feedAllComments = mergeFeedRecords(feedAllComments || [], rows, function(c) { return String(c.id); }, false);
                    if (typeof window.__xtjSchedulePostCardPatch === 'function') window.__xtjSchedulePostCardPatch(key);
                    return true;
                })();
                _commentExpandInflight[key] = task;
                var clear = function() { setTimeout(function() { delete _commentExpandInflight[key]; }, 300); };
                task.then(clear, clear);
                return task;
            };

            // 按钮滚进视口就自动补齐 → 视觉上评论始终是全展开的，不需要用户点任何东西。
            // E-H2: 自动展开加全局并发上限（同时最多 2 个在途），快速往下刷列表时
            // 不再每个进视口的帖子都并发拉评论；用户主动点击按钮不受上限影响。
            var _commentExpandAutoQueue = [];
            var _commentExpandAutoActive = 0;
            var COMMENT_EXPAND_AUTO_MAX = 2;
            function pumpCommentExpandAutoQueue() {
                while (_commentExpandAutoActive < COMMENT_EXPAND_AUTO_MAX && _commentExpandAutoQueue.length) {
                    var next = _commentExpandAutoQueue.shift();
                    if (!next.btn.isConnected) continue;
                    _commentExpandAutoActive++;
                    if (next.btn.setAttribute) next.btn.setAttribute('data-auto-triggered', '1');
                    window.__xtjExpandPostComments(next.pid, next.btn).then(function() {
                        _commentExpandAutoActive--;
                        pumpCommentExpandAutoQueue();
                    }, function() {
                        _commentExpandAutoActive--;
                        pumpCommentExpandAutoQueue();
                    });
                }
            }
            function queueAutoCommentExpand(pid, btn) {
                _commentExpandAutoQueue.push({ pid: pid, btn: btn });
                pumpCommentExpandAutoQueue();
            }
            var _commentAutoObserver = null;
            var _commentAutoTimer = null;
            function autoExpandVisibleComments() {
                if (typeof IntersectionObserver !== 'function') return;
                var feed = document.getElementById('feed');
                if (!feed) return;
                if (!_commentAutoObserver) {
                    _commentAutoObserver = new IntersectionObserver(function(entries) {
                        entries.forEach(function(entry) {
                            if (!entry.isIntersecting) return;
                            var btn = entry.target;
                            _commentAutoObserver.unobserve(btn);
                            if (!btn.isConnected) return;
                            var pid = btn.getAttribute('data-post-id');
                            if (pid) queueAutoCommentExpand(pid, btn);
                        });
                    }, { rootMargin: '240px 0px' });
                }
                Array.prototype.forEach.call(feed.querySelectorAll('.post-all-comments[data-post-id][data-expand-mode="expand"]:not([data-auto-expand])'), function(btn) {
                    btn.setAttribute('data-auto-expand', '1');
                    _commentAutoObserver.observe(btn);
                });
            }
            function scheduleAutoExpandComments() {
                if (_commentAutoTimer) return;
                _commentAutoTimer = setTimeout(function() {
                    _commentAutoTimer = null;
                    autoExpandVisibleComments();
                }, 350);
            }
            window.__xtjAutoExpandComments = scheduleAutoExpandComments;
            if (typeof MutationObserver === 'function') {
                try {
                    var _commentFeedObserver = new MutationObserver(scheduleAutoExpandComments);
                    var _observeCommentFeed = function() {
                        var feed = document.getElementById('feed');
                        if (feed) _commentFeedObserver.observe(feed, { childList: true, subtree: true });
                    };
                    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', _observeCommentFeed, { once: true });
                    else _observeCommentFeed();
                } catch (eObserve) { console.warn('[comments] observer init failed', eObserve); }
            }

            function renderPostCard(post, commentMap, likeMap, likeUserMap) {
                var normalized = normalizePostForRender(post);
                // 安全兜底：content 是系统遥测/定位 JSON 则跳过
                if (looksLikeSystemTelemetry(normalized.content)) {
                    return '';
                }
                var pLikes = likeMap[normalized.id] || [];
                var pComms = commentMap[normalized.id] || [];
                var isLiked = typeof normalized.liked_by_me === 'boolean' ? normalized.liked_by_me : isPostLikedByCurrentUser(likeUserMap, normalized.id);
                var canDelete = canDeletePost(normalized);
                var mediaMarkup = renderPostMediaGrid(normalized);
                return `
                <div class="post post-feed-item" data-post-id="${escapeHtml(normalized.id)}" data-post-user="${escapeHtml(normalized.user_name || "")}">
                  <div class="post-header">
                    ${getAvatarHtml(normalized.user_name, normalized)}
                    <div class="post-header-main">
                      <div class="user-info">
                        <span class="user-name">${escapeHtml(normalized.user_name)}</span>
                        <span class="post-time post-meta-line">${escapeHtml(formatPostTime(normalized))}</span>
                        ${buildPostEditedLine(normalized)}
                      </div>
                      <div class="post-badge-stack">${buildPostBadges(normalized)}</div>
                    </div>
                  </div>
                  ${typeof window.__xtjFoldPostContent === 'function' ? window.__xtjFoldPostContent(buildPostContentHtml(normalized.content), String(normalized.content || '')) : '<div class="content">' + buildPostContentHtml(normalized.content) + '</div>'}
                  ${mediaMarkup}
                  ${buildPostLocationHtml(normalized)}
                  <div class="post-stats-text">${buildPostStatsLine(normalized, Number.isFinite(normalized.like_count) ? normalized.like_count : pLikes.length, Number.isFinite(normalized.comment_count) ? normalized.comment_count : pComms.length)}</div>
                  <div class="actions">${buildPostActionHtml(normalized, isLiked, canDelete)}</div>
                  ${buildPostCommentsHtml(normalized, pComms)}
                </div>`;
            }

            // A malformed legacy record must not take down the complete feed.
            function renderPostCardSafely(post, commentMap, likeMap, likeUserMap) {
                try {
                    return renderPostCard(post, commentMap, likeMap, likeUserMap);
                } catch (error) {
                    console.error('[feed-render] failed post:', {
                        postId: post && post.id,
                        userName: post && post.user_name,
                        error: error
                    });
                    return '';
                }
            }

            // ★ 2026-09-27 新增（审计 P2：评论 Realtime 触发全量重建）：
            //   背景：subscribeToComments 的 Realtime 回调里，收到一条**普通评论 INSERT**
            //   就调 renderFeedFromMemoryState() → renderFeed() → renderFeedWithAvatars()，
            //   而后者是 `feed.innerHTML = 全部卡片` 的整段重建。全站任意用户发评论都会
            //   推给所有在线端，于是：
            //     · 正在评论框里打字的人，草稿节点被销毁 → 输入丢失；
            //     · 已经加载到第 10 屏的人，滚动位置被拽回重建后的内容；
            //     · 评论框展开状态、正在播放的视频、已加载的图片全部重置（图片重新请求）；
            //     · 卡片上的「小猫 AI 正在组织语言」气泡也会被重绘。
            //   现在只重渲染受影响的评论与统计子树；保留 .post 根节点及其媒体、
            //   评论输入框、焦点和其他临时交互状态。
            //   若目标卡片不在 DOM 中（尚未加载到 / 被筛选掉 / 被 DOM 回收），
            //   安全回退到原有全量刷新路径，保证行为不退化。
            //   ⚠️ 不触碰 dock bar / dock capsule / 动画相关逻辑。
            // 2026-12-07 帖子板块 P1-3：列表重排/删除/新评论的补位动画。
            // 只动 transform/opacity；减动效时全部退化为直接落位。
            function postMotionAllowed() {
                return !(document.documentElement.getAttribute('data-xtj-motion') === 'off' ||
                    (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches));
            }
            function setActionButtonText(btn, text) {
                if (!btn) return;
                if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') {
                    window.XTJHaptics.setButtonText(btn, text);
                    return;
                }
                while (btn.firstChild) btn.removeChild(btn.firstChild);
                btn.appendChild(document.createTextNode(String(text)));
            }
            function collectCommentIds(root) {
                var ids = new Set();
                if (root) Array.prototype.forEach.call(root.querySelectorAll('.comment-item[data-comment-id]'), function(n) {
                    ids.add(String(n.getAttribute('data-comment-id')));
                });
                return ids;
            }
            function animateCommentEntrance(root, oldIds) {
                if (!root || !oldIds || !postMotionAllowed()) return;
                Array.prototype.forEach.call(root.querySelectorAll('.comment-item[data-comment-id]'), function(node) {
                    if (oldIds.has(String(node.getAttribute('data-comment-id'))) || typeof node.animate !== 'function') return;
                    var anim = node.animate([{ opacity: 0, transform: 'translate3d(0,6px,0)' }, { opacity: 1, transform: 'none' }],
                        { duration: 220, easing: 'cubic-bezier(.2,.7,.2,1)' });
                    anim.finished.then(function() { anim.cancel(); }, function() {});
                });
            }
            // 先把变化前的位置读齐，调用方改完 DOM 再执行返回的 finish() 做 FLIP。
            function captureFeedFlip() {
                var feed = document.getElementById('feed');
                if (!feed || !postMotionAllowed()) return null;
                var items = Array.prototype.filter.call(feed.children, function(n) {
                    return n.classList && n.classList.contains('post-feed-item');
                }).map(function(el) {
                    if (el.__xtjFlipAnim) { try { el.__xtjFlipAnim.cancel(); } catch (_) {} el.__xtjFlipAnim = null; }
                    return { el: el, rect: el.getBoundingClientRect() };
                });
                if (!items.length) return null;
                return function(exclude) {
                    items.forEach(function(item) {
                        if (!item.el.isConnected || item.el === exclude || typeof item.el.animate !== 'function') return;
                        var now = item.el.getBoundingClientRect();
                        var dx = item.rect.left - now.left, dy = item.rect.top - now.top;
                        if (Math.abs(dx) < .5 && Math.abs(dy) < .5) return;
                        var anim = item.el.animate([
                            { transform: 'translate3d(' + dx.toFixed(2) + 'px,' + dy.toFixed(2) + 'px,0)' },
                            { transform: 'translate3d(0,0,0)' }
                        ], { duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)' });
                        item.el.__xtjFlipAnim = anim;
                        anim.finished.then(function() {
                            if (item.el.__xtjFlipAnim === anim) item.el.__xtjFlipAnim = null;
                            anim.cancel();
                        }, function() { if (item.el.__xtjFlipAnim === anim) item.el.__xtjFlipAnim = null; });
                    });
                };
            }
            function patchFeedCardPinState(post) {
                var card = findBySafePostSelector(post.id);
                if (!card) return;
                var fresh = buildPostBadges(normalizePostForRender(post));
                var badges = card.querySelector('.post-badge-stack');
                if (badges && badges.innerHTML !== fresh) badges.innerHTML = fresh;
                Array.prototype.forEach.call(card.querySelectorAll('.action-btn.pin'), function(btn) {
                    btn.setAttribute('data-pinned', post.is_pinned ? 'true' : 'false');
                    setActionButtonText(btn, post.is_pinned ? '取消置顶' : '置顶');
                });
            }
            // 就地重排已有卡片（不销毁节点、不清空 innerHTML），失败时调用方回退整段渲染。
            function reorderFeedCardsToState(affectedIds) {
                var feed = document.getElementById('feed');
                if (!feed) return false;
                var cards = Array.prototype.filter.call(feed.children, function(n) {
                    return n.classList && n.classList.contains('post-feed-item');
                });
                if (!cards.length) return false;
                var byId = Object.create(null);
                cards.forEach(function(c) { byId[String(c.getAttribute('data-post-id') || '')] = c; });
                var visible = getFilteredPosts(feedAllPosts || [], feedAllComments || []);
                var desired = [];
                for (var i = 0; i < visible.length; i++) {
                    var card = byId[String(visible[i].id)];
                    if (!card) return false;
                    desired.push({ card: card, post: visible[i] });
                }
                if (desired.length !== cards.length) return false;
                var anchor = cards[cards.length - 1].nextSibling;
                desired.slice().reverse().forEach(function(entry) { feed.insertBefore(entry.card, anchor); });
                var changed = (affectedIds && affectedIds.length) ? affectedIds : visible.map(function(p) { return p.id; });
                changed.forEach(function(id) {
                    var post = (feedAllPosts || []).find(function(p) { return p && String(p.id) === String(id); });
                    if (post) patchFeedCardPinState(post);
                });
                return true;
            }
            function patchSinglePostCard(postId) {
                try {
                    var feed = document.getElementById('feed');
                    if (!feed || postId == null) return false;
                    var post = (feedAllPosts || []).find(function(p) {
                        return String(p && p.id) === String(postId);
                    });
                    if (!post) return false;
                    var _cardSel = safePostSelector(postId);
                    var card = _cardSel ? feed.querySelector(_cardSel) : null;
                    if (!card) return false;
                    var filtered = getFilteredPosts([post], feedAllComments);
                    if (!filtered || !filtered.length) {
                        // 被当前筛选排除 → 直接移除卡片，无需重绘
                        if (card.parentNode) card.parentNode.removeChild(card);
                        window._xtjFeedDomTrimmed = Math.max(0, (Number(window._xtjFeedDomTrimmed) || 0));
                        return true;
                    }
                    var scopedComments = getRenderableComments(feedAllComments, filtered);
                    var maps = buildPostMaps(scopedComments, feedAllLikes || []);
                    var html = renderPostCardSafely(filtered[0], maps.commentMap, maps.likeMap, maps.likeUserMap);
                    if (!html) return false;
                    var tmp = document.createElement('div');
                    tmp.innerHTML = html;
                    var newNode = tmp.firstElementChild;
                    if (!newNode) return false;
                    var oldBadges = card.querySelector('.post-badge-stack');
                    var newBadges = newNode.querySelector('.post-badge-stack');
                    if (oldBadges && newBadges && oldBadges.innerHTML !== newBadges.innerHTML) oldBadges.innerHTML = newBadges.innerHTML;
                    var oldStats = card.querySelector('.post-stats-text');
                    var newStats = newNode.querySelector('.post-stats-text');
                    if (oldStats && newStats) oldStats.innerHTML = newStats.innerHTML;
                    var oldComments = card.querySelector('.comments');
                    var newComments = newNode.querySelector('.comments');
                    if (oldComments && newComments) {
                        var keptReply = detachReplyBox(oldComments);
                        var oldCommentIds = collectCommentIds(oldComments);
                        oldComments.replaceWith(newComments);
                        reattachReplyBox(newComments, keptReply);
                        animateCommentEntrance(newComments, oldCommentIds);
                    } else if (oldComments) {
                        oldComments.remove();
                    } else if (newComments) {
                        var actions = card.querySelector('.actions');
                        if (actions && actions.parentNode) actions.parentNode.insertBefore(newComments, actions.nextSibling);
                        else card.appendChild(newComments);
                    }
                    try { if (typeof updateFeedStats === 'function') updateFeedStats(); } catch (_) {}
                    ensureAvatarsInFeed((scopedComments.filter(function(row) { return String(row.post_id) === String(postId); })).map(function(row) { return row.user_name; }), card);
                    return true;
                } catch (ePatch) {
                    console.warn('[feed] patchSinglePostCard failed, fallback to full render', ePatch);
                    return false;
                }
            }
            window.__xtjPatchSinglePostCard = patchSinglePostCard;

            // 评论变更后的统一入口：优先局部更新，失败则回退全量刷新。
            //   ★ 节流：Realtime 在批量导入/连续灌评论时会密集触发，逐条全量重建会把
            //   主线程打满。这里按 postId 合并 120ms 内的多次变更，只重绘一次；
            //   超出节流窗口的稳定变更仍会立即生效（首条不延迟）。
            var _pendingCardPatchTimers = {};
            function schedulePostCardPatch(postId) {
                var key = String(postId == null ? '' : postId);
                if (!key) return;
                var pending = _pendingCardPatchTimers[key];
                if (pending) { pending.dirty = true; return; }
                var owner = currentUser;
                var epoch = typeof _authStateEpoch === 'number' ? _authStateEpoch : 0;
                var run = function() {
                    if (owner !== currentUser || epoch !== (typeof _authStateEpoch === 'number' ? _authStateEpoch : 0)) return;
                    if (window.__xtjMergePostDetailComments) window.__xtjMergePostDetailComments(postId, feedAllComments || []);
                    var feed = document.getElementById('feed');
                    // Off-screen posts do not require a rebuild of every visible card.
                    if (!feed || !feed.querySelector(safePostSelector(postId))) return;
                    var ok = patchSinglePostCard(postId);
                    if (!ok && typeof renderFeedFromMemoryState === 'function') {
                        renderFeedFromMemoryState().catch(function() {});
                    }
                };
                pending = { dirty: false, timer: null };
                _pendingCardPatchTimers[key] = pending;
                run();
                pending.timer = setTimeout(function() {
                    if (_pendingCardPatchTimers[key] !== pending) return;
                    delete _pendingCardPatchTimers[key];
                    if (pending.dirty) run();
                }, 120);
            }
            window.__xtjSchedulePostCardPatch = schedulePostCardPatch;

            // 头像请求是异步的：卡片先以首字母占位，头像到达后原地换成图片。
            // 首次渲染、发布新帖、局部刷新评论都要走这一步，否则新卡片上的头像会一直是首字母。
            function applyLoadedAvatarsToFeed(root) {
                var scope = root || document.getElementById('feed');
                if (!scope) return;
                scope.querySelectorAll('.avatar.clickable').forEach(function(avatarEl) {
                    if (avatarEl.querySelector('img')) return;
                    var username = avatarEl.getAttribute('data-user-name') ||
                        avatarEl.parentElement && avatarEl.parentElement.getAttribute('data-user-name') ||
                        avatarEl.closest && avatarEl.closest('[data-user-name]') && avatarEl.closest('[data-user-name]').getAttribute('data-user-name');
                    if (!username) {
                        // 兼容旧版 onclick 解析
                        var onclick = avatarEl.getAttribute('onclick') || '';
                        username = onclick.replace(/^.*openUserProfile\('([^']*)'.*$/, '$1');
                        if (!username || username === onclick) username = '';
                    }
                    if (!username) return;
                    var avatarUrl = getAvatarUrl(username);
                    if (avatarUrl) avatarEl.innerHTML = renderAvatarContent(username, avatarUrl, avatarEl.classList.contains('comment-avatar'));
                });
            }
            function ensureAvatarsInFeed(users, root) {
                var names = (users || []).filter(Boolean);
                if (!names.length) return;
                loadAvatarsForUsers(names).then(function() { applyLoadedAvatarsToFeed(root); }).catch(function() {});
            }

            window.__xtjEnsureAvatars = ensureAvatarsInFeed;
            function hydrateCachedAvatarsForUsers(usernames) {
                var users = Array.from(new Set((usernames || []).map(function(value) {
                    return String(value || '').trim();
                }).filter(Boolean)));
                if (!users.length) return;
                try {
                    var cachedAvatars = readAvatarCacheFromStorage();
                    users.forEach(function(userName) {
                        if (!avatarCache[userName] && cachedAvatars[userName]) avatarCache[userName] = cachedAvatars[userName];
                    });
                } catch (e) {}
            }

            function updatePostFilterStateFromDom() {
                var keywordEl = document.getElementById("postSearchInput");
                var userEl = document.getElementById("postUserFilter");
                var startEl = document.getElementById("postStartDate");
                var endEl = document.getElementById("postEndDate");
                var visibilityEl = document.getElementById("postVisibilityFilter");
                var mineEl = document.getElementById("postOnlyMine");
                var invalidRange = !!(startEl && endEl && startEl.value && endEl.value && startEl.value > endEl.value);
                var dateError = document.getElementById('postDateError');
                if (dateError) dateError.hidden = !invalidRange;
                [startEl,endEl].forEach(function(field) { if (field) { field.setCustomValidity(invalidRange ? '开始日期不能晚于结束日期' : ''); field.setAttribute('aria-invalid',String(invalidRange)); } });
                if (invalidRange) { var summary=document.getElementById('postFilterSummary');if(summary)summary.textContent='请调整日期范围';return false; }
                postSearchState = {
                    keyword: keywordEl ? keywordEl.value.trim() : "",
                    user: userEl ? userEl.value.trim() : "",
                    startDate: startEl ? startEl.value : "",
                    endDate: endEl ? endEl.value : "",
                    visibility: visibilityEl ? visibilityEl.value : "all",
                    onlyMine: !!(mineEl && mineEl.checked)
                };
                return true;
            }

            window.applyPostFilters = function() {
                var previousKeyword = getPostSearchState().keyword;
                if (updatePostFilterStateFromDom() === false) return;
                feedPage = 1;
                feedLoadMoreFailed = false;
                var errEl = document.getElementById('feedLoadMoreError');
                if (errEl && errEl.parentNode) errEl.parentNode.removeChild(errEl);
                var feed = document.getElementById("feed");
                if (feed) {
                    feed.innerHTML = (window.xtjFeedLoadingHtml && window.xtjFeedLoadingHtml('正在加载帖子')) || getXtjLoadingHtml('内容加载中..', '', 'feed');
                }
                if (previousKeyword || getPostSearchState().keyword) {
                    feedAllPosts=[];feedAllComments=[];feedAllLikes=[];feedLoadedPages=[];feedNextOffset=0;feedNextCursor=null;feedEndReached=false;
                    _resetCommentExpandState();
                    markFeedStateChanged();clearFeedCache();return loadFeed(true);
                }
                renderFeed({ posts: feedAllPosts, comments: feedAllComments, likes: feedAllLikes });
            };

            window.clearPostFilters = function() {
                var hadKeyword=!!getPostSearchState().keyword;
                var ids = ["postSearchInput", "postUserFilter", "postStartDate", "postEndDate"];
                ids.forEach(function(id) {
                    var el = document.getElementById(id);
                    if (el) el.value = "";
                });
                var visibilityEl = document.getElementById("postVisibilityFilter");
                var mineEl = document.getElementById("postOnlyMine");
                if (visibilityEl) visibilityEl.value = "all";
                if (mineEl) mineEl.checked = false;
                ['postStartDate','postEndDate'].forEach(function(id) { var field=document.getElementById(id);if(field){field.setCustomValidity('');field.setAttribute('aria-invalid','false');} });
                var dateError=document.getElementById('postDateError');if(dateError)dateError.hidden=true;
                postSearchState = {
                    keyword: "",
                    user: "",
                    startDate: "",
                    endDate: "",
                    visibility: "all",
                    onlyMine: false
                };
                feedPage = 1;
                feedLoadMoreFailed = false;
                try {
                    var clearErr = document.getElementById('feedLoadMoreError');
                    if (clearErr && clearErr.parentNode) clearErr.parentNode.removeChild(clearErr);
                } catch (_eClr) {}
                syncPostFilterUi();
                closePostFilterPanel(true);
                renderPostFilterUsers();
                if (hadKeyword) {
                    feedAllPosts = []; feedAllComments = []; feedAllLikes = []; feedLoadedPages = [];
                    feedNextOffset = 0; feedNextCursor = null; feedEndReached = false;
                    _resetCommentExpandState();
                    markFeedStateChanged(); clearFeedCache();
                    return loadFeed(true);
                }
                renderFeed({ posts: feedAllPosts, comments: feedAllComments, likes: feedAllLikes });
            };

            function bindPostFilterEvents() {
                if (window._postFilterEventsBound) return;
                window._postFilterEventsBound = true;
                var seg = document.getElementById('postVisibilitySeg');
                if (seg) seg.addEventListener('click', function(event) {
                    var button = event.target && event.target.closest ? event.target.closest('button[data-visibility]') : null;
                    var select = document.getElementById('postVisibilityFilter');
                    if (!button || !select || select.value === button.getAttribute('data-visibility')) return;
                    select.value = button.getAttribute('data-visibility');
                    syncPostFilterUi();
                    if (window.XTJHaptics) window.XTJHaptics.play('selection');
                    select.dispatchEvent(new Event('change', { bubbles: true }));
                });
                ["postSearchInput", "postUserFilter", "postStartDate", "postEndDate", "postVisibilityFilter", "postOnlyMine"].forEach(function(id) {
                    var el = document.getElementById(id);
                    if (!el) return;
                    var eventName = el.type === "checkbox" || el.tagName === "SELECT" || el.type === "date" ? "change" : "input";
                    if (eventName === "input") {
                        // ★ 修复：搜索输入防抖 300ms，避免每次击键全量重建 feed DOM
                        var debounceTimer = null;
                        el.addEventListener(eventName, function() {
                            if (debounceTimer) clearTimeout(debounceTimer);
                            debounceTimer = setTimeout(function() {
                                debounceTimer = null;
                                window.applyPostFilters();
                            }, 300);
                        });
                    } else {
                        el.addEventListener(eventName, function() {
                            if (id === "postOnlyMine" && window.XTJHaptics) window.XTJHaptics.play('selection');
                            window.applyPostFilters();
                        });
                    }
                });
            }

            // ===== 搜索与筛选：从搜索按钮展开的小面板（不再把整页往下顶），共用 xtjMorph 的展开/收回 =====
            function syncPostFilterUi() {
                var select = document.getElementById('postVisibilityFilter'), seg = document.getElementById('postVisibilitySeg');
                if (!select || !seg) return;
                Array.prototype.forEach.call(seg.querySelectorAll('button[data-visibility]'), function(button) {
                    var on = button.getAttribute('data-visibility') === (select.value || 'all');
                    button.classList.toggle('on', on); button.setAttribute('aria-pressed', on ? 'true' : 'false');
                });
            }
            window.__xtjSyncPostFilterUi = syncPostFilterUi;
            function placePostFilterPanel() {
                var panel = document.getElementById('postFilterPanel'), btn = document.getElementById('filterToggleBtn');
                if (!panel || !btn || panel.style.display === 'none') return;
                var r = btn.getBoundingClientRect(), vw = window.innerWidth, vh = window.visualViewport ? window.visualViewport.height : window.innerHeight;
                var margin = 12, wide = vw >= 700, width = wide ? Math.min(420, vw - margin * 2) : vw - margin * 2;
                var left = wide ? Math.max(margin, Math.min(vw - width - margin, r.right - width)) : margin;
                var top = Math.round(r.bottom + 10);
                // Keep clear of the bottom navigation strip (a fixed reserve; this panel never reads or touches that strip).
                var limit = vh - 104;
                panel.style.left = Math.round(left) + 'px'; panel.style.top = top + 'px'; panel.style.width = Math.round(width) + 'px';
                panel.style.maxHeight = Math.max(220, Math.round(limit - top)) + 'px';
            }
            var postFilterOutside = null, postFilterScroll = null, postFilterScrollFrame = 0;
            function closePostFilterPanel(immediate) {
                var panel = document.getElementById("postFilterPanel"), btn = document.getElementById("filterToggleBtn");
                if (postFilterOutside) { document.removeEventListener('pointerdown', postFilterOutside, true); document.removeEventListener('keydown', postFilterOutside, true); postFilterOutside = null; }
                if (postFilterScroll) {
                    window.removeEventListener('scroll', postFilterScroll, true);
                    if (window.visualViewport) window.visualViewport.removeEventListener('scroll', postFilterScroll);
                    postFilterScroll = null;
                }
                window.removeEventListener('resize', placePostFilterPanel);
                postFilterScrollFrame = 0;
                if (btn) { btn.classList.remove("active"); btn.setAttribute("aria-expanded", "false"); }
                if (!panel || panel.style.display === 'none') return;
                var morph = window.xtjMorph, from = !immediate && morph && morph.motionOk() && btn ? morph.rectOfElement(btn) : null;
                if (from && morph.close(panel, { rect: from, hide: function() { panel.style.display = 'none'; panel.removeAttribute('data-closing'); } })) { panel.setAttribute('data-closing', '1'); return; }
                if (morph) morph.abort(panel);
                panel.removeAttribute('data-closing');
                panel.style.display = 'none';
            }
            window.closePostFilterPanel = closePostFilterPanel;
            window.toggleFilterPanel = function(event) {
                var panel = document.getElementById("postFilterPanel");
                var btn = document.getElementById("filterToggleBtn");
                if (!panel) return;
                // 正在收起的面板再点一下就重新展开（连点不会卡住）。
                var isHidden = panel.hasAttribute('data-closing') || panel.style.display === "none" || window.getComputedStyle(panel).display === "none";
                if (!isHidden) { closePostFilterPanel(false); return; }
                var morph = window.xtjMorph;
                if (morph) morph.abort(panel);
                panel.removeAttribute('data-closing');
                panel.style.display = "flex";
                if (btn) { btn.classList.add("active"); btn.setAttribute("aria-expanded", "true"); }
                placePostFilterPanel();
                syncPostFilterUi();
                // ★ 2026-09-26（审计 P2-3）：原实现每次展开都 forceRefresh=true，
                //   用户反复开合筛选面板就会反复打后端拉全量用户列表。这里改为
                //   仅在缓存超过 TTL（3 分钟）或从未加载时才强制刷新。
                var from = morph && morph.motionOk() && btn ? morph.rectOfElement(btn) : null;
                if (from) morph.open(panel, { rect: from });
                // 展开动画期间面板高度会随用户列表变化，中段变高很难看；用 xtjMorph.defer
                // 把拉用户/渲染列表推到落地帧之后。rAF 两级等待 morph 把 playing 计数立起来。
                var loadUsers = function() {
                    if (!panel.isConnected || panel.style.display === 'none') return;
                    var _pfAge = Date.now() - (window.__xtjPostFilterUsersLoadedAt || 0);
                    var _pfNeedForce = !window.__xtjPostFilterUsersLoadedAt || _pfAge > 3 * 60 * 1000;
                    loadPostFilterUsers(_pfNeedForce);
                    renderPostFilterUsers();
                    placePostFilterPanel();
                };
                var deferUsers = function() {
                    if (morph && morph.defer(loadUsers)) return;
                    (window.requestAnimationFrame || setTimeout)(function() {
                        if (morph && morph.defer(loadUsers)) return;
                        loadUsers();
                    }, 16);
                };
                (window.requestAnimationFrame || setTimeout)(deferUsers, 16);
                // 点面板外面或按 Esc 收起；窗口尺寸变了重新对位。
                postFilterOutside = function(e) {
                    if (e.type === 'keydown') { if (e.key === 'Escape') { closePostFilterPanel(false); if (btn) btn.focus({ preventScroll: true }); } return; }
                    if (panel.contains(e.target) || (btn && btn.contains(e.target))) return;
                    closePostFilterPanel(false);
                };
                document.addEventListener('pointerdown', postFilterOutside, true);
                document.addEventListener('keydown', postFilterOutside, true);
                window.addEventListener('resize', placePostFilterPanel);
                postFilterScroll = function() {
                    if (postFilterScrollFrame) return;
                    postFilterScrollFrame = (window.requestAnimationFrame || setTimeout)(function() {
                        postFilterScrollFrame = 0;
                        if (!btn || !btn.isConnected || panel.style.display === 'none') return;
                        var br = btn.getBoundingClientRect(), vpH = (window.visualViewport && window.visualViewport.height) || window.innerHeight;
                        if (br.bottom < 0 || br.top > vpH || br.right < 0 || br.left > window.innerWidth) {
                            closePostFilterPanel(false);
                            return;
                        }
                        placePostFilterPanel();
                    }, 16);
                };
                window.addEventListener('scroll', postFilterScroll, { passive: true, capture: true });
                if (window.visualViewport) window.visualViewport.addEventListener('scroll', postFilterScroll, { passive: true });
                if (event && event.detail === 0) {
                    var search = document.getElementById('postSearchInput');
                    if (search) search.focus({ preventScroll: true });
                }
            };

            var feedCacheWriteTimer = null;
            function shouldPersistMediaUrl(url) {
                url = String(url || '');
                if (!url) return false;
                if (/^(data:|blob:)/i.test(url)) return false;
                if (url.length > 900) return false;
                return true;
            }

            function toLightweightFeedPost(post) {
                if (!post || typeof post !== 'object') return post;
                var snapshot = Object.assign({}, post);
                if (!shouldPersistMediaUrl(snapshot.media_url)) snapshot.media_url = '';
                return snapshot;
            }

            function getFeedResumeCursor(posts) {
                var last = null;
                (posts || []).forEach(function(post) {
                    if (!post || !post.created_at || !post.id || !Number.isFinite(Date.parse(post.created_at))) return;
                    if (!last || Date.parse(post.created_at) < Date.parse(last.created_at) ||
                        (Date.parse(post.created_at) === Date.parse(last.created_at) && String(post.id) < String(last.id))) last = post;
                });
                return last ? { created_at: last.created_at, id: String(last.id) } : null;
            }

            function persistFeedCacheSnapshotNow() {
                if(getPostSearchState().keyword)return;
                try {
                    var firstPage = (feedLoadedPages || []).find(function(page) { return page && page.offset === 0; });
                    var firstPageIds = new Set((firstPage && Array.isArray(firstPage.postIds) ? firstPage.postIds : (feedAllPosts || []).slice(0, FEED_PAGE_SIZE).map(function(post) {
                        return String(post && post.id || '');
                    })).filter(Boolean));
                    var cachePosts = (feedAllPosts || []).filter(function(post) {
                        return post &&
                            firstPageIds.has(String(post.id || '')) &&
                            !isSystemPost(post);
                    }).map(toLightweightFeedPost);
                    var cacheComments = (feedAllComments || []).filter(function(comment) {
                        return comment && firstPageIds.has(String(comment.post_id || ''));
                    });
                    var cacheLikes = (feedAllLikes || []).filter(function(like) {
                        return like && firstPageIds.has(String(like.post_id || ''));
                    });
                    var cacheOwner = String(window.currentUser || '');
                    var nowTs = Date.now();
                    localStorage.setItem(CACHE_KEY, JSON.stringify({
                        version: 8,
                        // FIX POSTB-05: 快照带上归属账号，失败回退时才能拒绝上一账号的私密帖。
                        owner: cacheOwner,
                        data: {
                            posts: cachePosts,
                            comments: cacheComments,
                            likes: cacheLikes,
                            pages: cachePosts.length ? [{
                                offset: 0,
                                postIds: cachePosts.map(function(post) { return String(post.id); })
                            }] : [],
                            nextOffset: firstPage && firstPage.nextOffset > 0 ? firstPage.nextOffset : cachePosts.length,
                            nextCursor: firstPage && firstPage.nextCursor ? firstPage.nextCursor : getFeedResumeCursor(cachePosts),
                            cursorScope: 'first-page',
                            // FIX FEED-END-01: 只有"整页"的快照才可信地携带终态。发帖后内存里
                            // 可能只剩 1–2 条，此时若把 endReached=true 写进缓存，下次加载就会
                            // 直接显示"没有更多帖子"并跳过所有翻页（缓存会把旧标志再喂回来）。
                            endReached: !!feedEndReached && cachePosts.length === (feedAllPosts || []).length && cachePosts.length >= FEED_PAGE_SIZE,
                            pageSize: FEED_PAGE_SIZE
                        },
                        timestamp: nowTs
                    }));
                    // 同步写一份同账号首屏快照到 xtj_feed_cache_v1，供 early-feed.js 下次冷启动秒绘。
                    try {
                        if (cachePosts.length) {
                            var v1Raw = JSON.stringify({
                                t: nowTs,
                                user: cacheOwner,
                                data: {
                                    ok: true,
                                    viewer_id: cacheOwner,
                                    posts: cachePosts,
                                    comments: cacheComments,
                                    likes: cacheLikes,
                                    total_post_count: typeof window._xtjTotalPostCount === 'number' ? window._xtjTotalPostCount : undefined
                                }
                            });
                            if (v1Raw.length <= 700000) localStorage.setItem('xtj_feed_cache_v1', v1Raw);
                        }
                    } catch (_) {}
                } catch (e) {
                    console.warn('[feed-cache] failed to persist feed cache', e);
                }
            }

            function flushPendingFeedCacheWrite() {
                if (!feedCacheWriteTimer) return;
                clearTimeout(feedCacheWriteTimer);
                feedCacheWriteTimer = null;
                persistFeedCacheSnapshotNow();
            }
            if (!window.__xtjFeedCacheFlushBound && typeof window.addEventListener === 'function') {
                window.__xtjFeedCacheFlushBound = true;
                window.addEventListener('pagehide', flushPendingFeedCacheWrite);
                document.addEventListener('visibilitychange', function() {
                    if (document.visibilityState === 'hidden') flushPendingFeedCacheWrite();
                });
            }

            function writeFeedCacheSnapshot() {
                try {
                    if (feedCacheWriteTimer) clearTimeout(feedCacheWriteTimer);
                    feedCacheWriteTimer = setTimeout(function() {
                        feedCacheWriteTimer = null;
                        persistFeedCacheSnapshotNow();
                    }, 900);
                } catch (e) {
                    console.warn('[feed-cache] failed to schedule feed cache write', e);
                }
            }

            function getFeedRecordKey(record, fallbackParts) {
                if (!record) return "";
                if (record.id !== undefined && record.id !== null && record.id !== "") return String(record.id);
                return (fallbackParts || []).map(function(part) {
                    return String(part == null ? "" : part);
                }).join("|");
            }

            function mergeFeedRecords(existing, incoming, keyResolver, shouldSortPosts) {
                var map = new Map();
                (existing || []).forEach(function(item) {
                    if (!item) return;
                    map.set(keyResolver(item), item);
                });
                (incoming || []).forEach(function(item) {
                    if (!item) return;
                    map.set(keyResolver(item), item);
                });
                var merged = Array.from(map.values());
                return shouldSortPosts ? sortPosts(merged) : merged;
            }

            function normalizeFeedSnapshotCache(parsed) {
                if (!parsed || !parsed.data) return null;
                var data = parsed.data || {};
                var posts = normalizePosts(data.posts || []).filter(function(post) {
                    return !(typeof isSystemPost === 'function' && isSystemPost(post));
                });
                var pages = Array.isArray(data.pages) ? data.pages.filter(function(page) {
                    return page && typeof page.offset === "number";
                }) : [];
                if (!pages.length && posts.length) {
                    pages = [{
                        offset: 0,
                        postIds: posts.slice(0, FEED_PAGE_SIZE).map(function(post) { return String(post.id); })
                    }];
                }
                return {
                    version: parsed.version || 8, // v8 snapshots retain complete media lists
                    timestamp: parsed.timestamp || 0,
                    data: {
                        posts: posts,
                        comments: Array.isArray(data.comments) ? data.comments : [],
                        likes: Array.isArray(data.likes) ? data.likes : [],
                        pages: pages,
                        nextOffset: typeof data.nextOffset === "number" ? data.nextOffset : posts.length,
                        // Older v7 caches stored a later page's cursor alongside only the first page.
                        nextCursor: data.cursorScope !== 'first-page' ? getFeedResumeCursor(posts) : data.nextCursor && typeof data.nextCursor.created_at === 'string' && data.nextCursor.id
                            ? { created_at: data.nextCursor.created_at, id: String(data.nextCursor.id) }
                            : null,
                        // FIX FEED-END-01: 不足一页的旧快照不能证明"到底"。此前直接沿用
                        // 缓存里的 endReached=true，会让一份只有 1–2 条帖子的受损快照
                        // 永久把信息流钉在"没有更多帖子"。小快照一律先当作"未到底"，
                        // 由下一次真实请求给出结论。
                        endReached: posts.length >= FEED_PAGE_SIZE
                            ? (typeof data.endReached === "boolean" ? data.endReached : posts.length < FEED_PAGE_SIZE)
                            : false,
                        pageSize: data.pageSize || FEED_PAGE_SIZE
                    }
                };
            }

            function hydrateFeedStateFromSnapshot(snapshot) {
                var normalized = normalizeFeedSnapshotCache(snapshot);
                if (!normalized) return false;
                feedAllPosts = normalized.data.posts || [];
                feedAllComments = normalized.data.comments || [];
                feedAllLikes = normalized.data.likes || [];
                feedLoadedPages = normalized.data.pages || [];
                feedNextOffset = typeof normalized.data.nextOffset === "number" ? normalized.data.nextOffset : feedAllPosts.length;
                feedNextCursor = normalized.data.nextCursor || null;
                feedEndReached = !!normalized.data.endReached;
                return true;
            }

            // 统一：应用所有需要从普通帖子流中排除的系统标记
            // 集中维护，避免漏掉 __pro_gift__ / __pro_gift_claim__ / __vip_plan__ 等
            function applyVisiblePostQueryFilters(query) {
                if (!query || typeof query.neq !== 'function') return query;
                query = query
                    .neq("media_type", AUTH_MARKER)
                    .neq("media_type", ADMIN_AUTH_MARKER)
                    .neq("media_type", ADMIN_META_MARKER)
                    .neq("media_type", DM_MARKER)
                    .neq("media_type", REPORT_MARKER)
                    .neq("media_type", "__avatar__")
                    .neq("media_type", "__user_info__")
                    .neq("media_type", "__photo_wall__")
                    .neq("media_type", "__visit__")
                    .neq("media_type", "__attack__")
                    .neq("media_type", "__user_visit__")
                    .neq("media_type", "__post_view__")
                    .neq("media_type", "__ann__")
                    .neq("media_type", "__ann_read__")
                    .neq("media_type", "__vip__")
                    .neq("media_type", "__vip_order__")
                    .neq("media_type", "__vip_plan__")
                    .neq("media_type", "__user_style__")
                    .neq("media_type", "__pro_gift__")
                    .neq("media_type", "__pro_gift_claim__")
                    .neq("media_type", "__login_event__")
                    .neq("media_type", "__user_behavior__")
                    .neq("media_type", "__security_alert__")
                    .neq("media_type", "__admin_audit__")
                    .neq("media_type", "__client_error__")
                    .neq("media_type", "__email_sent__")
                    .neq("media_type", "__email_recipient_history__")
                    .neq("media_type", "__ai_agent_profile__")
                    .neq("media_type", "__ai_agent_msg__")
                    .neq("media_type", "__ai_agent_memory__")
                    .neq("media_type", "__ai_agent_config__")
                    .neq("media_type", "**ai_agent_memory_box**")
                    .neq("media_type", "**ai_agent_conv_summary**")
                    .neq("media_type", "**ai_agent_memory_log**")
                    .neq("media_type", "__refresh_token__")
                    .neq("media_type", "__revoked_token__")
                    .neq("media_type", "__ai_english_learning__")  // 退役模块，保留过滤防止旧数据泄漏
                    .neq("media_type", "__location_task__")
                    .neq("media_type", "__auth_deleted__")
                    .neq("media_type", "__custom_ai_models__")
                    .neq("media_type", "__dm_deleted__")
                    .neq("media_type", "__group_avatar__")
                    .neq("is_deleted", true);
                // 回退查询显式加可见性 fortify：公开帖 + 本人私密帖（不单依赖 RLS）
                try {
                    var me = String(window.currentUser || '').trim();
                    if (typeof query.or === 'function') {
                        if (me) {
                            var safeMe = me.replace(/[,.()]/g, '');
                            query = query.or('visibility.is.null,visibility.eq.public,and(visibility.eq.private,user_name.eq.' + safeMe + ')');
                        } else {
                            query = query.or('visibility.is.null,visibility.eq.public');
                        }
                    }
                } catch (_visErr) {}
                return query;
            }
            window.applyVisiblePostQueryFilters = applyVisiblePostQueryFilters;

            // 客户端过滤：单一帖子是否对当前用户可见
            function isSystemPost(post) {
                if (!post || post.is_deleted === true) return true;
                var mt = post.media_type;
                if (!mt) return false;
                var SYSTEM_MARKERS = [
                    AUTH_MARKER, ADMIN_AUTH_MARKER, ADMIN_META_MARKER, DM_MARKER, REPORT_MARKER,
                    "__avatar__", "__user_info__", "__photo_wall__", "__visit__",
                    "__attack__", "__user_visit__", "__post_view__", "__ann__", "__ann_read__",
                    "__vip__", "__vip_order__", "__vip_plan__", "__user_style__",
                    "__pro_gift__", "__pro_gift_claim__",
                    "__login_event__", "__user_behavior__", "__security_alert__", "__admin_audit__", "__client_error__",
                    "__email_sent__", "__email_recipient_history__",
                    "__refresh_token__", "__revoked_token__",
                    "__auth_deleted__", "__custom_ai_models__", "__dm_deleted__",
                    "__ai_agent_profile__", "__ai_agent_msg__", "__ai_agent_memory__", "__ai_agent_config__",
                    "**ai_agent_memory_box**", "**ai_agent_conv_summary**", "**ai_agent_memory_log**",
                    "__location_task__",
                    "__group_avatar__",
                    "__ai_english_learning__"  // 退役模块，保留过滤防止旧数据泄漏
                ];
                return SYSTEM_MARKERS.indexOf(mt) >= 0;
            }
            window.isSystemPost = isSystemPost;

            // ★ E-H1 修复：回退查询的显式字段白名单，与 /api/feed 的
            //   selectFields 对齐但去掉 actor_key（前端不需要，也不应
            //   把内部键拉到浏览器）。此前这里用 select("*") 整行拉取。
            var FEED_FALLBACK_SELECT = 'id, user_name, media_type, media_url, content, created_at, updated_at, visibility, is_deleted, views, is_pinned, pinned_at, location_name, location_province, location_city, location_district, location_level, ip_province, ip_city, ip_region_text, ip_region_status, ip_lookup_started_at';
            function getFeedBasePostQuery() {
                if (!sb) {
                    return {
                        range: function() { return Promise.resolve({ data: [], error: null }); }
                    };
                }
                return applyVisiblePostQueryFilters(
                    sb.from("posts").select(FEED_FALLBACK_SELECT)
                ).order("created_at", { ascending: false }).order("id", { ascending: false });
            }

            async function readDirectFeedEngagement(posts) {
                var comments = [], likes = [], enriched = [], next = 0;
                async function worker() {
                    while (next < posts.length) {
                        var post = posts[next++];
                        var result = await Promise.all([
                            sb.from('comments').select('id,post_id,user_name,content,parent_comment_id,generated_by_ai,created_at').eq('post_id', post.id).order('created_at').order('id').limit(3),
                            sb.from('comments').select('id', { count: 'exact', head: true }).eq('post_id', post.id),
                            sb.from('likes').select('id', { count: 'exact', head: true }).eq('post_id', post.id),
                            currentUser ? sb.from('likes').select('id,post_id,user_name,created_at').eq('post_id', post.id).eq('user_name', currentUser).limit(1) : Promise.resolve({ data: [] })
                        ]);
                        var failed = result.find(function(row) { return row.error; });
                        if (failed) throw failed.error;
                        comments = comments.concat(result[0].data || []); likes = likes.concat(result[3].data || []);
                        enriched.push(Object.assign({}, post, { comment_count: Number(result[1].count) || 0, like_count: Number(result[2].count) || 0, liked_by_me: !!(result[3].data || []).length }));
                    }
                }
                var task = Promise.all([worker(), worker(), worker()]);
                if (window.xtjWithTimeout) await window.xtjWithTimeout(task, 18000, 'feed-engagement'); else await task;
                return [{ data: comments }, { data: likes }, { data: enriched }];
            }

            async function fetchFeedPageChunk(offset, requestId, deferRelated) {
                var searchState=getPostSearchState(),searchKeyword=String(searchState.keyword||'').trim();
                var relationVersion = feedInteractionMutationVersion;
                var start = Math.max(0, Number(offset) || 0);
                var page = Math.floor(start / FEED_PAGE_SIZE);
                var posts = [];
                var comments = [];
                var likes = [];
                var endReached = false;
                var usedApi = false;
                var blockedFeedError = null;
                // ★ 修复：记录服务端返回的"下一页起始绝对偏移"（已含页宽），
                // 仅 API/early 路径设置；start 保持为本次请求的起始偏移，不再被改写。
                var serverNextOffset = null;
                var serverNextCursor = null;
                var requestCursor = start > 0 ? feedNextCursor : null;
                var FEED_NET_TIMEOUT_MS = 18000;
                var withTimeout = (typeof window.xtjWithTimeout === 'function')
                    ? window.xtjWithTimeout
                    : function(p) { return p; };

                // 优先使用后端 API（支持私密帖子可见性过滤）
                // 公开首屏：裸 fetch + 硬超时，避免登录态 refresh / optionalAuth 路径拖死 skeleton
                try {
                    // 复用 early-feed.js 已发起的首屏请求，避免重复等待
                    var knownUser = '';
                    try {
                        knownUser = String((typeof currentUser === 'string' ? currentUser : '') || (window.safeStorage && window.safeStorage.get('xtj_user')) || '').trim();
                    } catch (eUser) { knownUser = ''; }
                    var hasToken = false;
                    try { hasToken = !!(typeof getUserToken === 'function' && getUserToken()); } catch (eTok) { hasToken = false; }
                    var earlyBootUser = '';
                    try { earlyBootUser = String((window.__xtjEarlyFeed && window.__xtjEarlyFeed.bootUser) || ''); } catch (eEarlyUser) { earlyBootUser = ''; }
                    var sameEarlyViewer = knownUser ? earlyBootUser === knownUser : !earlyBootUser;
                    // 首屏预取只带 cookie、不带 Authorization，服务端把它当访客：只回最新 10 条公开帖并标 guest_limited。
                    // 已知登录用户不能拿这份访客页当自己的信息流（会少了自己的私密帖，末尾还冒出「登录后可查看更早的帖子」），
                    // 必须走带令牌的正式请求。
                    var earlyIsGuestPage = function(data) { return !!(knownUser && data && data.guest_limited); };
                    var mayReuseEarlyFeed = !searchKeyword && sameEarlyViewer;

                    if (page === 0 && mayReuseEarlyFeed && start === 0 && !usedApi && window.__xtjEarlyFeed && window.__xtjEarlyFeed.status === 'ok' && !window.__xtjEarlyFeed.stale && window.__xtjEarlyFeed.data && !earlyIsGuestPage(window.__xtjEarlyFeed.data)) {
                        var early = window.__xtjEarlyFeed.data;
                        posts = normalizePosts(early.posts || []);
                        comments = early.comments || [];
                        likes = early.likes || [];
                        endReached = early.endReached || false;
                        feedGuestLimited = !!early.guest_limited;
                        if (typeof early.total_post_count === 'number') window._xtjTotalPostCount = early.total_post_count;
                        serverNextOffset = early.next_offset != null ? Number(early.next_offset) : null;
                        serverNextCursor = early.next_cursor || null;
                        usedApi = true;
                    } else if (page === 0 && mayReuseEarlyFeed && !knownUser && start === 0 && !usedApi && window.__xtjEarlyFeedPromise && !(window.__xtjEarlyFeed && window.__xtjEarlyFeed.stale)) {
                        try {
                            var early2 = await (typeof window.xtjWithTimeout === 'function'
                                ? window.xtjWithTimeout(window.__xtjEarlyFeedPromise, Math.min(FEED_NET_TIMEOUT_MS, 12000), 'early-feed')
                                : window.__xtjEarlyFeedPromise);
                            if (early2 && early2.ok && !(window.__xtjEarlyFeed && window.__xtjEarlyFeed.stale) && !earlyIsGuestPage(early2)) {
                                posts = normalizePosts(early2.posts || []);
                                comments = early2.comments || [];
                                likes = early2.likes || [];
                                endReached = early2.endReached || false;
                                feedGuestLimited = !!early2.guest_limited;
                                if (typeof early2.total_post_count === 'number') window._xtjTotalPostCount = early2.total_post_count;
                                serverNextOffset = early2.next_offset != null ? Number(early2.next_offset) : null;
                                serverNextCursor = early2.next_cursor || null;
                                usedApi = true;
                            }
                        } catch (earlyErr) {
                            console.warn('[feed] early-feed unavailable:', earlyErr && earlyErr.message);
                        }
                    }
                    var feedPath = '/api/feed?page=' + page + '&limit=' + FEED_PAGE_SIZE;
                    if(searchKeyword){
                        var criteria=new URLSearchParams({q:searchKeyword,author:searchState.user||'',visibility:searchState.visibility||'all',only_mine:String(!!searchState.onlyMine),timezone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'});
                        if(searchState.startDate)criteria.set('from',new Date(searchState.startDate+'T00:00:00').toISOString());
                        if(searchState.endDate){var until=new Date(searchState.endDate+'T00:00:00');until.setDate(until.getDate()+1);criteria.set('to',until.toISOString());}
                        feedPath+='&'+criteria.toString();
                    }
                    if (requestCursor && requestCursor.created_at && requestCursor.id) {
                        feedPath += '&cursor_created_at=' + encodeURIComponent(requestCursor.created_at) +
                            '&cursor_id=' + encodeURIComponent(requestCursor.id) + '&offset=' + start;
                    }
                    var apiResp = null;
                    if (!usedApi) {
                    if (!knownUser && !hasToken) {
                        var feedUrl = (window.API_BASE || (window.XTJ_CONFIG && window.XTJ_CONFIG.API_BASE) || window.location.origin || '').replace(/\/$/, '') + feedPath;
                        var doFetch = (typeof window.xtjFetch === 'function') ? window.xtjFetch : fetch;
                        apiResp = await doFetch(feedUrl, { method: 'GET', credentials: 'include', headers: { 'Accept': 'application/json' } }, FEED_NET_TIMEOUT_MS);
                    } else if (typeof window.xtjOptionalAuthFetch === 'function') {
                        apiResp = await window.xtjOptionalAuthFetch(feedPath, { timeoutMs: FEED_NET_TIMEOUT_MS });
                    } else {
                        var feedUrl2 = (window.API_BASE || window.location.origin || '').replace(/\/$/, '') + feedPath;
                        var doFetch2 = (typeof window.xtjFetch === 'function') ? window.xtjFetch : fetch;
                        apiResp = await doFetch2(feedUrl2, { method: 'GET', credentials: 'include' }, FEED_NET_TIMEOUT_MS);
                    }

                    if (apiResp && apiResp.ok) {
                        var apiData = await apiResp.json();
                        if (apiData && apiData.ok) {
                            posts = normalizePosts(apiData.posts || []);
                            if(searchKeyword)posts=posts.map(function(post){return Object.assign({},post,{__searchKeyword:searchKeyword.toLowerCase()});});
                            comments = apiData.comments || [];
                            likes = apiData.likes || [];
                            endReached = apiData.endReached || false;
                            feedGuestLimited = !!apiData.guest_limited;
                            if (typeof apiData.total_post_count === 'number') window._xtjTotalPostCount = apiData.total_post_count;
                            // 使用服务器返回的 next_offset，不自行计算、不再叠加 posts.length
                            serverNextOffset = apiData.next_offset != null ? Number(apiData.next_offset) : null;
                            serverNextCursor = apiData.next_cursor || null;
                            usedApi = true;
                        }
                    } else if (apiResp && apiResp.status === 402) {
                        var restrictedFeed = await apiResp.json().catch(function() { return {}; });
                        if (restrictedFeed.code === 'egress_quota_exceeded') blockedFeedError = Object.assign(new Error(restrictedFeed.error || '网站数据服务暂时受限，请等待恢复'), { code: 'egress_quota_exceeded' });
                    }
                    }
                } catch (apiErr) {
                    console.warn('[feed] API unavailable, fallback to Supabase:', apiErr && apiErr.message);
                }

                if (blockedFeedError) throw blockedFeedError;
                if(searchKeyword&&!usedApi)throw new Error('帖子搜索暂不可用，请重试');
                if (!usedApi) {
                    // 回退：Supabase 直连（RLS 仅返回公开帖子）
                    // VPN 下 supabase.co 也可能半开连接，必须有硬超时，否则永久转圈
                    // ★ E-H1 修复：回退路径也要执行与 /api/feed 相同的访客限制
                    //   （GUEST_FEED_LIMIT=10）。此前 API 失败后访客可无限翻页。
                    var fallbackIsGuest = !knownUser && !hasToken;
                    var fallbackGuestLimit = 10;
                    if (fallbackIsGuest) feedGuestLimited = true;
                    var end = start + FEED_PAGE_SIZE - 1;
                    if (fallbackIsGuest) end = Math.min(end, fallbackGuestLimit - 1);
                    var fallbackQuery = getFeedBasePostQuery();
                    // E-M4: 回退也全程走游标。offset/range 翻页在并发发帖/删帖时会
                    // 漂移（重复或漏帖）。无游标时不用 offset 翻页：已加载过帖子
                    // 就用最旧一帖当游标继续往下翻；没有已加载帖子时只从头拉第一页。
                    var fallbackCursor = (requestCursor && requestCursor.created_at && requestCursor.id) ? requestCursor : null;
                    if (!fallbackCursor && start > 0 && Array.isArray(feedAllPosts) && feedAllPosts.length) {
                        var lastLoadedPost = feedAllPosts[feedAllPosts.length - 1];
                        if (lastLoadedPost && lastLoadedPost.created_at && lastLoadedPost.id) {
                            fallbackCursor = { created_at: lastLoadedPost.created_at, id: String(lastLoadedPost.id) };
                        }
                    }
                    if (fallbackCursor) {
                        fallbackQuery = fallbackQuery
                            .or('created_at.lt.' + fallbackCursor.created_at + ',and(created_at.eq.' + fallbackCursor.created_at + ',id.lt.' + fallbackCursor.id + ')')
                            .order('id', { ascending: false })
                            .limit(fallbackIsGuest ? Math.max(1, fallbackGuestLimit - start) : FEED_PAGE_SIZE);
                    } else if (start > 0) {
                        fallbackQuery = fallbackQuery.range(0, FEED_PAGE_SIZE - 1);
                    } else {
                        fallbackQuery = fallbackQuery.range(start, end);
                    }
                    if (fallbackIsGuest && !fallbackCursor && start > 0) {
                        fallbackQuery = fallbackQuery.limit(fallbackGuestLimit);
                    }
                    // 访客已到 10 条上限：不再发查询，直接空页并结束，末尾显示登录入口。
                    var postRes = (fallbackIsGuest && start >= fallbackGuestLimit)
                        ? { data: [], error: null }
                        : await withTimeout(
                            fallbackQuery,
                            FEED_NET_TIMEOUT_MS,
                            'feed-supabase'
                        );
                    if (requestId && requestId !== feedLoadRequestId) return null;
                    if (postRes.error) throw postRes.error;
                    var fallbackPosts = postRes.data || [];
                    if (fallbackPosts.some(function(post) { return post.media_type === 'album'; })) {
                        // Direct post rows have only a cover. Hydrate the visible
                        // page in one server-authorized request before normalizing.
                        var mediaResponse = await window.xtjOptionalAuthFetch('/api/post/media/batch', {
                            method: 'POST', headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ post_ids: fallbackPosts.map(function(post) { return post.id; }) }),
                            timeoutMs: FEED_NET_TIMEOUT_MS
                        });
                        if (!mediaResponse || !mediaResponse.ok) throw new Error('帖子图片加载失败，请重试');
                        var mediaData = await mediaResponse.json();
                        if (!mediaData.ok || !Array.isArray(mediaData.posts) || mediaData.posts.some(function(post) { return !post || !Array.isArray(post.media_items); })) throw new Error('帖子图片加载失败，请重试');
                        var visibleMedia = new Map(mediaData.posts.map(function(post) { return [String(post.id), post.media_items]; }));
                        fallbackPosts = fallbackPosts.filter(function(post) { return visibleMedia.has(String(post.id)); }).map(function(post) {
                            return Object.assign({}, post, { media_items: visibleMedia.get(String(post.id)) });
                        });
                    }
                    posts = normalizePosts(fallbackPosts);
                    endReached = posts.length < FEED_PAGE_SIZE;
                    if (posts.length) {
                        var fallbackLastPost = posts[posts.length - 1];
                        serverNextCursor = fallbackLastPost && fallbackLastPost.created_at && fallbackLastPost.id
                            ? { created_at: fallbackLastPost.created_at, id: String(fallbackLastPost.id) }
                            : null;
                    }
                    try {
                        var countRes = await withTimeout(
                            applyVisiblePostQueryFilters(sb.from('posts').select('id', { count: 'exact', head: true })),
                            Math.min(FEED_NET_TIMEOUT_MS, 8000),
                            'feed-count'
                        );
                        if (countRes.count !== null) window._xtjTotalPostCount = countRes.count;
                    } catch(e) {}
                }

                // ★ 修复：计算下一次请求的起始偏移。
                // 服务端 next_offset 已是"下一页起始绝对偏移"，直接作为下一次请求起点；
                // 为 null/0/不大于当前起点（无前进）时视为已到末尾，停止加载，避免死循环/丢页。
                var computedNextOffset;
                if (usedApi && typeof serverNextOffset === 'number' && serverNextOffset > start) {
                    computedNextOffset = serverNextOffset;
                } else if (usedApi) {
                    endReached = true;
                    computedNextOffset = null;
                } else {
                    // Supabase 回退：无服务端游标，按实际拉取条数推进
                    computedNextOffset = start + posts.length;
                    if (!posts.length) endReached = true;
                }

                if (requestId && requestId !== feedLoadRequestId) return null;
                var postIds = posts.map(function(post) { return String(post.id); }).filter(Boolean);
                var relatedPromise = null;

                if (postIds.length && !usedApi) {
                    // 仅 Supabase 直连时需要单独获取评论和点赞
                    if (!sb) {
                        relatedPromise = Promise.resolve([ { data: [], error: null }, { data: [], error: null } ]);
                    } else {
                        relatedPromise = readDirectFeedEngagement(posts);
                    }
                    if (deferRelated) {
                        return {
                            offset: start,
                            posts: posts,
                            comments: comments,
                            likes: likes,
                            nextOffset: computedNextOffset,
                            nextCursor: serverNextCursor,
                            endReached: endReached,
                            postIds: postIds,
                            relatedPromise: relatedPromise,
                            relationVersion: relationVersion
                        };
                    }
                    var related = await relatedPromise;
                    if (requestId && requestId !== feedLoadRequestId) return null;
                    if (related[0].error || related[1].error) {
                        throw (related[0].error || related[1].error);
                    }
                    comments = related[0].data || [];
                    likes = related[1].data || [];
                    if (related[2]) posts = related[2].data || posts;
                }

                return {
                    offset: start,
                    posts: posts,
                    comments: comments,
                    likes: likes,
                    nextOffset: computedNextOffset,
                    nextCursor: serverNextCursor,
                    endReached: endReached,
                    postIds: postIds,
                    relationVersion: relationVersion
                };
            }

            function hydrateDeferredFeedRelations(chunk, requestId) {
                if (!chunk || !chunk.relatedPromise) return Promise.resolve(false);
                return chunk.relatedPromise.then(function(related) {
                    if (requestId !== feedLoadRequestId || chunk.relationVersion !== feedInteractionMutationVersion) return false;
                    if (related[0].error || related[1].error) {
                        throw (related[0].error || related[1].error);
                    }
                    mergeFeedPageIntoState({
                        offset: chunk.offset,
                        posts: related[2] ? related[2].data || [] : [],
                        comments: related[0].data || [],
                        likes: related[1].data || [],
                        nextOffset: chunk.nextOffset,
                        nextCursor: chunk.nextCursor,
                        endReached: chunk.endReached,
                        postIds: chunk.postIds
                    });
                    writeFeedCacheSnapshot();
                    return renderFeedFromMemoryState().then(function() { return true; });
                }).catch(function(error) {
                    console.warn('[feed] engagement hydration failed:', error);
                    return false;
                });
            }

            function mergeFeedPageIntoState(chunk) {
                if (!chunk) return;
                var relationsCurrent = chunk.relationVersion == null || chunk.relationVersion === feedInteractionMutationVersion;
                var incomingPosts = (chunk.posts || []).filter(function(post) {
                    return post && !deletedPostIds.has(String(post.id)) && canViewPost(post);
                }).map(function(post) {
                    if (relationsCurrent) return post;
                    var old = (feedAllPosts || []).find(function(row) { return String(row.id) === String(post.id); });
                    if (!old) return post;
                    return Object.assign({}, post, { like_count: old.like_count, comment_count: old.comment_count, liked_by_me: old.liked_by_me });
                });
                var incomingIds = [];
                var incomingIdSet = new Set();
                incomingPosts.forEach(function(post) {
                    var incomingId = String(post && post.id || '');
                    if (!incomingId || incomingIdSet.has(incomingId)) return;
                    incomingIdSet.add(incomingId);
                    incomingIds.push(incomingId);
                });
                var previousPage = null;
                (feedLoadedPages || []).forEach(function(page) {
                    if (page && page.offset === chunk.offset && !previousPage) previousPage = page;
                });
                // An empty non-terminal window is a scan gap, not a replacement of this page.
                var replacePage = !!(previousPage && (incomingPosts.length || chunk.endReached));
                if (replacePage && Array.isArray(previousPage.postIds)) {
                    var droppedPageIds = new Set();
                    previousPage.postIds.forEach(function(postId) {
                        var droppedId = String(postId || '');
                        if (droppedId && !incomingIdSet.has(droppedId)) droppedPageIds.add(droppedId);
                    });
                    if (droppedPageIds.size) {
                        feedAllPosts = (feedAllPosts || []).filter(function(post) {
                            return !(post && droppedPageIds.has(String(post.id)));
                        });
                        feedAllComments = (feedAllComments || []).filter(function(row) {
                            return !(row && droppedPageIds.has(String(row.post_id)));
                        });
                        feedAllLikes = (feedAllLikes || []).filter(function(like) {
                            return !(like && droppedPageIds.has(String(like.post_id)));
                        });
                    }
                }
                feedAllPosts = mergeFeedRecords(feedAllPosts, incomingPosts, function(post) {
                    return getFeedRecordKey(post, [post && post.user_name, post && post.created_at]);
                }, true).filter(canViewPost).filter(function(post) { return !deletedPostIds.has(String(post && post.id)); });
                // Never retain another account's private rows or interactions,
                // even if a stale or incorrect response contains them.
                var visibleIds = new Set(feedAllPosts.map(function(post) { return String(post.id); }));
                feedAllComments = mergeFeedRecords((feedAllComments || []).filter(function(row) { return row && visibleIds.has(String(row.post_id)); }), relationsCurrent ? (chunk.comments || []).filter(function(row) { return row && visibleIds.has(String(row.post_id)) && !deletedPostCommentIds.has(String(row.id)) && !deletedPostCommentIds.has(String(row.parent_comment_id)); }) : [], function(comment) {
                    return getFeedRecordKey(comment, [comment && comment.post_id, comment && comment.user_name, comment && comment.created_at, comment && comment.content]);
                });
                feedAllLikes = mergeFeedRecords((feedAllLikes || []).filter(function(like) { return like && visibleIds.has(String(like.post_id)); }), relationsCurrent ? (chunk.likes || []).filter(function(like) { return like && visibleIds.has(String(like.post_id)); }) : [], function(like) {
                    // 一个用户对一个帖子只会有一条点赞（数据库唯一约束）。本地乐观记录没有 id、服务端记录有 id，
                    // 若按 id 作键，刷新后同一个赞会以两条记录并存，缺少 like_count 的回退路径就会多算一个。
                    if (like && like.post_id != null && like.user_name) return 'like|' + like.post_id + '|' + like.user_name;
                    return getFeedRecordKey(like, [like && like.post_id, like && like.user_name, like && like.created_at]);
                });
                var pagePostIds = (chunk.postIds || []).filter(function(postId) { return visibleIds.has(String(postId)); });
                if (replacePage) {
                    var refreshedIds = incomingIds.filter(function(postId) { return visibleIds.has(postId); });
                    (feedLoadedPages || []).forEach(function(page) {
                        if (!page || page.offset !== chunk.offset) return;
                        page.postIds = refreshedIds.slice();
                        page.nextOffset = chunk.nextOffset;
                        page.nextCursor = chunk.nextCursor || null;
                    });
                } else if (!previousPage) {
                    feedLoadedPages = (feedLoadedPages || []).concat([{
                        offset: chunk.offset,
                        postIds: pagePostIds,
                        nextOffset: chunk.nextOffset,
                        nextCursor: chunk.nextCursor || null
                    }]).sort(function(a, b) { return a.offset - b.offset; });
                }
                // ★ 修复：nextOffset 为 null/0/缺失时视为已到末尾，禁止退化为 0 无限重拉 page0
                if (chunk.nextOffset == null || chunk.nextOffset <= 0) {
                    feedEndReached = true;
                } else {
                    feedNextOffset = Math.max(feedNextOffset || 0, chunk.nextOffset);
                }
                feedNextCursor = chunk.nextCursor || null;
                if (chunk.endReached) feedEndReached = true;
                // FIX FEED-END-01: endReached 之前只会被置 true、从不回落。一旦缓存/上一次
                //   加载把它写成 true（例如发布后快照里只有 1 条帖子），后续即使 page0 明确
                //   返回"还有下一页"，标志仍然是 true → 无限滚动在第一条/"没有更多帖子"处
                //   永久停住。非终态页（有游标或 nextOffset 有前进）必须能把它清回 false。
                else if (chunk.nextCursor || Number(chunk.nextOffset) > Number(chunk.offset || 0)) {
                    feedEndReached = false;
                    // 之前误判出来的"没有更多帖子"要一起撤掉，否则提示会留在列表底部。
                    try {
                        var staleNoMoreNotice = document.getElementById('feedNoMore');
                        if (staleNoMoreNotice && staleNoMoreNotice.parentNode) staleNoMoreNotice.parentNode.removeChild(staleNoMoreNotice);
                    } catch (_noMoreCleanup) {}
                }
                incomingPosts.forEach(syncPostInfoCache);
                markFeedStateChanged();
            }

            function hasActiveFeedFilters() {
                var state = getPostSearchState();
                return !!(state.keyword || state.user || state.startDate || state.endDate || state.onlyMine || (state.visibility && state.visibility !== "all"));
            }

            // ★ 修复：单轮最多拉 3 页 + 2s 节流，避免筛选开启且匹配不足时哨兵
            // 反复进视口触发整批重拉，撞 /api/feed 限流。
            var FEED_COVERAGE_MAX_PAGES_PER_RUN = 3;
            var FEED_COVERAGE_THROTTLE_MS = 2000;
            var _feedCoverageLastFetchAt = 0;

            async function ensureFeedCoverageForVisibleSlice(minVisiblePosts, requestId) {
                var target = Math.max(Number(minVisiblePosts) || 0, FEED_PAGE_SIZE);
                var filteredPosts = getFilteredPosts(feedAllPosts || [], feedAllComments || []);
                if (filteredPosts.length >= target) return true;
                var now = Date.now();
                if (hasActiveFeedFilters() && _feedCoverageLastFetchAt && now - _feedCoverageLastFetchAt < FEED_COVERAGE_THROTTLE_MS) return true;
                var guard = 0;
                while (!feedEndReached && guard < FEED_COVERAGE_MAX_PAGES_PER_RUN) {
                    filteredPosts = getFilteredPosts(feedAllPosts || [], feedAllComments || []);
                    if (filteredPosts.length >= target) break;
                    var chunk = await fetchFeedPageChunk(feedNextOffset, requestId);
                    if (!chunk) return false;
                    if (!chunk.posts.length) {
                        var canAdvance = !chunk.endReached && (chunk.nextCursor || Number(chunk.nextOffset) > Number(feedNextOffset || 0));
                        if (!canAdvance) { feedEndReached = true; break; }
                        // A scan window can legitimately contain only system rows;
                        // advance the cursor and keep looking instead of ending.
                        mergeFeedPageIntoState(chunk);
                        guard++;
                        continue;
                    }
                    mergeFeedPageIntoState(chunk);
                    guard++;
                }
                _feedCoverageLastFetchAt = Date.now();
                writeFeedCacheSnapshot();
                return true;
            }

            function syncPinnedPostIntoFeedState(serverPost) {
                if (!serverPost || !serverPost.id) return false;
                var found = false;
                feedAllPosts = sortPosts((feedAllPosts || []).map(function(post) {
                    if (String(post.id) !== String(serverPost.id)) return post;
                    found = true;
                    return Object.assign({}, post, serverPost);
                }));
                if (found) markFeedInteractionChanged();
                return found;
            }

            async function renderFeedFromMemoryState() {
                await renderFeed({
                    posts: feedAllPosts || [],
                    comments: feedAllComments || [],
                    likes: feedAllLikes || []
                });
                // Phase 3-P0-5: Feed 重渲染后恢复持久化的 retryable 状态，
                // 避免评论重渲染导致小猫 AI 重试按钮丢失。
                try { if (typeof restoreCatAiRetryableStatuses === 'function') restoreCatAiRetryableStatuses(); } catch(e) {}
            }

            async function rebuildFeedFromCurrentState() {
                feedPage = 1;
                var noMore = document.getElementById('feedNoMore');
                if (noMore) noMore.remove();
                await renderFeedFromMemoryState();
                if (typeof setupFeedInfiniteScroll === 'function') {
                    setupFeedInfiniteScroll();
                }
            }

            window.xtjPrependPostToFeed = async function(serverPost) {
                if (!serverPost || !serverPost.id) return false;
                var normalized = normalizePost(serverPost);
                var exists = false;
                feedAllPosts = sortPosts((feedAllPosts || []).map(function(post) {
                    if (!post || String(post.id) !== String(normalized.id)) return post;
                    exists = true;
                    return Object.assign({}, post, normalized, { media_items: Array.isArray(serverPost.media_items) || Array.isArray(serverPost.attachments) || normalized.media_url !== post.media_url ? normalized.media_items : post.media_items });
                }));
                if (!exists) {
                    feedAllPosts = sortPosts([normalized].concat(feedAllPosts || []));
                }
                writeFeedCacheSnapshot();
                await rebuildFeedFromCurrentState();
                return true;
            };

            // ★ 2026-09-27 修复（审计 P7：refreshPostDetailIfActive 是死代码）：
            //   根因：该函数依赖 activePostId，但全仓 grep 确认 activePostId 仅在
            //   01 声明、04 的 resetCommentModalState 里被置 null，**从未被赋具体帖子 id**，
            //   于是 `String(activePostId) !== postId` 恒真 → 函数体永不执行 →
            //   置顶后详情弹窗不刷新。
            //   修法（打通数据流）：详情弹窗的打开/渲染逻辑在 06（openPostDetail/renderPostDetail），
            //   本文件不可改 06。因此在这里提供标准 hook，并在本文件内把 openPostDetail
            //   包一层以自动记录当前详情帖 id：
            //     · window.__xtjSetActivePostId(id|null)：给 06 或任何调用方显式设置/清空；
            //     · 由于 04 先于 06 执行，window.openPostDetail 此刻尚未定义，包装推迟到
            //       setTimeout(0)（此时整份 bundle 的 7 个 IIFE 已同步执行完毕，06 已就绪）。
            //   打开详情 → 记录 id；关闭详情弹窗（closeModal('postDetailModal')）→ 清空。
            //   ⚠ 不修改 06 的任何逻辑，仅在其对外入口上做无侵入包装（保留原函数返回值/this）。
            window.__xtjSetActivePostId = function(id) {
                activePostId = (id == null || id === '') ? null : String(id);
                return activePostId;
            };
            window.__xtjGetActivePostId = function() { return activePostId; };
            var _xtjOpenPostDetailWrapped = false;
            function installPostDetailActiveTracker() {
                if (_xtjOpenPostDetailWrapped) return;
                if (typeof window.openPostDetail !== 'function') return;
                var _origOpenPostDetail = window.openPostDetail;
                window.openPostDetail = function(postId) {
                    // 记录当前正在查看的详情帖，供置顶/编辑后的局部刷新判断
                    try { window.__xtjSetActivePostId(postId); } catch (_) {}
                    return _origOpenPostDetail.apply(this, arguments);
                };
                _xtjOpenPostDetailWrapped = true;
                if (typeof window.__xtjPatchPostDetailInteractions === 'function' && !window.__xtjPatchPostDetailInteractions.__xtjCommentEntrance) {
                    var origPatchDetail = window.__xtjPatchPostDetailInteractions;
                    var wrappedPatchDetail = function() {
                        var panel = document.querySelector('#postDetailBody .post-detail-comments-panel');
                        var oldIds = panel ? collectCommentIds(panel) : null;
                        var result = origPatchDetail.apply(this, arguments);
                        if (panel && oldIds && oldIds.size) animateCommentEntrance(panel, oldIds);
                        return result;
                    };
                    wrappedPatchDetail.__xtjCommentEntrance = true;
                    window.__xtjPatchPostDetailInteractions = wrappedPatchDetail;
                }
            }
            // 06 在本 bundle 之后同步注册，故用宏任务兜底安装（幂等）。
            setTimeout(installPostDetailActiveTracker, 0);
            // ★ 2026-09-27（P7）：关闭详情弹窗的清空钩子已直接内联进
            //   window.closeModal（见上方 `id === 'postDetailModal'` 分支），
            //   此处不再对外层做包装，避免「包装先后顺序」的隐式依赖。

            function patchPostDetailShell(post) {
                var modal = document.getElementById('postDetailModal');
                if (!modal || !modal.classList.contains('active')) return;
                var body = document.getElementById('postDetailBody');
                if (!body) return;
                var normalized = normalizePostForRender(post);
                var snap = window.__xtjPostDetailSnapshot;
                if (snap && String(snap.id) === String(normalized.id)) {
                    window.__xtjPostDetailSnapshot = Object.assign({}, snap, normalized, {
                        media_items: Array.isArray(snap.media_items) && snap.media_items.length ? snap.media_items : normalized.media_items,
                        like_count: snap.like_count, comment_count: snap.comment_count, liked_by_me: snap.liked_by_me
                    });
                    normalized = normalizePostForRender(window.__xtjPostDetailSnapshot);
                }
                var shell = body.querySelector('.post-detail-shell');
                if (!shell || String(shell.getAttribute('data-post-id') || '') !== String(normalized.id)) return;
                var mode = normalized.visibility_mode || (normalized.visibility === 'private' ? 'private' : 'public');
                var label = mode === 'private' ? '私密' : mode === 'allow_list' ? '部分可见' :
                    mode === 'deny_list' ? '部分不可见' : mode === 'restricted' ? '部分可见' : '公开';
                var vis = shell.querySelector('.post-detail-visibility');
                if (vis && vis.textContent !== label) vis.textContent = label;
                var badges = shell.querySelector('.post-badge-stack');
                if (badges) {
                    var fresh = buildPostBadges(normalized);
                    if (badges.innerHTML !== fresh) badges.innerHTML = fresh;
                }
                var stats = shell.querySelector('.post-detail-stats');
                if (stats) stats.innerHTML = buildPostStatsLine(normalized,
                    Number.isFinite(Number(normalized.like_count)) ? Number(normalized.like_count) : 0,
                    Number.isFinite(Number(normalized.comment_count)) ? Number(normalized.comment_count) : 0);
                Array.prototype.forEach.call(shell.querySelectorAll('.action-btn.pin'), function(btn) {
                    btn.setAttribute('data-pinned', normalized.is_pinned ? 'true' : 'false');
                    setActionButtonText(btn, normalized.is_pinned ? '取消置顶' : '置顶');
                });
            }
            async function refreshPostDetailIfActive(postId) {
                var pid = String(postId || '');
                if (!pid) return;
                var detailModal = document.getElementById('postDetailModal');
                var detailOpenForPost = !!(detailModal && detailModal.classList.contains('active') && String(window.__xtjPostDetailCurrentId || '') === pid);
                if (String(activePostId || '') !== pid && !detailOpenForPost) return;
                var post = (feedAllPosts || []).find(function(p) { return p && String(p.id) === pid; }) || window.__xtjPostDetailSnapshot;
                if (!post || String(post.id) !== pid) return;
                patchPostDetailShell(post);
            }

            async function verifyPinnedPostInBackground(postId, expectedPinned) {
                try {
                    var snapshot = await fetchPostSnapshot(postId);
                    if (!snapshot) throw new Error('not found');
                    var normalized = normalizePost(snapshot);
                    var synced = syncPinnedPostIntoFeedState(snapshot);
                    writeFeedCacheSnapshot();
                    if (!!normalized.is_pinned !== !!expectedPinned) {
                        if (synced) {
                            await rebuildFeedFromCurrentState();
                            await refreshPostDetailIfActive(postId);
                        }
                        showToast('置顶状态已按服务器结果校正');
                    }
                } catch (e) {
                    console.error('[pin] background verify failed', e);
                    showToast('置顶已更新，但后台校验失败: ' + (e && e.message ? e.message : '未知错误'));
                }
            }

            async function syncFeedDataInBackground() {
                try {
                    await loadFeed(true);
                    return true;
                } finally {
                    isRefreshing.posts = false;
                }
            }

            function pinMotionReduced() {
                return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
            }

            function getActualScrollSurface(startNode) {
                var current = startNode || document.getElementById('feed');
                while (current && current !== document.body && current !== document.documentElement) {
                    if (current.scrollHeight > current.clientHeight) {
                        var style = window.getComputedStyle(current);
                        if (style.overflowY === 'auto' || style.overflowY === 'scroll') return current;
                    }
                    current = current.parentElement;
                }
                
                var se = document.scrollingElement || document.documentElement;
                if (se && se.scrollHeight > se.clientHeight) {
                    var seStyle = window.getComputedStyle(se);
                    if (seStyle.overflowY !== 'hidden' && seStyle.overflowY !== 'clip') {
                        return window;
                    }
                }
                return window;
            }

            function waitForPinScroll(surface, targetTop, timeoutMs) {
                return new Promise(function(resolve) {
                    var actualSurface = getActualScrollSurface(surface);
                    if (!actualSurface || pinMotionReduced()) return resolve();
                    
                    var getScroll = function() { return actualSurface === window ? window.scrollY : actualSurface.scrollTop; };
                    if (Math.abs(getScroll() - targetTop) <= 2) return resolve();
                    
                    var isResolved = false;
                    var timeoutId;
                    
                    function finish() {
                        if (isResolved) return;
                        isResolved = true;
                        clearTimeout(timeoutId);
                        actualSurface.removeEventListener('scrollend', onScrollEnd);
                        resolve();
                    }
                    
                    function onScrollEnd() {
                        if (Math.abs(getScroll() - targetTop) <= 2) finish();
                    }
                    
                    actualSurface.addEventListener('scrollend', onScrollEnd);
                    timeoutId = setTimeout(finish, timeoutMs);
                });
            }

            function getPinnedPostScrollTarget(surface) {
                var feed = document.getElementById('feed');
                if (!feed) return 0;
                var actualSurface = getActualScrollSurface(surface);
                var feedRect = feed.getBoundingClientRect();
                var nav = document.querySelector('.posts-nav.sticky-header') || (surface ? surface.querySelector('.posts-nav') : null);
                var navRect = nav ? nav.getBoundingClientRect() : null;
                
                if (actualSurface === window) {
                    var navHeight = navRect && navRect.bottom > 0 ? Math.max(0, navRect.height) : 0;
                    return Math.max(0, Math.round(window.scrollY + feedRect.top - navHeight - 12));
                } else {
                    var surfaceRect = actualSurface.getBoundingClientRect();
                    var navHeight = navRect && navRect.bottom > surfaceRect.top ? Math.max(0, navRect.height) : 0;
                    return Math.max(0, Math.round(actualSurface.scrollTop + feedRect.top - surfaceRect.top - navHeight - 12));
                }
            }

            async function beginPinnedPostTransition(postEl) {
                var surface = document.getElementById('panelPosts');
                if (postEl && postEl.isConnected && !pinMotionReduced()) {
                    postEl.classList.add('post-pin-departing');
                }
                var actualSurface = getActualScrollSurface(surface);
                var targetTop = getPinnedPostScrollTarget(surface);
                if (pinMotionReduced()) {
                    actualSurface.scrollTo(0, targetTop);
                    return;
                }
                actualSurface.scrollTo({ top: targetTop, behavior: 'smooth' });
                await Promise.all([
                    new Promise(function(resolve) { setTimeout(resolve, 320); }),
                    waitForPinScroll(surface, targetTop, 620)
                ]);
            }

            function completePinnedPostTransition(postId) {
                var selector = safePostSelector(postId);
                var postEl = selector ? document.querySelector(selector) : null;
                var surface = document.getElementById('panelPosts');
                if (!postEl) return Promise.resolve(false);
                var actualSurface = getActualScrollSurface(surface);
                actualSurface.scrollTo(0, getPinnedPostScrollTarget(surface));
                if (pinMotionReduced()) return Promise.resolve(true);
                return new Promise(function(resolve) {
                    var completed = false;
                    var finish = function() {
                        if (completed) return;
                        completed = true;
                        postEl.classList.remove('post-pin-arriving');
                        postEl.removeEventListener('animationend', onAnimationEnd);
                        resolve(true);
                    };
                    var onAnimationEnd = function(event) {
                        if (event.target === postEl && event.animationName === 'xtj-pin-arrive') finish();
                    };
                    postEl.classList.remove('post-pin-arriving');
                    void postEl.offsetWidth;
                    postEl.addEventListener('animationend', onAnimationEnd);
                    postEl.classList.add('post-pin-arriving');
                    setTimeout(finish, 760);
                });
            }


            // Final pin action: server-side RPC enforces one pinned post per author.
            var postPinFlight = null;
            window.isPinningPost = false;
            window.togglePostPin = async function(postId, btn) {
                if (!postId) return;
                var normalizedPostId = String(postId || '').trim().toLowerCase();
                if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(normalizedPostId)) {
                    showToast('置顶失败：帖子参数无效');
                    return;
                }
                
                if (postPinFlight && !postActionIdentityCurrent(postPinFlight)) { postPinFlight = null; window.isPinningPost = false; }
                if (window.isPinningPost) return;
                window.isPinningPost = true;
                var identity = capturePostActionIdentity();
                postPinFlight = identity;
                
                var originalText = btn ? btn.textContent : '';
                var nextPinned = false;
                var didSucceed = false;
                var serverSucceeded = false;
                var authoritativePinnedState = null;
                try {
                    if (btn) { btn.disabled = true; btn.textContent = '...'; }
                    var auth = typeof window.ensureProtectedOperationAuth === 'function'
                        ? await window.ensureProtectedOperationAuth()
                        : { ok: !!(typeof window.getUserAuthHeaders === 'function' && await window.getUserAuthHeaders()) };
                    assertPostActionIdentity(identity);
                    if (!auth.ok) {
                        if (auth.reason !== 'expired' && auth.reason !== 'no_user') {
                            showToast('认证服务暂时不可用，请稍后重试');
                        }
                        return;
                    }

                    var currentPost = normalizePosts(feedAllPosts).find(function(item) {
                        return String(item.id).toLowerCase() === normalizedPostId;
                    });
                    
                    // Allow pinning even if not in feedAllPosts (e.g. detail view)
                    var isOwner = currentPost && String(currentUser || '').toLowerCase() === String(currentPost.user_name || '').toLowerCase();
                    if (currentPost && !isOwner && currentUser !== ADMIN_NAME) {
                        showToast('无权置顶此帖子');
                        return;
                    }
                    var isCurrentlyPinned = currentPost ? !!currentPost.is_pinned : (btn && (btn.getAttribute('data-pinned') === 'true' || originalText.indexOf('取消') !== -1));
                    nextPinned = !isCurrentlyPinned;
                    
                    var response = await window.xtjProtectedFetch('/api/post/pin', {
                        method: 'POST', authOwner: identity.owner, authEpoch: identity.epoch,
                        body: JSON.stringify({ post_id: normalizedPostId, is_pinned: Boolean(nextPinned) })
                    });
                    var result = await response.json().catch(function() { return {}; });
                    assertPostActionIdentity(identity);
                    if (response.status === 401) {
                        return;
                    }
                    if (result.code === 'pin_migration_required') {
                        throw new Error('置顶服务尚未完成数据库升级，请部署迁移 008_atomic_post_pin.sql');
                    }
                    if (!response.ok || !result.ok || !result.data) throw new Error(result.error || '置顶操作失败');
                    serverSucceeded = true;
                    authoritativePinnedState = result.data.is_pinned;

                    (Array.isArray(result.unpinned_post_ids) ? result.unpinned_post_ids : []).forEach(function(id) {
                        syncPinnedPostIntoFeedState({ id: id, is_pinned: false, pinned_at: null });
                        if (typeof window.__xtjUpdateAuthorPost === 'function') {
                            var unpinnedMatch = (feedAllPosts || []).find(function(p) { return p && String(p.id) === String(id); });
                            window.__xtjUpdateAuthorPost(Object.assign({ id: id, user_name: (unpinnedMatch && unpinnedMatch.user_name) || (result.data && result.data.user_name) || identity.owner, is_pinned: false, pinned_at: null }, unpinnedMatch || {}));
                        }
                    });
                    
                    var postEl = findBySafePostSelector(normalizedPostId);
                    var willAnimatePin = nextPinned;
                    if (willAnimatePin) await beginPinnedPostTransition(postEl);
                    assertPostActionIdentity(identity);

                    if (!syncPinnedPostIntoFeedState(result.data)) {
                        var pinnedRow = normalizePost(result.data);
                        var detailSnap = window.__xtjPostDetailSnapshot;
                        if (detailSnap && String(detailSnap.id) === String(pinnedRow.id)) {
                            pinnedRow = Object.assign({}, detailSnap, pinnedRow, {
                                media_items: Array.isArray(detailSnap.media_items) && detailSnap.media_items.length ? detailSnap.media_items : pinnedRow.media_items,
                                like_count: Number.isFinite(Number(detailSnap.like_count)) ? detailSnap.like_count : pinnedRow.like_count,
                                comment_count: Number.isFinite(Number(detailSnap.comment_count)) ? detailSnap.comment_count : pinnedRow.comment_count,
                                liked_by_me: typeof detailSnap.liked_by_me === 'boolean' ? detailSnap.liked_by_me : pinnedRow.liked_by_me
                            });
                        }
                        if (!Array.isArray(feedAllPosts)) feedAllPosts = [];
                        feedAllPosts = feedAllPosts.filter(function(post) {
                            return String(post && post.id) !== String(pinnedRow.id);
                        });
                        feedAllPosts.unshift(pinnedRow);
                        feedAllPosts = sortPosts(feedAllPosts);
                        syncPostInfoCache(pinnedRow);
                        markFeedInteractionChanged();
                    }
                    writeFeedCacheSnapshot();
                    if (typeof clearEarlyFeedCacheV1 === 'function') clearEarlyFeedCacheV1();
                    if (typeof window.__xtjUpdateAuthorPost === 'function' && result && result.data) {
                        window.__xtjUpdateAuthorPost(pinnedRow || normalizePost(result.data));
                    }
                    // typeof 守卫：这两个补位动画函数定义在本段之外，源码切片单独求值时不能直接引用。
                    var finishPinFlip = typeof captureFeedFlip === 'function' ? captureFeedFlip() : null;
                    var affectedPinIds = [normalizedPostId].concat(Array.isArray(result.unpinned_post_ids) ? result.unpinned_post_ids : []);
                    if (typeof reorderFeedCardsToState === 'function' && reorderFeedCardsToState(affectedPinIds)) {
                        if (finishPinFlip) finishPinFlip();
                    } else await rebuildFeedFromCurrentState();
                    assertPostActionIdentity(identity);
                    await refreshPostDetailIfActive(normalizedPostId);
                    if (willAnimatePin) await completePinnedPostTransition(normalizedPostId);
                    assertPostActionIdentity(identity);
                    didSucceed = true;
                    showToast(nextPinned ? '帖子已置顶' : '已取消置顶');
                } catch (e) {
                    if (!postActionIdentityCurrent(identity)) return;
                    if (serverSucceeded) {
                        console.error('[pin] render failed after server success', e);
                        showToast('置顶已更新，正在尝试恢复界面同步');
                        invalidateFeedCaches();
                        loadFeed(true).catch(function(err){ console.error('loadFeed failed in catch', err); });
                        refreshPostDetailIfActive(normalizedPostId).catch(function(err){ console.error('refreshPostDetailIfActive failed in catch', err); });
                    } else {
                        console.error('[pin] atomic update failed', e);
                        showToast('置顶失败：' + (e && e.message ? e.message : '未知错误'));
                    }
                } finally {
                    if (postPinFlight !== identity) return;
                    postPinFlight = null;
                    window.isPinningPost = false;
                    if (!postActionIdentityCurrent(identity)) return;
                    var postEl = findBySafePostSelector(normalizedPostId);
                    if (postEl) postEl.classList.remove('post-pin-departing');
                    if (btn) {
                        btn.disabled = false;
                        if (authoritativePinnedState !== null) {
                            btn.textContent = authoritativePinnedState ? '取消置顶' : '置顶';
                            btn.setAttribute('data-pinned', authoritativePinnedState ? 'true' : 'false');
                        } else {
                            btn.textContent = didSucceed ? (nextPinned ? '取消置顶' : '置顶') : (originalText || '置顶');
                        }
                    }
                }
            };

            // G10 修复：可见性切换并发锁（与 togglePostPin 的 isPinningPost 对齐），
            // 防止双击基于同一旧 visibility 发两次更新 + 两次整页刷新
            var postVisibilityFlight = null;
            window.isTogglingPostVisibility = false;
            window.togglePostVisibility = async function(postId, btn) {
                if (postVisibilityFlight && !postActionIdentityCurrent(postVisibilityFlight)) { postVisibilityFlight = null; window.isTogglingPostVisibility = false; }
                if (window.isTogglingPostVisibility) return;
                var identity = capturePostActionIdentity();
                var post;
                var nextVisibility;
                // ★ 修复：失败分支已设置失败文案，若 finally 仍无条件重置为成功态文案
                // 会覆盖"操作失败/操作异常"的提示；handled 置位后 finally 不再重置。
                var handled = false;
                try {
                    post = normalizePosts(feedAllPosts).find(function(item) { return String(item.id) === String(postId); });
                    if (!post || !canEditPost(post)) {
                        showToast("无权修改这条帖子的隐私状态");
                        return;
                    }
                    if (btn) {
                        btn.disabled = true;
                        btn.textContent = "处理中..";
                    }
                    window.isTogglingPostVisibility = true;
                    postVisibilityFlight = identity;
                    nextVisibility = post.visibility === "private" ? "public" : "private";
                    var result = await updatePostRecord(post, {
                        visibility: nextVisibility
                    });
                    assertPostActionIdentity(identity);
                    if (!result.ok) {
                        handled = true;
                        if (btn) { btn.disabled = false; btn.textContent = nextVisibility === "private" ? "🔒 设为私密" : "🌐 设为公开"; }
                        showToast("操作失败: " + ((result.error && result.error.message) || "未知错误"));
                        return;
                    }
                    invalidateFeedCaches();
                    showToast(nextVisibility === "private" ? "已设为私密" : "已设为公开");
                    var visibilityFeed = document.getElementById('feed');
                    var visibilitySurface = getActualScrollSurface(visibilityFeed);
                    var visibilityScrollTop = visibilitySurface === window ? window.scrollY : (visibilitySurface && visibilitySurface.scrollTop) || 0;
                    await loadFeed(true);
                    assertPostActionIdentity(identity);
                    if (visibilitySurface === window) window.scrollTo(0, visibilityScrollTop);
                    else if (visibilitySurface && visibilitySurface.isConnected) visibilitySurface.scrollTop = visibilityScrollTop;
                } catch (e) {
                    if (!postActionIdentityCurrent(identity)) return;
                    handled = true;
                    console.error("togglePostVisibility error:", e);
                    // ★ 修复：按失败方向复位按钮（此前无条件写"设为私密"，私密帖点"设为公开"失败时标签相反）
                    if (btn) {
                        btn.disabled = false;
                        btn.textContent = nextVisibility === "private" ? "🔒 设为私密" : "🌐 设为公开";
                    }
                    showToast("操作异常: " + (e && e.message ? e.message : "未知错误，请查看控制台"));
                } finally {
                    if (postVisibilityFlight && postVisibilityFlight !== identity) return;
                    postVisibilityFlight = null;
                    window.isTogglingPostVisibility = false;
                    if (!postActionIdentityCurrent(identity)) return;
                    if (!handled && btn) { btn.disabled = false; btn.textContent = nextVisibility === "private" ? "🌐 设为公开" : "🔒 设为私密"; }
                }
            };
            // ============== 帖子分享（生成公开链接，微信好友点开即可查看） ==============
            // 2026-12-07 P1-4：分享弹窗 / 权限弹窗的进出场。
            // 只用 WAAPI 动 transform / opacity（合成属性，不触发布局重排）；退场动画跑完才移除节点。
            // 减动效、html[data-xtj-motion="off"]、或 xtjMorph 已接管该窗口时直接显示 / 直接移除。
            var postSheetClosing = [];
            function postSheetMotionOk() {
                if (document.documentElement.getAttribute('data-xtj-motion') === 'off') return false;
                if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
                return typeof Element !== 'undefined' && typeof Element.prototype.animate === 'function';
            }
            function postSheetMorphOwns(id, phase) {
                var morph = window.xtjMorph;
                try { return !!(morph && typeof morph.claims === 'function' && morph.claims(id, phase)); } catch (_) { return false; }
            }
            // 权限弹窗在窄屏是底部抽屉（与 style.css 的 @media (max-width:520px) 对齐）。
            function isPostSheetBottom() { return (window.innerWidth || 0) <= 520; }
            // 快速开合：新弹层挂上去之前，把还在退场的旧节点立刻清掉，避免同 id 重复与节点泄漏。
            function purgePostSheetClosing() {
                while (postSheetClosing.length) {
                    var stale = postSheetClosing.pop();
                    if (!stale) continue;
                    // 统一走 finish：移除节点、清兜底定时器，并执行 done（归还焦点 / 解除 body 锁）。
                    if (typeof stale.__xtjSheetFinish === 'function') { try { stale.__xtjSheetFinish(); } catch (_) {} continue; }
                    if (stale.__xtjSheetTimer) { try { clearTimeout(stale.__xtjSheetTimer); } catch (_) {} stale.__xtjSheetTimer = 0; }
                    try { if (stale.parentNode) stale.parentNode.removeChild(stale); } catch (_) {}
                }
            }
            function animatePostSheetIn(overlay, dialog, opts) {
                if (!overlay || !postSheetMotionOk() || postSheetMorphOwns(overlay.id, 'open')) return;
                opts = opts || {};
                try {
                    overlay.animate([{ opacity: 0 }, { opacity: 1 }], { duration: opts.maskDuration || 200, easing: 'ease-out' });
                    if (!dialog || typeof dialog.animate !== 'function') return;
                    // 样式表自带的开场 CSS 动画会和 WAAPI 抢同一批属性，就地关掉。
                    dialog.style.animation = 'none';
                    var enter = dialog.animate([
                        { transform: opts.from || 'translate3d(0,16px,0) scale(.96)', opacity: 0 },
                        { transform: opts.over || 'translate3d(0,-2px,0) scale(1.01)', opacity: 1, offset: .7 },
                        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 }
                    ], { duration: opts.duration || 300, easing: 'cubic-bezier(.2,.7,.2,1)' });
                    enter.finished.then(function() { enter.cancel(); }, function() {});
                } catch (_) {}
            }
            function animatePostSheetOut(overlay, dialog, opts, done) {
                if (!overlay) { if (typeof done === 'function') { try { done(); } catch (_) {} } return; }
                opts = opts || {};
                var finish = function() {
                    if (overlay.__xtjSheetDone) return;
                    overlay.__xtjSheetDone = true;
                    if (overlay.__xtjSheetTimer) { try { clearTimeout(overlay.__xtjSheetTimer); } catch (_) {} overlay.__xtjSheetTimer = 0; }
                    var at = postSheetClosing.indexOf(overlay);
                    if (at >= 0) postSheetClosing.splice(at, 1);
                    try { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); } catch (_) {}
                    if (typeof done === 'function') { try { done(); } catch (_) {} }
                };
                overlay.__xtjSheetFinish = finish;
                if (overlay.__xtjSheetClosing) return;   // 退场途中再点关闭：忽略，防重复触发
                overlay.__xtjSheetClosing = true;
                overlay.classList.add('closing');        // 焦点生命周期（07）据此判定「已关闭」
                overlay.style.pointerEvents = 'none';
                var duration = opts.duration || 200;
                if (!postSheetMotionOk() || postSheetMorphOwns(overlay.id, 'close') || !dialog || typeof dialog.animate !== 'function') { finish(); return; }
                postSheetClosing.push(overlay);
                try {
                    overlay.animate([{ opacity: 1 }, { opacity: 0 }], { duration: duration, easing: 'ease-in' });
                    var leave = dialog.animate([
                        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1 },
                        { transform: opts.to || 'translate3d(0,14px,0) scale(.97)', opacity: 0 }
                    ], { duration: duration, easing: 'cubic-bezier(.4,0,.9,.4)' });
                    leave.onfinish = finish;
                    leave.oncancel = finish;
                } catch (_) { finish(); return; }
                // 兜底：动画回调丢了也一定移除节点。
                overlay.__xtjSheetTimer = setTimeout(finish, duration + 180);
            }
            var postShareOverlay = null;
            var postShareReturnFocus = null;
            function getPostShareSource(postId) {
                var post = (feedAllPosts || []).find(function(p) { return String(p && p.id) === String(postId); });
                if (!post && window.currentPost && String(window.currentPost.id) === String(postId)) post = window.currentPost;
                if (!post && window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === String(postId)) post = window.__xtjPostDetailSnapshot;
                return post || null;
            }
            function postSharePlainText(post) {
                var text = post ? String(post.content || '') : '';
                try { var payload = JSON.parse(text); if (payload && payload.__type === '__xtj_post_v2__') text = String(payload.text || ''); } catch (_) {}
                return text.trim();
            }
            function onPostShareKeydown(e) {
                if (e.key === 'Escape') { e.preventDefault(); closePostShare(); }
            }
            function closePostShare() {
                if (!postShareOverlay) return;
                var overlay = postShareOverlay;
                postShareOverlay = null;
                document.removeEventListener('keydown', onPostShareKeydown, true);
                var back = postShareReturnFocus;
                postShareReturnFocus = null;
                animatePostSheetOut(overlay, overlay.querySelector('.post-share-dialog'),
                    { to: 'translate3d(0,14px,0) scale(.97)' },
                    function() { if (back && back.isConnected) { try { back.focus(); } catch (_) {} } });
            }
            function copyPostShareLink(link, button) {
                if (!button || button.disabled) return;
                button.disabled = true;
                var done = function(copied) {
                    button.disabled = false;
                    if (copied) {
                        if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(button, '已复制');
                        else button.textContent = '已复制';
                        button.classList.add('is-copied');
                        showToast('链接已复制，去微信粘贴给好友吧');
                        setTimeout(function() {
                            if (!button.isConnected) return;
                            if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(button, '复制链接');
                            else button.textContent = '复制链接';
                            button.classList.remove('is-copied');
                        }, 2200);
                    } else {
                        var input = postShareOverlay && postShareOverlay.querySelector('.post-share-link');
                        if (input) { input.focus(); input.select(); }
                        showToast('请长按链接手动复制');
                    }
                };
                var fallback = function() {
                    var input = document.createElement('textarea');
                    input.value = link;
                    input.setAttribute('readonly', '');
                    input.style.cssText = 'position:fixed;top:0;left:-9999px;opacity:0';
                    document.body.appendChild(input);
                    input.select();
                    input.setSelectionRange(0, input.value.length);
                    var copied = false;
                    try { copied = document.execCommand('copy'); } catch (_) {}
                    input.remove();
                    done(copied);
                };
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    navigator.clipboard.writeText(link).then(function() { done(true); }, fallback);
                } else fallback();
            }
            window.closePostShare = closePostShare;
            window.openPostShare = function(postId) {
                var id = String(postId || '');
                if (!id) return;
                var post = getPostShareSource(id);
                if (post && post.visibility && post.visibility !== 'public') {
                    showToast(post.visibility === 'private' ? '私密帖子仅自己可见，不能分享' : '仅部分用户可见的帖子不能生成公开分享链接');
                    return;
                }
                closePostShare();
                purgePostSheetClosing();
                postShareReturnFocus = document.activeElement;
                var shareTarget = new URL('/share/posts/' + encodeURIComponent(id), window.location.origin);
                // 卡片标题显示「谁分享的帖子」，所以把分享者一起带进链接；
                // 服务端读 from，微信抓取时就能拿到正确的人名。
                try {
                    var sharer = String(currentUser || (window.readUserName && window.readUserName()) || '').trim();
                    if (sharer) shareTarget.searchParams.set('from', sharer);
                } catch (_) {}
                var link = shareTarget.href;
                var text = postSharePlainText(post);
                var author = post && post.user_name ? String(post.user_name) : 'XTJ 用户';
                var overlay = document.createElement('div');
                // 用 ID 承载样式：本文件后段的「全局玻璃按钮重置」选择器特异性较高，
                // 纯类名会被它覆盖（关闭按钮被压回文档流、主按钮失去绿色渐变）。
                overlay.id = 'postShareOverlay';
                overlay.className = 'post-share-overlay';
                overlay.innerHTML =
                    '<div class="post-share-dialog" role="dialog" aria-modal="true" aria-labelledby="postShareTitle">' +
                        '<button type="button" class="post-share-close" aria-label="关闭分享">×</button>' +
                        '<h3 id="postShareTitle">分享帖子</h3>' +
                        '<p class="post-share-sub">发给微信好友，对方点开链接就能看</p>' +
                        '<div class="post-share-card">' +
                            '<div class="post-share-card-main">' +
                                '<p class="post-share-author"></p>' +
                                '<p class="post-share-text"></p>' +
                            '</div>' +
                            '<img class="post-share-thumb" alt="帖子图片" hidden>' +
                        '</div>' +
                        '<label class="post-share-link-label" for="postShareLinkInput">帖子链接</label>' +
                        '<div class="post-share-link-row">' +
                            '<input id="postShareLinkInput" class="post-share-link" type="text" readonly>' +
                        '</div>' +
                        '<div class="post-share-actions">' +
                            '<button type="button" class="post-share-copy">复制链接</button>' +
                            '<button type="button" class="post-share-native" hidden>发送给朋友</button>' +
                        '</div>' +
                        '<p class="post-share-hint">复制后粘贴到微信聊天，好友点开即可查看这篇帖子，无需登录。</p>' +
                    '</div>';
                overlay.querySelector('.post-share-author').textContent = author;
                var excerpt = text.length > 140 ? text.slice(0, 140) + '…' : text;
                var isVideoPost = !!(post && String(post.media_type || '') === 'video');
                var sharePlaceholder = isVideoPost ? '分享了一个视频，点开链接查看完整内容。' : (post && post.media_type === 'audio' ? '分享了一段音频，点开链接查看完整内容。' : '这篇帖子包含图片，点开链接查看完整内容。');
                overlay.querySelector('.post-share-text').textContent = excerpt || sharePlaceholder;
                overlay.querySelector('.post-share-text').classList.toggle('is-placeholder', !excerpt);
                var linkInput = overlay.querySelector('.post-share-link');
                linkInput.value = link;
                linkInput.addEventListener('focus', function() { linkInput.select(); });
                // 缩略图走与分享页相同的公开媒体地址，私密帖子已在上方拦截。
                if (post && window.XtjPostMedia && typeof window.XtjPostMedia.getPostMediaItems === 'function') {
                    var items = window.XtjPostMedia.getPostMediaItems(post) || [];
                    for (var i = 0; i < items.length; i++) {
                        if (!/^(image|photo)$/.test(String(items[i].media_type || ''))) continue;
                        var thumb = overlay.querySelector('.post-share-thumb');
                        // 用列表缩略图即可：OSS 帖的 preview_url 是 480px 缩略图，
                        // 旧帖的 preview_url 本来就是 ?preview=1 的服务端预览档。
                        var safeShareThumb = items[i].preview_url ? sanitizeUrl(items[i].preview_url) : '';
                        thumb.src = safeShareThumb || ('/api/post/' + encodeURIComponent(id) + '/media/' + i + '?preview=1');
                        thumb.hidden = false;
                        thumb.addEventListener('error', function() { this.hidden = true; });
                        break;
                    }
                }
                overlay.querySelector('.post-share-copy').addEventListener('click', function() {
                    copyPostShareLink(link, overlay.querySelector('.post-share-copy'));
                });
                var nativeButton = overlay.querySelector('.post-share-native');
                if (typeof navigator.share === 'function') {
                    nativeButton.hidden = false;
                    nativeButton.addEventListener('click', function() {
                        navigator.share({ title: 'XTJ · ' + author + ' 的帖子', text: excerpt || author + ' 在 XTJ 分享的帖子', url: link }).catch(function() {});
                    });
                }
                overlay.querySelector('.post-share-close').addEventListener('click', closePostShare);
                overlay.addEventListener('click', function(e) { if (e.target === overlay) closePostShare(); });
                document.addEventListener('keydown', onPostShareKeydown, true);
                document.body.appendChild(overlay);
                postShareOverlay = overlay;
                animatePostSheetIn(overlay, overlay.querySelector('.post-share-dialog'), {
                    from: 'translate3d(0,18px,0) scale(.95)', over: 'translate3d(0,-2px,0) scale(1.01)', duration: 300
                });
                var copyButton = overlay.querySelector('.post-share-copy');
                if (copyButton && typeof copyButton.focus === 'function') { try { copyButton.focus(); } catch (_) {} }
            };
            // ============== 帖子权限设置弹窗（公开 / 私密 / 仅谁可见 / 仅谁不可见） ==============
            var postVisibilityModalEl = null;
            var postVisibilityReturnFocus = null;
            var postVisibilityDirectoryCache = { owner: '', users: [], at: 0 };

            function closePostVisibilityModal() {
                if (!postVisibilityModalEl) return;
                var overlay = postVisibilityModalEl;
                postVisibilityModalEl = null;
                document.removeEventListener('keydown', onPostVisibilityKeydown, true);
                var back = postVisibilityReturnFocus;
                postVisibilityReturnFocus = null;
                var finishVisClose = function() {
                    if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock();
                    if (back && back.isConnected && typeof back.focus === 'function') { try { back.focus(); } catch (_) {} }
                };
                // 权限弹窗可能被单独切片加载（测试/热更），动画助手不属于该切片时直接收尾。
                if (typeof animatePostSheetOut === 'function' && typeof isPostSheetBottom === 'function') {
                    animatePostSheetOut(overlay, overlay.querySelector('.post-vis-dialog'), {
                        to: isPostSheetBottom() ? 'translate3d(0,100%,0)' : 'translate3d(0,14px,0) scale(.97)'
                    }, finishVisClose);
                } else {
                    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
                    finishVisClose();
                }
            }
            function onPostVisibilityKeydown(e) {
                if (e.key === 'Escape') { e.preventDefault(); closePostVisibilityModal(); }
            }
            window.closePostVisibilityModal = closePostVisibilityModal;

            window.openPostVisibilityModal = function(postId) {
                var id = String(postId || '');
                if (!id) return;
                if (!window.currentUser) { showToast('请先登录'); return; }
                var post = getPostShareSource(id);
                if (!post) { showToast('找不到该帖子'); return; }
                var normalized = normalizePost(post);
                if (String(normalized.user_name || '') !== String(window.currentUser)) {
                    showToast('只有帖子作者可以修改权限');
                    return;
                }
                closePostVisibilityModal();
                // 权限弹窗可能被测试/热更单独切片加载，purge 助手不一定在同一作用域；
                // 真实页面里它一定存在，这里守卫只为隔离沙箱保持健壮。
                if (typeof purgePostSheetClosing === 'function') purgePostSheetClosing();
                postVisibilityReturnFocus = document.activeElement;

                var identity = capturePostActionIdentity();
                var currentMode = normalized.visibility_mode || (normalized.visibility === 'private' ? 'private' : 'public');
                if (['public', 'private', 'allow_list', 'deny_list'].indexOf(currentMode) < 0) currentMode = 'public';
                var selectedSet = new Set(Array.isArray(normalized.visibility_users) ? normalized.visibility_users.filter(function(u) { return u && u !== normalized.user_name; }) : []);
                var allUsers = [];
                var directoryLoaded = false;
                var directoryLoading = false;
                var saving = false;

                var overlay = document.createElement('div');
                overlay.id = 'postVisibilityModal';
                overlay.className = 'post-vis-overlay active';
                overlay.innerHTML =
                    '<div class="post-vis-dialog" role="dialog" aria-modal="true" aria-labelledby="postVisTitle">' +
                        '<div class="post-vis-head">' +
                            '<div class="post-vis-title-group">' +
                                '<h3 id="postVisTitle">可见范围</h3>' +
                                '<p class="post-vis-sub">随时可更改，保存后立即生效</p>' +
                            '</div>' +
                            '<button type="button" class="post-vis-close" aria-label="关闭权限设置">' +
                                '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
                            '</button>' +
                        '</div>' +
                        '<div class="post-vis-modes" role="radiogroup" aria-label="可见范围">' +
                            '<label class="post-vis-option" data-mode="public">' +
                                '<input type="radio" name="postVisMode" value="public">' +
                                '<span class="post-vis-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M3.6 9h16.8M3.6 15h16.8M12 3a13.5 13.5 0 0 0 0 18M12 3a13.5 13.5 0 0 1 0 18"/></svg></span>' +
                                '<span class="post-vis-opt-body"><strong>公开</strong><small>所有访问者都可以看到</small></span>' +
                                '<span class="post-vis-radio-mark" aria-hidden="true"></span>' +
                            '</label>' +
                            '<label class="post-vis-option" data-mode="private">' +
                                '<input type="radio" name="postVisMode" value="private">' +
                                '<span class="post-vis-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/></svg></span>' +
                                '<span class="post-vis-opt-body"><strong>私密</strong><small>仅自己可见，他人无法查看</small></span>' +
                                '<span class="post-vis-radio-mark" aria-hidden="true"></span>' +
                            '</label>' +
                            '<label class="post-vis-option" data-mode="allow_list">' +
                                '<input type="radio" name="postVisMode" value="allow_list">' +
                                '<span class="post-vis-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8.5" r="3.2"/><path d="M3 19c.6-3.2 2.8-4.8 6-4.8 2.2 0 4 .8 5 2.2M15.5 12.5l2 2 4-4"/></svg></span>' +
                                '<span class="post-vis-opt-body"><strong>仅谁可见</strong><small>仅选中的指定用户与自己可见</small></span>' +
                                '<span class="post-vis-radio-mark" aria-hidden="true"></span>' +
                            '</label>' +
                            '<label class="post-vis-option" data-mode="deny_list">' +
                                '<input type="radio" name="postVisMode" value="deny_list">' +
                                '<span class="post-vis-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5c2 0 3.8.7 5.3 1.7M21.5 12s-3.5 6.5-9.5 6.5c-2.2 0-4.1-.8-5.6-2M3 3l18 18"/></svg></span>' +
                                '<span class="post-vis-opt-body"><strong>仅谁不可见</strong><small>屏蔽选中用户，其余已登录用户可见</small></span>' +
                                '<span class="post-vis-radio-mark" aria-hidden="true"></span>' +
                            '</label>' +
                        '</div>' +
                        '<div class="post-vis-picker" hidden>' +
                            '<div class="post-vis-picker-head">' +
                                '<span class="post-vis-picker-title">选择用户</span>' +
                                '<span class="post-vis-picker-count">已选 0 人</span>' +
                            '</div>' +
                            '<div class="post-vis-search-wrap">' +
                                '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>' +
                                '<input type="search" class="post-vis-search" placeholder="搜索站内用户名…" autocomplete="off" aria-label="搜索用户">' +
                            '</div>' +
                            '<div class="post-vis-chips"></div>' +
                            '<div class="post-vis-user-list" role="listbox" aria-multiselectable="true"></div>' +
                        '</div>' +
                        '<div class="post-vis-actions">' +
                            '<button type="button" class="post-vis-cancel">取消</button>' +
                            '<button type="button" class="post-vis-save">保存设置</button>' +
                        '</div>' +
                    '</div>';

                var pickerEl = overlay.querySelector('.post-vis-picker');
                var pickerTitleEl = overlay.querySelector('.post-vis-picker-title');
                var pickerCountEl = overlay.querySelector('.post-vis-picker-count');
                var searchInput = overlay.querySelector('.post-vis-search');
                var chipsEl = overlay.querySelector('.post-vis-chips');
                var userListEl = overlay.querySelector('.post-vis-user-list');
                var saveBtn = overlay.querySelector('.post-vis-save');

                function renderChips() {
                    var list = Array.from(selectedSet);
                    pickerCountEl.textContent = '已选 ' + list.length + ' 人';
                    if (!list.length) {
                        chipsEl.innerHTML = '';
                        chipsEl.hidden = true;
                        return;
                    }
                    chipsEl.hidden = false;
                    chipsEl.innerHTML = list.map(function(u) {
                        return '<span class="post-vis-chip"><span>' + escapeHtml(u) + '</span><button type="button" class="post-vis-chip-rm" data-remove-user="' + escapeHtml(u) + '" aria-label="移除 ' + escapeHtml(u) + '">×</button></span>';
                    }).join('');
                }

                var searchTimer = null;
                var searchSeq = 0;
                var serverSearchUsers = null;

                function renderUserList() {
                    if (directoryLoading) {
                        userListEl.innerHTML = '<div class="post-vis-empty">正在加载用户列表…</div>';
                        return;
                    }
                    var q = String(searchInput.value || '').trim().toLowerCase();
                    var sourceList = (q && Array.isArray(serverSearchUsers)) ? serverSearchUsers : allUsers;
                    var merged = sourceList.slice();
                    selectedSet.forEach(function(u) { if (merged.indexOf(u) < 0) merged.unshift(u); });
                    var filtered = q ? merged.filter(function(u) { return u.toLowerCase().indexOf(q) >= 0; }) : merged;
                    if (!filtered.length) {
                        userListEl.innerHTML = '<div class="post-vis-empty">' + (q ? '没有找到匹配的用户' : '暂无可选用户') + '</div>';
                        return;
                    }
                    userListEl.innerHTML = filtered.map(function(u) {
                        var checked = selectedSet.has(u);
                        var initial = Array.from(String(u || '?')).slice(0, 1).join('').toUpperCase();
                        return '<button type="button" class="post-vis-user-row' + (checked ? ' is-selected' : '') + '" role="option" aria-selected="' + (checked ? 'true' : 'false') + '" data-pick-user="' + escapeHtml(u) + '">' +
                            '<span class="post-vis-user-avatar" aria-hidden="true">' + escapeHtml(initial) + '</span>' +
                            '<span class="post-vis-user-name">' + escapeHtml(u) + '</span>' +
                            '<span class="post-vis-user-check">' + (checked ? '✓' : '') + '</span>' +
                        '</button>';
                    }).join('');
                }

                async function searchDirectoryFromServer(queryText) {
                    if (postVisibilityModalEl !== overlay) return;
                    var q = String(queryText || '').trim();
                    var seq = ++searchSeq;
                    if (!q) {
                        serverSearchUsers = null;
                        renderUserList();
                        return;
                    }
                    try {
                        var resp = await window.xtjProtectedFetch('/api/users/directory?limit=100&q=' + encodeURIComponent(q), {
                            method: 'GET', authOwner: identity.owner, authEpoch: identity.epoch, timeoutMs: 12000
                        });
                        var body = await resp.json().catch(function() { return {}; });
                        if (postVisibilityModalEl !== overlay || seq !== searchSeq) return;
                        assertPostActionIdentity(identity);
                        if (resp.ok && body && body.ok && Array.isArray(body.users)) {
                            serverSearchUsers = body.users.map(function(row) { return String(row && row.user_name || '').trim(); }).filter(function(name) { return name && name !== identity.owner; });
                            renderUserList();
                        }
                    } catch (_) {}
                }

                async function ensureDirectoryLoaded(force) {
                    if (directoryLoading) return;
                    var now = Date.now();
                    if (!force && postVisibilityDirectoryCache.owner === identity.owner && postVisibilityDirectoryCache.users.length && (now - postVisibilityDirectoryCache.at < 60000)) {
                        allUsers = postVisibilityDirectoryCache.users.slice();
                        directoryLoaded = true;
                        renderUserList();
                        return;
                    }
                    directoryLoading = true;
                    renderUserList();
                    try {
                        var resp = await window.xtjProtectedFetch('/api/users/directory?limit=100', {
                            method: 'GET', authOwner: identity.owner, authEpoch: identity.epoch, timeoutMs: 12000
                        });
                        var body = await resp.json().catch(function() { return {}; });
                        if (postVisibilityModalEl !== overlay) return;
                        assertPostActionIdentity(identity);
                        if (!resp.ok || !body.ok || !Array.isArray(body.users)) {
                            throw new Error((body && body.error) || '加载用户列表失败');
                        }
                        allUsers = body.users.map(function(row) { return String(row && row.user_name || '').trim(); }).filter(function(name) { return name && name !== identity.owner; });
                        postVisibilityDirectoryCache = { owner: identity.owner, users: allUsers.slice(), at: Date.now() };
                        directoryLoaded = true;
                        directoryLoading = false;
                        renderUserList();
                    } catch (err) {
                        if (postVisibilityModalEl !== overlay) return;
                        directoryLoading = false;
                        userListEl.innerHTML = '<div class="post-vis-empty"><span>' + escapeHtml((err && err.message) || '用户列表加载失败') + '</span> <button type="button" class="post-vis-retry">重试</button></div>';
                        var retryBtn = userListEl.querySelector('.post-vis-retry');
                        if (retryBtn) retryBtn.addEventListener('click', function() { ensureDirectoryLoaded(true); });
                    }
                }

                function syncModeUi(nextMode) {
                    currentMode = nextMode;
                    overlay.querySelectorAll('.post-vis-option').forEach(function(opt) {
                        var isSelected = opt.getAttribute('data-mode') === currentMode;
                        opt.classList.toggle('is-selected', isSelected);
                        var radio = opt.querySelector('input[type="radio"]');
                        if (radio) radio.checked = isSelected;
                    });
                    var needPicker = currentMode === 'allow_list' || currentMode === 'deny_list';
                    pickerEl.hidden = !needPicker;
                    if (needPicker) {
                        pickerTitleEl.textContent = currentMode === 'allow_list' ? '选择可见的用户' : '选择不可见的用户';
                        renderChips();
                        if (!directoryLoaded) ensureDirectoryLoaded(false);
                        else renderUserList();
                    }
                }

                overlay.querySelectorAll('input[name="postVisMode"]').forEach(function(radio) {
                    radio.addEventListener('change', function() {
                        if (radio.checked) syncModeUi(radio.value);
                    });
                });
                searchInput.addEventListener('input', function() {
                    serverSearchUsers = null;
                    renderUserList();
                    if (searchTimer) clearTimeout(searchTimer);
                    var rawQ = String(searchInput.value || '').trim();
                    if (!rawQ) { searchSeq++; return; }
                    searchTimer = setTimeout(function() { searchTimer = null; searchDirectoryFromServer(rawQ); }, 220);
                });
                chipsEl.addEventListener('click', function(ev) {
                    var rm = ev.target && ev.target.closest && ev.target.closest('[data-remove-user]');
                    if (!rm) return;
                    selectedSet.delete(rm.getAttribute('data-remove-user'));
                    renderChips();
                    renderUserList();
                });
                userListEl.addEventListener('click', function(ev) {
                    var row = ev.target && ev.target.closest && ev.target.closest('[data-pick-user]');
                    if (!row) return;
                    var name = row.getAttribute('data-pick-user');
                    if (!name) return;
                    if (selectedSet.has(name)) selectedSet.delete(name);
                    else selectedSet.add(name);
                    renderChips();
                    renderUserList();
                });

                saveBtn.addEventListener('click', async function() {
                    if (saving) return;
                    var pickedUsers = (currentMode === 'allow_list' || currentMode === 'deny_list') ? Array.from(selectedSet) : [];
                    if ((currentMode === 'allow_list' || currentMode === 'deny_list') && !pickedUsers.length) {
                        showToast(currentMode === 'allow_list' ? '请至少选择一位可见的用户' : '请至少选择一位不可见的用户');
                        return;
                    }
                    saving = true;
                    saveBtn.disabled = true;
                    if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(saveBtn, '保存中…');
                    else saveBtn.textContent = '保存中…';
                    try {
                        var resp = await window.xtjProtectedFetch('/api/post/visibility', {
                            method: 'POST',
                            authOwner: identity.owner,
                            authEpoch: identity.epoch,
                            body: JSON.stringify({ post_id: id, mode: currentMode, users: pickedUsers })
                        });
                        var body = await resp.json().catch(function() { return {}; });
                        assertPostActionIdentity(identity);
                        if (!resp.ok || !body.ok || !body.data) {
                            throw new Error((body && body.error) || '权限保存失败，请重试');
                        }
                        var updatedNormalized = normalizePost(body.data);
                        var existingForVis = (Array.isArray(feedAllPosts) ? feedAllPosts.find(function(p) { return p && String(p.id) === id; }) : null)
                            || (window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === id ? window.__xtjPostDetailSnapshot : null)
                            || (typeof window.__xtjAuthorPostLookup === 'function' ? window.__xtjAuthorPostLookup(id) : null);
                        var visSyncRow = Object.assign({}, existingForVis || {}, updatedNormalized, {
                            media_items: (existingForVis && Array.isArray(existingForVis.media_items) && existingForVis.media_items.length)
                                ? existingForVis.media_items
                                : updatedNormalized.media_items
                        });
                        if (Array.isArray(feedAllPosts)) {
                            feedAllPosts = feedAllPosts.map(function(p) {
                                if (!p || String(p.id) !== id) return p;
                                return Object.assign({}, p, updatedNormalized, {
                                    media_items: Array.isArray(p.media_items) ? p.media_items : updatedNormalized.media_items,
                                    like_count: p.like_count,
                                    comment_count: p.comment_count,
                                    liked_by_me: p.liked_by_me
                                });
                            });
                        }
                        if (window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === id) {
                            window.__xtjPostDetailSnapshot = Object.assign({}, window.__xtjPostDetailSnapshot, updatedNormalized, {
                                media_items: Array.isArray(window.__xtjPostDetailSnapshot.media_items) ? window.__xtjPostDetailSnapshot.media_items : updatedNormalized.media_items
                            });
                        }
                        if (typeof syncPostInfoCache === 'function') syncPostInfoCache(visSyncRow);
                        if (typeof window.__xtjUpdateAuthorPost === 'function') window.__xtjUpdateAuthorPost(visSyncRow);
                        markFeedStateChanged();
                        writeFeedCacheSnapshot();
                        if (typeof clearEarlyFeedCacheV1 === 'function') clearEarlyFeedCacheV1();
                        if (typeof patchSinglePostCard === 'function') patchSinglePostCard(id);
                        if (typeof refreshPostDetailIfActive === 'function') refreshPostDetailIfActive(id);
                        closePostVisibilityModal();
                        var msg = currentMode === 'public'
                            ? '已设为公开（所有人可见）'
                            : (currentMode === 'private'
                                ? '已设为私密（仅自己可见）'
                                : (currentMode === 'allow_list'
                                    ? ('已设为仅 ' + pickedUsers.length + ' 人可见')
                                    : ('已设为 ' + pickedUsers.length + ' 人不可见')));
                        showToast(msg);
                        if (window.XTJHaptics) window.XTJHaptics.play('success');
                    } catch (err) {
                        if (err && err.code === 'identity_changed') return;
                        showToast((err && err.message) || '权限保存失败，请重试');
                    } finally {
                        saving = false;
                        if (saveBtn && saveBtn.isConnected) {
                            saveBtn.disabled = false;
                            saveBtn.textContent = '保存设置';
                        }
                    }
                });

                overlay.querySelector('.post-vis-close').addEventListener('click', closePostVisibilityModal);
                overlay.querySelector('.post-vis-cancel').addEventListener('click', closePostVisibilityModal);
                overlay.addEventListener('click', function(ev) { if (ev.target === overlay) closePostVisibilityModal(); });
                document.addEventListener('keydown', onPostVisibilityKeydown, true);
                document.body.appendChild(overlay);
                postVisibilityModalEl = overlay;
                if (typeof animatePostSheetIn === 'function' && typeof isPostSheetBottom === 'function') {
                    animatePostSheetIn(overlay, overlay.querySelector('.post-vis-dialog'), isPostSheetBottom()
                        ? { from: 'translate3d(0,100%,0)', over: 'translate3d(0,-6px,0) scale(1)', duration: 320 }
                        : { from: 'translate3d(0,18px,0) scale(.95)', over: 'translate3d(0,-2px,0) scale(1.01)', duration: 300 });
                }
                if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock();
                syncModeUi(currentMode);
                var activeRadio = overlay.querySelector('input[name="postVisMode"]:checked');
                if (activeRadio && typeof activeRadio.focus === 'function') { try { activeRadio.focus(); } catch (_) {} }
            };

            // ============== Global click delegation ==============
            function handlePostActionClick(e) {
                var postToolTrigger = e.target.closest('.post-tools-trigger');
                if (postToolTrigger) {
                    if (window.XTJHaptics) window.XTJHaptics.play('selection');
                    // 键盘激活的 click 的 detail 是 0；触摸/手写笔则看最近一次 pointerdown 的 pointerType。
                    var __xtjPtrType = String(window.__xtjPostToolsPointerType || '');
                    window.__xtjPostToolsFocusFirst = e.detail === 0 || (__xtjPtrType !== 'touch' && __xtjPtrType !== 'pen');
                    openPostToolsMenu(postToolTrigger);
                    return;
                }
                var postToolAction = e.target.closest('[data-post-tool]');
                if (postToolAction) {
                    if (window.XTJHaptics) window.XTJHaptics.play('selection');
                    var postTool = postToolAction.getAttribute('data-post-tool');
                    var postToolPostId = postToolAction.getAttribute('data-post-id');
                    // 分享的是公开帖子链接，游客也能转发给好友，不要求先登录。
                    if (postTool === 'share') {
                        closePostToolsMenu();
                        if (typeof window.openPostShare === 'function') window.openPostShare(postToolPostId);
                        return;
                    }
                    if (!window.currentUser) { showToast('请先登录'); return; }
                    closePostToolsMenu();
                    if (postTool === 'edit' && typeof window.openPostEditModal === 'function') {
                        window.openPostEditModal(postToolPostId);
                    } else if (postTool === 'visibility' && typeof window.openPostVisibilityModal === 'function') {
                        window.openPostVisibilityModal(postToolPostId);
                    } else if (postTool === 'translate' && typeof window.requestPostTranslation === 'function') {
                        window.requestPostTranslation(postToolPostId);
                    } else if (postTool === 'ask-ai' && typeof window.openPostAiChat === 'function') {
                        window.openPostAiChat(postToolPostId);
                    } else if (postTool === 'report' && typeof window.openPostReport === 'function') {
                        window.openPostReport(postToolPostId);
                    }
                    return;
                }
                if (activePostToolsMenu && !(e.target && (e.target.id === 'xtj-ios-haptic-switch' || e.target.id === 'xtj-ios-haptic-label')) && !e.target.closest('.post-tools-menu')) closePostToolsMenu();
                // Pin button: delegate only (no inline onclick)
                var pinBtn = e.target.closest('.action-btn.pin');
                if (pinBtn) {
                    if (pinBtn.disabled) { return; }
                    var pid = pinBtn.getAttribute('data-post-id');
                    if (!pid) { return; }
                    window.togglePostPin(pid, pinBtn);
                    return;
                }
            }
            document.addEventListener('click', handlePostActionClick);
            // 信息流里的视频是画中画大小的封面，点一下才展开成正常尺寸并开始播放。
            // 收起状态下 video 没有 controls，避免原生控件条压在小封面上。
            document.addEventListener('click', function(e) {
                var cover = e.target.closest && e.target.closest('.media--video.is-feed .video-cover');
                if (!cover) return;
                e.preventDefault();
                e.stopPropagation();
                var wrap = cover.closest('.media--video');
                var player = wrap && wrap.querySelector('video');
                if (!player) return;
                wrap.classList.add('is-expanded');
                player.controls = true;
                try { if (player.ended) player.currentTime = 0; } catch (_) {}
                // 2026-12-06 帖子板块 P0-7：点播前先停掉其它正在播的信息流视频（原来多段会互相叠音）
                if (typeof window.__xtjPauseOtherFeedVideos === 'function') window.__xtjPauseOtherFeedVideos(player);
                if (typeof window.__xtjObserveFeedVideos === 'function') window.__xtjObserveFeedVideos();
                try { player.play(); } catch (_) {}
            });
            // 2026-12-06 帖子板块 P0-7：信息流视频离屏自动暂停（原来滚出视野/切 Tab/关详情都不停）。
            (function installFeedVideoGuard() {
                if (window.__xtjFeedVideoGuard) return;
                window.__xtjFeedVideoGuard = true;
                window.__xtjPauseOtherFeedVideos = function(current) {
                    var list = document.querySelectorAll('.media--video.is-feed video');
                    for (var i = 0; i < list.length; i++) {
                        var v = list[i];
                        if (v === current || v.paused) continue;
                        try { v.pause(); } catch (_) {}
                    }
                };
                if (typeof IntersectionObserver !== 'function') return;
                var io = new IntersectionObserver(function(entries) {
                    entries.forEach(function(entry) {
                        var v = entry.target;
                        if (!entry.isIntersecting && !v.paused) { try { v.pause(); } catch (_) {} }
                    });
                }, { threshold: 0.01 });
                window.__xtjObserveFeedVideos = function() {
                    var list = document.querySelectorAll('.media--video.is-feed video');
                    for (var i = 0; i < list.length; i++) { try { io.observe(list[i]); } catch (_) {} }
                };
                window.__xtjObserveFeedVideos();
            })();
            // ★ 2026-11-02：播放结束必须收回画中画状态。
            //   以前 is-expanded 加上去就再没人移除，播过一次的视频永久满宽：
            //   竖屏视频占满整屏、最后一帧被放大所以看着糊，而且停在原生控件的
            //   「重播」按钮上再点，iOS 会出现有声无画的黑屏。现在结束后回到
            //   封面态（controls 关掉、currentTime 归零），下次播放从头开始。
            document.addEventListener('ended', function(e) {
                var player = e.target;
                if (!player || player.tagName !== 'VIDEO') return;
                var wrap = player.closest && player.closest('.media--video.is-feed');
                if (!wrap) return;
                wrap.classList.remove('is-expanded');
                try { player.controls = false; } catch (_) {}
                try { player.pause(); } catch (_) {}
                try { player.currentTime = 0; } catch (_) {}
            }, true);
            // The detail dialog stops bubbling at its glass box. Delegate
            // inside its body too, without dispatching an action twice.
            var postDetailActionRoot = document.getElementById('postDetailBody');
            if (postDetailActionRoot) postDetailActionRoot.addEventListener('click', function(e) {
                handlePostActionClick(e);
                e.stopPropagation();
            });
            var feedDetailGesture = null, suppressFeedDetailUntil = 0;
            document.addEventListener('pointerdown', function(e) {
                var card = e.target.closest && e.target.closest('#feed > .post-feed-item');
                feedDetailGesture = card && e.pointerType === 'touch' ? {id:e.pointerId,x:e.clientX,y:e.clientY} : null;
            }, {passive:true});
            document.addEventListener('pointermove', function(e) {
                if (feedDetailGesture && feedDetailGesture.id === e.pointerId && Math.hypot(e.clientX-feedDetailGesture.x,e.clientY-feedDetailGesture.y)>10) suppressFeedDetailUntil=Date.now()+400;
            }, {passive:true});
            document.addEventListener('pointercancel', function() { if(feedDetailGesture)suppressFeedDetailUntil=Date.now()+400;feedDetailGesture=null; }, {passive:true});
            document.addEventListener('click', function(e) {
                var card = e.target.closest && e.target.closest('#feed > .post-feed-item');
                if (!card || Date.now()<suppressFeedDetailUntil || e.defaultPrevented || e.target.closest('button,a,input,textarea,select,video,audio,img,.actions,.comments,.inline-comment-box,.avatar,.avatar-wrap,.post-badge-stack')) return;
                if (window.getSelection && String(window.getSelection()).trim()) return;
                var post = (feedAllPosts || []).find(function(p) { return String(p.id) === card.getAttribute('data-post-id'); });
                if (canOpenFeedPostDetail(post)) window.openPostDetail(post.id);
            });
            // role="menu" 向键盘和读屏用户承诺的是方向键导航：上下键在菜单项之间移动，Home / End 跳到首尾。
            document.addEventListener('keydown', function(e) {
                if (!activePostToolsMenu || !/^(ArrowDown|ArrowUp|Home|End)$/.test(e.key)) return;
                var items = Array.prototype.filter.call(activePostToolsMenu.menu.querySelectorAll('[role="menuitem"]'), function(item) { return !item.disabled; });
                if (!items.length) return;
                e.preventDefault();
                var at = items.indexOf(document.activeElement), last = items.length - 1, next;
                if (e.key === 'Home') next = 0;
                else if (e.key === 'End') next = last;
                else if (e.key === 'ArrowDown') next = at < 0 ? 0 : (at + 1) % items.length;
                else next = at < 0 ? last : (at - 1 + items.length) % items.length;
                try { items[next].focus(); } catch (_) {}
            });
            document.addEventListener('keydown', function(e) {
                if (e.key !== 'Escape') return;
                var toolsTrigger = activePostToolsMenu && activePostToolsMenu.trigger;
                closePostToolsMenu();
                if (toolsTrigger && toolsTrigger.isConnected && typeof toolsTrigger.focus === 'function') {
                    try { toolsTrigger.focus(); } catch (_) {}
                }
            });
            // ── 帖子位置功能 ──
            var postLocationData = null;
            var postLocationRequesting = false;

            function restorePostLocationButton(btn) {
                if(btn)btn.innerHTML='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/></svg><span class="compose-tool-label">定位</span>';
            }
            window.requestPostLocation = function() {
                if (postLocationRequesting) return;
                var btn = document.getElementById('postLocationAddBtn');
                if (!btn) return;
                if (!navigator.geolocation) {
                    showToast('您的浏览器不支持定位功能');
                    return;
                }
                var locationOwner=window.currentUser;
                postLocationRequesting = true;
                btn.disabled = true;
                btn.textContent = '正在获取位置...';
                function requestPostLocationFix(options, onError) {
                    navigator.geolocation.getCurrentPosition(function(position) {
                        if(locationOwner!==window.currentUser){postLocationRequesting=false;btn.disabled=false;restorePostLocationButton(btn);return;}
                        reverseGeocodePostLocation(position.coords.latitude, position.coords.longitude, position.coords.accuracy, new Date(position.timestamp || Date.now()).toISOString(), locationOwner);
                    }, onError, options);
                }
                function finishLocationRequest(error) {
                    postLocationRequesting = false;
                    btn.disabled = false;
                    restorePostLocationButton(btn);
                    showToast(error && error.code === 1 ? '位置权限被拒绝，请在浏览器设置中允许定位' : '定位失败，请重试');
                }
                requestPostLocationFix({ enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }, function(error) {
                    if (error && error.code !== 1) {
                        // A timeout or unavailable GPS fix gets one bounded fallback request.
                        btn.textContent = '正在尝试备用定位...';
                        requestPostLocationFix({ enableHighAccuracy: false, timeout: 8000, maximumAge: 300000 }, function(fallbackError) {
                            postLocationRequesting = false;
                            btn.disabled = false;
                            restorePostLocationButton(btn);
                            showToast('定位失败，请重试');
                        });
                        return;
                    }
                    finishLocationRequest(error);
                    return;
                });
            };

            async function reverseGeocodePostLocation(lat, lng, accuracy, capturedAt, owner) {
                var btn = document.getElementById('postLocationAddBtn');
                try {
                    if(owner!==window.currentUser) return;
                    var resp = await window.xtjProtectedFetch('/api/location/reverse', {
                        method: 'POST',
                        body: JSON.stringify({ latitude: lat, longitude: lng, accuracy: Number.isFinite(Number(accuracy)) ? Number(accuracy) : null, captured_at: capturedAt, capture_id: "post_"+Date.now().toString(36)+"_"+Math.random().toString(36).slice(2) })
                    });
                    if(owner!==window.currentUser) return;
                    var data = await resp.json().catch(function() { return {}; });
                    if (!resp.ok || !data.ok) {
                        showToast('地址解析失败: ' + (data.error || '请重试'));
                        postLocationRequesting = false;
                        if (btn) { btn.disabled = false; restorePostLocationButton(btn); }
                        return;
                    }
                    data.accuracy = Number(accuracy) || null;
                    showPostLocationOptions(data);
                } catch (e) {
                    if(owner!==window.currentUser)return;
                    showToast('地址解析失败，请检查网络');
                    postLocationRequesting = false;
                    if (btn) { btn.disabled = false; restorePostLocationButton(btn); }
                } finally {postLocationRequesting=false;if(btn){btn.disabled=false;restorePostLocationButton(btn);}}
            }

            function showPostLocationOptions(geoData) {
                var panel = document.getElementById('postLocationPanel');
                var optionsEl = document.getElementById('postLocationOptions');
                if (!panel || !optionsEl) return;
                optionsEl.innerHTML = '';
                var options = (geoData.options || []).slice(0, 10);
                if (options.length === 0) {
                    if (geoData.address) options.push({ level: 'address', name: geoData.address, province: geoData.province, city: geoData.city, district: geoData.district });
                    if (geoData.province && geoData.city) {
                        options.push({ level: 'city', name: geoData.province + geoData.city, province: geoData.province, city: geoData.city });
                    }
                    if (geoData.city && geoData.district) {
                        options.push({ level: 'district', name: geoData.city + geoData.district, province: geoData.province, city: geoData.city, district: geoData.district });
                    }
                }
                for (var i = 0; i < options.length; i++) {
                    var opt = options[i];
                    var optEl = document.createElement('div');
                    optEl.className = 'post-location-option';
                    optEl.textContent = opt.name;
                    optEl.setAttribute('role', 'button');
                    optEl.setAttribute('tabindex', '0');
                    (function(option) {
                        optEl.addEventListener('click', function() { selectPostLocationOption(option); });
                        optEl.addEventListener('keydown', function(e) {
                            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPostLocationOption(option); }
                        });
                    })(opt);
                    optionsEl.appendChild(optEl);
                }
                panel.style.display = 'block';
                var addRow = document.getElementById('postLocationAddRow');
                if (addRow) addRow.style.display = 'none';
                postLocationRequesting = false;
                var btn = document.getElementById('postLocationAddBtn');
                if (btn) { btn.disabled = false; restorePostLocationButton(btn); }
            }

            window.selectPostLocationOption = function(option) {
                var panel = document.getElementById('postLocationPanel');
                var addRow = document.getElementById('postLocationAddRow');
                var preview = document.getElementById('postLocationPreview');
                var nameEl = document.getElementById('postLocationName');
                if (panel) panel.style.display = 'none';
                if (option && option.name) {
                    postLocationData = {
                        name: option.name,
                        province: option.province || '',
                        city: option.city || '',
                        district: option.district || '',
                        level: option.level || ''
                    };
                    if (nameEl) nameEl.textContent = option.name;
                    if (preview) preview.style.display = 'flex';
                    if (addRow) addRow.style.display = 'none';
                } else {
                    postLocationData = null;
                    if (preview) preview.style.display = 'none';
                    if (addRow) addRow.style.display = 'block';
                }
            };

            window.removePostLocation = function() {
                postLocationData = null;
                var preview = document.getElementById('postLocationPreview');
                var addRow = document.getElementById('postLocationAddRow');
                if (preview) preview.style.display = 'none';
                if (addRow) addRow.style.display = 'block';
            };

            function resetPostLocation() {
                postLocationData = null;
                postLocationRequesting = false;
                var panel = document.getElementById('postLocationPanel');
                var preview = document.getElementById('postLocationPreview');
                var addRow = document.getElementById('postLocationAddRow');
                var btn = document.getElementById('postLocationAddBtn');
                if (panel) panel.style.display = 'none';
                if (preview) preview.style.display = 'none';
                if (addRow) addRow.style.display = 'block';
                if (btn) { btn.disabled = false; restorePostLocationButton(btn); }
            }

            var postPublishFlight = null;
            var activePostUploadFlights = new Set();
            function postPublishIdentityCurrent(flight) {
                return !!flight && flight.owner === currentUser && flight.epoch === _authStateEpoch && postPublishFlight === flight;
            }
            function assertPostPublishIdentity(flight) {
                if (!postPublishIdentityCurrent(flight)) { var error = new Error('账号已切换，发布已停止'); error.code = 'identity_changed'; throw error; }
            }
            function restorePostPublishButton(flight) {
                if (flight.progress) flight.progress.cancel();
                var btn = flight.button;
                btn.disabled = false; btn.classList.remove('is-loading'); btn.setAttribute('aria-busy', 'false');
                if (window.XTJHaptics && typeof window.XTJHaptics.setButtonHtml === 'function') window.XTJHaptics.setButtonHtml(btn, flight.markup || '<span>发动态</span>');
                else btn.innerHTML = flight.markup || '<span>发动态</span>';
                delete btn._composeMarkup; delete btn.dataset.originalText;
            }
            function pendingPostMediaKey(owner) { return 'xtj_post_media_pending_' + encodeURIComponent(owner); }
            // 发布请求键由「草稿内容 + 草稿编号」决定：同一份草稿失败重试时编号不变（服务端据此认出重试，
            // 丢了响应也不会发两条）；发布成功后编号作废，下一次哪怕文字和附件完全相同也是一条新帖。
            var postDraftNonce = '';
            function postRequestKeyFor(owner, text, files, visibility, location) {
                if (!postDraftNonce) postDraftNonce = Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
                var seed = [postDraftNonce, String(owner || ''), String(text || ''), (files || []).map(function(file) { return file.name + ':' + file.size + ':' + (file.lastModified || 0); }).join('|'), String(visibility || ''), location ? JSON.stringify(location) : ''].join('\u0000');
                var h1 = 2166136261, h2 = 0;
                for (var i = 0; i < seed.length; i++) {
                    var code = seed.charCodeAt(i);
                    h1 ^= code; h1 = Math.imul(h1, 16777619);
                    h2 = (Math.imul(h2, 31) + code) | 0;
                }
                return 'post_req_' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
            }
            var postUploadCache = new Map();
            function readPendingPostMedia(owner) {
                try { var rows = JSON.parse(window.safeStorage.get(pendingPostMediaKey(owner)) || '[]'); return Array.isArray(rows) ? rows : []; } catch (_) { return []; }
            }
            function rememberPendingPostMedia(owner, path, uploadId, keepForRetry, extraPaths) {
                var rows = readPendingPostMedia(owner).filter(function(row) { return row.storage_path !== path; });
                var entry = { storage_path: path, upload_id: uploadId, keep_for_retry: !!keepForRetry, created_at: Date.now() };
                // 缩略图/视频封面不在上传登记表里：把它们的路径跟原图记在一起，放弃发布时才清得掉。
                if (Array.isArray(extraPaths) && extraPaths.length) entry.extra_paths = extraPaths.slice(0, 2);
                rows.push(entry);
                try { window.safeStorage.set(pendingPostMediaKey(owner), JSON.stringify(rows)); } catch (_) {}
            }
            function forgetPendingPostMedia(owner, path) {
                try { window.safeStorage.set(pendingPostMediaKey(owner), JSON.stringify(readPendingPostMedia(owner).filter(function(row) { return row.storage_path !== path; }))); } catch (_) {}
            }
            async function cleanupPendingPostMedia(identity, path, uploadId, extraPaths) {
                // Never use a new account to clean an old upload; the server's registry handles abandoned sessions.
                if (identity.owner !== currentUser || identity.epoch !== _authStateEpoch) return;
                try {
                    var response = await window.xtjProtectedFetch('/api/post/media/cleanup', { method: 'POST', authOwner: identity.owner, authEpoch: identity.epoch, body: JSON.stringify(Array.isArray(extraPaths) && extraPaths.length ? { storage_path: path, upload_id: uploadId, extra_paths: extraPaths.slice(0, 2) } : { storage_path: path, upload_id: uploadId }) });
                    var result = await response.json().catch(function() { return {}; });
                    if (identity.owner !== currentUser || identity.epoch !== _authStateEpoch) return;
                    if ((response.ok && result.ok) || response.status === 400 || response.status === 403 || response.status === 404) {
                        forgetPendingPostMedia(identity.owner, path);
                    }
                } catch (error) { console.warn('[post-publish] orphan cleanup failed', error); }
            }
            document.addEventListener('visibilitychange', function() {
                if (document.hidden || !currentUser) return;
                retryPendingPostMedia();
            });
            function retryPendingPostMedia() {
                var identity = { owner: currentUser, epoch: _authStateEpoch };
                if (!identity.owner) return;
                var now = Date.now();
                readPendingPostMedia(identity.owner).forEach(function(row) {
                    if (!row || !row.storage_path) return;
                    if (row.created_at && (now - row.created_at > 48 * 3600 * 1000)) {
                        forgetPendingPostMedia(identity.owner, row.storage_path);
                        return;
                    }
                    if (row.keep_for_retry && (!row.created_at || (now - row.created_at < 900000))) return;
                    if (Array.from(activePostUploadFlights).some(function(flight) { return flight.owner === identity.owner; })) return;
                    cleanupPendingPostMedia(identity, row.storage_path, row.upload_id, row.extra_paths);
                });
            }
            window.addEventListener('auth-ready', function() {
                if (postPublishFlight && (postPublishFlight.owner !== currentUser || postPublishFlight.epoch !== _authStateEpoch)) {
                    var old = postPublishFlight; postPublishFlight = null; restorePostPublishButton(old);
                }
                retryPendingPostMedia();
            });

            async function readPostImageDimensions(file) {
                var preview = window.XtjPostComposerMedia && window.XtjPostComposerMedia.imageDimensions(file);
                if (preview && preview.width <= 20000 && preview.height <= 20000) return preview;
                var url = URL.createObjectURL(file);
                try {
                    return await new Promise(function(resolve) {
                        var img = new Image(), finished = false;
                        var timer = setTimeout(function() { finish({ width: null, height: null }); }, 8000);
                        function finish(value) { if (finished) return; finished = true; clearTimeout(timer); img.onload = img.onerror = null; resolve(value); }
                        img.onload = function() { finish(img.naturalWidth > 0 && img.naturalHeight > 0 && img.naturalWidth <= 20000 && img.naturalHeight <= 20000
                            ? { width: img.naturalWidth, height: img.naturalHeight } : { width: null, height: null }); };
                        img.onerror = function() { finish({ width: null, height: null }); }; img.src = url;
                    });
                } finally { URL.revokeObjectURL(url); }
            }

            window.doPublish = async function () {
                var ev = window.event;
                function cancelInvalidTap() { if (ev && typeof ev.preventDefault === 'function') ev.preventDefault(); }
                if (!currentUser) {
                    cancelInvalidTap();
                    if (typeof window.openAuthModal === 'function') window.openAuthModal('login');
                    showToast("请先登录");
                    return;
                }
                var btn = document.getElementById("pubBtn");
                if (!btn || btn.disabled || btn.getAttribute('aria-busy') === 'true') { cancelInvalidTap(); return; }
                if (isUserMuted()) { cancelInvalidTap(); showToast("您已被禁言，无法发布内容"); return; }
                // ★ 2026-09-27 修复（审计 P13-①：取 DOM 值无判空）：
                //   此前直接 `document.getElementById("postInp").value`，元素缺失时抛
                //   TypeError（整段中断）。这里改为判空后安全取值，缺失时给出提示并返回。
                var postInpEl = document.getElementById("postInp");
                var fileInpEl = document.getElementById("fileInp");
                if (!postInpEl) { cancelInvalidTap(); showToast("发布框未就绪，请刷新后重试"); return; }
                var content = postInpEl.value.trim();
                var submittedText = postInpEl.value;
                var submittedMediaVersion = window.XtjPostComposerMedia && window.XtjPostComposerMedia.getVersion();
                var selectedPostMedia = window.XtjPostComposerMedia ? window.XtjPostComposerMedia.getFiles() : Array.from((fileInpEl && fileInpEl.files) || []);
                try { if (window.XtjPostMedia) window.XtjPostMedia.validateSelection(selectedPostMedia); }
                catch (selectionError) { cancelInvalidTap(); showToast(selectionError.message); return; }
                var file = selectedPostMedia[0] || null;
                var visibilityEl = document.getElementById("postVisibility");
                var rawVis = visibilityEl ? visibilityEl.value : "public";
                var visibilityMode = (rawVis === 'allow_list' || rawVis === 'deny_list' || rawVis === 'private') ? rawVis : 'public';
                var visibilityUsers = (visibilityMode === 'allow_list' || visibilityMode === 'deny_list')
                    ? (Array.isArray(composerVisibilityState.users) ? composerVisibilityState.users.slice() : [])
                    : [];
                if ((visibilityMode === 'allow_list' || visibilityMode === 'deny_list') && !visibilityUsers.length) {
                    cancelInvalidTap();
                    showToast("请先选择指定用户");
                    if (typeof openComposerVisibilityPicker === 'function') openComposerVisibilityPicker(visibilityMode);
                    return;
                }
                var visibility = (visibilityMode === 'allow_list' || visibilityMode === 'deny_list') ? 'unlisted' : visibilityMode;
                if (!content && !file) { cancelInvalidTap(); showToast("请输入帖子内容"); return; }
                if (content.length > 2000) { cancelInvalidTap(); showToast("内容不能超过2000字"); return; }
                var maxFileSize = 50 * 1024 * 1024;
                if (file && file.size > maxFileSize) { cancelInvalidTap(); showToast("文件大小不能超过50MB"); return; }
                if (file) {
                    var allowedTypes = ['image/','video/','audio/'];
                    var publishType = window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(file) : String(file.type || '');
                    var typeOk = allowedTypes.some(function(t) { return publishType.startsWith(t); });
                    if (!typeOk) { cancelInvalidTap(); showToast("不支持的文件类型，仅支持图片、视频、音频"); return; }
                }
                var flight = { owner: currentUser, epoch: _authStateEpoch, button: btn, markup: btn.innerHTML, cancelled: false, optimisticCard: null };
                postPublishFlight = flight;
                activePostUploadFlights.add(flight);
                var publishLocation = postLocationData ? Object.assign({}, postLocationData) : null;
                var requestKey = postRequestKeyFor(flight.owner, submittedText, selectedPostMedia, visibilityMode + ':' + visibilityUsers.join(','), publishLocation);
                var cachedUpload = postUploadCache.get(requestKey);
                var reusedUpload = false;
                btn.disabled = true;
                btn.classList.add('is-loading');
                btn.setAttribute('aria-busy', 'true');
                btn.dataset.originalText = btn.textContent;btn._composeMarkup=btn.innerHTML;
                if (window.XTJHaptics && typeof window.XTJHaptics.setButtonHtml === 'function') window.XTJHaptics.setButtonHtml(btn, '<span>发布中</span>');
                else btn.innerHTML = '<span>发布中</span>';
                if (window.XtjPostPublishProgress) flight.progress = window.XtjPostPublishProgress.begin(btn, selectedPostMedia, function() { return !flight.cancelled && postPublishIdentityCurrent(flight); });
                var cancelBtn = document.getElementById('pubCancelBtn');
                if (cancelBtn) {
                    cancelBtn.hidden = false;
                    cancelBtn.onclick = function() {
                        if (flight.cancelled) return;
                        flight.cancelled = true;
                        if (flight.progress && typeof flight.progress.cancel === 'function') {
                            try { flight.progress.cancel(); } catch (_) {}
                        }
                        removeOptimisticPublishCard(flight);
                        cancelBtn.hidden = true;
                        if (window.XTJHaptics) window.XTJHaptics.play('selection');
                        showToast('已取消发布，草稿已保留');
                    };
                }
                flight.optimisticCard = insertOptimisticPublishCard(flight.owner, content, selectedPostMedia);
                var uploadedPath = '', mediaUploadId = '', uploadedMedia = [], posterUrl = '', thumbUrls = [];
                try {
                    var media_url = "";
                    var media_type = "";
                    var attachments = [];
                    if (file && window.XtjPostMedia) {
                        if (cachedUpload) {
                            media_url = cachedUpload.media_url;
                            media_type = cachedUpload.media_type;
                            attachments = cachedUpload.attachments.slice();
                            uploadedPath = cachedUpload.uploadedPath;
                            mediaUploadId = cachedUpload.mediaUploadId;
                            uploadedMedia = cachedUpload.uploadedMedia.slice();
                            posterUrl = cachedUpload.posterUrl || '';
                            thumbUrls = (cachedUpload.thumbs || []).slice();
                            reusedUpload = true;
                        } else {
                            if (window.XtjPostComposerMedia && typeof window.XtjPostComposerMedia.ready === 'function') {
                                try {
                                    await Promise.race([
                                        window.XtjPostComposerMedia.ready(),
                                        new Promise(function(resolve) { setTimeout(resolve, 3000); })
                                    ]);
                                } catch (_) {}
                            }
                            var uploaded = await window.XtjPostMedia.mapUploads(selectedPostMedia, async function(selectedFile, position) {
                                if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                                assertPostPublishIdentity(flight);
                                var path = buildStorageUploadPath('posts', selectedFile.name), uploadId = safeRandomUuid();
                                var pending = { storage_path: path, upload_id: uploadId };
                                uploadedMedia.push(pending);
                                rememberPendingPostMedia(flight.owner, path, uploadId);
                                var prepareResponse = await window.xtjProtectedFetch('/api/post/media/prepare', { method: 'POST', authOwner: flight.owner, authEpoch: flight.epoch, body: JSON.stringify(pending) });
                                var prepared = await prepareResponse.json();
                                if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                                assertPostPublishIdentity(flight);
                                if (!prepareResponse.ok || !prepared.ok || prepared.storage_path !== path) throw new Error(prepared.error || '上传准备失败');
                                // ★ 2026-12-14 提速：原图上传与 480px 缩略图上传并行执行（Promise.all），
                                //   多图发布不再每张串行等待两次往返。
                                var selectedType = window.XtjPostMedia && window.XtjPostMedia.effectiveType ? window.XtjPostMedia.effectiveType(selectedFile) : String(selectedFile.type || '');
                                var thumbFile = window.XtjPostComposerMedia && typeof window.XtjPostComposerMedia.thumbFile === 'function' ? window.XtjPostComposerMedia.thumbFile(selectedFile) : null;
                                var thumbPath = '';
                                if (thumbFile) {
                                    thumbPath = 'posts/thumb_' + safeRandomUuid().replace(/-/g, '') + '.jpg';
                                    pending.extra_paths = [thumbPath];
                                    rememberPendingPostMedia(flight.owner, path, uploadId, false, pending.extra_paths);
                                }
                                var originalUploadTask = (async function() {
                                    var viaOss = await uploadPostObjectToOss(path, selectedFile, selectedType, { owner: flight.owner, epoch: flight.epoch, progress: flight.progress });
                                    if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                                    assertPostPublishIdentity(flight);
                                    var uploadRes;
                                    if (viaOss.ok) {
                                        uploadRes = { error: null };
                                        if (flight.progress && typeof flight.progress.uploaded === 'function') flight.progress.uploaded(position, selectedFile);
                                    } else {
                                        uploadRes = flight.progress ? await flight.progress.upload(sb, path, selectedFile, position) : await sb.storage.from('uploads').upload(path, selectedFile, { upsert: false, cacheControl: '31536000' });
                                    }
                                    if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                                    assertPostPublishIdentity(flight);
                                    if (uploadRes.error) throw uploadRes.error;
                                    updateOptimisticPublishProgress(flight, Math.min(88, Math.round(((position + 1) / Math.max(1, selectedPostMedia.length)) * 85)));
                                    return viaOss;
                                })();
                                var thumbUploadTask = (async function() {
                                    if (!thumbFile || !thumbPath) return '';
                                    var thumbViaOss = await uploadPostObjectToOss(thumbPath, thumbFile, 'image/jpeg', { owner: flight.owner, epoch: flight.epoch });
                                    if (thumbViaOss.ok) return thumbViaOss.url;
                                    var thumbUpload = await sb.storage.from('uploads').upload(thumbPath, thumbFile, { upsert: false, cacheControl: '31536000' })
                                        .catch(function () { return { error: true }; });
                                    if (flight.cancelled) return '';
                                    assertPostPublishIdentity(flight);
                                    if (!thumbUpload.error) return (window.API_BASE || '').replace(/\/$/, '') + '/api/uploads/media?path=' + encodeURIComponent(thumbPath);
                                    return '';
                                })();
                                var dimsTask = String(selectedType || selectedFile.type || '').startsWith('image/') ? readPostImageDimensions(selectedFile) : Promise.resolve({});
                                var parallelDone = await Promise.all([originalUploadTask, thumbUploadTask, dimsTask]);
                                var viaOss = parallelDone[0];
                                var thumbUrl = parallelDone[1] || '';
                                var dimensions = parallelDone[2] || {};
                                if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                                assertPostPublishIdentity(flight);
                                thumbUrls[position] = thumbUrl || null;
                                var uploadedItem = Object.assign({}, pending, dimensions, { position: position, media_type: String(selectedType || '').split('/')[0],
                                    media_url: viaOss.ok ? viaOss.url : sb.storage.from('uploads').getPublicUrl(path).data.publicUrl, thumb_url: thumbUrl, file_size: selectedFile.size });
                                // extra_paths 只用于放弃发布时的清理，不属于要提交给服务端的附件字段。
                                delete uploadedItem.extra_paths;
                                return uploadedItem;
                            }, 3);
                            media_url = uploaded[0].media_url;
                            media_type = uploaded.length > 1 ? 'album' : uploaded[0].media_type;
                            if (media_type === 'album' || media_type === 'image') attachments = uploaded;
                            else { uploadedPath = uploaded[0].storage_path; mediaUploadId = uploaded[0].upload_id; }
                            // 视频封面：单独上传成一张图片，但**绝对不能**放进 attachments。
                            if (media_type === 'video' && window.XtjPostComposerMedia && typeof window.XtjPostComposerMedia.posterFile === 'function') {
                                var posterFile = null;
                                try { posterFile = window.XtjPostComposerMedia.posterFile(selectedPostMedia[0]); } catch (_) { posterFile = null; }
                                if (posterFile && posterFile.size > 0 && posterFile.size <= window.XtjPostMedia.MAX_POST_FILE_BYTES) {
                                    var posterPath = buildStorageUploadPath('posters', posterFile.name);
                                    if (uploadedMedia[0]) {
                                        uploadedMedia[0].extra_paths = (uploadedMedia[0].extra_paths || []).concat(posterPath).slice(0, 2);
                                        rememberPendingPostMedia(flight.owner, uploadedMedia[0].storage_path, uploadedMedia[0].upload_id, false, uploadedMedia[0].extra_paths);
                                    }
                                    var posterViaOss = await uploadPostObjectToOss(posterPath, posterFile, posterFile.type || 'image/jpeg', { owner: flight.owner, epoch: flight.epoch, progress: flight.progress });
                                    if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                                    assertPostPublishIdentity(flight);
                                    if (posterViaOss.ok) {
                                        posterUrl = posterViaOss.url;
                                    } else {
                                        var posterUpload = await sb.storage.from('uploads').upload(posterPath, posterFile, { upsert: false, cacheControl: '31536000' })
                                            .catch(function () { return { error: true }; });
                                        assertPostPublishIdentity(flight);
                                        if (!posterUpload.error) posterUrl = sb.storage.from('uploads').getPublicUrl(posterPath).data.publicUrl;
                                    }
                                }
                            }
                            postUploadCache.set(requestKey, {
                                media_url: media_url,
                                media_type: media_type,
                                attachments: attachments.slice(),
                                uploadedPath: uploadedPath,
                                mediaUploadId: mediaUploadId,
                                uploadedMedia: uploadedMedia.slice(),
                                posterUrl: posterUrl || '',
                                thumbs: thumbUrls.slice()
                            });
                        }
                    } else if (file) {
                        throw new Error('附件模块未加载，请刷新后重试');
                    }
                    if (flight.cancelled) throw Object.assign(new Error('已取消'), { name: 'AbortError', cancelled: true });
                    var plainText = content.slice(0, 2000);
                    var metadata = collectPostMetadata ? collectPostMetadata(visibility, {
                        location: publishLocation,
                        poster_url: posterUrl || '',
                        thumbs: thumbUrls,
                        visibility_mode: visibilityMode,
                        visibility_users: visibilityUsers
                    }) : { visibility: visibility || "public" };
                    var contentPayload = buildPostContentPayload(plainText, metadata);
                    var payload = {
                        user_name: flight.owner,
                        content: contentPayload,
                        media_url: media_url,
                        media_type: media_type || null,
                        actor_key: requestKey,
                        visibility: metadata.visibility,
                        visibility_mode: visibilityMode,
                        visibility_users: visibilityUsers,
                        is_pinned: false,
                        pinned_at: null,
                        updated_at: null,
                        location: publishLocation,
                        media_upload_id: mediaUploadId || null,
                        media_storage_path: uploadedPath || null,
                        attachments: attachments.length ? attachments : null
                    };
                    assertPostPublishIdentity(flight);
                    if (flight.progress) flight.progress.saving();
                    updateOptimisticPublishProgress(flight, 95);
                    var insertRes = await insertPostRecord(payload, contentPayload, flight);
                    assertPostPublishIdentity(flight);
                    if (!insertRes.ok) {
                        var ambiguousFailure = !insertRes.status || insertRes.status >= 500;
                        if (ambiguousFailure) {
                            uploadedMedia.forEach(function(item) { rememberPendingPostMedia(flight.owner, item.storage_path, item.upload_id, true, item.extra_paths); });
                            assertPostPublishIdentity(flight);
                            showToast("发布结果未确认，请重试；不会重复发布");
                            return;
                        }
                        postUploadCache.delete(requestKey);
                        await Promise.all(uploadedMedia.map(function(item) { return cleanupPendingPostMedia(flight, item.storage_path, item.upload_id, item.extra_paths); }));
                        assertPostPublishIdentity(flight);
                        showToast("发布失败: " + ((insertRes.error && insertRes.error.message) || "未知错误"));
                        return;
                    }
                    if (insertRes.duplicate && !reusedUpload && uploadedMedia.length) {
                        await Promise.all(uploadedMedia.map(function(item) { return cleanupPendingPostMedia(flight, item.storage_path, item.upload_id, item.extra_paths); }));
                        uploadedMedia = [];
                    }
                    postUploadCache.delete(requestKey);
                    postDraftNonce = '';
                    uploadedMedia.forEach(function(item) { forgetPendingPostMedia(flight.owner, item.storage_path); });
                    if (flight.progress) flight.progress.confirmed();
                    uploadedMedia = [];
                    uploadedPath = '';
                    assertPostPublishIdentity(flight);
                    touchUserSession(false);
                    if (window.XtjPostOriginals) window.XtjPostOriginals.prepare(selectedPostMedia, insertRes.data);
                    var publishMotion = window.XtjPostPublishMotion && window.XtjPostPublishMotion.capture(selectedPostMedia, plainText, function() { return currentUser === flight.owner && _authStateEpoch === flight.epoch; });
                    var textUnchanged = postInpEl.value === submittedText;
                    if (textUnchanged) {
                        postInpEl.value = '';
                        if (typeof clearSavedPostDraft === 'function') clearSavedPostDraft(flight.owner);
                        if (typeof syncComposerInputUi === 'function') syncComposerInputUi();
                    }
                    var mediaUnchanged = window.XtjPostComposerMedia
                        ? window.XtjPostComposerMedia.getVersion() === submittedMediaVersion
                        : selectedPostMedia.every(function(item,index) { return fileInpEl && fileInpEl.files[index] === item; }) && (!fileInpEl || fileInpEl.files.length === selectedPostMedia.length);
                    if (mediaUnchanged) {
                        if (fileInpEl) fileInpEl.value = '';
                        if (window.XtjPostComposerMedia) window.XtjPostComposerMedia.clear();
                        if (typeof window.resetPostPreview === 'function') window.resetPostPreview();
                    }
                    if (textUnchanged && visibilityEl && visibilityEl.value === rawVis) {
                        visibilityEl.value = window.__xtjDefaultPostVisibility || 'public';
                        if (typeof resetComposerVisibilityState === 'function') resetComposerVisibilityState();
                    }
                    if (textUnchanged && JSON.stringify(postLocationData || null) === JSON.stringify(publishLocation)) resetPostLocation();
                    if (typeof dismissDeletedPostReeditBanner === 'function') dismissDeletedPostReeditBanner();
                    removeOptimisticPublishCard(flight);
                    showToast(insertRes.fallback ? "发布成功，已兼容旧数据结构" : "发布成功");
                    if (window.XTJHaptics) window.XTJHaptics.play('success');
                    if (!insertPublishedPostIntoFeed(insertRes.data, !!publishMotion)) {
                        invalidateFeedCaches();
                        await loadFeed(true);
                        assertPostPublishIdentity(flight);
                    } else {
                        writeFeedCacheSnapshot();
                        clearEarlyFeedCacheV1();
                    }
                    if (publishMotion) window.XtjPostPublishMotion.play(publishMotion, findBySafePostSelector(insertRes.data && insertRes.data.id));
                    if (insertRes.data && insertRes.data.id) {
                        schedulePublishedPostIpRefresh(insertRes.data.id);
                    }
                    loadProfileActivity(true).catch(function() {});
                } catch (e) {
                    if (publishMotion && window.XtjPostPublishMotion && window.XtjPostPublishMotion.stop) {
                        try { window.XtjPostPublishMotion.stop(publishMotion); } catch (_) {}
                    }
                    removeOptimisticPublishCard(flight);
                    postUploadCache.delete(requestKey);
                    await Promise.all(uploadedMedia.map(function(item) { return cleanupPendingPostMedia(flight, item.storage_path, item.upload_id, item.extra_paths); }));
                    if (!flight.cancelled && postPublishIdentityCurrent(flight)) showToast("发布失败: " + (e.message || "网络错误"));
                } finally {
                    removeOptimisticPublishCard(flight);
                    if (cancelBtn) { cancelBtn.hidden = true; cancelBtn.onclick = null; }
                    activePostUploadFlights.delete(flight);
                    if (!postPublishIdentityCurrent(flight) && currentUser === flight.owner) retryPendingPostMedia();
                    if (postPublishFlight === flight) {
                        postPublishFlight = null;
                        restorePostPublishButton(flight);
                    }
                }
            };

            // ── 发帖体验增强：4 档可见范围 / 草稿自动保存 / 字数统计 / 拖拽粘贴 / 折叠输入 / 乐观发布卡片 ──
            var composerVisibilityState = { mode: 'public', users: [] };
            var POST_DRAFT_STORAGE_PREFIX = 'xtj_post_draft_v1:';
            var POST_REEDIT_WINDOW_MS = 30 * 60 * 1000;
            var lastDeletedPostReeditSnapshot = null;

            function updateComposerVisibilityUsersPill() {
                var sel = document.getElementById('postVisibility');
                var btn = document.getElementById('postVisibilityUsersBtn');
                var mode = sel ? String(sel.value || 'public') : composerVisibilityState.mode;
                composerVisibilityState.mode = mode;
                if (!btn) return;
                if (mode === 'allow_list' || mode === 'deny_list') {
                    var cnt = composerVisibilityState.users.length;
                    btn.hidden = false;
                    btn.textContent = cnt > 0
                        ? ((mode === 'allow_list' ? '可见 ' : '屏蔽 ') + cnt + ' 人 · 修改')
                        : (mode === 'allow_list' ? '选择可见用户' : '选择屏蔽用户');
                } else {
                    btn.hidden = true;
                    btn.textContent = '';
                }
            }

            function resetComposerVisibilityState() {
                var sel = document.getElementById('postVisibility');
                var mode = (sel && sel.value) ? String(sel.value) : (window.__xtjDefaultPostVisibility || 'public');
                composerVisibilityState = { mode: mode, users: [] };
                updateComposerVisibilityUsersPill();
            }

            function openComposerVisibilityPicker(mode) {
                var targetMode = (mode === 'deny_list') ? 'deny_list' : 'allow_list';
                return new Promise(function(resolve) {
                    if (!window.currentUser) { showToast('请先登录'); resolve(null); return; }
                    var existing = document.getElementById('postComposerVisPickerModal');
                    if (existing) existing.remove();
                    var selectedSet = new Set(Array.isArray(composerVisibilityState.users) ? composerVisibilityState.users : []);
                    var allUsers = [];
                    var loading = true;
                    var serverSearchUsers = null;
                    var searchTimer = null;
                    var searchSeq = 0;

                    var overlay = document.createElement('div');
                    overlay.id = 'postComposerVisPickerModal';
                    overlay.className = 'post-vis-overlay active';
                    overlay.innerHTML =
                        '<div class="post-vis-dialog" role="dialog" aria-modal="true" aria-labelledby="postComposerVisTitle">' +
                            '<div class="post-vis-head">' +
                                '<div class="post-vis-title-group">' +
                                    '<h3 id="postComposerVisTitle">' + (targetMode === 'allow_list' ? '选择可见用户' : '选择屏蔽用户') + '</h3>' +
                                    '<p class="post-vis-sub">' + (targetMode === 'allow_list' ? '仅选中的用户与自己可以看到这条动态' : '选中的用户将无法看到这条动态') + '</p>' +
                                '</div>' +
                                '<button type="button" class="post-vis-close" aria-label="关闭">×</button>' +
                            '</div>' +
                            '<div class="post-vis-picker">' +
                                '<div class="post-vis-picker-head">' +
                                    '<span class="post-vis-picker-title">选择站内用户</span>' +
                                    '<span class="post-vis-picker-count">已选 0 人</span>' +
                                '</div>' +
                                '<div class="post-vis-search-wrap">' +
                                    '<input type="search" class="post-vis-search" placeholder="搜索站内用户名…" autocomplete="off" aria-label="搜索用户">' +
                                '</div>' +
                                '<div class="post-vis-chips"></div>' +
                                '<div class="post-vis-user-list" role="listbox" aria-multiselectable="true"></div>' +
                            '</div>' +
                            '<div class="post-vis-actions">' +
                                '<button type="button" class="post-vis-cancel">取消</button>' +
                                '<button type="button" class="post-vis-save">确定</button>' +
                            '</div>' +
                        '</div>';

                    var countEl = overlay.querySelector('.post-vis-picker-count');
                    var searchInput = overlay.querySelector('.post-vis-search');
                    var chipsEl = overlay.querySelector('.post-vis-chips');
                    var userListEl = overlay.querySelector('.post-vis-user-list');

                    function renderChips() {
                        var list = Array.from(selectedSet);
                        countEl.textContent = '已选 ' + list.length + ' 人';
                        chipsEl.hidden = !list.length;
                        chipsEl.innerHTML = list.map(function(u) {
                            return '<span class="post-vis-chip"><span>' + escapeHtml(u) + '</span><button type="button" class="post-vis-chip-rm" data-rm="' + escapeHtml(u) + '" aria-label="移除">×</button></span>';
                        }).join('');
                    }

                    function renderList() {
                        if (loading) {
                            userListEl.innerHTML = '<div class="post-vis-empty">正在加载用户列表…</div>';
                            return;
                        }
                        var q = String(searchInput.value || '').trim().toLowerCase();
                        var source = (q && Array.isArray(serverSearchUsers)) ? serverSearchUsers : allUsers;
                        var merged = source.slice();
                        selectedSet.forEach(function(u) { if (merged.indexOf(u) < 0) merged.unshift(u); });
                        var filtered = q ? merged.filter(function(u) { return u.toLowerCase().indexOf(q) >= 0; }) : merged;
                        if (!filtered.length) {
                            userListEl.innerHTML = '<div class="post-vis-empty">' + (q ? '没有找到匹配的用户' : '暂无可选用户') + '</div>';
                            return;
                        }
                        userListEl.innerHTML = filtered.map(function(u) {
                            var checked = selectedSet.has(u);
                            return '<button type="button" class="post-vis-user-row' + (checked ? ' selected' : '') + '" data-user="' + escapeHtml(u) + '" role="option" aria-selected="' + (checked ? 'true' : 'false') + '">' +
                                '<span class="post-vis-user-name">' + escapeHtml(u) + '</span>' +
                                '<span class="post-vis-user-check">' + (checked ? '✓' : '') + '</span>' +
                            '</button>';
                        }).join('');
                    }

                    function finish(result) {
                        if (searchTimer) clearTimeout(searchTimer);
                        document.removeEventListener('keydown', onKey);
                        overlay.remove();
                        resolve(result);
                    }
                    function onKey(e) { if (e.key === 'Escape') finish(null); }
                    document.addEventListener('keydown', onKey);

                    overlay.addEventListener('click', function(e) {
                        if (e.target === overlay || e.target.closest('.post-vis-close') || e.target.closest('.post-vis-cancel')) {
                            finish(null);
                            return;
                        }
                        var rm = e.target.closest('[data-rm]');
                        if (rm) {
                            selectedSet.delete(rm.getAttribute('data-rm'));
                            renderChips();
                            renderList();
                            return;
                        }
                        var row = e.target.closest('[data-user]');
                        if (row) {
                            var uname = row.getAttribute('data-user');
                            if (selectedSet.has(uname)) selectedSet.delete(uname);
                            else if (selectedSet.size >= 50) { showToast('最多选择 50 位用户'); return; }
                            else selectedSet.add(uname);
                            renderChips();
                            renderList();
                            return;
                        }
                        if (e.target.closest('.post-vis-save')) {
                            var out = Array.from(selectedSet);
                            if (!out.length) {
                                showToast(targetMode === 'allow_list' ? '请至少选择 1 位可见用户' : '请至少选择 1 位屏蔽用户');
                                return;
                            }
                            composerVisibilityState.mode = targetMode;
                            composerVisibilityState.users = out;
                            updateComposerVisibilityUsersPill();
                            finish(out);
                        }
                    });

                    searchInput.addEventListener('input', function() {
                        renderList();
                        var q = String(searchInput.value || '').trim();
                        if (searchTimer) clearTimeout(searchTimer);
                        if (!q) { serverSearchUsers = null; renderList(); return; }
                        searchTimer = setTimeout(async function() {
                            var seq = ++searchSeq;
                            try {
                                var resp = await window.xtjProtectedFetch('/api/users/directory?limit=100&q=' + encodeURIComponent(q), { method: 'GET' });
                                var body = await resp.json().catch(function() { return {}; });
                                if (seq !== searchSeq) return;
                                if (resp.ok && Array.isArray(body.users)) {
                                    serverSearchUsers = body.users.map(function(u) { return String(u || '').trim(); })
                                        .filter(function(u) { return u && u !== String(window.currentUser || ''); });
                                    renderList();
                                }
                            } catch (_) {}
                        }, 200);
                    });

                    document.body.appendChild(overlay);
                    renderChips();
                    renderList();
                    (async function() {
                        try {
                            var resp = await window.xtjProtectedFetch('/api/users/directory?limit=100', { method: 'GET' });
                            var body = await resp.json().catch(function() { return {}; });
                            if (resp.ok && Array.isArray(body.users)) {
                                allUsers = body.users.map(function(u) { return String(u || '').trim(); })
                                    .filter(function(u) { return u && u !== String(window.currentUser || ''); });
                            }
                        } catch (_) {}
                        loading = false;
                        renderList();
                    })();
                });
            }

            function getPostDraftKey(owner) {
                var u = String(owner || currentUser || '').trim();
                return u ? (POST_DRAFT_STORAGE_PREFIX + u) : '';
            }

            function clearSavedPostDraft(owner) {
                var key = getPostDraftKey(owner);
                if (!key) return;
                try { localStorage.removeItem(key); } catch (_) {}
            }

            var postDraftSaveTimer = null;
            function scheduleSavePostDraft() {
                if (postDraftSaveTimer) clearTimeout(postDraftSaveTimer);
                postDraftSaveTimer = setTimeout(function() {
                    postDraftSaveTimer = null;
                    var key = getPostDraftKey();
                    var inp = document.getElementById('postInp');
                    if (!key || !inp) return;
                    var val = String(inp.value || '');
                    try {
                        if (!val.trim()) localStorage.removeItem(key);
                        else localStorage.setItem(key, JSON.stringify({ text: val.slice(0, 2000), updatedAt: Date.now() }));
                    } catch (_) {}
                }, 350);
            }

            function restoreSavedPostDraft() {
                var key = getPostDraftKey();
                var inp = document.getElementById('postInp');
                if (!key || !inp || inp.value.trim()) return;
                try {
                    var raw = localStorage.getItem(key);
                    if (!raw) return;
                    var parsed = JSON.parse(raw);
                    if (!parsed || typeof parsed.text !== 'string' || !parsed.text.trim()) return;
                    if (parsed.updatedAt && (Date.now() - parsed.updatedAt) > 7 * 24 * 3600 * 1000) {
                        localStorage.removeItem(key);
                        return;
                    }
                    inp.value = parsed.text.slice(0, 2000);
                    syncComposerInputUi();
                } catch (_) {}
            }

            function isMobileCompactViewport() {
                return window.matchMedia && window.matchMedia('(max-width: 767.98px)').matches;
            }

            function composerHasContent() {
                var inp = document.getElementById('postInp');
                var hasText = !!(inp && inp.value && inp.value.trim().length > 0);
                var hasMedia = !!(window.XtjPostComposerMedia && window.XtjPostComposerMedia.getFiles && window.XtjPostComposerMedia.getFiles().length > 0);
                var hasLoc = !!postLocationData;
                return hasText || hasMedia || hasLoc;
            }

            function setComposerCompact() {
                var box = document.getElementById('publishBox');
                if (box) box.classList.remove('is-compact');
            }

            function syncComposerInputUi() {
                var inp = document.getElementById('postInp');
                var metaRow = document.getElementById('postComposeMetaRow');
                var counter = document.getElementById('postCharCount');
                if (inp) {
                    var len = inp.value.length;
                    if (counter) {
                        counter.textContent = len > 0 ? (len + ' / 2000') : '';
                        counter.classList.toggle('is-warn', len >= 1800 && len <= 2000);
                        counter.classList.toggle('is-over', len > 2000);
                    }
                    if (metaRow) metaRow.hidden = len === 0;
                    if (len === 0) {
                        inp.style.height = '';
                    } else {
                        inp.style.height = 'auto';
                        inp.style.height = Math.min(220, Math.max(68, inp.scrollHeight)) + 'px';
                    }
                }
                setComposerCompact(false);
            }

            function insertOptimisticPublishCard(owner, text, files) {
                var feed = document.getElementById('feed');
                if (!feed) return null;
                var card = document.createElement('article');
                card.className = 'post-card post-feed-item post-optimistic-card';
                card.setAttribute('aria-live', 'polite');
                var fileCount = Array.isArray(files) ? files.length : 0;
                var mediaHint = fileCount > 0 ? (' · ' + fileCount + ' 个媒体文件') : '';
                var previewText = String(text || '').trim().slice(0, 180);
                card.innerHTML =
                    '<div class="post-head">' +
                        '<div class="user-info">' +
                            '<strong class="user-name">' + escapeHtml(owner || '我') + '</strong>' +
                            '<span class="post-optimistic-status">发布中…' + escapeHtml(mediaHint) + '</span>' +
                        '</div>' +
                    '</div>' +
                    (previewText ? '<div class="post-content">' + escapeHtml(previewText) + '</div>' : '') +
                    '<div class="post-optimistic-bar"><i style="transform:scaleX(0.12)"></i></div>';
                feed.insertBefore(card, feed.firstChild);
                return card;
            }

            function updateOptimisticPublishProgress(flight, pct) {
                if (!flight || !flight.optimisticCard) return;
                var bar = flight.optimisticCard.querySelector('.post-optimistic-bar > i');
                var status = flight.optimisticCard.querySelector('.post-optimistic-status');
                var clamped = Math.max(8, Math.min(100, Number(pct) || 12));
                if (bar) bar.style.transform = 'scaleX(' + (clamped / 100).toFixed(3) + ')';
                if (status) {
                    status.textContent = clamped >= 95 ? '正在保存动态…' : ('发布中 ' + Math.round(clamped) + '%…');
                }
            }

            function removeOptimisticPublishCard(flight) {
                if (!flight || !flight.optimisticCard) return;
                try {
                    if (flight.optimisticCard.parentNode) flight.optimisticCard.parentNode.removeChild(flight.optimisticCard);
                } catch (_) {}
                flight.optimisticCard = null;
            }

            // ── 微信朋友圈式「30 分钟内删除支持重新编辑」 ──
            function resolvePostMediaUrlsForReedit(normalized) {
                var urls = [];
                if (Array.isArray(normalized.attachments) && normalized.attachments.length) {
                    normalized.attachments.forEach(function(att) {
                        var u = att && (att.media_url || att.url);
                        if (u) urls.push({ url: String(u), type: String(att.media_type || 'image') });
                    });
                } else if (normalized.media_url) {
                    urls.push({ url: String(normalized.media_url), type: String(normalized.media_type || 'image') });
                }
                return urls.slice(0, 9);
            }

            async function fetchUrlAsFileForReedit(url, mediaType, idx) {
                var controller = typeof AbortController === 'function' ? new AbortController() : null;
                var timer = setTimeout(function() { if (controller) try { controller.abort(); } catch (_) {} }, 5000);
                try {
                    var resp = await fetch(url, { signal: controller ? controller.signal : undefined, credentials: 'omit' });
                    if (!resp.ok) return null;
                    var blob = await resp.blob();
                    if (!blob || !blob.size) return null;
                    var mime = blob.type || (mediaType === 'video' ? 'video/mp4' : mediaType === 'audio' ? 'audio/mpeg' : 'image/jpeg');
                    var ext = mime.split('/')[1] ? mime.split('/')[1].split(';')[0].replace('jpeg', 'jpg') : (mediaType === 'video' ? 'mp4' : mediaType === 'audio' ? 'mp3' : 'jpg');
                    return new File([blob], 'reedit_' + (idx + 1) + '.' + ext, { type: mime, lastModified: Date.now() });
                } catch (_) {
                    return null;
                } finally {
                    clearTimeout(timer);
                }
            }

            async function captureDeletedPostReeditSnapshot(postId) {
                try {
                    var post = (typeof getPostShareSource === 'function' ? getPostShareSource(postId) : null) ||
                        feedAllPosts.find(function(p) { return String(p.id) === String(postId); });
                    if (!post) return null;
                    var normalized = normalizePost(post);
                    if (!currentUser || String(normalized.user_name || '') !== String(currentUser)) return null;
                    var createdMs = normalized.created_at ? new Date(normalized.created_at).getTime() : 0;
                    if (!createdMs || isNaN(createdMs) || (Date.now() - createdMs) > POST_REEDIT_WINDOW_MS) return null;
                    var mediaList = resolvePostMediaUrlsForReedit(normalized);
                    var fetchedFiles = [];
                    if (mediaList.length) {
                        var results = await Promise.all(mediaList.map(function(item, idx) {
                            return fetchUrlAsFileForReedit(item.url, item.type, idx);
                        }));
                        fetchedFiles = results.filter(Boolean);
                    }
                    return {
                        postId: String(normalized.id || postId),
                        owner: String(currentUser),
                        text: String(normalized.content || ''),
                        visibility: normalized.visibility || 'public',
                        visibility_mode: normalized.visibility_mode || (normalized.visibility === 'private' ? 'private' : 'public'),
                        visibility_users: Array.isArray(normalized.visibility_users) ? normalized.visibility_users.slice() : [],
                        location: normalized.location ? Object.assign({}, normalized.location) : null,
                        mediaType: String(normalized.media_type || ''),
                        files: fetchedFiles,
                        capturedAt: Date.now()
                    };
                } catch (_) {
                    return null;
                }
            }

            function dismissDeletedPostReeditBanner() {
                lastDeletedPostReeditSnapshot = null;
                var banner = document.getElementById('postReeditBanner');
                if (banner) banner.hidden = true;
            }

            function showDeletedPostReeditBanner(snapshot) {
                if (!snapshot || snapshot.owner !== String(currentUser || '')) return;
                lastDeletedPostReeditSnapshot = snapshot;
                var banner = document.getElementById('postReeditBanner');
                var copy = document.getElementById('postReeditText');
                if (!banner) return;
                if (copy) copy.textContent = '已删除动态，可恢复内容重新编辑';
                banner.hidden = false;
            }

            function applyDeletedPostReeditSnapshot() {
                var snap = lastDeletedPostReeditSnapshot;
                if (!snap) { dismissDeletedPostReeditBanner(); return; }
                var inp = document.getElementById('postInp');
                var visEl = document.getElementById('postVisibility');
                setComposerCompact(false);
                if (inp) {
                    inp.value = String(snap.text || '').slice(0, 2000);
                    syncComposerInputUi();
                    scheduleSavePostDraft();
                }
                if (visEl) {
                    var mode = ['public', 'private', 'allow_list', 'deny_list'].indexOf(snap.visibility_mode) >= 0 ? snap.visibility_mode : (snap.visibility === 'private' ? 'private' : 'public');
                    visEl.value = mode;
                    composerVisibilityState = { mode: mode, users: Array.isArray(snap.visibility_users) ? snap.visibility_users.slice() : [] };
                    updateComposerVisibilityUsersPill();
                }
                if (snap.location && snap.location.name && typeof window.selectPostLocationOption === 'function') {
                    window.selectPostLocationOption(snap.location);
                } else {
                    resetPostLocation();
                }
                if (window.XtjPostComposerMedia) {
                    window.XtjPostComposerMedia.clear();
                    if (Array.isArray(snap.files) && snap.files.length) {
                        window.XtjPostComposerMedia.addFiles(snap.files);
                    }
                }
                dismissDeletedPostReeditBanner();
                var panel = document.getElementById('panelPosts');
                if (panel && panel.scrollTo) {
                    try { panel.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) { panel.scrollTop = 0; }
                }
                if (inp) {
                    try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (_) {}
                }
                showToast('已恢复原动态内容，修改后可重新发布');
            }

            // ── 全功能帖子编辑弹窗（不限发布时间，支持修改文字 + 增删/重排图片/视频/音频，保存后展示「已编辑 · 编辑于…」） ──
            window.openPostEditModal = function(postId) {
                var id = String(postId || '');
                if (!id) return;
                if (!window.currentUser) { showToast('请先登录'); return; }
                var post = (typeof getPostShareSource === 'function' ? getPostShareSource(id) : null) ||
                    feedAllPosts.find(function(p) { return String(p.id) === id; });
                if (!post) { showToast('找不到该帖子'); return; }
                var normalized = normalizePost(post);
                if (String(normalized.user_name || '') !== String(window.currentUser)) {
                    showToast('只有帖子作者可以编辑这条动态');
                    return;
                }
                var existingModal = document.getElementById('postEditModal');
                if (existingModal) existingModal.remove();

                var identity = capturePostActionIdentity();
                var returnFocus = document.activeElement;
                var saving = false;
                var createdObjectUrls = [];

                // 初始化媒体列表
                var mediaItems = [];
                var existingThumbs = (normalized._contentMeta && Array.isArray(normalized._contentMeta.thumbs)) ? normalized._contentMeta.thumbs : [];
                var existingPosterUrl = (normalized._contentMeta && normalized._contentMeta.poster_url) ? String(normalized._contentMeta.poster_url) : '';
                if (Array.isArray(normalized.attachments) && normalized.attachments.length) {
                    normalized.attachments.forEach(function(att, idx) {
                        if (!att || !att.media_url) return;
                        mediaItems.push({
                            kind: 'existing',
                            media_type: String(att.media_type || 'image'),
                            media_url: String(att.media_url),
                            previewUrl: String(existingThumbs[idx] || att.media_url),
                            thumb_url: existingThumbs[idx] || null
                        });
                    });
                } else if (normalized.media_url) {
                    var mt = String(normalized.media_type || 'image').toLowerCase();
                    if (mt === 'album') mt = 'image';
                    mediaItems.push({
                        kind: 'existing',
                        media_type: (mt === 'video' || mt === 'audio') ? mt : 'image',
                        media_url: String(normalized.media_url),
                        previewUrl: String(existingThumbs[0] || normalized.media_url),
                        thumb_url: existingThumbs[0] || null
                    });
                }

                var overlay = document.createElement('div');
                overlay.id = 'postEditModal';
                overlay.className = 'post-edit-overlay active';
                overlay.innerHTML =
                    '<div class="post-edit-dialog" role="dialog" aria-modal="true" aria-labelledby="postEditTitle">' +
                        '<div class="post-edit-head">' +
                            '<h3 id="postEditTitle">编辑动态</h3>' +
                            '<button type="button" class="post-edit-close" aria-label="关闭编辑弹窗">' +
                                '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M18 6 6 18M6 6l12 12"/></svg>' +
                            '</button>' +
                        '</div>' +
                        '<div class="post-edit-body">' +
                            '<textarea class="post-edit-textarea" id="postEditTextarea" maxlength="2000" placeholder="修改动态内容…"></textarea>' +
                            '<div class="post-edit-media-bar">' +
                                '<button type="button" class="post-edit-add-media" id="postEditAddMediaBtn">+ 添加照片 / 视频 / 音频</button>' +
                                '<span class="post-char-count" id="postEditCharCount"></span>' +
                                '<input type="file" id="postEditFileInput" multiple accept="image/*,video/*,audio/*" style="display:none">' +
                            '</div>' +
                            '<div class="post-edit-media-grid" id="postEditMediaGrid"></div>' +
                        '</div>' +
                        '<div class="post-edit-foot">' +
                            '<button type="button" class="post-edit-cancel">取消</button>' +
                            '<button type="button" class="post-edit-save">保存修改</button>' +
                        '</div>' +
                    '</div>';

                var textarea = overlay.querySelector('#postEditTextarea');
                var charCountEl = overlay.querySelector('#postEditCharCount');
                var gridEl = overlay.querySelector('#postEditMediaGrid');
                var addMediaBtn = overlay.querySelector('#postEditAddMediaBtn');
                var fileInput = overlay.querySelector('#postEditFileInput');
                var saveBtn = overlay.querySelector('.post-edit-save');
                textarea.value = String(normalized.content || '').slice(0, 2000);

                function updateCharCount() {
                    var len = textarea.value.length;
                    charCountEl.textContent = len + ' / 2000';
                    charCountEl.classList.toggle('is-warn', len >= 1800 && len <= 2000);
                    charCountEl.classList.toggle('is-over', len > 2000);
                }

                function renderEditMediaGrid() {
                    if (!mediaItems.length) {
                        gridEl.innerHTML = '';
                        gridEl.hidden = true;
                        return;
                    }
                    gridEl.hidden = false;
                    gridEl.innerHTML = '';
                    var isMultiImages = mediaItems.length > 1 && mediaItems.every(function(it) { return it.media_type === 'image'; });
                    mediaItems.forEach(function(item, idx) {
                        var cell = document.createElement('div');
                        cell.className = 'post-edit-media-item' + (item.media_type === 'audio' ? ' is-audio' : '');
                        if (item.media_type === 'video') {
                            var vid = document.createElement('video');
                            vid.src = item.previewUrl;
                            vid.muted = true;
                            vid.playsInline = true;
                            vid.preload = 'metadata';
                            cell.appendChild(vid);
                        } else if (item.media_type === 'audio') {
                            var aud = document.createElement('audio');
                            aud.src = item.previewUrl;
                            aud.controls = true;
                            cell.appendChild(aud);
                        } else {
                            var img = document.createElement('img');
                            img.src = item.previewUrl;
                            img.alt = '媒体 ' + (idx + 1);
                            cell.appendChild(img);
                        }
                        var rm = document.createElement('button');
                        rm.type = 'button';
                        rm.className = 'post-edit-media-remove';
                        rm.setAttribute('aria-label', '移除媒体');
                        rm.textContent = '×';
                        rm.addEventListener('click', function() {
                            if (saving) return;
                            mediaItems.splice(idx, 1);
                            renderEditMediaGrid();
                        });
                        cell.appendChild(rm);
                        if (isMultiImages) {
                            var moveWrap = document.createElement('div');
                            moveWrap.className = 'post-edit-media-move';
                            if (idx > 0) {
                                var leftBtn = document.createElement('button');
                                leftBtn.type = 'button';
                                leftBtn.textContent = '←';
                                leftBtn.setAttribute('aria-label', '前移');
                                leftBtn.addEventListener('click', function() {
                                    if (saving) return;
                                    var tmp = mediaItems[idx - 1];
                                    mediaItems[idx - 1] = mediaItems[idx];
                                    mediaItems[idx] = tmp;
                                    renderEditMediaGrid();
                                });
                                moveWrap.appendChild(leftBtn);
                            }
                            if (idx < mediaItems.length - 1) {
                                var rightBtn = document.createElement('button');
                                rightBtn.type = 'button';
                                rightBtn.textContent = '→';
                                rightBtn.setAttribute('aria-label', '后移');
                                rightBtn.addEventListener('click', function() {
                                    if (saving) return;
                                    var tmp = mediaItems[idx + 1];
                                    mediaItems[idx + 1] = mediaItems[idx];
                                    mediaItems[idx] = tmp;
                                    renderEditMediaGrid();
                                });
                                moveWrap.appendChild(rightBtn);
                            }
                            cell.appendChild(moveWrap);
                        }
                        gridEl.appendChild(cell);
                    });
                }

                function closeModal() {
                    if (saving) return;
                    document.removeEventListener('keydown', onKeyDown);
                    createdObjectUrls.forEach(function(u) { try { URL.revokeObjectURL(u); } catch (_) {} });
                    createdObjectUrls = [];
                    overlay.remove();
                    if (returnFocus && typeof returnFocus.focus === 'function') {
                        try { returnFocus.focus(); } catch (_) {}
                    }
                }
                function onKeyDown(e) { if (e.key === 'Escape') closeModal(); }
                document.addEventListener('keydown', onKeyDown);

                addMediaBtn.addEventListener('click', function() {
                    if (saving) return;
                    fileInput.value = '';
                    fileInput.click();
                });

                fileInput.addEventListener('change', function() {
                    var picked = Array.from(fileInput.files || []);
                    if (!picked.length) return;
                    var nonImage = picked.find(function(f) {
                        var t = (window.XtjPostMedia && window.XtjPostMedia.effectiveType) ? window.XtjPostMedia.effectiveType(f) : String(f.type || '');
                        return !t.startsWith('image/');
                    });
                    if (nonImage) {
                        if (window.XtjPostMedia && window.XtjPostMedia.validateSelection) {
                            var vSingle = window.XtjPostMedia.validateSelection([nonImage]);
                            if (!vSingle.ok) { showToast(vSingle.error || '不支持该文件'); return; }
                        }
                        var nt = (window.XtjPostMedia && window.XtjPostMedia.effectiveType) ? window.XtjPostMedia.effectiveType(nonImage) : String(nonImage.type || '');
                        var kindType = nt.startsWith('video/') ? 'video' : 'audio';
                        var objUrl = URL.createObjectURL(nonImage);
                        createdObjectUrls.push(objUrl);
                        mediaItems = [{ kind: 'new', media_type: kindType, file: nonImage, previewUrl: objUrl }];
                        renderEditMediaGrid();
                        return;
                    }
                    // 仅图片：若当前已有视频/音频则先替换；否则追加至最多 9 张
                    if (mediaItems.some(function(it) { return it.media_type !== 'image'; })) {
                        mediaItems = [];
                    }
                    var remain = Math.max(0, 9 - mediaItems.length);
                    if (!remain) { showToast('最多支持 9 张图片'); return; }
                    var toAdd = picked.slice(0, remain);
                    if (window.XtjPostMedia && window.XtjPostMedia.validateSelection) {
                        var vImgs = window.XtjPostMedia.validateSelection(toAdd);
                        if (!vImgs.ok) { showToast(vImgs.error || '图片格式或大小不支持'); return; }
                    }
                    toAdd.forEach(function(file) {
                        var url = URL.createObjectURL(file);
                        createdObjectUrls.push(url);
                        mediaItems.push({ kind: 'new', media_type: 'image', file: file, previewUrl: url });
                    });
                    renderEditMediaGrid();
                });

                textarea.addEventListener('input', updateCharCount);

                async function uploadSingleEditFile(file, owner, epoch) {
                    var selectedType = (window.XtjPostMedia && window.XtjPostMedia.effectiveType) ? window.XtjPostMedia.effectiveType(file) : String(file.type || '');
                    var uploadId = safeRandomUuid().replace(/-/g, '');
                    var path = buildStorageUploadPath('posts', file.name);
                    var pending = { upload_id: uploadId, storage_path: path, mime_type: selectedType, file_size: file.size };
                    rememberPendingPostMedia(owner, path, uploadId);
                    var prepResp = await window.xtjProtectedFetch('/api/post/media/prepare', { method: 'POST', authOwner: owner, authEpoch: epoch, body: JSON.stringify(pending) });
                    var prepData = await prepResp.json().catch(function() { return {}; });
                    if (!prepResp.ok || !prepData.ok || prepData.storage_path !== path) {
                        throw new Error(prepData.error || '媒体上传准备失败');
                    }
                    var viaOss = await uploadPostObjectToOss(path, file, selectedType, { owner: owner, epoch: epoch });
                    var mediaUrl = '';
                    if (viaOss.ok) {
                        mediaUrl = viaOss.url;
                    } else {
                        var upRes = await sb.storage.from('uploads').upload(path, file, { upsert: false, cacheControl: '31536000' });
                        if (upRes.error) throw upRes.error;
                        mediaUrl = sb.storage.from('uploads').getPublicUrl(path).data.publicUrl;
                    }
                    var dims = String(selectedType || '').startsWith('image/') ? await readPostImageDimensions(file) : {};
                    return Object.assign({}, pending, dims, {
                        media_type: String(selectedType || '').split('/')[0] || 'image',
                        media_url: mediaUrl
                    });
                }

                saveBtn.addEventListener('click', async function() {
                    if (saving) return;
                    var plainText = String(textarea.value || '').trim().slice(0, 2000);
                    if (!plainText && !mediaItems.length) {
                        showToast('内容和媒体不能同时为空');
                        return;
                    }
                    saving = true;
                    saveBtn.disabled = true;
                    saveBtn.textContent = '保存中…';
                    var uploadedPending = [];
                    try {
                        var bodyPayload = {
                            post_id: id,
                            edit_media: true,
                            mark_edited: true
                        };
                        var nextThumbs = [];
                        var nextPosterUrl = '';

                        if (!mediaItems.length) {
                            bodyPayload.media_type = '';
                        } else if (mediaItems[0].media_type === 'video' || mediaItems[0].media_type === 'audio') {
                            var single = mediaItems[0];
                            bodyPayload.media_type = single.media_type;
                            if (single.kind === 'existing') {
                                bodyPayload.keep_existing_media = true;
                                nextPosterUrl = existingPosterUrl;
                            } else {
                                var upSingle = await uploadSingleEditFile(single.file, identity.owner, identity.epoch);
                                uploadedPending.push(upSingle);
                                bodyPayload.media_url = upSingle.media_url;
                                bodyPayload.media_upload_id = upSingle.upload_id;
                                bodyPayload.media_storage_path = upSingle.storage_path;
                            }
                        } else {
                            var newAttachments = [];
                            var mediaOrder = [];
                            for (var i = 0; i < mediaItems.length; i++) {
                                var it = mediaItems[i];
                                if (it.kind === 'existing') {
                                    mediaOrder.push({ kind: 'existing', media_url: it.media_url });
                                    nextThumbs.push(it.thumb_url || null);
                                } else {
                                    var upImg = await uploadSingleEditFile(it.file, identity.owner, identity.epoch);
                                    upImg.position = newAttachments.length;
                                    uploadedPending.push(upImg);
                                    newAttachments.push(upImg);
                                    mediaOrder.push({ kind: 'new', upload_id: upImg.upload_id });
                                    nextThumbs.push(null);
                                }
                            }
                            bodyPayload.media_type = mediaOrder.length > 1 ? 'album' : 'image';
                            bodyPayload.media_order = mediaOrder;
                            bodyPayload.new_attachments = newAttachments;
                        }

                        var existingMeta = Object.assign({}, normalized._contentMeta || {});
                        var nextMeta = {
                            visibility: normalized.visibility || 'public',
                            visibility_mode: normalized.visibility_mode || (normalized.visibility === 'private' ? 'private' : 'public'),
                            visibility_users: Array.isArray(normalized.visibility_users) ? normalized.visibility_users.slice() : [],
                            location: normalized.location || null,
                            poster_url: nextPosterUrl || '',
                            thumbs: nextThumbs.some(Boolean) ? nextThumbs : [],
                            edited_at: existingMeta.edited_at || undefined
                        };
                        bodyPayload.content = buildPostContentPayload(plainText, nextMeta);

                        var resp = await window.xtjProtectedFetch('/api/post/update', {
                            method: 'POST',
                            authOwner: identity.owner,
                            authEpoch: identity.epoch,
                            body: JSON.stringify(bodyPayload)
                        });
                        var data = await resp.json().catch(function() { return {}; });
                        if (!resp.ok || !data.ok) {
                            throw new Error(data.error || '保存失败');
                        }
                        uploadedPending.forEach(function(item) { forgetPendingPostMedia(identity.owner, item.storage_path); });

                        var updatedRaw = data.post || Object.assign({}, post, {
                            content: bodyPayload.content,
                            updated_at: new Date().toISOString()
                        });
                        var idxInFeed = feedAllPosts.findIndex(function(p) { return String(p.id) === id; });
                        if (idxInFeed >= 0) {
                            feedAllPosts[idxInFeed] = Object.assign({}, feedAllPosts[idxInFeed], updatedRaw);
                        }
                        if (window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === id) {
                            window.__xtjPostDetailSnapshot = Object.assign({}, window.__xtjPostDetailSnapshot, updatedRaw);
                        }
                        if (typeof syncPostInfoCache === 'function') syncPostInfoCache(updatedRaw);
                        if (typeof window.__xtjUpdateAuthorPost === 'function') window.__xtjUpdateAuthorPost(updatedRaw);
                        if (typeof patchSinglePostCard === 'function') patchSinglePostCard(id);
                        if (typeof refreshPostDetailIfActive === 'function') refreshPostDetailIfActive(id);
                        writeFeedCacheSnapshot();
                        clearEarlyFeedCacheV1();

                        saving = false;
                        closeModal();
                        if (window.XTJHaptics) window.XTJHaptics.play('success');
                        showToast('帖子已更新');
                    } catch (err) {
                        var cleanupFlight = { owner: identity.owner, epoch: identity.epoch };
                        await Promise.all(uploadedPending.map(function(item) {
                            return cleanupPendingPostMedia(cleanupFlight, item.storage_path, item.upload_id);
                        }));
                        saving = false;
                        saveBtn.disabled = false;
                        saveBtn.textContent = '保存修改';
                        showToast('保存失败: ' + ((err && err.message) || '网络错误'));
                    }
                });

                overlay.addEventListener('click', function(e) {
                    if (e.target === overlay || e.target.closest('.post-edit-close') || e.target.closest('.post-edit-cancel')) {
                        closeModal();
                    }
                });

                document.body.appendChild(overlay);
                updateCharCount();
                renderEditMediaGrid();
                try { textarea.focus(); textarea.setSelectionRange(textarea.value.length, textarea.value.length); } catch (_) {}
            };

            function initPostComposerEnhancements() {
                var box = document.getElementById('publishBox');
                var inp = document.getElementById('postInp');
                var visEl = document.getElementById('postVisibility');
                var visUsersBtn = document.getElementById('postVisibilityUsersBtn');
                var reeditBtn = document.getElementById('postReeditBtn');
                var reeditClose = document.getElementById('postReeditClose');

                if (inp && !inp._xtjComposerBound) {
                    inp._xtjComposerBound = true;
                    inp.addEventListener('input', function() {
                        syncComposerInputUi();
                        scheduleSavePostDraft();
                    });
                    inp.addEventListener('keydown', function(e) {
                        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                            e.preventDefault();
                            if (typeof window.doPublish === 'function') window.doPublish();
                        }
                    });
                    inp.addEventListener('paste', function(e) {
                        var cd = e.clipboardData;
                        if (!cd || !cd.items) return;
                        var imgs = [];
                        for (var i = 0; i < cd.items.length; i++) {
                            var it = cd.items[i];
                            if (it && it.kind === 'file' && String(it.type || '').startsWith('image/')) {
                                var f = it.getAsFile();
                                if (f) imgs.push(f);
                            }
                        }
                        if (imgs.length && window.XtjPostComposerMedia) {
                            e.preventDefault();
                            setComposerCompact(false);
                            window.XtjPostComposerMedia.addFiles(imgs);
                        }
                    });
                }

                if (box && !box._xtjComposerBoxBound) {
                    box._xtjComposerBoxBound = true;
                    box.classList.remove('is-compact');
                    box.addEventListener('dragover', function(e) {
                        if (e.dataTransfer && Array.from(e.dataTransfer.types || []).indexOf('Files') >= 0) {
                            e.preventDefault();
                            box.classList.add('is-drag-over');
                        }
                    });
                    box.addEventListener('dragleave', function(e) {
                        if (!box.contains(e.relatedTarget)) box.classList.remove('is-drag-over');
                    });
                    box.addEventListener('drop', function(e) {
                        box.classList.remove('is-drag-over');
                        var files = e.dataTransfer && e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
                        if (files.length && window.XtjPostComposerMedia) {
                            e.preventDefault();
                            setComposerCompact(false);
                            window.XtjPostComposerMedia.addFiles(files);
                        }
                    });
                }

                if (visEl && !visEl._xtjVisBound) {
                    visEl._xtjVisBound = true;
                    visEl.addEventListener('change', function() {
                        var nextMode = String(visEl.value || 'public');
                        composerVisibilityState.mode = nextMode;
                        updateComposerVisibilityUsersPill();
                        if (nextMode === 'allow_list' || nextMode === 'deny_list') {
                            openComposerVisibilityPicker(nextMode);
                        }
                    });
                }
                if (visUsersBtn && !visUsersBtn._xtjVisBtnBound) {
                    visUsersBtn._xtjVisBtnBound = true;
                    visUsersBtn.addEventListener('click', function() {
                        var mode = visEl ? String(visEl.value || 'allow_list') : 'allow_list';
                        if (mode === 'allow_list' || mode === 'deny_list') openComposerVisibilityPicker(mode);
                    });
                }
                if (reeditBtn && !reeditBtn._xtjReeditBound) {
                    reeditBtn._xtjReeditBound = true;
                    reeditBtn.addEventListener('click', applyDeletedPostReeditSnapshot);
                }
                if (reeditClose && !reeditClose._xtjReeditCloseBound) {
                    reeditClose._xtjReeditCloseBound = true;
                    reeditClose.addEventListener('click', dismissDeletedPostReeditBanner);
                }

                window.addEventListener('xtj:composer-media-change', function() {
                    if (composerHasContent()) setComposerCompact(false);
                });
                window.addEventListener('xtj:auth-ready', function() {
                    restoreSavedPostDraft();
                    if (lastDeletedPostReeditSnapshot && lastDeletedPostReeditSnapshot.owner !== String(currentUser || '')) {
                        dismissDeletedPostReeditBanner();
                    }
                });
                restoreSavedPostDraft();
                syncComposerInputUi();
                updateComposerVisibilityUsersPill();
            }

            if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', initPostComposerEnhancements);
            } else {
                initPostComposerEnhancements();
            }

            loadFeed = async function(forceRefresh, retriedRelations) {
                // ★ 修复：loadFeed 语义为"重新加载 feed"——所有路径（缓存快路径/
                //   成功刷新/失败回退）都重置旧式 feedPage 计数器。此前刷新后
                //   feedPage 残留旧值，加载更多按旧页码计算导致误判 feedEndReached，
                //   无限滚动永久失效（"没有更多帖子"）直至刷新页面。
                //   FIX FEED-JUMP-01：但不能再无条件打回 1 —— feedPage 现在只是
                //   renderFeed 的"渲染窗口"（getFeedRenderedSliceStart 才是切片起点）。
                //   用户已经滚到第 40 条时强制刷新，若这里把它改回 1，整段列表会被
                //   截成 20 条、高度骤降，浏览器随即把滚动位置夹到新的底部/顶部 ——
                //   表现为"突然跳回最上面，图片还全部重新加载"。
                if (!(feedPage >= 1)) feedPage = 1;
                // 重置"加载更多失败"标志，避免 feed 重绘后哨兵永久不再触发
                feedLoadMoreFailed = false;
                try {
                    var moreErr = document.getElementById('feedLoadMoreError');
                    if (moreErr && moreErr.parentNode) moreErr.parentNode.removeChild(moreErr);
                } catch (_eMore) {}
                var now = Date.now();
                var requestId = ++feedLoadRequestId;
                var stateVersionAtRequest = feedStateVersion;
                var relationVersionAtRequest = feedInteractionMutationVersion;
                var hadLiveFeed = Array.isArray(feedAllPosts) && feedAllPosts.length > 0;
                if (forceRefresh) {
                    // Keep the rendered feed intact until a replacement page succeeds.
                    // Keep the current view while refreshing; only a failed
                    // request may preserve data that a successful response removed.
                    feedPageFetchPending = false;
                    // ★ 修复：强制刷新时 early-feed 快照已过期（发帖/删除/置顶后仍复用旧快照
                    // 会拿到旧数据），标记过期并清空，强制走真实 API 重新请求。
                    try {
                        if (window.__xtjEarlyFeed) {
                            window.__xtjEarlyFeed.status = 'stale';
                            window.__xtjEarlyFeed.data = null;
                        }
                        window.__xtjEarlyFeedPromise = null;
                    } catch (_ef) {}
                }
                bindPostFilterEvents();
                if (!forceRefresh && !getPostSearchState().keyword) {
                    try {
                        var cached = window.safeStorage.get(CACHE_KEY);
                        if (cached) {
                            var parsed = JSON.parse(cached);
                            var cacheAge = now - Number(parsed && parsed.timestamp || 0);
                            var cacheOwnerOk = !!(parsed && Object.prototype.hasOwnProperty.call(parsed, 'owner') && String(parsed.owner) === String(window.currentUser || ''));
                            if (parsed && parsed.data && cacheOwnerOk && cacheAge >= 0 && cacheAge < CACHE_DURATION && hydrateFeedStateFromSnapshot(parsed)) {
                                if (requestId !== feedLoadRequestId) return;
                                await renderFeedFromMemoryState();
                                setupFeedInfiniteScroll();
                                // ★ 首屏性能：ensureFeedCoverageForVisibleSlice 在「切片已够」
                                //   时直接 return true 不合并任何数据，此前仍会紧接着再跑一次
                                //   renderFeedFromMemoryState → 整段 feed.innerHTML 重建，内容与
                                //   刚渲染的完全一致（纯浪费）。这里用 feedStateVersion 判断本轮
                                //   是否真的合并了新页：没变就不重建，渲染结果保持等价。
                                var coverageStateVersion = feedStateVersion;
                                ensureFeedCoverageForVisibleSlice(FEED_PAGE_SIZE, requestId).then(function() {
                                    if (requestId !== feedLoadRequestId) return;
                                    if (feedStateVersion === coverageStateVersion) return;
                                    return renderFeedFromMemoryState();
                                }).catch(function(error) {
                                    console.warn('[feed] cached coverage refresh failed:', error);
                                });
                                return;
                            }
                        }
                    } catch (e) {}
                }
                var feed = document.getElementById("feed");
                if (!forceRefresh && feed) {
                    // ★ 修复：early-feed 已画出的帖子不再被骨架覆盖（此前无差别 innerHTML=
                    // 骨架造成"帖子→骨架→完整列表"首屏闪动）；仅当 feed 尚无内容时才写骨架。
                    if (!feed.querySelector('.post')) {
                        feed.innerHTML = (window.xtjFeedLoadingHtml && window.xtjFeedLoadingHtml('正在加载帖子')) || getXtjLoadingHtml('内容加载中..', '', 'feed');
                    }
                }
                try {
                    var feedFetchLock = window.__xtjFeedFetchLockSeq = (Number(window.__xtjFeedFetchLockSeq) || 0) + 1;
                    feedPageFetchPending = true;
                    var chunk = await fetchFeedPageChunk(0, requestId, true);
                    var pendingLikes = Object.keys(likeOperations).map(function(key) {
                        var operation = likeOperations[key];
                        return operation.running ? operation.promise : null;
                    }).filter(Boolean);
                    if (pendingLikes.length) await Promise.allSettled(pendingLikes);
                    if (!chunk || requestId !== feedLoadRequestId) {
                        // 竞态取消时不要把 HTML skeleton 永久留住
                        if (feed && !hadLiveFeed) {
                            var stillSkeleton = /xtj-loading-skeleton|xtj-skeleton-card|xtj-sk-pack|内容加载中/.test(feed.innerHTML || '');
                            if (stillSkeleton && requestId === feedLoadRequestId) {
                                feed.innerHTML = '<div class="loading feed-load-more-error" id="feedBootError" role="button" tabindex="0" style="color:#ff3b60;cursor:pointer;">加载中断，点击重试</div>';
                                var bootErr = document.getElementById('feedBootError');
                                if (bootErr && !bootErr.__xtjBound) {
                                    bootErr.__xtjBound = true;
                                    bootErr.addEventListener('click', function() { loadFeed(true); });
                                }
                            }
                        }
                        return;
                    }
                    // A response begun before a like/comment change is obsolete.
                    // Re-read once after pending likes settle; repeated changes keep
                    // the current confirmed state instead of starting a retry loop.
                    if (relationVersionAtRequest !== feedInteractionMutationVersion) {
                        await renderFeedFromMemoryState();
                        setupFeedInfiniteScroll();
                        if (!retriedRelations) return loadFeed(true, true);
                        return;
                    }
                    var recoveredNotice = feed && feed.querySelector('#feedStaleNotice');
                    if (recoveredNotice) recoveredNotice.remove();
                    // A publish may finish while this request is in flight.
                    // Preserve current state and merge this page when that happens.
                    if (stateVersionAtRequest === feedStateVersion) {
                        var emptyCanAdvance = !chunk.endReached && (chunk.nextCursor || Number(chunk.nextOffset) > Number(feedNextOffset || 0));
                        var emptyTerminal = !chunk.posts.length && !emptyCanAdvance;
                        if (emptyTerminal) {
                            var detailId = String(window.__xtjPostDetailCurrentId || '');
                            var removedPosts = feedAllPosts.slice();
                            if (detailId && removedPosts.some(function(post) { return String(post.id) === detailId; })) closeModal('postDetailModal');
                            if (typeof window.__xtjDropPostMediaCache === 'function') removedPosts.forEach(function(post) { window.__xtjDropPostMediaCache(post.id); });
                        }
                        if (emptyTerminal) {
                            feedAllPosts = [];
                            feedAllComments = [];
                            feedAllLikes = [];
                            feedLoadedPages = [];
                            feedNextOffset = 0;
                            feedNextCursor = null;
                            feedEndReached = false;
                            markFeedStateChanged();
                        } else if (forceRefresh) {
                            feedAllPosts = [];
                            feedAllComments = [];
                            feedAllLikes = [];
                            feedLoadedPages = [];
                            feedNextOffset = 0;
                            feedNextCursor = null;
                            feedEndReached = false;
                            _resetCommentExpandState();
                            markFeedStateChanged();
                        }
                    }
                    if (chunk.posts.length) mergeFeedPageIntoState(chunk);
                    else {
                        // Advance over an empty scan window; only a terminal page ends the feed.
                        mergeFeedPageIntoState(chunk);
                        if (emptyTerminal) feedEndReached = true;
                    }
                    writeFeedCacheSnapshot();
                    // 批量预加载所有出现过的用户的 VIP 历史（用于显示历史 Pro 帖子的 Pro 标志）
                    try {
                        if (typeof window.__xtjBatchLoadVipHistory === 'function') {
                            var userNames = feedAllPosts.map(function(p) { return p && p.user_name; }).filter(Boolean);
                            window.__xtjBatchLoadVipHistory(userNames).catch(function() {});
                        }
                    } catch (e) { console.warn('[VIP history preload]', e); }
                    await renderFeedFromMemoryState();
                    window.__xtjCoreFeedReady = true;
                    setupFeedInfiniteScroll();
                    var coverageStateVersion = feedStateVersion;
                    hydrateDeferredFeedRelations(chunk, requestId).then(function() {
                        if (requestId !== feedLoadRequestId) return;
                        coverageStateVersion = feedStateVersion;
                        return ensureFeedCoverageForVisibleSlice(FEED_PAGE_SIZE, requestId);
                    }).then(function() {
                        if (requestId !== feedLoadRequestId) return;
                        writeFeedCacheSnapshot();
                        if (feedStateVersion !== coverageStateVersion) return renderFeedFromMemoryState();
                    }).catch(function(error) {
                        console.warn('[feed] background hydration failed:', error);
                    });
                } catch (e) {
                    if (requestId !== feedLoadRequestId) return;
                    console.error(e);
                    if (getPostSearchState().keyword && feed) {
                        var searchRetry=document.createElement('button');searchRetry.id='feedBootError';searchRetry.type='button';searchRetry.className='loading feed-load-more-error';
                        searchRetry.textContent='搜索失败，点击重试';searchRetry.onclick=function(){loadFeed(true);};feed.replaceChildren(searchRetry);
                        return;
                    }
                    var cacheFallbackShown = !!(hadLiveFeed && feed && feed.querySelector('.post'));
                    var quotaLimited = e && e.code === 'egress_quota_exceeded';
                    // A real button: keyboard focusable, announced as actionable, and retries without a full reload.
                    if (!hadLiveFeed && feed) feed.innerHTML = '<button type="button" class="loading feed-load-more-error" style="color:#ff3b60;">' + escapeHtml((quotaLimited ? e.message : '加载失败') + '，点击重试') + '</button>';
                    var failRetry = !hadLiveFeed && feed ? feed.querySelector('button.feed-load-more-error') : null;
                    if (failRetry) failRetry.onclick = function () { loadFeed(true); };
                    try {
                        // The live view contains the newest confirmed mutations.
                        // Only bootstrap from disk when there is no live feed.
                        var fallbackRaw = !cacheFallbackShown && window.safeStorage.get(CACHE_KEY);
                        if (fallbackRaw) {
                            var fallbackParsed = JSON.parse(fallbackRaw);
                            // FIX POSTB-05: 失败回退原先不校验时效与归属，可能把上一账号含
                            // 私密帖的旧快照注入 feedAllPosts。与快路径统一 5 分钟 TTL + owner 校验。
                            var fallbackAge = Date.now() - Number(fallbackParsed && fallbackParsed.timestamp || 0);
                            var fallbackFresh = Number.isFinite(fallbackAge) && fallbackAge >= 0 && fallbackAge < CACHE_DURATION;
                            var fallbackOwnerOk = !!(fallbackParsed && Object.prototype.hasOwnProperty.call(fallbackParsed, 'owner') && String(fallbackParsed.owner) === String(window.currentUser || ''));
                            if (fallbackFresh && fallbackOwnerOk && fallbackParsed && fallbackParsed.data && hydrateFeedStateFromSnapshot(fallbackParsed)) {
                                await renderFeedFromMemoryState();
                                setupFeedInfiniteScroll();
                                cacheFallbackShown = true;
                            }
                        }
                    } catch (fbErr) {
                        console.error('[loadFeed] cache fallback failed:', fbErr);
                    }
                    // ★ 修复：缓存回退显示时必须给用户可感知反馈（数据可能过期），
                    // 并提供点击重试入口。此前静默显示旧缓存，用户无法感知加载失败。
                    if (cacheFallbackShown && feed) {
                        var staleNotice = document.getElementById('feedStaleNotice');
                        if (!staleNotice) {
                            staleNotice = document.createElement('div');
                            staleNotice.id = 'feedStaleNotice';
                            staleNotice.className = 'loading feed-load-more-error';
                            feed.appendChild(staleNotice);
                        }
                        staleNotice.setAttribute('role', quotaLimited ? 'status' : 'button');
                        if (quotaLimited) staleNotice.removeAttribute('tabindex');
                        else staleNotice.setAttribute('tabindex', '0');
                        staleNotice.textContent = quotaLimited ? e.message + '。当前显示先前加载的帖子记录。' : '网络加载失败，当前显示先前加载的帖子，点击重试';
                        staleNotice.onclick = quotaLimited ? null : function() { loadFeed(true); };
                        staleNotice.onkeydown = quotaLimited ? null : function(event) {
                            if (event.key !== 'Enter' && event.key !== ' ') return;
                            event.preventDefault();
                            loadFeed(true);
                        };
                    }
                } finally {
                    // 只有最后一次拿到锁的请求负责解锁；被顶掉的旧请求不会再把锁留死。
                    if (feedFetchLock === window.__xtjFeedFetchLockSeq) feedPageFetchPending = false;
                }
            };
            window.loadFeed = loadFeed;

            // ★ 2026-09-27 新增（审计 P1：DOM 回收导致切片下标错位）：
            //   背景：appendMorePosts 里有 FEED_DOM_MAX_POSTS=200 的 DOM 上限，超出后会把
            //   顶部的 .post 节点 removeChild 掉，并把回收条数累加到 window._xtjFeedDomTrimmed。
            //   但该计数器**只写不读**（全仓 grep 无读取点），而 loadMoreFeedPosts 的切片起点
            //   一直是 `feed.querySelectorAll('.post').length` —— 于是每回收一批，DOM 计数就
            //   比真实位置少一批：假设内存里已有 400 条、DOM 保留最后 200 条，继续加载时
            //   startIdx 算成 200，又从第 201 条开始追加，**已展示过的帖子被重复渲染一遍**，
            //   表现为"加载更多之后又看到之前看过的内容"。
            //   滚到信息流顶部时 restoreTrimmedFeedPosts 按过滤顺序补回被回收的前缀，
            //   并按实际插入条数减少 _xtjFeedDomTrimmed，追加游标保持不变。
            //   ★ 第二个错误来源：`feed.querySelectorAll('.post')` 会**同时命中**非 feed 列表
            //   里的 .post 节点（用户主页/搜索结果等），把它们算进 feed 的已渲染数造成多算。
            //   这里改用 feed 直属子节点计数，语义严格限定在信息流容器内。
            function countFeedDomPosts(feed) {
                if (!feed) return 0;
                var n = 0;
                for (var i = 0; i < feed.children.length; i++) {
                    var child = feed.children[i];
                    if (child && child.classList && child.classList.contains('post')) n++;
                }
                return n;
            }

            // 返回「当前内存过滤结果中，已被渲染到该位置」的条数（含已被 DOM 回收的部分）。
            function getFeedRenderedSliceStart() {
                var feed = document.getElementById('feed');
                var domCount = countFeedDomPosts(feed);
                var trimmed = Math.max(0, Number(window._xtjFeedDomTrimmed) || 0);
                return domCount + trimmed;
            }

            // 信息流被整段重建（renderFeedWithAvatars 全量 innerHTML / 筛选重置 / 换账号）时，
            //   是否该把回收计数清零？—— **不清零**。因为切片起点的语义是"在内存过滤结果中的
            //   位置"，全量重建后 DOM 通常又回到从头渲染的前 N 条，此时 trimmed 若不清零会多算。
            //   因此在全量重建处显式归零，保证两种口径始终一致。
            function resetFeedDomTrimmed() {
                window._xtjFeedDomTrimmed = 0;
            }

            function showFeedSearchContinueControl() {
                var feed = document.getElementById('feed');
                if (!feed || feedEndReached || !hasActiveFeedFilters() || document.getElementById('feedContinueSearch')) return;
                var button = document.createElement('button');
                button.id = 'feedContinueSearch';
                button.type = 'button';
                button.className = 'loading feed-load-more-error';
                button.textContent = '继续查找帖子';
                button.addEventListener('click', function() {
                    if (feedPageFetchPending) return;
                    button.remove();
                    _feedCoverageLastFetchAt = 0;
                    loadMoreFeedPosts();
                });
                feed.appendChild(button);
            }

            function ensureFeedNoMoreNotice() {
                var feed = document.getElementById("feed");
                if (!feed || document.getElementById("feedNoMore")) return;
                var noMore = document.createElement("div");
                noMore.id = "feedNoMore";
                if (feedGuestLimited) {
                    // 访客只看得到最新 10 条，到底了就给一个登录入口，而不是「没有更多帖子」。
                    noMore.className = "loading feed-guest-gate";
                    var tip = document.createElement("span");
                    tip.textContent = "登录后可查看更早的帖子";
                    var login = document.createElement("button");
                    login.type = "button"; login.textContent = "登录";
                    login.addEventListener("click", function () {
                        if (typeof window.openAuthModal === "function") window.openAuthModal("login");
                    });
                    noMore.append(tip, login);
                } else {
                    noMore.className = "loading";
                    noMore.textContent = "没有更多帖子";
                    noMore.style.padding = "30px";
                    noMore.style.textAlign = "center";
                }
                var sentinel = document.getElementById("feedSentinel");
                feed.insertBefore(noMore, sentinel || null);
            }

            var _feedAutoContinueTimer = 0;
            loadMoreFeedPosts = async function() {
                if (feedPageFetchPending || feedLoadMoreFailed) return;
                var feed = document.getElementById("feed");
                if (!feed) return;
                // ★ 2026-10-29：终态短路。feedEndReached 之后哨兵每次重新进入视口都会
                //   再次调用本函数，旧实现仍会插入"正在加载更多帖子"占位、再移除并返回，
                //   造成无意义的 DOM churn 和列表高度抖动（长列表滚动到底部时最明显）。
                //   已经到底且当前过滤结果全部渲染完，只补提示，直接返回。
                if (feedEndReached) {
                    var terminalPosts = getFilteredPosts(feedAllPosts, feedAllComments);
                    if (getFeedRenderedSliceStart() >= terminalPosts.length) {
                        // FIX FEED-END-01: 终态标志可能来自旧缓存/旧快照。服务端总量明显大于
                        //   内存条数、且还有游标时，说明"到底"是假象 —— 先解除终态再拉下一页，
                        //   不能直接把"没有更多帖子"钉死在列表底部。
                        var knownTotal = Number(window._xtjTotalPostCount);
                        if (!feedGuestLimited && Number.isFinite(knownTotal) && knownTotal > (feedAllPosts || []).length && feedNextCursor) {
                            feedEndReached = false;
                            var staleNoMore = document.getElementById('feedNoMore');
                            if (staleNoMore) staleNoMore.remove();
                        } else {
                            ensureFeedNoMoreNotice();
                            return;
                        }
                    }
                }
                var requestId = feedLoadRequestId;
                var continueButton = document.getElementById('feedContinueSearch');
                if (continueButton) continueButton.remove();
                var pageLoading = document.createElement("div");
                pageLoading.className = "feed-page-loading";
                var gardenLoader = window.xtjFeedLoadingHtml && window.xtjFeedLoadingHtml('正在加载更多帖子', true);
                if (gardenLoader) pageLoading.innerHTML = gardenLoader;
                else { pageLoading.setAttribute("role", "status"); pageLoading.setAttribute("aria-live", "polite"); pageLoading.textContent = '正在加载更多帖子'; }
                var sentinel = document.getElementById("feedSentinel");
                feed.insertBefore(pageLoading, sentinel || null);
                // ★ 修复：切片起点统一以"已渲染条数"计算，不再用 feedPage（显示计数）
                // 推算。feedPage 仅作显示计数，由 applyPostFilters/clearPostFilters 重置为 1，
                // 但 feedNextOffset（服务端游标）不随之重置；若用 feedPage 推算切片，
                // 筛选开启时 filteredPosts 远小于 feedAllPosts 会提前判定"没有更多"，
                // 或 20 页后游标与切片错位导致循环不满足。是否还有更多只由 feedNextOffset/
                // feedEndReached 判定，切片长度只受当前内存过滤结果约束。
                //   现在把切片起点统一收敛到 getFeedRenderedSliceStart()：它返回
                //   「DOM 卡片数 + 被 DOM 回收掉的条数」，也就是**在当前内存过滤结果中的
                //   真实位置**，两种口径下都不再错位。
                var startIdx = getFeedRenderedSliceStart();
                var endIdx = startIdx + FEED_PAGE_SIZE;
                var filteredPosts = getFilteredPosts(feedAllPosts, feedAllComments);
                var fetchFailed = false;
                var loadMoreFetchLock = 0;
                if (filteredPosts.length < endIdx && !feedEndReached) {
                    try {
                        loadMoreFetchLock = window.__xtjFeedFetchLockSeq = (Number(window.__xtjFeedFetchLockSeq) || 0) + 1;
                        feedPageFetchPending = true;
                        // ★ 修复：ensureFeedCoverageForVisibleSlice 内部以 feedNextOffset（服务端游标）拉取，
                        // 不再依赖 feedPage 推算 offset，避免并发发帖/删除导致 offset 漂移时帖子重复或永久跳过。
                        // 拉取成功后以当前内存过滤结果重新计算切片。
                        await ensureFeedCoverageForVisibleSlice(endIdx, requestId);
                        if (requestId === feedLoadRequestId) writeFeedCacheSnapshot();
                    } catch (e) {
                        fetchFailed = true;
                        console.error('[feed] loadMore ensure coverage failed:', e);
                    } finally {
                        // 令牌所有权解锁：被 loadFeed 顶掉时不再把锁留成永久 true。
                        if (loadMoreFetchLock && loadMoreFetchLock === window.__xtjFeedFetchLockSeq) feedPageFetchPending = false;
                    }
                    filteredPosts = getFilteredPosts(feedAllPosts, feedAllComments);
                }
                pageLoading.remove();
                if (requestId !== feedLoadRequestId) return;
                if (fetchFailed) {
                    // ★ 修复：加载更多失败必须给用户可感知反馈 + 可点击重试入口。
                    // 此前静默失败且 feedEndReached 不置位，哨兵每次进入视口都会
                    // 无限重复触发请求。失败后置位 feedLoadMoreFailed 暂停自动触发，
                    // 用户点击"重试"后清除并重新加载。
                    feedLoadMoreFailed = true;
                    var failEl = document.getElementById('feedLoadMoreError');
                    if (!failEl) {
                        failEl = document.createElement('button');
                        failEl.id = 'feedLoadMoreError';
                        failEl.type = 'button';
                        failEl.className = 'loading feed-load-more-error';
                        failEl.textContent = '加载更多失败，点击重试';
                        failEl.addEventListener('click', function() {
                            feedLoadMoreFailed = false;
                            _feedCoverageLastFetchAt = 0;
                            var errEl = document.getElementById('feedLoadMoreError');
                            if (errEl && errEl.parentNode) errEl.parentNode.removeChild(errEl);
                            loadMoreFeedPosts();
                        });
                        feed.appendChild(failEl);
                    }
                    return;
                }
                // ★ 修复：await 拉取期间 feed 可能被并发发布/刷新重建（DOM 计数与内存索引错位，
                // 导致偶发重复渲染或跳帖）；在拉取完成之后、切片之前基于最新 DOM 数量重新计算起点。
                //   现在同样走 getFeedRenderedSliceStart()，把被回收的条数补偿回去。
                startIdx = getFeedRenderedSliceStart();
                endIdx = startIdx + FEED_PAGE_SIZE;
                // ★ 修复：只有"服务端已到末尾"才置 feedEndReached 并显示"没有更多"。
                // 筛选开启时 filteredPosts 可能远小于已拉取总量（feedNextOffset 尚未到末尾），
                // 此时不能因为切片末尾超过 filteredPosts 就提前终止无限滚动——继续滚动应
                // 继续用 feedNextOffset 拉取，让更多可匹配筛选的帖子进入内存后再渲染。
                if (feedEndReached && startIdx >= filteredPosts.length) {
                    ensureFeedNoMoreNotice();
                    return;
                }
                if (startIdx < filteredPosts.length) {
                    var filteredPostIds = new Set();
                    filteredPosts.forEach(function(p) { filteredPostIds.add(String(p.id)); });
                    var scopedComments = getRenderableComments(feedAllComments, filteredPosts);
                    var scopedLikes = (feedAllLikes || []).filter(function(l) { return filteredPostIds.has(String(l.post_id)); });
                    appendMorePosts(filteredPosts.slice(startIdx, endIdx), scopedComments, scopedLikes);
                    // The final page is appended after the early check above; without
                    // this second check the terminal notice never renders.
                    if (feedEndReached && endIdx >= filteredPosts.length) ensureFeedNoMoreNotice();
                }
                // A permanently visible sentinel emits no second intersection event.
                // Keep a keyboard-accessible continuation after the bounded filter scan.
                var renderedAfterAppend = getFeedRenderedSliceStart();
                var appendedThisRound = startIdx < filteredPosts.length;
                // 有筛选时，一轮有界扫描可能一条都没匹配到、服务端也还没到末尾：此时既没有追加也没有
                //   未渲染的内存帖子，哨兵却一直贴着视口（不会再有第二次相交事件）。必须无条件给出
                //   「继续查找帖子」入口，否则列表停住且没有任何出路；只有自动续翻才需要「本轮有进展」。
                if (!feedEndReached && hasActiveFeedFilters()) {
                    showFeedSearchContinueControl();
                } else if (!feedEndReached && (appendedThisRound || renderedAfterAppend < filteredPosts.length)) {
                    // FIX FEED-STALL-01: 没有筛选时这里以前什么都不做。可一旦本次只追加了
                    //   少量帖子、哨兵仍停在视口里（列表还没铺满一屏），IntersectionObserver
                    //   不会再触发第二次 → 无限滚动就此停住，用户只看到"加载不动"。
                    //   只要这一轮确实追加了帖子（或内存里还有没画出来的帖子）、且哨兵仍
                    //   贴着视口，就主动再走一轮；某一轮追加不到任何新内容时不再排下一次。
                    if (!_feedAutoContinueTimer) {
                        var sentinelNode = document.getElementById('feedSentinel');
                        var sentinelNear = false;
                        try {
                            var sentinelRect = sentinelNode && sentinelNode.getBoundingClientRect();
                            sentinelNear = !!sentinelRect && sentinelRect.top < (window.innerHeight || 0) + 240;
                        } catch (_sentinelProbe) {}
                        if (sentinelNear) {
                            _feedAutoContinueTimer = setTimeout(function() {
                                _feedAutoContinueTimer = 0;
                                if (feedEndReached || feedPageFetchPending || feedLoadMoreFailed) return;
                                loadMoreFeedPosts();
                            }, 80);
                        }
                    }
                }
                if (startIdx < filteredPosts.length) feedPage++;
            };
            // Read-only diagnostic hook: 便于在真机/线上快速确认"到底为什么不再翻页"。
            window.__xtjFeedDebugState = function() {
                return {
                    posts: (feedAllPosts || []).length,
                    rendered: getFeedRenderedSliceStart(),
                    endReached: feedEndReached,
                    nextOffset: feedNextOffset,
                    hasCursor: !!feedNextCursor,
                    page: feedPage,
                    pending: feedPageFetchPending,
                    failed: feedLoadMoreFailed,
                    total: Number(window._xtjTotalPostCount)
                };
            };

            appendMorePosts = function(posts, comments, likes) {
                var feed = document.getElementById("feed");
                var maps = buildPostMaps(getRenderableComments(comments, posts), likes);
                var postsHtml = posts.map(function(post) {
                    return renderPostCardSafely(post, maps.commentMap, maps.likeMap, maps.likeUserMap);
                }).join("");
                var sentinel = document.getElementById("feedSentinel");
                var tempContainer = document.createElement("div");
                tempContainer.innerHTML = postsHtml;
                // ★ 2026-09-26（审计 P2-25）：改用 DocumentFragment 一次性插入。
                //   原实现 while 循环里逐节点 insertBefore —— 每个节点都触发一次 DOM
                //   插入与（潜在）布局，长列表追加时是 O(n) 次重排；Fragment 只触发一次。
                var frag = document.createDocumentFragment();
                var insertedPosts = 0;
                while (tempContainer.firstChild) {
                    if (tempContainer.firstChild.nodeType === 1 && tempContainer.firstChild.classList && tempContainer.firstChild.classList.contains('post')) insertedPosts++;
                    frag.appendChild(tempContainer.firstChild);
                }
                feed.insertBefore(frag, sentinel);
                if (insertedPosts > 0) {
                    Array.prototype.slice.call(feed.children).forEach(function(node) {
                        if (!node.classList || !node.classList.contains('loading') || node.classList.contains('feed-page-loading') || node.id) return;
                        if (node.remove) node.remove();
                        else if (node.parentNode) node.parentNode.removeChild(node);
                    });
                    if (typeof renderFilterSummary === 'function' && typeof getFilteredPosts === 'function') {
                        renderFilterSummary(getFilteredPosts(feedAllPosts || [], feedAllComments || []).length);
                    }
                }
                // ★ 2026-09-26（审计 P2-25）：Feed DOM 上限。照片墙早有 MAX_DOM_PHOTOS 封顶，
                //   Feed 侧此前没有任何上限，长会话下节点数线性增长，滚动与
                //   updateFeedStats（遍历全部帖子）同步变慢。超过上限时回收顶部的旧卡片
                //   （保留内存中的 posts 状态，向上滚动时由既有加载逻辑重新渲染）。
                try {
                    var FEED_DOM_MAX_POSTS = 200;
                    var _postNodes = feed.querySelectorAll('.post');
                    if (_postNodes.length > FEED_DOM_MAX_POSTS) {
                        var _toDrop = _postNodes.length - FEED_DOM_MAX_POSTS;
                        // ★ P1：回收计数必须用 `|| 0` 兜底 + 统一走 getFeedRenderedSliceStart 读取，
                        //   否则一旦某次渲染把计数写成 NaN，所有后续切片起点都会变成 NaN。
                        var _dropped = 0;
                        for (var _di = 0; _di < _toDrop; _di++) {
                            var _node = _postNodes[_di];
                            if (_node && _node.parentNode) { _node.parentNode.removeChild(_node); _dropped++; }
                        }
                        window._xtjFeedDomTrimmed = (Number(window._xtjFeedDomTrimmed) || 0) + _dropped;
                        if (!window._xtjFeedDomTrimNoticeShown) {
                            window._xtjFeedDomTrimNoticeShown = true;
                            console.info('[feed] DOM 超过 ' + FEED_DOM_MAX_POSTS + ' 条，已回收顶部卡片以保持滚动流畅');
                        }
                    }
                } catch (eTrim) { /* DOM 回收失败不影响本次渲染 */ }
                var newPosts = feed.querySelectorAll(".post:not(.visible)");
                primePostReveal(newPosts);
                observePostViewportState(newPosts);
                updateFeedStats();
            };

            var restoringFeedHead = false;
            function restoreTrimmedFeedPosts(force) {
                if (restoringFeedHead) return;
                var trimmed = Math.max(0, Number(window._xtjFeedDomTrimmed) || 0);
                if (!trimmed) return;
                var feed = document.getElementById('feed');
                if (!feed) return;
                var panel = document.getElementById('panelPosts');
                if (panel && panel.classList && !panel.classList.contains('active')) return;
                var surface = getActualScrollSurface(feed);
                function readTop() { return surface === window ? window.scrollY : surface.scrollTop; }
                function nearHead() {
                    if (readTop() <= 280) return true;
                    var firstCard = null;
                    for (var i = 0; i < feed.children.length; i++) {
                        if (feed.children[i].classList && feed.children[i].classList.contains('post')) { firstCard = feed.children[i]; break; }
                    }
                    if (!firstCard || !firstCard.getBoundingClientRect) return false;
                    var cardTop = firstCard.getBoundingClientRect().top;
                    var viewTop = surface !== window && surface.getBoundingClientRect ? surface.getBoundingClientRect().top : 0;
                    return cardTop >= viewTop - 40 && cardTop <= viewTop + 280;
                }
                if (!nearHead() && !force) return;
                restoringFeedHead = true;
                var forcedBatch = !!force;
                try {
                    var batches = 0;
                    while (batches < 4 && trimmed > 0 && (nearHead() || forcedBatch)) {
                        var filtered = getFilteredPosts(feedAllPosts || [], feedAllComments || []);
                        var domIds = [];
                        for (var childIndex = 0; childIndex < feed.children.length; childIndex++) {
                            var child = feed.children[childIndex];
                            if (!child.classList || !child.classList.contains('post')) continue;
                            var childId = String(child.getAttribute('data-post-id') || '');
                            if (childId) domIds.push(childId);
                        }
                        var inDom = {};
                        domIds.forEach(function(id) { inDom[id] = true; });
                        var anchor = -1;
                        if (!domIds.length) anchor = filtered.length;
                        for (var domIndex = 0; domIndex < domIds.length && anchor < 0; domIndex++) {
                            for (var filteredIndex = 0; filteredIndex < filtered.length; filteredIndex++) {
                                if (filtered[filteredIndex] && String(filtered[filteredIndex].id) === domIds[domIndex]) { anchor = filteredIndex; break; }
                            }
                        }
                        if (anchor <= 0) break;
                        var earlier = [];
                        for (var earlierIndex = 0; earlierIndex < anchor; earlierIndex++) {
                            var earlierPost = filtered[earlierIndex];
                            var earlierId = earlierPost && String(earlierPost.id || '');
                            if (earlierId && !inDom[earlierId]) earlier.push(earlierPost);
                        }
                        if (!earlier.length) break;
                        var batch = earlier.slice(Math.max(0, earlier.length - Math.min(trimmed, earlier.length, FEED_PAGE_SIZE)));
                        var maps = buildPostMaps(getRenderableComments(feedAllComments || [], batch), feedAllLikes || []);
                        var html = batch.map(function(post) {
                            return renderPostCardSafely(post, maps.commentMap, maps.likeMap, maps.likeUserMap);
                        }).join('');
                        if (!html) break;
                        var holder = document.createElement('div');
                        holder.innerHTML = html;
                        var frag = document.createDocumentFragment();
                        var inserted = 0;
                        while (holder.firstChild) {
                            if (holder.firstChild.nodeType === 1 && holder.firstChild.classList && holder.firstChild.classList.contains('post')) inserted++;
                            frag.appendChild(holder.firstChild);
                        }
                        if (!inserted) break;
                        var firstPost = null;
                        for (var scan = 0; scan < feed.children.length; scan++) {
                            if (feed.children[scan].classList && feed.children[scan].classList.contains('post')) { firstPost = feed.children[scan]; break; }
                        }
                        var scroller = surface === window ? (document.scrollingElement || document.documentElement) : surface;
                        var beforeHeight = scroller.scrollHeight;
                        var beforeTop = readTop();
                        feed.insertBefore(frag, firstPost || document.getElementById('feedSentinel') || null);
                        trimmed = Math.max(0, trimmed - inserted);
                        window._xtjFeedDomTrimmed = trimmed;
                        var delta = scroller.scrollHeight - beforeHeight;
                        if (delta > 0 && beforeTop > 0) {
                            if (surface === window) window.scrollTo(0, beforeTop + delta);
                            else scroller.scrollTop = beforeTop + delta;
                        }
                        var added = feed.querySelectorAll('.post:not(.visible)');
                        primePostReveal(added);
                        observePostViewportState(added);
                        forcedBatch = false;
                        batches++;
                    }
                } finally {
                    restoringFeedHead = false;
                }
                if (batches > 0 && trimmed > 0 && nearHead() && typeof requestAnimationFrame === 'function') requestAnimationFrame(restoreTrimmedFeedPosts);
            }
            if (typeof window !== 'undefined' && window.addEventListener && !window.__xtjFeedHeadRestoreBound) {
                window.__xtjFeedHeadRestoreBound = true;
                var onFeedHeadScroll = function() { restoreTrimmedFeedPosts(); };
                window.addEventListener('scroll', onFeedHeadScroll, { passive: true });
                document.addEventListener('scroll', onFeedHeadScroll, { capture: true, passive: true });
            }

            renderFeedWithAvatars = function(visiblePosts, comments, likes) {
                var feed = document.getElementById("feed");
                if (!feed) return;
                // FIX FEED-JUMP-02: 全量重建（innerHTML）期间 feed 子树会被整段替换，
                //   滚动位置只能靠"锚点帖子的相对位移"还原。只写回数字 scrollTop 不够：
                //   列表变短时浏览器会先把位置夹到新高度，之后再赋值也回不到原处；
                //   表现就是"往下翻着突然跳回最上面，图片还全部重新加载"。
                var scrollSurface = null, anchorId = '', anchorOffset = 0;
                try {
                    scrollSurface = (typeof getActualScrollSurface === 'function') ? getActualScrollSurface(feed) : window;
                    var surfaceTop = scrollSurface === window ? 0 : scrollSurface.getBoundingClientRect().top;
                    var cards = feed.querySelectorAll('.post');
                    for (var cardIndex = 0; cardIndex < cards.length; cardIndex++) {
                        var cardRect = cards[cardIndex].getBoundingClientRect();
                        if (cardRect.bottom > surfaceTop + 1) {
                            anchorId = String(cards[cardIndex].getAttribute('data-post-id') || '');
                            anchorOffset = cardRect.top - surfaceTop;
                            break;
                        }
                    }
                } catch (_scrollProbeError) { scrollSurface = null; }
                var refreshNotice = feed.querySelector('#feedStaleNotice');
                var focusedInput = document.activeElement;
                var selectionStart = focusedInput && focusedInput.selectionStart;
                var selectionEnd = focusedInput && focusedInput.selectionEnd;
                var drafts = Array.from(feed.querySelectorAll('.inline-comment-box')).filter(function(box) {
                    return !box.__xtjClosing;
                }).map(function(box) {
                    var card = box.closest('.post[data-post-id]');
                    return { box: box, postId: card && card.getAttribute('data-post-id') };
                });
                var scopedComments = getRenderableComments(comments, visiblePosts);
                var maps = buildPostMaps(scopedComments, likes);
                var state = getPostSearchState();
                var hasFilters = !!(state.keyword || state.user || state.startDate || state.endDate || state.onlyMine || (state.visibility && state.visibility !== "all"));
                if (visiblePosts.length) {
                    feed.innerHTML = visiblePosts.map(function(post) {
                        return renderPostCardSafely(post, maps.commentMap, maps.likeMap, maps.likeUserMap);
                    }).join("");
                } else {
                    feed.innerHTML = '<div class="loading">' + (hasFilters ? '暂无匹配的帖子' : '快去发布第一条动态吧~') + '</div>';
                }
                var preservedCleanups = new Set();
                drafts.forEach(function(draft) {
                    var selector = safePostSelector(draft.postId);
                    var card = selector && feed.querySelector(selector);
                    if (!card) return;
                    card.appendChild(draft.box);
                    if (draft.box.__xtjMentionCleanup) preservedCleanups.add(draft.box.__xtjMentionCleanup);
                    if (draft.box.contains(focusedInput)) {
                        try {
                            focusedInput.focus({ preventScroll: true });
                            if (selectionStart != null) focusedInput.setSelectionRange(selectionStart, selectionEnd);
                        } catch (_focusError) {}
                    }
                });
                if (window.__xtjRunMentionCleanups) window.__xtjRunMentionCleanups(preservedCleanups);
                if (refreshNotice) feed.appendChild(refreshNotice);
                // ★ P1：整段重建后 DOM 从新渲染的前 N 条开始，与内存过滤结果的第 0..N 条对齐，
                //   此时必须把"已回收条数"归零，否则 loadMoreFeedPosts 的切片起点会多算，
                //   从中间开始追加 → 帖子重复。
                resetFeedDomTrimmed();
                initPostScrollAnimation();
                // 以"同一条帖子在视口里的位置"为锚还原滚动；锚点不在新列表里（筛选/切号）
                // 就保持浏览器默认，不要硬拉回旧位置。
                try {
                    if (scrollSurface && anchorId) {
                        var anchorSelector = typeof safePostSelector === 'function' ? safePostSelector(anchorId) : '';
                        var anchorCard = anchorSelector ? feed.querySelector(anchorSelector) : null;
                        if (anchorCard) {
                            var restoreTop = function() {
                                var surfaceNow = scrollSurface === window ? 0 : scrollSurface.getBoundingClientRect().top;
                                var delta = anchorCard.getBoundingClientRect().top - surfaceNow - anchorOffset;
                                if (Math.abs(delta) < 1) return;
                                if (scrollSurface === window) window.scrollTo(0, Math.max(0, (window.scrollY || 0) + delta));
                                else scrollSurface.scrollTop = Math.max(0, scrollSurface.scrollTop + delta);
                            };
                            restoreTop();
                            if (typeof requestAnimationFrame === 'function') requestAnimationFrame(restoreTop);
                        }
                    }
                } catch (_scrollRestoreError) {}
            };

            renderFeed = async function(payload) {
                bindPostFilterEvents();
                var filteredPosts = getFilteredPosts(payload.posts, payload.comments);
                var visibleComments = getRenderableComments(payload.comments, filteredPosts);
                // ★ 2026-09-27 修复（审计 P4）：与 updateFeedStats 共用 resolveTotalPostCount，
                //   保证两处口径完全一致（详见该函数处注释）。
                var totalPosts = resolveTotalPostCount();
                var sPostsEl = document.getElementById("sPosts");
                if (sPostsEl) sPostsEl.textContent = totalPosts;
                var sViewsEl = document.getElementById("sViews");
                if (sViewsEl) sViewsEl.textContent = filteredPosts.reduce(function(sum, post) { return sum + (post.views || 0); }, 0);
                var visiblePostIds = new Set();
                filteredPosts.forEach(function(p) { visiblePostIds.add(String(p.id)); });
                var scopedLikes = (payload.likes || []).filter(function(l) { return visiblePostIds.has(String(l.post_id)); });
                var sLikesEl = document.getElementById("sLikes");
                // ★ 修复：首屏统计只显示点赞数，与 updateFeedStats（6624 行）口径一致，不再混入评论数
                if (sLikesEl) sLikesEl.textContent = scopedLikes.length;
                filteredPosts.forEach(function(post) {
                    postInfoCache[post.id] = {
                        content: post.content,
                        user_name: post.user_name,
                        media_url: post.media_url || '',
                        media_type: post.media_type || '',
                        created_at: post.created_at || '',
                        views: Number(post.views || 0)
                    };
                });
                var allUsers = new Set();
                filteredPosts.forEach(function(post) { allUsers.add(post.user_name); });
                visibleComments.forEach(function(comment) { allUsers.add(comment.user_name); });
                // Render local avatar cache before the first paint; remote lookup stays background-only.
                hydrateCachedAvatarsForUsers(Array.from(allUsers));
                var visibleCount = feedPage * FEED_PAGE_SIZE;
                var currentPages = filteredPosts.slice(0, Math.max(FEED_PAGE_SIZE, visibleCount));
                // 不在 renderFeed 中重置 feedPage，避免后台渲染破坏滚动状态
                // ★ 修复：不再用 `currentPages.length >= filteredPosts.length` 反向置 feedEndReached。
                // 缓存 hydrate 或帖数恰为 20 的倍数时会把 endReached 误置 true，导致无限滚动提前终止。
                // feedEndReached 只由服务端 endReached / 空 chunk / 游标越界判定。
                renderFeedWithAvatars(currentPages, visibleComments, scopedLikes);
                refreshPendingFeedIpPosts(currentPages);
                renderFilterSummary(filteredPosts.length);
                if (typeof setupFeedInfiniteScroll === 'function') setupFeedInfiniteScroll();
                // 未登录访客只拿到最新 10 条，这一屏就是全部：直接把登录入口补在列表末尾，
                // 不必等哨兵进入视口（有些机型滚到底也不会再触发一次 IntersectionObserver）。
                if (feedGuestLimited) ensureFeedNoMoreNotice();

                loadAvatarsForUsers(Array.from(allUsers)).then(function() { applyLoadedAvatarsToFeed(); });
                setTimeout(function() { prefetchStatData(); }, 1000);
            };
            window.renderFeed = renderFeed;

            // ★ 关键修复：删除此重复的 delBtn.onclick 赋值！
            // 原因：此 handler 没有 __xtjDeleteInProgress 锁、没有 Promise.race 超时、
            //      finally 没重置状态、await loadFeed(true) 会阻塞整个事件循环。
            //      JS 中 .onclick 重复赋值会**覆盖**前面的 handler（line 2602 区域的完整保护版失效），
            //      导致删除卡死、连续删除卡死。
            // 真正生效的 handler 在 line 2602 区域（带锁 + 超时 + 乐观删除 + 入口强制解锁）。

            // 统计预加载（使用后端快照接口，避免全量读取）

            // ===================== 浏览 / 点赞用户统计面板 =====================
            // 点帖子里的「浏览 N」「点赞 N」打开同一个居中的二级窗口（共享元素转场：从被点的按钮长出来，关闭回到那里）：左栏浏览用户，右栏点赞用户，每人头像 + 名字。
            (function installPostStatsPanel() {
                var MODAL_ID = 'postStatsModal', PAGE_SIZE = 50, MAX_PAGES = 40;
                var session = 0;

                function byId(id) { return document.getElementById(id); }
                function rowHtml(userName) {
                    return '<li class="post-stats-row">' + getAvatarHtml(userName, null) +
                        '<span class="post-stats-name">' + escapeHtml(userName) + '</span></li>';
                }
                function paint(kind, state) {
                    var list = byId(kind === 'views' ? 'postStatsViewsList' : 'postStatsLikesList');
                    var count = byId(kind === 'views' ? 'postStatsViewsCount' : 'postStatsLikesCount');
                    if (!list || !count) return;
                    // 还没加载出来或加载失败时不显示 0（那会被读成「没有人」），用占位符。
                    count.textContent = state.loginRequired || (state.total == null && !state.rows.length && (state.error || state.loading)) ? '–' : String(state.total != null ? state.total : state.rows.length);
                    var html;
                    if (state.loginRequired) html = '<li class="post-stats-note">登录后可以查看浏览用户</li>';
                    else if (state.rows.length) html = state.rows.map(function(row) { return rowHtml(row.user_name); }).join('');
                    else if (state.error) html = '';
                    else if (state.loading) html = '<li class="post-stats-note" role="status">加载中…</li>';
                    else html = '<li class="post-stats-note">' + (kind === 'views' ? '还没有人浏览' : '还没有人点赞') + '</li>';
                    if (state.rows.length && state.loading) html += '<li class="post-stats-note" role="status">加载中…</li>';
                    if (state.error) html += '<li class="post-stats-note post-stats-error" role="status">' + escapeHtml(state.error) +
                        ' <button type="button" class="post-stats-retry" data-stat-retry="' + kind + '">重试</button></li>';
                    list.innerHTML = html;
                    if (window.__xtjEnsureAvatars && state.rows.length) window.__xtjEnsureAvatars(state.rows.map(function(row) { return row.user_name; }), list);
                }
                async function load(kind, postId, token, state) {
                    var owner = currentUser, epoch = _authStateEpoch;
                    function current() { return token === session && owner === currentUser && epoch === _authStateEpoch; }
                    state.loading = true; state.error = ''; paint(kind, state);
                    try {
                        var seen = new Set(state.rows.map(function(row) { return String(row.id); }));
                        for (var page = 0; page < MAX_PAGES && current(); page++) {
                            var path = '/api/post/detail/' + encodeURIComponent(postId) + '/relations/' + kind + '?limit=' + PAGE_SIZE +
                                (state.cursor ? '&cursor=' + encodeURIComponent(state.cursor) : '');
                            var response = await window.xtjOptionalAuthFetch(path, { timeoutMs: 15000, authOwner: owner, authEpoch: epoch });
                            var body = await response.json().catch(function() { return {}; });
                            if (!current()) return;
                            if (response.status === 401 && kind === 'views') { state.loginRequired = true; state.rows = []; break; }
                            if (!response.ok || !body.ok) throw new Error(body.error || '加载失败，请重试');
                            (body.data || []).forEach(function(row) {
                                if (!row || !row.user_name || seen.has(String(row.id))) return;
                                seen.add(String(row.id)); state.rows.push(row);
                            });
                            if (Number.isFinite(Number(body.total))) state.total = Number(body.total);
                            state.cursor = body.has_more && body.next_cursor ? body.next_cursor : null;
                            paint(kind, state);
                            if (!state.cursor) break;
                        }
                    } catch (error) {
                        // 服务端有时只回一个英文错误码（如 not_found）；不把它原样显示给用户。
                        var statMessage = String(error && error.message || '');
                        if (current()) state.error = /[\u4e00-\u9fff]/.test(statMessage) ? statMessage : '加载失败，请重试';
                    } finally {
                        if (current()) { state.loading = false; paint(kind, state); }
                    }
                }
                function start(kind, postId, token) {
                    var state = { rows: [], total: null, cursor: null, loading: false, error: '', loginRequired: false };
                    panelStates[kind] = state;
                    // 游客不请求浏览名单：服务端也会拒绝，这里直接提示登录。
                    if (kind === 'views' && !currentUser) { state.loginRequired = true; paint(kind, state); return Promise.resolve(); }
                    return load(kind, postId, token, state);
                }
                var panelStates = {};

                window.openPostStatsPanel = function(postId) {
                    var modal = byId(MODAL_ID);
                    if (!modal || !postId) return;
                    var token = ++session;
                    panelStates = {};
                    modal.setAttribute('data-post-id', String(postId));
                    start('views', postId, token);
                    start('likes', postId, token);
                    window.openModal(MODAL_ID);
                    ['postStatsViewsList', 'postStatsLikesList'].forEach(function(id) { var node = byId(id); if (node) node.scrollTop = 0; });
                    var close = modal.querySelector('.post-stats-close');
                    if (close) try { close.focus({ preventScroll: true }); } catch (_) {}
                };

                // 关闭（含 Esc、点遮罩）后作废在途请求，晚到的结果不会写进下一次打开的面板。
                var baseClose = window.closeModal;
                window.closeModal = function(id) {
                    if (id === MODAL_ID) session++;
                    return baseClose.apply(this, arguments);
                };
                window.closePostStatsModal = function() {
                    session++;
                    if (typeof window.closeModal === 'function') window.closeModal(MODAL_ID);
                    else { var modal = byId(MODAL_ID); if (modal) modal.classList.remove('active'); }
                };

                document.addEventListener('click', function(event) {
                    var target = event.target && event.target.closest ? event.target : null;
                    if (!target) return;
                    var retry = target.closest('.post-stats-retry');
                    if (retry) {
                        var modal = byId(MODAL_ID), kind = retry.getAttribute('data-stat-retry'), state = panelStates[kind];
                        if (modal && state && !state.loading) { event.preventDefault(); load(kind, modal.getAttribute('data-post-id'), session, state); }
                        return;
                    }
                    var link = target.closest('.post-stat-link');
                    if (!link) return;
                    var host = link.closest('.post[data-post-id]');
                    var postId = host ? host.getAttribute('data-post-id') : (link.closest('#postDetailBody') ? window.__xtjPostDetailCurrentId : '');
                    if (!postId) return;
                    event.preventDefault(); event.stopPropagation();
                    window.openPostStatsPanel(postId);
                }, true);
            })();
