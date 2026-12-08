!function() {
    var e = !1, t = null, o = {
        scale: 1,
        tx: 0,
        ty: 0
    }, n = [], i = -1, a = 0, r = 0, s = null, l = 0, c = !1, d = !1, p = 0, u = !1, f = !1, m = new Map, v = null, y = null, h = null, w = 1 / 0, g = 0, b = 0, x = 0, I = null, B = {
        isActive: !1,
        dy: 0,
        scale: 1,
        opacity: 1
    }, P = null, E = !1, L = Object.create(null);
    var pendingPreviewDeletes = new Set();
    // G-H1: 进行中下载的 AbortController；无下载时为 null。取消按钮用它中止 fetch。
    var downloadAbort = null;
    window.addEventListener('xtj:visual-viewport-change', function(){if(e){M();if(s){s.style.transition="none";s.style.transform="translate3d("+-a+"px,0,0)";}l=0;}});
    window.addEventListener('xtj:permissions-ready', function() { if (e && t) j(i); });
    function T(e) {
        return "close" === e ? '<span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18"></path><path d="m6 6 12 12"></path></svg></span>' : "info" === e ? '<span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><path d="M12 12v4"></path><path d="M12 8h.01"></path></svg></span>' : "share" === e ? '<span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="18" cy="5" r="3"></circle><circle cx="6" cy="12" r="3"></circle><circle cx="18" cy="19" r="3"></circle><path d="m8.6 13.5 6.8 4"></path><path d="m15.4 6.5-6.8 4"></path></svg></span>' : "rotate" === e ? '<span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-1.5,0)"><path d="M20 11a8 8 0 1 0 2.35 5.65"></path><path d="M20 4v7h-7"></path></g></svg></span>' : "delete" === e ? '<span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"></path><path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2"></path><path d="m19 6-1 13a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"></path><path d="M10 11v6"></path><path d="M14 11v6"></path></svg></span>' : "";
    }
    // P4: removed duplicate function N for toast — it was shadowed by the
    // index setter declared at line ~159 and never reachable. window.showToast
    // is already defined independently below.
    "function" != typeof window.showToast && (window.showToast = function(e) {
        e && console.warn("[photo-preview]", e);
    });
    function M() {
        var root = document.getElementById("photoPreviewOverlay");
        a = root && root.clientWidth || window.innerWidth; r = root && root.clientHeight || window.innerHeight;
        s = document.getElementById("ppSlideTrack");
        if (!s || (s._ppWidth === a && s._ppHeight === r)) return;
        s._ppWidth = a; s._ppHeight = r;
        s.querySelectorAll(".pp-slide-slot").forEach(function(slot) { slot.style.width = a + "px"; slot.style.height = r + "px"; });
        s.style.width = 3 * a + "px"; s.style.height = r + "px";
    }
    function k(e) {
        for (var t = n, o = -1; o <= 1; o++) {
            if (o !== 0 && window.xtjMediaSaveData && window.xtjMediaSaveData()) continue;
            var i = e + o;
            // 邻图只预取没有预览图的；有预览图的先显示预览，轮到它时再读原图，不为没看的图花流量、也不和当前这张抢带宽。
            i >= 0 && i < t.length && t[i].imageUrl && !(t[i].thumbUrl || t[i].thumb) && (o !== 0) && U(t[i].imageUrl);
        }
    }
    function z(e) {
        var t = n;
        if (s) {
            var o = document.getElementById("ppPrevImg"), i = document.getElementById("ppNextImg");
            e > 0 && t[e - 1] ? D(o, t[e - 1].imageUrl) : D(o, null), e < t.length - 1 && t[e + 1] ? D(i, t[e + 1].imageUrl) : D(i, null);
        }
    }
    var C = {}, _ = {}, H = {}, S = 3, previewCacheOrder = [], PREVIEW_CACHE_LIMIT = 12, PREVIEW_CACHE_PIXELS = 32 * 1024 * 1024;
    function cachePreviewImage(e, t) {
        if (!e || !t) return;
        t.naturalWidth > 0 && markOriginalLoaded(e);
        var pixelCost = t.naturalWidth * t.naturalHeight;
        if (pixelCost > PREVIEW_CACHE_PIXELS) return;
        // Cache detached images only: slide nodes change URL on every navigation.
        if (t.isConnected) {
            var srcToCache = t.currentSrc || t.src || e;
            // Never retain a transient blob: URL or re-fetch the raw HTTP URL for an already-fetched blob.
            if (/^blob:/i.test(srcToCache)) {
                if (!(t.naturalWidth > 0)) return;
                t = { complete: !0, naturalWidth: t.naturalWidth, naturalHeight: t.naturalHeight, _ppBlobUrl: srcToCache };
            } else {
                var cached = new Image();
                cached.decoding = "async";
                cached.src = srcToCache;
                t = cached;
            }
        } else if (/^blob:/i.test(t.currentSrc || t.src || "")) {
            // Keep a zero-network metadata marker; blobUrls already owns the in-memory Blob URL.
            if (!(t.naturalWidth > 0)) return;
            t = { complete: !0, naturalWidth: t.naturalWidth, naturalHeight: t.naturalHeight, _ppBlobUrl: t.currentSrc || t.src };
        }
        t._ppCachedPixels = pixelCost;
        C[e] = t;
        var o = previewCacheOrder.indexOf(e);
        o >= 0 && previewCacheOrder.splice(o, 1), previewCacheOrder.push(e);
        var pixels = previewCacheOrder.reduce(function(sum, url) {
            var image = C[url];
            return sum + (image ? image._ppCachedPixels || 0 : 0);
        }, 0);
        while (previewCacheOrder.length > 1 && (previewCacheOrder.length > PREVIEW_CACHE_LIMIT || pixels > PREVIEW_CACHE_PIXELS)) {
            var oldest = previewCacheOrder.shift(), image = C[oldest];
            pixels -= image ? image._ppCachedPixels || 0 : 0;
            delete C[oldest];
        }
    }
    document.addEventListener("visibilitychange", function() {
        if (!document.hidden) return;
        previewCacheOrder.length = 0, Object.keys(C).forEach(function(e) {
            delete C[e];
        });
    });
    // ---- 2026-11-01 原图加载进度条 + 已加载原图记录 ----
    // loadedOriginals：本次访问中已完整加载过的原图地址。再次打开这些图时不再先显示预览图，
    // 直接读设备上的原图（Service Worker 里是 304 校验，不重复下载）。
    var loadedOriginals = Object.create(null), loadedOriginalOrder = [];
    function markOriginalLoaded(url) {
        if (!url || loadedOriginals[url]) return;
        loadedOriginals[url] = 1; loadedOriginalOrder.push(url);
        while (loadedOriginalOrder.length > 300) delete loadedOriginals[loadedOriginalOrder.shift()];
    }
    // 把原图读进设备缓存（Service Worker / 浏览器缓存）并报告进度；之后 <img> 再取同一地址只是一次校验。
    // 同一地址同时只读一次：查看器在 4 秒兜底、切图等时刻会换一个加载者，新加载者接着看同一条下载，不会重头再来。
    var warming = Object.create(null);
    // 下载好的原图以 blob 地址留在内存里（最近 6 张、不超过 72MB）：显示时直接用它，不再向服务器发第二次请求，
    // 所以进度条走到头时图片已经在手，只剩解码；同一张图再次打开也不用任何网络。
    var blobUrls = Object.create(null), blobOrder = [], blobSizes = Object.create(null), BLOB_LIMIT = 6, BLOB_BYTES = 72 * 1024 * 1024;
    function forgetBlob(key) {
        var u = blobUrls[key];
        if (!u) return;
        delete blobUrls[key]; delete blobSizes[key];
        var i = blobOrder.indexOf(key); i >= 0 && blobOrder.splice(i, 1);
        if (C[key] && (C[key].src === u || C[key].currentSrc === u || C[key]._ppBlobUrl === u)) {
            delete C[key];
            var ci = previewCacheOrder.indexOf(key);
            ci >= 0 && previewCacheOrder.splice(ci, 1);
        }
        try { URL.revokeObjectURL(u); } catch (err) {}
    }
    function rememberBlob(key, blob) {
        forgetBlob(key);
        try { blobUrls[key] = URL.createObjectURL(blob); } catch (err) { return; }
        blobSizes[key] = blob.size; blobOrder.push(key);
        var bytes = function() { return blobOrder.reduce(function(sum, k) { return sum + (blobSizes[k] || 0); }, 0); };
        while (blobOrder.length > 1 && (blobOrder.length > BLOB_LIMIT || bytes() > BLOB_BYTES)) forgetBlob(blobOrder[0]);
    }
    function originalDisplayUrl(url) {
        if (blobUrls[url]) {
            var idx = blobOrder.indexOf(url);
            if (idx >= 0 && idx !== blobOrder.length - 1) {
                blobOrder.splice(idx, 1);
                blobOrder.push(url);
            }
            return blobUrls[url];
        }
        return window.XtjPostOriginals ? window.XtjPostOriginals.displayUrl(url) : url;
    }
    // 换账号时丢掉内存里的原图，避免上一个账号的图被下一个账号看到。
    if (window.__ppBlobOwner === undefined) window.__ppBlobOwner = window.currentUser || "";
    window.addEventListener("auth-ready", function() {
        var who = window.currentUser || "";
        if (window.__ppBlobOwner !== who) {
            blobOrder.slice().forEach(forgetBlob);
            loadedOriginals = Object.create(null);
            loadedOriginalOrder = [];
            previewCacheOrder.length = 0;
            Object.keys(C).forEach(function(k) { delete C[k]; });
        }
        window.__ppBlobOwner = who;
    });
    var BLOB_MAX_FILE = 64 * 1024 * 1024;
    function formatBytesUnit(bytes, forceMB) {
        var b = Math.max(0, Number(bytes) || 0);
        if (forceMB || b >= 1024 * 1024) return (b / (1024 * 1024)).toFixed(1) + "MB";
        if (b >= 1024) return Math.round(b / 1024) + "KB";
        return b > 0 ? "1KB" : "0KB";
    }
    function formatOriginalProgressLabel(loaded, total, p, hasRealBytes) {
        var l = Math.max(0, Number(loaded) || 0);
        var tot = Math.max(0, Number(total) || 0);
        if (tot > 0) {
            var useMB = tot >= 1024 * 1024;
            if (hasRealBytes || p <= 0 || p >= 1) {
                var shown = p >= 1 ? tot : Math.min(l, tot);
                return formatBytesUnit(shown, useMB) + " / " + formatBytesUnit(tot, useMB);
            }
            return Math.max(1, Math.min(99, Math.round((Number(p) || 0) * 100))) + "% · " + formatBytesUnit(tot, useMB);
        }
        if (l > 0) return formatBytesUnit(l, !1);
        return Math.max(0, Math.min(100, Math.round((Number(p) || 0) * 100))) + "%";
    }
    function knownOriginalSize(url) {
        try {
            if (url && L && L[url] > 0) return Number(L[url]) || 0;
            if (t && t.imageUrl === url) {
                var s0 = Number(t.fileSize || t.file_size || t.size || 0);
                if (s0 > 0) return s0;
            }
            if (Array.isArray(n)) {
                for (var idx = 0; idx < n.length; idx++) {
                    if (n[idx] && n[idx].imageUrl === url) {
                        var s1 = Number(n[idx].fileSize || n[idx].file_size || n[idx].size || 0);
                        if (s1 > 0) return s1;
                    }
                }
            }
        } catch (err) {}
        return 0;
    }
    function watchOriginal(url, onProgress, key) {
        var entry = warming[url];
        if (!entry) {
            entry = warming[url] = { p: 0, loaded: 0, total: 0, subs: [], killTimer: 0, ctl: window.AbortController ? new AbortController() : null };
            var finish;
            entry.promise = new Promise(function(resolve) { finish = function(ok) { clearTimeout(entry.stall); if (warming[url] === entry) delete warming[url]; if (t && t.imageUrl === (key || url)) syncOriginalBtn(); resolve(ok); }; });
            if (!url || /^(blob|data):/i.test(url) || typeof fetch !== "function") finish(!1);
            else (function() {
                var chunks = [], loaded = 0, total = 0, type = "", etag = "", retries = 0, sessionRefreshed = !1;
                // 10 秒一个字节都没来：放弃这条下载，交给 <img> 直接加载（它自带 30 秒看门狗和「重试」界面），不让查看器一直转圈。
                function arm() { clearTimeout(entry.stall); entry.stall = setTimeout(function() { try { entry.ctl && entry.ctl.abort(); } catch (err) {} finish(!1); }, 10000); }
                function report(forceDone) {
                    entry.loaded = loaded;
                    entry.total = total;
                    if (total > 0) entry.p = forceDone ? 1 : Math.min(.94, loaded / total);
                    else if (forceDone) entry.p = 1;
                    if (total > 0 || loaded > 0) {
                        var info = { loaded: loaded, total: total };
                        entry.subs.slice().forEach(function(cb) { cb(entry.p, info); });
                    }
                }
                function complete() {
                    // 数据不够就当断了：接着取剩下的，不拿残缺的图当图显示。
                    if (total && loaded < total) return retry();
                    if (!total && loaded > 0) total = loaded;
                    if (key && total > 0 && L) L[key] = total;
                    report(!0);
                    // 只收确实是图片的响应（服务端限额页、错误页不能当图显示）。
                    if (key && /^image\//i.test(type) && loaded > 0) rememberBlob(key, new Blob(chunks, { type: type }));
                    finish(!0);
                }
                // 网络断了：用 Range 从断开的地方接着下（带 ETag 保证是同一张图），最多 4 次；其余情况交给 <img> 自己加载并走原有的重试界面。
                function retry() {
                    if (entry.ctl && entry.ctl.signal.aborted) return finish(!1);
                    if (retries++ < 4 && loaded > 0 && etag) setTimeout(attempt, 500 * retries); else finish(!1);
                }
                function attempt() {
                    arm();
                    var resume = loaded > 0 && !!etag;
                    fetch(url, { credentials: "same-origin", signal: entry.ctl ? entry.ctl.signal : undefined, headers: resume ? { Range: "bytes=" + loaded + "-", "If-Range": etag } : undefined }).then(function(res) {
                        if ((res.status === 401 || res.status === 403) && !sessionRefreshed && typeof window.xtjEnsureMediaSession === "function") {
                            sessionRefreshed = !0;
                            clearTimeout(entry.stall);
                            return window.xtjEnsureMediaSession(url, { force: !0 }).then(function(ok) {
                                if (entry.ctl && entry.ctl.signal.aborted) return finish(!1);
                                if (ok) attempt(); else finish(!1);
                            }, function() { finish(!1); });
                        }
                        if (res.status === 206 && resume) {
                            var range = (res.headers.get("Content-Range") || "").match(/\/(\d+)$/);
                            if (range) total = Number(range[1]);
                        } else if (res.ok) {
                            if (resume) { chunks = []; loaded = 0; }
                            total = Number(res.headers.get("Content-Length")) || 0;
                        } else return retry();
                        if (key && total > 0 && L) L[key] = total;
                        type = type || res.headers.get("Content-Type") || "";
                        etag = res.headers.get("ETag") || etag;
                        // 太大的原图不留在内存里：放弃这条下载，交给 <img> 直接加载（进度条走缓慢趋近）。
                        if (total > BLOB_MAX_FILE) { try { entry.ctl && entry.ctl.abort(); } catch (err) {} return finish(!1); }
                        if (total > 0) report(!1);
                        if (!res.body || !res.body.getReader) return res.arrayBuffer().then(function(buffer) {
                            var bytes = new Uint8Array(buffer);
                            if (res.status === 206 && resume) { chunks.push(bytes); loaded += bytes.byteLength; }
                            else { chunks = [bytes]; loaded = bytes.byteLength; }
                            complete();
                        }, retry);
                        var reader = res.body.getReader();
                        arm();
                        (function pump() {
                            reader.read().then(function(r) {
                                if (r.done) return complete();
                                arm();
                                if (r.value) { chunks.push(r.value); loaded += r.value.length; }
                                if (loaded > BLOB_MAX_FILE) { try { entry.ctl && entry.ctl.abort(); } catch (err) {} return finish(!1); }
                                report(!1);
                                pump();
                            }, retry);
                        })();
                    }, retry);
                }
                attempt();
            })();
        }
        clearTimeout(entry.killTimer); entry.killTimer = 0;
        entry.subs.push(onProgress);
        if (entry.p || entry.loaded || entry.total) onProgress(entry.p, { loaded: entry.loaded, total: entry.total });
        return {
            promise: entry.promise,
            release: function() {
                var i = entry.subs.indexOf(onProgress);
                if (i < 0) return;
                entry.subs.splice(i, 1);
                // 没有人再等这条下载了：稍等一下（可能马上有新加载者接手），再中止。
                if (!entry.subs.length) entry.killTimer = setTimeout(function() {
                    if (warming[url] === entry && !entry.subs.length) {
                        delete warming[url];
                        try { entry.ctl && entry.ctl.abort(); } catch (err) {}
                        if (t && t.imageUrl === (key || url)) syncOriginalBtn();
                    }
                }, 400);
            }
        };
    }
    var ppBar = (function() {
        var FLOWERS = 14, st = null, seq = 0;
        function build() {
            var host = document.getElementById("photoPreviewOverlay");
            if (!host) return null;
            var el = document.createElement("div");
            el.className = "pp-load-progress"; el.setAttribute("aria-hidden", "true");
            var html = '<span class="pp-load-fill"></span><span class="pp-load-flowers">';
            for (var i = 0; i < FLOWERS; i++) {
                var seed = (i * 37 + 11) % 17;
                html += '<i style="left:' + ((i + .5) / FLOWERS * 100).toFixed(2) + '%;--r:' + (seed * 21 - 150) + 'deg;--y:' + ((seed % 5) - 2) + 'px;--s:' + (.82 + (seed % 4) * .09).toFixed(2) + '">' +
                    '<svg viewBox="0 0 20 20" focusable="false"><g fill="currentColor"><ellipse cx="10" cy="4.6" rx="3.1" ry="4.4"/><ellipse cx="10" cy="4.6" rx="3.1" ry="4.4" transform="rotate(72 10 10)"/><ellipse cx="10" cy="4.6" rx="3.1" ry="4.4" transform="rotate(144 10 10)"/><ellipse cx="10" cy="4.6" rx="3.1" ry="4.4" transform="rotate(216 10 10)"/><ellipse cx="10" cy="4.6" rx="3.1" ry="4.4" transform="rotate(288 10 10)"/></g><circle cx="10" cy="10" r="1.7" fill="#d9577f"/></svg></i>';
            }
            el.innerHTML = html + '</span><span class="pp-load-label"></span>';
            host.appendChild(el);
            place(el, host);
            return el;
        }
        // 放在放大/缩小按钮那一栏的中间高度：按钮竖排时取两个按钮的中点，横排（桌面）时放在工具栏正上方。
        function place(el, host) {
            try {
                var zs = Array.prototype.filter.call(host.querySelectorAll(".pp-zoom-btn"), function(b) { var r = b.getBoundingClientRect(); return r.width > 0 && r.height > 0; });
                if (zs.length < 2) return;
                var hr = host.getBoundingClientRect(), a = zs[0].getBoundingClientRect(), b = zs[1].getBoundingClientRect();
                var stacked = Math.abs(a.top - b.top) > Math.min(a.height, b.height) * .6, h = el.offsetHeight || 24, bottom;
                if (stacked) bottom = hr.bottom - ((Math.min(a.top, b.top) + Math.max(a.bottom, b.bottom)) / 2 + h / 2);
                else bottom = hr.bottom - Math.min(a.top, b.top) + 10;
                el.style.bottom = Math.max(6, Math.round(bottom)) + "px";
            } catch (err) {}
        }
        function applyNow(s) {
            if (!s.node) return;
            s.node.style.setProperty("--p", s.p.toFixed(3));
            var flowers = s._flowers || (s._flowers = s.node.querySelectorAll(".pp-load-flowers i"));
            for (var i = 0; i < flowers.length; i++) flowers[i].classList.toggle("on", (i + .5) / FLOWERS <= s.p + .001);
            var lbl = s._lbl || (s._lbl = s.node.querySelector(".pp-load-label"));
            if (lbl) lbl.textContent = formatOriginalProgressLabel(s.loaded, s.total, s.p, s.hasRealBytes);
        }
        function apply(s, immediate) {
            if (!s.node) return;
            if (immediate || typeof requestAnimationFrame !== "function") {
                if (s._raf) { cancelAnimationFrame(s._raf); s._raf = 0; }
                applyNow(s);
                return;
            }
            if (s._raf) return;
            s._raf = requestAnimationFrame(function() {
                s._raf = 0;
                if (!s.dead) applyNow(s);
            });
        }
        function setP(s, p, real, info) {
            if (s.dead) return;
            var dirty = !1;
            if (real) s.lastReal = Date.now();
            if (info && typeof info === "object") {
                if (info.total > 0 && info.total !== s.total) { s.total = info.total; dirty = !0; }
                if (info.loaded > 0 && info.loaded > s.loaded) { s.loaded = info.loaded; s.hasRealBytes = !0; dirty = !0; }
            }
            if (p > s.p) { s.p = Math.min(.98, p); dirty = !0; }
            if (dirty) apply(s);
        }
        function kill(s, delay) {
            if (s.dead) return;
            s.dead = !0; clearInterval(s.creep); clearTimeout(s.showTimer); clearTimeout(s.cancelTimer);
            if (s._raf) { cancelAnimationFrame(s._raf); s._raf = 0; }
            if (st === s) st = null;
            var node = s.node;
            if (!node) return;
            setTimeout(function() {
                node.classList.remove("show");
                setTimeout(function() { node.parentNode && node.parentNode.removeChild(node); }, 420);
            }, delay);
        }
        return {
            // 开始（或接手）某张原图的进度显示。用户主动点击「查看原图」时传 immediate:true 立即无缝衔接显示，消除按钮闪现空档。
            start: function(url, opts) {
                var s = st;
                var initTotal = Math.max(0, Number(opts && opts.totalBytes) || 0);
                var immediate = !!(opts && opts.immediate);
                if (s && !s.dead && s.url === url) {
                    clearTimeout(s.cancelTimer); s.cancelTimer = 0;
                    if (initTotal > 0 && !s.total) { s.total = initTotal; apply(s); }
                } else {
                    s && kill(s, 0);
                    s = st = { url: url, p: 0, loaded: 0, total: initTotal, hasRealBytes: !1, node: null, dead: !1, lastReal: 0 };
                    var mountBar = function() {
                        if (s.dead) return;
                        s.node = build(); if (!s.node) return;
                        apply(s, !0);
                        void s.node.offsetWidth;
                        s.node.classList.add("show");
                        // 工具栏按钮刚打开时还在做入场动画，位置稳定后再校准一次高度。
                        setTimeout(function() { s.node && !s.dead && place(s.node, s.node.parentNode); }, 450);
                    };
                    if (immediate) mountBar();
                    else s.showTimer = setTimeout(mountBar, 250);
                    // 服务端没给总大小或读取失败时，进度缓慢趋近 90%，原图一就位就走到 100%。
                    s.creep = setInterval(function() { Date.now() - s.lastReal > 1200 && setP(s, s.p + (.9 - s.p) * .05, !1); }, 140);
                }
                var token = s.owner = ++seq;
                return {
                    set: function(p, info) { setP(s, p, !0, info); },
                    finish: function() {
                        if (s.owner !== token || s.dead) return;
                        s.p = 1;
                        if (s.total > 0) { s.loaded = s.total; s.hasRealBytes = !0; }
                        else if (s.loaded > 0) { s.total = s.loaded; s.hasRealBytes = !0; }
                        apply(s, !0);
                        kill(s, s.node ? 380 : 0);
                    },
                    // 稍作等待：换加载者时新加载者会立刻接手同一个进度条，不会闪一下消失再出现。
                    cancel: function() { if (s.owner !== token || s.dead) return; clearTimeout(s.cancelTimer); s.cancelTimer = setTimeout(function() { kill(s, 0); }, 160); }
                };
            },
            cancelAll: function() { st && kill(st, 0); },
            placeNode: place
        };
    })();
    window.__ppCancelProgress = function() { ppBar.cancelAll(); };
    function ensureOriginalBtn() {
        var host = document.getElementById("photoPreviewOverlay");
        if (!host) return null;
        var btn = host.querySelector("#ppOriginalBtn");
        if (!btn) {
            btn = document.createElement("button");
            btn.type = "button";
            btn.id = "ppOriginalBtn";
            btn.className = "pp-original-btn";
            btn.hidden = !0;
            btn.setAttribute("aria-label", "查看原图");
            btn.textContent = "查看原图";
            host.appendChild(btn);
        }
        if (!btn._ppOrigBound) {
            btn._ppOrigBound = !0;
            btn.addEventListener("pointerdown", function(ev) { ev.stopPropagation(); });
            if (!btn.getAttribute("onclick")) {
                btn.addEventListener("click", function(ev) { window.ppLoadOriginal && window.ppLoadOriginal(ev); });
            }
        }
        return btn;
    }
    function syncOriginalBtn() {
        var btn = ensureOriginalBtn();
        if (!btn) return;
        var host = document.getElementById("photoPreviewOverlay");
        var img = document.getElementById("photoPreviewImage");
        var curUrl = t && t.imageUrl;
        var _activeWarm = warming[curUrl] && warming[curUrl].subs && warming[curUrl].subs.length > 0;
        var show = !!(e && host && !host.classList.contains("pp-img-error") && curUrl && img &&
            img._ppUrl === curUrl && img._ppShowingPreview === !0 && !img._ppLoadingOriginal &&
            !_activeWarm && !loadedOriginals[curUrl] && typeof img._ppLoadOriginal === "function");
        if (btn._ppPlaceTimer) { clearTimeout(btn._ppPlaceTimer); btn._ppPlaceTimer = 0; }
        btn.hidden = !show;
        if (show) {
            ppBar.placeNode(btn, host);
            btn._ppPlaceTimer = setTimeout(function() {
                btn._ppPlaceTimer = 0;
                !btn.hidden && host && host.classList.contains("active") && ppBar.placeNode(btn, host);
            }, 450);
        }
    }
    window.__ppSyncOriginalBtn = syncOriginalBtn;
    window.ppLoadOriginal = function(ev) {
        if (ev) { try { ev.preventDefault(); ev.stopPropagation(); } catch (_) {} }
        var img = document.getElementById("photoPreviewImage");
        if (!img || typeof img._ppLoadOriginal !== "function" || img._ppLoadingOriginal) return !1;
        img._ppLoadOriginal();
        return !0;
    };
    function U(e) {
        if (!e) return Promise.resolve();
        if (C[e]) return Promise.resolve();
        if (_[e]) return _[e];
        var t = new Promise(function(t) {
            var o = new Image;
            o.decoding = "async";
            o.fetchPriority = "low";
            function safeCacheAndResolve() {
                // P4: only cache images that truly loaded (naturalWidth > 0).
                // Broken images have naturalWidth === 0; caching them wastes a
                // cache slot and permanently blocks retry (U returns early on C[e]).
                o.naturalWidth > 0 && cachePreviewImage(e, o);
                delete _[e], delete H[e], t();
            }
            function n() {
                o.complete ? safeCacheAndResolve() : (o.onload = safeCacheAndResolve, o.onerror = function() {
                    // P4: onerror — do NOT cache the broken image, just resolve
                    delete _[e], delete H[e], t();
                });
            }
            o.src = originalDisplayUrl(e), "decode" in o ? o.decode().then(function() {
                safeCacheAndResolve();
            }).catch(function() {
                n();
            }) : n();
        });
        return _[e] = t, t;
    }
    function clearPreviewImageLoad(image, resetSource) {
        if (!image) return;
        image._ppFullPreloadCleanup && image._ppFullPreloadCleanup(!0);
        image._ppFullPreloadCleanup = null;
        image._ppBeginOriginal = null;
        image._ppLoadOriginal = null;
        image._ppShowingPreview = !1;
        image._ppLoadingOriginal = !1;
        image._ppObjectUrl && (URL.revokeObjectURL(image._ppObjectUrl), image._ppObjectUrl = null);
        image._ppCleanup && image._ppCleanup(), image._ppCleanup = null, image._ppLoadGen = (image._ppLoadGen || 0) + 1,
        image._ppUrl = null, image._ppProgressiveUrl = null, image._ppListenerUrl = null, image.onload = null, image.onerror = null,
        image.classList.remove("pp-placeholder"), image.style.transition = "none";
        resetSource && (image.removeAttribute("src"), image.style.opacity = "0");
    }
    // The preview-sized copy of a photo in the current list, when one differs from the original. Navigating to a
    // photo whose original is still downloading shows this at once instead of an empty screen.
    function previewFirstUrl(url) {
        try {
            var list = n;
            if (!url || !Array.isArray(list)) return "";
            for (var k = 0; k < list.length; k++) {
                if (list[k] && list[k].imageUrl === url) {
                    var th = list[k].thumbUrl || list[k].thumb || "";
                    return th && th !== url ? th : "";
                }
            }
        } catch (err) {}
        return "";
    }
    function D(e, t, forceReload) {
        if (e) {
            // 2026-12-06 照片墙 P0-3：原来把邻图槽直接置 null → 左右滑动时相邻图永远是纯黑空槽，
            // 等 260ms 动画停了才「啪」地闪出来。改为绑定轻量预览图（?preview=1），绝不自动下原图。
            if (e.id !== 'photoPreviewImage' && window.xtjMediaSaveData && window.xtjMediaSaveData() && t) {
                t = window.xtjMediaPreviewUrl ? window.xtjMediaPreviewUrl(t) : t;
            }
            if (!t) {
                clearPreviewImageLoad(e, !0);
                e.style.opacity = "0";
                e.classList.remove("pp-placeholder");
                return;
            }
            // 2026-12-01 按需加载原图：邻图槽已加载好预览并被提升为当前图时，不再自动拉原图，只刷新「查看原图」按钮。
            if (e._ppUrl === t && e._ppShowingPreview && e.id === 'photoPreviewImage' && !forceReload) {
                e.style.transition = "none";
                e.style.opacity = "1";
                syncOriginalBtn();
                return;
            }
            if (e._ppUrl === t) {
                // 若当前展示的是该 URL 的 Blob 对象图（渐进加载中），保持不动，避免用原 URL 覆盖
                if (e._ppObjectUrl) return e.style.transition = "none", void (e.style.opacity = "1");
                if (e.complete && e.naturalWidth > 0) return e.style.transition = "none", void (e.style.opacity = "1");
                if (!forceReload && e._ppListenerUrl === t && e._ppCleanup) return;
            } else {
                // 换 URL 前彻底清旧图，避免切换时残影；同时取消缩略图打开时的原图预加载回调。
                e._ppFullPreloadCleanup && e._ppFullPreloadCleanup(!0);
                e._ppFullPreloadCleanup = null;
                e._ppCleanup && e._ppCleanup();
                e._ppObjectUrl && (URL.revokeObjectURL(e._ppObjectUrl), e._ppObjectUrl = null);
                e.style.transition = "none";
                e.style.opacity = "0";
                e.style.backgroundImage = "";
                e.classList.remove("pp-placeholder");
                try { e.removeAttribute("src"); } catch (err) {}
            }
            e._ppCleanup && e._ppCleanup();
            e._ppUrl = t;
            // Even an HTTP cache hit must decode the new source before becoming visible.
            e.decoding = "async";
            e.fetchPriority = e.id === "photoPreviewImage" ? "high" : "low";
            e.style.transition = "none", e.removeAttribute("src"), e.style.opacity = "0";
            // 重置该 URL 的失败预算：每次导航到(或重载)此图都重新获得完整的重试次数，
            // 避免"看坏图→切走→再切回"时 H[url] 沿用旧值导致只试 1 次就显示占位图。
            delete H[t];
            var n = !1, i = 0, a = (e._ppLoadGen || 0) + 1, r = null;
            e._ppLoadGen = a;
            function cleanup() {
                r && (clearTimeout(r), r = null), e.removeEventListener("load", handleLoad), e.removeEventListener("error", handleError), e.onload = null, e.onerror = null, e._ppListenerUrl === t && (e._ppListenerUrl = null), e._ppCleanup === cleanup && (e._ppCleanup = null);
            }
            function handleLoad() {
                n || e._ppLoadGen !== a || e._ppUrl !== t || (n = !0, cleanup(), C[t] || cachePreviewImage(t, e), delete H[t], revealDecoded());
            }
            function revealDecoded() {
                var ready = typeof e.decode === "function" ? e.decode() : Promise.resolve();
                ready.then(function() {
                    if (e._ppLoadGen !== a || e._ppUrl !== t) return;
                    e.style.transition = "none";
                    e.style.opacity = "1";
                    e.style.backgroundImage = "";
                }, function() {
                    if (e._ppLoadGen === a && e._ppUrl === t && e.complete && e.naturalWidth > 0) { e.style.opacity = "1"; e.style.backgroundImage = ""; }
                });
            }
            function handleError() {
                n || e._ppLoadGen !== a || e._ppUrl !== t || (cleanup(), (i = (H[t] || 0) + 1) <= S ? (H[t] = i, r = setTimeout(function() {
                    e._ppUrl === t && e._ppLoadGen === a && (n = !1, e._ppCleanup = cleanup, e.addEventListener("load", handleLoad), e.addEventListener("error", handleError), e._ppListenerUrl = t, e.removeAttribute("src"), e.src = t);
                }, 500 * i)) : (n = !0, e._ppUrl = null, delete H[t], function(e) {
                    if (!e) return;
                    e.style.transition = "opacity 0.3s ease", e.style.opacity = "1", e.classList.add("pp-placeholder");
                }(e)));
            }
            e._ppCleanup = cleanup, e.addEventListener("load", handleLoad), e.addEventListener("error", handleError), e._ppListenerUrl = t;
            forceReload && forgetBlob(t);
            var displaySource = originalDisplayUrl(t);
            var firstSource = forceReload || loadedOriginals[t] ? "" : previewFirstUrl(t);
            if (firstSource) {
                // 2026-12-01 按需加载原图（省流量）：先加载并展示预览图，不自动下载原图；
                // 用户点击底部 50% 透明度的「查看原图」按钮后再下载原图并显示樱花加载进度条。
                e.removeEventListener("load", handleLoad); e.removeEventListener("error", handleError); e._ppListenerUrl = null;
                e._ppShowingPreview = !0; e._ppLoadingOriginal = !1;
                var fullImage = null, swapped = !1, bar = null, watch = null, thumbRetries = 0, thumbRetryTimer = null;
                function clearThumbListeners() {
                    if (thumbRetryTimer) { clearTimeout(thumbRetryTimer); thumbRetryTimer = null; }
                    e.removeEventListener("load", onThumbLoad);
                    e.removeEventListener("error", onThumbError);
                }
                function onThumbLoad() {
                    if (e._ppLoadGen !== a || e._ppUrl !== t) return;
                    clearThumbListeners();
                    e.style.opacity = "1";
                    if (e.id === "photoPreviewImage") syncOriginalBtn();
                }
                function fallbackFromThumbToOriginal() {
                    if (swapped || e._ppLoadGen !== a || e._ppUrl !== t) return;
                    clearThumbListeners();
                    e._ppShowingPreview = !1; e._ppLoadingOriginal = !1; e._ppLoadOriginal = null;
                    if (e.id === "photoPreviewImage") syncOriginalBtn();
                    e._ppCleanup = cleanup;
                    e.addEventListener("load", handleLoad);
                    e.addEventListener("error", handleError);
                    e._ppListenerUrl = t;
                    e.src = window.xtjRetryOriginalImageUrl ? window.xtjRetryOriginalImageUrl(t) : t;
                }
                function onThumbError() {
                    if (swapped || e._ppLoadGen !== a || e._ppUrl !== t) return;
                    if (thumbRetries < 2) {
                        thumbRetries++;
                        var delay = 450 * thumbRetries;
                        thumbRetryTimer = setTimeout(function() {
                            if (swapped || e._ppLoadGen !== a || e._ppUrl !== t) return;
                            var retryUrl = window.xtjRetryOriginalImageUrl ? window.xtjRetryOriginalImageUrl(firstSource) : firstSource;
                            var kick = function() {
                                if (swapped || e._ppLoadGen !== a || e._ppUrl !== t) return;
                                e.removeAttribute("src");
                                e.src = retryUrl;
                            };
                            if (thumbRetries === 1 && typeof window.xtjEnsureMediaSession === "function") {
                                window.xtjEnsureMediaSession(firstSource, { force: !0 }).then(kick, kick);
                            } else {
                                kick();
                            }
                        }, delay);
                    } else {
                        // 预览档多次失败时自动兜底直接加载原图，避免无谓落入「图片加载失败 · 重试」。
                        fallbackFromThumbToOriginal();
                    }
                }
                e.addEventListener("load", onThumbLoad);
                e.addEventListener("error", onThumbError);
                e.style.transition = "none"; e.src = firstSource; e.style.opacity = "1";
                e._ppCleanup = function() {
                    clearThumbListeners();
                    if (fullImage) { fullImage.onload = null; fullImage.onerror = null; if (!swapped) { try { fullImage.src = ""; } catch (err) {} } fullImage = null; }
                    if (!swapped) { watch && watch.release(); watch = null; bar && bar.cancel(); bar = null; }
                    e._ppBeginOriginal = null;
                    e._ppLoadOriginal = null;
                    e._ppShowingPreview = !1;
                    e._ppLoadingOriginal = !1;
                    cleanup();
                };
                var swapToOriginal = function() {
                    if (swapped) return;
                    swapped = !0;
                    clearThumbListeners();
                    if (fullImage) { fullImage.onload = null; fullImage.onerror = null; }
                    watch && watch.release(); watch = null;
                    bar && bar.finish(); bar = null;
                    if (e._ppLoadGen !== a || e._ppUrl !== t) return;
                    e._ppShowingPreview = !1; e._ppLoadingOriginal = !1; e._ppLoadOriginal = null;
                    markOriginalLoaded(t);
                    if (e.id === "photoPreviewImage") syncOriginalBtn();
                    e.style.backgroundImage = "url(" + JSON.stringify(firstSource) + ")"; e.style.backgroundSize = "100% 100%"; e.style.backgroundRepeat = "no-repeat";
                    e._ppCleanup = cleanup; e.addEventListener("load", handleLoad); e.addEventListener("error", handleError); e._ppListenerUrl = t;
                    e.src = displaySource;
                    e.complete && e.naturalWidth > 0 && handleLoad();
                };
                var failOriginalKeepPreview = function() {
                    if (swapped) return;
                    if (fullImage) { fullImage.onload = null; fullImage.onerror = null; fullImage = null; }
                    watch && watch.release(); watch = null;
                    bar && bar.cancel(); bar = null;
                    if (e._ppLoadGen !== a || e._ppUrl !== t) return;
                    // 原图失败时保留当前可见的预览图，不把正常画面破坏成「图片加载失败」，允许再次点「查看原图」重试。
                    e._ppLoadingOriginal = !1;
                    e._ppShowingPreview = !0;
                    if (e.id === "photoPreviewImage") {
                        syncOriginalBtn();
                        window.showToast && window.showToast("原图加载失败，请重试");
                    }
                };
                var beginOriginal = function() {
                    if (swapped || e._ppLoadingOriginal || e._ppLoadGen !== a || e._ppUrl !== t) return;
                    e._ppLoadingOriginal = !0;
                    if (e.id === "photoPreviewImage") syncOriginalBtn();
                    fullImage = new Image();
                    fullImage.decoding = "async";
                    try { fullImage.fetchPriority = "high"; } catch (err) {}
                    fullImage.onload = function() { (typeof fullImage.decode === "function" ? fullImage.decode() : Promise.resolve()).then(swapToOriginal, swapToOriginal); };
                    fullImage.onerror = failOriginalKeepPreview;
                    var startOriginal = function() {
                        if (swapped || !fullImage || e._ppLoadGen !== a || e._ppUrl !== t) return;
                        displaySource = originalDisplayUrl(t);
                        fullImage.src = displaySource;
                        fullImage.complete && fullImage.naturalWidth > 0 && swapToOriginal();
                    };
                    bar = ppBar.start(t, { immediate: !0, totalBytes: knownOriginalSize(t) });
                    watch = watchOriginal(originalDisplayUrl(t), bar.set, t);
                    watch.promise.then(startOriginal);
                };
                e._ppLoadOriginal = beginOriginal;
                if (e.id === "photoPreviewImage") syncOriginalBtn();
                return;
            }
            var directLoad = function() {
                e.src = forceReload && displaySource === t && window.xtjRetryOriginalImageUrl ? window.xtjRetryOriginalImageUrl(t) : displaySource;
                e.complete && e.naturalWidth > 0 && handleLoad();
            };
            // 没有预览图可垫底的当前这张：先读原图并显示进度条，读完（或读不了）再交给 <img>，错误重试照旧由 <img> 负责。
            if (e.id === "photoPreviewImage" && !forceReload && !loadedOriginals[t] && !/^(blob|data):/i.test(displaySource)) {
                var directBar = ppBar.start(t, { totalBytes: knownOriginalSize(t) }), directWatch = watchOriginal(displaySource, directBar.set, t), directSettled = !1, directBarDone = !1;
                var doneDirectBar = function(ok) {
                    if (directBarDone) return;
                    directBarDone = !0;
                    e.removeEventListener("load", onDirectLoad);
                    e.removeEventListener("error", onDirectError);
                    ok ? directBar.finish() : directBar.cancel();
                };
                var onDirectLoad = function() { doneDirectBar(!0); };
                var onDirectError = function() { doneDirectBar(!1); };
                e._ppCleanup = function() { if (!directSettled) directWatch.release(); doneDirectBar(!1); cleanup(); };
                directWatch.promise.then(function() {
                    if (directSettled || e._ppLoadGen !== a || e._ppUrl !== t) return;
                    directSettled = !0; directWatch.release();
                    displaySource = originalDisplayUrl(t);
                    e.addEventListener("load", onDirectLoad);
                    e.addEventListener("error", onDirectError);
                    directLoad();
                    if (e.complete && e.naturalWidth > 0) doneDirectBar(!0);
                });
                return;
            }
            directLoad();
        }
    }
    function O(e) {
        cancelTrackAnimation();
        if (M(), s) {
            var t = n, o = document.getElementById("ppPrevImg"), i = document.getElementById("photoPreviewImage"), r = document.getElementById("ppNextImg");
            // Promote the exact decoded neighbor node instead of showing it,
            // then clearing/reloading that same original in the center slot.
            var desired = t[e] && t[e].imageUrl;
            var ready = [o, r].find(function (image) {
                return image && image._ppUrl === desired && image.complete && image.naturalWidth > 0 && image.style.opacity !== '0';
            });
            if (ready && i && i._ppUrl !== desired) {
                var nextSlot = ready.parentNode, currentSlot = i.parentNode, sideId = ready.id;
                ready.id = 'photoPreviewImage'; i.id = sideId;
                currentSlot.appendChild(ready); nextSlot.appendChild(i);
                if (ready.__xtjLoadingElement) currentSlot.appendChild(ready.__xtjLoadingElement);
                if (i.__xtjLoadingElement) nextSlot.appendChild(i.__xtjLoadingElement);
                i = ready;
                o = document.getElementById('ppPrevImg'); r = document.getElementById('ppNextImg');
            }
            // 提升上来的邻图保持预览态并同步「查看原图」按钮，不再自动下载原图。
            if (i && i._ppShowingPreview && i._ppUrl === desired) { syncOriginalBtn(); }
            // Only recycle side slots after the decoded neighbor owns the center.
            if (o) { clearPreviewImageLoad(o, !0); }
            if (r) { clearPreviewImageLoad(r, !0); }
            t[e] && D(i, t[e].imageUrl), e > 0 && t[e - 1] ? D(o, t[e - 1].imageUrl) : D(o, null),
            e < t.length - 1 && t[e + 1] ? D(r, t[e + 1].imageUrl) : D(r, null), l = 0, c = !1,
            syncOriginalBtn(),
            s.classList.remove("snapping"), s.style.transition = "none", s.style.transform = "translateX(" + -a + "px)",
            // 强制一次回流后再允许 transition，防止残影叠在滑动层
            void s.offsetWidth,
            t[e] && window.updateAmbientBackground && window.updateAmbientBackground(t[e].imageUrl);
        }
    }
    function cancelTrackAnimation() {
        if (s && s._ppAnimationCleanup) s._ppAnimationCleanup();
        c = !1; f = !1;
    }
    function R(e, t) {
        if (!s) { if (t) t(); return; }
        c = !0;
        s.classList.add("snapping");
        var reduced = document.documentElement.getAttribute("data-xtj-motion") === "off" ||
            (window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
        var duration = reduced ? 0 : 260;
        var hint = window.__xtjPreviewSwipeHint;
        window.__xtjPreviewSwipeHint = null;
        if (!reduced && hint && (Date.now() - hint.at) < 160 && hint.vw > 0) {
            var remRatio = Math.max(0.15, Math.min(1, 1 - Math.abs(hint.dx || 0) / hint.vw));
            var speedBoost = Math.min(0.45, Math.abs(hint.vx || 0) * 0.22);
            duration = Math.round(Math.max(120, Math.min(260, 260 * remRatio * (1 - speedBoost))));
        }
        s.style.transition = "transform " + duration + "ms cubic-bezier(0.33, 1, 0.68, 1)";
        var done = !1, timer = null;
        function cleanup() {
            done = !0;
            if (timer) clearTimeout(timer);
            s.removeEventListener("transitionend", finish);
            s._ppAnimationCleanup = null;
            s.classList.remove("snapping");
        }
        function finish(event) {
            if (event && (event.target !== s || event.propertyName !== "transform")) return;
            if (done) return;
            cleanup(); c = !1;
            if (t) t();
        }
        s._ppAnimationCleanup = cleanup;
        s.addEventListener("transitionend", finish);
        timer = setTimeout(finish, duration + 100);
        s.style.transform = "translateX(" + e + "px)";
        if (reduced) finish();
    }
    function A(e) {
        if (s) {
            c = !0;
            var t = Math.abs(l - e), o = Math.min(Math.max(.5 * t, 150), 400);
            s.classList.add("snapping"), s.style.transition = "transform " + o + "ms cubic-bezier(0.33, 1, 0.68, 1)";
            // P4: 幂等 finish — transitionend 与 setTimeout 谁先触发都只执行一次，
            // 防止 transitionend 未触发时动画锁 c 永久卡死（与函数 R 一致）。
            var _done = !1, _fallback = null, r = function(event) {
                if (event && (event.target !== s || event.propertyName !== "transform")) return;
                if (_done) return;
                _done = !0;
                s.removeEventListener("transitionend", r);
                s._ppAnimationCleanup = null;
                if (_fallback) { clearTimeout(_fallback); _fallback = null; }
                s.classList.remove("snapping"), c = !1,
                // ★ 修复 B3：回弹完成后位移 l 归零。此前 W() 越界回弹不重置 l，
                // 残留位移会导致下一次 pointerup 的翻页判定（|U| > a/4）误判方向。
                l = 0,
                Y(10);
                var e = i, t = n, o = document.getElementById("ppPrevImg"), a = (document.getElementById("photoPreviewImage"),
                document.getElementById("ppNextImg"));
                e > 0 && t[e - 1] ? D(o, t[e - 1].imageUrl) : D(o, null), e < t.length - 1 && t[e + 1] ? D(a, t[e + 1].imageUrl) : D(a, null),
                setTimeout(function() {
                    k(e);
                }, 500);
            };
            s._ppAnimationCleanup = function() {
                _done = !0;
                s.removeEventListener("transitionend", r);
                if (_fallback) clearTimeout(_fallback);
                s._ppAnimationCleanup = null;
                s.classList.remove("snapping");
            };
            s.addEventListener("transitionend", r);
            // P4: setTimeout 兜底（transition 时长 + 120ms，与 R 的 320+120=440 模式一致）
            _fallback = setTimeout(r, o + 120);
            var d = -a + e;
            s.style.transform = "translateX(" + d + "px)";
        }
    }
    function N(e) {
        i = e, q(), t = n[e], j(e), F(e), M();
        if (t && window.syncPhotoViewCount) window.syncPhotoViewCount(t);
        if (s) {
            s.style.transition = "none";
            s.style.transform = "translateX(" + -a + "px)";
            s.classList.remove("snapping");
        }
        l = 0, c = !1, O(e), n[e] && window.updateAmbientBackground && window.updateAmbientBackground(n[e].imageUrl),
        f = !1;
        window.dispatchEvent(new CustomEvent("xtj:photo-changed"));
    }
    function W(e) {
        if (!f) {
            var t = i + e;
            if (t < 0 || t >= n.length) Math.abs(l) > 2 && A(0); else {
                f = !0, M();
                var o = 1 === e ? -2 * a : 0;
                // 预取目标与邻图，但不提前把错误 URL 留在当前中槽
                k(t), z(i), R(o, function() {
                    // Recenter and promote the decoded next image in one task.
                    if (s) {
                        s.style.transition = "none";
                        s.style.transform = "translateX(" + -a + "px)";
                    }
                    N(t);
                });
            }
        }
    }
    function j(e) {
        var o = n;
        if (o[e]) {
            var i = o[e];
            t = i, window.photoPreviewCurrent = i;
            if (window.renderPhotoStory) window.renderPhotoStory(i);
            else {
                var user = document.getElementById("photoPreviewUser"), time = document.getElementById("photoPreviewTime"), views = document.getElementById("photoPreviewViewsCount");
                if (user) user.textContent = i.username || "未知用户";
                if (time) time.textContent = new Date(i.timestamp).toLocaleString("zh-CN", {year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit"});
                if (views) views.textContent = i.views || "0";
            }
            var c = document.getElementById("ppDeleteBtn");
            if (c) {
                c.disabled = pendingPreviewDeletes.has(String(i.id));
                // L3 修复：移除硬编码管理员名 'xxz'，改用 isAdmin()（后端仍独立校验）
                var d = typeof window.isAdmin === "function" && window.isAdmin(), p = !!window.currentUser && window.currentUser === i.username;
                c.hidden = !(d || p);
                c.style.display = d || p ? 'flex' : 'none';
                c.title = '删除';
            }
        }
    }
    function F(e) {
        var t = n, o = document.getElementById("ppDots");
        if (!o || t.length <= 1) o && (o.style.display = "none"); else if (t.length > 7) {
            // Many photos: dots overflow the screen, so show a "3 / 14" counter instead.
            o.style.display = "flex";
            o.classList.add("pp-dots-count");
            o.textContent = (e + 1) + " / " + t.length;
        } else {
            o.style.display = "flex";
            o.classList.remove("pp-dots-count");
            for (var i = "", a = 0; a < t.length; a++) i += '<span class="pp-dot' + (a === e ? " active" : "") + '" data-index="' + a + '"></span>';
            o.innerHTML = i;
        }
    }
    function q() {
        o = {
            scale: 1,
            tx: 0,
            ty: 0
        }, v = null, b = 0, document.querySelectorAll(".pp-slide-img").forEach(function(e) {
            e.style.transform = "", e.style.borderRadius = "";
        });
    }
    function X(e, t) {
        var n = document.getElementById("photoPreviewImage");
        if (n) if (o.scale > 1.01) q(), n.classList.remove("zoomed"); else {
            var i = n.getBoundingClientRect();
            if (o.scale = 2, void 0 !== e && void 0 !== t) {
                var a = (e - i.left) / i.width, r = (t - i.top) / i.height, s = i.left + i.width * a, l = i.top + i.height * r;
                o.tx = -1 * (window.innerWidth / 2 - s), o.ty = -1 * (window.innerHeight / 2 - l);
            } else {
                var c = i.left + i.width / 2, d = i.top + i.height / 2;
                o.tx = -1 * (window.innerWidth / 2 - c), o.ty = -1 * (window.innerHeight / 2 - d);
            }
            var p = "translate3d(" + o.tx + "px," + o.ty + "px,0) scale(" + o.scale + ")";
            n.style.transform = p, n.classList.add("zoomed");
        }
    }
    function Y(e) {
        if (window.XTJHaptics) window.XTJHaptics.play('impact');
    }
    function V(immediate) {
        cancelTrackAnimation();
        ppBar.cancelAll();
        var _ob = document.getElementById("ppOriginalBtn");
        if (_ob) _ob.hidden = !0;
        if (immediate === true && (downloadAbort || E)) {
            try { if (downloadAbort) downloadAbort.abort(); } catch (_) {}
            downloadAbort = null;
            $();
            E = !1;
        }
        if (e) {
            e = !1;
            var t = document.getElementById("photoPreviewOverlay");
            if (t) {
                // ★ 修复：关闭动画的延迟清槽定时器存入 overlay，重开预览时取消，
                // 防止 220/280ms 后误清掉新打开图片的 src（快速 关→开 竞态）。
                t._ppCloseWipeTimer && (clearTimeout(t._ppCloseWipeTimer), t._ppCloseWipeTimer = null);
                t._cleanupPreview && t._cleanupPreview(), t._cleanupOpenListeners && t._cleanupOpenListeners(), t._openLoadGen = (t._openLoadGen || 0) + 1, q();
                var o = document.getElementById("photoPreviewImage"), n = t._openOrigin, i = t._openOriginImg, a = null;
                clearPreviewImageLoad(o, !1);
                if (immediate === true) {
                    ["photoPreviewImage", "ppPrevImg", "ppNextImg"].forEach(function(id){clearPreviewImageLoad(document.getElementById(id),!0);});
                    if(i){i.style.transition="";i.style.opacity="";}
                    t.style.opacity="";t.style.transition="";t.classList.remove("active");document.body.classList.remove("photo-previewing");return;
                }
                if (o && (a = o.getBoundingClientRect()), n && a && i && a.width > 0 && a.height > 0 && n.width > 0 && n.height > 0) {
                    i.style.transition = "none", i.style.opacity = "0";
                    var r = n.left - a.left, s = n.top - a.top, l = n.width / a.width, c = n.height / a.height, d = Math.min(l, c);
                    o.style.transition = "none", o.style.transform = "translate(0, 0) scale(1)", o.style.transformOrigin = "top left",
                    o.style.borderRadius = "0px", o.offsetHeight, t.style.transition = "opacity 0.28s cubic-bezier(0.22, 1, 0.36, 1)",
                    o.style.transition = "transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.3s cubic-bezier(0.22, 1, 0.36, 1)",
                    o.style.transform = "translate(" + r + "px, " + s + "px) scale(" + d + ")", o.style.borderRadius = 14 / d + "px",
                    t.style.opacity = "0", t._ppCloseWipeTimer = setTimeout(function() {
                        i && (i.style.transition = "", i.style.opacity = "");
                        // 关闭后清空三槽，防止下次打开残留
                        ["photoPreviewImage", "ppPrevImg", "ppNextImg"].forEach(function(id) {
                            var img = document.getElementById(id);
                            if (img) {
                                clearPreviewImageLoad(img, !0);
                                img.style.transform = "";
                                img.style.transformOrigin = "";
                                img.style.borderRadius = "";
                                img.style.opacity = "";
                            }
                        });
                        t.style.transition = "", t.style.opacity = "", t.classList.remove("active"), document.body.classList.remove("photo-previewing");
                    }, 280);
                } else t.style.transition = "opacity 0.22s cubic-bezier(0.55, 0, 1, 0.45)", t.style.opacity = "0",
                t._ppCloseWipeTimer = setTimeout(function() {
                    t.style.opacity = "", t.style.transition = "", t.classList.remove("active");
                    ["photoPreviewImage", "ppPrevImg", "ppNextImg"].forEach(function(id) {
                        var img = document.getElementById(id);
                        if (img) {
                            clearPreviewImageLoad(img, !0);
                            img.style.transform = "";
                            img.style.transformOrigin = "";
                            img.style.borderRadius = "";
                            img.style.opacity = "";
                        }
                    });
                    i && (i.style.transition = "", i.style.opacity = ""), document.body.classList.remove("photo-previewing");
                }, 220);
            } else document.body.classList.remove("photo-previewing");
        }
    }
    function Z(e) {
        return e || 0 === e ? e >= 1048576 ? (e / 1048576).toFixed(2) + " MB" : e >= 1024 ? (e / 1024).toFixed(1) + " KB" : e + " B" : "--";
    }
    function K(e, t) {
        return '<div class="pp-info-row"><span class="pp-info-label">' + e + '</span><span class="pp-info-value">' + t + "</span></div>";
    }
    function G(e, t) {
        var o = null == e || "" === e ? t || "--" : e;
        // 内置 escapeHtml 兜底：core.js 加载顺序变化或独立复用时，避免用户可控字段（username/exif）
        // 原样拼入 innerHTML 形成存储型 XSS（同 hotfix 的 escapeValue）
        var escapeFn = typeof window.escapeHtml === 'function' ? window.escapeHtml : function(s) {
            return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
        };
        return escapeFn(String(o));
    }
    function J(e) {
        if (!e) return "";
        var t = e.timestamp ? new Date(e.timestamp).toLocaleString("zh-CN") : "--", o = "";
        o += K("作者", G(e.username, "--")), o += K("时间", G(t, "--")), o += K("浏览", G(null != e.views ? e.views : 0, "0"));
        var n = "";
        n += K("大小", G(Z(e.fileSize), "--")), e.originalSize && Number(e.originalSize) > 0 && Number(e.originalSize) !== Number(e.fileSize || 0) && (n += K("原始大小", G(Z(e.originalSize), "--")));
        // G-L4: 删死 EXIF 块——服务端 inspectPhotoOriginal 只存 { orientation }，
        // make/model/fNumber/exposureTime/iso/focalLength 永不存在，这些行
        // 永远不显示。
        var a = '<div class="pp-info-section"><div class="pp-info-section-title">照片信息</div>' + o + '</div><div class="pp-info-divider"></div><div class="pp-info-section"><div class="pp-info-section-title">文件信息</div>' + n + "</div>";
        return a;
    }
    // P4: known duplicate — this function Q declaration is hoisted and later
    // overwritten by `Q = function() { ... }` in the assignment chain (~line 655).
    // The hoisted function is also used as a truthy flag in re() (~line 651:
    // `Q || (Q = !0, ...)`). Removing the declaration would change re()'s
    // behavior, so we keep it but document that the function body below is
    // dead code — the active version is the assignment at line ~655.
    function Q() {
        var e = t;
        if (e) {
            var o = document.getElementById("ppInfoModal");
            if (o && ("flex" === o.style.display || o.classList.contains("active") || o.classList.contains("closing"))) window.closePhotoInfo(); else {
                if (!o) {
                    var n = document.createElement("div");
                    n.className = "pp-info-modal", n.id = "ppInfoModal", n.innerHTML = '<div class="pp-info-modal-content"><div class="pp-info-modal-header"><span class="pp-info-modal-title">照片详情</span><button class="pp-info-modal-close" onclick="window.closePhotoInfo()">&times;</button></div><div class="pp-info-modal-body" id="ppInfoModalBody"></div></div>',
                    document.body.appendChild(n), o = n;
                }
                var infoTitle = o.querySelector(".pp-info-modal-title"), infoClose = o.querySelector(".pp-info-modal-close");
                infoTitle && !infoTitle.id && (infoTitle.id = "ppInfoModalTitle"), o.setAttribute("role", "dialog"),
                o.setAttribute("aria-modal", "true"), o.setAttribute("aria-labelledby", "ppInfoModalTitle"),
                infoClose && infoClose.setAttribute("aria-label", "关闭照片信息"), o._focusTrapInstalled || (o._focusTrapInstalled = !0,
                o.addEventListener("keydown", function(e) {
                    if ("Escape" === e.key) return e.preventDefault(), void window.closePhotoInfo();
                    if ("Tab" !== e.key) return;
                    var t = Array.from(o.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function(e) {
                        return null !== e.offsetParent;
                    });
                    if (!t.length) return e.preventDefault();
                    var n = t[0], i = t[t.length - 1];
                    e.shiftKey && document.activeElement === n ? (e.preventDefault(), i.focus()) : !e.shiftKey && document.activeElement === i && (e.preventDefault(), n.focus());
                }));
                o._bgListener || (o._bgListener = !0, o.addEventListener("click", function(e) {
                    e.target === o && window.closePhotoInfo();
                }));
                var i = "--";
                if (e.fileSize) {
                    var a = e.fileSize;
                    i = a >= 1048576 ? (a / 1048576).toFixed(2) + " MB" : a >= 1024 ? (a / 1024).toFixed(1) + " KB" : a + " B";
                }
                var r = "--";
                e.timestamp && (r = new Date(e.timestamp).toLocaleString("zh-CN"));
                var s = "";
                s += x("作者", I(e.username, "--")), s += x("时间", I(r, "--")), s += x("浏览", I(e.views || 0, "0"));
                var l = "";
                l += x("大小", I(i, "--"));
                // G-L4: 删死 EXIF 块（同 J，见上）——本函数体是已注明死代码的
                // hoisted Q 副本，字段永不存在。
                var d = '<div class="pp-info-section"><div class="pp-info-section-title">照片信息</div>' + s + '</div><div class="pp-info-divider"></div><div class="pp-info-section"><div class="pp-info-section-title">文件信息</div>' + l + "</div>";
                var p = document.getElementById("ppInfoModalBody");
                p && (p.innerHTML = d), o._closeTimeout && (clearTimeout(o._closeTimeout), o._closeTimeout = null);
                var u = o.querySelector(".pp-info-modal-content"), f = document.getElementById("ppInfoBtn"), m = null;
                if (f && (m = f.getBoundingClientRect()), o.classList.remove("closing"), o.classList.add("active"),
                o.style.display = "flex", o.style.opacity = "1", u.style.transition = "none", u.style.transform = "",
                u.style.opacity = "1", u.offsetHeight, m) {
                    var v = u.getBoundingClientRect(), y = m.left - v.left, h = m.top - v.top, w = m.width / v.width, g = m.height / v.height, b = Math.min(w, g);
                    u.style.transform = "translate(" + y + "px, " + h + "px) scale(" + b + ")", u.style.transformOrigin = "top left",
                    u.style.opacity = "0", o._ppInfoOrigin = {
                        dx: y,
                        dy: h,
                        scale: b,
                        btnWidth: m.width,
                        btnHeight: m.height
                    };
                }
                u.offsetHeight, o.style.transition = "opacity 0.25s ease-out", o.style.opacity = "0",
                o.offsetHeight, o.style.opacity = "1", m ? (u.style.transition = "transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease-out",
                u.style.transform = "translate(0, 0) scale(1)", u.style.opacity = "1") : (u.style.transition = "none",
                u.style.transform = "scale(0.9)", u.style.opacity = "0", u.offsetHeight, u.style.transition = "transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease-out",
                u.style.transform = "scale(1)", u.style.opacity = "1");
            }
        }
        function x(e, t) {
            return '<div class="pp-info-row"><span class="pp-info-label">' + e + '</span><span class="pp-info-value">' + t + "</span></div>";
        }
        function I(e, t) {
            // ★ 2026-09-26（审计 AI 前端 P2-6）：与上方 G() 保持同一套转义兜底。
            //   本文件里同一段"取默认值 + 转义"逻辑存在两份实现，此前只给 G() 补了
            //   window.escapeHtml 缺失时的兜底，I() 仍直接调用 window.escapeHtml ——
            //   一旦 core.js 加载顺序变化（预览模块被独立复用/延后加载），这里就会
            //   TypeError 或把用户可控字段（username/exif）原样拼进 innerHTML。
            var o = null == e || "" === e ? t || "--" : e;
            var escapeFn = typeof window.escapeHtml === 'function' ? window.escapeHtml : function(s) {
                return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
            };
            return escapeFn(String(o));
        }
    }
    function $() {
        try {
            var e = document.getElementById("ppDownloadOverlay");
            e && (e.style.display = "none");
            var t = document.getElementById("ppDownloadProgressBar");
            t && (t.style.width = "0%");
        } catch (e) {
            console.error("Error hiding download overlay:", e);
        }
    }
    function ee(e, t) {
        try {
            var o = document.getElementById("ppDownloadProgressBar");
            o && (o.style.width = Math.max(0, Math.min(100, e)) + "%");
            var n = document.getElementById("ppDownloadText");
            n && t && (n.textContent = t);
        } catch (e) {
            console.error("Error updating download progress:", e);
        }
    }
    function te() {
        try {
            var e = document.getElementById("ppDownloadConfirmModal");
            e && (e.classList.remove("show"), setTimeout(function() {
                try {
                    e && e.style && (e.style.display = "none");
                } catch (e) {
                    console.error("Error in hide timeout:", e);
                }
            }, 300));
        } catch (e) {
            console.error("Error hiding download confirm modal:", e);
        }
    }
    window.ppPrevPhoto = function() {
        W(-1);
    }, window.ppNextPhoto = function() {
        W(1);
    }, window.openPhotoPreview = function(b, L) {
        var requestedPhotos = Array.isArray(L) ? L : L && L.photos || window.pwCurrentSortedPhotos || window.photoWallData || [];
        if (!window.currentUser && requestedPhotos.some(function(photo) { return photo.__xtjSource !== 'post' && photo.__xtjSource !== 'profile'; })) {
            if (window.showToast) window.showToast('请登录后查看照片墙'); return;
        }
        cancelTrackAnimation();
        if (!e) { if (Array.isArray(L) ? n = L.slice() : n = window.pwCurrentSortedPhotos ? window.pwCurrentSortedPhotos.slice() : window.photoWallData ? window.photoWallData.slice() : [],
        n && 0 !== n.length) {
            b < 0 && (b = 0), b >= n.length && (b = n.length - 1);
            var _ = document.getElementById("photoPreviewOverlay");
            if (!_) {
                var H = document.createElement("div");
                H.className = "photo-preview-overlay", H.id = "photoPreviewOverlay", H.innerHTML = '<div class="pp-ambient-bg" id="ppAmbientBg"></div><div class="pp-dots" id="ppDots"></div><button class="photo-preview-close" onclick="closePhotoPreview()" aria-label="关闭预览">' + T("close") + '</button><button class="pp-nav-arrow pp-nav-prev" id="ppPrevBtn" onclick="window.ppPrevPhoto()" aria-label="上一张"><svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M12 4L6 10L12 16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><button class="pp-nav-arrow pp-nav-next" id="ppNextBtn" onclick="window.ppNextPhoto()" aria-label="下一张"><svg width="20" height="20" viewBox="0 0 20 20" fill="none"><path d="M8 4L14 10L8 16" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></button><div class="photo-preview-image-wrapper" id="ppImageWrapper"><div id="ppSlideTrack" class="pp-slide-track"><div class="pp-slide-slot pp-prev-slot"><img id="ppPrevImg" class="pp-slide-img" alt="prev"/></div><div class="pp-slide-slot pp-cur-slot"><img id="photoPreviewImage" class="pp-slide-img" alt="current"/></div><div class="pp-slide-slot pp-next-slot"><img id="ppNextImg" class="pp-slide-img" alt="next"/></div></div></div><button type="button" class="pp-original-btn" id="ppOriginalBtn" hidden aria-label="查看原图" onclick="window.ppLoadOriginal && window.ppLoadOriginal(event)">查看原图</button><button class="pp-zoom-btn pp-zoom-out" id="ppZoomOutBtn" title="缩小" onclick="window.zoomOut()"><span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M5 12h14"></path></svg></span></button><button class="pp-zoom-btn pp-zoom-in" id="ppZoomInBtn" title="放大" onclick="window.zoomIn()"><span class="ui-icon" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14"></path><path d="M5 12h14"></path></svg></span></button><div class="pp-preview-toolbar"><button class="pp-info-btn" id="ppInfoBtn" title="照片信息" onclick="showPhotoInfo()">' + T("info") + '</button><button class="pp-share-btn" id="ppShareBtn" title="分享" onclick="window.shareCurrentPhoto()">' + T("share") + '</button><button class="pp-rotate-btn" id="ppRotateBtn" title="旋转 90 度" onclick="window.ppRotatePhoto()">' + T("rotate") + '</button><button hidden id="ppDeleteBtn" class="pp-delete-btn" onclick="window.deletePhotoFromPreview()">' + T("delete") + '</button></div><div class="photo-preview-info"><span class="pp-user" id="photoPreviewUser"></span><span class="pp-time" id="photoPreviewTime"></span><span class="pp-views" id="photoPreviewViews"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2.8 12s3.2-5.5 9.2-5.5S21.2 12 21.2 12s-3.2 5.5-9.2 5.5S2.8 12 2.8 12Z"/><circle cx="12" cy="12" r="2.6"/></svg><span id="photoPreviewViewsCount">0</span></span></div><div class="pp-download-overlay" id="ppDownloadOverlay" style="display:none;"><div class="pp-download-content"><div class="pp-download-spinner"></div><div class="pp-download-text" id="ppDownloadText">正在下载...</div><div class="pp-download-progress"><div class="pp-download-progress-bar" id="ppDownloadProgressBar"></div></div><button class="pp-download-cancel-btn" id="ppDownloadCancelBtn" type="button" onclick="window.ppCancelDownload()">取消</button></div></div>',
                document.body.appendChild(H), _ = H;
            }
            _ && function(e) {
                [["ppZoomOutBtn", "缩小"], ["ppZoomInBtn", "放大"], ["ppInfoBtn", "照片信息"], ["ppShareBtn", "分享"], ["ppRotateBtn", "旋转 90 度"], ["ppDeleteBtn", "删除"]].forEach(function(t) {
                    var o = e.querySelector("#" + t[0]);
                    o && o.setAttribute("aria-label", t[1]);
                });
                var t = e.querySelector("#ppInfoModal");
                t && (t.setAttribute("role", "dialog"), t.setAttribute("aria-modal", "true"), t.setAttribute("aria-labelledby", "ppInfoModalTitle"));
                var o = e.querySelector(".pp-info-modal-title");
                o && !o.id && (o.id = "ppInfoModalTitle");
                var n = e.querySelector(".pp-info-modal-close");
                n && n.setAttribute("aria-label", "关闭照片信息");
            }(_);
            // ★ 修复：取消上一次关闭动画遗留的清槽定时器，防止其清掉本次新打开的图片
            _._ppCloseWipeTimer && (clearTimeout(_._ppCloseWipeTimer), _._ppCloseWipeTimer = null);
            d || (!function(d) {
                var b, L;
                d.querySelector(".photo-preview-image-wrapper");
                // P4: renamed from T to _ppCleanupFn to avoid shadowing the
                // outer-scope icon generator T(e) defined at line 12.
                function _ppCleanupFn() {
                    P && (clearTimeout(P), P = null), I && (clearTimeout(I), I = null), h && (cancelAnimationFrame(h),
                    h = null), m.clear(), v = null, y = null, B.isActive = !1;
                    // S2(2026-11-06): 关闭时照旧解绑，但下面的绑定块只在首次打开执行一次；
                    // 每次打开都会调 _ppBindViewportListeners() 补挂，否则重开预览后
                    // resize/orientationchange 永久缺失 → 旋屏后 M() 不再重算、轨道错位。
                    if (d._ppResizeHandler) { window.removeEventListener("resize", d._ppResizeHandler); d._ppResizeHandler = null; }
                    if (d._ppOrientationHandler) { window.removeEventListener("orientationchange", d._ppOrientationHandler); d._ppOrientationHandler = null; }
                }
                d._cleanupPreview = _ppCleanupFn, d.addEventListener("pointerdown", function(e) {
                    if (window.__xtjPhotoPreviewHotfixInstalled) return;
                    var n = e.target, i = n.closest(".pp-story, .pp-comments-panel, .photo-preview-close, .pp-nav-arrow, .pp-zoom-btn, .pp-info-btn, .pp-share-btn, .pp-rotate-btn, .pp-delete-btn, .pp-original-btn, .pp-error-retry"), a = n.closest(".pp-info-modal-content, .pp-download-confirm-content"), r = n.closest(".pp-info-modal, .pp-download-confirm-overlay"), l = E;
                    if (I && (clearTimeout(I), I = null), P && (clearTimeout(P), P = null), i || l) e.stopPropagation(); else if (a || r) e.stopPropagation(); else {
                        Date.now(), b = e.clientX, L = e.clientY, x = 0;
                        var d = e.pointerId, p = {
                            x: e.clientX,
                            y: e.clientY
                        };
                        if (m.set(d, p), 1 === m.size && (P = setTimeout(function() {
                            !function() {
                                try {
                                    if (E) return;
                                    if (!t || !t.imageUrl) return void window.showToast("没有可下载的照片");
                                    !function() {
                                        try {
                                            var e = document.getElementById("photoPreviewOverlay");
                                            if (!e) return;
                                            var t = document.getElementById("ppDownloadConfirmModal");
                                            if (t) return t.style.display = "flex", t.offsetHeight, void t.classList.add("show");
                                            var o = document.createElement("div");
                                            o.id = "ppDownloadConfirmModal", o.className = "pp-download-confirm-overlay", o.innerHTML = '<div class="pp-download-confirm-content"><div class="pp-download-confirm-title">是否要下载该图片？</div><div class="pp-download-confirm-buttons"><button class="pp-download-confirm-btn pp-cancel-btn" onclick="window.ppCancelDownload()">取消</button><button class="pp-download-confirm-btn pp-confirm-btn" onclick="window.ppConfirmDownload()">确认</button></div></div>',
                                            e.appendChild(o), o.offsetHeight, o.classList.add("show");
                                        } catch (e) {
                                            console.error("Error showing download confirm modal:", e);
                                        }
                                    }();
                                } catch (e) {
                                    console.error("Error in download current photo:", e), window.showToast("操作失败，请重试");
                                }
                            }();
                        }, 500)), 2 === m.size) {
                            var u = Array.from(m.values()), f = u[1].x - u[0].x, h = u[1].y - u[0].y, T = Math.sqrt(f * f + h * h), M = window.innerWidth / 2, k = window.innerHeight / 2, z = (u[0].x + u[1].x) / 2, C = (u[0].y + u[1].y) / 2, _ = o.scale || 1;
                            v = {
                                dist: T,
                                scale: _,
                                ax: (z - M) / _ - o.tx,
                                ay: (C - k) / _ - o.ty
                            }, w = T, g = T, y = {
                                x: z,
                                y: C,
                                zx: o.tx,
                                zy: o.ty,
                                pointers: 2
                            };
                        } else c && (c = !1, s.style.transition = "none"), o.scale > 1.01 ? y = {
                            x: e.clientX,
                            y: e.clientY,
                            zx: o.tx,
                            zy: o.ty,
                            pointers: 1
                        } : (B.isActive = !0, B.dy = 0, B.scale = 1, B.opacity = 1);
                    }
                }), d.addEventListener("pointermove", function(e) {
                    if (window.__xtjPhotoPreviewHotfixInstalled) return;
                    if (0 !== m.size) {
                        var t = e.clientX - b, p = e.clientY - L;
                        (x = Math.abs(t) + Math.abs(p)) > 15 && P && (clearTimeout(P), P = null);
                        var u = e.pointerId;
                        if (m.set(u, {
                            x: e.clientX,
                            y: e.clientY
                        }), 2 === m.size) {
                            var f = Array.from(m.values()), I = f[1].x - f[0].x, E = f[1].y - f[0].y, T = Math.sqrt(I * I + E * E);
                            w = Math.min(w, T), g = Math.max(g, T);
                            var M = window.innerWidth / 2, k = window.innerHeight / 2, z = (f[0].x + f[1].x) / 2, C = (f[0].y + f[1].y) / 2;
                            0;
                            var _ = T / v.dist, H = Math.max(1, Math.min(8, v.scale * _));
                            if (o.scale = H, o.tx = z - M - v.ax * H, o.ty = C - k - v.ay * H, O = document.getElementById("photoPreviewImage")) {
                                var S = "translate3d(" + o.tx + "px," + o.ty + "px,0) scale(" + o.scale + ")";
                                O.style.transform = S, O.classList.add("zoomed");
                            }
                        } else if (1 === m.size && y && 1 === y.pointers) {
                            var U = e.clientX - y.x, D = e.clientY - y.y;
                            if (o.tx = y.zx + U, o.ty = y.zy + D, O = document.getElementById("photoPreviewImage")) {
                                S = "translate3d(" + o.tx + "px," + o.ty + "px,0) scale(" + o.scale + ")";
                                O.style.transform = S;
                            }
                        } else if (o.scale <= 1.01 && B.isActive && p > 0) {
                            B.dy = p;
                            var O, R = Math.max(.7, 1 - p / (2 * r));
                            B.scale = R, B.opacity = Math.max(0, 1 - p / r), (O = document.getElementById("photoPreviewImage")) && (d.style.opacity = B.opacity,
                            O.style.transform = "translate(0, " + p + "px) scale(" + B.scale + ")");
                        } else {
                            if (c) return;
                            if (l = t, !(o.scale > 1.01)) {
                                var A = -a + l, N = 1;
                                0 === i && t > 0 && (N = 1 + t / a * 2), i === n.length - 1 && t < 0 && (N = 1 - t / a * 2),
                                A = t / N - a, h && cancelAnimationFrame(h), h = requestAnimationFrame(function() {
                                    s.style.transform = "translateX(" + A + "px)", h = null;
                                });
                            }
                        }
                    }
                }), d.addEventListener("pointerup", function(e) {
                    if (window.__xtjPhotoPreviewHotfixInstalled) return;
                    P && (clearTimeout(P), P = null);
                    var t = e.target, r = t.closest(".photo-preview-close, .pp-nav-arrow, .pp-zoom-btn, .pp-info-btn, .pp-share-btn, .pp-rotate-btn, .pp-delete-btn, .pp-original-btn, .pp-story, .pp-comments-panel"), s = t.closest(".pp-info-modal-content, .pp-download-confirm-content"), h = t.closest(".pp-info-modal, .pp-download-confirm-overlay");
                    if (r || E) return e.stopPropagation(), m.clear(), y = null, d.style.opacity = "", d.style.transition = "", void (B.isActive = !1);
                    if (s) return e.stopPropagation(), m.clear(), y = null, d.style.opacity = "", d.style.transition = "", void (B.isActive = !1);
                    if (h) {
                        e.stopPropagation(), m.clear(), y = null, B.isActive = !1, d.style.opacity = "", d.style.transition = "";
                        var b = document.getElementById("ppInfoModal");
                        b && "none" !== b.style.display && window.closePhotoInfo();
                        var L = document.getElementById("ppDownloadConfirmModal");
                        L && "none" !== L.style.display && te();
                    } else {
                        var T = e.pointerId;
                        if (m.delete(T), 0 === m.size) {
                            var M = Date.now(), C = x > 15;
                            if (B.isActive && o.scale <= 1.01 && B.dy > 0) {
                                var _ = 150;
                                if (B.dy > _) return B.isActive = !1, void V();
                                var H = document.getElementById("photoPreviewImage");
                                H && (d.style.transition = "opacity 0.3s cubic-bezier(0.25, 1, 0.4, 1)", H.style.transition = "transform 0.3s cubic-bezier(0.25, 1, 0.4, 1)",
                                d.style.opacity = 1, H.style.transform = ""), B.isActive = !1;
                            }
                            if (v) {
                                if (g - w < 10) o = {
                                    scale: 1,
                                    tx: 0,
                                    ty: 0
                                }, document.querySelectorAll(".pp-slide-img").forEach(function(e) {
                                    e.style.transform = "";
                                });
                                v = null;
                            }
                            var S = o.scale > 1.01;
                            if (!S && !c) {
                                var U = l, D = Math.abs(U) > a / 4;
                                if (D) {
                                    var O = U > 0 ? -1 : 1;
                                    -1 === O && i > 0 ? (f = !0, k(i - 1), z(i - 1), R(0, function() {
                                        N(i - 1);
                                    })) : 1 === O && i < n.length - 1 ? (f = !0, k(i + 1), z(i + 1), R(-2 * a, function() {
                                        N(i + 1);
                                    })) : A(0);
                                }
                                l = 0, D || (C = !1);
                            }
                            if (!C) if (S) M - p < 300 && !u && (I && (clearTimeout(I), I = null), X(e.clientX, e.clientY),
                            u = !0, setTimeout(function() {
                                u = !1;
                            }, 300)), p = M; else if (M - p < 300 && !u && o.scale <= 1.01 && (I && (clearTimeout(I),
                            I = null), X(e.clientX, e.clientY), u = !0, setTimeout(function() {
                                u = !1;
                            }, 300)), p = M, !u && o.scale <= 1.01 && !f) {
                                var W = document.getElementById("ppInfoModal");
                                if (W && "none" !== W.style.display && W.classList.contains("active")) return window.closePhotoInfo(),
                                void (y = null);
                                I && clearTimeout(I), I = null;
                            }
                            y = null;
                        }
                    }
                }), d.addEventListener("pointercancel", function(e) {
                    if (window.__xtjPhotoPreviewHotfixInstalled) return;
                    // 仅删除被 cancel 的指针，保留其他手指的状态，避免双指缩放卡死
                    if (P && (clearTimeout(P), P = null), m.delete(e.pointerId), v = null, y = null, B.isActive) {
                        var t = document.getElementById("photoPreviewImage");
                        t && (d.style.transition = "opacity 0.3s cubic-bezier(0.25, 1, 0.4, 1)", t.style.transition = "transform 0.3s cubic-bezier(0.25, 1, 0.4, 1)",
                        d.style.opacity = "", t.style.transform = ""), B.isActive = !1;
                    }
                    o.scale <= 1.01 && A(0);
                });
                // S2: 绑定抽成可重入方法。关闭会解绑，所以每次打开都要重新确保监听在位。
                d._ppBindViewportListeners = function() {
                    if (!d._ppResizeHandler) {
                        d._ppResizeHandler = function() { e && (M(), O(i), q()); };
                        window.addEventListener("resize", d._ppResizeHandler);
                    }
                    if (!d._ppOrientationHandler) {
                        d._ppOrientationHandler = function() {
                            if (!e) return;
                            // 释放动画锁，防止旋转时 transitionend 丢失导致 c 卡死
                            c = !1;
                            if (s) {
                                s.classList.remove("snapping");
                                s.style.transition = "";
                            }
                            // 重新计算视口尺寸并重置滑动轨道位置
                            M();
                            O(i);
                            q();
                        };
                        window.addEventListener("orientationchange", d._ppOrientationHandler);
                    }
                };
                d._ppBindViewportListeners();
            }(_), d = !0), _._ppBindViewportListeners && _._ppBindViewportListeners(), q(), e = !0, t = n[b] || null, window.photoPreviewCurrent = t, i = b;
            if (t && window.syncPhotoViewCount) window.syncPhotoViewCount(t);
            var S = n[b];
            // 缩略图路径下方已有独立原图预加载器；不要再由缓存预热器并发下载同一原图。
            S && S.imageUrl && !(S.thumbUrl || S.thumb) && U(S.imageUrl), M(), s && (s.style.transition = "none", s.style.transform = "translateX(" + -a + "px)");
            var D = null, W = null, Y = document.getElementById("photoGrid");
            if (Y && S && null != S.id) {
                // ★ 审计修复：旧转义只处理双引号不处理反斜杠，id 含 "\" 时选择器
                //   断裂抛 SyntaxError 导致预览打不开。统一用 CSS.escape
                //   （data.js 已有同款先例），带降级兜底。
                var _pidRaw = String(S.id);
                var _pidSel = (window.CSS && typeof CSS.escape === "function") ? CSS.escape(_pidRaw) : _pidRaw.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
                var Z = Y.querySelector('.photo-wall-item[data-photo-id="' + _pidSel + '"]'), K = Z ? Z.querySelector("img") : null;
                if (K && K.complete) {
                    var G = K.getBoundingClientRect();
                    G && G.width > 0 && G.height > 0 && (D = G, W = K);
                }
            }
            _._openOrigin = D, _._openOriginImg = W,
            _.classList.add("active"), document.body.classList.add("photo-previewing"), _.style.transition = "", _.style.opacity = window.__xtjPhotoPreviewHotfixInstalled ? "" : "1",
            M(), s && (s.style.transition = "none", s.style.transform = "translateX(" + -a + "px)");
            j(b), F(b);
            var J = document.getElementById("photoPreviewImage"), Q = !1, $ = null, ee = (_._openLoadGen || 0) + 1;
            function cleanupOpenListeners(cancelFullPreload) {
                $ && (clearTimeout($), $ = null), J && (J.removeEventListener("load", handleOpenLoad), J.removeEventListener("error", handleOpenError)), _ && _._cleanupOpenListeners === cleanupOpenListeners && (_._cleanupOpenListeners = null);
                if (cancelFullPreload && J && J._ppFullPreloadCleanup) {
                    J._ppFullPreloadCleanup(!0);
                    J._ppFullPreloadCleanup = null;
                }
            }
            var fullRequestStarted = !1;
            function handleOpenLoad() {
                if (hasThumb && !fullRequestStarted) return;
                _._openLoadGen === ee && (cleanupOpenListeners(!0), J.offsetHeight, J.style.opacity = "1", setTimeout(function() { J.style.backgroundImage = ""; }, 160), re());
            }
            function handleOpenError() {
                if (hasThumb && !fullRequestStarted) return;
                _._openLoadGen === ee && (cleanupOpenListeners(!0), J.style.opacity = "1", re());
            }
            _._openLoadGen = ee, _._cleanupOpenListeners && _._cleanupOpenListeners(!0), _._cleanupOpenListeners = cleanupOpenListeners;
            if (J && S && S.imageUrl) {
                clearPreviewImageLoad(J, !0);
                J.style.backgroundImage = "";
                // 清槽会递增图片加载代次；用当前代次绑定本次打开的主图加载。
                ee = (_._openLoadGen || 0) + 1;
                _._openLoadGen = ee;
                var oe = C[S.imageUrl];
                // 性能优化：原图未解码完成前，先用已缓存的缩略图秒开（墙格卡片通常已加载同一缩略图），
                // 同时在后台解码原图，就绪后无缝替换，避免每次打开都长时间等待原图下载而黑屏。
                var thumbSrc = S.thumbUrl || S.thumb || '';
                var hasThumb = !!(thumbSrc && thumbSrc !== S.imageUrl && !loadedOriginals[S.imageUrl]);
                J.style.transition = "none", J.style.opacity = "0";
                if (oe && oe.complete && oe.naturalWidth > 0) {
                    J._ppUrl = S.imageUrl;
                    J.src = originalDisplayUrl(S.imageUrl);
                    // 2026-12-06 照片墙 P0-6：共享元素飞入统一到热修复的 WAAPI 单一管线。
                    // 原来这里对 img 叠第二套 transform 过渡，和 wrap 上的 WAAPI 同帧开打：
                    // img 的 transform 会和 wrap 的 transform 复合，起点被搞成两倍缩放（像被压扁的纸条）。
                    // 热修复已装 → 只让 WAAPI 飞；未装（老路径）→ 保持原行为。
                    if (window.__xtjPhotoPreviewHotfixInstalled) {
                        J.style.transition = "none";
                        J.style.transform = "";
                        J.style.transformOrigin = "";
                        J.style.borderRadius = "";
                        J.style.opacity = "1";
                        $ = setTimeout(re, 150);
                    } else {
                        if (J.offsetHeight, D) {
                            var ne = J.getBoundingClientRect();
                            if (ne && ne.width > 0) {
                                var ie = D.left - ne.left, ae = D.top - ne.top, se = D.width / ne.width, te = D.height / ne.height, le = Math.min(se, te);
                                J.style.transform = "translate(" + ie + "px, " + ae + "px) scale(" + le + ")", J.style.transformOrigin = "top left",
                                J.style.borderRadius = 14 / le + "px", J.style.opacity = "1";
                            }
                        }
                        J.offsetHeight, D && J.getBoundingClientRect().width > 0 ? (_.style.transition = "opacity 0.15s cubic-bezier(0.16, 1, 0.3, 1)",
                        J.style.transition = "transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), border-radius 0.2s cubic-bezier(0.16, 1, 0.3, 1)",
                        J.style.transform = "translate(0, 0) scale(1)", J.style.borderRadius = "0px", $ = setTimeout(re, 220)) : (J.style.opacity = "1",
                        $ = setTimeout(re, 150));
                    }
                    // ★ 第二轮修复（预-1）：打开动画的收尾只靠 220ms 的 re() 定时器；时序一错
                    //   （定时器被清、切图打断）图片会冻在起始态（小图+大圆角椭圆）。
                    //   600ms 后再强制清一次 inline 起始态——此时动画早该结束，清掉只会
                    //   回到正确终态，不会打断正常动画；已切图/已关闭时守卫直接返回。
                    setTimeout(function() {
                        if (!J || !J.isConnected || J._ppUrl !== S.imageUrl) return;
                        if (J.style.transform || J.style.borderRadius) { J.style.transition = ""; J.style.transform = ""; J.style.transformOrigin = ""; J.style.borderRadius = ""; }
                        if (_ && _.classList.contains("active") && !_.classList.contains("pp-transition-closing") && window.__xtjPhotoPreviewHotfixInstalled) { _.style.transition = ""; _.style.opacity = ""; }
                    }, 600);
                } else if (hasThumb) {
                    // 2026-12-01 按需原图（省流量）：打开预览先秒出预览图，并显示 50% 透明度的「查看原图」按钮；
                    // 不自动下载大体积原图，用户点击「查看原图」后才开始拉取原图并展示樱花进度条。
                    var openFullUrl = S.imageUrl;
                    var openLoadSettled = !1;
                    var openThumbRetries = 0, openThumbRetryTimer = null;
                    J._ppUrl = openFullUrl;
                    J._ppProgressiveUrl = openFullUrl;
                    J._ppShowingPreview = !0;
                    J._ppLoadingOriginal = !1;
                    function finishOpenLoad() {
                        if (openLoadSettled || _._openLoadGen !== ee || t !== S) return;
                        openLoadSettled = !0;
                        if ($) { clearTimeout($); $ = null; }
                        re();
                        syncOriginalBtn();
                    }
                    function clearOpenThumbListeners() {
                        if (openThumbRetryTimer) { clearTimeout(openThumbRetryTimer); openThumbRetryTimer = null; }
                        J.removeEventListener("load", onOpenThumbLoad);
                        J.removeEventListener("error", onOpenThumbError);
                    }
                    function onOpenThumbLoad() {
                        if (_._openLoadGen !== ee || t !== S) return;
                        clearOpenThumbListeners();
                        J.style.opacity = "1";
                        finishOpenLoad();
                    }
                    function fallbackOpenThumbToOriginal() {
                        if (_._openLoadGen !== ee || t !== S || !J || !J.isConnected) return;
                        clearOpenThumbListeners();
                        J._ppShowingPreview = !1;
                        J._ppLoadingOriginal = !1;
                        J._ppLoadOriginal = null;
                        syncOriginalBtn();
                        fullRequestStarted = !0;
                        J.addEventListener("load", handleOpenLoad);
                        J.addEventListener("error", handleOpenError);
                        J.src = window.xtjRetryOriginalImageUrl ? window.xtjRetryOriginalImageUrl(openFullUrl) : originalDisplayUrl(openFullUrl);
                    }
                    function onOpenThumbError() {
                        if (_._openLoadGen !== ee || t !== S) return;
                        if (openThumbRetries < 2) {
                            openThumbRetries++;
                            var delay = 450 * openThumbRetries;
                            openThumbRetryTimer = setTimeout(function() {
                                if (_._openLoadGen !== ee || t !== S) return;
                                var retryUrl = window.xtjRetryOriginalImageUrl ? window.xtjRetryOriginalImageUrl(thumbSrc) : thumbSrc;
                                var kick = function() {
                                    if (_._openLoadGen !== ee || t !== S) return;
                                    J.removeAttribute("src");
                                    J.src = retryUrl;
                                };
                                if (openThumbRetries === 1 && typeof window.xtjEnsureMediaSession === "function") {
                                    window.xtjEnsureMediaSession(thumbSrc, { force: !0 }).then(kick, kick);
                                } else {
                                    kick();
                                }
                            }, delay);
                        } else {
                            fallbackOpenThumbToOriginal();
                        }
                    }

                    var preImg = null, preDone = !1, preBar = null, preWatch = null;
                    function cleanupFullPreload(cancelRequest) {
                        clearOpenThumbListeners();
                        var wasPending = !preDone;
                        preDone = !0;
                        if (preWatch) { preWatch.release(); preWatch = null; }
                        if (preBar) { preBar.cancel(); preBar = null; }
                        if (preImg) {
                            preImg.onload = null;
                            preImg.onerror = null;
                            if (cancelRequest && wasPending) { try { preImg.src = ''; } catch (e) {} }
                            preImg = null;
                        }
                        if (J && J._ppFullPreloadCleanup === cleanupFullPreload) J._ppFullPreloadCleanup = null;
                    }
                    function swapToFull() {
                        if (preDone) return;
                        var doneBar = preBar; preBar = null;
                        var loadedPreImg = preImg;
                        cleanupFullPreload(!1);
                        doneBar && doneBar.finish();
                        loadedPreImg && cachePreviewImage(openFullUrl, loadedPreImg);
                        if (!(_._openLoadGen === ee && t === S && J && J.isConnected)) return;
                        markOriginalLoaded(openFullUrl);
                        J._ppShowingPreview = !1;
                        J._ppLoadingOriginal = !1;
                        J._ppLoadOriginal = null;
                        syncOriginalBtn();
                        fullRequestStarted = !0;
                        J._ppUrl = openFullUrl;
                        J.addEventListener("load", handleOpenLoad);
                        J.addEventListener("error", handleOpenError);
                        J.style.transition = "none";
                        if (thumbSrc) { J.style.backgroundImage = "url(" + JSON.stringify(thumbSrc) + ")"; J.style.backgroundSize = "100% 100%"; J.style.backgroundRepeat = "no-repeat"; }
                        J.src = originalDisplayUrl(openFullUrl);
                        J.style.opacity = "1";
                        if (J.complete && J.naturalWidth > 0) handleOpenLoad();
                    }
                    function failOpenOriginalKeepPreview() {
                        if (preDone) return;
                        if (preWatch) { preWatch.release(); preWatch = null; }
                        if (preBar) { preBar.cancel(); preBar = null; }
                        if (preImg) { preImg.onload = null; preImg.onerror = null; preImg = null; }
                        if (!(_._openLoadGen === ee && t === S && J && J.isConnected)) return;
                        J._ppLoadingOriginal = !1;
                        J._ppShowingPreview = !0;
                        syncOriginalBtn();
                        window.showToast && window.showToast("原图加载失败，请重试");
                    }
                    function startFullLoad() {
                        if (preDone || J._ppLoadingOriginal || _._openLoadGen !== ee || t !== S) return;
                        J._ppLoadingOriginal = !0;
                        syncOriginalBtn();
                        preImg = new Image();
                        try { preImg.fetchPriority = "high"; } catch (e) {}
                        preImg.decoding = "async";
                        preImg.onload = function() {
                            var decoded = typeof preImg.decode === "function" ? preImg.decode() : Promise.resolve();
                            decoded.then(swapToFull, swapToFull);
                        };
                        preImg.onerror = failOpenOriginalKeepPreview;
                        var loadFull = function() {
                            if (preDone || !preImg || _._openLoadGen !== ee || t !== S) return;
                            preImg.src = originalDisplayUrl(openFullUrl);
                            if (preImg.complete && preImg.naturalWidth > 0) swapToFull();
                        };
                        var warmUrl = originalDisplayUrl(openFullUrl);
                        preBar = ppBar.start(openFullUrl, { immediate: !0, totalBytes: knownOriginalSize(openFullUrl) });
                        preWatch = watchOriginal(warmUrl, preBar.set, openFullUrl);
                        preWatch.promise.then(loadFull);
                    }
                    J._ppFullPreloadCleanup = cleanupFullPreload;
                    J._ppLoadOriginal = startFullLoad;
                    J.addEventListener("load", onOpenThumbLoad);
                    J.addEventListener("error", onOpenThumbError);
                    J.src = thumbSrc, J.style.opacity = "1";
                    // ★ 04 M-02：缩略图分支也加 600ms 强制清除兜底（与缓存原图分支同款）：
                    //   起始态清除此前只靠 re() 定时器，时序一错会冻在“小图+大圆角椭圆”。
                    setTimeout(function() {
                        if (!J || !J.isConnected || J._ppUrl !== S.imageUrl) return;
                        if (J.style.transform || J.style.borderRadius) { J.style.transition = ""; J.style.transform = ""; J.style.transformOrigin = ""; J.style.borderRadius = ""; }
                        if (_ && _.classList.contains("active") && !_.classList.contains("pp-transition-closing") && window.__xtjPhotoPreviewHotfixInstalled) { _.style.transition = ""; _.style.opacity = ""; }
                    }, 600);
                    syncOriginalBtn();
                    if (J.complete && J.naturalWidth > 0) onOpenThumbLoad();
                    else $ = setTimeout(finishOpenLoad, 1200);
                } else {
                    var plainUrl = S.imageUrl, plainShown = !1;
                    var plainStart = function() {
                        if (plainShown || _._openLoadGen !== ee) return;
                        plainShown = !0;
                        J._ppUrl = plainUrl;
                        J.addEventListener("load", handleOpenLoad), J.addEventListener("error", handleOpenError);
                        J.src = originalDisplayUrl(plainUrl);
                        if (J.complete) {
                            J.naturalWidth > 0 ? (cachePreviewImage(plainUrl, J), handleOpenLoad()) : handleOpenError();
                        }
                    };
                    $ = setTimeout(function() {
                        _._openLoadGen === ee && (cleanupOpenListeners(!0), re());
                    }, 8e3);
                    // 没有预览图：先读原图并显示进度条（读完交给 <img> 显示）；读不了就直接让 <img> 去加载。
                    if (!loadedOriginals[plainUrl] && !/^(blob|data):/i.test(originalDisplayUrl(plainUrl))) {
                        var plainBar = ppBar.start(plainUrl, { totalBytes: knownOriginalSize(plainUrl) }), plainWatch = watchOriginal(originalDisplayUrl(plainUrl), plainBar.set, plainUrl), plainBarDone = !1;
                        var finishPlainBar = function(ok) {
                            if (plainBarDone) return;
                            plainBarDone = !0;
                            J.removeEventListener("load", onPlainLoad);
                            J.removeEventListener("error", onPlainError);
                            ok ? plainBar.finish() : plainBar.cancel();
                        };
                        var onPlainLoad = function() { cachePreviewImage(plainUrl, J); finishPlainBar(!0); };
                        var onPlainError = function() { finishPlainBar(!1); };
                        J._ppFullPreloadCleanup = function() { plainShown = !0; plainWatch.release(); finishPlainBar(!1); };
                        plainWatch.promise.then(function() {
                            if (plainShown || _._openLoadGen !== ee) return;
                            plainWatch.release();
                            J.addEventListener("load", onPlainLoad);
                            J.addEventListener("error", onPlainError);
                            plainStart();
                            if (J.complete && J.naturalWidth > 0) finishPlainBar(!0);
                        });
                    } else plainStart();
                }
            } else re();
        } } else if (e) {
            var activeOverlay=document.getElementById('photoPreviewOverlay');
            if(activeOverlay){if(activeOverlay._cleanupOpenListeners)activeOverlay._cleanupOpenListeners(true);activeOverlay._openLoadGen=(activeOverlay._openLoadGen||0)+1;}
            // Explicit outer braces keep this branch reachable during quick reopen.
            // ★ 已打开时切换到目标 index（不再静默 no-op）
            if (Array.isArray(L)) n = L.slice();
            else if (window.pwCurrentSortedPhotos && window.pwCurrentSortedPhotos.length) n = window.pwCurrentSortedPhotos.slice();
            else if (window.photoWallData && window.photoWallData.length) n = window.photoWallData.slice();
            if (n && n.length) {
                b < 0 && (b = 0), b >= n.length && (b = n.length - 1);
                i = b, t = n[b] || null, window.photoPreviewCurrent = t;
                var S = n[b];
                S && S.imageUrl && !(S.thumbUrl || S.thumb) && U(S.imageUrl);
                N(b);
            }
        }
        function re() {
            // G15 还原：re() 中的 Q 是 openPhotoPreview 作用域内（约 630 行）
            // `var Q = !1` 声明的局部变量，遮蔽了外层 hoisted 的 function Q，
            // 每次打开预览都会重新初始化为 false，因此 `Q || (...)` 每次打开
            // 恰好执行一次收尾（O(b)/j(b)/F(b)：同步元信息/前后图/分页圆点）。
            // 此前"G15 修复"误改用全局 window.__ppReExecuted 且从不重置，
            // 导致第二次起 O(b)/j(b)/F(b) 不再执行（分页圆点等缺失），已还原。
            Q || (Q = !0, _ && _._cleanupOpenListeners && _._cleanupOpenListeners(), J && (J.style.transition = "", J.style.transform = "", J.style.transformOrigin = "",
            J.style.borderRadius = ""), _.style.transition = "", (J && J._ppUrl !== S.imageUrl ? O(b) : z(b)), j(b), F(b), syncOriginalBtn(), W && (W.style.transition = "",
            W.style.opacity = ""));
        }
    }, window.closePhotoPreview = V, window.retryPhotoPreviewImage = function() {
        var image = document.getElementById("photoPreviewImage");
        if (!e || !t || !t.imageUrl || !image) return false;
        clearPreviewImageLoad(image, !0);
        D(image, t.imageUrl, !0); return true;
    }, Q = function() {
        var e = t;
        if (e) {
            var o = document.getElementById("ppInfoModal");
            if (o && ("flex" === o.style.display || o.classList.contains("active") || o.classList.contains("closing"))) window.closePhotoInfo(); else {
                if (!o) {
                    var n = document.createElement("div");
                    n.className = "pp-info-modal", n.id = "ppInfoModal", n.innerHTML = '<div class="pp-info-modal-content"><div class="pp-info-modal-header"><span class="pp-info-modal-title">照片详情</span><button class="pp-info-modal-close" onclick="window.closePhotoInfo()">&times;</button></div><div class="pp-info-modal-body" id="ppInfoModalBody"></div></div>',
                    document.body.appendChild(n), o = n;
                }
                var finalInfoTitle = o.querySelector(".pp-info-modal-title"), finalInfoClose = o.querySelector(".pp-info-modal-close");
                finalInfoTitle && !finalInfoTitle.id && (finalInfoTitle.id = "ppInfoModalTitle"), o.setAttribute("role", "dialog"),
                o.setAttribute("aria-modal", "true"), o.setAttribute("aria-labelledby", "ppInfoModalTitle"),
                finalInfoClose && finalInfoClose.setAttribute("aria-label", "关闭照片信息"), o._focusTrapInstalled || (o._focusTrapInstalled = !0,
                o.addEventListener("keydown", function(e) {
                    if ("Escape" === e.key) return e.preventDefault(), void window.closePhotoInfo();
                    if ("Tab" !== e.key) return;
                    var t = Array.from(o.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])')).filter(function(e) {
                        return null !== e.offsetParent;
                    });
                    if (!t.length) return e.preventDefault();
                    var n = t[0], i = t[t.length - 1];
                    e.shiftKey && document.activeElement === n ? (e.preventDefault(), i.focus()) : !e.shiftKey && document.activeElement === i && (e.preventDefault(), n.focus());
                }));
                o._bgListener || (o._bgListener = !0, o.addEventListener("click", function(e) {
                    e.target === o && window.closePhotoInfo();
                }));
                var i = document.getElementById("ppInfoModalBody");
                i && (i.innerHTML = J(e)), o._closeTimeout && (clearTimeout(o._closeTimeout), o._closeTimeout = null);
                var a = o.querySelector(".pp-info-modal-content"), r = document.getElementById("ppInfoBtn"), s = r ? r.getBoundingClientRect() : null;
                if (o.classList.remove("closing"), o.classList.add("active"), o.style.display = "flex",
                o.style.opacity = "1", a.style.transition = "none", a.style.transform = "", a.style.opacity = "1",
                o._restoreFocus = document.activeElement, setTimeout(function() {
                    var e = o.querySelector(".pp-info-modal-close");
                    e && e.focus();
                }, 0),
                a.offsetHeight, s) {
                    var l = a.getBoundingClientRect(), c = s.left - l.left, d = s.top - l.top, p = s.width / l.width, u = s.height / l.height, f = Math.min(p, u);
                    a.style.transform = "translate(" + c + "px, " + d + "px) scale(" + f + ")", a.style.transformOrigin = "top left",
                    a.style.opacity = "0", o._ppInfoOrigin = {
                        dx: c,
                        dy: d,
                        scale: f,
                        btnWidth: s.width,
                        btnHeight: s.height
                    };
                }
                a.offsetHeight, o.style.transition = "opacity 0.25s ease-out", o.style.opacity = "0",
                o.offsetHeight, o.style.opacity = "1", s ? (a.style.transition = "transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease-out",
                a.style.transform = "translate(0, 0) scale(1)", a.style.opacity = "1") : (a.style.transition = "none",
                a.style.transform = "scale(0.9)", a.style.opacity = "0", a.offsetHeight, a.style.transition = "transform 0.35s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.25s ease-out",
                a.style.transform = "scale(1)", a.style.opacity = "1"), !e.fileSize && e.imageUrl && async function(e) {
                    if (!e || e.fileSize || !e.imageUrl) return e ? e.fileSize : null;
                    if (L[e.imageUrl]) return e.fileSize = L[e.imageUrl], e.fileSize;
                    try {
                        var t = await fetch(e.imageUrl, { method: 'HEAD', credentials: 'include', cache: 'no-store' });
                        if (!t || !t.ok) return null;
                        var size = Number(t.headers.get('Content-Length'));
                        return size > 0 ? (L[e.imageUrl] = size, e.fileSize = size, size) : null;
                    } catch (e) {
                        return null;
                    }
                }(e).then(function(o) {
                    if (o && t === e) {
                        var n = document.getElementById("ppInfoModal"), i = document.getElementById("ppInfoModalBody");
                        n && i && n.classList.contains("active") && (i.innerHTML = J(e));
                    }
                });
            }
        }
    }, window.showPhotoInfo = Q, window.closePhotoInfo = function() {
        var e = document.getElementById("ppInfoModal");
        if (e && !e.classList.contains("closing")) {
            var t = e.querySelector(".pp-info-modal-content");
            e.classList.remove("active"), e.classList.add("closing");
            var o = e._ppInfoOrigin;
            if (o && t) {
                var n = t.getBoundingClientRect(), i = document.getElementById("ppInfoBtn"), a = i ? i.getBoundingClientRect() : null, r = 0, s = 0, l = .3;
                a ? (r = a.left - n.left, s = a.top - n.top, l = Math.min(a.width / n.width, a.height / n.height)) : (r = o.dx,
                s = o.dy, l = o.scale || .3), t.style.transition = "none", t.style.transform = "translate(0, 0) scale(1)",
                t.style.opacity = "1", t.offsetHeight, t.style.transition = "transform 0.3s cubic-bezier(0.55, 0, 1, 0.45), opacity 0.2s ease-in",
                t.style.transform = "translate(" + r + "px, " + s + "px) scale(" + l + ")", t.style.opacity = "0",
                e.style.transition = "opacity 0.25s ease-in", e.style.opacity = "0", e._closeTimeout && clearTimeout(e._closeTimeout),
                e._closeTimeout = setTimeout(function() {
                    t.style.transition = "none", t.style.transform = "", t.style.opacity = "", t.style.transformOrigin = "",
                    e.style.display = "none", e.style.opacity = "", e.style.transition = "", e.classList.remove("closing"),
                    e._closeTimeout = null, e._restoreFocus && e._restoreFocus.isConnected && e._restoreFocus.focus(), e._restoreFocus = null;
                }, 320);
            } else t && (t.style.transition = "none", t.style.transform = "scale(1)", t.style.opacity = "1",
            t.offsetHeight, t.style.transition = "transform 0.3s cubic-bezier(0.55, 0, 1, 0.45), opacity 0.2s ease-in",
            t.style.transform = "scale(0.9)", t.style.opacity = "0"), e.style.transition = "opacity 0.25s ease-in",
            e.style.opacity = "0", e._closeTimeout = setTimeout(function() {
                e.style.display = "none", e.style.opacity = "", e.style.transition = "", e.classList.remove("closing"),
                t && (t.style.transition = "none", t.style.transform = "", t.style.opacity = "",
                t.style.transformOrigin = ""), e._closeTimeout = null, e._restoreFocus && e._restoreFocus.isConnected && e._restoreFocus.focus(), e._restoreFocus = null;
            }, 320);
        }
    }, window.shareCurrentPhoto = async function() {
        var photo = t, button = document.getElementById('ppShareBtn');
        if (!photo || photo.__xtjSource === 'chat') return;
        if (button && button._copying) return;
        var owner = window.currentUser || '', epoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
        if (photo.__xtjSource !== 'post' && !owner) { window.showToast('请登录后分享照片'); return; }
        if (button) { button._copying = true; button.setAttribute('aria-busy','true'); }
        var resolveLink, rejectLink, earlyCopy;
        if (photo.__xtjSource !== 'post' && navigator.clipboard && navigator.clipboard.write && typeof ClipboardItem === 'function') {
            // Safari requires the clipboard write to start in the click gesture.
            // Its data promise resolves only after the authorized website link exists.
            var linkData = new Promise(function(resolve,reject) { resolveLink=resolve;rejectLink=reject; });
            var blobData = linkData.then(function(link) { return new Blob([link],{type:'text/plain'}); });
            blobData.catch(function() {});
            try { earlyCopy=navigator.clipboard.write([new ClipboardItem({'text/plain':blobData})]).then(function(){return true;},function(){return false;}); }
            catch (_) { earlyCopy=Promise.resolve(false); }
        }
        try {
            var path;
            if (photo.__xtjSource === 'post' && photo.__xtjPostId) path = '/share/posts/' + encodeURIComponent(photo.__xtjPostId);
            else {
                var id = String(photo.cloudId || photo.id || '');
                if (!/^[0-9a-f-]{36}$/i.test(id)) throw new Error('照片发布完成后才能分享');
                var endpoint = (window.API_BASE || '').replace(/\/$/, '') + '/api/photo/share';
                var options = { method:'POST', credentials:'include', headers:{'Content-Type':'application/json'}, body:JSON.stringify({photo_ids:[id]}) };
                var response;
                if (window.apiAuthFetch) response = await window.apiAuthFetch(endpoint,options);
                else { Object.assign(options.headers, await window.getUserAuthHeaders()); response = await fetch(endpoint,options); }
                var result = await response.json().catch(function(){ return {}; });
                if (!response.ok || !result.ok || !/^\/share\/photos\/[A-Za-z0-9_-]+$/.test(result.share_path || '')) throw new Error(result.error || '分享链接生成失败，请重试');
                path = result.share_path;
            }
            if (owner !== (window.currentUser || '') || epoch !== (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0)) {
                if (rejectLink) rejectLink(new Error('账号已切换')); return;
            }
            var link = new URL(path, window.location.origin).href;
            if (resolveLink) resolveLink(link);
            var copied = earlyCopy ? await earlyCopy : false;
            if (!copied && navigator.clipboard && navigator.clipboard.writeText) {
                try { await navigator.clipboard.writeText(link); copied = true; } catch (_) {}
            }
            if (!copied) {
                var host = document.getElementById('photoPreviewOverlay') || document.body;
                var input = document.createElement('textarea'); input.value = link; input.style.cssText = 'position:fixed;opacity:0;pointer-events:none;'; host.appendChild(input); input.select();
                try { copied = document.execCommand('copy'); } finally { input.remove(); }
            }
            if (!copied) throw new Error('复制失败，请重试');
            window.showToast('网站分享链接已复制');
        } catch (error) { if (rejectLink) rejectLink(error); window.showToast(error.message || '分享失败，请重试'); }
        finally { if (button) { button._copying = false; button.removeAttribute('aria-busy'); } }
    }, window.deleteCurrentPhoto = function() {
        window.deletePhotoFromPreview();
    }, window.deletePhotoFromPreview = function() {
        if (e) {
            var selectedPhoto = t;
            if (!selectedPhoto || pendingPreviewDeletes.has(String(selectedPhoto.id))) return;
            if (!window.currentUser || (selectedPhoto.username !== window.currentUser &&
                !(typeof window.isAdmin === 'function' && window.isAdmin()))) {
                window.showToast('无权删除这张照片'); return;
            }
            var deleteButton = document.getElementById("ppDeleteBtn"), o = deleteButton ? deleteButton.getBoundingClientRect() : null;
            if (o) {
                var a = o.left + o.width / 2, r = o.top + o.height / 2;
                window._confirmOrigin = {
                    btnCx: a,
                    btnCy: r,
                    btnWidth: o.width,
                    btnHeight: o.height
                };
            }
            window.showConfirm("删除照片", "删除后无法恢复，确定删除吗？", "确定删除", async function() {
                var id=String(selectedPhoto.id), button=document.getElementById('ppDeleteBtn');
                if (pendingPreviewDeletes.has(id)) return;
                if (typeof window.deletePhotoWallPhoto!=='function') { window.showToast('删除功能正在加载，请稍后重试');return; }
                pendingPreviewDeletes.add(id);
                if (button && t && String(t.id)===id) button.disabled=true;
                window.showToast('正在删除...');
                try {
                    var result=await window.deletePhotoWallPhoto(selectedPhoto,{render:false});
                    if (!result || !result.ok) return;
                    n=n.filter(function(photo){return photo && String(photo.id)!==id;});
                    if (Array.isArray(window.__xtjPreviewExplicitPhotos)) {
                        window.__xtjPreviewExplicitPhotos = window.__xtjPreviewExplicitPhotos.filter(function(photo){ return photo && String(photo.id)!==id; });
                    }
                    if (t && String(t.id)===id) {
                        // 修复：删除当前查看的照片时优先走完整关闭链（动画+清理），
                        // 找不到再回退私有 V()，避免残留遮罩/滚动锁/监听器
                        if (typeof window.closePhotoPreview === 'function') window.closePhotoPreview(); else V();
                    }
                    else if (t) { i=n.findIndex(function(photo){return String(photo.id)===String(t.id);}); if (i >= 0) { z(i); F(i); } }
                    window.showToast('照片已从照片墙删除');
                } catch (error) { window.showToast('删除失败，请稍后重试'); }
                finally {
                    pendingPreviewDeletes.delete(id);
                    if (button) button.disabled=!!(t && pendingPreviewDeletes.has(String(t.id)));
                }
            });
        }
    // G16 修复：删除失效的 ppRotatePhoto（查询全项目不存在的 .pp-active 类，
    // 旋转功能实际由 preview-hotfix.js 的 window.ppRotatePhoto 提供）。此处只删除
    // 原实现，保留 window.ppRotatePhoto 赋值占位，避免 hotfix 的 original 引用丢失。
    }, window.ppRotatePhoto = function() {
        if (window.__xtjPhotoPreviewHotfixInstalled) return;
        window.showToast && window.showToast("当前预览不支持旋转");
    }, window.ppCancelDownload = function() {
        try {
            // G-H1: 下载进行中时取消按钮改为中止下载（遮罩由下载收尾清理）；
            // 未开始下载时仍是关闭确认弹窗的旧行为。
            if (downloadAbort) {
                var ctrl = downloadAbort;
                downloadAbort = null;
                try { ctrl.abort(); } catch (e) {}
                return;
            }
            te();
        } catch (e) {
            console.error("Error in cancel download:", e);
        }
    }, window.ppConfirmDownload = function() {
        try {
            te(), async function() {
                // G-H1: 停滞看门狗（60 秒无数据即中止），避免上游卡住时无限挂起；
                // 慢但一直在传的下载不受影响（只看停滞，不设绝对总时长）。
                var stallTimer = null, stalled = false;
                function clearStallTimer() {
                    if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }
                }
                try {
                    if (E) return;
                    var e = t;
                    if (!e || !e.imageUrl) return void window.showToast("没有可下载的照片");
                    var ctrl = ('AbortController' in window) ? new AbortController() : null;
                    downloadAbort = ctrl;
                    if (E = !0, function() {
                        try {
                            var dlOv = document.getElementById("ppDownloadOverlay");
                            if (!dlOv) {
                                var host = document.getElementById("photoPreviewOverlay") || document.body;
                                if (host) {
                                    dlOv = document.createElement("div");
                                    dlOv.className = "pp-download-overlay";
                                    dlOv.id = "ppDownloadOverlay";
                                    dlOv.style.display = "none";
                                    dlOv.innerHTML = '<div class="pp-download-content"><div class="pp-download-spinner"></div><div class="pp-download-text" id="ppDownloadText">正在下载...</div><div class="pp-download-progress"><div class="pp-download-progress-bar" id="ppDownloadProgressBar"></div></div><button class="pp-download-cancel-btn" id="ppDownloadCancelBtn" type="button" onclick="window.ppCancelDownload()">取消</button></div>';
                                    host.appendChild(dlOv);
                                }
                            }
                            dlOv && (dlOv.style.display = "flex");
                        } catch (e) {
                            console.error("Error showing download overlay:", e);
                        }
                    }(), ee(0, "正在下载..."), window.XTJHaptics) window.XTJHaptics.play('impact');
                    function armStallTimer() {
                        clearStallTimer();
                        stallTimer = setTimeout(function() {
                            stalled = true;
                            if (ctrl) { try { ctrl.abort(); } catch (err) {} }
                        }, 60000);
                    }
                    // 响应头（TTFB）同样受 60 秒停滞看门狗保护，防止连接建立后无限挂起。
                    armStallTimer();
                    var cachedBlobUrl = blobUrls[e.imageUrl] || "";
                    var fetchUrl = cachedBlobUrl || e.imageUrl;
                    var fetchOpts = function() {
                        var o = { credentials: "same-origin" };
                        if (ctrl) o.signal = ctrl.signal;
                        return o;
                    };
                    if (!cachedBlobUrl && typeof window.xtjEnsureMediaSession === "function") {
                        try { await window.xtjEnsureMediaSession(e.imageUrl); } catch (_) {}
                    }
                    var fetchRes = await fetch(fetchUrl, fetchOpts());
                    if (!cachedBlobUrl && (fetchRes.status === 401 || fetchRes.status === 403) && typeof window.xtjEnsureMediaSession === "function") {
                        var refreshed = false;
                        try { refreshed = await window.xtjEnsureMediaSession(e.imageUrl, { force: true }); } catch (_) {}
                        if (refreshed) {
                            armStallTimer();
                            fetchRes = await fetch(e.imageUrl, fetchOpts());
                        }
                    }
                    if (!fetchRes.ok) {
                        var httpErr = new Error("HTTP error " + fetchRes.status);
                        httpErr.status = fetchRes.status;
                        throw httpErr;
                    }
                    // G-H1: 流式读取真实进度（有 Content-Length 时按收到字节算，不再
                    // 假推到 85%）；分块拼成 Blob，避免 response.blob() 再持一份全量拷贝。
                    var total = 0;
                    try { total = Number(fetchRes.headers && fetchRes.headers.get('content-length')) || 0; } catch (err) {}
                    var chunks = [], received = 0;
                    armStallTimer();
                    if (fetchRes.body && typeof fetchRes.body.getReader === 'function') {
                        var reader = fetchRes.body.getReader();
                        for (;;) {
                            var part = await reader.read();
                            if (part.done) break;
                            if (part.value) {
                                chunks.push(part.value);
                                received += part.value.byteLength || part.value.length || 0;
                                armStallTimer();
                                if (total > 0) ee(Math.min(99, Math.floor(received / total * 100)), "正在下载...");
                            }
                        }
                    } else {
                        // 旧浏览器无 ReadableStream：仍走 blob，但同样受 signal/停滞看门狗保护。
                        var fallbackBlob = await fetchRes.blob();
                        chunks = [fallbackBlob];
                        received = fallbackBlob.size || 0;
                    }
                    clearStallTimer();
                    downloadAbort = null;
                    var blob = chunks.length === 1 && chunks[0] instanceof Blob ? chunks[0] : new Blob(chunks, { type: (fetchRes.headers && fetchRes.headers.get('content-type')) || '' });
                    ee(90, "正在保存..."), function(e, t) {
                        try {
                            var o = window.URL.createObjectURL(e), n = document.createElement("a");
                            n.href = o;
                            var i = "photo_" + Date.now() + ".jpg";
                            if (t) {
                                var a = t.split("/"), r = a[a.length - 1].split("?")[0];
                                r && r.length > 0 && (i = r);
                            }
                            // 照片墙图片地址形如 /api/photo/<id>/media，末段没有扩展名：
                            // 直接当文件名会保存成无扩展名的 "media"，系统打不开。
                            // 没有扩展名时改用 photo_时间戳，并按真实类型补扩展名。
                            if (!/\.[A-Za-z0-9]{2,5}$/.test(i)) {
                                var _ext = { "image/jpeg": ".jpg", "image/jpg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/avif": ".avif", "image/heic": ".heic", "image/heif": ".heif", "image/bmp": ".bmp", "image/tiff": ".tiff" }[String(e && e.type || "").toLowerCase()] || ".jpg";
                                i = "photo_" + Date.now() + _ext;
                            }
                            n.download = i, document.body.appendChild(n), n.click(), setTimeout(function() {
                                try {
                                    document.body.removeChild(n), window.URL.revokeObjectURL(o);
                                } catch (e) {}
                            }, 4000), ee(100, "下载成功!"), setTimeout(function() {
                                $(), E = !1, window.showToast("下载成功");
                            }, 800);
                        } catch (e) {
                            console.error("Blob download error:", e), $(), E = !1, window.showToast("下载失败，请重试");
                        }
                    }(blob, e.imageUrl);
                } catch (t) {
                    clearStallTimer();
                    downloadAbort = null;
                    $(), E = !1;
                    // G-H1: 用户取消/停滞超时不再走“新窗口打开图片地址”兜底——
                    // 那会把失败伪装成成功，且 401 时用户看到的是 JSON 错误页。
                    // 取消也不记 console.error，避免每次主动取消都刷一条报错。
                    if (t && t.name === 'AbortError') {
                        window.showToast(stalled ? "下载超时，请重试" : "下载已取消");
                        return;
                    }
                    if (t && (t.status === 401 || t.status === 403)) {
                        window.showToast("登录或媒体权限已过期，请刷新后重试");
                        return;
                    }
                    console.error("Download error:", t);
                    try {
                        var i = document.createElement("a");
                        // ★ 安全修复：兜底分支会立即 click()，此前把 imageUrl 原样写入 href，
                        //   若为 javascript:/data:text/html 等伪协议即在页面上下文执行脚本。
                        //   只放行 http(s) / blob / 图片 data URL / 站内相对路径，其余替换为 about:blank。
                        var _rawHref = String(e.imageUrl || "").trim();
                        var _safeHref = (/^https?:\/\//i.test(_rawHref) || /^blob:/i.test(_rawHref) || /^data:image\//i.test(_rawHref) || /^\/(?!\/)/.test(_rawHref) || /^\.\.?\//.test(_rawHref)) ? _rawHref : "about:blank";
                        i.href = _safeHref, i.target = "_blank", i.rel = "noopener noreferrer", i.download = "photo_" + Date.now() + ".jpg",
                        document.body.appendChild(i), i.click(), setTimeout(function() {
                            try {
                                document.body.removeChild(i);
                            } catch (e) {}
                        }, 100), window.showToast(_safeHref === "about:blank" ? "该图片地址无法下载" : "已在新窗口打开下载");
                    } catch (e) {
                        window.showToast("下载失败，请重试");
                    }
                }
            }();
        } catch (e) {
            console.error("Error in confirm download:", e);
        }
    };
}();
