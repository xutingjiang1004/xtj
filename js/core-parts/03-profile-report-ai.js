/**
 * core-parts/03-profile-report-ai.js
 * Profile card, activity, reports, cat-AI comment polling
 * Lines from original core.js: 2850-4752
 * DO NOT edit js/core.js directly — edit this file, then run: node scripts/assemble-core.js
 */

            // ★ 2026-09-26（审计 P2-26）：进入 querySelector 属性选择器的动态值必须转义。
            //   评论/状态节点的 data-comment-id 目前是服务端 UUID（不可注入），但
            //   restoreCatAiRetryableStatuses 等路径会从 localStorage 键名后缀还原 id，
            //   一旦值里出现 " 或 ] 就会抛 DOMException 并中断整段 AI 评论状态恢复。
            //   CSS.escape 不支持时退化为手工转义引号与反斜杠。
            function catAiCssValue(v) {
                var s = String(v == null ? '' : v);
                if (window.CSS && typeof window.CSS.escape === 'function') {
                    try { return window.CSS.escape(s); } catch (e) { /* 落到手工转义 */ }
                }
                var out = '';
                for (var i = 0; i < s.length; i++) {
                    var ch = s.charAt(i);
                    if (ch === '"' || ch === '\\' || ch === ']' || ch === '[' || ch === "'") out += '\\' + ch;
                    else out += ch;
                }
                return out;
            }

            // ========== 查看用户资料卡 ==========
            let upcTargetUser = null;
            // S7 修复：资料卡请求代次号，防止快速切换用户时旧响应覆盖新用户资料
            let upcRequestSeq = 0;

            window.openUserProfile = async function(userName) {
                if (typeof window.closePostToolsMenu === 'function') window.closePostToolsMenu(true);
                // P-03 修复：若浏览/点赞统计弹窗(#postStatsModal, z-index:2200)或帖子详情弹窗
                // (#postDetailModal, z-index:110)正开着，先走 closeModal 关闭它们，
                // 避免被置 inert=true 后仍盖在 z-index:105 的 #userProfileModal 上方锁死页面。
                try {
                    if (typeof window.closePostStatsModal === 'function') window.closePostStatsModal();
                    else if (typeof closeModal === 'function') closeModal('postStatsModal');
                    else { var _ps = document.getElementById('postStatsModal'); if (_ps) _ps.classList.remove('active'); }
                } catch (_) {}
                try {
                    var _pd = document.getElementById('postDetailModal');
                    if (_pd && _pd.classList.contains('active')) {
                        if (typeof closeModal === 'function') closeModal('postDetailModal');
                        else _pd.classList.remove('active');
                    }
                } catch (_) {}
                upcTargetUser = userName;
                var _seq = ++upcRequestSeq;
                // ★ 审计修复：upcName/upcLogin/upcMsgBtn 此前直接取用无守卫（与下方
                //   avatarEl 的 `if (!avatarEl) return` 不对称），元素缺失时 TypeError
                //   会导致资料卡打不开。统一获取 + 前置守卫。
                var upcNameEl = document.getElementById('upcName');
                var upcLoginEl = document.getElementById('upcLogin');
                var msgBtn = document.getElementById('upcMsgBtn');
                if (!upcNameEl || !upcLoginEl || !msgBtn) return;
                upcNameEl.textContent = userName;
                upcLoginEl.textContent = '最近登录：加载中...';
                // ★ 2026-12-08（审计 04 L-16）：切用户时先清空签名槽位，防上一个用户的签名
                //   在新数据回来前残留。签名本体由服务端 /api/profile/posts/:userName 经
                //   publicProfile 返回（profile.signature，已有字段、无需补接口/迁移），
                //   openUserProfile 下方触发的 __xtjOpenAuthorPosts 取回后由 author-posts.js
                //   的 render 填入 #authorPostsSignature（index.html 里的固定槽位）。
                var upcSigEl = document.getElementById('authorPostsSignature');
                if (upcSigEl) upcSigEl.textContent = '';
                
                var avatarEl = document.getElementById('upcAvatar');
                if (!avatarEl) return;
                // Tap the picture to see it large (the 1080px rendition; the 192px one is shown first).
                avatarEl.setAttribute('role', 'button'); avatarEl.setAttribute('tabindex', '0'); avatarEl.setAttribute('aria-label', '查看头像大图');
                avatarEl.onclick = function() {
                    var small = getAvatarUrl(upcTargetUser);
                    if (!small || !avatarEl.querySelector('img') || typeof window.openPostImagePreview !== 'function') return;
                    var large = /\/api\/avatar\/image\//.test(small) ? small + (small.indexOf('?') >= 0 ? '&' : '?') + 'size=large' : small;
                    avatarEl.setAttribute('data-thumb-src', small);
                    avatarEl.setAttribute('data-preview-source', 'profile');
                    avatarEl.setAttribute('data-preview-user', String(upcTargetUser || ''));
                    window.openPostImagePreview(large, avatarEl);
                };
                avatarEl.onkeydown = function(event) { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); avatarEl.onclick(); } };
                // localStorage 取头像缓存，失败用字母占位
                var showAvatar = getAvatarUrl(userName);
                if (!showAvatar && userName === currentUser) {
                    try {
                        var cachedAvatars = readAvatarCacheFromStorage();
                        if (cachedAvatars[currentUser]) {
                            avatarCache[currentUser] = cachedAvatars[currentUser];
                            showAvatar = cachedAvatars[currentUser].url || null;
                        }
                    } catch(e) {}
                }
                if (showAvatar) {
                    avatarEl.innerHTML = '<img decoding="async" src="' + escapeHtml(sanitizeUrl(showAvatar)) + '" alt="头像">';
                } else {
                    avatarEl.innerHTML = '<span id="upcAvatarText">' + escapeHtml((Array.from(String(userName || '?'))[0] || '?').toUpperCase()) + '</span>';
                }
                
                if (userName === currentUser) {
                    msgBtn.classList.add('is-self');
                    msgBtn.textContent = '这是你自己';
                    msgBtn.disabled = true;
                    msgBtn.style.opacity = '1';
                } else if (!currentUser) {
                    msgBtn.classList.remove('is-self');
                    msgBtn.textContent = '请先登录再发消息';
                    msgBtn.disabled = true;
                    msgBtn.style.opacity = '0.5';
                } else {
                    msgBtn.classList.remove('is-self');
                    msgBtn.textContent = '发消息';
                    msgBtn.disabled = false;
                    msgBtn.style.opacity = '1';
                }
                
                openModal('userProfileModal');
                if (typeof window.__xtjOpenAuthorPosts === 'function') window.__xtjOpenAuthorPosts(userName);
                
                // 加载用户头像
                try {
                    // 当前用户优先使用localStorage缓存
                    if (userName === currentUser) {
                        try {
                            var cv = readAvatarCacheFromStorage();
                            if (cv[currentUser]) {
                                avatarCache[currentUser] = cv[currentUser];
                                if (cv[currentUser].url && document.getElementById('userProfileModal').classList.contains('active')) {
                                    avatarEl.innerHTML = '<img decoding="async" src="' + escapeHtml(sanitizeUrl(cv[currentUser].url)) + '" alt="头像">';
                                }
                            }
                        } catch(e) {}
                    }

                    var avatarUrl = await fetchAvatarUrl(userName);

                    // S7 修复：响应落地前校验目标用户是否已切换，旧响应不得覆盖新资料
                    if (_seq !== upcRequestSeq || upcTargetUser !== userName) return;

                    if (avatarUrl) {
                        if (userName !== currentUser) {
                            setAvatarCacheEntry(userName, 'has_avatar', avatarUrl);
                        } else if (!getAvatarUrl(currentUser)) {
                            setAvatarCacheEntry(currentUser, 'has_avatar', avatarUrl);
                        }
                        if (document.getElementById('userProfileModal').classList.contains('active')) {
                            var url = (userName === currentUser && getAvatarUrl(currentUser)) ? getAvatarUrl(currentUser) : avatarUrl;
                            var fallbackInitial = (Array.from(String(userName || '?'))[0] || '?').toUpperCase();
                            var imgHtml = '<img decoding="async" src="' + escapeHtml(sanitizeUrl(url)) + '" alt="头像" data-initial="' + escapeHtml(fallbackInitial) + '" onerror="this.style.display=\'none\';var s=document.createElement(\'span\');s.textContent=this.getAttribute(\'data-initial\')||\'?\';s.className=\'avatar-fallback\';this.parentNode.appendChild(s);">';
                            // The same picture is already on screen: leave it alone instead of tearing it down and reloading it.
                            var shownImg = avatarEl.querySelector('img');
                            if (!(shownImg && shownImg.getAttribute('src') === sanitizeUrl(url))) avatarEl.innerHTML = imgHtml;
                            // 写入本地缓存
                            if (userName === currentUser) {
                                try { var cv = readAvatarCacheFromStorage(); cv[currentUser] = { state: 'has_avatar', url: url, fetched_at: Date.now() }; writeAvatarCacheToStorage(cv); } catch(_) {}
                            }
                        }
                    }
                    
                    // 隐私收紧：__user_info__ 匿名密钥读不到（RLS 035/055），本人的资料只经服务端
                    // /api/user/profile 取；非本人不发请求，直接显示占位。
                    var ownSnapshot = null;
                    if (userName === currentUser) ownSnapshot = await loadCurrentUserInfoSnapshot(userName);

                    // S7 修复：同上，用户已切换则丢弃本次结果
                    if (_seq !== upcRequestSeq || upcTargetUser !== userName) return;

                    var lastLoginTime = ownSnapshot && ownSnapshot.last_login ? window.safeParseDate(ownSnapshot.last_login) : null;
                    upcLoginEl.textContent = lastLoginTime && Number.isFinite(lastLoginTime.getTime())
                        ? '最近登录：' + lastLoginTime.toLocaleString()
                        : '最近登录：-';
                } catch(e) {
                    if (_seq !== upcRequestSeq || upcTargetUser !== userName) return;
                    upcLoginEl.textContent = '最近登录：加载失败';
                }
            };

            window.upcSendMessage = function() {
                if (!upcTargetUser || !currentUser) return;
                if (isUserMuted()) { showToast("您已被禁言，无法发送消息"); return; }
                var target = upcTargetUser;
                closeModal('userProfileModal');
                setTimeout(function() { openChat(target); }, 300);
            };

            // ========== 个人资料详情功能 ==========
            window.openProfileDetail = async function() {
                if (!currentUser) {
                    openAuthModal('login');
                    return;
                }
                
                var profileOwner = currentUser;
                document.getElementById("profileDetailRegTime").textContent = "读取中…";
                openModal("profileDetailModal");
                loadProfileAvatar();
                // 打开个人资料详情
                document.getElementById('profileDetailName').textContent = currentUser;
                document.getElementById('profileDetailId').textContent = currentUser;
                
                // Only the authenticated server can read the account's creation fact.
                var profileEpoch = _authStateEpoch;
                try {
                    var response = await window.xtjProtectedFetch('/api/user/profile', { authOwner: profileOwner, authEpoch: profileEpoch });
                    var body = response && await response.json();
                    if (currentUser !== profileOwner || _authStateEpoch !== profileEpoch) return;
                    if (!response || !response.ok || !body || !body.ok) throw new Error('profile_unavailable');
                    var registered = body.registered_at && new Date(body.registered_at);
                    document.getElementById('profileDetailRegTime').textContent = registered && Number.isFinite(registered.getTime())
                        ? registered.toLocaleString('zh-CN') : '未保留注册时间';
                } catch (error) {
                    if (currentUser !== profileOwner || _authStateEpoch !== profileEpoch) return;
                    document.getElementById('profileDetailRegTime').textContent = '暂时无法读取，请重新打开重试';
                }
            };

            var profileAvatarRequestSeq = 0;
            async function loadProfileAvatar() {
                var avatarOwner = currentUser, avatarEpoch = _authStateEpoch, seq = ++profileAvatarRequestSeq;
                var avatarEl = document.getElementById('profileDetailAvatar');
                if (!avatarEl || !avatarOwner) return;
                function isCurrent() { return currentUser === avatarOwner && _authStateEpoch === avatarEpoch && seq === profileAvatarRequestSeq; }
                function placeholder() { if (isCurrent()) avatarEl.textContent = avatarOwner.charAt(0).toUpperCase(); }
                async function displayAvatar(url) {
                    if (!url || !isCurrent()) return false;
                    var safeUrl = sanitizeUrl(url);
                    if (!safeUrl) return false;
                    var img = new Image();
                    img.alt = '头像'; img.decoding = 'async';
                    try {
                        await new Promise(function(resolve, reject) {
                            var timer = setTimeout(function() { reject(new Error('avatar_timeout')); }, 10000);
                            img.onload = function() { clearTimeout(timer); resolve(); };
                            img.onerror = function() { clearTimeout(timer); reject(new Error('avatar_unavailable')); };
                            img.src = safeUrl;
                        });
                        if (typeof img.decode === 'function') await img.decode();
                        if (!isCurrent() || getAvatarUrl(avatarOwner) !== url) return false;
                        avatarEl.replaceChildren(img);
                        return true;
                    } catch (_) {
                        if (isCurrent() && getAvatarUrl(avatarOwner) === url) {
                            delete avatarCache[avatarOwner];
                            try { var cv = readAvatarCacheFromStorage(); delete cv[avatarOwner]; writeAvatarCacheToStorage(cv); } catch (_) {}
                            placeholder();
                        }
                        return false;
                    }
                }
                try {
                    var stored = readAvatarCacheFromStorage()[avatarOwner];
                    if (stored && (!avatarCache[avatarOwner] || Number(stored.fetched_at) > Number(avatarCache[avatarOwner].fetched_at))) avatarCache[avatarOwner] = stored;
                } catch (_) {}
                var cachedUrl = getAvatarUrl(avatarOwner);
                if (cachedUrl) await displayAvatar(cachedUrl); else placeholder();
                if (!isCurrent()) return;
                var avatarUrl = await fetchAvatarUrl(avatarOwner);
                if (!isCurrent()) return;
                if (avatarUrl) {
                    await displayAvatar(avatarUrl);
                    if (!isCurrent() || getAvatarUrl(avatarOwner) !== avatarUrl) return;
                    try { var cv = readAvatarCacheFromStorage(); cv[avatarOwner] = avatarCache[avatarOwner]; writeAvatarCacheToStorage(cv); } catch (_) {}
                } else placeholder();
            }

            function compressImage(file, maxW, maxH, quality) {
                return new Promise(function(resolve, reject) {
                    var img = new Image();
                    var url = URL.createObjectURL(file);
                    img.onload = function() {
                        URL.revokeObjectURL(url);
                        var w = img.width, h = img.height;
                        if (w > maxW || h > maxH) {
                            var ratio = Math.min(maxW / w, maxH / h);
                            w = Math.round(w * ratio);
                            h = Math.round(h * ratio);
                        }
                        // 使用 createImageBitmap 进行图片压缩（若支持）
                        if (window.createImageBitmap) {
                            createImageBitmap(img, {
                                resizeWidth: w,
                                resizeHeight: h,
                                resizeQuality: 'high'
                            }).then(function(bitmap) {
                                var canvas = document.createElement('canvas');
                                canvas.width = bitmap.width;
                                canvas.height = bitmap.height;
                                var ctx = canvas.getContext('2d');
                                ctx.drawImage(bitmap, 0, 0);
                                bitmap.close();
                                resolve(canvas.toDataURL('image/jpeg', quality));
                            }).catch(function() {
                                // fallback: 使用 canvas 压缩
                                fallbackCompress(img, w, h, quality, resolve);
                            });
                        } else {
                            fallbackCompress(img, w, h, quality, resolve);
                        }
                    };
                    img.onerror = function() { URL.revokeObjectURL(url); reject(new Error('图片加载失败')); };
                    img.src = url;
                });
            }
            function fallbackCompress(img, w, h, quality, resolve) {
                var canvas = document.createElement('canvas');
                canvas.width = w;
                canvas.height = h;
                var ctx = canvas.getContext('2d');
                ctx.drawImage(img, 0, 0, w, h);
                resolve(canvas.toDataURL('image/jpeg', quality));
            }
            window.compressImage = compressImage;

            window.triggerAvatarUpload = function() {
                document.getElementById('avatarUploadInput').click();
            };

            window.handleAvatarUpload = async function(event) {
                const file = event.target.files[0];
                if (!file) return;
                var avatarOwner=currentUser,avatarEpoch=_authStateEpoch;
                function avatarOwnerActive(){return !!avatarOwner&&currentUser===avatarOwner&&_authStateEpoch===avatarEpoch;}
                if(!avatarOwnerActive())return;
                
                if (!file.type.startsWith('image/')) {
                    showToast('请选择图片文件');
                    return;
                }
                // ★ 修复 S5：前端同样拒绝 SVG（服务端已拒），避免 SVG 先上传到公共桶、
                // 后端再拒绝造成的"存储桶残留可执行脚本文件"窗口。
                if (/\.svgz?$/i.test(String(file.name || '')) || file.type === 'image/svg+xml') {
                    showToast('不支持 SVG 头像（存在安全风险）');
                    return;
                }
                
                if (file.size > 10 * 1024 * 1024) {
                    showToast('图片大小不能超过10MB');
                    return;
                }
                
                showToast('正在压缩并上传头像..');
                
                try {
                    // ★ 修复：compressImage 此前定义了却从未被调用，原图直传（浪费带宽/存储）。
                    // 仅对大文件（>1.5MB）压缩为 JPEG 再上传；小图保持原样避免透明背景被压平，
                    // 压缩失败则回退原图上传，不影响可用性。
                    var uploadFile = file;
                    var path = buildStorageUploadPath('avatars', file.name);
                    if (file.size > 1.5 * 1024 * 1024) {
                        try {
                            var compressedDataUrl = await compressImage(file, 1024, 1024, 0.82);
                            if (compressedDataUrl && compressedDataUrl.length > 0) {
                                var compressedBlob = await (await window.fetch(compressedDataUrl)).blob();
                                if (compressedBlob && compressedBlob.size > 0 && compressedBlob.size < file.size) {
                                    uploadFile = compressedBlob;
                                    path = buildStorageUploadPath('avatars', 'avatar-' + Date.now() + '.jpg');
                                }
                            }
                        } catch (compressErr) { console.warn('[avatar] compress failed, upload raw', compressErr); }
                    }
                    
                    // 上传到 Supabase Storage
                    if(!avatarOwnerActive())return;
                    if (/\.(svgz?|html?|xml|swf)$/i.test(String(file && file.name || '')) || /^image\/svg\+xml/i.test(String(file && file.type || ''))) {
                        throw new Error('file type not allowed');
                    }
                    const { error: uploadErr } = await sb.storage.from('uploads').upload(path, uploadFile);
                    if (uploadErr) throw uploadErr;
                    
                    // 获取 Public URL
                    const avatarUrl = sb.storage.from('uploads').getPublicUrl(path).data.publicUrl;
                    if(!avatarOwnerActive())return;
                    
                    // 头像记录必须由服务端校验当前用户并写入，不能在 anon
                    // 客户端保留一条绕过 RLS/归属校验的旧写入路径。
                    try {
                        if (typeof window.API_BASE !== 'string' || !window.API_BASE) {
                            throw new Error('头像服务不可用');
                        }
                        var avAuthHeaders = (typeof window.getUserAuthHeaders === 'function') ? await window.getUserAuthHeaders() : {};
                        if(!avatarOwnerActive())return;
                        var avResp = await fetch(window.API_BASE.replace(/\/$/, '') + '/api/avatar', {
                            method: 'POST',
                            headers: Object.assign({ 'Content-Type': 'application/json' }, avAuthHeaders || {}),
                            body: JSON.stringify({ media_url: avatarUrl })
                        });
                        var avData = await avResp.json().catch(function() { return {}; });
                        if(!avatarOwnerActive())return;
                        if (!avResp.ok || !avData || !avData.ok) {
                            throw new Error((avData && avData.error) || '头像保存失败');
                        }
                    } catch (avErr) {
                        if(!avatarOwnerActive())return;
                        // The request may have committed before its response
                        // was lost. Confirm ownership server-side before
                        // deleting the uploaded object, otherwise a valid
                        // avatar row can point at a deleted file.
                        var avatarCommitted = false;
                        try {
                            var statusAuthHeaders = (typeof window.getUserAuthHeaders === 'function') ? await window.getUserAuthHeaders() : {};
                            var statusResp = await fetch(window.API_BASE.replace(/\/$/, '') + '/api/avatar/status', {
                                method: 'POST',
                                headers: Object.assign({ 'Content-Type': 'application/json' }, statusAuthHeaders || {}),
                                credentials: 'include',
                                body: JSON.stringify({ media_url: avatarUrl })
                            });
                            var statusData = await statusResp.json().catch(function() { return {}; });
                            avatarCommitted = !!(statusResp.ok && statusData && statusData.committed);
                        } catch (statusErr) {}
                        if(!avatarOwnerActive())return;
                        if (avatarCommitted) {
                            setAvatarCacheEntry(currentUser, 'has_avatar', avatarUrl);
                            try {
                                var committedCache = readAvatarCacheFromStorage();
                                committedCache[currentUser] = { state: 'has_avatar', url: avatarUrl, fetched_at: Date.now() };
                                writeAvatarCacheToStorage(committedCache);
                            } catch (cacheErr) {}
                            updateAllAvatarElements(avatarUrl);
                            showToast('头像已更新');
                            event.target.value = '';
                            return;
                        }
                        try { await sb.storage.from('uploads').remove([path]); } catch (cleanupErr) {}
                        showToast('头像上传失败: ' + (avErr && avErr.message || '网络错误'));
                        event.target.value = '';
                        return;
                    }
                    
                    setAvatarCacheEntry(currentUser, 'has_avatar', avatarUrl);
                    // 保存到localStorage持久化存储
                    try {
                        var cachedAvatars = readAvatarCacheFromStorage();
                        cachedAvatars[currentUser] = { state: 'has_avatar', url: avatarUrl, fetched_at: Date.now() };
                        writeAvatarCacheToStorage(cachedAvatars);
                    } catch(e) {}
                    updateAllAvatarElements(avatarUrl);

                    showToast('头像更新成功');
                    window.safeStorage.remove(CACHE_KEY);
                    await loadFeed(true);
                    if(!avatarOwnerActive())return;
                    setAvatarCacheEntry(currentUser, 'has_avatar', avatarUrl);
                    updateAllAvatarElements(avatarUrl);
                } catch(e) {
                    console.error("上传头像失败:", e);
                    showToast('上传失败，请重试');
                }
                
                event.target.value = '';
            };

            function updateAllAvatarElements(avatarUrl) {
                var safeUrl = escapeHtml(sanitizeUrl(avatarUrl));
                if (!safeUrl) return;
                var avatarContent = renderAvatarContent(currentUser, avatarUrl);
                window.dispatchEvent(new CustomEvent('xtj:avatar-updated',{detail:{username:currentUser,url:avatarUrl}}));
                var els = [
                    document.getElementById('profileAvatar'),
                    document.getElementById('myAvatar'),
                    document.getElementById('upcAvatar')
                ];
                els.forEach(function(el) {
                    if (el) {
                        el.innerHTML = avatarContent;
                    }
                });
                var pda = document.getElementById('profileDetailAvatar');
                if (pda && avatarUrl) {
                    var dImg = document.createElement('img');
                    dImg.src = sanitizeUrl(avatarUrl);
                    dImg.alt = '头像';
                    dImg.style.width = '100%';
                    dImg.style.height = '100%';
                    dImg.style.objectFit = 'cover';
                    dImg.style.borderRadius = '50%';
                    pda.replaceChildren(dImg);
                }
                document.querySelectorAll('#feed .post .avatar').forEach(function(el) {
                    var header = el.closest('.post-header');
                    if (header) {
                        var nameEl = header.querySelector('.user-name');
                        if (nameEl && nameEl.textContent === currentUser) {
                            el.innerHTML = avatarContent;
                        }
                    }
                });
                document.querySelectorAll('#dockChatMessages .chat-msg-avatar').forEach(function(el) {
                    if (el.closest('.chat-msg-row.sent')) {
                        el.innerHTML = avatarContent;
                    }
                });
                document.querySelectorAll('#dockChatList .chat-list-item').forEach(function(el) {
                    var nameEl = el.querySelector('.cli-name');
                    if (nameEl && nameEl.textContent === currentUser) {
                        var avEl = el.querySelector('.cli-avatar');
                        if (avEl) {
                            avEl.innerHTML = avatarContent;
                        }
                    }
                });
            }


            window.doLogoutFromProfile = function() {
                closeModal('profileDetailModal');
                doLogout();
            };

            // 「我的」页面里的注销账号入口：二次确认 + 再输入一次当前密码。
            // 注销只清账号本身（登录、个人资料、头像、私有 AI 数据），发过的帖子、照片、评论、点赞和聊天消息都会保留。
            var _isDeactivating = false;
            window.deactivateMyAccount = async function () {
                if (_isDeactivating) return;
                var owner = currentUser || window.currentUser || '';
                if (!owner) { showToast('请先登录'); return; }
                _isDeactivating = true;
                try {
                    var sure = await window.xtjConfirm('注销账号', '注销后这个账号无法再登录，也无法恢复；头像会变回默认头像，邮箱、设备与位置记录和 AI 私有数据会被清除，昵称不能再被注册。你发过的帖子、照片、视频、评论、点赞和聊天消息都会保留。', '继续注销');
                    if (!sure) return;
                    var password = await window.xtjPrompt('确认注销', '请输入当前密码以确认是你本人操作', '', 128, { type: 'password', okText: '注销账号' });
                    if (password === null) return;
                    if (!password) { showToast('请输入当前密码'); return; }
                    var response, data = null;
                    try {
                        response = await window.xtjProtectedFetch('/api/user/deactivate', { method: 'POST', body: JSON.stringify({ password: password }) });
                        try { data = await response.json(); } catch (_) { data = null; }
                    } catch (_) { showToast('网络异常，请稍后重试'); return; }
                    if (!response.ok || !data || !data.ok) {
                        showToast(response && response.status === 401 && data && data.code === 'wrong_password' ? '密码不正确' : ((data && data.error) || '注销失败，请稍后重试'));
                        return;
                    }
                    closeModal('profileDetailModal');
                    await window.doLogout();
                    showToast('账号已注销，你发布的内容会继续保留');
                } finally {
                    _isDeactivating = false;
                }
            };

            window.switchAccount = function() {
                closeModal('profileDetailModal');
                window.doLogout();
                openAuthModal('login');
            };

            var _isLoggingOut = false;
            window.doLogout = async function () {
                if (_isLoggingOut) return;
                _isLoggingOut = true;
                try {
                try { if (typeof window.xtjStopLocationSharing === 'function') window.xtjStopLocationSharing('位置共享已关闭'); } catch (e) {}

                var savedToken = '';
                var savedUser = '';
                try { savedToken = getUserToken() || ''; } catch (e) {}
                try { savedUser = currentUser || window.currentUser || ''; } catch (e) {}

                // Send revocation with the saved credentials, while clearing the local UI immediately.
                try { clearPendingRefreshRequest(); } catch (e) {}
                _authStateEpoch++;
                var logoutAbortCtl = typeof AbortController === 'function' ? new AbortController() : null;
                var logoutTimeoutTimer = logoutAbortCtl ? setTimeout(function(){ logoutAbortCtl.abort(); }, 8000) : null;
                var logoutHeaders = { 'Content-Type': 'application/json' };
                if (savedToken) logoutHeaders.Authorization = 'Bearer ' + savedToken;
                // CH-A2 修复：登出前尽力解绑当前浏览器的 Web Push 订阅（服务端 + 本地），
                // 避免换号后新账号订阅同一浏览器 endpoint 被后端返回 409 永久锁死。
                var pushUnsubscribeRequest = Promise.resolve().then(async function () {
                    if (!savedUser || !navigator.serviceWorker || !navigator.serviceWorker.getRegistration) return;
                    var reg = await navigator.serviceWorker.getRegistration().catch(function () { return null; });
                    if (!reg || !reg.pushManager || !reg.pushManager.getSubscription) return;
                    var sub = await reg.pushManager.getSubscription().catch(function () { return null; });
                    if (!sub) return;
                    if (sub.endpoint) {
                        await fetch(API_BASE + '/api/chat/push/unsubscribe', {
                            method: 'POST', credentials: 'include', headers: logoutHeaders,
                            body: JSON.stringify({ endpoint: sub.endpoint })
                        }).catch(function () {});
                    }
                    await sub.unsubscribe().catch(function () {});
                }).catch(function () {});
                var logoutRequest = Promise.resolve().then(function(){
                    return pushUnsubscribeRequest;
                }).then(function(){
                    return fetch(API_BASE + '/api/user/logout', {
                        method: 'POST', credentials: 'include', headers: logoutHeaders,
                        signal: logoutAbortCtl ? logoutAbortCtl.signal : undefined
                    });
                }).catch(function(error){
                    console.error('API logout failed (local session already cleared):', error);
                }).finally(function(){ if (logoutTimeoutTimer) clearTimeout(logoutTimeoutTimer); });
                window.__xtjLogoutPending = logoutRequest;
                closeModal('profileDetailModal');
                closeModal('profileActivityModal');
                // FIX PROF-02 + P-35: 登出时关闭全部已开弹窗（含浏览/点赞统计与公告），清举报角标，
                // 否则旧账号界面盖在页面上，并让 07 的焦点表面把背景判为 inert。
                ['userProfileModal', 'reportHistoryModal', 'reportModal', 'postDetailModal', 'delModal', 'statModal', 'postStatsModal', 'announcementModal'].forEach(function (modalId) {
                    try {
                        if (modalId === 'postStatsModal' && typeof window.closePostStatsModal === 'function') window.closePostStatsModal();
                        else if (modalId === 'announcementModal' && typeof window.closeAnnouncementModal === 'function') window.closeAnnouncementModal();
                        else if (typeof closeModal === 'function') closeModal(modalId);
                    } catch (eModal) {}
                });
                ['reportBtnBadge', 'navReportBadge'].forEach(function (badgeId) {
                    try { var b = document.getElementById(badgeId); if (b) { b.textContent = ''; b.style.display = 'none'; b.classList.remove('show'); } } catch (_) {}
                });

                // Clear credentials & user identity BEFORE aborting AI/background tasks so cleanup sees clean guest state
                try { if (typeof window.clearAiHistoryCacheForUser === 'function') window.clearAiHistoryCacheForUser(); } catch(e) {}
                try { _lastRefreshUser = ''; } catch (e) {}
                window.__xtjServerIsAdmin = false;
                window.__xtjServerIsAdminOwner = '';
                clearUserToken();
                lastUserSessionWriteAt = 0;
                currentUser = '';
                window.currentUser = '';
                window._lastKnownUser = '';
                window._xtjCanonicalUser = '';
                window._xtjAuthState = 'unauthenticated';
                try {
                    userRestrictions = { is_banned: false, is_blacklisted: false, is_muted: false };
                } catch (e) {}
                try {
                    profileActivityState.requestGeneration++;
                    profileActivityState.likes = [];
                    profileActivityState.comments = [];
                    profileActivityState.reports = [];
                    profileActivityState.posts = {};
                    profileActivityState.totals = { posts: 0, likes: 0, comments: 0, reports: 0 };
                    profileActivityState.modalKind = '';
                    profileActivityState.loadedUser = '';
                    profileActivityState.loading = false;
                    profileActivityState.loadingUser = '';
                    profileActivityState.lastLoadedAt = 0;
                } catch (e) {}

                try {
                    if (typeof window.__xtjAbortAiRequests === 'function') window.__xtjAbortAiRequests();
                } catch (e) {}
                try { if (window.XTJVoiceTranscription) window.XTJVoiceTranscription.reset(); } catch (e) {}
                try {
                    // Phase 3-P0-2: 使用统一清理函数，替代分散的内联清理
                    if (typeof cancelCatAiTask === 'function') cancelCatAiTask();
                } catch (e) {}
                try { stopRestrictionPolling(); } catch (e) {}
                try { stopDMPolling(); } catch (e) {}
                try { stopReportReplyPolling(); } catch (e) {}
                try { if (chatRealtime) { sb.removeChannel(chatRealtime); chatRealtime = null; } } catch (e) {}
                try { if (commentRealtime) { sb.removeChannel(commentRealtime); commentRealtime = null; } } catch (e) {}
                try { if (likesRealtime) { sb.removeChannel(likesRealtime); likesRealtime = null; } } catch (e) {}
                window.__likesSubEpoch = (window.__likesSubEpoch || 0) + 1;
                try { if (annRealtime) { sb.removeChannel(annRealtime); annRealtime = null; } } catch (e) {}

                try { sessionStorage.removeItem('xtj_pw_hash'); } catch(e) {}
                try { window.safeStorage.remove('xtj_pw_hash'); } catch(e) {}
                try { window.safeStorage.remove('xtj_user'); } catch(e) {}
                try { window.safeStorage.remove(USER_SESSION_KEY); } catch(e) {}
                try { sessionStorage.removeItem('xtj_user'); } catch(e) {}
                try { window.safeStorage.remove('xtj_ai_history'); } catch(e) {}
                try { sessionStorage.removeItem('xtj_ai_history'); } catch(e) {}
                try { window.safeStorage.remove('xtj_profile_cache'); } catch(e) {}
                try { sessionStorage.removeItem('xtj_profile_cache'); } catch(e) {}
                try { avatarCache = {}; } catch(e) {}
                try { window.safeStorage.remove(AVATAR_CACHE_KEY); } catch(e) {}

                try { if (typeof window.xtjClearOriginalMediaCache === 'function') window.xtjClearOriginalMediaCache(); } catch(e) {}
                try { if (typeof window.__xtjResetDmUidHash === 'function') window.__xtjResetDmUidHash(); } catch(e) {}
                try { if (window.__xtjResetPhotoWallAccess) window.__xtjResetPhotoWallAccess(); } catch(e) {}
                try { if (window.__xtjResetPostState) window.__xtjResetPostState(); } catch(e) {}
                try { if (window.__xtjResetDmNotifications) window.__xtjResetDmNotifications(); } catch(e) {}
                try { if (typeof window.__xtjResetDmBroadcast === 'function') window.__xtjResetDmBroadcast(); } catch(e) {}
                window.currentUserInfoSnapshot = null;
                _chatCache = {};
                // ★ 2026-09-25 修复（审计 H-4）：连渲染态一起清。只清内存缓存不够——
                //   桌面分屏下 #dockChatMessages 里的气泡仍留在 DOM 中，且
                //   renderDockChatDesktopEmptyState 会因 dataset.chatUser 未变而跳过重绘，
                //   结果是登出后仍能看到上一个账号的完整聊天记录。
                try { if (typeof window.__xtjResetChatPanels === 'function') window.__xtjResetChatPanels(); } catch(e) {}
                // M-2d: 登出时复位聊天面板会话状态，防止切换账号后残留上一账号的
                // 聊天标题/渲染签名，导致串号或列表不刷新
                try { dockChatActiveUser = null; } catch(e) {}
                try { _dockChatListRenderSignature = ''; } catch(e) {}
                try { _chatRenderSignature = {}; } catch(e) {}
                window.dockChatListCacheTime = 0;
                // L11 修复：登出时断开浏览量 Observer 并清空跨会话缓存，避免单页长开内存缓慢增长
                try { if (typeof window.__xtjCleanupObservers === 'function') window.__xtjCleanupObservers(); } catch(e) {}
                try { if (typeof window.viewTracked === 'object' && window.viewTracked.clear) window.viewTracked.clear(); } catch(e) {}
                try { if (typeof window.postInfoCache === 'object') { Object.keys(window.postInfoCache).forEach(function(k) { delete window.postInfoCache[k]; }); } } catch(e) {}

                var xtjKeys = [];
                // H-36: 登出只清除会话相关键，保留用户偏好与设备身份：
                // xtj-theme（主题偏好，theme-toggle.js 实际使用连字符 key）、xtj_device_id（设备 ID，设备追踪）、
                // xtj_pending_behavior（未上报的遥测队列）。
                // ★ 修复：新增 xtj_report_reply_check（举报回复提醒）、
                //   xtj_current_tab（最近停留 tab）等用户偏好键，避免登出静默重置用户设置。
                //   ★ 04 L-13：xtj-notif 已从保留键里删除——该键从未被写入，是死键。
                var xtjPreserveKeys = {
                    'xtj-theme': 1,
                    'xtj_theme': 1,
                    'xtj_device_id': 1,
                    'xtj_pending_refresh_request': 1,
                    'xtj_pending_behavior': 1,
                    'xtj_report_reply_check': 1,
                    'xtj_current_tab': 1
                };
                try {
                    for (var i = 0; i < localStorage.length; i++) {
                        var key = localStorage.key(i);
                        if (key && (key.indexOf('xtj_') === 0 || key.indexOf('xtj-') === 0) && !xtjPreserveKeys[key]) {
                            xtjKeys.push(key);
                        }
                    }
                } catch (e) {}
                xtjKeys.forEach(function(k) {
                    try { window.safeStorage.remove(k); } catch(e) {}
                });
                clearUserSessionStorage();
                try {
                    var loginNick = document.getElementById('loginNickInp');
                    var loginPw = document.getElementById('loginPwInp');
                    var regNick = document.getElementById('regNickInp');
                    var regPw = document.getElementById('regPwInp');
                    if (loginNick) loginNick.value = '';
                    if (loginPw) loginPw.value = '';
                    if (regNick) regNick.value = '';
                    if (regPw) regPw.value = '';
                } catch (e) {}
                // FIX PROF-02 + P-08: 滚动锁按当前弹窗状态重算，不再无条件写死，避免与 07 打架。
                try { if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock(); else document.body.style.overflow = ''; }
                catch (eBodyLock) { document.body.style.overflow = ''; }

                try { if (typeof window.__xtjBroadcastLogout === 'function') window.__xtjBroadcastLogout('manual'); } catch(e) {}
                try { if (typeof window.queueBehavior === 'function') window.queueBehavior('logout', '用户退出登录'); } catch(e) {}

                showToast('已退出登录');
                try { await initUI(); } catch (e) {}
                initialLoad(true).catch(function() {});
                await logoutRequest;
                if (window.__xtjLogoutPending === logoutRequest) window.__xtjLogoutPending = null;
                } finally {
                    _isLoggingOut = false;
                }
            };

            // 处理"我的"页面卡片点击
            window.handleProfileCardClick = function() {
                if (currentUser) {
                    // 已登录：打开个人资料详情
                    openProfileDetail();
                } else {
                    // 未登录：弹出登录框
                    openAuthModal('login');
                }
            };

            var profileActivityState = {
                likes: [],
                comments: [],
                reports: [],
                posts: {},
                totals: {
                    posts: 0,
                    likes: 0,
                    comments: 0,
                    reports: 0
                },
                modalKind: '',
                loadedUser: '',
                loading: false,
                loadingUser: '',
                requestGeneration: 0,
                lastLoadedAt: 0
            };

            var personalRecords = { owner: '', totals: {}, summaryAt: 0, summarySeq: 0, seq: 0, kind: '', cursor: null, loading: false };
            function renderProfileTotals() {
                ['posts','views','likes','comments'].forEach(function(kind) {
                    var el = document.getElementById('profile' + kind.charAt(0).toUpperCase() + kind.slice(1) + 'Count');
                    if (el) el.textContent = String(personalRecords.owner === currentUser ? personalRecords.totals[kind] || 0 : 0);
                });
            }
            async function loadPersonalRecordSummary(owner, force) {
                if (personalRecords.owner !== owner) {
                    personalRecords.owner = owner; personalRecords.totals = {}; personalRecords.summaryAt = 0;
                    personalRecords.seq++; personalRecords.kind = ''; personalRecords.loading = false;
                    var modal = document.getElementById('profileActivityModal'); if (modal) modal.classList.remove('active');
                    renderProfileTotals();
                }
                if (!owner || (!force && Date.now()-personalRecords.summaryAt < 8000)) return;
                var seq = ++personalRecords.summarySeq;
                try {
                    var response = await window.xtjProtectedFetch('/api/profile/records/summary');
                    var body = await response.json();
                    if (!response.ok || !body.ok || !body.totals || !['posts','views','likes','comments'].every(function(kind) { return Number.isFinite(body.totals[kind]); })) throw new Error('summary_unavailable');
                    if (seq !== personalRecords.summarySeq || owner !== currentUser || owner !== personalRecords.owner) return;
                    personalRecords.summaryAt = Date.now();
                    personalRecords.totals = body.totals || {}; renderProfileTotals();
                } catch (_) { if (seq === personalRecords.summarySeq) personalRecords.summaryAt = 0; }
            }

            function getProfileActivityPostMap() {
                return profileActivityState.posts || {};
            }

            function isProfileActivityBlockedPost(post) {
                if (!post) return true;
                var normalized = normalizePost(post || {});
                var mediaType = String(normalized.media_type || '');
                return mediaType === AUTH_MARKER
                    || mediaType === ADMIN_AUTH_MARKER
                    || mediaType === ADMIN_META_MARKER
                    || mediaType === DM_MARKER
                    || mediaType === REPORT_MARKER
                    || mediaType === '__avatar__'
                    || mediaType === '__user_info__'
                    || mediaType === '__photo_wall__'
                    || mediaType === '__visit__'
                    || mediaType === '__attack__'
                    || mediaType === '__user_visit__'
                    || mediaType === '__ann__'
                    || mediaType === '__email_sent__'
                    || mediaType === '__email_recipient_history__'
                    || mediaType === '__vip__'
                    || mediaType === '__vip_order__'
                    || mediaType === '__vip_plan__'
                    || mediaType === '__ai_agent_profile__'
                    || mediaType === '__ai_agent_msg__'
                    || mediaType === '__ai_agent_memory__'
                    || mediaType === '__ai_agent_config__'
                    || mediaType === '**ai_agent_memory_box**'
                    || mediaType === '**ai_agent_conv_summary**'
                    || mediaType === '**ai_agent_memory_log**'
                    || mediaType === '__user_style__'
                    || mediaType === '__revoked_token__'
                    || mediaType === '__refresh_token__';
            }

            function repairProfileActivityText(value) {
                var text = value == null ? '' : String(value);
                if (!text) return '';
                if (typeof window.__xtjUiTextRepair === 'function') {
                    try {
                        var repaired = window.__xtjUiTextRepair(text);
                        if (typeof repaired === 'string' && repaired) text = repaired;
                    } catch (e) {}
                }
                // ★ 修复：原字符类混入了 "ÃÂâ€œâ€" 这类损坏后入库的字面量；改为显式 Unicode 区间：
                // Latin-1 补充区(00A0-00FF) + Œ/œ/€ + 弯引号，覆盖常见的 UTF-8→Latin-1 乱码形态。
                if (/[\u00A0-\u00FF\u0152\u0153\u20AC\u2018\u2019\u201C\u201D\u201E]/.test(text) && !/[\u4e00-\u9fff]/.test(text)) {
                    try {
                        var utf8 = decodeURIComponent(text.split('').map(function(ch) {
                            var code = ch.charCodeAt(0);
                            return code <= 255 ? '%' + code.toString(16).padStart(2, '0') : ch;
                        }).join(''));
                        if (utf8 && utf8 !== text) text = utf8;
                    } catch (e) {}
                }
                return text.replace(/\s+/g, ' ').trim();
            }

            function getProfileActivityPost(postId) {
                var post = getProfileActivityPostMap()[String(postId)] || null;
                if (!post || isProfileActivityBlockedPost(post) || !canViewPost(post)) return null;
                return post;
            }

            // 返回列表副本（状态快照使用，避免外部数组被后续修改污染内部状态）
            function cloneProfileLikes(items) {
                return Array.isArray(items) ? items.slice() : [];
            }

            function buildProfileActivityExcerpt(value, maxLength) {
                var text = repairProfileActivityText(value || '');
                var limit = Math.max(32, Number(maxLength) || 120);
                if (!text) return '';
                return text.length > limit ? text.slice(0, limit) + '...' : text;
            }

            function profileActivitySummary(post, maxLength) {
                var normalized = normalizePost(post || {});
                var text = buildProfileActivityExcerpt(normalized.content || '', maxLength || 120);
                if (text) return text;
                if (normalized.media_type === 'video') return '视频动态';
                if (['image','photo','album'].indexOf(normalized.media_type) >= 0) return '图片动态';
                return '无文字内容';
            }

            function profileActivityMedia(post, postId) {
                var normalized = normalizePost(post || {});
                if (!normalized.media_url) return '';
                var onclick = "event.stopPropagation();openProfileActivityMedia('" + safeJsStr(String(postId || normalized.id || '')) + "')";
                if (['image','photo','album'].indexOf(normalized.media_type) >= 0) {
                    // ★ 修复（XSS 防护一致性）：媒体 URL 此前只 escapeHtml，未过 sanitizeUrl
                    //   协议白名单。media_url 来自帖子数据（用户可控），必须拒绝
                    //   javascript: / data:text/html 等可执行载荷（见 04 文件 2516 行的同类修复）。
                    var activityMediaUrl = sanitizeUrl(normalized.media_url);
                    if (!activityMediaUrl) return '';
                    return '<img class="stat-record-thumb" src="' + escapeHtml(activityMediaUrl) + '" alt="" loading="lazy" decoding="async" fetchpriority="low" onclick="' + onclick + '" />';
                }
                if (normalized.media_type === 'video') {
                    return '<div class="stat-record-thumb stat-record-thumb--video" onclick="' + onclick + '">视频</div>';
                }
                return '';
            }

            
            function buildProfileActivityListMarkup(kind, limit) {
                var isLikes = kind === 'likes';
                var items = isLikes ? (profileActivityState.likes || []) : (profileActivityState.comments || []);
                var totals = profileActivityState.totals || {};
                var exactCount = isLikes ? (totals.likes || 0) : (totals.comments || 0);
                if (!currentUser) {
                    return {
                        html: '<div class="profile-activity-empty">登录后，这里会显示你的点赞和评论记录。</div>',
                        totalCount: 0
                    };
                }
                if (!items.length) {
                    return {
                        html: '<div class="profile-activity-empty">' + (isLikes ? '你还没有点赞任何帖子。' : '你还没有留下评论记录。') + '</div>',
                        totalCount: 0
                    };
                }
                var visibleItems = typeof limit === 'number' ? items.slice(0, limit) : items.slice();
                var html = visibleItems.map(function(item, index) {
                    var post = getProfileActivityPost(item.post_id);
                    var normalized = normalizePost(post || {});
                    var mediaHtml = post ? profileActivityMedia(post, item.post_id) : '';
                    var openPostOnclick = "openProfileActivityPost('" + safeJsStr(String(item.post_id)) + "')";
                    var summary = post ? profileActivitySummary(post, isLikes ? 140 : 120) : '帖子已删除或不可查看';
                    var canOpenPost = !!(post && item.post_id);
                    var commentText = buildProfileActivityExcerpt(item.content || '', 140);
                    var commentNoteHtml = '';
                    if (!isLikes && commentText) {
                        commentNoteHtml = '<div class="stat-record-note"><strong>我的评论：</strong>' + escapeHtml(commentText) + '</div>';
                    }
                    var actionHtml = isLikes
                        ? '<button type="button" class="stat-record-action is-danger" onclick="event.stopPropagation();unlikeFromProfile(\'' + safeJsStr(String(item.id || '')) + '\', \'' + safeJsStr(String(item.post_id)) + '\', this)">取消点赞</button>'
                        : '<button type="button" class="stat-record-action is-danger" onclick="event.stopPropagation();deleteProfileComment(\'' + safeJsStr(String(item.id || '')) + '\', \'' + safeJsStr(String(item.post_id)) + '\', this)">删除评论</button>';
                    var cardAttrs = canOpenPost
                        ? ' role="button" tabindex="0" onclick="' + openPostOnclick + '" onkeydown="if(event.key===\'Enter\'||event.key===\' \'){event.preventDefault();' + openPostOnclick + '}"'
                        : '';
                    var titleText = escapeHtml((typeof currentUser === 'object' && currentUser ? (currentUser.user_metadata?.full_name || currentUser.email) : (typeof currentUser === 'string' ? currentUser : '')) || '我') + (isLikes ? ' 点赞了这条帖子' : ' 评论了这条帖子');
                    var metaHtml = [
                        '<div class="profile-activity-record__meta">',
                        '<span class="profile-activity-record__time">' + window.safeParseDate(item.created_at).toLocaleString() + '</span>',
                        canOpenPost ? '<span class="profile-activity-record__hint">点击查看详情</span>' : '<span class="profile-activity-record__hint is-muted">当前不可查看详情</span>',
                        '</div>'
                    ].join('');
                    return [
                        '<article class="stat-record-entry stat-row profile-activity-record ' + (isLikes ? 'profile-activity-record--like' : 'profile-activity-record--comment') + (mediaHtml ? '' : ' stat-row--no-media') + (canOpenPost ? '' : ' is-disabled') + '"' + cardAttrs + ' style="--xtj-enter-delay:' + Math.min(index * 26, 220) + 'ms;">',
                        '<div class="profile-activity-record__main">',
                        '<div class="profile-activity-record__header">',
                        '<div class="profile-activity-record__title">' + titleText + '</div>',
                        metaHtml,
                        '</div>',
                        '<div class="profile-activity-record__summary">' + escapeHtml(summary) + '</div>',
                        commentNoteHtml,
                        '</div>',
                        mediaHtml ? '<div class="profile-activity-record__media">' + mediaHtml + '</div>' : '',
                        '<div class="profile-activity-record__actions">' + actionHtml + '</div>',
                        '</article>'
                    ].join('');
                }).join('');
                return {
                    html: html,
                    // ★ 04 L-20：hasMore 已删除——此前恒为真（总数 > 1 即真），是死代码，无人读取。
                    totalCount: exactCount || items.length || 0
                };
            }
            
// ★ 04 M-13/L-30：卡片内嵌列表与“查看更多”按钮是死 markup，已从 index.html 删除。
//   这里只保留真正有用的部分：更新计数与卡片空态；无条件隐藏分支随死 markup 一并删除。
//   列表内容走 modal 路径（renderProfileActivityModal / loadPersonalRecordPage）。
function renderProfileActivityList(kind) {
                var isLikes = kind === 'likes';
                var countEl = document.getElementById(isLikes ? 'profileLikesCount' : 'profileCommentsCount');
                var cardEl = document.getElementById(isLikes ? 'profileLikesCard' : 'profileCommentsCard');
                if (!countEl) return;
                var payload = buildProfileActivityListMarkup(kind, 0);
                countEl.textContent = String(payload.totalCount || 0);
                if (cardEl) {
                    cardEl.classList.toggle('is-empty', !payload.totalCount);
                    cardEl.setAttribute('aria-label', (isLikes ? '点赞记录' : '评论记录') + '，共 ' + String(payload.totalCount || 0) + ' 条');
                }
            }

            var recordLabels = { posts: '我的动态', views: '浏览记录', likes: '点赞记录', comments: '评论记录' };
            async function loadPersonalRecordPage(more) {
                var state = personalRecords, owner = currentUser, kind = state.kind;
                if (!owner || state.loading || !recordLabels[kind]) return;
                var list = document.getElementById('profileActivityModalList'), seq = ++state.seq;
                state.loading = true;
                var moreButton = list.querySelector('.profile-record-more');
                if (moreButton) { moreButton.disabled = true; moreButton.textContent = '正在读取…'; }
                var cursor = more && state.cursor;
                var url = '/api/profile/records?kind=' + kind + '&limit=20' + (cursor ? '&before_at=' + encodeURIComponent(cursor.at) + '&before_id=' + encodeURIComponent(cursor.id) : '');
                try {
                    var response = await window.xtjProtectedFetch(url), body = await response.json();
                    if (!response.ok || !body.ok) throw new Error(body.error || '记录暂时无法加载');
                    if (seq !== state.seq || owner !== currentUser || kind !== state.kind) return;
                    var items = body.items || [];
                    var html = items.map(function(item) {
                        var open = item.available && item.post_id;
                        var stamp = window.safeParseDate(item.created_at).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});
                        var text = String(item.text || '') || (item.media_type === 'image' || item.media_type === 'photo' || item.media_type === 'album' ? '图片动态' : item.media_type === 'video' ? '视频动态' : item.media_type === 'audio' ? '音频动态' : '这条动态没有文字');
                        var action = kind === 'likes' ? 'unlikeFromProfile' : kind === 'comments' ? 'deleteProfileComment' : '';
                        return '<article class="personal-record' + (open ? '' : ' is-unavailable') + '">' +
                            '<button type="button" class="personal-record-body" ' + (open ? 'onclick="openProfileActivityPost(\'' + safeJsStr(item.post_id) + '\')"' : 'disabled') + '>' +
                            '<span class="personal-record-meta"><b>' + escapeHtml(item.author || '暂不可查看') + '</b><time>' + escapeHtml(stamp) + '</time></span>' +
                            '<span class="personal-record-text">' + escapeHtml(text) + '</span>' +
                            (item.comment ? '<span class="personal-record-comment">我的评论 · ' + escapeHtml(item.comment) + '</span>' : '') + '</button>' +
                            (action && open ? '<button type="button" class="personal-record-action" onclick="' + action + '(\'' + safeJsStr(item.id) + '\',\'' + safeJsStr(item.post_id) + '\',this)">' + (kind === 'likes' ? '取消点赞' : '删除评论') + '</button>' : '') + '</article>';
                    }).join('');
                    if (more) { if (moreButton) moreButton.remove(); list.insertAdjacentHTML('beforeend', html); }
                    else list.innerHTML = html || '<div class="profile-activity-empty">' + { posts:'发布的动态会留在这里。', views:'浏览过的动态会留在这里。', likes:'喜欢的动态，点个赞就能找到。', comments:'你留下的评论会留在这里。' }[kind] + '</div>';
                    state.cursor = body.next_cursor;
                    if (body.has_more && state.cursor) list.insertAdjacentHTML('beforeend','<button type="button" class="profile-record-more" onclick="loadMoreProfileRecords()">查看更多</button>');
                } catch (error) {
                    if (seq !== state.seq || owner !== currentUser || kind !== state.kind) return;
                    if (!more) list.innerHTML = '<div class="profile-activity-empty">记录暂时无法加载。<button type="button" class="profile-record-more" onclick="retryProfileRecords()">重新加载</button></div>';
                    else if (moreButton) { moreButton.disabled = false; moreButton.textContent = '重试加载更多'; }
                } finally { if (seq === state.seq) state.loading = false; }
            }
            window.loadMoreProfileRecords = function() { loadPersonalRecordPage(true); };
            window.retryProfileRecords = function() { loadPersonalRecordPage(false); };
            function renderProfileActivityModal(kind) {
                if (!recordLabels[kind]) return;
                var modal = document.getElementById('profileActivityModal'), list = document.getElementById('profileActivityModalList');
                var same = personalRecords.kind === kind && modal.classList.contains('active');
                if (!same) {
                    personalRecords.seq++; personalRecords.kind = kind; personalRecords.cursor = null; personalRecords.loading = false;
                    list.innerHTML = '<div class="profile-activity-empty">正在读取记录…</div>';
                }
                document.getElementById('profileActivityModalTitle').textContent = recordLabels[kind];
                document.getElementById('profileActivityModalKicker').textContent = '我的记录';
                profileActivityState.modalKind = kind; modal.classList.add('active');
                loadPersonalRecordPage(false);
            }
            function refreshProfileActivityModalIfNeeded() {
                if (personalRecords.kind && document.getElementById('profileActivityModal').classList.contains('active')) loadPersonalRecordPage(false);
            }

            function renderProfileActivity() {
                renderProfileTotals();
                renderProfileActivityList('likes');
                renderProfileActivityList('comments');
                renderProfileTotals();
                refreshProfileActivityModalIfNeeded();
            }

            function ensureReportHistoryModal() {
                if (document.getElementById('reportHistoryModal')) return;
                var wrap = document.createElement('div');
                wrap.innerHTML = [
                    '<div class="report-modal-overlay report-history-overlay" id="reportHistoryModal" onclick="if(event.target===this)closeReportHistoryModal()">',
                    '  <div class="report-modal report-history-modal" onclick="event.stopPropagation()">',
                    '    <div class="report-modal-header">',
                    '      <div class="report-modal-header-left"><span>举报记录</span></div>',
                    '      <button class="report-modal-close" onclick="closeReportHistoryModal()" aria-label="关闭">✕</button>',
                    '    </div>',
                    '    <div class="report-history-body">',
                    '      <div class="report-records-list" id="reportHistoryList"><div class="report-records-empty">加载中...</div></div>',
                    '    </div>',
                    '  </div>',
                    '</div>'
                ].join('');
                document.body.appendChild(wrap.firstElementChild);
            }

            function syncReportModalBodyLock() {
                var formModal = document.getElementById('reportModal');
                var historyModal = document.getElementById('reportHistoryModal');
                var formOpen = !!(formModal && formModal.classList.contains('active'));
                var historyOpen = !!(historyModal && historyModal.classList.contains('active'));
                document.body.style.overflow = formOpen || historyOpen ? 'hidden' : '';
            }

            // ===================== 举报弹窗内的举报记录 =====================
            window.toggleReportRecords = async function() {
                if (typeof clearReportReplyBadge === 'function') clearReportReplyBadge();
                ensureReportHistoryModal();
                var modal = document.getElementById('reportHistoryModal');
                if (!modal) return;
                modal.classList.add('active');
                syncReportModalBodyLock();
                await loadMyReportRecords();
            };

            window.closeReportHistoryModal = function() {
                var modal = document.getElementById('reportHistoryModal');
                if (!modal) return;
                modal.classList.remove('active');
                syncReportModalBodyLock();
            };

            async function loadMyReportRecords() {
                // FIX PROF-01: 查询期间退出/切号时，迟到响应不得把上一账号的举报记录
                //（含管理员回复）写进当前弹窗。
                var recordsOwner = currentUser, recordsEpoch = _authStateEpoch;
                function sameAccount() { return recordsOwner === currentUser && recordsEpoch === _authStateEpoch; }
                if (!window.currentUser) {
                    var list = document.getElementById('reportHistoryList') || document.getElementById('reportRecordsList');
                    if (list) list.innerHTML = '<div class="report-records-empty">请先登录</div>';
                    return;
                }
                var list = document.getElementById('reportHistoryList') || document.getElementById('reportRecordsList');
                if (!list) return;
                try {
                    // 匿名密钥读不到 __report__ 行（RLS 只放行公开帖子类型），必须走服务端按登录身份查询。
                    var reportsResponse = await window.xtjProtectedFetch('/api/my-reports', { authOwner: recordsOwner, authEpoch: recordsEpoch });
                    var reportsBody = await reportsResponse.json().catch(function() { return {}; });
                    if (!sameAccount()) return;
                    if (!reportsResponse.ok || !reportsBody || !Array.isArray(reportsBody.data)) throw new Error((reportsBody && reportsBody.error) || '举报记录加载失败');
                    var records = reportsBody.data;
                    if (!records.length) {
                        list.innerHTML = '<div class="report-records-empty">你还没有举报记录。</div>';
                        return;
                    }
                    var triggerBtn = document.getElementById('reportRecordsToggleBtn');
                    if (triggerBtn) {
                        triggerBtn.textContent = '举报记录';
                        triggerBtn.setAttribute('aria-label', '打开举报记录');
                    }
                    list.innerHTML = records.map(function(r) {
                        var targetTypeLabel = r.target_type === 'photo' ? '照片墙' : (r.target_type === 'group' ? '群聊' : '帖子');
                        var statusText = r.status === 'pending' ? '待处理' : (r.status === 'actioned' ? '已处理' : (r.status === 'reviewed' ? '已审阅' : String(r.status || '处理中')));
                        var statusClass = r.status === 'actioned' ? ' report-record-status--actioned' : (r.status === 'reviewed' ? ' report-record-status--reviewed' : '');
                        var reasonText = escapeHtml(String(r.report_reason || '未填写举报原因'));
                        var hasReply = !!r.admin_response;
                        var footerNotes = [];
                        footerNotes.push('<span class="report-record-note">举报对象：' + (r.target_user ? escapeHtml(r.target_user) : '未知发布者') + '</span>');
                        if (r.reviewed_at) footerNotes.push('<span class="report-record-note">处理时间：' + escapeHtml(formatReportTime(r.reviewed_at)) + '</span>');
                        var replyContentHtml = hasReply
                            ? '<div class="report-record-reply"><div class="report-record-reply-label">管理员回复</div><div class="report-record-reply-body">' + escapeHtml(r.admin_response) + '</div></div>'
                            : '';
                        return [
                            '<article class="report-record-item">',
                            '<div class="report-record-head">',
                            '<div class="report-record-badges">',
                            '<span class="report-record-badge">' + escapeHtml(targetTypeLabel) + '</span>',
                            '<span class="report-record-status' + statusClass + '">' + escapeHtml(statusText) + '</span>',
                            '</div>',
                            '<span class="report-record-time">' + escapeHtml(formatReportTime(r.created_at)) + '</span>',
                            '</div>',
                            '<div class="report-record-main">',
                            '<div class="report-record-title">举报' + escapeHtml(targetTypeLabel) + (r.target_user ? ' · ' + escapeHtml(r.target_user) : '') + '</div>',
                            '<div class="report-record-reason">' + reasonText + '</div>',
                            '<div class="report-record-footer">' + footerNotes.join('') + '</div>',
                            '</div>',
                            replyContentHtml,
                            '</article>'
                        ].join('');
                    }).join('');
                } catch(e) {
                    console.error('[XTJ] loadMyReportRecords error:', e);
                    if (sameAccount()) list.innerHTML = '<div class="report-records-empty">加载失败，请重试</div>';
                }
            }

            async function loadProfileActivity(forceRefresh) {
                forceRefresh = !!forceRefresh;
                var username = currentUser || '';
                loadPersonalRecordSummary(username, forceRefresh);
                var previousUser = profileActivityState.loadingUser || profileActivityState.loadedUser;
                if (previousUser !== username) {
                    profileActivityState.requestGeneration++;
                    profileActivityState.likes = [];
                    profileActivityState.comments = [];
                    profileActivityState.reports = [];
                    profileActivityState.posts = {};
                    profileActivityState.totals = { posts: 0, likes: 0, comments: 0, reports: 0 };
                    profileActivityState.loadedUser = '';
                    profileActivityState.loading = false;
                    profileActivityState.loadingUser = '';
                    profileActivityState.lastLoadedAt = 0;
                    renderProfileActivity();
                }
                if (loadProfileActivity._debounceTimer) {
                    clearTimeout(loadProfileActivity._debounceTimer);
                    loadProfileActivity._debounceTimer = null;
                }
                if (!username || forceRefresh) {
                    // 登出时立即清空；强制刷新立即执行。
                    return _doLoadProfileActivity(forceRefresh, username);
                }
                return new Promise(function(resolve) {
                    loadProfileActivity._debounceTimer = setTimeout(function() {
                        loadProfileActivity._debounceTimer = null;
                        _doLoadProfileActivity(false, username).then(resolve);
                    }, 500);
                });
            }
            async function _doLoadProfileActivity(forceRefresh, requestedUser) {
                if (!document.getElementById('panelProfile')) return;
                var username = requestedUser == null ? (currentUser || '') : requestedUser;
                if (username !== (currentUser || '')) return;
                if (username && !sb) {
                    // The Supabase client is created after /api/config/public answers; try again shortly instead of throwing.
                    if ((profileActivityState.clientWaits = (profileActivityState.clientWaits || 0) + 1) <= 8) setTimeout(function () { loadProfileActivity(forceRefresh); }, 700);
                    return;
                }
                profileActivityState.clientWaits = 0;
                if (!username) {
                    // Invalidate any in-flight request immediately on logout.
                    profileActivityState.requestGeneration++;
                    profileActivityState.likes = [];
                    profileActivityState.comments = [];
                    profileActivityState.reports = [];
                    profileActivityState.posts = {};
                    profileActivityState.totals = { posts: 0, likes: 0, comments: 0, reports: 0 };
                    profileActivityState.loadedUser = '';
                    profileActivityState.loading = false;
                    profileActivityState.loadingUser = '';
                    profileActivityState.lastLoadedAt = 0;
                    renderProfileActivity();
                    return;
                }
                if (profileActivityState.loading && profileActivityState.loadingUser === username) return;
                // ★ 缓存窗口从 45000ms 缩短到 8000ms。
                if (!forceRefresh && profileActivityState.loadedUser === username && Date.now() - profileActivityState.lastLoadedAt < 8000) {
                    renderProfileActivity();
                    return;
                }
                if (profileActivityState.loadedUser && profileActivityState.loadedUser !== username) {
                    profileActivityState.likes = [];
                    profileActivityState.comments = [];
                    profileActivityState.reports = [];
                    profileActivityState.posts = {};
                    profileActivityState.totals = { posts: 0, likes: 0, comments: 0, reports: 0 };
                    profileActivityState.loadedUser = '';
                    profileActivityState.lastLoadedAt = 0;
                    renderProfileActivity();
                }
                var requestGeneration = ++profileActivityState.requestGeneration;
                profileActivityState.loading = true;
                profileActivityState.loadingUser = username;
                function isCurrentRequest() {
                    return requestGeneration === profileActivityState.requestGeneration && currentUser === username;
                }
                try {
                    var results = await Promise.all([
                        window.xtjProtectedFetch('/api/likes/user/' + encodeURIComponent(username) + '?limit=160')
                            .then(function(r) { return r.json(); })
                            .catch(function(e) { return { ok: false, error: e.message }; }),
                        window.xtjProtectedFetch('/api/comments/user/' + encodeURIComponent(username) + '?limit=160')
                            .then(async function(response) {
                                var body = await response.json();
                                if (!response.ok || !body.ok) throw new Error(body.error || '评论记录加载失败');
                                return body;
                            })
                            .catch(function(error) { return { error: error, data: [], count: 0 }; }),
                        sb.from('posts')
                            .select('id', { count: 'exact', head: true })
                            .eq('user_name', username)
                            .neq('media_type', AUTH_MARKER)
                            .neq('media_type', DM_MARKER)
                            .neq('media_type', REPORT_MARKER)
                            .neq('media_type', '__avatar__')
                            .neq('media_type', '__user_info__')
                            .neq('media_type', '__photo_wall__')
                            .neq('media_type', '__visit__')
                            .neq('media_type', '__attack__')
                            .neq('media_type', '__ann__')
                            .neq('media_type', ADMIN_META_MARKER),
                        sb.from('posts')
                            .select('id, content, created_at, media_type')
                            .eq('user_name', username)
                            .eq('media_type', REPORT_MARKER)
                            .order('created_at', { ascending: false })
                            .limit(160)
                    ]);
                    var likesRes = results[0];
                    var commentsRes = results[1];
                    var postsCountRes = results[2];
                    var reportsRes = results[3];
                    if (!isCurrentRequest()) return;
                    // ★ 修复：点赞记录失败与评论记录一致抛错，避免网络抖动时误显示空数据。
                    if (likesRes && !likesRes.ok) throw likesRes.error || new Error('点赞记录加载失败');
                    if (commentsRes.error) throw commentsRes.error;
                    if (postsCountRes.error) throw postsCountRes.error;
                    if (reportsRes && reportsRes.error) console.warn('reports load warning:', reportsRes.error);

                    var likes = cloneProfileLikes(likesRes && likesRes.data || []);
                    var comments = commentsRes.data || [];
                    var reports = (reportsRes && reportsRes.data || []).map(function(p) {
                        var c = {};
                        try { c = JSON.parse(p.content || '{}'); } catch(e) {}
                        return {
                            id: p.id,
                            created_at: p.created_at,
                            target_type: c.target_type || 'post',
                            target_id: c.target_id || '',
                            target_user: c.target_user || '',
                            report_reason: c.report_reason || '',
                            status: c.status || 'pending',
                            admin_response: c.admin_response || null,
                            reviewed_at: c.reviewed_at || null
                        };
                    });
                    var totals = {
                        posts: postsCountRes.count || 0,
                        // ★ 04 M-10：点赞总数改取服务端精确 count（与评论数同款），
                        //   不再取 limit=160 的数组长度，否则超过 160 会被截断显示。
                        likes: likesRes.count || likes.length,
                        comments: commentsRes.count || comments.length,
                        reports: reports.length
                    };
                    var ids = Array.from(new Set(likes.concat(comments).map(function(item) {
                        return item && item.post_id != null ? String(item.post_id) : '';
                    }).filter(Boolean)));

                    var postMap = {};
                    (Array.isArray(feedAllPosts) ? feedAllPosts : []).forEach(function(post) {
                        if (post && post.id != null) postMap[String(post.id)] = normalizePost(post);
                    });
                    if (ids.length) {
                        var missingIds = ids.filter(function(id) { return !postMap[String(id)]; });
                        if (missingIds.length) {
                            var postsRes = await sb.from('posts')
                                .select('*')
                                .in('id', missingIds)
                                .limit(Math.min(missingIds.length, 160));
                            if (!postsRes.error) {
                                (postsRes.data || []).forEach(function(post) {
                                    postMap[String(post.id)] = normalizePost(post);
                                });
                            }
                        }
                    }
                    if (!isCurrentRequest()) return;
                    profileActivityState.likes = likes;
                    profileActivityState.comments = comments;
                    profileActivityState.reports = reports;
                    profileActivityState.totals = totals;
                    profileActivityState.posts = postMap;
                    profileActivityState.loadedUser = username;
                    profileActivityState.lastLoadedAt = Date.now();
                    renderProfileActivity();
                    return true;
                } catch (e) {
                    if (!isCurrentRequest()) return;
                    console.error('loadProfileActivity error:', e);
                    // ★ 04 M-13：卡片内嵌列表已删除，加载失败改用 toast 提示（不再往死节点写错误文案）。
                    if (typeof showToast === 'function') showToast('点赞/评论记录加载失败，请稍后重试');
                    // ★ 04 L-22：返回 false，让双击刷新能感知失败（其余调用方忽略返回值）。
                    return false;
                } finally {
                    if (requestGeneration === profileActivityState.requestGeneration) {
                        profileActivityState.loading = false;
                        profileActivityState.loadingUser = '';
                    }
                }
            }

            window.toggleProfileActivity = function(kind) {
                if (!currentUser) {
                    showToast('请先登录');
                    return;
                }
                try {
                    renderProfileActivityModal(kind);
                } catch(e) {
                    console.error('[ProfileActivity] ERROR:', e);
                    showToast('打开记录失败：' + (e?.message || e));
                }
            };

            window.closeProfileActivityModal = function() {
                profileActivityState.modalKind = '';
                personalRecords.seq++; personalRecords.kind = ''; personalRecords.loading = false;
                var modal = document.getElementById('profileActivityModal');
                if (modal) modal.classList.remove('active');
            };

            window.openProfileActivityPost = function(postId) {
                if (!postId) return;
                window.closeProfileActivityModal();
                openPostDetail(postId);
            };

            window.openProfileActivityMedia = function(postId) {
                var post = getProfileActivityPost(postId);
                if (!post) {
                    window.closeProfileActivityModal();
                    openPostDetail(postId);
                    return;
                }
                if (post.media_type === 'image' && post.media_url && typeof window.openPhotoPreview === 'function') {
                    window.closeProfileActivityModal();
                    openPostImagePreview(sanitizeUrl(post.media_url), {
                        getAttribute: function(name) {
                            var normalized = normalizePost(post);
                            if (name === 'data-post-id') return String(normalized.id || '');
                            if (name === 'data-post-user') return String(normalized.user_name || '');
                            if (name === 'data-post-created-at') return String(normalized.created_at || '');
                            if (name === 'data-post-views') return String(normalized.views || 0);
                            if (name === 'data-file-size') return String((normalized._contentMeta && normalized._contentMeta.fileSize) || '');
                            if (name === 'data-original-size') return String((normalized._contentMeta && normalized._contentMeta.originalSize) || '');
                            if (name === 'data-actor-key') return String(normalized.actor_key || '');
                            if (name === 'data-can-delete') return canDeletePost(normalized) ? '1' : '0';
                            if (name === 'src') return sanitizeUrl(normalized.media_url || '');
                            return '';
                        }
                    });
                    return;
                }
                window.closeProfileActivityModal();
                openPostDetail(post.id);
                if (post.media_type === 'video') {
                    setTimeout(function() {
                        try {
                            var video = document.querySelector('#postDetailBody .post-detail-media video');
                            if (video && typeof video.play === 'function') video.play().catch(function() {});
                        } catch (_) {}
                    }, 200);
                }
            };

            window.unlikeFromProfile = async function(likeId, postId, btn) {
                if (!currentUser || !postId) return;
                var owner = currentUser, epoch = _authStateEpoch;
                function sameAccount() { return owner === currentUser && epoch === _authStateEpoch; }
                var originalText = btn ? btn.textContent : '';
                try {
                    if (btn) {
                        btn.disabled = true;
                        btn.textContent = '取消中..';
                    }
                    var resp = await window.xtjProtectedFetch('/api/likes/user/' + encodeURIComponent(owner) + '/post/' + encodeURIComponent(String(postId)), { method: 'DELETE', authOwner: owner, authEpoch: epoch });
                    var result = await resp.json().catch(function() { return {}; });
                    if (!sameAccount()) return;
                    if (!resp.ok || !result.ok) throw new Error(result.error || '删除失败');

                    profileActivityState.likes = (profileActivityState.likes || []).filter(function(item) {
                        if (postId) return !(String(item.post_id) === String(postId) && String(item.user_name) === String(owner));
                        if (likeId) return String(item.id) !== String(likeId);
                        return true;
                    });
                    feedAllLikes = (feedAllLikes || []).filter(function(item) {
                        if (postId) return !(String(item.post_id) === String(postId) && String(item.user_name) === String(owner));
                        if (likeId && item && item.id != null) return String(item.id) !== String(likeId);
                        return true;
                    });
                    (feedAllPosts || []).forEach(function(p) {
                        if (p && String(p.id) === String(postId)) {
                            if (p.liked_by_me && Number.isFinite(Number(p.like_count))) p.like_count = Math.max(0, Number(p.like_count) - 1);
                            p.liked_by_me = false;
                        }
                    });
                    if (window.__xtjPostDetailSnapshot && String(window.__xtjPostDetailSnapshot.id) === String(postId)) {
                        if (window.__xtjPostDetailSnapshot.liked_by_me && Number.isFinite(Number(window.__xtjPostDetailSnapshot.like_count))) {
                            window.__xtjPostDetailSnapshot.like_count = Math.max(0, Number(window.__xtjPostDetailSnapshot.like_count) - 1);
                        }
                        window.__xtjPostDetailSnapshot.liked_by_me = false;
                    }
                    if (typeof updatePostLikeUi === 'function') updatePostLikeUi(postId, false);
                    if (typeof markFeedInteractionChanged === 'function') markFeedInteractionChanged();
                    if (profileActivityState.totals && profileActivityState.totals.likes > 0) {
                        profileActivityState.totals.likes -= 1;
                    }
                    if (typeof writeFeedCacheSnapshot === 'function') writeFeedCacheSnapshot();
                    if (typeof updateFeedStats === 'function') updateFeedStats();
                    if (typeof refreshStatModal === 'function') refreshStatModal();
                    if (typeof rebuildFeedFromCurrentState === 'function') {
                        rebuildFeedFromCurrentState().catch(function() {});
                    }
                    renderProfileActivity();
                    loadPersonalRecordSummary(owner, true);
                    showToast('已取消点赞');
                } catch (e) {
                    if (!sameAccount()) return;
                    console.error('unlikeFromProfile error:', e);
                    showToast('取消点赞失败');
                    if (btn) btn.textContent = originalText || '取消点赞';
                } finally {
                    if (sameAccount() && btn) {
                        btn.disabled = false;
                        if (btn.textContent === '取消中..') btn.textContent = originalText || '取消点赞';
                    }
                }
            };

            window.deleteFeedComment = async function(commentId, btn) {
                if (!(typeof window.xtjConfirm === 'function' ? await window.xtjConfirm('删除评论', '确定要永久删除这条评论吗？', '删除') : confirm('确定要永久删除这条评论吗？'))) return;
                if (!currentUser || !commentId || (btn && btn.disabled)) return;
                var owner = currentUser, epoch = _authStateEpoch;
                function sameAccount() { return owner === currentUser && epoch === _authStateEpoch; }
                var targetComment = (feedAllComments || []).find(function(item) { return String(item.id) === String(commentId); });
                var targetPostId = targetComment ? targetComment.post_id : null;
                var originalText = btn ? btn.textContent : '删除';
                var controller = typeof AbortController === 'function' ? new AbortController() : null;
                var timeout = setTimeout(function() {
                    if (controller) controller.abort();
                }, 10000);
                try {
                    if (btn) {
                        btn.disabled = true;
                        if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(btn, '删除中..');
                        else btn.textContent = '删除中..';
                    }
                    var response = await window.xtjProtectedFetch('/api/post/comment/' + encodeURIComponent(commentId), {
                        method: 'DELETE', authOwner: owner, authEpoch: epoch,
                        signal: controller ? controller.signal : undefined
                    });
                    var result = await response.json().catch(function() { return {}; });
                    if (!sameAccount()) return;
                    if (!response.ok || !result.ok) throw new Error(result.error || '删除评论失败');
                    
                    if (!targetPostId && result && result.post_id) {
                        targetPostId = result.post_id;
                    }
                    if (!targetPostId && window.__xtjPostDetailComments) {
                        var detailComment = window.__xtjPostDetailComments.find(function(row) { return String(row.id) === String(commentId); });
                        if (detailComment) targetPostId = detailComment.post_id;
                    }
                    if (!targetPostId && window.__xtjPostDetailRecentComments) {
                        var recentDetailComment = window.__xtjPostDetailRecentComments.find(function(row) { return String(row.id) === String(commentId); });
                        if (recentDetailComment) targetPostId = recentDetailComment.post_id;
                    }
                    if (typeof cancelCatAiTask === 'function') cancelCatAiTask(commentId);
                    window.__xtjApplyCommentDeletion(commentId, result, targetPostId);
                    if (window.XTJHaptics) window.XTJHaptics.play('success');
                    if (typeof writeFeedCacheSnapshot === 'function') writeFeedCacheSnapshot();
                    if (targetPostId && typeof window.__xtjSchedulePostCardPatch === 'function') {
                        window.__xtjSchedulePostCardPatch(targetPostId);
                    }
                    // 成功路径同样恢复按钮（disabled/textContent），
                    // 与 catch/finally 行为保持一致，避免按钮残留"删除中.."
                    if (btn) {
                        btn.disabled = false;
                        if (btn.textContent === '删除中..') btn.textContent = originalText || '删除';
                    }
                    if (typeof loadStats === 'function') loadStats(true);
                    if (typeof loadProfileActivity === 'function') loadProfileActivity(true).catch(function() {});
                    loadPersonalRecordSummary(currentUser, true);
                    showToast('评论已删除');
                } catch (e) {
                    if (!sameAccount()) return;
                    console.error('deleteFeedComment error:', e);
                    showToast(e && e.name === 'AbortError' ? '删除超时，请重试' : (e.message || '删除失败'));
                    if (btn) {
                        btn.disabled = false;
                        btn.textContent = originalText;
                    }
                } finally {
                    clearTimeout(timeout);
                }
            };

            window.deleteProfileComment = async function(commentId, postId, btn) {
                if (!currentUser || !commentId || (btn && btn.disabled)) return;
                var owner = currentUser, epoch = _authStateEpoch;
                function sameAccount() { return owner === currentUser && epoch === _authStateEpoch; }
                var targetComment = (feedAllComments || []).find(function(item) { return String(item.id) === String(commentId); });
                var targetPostId = targetComment ? targetComment.post_id : postId;
                var originalText = btn ? btn.textContent : '';
                try {
                    if (btn) {
                        btn.disabled = true;
                        if (window.XTJHaptics && typeof window.XTJHaptics.setButtonText === 'function') window.XTJHaptics.setButtonText(btn, '删除中..');
                        else btn.textContent = '删除中..';
                    }
                    var response = await window.xtjProtectedFetch('/api/post/comment/' + encodeURIComponent(commentId), {
                        method: 'DELETE', authOwner: owner, authEpoch: epoch
                    });
                    var result = await response.json().catch(function() { return {}; });
                    if (!sameAccount()) return;
                    if (!response.ok || !result.ok) throw new Error(result.error || '删除评论失败');

                    if (typeof cancelCatAiTask === 'function') cancelCatAiTask(commentId, 'deleted');
                    window.__xtjApplyCommentDeletion(commentId, result, targetPostId);
                    if (typeof writeFeedCacheSnapshot === 'function') writeFeedCacheSnapshot();
                    if (typeof updateFeedStats === 'function') updateFeedStats();
                    if (typeof refreshStatModal === 'function') refreshStatModal();
                    if (targetPostId && typeof window.__xtjSchedulePostCardPatch === 'function') {
                        window.__xtjSchedulePostCardPatch(targetPostId);
                    }
                    renderProfileActivity();
                    loadPersonalRecordSummary(owner, true);
                    showToast('已删除评论');
                } catch (e) {
                    if (!sameAccount()) return;
                    console.error('deleteProfileComment error:', e);
                    showToast('删除评论失败');
                    if (btn) btn.textContent = originalText || '删除评论';
                } finally {
                    if (sameAccount() && btn) {
                        btn.disabled = false;
                        if (btn.textContent === '删除中..') btn.textContent = originalText || '删除评论';
                    }
                }
            };

            // ===================== 小猫 AI 自动回复状态轮询 =====================
            window.__catAiPollTimers = window.__catAiPollTimers || {};
            window.__catAiPollStatus = window.__catAiPollStatus || {};
            window.__catAiPollControllers = window.__catAiPollControllers || {};
            window.__catAiCancelledByComment = window.__catAiCancelledByComment || {};

            // Phase 4: 重写为接受 (commentId, reason) 参数，支持按 commentId 精确清理。
            // 不传 commentId 或 commentId 为 null/undefined 时向后兼容：清理所有。
            // 集中清理 timer / AbortController / status DOM / cache，并通过 _catAiCancelled
            // 纪元标志防止正在进行的 fetch 回调在清理后仍写入状态（迟到回调防护）。
            // 替代各处分散的内联清理逻辑，避免遗漏 controller 或 status DOM。
            function cancelCatAiTask(commentId, reason) {
                var isGlobal = (commentId == null);
                var commentIdStr = commentId != null ? String(commentId) : null;
                // 1. 递增取消纪元，让 pollCatAiReply 中正在进行的 fetch 回调检查后跳过
                if (isGlobal) {
                    window._catAiCancelled = (window._catAiCancelled || 0) + 1;
                } else if (commentIdStr) {
                    window.__catAiCancelledByComment[commentIdStr] = (window.__catAiCancelledByComment[commentIdStr] || 0) + 1;
                }
                // 2. 清理轮询 timer
                try {
                    var timers = window.__catAiPollTimers || {};
                    if (isGlobal) {
                        Object.keys(timers).forEach(function(k) { clearTimeout(timers[k]); });
                        window.__catAiPollTimers = {};
                    } else if (timers[commentIdStr]) {
                        clearTimeout(timers[commentIdStr]);
                        delete timers[commentIdStr];
                    }
                } catch(e) {}
                // 3. abort 进行中的 AbortController
                try {
                    var controllers = window.__catAiPollControllers || {};
                    if (isGlobal) {
                        Object.keys(controllers).forEach(function(k) {
                            try { controllers[k].abort(); } catch(err) {}
                        });
                        window.__catAiPollControllers = {};
                    } else if (controllers[commentIdStr]) {
                        try { controllers[commentIdStr].abort(); } catch(err) {}
                        delete controllers[commentIdStr];
                    }
                } catch(e) {}
                // 4. 移除状态元素
                try {
                    if (isGlobal) {
                        var statusEls = document.querySelectorAll('.cat-ai-status');
                        Array.prototype.forEach.call(statusEls, function(el) {
                            if (el && el.parentNode) el.parentNode.removeChild(el);
                        });
                    } else if (commentIdStr) {
                        var statusEl = document.querySelector('.cat-ai-status[data-comment-id="' + catAiCssValue(commentIdStr) + '"]');
                        if (statusEl && statusEl.parentNode) statusEl.parentNode.removeChild(statusEl);
                    }
                } catch(e) {}
                // 5. 清空状态缓存
                try {
                    if (isGlobal) {
                        window.__catAiPollStatus = {};
                        clearAllCatAiPending();
                    } else if (commentIdStr) {
                        delete window.__catAiPollStatus[commentIdStr];
                        clearCatAiPending(commentIdStr);
                    }
                } catch(e) {}
                // 6. 记录取消原因（全局清理时忽略）
                if (!isGlobal && reason) {
                    console.log('[CAT_AI] task cancelled for comment', commentIdStr, 'reason:', reason);
                }
            }

            // ★ 2026-12-08（审计 02 L10）：进行中的 @小猫任务持久化到 localStorage，
            //   刷新/重进页面后由 restoreCatAiRetryableStatuses 恢复轮询。终态
            //   （完成/失败/拦截/限流）时清除；取消任务时由 cancelCatAiTask 清除。
            function saveCatAiPending(commentId, postId) {
                try { localStorage.setItem('xtj_cat_ai_pending_' + String(commentId), JSON.stringify({ postId: String(postId || ''), ts: Date.now() })); } catch (e) {}
            }
            function clearCatAiPending(commentId) {
                try { localStorage.removeItem('xtj_cat_ai_pending_' + String(commentId)); } catch (e) {}
            }
            function clearAllCatAiPending() {
                try {
                    var keys = [];
                    for (var i = 0; i < localStorage.length; i++) { var k = localStorage.key(i); if (k && k.indexOf('xtj_cat_ai_pending_') === 0) keys.push(k); }
                    keys.forEach(function(k) { try { localStorage.removeItem(k); } catch (e) {} });
                } catch (e) {}
            }

            function pollCatAiReply(commentId, postId, immediate) {
                // 清理旧轮询
                if (window.__catAiPollTimers[commentId]) {
                    clearTimeout(window.__catAiPollTimers[commentId]);
                }
                if (window.__catAiPollControllers[commentId]) {
                    try { window.__catAiPollControllers[commentId].abort(); } catch(e) {}
                    delete window.__catAiPollControllers[commentId];
                }
                var baseInterval = 2000; // 基础间隔2秒
                var retryCount = 0;
                var maxRetries = 5;
                // F1：以“前台活跃耗时”作为超时口径。旧实现只累加单次请求飞行耗时、漏掉了
                // 两次轮询之间的等待间隔，名义 90s 实际可空转十几分钟；现在每轮把“上一轮请求
                // + 等待间隔”一并计入。页面隐藏（后台 setTimeout 被挂起）期间仍不计入，避免切
                // 后台很久回来被立即判超时（保留 pausedAt 机制）。
                var accumulatedRunTime = 0;
                var activeTickStart = Date.now();
                var maxRunTime = 90000; // 前台累计活跃最多 90 秒
                // ★ 2026-12-08（审计 02 L11）：90 秒后的低频兜底轮询——每 30 秒查
                //   一次，最多再查 10 次（约 5 分钟），任务随后完成仍能自动贴出回复。
                var fallbackRoundsLeft = 10;
                var lastPollStart = 0;
                var pausedAt = 0;
                var notTriggeredCount = 0; // not_triggered 连续计数
                var commentIdStr = String(commentId);
                // A per-comment generation is required here: deleting one
                // comment must invalidate only its in-flight callback. The
                // old global epoch protected logout, but not single-comment
                // cancellation, so a late response could recreate ghost UI.
                window.__catAiCancelledByComment = window.__catAiCancelledByComment || {};
                window.__catAiCancelledByComment[commentIdStr] = (window.__catAiCancelledByComment[commentIdStr] || 0) + 1;
                var myGlobalEpoch = window._catAiCancelled || 0;
                var myCommentEpoch = window.__catAiCancelledByComment[commentIdStr];
                // Phase 3-P0-5: 记录 postId 以供 visibilitychange 恢复轮询使用
                window.__catAiPollStatus[commentIdStr] = { postId: String(postId) };
                saveCatAiPending(commentIdStr, postId);

                // 显示临时状态
                showCatAiStatus(commentIdStr, '小猫正在回复中…');

                function poll() {
                    if ((window._catAiCancelled || 0) !== myGlobalEpoch ||
                        (window.__catAiCancelledByComment[commentIdStr] || 0) !== myCommentEpoch) return;
                    // ★ 页面隐藏时记录暂停时间，不删除任务，不消耗运行时间
                    if (document.hidden) {
                        if (!pausedAt) pausedAt = Date.now();
                        // ★ 修复：先清掉旧 timer 再设新 timer，避免隐藏期间重复进入
                        // 本分支时多个 setTimeout 并存造成双链轮询/定时器堆积
                        if (window.__catAiPollTimers[commentIdStr]) clearTimeout(window.__catAiPollTimers[commentIdStr]);
                        window.__catAiPollTimers[commentIdStr] = setTimeout(poll, 3000);
                        return;
                    }
                    // F1：活跃时间核算
                    var nowTs = Date.now();
                    if (pausedAt) {
                        // 刚从隐藏恢复：丢弃后台挂起区间，重置活跃起点
                        pausedAt = 0;
                        activeTickStart = nowTs;
                    } else {
                        // 前台连续轮询：把上一轮“请求 + 等待间隔”计入活跃耗时
                        accumulatedRunTime += nowTs - activeTickStart;
                    }
                    activeTickStart = nowTs;
                    // 前台累计活跃到点必停，避免超长空转
                    if (accumulatedRunTime > maxRunTime) {
                        // ★ 2026-12-08（审计 02 L11）：不停表，改低频兜底轮询——
                        //   每 30 秒查一次、最多再查 10 次，任务随后完成自动贴出回复。
                        //   兜底轮次用完才停表、留重试按钮。
                        if (fallbackRoundsLeft > 0) {
                            fallbackRoundsLeft--;
                            showCatAiStatus(commentIdStr, '小猫仍在回复中，稍后自动出现');
                            window.__catAiPollTimers[commentIdStr] = setTimeout(poll, 30000);
                            return;
                        }
                        showCatAiStatus(commentIdStr, '小猫暂时无法回复，点击重试', true);
                        retryBtnSetup(commentIdStr, postId);
                        clearCatAiPending(commentIdStr);
                        delete window.__catAiPollTimers[commentIdStr];
                        delete window.__catAiPollControllers[commentIdStr];
                        return;
                    }
                    // Phase 3-P0-2: 捕获取消纪元，用于迟到回调防护
                    lastPollStart = Date.now();

                    var controller = new AbortController();
                    var timeoutId = setTimeout(function() { controller.abort(); }, 10000);
                    window.__catAiPollControllers[commentIdStr] = controller;

                    window.xtjProtectedFetch('/api/comments/ai-reply-status?comment_id=' + encodeURIComponent(commentIdStr), { signal: controller.signal })
                        .then(function(r) {
                            // Phase 3-P0-2: 迟到回调防护——任务已取消则跳过，避免清理后仍写入状态
                            if ((window._catAiCancelled || 0) !== myGlobalEpoch ||
                                (window.__catAiCancelledByComment[commentIdStr] || 0) !== myCommentEpoch) { clearTimeout(timeoutId); return null; }
                            // F1：请求耗时在下一轮 poll 开头统一计入 accumulatedRunTime，此处不累加
                            // ★ 先检查 HTTP 状态码，400 不是网络错误
                            if (!r.ok) {
                                return r.json().catch(function() { return {}; }).then(function(payload) {
                                    if (r.status === 400 && (payload.code === 'invalid_comment_id')) {
                                        clearTimeout(timeoutId); // F5：终态分支同步清掉 abort 定时器，避免冗余 abort
                                        console.error('[CatAI] invalid comment_id:', commentIdStr);
                                        showCatAiStatus(commentIdStr, '评论ID格式错误，请刷新页面重试', true);
                                        clearCatAiPending(commentIdStr);
                                        delete window.__catAiPollTimers[commentIdStr];
                                        delete window.__catAiPollControllers[commentIdStr];
                                        return;
                                    }
                                    throw new Error('http_error_' + r.status);
                                });
                            }
                            return r.json();
                        })
                        .then(function(data) {
                            if (!data) return;
                            // Phase 3-P0-2: 迟到回调防护——任务已取消则跳过
                            if ((window._catAiCancelled || 0) !== myGlobalEpoch ||
                                (window.__catAiCancelledByComment[commentIdStr] || 0) !== myCommentEpoch) { return; }
                            clearTimeout(timeoutId);
                            retryCount = 0; // 成功请求后重置重试计数
                            // ★ 2026-12-08（审计 02 L10）：终态不再是进行中，清除 pending 持久化。
                            if (data.status === 'completed' || data.status === 'failed' || data.status === 'blocked' || data.status === 'rate_limited' || data.status === 'reply_deleted' || data.status === 'reply_missing' || data.status === 'repair_required') {
                                clearCatAiPending(commentIdStr);
                            }
                            if (data.status === 'completed') {
                                // ★ 严格验证：必须包含完整字段，使用 String() 比较
                                var aiComment = data.data;
                                if (aiComment && aiComment.id && typeof aiComment.content === 'string' && aiComment.content.trim() && aiComment.user_name === 'cat_ai' && aiComment.generated_by_ai && String(aiComment.parent_comment_id) === commentIdStr) {
                                    removeCatAiStatus(commentIdStr);
                                    delete window.__catAiPollTimers[commentIdStr];
                                    delete window.__catAiPollControllers[commentIdStr];
                                    // 通过统一 upsert 函数插入
                                    upsertAiComment(aiComment, commentIdStr, postId);
                                } else {
                                    // completed but payload is malformed: polling cannot
                                    // repair it. Refresh once and stop the 2s loop instead
                                    // of reloading the whole feed ~45 times.
                                    showCatAiStatus(commentIdStr, '小猫回复数据异常，请点击重试', true);
                                    delete window.__catAiPollTimers[commentIdStr];
                                    delete window.__catAiPollControllers[commentIdStr];
                                    delete window.__catAiPollStatus[commentIdStr];
                                    if (typeof loadFeed === 'function') loadFeed(true).catch(function() {});
                                    return;
                                }
                            } else if (data.status === 'not_triggered') {
                                // F4：not_triggered 视为“任务尚未同步”，继续轮询。
                                // 旧实现 commentAge 为 NaN（后端缺字段/弱网）时比较恒 false 会过早判失败，
                                // 这里对未知年龄兜底继续轮询，并把同步窗口由 10s 放宽到 15s、次数到 8 次。
                                notTriggeredCount++;
                                var commentAge = 0;
                                var catAgeKnown = true;
                                try {
                                    var catCreatedTs = data.comment_created_at ? new Date(data.comment_created_at).getTime() : NaN;
                                    catAgeKnown = !isNaN(catCreatedTs);
                                    commentAge = catAgeKnown ? Date.now() - catCreatedTs : 0;
                                } catch(e) { catAgeKnown = false; }
                                if (notTriggeredCount <= 8 && (catAgeKnown === false || commentAge < 15000)) {
                                    showCatAiStatus(commentIdStr, '小猫正在准备回复……');
                                    window.__catAiPollTimers[commentIdStr] = setTimeout(poll, 1500);
                                } else {
                                    showCatAiStatus(commentIdStr, '未能创建回复任务，点击重试', true);
                                    retryBtnSetup(commentIdStr, postId);
                                    clearCatAiPending(commentIdStr);
                                    delete window.__catAiPollTimers[commentIdStr];
                                    delete window.__catAiPollControllers[commentIdStr];
                                }
                            } else if (data.status === 'rate_limited') {
                                showCatAiStatus(commentIdStr, data.message || '小猫今天被叫得有点烦，稍后再试', true);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            } else if (data.status === 'failed') {
                                // 文案必须含"重试"二字：showCatAiStatus 据此抑制 fadeOut，
                                // 否则 3 秒后整个元素(含 retryBtnSetup 刚插入的重试按钮)被移除。
                                showCatAiStatus(commentIdStr, '小猫暂时不想说话，点击重试', true);
                                retryBtnSetup(commentIdStr, postId);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            } else if (data.status === 'blocked') {
                                // B2：安全拦截不再静默移除——展示后端温和文案并在 3s 后淡出，停止轮询
                                showCatAiStatus(commentIdStr, data.message || '这个问题小猫不方便接话，换个问法试试', true);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            } else if (data.status === 'reply_deleted' || data.status === 'reply_missing') {
                                // Phase 4: 回复被删除或缺失 → 显示重试按钮
                                showCatAiStatus(commentIdStr, data.message || '小猫的回复异常，点击重试', true);
                                retryBtnSetup(commentIdStr, postId);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            } else if (data.status === 'repair_required') {
                                // Phase 4: 需要修复 → 显示重试按钮
                                showCatAiStatus(commentIdStr, data.message || '回复记录异常，点击重试', true);
                                retryBtnSetup(commentIdStr, postId);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            } else if (data.status === 'processing' || data.status === 'pending') {
                                // F2：每次 processing/pending 都维持进行中提示。旧实现仅在含“同步”时才
                                // show，期间一次普通评论触发的全量重绘会把状态气泡冲掉且不再出现，看起来像卡死。
                                // showCatAiStatus 对已存在节点只更新文本，不会重复创建。
                                if (data.message && data.message.includes('同步')) {
                                    showCatAiStatus(commentIdStr, '回复已生成，正在同步……');
                                } else {
                                    showCatAiStatus(commentIdStr, '小猫正在回复中…');
                                }
                                window.__catAiPollTimers[commentIdStr] = setTimeout(poll, baseInterval);
                            } else {
                                removeCatAiStatus(commentIdStr);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            }
                        })
                        .catch(function(err) {
                            clearTimeout(timeoutId);
                            // Phase 3-P0-2: 迟到回调防护——任务已取消则跳过，避免清理后重新调度轮询
                            if ((window._catAiCancelled || 0) !== myGlobalEpoch ||
                                (window.__catAiCancelledByComment[commentIdStr] || 0) !== myCommentEpoch) { return; }
                            // F1：请求与退避等待耗时在下一轮 poll 开头统一计入 accumulatedRunTime
                            // 指数退避重试，而不是永久终止
                            if (retryCount < maxRetries) {
                                retryCount++;
                                var backoff = Math.min(baseInterval * Math.pow(2, retryCount), 30000);
                                window.__catAiPollTimers[commentIdStr] = setTimeout(poll, backoff);
                            } else {
                                showCatAiStatus(commentIdStr, '小猫暂时无法回复，点击重试', true);
                                retryBtnSetup(commentIdStr, postId);
                                clearCatAiPending(commentIdStr);
                                delete window.__catAiPollTimers[commentIdStr];
                                delete window.__catAiPollControllers[commentIdStr];
                            }
                        });
                }
                // F3：immediate=true（页面从隐藏恢复）时立即首查，不再固定等 2s
                window.__catAiPollTimers[commentIdStr] = setTimeout(poll, immediate ? 0 : baseInterval);
            }

            // ★ 显示重试按钮（同时覆盖信息流卡片与帖子详情弹窗中的状态节点）
            function retryBtnSetup(commentId, postId) {
                var statusEls = document.querySelectorAll('.cat-ai-status[data-comment-id="' + catAiCssValue(commentId) + '"]');
                Array.prototype.forEach.call(statusEls, function(statusEl) {
                    statusEl.innerHTML = '小猫暂时无法回复 <button type="button" class="cat-ai-retry-btn" onclick="window.__xtjRetryCatAi(\'' + safeJsStr(commentId) + '\', \'' + safeJsStr(postId) + '\')">重试</button>';
                });
            }
            window.__xtjRetryCatAi = async function(commentId, postId) {
                var commentIdStr = String(commentId);
                // ★ 修复：状态元素由 showCatAiStatus 创建，类名为 cat-ai-status + data-comment-id，
                // 同步更新信息流卡片和帖子详情弹窗中的所有匹配节点。
                var statusEls = document.querySelectorAll('.cat-ai-status[data-comment-id="' + catAiCssValue(commentIdStr) + '"]');
                Array.prototype.forEach.call(statusEls, function(statusEl) { statusEl.innerHTML = '小猫正在恢复……'; });
                try {
                    var resp = await window.xtjProtectedFetch('/api/comments/ai-reply-retry', {
                        method: 'POST',
                        body: JSON.stringify({ comment_id: commentIdStr })
                    });
                    var payload = await resp.json().catch(function() { return {}; });
                    if (!resp.ok) {
                        var errMsg = payload.message || payload.error || '重试失败';
                        // ★ 2026-12-08（审计 02 M12）：作者被限制时直接显示、不可重试——
                        //   不再给重试按钮，否则被限制用户点重试又会建任务。
                        if (payload.code === 'author_restricted') {
                            showCatAiStatus(commentIdStr, '该账号已被限制，暂不可用小猫回复', true);
                            try { localStorage.removeItem('xtj_cat_ai_retryable_' + commentIdStr); } catch (e) {}
                            return;
                        }
                        showCatAiStatus(commentIdStr, errMsg, true);
                        retryBtnSetup(commentIdStr, postId);
                        return;
                    }
                    if (payload.status === 'completed') {
                        var aiComment = payload.data || payload;
                        if (aiComment && aiComment.id) {
                            upsertAiComment(aiComment, commentIdStr, postId);
                            removeCatAiStatus(commentIdStr);
                            return;
                        }
                    }
                    if (payload.status === 'rate_limited') {
                        showCatAiStatus(commentIdStr, payload.message || '调用过于频繁，请稍后再试', true);
                        retryBtnSetup(commentIdStr, postId);
                        return;
                    }
                    // pending/processing - 开始轮询
                    removeCatAiStatus(commentIdStr);
                    pollCatAiReply(commentIdStr, postId);
                } catch (e) {
                    console.error('[CatAI] retry failed:', e);
                    showCatAiStatus(commentIdStr, '重试失败，请检查网络后重试', true);
                    retryBtnSetup(commentIdStr, postId);
                }
            };

            // ★ 统一 AI 评论插入函数（polling 和 Realtime 共用）
            function upsertAiComment(aiComment, sourceCommentId, postId) {
                if (!aiComment || !aiComment.id || !aiComment.content || !aiComment.content.trim()) return;
                // Realtime and polling must accept exactly the same AI reply
                // shape; a generated comment from another post must not be
                // rendered under the current source comment.
                if (aiComment.generated_by_ai !== true || String(aiComment.user_name || '') !== 'cat_ai') return;
                var aiIdStr = String(aiComment.id);
                var srcIdStr = String(sourceCommentId);
                if (String(aiComment.parent_comment_id || '') !== srcIdStr) return;
                if (postId != null && aiComment.post_id != null && String(aiComment.post_id) !== String(postId)) return;
                // 去重：检查 feedAllComments、信息流和帖子详情 DOM
                var existingInFeed = (feedAllComments || []).some(function(item) {
                    return item && item.id != null && String(item.id) === aiIdStr;
                });
                var insertedNewComment = !existingInFeed;
                var feedRoot = document.getElementById('feed');
                var detailModal = document.getElementById('postDetailModal');
                var detailActive = !!(detailModal && detailModal.classList.contains('active') && String(window.__xtjPostDetailCurrentId || '') === String(postId || aiComment.post_id || ''));
                var existingInDom = feedRoot ? feedRoot.querySelector('.comment-item[data-comment-id="' + catAiCssValue(aiIdStr) + '"]') : document.querySelector('.comment-item[data-comment-id="' + catAiCssValue(aiIdStr) + '"]');
                var existingInDetail = !detailActive || (detailModal && detailModal.querySelector('.comment-item[data-comment-id="' + catAiCssValue(aiIdStr) + '"]'));
                if (existingInFeed && existingInDom && existingInDetail) return; // 已存在，跳过
                // 加入 feedAllComments
                feedAllComments = (feedAllComments || []).filter(function(item) {
                    return !(item && item.id != null && String(item.id) === aiIdStr);
                });
                feedAllComments.push(aiComment);
                if (insertedNewComment) {
                    (feedAllPosts || []).forEach(function(post) {
                        if (String(post && post.id) !== String(postId)) return;
                        var total = Number(post.comment_count);
                        if (Number.isFinite(total)) post.comment_count = total + 1;
                    });
                }
                if (typeof window.__xtjApplyPostDetailComment === 'function') {
                    try { window.__xtjApplyPostDetailComment('INSERT', aiComment); } catch (_) {}
                }
                // Phase 3-P0-3: 修复缓存写入顺序——先插入 DOM，成功后再写缓存。
                // 原代码在 DOM 插入前写缓存，若 insertCatAiCommentIntoDOM 返回
                // source_comment_missing，AI 回复已写入缓存却不在 DOM，产生孤儿缓存。
                // 插入 DOM，返回结果
                var result = insertCatAiCommentIntoDOM(aiComment, srcIdStr, postId);
                if (!result.inserted) {
                    // P-10 修复：走定向局部补丁重绘，避免传反参数或拿 { id: postId } 空壳替换掉真实帖子卡片。
                    if (result.reason === 'source_comment_missing' && postId != null) {
                        try {
                            if (typeof window.__xtjSchedulePostCardPatch === 'function') {
                                window.__xtjSchedulePostCardPatch(postId);
                            }
                        } catch (e) {
                            console.warn('[CatAI] upsert patch failed:', e);
                        }
                    }
                } else {
                    // Phase 3-P0-3: DOM 插入成功后再写缓存，保证缓存与 DOM 一致
                    try { writeFeedCacheSnapshot(); } catch(e) {}
                }
                // 同步评论数量
                if (typeof syncPostCommentCount === 'function') syncPostCommentCount(postId);
                // 更新个人活动
                if (typeof renderProfileActivity === 'function') renderProfileActivity();
            }

            // ★ 直接将 AI 回复插入 DOM（正确层级：源评论的 .comment-replies 容器内；同时覆盖信息流与详情弹窗）
            function insertCatAiCommentIntoDOM(aiComment, sourceCommentId, postId) {
                if (!aiComment || !aiComment.id) return { inserted: false, reason: 'invalid_data' };
                var aiIdStr = String(aiComment.id);
                var srcIdStr = String(sourceCommentId);
                var sourceEls = document.querySelectorAll('.comment-item[data-comment-id="' + catAiCssValue(srcIdStr) + '"]');
                if (!sourceEls || !sourceEls.length) return { inserted: false, reason: 'source_comment_missing' };
                // 移除旧状态
                removeCatAiStatus(srcIdStr);
                var insertedCount = 0;
                Array.prototype.forEach.call(sourceEls, function(sourceEl) {
                    var scope = sourceEl.closest('#postDetailModal') || sourceEl.closest('#feed') || document;
                    if (scope.querySelector('.comment-item[data-comment-id="' + catAiCssValue(aiIdStr) + '"]')) return;
                    // ★ 查找或创建 .comment-replies 容器
                    var repliesContainer = sourceEl.querySelector('.comment-replies');
                    if (!repliesContainer) {
                        repliesContainer = document.createElement('div');
                        repliesContainer.className = 'comment-replies';
                        sourceEl.appendChild(repliesContainer);
                    }
                    // 创建 AI 评论 DOM（与静态渲染共用 buildCommentRowHtml，结构一致）
                    var aiEl = document.createElement('div');
                    aiEl.className = 'comment-item cat-ai-comment';
                    aiEl.setAttribute('data-comment-id', aiIdStr);
                    aiEl.setAttribute('data-parent-comment-id', srcIdStr);
                    aiEl.setAttribute('data-user-name', '小猫');
                    // 回复挂在第二层以下的评论上时，用 @ 点名上一条的作者。
                    var nestedUnderReply = sourceEl.closest('.comment-replies');
                    aiEl.innerHTML = buildCommentRowHtml(aiComment, nestedUnderReply ? sourceEl.getAttribute('data-user-name') : '');
                    // ★ 追加到 .comment-replies 容器内，而非源评论的兄弟节点
                    repliesContainer.appendChild(aiEl);
                    insertedCount++;
                });
                if (!insertedCount) return { inserted: false, reason: 'already_exists' };
                return { inserted: true, reason: 'ok' };
            }

            function showCatAiStatus(commentId, message, fadeOut) {
                // Phase 3-P0-4: 当状态包含"重试"文字时不自动 fadeOut。
                // retryBtnSetup 会在该元素内插入重试按钮，原逻辑 3 秒后移除整个元素导致
                // 重试按钮不可用。包含"重试"时保持元素常驻，直到用户操作或新状态覆盖。
                if (fadeOut && typeof message === 'string' && message.indexOf('重试') !== -1) {
                    fadeOut = false;
                }
                // ★ 2026-09-11 修复（S-2）：文案不含"重试"但需要挂重试按钮的状态
                // （如 blocked / rate_limited 后用户手动再点、后端返回自定义 message）
                // 由调用方在 showCatAiStatus 之后再调 retryBtnSetup 注入 <button>。
                // 旧实现里 3000ms 定时器是"先调度后插入按钮"，一旦按钮被插入，
                // 定时器仍会把整个容器（含按钮）摘掉 —— 表现为"重试按钮一闪就没"。
                // 修复：定时器回调里二次判定 —— 只要容器内已经存在重试按钮，
                // 就放弃移除并保持常驻，交由用户操作或新状态覆盖。
                var _catAiHasRetryBtn = function(el) {
                    if (!el) return false;
                    if (el.querySelector && el.querySelector('.cat-ai-retry-btn')) return true;
                    if (el.textContent && el.textContent.indexOf('重试') !== -1) return true;
                    return false;
                };
                // Phase 3-P0-5: retryable 状态持久化到 localStorage，避免评论重渲染后丢失。
                // 仅对带"重试"的状态持久化（真正的 retryable 状态）。
                if (typeof message === 'string' && message.indexOf('重试') !== -1) {
                    try {
                        var postId = (window.__catAiPollStatus && window.__catAiPollStatus[String(commentId)])
                            ? window.__catAiPollStatus[String(commentId)].postId : null;
                        var retryableEntry = { message: message, postId: postId, ts: Date.now() };
                        localStorage.setItem('xtj_cat_ai_retryable_' + String(commentId), JSON.stringify(retryableEntry));
                    } catch(e) {}
                }
                var commentEls = document.querySelectorAll('.comment-item[data-comment-id="' + catAiCssValue(commentId) + '"]');
                var existingEls = document.querySelectorAll('.cat-ai-status[data-comment-id="' + catAiCssValue(commentId) + '"]');
                if (existingEls.length) {
                    Array.prototype.forEach.call(existingEls, function(existing) {
                        existing.textContent = message;
                        if (fadeOut) {
                            existing.classList.add('cat-ai-fade-out');
                            setTimeout(function() {
                                if (!existing.parentNode) return;
                                // S-2：定时器到期时二次判定，按钮已存在则不移除
                                if (_catAiHasRetryBtn(existing)) return;
                                existing.parentNode.removeChild(existing);
                            }, 3000);
                        }
                    });
                }
                Array.prototype.forEach.call(commentEls, function(commentEl) {
                    var nextEl = commentEl.nextElementSibling;
                    if (nextEl && nextEl.classList && nextEl.classList.contains('cat-ai-status') && nextEl.getAttribute('data-comment-id') === String(commentId)) return;
                    var statusEl = document.createElement('div');
                    statusEl.className = 'cat-ai-status';
                    statusEl.setAttribute('data-comment-id', commentId);
                    statusEl.textContent = message;
                    statusEl.style.cssText = 'font-size:12px;color:var(--text-muted);padding:4px 0 4px 8px;font-style:italic;margin-left:36px;animation:catAiPulse 1.5s ease-in-out infinite;';
                    if (fadeOut) {
                        statusEl.classList.add('cat-ai-fade-out');
                        setTimeout(function() {
                            if (!statusEl.parentNode) return;
                            // S-2：同上，retryBtnSetup 在这 3 秒窗口内注入的按钮不能被摘掉
                            if (_catAiHasRetryBtn(statusEl)) return;
                            statusEl.parentNode.removeChild(statusEl);
                        }, 3000);
                    }
                    if (commentEl.parentNode) commentEl.parentNode.insertBefore(statusEl, commentEl.nextSibling);
                });
            }

            function removeCatAiStatus(commentId) {
                var els = document.querySelectorAll('.cat-ai-status[data-comment-id="' + catAiCssValue(commentId) + '"]');
                Array.prototype.forEach.call(els, function(el) {
                    if (el && el.parentNode) el.parentNode.removeChild(el);
                });
                // Phase 3-P0-5: 状态被显式移除（completed/blocked）时也清除 retryable 缓存。
                try { localStorage.removeItem('xtj_cat_ai_retryable_' + String(commentId)); } catch(e) {}
            }

            // Phase 3-P0-5: 恢复持久化的 retryable 状态。
            // 在评论重新渲染后调用，遍历 DOM 中的评论项，对仍有持久化 retryable 状态的
            // 评论重新显示重试按钮。超过 1 小时的 retryable 状态视为过期并清除。
            function restoreCatAiRetryableStatuses() {
                var toRestore = [];
                var now = Date.now();
                var keysToRemove = [];
                for (var i = 0; i < localStorage.length; i++) {
                    var key = localStorage.key(i);
                    if (!key || key.indexOf('xtj_cat_ai_retryable_') !== 0) continue;
                    var commentId = key.substring('xtj_cat_ai_retryable_'.length);
                    try {
                        var entry = JSON.parse(localStorage.getItem(key) || '{}');
                        if (!entry.ts || (now - entry.ts) > 60 * 60 * 1000) {
                            keysToRemove.push(key);
                            continue;
                        }
                        toRestore.push({ commentId: commentId, message: entry.message, postId: entry.postId });
                    } catch(e) {
                        keysToRemove.push(key);
                    }
                }
                keysToRemove.forEach(function(k) { try { localStorage.removeItem(k); } catch(e) {} });
                toRestore.forEach(function(item) {
                    var commentEl = document.querySelector('.comment-item[data-comment-id="' + catAiCssValue(item.commentId) + '"]');
                    if (!commentEl) return;
                    var existingStatus = document.querySelector('.cat-ai-status[data-comment-id="' + catAiCssValue(item.commentId) + '"]');
                    if (existingStatus) return; // 状态已存在，不重复
                    // 重新显示 retryable 状态和重试按钮
                    var statusEl = document.createElement('div');
                    statusEl.className = 'cat-ai-status';
                    statusEl.setAttribute('data-comment-id', item.commentId);
                    statusEl.textContent = item.message || '小猫暂时无法回复，点击重试';
                    statusEl.style.cssText = 'font-size:12px;color:var(--text-muted);padding:4px 0 4px 8px;font-style:italic;margin-left:36px;';
                    commentEl.parentNode.insertBefore(statusEl, commentEl.nextSibling);
                    if (item.postId) {
                        retryBtnSetup(item.commentId, item.postId);
                    }
                });
                // ★ 2026-12-08（审计 02 L10）：恢复刷新前进行中的任务轮询——
                //   扫描未完成的 pending 任务（1 小时内），评论在 DOM 里且没有
                //   retryable 终态时，重新开始轮询并显示“小猫正在回复中…”。
                try {
                    var pendingKeys = [];
                    for (var pi = 0; pi < localStorage.length; pi++) {
                        var pkey = localStorage.key(pi);
                        if (pkey && pkey.indexOf('xtj_cat_ai_pending_') === 0) pendingKeys.push(pkey);
                    }
                    pendingKeys.forEach(function(pkey) {
                        var pid = pkey.substring('xtj_cat_ai_pending_'.length);
                        var pentry = null;
                        try { pentry = JSON.parse(localStorage.getItem(pkey) || '{}'); } catch (e) { pentry = null; }
                        if (!pentry || !pentry.ts || (now - pentry.ts) > 60 * 60 * 1000) {
                            try { localStorage.removeItem(pkey); } catch (e) {}
                            return;
                        }
                        try { if (localStorage.getItem('xtj_cat_ai_retryable_' + pid)) return; } catch (e) {}
                        if (window.__catAiPollTimers && window.__catAiPollTimers[pid]) return;
                        var pEl = document.querySelector('.comment-item[data-comment-id="' + catAiCssValue(pid) + '"]');
                        if (!pEl) return;
                        try { pollCatAiReply(pid, pentry.postId || '', true); } catch (e) {}
                    });
                } catch (e) {}
            }
            window.__xtjRestoreCatAiRetryable = restoreCatAiRetryableStatuses;

            // ===================== 小猫 AI 评论渲染 =====================
            function renderCatAiComment(comment) {
                if (!comment || comment.user_name !== 'cat_ai' || !comment.generated_by_ai) return '';
                return '<div class="comment-item cat-ai-comment" data-comment-id="' + escapeHtml(comment.id) + '" data-parent-comment-id="' + escapeHtml(comment.parent_comment_id || '') + '" data-user-name="小猫">' + buildCommentRowHtml(comment, '') + '</div>';
            }

            var __xtjDeferredWarmupQueued = false;
            function queueDeferredStartupTasks() {
                if (!currentUser || __xtjDeferredWarmupQueued) return;
                __xtjDeferredWarmupQueued = true;
                setTimeout(function() {
                    Promise.resolve().then(function() { return saveUserInfo(currentUser, false); }).catch(function() {});
                    try { loadDockChatList(); } catch(_) {}
                    try { updateUnreadBadge(); } catch(_) {}
                    try { loadAnnouncements(); } catch(_) {}
                    try { startRestrictionPolling(); } catch(_) {}
                    try { subscribeToMessages(); } catch(_) {}
                    try { subscribeToComments(); } catch(_) {}
                    try { startDMPolling(); } catch(_) {}
                    try { subscribeToAnnouncements(); } catch(_) {}
                    try { startReportReplyPolling(); } catch(_) {}
                }, 90);
            }

            async function initUI() {
                var unauthUI = document.getElementById("unauthUI");
                var authUI = document.getElementById("authUI");
                var annBtnWrapper = document.getElementById("announcement-btn-wrapper");
                var reportBtnWrapper = document.getElementById("report-btn-wrapper");
                var profileName = document.getElementById("profileName");
                var profileStatus = document.getElementById("profileStatus");
                var myNameEl = document.getElementById("myName");
                var myAvatarEl = document.getElementById("myAvatar");
                var publishBox = document.getElementById("publishBox");

                // 缺失关键元素时不崩溃：仅做必要的登录态兜底
                // ★ 04 L-19：myName/myAvatar/profileName/profileStatus 原先无守卫，
                //   元素缺失时 initUI 会 TypeError 崩溃；参照 annBtnWrapper 纳入同一守卫。
                if (!unauthUI || !authUI || !annBtnWrapper || !myNameEl || !myAvatarEl || !profileName || !profileStatus) {
                    if (currentUser) {
                        queueDeferredStartupTasks();
                    } else {
                        __xtjDeferredWarmupQueued = false;
                        stopRestrictionPolling();
                        userRestrictions = { is_banned: false, is_blacklisted: false, is_muted: false };
                        hideBlockedScreen();
                        hideMuteIndicator();
                    }
                    return;
                }
                
                if (currentUser) {
                    unauthUI.style.display = "none";
                    authUI.style.display = "flex";
                    annBtnWrapper.style.display = "block";
                    if (reportBtnWrapper) reportBtnWrapper.style.display = "block";
                    if (typeof window.bindHeaderActionButtons === 'function') window.bindHeaderActionButtons();
                    myNameEl.textContent = currentUser;
                    myAvatarEl.textContent = currentUser[0].toUpperCase();
                    myAvatarEl.className = "avatar";
                    
                    // 更新我的页面显示
                    profileName.textContent = currentUser;
                    profileStatus.textContent = "查看资料";
                    
                    // 显示发布框
                    if (publishBox) publishBox.style.display = "block";
                    
                    // 加载头像
                    loadUserAvatar();
                    loadProfileActivity(true);
                    
                    queueDeferredStartupTasks();
                } else {
                    __xtjDeferredWarmupQueued = false;
                    unauthUI.style.display = "flex";
                    authUI.style.display = "none";
                    annBtnWrapper.style.display = "none";
                    if (reportBtnWrapper) reportBtnWrapper.style.display = "none";
                    
                    stopRestrictionPolling();
                    // 退出后复位限制状态：否则同一账号再次登录时限制集合没变，checkUserRestrictions
                    // 不会重画禁言条/发布框锁定。
                    userRestrictions = { is_banned: false, is_blacklisted: false, is_muted: false };
                    hideBlockedScreen();
                    hideMuteIndicator();
                    
                    // 更新"我的"页面显示（未登录状态）
                    profileName.textContent = "未登录";
                    profileStatus.textContent = "点击登录";
                    myNameEl.textContent = "";
                    myAvatarEl.textContent = "?"; myAvatarEl.className = "avatar";
                    
                    // 隐藏发布区域
                    if (publishBox) publishBox.style.display = "none";
                    
                    // 更新头像显示
                    var profileAvatar = document.getElementById('profileAvatar');
                    if (profileAvatar) {
                        profileAvatar.innerHTML = '?';
                    }
                    loadProfileActivity(true);
                    
                    try { stopDMPolling(); } catch(e) {}
                }
            }

            async function loadUserAvatar() {
                var avatarOwner = currentUser;
                try {
                    var cachedAvatars = readAvatarCacheFromStorage();
                    if (cachedAvatars[currentUser] && cachedAvatars[currentUser].url) {
                        avatarCache[currentUser] = cachedAvatars[currentUser];
                        updateAllAvatarElements(cachedAvatars[currentUser].url);
                    } else {
                        // localStorage 无缓存：远程获取头像
                        var avatarUrl = await fetchAvatarUrl(avatarOwner);
                        if (currentUser !== avatarOwner) return;
                        if (avatarUrl) {
                            setAvatarCacheEntry(currentUser, 'has_avatar', avatarUrl);
                            try {
                                cachedAvatars[currentUser] = { state: 'has_avatar', url: avatarUrl, fetched_at: Date.now() };
                                writeAvatarCacheToStorage(cachedAvatars);
                            } catch(e) {}
                            updateAllAvatarElements(avatarUrl);
                        } else {
                            var profileAvatar = document.getElementById('profileAvatar');
                            var myAvatar = document.getElementById('myAvatar');
                            if (profileAvatar) profileAvatar.innerHTML = currentUser ? escapeHtml(currentUser[0].toUpperCase()) : '?';
                            if (myAvatar) myAvatar.innerHTML = currentUser ? escapeHtml(currentUser[0].toUpperCase()) : '?';
                        }
                    }
                } catch(e) {
                    console.error("加载头像失败:", e);
                }
            }
