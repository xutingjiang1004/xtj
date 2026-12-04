
// ★ 使用安全的 throttleRAF（复用 core.js 版本或添加 try/finally）
if (typeof window.throttleRAF !== 'function') window.throttleRAF = function(fn) {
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
};

(function() {
  'use strict';

  var ROOT_API_BASE = (window.XTJ_CONFIG && window.XTJ_CONFIG.API_BASE) || window.location.origin;
  ROOT_API_BASE = (ROOT_API_BASE || '').replace(/\/$/, '');
  var API_BASE = ROOT_API_BASE + '/api/agent';
  var AI_DEBUG = (function() { try { return localStorage.getItem('xtj_ai_debug') === '1'; } catch (e) { return false; } })();
  if (AI_DEBUG) { try { console.warn('[AI] API_BASE =', API_BASE); } catch (e) {} }

  var AI_DISPLAY_NAME = '小猫';
  // Keep the first network payload small; older messages remain available by scrolling.
  var HISTORY_PAGE_SIZE = 10;
  // ★ D-H3：内存历史与 DOM 上限。分页上滑会无限前置加载，实时发送也会一条
  //   条追加，S.messages 与 .ai-msg 节点此前没有任何上限。超限时剪最旧的，
  //   只保留最近 500 条；服务端 history_scan_limit 会先拦超大扫描，500 条
  //   在其内，正常回翻不受影响。
  var AI_HISTORY_MAX_MESSAGES = 500;
  var CONFIG_CACHE_TTL = 5 * 60 * 1000;
  // ★ D-M5：历史缓存 TTL（30 分钟）。写入时就有 cached_at，但此前从未被读取，
  //   旧缓存会无限期用于首屏绘制；过期视为无缓存，改走服务端历史。
  var AI_HISTORY_CACHE_TTL_MS = 30 * 60 * 1000;
  var CONFIG_REFRESH_INTERVAL = 5 * 60 * 1000; // ★ U3: 与 TTL 保持一致，避免每分钟做无用功
  var CONV_ID_KEY = 'xtj_ai_last_conversation_id';
  var REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';
  var DT_CONV_KEY = 'xtj_ai_dt_conversation_id';
  var USER_NAME_KEYS = ['xtj_user', 'xtj_username', 'xtj_user_name'];
  var _isTouchMobile = typeof window !== 'undefined' && 'ontouchstart' in window && 'visualViewport' in window;
  // Write-if-changed helpers: streaming updates run many times per second, and identical writes still
  // dirty style/layout (every class add/remove and textContent assignment records a mutation).
  function setTextOnce(node, value) { if (node && node.textContent !== value) node.textContent = value; }
  function setClassOnce(node, name, on) { if (node && node.classList.contains(name) !== on) node.classList.toggle(name, on); }
  // Site dialogs instead of window.confirm()/prompt(); the native ones stay only as a fallback.
  function askConfirm(title, message, okText) {
    return typeof window.xtjConfirm === 'function' ? window.xtjConfirm(title, message, okText) : Promise.resolve(confirm(message));
  }
  function askText(title, message, initial, maxLength) {
    return typeof window.xtjPrompt === 'function' ? window.xtjPrompt(title, message, initial, maxLength) : Promise.resolve(prompt(message, initial));
  }
  var escapeHtml = window.escapeHtml || function(s) { return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g, '&#39;'); };

  function cancelAiStreamReader(reader) {
    try { return Promise.resolve(reader && reader.cancel()).catch(function() {}); }
    catch (_) { return Promise.resolve(); }
  }

  // ★ P0-1 修复: 唯一默认思考程度常量。状态优先级固定为
  //   后端配置 (applyConfigToUI) > localStorage > DEFAULT_THINKING_MODE
  //   之前 S 对象内出现两个 thinkingMode 字段 (low/medium)，后者静默覆盖前者，
  //   注释却又声称默认 max。此处删除重复字段，建立唯一真源。
  var DEFAULT_THINKING_MODE = 'max';
  // ★ 2026-09-11 模型升级：DeepSeek 官方发布 V4.1-Flash（GA 2026-09-10），
  //   旧 ID deepseek-v4-flash / deepseek-v4-flash-vision-exp 已下线（仅保留临时兼容别名），
  //   新正规 ID 为 deepseek-flash。V4.1-Flash 原生支持多模态，无需单独 vision-exp ID。
  var DEFAULT_AI_MODEL = 'deepseek-flash';
  var LEGACY_AI_MODEL_ALIASES = {
    'deepseek-v4-flash-vision-exp': 'deepseek-flash',
    'deepseek-v4-flash': 'deepseek-flash',
    'deepseek-flash-4.1': 'deepseek-flash',
    'deepseek-v4.1-flash-1017': 'deepseek-flash',
    'deepseek-v4-1-flash-1017': 'deepseek-flash',
    'deepseek-v4.1-flash': 'deepseek-flash',
    'deepseek-v4-1-flash': 'deepseek-flash',
    'deepseek-chat': 'deepseek-flash',
    'deepseek-reasoner': 'deepseek-flash'
  };
  // 把历史 localStorage / 服务端配置里的旧模型 ID 收敛到新 ID，避免命中已下线模型。
  function normalizeAiModelId(id) {
    var key = String(id || '').trim();
    if (!key) return '';
    return LEGACY_AI_MODEL_ALIASES[key.toLowerCase()] || key;
  }
  var ALLOWED_THINKING_MODES = ['off', 'low', 'medium', 'high', 'max'];
  var ALLOWED_AI_MODELS = ['deepseek-flash', 'deepseek-v4-pro'];

  // ── 思考Max 上下文边界 ─────────────────────────────────────────────────
  // 关闭思考Max（默认）：上下文限制在 CONTEXT_LIMIT_NORMAL(256) 条，
  //   超过即自动压缩（只保留最近 256 条）；每条按 MSG_MAX_CHARS_NORMAL 截断，便宜更快。
  // 开启思考Max：不自动压缩，尽量保留全部上下文，每条上限放大到 MSG_MAX_CHARS_MAX，
  //   服务端同步用 thinking_max 字段联动（挤干模型性能、更聪明但更贵）。
  var CONTEXT_LIMIT_NORMAL = 256;
  var CONTEXT_LIMIT_MAX = 2048;
  var MSG_MAX_CHARS_NORMAL = 4000;
  var MSG_MAX_CHARS_MAX = 32000;
  // ★ D-H2：历史总字符预算。单条截断 + 附件 68MB 预算之外，此前没有历史总
  //   字符上限：思考 Max 理论可达 2048 条 × 32000 字 ≈ 65M 字符，远超服务端
  //   80MB JSON 上限与模型上下文窗口。2M 字中文约 6MB，留足余量；普通模式
  //   上限 256 条 × 4000 字 ≈ 102 万字不受影响。超预算时从最旧的轮次开始
  //   丢弃，最旧的保留轮次标记 context_truncated。
  var HISTORY_TOTAL_CHARS_MAX = 2000000;

  // ── 自定义第三方模型（千问/豆包/DeepSeek/Kimi/智谱/OpenAI/自定义）────────────
  // 模型 Key 加密保存在服务端；浏览器缓存元数据与账号引用。
  // 未同步的 Key 仅在本页内存暂留，刷新前需完成保存。
  var CUSTOM_MODELS_KEY = 'xtj_ai_custom_models';
  var CUSTOM_MODEL_PREFIX = 'custom:';
  var CUSTOM_MODEL_LIMIT = 20;
  // 账号级缓存仅保存模型元数据与后端引用；未同步 Key 只在当前页面内存暂留。
  // 自定义模型按当前登录账号隔离，
  //   换账号互不可见；旧版全局键仅作回退，首次写入后自动迁移并清除。
  function aiStorageScopeName() {
    var u = '';
    try { u = String(window.currentUser || window._xtjCanonicalUser || '').trim(); } catch (e) {}
    if (!u) u = 'guest';
    u = String(u).replace(/[^a-zA-Z0-9_@\-\u4e00-\u9fa5]/g, '_').slice(0, 64);
    return u || 'guest';
  }
  function scopedStorageGet(base) {
    try {
      // Never import old unscoped credentials into the current account.
      if(localStorage.getItem(base)!==null)localStorage.removeItem(base);
      return localStorage.getItem(String(base)+'__'+aiStorageScopeName());
    } catch (_) { return null; }
  }
  function scopedStorageSet(base, value) {
    try {
      var k = String(base) + '__' + aiStorageScopeName();
      localStorage.setItem(k, value);
      if (localStorage.getItem(base) !== null) localStorage.removeItem(base);
    } catch (e) {}
  }
  // 预置服务商模板：用户只需填 API Key（可改模型名）
  var OPENROUTER_MODEL_UID = 'or_minimax_m31_free';
  // ★ 2026-10-27 限时公开：后端游客鉴权中间件需要在解析 body 之前就知道请求指向
  //   OpenRouter 托管模型（body 尚未解析时不能依赖 body.provider），因此由前端显式
  //   带上 X-XTJ-Model-Uid 提示头。该头只做「意图预判」，权威校验仍在后端
  //   resolveConfig：模型、地址、Key 一旦被改写立即 400 拒绝。
  function withOpenRouterHint(headers, cfg) {
    var h = headers || {};
    if (cfg && (cfg.provider === 'openrouter' || cfg.model_uid === OPENROUTER_MODEL_UID || cfg.uid === OPENROUTER_MODEL_UID)) {
      try { h = Object.assign({}, h, { 'X-XTJ-Model-Uid': OPENROUTER_MODEL_UID }); } catch (_) {}
    }
    return h;
  }
  var serverModelCatalog = [], serverModelIdentity = null;
  var CUSTOM_MODEL_PROVIDERS = [
    { key: 'qwen',    label: '千问 Qwen',      base: 'https://dashscope.aliyuncs.com/compatible-mode/v1', defaultModel: 'qwen-plus', models: ['qwen-turbo', 'qwen-plus', 'qwen-max', 'qwen-long'] },
    { key: 'doubao',  label: '豆包 Doubao',     base: 'https://ark.cn-beijing.volces.com/api/v3',           defaultModel: 'doubao-1-5-pro-32k', models: ['doubao-1-5-pro-32k', 'doubao-1-5-lite-32k', 'doubao-pro-32k'] },
    { key: 'deepseek',label: 'DeepSeek',        base: 'https://api.deepseek.com',                           defaultModel: 'deepseek-flash', models: ['deepseek-flash', 'deepseek-v4-pro'] },
    { key: 'kimi',    label: 'Kimi 月之暗面',    base: 'https://api.moonshot.cn/v1',                         defaultModel: 'moonshot-v1-8k', models: ['moonshot-v1-8k', 'moonshot-v1-32k', 'moonshot-v1-128k'] },
    // ★ 2026-10-29：补 MiniMax 直连（OpenAI 兼容）。国内账号用 api.minimaxi.com，
    //   海外账号用 api.minimax.io，两套 Key 不通用；此处按国内端点做默认值，
    //   用户可在「接口地址」里自行改成海外端点。M2.7/M2.5 系列已对新用户关闭，
    //   默认模型取当前可用的 MiniMax-M3。
    { key: 'minimax', label: 'MiniMax',         base: 'https://api.minimaxi.com/v1',                        defaultModel: 'MiniMax-M3', models: ['MiniMax-M3', 'MiniMax-M2.7', 'MiniMax-M2.7-highspeed', 'MiniMax-M2.5', 'MiniMax-M2.5-highspeed', 'MiniMax-M2.1', 'MiniMax-M2.1-highspeed', 'MiniMax-M2'] },
    { key: 'zhipu',   label: '智谱 GLM',        base: 'https://open.bigmodel.cn/api/paas/v4',               defaultModel: 'glm-4-flash', models: ['glm-4-flash', 'glm-4-air', 'glm-4', 'glm-4-plus'] },
    { key: 'openai',  label: 'OpenAI',          base: 'https://api.openai.com/v1',                          defaultModel: 'gpt-4o-mini', models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'] },
    // ★ 托管免费模型的具体标识与展示名由服务端 /custom-models 下发（后端 OPENROUTER_MODEL 可切换），
    //   前端不硬编码 —— 免费模型在 OpenRouter 下架/替换时无需改前端。
    { key: 'openrouter', label: 'OpenRouter · 限时免费体验', base: 'https://openrouter.ai/api/v1', defaultModel: '', models: [] },
    { key: 'custom',  label: '自定义(OpenAI兼容)', base: '',                                                 defaultModel: '', models: [] }
  ];
  // 统一服务商显示字段：本地惯用驼峰 providerLabel，服务端存储用下划线 provider_label
  function normalizeCustomModelRecord(m) {
    if (!m) return m;
    var pl = m.providerLabel || m.provider_label || '';
    m.providerLabel = pl;
    m.provider_label = pl;
    return m;
  }
  function toStoredModel(m) {
    if (!m || m.server_managed || m.provider === 'openrouter') return null;
    var pl = m.providerLabel || m.provider_label || '';
    var key=String(m.api_key||modelKeyDrafts().get(String(m.uid))||'');
    var copy=Object.assign({},m,{providerLabel:pl,provider_label:pl,key_configured:!!(key||m.key_configured)});
    delete copy.api_key_enc;delete copy.key_unchanged;
    if(key)copy.api_key=key;else delete copy.api_key;
    return copy;
  }
  var modelDraftOwner='',modelDraftKeys=new Map();
  function modelKeyDrafts(){var owner=JSON.stringify(customModelIdentity());if(owner!==modelDraftOwner){modelDraftKeys.clear();modelDraftOwner=owner;}return modelDraftKeys;}
  function publicModelRecord(m,rememberDraft){var copy=Object.assign({},m);if(rememberDraft!==false&&copy.api_key)modelKeyDrafts().set(String(copy.uid),String(copy.api_key));copy.key_configured=!!(copy.api_key||copy.key_configured);delete copy.api_key;delete copy.api_key_enc;return copy;}
  function readModelPending(){
    var value;try{value=JSON.parse(scopedStorageGet(CUSTOM_MODEL_PENDING_KEY)||'null');}catch(_){localStorage.removeItem(CUSTOM_MODEL_PENDING_KEY+'__'+aiStorageScopeName());return null;}
    if(value&&Array.isArray(value.models)){value.models=value.models.map(publicModelRecord);scopedStorageSet(CUSTOM_MODEL_PENDING_KEY,JSON.stringify(value));}
    return value;
  }
  function loadCustomModels() {
    // Scrub old credentials for inactive accounts without retaining their keys
    // in this account's memory or copying them into its server configuration.
    try{var scope=aiStorageScopeName();for(var index=localStorage.length-1;index>=0;index--){var key=localStorage.key(index),prefix=[CUSTOM_MODELS_KEY,CUSTOM_MODEL_PENDING_KEY].find(function(base){return key&&key.indexOf(base+'__')===0;});if(!prefix||key===prefix+'__'+scope)continue;var old;try{old=JSON.parse(localStorage.getItem(key)||'null');}catch(_){localStorage.removeItem(key);continue;}var models=Array.isArray(old)?old:old&&old.models;if(!Array.isArray(models))continue;var dirty=false;models.forEach(function(model){if(model&&typeof model==='object'&&('api_key' in model||'api_key_enc' in model)){model.key_configured=!!(model.api_key||model.api_key_enc||model.key_configured);delete model.api_key;delete model.api_key_enc;dirty=true;}});if(dirty)localStorage.setItem(key,JSON.stringify(old));}}catch(_){}
    var personal = [];
    try {
      var list = JSON.parse(scopedStorageGet(CUSTOM_MODELS_KEY) || '[]');
      var deleted = loadDeletedModelUids();
      if (Array.isArray(list)) {
        personal = list.filter(function(m) { return m && m.uid && m.uid !== OPENROUTER_MODEL_UID && (m.api_key||m.key_configured) && m.provider !== 'openrouter' && !m.server_managed && deleted.indexOf(String(m.uid)) < 0; }).map(normalizeCustomModelRecord).map(function(m){return publicModelRecord(m,false);});
        if (personal.length !== list.length||list.some(function(m){return m&&m.api_key;})) saveCustomModelsLocal(personal);
      }
    } catch (e) {}
    return personal.concat(serverModelIdentity && customModelIdentityCurrent(serverModelIdentity) ? serverModelCatalog : []);
  }
  function saveCustomModelsLocal(list) {
    try {
      var stored = (list || []).map(toStoredModel).filter(Boolean).map(publicModelRecord).slice(0, CUSTOM_MODEL_LIMIT);
      scopedStorageSet(CUSTOM_MODELS_KEY, JSON.stringify(stored));
    } catch (e) {}
  }
  // 本地保存 + 账号同步（未登录/失败时静默降级为仅本地）
  // ★ 2026-09-24：删除的 uid 会写入本地墓碑（xtj_ai_models_deleted_uids），
  //   同步时一并上报服务端，双端墓碑交叉校验，杜绝「删掉又复活」。
  var CUSTOM_MODELS_DELETED_KEY = 'xtj_ai_models_deleted_uids';
  function loadDeletedModelUids() {
    try {
      var raw = scopedStorageGet(CUSTOM_MODELS_DELETED_KEY);
      var arr = raw ? JSON.parse(raw) : [];
      return Array.isArray(arr) ? arr.filter(function(x) { return typeof x === 'string' && x; }) : [];
    } catch (e) { return []; }
  }
  function saveDeletedModelUids(list) {
    try {
      var arr = (list || []).filter(function(x) { return typeof x === 'string' && x; });
      // 去重 + 上限，避免无限增长
      var seen = {};
      var out = [];
      for (var i = 0; i < arr.length; i++) {
        if (seen[arr[i]]) continue;
        seen[arr[i]] = 1;
        out.push(arr[i]);
      }
      scopedStorageSet(CUSTOM_MODELS_DELETED_KEY, JSON.stringify(out.slice(-200)));
    } catch (e) {}
  }
  function markModelUidsDeleted(uids) {
    var cur = loadDeletedModelUids();
    (uids || []).forEach(function(uid) {
      modelKeyDrafts().delete(String(uid));
      if (uid && cur.indexOf(uid) < 0) cur.push(uid);
    });
    saveDeletedModelUids(cur);
  }
  function unmarkModelUidsDeleted(uids) {
    var kill = {};
    (uids || []).forEach(function(uid) { if (uid) kill[uid] = 1; });
    saveDeletedModelUids(loadDeletedModelUids().filter(function(uid) { return !kill[uid]; }));
  }
  var customModelWriteQueue = Promise.resolve();
  var customModelMutationSeq = 0;
  var CUSTOM_MODEL_PENDING_KEY = 'xtj_ai_models_pending';
  var RESEARCH_MODEL_PREF_KEY = 'xtj_ai_research_model';
  function readAiAuthEpoch() {
    return typeof window.__xtjGetAuthEpoch === 'function' ? window.__xtjGetAuthEpoch() : (window._authStateEpoch || 0);
  }
  function customModelIdentity() {
    return { scope: aiStorageScopeName(), epoch: readAiAuthEpoch() };
  }
  function customModelIdentityCurrent(owner) {
    var now = customModelIdentity();
    return !!owner && owner.scope === now.scope && owner.epoch === now.epoch;
  }
  // These dialogs live outside the chat root. Closing the page or changing
  // identity must dispose their fields and callbacks just as it does the root.
  function bindAiModalIdentity(modal, onDispose) {
    if (S._voiceConversation) S._voiceConversation.setEnabled(false);
    var identity = customModelIdentity();
    var lifecycle = S.lifecycleId;
    var origin = document.activeElement;
    var originPopup = origin && origin.closest('.ai-select-pop');
    if (originPopup) origin = originPopup.__focusReturnTarget || origin;
    var disposed = false;
    modal.setAttribute('data-xtj-ai-modal', '1');
    function identityCurrent() {
      return customModelIdentityCurrent(identity) && S.lifecycleId === lifecycle;
    }
    function current() { return !disposed && modal.isConnected && identityCurrent(); }
    function close(animate) {
      if (!disposed) {
        disposed = true;
        modal.inert = true;
        modal.style.pointerEvents = 'none';
        modal.querySelectorAll('input,textarea').forEach(function(field) { field.value = ''; });
        if (onDispose) onDispose();
      }
      if (animate === true) {
        modal.classList.remove('is-ready');
        modal.classList.add('is-leaving');
        setTimeout(function() { modal.remove(); }, 180);
      } else modal.remove();
      if (typeof window.__xtjSyncFocusSurfaces === 'function') window.__xtjSyncFocusSurfaces();
      if (identityCurrent()) {
        var target = origin && origin.isConnected && !origin.closest('[inert]') ? origin : document.querySelector('#aiChatRoot .ai-plus-btn');
        if (target && !target.closest('[inert]')) target.focus({ preventScroll: true });
      }
    }
    modal.__xtjAiDispose = close;
    return { current: current, identityCurrent: identityCurrent, close: close };
  }
  function closeAiOwnedModals() {
    document.querySelectorAll('[data-xtj-ai-modal]').forEach(function(modal) {
      if (typeof modal.__xtjAiDispose === 'function') modal.__xtjAiDispose(false);
      else modal.remove();
    });
  }
  var aiAccountIdentity = null;
  function ensureAiAccountState() {
    if (aiAccountIdentity && !customModelIdentityCurrent(aiAccountIdentity)) resetAiAccountState();
    if (!aiAccountIdentity) S.dtResearchModel = scopedStorageGet(RESEARCH_MODEL_PREF_KEY) || 'pro';
    aiAccountIdentity = customModelIdentity();
  }
  function saveCustomModels(list) {
    var deleted = loadDeletedModelUids();
    var alive = (list || []).filter(function(m) { return m && m.uid && deleted.indexOf(String(m.uid)) < 0; });
    saveCustomModelsLocal(alive);
    return pushServerCustomModels(alive);
  }
  function pushServerCustomModels(list, deletedUids, aiPrefs) {
    // Capture the account, mutation and payload before any auth/network await.
    var owner = customModelIdentity(), seq = ++customModelMutationSeq;
    var pending;
    try { pending = readModelPending(); } catch (_) {}
    var modelMap = Object.create(null);
    ((pending && pending.models) || []).concat(list || []).forEach(function(m) { var stored = toStoredModel(m); if (stored && stored.uid) modelMap[stored.uid] = stored; });
    var deleted = loadDeletedModelUids().concat(deletedUids || []);
    deleted = deleted.filter(function(uid, index) { return uid && deleted.indexOf(uid) === index; });
    var payload = { models: Object.keys(modelMap).filter(function(uid) { return deleted.indexOf(uid) < 0; }).map(function(uid) { return modelMap[uid]; }).slice(0, 20),
      deleted_uids: deleted, merge: true };
    if ((pending && pending.ai_prefs) || aiPrefs) payload.ai_prefs = Object.assign({}, pending && pending.ai_prefs || {}, aiPrefs || {});
    scopedStorageSet(CUSTOM_MODEL_PENDING_KEY, JSON.stringify(Object.assign({},payload,{models:payload.models.map(publicModelRecord)})));
    var work = async function() {
      if (!customModelIdentityCurrent(owner)) return false;
      var timer, controller = new AbortController();
      try {
        var auth = await getUserAuthPayload({ forceNoToken: false });
        if (!auth.token || !customModelIdentityCurrent(owner)) return false;
        timer = setTimeout(function() { controller.abort(); }, 15000);
        var resp = await fetch(API_BASE + '/custom-models', { method: 'PUT', headers: auth.headers,
          body: JSON.stringify(payload), signal: controller.signal });
        if (!resp.ok) return false;
        var data = await resp.json();
        if (!customModelIdentityCurrent(owner)) return false;
        if (!data || !data.ok) return false;
        if (Array.isArray(data.deleted_uids)) markModelUidsDeleted(data.deleted_uids);
        if (seq === customModelMutationSeq) {
          if (Array.isArray(data.models)) { data.models.forEach(function(m){if(m.stored_reference)modelKeyDrafts().delete(String(m.uid));});saveCustomModelsLocal(data.models.map(normalizeCustomModelRecord)); }
          localStorage.removeItem(CUSTOM_MODEL_PENDING_KEY + '__' + owner.scope);
        }
        return true;
      } catch (_) { return false; }
      finally { if (timer) clearTimeout(timer); }
    };
    var result = customModelWriteQueue.then(work, work);
    customModelWriteQueue = result.catch(function() { return false; });
    return result;
  }
  // ★ 2026-09-25 新增：把「深入研究模型」选择持久化到服务端（随模型快照同行），
  //   解决换设备/清缓存后选择丢失的问题。失败静默忽略，localStorage 仍是兜底。
  function persistResearchModelPref(modelId) {
    try {
      var v = String(modelId || '').trim();
      if (!/^(pro|flash|custom:[A-Za-z0-9_-]{1,60})$/.test(v)) return;
      pushServerCustomModels([], loadDeletedModelUids(), { research_model: v }).catch(function() {});
    } catch (e) {}
  }
  async function fetchServerCustomModels() {
    var owner = customModelIdentity(), seq = customModelMutationSeq;
    try {
      var auth = await getUserAuthPayload({ forceNoToken: false });
      // ★ 2026-10-27 限时公开：未登录游客也要能拉到服务端托管模型目录（不含任何密钥），
      //   否则开放了模型游客也看不到下拉项。带凭证时走完整认证（个人模型 + 目录）。
      var headers = (auth && auth.headers) ? auth.headers : {};
      if (!customModelIdentityCurrent(owner)) return null;
      var resp = await fetch(API_BASE + '/custom-models', { method: 'GET', headers: headers });
      var data = await resp.json();
      if (!customModelIdentityCurrent(owner) || seq !== customModelMutationSeq) return null;
      if (data && Array.isArray(data.server_models)) {
        serverModelIdentity = owner;
        // 模型标识与展示名一律采用服务端下发的值。
        serverModelCatalog = data.server_models.filter(function(m) { return m && m.uid === OPENROUTER_MODEL_UID && m.provider === 'openrouter' && m.server_managed === true && m.base_url === 'https://openrouter.ai/api/v1'; }).map(function(m) { return normalizeCustomModelRecord({uid:m.uid,provider:m.provider,model:m.model,base_url:m.base_url,label:m.label||'OpenRouter 免费模型',provider_label:'OpenRouter',server_managed:true}); });
      }
      if (data && data.ok && Array.isArray(data.models)) {
        // ★ 2026-09-24：同步服务端墓碑到本地，保证「已删 uid 不再复活」双端一致
        if (Array.isArray(data.deleted_uids) && data.deleted_uids.length) {
          var mergedTomb = loadDeletedModelUids();
          data.deleted_uids.forEach(function(uid) {
            if (uid && mergedTomb.indexOf(uid) < 0) mergedTomb.push(uid);
          });
          saveDeletedModelUids(mergedTomb);
        }
        // ★ 2026-09-25：恢复服务端保存的「深入研究模型」选择（本地已有值时以本地为准，
        //   因为本地代表用户最近一次显式选择）。
        try {
          var prefModel = data.ai_prefs && data.ai_prefs.research_model;
          var pendingPreference = readModelPending();
          if (pendingPreference && pendingPreference.ai_prefs && pendingPreference.ai_prefs.research_model) prefModel = pendingPreference.ai_prefs.research_model;
          if (prefModel && typeof prefModel === 'string') {
            S.dtResearchModel = prefModel;
            scopedStorageSet(RESEARCH_MODEL_PREF_KEY, prefModel);
          }
        } catch (ePref2) {}
        try { applyServerStudyPrefs(data.ai_prefs && data.ai_prefs.study, { deferPush: true }); } catch (eStudyPref) {}
        var tombstones = loadDeletedModelUids();
        return data.models.filter(function(m) {
          if (!m || !m.uid || m.uid === OPENROUTER_MODEL_UID || !m.api_key&&!m.key_configured || m.provider === 'openrouter' || m.server_managed) return false;
          return tombstones.indexOf(String(m.uid)) < 0; // 墓碑兜底：即使服务端返回也丢弃
        }).map(function(m){return publicModelRecord(normalizeCustomModelRecord(m),false);});
      }
      return null;
    } catch (e) { return null; }
  }
  // 登录后恢复账号配置；只重试明确记录的未同步修改。
  // ★ 2026-09-24 修复（课题②「删除的模型自动复活」）：
  //   旧实现合并后只要与 server 不等价就 pushServerCustomModels(merged) 反向写回服务端 ——
  //   而服务端旧快照可能残留已删模型（见后端同名修复注释），于是「复活项」被写回并固化，
  //   用户越删越顽固。现改为：合并结果只落本地，绝不自动反写服务端；服务端数据仅由
  //   用户在「模型管理」里的显式增删操作（saveCustomModels）驱动，且删除会带 deleted_uids 墓碑。
  async function syncCustomModelsFromServer() {
    var owner = customModelIdentity();
    loadCustomModels(); // scrub legacy device credentials before the authoritative read
    try {
      await customModelWriteQueue;
      if (!customModelIdentityCurrent(owner)) return false;
      var pending;
      try { pending = readModelPending(); } catch (_) {}
      var deleted = loadDeletedModelUids();
      if (pending || deleted.length) {
        await pushServerCustomModels(pending ? pending.models : [], deleted, pending && pending.ai_prefs);
        if (!customModelIdentityCurrent(owner)) return false;
      }
      var readSeq = customModelMutationSeq;
      var server = await fetchServerCustomModels();
      if (!customModelIdentityCurrent(owner) || readSeq !== customModelMutationSeq) return false;
      if (server === null) return false; // 未登录或网络失败，保持本地
      // The authenticated account is authoritative. Local caches are never
      // merged back unless they contain an explicit, unsynced user mutation.
      var pending;
      try { pending = readModelPending(); } catch (_) {}
      if (!pending) {modelKeyDrafts().clear();saveCustomModelsLocal(server);}
      // 当前选中的自定义模型 uid 若已不存在，回退到第一个自定义模型或默认模型
      if (S.selectedModel && isCustomModelId(S.selectedModel)) {
        var uid = S.selectedModel.slice(CUSTOM_MODEL_PREFIX.length);
        if (!findCustomModel(uid) && uid !== OPENROUTER_MODEL_UID) {
          var first = loadCustomModels().filter(function(m) { return !m.server_managed; })[0];
          S.selectedModel = first ? (CUSTOM_MODEL_PREFIX + first.uid) : DEFAULT_AI_MODEL;
          try { scopedStorageSet('xtj_ai_model', S.selectedModel); } catch (eLs) {}
        }
      }
      S._customModelsSyncedAt = Date.now();
      return true;
    } catch (e) { return false; }
  }
  function genCustomModelUid() {
    return 'cm_' + Date.now().toString(36) + '_' + Math.floor(Math.random() * 1e6).toString(36);
  }
  // 服务端下发的托管模型标识（游客与已登录用户都可用，来源 /api/agent/custom-models）。
  function managedCatalogModel() {
    for (var i = 0; i < serverModelCatalog.length; i++) {
      if (serverModelCatalog[i] && serverModelCatalog[i].uid === OPENROUTER_MODEL_UID) return serverModelCatalog[i].model || '';
    }
    return '';
  }
  function findCustomModel(uid) {
    var list = loadCustomModels();
    for (var i = 0; i < list.length; i++) { if (list[i].uid === uid) return list[i]; }
    return null;
  }
  function isCustomModelId(mid) {
    return typeof mid === 'string' && mid.indexOf(CUSTOM_MODEL_PREFIX) === 0;
  }
  function addReadAloudAction(row, content) {
    if (!row || row.querySelector('.ai-msg-act-read')) return;
    var button = el('button',{type:'button',class:'ai-msg-act ai-msg-act-read','aria-label':'朗读回复',text:'朗读'});
    button.addEventListener('click',function(event) {
      event.preventDefault(); event.stopPropagation();
      if (!S._voiceConversation) { notify('语音模块未加载，请重开小猫 AI 后重试'); return; }
      if (S._voiceConversation.isSpeaking()) S._voiceConversation.stopSpeech();
      else S._voiceConversation.speak(typeof content === 'function' ? content() : content,false);
    });
    row.appendChild(button);
    var bookmark = el('button',{type:'button',class:'ai-msg-act ai-msg-act-bookmark','aria-label':'收藏回复',text:'收藏'});
    bookmark.addEventListener('click',async function(event){
      event.preventDefault();event.stopPropagation();if(bookmark.disabled)return;
      var host=row.closest('.ai-msg'),message=host&&host._msgRef,identity=customModelIdentity(),life=S.lifecycleId,cid=S.conversationId;
      if(!message||message._pendingSync||!message.id&&!message.client_request_id||!cid){notify('请等待回复保存后再收藏；未保存的回复可先复制保留');return;}
      bookmark.disabled=true;
      try{var result=await apiRequest('POST','/chat/bookmarks',{conversation_id:cid,message_id:message.id,client_request_id:message.client_request_id});if(!customModelIdentityCurrent(identity)||life!==S.lifecycleId||!row.isConnected)return;if(!result.ok)throw Error(result.data&&result.data.error||result.error||'收藏失败，请重试');if(result.data.message_id)message.id=result.data.message_id;bookmark.textContent='已收藏';notify('已收藏到当前账号，可在历史会话中查看');}
      catch(error){if(customModelIdentityCurrent(identity)&&life===S.lifecycleId&&row.isConnected)notify(error.message);}
      finally{if(row.isConnected&&customModelIdentityCurrent(identity))bookmark.disabled=false;}
    });
    row.appendChild(bookmark);
  }
  function customModelDisplayName(mid) {
    if (!isCustomModelId(mid)) return '';
    var uid = mid.slice(CUSTOM_MODEL_PREFIX.length);
    var m = findCustomModel(uid);
    if (!m) return uid === OPENROUTER_MODEL_UID ? 'OpenRouter 免费模型 · 暂不可用' : '自定义模型';
    return (m.label || m.model || '自定义模型') + (m.providerLabel ? ' · ' + m.providerLabel : '');
  }
  // 解析自定义模型的选项值 → 配置对象（含 provider/base/api_key/model）
  function networkSettings() {
    return {networkMode:S.networkMode==='off'?'off':S.webSearchEnabled?'required':'auto'};
  }
  var modelCapabilityCache = new Map();
  // C-1：缓存键只拼密钥的哈希，不拼明文。FNV-1a 32 位 + 长度即可区分不同
  // 密钥（仅作缓存键标识，不作密码学用途）；空密钥返回 ''。
  function hashApiKeyForCache(key) {
    var s = String(key || '');
    if (!s) return '';
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
    return 'h' + (h >>> 0).toString(16) + ':' + s.length;
  }
  function capabilityKey(config) { return JSON.stringify([config.provider,config.base_url,config.model,config.model_uid||config.uid||'',config.config_revision||'',hashApiKeyForCache(config.api_key||'')]); }
  function resolveCustomModelConfig(mid) {
    if (!isCustomModelId(mid)) return null;
    var uid = mid.slice(CUSTOM_MODEL_PREFIX.length);
    var m = findCustomModel(uid);
    // 兜底：模型标识取服务端下发的目录（fetchServerCustomModels 已填充），未就绪时留空，
    // 由后端 resolveConfig 以自身 OPENROUTER_MODEL 为准补齐。
    if (!m && uid === OPENROUTER_MODEL_UID) m = {uid:uid,provider:'openrouter',model:(serverModelCatalog[0]&&serverModelCatalog[0].model)||'',base_url:'https://openrouter.ai/api/v1',server_managed:true,label:(serverModelCatalog[0]&&serverModelCatalog[0].label)||'OpenRouter 免费模型'};
    if (!m) return null;
    var p = null;
    for (var i = 0; i < CUSTOM_MODEL_PROVIDERS.length; i++) { if (CUSTOM_MODEL_PROVIDERS[i].key === m.provider) p = CUSTOM_MODEL_PROVIDERS[i]; }
    return {
      provider: m.provider,
      providerLabel: m.providerLabel || (p && p.label) || '自定义',
      api_key: undefined,
      model_uid: m.uid,
      config_revision: m.config_revision,
      server_managed: m.server_managed === true,
      model: String(m.model || (p && p.defaultModel) || ''),
      base_url: String(m.base_url || (p && p.base) || ''),
      reasoning_effort_supported: !!(modelCapabilityCache.get(capabilityKey({provider:m.provider,base_url:String(m.base_url || (p && p.base) || ''),model:String(m.model || (p && p.defaultModel) || ''),model_uid:m.uid,config_revision:m.config_revision})) || {}).reasoning
    };
  }

  // 初始化思考程度：localStorage > 默认值（后端配置在 applyConfigToUI 中再覆盖）
  //   注意：初始化只发生一次；后端配置到达后会通过 applyConfigToUI 显式赋值，
  //   不会被这里的旧默认值再次覆盖（applyConfigToUI 在每次 config 刷新时执行）。
  function resolveInitialThinkingMode() {
    try {
      var saved = localStorage.getItem('xtj_ai_thinking_mode');
      if (saved && ALLOWED_THINKING_MODES.indexOf(saved) >= 0) return saved;
    } catch (e) {}
    return DEFAULT_THINKING_MODE;
  }
  function resolveInitialModel() {
    try {
      // ★ 2026-11-22：xtj_ai_model 迁至按账号隔离的 scopedStorage；
      //   首次读取时把旧全局值迁移过来，避免老用户丢失模型选择、也避免切号残留。
      var saved = scopedStorageGet('xtj_ai_model');
      if (!saved) {
        try {
          var legacyModel = localStorage.getItem('xtj_ai_model');
          if (legacyModel) { saved = legacyModel; scopedStorageSet('xtj_ai_model', legacyModel); }
        } catch (eLegacyModel) {}
      }
      // ★ 2026-09-11 迁移：存量 localStorage 里可能是已下线的旧模型 ID
      //   （deepseek-v4-flash-vision-exp 等）。先归一化到当前 ID 再校验，
      //   否则老用户会被静默踢回默认模型、且旧值一直残留在存储里。
      if (saved) {
        var migrated = normalizeAiModelId(saved);
        if (migrated !== saved) {
          saved = migrated;
          try { scopedStorageSet('xtj_ai_model', migrated); } catch (eMig) {}
        }
      }
      if (saved && ALLOWED_AI_MODELS.indexOf(saved) >= 0) return saved;
      // 自定义第三方模型：校验该 uid 仍存在
      if (saved && isCustomModelId(saved)) {
        var uid = saved.slice(CUSTOM_MODEL_PREFIX.length);
        if (uid === OPENROUTER_MODEL_UID || findCustomModel(uid)) return saved;
      }
    } catch (e) {}
    return DEFAULT_AI_MODEL;
  }

  var S = {
    config: null,
    configFetchedAt: 0,
    conversationId: null,
    messages: [],
    oldestCursor: null,
    hasMore: false,
    sending: false,
    // ★ A-M1：访客预检窄窗口锁，只覆盖 ensureGuestAiMode() 的 await 期间。
    _sendPreflight: false,
    deletingConversations: new Set(),
    loading: false,
    loadingMore: false,
    // ★ A-L1：历史分页待处理标志。上翻时若正在加载，记下来等本页完成再补拉一次。
    _historyPagePending: false,
    thinkingMode: resolveInitialThinkingMode(),
    // Normal chat has a bounded, tool-aware middle gear.  It is intentionally
    // separate from deep research so the latter remains a dedicated flow.
    responseProfile: 'normal',
    // ★ P 新增: 深入研究专用思考程度(从后端 config 同步, 与普通聊天分开)
    deepThinkEffort: 'max',
    deepThinkEnabled: true,    // 后端 config.deep_think.enabled
    tavilyResearchEnabled: false, // 后端 config.tavily_research.enabled (Tavily Deep Research)
    // ★ M: 深入研究模式 toggle 状态
    //   开启后本会话所有消息走 Planner→Workers→Synthesizer 多 agent 流程
    //   持久化到 localStorage, 重开对话框后恢复
    deepThink: false,
    deepThinkJob: null,         // AbortController for current deep think request
    deepThinkProgressCard: null, // DOM node for progress card
    dtConversationId: null,      // 深入研究二级页面当前会话 ID（与普通聊天分开）
    active: false,
    rootEl: null,
    messagesEl: null,
    inputBarEl: null,
    inputEl: null,
    sendBtnEl: null,
    pauseBtnEl: null,
    bound: false,
    autoScrollPinned: true,
    viewportCleanup: null,
    thinkMenuController: null,
    keyboardResetTimer: null,
    avatarPopTimer: null,
    statusTimer: null,
    replyTimer: null,
    streamCleanup: null,
    abortController: null,
    clientRequestId: 0,
    currentStreamAborted: false,
    paused: false,
    activeRenderers: [],
    conversations: [],
    conversationsEl: null,
    showingHistory: false,
    headerButtonsCleanup: null,
    _currentReqId: null,
    _interruptChat: null,
    // ★ 2026-09-29（审计 S1）：本次发送产生的、服务端尚未收录的消息对象引用
    //   （userMsg / aiMsg）。首屏历史到达时靠它把"本地还没同步的轮次"保留下来，
    //   避免被 loadHistory 的整体覆盖抹掉。只在 S.messages 里仍然存在的才算数。
    _pendingLocalMsgs: [],
    // ★ 修复：深入研究二级页面独立请求 ID 通道，与普通聊天 _currentReqId 隔离，
    // 避免深页流式输出期间打开普通聊天发消息导致深页 SSE 被误判"被取代"而中断。
    _dtCurrentReqId: null,
    _dtSending: false,
    _dtSendSeq: 0,
    _dtClientRequestId: 0,
    _dtFetchTimeoutTimer: null,
    // ★ 修复：深入研究二级页面独立 AbortController，与普通聊天 S.abortController 隔离，
    // 避免深页关闭/超时误杀普通聊天正在进行的流式请求。
    _dtAbortController: null,
    _lastMsgDedupKey: '',
    _lastDtDedupKey: '',
    _lastConfigVersion: 0,
    serviceStatus: 'checking',
    serviceStatusDetail: '',
    resizeTimer: null,
    _configRefreshTimer: null,
    historyRequestId: 0,
    conversationRequestId: 0,
    lifecycleId: 0,
    // ★ 2026-09-13 修复（P-29）：depth 研究页此前与主聊天共用 lifecycleId，
    //   两边互相 ++ 导致对方的在途回调被判定为"过期"而静默丢弃——
    //   典型症状：主聊天发着消息时点开深研页，回来发现回复不写入 / 历史不刷新。
    //   这里给深研页独立计数器，两通道互不干扰。
    dtLifecycleId: 0,
    lastSendFingerprint: '',
    lastSendAt: 0,
    webSearchEnabled: false,
    networkMode: null,
    // ★ 工作模式（work_mode）：在当前对话框直接切换，AI 自主拆解任务并调用全部工具完成，
    //   输出"任务结果"而非研究报告（区别于深入研究 deep_think，那是独立二级页面出报告）。
    //   开启时同时继承原「思考Max」的长上下文特性（不自动压缩）。
    workMode: true,
    // ★ 思考Max（已并入工作模式，保留字段兼容旧数据/旧逻辑）
    thinkMax: true,
    // ★ 小猫AI dock 模式：作为移动端 dock 中间 tab 打开时置为 true，隐藏多余返回按钮
    _dockMode: false,
    // A tab switch only detaches the visual layer; the live stream keeps running.
    _tabHidden: false,
    _tabHiddenResearch: false,
    selectedModel: resolveInitialModel(),
    _userPickedThinkingMode: false,
    _userPickedModel: false,
    // AI 额度 / Pro（服务端权威；前端 20s 轮询 + done 事件即时刷新）
    quota: null,
    quotaFetchedAt: 0,
    // ★ 第二轮修复（额-3）：额度拉取失败标记。renderQuotaUI 没数据时
    //   用它区分“还在加载”与“拉取失败”，不再永远显示“加载中”。
    _quotaFetchFailed: false,
    _quotaTimer: null,
    _quotaInflight: null,
    _quotaInflightStartedAt: 0,
    _quotaSeq: 0
  };

  // ★ D-L2：配额缓存窗口统一常量 20000ms。三处原值：fetchAiQuota 内
  //   20000ms（inflight 复用/去重）与 15000ms（缓存直返）两档、轮询
  //   30000ms。取 20000ms 的理由：三处已有两处用它，只改动两处；轮询由
  //   30s 加密到 20s，额度显示最多滞后 20s、更及时，/quota 是轻量 GET；
  //   缓存窗口 15s→20s，与轮询周期对齐，轮询到达时缓存刚过期、恰好拉新。
  var AI_QUOTA_CACHE_MS = 20000;
  // ★ 2026-11-28 额度调整：占位/加载失败时的兜底值同步为新的双窗口默认
  //   免费 5h 1M / 周 10M；Pro 5h 10M / 周 100M（真实额度始终以服务端 RPC 为准）
  var FREE_TOKEN_DEFAULT = 1000000;
  var PRO_TOKEN_DEFAULT = 10000000;
  var FREE_SEARCH_DEFAULT = 10;

  function formatTokenCount(n) {
    var num = Number(n);
    if (num === Infinity || num === -Infinity) return '∞';
    n = Math.max(0, Math.floor(num || 0));
    if (n >= 1000000) {
      var m = n / 1000000;
      return (Math.round(m * 10) / 10) + 'M';
    }
    if (n >= 1000) {
      var k = n / 1000;
      return (k >= 100 ? Math.round(k) : (Math.round(k * 10) / 10)) + 'k';
    }
    return String(n);
  }

  function defaultQuotaShape() {
    return {
      ok: true,
      plan: 'free',
      is_pro: false,
      tokens_used: 0,
      tokens_limit: FREE_TOKEN_DEFAULT,
      tokens_remaining: FREE_TOKEN_DEFAULT,
      tokens_percent: 0,
      search_used: 0,
      search_limit: FREE_SEARCH_DEFAULT,
      search_remaining: FREE_SEARCH_DEFAULT,
      search_unlimited: false,
      can_chat: true,
      can_search: true
    };
  }

  function proCeremonyStorageKey() {
    var uid = '';
    try {
      var u = window.currentUser;
      if (u) uid = String(u.id || u.user_id || u.uid || '');
    } catch (e) {}
    if (!uid) {
      try { uid = String(localStorage.getItem('xtj_user_id') || localStorage.getItem('xtj_user') || ''); } catch (e2) {}
    }
    return 'xtj_ai_pro_ceremony_seen:' + (uid || 'anon');
  }

  function hasSeenProCeremony() {
    try { return localStorage.getItem(proCeremonyStorageKey()) === '1'; } catch (e) { return false; }
  }

  function markProCeremonySeen() {
    try { localStorage.setItem(proCeremonyStorageKey(), '1'); } catch (e) {}
  }

  function clearProCeremonySeen() {
    try { localStorage.removeItem(proCeremonyStorageKey()); } catch (e) {}
  }

  function playProActivatedCeremony(quota) {
    try {
      var old = document.getElementById('aiProActivateOverlay');
      if (old && old.parentNode) old.parentNode.removeChild(old);
    } catch (e0) {}

    var overlay = document.createElement('div');
    overlay.id = 'aiProActivateOverlay';
    overlay.className = 'ai-pro-activate-overlay';
    overlay.setAttribute('role', 'status');
    overlay.setAttribute('aria-live', 'polite');

    var descText = '额度已刷新，可立即使用';
    if (quota) {
      var d5hRaw = quota.window_5h_limit != null ? quota.window_5h_limit : quota.tokens_limit;
      var d5hLim = Number(d5hRaw);
      var d5hUnlim = d5hLim === -1;
      var dWkRaw = quota.window_week_limit != null ? quota.window_week_limit : (d5hUnlim ? -1 : (d5hLim || PRO_TOKEN_DEFAULT) * 10);
      var dWkLim = Number(dWkRaw);
      var dWkUnlim = dWkLim === -1;
      var dSearchUnlim = quota.search_unlimited === true || Number(quota.search_limit) < 0;
      var dSearchLimit = Number(quota.search_limit);
      var tokSummary = (d5hUnlim && dWkUnlim)
        ? 'Token 无限'
        : ('5h ' + (d5hUnlim ? '无限' : formatTokenCount(d5hLim || PRO_TOKEN_DEFAULT)) + ' · 周 ' + (dWkUnlim ? '无限' : formatTokenCount(dWkLim || (PRO_TOKEN_DEFAULT * 10))));
      descText = tokSummary + (dSearchUnlim ? ' · 无限搜索' : (' · 搜索 ' + Math.max(0, dSearchLimit) + ' 次/日'));
    }

    var quotaLine = '';
    if (quota) {
      var tokLim = Number(quota.window_5h_limit != null ? quota.window_5h_limit : quota.tokens_limit);
      var tokUnlim = tokLim === -1;
      var limit = tokUnlim ? -1 : (tokLim || PRO_TOKEN_DEFAULT);
      var used = Number(quota.window_5h_used != null ? quota.window_5h_used : quota.tokens_used) || 0;
      var remain = tokUnlim ? -1 : Math.max(0, limit - used);
      quotaLine = tokUnlim
        ? '本窗口已用 ' + formatTokenCount(used) + ' · 无限额度'
        : '5 小时可用 ' + formatTokenCount(remain) + ' / ' + formatTokenCount(limit);
    }

    overlay.innerHTML =
      '<div class="ai-pro-activate-card">' +
        '<div class="ai-pro-activate-check" aria-hidden="true">' +
          '<svg viewBox="0 0 48 48" width="48" height="48">' +
            '<circle class="ai-pro-activate-ring" cx="24" cy="24" r="20" fill="none"/>' +
            '<path class="ai-pro-activate-tick" d="M15 24.5l6 6 12-13" fill="none"/>' +
          '</svg>' +
        '</div>' +
        '<div class="ai-pro-activate-badge">PRO</div>' +
        '<div class="ai-pro-activate-title">开通成功</div>' +
        '<div class="ai-pro-activate-desc"></div>' +
        (quotaLine ? '<div class="ai-pro-activate-quota" id="aiProActivateQuotaLine"></div>' : '') +
      '</div>';
    var descEl = overlay.querySelector('.ai-pro-activate-desc');
    if (descEl) descEl.textContent = descText;
    var line = overlay.querySelector('#aiProActivateQuotaLine');
    if (line) line.textContent = quotaLine;
    document.body.appendChild(overlay);

    try { void overlay.offsetWidth; } catch (e1) {}
    requestAnimationFrame(function() {
      overlay.classList.add('is-visible');
    });

    try {
      var card = document.getElementById('aiQuotaCard');
      if (card) {
        card.classList.remove('ai-quota-just-pro');
        void card.offsetWidth;
        card.classList.add('ai-quota-just-pro');
        setTimeout(function() {
          try { card.classList.remove('ai-quota-just-pro'); } catch (e2) {}
        }, 1600);
      }
      var fill = document.getElementById('aiQuotaBarFill');
      if (fill) {
        fill.classList.add('ai-quota-fill-boost');
        setTimeout(function() {
          try { fill.classList.remove('ai-quota-fill-boost'); } catch (e3) {}
        }, 1200);
      }
    } catch (e4) {}

    setTimeout(function() {
      try {
        overlay.classList.remove('is-visible');
        overlay.classList.add('is-leaving');
      } catch (e5) {}
      setTimeout(function() {
        try { if (overlay.parentNode) overlay.parentNode.removeChild(overlay); } catch (e6) {}
      }, 380);
    }, 2200);
  }

  function applyQuota(quota, opts) {
    opts = opts || {};
    if (!quota || typeof quota !== 'object') return S.quota;
    // S.quota === null 表示「还没拉过额度」，不能当成免费→Pro
    var hadPriorQuota = S.quota != null;
    var wasPro = !!(S.quota && S.quota.is_pro);
    // ★ 第二轮修复（额-4）：多个来源（/quota、SSE done、429 报错、深研、
    //   邀请码）轮流写 S.quota，形状不一。旧写法 Object.assign(默认, 新)
    //   会把新来源没带的字段洗回默认值（0/100k/1M），“无限”被有限覆盖。
    //   改为 默认 → 旧值 → 新值 三层合并，新来源缺失的字段沿用旧值；
    //   新来源显式 null/undefined 的字段不参与合并。
    var _prevQuota = S.quota;
    var _mergedQuota = Object.assign(defaultQuotaShape(), _prevQuota || {});
    Object.keys(quota).forEach(function(k) { if (quota[k] !== null && quota[k] !== undefined) _mergedQuota[k] = quota[k]; });
    ['exhausted_window', 'window_5h_reset_at', 'window_week_reset_at'].forEach(function(k) {
      if (Object.prototype.hasOwnProperty.call(quota, k) && quota[k] === null) _mergedQuota[k] = null;
    });
    if (quota.window_5h_used != null && quota.tokens_used == null) _mergedQuota.tokens_used = quota.window_5h_used;
    if (quota.window_5h_limit != null && quota.tokens_limit == null) _mergedQuota.tokens_limit = quota.window_5h_limit;
    if (quota.can_chat === true && !quota.exhausted_window) _mergedQuota.exhausted_window = null;
    S._quotaSeq = (S._quotaSeq || 0) + 1;
    S.quota = _mergedQuota;
    S.quotaFetchedAt = Date.now();
    S._quotaFetchFailed = false;
    // ★ 修复: 轮询/刷新拉到的新额度若显示搜索已不可用（search_remaining<=0 且非无限），
    //   自动关闭搜索开关（覆盖「原本已开启、额度刚耗尽」的场景），并同步持久化；
    //   随后 S._renderQuotaUI 会以关闭后的状态刷新 UI。避免带着超限开关继续触发第三方搜索。
    if (S.webSearchEnabled && searchQuotaExhausted(S.quota)) {
      S.webSearchEnabled = false;
      try { localStorage.setItem('xtj_ai_web_search', 'false'); } catch (eLS) {}
      notify('网页搜索次数已达上限，已为你关闭搜索');
    }
    var nowPro = !!S.quota.is_pro;
    try {
      if (typeof window.dispatchEvent === 'function') {
        window.dispatchEvent(new CustomEvent('xtj-ai-quota', { detail: S.quota }));
      }
    } catch (e) {}
    if (typeof S._renderQuotaUI === 'function') {
      try { S._renderQuotaUI(); } catch (e2) {}
    }

    // Pro 掉级：清标记，下次真正再开通还能播一次
    if (hadPriorQuota && wasPro && !nowPro) {
      clearProCeremonySeen();
    }

    // 只在真正「开通当下」播一次：
    // 1) 邀请码激活 forceCeremony
    // 2) 本会话内已知 free → pro
    // 首次打开网页拉到已是 Pro：只记状态，绝不弹窗
    if (nowPro && !hadPriorQuota) {
      markProCeremonySeen();
    } else if (nowPro && (opts.forceCeremony || (hadPriorQuota && !wasPro))) {
      if (opts.forceCeremony || !hasSeenProCeremony()) {
        playProActivatedCeremony(S.quota);
        markProCeremonySeen();
        if (!opts.skipRefetch) {
          setTimeout(function() { fetchAiQuota(true); }, 80);
        }
      }
    }
    return S.quota;
  }

  async function fetchAiQuota(force) {
    
    if (!force && S.quota && (Date.now() - S.quotaFetchedAt) < AI_QUOTA_CACHE_MS && S._quotaInflight) {
      return S._quotaInflight;
    }
    if (!force && S.quota && (Date.now() - S.quotaFetchedAt) < AI_QUOTA_CACHE_MS) {
      return S.quota;
    }
    if (!force && S._quotaInflight && (Date.now() - S._quotaInflightStartedAt) < AI_QUOTA_CACHE_MS) return S._quotaInflight;
    S._quotaInflightStartedAt = Date.now();
    var reqSeq = (S._quotaSeq = (S._quotaSeq || 0) + 1);
    var quotaOwner = customModelIdentity();
    var inflight = (async function() {
      try {
        var r = await apiRequest('GET', '/quota');
        if (!customModelIdentityCurrent(quotaOwner)) return null;
        // 若请求在途期间已有更新的额度落袋（例如 SSE done 刚回传扣费后额度或新的强制刷新），
        // 丢弃本次旧快照，避免把已扣减的新额度回滚成旧值。
        if (reqSeq < (S._quotaSeq || 0)) return S.quota;
        var payload = r && r.data ? r.data : null;
        if (r && r.ok && payload && payload.quota) {
          applyQuota(payload.quota);
          if (payload.features) {
            // 双窗口额度优先；legacy 日额度仅作兜底（值更小，不能覆盖 5h 新默认）
            if (payload.features.free_tokens_5h) FREE_TOKEN_DEFAULT = payload.features.free_tokens_5h;
            else if (payload.features.free_tokens_daily) FREE_TOKEN_DEFAULT = payload.features.free_tokens_daily;
            if (payload.features.pro_tokens_5h) PRO_TOKEN_DEFAULT = payload.features.pro_tokens_5h;
            else if (payload.features.pro_tokens_daily) PRO_TOKEN_DEFAULT = payload.features.pro_tokens_daily;
            if (payload.features.free_search_daily != null) FREE_SEARCH_DEFAULT = payload.features.free_search_daily;
          }
          return S.quota;
        }
        // ★ 第二轮修复（额-3）：服务端没给可用额度（401/503/空响应）也要
        //   记失败，面板不再永远停在“加载中”。
        S._quotaFetchFailed = true;
        if (typeof S._renderQuotaUI === 'function') { try { S._renderQuotaUI(); } catch (_) {} }
      } catch (e) {
        if (!customModelIdentityCurrent(quotaOwner) || reqSeq < (S._quotaSeq || 0)) return S.quota;
        // ★ 第二轮修复（额-3）：网络/请求异常同样记失败。
        S._quotaFetchFailed = true;
        if (typeof S._renderQuotaUI === 'function') { try { S._renderQuotaUI(); } catch (_) {} }
        try { if (AI_DEBUG) console.warn('[AI] quota fetch failed', e); } catch (e2) {}
      } finally {
        if (S._quotaInflight === inflight) { S._quotaInflight = null; S._quotaInflightStartedAt = 0; }
      }
      return S.quota;
    })();
    S._quotaInflight = inflight;
    return S._quotaInflight;
  }

  function startQuotaPolling() {
    stopQuotaPolling();
    fetchAiQuota(false);
    S._quotaTimer = setInterval(function() {
      if (!S.active) return;
      fetchAiQuota(false);
    }, AI_QUOTA_CACHE_MS);
  }

  function stopQuotaPolling() {
    if (S._quotaTimer) {
      try { clearInterval(S._quotaTimer); } catch (e) {}
      S._quotaTimer = null;
    }
  }

  // ★ D-M4：三个轮询定时器（状态 60s、配置 5 分钟、配额 30s）统一启停。
  //   切 tab 时 S.active 仍为 true，配额回调的 `if (!S.active) return`
  //   拦不住、状态/配置回调根本没有守卫，所以 hide 时必须直接停掉，
  //   restore 时重建。流式请求本身不受影响（只停轮询，流继续跑）。
  function startAiPollTimers() {
    if (S.statusTimer) {
      try { clearInterval(S.statusTimer); } catch (e) {}
    }
    S.statusTimer = setInterval(updateAiStatus, 60000);
    if (S._configRefreshTimer) { try { clearInterval(S._configRefreshTimer); } catch (e) {} }
    S._configRefreshTimer = setInterval(function() { ensureConfig().then(applyConfigToUI).catch(function(){}); }, CONFIG_REFRESH_INTERVAL);
    startQuotaPolling();
  }

  function stopAiPollTimers() {
    stopQuotaPolling();
    if (S.statusTimer) {
      try { clearInterval(S.statusTimer); } catch (e) {}
      S.statusTimer = null;
    }
    if (S._configRefreshTimer) {
      try { clearInterval(S._configRefreshTimer); } catch (e) {}
      S._configRefreshTimer = null;
    }
  }

  function isSearchUnlimited(q) {
    return !!(q && (q.search_unlimited === true || Number(q.search_limit) < 0));
  }

  // 搜索额度是否已耗尽：仅当额度信息存在且非无限时判断（can_search===false 或 search_remaining<=0）
  function searchQuotaExhausted(q) {
    if (!q || isSearchUnlimited(q)) return false;
    if (q.can_search === false) return true;
    if (typeof q.search_remaining === 'number' && q.search_remaining <= 0) return true;
    return false;
  }

  function canSendWithQuota(opts) {
    opts = opts || {};
    var q = S.quota;
    // BYOK 自定义模型（非 server_managed）自带 API Key，不消耗本站 token 额度，
    // 平台额度耗尽时不应被 token 拦截；仅本站联网搜索仍需校验搜索次数。
    var skipTokenCheck = opts.skipTokenCheck === true;
    // 访客没有账号额度；是否放行由 ensureUserAuthOrNotify 按后台开关决定。
    
    if (!q) {
      // 额度信息缺失（拉取失败/未完成）：开启搜索时一律不放行，避免绕过第三方搜索次数限制
      if (S.webSearchEnabled) {
        return { ok: false, reason: 'quota_unavailable', message: '额度信息暂不可用，请稍后重试或刷新页面' };
      }
      return { ok: true };
    }
    // tokens_limit === -1 表示无限额度（与 search 一致）。此时服务端把
    // tokens_remaining 置为 -1，旧判断 `tokens_remaining <= 0` 会把「无限」误判为
    // 「已用完」而拦截，导致兑换无限额邀请码后仍提示额度不足。改为以 can_chat 为主，
    // 仅在非无限时再判 remaining<=0。
    var _tokUnlimited = q.tokens_unlimited === true || Number(q.tokens_limit) === -1;
    var _weekUnlimited = _tokUnlimited || Number(q.window_week_limit) === -1 || q.window_week_remaining === -1;
    // skipTokenCheck：BYOK 自带 Key 的模型跳过 token 额度拦截（含 week 窗口）；
    // 同时把 exhausted_window==='week' 收进 !_weekUnlimited 保护内，避免无限额度被误拦。
    if (!skipTokenCheck && (!_weekUnlimited && (q.exhausted_window === 'week' || (typeof q.window_week_remaining === 'number' && q.window_week_remaining <= 0)))) { return { ok: false, reason: 'token_limit_week', message: '本周 AI 额度已用完（周一 00:00 重置），开通 Pro 可获得 10 倍额度' }; } if (!skipTokenCheck && (q.can_chat === false || (!_tokUnlimited && typeof q.tokens_remaining === 'number' && q.tokens_remaining <= 0))) { var _cd = ''; if (q.window_5h_reset_at) { var _diffMs = Math.max(0, new Date(q.window_5h_reset_at).getTime() - Date.now()); var _mins = Math.ceil(_diffMs / 60000); if (_mins > 0) { var _h = Math.floor(_mins / 60), _m = _mins % 60; _cd = _h > 0 ? (_m > 0 ? _h + ' 小时 ' + _m + ' 分钟' : _h + ' 小时') : (_m + ' 分钟'); } } return { ok: false, reason: 'token_limit_5h', message: _cd ? '5 小时 AI 额度已用完（约 ' + _cd + ' 后恢复），开通 Pro 可获得 10 倍额度' : '5 小时 AI 额度已用完，开通 Pro 可获得 10 倍额度' }; }
    if (S.webSearchEnabled && searchQuotaExhausted(q)) {
      return { ok: false, reason: 'search_limit', message: '今日网页搜索次数已达上限，开通 Pro 可无限搜索' };
    }
    return { ok: true };
  }

  function getAiStatusText() {
    if (S.serviceStatus === 'ready') return '在线';
    if (S.serviceStatus === 'degraded') return '服务暂不可用';
    if (S.serviceStatus === 'offline') return '服务离线';
    return '正在检查服务…';
  }

  function updateAiStatus() {
    var el = document.getElementById('aiChatHeaderStatus');
    if (el) el.textContent = getAiStatusText();
  }

  function prefersReducedMotion() {
    try { return document.documentElement.getAttribute('data-xtj-motion') === 'off' || !!(window.matchMedia && window.matchMedia(REDUCED_MOTION_QUERY).matches); }
    catch (e) { return false; }
  }

  function el(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      for (var k in attrs) {
        if (!Object.prototype.hasOwnProperty.call(attrs, k)) continue;
        var v = attrs[k];
        if (v === undefined || v === null) continue;
        if (k === 'class') node.className = v;
        else if (k === 'text') node.textContent = v;
        else if (k === 'html') node.textContent = v; // ★ 安全: 禁用 innerHTML, 改用 textContent
        else if (k === 'style') node.style.cssText = v;
        else if (k.indexOf('on') === 0) node.addEventListener(k.slice(2).toLowerCase(), v);
        else node.setAttribute(k, v);
      }
    }
    if (children !== undefined && children !== null) {
      if (typeof children === 'string') node.textContent = children;
      else if (Array.isArray(children)) {
        children.forEach(function(c) {
          if (!c) return;
          node.appendChild(typeof c === 'string' ? document.createTextNode(c) : c);
        });
      }
    }
    return node;
  }

  // ★★★ 2026-09-15 新增（P1-7「点击下载按钮没有真正下载」核心修复）：
  //   症状（用户截图实证）：AI 生成的 HTML/PDF/data 文件，卡片上点"⬇ 下载"
  //   完全没有反应，文件没有下载下来。
  //   根因：后端把文件编码为 `data:text/html;base64,...` 形式的 data URL，
  //   前端 `<a href="data:..." download="xxx.html">`。而 **Chromium 出于安全
  //   限制会忽略 href 为 data: / 跨源 URL 上的 download 属性** —— 浏览器不会
  //   下载，而是尝试直接导航打开该 data: URL；若导航被拦截（iframe/CSP/沙箱），
  //   表现就是"点了没反应"。
  //   修复：拦截点击，把 data URL 解码成 Blob，用同源 blob: URL 触发下载，
  //   下载结束（或超时 30s）后 revoke 释放内存。对非 data: 的普通 URL
  //   （如后端签发的同源下载链接）保留原生行为，不做干预。
  function triggerFileDownload(href, filename) {
    var url = String(href || '');
    if (!url) return false;
    // 仅接管 data: URL；http(s)/blob: 交给浏览器原生处理
    if (url.indexOf('data:') !== 0) return false;
    try {
      var commaIdx = url.indexOf(',');
      if (commaIdx < 0) return false;
      var meta = url.slice(5, commaIdx);        // 例如 "text/html;base64"
      var payload = url.slice(commaIdx + 1);
      var isBase64 = /;base64/i.test(meta);
      var mime = meta.replace(/;base64/i, '') || 'application/octet-stream';
      var bytes;
      if (isBase64) {
        var bin = atob(payload);
        bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      } else {
        // 非 base64 形式：percent-encoding 解码后按 UTF-8 编码
        var text = decodeURIComponent(payload);
        bytes = new TextEncoder().encode(text);
      }
      // ★ 关键：用 blob: URL 替换 data: URL，规避 Chromium 对 data: 的 download 限制
      var blobUrl = URL.createObjectURL(new Blob([bytes], { type: mime }));
      var a = document.createElement('a');
      a.href = blobUrl;
      a.download = String(filename || 'download');
      a.rel = 'noopener';
      a.style.display = 'none';
      document.body.appendChild(a);
      a.click();
      // 释放：立即 revoke 会让部分浏览器来不及读取，延迟 30s 稳妥回收
      setTimeout(function() {
        try { URL.revokeObjectURL(blobUrl); } catch (e) {}
        try { if (a.parentNode) a.parentNode.removeChild(a); } catch (e) {}
      }, 30000);
      return true;
    } catch (eDl) {
      try { console.warn('[AI-DOWNLOAD] blob download failed, fallback:', eDl && eDl.message); } catch (e) {}
      return false;
    }
  }

  /**
   * 构造一个"可靠的"文件下载链接元素。
   * - data: URL → 绑定 click 处理器转 Blob 下载（见 triggerFileDownload）
   * - 其他 URL → 原生 <a download> 行为
   * 所有 generate_pdf / make_file / 图片下载卡片统一走此函数，避免各处重复实现。
   */
  function buildDownloadLink(dataUrl, filename, linkText) {
    // ★ 2026-09-26（审计 AI 前端 P2-8）：先做协议白名单。原实现只拦 data:，
    //   当 data_url 为 `javascript:` 时 <a download> 的 download 属性不生效、
    //   点击即执行脚本。这里仅放行 http/https/blob/data: 与站内相对路径，
    //   其余一律降级为不可点击的纯文本。
    var rawUrl = String(dataUrl == null ? '' : dataUrl).trim();
    var urlOk = /^(https?:|blob:|data:)/i.test(rawUrl)
      || (/^\.\.?\//.test(rawUrl))
      || (/^\//.test(rawUrl) && !/^\/\//.test(rawUrl));
    if (!urlOk) {
      return el('span', { class: 'ai-tool-card-link is-disabled', text: (linkText || ('⬇ 下载 ' + filename)) + '（链接不可用）' });
    }
    var a = el('a', {
      class: 'ai-tool-card-link',
      href: rawUrl,
      download: String(filename),
      text: linkText || ('⬇ 下载 ' + filename)
    });
    a.addEventListener('click', function(ev) {
      // 仅拦截 data: URL；其余保持默认跳转/下载
      if (String(a.getAttribute('href') || '').indexOf('data:') === 0) {
        var ok = triggerFileDownload(a.getAttribute('href'), filename);
        if (ok) {
          ev.preventDefault();
          ev.stopPropagation();
        }
        // ok=false 时走浏览器默认行为（导航打开），至少不会完全无响应
      }
    });
    return a;
  }

  /**
   * ★ 2026-09-26（审计 AI 前端 P1-2）：SVG 白名单重建。
   * 只保留图表实际用到的元素与呈现属性，丢弃全部 on* 事件与 href/xlink:href；
   * 解析失败或结果为空串时返回 ''（调用方不渲染）。相比正则黑名单，白名单不会
   * 因为"漏了一条规则"而被绕过。
   */
  var SVG_ALLOWED_TAGS = {
    svg: 1, g: 1, rect: 1, circle: 1, ellipse: 1, line: 1, polyline: 1, polygon: 1,
    path: 1, text: 1, tspan: 1, title: 1, desc: 1, defs: 1,
    linearGradient: 1, radialGradient: 1, stop: 1, clipPath: 1
  };
  var SVG_ALLOWED_ATTRS = {
    xmlns: 1, viewBox: 1, width: 1, height: 1, x: 1, y: 1, x1: 1, y1: 1, x2: 1, y2: 1,
    cx: 1, cy: 1, r: 1, rx: 1, ry: 1, d: 1, points: 1, transform: 1, id: 1, class: 1,
    fill: 1, 'fill-opacity': 1, 'fill-rule': 1, stroke: 1, 'stroke-width': 1,
    'stroke-dasharray': 1, 'stroke-linecap': 1, 'stroke-linejoin': 1, 'stroke-opacity': 1,
    opacity: 1, 'font-size': 1, 'font-family': 1, 'font-weight': 1, 'font-style': 1,
    'text-anchor': 1, 'dominant-baseline': 1, dx: 1, dy: 1, offset: 1,
    'stop-color': 1, 'stop-opacity': 1, gradientUnits: 1, gradientTransform: 1,
    'clip-path': 1, 'stroke-miterlimit': 1
  };
  function sanitizeSvgMarkup(svgText) {
    var raw = String(svgText || '').trim();
    if (!raw || raw.length > 200000) return '';
    try {
      var doc = new DOMParser().parseFromString(raw, 'image/svg+xml');
      if (!doc || !doc.documentElement) return '';
      if (doc.getElementsByTagName('parsererror').length) return '';
      var root = doc.documentElement;
      if (!root || String(root.nodeName).toLowerCase() !== 'svg') return '';
      var out = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      copySvgNode(root, out);
      return out.outerHTML;
    } catch (e) {
      return '';
    }
  }
  function copySvgNode(src, dest) {
    var tag = String(src.nodeName || '').toLowerCase();
    if (!SVG_ALLOWED_TAGS[tag]) return;
    // 属性白名单：只复制呈现类属性，任何 on* 与 href/xlink:href 一律丢弃
    for (var i = 0; i < src.attributes.length; i++) {
      var attr = src.attributes[i];
      var name = String(attr.name || '');
      var lower = name.toLowerCase();
      if (lower.indexOf('on') === 0) continue;
      if (lower === 'href' || lower === 'xlink:href' || lower.indexOf('href') >= 0) continue;
      if (lower.indexOf('style') === 0) continue;
      if (!SVG_ALLOWED_ATTRS[name] && !SVG_ALLOWED_ATTRS[lower]) continue;
      var val = String(attr.value == null ? '' : attr.value);
      // 属性值兜底：拒绝可执行的伪协议（白名单属性里理论上不会出现，纵深防御）
      if (/javascript:|vbscript:/i.test(val)) continue;
      try { dest.setAttribute(name, val); } catch (eA) {}
    }
    var kids = src.childNodes || [];
    for (var k = 0; k < kids.length; k++) {
      var child = kids[k];
      if (child.nodeType === 3) {
        var textNode = document.createTextNode(String(child.nodeValue || ''));
        dest.appendChild(textNode);
      } else if (child.nodeType === 1) {
        var childTag = String(child.nodeName || '').toLowerCase();
        if (!SVG_ALLOWED_TAGS[childTag]) continue;
        var childEl = document.createElementNS('http://www.w3.org/2000/svg', childTag);
        copySvgNode(child, childEl);
        dest.appendChild(childEl);
      }
    }
  }

  function notify(msg, type, duration) {
    try {
      if (typeof window.showToast === 'function') { window.showToast(msg, type || 'info', duration); return; }
      if (typeof window.showNotify === 'function') { window.showNotify(msg, type); return; }
    } catch (e) {}
  }

  function fmtTime(iso) {
    if (!iso) return '';
    try {
      var d = window.safeParseDate(iso);
      if (isNaN(d.getTime())) return '';
      return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    } catch (e) {
      return '';
    }
  }

  var _copyMenuActive = null;
  var _menuAbort = null; // ★ U3: 管理复制菜单的 document 监听器

  function closeCopyMenu() {
    if (_copyMenuActive) {
      try {
        if (_copyMenuActive.parentNode) _copyMenuActive.parentNode.removeChild(_copyMenuActive);
      } catch (e) {}
      _copyMenuActive = null;
    }
    // ★ U3: 关闭菜单时立即取消 pending 的 document 监听器, 避免累积
    if (_menuAbort) {
      try { _menuAbort.abort(); } catch (e) {}
      _menuAbort = null;
    }
  }

  // 清理模型 reasoning 内容里常见的整段括号包裹，提升可读性
  function paintReasoningHtml(node, text) {
    if (!node) return;
    var clean = cleanReasoningText(text);
    if (!clean) { node.textContent = ''; return; }
    try { node.innerHTML = renderMarkdown(clean); }
    catch (ePaint) { node.textContent = clean; }
  }

  function normalizeReasoningLayout(txt) {
    var source = String(txt || '').replace(/\r\n/g, '\n');
    var parts = source.split(/(```[\s\S]*?```)/g);
    var blockStart = /^(?:[-*]\s|\d+\.\s|>\s?|#{1,6}\s|\|)/;
    var cjk = /[\u3400-\u9fff\uf900-\ufaff]/;
    return parts.map(function(part, idx) {
      if (idx % 2 === 1) return part;
      return part
        .replace(/[ \t]+\n/g, '\n')
        .replace(/\n{3,}/g, '\n\n')
        .replace(/([^\n])\n(?!\n)/g, function(match, prev, offset, str) {
          var rest = str.slice(offset + match.length);
          if (blockStart.test(rest)) return match;
          var next = rest.charAt(0);
          if (cjk.test(prev) && cjk.test(next)) return prev;
          return prev + ' ';
        });
    }).join('');
  }

  function cleanReasoningText(txt) {
    if (!txt) return '';
    var stripped = String(txt).split('\n').map(function(line) {
      var trimmed = line.trim();
      if (!trimmed) return line;
      // 仅当整段以 ( 开头、以 ) 结尾时去掉最外层括号
      if (trimmed.charAt(0) === '(' && trimmed.charAt(trimmed.length - 1) === ')') {
        return trimmed.slice(1, -1);
      }
      return line;
    }).join('\n');
    return normalizeReasoningLayout(stripped);
  }

  // 简单 Markdown → HTML 渲染
  function escapeAttr(val) {
    if (!val) return '';
    return String(val).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  // Search results are supplied by the server, but are still untrusted data.
  // Keep navigation on web URLs only; never let a malformed result become a
  // javascript:, data:, blob:, or relative navigation target.
  function safeSearchUrl(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    if (!/^https?:\/\//i.test(raw)) return '';
    try {
      var parsed = new URL(raw, window.location.origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return parsed.href;
    } catch (e) {
      return '';
    }
  }

  // ★ 2026-09-28（方案 D「来源可信度」）：从 URL 提取域名用于来源条目展示。
  //   ChatGPT 的搜索卡片会显示 favicon + 域名，这是"结果可信"的关键视觉线索。
  //   这里只取域名文字，**不引入任何外部 favicon 请求**（避免第三方追踪与额外失败点）。
  //   URL 非法时返回空串，调用方据此决定是否渲染域名位。
  function safeSearchHost(value) {
    var raw = String(value || '').trim();
    if (!raw) return '';
    try {
      var parsed = new URL(raw, window.location.origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
      return (parsed.hostname || '').replace(/^www\./i, '');
    } catch (e) {
      return '';
    }
  }

  /**
   * 对话内「已联网」状态：纯文字元信息（不要胶囊/边框）。
   * opts: { count, query, results, expired, statusText, simple }
   * - simple: 仅状态文案（搜索中/内置搜索等），不可展开
   */
  function buildSearchStatusBar(opts) {
    opts = opts || {};
    var expired = !!opts.expired;
    var bar = el('div', { class: 'ai-search-status' + (expired ? ' expired' : '') });
    var head = el('div', { class: 'ai-search-status-head' });
    var count = typeof opts.count === 'number' ? opts.count : 0;
    var labelText = opts.statusText;
    if (!labelText) {
      if (count > 0) labelText = '已联网搜索 · ' + count + ' 条';
      else labelText = '联网完成';
      if (expired) labelText += '（过期）';
    }
    head.appendChild(el('span', { class: 'ai-search-status-label', text: labelText }));
    bar.appendChild(head);

    if (opts.simple) return bar;

    var queryStr = String(opts.query || '').trim();
    var results = Array.isArray(opts.results) ? opts.results : [];
    var canExpand = !expired && (results.length > 0 || !!queryStr);
    if (!canExpand) return bar;

    var toggleBtn = el('span', { class: 'ai-search-toggle', text: '展开' });
    head.appendChild(document.createTextNode(' · '));
    head.appendChild(toggleBtn);
    var detail = el('div', { class: 'ai-search-detail', hidden: true });
    if (queryStr) {
      detail.appendChild(el('div', { class: 'ai-search-detail-query', text: '搜索：' + queryStr }));
    }
    for (var i = 0; i < results.length; i++) {
      var r = results[i] || {};
      var item = el('div', { class: 'ai-search-detail-item' });
      var href = safeSearchUrl(r.url) || '#';
      item.appendChild(el('a', {
        class: 'ai-search-detail-title',
        href: href,
        target: '_blank',
        rel: 'noopener noreferrer',
        text: r.title || '无标题'
      }));
      if (r.snippet) {
        item.appendChild(el('div', {
          class: 'ai-search-detail-snippet',
          text: String(r.snippet).slice(0, 200)
        }));
      }
      // ★ 2026-09-28（方案 D）：域名前置（与 tool_result 分支同一套来源展示逻辑）
      var host1 = safeSearchHost(r.url);
      var meta = [host1, r.source, r.published_at].filter(function(v) { return !!v; }).join(' · ');
      if (meta) item.appendChild(el('div', { class: 'ai-search-detail-source', text: meta }));
      detail.appendChild(item);
    }
    bar.appendChild(detail);
    bar.style.cursor = 'pointer';
    bar.addEventListener('click', function(ev) {
      if (ev && ev.target && (ev.target.tagName === 'A' ||
          (ev.target.classList && ev.target.classList.contains('ai-search-detail-title')))) return;
      var open = bar.classList.toggle('is-open');
      if (open) detail.removeAttribute('hidden');
      else detail.setAttribute('hidden', '');
      try { toggleBtn.textContent = open ? '收起' : '展开'; } catch (eT) {}
    });
    return bar;
  }

  /** 就地替换已有搜索条（保留 DOM 位置） */

  /**
   * 搜索状态收敛（★ 2026-09-13 修复"已搜完仍显示正在搜索中"）。
   *
   * 问题：搜索状态条只写入"联网中…/正在搜索"，而 `done` 事件从不处理它，
   * 工具轮结束后也不会切换状态 → 状态条永久停留在"正在搜索中"，动画一直闪。
   *
   * 策略（用户确认：保留显示，仅修正状态）：
   * - 已完成的搜索条：把 running 态清掉、切到静默完成态（不再有动画），保留在会话里。
   * - 未完成的（仍 running，说明这一轮没搜出结果或被中断）：切到"联网结束"。
   * 统一入口，供 done / 工具轮完成 / error / 中断 各路径调用。
   */
  function settleSearchStatus(node, opts) {
    if (!node) return;
    opts = opts || {};
    // ★★★ 2026-09-15 修复（P0-2「工具已返回结果，动画仍一直转」）：
    //   原实现 `node.querySelector('.ai-search-status')` **只取第一个**匹配节点。
    //   而实际渲染中会先后插入多个状态容器：
    //     search_status / multi_agent / search_supplement（行号会随文件增长过期，不再标注）
    //   —— 各自 replaceChild 时只处理自己那一个节点，于是同一气泡内可能
    //   同时存在 2~3 个 .ai-search-status，旧逻辑只收敛第一个，
    //   剩下的永久停留在"联网中…/正在搜索"，动画无限闪烁。
    //   修复：改用 querySelectorAll 遍历收敛**全部**状态条；
    //   同时把 .ai-search-supplement 纳入同一收敛口径（此前它只在 done 被
    //   remove()，与"保留显示"语义冲突，且工具轮结束后同样会残留动画）。
    var bars = node.querySelectorAll('.ai-search-status, .ai-search-supplement');
    for (var bi = 0; bi < bars.length; bi++) {
      settleOneStatusBar(bars[bi], opts);
    }
  }

  /** 收敛单个状态条：清掉 running 态、改写为终态文案、停止动画。 */
  function settleOneStatusBar(bar, opts) {
    if (!bar) return;
    opts = opts || {};
    var label = bar.querySelector('.ai-search-status-label');
    var curText = label ? String(label.textContent || '') : '';
    // ★ 早退条件修正：原逻辑只判断 is-settled 就 return，导致
    //   「已加 is-settled 但 is-running 仍残留」的节点被永久跳过。
    //   改为：仅在"已终结 且 不含 is-running"时才跳过。
    var alreadySettled = bar.classList.contains('is-settled') && !bar.classList.contains('is-running');
    if (alreadySettled) return;
    var isPending = /中|正在|搜索中|联网中|使用中/.test(curText) || !curText;
    if (isPending) {
      var fail = opts.failed === true;
      var text = fail ? (opts.failText || '联网失败') : (opts.doneText || '联网完成');
      if (label) label.textContent = text;
    }
    bar.classList.add('is-settled');
    bar.classList.remove('is-running');
  }

  function isSupportedAiFile(file) {
    if (!file) return false;
    // ★ 全格式支持：任意文件都可上传（图片直传视觉模型/OCR，PDF/DOCX/XLSX/TXT
    // 经服务端解析器提取文字，其余二进制文件回退 UTF-8 文本探测并说明）。
    var name = String(file.name || '').trim();
    return name.length > 0 && name !== 'blob';
  }

  // ★ 2026-09-29：单文件上限 7MB → 50MB（用户要求）。base64 膨胀 4/3 后约 67MB，
  //   后端 express.json 全局上限已同步放宽到 80mb（server.js）。
  var AI_FILE_MAX_BYTES = 50 * 1024 * 1024;

  // 部分系统不上报 MIME（type 为空）：按扩展名推断，保证后端解析器能正确识别
  function mimeFromFilename(name) {
    var n = String(name || '').toLowerCase();
    if (/\.pdf$/i.test(n)) return 'application/pdf';
    if (/\.docx$/i.test(n)) return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (/\.xlsx$/i.test(n)) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    if (/\.(txt|md|log|srt|vtt)$/i.test(n)) return 'text/plain';
    if (/\.csv$/i.test(n)) return 'text/csv';
    if (/\.json$/i.test(n)) return 'application/json';
    if (/\.(png|jpg|jpeg|gif|webp|bmp|ico|avif|svg)$/i.test(n)) {
      var ext = n.match(/\.([a-z0-9]+)$/i)[1];
      return ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp', ico: 'image/x-icon', avif: 'image/avif', svg: 'image/svg+xml' })[ext] || 'image/png';
    }
    return '';
  }

  // C-9：扩展名之外再核对 file.type。类型与扩展名期望的 MIME 明显不符时
  // 跳过官方 Files API 上传，回落本地文本解析——不阻止用户发送。
  // 不做魔数检测；不上报 MIME 的系统（type 为空）、查不到期望 MIME 的
  // 扩展名、通用 octet-stream 一律放行；csv 认常见的厂商别名。
  var AI_FILE_MIME_ALIASES = { 'text/csv': ['text/csv', 'application/csv', 'application/vnd.ms-excel'] };
  function aiFileMimeMatchesExt(name, type) {
    var t = String(type || '').toLowerCase().split(';')[0].trim();
    if (!t) return true;
    var expected = mimeFromFilename(name);
    if (!expected) return true;
    if (t === expected || t === 'application/octet-stream') return true;
    var aliases = AI_FILE_MIME_ALIASES[expected] || [];
    return aliases.indexOf(t) >= 0;
  }

  function aiAttachmentBytes(file) {
    if (file && typeof file.size === 'number' && Number.isFinite(file.size) && file.size >= 0) return file.size;
    var data = String(file && file.dataUrl || ''), comma = data.indexOf(',');
    if (comma >= 0 && /;base64$/i.test(data.slice(0, comma))) {
      return Math.max(0, Math.floor((data.length - comma - 1) * 3 / 4) - (data.endsWith('==') ? 2 : data.endsWith('=') ? 1 : 0));
    }
    return Math.ceil(data.length * 3 / 4);
  }

  function normalizeAiAttachmentFile(file) {
    if (!file) return null;
    var type = String(file.type || '');
    var name = String(file.name || '').trim();
    if (!name || name === 'blob' || name === 'image') {
      var ext = 'bin';
      if (type.indexOf('image/') === 0) {
        ext = (type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace('svg+xml', 'svg');
      } else if (/\.pdf$/i.test(name)) {
        ext = 'pdf';
      } else {
        ext = (type.split('/')[1] || 'bin').split(';')[0] || 'bin';
      }
      name = 'paste-' + Date.now() + '.' + ext;
      try {
        return new File([file], name, { type: type || 'application/octet-stream', lastModified: Date.now() });
      } catch (e) {
        return file;
      }
    }
    return file;
  }

  function collectAiAttachmentFiles(fileList) {
    var files = [];
    if (!fileList || !fileList.length) return files;
    for (var i = 0; i < fileList.length; i++) {
      if (isSupportedAiFile(fileList[i])) files.push(fileList[i]);
    }
    return files;
  }

  function extractClipboardAiFiles(clipboardData) {
    if (!clipboardData) return [];
    var files = [];
    var items = clipboardData.items;
    if (items && items.length) {
      for (var i = 0; i < items.length; i++) {
        var item = items[i];
        if (!item || item.kind !== 'file') continue;
        var asFile = item.getAsFile && item.getAsFile();
        // Clipboard screenshots often only advertise image/* on the item.
        if (asFile && (isSupportedAiFile(asFile) || String(item.type || '').indexOf('image/') === 0)) files.push(asFile);
      }
    }
    // Items and files describe the same clipboard payload; do not add it twice.
    return files.length ? files : collectAiAttachmentFiles(clipboardData.files);
  }

  function dataTransferHasFiles(e) {
    var types = e && e.dataTransfer && e.dataTransfer.types;
    if (!types) return false;
    if (typeof types.contains === 'function') return types.contains('Files');
    for (var i = 0; i < types.length; i++) {
      if (types[i] === 'Files') return true;
    }
    return false;
  }

  /**
   * Shared file-preview loader for normal chat + deep-think composers.
   * onLoaded({ name, type, dataUrl }) is called after FileReader finishes.
   */
  function readAiAttachmentFile(rawFile, onLoaded, opts) {
    opts = opts || {};
    var file = normalizeAiAttachmentFile(rawFile);
    if (!file) return false;
    if (!isSupportedAiFile(file) && String(file.type || '').indexOf('image/') !== 0) {
      notify(opts.rejectMsg || '不支持该文件');
      return false;
    }
    if (file.size > AI_FILE_MAX_BYTES) {
      notify(opts.sizeMsg || '文件不能超过 50MB');
      return false;
    }
    var reader = new FileReader();
    reader.onload = function(e) {
      try {
        onLoaded({ name: file.name, type: file.type || mimeFromFilename(file.name) || 'application/octet-stream', dataUrl: e.target.result, size: file.size });
      } catch (err) {}
    };
    reader.onerror = function() {
      if (opts.isCurrent && !opts.isCurrent()) return;
      notify('读取文件失败，请重试');
      if (typeof opts.onError === 'function') opts.onError();
    };
    reader.readAsDataURL(file);
    return true;
  }

  function renderAiFilePreview(filePreview, fileData, onRemove) {
    if (!filePreview || !fileData) return;
    filePreview.innerHTML = '';
    var thumb = String(fileData.type || '').indexOf('image/') === 0
      ? el('img', { src: fileData.dataUrl, alt: '', class: 'ai-file-thumb' })
      : el('div', { class: 'ai-file-icon' }, '📄');
    var sizeLabel = Math.ceil(aiAttachmentBytes(fileData) / 1024);
    var info = el('span', { class: 'ai-file-info', text: fileData.name + ' (' + sizeLabel + 'KB)' });
    var removeBtn = el('button', { type: 'button', class: 'ai-file-remove', 'aria-label': '移除附件 ' + fileData.name }, '×');
    removeBtn.addEventListener('click', function() {
      if (typeof onRemove === 'function') onRemove();
    });
    filePreview.appendChild(thumb);
    filePreview.appendChild(info);
    filePreview.appendChild(removeBtn);
    filePreview.style.display = 'flex';
  }

  function bindAiComposerPasteDrop(targets, onFiles) {
    var list = (Array.isArray(targets) ? targets : [targets]).filter(Boolean);
    var handledPasteEvents = new WeakSet();
    var dragDepth = 0;
    var dropHost = null;
    var cleanups = [];
    for (var t = 0; t < list.length; t++) {
      if (list[t] && list[t].classList && (
        list[t].classList.contains('ai-chat-input-bar') ||
        list[t].classList.contains('dt-input-bar') ||
        list[t].classList.contains('dt-input-area') ||
        list[t].classList.contains('dt-composer')
      )) {
        dropHost = list[t];
        break;
      }
    }
    if (!dropHost) {
      for (var u = 0; u < list.length; u++) {
        if (list[u]) { dropHost = list[u]; break; }
      }
    }

    function setDropActive(on) {
      if (!dropHost) return;
      if (on) dropHost.classList.add('is-file-dragover');
      else dropHost.classList.remove('is-file-dragover');
    }

    function onPaste(e) {
      if (e.defaultPrevented || handledPasteEvents.has(e)) return;
      var files = extractClipboardAiFiles(e.clipboardData || window.clipboardData);
      if (!files.length) return;
      handledPasteEvents.add(e);
      e.preventDefault();
      onFiles(files);
    }

    function onDragEnter(e) {
      if (!dataTransferHasFiles(e)) return;
      e.preventDefault();
      dragDepth++;
      setDropActive(true);
    }
    function onDragOver(e) {
      if (!dataTransferHasFiles(e)) return;
      e.preventDefault();
      try { e.dataTransfer.dropEffect = 'copy'; } catch (err) {}
      setDropActive(true);
    }
    function onDragLeave(e) {
      e.preventDefault();
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setDropActive(false);
    }
    function onDrop(e) {
      if (!dataTransferHasFiles(e)) return;
      e.preventDefault();
      dragDepth = 0;
      setDropActive(false);
      var files = collectAiAttachmentFiles(e.dataTransfer && e.dataTransfer.files);
      if (files.length) onFiles(files);
      else notify('请拖入图片或支持的文件');
    }
    function onDragEnd() {
      dragDepth = 0;
      setDropActive(false);
    }

    list.forEach(function(node) {
      if (!node || !node.addEventListener) return;
      node.addEventListener('paste', onPaste);
      cleanups.push(function() { node.removeEventListener('paste', onPaste); });
    });

    if (dropHost) {
      dropHost.addEventListener('dragenter', onDragEnter);
      dropHost.addEventListener('dragover', onDragOver);
      dropHost.addEventListener('dragleave', onDragLeave);
      dropHost.addEventListener('drop', onDrop);
      dropHost.addEventListener('dragend', onDragEnd);
      cleanups.push(function() {
        dropHost.removeEventListener('dragenter', onDragEnter);
        dropHost.removeEventListener('dragover', onDragOver);
        dropHost.removeEventListener('dragleave', onDragLeave);
        dropHost.removeEventListener('drop', onDrop);
        dropHost.removeEventListener('dragend', onDragEnd);
        setDropActive(false);
      });
    }

    return function cleanupAiComposerPasteDrop() {
      cleanups.forEach(function(fn) { try { fn(); } catch (e) {} });
      cleanups = [];
    };
  }

  // 仅解码本文件 escapeHtml/escapeAttr 会引入的五个实体（用于显示场景还原，
  // 不引入任意实体解码，避免二次注入面）。
  function aiDecodeHtmlEntities(str) {
    return String(str == null ? '' : str)
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&#x27;/g, "'");
  }

  function renderMarkdown(txt, streaming) {
    if (!txt) return '';
    var s = String(txt);
    // ★ 先提取代码块，避免重复转义
    var codeBlocks = [];
    function escapeCode(code) {
      return code.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    }
    // ★ 2026-09-22 流式容错：未闭合的代码围栏也必须按代码块渲染。
    //   旧实现只匹配**已闭合**的 ```…```，流式中途（模型刚吐出 ```js\n
    //   还没给结尾围栏）整块匹配不上，于是裸反引号被当作普通正文转义后
    //   直接显示给用户 —— 屏幕上先闪出一串 ```，等闭合围栏到达的瞬间又
    //   整块突变（跳）成 <pre> 代码块。这就是"闪一下 / 跳一下"的直接来源。
    //   现在：先处理已闭合的，再单独兜住"只有开头围栏"的尾部残余。
    s = s.replace(/```(\w*)\n([\s\S]*?)```/g, function(m, lang, code) {
      var idx = codeBlocks.length;
      // 代码块只转义一次
      codeBlocks.push('<pre><code>' + escapeCode(code) + '</code></pre>');
      return '\x00XCB' + idx + '\x00';
    });
    // 未闭合围栏：到字符串末尾仍未出现结束 ```（流式进行中的常态）。
    // 用 [\s\S]*$ 兜住尾部，同样渲染为代码块 —— 闭合到来时只是内容增长，
    // 不会发生"裸文本 → 代码块"的形态突变。
    s = s.replace(/```(\w*)\n([\s\S]*)$/, function(m, lang, code) {
      var idx = codeBlocks.length;
      codeBlocks.push('<pre><code>' + escapeCode(code.replace(/\n$/, '')) + '</code></pre>');
      return '\x00XCB' + idx + '\x00';
    });
    // Some providers flatten Markdown blocks into one line. Repair only clear
    // block boundaries; fenced and inline code keep their literal contents.
    var inlineCode = [];
    s = s.replace(/`[^`\n]*`/g, function(code) { inlineCode.push(code); return '\x00XIC' + (inlineCode.length - 1) + '\x00'; });
    s = s.replace(/([^\n])[ \t]+(#{1,6})[ \t]+/g, '$1\n\n$2 ');
    s = s.replace(/[^\n]+/g, function(line) {
      if (!/\|[ \t]*:?-{3,}:?[ \t]*\|/.test(line) || !/\|[ \t]+\|/.test(line)) return line;
      var firstPipe = line.indexOf('|'), prefix = line.slice(0, firstPipe).trim();
      var lastPipe = line.lastIndexOf('|'), suffix = line.slice(lastPipe + 1).trim();
      var rows = line.slice(firstPipe, lastPipe + 1).split(/\|[ \t]+\|/);
      var separatorIndex = rows.findIndex(function(row) { return /^\s*\|?[ \t]*:?-{3,}:?(?:[ \t]*\|[ \t]*:?-{3,}:?)+[ \t]*\|?\s*$/.test(row); });
      if (separatorIndex !== 1 || rows.length < 3) return line;
      return (prefix ? prefix + '\n\n' : '\n\n') + rows.map(function(row) { return '|' + row.trim().replace(/^\|/, '').replace(/\|$/, '') + '|'; }).join('\n') + '\n\n' + suffix;
    });
    s = s.replace(/\x00XIC(\d+)\x00/g, function(_, index) { return inlineCode[Number(index)] || ''; });
    // ★ 普通正文：HTML 转义
    s = s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
    var renderedInlineCode = [];
    s = s.replace(/`([^`]+)`/g, function(_, codeInner) {
      var idx = renderedInlineCode.length;
      renderedInlineCode.push('<code>' + codeInner + '</code>');
      return '\x00XRC' + idx + '\x00';
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    s = s.replace(/\*([^*]+)\*/g, '<em>$1</em>');
    // 图片: 只允许 data:image/ 协议
    s = s.replace(/!\[([^\]]*)\]\(data:image\/([^;]+);base64,([^)]+)\)/g, function(m, alt, ext, b64) {
      return '<img src="data:image/' + escapeAttr(ext) + ';base64,' + escapeAttr(b64) + '" alt="' + escapeAttr(aiDecodeHtmlEntities(alt)) + '" class="ai-uploaded-image" loading="lazy" style="max-width:100%;max-height:300px;border-radius:8px;margin:4px 0;">';
    });
    // 链接: 使用 DOM API 防 XSS, 白名单协议: http:, https:, mailto:
    // ★ 安全: 用 new URL() 解析协议而非字符串前缀匹配。前缀匹配会被
    //   实体编码 (如 java&#x09;script:) 或协议混淆 (如 https://x@javascript:)
    //   绕过,交给浏览器解析后可能执行。URL 解析后浏览器会对协议做
    //   规范化,这里再校验最终协议,双重防护。
    s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, function(m, label, href) {
      // ★ 修复：正文先整体 HTML 转义（&→&amp;），此处提取到的 href 含实体，
      // 若直接赋给 a.href（DOM 属性赋值不做实体解码），带 & 查询参数会被
      // 请求为 ...&amp;b=2 而损坏。赋前先还原实体。
      var cleanHref = aiDecodeHtmlEntities(String(href).trim());
      var protocolOk = false;
      try {
        var baseOrigin = (window.location && window.location.origin && window.location.origin !== 'null') ? window.location.origin : 'https://xtj.local';
        var parsedUrl = new URL(cleanHref, baseOrigin);
        var proto = String(parsedUrl.protocol || '').toLowerCase();
        protocolOk = (proto === 'http:' || proto === 'https:' || proto === 'mailto:');
      } catch (_) { protocolOk = false; }
      if (!protocolOk) {
        if (cleanHref.toLowerCase().indexOf('data:') === 0) return '<span class="ai-file-link" title="' + escapeAttr(aiDecodeHtmlEntities(label)) + '">' + escapeHtml(aiDecodeHtmlEntities(label)) + '</span>';
        return '<span class="ai-blocked-link" title="' + escapeAttr(aiDecodeHtmlEntities(label)) + '">' + escapeHtml(aiDecodeHtmlEntities(label)) + '</span>';
      }
      var a = document.createElement('a');
      a.href = cleanHref;
      a.target = '_blank';
      a.rel = 'noopener';
      a.textContent = aiDecodeHtmlEntities(label);
      return a.outerHTML;
    });
    s = s.replace(/\x00XRC(\d+)\x00/g, function(_, idx) { return renderedInlineCode[Number(idx)] || ''; });
    s = s.replace(/^###### (.+)$/gm, '<h6>$1</h6>');
    s = s.replace(/^##### (.+)$/gm, '<h5>$1</h5>');
    s = s.replace(/^#### (.+)$/gm, '<h4>$1</h4>');
    s = s.replace(/^### (.+)$/gm, '<h3>$1</h3>');
    s = s.replace(/^## (.+)$/gm, '<h2>$1</h2>');
    s = s.replace(/^# (.+)$/gm, '<h1>$1</h1>');
    // Blockquotes: the text is already HTML-escaped, so a quote marker is "&gt;".
    // Adjacent quote lines merge into one block; before this rule "> text" showed literally.
    s = s.replace(/^&gt;[ \t]?(.+)$/gm, '<blockquote>$1</blockquote>');
    s = s.replace(/<\/blockquote>\n<blockquote>/g, '<br>');
    // Markdown tables: convert only blocks with a real separator row. The
    // text has already been HTML-escaped above, so cell contents are safe to
    // place in the generated table markup.
    s = s.replace(/(?:^|\n)((?:\s*\|?[^\n]*\|[^\n]*(?:\n|$)){2,})/g, function (whole, block) {
      var lines = block.trim().split(/\n/).map(function (line) { return line.trim(); });
      if (lines.length < 2) return whole;
      var separator = /^\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)+\|?$/;
      if (!separator.test(lines[1])) return whole;
      function cells(line) {
        var value = line.replace(/^\|\s*/, '').replace(/\s*\|$/, '');
        return value.split('|').map(function (cell) { return cell.trim(); });
      }
      var header = cells(lines[0]);
      var rows = lines.slice(2).map(cells);
      var html = '<table><thead><tr>' + header.map(function (cell) { return '<th>' + cell + '</th>'; }).join('') + '</tr></thead>';
      if (rows.length) {
        html += '<tbody>' + rows.map(function (row) {
          return '<tr>' + header.map(function (_, index) { return '<td>' + (row[index] || '') + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody>';
      }
      return (whole.charAt(0) === '\n' ? '\n' : '') + html + '</table>\n';
    });
    s = s.replace(/^- (.+)$/gm, '<li class="ul-item">$1</li>');
    s = s.replace(/(<li class="ul-item">.*<\/li>(?:\n+(?=<li class="ul-item">)|\n)?)+/g, function(m) {
      return '<ul>' + m.replace(/ class="ul-item"/g, '').replace(/\n+/g, '') + '</ul>';
    });
    s = s.replace(/^\d+\. (.+)$/gm, '<li class="ol-item">$1</li>');
    s = s.replace(/(<li class="ol-item">.*<\/li>(?:\n+(?=<li class="ol-item">)|\n)?)+/g, function(m) {
      return '<ol>' + m.replace(/ class="ol-item"/g, '').replace(/\n+/g, '') + '</ol>';
    });
    // ★ 恢复代码块
    s = s.replace(/\x00XCB(\d+)\x00/g, function(m, idx) { return codeBlocks[parseInt(idx)] || ''; });
    // Parse only the already-escaped markup. Paragraph boundaries belong to
    // layout, rather than extra <br> rows around headings, lists and code.
    var holder = document.createElement('div'); holder.innerHTML = s;
    var output = document.createElement('div'), paragraph = document.createElement('p');
    function flushParagraph() {
      while (paragraph.firstChild && (paragraph.firstChild.nodeName === 'BR' ||
        (paragraph.firstChild.nodeType === 3 && !paragraph.firstChild.data.trim()))) paragraph.firstChild.remove();
      while (paragraph.lastChild && (paragraph.lastChild.nodeName === 'BR' ||
        (paragraph.lastChild.nodeType === 3 && !paragraph.lastChild.data.trim()))) paragraph.lastChild.remove();
      if (paragraph.childNodes.length) output.appendChild(paragraph);
      paragraph = document.createElement('p');
    }
    Array.from(holder.childNodes).forEach(function(node) {
      if (node.nodeType === 1 && /^(H[1-6]|UL|OL|TABLE|PRE|BLOCKQUOTE|HR)$/.test(node.nodeName)) {
        flushParagraph(); output.appendChild(node); return;
      }
      if (node.nodeType !== 3) { paragraph.appendChild(node); return; }
      node.data.split(/(\n[ \t]*\n+)/).forEach(function(part) {
        if (/^\n[ \t]*\n/.test(part)) { flushParagraph(); return; }
        part.split('\n').forEach(function(line, index) {
          if (index && paragraph.childNodes.length) paragraph.appendChild(document.createElement('br'));
          if (line && (line.trim() || paragraph.childNodes.length)) paragraph.appendChild(document.createTextNode(line));
        });
      });
    });
    flushParagraph();
    return output.innerHTML;
  }

  function setupBubbleCopy(bubbleEl, containerEl) {
    if (!bubbleEl || !bubbleEl.parentNode) return;
    var _longPressTimer = null;
    var _longPressStarted = false;
    // L10 修复：原文为 UTF-8 被按 GBK 解读产生的乱码注释，恢复正确文案
    // ★ U3: AbortController 管理所有监听器，移除时统一清理
    var _bubbleAbort = new AbortController();

    function getBubbleText() {
      return (bubbleEl.textContent || '').trim();
    }

    function showCopyMenu(ev) {
      if (_copyMenuActive && _copyMenuActive.isConnected) return;
      if (_copyMenuActive && !_copyMenuActive.isConnected) _copyMenuActive = null;
      ev.preventDefault();
      ev.stopPropagation();
      var text = getBubbleText();
      var host = bubbleEl.closest && bubbleEl.closest('.ai-msg.assistant');
      if (!text && !host) return;
      closeCopyMenu();
      var rect = bubbleEl.getBoundingClientRect();
      var menu = el('div', { class: 'ai-copy-menu', role: 'dialog', 'aria-label': '回复操作' });
      var panel = el('div', { class: 'ai-reply-menu-panel' });
      var grid = el('div', { class: 'ai-reply-menu-grid' });
      var icons = {
        copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
        read: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10v4a2 2 0 0 0 2 2h2l5 4V4L8 8H6a2 2 0 0 0-2 2z"/><path d="M16 9a4 4 0 0 1 0 6"/></svg>',
        bookmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M7 4h10a1 1 0 0 1 1 1v15l-6-3.5L6 20V5a1 1 0 0 1 1-1z"/></svg>',
        share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 16V4"/><path d="M8 8l4-4 4 4"/><path d="M5 14v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4"/></svg>',
        regen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2 5.3"/><path d="M20 5v6h-6"/></svg>'
      };
      function addAction(id, label, className, run) {
        var button = el('button', { type: 'button', class: 'ai-reply-menu-item' + (className ? ' ' + className : ''), 'data-ai-action': id });
        var icon = el('span', { class: 'ai-reply-menu-icon', 'aria-hidden': 'true' });
        icon.innerHTML = icons[id] || '';
        button.appendChild(icon);
        button.appendChild(el('span', { class: 'ai-reply-menu-label', text: label }));
        button.addEventListener('click', function(ce) {
          ce.preventDefault();
          ce.stopPropagation();
          closeCopyMenu();
          run();
        });
        grid.appendChild(button);
      }
      if (text) addAction('copy', '复制', 'ai-copy-btn', function() { doCopy(text); });
      if (host && text) {
        addAction('read', '朗读', 'ai-msg-act-read', function() {
          if (!S._voiceConversation) { notify('语音模块未加载，请重开小猫 AI 后重试'); return; }
          if (S._voiceConversation.isSpeaking()) S._voiceConversation.stopSpeech();
          else S._voiceConversation.speak(text, false);
        });
        addAction('bookmark', '收藏', 'ai-msg-act-bookmark', function() {
          var message = host._msgRef, identity = customModelIdentity(), life = S.lifecycleId, cid = S.conversationId;
          if (!message || message._pendingSync || !message.id && !message.client_request_id || !cid) { notify('请等待回复保存后再收藏；未保存的回复可先复制保留'); return; }
          apiRequest('POST', '/chat/bookmarks', { conversation_id: cid, message_id: message.id, client_request_id: message.client_request_id }).then(function(result) {
            if (!customModelIdentityCurrent(identity) || life !== S.lifecycleId) return;
            if (!result.ok) throw Error(result.data && result.data.error || result.error || '收藏失败，请重试');
            if (result.data && result.data.message_id) message.id = result.data.message_id;
            notify('已收藏到当前账号，可在历史会话中查看');
          }).catch(function(error) {
            if (customModelIdentityCurrent(identity) && life === S.lifecycleId) notify(error.message || '收藏失败，请重试');
          });
        });
        if (typeof navigator !== 'undefined' && navigator.share) {
          addAction('share', '分享', 'ai-msg-act-share', function() {
            navigator.share({ title: (S.config && S.config.name) || AI_DISPLAY_NAME + '的回复', text: text }).catch(function(err) { handleShareError(err, text); });
          });
        }
        addAction('regen', '重新生成', 'ai-msg-act-regen', function() {
          triggerRegenerate(containerEl, host._msgRef);
        });
      }
      if (!grid.childNodes.length) return;
      panel.appendChild(grid);
      menu.appendChild(panel);
      document.body.appendChild(menu);
      _copyMenuActive = menu;
      menu._aiCopyOwner = bubbleEl;
      // ★★★ 2026-09-15 修复（P1-8「复制按钮飘到上面/位置错乱」）：
      //   症状（用户截图实证）：AI 回复完成后，那个"复制"浮层出现在消息气泡
      //   **上方的顶部区域**，而不是手指长按的位置附近。
      //   根因：`position: fixed` 菜单使用 `getBoundingClientRect()` 的视口坐标
      //   定位（这一步是对的），但**菜单创建后没有任何"跟随/失效"机制**：
      //   ① 用户长按后页面一旦滚动（或键盘弹出、视口尺寸变化），气泡位置改变，
      //      菜单却停在原地 → 视觉上就"飘"到了别处（常见于移动端长按后滚动）；
      //   ② 长按期间 pointermove 取消逻辑不完整时，菜单会在滚动后残留。
      //      实测表现：气泡已滚到下方，菜单仍停留在滚动前的顶部坐标。
      //   修复：菜单创建后监听 scroll / resize / 视口变化，任一发生即关闭菜单；
      //   同时在定位时对 left 做上下界约束，避免小视口下溢出到屏幕外。
      var menuRect = menu.getBoundingClientRect();
      var left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - menuRect.width - 8));
      var top = rect.top - menuRect.height - 8;
      if (top < 8) {
        menu.classList.add('is-below');
        top = rect.bottom + 8;
      }
      var maxTop = window.innerHeight - menuRect.height - 8;
      top = Math.min(Math.max(8, top), Math.max(8, maxTop));
      menu.style.left = left + 'px';
      menu.style.top = top + 'px';
      var tipX = (ev && ev.clientX) || (rect.left + 24);
      menu.style.setProperty('--ai-tip-x', Math.min(Math.max(18, tipX - left), Math.max(18, menuRect.width - 18)) + 'px');
      // ★ U3: 用 AbortController 关闭旧的 document 监听器
      if (_menuAbort) { try { _menuAbort.abort(); } catch (e) {} }
      _menuAbort = new AbortController();
      var currentAbort = _menuAbort;
      var _menuSig = _menuAbort.signal;
      // 滚动/缩放即关闭：菜单是"瞬时操作入口"，不应在页面变动后残留错位
      var _onMenuViewportChange = function() {
        if (currentAbort && !currentAbort.signal.aborted) closeCopyMenu();
      };
      window.addEventListener('scroll', _onMenuViewportChange, { signal: _menuSig, passive: true, capture: true });
      window.addEventListener('resize', _onMenuViewportChange, { signal: _menuSig, passive: true });
      document.addEventListener('keydown', function(keyEvent) {
        if (keyEvent.key === 'Escape') closeCopyMenu();
      }, { signal: _menuSig });
      if (window.visualViewport) {
        try { window.visualViewport.addEventListener('resize', _onMenuViewportChange, { signal: _menuSig }); } catch (e) {}
        try { window.visualViewport.addEventListener('scroll', _onMenuViewportChange, { signal: _menuSig, passive: true }); } catch (e) {}
      }
      setTimeout(function() {
        if (!currentAbort || currentAbort.signal.aborted) return;
        document.addEventListener('click', function onDoc(ce2) {
          if (!menu.contains(ce2.target) && ce2.target !== bubbleEl) {
            closeCopyMenu();
          }
        }, { signal: _menuSig });
      }, 0);
    }

    function startLongPress(ev) {
      if (ev.pointerType === 'touch' || ev.pointerType === 'pen') {
        _longPressStarted = false;
        _longPressTimer = setTimeout(function() {
          _longPressStarted = true;
          showCopyMenu(ev);
        }, 500);
      }
    }

    function cancelLongPress(ev) {
      if (_longPressTimer) {
        clearTimeout(_longPressTimer);
        _longPressTimer = null;
      }
      if (ev && ev.pointerType !== 'touch' && ev.pointerType !== 'pen') return;
      if (_longPressStarted) {
        ev && ev.preventDefault();
        _longPressStarted = false;
      }
    }

    // ★ U3: 所有事件监听统一通过 AbortController 管理
    bubbleEl.addEventListener('pointerdown', startLongPress, { signal: _bubbleAbort.signal });
    bubbleEl.addEventListener('pointerup', cancelLongPress, { signal: _bubbleAbort.signal });
    bubbleEl.addEventListener('pointercancel', cancelLongPress, { signal: _bubbleAbort.signal });
    bubbleEl.addEventListener('pointermove', function(ev) {
      if (_longPressTimer && ev.pointerType === 'touch') {
        clearTimeout(_longPressTimer);
        _longPressTimer = null;
      }
    }, { signal: _bubbleAbort.signal });
    bubbleEl.addEventListener('contextmenu', function(ev) {
      var text = getBubbleText();
      if (text) showCopyMenu(ev);
    }, { signal: _bubbleAbort.signal });

    // 暴露 cleanup 钩子供软删除时调用
    bubbleEl._aiCleanupBubble = function() {
      try { _bubbleAbort.abort(); } catch (e) {}
      if (_copyMenuActive && _copyMenuActive._aiCopyOwner === bubbleEl) closeCopyMenu();
      if (_longPressTimer) { try { clearTimeout(_longPressTimer); } catch (e) {} }
    };
    bubbleEl._aiRestoreBubble = function() {
      if (_bubbleAbort.signal.aborted) setupBubbleCopy(bubbleEl, containerEl);
    };
  }

  // ★ 2026-09-13 修复（P-23）：分享失败此前被 .catch(function(){}) 完全静默吞掉，
  //   用户点「分享」后若失败（权限被拒 / 不支持该内容类型 / 非用户取消的真实错误），
  //   界面毫无反应，只能反复点击。此处区分两类情况：
  //   - AbortError：用户在系统面板里主动取消 —— 不做任何提示（属正常交互）；
  //   - 其他错误：明确提示并提供降级（复制到剪贴板），保证用户目标能达成。
  function handleShareError(err, text) {
    var name = (err && err.name) || '';
    if (name === 'AbortError' || /abort|cancel/i.test(String((err && err.message) || ''))) return;
    try {
      var msg = '分享失败';
      if (name === 'NotAllowedError') msg = '分享被系统拒绝（可能未授予权限）';
      else if (name === 'TypeError') msg = '当前内容不支持分享';
      else if (err && err.message) msg = '分享失败: ' + err.message;
      notify(msg + '，已为你复制到剪贴板');
    } catch (e) {}
    try { doCopy(text); } catch (e) {}
  }

  function doCopy(text) {
    if (!text) return;
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(function() {
          try { notify('已复制'); } catch (e) {}
        }).catch(function() {
          fallbackCopy(text);
        });
      } else {
        fallbackCopy(text);
      }
    } catch (e) {
      fallbackCopy(text);
    }
  }

  function fallbackCopy(text) {
    try {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
      try { notify('已复制'); } catch (e) {}
    } catch (e) {
      try { notify('复制失败，请手动选择文本'); } catch (e2) {}
    }
  }

  function getAiRoot() {
    return S.rootEl || document.getElementById('aiChatRoot');
  }

  function updateRootVar(name, value) {
    var root = getAiRoot();
    if (root) root.style.setProperty(name, value);
  }

  function clearReplyTimer() {
    if (!S.replyTimer) return;
    try { clearTimeout(S.replyTimer); } catch (e) {}
    S.replyTimer = null;
  }

  function clearStreamCleanup() {
    if (!S.streamCleanup) return;
    try { S.streamCleanup(); } catch (e) {}
    S.streamCleanup = null;
  }

  function triggerAvatarPop() {
    var root = getAiRoot();
    if (!root) return;
    root.classList.remove('ai-avatar-pop');
    try { void root.offsetWidth; } catch (e) {}
    root.classList.add('ai-avatar-pop');
    if (S.avatarPopTimer) {
      try { clearTimeout(S.avatarPopTimer); } catch (e2) {}
    }
    S.avatarPopTimer = setTimeout(function() {
      var root2 = getAiRoot();
      if (root2) root2.classList.remove('ai-avatar-pop');
      S.avatarPopTimer = null;
    }, 240);
  }

  function setAiRootState(state) {
    var root = getAiRoot();
    if (!root) return;
    root.classList.remove('ai-idle', 'ai-thinking', 'ai-replying');
    root.classList.add(state || 'ai-idle');
    syncStudyUi();
    if (state === 'ai-replying') triggerAvatarPop();
  }

  function buildCatAvatarMarkup(extraClass) {
    return (
      '<span class="ai-cat-avatar' + (extraClass ? ' ' + extraClass : '') + '" aria-hidden="true">' +
        '<span class="ai-cat-aura"></span>' +
        '<span class="ai-cat-ring"></span>' +
        '<svg class="ai-cat-svg" viewBox="0 0 72 72" focusable="false" aria-hidden="true">' +
          '<defs>' +
            '<linearGradient id="aiCatFaceGrad" x1="0%" y1="0%" x2="100%" y2="100%">' +
              '<stop offset="0%" stop-color="#fffaf2"></stop>' +
              '<stop offset="55%" stop-color="#f0f8ef"></stop>' +
              '<stop offset="100%" stop-color="#dff3ef"></stop>' +
            '</linearGradient>' +
          '</defs>' +
          '<path class="ai-cat-head" d="M21 23 L28 12 C29 10 31 9 33 10 L36 15 L39 10 C41 9 43 10 44 12 L51 23 C56 27 59 33 59 40 C59 52 49 61 36 61 C23 61 13 52 13 40 C13 33 16 27 21 23 Z"></path>' +
          '<path class="ai-cat-inner-ear" d="M27.8 21.4 L31.2 14.8 L34.2 22.2 Z"></path>' +
          '<path class="ai-cat-inner-ear" d="M44.2 21.4 L40.8 14.8 L37.8 22.2 Z"></path>' +
          '<path class="ai-cat-brow" d="M26.4 31.6 C28 30.4 29.6 30 31.2 30.4"></path>' +
          '<path class="ai-cat-brow" d="M40.8 30.4 C42.4 30 44 30.4 45.6 31.6"></path>' +
          '<ellipse class="ai-cat-eye" cx="29.6" cy="35.8" rx="2.2" ry="3.2"></ellipse>' +
          '<ellipse class="ai-cat-eye" cx="42.4" cy="35.8" rx="2.2" ry="3.2"></ellipse>' +
          '<path class="ai-cat-mouth" d="M33.8 41.6 C35.2 43.1 36.8 43.1 38.2 41.6"></path>' +
          '<path class="ai-cat-mouth" d="M36 39.2 L36 42.4"></path>' +
          '<path class="ai-cat-mouth" d="M28.6 43.8 C31.1 44.6 33 44.7 34.8 44.2"></path>' +
          '<path class="ai-cat-mouth" d="M43.4 43.8 C40.9 44.6 39 44.7 37.2 44.2"></path>' +
        '</svg>' +
      '</span>'
    );
  }

  function aiAvatarDisplayUrl(avatarUrl, avatarVersion) {
    var value = String(avatarUrl || '');
    if (window.xtjUploadDisplayUrl) value = window.xtjUploadDisplayUrl(value);
    if (/^\/api\//.test(value)) value = String(API_BASE || '').replace(/\/$/, '') + value;
    var url = new URL(value, window.location.href);
    if (avatarVersion) url.searchParams.set('v', String(avatarVersion));
    return url.href;
  }

  function renderHeaderAvatar(target, avatarUrl, avatarVersion) {
    if (!target) return;
    // ★ U3: 如果 version 相同且已有内容，跳过重建 (避免每分钟重新下载头像)
    if (target._aiAvatarVersion === avatarVersion && target._aiAvatarUrl === avatarUrl && target.children.length > 0) {
      return;
    }
    target._aiAvatarVersion = avatarVersion;
    target._aiAvatarUrl = avatarUrl;
    target.innerHTML = '';
    if (avatarUrl) {
      var wrapper = el('span', { class: 'ai-avatar-image-wrapper' });
      var img = el('img', { class: 'ai-avatar-image', alt: '', loading: 'lazy' });
      img.src = aiAvatarDisplayUrl(avatarUrl, avatarVersion);
      img.addEventListener('error', function() {
        img.style.display = 'none';
        wrapper.innerHTML = buildCatAvatarMarkup('');
      });
      wrapper.appendChild(img);
      target.appendChild(wrapper);
    } else {
      target.innerHTML = buildCatAvatarMarkup('');
    }
  }

  function renderCatAvatarNode(target, extraClass, avatarUrl, avatarVersion) {
    if (!target) return;
    target.innerHTML = '';
    if (avatarUrl) {
      var wrapper = el('span', { class: 'ai-avatar-image-wrapper' });
      var img = el('img', { class: 'ai-avatar-image', alt: '', loading: 'lazy' });
      img.src = aiAvatarDisplayUrl(avatarUrl, avatarVersion);
      img.addEventListener('error', function() {
        img.style.display = 'none';
        wrapper.innerHTML = buildCatAvatarMarkup(extraClass || '');
      });
      wrapper.appendChild(img);
      target.appendChild(wrapper);
    } else {
      target.innerHTML = buildCatAvatarMarkup(extraClass || '');
    }
  }

  function isCompactAiHeader() {
    return window.innerWidth <= 640;
  }

  function getNewButtonText() {
    return isCompactAiHeader() ? '新' : '新对话';
  }

  function getHistoryButtonText(showingHistory) {
    if (showingHistory) return isCompactAiHeader() ? '返回' : '返回聊天';
    return '历史';
  }

  function syncAiHeaderButtons(histBtn, newBtn) {
    if (!histBtn || !newBtn) return;
    histBtn.textContent = getHistoryButtonText(!!S.showingHistory);
    histBtn.setAttribute('data-state', S.showingHistory ? 'back' : 'history');
    newBtn.textContent = getNewButtonText();
  }

  function bindAiHeaderButtons(histBtn, newBtn) {
    function onResize() {
      syncAiHeaderButtons(histBtn, newBtn);
    }
    var _onResizeWrapped = window.throttleRAF(onResize);
    window.addEventListener('resize', _onResizeWrapped);
    onResize();
    return function() {
      window.removeEventListener('resize', _onResizeWrapped);
    };
  }

  // B-06：只在确有头像 URL 时才升级重画。无 URL 时重画会把 buildEmptyState
  // 刚画好的头像再刷成 SVG 默认图，造成一次闪烁；已有 URL 头像的节点也不重复画。
  function upgradeEmptyStateAvatar(scope, avatarUrl, avatarVersion) {
    if (!scope || !scope.querySelectorAll) return;
    if (!avatarUrl) return;
    var nodes = scope.querySelectorAll('.ai-chat-empty-emoji');
    for (var i = 0; i < nodes.length; i++) {
      if (nodes[i].querySelector('.ai-avatar-image')) continue;
      renderCatAvatarNode(nodes[i], 'ai-chat-empty-avatar', avatarUrl, avatarVersion);
    }
  }

  function appendEmptyState(container, tipText) {
    if (!container) return null;
    var node = buildEmptyState(tipText);
    container.appendChild(node);
    upgradeEmptyStateAvatar(container, S.config && S.config.avatar_url, S.config && S.config.avatar_version);
    return node;
  }

  function normalizeDateKey(dateValue) {
    if (!dateValue) return '';
    var d = window.safeParseDate(dateValue);
    if (isNaN(d.getTime())) return '';
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function getConversationGroupLabel(dateValue) {
    var d = window.safeParseDate(dateValue || 0);
    if (isNaN(d.getTime())) return '更早';
    var now = new Date();
    var todayKey = normalizeDateKey(now);
    var yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    var dateKey = normalizeDateKey(d);
    if (dateKey === todayKey) return '今天';
    if (dateKey === normalizeDateKey(yesterday)) return '昨天';
    return '更早';
  }

  function getConversationPreview(conv) {
    if (!conv) return '继续这段对话';
    var preview = conv.summary || conv.preview || conv.last_message || conv.last_message_preview || '';
    preview = String(preview || '').replace(/\s+/g, ' ').trim();
    return preview || '继续这段对话';
  }

  function getConversationCountText(conv) {
    var count = Number(conv && (conv.message_count || conv.messages_count || conv.turn_count || conv.count));
    if (!isFinite(count) || count <= 0) return '消息数未知';
    return count + ' 条消息';
  }

  function writeConvId(v) {
    try {
      // ★ 修复：存储键并入用户名，防止同一浏览器多账号切换时串会话
      var un = readUserName();
      var key = CONV_ID_KEY + (un ? ':' + encodeURIComponent(un) : '');
      if (v) localStorage.setItem(key, v);
      else localStorage.removeItem(key);
    } catch (e) {}
  }

  function readConvId() {
    try {
      var un = readUserName();
      var key = CONV_ID_KEY + (un ? ':' + encodeURIComponent(un) : '');
      var v = localStorage.getItem(key);
      if (v && /^[A-Z0-9\-]{6,}$/i.test(v)) return v;
      // Ownerless legacy IDs cannot be assigned to the current account.
      localStorage.removeItem(CONV_ID_KEY);
    } catch (e) {}
    return '';
  }

  function readUserName() {
    if (window.currentUser) {
      if (typeof window.currentUser === 'string' && window.currentUser.indexOf('[object Object]') === -1) return window.currentUser;
      if (window.currentUser.user_name) return window.currentUser.user_name;
      if (window.currentUser.name) return window.currentUser.name;
    }
    for (var i = 0; i < USER_NAME_KEYS.length; i++) {
      try {
        var v = localStorage.getItem(USER_NAME_KEYS[i]);
        if (v) return v;
      } catch (e) {}
      try {
        var sv = sessionStorage.getItem(USER_NAME_KEYS[i]);
        if (sv) return sv;
      } catch (e2) {}
    }
    return '';
  }

  function getAiHistoryCacheUserKey() {
    var un = readUserName();
    if (!un || un.indexOf('[object Object]') !== -1) return null;
    return encodeURIComponent(un);
  }

  function getAiHistoryCacheKey(cid, mode) {
    var uk = getAiHistoryCacheUserKey();
    if (!uk) return null;
    mode = mode || 'normal';
    return 'xtj_ai_history:' + uk + ':' + encodeURIComponent(mode) + ':' + encodeURIComponent(cid || 'default');
  }

  function getLegacyAiHistoryCacheKey(cid) {
    var uk = getAiHistoryCacheUserKey();
    if (!uk) return null;
    return 'xtj_ai_history:' + uk + ':' + encodeURIComponent(cid || 'default');
  }

  function extractCompleteTurns(msgs, maxTurns) {
    if (!Array.isArray(msgs) || !msgs.length) return [];
    maxTurns = maxTurns || 6;
    var turns = [];
    var currentTurn = [];
    for (var i = 0; i < msgs.length; i++) {
      var m = msgs[i];
      if (!m) continue;
      if (m.role === 'user') {
        if (currentTurn.length > 0) {
          if (currentTurn.some(function(tm) { return tm && (tm.role === 'assistant' || tm.interrupted === true); })) {
            turns.push(currentTurn);
          }
        }
        currentTurn = [m];
      } else {
        if (currentTurn.length > 0) {
          currentTurn.push(m);
        }
      }
    }
    if (currentTurn.length > 0 && currentTurn.some(function(tm) { return tm && (tm.role === 'assistant' || tm.interrupted === true); })) {
      turns.push(currentTurn);
    }
    var recentTurns = turns.slice(-maxTurns);
    var resultMsgs = [];
    recentTurns.forEach(function(t) {
      resultMsgs = resultMsgs.concat(t);
    });
    return resultMsgs;
  }

  // ★ 缓存体积保护：图片 data URL 可能达数 MB，而 sessionStorage 配额约 5MB，
  //   序列化前把内联图片替换为占位标记，避免缓存静默失败导致刷新后本地历史缺失。
  function sanitizeCacheMsgs(msgs) {
    var out = [];
    for (var si = 0; si < msgs.length; si++) {
      var m = msgs[si];
      if (!m) { out.push(m); continue; }
      var c = String(m.content || '');
      var hasDataUrl = c.indexOf('data:') !== -1 || /!\[[^\]]*\]\(data:/.test(c);
      // ★ 2026-09-13 修复（P-18 残留）：此前只清理 content，漏了 vision_urls。
      //   用户消息的 vision_urls 存的就是原始 data URL（见历史恢复处构造 attachments），
      //   单张 7MB 图 × 多张会轻松突破 sessionStorage 约 5MB 配额，
      //   触发 QuotaExceededError 被 catch 静默吞掉 → 刷新后本地历史整段丢失。
      var vus = m.vision_urls;
      var hasVisionData = Array.isArray(vus) && vus.some(function(u) { return String(u || '').indexOf('data:') === 0; });
      var atts = Array.isArray(m.attachments) ? m.attachments : [];
      var hasAttachmentData = atts.some(function(a) {
        return !!(a && (String(a.data_url || '').indexOf('data:') === 0 || String(a.dataUrl || '').indexOf('data:') === 0));
      });
      if (!hasDataUrl && !hasVisionData && !hasAttachmentData) { out.push(m); continue; }
      var copy = {};
      for (var k in m) {
        if (Object.prototype.hasOwnProperty.call(m, k)) copy[k] = m[k];
      }
      if (hasDataUrl) {
        copy.content = c
          .replace(/!\[([^\]]*)\]\(data:[^)]+\)/g, '[图片: $1]')
          .replace(/data:image\/[^;]+;base64,[A-Za-z0-9+/=]+/g, '[图片数据]');
      }
      if (hasVisionData) {
        // 换成同长度的占位标记，保留数组结构（长度/下标），
        // 这样缓存命中后仍是"这条消息有几张图"，只是图本身需要联网重取。
        copy.vision_urls = vus.map(function(u) {
          return String(u || '').indexOf('data:') === 0 ? '[图片数据]' : u;
        });
      }
      if (hasAttachmentData) {
        copy.attachments = atts.map(function(a) {
          if (!a || (!a.data_url && !a.dataUrl)) return a;
          var clean = {};
          for (var ak in a) {
            if (Object.prototype.hasOwnProperty.call(a, ak) && ak !== 'data_url' && ak !== 'dataUrl') clean[ak] = a[ak];
          }
          clean.data_unavailable = true;
          return clean;
        });
      }
      out.push(copy);
    }
    return out;
  }

  // Build a compact prior-turn history. The current turn is sent separately as
  // `message` and top-level `attachments`, so it must never also appear in `messages`.
  function stripAiHistoryAttachmentData(content) {
    return String(content || '')
      .replace(/!\[([^\]]*)\]\(data:[^)]+\)/g, '[图片: $1]')
      .replace(/data:[^;,\s]+;base64,[A-Za-z0-9+/=\r\n]+/g, '[附件数据]')
      .replace(/【用户上传图片的可读文字[\s\S]*?--- 图片文字结束 ---/g, ' ')
      .replace(/【用户上传图片 ·[\s\S]*?(?=【|$)/g, ' ')
      .replace(/【图片 OCR[\s\S]*?(?=【|$)/g, ' ')
      .replace(/【用户上传文件:[\s\S]*?【文件结束】/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function buildAiConversationHistory(maxMessages, maxChars, currentUserMsg, currentAttachments, managed) {
    var source = Array.isArray(S.messages) ? S.messages : [];
    var candidates = [];
    for (var i = 0; i < source.length; i++) {
      var msg = source[i];
      if (!msg || msg === currentUserMsg) continue;
      var role = String(msg.role || '');
      if (role !== 'user' && role !== 'assistant') continue;
      if (!String(msg.content || '').trim() && !(Array.isArray(msg.attachments) && msg.attachments.length)) continue;
      candidates.push(msg);
    }
    var cap = Math.max(1, Number(maxMessages) || CONTEXT_LIMIT_NORMAL);
    candidates = candidates.slice(-cap);

    // Stay below the server's 80 MiB JSON parser limit, leaving headroom for
    // current-turn attachments, message text, and JSON encoding overhead.
    var historyDataBudget = 68 * 1024 * 1024;
    var current = Array.isArray(currentAttachments) ? currentAttachments : [];
    var currentAttachmentCount = 0;
    for (var ci = 0; ci < current.length; ci++) {
      var currentUrl = String(current[ci] && (current[ci].data_url || current[ci].dataUrl) || '');
      if (currentUrl.indexOf('data:') === 0) {
        historyDataBudget -= currentUrl.length;
        currentAttachmentCount++;
      }
    }
    historyDataBudget = Math.max(0, historyDataBudget);
    var historyDataUsed = 0;
    var attachmentCount = Math.min(10, currentAttachmentCount);
    var result = [];
    var charCap = Math.max(1, Number(maxChars) || MSG_MAX_CHARS_NORMAL);
    // ★ D-H2：历史总字符预算（见 HISTORY_TOTAL_CHARS_MAX）。本循环由新到旧
    //   遍历，先到的最新轮次优先保留；超预算的更旧轮次直接丢弃并计数。
    var totalCharsBudget = Math.max(1, Number(HISTORY_TOTAL_CHARS_MAX) || 2000000);
    var totalCharsUsed = 0;
    var historyDropped = 0;

    for (var hi = candidates.length - 1; hi >= 0; hi--) {
      var item = candidates[hi];
      var itemRole = String(item.role || '');
      var itemContent = stripAiHistoryAttachmentData(item.content || '');
      var itemAttachments = Array.isArray(item.attachments) ? item.attachments : [];
      var forwarded = [];
      var omittedNames = [];
      for (var ai = 0; ai < itemAttachments.length; ai++) {
        var attachment = itemAttachments[ai];
        if (!attachment || typeof attachment !== 'object') continue;
        var name = String(attachment.name || '附件').slice(0, 120);
        var type = String(attachment.type || 'application/octet-stream').slice(0, 120);
        var dataUrl = String(attachment.data_url || attachment.dataUrl || '');
        if (dataUrl.indexOf('data:') === 0 && attachmentCount < 10 && historyDataUsed + dataUrl.length <= historyDataBudget) {
          forwarded.push({ name: name, type: type, data_url: dataUrl });
          historyDataUsed += dataUrl.length;
          attachmentCount++;
        } else {
          omittedNames.push(name);
        }
      }
      if (itemAttachments.length) {
        var attachmentNote = itemAttachments.map(function(a) { return String((a && a.name) || '附件').slice(0, 120); }).join('、');
        if (attachmentNote) itemContent = (itemContent ? itemContent + ' ' : '') + '[此前上传附件: ' + attachmentNote + ']';
      }
      if (omittedNames.length) {
        itemContent += ' [历史附件数据未随本次请求发送: ' + omittedNames.join('、') + ']';
      }
      var contextFeatures = managed ? assistantFeatures() : null;
      var entry = { role: itemRole, content: contextFeatures && contextFeatures.historyExcerpt ? contextFeatures.historyExcerpt(itemContent,charCap) : itemContent.slice(0,charCap) };
      if(managed){entry.context_id=String(item.client_request_id||item.id||'local-'+hi);if(itemContent.length>charCap)entry.context_truncated=true;}
      // ★ D-H2：超总预算时丢弃本条及更旧的轮次（循环由新到旧，丢的都是最旧的）。
      var entryChars = String(entry.content || '').length;
      if (totalCharsUsed + entryChars > totalCharsBudget) { historyDropped += (hi + 1); break; }
      totalCharsUsed += entryChars;
      if (forwarded.length) entry.attachments = forwarded;
      if (Array.isArray(item.vision_urls) && item.vision_urls.length && !forwarded.length) {
        entry.vision_urls = [];
        for (var vi = 0; vi < item.vision_urls.length && attachmentCount < 10; vi++) {
          var visionUrl = item.vision_urls[vi];
          if (typeof visionUrl !== 'string' || visionUrl.indexOf('data:') !== 0 || historyDataUsed + visionUrl.length > historyDataBudget) continue;
          entry.vision_urls.push(visionUrl);
          historyDataUsed += visionUrl.length;
          attachmentCount++;
        }
      }
      result.push(entry);
    }
    result.reverse();
    // ★ D-H2：超预算丢弃过更旧轮次时，在最旧的保留轮次上标记截断，
    //   让调用方/服务端知道历史是不完整的（只保留了最近的部分）。
    if (historyDropped > 0 && result.length) result[0].context_truncated = true;
    return result;
  }

  function normalizeAiHistoryMatchContent(msg) {
    return stripAiHistoryAttachmentData(msg && msg.content || '')
      .replace(/\[(?:本地)?(?:图片|文件)[^\]]*\]/g, ' ')
      .replace(/\[📄[^\]]*\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();
  }

  function aiHistoryMessagesMatch(local, remote) {
    if (!local || !remote || String(local.role || '') !== String(remote.role || '')) return false;
    if (local.client_request_id && remote.client_request_id) return local.client_request_id === remote.client_request_id;
    var localText = normalizeAiHistoryMatchContent(local);
    var remoteText = normalizeAiHistoryMatchContent(remote);
    var localTime = Date.parse(local.created_at || local.createdAt || '');
    var remoteTime = Date.parse(remote.created_at || remote.createdAt || '');
    var hasCloseTime = isFinite(localTime) && isFinite(remoteTime) && Math.abs(localTime - remoteTime) <= 15 * 60 * 1000;
    if (localText && remoteText) return localText === remoteText && (!isFinite(localTime) || !isFinite(remoteTime) || hasCloseTime);
    if (localText || remoteText) return false;
    var localAttachments = Array.isArray(local.attachments) ? local.attachments : [];
    var remoteAttachments = Array.isArray(remote.attachments) ? remote.attachments : [];
    function attachmentNames(msg, attachments) {
      var names = attachments.map(function(a) { return String((a && a.name) || '').toLowerCase(); }).filter(Boolean);
      if (!names.length) {
        var raw = String(msg && msg.content || '');
        var re = /(?:!\[([^\]]+)\]\(data:[^)]+\)|\[📄\s*([^\]·]+)|\[文件:\s*([^\]·]+)|【用户上传文件:\s*([^】\n]+))/g;
        var match;
        while ((match = re.exec(raw))) names.push(String(match[1] || match[2] || match[3] || match[4] || '').split(/[·（(]/)[0].trim().toLowerCase());
      }
      return names.filter(Boolean).sort();
    }
    var localNames = attachmentNames(local, localAttachments);
    var remoteNames = attachmentNames(remote, remoteAttachments);
    if (localNames.length && remoteNames.length && localNames.join('|') === remoteNames.join('|')) return !isFinite(localTime) || !isFinite(remoteTime) || hasCloseTime;
    function imageCount(msg, attachments) {
      var count = attachments.filter(function(a) {
        return /^image\//i.test(String((a && a.type) || '')) || /^data:image\//i.test(String((a && (a.data_url || a.dataUrl)) || ''));
      }).length;
      return count || (Array.isArray(msg && msg.vision_urls) ? msg.vision_urls.length : 0);
    }
    var localImageCount = imageCount(local, localAttachments);
    var remoteImageCount = imageCount(remote, remoteAttachments);
    return localImageCount > 0 && localImageCount === remoteImageCount && (!isFinite(localTime) || !isFinite(remoteTime) || hasCloseTime);
  }

  function reconcileAiHistoryPending(pending, remoteMessages, liveMessages) {
    var unmatched = [];
    var remotes = Array.isArray(remoteMessages) ? remoteMessages : [];
    var live = Array.isArray(liveMessages) ? liveMessages : [];
    var remoteMatched = [];
    var candidates = Array.isArray(pending) ? pending.slice(-40) : [];
    for (var pi = 0; pi < candidates.length; pi++) {
      var local = candidates[pi];
      if (!local || live.indexOf(local) < 0) continue;
      var bestMatch = -1;
      var bestDelta = Infinity;
      for (var ri = 0; ri < remotes.length; ri++) {
        if (remoteMatched[ri] || !aiHistoryMessagesMatch(local, remotes[ri])) continue;
        var localTime = Date.parse(local.created_at || local.createdAt || '');
        var remoteTime = Date.parse(remotes[ri].created_at || remotes[ri].createdAt || '');
        var delta = isFinite(localTime) && isFinite(remoteTime) ? Math.abs(localTime - remoteTime) : 0;
        if (delta < bestDelta) { bestDelta = delta; bestMatch = ri; }
      }
      if (bestMatch >= 0) remoteMatched[bestMatch] = true;
      else unmatched.push(local);
    }
    return unmatched.slice(-40);
  }

  function setAiHistoryCache(cid, msgs) {
    var mode = arguments.length > 2 && arguments[2] ? String(arguments[2]) : 'normal';
    var key = getAiHistoryCacheKey(cid, mode);
    if (!key) return;
    try {
      var completeMsgs = sanitizeCacheMsgs(extractCompleteTurns(msgs, 6));
      if (!completeMsgs.length) {
        clearAiConversationHistoryCache(cid, mode);
        return;
      }
      var cacheObj = {
        conversation_id: cid || 'default',
        messages: completeMsgs,
        partial: true,
        cached_at: Date.now()
      };
      sessionStorage.setItem(key, JSON.stringify(cacheObj));
      // The first open after a reload has not resolved a conversation id yet.
      // Keep a per-user latest alias so it can paint immediately while the server refreshes it.
      if (cid) {
        var latestKey = getAiHistoryCacheKey(null, mode);
        if (latestKey && latestKey !== key) sessionStorage.setItem(latestKey, JSON.stringify(cacheObj));
      }
    } catch (e) {}
  }

  function getAiHistoryCache(cid) {
    var mode = arguments.length > 1 && arguments[1] ? String(arguments[1]) : 'normal';
    var key = getAiHistoryCacheKey(cid, mode);
    if (!key) return null;
    try {
      var str = sessionStorage.getItem(key);
      // Read legacy normal-chat entries once for backwards compatibility, but
      // never write them again; deep/research mode can no longer collide with
      // normal history in the new key space.
      if (!str && mode === 'normal') str = sessionStorage.getItem(getLegacyAiHistoryCacheKey(cid));
      if (!str) return null;
      var obj = JSON.parse(str);
      if (!obj) return null;
      // ★ D-M5：超过 TTL 的缓存视为过期，不再用于首屏绘制。无 cached_at 的
      //   旧格式条目（cached_at 为 0）同样视为过期。
      var cachedAt = (obj && obj.cached_at) || 0;
      if (!cachedAt || (Date.now() - cachedAt) > AI_HISTORY_CACHE_TTL_MS) return null;
      var rawMsgs = Array.isArray(obj) ? obj : (obj.messages && Array.isArray(obj.messages) ? obj.messages : null);
      if (!rawMsgs || !rawMsgs.length) return null;
      if (obj.conversation_id && cid && obj.conversation_id !== cid && obj.conversation_id !== 'default') return null;
      var validMsgs = extractCompleteTurns(rawMsgs, 6);
      if (!validMsgs.length) validMsgs = rawMsgs;
      return { conversation_id: (obj && obj.conversation_id) || cid || 'default', messages: validMsgs, partial: true, cached_at: (obj && obj.cached_at) || 0 };
    } catch (e) {}
    return null;
  }

  function clearAiConversationHistoryCache(cid, mode) {
    try {
      var key = getAiHistoryCacheKey(cid, mode || 'normal');
      if (key) sessionStorage.removeItem(key);
      if (!mode || mode === 'normal') sessionStorage.removeItem(getLegacyAiHistoryCacheKey(cid));
      var latestKey = getAiHistoryCacheKey(null, mode || 'normal');
      var latest = JSON.parse(sessionStorage.getItem(latestKey) || 'null');
      if (!cid || (latest && latest.conversation_id === cid)) sessionStorage.removeItem(latestKey);
    } catch (_) {}
  }

  function clearAiHistoryCacheForUser() {
    var uk = getAiHistoryCacheUserKey();
    try {
      var keysToRemove = [];
      for (var i = 0; i < sessionStorage.length; i++) {
        var key = sessionStorage.key(i);
        if (!key) continue;
        if (uk && key.indexOf('xtj_ai_history:' + uk + ':') === 0) {
          keysToRemove.push(key);
        } else if (key.indexOf('xtj_ai_history:') === 0) {
          // If no specific user, or clearing general AI history cache
          keysToRemove.push(key);
        }
      }
      keysToRemove.forEach(function(k) { sessionStorage.removeItem(k); });
    } catch (e) {}
  }
  window.clearAiHistoryCacheForUser = clearAiHistoryCacheForUser;

  // ★ activeRenderers 按通道隔离：普通聊天与深页流式渲染共用同一个
  // S.activeRenderers，深页取消/完成时只能清理 deep 通道的渲染器，
  // 否则会误伤普通聊天正在流式输出的渲染器（停止/继续按钮与
  // abortAllAiRequests 的 cancel 兜底都依赖数组中的活跃渲染器）。
  function resetActiveRenderersByChannel(channel) {
    var keep = [];
    var arr = S.activeRenderers || [];
    for (var i = 0; i < arr.length; i++) {
      var r = arr[i];
      if (!r) continue;
      if (r.channel && r.channel !== channel) {
        keep.push(r);
        continue;
      }
      if (typeof r.cancel === 'function') {
        try { r.cancel(); } catch (eCancel) {}
      }
    }
    S.activeRenderers = keep;
  }

  function interruptCurrentChat() {
    var turn = S._interruptChat;
    S._interruptChat = null;
    // Snapshot the old turn while it still owns the UI, before a new send can
    // append messages. Its late fetch/reader callbacks lose ownership below.
    if (turn && typeof turn.stop === 'function') turn.stop();
    S.sendSeq = (S.sendSeq || 0) + 1;
    S._currentReqId = null;
    abortCurrentRequest('chat');
    if(S._contextCapacity)S._contextCapacity.settle();
    setAiSendBtnDisabled(false);
    setAiRootState('ai-idle');
  }

  function abortCurrentRequest(channelOnly) {
    clearStreamCleanup();
    // Phase 1: Cancel shared controller in-flight request
    if (window.XtjAiCore && window.XtjAiCore.RequestController) {
      var inFlight = window.XtjAiCore.RequestController.getInFlight('cat_ai');
      if (inFlight && inFlight.isActive()) {
        try { inFlight.cancel('aborted'); } catch (e) {}
      }
      window.XtjAiCore.RequestController.unregisterInFlight('cat_ai', inFlight);
    }
    if (S.abortController) {
      try {
        S.abortController._abortReason = 'aborted';
        if (typeof S.abortController.abort === 'function') S.abortController.abort('aborted');
      } catch (e) {}
      S.abortController = null;
    }
    // ★ 修复：同时中止历史加载请求（独立 controller，避免与流式发送共用）
    if (S.historyController) {
      try {
        S.historyController._abortReason = 'aborted';
        if (typeof S.historyController.abort === 'function') S.historyController.abort('aborted');
      } catch (e) {}
      S.historyController = null;
    }
    S.sending = false;
    S.paused = false;
    S.loading = false;
    S.loadingMore = false;
    // ★ 修复：显式 cancel 所有活跃渲染器，防止未完成的 rAF 帧继续写入
    // 旧 DOM（仅清空数组会让渲染器后台继续运行，快速打断+新消息时产生
    // 交叉渲染/光标残留）
    var liveRenderers = S.activeRenderers || [];
    for (var rIdx = 0; rIdx < liveRenderers.length; rIdx++) {
      var liveR = liveRenderers[rIdx];
      // ★ 修复：按通道中止——普通聊天发送/切换会话时仅清理主聊天渲染器，
      // 深页（channel 'deep'）渲染器保持；此前注释声称按通道隔离，此处却全量 cancel。
      if (channelOnly) {
        if (liveR && liveR.channel && liveR.channel !== channelOnly) continue;
        if (liveR && liveR.channel === 'deep') continue;
      }
      if (liveR && typeof liveR.cancel === 'function') {
        try { liveR.cancel(); } catch (eCancel) {}
      }
    }
    S.activeRenderers = channelOnly
      ? (S.activeRenderers || []).filter(function(r) { return r && r.channel === 'deep'; })
      : [];
    if (S.pauseBtnEl) { S.pauseBtnEl.style.display = 'none'; S.pauseBtnEl.textContent = '停止'; }
  }

  // 深入研究与主聊天共用 S 状态但互为独立流程：
  // 主聊天发送新消息时不得静默取消正在进行的深入研究研究（S6），
  // 反之深入研究页发送时也不得取消主聊天回复。
  // 该函数在"页面级关闭/登出"等全局场景才完整清理两套状态。
  function abortAllAiRequests() {
    abortCurrentRequest();
    if (S.deepThinkJob) {
      try {
        S.deepThinkJob._abortReason = 'aborted';
        if (typeof S.deepThinkJob.abort === 'function') S.deepThinkJob.abort('aborted');
      } catch (e) {}
      S.deepThinkJob = null;
    }
    if (S.deepThinkProgressCard) {
      try { S.deepThinkProgressCard.classList.add('ai-progress-card-done'); } catch (e) {}
      try { if (S.deepThinkProgressCard._cleanupTimer) S.deepThinkProgressCard._cleanupTimer(); } catch (e) {}
      try { if (S.deepThinkProgressCard.parentNode) S.deepThinkProgressCard.parentNode.removeChild(S.deepThinkProgressCard); } catch (e) {}
      S.deepThinkProgressCard = null;
    }
  }
  
  function isAdminUser() {
    try {
      return !!(window.currentUser && window.ADMIN_USERNAME && window.currentUser === window.ADMIN_USERNAME);
    } catch (e) { return false; }
  }

  function diagCollectContext() {
    return {
      apiBase: API_BASE,
      locationOrigin: typeof location !== 'undefined' ? location.origin : '',
      hasXtjConfig: !!window.XTJ_CONFIG,
      xtjConfigApiBase: window.XTJ_CONFIG && window.XTJ_CONFIG.API_BASE,
      hasCurrentUser: !!window.currentUser,
      currentUserName: readUserName() || null,
      hasEnsureUserToken: typeof window.ensureUserToken === 'function',
      hasRefreshUserToken: typeof window.refreshUserToken === 'function',
      hasClearUserToken: typeof window.clearUserToken === 'function',
      scriptSrc: (function() {
        try {
          var ss = document.getElementsByTagName('script');
          for (var i = 0; i < ss.length; i++) {
            var src = ss[i].getAttribute('src') || '';
            if (src.indexOf('ai-agent.js') >= 0) return src;
          }
        } catch (e) {}
        return null;
      })()
    };
  }

  function diagPrintContext(label) {
    try {
      var ctx = diagCollectContext();
      console.warn('[AI-DIAG' + (label ? '/' + label : '') + ']', ctx);
      return ctx;
    } catch (e) {
      return null;
    }
  }

  async function diagRun(label) {
    try {
      var ctx = diagPrintContext(label);
      if (!ctx) return null;
      console.warn('[AI-DIAG] test /api/agent/config ...');
      var r = await sendOnce('GET', '/config', null, { forceNoToken: false });
      console.warn('[AI-DIAG] /config result', { status: r && r.status, ok: r && r.ok, url: r && r.url });
      return ctx;
    } catch (e) {
      return null;
    }
  }

  // 仅本地开发或显式开启 ai_debug 参数时挂载诊断钩子：生产环境普通用户
  // 从控制台调用会泄露 API Base 与凭据上下文
  var _isLocalDev = window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
  if (_isLocalDev) {
    window.__xtjAiAuthDiag = function() {
      return diagRun('manual');
    };
  }


  async function getUserAuthPayload(options) {
    options = options || {};
    var forceNoToken = !!options.forceNoToken;
    var token = '';
    if (!forceNoToken && readUserName()) {
      try {
        if (typeof window.ensureUserToken === 'function') token = await window.ensureUserToken();
      } catch (e) {
        token = '';
      }
    }
    var headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = 'Bearer ' + token;

    var un = readUserName();
    var body = {};
    return { token: token, headers: headers, body: body, query: {}, userName: un };
  }

  async function sendOnce(method, path, body, options) {
    options = options || {};
    var url = API_BASE + path;
    var owner = readUserName(), epoch = readAiAuthEpoch();
    function currentRequest() { return owner === readUserName() && epoch === readAiAuthEpoch(); }
    try {
      var auth = await getUserAuthPayload({ forceNoToken: !!options.forceNoToken });
      // Check before the network mutation, rather than only after its response.
      if (!currentRequest()) return { ok: false, status: 0, error_code: 'aborted' };
      var headers = auth.headers;
      var opts = { method: method, headers: headers };
      var requestController = typeof AbortController === 'function' ? new AbortController() : null;
      var requestTimer = null;
      var externalSignal = options.signal || (options.abortController && options.abortController.signal) || null;
      var externalAbortHandler = null;
      if (requestController) {
        opts.signal = requestController.signal;
        if (externalSignal) {
          externalAbortHandler = function() {
            try {
              requestController._abortReason = 'aborted';
              try { requestController.abort(requestController._abortReason); }
              catch (eAbortReason) { requestController.abort(); }
            } catch (eExternalAbort) {}
          };
          if (externalSignal.aborted) externalAbortHandler();
          else if (typeof externalSignal.addEventListener === 'function') externalSignal.addEventListener('abort', externalAbortHandler, { once: true });
        }
        requestTimer = setTimeout(function() {
          try {
            requestController._abortReason = 'timeout';
            if (typeof requestController.abort === 'function') requestController.abort('timeout');
          } catch (eAbort) {}
        }, Math.max(3000, Number(options.timeoutMs) || 12000));
      }

      if (method === 'GET') {
        var extra = [];
        for (var qk in auth.query) {
          if (Object.prototype.hasOwnProperty.call(auth.query, qk) && auth.query[qk] !== undefined && auth.query[qk] !== null) {
            extra.push(encodeURIComponent(qk) + '=' + encodeURIComponent(auth.query[qk]));
          }
        }
        if (extra.length) url += (path.indexOf('?') >= 0 ? '&' : '?') + extra.join('&');
      } else {
        var merged = {};
        var src = body || {};
        for (var bk in src) {
          if (Object.prototype.hasOwnProperty.call(src, bk)) merged[bk] = src[bk];
        }
        for (var ak in auth.body) {
          if (Object.prototype.hasOwnProperty.call(auth.body, ak) && merged[ak] === undefined) merged[ak] = auth.body[ak];
        }
        if (Object.keys(merged).length) opts.body = JSON.stringify(merged);
      }

      var resp;
      var rawText = '';
      try {
        resp = await fetch(url, opts);
        // Keep timeout and external cancellation active while the response
        // body is being consumed; fetch() can resolve at headers and then stall.
        rawText = await resp.text();
      } finally {
        if (requestTimer) clearTimeout(requestTimer);
        if (externalSignal && externalAbortHandler && typeof externalSignal.removeEventListener === 'function') {
          try { externalSignal.removeEventListener('abort', externalAbortHandler); } catch (eRemoveAbort) {}
        }
      }
      var data = null;
      if (rawText) {
        try { data = JSON.parse(rawText); } catch (e3) {}
      }
      if (!currentRequest()) return { ok: false, status: 0, error_code: 'aborted' };
      if (!resp.ok && !options.retry) {
        try { console.warn('[AI] request failed', { method: method, url: url, status: resp.status, code: data && data.code }); } catch (e4) {}
      }
      return {
        ok: resp.ok && !(data && data.ok === false),
        status: resp.status,
        data: data,
        error: data && data.error ? data.error : null,
        code: data && data.code,
        error_code: data && data.code,
        retryable: data && data.retryable,
        url: url,
        rawText: rawText ? String(rawText).slice(0, 300) : ''
      };
    } catch (e) {
      // fetch may reject with the raw abort reason (including a string).
      // The request signal is authoritative even when there is no Error.name.
      var isAbort = (e && e.name === 'AbortError') || (requestController && requestController.signal.aborted) || (externalSignal && externalSignal.aborted);
      var reason = (requestController && requestController._abortReason) || (opts && opts.signal && opts.signal.reason);
      var errCode = 'network_error';
      var errMsg = (e && e.message) || '网络异常';
      if (isAbort) {
        if (reason === 'aborted' || options.userAborted) {
          errCode = 'aborted';
          errMsg = '请求已取消';
        } else {
          errCode = 'timeout';
          errMsg = '请求超时';
        }
      }
      try { console.warn('[AI] request exception', { method: method, url: url, error: errMsg, error_code: errCode }); } catch (e5) {}
      return { ok: false, status: 0, data: null, error: errMsg, error_code: errCode, url: url, rawText: '' };
    }
  }

  var aiFeatureRequestClient=null;
  // ★ 2026-11-14（用户要求接入 DeepSeek 文件解析）：发送前把 PDF / Word / PPT /
  //   表格 / 电子书 / 纯文本上传到官方 Files API，拿到 file_id 写回附件对象，
  //   服务端再以 input_file 引用，模型就能看到版面、图表与扫描件文字。
  //   图片不走这里（继续用原有视觉链路）；任何失败都静默忽略，回落本地文本解析，
  //   绝不能因为解析服务不可用而阻止用户发消息。
  async function uploadAiDocument(att, headers, signal) {
    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var onOuterAbort = function() { if (ctrl) try { ctrl.abort(); } catch (_) {} };
    if (signal) {
      if (signal.aborted) return;
      if (typeof signal.addEventListener === 'function') signal.addEventListener('abort', onOuterAbort, { once: true });
    }
    var timer = ctrl ? setTimeout(function() { try { ctrl.abort(); } catch (_) {} }, 25000) : null;
    try {
      var resp = await fetch(API_BASE + '/files/upload', {
        method: 'POST',
        headers: Object.assign({}, headers || {}, { 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({ name: att.name, type: att.type, data_url: att.data_url }),
        signal: ctrl ? ctrl.signal : signal
      });
      if (!resp || !resp.ok) return;
      var data = await resp.json().catch(function() { return null; });
      if (data && data.ok && /^file-api-[A-Za-z0-9_-]+$/.test(String(data.file_id || ''))) {
        att.file_id = String(data.file_id);
      }
    } finally {
      if (timer) clearTimeout(timer);
      if (signal && typeof signal.removeEventListener === 'function') signal.removeEventListener('abort', onOuterAbort);
    }
  }

  async function ensureDeepSeekFileIds(payload, headers, signal) {
    if (!Array.isArray(payload) || !payload.length) return;
    var pending = payload.filter(function(a) {
      return a && !a.file_id && !/^image\//i.test(String(a.type || '')) &&
        typeof a.data_url === 'string' && a.data_url.indexOf('data:') === 0 &&
        /\.(pdf|docx?|pptx?|xlsx?|txt|md|csv|json|xml|yaml|ya?ml|log|epub|mobi|py|js|ts|java|c|cpp|h|sql|html?|css|rtf|srt|vtt)$/i.test(String(a.name || '')) &&
        aiFileMimeMatchesExt(a.name, a.type);
    });
    if (!pending.length) return;
    var cursor = 0;
    async function worker() {
      while (cursor < pending.length) {
        if (signal && signal.aborted) return;
        var one = pending[cursor++];
        try { await uploadAiDocument(one, headers, signal); } catch (_) {}
      }
    }
    var workers = [];
    for (var wi = 0; wi < Math.min(2, pending.length); wi++) workers.push(worker());
    await Promise.all(workers);
  }

  async function aiFeatureFetch(url,options){
    if(/\/(?:custom-chat\/(?:stream|deep-stream)|research\/stream)$/.test(String(url))){var identity=customModelIdentity();await customModelWriteQueue;if(!customModelIdentityCurrent(identity))throw new DOMException('请求已取消','AbortError');}
    var features=window.XtjAiCore&&window.XtjAiCore.AssistantFeatures;
    if(!features||!features.createRequestClient)return fetch(url,options);
    if(!aiFeatureRequestClient)aiFeatureRequestClient=features.createRequestClient({identity:function(){return JSON.stringify([readUserName(),readAiAuthEpoch()]);},fetch:function(target,init){return fetch(target,init);}});
    return aiFeatureRequestClient.fetch(url,options);
  }

  async function apiRequest(method, path, body, opts) {
    var owner = readUserName(), authEpoch = window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0;
    function sameIdentity() { return owner === readUserName() && authEpoch === (window.__xtjGetAuthEpoch ? window.__xtjGetAuthEpoch() : 0); }
    if (AI_DEBUG) { try { console.warn('[AI] apiRequest start', { method: method, path: path, apiBase: API_BASE }); } catch (e) {} }
    var first = await sendOnce(method, path, body, Object.assign({ forceNoToken: false }, opts || {}));
    if (!sameIdentity()) return { ok:false, status:0, error_code:'aborted' };
    if (AI_DEBUG) { try { console.warn('[AI] first response', { method: method, path: path, status: first && first.status, ok: first && first.ok, url: first && first.url }); } catch (e2) {} }
    if (owner && first && first.status === 401 && first.error_code !== 'aborted') {
      if (typeof window.refreshUserToken === 'function') {
        try {
          var refreshed = await window.refreshUserToken(true);
          if (!sameIdentity()) return { ok:false, status:0, error_code:'aborted' };
          if (refreshed) {
            var third = await sendOnce(method, path, body, Object.assign({ forceNoToken: false, retry: true }, opts || {}));
            if (!sameIdentity()) return { ok:false, status:0, error_code:'aborted' };
            try { if (AI_DEBUG) console.warn('[AI] retry result (refreshed token)', { status: third && third.status, ok: third && third.ok, url: third && third.url }); } catch (e5) {}
            return third;
          }
        } catch (e6) {}
      }
      if (sameIdentity()) try { if (typeof window.handleProtectedAuthFailure === 'function') window.handleProtectedAuthFailure({ background:!!(opts && opts.background) }); } catch (e7) {}
    }
    return first;
  }

  function describeError(r, fallback, options) {
    if (!r) return fallback || '请求失败';
    if (r.retryable === false && r.error) return r.error;
    if (r.status === 401) {
      if (!readUserName()) return '请先登录后再和小猫聊天';
      try { if (typeof window.handleProtectedAuthFailure === 'function') window.handleProtectedAuthFailure({ background:!!(options && options.background) }); } catch (e) {}
      return '凭据异常，请重新登录后再和小猫聊天';
    }
    if (r.status === 403) return '当前账号没有执行此操作的权限';
    if (r.status === 404) return 'AI 接口不存在，请检查 API_BASE 或部署域名';
    if (r.status === 405) return 'AI 接口方法不允许，请检查 API_BASE 或部署域名';
    if (r.status === 429) {
      // 额度类 429：立即刷新一次额度（管理员取消 Pro / 额度变更后快速感知），节流防递归
      var nowMs = Date.now();
      if (nowMs - (S._lastQuotaErrorRefreshAt || 0) > 10000) {
        S._lastQuotaErrorRefreshAt = nowMs;
        try { fetchAiQuota(true); } catch (e) {}
      }
      // ★ 修复：code/quota 可能出现在顶层或 data 内层（不同接口返回形状不同），
      // 两个层级都读取，否则 429 永远只显示通用文案。
      var _quotaCode = r.code || (r.data && r.data.code);
      var _quotaData = r.quota || (r.data && r.data.quota);
      if (_quotaCode === 'token_limit' || (_quotaData && _quotaData.can_chat === false)) {
        return '今日 AI 额度已用完，开通 Pro 可获得 10 倍额度';
      }
      if (_quotaCode === 'search_limit') {
        return '今日网页搜索次数已达上限，开通 Pro 可无限搜索';
      }
      // 并发闸 / 按 IP 的频率限制不是「额度」：额度无限的账号也会遇到，文案要如实说。
      if (_quotaCode === 'ai_concurrent_limit') return '上一个 AI 请求还在进行中，等它结束后再试';
      if (/^rate_limited$/i.test(String(_quotaCode || ''))) {
        var _retryAfter = Math.max(0, Math.round(Number(r.retry_after || (r.data && r.data.retry_after)) || 0));
        return '请求有点频繁，请' + (_retryAfter ? (_retryAfter > 90 ? Math.ceil(_retryAfter / 60) + ' 分钟' : _retryAfter + ' 秒') : '稍等一会') + '后再试';
      }
      var _raw429Msg = String(r.error || (r.data && r.data.error) || '').trim();
      if (_raw429Msg) return _raw429Msg;
      return '小猫调用额度已达上限，请稍后再试或开通 Pro';
    }
    if (r.status === 502) return 'AI 服务调用失败，请检查配置或服务日志';
    if (r.status === 500) return '服务端错误，请稍后再试';
    if (r.status === 0 || r.error_code === 'timeout' || r.error_code === 'network_error') {
      if (r.error_code === 'aborted') return '请求已取消';
      if (r.error_code === 'timeout') return '聊天记录加载超时，可继续发送消息或点击重试';
      return '聊天记录更新失败，请检查网络后重试';
    }
    if (r.error) return r.error;
    return fallback || '请求失败';
  }

  async function ensureConfig() {
    // The protected AI configuration is not a prerequisite for public browsing.
    // Guests use the existing entry copy without refreshing or clearing login state.
    var fallbackConfig = {
      name:'小猫', avatar:'🐈', description:'AI 智能体',
      welcome_message:'我是小猫，徐旭泽的毒舌 AI 分身。有什么问题直接问，别绕弯子。'
    };
    if (!readUserName()) return fallbackConfig;
    var cfgOwner = customModelIdentity();
    var now = Date.now();
    if (S.config && S._configOwner === cfgOwner && now - S.configFetchedAt < CONFIG_CACHE_TTL) {
      if (S._lastConfigVersion && S.config.config_version !== S._lastConfigVersion) {
        S.configFetchedAt = 0;
        S.config = null;
      } else {
        return S.config;
      }
    }
    if (S._configInflight && S._configInflightOwner === cfgOwner) return S._configInflight;
    var inflight = (async function() {
      try {
        var r = await apiRequest('GET', '/config', null, { background:true });
        if (!customModelIdentityCurrent(cfgOwner)) return S.config || fallbackConfig;
        if (r.ok && r.data && r.data.config) {
          S.config = r.data.config;
          S._configOwner = cfgOwner;
          S.serviceStatus = 'ready';
          S.serviceStatusDetail = '';
          S.configFetchedAt = Date.now();
          S._lastConfigVersion = r.data.config.config_version || 0;
          return S.config;
        }
        S.serviceStatus = r && (r.status === 0 || r.error_code === 'timeout') ? 'offline' : 'degraded';
        S.serviceStatusDetail = describeError(r, 'AI 配置暂不可用', { background:true });
        S.config = S.config || {
          name: '小猫',
          avatar: '🐈',
          description: '服务暂不可用，请稍后重试',
          welcome_message: '我是小猫，徐旭泽的毒舌 AI 分身。有什么问题直接问，别绕弯子。'
        };
        updateAiStatus();
        return S.config;
      } finally {
        if (S._configInflight === inflight) {
          S._configInflight = null;
          S._configInflightOwner = '';
        }
      }
    })();
    S._configInflight = inflight;
    S._configInflightOwner = cfgOwner;
    return inflight;
  }

  // 后台「访客用户可使用AI」开关（公开只读接口，不触发登录刷新）。
  // 每次发送前查询一次，管理员关闭后下一条消息立即回到登录提示。
  var _guestAiModeRequest = null;
  async function ensureGuestAiMode() {
    if (readUserName()) return false;
    if (_guestAiModeRequest) return _guestAiModeRequest;
    _guestAiModeRequest = (async function() {
      try {
        var r = await apiRequest('GET', '/guest-mode', null, { background: true });
        var active = !!(r && r.ok && r.data && r.data.enabled === true) && !readUserName();
        S.guestAi = active;
        return active;
      } catch (e) {
        S.guestAi = false;
        return false;
      } finally {
        _guestAiModeRequest = null;
      }
    })();
    return _guestAiModeRequest;
  }

  function buildUsageLine(usage) {
    if (!usage || typeof usage !== 'object') return null;
    var parts = [];
    var isAdmin = isAdminUser();
    if (isAdmin) {
      if (typeof usage.prompt_tokens === 'number') parts.push('输入 ' + usage.prompt_tokens);
      if (typeof usage.completion_tokens === 'number') parts.push('输出 ' + usage.completion_tokens);
      if (typeof usage.prompt_cache_hit_tokens === 'number' && usage.prompt_cache_hit_tokens > 0) parts.push('命中 ' + usage.prompt_cache_hit_tokens);
      if (typeof usage.prompt_cache_miss_tokens === 'number' && usage.prompt_cache_miss_tokens > 0) parts.push('未命中 ' + usage.prompt_cache_miss_tokens);
      if (typeof usage.cost === 'number' && usage.cost > 0) {
        // ★ U3: 动态 currency 符号
        var currency = usage.currency || 'CNY';
        var symbol = currency === 'USD' ? '$' : currency === 'CNY' ? '¥' : '';
        parts.push((usage.cost_estimated ? '约 ' : '') + symbol + usage.cost.toFixed(6) + ' ' + currency + (usage.cost_incomplete ? '（部分未计）' : ''));
      }
    }
    if(isAdmin && usage.web_usage){var web=usage.web_usage;parts.push('网页约 ¥' + Number(web.estimated_cost||0).toFixed(3));if(web.unknown)parts.push('另有 ' + web.unknown + ' 次费用待确认');}
    return parts.length ? parts.join(' · ') : null;
  }

  function getMessageThinkingMode(msg) {
    if (!msg) return 'off';
    if (msg.usage && msg.usage.thinking_mode) return msg.usage.thinking_mode;
    if (msg.thinking_mode) return msg.thinking_mode;
    return msg.reasoning || (msg.process_events || []).some(function(event){return event.type==='reasoning'&&String(event.text||'').trim();}) || msg.thinking_elapsed_ms>0 ? 'medium' : 'off';
  }

  function shouldRenderReasoning(msg) {
    return !!(msg && (msg.reasoning || msg.thinking_elapsed_ms>0) && getMessageThinkingMode(msg) !== 'off');
  }

  // ★ 2026-09-11：工具进展自动跟随所需的两个状态（见 followToolProgress 注释）。
  //   _aiUserPinnedUp        —— 用户是否【主动】上翻查看历史（工具进展此时不再打扰）
  //   _aiAwayFromBottomCount —— 连续"不在底部"的 scroll 事件计数，用于把
  //                             "容器长高导致的程序性偏离"与"用户真实上翻"区分开
  var _aiUserPinnedUp = false;
  var _aiAwayFromBottomCount = 0;

  function isNearBottom(container, threshold) {
    if (!container) return true;
    var gap = Math.max(24, threshold || 72);
    return container.scrollHeight - container.scrollTop - container.clientHeight <= gap;
  }

  // ★ 2026-09-11 修复（用户报障：调用工具时页面不跟着走，要手动往下拉）：
  //   工具调用会产生 4 类 DOM 变化——tool_calls（时间线新增步骤）、tool_pending（⏳ 准备工具）、
  //   tool_result（结果卡片，含可展开列表）、card（工具结果卡片）。这些节点全部插在
  //   assistantBubble 【之前】，会让整个回复容器瞬间长高。
  //   此前这 4 个分支内没有任何滚动调用，而普通正文流式渲染只会在 onRender 时滚动；
  //   于是"工具阶段"页面始终停在旧位置，必须用户手动下拉才能看到工具进展。
  //   这里统一封装：工具节点变更后把视口跟到底部。
  //   与普通流式滚动的区别：工具事件是"离散的、低频的、用户明确想看到的进展"，
  //   因此即便 autoScrollPinned 因上一次滚动校准被置 false，也强制跟随一次；
  //   但若用户【明确向上翻看历史】（userPinnedUp）则尊重用户意图不打扰。
  function followToolProgress(container, userPinnedUp) {
    if (!container) return;
    if (userPinnedUp) return;
    // 直接强制滚动到底：该 helper 每次调用会被 requestAnimationFrame 合并，
    // 连续多个工具事件不会造成抖动。
    scrollToBottom(container, true);
  }

  // ★ 2026-09-28 新增（P0 + 方案 A）：统一「工具活动区」外壳。
  //   问题（改造前）：
  //     ① 一个回复里的多轮工具是 N 个**各自独立**的 .ai-tool-round，视觉上是
  //        一堆孤立的小块，缺少 ChatGPT 那种"所有工具活动归到一个区域"的整体感；
  //     ② "整理检索结果并作答"占位是直接 append 到 .ai-tool-timeline 上的，
  //        **落在轮次容器之外** —— 样式与轮次条目不一致，收敛路径也覆盖不到它
  //        （2026-09-22 那次修复只是给它单独补了收敛函数，父节点仍然挂错）。
  //   方案 A：
  //     .ai-tool-timeline                     ← 保持原样（外部定位/清理逻辑都依赖它）
  //       └─ .ai-tool-activity                ← 新增：统一活动区
  //            ├─ .ai-tool-activity-head      ← 总摘要行（轮数/工具数/失败数 + 折叠箭头）
  //            └─ .ai-tool-activity-body      ← 可折叠体（grid-template-rows 过渡）
  //                 ├─ .ai-tool-round  ...    ← 轮次降级为区内"分段"，不再自带外框
  //                 └─ .ai-tool-organizing    ← "整理中"归位到同一层级
  //   兼容性：timeline 上的 querySelectorAll('.ai-tool-round') 是后代查询，
  //   多一层 wrapper 不受影响；清空/移除逻辑移除 timeline 时活动区随之移除。
  // ★ 2026-09-28（方案 D「工具名说人话」）：统一工具名映射表。
  //   此前 nameMapCall（tool_calls）与 nameMap（tool_result）**各写一份且不一致**，
  //   改名时容易漏改一边导致同一工具在"调用中"和"已完成"显示成两个名字。
  //   现收敛为单一来源，两处共用。
  //
  //   命名原则：**用动作描述，不用产品名/技术名**。
  //   ChatGPT 会说"正在搜索网页"，不会说"正在调用 Tavily"——后者是内部实现，
  //   对用户没有意义。内部名不丢失：调用点仍会把原始 tool_name 写进
  //   data-tool-name（供对账/去重）与 title（供鼠标悬停查看）。
  //
  //   ★★ 作用域红线：TOOL_LABELS / toolLabel 必须定义在**模块级**（与
  //     ensureToolActivity / toolActivityBody 同一层），不能写进任何函数体内部。
  //     2026-09-28 曾误把这段插进 ensureToolActivity 中间：后果是
  //       ① ensureToolActivity 被拦腰截断，尾部（activity.__startedAt /
  //          timeline.appendChild / return activity）变成函数外的裸语句；
  //       ② toolLabel 沦为 ensureToolActivity 的**局部函数**，而 tool_calls /
  //          tool_result 分支在别的作用域调用它 → 一旦真的触发工具调用就抛
  //          ReferenceError: Can't find variable: toolLabel（线上实测报障）。
  //     压缩后症状更隐蔽：调用点保留原名、定义被 mangle 改名，产物里只剩调用。
  var TOOL_LABELS = {
    // 检索类
    search_web: '搜索网页', tavily_search: '搜索网页', read_web_page: '阅读网页',
    web_extract: '提取网页内容', extract_links: '提取链接', page_meta: '查看网页信息',
    search_social: '搜索社交内容',
    search_posts: '搜索帖子', search_comments: '搜索评论', search_photos: '搜索照片',
    search_dm_messages: '搜索私信', search_ai_history: '搜索对话', search_users: '搜索用户',
    search_everything: '搜索站内',
    // 实时信息类
    get_weather: '查询天气', get_current_time: '获取当前时间',
    get_exchange_rate: '查询汇率', get_stock_quote: '查询股票行情',
    // 计算/数据类
    calculate: '计算', convert_units: '单位换算', date_calc: '日期计算',
    text_stats: '统计文本', batch_calc: '批量计算', sort_filter: '整理数据',
    convert_data: '转换数据格式', process_json: '处理数据', regex_test: '校验表达式',
    encode_decode: '编码转换', run_code: '运行代码',
    // 文件生成/读取类
    search_document:'检索文件原文',read_document_section:'读取文件段落',
    read_document: '读取文档', read_zip: '读取压缩包', make_file: '生成文件',
    generate_pdf: '生成 PDF', make_chart: '生成图表', markdown_table: '生成表格',
    qr_code: '生成二维码', image_info: '查看图片信息', image_process: '处理图片',
    diff_text: '对比文本', url_parse: '解析网址', password_tool: '生成密码',
    task_plan: '规划任务',
    save_memory: '记住这件事', list_memories: '回忆已记住的内容', forget_memory: '忘掉这件事', ask_user: '向你确认',
    memory_update: '更新记忆',
    // 公开知识与智能体工具
    wiki_summary: '查询维基百科', search_papers: '搜索论文', paper_by_doi: '查询论文', cite_format: '生成引用格式',
    github_repo: '查看 GitHub 仓库', github_issues: '搜索 GitHub issue', npm_pypi_lookup: '查询软件包', vuln_check: '检查漏洞',
    stackexchange_search: '搜索问答', hn_search: '搜索 Hacker News', wikidata_facts: '查询维基数据', dictionary: '查词典',
    rss_read: '读取订阅', news_gdelt: '搜索新闻', wayback: '查看网页快照',
    my_activity_summary: '汇总我的动态', photo_timeline: '浏览照片时间线', my_ai_quota: '查询 AI 额度', inspect_site_content: '查看站内内容', my_site_overview: '获取站内总览', site_navigate: '准备跳转', deep_research: '建议深入研究',
    parallel_subtasks: '并行处理子任务', verify_claims: '核对事实', self_check: '自查回答', workspace_files: '使用笔记空间', render_card: '生成卡片', render_artifact: '生成交互画布'
  };
  function inProcessRail(node) {
    return !!(node && node.closest && node.closest('.ai-process-rail'));
  }
  function toolLabel(name) {
    var key = String(name || '');
    return TOOL_LABELS[key] || key || '工具';
  }
  function toolRunningLabel(name) {
    if (/search/.test(name || '')) return '搜索中';
    if (/read_web|web_extract|page_meta|rss_read|wayback|wiki_summary|workspace_files/.test(name || '')) return '读取中';
    if (/get_weather|get_stock|get_exchange|get_current/.test(name || '')) return '查询中';
    return '处理中';
  }


  // ★★★ 2026-09-29（Claude/ChatGPT 形态对齐）：完成态**名词化**标签。
  //   用户明确要求：回复完之后不要在正文上方堆"已完成 N 个工具 · 用时 X.Xs"
  //   这种总结横幅，而是在正文**下方**给一行极简结果：
  //     搜索类 → 「已搜索 3 个网页」（可展开看拿到哪些网页）
  //     其他   → 「已调用天气工具」/「已调用 PDF 工具」/「已生成文件」
  //     混杂   → 「已使用 N 个工具」
  //   与 ChatGPT 的 "Searched 3 sites"、Claude 的行式收敛是同一形态。
  //   ★ 作用域红线同 TOOL_LABELS：必须模块级，不得写进任何函数体内部。
  var TOOL_DONE_LABELS = {
    // 检索类 —— 走"已搜索 N 个网页"专用句式，这里只标记类型
    search_web: '网页', tavily_search: '网页', read_web_page: '网页',
    web_extract: '网页', extract_links: '链接', page_meta: '网页信息',
    search_social: '社交内容',
    search_posts: '帖子', search_comments: '评论', search_photos: '照片',
    search_dm_messages: '私信', search_ai_history: '历史对话', search_users: '用户',
    search_everything: '站内',
    search_document:'文件原文',read_document_section:'文件段落',
    // 实时信息类
    get_weather: '天气工具', get_current_time: '时间工具',
    get_exchange_rate: '汇率工具', get_stock_quote: '行情工具',
    // 计算/数据类
    calculate: '计算工具', convert_units: '换算工具', date_calc: '日期计算',
    text_stats: '文本统计', batch_calc: '批量计算', sort_filter: '数据整理',
    convert_data: '数据转换', process_json: '数据处理', regex_test: '表达式校验',
    encode_decode: '编码转换', run_code: '代码运行',
    // 文件生成/读取类
    read_document: '文档读取', read_zip: '压缩包读取', make_file: '文件生成',
    generate_pdf: 'PDF 工具', make_chart: '图表工具', markdown_table: '表格生成',
    qr_code: '二维码工具', image_info: '图片分析', image_process: '图片处理',
    diff_text: '文本对比', url_parse: '网址解析', password_tool: '密码工具',
    task_plan: '任务规划',
    save_memory: '长期记忆', list_memories: '长期记忆', forget_memory: '长期记忆', ask_user: '确认选项',
    memory_update: '长期记忆',
    wiki_summary: '维基百科', search_papers: '论文检索', paper_by_doi: '论文信息', cite_format: '引用格式',
    github_repo: 'GitHub', github_issues: 'GitHub', npm_pypi_lookup: '软件包信息', vuln_check: '漏洞检查',
    stackexchange_search: '问答检索', hn_search: 'Hacker News', wikidata_facts: '维基数据', dictionary: '词典',
    rss_read: '订阅内容', news_gdelt: '新闻检索', wayback: '网页快照',
    my_activity_summary: '我的动态', photo_timeline: '照片时间线', my_ai_quota: 'AI 额度', inspect_site_content: '站内内容', my_site_overview: '站内总览', site_navigate: '跳转按钮', deep_research: '研究建议',
    parallel_subtasks: '并行子任务', verify_claims: '事实核对', self_check: '回答自查', workspace_files: '笔记空间', render_card: '卡片', render_artifact: '交互画布'
  };
  // 检索类工具：命中则走"已搜索 N 个网页"句式（用户点名要的形态）
  var TOOL_SEARCH_KINDS = {
    search_web: 1, tavily_search: 1, read_web_page: 1,
    web_extract: 1, extract_links: 1, page_meta: 1, search_social: 1
  };
  // ★ count 语义**可当作"网页/结果条数"**的那一小撮。
  //   协议侧确证：后端 9 处 tool_result 的 count 语义并不统一 ——
  //   extract_links 是链接数、*_table 是行数、read_web_page 恒为 1。
  //   把它们混加进「已搜索 N 个网页」会得到一个似是而非的数字，
  //   所以只有真正的检索引擎结果才参与网页计数。
  var TOOL_WEBSEARCH_KINDS = { search_web: 1, tavily_search: 1, search_social: 1 };
  // 用户不想知道是哪家搜索服务在搜：服务端 summary 里「· DeepSeek 官方搜索 / Tavily …」这类后缀一律不显示。
  function stripSearchVendor(text) {
    return String(text || '').replace(/\s*[·•]\s*(?:DeepSeek(?:\s*官方搜索)?|Tavily|Brave|Serper|CustomApi|BingHtml|SearXNG)\s*$/i, '');
  }
  function toolResultFeedback(event) {
    if (TOOL_WEBSEARCH_KINDS[String(event.tool_name || '')]) {
      var searchCount = Number.isInteger(event.count) && event.count >= 0 ? event.count
        : Number.isInteger(event.items_total) && event.items_total > 0 ? event.items_total
        : Array.isArray(event.items) ? event.items.length : null;
      if (searchCount != null) return '找到 ' + searchCount + ' 个网页';
      if (event.summary) return stripSearchVendor(String(event.summary).slice(0, 160));
      return '检索完成，未提供数量';
    }
    if (event.summary) return String(event.summary).slice(0, 160);
    if (TOOL_WEBSEARCH_KINDS[String(event.tool_name || '')]) {
      var count = Number.isInteger(event.count) && event.count >= 0 ? event.count
        : Number.isInteger(event.items_total) && event.items_total > 0 ? event.items_total
        : Array.isArray(event.items) ? event.items.length : null;
      return count == null ? '检索完成，未提供数量' : '找到 ' + count + ' 个网页';
    }
    return '已完成' + (event.location ? ' · ' + String(event.location).slice(0, 100) : '');
  }

  var toolResultListSeq = 0;
  function reconcileAiToolRetryMetadata(incoming,existing) {
    (incoming||[]).forEach(function(message){
      if(!message||message.role!=='assistant')return;
      var local=(existing||[]).find(function(previous){return previous&&previous.role==='assistant'&&(message.id&&previous.id?previous.id===message.id:message.client_request_id&&previous.client_request_id===message.client_request_id);});
      if(local&&Number.isSafeInteger(local.tool_retry_revision)&&local.tool_retry_revision>(Number(message.tool_retry_revision)||0)){
        message.process_events=local.process_events;message.site_cards=local.site_cards;message.tool_retry_updated_at=local.tool_retry_updated_at;message.tool_retry_revision=local.tool_retry_revision;
      }
    });
    return incoming;
  }
  async function retryAiToolStep(card,event,retry) {
    var identity=customModelIdentity(),life=S.lifecycleId,conversation=S.conversationId,host=card.closest('.ai-msg'),message=host&&host._msgRef;
    if(retry.disabled||!host)return;
    if(!message){notify('请等待本轮回复结束后重试这一步');return;}
    var abort=new AbortController();
    if(!S._toolRetryFlights)S._toolRetryFlights=new Set();S._toolRetryFlights.add(abort);
    function currentScope(){return S.active&&customModelIdentityCurrent(identity)&&life===S.lifecycleId&&conversation===S.conversationId;}
    function current(){return card.isConnected&&currentScope();}
    retry.disabled=true;retry.textContent='正在重试…';
    try {
      var response=await apiRequest('POST','/tools/retry',{retry_token:event.retry_token},{timeoutMs:50000,signal:abort.signal});
      if(!currentScope())return;
      var data=response.data,record=data&&data.record;
      if(!response.ok||!data||!data.result)throw Error(data&&typeof data.error==='string'?data.error:describeError(response,'工具重试失败'));
      if(data.result.error)throw Error(data.result.error);
      if(data.persisted!==true||!record||record.conversation_id!==conversation||record.client_request_id!==message.client_request_id||!Number.isSafeInteger(record.tool_retry_revision)||record.tool_retry_revision<1||!Number.isFinite(Date.parse(record.tool_retry_updated_at))||!Array.isArray(record.process_events)||!Array.isArray(record.site_cards))throw Error('工具结果尚未同步，请刷新历史后重试');
      if(!host.isConnected){host=Array.from(S.messagesEl.querySelectorAll('.ai-msg.assistant')).find(function(node){return node._msgRef&&(node._msgRef.id===record.id||node._msgRef.client_request_id===record.client_request_id);});if(!host)return;message=host._msgRef;card=Array.from(host.querySelectorAll('.ai-tool-result-card')).find(function(node){return node._aiToolResultEvent&&node._aiToolResultEvent.call_id===event.call_id;});if(!card){card=el('div',{class:'ai-tool-result-card'});host.insertBefore(card,host.querySelector('.ai-msg-bubble'));}}
      // Sibling retries can commit in order but reach the browser in reverse.
      // Keep the newest acknowledged metadata while finishing this step's UI.
      record=Object.assign({role:'assistant'},record);
      reconcileAiToolRetryMetadata([record],[message]);
      message.id=record.id;message.process_events=record.process_events;message.site_cards=record.site_cards;message.tool_retry_updated_at=record.tool_retry_updated_at;message.tool_retry_revision=record.tool_retry_revision;message._pendingSync=false;
      var feedback=data.feedback||{},callId=String(event.call_id||'');
      host.querySelectorAll('.ai-tool-step').forEach(function(step){if(step.getAttribute('data-tool-call-id')!==callId)return;step.classList.remove('is-error','is-running');step.classList.add('is-done');var icon=step.querySelector('.ai-tool-step-icon');if(icon)icon.textContent='';step._aiToolFeedback=Object.assign({},feedback,{retry_completed_at:record.tool_retry_updated_at});step.setAttribute('data-tool-summary',toolResultFeedback(feedback));step.querySelectorAll('.ai-tool-result-error').forEach(function(error){error.remove();});var status=step.querySelector('.ai-tool-step-status');if(status)status.textContent=toolResultFeedback(feedback)+' · 重试已保存';var round=step.closest('.ai-tool-round');if(round)updateToolRoundState(round);});
      host.querySelectorAll('.ai-tool-card[data-tool-call-id]').forEach(function(old){if(old.getAttribute('data-tool-call-id')===callId){var id=old.getAttribute('data-ai-card-id');if(host.__xtjAiCardIds)delete host.__xtjAiCardIds[id];old.remove();}});
      populateToolResultDisclosure(card,feedback);
      record.site_cards.filter(function(result){return result.tool_call_id===callId;}).forEach(function(result){renderAiToolCard(host,result,host.querySelector('.ai-msg-bubble'));});
      try{setAiHistoryCache(conversation,S.messages);}catch(_){}
      notify('这一步已更新并保存，原回答保留；可继续提问');
    } catch(error) {if(current()&&!abort.signal.aborted)notify(error.message||'工具重试失败');}
    finally {S._toolRetryFlights.delete(abort);if(retry.isConnected){retry.disabled=false;retry.textContent='重试这一步';}}
  }
  function populateToolResultDisclosure(card, event) {
    card._aiToolResultEvent=Object.assign({},event);
    var expanded = card.querySelector('button[aria-expanded="true"]');
    var previousPanel = card.querySelector('.ai-search-detail');
    var scrollTop = previousPanel ? previousPanel.scrollTop : 0;
    card.replaceChildren(); card.classList.add('ai-tool-inline-result');
    var items = Array.isArray(event.items) ? event.items : [];
    card.hidden = !event.error && !items.length;
    if (event.error) {
      card.appendChild(el('div', {class:'ai-tool-result-error',text:String(event.error).slice(0,240)}));
      if(event.retry_token){var retry=el('button',{type:'button',class:'ai-msg-act ai-tool-step-retry',text:'重试这一步'});retry.addEventListener('click',function(){retryAiToolStep(card,event,retry);});card.appendChild(retry);}
      return card;
    }
    var button=el('button',{type:'button',class:'ai-tool-result-card-title','aria-expanded':String(!!expanded)});
    button.appendChild(document.createTextNode(toolResultFeedback(event)));
    var arrow=el('span',{class:'ai-search-toggle','aria-hidden':'true',text:expanded?' ▾':' ▸'});button.appendChild(arrow);
    var panel=el('div',{class:'ai-search-detail',id:'ai-tool-results-'+(++toolResultListSeq)});
    panel.hidden=!expanded; panel.style.display='block'; button.setAttribute('aria-controls',panel.id);
    if(event.query)panel.appendChild(el('div',{class:'ai-search-detail-query',text:'搜索：'+String(event.query).slice(0,240)}));
    items.slice(0,10).forEach(function(item){
      if(!item || typeof item!=='object')return;
      var url=safeSearchUrl(item.url);if(!url)return;
      var row=el('div',{class:'ai-search-detail-item'});
      row.appendChild(el('a',{class:'ai-search-detail-title',href:url,target:'_blank',rel:'noopener noreferrer',text:String(item.title||url).slice(0,240)}));
      if(item.snippet)row.appendChild(el('div',{class:'ai-search-detail-snippet',text:String(item.snippet).slice(0,200)}));
      var meta=[safeSearchHost(url),item.source,item.published_at].filter(Boolean).join(' · ');
      if(meta)row.appendChild(el('div',{class:'ai-search-detail-source',text:meta}));
      panel.appendChild(row);
    });
    var total=Number.isInteger(event.items_total)&&event.items_total>0?event.items_total:items.length;
    if(event.items_truncated || items.length>10)panel.appendChild(el('div',{class:'ai-search-detail-more',text:'共 '+total+' 条结果，此处展示其中 '+Math.min(items.length,10)+' 条'}));
    button.onclick=function(e){
      e.stopPropagation();
      var opening=button.getAttribute('aria-expanded')!=='true';
      button.setAttribute('aria-expanded',String(opening));arrow.textContent=opening?' ▾':' ▸';
      if(panel.__aiDisclosureMotion)panel.__aiDisclosureMotion.cancel();
      panel.__aiDisclosureMotion=null;
      if(prefersReducedMotion() || typeof panel.animate!=='function'){panel.hidden=!opening;return;}
      if(opening)panel.hidden=false;
      var motion=panel.animate(opening ? [{opacity:0,transform:'translateY(2px)'},{opacity:1,transform:'translateY(0)'}] : [{opacity:1},{opacity:0}],{duration:opening?160:120,easing:'ease-out'});
      panel.__aiDisclosureMotion=motion;
      motion.onfinish=function(){if(panel.__aiDisclosureMotion!==motion)return;panel.hidden=!opening;panel.__aiDisclosureMotion=null;};
    };
    card.appendChild(button);card.appendChild(panel);panel.scrollTop=scrollTop;
    return card;
  }

  function toolDoneLabel(name) {
    var key = String(name || '');
    return TOOL_DONE_LABELS[key] || toolLabel(key);
  }

  // 汇总一个活动区"到底干了什么"，产出一行极简文案。
  //   countSource：activity.__searchCount（tool_result 里累加的真实结果条数）
  function toolActivityDoneLabel(activity) {
    if (!activity) return '工具调用完成';
    var names = [];
    var seen = {};
    try {
      var items = activity.querySelectorAll('[data-tool-name]');
      for (var i = 0; i < items.length; i++) {
        var n = String(items[i].getAttribute('data-tool-name') || '').trim();
        if (!n || seen[n]) continue;
        seen[n] = 1;
        names.push(n);
      }
    } catch (eNames) {}
    if (!names.length) return '工具调用完成';

    var searchKinds = 0, otherKinds = 0, lastOther = '';
    for (var k = 0; k < names.length; k++) {
      if (TOOL_SEARCH_KINDS[names[k]]) searchKinds++;
      else { otherKinds++; lastOther = names[k]; }
    }
    // 纯检索：用户点名的形态 —— 「已搜索 N 个网页」
    if (searchKinds > 0 && otherKinds === 0) {
      var n = Number(activity && activity.__searchCount || 0);
      // 后端多数 tool_result 带 count；拿不到条数时不硬编数字，退化成无数量措辞
      // ★ 只有拿到真实条数才报数字。绝不能用"工具种数"冒充 ——
      //   那会凭空造出「已搜索 2 个网页」这种数字（实际可能一个网页都没有）。
      if (n > 0) return '已搜索 ' + n + ' 个网页';
      return '已搜索网页';
    }
    // 只有一种非检索工具：「已调用天气工具」/「已调用 PDF 工具」
    if (otherKinds === 1 && searchKinds === 0) {
      var lb = toolDoneLabel(lastOther);
      // 拉丁字母开头的标签（PDF/JSON/QR）补一个空格，避免挤成「已调用PDF 工具」
      return '已调用' + (/^[A-Za-z]/.test(lb) ? ' ' : '') + lb;
    }
    // 混杂：不给一长串工具名（那是"丑"的根源），只报数量
    var totalKinds = names.length;
    return '已使用 ' + totalKinds + ' 个工具';
  }

  function ensureToolActivity(timeline) {
    if (!timeline) return null;
    var activity = timeline.querySelector('.ai-tool-activity');
    if (activity) return activity;
    activity = el('div', { class: 'ai-tool-activity' });
    var head = el('div', {
      class: 'ai-tool-activity-head',
      role: 'button',
      tabindex: '0',
      'aria-expanded': 'true',
      title: '点击收起/展开工具活动'
    });
    head.appendChild(el('span', { class: 'ai-tool-activity-icon', 'aria-hidden': 'true' }));
    var headLabel = el('span', { class: 'ai-tool-activity-label', text: '正在使用工具' });
    head.appendChild(headLabel);
    head.appendChild(el('span', { class: 'ai-tool-activity-count', text: '' }));
    head.appendChild(el('span', { class: 'ai-tool-activity-caret', 'aria-hidden': 'true' }));
    activity.appendChild(head);
    var body = el('div', { class: 'ai-tool-activity-body' });
    activity.appendChild(body);
    // ★ 折叠交互放在活动区**摘要行**上；轮次自己的摘要行仍然可独立折叠明细。
    function toggleActivity() {
      // 运行中不允许收起：进度是用户此刻唯一想看的东西
      if (activity.classList.contains('is-running')) return;
      var collapsed = activity.classList.toggle('is-collapsed');
      activity.__userCollapsed = collapsed;
      try { head.setAttribute('aria-expanded', collapsed ? 'false' : 'true'); } catch (eArA) {}
    }
    head.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      toggleActivity();
    });
    head.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
        ev.preventDefault();
        toggleActivity();
      }
    });
    // ★ 2026-09-28（方案 C）：记录活动区起点，用于完成后在摘要行显示「用时 X.Xs」。
    //   ChatGPT / Claude 都有这个——低成本高感知，让人知道"它确实干了活"。
    activity.__startedAt = Date.now();
    activity.__body = body;
    timeline.appendChild(activity);
    return activity;
  }

  // 取活动区 body（没有就创建）。轮次与"整理中"占位一律挂到这里，
  // 保证二者在同一层级、共享同一套样式与折叠行为。
  function toolActivityBody(timeline) {
    if (!timeline) return null;
    var activity = ensureToolActivity(timeline);
    if (!activity) return null;
    return activity.__body || activity.querySelector('.ai-tool-activity-body');
  }

  // ★ 2026-09-28（方案 A）：活动区总摘要刷新。
  //   汇总所有轮次的条目数与成败数，外加"整理中"是否仍在进行。
  //   全部轮次收敛后：整区加 is-done、自动折叠为一行（与单轮的行为一致，
  //   只是收敛层级从"每轮"上升到"整个活动区"，历史明细不再堆在屏幕上）。
  function updateToolActivity(activity) {
    if (!activity) return;
    var rounds = activity.querySelectorAll('.ai-tool-round');
    var totalRounds = rounds.length;
    // ★ 2026-09-28 修复：不能在这里直接 return。
    //   存在"只有「整理中」占位、还没有任何轮次"的中间态（后端先把
    //   tool_pending/organizing 推过来、tool_calls 稍后才到）。原写法
    //   在这种状态下直接退出，活动区头一直停在初始文案「正在使用工具」，
    //   既不显示"正在整理结果"，也无法在占位结束后收敛。
    var totalSteps = 0, totalDone = 0, totalFailed = 0, runningRounds = 0, runningSteps = 0;
    for (var i = 0; i < totalRounds; i++) {
      var steps = rounds[i].querySelectorAll('.ai-tool-step');
      var roundRunning = rounds[i].classList.contains('is-running');
      if (roundRunning) runningRounds++;
      for (var j = 0; j < steps.length; j++) {
        totalSteps++;
        if (steps[j].classList.contains('is-done')) totalDone++;
        else if (steps[j].classList.contains('is-error')) totalFailed++;
        else if (steps[j].classList.contains('is-running')) runningSteps++;
      }
    }
    // "整理中"占位仍在跑 → 整区不能算完成（否则摘要行会显示"已完成"但下面还在转）
    var organizing = activity.querySelector('.ai-tool-organizing');
    var organizingRunning = !!(organizing && organizing.classList.contains('is-running'));
    // 直挂活动区 body 的条目（典型是"整理中"占位，不属于任何轮次）。
    // ★★★ 2026-09-28 二次修复（用户报障：「整理中已显示完成，头还在转圈」）：
    //   上一版用 `totalSteps > 0 && runningRounds === 0 && ...` 判定 settled，
    //   在「只有一个 organizing 占位、压根没有 .ai-tool-round」的场景下
    //   totalSteps 恒为 0 → settled 恒为 false → 头行永远停在"正在使用工具"
    //   且旋转环不停，哪怕占位自己已经变成"完成"。
    //   根因：totalSteps 只统计了**轮次内**的条目，漏掉了直挂 body 的那部分。
    //   现把两部分合并统计，并以"是否存在任何未收敛证据"为准，
    //   而不是用 totalSteps>0 这种粗暴前置条件。
    var looseSteps = activity.querySelectorAll('.ai-tool-activity-body > .ai-tool-step');
    for (var k = 0; k < looseSteps.length; k++) {
      var ls = looseSteps[k];
      var isOrg = ls.classList.contains('ai-tool-organizing');
      var lsRunning = ls.classList.contains('is-running');
      // organizing 占位单独由 organizingRunning 表达"仍在进行"，这里不重复计入
      if (isOrg) continue;
      totalSteps++;
      if (ls.classList.contains('is-done')) totalDone++;
      else if (ls.classList.contains('is-error')) totalFailed++;
      else if (lsRunning) runningSteps++;
    }
    // 是否还有"正在进行"的证据：运行中的轮次 / 运行中的条目 / 运行中的占位
    var stillRunning = runningRounds > 0 || runningSteps > 0 || organizingRunning;
    // settled 的充分条件：有条目（含占位）且再无任何进行中证据。
    // 用 (totalSteps + (organizing ? 1 : 0)) > 0 代替原 totalSteps > 0 ——
    // 后者在"只有占位"的场景下恒 false，正是本次线上缺陷。
    var hasAnyContent = (totalSteps + (organizing ? 1 : 0)) > 0;
    var settled = hasAnyContent && !stillRunning;

    var icon = activity.querySelector('.ai-tool-activity-icon');
    var label = activity.querySelector('.ai-tool-activity-label');
    var count = activity.querySelector('.ai-tool-activity-count');
    var head = activity.querySelector('.ai-tool-activity-head');

    if (settled) {
      setClassOnce(activity, 'is-running', false);
      setClassOnce(activity, 'is-done', true);
      var activityCollapsed = inProcessRail(activity) ? false : (typeof activity.__userCollapsed === 'boolean' ? activity.__userCollapsed : totalFailed === 0);
      setClassOnce(activity, 'is-collapsed', !!(activityCollapsed));
      if (head) { try { head.setAttribute('aria-expanded', activityCollapsed ? 'false' : 'true'); } catch (eArA2) {} }
      // ★ 2026-09-28 修复（失败态视觉缺失）：
      //   CSS 为失败态准备了 `.ai-tool-activity.is-done.is-error .ai-tool-activity-icon::before
      //   {content:'!'}`，但 JS 从来没给容器加过 is-error（is-error 只加在条目上），
      //   而这里写入的 ⚠️ emoji 又被 CSS 的 `font-size:0; text-indent:-999px` 隐身 ——
      //   于是成功失败长得一模一样（都是绿勾），只有文字里能看出差别。
      if (totalFailed > 0) activity.classList.add('is-error');
      else setClassOnce(activity, 'is-error', false);
      if (icon) setTextOnce(icon, totalFailed > 0 ? '⚠️' : '✅');
      // ★ 2026-09-28（方案 C）：用时只在**首次**收敛时锁定。
      //   若每次刷新都重算，中途展开/再收敛会让耗时一直涨，与"这次工具花了多久"的语义不符。
      if (activity.__elapsedMs === undefined) {
        var startedAt = Number(activity.__startedAt || 0);
        activity.__elapsedMs = startedAt ? Math.max(0, Date.now() - startedAt) : 0;
      }
      // 用时放在右侧 count 位：左边是"做了什么"，右边是"花了多久"，各司其职。
      // <1s 不显示（"用时 0.2s"既无信息量又像是卡顿）；≥100s 转分钟避免数字过长。
      var elapsedText = '';
      if (activity.__elapsedMs >= 1000) {
        var elapsedSec = activity.__elapsedMs / 1000;
        elapsedText = elapsedSec >= 100
          ? ('用时 ' + Math.round(elapsedSec / 60) + 'min')
          : ('用时 ' + elapsedSec.toFixed(1) + 's');
      }
      // ★★★ 2026-09-29（用户报障：「正文上面还要写调用几个工具，真的很丑」）：
      //   完成态摘要改走 toolActivityDoneLabel —— 搜索类「已搜索 N 个网页」、
      //   单类「已调用天气工具」、混杂「已使用 N 个工具」，对齐 ChatGPT 的
      //   "Searched 3 sites" / Claude 的行式收敛形态。
      //   ★ elapsedText 仍然计算但**不再上屏**：用户明确嫌"用时 X.Xs"丑。
      //     这里保留 __elapsedMs 的写入是**必需的** —— running 分支靠
      //     "__elapsedMs !== undefined" 识别"曾收敛过 → 当下是新一轮"来解锁重算
      //     （M4 多轮计时复位修复）。若删掉赋值，该解锁永不触发，多轮场景
      //     "用时"会回退成首轮快照。故：算、但不用。
      var doneText = toolActivityDoneLabel(activity);
      if (totalFailed > 0) doneText += '（' + totalFailed + ' 个失败）';
      if (label) setTextOnce(label, doneText);
      // count 位清空：不再显示"用时"，也不显示"N/M 完成"这类过程计数
      if (count) setTextOnce(count, '');
      // ★ 补搬（对应上面①）：正文先到时 content 分支搬了个寂寞（工具区尚未创建），
      //   这里在"工具刚刚全部收敛"这个时机再问一次 —— 此时正文已在，理应归位到下方。
      //   moveToolAreaBelowBubble 是幂等的，重复调用无副作用。
      try {
        var _host = (activity.closest && activity.closest('.ai-msg')) || null;
        if (!_host) {
          var _p = activity.parentNode;
          while (_p && _p !== document.body && _p.querySelector && !_p.querySelector('.ai-msg-bubble')) _p = _p.parentNode;
          _host = _p;
        }
        if (_host && _host.querySelector) moveToolAreaBelowBubble(_host);
      } catch (eMoveLate) {}
    } else {
      // ★ 2026-09-28 修复（多轮/补搜场景"用时"显示的是**第一轮**的耗时）：
      //   原 __elapsedMs 首次收敛后就锁死、__startedAt 也从不复位。但工具可以
      //   **分多轮跑**（后端每轮 tool_calls 前会推一段 narration content），
      //   第一轮结束时 __elapsedMs 就被锁定；第二轮再跑时不重算，
      //   最终展示第一轮快照（体感 30s 却写着 3.2s —— 典型的"它在骗我"）。
      //   识别"新一轮开始了"：计时若已锁定过，说明中途发生过收敛，
      //   当下必然是新一轮 → 解锁并把起点拨到现在。
      if (activity.__elapsedMs !== undefined) {
        delete activity.__elapsedMs;
        activity.__startedAt = Date.now();
      }
      setClassOnce(activity, 'is-running', true);
      activity.classList.remove('is-done', 'is-collapsed');
      if (head) { try { head.setAttribute('aria-expanded', 'true'); } catch (eArA3) {} }
      if (icon) setTextOnce(icon, '⏳');
      if (label) {
        // ★ 2026-09-28（D3 续）：文案分工
        //   活动区头 = **状态**，"整理中"占位 = **具体动作**（"整理检索结果并作答"）。
        //   两者若都写"整理"，就是同义反复（真实渲染里表现为上下两行说同一件事）。
        //   organizing 期间头行收敛为"正在使用工具"，动作交给占位行。
        label.textContent = totalRounds > 1
          ? ('正在使用工具（第 ' + totalRounds + ' 轮）')
          : '正在使用工具';
      }
      if (count) {
        // ★ 2026-09-29：运行中也清空计数。原「1/2 完成」这类过程计数偏技术面，
        //   而进度本身已由下方工具行的 spinner 直观表达，再叠一层数字就是噪音。
        setTextOnce(count, '');
      }
    }
  }

  // 从任意节点反查相关的活动区并刷新（供轮次/占位状态变化后联动调用）。
  // ★★★ 2026-09-28 修复（用户报障：「整理中已完成，上面的头还在转圈」）：
  //   原实现只用 `node.closest('.ai-tool-activity')`，而 closest **只朝祖先方向**查找。
  //   但多数调用点传入的是**外层容器**（assistantNode / .ai-tool-timeline），
  //   活动区是它们的**后代** → closest 恒返回 null → 活动区摘要从不刷新，
  //   于是即使在条目的"整理中"已经变成"完成"、正文也开始渲染，
  //   活动区头的旋转环与"正在使用工具"文案仍然一直转。
  //   改为双向查找：
  //     ① 向上：节点本身/祖先就是活动区（进度中最常见的形态）；
  //     ② 向下：节点是容器，其内部包含活动区（settleOrganizingStep /
  //        clearAssistantTransientStatus 传 assistantNode 时属这种）；
  //     ③ 容器内可能有多个活动区（理论上极少），全部刷新。
  function refreshOwningToolActivity(node) {
    if (!node) return;
    var activity = null;
    try { activity = node.closest ? node.closest('.ai-tool-activity') : null; } catch (eCl) {}
    if (activity) { updateToolActivity(activity); return; }
    var list = null;
    try { list = node.querySelectorAll ? node.querySelectorAll('.ai-tool-activity') : null; } catch (eQ) {}
    if (!list) return;
    for (var i = 0; i < list.length; i++) {
      try { updateToolActivity(list[i]); } catch (eUp) {}
    }
  }

  // ★ 2026-09-22 新增：统一构造「工具轮次」容器。
  //   结构：摘要行（旋转环 + 文案 + 计数 + 折叠箭头）+ 可折叠条目区。
  //   收起/展开用 grid-template-rows 平滑过渡，完成后自动折叠为一行，
  //   这是 ChatGPT / Codex 那种"工具步骤可折叠"的手感来源。
  //   三处创建点（tool_calls / tool_pending / tool_error）此前各写一遍 DOM，
  //   结构不一致时 CSS 折叠会失效，故统一收敛到本函数。
  //   ★ 2026-09-28（方案 A）：轮次不再自带独立外框，改为活动区内的一段；
  //   调用方需把返回的 box 挂到 toolActivityBody(timeline) 下（见各处调用点）。
  function createToolRound(labelText, roundKey) {
    var box = el('div', { class: 'ai-tool-round is-running' });
    if (roundKey) box.setAttribute('data-tool-round', roundKey);
    var head = el('div', {
      class: 'ai-tool-round-head',
      role: 'button',
      tabindex: '0',
      'aria-expanded': 'true',
      title: '点击收起/展开工具明细'
    });
    head.appendChild(el('span', { class: 'ai-tool-round-icon', 'aria-hidden': 'true' }));
    head.appendChild(el('span', { class: 'ai-tool-round-label', text: labelText || '调用工具' }));
    head.appendChild(el('span', { class: 'ai-tool-round-count', text: '' }));
    head.appendChild(el('span', { class: 'ai-tool-round-caret', 'aria-hidden': 'true' }));
    box.appendChild(head);
    var wrap = el('div', { class: 'ai-tool-round-list-wrap' });
    var list = el('div', { class: 'ai-tool-round-list' });
    wrap.appendChild(list);
    box.appendChild(wrap);
    function toggleRound() {
      // 运行中不允许收起：进度是用户此刻唯一想看的东西
      if (box.classList.contains('is-running')) return;
      var collapsed = box.classList.toggle('is-collapsed');
      box.__userCollapsed = collapsed;
      try { head.setAttribute('aria-expanded', collapsed ? 'false' : 'true'); } catch (eAr) {}
    }
    head.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      toggleRound();
    });
    head.addEventListener('keydown', function(ev) {
      if (ev.key === 'Enter' || ev.key === ' ' || ev.key === 'Spacebar') {
        ev.preventDefault();
        toggleRound();
      }
    });
    return { box: box, head: head, list: list };
  }

  // ★ 2026-09-17 新增：工具轮次状态收敛。
  //   一个"轮次"= 一次 tool_calls 事件产生的并行工具集合。
  //   运行中：摘要行显示「并行调用 N 个工具 · x/y 完成」，条目各自显示「搜索中」；
  //   全部完成：摘要行改为「✅ N 个工具已完成」，整轮加 is-done 停止动画，
  //   条目图标由 🔍 换成 ✅、状态文字换成「已完成」——即用户要求的
  //   「全部搜索完之后就把搜索中那些字和图标换成已完成」。
  function updateToolRoundState(roundBox) {
    if (!roundBox) return;
    var steps = roundBox.querySelectorAll('.ai-tool-step');
    var total = steps.length;
    // ★ 2026-09-28 修复（零条目轮次永不收敛）：
    //   原写法 `if (!total) return;` —— 空轮次连 is-running 都不会被摘掉，
    //   于是摘要行一直挂着"正在调用工具"、整轮永远处于进行态，
    //   反过来让 updateToolActivity 的 runningRounds>0 恒真、活动区永不收敛。
    //   而注释里专门为此写的 forceSettleToolRound 在全文件竟然没有调用点。
    //   真实来源：tool_calls 的 evt.tools 为空（一条都没建）、
    //   或所有条目都被复用到别的轮次。
    //   处理：无条目时视为"已收敛"，走终态落定（而不是直接 return）。
    if (!total) {
      roundBox.classList.remove('is-running');
      roundBox.classList.add('is-done');
      roundBox.classList.toggle('is-collapsed', roundBox.__userCollapsed !== false);
      var emptyHead = roundBox.querySelector('.ai-tool-round-head');
      if (emptyHead) emptyHead.setAttribute('aria-expanded', roundBox.__userCollapsed === false ? 'true' : 'false');
      var emptyLabel = roundBox.querySelector('.ai-tool-round-label');
      if (emptyLabel) emptyLabel.textContent = '未调用工具';
      try { refreshOwningToolActivity(roundBox); } catch (eEmptyRoundAct) {}
      return;
    }
    var done = 0, failed = 0;
    for (var i = 0; i < total; i++) {
      if (steps[i].classList.contains('is-done')) done++;
      else if (steps[i].classList.contains('is-error')) failed++;
    }
    var settled = (done + failed) >= total;
    var icon = roundBox.querySelector('.ai-tool-round-icon');
    var label = roundBox.querySelector('.ai-tool-round-label');
    var count = roundBox.querySelector('.ai-tool-round-count');

    if (settled) {
      roundBox.classList.remove('is-running');
      roundBox.classList.add('is-done');
      // ★ 2026-09-22：整轮结束后自动折叠为一行（Codex 手感）。
      //   用户仍可点摘要行展开回看明细，屏幕上不再留一坨历史条目。
      var roundCollapsed = inProcessRail(roundBox) ? false : (typeof roundBox.__userCollapsed === 'boolean' ? roundBox.__userCollapsed : failed === 0);
      roundBox.classList.toggle('is-collapsed', roundCollapsed);
      var caretHost = roundBox.querySelector('.ai-tool-round-head');
      if (caretHost) {
        try { caretHost.setAttribute('aria-expanded', roundCollapsed ? 'false' : 'true'); } catch (eAr2) {}
      }
      // ★ 2026-09-28 修复（同上：轮次容器也需要 is-error，否则 `.ai-tool-round.is-error
      //   .ai-tool-round-icon::before{content:'!'}` 永远不生效）
      if (failed > 0) roundBox.classList.add('is-error');
      else roundBox.classList.remove('is-error');
      if (icon) icon.textContent = failed > 0 ? '⚠️' : '✅';
      if (label) {
        // ★ 2026-09-29：轮次摘要同步去掉"已完成 N 个工具"的横幅措辞（用户嫌丑）。
        //   活动区 head 已改极简，轮次里若还写着"已完成 N 个工具"，展开明细
        //   照样是一句横幅。展开区只需中性计数，成败交给图标与各条目自身表达。
        label.textContent = failed > 0
          ? (total + ' 个工具（' + failed + ' 个失败）')
          : (total + ' 个工具');
      }
      if (count) count.textContent = '';
    } else {
      roundBox.classList.add('is-running');
      roundBox.classList.remove('is-done', 'is-collapsed');
      var caretHost2 = roundBox.querySelector('.ai-tool-round-head');
      if (caretHost2) {
        try { caretHost2.setAttribute('aria-expanded', 'true'); } catch (eAr3) {}
      }
      if (icon) icon.textContent = '⏳';
      if (label) label.textContent = total > 1 ? ('正在调用 ' + total + ' 个工具') : '正在调用工具';
      if (count) count.textContent = (done + failed) + '/' + total + ' 完成';
    }
    // ★ 2026-09-28（方案 A）：轮次状态变化后联动刷新**活动区总摘要**。
    //   收敛层级从"每轮各自一行"上升到"整个活动区一行"，多轮场景下
    //   历史明细统一收进活动区，不再在屏幕上堆成一串孤立小块。
    try { refreshOwningToolActivity(roundBox); } catch (eActRef) {}
  }

  // ★★★ 2026-09-22 修复（用户报障：「工具明明完成了、回复也出来了，'整理检索结果并作答'
  //   还一直转圈，每条回复、每次用工具都这样，根本停不下来」）：
  //   根因 —— 这个占位步骤是 append 到 `.ai-tool-timeline`（**轮次容器之外**）的，
  //   而收敛逻辑有两条且都覆盖不到它：
  //     ① updateToolRoundState / forceSettleToolRound 只遍历 `.ai-tool-round` 内部的
  //        `.ai-tool-step`，它是 timeline 的直接子节点，不在任何 round 里 → 永不命中；
  //     ② clearAssistantTransientStatus 里的 `.ai-tool-status` 容器循环虽然会
  //        `classList.remove('is-running')`，但 CSS 的旋转动画是挂在
  //        `.ai-tool-organizing .ai-tool-step-icon::before` 上的**无条件 infinite 动画**，
  //        只有加 `.is-done` 才会被换成静态 ✓ —— 光去 is-running 完全停不下来。
  //   另外它唯一被"正常"收敛的时机是 `content` 事件（正文首字到达），而带思考的
  //   回复正文来得晚（甚至先出一大段 reasoning 再出正文），这段空窗用户看到的就是
  //   一个永远在转的圈。
  //   修复：抽出统一的收敛函数，在所有终态路径（done / content / error / 中断 /
  //   超时 / 切换会话）都调用它，并**必须加 .is-done**（而非只去 is-running）。
  function settleOrganizingStep(node, opts) {
    if (!node) return;
    opts = opts || {};
    var host = node;
    // 兼容传入的可能是明细子节点（如 assistantNode 之外的局部容器）
    var list;
    try { list = host.querySelectorAll('.ai-tool-organizing'); } catch (eQ) { return; }
    for (var i = 0; i < list.length; i++) {
      var step = list[i];
      if (step.classList.contains('is-done')) continue;
      var ok = opts.failed !== true;
      step.classList.remove('is-running');
      step.classList.add(ok ? 'is-done' : 'is-error');
      var icon = step.querySelector('.ai-tool-step-icon');
      // 图标文字在此类步骤里被 font-size:0 隐藏，图形由 CSS ::before 绘制；
      // 写回文字保持语义完整（同时 .is-done 会覆盖 ::before 为静态 ✓）。
      if (icon) icon.textContent = ok ? '✍️' : '⚠️';
      var st = step.querySelector('.ai-tool-step-status');
      if (st) {
        var cur = String(st.textContent || '');
        // ★★★ 2026-09-28（用户三次报障收敛点：「他竟然整理好了，不应该把
        //   整理中三个字变成整理完成吗？」）：落定文案必须是**整理完成**，
        //   而不是裸的「完成」——用户盯着的那行字是「整理检索结果并作答 ·
        //   整理中」，收杆时把「整理中」原位替换成「整理完成」，
        //   交互叙事才闭合（运行中 → 完成，原位变化，不新增条目）。
        if (!cur || /整理|中|正在/.test(cur)) st.textContent = ok ? '整理完成' : '整理失败';
      }
    }
    // ★ 2026-09-28（方案 A）："整理中"收敛后同样要刷新活动区总摘要，
    //   否则它会一直停在"正在整理结果"而下面已经全是完成态。
    //   ★★ 二次修复：宿主可能是 assistantNode（活动区是它的**后代**），
    //      refreshOwningToolActivity 已改为双向查找，这里直接调用即可。
    try { refreshOwningToolActivity(host); } catch (eSettleAct) {}
    // ★★★ 2026-09-28 修复（用户报障：「条目显示完成了、活动区头还在转圈」）：
    //   organizing 占位被收敛后，**轮次容器自己**（.ai-tool-round.is-running）
    //   与活动区（.ai-tool-activity.is-running）的进行态并没有被清掉 ——
    //   它们不在 organizing 的 DOM 子树里，本函数上面的循环只处理
    //   .ai-tool-organizing 本身。结果是：占位行显示"完成"，但活动区头的
    //   旋转环与"正在使用工具"文案继续转；updateToolActivity 又因为
    //   runningRounds > 0 判不出 settled，循环自锁。
    //   这里在宿主范围内把所有工具轮次/活动区的进行态一并落定。
    try {
      var _settleRounds = host.querySelectorAll('.ai-tool-round.is-running');
      for (var _sr = 0; _sr < _settleRounds.length; _sr++) {
        var _srEl = _settleRounds[_sr];
        // 轮次内若仍有真实条目在跑，交给它们各自的 tool_result 收敛，不越权
        var _srRunningSteps = _srEl.querySelectorAll('.ai-tool-round-list .ai-tool-step.is-running');
        var _srHasLive = false;
        for (var _ss = 0; _ss < _srRunningSteps.length; _ss++) {
          if (!_srRunningSteps[_ss].classList.contains('ai-tool-organizing')) { _srHasLive = true; break; }
        }
        if (_srHasLive) continue;
        _srEl.classList.remove('is-running');
        _srEl.classList.add('is-done', 'is-collapsed');
      }
      var _settleActs = host.querySelectorAll('.ai-tool-activity.is-running');
      for (var _sa = 0; _sa < _settleActs.length; _sa++) {
        var _actEl = _settleActs[_sa];
        // 与上面同理：活动区内还有真实条目在跑时不强行落定
        var _actLiveSteps = _actEl.querySelectorAll('.ai-tool-step.is-running');
        var _actHasLive = false;
        for (var _as = 0; _as < _actLiveSteps.length; _as++) {
          var _asEl = _actLiveSteps[_as];
          if (_asEl.classList.contains('ai-tool-organizing')) continue;
          _actHasLive = true; break;
        }
        if (_actHasLive) continue;
        try { updateToolActivity(_actEl); } catch (eUpA) {}
      }
    } catch (eSettleRounds) {}
  }

  // 找到某条目所属的轮次并刷新它；用于 tool_result / tool_error 之后收敛
  function refreshOwningToolRound(stepEl) {
    if (!stepEl) return;
    var round = stepEl.closest ? stepEl.closest('.ai-tool-round') : null;
    if (round) updateToolRoundState(round);
  }
  // ★ 2026-09-15：终态强制收敛某个轮次（用于中断/超时/错误收尾）。
  //   与 updateToolRoundState 的区别：不依赖子条目状态，直接把整轮置为终态，
  //   停掉所有跳动动画，避免用户看到"流已结束但轮次还在转圈"。
  function forceSettleToolRound(roundBox) {
    if (!roundBox) return;
    var steps = roundBox.querySelectorAll('.ai-tool-step');
    for (var i = 0; i < steps.length; i++) {
      var st = steps[i];
      if (st.classList.contains('is-running')) {
        st.classList.remove('is-running');
        st.classList.add('is-done');
        var stIcon = st.querySelector('.ai-tool-step-icon');
        var stStatus = st.querySelector('.ai-tool-step-status');
        if (stIcon) stIcon.textContent = '✅';
        if (stStatus) stStatus.textContent = '已完成';
      }
    }
    updateToolRoundState(roundBox);
    if (roundBox.classList.contains('is-running')) {
      // 理论上 updateToolRoundState 已处理；这里兜底，防止零条目的空轮次卡住
      roundBox.classList.remove('is-running');
      roundBox.classList.add('is-done');
      var bi = roundBox.querySelector('.ai-tool-round-icon');
      var bl = roundBox.querySelector('.ai-tool-round-label');
      var bc = roundBox.querySelector('.ai-tool-round-count');
      if (bi) bi.textContent = '✅';
      if (bl) bl.textContent = '工具调用结束';
      if (bc) bc.textContent = '';
      // ★ 2026-09-28（方案 A）：兜底路径也要刷新活动区，否则总摘要会残留进行态
      try { refreshOwningToolActivity(roundBox); } catch (eForceAct) {}
    }
  }

  function scrollToBottom(container, force) {
    if (!container) return;
    var follows=container.id==='dtMessages'?container._aiFollow!==false:S.autoScrollPinned;
    if (!force && !follows) return;
    if (container._dtScrollRaf) return;
    container._dtScrollRaf = true;
    var run = function() {
      container._dtScrollRaf = false;
      if (container.isConnected === false) return;
      if(!force && (container.id==='dtMessages'?container._aiFollow===false:!S.autoScrollPinned))return;
      try { container.scrollTop = container.scrollHeight; } catch (e) {}
    };
    // Scroll before paint of this frame. A later animation frame lets the new
    // text appear, then the view jumps down to catch it.
    try {
      if (typeof queueMicrotask === 'function') queueMicrotask(run);
      else Promise.resolve().then(run);
    } catch (e2) {
      container._dtScrollRaf = false;
      try { container.scrollTop = container.scrollHeight; } catch (e3) {}
    }
  }

  // ★ 2026-09-29（审计 S4「发送按钮从不禁用，可并行开多条流」）：
  //   现象：网络慢时连点发送/连按回车，界面出现两条用户消息和两条并行 AI 回复，
  //   停止按钮只能停掉最后一条，前一条的「思考中」永远转；额度按次数重复扣。
  //   修法：发送期间把发送按钮置为 disabled（视觉上直接挡住连点），
  //   任何收尾路径（成功/失败/中止/超时）都会重新启用；只改 disabled，
  //   不触碰 dock bar / dock capsule 相关任何代码。
  function setAiSendBtnDisabled(disabled) {
    var btn = S.sendBtnEl;
    if (!btn) return;
    try { btn.disabled = !!disabled; } catch (e) {}
  }

  function updateInputMetrics() {
    var root = getAiRoot();
    var bar = S.inputBarEl;
    if (!root || !bar) return;
    var input=S.inputEl,html=document.documentElement,keyboard=root.classList.contains('ai-keyboard-open')||html.classList.contains('xtj-keyboard-open'),viewport=window.visualViewport,visibleHeight=root.getBoundingClientRect().height;
    if(!html.classList.contains('xtj-ios-viewport')&&viewport)visibleHeight=Math.min(visibleHeight,viewport.height);
    root.classList.toggle('ai-composer-compact',keyboard&&visibleHeight>0&&visibleHeight<400);
    if(input&&root.contains(input)){
      var maxHeight='';
      if(keyboard&&visibleHeight>0){var header=root.querySelector('.ai-chat-header'),available=visibleHeight-(header?header.offsetHeight:0),fixedHeight=bar.offsetHeight-input.offsetHeight,minHeight=Math.max(38,parseFloat(getComputedStyle(input).minHeight)||0);maxHeight=Math.max(minHeight,Math.min(120,available-fixedHeight-24))+'px';}
      if(input.style.maxHeight!==maxHeight)input.style.maxHeight=maxHeight;
    }
    root.style.setProperty('--ai-input-height', Math.max(64, bar.offsetHeight || 0) + 'px');
    var rootBounds=root.getBoundingClientRect(),barBounds=bar.getBoundingClientRect();
    var chatHeader=root.querySelector('.ai-chat-header');
    root.style.setProperty('--ai-header-height', (chatHeader ? chatHeader.offsetHeight : 56) + 'px');
    if(rootBounds.height>0 && barBounds.height>0)root.style.setProperty('--ai-new-content-bottom',Math.max(12,rootBounds.bottom-barBounds.top+12)+'px');
  }

  function updateResearchPromptPosition(messagesEl) {
    var panel=document.getElementById('panelDeepThink');
    if(!panel || !messagesEl || panel.classList.contains('hidden'))return;
    var bounds=panel.getBoundingClientRect(),area=messagesEl.getBoundingClientRect();
    if(bounds.height>0 && area.height>0)panel.style.setProperty('--dt-new-content-bottom',Math.max(12,bounds.bottom-area.bottom+12)+'px');
  }

  function maybeRestoreEmptyState(messagesEl) {
    if (!messagesEl) return;
    if (messagesEl.querySelector('.ai-msg')) return;
    if (messagesEl.querySelector('.ai-chat-empty')) return;
    messagesEl.innerHTML = '';
    appendEmptyState(messagesEl);
  }

  function setThinkingExpanded(container, expanded, messagesEl) {
    if (!container) return;
    var toggle = container.querySelector('.ai-thinking-toggle');
    var panel = container.querySelector('.ai-thinking-panel');
    var caret = container.querySelector('.ai-thinking-caret');
    if (!toggle || !panel || !caret) return;
    container.classList.toggle('expanded', !!expanded);
    toggle.setAttribute('aria-expanded', expanded ? 'true' : 'false');
    caret.textContent = '\u25be';
    if (messagesEl && expanded) revealThinking(container, messagesEl);
  }

  function revealThinking(container, messagesEl) {
    if (!container || !messagesEl) return;
    function place() {
      if (!container.isConnected || !messagesEl.isConnected) return;
      var anchor = container.querySelector('.ai-thinking-toggle') || container;
      var panel = container.querySelector('.ai-thinking-panel');
      var view = messagesEl.getBoundingClientRect();
      var top = anchor.getBoundingClientRect();
      var bottom = panel ? panel.getBoundingClientRect().bottom : top.bottom;
      var root = messagesEl.closest('#aiChatRoot') || messagesEl;
      var header = 0, input = 0;
      try {
        var metrics = getComputedStyle(root);
        header = parseFloat(metrics.getPropertyValue('--ai-header-height')) || 0;
        input = parseFloat(metrics.getPropertyValue('--ai-input-height')) || 0;
      } catch (eMetrics) {}
      var topLimit = view.top + Math.max(8, header + 8);
      var bottomLimit = view.bottom - Math.max(12, input + 8);
      if (top.top >= topLimit && bottom <= bottomLimit) return;
      var delta = top.top - topLimit;
      if (bottom - top.top < bottomLimit - topLimit && bottom > bottomLimit) delta = bottom - bottomLimit;
      if (delta) messagesEl.scrollTop += delta;
    }
    requestAnimationFrame(place);
    setTimeout(place, 320);
  }

  function formatThinkingElapsed(ms) {
    var elapsed = Math.max(0, Number(ms) || 0);
    // 不足 1 秒按 1s 显示。真正的 0 只留给未开始或未测到的计时。
    if (elapsed > 0 && elapsed < 1000) return '1s';
    var totalSeconds = Math.floor(elapsed / 1000);
    if (totalSeconds < 60) return totalSeconds + 's';
    var minutes = Math.floor(totalSeconds / 60);
    var seconds = totalSeconds % 60;
    return seconds > 0 ? (minutes + 'm' + seconds + 's') : (minutes + 'min');
  }

  // 统一的「已思考 X」标签。时长未知（服务端没测到 / 为 0）时返回 fallback，
  // 避免任何调用点再拼出「已思考 0s」。
  function thinkingElapsedLabel(ms, fallback) {
    var value = Number(ms);
    if (!isFinite(value) || value <= 0) return fallback || '';
    return '已思考 ' + formatThinkingElapsed(value);
  }

  function setThinkingStatus(node, text) {
    if (!node || !node.querySelector) return;
    var label = node.querySelector('.ai-thinking-label');
    if (!label) return;
    label.textContent = text || '思考';
  }

  // ★ 2026-09-17 新增：标记「思考正在进行」。
  //   作用：① 让 CSS 能给标题加一层轻微流动的高光，明确"还在实时产出"，
  //         与"思考已结束"的静态观感区分开；
  //         ② 提供稳定的状态锚点，便于收尾时统一清除，避免残留动画。
  function setThinkingActive(node, active) {
    if (!node || !node.classList) return;
    try {
      if (active) { delete node.dataset.phase; node.classList.remove('is-preparing'); }
      if (active) node.classList.add('is-thinking');
      else node.classList.remove('is-thinking');
    } catch (e) {}
  }

  function createThinkingTimer(reasoningNode) {
    var intervalId = null;
    var startedAt = null;
    var stopped = false;
    var elapsedMs = 0;

    function update(prefix, elapsedMs) {
      if (!reasoningNode || !reasoningNode.isConnected) return;
      setThinkingStatus(reasoningNode, prefix + ' ' + formatThinkingElapsed(elapsedMs));
    }

    function begin() {
        if (stopped || intervalId) return;
        startedAt = Date.now();
        update('正在思考中', elapsedMs);
        setThinkingActive(reasoningNode, true);
        intervalId = setInterval(function() {
          if (!reasoningNode || !reasoningNode.isConnected) return;
          update('正在思考中', elapsedMs + Date.now() - startedAt);
        }, 500);
    }
    return {
      start: begin,
      resume: function() { if (stopped) { stopped = false; begin(); } },
      stop: function() {
        if (!stopped && startedAt != null) elapsedMs += Math.max(0, Date.now() - startedAt);
        if (intervalId) {
          try { clearInterval(intervalId); } catch (e) {}
          intervalId = null;
        }
        stopped = true;
        setThinkingActive(reasoningNode, false);
        return elapsedMs;
      },
      cancel: function() {
        if (intervalId) {
          try { clearInterval(intervalId); } catch (e) {}
          intervalId = null;
        }
        stopped = true;
        setThinkingActive(reasoningNode, false);
      },
      syncFinal: function(ms) {
        elapsedMs = Math.max(0, Number(ms) || 0);
        if (intervalId) {
          try { clearInterval(intervalId); } catch (e) {}
          intervalId = null;
        }
        stopped = true;
        setThinkingActive(reasoningNode, false);
        if (reasoningNode && reasoningNode.isConnected) {
          setThinkingStatus(reasoningNode, '已思考 ' + formatThinkingElapsed(ms));
        }
      }
    };
  }

  function buildReasoningNode(reasoning, messagesEl, elapsedMs) {
    var container = el('div', { class: 'ai-thinking' });
    var toggle = el('button', {
      type: 'button',
      class: 'ai-thinking-toggle',
      'aria-expanded': 'false',
      'aria-label': '思考过程'
    });
    var label = el('span', { class: 'ai-thinking-label', text: thinkingElapsedLabel(elapsedMs) || (reasoning ? '思考过程' : '思考中') });
    toggle.appendChild(label);
    toggle.appendChild(el('span', { class: 'ai-thinking-caret', text: '\u25be', 'aria-hidden': 'true' }));

    var panel = el('div', { class: 'ai-thinking-panel' });
    var thinkingBody = el('div', { class: 'ai-thinking-body' });
    paintReasoningHtml(thinkingBody, reasoning);
    panel.appendChild(thinkingBody);

    toggle.addEventListener('click', function() {
      var msg = container.closest('.ai-msg');
      var rail = msg && msg.querySelector(':scope > .ai-process-rail');
      // 只有「已经写出过渡句」时，顶部按钮才用来开合整条时间轴。
      // 还没有过渡句（可能只有几行搜索）时，它展开的是已经到达的思考原文，
      // 搜索行留在原处不动 —— 否则这段时间里思考原文没有任何入口。
      // 修复(bug4)：折叠判定要用与收尾/settleRunningProcess 相同的选择器
      // （'.ai-rail-beat, .ai-tool-step'）。旧逻辑只认 :not(.no-sentence) 的过渡句，
      // 当时间轴里只有工具步骤时 railHas=false，点「已思考 Xs」走的是展开思考原文分支，
      // 永远打不开已折叠的工具时间轴。
      var railHas = !!(rail && rail.querySelector('.ai-rail-beat, .ai-tool-step'));
      if (railHas) {
        var next = rail.classList.contains('is-folded');
        rail.classList.toggle('is-folded', !next);
        container.classList.toggle('is-rail-open', next);
        container.__userCollapsed = !next;
        setThinkingExpanded(container, false, messagesEl || S.messagesEl);
        toggle.setAttribute('aria-expanded', next ? 'true' : 'false');
        if (next) revealThinking(container, messagesEl || S.messagesEl);
        return;
      }
      var open = !container.classList.contains('expanded');
      container.__userCollapsed = !open;
      if (open) {
        // 回复结束时思考原文被整体折起（is-reasoning-folded / .is-folded 都是 display:none），
        // 这里没有时间轴可开合，用户点「已思考」就是要看原文，必须把折起标记摘掉。
        container.classList.remove('is-reasoning-folded');
        container.querySelectorAll('.ai-reasoning-segment.is-folded').forEach(function(seg) { seg.classList.remove('is-folded'); });
      }
      setThinkingExpanded(container, open, messagesEl || S.messagesEl);
      if (open) {
        container.querySelectorAll('.ai-reasoning-segment').forEach(function(seg) {
          if (seg.__rawReasoning) paintReasoningHtml(seg, seg.__rawReasoning);
        });
      }
    });

    container.appendChild(toggle);
    container.appendChild(panel);
    return container;
  }

  // ★★★ 2026-09-28 新增：回收"从未被真实思考内容接管"的占位思考节点。
  //   为降低感知延迟，发送瞬间会在 thinkingMode 开启时插入一个占位节点
  //   （标签写死的「思考中」）。模型不是每次都输出 reasoning —— 简单提问或
  //   工具直答时根本没有思考过程，这个节点若不回收就会永久停留在"思考中"。
  //   判定条件刻意收紧，避免误删真正有内容的思考面板：
  //     ① 标签仍是初始的「思考中」（说明没有任何 reasoning 流进来改写过它）；
  //     ② 且思考正文区域为空（没有被后续流填充）。
  // ★★★ 2026-09-29（用户连续报障：「正文上面还要写调用几个工具，真的很丑」）：
  //   工具活动区原本固定在正文气泡**上方**、完成后折叠成一行"已完成 N 个工具 · 用时"，
  //   正好卡在思考块和正文之间 —— 用户原话"很丑"，且反复修了十几次仍不满意。
  //   对齐 ChatGPT / Claude 的真实形态：
  //     · 过程流（思考 + 工具进度）留在正文**上方**（那是"它正在干嘛"）
  //     · 结果摘要挪到正文**下方**一行（"已搜索 3 个网页 ▾"，可展开看明细）
  //   时机选在**正文首字到达**：此刻"过程"结束、"结果"才开始有意义。
  //   纯工具失败/无正文的回复不移动 —— 那种情况下用户正需要看见发生了什么。
  // 找最近的真正可滚动祖先（用于搬移后的滚动锚定补偿）
  function findScrollParent(el) {
    var p = el && el.parentNode;
    while (p && p !== document.body && p !== document.documentElement && p.getBoundingClientRect) {
      var oy = '';
      try { oy = String(getComputedStyle(p).overflowY || ''); } catch (eOy) {}
      if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) return p;
      p = p.parentNode;
    }
    return null;
  }

  function moveToolAreaBelowBubble(node) {
    if (!node) return;
    var bubble = node.querySelector('.ai-msg-bubble');
    if (!bubble || !bubble.parentNode) return;
    // ① 正文必须**真的开始了**（气泡里有内容）。
    //    ★ 修复（协议侧确证）：后端存在 content 早于工具事件的确定性路径
    //      （server.js 22566/22616 先推 narration content，工具事件随后）。
    //      旧实现用一次性标志 __toolAreaMoved，正文先到时把标志提前消耗掉，
    //      之后才建起来的工具区就**永久停在正文上方** —— 正是用户要消灭的形态。
    //      改为幂等：不记"搬过"，只问"当下该不该在下面"。
    var hasText = false;
    try { hasText = String(bubble.textContent || '').trim().length > 0; } catch (eTxt) {}
    if (!hasText) return;
    var timelines = node.querySelectorAll('.ai-tool-timeline');
    for (var i = 0; i < timelines.length; i++) {
      var tl = timelines[i];
      if (!tl || !tl.parentNode) continue;
      if (tl.classList.contains('ai-process-timeline') || tl.closest('.ai-thinking')) continue;
      // ② 仍在跑的工具留在正文**上方** —— 那是过程流，用户此刻正盯着看
      try { if (tl.querySelector('.is-running')) continue; } catch (eRun) {}
      // ③ 幂等：已经在正文之后就不再动（避免每个 content chunk 都做一次 DOM 搬移）
      var alreadyAfter = false;
      try { alreadyAfter = !!(bubble.compareDocumentPosition(tl) & 4); }
      catch (eCmp) { alreadyAfter = (bubble.nextElementSibling === tl); }
      if (alreadyAfter) continue;
      // ④ ★ 滚动锚定补偿：工具区从正文上方消失、又在下方出现，正文整体往上一跳
      //    （Chromium 实测：85px 高的 timeline 造成气泡上跳 87px，且常与思考面板
      //     收起同帧叠加 —— 用户正在读正文开头却被拽走）。
      //    移动前后各量一次气泡的视口位置，把差值补回滚动条，视觉上正文纹丝不动。
      var scroller = findScrollParent(bubble);
      var beforeTop = 0;
      try { beforeTop = bubble.getBoundingClientRect().top; } catch (eRect) {}
      try { bubble.parentNode.insertBefore(tl, bubble.nextSibling); } catch (eMove) { continue; }
      if (scroller) {
        var afterTop = beforeTop;
        try { afterTop = bubble.getBoundingClientRect().top; } catch (eRect2) {}
        var delta = afterTop - beforeTop;
        if (delta) {
          try {
            if (scroller === document.scrollingElement || scroller === document.documentElement || scroller === document.body) {
              window.scrollBy(0, delta);
            } else {
              scroller.scrollTop += delta;
            }
          } catch (eScroll) {}
        }
      }
    }
  }

  function settleUnusedEarlyThinkingNode(target) {
    if (!target || !target.querySelectorAll) return;
    // 容器真实类名为 .ai-thinking（buildReasoningNode 的产出），必须是这一个，
    // 写错名字会导致本函数静默空转（守卫测试已钉住）。
    var nodes = target.querySelectorAll('.ai-thinking');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var label = node.querySelector('.ai-thinking-label');
      if (!label) continue;
      if (!node.dataset.phase && String(label.textContent || '').trim() !== '思考中') continue;
      var hasBody = false;
      try {
        var bodies = node.querySelectorAll('.ai-thinking-body, .ai-thinking-panel, .ai-reasoning-body');
        for (var b = 0; b < bodies.length; b++) {
          if (String(bodies[b].textContent || '').trim()) { hasBody = true; break; }
        }
      } catch (eBody) {}
      if (hasBody) continue;
      try { node.remove(); } catch (eRm) {}
    }
  }

  // ★ O 修复 Bug 4: 从 history 恢复 think-card
  //   退出ai聊天页重进时 deep_think=true 的消息渲染成 think-card
  // ★ Q 重做: 极简版（与 handleSendDeepThink 一致结构）
  function buildThinkCardFromHistory(msg, messagesEl, simpleMode) {
    var thinkingLog = Array.isArray(msg.thinking_log) ? msg.thinking_log : [];
    var workerResults = Array.isArray(msg.worker_results) ? msg.worker_results : [];
    var agentCount = msg.agent_count || (workerResults.length || 0);
    var thinkDurationMs = typeof msg.think_duration_ms === 'number' ? msg.think_duration_ms : 0;
    var searchResults = Array.isArray(msg.search_results) ? msg.search_results : [];
    var finalThinkingMode = (msg.usage && msg.usage.thinking_mode) || msg.thinking_mode || 'max';

    var node;
    if (simpleMode) {
      node = buildResearchCardShell({
        state: 'done',
        canToggle: true,
        expanded: false,
        durationMs: thinkDurationMs,
        agentCount: agentCount,
        searchCount: msg.search_count || 0,
        extraClass: 'ai-research-history ai-research-card--summary'
      });
      node._done = true;
      stopResearchCardAnimation(node);
      // 历史里的研究记录：用原问题（或报告首个标题）做卡片主题，来源进入卡片和底部面板。
      node._researchQuery = msg.research_query || '';
      var historyHeading = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/m.exec(String(msg.content || ''));
      if (historyHeading) node._researchTitle = historyHeading[1].replace(/[*_`\[\]]/g, '').trim();
      setResearchCardSources(node, msg.research_sources || []);
    } else {
      node = el('div', { class: 'ai-think-card collapsed' });
      node.innerHTML =
        '<div class="ai-think-header">' +
          '<span class="ai-think-title">' + (thinkingElapsedLabel(thinkDurationMs) || '思考过程') + '</span>' +
          '<span class="ai-think-meta">' + (agentCount > 0 ? (agentCount + ' agent') : '') + '</span>' +
          '<span class="ai-think-chevron">▾</span>' +
        '</div>' +
        '<div class="ai-think-body">' +
          (thinkingLog.length > 0 ?
            '<details class="ai-think-thinking">' +
              '<summary><span>查看思考过程 (' + thinkingLog.length + ' 步)</span></summary>' +
              '<div class="ai-think-thinking-body"></div>' +
            '</details>' : '') +
          (thinkingLog.length > 0 ? '<div class="ai-think-divider"></div>' : '') +
          '<div class="ai-think-answer"></div>' +
          '<div class="ai-msg-footer"></div>' +
        '</div>';

      // header 点击可展开/折叠
      var headerEl = node.querySelector('.ai-think-header');
      var chevronEl = node.querySelector('.ai-think-chevron');
      headerEl.addEventListener('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var isCollapsed = node.classList.contains('collapsed');
        if (isCollapsed) {
          node.classList.remove('collapsed');
          node.classList.add('expanded');
          if (chevronEl) chevronEl.textContent = '▾';
        } else {
          node.classList.add('collapsed');
          node.classList.remove('expanded');
          if (chevronEl) chevronEl.textContent = '▸';
        }
      });
    }

    var contentForRender = msg.content || '';
    var answerEl = node.querySelector('.ai-think-answer');
    if (!contentForRender || !String(contentForRender).trim()) {
      var hasThinkingLog = thinkingLog.length > 0 || (msg.reasoning && String(msg.reasoning).trim());
      contentForRender = hasThinkingLog ? 'AI 只返回了思考过程，没有生成正文回复。' : 'AI 暂无回复。';
    }
    answerEl.innerHTML = renderMarkdown(contentForRender);
    setupBubbleCopy(answerEl, messagesEl);

    // 渲染思考过程日志(放进 <details> 内, 先合并同角色)
    if (thinkingLog.length > 0) {
      var thinkLogBox = node.querySelector('.ai-think-thinking-body');
      if (thinkLogBox) {
        var mergedLog = [];
        for (var tli = 0; tli < thinkingLog.length; tli++) {
          var mtl = thinkingLog[tli];
          var mlast = mergedLog[mergedLog.length - 1];
          if (mlast && mlast.agent_role === (mtl.agent_role || 'AI 智能体') && mlast.round === (mtl.round || 0)) {
            mlast.chunk = (mlast.chunk || '') + (mtl.chunk || '');
          } else {
            mergedLog.push({ agent_role: mtl.agent_role || 'AI 智能体', chunk: mtl.chunk || '', round: mtl.round || 0 });
          }
        }
        mergedLog.forEach(function(entry) {
          var entEl = el('div', { class: 'ai-thought-entry' });
          var roleLabel = entry.agent_role || 'AI';
          var roundLabel = entry.round ? (' · 第' + entry.round + '轮') : '';
          entEl.innerHTML = '<div class="ai-thought-role">' + escapeHtml(roleLabel) + escapeHtml(roundLabel) + '</div><div class="ai-thought-chunk"></div>';
          entEl.querySelector('.ai-thought-chunk').textContent = cleanReasoningText(String(entry.chunk || '').slice(0, 4000));
          thinkLogBox.appendChild(entEl);
        });
        // 更新 summary 显示合并后的步数（两种模式都更新）
        var summaryTextEl = node.querySelector('.ai-thinking-summary-text');
        if (summaryTextEl) summaryTextEl.textContent = '查看思考过程 (' + (mergedLog.length || (thinkLogBox && thinkLogBox.children.length) || 0) + ' 步)';
      }
    }

    // footer (鏃堕棿 + 鎬濊€冪▼搴?+ agent 鏁?
    var footer = node.querySelector('.ai-msg-footer');
    if (footer) {
      footer.innerHTML = '';
      if (msg.created_at) footer.appendChild(el('span', { class: 'ai-msg-time', text: fmtTime(msg.created_at) }));
      var badge = el('span', { class: 'ai-msg-thinking-badge' });
      // ★ XSS 修复：服务端回传的 thinking_mode 一律 textContent 写入，
      // SVG 图标为本文件常量（硬编码字符串），单独用 insertAdjacentHTML 插入。
      badge.insertAdjacentHTML('afterbegin', AI_THINK_ICON);
      badge.appendChild(document.createTextNode(' ' + finalThinkingMode));
      footer.appendChild(badge);
      if (agentCount > 0) footer.appendChild(el('span', { class: 'ai-msg-agent-badge', text: agentCount + ' agent' }));
      if (msg.search_count > 0) footer.appendChild(el('span', { class: 'ai-msg-search-badge', text: '已搜索：' + (msg.search_count || 0) }));
      if (node.classList.contains('ai-rc') && (node._rcSources || []).length) {
        var historySourcesBtn = el('button', { type: 'button', class: 'ai-msg-search-badge ai-rc-sources-btn', text: node._rcSources.length + ' 个来源 ›' });
        historySourcesBtn.addEventListener('click', function() { openResearchSheet(node, historySourcesBtn); });
        footer.appendChild(historySourcesBtn);
      }
      if (msg.usage) {
        var usageLine = buildUsageLine(msg.usage);
        if (usageLine) footer.appendChild(el('span', { class: 'ai-msg-usage', text: usageLine }));
      }
    }

    return node;
  }

  // ★ O 修复 Bug 4: 格式化 think_duration_ms
  function formatThinkDuration(ms) {
    if (!ms || ms <= 0) return '0s';
    var sec = Math.max(1, Math.round(ms / 1000));
    var min = Math.floor(sec / 60);
    var s = sec % 60;
    return min > 0 ? (min + 'm ' + s + 's') : (s + 's');
  }

  function collectProcessTools(host, toolRoom) {
    return Array.from(host.querySelectorAll('.ai-tool-step')).slice(0, Math.min(32, toolRoom)).map(function(step) {
      var detail = step.querySelector('.ai-tool-step-detail');
      var error = step.querySelector('.ai-tool-result-error');
      var items = Array.from(step.querySelectorAll('.ai-search-detail-item')).slice(0, 10).map(function(item) {
        var link = item.querySelector('a'), snippet = item.querySelector('.ai-search-detail-snippet');
        return { title: link ? link.textContent : '', url: link ? link.getAttribute('href') : '', snippet: snippet ? snippet.textContent : '' };
      });
      var feedback = step._aiToolFeedback || {};
      return { call_id: step.getAttribute('data-tool-call-id') || '', tool_name: step.getAttribute('data-tool-name') || '', detail: detail ? detail.textContent.slice(0, 240) : '', summary: feedback.summary || step.getAttribute('data-tool-summary') || '', status: step.classList.contains('is-done') ? 'done' : step.classList.contains('is-error') ? 'error' : 'interrupted', error: feedback.error || (error ? error.textContent.slice(0, 240) : ''), items: feedback.items || items, retry_token: feedback.retry_token, retry_completed_at: feedback.retry_completed_at };
    });
  }

  function mountHistoricalTools(host, tools) {
    var group = el('div', { class: 'ai-tool-timeline ai-process-timeline' });
    (tools || []).slice(0, 32).forEach(function(tool) {
      var done = tool.status === 'done';
      var step = el('div', { class: 'ai-tool-step ' + (done ? 'is-done' : 'is-error'), 'data-tool-name': String(tool.tool_name || ''), 'data-tool-call-id': String(tool.call_id || '') });
      step._aiToolFeedback = Object.assign({}, tool);
      step.appendChild(el('span', { class: 'ai-tool-step-icon', 'aria-hidden': 'true' }));
      var detail = el('div', { class: 'ai-tool-step-body' });
      detail.appendChild(el('div', { class: 'ai-tool-step-title', text: toolLabel(tool.tool_name) }));
      if (tool.detail) detail.appendChild(el('div', { class: 'ai-tool-step-detail', text: String(tool.detail).slice(0, 240) }));
      detail.appendChild(el('div', { class: 'ai-tool-step-status', text: done ? toolResultFeedback(tool) + (tool.retry_completed_at ? ' · 重试已保存' : '') : tool.status === 'interrupted' ? '已中断' : '失败' }));
      if (tool.error) detail.appendChild(el('div', { class: 'ai-tool-result-error', text: String(tool.error).slice(0, 240) }));
      if (tool.error && tool.retry_token || Array.isArray(tool.items) && tool.items.length) {
        var results = populateToolResultDisclosure(el('div', { class: 'ai-tool-result-card' }), tool);
        detail.appendChild(results);
      }
      if (done) step.setAttribute('data-tool-summary', toolResultFeedback(tool));
      step.appendChild(detail);
      group.appendChild(step);
    });
    host.appendChild(group);
    return group;
  }

  function createProcessRailBeat(text, reasoning) {
    var beat = el('div', { class: 'ai-rail-beat ai-flow-in' });
    var sentence = el('button', { type: 'button', class: 'ai-rail-sentence', 'aria-expanded': 'false' });
    sentence.appendChild(el('span', { class: 'ai-rail-mark', 'aria-hidden': 'true' }));
    var label = el('span', { class: 'ai-rail-sentence-text', text: text || '' });
    sentence.appendChild(label);
    sentence.appendChild(el('span', { class: 'ai-rail-caret', text: '\u203a', 'aria-hidden': 'true' }));
    var reason = el('div', { class: 'ai-rail-reason' });
    var cleaned = cleanReasoningText(reasoning || '');
    beat.__narration = String(text || '');
    beat.__reasoning = cleaned;
    if (cleaned) reason.textContent = cleaned;
    else beat.classList.add('no-reason');
    if (!String(text || '').trim()) beat.classList.add('no-sentence');
    sentence.addEventListener('click', function() {
      // 箭头只负责这一步的思考。没有思考原文时句子不响应点击，
      // 免得点一句普通过渡句把整条时间轴或顶部面板一起开合。
      if (!beat.__reasoning) return;
      var open = !beat.classList.contains('is-open');
      beat.classList.toggle('is-open', open);
      sentence.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
    beat.appendChild(sentence);
    beat.appendChild(reason);
    beat.appendChild(el('div', { class: 'ai-rail-tools' }));
    return beat;
  }

  function stripProcessNarration(content, events) {
    var text = String(content || '');
    (events || []).forEach(function(ev) {
      if (!ev || ev.type !== 'narration') return;
      var piece = String(ev.text || '').trim();
      if (!piece) return;
      var leading = text.match(/^\s*/);
      var start = leading ? leading[0].length : 0;
      if (text.slice(start, start + piece.length) === piece) text = text.slice(start + piece.length).replace(/^\s+/, '');
    });
    return text;
  }

  function snapshotAiProcess(node) {
    var events = [], room = 64000, toolRoom = 128;
    function pushTools(host) {
      var tools = collectProcessTools(host, toolRoom);
      toolRoom -= tools.length;
      if (tools.length) events.push({ type: 'tools', tools: tools });
    }
    var thinkingBody = node && node.querySelector('.ai-thinking-body');
    if (thinkingBody) {
      var segments = Array.from(thinkingBody.querySelectorAll('.ai-reasoning-segment')).slice(0, 128);
      if (segments.length) {
        segments.forEach(function(host) {
          var text = String(host.__rawReasoning || host.textContent || '').slice(0, room);
          room -= text.length;
          if (text) events.push({ type: 'reasoning', text: text });
        });
      } else {
        var whole = String(thinkingBody.textContent || '').trim().slice(0, room);
        if (whole) {
          room -= whole.length;
          events.push({ type: 'reasoning', text: whole });
        }
      }
    }
    var beats = node ? Array.from(node.querySelectorAll('.ai-process-rail .ai-rail-beat')).slice(0, 128) : [];
    if (beats.length) {
      beats.forEach(function(beat) {
        var narration = String(beat.__narration || '').trim().slice(0, room);
        if (narration) {
          room -= narration.length;
          events.push({ type: 'narration', text: narration, reasoning: String(beat.__reasoning || '').slice(0, 8000) });
        }
        var toolsHost = beat.querySelector('.ai-rail-tools');
        if (toolsHost && toolsHost.querySelector('.ai-tool-step')) pushTools(toolsHost);
      });
    } else if (node) {
      Array.from(node.querySelectorAll('.ai-process-timeline')).slice(0, 128).forEach(function(host) {
        if (host.closest('.ai-rail-tools')) return;
        pushTools(host);
      });
    }
    return events;
  }

  function reconcileReasoningBody(body, reasoning) {
    if (!body || !reasoning) return;
    var text = cleanReasoningText(reasoning);
    if (!body.__orderedProcess) { paintReasoningHtml(body, text); return; }
    if (body.__streamedReasoning && (text === body.__streamedReasoning || text === cleanReasoningText(body.__streamedReasoning))) return;
    var segments = Array.from(body.querySelectorAll('.ai-reasoning-segment'));
    var shown = segments.map(function(segment){ return segment.__rawReasoning || segment.textContent || ''; }).join('');
    if (!shown || text === shown) return;
    if (text.indexOf(shown) !== 0) return;
    var extra = text.slice(shown.length);
    if (!extra) return;
    var seg = el('div', { class: 'ai-reasoning-segment' });
    seg.__rawReasoning = extra;
    paintReasoningHtml(seg, extra);
    body.appendChild(seg);
  }

  function buildOrderedProcessNode(msg, messagesEl) {
    var reasoning = getMessageThinkingMode(msg) !== 'off';
    var node = reasoning ? buildReasoningNode('', messagesEl, msg.thinking_elapsed_ms) : el('div', { class: 'ai-process-history' });
    var body = reasoning ? node.querySelector('.ai-thinking-body') : node;
    body.textContent = ''; body.__orderedProcess = true;
    node.classList.add('ai-ordered-process');
    var room = 64000;
    // 历史消息与流式结束保持一致：时间轴展开，思考原文默认收着。
    var rail = reasoning ? el('div', { class: 'ai-process-rail' }) : null;
    var fold = rail ? el('div', { class: 'ai-rail-fold' }) : null;
    if (rail) rail.appendChild(fold);
    var beat = null;
    function railBeat(text, reasonText) {
      beat = createProcessRailBeat(text, reasonText);
      fold.appendChild(beat);
      return beat;
    }
    (msg.process_events || []).slice(0, 128).forEach(function(event) {
      if (event.type === 'reasoning' && reasoning) {
        var text = String(event.text || '').slice(0, room); room -= text.length;
        if (text) {
          var reasoningSeg = el('div', { class: 'ai-reasoning-segment' });
          reasoningSeg.__rawReasoning = cleanReasoningText(text);
          paintReasoningHtml(reasoningSeg, text);
          body.appendChild(reasoningSeg);
        }
      } else if (event.type === 'narration' && rail) {
        railBeat(String(event.text || ''), event.reasoning || '');
      } else if (event.type === 'tools' && Array.isArray(event.tools)) {
        if (rail) {
          if (!beat) railBeat('', '');
          mountHistoricalTools(beat.querySelector('.ai-rail-tools'), event.tools);
        } else {
          mountHistoricalTools(body, event.tools);
        }
      }
    });
    if (reasoning) {
      reconcileReasoningBody(body, msg.reasoning);
      if (fold && fold.childNodes.length) {
        node.__processSettled = true;
        node.classList.add('is-rail-open');
      }
      setThinkingStatus(node, thinkingElapsedLabel(msg.thinking_elapsed_ms, '思考过程'));
      if (!(fold && fold.childNodes.length) && node.querySelector('.ai-tool-step.is-error')) setThinkingExpanded(node, true, messagesEl);
    }
    if (!rail || !fold || !fold.childNodes.length) return node;
    var wrap = document.createDocumentFragment();
    wrap.appendChild(node);
    wrap.appendChild(rail);
    return wrap;
  }

  function assistantFeatures() { return window.XtjAiCore && window.XtjAiCore.AssistantFeatures; }
  function attachAiFollowups() {
    // 2026-10-30：推荐追问（「猜你想问」）不够准，产品上直接去掉，
    // 不再在回复下面挂这一块。保留函数名给既有调用点，避免改一处漏一处。
    return;
  }
  function aiReading(messagesEl,deep) {
    var tools=window.XtjAiCore && window.XtjAiCore.ReadingTools,owner=readUserName();
    if(!tools||!owner||!messagesEl)return null;
    var name=deep?'_dtReading':'_chatReading',key=(deep?'research:':'chat:')+(deep?S.dtConversationId:S.conversationId||'draft');
    var old=S[name];
    if(old && old.key===key && old.container===messagesEl)return old.reader;
    if(old)old.reader.dispose();
    var identity=customModelIdentity(),life=deep?S.dtLifecycleId:S.lifecycleId;
    var reader=tools.create({container:messagesEl,owner:owner,key:key,current:function(){return customModelIdentityCurrent(identity)&&life===(deep?S.dtLifecycleId:S.lifecycleId);},input:document.getElementById(deep?'dtInput':'aiChatMsgInput'),viewportHost:document.getElementById(deep?'panelDeepThink':'panelAiChat'),notify:notify,renderMessage:function(message){var turn=buildMessageNode(message,messagesEl);renderAiHistoryCards(messagesEl,[message],[turn],[]);return turn;}});
    S[name]={key:key,container:messagesEl,reader:reader};return reader;
  }
  function historyTurn(message,messagesEl,index,total) {
    var reader=aiReading(messagesEl,false),node;
    if(reader && total>40){node=reader.makeMessage(message,index,total);node._msgRef=message;node._lazyAiCards=true;}
    else {node=buildMessageNode(message,messagesEl);if(reader)reader.track(node,message,{pin:false,index:index});}
    return node;
  }

  function buildMessageNode(msg, messagesEl) {
    var role = msg.role === 'assistant' ? 'assistant' : 'user';
    // ★ O 修复 Bug 4: deep_think 消息渲染成 ai-think-card (从 history 恢复)
    if (role === 'assistant' && msg.deep_think === true) {
      var deepNode = buildThinkCardFromHistory(msg, messagesEl);
      deepNode._msgRef = msg;
      return deepNode;
    }
    var node = el('div', { class: 'ai-msg ' + role + ' entering' });
    node._msgRef = msg;
    if (role === 'assistant' && Array.isArray(msg.process_events) && msg.process_events.length) {
      node.appendChild(buildOrderedProcessNode(msg, messagesEl));
    } else if (role === 'assistant' && shouldRenderReasoning(msg)) {
      node.appendChild(buildReasoningNode(msg.reasoning, messagesEl, msg.thinking_elapsed_ms));
    }
    var contentForRender = stripProcessNarration(msg.content || '', msg.process_events);
    var bubble = el('div', { class: 'ai-msg-bubble' });
    var hasReasoning = !!(msg.reasoning && String(msg.reasoning).trim());
    // ★ 2026-10-29：只有 process_events、没有 msg.reasoning 的消息也要算「有思考」。
    //   否则节点里明明已经渲染出思考面板，这里取不到，仍会把「AI 暂无回复。」写进
    //   可见气泡，出现「上面有思考、下面说暂无回复」的自相矛盾。
    if (!hasReasoning && role === 'assistant' && Array.isArray(msg.process_events)) {
      hasReasoning = msg.process_events.some(function(ev) {
        return ev && ev.type === 'reasoning' && String(ev.text || '').trim();
      });
    }
    var reasoningPanel = hasReasoning ? node.querySelector('.ai-thinking') : null;
    if (!contentForRender || !String(contentForRender).trim()) {
      if (reasoningPanel) {
        // A turn that only produced thinking must not present that thinking as
        // the answer body; keep it in the reasoning panel and open it.
        contentForRender = '';
        try { setThinkingExpanded(reasoningPanel, true, messagesEl); } catch (eReasoningOpen) {}
      } else {
        // 没有任何正文也没有思考面板时，才用兜底文案占位（这条文案本身就是正文）。
        contentForRender = hasReasoning ? 'AI 只返回了思考过程，没有生成正文回复。' : 'AI 暂无回复。';
      }
    }
    bubble.innerHTML = renderMarkdown(contentForRender);
    if (!contentForRender) bubble.style.display = 'none';
    // 气泡里是否真的有可复制/可分享/可朗读的正文。thinking-only 消息为 false：
    // 此时「复制/分享/朗读」点下去只会静默无反应（取值为空串直接 return），
    // 属于典型的「按钮在、按了没反应」，因此下面按这个标志位决定是否渲染。
    var bubbleHasBody = !!String(contentForRender).trim();
    node.appendChild(bubble);
    setupBubbleCopy(bubble, messagesEl);
    // 底部信息栏：时间 · 思考程度 · 用量（仅 assistant 有思考标签和用量）
    var footer = el('div', { class: 'ai-msg-footer' });
    if (msg.created_at) {
      footer.appendChild(el('span', { class: 'ai-msg-time', text: fmtTime(msg.created_at) }));
    }
    if (role === 'assistant') {
      // ★ P1 关键修：搜索端
      //   - 1 天内（search_expires_at > now）：完整显示"已联网搜索 · N 条结果 + 可展开结果列表"
      //   - 1 天后：端保持显示，但标记结果已过期
      //   - 永远显示端（用户原话：重新进对话才显示已联网搜索搜到多少条信息）
      if (msg.search_count > 0) {
        var nowMs = Date.now();
        var expiresAt = typeof msg.search_expires_at === 'number' ? msg.search_expires_at : 0;
        var isExpired = expiresAt > 0 && nowMs > expiresAt;
        node.appendChild(buildSearchStatusBar({
          count: msg.search_count,
          query: isExpired ? '' : (msg.search_query || ''),
          results: isExpired ? [] : (msg.search_results || []),
          expired: isExpired
        }));
      }
      // 搜索到此结束
      var thinkingMode = getMessageThinkingMode(msg);
      if (thinkingMode && thinkingMode !== 'off') {
        var badgeText = '思考 ' + thinkingMode;
        footer.appendChild(el('span', { class: 'ai-msg-thinking-badge', text: badgeText }));
      }
      if (msg.usage && isAdminUser()) {
        var historyUsageLine = buildUsageLine(msg.usage);
        if(historyUsageLine) footer.appendChild(el('span', { class: 'ai-msg-usage', text: historyUsageLine }));
      }
      if (bubbleHasBody && studyActive()) { addStudyExportAction(footer, function() { return msg.content; }); addStudyQuickActions(footer); }
    }
    if (footer.children.length > 0) node.appendChild(footer);
    // 没有正文就不挂推荐追问：追问条挂在 .ai-msg 上，会出现在一条「只有思考」
    // 的消息下面，看起来像是追问了一句不存在的回答。
    if (bubbleHasBody) attachAiFollowups(node,msg);
    return node;
  }

  // ★ 重新生成：定位当前 assistant 消息之前最近的一条用户消息，重新发送
  //   live 会话中的用户消息带有 attachments（含图片 data URL），可原样复用；
  //   历史/跨端加载的消息无附件，则退回纯文本重发。
  // ★ A-M3：附件里是否还有可直接恢复的 data（可恢复预览/重发）。
  function regenerateAttachmentsUsable(atts) {
    return !!(atts && atts.some(function(a) { return a && (a.data_url || a.dataUrl); }));
  }
  // ★ A-M3：从本地 vision_urls 重建附件（与 loadHistory 的服务端重建同构）。
  function rebuildAttachmentsFromVisionUrls(msg) {
    if (!msg || !Array.isArray(msg.vision_urls) || !msg.vision_urls.length) return null;
    var atts = [];
    for (var vi = 0; vi < msg.vision_urls.length; vi++) {
      var url = String(msg.vision_urls[vi] || '');
      if (url.indexOf('data:') !== 0) continue;
      var mime = 'image/png';
      var mm = url.match(/^data:([^;,]+);/);
      if (mm && mm[1]) mime = mm[1];
      atts.push({ name: '图片' + (vi + 1), type: mime, data_url: url });
    }
    return atts.length ? atts : null;
  }
  // ★ A-M3：拉服务端历史，用该轮次重建的附件覆盖本地已被剥掉的附件。
  //   先等正在进行的加载完成，再拉首屏历史（锚点轮次通常在最近 10 条内）；
  //   按 client_request_id/id 找轮次，找不到时按去图后的纯文本兜底匹配。
  async function rebuildRegenerateAttachments(messagesEl, userMsg, plain) {
    var waited = 0;
    while ((S.loading || S.loadingMore) && waited < 3000) {
      await new Promise(function(resolve) { setTimeout(resolve, 100); });
      waited += 100;
    }
    if (!S.loading && !S.loadingMore) {
      try { await loadHistory(messagesEl); } catch (eHist) { return null; }
    }
    var key = userMsg && String(userMsg.client_request_id || userMsg.id || '');
    var list = Array.isArray(S.messages) ? S.messages : [];
    var textFallback = null;
    for (var i = 0; i < list.length; i++) {
      var m = list[i];
      if (!m || m.role !== 'user') continue;
      var match = false;
      if (key) match = String(m.client_request_id || m.id || '') === key;
      else if (m === userMsg) match = true;
      if (!match && plain) {
        var mPlain = String(m.content || '')
          .replace(/!\[[^\]]*\]\(data:[^)]+\)/g, ' ')
          .replace(/\[图片:[^\]]*\]/g, ' ')
          .replace(/\[文件:[^\]]*\]/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (mPlain === plain) textFallback = m;
      }
      if (!match) continue;
      if (m.attachments && regenerateAttachmentsUsable(m.attachments)) return m.attachments;
      var rebuilt = rebuildAttachmentsFromVisionUrls(m);
      if (rebuilt) return rebuilt;
      return null;
    }
    if (textFallback) {
      if (textFallback.attachments && regenerateAttachmentsUsable(textFallback.attachments)) return textFallback.attachments;
      return rebuildAttachmentsFromVisionUrls(textFallback);
    }
    return null;
  }

  async function triggerRegenerate(messagesEl, anchorMsg) {
    try {
      if (S.sending) { try { notify('请等待当前回复完成后重试'); } catch (eRg) {} return; }
      var msgs = Array.isArray(S.messages) ? S.messages : [];
      var idx = anchorMsg ? msgs.indexOf(anchorMsg) : -1;
      if (idx < 0) idx = msgs.length - 1;
      var userMsg = null;
      for (var ri = idx - 1; ri >= 0; ri--) {
        if (msgs[ri] && msgs[ri].role === 'user') { userMsg = msgs[ri]; break; }
      }
      if (!userMsg) { try { notify('未找到可重新生成的消息'); } catch (eNo) {} return; }
      var raw = String(userMsg.content || '');
      // 去掉图片/文件标记，还原纯文本
      var plain = raw
        .replace(/!\[[^\]]*\]\(data:[^)]+\)/g, ' ')
        .replace(/\[图片:[^\]]*\]/g, ' ')
        .replace(/\[文件:[^\]]*\]/g, ' ')
        .replace(/\[📄[^\]]*\]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      var atts = (userMsg.attachments && userMsg.attachments.length) ? userMsg.attachments : null;
      if (!plain && !atts) { try { notify('这条消息无法重新生成'); } catch (eEmp) {} return; }
      // ★ A-M3：附件优先用服务端历史重建。缓存恢复的轮次附件 data_url 已被
      //   sanitizeCacheMsgs 剥掉（只剩 data_unavailable），直接重发会静默丢图。
      //   ① 本地 vision_urls 还有真实 data 时先重建；② 否则拉服务端历史
      //   （loadHistory 会把 vision_urls 转回 attachments）再找该轮次；
      //   ③ 确实找不回、且还有文字可发时明确提示，仅按文字重新生成。
      var sendAtts = atts;
      var regenIdentity = customModelIdentity(), regenLife = S.lifecycleId, regenConvId = S.conversationId;
      if (atts && !regenerateAttachmentsUsable(atts)) {
        sendAtts = rebuildAttachmentsFromVisionUrls(userMsg);
        if (!sendAtts) {
          try { sendAtts = await rebuildRegenerateAttachments(messagesEl, userMsg, plain); } catch (eRebuild) { sendAtts = null; }
          if (!customModelIdentityCurrent(regenIdentity) || S.lifecycleId !== regenLife || S.conversationId !== regenConvId || !S.active || S.sending) return;
        }
        if (!sendAtts && plain) {
          try { notify('原附件图片已无法恢复，将仅按文字重新生成'); } catch (eLost) {}
        }
      }
      if (!plain && !sendAtts) { try { notify('这条消息无法重新生成'); } catch (eEmp2) {} return; }
      if (typeof S._resendFn === 'function') {
        S._resendFn(plain || raw, sendAtts);
      } else {
        try { notify('重新生成暂不可用，请手动重发'); } catch (eNoFn) {}
      }
    } catch (e) {
      try { notify('重新生成失败，请手动重发'); } catch (e2) {}
    }
  }

  function buildEmptyState(tipText) {
    try { syncStudyUi(); } catch (eStudySync) {}
    if (!tipText && studyActive()) return buildStudyLanding();
    var cfg = S.config || {};
    var empty = el('div', { class: 'ai-chat-empty' });
    var visual = el('div', { class: 'ai-chat-empty-visual' });
    var emojiSlot = el('div', { class: 'ai-chat-empty-emoji' });
    renderCatAvatarNode(emojiSlot, 'ai-chat-empty-avatar', S.config && S.config.avatar_url, S.config && S.config.avatar_version);
    visual.appendChild(emojiSlot);
    empty.appendChild(visual);
    empty.appendChild(el('div', { class: 'ai-chat-empty-title', text: '和 ' + AI_DISPLAY_NAME + ' 聊聊天' }));
    empty.appendChild(el('div', { class: 'ai-chat-empty-tip', text: tipText || (cfg.welcome_message || '嗨，来聊天吧。') }));
    return empty;
  }

  function removeHistoryUnavailableBanner(messagesEl) {
    if (!messagesEl) return;
    var banner = messagesEl.querySelector('.ai-history-cache-banner');
    if (banner) {
      try { banner.remove(); } catch (e) {}
    }
  }

  function renderHistoryUnavailable(messagesEl, r, options) {
    if (!messagesEl) return;
    var opts = options || {};
    if (r && r.error_code === 'aborted') {
      removeHistoryUnavailableBanner(messagesEl);
      return;
    }
    
    var hasVisibleMessages = !!messagesEl.querySelector('.ai-msg');
    if (opts.preserveExistingMessages || hasVisibleMessages) {
      var existingBanner = messagesEl.querySelector('.ai-history-cache-banner');
      if (!existingBanner) {
        existingBanner = el('div', { class: 'ai-history-cache-banner' });
        var textSpan = el('span', { class: 'ai-history-cache-banner-text', text: '当前显示缓存记录，刷新失败' });
        var retryBtn = el('button', {
          type: 'button',
          class: 'ai-history-cache-retry',
          text: '重试',
          'aria-label': '重试刷新聊天记录'
        });
        retryBtn.addEventListener('click', function(ev) {
          ev.preventDefault();
          loadHistory(messagesEl, null);
        });
        existingBanner.appendChild(textSpan);
        existingBanner.appendChild(retryBtn);
        if (messagesEl.firstChild) {
          messagesEl.insertBefore(existingBanner, messagesEl.firstChild);
        } else {
          messagesEl.appendChild(existingBanner);
        }
      }
      return;
    }
    
    removeHistoryUnavailableBanner(messagesEl);
    messagesEl.innerHTML = '';
    var isTimeout = r && (r.status === 0 || r.error_code === 'timeout');
    var isNetwork = r && r.error_code === 'network_error';
    var isAuth = r && (r.error_code === 'auth' || r.status === 401);
    // ★ 2026-11-13 限时开放 15 天：窗口内游客（/guest-mode 已放行、S.guestAi=true）遇到 401
    //   不再当作登录阻断：不弹登录框、不放阻断文案，仅给中性的限时开放说明 + 重试历史按钮。
    //   已登录用户的 401（登录已失效→刷新）与窗口外游客的登录引导逻辑保持原样。
    var guestFree = isAuth && !readUserName() && !!S.guestAi;
    var guestBlocked = isAuth && !readUserName() && !guestFree;
    var tip = guestFree
      ? '限时开放中，聊天记录暂无法加载，你仍可继续和小猫聊天'
      : isAuth
      ? (guestBlocked ? '登录后即可使用小猫 AI' : '登录已失效，请重新登录后再发送')
      : isTimeout
      ? '聊天记录加载超时，可继续发送消息或点击重试'
      : (isNetwork ? '网络连接异常，聊天记录更新失败' : '聊天记录暂时无法加载，你仍可发送新消息');
    var state = buildEmptyState(tip);
    state.classList.add('ai-history-unavailable');
    var retry = el('button', {
      type: 'button',
      class: 'ai-history-retry',
      text: guestBlocked ? '登录' : '重新加载聊天记录',
      'aria-label': guestBlocked ? '登录' : '重新加载聊天记录'
    });
    retry.addEventListener('click', function() {
      if (guestBlocked && typeof window.openAuthModal === 'function') { window.openAuthModal('login'); return; }
      loadHistory(messagesEl, null);
    });
    state.appendChild(retry);
    messagesEl.appendChild(state);
  }

  // 用户发消息时，气泡从输入框的位置「飞」到会话里它落定的位置：起点取发送瞬间输入框（或点选的选项）
  // 的位置，终点取气泡落定后的位置，只用 transform / opacity（合成器执行，不触发重排）。
  // 减少动态效果、浏览器不支持 WAAPI 或气泡不在可视区时，直接出现，不做动画。
  function playUserSendFlight(userNode, fromRect) {
    try {
      if (!userNode || !fromRect || !fromRect.width || !fromRect.height || prefersReducedMotion()) return;
      // 整条消息（气泡和下面的时间）一起飞，不然时间标签会提前停在终点，和气泡脱节。
      var bubble = userNode;
      if (typeof bubble.animate !== 'function') return;
      userNode.classList.remove('entering'); // 飞入取代原来的淡入，避免两套动画叠在一起
      requestAnimationFrame(function() {
        if (!bubble.isConnected) return;
        var to = bubble.getBoundingClientRect();
        var viewHeight = window.innerHeight || document.documentElement.clientHeight || 0;
        if (!to.width || !to.height || to.bottom < 0 || to.top > viewHeight) return;
        // 以气泡右下角为锚点：从输入框右下角附近出发，落到自己的位置。
        var dx = (fromRect.right - 18) - to.right;
        var dy = (fromRect.bottom - 12) - to.bottom;
        var distance = Math.sqrt(dx * dx + dy * dy);
        if (distance < 8) return;
        var duration = Math.round(Math.min(460, Math.max(300, 250 + distance * 0.18)));
        var motion = bubble.animate([
          { transform: 'translate(' + dx.toFixed(1) + 'px, ' + dy.toFixed(1) + 'px) scale(.94)', opacity: 0, transformOrigin: '100% 100%' },
          { opacity: 1, offset: 0.22, transformOrigin: '100% 100%' },
          { transform: 'translate(0, 0) scale(1)', opacity: 1, transformOrigin: '100% 100%' }
        ], { duration: duration, easing: 'cubic-bezier(.16, 1, .3, 1)', fill: 'backwards' });
        bubble.__xtjSendFlight = motion;
      });
    } catch (eFlight) {}
  }

  function appendMessage(messagesEl, msg) {
    if (!messagesEl) return null;
    var empty = messagesEl.querySelector('.ai-chat-empty');
    if (empty) {
      try { empty.remove(); } catch (e) {}
    }
    var node = buildMessageNode(msg, messagesEl);
    // ★ 2026-09-29（审计 S1）：把消息对象与 DOM 节点互相关联。历史到达后需要按
    //   「这个节点是不是本地未同步的轮次」来决定保留/摘除，光靠顺序或 class 不够可靠。
    node._msgRef = msg;
    messagesEl.appendChild(node);
    if (msg && msg.role === 'assistant' && Array.isArray(msg.site_cards)) {
      msg.site_cards.forEach(function(card) {
        try { renderAiToolCard(node, card, node.querySelector('.ai-msg-bubble')); } catch (e) {}
      });
    }
    var reader=aiReading(messagesEl,false);if(reader)reader.track(node,msg,{pin:node.classList.contains('generating')});
    return node;
  }

  // History rows are built in batches rather than through appendMessage, so
  // restore their structured tool cards here as well. `nextMessageNodes` keeps
  // each card attached to the assistant turn that produced it (and lets older
  // paginated rows insert before the already-rendered history).
  function renderAiHistoryCards(messagesEl, messages, messageNodes, nextMessageNodes) {
    if (!messagesEl) return;
    var rows = Array.isArray(messages) ? messages : [];
    var nodes = Array.isArray(messageNodes) ? messageNodes : [];
    var nextNodes = Array.isArray(nextMessageNodes) ? nextMessageNodes : [];
    rows.forEach(function(msg, index) {
      if (!msg || msg.role !== 'assistant' || !Array.isArray(msg.site_cards) || (nodes[index] && nodes[index]._lazyAiCards)) return;
      var insertBeforeNode = nodes[index + 1] || nextNodes[index] || null;
      msg.site_cards.forEach(function(card) {
        try { renderAiToolCard(nodes[index] || messagesEl, card, nodes[index] ? nodes[index].querySelector('.ai-msg-bubble') : insertBeforeNode); } catch (e) {}
      });
    });
  }

  function removeLastUserMessage(messagesEl) {
    if (!messagesEl) return;
    var nodes = messagesEl.querySelectorAll('.ai-msg.user');
    if (nodes && nodes.length) {
      try { nodes[nodes.length - 1].remove(); } catch (e) {}
    }
    maybeRestoreEmptyState(messagesEl);
  }

  function takeSmoothTextChunk(pending, options) {
    pending = String(pending || '');
    if (!pending) return '';
    // V6: 流水跟包默认更大块，减少「一顿一顿」
    var maxChunk = Math.max(1, options && options.maxChunk || 48);
    var minChunk = Math.min(maxChunk, Math.max(1, options && options.minChunk || 6));
    if (pending.length <= maxChunk) return pending;

    var punctuation = /[，。！？；：?!.?:;\n]/;
    for (var i = Math.min(maxChunk - 1, pending.length - 1); i >= minChunk - 1; i--) {
      if (punctuation.test(pending.charAt(i))) return pending.slice(0, i + 1);
    }

    if (/^[\x00-\x7F]/.test(pending)) {
      for (var j = Math.min(maxChunk, pending.length - 1); j >= minChunk; j--) {
        var ch = pending.charAt(j);
        if (/\s/.test(ch) || /[,.!?;:]/.test(ch)) return pending.slice(0, j + 1);
      }
    }

    if (/[\uD800-\uDBFF]/.test(pending.charAt(maxChunk - 1)) && /[\uDC00-\uDFFF]/.test(pending.charAt(maxChunk))) maxChunk++;
    return pending.slice(0, maxChunk);
  }

  function decodeBasicEntities(s) {
    return String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
  }
  function streamContentTail(target) {
    var node = target && target.lastElementChild;
    if (node && node.classList && node.classList.contains('ai-stream-cursor')) node = node.previousElementSibling;
    return node;
  }
  function streamEditTarget(el) {
    if (!el) return null;
    if (el.tagName === 'UL' || el.tagName === 'OL') {
      var li = el.lastElementChild;
      return li && li.tagName === 'LI' ? li : el;
    }
    if (el.tagName === 'PRE') {
      var code = el.querySelector('code');
      return code || el;
    }
    return el;
  }
  function lastTextNode(el) {
    var node = el;
    while (node && node.nodeType === 1) node = node.lastChild;
    return node && node.nodeType === 3 ? node : null;
  }
  // Already-rendered Markdown grows by a text suffix or one new list item.
  // Extend that node directly so a long answer is not parsed again each frame.
  function tryExtendStreamHtml(target, prev, next, ink) {
    if (!prev || !next || next.length <= prev.length) return false;
    var i = 0, max = prev.length;
    while (i < max && prev.charCodeAt(i) === next.charCodeAt(i)) i++;
    var j = 0;
    while (j < max - i && prev.charCodeAt(max - 1 - j) === next.charCodeAt(next.length - 1 - j)) j++;
    // 只处理「旧内容原样保留、中间插入一段」的情况；旧内容本身变了就交给逐节点对比。
    if (!j || max < 4 || i + j !== max) return false;
    var suffix = next.slice(next.length - j);
    if (!/^(?:<\/[a-z0-9]+>)+$/i.test(suffix)) return false;
    var delta = next.slice(i, next.length - j);
    if (!delta) return false;
    var tail = streamContentTail(target);
    if (!tail) return false;
    if (delta.charAt(0) === '<') {
      if ((tail.tagName !== 'UL' && tail.tagName !== 'OL') || !/^<li>[\s\S]*<\/li>$/.test(delta)) return false;
      var holder = document.createElement('div');
      holder.innerHTML = delta;
      if (!holder.firstChild || holder.childNodes.length !== 1 || holder.firstChild.tagName !== 'LI') return false;
      var item = holder.firstChild;
      tail.appendChild(item);
      if (ink) ink.inserted(item);
      return true;
    }
    if (/</.test(delta)) return false;
    var added = decodeBasicEntities(delta);
    if (!added) return false;
    var edit = streamEditTarget(tail);
    if (!edit) return false;
    var firstClose = /^<\/([a-z0-9]+)>/i.exec(suffix);
    var expectedTag = firstClose ? firstClose[1].toUpperCase() : '';
    if (next.charAt(i - 1) === '>') {
      if (expectedTag && edit.tagName !== expectedTag) return false;
      var created = document.createTextNode(added);
      edit.appendChild(created);
      if (ink) ink.record(created, 0, created.length);
      return true;
    }
    var textNode = lastTextNode(edit);
    if (!textNode) return false;
    if (expectedTag && textNode.parentNode && textNode.parentNode.tagName !== expectedTag) return false;
    var start = textNode.length;
    textNode.appendData(added);
    if (ink) ink.record(textNode, start, textNode.length);
    return true;
  }

  // Closed blocks stay in the caller's block cache. This only bounds the open
  // tail: a long list re-renders the current line, and a long paragraph
  // re-renders its plain suffix, once the result has matched a full render.
  function createTailAccelerator(render) {
    var listKey = '', listHtml = '', listVerified = '', frozenHead = '', frozenHtml = '';
    function reset() { listKey = ''; listHtml = ''; listVerified = ''; frozenHead = ''; frozenHtml = ''; }
    function joinHtml(base, extra) {
      if (!extra) return base || '';
      if (!base) return extra;
      var openBase = /^<(\w+)>/.exec(base), openExtra = /^<(\w+)>/.exec(extra);
      if (!openBase || !openExtra || openBase[1] !== openExtra[1]) return null;
      var tag = openBase[1], close = '</' + tag + '>';
      if (base.slice(-close.length) !== close || extra.slice(-close.length) !== close) return null;
      if (tag === 'ul' || tag === 'ol') return base.slice(0, -close.length) + extra.slice(tag.length + 2);
      if (tag === 'p') return base.slice(0, -4) + extra.slice(3, -4) + '</p>';
      return null;
    }
    function plainSuffix(text) { return !!text && text.indexOf('\n') < 0 && !/[*`#\[\]|<>]/.test(text); }
    function renderTail(tail) {
      if (!tail) return '';
      if (tail.length < 240 || /```|\||<|>/.test(tail) || /\n[ \t]*\n/.test(tail)) return render(tail);
      if (/^(?:[-*+] |\d+\. )/m.test(tail) && tail.indexOf('\n') > 0) {
        var end = tail.lastIndexOf('\n'), complete = tail.slice(0, end), partial = tail.slice(end + 1);
        var lines = complete.split('\n'), ok = true;
        for (var li = 0; li < lines.length; li++) if (lines[li] && !/^(?:[-*+] |\d+\. )/.test(lines[li])) ok = false;
        if (!ok) return render(tail);
        if (!listKey || complete.indexOf(listKey) !== 0) { listKey = ''; listHtml = ''; listVerified = ''; }
        if (complete !== listKey) {
          var built = '';
          if (listKey && listHtml && complete.indexOf(listKey + '\n') === 0) {
            built = listHtml;
            var extraLines = complete.slice(listKey.length + 1).split('\n');
            for (var ei = 0; ei < extraLines.length; ei++) {
              built = joinHtml(built, render(extraLines[ei]));
              if (!built) break;
            }
          } else built = render(complete);
          if (!built) { listKey = ''; listHtml = ''; listVerified = ''; return render(tail); }
          listHtml = built; listKey = complete;
        }
        var listed = partial ? joinHtml(listHtml, render(partial)) : listHtml;
        if (!listed) { listKey = ''; listHtml = ''; listVerified = ''; return render(tail); }
        if (listVerified !== complete) {
          if (listed !== render(tail)) { listKey = ''; listHtml = ''; listVerified = ''; return render(tail); }
          listVerified = complete;
        }
        return listed;
      }
      if (tail.indexOf('\n') >= 0 || /^(?:[-*+] |\d+\. )/.test(tail)) return render(tail);
      var restLen = frozenHead && tail.indexOf(frozenHead) === 0 ? tail.length - frozenHead.length : tail.length;
      if (!frozenHead || tail.indexOf(frozenHead) !== 0 || !plainSuffix(tail.slice(frozenHead.length)) || restLen > 220) {
        var cut = tail.length - 120;
        if (cut < 40) return render(tail);
        if (/[\uDC00-\uDFFF]/.test(tail.charAt(cut))) cut++;
        var head = tail.slice(0, cut), rest = tail.slice(cut);
        if (!plainSuffix(rest)) return render(tail);
        var headHtml = frozenHtml && frozenHead && head.indexOf(frozenHead) === 0 ? joinHtml(frozenHtml, render(head.slice(frozenHead.length))) : render(head);
        var joined = headHtml && joinHtml(headHtml, render(rest));
        if (!joined || joined !== render(tail)) return render(tail);
        frozenHead = head; frozenHtml = headHtml;
        return joined;
      }
      return joinHtml(frozenHtml, render(tail.slice(frozenHead.length))) || render(tail);
    }
    return { reset: reset, render: renderTail };
  }

  /* ── 流式 Markdown 补丁 ──────────────────────────────────────────────
     Rich Markdown remains on the full parser + node diff path because an
     unfinished link/emphasis/table can change meaning as more text arrives.
     That path preserves stable DOM nodes, but parsing/traversing can still
     scale with the open block. Plain prose uses the bounded direct-append
     path below, so common answers do not repeatedly parse their whole body. */
  // stable：流式缓存里已经定稿的块的 HTML 前缀（html 以它开头，且它由若干完整的顶层节点组成）。
  // 传入时只解析、对比它后面的部分，前面的节点原样保留；否则整篇解析并逐节点对比，
  // 长回答每一帧的代价就会随长度增长。
  function patchInnerHTML(targetEl, html, ink, stable) {
    if (!targetEl) return;
    // ★ 第二轮修复（点-6）：内容没变时直接跳过。重复事件/重渲染会带着
    //   与上一帧完全相同的 html 再调进来，旧逻辑仍要整段 parse + 全量
    //   diff；长回复下每帧都这样就是白白占主线程。html 相同则 DOM 已是
    //   对的，无需再 diff。
    if (targetEl.__xtjStreamHtml === html) return;
    if (targetEl.__xtjStreamHtml && tryExtendStreamHtml(targetEl, targetEl.__xtjStreamHtml, html, ink)) {
      targetEl.__xtjStreamHtml = html;
      return;
    }
    function children(parent, wanted, depth, skip) {
      var old = Array.from(parent.childNodes).filter(function(n) { return !(n.nodeType === 1 && n.classList.contains('ai-stream-cursor')); });
      var pos = skip || 0;
      Array.from(wanted.childNodes).forEach(function(want) {
        var have = old[pos++];
        if (!have) { var added = want.cloneNode(true); parent.insertBefore(added, parent.querySelector(':scope > .ai-stream-cursor')); if (ink) ink.inserted(added); return; }
        if (have.nodeType === want.nodeType && (want.nodeType === 3 ? have.data === want.data : have.isEqualNode(want))) return;
        if (have.nodeType === 3 && want.nodeType === 3) {
          var before = have.data;
          if (want.data.indexOf(before) === 0) { have.appendData(want.data.slice(before.length)); if (ink) ink.record(have, before.length, have.length); }
          else have.data = want.data;
          return;
        }
        var same = have.nodeType === 1 && want.nodeType === 1 && have.tagName === want.tagName && depth < 32 && have.attributes.length === want.attributes.length;
        if (same) same = Array.from(want.attributes).every(function(a) { return have.getAttribute(a.name) === a.value; });
        if (same) children(have, want, depth + 1);
        else parent.replaceChild(want.cloneNode(true), have);
      });
      for (; pos < old.length; pos++) if (old[pos].parentNode === parent) old[pos].remove();
    }
    try {
      var holder = document.createElement('div');
      var known = targetEl.__xtjStable;
      if (stable && html.indexOf(stable) === 0 && known && stable.indexOf(known.html) === 0 && known.nodes <= targetEl.childNodes.length) {
        // 沿用已经对齐过的前缀，只解析并对比它后面的部分（含刚定稿的那一块）。
        holder.innerHTML = html.slice(known.html.length);
        children(targetEl, holder, 0, known.nodes);
        if (stable.length > known.html.length) {
          var grown = document.createElement('div');
          grown.innerHTML = stable.slice(known.html.length);
          targetEl.__xtjStable = { html: stable, nodes: known.nodes + grown.childNodes.length };
        }
      } else {
        holder.innerHTML = html;
        children(targetEl, holder, 0);
        targetEl.__xtjStable = null;
        if (stable && html.indexOf(stable) === 0) {
          var whole = document.createElement('div');
          whole.innerHTML = stable;
          targetEl.__xtjStable = { html: stable, nodes: whole.childNodes.length };
        }
      }
    } catch (_) {
      // C-7：回退不再直接写原始 innerHTML。优先再过一次 sanitize 后写；
      // 取不到 sanitizer 时只保留已有内容（textContent 自赋值不注入新 HTML）。
      var _san = window.XtjAiCore && window.XtjAiCore.Markdown && window.XtjAiCore.Markdown.sanitize;
      if (typeof _san === 'function') { try { targetEl.innerHTML = _san(html); } catch (eSan) { targetEl.textContent = targetEl.textContent; } }
      else targetEl.textContent = targetEl.textContent;
      targetEl.__xtjStable = null;
    }
    targetEl.__xtjStreamHtml = html;
  }

  // Closed ordinary paragraphs cannot change when a later chunk arrives.
  // Keep their markup per renderer; lists, tables, fences and unfinished inline
  // syntax stay in the full parser. A first-use equivalence check also keeps
  // alternate Markdown implementations on their original rendering path.
  function createStreamingMarkdownCache(render) {
    var prefix = '', markup = '', verified = false, disabled = false;
    var blocks = new Map();
    var tailAccel = createTailAccelerator(function(text) { return render(text, true); });
    // 只由「顶格列表项」组成的块。列表项之间隔着空行也会被并成同一个列表，
    // 所以这种块只有在后面紧跟一个明确不是列表/缩进续行的块时，才能单独冻结。
    function isFlatList(text) {
      var lines = text.split('\n'), items = 0;
      for (var i = 0; i < lines.length; i++) {
        if (!lines[i]) continue;
        if (!/^(?:[-*+] |\d+\. )/.test(lines[i])) return false;
        items++;
      }
      return items > 0;
    }
    function safeBlock(text, following) {
      if (/```|\||<|>/.test(text)) return false;
      if (/^[ \t]*(?:[-*+] |\d+\. )/m.test(text)) {
        if (!following || !isFlatList(text) || /^[ \t\-*+\d]/.test(following)) return false;
      }
      var rest = text.replace(/`[^`\n]*`/g, '')
        .replace(/!?\[[^\]\n]*\]\([^\)\n]*\)/g, '')
        .replace(/\*\*[^*]+\*\*/g, '').replace(/\*[^*]+\*/g, '');
      return !/[`*\[\]]/.test(rest);
    }
    // 从 start 开始的一个「已经写完」的代码块或表格：返回它的原文和下一块的起点；不是则返回 null。
    // 代码块：以 ``` 开头，找到单独成行的结束围栏，且后面已经出现空行。
    // 表格：每一行都以 | 开头并以 | 结尾（至少两行），后面已经出现空行，且下一块不是表格的延续。
    function closedStructure(tail, start) {
      var gap = /\n[ \t]*\n+/g, end, found;
      if (tail.indexOf('```', start) === start) {
        var open = tail.indexOf('\n', start);
        if (open < 0) return null;
        var close = /\n```[ \t]*(?=\n)/g;
        close.lastIndex = open;
        found = close.exec(tail);
        if (!found) return null;
        end = found.index + found[0].length;
        if (tail.slice(start, end).length > 8192) return null;
        gap.lastIndex = end;
        found = gap.exec(tail);
        if (!found || found.index !== end) return null;
        return { text: tail.slice(start, end), next: gap.lastIndex };
      }
      if (tail.charAt(start) !== '|') return null;
      gap.lastIndex = start;
      found = gap.exec(tail);
      if (!found) return null;
      var table = tail.slice(start, found.index), rows = table.split('\n');
      if (rows.length < 2 || table.length > 8192 || /```|<|>/.test(table)) return null;
      for (var ri = 0; ri < rows.length; ri++) if (!/^\|.*\|[ \t]*$/.test(rows[ri])) return null;
      var after = tail.charAt(gap.lastIndex);
      if (!after || after === '|') return null;
      return { text: table, next: gap.lastIndex };
    }
    var cache = function(text) {
      if (disabled) return render(text, true);
      if (prefix && text.indexOf(prefix) !== 0) { prefix = ''; markup = ''; verified = false; blocks.clear(); tailAccel.reset(); }
      var tail = text.slice(prefix.length), breaks = /\n[ \t]*\n+/g, match, committed = 0;
      var structural = false;
      while ((match = breaks.exec(tail))) {
        var block = tail.slice(committed, match.index);
        if (!safeBlock(block, tail.slice(breaks.lastIndex, breaks.lastIndex + 1))) {
          // 已经写完的代码块和表格也可以定稿：否则回答里出现第一个表格或代码块之后，
          // 后面所有内容每一帧都要整段重新解析，回答越长越卡。
          var closed = closedStructure(tail, committed);
          if (!closed) break;
          markup += render(closed.text, true);
          committed = closed.next;
          breaks.lastIndex = committed;
          structural = true;
          continue;
        }
        var html = blocks.get(block);
        if (html === undefined) {
          html = render(block, true);
          if (blocks.size < 64 && block.length <= 8192) blocks.set(block, html);
        }
        markup += html;
        committed = breaks.lastIndex;
      }
      if (committed) prefix += tail.slice(0, committed);
      var result = markup + tailAccel.render(tail.slice(committed));
      // 每定稿一个代码块或表格，都和整篇渲染核对一次；不一致就永久退回整篇渲染。
      if (structural) verified = false;
      if (!verified && prefix) {
        var full = render(text, true);
        if (result !== full) { disabled = true; prefix = ''; markup = ''; blocks.clear(); tailAccel.reset(); return full; }
        verified = true;
      }
      return result;
    };
    // 已经核对过与整篇渲染一致、可以原样保留 DOM 的定稿前缀。
    cache.stable = function() { return verified && !disabled ? markup : ''; };
    return cache;
  }

  // Optional local-only stream timing probe. Enable from the browser console
  // with sessionStorage.setItem('xtj-ai-stream-diagnostics', '1') and reload.
  // It records parsed SSE receipt → DOM commit and the following frame window;
  // nothing is sent to the server. Sampling is disabled by default.
  function createAiStreamMetricsReporter(channel) {
    var enabled = false;
    try { enabled = window.sessionStorage && window.sessionStorage.getItem('xtj-ai-stream-diagnostics') === '1'; } catch (_) {}
    if (!enabled) return null;
    var samples = window.__xtjAiStreamTimings || (window.__xtjAiStreamTimings = []);
    return function(metrics) {
      var sample = {
        channel: channel || 'chat',
        receivedAt: metrics.receivedAt,
        lastReceivedAt: metrics.lastReceivedAt,
        renderedAt: metrics.renderedAt,
        receiveToDomMs: Math.max(0, metrics.renderedAt - metrics.lastReceivedAt),
        firstReceiveToDomMs: Math.max(0, metrics.renderedAt - metrics.receivedAt),
        renderMs: metrics.renderMs,
        packetChars: metrics.packetChars,
        outputChars: metrics.outputChars
      };
      if (samples.length >= 500) samples.shift();
      samples.push(sample);
      if (window.requestAnimationFrame) {
        window.requestAnimationFrame(function() {
          sample.nextFrameAt = window.performance && performance.now ? performance.now() : Date.now();
          sample.receiveToNextFrameMs = Math.max(0, sample.nextFrameAt - metrics.lastReceivedAt);
        });
      }
    };
  }

  // ── 流式显示的两个辅助：让正文匀速流出，并且不把写到一半的 Markdown 记号露出来 ──
  function streamInsideFence(text, lineStart) {
    var marks = text.slice(0, lineStart).match(/^```/gm);
    return !!marks && marks.length % 2 === 1;
  }
  // 只影响「这一帧画什么」，不改已收到的原文：
  // 没写完的 **加粗** / `代码` 先按已闭合来画（文字逐步出现，不闪星号和反引号），
  // 没写完的 [链接](地址) 先只画链接文字。
  function streamDisplayText(text) {
    var ls = text.lastIndexOf('\n') + 1, line = text.slice(ls);
    if (!line || line.charAt(0) === '|' || /^```/.test(line) || streamInsideFence(text, ls)) return text;
    var masked = line.replace(/`[^`\n]*`/g, function(m) { return new Array(m.length + 1).join(' '); });
    var tick = masked.indexOf('`');
    if (tick >= 0) return tick < line.length - 1 ? text + '`' : text.slice(0, ls + tick);
    var link = /(!?)\[([^\]\n]*)(?:\]\([^)\n]*|\])?$/.exec(masked);
    if (link && link[0].length <= 400) {
      var head = text.slice(0, ls + link.index);
      return streamDisplayText(link[1] ? head : head + line.slice(link.index + 1, link.index + 1 + link[2].length));
    }
    var parts = masked.split('**');
    if (parts.length % 2 === 0) {
      var open = parts[parts.length - 1];
      if (!open) return text.slice(0, text.length - 2);
      if (/^\s/.test(open)) return text;
      return text + (open.charAt(open.length - 1) === '*' ? '*' : '**');
    }
    if (/(?:^|[^*\s])\*$/.test(masked)) return text.slice(0, text.length - 1);
    return text;
  }
  // 这一帧最多可以显示到哪里（返回 pending 里的字符数；0 表示先等一等）。
  // 表格按整行出现（表头等分隔行到齐），围栏行、标题和列表记号等到后面有内容再一起出现，
  // 这样屏幕上不会先出现「| a | b |」「-」「#」这类原始记号再变成格式。
  function streamRevealLimit(done, pend, cut) {
    var limit = streamRevealLimitAt(done, pend, cut);
    // 停在某一行开头时，上一行也要过一遍规则：表头行要等分隔行到齐，不能因为下一行开始了就先露出来。
    if (limit > 0 && pend.charAt(limit - 1) === '\n') {
      var earlier = streamRevealLimitAt(done, pend, limit - 1);
      if (earlier < limit - 1) limit = earlier;
    }
    return limit;
  }
  function streamRevealLimitAt(done, pend, cut) {
    var full = done + pend, base = done.length, abs = base + cut;
    var lineStart = full.lastIndexOf('\n', abs - 1) + 1;
    if (lineStart < base) return cut;
    var lineEnd = full.indexOf('\n', abs);
    var soFar = full.slice(lineStart, abs);
    if (!soFar) return cut;
    function at(pos) { return Math.max(0, Math.min(pend.length, pos - base)); }
    if (/^`{1,3}[\w+#.-]*[ \t]*$/.test(soFar)) return at(lineEnd < 0 ? lineStart : lineEnd + 1);
    if (streamInsideFence(full, lineStart)) return cut;
    if (soFar.charAt(0) === '|') {
      if (lineEnd < 0) return at(lineStart);
      var prevStart = lineStart > 1 ? full.lastIndexOf('\n', lineStart - 2) + 1 : 0;
      if (lineStart > 0 && full.charAt(prevStart) === '|') return at(lineEnd + 1);
      var sepEnd = full.indexOf('\n', lineEnd + 1);
      return sepEnd < 0 ? at(lineStart) : at(sepEnd + 1);
    }
    if (/^[ \t#\-*+_=>\d.]+$/.test(soFar)) {
      var available = full.slice(lineStart, lineEnd < 0 ? full.length : lineEnd);
      var content = available.search(/[^ \t#\-*+_=>\d.]/);
      if (content >= 0) return at(Math.max(abs, lineStart + content + 1));
      return at(lineEnd < 0 ? lineStart : lineEnd + 1);
    }
    return cut;
  }

  function createSmoothTextRenderer(targetEl, options) {
    options = options || {};
    var ink = window.XtjAiCore && window.XtjAiCore.InkReveal && window.XtjAiCore.InkReveal.create(targetEl, options);
    var renderStreamMarkdown = createStreamingMarkdownCache(renderMarkdown);
    var reducedMotion = prefersReducedMotion();
    var pending = '';
    var pendingFirstReceivedAt = 0, pendingLastReceivedAt = 0;
    var measureStream = typeof options.onStreamMetrics === 'function';
    var rendered = '';
    var lastParagraphBoundary = -1;
    var plainMarkdownMode = !options.plainStream;
    var plainMarkdownParagraph = null, plainMarkdownTextNode = null;
    var plainMarkdownNodeLimit = 768;
    var rafId = 0;
    var cancelled = false;
    var finished = false;
    var drainState = null;
    var selectionRetryHandler = null;
    function settleDrain(ok) {
      var state = drainState; drainState = null;
      if (!state) return;
      if (state.signal) state.signal.removeEventListener('abort', state.abort);
      if (state.onVisibility && typeof document !== 'undefined') document.removeEventListener('visibilitychange', state.onVisibility);
      state.resolve(ok);
    }
    // A renderer can be created after the global pause button was pressed.
    // Inherit that state so the next streamed chunk cannot restart animation
    // until the user explicitly resumes.
    var paused = !!S.paused;
    var streamClass = options.streamClass || 'ai-streaming-soft';
    var requestFrame = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function(cb) { return setTimeout(cb, 16); };
    var cancelFrame = window.cancelAnimationFrame ? window.cancelAnimationFrame.bind(window) : clearTimeout;

    // P1-4: 检测用户选区是否落在目标元素内，若是则跳过 innerHTML 替换
    function isSelectionInTarget(el) {
      try {
        var sel = window.getSelection && window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
        var range = sel.getRangeAt(0);
        if (!range) return false;
        return el && el.contains(range.commonAncestorContainer);
      } catch (e) { return false; }
    }
    // Coalesce received packets into one display-frame patch. The network
    // supplies the stream's pace; a second character queue only adds latency.
    // plainStream 模式：单文本节点复用，避免每帧 createTextNode 触发 reflow
    var plainTextNode = null;
    var plainTextBuffer = '';
    // V3: 末尾呼吸竖线光标 (替代闪光光点)
    var cursor = null;
    function ensureCursor() {
      // ★ 2026-09-26（审计 AI 前端 P2-3）：光标被 innerHTML 重建抹掉后，cursor 变量
      //   仍指向游离节点 → 原实现直接 return，光标永远不再出现（实测只在第一帧可见）。
      //   这里检测到已脱离 DOM 就把引用置空，走下面的重新创建分支。
      if (cursor && cursor.parentNode !== targetEl) cursor = null;
      if (cursor || finished || cancelled) return;
      try {
        cursor = document.createElement('span');
        cursor.className = 'ai-stream-cursor';
        cursor.setAttribute('aria-hidden', 'true');
        if (options.plainStream && plainTextNode && plainTextNode.parentNode === targetEl) {
          // 插在 plainTextNode 之后
          if (plainTextNode.nextSibling) targetEl.insertBefore(cursor, plainTextNode.nextSibling);
          else targetEl.appendChild(cursor);
        } else {
          targetEl.appendChild(cursor);
        }
      } catch (e) {}
    }
    function removeCursor() {
      try { if (cursor && cursor.parentNode) cursor.parentNode.removeChild(cursor); } catch (e) {}
      cursor = null;
    }

    function clearFrame() {
      if (!rafId) return;
      try { cancelFrame(rafId); } catch (e) {}
      rafId = 0;
    }
    function clearSelectionRetry() {
      if (!selectionRetryHandler) return;
      try { document.removeEventListener('selectionchange', selectionRetryHandler); } catch (_) {}
      selectionRetryHandler = null;
    }

    function ensurePlainTextNode() {
      if (plainTextNode && plainTextNode.parentNode === targetEl) return plainTextNode;
      // 初始化时插入新文本节点（放在光标前面，光标可能尚未存在）
      plainTextNode = document.createTextNode('');
      targetEl.insertBefore(plainTextNode, cursor || null);
      return plainTextNode;
    }

    // Plain prose is the common streaming case. Append it directly in bounded
    // text nodes instead of reparsing and diffing the accumulated answer on
    // every frame. As soon as Markdown syntax appears, switch back to the
    // established parser so links, code, lists and tables keep their behavior.
    function appendPlainMarkdown(next) {
      if (!plainMarkdownMode || /[\r\n`*_{}\[\]<>!|#\\+\-]/.test(next) || /\d+\./.test(next) ||
          (/\.$/.test(plainMarkdownTextNode && plainMarkdownTextNode.data || '') && /^\s/.test(next))) {
        plainMarkdownMode = false;
        return false;
      }
      if (!plainMarkdownParagraph || plainMarkdownParagraph.parentNode !== targetEl) {
        plainMarkdownParagraph = document.createElement('p');
        targetEl.insertBefore(plainMarkdownParagraph, cursor || null);
        plainMarkdownTextNode = null;
      }
      var rest = next;
      while (rest) {
        if (!plainMarkdownTextNode || plainMarkdownTextNode.length >= plainMarkdownNodeLimit) {
          plainMarkdownTextNode = document.createTextNode('');
          plainMarkdownParagraph.appendChild(plainMarkdownTextNode);
        }
        var count = Math.min(rest.length, plainMarkdownNodeLimit - plainMarkdownTextNode.length);
        // Don't split a surrogate pair across text nodes.
        if (count < rest.length && count > 0 && /[\uD800-\uDBFF]/.test(rest.charAt(count - 1)) && /[\uDC00-\uDFFF]/.test(rest.charAt(count))) count--;
        if (!count && plainMarkdownTextNode.length) { plainMarkdownTextNode = null; continue; }
        if (!count) count = Math.min(rest.length, 2);
        var part = rest.slice(0, count), start = plainMarkdownTextNode.length;
        plainMarkdownTextNode.appendData(part);
        if (ink) ink.record(plainMarkdownTextNode, start, plainMarkdownTextNode.length);
        rest = rest.slice(count);
      }
      return true;
    }

    function resumePlainMarkdownTail() {
      if (options.plainStream) return;
      var boundary = lastParagraphBoundary;
      if (boundary < 0) return;
      var tail = rendered.slice(boundary + 2);
      if (!tail || tail !== tail.trim() || /[\r\n`*_{}\[\]<>!|#\\+\-]/.test(tail) || /\d+\./.test(tail)) return;
      var paragraph = cursor && cursor.parentNode === targetEl ? cursor.previousElementSibling : targetEl.lastElementChild;
      if (!paragraph || paragraph.tagName !== 'P' || paragraph.childNodes.length !== 1 || paragraph.firstChild.nodeType !== 3 || paragraph.textContent !== tail) return;
      plainMarkdownParagraph = paragraph;
      plainMarkdownTextNode = paragraph.firstChild;
      plainMarkdownMode = true;
    }

    var holdSince = 0, lastAppendAt = 0, paceCredit = 0;
    function emitText(force) {
      if (cancelled || !targetEl) return;
      if (!pending) {
        if (streamClass) targetEl.classList.remove(streamClass);
        return;
      }
      if (streamClass) targetEl.classList.add(streamClass);
      var renderStartedAt = measureStream ? (window.performance && performance.now ? performance.now() : Date.now()) : 0;
      var next = pending;
      // 匀速流出（用户 2026-11-13 要求，像 ChatGPT / Claude 那样连续流出）：
      // 模型的字是一小批一小批到的，直接落地就是「停一下、跳几个字」。这里每帧放出积压的约十五分之一，
      // 不足一个字的部分累计到下一帧，于是字按到达的平均速度连续出现，比到达晚约 0.25 秒；
      // 总时长不变。积压很大时加快；收尾强制刷新和关闭动效时一次放完。
      // ★ 2026-11-14（用户要求）：正文回复由 0.17s 放慢到 0.25s（10 → 15，大积压 6 → 9）。
      //   flowPace 只挂在正文 renderer 上，思考过程 renderer 不带该选项，故思考过程节奏完全不变。
      var take = pending.length;
      if (options.flowPace && !reducedMotion && !force) {
        paceCredit += Math.max(0.34, pending.length / (pending.length > 600 ? 9 : 15));
        take = Math.min(pending.length, Math.floor(paceCredit));
        if (take <= 0) return;
        paceCredit -= take;
        if (take < pending.length && /[\uD800-\uDBFF]/.test(pending.charAt(take - 1)) && /[\uDC00-\uDFFF]/.test(pending.charAt(take))) take++;
        if (take >= pending.length) paceCredit = 0;
      }
      // 写到一半的 Markdown 结构（表格行、围栏行、行首记号）
      // 等这一行补完整再一起出现，屏幕上不先露出「| a | b |」「-」「#」这类原始记号。
      // 上游停顿超过 0.9 秒、总共等了 6 秒、收尾或关闭动效时照常显示。
      if (options.flowPace && !options.plainStream && !reducedMotion && !force) {
        var limit = streamRevealLimit(rendered, pending, take);
        if (limit <= 0) {
          var holdNow = window.performance && performance.now ? performance.now() : Date.now();
          if (!holdSince) holdSince = holdNow;
          if (holdNow - lastAppendAt < 900 && holdNow - holdSince < 6000 && !drainState) return;
        } else { take = limit; holdSince = 0; }
      } else holdSince = 0;
      if (take < pending.length) { next = pending.slice(0, take); pending = pending.slice(take); }
      else pending = '';
      var firstReceivedAt = pendingFirstReceivedAt, lastReceivedAt = pendingLastReceivedAt;
      if (!pending) pendingFirstReceivedAt = pendingLastReceivedAt = 0;
      if (!next) return;
      var priorLength = rendered.length;
      rendered += next;
      var nextBoundary = next.lastIndexOf('\n\n');
      if (nextBoundary >= 0) lastParagraphBoundary = priorLength + nextBoundary;
      else if (priorLength && next.charAt(0) === '\n' && rendered.charAt(priorLength - 1) === '\n') lastParagraphBoundary = priorLength - 1;
      if (ink) ink.begin();
      if (options.plainStream) {
        // 流水模式：累积到 plainTextBuffer，一次写入单文本节点（不每帧建节点）
        plainTextBuffer += next;
        var node = ensurePlainTextNode();
        // Append only the received suffix, retaining the existing text node.
        var oldLength = node.length;
        try { node.appendData(next); if (ink) ink.record(node, oldLength, node.length); } catch (e) { node.textContent = plainTextBuffer; }
      } else {
        // The display scheduler already bounds patches to a frame. Wall-clock
        // precision or clock corrections must not suppress an accepted frame.
        if (!isSelectionInTarget(targetEl)) {
          if (!appendPlainMarkdown(next)) {
            patchInnerHTML(targetEl, renderStreamMarkdown(options.flowPace && !force ? streamDisplayText(rendered) : rendered), ink, renderStreamMarkdown.stable());
            resumePlainMarkdownTail();
          } else { delete targetEl.__xtjStreamHtml; targetEl.__xtjStable = null; }
        } else if (!selectionRetryHandler) {
          // Consumed text must not be lost while the user has a selection.
          // Re-render the accumulated text once the selection clears.
          selectionRetryHandler = function() {
            if (isSelectionInTarget(targetEl)) return;
            try { document.removeEventListener('selectionchange', selectionRetryHandler); } catch (_) {}
            selectionRetryHandler = null;
            try { patchInnerHTML(targetEl, renderStreamMarkdown(rendered), ink, renderStreamMarkdown.stable()); } catch (_) {}
          };
          try { document.addEventListener('selectionchange', selectionRetryHandler); } catch (_) {}
        }
      }
      if (ink) ink.commit();
      ensureCursor();
      if (typeof options.onRender === 'function') {
        try { options.onRender(rendered); } catch (e2) {}
      }
      if (measureStream) {
        var renderedAt = window.performance && performance.now ? performance.now() : Date.now();
        try { options.onStreamMetrics({
          receivedAt: firstReceivedAt,
          lastReceivedAt: lastReceivedAt,
          renderedAt: renderedAt,
          renderMs: renderedAt - renderStartedAt,
          packetChars: next.length,
          outputChars: rendered.length
        }); } catch (_) {}
      }
      if (!pending) {
        // Keep the class until the reply finishes. Toggling it every frame
        // dirties style in the same turn the scroller measures layout.
        if (finished && streamClass) targetEl.classList.remove(streamClass);
        if (finished && typeof options.onDone === 'function') {
          try { options.onDone(); } catch (e) {}
        }
      }
    }

    function tick() {
      rafId = 0;
      if (cancelled || paused) return;
      emitText();
      if (pending) schedule();
      else if (drainState) api.finish(drainState.finalText);
    }

    function schedule() {
      if (cancelled || !pending || rafId || paused) return;
      if (reducedMotion) {
        emitText(true);
        return;
      }
      rafId = requestFrame(tick);
    }

    var api = {
      // ★ 渲染器通道标记：'chat'（普通聊天）/ 'deep'（深页），供按通道清理
      channel: options.channel || 'chat',
      // ★ 是否会被取消：cancel() 会置位。收尾判定是否仍可安全对目标写内容。
      isCancelled: false,
      append: function(text, receivedAt) {
        if (cancelled || !targetEl || !text || finished) return;
        if (measureStream) {
          var stamp = Number(receivedAt) || (window.performance && performance.now ? performance.now() : Date.now());
          if (!pending) pendingFirstReceivedAt = stamp;
          pendingLastReceivedAt = stamp;
        }
        pending += String(text);
        lastAppendAt = window.performance && performance.now ? performance.now() : Date.now();
        if (S.activeRenderers.indexOf(api) === -1) S.activeRenderers.push(api);
        if (!paused) schedule();
      },
      flush: function() {
        if (cancelled || !targetEl) return;
        clearFrame();
        emitText(true);
        if (drainState) api.finish(drainState.finalText);
      },
      pause: function() {
        paused = true;
        clearFrame();
      },
      resume: function() {
        if (!paused) return;
        paused = false;
        if (pending) schedule();
      },
      isPaused: function() { return paused; },
      drain: function(finalText, signal) {
        if (cancelled || !targetEl || signal&&signal.aborted) return Promise.resolve(false);
        if (drainState) return drainState.promise;
        if (finished) return Promise.resolve(true);
        var final = typeof finalText === 'string' && finalText.length ? finalText : rendered + pending;
        // A sanitized replacement must take effect immediately. Only an unseen
        // suffix can follow the existing stream without replaying old text.
        // Large authoritative terminal snapshots can settle directly.
        if (final.indexOf(rendered) !== 0 || reducedMotion || (typeof document !== 'undefined' && document.hidden) || !final || final.length-rendered.length>8192) {
          api.finish(final); return Promise.resolve(true);
        }
        pending = final.slice(rendered.length); paused = false;
        if (!pending) { api.finish(final); return Promise.resolve(true); }
        var state = { finalText: final, signal: signal, resolve: null, abort: function() { api.stop(); }, onVisibility: null };
        state.promise = new Promise(function(resolve) { state.resolve = resolve; });
        drainState = state;
        if (S.activeRenderers.indexOf(api) === -1) S.activeRenderers.push(api);
        if (signal) {
          if (signal.aborted) { api.stop(); return state.promise; }
          signal.addEventListener('abort', state.abort, { once: true });
        }
        if (typeof document !== 'undefined') {
          state.onVisibility = function() {
            if (document.hidden && drainState === state) api.finish(state.finalText);
          };
          document.addEventListener('visibilitychange', state.onVisibility);
        }
        schedule(); return state.promise;
      },
      finish: function(finalText) {
        var idx = S.activeRenderers.indexOf(api);
        if (idx !== -1) S.activeRenderers.splice(idx, 1);
        if (cancelled || finished || !targetEl) return;
        clearFrame();
        clearSelectionRetry();
        if (pending && !(typeof finalText === 'string' && finalText.length > 0)) emitText(true);
        finished = true;
        paused = false;
        // 只用有效内容覆盖, 避免空字符串清掉已流式渲染的文字
        if (typeof finalText === 'string' && finalText.length > 0) rendered = finalText;
        pending = '';
        removeCursor();
        // 兜底: 如果渲染完还是空的, 显示提示
        if (!rendered || rendered.trim().length === 0) {
          rendered = 'AI 暂无回复，请重试。';
          targetEl.classList.add('ai-empty-fallback');
        }
        try { if (AI_DEBUG) console.log('[AI-RENDER] finish len:', rendered.length, 'el:', targetEl.tagName, targetEl.className); } catch(_) {}
        if (options.plainStream) {
          plainTextBuffer = rendered;
          var plainNode = ensurePlainTextNode();
          if (plainNode.data !== rendered) plainNode.data = rendered;
        } else patchInnerHTML(targetEl, renderMarkdown(rendered));
        targetEl.classList.remove(streamClass);
        if (typeof options.onRender === 'function') {
          try { options.onRender(rendered); } catch (e3) {}
        }
        if (typeof options.onDone === 'function') {
          try { options.onDone(); } catch (e) {}
        }
        settleDrain(true);
      },
      stop: function() {
        if (cancelled) return;
        clearFrame();
        clearSelectionRetry();
        if (pending) emitText(true);
        if (ink) ink.clear();
        finished = true;
        removeCursor();
        if (streamClass && targetEl) targetEl.classList.remove(streamClass);
        var stopIndex = S.activeRenderers.indexOf(api);
        if (stopIndex !== -1) S.activeRenderers.splice(stopIndex, 1);
        settleDrain(false);
      },
      cancel: function() {
        var idx2 = S.activeRenderers.indexOf(api);
        if (idx2 !== -1) S.activeRenderers.splice(idx2, 1);
        if (cancelled) return;
        cancelled = true;
        if (ink) ink.clear();
        settleDrain(false);
        api.isCancelled = true;
        clearFrame();
        clearSelectionRetry();
        removeCursor();
        pending = '';
        rendered = '';
        // 如果已经 finish（正常完成），不要清空目标元素，避免把最终内容抹掉
        if (!finished) {
          try { if (targetEl) { delete targetEl.__xtjStreamHtml; targetEl.innerHTML = ''; } } catch (e) {}
        }
        if (streamClass && targetEl) targetEl.classList.remove(streamClass);
        targetEl = null;
      }
    };
    return api;
  }

  function bindVisualViewport(messagesEl, input, inputBar) {
    var root = input.closest("#panelDeepThink") || getAiRoot();
    var researchViewport = root && root.id === "panelDeepThink";
    if (!root) return function() {};

    function fitResearchComposer() {
      if(researchViewport)updateResearchPromptPosition(messagesEl);
      if (!researchViewport || root.classList.contains('hidden') || document.activeElement !== input) return;
      var scroller = input.closest('.dt-page'), vv = window.visualViewport;
      if (!scroller) return;
      var visibleTop = vv ? vv.offsetTop : 0, visibleBottom = visibleTop + (vv ? vv.height : window.innerHeight);
      var bounds = input.getBoundingClientRect(), parentBounds = scroller.getBoundingClientRect();
      var sendButton = inputBar.querySelector('#dtSendBtn');
      if (sendButton) {
        var sendBounds = sendButton.getBoundingClientRect();
        bounds = { top: Math.min(bounds.top, sendBounds.top), bottom: Math.max(bounds.bottom, sendBounds.bottom) };
      }
      var bottom = Math.min(parentBounds.bottom, visibleBottom) - 12, top = Math.max(parentBounds.top, visibleTop) + 12;
      if (bounds.bottom > bottom) scroller.scrollTop += bounds.bottom - bottom;
      else if (bounds.top < top) scroller.scrollTop -= top - bounds.top;
      updateResearchPromptPosition(messagesEl);
    }

    function applyViewport() {
      if (researchViewport ? root.classList.contains("hidden") : !S.active || document.body.classList.contains("xtj-research-open")) return;
      var vv = window.visualViewport;
      var keyboardHeight = 0;
      var viewportHeight = null;
      if (vv) {
        keyboardHeight = Math.max(0, Math.round(window.innerHeight - vv.height - vv.offsetTop));
        viewportHeight = Math.max(280, Math.round(vv.height));
      }
      if (document.documentElement.classList.contains('xtj-ios-viewport')) {
        // The site shell already follows VisualViewport; a second fixed input
        // offset would lift the composer and leave a keyboard-sized blank area.
        inputBar.style.position = ''; inputBar.style.bottom = '';
        inputBar.style.left = ''; inputBar.style.width = ''; inputBar.style.zIndex = '';
        messagesEl.style.paddingBottom = '';
        root.classList.toggle('ai-keyboard-open', document.documentElement.classList.contains('xtj-keyboard-open'));
        root.style.setProperty('--ai-keyboard-offset', '0px'); root.style.setProperty('--ai-viewport-height', '100%');
        if (!researchViewport) updateInputMetrics();
        else requestAnimationFrame(function() { if (!disposed) fitResearchComposer(); });
        return;
      }
      // ★ U3: clamp keyboardHeight 防某些浏览器算出异常值
      var maxKb = Math.round(window.innerHeight * 0.6);
      if (keyboardHeight > maxKb) keyboardHeight = maxKb;
      root.classList.toggle('ai-keyboard-open', keyboardHeight > 0);

      if (_isTouchMobile) {
        // 移动端：输入框 position:fixed 浮在键盘上方，容器不缩放
        if (keyboardHeight > 0) {
          var barRect = inputBar.getBoundingClientRect();
          var rootRect = root.getBoundingClientRect();
          inputBar.style.position = 'fixed';
          inputBar.style.bottom = keyboardHeight + 'px';
          inputBar.style.left = rootRect.left + 'px';
          inputBar.style.width = rootRect.width + 'px';
          inputBar.style.zIndex = '100';
          messagesEl.style.paddingBottom = 'calc(var(--ai-input-height, 72px) + ' + keyboardHeight + 'px + 14px)';
        } else {
          inputBar.style.position = '';
          inputBar.style.bottom = '';
          inputBar.style.left = '';
          inputBar.style.width = '';
          inputBar.style.zIndex = '';
          messagesEl.style.paddingBottom = '';
        }
      } else {
        // 桌面端：保持原有行为（缩放高度）
        root.style.setProperty('--ai-keyboard-offset', keyboardHeight + 'px');
        root.style.setProperty('--ai-viewport-height', viewportHeight ? viewportHeight + 'px' : '100%');
      }
      if (!researchViewport) updateInputMetrics();
      else requestAnimationFrame(function() { if (!disposed) fitResearchComposer(); });
      if (keyboardHeight > 0 && isNearBottom(messagesEl, 120)) {
        S.autoScrollPinned = true;
        scrollToBottom(messagesEl, true);
      }
    }

    function resetViewport() {
      if (_isTouchMobile) {
        inputBar.style.position = '';
        inputBar.style.bottom = '';
        inputBar.style.left = '';
        inputBar.style.width = '';
        inputBar.style.zIndex = '';
        messagesEl.style.paddingBottom = '';
      }
      root.classList.remove('ai-keyboard-open');
      root.style.setProperty('--ai-keyboard-offset', '0px');
      root.style.setProperty('--ai-viewport-height', '100%');
      if (!researchViewport) updateInputMetrics();
      if (isNearBottom(messagesEl, 120)) {
        S.autoScrollPinned = true;
        scrollToBottom(messagesEl, true);
      }
    }

    var disposed = false;
    var onViewportChange = function() { if (!disposed) applyViewport(); };
    var viewportHandler = window.throttleRAF(onViewportChange);
    var onBlur = function() {
      if (S.keyboardResetTimer) {
        try { clearTimeout(S.keyboardResetTimer); } catch (e) {}
      }
      S.keyboardResetTimer = setTimeout(function() {
        S.keyboardResetTimer = null;
        if (document.documentElement.classList.contains('xtj-ios-viewport')) applyViewport();
        else resetViewport();
      }, 100);
    };
    var onFocus = function() {
      applyViewport();
    };

    var vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', viewportHandler);
      vv.addEventListener('scroll', viewportHandler);
    }
    window.addEventListener('resize', viewportHandler);
    window.addEventListener('xtj:visual-viewport-change', viewportHandler);
    input.addEventListener('blur', onBlur);
    input.addEventListener('focus', onFocus);
    var composerObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(researchViewport ? viewportHandler : window.throttleRAF(updateInputMetrics)) : null;
    if (composerObserver) {
      // Padding and borders can move the composer while the content box stays
      // unchanged, especially when keyboard styles or model controls arrive.
      composerObserver.observe(inputBar, { box: 'border-box' });
      composerObserver.observe(root, { box: 'border-box' });
      if(researchViewport)composerObserver.observe(messagesEl);
      var researchHeader = root.querySelector(researchViewport ? '.dt-header' : '.ai-chat-header');
      if (researchHeader) composerObserver.observe(researchHeader, { box: 'border-box' });
    }
    var researchPage=researchViewport?input.closest('.dt-page'):null;
    var researchPromptHandler=window.throttleRAF(function(){if(!disposed)updateResearchPromptPosition(messagesEl);});
    if(researchPage)researchPage.addEventListener('scroll',researchPromptHandler,{passive:true});
    applyViewport();

    return function() {
      disposed = true;
      if(researchPage)researchPage.removeEventListener('scroll',researchPromptHandler);
      if (composerObserver) composerObserver.disconnect();
      if (S.keyboardResetTimer) {
        try { clearTimeout(S.keyboardResetTimer); } catch (e2) {}
        S.keyboardResetTimer = null;
      }
      if (vv) {
        vv.removeEventListener('resize', viewportHandler);
        vv.removeEventListener('scroll', viewportHandler);
      }
      window.removeEventListener('resize', viewportHandler);
      window.removeEventListener('xtj:visual-viewport-change', viewportHandler);
      input.removeEventListener('blur', onBlur);
      input.removeEventListener('focus', onFocus);
      inputBar.style.position = '';
      inputBar.style.bottom = '';
      inputBar.style.left = '';
      inputBar.style.width = '';
      inputBar.style.zIndex = '';
      messagesEl.style.paddingBottom = '';
    };
  }

  // ===================== M: 深入研究模式 · 进度条 / toggle / cancel =====================
  // 切换深入研究模式：改为打开独立二级页面，不再切换普通聊天的 S.deepThink
  function toggleDeepThink() {
    if (!S.deepThinkEnabled) {
      notify('深入研究模式已被管理员关闭');
      return;
    }
    // 普通聊天中深入研究入口统一走二级页面，避免与普通聊天共用气泡面板
    openDeepThinkPage();
  }

  function refreshDeepThinkToggle() {
    var btn = document.getElementById('aiDeepThinkToggle');
    if (btn) {
      if (S.deepThink) btn.classList.add('on');
      else btn.classList.remove('on');
      // ★ P 新增: 后端禁用时显示禁用样式
      if (!S.deepThinkEnabled) {
        btn.classList.add('disabled');
        btn.setAttribute('title', '深入研究模式已被管理员关闭');
      } else {
        btn.classList.remove('disabled');
        btn.removeAttribute('title');
      }
    }
  }

  // 深入研究已改为独立二级页面，普通聊天不再恢复 deepThink 状态
  function restoreDeepThinkState() {
    S.deepThink = false;
  }

  // 鏋勯€犳繁搴︽€濊€冭繘搴﹀崱鐗?(鏋佺畝椋庢牸)
  // ★ U2 重做: 4 角凸起 sparkle (ChatGPT/Claude 风格, 替代菱形)
  var AI_THINK_ICON = '<svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" stroke="none" style="vertical-align:-2px"><ellipse cx="8" cy="11.2" rx="3.4" ry="2.7"/><circle cx="4.6" cy="6.6" r="1.5"/><circle cx="8" cy="5" r="1.5"/><circle cx="11.4" cy="6.6" r="1.5"/></svg>';
  // ★ 流式正文内容长度上限：与 reasoning 200k 上限对齐，防止超长回复/异常流
  // 让字符串无限累积并导致每帧 renderMarkdown 的 O(n²) 渲染越来越卡。
  var AI_CONTENT_MAX_LEN = 500000;
  // 带上限追加：返回截断到 cap 以内的新字符串
  var AI_RESEARCH_STEPS = ['拆解问题', '分析信息', '组织结构', '生成回答'];
  var AI_RESEARCH_THINKING_TEXTS = ['正在拆解问题', '正在分析上下文', '正在组织思路', '正在构建回答结构'];
  var AI_RESEARCH_RESEARCH_TEXTS = ['正在检索相关信息', '正在归纳研究要点', '正在生成研究结论'];

  // ===================== 深入研究：精简卡片 + 底部面板（对齐 Claude） =====================
  var AI_RESEARCH_ICON = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m20 20-4.9-4.9"/><path d="m7.6 11.8 2-2.2 1.7 1.5 2.2-2.6"/></svg>';
  var AI_RESEARCH_CLOCK_ICON = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" stroke-dasharray="2.4 2.4"/><path d="M12 7.5V12l3 1.8"/></svg>';

  function researchDuration(ms) {
    var total = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    if (total < 1) return '';
    if (total < 60) return total + '秒';
    var minutes = Math.floor(total / 60), seconds = total % 60;
    return seconds ? (minutes + '分' + seconds + '秒') : (minutes + '分钟');
  }

  function researchTopic(card) {
    var topic = String(card._researchTitle || card._researchQuery || '').replace(/\s+/g, ' ').trim();
    if (!topic) topic = '深入研究';
    return topic.length > 60 ? topic.slice(0, 59) + '…' : topic;
  }

  // 来源按域名汇总：[{host, count}]，数量多的在前。
  function researchDomainStats(card) {
    if (card._rcStats && card._rcStats.length === (card._rcSources || []).length) return card._rcStats.rows;
    var counts = Object.create(null);
    (card._rcSources || []).forEach(function(src) { if (src.host) counts[src.host] = (counts[src.host] || 0) + 1; });
    var rows = Object.keys(counts).map(function(host) { return { host: host, count: counts[host] }; })
      .sort(function(a, b) { return b.count - a.count || (a.host < b.host ? -1 : 1); });
    card._rcStats = { length: (card._rcSources || []).length, rows: rows };
    return rows;
  }

  // 不请求任何外部 favicon：用域名首字母 + 由域名稳定生成的柔和底色。
  function researchMonogram(host) {
    var hash = 0;
    for (var i = 0; i < host.length; i++) hash = (hash * 31 + host.charCodeAt(i)) >>> 0;
    var node = el('span', { class: 'ai-rc-fav', 'aria-hidden': 'true', text: (host.match(/[a-z0-9一-龥]/i) || ['?'])[0].toUpperCase() });
    node.style.setProperty('--rc-hue', String(hash % 360));
    return node;
  }

  function setResearchCardSources(card, list) {
    if (!card) return;
    var items = [];
    (Array.isArray(list) ? list : []).forEach(function(src) {
      if (!src) return;
      var url = safeSearchUrl(src.url || src.link || '');
      var host = safeSearchHost(url);
      items.push({ title: String(src.title || src.name || host || '来源').slice(0, 160), url: url, host: host });
    });
    card._rcSources = items;
    card._rcStats = null;
    syncResearchRc(card);
    refreshResearchSheet(card);
  }

  // 卡片：主题、来源头像叠放、「N 个来源 · 用时」、进行中三个点。
  function syncResearchRc(card) {
    if (!card || !card.classList || !card.classList.contains('ai-rc')) return;
    var topicEl = card.querySelector('.ai-rc-topic'), metaEl = card.querySelector('.ai-rc-meta-line'), favsEl = card.querySelector('.ai-rc-favs');
    if (!topicEl || !metaEl) return;
    var state = (card._researchState && card._researchState.state) || 'preparing';
    var failed = state === 'timeout' || state === 'interrupted' || state === 'cancelled' || state === 'error';
    var finished = state === 'done';
    var count = (card._rcSources || []).length;
    var topic = researchTopic(card);
    if (topicEl.textContent !== topic) topicEl.textContent = topic;
    var parts = [];
    if (failed) {
      var legacyTitle = card.querySelector('.ai-research-title'), legacyDetail = card.querySelector('.ai-research-status');
      var detailText = state === 'interrupted' && legacyDetail ? String(legacyDetail.textContent || '').trim() : '';
      // 有具体原因（如限流、上一个请求未结束）就直接写出来，不再一律显示「连接中断」。
      parts.push(detailText && detailText !== '本次深度研究未完成。' ? detailText : ((legacyTitle && legacyTitle.textContent) || '研究中断'));
    } else if (!finished) {
      parts.push(state === 'responding' ? '正在撰写报告' : '研究中');
    }
    if (count) parts.push(count + ' 个来源');
    var elapsed = finished ? (card._researchState && card._researchState.durationMs) : (card._researchState && card._researchState.elapsedMs);
    if (!failed && researchDuration(elapsed)) parts.push(researchDuration(elapsed));
    var line = parts.join(' · ');
    if (metaEl.textContent !== line) metaEl.textContent = line;
    card.setAttribute('data-rc-state', failed ? 'failed' : (finished ? 'done' : 'running'));
    if (favsEl) {
      var hosts = researchDomainStats(card).slice(0, 3).map(function(row) { return row.host; });
      var key = hosts.join('|');
      if (favsEl.getAttribute('data-key') !== key) {
        favsEl.setAttribute('data-key', key);
        favsEl.textContent = '';
        hosts.forEach(function(host) { favsEl.appendChild(researchMonogram(host)); });
      }
    }
  }

  // 实时活动：卡片外面直接滚动显示「搜索了什么 / 正在读哪个网页」，最新一条在底部，最多显示 4 条；
  // 研究结束时整块平滑收起。只做 transform / opacity 动画，不触发整页重排。
  var AI_RC_LIVE_MAX = 4;
  var AI_RC_SEARCH_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6"/><path d="m20 20-4.5-4.5"/></svg>';

  function ensureResearchLive(card) {
    if (!card || !card.classList || !card.classList.contains('ai-rc')) return null;
    var live = card.querySelector('.ai-rc-live');
    if (live) return live;
    live = el('div', { class: 'ai-rc-live', 'aria-live': 'off' });
    var list = el('ul', { class: 'ai-rc-live-list' });
    live.appendChild(list);
    var anchor = card.querySelector('.ai-rc-wait');
    if (anchor) card.insertBefore(live, anchor); else card.appendChild(live);
    return live;
  }

  function pushResearchActivity(card, evt) {
    if (!card || !evt) return;
    var live = ensureResearchLive(card);
    if (!live) return;
    var kind = evt.kind === 'read' ? 'read' : 'search';
    var host = String(evt.host || '').slice(0, 80);
    var text = kind === 'search' ? String(evt.text || '').trim() : (String(evt.title || '').trim() || host || String(evt.url || ''));
    if (!text) return;
    var key = kind + '|' + (kind === 'search' ? text : (evt.url || host));
    if (card._rcLiveSeen && card._rcLiveSeen[key]) return;
    (card._rcLiveSeen || (card._rcLiveSeen = Object.create(null)))[key] = true;
    var list = live.firstChild;
    // 上一条完成：停止脉冲、变淡。
    var last = list.lastElementChild;
    if (last) last.classList.remove('is-active');
    var li = el('li', { class: 'ai-rc-live-item is-active is-' + kind });
    var icon = el('span', { class: 'ai-rc-live-icon', 'aria-hidden': 'true' });
    if (kind === 'search') icon.innerHTML = AI_RC_SEARCH_ICON; else icon.appendChild(researchMonogram(host || '?'));
    li.appendChild(icon);
    var body = el('span', { class: 'ai-rc-live-text' });
    body.appendChild(el('span', { class: 'ai-rc-live-verb', text: kind === 'search' ? '搜索' : '读取' }));
    body.appendChild(el('span', { class: 'ai-rc-live-main', text: text.length > 90 ? text.slice(0, 89) + '…' : text }));
    if (kind === 'read' && host && text !== host) body.appendChild(el('span', { class: 'ai-rc-live-host', text: host }));
    li.appendChild(body);
    list.appendChild(li);
    card._rcActivityCount = (card._rcActivityCount || 0) + 1;
    // 超出的旧条目先淡出收起，再移除，避免一次性跳变。
    var visible = list.querySelectorAll('.ai-rc-live-item:not(.is-leaving)');
    if (visible.length > AI_RC_LIVE_MAX) {
      var old = visible[0];
      old.classList.add('is-leaving');
      setTimeout(function() { if (old.parentNode) old.remove(); }, 320);
    }
    live.classList.add('has-items');
    card.setAttribute('data-rc-live', 'on');
  }

  // 研究结束 / 失败：整块平滑收起（grid 行高动画），之后移除。
  function finishResearchLive(card) {
    var live = card && card.querySelector && card.querySelector('.ai-rc-live');
    if (!live || live.classList.contains('is-closing')) return;
    var last = live.querySelector('.is-active'); if (last) last.classList.remove('is-active');
    live.classList.add('is-closing');
    card.removeAttribute('data-rc-live');
    setTimeout(function() { if (live.parentNode) live.remove(); }, 420);
  }

  function buildResearchIntro() {
    var wrap = el('div', { class: 'ai-rc-intro' });
    var launch = el('div', { class: 'ai-rc-launch' });
    launch.innerHTML = AI_RESEARCH_CLOCK_ICON + '<span>正在启动深入研究</span>';
    wrap.appendChild(launch);
    wrap.appendChild(el('div', { class: 'ai-rc-intro-text', text: '我先启动深入研究，把你提到的问题一起查清楚。' }));
    return wrap;
  }

  // 时间线：研究计划已创建 → 已收集 N 个来源 → 正在综合 → 完成；失败时最后一步标红。
  function researchTimeline(card) {
    var st = card._researchState || {}, state = st.state || 'preparing', stage = card._rcStage || '';
    var count = (card._rcSources || []).length;
    var finished = state === 'done', writing = state === 'responding' || stage === 'synthesize';
    var failed = state === 'timeout' || state === 'interrupted' || state === 'cancelled' || state === 'error';
    var items = [];
    var planned = finished || writing || stage === 'rewrite_done' || stage === 'collect' || stage === 'gapfill' || count > 0;
    items.push({ key: 'plan', state: planned ? 'done' : 'active', text: planned ? '研究计划已创建' : '正在拆解研究问题…' });
    if (planned && (count > 0 || stage === 'collect' || stage === 'gapfill' || writing || finished)) {
      var collected = writing || finished;
      items.push({ key: 'collect', state: collected ? 'done' : 'active', text: '已收集 ' + count + ' 个来源' + (collected ? '' : '，仍在继续…'), sources: true, sub: stage === 'gapfill' && !collected ? '发现信息缺口，正在补充查证…' : '' });
    }
    if (writing || finished) items.push({ key: 'write', state: finished ? 'done' : 'active', text: finished ? '报告已生成' : '正在综合生成报告…' });
    if (finished) items.push({ key: 'finish', state: 'done', text: '研究完成' + (researchDuration(st.durationMs) ? ' · 用时 ' + researchDuration(st.durationMs) : '') });
    if (failed) {
      items.forEach(function(item) { if (item.state === 'active') item.state = 'stopped'; });
      var legacyTitle = card.querySelector('.ai-research-title'), legacyStatus = card.querySelector('.ai-research-status');
      items.push({ key: 'fail', state: 'error', text: (legacyTitle && legacyTitle.textContent) || '研究中断', sub: (legacyStatus && legacyStatus.textContent) || '' });
    }
    return items;
  }

  function refreshResearchSheet(card) {
    var sheet = S._rcSheet;
    if (!sheet || sheet.card !== card || sheet.frame) return;
    sheet.frame = requestAnimationFrame(function() { sheet.frame = 0; if (S._rcSheet === sheet) renderResearchSheet(sheet); });
  }

  function renderResearchSheet(sheet) {
    var card = sheet.card;
    if (!card.isConnected) { closeResearchSheet(false); return; }
    sheet.title.textContent = researchTopic(card);
    // 时间线按 key 对齐更新：节点保持不变，圆点和条形图的过渡才连贯。
    var items = researchTimeline(card), seen = {};
    items.forEach(function(item, index) {
      seen[item.key] = true;
      var li = sheet.steps[item.key];
      if (!li) {
        li = el('li', { class: 'ai-rs-step', 'data-key': item.key });
        li.appendChild(el('span', { class: 'ai-rs-dot', 'aria-hidden': 'true' }));
        var body = el('div', { class: 'ai-rs-step-body' });
        body.appendChild(el('div', { class: 'ai-rs-step-text' }));
        body.appendChild(el('div', { class: 'ai-rs-step-sub' }));
        li.appendChild(body);
        sheet.steps[item.key] = li;
      }
      if (sheet.timeline.children[index] !== li) sheet.timeline.insertBefore(li, sheet.timeline.children[index] || null);
      li.className = 'ai-rs-step is-' + item.state;
      var textEl = li.querySelector('.ai-rs-step-text'), subEl = li.querySelector('.ai-rs-step-sub');
      if (textEl.textContent !== item.text) textEl.textContent = item.text;
      subEl.textContent = item.sub || ''; subEl.hidden = !item.sub;
      if (item.sources) { if (sheet.sourcesBox.parentNode !== li.lastChild) li.lastChild.appendChild(sheet.sourcesBox); }
    });
    Object.keys(sheet.steps).forEach(function(key) { if (!seen[key]) { sheet.steps[key].remove(); delete sheet.steps[key]; } });
    var haveCollect = !!seen.collect;
    sheet.sourcesBox.hidden = !haveCollect || !(card._rcSources || []).length;
    if (!haveCollect && sheet.sourcesBox.parentNode) sheet.sourcesBox.remove();
    // 主要来源：按域名汇总的前 4 个，条形图宽度按数量占比。
    var rows = researchDomainStats(card).slice(0, 4), max = rows.length ? rows[0].count : 1, keep = {};
    rows.forEach(function(row, index) {
      keep[row.host] = true;
      var li = sheet.domainRows[row.host];
      if (!li) {
        li = el('li', { class: 'ai-rs-domain' });
        li.appendChild(researchMonogram(row.host));
        li.appendChild(el('span', { class: 'ai-rs-domain-name', text: row.host }));
        li.appendChild(el('span', { class: 'ai-rs-domain-count' }));
        var track = el('span', { class: 'ai-rs-domain-track', 'aria-hidden': 'true' });
        track.appendChild(el('i', { class: 'ai-rs-domain-bar' }));
        li.appendChild(track);
        sheet.domainRows[row.host] = li;
      }
      if (sheet.domainList.children[index] !== li) sheet.domainList.insertBefore(li, sheet.domainList.children[index] || null);
      li.querySelector('.ai-rs-domain-count').textContent = String(row.count);
      li.querySelector('.ai-rs-domain-bar').style.width = Math.max(6, Math.round(row.count / max * 100)) + '%';
    });
    Object.keys(sheet.domainRows).forEach(function(host) { if (!keep[host]) { sheet.domainRows[host].remove(); delete sheet.domainRows[host]; } });
    var total = (card._rcSources || []).length;
    sheet.brief.hidden = true;
    sheet.count.textContent = total ? total + ' 个来源' : '';
    sheet.count.hidden = !total;
    // 全部来源列表：数量变化时才重建。
    sheet.allBox.hidden = !total;
    if (sheet.allCount !== total) {
      sheet.allCount = total;
      sheet.allSummary.textContent = '查看全部 ' + total + ' 个来源';
      sheet.allList.textContent = '';
      (card._rcSources || []).slice(0, 100).forEach(function(src) {
        var li = el('li', { class: 'ai-rs-all-item' });
        if (src.url) li.appendChild(el('a', { href: src.url, target: '_blank', rel: 'noopener noreferrer', text: src.title }));
        else li.appendChild(el('span', { text: src.title }));
        if (src.host) li.appendChild(el('small', { text: src.host }));
        sheet.allList.appendChild(li);
      });
    }
    var refs = ensureResearchCardRefs(card);
    var stopVisible = refs && refs.stop && refs.stop.style.display !== 'none';
    sheet.actions.hidden = !stopVisible;
  }

  function closeResearchSheet(restoreFocus) {
    var sheet = S._rcSheet;
    if (!sheet) return;
    S._rcSheet = null;
    if (sheet.frame) cancelAnimationFrame(sheet.frame);
    document.removeEventListener('keydown', sheet.onKey, true);
    // 把借用的「研究过程」和「停止」按钮还给卡片。
    var card = sheet.card, refs = card && ensureResearchCardRefs(card);
    try {
      if (refs && refs.details && sheet.process.contains(refs.details)) {
        var body = card.querySelector('.ai-think-body');
        if (body) body.insertBefore(refs.details, body.firstChild);
      }
      if (refs && refs.stop && sheet.actions.contains(refs.stop)) {
        var visual = card.querySelector('.ai-research-visual');
        if (visual) visual.appendChild(refs.stop);
      }
    } catch (eReturn) {}
    document.body.classList.remove('xtj-rs-open');
    var overlay = sheet.overlay;
    overlay.classList.remove('is-open');
    var reduced = prefersReducedMotion();
    setTimeout(function() { overlay.remove(); }, reduced ? 0 : 280);
    if (restoreFocus !== false && sheet.opener && sheet.opener.isConnected && sheet.opener.focus) { try { sheet.opener.focus({ preventScroll: true }); } catch (eFocus) {} }
  }

  function openResearchSheet(card, opener) {
    if (!isResearchCard(card)) return;
    if (S._rcSheet) { if (S._rcSheet.card === card) return; closeResearchSheet(false); }
    var overlay = el('div', { class: 'ai-rs-overlay' });
    overlay.innerHTML =
      '<div class="ai-rs-sheet" role="dialog" aria-modal="true" aria-labelledby="aiRsTitle">' +
        '<div class="ai-rs-handle" aria-hidden="true"></div>' +
        '<div class="ai-rs-head"><button type="button" class="ai-rs-close" aria-label="关闭"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button><h3 class="ai-rs-title" id="aiRsTitle"></h3></div>' +
        '<div class="ai-rs-scroll"><ol class="ai-rs-timeline"></ol><p class="ai-rs-brief"></p><div class="ai-rs-count" aria-live="polite"></div>' +
        '<details class="ai-rs-all"><summary></summary><ol class="ai-rs-all-list"></ol></details>' +
        '<div class="ai-rs-process"></div><div class="ai-rs-actions"></div></div>' +
      '</div>';
    var root = overlay.firstChild;
    var sourcesBox = el('section', { class: 'ai-rs-sources' });
    sourcesBox.appendChild(el('h4', { text: '主要来源' }));
    var domainList = el('ul', { class: 'ai-rs-domains' });
    sourcesBox.appendChild(domainList);
    var sheet = {
      card: card, overlay: overlay, root: root, opener: opener || document.activeElement, frame: 0,
      title: root.querySelector('.ai-rs-title'), timeline: root.querySelector('.ai-rs-timeline'), brief: root.querySelector('.ai-rs-brief'),
      count: root.querySelector('.ai-rs-count'), allBox: root.querySelector('.ai-rs-all'), allSummary: root.querySelector('.ai-rs-all summary'), allList: root.querySelector('.ai-rs-all-list'),
      process: root.querySelector('.ai-rs-process'), actions: root.querySelector('.ai-rs-actions'),
      steps: {}, domainRows: {}, domainList: domainList, sourcesBox: sourcesBox, allCount: -1
    };
    var refs = ensureResearchCardRefs(card);
    if (refs && refs.details) { refs.details.open = false; sheet.process.appendChild(refs.details); }
    if (refs && refs.stop) sheet.actions.appendChild(refs.stop);
    S._rcSheet = sheet;
    var closeBtn = root.querySelector('.ai-rs-close');
    closeBtn.addEventListener('click', function() { closeResearchSheet(true); });
    overlay.addEventListener('mousedown', function(event) { if (event.target === overlay) closeResearchSheet(true); });
    sheet.onKey = function(event) {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeResearchSheet(true); return; }
      if (event.key !== 'Tab') return;
      var focusable = Array.prototype.filter.call(root.querySelectorAll('button, a[href], summary, input'), function(node) { return !node.disabled && !node.hidden && node.offsetParent !== null; });
      if (!focusable.length) return;
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', sheet.onKey, true);
    // 手机上可以按住顶部把手/标题向下拖动关闭。
    var dragStart = null;
    function onDown(event) {
      if (!(window.matchMedia && window.matchMedia('(max-width: 820px)').matches) || event.target.closest('.ai-rs-close')) return;
      dragStart = { y: event.clientY, t: Date.now(), dy: 0 };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch (eCapture) {}
      root.style.transition = 'none';
    }
    function onMove(event) {
      if (!dragStart) return;
      dragStart.dy = Math.max(0, event.clientY - dragStart.y);
      root.style.transform = 'translateY(' + dragStart.dy + 'px)';
    }
    function onUp() {
      if (!dragStart) return;
      var drag = dragStart; dragStart = null;
      root.style.transition = '';
      var velocity = drag.dy / Math.max(1, Date.now() - drag.t);
      if (drag.dy > 96 || velocity > 0.6) { root.style.transform = ''; closeResearchSheet(true); }
      else root.style.transform = '';
    }
    ['.ai-rs-handle', '.ai-rs-head'].forEach(function(selector) {
      var zone = root.querySelector(selector);
      zone.addEventListener('pointerdown', onDown); zone.addEventListener('pointermove', onMove);
      zone.addEventListener('pointerup', onUp); zone.addEventListener('pointercancel', onUp);
    });
    document.body.appendChild(overlay);
    document.body.classList.add('xtj-rs-open');
    renderResearchSheet(sheet);
    requestAnimationFrame(function() { requestAnimationFrame(function() { overlay.classList.add('is-open'); }); });
    setTimeout(function() { try { closeBtn.focus({ preventScroll: true }); } catch (eF) {} }, 30);
  }

  function isResearchCard(card) {
    return !!(card && card._researchState && card.classList && card.classList.contains('ai-research-card'));
  }

  function ensureResearchCardRefs(card) {
    if (!card) return null;
    if (!card._researchRefs) {
      card._researchRefs = {
        header: card.querySelector('.ai-research-header'),
        title: card.querySelector('.ai-research-title'),
        meta: card.querySelector('.ai-research-meta'),
        status: card.querySelector('.ai-research-status'),
        steps: Array.prototype.slice.call(card.querySelectorAll('.ai-research-steps span')),
        stop: card.querySelector('.ai-research-stop'),
        details: card.querySelector('.ai-think-thinking'),
        summaryText: card.querySelector('.ai-thinking-summary-text'),
        thinkingBody: card.querySelector('.ai-think-thinking-body'),
        answer: card.querySelector('.ai-think-answer'),
        footer: card.querySelector('.ai-msg-footer'),
        retry: card.querySelector('.ai-research-retry'),
        failureSlot: card.querySelector('.ai-research-failure-slot'),
        canvas: card.querySelector('.ai-research-particles'),
        searchBox: null
      };
    }
    return card._researchRefs;
  }

  function setResearchDisclosure(card, expanded) {
    if (!isResearchCard(card)) return;
    var refs = ensureResearchCardRefs(card);
    var state = card._researchState || {};
    var canToggle = !!state.canToggle;
    if (state.userPinnedOpen && canToggle) expanded = true;
    if (!canToggle) expanded = false;
    armResearchMotionWindow(card);
    card.classList.toggle('expanded', !!expanded && canToggle);
    card.classList.toggle('collapsed', !expanded || !canToggle);
    if (refs && refs.details) refs.details.open = !!expanded && canToggle;
    syncResearchCardAnimatorState(card);
  }

  function updateStreamThought(chunk, text) {
    if (!chunk) return;
    var next = String(text || ''), node = chunk.childNodes.length === 1 && chunk.firstChild.nodeType === 3 ? chunk.firstChild : null;
    var previous = node ? node.data : '', priorText = chunk.textContent || '';
    if (!node || next.indexOf(previous) !== 0) {
      chunk.textContent = next;
      if (priorText) return;
      node = chunk.firstChild;
      previous = '';
    } else if (next.length > previous.length) node.appendData(next.slice(previous.length));
    if (!node || next.length <= previous.length) return;
    var ink = chunk.__xtjThoughtInk;
    if (!ink && window.XtjAiCore && window.XtjAiCore.InkReveal) ink = chunk.__xtjThoughtInk = window.XtjAiCore.InkReveal.create(chunk, { inkReveal: true });
    if (ink) { ink.begin(); ink.record(node, previous.length, node.length); ink.commit(); }
  }

  // Live thinking_chunk events are deltas. Append them directly instead of
  // reading chunk.textContent and rebuilding/cleaning the entire thought log
  // for every packet. Bounded text nodes also keep each DOM append small.
  function appendStreamThoughtDelta(chunk, text, receivedAt) {
    if (!chunk || !text) return;
    var remaining = String(text), node = chunk.__xtjThoughtTextNode;
    if (!node || node.parentNode !== chunk || node.nodeType !== 3 || node.length >= 768) node = null;
    if (typeof chunk.__xtjThoughtOutputChars !== 'number') chunk.__xtjThoughtOutputChars = chunk.textContent.length;
    if (!chunk.__xtjThoughtMetrics) chunk.__xtjThoughtMetrics = createAiStreamMetricsReporter('thinking');
    var measure = !!chunk.__xtjThoughtMetrics;
    var renderStartedAt = measure ? (window.performance && performance.now ? performance.now() : Date.now()) : 0;
    var ink = chunk.__xtjThoughtInk;
    if (!ink && window.XtjAiCore && window.XtjAiCore.InkReveal) ink = chunk.__xtjThoughtInk = window.XtjAiCore.InkReveal.create(chunk, { inkReveal: true });
    if (ink) ink.begin();
    while (remaining) {
      if (!node) {
        node = document.createTextNode('');
        chunk.appendChild(node);
        chunk.__xtjThoughtTextNode = node;
      }
      var count = Math.min(remaining.length, 768 - node.length);
      if (count < remaining.length && count > 0 && /[\uD800-\uDBFF]/.test(remaining.charAt(count - 1)) && /[\uDC00-\uDFFF]/.test(remaining.charAt(count))) count--;
      if (!count && node.length) { node = null; continue; }
      if (!count) count = Math.min(remaining.length, 2);
      var part = remaining.slice(0, count), start = node.length;
      node.appendData(part);
      if (ink) ink.record(node, start, node.length);
      remaining = remaining.slice(count);
      if (node.length >= 768) node = null;
    }
    chunk.__xtjThoughtOutputChars += String(text).length;
    if (ink) ink.commit();
    if (measure) {
      var renderedAt = window.performance && performance.now ? performance.now() : Date.now();
      try { chunk.__xtjThoughtMetrics({ receivedAt: Number(receivedAt) || renderStartedAt, lastReceivedAt: Number(receivedAt) || renderStartedAt,
        renderedAt: renderedAt, renderMs: renderedAt - renderStartedAt, packetChars: String(text).length, outputChars: chunk.__xtjThoughtOutputChars }); } catch (_) {}
    }
  }

  // Scroll only once per display frame, even when a thinking stream emits many
  // events in one task. This avoids repeated synchronous scrollHeight reads.
  function scheduleThoughtScrollBottom(container) {
    if (!container || container.__xtjThoughtScrollFrame) return;
    var request = window.requestAnimationFrame ? window.requestAnimationFrame.bind(window) : function(fn) { return setTimeout(fn, 16); };
    container.__xtjThoughtScrollFrame = request(function() {
      container.__xtjThoughtScrollFrame = 0;
      if (!container.isConnected) return;
      try { container.scrollTop = container.scrollHeight; } catch (_) {}
    });
  }

  /**
   * 把深入研究阶段写入「查看思考过程」日志，并更新步数。
   * 之前只改了状态条文案，details 一直是 0 步，用户展开什么都没有。
   */
  function appendResearchThinkingEntry(card, roleLabel, text, options) {
    if (!isResearchCard(card)) return 0;
    options = options || {};
    var refs = ensureResearchCardRefs(card);
    var body = (refs && refs.thinkingBody) || card.querySelector('.ai-think-thinking-body');
    var summary = (refs && refs.summaryText) || card.querySelector('.ai-thinking-summary-text');
    var details = (refs && refs.details) || card.querySelector('.ai-think-thinking');
    if (!body) return 0;
    var msg = options.stream ? String(text || '') : String(text || '').trim();
    if (!msg) return body.children.length;
    var role = String(roleLabel || '研究进程').trim() || '研究进程';

    // 同角色连续阶段：合并到最后一条，避免刷屏
    var last = body.lastElementChild;
    if (last && last._role === role && !options.forceNew) {
      var chunk = last.querySelector('.ai-thought-chunk');
      if (chunk) {
        if (options.streamDelta) appendStreamThoughtDelta(chunk, msg, options.receivedAt);
        else {
          var prev = String(chunk.textContent || '');
          var next = options.stream ? prev + msg : (prev && prev !== msg ? prev + '\n' + msg : msg);
          if (options.stream) updateStreamThought(chunk, next);
          else chunk.textContent = next;
        }
      }
    } else {
      var entry = document.createElement('div');
      entry.className = 'ai-thought-entry';
      entry._role = role;
      entry.innerHTML = '<div class="ai-thought-role"></div><div class="ai-thought-chunk"></div>';
      entry.querySelector('.ai-thought-role').textContent = role;
      body.appendChild(entry);
      if (options.streamDelta) appendStreamThoughtDelta(entry.querySelector('.ai-thought-chunk'), msg, options.receivedAt);
      else if (options.stream) updateStreamThought(entry.querySelector('.ai-thought-chunk'), msg);
      else entry.querySelector('.ai-thought-chunk').textContent = msg;
    }

    var n = body.children.length;
    if (summary) summary.textContent = '查看思考过程 (' + n + ' 步)';
    if (card._researchState) {
      card._researchState.canToggle = true;
      card._researchState.stepCount = n;
      // 研究进行中默认展开思考过程，方便实时看
      if (options.autoOpen !== false && !card._researchState.userPinnedClosed) {
        card._researchState.persistExpanded = true;
        if (details) details.open = true;
        card.classList.add('expanded');
        card.classList.remove('collapsed');
      }
    }
    return n;
  }

  function resetResearchCardDisclosure(root) {
    if (!root || !root.querySelectorAll) return;
    var cards = root.querySelectorAll('.ai-research-card');
    for (var i = 0; i < cards.length; i++) {
      var card = cards[i];
      if (!isResearchCard(card)) continue;
      if (card._researchState) {
        card._researchState.persistExpanded = false;
        card._researchState.userPinnedOpen = false;
      }
      setResearchDisclosure(card, false);
    }
  }

  function preserveResearchAnswer(card, content) {
    if (!isResearchCard(card) || !content) return;
    var answer = card.querySelector('.ai-think-answer');
    if (!answer || String(answer.textContent || '').trim()) return;
    try { answer.innerHTML = renderMarkdown(String(content)); } catch (e) {}
  }

  function syncResearchFailureNote(card, statusText) {
    if (!isResearchCard(card)) return;
    var refs = ensureResearchCardRefs(card);
    if (!refs || !refs.failureSlot) return;
    var note = refs.failureSlot.querySelector('.ai-research-failure-note');
    var state = card._researchState || {};
    var show = !!statusText && (state.state === 'timeout' || state.state === 'interrupted' || state.state === 'cancelled');
    if (!show) {
      if (note && note.parentNode) note.parentNode.removeChild(note);
      return;
    }
    if (!note) {
      note = el('div', { class: 'ai-error-note ai-research-failure-note' });
      refs.failureSlot.appendChild(note);
    }
    note.textContent = statusText;
  }

  function markResearchCardOutcome(card, nextState, statusText) {
    if (!isResearchCard(card)) return;
    setResearchCardState(card, nextState, { statusText: statusText });
    syncResearchFailureNote(card, statusText || '\u672c\u6b21\u6df1\u5ea6\u7814\u7a76\u672a\u5b8c\u6210\u3002');
  }

  function updateResearchProgress(card, ratio) {
    if (!isResearchCard(card)) return;
    var researchState=card._researchState&&card._researchState.state;var live=card._usesRealProgress&&!['done','timeout','interrupted','cancelled','error'].includes(researchState);card.classList.toggle('ai-research-indeterminate',!!live);if(live)return;
    var safeRatio = Math.max(0, Math.min(1, Number(ratio) || 0));
    card.style.setProperty('--ai-research-progress', (safeRatio * 100).toFixed(2) + '%');
    if (card._researchState) card._researchState.progress = safeRatio;
  }

  function setResearchSteps(card, activeIndex, doneCount) {
    var refs = ensureResearchCardRefs(card);
    if (!refs || !refs.steps) return;
    refs.steps.forEach(function(step, idx) {
      step.classList.remove('done', 'active');
      if (idx < doneCount) step.classList.add('done');
      else if (idx === activeIndex) step.classList.add('active');
    });
  }

  function stopResearchCardAnimation(card) {
    if (!isResearchCard(card)) return;
    var state = card._researchState;
    if (!state) return;
    if (state.elapsedTimer) {
      try { clearInterval(state.elapsedTimer); } catch (e) {}
      state.elapsedTimer = null;
    }
    if (state.animator) {
      try { state.animator.stop(); } catch (e2) {}
      state.animator = null;
    }
  }

  function getResearchAnimationProfile() {
    var root = document.documentElement;
    var profile = window.__xtjPerfProfile || root.getAttribute('data-xtj-perf-profile') || root.dataset.xtjPerfProfile || '';
    if (!profile && root.classList.contains('perf-lite')) profile = 'lite';
    if (!profile && root.classList.contains('perf-balanced')) profile = 'balanced';
    if (!profile) profile = 'full';
    // P1-5: 降低渲染成本 — 节点数/FPS/DPR 全部降档
    if (profile === 'lite') return { mode: 'lite', canvas: false, minNodes: 0, maxNodes: 0, fps: 0, dpr: 1 };
    if (profile === 'balanced') return { mode: 'balanced', canvas: true, minNodes: 18, maxNodes: 24, fps: 24, dpr: 1 };
    return { mode: 'full', canvas: true, minNodes: 28, maxNodes: 32, fps: 30, dpr: 1.25 };
  }

  function armResearchMotionWindow(card) {
    var refs = ensureResearchCardRefs(card);
    if (!refs || !refs.details) return;
    refs.details.classList.add('ai-motion-window');
    clearTimeout(refs.details._motionWindowTimer);
    refs.details._motionWindowTimer = setTimeout(function() {
      refs.details.classList.remove('ai-motion-window');
    }, 380);
  }

  function shouldResearchCardAnimate(card) {
    if (!isResearchCard(card) || !card.isConnected || document.hidden) return false;
    var state = card._researchState || {};
    if (state.state !== 'preparing' && state.state !== 'thinking' && state.state !== 'researching') return false;
    return !(state.canToggle && card.classList.contains('collapsed'));
  }

  function syncResearchCardAnimatorState(card) {
    if (!isResearchCard(card) || !card._researchState || !card._researchState.animator) return;
    if (typeof card._researchState.animator.sync === 'function') card._researchState.animator.sync();
  }

  function syncResearchElapsed(card, ms) {
    if (!isResearchCard(card)) return;
    var refs = ensureResearchCardRefs(card);
    var state = card._researchState;
    if (!refs || !refs.meta || !state) return;
    state.elapsedMs = Math.max(0, ms || 0);
    if (state.state === 'responding' || state.state === 'done' || state.state === 'timeout' || state.state === 'interrupted' || state.state === 'cancelled') {
      refs.meta.textContent = '';
      return;
    }
    refs.meta.textContent = thinkingElapsedLabel(state.elapsedMs);
    syncResearchRc(card);
  }

  function setResearchCardState(card, nextState, opts) {
    if (!isResearchCard(card)) return;
    opts = opts || {};
    var refs = ensureResearchCardRefs(card);
    var state = card._researchState;
    if (!refs || !state) return;
    if (nextState === 'error') nextState = 'interrupted';
    // 终态不可被任何后续状态覆写：尤其防止泄漏的看门狗定时器把 cancelled 卡
    // 覆写成 timeout（"取消研究 45 秒后变连接超时"）。原仅拦截 ->done，范围过窄。
    if (state.state === 'timeout' || state.state === 'interrupted' || state.state === 'cancelled') return;
    if (typeof opts.elapsedMs === 'number') state.elapsedMs = opts.elapsedMs;
    if (typeof opts.durationMs === 'number' && opts.durationMs >= 0) state.durationMs = opts.durationMs;
    if (typeof opts.agentCount === 'number') state.agentCount = opts.agentCount;
    if (typeof opts.allowToggle === 'boolean') state.canToggle = opts.allowToggle;
    if (typeof opts.stepCount === 'number') state.stepCount = opts.stepCount;
    if (typeof opts.searchCount === 'number') state.searchCount = opts.searchCount;
    if (typeof opts.persistExpanded === 'boolean') state.persistExpanded = opts.persistExpanded;
    if (typeof opts.progress === 'number') state.progress = opts.progress;
    state.state = nextState || state.state || 'preparing';

    if (state.stepCount > 0) state.canToggle = true;

    card.setAttribute('data-research-state', state.state);
    card.classList.remove('ai-research-preparing', 'ai-research-thinking', 'ai-research-researching', 'ai-research-responding', 'ai-research-done', 'ai-research-timeout', 'ai-research-interrupted', 'ai-research-cancelled', 'ai-research-error');
    card.classList.add('ai-research-' + state.state);
    if (state.state === 'interrupted') card.classList.add('ai-research-error');
    syncResearchFailureNote(card, null);

    if (state.state === 'responding' || state.state === 'done' || state.state === 'timeout' || state.state === 'interrupted' || state.state === 'cancelled') {
      card.classList.remove('generating');
      finishResearchLive(card);
      state.canToggle = true;
      var shouldExpandTerminal = state.persistExpanded ? true : !!opts.expanded;
      if (!shouldExpandTerminal && (state.state === 'timeout' || state.state === 'interrupted' || state.state === 'cancelled')) {
        shouldExpandTerminal = true;
      }
      setResearchDisclosure(card, shouldExpandTerminal);
      stopResearchCardAnimation(card);
    } else {
      card.classList.add('generating');
      setResearchDisclosure(card, state.persistExpanded ? true : false);
    }

    if (state.state === 'preparing') {
      refs.title.textContent = '深入研究中';
      refs.status.textContent = '正在进入深入研究...';
      syncResearchElapsed(card, state.elapsedMs || 0);
      setResearchSteps(card, 0, 0);
      updateResearchProgress(card, typeof state.progress === 'number' ? state.progress : 0.08);
    } else if (state.state === 'thinking') {
      refs.title.textContent = '深入研究中';
      refs.status.textContent = opts.statusText || AI_RESEARCH_THINKING_TEXTS[state.thinkingTick % AI_RESEARCH_THINKING_TEXTS.length];
      state.thinkingTick += 1;
      syncResearchElapsed(card, state.elapsedMs || 0);
      if (state.thinkingTick <= 1) setResearchSteps(card, 0, 0);
      else if (state.thinkingTick === 2) setResearchSteps(card, 1, 1);
      else setResearchSteps(card, 2, 2);
      updateResearchProgress(card, typeof state.progress === 'number' ? state.progress : Math.min(0.62, 0.18 + state.stepCount * 0.06));
    } else if (state.state === 'researching') {
      refs.title.textContent = '深入研究中';
      refs.status.textContent = opts.statusText || AI_RESEARCH_RESEARCH_TEXTS[state.researchTick % AI_RESEARCH_RESEARCH_TEXTS.length];
      state.researchTick += 1;
      syncResearchElapsed(card, state.elapsedMs || 0);
      if (state.researchTick <= 1) setResearchSteps(card, 1, 1);
      else setResearchSteps(card, 2, 2);
      updateResearchProgress(card, typeof state.progress === 'number' ? state.progress : Math.min(0.9, 0.68 + Math.max(state.searchCount || 0, state.researchTick) * 0.04));
    } else if (state.state === 'responding') {
      refs.title.textContent = card._usesRealProgress ? '正在生成报告 · 已用时 '+formatThinkDuration(state.durationMs||state.elapsedMs||0) : (thinkingElapsedLabel(state.durationMs || state.elapsedMs || 0, '思考过程') + ' · 深入研究完成');
      refs.status.textContent = '正在生成回答...';
      refs.meta.textContent = '';
      setResearchSteps(card, 3, 3);
      updateResearchProgress(card, 0.96);
    } else if (state.state === 'done') {
      refs.title.textContent = thinkingElapsedLabel(state.durationMs || state.elapsedMs || 0, '思考过程') + ' · 深入研究完成';
      refs.status.textContent = '研究摘要已生成，可展开查看思考过程。';
      refs.meta.textContent = '';
      setResearchSteps(card, -1, 4);
      updateResearchProgress(card, 1);
    } else if (state.state === 'timeout') {
      refs.title.textContent = '\u8fde\u63a5\u8d85\u65f6';
      refs.status.textContent = opts.statusText || '\u8d85\u8fc7 45 \u79d2\u672a\u6536\u5230\u65b0\u6570\u636e\uff0c\u672c\u6b21\u7814\u7a76\u5df2\u505c\u6b62\u3002';
      refs.meta.textContent = '';
      updateResearchProgress(card, Math.max(0.12, state.progress || 0));
      syncResearchFailureNote(card, refs.status.textContent);
    } else if (state.state === 'interrupted') {
      refs.title.textContent = '\u8fde\u63a5\u4e2d\u65ad';
      refs.status.textContent = opts.statusText || '\u672c\u6b21\u6df1\u5ea6\u7814\u7a76\u672a\u5b8c\u6210\u3002';
      refs.meta.textContent = '';
      updateResearchProgress(card, Math.max(0.12, state.progress || 0));
      syncResearchFailureNote(card, refs.status.textContent);
    } else if (state.state === 'cancelled') {
      refs.title.textContent = '已取消';
      refs.status.textContent = '已取消本次深入研究。';
      refs.meta.textContent = '';
      updateResearchProgress(card, Math.max(0.18, state.progress || 0));
      syncResearchFailureNote(card, refs.status.textContent);
    } else if (state.state === 'error') {
      refs.title.textContent = '研究失败，请重试';
      refs.status.textContent = opts.statusText || '本次深入研究未能完成。';
      refs.meta.textContent = '';
      updateResearchProgress(card, Math.max(0.12, state.progress || 0));
    }

    syncResearchCardAnimatorState(card);
    if (refs.stop) refs.stop.style.display = (state.state === 'preparing' || state.state === 'thinking' || state.state === 'researching') ? '' : 'none';
    if (refs.retry) refs.retry.style.display = (state.state === 'timeout' || state.state === 'interrupted' || state.state === 'cancelled') ? '' : 'none';
    syncResearchRc(card);
  }

  function createResearchCardAnimator(card) {
    if (!isResearchCard(card) || prefersReducedMotion()) return null;
    var refs = ensureResearchCardRefs(card);
    var canvas = refs && refs.canvas;
    if (!canvas || !canvas.getContext) return null;
    var ctx = canvas.getContext('2d');
    if (!ctx) return null;
    var profile = getResearchAnimationProfile();
    var state = { running: true, paused: false, rafId: 0, nodes: [], width: 0, height: 0, dpr: 1, profile: profile, lastFrameTs: 0, isOffscreen: false, observer: null, resizeObserver: null, glowSprite: null };
    card.classList.toggle('ai-research-static', !profile.canvas);

    // P1-5: 预渲染发光粒子贴图，替代每帧每节点 shadowBlur（成本极高）
    //   离屏 canvas 绘制一次径向渐变圆点，draw 时只需 drawImage
    function buildGlowSprite() {
      try {
        var size = 24;
        var off = document.createElement('canvas');
        off.width = size; off.height = size;
        var octx = off.getContext('2d');
        if (!octx) return null;
        var cx = size / 2, cy = size / 2;
        var grad = octx.createRadialGradient(cx, cy, 0, cx, cy, cx);
        grad.addColorStop(0, 'rgba(150, 245, 232, 0.95)');
        grad.addColorStop(0.35, 'rgba(132, 234, 236, 0.55)');
        grad.addColorStop(1, 'rgba(132, 234, 236, 0)');
        octx.fillStyle = grad;
        octx.fillRect(0, 0, size, size);
        return off;
      } catch (e) { return null; }
    }
    state.glowSprite = buildGlowSprite();

    function scheduleFrame() {
      if (!state.running || state.paused || !state.profile.canvas) return;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      state.rafId = requestAnimationFrame(draw);
    }

    function resize() {
      if (!canvas.isConnected) return;
      var rect = canvas.getBoundingClientRect();
      state.width = Math.max(10, Math.floor(rect.width));
      state.height = Math.max(10, Math.floor(rect.height));
      state.dpr = Math.min(window.devicePixelRatio || 1, state.profile.dpr);
      canvas.width = state.width * state.dpr;
      canvas.height = state.height * state.dpr;
      ctx.setTransform(state.dpr, 0, 0, state.dpr, 0, 0);
      if (!state.profile.canvas) {
        ctx.clearRect(0, 0, state.width, state.height);
        return;
      }
      var targetCount = Math.max(state.profile.minNodes, Math.min(state.profile.maxNodes, state.profile.minNodes + Math.floor((state.width * state.height) / 24000)));
      state.nodes = Array.from({ length: targetCount }, function() {
        return {
          x: Math.random() * state.width,
          y: Math.random() * state.height,
          vx: (Math.random() - 0.5) * 0.24,
          vy: (Math.random() - 0.5) * 0.24,
          p: Math.random() * Math.PI * 2
        };
      });
    }

    // P1-5: 空间网格 — 每个节点只连接最近的 2-3 个邻居，替代 O(n²) 全两两连线
    function buildSpatialGrid() {
      var cellSize = Math.max(40, Math.min(state.width, state.height) / 4);
      var cols = Math.max(1, Math.ceil(state.width / cellSize));
      var rows = Math.max(1, Math.ceil(state.height / cellSize));
      var grid = [];
      for (var i = 0; i < cols * rows; i++) grid.push([]);
      for (var n = 0; n < state.nodes.length; n++) {
        var node = state.nodes[n];
        var cx = Math.max(0, Math.min(cols - 1, Math.floor(node.x / cellSize)));
        var cy = Math.max(0, Math.min(rows - 1, Math.floor(node.y / cellSize)));
        grid[cy * cols + cx].push(n);
      }
      return { grid: grid, cols: cols, rows: rows, cellSize: cellSize };
    }

    function draw(ts) {
      if (!state.running || state.paused) return;
      // ★ 泄漏修复：卡片被移除（切换会话/新建对话/清空容器/重新加载历史）后，
      //   IntersectionObserver 不会为游离节点回调，rAF 循环会永久空转（每帧绘制+ResizeObserver）。
      //   每帧最便宜的自检：脱离文档即自停并释放监听。
      if (!card.isConnected) { stop(); return; }
      if (state.profile.fps && state.lastFrameTs && ts - state.lastFrameTs < (1000 / state.profile.fps)) {
        state.rafId = requestAnimationFrame(draw);
        return;
      }
      state.lastFrameTs = ts;
      ctx.clearRect(0, 0, state.width, state.height);
      var mx = state.width / 2 + Math.cos(ts * 0.00055) * state.width * 0.12;
      var my = state.height / 2 + Math.sin(ts * 0.00085) * state.height * 0.12;
      // 更新节点位置
      for (var i = 0; i < state.nodes.length; i++) {
        var node = state.nodes[i];
        node.x += node.vx;
        node.y += node.vy;
        node.p += 0.018;
        if (node.x < 0 || node.x > state.width) node.vx *= -1;
        if (node.y < 0 || node.y > state.height) node.vy *= -1;
      }
      // P1-5: 空间网格邻居连线（每节点最多连 3 个最近邻居），替代 O(n²)
      var sp = buildSpatialGrid();
      var lineLimit = Math.min(122, Math.max(80, state.width * 0.2));
      var drawn = {}; // 去重 "a-b" 边
      ctx.lineWidth = 0.8;
      for (var a = 0; a < state.nodes.length; a++) {
        var n1 = state.nodes[a];
        var cx = Math.max(0, Math.min(sp.cols - 1, Math.floor(n1.x / sp.cellSize)));
        var cy = Math.max(0, Math.min(sp.rows - 1, Math.floor(n1.y / sp.cellSize)));
        // 检查 3x3 邻域单元格
        var neighbors = [];
        for (var dy = -1; dy <= 1; dy++) {
          for (var dx = -1; dx <= 1; dx++) {
            var ncx = cx + dx, ncy = cy + dy;
            if (ncx < 0 || ncx >= sp.cols || ncy < 0 || ncy >= sp.rows) continue;
            var cell = sp.grid[ncy * sp.cols + ncx];
            for (var ci = 0; ci < cell.length; ci++) {
              var b = cell[ci];
              if (b === a) continue;
              var n2 = state.nodes[b];
              var ddx = n1.x - n2.x, ddy = n1.y - n2.y;
              var dist = Math.sqrt(ddx * ddx + ddy * ddy);
              if (dist < lineLimit) neighbors.push({ idx: b, dist: dist });
            }
          }
        }
        // 按距离排序，只连最近 3 个
        neighbors.sort(function(p, q) { return p.dist - q.dist; });
        var maxConn = Math.min(3, neighbors.length);
        for (var k = 0; k < maxConn; k++) {
          var bIdx = neighbors[k].idx;
          var key = a < bIdx ? (a + '-' + bIdx) : (bIdx + '-' + a);
          if (drawn[key]) continue;
          drawn[key] = true;
          var n2b = state.nodes[bIdx];
          var alpha = (1 - neighbors[k].dist / lineLimit) * 0.24;
          ctx.strokeStyle = 'rgba(124, 255, 227, ' + alpha.toFixed(3) + ')';
          ctx.beginPath();
          ctx.moveTo(n1.x, n1.y);
          ctx.lineTo(n2b.x, n2b.y);
          ctx.stroke();
        }
      }
      // P1-5: 用预渲染贴图 drawImage 绘制粒子，替代每节点 shadowBlur
      var sprite = state.glowSprite;
      for (var j = 0; j < state.nodes.length; j++) {
        var dot = state.nodes[j];
        var glowDx = dot.x - mx;
        var glowDy = dot.y - my;
        var glow = Math.max(0, 1 - Math.sqrt(glowDx * glowDx + glowDy * glowDy) / 210);
        var radius = 1.4 + Math.sin(dot.p) * 0.4 + glow;
        if (sprite) {
          // 贴图方式：根据 glow 调整尺寸和透明度
          var spriteSize = 6 + glow * 10;
          ctx.globalAlpha = 0.5 + glow * 0.5;
          ctx.drawImage(sprite, dot.x - spriteSize / 2, dot.y - spriteSize / 2, spriteSize, spriteSize);
          ctx.globalAlpha = 1;
        } else {
          // 降级：简单渐变圆点（无 shadowBlur）
          ctx.beginPath();
          ctx.fillStyle = 'rgba(' + Math.round(132 + glow * 26) + ', ' + Math.round(234 + glow * 18) + ', 236, ' + (0.4 + glow * 0.5).toFixed(3) + ')';
          ctx.arc(dot.x, dot.y, radius, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      state.rafId = requestAnimationFrame(draw);
    }

    function pause() {
      state.paused = true;
      if (state.rafId) cancelAnimationFrame(state.rafId);
      state.rafId = 0;
    }

    function resume() {
      if (!state.running || !state.paused || !state.profile.canvas) return;
      state.paused = false;
      scheduleFrame();
    }

    function sync() {
      var shouldRun = shouldResearchCardAnimate(card) && !state.isOffscreen;
      if (!state.profile.canvas) {
        if (!shouldRun) pause();
        return;
      }
      if (shouldRun) {
        if (state.paused) resume();
        else if (!state.rafId) scheduleFrame();
      } else {
        pause();
      }
    }

    var disposed = false;
    var throttledResize = window.throttleRAF(function() {
      if (!disposed) resize();
    });

    function stop() {
      disposed = true;
      state.running = false;
      pause();
      try { window.removeEventListener('resize', throttledResize); } catch (e) {}
      try { document.removeEventListener('visibilitychange', handleVisibility); } catch (e2) {}
      try { if (state.observer) state.observer.disconnect(); } catch (e3) {}
      // P1-5: 清理 ResizeObserver
      try { if (state.resizeObserver) state.resizeObserver.disconnect(); } catch (e4) {}
      state.resizeObserver = null;
      ctx.clearRect(0, 0, state.width, state.height);
    }

    function handleVisibility() {
      if (!state.running) return;
      sync();
    }

    function handleIntersection(entries) {
      if (!entries || !entries.length) return;
      state.isOffscreen = !entries[0].isIntersecting;
      sync();
    }

    resize();
    window.addEventListener('resize', throttledResize);
    document.addEventListener('visibilitychange', handleVisibility);
    if (window.IntersectionObserver) {
      state.observer = new IntersectionObserver(handleIntersection, { threshold: 0.08 });
      state.observer.observe(card);
    }
    // P1-5: 用 ResizeObserver 监听卡片尺寸变化（替代仅 window resize）
    if (window.ResizeObserver) {
      try {
        state.resizeObserver = new ResizeObserver(throttledResize);
        state.resizeObserver.observe(card);
      } catch (e) {}
    }
    state.paused = !shouldResearchCardAnimate(card);
    if (state.profile.canvas && !state.paused) scheduleFrame();
    return { stop: stop, pause: pause, resume: resume, resize: resize, sync: sync };
  }

  function buildResearchCardShell(options) {
    options = options || {};
    var card = el('div', { class: 'ai-think-card ai-progress-card ai-research-card ai-rc dt-simple-card collapsed generating ' + (options.extraClass || '') });
    // 2026-11-01：精简的研究卡片（对齐 Claude）：图标 + 研究主题 + 来源头像叠放与「N 个来源 · 用时」+ 右箭头，
    // 点开是底部面板（时间线 + 主要来源）。旧的状态标签、进度、粒子等元素保留在 DOM 里供状态机读写，但不显示。
    card.innerHTML =
      '<div class="ai-think-header ai-research-header" role="button" tabindex="0" aria-haspopup="dialog" aria-label="查看研究进度">' +
        '<span class="ai-think-icon ai-research-icon ai-rc-icon">' + AI_RESEARCH_ICON + '</span>' +
        '<span class="ai-rc-text"><span class="ai-rc-topic"></span><span class="ai-rc-sub"><span class="ai-rc-favs" aria-hidden="true"></span><span class="ai-rc-meta-line"></span></span></span>' +
        '<span class="ai-think-title ai-research-title">深入研究中</span>' +
        '<span class="ai-think-meta ai-research-meta"></span>' +
        '<span class="ai-think-chevron ai-research-chevron ai-rc-chevron" aria-hidden="true">›</span>' +
      '</div>' +
      '<div class="ai-rc-wait" aria-hidden="true"><i></i><i></i><i></i></div>' +
      '<div class="ai-research-visual">' +
        '<canvas class="ai-research-particles" aria-hidden="true"></canvas>' +
        '<div class="ai-research-orbit" aria-hidden="true"></div>' +
        '<div class="ai-research-status">正在进入深入研究...</div>' +
        '<div class="ai-research-scan"><i></i></div>' +
        '<div class="ai-research-steps">' +
          AI_RESEARCH_STEPS.map(function(step) { return '<span>' + step + '</span>'; }).join('') +
        '</div>' +
        '<button type="button" class="ai-research-stop">停止研究</button>' +
        '<button type="button" class="ai-progress-stop ai-research-retry" style="display:none">\u91cd\u8bd5</button>' +
      '</div>' +
      '<div class="ai-think-body">' +
        '<details class="ai-think-thinking">' +
          '<summary><span class="ai-thinking-summary-text">查看思考过程 (0 步)</span><span class="ai-thinking-chevron">▾</span></summary>' +
          '<div class="ai-think-thinking-body"></div>' +
        '</details>' +
        '<div class="ai-think-answer"></div>' +
        '<div class="ai-msg-footer"></div>' +
      '</div>';
    card._researchState = {
      state: options.state || 'preparing',
      elapsedMs: options.elapsedMs || 0,
      durationMs: options.durationMs || 0,
      agentCount: options.agentCount || 0,
      canToggle: !!options.canToggle,
      thinkingTick: 0,
      researchTick: 0,
      stepCount: options.stepCount || 0,
      searchCount: options.searchCount || 0,
      persistExpanded: !!options.expanded,
      userPinnedOpen: !!options.expanded,
      progress: typeof options.progress === 'number' ? options.progress : 0.08,
      elapsedTimer: null,
      animator: null
    };
    ensureResearchCardRefs(card);
    var refs = card._researchRefs;
    if (refs && refs.stop) {
      refs.stop.addEventListener('click', function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (typeof options.cancelFn === 'function') options.cancelFn();
        else cancelDeepThink();
      });
    }
    if (refs && refs.header) {
      refs.header.addEventListener('click', function(ev) {
        var target = ev.target;
        if (target && target.closest && target.closest('.ai-research-stop')) return;
        openResearchSheet(card, refs.header);
      });
      refs.header.addEventListener('keydown', function(ev) {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        openResearchSheet(card, refs.header);
      });
    }
    if (refs && refs.retry) {
      refs.retry.addEventListener('click', function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (typeof options.retryFn === 'function') options.retryFn();
      });
    }
    if (refs && refs.details) {
      refs.details.addEventListener('toggle', function() {
        if (!card._researchState.canToggle) return;
        armResearchMotionWindow(card);
        card._researchState.persistExpanded = !!refs.details.open;
        card._researchState.userPinnedOpen = !!refs.details.open;
        card.classList.toggle('expanded', !!refs.details.open);
        card.classList.toggle('collapsed', !refs.details.open);
        syncResearchCardAnimatorState(card);
      });
    }
    setResearchDisclosure(card, !!options.expanded && !!options.canToggle);
    setResearchCardState(card, options.state || 'preparing', options);
    syncResearchRc(card);
    return card;
  }

  function buildDeepThinkProgressCard(options) {
    options = options || {};
    if (options.variant === 'research') {
      var researchCard = buildResearchCardShell({
        state: 'preparing',
        canToggle: false,
        extraClass: 'ai-research-card--loading',
        cancelFn: options.cancelFn,
        retryFn: options.retryFn
      });
      researchCard._researchState.startedAt = Date.now();
      var elapsedTimer = setInterval(function() {
        // ★ 定时器泄漏修复：_done 后自清理，避免历史回看卡片空转永久驻留
        // ★ 追加：卡片被移出文档（切会话/新建/清空容器，未走 _done 收尾）同样自清理，
        //   否则每次中途打断深入研究都会残留一个每秒空转的 interval。
        if (researchCard._done || !researchCard.isConnected) { try { clearInterval(elapsedTimer); } catch (e) {} researchCard._researchState.elapsedTimer = null; return; }
        syncResearchElapsed(researchCard, Date.now() - researchCard._researchState.startedAt);
      }, 1000);
      researchCard._researchState.elapsedTimer = elapsedTimer;
      researchCard._researchState.animator = null; // 精简卡片不再跑粒子动画
      researchCard._cleanupTimer = function() {
        stopResearchCardAnimation(researchCard);
      };
      return researchCard;
    }
    var card = el('div', { class: 'ai-progress-card' });
    card.innerHTML =
      '<div class="ai-progress-header">' +
        '<span class="ai-progress-icon">' + AI_THINK_ICON + '</span>' +
        '<span class="ai-progress-title">思考中...</span>' +
        '<span class="ai-progress-elapsed">0s</span>' +
      '</div>' +
      '<div class="ai-progress-thinking-log" style="display:none"></div>' +
      '<button type="button" class="ai-progress-stop">\u505c\u6b62\u601d\u8003</button>';
    card.querySelector('.ai-progress-stop').addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (typeof options.cancelFn === 'function') options.cancelFn();
      else cancelDeepThink();
    });
    var cardStart = Date.now();
    var cardEl = card;
    var cardTimer = setInterval(function() {
      if (S.deepThinkProgressCard !== cardEl || cardEl._done || !cardEl.isConnected) { clearInterval(cardTimer); return; }
      var el = cardEl.querySelector('.ai-progress-elapsed');
      if (el) {
        var sec = Math.floor((Date.now() - cardStart) / 1000);
        var min = Math.floor(sec / 60);
        el.textContent = min > 0 ? (min + 'm ' + (sec % 60) + 's') : (sec + 's');
      }
    }, 1000);
    card._elapsedTimer = cardTimer;
    card._cleanupTimer = function() { try { clearInterval(cardTimer); } catch (e) {} };
    return card;
  }

  // 更新进度卡
  function updateDeepThinkProgressCard(card, evt, receivedAt) {
    if (!card) return;
    if (isResearchCard(card)) {
      var research = card._researchState || {};
      if (evt.type === 'heartbeat') {
        syncResearchElapsed(card, evt.elapsed_ms || research.elapsedMs || 0);
        return;
      }
      if (evt.type === 'deep_think_stage') {
        if (evt.stage === 'init') setResearchCardState(card, 'preparing', { elapsedMs: research.elapsedMs || 0, progress: 0.08 });
        else if (evt.stage === 'agent') setResearchCardState(card, 'thinking', { elapsedMs: research.elapsedMs || 0, progress: Math.max(research.progress || 0.12, 0.22) });
        else if (evt.stage === 'searching') setResearchCardState(card, 'researching', { elapsedMs: research.elapsedMs || 0, progress: Math.max(research.progress || 0.66, 0.72) });
        else if (evt.stage === 'done') setResearchCardState(card, 'done', { durationMs: research.durationMs || research.elapsedMs || 0, expanded: false, progress: 1 });
        else if (evt.stage === 'error') setResearchCardState(card, 'interrupted', { statusText: '研究失败，请重试', expanded: false });
        return;
      }
      if (evt.type === 'deep_think_tool') {
        appendResearchThinkingEntry(card, '研究工具', evt.tool_name || evt.tool || '正在使用研究工具', { forceNew: true });
        var nextSearchCount = Math.max((research.searchCount || 0) + 1, 1);
        setResearchCardState(card, 'researching', {
          elapsedMs: research.elapsedMs || 0,
          searchCount: nextSearchCount,
          progress: Math.min(0.9, Math.max(research.progress || 0.68, 0.68 + nextSearchCount * 0.05))
        });
        return;
      }
      if (evt.type === 'thinking_chunk') {
        if (!card._thinkingLog) card._thinkingLog = [];
        card._thinkingLog.push({ agent_role: evt.agent_role, chunk: String(evt.chunk == null ? '' : evt.chunk).slice(0, 4000), round: evt.round || 0 });
        setResearchCardState(card, 'thinking', {
          elapsedMs: research.elapsedMs || 0,
          stepCount: card._thinkingLog.length,
          allowToggle: card._thinkingLog.length > 0,
          progress: Math.min(0.62, 0.18 + card._thinkingLog.length * 0.06)
        });
        return;
      }
      if (evt.type === 'done') {
        setResearchCardState(card, 'done', {
          durationMs: evt.think_duration_ms || research.elapsedMs || 0,
          expanded: false,
          agentCount: evt.agent_count || research.agentCount || 0,
          searchCount: evt.search_count || 0,
          progress: 1
        });
        return;
      }
      if (evt.type === 'error') {
        setResearchCardState(card, 'interrupted', { statusText: evt.error || '研究失败，请重试', expanded: false });
        return;
      }
    }
    // ★ U3: 缓存 querySelector 结果, 避免每个事件都做 DOM 查询
    if (!card._cached) {
      card._cached = {
        titleText: card.querySelector('.ai-progress-title'),
        logBox: card.querySelector('.ai-progress-thinking-log'),
        lastEntry: null
      };
    }
    var cached = card._cached;
    var titleText = cached.titleText;

    if (evt.type === 'deep_think_stage') {
      var stageMap = { init: '准备中...', agent: '思考中...', searching: '搜索中...', error: '失败' };
      if (titleText) titleText.textContent = stageMap[evt.stage] || evt.stage;
    } else if (evt.type === 'deep_think_tool') {
      if (titleText) titleText.textContent = '搜索中...';
    } else if (evt.type === 'thinking_chunk') {
      if (!card._thinkingLog) card._thinkingLog = [];
      card._thinkingLog.push({ agent_role: evt.agent_role, chunk: String(evt.chunk == null ? '' : evt.chunk).slice(0, 4000), round: evt.round || 0 });
      var logBox = cached.logBox;
      if (logBox) {
        if (logBox.style.display === 'none') logBox.style.display = '';
        var roleLabel = escapeHtml(evt.agent_role || 'AI');
        // ★ U3: 同角色累积到最后一条条目(缓存 lastEntry 加速)
        if (cached.lastEntry && cached.lastEntry._role === roleLabel && cached.lastEntry.parentNode === logBox) {
          var lastChunk = cached.lastEntry.querySelector('.ai-thought-chunk');
          if (lastChunk) appendStreamThoughtDelta(lastChunk, cleanReasoningText(String(evt.chunk).slice(0, 4000)), receivedAt);
        } else {
          var entry = el('div', { class: 'ai-thought-entry' });
          entry._role = roleLabel;
          entry.innerHTML = '<div class="ai-thought-role">' + escapeHtml(roleLabel) + '</div><div class="ai-thought-chunk"></div>';
          logBox.appendChild(entry);
          appendStreamThoughtDelta(entry.querySelector('.ai-thought-chunk'), cleanReasoningText(String(evt.chunk).slice(0, 4000)), receivedAt);
          cached.lastEntry = entry;
        }
        scheduleThoughtScrollBottom(logBox);
        while (logBox.children.length > 50) logBox.removeChild(logBox.firstChild);
      }
    } else if (evt.type === 'heartbeat') {
      var elapsedSec = Math.floor((evt.elapsed_ms || 0) / 1000);
      var min = Math.floor(elapsedSec / 60);
      var sec = elapsedSec % 60;
      var el = card.querySelector('.ai-progress-elapsed');
      if (el) el.textContent = min > 0 ? (min + 'm ' + sec + 's') : (sec + 's');
    } else if (evt.type === 'done') {
      if (titleText) titleText.textContent = '思考完成';
      card.classList.add('ai-progress-card-done');
    } else if (evt.type === 'error') {
      if (titleText) titleText.textContent = '思考中断';
      card.classList.add('ai-progress-card-error');
      card.classList.add('ai-progress-card-done');
    }
  }

  // 取消深入研究（convId 可选，二级页面使用 S.dtConversationId）
  function cancelDeepThink(convId, opts) {
    var skipServerCancel = !!(opts && opts.skipServerCancel);
    var dtPanel = document.getElementById('panelDeepThink');
    var isDeepPageCancel = arguments.length > 0 || !!(dtPanel && dtPanel.classList.contains('active') && !dtPanel.classList.contains('hidden'));
    var cancelIdentity = customModelIdentity();
    var targetConversationId = isDeepPageCancel ? (convId || S.dtConversationId || '') : (convId || S.conversationId || '');
    var cancelController = isDeepPageCancel ? S._dtAbortController : S.deepThinkJob;
    if (isDeepPageCancel) {
      S._dtSendSeq = (S._dtSendSeq || 0) + 1;
      S._dtCurrentReqId = null;
      S._dtSending = false;
      S._dtLastSendFile = null;
    }
    var cancelSeq = isDeepPageCancel ? S._dtSendSeq : S.sendSeq;
    if (cancelController) {
      try { cancelController._abortReason = 'aborted'; } catch (eReason) {}
      try { cancelController.abort('aborted'); } catch (e) { try { cancelController.abort(); } catch (e2) {} }
    }
    // Cleanup progress card timer and state.
    if (S.deepThinkProgressCard) {
      if (isResearchCard(S.deepThinkProgressCard)) {
        try {
          setResearchCardState(S.deepThinkProgressCard, 'cancelled', {
            durationMs: (S.deepThinkProgressCard._researchState && (S.deepThinkProgressCard._researchState.durationMs || S.deepThinkProgressCard._researchState.elapsedMs)) || 0,
            expanded: false
          });
        } catch (e) {}
        try { if (S.deepThinkProgressCard._cleanupTimer) S.deepThinkProgressCard._cleanupTimer(); } catch (e2) {}
        try { S.deepThinkProgressCard._done = true; } catch (e3) {}
      } else {
        try { S.deepThinkProgressCard.classList.add('ai-progress-card-done'); } catch (e4) {}
        try { if (S.deepThinkProgressCard._cleanupTimer) S.deepThinkProgressCard._cleanupTimer(); } catch (e5) {}
        try { if (S.deepThinkProgressCard.parentNode) S.deepThinkProgressCard.parentNode.removeChild(S.deepThinkProgressCard); } catch (e6) {}
      }
    }
    // Releasing the research page must not release a normal-chat send lock.
    if (!isDeepPageCancel) S.sending = false;
    if (!S.sending) S.paused = false;
    resetActiveRenderersByChannel('deep');
    if (S.deepThinkJob === cancelController) S.deepThinkJob = null;
    S.deepThinkProgressCard = null;
    if (S._dtAbortController === cancelController) S._dtAbortController = null;
    if (isDeepPageCancel && S._dtFetchTimeoutTimer) {
      try { clearTimeout(S._dtFetchTimeoutTimer); } catch (eTimer) {}
      S._dtFetchTimeoutTimer = null;
    }
    var dtPauseBtn = document.getElementById('dtPauseBtn');
    if (dtPauseBtn) { dtPauseBtn.style.display = 'none'; dtPauseBtn.textContent = '停止'; }
    if (!isDeepPageCancel && S.pauseBtnEl) { S.pauseBtnEl.style.display = 'none'; S.pauseBtnEl.textContent = '停止'; }
    // Fire-and-forget cancel to server (skipped during account reset/logout so we never send cancel under a new account's token).
    if (!skipServerCancel) {
      try {
        var tokenPromise = typeof window.ensureUserToken === 'function'
          ? Promise.resolve(window.ensureUserToken()).catch(function() { return ''; })
          : Promise.resolve('');
        tokenPromise.then(function(token) {
          if (!customModelIdentityCurrent(cancelIdentity)) return;
          // ★ 修复：去掉 _dtSendSeq !== cancelSeq 守卫 —— 覆盖发送时先 cancel() 再
          //   同步 _dtSendSeq++，导致该守卫恒成立、/chat/cancel 永远发不出去。
          //   仅保留账号身份校验即可，取消请求本身由 conversation_id 定位，安全。
          var headers = { 'Content-Type': 'application/json' };
          if (token) headers.Authorization = 'Bearer ' + token;
          return fetch(API_BASE + '/chat/cancel', {
            method: 'POST',
            headers: headers,
            credentials: 'include',
            body: JSON.stringify({ conversation_id: targetConversationId })
          });
        }).catch(function() {});
      } catch (e) {}
      notify('已取消思考');
    }
  }

  async function ensureUserAuthOrNotify(options) {
    if (!readUserName()) {
      // ★ 2026-11-13 限时开放 15 天：游客不再需要 allowGuest 标记，一律按后台 /guest-mode
      //   开关放行（窗口内 enabled:true 时所有 AI 功能可用）；窗口外仍回到登录提示。
      //   已登录分支完全不动：不请求 /guest-mode、不触发刷新/清理登录态。
      if (await ensureGuestAiMode()) return true;
      notify('请先登录后再和小猫聊天');
      return false;
    }
    var preflight = window.ensureProtectedOperationAuth || window.ensureRealUserAuth;
    // Ordinary sends already carry the access token and the server is the
    // authority; a 401 is refreshed and retried once below. Skip the duplicate
    // preflight so the chat request leaves the browser a round trip earlier.
    if (options && options.fastPath && window._xtjAuthState !== 'auth_pending' && typeof window.getUserToken === 'function') {
      try { if (window.getUserToken()) return true; } catch (_) {}
    }
    if (typeof preflight !== 'function') return true;
    try {
      var auth = await preflight();
      if (auth && auth.ok) return true;
      var reason = auth && auth.reason;
      if (reason === 'no_user') {
        notify('请先登录后再和小猫聊天');
        return false;
      }
      // 其他认证失败原因也给出明确提示
      if (reason === 'expired') {
        notify('登录已失效，请重新登录');
        return false;
      }
      if (reason === 'auth_pending') {
        notify('正在验证身份，请稍后再试');
        return false;
      }
      notify('认证服务暂时不可用，请稍后重试');
      return false;
    } catch (e) {
      try { console.warn('[AI-AUTH] ensureRealUserAuth error:', e && e.message); } catch(ee) {}
    }
    try { if (typeof window.handleProtectedAuthFailure === 'function') window.handleProtectedAuthFailure(); } catch (e2) {}
    notify('认证失败，请重新登录');
    return false;
  }

  // ===================== Tavily Deep Research =====================
  // 前端集成: POST /api/agent/research/stream (SSE) → 研究报告 + 来源列表
  //   事件: research_step / research_stage / research_content(流式) / research_sources / research_done / error / heartbeat
  //   45s 无任何事件 → reject timeout; 支持取消 (promise.cancel / AbortController)

  // Tavily 来源列表: 渲染为引用链接列表 (escapeHtml 转义 + safeSearchUrl 白名单)
  function buildTavilySourcesBox(sources) {
    var list=Array.isArray(sources)?sources:[];if(!list.length)return null;
    var box=el('div',{class:'ai-search-supplement ai-tavily-sources'});box.appendChild(el('strong',{text:'参考资料 · '+list.length+' 份'}));var entries=el('div',{class:'ai-source-entries'});box.appendChild(entries);
    function addSource(item,index){var row=el('div',{class:'ai-source-entry'}),url=safeSearchUrl(item.url||'');if(url){var link=el('a',{href:url,target:'_blank',rel:'noopener',text:'['+(index+1)+'] '+String(item.title||url)});row.appendChild(link);}else row.appendChild(el('span',{text:'['+(index+1)+'] '+String(item.title||'来源未提供链接')}));
      if(item.possible_repost)row.appendChild(el('small',{text:' · 正文相似，仍保留为独立资料'}));if(item.content_unavailable)row.appendChild(el('small',{text:' · 正文未取得，按链接计数'}));if(item.content_truncated)row.appendChild(el('small',{text:' · 正文仅取得部分'}));
      if(Array.isArray(item.aliases)&&item.aliases.length>1){var details=el('details'),summary=el('summary',{text:'合并出处 '+item.aliases.length+' 条'});details.appendChild(summary);item.aliases.forEach(function(alias){var linkUrl=safeSearchUrl(alias.url);if(linkUrl)details.appendChild(el('a',{href:linkUrl,target:'_blank',rel:'noopener',text:String(alias.title||linkUrl),style:'display:block;overflow-wrap:anywhere;margin:5px 0'}));});row.appendChild(details);}entries.appendChild(row);}
    list.slice(0,10).forEach(addSource);if(list.length>10){var more=el('button',{type:'button',class:'ai-msg-act',text:'展开其余 '+(list.length-10)+' 份资料'});more.addEventListener('click',function(){list.slice(10).forEach(function(item,index){addSource(item,index+10);});more.remove();});box.appendChild(more);}return box;
  }

  // ===== 深入研究二级页增强: 研究强度选择器 + 三阶段状态 + 流式渲染 + 历史回看 =====

  // 将研究结果渲染进研究卡 (Tavily 流程与历史回看共用)
  function renderTavilyResearchReport(card, answerText, sourcesList, startedAtMs, labelText, researchMode) {
    if (!isResearchCard(card)) return;
    var srcs = Array.isArray(sourcesList) ? sourcesList : [];
    var modeVal = researchMode || S.dtResearchMode || 'pro';
    var modeLabelMap = { mini: '快速模式', pro: '深度模式', auto: '自动模式' };
    var modeLabel = modeLabelMap[modeVal] || '深度模式';
    // 研究总时长：实时研究用 startedAt 计算；历史回显无 startedAt 时回退到卡片已存时长
    var durationMs = startedAtMs
      ? (Date.now() - startedAtMs)
      : ((card._researchState && card._researchState.durationMs) || 0);
    if (durationMs < 0) durationMs = 0;
    card._researchState.durationMs = durationMs;
    card._researchState.searchCount = card._researchBoard?Number(card._researchBoard.search_calls)||0:0;
    card._reportText=String(answerText||'');
    // 来源进入卡片（头像叠放 + 来源数）和底部面板，不再在报告上方铺一长串链接；报告首个标题作为卡片标题。
    setResearchCardSources(card, srcs);
    var headingMatch = /^\s{0,3}#{1,3}\s+(.+?)\s*#*\s*$/m.exec(String(answerText || ''));
    if (headingMatch) card._researchTitle = headingMatch[1].replace(/[*_`\[\]]/g, '').trim();
    else if (!card._researchQuery && labelText) card._researchTitle = String(labelText).replace(/^历史研究记录[：:]\s*/, '');

    var answerEl = card.querySelector('.ai-think-answer');
    if (answerEl && answerText) {
      try { answerEl.innerHTML = renderMarkdown(String(answerText)); } catch (e) {}
      if (!answerEl.querySelector('.ai-tavily-note')) {
        var noteEl = document.createElement('div');
        noteEl.className = 'ai-tavily-note';
        noteEl.style.cssText = 'font-size:11px;color:#999;margin-top:8px;padding-top:8px;border-top:1px dashed rgba(127,127,127,.25);';
        // 脚注带强度档位 + 研究总时长（如 15min）
        var footnote = (labelText || '由 XTJ 多智能体深入研究生成') + ' · ' + modeLabel;
        if (durationMs > 0) footnote += ' · 用时 ' + formatThinkingElapsed(durationMs);
        noteEl.textContent = footnote;
        answerEl.appendChild(noteEl);
      }
    }

    card.querySelectorAll('.ai-tavily-sources').forEach(function(old){old.remove();});

    var footer = card.querySelector('.ai-msg-footer');
    if (footer) {
      footer.innerHTML = '';
      footer.appendChild(el('span', { class: 'ai-msg-time', text: fmtTime(card._researchCreatedAt||new Date(startedAtMs||Date.now()).toISOString()) }));
      footer.appendChild(el('span', { class: 'ai-msg-thinking-badge', text: '深入研究' }));
      // 搜索数量：网页搜索 N（如 网页搜索 100）
      var sourcesBadge = el('button', { type: 'button', class: 'ai-msg-search-badge ai-rc-sources-btn', text: srcs.length + ' 个来源 ›' });
      sourcesBadge.addEventListener('click', function() { openResearchSheet(card, sourcesBadge); });
      footer.appendChild(sourcesBadge);
      // ★ 优化：结果不满意时可"重新研究"（后端 refresh=true 跳过 24h 缓存重新跑）
      if (card._researchRefreshFn) {
        var refreshBtn = el('button', {
          type: 'button',
          class: 'ai-msg-refresh-research',
          text: '↻ 重新研究'
        });
        refreshBtn.addEventListener('click', function() {
          if (refreshBtn.disabled) return;
          refreshBtn.disabled = true;
          refreshBtn.textContent = '研究中…';
          Promise.resolve().then(function() { return card._researchRefreshFn && card._researchRefreshFn(); }).catch(function() {
            if (refreshBtn.isConnected) notify('重新研究失败，请重试');
          }).finally(function() {
            if (refreshBtn.isConnected) { refreshBtn.disabled = false; refreshBtn.textContent = '↻ 重新研究'; }
          });
        });
        footer.appendChild(refreshBtn);
      }
      // 导出：复制研究报告全文
      var exportBtn = el('button', {
        type: 'button',
        class: 'ai-msg-export-research',
        text: '复制全文'
      });
      exportBtn.addEventListener('click', function() {
        var text = '';
        try {
          var ans = card.querySelector('.ai-think-answer');
          text = (ans && (ans.innerText || ans.textContent)) || String(answerText || '');
        } catch (e) {
          text = String(answerText || '');
        }
        text = String(text || '').trim();
        if (!text) {
          notify('暂无可复制内容');
          return;
        }
        function ok() {
          exportBtn.textContent = '已复制';
          setTimeout(function() { exportBtn.textContent = '复制全文'; }, 1400);
          notify('研究报告已复制');
        }
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(ok).catch(function() {
              var ta = document.createElement('textarea');
              ta.value = text;
              document.body.appendChild(ta);
              ta.select();
              document.execCommand('copy');
              ta.remove();
              ok();
            });
          } else {
            var ta2 = document.createElement('textarea');
            ta2.value = text;
            document.body.appendChild(ta2);
            ta2.select();
            document.execCommand('copy');
            ta2.remove();
            ok();
          }
        } catch (e2) {
          notify('复制失败');
        }
      });
      footer.appendChild(exportBtn);
      ['pdf','markdown'].forEach(function(format){var button=el('button',{type:'button',class:'ai-msg-act',text:format==='pdf'?'导出 PDF':'导出 Markdown'});var identity=customModelIdentity();button.addEventListener('click',async function(){if(button.disabled||!customModelIdentityCurrent(identity))return;button.disabled=true;var controller=new AbortController();card._exportAbort=controller;try{var references=srcs.slice();(card._researchDocuments||[]).forEach(function(doc){references.push({source_id:doc.id,title:doc.name,location:'提取段落标识 '+doc.id+':P…'+(doc.limitation?' · '+doc.limitation:'')});});var result=await apiRequest('POST','/research/export',{format:format,title:card._researchQuery||'深入研究报告',answer:card._reportText,sources:references},{signal:controller.signal,timeoutMs:50000});if(!card.isConnected||!customModelIdentityCurrent(identity))return;if(!result.ok||!result.data||!result.data.file)throw Error(describeError(result,'报告导出失败'));var link=document.createElement('a');link.href=result.data.file.data_url;link.download=result.data.file.filename;document.body.appendChild(link);link.click();link.remove();}catch(error){if(customModelIdentityCurrent(identity))notify(error.message||'报告导出失败');}finally{if(button.isConnected)button.disabled=false;card._exportAbort=null;}});footer.appendChild(button);});
    }
    var reportReader=aiReading(card.closest('#dtMessages')||document.getElementById('dtMessages'),true);if(reportReader&&answerEl){reportReader.track(card,{id:card.dataset.aiHistoryId||card.dataset.checkpointId||card._researchMessageId,role:'assistant',content:answerText},{heavyNode:answerEl,pin:false});reportReader.decorateReport({node:card,contentEl:answerEl,text:answerText});}

    setResearchCardState(card, 'done', { durationMs: durationMs, searchCount: card._researchState.searchCount, expanded: false, progress: 1 });
    setResearchSteps(card, -1, 4);
  }

  // 二级页研究强度选择器 (快速 mini / 深度 pro / 自动 auto), 选中值存 S.dtResearchMode
  function initDeepThinkResearchUi() {
    var panel = document.getElementById('panelDeepThink');
    if (!panel || panel._dtResearchUiReady) return;
    panel._dtResearchUiReady = true;
    if (!S.dtResearchMode) S.dtResearchMode = 'pro';

    // 历史入口按钮 (dt-title 旁 → dt-actions 首位)
    var actions = panel.querySelector('.dt-actions');
    if (actions && !panel.querySelector('.dt-research-history-btn')) {
      var histBtn = el('button', { type: 'button', class: 'dt-action-btn dt-research-history-btn', text: '历史' });
      histBtn.addEventListener('click', function() { toggleResearchHistoryPanel(); });
      actions.insertBefore(histBtn, actions.firstChild);
    }

    // 研究强度选择器 (输入框上方, 动态插入 dt-input-bar 之前)
    var inputBar = panel.querySelector('.dt-input-bar');
    if (inputBar && !panel.querySelector('.dt-research-mode-bar')) {
      var modeBar = el('div', { class: 'dt-research-mode-bar', style: 'display:flex;align-items:center;gap:8px;padding:8px 16px 0;flex:0 0 auto;' });
      modeBar.appendChild(el('span', { text: '研究强度', style: 'font-size:11px;color:var(--dt-setting-text,#536c61);flex:0 0 auto;' }));
      var seg = el('div', { style: 'display:inline-flex;gap:2px;padding:2px;border:1px solid rgba(140,196,158,.3);border-radius:12px;background:rgba(140,196,158,.14);' });
      var modes = [
        ['mini', '快速', '约 1 分钟 · 简要结论'],
        ['pro', '深度', '约 2–3 分钟 · 多角度分析'],
        ['auto', '自动', '约 1–5 分钟 · 按问题自动调档']
      ];
      for (var mi = 0; mi < modes.length; mi++) {
        (function(modeVal, modeText, modeHint) {
          var opt = el('button', { type: 'button', class: 'dt-research-mode-opt', text: modeText, title: modeHint });
          opt._mode = modeVal;
          opt._hint = modeHint;
          opt.addEventListener('click', function() {
            S.dtResearchMode = modeVal;
            syncResearchModeUi(panel);
            closeResearchOptions(panel, 140);
          });
          seg.appendChild(opt);
        })(modes[mi][0], modes[mi][1], modes[mi][2]);
      }
      modeBar.appendChild(seg);
      var hint = el('div', {
        class: 'dt-research-mode-hint',
        text: '深度：约 2–3 分钟 · 多角度分析',
        style: 'font-size:11px;color:var(--dt-setting-text,#536c61);margin-left:4px;flex:1 1 auto;'
      });
      modeBar.appendChild(hint);
      inputBar.parentNode.insertBefore(modeBar, inputBar);
    }

    // ★ 2026-09-24 新增（课题④）：研究报告「模型选择器」。
    //   需求：内置两个模型之外，还可用用户在小猫AI 里添加的第三方 API 模型，
    //   选定后研究流程（Planner / 子智能体 / Synthesizer）全部按所选模型执行。
    //   模型池与小猫AI 共用 loadCustomModels()，无需重复配置。
    if (inputBar && !panel.querySelector('.dt-research-model-bar')) {
      var modelBar = el('div', { class: 'dt-research-model-bar', style: 'display:flex;align-items:center;gap:8px;padding:6px 16px 0;flex:0 0 auto;flex-wrap:wrap;' });
      modelBar.appendChild(el('span', { text: '模型', style: 'font-size:11px;color:var(--dt-setting-text,#536c61);flex:0 0 auto;' }));
      var modelSel = el('select', {
        class: 'dt-research-model-select',
        'aria-label': '选择研究模型',
        style: 'flex:0 1 auto;max-width:min(320px,72%);padding:5px 10px;border-radius:10px;border:1px solid rgba(140,196,158,.34);background:rgba(255,255,255,.9);color:#2f4b45;font-size:12px;cursor:pointer;outline:none;'
      });
      modelSel.addEventListener('change', function() {
        var v = String(modelSel.value || '');
        S.dtResearchModel = v;
        scopedStorageSet(RESEARCH_MODEL_PREF_KEY, v);
        // ★ 2026-09-25：同步到服务端，换设备/清缓存后选择仍在
        persistResearchModelPref(v);
        syncResearchModelUi(panel);
        closeResearchOptions(panel, 140);
      });
      modelBar.appendChild(modelSel);
      var modelHint = el('div', {
        class: 'dt-research-model-hint',
        text: '',
        style: 'font-size:11px;color:var(--dt-setting-text,#536c61);flex:1 1 auto;min-width:0;'
      });
      modelBar.appendChild(modelHint);
      inputBar.parentNode.insertBefore(modelBar, inputBar);
      // 恢复上次选择（默认 = 内置推理模型 pro）
      try {
        var savedResearchModel = scopedStorageGet(RESEARCH_MODEL_PREF_KEY);
        if (savedResearchModel) S.dtResearchModel = savedResearchModel;
      } catch (eRm) {}
    }
    // 研究强度和模型收进输入框上方的一行摘要（如「深度 · V4 Pro」），点开才显示选项，输入区保持干净。
    if (inputBar && !panel.querySelector('.dt-research-options')) {
      var modeBarNode = panel.querySelector('.dt-research-mode-bar'), modelBarNode = panel.querySelector('.dt-research-model-bar');
      if (modeBarNode && modelBarNode) {
        var optionsWrap = el('div', { class: 'dt-research-options' });
        var optionsToggle = el('button', { type: 'button', class: 'dt-research-options-toggle', 'aria-expanded': 'false', 'aria-label': '研究设置' });
        optionsToggle.innerHTML = '<span class="dt-research-options-label"></span><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
        optionsToggle.addEventListener('click', function() {
          setResearchOptionsOpen(panel, !optionsWrap.classList.contains('is-open'));
        });
        // 点到选项外面、按 Esc 都收起；只绑定一次。
        if (!S._dtResearchOptionsBound) {
          S._dtResearchOptionsBound = true;
          document.addEventListener('pointerdown', function(ev) {
            var host = document.querySelector('#panelDeepThink .dt-research-options.is-open');
            if (host && !host.contains(ev.target)) setResearchOptionsOpen(document.getElementById('panelDeepThink'), false);
          }, true);
          document.addEventListener('keydown', function(ev) {
            if (ev.key !== 'Escape') return;
            var host = document.querySelector('#panelDeepThink .dt-research-options.is-open');
            if (!host) return;
            setResearchOptionsOpen(document.getElementById('panelDeepThink'), false);
            var t = host.querySelector('.dt-research-options-toggle'); if (t && t.focus) t.focus();
          });
        }
        inputBar.parentNode.insertBefore(optionsWrap, inputBar);
        optionsWrap.appendChild(optionsToggle);
        var optionsPop = el('div', { class: 'dt-research-options-pop', role: 'group', 'aria-label': '研究强度与模型' });
        optionsPop.appendChild(modeBarNode);
        optionsPop.appendChild(modelBarNode);
        optionsWrap.appendChild(optionsPop);
      }
    }
    refreshResearchModelOptions(panel);
    syncResearchModeUi(panel);
    syncResearchOptionsSummary(panel);
  }

  // 研究设置是浮在摘要上方的小面板：选好强度或模型后自动收起，不占输入区。
  function setResearchOptionsOpen(panel, open) {
    var wrap = panel && panel.querySelector('.dt-research-options');
    if (!wrap) return;
    if (wrap._closeTimer) { clearTimeout(wrap._closeTimer); wrap._closeTimer = 0; }
    wrap.classList.toggle('is-open', !!open);
    var toggle = wrap.querySelector('.dt-research-options-toggle');
    if (toggle) toggle.setAttribute('aria-expanded', String(!!open));
  }
  function closeResearchOptions(panel, delay) {
    var wrap = panel && panel.querySelector('.dt-research-options');
    if (!wrap || !wrap.classList.contains('is-open')) return;
    if (!delay) { setResearchOptionsOpen(panel, false); return; }
    if (wrap._closeTimer) clearTimeout(wrap._closeTimer);
    wrap._closeTimer = setTimeout(function() { wrap._closeTimer = 0; setResearchOptionsOpen(panel, false); }, delay);
  }

  function syncResearchOptionsSummary(panel) {
    panel = panel || document.getElementById('panelDeepThink');
    var label = panel && panel.querySelector('.dt-research-options-label');
    if (!label) return;
    var modes = { mini: '快速', pro: '深度', auto: '自动' };
    var sel = panel.querySelector('.dt-research-model-select');
    var modelText = '';
    if (sel && sel.value === 'pro') modelText = 'V4 Pro';
    else if (sel && sel.value === 'flash') modelText = 'V4.1 Flash';
    else if (sel && sel.selectedOptions && sel.selectedOptions[0]) modelText = String(sel.selectedOptions[0].textContent || '').split(/\s+·\s+/)[0].trim();
    label.textContent = (modes[S.dtResearchMode] || '深度') + ' · ' + (modelText || '默认模型');
  }

  // 内置研究模型（对齐后端 DEEPSEEK_MODEL_REASONER / DEEPSEEK_MODEL_FAST）
  var RESEARCH_BUILTIN_MODELS = [
    { id: 'pro', label: 'V4 Pro · 深度推理', hint: '内置推理模型，多角度深度分析（默认）' },
    { id: 'flash', label: 'DeepSeek-V4.1-Flash-1017 · 快速', hint: '内置快速模型，响应更快、适合简要研究' }
  ];

  // 重建模型下拉选项：内置两个 + 全部自定义（第三方 API）模型
  function refreshResearchModelOptions(panel) {
    panel = panel || document.getElementById('panelDeepThink');
    if (!panel) return;
    var sel = panel.querySelector('.dt-research-model-select');
    if (!sel) return;
    var prev = S.dtResearchModel || sel.value || 'pro';
    sel.innerHTML = '';
    // 内置
    var builtinGroup = el('optgroup', { label: '内置模型' });
    RESEARCH_BUILTIN_MODELS.forEach(function(m) {
      builtinGroup.appendChild(el('option', { value: m.id, text: m.label }));
    });
    sel.appendChild(builtinGroup);
    // 自定义（第三方 API），与小猫AI 共用模型池
    var customs = [];
    try { customs = loadCustomModels() || []; } catch (eCl) { customs = []; }
    if (customs.length) {
      var customGroup = el('optgroup', { label: '我的第三方模型' });
      customs.forEach(function(cm) {
        if (!cm || !cm.uid) return;
        var val = CUSTOM_MODEL_PREFIX + cm.uid;
        var pv = cm.providerLabel || cm.provider || '';
        var txt = (cm.label || cm.model || '未命名') + (pv ? (' · ' + pv) : '');
        customGroup.appendChild(el('option', { value: val, text: txt }));
      });
      sel.appendChild(customGroup);
    }
    // 回填当前值；若已不存在则回落到 pro
    var valid = false;
    for (var i = 0; i < sel.options.length; i++) { if (sel.options[i].value === prev) { valid = true; break; } }
    if (!valid && prev === CUSTOM_MODEL_PREFIX + OPENROUTER_MODEL_UID) { sel.appendChild(el('option',{value:prev,text:'OpenRouter 免费模型 · 暂不可用'})); valid = true; }
    sel.value = valid ? prev : 'pro';
    S.dtResearchModel = sel.value;
    syncResearchModelUi(panel);
  }

  function syncResearchModelUi(panel) {
    panel = panel || document.getElementById('panelDeepThink');
    if (!panel) return;
    var sel = panel.querySelector('.dt-research-model-select');
    var hintEl = panel.querySelector('.dt-research-model-hint');
    if (!sel) return;
    var v = String(S.dtResearchModel || sel.value || 'pro');
    var text = '';
    if (v === 'pro') text = '内置推理模型：分析最深入，耗时较长';
    else if (v === 'flash') text = '内置快速模型：速度快，适合快速结论';
    else if (v.indexOf(CUSTOM_MODEL_PREFIX) === 0) {
      var cm = findCustomModel(v.slice(CUSTOM_MODEL_PREFIX.length));
      text = cm ? ('第三方：' + (cm.providerLabel || cm.provider || '') + ' / ' + (cm.model || '')) : '第三方模型（已失效，请重新选择）';
    }
    if (hintEl) hintEl.textContent = text;
    // 深色主题适配
    var isDark = isDeepThinkDarkTheme();
    sel.style.background = isDark ? 'rgba(24,44,38,.92)' : 'rgba(255,255,255,.9)';
    sel.style.color = isDark ? '#d6ece5' : '#2f4b45';
    sel.style.borderColor = isDark ? 'rgba(140,196,158,.28)' : 'rgba(140,196,158,.34)';
    syncResearchOptionsSummary(panel);
  }

  function syncResearchModeUi(panel) {
    if (!panel) return;
    var isDark = isDeepThinkDarkTheme();
    var opts = panel.querySelectorAll('.dt-research-mode-opt');
    var activeHint = '';
    for (var i = 0; i < opts.length; i++) {
      var active = opts[i]._mode === S.dtResearchMode;
      if (active) activeHint = opts[i]._hint || opts[i].getAttribute('title') || '';
      opts[i].style.cssText = active
        ? 'border:0;padding:5px 13px;border-radius:9px;font-size:12px;cursor:pointer;background:linear-gradient(135deg,rgba(64,167,116,.95),rgba(82,182,160,.95));color:#08251a;font-weight:600;'
        : 'border:0;padding:5px 13px;border-radius:9px;font-size:12px;cursor:pointer;background:transparent;color:' + (isDark ? 'rgba(214,236,229,.92)' : 'rgba(66,95,85,.95)') + ';';
    }
    var hintEl = panel.querySelector('.dt-research-mode-hint');
    if (hintEl && activeHint) hintEl.textContent = activeHint;
    syncResearchOptionsSummary(panel);
  }

  function isDeepThinkDarkTheme() {
    try {
      var dtAttr = document.documentElement.getAttribute('data-theme') || '';
      return dtAttr.indexOf('dark') !== -1 || document.documentElement.classList.contains('dark');
    } catch (e) { return false; }
  }

  // ===== 历史研究回看 =====
  function toggleResearchHistoryPanel() {
    var panel = document.getElementById('panelDeepThink');
    if (!panel) return;
    if (panel.querySelector('.dt-research-history-panel')) { closeResearchHistoryPanel(); return; }
    openResearchHistoryPanel();
  }

  function openResearchHistoryPanel() {
    var panel = document.getElementById('panelDeepThink');
    if (!panel || panel.querySelector('.dt-research-history-panel')) return;
    var isDark = isDeepThinkDarkTheme();
    var wrap = el('div', { class: 'dt-research-history-panel', style: 'position:absolute;top:64px;right:16px;z-index:1200;width:min(420px,92vw);max-height:min(60vh,480px);overflow:auto;border:1px solid rgba(140,196,158,.3);border-radius:16px;background:' + (isDark ? 'rgba(20,42,36,.98)' : 'rgba(255,255,255,.98)') + ';box-shadow:0 18px 40px rgba(61,113,99,.18);padding:10px;' });
    var head = el('div', { style: 'display:flex;align-items:center;justify-content:space-between;padding:4px 6px 8px;font-size:13px;font-weight:700;color:' + (isDark ? 'rgba(224,241,235,.95)' : '#35544b') + ';' });
    head.appendChild(el('span', { text: '历史研究' }));
    var closeBtn = el('button', { type: 'button', text: '关闭', style: 'border:1px solid rgba(140,196,158,.32);border-radius:10px;background:rgba(255,255,255,.7);color:#46715f;font-size:11px;padding:3px 10px;cursor:pointer;' });
    closeBtn.addEventListener('click', closeResearchHistoryPanel);
    head.appendChild(closeBtn);
    wrap.appendChild(head);
    var body = el('div', { class: 'dt-research-history-body', text: '加载中...', style: 'padding:12px 8px;font-size:12px;color:' + (isDark ? 'rgba(180,206,198,.85)' : '#7a8f89') + ';text-align:center;' });
    wrap.appendChild(body);
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'false');
    wrap.setAttribute('aria-label', '历史研究');
    wrap.__focusReturnTarget = panel.querySelector('.dt-research-history-btn');
    wrap.addEventListener('keydown', function(event) {
      if (event.key === 'Escape') { event.preventDefault(); closeResearchHistoryPanel(); }
    });
    (panel.querySelector('.dt-page') || panel).appendChild(wrap);
    closeBtn.focus({ preventScroll: true });
    loadResearchHistoryList(body);
  }

  async function loadResearchHistoryList(bodyEl) {
    if (!bodyEl || !bodyEl.isConnected) return;
    var owner = window.currentUser || '', epoch = readAiAuthEpoch(), lifecycle = S.dtLifecycleId;
    var seq = bodyEl.__loadSeq = (bodyEl.__loadSeq || 0) + 1;
    function current() { return bodyEl.isConnected && seq === bodyEl.__loadSeq && lifecycle === S.dtLifecycleId &&
      owner === (window.currentUser || '') && epoch === readAiAuthEpoch(); }
    bodyEl.textContent = '加载中…'; bodyEl.setAttribute('aria-busy', 'true');
    try {
      var historyRequests = await Promise.allSettled([
        apiRequest('GET', '/research/history?limit=50', null, {timeoutMs:15000}),
        apiRequest('GET', '/research/checkpoints', null, {timeoutMs:15000})
      ]);
      var result = historyRequests[0].status === 'fulfilled' ? historyRequests[0].value : null;
      var checkpointResult = historyRequests[1].status === 'fulfilled' ? historyRequests[1].value : null;
      if (!current()) return;
      var data = result && result.data;
      var items = Array.isArray(data) ? data : (data && Array.isArray(data.items) ? data.items :
        (data && Array.isArray(data.records) ? data.records :
        (data && Array.isArray(data.data) ? data.data : null)));
      if (!result || !result.ok || !items) throw new Error('研究记录暂不可用');
      renderResearchHistoryList(bodyEl, items);
      bindResearchHistoryMore(bodyEl, data);
      var checkpoints = checkpointResult && checkpointResult.ok && checkpointResult.data && checkpointResult.data.records;
      if (Array.isArray(checkpoints)) renderResearchCheckpoints(bodyEl, checkpoints);
      else if (!checkpointResult || !checkpointResult.ok) bodyEl.prepend(el('div',{class:'ai-checkpoint-note',text:'研究断点暂时无法读取，可关闭后重试。'}));
    } catch (error) {
      if (!current()) return;
      bodyEl.textContent = '研究记录加载失败，原有记录仍保留';
      var retry = el('button', { type: 'button', text: '重试', class: 'ai-history-retry' });
      retry.addEventListener('click', function() { loadResearchHistoryList(bodyEl); });
      bodyEl.appendChild(retry);
    } finally { if (current()) bodyEl.removeAttribute('aria-busy'); }
  }

  function renderResearchCheckpoints(bodyEl, records) {
    if (!records.length) return;
    var section = el('section', {class:'ai-checkpoints', 'aria-label':'未完成的研究'});
    section.appendChild(el('h4', {text:'继续未完成的研究'}));
    section.appendChild(el('p', {class:'ai-checkpoint-note', text:'断点保留 7 天，复用已完成方向及资料；最多保留 8 项。网页研究支持恢复。'}));
    records.forEach(function(record) {
      var row = el('div', {class:'ai-checkpoint-row'});
      row.appendChild(el('div', {text:String(record.query || '未命名研究')}));
      row.appendChild(el('small', {text:'已完成 ' + record.completed + '/' + record.total + ' 个方向 · ' + (record.resumable ? '可继续' : '正在研究')}));
      var resume = el('button',{type:'button',class:'ai-history-retry',text:'继续研究'}); resume.disabled = !record.resumable;
      resume.addEventListener('click', async function() {
        resume.disabled = true;
        var resumeOwner = customModelIdentity(), resumeDraftNode = document.getElementById('dtInput'), resumeDraft = resumeDraftNode && resumeDraftNode.value;
        try {
          if (record.conversation_id && record.conversation_id !== S.dtConversationId) await window.__xtjAiAgent.openConversation(record.conversation_id,'deep_think');
          if (!customModelIdentityCurrent(resumeOwner)) return;
          if (record.conversation_id) { S.dtConversationId = record.conversation_id; S.dtDomConversationId = record.conversation_id; saveDtConvId(); }
          var resumedInput = document.getElementById('dtInput');
          if (resumeDraft && resumedInput && !resumedInput.value) resumedInput.value = resumeDraft;
          closeResearchHistoryPanel();
          await handleDeepThinkPageSend(record.query, null, {checkpointId:record.id, preserveDraft:true});
        } catch (_) { if (resume.isConnected) { resume.disabled = false; notify('恢复失败，请重试'); } }
      });
      var discard = el('button',{type:'button',class:'ai-history-retry',text:'删除断点'}); discard.disabled = !record.resumable;
      discard.addEventListener('click', async function() {
        discard.disabled = true;
        var result = await apiRequest('DELETE','/research/checkpoints/' + encodeURIComponent(record.id),null,{timeoutMs:15000});
        if (!bodyEl.isConnected) return;
        if (result && result.ok) { row.remove(); if (!section.querySelector('.ai-checkpoint-row')) section.remove(); }
        else { discard.disabled = false; notify('断点删除失败，请重试'); }
      });
      row.appendChild(resume); row.appendChild(discard); section.appendChild(row);
    });
    bodyEl.prepend(section);
  }

  function researchHistoryItems(data) {
    if (Array.isArray(data)) return data;
    if (data && Array.isArray(data.items)) return data.items;
    if (data && Array.isArray(data.records)) return data.records;
    if (data && Array.isArray(data.data)) return data.data;
    return null;
  }

  function appendResearchHistoryRows(bodyEl, items) {
    if (!bodyEl || !items || !items.length) return;
    var isDark = isDeepThinkDarkTheme();
    var more = bodyEl.querySelector('.dt-research-history-more');
    for (var hi = 0; hi < items.length; hi++) {
      (function(item) {
        var row = el('button', { type: 'button', class: 'dt-research-history-row', style: 'display:block;width:100%;text-align:left;border:1px solid rgba(140,196,158,.2);border-radius:12px;background:' + (isDark ? 'rgba(28,60,52,.75)' : 'rgba(248,252,250,.85)') + ';padding:9px 11px;margin-bottom:8px;cursor:pointer;font:inherit;' });
        var qText = String(item.query || '未命名研究');
        var tText = item.created_at ? fmtTime(item.created_at) : '';
        var absText = String(item.answer || '').slice(0, 60);
        row.appendChild(el('div', { text: qText, style: 'font-size:13px;font-weight:600;color:' + (isDark ? 'rgba(226,243,237,.95)' : '#2f4d44') + ';line-height:1.4;' }));
        row.appendChild(el('div', { text: (tText ? tText + ' · ' : '') + '摘要: ' + absText, style: 'font-size:11px;color:' + (isDark ? 'rgba(185,211,203,.8)' : '#7a918a') + ';margin-top:4px;line-height:1.5;' }));
        row.addEventListener('click', function() { showResearchHistoryItem(item); });
        if (more && more.parentNode === bodyEl) bodyEl.insertBefore(row, more);
        else bodyEl.appendChild(row);
      })(items[hi]);
    }
  }

  function bindResearchHistoryMore(bodyEl, data) {
    if (!bodyEl || !bodyEl.isConnected) return;
    bodyEl.querySelectorAll('.dt-research-history-more').forEach(function(node) { node.remove(); });
    var cursor = data && data.next_cursor ? String(data.next_cursor) : '';
    if (!data || data.has_more !== true || !cursor) return;
    var button = el('button', { type: 'button', class: 'ai-history-retry dt-research-history-more', text: '加载更早的研究' });
    var owner = window.currentUser || '', epoch = readAiAuthEpoch(), lifecycle = S.dtLifecycleId;
    function current() { var dtPanelEl = document.getElementById('panelDeepThink'); return button.isConnected && lifecycle === S.dtLifecycleId && owner === (window.currentUser || '') && epoch === readAiAuthEpoch() && !(dtPanelEl && dtPanelEl._dtClosed); }
    button.addEventListener('click', async function() {
      if (button.disabled || !current()) return;
      button.disabled = true;
      button.textContent = '加载中…';
      try {
        var result = await apiRequest('GET', '/research/history?limit=50&before=' + encodeURIComponent(cursor), null, { timeoutMs: 15000 });
        if (!current()) return;
        var page = result && result.data;
        var items = researchHistoryItems(page);
        if (!result || !result.ok || !items) {
          button.disabled = false;
          button.textContent = '加载失败，点击重试';
          return;
        }
        appendResearchHistoryRows(bodyEl, items);
        bindResearchHistoryMore(bodyEl, page);
      } catch (error) {
        if (current()) { button.disabled = false; button.textContent = '加载失败，点击重试'; }
      }
    });
    bodyEl.appendChild(button);
  }

  function renderResearchHistoryList(bodyEl, items) {
    if (!bodyEl || !bodyEl.isConnected) return;
    bodyEl.innerHTML = '';
    if (!items.length) {
      bodyEl.textContent = '暂无历史研究';
      return;
    }
    appendResearchHistoryRows(bodyEl, items);
  }

  function showResearchHistoryItem(item) {
    if (item.conversation_id) {
      closeResearchHistoryPanel();
      window.__xtjAiAgent.openConversation(item.conversation_id, 'deep_think')
        .catch(function() { notify('研究记录暂不可用，请重试'); });
      return;
    }
    var dtMessagesEl = document.getElementById('dtMessages');
    if (!dtMessagesEl) return;
    closeResearchHistoryPanel();
    var empty = dtMessagesEl.querySelector('.dt-empty');
    if (empty) { try { empty.remove(); } catch (e) {} }
    var card = buildDeepThinkProgressCard({ variant: 'research' });
    card.classList.add('dt-animate-in');
    dtMessagesEl.appendChild(card);
    scrollToBottom(dtMessagesEl, true);
    var label = '历史研究记录' + (item.query ? '：' + String(item.query).slice(0, 48) : '');
    renderTavilyResearchReport(card, item.answer, item.sources, null, label, item.mode || S.dtResearchMode);
    // ★ 定时器/动画泄漏修复：历史回看完成后显式清理 interval 与 canvas rAF，
    // 否则每次点击一条历史研究都会残留一个每秒空转的 setInterval + 常驻动画帧。
    try { if (card._cleanupTimer) card._cleanupTimer(); } catch (eCleanup) {}
    try { stopResearchCardAnimation(card); } catch (eAnim) {}
    try { card._done = true; } catch (e) {}
    scrollToBottom(dtMessagesEl, true);
  }

  function closeResearchHistoryPanel() {
    var panel = document.getElementById('panelDeepThink');
    if (!panel) return;
    var hp = panel.querySelector('.dt-research-history-panel');
    if (hp) {
      var target = hp.__focusReturnTarget;
      try { hp.remove(); } catch (e) {}
      if (target && target.isConnected) target.focus({ preventScroll: true });
    }
  }

  // ★ 2026-09-11 修复（深入研究"连接中断"根因之二）：
  //   深入研究流水线包含「Planner 拆解 → 3-5 个子智能体并行检索 → 查漏补缺 → Synthesizer 汇总」，
  //   其中末段 Synthesizer 以 thinking_mode:'high' 生成 16K 长报告，服务端为其预留了
  //   最长 10 分钟（total_timeout_ms: 600000）。原前端 idle 阈值仅 45 秒，
  //   在"子智能体检索完毕 → 汇总开始输出"的静默窗口（含模型深入研究）极容易被误判为超时，
  //   前端随即渲染「连接中断 / 超过 45 秒未收到新数据」。
  //   阈值放宽到 180 秒：既能容忍 high 思考期的长静默，又仍能在服务端真实挂死时
  //   及时收束（服务端 heartbeat 每 8s 一次，正常情况下该计时器根本不会触发）。
  var RESEARCH_IDLE_TIMEOUT_MS = 180000;

  // Tavily Deep Research SSE 调用
  //   resolve({ answer, sources, message_id }); reject(Error) — err.cancelled / err.tavilyTimeout / err.networkError / err.status
  function runTavilyResearch(query, onProgress, opts) {
    var requestIdentity = customModelIdentity();
    var requestConversationId = (opts && opts.conversationId) || S.dtConversationId;
    var requestResearchModel = (opts && opts.researchModel) || S.dtResearchModel || 'pro';
    // ★ 2026-08-05: 支持外部传入 controller（flow 的 S.deepThinkJob），
    //   否则 cancelDeepThink 的 abort 无法中断内部 fetch（取消链断裂）
    var controller = (opts && opts.controller) || new AbortController();
    var MAX_EVENT_SIZE = 2 * 1024 * 1024; // Complete answer + reasoning + bounded metadata.
    var settled = false;
    var idleTimer = null;
    var totalTimer = null;
    var timedOut = false;
    var content = '';
    var contentCapped = false;
    var sources = [];

    var resolveDone, rejectDone;
    var done = new Promise(function(res, rej) { resolveDone = res; rejectDone = rej; });

    function fail(err) {
      if (settled) return;
      settled = true;
      err.partialAnswer = content;
      err.partialSources = sources;
      if (idleTimer) { try { clearTimeout(idleTimer); } catch (e) {} idleTimer = null; }
      if (totalTimer) { clearTimeout(totalTimer); totalTimer = null; }
      try { controller.abort(); } catch (e) {}
      rejectDone(err);
    }
    function succeed(result) {
      if (settled) return;
      if (!customModelIdentityCurrent(requestIdentity)) { fail(Object.assign(new Error('账号已切换'), { code: 'identity_changed', cancelled: true })); return; }
      settled = true;
      if (idleTimer) { try { clearTimeout(idleTimer); } catch (e) {} idleTimer = null; }
      if (totalTimer) { clearTimeout(totalTimer); totalTimer = null; }
      resolveDone(result);
    }
    function resetIdle() {
      if (idleTimer) { try { clearTimeout(idleTimer); } catch (e) {} }
      idleTimer = setTimeout(function() {
        if (settled) return;
        timedOut = true;
        var te = new Error('研究超时（' + Math.round(RESEARCH_IDLE_TIMEOUT_MS / 1000) + ' 秒未收到数据）');
        te.tavilyTimeout = true;
        fail(te);
      }, RESEARCH_IDLE_TIMEOUT_MS);
    }

    // 取消支持: promise.cancel() 或外部直接 abort controller (如 cancelDeepThink)
    done.cancel = function() {
      if (settled) return;
      try { controller.abort('cancel'); } catch (e) {}
      var ce = new Error('已取消');
      ce.cancelled = true;
      fail(ce);
    };
    controller.signal.addEventListener('abort', function() {
      if (settled) return;
      if (controller._abortReason === 'timeout') {
        timedOut = true;
        var te2 = new Error('研究超时（' + Math.round(RESEARCH_IDLE_TIMEOUT_MS / 1000) + ' 秒未收到数据）');
        te2.tavilyTimeout = true;
        fail(te2);
        return;
      }
      var ce2 = new Error('已取消');
      ce2.cancelled = true;
      fail(ce2);
    });

    function handleEvent(evt, receivedAt) {
      if (settled) return;
      if (!customModelIdentityCurrent(requestIdentity)) { fail(Object.assign(new Error('账号已切换'), { code: 'identity_changed', cancelled: true })); return; }
      if (!evt || !evt.type) return;
      receivedAt = Number(receivedAt) || (typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now());
      if (evt.type === 'research_step') {
        var stepN = Math.max(0, Math.min(3, Number(evt.step != null ? evt.step : evt.phase) || 0));
        var toolN = evt.tool != null ? String(evt.tool) : (evt.name != null ? String(evt.name) : '');
        if (onProgress) {
          try { onProgress({ step: stepN, tool: toolN }); } catch (e) {}
        }
      } else if (evt.type === 'research_content') {
        var chunk = evt.content != null ? String(evt.content) : (evt.text != null ? String(evt.text) : '');
        // ★ 内容长度上限：与普通/深页正文 500k 上限对齐，防止异常流无限累积
        if (chunk) {
          if (!contentCapped && content.length >= AI_CONTENT_MAX_LEN) {
            contentCapped = true;
            notify('回复过长，已截断');
          }
          var room = AI_CONTENT_MAX_LEN - content.length;
          var accepted = room > 0 ? chunk.slice(0, room) : '';
          if (accepted) {
            content += accepted;
            if (onProgress) { try { onProgress({ content: accepted, receivedAt: receivedAt }); } catch (e) {} }
          }
        }
      } else if (evt.type === 'research_thinking') {
        if (onProgress && evt.chunk) onProgress({thinking:{role:evt.agent_role||'模型思考',chunk:String(evt.chunk)}, receivedAt:receivedAt});
      } else if (evt.type === 'research_sources') {
        var srcs = Array.isArray(evt.sources) ? evt.sources : (Array.isArray(evt.data) ? evt.data : []);
        if (srcs.length) sources = srcs;
        if (onProgress) { try { onProgress({ sources: sources }); } catch (e) {} }
      } else if (evt.type === 'research_stage') {
        if (onProgress) { try { onProgress({ stage: String(evt.stage || ''), message: evt.message != null ? String(evt.message) : '' }); } catch (e) {} }
      } else if (evt.type === 'research_activity') {
        if (onProgress) { try { onProgress({ activity: evt }); } catch (e) {} }
      } else if(evt.type==='research_board'){if(onProgress)onProgress({board:evt});
      } else if(evt.type==='research_document'){if(onProgress)onProgress({document:evt.document});
      } else if (evt.type === 'research_checkpoint') {
        if (onProgress) onProgress({checkpoint:evt.checkpoint_id, resumed:evt.resumed === true});
      } else if (evt.type === 'research_done') {
        if(Array.isArray(evt.sources))sources=evt.sources;
        var finalAnswer = typeof evt.answer === 'string' && evt.answer.trim() ? evt.answer : content;
        finalAnswer = String(finalAnswer || '').slice(0, AI_CONTENT_MAX_LEN);
        succeed({ answer: finalAnswer, sources: sources, message_id: evt.message_id || null,
          conversation_id: evt.conversation_id || requestConversationId,
          saved: evt.saved === true || (evt.saved !== false && !!evt.message_id),board:evt.board||null,documents:evt.documents||[],usage:evt.usage||null,quota:evt.quota||null });
      } else if (evt.type === 'error') {
        // ★ 2026-09-11：错误文案优先级修正。后端并发分支发的是
        //   { error: 'concurrent', code: 'concurrent', message: '请等待上一个研究请求完成' }，
        //   此前用 evt.error 作文案 → 用户直接看到英文码 "concurrent"。
        //   改为优先取可读的 message，其次 error；同时把错误码统一收敛到 ee.code。
        var ee = new Error(evt.message || evt.error || '研究失败');
        ee.tavilyError = true;
        // 额度/搜索不足时把 reason 带上，便于上层提示
        if (evt.code) ee.code = evt.code;
        else if (evt.error) ee.code = String(evt.error);
        if (evt.quota) ee.quota = evt.quota;
        if (typeof evt.retryable === 'boolean') ee.retryable = evt.retryable;
        fail(ee);
      }
      // heartbeat / 其他事件: 忽略
    }

    if (controller.signal.aborted) { done.cancel(); return done; }
    // The request must also be bounded while awaiting auth/headers and while
    // heartbeats keep arriving without a terminal report.
    resetIdle();
    totalTimer = setTimeout(function() {
      if (!settled) fail(Object.assign(new Error('研究用时过长，已停止'), { tavilyTimeout: true }));
    }, 10 * 60 * 1000);
    (async function() {
      try {
        var resp;
        try {
          // ★ 修复 S1：研究接口此前不带 Authorization 头（与全站其他 AI 请求不一致），
          // 后端若按 token 鉴权将 401，或产生鉴权模型不一致。改用统一鉴权 payload。
          var authPayload = await getUserAuthPayload({ forceNoToken: false });
          if (settled) return;
          if (!customModelIdentityCurrent(requestIdentity)) { fail(Object.assign(new Error('账号已切换'), { code: 'identity_changed', cancelled: true })); return; }
          var authHeaders = (authPayload && authPayload.headers) || {};
          resp = await aiFeatureFetch(API_BASE + '/research/stream', {
            method: 'POST',
            headers: authHeaders,
            credentials: 'include',
            body: JSON.stringify({
              query: String(query || ''),attachments:opts&&opts.attachments,web_search:opts&&opts.webSearch,network_mode:opts&&opts.networkMode,reuse_documents:true,
              checkpoint: true, checkpoint_id: opts && opts.checkpointId || undefined,
              client_request_id: opts && opts.requestId || undefined,
              model: (opts && opts.model) || 'pro',
              // ★ 2026-09-24 新增（课题④）：把用户在「模型」下拉里选定的模型传给后端。
              //   内置：'pro' | 'flash'；第三方：'custom:<uid>'（后端解密对应 api_key/base_url 调用）。
              research_model: String(requestResearchModel),
              mode: (opts && opts.mode) || 'hybrid',
              rewrite: (opts && typeof opts.rewrite === 'boolean') ? opts.rewrite : true,
              // ★ 优化：refresh=true 时后端跳过 24h 缓存重新研究（结果不满意重试）
              refresh: !!(opts && opts.refresh === true),
              // ★ 优化：研究通道沿用深页会话 ID，让多次研究归入同一会话、
              // 历史面板可按会话聚合（此前后端每次生成新 convId，上下文不延续）。
              conversation_id: requestConversationId || undefined
            }),
            signal: controller.signal
          });
        } catch (e) {
          if (settled) return;
          var ne = new Error('网络错误，无法连接研究服务');
          ne.networkError = true;
          fail(ne);
          return;
        }
        if (settled) return;
        if (!resp.ok) {
          var rawErr = '';
          try { rawErr = await resp.text(); } catch (e2) {}
          var detail = 'HTTP ' + resp.status;
          var ej = null;
          try {
            ej = JSON.parse(rawErr);
            if (ej && (ej.error || ej.detail)) detail = String(ej.error || ej.detail);
          } catch (e3) {}
          var he = new Error(detail);
          he.status = resp.status;
          if (ej && ej.code) he.code = ej.code;
          if (ej && typeof ej.retryable === 'boolean') he.retryable = ej.retryable;
          if (typeof window !== 'undefined' && typeof window.xtjObserveServiceResponse === 'function') window.xtjObserveServiceResponse(resp, ej);
          he.tavilyNotConfigured = /tavily[_-]?not[_-]?configured|not[_-]?configured/i.test(rawErr + ' ' + detail);
          fail(he);
          return;
        }
        if (!resp.body) {
          var be = new Error('AI 没有响应');
          be.networkError = true;
          fail(be);
          return;
        }

        var reader = resp.body.getReader();
        var decoder = new TextDecoder();
        var buffer = '';
        resetIdle();
        try {
          while (true) {
            var readResult;
            try {
              readResult = await reader.read();
            } catch (e) {
              // abort: cancel / timeout 已由 fail() 处理, 这里兜底
              if (!settled) {
                if (timedOut) { var te3 = new Error('研究超时（' + Math.round(RESEARCH_IDLE_TIMEOUT_MS / 1000) + ' 秒未收到数据）'); te3.tavilyTimeout = true; fail(te3); }
                else { var ae = new Error('研究已中断'); ae.networkError = true; fail(ae); }
              }
              break;
            }
            if (readResult.done) {
              if (buffer) {
                buffer += decoder.decode();
                var eofLines = buffer.split('\n');
                for (var ei = 0; ei < eofLines.length; ei++) {
                  var eLine = eofLines[ei].replace(/\r$/, '');
                  if (!eLine || eLine.startsWith(':') || !eLine.startsWith('data: ')) continue;
                  var eEventStr = eLine.slice(6);
                  if (eEventStr.length > MAX_EVENT_SIZE) continue;
                  var eEvtReceivedAt = typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now();
                  var eEvt;
                  try { eEvt = JSON.parse(eEventStr); } catch (ex) { continue; }
                  if (eEvt) handleEvent(eEvt, eEvtReceivedAt);
                  if (settled) break;
                }
              }
              buffer = '';
              break;
            }
            resetIdle();
            buffer += decoder.decode(readResult.value, { stream: true });
            var lines = buffer.split('\n');
            buffer = lines.pop() || '';
            // ★ 2026-09-13 修复（P-12）：单行有 MAX_EVENT_SIZE 上限，但残留在 buffer 里的
            //   「未闭合尾部」此前无上限。若上游持续发送不含换行的数据（异常实现或被中间人
            //   篡改的响应），buffer 会无界增长直至 OOM。这里设一个远大于任何合法事件的
            //   上限，超限即判定为流异常并中断，避免把内存交给不可信的输入。
            if (buffer.length > MAX_EVENT_SIZE * 2) {
              var _ovErr = new Error('数据流异常：单条事件超过上限，已中断');
              _ovErr.networkError = true;
              fail(_ovErr);
              break;
            }
            for (var li = 0; li < lines.length; li++) {
              var line = lines[li].replace(/\r$/, '');
              if (!line || line.startsWith(':')) continue;
              if (!line.startsWith('data: ')) continue;
              var eventStr = line.slice(6);
              if (eventStr.length > MAX_EVENT_SIZE) continue;
              var evtReceivedAt = typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now();
              var evt;
              try { evt = JSON.parse(eventStr); } catch (e) { continue; }
              if (!evt) continue;
              handleEvent(evt, evtReceivedAt);
              if (settled) break;
            }
            if (settled) break;
          }
        } finally {
          if (idleTimer) { try { clearTimeout(idleTimer); } catch (e) {} idleTimer = null; }
          try { if (settled) await reader.cancel(); } catch (eCancel) {}
          try { reader.releaseLock(); } catch (eLock) {}
        }
        if (!settled) {
          var fe = new Error('研究未完成：未收到完整结果');
          fe.networkError = true; fe.code = 'research_incomplete'; fail(fe);
        }
      } catch (err) {
        if (!settled) {
          var ue = new Error((err && err.message) || '研究异常');
          ue.networkError = true;
          fail(ue);
        }
      }
    })();

    return done;
  }

  // Tavily 深入研究完整流程: 研究卡状态机 + 报告/来源展示
  //   返回 'done' = 流程已终结(成功/取消/超时); 'fallback' = 回退到原有深入研究流程
  async function runTavilyResearchFlow(opts) {
    // ★ 方案B(全网深搜)：chatMode=true 时在普通对话里运行，复用同一研究流与卡片渲染，
    //   但不依赖深研页专属状态（S.dtConversationId / panelDeepThink / _dtCurrentReqId）。
    var chatMode = opts.chatMode === true;
    var flowIdentity = customModelIdentity();
    var flowLifecycle = chatMode ? (S.lifecycleId || 0) : S.dtLifecycleId;
    var flowConversationId = chatMode ? S.conversationId : S.dtConversationId;
    var flowReqId = function() { return chatMode ? S._currentReqId : S._dtCurrentReqId; };
    var flowAlive = function() {
      if (chatMode) {
        return document.getElementById('panelDeepThink') ? true : true; // 普通对话无深研页关闭态
      }
      var p = document.getElementById('panelDeepThink');
      return !(p && p._dtClosed);
    };
    var dtMessagesEl = opts.messagesEl;
    var text = opts.text;
    var originalUserText = opts.originalUserText;
    var fileData = opts.fileData;
    var reqId = opts.reqId;
    var progressCard = null;
    var controller = null;
    var startedAt = Date.now();
    var answer = '';
    var sources = [];
    var responding = false;
    var researchModel = opts.model || 'pro';
    var answerRenderer = null;

    function setStep(stepIdx) {
      if (!isResearchCard(progressCard)) return;
      if (stepIdx === 0) {
        setResearchCardState(progressCard, 'thinking', { statusText: AI_RESEARCH_THINKING_TEXTS[0], progress: 0.25 });
      } else if (stepIdx === 1) {
        setResearchCardState(progressCard, 'researching', { statusText: AI_RESEARCH_RESEARCH_TEXTS[0], progress: 0.5 });
      } else if (stepIdx === 2) {
        setResearchCardState(progressCard, 'researching', { statusText: AI_RESEARCH_RESEARCH_TEXTS[1], progress: 0.72 });
      }
      setResearchSteps(progressCard, stepIdx, stepIdx);
    }

    function renderResearchResult() {
      if (answerRenderer) {
        try { answerRenderer.finish(answer); } catch (_) {}
        answerRenderer = null;
      }
      renderTavilyResearchReport(progressCard, answer, sources, startedAt, undefined, researchModel);
    }

    // 三阶段状态展示 (新协议 research_stage 事件; 未知 stage 忽略, 保持原行为)
    // 同时写入「查看思考过程」日志，避免一直显示 0 步
    function handleResearchStage(stage, message) {
      if (!isResearchCard(progressCard)) return;
      var msg = message != null ? String(message) : '';
      progressCard._rcStage = String(stage || '');
      refreshResearchSheet(progressCard);
      if (stage === 'rewrite') {
        setResearchCardState(progressCard, 'thinking', {
          statusText: msg || '正在优化研究问题…',
          progress: 0.25,
          allowToggle: true
        });
        setResearchSteps(progressCard, 0, 0);
        appendResearchThinkingEntry(progressCard, '总指挥 · 拆解问题', msg || '正在理解并拆解研究任务…', { forceNew: true });
      } else if (stage === 'rewrite_done') {
        setResearchCardState(progressCard, 'thinking', {
          statusText: msg || '问题已优化，开始多智能体研究…',
          progress: 0.32,
          allowToggle: true
        });
        setResearchSteps(progressCard, 0, 0);
        appendResearchThinkingEntry(progressCard, '总指挥 · 任务规划', msg || '任务已拆解，准备派出研究小队…', { forceNew: true });
      } else if (stage === 'collect') {
        if (progressCard._researchState) progressCard._researchState.researchTick = 0;
        setResearchCardState(progressCard, 'researching', {
          statusText: msg || '多智能体并行研究中…',
          progress: 0.5,
          allowToggle: true
        });
        setResearchSteps(progressCard, 1, 1);
        appendResearchThinkingEntry(progressCard, '研究小队 · 并行调研', msg || '子智能体正在联网检索与整理材料…', { forceNew: true });
      } else if (stage === 'gapfill') {
        setResearchCardState(progressCard, 'researching', {
          statusText: msg || '发现信息缺口，正在补充查证…',
          progress: 0.68,
          allowToggle: true
        });
        setResearchSteps(progressCard, 2, 2);
        appendResearchThinkingEntry(progressCard, '总指挥 · 查漏补缺', msg || '正在对关键缺口做补充检索…', { forceNew: true });
      } else if (stage === 'synthesize') {
        responding = true;
        setResearchCardState(progressCard, 'responding', {
          durationMs: Date.now() - startedAt,
          expanded: true,
          allowToggle: true,
          progress: 0.96
        });
        var synthStatus = progressCard.querySelector('.ai-research-status');
        if (synthStatus) synthStatus.textContent = msg || '正在综合生成中文报告…';
        setResearchSteps(progressCard, 3, 3);
        appendResearchThinkingEntry(progressCard, '总指挥 · 生成报告', msg || '正在交叉验证材料并撰写研究报告…', { forceNew: true });
      } else if (stage === 'timeout') {
        // ★ 复查修复（R3）：后端整体墙钟超时会发 research_stage=timeout。
        //   旧实现只在思考日志里记一条，卡片状态仍停在“生成报告”，看起来像卡死。
        appendResearchThinkingEntry(progressCard, '研究进程 · 超时', msg || '研究用时过长，正在收束…', { forceNew: true });
        markResearchCardOutcome(progressCard, 'timeout', msg || '研究用时过长，本次研究已停止。');
      } else if (stage || msg) {
        // 未知 stage：仍记入思考日志，避免静默丢事件
        appendResearchThinkingEntry(
          progressCard,
          stage ? ('研究进程 · ' + stage) : '研究进程',
          msg || ('阶段：' + stage),
          { forceNew: true }
        );
      }
    }

    function handleResearchStepEvent(step, tool) {
      if (!isResearchCard(progressCard)) return;
      var toolName = tool ? String(tool) : '';
      var labels = ['拆解问题', '分析信息', '组织结构', '生成回答'];
      var idx = Math.max(0, Math.min(3, Number(step) || 0));
      var label = labels[idx] || ('步骤 ' + (idx + 1));
      appendResearchThinkingEntry(
        progressCard,
        '流程 · ' + label,
        toolName ? ('工具：' + toolName) : ('进入「' + label + '」阶段'),
        { forceNew: true }
      );
    }

    // Network packets may arrive together. Format their combined content once
    // per display frame, preserving the completed prefix and live node identity.
    function appendStreamChunk(chunk, receivedAt) {
      if(dtMessagesEl._newContentButton&&dtMessagesEl._aiFollow===false)dtMessagesEl._newContentButton.hidden=false;
      if (!chunk || !isResearchCard(progressCard) || flowReqId() !== reqId || !customModelIdentityCurrent(flowIdentity) || !progressCard.isConnected) return;
      var answerEl = progressCard.querySelector('.ai-think-answer');
      if (!answerEl) return;
      if (!answerRenderer) answerRenderer = createSmoothTextRenderer(answerEl, {
        channel: 'deep',
        onStreamMetrics: createAiStreamMetricsReporter('research-answer'),
        onRender: function() { scrollToBottom(dtMessagesEl, false); }
      });
      answerRenderer.append(chunk, receivedAt);
    }

    function removeTavilyCard() {
      if (!progressCard) return;
      if (answerRenderer) { try { answerRenderer.cancel(); } catch (_) {} answerRenderer = null; }
      try { if (progressCard._cleanupTimer) progressCard._cleanupTimer(); } catch (e) {}
      try { progressCard._done = true; } catch (e) {}
      try { if (progressCard._rcIntro) progressCard._rcIntro.remove(); } catch (e) {}
      try { progressCard.remove(); } catch (e) {}
      if (S.deepThinkProgressCard === progressCard) S.deepThinkProgressCard = null;
      if (controller && S.deepThinkJob === controller) S.deepThinkJob = null;
      if (controller && S._dtAbortController === controller) S._dtAbortController = null;
    }

    try {
      progressCard = buildDeepThinkProgressCard({
        variant: 'research',
        cancelFn: chatMode
          ? function() { try { if (controller) controller.abort('cancel'); } catch (_) {} S.currentStreamAborted = true; }
          : function() { cancelDeepThink(S.dtConversationId); },
        retryFn: chatMode
          ? function() { /* 全网深搜在当前对话重试：由上层发送链路处理 */ }
          : function() { handleDeepThinkPageSend(originalUserText, fileData); }
      });
      if (chatMode) progressCard._chatModeResearch = true;
      progressCard._usesRealProgress=true;progressCard.classList.add('dt-animate-in');updateResearchProgress(progressCard,0);progressCard._researchQuery=originalUserText;
      // 研究一开始就允许展开思考过程（不再锁死 0 步）
      if (progressCard._researchState) {
        progressCard._researchState.canToggle = true;
      }
      appendResearchThinkingEntry(progressCard, '研究启动', '已收到研究任务，正在连接多智能体流水线…', { forceNew: true });
      S.deepThinkProgressCard = progressCard;
      progressCard._rcIntro = buildResearchIntro();
      dtMessagesEl.appendChild(progressCard._rcIntro);
      dtMessagesEl.appendChild(progressCard);
      syncResearchRc(progressCard);
      scrollToBottom(dtMessagesEl, true);

      // Reuse the ordinary lifecycle so refresh owns its controller, send lock
      // and pause button. The previous report and current draft remain intact.
      progressCard._researchRefreshFn = function() {
        if (!progressCard.isConnected || !customModelIdentityCurrent(flowIdentity)) return Promise.resolve(false);
        if (chatMode) return Promise.resolve(false); // 普通对话的全网深搜不走深研页刷新
        if (S.dtConversationId !== flowConversationId || !flowAlive()) return Promise.resolve(false);
        return handleDeepThinkPageSend(originalUserText, fileData, { refresh: true, preserveDraft: true });
      };

      controller = new AbortController();
      // ★ 修复：Tavily 深页流程也走深页独立通道；chatMode 复用普通流的取消通道。
      S._dtAbortController = controller;
      S.deepThinkJob = controller;
      if (chatMode && S.abortController && S.abortController.signal) {
        // 让普通发送的 abortController 与深搜 controller 联动
        try { S.abortController.signal.addEventListener('abort', function(){ try { controller.abort('cancel'); } catch(_){} }, { once: true }); } catch (_) {}
      }
      S.currentStreamAborted = false;

      var researchPromise = runTavilyResearch(opts.attachments&&opts.attachments.length?(originalUserText||'请对照所有文件，逐项比较事实、数据、相同点、差异与矛盾，并给出带文件段落引用的结论。'):text, function(prog) {
        if (flowReqId() !== reqId) {
          try { if (researchPromise && researchPromise.cancel) researchPromise.cancel(); } catch (e) {}
          return;
        }
        if (!prog) return;
        if(prog.board){progressCard._researchBoard=prog.board;if(progressCard._researchState)progressCard._researchState.searchCount=Number(prog.board.search_calls)||0;}
        if (prog.activity) pushResearchActivity(progressCard, prog.activity);
        if(prog.document)appendResearchThinkingEntry(progressCard,'资料提取','['+prog.document.id+'] '+prog.document.name+' · '+(prog.document.status==='read'?'已读取':'未读出')+(prog.document.limitation?'：'+prog.document.limitation:''),{forceNew:true});
        if (prog.checkpoint) { progressCard.dataset.checkpointId = prog.checkpoint; }
        if (prog.thinking) appendResearchThinkingEntry(progressCard, prog.thinking.role, cleanReasoningText(prog.thinking.chunk), {stream:true, streamDelta:true, receivedAt:prog.receivedAt});
        if (prog.stage) handleResearchStage(prog.stage, prog.message);
        if (typeof prog.step === 'number') {
          setStep(prog.step);
          if (prog.tool) handleResearchStepEvent(prog.step, prog.tool);
        }
        if (prog.content) {
          answer += String(prog.content);
          appendStreamChunk(String(prog.content), prog.receivedAt);
          if (!responding) {
            responding = true;
            if (isResearchCard(progressCard)) {
              setResearchCardState(progressCard, 'responding', { durationMs: Date.now() - startedAt, expanded: true, allowToggle: true });
              setResearchSteps(progressCard, 3, 3);
              appendResearchThinkingEntry(progressCard, '总指挥 · 生成报告', '开始流式输出研究报告…', { forceNew: true });
            }
          }
        }
        if (prog.sources) { sources = prog.sources; setResearchCardSources(progressCard, sources); }
      }, { model: researchModel, researchModel: opts.researchModel, mode: opts.mode || 'hybrid', rewrite: opts.rewrite !== false, controller: controller, refresh: opts.refresh === true, requestId: reqId, conversationId: chatMode ? S.conversationId : undefined, checkpointId: opts.checkpointId,attachments:opts.attachments,webSearch:opts.webSearch,networkMode:opts.networkMode });
      var result = await researchPromise;
      if (flowReqId() !== reqId || !customModelIdentityCurrent(flowIdentity) || flowLifecycle !== (chatMode ? (S.lifecycleId || 0) : S.dtLifecycleId)) return 'done';
      answer = (result && result.answer) || '';
      sources = (result && Array.isArray(result.sources)) ? result.sources : sources;
      if(result&&result.board){progressCard._researchBoard=result.board;}
      progressCard._researchMessageId=result&&result.message_id;progressCard._researchDocuments=result&&result.documents||[];consumeAiAttachment(fileData);
      renderResearchResult();
      if (answer.trim() && progressCard.isConnected && !controller.signal.aborted && window.XTJHaptics) window.XTJHaptics.play('success');
      if (result && result.quota) applyQuota(result.quota);
      else { try { fetchAiQuota(true); } catch (_) {} }
      if (!chatMode && result && result.conversation_id && !S.dtConversationId) { S.dtConversationId = result.conversation_id; saveDtConvId(); }
      // ★ 复查修复（R4）：游客窗口内研究结果本就不落库（saved:false 属预期），
      //   报告已正常返回，不应再标红成 interrupted。只有登录用户保存失败才提示。
      if (result && result.saved === false && readUserName()) markResearchCardOutcome(progressCard, 'interrupted', '报告已生成，但聊天记录未保存，请复制保留后重试');
      return 'done';
    } catch (err) {
      if (!customModelIdentityCurrent(flowIdentity) || flowLifecycle !== (chatMode ? (S.lifecycleId || 0) : S.dtLifecycleId)) return 'done';
      if (err && err.partialAnswer) { answer = err.partialAnswer; sources = err.partialSources || sources; preserveResearchAnswer(progressCard, answer); }
      var errMsg = (err && err.message) || '研究失败';
      var cardState = (progressCard && progressCard._researchState) ? progressCard._researchState.state : null;
      if ((err && err.cancelled) || cardState === 'cancelled') {
        // 用户点击停止/取消: 卡片已由 cancelDeepThink 置为 cancelled；补刷服务端已扣减的额度
        setTimeout(function() { try { fetchAiQuota(true); } catch (_) {} }, 500);
        console.warn('[AI] Tavily research cancelled:', errMsg);
        return 'done';
      }
      if (err && err.tavilyTimeout) {
        setTimeout(function() { try { fetchAiQuota(true); } catch (_) {} }, 500);
        console.warn('[AI] Tavily research timeout:', errMsg);
        if (isResearchCard(progressCard) && cardState !== 'cancelled') {
          markResearchCardOutcome(progressCard, 'timeout', '超过 ' + Math.round(RESEARCH_IDLE_TIMEOUT_MS / 1000) + ' 秒未收到新数据，本次研究已停止。');
        }
        try { notify('研究超时，请重试'); } catch (e) {}
        return 'done';
      }
      // ★ 2026-09-11 修复（深入研究"连接中断"根因之三）：
      //   以下错误【回退到 deep think 也没有意义，反而会产生误导】：
      //   - concurrent：/api/agent/chat(deep_think) 与 /api/agent/research/stream 共用
      //     tryAcquireDeepResearch 并发闸门，回退过去必然再撞一次同一闸门；
      //   - 配额类（quota_exceeded / search_limit / rate_limited / daily_limit...）：
      //     换通道同样会被拦，且用户需要知道的是"额度/次数用完"而不是"连接中断"。
      //   此前这些错误统一 return 'fallback' → deep think 再次失败 →
      //   外层把最后一个错误渲染为「连接中断」，用户看到的文案与真实原因完全不符。
      //   现在直接终结在研究会话卡上，给出可执行的准确提示。
      var errCode = String((err && (err.code || err.error)) || '');
      var isConcurrent = errCode === 'concurrent' || errCode === 'ai_concurrent_limit' || /上一个(研究)?请求|请等待上一个|已有进行中的 AI 请求/.test(errMsg);
      var isQuota = /quota_exceeded|search_limit|rate_limited|daily_limit|hourly_limit|pro_required|insufficient|not_enough/i.test(errCode)
        || /次数已达上限|额度|开通 Pro|访问过于频繁|请求过于频繁/.test(errMsg) || (err && err.status === 429);
      if (isConcurrent || isQuota || /^task_(?:search_)?budget_/.test(errCode) || errCode==='network_disabled' || String(opts && opts.researchModel || '') === CUSTOM_MODEL_PREFIX + OPENROUTER_MODEL_UID || /^checkpoint_/.test(errCode) || errCode === 'research_incomplete' || errCode === 'research_timeout' || (progressCard && progressCard.dataset && progressCard.dataset.checkpointId) || (err && err.retryable === false) || answer) {
        console.warn('[AI] Tavily research 终结于不可回退错误:', errCode || errMsg);
        var terminalMsg = isConcurrent
          ? '上一个请求仍在进行中，请等它结束后重试'
          : (errMsg || '研究未完成，请重试');
        if (isResearchCard(progressCard) && cardState !== 'cancelled') {
          markResearchCardOutcome(progressCard, 'interrupted', terminalMsg);
        }
        try { notify(terminalMsg); } catch (eNotify) {}
        return 'done';
      }
      // tavily_not_configured / 网络错误 / 其他 SSE error → 回退到原有深入研究流程
      console.warn('[AI] Tavily research 失败，回退到深入研究流程:', errMsg, (err && err.status) ? ('HTTP ' + err.status) : '');
      removeTavilyCard();
      return 'fallback';
    } finally {
      if (answerRenderer) {
        if (progressCard && progressCard.isConnected) { try { answerRenderer.finish(answer); } catch (_) {} }
        else { try { answerRenderer.cancel(); } catch (_) {} }
        answerRenderer = null;
      }
    }
  }



  // ===================== 共享 SSE 处理循环 =====================
  // 由 handleDeepThinkPageSend 调用（深入研究页发送流程）
  async function processDeepThinkSSE(opts) {
    var reader = opts.reader;
    var controller = opts.controller;
    var progressCard = opts.progressCard;
    var reqId = opts.reqId;
    var aiNodeRef = opts.aiNodeRef;       // { value: null } 引用, 内部更新
    var aiContentRef = opts.aiContentRef;   // { value: '' }
    var finalMetaRef = opts.finalMetaRef;
    var finalModelRef = opts.finalModelRef;
    var finalThinkingModeRef = opts.finalThinkingModeRef;
    var answerRendererRef = opts.answerRendererRef;
    var contentRendererRef = opts.contentRendererRef;
    var answerStartedRef = opts.answerStartedRef;
    var doneReceivedRef = opts.doneReceivedRef;
    var evtHandledRef = opts.evtHandledRef;
    var streamConvIdRef = opts.streamConvIdRef;
    var abortedRef = opts.abortedRef;
    var messagesEl = opts.messagesEl;
    var scrollEl = opts.scrollEl || messagesEl;

    var decoder = new TextDecoder();
    var buffer = '';
    var timedOut = false;
    var contentTruncated = false;
    var MAX_EVENT_SIZE = 2 * 1024 * 1024;

    function safeRemoveProgressCard(removeNode) {
      if (!progressCard) return;
      if (isResearchCard(progressCard)) {
        try { if (progressCard._cleanupTimer) progressCard._cleanupTimer(); } catch (e) {}
        try { progressCard._done = true; } catch (e2) {}
        if (removeNode && progressCard.parentNode) {
          try { progressCard.remove(); } catch (e3) {}
        }
        return;
      }
      try { progressCard.classList.add('ai-progress-card-done'); } catch (e4) {}
      try { if (progressCard._cleanupTimer) progressCard._cleanupTimer(); } catch (e5) {}
      if (removeNode !== false) {
        try { progressCard.remove(); } catch (e6) {}
      }
      try { progressCard._done = true; } catch (e7) {}
    }

    function ensureThinkCardNode() {
      if (aiNodeRef.value) return aiNodeRef.value;
      if (isResearchCard(progressCard)) {
        aiNodeRef.value = progressCard;
        return aiNodeRef.value;
      }
      safeRemoveProgressCard();
      var node = el('div', { class: 'ai-think-card expanded generating' });
      node.innerHTML =
        '<div class="ai-think-header">' +
          '<span class="ai-think-title">思考中...</span>' +
          '<span class="ai-think-meta"></span>' +
          '<span class="ai-think-chevron">▾</span>' +
        '</div>' +
        '<div class="ai-think-body">' +
          '<details class="ai-think-thinking">' +
            '<summary><span>查看思考过程</span></summary>' +
            '<div class="ai-think-thinking-body"></div>' +
          '</details>' +
        '</div>' +
        '<div class="ai-think-answer"></div>' +
        '<div class="ai-msg-footer"></div>';
      var headerEl = node.querySelector('.ai-think-header');
      var chevronEl = node.querySelector('.ai-think-chevron');
      headerEl.addEventListener('click', function(e) {
        e.preventDefault();
        e.stopPropagation();
        var isCollapsed = node.classList.contains('collapsed');
        if (isCollapsed) {
          node.classList.remove('collapsed');
          node.classList.add('expanded');
          if (chevronEl) chevronEl.textContent = '▾';
        } else {
          node.classList.add('collapsed');
          node.classList.remove('expanded');
          if (chevronEl) chevronEl.textContent = '▸';
        }
      });
      messagesEl.appendChild(node);
      aiNodeRef.value = node;
      S.autoScrollPinned = true;
      scrollToBottom(scrollEl, true);
      return node;
    }

    function finishThinkCard(node, content, evt) {
      if (!node) return;
      if (isResearchCard(node) && node._researchState &&
          (node._researchState.state === 'timeout' || node._researchState.state === 'interrupted' || node._researchState.state === 'cancelled')) return;
      node.classList.remove('generating');
      node.classList.add('done');

      var searchCount = evt ? (evt.search_count || 0) : 0;
      var searchQuery = evt ? (evt.search_query || '') : '';
      var searchResults = evt && Array.isArray(evt.search_results) ? evt.search_results : null;
      var usage = evt && evt.usage ? evt.usage : null;
      var agentCount = evt && evt.agent_count ? evt.agent_count : 0;
      var thinkingLog = evt && Array.isArray(evt.thinking_log) && evt.thinking_log.length ? evt.thinking_log : (node._thinkingLog || []);
      if (!thinkingLog.length && evt && evt.reasoning) thinkingLog = [{agent_role:'模型思考',chunk:evt.reasoning}];
      var thinkDurationMs = evt && typeof evt.think_duration_ms === 'number' ? evt.think_duration_ms : 0;
      var finalThinkingMode = finalThinkingModeRef.value || 'max';
      var answerEl = node.querySelector('.ai-think-answer');
      var detailsEl = node.querySelector('.ai-think-thinking');
      var thinkLogBox = node.querySelector('.ai-think-thinking-body');
      var summaryTextEl = node.querySelector('.ai-thinking-summary-text') || node.querySelector('.ai-think-thinking summary span');

      function finalizeAnswer() {
        if (answerEl) setupBubbleCopy(answerEl, messagesEl);
        if (!isResearchCard(node)) {
          var titleEl2 = node.querySelector('.ai-think-title');
          if (titleEl2) titleEl2.textContent = '已思考';
        }
      }

      if (answerEl) {
        var contentForRender = content || '';
        if (answerRendererRef.value) {
          answerRendererRef.value.finish(contentForRender);
          answerRendererRef.value = null;
          finalizeAnswer();
        } else {
          if (contentRendererRef.value) { try { contentRendererRef.value.stop(); } catch (e8) {} }
          answerEl.innerHTML = '';
          contentRendererRef.value = createSmoothTextRenderer(answerEl, { channel: 'deep', minChunk: 8, maxChunk: 64, charsPerMs: 100, onStreamMetrics: createAiStreamMetricsReporter('deep-answer'), onDone: function() { finalizeAnswer(); } });
          contentRendererRef.value.append(contentForRender);
          contentRendererRef.value.finish(contentForRender);
          contentRendererRef.value = null;
        }
      }

      var mergedLog = [];
      for (var tli = 0; tli < thinkingLog.length; tli++) {
        var entryRaw = thinkingLog[tli];
        var lastMerged = mergedLog[mergedLog.length - 1];
        if (lastMerged && lastMerged.agent_role === (entryRaw.agent_role || 'AI') && lastMerged.round === (entryRaw.round || 0)) {
          lastMerged.chunk = (lastMerged.chunk || '') + (entryRaw.chunk || '');
        } else {
          mergedLog.push({ agent_role: entryRaw.agent_role || 'AI', chunk: entryRaw.chunk || '', round: entryRaw.round || 0 });
        }
      }

      if (detailsEl) detailsEl.style.display = mergedLog.length || (thinkLogBox && thinkLogBox.children.length) ? '' : 'none';
      if (thinkLogBox && mergedLog.length > 0) {
        thinkLogBox.innerHTML = '';
        mergedLog.forEach(function(entry) {
          var entEl = el('div', { class: 'ai-thought-entry' });
          var roundLabel = entry.round ? (' · 第' + entry.round + '轮') : '';
          entEl.innerHTML = '<div class="ai-thought-role">' + escapeHtml(entry.agent_role || 'AI') + escapeHtml(roundLabel) + '</div><div class="ai-thought-chunk"></div>';
          entEl.querySelector('.ai-thought-chunk').textContent = cleanReasoningText(String(entry.chunk || '').slice(0, 4000));
          thinkLogBox.appendChild(entEl);
        });
      }
      if (summaryTextEl) summaryTextEl.textContent = '查看思考过程 (' + (mergedLog.length || (thinkLogBox && thinkLogBox.children.length) || 0) + ' 步)';

      var footer = node.querySelector('.ai-msg-footer');
      if (footer) {
        footer.innerHTML = '';
        footer.appendChild(el('span', { class: 'ai-msg-time', text: fmtTime(new Date().toISOString()) }));
        footer.appendChild(el('span', { class: 'ai-msg-thinking-badge', text: finalThinkingMode + ' 思考' }));
        if (agentCount > 0) footer.appendChild(el('span', { class: 'ai-msg-agent-badge', text: agentCount + ' agent' }));
        if (searchCount > 0) footer.appendChild(el('span', { class: 'ai-msg-search-badge', text: '已研究 ' + searchCount + ' 个来源' }));
        if (usage || finalModelRef.value) {
          var usageLine = buildUsageLine(Object.assign({}, usage || {}, { model: finalModelRef.value, thinking_mode: finalThinkingMode, deep_think: true, agent_count: agentCount }));
          if (usageLine) footer.appendChild(el('span', { class: 'ai-msg-usage', text: usageLine }));
        }
      }

      if (searchResults && searchResults.length > 0 && searchQuery) {
        var refs = isResearchCard(node) ? ensureResearchCardRefs(node) : null;
        if (refs && refs.searchBox && refs.searchBox.parentNode) {
          try { refs.searchBox.parentNode.removeChild(refs.searchBox); } catch (e9) {}
          refs.searchBox = null;
        }
        var searchBox = document.createElement('div');
        searchBox.className = 'ai-search-supplement';
        var searchHtml = '研究来源: <strong>' + escapeHtml(searchQuery) + '</strong> (' + searchResults.length + ' 条结果)<br>';
        searchResults.slice(0, 5).forEach(function(sr, si) {
          var safeSrUrl = safeSearchUrl(sr.url);
          if (safeSrUrl) searchHtml += '<a class="ai-search-detail-title" href="' + escapeHtml(safeSrUrl) + '" target="_blank" rel="noopener">[' + (si + 1) + '] ' + escapeHtml(sr.title || safeSrUrl) + '</a><br>';
        });
        if (searchResults.length > 5) searchHtml += '<span style="font-size:10px;color:#999">... 还有 ' + (searchResults.length - 5) + ' 条来源</span>';
        searchBox.innerHTML = searchHtml;
        var thinkBody = node.querySelector('.ai-think-body');
        if (thinkBody) {
          if (answerEl) thinkBody.insertBefore(searchBox, answerEl);
          else thinkBody.appendChild(searchBox);
        }
        if (refs) refs.searchBox = searchBox;
      }

      if (isResearchCard(node)) {
        node._researchState.durationMs = thinkDurationMs || node._researchState.elapsedMs || 0;
        node._researchState.agentCount = agentCount;
        node._researchState.searchCount = searchCount;
        setResearchCardState(node, 'done', {
          durationMs: node._researchState.durationMs,
          agentCount: agentCount,
          searchCount: searchCount,
          expanded: false
        });
        return;
      }

      var titleEl = node.querySelector('.ai-think-title');
      var metaEl = node.querySelector('.ai-think-meta');
      if (titleEl) titleEl.textContent = thinkingElapsedLabel(thinkDurationMs, '思考过程');
      if (metaEl) metaEl.textContent = '';
      if (node.classList.contains('collapsed')) {
        node.classList.remove('collapsed');
        node.classList.add('expanded');
      }
    }

    var _lastDataTime = Date.now();
    var _idleCheckTimer = setInterval(function() {
      if (Date.now() - _lastDataTime > 45000) {
        timedOut = true;
        if (isResearchCard(progressCard)) {
          markResearchCardOutcome(progressCard, 'timeout', '\u8d85\u8fc7 45 \u79d2\u672a\u6536\u5230\u65b0\u6570\u636e\uff0c\u672c\u6b21\u7814\u7a76\u5df2\u505c\u6b62\u3002');
        }
        cancelAiStreamReader(reader);
        if (abortedRef) abortedRef.value = true;
      }
    }, 5000);
    function _resetIdle() { _lastDataTime = Date.now(); }

    // SSE 事件处理函数
    async function _handleSseEvent(evt, receivedAt) {
      if (S._dtCurrentReqId !== reqId) { if (abortedRef) abortedRef.value = true; return; }
        var eventReceivedAt = Number(receivedAt) || (typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now());

        // Custom providers use the regular content/reasoning protocol. Route
        // it through the same live report renderer as native research.
        if (evt.type === 'reasoning') return _handleSseEvent({type:'thinking_chunk', chunk:evt.text || evt.reasoning || '', agent_role:'模型思考'}, eventReceivedAt);
        if (evt.type === 'content') return _handleSseEvent({type:'answer_chunk',chunk:evt.text || ''}, eventReceivedAt);
        if (evt.type === 'meta') {
          if (streamConvIdRef) streamConvIdRef.value = evt.conversation_id;
          return;
        }
        if (evt.type === 'heartbeat' || evt.type === 'deep_think_stage' || evt.type === 'deep_think_planned' || evt.type === 'deep_think_tool' || evt.type === 'deep_think_init') {
          updateDeepThinkProgressCard(progressCard, evt);
          return;
        }
        if (evt.type === 'thinking_chunk') {
          if (!aiNodeRef.value) ensureThinkCardNode();
          if (evt.chunk) {
            updateDeepThinkProgressCard(progressCard, evt, eventReceivedAt);
            var thinkBody = aiNodeRef.value.querySelector('.ai-think-thinking-body');
            var detailsEl = aiNodeRef.value.querySelector('.ai-think-thinking');
            var summaryEl = aiNodeRef.value.querySelector('.ai-thinking-summary-text') || aiNodeRef.value.querySelector('.ai-think-thinking summary span:last-child');
            if (thinkBody) {
              var roleLabel = evt.agent_role || 'AI 智能体';
              var chunkText = String(evt.chunk).slice(0, 4000);
              var lastEntry = thinkBody.lastElementChild;
              if (lastEntry && lastEntry._role === roleLabel) {
                var lc = lastEntry.querySelector('.ai-thought-chunk');
                if (lc) appendStreamThoughtDelta(lc, cleanReasoningText(chunkText), eventReceivedAt);
              } else {
                var entry = document.createElement('div');
                entry.className = 'ai-thought-entry'; entry._role = roleLabel;
                entry.innerHTML = '<div class="ai-thought-role">' + escapeHtml(roleLabel) + '</div><div class="ai-thought-chunk"></div>';
                thinkBody.appendChild(entry);
                appendStreamThoughtDelta(entry.querySelector('.ai-thought-chunk'), cleanReasoningText(chunkText), eventReceivedAt);
              }
              scheduleThoughtScrollBottom(thinkBody);
              while (thinkBody.children.length > 80) thinkBody.removeChild(thinkBody.firstChild);
            }
            if (summaryEl) summaryEl.textContent = '查看思考过程 (' + (thinkBody ? thinkBody.children.length : 0) + ' 步)';
            if (isResearchCard(aiNodeRef.value)) {
              aiNodeRef.value._researchState.persistExpanded = !aiNodeRef.value._researchState.userPinnedClosed;
              setResearchDisclosure(aiNodeRef.value, aiNodeRef.value._researchState.persistExpanded);
            } else if (detailsEl && !detailsEl.open) detailsEl.open = true;
            var tTitle = aiNodeRef.value.querySelector('.ai-think-title');
            if (tTitle && !isResearchCard(aiNodeRef.value)) tTitle.textContent = '思考中...';
          }
          scrollToBottom(scrollEl, false);
          return;
        }
        if (evt.type === 'answer_chunk') {
          if (!evt.chunk) return;
          if (!aiNodeRef.value) ensureThinkCardNode();
          if (!answerStartedRef.value) {
            answerStartedRef.value = true;
            if (typeof opts.onAnswerStart === 'function') {
              try { opts.onAnswerStart(aiNodeRef.value, evt); } catch (e0) {}
            }
            var tT = aiNodeRef.value.querySelector('.ai-think-title');
            if (tT && !isResearchCard(aiNodeRef.value)) tT.textContent = '回答中...';
          }
          var aEl = aiNodeRef.value.querySelector('.ai-think-answer');
          if (aEl && !answerRendererRef.value) {
            aEl.innerHTML = '';
            answerRendererRef.value = createSmoothTextRenderer(aEl, { channel: 'deep', minChunk: 8, maxChunk: 64, charsPerMs: 0.14, plainStream: false, onStreamMetrics: createAiStreamMetricsReporter('deep-answer') });
          }
          if (!contentTruncated && aiContentRef.value.length >= AI_CONTENT_MAX_LEN) {
            contentTruncated = true;
            notify('回复过长，已截断');
          }
          var room = AI_CONTENT_MAX_LEN - aiContentRef.value.length;
          var accepted = room > 0 ? String(evt.chunk).slice(0, room) : '';
          aiContentRef.value += accepted;
          if (answerRendererRef.value && accepted) answerRendererRef.value.append(accepted, eventReceivedAt);
          scrollToBottom(scrollEl, false);
          return;
        }
        if (evt.type === 'error') {
          if (isResearchCard(progressCard)) {
            safeRemoveProgressCard(false);
            if (!aiNodeRef.value) ensureThinkCardNode();
            preserveResearchAnswer(progressCard, aiContentRef.value);
            markResearchCardOutcome(progressCard, 'interrupted', evt.error || '研究失败，请重试');
          } else {
            safeRemoveProgressCard();
          }
          if (aiContentRef.value && !isResearchCard(progressCard)) {
            ensureThinkCardNode();
            aiNodeRef.value.appendChild(el('div', { class: 'ai-error-note' }, evt.error || 'AI 调用失败'));
            finishThinkCard(aiNodeRef.value, aiContentRef.value, evt);
            // ★ 修复：已保留并渲染部分回答，标记 evtHandled 防止外层
            // `S._currentReqId !== reqId || ab.value` 分支把节点删除（回答闪现后消失）
            if (evtHandledRef) evtHandledRef.value = true;
          } else {
            notify(evt.error || 'AI 调用失败');
            if (!isResearchCard(progressCard) && opts.onErrorNoContent) opts.onErrorNoContent();
          }
          if (opts.onResetSending) opts.onResetSending();
          cancelAiStreamReader(reader);
          if (abortedRef) abortedRef.value = true;
          if (doneReceivedRef) doneReceivedRef.value = true;
          // ★ 2026-09-24 修复：error 分支提前 return 后，循环尾守卫（doneReceived 已置位）
          //   会跳过 clearInterval —— 看门狗每 5s 继续运行并把已收尾的卡片反复翻转。
          try { clearInterval(_idleCheckTimer); } catch (e) {}
          return;
        }
        if (evt.type === 'done') {
          safeRemoveProgressCard(isResearchCard(progressCard) ? false : undefined);
          // The caller owns the deep-page lock and releases it after all final
          // rendering is complete. Do not mutate the normal-chat lock here.
          if (progressCard) { try { progressCard._done = true; } catch (e) {} }
          try {
            finalModelRef.value = evt.model || DEFAULT_AI_MODEL;
            finalThinkingModeRef.value = evt.thinking_mode || opts.defaultThinkingMode || 'max';
            aiContentRef.value = evt.sanitized_content || evt.content || '';
            if (finalMetaRef) finalMetaRef.value = evt;
          } catch (e) {}
          if (!aiNodeRef.value) ensureThinkCardNode();
          if (!aiContentRef.value || !String(aiContentRef.value).trim()) aiContentRef.value = 'AI 只返回了思考过程，没有生成正文回复。';
          // ★ 修复：必须先 finish 再 reset。resetActiveRenderersByChannel('deep') 会对
          // deep 通道渲染器调用 cancel()（清空 DOM、置 targetEl=null），若先执行，
          // 后续 finishThinkCard 里 answerRenderer.finish() 因已取消而空操作，
          // 已流式渲染的最终答案会被清空且不再重绘（答案区空白）。
          clearInterval(_idleCheckTimer);
          var answerTarget = aiNodeRef.value && aiNodeRef.value.querySelector('.ai-think-answer');
          if (answerTarget && !answerRendererRef.value) answerRendererRef.value = createSmoothTextRenderer(answerTarget, { channel: 'deep', onStreamMetrics: createAiStreamMetricsReporter('deep-answer') });
          if (answerRendererRef.value) {
            var deepDrained = await answerRendererRef.value.drain(aiContentRef.value, controller.signal);
            if (!deepDrained || S._dtCurrentReqId !== reqId || controller.signal.aborted || aiNodeRef.value.isConnected === false) return;
          }
          finishThinkCard(aiNodeRef.value, aiContentRef.value, evt);
          if (evt.complete === true && String(evt.sanitized_content || evt.content || '').trim() && window.XTJHaptics) window.XTJHaptics.play('success');
          // ★ 复查修复（R4）：游客窗口内回复不落库，saved:false 是预期，不提示“未保存”。
          if (evt.saved === false && readUserName() && aiNodeRef.value) {
            var unsavedNote = el('div', { class: 'ai-error-note', text: '回答已生成，但聊天记录未保存，请复制保留后重试' });
            aiNodeRef.value.appendChild(unsavedNote);
          }
          resetActiveRenderersByChannel('deep');
          if (typeof opts.onSuccess === 'function') { try { opts.onSuccess(evt); } catch (eSuccess) {} }
          if (doneReceivedRef) doneReceivedRef.value = true;
          if (evtHandledRef) evtHandledRef.value = true;
          try { clearInterval(_idleCheckTimer); } catch (e) {}
          return;
        }
    }

    while (true) {
      if (S._dtCurrentReqId !== reqId || controller.signal.aborted || (abortedRef && abortedRef.value)) {
        if (abortedRef) abortedRef.value = true;
        // 120s 绝对超时中止：标记 timedOut，让循环后的兜底逻辑统一收尾
        if (controller && controller.signal.aborted && controller._abortReason === 'timeout') {
          timedOut = true;
          if (isResearchCard(progressCard) && progressCard._researchState.state !== 'cancelled') {
            markResearchCardOutcome(progressCard, 'timeout', '思考超时，请重试');
          }
        }
        cancelAiStreamReader(reader);
        break;
      }
      var readResult;
      try { readResult = await reader.read(); } catch (e) {
        // 120s 绝对超时中止（reader.read() 被 abort 拒绝）：标记 timedOut 并给研究卡打超时状态
        if (controller && controller.signal.aborted && controller._abortReason === 'timeout') {
          timedOut = true;
          if (isResearchCard(progressCard) && progressCard._researchState.state !== 'cancelled') {
            markResearchCardOutcome(progressCard, 'timeout', '思考超时，请重试');
          }
        } else if (!timedOut && isResearchCard(progressCard) && progressCard._researchState.state !== 'cancelled') {
          markResearchCardOutcome(progressCard, 'interrupted', '\u672c\u6b21\u6df1\u5ea6\u7814\u7a76\u4e2d\u65ad\u3002');
        }
        break;
      }
      if (readResult.done) {
        // ★ EOF: flush TextDecoder 剩余 buffer
        if (buffer) {
          buffer += decoder.decode();
          var eofLines = buffer.split('\n');
          for (var ei = 0; ei < eofLines.length; ei++) {
            var eLine = eofLines[ei];
            // 支持 CRLF
            eLine = eLine.replace(/\r$/, '');
            if (!eLine || eLine.startsWith(':')) continue;
            if (eLine.startsWith('data: ')) {
              var eEventStr = eLine.slice(6);
              if (eEventStr.length > MAX_EVENT_SIZE) continue;
              var eEvtReceivedAt = typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now();
              var eEvt;
              try { eEvt = JSON.parse(eEventStr); } catch (ex) { continue; }
              if (eEvt) await _handleSseEvent(eEvt, eEvtReceivedAt);
            }
          }
          buffer = '';
        }
        break;
      }
      _resetIdle();
      buffer += decoder.decode(readResult.value, { stream: true });
      var lines = buffer.split('\n');
      buffer = lines.pop() || '';
      // ★ 2026-09-13 修复（P-12）：与深研流同样加残留下限，防无换行长数据撑爆内存
      if (buffer.length > MAX_EVENT_SIZE * 2) {
        if (!abortedRef || !abortedRef.value) {
          try { controller.abort(new Error('数据流异常：单条事件超过上限')); } catch (_oe) {}
        }
        break;
      }

      for (var li = 0; li < lines.length; li++) {
        var line = lines[li];
        // 支持 CRLF
        line = line.replace(/\r$/, '');
        // 忽略空行和注释行（heartbeat comments）
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data: ')) continue;
        var eventStr = line.slice(6);
        // 大小限制
        if (eventStr.length > MAX_EVENT_SIZE) continue;
        var evtReceivedAt = typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now();
        var evt;
        try { evt = JSON.parse(eventStr); } catch (e) {
          // Malformed JSON - 跳过，不阻塞其他事件
          continue;
        }
        if (!evt) continue;
        await _handleSseEvent(evt, evtReceivedAt);
      }

      // ★ 修复：这两处必须 break 而非 return —— return 会跳过循环后的
      //   clearInterval(_idleCheckTimer)，泄漏看门狗定时器；用户取消研究 45 秒后，
      //   泄漏的定时器还会把已置为 cancelled 的卡片覆写成「连接超时」。
      if (doneReceivedRef && doneReceivedRef.value) break;
      if (abortedRef && abortedRef.value) break;
    }
    // H-25: 45s 无数据超时 / 120s 绝对超时 — 清理卡片、复位状态并提示，避免永久"处理中"
    // research 卡片的超时由调用方（sseResult.timedOut）专门处理，这里跳过
    if (timedOut && !isResearchCard(progressCard)) {
      var timeoutMsg = (controller && controller._abortReason === 'timeout')
        ? '思考超时（120 秒未完成），请重试'
        : 'AI 响应超时（45 秒未收到数据），请重试';
      safeRemoveProgressCard();
      if (aiContentRef.value) {
        ensureThinkCardNode();
        if (aiNodeRef.value) {
          aiNodeRef.value.appendChild(el('div', { class: 'ai-error-note' }, timeoutMsg));
        }
        finishThinkCard(aiNodeRef.value, aiContentRef.value, null);
        // 已保留并渲染部分内容，标记 evtHandled 防止外层分支删除节点
        if (evtHandledRef) evtHandledRef.value = true;
      } else {
        if (aiNodeRef.value) { try { aiNodeRef.value.remove(); } catch (e) {} }
        aiNodeRef.value = null;
      }
      if (opts.onResetSending) { try { opts.onResetSending(); } catch (e) {} }
      notify(timeoutMsg);
      try { clearInterval(_idleCheckTimer); } catch (e) {}
      return;
    }
    try { clearInterval(_idleCheckTimer); } catch (e) {}
    return {
      aborted: abortedRef ? abortedRef.value : false,
      timedOut: timedOut,
      aiContent: aiContentRef.value,
      doneReceived: doneReceivedRef ? doneReceivedRef.value : false,
      evtHandled: evtHandledRef ? evtHandledRef.value : false
    };
  }

  // ★ 清理（死代码）：此处原有 handleSendDeepThink(text, input, sendBtn, messagesEl)，
  //   是「深入研究模式发送」的旧版独立流程。经全仓检索，该函数**无任何调用点**
  //   （深入研究发送已由 handleDeepThinkPageSend 走 /api/agent/chat + processDeepThinkSSE 承接）。
  //   且其内部 ensureThinkCardNode() 引用的 `aiNodeRef` 从未在函数作用域内声明
  //   （aiNodeRef 仅作为 opts 字段传入 processDeepThinkSSE，并非本函数的局部变量），
  //   一旦被调用即 ReferenceError。为消除误用面一并删除。
  //
  //   processDeepThinkSSE 保留 —— 它是活代码，被 handleDeepThinkPageSend 正常调用。

  // ===================== 深入研究页 =====================

  function resetDeepThinkPageEmpty() {
    S.dtHistoryPageData = null;
    var msgs = document.getElementById('dtMessages');
    if (!msgs) return;
    msgs.innerHTML = '';
    msgs.appendChild(el('div', { class: 'dt-empty' }, [
      (function () { var icon = el('div', { class: 'dt-empty-icon', 'aria-hidden': 'true' }); icon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9.2V5.6c0-.5.6-.8 1-.4l2.7 2.4a8.2 8.2 0 0 1 6.6 0L18 5.2c.4-.4 1-.1 1 .4v3.6c.7 1.1 1 2.3 1 3.6 0 4-3.6 6.6-8 6.6s-8-2.6-8-6.6c0-1.3.3-2.5 1-3.6Z"/><path d="M9.2 13.4h.01M14.8 13.4h.01" stroke-width="2.4"/><path d="M10.6 16.2c.9.6 1.9.6 2.8 0"/></svg>'; return icon; })(),
      el('div', { class: 'dt-empty-title', text: '深入研究' }),
      el('div', { class: 'dt-empty-desc', text: '输入复杂问题，AI 会调用多阶段分析、检索和整理流程来生成回答。' })
    ]));
  }

  var secondaryPageOwners = {};

  // ★ 第二轮修复（点-4）：open 时把面板元素传给 XTJSecondaryPageState，
  //   否则 owner 没有 domRef，cleanStaleOwners 永远无法回收；一旦某条
  //   关闭路径漏调 close，body 的 overflow:hidden + touch-action:none
  //   锁就永久不释放（页面滚不动）。各调用点都在调 open 之前已把面板
  //   的 hidden 摘掉、aria-hidden 置 false，所以 open 内那次 reconcile
  //   不会误回收；面板之后被隐藏/断开又没人 close 时，下次 reconcile
  //   会把它当 stale owner 清掉、把锁放开。
  var SECONDARY_PAGE_PANELS = { 'ai-chat': 'panelAiChat', 'deep-think': 'panelDeepThink', 'site-search': 'aiSiteSearchPanel' };
  function updateSecondaryPageState(open, owner) {
    owner = owner || 'deep-think';
    try {
      if (window.XTJSecondaryPageState) {
        if (open && !secondaryPageOwners[owner]) {
          var ownerEl = null;
          try { ownerEl = document.getElementById(SECONDARY_PAGE_PANELS[owner] || ''); } catch (eEl) {}
          window.XTJSecondaryPageState.open(owner, ownerEl);
          secondaryPageOwners[owner] = true;
        } else if (!open && secondaryPageOwners[owner]) {
          window.XTJSecondaryPageState.close(owner);
          delete secondaryPageOwners[owner];
        }
      } else if (window.restoreMainNavigationState) {
        window.restoreMainNavigationState();
      }
    } catch (e) {}
  }

  function saveDtConvId() {
    try {
      if (S.dtConversationId) scopedStorageSet(DT_CONV_KEY, S.dtConversationId);
      else localStorage.removeItem(DT_CONV_KEY + '__' + aiStorageScopeName());
      localStorage.removeItem(DT_CONV_KEY);
    } catch (e) {}
  }

  function buildDeepThinkHistoryFragment(messages, msgs) {
    var fragment = document.createDocumentFragment();
    messages.forEach(function(msg) {
      if (msg.id && Array.from(msgs.querySelectorAll('[data-ai-history-id]')).some(function(node) { return node.dataset.aiHistoryId === String(msg.id); })) return;
      if (msg.is_research && msg.research_query) {
        var queryNode = el('div', { class: 'dt-msg user' });
        queryNode.appendChild(el('div', { class: 'dt-msg-label', text: '你' }));
        queryNode.appendChild(el('div', { class: 'dt-msg-content', text: msg.research_query }));
        fragment.appendChild(queryNode);
      }
      var node;
      if (msg.role === 'user') {
        node = el('div', { class: 'dt-msg user' });
        node.appendChild(el('div', { class: 'dt-msg-label', text: '你' }));
        var content = el('div', { class: 'dt-msg-content' });
        var historyContent = msg.content || '';
        (Array.isArray(msg.vision_urls) ? msg.vision_urls : []).forEach(function(url) {
          if (/^data:image\/[a-z0-9.+-]+;base64,[a-zA-Z0-9+/=\s]+$/i.test(String(url)) && historyContent.indexOf(url) < 0) historyContent += '\n![历史图片](' + url + ')';
        });
        content.innerHTML = renderMarkdown(historyContent);
        node.appendChild(content);
      } else if (msg.role === 'assistant') node = buildThinkCardFromHistory(msg, msgs, true);
      if (node) {
        if(msg.is_research){node._researchBoard=msg.research_board;node._researchDocuments=msg.documents||[];node._researchQuery=msg.research_query;node._researchCreatedAt=msg.created_at;if(msg.id)node.dataset.aiHistoryId=String(msg.id);renderTavilyResearchReport(node,msg.content,msg.research_sources,null,'历史研究记录');}
        if (msg.id) node.dataset.aiHistoryId = String(msg.id);
        fragment.appendChild(node);
      }
    });
    return fragment;
  }

  function deepThinkHistoryCursor(data) {
    if (!data) return '';
    if (data.next_cursor) return String(data.next_cursor);
    if (data.oldest_id && data.oldest) return JSON.stringify({ at: data.oldest, id: data.oldest_id });
    if (data.oldest) return String(data.oldest);
    return '';
  }

  function bindDeepThinkHistoryPagination(msgs, data) {
    var cid = S.dtConversationId, identity = customModelIdentity(), lifecycle = S.dtLifecycleId;
    S.dtHistoryPageData = { cid: cid, identity: identity, data: data };
    msgs.querySelectorAll('.dt-history-more').forEach(function(node) { node.remove(); });
    var cursor = deepThinkHistoryCursor(data);
    if (!data || !data.has_more || !cursor) return;
    var button = el('button', { type: 'button', class: 'ai-history-retry dt-history-more', text: '加载更早的研究记录' });
    function current() { return button.isConnected && customModelIdentityCurrent(identity) && lifecycle === S.dtLifecycleId && cid === S.dtConversationId && !document.getElementById('panelDeepThink')._dtClosed; }
    button.addEventListener('click', async function() {
      if (button.disabled || !current()) return;
      button.disabled = true; button.textContent = '加载中…';
      try {
        var result = await apiRequest('GET', '/chat/history?conversation_id=' + encodeURIComponent(cid) + '&limit=30&mode=deep_think&before=' + encodeURIComponent(cursor), null, { timeoutMs: 15000 });
        if (!current()) return;
        if (!result || !result.ok || !result.data || !Array.isArray(result.data.messages)) {
          button.textContent = describeError(result, '加载失败，点击重试');
          button.disabled = !!(result && result.retryable === false); return;
        }
        var previousHeight = msgs.scrollHeight;
        button.remove();
        msgs.prepend(buildDeepThinkHistoryFragment(result.data.messages, msgs));
        bindDeepThinkHistoryPagination(msgs, result.data);
        msgs.scrollTop += Math.max(0, msgs.scrollHeight - previousHeight);
      } catch (error) {
        if (current()) { button.textContent = '加载失败，点击重试'; button.disabled = false; }
      }
    });
    msgs.prepend(button);
  }

  async function openDeepThinkPage() {
    if (S._voiceConversation) S._voiceConversation.setEnabled(false);
    ensureAiAccountState();
    // ★ 2026-11-13 限时开放 15 天：先拉取游客开关，避免直接点深入研究时 S.guestAi 尚未初始化。
    if (!window.currentUser) await ensureGuestAiMode();
    if (!window.currentUser && !S.guestAi) {
      notify('请先登录后再使用深入研究');
      return;
    }
    var panel = document.getElementById('panelDeepThink');
    if (!panel) return;
    if (document.documentElement.classList.contains('xtj-ios-viewport')) {
      var appContainer = document.querySelector('.app-container');
      if (appContainer && panel.parentNode !== appContainer) appContainer.appendChild(panel);
      if (appContainer) {
        panel.style.setProperty('position', 'absolute', 'important');
        panel.style.setProperty('height', '100%', 'important');
        panel.style.setProperty('width', '100%', 'important');
      }
    }

    var msgs = document.getElementById('dtMessages');
    if (!msgs) return;
    if (!S.dtConversationId) S.dtConversationId = scopedStorageGet(DT_CONV_KEY) || null;
    // Check the owner and conversation before making cached content visible.
    var reuseHistory = customModelIdentityCurrent(S.dtDomIdentity) && S.dtDomConversationId === S.dtConversationId;
    if (!reuseHistory) msgs.replaceChildren();

    // A reopened panel belongs to a new lifecycle.  This prevents a late
    // history/SSE callback from writing into the next session's DOM.
    panel._dtClosed = false;
    // ★ P-29：改用深研页独立计数器（原 S.lifecycleId++ 会连带作废主聊天在途回调）
    S.dtLifecycleId++;
    var pageLifecycle = S.dtLifecycleId;
    var pageOwner = window.currentUser || '', pageAuthEpoch = readAiAuthEpoch();
    function currentPage() { return S.dtLifecycleId === pageLifecycle && !panel._dtClosed && pageOwner === (window.currentUser || '') && pageAuthEpoch === readAiAuthEpoch(); }
    S._dtOpening = true;

    // Enter the research surface immediately; auth and history can complete in the background.
    panel.classList.remove('hidden');
    panel.classList.add('active');
    document.body.classList.add('xtj-research-open');
    updateSecondaryPageState(true);
    initDeepThinkResearchUi();
    if (S.dtViewportCleanup) S.dtViewportCleanup();
    S.dtViewportCleanup = bindVisualViewport(msgs, document.getElementById('dtInput'), panel.querySelector('.dt-input-bar'));

    try {
      var authOk = await ensureUserAuthOrNotify();
      if (!currentPage()) return;
      // ★ 修复：面板已在上文显示，鉴权失败若直接 return 会留下全空白空壳界面
      if (!authOk) { try { closeDeepThinkPage(); } catch (eAuthClose) {} return; }

      // 已有会话 → 如果消息区不为空且不是页面刷新，直接显示缓存内容
      if (reuseHistory && S.dtConversationId && msgs.children.length > 0 && !msgs.querySelector('.dt-empty, .dt-loading, .dt-history-error')) {
        // 已有缓存的 DOM 内容，直接显示
        if (S.dtHistoryPageData && S.dtHistoryPageData.cid === S.dtConversationId && customModelIdentityCurrent(S.dtHistoryPageData.identity)) bindDeepThinkHistoryPagination(msgs, S.dtHistoryPageData.data);
      } else if (S.dtConversationId) {
        msgs.innerHTML = '';
        var loadHint = el('div', { class: 'dt-loading', style: 'padding:20px;text-align:center;color:#999;font-size:13px;', text: '加载中...' });
        msgs.appendChild(loadHint);
        try {
          var hist = await apiRequest('GET', '/chat/history?conversation_id=' + encodeURIComponent(S.dtConversationId) + '&limit=30&mode=deep_think', null, { timeoutMs: 8000 });
          if (!currentPage()) return;
          if (!hist || !hist.ok || !hist.data || !Array.isArray(hist.data.messages)) throw new Error('深入研究记录暂不可用');
          var hasMessages = hist && hist.ok && Array.isArray(hist.data && hist.data.messages) && hist.data.messages.length > 0;
          // An empty page is still this conversation. Replacing the id before a
          // new one exists drops the only handle, including when the server
          // answers 200 with no messages because the row is not in the list yet.
          if (!hasMessages) resetDeepThinkPageEmpty();
          if (hasMessages) {
            msgs.innerHTML = '';
            msgs.appendChild(buildDeepThinkHistoryFragment(hist.data.messages, msgs));
            bindDeepThinkHistoryPagination(msgs, hist.data);
          } else {
            if (!msgs.querySelector('.dt-empty')) resetDeepThinkPageEmpty();
          }
        } catch (e) {
          if (!currentPage()) return;
          msgs.replaceChildren(el('div', { class: 'dt-history-error', text: '聊天记录加载失败，原有对话仍保留' }));
          var historyRetry = el('button', { type: 'button', class: 'ai-history-retry', text: '重新加载聊天记录' });
          historyRetry.addEventListener('click', function() { msgs.replaceChildren(); openDeepThinkPage(); });
          msgs.appendChild(historyRetry);
        }
      } else {
        // 首次打开，创建新会话
        resetDeepThinkPageEmpty();
        var createdResearchId = '';
        try {
          var r = await apiRequest('POST', '/chat/new', null);
          if (!currentPage()) return;
          if (r && r.ok && r.data && r.data.conversation_id) createdResearchId = r.data.conversation_id;
        } catch (e) {}
        if (!currentPage()) return;
        if (createdResearchId) {
          S.dtConversationId = createdResearchId;
          saveDtConvId();
        } else {
          msgs.replaceChildren(el('div', { class: 'dt-history-error', text: '新研究创建失败，请重试' }));
          var createRetry = el('button', { type: 'button', class: 'ai-history-retry', text: '重新创建' });
          createRetry.addEventListener('click', function() { msgs.replaceChildren(); openDeepThinkPage(); });
          msgs.appendChild(createRetry);
          return;
        }
      }

      if (!currentPage()) return;
      S.dtDomIdentity = customModelIdentity();
      S.dtDomConversationId = S.dtConversationId;
      // 等待两帧 + 一个小延时，确保所有子元素布局完成（markdown 渲染、图片等）
      // 然后用 scrollIntoView 定位到最后一条消息，scrollIntoView 兼容性比 scrollTop=scrollHeight 更好
      if (msgs) {
        var scrollToEnd = function() {
          if (!currentPage()) return;
          try {
            // 找最后一条用户消息或助手消息
            var last = msgs.lastElementChild;
            if (last && last !== msgs && document.activeElement !== document.getElementById('dtInput')) {
              try { last.scrollIntoView({ block: 'end', behavior: 'auto' }); } catch (e) {}
            }
            // 兜底：直接设 scrollTop
            try { msgs.scrollTop = msgs.scrollHeight; } catch (e) {}
          } catch (e) {}
        };
        requestAnimationFrame(scrollToEnd);
      }

      var input = document.getElementById('dtInput');
      if (input) {
        setTimeout(function() {
          if (currentPage() && !panel.contains(document.activeElement) && !document.querySelector('.dt-research-history-panel, [data-xtj-ai-modal]')) {
            try { input.focus({ preventScroll: true }); } catch (e) {}
          }
        }, 80);
      }
    } finally { if (currentPage()) S._dtOpening = false; }
  }

  function closeDeepThinkPage() {
    var opts = arguments[0];
    // ★ 修复：关闭面板时若仍有在途研究流/进度卡，复用 cancelDeepThink 置终态、
    //   清看门狗/清理定时器并通知后端 /chat/cancel —— 否则同会话重开命中
    //   reuseHistory 会展示永久卡在「深入研究中」的僵尸卡。
    try {
      if (S._dtSending || S.deepThinkProgressCard || S._dtAbortController) {
        var dtConvAtClose = S.dtConversationId || '';
        cancelDeepThink(dtConvAtClose, opts);
      }
    } catch (eCloseCancel) {}
    _dtFileSelectionSeq += 1;
    _dtFilesLoading = false;
    var panel = document.getElementById('panelDeepThink');
    if(S._dtReading){S._dtReading.reader.dispose();S._dtReading=null;}
    if(panel)panel.querySelectorAll('.ai-research-card').forEach(function(card){if(card._exportAbort)card._exportAbort.abort();});
    resetActiveRenderersByChannel('deep');
    try {
      if (S.dtViewportCleanup) { S.dtViewportCleanup(); S.dtViewportCleanup = null; }
      // Invalidate every callback first, then abort the actual network
      // controllers.  Hiding the panel alone leaves a DeepSeek stream alive.
      // ★ P-29：只作废深研页自己的在途回调；主聊天用 S.lifecycleId，互不影响。
      S.dtLifecycleId++;
      S._dtCreateSeq = (S._dtCreateSeq || 0) + 1;
      S._dtCreating = false; S._dtDeleting = false;
      S._dtOpening = false;
      S._dtLastSendFile = null;
      S._dtSendSeq = (S._dtSendSeq || 0) + 1;
      S._dtSending = false;
      if (S._dtFetchTimeoutTimer) { clearTimeout(S._dtFetchTimeoutTimer); S._dtFetchTimeoutTimer = null; }
      // ★ 修复：只清深页独立请求通道，不动普通聊天的 _currentReqId，
      // 避免关闭深页时误杀正在进行的普通聊天流。
      S._dtCurrentReqId = null;
      // ★ 修复：只 abort 深页自己的 controller（_dtAbortController / deepThinkJob），
      // 不再触碰普通聊天共享的 S.abortController。
      var dtController = S._dtAbortController;
      if (dtController) {
        try {
          dtController._abortReason = 'aborted';
          try { dtController.abort('aborted'); } catch (eAbortReason) { dtController.abort(); }
        } catch (eAbort) {}
      }
      if (S.deepThinkJob === dtController) S.deepThinkJob = null;
      S._dtAbortController = null;
      // A file selected in the research composer is session-scoped.  Never
      // carry it into a later conversation after the page is closed.
      _dtFileData = null;
      var closedFileInput = document.getElementById('dtFileInp');
      if (closedFileInput) closedFileInput.value = '';
      var closedFilePreview = document.getElementById('dtFilePreview');
      if (closedFilePreview) { closedFilePreview.style.display = 'none'; closedFilePreview.innerHTML = ''; }
      resetResearchCardDisclosure(document.getElementById('dtMessages'));
      if (panel) {
        panel.classList.add('hidden');
        panel.classList.remove('active');
      }
      document.body.classList.remove('xtj-research-open');
      // 标记 panel 为已关闭, SSE 回调可检测此标志避免写旧 DOM
      if (panel) panel._dtClosed = true;
      saveDtConvId();
      var input = document.getElementById('dtInput');
      if (input) { input.value = ''; input.style.height = 'auto'; }
    } finally {
      updateSecondaryPageState(false);
      if (window.restoreMainNavigationState) window.restoreMainNavigationState();
    }
  }

  // 文件上传状态 (dt 页面)
  var _dtFileData = null;
  var _dtFileSelectionSeq = 0;
  var _dtFilesLoading = false;

  function consumeAiAttachment(fileData) {
    if (!fileData || typeof fileData.onSuccess !== 'function') return;
    try { fileData.onSuccess(); } catch (e) {}
  }

  async function handleDeepThinkPageSend(text, fileData, sendOptions) {
    sendOptions = sendOptions || {};
    if (_dtFilesLoading && !sendOptions.preserveDraft) { notify('正在读取研究文件，请稍候再发送'); return; }
    text = String(text || '').trim();
    if (!text && !fileData) return;
    var dtMessagesEl = document.getElementById('dtMessages');
    var input = document.getElementById('dtInput');
    if (!dtMessagesEl || !input) return;
    if (S._dtOpening) { notify('正在加载研究对话，请稍候'); return; }
    var submittedComposerText = input.value, submittedFileVersion = _dtFileSelectionSeq;
    var composerHandled = false;
    function clearSubmittedInput() {
      if (composerHandled) return;
      composerHandled = true;
      if (sendOptions.preserveDraft || input.value !== submittedComposerText || _dtFileSelectionSeq !== submittedFileVersion) return;
      input.value = '';
      input.style.height = 'auto';
      if (_isTouchMobile) { try { input.blur(); } catch (e) {} }
      else { try { input.focus(); } catch (e) {} }
    }

    var originalUserText = text || '';
    var displayText = text;
    var attachmentPayload = null;

    var researchFileList=Array.isArray(fileData)?fileData.slice(0,10):(fileData?[fileData]:[]);
    if(researchFileList.length){
      attachmentPayload=[];var displayFiles=[],serverTags=[];
      researchFileList.forEach(function(file){var name=String(file.name||'文件').replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5\u3040-\u30ff]/g,'_').slice(0,80),image=String(file.type||'').startsWith('image/'),size=Math.round((file.size||file.dataUrl.length*3/4)/1024);displayFiles.push(image?'!['+name+']('+file.dataUrl+')':'[📄 '+name+' · '+size+'KB]');serverTags.push('['+(image?'图片':'文件')+': '+name+' · '+size+'KB]');attachmentPayload.push({name:name,type:file.type||'application/octet-stream',data_url:file.dataUrl});});
      displayText=(text?text+'\n':'')+displayFiles.join('\n');text=(text?text+'\n':'')+serverTags.join(' ');
    }
    if (text.length > 50000) { notify('消息过长，最多 50000 字符，请精简后重试'); return; }

    // The research page has its own synchronous lock and generation token. Set
    // them before quota/auth awaits so double taps cannot start parallel work,
    // and so closing the page invalidates every pending continuation.
    if (S._dtCreating || S._dtDeleting) {
      try { notify('正在生成回复，请稍候'); } catch (eBusy) {}
      return;
    }
    if (S._dtSending && S._dtLastSendText === originalUserText && S._dtLastSendFile === fileData && Date.now() - S._dtLastSendAt < 1500) { notify('已发送，请勿重复点击'); return; }
    if (S._dtSending) cancelDeepThink(S.dtConversationId);
    S._dtLastSendText = originalUserText; S._dtLastSendFile = fileData; S._dtLastSendAt = Date.now();
    var dtSendToken = (S._dtSendSeq = (S._dtSendSeq || 0) + 1);
    var dtLifecycle = S.dtLifecycleId;
    var dtOwner = window.currentUser || '', dtAuthEpoch = readAiAuthEpoch();
    var dtResearchModel = S.dtResearchModel || 'pro';
    var dtCustomConfig = isCustomModelId(dtResearchModel) ? resolveCustomModelConfig(dtResearchModel) : null;
    var dtSettings = Object.assign(networkSettings(),{ effort: S.dtResearchMode === 'mini' ? 'low' : S.deepThinkEffort || 'max', webSearch: S.webSearchEnabled === true,
      model: dtResearchModel === 'flash' ? DEFAULT_AI_MODEL : 'deepseek-v4-pro', mode: S.dtResearchMode || 'pro', researchModel: dtResearchModel,
      custom: dtCustomConfig && Object.assign({},dtCustomConfig) });
    if (isCustomModelId(dtResearchModel) && !dtSettings.custom) { notify('研究模型配置已失效，请重新选择'); releaseDeepPreflightLock(); return; }
    var dtPanel = document.getElementById('panelDeepThink');
    S._dtClientRequestId = (S._dtClientRequestId || 0) + 1;
    var reqId = 'dt_cr_' + S._dtClientRequestId + '_' + Date.now();
    S._dtSending = true;
    S._dtCurrentReqId = reqId;
    function isCurrentDeepSend() {
      return S._dtSendSeq === dtSendToken && S._dtSending && S._dtCurrentReqId === reqId &&
        S.dtLifecycleId === dtLifecycle && !(dtPanel && dtPanel._dtClosed) && dtOwner === (window.currentUser || '') && dtAuthEpoch === readAiAuthEpoch();
    }
    function releaseDeepPreflightLock() {
      if (!isCurrentDeepSend()) return;
      S._dtSending = false;
      S._dtCurrentReqId = null;
    }

    // ★ 深页发送同时受 token 额度与每日第三方搜索次数限制；校验在 await 后重新确认请求仍有效。
    if (!sendOptions.checkpointId && (!dtCustomConfig || S.webSearchEnabled)) {
      try {
        if (!S.quota || (Date.now() - S.quotaFetchedAt) > 120000) {
          await fetchAiQuota(true);
        }
      } catch (eQ) {}
      if (!isCurrentDeepSend()) return;
      // BYOK 研究模型跳过 token 额度；内置模型校验 token + 搜索，BYOK 仅校验本站联网搜索次数
      var qGateDT = canSendWithQuota({ skipTokenCheck: !!dtCustomConfig });
      if (!qGateDT.ok) {
        notify(qGateDT.message || '今日额度已用完');
        releaseDeepPreflightLock();
        return;
      }
    }

    var originalText = text;
    function restoreInputText() {
      if (!isCurrentDeepSend() || sendOptions.preserveDraft || String(input.value || '').trim() || _dtFileSelectionSeq !== submittedFileVersion) return;
      input.value = originalUserText;
      input.style.height = 'auto';
      try { input.style.height = Math.min(input.scrollHeight, 140) + 'px'; if (!_isTouchMobile) input.focus(); } catch (e) {}
    }

    var authOk = await ensureUserAuthOrNotify();
    if (!isCurrentDeepSend()) return;
    if (!authOk) { releaseDeepPreflightLock(); return; }

    function resetSendingIfCurrent() {
      if (!isCurrentDeepSend()) return;
      S._dtLastSendFile = null;
      if (dtFetchTimeoutTimer) { clearTimeout(dtFetchTimeoutTimer); dtFetchTimeoutTimer = null; }
      if (S._dtFetchTimeoutTimer) { clearTimeout(S._dtFetchTimeoutTimer); S._dtFetchTimeoutTimer = null; }
      var finishedController = S._dtAbortController;
      if (S.deepThinkJob === finishedController) S.deepThinkJob = null;
      S._dtAbortController = null;
      S.deepThinkProgressCard = null;
      S._dtSending = false;
      S._dtCurrentReqId = null;
      if (!S.sending) S.paused = false;
      resetActiveRenderersByChannel('deep');
      var dtPB = document.getElementById('dtPauseBtn');
      if (dtPB) { dtPB.style.display = 'none'; dtPB.textContent = '停止'; }
    }

    // 显示停止按钮
    var dtPauseBtn = document.getElementById('dtPauseBtn');
    if (dtPauseBtn) { dtPauseBtn.style.display = ''; dtPauseBtn.textContent = '停止'; }

    // 1. 追加 user 消息（手动创建 .dt-msg.user，不使用气泡）
    var empty = dtMessagesEl.querySelector('.dt-empty');
    if (empty) { try { empty.remove(); } catch (e) {} }
    var userNode = el('div', { class: 'dt-msg user' });
    userNode.appendChild(el('div', { class: 'dt-msg-label', text: '你' }));
    var userContent = el('div', { class: 'dt-msg-content' });
    // 渲染 markdown (包含图片 data URL 或文件占位)
    // ★ 2026-09-26（审计 AI 前端 P2-5）：不再委托给可变的 window.renderMarkdown。
    //   该全局全仓库从未被赋值，任何第三方脚本把它改成 `s => s` 就能让用户消息原样
    //   进入 innerHTML（存储型/反射型 XSS）。这里固定使用本模块内的 renderMarkdown
    //   （escape-first + 协议白名单），只做函数判型兜底。
    var renderFn = (typeof renderMarkdown === 'function') ? renderMarkdown
      : ((typeof window.renderMarkdown === 'function') ? window.renderMarkdown : function (s) { return escapeHtml(String(s || '')); });
    userContent.innerHTML = renderFn(displayText);
    userNode.appendChild(userContent);
    dtMessagesEl.appendChild(userNode);
    scrollToBottom(dtMessagesEl, true);

    // 2. 创建进度卡

    // ===== Tavily Deep Research: 研究型问题优先走 Tavily 多 agent 深入研究 =====
    // 后端已启用 Tavily (config.tavily_research.enabled) 且消息长度 >= 6 时,
    // 优先走 /api/agent/research/stream SSE 研究流程; 失败时回退到下方原有 deep think 流程。
    // 注: S.deepThink 在独立二级页面架构下恒为 false (深入研究已迁至独立页面, 见 toggleDeepThink),
    //     此处位于深入研究页发送函数内, 即代表深入研究模式。
    if (sendOptions.checkpointId || (!(dtSettings.custom && dtSettings.custom.server_managed && researchFileList.some(function(file) { return String(file.type || '').startsWith('image/'); })) && S.tavilyResearchEnabled && ((!researchFileList.length && originalUserText.length>=6) || (researchFileList.length>=2 && researchFileList.some(function(file){return !String(file.type||'').startsWith('image/');}) && originalUserText.length<=500)))) {
      // 3a. 清空输入框 (Tavily 流程先行; 回退时下方 step 3 会再清一次, 无副作用)
      clearSubmittedInput();

      var tavilyOutcome;
      // ★ 修复: Tavily 深入研究同样消耗每日第三方搜索次数。超限时不发起研究请求，
      //   直接回退到下方深入研究流程（与 Tavily 流程失败时的行为一致）。
      if (dtSettings.networkMode!=='off' && !sendOptions.checkpointId && (!researchFileList.length || dtSettings.webSearch) && S.quota && searchQuotaExhausted(S.quota)) {
        notify('今日网页搜索次数已达上限，开通 Pro 可无限搜索');
        tavilyOutcome = 'fallback';
      } else {
        try {
          tavilyOutcome = await runTavilyResearchFlow({
            messagesEl: dtMessagesEl,
            text: text,
            originalUserText: originalUserText,
            fileData: fileData,attachments:attachmentPayload,webSearch:researchFileList.length?dtSettings.webSearch:undefined,networkMode:dtSettings.networkMode,
            reqId: reqId,
            model: dtSettings.mode,
            researchModel: dtSettings.researchModel,
            mode: 'hybrid',
            rewrite: true,
            refresh: sendOptions.refresh === true, checkpointId: sendOptions.checkpointId
          });
        } catch (eTavily) {
          console.warn('[AI] Tavily research flow error, fallback to deep think:', eTavily && eTavily.message);
          tavilyOutcome = 'fallback';
        }
      }
      if (!isCurrentDeepSend()) return;
      if (sendOptions.checkpointId && tavilyOutcome === 'fallback') { notify('断点恢复失败，请从研究历史重试'); tavilyOutcome = 'done'; }
      if (tavilyOutcome !== 'fallback') {
        // 成功 / 取消 / 超时: Tavily 流程已收尾, 结束本次发送
        resetSendingIfCurrent();
        if (_isTouchMobile) { try { input.blur(); } catch (e) {} }
        updateInputMetrics();
        scrollToBottom(dtMessagesEl, false);
        return;
      }
      // 回退: Tavily 研究卡已移除, 继续下方原有 deep think 流程 (step 2 会新建进度卡)
    }

    var progressCard = buildDeepThinkProgressCard({
      variant: 'research',
      cancelFn: function() { cancelDeepThink(S.dtConversationId); },
      retryFn: function() { handleDeepThinkPageSend(originalUserText, fileData); }
    });
    progressCard.classList.add('dt-animate-in');
    S.deepThinkProgressCard = progressCard;
    dtMessagesEl.appendChild(progressCard);
    scrollToBottom(dtMessagesEl, true);

    // 3. 清空输入框
    clearSubmittedInput();

    // 4. 创建 AbortController
    var controller = new AbortController();
    // ★ 修复：深页 controller 存独立通道，不再覆盖普通聊天的 S.abortController
    S._dtAbortController = controller;
    S.deepThinkJob = controller;
    S.currentStreamAborted = false;
    // 深入研究 fetch 无独立超时：服务端持续发 heartbeat 时 45s idle watchdog 永不触发，
    // 请求可无限挂起。这里加绝对超时兜底（服务端 deep-stream 默认/上限就是
    // 1800000ms，上一轮的 300s 会在后端完成前掐断长研究。超时只 abort 本次，不清理全局状态）。
    var dtFetchTimeoutTimer = setTimeout(function() {
      if (!isCurrentDeepSend()) return;
      try { controller.abort('timeout'); } catch (e) {}
      controller._abortReason = 'timeout';
    }, 1800000);
    S._dtFetchTimeoutTimer = dtFetchTimeoutTimer;
    if (dtFetchTimeoutTimer && dtFetchTimeoutTimer.unref) dtFetchTimeoutTimer.unref();

    var url = API_BASE + (dtSettings.custom ? '/custom-chat/deep-stream' : '/chat');
    var auth;
    try {
      auth = await getUserAuthPayload({ forceNoToken: false });
    } catch (eDeepAuth) {
      if (isCurrentDeepSend()) {
        notify('认证服务暂时不可用，请稍后重试');
        resetSendingIfCurrent();
      }
      return;
    }
    if (!isCurrentDeepSend() || controller.signal.aborted) {
      if (isCurrentDeepSend()) resetSendingIfCurrent();
      else if (dtFetchTimeoutTimer) { clearTimeout(dtFetchTimeoutTimer); if (S._dtFetchTimeoutTimer === dtFetchTimeoutTimer) S._dtFetchTimeoutTimer = null; }
      return;
    }
    var headers = withOpenRouterHint(auth.headers || {}, dtSettings.custom || null);
    var fetchBody = JSON.stringify(Object.assign({
      message: text,
      conversation_id: S.dtConversationId,
      client_request_id: reqId,
      deep_think: true,
      chat_mode: 'deep_think',
      thinking_mode: dtSettings.effort,
      // Omit the field for ordinary messages so the server's response cache
      // remains eligible; an empty attachments array is truthy in JS.
      attachments: attachmentPayload || undefined,
      web_search: dtSettings.webSearch,network_mode:dtSettings.networkMode,
      model: dtSettings.model
    }, dtSettings.custom || {}));

    var aborted = false;
    var quotaAppliedInTurn = false;
    var aiContent = '';
    var finalMeta = null;
    var finalModel = '';
    var finalThinkingMode = dtSettings.effort;
    var streamConvId = null;
    // P5: using assistantNode (single DOM node)
    var contentRenderer = null;
    var answerRenderer = null;
    var answerStarted = false;
    var doneReceived = false;
    var evtHandled = false;

    function safeRemoveProgressCard(removeNode) {
      if (!progressCard) return;
      if (isResearchCard(progressCard)) {
        try { if (progressCard._cleanupTimer) progressCard._cleanupTimer(); } catch (e) {}
        try { progressCard._done = true; } catch (e2) {}
        if (removeNode && progressCard.parentNode) {
          try { progressCard.remove(); } catch (e3) {}
        }
        return;
      }
      try { progressCard.classList.add('ai-progress-card-done'); } catch (e4) {}
      try { if (progressCard._cleanupTimer) progressCard._cleanupTimer(); } catch (e5) {}
      if (removeNode !== false) {
        try { progressCard.remove(); } catch (e6) {}
      }
      try { progressCard._done = true; } catch (e7) {}
    }

    function removeLastDtUserMessage() {
      var nodes = dtMessagesEl.querySelectorAll('.dt-msg.user');
      if (nodes && nodes.length) {
        try { nodes[nodes.length - 1].remove(); } catch (e) {}
      }
      if (!dtMessagesEl.querySelector('.dt-msg') && !dtMessagesEl.querySelector('.ai-think-card') && !dtMessagesEl.querySelector('.ai-progress-card')) {
        resetDeepThinkPageEmpty();
      }
    }

    function ensureThinkCardNode() {
      if (r && r.value) return r.value;
      if (isResearchCard(progressCard)) {
        if (r) r.value = progressCard;
        return progressCard;
      }
      safeRemoveProgressCard();
      var node = el('div', { class: 'ai-think-card expanded generating dt-simple-card' });
      node.innerHTML =
        '<div class="ai-think-header">' +
          '<span class="ai-think-icon">' + AI_THINK_ICON + '</span>' +
          '<span class="ai-think-title">思考中...</span>' +
          '<span class="ai-think-meta"></span>' +
        '</div>' +
        '<div class="ai-think-body">' +
          '<div class="ai-think-thinking-body"></div>' +
          '<div class="ai-think-answer"></div>' +
          '<div class="ai-msg-footer"></div>' +
        '</div>';
      dtMessagesEl.appendChild(node);
      if (r) r.value = node;
      scrollToBottom(dtMessagesEl, false);
      return node;
    }

    function finishThinkCard(node, content, evt) {
      if (isResearchCard(node) && node._researchState &&
          (node._researchState.state === 'timeout' || node._researchState.state === 'interrupted' || node._researchState.state === 'cancelled')) return;
      if (node) node.classList.remove('generating');
      if (node) node.classList.add('done');

      var searchCount = evt ? (evt.search_count || 0) : 0;
      var searchQuery = evt ? (evt.search_query || '') : '';
      var searchResults = evt && Array.isArray(evt.search_results) ? evt.search_results : null;
      var usage = evt && evt.usage ? evt.usage : null;
      var agentCount = evt && evt.agent_count ? evt.agent_count : 0;
      var thinkingLog = evt && Array.isArray(evt.thinking_log) && evt.thinking_log.length ? evt.thinking_log : (node._thinkingLog || []);
      if (!thinkingLog.length && evt && evt.reasoning) thinkingLog = [{agent_role:'模型思考',chunk:evt.reasoning}];
      var thinkDurationMs = evt && typeof evt.think_duration_ms === 'number' ? evt.think_duration_ms : 0;

      if (node) {
        var contentForRender = content || '';
        var answerEl = node.querySelector('.ai-think-answer');
        function finalizeAnswer() {
          setupBubbleCopy(answerEl, dtMessagesEl);
        }
        if (answerEl) {
          // ★ 修复：真实渲染器由 processDeepThinkSSE 写入 ar.value / cr.value，
          //   原判断的局部变量 answerRenderer 从未赋值（恒 null），导致 EOF 后
          //   ar.value 未 finish，随后 resetActiveRenderersByChannel('deep') 对其
          //   cancel() 把刚渲染好的完整答案清空变白。
          if (ar.value) {
            ar.value.finish(contentForRender);
            ar.value = null;
            finalizeAnswer();
          } else {
            if (cr.value) { try { cr.value.stop && cr.value.stop(); } catch (e) {} }
            answerEl.innerHTML = '';
            cr.value = createSmoothTextRenderer(answerEl, {
              channel: 'deep', minChunk: 8, maxChunk: 64, charsPerMs: 100,
              onDone: function() { finalizeAnswer(); }
            });
            cr.value.append(contentForRender);
            cr.value.finish(contentForRender);
            cr.value = null;
          }
        }

        var mergedLog = [];
        for (var tli = 0; tli < thinkingLog.length; tli++) {
          var mtl = thinkingLog[tli];
          var mlast = mergedLog[mergedLog.length - 1];
          if (mlast && mlast.agent_role === (mtl.agent_role || 'AI') && mlast.round === (mtl.round || 0)) {
            mlast.chunk = (mlast.chunk || '') + (mtl.chunk || '');
          } else {
            mergedLog.push({ agent_role: mtl.agent_role || 'AI', chunk: mtl.chunk || '', round: mtl.round || 0 });
          }
        }

        var thinkLogBox = node.querySelector('.ai-think-thinking-body');
        var detailsEl = node.querySelector('.ai-think-thinking');
        var summaryTextEl = node.querySelector('.ai-thinking-summary-text');
        if (detailsEl) detailsEl.style.display = mergedLog.length || (thinkLogBox && thinkLogBox.children.length) ? '' : 'none';
        if (thinkLogBox && mergedLog.length > 0) {
          thinkLogBox.innerHTML = '';
          mergedLog.forEach(function(entry) {
            var entEl = el('div', { class: 'ai-thought-entry' });
            var roleLabel = entry.agent_role || 'AI';
            var roundLabel = entry.round ? ' · 第' + entry.round + '轮' : '';
            entEl.innerHTML = '<div class="ai-thought-role">' + escapeHtml(roleLabel) + escapeHtml(roundLabel) + '</div><div class="ai-thought-chunk"></div>';
            entEl.querySelector('.ai-thought-chunk').textContent = cleanReasoningText(String(entry.chunk || '').slice(0, 4000));
            thinkLogBox.appendChild(entEl);
          });
        }
        if (summaryTextEl) summaryTextEl.textContent = '查看思考过程 (' + (mergedLog.length || (thinkLogBox && thinkLogBox.children.length) || 0) + ' 步)';

        var footer = node.querySelector('.ai-msg-footer');
        if (footer) {
          footer.innerHTML = '';
          footer.appendChild(el('span', { class: 'ai-msg-time', text: fmtTime(new Date().toISOString()) }));
          footer.appendChild(el('span', { class: 'ai-msg-thinking-badge', text: (finalThinkingMode || 'max') + ' 思考' }));
          if (agentCount > 0) footer.appendChild(el('span', { class: 'ai-msg-agent-badge', text: agentCount + ' agent' }));
          if (searchCount > 0) footer.appendChild(el('span', { class: 'ai-msg-search-badge', text: '已研究 ' + searchCount + ' 个来源' }));
          if (usage || finalModel) {
            var usageLine = buildUsageLine(Object.assign({}, usage || {}, { model: finalModel, thinking_mode: finalThinkingMode, deep_think: true, agent_count: agentCount }));
            if (usageLine) footer.appendChild(el('span', { class: 'ai-msg-usage', text: usageLine }));
          }
        }

        if (searchResults && searchResults.length > 0 && searchQuery) {
          var refs = isResearchCard(node) ? ensureResearchCardRefs(node) : null;
          if (refs && refs.searchBox && refs.searchBox.parentNode) {
            try { refs.searchBox.parentNode.removeChild(refs.searchBox); } catch (e2) {}
            refs.searchBox = null;
          }
          var searchBox = document.createElement('div');
          searchBox.className = 'ai-search-supplement';
          var searchHtml = '研究来源: <strong>' + escapeHtml(searchQuery) + '</strong> (' + searchResults.length + ' 条结果)<br>';
          var shownResults = searchResults.slice(0, 5);
          for (var si = 0; si < shownResults.length; si++) {
            var sr = shownResults[si];
            var safeSrUrl2 = safeSearchUrl(sr.url);
            if (safeSrUrl2 && sr.title) searchHtml += '<a class="ai-search-detail-title" href="' + escapeHtml(safeSrUrl2) + '" target="_blank" rel="noopener">[' + (si + 1) + '] ' + escapeHtml(sr.title) + '</a><br>';
            else if (safeSrUrl2) searchHtml += '<a class="ai-search-detail-title" href="' + escapeHtml(safeSrUrl2) + '" target="_blank" rel="noopener">[' + (si + 1) + '] ' + escapeHtml(safeSrUrl2) + '</a><br>';
          }
          if (searchResults.length > 5) searchHtml += '<span style="font-size:10px;color:#999">... 还有 ' + (searchResults.length - 5) + ' 条来源</span>';
          searchBox.innerHTML = searchHtml;
          var thinkBody = node.querySelector('.ai-think-body');
          if (thinkBody) {
            answerEl = node.querySelector('.ai-think-answer');
            if (answerEl) thinkBody.insertBefore(searchBox, answerEl);
            else thinkBody.appendChild(searchBox);
          }
          if (refs) refs.searchBox = searchBox;
        }

        if (isResearchCard(node)) {
          node._researchState.durationMs = thinkDurationMs || node._researchState.elapsedMs || 0;
          node._researchState.agentCount = agentCount;
          node._researchState.searchCount = searchCount;
          setResearchCardState(node, 'done', {
            durationMs: node._researchState.durationMs,
            agentCount: agentCount,
            searchCount: searchCount,
            expanded: false
          });
        } else {
          var durationSec = Math.round(thinkDurationMs / 1000);
          var min = Math.floor(durationSec / 60);
          var sec = durationSec % 60;
          var durationStr = min > 0 ? (min + 'm ' + sec + 's') : (sec + 's');
          var titleEl = node.querySelector('.ai-think-title');
          var metaEl = node.querySelector('.ai-think-meta');
          if (titleEl) titleEl.innerHTML = AI_THINK_ICON + ' 已思考 ' + durationStr;
          if (metaEl) metaEl.textContent = '';
          if (detailsEl) detailsEl.open = false;
        }
      }
    }
    var r = { value: null }, c = { value: '' }, fm = {}, fmod = { value: '' }, ft = { value: S.deepThinkEffort || 'max' };
    var ar = { value: null }, cr = { value: null }, as = { value: false }, dr = { value: false }, eh = { value: false };
    var sc = { value: null }, ab = { value: false };
    try {
      var resp = await aiFeatureFetch(url, {
        method: 'POST',
        headers: headers,
        body: fetchBody,
        signal: controller.signal
      });
      if (!resp.ok) {
        try {
          var rawErrText = await resp.text().catch(function(){ return ''; });
          var ej = null;
          if (rawErrText) {
            try { ej = JSON.parse(rawErrText); } catch (parseErr) {
              console.warn('[AI] Non-JSON error response', { status: resp.status, contentType: resp.headers.get('content-type'), bodyPreview: rawErrText.slice(0, 200) });
            }
          }
          if (S._dtCurrentReqId !== reqId) return;
          if (isResearchCard(progressCard)) markResearchCardOutcome(progressCard, 'interrupted', String((ej&&ej.error) || ('AI 失败 (' + resp.status + ')')));
          else { safeRemoveProgressCard(); notify(String((ej&&ej.error)||('AI 失败 ('+resp.status+')'))); }
        } catch(e){}
        resetSendingIfCurrent(); return;
      }
      if (!resp.body) {
        if (isResearchCard(progressCard)) markResearchCardOutcome(progressCard, 'interrupted', 'AI 没有响应');
        else { safeRemoveProgressCard(); notify('AI 没有响应'); }
        resetSendingIfCurrent(); return;
      }

      var reader = resp.body.getReader();
      var sseResult = await processDeepThinkSSE({
        reader: reader, controller: controller, progressCard: progressCard, reqId: reqId,
        aiNodeRef: r, aiContentRef: c, finalMetaRef: fm, finalModelRef: fmod, finalThinkingModeRef: ft,
        answerRendererRef: ar, contentRendererRef: cr, answerStartedRef: as, doneReceivedRef: dr, evtHandledRef: eh,
        streamConvIdRef: sc, abortedRef: ab, messagesEl: dtMessagesEl, scrollEl: dtMessagesEl,
        defaultThinkingMode: S.deepThinkEffort || 'max',
        onAnswerStart: function(node) {
          if (!isResearchCard(node)) return;
          node._researchState.durationMs = node._researchState.elapsedMs || (Date.now() - (node._researchState.startedAt || Date.now()));
          setResearchCardState(node, 'responding', {
            durationMs: node._researchState.durationMs,
            expanded: false
          });
        },
        onErrorNoContent: function() { removeLastDtUserMessage(); restoreInputText(); },
        onSuccess: function(evt) { if (!evt || evt.saved !== false) consumeAiAttachment(fileData); },
        onResetSending: resetSendingIfCurrent
      });
      if (sc.value && S.dtLifecycleId === dtLifecycle && S._dtSendSeq === dtSendToken && !(dtPanel && dtPanel._dtClosed) && !ab.value) {
        S.dtConversationId = sc.value; saveDtConvId();
      }
      if (sseResult && sseResult.timedOut && isResearchCard(progressCard)) {
        safeRemoveProgressCard(false);
        preserveResearchAnswer(progressCard, c.value);
        resetSendingIfCurrent();
        return;
      }
      if (S._dtCurrentReqId !== reqId || ab.value) {
        if (isResearchCard(progressCard) && dtOwner === (window.currentUser || '') && dtAuthEpoch === readAiAuthEpoch() && progressCard.isConnected) {
          // ★ 修复：120s 绝对超时中止时标记卡片状态，避免卡在"深入研究中"
          if (controller && controller._abortReason === 'timeout' && progressCard._researchState.state !== 'cancelled') {
            markResearchCardOutcome(progressCard, 'timeout', '思考超时，请重试');
          }
          safeRemoveProgressCard(false);
          if (ar.value) try { ar.value.cancel(); } catch(e){}
          preserveResearchAnswer(progressCard, c.value);
          resetSendingIfCurrent();
          return;
        }
        safeRemoveProgressCard();
        if (ar.value) try { ar.value.cancel(); } catch(e){}
        if (r.value) try { r.value.remove(); } catch(e){}
        resetSendingIfCurrent();
        return;
      }
      safeRemoveProgressCard(isResearchCard(progressCard) ? false : undefined);
      if (progressCard) try { progressCard._done = true; } catch(e){}
      if (!eh.value) {
        if (r.value && c.value) { finishThinkCard(r.value, c.value, fm.value); }
        else if (!dr.value && c.value) { if (!r.value) ensureThinkCardNode(); finishThinkCard(r.value, c.value, fm.value); }
        else if (!dr.value) {
          if (isResearchCard(progressCard)) {
            preserveResearchAnswer(progressCard, c.value);
            markResearchCardOutcome(progressCard, 'interrupted', '研究失败，请重试');
          } else {
            removeLastDtUserMessage();
            restoreInputText();
            notify('AI 暂时没有回应');
          }
        }
      }
    } catch (fetchErr) {
      if (S._dtCurrentReqId !== reqId) { safeRemoveProgressCard(); return; }
      safeRemoveProgressCard(isResearchCard(progressCard) ? false : undefined);
      if (progressCard) try { progressCard._done = true; } catch(e){}
      if (fetchErr && fetchErr.name !== 'AbortError') {
        if (isResearchCard(progressCard)) {
          preserveResearchAnswer(progressCard, c.value);
          markResearchCardOutcome(progressCard, 'interrupted', '研究失败，请重试');
        }
        if (c && c.value && !isResearchCard(progressCard)) { if (!r.value) ensureThinkCardNode(); r.value.appendChild(el('div',{class:'ai-error-note'},'连接中断')); finishThinkCard(r.value, c.value, fm.value); }
        else if (!isResearchCard(progressCard)) { removeLastDtUserMessage(); restoreInputText(); notify('网络异常'); }
      } else {
        // 120s 绝对超时（fetch 阶段被 abort）：标记超时状态并提示
        var dtTimeoutAbort = !!(controller && controller._abortReason === 'timeout');
        if (isResearchCard(progressCard)) {
          preserveResearchAnswer(progressCard, c.value);
          if (progressCard._researchState.state !== 'cancelled') {
            markResearchCardOutcome(progressCard, dtTimeoutAbort ? 'timeout' : 'interrupted', dtTimeoutAbort ? '思考超时，请重试' : '本次研究已中断，请重试');
          }
        } else if (c && c.value) { if (!r.value) ensureThinkCardNode(); finishThinkCard(r.value, c.value, fm.value); }
        else if (!isResearchCard(progressCard)) { removeLastDtUserMessage(); }
        if (dtTimeoutAbort) notify('思考超时，请重试');
      }
    }
    resetSendingIfCurrent();
    if (_isTouchMobile) { try { input.blur(); } catch (e) {} }
    updateInputMetrics();
    scrollToBottom(dtMessagesEl, false);
  }

  var _dtListeners = []; // 存储事件监听引用用于清除

  function bindDeepThinkPageEvents() {
    var backBtn = document.getElementById('dtBackBtn');
    var newBtn = document.getElementById('dtNewChatBtn');
    var delBtn = document.getElementById('dtDeleteChatBtn');
    var sendBtn = document.getElementById('dtSendBtn');
    var pauseBtn = document.getElementById('dtPauseBtn');
    var input = document.getElementById('dtInput');
    var fileBtn = document.getElementById('dtFileBtn');
    var fileInput = document.getElementById('dtFileInp');
    var filePreview = document.getElementById('dtFilePreview');

    // 清除之前的监听器（防止重复绑定泄漏）
    _dtListeners.forEach(function(fn) { try { fn(); } catch (e) {} });
    _dtListeners = [];

    function addDtListener(el, event, handler) {
      if (!el) return;
      el.addEventListener(event, handler);
      _dtListeners.push(function() { el.removeEventListener(event, handler); });
    }

    function dtDoSend() {
      var text = String(input.value || '').trim();
      var fData = _dtFileData;
      if (!text && !fData) return;
      if (text.length > 50000) { notify('消息过长，最多 50000 字符，请精简后重试'); return; }
      if (fData) {
        fData.onSuccess = function() {
          if (_dtFileData !== fData) return;
          _dtFileData = null;
          if (filePreview) { filePreview.style.display = 'none'; filePreview.innerHTML = ''; }
          if (fileInput) fileInput.value = '';
        };
      }
      handleDeepThinkPageSend(text, fData);
    }

    // 文件上传（按钮选择 / 粘贴 / 拖拽）
    function clearDtFilePreview() {
      _dtFileSelectionSeq += 1;
      _dtFilesLoading = false;
      _dtFileData = null;
      if (filePreview) { filePreview.style.display = 'none'; filePreview.innerHTML = ''; }
      if (fileInput) fileInput.value = '';
    }
    function renderDtFiles(){
      if(!filePreview)return;filePreview.replaceChildren();var files=Array.isArray(_dtFileData)?_dtFileData:(_dtFileData?[_dtFileData]:[]);
      filePreview.style.display=files.length?'flex':'none';filePreview.style.flexWrap='wrap';
      files.forEach(function(file,index){var chip=el('div',{class:'ai-file-chip'});if(String(file.type||'').startsWith('image/'))chip.appendChild(el('img',{class:'ai-file-thumb',src:file.dataUrl,alt:''}));chip.appendChild(el('span',{class:'ai-file-info',text:file.name+' · '+Math.ceil(aiAttachmentBytes(file)/1024)+'KB'}));var remove=el('button',{type:'button',class:'ai-file-remove','aria-label':'移除 '+file.name,text:'×'});remove.addEventListener('click',function(){_dtFileSelectionSeq++;_dtFilesLoading=false;var next=files.filter(function(_,i){return i!==index;});_dtFileData=next.length?next:null;renderDtFiles();});chip.appendChild(remove);filePreview.appendChild(chip);});if(files.length)filePreview.appendChild(el('div',{class:'ai-file-third-party-note',text:'文件将发送给第三方模型厂商处理'}));
    }
    function acceptDtFiles(rawFiles){
      var fileSeq=++_dtFileSelectionSeq,fileLife=S.dtLifecycleId,fileOwner=window.currentUser||'',fileAuthEpoch=readAiAuthEpoch();
      _dtFilesLoading = true;
      var files=Array.isArray(_dtFileData)?_dtFileData.slice():(_dtFileData?[_dtFileData]:[]),pending=Array.prototype.slice.call(rawFiles||[]),skipped=0;
      function currentFile(){return fileSeq===_dtFileSelectionSeq&&fileLife===S.dtLifecycleId&&fileOwner===(window.currentUser||'')&&fileAuthEpoch===readAiAuthEpoch()&&document.getElementById('panelDeepThink')&&!document.getElementById('panelDeepThink')._dtClosed;}
      function next(index){if(!currentFile())return;if(index>=pending.length){_dtFilesLoading=false;_dtFileData=files.length?files:null;renderDtFiles();if(skipped)notify('部分文件无法读取或超过研究大小/10个文件限制，其余文件已保留');return;}var file=pending[index],bytes=files.reduce(function(n,f){return n+(f.size||f.dataUrl.length*3/4);},0),ext=String(file.name||'').split('.').pop().toLowerCase();
        if(files.length>=10||bytes+file.size>54*1024*1024||ext==='pdf'&&file.size>8*1024*1024||['docx','xlsx','xls'].includes(ext)&&file.size>20*1024*1024){skipped++;next(index+1);return;}
        var accepted=readAiAttachmentFile(file,function(data){if(!currentFile())return;files.push(data);_dtFileData=files.slice();renderDtFiles();next(index+1);},{isCurrent:currentFile,onError:function(){skipped++;next(index+1);}});if(!accepted){skipped++;next(index+1);}
      }next(0);
    }
    if (fileBtn && fileInput) {
      addDtListener(fileBtn, 'click', function() { fileInput.click(); });
      addDtListener(fileInput, 'change', function() {
        if(!this.files||!this.files.length)return;acceptDtFiles(this.files);this.value='';
      });
    }
    // Deep-think input area: paste image + drag-drop onto the composer row.
    var dtInputArea = document.querySelector('#panelDeepThink .dt-input-bar') || (input && input.parentElement);
    var researchMessages=document.getElementById('dtMessages');if(researchMessages){researchMessages._aiFollow=true;var researchNew=el('button',{type:'button',class:'ai-new-content dt-new-content',text:'有新内容 ↓','aria-label':'查看最新报告内容'});researchNew.hidden=true;var oldNew=document.querySelector('#panelDeepThink .dt-new-content');if(oldNew)oldNew.remove();document.getElementById('panelDeepThink').appendChild(researchNew);researchMessages._newContentButton=researchNew;updateResearchPromptPosition(researchMessages);addDtListener(researchMessages,'scroll',function(){updateResearchPromptPosition(researchMessages);researchMessages._aiFollow=isNearBottom(researchMessages,100);if(researchMessages._aiFollow)researchNew.hidden=true;});addDtListener(researchNew,'click',function(){researchMessages._aiFollow=true;researchNew.hidden=true;scrollToBottom(researchMessages,true);});}
    if (dtInputArea || input) {
      var unbindPasteDrop = bindAiComposerPasteDrop([dtInputArea, input].filter(Boolean), acceptDtFiles);
      if (typeof unbindPasteDrop === 'function') _dtListeners.push(unbindPasteDrop);
    }

    if (backBtn) addDtListener(backBtn, 'click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      closeDeepThinkPage();
    });

    if (newBtn) addDtListener(newBtn, 'click', async function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (S._dtOpening || S._dtSending || S._dtCreating || S._dtDeleting) { notify('正在处理当前对话，请稍候'); return; }
      S._dtCreating = true;
      var createLife = S.dtLifecycleId, createCid = S.dtConversationId;
      var owner = window.currentUser || '', epoch = readAiAuthEpoch();
      var createSeq = S._dtCreateSeq = (S._dtCreateSeq || 0) + 1;
      function current() { return createSeq === S._dtCreateSeq && createLife === S.dtLifecycleId && createCid === S.dtConversationId &&
        owner === (window.currentUser || '') && epoch === readAiAuthEpoch(); }
      newBtn.disabled = true;
      try {
        var r = await apiRequest('POST', '/chat/new', null);
        if (!current()) return;
        if (r && r.ok && r.data && r.data.conversation_id) {
        // A new research conversation must not inherit a pending attachment
        // from the previous one.
        _dtFileSelectionSeq++;
        _dtFilesLoading = false;
        _dtFileData = null;
        if (filePreview) { filePreview.style.display = 'none'; filePreview.innerHTML = ''; }
        if (fileInput) fileInput.value = '';
        resetResearchCardDisclosure(document.getElementById('dtMessages'));
        resetDeepThinkPageEmpty();

          S.dtConversationId = r.data.conversation_id;
          saveDtConvId();
        } else notify(describeError(r, '创建新会话失败'));
      } catch (e) {
        if (current()) notify('创建新会话失败');
      } finally {
        if (createSeq === S._dtCreateSeq) S._dtCreating = false;
        if (newBtn.isConnected) newBtn.disabled = false;
      }
    });

    if (delBtn) addDtListener(delBtn, 'click', async function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (!S.dtConversationId || S._dtOpening || S._dtSending || S._dtCreating || S._dtDeleting) return;
      if (!(await askConfirm('删除研究会话', '确定删除当前深入研究会话吗？删除后不可恢复。', '删除'))) return;
      S._dtDeleting = true;
      var deleteLife = S.dtLifecycleId, deleteCid = S.dtConversationId;
      var deleteOwner = window.currentUser || '', deleteEpoch = readAiAuthEpoch();
      function currentDelete() { return deleteLife === S.dtLifecycleId && deleteCid === S.dtConversationId &&
        deleteOwner === (window.currentUser || '') && deleteEpoch === readAiAuthEpoch(); }
      delBtn.disabled = true;
      try {
        var dr = await apiRequest('POST', '/chat/delete', { conversation_id: S.dtConversationId });
        if (!currentDelete()) return;
        if (dr && dr.ok) {
          S.dtConversationId = null;
          saveDtConvId();
          resetResearchCardDisclosure(document.getElementById('dtMessages'));
          resetDeepThinkPageEmpty();
          var r2 = await apiRequest('POST', '/chat/new', null);
          if (deleteLife !== S.dtLifecycleId || deleteOwner !== (window.currentUser || '') || deleteEpoch !== readAiAuthEpoch()) return;
          if (r2 && r2.ok && r2.data && r2.data.conversation_id) {
            S.dtConversationId = r2.data.conversation_id;
            saveDtConvId();
          } else {
            notify('研究已删除，新研究创建失败，请点「新对话」重试');
          }
        } else {
          notify('删除失败');
        }
      } catch (e) {
        notify('删除失败');
      } finally {
        if (deleteLife === S.dtLifecycleId) S._dtDeleting = false;
        if (delBtn.isConnected) delBtn.disabled = false;
      }
    });

    if (sendBtn) addDtListener(sendBtn, 'click', dtDoSend);

    // 停止按钮：真正中止（取消）SSE 请求 + 停止渲染
    if (pauseBtn) {
      addDtListener(pauseBtn, 'click', function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        if (!S._dtSending) return;
        cancelDeepThink(S.dtConversationId);
      });
    }

    if (input) {
      var composing = false;
      addDtListener(input, 'compositionstart', function() { composing = true; });
      addDtListener(input, 'compositionend', function() { setTimeout(function() { composing = false; }, 0); });
      addDtListener(input, 'keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !composing && e.keyCode !== 229) {
          e.preventDefault();
          dtDoSend();
        }
      });
      addDtListener(input, 'input', function() {
        try {
          input.style.height = 'auto';
          input.style.height = Math.min(input.scrollHeight, 140) + 'px';
        } catch (e) {}
      });
    }

    // 深入研究页面滚动监听：用户向上翻时停止自动滚动
    var dtMessagesEl = document.getElementById('dtMessages');
    if (dtMessagesEl) {
      addDtListener(dtMessagesEl, 'scroll', function() {
        S.autoScrollPinned = isNearBottom(dtMessagesEl, 84);
      });
    }
  }

  // 小猫给的「跳转」按钮：只在用户点击后执行，目标全部在白名单里，参数再校验一遍。
  function runAiNavigate(data) {
    var page = String(data && data.page || ''), target = String(data && data.target || '');
    var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    var tabs = { home: 'posts', photos: 'ai', chat: 'chat', profile: 'profile' };
    try {
      if (tabs[page] && typeof window.switchDockTab === 'function') { closeAiChat(); window.switchDockTab(tabs[page]); return true; }
      if (page === 'post' && UUID_RE.test(target) && typeof window.openPostDetail === 'function') { closeAiChat(); window.openPostDetail(target); return true; }
      if (page === 'photo' && UUID_RE.test(target) && typeof window.openPhotoPreview === 'function') {
        var imgUrl = String(data && data.image_url || ('/api/photo/' + encodeURIComponent(target) + '/media'));
        closeAiChat();
        window.openPhotoPreview(0, { photos: [{ id: target, cloudId: target, imageUrl: imgUrl, thumbUrl: imgUrl + '?preview=1' }] });
        return true;
      }
      if (page === 'group' && UUID_RE.test(target)) {
        closeAiChat();
        if (typeof window.switchDockTab === 'function') window.switchDockTab('chat');
        if (window.XtjGroupChat && typeof window.XtjGroupChat.openGroup === 'function') {
          window.XtjGroupChat.openGroup(target);
          return true;
        }
        return true;
      }
      if (page === 'quota') {
        var menuBtn = document.getElementById('aiMenuBtn') || document.querySelector('.ai-chat-menu-btn');
        if (menuBtn && typeof menuBtn.click === 'function') { menuBtn.click(); return true; }
      }
      if (page === 'compose' && typeof window.switchDockTab === 'function') {
        closeAiChat();
        window.switchDockTab('posts');
        setTimeout(function() {
          var box = document.getElementById('postContent') || document.querySelector('#publishBox textarea');
          if (box) {
            if (target && !String(box.value || '').trim()) {
              box.value = target;
              box.dispatchEvent(new Event('input', { bubbles: true }));
            }
            try { box.focus(); box.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (_) {}
          }
        }, 120);
        return true;
      }
      if (page === 'user' && target && target.length <= 40 && typeof window.openUserProfile === 'function') { closeAiChat(); window.openUserProfile(target); return true; }
      if (page === 'dm' && target && target.length <= 40 && typeof window.openChat === 'function') { closeAiChat(); window.openChat(target); return true; }
    } catch (eNav) { console.warn('[AI] navigate failed', eNav); }
    notify('这个跳转暂时无法使用');
    return false;
  }

  function openAiSearchTarget(item) {
    var target = item && item.jump_target || {};
    var closeSecondary = function() {
      try { closeSiteSearch(); } catch (e) {}
      try { closeAiChat(); } catch (e2) {}
    };
    var UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    if ((target.type === 'post' || target.type === 'comment') && typeof window.openPostDetail === 'function') {
      // validate: post requires posts source; comment allows posts or comments source, and post_id must be valid UUID
      var allowedSource = target.type === 'comment'
        ? (item.source === 'posts' || item.source === 'comments')
        : (item.source === 'posts');
      if (!allowedSource) {
        console.warn('[site-search] blocked invalid post result', { source: item.source, source_id: item.source_id });
        return;
      }
      // ★ 修复：comment 类型同样要求 posts 来源 + UUID，防止伪造跳转目标越权打开任意帖子详情
      var postId = String(target.post_id || item.source_id || '');
      if (!UUID_RE.test(postId)) {
        console.warn('[site-search] blocked invalid post_id', postId);
        return;
      }
      closeSecondary();
      window.openPostDetail(postId);
    } else if (target.type === 'photo' && target.image_url && typeof window.openPhotoPreview === 'function') {
      // ★ 修复：photo 类型校验来源与 id 格式，避免越权预览
      var photoId = String(target.post_id || item.source_id || '');
      if ((item.source !== 'posts' && item.source !== 'photos') || !photoId) {
        console.warn('[site-search] blocked invalid photo result', { source: item.source, source_id: photoId });
        return;
      }
      closeSecondary();
      window.openPhotoPreview(0, { photos: [{ id: photoId, cloudId: target.post_id || null, imageUrl: target.image_url, thumbUrl: target.image_url, username: target.user_name || '', timestamp: item.created_at || '', content: item.snippet || '' }] });
    } else if (target.type === 'photo' && typeof window.openPostDetail === 'function') {
      var photoPostId = String(target.post_id || item.source_id || '');
      if (item.source !== 'posts' || !UUID_RE.test(photoPostId)) {
        console.warn('[site-search] blocked invalid photo post result', { source: item.source, source_id: photoPostId });
        return;
      }
      closeSecondary();
      window.openPostDetail(photoPostId);
    } else if (target.type === 'dm' && typeof window.openChat === 'function') {
      // ★ 修复：dm 跳转必须有明确的会话对象，空 user 直接拦截
      if (!target.user || typeof target.user !== 'string') {
        console.warn('[site-search] blocked invalid dm target', target);
        return;
      }
      closeSecondary();
      window.openChat(target.user);
    } else if (target.type === 'ai_history' && window.__xtjAiAgent && typeof window.__xtjAiAgent.openConversation === 'function') {
      if (!target.conversation_id) {
        console.warn('[site-search] blocked invalid ai_history target', target);
        return;
      }
      try { closeSiteSearch(); } catch (e3) {}
      window.__xtjAiAgent.openConversation(target.conversation_id, target.mode);
    } else if (target.type === 'user' && typeof window.openUserProfile === 'function') {
      var userName = target.user_name || item.title || '';
      if (!userName || typeof userName !== 'string') {
        console.warn('[site-search] blocked invalid user target', target);
        return;
      }
      closeSecondary();
      window.openUserProfile(userName);
    }
  }

  function buildAiSearchMeta(item) {
    var meta = [];
    if (item && item.source) meta.push(String(item.source));
    if (item && item.created_at) {
      var created = window.safeParseDate(item.created_at);
      if (!isNaN(created.getTime())) meta.push(created.toLocaleString('zh-CN'));
    }
    if (item && Array.isArray(item.matched_keywords) && item.matched_keywords.length) meta.push('匹配：' + item.matched_keywords.slice(0, 3).join('、'));
    if (item && typeof item.relevance === 'number' && item.relevance > 0) meta.push('相关度 ' + Math.round(item.relevance * 100) + '%');
    return meta.join(' · ');
  }

  function renderAiToolCard(messagesEl, card, insertBeforeNode) {
    if (!messagesEl || !card || card.protocol !== 'xtj.ai.ui.v1') return null;
    if (card.type === 'web_search') {
      // Older history can contain only a structured search card. Keep its sources compact.
      var searchSteps = messagesEl.querySelectorAll('.ai-tool-step');
      for (var si = 0; si < searchSteps.length; si++) {
        var searchStep = searchSteps[si];
        if (card.tool_call_id ? searchStep.getAttribute('data-tool-call-id') === String(card.tool_call_id) : TOOL_WEBSEARCH_KINDS[searchStep.getAttribute('data-tool-name')]) {
          if (searchStep.querySelector('.ai-tool-result-card')) return null;
        }
      }
      if (messagesEl.querySelector('.ai-search-status')) return null;
    }
    var cardId = String(card.id || '');
    if (!messagesEl.__xtjAiCardIds) messagesEl.__xtjAiCardIds = {};
    if (cardId && messagesEl.__xtjAiCardIds[cardId]) return null;
    if (cardId) messagesEl.__xtjAiCardIds[cardId] = true;
    var type = String(card.type || 'tool_result').replace(/[^a-z_]/g, '');
    if (type === 'task_plan') {
      var planKey = String((card.data && card.data.plan_id) || 'default').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'default';
      var existingBoard = messagesEl.querySelector('.ai-tool-card--task_plan[data-plan-id="' + planKey + '"]');
      if (existingBoard && typeof existingBoard._updateTaskBoard === 'function') {
        existingBoard._updateTaskBoard(card.data || {});
        return existingBoard;
      }
    }
    var shell = el('section', { class: 'ai-tool-card ai-tool-card--' + type });
    if (cardId) shell.setAttribute('data-ai-card-id', cardId);
    if (card.tool_call_id) shell.setAttribute('data-tool-call-id',String(card.tool_call_id));
    var cardTitle = String(card.title || 'AI 工具结果');
    // 网页搜索卡片标题里的厂家名（「Tavily 搜索」「DeepSeek …」）不显示。
    if (type === 'web_search') cardTitle = cardTitle.replace(/(?:Tavily|DeepSeek)[^\s·]*\s*搜索|DeepSeek[^\s·]*/gi, '联网搜索');
    shell.appendChild(el('div', { class: 'ai-tool-card-title', text: cardTitle }));
    var data = card.data || {};

    function appendKvGrid(pairs) {
      var grid = el('div', { class: 'ai-tool-card-kv' });
      pairs.forEach(function(pair) {
        if (pair[1] === undefined || pair[1] === null || pair[1] === '') return;
        var row = el('div', { class: 'ai-tool-card-kv-row' });
        row.appendChild(el('span', { class: 'ai-tool-card-kv-k', text: pair[0] }));
        row.appendChild(el('span', { class: 'ai-tool-card-kv-v', text: String(pair[1]) }));
        grid.appendChild(row);
      });
      if (grid.childNodes.length) shell.appendChild(grid);
    }

    if (type === 'weather') {
      var tempLine = el('div', { class: 'ai-tool-card-hero' });
      tempLine.appendChild(el('span', { class: 'ai-tool-card-hero-main', text: (data.temperature_c != null ? data.temperature_c + '°C' : '—') }));
      tempLine.appendChild(el('span', { class: 'ai-tool-card-hero-sub', text: String(data.condition || data.city || '') }));
      shell.appendChild(tempLine);
      appendKvGrid([
        ['地点', data.city],
        ['湿度', data.humidity != null ? data.humidity + '%' : ''],
        ['风速', data.wind_kmh != null ? data.wind_kmh + ' km/h' : ''],
        ['今日最高', data.high_c != null ? data.high_c + '°C' : ''],
        ['今日最低', data.low_c != null ? data.low_c + '°C' : ''],
        ['降雨概率', data.precip_prob != null ? data.precip_prob + '%' : ''],
        ['更新', data.queried_at]
      ]);
    } else if (type === 'exchange_rate') {
      var rateHero = el('div', { class: 'ai-tool-card-hero' });
      rateHero.appendChild(el('span', { class: 'ai-tool-card-hero-main', text: data.rate != null ? Number(data.rate).toFixed(4) : '—' }));
      rateHero.appendChild(el('span', { class: 'ai-tool-card-hero-sub', text: (data.from || '') + ' → ' + (data.to || '') }));
      shell.appendChild(rateHero);
      appendKvGrid([
        ['换算', (data.amount != null ? data.amount : 1) + ' ' + (data.from || '') + ' ≈ ' + (data.converted != null ? data.converted : '—') + ' ' + (data.to || '')],
        ['更新', data.updated_at]
      ]);
    } else if (type === 'stock_quote') {
      var stockHero = el('div', { class: 'ai-tool-card-hero' });
      stockHero.appendChild(el('span', { class: 'ai-tool-card-hero-main', text: String(data.price != null ? data.price : '—') }));
      var chg = String(data.change || '');
      var chgPct = String(data.change_pct || '');
      var chgText = (chg ? chg : '') + (chgPct ? ' (' + chgPct + '%)' : '');
      var chgClass = 'ai-tool-card-hero-sub';
      if (/^-/.test(chg) || /^-/.test(chgPct)) chgClass += ' is-down';
      else if (chg && chg !== '0' && chg !== '0.00') chgClass += ' is-up';
      stockHero.appendChild(el('span', { class: chgClass, text: chgText || String(data.symbol || '') }));
      shell.appendChild(stockHero);
      appendKvGrid([
        ['名称', data.name],
        ['代码', data.symbol],
        ['CNY', data.price_cny],
        ['今开', data.open],
        ['最高', data.high],
        ['最低', data.low],
        ['昨收', data.prev_close],
        ['时间', data.time]
      ]);
    } else if (type === 'time') {
      appendKvGrid([
        ['当地时间', data.local_time || data.beijing_time],
        ['北京时间', data.beijing_time],
        ['星期', data.weekday],
        ['时区', data.timezone]
      ]);
    } else if (type === 'calculate') {
      var calcHero = el('div', { class: 'ai-tool-card-hero' });
      calcHero.appendChild(el('span', { class: 'ai-tool-card-hero-main', text: data.result != null ? String(data.result) : '—' }));
      calcHero.appendChild(el('span', { class: 'ai-tool-card-hero-sub', text: String(data.expression || '') }));
      shell.appendChild(calcHero);
    } else if (type === 'unit_convert') {
      var unitHero = el('div', { class: 'ai-tool-card-hero' });
      unitHero.appendChild(el('span', { class: 'ai-tool-card-hero-main', text: data.result != null ? String(data.result) + ' ' + String(data.to_unit || '') : '—' }));
      unitHero.appendChild(el('span', { class: 'ai-tool-card-hero-sub', text: (data.value != null ? data.value : '') + ' ' + (data.from_unit || '') + ' → ' + (data.to_unit || '') }));
      shell.appendChild(unitHero);
      appendKvGrid([
        ['类别', data.category],
        ['原值', data.value != null ? data.value + ' ' + (data.from_unit || '') : ''],
        ['结果', data.result != null ? data.result + ' ' + (data.to_unit || '') : '']
      ]);
    } else if (type === 'page_read') {
      var pageTitle = el('div', { class: 'ai-tool-card-page-title', text: String(data.title || '网页') });
      shell.appendChild(pageTitle);
      if (data.url) {
        var safeHref = '';
        try {
          var u = new URL(String(data.url));
          if (u.protocol === 'https:' || u.protocol === 'http:') safeHref = u.toString();
        } catch (e) {}
        if (safeHref) {
          var link = el('a', {
            class: 'ai-tool-card-link',
            href: safeHref,
            target: '_blank',
            rel: 'noopener noreferrer',
            text: safeHref.length > 72 ? safeHref.slice(0, 72) + '…' : safeHref
          });
          shell.appendChild(link);
        }
      }
      if (data.error && !data.snippet) {
        shell.appendChild(el('div', { class: 'ai-tool-card-summary ai-tool-card-summary--warn', text: String(data.error).slice(0, 200) }));
      } else if (data.snippet) {
        shell.appendChild(el('div', { class: 'ai-tool-card-summary', text: String(data.snippet).slice(0, 360) }));
      }
      var pageMeta = [];
      if (data.via_jina) pageMeta.push('增强阅读');
      if (data.truncated) pageMeta.push('正文已截断');
      if (data.bytes) pageMeta.push((data.bytes > 1024 ? (data.bytes / 1024).toFixed(1) + ' KB' : data.bytes + ' B'));
      if (pageMeta.length) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: pageMeta.join(' · ') }));
    } else if (type === 'image_ocr') {
      if (data.error && !data.text) {
        shell.appendChild(el('div', { class: 'ai-tool-card-summary ai-tool-card-summary--warn', text: '未识别到文字：' + String(data.error).slice(0, 200) }));
      } else {
        var ocrBody = el('div', { class: 'ai-tool-card-ocr-text' });
        ocrBody.textContent = String(data.text || '').slice(0, 1200) || '（无文字）';
        shell.appendChild(ocrBody);
      }
      var ocrMeta = el('div', { class: 'ai-tool-card-meta ai-tool-card-ocr-meta' });
      var metaBits = [];
      if (data.file_name) metaBits.push(String(data.file_name).slice(0, 48));
      if (data.chars != null) metaBits.push(data.chars + ' 字');
      if (data.provider) metaBits.push(String(data.provider));
      ocrMeta.textContent = metaBits.join(' · ');
      if (metaBits.length) shell.appendChild(ocrMeta);
    } else if (type === 'make_file') {
      var mfName = el('div', { class: 'ai-tool-card-page-title', text: String(data.filename || '数据文件') });
      shell.appendChild(mfName);
      var mfMeta = [];
      if (data.rows != null) mfMeta.push(data.rows + ' 行数据');
      if (data.format) mfMeta.push(String(data.format).toUpperCase());
      if (mfMeta.length) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: mfMeta.join(' · ') }));
      if (data.data_url) {
        // ★ 2026-09-15 修复（P1-7）：data: URL 转 Blob 下载
        shell.appendChild(buildDownloadLink(
          String(data.data_url),
          String(data.filename || 'data'),
          '⬇ 下载 ' + String(data.filename || '文件')
        ));
      }
    } else if (type === 'clarify') {
      // 向用户确认的选项卡片：点一个选项就把它当作用户的下一条消息发出去。
      shell.classList.add('ai-clarify-card');
      var cqQuestion = String(data.question || '').slice(0, 200);
      if (cqQuestion) shell.appendChild(el('div', { class: 'ai-clarify-question', text: cqQuestion }));
      var cqOptions = (Array.isArray(data.options) ? data.options : []).map(function(o) { return String(o || '').slice(0, 40); }).filter(Boolean).slice(0, 4);
      var cqGroup = el('div', { class: 'ai-clarify-options', role: 'group', 'aria-label': cqQuestion || '请选择' });
      cqOptions.forEach(function(option) {
        var optionButton = el('button', { type: 'button', class: 'ai-clarify-option', text: option });
        optionButton.addEventListener('click', function() {
          if (shell.getAttribute('data-answered') === '1') return;
          if (S.sending) { notify('正在回复中，请稍候'); return; }
          var composer = S.inputEl;
          if (!composer) return;
          if (String(composer.value || '').trim()) { notify('输入框里还有未发送的内容，请先发送或清空后再选择'); return; }
          shell.setAttribute('data-answered', '1');
          optionButton.classList.add('is-chosen');
          cqGroup.querySelectorAll('button').forEach(function(other) { other.disabled = true; });
          composer.value = option;
          try { handleSendMessage(composer, S.sendBtnEl, S.messagesEl || messagesEl, null, undefined, { flightFrom: optionButton.getBoundingClientRect() }); }
          catch (eClarify) {
            shell.removeAttribute('data-answered');
            cqGroup.querySelectorAll('button').forEach(function(other) { other.disabled = false; });
            optionButton.classList.remove('is-chosen');
            composer.value = '';
            notify('发送失败，请重试');
          }
        });
        cqGroup.appendChild(optionButton);
      });
      shell.appendChild(cqGroup);
    } else if (type === 'link_list') {
      // 公开知识类工具的列表：标题是外链（只放行 http/https），摘要和元信息只当文字。
      var llList = el('div', { class: 'ai-tool-card-list' });
      (Array.isArray(data.results) ? data.results : []).slice(0, 12).forEach(function(item) {
        var llRow = el('div', { class: 'ai-tool-result ai-tool-result--link' });
        var llHref = '';
        try { var llu = new URL(String(item && item.url || '')); if (llu.protocol === 'https:' || llu.protocol === 'http:') llHref = llu.toString(); } catch (eLl) {}
        var llTitle = String(item && item.title || '结果').slice(0, 140);
        if (llHref) llRow.appendChild(el('a', { class: 'ai-tool-result-title-link', href: llHref, target: '_blank', rel: 'noopener noreferrer', text: llTitle }));
        else llRow.appendChild(el('b', { text: llTitle }));
        if (item && item.snippet) llRow.appendChild(el('span', { text: String(item.snippet).slice(0, 200) }));
        if (item && item.meta) llRow.appendChild(el('small', { class: 'ai-tool-result-meta', text: String(item.meta).slice(0, 120) }));
        llList.appendChild(llRow);
      });
      shell.appendChild(llList);
    } else if (type === 'info_card') {
      if (data.subtitle) shell.appendChild(el('div', { class: 'ai-tool-card-page-title', text: String(data.subtitle).slice(0, 160) }));
      var icUrl = '';
      try { var icu = new URL(String(data.url || '')); if (icu.protocol === 'https:' || icu.protocol === 'http:') icUrl = icu.toString(); } catch (eIc) {}
      if (data.text) { var icText = el('div', { class: 'ai-tool-card-summary' }); icText.style.whiteSpace = 'pre-wrap'; icText.textContent = String(data.text).slice(0, 3000); shell.appendChild(icText); }
      appendKvGrid((Array.isArray(data.facts) ? data.facts : []).slice(0, 14).map(function(pair) { return [String(pair && pair[0] || ''), String(pair && pair[1] || '')]; }));
      if (icUrl) shell.appendChild(el('a', { class: 'ai-tool-card-link', href: icUrl, target: '_blank', rel: 'noopener noreferrer', text: icUrl.length > 72 ? icUrl.slice(0, 72) + '…' : icUrl }));
    } else if (type === 'navigate' || type === 'research_offer') {
      // 小猫建议的下一步：只有点了按钮才会执行（跳转页面 / 开始深入研究）。
      shell.classList.add('ai-clarify-card');
      var navGroup = el('div', { class: 'ai-clarify-options', role: 'group' });
      var isOffer = type === 'research_offer';
      if (isOffer) {
        shell.appendChild(el('div', { class: 'ai-clarify-question', text: String(data.topic || '').slice(0, 200) }));
        if (data.note) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: String(data.note).slice(0, 120) }));
      }
      var navButton = el('button', { type: 'button', class: 'ai-clarify-option', text: isOffer ? '开始深入研究' : String(data.label || '打开').slice(0, 24) });
      navButton.addEventListener('click', function() {
        if (shell.getAttribute('data-answered') === '1') return;
        if (!isOffer) { runAiNavigate(data); return; }
        var topic = String(data.topic || '').slice(0, 300);
        if (topic.length < 6) { notify('研究主题太短'); return; }
        if (S._dtSending) { notify('正在进行另一项研究，请稍候'); return; }
        shell.setAttribute('data-answered', '1');
        navButton.disabled = true; navButton.classList.add('is-chosen'); navButton.textContent = '已开始研究';
        Promise.resolve(openDeepThinkPage()).then(function() { return handleDeepThinkPageSend(topic); }).catch(function(eStart) {
          console.warn('[AI] start research failed', eStart);
          shell.removeAttribute('data-answered'); navButton.disabled = false; navButton.classList.remove('is-chosen'); navButton.textContent = '开始深入研究';
          notify('没能开始研究，请重试');
        });
      });
      navGroup.appendChild(navButton);
      shell.appendChild(navGroup);
    } else if (type === 'rich_card') {
      var rcVariant = String(data.variant || '');
      if (rcVariant === 'compare') {
        var rcCols = (Array.isArray(data.columns) ? data.columns : []).slice(0, 6), rcTable = el('table', { class: 'ai-rich-table' });
        var rcHead = el('tr'); rcCols.forEach(function(col) { rcHead.appendChild(el('th', { text: String(col).slice(0, 30) })); });
        rcTable.appendChild(el('thead')).appendChild(rcHead);
        var rcBody = el('tbody');
        var rcRows = (Array.isArray(data.rows) ? data.rows : []).slice(0, 12);
        rcRows.forEach(function(row) { var tr = el('tr'); rcCols.forEach(function(col, ci) { tr.appendChild(el('td', { text: String(Array.isArray(row) && row[ci] != null ? row[ci] : '').slice(0, 80) })); }); rcBody.appendChild(tr); });
        rcTable.appendChild(rcBody);
        var rcScroll = el('div', { class: 'ai-rich-scroll' }); rcScroll.appendChild(rcTable); shell.appendChild(rcScroll);
        if (rcCols.length) {
          var rcCopyBtn = el('button', { type: 'button', class: 'ai-rich-copy-btn', text: '复制表格' });
          rcCopyBtn.addEventListener('click', function() {
            var escCell = function(s) { return String(s == null ? '' : s).replace(/\|/g, '\\|').replace(/\r?\n/g, ' '); };
            var mdLines = [
              '| ' + rcCols.map(escCell).join(' | ') + ' |',
              '| ' + rcCols.map(function() { return '---'; }).join(' | ') + ' |'
            ].concat(rcRows.map(function(row) {
              return '| ' + rcCols.map(function(_, ci) { return escCell(Array.isArray(row) ? row[ci] : ''); }).join(' | ') + ' |';
            }));
            if (navigator.clipboard && navigator.clipboard.writeText) {
              navigator.clipboard.writeText(mdLines.join('\n')).then(function() { notify('已复制 Markdown 表格'); }).catch(function() { notify('复制失败'); });
            }
          });
          shell.appendChild(rcCopyBtn);
        }
      } else if (rcVariant === 'timeline') {
        var rcTl = el('ol', { class: 'ai-rich-timeline' });
        (Array.isArray(data.items) ? data.items : []).slice(0, 20).forEach(function(item) {
          var li = el('li'); li.appendChild(el('span', { class: 'ai-rich-time', text: String(item && item.time || '').slice(0, 30) }));
          var box = el('div', { class: 'ai-rich-body' }); box.appendChild(el('b', { text: String(item && item.title || '').slice(0, 80) }));
          if (item && item.detail) box.appendChild(el('span', { text: String(item.detail).slice(0, 160) }));
          li.appendChild(box); rcTl.appendChild(li);
        });
        shell.appendChild(rcTl);
      } else if (rcVariant === 'checklist') {
        var rcCk = el('ul', { class: 'ai-rich-checklist' });
        (Array.isArray(data.items) ? data.items : []).slice(0, 20).forEach(function(item) {
          var doneState = !!(item && item.done);
          var li = el('li', { class: 'ai-rich-check-item' + (doneState ? ' is-done' : ''), role: 'checkbox', tabindex: '0', 'aria-checked': doneState ? 'true' : 'false' });
          var boxMark = el('span', { class: 'ai-rich-check', 'aria-hidden': 'true', text: doneState ? '✓' : '' });
          li.appendChild(boxMark);
          li.appendChild(el('span', { text: String(item && item.text || '').slice(0, 120) }));
          function toggleCheck() {
            doneState = !doneState;
            li.classList.toggle('is-done', doneState);
            li.setAttribute('aria-checked', doneState ? 'true' : 'false');
            boxMark.textContent = doneState ? '✓' : '';
          }
          li.addEventListener('click', toggleCheck);
          li.addEventListener('keydown', function(ev) { if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); toggleCheck(); } });
          rcCk.appendChild(li);
        });
        shell.appendChild(rcCk);
      } else if (rcVariant === 'stats') {
        var rcSt = el('div', { class: 'ai-rich-stats' });
        (Array.isArray(data.items) ? data.items : []).slice(0, 8).forEach(function(item) {
          var tile = el('div', { class: 'ai-rich-stat' });
          tile.appendChild(el('b', { text: String(item && item.value || '').slice(0, 40) }));
          tile.appendChild(el('span', { text: String(item && item.label || '').slice(0, 30) }));
          if (item && item.note) tile.appendChild(el('small', { text: String(item.note).slice(0, 60) }));
          rcSt.appendChild(tile);
        });
        shell.appendChild(rcSt);
      }
    } else if (type === 'task_plan') {
      // ★ 2026-12-03 任务模式实时看板：支持步骤状态、进度条与同 plan_id 原地刷新
      var tpKey = String(data.plan_id || 'default').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'default';
      shell.classList.add('ai-task-board');
      shell.setAttribute('data-plan-id', tpKey);
      var tpHead = el('div', { class: 'ai-task-board-head' });
      var tpGoalEl = el('div', { class: 'ai-task-board-goal' });
      var tpBadgeEl = el('span', { class: 'ai-task-board-badge' });
      var tpToggleBtn = el('button', { type: 'button', class: 'ai-task-board-toggle', text: '收起', 'aria-expanded': 'true' });
      var tpHeadRight = el('div', { class: 'ai-task-board-head-right' });
      tpHeadRight.append(tpBadgeEl, tpToggleBtn);
      tpHead.append(tpGoalEl, tpHeadRight);
      var tpBarWrap = el('div', { class: 'ai-task-board-bar', 'aria-hidden': 'true' });
      var tpBarFill = el('i');
      tpBarWrap.appendChild(tpBarFill);
      var tpSummaryEl = el('div', { class: 'ai-task-board-summary' });
      var tpBodyList = el('ol', { class: 'ai-task-board-steps' });
      tpToggleBtn.addEventListener('click', function() {
        var collapsed = shell.classList.toggle('is-collapsed');
        tpToggleBtn.textContent = collapsed ? '展开' : '收起';
        tpToggleBtn.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
      shell.append(tpHead, tpBarWrap, tpSummaryEl, tpBodyList);
      function renderTaskBoardState(d) {
        d = d || {};
        var items = Array.isArray(d.items) && d.items.length
          ? d.items
          : (Array.isArray(d.steps) ? d.steps : []).map(function(s) {
              return typeof s === 'object' && s ? s : { title: String(s || ''), status: 'pending', detail: '' };
            });
        items = items.slice(0, 10);
        var doneCnt = 0;
        items.forEach(function(it) { if (it.status === 'done' || it.status === 'skipped') doneCnt++; });
        var pct = items.length ? Math.round((doneCnt * 100) / items.length) : 0;
        tpGoalEl.textContent = String(d.goal || '任务执行计划').slice(0, 200);
        tpBadgeEl.textContent = doneCnt + '/' + items.length + (pct >= 100 ? ' · 已完成' : (' · ' + pct + '%'));
        tpBadgeEl.classList.toggle('is-complete', items.length > 0 && doneCnt >= items.length);
        tpBarFill.style.width = pct + '%';
        if (d.summary) {
          tpSummaryEl.textContent = String(d.summary).slice(0, 180);
          tpSummaryEl.hidden = false;
        } else {
          tpSummaryEl.textContent = '';
          tpSummaryEl.hidden = true;
        }
        tpBodyList.innerHTML = '';
        var statusIcons = { done: '✓', in_progress: '●', failed: '!', skipped: '—', pending: '' };
        items.forEach(function(it, idx) {
          var st = String(it.status || 'pending');
          if (!/^(pending|in_progress|done|failed|skipped)$/.test(st)) st = 'pending';
          var li = el('li', { class: 'ai-task-step is-' + st });
          var dot = el('span', { class: 'ai-task-step-dot', 'aria-hidden': 'true', text: statusIcons[st] != null ? statusIcons[st] : '' });
          var copy = el('div', { class: 'ai-task-step-copy' });
          copy.appendChild(el('span', { class: 'ai-task-step-title', text: (idx + 1) + '. ' + String(it.title || '').slice(0, 160) }));
          if (it.detail) copy.appendChild(el('small', { class: 'ai-task-step-detail', text: String(it.detail).slice(0, 160) }));
          li.append(dot, copy);
          tpBodyList.appendChild(li);
        });
      }
      renderTaskBoardState(data);
      shell._updateTaskBoard = renderTaskBoardState;
    } else if (type === 'artifact') {
      // ★ 2026-12-03 交互式画布 / Muse 预览卡（HTML 零源沙箱 iframe / SVG / Markdown）
      var artKind = String(data.kind || 'html').toLowerCase();
      var artTitle = String(data.title || cardTitle || '交互画布').slice(0, 80);
      var artDesc = String(data.description || '').slice(0, 200);
      var artCode = String(data.code || '');
      var artHeight = Math.min(720, Math.max(220, parseInt(data.height, 10) || 420));
      var kindLabels = { html: 'HTML 交互画布', svg: 'SVG 矢量画布', markdown: '文档画布' };
      var kindExts = { html: '.html', svg: '.svg', markdown: '.md' };
      var kindMimes = { html: 'text/html;charset=utf-8', svg: 'image/svg+xml;charset=utf-8', markdown: 'text/markdown;charset=utf-8' };
      shell.classList.add('ai-artifact-card');

      function buildArtifactSrcdoc(raw) {
        var csp = '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; script-src \'unsafe-inline\'; style-src \'unsafe-inline\'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src \'none\'; form-action \'none\';">';
        var cleaned = String(raw || '').replace(/<base\b[^>]*>/gi, '');
        if (/<head\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<head\b[^>]*>/i, function(m) { return m + csp; });
        if (/<html\b[^>]*>/i.test(cleaned)) return cleaned.replace(/<html\b[^>]*>/i, function(m) { return m + '<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + csp + '</head>'; });
        return '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' + csp + '<style>html,body{margin:0;padding:12px;box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;}</style></head><body>' + cleaned + '</body></html>';
      }
      function populateArtifactStage(stage, isFull) {
        stage.innerHTML = '';
        if (artKind === 'html') {
          var frame = el('iframe', {
            class: 'ai-artifact-frame',
            sandbox: 'allow-scripts',
            referrerpolicy: 'no-referrer',
            loading: 'lazy',
            title: artTitle
          });
          frame.style.height = isFull ? '100%' : (artHeight + 'px');
          frame.srcdoc = buildArtifactSrcdoc(artCode);
          stage.appendChild(frame);
        } else if (artKind === 'svg') {
          var svgBox = el('div', { class: 'ai-artifact-svg-stage' });
          var safeArtSvg = sanitizeSvgMarkup(artCode);
          if (safeArtSvg) svgBox.innerHTML = safeArtSvg;
          else svgBox.appendChild(el('div', { class: 'ai-tool-card-meta', text: '无法安全预览该 SVG，请切换到代码视图查看' }));
          stage.appendChild(svgBox);
        } else {
          var mdBox = el('div', { class: 'ai-artifact-md-stage ai-msg-content' });
          mdBox.innerHTML = renderMarkdown(artCode, false);
          stage.appendChild(mdBox);
        }
      }
      function downloadArtifact() {
        try {
          var safeName = (artTitle.replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 48) || 'artifact') + (kindExts[artKind] || '.txt');
          var blob = new Blob([artCode], { type: kindMimes[artKind] || 'text/plain;charset=utf-8' });
          var blobUrl = URL.createObjectURL(blob);
          var a = document.createElement('a');
          a.href = blobUrl; a.download = safeName; a.rel = 'noopener';
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function() { try { URL.revokeObjectURL(blobUrl); } catch (_) {} }, 1500);
        } catch (_) { notify('下载失败'); }
      }
      function copyArtifact() {
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(artCode).then(function() { notify('已复制作品源码'); }).catch(function() { notify('复制失败'); });
        }
      }
      function openArtifactFullscreen() {
        var existing = document.getElementById('aiArtifactModal');
        if (existing) existing.remove();
        var modal = el('div', { id: 'aiArtifactModal', class: 'ai-artifact-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': artTitle });
        var box = el('div', { class: 'ai-artifact-modal-box' });
        var topBar = el('div', { class: 'ai-artifact-modal-head' });
        var titleWrap = el('div', { class: 'ai-artifact-modal-title-wrap' });
        titleWrap.append(el('span', { class: 'ai-artifact-kind-badge', text: kindLabels[artKind] || artKind.toUpperCase() }), el('strong', { text: artTitle }));
        var ops = el('div', { class: 'ai-artifact-ops' });
        var fullMode = 'preview';
        var btnPrev = el('button', { type: 'button', class: 'ai-artifact-btn is-active', text: '预览' });
        var btnCode = el('button', { type: 'button', class: 'ai-artifact-btn', text: '源码' });
        var btnCopy = el('button', { type: 'button', class: 'ai-artifact-btn', text: '复制' });
        var btnDl = el('button', { type: 'button', class: 'ai-artifact-btn', text: '下载' });
        var btnClose = el('button', { type: 'button', class: 'ai-artifact-btn is-close', text: '关闭', 'aria-label': '关闭全屏画布' });
        ops.append(btnPrev, btnCode, btnCopy, btnDl, btnClose);
        topBar.append(titleWrap, ops);
        var fullStage = el('div', { class: 'ai-artifact-modal-stage' });
        var fullPre = el('pre', { class: 'ai-artifact-code', hidden: true });
        fullPre.appendChild(el('code', { text: artCode }));
        populateArtifactStage(fullStage, true);
        function setFullMode(m) {
          fullMode = m;
          btnPrev.classList.toggle('is-active', m === 'preview');
          btnCode.classList.toggle('is-active', m === 'code');
          fullStage.hidden = m !== 'preview';
          fullPre.hidden = m !== 'code';
        }
        btnPrev.addEventListener('click', function() { setFullMode('preview'); });
        btnCode.addEventListener('click', function() { setFullMode('code'); });
        btnCopy.addEventListener('click', copyArtifact);
        btnDl.addEventListener('click', downloadArtifact);
        function closeModal() {
          document.removeEventListener('keydown', onEsc);
          if (modal.parentNode) modal.remove();
        }
        function onEsc(ev) { if (ev.key === 'Escape') { ev.preventDefault(); closeModal(); } }
        btnClose.addEventListener('click', closeModal);
        modal.addEventListener('click', function(ev) { if (ev.target === modal) closeModal(); });
        document.addEventListener('keydown', onEsc);
        box.append(topBar, fullStage, fullPre);
        modal.appendChild(box);
        document.body.appendChild(modal);
      }

      var artBar = el('div', { class: 'ai-artifact-toolbar' });
      var artMetaWrap = el('div', { class: 'ai-artifact-meta' });
      artMetaWrap.appendChild(el('span', { class: 'ai-artifact-kind-badge', text: kindLabels[artKind] || artKind.toUpperCase() }));
      if (artDesc) artMetaWrap.appendChild(el('span', { class: 'ai-artifact-desc', text: artDesc }));
      var artOps = el('div', { class: 'ai-artifact-ops' });
      var tabPreview = el('button', { type: 'button', class: 'ai-artifact-btn is-active', text: '预览' });
      var tabCode = el('button', { type: 'button', class: 'ai-artifact-btn', text: '源码' });
      var btnExpand = el('button', { type: 'button', class: 'ai-artifact-btn', text: '全屏' });
      var btnArtCopy = el('button', { type: 'button', class: 'ai-artifact-btn', text: '复制' });
      var btnArtDl = el('button', { type: 'button', class: 'ai-artifact-btn', text: '下载' });
      artOps.append(tabPreview, tabCode, btnExpand, btnArtCopy, btnArtDl);
      artBar.append(artMetaWrap, artOps);

      var artStage = el('div', { class: 'ai-artifact-stage' });
      var artCodePre = el('pre', { class: 'ai-artifact-code', hidden: true });
      artCodePre.appendChild(el('code', { text: artCode }));
      populateArtifactStage(artStage, false);

      tabPreview.addEventListener('click', function() {
        tabPreview.classList.add('is-active'); tabCode.classList.remove('is-active');
        artStage.hidden = false; artCodePre.hidden = true;
      });
      tabCode.addEventListener('click', function() {
        tabCode.classList.add('is-active'); tabPreview.classList.remove('is-active');
        artStage.hidden = true; artCodePre.hidden = false;
      });
      btnExpand.addEventListener('click', openArtifactFullscreen);
      btnArtCopy.addEventListener('click', copyArtifact);
      btnArtDl.addEventListener('click', downloadArtifact);
      shell.append(artBar, artStage, artCodePre);
    } else if (type === 'make_chart') {
      // 图表卡片：优先展示栅格化 PNG，回退到内联 SVG
      if (data.title) shell.appendChild(el('div', { class: 'ai-tool-card-page-title', text: String(data.title).slice(0, 120) }));
      var mcWrap = el('div', { class: 'ai-tool-card-chart' });
      if (data.image) {
        // ★ 2026-09-26（审计 AI 前端 P2-8）：src 走协议白名单（此前无校验）
        var mcImgSrc = (typeof sanitizeUrl === 'function') ? sanitizeUrl(String(data.image)) : '';
        if (mcImgSrc) {
          var mcImg = el('img', {
            class: 'ai-tool-card-chart-img',
            src: mcImgSrc,
            alt: String(data.title || data.chart_type || '图表'),
            loading: 'lazy'
          });
          mcWrap.appendChild(mcImg);
        }
      } else if (data.svg) {
        // ★ 2026-09-26（审计 AI 前端 P1-2/P2-4）：放弃"正则黑名单过滤 SVG"。
        //   黑名单已被证明可绕：未闭合 <foreignObject> 不命中、拼接标签击穿单趟正则、
        //   href 正则强制要求引号、实体编码 jav&#x61;script: 也不命中。这里改为
        //   **白名单重建**：DOMParser 解析（XML 文档中的脚本不会执行），只保留
        //   图表需要的元素/属性，逐个丢弃 on* 与任何 href/xlink:href。
        var safeSvg = sanitizeSvgMarkup(String(data.svg));
        if (safeSvg) mcWrap.innerHTML = safeSvg;
      }
      if (mcWrap.childNodes.length) shell.appendChild(mcWrap);
      var mcBits = [];
      var mcTypeName = { bar: '柱状图', line: '折线图', pie: '饼图', scatter: '散点图' }[String(data.chart_type || '')] || '';
      if (mcTypeName) mcBits.push(mcTypeName);
      if (Array.isArray(data.series)) {
        var mcPt = 0;
        data.series.forEach(function(s) { if (s && Array.isArray(s.data)) mcPt += s.data.length; });
        if (mcPt) mcBits.push(mcPt + ' 个数据点');
      }
      if (!data.image && data.rasterized === false) mcBits.push('矢量图');
      if (mcBits.length) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: mcBits.join(' · ') }));
    } else if (type === 'generate_pdf') {
      // ★ 2026-09-13：中文内容改由后端以 HTML 交付（PDF 内置字体无 CJK 字形），
      //   卡片需按 format / is_html_delivery 自适应文案与提示，避免用户以为下载到的是 PDF。
      var gpHtml = data.is_html_delivery === true || String(data.format || '').toLowerCase() === 'html';
      var gpFallbackName = gpHtml ? '文档.html' : '文档.pdf';
      shell.appendChild(el('div', { class: 'ai-tool-card-page-title', text: String(data.filename || gpFallbackName) }));
      var pdfMeta = [];
      if (data.bytes) pdfMeta.push(data.bytes > 1048576 ? (data.bytes / 1048576).toFixed(2) + ' MB' : Math.round(data.bytes / 1024) + ' KB');
      if (data.blocks) pdfMeta.push(data.blocks + ' 个内容块');
      pdfMeta.push(gpHtml ? 'HTML 文档' : 'PDF');
      shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: pdfMeta.join(' · ') }));
      if (data.data_url) {
        // ★ 2026-09-15 修复（P1-7）：改用 buildDownloadLink，把 data: URL 转 Blob 下载
        shell.appendChild(buildDownloadLink(
          String(data.data_url),
          String(data.filename || gpFallbackName),
          '⬇ 下载 ' + String(data.filename || (gpHtml ? '文档' : 'PDF 文档'))
        ));
      }
      if (gpHtml) {
        shell.appendChild(el('div', {
          class: 'ai-tool-card-meta',
          text: '提示：下载后用浏览器打开，选择「打印 → 另存为 PDF」即可得到中文 PDF'
        }));
      }
    } else if (type === 'qr_code') {
      var qcWrap = el('div', { class: 'ai-tool-card-qr' });
      if (data.image) {
        qcWrap.appendChild(el('img', {
          class: 'ai-tool-card-qr-img',
          src: String(data.image),
          alt: '二维码',
          loading: 'lazy'
        }));
      }
      shell.appendChild(qcWrap);
      if (data.text) shell.appendChild(el('div', { class: 'ai-tool-card-summary ai-tool-card-qr-text', text: String(data.text).slice(0, 300) }));
      var qcBits = [];
      if (data.version) qcBits.push('版本 ' + data.version);
      if (data.format) qcBits.push(String(data.format).toUpperCase());
      if (qcBits.length) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: qcBits.join(' · ') }));
      if (data.image) {
        // ★ 审计修复：下载链接的 href 此前直接取服务端字符串，未经协议白名单
        //   （同文件 page_read/page_meta 分支均已限定协议）。若字段被污染为
        //   javascript: URI，点击"保存二维码"即执行脚本。现仅放行 https/http
        //   与 data:image/*。
        var _qrHrefRaw = String(data.image);
        var _qrSafeHref = '';
        if (/^data:image\//i.test(_qrHrefRaw)) {
          _qrSafeHref = _qrHrefRaw;
        } else {
          try {
            var _qrUrl = new URL(_qrHrefRaw, location.href);
            if (_qrUrl.protocol === 'https:' || _qrUrl.protocol === 'http:') _qrSafeHref = _qrUrl.href;
          } catch (e) {}
        }
        if (_qrSafeHref) shell.appendChild(el('a', {
          class: 'ai-tool-card-link',
          href: _qrSafeHref,
          download: 'qrcode.' + String(data.format || 'png'),
          text: '⬇ 保存二维码'
        }));
      }
    } else if (type === 'image_process') {
      shell.appendChild(el('div', { class: 'ai-tool-card-page-title', text: String(data.filename || '图片') }));
      if (data.data_url) {
        shell.appendChild(el('div', { class: 'ai-tool-card-imgwrap' }).appendChild(el('img', {
          class: 'ai-tool-card-img',
          src: String(data.data_url),
          alt: String(data.filename || '处理后的图片'),
          loading: 'lazy'
        })).parentNode);
      }
      var ipBits = [];
      if (data.width && data.height) ipBits.push(data.width + ' × ' + data.height);
      if (data.format) ipBits.push(String(data.format).toUpperCase());
      if (data.bytes) ipBits.push(data.bytes > 1048576 ? (data.bytes / 1048576).toFixed(2) + ' MB' : Math.round(data.bytes / 1024) + ' KB');
      if (data.original_bytes && data.bytes) {
        var ipDiff = data.original_bytes - data.bytes;
        ipBits.push(ipDiff >= 0 ? '压缩 ' + Math.round((ipDiff / data.original_bytes) * 100) + '%' : '增大 ' + Math.round((Math.abs(ipDiff) / data.original_bytes) * 100) + '%');
      }
      if (ipBits.length) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: ipBits.join(' · ') }));
      if (data.data_url) {
        // ★ 2026-09-15 修复（P1-7）：data: URL 转 Blob 下载
        shell.appendChild(buildDownloadLink(
          String(data.data_url),
          String(data.filename || 'image'),
          '⬇ 下载 ' + String(data.filename || '图片')
        ));
      }
    } else if (type === 'page_meta') {
      shell.appendChild(el('div', { class: 'ai-tool-card-page-title', text: String(data.title || data.url || '网页').slice(0, 160) }));
      if (data.site_name) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: String(data.site_name).slice(0, 80) }));
      if (data.url) {
        var pmHref = '';
        try {
          var pmU = new URL(String(data.url));
          if (pmU.protocol === 'https:' || pmU.protocol === 'http:') pmHref = pmU.toString();
        } catch (ePmU) {}
        if (pmHref) {
          shell.appendChild(el('a', {
            class: 'ai-tool-card-link',
            href: pmHref,
            target: '_blank',
            rel: 'noopener noreferrer',
            text: pmHref.length > 72 ? pmHref.slice(0, 72) + '…' : pmHref
          }));
        }
      }
      if (data.description) shell.appendChild(el('div', { class: 'ai-tool-card-summary', text: String(data.description).slice(0, 360) }));
      if (data.image) {
        var pmImgHref = '';
        try {
          var pmIU = new URL(String(data.image), String(data.url || 'https://x/'));
          if (pmIU.protocol === 'https:' || pmIU.protocol === 'http:') pmImgHref = pmIU.toString();
        } catch (ePmI) {}
        if (pmImgHref) {
          shell.appendChild(el('div', { class: 'ai-tool-card-imgwrap' }).appendChild(el('img', {
            class: 'ai-tool-card-img',
            src: pmImgHref,
            alt: '预览图',
            loading: 'lazy'
          })).parentNode);
        }
      }
    } else if (type === 'markdown_table') {
      var mtRows = Array.isArray(data.rows_data) ? data.rows_data : (Array.isArray(data.rows) ? data.rows : null);
      if (mtRows && mtRows.length && typeof mtRows[0] === 'object') {
        var mtHeaders = Array.isArray(data.headers) ? data.headers : Object.keys(mtRows[0]);
        var mtTable = el('table', { class: 'ai-tool-card-table' });
        var mtThead = el('thead');
        var mtHr = el('tr');
        mtHeaders.forEach(function(h) { mtHr.appendChild(el('th', { text: String(h) })); });
        mtThead.appendChild(mtHr);
        mtTable.appendChild(mtThead);
        var mtTbody = el('tbody');
        mtRows.slice(0, 100).forEach(function(r) {
          var tr = el('tr');
          mtHeaders.forEach(function(h) { tr.appendChild(el('td', { text: String(r[h] === undefined || r[h] === null ? '' : r[h]) })); });
          mtTbody.appendChild(tr);
        });
        mtTable.appendChild(mtTbody);
        shell.appendChild(mtTable);
      } else if (data.markdown) {
        // 退化：直接渲染 Markdown 文本（等宽字体，保留表格视觉）
        var mtPre = el('pre', { class: 'ai-tool-card-mdtable' });
        mtPre.textContent = String(data.markdown).slice(0, 8000);
        shell.appendChild(mtPre);
      }
      if (data.rows) shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: data.rows + ' 行数据' }));
    } else if (type === 'web_search' && Array.isArray(data.results)) {
      if (data.query) {
        shell.appendChild(el('div', { class: 'ai-tool-card-meta', text: '搜索：' + String(data.query).slice(0, 120) }));
      }
      var webList = el('div', { class: 'ai-tool-card-list' });
      data.results.slice(0, 12).forEach(function(item) {
        var row = el('div', { class: 'ai-tool-result ai-tool-result--link' });
        var href = '';
        try {
          var wu = new URL(String(item.url || ''));
          if (wu.protocol === 'https:' || wu.protocol === 'http:') href = wu.toString();
        } catch (e2) {}
        if (href) {
          row.appendChild(el('a', {
            class: 'ai-tool-result-title-link',
            href: href,
            target: '_blank',
            rel: 'noopener noreferrer',
            text: String(item.title || item.url || '结果').slice(0, 120)
          }));
        } else {
          row.appendChild(el('b', { text: String(item.title || '结果').slice(0, 120) }));
        }
        if (item.snippet) row.appendChild(el('span', { text: String(item.snippet).slice(0, 180) }));
        if (item.source) row.appendChild(el('small', { class: 'ai-tool-result-meta', text: String(item.source) }));
        webList.appendChild(row);
      });
      shell.appendChild(webList);
    } else if (Array.isArray(data.results)) {
      var compactResults = type === 'search_results';
      var allResults = data.results.slice(0, compactResults ? 40 : 20);
      var initialResults = compactResults ? Math.min(4, allResults.length) : allResults.length;
      var list = el('div', { class: 'ai-tool-card-list' + (compactResults ? ' is-compact' : '') });
      var moreList = null;
      allResults.forEach(function(item, index) {
        var result = el('button', { class: 'ai-tool-result', type: 'button' });
        result.appendChild(el('b', { text: String(item.title || item.source || '结果') }));
        result.appendChild(el('span', { text: String(item.snippet || '').slice(0, 180) }));
        var resultMeta = buildAiSearchMeta(item);
        if (resultMeta) result.appendChild(el('small', { class: 'ai-tool-result-meta', text: resultMeta }));
        result.addEventListener('click', function() {
          openAiSearchTarget(item);
        });
        if (index < initialResults) list.appendChild(result);
        else {
          // 站内结果常常几十条，默认只留前四条，其余收在「展开全部」后面。
          if (!moreList) { moreList = el('div', { class: 'ai-tool-card-more', hidden: true }); list.appendChild(moreList); }
          moreList.appendChild(result);
        }
      });
      if (moreList) {
        var moreBtn = el('button', { type: 'button', class: 'ai-tool-card-more-btn', text: '展开全部 ' + allResults.length + ' 条' });
        moreBtn.addEventListener('click', function() {
          var open = moreList.hasAttribute('hidden');
          if (open) moreList.removeAttribute('hidden');
          else moreList.setAttribute('hidden', '');
          moreBtn.textContent = open ? '收起' : ('展开全部 ' + allResults.length + ' 条');
        });
        list.appendChild(moreBtn);
      }
      shell.appendChild(list);
    } else if (data.payload && data.payload.args) {
      var args = data.payload.args;
      var summary = [];
      ['target_user', 'title', 'module', 'severity', 'status', 'content', 'body'].forEach(function(key) {
        if (args[key]) summary.push(key + '：' + String(args[key]).slice(0, 240));
      });
      if (summary.length) shell.appendChild(el('div', { class: 'ai-tool-card-summary', text: summary.join('\n') }));
    } else if (data.task || data.draft || data.message || data.announcement) {
      shell.appendChild(el('div', { class: 'ai-tool-card-summary', text: '操作已完成。' }));
    }

    var compactKinds = { weather:1,time:1,calculate:1,unit_convert:1,exchange_rate:1,stock_quote:1,page_read:1,page_meta:1,web_search:1,search_results:1 };
    if (compactKinds[type]) {
      var resultDetails = el('details', { class:'ai-tool-data-details' });
      // 站内搜索结果和网页搜索一样默认折成一行「找到 N 条…」，点开才展开列表，不再整块铺在对话里占位置。
      var detailsLabel = '查看数据';
      if (Array.isArray(data.results)) {
        if (type === 'web_search') detailsLabel = '找到 ' + data.results.length + ' 个网页';
        else if (type === 'search_results') detailsLabel = '找到 ' + data.results.length + ' 条站内结果';
      }
      resultDetails.appendChild(el('summary', { text: detailsLabel }));
      // 「查看数据」这类没有信息量的摘要不显示：时间轴里只留「调用了什么」，点这一行直接展开数据。
      // 有条数的（找到 N 个网页 / N 条站内结果）保留条数文字。
      resultDetails.classList.add(detailsLabel === '查看数据' ? 'is-silent' : 'has-count');
      resultDetails.appendChild(shell);
      var step = null;
      var toolNames = { weather:'get_weather',time:'get_current_time',calculate:'calculate',unit_convert:'convert_units',exchange_rate:'get_exchange_rate',stock_quote:'get_stock_quote',page_read:'read_web_page',page_meta:'page_meta',task_plan:'task_plan',web_search:'search_web' };
      var candidates = messagesEl.querySelectorAll('.ai-tool-step');
      for (var ci = candidates.length - 1; ci >= 0; ci--) {
        var candidateName = candidates[ci].getAttribute('data-tool-name') || '';
        var nameMatches = type === 'search_results' ? (/^search_/.test(candidateName) && !TOOL_WEBSEARCH_KINDS[candidateName]) : candidateName === toolNames[type];
        if (card.tool_call_id ? candidates[ci].getAttribute('data-tool-call-id') === String(card.tool_call_id) : nameMatches) { step=candidates[ci];break; }
      }
      if (step) {
        step.querySelector('.ai-tool-step-body').appendChild(resultDetails);
        // 这一行本身就是展开开关：点调用的内容（如「福州天气」）就能看数据，键盘用 Enter / 空格。
        resultDetails.classList.add('is-row-toggle');
        step.classList.add('is-expandable');
        var rowToggle = step.querySelector('.ai-tool-step-detail') || step.querySelector('.ai-tool-step-title');
        if (rowToggle) {
          rowToggle.setAttribute('role', 'button');
          rowToggle.setAttribute('tabindex', '0');
          rowToggle.setAttribute('aria-expanded', resultDetails.open ? 'true' : 'false');
          resultDetails.addEventListener('toggle', function() { rowToggle.setAttribute('aria-expanded', resultDetails.open ? 'true' : 'false'); });
        }
      }
      else if (insertBeforeNode && insertBeforeNode.parentNode) insertBeforeNode.parentNode.insertBefore(resultDetails, insertBeforeNode);
      else messagesEl.appendChild(resultDetails);
    } else if (insertBeforeNode && insertBeforeNode.parentNode) {
      insertBeforeNode.parentNode.insertBefore(shell, insertBeforeNode);
    } else {
      messagesEl.appendChild(shell);
    }
    try {
      var scroller = messagesEl && messagesEl.classList && messagesEl.classList.contains('ai-messages')
        ? messagesEl
        : (messagesEl && messagesEl.closest && messagesEl.closest('.ai-messages'));
      if (scroller) scrollToBottom(scroller, false);
    } catch (eScroll) {}
    return shell;
  }

  var AI_SEARCH_SOURCES = ['posts', 'comments', 'photos', 'dm', 'ai_history', 'users'];

  function closeSiteSearch() {
    var panel = document.getElementById('aiSiteSearchPanel');
    if (panel) {
      panel.classList.add('hidden');
      panel.classList.remove('active');
      panel.setAttribute('aria-hidden', 'true');
    }
    updateSecondaryPageState(false, 'site-search');
    // cancel any ongoing search request
    if (S.siteSearchCtrl) {
      try { S.siteSearchCtrl.abort(); } catch (e) {}
      S.siteSearchCtrl = null;
    }
    S.siteSearchRequestId = (S.siteSearchRequestId || 0) + 1;
    S.siteSearchLifecycleId = (S.siteSearchLifecycleId || 0) + 1;
  }

  function selectedSiteSearchSources() {
    var selected = [];
    var buttons = document.querySelectorAll('[data-ai-search-source].is-selected');
    for (var i = 0; i < buttons.length; i++) {
      var source = buttons[i].getAttribute('data-ai-search-source');
      if (AI_SEARCH_SOURCES.indexOf(source) >= 0) selected.push(source);
    }
    return selected;
  }

  function renderSiteSearchResults(results) {
    var host = document.getElementById('aiSiteSearchResults');
    if (!host) return;
    host.innerHTML = '';
    (Array.isArray(results) ? results : []).slice(0, 40).forEach(function(item) {
      var result = el('button', { type: 'button', class: 'ai-site-search-result' });
      result.appendChild(el('b', { text: String(item.title || item.source || '搜索结果') }));
      if (item.snippet) result.appendChild(el('span', { text: String(item.snippet).slice(0, 280) }));
      var meta = buildAiSearchMeta(item);
      if (meta) result.appendChild(el('small', { text: meta }));
      result.addEventListener('click', function() { openAiSearchTarget(item); });
      host.appendChild(result);
    });
  }

  function renderSiteSearchLoading() {
    var host = document.getElementById('aiSiteSearchResults');
    if (!host) return;
    host.innerHTML = '';
    host.classList.add('is-loading');
    host.setAttribute('aria-busy', 'true');
    for (var i = 0; i < 3; i++) {
      var row = el('div', { class: 'ai-site-search-skeleton', 'aria-hidden': 'true' });
      row.appendChild(el('i'));
      row.appendChild(el('i'));
      row.appendChild(el('i'));
      host.appendChild(row);
    }
  }

  async function runSiteSearch() {
    var searchOwner = customModelIdentity();
    var input = document.getElementById('aiSiteSearchInput');
    var status = document.getElementById('aiSiteSearchStatus');
    var submit = document.querySelector('#aiSiteSearchForm button[type="submit"]');
    var query = String(input && input.value || '').trim();
    var sources = selectedSiteSearchSources();
    if (!query) {
      if (status) status.textContent = '请输入要查找的关键词。';
      if (input) input.focus();
      return;
    }
    if (!sources.length) {
      if (status) status.textContent = '请至少选择一个搜索范围。';
      return;
    }
    // cancel previous search
    if (S.siteSearchCtrl) { try { S.siteSearchCtrl.abort(); } catch (e) {} }
    var controller = new AbortController();
    S.siteSearchCtrl = controller;
    S.siteSearchRequestId = (S.siteSearchRequestId || 0) + 1;
    var requestId = S.siteSearchRequestId;
    var lifecycleId = S.siteSearchLifecycleId;
    function currentSearch() { return requestId === S.siteSearchRequestId && lifecycleId === S.siteSearchLifecycleId && customModelIdentityCurrent(searchOwner); }
    var querySnapshot = query;
    var sourcesSnapshot = sources.slice();
    if (submit) submit.disabled = true;
    renderSiteSearchLoading();
    if (status) status.textContent = '正在检索站内内容…';
    var startTime = Date.now();
    try {
      var response = await apiRequest('POST', '/site-search', { query: query, sources: sources, limit: 40 }, { signal: S.siteSearchCtrl.signal });
      if (!currentSearch()) return;
      // guard: check if this request is still valid
      if (requestId !== S.siteSearchRequestId || lifecycleId !== S.siteSearchLifecycleId || query !== querySnapshot || sources.join(',') !== sourcesSnapshot.join(',')) return;
      var data = response && response.data;
      if (!response || !response.ok || !data || !data.ok) throw new Error(response && response.error || data && data.error || '搜索失败');
      var elapsed = Date.now() - startTime;
      // guard again before rendering
      if (requestId !== S.siteSearchRequestId || lifecycleId !== S.siteSearchLifecycleId) return;
      renderSiteSearchResults(data.results);
      var msg = data.results && data.results.length ? '找到 ' + data.results.length + ' 条相关内容（' + elapsed + 'ms）。' : '没有找到相关内容。';
      if (data.source_errors && data.source_errors.length) {
        msg += ' 部分范围搜索失败：' + data.source_errors.map(function(e) { return e.message; }).join('；');
      }
      if (status) status.textContent = msg;
    } catch (e) {
      if (!currentSearch()) return;
      if (e && e.name === 'AbortError') { if (status) status.textContent = ''; return; }
      renderSiteSearchResults([]);
      var message = (e && e.message) || '';
      if (message === 'AI 工具数据表尚未迁移') message = '搜索服务正在初始化，请稍后重试。';
      if (status) status.textContent = message || '搜索暂不可用，请重试。';
    } finally {
      // ★ 修复（P1 站内搜索永久禁用）：清理此前被 `if (currentSearch())` 包住，而
      //   closeSiteSearch() 会自增 siteSearchLifecycleId，使 currentSearch() 恒为 false
      //   —— 关闭面板后 submit 一直 disabled、骨架屏也不摘，再次打开就无法再搜。
      //   现在：只要没有「更新的搜索请求」接管（S.siteSearchCtrl 已被置 null 或仍是本
      //   请求），就无条件收敛 UI；被新请求接管时交给新请求收尾，避免互踩。
      var ownsSearchUi = S.siteSearchCtrl === controller || S.siteSearchCtrl === null;
      if (ownsSearchUi) {
        if (S.siteSearchCtrl === controller) S.siteSearchCtrl = null;
        var results = document.getElementById('aiSiteSearchResults');
        if (results) {
          results.classList.remove('is-loading');
          results.removeAttribute('aria-busy');
        }
        if (submit) submit.disabled = false;
      }
    }
  }

  function bindSiteSearchPage() {
    var panel = document.getElementById('aiSiteSearchPanel');
    if (!panel || panel.__xtjAiSearchBound) return;
    panel.__xtjAiSearchBound = true;
    var form = document.getElementById('aiSiteSearchForm');
    var back = document.getElementById('aiSiteSearchBack');
    if (form) form.addEventListener('submit', function(event) { event.preventDefault(); runSiteSearch(); });
    if (back) back.addEventListener('click', closeSiteSearch);
    document.addEventListener('keydown', function(event) {
      if (event.key === 'Escape' && panel && panel.classList.contains('active')) {
        event.preventDefault();
        closeSiteSearch();
      }
    });
    panel.addEventListener('click', function(event) {
      var button = event.target.closest('[data-ai-search-source]');
      if (!button) return;
      button.classList.toggle('is-selected');
    });
  }

  async function openSiteSearchPage() {
    ensureAiAccountState();
    // ★ 2026-11-13 限时开放 15 天：先拉取游客开关，避免直接点站内搜索时 S.guestAi 尚未初始化。
    if (!window.currentUser) await ensureGuestAiMode();
    if (!window.currentUser && !S.guestAi) {
      notify('请先登录后再使用站内搜索');
      return;
    }
    try { closeAiChat(); } catch (e) {}
    try { closeDeepThinkPage(); } catch (e2) {}
    var panel = document.getElementById('aiSiteSearchPanel');
    if (!panel) return;
    bindSiteSearchPage();
    panel.classList.remove('hidden');
    panel.classList.add('active');
    panel.setAttribute('aria-hidden', 'false');
    updateSecondaryPageState(true, 'site-search');
    var input = document.getElementById('aiSiteSearchInput');
    if (input) setTimeout(function() { try { input.focus(); } catch (e3) {} }, 50);
    // verify auth in background — don't block page visibility; close panel if auth fails
    var searchAuthIdentity = customModelIdentity();
    ensureUserAuthOrNotify({ allowGuest: true }).then(function(ok) {
      if (!ok && customModelIdentityCurrent(searchAuthIdentity)) {
        try { closeSiteSearch(); } catch (_) {}
      }
    }).catch(function(e) { console.error('[site-search] auth check failed:', e && e.message); });
  }

  function bindTopAiTools() {
    // 顶栏 AI 工具已由 core bootstrap 绑定自定义菜单；仅未绑定时兜底
    var nav = document.getElementById('aiToolsNav');
    var trigger = document.getElementById('aiToolsBtn');
    var menu = document.getElementById('aiToolsMenu');
    if (!nav || !trigger || !menu || nav.__xtjAiToolsBound) return;
    nav.__xtjAiToolsBound = true;

    var legacySelect = document.getElementById('aiToolsNativeSelect');
    if (legacySelect && legacySelect.parentNode) {
      try { legacySelect.parentNode.removeChild(legacySelect); } catch (eRem) {}
    }

    var open = false;
    function setOpen(next) {
      open = !!next;
      menu.hidden = !open;
      menu.setAttribute('aria-hidden', open ? 'false' : 'true');
      trigger.setAttribute('aria-expanded', open ? 'true' : 'false');
      nav.classList.toggle('is-open', open);
    }

    trigger.addEventListener('click', function(event) {
      event.preventDefault();
      event.stopPropagation();
      setOpen(!open);
    });
    menu.addEventListener('click', async function(event) {
      event.stopPropagation();
      var btn = event.target && event.target.closest ? event.target.closest('[data-ai-tool]') : null;
      if (!btn) return;
      var tool = btn.getAttribute('data-ai-tool');
      if (!tool) return;
      setOpen(false);
      if (tool === 'research') await openDeepThinkPage();
      else if (tool === 'search') await openSiteSearchPage();
      else await openAiChat();
    });
    document.addEventListener('click', function(event) {
      if (!open) return;
      if (nav.contains(event.target)) return;
      setOpen(false);
    });
  }

  async function handleSendMessage(input, sendBtn, messagesEl, fileData, onAccepted, options) {
    // ★ A-M2：继续生成是内部续写请求，模板句不是真实用户轮次——文本走
    //   options.continuationText，不读/不写输入框，失败回填也不写模板句。
    var isContinuation = !!(options && options.continuation);
    var text = isContinuation
      ? String((options && options.continuationText) || '请在上文基础上继续写完，不要重复已说内容。').trim()
      : String(input.value || '').trim();
    var originalUserText = isContinuation ? '' : text;
    // 发送动画的起点：点选项发送时用那个选项，普通发送用输入框；继续生成、重新生成这类程序触发的发送不做动画。
    var sendFlightFrom = null;
    try {
      if (options && options.flightFrom) sendFlightFrom = options.flightFrom;
      else if (!(options && options.noFlight) && input === S.inputEl) sendFlightFrom = input.getBoundingClientRect();
    } catch (eFrom) {}
    if (S._newChatBusy) { notify('正在创建新对话，请稍候'); return; }
    if (S.deletingConversations.has(S.conversationId)) { notify('正在删除当前对话，请稍候'); return; }
    if (S._aiChatFilesLoading && input === S.inputEl) { notify('正在读取附件，请稍候再发送'); return; }
    // ★ 多文件：支持数组（最多 10 个），兼容旧的单文件调用
    var fileList = Array.isArray(fileData) ? fileData.slice(0, 10) : (fileData ? [fileData] : []);
    var sendFingerprint = text + '\u0000' + fileList.map(function(f) {
      return String(f.name || '') + ':' + String(f.dataUrl || '').length;
    }).join('|');
    if (S.sending && S.lastSendFingerprint === sendFingerprint && Date.now() - S.lastSendAt < 1500) {
      try { notify('已发送，请勿重复点击'); } catch (eDuplicate) {}
      return;
    }
    // Empty/invalid drafts must never interrupt a reply. A distinct valid send
    // replaces the active turn synchronously, including its auth/preflight phase.
    if (!text && !fileList.some(function(f) { return f && f.dataUrl; })) return;
    // ★ D-M6：断网前置判断。离线时 fetch 会立即抛 TypeError 才提示，且访客
    //   预检（/guest-mode）也会先白跑一次；入口先判 navigator.onLine，
    //   断网直接提示、不发请求。失败后的离线指示逻辑（S.serviceStatus）不动。
    if (typeof navigator !== 'undefined' && navigator.onLine === false) { notify('网络已断开，请检查网络后重试'); return; }
    // ★ A-M1：访客预检窄窗口锁。ensureGuestAiMode() 的 await 期间 S.sending
    //   仍为 false，访客首次发送时两次点击会各进一次预检、开出两条流。
    //   预检前同步置锁，入口处先查锁；S.sending=true 接管后释放，预检失败
    //   的早退路径同样释放。锁只覆盖预检窗口，不影响「再次发送=打断上一条」
    //   （打断判断在预检之后、S.sending=true 之前，原位置不动）。
    if (S._sendPreflight) { try { notify('已发送，请勿重复点击'); } catch (eDupPreflight) {} return; }
    // ★ 2026-11-14：游客先确认 /guest-mode，避免 S.guestAi 尚未初始化时误拦（含带附件发送）
    if (!readUserName() && !S.guestAi) {
      var preflightIdentity = customModelIdentity(), preflightLife = S.lifecycleId, preflightConvId = S.conversationId;
      S._sendPreflight = true;
      await ensureGuestAiMode();
      if (!customModelIdentityCurrent(preflightIdentity) || S.lifecycleId !== preflightLife || S.conversationId !== preflightConvId) {
        S._sendPreflight = false;
        return;
      }
    }
    if (!readUserName() && !S.guestAi) { S._sendPreflight = false; notify('请先登录后再和小猫聊天'); return; }
    if (!S.active) { S._sendPreflight = false; notify('聊天面板未就绪，请重新打开后再发送'); return; }
    if (text.length > 50000) { S._sendPreflight = false; notify('消息过长，最多 50000 字符，请精简后重试'); return; }
    // ★ 2026-10-29（按用户确认恢复旧行为）：小猫 AI 正在回复时再次发送，
    //   语义是「打断上一条，直接回答新问题」，不做排队。
    //   被打断的回复保留已生成的部分内容（preserveInterruptedTurn），用户问题不丢。
    //   这与 tests/ai-process-runtime.test.js 的既有契约一致。
    if (S.sending || S._interruptChat) interruptCurrentChat();
    S.lastSendFingerprint = sendFingerprint;
    S.lastSendAt = Date.now();
    // ★ 修复（H5/并发重复请求）：认证/配额窗口期间第二个请求不会中止第一个（此时
    // S.abortController 尚未创建），两个 /chat/stream 会并行。使用发送令牌：
    // 新发送自增 S.sendSeq；旧发送在创建流之前发现令牌已过期即让位退出。
    var sendToken = (S.sendSeq = (S.sendSeq || 0) + 1);
    var sendIdentity = customModelIdentity();
    var _sendThinkingMode = (ALLOWED_THINKING_MODES.indexOf(S.thinkingMode) >= 0)
      ? S.thinkingMode
      : DEFAULT_THINKING_MODE;
    var sendSettings = Object.assign(networkSettings(),{ model: S.selectedModel, thinkMax: S.thinkMax === true, workMode: S.workMode === true, webSearch: S.webSearchEnabled === true, responseProfile: S.responseProfile,contextManaged:S._contextManaged===true,contextWindowTokens:S._contextWindowTokens?S._contextWindowTokens():65536,contextMemory:S._contextMemoryResolver?S._contextMemoryResolver():null });
    sendSettings.study = studyRequestPayload();
    var sendCustomCfg = isCustomModelId(sendSettings.model) ? Object.assign({}, resolveCustomModelConfig(sendSettings.model)) : null;
    // Lock synchronously before the first await (auth/token acquisition), so
    // two clicks in the same event loop cannot create two streams.
    // ★ A-M1：S.sending 接管后释放访客预检锁（S._sendPreflight）。
    S.sending = true;
    S._sendPreflight = false;
    setAiSendBtnDisabled(false);
    if (S.pauseBtnEl) S.pauseBtnEl.style.display = '';
    // ★ 修复：遥测不再上传提问内容（原 30 字符随行为记录上行，AI 提问可能含敏感信息）
    try { if (typeof window.queueBehavior === 'function') window.queueBehavior('ai_chat', '向AI发送消息'); } catch(e) {}
    var displayText = text;
    var attachmentPayload = null;
    // 如果有文件（单/多）: UI 显示占位，发送给服务器用附带 data_url 的结构化附件
    if (fileList.length) {
      attachmentPayload = [];
      var uiLines = [];
      var serverTags = [];
      for (var fli = 0; fli < fileList.length; fli++) {
        var oneFile = fileList[fli];
        if (!oneFile || !oneFile.dataUrl) continue;
        var safeName = String(oneFile.name || 'file').replace(/[^a-zA-Z0-9._\-\u4e00-\u9fa5\u3040-\u30ff]/g, '_').slice(0, 80);
        var isImage = String(oneFile.type || '').indexOf('image/') === 0;
        // 估算文件大小（data URL 约 4/3 倍原始大小）
        var sizeKB = Math.ceil(aiAttachmentBytes(oneFile) / 1024);
        // UI 显示：首图为内联缩略，其余为文件条目
        uiLines.push(isImage ? '![' + safeName + '](' + oneFile.dataUrl + ')' : '[📄 ' + safeName + ' · ' + sizeKB + 'KB]');
        serverTags.push(isImage ? '[图片: ' + safeName + ' · ' + sizeKB + 'KB]' : '[文件: ' + safeName + ' · ' + sizeKB + 'KB]');
        attachmentPayload.push({ name: safeName, type: oneFile.type || 'application/octet-stream', data_url: oneFile.dataUrl });
      }
      if (attachmentPayload.length) {
        displayText = text ? text + '\n' + uiLines.join('\n') : uiLines.join('\n');
        text = text ? text + '\n' + serverTags.join(' ') : serverTags.join(' ');
      } else {
        attachmentPayload = null;
      }
    }
    var hasImageAttachment = !!(attachmentPayload && attachmentPayload.some(function(a) { return a && /^image\//i.test(String(a.type || '')); }));
    var hasDocAttachment = !!(attachmentPayload && attachmentPayload.some(function(a) { return a && !/^image\//i.test(String(a.type || '')); }));
    var initialThinkingStatus = hasImageAttachment ? '正在查看照片…' : '正在思考中';
    var initialReplyPlaceholder = hasImageAttachment ? '正在查看照片…' : '正在回复…';
    if (!text) { S.sending = false; setAiSendBtnDisabled(false); return; }
    if (text.length > 50000) {
      notify('消息过长，最多 50000 字符，请精简后重试');
      S.sending = false;
      setAiSendBtnDisabled(false);
      return;
    }

    // ★ 立即标记发送中，防止并发竞态
    // P1: UI立即显示，认证异步执行
    // ★★ 2026-09-29（审计 S4「过期发送令牌把 S.sending 错误清零」）：
    //   现象：新发送自增 S.sendSeq 后，旧发送在 await fetchAiQuota() 之后的令牌
    //   校验处 return 前执行了 `S.sending = false` —— 此时**新发送正在流式进行**，
    //   全局发送锁被错误清零，后续 triggerRegenerate / 继续生成等基于 S.sending
    //   的并发保护全部失效，于是能并行开多条流、额度按次重复扣。
    //   修法：过期令牌分支只 return，**不动 S.sending**（复位统一交给
    //   resetSendingIfCurrent() 按 reqId 比对后执行）。
    if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity))) { return; } // 已有更新的发送接管
    S.sending = true;
    if (S.pauseBtnEl) S.pauseBtnEl.style.display = '';
    clearReplyTimer();

    if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity))) { return; } // 已有更新的发送接管（同上，不清 S.sending）

    S.clientRequestId++;
    var reqId = 'cr_' + S.clientRequestId + '_' + Date.now();
    S._currentReqId = reqId;
    function resetSendingIfCurrent() {
      if ((S._currentReqId === reqId && customModelIdentityCurrent(sendIdentity))) {
        S.sending = false;
        // ★ 2026-09-29（审计 S4）：发送锁释放处统一重新启用发送按钮，
        //   保证任何收尾路径（成功/失败/中止/超时）都不会把按钮永久禁用。
        setAiSendBtnDisabled(false);
        S.abortController = null;
        if (S._interruptChat && S._interruptChat.reqId === reqId) S._interruptChat = null;
        S.paused = false;
        resetActiveRenderersByChannel('chat');
        if(S._contextCapacity)S._contextCapacity.settle();
        if (S.pauseBtnEl) { S.pauseBtnEl.style.display = 'none'; S.pauseBtnEl.textContent = '停止'; }
      }
    }

    var originalText = originalUserText;
    var draftFileVersion = null;
    function restoreInputText() {
      if (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) return;
      if (String(input.value || '').trim()) return;
      if (draftFileVersion !== null && S._aiChatFileSelectionVersion && S._aiChatFileSelectionVersion() !== draftFileVersion) return;
      if (originalText) input.value = originalText;
      input.style.height = 'auto';
      try {
        input.style.height = Math.min(input.scrollHeight, 120) + 'px';
        if (!_isTouchMobile) input.focus();
      } catch (e) {}
      updateInputMetrics();
      // ★ 2026-09-29（审计 M5「发送失败只回填文字，已选附件不可恢复」）：
      //   现象：选好图片/PDF 后发送，遇到鉴权失败/HTTP 错误/断网/45s 超时，
      //   输入框文字回来了但附件预览已经没了，用户必须重新选一遍文件。
      //   根因：doSend 在调用 async 的 handleSendMessage 后立即清空预览，
      //   而所有失败路径只有本函数在恢复文字，没有对应的附件恢复。
      //   修法：回填文字的同时把本次附件副本交还输入区重新渲染预览。
      try {
        if (typeof S._restoreAiChatFiles === 'function' && fileList && fileList.length && !(S._aiChatFiles && S._aiChatFiles.length)) {
          S._restoreAiChatFiles(fileList.slice(0, 10));
        }
      } catch (eRestoreFiles) {}
    }

    // ★ 2026-09-29（审计 M12「失败路径 S.messages.pop() 不校验目标」）：
    //   现象：竞态下（首屏历史覆盖、切会话、旧请求迟到）失败收尾会把**当前会话
    //   最后一条无关消息**从内存数组里弹掉，同时删掉 DOM 里最后一个用户气泡
    //   —— 用户看到历史里最后一条问答凭空消失。
    //   根因：pop() 只保证"弹最后一个"，但那一条未必是本次发送压入的 userMsg
    //   （loadHistory 会整体替换 S.messages，switchConversation 会清空它）。
    //   修法：按引用定位本次的 userMsg 再 splice，DOM 侧删除它对应的节点；
    //   找不到时才回退到原来的"删最后一个用户气泡"。
    function removeThisUserMessage() {
      // Remove only this send's pending reference and exact DOM node. Other local
      // turns may still be waiting for the history endpoint to catch up.
      try {
        S._pendingLocalMsgs = (Array.isArray(S._pendingLocalMsgs) ? S._pendingLocalMsgs : []).filter(function(m) { return m !== userMsg; });
      } catch (ePendClear) {}
      try {
        var at = S.messages.indexOf(userMsg);
        if (at >= 0) S.messages.splice(at, 1);
      } catch (eRmMsg) {}
      try {
        if (userNode && userNode.parentNode) userNode.parentNode.removeChild(userNode);
        maybeRestoreEmptyState(messagesEl);
      } catch (eRmDom) {}
    }
    // A send can hit `!S.active` after the local placeholder was already added
    // (e.g. opening the panel failed auth). Without this cleanup S.sending stays
    // true forever and every later send is blocked.
    function abandonInactiveSend() {
      if (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) return;
      try { assistantNode.remove(); } catch (_) {}
      removeThisUserMessage();
      restoreInputText();
      resetSendingIfCurrent();
    }
    // ★ A-M6：令牌/身份过期早退时清理孤儿「生成中」节点。触发：用户在额度/
    //   鉴权 await 的短暂窗口内切换模型（身份过期），且没有新发送接管本轮。
    //   只清理「本轮仍是当前发送」的情形（sendToken 仍最新且 _currentReqId
    //   未变）：被新发送接管时，新发送的 interruptCurrentChat 已同步调过
    //   preserveInterruptedTurn 收尾节点，这里再删会误删已保留的部分回复；
    //   用户主动停止（controller 已 abort）时中断路径同样已收尾，不动。
    //   注意 resetSendingIfCurrent() 要求身份仍有效才复位，身份过期时它会
    //   直接 no-op，所以这里直接复位 S.sending（本轮仍持有锁才安全）。
    function abandonStaleSend() {
      if (sendToken !== S.sendSeq || S._currentReqId !== reqId) return false;
      if (controller && controller.signal && controller.signal.aborted) return false;
      try { assistantNode.remove(); } catch (eStaleNode) {}
      removeThisUserMessage();
      restoreInputText();
      if (S._interruptChat && S._interruptChat.reqId === reqId) S._interruptChat = null;
      S.sending = false;
      setAiSendBtnDisabled(false);
      if (controller && S.abortController === controller) S.abortController = null;
      if (S.pauseBtnEl) { S.pauseBtnEl.style.display = 'none'; S.pauseBtnEl.textContent = '停止'; }
      return true;
    }

    // ============================================================
    // P1 修复: 立即显示用户消息和助手等待节点 (<=100ms)
    // 认证和Token获取异步进行，不阻塞UI反馈
    // ============================================================
    var nowIso = new Date().toISOString();
    // ★ 记录附件（含图片 data URL），供「重新生成」时原样复用
    var userMsg = { role: 'user', content: displayText, created_at: nowIso, attachments: attachmentPayload || null, client_request_id: reqId, _pendingSync: true };
    // ★ A-M2：继续生成是内部续写请求，模板句不是真实用户轮次——不进
    //   S.messages、不画用户气泡、不写历史缓存；只作为本次请求的 message
    //   发给模型（服务端见 continuation 标记也不把它存为用户轮次）。
    //   userMsg 本身仍保留为本次请求的“当前轮次”对象，供上下文拼装
    //   （buildAiConversationHistory 本就会排除 currentUserMsg）与收尾
    //   引用；失败移除时它不在数组里，按引用查找自然跳过。
    var userNode = null;
    if (isContinuation) {
      userMsg._continuation = true;
    } else {
      S.messages.push(userMsg);
      // ★ 2026-09-29（审计 S1/S2）：登记"本轮本地消息"，供首屏历史到达时保留、
      //   以及失败收尾时精确定位（不再盲 pop / 盲删最后一个用户气泡）。
      S._pendingLocalMsgs = (Array.isArray(S._pendingLocalMsgs) ? S._pendingLocalMsgs : []).filter(function(m) { return m && S.messages.indexOf(m) >= 0; });
      S._pendingLocalMsgs.push(userMsg);
      if (S._pendingLocalMsgs.length > 40) S._pendingLocalMsgs = S._pendingLocalMsgs.slice(-40);
      try { setAiHistoryCache(S.conversationId, S.messages); } catch (eUCache) {}
      userNode = appendMessage(messagesEl, userMsg);
      S.autoScrollPinned = true;
      scrollToBottom(messagesEl, true);
      playUserSendFlight(userNode, sendFlightFrom);
    }

    // ★ 全网深搜（required 态）：只在普通对话里强制深度联网，不渲染研究卡。
    //   研究卡流程属于「深入研究」页，深搜不复用它。下方内置/第三方链路会发送
    //   web_search:true + network_mode:'required'，由后端深度检索后流式回复到当前对话。

    // P5 修复: 创建单一助手节点，typing dots 放在节点内部
    // 从发送到完成，始终使用同一个 DOM 节点
    // ★ 优化：发送后立刻展示「思考中」占位，不等服务端首包（降低感知延迟）
    var assistantNode = el('div', { class: 'ai-msg assistant entering generating' });
    var assistantBubble = el('div', { class: 'ai-msg-bubble' });
    // 气泡先隐藏，等 content 到达再显示；思考占位单独可见
    assistantBubble.style.display = 'none';
    assistantNode.appendChild(assistantBubble);
    // 思考模式开启时：立即插入思考节点，用户一点发送就看到反馈
    var _earlyThinkingShown = false;
    if (_sendThinkingMode !== 'off') {
      try {
        // 发送后立刻展示思考/看图节点；带图片时先展示「正在查看照片…」，待模型真正输出思考或正文后再切换
        var earlyRn = buildReasoningNode('', messagesEl);
        var earlyLabel = earlyRn.querySelector('.ai-thinking-label');
        if (earlyLabel) earlyLabel.textContent = initialThinkingStatus;
        earlyRn.dataset.phase = hasImageAttachment ? 'viewing_image' : 'preparing';
        earlyRn.classList.add('is-thinking');
        setThinkingExpanded(earlyRn, false, messagesEl);
        assistantNode.insertBefore(earlyRn, assistantNode.firstChild);
        _earlyThinkingShown = true;
      } catch (eEarly) {}
    } else {
      // 关闭思考时给轻量占位：带图片显示「正在查看照片…」，纯文字显示「正在回复…」
      try {
        assistantBubble.style.display = 'block';
        assistantBubble.classList.add('ai-reply-pending');
        assistantBubble.textContent = initialReplyPlaceholder;
      } catch (ePending) {}
    }
    messagesEl.appendChild(assistantNode);
    scrollToBottom(messagesEl, true);

    var interruptedFinalizer = null;
    var turnSettled = false;
    var stopNoteKind = 'stopped';
    function keepInterruptedPlaceholder(kind) {
      if (!assistantNode || assistantNode.isConnected === false) return false;
      var earlyThinking = assistantNode.querySelector('.ai-thinking');
      var thinkingBody = earlyThinking && earlyThinking.querySelector('.ai-thinking-body');
      var hasThinking = !!(thinkingBody && String(thinkingBody.textContent || '').trim());
      var pendingReply = !!(assistantBubble && (assistantBubble.textContent === '正在回复…' || assistantBubble.textContent === '正在查看照片…' || assistantBubble.classList.contains('ai-reply-pending')));
      var hasSegment = !!assistantNode.querySelector('.ai-content-segment, .ai-process-timeline, .ai-process-rail');
      var bubbleText = assistantBubble && String(assistantBubble.textContent || '').trim();
      var hasAnswer = !!(bubbleText && bubbleText !== '正在回复…' && bubbleText !== '正在思考中' && bubbleText !== '正在查看照片…');
      if (!hasThinking && !hasSegment && !hasAnswer) return false;
      assistantNode.classList.remove('generating');
      // 中断时还没有任何正文：不要留下一个空白气泡（只剩思考、工具时间轴和「已停止」提示）。
      if (assistantBubble && !hasAnswer) {
        assistantBubble.textContent = '';
        assistantBubble.style.display = 'none';
        assistantBubble.classList.remove('ai-typing', 'ai-reply-pending', 'ai-streaming-soft', 'ai-flow-in');
      }
      var earlyLabel = earlyThinking && earlyThinking.querySelector('.ai-thinking-label');
      if (earlyLabel && /^正在(?:思考|查看照片)/.test(String(earlyLabel.textContent || ''))) earlyLabel.textContent = '已停止';
      if (earlyThinking) { try { setThinkingActive(earlyThinking, false); } catch (eAct) {} }
      if (pendingReply && assistantBubble) {
        assistantBubble.textContent = '';
        assistantBubble.style.display = 'none';
      }
      if (!assistantNode.querySelector('.ai-stop-note')) {
        try {
          assistantNode.appendChild(el('div', { class: 'ai-error-note ai-stop-note' }, kind === 'timeout' ? '请求超时，可点击继续' : '已停止，可点击继续'));
        } catch (eNote) {}
      }
      try { if (typeof attachContinueGenerateBtn === 'function') attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eBtn) {}
      turnSettled = true;
      return true;
    }
    function preserveInterruptedTurn() {
      if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || assistantNode.isConnected === false) return;
      userMsg.interrupted = true;
      if (interruptedFinalizer) interruptedFinalizer();
      else if (!keepInterruptedPlaceholder(stopNoteKind)) {
        assistantNode.classList.remove('generating');
        assistantNode.remove();
      }
      try { setAiHistoryCache(S.conversationId, S.messages); } catch (eInterruptedCache) {}
    }
    S._interruptChat = { reqId: reqId, stop: preserveInterruptedTurn };

    function preserveFailedTurn() {
      if (turnSettled) return;
      if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity))) return;
      userMsg.interrupted = true;
      if (interruptedFinalizer && (aiContent || aiReasoning || assistantNode.querySelector('.ai-thinking, .ai-process-timeline, .ai-content-segment'))) interruptedFinalizer();
      else if (!keepInterruptedPlaceholder(stopNoteKind)) {
        try { assistantNode.remove(); } catch (eFailedNode) {}
        try { setAiHistoryCache(S.conversationId, S.messages); } catch (eFailedCache) {}
      }
    }

    // Available before fetch() returns an HTTP error, so a rejected request
    // cannot leave the temporary typing bubble on screen.
    function hideAssistantTyping() {
      try {
        assistantBubble.classList.remove('ai-typing-bubble');
        if (assistantBubble.classList.contains('ai-reply-pending') && (assistantBubble.textContent === '正在回复…' || assistantBubble.textContent === '正在查看照片…')) {
          assistantBubble.textContent = '';
        }
        assistantBubble.classList.add('ai-reply-pending');
      } catch (e) {}
    }

    // 清空输入框（继续生成不碰输入框：里面的草稿要原样保留）
    if (!isContinuation) input.value = '';
    input.style.height = 'auto';
    updateInputMetrics();
    // Consume only an accepted draft, before any asynchronous failure can
    // restore it. Rejected duplicate/oversized/busy sends retain their files.
    if (typeof onAccepted === 'function') onAccepted();
    if (S._aiChatFileSelectionVersion) draftFileVersion = S._aiChatFileSelectionVersion();
    if (_isTouchMobile) {
      try { input.blur(); } catch (e2) {}
    } else {
      try { input.focus(); } catch (e2) {}
    }

    // ============================================================
    // P1 修复: 认证异步执行，失败时恢复UI
    // ============================================================
    // 额度预检（服务端仍是权威；此处避免无额度空请求）
    try {
      if (!S.quota || (Date.now() - S.quotaFetchedAt) > 120000) {
        var quotaRefresh = fetchAiQuota(true);
        // The server checks quota before any model call. An optional UI refresh
        // must not serialize a healthy ordinary send behind another HTTP trip.
        // Keep waiting when the known gate needs a fresh result to allow it.
        // BYOK 自定义模型跳过 token 额度拦截，仅本站联网搜索仍受搜索额度约束
        if (!canSendWithQuota({ skipTokenCheck: !!sendCustomCfg }).ok) await quotaRefresh;
      }
    } catch (eQ) {}
    // A close/reopen can start a new send while this quota request is pending.
    // The stale send must not clear or reuse the newer send's state.
    if (sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) { abandonStaleSend(); return; }
    if (!S.active) { abandonInactiveSend(); return; }
    var qGate = canSendWithQuota({ skipTokenCheck: !!sendCustomCfg });
    if (!qGate.ok) {
      notify(qGate.message || '今日额度已用完');
      assistantNode.remove();
      removeThisUserMessage();
      restoreInputText();
      resetSendingIfCurrent();
      return;
    }

    var authOk = await ensureUserAuthOrNotify({ allowGuest: true, fastPath: true });
    if (sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity) || S._currentReqId !== reqId) { abandonStaleSend(); return; }
    if (!S.active) { abandonInactiveSend(); return; }
    if (!authOk) {
      // 认证失败 => 清理UI，恢复状态
      try { assistantNode.remove(); } catch (e) {}
      removeThisUserMessage();
      restoreInputText();
      resetSendingIfCurrent();
      return;
    }

    var aborted = false;
    var quotaAppliedInTurn = false;
    // ★ A-H3：SSE 溢出截断标记。单行事件 >2MB 被丢弃、或未闭合缓冲 >4MB
    //   被迫中断时置位；收尾据此保留已收内容并提示，而不是整条删掉无提示。
    var sseTruncated = false;

    // 创建 AbortController
    var controller = new AbortController();
    S.abortController = controller;
    S.currentStreamAborted = false;

    // Phase 1: Shared request controller + telemetry (feature-flagged)
    var sharedCtrl = null;
    var telemetry = null;
    var sharedAbortHandler = null;
    if (window.XtjAiCore && window.XtjAiCore.RequestController && window.XtjAiCore.RequestController.FEATURE_FLAG) {
      sharedCtrl = window.XtjAiCore.RequestController.create({
        requestId: reqId,
        clientRequestId: 'cr_' + S.clientRequestId,
        // ★ 第二轮修复（点-2）：绝对超时改回 1800000ms（30 分钟），与服务端
        // callDeepSeek 的 TOTAL_TIMEOUT_MS 对齐。上一轮砍到 300s 会掐断
        // 超过 5 分钟的正常长思考；真正假死仍由 SSE idle 看门狗
        //（首包 120s、收到数据后 300s 无意义事件）负责检测。
        timeoutMs: 1800000
      });
      sharedCtrl.start();
      window.XtjAiCore.RequestController.registerInFlight('cat_ai', sharedCtrl);
      if (window.XtjAiCore.Telemetry) {
        telemetry = window.XtjAiCore.Telemetry.create();
        telemetry.start(reqId, 'cr_' + S.clientRequestId);
      }
      // ★ 双 AbortController 统一：fetch 始终绑定本地 controller.signal，
      // sharedCtrl 的超时/取消通过 externalSignal 转发到同一个 controller（参考 sendOnce 转发模式），
      // 避免看门狗 abort 落空导致 1800s 绝对超时失效。
      if (sharedCtrl && sharedCtrl.signal) {
        sharedAbortHandler = function() {
          try {
            controller._abortReason = (sharedCtrl.getCancelReason && sharedCtrl.getCancelReason()) || 'shared';
            try { controller.abort(controller._abortReason); } catch (e) {}
          } catch (eShared) {}
        };
        if (sharedCtrl.signal.aborted) sharedAbortHandler();
        else if (typeof sharedCtrl.signal.addEventListener === 'function') sharedCtrl.signal.addEventListener('abort', sharedAbortHandler, { once: true });
      }
    }

    // ★ 2026-11-22 修复（资源泄漏）：sharedCtrl 创建之后的所有早退 return
    //   （鉴权失败/额度不足/被新请求抢占/超时等）此前会跳过函数尾部的
    //   unregisterInFlight + dispose，泄漏 1800s 绝对超时定时器与闭包。
    //   用 try/finally 包住请求主体，将上述清理统一迁入 finally，幂等安全。
    try {
    // ★ 自定义第三方模型：走独立转发路由，不消耗本站配额
    var isCustomModel = isCustomModelId(sendSettings.model);
    var customCfg = sendCustomCfg;
    // thinking_mode 必须显式传 'off'；不能用 || 'max'（'off' 虽为真值，
    // 但非法/空值应回落默认，不能把用户「关闭思考」误当成 max）。

    // 思考「极致(max)」档只代表模型厂商原生的最大 reasoning effort，不再因此强制改走
    // 多智能体“深入研究”(deep-stream) 流程；是否更多搜索/工具协作由 webSearch / thinkMax 决定。
    var url = isCustomModel ? (API_BASE + '/custom-chat/stream') : (API_BASE + '/chat/stream');
    var auth = await getUserAuthPayload({ forceNoToken: false });
    if (!S.active) { abandonInactiveSend(); return; }
    if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) || (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || controller.signal.aborted) { abandonStaleSend(); return; }
    var headers = withOpenRouterHint(auth.headers || {}, isCustomModel ? customCfg : null);
    var waitingThinking = assistantNode.querySelector('.ai-thinking[data-phase]');
    if (waitingThinking) {
      waitingThinking.dataset.phase = hasImageAttachment ? 'viewing_image' : 'waiting';
      setThinkingStatus(waitingThinking, initialThinkingStatus);
    }
    // ★ 2026-11-14：内置模型发送前先解析文档（UI 已立即显示，这里只等待解析结果）。
    //   上传失败不阻断发送；第三方自定义模型不经过 DeepSeek，不需要 file_id；纯图片附件不闪「正在解析文件…」。
    if (!isCustomModel && attachmentPayload && attachmentPayload.length && hasDocAttachment) {
      var _fileHint = assistantNode.querySelector('.ai-thinking[data-phase]');
      if (_fileHint) { try { setThinkingStatus(_fileHint, '正在解析文件…'); } catch (_) {} }
      try { await ensureDeepSeekFileIds(attachmentPayload, headers, controller.signal); } catch (_) {}
      if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) || (S._currentReqId !== reqId) || !S.active || controller.signal.aborted) { if (!S.active) abandonInactiveSend(); else abandonStaleSend(); return; }
      if (_fileHint) { try { setThinkingStatus(_fileHint, initialThinkingStatus); } catch (_) {} }
    }
    var fetchBody;
    // ★ A-H2 修复：发送前先补齐历史（见 ensureHistoryLoadedForSend）。
    //   首屏只拉了 10 条时，直接拼装会让服务端只拿到最近 10 条上下文。
    //   托管模式才需要补到 256 条，其余只补到服务端实际会用的 24 条。
    try { await ensureHistoryLoadedForSend(sendSettings.contextManaged); } catch (eHistEnsure) {}
    if (isCustomModel && customCfg) {
      // ★ 思考Max 上下文拼装：开启时尽量保留全部上下文不压缩（榨干性能）；
      //   关闭时限制在 CONTEXT_LIMIT_NORMAL 条（256），超过即自动压缩丢弃更早内容，
      //   每条再按字符上限截断防止超长，兼顾便宜与稳定。
      var _ctxCap = sendSettings.contextManaged?256:sendSettings.thinkMax ? CONTEXT_LIMIT_MAX : CONTEXT_LIMIT_NORMAL;
      var _ctxChars = sendSettings.contextManaged?32000:sendSettings.thinkMax ? MSG_MAX_CHARS_MAX : MSG_MAX_CHARS_NORMAL;
      var hl = buildAiConversationHistory(_ctxCap, _ctxChars, userMsg, attachmentPayload,sendSettings.contextManaged);
      // ★ 2026-12-02：首轮新对话让官方免费生成会话标题（无历史 assistant 回复时）。
      var _titleFirst = !(hl || []).some(function(m){return m && m.role === 'assistant';});
      fetchBody = JSON.stringify({
        title_enabled: _titleFirst,
        provider: customCfg.provider,
        conversation_id: S.conversationId,
        api_key: customCfg.api_key,
        model_uid: customCfg.model_uid,
        model: customCfg.model,
        base_url: customCfg.base_url,
        reasoning_effort_supported: customCfg.reasoning_effort_supported === true,
        message: text,
        messages: hl,
        messages_include_current: false,followup_suggestions:false,context_estimate:true,
        context_management:sendSettings.contextManaged||undefined,context_window_tokens:sendSettings.contextManaged?sendSettings.contextWindowTokens:undefined,context_memory:sendSettings.contextManaged?sendSettings.contextMemory:undefined,
        thinking_mode: _sendThinkingMode,
        thinking_max: sendSettings.thinkMax === true,
        work_mode: sendSettings.workMode === true,
        web_search: sendSettings.webSearch === true,network_mode:sendSettings.networkMode,
        // 修复(bug5)：auto 模式（network_mode!=='off'）下也要给自定义模型挂载工具，
        // 否则自动联网工具永远不触发（旧逻辑只有 required/webSearch=true 才 tools_enabled）。
        tools_enabled: (sendSettings.networkMode !== 'off' || sendSettings.webSearch === true || sendSettings.thinkMax === true || sendSettings.workMode === true),
        study: sendSettings.study,
        // ★ 修复：自定义模型通道此前漏发 attachments，文件内容无法传给模型
        attachments: attachmentPayload || undefined,
        client_request_id: reqId,
        // ★ A-M2：内部续写请求带标记，服务端不把模板句存为用户轮次。
        continuation: isContinuation || undefined,
        timeout_ms: 1800000
      });
    } else {
      // ★★★ 2026-09-17 修复（P0「内置模型上下文丢失」）：
      //   内置链路此前**只发当前一条 message + conversation_id**，历史完全依赖
      //   服务端按 convId 查库还原。这条链路太脆弱：convId 一旦在前端丢失/被重置/
      //   未持久化，或 Supabase 查询失败，历史就静默变空 —— 用户感知为"每条消息
      //   都是独立对话"，而第三方链路（显式带 messages）却一切正常。
      //   现改为：与第三方链路对齐，把本地已有的对话历史一并发送；
      //   服务端优先使用它，前端未传时才回退查库。
      //   复用与自定义模型相同的裁剪策略（条数 + 每条字符上限），
      //   避免超长历史撑爆 prompt。
      var _bCtxCap = sendSettings.contextManaged?256:sendSettings.thinkMax ? CONTEXT_LIMIT_MAX : CONTEXT_LIMIT_NORMAL;
      var _bCtxChars = sendSettings.contextManaged?32000:sendSettings.thinkMax ? MSG_MAX_CHARS_MAX : MSG_MAX_CHARS_NORMAL;
      var _builtinHist = buildAiConversationHistory(_bCtxCap, _bCtxChars, userMsg, attachmentPayload,sendSettings.contextManaged);
      // ★ 2026-12-02：首轮新对话让官方免费生成会话标题。
      var _titleFirstBuiltin = !(_builtinHist || []).some(function(m){return m && m.role === 'assistant';});
      fetchBody = JSON.stringify({
        title_enabled: _titleFirstBuiltin,
        message: text,
        conversation_id: S.conversationId,
        // ★ 关键修复：携带历史，服务端优先使用（不再强依赖 convId 查库）
        messages: _builtinHist,
        messages_include_current: false,followup_suggestions:false,context_estimate:true,
        context_management:sendSettings.contextManaged||undefined,context_window_tokens:sendSettings.contextManaged?sendSettings.contextWindowTokens:undefined,context_memory:sendSettings.contextManaged?sendSettings.contextMemory:undefined,
        client_request_id: reqId,
        // ★ A-M2：内部续写请求带标记，服务端不把模板句存为用户轮次。
        continuation: isContinuation || undefined,
        thinking_mode: _sendThinkingMode,
        thinking_max: sendSettings.thinkMax === true,
        work_mode: sendSettings.workMode === true,
        tool_routing: 'auto',
        response_profile: sendSettings.responseProfile === 'enhanced' ? 'enhanced' : 'normal',
        study: sendSettings.study,
        attachments: attachmentPayload || undefined,
        web_search: sendSettings.webSearch,network_mode:sendSettings.networkMode,
        model: sendSettings.model
      });
    }
    
    try {
      var resp = await aiFeatureFetch(url, {
        method: 'POST',
        headers: headers,
        body: fetchBody,
        signal: controller.signal
      });
      if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) || (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || !S.active || controller.signal.aborted) {
        if (resp && resp.body) { try { resp.body.cancel().catch(function() {}); } catch (_) {} }
        if (!S.active) abandonInactiveSend();
        else if (!abandonStaleSend() && controller.signal.aborted) resetSendingIfCurrent();
        return;
      }

      // ★★ 2026-09-29（审计 S3「聊天流 401 不做 token 刷新，凭证失效永久卡住」）：
      //   现象：登录态过期后发消息，只弹一句「AI 服务暂时不可用，请稍后重试」，
      //   之后每次发送都失败；不提示重新登录也不跳转登录页，只有刷新页面才恢复。
      //   根因：本函数走原生 fetch，绕过了 apiRequest 里已有的
      //   「401 → refreshUserToken(true) → 重发一次」链路，!resp.ok 一律回落通用文案。
      //   修法：401 时先刷新 token，成功则携带新凭证**重发一次**（仅一次，防死循环）；
      //   刷新失败/重发仍 401 则交给 handleProtectedAuthFailure 并给出明确登录提示。
      if (resp && resp.status === 401 && typeof window.refreshUserToken === 'function') {
        var _refreshed = false;
        try { _refreshed = await window.refreshUserToken(true); } catch (eRefresh) {}
        if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) || (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || !S.active || controller.signal.aborted) {
          if (resp && resp.body) { try { resp.body.cancel().catch(function() {}); } catch (_) {} }
          if (!S.active) abandonInactiveSend();
          else if (!abandonStaleSend() && controller.signal.aborted) resetSendingIfCurrent();
          return;
        }
        if (_refreshed) {
          try {
            var _auth2 = await getUserAuthPayload({ forceNoToken: false });
            if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) || (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || !S.active || controller.signal.aborted) {
              if (resp && resp.body) { try { resp.body.cancel().catch(function() {}); } catch (_) {} }
              if (!S.active) abandonInactiveSend();
              else if (!abandonStaleSend() && controller.signal.aborted) resetSendingIfCurrent();
              return;
            }
            var _resp2 = await aiFeatureFetch(url, {
              method: 'POST',
              headers: withOpenRouterHint((_auth2 && _auth2.headers) || {}, isCustomModel ? customCfg : null),
              body: fetchBody,
              signal: controller.signal
            });
            if (_resp2) {
              try { if (resp && resp.body) resp.body.cancel().catch(function() {}); } catch (_) {}
              resp = _resp2;
            }
          } catch (eRetry401) {
            // 重发本身失败（网络/中断）：保留原始 401 响应走下方统一错误分支
          }
        }
        if ((sendToken !== S.sendSeq || !customModelIdentityCurrent(sendIdentity)) || (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || !S.active || controller.signal.aborted) {
          if (resp && resp.body) { try { resp.body.cancel().catch(function() {}); } catch (_) {} }
          if (!S.active) abandonInactiveSend();
          else if (!abandonStaleSend() && controller.signal.aborted) resetSendingIfCurrent();
          return;
        }
        if (!resp.ok && resp.status === 401) {
          try { if (typeof window.handleProtectedAuthFailure === 'function') window.handleProtectedAuthFailure(); } catch (eAuthFail) {}
        }
      }

      if (!resp.ok) {
        var responseMessage = 'AI 服务暂时不可用，请稍后重试';
        var errorCode = '';
        try {
          var rawErrText = await resp.text().catch(function(){ return ''; });
          var errJson = null;
          if (rawErrText) {
            try { errJson = JSON.parse(rawErrText); } catch (parseErr) {
              console.warn('[AI] Non-JSON error response', { status: resp.status, contentType: resp.headers.get('content-type'), bodyPreview: rawErrText.slice(0, 200) });
            }
          }
          if (errJson && errJson.error) responseMessage = String(errJson.error);
          if (errJson && errJson.code) errorCode = String(errJson.code);
          if (errJson && errJson.quota) applyQuota(errJson.quota);
          if (errorCode === 'token_limit') {
            responseMessage = '今日 AI 额度已用完，开通 Pro 可获得 10 倍额度';
          } else if (errorCode === 'search_limit') {
            responseMessage = '今日网页搜索次数已达上限，开通 Pro 可无限搜索';
          } else if (resp.status === 401) {
            // ★ 2026-09-29（审计 S3）：401 走到这里说明上面刷新+重发也失败了，
            //   此时别再回落通用的「AI 服务暂时不可用」（用户会以为 AI 坏了，
            //   其实是登录态失效），给出可操作的文案。
            responseMessage = '登录已失效，请重新登录';
          }
        } catch(e) {}
        // Phase 3: Use shared error classification when enabled
        // （额度类 429 保留专用文案，不被通用分类覆盖）
        if (errorCode !== 'token_limit' && errorCode !== 'search_limit' &&
            window.XtjAiCore && window.XtjAiCore.Errors && window.XtjAiCore.RequestController && window.XtjAiCore.RequestController.FEATURE_FLAG) {
          var classified = window.XtjAiCore.Errors.classify(new Error(responseMessage), {
            httpStatus: resp.status,
            requestId: reqId,
            phase: 'http_response'
          });
          responseMessage = classified.message;
          errorCode = classified.code;
        }
        if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity))) {
          abandonStaleSend();
          return;
        }
        if (sharedCtrl) {
          sharedCtrl.error('http_' + (resp.status || 0));
          if (telemetry) { telemetry.finalize('error', { code: errorCode, phase: 'http_response', message: responseMessage }); }
        }
        hideAssistantTyping();
        try { assistantNode.remove(); } catch (e) {}
        removeThisUserMessage();
        restoreInputText();
        notify(responseMessage);
        resetSendingIfCurrent();
        return;
      }
      
      if (!resp.body) {
        hideAssistantTyping();
        preserveFailedTurn();
        restoreInputText();
        notify('AI 没有响应');
        resetSendingIfCurrent();
        return;
      }
      
      // 读取 SSE 流
      var reader = resp.body.getReader();
      var decoder = new TextDecoder();
      var buffer = '';
      var aiContent = '';
      var aiReasoning = '';
      var sealedContents = [];
      var answerCommitted = false;
      var answerPromoteTimer = null;
      var contentTruncated = false;
      var reasoningStarted = false, reasoningOpenedLive = false;
      // P5: using assistantNode (single DOM node)
      // P5: using assistantBubble (single DOM node)
      var reasoningContainer = null;
      var contentRenderer = null;
      var reasoningRenderer = null;
      var thinkingTimer = null;
      var thinkingStartedAt = 0;
      var finalThinkingElapsedMs = 0;
      // ★ 2026-09-17：标记"正文已开始、思考面板已自动收起"，
      //   保证交接逻辑在同一轮回复里只执行一次。
      var _thinkingSettledOnContent = false;
      var usageResult = null;
      var finalModel = sendSettings.model;
      var finalThinkingMode = _sendThinkingMode;
      var streamContextMemory=null,streamContextBudget=null;
      // ★ 工作模式追踪：记录本次请求是否处于工作模式、实际调用了多少次工具。
      //   用于回复完成后在底部显示「工作模式」徽标与工具调用次数，
      //   让用户能直观确认工作模式确实生效（而不是「感觉跟没打开一样」）。
      var streamWorkMode = sendSettings.workMode;
      var streamToolCount = 0;
      var streamSiteCards = [];
      // 修复(bug5)：DeepSeek 原生联网 sources 事件累积，收尾写入 aiMsg.search_results，
      // 使来源卡片在刷新/切会话后仍能从历史恢复（旧逻辑只插 DOM，刷新即丢）。
      var streamSourceItems = [];
      var _searchStatusSettled = false; // 搜索状态条是否已收敛为完成态（防晚到事件覆盖）
      var streamConvId = null;
      var doneReceived = false;
      var _eofReached = false; // ★ 修复：SSE EOF flush 前置标志此前未声明（严格模式下 EOF 即抛 ReferenceError）
      var evtHandled = false;
      var _finalized = false;
      // ★ 2026-09-17 新增：服务端已明确报错标志 + 最后一条服务端错误文案。
      //   用于把"服务端已告知的失败"与"连接真的意外中断"区分开，
      //   避免后者笼统的"AI 连接中断"文案覆盖前者的真实原因。
      var terminalErrorSeen = false;
      var lastServerError = '';
      // ★ 2026-09-15 新增：工具执行期进度计数（服务端每 3s 推一次 tool_progress），
      //   用于把"进行中"文案更新为"进行中 · 已 12s"，消除长时间静止的假死感。
      var toolProgressTick = 0;
      // ★ 2026-09-17 新增：工具轮次序号。每次 tool_calls 事件开一个新的轮次容器，
      //   用于把并行工具按"轮"分组展示（新一轮不覆盖旧一轮，旧轮折叠保留）。
      var toolRoundSeq = 0;

      function clearAssistantTransientStatus(node) {
        var target = node || assistantNode;
        if (!target) return;
        // ★★★ 2026-09-28 修复（用户报障：「我根本没让它思考，它却一直挂着思考中」）：
        //   发送瞬间为了让用户立刻看到反馈，会在 thinkingMode 开启时
        //   插入一个占位思考节点（标签写死的「思考中」）。但**并非每次回复都有
        //   reasoning 内容** —— 简单提问/工具直答时模型不输出思考过程，
        //   这个占位节点就再也没人管：标签停在「思考中」、思考动画继续转，
        //   直到用户切走会话都还在。
        //   本函数是所有终态路径（done / error / 中断 / 超时 / 工具收尾）的公共收敛点，
        //   放在这里覆盖面最广。只在"确实没有被真实思考内容接管"时才移除：
        //   ① 节点仍带着初始标签「思考中」（说明没有任何 reasoning 流进来）
        //   ② 且节点体内没有用户可读的思考正文
        try { settleUnusedEarlyThinkingNode(target); } catch (eEarlyThink) {}
        // ★ 2026-09-13 修复（"已搜完仍显示正在搜索中、动画一直闪"）：
        //   搜索状态条（.ai-search-status）此前不在此函数的清理范围内，且 done 事件
        //   也不处理它 —— 于是只要走过搜索路径，状态条就永久停留在"联网中…"，
        //   动画无限循环。用户要求"保留显示但修正状态"，故此处**只收敛状态不删除**：
        //   把进行中的"联网中…/正在搜索"改写为终态并停掉动画，保留信息可读。
        try { settleSearchStatus(target); } catch (eSettle2) {}
        // ★ 2026-09-15：工具"轮次"容器同样需要收敛。轮次是第四轮新增的紧凑动画
        //   容器（.ai-tool-round），其 is-running 由摘要行驱动；若不处理，中断后
        //   摘要行会永久停留"并行调用 N 个工具 · 2/5 完成"，图标一直是 ⏳。
        // A missing tool_result is not evidence of success. On any stream terminal,
        // stop unresolved tool spinners as failures instead of silently painting them
        // green; already reported is-done / is-error outcomes remain untouched.
        try {
          var runningSteps = target.querySelectorAll('.ai-tool-step.is-running');
          for (var rsIdx = 0; rsIdx < runningSteps.length; rsIdx++) {
            var rsEl = runningSteps[rsIdx];
            if (rsEl.classList.contains('ai-tool-organizing')) continue;
            rsEl.classList.remove('is-running', 'is-done');
            rsEl.classList.add('is-error');
            var rsIcon = rsEl.querySelector('.ai-tool-step-icon');
            if (rsIcon) rsIcon.textContent = '⚠️';
            var rsStatus = rsEl.querySelector('.ai-tool-step-status');
            if (rsStatus) rsStatus.textContent = '未收到结果';
          }
          var _runningRounds = target.querySelectorAll('.ai-tool-round.is-running');
          for (var _rr = 0; _rr < _runningRounds.length; _rr++) updateToolRoundState(_runningRounds[_rr]);
        } catch (eSettle3) {}
        // ★★★ 2026-09-15 修复（P1-9 根因 + P0-2 语义统一）：
        //   原实现直接 `statusEl.remove()` 掉 `.ai-enhanced-status / .ai-tool-status /
        //   .ai-search-supplement` 三类容器。这带来两个严重副作用：
        //   ① `.ai-tool-status` 同时是**工具结果时间线的容器**（tool_calls 里创建的
        //      `class: 'ai-tool-timeline ai-tool-status'`）。把它 remove() 会连带
        //      删掉整条工具时间线，用户看不到"调用了哪些工具"；
        //   ② 与 settleSearchStatus「保留显示、只收敛状态」的既有语义直接打架 ——
        //      同一个节点被两条逻辑争夺（一个要留、一个要删），时序不同就出现
        //      "有时按钮在、有时消失"的随机表现，正是用户截图里按钮消失的成因。
        //      同时这些容器的移除会改变 DOM 结构，干扰 footer（复制/分享/重新生成）
        //      的挂载位置。
        //   修复策略：**统一改为收敛（保留节点 + 停动画 + 置终态）**，不再删除：
        //   - 先把剩余的 is-running 清干净（停掉呼吸/闪烁动画）；
        //   - 保留工具结果卡片与时间线，用户仍可回看执行过程；
        //   - 仅隐藏纯"进行中"占位（无任何内容）的增强状态条，避免留下空壳。
        var statuses = target.querySelectorAll('.ai-enhanced-status, .ai-tool-status, .ai-search-supplement');
        for (var statusIndex = 0; statusIndex < statuses.length; statusIndex++) {
          var statusEl = statuses[statusIndex];
          // ① 清除进行中动画态（这是"动画一直闪"的直接来源）
          try {
            statusEl.classList.remove('is-running');
            var _innerRunning = statusEl.querySelectorAll('.is-running');
            for (var _ir = 0; _ir < _innerRunning.length; _ir++) _innerRunning[_ir].classList.remove('is-running');
          } catch (eSettleInner) {}
          // ② 含有实际内容的容器（工具时间线 / 结果卡片）**保留**，仅收敛状态
          var hasCard = !!statusEl.querySelector('.ai-tool-result-card');
          var hasSteps = !!statusEl.querySelector('.ai-tool-step');
          if (hasCard || hasSteps) {
            statusEl.classList.add('is-settled');
            continue;
          }
          // ③ 纯占位空壳（无卡片无步骤）：隐藏而非删除，避免破坏 DOM 结构与
          //    其他逻辑持有的节点引用（删除会让后续 append 落在游离节点上）。
          try {
            statusEl.style.display = 'none';
            statusEl.classList.add('is-settled');
          } catch (eHide) {}
        }
        // ★ 2026-09-22：收敛"整理检索结果并作答"占位步骤（详见 settleOrganizingStep 注释）。
        //   它挂在 timeline 上、不在任何 .ai-tool-round 内，上面两段收敛都覆盖不到，
        //   必须在这里单独处理，否则工具走完 + 正文到达前它会一直转圈。
        try { settleOrganizingStep(target); } catch (eSettleOrg) {}
        // ★★★ 2026-09-28 修复（用户报障：「正文都回答完了，上面还在写整理中/调用中」）：
        //   上面的收敛只作用于 `.ai-tool-status` 容器内部，而工具轮次
        //   （.ai-tool-round）与活动区（.ai-tool-activity）位于
        //   `.ai-tool-timeline` 里，**不在 .ai-tool-status 之内** ——
        //   于是流结束时它们的 is-running 一直留着：轮次摘要行继续转、活动区
        //   头的旋转环继续转，正文却已经在下面渲染完毕。
        //   这里对流终态做一次"无条件兜底收敛"：把时间线里所有残留的
        //   is-running 全部落定（含轮次、条目、占位），再强制刷新活动区摘要。
        try {
          var _tlNodes = target.querySelectorAll('.ai-tool-timeline, .ai-tool-round, .ai-tool-activity');
          for (var _ti = 0; _ti < _tlNodes.length; _ti++) {
            var _tlEl = _tlNodes[_ti];
            if (!_tlEl.classList.contains('is-running')) continue;
            _tlEl.classList.remove('is-running');
            if (_tlEl.classList.contains('ai-tool-round')) {
              _tlEl.classList.add('is-done', 'is-collapsed');
            } else if (_tlEl.classList.contains('ai-tool-activity')) {
              _tlEl.classList.add('is-done', 'is-collapsed');
            }
          }
          // 条目级残留（轮次内的 step）
          var _tlSteps = target.querySelectorAll('.ai-tool-round-list .ai-tool-step.is-running');
          for (var _ts = 0; _ts < _tlSteps.length; _ts++) {
            var _tsEl = _tlSteps[_ts];
            if (_tsEl.classList.contains('ai-tool-organizing')) continue;
            _tsEl.classList.remove('is-running');
            _tsEl.classList.add('is-done');
            var _tsSt = _tsEl.querySelector('.ai-tool-step-status');
            if (_tsSt) _tsSt.textContent = '已完成';
          }
          // 收敛后刷新活动区总摘要（否则头行文案仍停在"正在使用工具"）
          var _tlActs = target.querySelectorAll('.ai-tool-activity');
          for (var _ta = 0; _ta < _tlActs.length; _ta++) {
            try { updateToolActivity(_tlActs[_ta]); } catch (eUpAct) {}
          }
        } catch (eSettleTimeline) {}
      }

      function appendStoppedNote(node, kind) {
        if (!node || node.querySelector('.ai-stop-note')) return;
        var text = kind === 'timeout' ? '请求超时，可点击继续' : '已停止，可点击继续';
        try { node.appendChild(el('div', { class: 'ai-error-note ai-stop-note' }, text)); } catch (eNote) {}
      }

      // ★ A-H3：SSE 溢出截断提示。已收到的内容保留落定后，在气泡下方挂一条
      //   截断说明，让用户知道后面被截掉了，而不是以为回复本来就这么短。
      function appendTruncatedNote(node) {
        if (!node || node.querySelector('.ai-truncated-note')) return;
        try { node.appendChild(el('div', { class: 'ai-truncated-note ai-tail-reveal' }, '内容过长，已截断显示已收到的部分')); } catch (eNote) {}
      }

      function attachContinueGenerateBtn(node, msgHost) {
        if (!node || node.querySelector('.ai-continue-btn')) return;
        var btn = el('button', { type: 'button', class: 'ai-continue-btn', text: '继续生成' });
        btn.addEventListener('click', function() {
          if (S.sending) {
            notify('正在回复中，请稍候');
            return;
          }
          var lastUser = '';
          for (var i = S.messages.length - 1; i >= 0; i--) {
            if (S.messages[i] && S.messages[i].role === 'user') {
              lastUser = String(S.messages[i].content || '');
              break;
            }
          }
          if (!lastUser) {
            notify('没有可继续的消息');
            return;
          }
          // ★★ 2026-09-29（审计 M8「继续生成按钮点击后永久停在「继续中…」」）：
          //   现象：回复被中断后点「继续生成」，按钮变灰显示「继续中…」；新一轮回复
          //   生成完毕后它仍然是灰的，再想续写只能自己手动输入。
          //   根因：`btn.disabled = true; btn.textContent = '继续中…'` 之后只在
          //   catch(eSend) 分支回滚，成功路径没有任何复位；而按钮挂在**旧的**
          //   assistantNode 上，新一轮生成结束后无人处理它。
          //   修法：发起新一轮前先移除页面上所有「继续生成」按钮（含本按钮自身）——
          //   ① 避免同时挂多个按钮；② 本按钮已完成使命，直接移除，
          //   新一轮若再次中断会由 attachContinueGenerateBtn 重新挂一个全新按钮。
          btn.disabled = true;
          btn.textContent = '继续中…';
          try {
            var _oldBtns = document.querySelectorAll('.ai-continue-btn');
            for (var _ob = 0; _ob < _oldBtns.length; _ob++) {
              var _obEl = _oldBtns[_ob];
              if (_obEl && _obEl.parentNode) _obEl.parentNode.removeChild(_obEl);
            }
          } catch (eOldBtn) {}
          var inputEl = S.inputEl || document.getElementById('aiChatInput');
          var sendEl = S.sendBtnEl || document.getElementById('aiChatSend');
          var host = msgHost || S.messagesEl || document.getElementById('aiChatMessages');
          // ★ A-M2：先把输入框里的草稿记进会话草稿表（不切换会话、不动输入框），
          //   再发起不进历史的内部续写请求；模板句不再写进输入框、不再覆盖草稿。
          try { if (typeof S._saveAiComposerDraft === 'function') S._saveAiComposerDraft(); } catch (eDraft) {}
          try {
            if (typeof handleSendMessage === 'function') handleSendMessage(inputEl, sendEl, host, null, undefined, { noFlight: true, continuation: true, continuationText: '请在上文基础上继续写完，不要重复已说内容。' });
            else notify('无法继续，请手动重发');
          } catch (eSend) {
            notify('继续失败，请手动重发');
            // ★ 2026-09-29（审计 M8）：发起前已把按钮摘出文档树，回滚时要重新挂回去，
            //   否则用户连"再试一次"的入口都没有。
            btn.disabled = false;
            btn.textContent = '继续生成';
            try {
              if (!btn.parentNode && node && node.parentNode) node.appendChild(btn);
            } catch (eBtnBack) {}
          }
        });
        node.appendChild(btn);
      }

      function finishAiMessage(node, content, thinking, evt) {
        // P4 修复: 防止重复 finalize
        if (_finalized) return;
        // ★★ 2026-09-29（审计 S2「切会话/中止后旧流仍继续收尾」）：
        //   现象：A 会话 AI 还在输出时切到 B，B 里会多出一条 A 的 AI 回复并写进 B 的缓存。
        //   根因：旧流 catch 里只靠 `(S._currentReqId === reqId && customModelIdentityCurrent(sendIdentity))` 判定，而 switchConversation
        //   此前不作废 _currentReqId，于是收尾照常执行 push + 写缓存。
        //   修法：① 节点已脱离文档树（随 messagesEl.innerHTML='' 被摘掉）直接返回；
        //   ② 本请求已不是当前请求（切会话/关面板会把 _currentReqId 置空）也直接返回。
        //   两道校验都在 push / 写缓存之前，杜绝把上一会话的回复写进新会话。
        //   注意用 `isConnected === false` 而非 `!isConnected`：某些非标准 DOM 实现
        //   上没有该属性，取反会误伤（宁可放过，不可错杀）。
        if (!node || node.isConnected === false) return;
        if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity))) return;
        _finalized = true;
        // A stage is only a live progress indicator. Keeping it after the
        // answer is rendered makes a completed answer look permanently stuck.
        clearAssistantTransientStatus(node);
        if (thinkingTimer) {
          finalThinkingElapsedMs = thinkingTimer.stop();
        }
        // ★ 2026-10-29：只用 > 0 的服务端值覆盖客户端实测值。
        //   服务端在「只有思考、没有正文」的轮次里永远不结算耗时，会下发 0；
        //   旧判定 `>= 0` 让这个 0 覆盖掉 thinkingTimer.stop() 测到的真实时长，
        //   于是界面上稳定出现「已思考 0s」。0 视为「服务端没测到」，保留客户端值。
        if (evt && typeof evt.thinking_elapsed_ms === 'number' && Number.isFinite(evt.thinking_elapsed_ms) && evt.thinking_elapsed_ms > 0) finalThinkingElapsedMs = evt.thinking_elapsed_ms;
        if (reasoningRenderer) {
          var settledReasoning = activeReasoningSegment && activeReasoningSegment.__rawReasoning;
          reasoningRenderer.finish(settledReasoning ? cleanReasoningText(settledReasoning) : undefined);
        }

        // 判断是否有有效正文；没有时给出兜底提示，避免气泡完全空白
        var hasContent = !!(content && String(content).trim().length > 0);
        var hasSealed = sealedContents.some(function(part) { return String(part || '').trim(); });
        var hasThinking = !!(thinking && String(thinking).trim().length > 0);
        var stoppedEarly = !!(evt && evt.interrupted === true);
        var fallbackText = hasThinking ? 'AI 只返回了思考过程，没有生成正文回复。' : 'AI 暂无回复，请重试。';
        if (!hasContent && assistantBubble) {
          // 修复(bug1)：ai-empty-fallback 是 contentRenderer.finish('') 写入的降级文案，
          // 不是模型真实正文；回读它会导致纯思考轮次多出一个「AI 暂无回复」错误气泡。
          var keptBubble = assistantBubble.classList.contains('ai-empty-fallback')
            ? '' : String(assistantBubble.textContent || '').trim();
          if (keptBubble && keptBubble !== '正在回复…' && keptBubble !== '正在思考中' && keptBubble !== '正在查看照片…'
              && keptBubble !== 'AI 暂无回复，请重试。' && keptBubble !== 'AI 暂无回复。') {
            content = keptBubble;
            hasContent = true;
          }
        }
        // 只有思考、没有正文时不把兜底文案写进气泡；停止或超时则保留已显示内容。
        var thinkingNode = node.querySelector ? node.querySelector('.ai-thinking') : null;
        var thinkingOnly = !hasContent && !hasSealed && hasThinking && !!thinkingNode && !stoppedEarly;

        if (contentRenderer && !contentRenderer.isCancelled) {
          if (hasContent) {
            contentRenderer.finish(content);
          } else if (thinkingOnly || stoppedEarly || hasSealed) {
            try { contentRenderer.stop(); } catch (eStopRender) {}
          } else {
            contentRenderer.finish(fallbackText);
          }
        } else if (hasContent && assistantBubble) {
          createSmoothTextRenderer(assistantBubble).finish(content);
        } else if (!stoppedEarly && !hasSealed && !thinkingOnly && assistantBubble) {
          // 渲染器已被 cancel() 时 finish() 不会重绘，空回复才在这里补兜底文案。
          createSmoothTextRenderer(assistantBubble).finish(fallbackText);
        }
        turnSettled = true;
        cleanupRenderers();
        if (node) {
          node.classList.remove('generating');
        }
        if (assistantBubble) {
          assistantBubble.classList.remove('ai-typing');
          if (thinkingOnly) {
            assistantBubble.style.display = 'none';
            assistantBubble.style.opacity = '1';
            assistantBubble.style.visibility = 'visible';
            try { assistantBubble.innerHTML = ''; } catch (eClear) {}
          } else {
            assistantBubble.style.opacity = '1';
            assistantBubble.style.display = 'block';
            assistantBubble.style.visibility = 'visible';
          }
          // ★ 修复：不要内联写死气泡文字颜色。CSS 已用 `color: var(--ai-text)` 随主题切换
          //   （浅色 #223130 / 深色 #edf2ef），这里之前写死 '#1f2937' 会覆盖暗色模式变量，
          //   导致深色背景下回复文字对比度不足看不清。
          assistantBubble.style.removeProperty('color');
          // Responsive CSS owns the font throughout the reply. A completion-only
          // inline size would rewrap every mobile paragraph at the last frame.
          assistantBubble.style.removeProperty('font-size');
        }
        setAiRootState('ai-idle');
        
        var thinkingBodyHasText = false;
        try {
          var liveThinkingBody = node.querySelector('.ai-thinking-body');
          thinkingBodyHasText = !!(liveThinkingBody && String(liveThinkingBody.textContent || '').trim());
        } catch (eThinkingBody) {}
        if ((thinking || thinkingBodyHasText || node.querySelector('.ai-process-timeline') || reasoningStarted && finalThinkingElapsedMs>0) && finalThinkingMode !== 'off' && _sendThinkingMode !== 'off') {
          // ★ 修复：优先用 reasoningContainer（流式期间创建的），但必须验证节点仍在 DOM 中。
          //   本轮使用发送时的档位，切换设置只影响下一次发送。
          //   此前若 reasoningContainer 持有脱离 DOM 的陈旧引用（search_supplement 重置、
          //   sanitized_content 替换 innerHTML 等场景），代码误以为按钮已存在而跳过创建，
          //   导致"已思考"折叠按钮消失。现在双重校验：变量非空 + 节点仍连接在文档中。
          var rNode = (reasoningContainer && reasoningContainer.isConnected) ? reasoningContainer : (node ? node.querySelector('.ai-thinking') : null);
          if (!rNode && node) {
            rNode = buildReasoningNode(thinking, messagesEl);
            node.insertBefore(rNode, node.firstChild);
          } else if (rNode) {
            var body = rNode.querySelector('.ai-thinking-body');
            reconcileReasoningBody(body, thinking);
          }
          if (rNode) {
            var settledRail = node && node.querySelector(':scope > .ai-process-rail');
            var railHasSteps = !!(settledRail && settledRail.querySelector('.ai-rail-beat, .ai-tool-step'));
            var thinkingOpen = false;
            if (railHasSteps) thinkingOpen = false;
            else if (thinkingOnly || rNode.__userCollapsed === false) thinkingOpen = true;
            else if (rNode.__userCollapsed === true) thinkingOpen = false;
            else if (evt && evt.interrupted === true) thinkingOpen = rNode.classList.contains('expanded');
            else if (node && node.querySelector('.ai-tool-step.is-error')) thinkingOpen = true;
            setThinkingExpanded(rNode, thinkingOpen, messagesEl);
            if (railHasSteps) {
              rNode.__processSettled = true;
              // 修复(bug4)：用户流式期间手动点开（__userCollapsed===false）时保持展开，
              // 不被无条件 !thinkingOnly 拍扁。
              if (typeof rNode.__userCollapsed !== 'boolean' || rNode.__userCollapsed !== false) {
                rNode.__userCollapsed = !thinkingOnly;
              }
              // 回复结束：时间轴和思考一起折叠；有工具失败时保持展开，失败明细默认可见。
              var railKeepOpen = !!(node && node.querySelector('.ai-tool-step.is-error'));
              rNode.classList.toggle('is-rail-open', railKeepOpen);
              settledRail.classList.toggle('is-folded', !railKeepOpen);
              var railToggle = rNode.querySelector('.ai-thinking-toggle');
              if (railToggle) railToggle.setAttribute('aria-expanded', railKeepOpen ? 'true' : 'false');
            } else if (settledRail) settledRail.classList.remove('is-folded');
            if (thinkingTimer) {
              thinkingTimer.syncFinal(finalThinkingElapsedMs);
            } else {
              setThinkingStatus(rNode, thinkingElapsedLabel(finalThinkingElapsedMs, '思考过程'));
            }
          }
        } else if (stoppedEarly && node) {
          var stuckThinkLabel = node.querySelector('.ai-thinking-label');
          if (stuckThinkLabel && /^正在(?:思考|查看照片)/.test(String(stuckThinkLabel.textContent || ''))) {
            stuckThinkLabel.textContent = finalThinkingElapsedMs > 0 ? ('已思考 ' + formatThinkingElapsed(finalThinkingElapsedMs)) : '已停止';
          }
          var stuckThink = node.querySelector('.ai-thinking');
          if (stuckThink) { try { setThinkingActive(stuckThink, false); } catch (eStuck) {} }
        } else if (reasoningContainer) {
          if (thinkingTimer) thinkingTimer.cancel();
          try { reasoningContainer.remove(); } catch (e) {}
          reasoningContainer = null;
        }
        cancelAnswerPromote();
        if (node && _sendThinkingMode !== 'off' && (hasContent || hasSealed)) {
          var provisionalLeft = node.querySelectorAll('.ai-rail-beat.is-provisional');
          for (var pli = 0; pli < provisionalLeft.length; pli++) provisionalLeft[pli].remove();
          settleRunningProcess(true);
          dropEmptyProcessRail(node);
        }
        
        var searchCount = evt ? evt.search_count : 0;
        var searchQuery = evt ? evt.search_query : '';
        var searchResults = evt && Array.isArray(evt.search_results) ? evt.search_results : null;
        // 修复(bug5)：DeepSeek 原生联网的 sources 事件没有随 done 回传，这里用流式累积的来源补齐。
        if ((!searchResults || !searchResults.length) && streamSourceItems.length) searchResults = streamSourceItems.slice(0, 50);
        if (!searchCount && searchResults && searchResults.length) searchCount = searchResults.length;
        var searchExpiresAt = evt && typeof evt.search_expires_at === 'number' ? evt.search_expires_at : 0;
        userMsg._pendingSync = !(evt && evt.saved === true);
        userMsg._historyRequestAtCommit = S.historyRequestId;
        var aiMsg = {
          role: 'assistant',
          content: sealedContents.join('') + String(content || ''),
          client_request_id: reqId,
          followups:evt&&Array.isArray(evt.followups)?evt.followups:[],
          context_memory:evt&&evt.context_memory||streamContextMemory,context_budget:evt&&evt.context_budget||streamContextBudget,
          _pendingSync: userMsg._pendingSync,
          _historyRequestAtCommit: S.historyRequestId,
          interrupted: !!(evt && evt.interrupted === true),
          reasoning: (finalThinkingMode !== 'off' ? thinking : ''),
          process_events: snapshotAiProcess(node),
          site_cards: streamSiteCards.slice(0, 32),
          created_at: new Date().toISOString(),
          thinking_mode: finalThinkingMode,
          thinking_elapsed_ms: finalThinkingElapsedMs,
          search_count: searchCount,
          search_query: searchQuery,
          search_results: searchResults,
          search_expires_at: searchExpiresAt,
          usage: Object.assign({}, usageResult || {}, {
            model: finalModel,
            thinking_mode: finalThinkingMode
          })
        };
        S.messages.push(aiMsg);
        // ★ D-H3：长会话实时发送也会无限追加，收尾同样按 500 条剪最旧的。
        pruneAiHistory(messagesEl, []);
        if (hasContent && !(evt && evt.interrupted) && S._voiceConversation) S._voiceConversation.reply(content);
        // ★ 2026-09-29（审计 S1）：登记本轮的本地 assistant 消息，并把节点与消息
        //   互相关联，供首屏历史到达时按"是否本地未同步"保留气泡。
        if (S._pendingLocalMsgs.indexOf(aiMsg) === -1) S._pendingLocalMsgs.push(aiMsg);
        if (node){node._msgRef=aiMsg;attachAiFollowups(node,aiMsg);var completedReader=aiReading(messagesEl,false);if(completedReader){completedReader.track(node,aiMsg,{pin:false});if(content.length>4000)completedReader.decorateReport({node:node,contentEl:assistantBubble,text:content});}}
        // 流式完成后立刻写本地缓存，避免关面板/重进时服务端尚未落库导致「上一条不见了」
        try { setAiHistoryCache(S.conversationId, S.messages); } catch (eCache) {}
        // ★ 2026-09-29（审计 S1 收尾）：本轮已成功落定，清空"本地待同步"引用。
        //   否则若之后又触发 loadHistory(!before)（如重进会话），服务端已落库的
        //   等价消息会和这里的本地引用被 concat 成两条，造成重复问答。
        //   只在流式进行中保留 _pendingLocalMsgs，落定即清，生命周期严格对齐。
        if (S._pendingLocalMsgs.length > 40) S._pendingLocalMsgs = S._pendingLocalMsgs.slice(-40);
        
        if (node) {
          // 如果有搜索结果，把已有的搜索条移入消息节点（而非单独在 container 里）
          var liveSearchBar = null;
          if (searchCount > 0) {
            liveSearchBar = node.querySelector('.ai-search-status');
          }
          if (liveSearchBar) {
            node.appendChild(liveSearchBar);
          } else if (searchCount > 0) {
            node.appendChild(buildSearchStatusBar({
              count: searchCount,
              query: searchQuery || '',
              results: searchResults || []
            }));
          }
          // ★ 2026-11-14：收尾尾部节点轻淡入，避免按钮/时间「突然闪现」。
          var footer = el('div', { class: 'ai-msg-footer ai-tail-reveal' });
          if (aiMsg.created_at) footer.appendChild(el('span', { class: 'ai-msg-time', text: fmtTime(aiMsg.created_at) }));
          // ★ 工作模式徽标：让用户能明确看到「这条回复是工作模式产出的」，
          //   避免开了工作模式却因为界面无变化而误以为没生效。
          //   优先用本次流式实时记录（streamWorkMode），历史回看回退到消息持久化字段。

          if (streamToolCount > 0) {
            footer.appendChild(el('span', { class: 'ai-msg-agent-badge', text: '调用工具 ' + streamToolCount + ' 次' }));
          }
          if (finalThinkingMode && finalThinkingMode !== 'off') {
            footer.appendChild(el('span', { class: 'ai-msg-thinking-badge', text: '思考 ' + finalThinkingMode }));
          }
          if (usageResult || finalModel) {
            var usageLine = buildUsageLine(aiMsg.usage);
            if (usageLine) footer.appendChild(el('span', { class: 'ai-msg-usage', text: usageLine }));
          }
          if (sendSettings.study && String(aiMsg.content || '').trim()) { addStudyExportAction(footer, function() { return aiMsg.content; }); addStudyQuickActions(footer); }
          if (footer.children.length > 0) node.appendChild(footer);
          try {
            var _realNode = (node && node.isConnected) ? node
              : (assistantBubble && assistantBubble.closest ? assistantBubble.closest('.ai-msg') : null);
            if (_realNode && footer && !footer.isConnected) _realNode.appendChild(footer);
          } catch (eEnsureActs) {}
        }
      }

      interruptedFinalizer = function() {
        // Read the complete received buffers, including text still waiting for
        // the animation renderer, and settle timers/tool indicators immediately.
        try { if (reasoningRenderer && reasoningRenderer.flush) reasoningRenderer.flush(); } catch (eFlushR) {}
        try { if (contentRenderer && contentRenderer.flush) contentRenderer.flush(); } catch (eFlushC) {}
        var bubbleText = assistantBubble ? String(assistantBubble.textContent || '').trim() : '';
        var visibleAnswer = bubbleText && bubbleText !== '正在回复…' && bubbleText !== '正在思考中' && bubbleText !== '正在查看照片…';
        var keptVisible = !!(String(aiContent || '').trim() || String(aiReasoning || '').trim() || sealedContents.length ||
          visibleAnswer ||
          assistantNode.querySelector('.ai-reasoning-segment, .ai-content-segment, .ai-process-timeline, .ai-process-rail, .ai-tool-step'));
        if (keptVisible) {
          finishAiMessage(assistantNode, aiContent, aiReasoning, { interrupted: true });
          // 被打断时还没有任何正文：把空气泡藏起来，只留思考、工具时间轴和「已停止」提示。
          try {
            var interruptedBubble = assistantNode.querySelector('.ai-msg-bubble:not(.ai-content-segment)');
            if (interruptedBubble && !String(interruptedBubble.textContent || '').trim() && !interruptedBubble.querySelector('img, table, pre')) {
              interruptedBubble.style.display = 'none';
              interruptedBubble.classList.remove('ai-typing', 'ai-reply-pending', 'ai-streaming-soft', 'ai-flow-in');
            }
          } catch (eEmptyBubble) {}
          appendStoppedNote(assistantNode, stopNoteKind);
          var liveThinkLabel = assistantNode.querySelector('.ai-thinking-label');
          if (liveThinkLabel && /^正在(?:思考|查看照片)/.test(String(liveThinkLabel.textContent || ''))) {
            liveThinkLabel.textContent = finalThinkingElapsedMs > 0 ? ('已思考 ' + formatThinkingElapsed(finalThinkingElapsedMs)) : '已停止';
          }
          try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eStopCont) {}
        } else {
          _finalized = true;
          turnSettled = true;
          assistantNode.remove();
        }
        cleanupRenderers();
        if (reader) { try { reader.cancel().catch(function() {}); } catch (eCancelRead) {} }
      };

      function cleanupRenderers() {
        if (thinkingTimer) {
          try { thinkingTimer.cancel(); } catch (e0) {}
          thinkingTimer = null;
        }
        if (contentRenderer) {
          try { contentRenderer.cancel(); } catch (e) {}
          contentRenderer = null;
        }
        if (reasoningRenderer) {
          try { reasoningRenderer.cancel(); } catch (e2) {}
          reasoningRenderer = null;
        }
        if (S.streamCleanup === cleanupRenderers) {
          S.streamCleanup = null;
        }
      }
      S.streamCleanup = cleanupRenderers;

      function ensureAssistantReady() {
        hideAssistantTyping();
        return assistantNode;
      }

      function ensureReasoningNode() {
        ensureAssistantReady();
        if (!reasoningContainer) {
          reasoningContainer = assistantNode.querySelector('.ai-thinking');
        }
        if (!reasoningContainer) {
          reasoningContainer = buildReasoningNode('', messagesEl);
          assistantNode.insertBefore(reasoningContainer, assistantNode.firstChild);
          if (reasoningContainer.__userCollapsed !== false) setThinkingExpanded(reasoningContainer, false, messagesEl);
        }
        return reasoningContainer;
      }

      var activeToolTimeline = null, activeReasoningSegment = null, activeRailBeat = null, railReasonCursor = 0;
      function paintRailSentence(beat, text, auto) {
        var value = String(text || '').trim();
        if (!beat || !value) return;
        beat.__narration = value;
        beat.__autoSentence = !!auto;
        beat.classList.remove('no-sentence');
        var label = beat.querySelector('.ai-rail-sentence-text');
        if (label && label.textContent !== value) label.textContent = value;
        var cleaned = cleanReasoningText(aiReasoning.slice(Math.max(0, railReasonCursor)));
        if (cleaned) {
          beat.__reasoning = cleaned;
          var reason = beat.querySelector('.ai-rail-reason');
          if (reason) reason.textContent = cleaned;
          beat.classList.remove('no-reason');
        }
      }
      function latestReasoningLine(text) {
        var raw = String(text || '');
        if (raw.length > 240) raw = raw.slice(-240);
        var clean = cleanReasoningText(raw).replace(/\s+/g, ' ').trim();
        if (!clean) return '';
        var cut = -1;
        for (var i = 0; i < clean.length - 1; i++) {
          var ch = clean.charAt(i);
          // 中文句末标点，或后跟空格的英文句号，都算一句的结束。
          if ('。！？!?'.indexOf(ch) >= 0 || (ch === '.' && clean.charAt(i + 1) === ' ')) cut = i;
        }
        var line = (cut >= 0 ? clean.slice(cut + 1) : clean).trim();
        if (!line) line = clean;
        if (line.length > 80) line = line.slice(0, 80) + '…';
        return line;
      }
      function clearRailLiveLine() {
        var live = assistantNode.querySelector('.ai-process-rail .ai-rail-live');
        if (live) live.remove();
      }
      function ensureRailFold() {
        var rail = assistantNode.querySelector(':scope > .ai-process-rail');
        if (!rail) {
          rail = el('div', { class: 'ai-process-rail' });
          rail.appendChild(el('div', { class: 'ai-rail-fold' }));
          if (assistantBubble && assistantBubble.parentNode === assistantNode) assistantNode.insertBefore(rail, assistantBubble);
          else assistantNode.appendChild(rail);
        }
        var fold = rail.querySelector(':scope > .ai-rail-fold');
        if (!fold) {
          fold = el('div', { class: 'ai-rail-fold' });
          while (rail.firstChild) fold.appendChild(rail.firstChild);
          rail.appendChild(fold);
        }
        return fold;
      }
      // 正文开始：只停掉实时行，思考、过渡句和工具调用继续展开。
      // 回复结束（final）：思考原文、单句思考和整条时间轴一起折叠成顶部的「已思考」，点开可回看；
      // 有工具失败时时间轴保持展开，失败明细和重试默认可见。
      function settleRunningProcess(final) {
        if (_sendThinkingMode === 'off') return;
        var thinking = assistantNode.querySelector('.ai-thinking');
        var rail = assistantNode.querySelector(':scope > .ai-process-rail');
        clearRailLiveLine();
        if (thinking) thinking.__processSettled = true;
        if (!final) return;
        foldReasoningIntoBeat(true);
        if (rail) {
          var openBeats = rail.querySelectorAll('.ai-rail-beat.is-open');
          for (var ob = 0; ob < openBeats.length; ob++) {
            openBeats[ob].classList.remove('is-open');
            var obButton = openBeats[ob].querySelector('.ai-rail-sentence');
            if (obButton) obButton.setAttribute('aria-expanded', 'false');
          }
        }
        if (thinking) {
          // 修复(bug4)：尊重用户流式期间手动点开的思考面板（__userCollapsed===false），
          // 以及工具报错需保持展开的状态。旧逻辑无条件写死 true，会把用户手动展开的面板
          // 在 done 收尾时强行拍扁。
          var railHasStepsEarly = !!(rail && rail.querySelector('.ai-rail-beat, .ai-tool-step'));
          var toolFailedEarly = !!assistantNode.querySelector('.ai-tool-step.is-error');
          var shouldCollapse = thinking.__userCollapsed !== false && !(toolFailedEarly && !railHasStepsEarly);
          if (shouldCollapse) {
            thinking.__userCollapsed = true;
            setThinkingExpanded(thinking, false, messagesEl);
          } else {
            setThinkingExpanded(thinking, true, messagesEl);
          }
        }
        var railHasSteps = !!(rail && rail.querySelector('.ai-rail-beat, .ai-tool-step'));
        var keepOpen = railHasSteps && !!assistantNode.querySelector('.ai-tool-step.is-error');
        if (railHasSteps) {
          rail.classList.toggle('is-folded', !keepOpen);
          if (thinking) {
            thinking.classList.toggle('is-rail-open', keepOpen);
            var railToggleBtn = thinking.querySelector('.ai-thinking-toggle');
            if (railToggleBtn) railToggleBtn.setAttribute('aria-expanded', keepOpen ? 'true' : 'false');
          }
        }
      }
      function dropEmptyProcessRail(node) {
        var rail = (node || assistantNode) && (node || assistantNode).querySelector(':scope > .ai-process-rail');
        if (rail && !rail.querySelector('.ai-rail-beat, .ai-tool-step, .ai-rail-live')) rail.remove();
      }
      function cancelAnswerPromote() {
        if (answerPromoteTimer) { clearTimeout(answerPromoteTimer); answerPromoteTimer = null; }
      }
      // A sentence can still be narration until the next event. Hold it on the
      // rail, and only start the answer once a pause shows no tool is coming.
      function promoteRunningAnswer(evtReceivedAt) {
        if (_sendThinkingMode === 'off' || answerCommitted) return;
        if (!String(aiContent || '').trim() || !assistantNode || assistantNode.isConnected === false) return;
        answerCommitted = true;
        cancelAnswerPromote();
        var stale = assistantNode.querySelectorAll('.ai-rail-beat.is-provisional');
        for (var si = 0; si < stale.length; si++) stale[si].remove();
        settleRunningProcess();
        dropEmptyProcessRail(assistantNode);
        ensureAssistantBubbleReady();
        // 正文气泡第一次出现时，用和时间轴同一节奏的淡入 + 轻微位移。
        if (assistantBubble && !assistantBubble.__flowShown) {
          assistantBubble.__flowShown = true;
          assistantBubble.classList.add('ai-flow-in');
        }
        if (contentRenderer) contentRenderer.append(aiContent, evtReceivedAt);
      }
      function scheduleAnswerPromote(evtReceivedAt, delayMs) {
        if (_sendThinkingMode === 'off' || answerCommitted || answerPromoteTimer) return;
        var scheduledReq = reqId;
        answerPromoteTimer = setTimeout(function() {
          answerPromoteTimer = null;
          if (scheduledReq !== S._currentReqId || !customModelIdentityCurrent(sendIdentity)) return;
          promoteRunningAnswer(evtReceivedAt);
        }, delayMs || 280);
      }
      function unfoldRunningProcess() {
        var thinking = assistantNode.querySelector('.ai-thinking');
        var rail = assistantNode.querySelector(':scope > .ai-process-rail');
        if (thinking) thinking.__processSettled = false;
        if (rail) {
          rail.classList.remove('is-folded');
          if (thinking && rail.querySelector('.ai-rail-beat, .ai-tool-step')) thinking.classList.add('is-rail-open');
        }
      }
      function syncRailLiveLine() {
        clearRailLiveLine();
      }
      function showProvisionalNarration(text) {
        var value = String(text || '').trim();
        if (!value) return;
        if (contentRenderer) {
          try { contentRenderer.stop(); } catch (eStopProvisional) {}
          contentRenderer = null;
        }
        if (assistantBubble) {
          assistantBubble.textContent = '';
          assistantBubble.classList.remove('ai-typing', 'ai-content-segment', 'ai-reply-pending', 'ai-streaming-soft', 'ai-flow-in');
          assistantBubble.style.display = 'none';
          try { delete assistantBubble.__xtjStreamHtml; } catch (eHtml) { assistantBubble.__xtjStreamHtml = ''; }
        }
        clearRailLiveLine();
        var fold = ensureRailFold();
        var beat = fold.querySelector(':scope > .ai-rail-beat.is-provisional');
        if (!beat) {
          beat = createProcessRailBeat(value, aiReasoning.slice(railReasonCursor));
          beat.classList.add('is-provisional');
          fold.appendChild(beat);
        } else {
          beat.__narration = value;
          var label = beat.querySelector('.ai-rail-sentence-text');
          if (label && label.textContent !== value) label.textContent = value;
          beat.classList.remove('no-sentence');
        }
        activeRailBeat = beat;
      }
      function commitNarrationToRail(text) {
        var value = String(text || '').trim();
        if (!value) return;
        if (contentRenderer) {
          try { contentRenderer.stop(); } catch (eStopNarration) {}
          contentRenderer = null;
        }
        if (assistantBubble) {
          assistantBubble.textContent = '';
          assistantBubble.classList.remove('ai-typing', 'ai-content-segment', 'ai-reply-pending', 'ai-streaming-soft', 'ai-flow-in');
          assistantBubble.__flowShown = false;
          assistantBubble.style.display = 'none';
          try { delete assistantBubble.__xtjStreamHtml; } catch (eHtml) { assistantBubble.__xtjStreamHtml = ''; }
        }
        clearRailLiveLine();
        var fold = ensureRailFold();
        var provisional = fold.querySelector(':scope > .ai-rail-beat.is-provisional');
        var slice = aiReasoning.slice(railReasonCursor);
        railReasonCursor = aiReasoning.length;
        if (provisional) {
          provisional.classList.remove('is-provisional');
          provisional.__narration = value;
          var provisionalLabel = provisional.querySelector('.ai-rail-sentence-text');
          if (provisionalLabel) provisionalLabel.textContent = value;
          provisional.classList.remove('no-sentence');
          var cleaned = cleanReasoningText(slice);
          provisional.__reasoning = cleaned;
          var reason = provisional.querySelector('.ai-rail-reason');
          if (cleaned && reason) {
            reason.textContent = cleaned;
            provisional.classList.remove('no-reason');
          }
          activeRailBeat = provisional;
          activeRailBeat.__autoSentence = false;
        } else if (activeRailBeat && activeRailBeat.isConnected && activeRailBeat.__autoSentence && !activeRailBeat.querySelector('.ai-tool-step')) {
          paintRailSentence(activeRailBeat, value, false);
          activeRailBeat.__narration = value;
          activeRailBeat.__reasoning = cleanReasoningText(slice);
          var autoReason = activeRailBeat.querySelector('.ai-rail-reason');
          if (activeRailBeat.__reasoning && autoReason) autoReason.textContent = activeRailBeat.__reasoning;
          if (activeRailBeat.__reasoning) activeRailBeat.classList.remove('no-reason');
        } else {
          activeRailBeat = createProcessRailBeat(value, slice);
          activeRailBeat.__autoSentence = false;
          fold.appendChild(activeRailBeat);
        }
        sealedContents.push(value);
        aiContent = '';
        foldReasoningIntoBeat();
      }
      function closeReasoningSegment() {
        if (reasoningRenderer) {
          var settledReasoning = activeReasoningSegment && activeReasoningSegment.__rawReasoning;
          reasoningRenderer.finish(settledReasoning ? cleanReasoningText(settledReasoning) : undefined);
          reasoningRenderer = null;
        } else if (activeReasoningSegment && activeReasoningSegment.__rawReasoning) {
          var thinking = activeReasoningSegment.closest('.ai-thinking');
          if (thinking && thinking.classList.contains('expanded')) paintReasoningHtml(activeReasoningSegment, activeReasoningSegment.__rawReasoning);
        }
        activeReasoningSegment = null;
      }
      function processBody() {
        var rn = ensureReasoningNode(), body = rn.querySelector('.ai-thinking-body');
        if (!body.__orderedProcess) { body.textContent = ''; body.__orderedProcess = true; rn.classList.add('ai-ordered-process'); }
        return body;
      }
      // 2026-10-31：时间轴已经有一拍之后，新的思考直接在最新一拍下面实时显示；
      //   模型写出过渡句或开始调用工具时，这段思考自动折进那一拍，再接着往下写。
      //   折起来的思考仍留在「已思考」的思考区里（隐藏），历史记录和最终展开看到的内容不变。
      function liveThoughtHost() {
        if (_sendThinkingMode === 'off') return null;
        var rail = assistantNode.querySelector(':scope > .ai-process-rail');
        if (!rail || !rail.querySelector('.ai-rail-beat')) return null;
        return ensureRailFold();
      }
      function foldSegmentElement(host, done) {
        if (!host || !host.isConnected || host.classList.contains('is-folded')) { if (done) done(); return; }
        var instant = false;
        try { instant = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) || document.documentElement.classList.contains('xtj-reduce-motion'); } catch (eMotion) {}
        if (instant) { if (done) done(); return; }
        host.style.maxHeight = host.offsetHeight + 'px';
        host.style.overflow = 'hidden';
        host.style.transition = 'max-height 260ms cubic-bezier(.16,1,.3,1), opacity 200ms ease, margin 260ms cubic-bezier(.16,1,.3,1)';
        requestAnimationFrame(function() {
          host.style.maxHeight = '0px';
          host.style.opacity = '0';
          host.style.marginTop = '0';
          host.style.marginBottom = '0';
        });
        setTimeout(function() { if (done) done(); }, 280);
      }
      function stashFoldedSegment(host) {
        if (!host) return;
        host.removeAttribute('style');
        host.classList.remove('ai-rail-thought');
        host.classList.add('is-folded');
        var body = processBody();
        if (body && host.parentNode !== body) body.appendChild(host);
        var container = assistantNode.querySelector('.ai-thinking');
        if (container && !body.querySelector('.ai-reasoning-segment:not(.is-folded)')) container.classList.add('is-reasoning-folded');
      }
      function foldReasoningIntoBeat(immediate) {
        closeReasoningSegment();
        var rail = assistantNode.querySelector(':scope > .ai-process-rail');
        var live = rail ? Array.from(rail.querySelectorAll('.ai-rail-thought')) : [];
        live.forEach(function(host) {
          if (immediate) stashFoldedSegment(host);
          else foldSegmentElement(host, function() { stashFoldedSegment(host); });
        });
        var body = assistantNode.querySelector('.ai-thinking-body');
        if (body) {
          Array.from(body.querySelectorAll('.ai-reasoning-segment:not(.is-folded)')).forEach(function(host) {
            if (immediate) { host.classList.add('is-folded'); host.removeAttribute('style'); }
            else foldSegmentElement(host, function() { host.removeAttribute('style'); host.classList.add('is-folded'); });
          });
          var container = body.closest('.ai-thinking');
          if (container) {
            if (immediate) container.classList.add('is-reasoning-folded');
            else setTimeout(function() { if (container.isConnected && !body.querySelector('.ai-reasoning-segment:not(.is-folded)')) container.classList.add('is-reasoning-folded'); }, 300);
          }
        }
      }
      function reasoningSegment() {
        if (!activeReasoningSegment) {
          activeToolTimeline = null;
          activeReasoningSegment = el('div', { class: 'ai-reasoning-segment' });
          var liveHost = liveThoughtHost();
          if (liveHost) {
            activeReasoningSegment.classList.add('ai-rail-thought');
            liveHost.appendChild(activeReasoningSegment);
          } else {
            processBody().appendChild(activeReasoningSegment);
            var thinkingShell = assistantNode.querySelector('.ai-thinking');
            if (thinkingShell) thinkingShell.classList.remove('is-reasoning-folded');
          }
        }
        return activeReasoningSegment;
      }
      function ensureToolTimeline(newRound, event) {
        var callId = event && (event.call_id || event.tool_call_id);
        if (!callId && newRound && event && Array.isArray(event.tools) && event.tools.length) {
          var firstId = event.tools[0].id || event.tools[0].call_id;
          var allKnown = firstId && event.tools.every(function(tool) { return Array.from(assistantNode.querySelectorAll('.ai-tool-step[data-tool-call-id]')).some(function(step) { return step.getAttribute('data-tool-call-id') === String(tool.id || tool.call_id || ''); }); });
          if (allKnown) callId = firstId;
        }
        if (callId) {
          var known = assistantNode.querySelectorAll('.ai-tool-step[data-tool-call-id]');
          for (var i = 0; i < known.length; i++) {
            if (known[i].getAttribute('data-tool-call-id') === String(callId)) return known[i].closest('.ai-tool-timeline');
          }
        }
        if (newRound && activeToolTimeline && activeToolTimeline.__formalRound) activeToolTimeline = null;
        if (!activeToolTimeline) {
          closeReasoningSegment();
          activeToolTimeline = el('div', { class: 'ai-tool-timeline ai-tool-status ai-process-timeline', role: 'status', 'aria-live': 'polite' });
          if (_sendThinkingMode !== 'off') {
            var foldHost = ensureRailFold();
            var pendingReason = aiReasoning.slice(railReasonCursor);
            var newAutoLine = latestReasoningLine(pendingReason);
            // 新一轮工具到来、上一拍已经挂了工具，而模型又写下了新的思考：
            // 另起一拍，让每一步都有自己的句子，而不是全部堆在第一句下面。
            var startNewBeat = !!(newRound && activeRailBeat && activeRailBeat.isConnected
              && activeRailBeat.querySelector('.ai-tool-step')
              && aiReasoning.length > railReasonCursor && newAutoLine);
            var missingBeat = !activeRailBeat || !activeRailBeat.isConnected
              || activeRailBeat.classList.contains('is-provisional') || startNewBeat;
            if (missingBeat) {
              var carried = activeRailBeat && activeRailBeat.classList.contains('is-provisional') ? String(activeRailBeat.__narration || '').trim() : '';
              if (activeRailBeat && activeRailBeat.classList.contains('is-provisional') && activeRailBeat.parentNode) activeRailBeat.remove();
              // 模型没有单独写过渡句时，用它这一步已经写下的思考最后一句补一行，
              // 让时间轴仍然是一句一句的（而不是只剩工具行）。有正式过渡句时
              // 后面的 commitNarrationToRail 会把这句替换掉，不会重复。
              var autoLine = carried ? '' : newAutoLine;
              activeRailBeat = createProcessRailBeat(carried || autoLine, pendingReason);
              activeRailBeat.__autoSentence = !carried && !!autoLine;
              if (carried || autoLine) railReasonCursor = aiReasoning.length;
              foldHost.appendChild(activeRailBeat);
              clearRailLiveLine();
            }
            activeRailBeat.querySelector('.ai-rail-tools').appendChild(activeToolTimeline);
            foldReasoningIntoBeat();
          } else assistantNode.insertBefore(activeToolTimeline, assistantBubble);
        }
        if (newRound) activeToolTimeline.__formalRound = true;
        return activeToolTimeline;
      }

      function ensureThinkingTimer() {
        var rn = ensureReasoningNode();
        if (!thinkingTimer) {
          thinkingTimer = createThinkingTimer(rn);
          thinkingStartedAt = Date.now();
          finalThinkingElapsedMs = 0;
          thinkingTimer.start();
        }
        return thinkingTimer;
      }

      function sealAssistantContent(text) {
        var value = String(text || '');
        if (!value.trim()) return;
        ensureAssistantBubbleReady();
        if (contentRenderer) {
          try { contentRenderer.finish(value); } catch (eSealFinish) {}
          contentRenderer = null;
        } else if (assistantBubble) {
          try { assistantBubble.innerHTML = renderMarkdown(value); } catch (eSealHtml) { assistantBubble.textContent = value; }
        }
        if (assistantBubble) {
          assistantBubble.classList.add('ai-content-segment');
          assistantBubble.classList.remove('ai-typing', 'ai-reply-pending');
          assistantBubble.style.display = 'block';
        }
        sealedContents.push(value);
        aiContent = '';
        var nextBubble = el('div', { class: 'ai-msg-bubble' });
        nextBubble.style.display = 'none';
        if (assistantBubble && assistantBubble.parentNode) assistantBubble.parentNode.insertBefore(nextBubble, assistantBubble.nextSibling);
        else assistantNode.appendChild(nextBubble);
        assistantBubble = nextBubble;
      }

      // Called for every streamed chunk: once the bubble is live, do not touch its classes again
      // (add/remove pairs restyled the whole bubble twice per chunk).
      function isAssistantBubbleLive() {
        return !!(contentRenderer && assistantBubble && assistantBubble.style.display === 'block' &&
          assistantBubble.classList.contains('ai-typing') && !assistantBubble.classList.contains('ai-reply-pending'));
      }
      function ensureAssistantBubbleReady() {
        if (isAssistantBubbleLive()) return assistantBubble;
        hideAssistantTyping();
        assistantBubble.classList.remove('ai-reply-pending');
        // 清掉发送后占位文案，避免和流式内容拼在一起
        if ((assistantBubble.textContent === '正在回复…' || assistantBubble.textContent === '正在查看照片…') && !contentRenderer) {
          try { assistantBubble.textContent = ''; } catch (eClr) {}
        }
        assistantBubble.style.display = 'block';
        assistantBubble.style.visibility = 'visible';
        if (!assistantBubble.classList.contains('ai-typing')) {
          assistantBubble.classList.add('ai-typing');
        }
        if (!contentRenderer) {
          contentRenderer = createSmoothTextRenderer(assistantBubble, {
            streamClass: 'ai-streaming-soft',
            flowPace: true,
            onStreamMetrics: createAiStreamMetricsReporter('answer'),
            onRender: function() { scrollToBottom(messagesEl, false); }
          });
          // P4 修复: 设置复制事件监听器
          // Renderer can be recreated on tool/narration rounds; bind copy handlers
          // only once per bubble or listeners stack up.
          if (!assistantBubble.__copyBound) {
            assistantBubble.__copyBound = true;
            setupBubbleCopy(assistantBubble, messagesEl);
          }
        }
        return assistantBubble;
      }
      
      // H-25: 普通对话 idle 看门狗 — 无数据视为超时，中止等待并清理，
      // 避免服务端/provider 挂起时界面永久停在"处理中"。
      // B 修复 + 第二轮（点-2）：收到首个数据块前用 120s（防连接假死；
      // 服务端思考态首包可达 1800s，上一轮的 45s 太紧）；一旦收到任何
      // 事件（含 reasoning/content），说明连接存活、AI 正在工作，放宽到
      // 300s，容忍慢模型在思考/工具编排阶段的长时间静默，避免误判"AI中断"。
      var _lastDataTime = Date.now();
      var timedOut = false;
      var _receivedAny = false;
      var _idleCheckTimer = setInterval(function() {
        if (timedOut || !S.active) return;
        // ★ A-H1 修复：心跳事件不刷新 _lastDataTime（见下方解析处，只有
        //   有意义的事件才刷新）。服务端每 2.5s 发一次心跳，旧逻辑每次
        //   chunk 到达都刷新，看门狗在上游卡住时永不触发。这里只判断
        //   连接真的没数据，绝对上限由 1800s 控制器负责。
        var idleThreshold = _receivedAny ? 300000 : 120000;
        if (Date.now() - _lastDataTime > idleThreshold) {
          timedOut = true;
          if (controller && controller.abort) { try { controller.abort(); } catch (e) {} }
          cancelAiStreamReader(reader);
        }
      }, 5000);

      while (true) {
        if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || controller.signal.aborted) {
          aborted = true;
          cancelAiStreamReader(reader);
          break;
        }
        
        var readResult;
        try { readResult = await reader.read(); } catch (e) { throw e; }
        if (readResult.done) {
          if (!S.active) { aborted = true; cancelAiStreamReader(reader); break; }
          // ★ 修复（M55）：EOF 时 flush 解码器残留与半行缓冲，避免最后事件（done/error）
          // 非换行结尾时被静默丢弃（同文件 DT/Tavily 读取器均有 EOF flush）。
          buffer += decoder.decode();
          // ★ 2026-09-26（审计 AI 前端 P2-1）：补上真正的"半行派发"。原实现只 flush 了
          //   解码器，若最后一行没有换行结尾，split('\n') 后它会留在 buffer 里被丢弃 →
          //   前端收不到最后一条 done/error（表现为"回复完整却提示未保存/连接中断"）。
          //   这里补一个换行符，让它进入下面的行处理循环；buffer 已被消费为空。
          if (buffer && buffer.charAt(buffer.length - 1) !== '\n') buffer += '\n';
          _eofReached = true;
        }
        if (!readResult.done && !S.active) {
          // ★ 修复 M10：break 前必须置 aborted，否则下方 `(S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || aborted`
          // 判定可能走"完成处理"分支保留半成品节点（回答闪现后消失）。
          aborted = true;
          reader.cancel().catch(function(){});
          break;
        }
        
        buffer += decoder.decode(readResult.value, { stream: true });
        var lines = buffer.split('\n');
        buffer = lines.pop() || '';
        // ★ 2026-09-13 修复（P-12）：第三处缓冲同样补上限（前两处已加）。
        //   单行 512KB 上限只拦"已闭合的行"，残留在 buffer 的尾部才是无界增长点。
        if (buffer.length > 4 * 1024 * 1024) {
          console.warn('[AI] SSE buffer overflow, aborting stream, length=' + buffer.length);
          // ★ A-H3 修复：记下截断，收尾保留已收到的内容并提示，不静默删整条。
          sseTruncated = true;
          aborted = true;
          reader.cancel().catch(function(){});
          break;
        }
        // ★ A-H1 修复：原始 chunk 到达不再刷新看门狗——chunk 里可能只有
        //   心跳/注释行，上游卡住时心跳仍会持续到达。
        
        for (var li = 0; li < lines.length; li++) {
          var line = lines[li].trim();
          if (!line || !line.startsWith('data: ')) continue;
          
          // ★ 修复：标准 [DONE] 结尾识别（此前被 JSON.parse 静默吞掉，收尾误判）
          if (line === 'data: [DONE]' || line === 'done') { doneReceived = true; break; }
          var eventStr = line.slice(6);
          // ★ 修复：单行事件大小上限（深页循环有 512KB 上限，主循环此前没有）
          // ★ A-H3：超大单行事件丢弃时记下截断，done 收尾时提示用户内容被截断。
          if (eventStr.length > 2 * 1024 * 1024) { console.warn('[AI] oversized SSE line dropped, length=' + eventStr.length); sseTruncated = true; continue; }
          var evtReceivedAt = typeof window !== 'undefined' && window.performance && performance.now ? performance.now() : Date.now();
          var evt;
          try { evt = JSON.parse(eventStr); } catch (e) { continue; }
          if (!evt) continue;
          // ★ A-H1 修复：只有有意义的事件（content/reasoning/meta 等）才刷新
          //   看门狗；心跳事件不算——否则服务端每 2.5s 的心跳会让看门狗永不触发。
          if (evt.type !== 'heartbeat') { _lastDataTime = Date.now(); _receivedAny = true; }
          
          // 检查是否被新请求取代
          if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity))) { aborted = true; break; }
          
          if (evt.type === 'meta') {
            streamConvId = evt.conversation_id;
            if (streamConvId) {
              // 服务端这时才分配对话编号：学习对话的标记跟着转到新编号上。
              if (sendSettings.study && S.conversationId !== streamConvId) { setStudyConv(streamConvId, true); S._studyNoConv = false; }
              S.conversationId = streamConvId;
              writeConvId(streamConvId);
            }
            if(evt.context_memory){streamContextMemory=evt.context_memory;userMsg.context_memory=evt.context_memory;}
            if(evt.context_budget){streamContextBudget=evt.context_budget;if(S._updateContextCapacity)S._updateContextCapacity(evt.context_budget);}
            continue;
          }
          if(evt.type==='context_status'){if(S._contextCapacity)S._contextCapacity.stage(evt);continue;}
          
          // 服务端心跳保活事件：仅用于保持连接，无 UI 副作用；
          // ★ A-H1 修复：心跳不再重置 idle 看门狗（上游卡住时心跳仍会到达）。
          if (evt.type === 'heartbeat') {
            continue;
          }
          
          if (evt.type === 'multi_agent') {
            var maStatus = assistantNode.querySelector('.ai-search-status');
            if (evt.action === 'searching') {
              var qs = evt.queries || [];
              var maLabel = qs.length
                ? ('并行搜索 · ' + qs.length)
                : '多 Agent 搜索中…';
              var maBar = buildSearchStatusBar({ statusText: maLabel, simple: true });
              if (maStatus && maStatus.parentNode) maStatus.parentNode.replaceChild(maBar, maStatus);
              else assistantNode.insertBefore(maBar, assistantBubble);
              // 把拆解词放进思考过程，不撑宽状态条
              try {
                if (qs.length) {
                  var maThink = ensureReasoningNode();
                  var maBody = maThink && maThink.querySelector('.ai-thinking-body');
                  if (maBody) {
                    var maEntry = el('div', { class: 'ai-thought-entry' });
                    maEntry.innerHTML = '<div class="ai-thought-role">🔍 多 Agent 拆解搜索词</div><div class="ai-thought-chunk"></div>';
                    maEntry.querySelector('.ai-thought-chunk').textContent = qs.map(function(q, qi) { return (qi + 1) + '. ' + q; }).join('\n');
                    maBody.appendChild(maEntry);
                    scheduleThoughtScrollBottom(maBody);
                  }
                  if (maThink && maThink.__userCollapsed === false) setThinkingExpanded(maThink, true, messagesEl);
                }
              } catch (eMa) {}
            }
          }

          // 思考后补充搜索：重置内容状态以接收新一轮 stream，保留已显示的思考过程
          if (evt.type === 'search_supplement') {
            var searchNote = el('div', { class: 'ai-search-supplement', text: '正在联网补充信息...' });
            if (assistantNode) assistantNode.insertBefore(searchNote, assistantBubble);
            // 清空旧内容，让第二轮 stream 重新生成
            closeReasoningSegment();
            if(contentRenderer){contentRenderer.cancel();contentRenderer=null;}
            hideAssistantTyping();
            if (assistantBubble) try { assistantBubble.innerHTML = ''; } catch (e) {}
            // ★ A-H4 修复：第一轮已封存的正文也要丢掉，只清当前气泡不够——
            //   finishAiMessage 存的是 sealedContents.join('') + content，
            //   不清 sealedContents，第一轮正文会进历史而屏幕上只有第二轮。
            //   已封存的气泡段一并移出 DOM（叙述句在时间轴里，仍保留显示）。
            sealedContents.length = 0;
            if (assistantNode) {
              try {
                var _sealedSegs = assistantNode.querySelectorAll('.ai-content-segment');
                for (var _ssi = 0; _ssi < _sealedSegs.length; _ssi++) _sealedSegs[_ssi].remove();
              } catch (eSealedSeg) {}
            }
            // ★ A-H4 修复：第二轮按新轮次走，与 tool_calls 分支一致。
            //   不复位时，第二轮首字不会正常交接思考面板（_thinkingSettledOnContent
            //   仍为真），正文也不会按新一轮提升（answerCommitted 仍为真）。
            answerCommitted = false;
            _thinkingSettledOnContent = false;
            // ★ 修复：收尾当前思考段的渲染器引用（closeReasoningSegment 已置空
            //   reasoningRenderer / activeReasoningSegment）。reasoningContainer
            //   本身不置空——本分支不摘除 .ai-thinking 节点，引用仍有效；真正防
            //   脱管的是 finishAiMessage 的 isConnected 复核。
            // 注意：aiReasoning 不清——本分支明确保留已显示的思考过程，
            // 思考面板仍显示第一轮思考，存档的 reasoning 累积值与显示一致。
            aiContent = '';
            doneReceived = false;
            continue;
          }

          if (evt.type === 'search_status') {
            // DeepSeek 内置 web_search 状态（黑盒：结果不外吐，仅提示状态）
            var stBar = assistantNode.querySelector('.ai-search-status');
            var isCompleted = evt.status === 'completed';
            // 修复(bug5)：completed 时不再把已有的状态条整条替换成 simple 空壳
            // （会丢掉 tool_result 阶段填入的来源数/结果数），而是就地收敛为终态保留信息。
            // 只有不存在状态条时才新建一个 simple 终态条。
            if (isCompleted) {
              _searchStatusSettled = true;
              if (stBar && stBar.parentNode) {
                try { settleOneStatusBar(stBar, { doneText: '已联网' }); } catch (_eSettleBar) {}
              } else {
                var stDone = buildSearchStatusBar({ statusText: '已联网', simple: true });
                stDone.classList.add('is-settled');
                assistantNode.insertBefore(stDone, assistantBubble);
              }
            } else {
              // 运行态：若无条则插 running 条；已有则复用，不乱序覆盖
              if (stBar && stBar.parentNode) {
                stBar.classList.add('is-running');
                stBar.classList.remove('is-settled');
              } else {
                var stRun = buildSearchStatusBar({ statusText: '联网中…', simple: true });
                stRun.classList.add('is-running');
                assistantNode.insertBefore(stRun, assistantBubble);
              }
            }
            continue;
          }

          if (evt.type === 'sources' && Array.isArray(evt.items) && evt.items.length) {
            // ★ 2026-11-14（DeepSeek 原生联网）：官方 web 工具返回的引用来源。
            //   同一轮可能分多次下发，这里按 URL 去重累积；最多展示 8 条，避免刷屏。
            var srcWrap = assistantNode.querySelector('.ai-sources');
            if (!srcWrap) {
              srcWrap = el('div', { class: 'ai-sources' });
              srcWrap.appendChild(el('div', { class: 'ai-sources-title', text: '来源' }));
              srcWrap._seen = Object.create(null);
              if (assistantBubble && assistantBubble.parentNode === assistantNode) assistantNode.insertBefore(srcWrap, assistantBubble.nextSibling);
              else assistantNode.appendChild(srcWrap);
            }
            evt.items.forEach(function(item) {
              var srcUrl = String((item && item.url) || '').trim();
              if (!/^https?:\/\//i.test(srcUrl) || srcWrap._seen[srcUrl]) return;
              if (srcWrap.querySelectorAll('.ai-source-item').length >= 8) return;
              srcWrap._seen[srcUrl] = 1;
              // 修复(bug5)：累积到结构化来源数组（与展示去重一致），收尾落进历史。
              if (!streamSourceItems.some(function(s) { return String((s && s.url) || '') === srcUrl; })) {
                streamSourceItems.push({ title: String((item && item.title) || srcUrl), url: srcUrl });
              }
              var host = '';
              try { host = new URL(srcUrl).hostname.replace(/^www\./, ''); } catch (_) {}
              var link = el('a', { class: 'ai-source-item', href: srcUrl, target: '_blank', rel: 'noopener noreferrer' });
              link.appendChild(el('span', { class: 'ai-source-title', text: String((item && item.title) || srcUrl) }));
              if (host) link.appendChild(el('span', { class: 'ai-source-host', text: host }));
              srcWrap.appendChild(link);
            });
            continue;
          }

          if (evt.type === 'search') {
            var searchCount = evt.count;
            var searchBar = assistantNode.querySelector('.ai-search-status');
            var searchFresh = buildSearchStatusBar({
              count: searchCount,
              provider: evt.provider,
              query: evt.query || '',
              results: evt.results || []
            });
            // ★ 修复：搜索结果已到达 → 直接标记完成态，动画立即停止，
            //   不再依赖 done 事件（此前 search 事件只更新文字，动画仍在跑）。
            searchFresh.classList.add('is-settled');
            if (searchBar && searchBar.parentNode) searchBar.parentNode.replaceChild(searchFresh, searchBar);
            else assistantNode.insertBefore(searchFresh, assistantBubble);
            continue;
          }
          
          if (evt.type === 'search_error') {
            var searchDiag2 = evt.diagnostics;
            var errLabel = evt.error || '联网失败';
            if (errLabel.length > 16) errLabel = errLabel.slice(0, 16) + '…';
            var searchBar2 = assistantNode.querySelector('.ai-search-status');
            var errOpts = { statusText: errLabel, simple: true };
            // 有诊断信息时放到 detail（避免长错误撑宽）
            if (searchDiag2) {
              var errDetail = '';
              if (searchDiag2.provider_errors && searchDiag2.provider_errors.length) {
                errDetail = searchDiag2.provider_errors.map(function(pe) {
                  return pe.provider + ': ' + String(pe.error || '').slice(0, 80);
                }).join('\n');
              } else if (searchDiag2.missing_env && searchDiag2.missing_env.length) {
                errDetail = '未配置: ' + searchDiag2.missing_env.join(', ');
              }
              if (errDetail) {
                errOpts.simple = false;
                errOpts.query = errDetail;
                errOpts.results = [];
              }
            }
            var errFresh = buildSearchStatusBar(errOpts);
            // ★ 修复：失败也是终态，停止动画，避免"失败后还在转"
            errFresh.classList.add('is-settled');
            if (searchBar2 && searchBar2.parentNode) searchBar2.parentNode.replaceChild(errFresh, searchBar2);
            else assistantNode.insertBefore(errFresh, assistantBubble);
            continue;
          }
          
          if (evt.type === 'tool_calls') {
            cancelAnswerPromote();
            answerCommitted = false;
            unfoldRunningProcess();
            var toolList = evt.tools || [];
            streamToolCount += toolList.length;
            // Narration becomes a rail sentence before the tools that follow it,
            // so the search rows hang under that sentence instead of a bubble.
            if (aiContent.trim()) {
              if (_sendThinkingMode !== 'off') commitNarrationToRail(aiContent);
              else sealAssistantContent(aiContent);
            }
            var timeline = ensureToolTimeline(true, evt);
            _thinkingSettledOnContent = false;
            if (_sendThinkingMode !== 'off') { reasoningStarted = true; ensureThinkingTimer().resume(); }
            // ★★★ 2026-09-17 重写（P0「工具调用动画全部展开、堆叠占位」）：
            //   用户诉求：像 ChatGPT / Codex 那样——并行调用 N 个工具时只显示
            //   N 行紧凑的"正在搜索中…"，全部完成后原地换成"已完成"，
            //   需要继续调用就再追加新一轮，不要每个工具都展开成一个四行大卡片。
            //   旧实现的问题：
            //   ① 每个工具都建一个含「图标+标题+详情+状态」四行的完整卡片，
            //      并行 5 个就是 20 行，几乎占满整屏；
            //   ② tool_pending 还会为同一个工具**再建一条**独立步骤，
            //      于是"准备工具 / 联网搜索 / 社媒检索"反复出现（截图实证）；
            //   ③ 没有"轮次"概念，多轮工具全部平铺堆积，越长越乱。
            //   新实现：
            //   ① 一个"轮次"容器 N 行紧凑条目，单行呈现：状态图标 + 名称 + 查询词；
            //   ② tool_pending 与 tool_calls 复用同一条目（按工具名归并），去重；
            //   ③ 同一轮内全部完成后，把整轮收敛为"N 项已完成"，并支持折叠；
            //   ④ 新一轮工具自动新建轮次容器，历史轮次保持折叠态，不再抢屏幕。
            // tool_pending may arrive before tool_calls. Promote those placeholders
            // in their existing round instead of creating a new empty round around them.
            // ★★★ 2026-09-28 修复（重复轮次根因）：
            //   原实现靠**文案匹配**识别占位轮次（标题 textContent === '准备工具'）。
            //   但占位标题已改为 toolLabel(pendName)（"查询天气"等说人话的名字），
            //   文案匹配必然失效 → 找不到可复用的轮次 → 新建 → 同一件事出现两轮。
            //   改为读取 [data-tool-pending] 语义标记，与显示文案彻底解耦。
            var roundBox = null;
            var pendingRounds = timeline.querySelectorAll('.ai-tool-round.is-running');
            for (var pr = pendingRounds.length - 1; pr >= 0; pr--) {
              if (pendingRounds[pr].querySelector('[data-tool-pending]')) { roundBox = pendingRounds[pr]; break; }
            }
            var roundList;
            if (roundBox) {
              roundList = roundBox.querySelector('.ai-tool-round-list');
              var roundLabel = roundBox.querySelector('.ai-tool-round-label');
              if (roundLabel) roundLabel.textContent = toolList.length > 1 ? ('正在调用 ' + toolList.length + ' 个工具') : '正在调用工具';
            } else {
              var _roundKey = 'r' + (toolRoundSeq++);
              // ★ 2026-09-22：轮次容器统一由 createToolRound 构造（含可折叠条目区）
              var _roundBuilt = createToolRound(
                toolList.length > 1 ? ('正在调用 ' + toolList.length + ' 个工具') : '正在调用工具',
                _roundKey
              );
              roundBox = _roundBuilt.box;
              roundList = _roundBuilt.list;
              // ★ 2026-09-28（方案 A）：轮次挂进统一活动区 body，而不是直接挂 timeline
              var _actBody = toolActivityBody(timeline);
              (_actBody || timeline).appendChild(roundBox);
            }

            toolList.forEach(function(t) {
              // ★ 2026-09-28（方案 D）：改走统一映射表，工具名用动作描述而非产品名
              var label = toolLabel(t.name);
              var detail = '';
              if (t.args && t.args.query) detail = String(t.args.query);
              else if (t.args && t.args.url) detail = String(t.args.url).slice(0, 80);
              else if (t.args && t.args.location) detail = String(t.args.location);
              else if (t.args && t.args.symbol) detail = String(t.args.symbol);
              else if (t.args && t.args.from && t.args.to) detail = String(t.args.from) + '→' + String(t.args.to);
              // ★ 生成时即净化 stepId：剔除引号/反斜杠/方括号等选择器特殊字符与控制字符，
              // 保证 setAttribute 与 querySelector 取值恒等，杜绝属性选择器注入/失配
              var stepId = ('tool-step-' + String(t.name || 'tool') + '-' + String(detail).slice(0, 24))
                .replace(/["\\\]\[\r\n\t]/g, '').replace(/\s+/g, '_');
              // Identical calls belong to distinct execution rounds; never resurrect a
              // settled historical entry, or a later result may be assigned to the wrong call.
              var existing = null;
              var invocationId = String(t.id || t.call_id || '');
              if (invocationId) {
                var byId = timeline.querySelectorAll('[data-tool-call-id]');
                for (var bi = 0; bi < byId.length; bi++) if (byId[bi].getAttribute('data-tool-call-id') === invocationId) existing = byId[bi];
              }
              if (!invocationId && detail) {
                var candidates = timeline.querySelectorAll('[data-tool-step="' + stepId + '"]');
                for (var ci = candidates.length - 1; ci >= 0; ci--) {
                  // ★ 2026-09-28：必须同时满足"还在跑"且"尚未被任何 result 认领"。
                  //   只判 is-running 会踩到"上一轮同名调用超时未返回、仍处于 running"
                  //   的那条，把它当成这一轮的重用目标 —— 结果是两次调用共用一条 DOM，
                  //   谁的结果先到就把这条标完成，另一个永远转圈（用户报障的机制之一）。
                  if (candidates[ci].classList.contains('is-running')
                      && candidates[ci].getAttribute('data-tool-claimed') !== '1'
                      && !candidates[ci].classList.contains('ai-tool-organizing')) {
                    existing = candidates[ci];
                    break;
                  }
                }
              }
              // Reuse a pending placeholder in the current live round, enriching it
              // with the canonical call identity and query before results arrive.
              // ★★★ 2026-09-28 修复：同样改为读 [data-tool-pending] 语义标记，
              //   不再依赖标题文案 '准备工具'（占位标题已改为 toolLabel 结果）。
              if (!existing) {
                var pendingSteps = timeline.querySelectorAll('.ai-tool-round.is-running .ai-tool-step[data-tool-pending]');
                for (var pi = pendingSteps.length - 1; pi >= 0; pi--) {
                  var pendingStep = pendingSteps[pi];
                  var pendingName = pendingStep.getAttribute('data-tool-name') || '';
                  if (pendingName === String(t.name || '')
                      && (!invocationId || !pendingStep.getAttribute('data-tool-call-id') || pendingStep.getAttribute('data-tool-call-id') === invocationId)
                      && pendingStep.getAttribute('data-tool-claimed') !== '1') {
                    existing = pendingStep;
                    break;
                  }
                }
              }
              if (existing) {
                if (invocationId && !existing.classList.contains('is-running')) return;
                // 重激活 = 开启**新的执行轮次**，必须清掉上一轮的认领标记，
                // 否则这一轮的 tool_result 会因为 claimed=1 而认领不到它 → 永远转圈。
                existing.removeAttribute('data-tool-claimed');
                // 占位转正：清掉 pending 标记（它已是正式条目，不再代表"尚未下发调用"）
                existing.removeAttribute('data-tool-pending');
                existing.classList.add('is-running');
                existing.classList.remove('is-done', 'is-error');
                existing.setAttribute('data-tool-name', String(t.name || ''));
                if (invocationId) existing.setAttribute('data-tool-call-id', invocationId);
                existing.setAttribute('data-tool-step', stepId);
                var stepTitle = existing.querySelector('.ai-tool-step-title');
                if (stepTitle) stepTitle.textContent = label;
                var stepBody = existing.querySelector('.ai-tool-step-body');
                var stepDetail = existing.querySelector('.ai-tool-step-detail');
                if (detail && stepBody) {
                  if (!stepDetail) {
                    stepDetail = el('div', { class: 'ai-tool-step-detail', text: detail });
                    var statusNode = existing.querySelector('.ai-tool-step-status');
                    stepBody.insertBefore(stepDetail, statusNode || null);
                  } else stepDetail.textContent = detail;
                }
                var st = existing.querySelector('.ai-tool-step-status');
                if (st) st.textContent = toolRunningLabel(t.name);
                try { refreshOwningToolRound(existing); } catch (eExistingRound) {}
                return;
              }
              // 紧凑单行条目：状态图标 + 名称 +（查询词/参数）
              var step = el('div', { class: 'ai-tool-step is-running' });
              step.setAttribute('data-tool-step', stepId);
              if (invocationId) step.setAttribute('data-tool-call-id', invocationId);
              step.setAttribute('data-tool-name', String(t.name || ''));
              // ★ 2026-09-28（方案 D）：显示名说人话，内部名保留进 title 供悬停查看
              if (t.name && label !== String(t.name)) step.setAttribute('title', String(t.name));
              step.appendChild(el('span', { class: 'ai-tool-step-icon', 'aria-hidden': 'true' }));
              var body = el('div', { class: 'ai-tool-step-body' });
              body.appendChild(el('div', { class: 'ai-tool-step-title', text: label }));
              if (detail) body.appendChild(el('div', { class: 'ai-tool-step-detail', text: detail }));
              body.appendChild(el('div', { class: 'ai-tool-step-status', text: toolRunningLabel(t.name) }));
              step.appendChild(body);
              roundList.appendChild(step);
            });
            // 轮次计数：运行中显示"x/y 完成"，全完成时收敛整轮
            updateToolRoundState(roundBox);
            followToolProgress(messagesEl, _aiUserPinnedUp);
            continue;
          }

          if (evt.type === 'enhanced_stage') {
            var stageLabel = evt.message || ({ understand: '正在梳理问题与回答结构…', verify: '正在查证必要信息…', answer: '正在组织回答…' }[evt.stage] || '正在增强思考…');
            var enhancedBar = assistantNode.querySelector('.ai-enhanced-status');
            if (!enhancedBar) {
              enhancedBar = el('div', { class: 'ai-enhanced-status', role: 'status', 'aria-live': 'polite' });
              assistantNode.insertBefore(enhancedBar, assistantBubble);
            }
            enhancedBar.textContent = stageLabel;
            enhancedBar.setAttribute('data-stage', evt.stage || 'working');
            continue;
          }
          
          if (evt.type === 'card') {
            try {
              if (evt.card) {
                if (evt.call_id) evt.card.tool_call_id = evt.call_id;
                if (evt.card.type === 'task_plan') {
                  var _tpId = String((evt.card.data && evt.card.data.plan_id) || 'default');
                  var _tpPrevIdx = streamSiteCards.findIndex(function(c) { return c && c.type === 'task_plan' && String((c.data && c.data.plan_id) || 'default') === _tpId; });
                  if (_tpPrevIdx >= 0) streamSiteCards[_tpPrevIdx] = evt.card;
                  else streamSiteCards.push(evt.card);
                } else if ((evt.card.type !== 'web_search' || !assistantNode.querySelector('.ai-tool-step')) && !streamSiteCards.some(function(card) { return card.id && card.id === evt.card.id; })) streamSiteCards.push(evt.card);
              }
              // Prefer placing cards inside the assistant turn (before bubble),
              // fall back to transcript end for early attachment OCR cards.
              if (assistantNode && assistantBubble) {
                renderAiToolCard(assistantNode, evt.card, assistantBubble);
              } else {
                renderAiToolCard(messagesEl, evt.card);
              }
            } catch (cardErr) { notify('AI 卡片加载失败，已保留文字回复'); }
            followToolProgress(messagesEl, _aiUserPinnedUp);
            continue;
          }

          // ★ 2026-09-15 流畅性优化：服务端在工具执行期间每 3s 推一次 tool_progress。
          //   此前工具执行（read_web_page / run_code / 多路搜索）期间 SSE 无事件，
          //   前端"搜索中"字样长时间静止，用户以为卡死并手动重发。
          //   现在原地把运行中步骤的状态改成"搜索中 · 已 12s"，给出真实进展感，
          //   同时该事件本身就是保活信号，可重置前端 idle 看门狗。
          if (evt.type === 'tool_progress') {
            toolProgressTick = (toolProgressTick || 0) + 1;
            var _pElapsed = toolProgressTick * 3;
            var _pSteps = assistantNode.querySelectorAll('.ai-tool-step.is-running');
            for (var _pi = 0; _pi < _pSteps.length; _pi++) {
              var _pStatusEl = _pSteps[_pi].querySelector('.ai-tool-step-status');
              if (_pStatusEl) {
                // ★ 2026-09-17：文案与两态模型统一（搜索中 → 已完成），
                //   进行中只追加计时，不改状态词，避免出现第三、第四种表述。
                var runningLabel = toolRunningLabel(_pSteps[_pi].getAttribute('data-tool-name'));
                _pStatusEl.textContent = runningLabel + (_pElapsed >= 3 ? (' · 已 ' + _pElapsed + 's') : '');
              }
            }
            // 同步刷新每个轮次摘要上的 x/y 计数
            try {
              var _pRounds = assistantNode.querySelectorAll('.ai-tool-round.is-running');
              for (var _pri = 0; _pri < _pRounds.length; _pri++) updateToolRoundState(_pRounds[_pri]);
            } catch (eProgRound) {}
            followToolProgress(messagesEl, _aiUserPinnedUp);
            continue;
          }

          if (evt.type === 'tool_pending') {
            // ★★★ 2026-09-17 重写（消除重复条目）：
            //   旧实现为每个 tool_pending **无条件新建**一条"准备工具"步骤，
            //   而紧随其后的 tool_calls 又会为同一工具新建"联网搜索/社媒检索"，
            //   于是同一件事在时间线里出现两遍（截图实证：
            //   "准备工具 search_social" 与 "社媒检索" 反复各出现一次）。
            //   新实现：pending 只作为「该工具即将执行」的轻量占位——
            //   若同名工具条目已存在则直接复用并保持运行态；否则只登记一个
            //   紧凑占位，等 tool_calls 到达时把详情补齐、状态统一为"搜索中"。
            var pendingBar = ensureToolTimeline(false, evt);
            var pendingCallId = String(evt.call_id || evt.tool_call_id || '');
            var pendName = String(evt.tool_name || '');
            // ★★★ 2026-09-28 修复（必现：同一批两个同名工具＝赤字）：
            //   原式 `pendingBar.querySelector('[data-tool-name="X"]')` 取的是
            //   **全时间线文档序第一条**同名条目，既不限定是否仍在运行、
            //   也不排除已被结果认领/已终态的条目。
            //   后端的发送时序是 `tool_calls`(整批) → 逐个 `tool_pending`
            //   → `tool_result`（server.js:22620-22630），所以第 2 个 pending
            //   再次查询时命中的**仍是第 1 条**——而它此时可能已经被自己的
            //   tool_result 标记了 is-done。原代码随后无条件
            //   `add('is-running') / remove('is-done','is-error')`，把一条
            //   **已经完成并打勾**的条目复活成"搜索中"，且没有清掉
            //   `data-tool-claimed` —— 于是后续 tool_result 的匹配循环里
            //   它既不算 unclaimedNamedStep（claimed=1）也不算兜底候选，
            //   再也没人收敛它，只能等流结束被兜底抹成 is-error，
            //   表现为「工具明明成功了，最后却显示未收到结果 / 失败」。
            //   用户问"北京和上海的天气"必现（同一批两个 get_weather）。
            //
            //   复用候选收紧为：**仍在运行 且 未被结果认领** 的最后一个同名条目。
            //   已终态（is-done/is-error）与已认领（data-tool-claimed）一律不碰。
            var pendExisting = null;
            if (pendName) {
              try {
                var _pendCands = pendingBar.querySelectorAll('[data-tool-name="' + pendName.replace(/["\\\]\[]/g, '') + '"]');
                // 从后往前取：后追加的条目属于更新的轮次
                for (var _pendI = _pendCands.length - 1; _pendI >= 0; _pendI--) {
                  var _pendC = _pendCands[_pendI];
                  // "整理中"占位（历史数据）不参与复用
                  if (pendingCallId && _pendC.getAttribute('data-tool-call-id') !== pendingCallId) continue;
                  if (pendingCallId && !_pendC.classList.contains('is-running')) { pendExisting = _pendC; break; }
                  if (_pendC.classList.contains('ai-tool-organizing')) continue;
                  if (!_pendC.classList.contains('is-running')) continue;   // ★ 已终态不复活
                  if (_pendC.getAttribute('data-tool-claimed') === '1') continue; // ★ 已认领不复活
                  pendExisting = _pendC;
                  break;
                }
              } catch (ePendQ) {}
            }
            if (pendExisting) {
              if (!pendExisting.classList.contains('is-running')) continue;
              pendExisting.classList.add('is-running');
              pendExisting.classList.remove('is-done', 'is-error');
              var pendSt = pendExisting.querySelector('.ai-tool-step-status');
              if (pendSt) pendSt.textContent = toolRunningLabel(pendName);
              try { refreshOwningToolRound(pendExisting); } catch (ePendRound) {}
              followToolProgress(messagesEl, _aiUserPinnedUp);
              continue;
            }
            if (!pendingBar) {
              pendingBar = el('div', { class: 'ai-tool-timeline ai-tool-status', role: 'status' });
              assistantNode.insertBefore(pendingBar, assistantBubble);
            }
            // ★★★ 2026-09-28 修复（重复轮次）：
            //   原选择器 `.ai-tool-round.is-running:last-of-type` 是**错误语义** ——
            //   `:last-of-type` 要求该元素在**所有同级 .ai-tool-round 中排在最后**
            //   （只按标签名/类型算，不看 class），再叠加 `.is-running` 过滤。
            //   实测：tool_calls 先建了运行中的轮次 r1 之后，pending 到来时
            //   r1 不是":last-of-type"→ 查不到 → 新建 r2 → 同一件事出现两个轮次，
            //   截图里表现为"准备工具 get_weather"与"查询天气"上下各一条。
            //   正确做法：直接取**最后一个仍在运行的轮次**（不附加 of-type 约束）。
            var _pendRounds = pendingBar.querySelectorAll('.ai-tool-round.is-running');
            var pendRound = _pendRounds.length ? _pendRounds[_pendRounds.length - 1] : null;
            if (!pendRound) {
              // ★ 2026-09-22：统一走 createToolRound，保证折叠结构与 CSS 一致
              var _pendBuilt = createToolRound('正在调用工具', 'r' + (toolRoundSeq++));
              pendRound = _pendBuilt.box;
              // ★ 2026-09-28（方案 A）：挂进活动区 body
              var _pendActBody = toolActivityBody(pendingBar);
              (_pendActBody || pendingBar).appendChild(pendRound);
            }
            var pendList = pendRound.querySelector('.ai-tool-round-list');
            var pendStep = el('div', { class: 'ai-tool-step is-running' });
            if (pendName) pendStep.setAttribute('data-tool-name', pendName);
            if (pendingCallId) pendStep.setAttribute('data-tool-call-id', pendingCallId);
            // ★★★ 2026-09-28：给 pending 占位打**语义标记**，供 tool_calls 分支
            //   识别"这是我提前建的占位轮次，应该复用它而不是再新建一轮"。
            //   原实现靠文案匹配（标题 === '准备工具'），但占位标题已改为
            //   toolLabel(pendName)（说人话），文案匹配因此失效 → 重复轮次。
            //   改为标记驱动，从此与显示文案解耦。
            pendStep.setAttribute('data-tool-pending', '1');
            pendStep.appendChild(el('span', { class: 'ai-tool-step-icon', 'aria-hidden': 'true' }));
            var pendBody = el('div', { class: 'ai-tool-step-body' });
            // ★★★ 2026-09-28 修复（占位说人话）：
            //   原实现标题写死"准备工具"、详情写**原始技术名**（get_weather），
            //   用户看到的是内部标识符。tool_calls 到达后会复用/新建正式条目，
            //   占位只是极短的过渡态，但既然要显示，就该走统一映射表。
            //   保留原始名到 data-tool-name（对账/去重用），显示层用 toolLabel。
            pendBody.appendChild(el('div', { class: 'ai-tool-step-title', text: pendName ? toolLabel(pendName) : '准备工具' }));
            pendBody.appendChild(el('div', { class: 'ai-tool-step-status', text: '准备中' }));
            pendStep.appendChild(pendBody);
            pendList.appendChild(pendStep);
            updateToolRoundState(pendRound);
            followToolProgress(messagesEl, _aiUserPinnedUp);
            continue;
          }

          if (evt.type === 'tool_error'&&evt.retry_token)evt=Object.assign({},evt,{type:'tool_result',success:false});
          if (evt.type === 'tool_error') {
            // A tool error is a terminal result for this call, not a terminal
            // event for the whole assistant turn: keep independent parallel calls
            // running and let the final answer consume the failure feedback.
            var errTimeline = ensureToolTimeline(false, evt);
            var errCallId = String(evt.call_id || evt.tool_call_id || '');
            if (errTimeline) {
              // ★ 2026-09-17：优先把**同名**的进行中条目就地转为失败态（不新增重复条目）；
              //   找不到同名条目时才补建一条，保证信息不丢。
              var errName = String(evt.tool_name || '');
              var errMatch = null;
              if (errName) {
                var errSteps = errTimeline.querySelectorAll('.ai-tool-step');
                for (var eIdx = errSteps.length - 1; eIdx >= 0; eIdx--) {
                  if (errCallId && errSteps[eIdx].getAttribute('data-tool-call-id') !== errCallId) continue;
                  if ((errSteps[eIdx].getAttribute('data-tool-name') || '') !== errName) continue;
                  if (!errMatch || errSteps[eIdx].classList.contains('is-running')) errMatch = errSteps[eIdx];
                  if (errSteps[eIdx].classList.contains('is-running')) break;
                }
              }
              if (errMatch) {
                errMatch.classList.remove('is-running', 'is-done');
                errMatch.classList.add('is-error');
                var errMatchIcon = errMatch.querySelector('.ai-tool-step-icon');
                if (errMatchIcon) errMatchIcon.textContent = '⚠️';
                var errMatchSt = errMatch.querySelector('.ai-tool-step-status');
                if (errMatchSt) errMatchSt.textContent = '失败';
                var errMatchDetail = errMatch.querySelector('.ai-tool-step-detail');
                if (evt.error && !errMatchDetail) {
                  var errMatchBody = errMatch.querySelector('.ai-tool-step-body');
                  if (errMatchBody) errMatchBody.appendChild(el('div', { class: 'ai-tool-step-detail', text: String(evt.error).slice(0, 120) }));
                }
                try { refreshOwningToolRound(errMatch); } catch (eErrRound) {}
              } else {
                var errStep = el('div', { class: 'ai-tool-step is-error' });
                errStep.setAttribute('data-tool-name', errName);
                if (errCallId) errStep.setAttribute('data-tool-call-id', errCallId);
                errStep.appendChild(el('span', { class: 'ai-tool-step-icon', 'aria-hidden': 'true' }));
                var errBody = el('div', { class: 'ai-tool-step-body' });
                errBody.appendChild(el('div', { class: 'ai-tool-step-title', text: toolLabel(evt.tool_name) || '工具' }));
                errBody.appendChild(el('div', { class: 'ai-tool-step-status', text: '失败' }));
                if (evt.error) errBody.appendChild(el('div', { class: 'ai-tool-step-detail', text: String(evt.error).slice(0, 120) }));
                errStep.appendChild(errBody);
                // ★★★ 2026-09-28 修复（与 tool_pending 同款，上一轮修复时漏改此处）：
                //   `.ai-tool-round.is-running:last-of-type` 语义错误 ——
                //   :last-of-type 要求该元素在**所有同级 .ai-tool-round 中排在最后**
                //   （只按标签名算，不看 class），再叠加 .is-running 过滤。
                //   只要 running 轮次后面还排着别的轮次，这里就查不到它，
                //   于是为本该归属已有轮次的失败条目**新建一个轮次**（孤儿轮次），
                //   反过来又让该轮永远凑不齐、停在 running 不收敛。
                //   正确写法：直接取**最后一个仍在运行的轮次**。
                var _errRounds = errTimeline.querySelectorAll('.ai-tool-round.is-running');
                var errRound2 = _errRounds.length ? _errRounds[_errRounds.length - 1] : null;
                if (!errRound2) {
                  // ★ 2026-09-22：统一走 createToolRound，保证折叠结构与 CSS 一致
                  var _errBuilt = createToolRound('正在调用工具', 'r' + (toolRoundSeq++));
                  errRound2 = _errBuilt.box;
                  // ★ 2026-09-28（方案 A）：挂进活动区 body
                  var _errActBody = toolActivityBody(errTimeline);
                  (_errActBody || errTimeline).appendChild(errRound2);
                }
                errRound2.querySelector('.ai-tool-round-list').appendChild(errStep);
                updateToolRoundState(errRound2);
              }
            }
            // Do not settle sibling tools or the shared search indicator here; a
            // tool_error can precede successful results from other calls in the round.
            followToolProgress(messagesEl, _aiUserPinnedUp);
            continue;
          }

          if (evt.type === 'tool_result') {
            var toolBar2 = ensureToolTimeline(false, evt);
            if (!toolBar2) {
              toolBar2 = el('div', { class: 'ai-tool-timeline ai-tool-status' });
              assistantNode.insertBefore(toolBar2, assistantBubble);
            }
            // ★ 2026-09-28（方案 D）：改走统一映射表（原先这里有一份重复的 nameMap）
            var label = toolLabel(evt.tool_name);
            var toolSucceeded = evt.success === true && !evt.error;
            // ★★★ 2026-09-28 修复（用户报障：「工具搜完了，下面又出现一个已完成，
            //   但上面原先那个工具还在转圈圈」）：
            //
            //   旧匹配逻辑（按优先级）：
            //     exactRunningStep(名字+query 都精确) → firstRunningStep(第一个还在转的同名)
            //     → exactNamedStep → lastNamedStep
            //
            //   两个真实缺陷：
            //   ① 后端绝大多数 tool_result **不带 query**（见 server.js 的
            //      `writeSse(res, { type:'tool_result', tool_name, success, count })`），
            //      于是 `resultQuery` 恒为空、`exactDetail` 恒为 false，
            //      exactRunningStep 永远命中不了 → 每次都落到 firstRunningStep。
            //   ② firstRunningStep 取的是**全 timeline 范围内**第一个还在转的同名条目，
            //      **完全无视轮次归属**。多轮调用同一工具时（第 1 轮"搜索网页" +
            //      第 2 轮"搜索网页"），第 2 轮的结果会去认领第 1 轮那条（或反之），
            //      被认领的那条显示"已完成"，而**真正在跑的那条继续转圈** ——
            //      这正是用户截图里看到的现象。
            //
            //   新匹配策略（严格按"轮次内 FIFO 认领"）：
            //     a) 优先精确匹配（名字 + query 都对得上）—— 后端若带 query 则最可靠；
            //     b) 否则在**所有未认领的同名 running 条目**里，取**最早出现**的一条
            //        （tool_calls 是按调用顺序追加的，最早出现 = 最早发起的调用）；
            //     c) 认领后打上 data-tool-claimed，保证同一个 result 不会重复认领，
            //        也保证同一轮里两个同名工具各认领各的（FIFO）；
            //     d) 全部已认领（result 多于 step，异常情况）再退回 lastNamedStep。
            var matchStep = null;
            var exactRunningStep = null;
            var unclaimedNamedStep = null;
            var claimedNamedStep = null;
            var resultQuery = String(evt.query || '').trim();
            var resultCallId = String(evt.call_id || evt.tool_call_id || '');
            var steps = toolBar2.querySelectorAll('.ai-tool-step');
            // tool_result events carry a name (and often the original query), not
            // an id. Matching only by name from the end marks the wrong entry when
            // parallel rounds call the same tool with different queries.
            for (var si = 0; si < steps.length; si++) {
              var candidate = steps[si];
              if (resultCallId) {
                if (candidate.getAttribute('data-tool-call-id') === resultCallId) { matchStep = candidate; break; }
                continue;
              }
              if ((candidate.getAttribute('data-tool-name') || '') !== String(evt.tool_name || '')) continue;
              // "整理中"占位也带 data-tool-name（历史数据），不参与认领
              if (candidate.classList.contains('ai-tool-organizing')) continue;
              var isClaimed = candidate.getAttribute('data-tool-claimed') === '1';
              var detailEl = candidate.querySelector('.ai-tool-step-detail');
              var detailText = String(detailEl && detailEl.textContent || '').trim();
              var exactDetail = !!resultQuery && detailText === resultQuery;
              if (candidate.classList.contains('is-running')) {
                if (exactDetail && !isClaimed) exactRunningStep = candidate;
                if (!isClaimed && !unclaimedNamedStep) unclaimedNamedStep = candidate;
              } else if (!claimedNamedStep) {
                // 已完成/已失败的同名条目：仅在异常（result 多于 step）时兜底复用
                claimedNamedStep = candidate;
              }
            }
            matchStep = matchStep || exactRunningStep || unclaimedNamedStep || claimedNamedStep;
            // 认领标记：防止同一 result 重复命中，也保证同名并行工具 FIFO 配对
            if (matchStep) matchStep.setAttribute('data-tool-claimed', '1');
            // ★ 2026-09-29：为完成态「已搜索 N 个网页」累加真实结果条数。
            //   后端 tool_result 带 count 字段（见 server.js writeSse 的
            //   { type:'tool_result', tool_name, success, count }）。
            //   同一工具会被重复推送（先 count、后带 items），故按**条目**去重：
            //   每个 step 只贡献一次，多条目相加 = 本次检索拿到的网页总数。
            if (matchStep && TOOL_WEBSEARCH_KINDS[String(evt.tool_name || '')]) {
              try {
                var _c = Number(evt.count || 0);
                if (_c > 0 && !matchStep.__counted) {
                  matchStep.__counted = 1;
                  var _act = toolBar2.querySelector('.ai-tool-activity');
                  if (_act) _act.__searchCount = (Number(_act.__searchCount) || 0) + _c;
                }
              } catch (eCnt) {}
            }
            // ★ 2026-09-28 兜底（对应"原先的工具还在转圈"这一现象）：
            //   若本次只匹配到了"已完成"的同名条目（claimedNamedStep 兜底路径），
            //   说明当前活动区里很可能**还有一条同名条目在跑而它的 result 丢失/错配**。
            //   此时把该活动区内所有仍 running 的同名条目一并收敛，避免永久转圈。
            //   （只在兜底路径触发，不干扰正常的多轮并行：并行场景下 unclaimedNamedStep
            //     一定命中，不会走到这里。）
            if (matchStep && !resultCallId && !exactRunningStep && !unclaimedNamedStep) {
              try {
                var _stragglers = toolBar2.querySelectorAll('.ai-tool-step.is-running');
                for (var _sg = 0; _sg < _stragglers.length; _sg++) {
                  var _sgEl = _stragglers[_sg];
                  if (_sgEl.classList.contains('ai-tool-organizing')) continue;
                  if ((_sgEl.getAttribute('data-tool-name') || '') !== String(evt.tool_name || '')) continue;
                  _sgEl.setAttribute('data-tool-claimed', '1');
                  _sgEl.classList.remove('is-running');
                  _sgEl.classList.add(toolSucceeded ? 'is-done' : 'is-error');
                  var _sgSt = _sgEl.querySelector('.ai-tool-step-status');
                  if (_sgSt) _sgSt.textContent = toolSucceeded ? '已完成' : '失败';
                  try { refreshOwningToolRound(_sgEl); } catch (eSgRound) {}
                  // ★ 只收敛「本条/本次认领」的一条：保持与其他分支一致的 FIFO 单条推进，
                  //   不可用循环批量关闭所有同名 .is-running，否则会误关其他正在执行的同名工具。
                  break;
                }
              } catch (eStraggler) {}
            }
            if (!matchStep) {
              matchStep = el('div', { class: 'ai-tool-step' });
              matchStep.setAttribute('data-tool-name', String(evt.tool_name || ''));
              matchStep.setAttribute('data-tool-claimed', '1');
              if (resultCallId) matchStep.setAttribute('data-tool-call-id', resultCallId);
              matchStep.appendChild(el('span', { class: 'ai-tool-step-icon', 'aria-hidden': 'true' }));
              var mbody = el('div', { class: 'ai-tool-step-body' });
              mbody.appendChild(el('div', { class: 'ai-tool-step-title', text: label }));
              mbody.appendChild(el('div', { class: 'ai-tool-step-status', text: toolSucceeded ? toolResultFeedback(evt) : '失败' }));
              matchStep.appendChild(mbody);
              matchStep.classList.add(toolSucceeded ? 'is-done' : 'is-error');
              // ★ 新增条目必须落在**活动区内**，否则又会在活动区外面凭空冒出一行
              var _orphanHost = toolActivityBody(toolBar2) || toolBar2;
              _orphanHost.appendChild(matchStep);
            } else {
              matchStep.classList.remove('is-running', 'is-done', 'is-error');
              matchStep.classList.add(toolSucceeded ? 'is-done' : 'is-error');
              var stEl = matchStep.querySelector('.ai-tool-step-status');
              // ★ 2026-09-17：状态文案统一为"已完成"，与用户要求的
              //   「搜索中 → 已完成」两态切换保持一致。
              if (stEl) stEl.textContent = toolSucceeded ? toolResultFeedback(evt) : '失败';
            }
            if (matchStep && toolSucceeded) matchStep.setAttribute('data-tool-summary', toolResultFeedback(evt));
            if (matchStep) matchStep._aiToolFeedback=Object.assign({},evt);
            // ★★★ 2026-09-28 修复（同上一处报障的另一半：结果卡片挂错父节点）：
            //   旧代码是 `toolBar2.appendChild(resultCard)`，而 toolBar2 是**外层
            //   .ai-tool-timeline** —— 于是结果卡片被追加到 `.ai-tool-activity`
            //   **外面**。用户在活动区里看到条目还在转圈，活动区下方却凭空多出
            //   一行「搜索网页 · 8 条结果」，观感就是"又显示了一个已完成工具"。
            //   而且每个 tool_result 都新建一张卡片、从不去重，多轮多工具时
            //   卡片在 timeline 末尾堆成一摞，与上面的条目完全对不上号。
            //
            //   修法：结果卡片必须
            //     ① 落在**活动区内**（与条目同一层级、共享折叠与样式）；
            //     ② **紧跟在它对应的条目之后**，让"哪条结果属于哪个工具"一眼可见；
            //     ③ 同一工具重复返回时**复用已有卡片**，不重复新建。
            //   实现：若紧邻的下一个兄弟已是结果卡片 → 只更新它的内容（复用）；
            //   否则新建并插到 matchStep 之后。matchStep 在轮次内时，卡片同样落进
            //   那个 .ai-tool-round-list，缩进与导轨自动对齐。
            var resultCard;
            function fillResultCard(card) { return populateToolResultDisclosure(card, evt); }
            // ★★★ 2026-09-28 修复（重复结果卡片）：
            //   原实现用 `matchStep.nextElementSibling` 判断"紧接着的下一条是否已是卡片"，
            //   但卡片实际被插到**整轮条目之后**（.ai-tool-round-list-wrap 的后面），
            //   所以 matchStep 的下一个兄弟通常是**另一条 step**，不是卡片 ——
            //   复用判断恒为 false，每个 tool_result 都新建一张卡片。
            //   后端对同一工具会重复推送 tool_result（先 count、后带 items 等），
            //   实测同一轮里同一工具出现 2 张一模一样的"查询天气 · 1 条结果 · 福州"。
            //   改为按工具名在**所属轮次内**查找已有卡片去重：
            //   同一轮 + 同一工具 → 复用（只更新内容），跨轮则各自保留（轮次是独立的）。
            var owningRoundForCard = matchStep && matchStep.closest ? matchStep.closest('.ai-tool-round') : null;
            var cardKey = resultCallId || (String(evt.tool_name || '') + ':' + resultQuery);
            var existingCard = null;
            if (cardKey) {
              var cardScope = owningRoundForCard || toolActivityBody(toolBar2) || toolBar2;
              try {
                var _cards = cardScope.querySelectorAll('.ai-tool-result-card');
                for (var _ci = _cards.length - 1; _ci >= 0; _ci--) {
                  if ((_cards[_ci].getAttribute('data-tool-result-key') || '') === cardKey) {
                    existingCard = _cards[_ci]; break;
                  }
                }
              } catch (eCardFind) {}
            }
            if (existingCard) {
              resultCard = fillResultCard(existingCard);      // 复用同一轮内同工具的卡片
            } else {
              resultCard = fillResultCard(el('div', { class: 'ai-tool-result-card' }));
              if (cardKey) resultCard.setAttribute('data-tool-result-key', cardKey);
              resultCard.setAttribute('data-tool-name', String(evt.tool_name || ''));
              // ★ 卡片落点：优先插在**所属轮次**内、`.ai-tool-round-list-wrap` 之后。
              //   为什么不是紧贴 matchStep：.ai-tool-round-list 的每条子元素都靠
              //   ::after 画导轨节点、并按 :nth-child 做错峰入场；往中间塞一个非
              //   step 节点会让导轨断开、动画序号错位。放在整轮条目之后既保持了
              //   导轨完整，又让"这张卡片属于哪一轮"归属清晰。
              var detailHost = matchStep && matchStep.querySelector('.ai-tool-step-body');
              if (detailHost) detailHost.appendChild(resultCard);
              else (toolActivityBody(toolBar2) || toolBar2).appendChild(resultCard);
            }
            // ★★★ 2026-09-15 修复（P0-2「工具已返回结果，动画仍一直转」核心修复）：
            //   此前 `tool_result` 只更新**匹配到 data-tool-name 的那一个** step，
            //   既不收敛搜索状态条（.ai-search-status），也不处理 tool_pending
            //   创建的、没有 data-tool-name 的"准备工具"步骤。
            //   而 settleSearchStatus 全项目只有 2 个调用点（done / finishAiMessage），
            //   → 工具第一轮成功返回后，到最终 done 之间（多轮工具可达十几秒甚至更久）
            //     页面上一直显示"正在搜索中/正在使用中"，动画持续闪烁。
            //   修复：工具一返回就**立即**收敛：
            //   ① 收敛所有搜索状态条为终态（停动画、保留信息）；
            //   ② 把所有残留 is-running 的 tool step 置为完成态
            //      （含无 data-tool-name 的 pending 占位步骤）。
            // 修复(bug5)：只有搜索类工具结果才收敛搜索状态条；非搜索工具（天气/时间/代码等）
            // 不应把「联网中」提前拍成「联网完成」；并行工具未全部返回时也不提前收敛。
            // 同时尊重已完成状态，避免晚到的 search_status:completed 把带结果数的条子覆盖成空壳。
            var _toolNameNow = String((evt && (evt.tool_name || evt.name)) || '').toLowerCase();
            var _isSearchToolNow = /search|web|tavily|bing|serper|brave|searx|联网|检索/.test(_toolNameNow);
            var _runningToolsLeft = assistantNode.querySelectorAll('.ai-tool-step.is-running');
            if (_isSearchToolNow && toolSucceeded && !_searchStatusSettled && _runningToolsLeft.length <= 1) {
              _searchStatusSettled = true;
              try { settleSearchStatus(assistantNode, { doneText: '联网完成' }); } catch (eSettleNow) {}
            }
            // ★★★ 2026-09-17 修正（并行工具场景的关键 bug）：
            //   旧实现把**所有** is-running 的步骤一律置为完成。并行调用 5 个工具时，
            //   第 1 个工具返回就会把其余 4 个"还没返回"的步骤也标成完成 ——
            //   用户看到的动画与实际执行状态不符（明明还在搜却显示已完成）。
            //   现改为：只收敛该工具**自己**的步骤，让其余并行步骤继续显示"搜索中"，
            //   各自在收到自己的 tool_result 时才逐个转成 ✅。这正是用户要的
            //   「五个正在搜索 → 搜完一个变一个 → 全部搜完就都变已完成」。
            try { refreshOwningToolRound(matchStep); } catch (eRound1) {}
            // 兜底：仍残留的"准备工具"占位（无 data-tool-name）在整轮收敛时统一处理，
            //   此处不再无差别清除，避免打断其他并行工具的真实进行态。
            try {
              var _orgDoneSteps = assistantNode.querySelectorAll('.ai-tool-step.is-running');
              for (var _ods = 0; _ods < _orgDoneSteps.length; _ods++) {
                var _odsEl = _orgDoneSteps[_ods];
                if (_odsEl.classList.contains('ai-tool-organizing')) continue;
                var _odsName = _odsEl.getAttribute('data-tool-name') || '';
                // 只收敛"无名字的占位步骤"（tool_pending 遗留），有名字的等待自己的结果
                if (!_odsName) {
                  _odsEl.classList.remove('is-running');
                  _odsEl.classList.add('is-done');
                  var _odsIcon = _odsEl.querySelector('.ai-tool-step-icon');
                  if (_odsIcon && _odsIcon.textContent === '⏳') _odsIcon.textContent = '✅';
                  var _odsSt = _odsEl.querySelector('.ai-tool-step-status');
                  if (_odsSt && /进行中|准备/.test(String(_odsSt.textContent || ''))) _odsSt.textContent = '已完成';
                }
              }
            } catch (eSettleSteps) {}
            // ★ 2026-09-15 流畅性优化：工具全部返回后，模型还需要时间推理+生成
            //   最终答案（多轮工具场景可达数秒），此前的"联网完成/完成"是终态，
            //   用户看到静止的完成态会误以为已经答完了。
            //   这里补一条明确的进行态提示，并把进度计数归零（下一轮工具重新累计）。
            //   ★ 2026-09-28（方案 A 修复）：此前它 append 到 .ai-tool-timeline，
            //   **落在轮次容器之外** → 样式与轮次条目不一致，且收敛路径覆盖不到。
            //   现改为挂进统一活动区 body，与轮次同层级、共享同一套样式与折叠。
            toolProgressTick = 0;
            followToolProgress(messagesEl, _aiUserPinnedUp);
            continue;
          }
          
          if (evt.type === 'error') {
            hideAssistantTyping();
            if (evt.quota) { try { applyQuota(evt.quota); quotaAppliedInTurn = true; } catch (_) {} }
            var errMsg = evt.error || 'AI 调用失败';
            // ★★★ 2026-09-17 修复（P1「内置模型回复时误报 AI 连接中断」）：
            //   症状：内置模型调用失败时，用户有时看到"AI 连接中断，请稍后重试"
            //   而不是真实的失败原因。
            //   根因：error 事件分支**没有设置 evtHandled**（对比 done 分支有设），
            //   也没有设置 doneReceived。error 处理完 break 之后，外层收尾判断链
            //   `if (evtHandled) {} else if (aiContent) {} else if (doneReceived) {}
            //    else if (!doneReceived) { notify('AI 连接中断...') }`
            //   会一路落到最后的 `!doneReceived` 兜底分支，**覆盖掉刚展示的正确错误**，
            //   改报"连接中断"。尤其当 error 事件与流 EOF 同批到达时（_eofReached
            //   先触发 while 退出），必然踩中这条兜底。
            //   修复：① error 分支显式置 evtHandled = true，让收尾链走"已完成"分支；
            //        ② 新增 terminalErrorSeen 标志，记录"服务端已明确报错"，
            //           使兜底文案能区分"已知服务端错误"与"真的意外断连"。
            if (doneReceived) {
              if (!_finalized && (aiContent || aiReasoning)) finishAiMessage(assistantNode, aiContent, aiReasoning, null);
              resetSendingIfCurrent();
              cancelAiStreamReader(reader);
              aborted = true;
              break;
            }
            // 服务端已明确报错（含补发的终态 done）：标记，避免落入"连接中断"兜底
            terminalErrorSeen = true;
            evtHandled = true;
            lastServerError = errMsg;
            if (aiContent || aiReasoning) {
              // 已有部分回复（或仅有思考过程），保留内容并追加错误提示；
              // 不再因无正文就把原消息误回填输入框
              var errNote = el('div', { class: 'ai-error-note' }, errMsg);
              try { assistantNode.appendChild(errNote); } catch (e) {}
              ensureAssistantBubbleReady();
              finishAiMessage(assistantNode, aiContent, aiReasoning, evt);
            } else {
              // 没有内容，回退
              notify(errMsg);
              preserveFailedTurn();
              restoreInputText();
            }
            
            resetSendingIfCurrent();
            cancelAiStreamReader(reader);
            aborted = true;
            break;
          }
          
          // 兼容旧错误格式（无 type 但有 error）
          if (evt.error && !evt.type) {
            hideAssistantTyping();
            var errMsg2 = evt.error || 'AI 调用失败';
            // 与新格式错误分支对齐：必须标记终态，否则跳出 while 后会重复 finishAiMessage
            terminalErrorSeen = true;
            evtHandled = true;
            lastServerError = errMsg2;
            if (aiContent || aiReasoning) {
              var errNote2 = el('div', { class: 'ai-error-note' }, errMsg2);
              try { assistantNode.appendChild(errNote2); } catch (e) {}
              finishAiMessage(assistantNode, aiContent, aiReasoning, evt);
            } else {
              notify(errMsg2);
              preserveFailedTurn();
              restoreInputText();
            }
            
            resetSendingIfCurrent();
            cancelAiStreamReader(reader);
            aborted = true;
            break;
          }
          
          if (evt.type === 'reasoning_start' && (evt.early || evt.phase === 'preparing' || evt.phase === 'waiting' || evt.phase === 'viewing_image')) {
            var waitingNode = assistantNode.querySelector('.ai-thinking[data-phase]');
            var isViewingPhoto = hasImageAttachment || evt.phase === 'viewing_image' || evt.has_images === true;
            if (waitingNode && !aiContent.trim()) {
              waitingNode.dataset.phase = isViewingPhoto ? 'viewing_image' : 'waiting';
              setThinkingStatus(waitingNode, isViewingPhoto ? '正在查看照片…' : '正在思考中');
            }
            continue;
          }
          if (evt.type === 'reasoning_start' && !reasoningStarted) {
            reasoningStarted = true;
            // C 修复：用户关闭思考时，仅记录状态、不创建/渲染思考节点
            if (_sendThinkingMode === 'off') continue;
            ensureReasoningNode();
            ensureThinkingTimer();
            continue;
          }
          
          if (evt.type === 'reasoning') {
            // ★ 修复 M8：思考文本无限累积会导致内存膨胀与收尾一次性渲染卡顿。
            // 设 200k 字符上限（深页已有 4000/次切片与上限，普通聊天此前无上限）。
            var chunkText = String(evt.text || '');
            if (!chunkText) continue;
            if (aiReasoning.length < 200000) {
              var room = 200000 - aiReasoning.length;
              chunkText = room > 0 ? chunkText.slice(0, room) : '';
              aiReasoning += chunkText;
            } else { chunkText = ''; }
            // C 修复：用户关闭思考时，跳过流式渲染（仅静默累积，收尾由 finishAiMessage 统一隐藏）
            if (_sendThinkingMode === 'off') continue;
            ensureThinkingTimer().resume();
            // 如果 reasoning_start 事件丢失，首次收到 reasoning 也启动计时器
            if (!reasoningStarted) {
              reasoningStarted = true;
              ensureReasoningNode();
              ensureThinkingTimer();
            }
            ensureReasoningNode();
            // 2026-10-31：思考过程一到就直接展开（用户自己收起过的除外），整段回复结束后再和时间轴一起折叠。
            if (!reasoningOpenedLive && reasoningContainer && reasoningContainer.__userCollapsed !== true) {
              reasoningOpenedLive = true;
              setThinkingExpanded(reasoningContainer, true, messagesEl);
            }
            var body = reasoningSegment();
            if (body) {
              var reasoningHost = (body.closest ? body.closest('.ai-thinking-body') : null) || (reasoningContainer && reasoningContainer.querySelector('.ai-thinking-body'));
              if (reasoningHost) reasoningHost.__streamedReasoning = aiReasoning;
              if (chunkText) body.__rawReasoning = (body.__rawReasoning || '') + chunkText;
              var thinkingOpen = !!(reasoningContainer && reasoningContainer.classList.contains('expanded'));
              if (!thinkingOpen) {
                if (reasoningRenderer) {
                  try { reasoningRenderer.stop(); } catch (eStopReason) {}
                  reasoningRenderer = null;
                }
                if (chunkText) {
                  var plain = body.firstChild && body.childNodes.length === 1 && body.firstChild.nodeType === 3 ? body.firstChild : null;
                  if (plain) plain.appendData(chunkText);
                  else body.textContent = body.__rawReasoning || chunkText;
                }
              } else {
                if (!reasoningRenderer) {
                  body.textContent = '';
                  reasoningRenderer = createSmoothTextRenderer(body, {
                    plainStream: false,
                    onStreamMetrics: createAiStreamMetricsReporter('reasoning'),
                    onRender: function() { scrollToBottom(messagesEl, false); }
                  });
                  if (body.__rawReasoning) reasoningRenderer.append(body.__rawReasoning, evtReceivedAt);
                } else if (chunkText && aiReasoning.length <= 200000) reasoningRenderer.append(chunkText, evtReceivedAt);
              }
            }
            syncRailLiveLine();
            continue;
          }
          
          // ★ 2026-12-02：官方首轮会话标题（免费）——本地更新会话列表显示，不发额外付费请求。
          if (evt.type === 'title') {
            var _title = typeof evt.title === 'string' ? evt.title.trim().slice(0, 80) : '';
            var _titleCid = streamConvId || S.conversationId;
            if (_title && _titleCid) { try { setConversationTitleOverride(_titleCid, _title); } catch (_) {} }
            continue;
          }
          // ★ 2026-12-02：内容安全拒答——清空已流式渲染的正文/封存段/思考节点，替换为统一安全提示。
          if (evt.type === 'refusal') {
            var _refuseText = typeof evt.text === 'string' && evt.text.trim() ? evt.text.trim() : '抱歉，这个问题我无法回答，换个话题试试吧。';
            try { if (contentRenderer) { contentRenderer.stop(); contentRenderer = null; } } catch (_) {}
            try { if (reasoningRenderer) { reasoningRenderer.stop(); reasoningRenderer = null; } } catch (_) {}
            try { if (thinkingTimer) thinkingTimer.stop(); } catch (_) {}
            sealedContents.length = 0;
            aiReasoning = '';
            aiContent = _refuseText;
            doneReceived = true;
            try {
              if (assistantNode) {
                assistantNode.querySelectorAll('.ai-content-segment, .ai-thinking, .ai-process-timeline, .ai-process-rail').forEach(function(n) {
                  if (n && n.parentNode) n.parentNode.removeChild(n);
                });
              }
              if (assistantBubble) {
                assistantBubble.style.display = 'block';
                assistantBubble.classList.remove('ai-typing', 'ai-reply-pending', 'ai-typing-bubble');
                assistantBubble.innerHTML = renderMarkdown(_refuseText);
              }
            } catch (_) {}
            continue;
          }
          if (evt.type === 'content') {
            if (doneReceived) continue;
            var contentChunk = typeof evt.text === 'string' ? evt.text : '';
            if (!contentChunk) continue;
            // ★ 内容长度上限：防止超长回复/异常流无限累积
            if (!contentTruncated && aiContent.length >= AI_CONTENT_MAX_LEN) {
              contentTruncated = true;
              notify('回复过长，已截断');
            }
            var room = AI_CONTENT_MAX_LEN - aiContent.length;
            var accepted = room > 0 ? String(contentChunk).slice(0, room) : '';
            aiContent += accepted;
            // Empty packets and a leading blank line are not an answer phase.
            // Keep the thinking panel alive and retain whitespace for code.
            if (!accepted || !aiContent.trim()) continue;
            clearRailLiveLine();
            if (_sendThinkingMode !== 'off' && finalThinkingElapsedMs > 0 && assistantNode.querySelector('.ai-rail-beat')) {
              var answerHead = assistantNode.querySelector('.ai-thinking');
              if (answerHead) setThinkingStatus(answerHead, '已思考 ' + formatThinkingElapsed(finalThinkingElapsedMs));
            }
            var hadBodyRenderer = !!contentRenderer;
            if (!reasoningStarted) settleUnusedEarlyThinkingNode(assistantNode);
            if(S._newContentPrompt)S._newContentPrompt();
            if (S.responseProfile === 'enhanced') {
              var answerStage = assistantNode.querySelector('.ai-enhanced-status');
              if (answerStage) { answerStage.textContent = '正在组织回答…'; answerStage.setAttribute('data-stage', 'answer'); }
            }
            // ★ 2026-09-15：正文开始到达 → "整理检索结果并作答"的占位步骤已完成使命，
            //   就地收敛为完成态（不删除，保留时间线的完整叙事），避免与真实正文并存造成干扰。
            // ★ 2026-09-22：统一走 settleOrganizingStep，保证与 done/中断路径收敛口径一致
            //   （此前这里的手写逻辑与 clearAssistantTransientStatus 各写一套，容易走偏）。
            try { settleOrganizingStep(assistantNode); } catch (eOrganizeDone) {}
            // ★ 2026-09-29：正文开始输出 → 工具区从正文上方搬到正文下方（结果摘要位）
            try { moveToolAreaBelowBubble(assistantNode); } catch (eMoveTool) {}
            // ★★★ 2026-09-17 思考 → 正文交接优化（本轮流动性重点之一）：
            //   旧行为：思考流全程强制展开，正文一开始输出后，思考面板**仍占满屏幕**
            //   继续显示，正文只能挤在下方；用户要一路滚动才能看到回复的开头，
            //   观感上"回复迟迟不出现"，是"不流畅"的重要来源。
            //   新行为：正文首个 chunk 到达时，把思考面板**自动收起**并给出终态
            //   （已思考 Xs），让正文自然接位；用户随时可点标题重新展开回看。
            //   只在"确实有思考内容"时执行，纯正文回复不受影响。
            if (!_thinkingSettledOnContent && reasoningStarted) {
              _thinkingSettledOnContent = true;
              try {
                var _tn = assistantNode.querySelector('.ai-thinking');
                if (_tn) {
                  if (thinkingTimer) {
                    finalThinkingElapsedMs = thinkingTimer.stop();
                  }
                  // 计时在正文开始时停住，面板保持展开，整段回复完成后再折叠。
                  setThinkingActive(_tn, false);
                  // 思考流到此结束：收尾当前这一段（去掉思考末尾那根闪烁的竖线光标），
                  // 它夹在思考和气泡之间就是多出来的一条。之后若还有新的思考会另起一段。
                  try { closeReasoningSegment(); } catch (eRF) { if (reasoningRenderer) { try { reasoningRenderer.flush(); } catch (eRF2) {} } }
                  // 正文开始时不折叠：思考、过渡句、工具调用保持展开，回复结束后再一起折叠。
                }
              } catch (eThinkSettle) {}
            }
            if (accepted) {
              if (_sendThinkingMode !== 'off' && !answerCommitted) {
                // 2026-10-31（用户明确要求）：正文第一个字就直接进气泡，不再先挂成时间轴上的圆点句、
                // 过一会儿再变成气泡。如果后面紧跟着工具调用，tool_calls 分支会把这段话收回时间轴当过渡句。
                promoteRunningAnswer(evtReceivedAt);
                continue;
              }
              ensureAssistantBubbleReady();
              if (contentRenderer) contentRenderer.append(hadBodyRenderer ? accepted : aiContent, evtReceivedAt);
            }
            continue;
          }
          
          if (evt.type === 'done') {
            cancelAnswerPromote();
            if (_sendThinkingMode !== 'off') {
              if (!answerCommitted && String(aiContent || '').trim()) promoteRunningAnswer(evtReceivedAt);
              settleRunningProcess(true);
            }
            if(evt.content && S._newContentPrompt)S._newContentPrompt();
            hideAssistantTyping();
            S.paused = false;
            // ★★ 2026-09-29（审计 M11「done 先取消渲染器致气泡清空，长回复收尾闪一下」）：
            //   现象：一条长回复写到最后时，气泡内容瞬间消失再整段重绘（"闪一下"），
            //   低端机更明显，偶发整段空白停留。
            //   根因：这里原先**先** resetActiveRenderersByChannel('chat')，
            //   渲染器的 cancel() 在 !finished 时会执行 targetEl.innerHTML = ''，
            //   随后 finishAiMessage 只能走 assistantBubble.innerHTML = renderMarkdown(...)
            //   的兜底重绘 —— 中间存在一帧空气泡。
            //   修法：把渲染器清理**挪到 finishAiMessage 之后**；finish() 已把最终内容
            //   写进气泡并置 finished=true，此后的 cancel() 不会再清空 DOM。
            if (S.pauseBtnEl) { S.pauseBtnEl.style.display = 'none'; S.pauseBtnEl.textContent = '停止'; }
            if (_isTouchMobile) { try { input.blur(); } catch (e) {} }
            if (thinkingTimer) {
              finalThinkingElapsedMs = thinkingTimer.stop();
            }
            
            // Preserve tool terminal states: a failed call remains failed after the
            // assistant turn completes instead of being rewritten as a success.
            try { clearAssistantTransientStatus(assistantNode, { preserveToolExecution: true }); } catch (eToolDone) {}
            // 更新 usage / done 数据
            try {
              usageResult = evt.usage || null;
              finalModel = evt.model || '';
              finalThinkingMode = evt.thinking_mode || evt.applied_thinking_mode || _sendThinkingMode;
              // ★ 工作模式：以后端实际回传为准（后端才真正知道这次是否按工作模式跑的）
              if (typeof evt.work_mode === 'boolean') streamWorkMode = evt.work_mode;
              // sanitized_content 优先：后端清洗后的正文
              if (evt.sanitized_content || evt.content) {
                var fullAnswer = String(evt.sanitized_content || evt.content);
                var sealedPrefix = sealedContents.join('');
                var streamedBody = String(aiContent || '');
                if (!sealedPrefix) {
                  // 无封存段：直接用后端清洗后的完整正文
                  aiContent = fullAnswer;
                } else if (streamedBody.trim()) {
                  // 修复(bug2)：有封存段且流式期间已累积本段增量时，这个增量与
                  // sealedContents 天然不重复，是最终正文的准确后半段。绝不能整段覆写
                  // 成 fullAnswer——后端 sanitized_content 常对前段做空白裁剪/DSML清洗，
                  // 严格 indexOf(sealedPrefix)===0 一旦失配就会整段覆写，导致
                  // sealedContents.join('')+aiContent 把同一段正文显示并存历史两遍。
                  // 保留流式增量即可（它与封存段配套）。
                } else {
                  // 有封存段但流式无增量：后端答案里去掉已封存段作为增量；
                  // 去空白对齐前缀，避免裁剪差异导致整段残留造成重复。
                  var normFull0 = fullAnswer.replace(/\s+/g, '');
                  var normSealed0 = sealedPrefix.replace(/\s+/g, '');
                  if (normFull0.indexOf(normSealed0) === 0) {
                    aiContent = fullAnswer.slice(sealedPrefix.length); // 保守保留后缀
                    if (!aiContent.trim()) aiContent = '';
                  } else {
                    aiContent = ''; // 完全对不上且流式无内容：封存段即全部正文，避免重复
                  }
                }
              }
              // 搜索路径若流式 reasoning 丢失，done 包里仍可能带完整 reasoning
              if (typeof evt.reasoning === 'string' && (!aiReasoning.trim() || evt.reasoning.indexOf(aiReasoning) === 0)) {
                aiReasoning = evt.reasoning.slice(0,200000);
              }
              if (evt.quota) { applyQuota(evt.quota); quotaAppliedInTurn = true; }
              else { fetchAiQuota(true); quotaAppliedInTurn = true; }
            } catch (e) {}
            
            // Sanitized final content was already selected above. Let the same
            // renderer reconcile it, retaining reading order and existing nodes.

            // ★★★ 2026-09-15 修复（P1-6）：`interrupted` 判定必须与 `complete` 交叉校验。
            //   后端 complete=true 表示本轮正常收尾；此时即便 interrupted 被误置为
            //   true（例如上游关闭连接时 finishReason 被记成 upstream_error），
            //   也不应判定为中断，否则会渲染"回复中断，内容可能不完整"的错误提示。
            var streamInterrupted = evt.interrupted === true && evt.complete !== true;
            var streamComplete = evt.complete === true;
            // ★ 2026-11-14（用户要求）：移除收尾那条「未保存」提示。
            //   游客窗口内回复本就不落库，这条提示每条都出现、碍眼且会在收尾瞬间闪一下。
            //   evt.saved 仍由 userMsg._pendingSync 正常消费，这里只去掉可见提示。
            
            if (assistantNode) {
              clearInterval(_idleCheckTimer);
              var drained = true;
              // 修复(bug1)：仅当确有正文时才准备气泡并 drain。旧逻辑无条件执行，
              // 空正文时 drain('') → contentRenderer.finish('') → 写入「AI 暂无回复，请重试。」
              // 兜底文案并打上 ai-empty-fallback，随后 finishAiMessage 的 keptBubble 回读
              // 把这段兜底文案误当成真实正文，导致纯思考/工具后无正文时多出发错气泡、
              // 思考被收起且污染历史。无正文时交给 finishAiMessage 的 thinkingOnly 分支处理。
              if (String(aiContent || '').trim()) {
                ensureAssistantBubbleReady();
                if (!contentRenderer) ensureAssistantBubbleReady();
                if (contentRenderer) drained = await contentRenderer.drain(aiContent, controller.signal);
              }
              if (S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) {
                // Superseded while draining: release this request's controller and
                // reader even though another turn owns the UI now.
                if (sharedCtrl) {
                  try { window.XtjAiCore.RequestController.unregisterInFlight('cat_ai', sharedCtrl); } catch (eUnregStale) {}
                  try { sharedCtrl.dispose(); } catch (eDisposeStale) {}
                }
                try { cancelAiStreamReader(reader); } catch (eReaderStale) {}
                resetSendingIfCurrent();
                return;
              }
              if (assistantNode.isConnected === false) {
                // ★ 修复（P1 发送锁永久卡死）：气泡被移除（切换/清空/重建会话）时，
                //   原实现直接 return，跳过了 S.sending=false、unregisterInFlight、
                //   resetSendingIfCurrent() 等收尾 —— 之后所有发送都被
                //   `if (S.sending) return` 拦住，只能刷新页面。
                //   这里补齐与正常收尾一致的并发控制器注销，再释放本轮锁。
                if (sharedCtrl) {
                  try { window.XtjAiCore.RequestController.unregisterInFlight('cat_ai', sharedCtrl); } catch (eUnreg) {}
                  try { sharedCtrl.dispose(); } catch (eDispose) {}
                }
                try { cancelAiStreamReader(reader); } catch (eDetached) {}
                resetSendingIfCurrent();
                return;
              }
              if (!drained || controller.signal.aborted) throw new DOMException('Reply cancelled', 'AbortError');
              finishAiMessage(assistantNode, aiContent, aiReasoning, evt);
              if (streamComplete && aiContent.trim() && window.XTJHaptics) window.XTJHaptics.play('success');
            }
            S.sending = false;
            if(S._updateContextCapacity)S._updateContextCapacity();
            S.abortController = null;
            // ★ 2026-09-29（审计 M11，接上方注释）：收尾渲染完成后再清理渲染器，
            //   避免"先清空气泡再兜底重绘"造成的收尾闪烁。
            resetActiveRenderersByChannel('chat');
            // Attachments are single-use: remove the preview only after a
            // successful terminal event; errors and aborts remain retryable.
            consumeAiAttachment(fileData);
            if(S.autoScrollPinned&&!_aiUserPinnedUp)scrollToBottom(messagesEl,true);
            
            // 中断提示（保留）；未保存提示按用户要求移除，避免收尾瞬间闪现。
            if (streamInterrupted && aiContent) {
              var interrNote = el('div', { class: 'ai-interrupt-note ai-tail-reveal' }, '回复中断，内容可能不完整');
              if (assistantNode) {
                assistantNode.appendChild(interrNote);
                try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eCont) {}
              }
            }
            
            // 显示清洗提示
            if (evt.filtered && aiContent) {
              var filteredNote = el('div', { class: 'ai-filtered-note ai-tail-reveal' }, '已自动清理动作描述');
              if (assistantNode) assistantNode.appendChild(filteredNote);
            }
            
            // ★ 修复（"已搜完仍显示正在搜索中"）：无论 done 包里有没有搜索信息，
            //   都在终态把残留的进行中状态条收敛掉，避免动画永久闪烁。
            try { settleSearchStatus(assistantNode); } catch (eSettle) {}

            doneReceived = true;
            evtHandled = true;
            if (sharedCtrl) {
              sharedCtrl.done();
              if (telemetry) {
                if (evt.usage) telemetry.recordUsage(evt.usage);
                telemetry.finalize('done');
              }
            }
            break;
          }
        }
        
        if (doneReceived || aborted || _eofReached) break;
      }
      
      try { clearInterval(_idleCheckTimer); } catch (e) {}
      cancelAnswerPromote();
      // Normal done/EOF path: release the reader/body instead of waiting for GC.
      try { if (reader && typeof reader.cancel === 'function') cancelAiStreamReader(reader); } catch (eReaderDone) {}

      // H-25: 45s 无数据超时 — 清理节点、复位状态并提示，避免永久"处理中"
      if (timedOut) {
        hideAssistantTyping();
        stopNoteKind = 'timeout';
        if (aiContent || aiReasoning || (sealedContents && sealedContents.length) || (assistantNode && assistantNode.querySelector('.ai-thinking, .ai-content-segment'))) {
          if (!_finalized) finishAiMessage(assistantNode, aiContent, aiReasoning, { interrupted: true });
          appendStoppedNote(assistantNode, 'timeout');
          try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eC1) {}
        } else {
          preserveFailedTurn();
          restoreInputText();
          notify('请求超时，可点击继续');
        }
        cleanupRenderers();
        resetSendingIfCurrent();
        return;
      }

      if (((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity)) || aborted) && !_finalized && !turnSettled) {
        // ★ A-H3 修复：SSE 溢出截断不是用户取消/被新请求取代——已收到的内容要
        //   保留落定并提示“内容过长已截断”，而不是整条删掉无提示。只有本轮
        //   仍是当前请求时才落定；已被取代时仍走旧的删节点路径。
        if (sseTruncated && (S._currentReqId === reqId && customModelIdentityCurrent(sendIdentity)) && (aiContent || aiReasoning || (sealedContents && sealedContents.length) || (assistantNode && assistantNode.querySelector('.ai-thinking, .ai-content-segment')))) {
          hideAssistantTyping();
          if (!_finalized) finishAiMessage(assistantNode, aiContent, aiReasoning, { interrupted: true });
          appendTruncatedNote(assistantNode);
          try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eContTrunc) {}
          notify('回复内容过长，已截断显示已收到的部分');
          cleanupRenderers();
          resetSendingIfCurrent();
          return;
        }
        if (sseTruncated) {
          // 溢出时尚未收到任何内容：无内容可保留，但仍要明确提示而非静默消失。
          notify('回复内容过长，已截断，请换个更短的问法重试');
        }
        // 被新请求取代，删除当前创建的任何节点
        // ★ 修复：若 error 事件已 finishAiMessage（_finalized=true，部分回复已保留并写入
        // S.messages），不得再删除节点，否则已渲染的回复会闪现后消失且服务端未保存。
        cleanupRenderers();
        if (assistantNode) try { assistantNode.remove(); } catch (e) {}
        hideAssistantTyping();
        resetSendingIfCurrent();
        return;
      }
      
      // 完成处理
      hideAssistantTyping();
      
      if (evtHandled) {
        // 已在 done/error 事件中完成渲染
      } else if (assistantNode && (aiContent || aiReasoning)) {
        finishAiMessage(assistantNode, aiContent, aiReasoning, null);
      } else if (doneReceived) {
        // ★ 2026-09-22：此分支不经过 finishAiMessage，需显式收敛"整理中"占位，
        //   否则流已结束但那个旋转环会一直转下去（用户报障的路径之一）。
        try { settleOrganizingStep(assistantNode); } catch (eOrgD) {}
        cleanupRenderers();
      } else if (terminalErrorSeen) {
        // ★ 2026-09-17 修复：服务端已明确报错（error 事件已展示真实原因），
        //   此处只做清理，**不得**再弹出"AI 连接中断"覆盖真实错误。
        // ★ 2026-09-22：同样需要收敛工具/整理占位动画。
        try { if (assistantNode) clearAssistantTransientStatus(assistantNode); } catch (eOrgE) {}
        cleanupRenderers();
      } else if (!doneReceived && !turnSettled) {
        cleanupRenderers();
        preserveFailedTurn();
        restoreInputText();
        // 流意外结束且未收到任何内容，且服务端**未**报错过：才是真的连接中断
        // （多半是连接被代理/网络切断，而非 AI 拒绝回答）。
        // 用户消息已回填输入框，可直接重发。
        notify('AI 连接中断或长时间未响应，请重试');
      }
      // ★ A-H3：单行超限事件被丢弃、但流随后正常 done/EOF 收尾时，也要让
      //   用户知道回复被截断过（aborted 溢出分支已在上方单独处理并 return）。
      if (sseTruncated && assistantNode && assistantNode.isConnected !== false) {
        appendTruncatedNote(assistantNode);
        notify('回复内容过长，已截断显示已收到的部分');
      }
    } catch (fetchErr) {
      if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity))) { try { clearInterval(_idleCheckTimer); } catch (e) {} return; }
      try { clearInterval(_idleCheckTimer); } catch (e) {}
      // H-25: 超时中止触发的 AbortError 也走超时清理，避免被误判为"用户主动停止"
      if (timedOut) {
        hideAssistantTyping();
        if (aiContent || aiReasoning || (sealedContents && sealedContents.length) || (assistantNode && assistantNode.querySelector('.ai-thinking, .ai-content-segment'))) {
          stopNoteKind = 'timeout';
          if (!_finalized) finishAiMessage(assistantNode, aiContent, aiReasoning, { interrupted: true });
          appendStoppedNote(assistantNode, 'timeout');
          try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eC2t) {}
        } else {
          stopNoteKind = 'timeout';
          preserveFailedTurn();
          restoreInputText();
          notify('请求超时，可点击继续');
        }
        cleanupRenderers();
        resetSendingIfCurrent();
        return;
      }
      // 网络错误或 abort（controller.abort('timeout') 在浏览器中可能抛字符串而非 DOMException）
      var isAbortLike = (fetchErr && fetchErr.name === 'AbortError') ||
        !!(controller && controller.signal && controller.signal.aborted) ||
        !!(sharedCtrl && sharedCtrl.signal && sharedCtrl.signal.aborted);
      if (fetchErr && !isAbortLike) {
        hideAssistantTyping();
        // ★★★ 2026-09-15 修复（P1-6「回复已完整却显示 AI 生成中断」）：
        //   症状（用户截图实证）：AI 把完整回复给完了，底下仍有一行小字
        //   "连接中断，已保留部分回复" / "AI 连接中断，请稍后重试"。
        //   根因：后端发完 `done` 事件后**立即关闭 SSE 连接**，此时前端
        //   reader.read() 会因连接关闭抛出网络错误（非 AbortError），
        //   于是走进本分支。但**本分支此前没有检查 `doneReceived`**，
        //   不区分"流是否已正常收尾"，只要 aiContent 非空就无条件追加中断提示。
        //   修复：只要已经收到 done 事件（doneReceived === true），说明本轮
        //   响应已正常完成，此时任何后续读取异常都是"服务端正常关闭连接"的
        //   副产物，必须静默忽略，不得渲染任何中断文案。
        if (doneReceived) {
          // 已完成：静默收尾，不加任何中断提示（内容已完整推送给用户）。
          try { clearInterval(_idleCheckTimer); } catch (e) {}
          if (!_finalized && aiContent) {
            finishAiMessage(assistantNode, aiContent, aiReasoning, null);
          }
          resetSendingIfCurrent();
          return;
        }
        if (aiContent) {
          // 已有部分回复，保留并提示连接中断
          var connNote = el('div', { class: 'ai-error-note' }, '连接中断，已保留部分回复');
          try { assistantNode.appendChild(connNote); } catch (e) {}
          finishAiMessage(assistantNode, aiContent, aiReasoning, null);
          try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eC2) {}
        } else {
          preserveFailedTurn();
          restoreInputText();
          // Phase 3: Use shared error classification
          var netErrMsg = '网络连接异常，请检查网络后重试';
          if (window.XtjAiCore && window.XtjAiCore.Errors && window.XtjAiCore.RequestController && window.XtjAiCore.RequestController.FEATURE_FLAG) {
            var netClassified = window.XtjAiCore.Errors.classify(fetchErr, { phase: 'stream_read', requestId: reqId });
            netErrMsg = netClassified.message;
          }
          notify(netErrMsg);
        }
        if (sharedCtrl) {
          sharedCtrl.error('stream_read_error');
          if (telemetry) { telemetry.finalize('error', { code: 'STREAM_INTERRUPTED', phase: 'stream_read', message: String(fetchErr && fetchErr.message || '') }); }
        }
      } else {
        // AbortError: 用户主动停止，或 sharedCtrl 1800s 绝对超时
        var sharedTimedOut = !!(sharedCtrl && typeof sharedCtrl.getCancelReason === 'function' && sharedCtrl.getCancelReason() === 'timeout');
        var ctrlReason = (controller && controller._abortReason) || '';
        var timedOutAbs = sharedTimedOut || ctrlReason === 'timeout';
        if (sharedCtrl) {
          sharedCtrl.cancel(timedOutAbs ? 'timeout' : 'user_cancelled');
          if (telemetry) { telemetry.finalize(timedOutAbs ? 'timeout' : 'cancelled', { code: timedOutAbs ? 'REQUEST_TIMEOUT' : 'REQUEST_CANCELLED', phase: 'stream_read', message: timedOutAbs ? '思考超时' : '用户取消' }); }
        }
        // ★ 1800s 绝对超时与用户取消区分：给出明确提示，避免用户误以为
        //   是自己点的停止。
        // AI 未回复而重发导致重复扣费/重复请求。
        stopNoteKind = timedOutAbs ? 'timeout' : 'stopped';
        if (aiContent || aiReasoning || (sealedContents && sealedContents.length) || (assistantNode && assistantNode.querySelector('.ai-thinking, .ai-content-segment'))) {
          if (!_finalized) finishAiMessage(assistantNode, aiContent, aiReasoning, { interrupted: true });
          appendStoppedNote(assistantNode, stopNoteKind);
          try { attachContinueGenerateBtn(assistantNode, messagesEl); } catch (eStopLate) {}
        } else {
          hideAssistantTyping();
          preserveFailedTurn();
          // ★ 与其他中止/失败分支保持一致：无内容中断时也要回填输入框原文与附件，
          //   否则用户主动停止/超时后输入框内容丢失（preserveFailedTurn 只处理消息节点）。
          restoreInputText();
          if (timedOutAbs) notify('请求超时，可点击继续');
        }
      }
    }
    
    } finally {
      // 若本轮已产生上游调用但未通过 SSE done/error 收到最新额度（例如用户中途停止、超时、断连或非流式兜底），
      // 延迟 450ms 强制同步一次，让后端 recordAbortedStreamUsage 落库后的最新双窗口额度立刻反映到界面。
      if (!quotaAppliedInTurn && !sendCustomCfg && (doneReceived || aiContent || aiReasoning || aborted || timedOut)) {
        var _qDelay = doneReceived ? 0 : 450;
        setTimeout(function() { try { fetchAiQuota(true); } catch (_) {} }, _qDelay);
      }
      // 无论正常收尾还是任意早退 return，都在此统一释放共享控制器，杜绝泄漏
      if (sharedCtrl) {
        if (sharedAbortHandler && typeof sharedCtrl.signal.removeEventListener === 'function') {
          try { sharedCtrl.signal.removeEventListener('abort', sharedAbortHandler); } catch (eRemoveShared) {}
        }
        try { window.XtjAiCore.RequestController.unregisterInFlight('cat_ai', sharedCtrl); } catch (eUnregFinal) {}
        try { sharedCtrl.dispose(); } catch (eDisposeFinal) {}
        sharedCtrl = null;
      }
    }
    resetSendingIfCurrent();
    if ((S._currentReqId !== reqId || !customModelIdentityCurrent(sendIdentity))) return;
    if (_isTouchMobile) { try { input.blur(); } catch (e) {} }
    updateInputMetrics();
    scrollToBottom(messagesEl, false);
  }

  // 「正在加载聊天记录」占位：转圈指示 + 4 秒还没回来就换成明确的慢网提示，
  // 而不是一直原样转下去。转圈让加载态与空态一眼区分（B-13）。
  function buildHistoryLoadingState() {
    var node = buildEmptyState('正在加载聊天记录…');
    node.classList.add('ai-history-loading');
    var spinner = el('div', { class: 'ai-history-loading-spinner', 'aria-hidden': 'true' });
    node.insertBefore(spinner, node.firstChild);
    setTimeout(function() {
      if (!node.isConnected) return;
      var tip = node.querySelector('.ai-chat-empty-tip');
      if (tip) tip.textContent = '网络有点慢，还在加载…';
    }, 4000);
    return node;
  }

  // 同步把本地缓存的会话画出来；打开页面时不必等鉴权和接口，先有内容可看。
  function paintCachedHistory(messagesEl, cachedMsgs) {
    S.messages = cachedMsgs;
    S._pendingLocalMsgs = cachedMsgs.filter(function(m) { return m && m._pendingSync === true; });
    messagesEl.innerHTML = '';
    messagesEl.__xtjAiCardIds = {};
    var frag = document.createDocumentFragment();
    var cachedNodes = [];
    cachedMsgs.forEach(function(m, index) {
      var cachedNode = historyTurn(m, messagesEl, index, cachedMsgs.length);
      cachedNodes.push(cachedNode);
      frag.appendChild(cachedNode);
    });
    messagesEl.appendChild(frag);
    renderAiHistoryCards(messagesEl, cachedMsgs, cachedNodes, []);
    messagesEl.__xtjCachePainted = cachedMsgs;
    S.autoScrollPinned = true;
    scrollToBottom(messagesEl, true);
  }

  // ★ A-H2 修复：发送前把未加载的更早历史分页补齐，避免只带最近 10 条。
  //   首屏只拉 HISTORY_PAGE_SIZE(10) 条就直接发送时，服务端优先用前端传的
  //   历史，不会补全，长会话的上下文会被静默截断。
  //   ★ 第二轮修复（点-3）：服务端只用最近 24 条前端历史
  //   （render-api/server.js 的 AI_CHAT_HISTORY_FETCH_BUFFER=24），补到
  //   256 条纯属浪费；上一轮最多串行拉 25 页，每页一次往返 + DOM 前插，
  //   首 token 被拖慢。非托管模式最多补 2 页（首屏 10 + 20 = 30 条，
  //   覆盖 24 条历史 + 当前一条）；托管模式服务端用到 256 条，保留
  //   25 页上限，但全程加时间预算，超时即发，不阻塞发送。
  async function ensureHistoryLoadedForSend(contextManaged) {
    if (!S.conversationId || !S.hasMore || !S.messagesEl || !S.oldestCursor) return;
    var convId = S.conversationId;
    var maxPages = contextManaged ? 25 : 2;
    var budgetMs = contextManaged ? 5000 : 1500;
    var deadline = Date.now() + budgetMs;
    // S.messages 已含当前一条用户消息；服务端去当前条后只取最近 24 条，
    // 非托管模式补到 25 条即饱和，多了服务端也会丢掉。
    var targetCount = contextManaged ? CONTEXT_LIMIT_NORMAL : 25;
    var waited = 0;
    while ((S.loading || S.loadingMore) && waited < 500 && Date.now() < deadline) {
      await new Promise(function(resolve) { setTimeout(resolve, 100); });
      waited += 100;
    }
    while (S.hasMore && S.oldestCursor && S.messages.length < targetCount && maxPages-- > 0 && Date.now() < deadline) {
      if (!S.active || S.conversationId !== convId) return;
      var beforeCount = S.messages.length;
      try { await loadHistory(S.messagesEl, S.oldestCursor); } catch (eHistLoad) { return; }
      if (S.conversationId !== convId || S.messages.length <= beforeCount) return;
    }
  }

  // ★ D-H3：内存历史与 DOM 剪枝。超 AI_HISTORY_MAX_MESSAGES 条时剪掉最旧
  //   的消息与节点，只保留最近的。keepNodes：本页刚加载的节点——它们是最旧
  //   的，但刚加载完不能立刻剪掉（否则用户翻上来却看不到）；只剪它们之前
  //   的旧内容。正在流式的 .generating 节点不剪。分页调用方须在滚动锚点
  //   的 rAF 回调前同步执行，锚点 Δ（新 scrollHeight - 旧 scrollHeight）
  //   自然包含剪掉的高度，视口仍停在原来那条消息上。
  function pruneAiHistory(messagesEl, keepNodes) {
    var total = Array.isArray(S.messages) ? S.messages.length : 0;
    var over = total - AI_HISTORY_MAX_MESSAGES;
    if (over <= 0) return;
    var keepCount = Array.isArray(keepNodes) ? keepNodes.length : 0;
    var drop = Math.min(over, Math.max(0, total - keepCount));
    if (drop <= 0) return;
    if (keepCount > 0) S.messages.splice(keepCount, drop);
    else S.messages.splice(0, drop);
    if (!messagesEl || !messagesEl.querySelectorAll) return;
    var nodes = messagesEl.querySelectorAll('.ai-msg');
    var removed = 0;
    for (var i = 0; i < nodes.length && removed < drop; i++) {
      var n = nodes[i];
      if (!n || !n.parentNode) continue;
      if (keepNodes && keepNodes.indexOf(n) >= 0) continue;
      if (n.classList && n.classList.contains('generating')) continue;
      n.parentNode.removeChild(n);
      removed++;
    }
  }

  async function loadHistory(messagesEl, before) {
    if (S.loading || S.loadingMore) return;
    if (before) S.loadingMore = true;
    else S.loading = true;
    var requestId = ++S.historyRequestId;
    var requestedConversationId = S.conversationId;
    var historyOwner = window.currentUser || '', historyEpoch = readAiAuthEpoch();
    var loadController = typeof AbortController === 'function' ? new AbortController() : null;
    // ★ 修复：历史加载使用独立 controller，不得覆盖 S.abortController——
    // 否则流式发送中滚动加载历史会把发送请求的停止能力（停止按钮）指向已完成的加载请求。
    S.historyController = loadController;

    var hasCache = false;
    var cachedMsgs = null;
    if (!before && messagesEl) {
      messagesEl.setAttribute('aria-busy', 'true');
      var cachedData = getAiHistoryCache(S.conversationId);
      cachedMsgs = cachedData && cachedData.messages;
      
      if (!S.sending && cachedMsgs && Array.isArray(cachedMsgs) && cachedMsgs.length > 0) {
        hasCache = true;
        // 打开页面时已经同步画过同一份缓存，就不再整页重画（避免鉴权之后闪一下）。
        var alreadyPainted = !!(messagesEl.__xtjCachePainted && messagesEl.querySelector('.ai-msg'));
        messagesEl.__xtjCachePainted = null;
        if (!alreadyPainted) paintCachedHistory(messagesEl, cachedMsgs);
      } else if (!S.sending && (!messagesEl.children.length
          || messagesEl.querySelector('.ai-history-unavailable')
          // renderAiRoot starts with the welcome empty-state, so checking only
          // children.length skipped the loading indicator on every cold open.
          || messagesEl.querySelector('.ai-chat-empty'))) {
        messagesEl.innerHTML = '';
        messagesEl.appendChild(buildHistoryLoadingState());
      }
    }

    try {
      var qs = '?limit=' + HISTORY_PAGE_SIZE;
      if (S.conversationId) qs += '&conversation_id=' + encodeURIComponent(S.conversationId);
      if (before) qs += '&before=' + encodeURIComponent(before);
      qs += '&mode=normal';
      // 历史接口偶发慢/弱网：Render 冷启动 + 后端串行两次 Supabase RPC，10s 常不够。
      // 2026-12-01：放宽首次超时并做 2 次静默重试，减少「一直转圈 → 加载失败」误报。
      var r = await apiRequest('GET', '/chat/history' + qs, null, { timeoutMs: 16000, abortController: loadController });
      if ((!r.ok || !r.data) && !before && r && r.error_code !== 'aborted') {
        var canRetry = r.retryable !== false && (r.status === 0 || r.error_code === 'timeout' || r.error_code === 'network_error' || (r.status >= 500));
        if (canRetry && requestId === S.historyRequestId) {
          for (var attempt = 0; attempt < 2 && (!r.ok || !r.data); attempt++) {
            try {
              await new Promise(function(resolve) { setTimeout(resolve, 300 + attempt * 500); });
              if (requestId !== S.historyRequestId || (loadController && loadController.signal && loadController.signal.aborted)) break;
              r = await apiRequest('GET', '/chat/history' + qs, null, { timeoutMs: 18000, abortController: loadController });
            } catch (eRetry) { break; }
          }
        }
      }

      if (requestId !== S.historyRequestId || requestedConversationId !== S.conversationId || messagesEl !== S.messagesEl || !S.active ||
          historyOwner !== (window.currentUser || '') || historyEpoch !== readAiAuthEpoch()) return;

      if (!r.ok || !r.data) {
        if (!before) {
          try { console.warn('[AI] loadHistory failed:', r.status, r.error, r.error_code); } catch (e) {}
          // 已有缓存时：仅在真正失败后提示；中止请求不刷横幅
          if (r.error_code === 'aborted') {
            removeHistoryUnavailableBanner(messagesEl);
          } else {
            renderHistoryUnavailable(messagesEl, r, { preserveExistingMessages: hasCache || !!messagesEl.querySelector('.ai-msg') });
          }
        }
        return;
      }

      removeHistoryUnavailableBanner(messagesEl);

      if (r.data.conversation_id) {
        S.conversationId = r.data.conversation_id;
        writeConvId(r.data.conversation_id);
      }
      S.hasMore = !!r.data.has_more;
      S.oldestCursor = r.data.oldest_id && r.data.oldest
        ? JSON.stringify({ at: r.data.oldest, id: r.data.oldest_id }) : (r.data.oldest || null);
      var msgs = r.data.messages || [];
      // A history read started before a retry acknowledgement may be stale.
      // Overlay only matching live rows; an authoritative deletion stays deleted.
      reconcileAiToolRetryMetadata(msgs,S.messages);
      // ★ 历史图片消息：把后端带回来的 vision_urls 转成 attachments，
      //   供「重新生成」时复用原图（历史/刷新后加载的图片消息同样可重新生成）。
      //   ★ 修 bug：图片消息在历史里应渲染为真实图片，而不是内部占位标签 + 服务端注入说明。
      msgs = msgs.map(function(m) {
        if (m && m.role === 'user' && Array.isArray(m.vision_urls) && m.vision_urls.length) {
          var atts = m.vision_urls.map(function(url, ui) {
            var mime = 'image/png';
            var m2 = String(url || '').match(/^data:([^;,]+);/);
            if (m2 && m2[1]) mime = m2[1];
            return { name: '图片' + (ui + 1), type: mime, data_url: url };
          });
          m.attachments = atts;
          // 清掉 [图片:...]/[文件:...] 内部标签与【用户上传…→【文件结束】/OCR 注入文本，
          // 保留用户真实文字，再用 vision_urls 重建 markdown 图片（与 live 会话 displayText 一致）。
          var visualText = String(m.content || '')
            .replace(/\[图片:[^\]]*\]/g, ' ')
            .replace(/\[文件:[^\]]*\]/g, ' ')
            .replace(/\[📄[^\]]*\]/g, ' ')
            .replace(/【用户上传文件:[\s\S]*?【文件结束】/g, ' ')
            .replace(/【用户上传图片的可读文字[\s\S]*?--- 图片文字结束 ---/g, ' ')
            .replace(/【用户上传图片 ·[\s\S]*?(?=【|$)/g, ' ')
            .replace(/【图片 OCR[\s\S]*?(?=【|$)/g, ' ')
            .replace(/!\[[^\]]*\]\(data:[^)]+\)/g, ' ')
            .replace(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=\s]+/g, ' ')
            .trim();
          var imgMarkdown = atts.map(function(a, i) { return '![图片' + (i + 1) + '](' + a.data_url + ')'; }).join('\n');
          m.content = (visualText ? visualText + '\n' : '') + imgMarkdown;
        }
        return m;
      });

      if (!before) {
        // ★★ 2026-09-29（审计 S1「首屏历史到达时整体清空容器」）：
        //   现象：打开小猫AI 后立刻发一条消息（鉴权/网络较慢时有 1~3 秒窗口，
        //   输入框此时已可用），气泡先正常出现，几百毫秒后被整体清掉重画历史：
        //   提问消失、AI 的回复再也看不到；S.messages 也被整体替换，后续追问
        //   不再带这条上下文。
        //   根因：这里无条件 `S.messages = msgs; messagesEl.innerHTML = ''`，
        //   既不检查 S.sending，也不保留本地已 append 的 .ai-msg 节点。正在流式
        //   写入的 assistantNode 被摘出文档树，之后 finishAiMessage /
        //   clearAssistantTransientStatus 全部落在游离节点上，用户永远看不到内容。
        //   修法：渲染历史前先把"本地尚未被服务端收录的轮次"（S._pendingLocalMsgs
        //   里的消息对象 + 正在流式的 .generating 节点）从容器摘出，历史渲染完
        //   再原样追加回末尾，并把它们并回 S.messages，保证上下文不丢。
        // Consume locally saved rows only when a distinct remote row matches each
        // reference. Keep unmatched refs: the response may have been fetched before save.
        // A response requested before the save confirmation may still be stale.
        // A later refresh is authoritative for confirmed rows, including deletes.
        S._pendingLocalMsgs = (S._pendingLocalMsgs || []).filter(function(m) {
          return m && (m._pendingSync !== false || Number(m._historyRequestAtCommit) >= requestId);
        });
        var _localPending = reconcileAiHistoryPending(S._pendingLocalMsgs, msgs, S.messages);
        S._pendingLocalMsgs = _localPending;
        var _localNodes = [];
        try {
          var _kids = messagesEl.querySelectorAll('.ai-msg');
          for (var _ki2 = 0; _ki2 < _kids.length; _ki2++) {
            var _kn2 = _kids[_ki2];
            var _isLocal = _kn2.classList.contains('generating')
              || (_kn2._msgRef && _localPending.indexOf(_kn2._msgRef) >= 0);
            if (!_isLocal) continue;
            _localNodes.push(_kn2);
            if (_kn2.parentNode) _kn2.parentNode.removeChild(_kn2);
          }
        } catch (eDetach) {}

        S.messages = msgs.concat(_localPending);
        messagesEl.innerHTML = '';
        // The prior DOM is discarded below, so its card-id dedupe map must be
        // discarded too or restored cards would be incorrectly suppressed.
        messagesEl.__xtjAiCardIds = {};
        var frag = document.createDocumentFragment();
        var _historyNodes = [];
        msgs.forEach(function(m,index) {
          var _historyNode = historyTurn(m,messagesEl,index,S.messages.length);
          _historyNodes.push(_historyNode);
          frag.appendChild(_historyNode);
        });
        messagesEl.appendChild(frag);
        renderAiHistoryCards(messagesEl, msgs, _historyNodes, []);
        // 历史渲染完再把本地未同步的轮次放回末尾（节点原样复用，流式写入不中断）
        for (var _li = 0; _li < _localNodes.length; _li++) {
          try { messagesEl.appendChild(_localNodes[_li]); } catch (eReappend) {}
        }
        if (!S.messages.length && !_localNodes.length) appendEmptyState(messagesEl);
        S.autoScrollPinned = true;
        scrollToBottom(messagesEl, true);
        var restoredReader=aiReading(messagesEl,false);if(restoredReader&&!_localNodes.length)restoredReader.restore().then(function(restored){if(restored)S.autoScrollPinned=false;});
        if(S._updateContextCapacity)S._updateContextCapacity();
        try {
          setAiHistoryCache(S.conversationId, S.messages);
        } catch (e) {}
      } else {
        // 加载更早历史：DOM 前置 + 同步 S.messages（避免内存历史与 DOM 不一致）
        if (msgs.length) S.messages = msgs.concat(S.messages);
        // ★ 2026-09-29（审计 M9「历史分页滚动锚点用 scrollHeight 差值，加载完跳位」）：
        //   现象：上翻加载更早消息后，视口没有停在原来那条消息上，而是跳几十像素；
        //   连续翻页时跳动累积，接近"历史加载后内容乱跳"。
        //   根因：原代码 `oldScroll = scrollHeight` 再 `scrollTop = scrollHeight - oldScroll`
        //   算出来的其实是"新增高度 Δ"，等价于假设加载前 scrollTop === 0；但触发条件
        //   是 `scrollTop < 60`（见 bindAiChatScroll 的分页判断），真实 scrollTop 可能
        //   是 0~59，误差最多 59px。
        //   修法：额外记住加载前的 scrollTop，插入后设 scrollTop = oldScrollTop + Δ。
        var oldScroll = messagesEl.scrollHeight;
        var oldScrollTop = messagesEl.scrollTop;
        var _existingFirstNode = messagesEl.firstChild;
        var frag = document.createDocumentFragment();
        var _historyNodes = [];
        for (var mi = 0; mi < msgs.length; mi++) {
          var node = historyTurn(msgs[mi],messagesEl,mi,S.messages.length);
          _historyNodes.push(node);
          frag.appendChild(node);
        }
        messagesEl.insertBefore(frag, _existingFirstNode);
        // ★ D-H3：超 500 条时剪最旧的节点与消息（本页新节点不剪；须在下方
        //   rAF 锚点回调前同步完成，Δ 已含剪掉的高度，视口不跳）。
        pruneAiHistory(messagesEl, _historyNodes);
        renderAiHistoryCards(messagesEl, msgs, _historyNodes, msgs.map(function() { return _existingFirstNode; }));
        // 同步先把滚动位置锚定到旧消息，避免 finally 读到未更新的 scrollTop < 60 引发连续自触发分页。
        try {
          var syncDelta = messagesEl.scrollHeight - oldScroll;
          if (syncDelta > 0) messagesEl.scrollTop = oldScrollTop + syncDelta;
        } catch (eSyncScroll) {}
        try {
          requestAnimationFrame(function() {
            // ★ 2026-09-29（审计 M9，接上方注释）：Δ 是"新增内容高度"，
            //   锚点 = 加载前的 scrollTop + Δ，才能停在原来那条消息上。
            var delta = messagesEl.scrollHeight - oldScroll;
            messagesEl.scrollTop = oldScrollTop + delta;
          });
        } catch (e2) {}
      }
    } finally {
      try { syncStudyUi(); } catch (eStudySync) {}
      if (requestId === S.historyRequestId) {
        S.loading = false;
        S.loadingMore = false;
        if (S.historyController === loadController) S.historyController = null;
        if (!before && messagesEl) messagesEl.removeAttribute('aria-busy');
        // ★ A-L1：补拉一页。两种情形：① 上翻时正在加载，滚动处理记了
        //   _historyPagePending，消费后补拉一次；② 分页加载完成时仍在顶部
        //   且 hasMore、本页确实返回了新内容，自动续拉一页。锚点回调会把
        //   scrollTop 抬到旧位置+新增高度，链条自然停止，不会一次拉全量；
        //   要求 msgs.length>0 保证每次续拉都有进展，失败/空页不空转。
        var _pagePending = S._historyPagePending;
        S._historyPagePending = false;
        if (before && messagesEl && messagesEl.offsetParent && !S.showingHistory
            && messagesEl.scrollTop < 60 && S.hasMore && S.oldestCursor
            && (_pagePending || (typeof msgs !== 'undefined' && msgs && msgs.length))) {
          loadHistory(messagesEl, S.oldestCursor);
        }
      }
    }
  }

  // 获取会话列表（普通聊天只显示普通会话，深入研究会话分开管理）
  // ★ 2026-12-02：会话列表持久化缓存。关闭面板时内存 S.conversations 会被清空，
  //   旧实现每次重开都要走完整网络链路才能显示列表，弱网/冷启动时用户盯着
  //   「暂无聊天记录」以为卡死，也点不到任何会话。这里按账号隔离缓存一份，
  //   点击「历史对话」瞬间先渲染缓存，网络刷新降级为后台静默行为。
  var AI_CONV_LIST_CACHE_KEY = 'xtj_ai_conv_list_cache_v1';
  function readConversationListCache() {
    try {
      var raw = scopedStorageGet(AI_CONV_LIST_CACHE_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (!parsed || !Array.isArray(parsed.conversations)) return null;
      // scopedStorage 已按账号隔离，再校验 owner/epoch 防止重登后串出旧账号列表
      if (parsed.owner !== (window.currentUser || '')) return null;
      if (parsed.epoch !== readAiAuthEpoch()) return null;
      return {
        conversations: parsed.conversations,
        hasMore: parsed.hasMore === true,
        cursor: parsed.cursor || null,
        savedAt: Number(parsed.savedAt) || 0
      };
    } catch (_) { return null; }
  }
  function writeConversationListCache() {
    try {
      scopedStorageSet(AI_CONV_LIST_CACHE_KEY, JSON.stringify({
        conversations: (S.conversations || []).slice(0, 300),
        hasMore: !!S.conversationHasMore,
        cursor: S.conversationCursor || null,
        owner: window.currentUser || '',
        epoch: readAiAuthEpoch(),
        savedAt: Date.now()
      }));
    } catch (_) {}
  }
  function hydrateConversationsFromCache() {
    if (S.conversations && S.conversations.length) return true;
    var cached = readConversationListCache();
    if (!cached || !cached.conversations.length) return false;
    S.conversations = cached.conversations;
    S.conversationHasMore = cached.hasMore;
    S.conversationCursor = cached.cursor;
    // 缓存只用于立即渲染，绝不冒充「新鲜」——后台仍会静默刷新
    S._conversationsFreshUntil = 0;
    return true;
  }
  function invalidateConversationListCache() {
    S._conversationsFreshUntil = 0;
    // 内存列表变化（新建/删除会话）后同步刷新持久化缓存，
    // 避免下次打开面板先从旧缓存里冒出已删除/过时的会话
    writeConversationListCache();
  }
  // 后台静默刷新会话列表：不禁用按钮、不改文案、不阻塞任何点击。
  // 首屏由缓存渲染；刷新回来仅在当前列表可见时重绘，并自动续拉更早会话。
  function refreshConversationsInBackground(force) {
    if (S._historyBusy) return;
    if (!force && S._conversationsFreshUntil && Date.now() < S._conversationsFreshUntil && S.conversations && S.conversations.length) return;
    S._historyBusy = true;
    var life = S.lifecycleId, owner = window.currentUser || '', epoch = readAiAuthEpoch();
    function alive() { return life === S.lifecycleId && owner === (window.currentUser || '') && epoch === readAiAuthEpoch(); }
    function repaint() {
      if (!alive() || !conversationListShown() || !S.conversationsEl) return;
      if (S.conversationsEl._xtjConvFingerprint === conversationListFingerprint()) return;
      if (S._convListPointerDown) {
        S._convListPendingRepaint = true;
        return;
      }
      renderConversationListStyled(S.conversationsEl);
    }
    var extraPages = 0;
    function step(append) {
      return fetchConversations(append).then(function(loaded) {
        if (!alive()) return;
        if (loaded) repaint();
        // 「立马全部显示」：第一页到达后后台逐页补齐更早会话，用户全程可点
        if (loaded && !append && S.conversationHasMore && S.conversationCursor && extraPages < 5) {
          extraPages += 1;
          return step(true);
        }
      });
    }
    step(false).catch(function() {
      if (!alive() || !conversationListShown() || !S.conversationsEl) return;
      // 仅当完全没有可显示的会话时才给失败重试入口，不打扰正常浏览
      if (S.conversations.length) return;
      renderConversationListStyled(S.conversationsEl);
      var retryHistory = el('button', { type: 'button', class: 'ai-history-retry', text: '加载失败，点击重试' });
      retryHistory.onclick = function() {
        if (retryHistory.parentNode) retryHistory.parentNode.removeChild(retryHistory);
        refreshConversationsInBackground(true);
      };
      S.conversationsEl.insertBefore(retryHistory, S.conversationsEl.firstChild);
    }).then(function() { S._historyBusy = false; });
  }

  async function fetchConversations(append) {
    var seq = ++S.conversationRequestId, life = S.lifecycleId;
    var owner = window.currentUser || '', epoch = readAiAuthEpoch();
    function current() { return seq === S.conversationRequestId && life === S.lifecycleId && owner === (window.currentUser || '') && epoch === readAiAuthEpoch(); }
    try {
      var path = '/chat/conversations?limit=50&mode=normal';
      if (append && S.conversationCursor) path += '&before=' + encodeURIComponent(S.conversationCursor);
      var r = await apiRequest('GET', path, null, { timeoutMs: 15000 });
      if (!current()) return false;
      if (!r || !r.ok || !r.data || !Array.isArray(r.data.conversations)) throw new Error('历史会话加载失败');
      var prior = append ? S.conversations || [] : [];
      S.conversations = prior.concat(r.data.conversations.filter(function(row) {
        return !prior.some(function(old) { return old.conversation_id === row.conversation_id; });
      }));
      S.conversationHasMore = r.data.has_more === true;
      S.conversationCursor = r.data.next_cursor || null;
      // ★ 2026-12-02：会话标题只是增强信息，绝不能阻塞主列表渲染。
      //   旧实现 await 这个次要请求（最长 10s）：主列表 RPC 早已返回，界面
      //   却仍停在「暂无聊天记录」。改为后台刷新，回来后只就地更新标题文本，
      //   不整页重建（避免动画重播 / 用户点击瞬间 DOM 被替换导致点不中）。
      var ids = r.data.conversations.map(function(row) { return row.conversation_id; });
      refreshConversationMetadata(ids, current).then(function() {
        if (!current() || !conversationListShown() || !S.conversationsEl) return;
        try {
          var nodes = S.conversationsEl.querySelectorAll('.ai-conv-item');
          Array.prototype.forEach.call(nodes, function(node) {
            var cid = node.getAttribute('data-conv-id');
            var titleEl = node.querySelector('.ai-conv-title');
            if (!cid || !titleEl || ids.indexOf(cid) < 0) return;
            var override = getConversationTitleOverride(cid);
            if (override) titleEl.textContent = override;
          });
        } catch (eTitleSync) {}
      }).catch(function() {});
      if (!append && S.conversations.length) S._conversationsFreshUntil = Date.now() + 60000;
      if (S.conversations.length) writeConversationListCache();
      return true;
    } catch (error) {
      if (!current()) return false;
      throw error;
    }
  }

  var conversationMetadata = new Map(), conversationTitleDrafts = new Map(), historyExports = new Set();
  async function refreshConversationMetadata(ids,current) {
    if(!ids.length)return;
    try { var result=await apiRequest('POST','/chat/metadata/read',{conversation_ids:ids},{timeoutMs:10000,background:true});
      if(!current()||!result.ok||!result.data||!Array.isArray(result.data.records))return;
      ids.forEach(function(id){conversationMetadata.set(id,{title:'',revision:0});});
      result.data.records.forEach(function(record){if(ids.indexOf(record.conversation_id)>=0)conversationMetadata.set(record.conversation_id,record);});
    } catch(_) {}
  }
  // Account metadata is authoritative; legacy device titles remain a fallback
  // until the user next edits them and synchronizes the explicit change.
  function getConversationTitleOverride(cid, legacyTitles) {
    if (!cid) return '';
    var record=conversationMetadata.get(cid);if(record&&record.revision>0)return record.title||'';
    // ★ 性能：调用方可传入一次性解析好的本地标题表，避免列表渲染时每条会话都
    //   重新 JSON.parse 一遍不断增大的 localStorage 映射（O(n) 次 parse → O(1) 次）。
    try { var m = legacyTitles || JSON.parse(scopedStorageGet('xtj_ai_conv_titles') || '{}'); return m[cid] || ''; } catch (e) { return ''; }
  }
  function setConversationTitleOverride(cid, title) {
    if (!cid) return;
    try {
      var m = JSON.parse(scopedStorageGet('xtj_ai_conv_titles') || '{}');
      var clean = String(title || '').trim();
      if (clean) m[cid] = clean.slice(0, 80); else delete m[cid];
      scopedStorageSet('xtj_ai_conv_titles', JSON.stringify(m));
    } catch (e) {}
  }
  async function renameConversation(cid) {
    if (!cid) return;
    var identity=customModelIdentity(),life=S.lifecycleId;
    function current(){return customModelIdentityCurrent(identity)&&life===S.lifecycleId;}
    if(!conversationMetadata.has(cid))await refreshConversationMetadata([cid],current);
    if(!current())return;
    if(!conversationMetadata.has(cid)){notify('暂时无法读取账号标题，请稍后重试');return;}
    var next = await askText('重命名会话', '输入会话名称（最多 80 字，留空恢复默认；保存到当前账号）', conversationTitleDrafts.has(cid)?conversationTitleDrafts.get(cid):getConversationTitleOverride(cid)||'', 80);
    if (!current()) return;
    if (next === null) return;
    next=next.trim();if(next.length>80){notify('会话名称最多 80 字');return;}conversationTitleDrafts.set(cid,next);
    var revision=conversationMetadata.get(cid).revision;
    try{var result=await apiRequest('POST','/chat/metadata',{conversation_id:cid,title:next,revision:revision});if(!current())return;
      if(!result.ok){if(result.status===409)await refreshConversationMetadata([cid],current);throw Error(result.data&&result.data.error||result.error||'标题未同步，请稍后重试');}
      conversationMetadata.set(cid,result.data.record);conversationTitleDrafts.delete(cid);setConversationTitleOverride(cid,next);
      if(S.conversationsEl)renderConversationListStyled(S.conversationsEl);notify('会话标题已同步');
    }catch(error){if(current())notify(error.message+'；输入已暂留在当前页面');}
  }
  async function exportSavedHistory(cid,bookmarks,button,filters) {
    var features=assistantFeatures();if(!features||!features.downloadHistory||button&&button.disabled)return;
    var identity=customModelIdentity(),life=S.lifecycleId,controller=new AbortController();historyExports.add(controller);if(button)button.disabled=true;
    function current(){return customModelIdentityCurrent(identity)&&life===S.lifecycleId&&!controller.signal.aborted;}
    try{var count=await features.downloadHistory({conversationId:cid,bookmarks:bookmarks,filters:filters||{},request:apiRequest,current:current,signal:controller.signal});if(current())notify('已导出 '+count+' 条已保存消息');}
    catch(error){if(current()&&error.name!=='AbortError')notify(error.message);}
    finally{historyExports.delete(controller);if(button&&button.isConnected&&customModelIdentityCurrent(identity)&&life===S.lifecycleId)button.disabled=false;}
  }

  function conversationListShown() {
    if (S.showingHistory) return true;
    var list = S.conversationsEl;
    if (!list || !list.isConnected || list.closest('.ai-conv-page-shell')) return false;
    try {
      var style = window.getComputedStyle(list);
      return style.display !== 'none' && style.visibility !== 'hidden' && list.getClientRects().length > 0;
    } catch (eShown) { return false; }
  }

  function conversationListFingerprint() {
    var list = Array.isArray(S.conversations) ? S.conversations : [];
    var parts = [S.conversationId || '', S.conversationHasMore ? '1' : '0', String(list.length)];
    for (var i = 0; i < list.length; i++) {
      var c = list[i];
      if (!c) continue;
      parts.push(String(c.conversation_id || '') + ':' + String(c.updated_at || c.created_at || '') + ':' + String(c.title || '') + ':' + String(c.message_count || '') + ':' + String(c.last_message || '').slice(0, 24));
    }
    return parts.join('|');
  }

  function renderConversationListStyled(container) {
    if (!container._xtjPtrGuard) {
      container._xtjPtrGuard = true;
      var clearPtr = function() {
        if (!S._convListPointerDown) return;
        S._convListPointerDown = false;
        if (S._convListPendingRepaint) {
          S._convListPendingRepaint = false;
          setTimeout(function() {
            if (conversationListShown() && S.conversationsEl === container && container._xtjConvFingerprint !== conversationListFingerprint()) {
              renderConversationListStyled(container);
            }
          }, 0);
        }
      };
      container.addEventListener('pointerdown', function() { S._convListPointerDown = true; }, true);
      container.addEventListener('pointerup', clearPtr, true);
      container.addEventListener('pointercancel', clearPtr, true);
      container.addEventListener('pointerleave', clearPtr, true);
    }
    container._xtjConvFingerprint = conversationListFingerprint();
    container.innerHTML = '';
    var listBar = el('div', { class: 'ai-conv-list-bar' });
    listBar.appendChild(el('strong', { text: '历史会话' }));
    var listClose = el('button', { type: 'button', class: 'ai-conv-list-close', 'aria-label': '关闭历史会话', text: '关闭' });
    listClose.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      hideConversationListPage();
      var histBtnNow = document.querySelector('.ai-chat-hist-btn');
      var newBtnNow = document.querySelector('.ai-chat-new-btn');
      if (histBtnNow) syncAiHeaderButtons(histBtnNow, newBtnNow);
    });
    listBar.appendChild(listClose);
    container.appendChild(listBar);
    if (!S.conversations.length) {
      container.appendChild(el('div', { class: 'ai-no-history', text: '暂无聊天记录' }));
      return;
    }
    var groups = {};
    var ordered = [];
    // ★ 性能：本地标题表只解析一次，供下方每条会话复用（原实现每条会话解析两次）。
    var legacyTitles = null;
    try { legacyTitles = JSON.parse(scopedStorageGet('xtj_ai_conv_titles') || '{}'); } catch (eTitles) { legacyTitles = {}; }
    S.conversations.forEach(function(conv) {
      var key = getConversationGroupLabel(conv.updated_at || conv.created_at || '');
      if (!groups[key]) {
        groups[key] = [];
        ordered.push(key);
      }
      groups[key].push(conv);
    });
    ordered.forEach(function(groupLabel) {
      var section = el('section', { class: 'ai-conv-group' });
      var studyConvIdSet = readStudyConvIds();
      section.appendChild(el('div', { class: 'ai-conv-group-title', text: groupLabel }));
      (groups[groupLabel] || []).forEach(function(conv) {
        var item = el('div', {
          class: 'ai-conv-item' + (conv.conversation_id === S.conversationId ? ' active' : ''),
          'data-conv-id': conv.conversation_id
        });
        var convTitle = getConversationTitleOverride(conv.conversation_id, legacyTitles) || conv.title || '新对话';
        var openBtn = el('button', {
          type: 'button', class: 'ai-conv-open',
          'aria-label': '打开对话：' + convTitle
        });
        item.appendChild(openBtn);
        var convTitleEl = el('div', { class: 'ai-conv-title', text: convTitle });
        if (studyConvIdSet.indexOf(conv.conversation_id) >= 0) { item.classList.add('is-study'); convTitleEl.appendChild(el('span', { class: 'ai-conv-study-tag', text: '学习' })); }
        item.appendChild(convTitleEl);
        item.appendChild(el('div', { class: 'ai-conv-time', text: conv.updated_at ? fmtTime(conv.updated_at) : '' }));
        item.appendChild(el('div', { class: 'ai-conv-preview', text: getConversationPreview(conv) }));
        var meta = el('div', { class: 'ai-conv-meta' });
        meta.appendChild(el('span', { class: 'ai-conv-count', text: getConversationCountText(conv) }));
        // ★ 新增：重命名按钮
        var renameBtn = el('button', { type: 'button', class: 'ai-conv-rename', title: '重命名此对话', 'aria-label': '重命名对话' }, '✎');
        (function(cid) {
          renameBtn.addEventListener('click', function(ev) {
            ev.stopPropagation();
            renameConversation(cid);
          });
        })(conv.conversation_id);
        meta.appendChild(renameBtn);
        var exportBtn=el('button',{type:'button',class:'ai-conv-export','aria-label':'导出此对话 Markdown',text:'导出'});
        exportBtn.addEventListener('click',function(event){event.stopPropagation();exportSavedHistory(conv.conversation_id,false,exportBtn);});meta.appendChild(exportBtn);
        // 删除按钮
        var delBtn = el('button', { type: 'button', class: 'ai-conv-del', title: '删除此对话', 'aria-label': '删除对话' }, '×');
        (function(cid, elRef) {
          delBtn.addEventListener('click', async function(ev) {
            ev.stopPropagation();
            if (!(await askConfirm('删除对话', '确定删除此对话吗？删除后不可恢复。', '删除'))) return;
            deleteConversation(cid, elRef);
          });
        })(conv.conversation_id, item);
        meta.appendChild(delBtn);
        item.appendChild(meta);
        openBtn.addEventListener('click', function() {
          // ★ 2026-12-02：旧实现 `if (S.sending) return;` 静默吞掉点击——AI 回复中
          //   （或 sending 状态残留）用户反复点会话毫无反应，表现为「一直点不进去」。
          //   switchConversation 已自带 abortCurrentRequest + _currentReqId 作废
          //   （S2 防旧流污染新会话），允许切换是安全的。
          var cid = item.getAttribute('data-conv-id');
          switchConversation(cid);
        });
        section.appendChild(item);
      });
      container.appendChild(section);
    });
    if (S.conversationHasMore && S.conversationCursor) {
      var more = el('button', { type: 'button', class: 'ai-conv-more', text: '加载更早会话', style: 'width:100%;padding:12px;margin-top:8px;' });
      more.addEventListener('click', async function() {
        more.disabled = true;
        try { if (await fetchConversations(true)) renderConversationListStyled(container); }
        catch (_) { if (more.isConnected) { more.disabled = false; more.textContent = '加载失败，点击重试'; } }
        finally { if (more.isConnected) more.disabled = false; }
      });
      container.appendChild(more);
    }
  }

  async function deleteConversation(cid, itemEl) {
    if (!cid || S._newChatBusy || S.deletingConversations.has(cid) || (S.sending && cid === S.conversationId)) return;
    var deletions = S.deletingConversations;
    deletions.add(cid);
    var deleteLife = S.lifecycleId, deleteOwner = window.currentUser || '', deleteEpoch = readAiAuthEpoch();
    function currentDelete() { return deleteLife === S.lifecycleId && deleteOwner === (window.currentUser || '') && deleteEpoch === readAiAuthEpoch(); }
    try {
      var r = await apiRequest('POST', '/chat/delete', { conversation_id: cid });
      if (!currentDelete()) return;
      if (r && r.ok) {
        S.conversationRequestId += 1;
        conversationMetadata.delete(cid);conversationTitleDrafts.delete(cid);setConversationTitleOverride(cid,'');
        try { setStudyConv(cid, false); } catch (_) {}
        clearAiConversationHistoryCache(cid, 'normal');
        if (S._forgetAiComposerDraft) S._forgetAiComposerDraft(cid);
        if (itemEl && itemEl.parentElement) itemEl.remove();
        // 从 S.conversations 中移除
        S.conversations = (S.conversations || []).filter(function(c) { return c.conversation_id !== cid; });
        // 如果删除的是当前对话，重置
        if (cid === S.conversationId) {
          if (S._voiceConversation) S._voiceConversation.setEnabled(false);
          if (S._aiChatFilesCleanup) S._aiChatFilesCleanup();
          abortCurrentRequest('chat'); S.historyRequestId += 1; S._currentReqId = null;
          // ★ 修复（P1 历史永久 loading）：自增 historyRequestId 会让在途 loadHistory 的
          //   finally 因 requestId 不匹配而跳过复位，S.loading/loadingMore 就永久为 true，
          //   之后 loadHistory 一律早退 → 历史空白。作废请求的同时必须复位这两个标志。
          S.loading = false;
          S.loadingMore = false;
          S._pendingLocalMsgs = [];
          S.conversationId = null;
          S.messages = [];
          S.oldestCursor = null;
          S.hasMore = false;
          if (S.messagesEl) S.messagesEl.innerHTML = '';
          if (S._updateContextCapacity) S._updateContextCapacity();
          setAiRootState('ai-empty');
          // ★ 修复：同步清除本地记录的上次会话 id，避免刷新后
          // 用已软删除的旧会话继续发消息（写入被删会话）
          if (typeof writeConvId === 'function') { try { writeConvId(null); } catch (_) {} }
        }
        if (S.conversationsEl) renderConversationListStyled(S.conversationsEl);
        showConversationList();
      } else {
        if (currentDelete()) notify('删除失败');
      }
    } catch (e) {
      if (currentDelete()) notify('删除失败');
    } finally { deletions.delete(cid); }
  }

  async function switchConversation(cid) {
    if (!cid) return;
    if (S._voiceConversation) S._voiceConversation.setEnabled(false);
    // ★ 2026-09-24（课题③）：从历史二级页选中会话后，立即收起浮层回到聊天区，
    //   并给出"正在打开"反馈，避免用户以为点击无效。
    var _histBtn = document.querySelector('.ai-chat-hist-btn');
    var _newBtn = document.querySelector('.ai-chat-new-btn');
    hideConversationListPage();
    if (_histBtn) syncAiHeaderButtons(_histBtn, _newBtn);
    if (cid === S.conversationId && S.messages.length > 0) return;
    if (S._switchAiComposerDraft) S._switchAiComposerDraft(cid);
    if (S._aiChatFilesCleanup) S._aiChatFilesCleanup();
    abortCurrentRequest('chat');
    // ★ 2026-12-02：旧流已中断，复位 sending。否则 loadHistory 里绘制缓存/骨架
    //   的分支都要求 `!S.sending`，会整段跳过 → 切进会话后聊天区一片空白。
    S.sending = false;
    // ★★ 2026-09-29（审计 S2「切会话后旧流仍继续收尾，污染新会话」）：
    //   现象：A 会话 AI 还在输出时切到 B，B 里会莫名多出一条 A 的 AI 回复，
    //   并被写进 B 的本地缓存（下次打开 B 还能看到"别人的回答"）；若 A 流还没
    //   收到正文，则反过来把 B 刚加载出来的最后一条用户消息连同气泡删掉。
    //   根因：这里只调 abortCurrentRequest()，既没有作废 S._currentReqId，
    //   也没有标记旧流已收尾。旧流 catch 里 `S._currentReqId !== reqId` 判定
    //   仍然通过，于是继续 finishAiMessage → push 到**新会话**的 S.messages + 写缓存。
    //   修法：切会话时把 _currentReqId 置空，旧流所有收尾路径（含 finishAiMessage）
    //   都会因"我不再是当前请求"而短路；同时作废本轮的本地待同步消息引用。
    S._currentReqId = null;
    S._interruptChat = null;
    S._pendingLocalMsgs = [];
    removeHistoryUnavailableBanner(S.messagesEl);
    
    S.historyRequestId += 1;
    S.loading = false;
    S.loadingMore = false;
    S.conversationId = cid;
    writeConvId(cid);
    syncStudyUi();
    S.messages = [];
    if (S._updateContextCapacity) S._updateContextCapacity();
    S.oldestCursor = null;
    S.hasMore = false;
    if (S.messagesEl) {
      S.messagesEl.innerHTML = '';
      removeHistoryUnavailableBanner(S.messagesEl);
      // ★ 2026-12-02：点击会话后先用本地历史缓存立即呈现，不等网络。
      //   loadHistory 内部也会画缓存，但依赖 !S.sending 与 __xtjCachePainted
      //   标记；这里显式画一次保证「点即见」，网络返回后再整体校准。
      var switchCache = null;
      try { switchCache = getAiHistoryCache(cid); } catch (eSwitchCache) {}
      if (switchCache && Array.isArray(switchCache.messages) && switchCache.messages.length) {
        paintCachedHistory(S.messagesEl, switchCache.messages);
      } else {
        S.messagesEl.appendChild(buildHistoryLoadingState());
      }
    }
    showChatMessages();
    if (S.messagesEl) {
      S.loading = false;
      S.loadingMore = false;
      // ★ 不 await：切换会话立即完成，历史在后台补齐，用户可马上输入/操作；
      //   避免放宽后的超时 + 静默重试把「进入会话」卡在长等待上。
      loadHistory(S.messagesEl, null).catch(function() {});
    }
  }
  
function showChatMessages() {
    if (S.conversationsEl) {
      S.conversationsEl.style.display = 'none';
      S.conversationsEl.classList.remove('is-open');
    }
    // ★ 2026-09-24 修复（课题③「返回后历史仍显示在页面上」）：
    //   旧实现只切 display，未清理二级页状态与视觉残留，返回后历史列表仍可见。
    closeConversationListPage();
    if (S.messagesEl) S.messagesEl.style.display = '';
    var infoBar = document.getElementById('aiChatHistoryInfo');
    if (infoBar) infoBar.style.display = 'none';
    var inputBar = document.getElementById('aiChatInputBar');
    if (inputBar) inputBar.style.display = '';
    S.showingHistory = false;
    var root = getAiRoot();
    if (root) root.classList.remove('showing-history');
  }

  // ★ 2026-09-24（课题③）：历史对话改为「独立二级信息页」——
  //   以浮层卡片形式展示（非全屏覆盖），带滑入/滑出过渡动画，
  //   可点击关闭按钮或直接选中某个历史会话返回聊天区。
  function ensureConversationPageShell() {
    var root = getAiRoot();
    if (!root || !S.conversationsEl) return null;
    var shell = root.querySelector('.ai-conv-page-shell');
    if (shell) return shell;
    shell = el('div', { class: 'ai-conv-page-shell', role: 'dialog', 'aria-modal': 'false', 'aria-label': '历史会话' });
    var card = el('div', { class: 'ai-conv-page-card' });
    var head = el('div', { class: 'ai-conv-page-head' });
    head.appendChild(el('div', { class: 'ai-conv-page-title', text: '历史会话' }));
    var closeBtn = el('button', { type: 'button', class: 'ai-conv-page-close', 'aria-label': '关闭历史会话' }, '×');
    closeBtn.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      var histBtnNow = document.querySelector('.ai-chat-hist-btn');
      var newBtnNow = document.querySelector('.ai-chat-new-btn');
      hideConversationListPage();
      if (histBtnNow) syncAiHeaderButtons(histBtnNow, newBtnNow);
    });
    shell.addEventListener('keydown', function(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      hideConversationListPage();
      var historyButton = root.querySelector('.ai-chat-hist-btn');
      if (historyButton) syncAiHeaderButtons(historyButton, root.querySelector('.ai-chat-new-btn'));
    });
    head.appendChild(closeBtn);
    card.appendChild(head);
    // ★ Phase-3 左侧抽屉：点击遮罩关闭 + 快捷入口（新对话 / 后台任务）
    shell.addEventListener('click', function(ev) {
      if (ev.target !== shell) return;
      var histBtnNow = document.querySelector('.ai-chat-hist-btn');
      var newBtnNow = document.querySelector('.ai-chat-new-btn');
      hideConversationListPage();
      if (histBtnNow) syncAiHeaderButtons(histBtnNow, newBtnNow);
    });
    var drawerNav = el('div', { class: 'ai-drawer-quick-nav' });
    var drawerNewBtn = el('button', { type: 'button', class: 'ai-drawer-nav-btn' });
    drawerNewBtn.innerHTML = '<span class="ai-drawer-nav-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg></span><span>新对话</span>';
    drawerNewBtn.addEventListener('click', function() {
      hideConversationListPage();
      var nb = root.querySelector('.ai-chat-new-btn');
      if (nb) nb.click();
    });
    var drawerTaskBtn = el('button', { type: 'button', class: 'ai-drawer-nav-btn' });
    drawerTaskBtn.innerHTML = '<span class="ai-drawer-nav-ico" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.2l2.4 2.4 4.6-4.8"/></svg></span><span>后台任务</span><span class="ai-drawer-nav-badge">定时任务</span>';
    drawerTaskBtn.addEventListener('click', function() {
      hideConversationListPage();
      var autoRow = root.querySelector('#aiPlusPanelShell [data-action="automation"]');
      if (autoRow) autoRow.click();
    });
    drawerNav.appendChild(drawerNewBtn);
    drawerNav.appendChild(drawerTaskBtn);
    card.appendChild(drawerNav);
    // 把会话列表与提示栏移入浮层卡片（保留原引用，逻辑不变）
    var infoBar = document.getElementById('aiChatHistoryInfo');
    if (infoBar) card.appendChild(infoBar);
    var features=assistantFeatures();
    if(features&&features.createHistoryPanel){
      var identity=customModelIdentity(),life=S.lifecycleId;
      var history=features.createHistoryPanel({list:S.conversationsEl,request:apiRequest,renderMarkdown:renderMarkdown,
        current:function(){return customModelIdentityCurrent(identity)&&life===S.lifecycleId&&S.showingHistory;},
        open:function(item){hideConversationListPage();window.__xtjAiAgent.openConversation(item.conversation_id,item.chat_mode);},
        exportBookmarks:function(button,filters){exportSavedHistory(null,true,button,filters);},exportConversation:function(item,button,filters){exportSavedHistory(item.conversation_id,false,button,filters);}});
      shell._historyFeatures=history;card.appendChild(history.root);
    }
    card.appendChild(S.conversationsEl);
    var drawerFoot = el('div', { class: 'ai-drawer-footer' });
    drawerFoot.innerHTML = '<span class="ai-drawer-av" id="aiDrawerAv">我</span><div class="ai-drawer-acct"><div class="ai-drawer-name" id="aiDrawerName">我的账号</div><div class="ai-drawer-plan" id="aiDrawerPlan">Free 套餐</div></div>';
    card.appendChild(drawerFoot);
    shell.appendChild(card);
    root.appendChild(shell);
    return shell;
  }

  function openConversationListPage() {
    var inputBar = document.getElementById('aiChatInputBar');
    var infoBar = document.getElementById('aiChatHistoryInfo');
    if (infoBar) infoBar.style.display = '';
    if (S.conversationsEl) {
      S.conversationsEl.hidden = false;
      S.conversationsEl.style.display = '';
      renderConversationListStyled(S.conversationsEl);
    }
    var shell = ensureConversationPageShell();
    if (shell) {
      var uname = readUserName() || '游客';
      var avEl = shell.querySelector('#aiDrawerAv');
      var nmEl = shell.querySelector('#aiDrawerName');
      var plEl = shell.querySelector('#aiDrawerPlan');
      if (avEl) avEl.textContent = uname.slice(0, 1);
      if (nmEl) nmEl.textContent = uname;
      if (plEl) plEl.textContent = (S.quota && S.quota.is_pro) ? 'Pro 套餐' : 'Free 套餐';
    }
    if(shell&&shell._historyFeatures)shell._historyFeatures.reset();
    if (shell && shell.__closeTimer) { clearTimeout(shell.__closeTimer); shell.__closeTimer = null; }
    if (shell) { shell.classList.remove('is-leaving'); shell.inert = false; shell.removeAttribute('aria-hidden'); }
    S.showingHistory = true;
    var root = getAiRoot();
    if (root) root.classList.add('showing-history');
    // 下一帧加 is-open 触发滑入动画（保证 transition 生效）
    if (shell) {
      requestAnimationFrame(function() {
        requestAnimationFrame(function() {
          if (!shell.isConnected || !S.showingHistory || shell.classList.contains('is-leaving')) return;
          shell.classList.add('is-open');
          var focus = shell.querySelector('.ai-conv-page-close');
          if (focus) focus.focus({ preventScroll: true });
        });
      });
    }
  }

  // 关闭二级浮层（带滑出动画），但不改变聊天区可见性 —— 供 showChatMessages 复用
  function closeConversationListPage() {
    var root = getAiRoot();
    var shell = root ? root.querySelector('.ai-conv-page-shell') : null;
    if (!shell) return;
    if(shell._historyFeatures)shell._historyFeatures.cancel();
    historyExports.forEach(function(controller){controller.abort();});historyExports.clear();
    if (shell.__closeTimer) clearTimeout(shell.__closeTimer);
    shell.inert = true; shell.setAttribute('aria-hidden', 'true');
    var focus = root.querySelector('.ai-chat-hist-btn');
    if (shell.contains(document.activeElement) && focus) focus.focus({ preventScroll: true });
    shell.classList.remove('is-open');
    shell.classList.add('is-leaving');
    shell.__closeTimer = setTimeout(function() {
      shell.__closeTimer = null;
      // 动画结束后把会话列表与提示栏移回 root（保持 DOM 引用稳定，避免后续逻辑找不到节点）
      try {
        if (S.conversationsEl && shell.contains(S.conversationsEl)) {
          S.conversationsEl.style.display = 'none';
          root.appendChild(S.conversationsEl);
        }
        var infoBar = shell.querySelector('#aiChatHistoryInfo');
        if (infoBar) { infoBar.style.display = 'none'; root.appendChild(infoBar); }
        if (shell.parentNode) shell.parentNode.removeChild(shell);
      } catch (eShell) {}
    }, prefersReducedMotion() ? 0 : 260);
  }

  // 返回聊天区（供页面内"返回"入口调用）
  function hideConversationListPage() {
    closeConversationListPage();
    if (S.messagesEl) S.messagesEl.style.display = '';
    var inputBar = document.getElementById('aiChatInputBar');
    if (inputBar) inputBar.style.display = '';
    S.showingHistory = false;
    var root = getAiRoot();
    if (root) root.classList.remove('showing-history');
  }

  function showConversationList() {
    openConversationListPage();
  }

  // ===================== 学习模式（顶栏「学习」入口） =====================
  // 学习模式是聊天页的一种对话：它用同一条发送链路（图片、文档、工具、记忆照常可用），
  // 只是每次请求多带一个 study 对象，服务端据此追加学习答疑的系统提示词（render-api/ai-study.js）。
  // 哪些对话属于学习对话、学习资料填了什么，都按账号存在本机。
  var STUDY_PROFILE_KEY = 'xtj_ai_study_profile';
  var STUDY_CONVS_KEY = 'xtj_ai_study_convs';
  var AI_STUDY_ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4 2.5 9 12 14l9.5-5L12 4Z"/><path d="M6.5 11.2V16c0 1.4 2.5 2.8 5.5 2.8s5.5-1.4 5.5-2.8v-4.8"/><path d="M21.5 9v5.5"/></svg>';
  var STUDY_EXAMS = [['', '未设置'], ['ielts', '雅思'], ['cet4', '英语四级'], ['cet6', '英语六级'], ['toefl', '托福'], ['kaoyan', '考研英语'], ['general', '日常英语'], ['other', '其他']];
  var STUDY_STYLES = [['detailed', '详细讲解'], ['concise', '简洁直接'], ['guided', '先提示，再给答案']];
  var STUDY_STARTER_ICONS = {"photo": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 8.5A2.5 2.5 0 0 1 6.5 6h1.6l1.2-1.8h5.4L15.9 6h1.6A2.5 2.5 0 0 1 20 8.5v8A2.5 2.5 0 0 1 17.5 19h-11A2.5 2.5 0 0 1 4 16.500Z\"/><circle cx=\"12\" cy=\"12.5\" r=\"3.2\"/></svg>", "grammar": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 5h14M5 5v14M9.5 9.500h5M9.5 13h7M9.5 16.500h4\"/></svg>", "vocab": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M5 4.500h9.500A3.5 3.5 0 0 1 18 8v11.500H8.500A3.5 3.5 0 0 1 5 16Z\"/><path d=\"M9 9h5M9 12.500h3\"/></svg>", "sentence": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 7h16M4 12h10M4 17h13\"/><path d=\"m17 10 3 2-3 2\"/></svg>", "words": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"4\" y=\"4\" width=\"16\" height=\"16\" rx=\"3\"/><path d=\"M8 9h8M8 12.500h8M8 16h5\"/></svg>", "writing": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M16.5 4.500a2.1 2.1 0 0 1 3 3L8 19l-4 1 1-4Z\"/><path d=\"M14.5 6.500l3 3\"/></svg>", "translate": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M4 6h8M8 4v2M6 6c0 3 2 5.5 5 6.500M10 6c0 3-2 5.5-5 6.5\"/><path d=\"m13 20 3.5-8 3.5 8M14.3 17.500h4.4\"/></svg>", "speak": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><path d=\"M12 4a3 3 0 0 1 3 3v4a3 3 0 0 1-6 0V7a3 3 0 0 1 3-3Z\"/><path d=\"M6.5 11a5.5 5.5 0 0 0 11 0M12 16.500V20\"/></svg>", "quiz": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><circle cx=\"12\" cy=\"12\" r=\"8\"/><path d=\"M9.8 9.800a2.3 2.3 0 1 1 3.2 2.100c-.7.3-1 .8-1 1.600M12 16.300v.2\"/></svg>", "plan": "<svg viewBox=\"0 0 24 24\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.7\" stroke-linecap=\"round\" stroke-linejoin=\"round\" aria-hidden=\"true\"><rect x=\"4\" y=\"5.5\" width=\"16\" height=\"14.5\" rx=\"2.5\"/><path d=\"M4 10h16M8.5 3.500v4M15.5 3.500v4M8.5 14l2 2 4-4\"/></svg>"};
  var STUDY_STARTERS = [
    { key: 'photo', label: '拍照答疑', hint: '拍题讲思路' },
    { key: 'words', label: '单词短文', hint: '单词变阅读题' },
    { key: 'grammar', label: '讲语法', hint: '规则与例句', text: '请讲解这个语法点：' },
    { key: 'vocab', label: '查单词', hint: '用法与辨析', text: '请讲解这个单词/短语的用法：' },
    { key: 'sentence', label: '长难句', hint: '拆句翻译', text: '请分析并翻译这个句子：\n' },
    { key: 'writing', label: '批改作文', hint: '点评估分', text: '请批改我的作文并估分。\n题目：\n我的作文：\n' },
    { key: 'translate', label: '翻译练习', hint: '中译英批改', text: '请按我的水平出 5 句中译英练习，我翻译完你再逐句批改。' },
    { key: 'speak', label: '口语陪练', hint: '话题问答', text: '我们来练口语：请按我备考的考试出一个话题，一次只问一个问题，我回答后你先纠正再问下一个。' },
    { key: 'quiz', label: '出题练习', hint: '按进度出题', text: '请按我当前的教材进度出 5 道练习题，我做完再对答案。' },
    { key: 'plan', label: '学习计划', hint: '排每天任务', text: '请根据我的备考目标和目前进度，帮我排一份接下来两周的学习计划，每天不超过 1 小时。' }
  ];
  // 学习回复下方的固定快捷操作：点一下把这句话放进输入框，可以改完再发。
  var STUDY_QUICK_ACTIONS = [
    { key: 'simpler', label: '讲简单点', text: '上面这段我没完全看懂，请用更简单的话再讲一遍，多举一个例子。' },
    { key: 'similar', label: '出类似题', text: '请再出 3 道同类型的题让我练习，我做完再给答案。' },
    { key: 'wordlist', label: '整理单词表', text: '请把上面内容里值得记的单词和短语整理成表格：单词、音标、词性、中文意思、例句。' }
  ];
  function studyClean(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function readStudyProfile() {
    var raw = null;
    try { raw = JSON.parse(scopedStorageGet(STUDY_PROFILE_KEY) || 'null'); } catch (e) { raw = null; }
    if (!raw || typeof raw !== 'object') raw = {};
    var exam = String(raw.exam || '');
    if (!STUDY_EXAMS.some(function(row) { return row[0] === exam; })) exam = '';
    var style = String(raw.style || 'detailed');
    if (!STUDY_STYLES.some(function(row) { return row[0] === style; })) style = 'detailed';
    return { exam: exam, exam_other: studyClean(raw.exam_other, 40), target: studyClean(raw.target, 40), textbook: studyClean(raw.textbook, 80),
      unit: studyClean(raw.unit, 60), style: style, note: studyClean(raw.note, 300) };
  }
  function writeStudyProfile(profile) {
    scopedStorageSet(STUDY_PROFILE_KEY, JSON.stringify(profile || {}));
    studyChanged();
  }
  // ---- 跨设备同步：学习资料、学习对话编号、单词短文设置随账号的 AI 偏好保存（ai_prefs.study）。
  // 整份数据带一个修改时间，较新的一方覆盖较旧的一方。
  var STUDY_UPDATED_KEY = 'xtj_ai_study_updated';
  var STUDY_READING_KEY = 'xtj_ai_study_reading';
  var STUDY_READING_LEVELS = [['cet4', '四级'], ['cet6', '六级'], ['ielts', '雅思']];
  var studyPushTimer = null;
  function readStudyUpdatedAt() { return Number(scopedStorageGet(STUDY_UPDATED_KEY)) || 0; }
  function readStudyReading() {
    var raw = null;
    try { raw = JSON.parse(scopedStorageGet(STUDY_READING_KEY) || 'null'); } catch (e) { raw = null; }
    raw = raw && typeof raw === 'object' ? raw : {};
    var level = STUDY_READING_LEVELS.some(function(row) { return row[0] === raw.level; }) ? raw.level : '';
    if (!level) { var exam = readStudyProfile().exam; level = STUDY_READING_LEVELS.some(function(row) { return row[0] === exam; }) ? exam : 'cet4'; }
    return { level: level, count: [3, 5, 8, 10].indexOf(Number(raw.count)) >= 0 ? Number(raw.count) : 5 };
  }
  function writeStudyReading(value) {
    scopedStorageSet(STUDY_READING_KEY, JSON.stringify(value || {}));
    studyChanged();
  }
  function studySnapshot() {
    return { profile: readStudyProfile(), convs: readStudyConvIds(), reading: readStudyReading(), updated_at: readStudyUpdatedAt() };
  }
  function pushStudyPrefs() {
    if (!readUserName()) return;
    try { pushServerCustomModels([], loadDeletedModelUids(), { study: studySnapshot() }).catch(function() {}); } catch (e) {}
  }
  function studyChanged() {
    scopedStorageSet(STUDY_UPDATED_KEY, String(Date.now()));
    if (!readUserName()) return;
    if (studyPushTimer) clearTimeout(studyPushTimer);
    studyPushTimer = setTimeout(function() { studyPushTimer = null; pushStudyPrefs(); }, 600);
  }
  function applyServerStudyPrefs(remote, opts) {
    var localAt = readStudyUpdatedAt();
    var remoteAt = remote && typeof remote === 'object' ? Number(remote.updated_at) || 0 : 0;
    if (remoteAt > localAt) {
      scopedStorageSet(STUDY_PROFILE_KEY, JSON.stringify(remote.profile || {}));
      scopedStorageSet(STUDY_CONVS_KEY, JSON.stringify(Array.isArray(remote.convs) ? remote.convs.filter(function(id) { return typeof id === 'string' && id; }).slice(-300) : []));
      scopedStorageSet(STUDY_READING_KEY, JSON.stringify(remote.reading || {}));
      scopedStorageSet(STUDY_UPDATED_KEY, String(remoteAt));
      redrawStudyEmptyState();
      syncStudyUi();
    } else if (localAt > remoteAt && !studyPushTimer) {
      if (opts && opts.deferPush) {
        studyPushTimer = setTimeout(function() { studyPushTimer = null; pushStudyPrefs(); }, 600);
      } else {
        pushStudyPrefs();
      }
    }
  }
  function readStudyConvIds() {
    try {
      var list = JSON.parse(scopedStorageGet(STUDY_CONVS_KEY) || '[]');
      return Array.isArray(list) ? list.filter(function(id) { return typeof id === 'string' && id; }) : [];
    } catch (e) { return []; }
  }
  function setStudyConv(cid, on) {
    if (!cid) { S._studyNoConv = !!on; return; }
    var list = readStudyConvIds().filter(function(id) { return id !== cid; });
    var had = readStudyConvIds().indexOf(cid) >= 0;
    if (on) list.push(cid);
    scopedStorageSet(STUDY_CONVS_KEY, JSON.stringify(list.slice(-300)));
    if (had !== !!on) studyChanged();
  }
  function studyActive() {
    if (!S.conversationId) return S._studyNoConv === true;
    return readStudyConvIds().indexOf(S.conversationId) >= 0;
  }
  // 随请求发送的学习资料；不在学习对话里时返回 undefined（JSON 里不会出现这个字段）。
  function studyRequestPayload() {
    if (!studyActive()) return undefined;
    var p = readStudyProfile();
    return { exam: p.exam === 'other' ? '' : p.exam, exam_other: p.exam === 'other' ? p.exam_other : '', target: p.target, textbook: p.textbook, unit: p.unit, style: p.style, note: p.note };
  }
  function studyProfileSummary(p) {
    var parts = [];
    var examLabel = '';
    STUDY_EXAMS.forEach(function(row) { if (row[0] === p.exam && row[0]) examLabel = row[1]; });
    if (p.exam === 'other') examLabel = p.exam_other;
    if (examLabel) parts.push(examLabel + (p.target ? '（目标 ' + p.target + '）' : ''));
    if (p.textbook) parts.push(p.textbook);
    if (p.unit) parts.push(p.unit);
    return parts.join(' · ');
  }
  function syncStudyUi() {
    var root = getAiRoot();
    if (!root) return;
    var on = studyActive();
    root.classList.toggle('ai-study-mode', on);
    var btn = document.getElementById('aiStudyToggle');
    if (btn) {
      btn.classList.toggle('on', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      btn.title = on ? '退出学习模式' : '学习模式 - 拍照答疑、语法讲解、作文批改';
    }
    var title = root.querySelector('.ai-chat-header-title b');
    if (title) title.textContent = on ? '学习' : '小猫';
    var inp = document.getElementById('aiChatMsgInput');
    if (inp) inp.placeholder = on ? '输入题目或拍照' : '问' + AI_DISPLAY_NAME;
  }
  function studyConversationIsBlank() {
    return !S.sending && !S.loading && !(S.messages && S.messages.length) && !!S.messagesEl &&
      !S.messagesEl.querySelector('.ai-msg, .ai-history-loading, .ai-history-unavailable');
  }
  function redrawStudyEmptyState() {
    if (!S.messagesEl || !studyConversationIsBlank()) return;
    S.messagesEl.innerHTML = '';
    appendEmptyState(S.messagesEl);
  }
  // 进入/退出学习模式。当前对话还是空的就原地切换；已经聊过就新开一段对话（旧对话保留在历史里）。
  function setStudyMode(on) {
    if (S._newChatBusy) { notify('正在创建新对话…'); return; }
    if (conversationListShown()) hideConversationListPage();
    if (studyConversationIsBlank()) {
      setStudyConv(S.conversationId, on);
      redrawStudyEmptyState();
      syncStudyUi();
      if (on && !studyProfileSummary(readStudyProfile())) openStudyProfileSheet();
      return;
    }
    S._studyIntent = on ? 'enter' : 'exit';
    var newBtn = document.querySelector('#aiChatRoot .ai-chat-new-btn');
    if (newBtn) newBtn.click();
    else S._studyIntent = null;
  }
  // 「新对话」创建完成后调用：学习模式里新开的对话仍是学习对话。
  function takeStudyIntent() {
    var keep = S._studyIntent ? S._studyIntent === 'enter' : studyActive();
    S._studyIntent = null;
    return keep;
  }
  function applyStudyToNewConversation(keep) {
    setStudyConv(S.conversationId, keep);
    if (!S.conversationId) S._studyNoConv = keep;
    redrawStudyEmptyState();
    syncStudyUi();
  }
  function fillStudyInput(text) {
    var inp = document.getElementById('aiChatMsgInput');
    if (!inp) return;
    inp.value = text;
    try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (eInput) {}
    try { inp.focus(); inp.setSelectionRange(inp.value.length, inp.value.length); } catch (eFocus) {}
  }
  function openStudyImagePicker() {
    var picker = document.getElementById('aiChatFileInp');
    if (!picker) return;
    try { picker.setAttribute('accept', 'image/*'); picker.click(); } finally { setTimeout(function() { picker.removeAttribute('accept'); }, 1000); }
  }
  // 单词短文：选难度和题数，然后上传单词图片（或自己输入单词），提示语自动写好。
  function openStudyWordsSheet() {
    var root = getAiRoot();
    if (!root) return;
    closeStudyProfileSheet();
    var reading = readStudyReading();
    var sheet = el('div', { class: 'ai-study-sheet', id: 'aiStudySheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'aiStudySheetTitle' });
    sheet._opener = document.activeElement;
    var panel = el('div', { class: 'ai-study-sheet-panel' });
    panel.appendChild(el('h3', { id: 'aiStudySheetTitle', class: 'ai-study-sheet-title', text: '单词短文' }));
    panel.appendChild(el('p', { class: 'ai-study-sheet-tip', text: '上传背过的单词截图或照片，我把里面的单词全部提取出来，写成一篇自然的阅读短文并出题。生成后可以在回复下方导出 PDF。' }));
    function choice(labelText, rows, value, name) {
      var row = el('div', { class: 'ai-study-field', role: 'radiogroup', 'aria-label': labelText });
      row.appendChild(el('span', { text: labelText }));
      var group = el('div', { class: 'ai-study-choices' });
      rows.forEach(function(item) {
        var btn = el('button', { type: 'button', class: 'ai-study-choice', role: 'radio', 'data-study-choice': name, 'data-value': String(item[0]), 'aria-checked': String(item[0]) === String(value) ? 'true' : 'false', text: item[1] });
        btn.addEventListener('click', function(ev) {
          ev.preventDefault();
          Array.prototype.forEach.call(group.children, function(node) { node.setAttribute('aria-checked', node === btn ? 'true' : 'false'); });
        });
        group.appendChild(btn);
      });
      row.appendChild(group);
      panel.appendChild(row);
      return function() { var on = group.querySelector('[aria-checked="true"]'); return on ? on.getAttribute('data-value') : String(value); };
    }
    var level = choice('难度', STUDY_READING_LEVELS, reading.level, 'level');
    var count = choice('题目数量', [[3, '3 道'], [5, '5 道'], [8, '8 道'], [10, '10 道']], reading.count, 'count');
    function commit(withImage) {
      var picked = { level: level(), count: Number(count()) };
      writeStudyReading(picked);
      var label = '';
      STUDY_READING_LEVELS.forEach(function(row) { if (row[0] === picked.level) label = row[1]; });
      closeStudyProfileSheet();
      if (withImage) {
        fillStudyInput('请提取图片里的所有单词，用它们写一篇' + label + '难度的阅读短文，并出 ' + picked.count + ' 道阅读理解题。');
        openStudyImagePicker();
      } else {
        fillStudyInput('请用下面这些单词写一篇' + label + '难度的阅读短文，并出 ' + picked.count + ' 道阅读理解题。\n单词：');
      }
    }
    var actions = el('div', { class: 'ai-study-sheet-actions ai-study-sheet-actions--stack' });
    var upload = el('button', { type: 'button', class: 'ai-study-sheet-save', 'data-study-words': 'image', text: '上传单词图片' });
    var typed = el('button', { type: 'button', class: 'ai-study-sheet-cancel', 'data-study-words': 'text', text: '我自己输入单词' });
    var cancel = el('button', { type: 'button', class: 'ai-study-sheet-cancel ai-study-sheet-dismiss', text: '取消' });
    upload.addEventListener('click', function(ev) { ev.preventDefault(); commit(true); });
    typed.addEventListener('click', function(ev) { ev.preventDefault(); commit(false); });
    cancel.addEventListener('click', function(ev) { ev.preventDefault(); closeStudyProfileSheet(); });
    actions.appendChild(upload); actions.appendChild(typed); actions.appendChild(cancel);
    panel.appendChild(actions);
    sheet.addEventListener('click', function(ev) { if (ev.target === sheet) closeStudyProfileSheet(); });
    sheet.addEventListener('keydown', function(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); closeStudyProfileSheet(); } });
    sheet.appendChild(panel);
    root.appendChild(sheet);
    try { upload.focus({ preventScroll: true }); } catch (eFocus) {}
  }
  // 学习对话里的回复可以导出 PDF（复用研究报告的导出接口）。
  function addStudyExportAction(row, content) {
    if (!row || row.querySelector('.ai-msg-act-study-pdf')) return;
    var button = el('button', { type: 'button', class: 'ai-msg-act ai-msg-act-study-pdf', 'aria-label': '把这条回复导出为 PDF', text: '导出 PDF' });
    var identity = customModelIdentity();
    button.addEventListener('click', async function(event) {
      event.preventDefault(); event.stopPropagation();
      if (button.disabled) return;
      // ★ 2026-11-14（用户要求）：限时开放窗口内游客也能导出 PDF。
      //   服务端已改用 guestAiAuth（窗口外自动回落登录鉴权），前端不再提前拦截。
      var text = String(typeof content === 'function' ? content() : content || '').trim();
      if (!text) { notify('这条回复还没有内容'); return; }
      button.disabled = true; button.textContent = '正在导出…';
      try {
        var day = new Date();
        var title = '学习笔记 ' + day.getFullYear() + '-' + String(day.getMonth() + 1).padStart(2, '0') + '-' + String(day.getDate()).padStart(2, '0');
        var result = await apiRequest('POST', '/research/export', { format: 'pdf', layout: 'study', title: title, answer: text, sources: [] }, { timeoutMs: 50000 });
        if (!customModelIdentityCurrent(identity)) return;
        if (!result.ok || !result.data || !result.data.file) throw Error(describeError(result, '导出失败，请稍后重试'));
        var link = document.createElement('a');
        link.href = result.data.file.data_url; link.download = result.data.file.filename;
        document.body.appendChild(link); link.click(); link.remove();
        notify('已导出 PDF');
      } catch (error) {
        if (customModelIdentityCurrent(identity)) notify(error && error.message || '导出失败，请稍后重试');
      } finally {
        if (button.isConnected) { button.disabled = false; button.textContent = '导出 PDF'; }
      }
    });
    row.appendChild(button);
  }
  function addStudyQuickActions(footer) {
    if (!footer || footer.querySelector('.ai-study-quick')) return;
    var host = S.messagesEl;
    if (host) Array.prototype.forEach.call(host.querySelectorAll('.ai-study-quick'), function(old) { old.remove(); });
    var row = el('span', { class: 'ai-study-quick', role: 'group', 'aria-label': '学习快捷操作' });
    STUDY_QUICK_ACTIONS.forEach(function(item) {
      var btn = el('button', { type: 'button', class: 'ai-msg-act ai-study-quick-btn', 'data-study-quick': item.key, text: item.label });
      btn.addEventListener('click', function(ev) { ev.preventDefault(); ev.stopPropagation(); fillStudyInput(item.text); });
      row.appendChild(btn);
    });
    footer.appendChild(row);
  }
  function buildStudyLanding() {
    var profile = readStudyProfile();
    var summary = studyProfileSummary(profile);
    var wrap = el('div', { class: 'ai-chat-empty ai-study-landing' });
    var badge = el('div', { class: 'ai-study-landing-icon', 'aria-hidden': 'true' });
    badge.innerHTML = AI_STUDY_ICON;
    wrap.appendChild(badge);
    wrap.appendChild(el('div', { class: 'ai-chat-empty-title', text: '学习答疑' }));
    wrap.appendChild(el('div', { class: 'ai-chat-empty-tip', text: '拍下题目或直接提问，我按「考点 → 思路 → 答案」讲给你。' }));
    var card = el('button', { type: 'button', class: 'ai-study-profile-card', 'aria-label': '设置学习资料' });
    var cardCopy = el('span', { class: 'ai-study-profile-copy' });
    cardCopy.appendChild(el('span', { class: 'ai-study-profile-label', text: summary ? '我的学习' : '还没有设置学习目标' }));
    cardCopy.appendChild(el('span', { class: 'ai-study-profile-value', text: summary || '告诉我你在备考什么、用哪本教材，讲解会更贴合' }));
    card.appendChild(cardCopy);
    card.appendChild(el('span', { class: 'ai-study-profile-edit', text: summary ? '修改' : '去设置' }));
    card.addEventListener('click', function(ev) { ev.preventDefault(); openStudyProfileSheet(); });
    wrap.appendChild(card);
    var chips = el('div', { class: 'ai-study-starters', role: 'group', 'aria-label': '学习快捷入口' });
    STUDY_STARTERS.forEach(function(item) {
      var chip = el('button', { type: 'button', class: 'ai-study-starter', 'data-study-starter': item.key });
      var chipIcon = el('span', { class: 'ai-study-starter-icon', 'aria-hidden': 'true' });
      chipIcon.innerHTML = STUDY_STARTER_ICONS[item.key] || '';
      var chipCopy = el('span', { class: 'ai-study-starter-copy' });
      chipCopy.appendChild(el('b', { text: item.label }));
      chipCopy.appendChild(el('small', { text: item.hint }));
      chip.appendChild(chipIcon); chip.appendChild(chipCopy);
      chip.style.setProperty('--study-i', String(chips.children.length));
      chip.addEventListener('click', function(ev) {
        ev.preventDefault();
        if (item.key === 'photo') {
          var draft = document.getElementById('aiChatMsgInput');
          if (draft && !String(draft.value || '').trim()) fillStudyInput('请解答图片里的题目。');
          openStudyImagePicker();
          return;
        }
        if (item.key === 'words') { openStudyWordsSheet(); return; }
        fillStudyInput(item.text);
      });
      chips.appendChild(chip);
    });
    wrap.appendChild(chips);
    var leave = el('button', { type: 'button', class: 'ai-study-leave', text: '退出学习模式' });
    leave.addEventListener('click', function(ev) { ev.preventDefault(); setStudyMode(false); });
    wrap.appendChild(leave);
    return wrap;
  }
  function closeStudyProfileSheet() {
    var sheet = document.getElementById('aiStudySheet');
    if (!sheet) return;
    var opener = sheet._opener;
    // 先把 id 让出来（新表单可以马上打开），旧表单播完收起动画再移除。
    sheet.removeAttribute('id');
    sheet.inert = true;
    sheet.classList.add('is-leaving');
    setTimeout(function() { try { sheet.remove(); } catch (e) {} }, prefersReducedMotion() ? 0 : 200);
    try { if (opener && opener.isConnected) opener.focus({ preventScroll: true }); } catch (eFocus) {}
  }
  function openStudyProfileSheet() {
    var root = getAiRoot();
    if (!root) return;
    closeStudyProfileSheet();
    var p = readStudyProfile();
    var sheet = el('div', { class: 'ai-study-sheet', id: 'aiStudySheet', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'aiStudySheetTitle' });
    sheet._opener = document.activeElement;
    var panel = el('form', { class: 'ai-study-sheet-panel', novalidate: '' });
    panel.appendChild(el('h3', { id: 'aiStudySheetTitle', class: 'ai-study-sheet-title', text: '我的学习资料' }));
    panel.appendChild(el('p', { class: 'ai-study-sheet-tip', text: '每次在学习模式里提问都会自动带上，不用重复说明。登录后会跟随账号同步到其他设备。' }));
    function field(labelText, control) {
      var row = el('label', { class: 'ai-study-field' });
      row.appendChild(el('span', { text: labelText }));
      row.appendChild(control);
      panel.appendChild(row);
      return control;
    }
    function select(rows, value) {
      var node = el('select', {});
      rows.forEach(function(row) { var opt = el('option', { value: row[0], text: row[1] }); if (row[0] === value) opt.selected = true; node.appendChild(opt); });
      return node;
    }
    var exam = field('备考目标', select(STUDY_EXAMS, p.exam));
    var examOther = field('其他考试名称', el('input', { type: 'text', maxlength: '40', value: p.exam_other, placeholder: '例如：PET、专四' }));
    var target = field('目标分数', el('input', { type: 'text', maxlength: '40', value: p.target, placeholder: '例如：雅思 6.5、四级 500' }));
    var textbook = field('教材', el('input', { type: 'text', maxlength: '80', value: p.textbook, placeholder: '例如：剑桥雅思初级教程（新东方）' }));
    var unit = field('学到哪里', el('input', { type: 'text', maxlength: '60', value: p.unit, placeholder: '例如：第 1 单元 语法' }));
    var style = field('讲解方式', select(STUDY_STYLES, p.style));
    var note = el('textarea', { maxlength: '300', rows: '3', placeholder: '例如：基础比较弱，语法术语请用大白话解释' });
    note.value = p.note;
    field('补充说明', note);
    function syncOther() { examOther.parentNode.hidden = exam.value !== 'other'; }
    exam.addEventListener('change', syncOther); syncOther();
    var actions = el('div', { class: 'ai-study-sheet-actions' });
    var cancel = el('button', { type: 'button', class: 'ai-study-sheet-cancel', text: '取消' });
    var save = el('button', { type: 'submit', class: 'ai-study-sheet-save', text: '保存' });
    actions.appendChild(cancel); actions.appendChild(save);
    panel.appendChild(actions);
    cancel.addEventListener('click', function(ev) { ev.preventDefault(); closeStudyProfileSheet(); });
    sheet.addEventListener('click', function(ev) { if (ev.target === sheet) closeStudyProfileSheet(); });
    sheet.addEventListener('keydown', function(ev) { if (ev.key === 'Escape') { ev.stopPropagation(); closeStudyProfileSheet(); } });
    panel.addEventListener('submit', function(ev) {
      ev.preventDefault();
      writeStudyProfile({ exam: exam.value, exam_other: studyClean(examOther.value, 40), target: studyClean(target.value, 40), textbook: studyClean(textbook.value, 80),
        unit: studyClean(unit.value, 60), style: style.value, note: studyClean(note.value, 300) });
      closeStudyProfileSheet();
      redrawStudyEmptyState();
      notify('学习资料已保存');
    });
    sheet.appendChild(panel);
    root.appendChild(sheet);
    try { exam.focus({ preventScroll: true }); } catch (eFocus) {}
  }

  function renderAiRoot() {
    var old = document.getElementById('aiChatRoot');
    if (old) {
      if (typeof S._closeMoreMenu === 'function') { try { S._closeMoreMenu(false); } catch (eOldMore) {} }
      if (S.statusTimer) { try { clearInterval(S.statusTimer); } catch (e) {} S.statusTimer = null; }
      try { old.remove(); } catch (e) {}
    }

    var root = el('div', { id: 'aiChatRoot', class: 'ai-chat-root ai-idle' + (S._dockMode ? ' ai-chat-dock' : '') });

    var header = el('div', { class: 'ai-chat-header' });
    // ★ dock 模式：作为移动端 dock 中间 tab 打开（等同首页），无需额外返回按钮，
    //   底部 dock 即导航，可切换到其它板块；其它入口（上下文菜单/桌面）保留返回。
    {
      var backBtn = el('button', { type: 'button', class: 'ai-chat-back', 'aria-label': '返回', text: '‹' });
      backBtn.addEventListener('click', function(ev) {
        ev.preventDefault();
        ev.stopPropagation();
        closeAiChat();
      });
      header.appendChild(backBtn);
    }
    // Title block: line-art cat + name (replaces the old row of text pills as the header's anchor).
    var headerTitle = el('div', { class: 'ai-chat-header-title' });
    var headerCat = el('span', { class: 'ai-chat-header-cat', 'aria-hidden': 'true' });
    headerCat.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M5 9.2V5.6c0-.5.6-.8 1-.4l2.7 2.4a8.2 8.2 0 0 1 6.6 0L18 5.2c.4-.4 1-.1 1 .4v3.6c.7 1.1 1 2.3 1 3.6 0 4-3.6 6.6-8 6.6s-8-2.6-8-6.6c0-1.3.3-2.5 1-3.6Z"/><path d="M9.2 13.4h.01M14.8 13.4h.01" stroke-width="2.4"/><path d="M10.6 16.2c.9.6 1.9.6 2.8 0"/></svg>';
    headerTitle.appendChild(headerCat);
    headerTitle.appendChild(el('b', { text: '小猫' }));
    header.appendChild(headerTitle);

    // ★ 2026-09-23 移除头部「头像 + 小猫/在线」：按维护者要求只保留功能入口
    //   （返回、深入研究、Code、历史、新建/删除等），不再显示头像与在线状态。
    //   对应的 applyConfigToUI/updateAiStatus 里对 #aiChatHeaderAvatar / Name / Status
    //   的调用都带 if (el) 守卫，元素不存在时自动跳过，无需改动其它逻辑。

    // 学习模式入口（在「深入研究」左边）
    var studyBtn = el('button', {
      type: 'button',
      class: 'ai-study-toggle',
      'aria-label': '学习模式',
      'aria-pressed': 'false',
      title: '学习模式 - 拍照答疑、语法讲解、作文批改',
      id: 'aiStudyToggle'
    });
    var studyIcon = el('span', { class: 'ai-study-icon' });
    studyIcon.innerHTML = AI_STUDY_ICON;
    studyBtn.appendChild(studyIcon);
    studyBtn.appendChild(el('span', { class: 'ai-study-label', text: '学习' }));
    studyBtn.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      setStudyMode(!studyActive());
    });
    header.appendChild(studyBtn);

    // 深入研究?toggle 按钮
    var deepThinkBtn = el('button', {
      type: 'button',
      class: 'ai-deep-think-toggle' + (S.deepThink ? ' on' : ''),
      'aria-label': '深入研究模式',
      title: '深入研究模式 - AI 会先做更深入的分析再回答',
      id: 'aiDeepThinkToggle'
    });
    var dtIcon = el('span', { class: 'ai-deep-think-icon' });
    dtIcon.innerHTML = AI_THINK_ICON;
    deepThinkBtn.appendChild(dtIcon);
    deepThinkBtn.appendChild(el('span', { class: 'ai-deep-think-label', text: '深入研究' }));
    deepThinkBtn.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      toggleDeepThink();
    });
    header.appendChild(deepThinkBtn);

    // 历史会话按钮
    var histBtn = el('button', {
      type: 'button', class: 'ai-chat-hist-btn', 'aria-label': '历史会话',
      title: '历史会话'
    }, '历史对话');
    // ★ 2026-12-02（历史对话秒开）：旧实现点击后先 disabled + 「加载中」+ 空骨架，
    //   再串行等两次请求（主列表 15s + 标题 metadata 10s）才渲染列表，用户盯着
    //   「暂无聊天记录」以为卡死，且此时没有任何会话条目可点。现改为：
    //   ① 点击瞬间先渲染持久化缓存里的全部会话（完全不等网络）；
    //   ② 后台静默刷新并逐页补齐更早会话，全程不禁用按钮、不改变文案、不阻塞点击；
    //   ③ 只有连缓存都没有、且刷新确实失败时，才在列表里提供重试入口。
    histBtn.addEventListener('click', function() {
      if (!readUserName()) {
        notify('游客聊天不会保存记录，登录后可查看历史对话');
        return;
      }
      if (conversationListShown()) {
        hideConversationListPage();
        syncAiHeaderButtons(histBtn, newBtn);
        return;
      }
      hydrateConversationsFromCache();
      openConversationListPage();
      syncAiHeaderButtons(histBtn, newBtn);
      refreshConversationsInBackground(false);
    });
    header.appendChild(histBtn);




    // 删除当前对话按钮
    var delBtn = el('button', {
      type: 'button',
      class: 'ai-chat-del-btn',
      role: 'menuitem',
      'aria-label': '删除当前对话',
      title: '删除当前对话'
    });
    var delIcon = el('span', { class: 'ai-chat-more-icon', 'aria-hidden': 'true' });
    delIcon.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7h15M9.5 7V4.5h5V7M6.5 7l.8 12.5h9.4L17.5 7M10 11v5M14 11v5"/></svg>';
    delBtn.appendChild(delIcon);
    delBtn.appendChild(el('span', { class: 'ai-chat-more-label', text: '删除这段对话' }));
    delBtn.addEventListener('click', async function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (!readUserName()) {
        notify('游客聊天不会保存记录，无需删除');
        return;
      }
      if (!S.conversationId || S.sending || S._newChatBusy || S.deletingConversations.has(S.conversationId)) return;
      var deleteCid = S.conversationId, deleteLife = S.lifecycleId, deleteOwner = window.currentUser || '', deleteEpoch = readAiAuthEpoch();
      var deleteWasStudy = studyActive();
      var recreateSeq = 0;
      function currentDeleteOwner() { return deleteLife === S.lifecycleId && deleteOwner === (window.currentUser || '') && deleteEpoch === readAiAuthEpoch(); }
      function currentDelete() { return currentDeleteOwner() && (S.conversationId === deleteCid || !S.conversationId); }
      if (!(await askConfirm('删除对话', '确定删除当前对话吗？删除后不可恢复。', '删除'))) return;
      var deletions = S.deletingConversations;
      deletions.add(deleteCid);
      delBtn.disabled = true;
      try {
        var dr = await apiRequest('POST', '/chat/delete', { conversation_id: deleteCid });
        if (!currentDeleteOwner()) return;
        if (dr && dr.ok) {
          S.conversationRequestId += 1;
          S.conversations = (S.conversations || []).filter(function(row) { return row.conversation_id !== deleteCid; });
          invalidateConversationListCache();
          if (S._forgetAiComposerDraft) S._forgetAiComposerDraft(deleteCid);
          clearAiConversationHistoryCache(deleteCid, 'normal');
          if (!currentDelete()) return;
          abortCurrentRequest('chat'); S.historyRequestId += 1; S._currentReqId = null;
          // ★ 修复（P1 历史永久 loading）：自增 historyRequestId 会让在途 loadHistory 的
          //   finally 因 requestId 不匹配而跳过复位，S.loading/loadingMore 就永久为 true，
          //   之后 loadHistory 一律早退 → 历史空白。作废请求的同时必须复位这两个标志。
          S.loading = false;
          S.loadingMore = false;
          S._pendingLocalMsgs = [];
          writeConvId(null);
          if (S._aiChatFilesCleanup) S._aiChatFilesCleanup();
          S.messages = [];
          S.oldestCursor = null;
          S.hasMore = false;
          S.conversationId = null;
          if (S.messagesEl) S.messagesEl.innerHTML = '';
          if (S._updateContextCapacity) S._updateContextCapacity();
          setAiRootState('ai-empty');
          // 开启新对话
          recreateSeq = S._newChatRequestId = (S._newChatRequestId || 0) + 1;
          S._newChatBusy = true;
          var r2 = await apiRequest('POST', '/chat/new', null, { timeoutMs: 10000 });
          if (!currentDelete()) return;
          setStudyConv(deleteCid, false);
          if (r2 && r2.ok && r2.data && r2.data.conversation_id) {
            S.conversationId = r2.data.conversation_id;
            writeConvId(r2.data.conversation_id);
            // 删掉的是学习对话时，接着开的新对话仍是学习对话。
            if (deleteWasStudy) setStudyConv(r2.data.conversation_id, true);
            // 恢复 empty state（先清 loading 再追加）
            if (S.messagesEl) {
              S.messagesEl.innerHTML = '';
              if (typeof appendEmptyState === 'function') appendEmptyState(S.messagesEl);
            }
          } else {
            notify('对话已删除，新对话创建失败，请点击“新对话”重试');
            if (S.messagesEl) {
              S.messagesEl.innerHTML = '';
              if (typeof appendEmptyState === 'function') appendEmptyState(S.messagesEl);
            }
          }
        } else {
          if (currentDelete()) notify('删除失败');
        }
      } catch (e) {
        if (currentDelete()) notify(recreateSeq ? '对话已删除，新对话创建失败，请点击“新对话”重试' : '删除失败');
      } finally {
        if (recreateSeq && recreateSeq === S._newChatRequestId) S._newChatBusy = false;
        deletions.delete(deleteCid);
        delBtn.disabled = false;
      }
    });

    var newBtn = el('button', {
      type: 'button',
      class: 'ai-chat-new-btn',
      'aria-label': '新对话',
      title: '开始新对话（不删除历史）'
    }, '新对话');
    newBtn.addEventListener('click', async function(ev) {
      if (S._voiceConversation) S._voiceConversation.setEnabled(false);
      ev.preventDefault();
      ev.stopPropagation();
      var studyKeep = takeStudyIntent();
      // 回复进行中点「新对话」：像 ChatGPT / Claude 一样先停掉这条回复（已写出的部分保留在旧对话里），再新建。
      if (S.sending) interruptCurrentChat();
      // 访客没有服务端会话，直接在本地清空上下文与附件，不请求 /chat/new。
      if (!readUserName()) {
        abortCurrentRequest('chat');
        S.historyRequestId += 1;
        // ★ 修复：作废在途历史请求时必须同时复位加载标志（否则历史永久空白）。
        S.loading = false;
        S.loadingMore = false;
        S._pendingLocalMsgs = [];
        _aiChatFiles = []; _aiChatFileSelectionSeq++;
        S._aiChatFilesLoading = false;
        if (filePreview) { filePreview.style.display = 'none'; filePreview.innerHTML = ''; }
        if (fileInput) fileInput.value = '';
        S.conversationId = '';
        writeConvId('');
        invalidateConversationListCache();
        S.messages = [];
        if (S._updateContextCapacity) S._updateContextCapacity();
        S.oldestCursor = null;
        S.hasMore = false;
        if (S.messagesEl) {
          S.messagesEl.innerHTML = '';
          if (typeof appendEmptyState === 'function') appendEmptyState(S.messagesEl);
          else S.messagesEl.appendChild(buildEmptyState());
        }
        setAiRootState('ai-idle');
        applyStudyToNewConversation(studyKeep);
        notify('已开始新的游客对话');
        return;
      }
      // ★ 2026-09-24 修复（课题①「新对话点不动/有延迟」）：
      //   旧实现只有 S.sending 守卫，点击后要等 /chat/new 网络往返才有视觉变化，
      //   期间按钮无 loading 态、无并发锁，用户重复点击会并发创建多个会话。
      // 并发锁：已有一次创建在途时不再重复请求，但要告诉用户它还在进行，而不是点了没反应。
      if (S._newChatBusy) { notify('正在创建新对话…'); return; }
      // 当前已经是一段空的新对话：不再向服务器反复新建空对话（屏幕上也看不出变化），只提示并聚焦输入框。
      if (!S.loading && S.conversationId && !(S.messages && S.messages.length) && S.messagesEl &&
          !S.messagesEl.querySelector('.ai-msg, .ai-history-loading, .ai-history-unavailable') &&
          !(S.inputEl && String(S.inputEl.value || '').trim()) && !(_aiChatFiles && _aiChatFiles.length)) {
        notify('当前已经是新对话');
        try { if (S.inputEl) S.inputEl.focus(); } catch (eFocusNew) {}
        return;
      }
      S._newChatBusy = true;
      var createSeq = S._newChatRequestId = (S._newChatRequestId || 0) + 1;
      var createLifecycle = S.lifecycleId, createCid = S.conversationId;
      var createOwner = window.currentUser || '', createEpoch = readAiAuthEpoch();
      function currentCreate() { return createSeq === S._newChatRequestId && S.active && createLifecycle === S.lifecycleId &&
        createCid === S.conversationId && createOwner === (window.currentUser || '') && createEpoch === readAiAuthEpoch(); }
      // 顶栏是纯图标，文字看不见：用旋转的加载图标表示「创建中」，并且不禁用按钮，
      // 这样慢网时再点还能得到「正在创建」的提示，而不是毫无反应。
      newBtn.classList.add('is-busy');
      newBtn.setAttribute('aria-busy', 'true');
      try {
        var r = await apiRequest('POST', '/chat/new', null, { timeoutMs: 10000 });
        if (!currentCreate()) return;
        if (r && r.ok && r.data && r.data.conversation_id) {
          if (S._switchAiComposerDraft) S._switchAiComposerDraft(r.data.conversation_id);
          abortCurrentRequest('chat');
          S.historyRequestId += 1;
          // ★ 修复：作废在途历史请求时必须同时复位加载标志（否则历史永久空白）。
          S.loading = false;
          S.loadingMore = false;
          S._pendingLocalMsgs = [];
        // Pending attachments belong to the current conversation only.
        _aiChatFiles = []; _aiChatFileSelectionSeq++;
        S._aiChatFilesLoading = false;
        if (filePreview) { filePreview.style.display = 'none'; filePreview.innerHTML = ''; }
        if (fileInput) fileInput.value = '';

          S.conversationId = r.data.conversation_id;
          writeConvId(r.data.conversation_id);
          invalidateConversationListCache();
          S.messages = [];
          if (S._updateContextCapacity) S._updateContextCapacity();
          S.oldestCursor = null;
          S.hasMore = false;
          if (S.messagesEl) {
            S.messagesEl.innerHTML = '';
            appendEmptyState(S.messagesEl);
          }
          setAiRootState('ai-idle');
          applyStudyToNewConversation(studyKeep);
          // 若当前正停留在历史二级页，自动收起回到聊天区
          if (S.showingHistory) {
            hideConversationListPage();
            if (typeof histBtn !== 'undefined' && histBtn) syncAiHeaderButtons(histBtn, newBtn);
          }
          notify(studyKeep ? '已开始新的学习对话' : '已开始新对话，旧对话仍保留在历史中');
        } else if (r && r.error_code === 'timeout') {
          notify('网络较慢，创建新对话超时，请再点一次');
        } else {
          notify(describeError(r, '创建新对话失败'));
        }
      } catch (eNew) {
        if (currentCreate()) notify('创建新对话失败，请检查网络后重试');
      } finally {
        if (createSeq === S._newChatRequestId) S._newChatBusy = false;
        if (newBtn.isConnected) { newBtn.classList.remove('is-busy'); newBtn.removeAttribute('aria-busy'); }
      }
    });
    header.appendChild(newBtn);
    // 删除只留在「⋯」菜单里：顶栏不再放红色删除键，避免和「新对话」挤在一起误触。
    var moreBtn = el('button', {
      type: 'button', class: 'ai-chat-more-btn', 'aria-label': '更多操作', title: '更多',
      'aria-haspopup': 'menu', 'aria-expanded': 'false'
    });
    var moreMenu = el('div', { class: 'ai-chat-more-menu', role: 'menu', 'aria-label': '更多操作', hidden: 'hidden' });
    moreMenu.appendChild(delBtn);
    var moreAbort = null;
    function closeMoreMenu(restoreFocus) {
      if (moreAbort) { try { moreAbort.abort(); } catch (eMoreAbort) {} moreAbort = null; }
      moreMenu.hidden = true;
      moreBtn.setAttribute('aria-expanded', 'false');
      if (restoreFocus && moreBtn.isConnected) { try { moreBtn.focus(); } catch (eMoreFocus) {} }
    }
    S._closeMoreMenu = closeMoreMenu;
    function openMoreMenu() {
      moreMenu.style.top = (header.offsetTop + header.offsetHeight + 6) + 'px';
      moreMenu.hidden = false;
      moreBtn.setAttribute('aria-expanded', 'true');
      moreAbort = new AbortController();
      var sig = moreAbort.signal;
      document.addEventListener('pointerdown', function(pe) {
        if (!moreMenu.contains(pe.target) && !moreBtn.contains(pe.target)) closeMoreMenu(false);
      }, { signal: sig, capture: true });
      document.addEventListener('keydown', function(ke) {
        if (ke.key === 'Escape') { ke.stopPropagation(); closeMoreMenu(true); }
      }, { signal: sig, capture: true });
      try { delBtn.focus({ preventScroll: true }); } catch (eDelFocus) {}
    }
    moreBtn.addEventListener('click', function(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (moreMenu.hidden) openMoreMenu(); else closeMoreMenu(true);
    });
    delBtn.addEventListener('click', function() { closeMoreMenu(false); });
    header.appendChild(moreBtn);
    if (S.headerButtonsCleanup) {
      try { S.headerButtonsCleanup(); } catch (eCleanup) {}
    }
    S.headerButtonsCleanup = bindAiHeaderButtons(histBtn, newBtn);
    root.appendChild(header);
    // 菜单放在根容器而不是顶栏里：顶栏为窄屏横向滚动设了 overflow，会把向下弹出的菜单裁掉。
    root.appendChild(moreMenu);

    var messagesEl = el('div', { class: 'ai-chat-messages', id: 'aiChatMessagesArea' });
    var userReadingHistory=false,lastReadTop=0,lastReadHeight=0,touchReadY=null;
    function markReadingHistory(){userReadingHistory=true;S.autoScrollPinned=false;_aiUserPinnedUp=true;}
    // 点工具行里调用的内容（搜索词、福州天气、网页地址……）就能展开/收起这一步的数据，
    // 不必瞄准右边的小图标；键盘 Enter / 空格同样可用。
    function toggleToolRow(part) {
      var stepBody = part.closest && part.closest('.ai-tool-step-body');
      if (!stepBody) return false;
      var inline = stepBody.querySelector(':scope > .ai-tool-inline-result:not([hidden]) > button.ai-tool-result-card-title');
      if (inline) { inline.click(); return true; }
      var details = stepBody.querySelector(':scope > details.ai-tool-data-details.is-row-toggle');
      if (details) { details.open = !details.open; return true; }
      return false;
    }
    messagesEl.addEventListener('click', function(event) {
      var target = event.target;
      if (!target || !target.closest) return;
      var part = target.closest('.ai-tool-step-detail, .ai-tool-step-title');
      if (part) toggleToolRow(part);
    });
    // ★ B-02：Markdown 图片加载失败兜底。error 事件不冒泡，用捕获阶段在
    //   消息容器上统一接住；破图隐藏并换成一行文字提示，不留破图图标撑开
    //   气泡。内联 onerror 属性会被渲染器安全策略拦截，改用 JS 委托。
    messagesEl.addEventListener('error', function(event) {
      var t = event.target;
      if (!t || t.tagName !== 'IMG' || !t.closest || !t.closest('.ai-msg-bubble')) return;
      if (t.dataset && t.dataset.mdImgBroken) return;
      try { if (t.dataset) t.dataset.mdImgBroken = '1'; } catch (e) {}
      try { t.style.display = 'none'; } catch (eHide) {}
      var note = document.createElement('span');
      note.className = 'ai-md-img-broken-note';
      note.textContent = '图片加载失败' + (t.alt ? '：' + String(t.alt).slice(0, 40) : '');
      if (t.parentNode) t.parentNode.insertBefore(note, t.nextSibling);
    }, true);
    messagesEl.addEventListener('keydown', function(event) {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      var target = event.target;
      if (!target || !target.matches || !target.matches('.ai-tool-step-detail[role="button"], .ai-tool-step-title[role="button"]')) return;
      if (toggleToolRow(target)) event.preventDefault();
    });
    messagesEl.addEventListener('wheel',function(event){if(event.deltaY<0)markReadingHistory();},{passive:true});
    messagesEl.addEventListener('touchstart',function(event){touchReadY=event.touches[0]?event.touches[0].clientY:null;},{passive:true});
    messagesEl.addEventListener('touchmove',function(event){if(touchReadY!==null&&event.touches[0]&&event.touches[0].clientY>touchReadY+4)markReadingHistory();},{passive:true});
    messagesEl.addEventListener('keydown',function(event){if(['ArrowUp','PageUp','Home'].indexOf(event.key)>=0&&!/INPUT|TEXTAREA|SELECT/.test(event.target.tagName))markReadingHistory();});
    messagesEl.addEventListener('scroll', window.throttleRAF(function() {
      var _nearBottom = isNearBottom(messagesEl, 84);
      // Layout growth also emits scroll events. Only a real upward move at a
      // stable content height (or an explicit reading gesture) unpins a reply.
      if(messagesEl.scrollTop<lastReadTop-4&&Math.abs(messagesEl.scrollHeight-lastReadHeight)<2)userReadingHistory=true;
      lastReadTop=messagesEl.scrollTop;lastReadHeight=messagesEl.scrollHeight;
      // ★ 2026-09-11：区分"用户主动上翻看历史"与"程序触发的滚动校准"。
      //   工具事件（tool_calls/tool_result/card）会让容器高度突增，scroll 事件随之
      //   触发且此刻已不在底部 —— 若把它当成用户意图，工具进展就永远不会自动跟随。
      //   明确的阅读手势或内容高度稳定时向上移动才判定为主动上翻。
      if (_nearBottom) {
        S.autoScrollPinned = true;
        userReadingHistory = false;
        _aiUserPinnedUp = false;
        _aiAwayFromBottomCount = 0;
      } else if (userReadingHistory) {
        S.autoScrollPinned = false;
        _aiAwayFromBottomCount++;
        _aiUserPinnedUp = true;
      }
      // ★ 修复 M2：历史会话列表页（messagesEl display:none）或 hasMore 残留时
      // 不得触发历史分页加载，避免拼接错乱/误拉取。offsetParent 为 null 表示元素不可见。
      if (S.showingHistory || !messagesEl.offsetParent) return;
      // ★ A-L1：加载中收到新的上翻请求不再丢弃，记待处理标志等本页完成再补拉一次。
      if (messagesEl.scrollTop < 60 && S.hasMore && S.oldestCursor) {
        if (S.loading || S.loadingMore) S._historyPagePending = true;
        else loadHistory(messagesEl, S.oldestCursor);
      }
    }));
    root.appendChild(messagesEl);
    var newContent=el('button',{type:'button',class:'ai-new-content',text:'有新内容 ↓','aria-label':'查看最新回复'});newContent.hidden=true;root.appendChild(newContent);
    S._newContentPrompt=function(){if(messagesEl.isConnected&&!isNearBottom(messagesEl,100)&&!S.autoScrollPinned)newContent.hidden=false;};
    newContent.addEventListener('click',function(){S.autoScrollPinned=true;newContent.hidden=true;scrollToBottom(messagesEl,true);});messagesEl.addEventListener('scroll',function(){if(isNearBottom(messagesEl,100))newContent.hidden=true;},{passive:true});

    // 历史会话提示栏
    var histInfo = el('div', { id: 'aiChatHistoryInfo', style: 'display:none;padding:8px 12px;font-size:12px;color:#666;text-align:center;border-bottom:1px solid var(--border,rgba(140,196,158,0.30))' });
    histInfo.textContent = '点击下方会话继续聊天';
    histInfo.className = 'ai-chat-history-info';
    histInfo.style.cssText = 'display:none';
    root.appendChild(histInfo);
    
    // 会话列表
    var convList = el('div', { class: 'ai-conversation-list', style: 'display:none' });
    root.appendChild(convList);
    S.conversationsEl = convList;

    // ★ P0-1 修复: 状态初始化已在 S 对象声明时通过 resolveInitial* 完成一次。
    //   此处仅恢复 web_search（因其默认 false 且未在 S 声明中读取 localStorage）。
    //   不再重复赋值 selectedModel / thinkingMode，避免后端 config 到达前的二次覆盖。
    //   后端配置优先级由 applyConfigToUI 保证。
    try {
      var savedWebSearch = localStorage.getItem('xtj_ai_web_search');
      S.webSearchEnabled = savedWebSearch === 'true';
      var savedNetworkMode = localStorage.getItem('xtj_ai_network_mode');
      S.networkMode = ['off','auto','required'].indexOf(savedNetworkMode) >= 0 ? savedNetworkMode : null;
      if (S.networkMode) S.webSearchEnabled = S.networkMode === 'required';

      // ★ 修复: 恢复搜索开关时校验额度。若额度显示搜索已不可用，自动关闭该开关，
      //   避免刷新后带着超限状态继续触发第三方搜索。额度未拉到（S.quota 为 null）时
      //   交给 applyQuota 在额度到达后兜底关闭。
      if (S.webSearchEnabled && S.quota && searchQuotaExhausted(S.quota)) {
        S.webSearchEnabled = false;
        try { localStorage.setItem('xtj_ai_web_search', 'false'); } catch (e2) {}
        notify('网页搜索次数已达上限，已为你关闭搜索');
      }
    } catch (e) {}

    // Legacy off switches cannot disable the tools now built into ordinary chat.
    S.workMode = true;
    S.thinkMax = true;

    // + 菜单：额度/Pro/上传/搜索 + 系统级 select 选模型/思考
    var modelLabels = {
      'deepseek-v4-pro': 'V4 Pro',
      'deepseek-flash': 'DeepSeek-V4.1-Flash-1017'
    };
    var thinkLabels = { off: '关闭', low: '轻度', medium: '中度', high: '深度', max: '极致' };

    // 固定盒包一层，杜绝 active 阴影/描边把 + 按钮顶得上下抽
    var plusWrap = el('div', { class: 'ai-plus-wrap', id: 'aiPlusWrap' });
    var plusBtn = el('button', {
      type: 'button',
      class: 'ai-plus-btn',
      id: 'aiPlusBtn',
      'aria-label': '更多选项',
      'aria-expanded': 'false',
      'aria-controls': 'aiPlusPanelShell',
      title: '额度、模型、思考、搜索与 Pro'
    });
    plusBtn.innerHTML =
      '<span class="ai-plus-btn-icon" aria-hidden="true">' +
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">' +
          '<line x1="12" y1="5" x2="12" y2="19"/>' +
          '<line x1="5" y1="12" x2="19" y2="12"/>' +
        '</svg>' +
      '</span>';
    plusWrap.appendChild(plusBtn);

    // ★ 清理（死代码）：fillSelect 原用于填充 #aiPlusModelSelect/#aiPlusThinkSelect
    //   两个透明 select，随该段移除后已无任何调用点，一并删除。

    var panelShell = el('div', {
      class: 'ai-plus-panel-shell',
      id: 'aiPlusPanelShell',
      role: 'region',
      'aria-label': '更多选项'
    });
    var panelAbortController = new AbortController();
    // 简洁可辨识图标（星 / 云上传 / 立方体 / 大脑 / 地球）
    var ICO = {
      pro: '<svg class="ai-panel-svg ai-panel-svg--fill" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.1l2.2 5.1 5.5.5-4.2 3.6 1.3 5.4L12 14.9 7.2 17.7l1.3-5.4-4.2-3.6 5.5-.5L12 3.1z"/></svg>',
      compare: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="8" height="14" rx="2"/><rect x="13" y="5" width="8" height="14" rx="2"/></svg>',
      upload: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 17.5h8.2a3.3 3.3 0 0 0 .3-6.6 5 5 0 0 0-9.6-1.3A3.6 3.6 0 0 0 8 17.5z"/><path d="M12 15.2V9.8"/><path d="M9.8 11.6L12 9.4l2.2 2.2"/></svg>',
      folder: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2.4h8.8A1.5 1.5 0 0 1 21 8.9v8.1a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17z"/></svg>',
      model: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5L5 7.2v9.6L12 20.5l7-3.7V7.2L12 3.5z"/><path d="M5 7.2l7 3.8 7-3.8"/><path d="M12 11v9.5"/></svg>',
      think: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.5 5.2a3 3 0 0 0-2.8 4.1A2.7 2.7 0 0 0 5.2 12c0 1.4.9 2.5 2.2 2.9-.1.4-.2.8-.2 1.2 0 1.8 1.3 3.2 3 3.4"/><path d="M14.5 5.2a3 3 0 0 1 2.8 4.1A2.7 2.7 0 0 1 18.8 12c0 1.4-.9 2.5-2.2 2.9.1.4.2.8.2 1.2 0 1.8-1.3 3.2-3 3.4"/><path d="M9.8 18.3h4.4"/><path d="M12 6.2v8.6"/><path d="M9.8 10c.7-.7 1.5-1 2.2-1s1.5.3 2.2 1"/><path d="M9.8 13c.7-.6 1.5-.9 2.2-.9s1.5.3 2.2.9"/></svg>',
      search: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7.5"/><path d="M4.5 12h15"/><path d="M12 4.5c2 2.2 3.1 4.7 3.1 7.5s-1.1 5.3-3.1 7.5C10 17.3 8.9 14.8 8.9 12S10 6.7 12 4.5z"/></svg>',
      thinkMax: '<svg class="ai-panel-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2 4.5 13.5h5L8.5 22 19 10.5h-5L13 2z"/><path d="M12 13h2l-1 4 3-3"/></svg>',
      chev: '<svg class="ai-panel-chev-svg" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>'
    };
    function rowEnd(valueHtml, trailHtml) {
      return (
        '<span class="ai-panel-row-end">' +
          (valueHtml || '') +
          (trailHtml || '') +
        '</span>'
      );
    }
    // 模型 / 思考行：视觉层 + 透明 select 全行热区
    panelShell.innerHTML =
      '<div class="ai-plus-panel-content"><div class="ai-sheet-grab" aria-hidden="true"></div>' +
        '<div class="ai-menu-heading"><span>对话工具</span><button type="button" class="ai-menu-close" data-action="close-panel" aria-label="关闭更多选项"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button></div>' +
        '<div class="ai-panel-page is-active" id="aiPanelPrimary" data-page="primary">' +
          '<div class="ai-quota-card is-loading" id="aiQuotaCard" role="status" aria-live="polite">' +
            '<div class="ai-quota-card-head">' +
              '<div class="ai-quota-head-left">' +
                '<span class="ai-quota-card-title">AI 额度</span>' +
                '<span class="ai-quota-rate-pill" id="aiQuotaRatePill" title="普通模型 2×、V4 Pro 6× 折算；工具调用另计">V4 Pro 6×</span>' +
              '</div>' +
              '<span class="ai-quota-plan-badge" id="aiQuotaPlanBadge">免费</span>' +
            '</div>' +
            '<div class="ai-quota-meters">' +
              '<div class="ai-quota-meter" id="aiQuota5hWrap">' +
                '<div class="ai-quota-meter-head">' +
                  '<div class="ai-quota-meter-label">' +
                    '<span class="ai-quota-window-name">5 小时</span>' +
                    '<span class="ai-quota-window-reset" id="aiQuota5hReset"></span>' +
                  '</div>' +
                  '<div class="ai-quota-meter-nums">' +
                    '<span class="ai-quota-token-text" id="aiQuotaTokenText">5小时: 加载中…</span>' +
                    '<span class="ai-quota-pct-pill" id="aiQuotaPercentText">—</span>' +
                  '</div>' +
                '</div>' +
                '<div class="ai-quota-bar" aria-hidden="true"><i id="aiQuotaBarFill"></i></div>' +
              '</div>' +
              '<div class="ai-quota-meter" id="aiQuotaWeekWrap">' +
                '<div class="ai-quota-meter-head">' +
                  '<div class="ai-quota-meter-label">' +
                    '<span class="ai-quota-window-name">本周</span>' +
                    '<span class="ai-quota-window-reset" id="aiQuotaWeekReset"></span>' +
                  '</div>' +
                  '<div class="ai-quota-meter-nums">' +
                    '<span class="ai-quota-token-text" id="aiQuotaWeekText">本周: 加载中…</span>' +
                    '<span class="ai-quota-pct-pill" id="aiQuotaWeekPercentText">—</span>' +
                  '</div>' +
                '</div>' +
                '<div class="ai-quota-bar" aria-hidden="true"><i id="aiQuotaWeekBarFill"></i></div>' +
              '</div>' +
            '</div>' +
            '<div class="ai-quota-foot">' +
              '<span class="ai-quota-search-dot" id="aiQuotaSearchDot" aria-hidden="true"></span>' +
              '<div class="ai-quota-search-line" id="aiQuotaSearchLine">网页搜索：加载中…</div>' +
            '</div>' +
          '</div>' +
          '<div class="ai-panel-menu-list" role="group" aria-label="功能选项">' +
            '<div class="ai-panel-group">' +
              '<button type="button" class="ai-panel-row ai-panel-row--pro" data-action="pro" id="aiProOpenBtn">' +
                '<span class="ai-panel-row-icon ai-panel-row-icon--pro" aria-hidden="true">' + ICO.pro + '</span>' +
                '<span class="ai-panel-row-title" id="aiProCardTitle">开通 Pro</span>' +
                rowEnd(
                  '<span class="ai-panel-row-value ai-panel-row-value--pro" id="aiProCardDesc">邀请码</span>',
                  '<span class="ai-panel-row-trail" aria-hidden="true">' + ICO.chev + '</span>'
                ) +
              '</button>' +
            '</div>' +
            '<div class="ai-panel-group">' +
              '<button type="button" class="ai-panel-row" data-action="upload">' +
                '<span class="ai-panel-row-icon ai-panel-row-icon--upload" aria-hidden="true">' + ICO.upload + '</span>' +
                '<span class="ai-panel-row-title">上传文件</span>' +
                rowEnd('', '<span class="ai-panel-row-trail" aria-hidden="true">' + ICO.chev + '</span>') +
              '</button>' +
              // ★ 2026-11-14（用户要求）：定时任务 / 自动化入口
              '<button type="button" class="ai-panel-row" data-action="automation">' +
                '<span class="ai-panel-row-icon ai-panel-row-icon--auto" aria-hidden="true">' + (ICO.clock || ICO.think) + '</span>' +
                '<span class="ai-panel-row-title">自动化</span>' +
                rowEnd(
                  '<span class="ai-panel-row-value ai-panel-row-value--auto" id="aiAutoSummary">定时任务</span>',
                  '<span class="ai-panel-row-trail" aria-hidden="true">' + ICO.chev + '</span>'
                ) +
              '</button>' +
              '<button type="button" class="ai-panel-row ai-panel-row--select" data-action="open-model" aria-haspopup="dialog" aria-expanded="false">' +
                '<span class="ai-panel-row-icon ai-panel-row-icon--model" aria-hidden="true">' + ICO.model + '</span>' +
                '<span class="ai-panel-row-title">模型</span>' +
                rowEnd(
                  '<span class="ai-panel-row-value ai-panel-row-value--model" id="aiModelSummary">DeepSeek-V4.1-Flash-1017</span>',
                  '<span class="ai-panel-row-trail" aria-hidden="true">' + ICO.chev + '</span>'
                ) +
              '</button>' +
              '<button type="button" class="ai-panel-row ai-panel-row--select" data-action="open-think" aria-haspopup="dialog" aria-expanded="false">' +
                '<span class="ai-panel-row-icon ai-panel-row-icon--think" aria-hidden="true">' + ICO.think + '</span>' +
                '<span class="ai-panel-row-title">思考</span>' +
                rowEnd(
                  '<span class="ai-panel-row-value ai-panel-row-value--think" id="aiThinkSummary">轻度</span>',
                  '<span class="ai-panel-row-trail" aria-hidden="true">' + ICO.chev + '</span>'
                ) +
              '</button>' +
              '<button type="button" class="ai-panel-row" data-action="search" title="点击切换：自动判断、全网深搜、仅当前资料">' +
                '<span class="ai-panel-row-icon ai-panel-row-icon--search" aria-hidden="true">' + ICO.search + '</span>' +
                '<span class="ai-panel-row-title">网页搜索</span>' +
                rowEnd(
                  '<span class="ai-panel-row-value" id="aiSearchRemainHint">—</span>',
                  '<span class="ai-panel-row-value" id="aiSearchStatus">自动</span>'
                ) +
              '</button>' +
              '<div class="ai-network-rail" role="radiogroup" aria-label="网页搜索模式">' +
                '<span class="ai-network-indicator" aria-hidden="true"></span>' +
                '<button type="button" role="radio" aria-checked="false" tabindex="-1" data-network-mode="off" aria-label="仅使用当前资料">仅资料</button>' +
                '<button type="button" role="radio" aria-checked="true" tabindex="0" data-network-mode="auto" aria-label="自动判断是否检索">自动</button>' +
                '<button type="button" role="radio" aria-checked="false" tabindex="-1" data-network-mode="required" aria-label="全网深入搜索">深搜</button>' +
              '</div>' +
              '<p class="ai-network-note" aria-live="polite"></p>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</div>';

    function closeQuickModal(id) {
      var modal = document.getElementById(id);
      if (modal && modal.parentNode) modal.parentNode.removeChild(modal);
    }
    // ★ 生图服务地址：改走自建后端代理 /api/agent/image。
    //   服务端负责转发生图请求、识别 default.jpeg 占位图并带退避重试取回真图，
    //   拿不到时返回明确错误，前端据此提示"生成失败/服务繁忙"，不再无限"生成中"。
    function genImageApiUrl(prompt, bust) {
      var base = API_BASE + '/image';
      var q = '?prompt=' + encodeURIComponent(String(prompt || '')) + '&image_size=square_hd';
      // 重试时追加随机参数绕过浏览器缓存，避免复用旧响应
      if (bust) q += '&_r=' + Date.now() + '_' + Math.floor(Math.random() * 100000);
      return base + q;
    }
    // ★ 生成图片（预载验证可用性后回调）
    // 修复：旧实现直连第三方并用 new Image() 轮询同一 URL 等"成图落地"，但第三方
    // 服务常返回 default.jpeg 占位图（可正常 onload），前端无法区分，导致一直显示
    // "生成中"却永远不交付真图。现在占位图检测/重试全部收敛到后端代理，前端只需
    // 加载一次：onload 即真图，onerror 即失败（服务端已返回明确错误）。
    function loadGenImage(prompt, onOk, onErr) {
      var url = genImageApiUrl(prompt, true);
      var img = new Image();
      var done = false;
      img.onload = function() {
        if (done) return;
        done = true;
        onOk(url);
      };
      img.onerror = function() {
        if (done) return;
        done = true;
        onErr('生成失败：图片服务繁忙或不可用，请稍后重试');
      };
      img.src = url;
    }
    function openImageGenModal() {
      closeQuickModal('aiGenImgModal');
      var modal = document.createElement('div');
      modal.id = 'aiGenImgModal';
      modal.className = 'ai-invite-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.innerHTML =
        '<div class="ai-invite-modal-box ai-genimg-modal-box">' +
          '<div class="ai-invite-modal-hero" aria-hidden="true"><span class="ai-invite-modal-hero-badge">生图</span><p class="ai-invite-modal-hero-sub">AI 生成图片</p></div>' +
          '<div class="ai-invite-modal-body">' +
            '<h3 class="ai-invite-modal-title">描述你想生成的图片</h3>' +
            '<textarea id="aiGenPromptInp" class="ai-cmd-tpl-inp" rows="3" placeholder="例如：一只戴眼镜的橘猫在写代码，卡通风格" maxlength="500"></textarea>' +
            '<div class="ai-genimg-preview" id="aiGenPreview" style="display:none"></div>' +
            '<div class="ai-genimg-status" id="aiGenStatus" aria-live="polite"></div>' +
          '</div>' +
          '<div class="ai-invite-modal-foot">' +
            '<button type="button" class="ai-invite-modal-btn ai-invite-modal-cancel" id="aiGenClose">关闭</button>' +
            '<button type="button" class="ai-invite-modal-btn ai-invite-modal-confirm" id="aiGenRun">生成图片</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
      requestAnimationFrame(function() { try { modal.classList.add('is-ready'); } catch (e) {} });
      modal.querySelector('#aiGenClose').addEventListener('click', function() { closeQuickModal('aiGenImgModal'); });
      modal.querySelector('#aiGenRun').addEventListener('click', function() {
        var prompt = String(modal.querySelector('#aiGenPromptInp').value || '').trim();
        if (!prompt) { notify('请先描述要生成的图片'); return; }
        var statusEl = modal.querySelector('#aiGenStatus');
        var previewEl = modal.querySelector('#aiGenPreview');
        statusEl.textContent = '正在生成图片，请稍候…';
        previewEl.style.display = 'none';
        loadGenImage(prompt, function(genUrl) {
          statusEl.textContent = '生成完成';
          previewEl.innerHTML = '';
          previewEl.appendChild(el('img', { class: 'ai-genimg-result', src: genUrl, alt: 'AI 生成图片', loading: 'lazy' }));
          var row = el('div', { class: 'ai-genimg-result-actions' });
          row.appendChild(el('a', { class: 'ai-genimg-dl', href: genUrl, target: '_blank', rel: 'noopener', text: '打开原图' }));
          var copyLnk = el('button', { type: 'button', class: 'ai-genimg-copy', text: '复制链接' });
          copyLnk.addEventListener('click', function() { doCopy(genUrl); });
          row.appendChild(copyLnk);
          var insertBtn = el('button', { type: 'button', class: 'ai-genimg-insert', text: '发到对话' });
          insertBtn.addEventListener('click', function() { insertGeneratedImage(genUrl, prompt); });
          row.appendChild(insertBtn);
          previewEl.appendChild(row);
          previewEl.style.display = 'block';
        }, function(errMsg) {
          statusEl.textContent = errMsg || '生成失败：图片服务繁忙或不可用，请稍后重试';
        });
      });
    }
    // ★ 构建 AI 生图回复卡片（含「打开原图 / 复制链接 / 再生成一张」）
    function buildGenImageCard(genUrl, prompt) {
      var card = el('div', { class: 'ai-msg assistant entering' });
      var bubble = el('div', { class: 'ai-msg-bubble ai-genimg-bubble' });
      bubble.innerHTML =
        '<div class="ai-genimg-card">' +
          '<div class="ai-genimg-card-head">AI 生成图片</div>' +
          '<img class="ai-genimg-card-img" src="' + escapeAttr(genUrl) + '" alt="AI 生成图片" loading="lazy">' +
          '<div class="ai-genimg-card-actions">' +
            '<a class="ai-genimg-dl" href="' + escapeAttr(genUrl) + '" target="_blank" rel="noopener">打开原图</a>' +
            '<button type="button" class="ai-genimg-copy" data-url="' + escapeAttr(genUrl) + '">复制链接</button>' +
            '<button type="button" class="ai-genimg-regen">再生成一张</button>' +
          '</div>' +
        '</div>';
      card.appendChild(bubble);
      var copyLnk = bubble.querySelector('.ai-genimg-copy');
      if (copyLnk) copyLnk.addEventListener('click', function() { doCopy(copyLnk.getAttribute('data-url')); });
      // ★ 再生成一张：用同一描述生成新图并追加到对话
      var regenBtn = bubble.querySelector('.ai-genimg-regen');
      if (regenBtn) {
        regenBtn.addEventListener('click', function(ev) {
          ev.preventDefault(); ev.stopPropagation();
          if (S.sending) { notify('正在回复中，请稍候'); return; }
          regenBtn.disabled = true;
          regenBtn.textContent = '生成中…';
          loadGenImage(prompt, function(newUrl) {
            try { regenBtn.disabled = false; regenBtn.textContent = '再生成一张'; } catch (eRb) {}
            var newCard = buildGenImageCard(newUrl, prompt);
            if (S.messagesEl) {
              S.messagesEl.appendChild(newCard);
              try { scrollToBottom(S.messagesEl, true); } catch (eSc) {}
            }
          }, function(errMsg) {
            try { regenBtn.disabled = false; regenBtn.textContent = '再生成一张'; } catch (eRb) {}
            notify(errMsg || '生成失败：图片服务繁忙或不可用，请稍后重试');
          });
        });
      }
      return card;
    }
    function insertGeneratedImage(genUrl, prompt) {
      closeQuickModal('aiGenImgModal');
      var nowIso = new Date().toISOString();
      var userMsg = { role: 'user', content: '生成图片：' + prompt, created_at: nowIso };
      S.messages.push(userMsg);
      try { setAiHistoryCache(S.conversationId, S.messages); } catch (e) {}
      if (S.messagesEl) appendMessage(S.messagesEl, userMsg);
      var card = buildGenImageCard(genUrl, prompt);
      if (S.messagesEl) {
        S.messagesEl.appendChild(card);
        try { scrollToBottom(S.messagesEl, true); } catch (e) {}
      }
      notify('图片已生成并插入对话');
    }
    function exportConversationMarkdown() {
      var msgs = (S.messages || []).filter(function(m) { return m && m.content; });
      if (!msgs.length) { notify('当前对话还没有内容'); return; }
      var displayName = (S.config && S.config.name) || AI_DISPLAY_NAME;
      var lines = ['# ' + displayName + ' 对话记录', '', '导出时间：' + new Date().toLocaleString(), '模型：' + (isCustomModelId(S.selectedModel) ? (customModelDisplayName(S.selectedModel) || S.selectedModel) : (modelLabels[S.selectedModel] || S.selectedModel)), ''];
      msgs.forEach(function(m) {
        var role = m.role === 'assistant' ? '🤖 ' + displayName : '🧑 我';
        lines.push('## ' + role + (m.created_at ? ' · ' + fmtTime(m.created_at) : ''));
        lines.push('');
        lines.push(String(m.content || ''));
        lines.push('');
      });
      var blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = displayName + '对话_' + (S.conversationId ? S.conversationId.slice(-6) : new Date().getTime().toString(36)) + '.md';
      document.body.appendChild(a);
      a.click();
      setTimeout(function() { try { URL.revokeObjectURL(a.href); } catch (e) {} if (a.parentNode) a.parentNode.removeChild(a); }, 500);
      notify('已导出 Markdown 文件');
    }

    // ★ 清理（死代码）：此处原有一对 `panelShell.querySelector('#aiPlusModelSelect')` /
    //   `#aiPlusThinkSelect` 取元素 + fillSelect 填值。但这两个 id 在**全仓库 0 命中**
    //   （面板模板 panelShell.innerHTML 里从未生成过它们），querySelector 恒返回 null，
    //   fillSelect 首行 `if (!sel) return` 直接短路。模型/思考选择现由
    //   `openSelectPopup(kind, anchor)` 弹出的 .ai-select-pop-list 承载。
    //   注意：`buildModelOptions()` 不是死代码（openSelectPopup 10978 行在用），保留。

    // ★ 模型下拉：内置模型 + 用户添加的第三方模型 + 「添加自定义模型」入口
    function buildModelOptions() {
      var opts = [
        { value: 'deepseek-v4-pro', label: 'V4 Pro' },
        { value: 'deepseek-flash', label: 'DeepSeek-V4.1-Flash-1017' }
      ];
      var customs = loadCustomModels();
      customs.forEach(function(m) {
        opts.push({ value: CUSTOM_MODEL_PREFIX + m.uid, label: (m.label || m.model || '自定义模型') + (m.providerLabel ? ' · ' + m.providerLabel : '') });
      });
      opts.push({ value: '__add_custom__', label: '＋ 添加自定义模型' });
      return opts;
    }

    var panelOpen = false;
    var panelClosing = false;
    var closeTimer = null;
    var currentPanelPage = 'primary';
    function showPanelPage(page) {
      currentPanelPage = page || 'primary';
      panelShell.classList.toggle('is-subpage', currentPanelPage !== 'primary');
    }

    // ★ 2026-09-22：值变更后给一个短暂高亮，让"我选的东西生效了"被看见。
    //   只在用户主动改动时触发（构造/恢复状态时不闪）。
    function flashPanelValue(node) {
      if (!node) return;
      try {
        node.classList.remove('is-updated');
        void node.offsetWidth;
        node.classList.add('is-updated');
      } catch (eFlash) {}
      setTimeout(function() {
        try { node.classList.remove('is-updated'); } catch (eFlash2) {}
      }, 520);
    }
    function updateModelUI(flash) {
      if(S._updateContextCapacity)S._updateContextCapacity();
      var sum = panelShell.querySelector('#aiModelSummary');
      if (sum) {
        if (isCustomModelId(S.selectedModel)) sum.textContent = customModelDisplayName(S.selectedModel) || '自定义模型';
        else sum.textContent = modelLabels[S.selectedModel] || S.selectedModel;
        if (flash) flashPanelValue(sum);
      }
      var ratePill = panelShell.querySelector('#aiQuotaRatePill');
      if (ratePill) ratePill.classList.toggle('is-active', /pro/i.test(String(S.selectedModel || '')));
      // ★ 2026-09-24（课题④）：自定义模型增删后，同步刷新深入研究页的模型下拉，
      //   否则用户在小猫AI 里新加的第三方模型，研究板块选不到。
      try { refreshResearchModelOptions(document.getElementById('panelDeepThink')); } catch (eRmo) {}
    }
    function updateThinkUI(flash) {
      var sum = panelShell.querySelector('#aiThinkSummary');
      if (sum) {
        sum.textContent = thinkLabels[S.thinkingMode] || S.thinkingMode;
        if (flash) flashPanelValue(sum);
      }
    }

    var networkRail = null;
    function setNetworkMode(next) {
      // 修复(bug5)：仅当「明确查到额度耗尽」时才拦截；S.quota 尚未返回（null）
      // 或额度接口报错时应放行，由后端按 fail-open 处理，否则用户点联网会被无故打回。
      if (next === 'required' && S.quota && searchQuotaExhausted(S.quota)) {
        notify('当前搜索额度不可用，可以使用自动判断或仅当前资料');
        return;
      }
      if (next !== networkSettings().networkMode && window.XTJHaptics) window.XTJHaptics.play('selection');
      S.networkMode = next; S.webSearchEnabled = next === 'required';
      try { localStorage.setItem('xtj_ai_network_mode', next); localStorage.setItem('xtj_ai_web_search', S.webSearchEnabled ? 'true' : 'false'); } catch (_) {}
      updateSearchStatus();
    }
    var networkControl = panelShell.querySelector('.ai-network-rail');
    if (networkControl) {
      if (window.xtjInstallSelectionRail) networkRail = window.xtjInstallSelectionRail({
        rail: networkControl, indicator: networkControl.querySelector('.ai-network-indicator'), buttons: '[data-network-mode]', axis: 'x',
        selected: function() { return networkControl.querySelector('[aria-checked="true"]'); },
        select: function(button) { setNetworkMode(button.dataset.networkMode); }
      });
      networkControl.addEventListener('click', function(event) {
        var button = event.target.closest('[data-network-mode]');
        if (button) { event.stopPropagation(); setNetworkMode(button.dataset.networkMode); }
      });
      networkControl.addEventListener('keydown', function(event) {
        var buttons = Array.from(networkControl.querySelectorAll('[data-network-mode]'));
        var index = buttons.indexOf(document.activeElement), next;
        if (event.key === 'ArrowRight') next = Math.min(buttons.length - 1, index + 1);
        else if (event.key === 'ArrowLeft') next = Math.max(0, index - 1);
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = buttons.length - 1;
        else return;
        event.preventDefault(); setNetworkMode(buttons[next].dataset.networkMode); buttons[next].focus({preventScroll:true});
      });
      panelAbortController.signal.addEventListener('abort', function() { if (networkRail) networkRail.dispose(); }, {once:true});
    }
    function updateSearchStatus() {
      var st = panelShell.querySelector('#aiSearchStatus');
      var btn = panelShell.querySelector('[data-action="search"]');
      var hint = panelShell.querySelector('#aiSearchRemainHint');
      var q = S.quota;
      var mode=networkSettings().networkMode,label={auto:'自动',required:'全网深搜',off:'仅当前资料'}[mode];
      if(st){st.textContent=label;st.classList.toggle('on',mode==='required');}
      if(btn){btn.setAttribute('aria-label','网页搜索：'+label+'，点击切换');btn.classList.toggle('is-selected',mode==='required');btn.removeAttribute('aria-checked');btn.removeAttribute('aria-disabled');btn.classList.remove('is-disabled');}
      if (networkControl) {
        networkControl.querySelectorAll('[data-network-mode]').forEach(function(button) {
          var selected = button.dataset.networkMode === mode;
          button.setAttribute('aria-checked', String(selected)); button.tabIndex = selected ? 0 : -1;
          // 仅在「明确查到搜索额度耗尽」时才禁用深搜按钮；quota 未加载(null)时
          // searchQuotaExhausted 返回 false，按钮保持正常可选态，不再误发灰(opacity:.48)。
          if (button.dataset.networkMode === 'required') button.setAttribute('aria-disabled', String(searchQuotaExhausted(q)));
        });
        var note = panelShell.querySelector('.ai-network-note');
        if (note) note.textContent = {off:'仅使用对话和已提供的资料',auto:'由 AI 按问题决定是否检索',required:'先检索，再结合来源回答'}[mode];
        if (networkRail) networkRail.sync();
      }
      if (hint) {
        if (q && (q.search_unlimited === true || Number(q.search_limit) < 0)) {
          hint.textContent = '无限';
        } else if (q && q.search_limit != null) {
          var rem = typeof q.search_remaining === 'number'
            ? Math.max(0, q.search_remaining)
            : Math.max(0, Number(q.search_limit) - (Number(q.search_used) || 0));
          hint.textContent = rem + '/' + Math.max(0, Number(q.search_limit));
        } else if (q) {
          hint.textContent = String(Math.max(0, q.search_remaining || 0));
        } else {
          hint.textContent = '—';
        }
      }
      if (plusBtn) {
        if (S.webSearchEnabled) plusBtn.classList.add('ws-on');
        else plusBtn.classList.remove('ws-on');
      }
    }
    function renderQuotaUI(skipDefer) {
      // 若正在播放 + 面板开合 morph，把异步额度回包引起的 DOM/宽度重排延到动画落地后的下一帧，
      // 避免动画中途触发布局抖动；morph 结束/取消时 xtjMorph.defer 会保证立刻执行，不会卡在「加载中」。
      if (!skipDefer && window.xtjMorph && typeof window.xtjMorph.running === 'function' && window.xtjMorph.running(panelShell) && typeof window.xtjMorph.defer === 'function') {
        if (!panelShell._quotaDeferQueued) {
          panelShell._quotaDeferQueued = true;
          window.xtjMorph.defer(function() {
            panelShell._quotaDeferQueued = false;
            renderQuotaUI(true);
          });
        }
        return;
      }
      var card = panelShell.querySelector('#aiQuotaCard');
      var ratePill = panelShell.querySelector('#aiQuotaRatePill');
      if (ratePill) ratePill.classList.toggle('is-active', /pro/i.test(String(S.selectedModel || '')));
      // ★ 第二轮修复（额-2）：S.quota 为 null 表示从来没拉到过真实额度，
      //   不能把默认占位值（0/100k、0/1M、0/10）当真额度显示——用户发了
      //   消息也永远是 0%。没数据时显示“加载中”，并触发一次重拉。
      if (!S.quota) {
        if (card) card.classList.add('is-loading');
        // ★ 第二轮修复（额-3）：拉取失败时显示“加载失败”，别永远“加载中”。
        var _quotaFailText = S._quotaFetchFailed ? '加载失败' : '加载中…';
        var _lf = panelShell.querySelector('#aiQuotaBarFill');
        if (_lf) { _lf.style.width = '0%'; _lf.classList.remove('is-warn', 'is-danger', 'has-usage'); }
        var _lt = panelShell.querySelector('#aiQuotaTokenText');
        if (_lt) _lt.textContent = '5小时: ' + _quotaFailText;
        var _lp = panelShell.querySelector('#aiQuotaPercentText');
        if (_lp) { _lp.textContent = '—'; _lp.classList.remove('is-warn', 'is-danger'); }
        var _lr5 = panelShell.querySelector('#aiQuota5hReset');
        if (_lr5) _lr5.textContent = '';
        var _ls = panelShell.querySelector('#aiQuotaSearchLine');
        if (_ls) _ls.textContent = '网页搜索：' + _quotaFailText;
        var _lsd = panelShell.querySelector('#aiQuotaSearchDot');
        if (_lsd) _lsd.classList.remove('is-exhausted');
        var _lw = panelShell.querySelector('#aiQuotaWeekWrap');
        if (_lw) {
          var _lwt = _lw.querySelector('#aiQuotaWeekText');
          if (_lwt) _lwt.textContent = '本周: ' + _quotaFailText;
          var _lwp = _lw.querySelector('#aiQuotaWeekPercentText');
          if (_lwp) { _lwp.textContent = '—'; _lwp.classList.remove('is-warn', 'is-danger'); }
          var _lrw = _lw.querySelector('#aiQuotaWeekReset');
          if (_lrw) _lrw.textContent = '';
          var _lwf = _lw.querySelector('#aiQuotaWeekBarFill');
          if (_lwf) { _lwf.style.width = '0%'; _lwf.classList.remove('is-warn', 'is-danger', 'has-usage'); }
        }
        updateSearchStatus();
        if (!S._quotaFetchFailed && !S._quotaInflight) { try { fetchAiQuota(false); } catch (eQuotaRetry) {} }
        return;
      }
      if (card) card.classList.remove('is-loading');
      var q = S.quota;
      function fmtReset(iso) {
        if (!iso) return '';
        var ms = Math.max(0, new Date(iso).getTime() - Date.now());
        if (!isFinite(ms) || ms <= 0) return '';
        var mins = Math.ceil(ms / 60000);
        var h = Math.floor(mins / 60), m = mins % 60;
        return (h > 0 ? (m > 0 ? h + 'h ' + m + 'm' : h + 'h') : (m + 'm')) + ' 后重置';
      }
      var _rawUsed5h = q.window_5h_used != null ? q.window_5h_used : q.tokens_used;
      var _rawLimit5h = q.window_5h_limit != null ? q.window_5h_limit : q.tokens_limit;
      var used = Math.max(0, Number(_rawUsed5h) || 0);
      var tokensUnlimited = Number(_rawLimit5h) < 0;
      var disabled5h = _rawLimit5h != null && Number(_rawLimit5h) === 0;
      var limit = tokensUnlimited ? -1 : (disabled5h ? 0 : Math.max(1, Number(_rawLimit5h) || FREE_TOKEN_DEFAULT));
      var _rawPct5h = typeof q.window_5h_percent === 'number' ? q.window_5h_percent : q.tokens_percent;
      var pct = tokensUnlimited ? 0 : (disabled5h ? 100 : (typeof _rawPct5h === 'number' ? Math.min(100, Math.max(0, _rawPct5h)) : Math.min(100, Math.round((used * 1000) / limit) / 10)));
      var fill = panelShell.querySelector('#aiQuotaBarFill');
      var tokenText = panelShell.querySelector('#aiQuotaTokenText');
      var pctText = panelShell.querySelector('#aiQuotaPercentText');
      var reset5hEl = panelShell.querySelector('#aiQuota5hReset');
      var searchLine = panelShell.querySelector('#aiQuotaSearchLine');
      var searchDot = panelShell.querySelector('#aiQuotaSearchDot');
      var planBadge = panelShell.querySelector('#aiQuotaPlanBadge');
      var proTitle = panelShell.querySelector('#aiProCardTitle');
      var proDesc = panelShell.querySelector('#aiProCardDesc');
      var proBtn = panelShell.querySelector('#aiProOpenBtn');
      if (fill) {
        fill.style.width = pct + '%';
        fill.classList.toggle('has-usage', !tokensUnlimited && used > 0);
        fill.classList.toggle('is-warn', !tokensUnlimited && pct >= 70 && pct < 92);
        fill.classList.toggle('is-danger', (!tokensUnlimited && pct >= 92) || disabled5h);
      }
      if (reset5hEl) {
        var _r5 = fmtReset(q.window_5h_reset_at);
        reset5hEl.textContent = tokensUnlimited ? '不限额' : (_r5 || (used > 0 ? '5h 滚动重置' : '未开始计窗'));
      }
      if (tokenText) {
        tokenText.textContent = tokensUnlimited
          ? (formatTokenCount(used) + ' / 无限')
          : (formatTokenCount(used) + ' / ' + formatTokenCount(limit));
      }
      if (pctText) {
        pctText.textContent = tokensUnlimited ? '无限' : (pct + '%');
        pctText.classList.toggle('is-warn', !tokensUnlimited && pct >= 70 && pct < 92);
        pctText.classList.toggle('is-danger', (!tokensUnlimited && pct >= 92) || disabled5h);
      }
      var _weekWrap = panelShell.querySelector('#aiQuotaWeekWrap');
      if (_weekWrap) {
        var _wUsed = Math.max(0, Number(q.window_week_used) || 0);
        var _wRawLimit = q.window_week_limit != null ? q.window_week_limit : (tokensUnlimited ? -1 : (disabled5h ? 0 : limit * 10));
        var _wUnlimited = Number(_wRawLimit) < 0;
        var _wDisabled = _wRawLimit != null && Number(_wRawLimit) === 0;
        var _wLimit = _wUnlimited ? -1 : (_wDisabled ? 0 : Math.max(1, Number(_wRawLimit) || (limit * 10)));
        var _wPct = _wUnlimited ? 0 : (_wDisabled ? 100 : (typeof q.window_week_percent === 'number' ? Math.min(100, Math.max(0, q.window_week_percent)) : Math.min(100, Math.round((_wUsed * 1000) / _wLimit) / 10)));
        var _wFill = _weekWrap.querySelector('#aiQuotaWeekBarFill');
        var _wText = _weekWrap.querySelector('#aiQuotaWeekText');
        var _wPctText = _weekWrap.querySelector('#aiQuotaWeekPercentText');
        var _wReset = _weekWrap.querySelector('#aiQuotaWeekReset');
        if (_wFill) {
          _wFill.style.width = _wPct + '%';
          _wFill.classList.toggle('has-usage', !_wUnlimited && _wUsed > 0);
          _wFill.classList.toggle('is-warn', !_wUnlimited && _wPct >= 70 && _wPct < 92);
          _wFill.classList.toggle('is-danger', (!_wUnlimited && _wPct >= 92) || _wDisabled);
        }
        if (_wReset) _wReset.textContent = _wUnlimited ? '不限额' : '周一 00:00 重置';
        if (_wText) {
          _wText.textContent = _wUnlimited
            ? (formatTokenCount(_wUsed) + ' / 无限')
            : (formatTokenCount(_wUsed) + ' / ' + formatTokenCount(_wLimit));
        }
        if (_wPctText) {
          _wPctText.textContent = _wUnlimited ? '无限' : (_wPct + '%');
          _wPctText.classList.toggle('is-warn', !_wUnlimited && _wPct >= 70 && _wPct < 92);
          _wPctText.classList.toggle('is-danger', (!_wUnlimited && _wPct >= 92) || _wDisabled);
        }
      }
      // 搜索额度：只看 search_unlimited / search_limit，不要用 is_pro 一刀切成「无限」
      // （邀请码可给 Pro + 自定义每日搜索次数，例如 10 次/天）
      var searchUsed = Math.max(0, Number(q.search_used) || 0);
      var searchLimit = q.search_limit == null
        ? (q.is_pro ? -1 : FREE_SEARCH_DEFAULT)
        : Number(q.search_limit);
      var searchUnlimited = q.search_unlimited === true || searchLimit < 0;
      if (searchLine) {
        if (searchUnlimited) {
          searchLine.textContent = '网页搜索：无限';
        } else {
          searchLine.textContent = '网页搜索：' + searchUsed + ' / ' + Math.max(0, searchLimit) + ' 次';
        }
      }
      if (searchDot) {
        searchDot.classList.toggle('is-exhausted', !searchUnlimited && searchLimit >= 0 && searchUsed >= searchLimit);
      }
      if (planBadge) {
        planBadge.textContent = q.is_pro ? 'Pro' : ((q.is_guest || !window.currentUser) ? '游客' : '免费');
        planBadge.classList.toggle('is-pro', !!q.is_pro);
      }
      if (proTitle) proTitle.textContent = q.is_pro ? 'Pro 会员' : '开通 Pro';
      if (proDesc) {
        // 右侧只放短文案，避免盖住标题
        if (q.is_pro) {
          proDesc.textContent = searchUnlimited ? '无限搜索' : ('搜' + Math.max(0, searchLimit) + '/日');
        } else {
          proDesc.textContent = '邀请码';
        }
      }
      if (proBtn) proBtn.classList.toggle('is-pro', !!q.is_pro);
      updateSearchStatus();
    }
    S._renderQuotaUI = renderQuotaUI;

    function positionPanel() {
      if (!plusBtn || !panelShell || !inputBar) return null;
      // 批处理所有几何读取（单次同步布局），随后统一写入样式，避免读写交替抖动。
      var btnRect = plusBtn.getBoundingClientRect();
      var bar = inputBar.getBoundingClientRect();
      var header = root.querySelector('.ai-chat-header');
      var headerBottom = header ? header.getBoundingClientRect().bottom : 0;
      var viewport = window.visualViewport;
      var vpTop = viewport ? viewport.offsetTop : 0;
      var vpLeft = viewport ? viewport.offsetLeft : 0;
      var vpW = viewport ? viewport.width : window.innerWidth;
      var vpH = viewport ? viewport.height : window.innerHeight;
      var top = Math.max(vpTop + 8, headerBottom ? headerBottom + 8 : 0);
      var maxH = Math.max(120, Math.round(bar.top - top - 10));
      var panelW = Math.min(324, Math.max(276, Math.round(Math.min(bar.width, vpW) - 16)));
      // 菜单左缘尽量贴 + 按钮，并约束在输入栏 / 可视视口内
      var minLeft = Math.max(vpLeft + 8, bar.left + 8);
      var maxLeft = Math.max(minLeft, Math.min(vpLeft + vpW - panelW - 8, bar.right - panelW - 8));
      var left = Math.round(Math.min(maxLeft, Math.max(minLeft, btnRect.left)));
      var bottom = Math.max(8, Math.round(window.innerHeight - bar.top + 10));
      var originX = Math.round(btnRect.left + btnRect.width / 2 - left);
      if (originX < 12) originX = 12;
      if (originX > panelW - 12) originX = panelW - 12;
      panelShell.style.position = 'fixed';
      panelShell.style.top = 'auto';
      panelShell.style.bottom = bottom + 'px';
      panelShell.style.maxHeight = maxH + 'px';
      panelShell.style.overflow = 'hidden';
      panelShell.style.width = panelW + 'px';
      panelShell.style.left = left + 'px';
      panelShell.style.right = 'auto';
      panelShell.style.transformOrigin = originX + 'px 100%';
      panelShell.style.setProperty('--hero-ox', originX + 'px');
      var contentBox = panelShell.querySelector('.ai-plus-panel-content');
      if (contentBox) contentBox.style.maxHeight = maxH + 'px';
      return btnRect;
    }

    // ── 自定义「模型 / 思考」选择弹层 ★（替代系统原生 select：部分设备原生下拉
    //    渲染不全/错位；改用站点自绘选项列表，跨设备一致）──
    var _selectPopEl = null;
    var _selectPopCloseTimer = null;
    var _selectPopClosingEl = null;
    var _selectPopAnchor = null;
    // ★ 2026-09-22：关闭改为「先播退场动画再移除节点」。
    //   旧实现直接 removeChild，弹层是"啪"地消失——和面板的柔和开合完全不搭。
    //   instant=true 用于"立刻换一个弹层"的场景（避免两个层叠在一起）。
    function closeSelectPopup(instant, restoreFocus) {
      if (_selectPopCloseTimer) {
        clearTimeout(_selectPopCloseTimer);
        _selectPopCloseTimer = null;
      }
      if (_selectPopClosingEl) { _selectPopClosingEl.remove(); _selectPopClosingEl = null; }
      if (!_selectPopEl) return;
      var node = _selectPopEl;
      _selectPopEl = null;
      if (node.__thinkingRail) node.__thinkingRail.dispose();
      if (_selectPopAnchor) {
        _selectPopAnchor.setAttribute('aria-expanded', 'false');
        if (restoreFocus && _selectPopAnchor.isConnected) _selectPopAnchor.focus({ preventScroll: true });
      }
      node.inert = true;
      node.setAttribute('aria-hidden', 'true');
      if (instant === true || prefersReducedMotion() || !node.parentNode) {
        if (node.parentNode) node.parentNode.removeChild(node);
        return;
      }
      _selectPopClosingEl = node;
      node.classList.remove('is-open');
      try { node.classList.add('is-closing'); } catch (eCls) {}
      // Remove after the 160ms compositor exit transition.
      _selectPopCloseTimer = setTimeout(function() {
        _selectPopCloseTimer = null;
        if (node && node.parentNode) node.parentNode.removeChild(node);
        if (_selectPopClosingEl === node) _selectPopClosingEl = null;
      }, 180);
    }
    function positionSelectPopup() {
      if (!_selectPopEl) return;
      var rect = _selectPopAnchor && _selectPopAnchor.getBoundingClientRect();
      var viewport = window.visualViewport;
      var visibleTop = viewport ? viewport.offsetTop : 0;
      var visibleLeft = viewport ? viewport.offsetLeft : 0;
      var visibleHeight = viewport ? viewport.height : window.innerHeight;
      var visibleWidth = viewport ? viewport.width : window.innerWidth;
      var width = Math.max(48, Math.min(visibleWidth - 24, Math.max(rect ? rect.width : 260, 260)));
      var left = rect ? Math.max(visibleLeft + 12, Math.min(rect.left, visibleLeft + visibleWidth - width - 12)) : visibleLeft + 12;
      var header = root.querySelector('.ai-chat-header'), composer = root.querySelector('.ai-chat-input-bar');
      var safeTop = Math.max(visibleTop + 12, header ? header.getBoundingClientRect().bottom + 8 : visibleTop + 12);
      var safeBottom = visibleTop + visibleHeight - 12;
      if (composer && _selectPopAnchor && panelShell.contains(_selectPopAnchor)) safeBottom = Math.min(safeBottom, composer.getBoundingClientRect().top - 8);
      if (safeBottom - safeTop < 100) { safeTop = visibleTop + 12; safeBottom = visibleTop + visibleHeight - 12; }
      var maxHeight = Math.max(48, safeBottom - safeTop);
      _selectPopEl.style.width = width + 'px';
      _selectPopEl.style.minWidth = width + 'px';
      _selectPopEl.style.maxHeight = maxHeight + 'px';
      var height = _selectPopEl.offsetHeight;
      var top = rect ? rect.bottom + 6 : visibleTop + 12;
      if (rect && top + height > safeBottom) top = rect.top - height - 8;
      top = Math.max(safeTop, Math.min(top, safeBottom - height));
      _selectPopEl.style.left = left + 'px';
      _selectPopEl.style.top = top + 'px';
    }
    function openSelectPopup(kind, anchor) {
      closeSelectPopup(true);
      _selectPopAnchor = anchor;
      var options = kind === 'model'
        ? buildModelOptions()
        : [
            { value: 'off', label: '关闭', description: '关闭推理模式，直接回复' },
            { value: 'low', label: '轻度', description: '适合简单、明确的问题' },
            { value: 'medium', label: '中度', description: '适合日常讨论与判断' },
            { value: 'high', label: '深度', description: '适合复杂分析与多步任务' },
            { value: 'max', label: '极致', description: '更高推理预算，耗时可能增加' }
          ];
      var current = kind === 'model'
        ? (S.selectedModel || DEFAULT_AI_MODEL)
        : (S.thinkingMode || 'medium');
      var listEl = el('div', { class: 'ai-select-pop-list', role: 'listbox', 'aria-label': kind === 'model' ? '选择模型' : '选择思考程度' });
      if (kind === 'think') { listEl.classList.add('ai-thinking-rail'); listEl.setAttribute('aria-orientation','horizontal'); }
      options.forEach(function(opt) {
        var isOn = String(opt.value) === String(current);
        var item = el('button', {
          type: 'button',
          class: 'ai-select-pop-item' + (isOn ? ' on' : ''),
          role: 'option',
          tabindex: isOn ? '0' : '-1',
          'aria-label': opt.label,
          'aria-selected': isOn ? 'true' : 'false'
        });
        item.dataset.value = opt.value;
        var copy = el('span', {class:'ai-select-option-copy'});
        var title = opt.label, description = opt.description;
        if (kind === 'model') {
          if (opt.value === 'deepseek-flash') { title = 'DeepSeek V4.1 Flash'; description = 'DeepSeek-V4.1-Flash-1017'; }
          else if (opt.value === 'deepseek-v4-pro') { title = 'DeepSeek V4 Pro'; description = 'deepseek-v4-pro'; }
          else if (opt.value === '__add_custom__') { title = '添加自定义模型'; description = '连接你自己的模型服务'; }
          else description = '已保存的模型配置';
        }
        copy.appendChild(el('span', {class:'ai-select-option-title', text:title}));
        copy.appendChild(el('span', {class:'ai-select-option-description', text:description || ''}));
        var check = el('span', {class:'ai-select-pop-check', 'aria-hidden':'true'});
        check.innerHTML = '<svg viewBox="0 0 24 24"><path d="m5 12 4 4L19 6"/></svg>';
        item.append(copy, check);
        item.addEventListener('click', function(ev) {
          ev.preventDefault();
          ev.stopPropagation();
          if (!_selectPopEl || !_selectPopEl.contains(item)) return;
          applySelectChoice(kind, opt.value);
        });
        listEl.appendChild(item);
      });
      _selectPopEl = el('div', { class: 'ai-select-pop', id: 'aiSelectPopup', role: 'dialog', 'aria-modal': 'false', 'aria-label': kind === 'model' ? '选择模型' : '选择思考程度' });
      _selectPopEl.__focusReturnTarget = anchor;
      if (anchor) { anchor.setAttribute('aria-expanded', 'true'); anchor.setAttribute('aria-controls', 'aiSelectPopup'); }
      var heading = el('div', { class: 'ai-select-pop-heading' });
      heading.appendChild(el('span', { text: kind === 'model' ? '选择模型' : '选择思考程度' }));
      var closeButton = el('button', { type: 'button', class: 'ai-select-pop-close', 'aria-label': '关闭' });
      closeButton.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
      closeButton.addEventListener('click', function(event) {
        event.preventDefault(); event.stopPropagation(); closeSelectPopup(false, true);
      });
      heading.appendChild(closeButton);
      _selectPopEl.appendChild(heading);
      _selectPopEl.appendChild(listEl);
      if (kind === 'think') {
        _selectPopEl.classList.add('ai-thinking-picker');
        var effortNote = el('p',{class:'ai-thinking-choice-note',text:(options.find(function(option){return option.value===current;})||options[2]).description});
        _selectPopEl.appendChild(effortNote);
        var effortIndicator = el('span',{class:'ai-thinking-indicator','aria-hidden':'true'});
        listEl.appendChild(effortIndicator);
        if (window.xtjInstallSelectionRail) _selectPopEl.__thinkingRail = window.xtjInstallSelectionRail({
          rail:listEl,indicator:effortIndicator,buttons:'[role="option"]',axis:'x',
          selected:function(){return listEl.querySelector('[aria-selected="true"]');},
          select:function(button){applySelectChoice('think',button.dataset.value);}
        });
      }
      document.body.appendChild(_selectPopEl);
      positionSelectPopup();
      _selectPopEl.classList.add('is-open');
      var selected = listEl.querySelector('[aria-selected="true"]') || listEl.firstChild;
      if (selected) { selected.tabIndex = 0; selected.focus({ preventScroll: true }); selected.scrollIntoView({ block: 'nearest' }); }
      listEl.addEventListener('keydown', function(event) {
        var items = Array.from(listEl.querySelectorAll('[role="option"]'));
        var index = items.indexOf(document.activeElement), next;
        if (event.key === 'ArrowDown' || kind === 'think' && event.key === 'ArrowRight') next = (index + 1) % items.length;
        else if (event.key === 'ArrowUp' || kind === 'think' && event.key === 'ArrowLeft') next = (index - 1 + items.length) % items.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = items.length - 1;
        else return;
        event.preventDefault();
        items.forEach(function(item, i) { item.tabIndex = i === next ? 0 : -1; });
        items[next].focus({ preventScroll: true }); items[next].scrollIntoView({ block: 'nearest' });
      });
    }
    function applySelectChoice(kind, value) {
      closeSelectPopup(false, value !== '__add_custom__');
      if (kind === 'model') {
        if (value === '__add_custom__') { showCustomModelModal(); return; }
        if (value && value !== S.selectedModel) {
          S.selectedModel = value;
          if (window.XTJHaptics) window.XTJHaptics.play('selection');
          S._userPickedModel = true;
          try { scopedStorageSet('xtj_ai_model', value); } catch (err) {}
          notify('模型：' + (isCustomModelId(value) ? customModelDisplayName(value) : (modelLabels[value] || value)));
        }
        updateModelUI(true);
      } else {
        if (value && value !== S.thinkingMode) {
          S.thinkingMode = value;
          if (window.XTJHaptics) window.XTJHaptics.play('selection');
          S._userPickedThinkingMode = true;
          try { localStorage.setItem('xtj_ai_thinking_mode', value); } catch (err) {}
          notify('思考程度：' + (thinkLabels[value] || value));
        }
        updateThinkUI(true);
      }
    }
    document.addEventListener('pointerdown', function(ev) {
      if (!_selectPopEl) return;
      if (_selectPopEl.contains(ev.target)) return;
      closeSelectPopup();
    }, { capture: true, signal: panelAbortController.signal });
    document.addEventListener('keydown', function(ev) {
      if (!_selectPopEl) return;
      if (ev.key === 'Escape') { ev.preventDefault(); ev.stopImmediatePropagation(); closeSelectPopup(false, true); }
    }, { capture: true, signal: panelAbortController.signal });

    function openPanel() {
      if (panelOpen) return;
      if (closeTimer) {
        clearTimeout(closeTimer);
        closeTimer = null;
      }
      if (window.xtjMorph && typeof window.xtjMorph.abort === 'function') {
        try { window.xtjMorph.abort(panelShell, { suppressHide: true }); } catch (_eAbort) {}
      }
      panelOpen = true;
      panelClosing = false;
      showPanelPage('primary');
      updateModelUI();
      updateThinkUI();
      updateSearchStatus();
      fetchAiQuota(true);
      renderQuotaUI(true);
      var btnRect = positionPanel();
      panelShell.style.pointerEvents = '';
      panelShell.classList.remove('is-closing');
      panelShell.classList.add('is-opening', 'open');
      if (plusScrim) plusScrim.classList.add('open');
      panelShell.inert = false;
      panelShell.setAttribute('aria-hidden', 'false');
      plusBtn.classList.add('active');
      plusWrap.classList.add('is-open');
      plusBtn.setAttribute('aria-expanded', 'true');
      // Clear the temporary motion hint after the continuous spring transition.
      closeTimer = setTimeout(function() {
        panelShell.classList.remove('is-opening');
        closeTimer = null;
      }, 272); // 340 × 0.8：与 morph speed:0.8 保持一致
      // 从「+」按钮长出来（共用 xtjMorph）：窗口外框从按钮的矩形连续变到最终矩形。
      // 复用 positionPanel 已读取的 btnRect，去掉多余强制回流（offsetWidth）与 cover DOM 插拔。
      try {
        var morphFrom = window.xtjMorph && !prefersReducedMotion() && window.xtjMorph.motionOk()
          ? (btnRect && btnRect.width >= 4 && btnRect.height >= 4 ? btnRect : window.xtjMorph.rectOfElement(plusBtn))
          : null;
        if (morphFrom) { window.xtjMorph.open(panelShell, { rect: morphFrom, speed: 0.8, cover: false }); }
      } catch (eMorph) {}
    }

    function closePanel(animate) {
      if (!panelOpen && !panelClosing) return;
      if (!panelOpen && panelClosing && animate !== false) return;
      closeSelectPopup();
      panelClosing = true;
      panelOpen = false;
      if (plusScrim) plusScrim.classList.remove('open');
      panelShell.inert = true;
      panelShell.style.pointerEvents = 'none';
      panelShell.setAttribute('aria-hidden', 'true');
      plusBtn.classList.remove('active');
      plusWrap.classList.remove('is-open');
      plusBtn.setAttribute('aria-expanded', 'false');
      // 收回「+」按钮里：不先切 is-closing 再切回 open（消除多余样式重算），
      // 且把子页重置 showPanelPage('primary') 放到动画结束后的 hide 回调里执行，避免关闭首帧触发布局回流。
      if (animate !== false && !prefersReducedMotion() && window.xtjMorph && window.xtjMorph.motionOk()) {
        var morphTo = window.xtjMorph.rectOfElement(plusBtn);
        if (morphTo) {
          panelShell.classList.remove('is-opening', 'is-closing');
          panelShell.classList.add('open');
          var morphHandle = window.xtjMorph.close(panelShell, { rect: morphTo, speed: 0.8, cover: false, hide: function() {
            panelShell.style.pointerEvents = '';
            panelShell.classList.remove('open', 'is-closing');
            panelClosing = false;
            if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
            showPanelPage('primary');
          } });
          if (morphHandle) return;
        }
      }
      panelShell.style.pointerEvents = '';
      panelShell.classList.remove('is-opening', 'open');
      panelShell.classList.add('is-closing');
      showPanelPage('primary');
      if (animate === false || prefersReducedMotion()) {
        panelShell.classList.remove('is-closing');
        panelClosing = false;
        if (closeTimer) {
          clearTimeout(closeTimer);
          closeTimer = null;
        }
        return;
      }
      if (closeTimer) clearTimeout(closeTimer);
      // A new open action can reverse the exit from its current pose.
      closeTimer = setTimeout(function() {
        panelShell.classList.remove('is-closing');
        panelClosing = false;
        closeTimer = null;
      }, 184); // 230 × 0.8：与 morph speed:0.8 保持一致
    }

    function closeInviteModal() {
      var m = document.getElementById('aiInviteModal');
      if (m && typeof m.__xtjAiDispose === 'function') m.__xtjAiDispose(false);
      else if (m) m.remove();
    }

    function showInviteCodeModal() {
      try { closeInviteModal(); } catch (e0) {}
      var modal = document.createElement('div');
      modal.id = 'aiInviteModal';
      modal.className = 'ai-invite-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'aiInviteModalTitle');
      modal.innerHTML =
        '<div class="ai-invite-modal-box">' +
          '<div class="ai-invite-modal-hero" aria-hidden="true">' +
            '<span class="ai-invite-modal-hero-badge">PRO</span>' +
            '<p class="ai-invite-modal-hero-sub">解锁更高额度</p>' +
          '</div>' +
          '<div class="ai-invite-modal-body">' +
            '<h3 id="aiInviteModalTitle" class="ai-invite-modal-title">输入邀请码</h3>' +
            '<p class="ai-invite-modal-tip">向管理员获取邀请码，激活后立即生效</p>' +
            '<label class="ai-invite-code-label" for="aiInviteCodeInput">邀请码</label>' +
            '<input type="text" id="aiInviteCodeInput" class="ai-invite-code-input" placeholder="请输入邀请码" autocomplete="off" maxlength="16" autocapitalize="characters" spellcheck="false" inputmode="text" />' +
            '<div class="ai-invite-code-feedback" id="aiInviteCodeFeedback" aria-live="polite"></div>' +
          '</div>' +
          '<div class="ai-invite-modal-foot">' +
            '<button type="button" class="ai-invite-modal-btn ai-invite-modal-cancel">取消</button>' +
            '<button type="button" class="ai-invite-modal-btn ai-invite-modal-confirm" id="aiInviteConfirmBtn">立即激活</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
      requestAnimationFrame(function() {
        try { modal.classList.add('is-ready'); } catch (eR) {}
      });

      var input = modal.querySelector('#aiInviteCodeInput');
      var feedback = modal.querySelector('#aiInviteCodeFeedback');
      var confirmBtn = modal.querySelector('#aiInviteConfirmBtn');
      var validating = false;
      var validateTimer = null;
      var validCodeInfo = null;
      var validateSeq = 0;
      var modalOwner = bindAiModalIdentity(modal, function() {
        if (validateTimer) clearTimeout(validateTimer);
        validateTimer = null;
        validateSeq += 1;
        validCodeInfo = null;
      });

      function close() {
        modalOwner.close(true);
      }
      modal.querySelector('.ai-invite-modal-cancel').addEventListener('click', close);
      modal.addEventListener('click', function(e) { if (e.target === modal) close(); });
      modal.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') close();
        if (e.key === 'Enter' && e.target === input) doRedeem();
      });

      function doValidate() {
        if (!modalOwner.current() || validating) return;
        var code = String(input.value || '').trim().toUpperCase();
        feedback.className = 'ai-invite-code-feedback';
        if (!code) { feedback.textContent = ''; return; }
        validating = true;
        var seq = ++validateSeq;
        feedback.textContent = '校验中…';
        apiRequest('POST', '/invite/validate', { code: code })
          .then(function(r) {
            if (!modalOwner.current() || seq !== validateSeq) return;
            validating = false;
            // 兼容 data 包一层 / 扁平两种返回
            var payload = (r && r.data) || r || {};
            if (payload && payload.ok) {
              validCodeInfo = payload;
              feedback.className = 'ai-invite-code-feedback is-ok';
              feedback.textContent = payload.message || '邀请码有效，可以激活';
            } else {
              validCodeInfo = null;
              feedback.className = 'ai-invite-code-feedback is-bad';
              feedback.textContent = (payload && (payload.message || payload.error)) || '邀请码无效';
            }
          })
          .catch(function() {
            if (!modalOwner.current() || seq !== validateSeq) return;
            validating = false;
            validCodeInfo = null;
            feedback.className = 'ai-invite-code-feedback is-bad';
            feedback.textContent = '校验失败，请稍后重试';
          });
      }

      input.addEventListener('input', function() {
        if (!modalOwner.current()) return;
        validateSeq += 1;
        validating = false;
        // 输入时自动转大写，去掉空格
        var raw = String(input.value || '').toUpperCase().replace(/\s+/g, '');
        if (input.value !== raw) input.value = raw;
        validCodeInfo = null;
        if (validateTimer) clearTimeout(validateTimer);
        var code = raw.trim();
        feedback.className = 'ai-invite-code-feedback';
        if (!code) { feedback.textContent = ''; return; }
        validateTimer = setTimeout(doValidate, 280);
      });

      function doRedeem() {
        if (!modalOwner.current() || confirmBtn.disabled) return;
        var code = String(input.value || '').trim().toUpperCase();
        if (!code) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '请输入邀请码'; return; }
        confirmBtn.disabled = true;
        confirmBtn.textContent = '激活中…';
        apiRequest('POST', '/invite/redeem', { code: code })
          .then(function(r) {
            if (!modalOwner.current()) return;
            confirmBtn.disabled = false;
            confirmBtn.textContent = '立即激活';
            var payload = (r && r.data) || r || {};
            if (payload && payload.ok) {
              close();
              // 只有「首次真正开通」才弹庆祝；已激活过该码只 toast，不再弹窗
              var celebrate = !payload.already_redeemed;
              if (payload.quota) applyQuota(payload.quota, { forceCeremony: celebrate, skipRefetch: true });
              else fetchAiQuota(true).then(function(q) {
                if (modalOwner.identityCurrent() && q && q.is_pro) applyQuota(q, { forceCeremony: celebrate, skipRefetch: true });
              });
              notify(payload.already_redeemed ? '你已激活过该码，Pro 仍有效' : 'Pro 开通成功，额度已刷新');
            } else {
              feedback.className = 'ai-invite-code-feedback is-bad';
              feedback.textContent = (payload && (payload.message || payload.error)) || '激活失败';
              setTimeout(function() { if (modalOwner.current()) fetchAiQuota(true); }, 300);
            }
          })
          .catch(function() {
            if (!modalOwner.current()) return;
            confirmBtn.disabled = false;
            confirmBtn.textContent = '立即激活';
            feedback.className = 'ai-invite-code-feedback is-bad';
            feedback.textContent = '激活失败，请稍后重试';
          });
      }

      confirmBtn.addEventListener('click', doRedeem);
      setTimeout(function() { if (modalOwner.current()) { try { input.focus(); } catch (e1) {} } }, 30);
    }

    // ★ 新增：添加/管理自定义第三方模型（千问/豆包/DeepSeek/Kimi/智谱/OpenAI/自定义）
    //   密钥通过既有账号加密同步；保存后立即在模型下拉中可选。
    function showCustomModelModal() {
      try { var _old = document.getElementById('aiCustomModelModal'); if (_old) { if (_old.__xtjAiDispose) _old.__xtjAiDispose(false); else _old.remove(); } } catch (eOld) {}

      var providerOptions = '';
      for (var pi = 0; pi < CUSTOM_MODEL_PROVIDERS.length; pi++) {
        var pp = CUSTOM_MODEL_PROVIDERS[pi];
        providerOptions += '<option value="' + pp.key + '">' + pp.label + '</option>';
      }

      var modal = document.createElement('div');
      modal.id = 'aiCustomModelModal';
      modal.className = 'ai-invite-modal ai-custommodel-modal';
      modal.setAttribute('role', 'dialog');
      modal.setAttribute('aria-modal', 'true');
      modal.setAttribute('aria-labelledby', 'aiCustomModelTitle');
      modal.innerHTML =
        '<div class="ai-invite-modal-box ai-custommodel-box">' +
          '<div class="ai-invite-modal-body ai-custommodel-body">' +
            '<h3 id="aiCustomModelTitle" class="ai-invite-modal-title">添加自定义模型</h3>' +
            '<p class="ai-invite-modal-tip">选择服务商并填入 API Key，即可直接调用第三方 AI 模型。普通第三方 Key 会加密保存到账号，但浏览器会保留本机明文缓存。OpenRouter 使用站长后端 Key，不下发到浏览器；固定免费模型，不回退付费版。</p>' +
            '<label class="ai-invite-code-label" for="aiCmProvider">服务商</label>' +
            '<select id="aiCmProvider" class="ai-cm-select">' + providerOptions + '</select>' +
            '<label class="ai-invite-code-label" for="aiCmLabel">显示名称（便于自己辨认，可选）</label>' +
            '<input type="text" id="aiCmLabel" class="ai-invite-code-input ai-cm-input" placeholder="如：我的千问" autocomplete="off" spellcheck="false" maxlength="40" />' +
            '<label class="ai-invite-code-label" for="aiCmApiKey">API Key</label>' +
            '<input type="password" id="aiCmApiKey" class="ai-invite-code-input ai-cm-input" placeholder="sk-…" autocomplete="off" spellcheck="false" />' +
            '<button type="button" class="ai-invite-modal-btn ai-cm-balance" id="aiCmBalanceBtn" hidden>查询余额</button>' +
            '<div id="aiCmBalanceBox" class="ai-cm-balance-box" role="status" aria-live="polite"></div>' +
            '<label class="ai-invite-code-label" for="aiCmModel">模型名称（可从候选选择或手动填写）</label>' +
            '<input type="text" id="aiCmModel" class="ai-invite-code-input ai-cm-input" list="aiCmModelList" placeholder="如 qwen-plus" autocomplete="off" spellcheck="false" maxlength="64" />' +
            '<datalist id="aiCmModelList"></datalist>' +
            '<label class="ai-invite-code-label" for="aiCmBase">接口地址（OpenAI 兼容，一般无需修改）</label>' +
            '<input type="text" id="aiCmBase" class="ai-invite-code-input ai-cm-input" placeholder="https://…/v1" autocomplete="off" spellcheck="false" />' +
            '<button type="button" class="ai-invite-modal-btn ai-cm-check" id="aiCmCheckBtn">检测模型能力</button>' +
            '<p class="ai-checkpoint-note">手动检测会向当前服务商发送最多 5 个短请求，可能消耗少量模型额度。</p>' +
            '<p class="ai-checkpoint-note" id="aiCmProviderNote" hidden></p>' +
            '<div id="aiCmCapabilities" class="ai-cm-capabilities" role="status" aria-live="polite"></div>' +
            '<div class="ai-cm-list" id="aiCmList"></div>' +
            '<div class="ai-invite-code-feedback ai-cm-feedback" id="aiCmFeedback" aria-live="polite"></div>' +
          '</div>' +
          '<div class="ai-invite-modal-foot">' +
            '<button type="button" class="ai-invite-modal-btn ai-cm-edit-cancel" id="aiCmEditCancel" style="display:none">放弃编辑</button>' +
            '<button type="button" class="ai-invite-modal-btn ai-invite-modal-cancel">取消</button>' +
            '<button type="button" class="ai-invite-modal-btn ai-invite-modal-confirm" id="aiCmSaveBtn">保存并使用</button>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
      requestAnimationFrame(function() { try { modal.classList.add('is-ready'); } catch (eR) {} });

      var editingUid = null;
      var providerSelect = modal.querySelector('#aiCmProvider');
      var labelInput = modal.querySelector('#aiCmLabel');
      var apiKeyInput = modal.querySelector('#aiCmApiKey');
      var modelInput = modal.querySelector('#aiCmModel');
      var baseInput = modal.querySelector('#aiCmBase');
      var modelList = modal.querySelector('#aiCmModelList');
      var listBox = modal.querySelector('#aiCmList');
      var feedback = modal.querySelector('#aiCmFeedback');
      var saveBtn = modal.querySelector('#aiCmSaveBtn');
      var editCancelBtn = modal.querySelector('#aiCmEditCancel');
      var titleEl = modal.querySelector('#aiCustomModelTitle');
      var capabilityAbort = null, capabilitySeq = 0;
      var balanceAbort = null, balanceSeq = 0;
      var checkBtn = modal.querySelector('#aiCmCheckBtn'), capabilityBox = modal.querySelector('#aiCmCapabilities');
      var balanceBtn = modal.querySelector('#aiCmBalanceBtn'), balanceBox = modal.querySelector('#aiCmBalanceBox');
      function resetBalanceUI() {
        balanceSeq++;
        if (balanceAbort) { try { balanceAbort.abort(); } catch (_) {} balanceAbort = null; }
        if (balanceBtn) { balanceBtn.disabled = false; balanceBtn.textContent = '查询余额'; }
        if (balanceBox) balanceBox.textContent = '';
      }
      var modalOwner = bindAiModalIdentity(modal,function() { capabilitySeq++; if (capabilityAbort) capabilityAbort.abort(); resetBalanceUI(); });
      function testConfig() { var managed = providerSelect.value === 'openrouter',key=apiKeyInput.value.trim(); return {provider:providerSelect.value,model:modelInput.value.trim(),api_key:managed ? undefined : key||undefined,model_uid:managed ? OPENROUTER_MODEL_UID : !key&&editingUid ? editingUid : undefined,config_revision:!key&&editingUid&&findCustomModel(editingUid)?findCustomModel(editingUid).config_revision:undefined,base_url:baseInput.value.trim()}; }
      [providerSelect,modelInput,apiKeyInput,baseInput].forEach(function(field) { field.addEventListener('input', invalidateCapability); field.addEventListener('change', invalidateCapability); });
      function invalidateCapability() { capabilitySeq++; if (capabilityAbort) capabilityAbort.abort(); checkBtn.disabled = false; checkBtn.textContent = '检测模型能力'; capabilityBox.replaceChildren(); resetBalanceUI(); }
      checkBtn.addEventListener('click', async function() {
        var config = testConfig();
        if (!config.model || !config.api_key && !config.model_uid && config.provider !== 'openrouter' || !config.base_url) { capabilityBox.textContent = '请先填入模型名称、Key 和接口地址。'; return; }
        if (capabilityAbort) capabilityAbort.abort(); capabilityAbort = new AbortController();
        var seq = ++capabilitySeq, key = capabilityKey(config);
        checkBtn.disabled = true; checkBtn.textContent = '正在检测…'; capabilityBox.textContent = '正在检查对话、工具、图片、思考与流式输出…';
        var result = await apiRequest('POST','/models/check',config,{timeoutMs:70000,signal:capabilityAbort.signal});
        if (!modalOwner.current() || seq !== capabilitySeq || key !== capabilityKey(testConfig())) return;
        checkBtn.disabled = false; checkBtn.textContent = '重新检测'; capabilityBox.replaceChildren();
        var results = result && result.ok && result.data && result.data.results;
        if (!Array.isArray(results)) { capabilityBox.textContent = describeError(result,'能力检测失败，请检查配置后重试'); return; }
        var names = {chat:'基础对话',tools:'工具调用',vision:'图片理解',reasoning:'思考能力',streaming:'流式输出'};
        var statuses = {passed:'实测通过',failed:'实测失败',unconfirmed:'未确认'};
        var list = el('ul');
        results.forEach(function(item) { var row = el('li',{text:(names[item.name] || item.name) + '：' + (statuses[item.status] || '未确认') + ' · ' + String(item.detail || ''),'data-status':item.status}); list.appendChild(row); });
        capabilityBox.appendChild(list); capabilityBox.appendChild(el('p',{class:'ai-checkpoint-note',text:'结果仅代表本次配置与测试样本；未确认的能力不会标为支持。修改配置后请重新检测。'}));
        capabilityBox.scrollIntoView({block:'nearest',inline:'nearest',behavior:prefersReducedMotion() ? 'auto' : 'smooth'});
        modelCapabilityCache.set(key,{reasoning:results.some(function(item) { return item.name === 'reasoning' && item.status === 'passed'; })});
        if (modelCapabilityCache.size > 40) modelCapabilityCache.delete(modelCapabilityCache.keys().next().value);
      });

      // ★ 2026-12-02：BYOK 余额查询（Key 仅内存转发，不落盘）。
      if (balanceBtn) balanceBtn.addEventListener('click', async function() {
        var key = String(apiKeyInput.value || '').trim();
        if (balanceAbort) { try { balanceAbort.abort(); } catch (_) {} balanceAbort = null; }
        var seq = ++balanceSeq;
        balanceBox.textContent = '';
        if (!key) { balanceBox.textContent = '请先填写 DeepSeek API Key'; return; }
        balanceAbort = new AbortController();
        balanceBtn.disabled = true; balanceBtn.textContent = '查询中…';
        try {
          var r = await apiRequest('POST', '/deepseek/balance', { api_key: key }, { timeoutMs: 20000, signal: balanceAbort.signal });
          if (!modalOwner.current() || seq !== balanceSeq || key !== String(apiKeyInput.value || '').trim()) return;
          if (!r || !r.ok || !r.data || !r.data.ok) {
            balanceBox.textContent = describeError(r, '余额查询失败');
            return;
          }
          var infos = (r.data.balance_infos || []).map(function(bi) {
            return (bi.currency || '') + '：总额 ' + (bi.total_balance || '0') + ' · 赠金 ' + (bi.granted_balance || '0') + ' · 充值 ' + (bi.topped_up_balance || '0');
          }).join('\n');
          balanceBox.textContent = (r.data.is_available ? '可正常使用' : '余额不足') + (infos ? '\n' + infos : '');
        } catch (e) {
          if (!modalOwner.current() || seq !== balanceSeq) return;
          balanceBox.textContent = '余额查询失败，请稍后重试';
        } finally {
          if (seq === balanceSeq && balanceBtn) {
            balanceBtn.disabled = false; balanceBtn.textContent = '查询余额';
          }
        }
      });

      function currentProvider() {
        var key = providerSelect.value;
        for (var i = 0; i < CUSTOM_MODEL_PROVIDERS.length; i++) {
          if (CUSTOM_MODEL_PROVIDERS[i].key === key) return CUSTOM_MODEL_PROVIDERS[i];
        }
        return null;
      }
      function refreshModelCandidates() {
        var p = currentProvider();
        var arr = (p && p.models) || [];
        modelList.innerHTML = arr.map(function(mm) { return '<option value="' + mm + '"></option>'; }).join('');
      }
      function syncProviderUI() {
        var p = currentProvider();
        var isCustom = !!(p && p.key === 'custom');
        var managed = !!(p && p.key === 'openrouter');
        // ★ 2026-12-02：DeepSeek 自定义 Key 支持查询个人余额。
        if (balanceBtn) balanceBtn.hidden = !(p && p.key === 'deepseek');
        apiKeyInput.disabled = managed; modelInput.readOnly = managed; baseInput.readOnly = managed; labelInput.disabled = managed;
        var providerNote = modal.querySelector('#aiCmProviderNote');
        providerNote.hidden = !managed;
        providerNote.textContent = '限时免费开放中，Key 由后端环境变量保管，浏览器不保存密钥。免费额度与频率由 OpenRouter 侧限制，能力需手动实测。停止会断开网站接收，模型服务端可能继续生成，已发出的免费请求不会保证退还。此模式仅使用免费网页搜索，不自动调用付费搜索接口。';
        // 托管模型的标识以服务端下发为准（后端 OPENROUTER_MODEL 可切换免费模型）。
        if (managed) {
          var managedCfg = findCustomModel(OPENROUTER_MODEL_UID);
          apiKeyInput.value = '';
          modelInput.value = (managedCfg && managedCfg.model) || managedCatalogModel() || '';
          baseInput.value = p.base; modelInput.dataset.auto = '1'; baseInput.dataset.auto = '1';
        }
        // 接口地址始终可查看/修改；预置服务商默认填官方地址，自定义服务商必填
        baseInput.placeholder = (p && p.base) ? p.base : 'https://…/v1';
        if (!isCustom && p) {
          if (!baseInput.value || baseInput.dataset.auto === '1') baseInput.value = p.base || '';
          if (p.defaultModel && (!modelInput.value || modelInput.dataset.auto === '1') && !editingUid) {
            modelInput.value = p.defaultModel;
            modelInput.dataset.auto = '1';
          }
        }
        if (isCustom && !editingUid && (!modelInput.value || modelInput.dataset.auto === '1')) {
          modelInput.value = '';
          modelInput.dataset.auto = '1';
        }
        apiKeyInput.placeholder = managed ? '已由后端安全配置（限时免费）' : p && p.key === 'openai' ? 'sk-…' : '请输入 API Key';
        refreshModelCandidates();
      }
      providerSelect.addEventListener('change', function() {
        if (!modalOwner.current()) return;
        baseInput.dataset.auto = '1';
        if (!editingUid) modelInput.dataset.auto = '1';
        syncProviderUI();
      });
      modelInput.addEventListener('input', function() { modelInput.dataset.auto = '0'; });
      baseInput.addEventListener('input', function() { baseInput.dataset.auto = '0'; });

      function renderList() {
        if (!modalOwner.current()) return;
        var customs = loadCustomModels();
        if (!customs.length) {
          listBox.innerHTML = '<div class="ai-cm-empty">还没有自定义模型，先添加一个吧</div>';
          return;
        }
        var html = '';
        for (var i = 0; i < customs.length; i++) {
          var m = customs[i];
          // ★ 修复 P-04（存储型 XSS）：m.uid 会经 syncCustomModelsFromServer 从服务端
          //   同步下来且未做格式校验，此前直接拼进 data-uid="..."。若 uid 形如
          //   `" onmouseover="alert(1)` 即可突破属性边界注入事件处理器（同源存储型 XSS）。
          //   修法：不再把不可信 uid 写入 DOM，改用数组下标作为索引桥；
          //   uid 仅保留在闭包内（下方 items 遍历时通过 customs[idx] 取回真实对象），
          //   既彻底消除注入面，也避免净化 uid 导致 findCustomModel 失配。
          html += '<div class="ai-cm-item" data-cm-idx="' + i + '">' +
                    '<div class="ai-cm-item-info"><div class="ai-cm-item-name"></div><div class="ai-cm-item-sub"></div></div>' +
                    '<button type="button" class="ai-cm-item-edit" title="编辑" aria-label="编辑">' +
                      '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>' +
                      '<span>编辑</span>' +
                    '</button>' +
                    '<button type="button" class="ai-cm-item-del" title="删除" aria-label="删除">' +
                      '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>' +
                      '<span>删除</span>' +
                    '</button>' +
                  '</div>';
        }
        listBox.innerHTML = html;
        var items = listBox.querySelectorAll('.ai-cm-item');
        for (var j = 0; j < items.length; j++) {
          (function(item) {
            // ★ P-04：通过下标取回真实记录（customs 是渲染时的权威快照），
            //   绝不把 DOM 属性里的字符串当作 uid 使用。
            var _idx = parseInt(item.getAttribute('data-cm-idx'), 10);
            var _rec = (isFinite(_idx) && customs[_idx]) ? customs[_idx] : null;
            var uid = _rec ? _rec.uid : '';
            if (!uid) return;
            var m = findCustomModel(uid);
            var nameEl = item.querySelector('.ai-cm-item-name');
            var subEl = item.querySelector('.ai-cm-item-sub');
            if (m) {
              nameEl.textContent = (m.label || m.model || '自定义模型') + (m.providerLabel ? ' · ' + m.providerLabel : '');
              subEl.textContent = (m.model || '') + (m.providerLabel ? ' ｜ ' + m.providerLabel : '');
            }
            item.querySelector('.ai-cm-item-del').hidden = !!(m && m.server_managed);
            item.querySelector('.ai-cm-item-del').addEventListener('click', function(e) {
              e.stopPropagation();
              doDelete(uid);
            });
            var editBtn = item.querySelector('.ai-cm-item-edit');
            if (editBtn) editBtn.addEventListener('click', function(e) {
              e.stopPropagation();
              startEdit(uid);
            });
            item.addEventListener('click', function() {
              if (!modalOwner.current()) return;
              // 点击条目主体 = 切换使用该模型
              S.selectedModel = CUSTOM_MODEL_PREFIX + uid;
              S._userPickedModel = true;
              try { scopedStorageSet('xtj_ai_model', S.selectedModel); } catch (err) {}
              updateModelUI(true);
              notify('已切换到：' + (m ? (m.label || m.model) : '自定义模型'));
              close();
            });
          })(items[j]);
        }
      }

      function startEdit(uid) {
        if (!modalOwner.current()) return;
        var m = findCustomModel(uid);
        if (!m) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '未找到该模型配置'; return; }
        editingUid = uid;
        var matched = 'custom';
        for (var k = 0; k < CUSTOM_MODEL_PROVIDERS.length; k++) { if (CUSTOM_MODEL_PROVIDERS[k].key === m.provider) { matched = m.provider; break; } }
        providerSelect.value = matched;
        labelInput.value = (m.label && m.label !== m.model) ? m.label : '';
        // ★ 2026-09-26（审计 P1-10 配套）：编辑时不再把明文 API Key 回填到输入框
        //   （避免截图/插件/XSS 直接拿走凭据，也避免"看起来能改却改错"）。改为
        //   "留空即保持原 Key"，需要轮换时用户自行粘贴新 Key。
        apiKeyInput.value = '';
        apiKeyInput.dataset.keepExisting = '1';
        apiKeyInput.placeholder = '留空表示保持原 API Key 不变';
        modelInput.value = m.model || '';
        modelInput.dataset.auto = '0';
        baseInput.value = m.base_url || '';
        baseInput.dataset.auto = '0';
        syncProviderUI();
        resetBalanceUI();
        titleEl.textContent = '编辑自定义模型';
        saveBtn.textContent = '保存修改';
        editCancelBtn.style.display = '';
        feedback.className = 'ai-invite-code-feedback';
        feedback.textContent = '正在编辑：' + (m.label || m.model || '自定义模型') + '（保存后即时生效）';
        try { modal.querySelector('.ai-custommodel-body').scrollTop = 0; } catch (eS) {}
        setTimeout(function() { if (modalOwner.current()) { try { modelInput.focus(); } catch (eF) {} } }, 30);
      }
      function resetForm() {
        editingUid = null;
        providerSelect.value = CUSTOM_MODEL_PROVIDERS[0].key;
        labelInput.value = '';
        apiKeyInput.value = '';
        delete apiKeyInput.dataset.keepExisting;
        apiKeyInput.placeholder = '请输入 API Key';
        modelInput.value = '';
        modelInput.dataset.auto = '1';
        baseInput.value = '';
        baseInput.dataset.auto = '1';
        syncProviderUI();
        resetBalanceUI();
        titleEl.textContent = '添加自定义模型';
        saveBtn.textContent = '保存并使用';
        editCancelBtn.style.display = 'none';
        feedback.className = 'ai-invite-code-feedback';
        feedback.textContent = '';
      }

      async function doDelete(uid) {
        if (!modalOwner.current() || findCustomModel(uid) && findCustomModel(uid).server_managed) return;
        var customs = loadCustomModels();
        var idx = -1;
        for (var i = 0; i < customs.length; i++) { if (customs[i].uid === uid) { idx = i; break; } }
        if (idx < 0) return;
        var removed = customs[idx];
        customs.splice(idx, 1);
        // ★ 2026-09-24 修复（课题②）：删除时写本地墓碑，并随保存一并上报服务端 deleted_uids，
        //   防止服务端历史残留快照把该模型复活。
        markModelUidsDeleted([uid]);
        var savePending = saveCustomModels(customs);
        if (editingUid === uid) resetForm();
        if (S.selectedModel === CUSTOM_MODEL_PREFIX + uid) {
          S.selectedModel = DEFAULT_AI_MODEL;
          try { scopedStorageSet('xtj_ai_model', S.selectedModel); } catch (err) {}
        }
        updateModelUI(true);
        renderList();
        var synced = await savePending;
        if (!modalOwner.current()) return;
        notify(synced ? '已从账号删除：' + (removed ? (removed.label || removed.model) : '该自定义模型') : '已在本机删除，联网后同步到账号');
      }

      function close() {
        modalOwner.close(true);
      }
      modal.querySelector('.ai-invite-modal-cancel').addEventListener('click', close);
      editCancelBtn.addEventListener('click', function() {
        if (!modalOwner.current()) return;
        resetForm();
        setTimeout(function() { if (modalOwner.current()) { try { apiKeyInput.focus(); } catch (e) {} } }, 0);
      });
      // ★ 2026-10-29：自定义模型弹窗不再「点遮罩即关闭」。
      //   现象：手机上弹窗卡片只占 92vw，左右各留约 15px 的遮罩区，用户瞄准输入框
      //   或滚动时手指稍微偏一点就命中遮罩，弹窗瞬间消失、已填的 API Key 与模型名
      //   全部丢失，表现为「添加模型时反复闪退、根本配不完」。
      //   修法：遮罩点击一律忽略，只保留「取消 / 放弃编辑 / Esc」三种显式关闭方式；
      //   同时忽略「按下在卡片内、抬起在遮罩上」的滑动误判。
      var _backdropDownOnMask = false;
      modal.addEventListener('pointerdown', function(e) {
        _backdropDownOnMask = (e.target === modal);
      }, true);
      modal.addEventListener('click', function(e) {
        if (e.target !== modal || !_backdropDownOnMask) return;
        _backdropDownOnMask = false;
        // 保留轻微提示，避免用户以为按钮失灵
        try { notify('点「取消」可退出配置'); } catch (eMask) {}
      });
      modal.addEventListener('keydown', function(e) { if (e.key === 'Escape') close(); });

      saveBtn.addEventListener('click', async function() {
        if (!modalOwner.current()) return;
        var p = currentProvider();
        var apiKey = String(apiKeyInput.value || '').trim();
        if (!p) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '请选择服务商'; return; }
        if (p.key === 'openrouter') {
          saveBtn.disabled = true;
          await fetchServerCustomModels();
          if (!modalOwner.current()) return;
          saveBtn.disabled = false;
          var managedModel = findCustomModel(OPENROUTER_MODEL_UID);
          if (!managedModel || !managedModel.server_managed) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '暂未获取到该免费模型。请确认后端已配置 OPENROUTER_API_KEY 并已重新部署，稍后重试。'; return; }
          S.selectedModel = CUSTOM_MODEL_PREFIX + managedModel.uid; S._userPickedModel = true;
          try { scopedStorageSet('xtj_ai_model',S.selectedModel); } catch (_) {}
          updateModelUI(true); close(); notify('已切换到 MiniMax M3.1 Flash 免费版'); return;
        }

        // ★ 2026-09-26（审计 P1-10 配套）：编辑态留空 = 沿用原有 Key（输入框已不再回填明文）
        var keepExistingKey = false;
        if (!apiKey && editingUid) {
          var _prev = findCustomModel(editingUid);
          if (_prev && (_prev.stored_reference||modelKeyDrafts().has(String(_prev.uid)))) { keepExistingKey = true; }
        }
        if (!apiKey && !keepExistingKey) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '请输入 API Key'; return; }
        var model = String(modelInput.value || '').trim();
        var isCustom = p.key === 'custom';
        if (!model && !isCustom) model = p.defaultModel || '';
        if (!model) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '请输入模型名称'; return; }
        var baseValue = String(baseInput.value || '').trim();
        if (!baseValue) baseValue = isCustom ? '' : (p.base || '');
        if (isCustom && !baseValue) { feedback.className = 'ai-invite-code-feedback is-bad'; feedback.textContent = '请填写接口地址'; return; }
        if(keepExistingKey&&_prev&&(p.key!==_prev.provider||baseValue.replace(/\/+$/,'')!==String(_prev.base_url||'').replace(/\/+$/,''))){feedback.className='ai-invite-code-feedback is-bad';feedback.textContent='更换服务商或接口地址时，请重新输入 API Key';return;}
        var labelVal = String(labelInput.value || '').trim();
        var label = labelVal || model;
        var customs = loadCustomModels();
        var record = {
          provider: p.key,
          providerLabel: p.label,
          label: label,
          api_key: apiKey,
          key_configured: !!(apiKey||keepExistingKey),
          model: model,
          base_url: baseValue
        };
        if (keepExistingKey && _prev) {
          if (_prev.stored_reference) record.stored_reference = _prev.stored_reference;
          if (_prev.config_revision != null) record.config_revision = _prev.config_revision;
          if (_prev.key_hint) record.key_hint = _prev.key_hint;
          if (_prev.reasoning_effort_supported != null) record.reasoning_effort_supported = _prev.reasoning_effort_supported;
        }
        var targetUid = editingUid;
        if (!targetUid && customs.filter(function(m) { return !m.server_managed; }).length >= CUSTOM_MODEL_LIMIT) {
          feedback.className = 'ai-invite-code-feedback is-bad';
          feedback.textContent = '最多保存 ' + CUSTOM_MODEL_LIMIT + ' 个自定义模型，请先删除一个再添加';
          return;
        }
        var existIdx = -1;
        if (targetUid) {
          for (var ei = 0; ei < customs.length; ei++) { if (customs[ei].uid === targetUid) { existIdx = ei; break; } }
        }
        if (targetUid && existIdx >= 0) {
          // 编辑：保留原 uid，覆盖全部可编辑字段，账号侧随之同步更新
          record.uid = targetUid;
          customs[existIdx] = record;
          unmarkModelUidsDeleted([targetUid]); // ★ 重新启用该 uid，清除墓碑
          var editSync = saveCustomModels(customs), editSeq = customModelMutationSeq;
          S.selectedModel = CUSTOM_MODEL_PREFIX + targetUid;
          S._userPickedModel = true;
          try { scopedStorageSet('xtj_ai_model', S.selectedModel); } catch (err) {}
          updateModelUI(true);
          renderList();
          resetForm();
          notify('正在安全保存模型配置到账号…');
          var editSynced = await editSync;
          if (modalOwner.identityCurrent() && editSeq === customModelMutationSeq) {
            notify(editSynced ? '修改已同步到账号：' + label + (keepExistingKey ? '（API Key 未变更）' : '') : '配置待同步；密钥仅暂留本页，请勿刷新后丢失');
          }
        } else {
          record.uid = genCustomModelUid();
          customs.push(record);
          unmarkModelUidsDeleted([record.uid]); // ★ 新 uid 若曾入墓碑，先清除
          var addSync = saveCustomModels(customs), addSeq = customModelMutationSeq;
          var newUid = record.uid;
          S.selectedModel = CUSTOM_MODEL_PREFIX + newUid;
          S._userPickedModel = true;
          try { scopedStorageSet('xtj_ai_model', S.selectedModel); } catch (err) {}
          updateModelUI(true);
          close();
          notify('已添加并切换到：' + label + '，正在同步到账号…');
          var addSynced = await addSync;
          if (modalOwner.identityCurrent() && addSeq === customModelMutationSeq) {
            notify(addSynced ? '模型已同步到账号：' + label : '模型尚未同步；密钥仅暂留本页，请勿刷新后丢失');
          }
        }
      });

      syncProviderUI();
      renderList();
      setTimeout(function() { if (modalOwner.current()) { try { apiKeyInput.focus(); } catch (e1) {} } }, 30);
    }

    function openProCheckout() {
      // 已是 Pro：轻量提示，不阻塞
      if (S.quota && S.quota.is_pro) {
        notify('你已经是 Pro 会员');
        applyQuota(S.quota, { forceCeremony: false, skipRefetch: true });
        fetchAiQuota(true);
        return;
      }
      // 立刻弹出邀请码，额度在后台刷新（避免等网络）
      try { closePanel(false); } catch (e0) {}
      showInviteCodeModal();
      fetchAiQuota(false);
    }

    // ===================== ★ 2026-11-14（用户要求）：自动化 / 定时任务面板 =====================
    // 服务端能力：模型可在对话里自主创建任务（说一句「每天 9 点搜 AI 新闻」即可），
    // 到点由后台常驻调度器联网执行并把简报写回会话。这里提供人工入口：
    // 查看、启停、试跑、删除，以及表单方式手动新建。样式为新增类，不影响既有动画。
    var AUTO_ID = 'aiAutomationModal';
    var AUTO_WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
    function autoEsc(s) {
      return String(s == null ? '' : s).replace(/[&<>"']/g, function(c) {
        return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
      });
    }
    function autoTimeText(iso) {
      if (!iso) return '—';
      var d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      return d.toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
    }
    function autoStatusText(t) {
      if (t.enabled === false) return t.last_status === 'expired' ? '已过期' : '已暂停';
      if (t.last_status === 'error') return '上次失败';
      return '运行中';
    }
    function autoClose() {
      var m = document.getElementById(AUTO_ID);
      if (!m) return;
      if (typeof m.__xtjAiDispose === 'function') m.__xtjAiDispose(false);
      else if (m.parentNode) m.parentNode.removeChild(m);
    }
    function autoApi(method, path, body) {
      return apiRequest(method, '/scheduled-tasks' + path, body, { background: true });
    }
    function autoRenderList(box, tasks, isError) {
      if (!box) return;
      // ★ 第二轮修复（定-5）：加载失败（503 等）别再显示“还没有定时任务”——
      //   用户会以为自己没建过任务。失败时显示错误态 + 重试。
      if (isError) {
        box.innerHTML = '<div class="ai-auto-empty">定时任务列表加载失败，请稍后重试。<br><button type="button" data-auto-retry>重试</button></div>';
        return;
      }
      if (!tasks || !tasks.length) {
        box.innerHTML = '<div class="ai-auto-empty">还没有定时任务。<br>直接在小猫对话框里说一句，例如「每天早上 9 点帮我搜 AI 新闻并整理成简报」，它会自己建好。</div>';
        return;
      }
      box.innerHTML = tasks.map(function(t) {
        var st = autoStatusText(t);
        var cls = t.enabled === false ? ' is-off' : (t.last_status === 'error' ? ' is-error' : '');
        return '<div class="ai-auto-item' + cls + '" data-id="' + autoEsc(t.id) + '">' +
          '<div class="ai-auto-item-head">' +
            '<span class="ai-auto-item-title">' + autoEsc(t.title || '未命名任务') + '</span>' +
            '<span class="ai-auto-item-status">' + autoEsc(st) + '</span>' +
          '</div>' +
          '<div class="ai-auto-item-meta">' + autoEsc(t.schedule_text || '') + ' · 下次 ' + autoEsc(autoTimeText(t.next_run_at)) + '</div>' +
          (t.last_summary ? '<div class="ai-auto-item-last">上次：' + autoEsc(String(t.last_summary).slice(0, 90)) + '</div>' : '') +
          (t.last_status === 'error' && t.last_error ? '<div class="ai-auto-item-err">' + autoEsc(String(t.last_error).slice(0, 120)) + '</div>' : '') +
          '<div class="ai-auto-item-ops">' +
            '<button type="button" data-auto-op="run">试跑</button>' +
            '<button type="button" data-auto-op="toggle">' + (t.enabled === false ? '启用' : '暂停') + '</button>' +
            '<button type="button" data-auto-op="del" class="is-danger">删除</button>' +
          '</div>' +
        '</div>';
      }).join('');
    }
    function openAutomationPanel() {
      if (document.getElementById(AUTO_ID)) return;
      var modal = document.createElement('div');
      modal.id = AUTO_ID;
      modal.className = 'ai-auto-modal';
      modal.innerHTML =
        '<div class="ai-auto-box" role="dialog" aria-modal="true" aria-label="自动化定时任务">' +
          '<div class="ai-auto-head">' +
            '<span class="ai-auto-title">自动化</span>' +
            '<button type="button" class="ai-auto-close" aria-label="关闭">×</button>' +
          '</div>' +
          '<div class="ai-auto-tip">到点自动联网执行，结果写回会话。也可以在对话里直接说「每天 9 点帮我搜 AI 新闻」由小猫自己创建。</div>' +
          '<div class="ai-auto-list" id="aiAutoList"><div class="ai-auto-empty">加载中…</div></div>' +
          '<button type="button" class="ai-auto-new" id="aiAutoNewBtn">＋ 新建定时任务</button>' +
          '<div class="ai-auto-form" id="aiAutoForm" hidden>' +
            '<label class="ai-auto-field"><span>任务标题</span><input type="text" id="aiAutoTitle" maxlength="40" placeholder="如：AI 新闻早报"></label>' +
            '<label class="ai-auto-field"><span>要它做什么</span><textarea id="aiAutoPrompt" rows="3" maxlength="4000" placeholder="每天早上搜一遍 AI 领域的重要新闻，按重要性排序，每条一句话总结并附来源"></textarea></label>' +
            '<label class="ai-auto-field"><span>频率</span>' +
              '<select id="aiAutoKind">' +
                '<option value="daily">每天</option>' +
                '<option value="weekly">每周</option>' +
                '<option value="interval">每隔一段时间</option>' +
                '<option value="once">只执行一次</option>' +
              '</select>' +
            '</label>' +
            '<label class="ai-auto-field" data-kind="daily weekly"><span>时间</span><input type="time" id="aiAutoTime" value="09:00"></label>' +
            '<div class="ai-auto-field" data-kind="weekly"><span>星期</span><div class="ai-auto-week" id="aiAutoWeek">' +
              AUTO_WEEK_CN.map(function(n, i) { return '<button type="button" data-week="' + i + '">' + n + '</button>'; }).join('') +
            '</div></div>' +
            '<label class="ai-auto-field" data-kind="interval"><span>间隔（分钟）</span><input type="number" id="aiAutoInterval" min="5" max="10080" value="60"></label>' +
            '<label class="ai-auto-field" data-kind="once"><span>执行时间</span><input type="datetime-local" id="aiAutoOnce"></label>' +
            '<div class="ai-auto-form-ops">' +
              '<button type="button" class="ai-auto-cancel" id="aiAutoCancel">取消</button>' +
              '<button type="button" class="ai-auto-submit" id="aiAutoSubmit">创建</button>' +
            '</div>' +
          '</div>' +
        '</div>';
      document.body.appendChild(modal);
      var modalOwner = bindAiModalIdentity(modal);

      var listBox = modal.querySelector('#aiAutoList');
      var form = modal.querySelector('#aiAutoForm');
      var kindSel = modal.querySelector('#aiAutoKind');
      var weekPick = {};

      function syncFormKind() {
        var kind = kindSel.value;
        form.querySelectorAll('[data-kind]').forEach(function(el) {
          el.hidden = el.getAttribute('data-kind').split(' ').indexOf(kind) < 0;
        });
      }
      function loadTasks() {
        autoApi('GET', '').then(function(r) {
          if (!modalOwner.current()) return;
          if (r && r.ok && r.data && r.data.ok) autoRenderList(listBox, r.data.tasks || []);
          else autoRenderList(listBox, [], true);
        }).catch(function() { if (modalOwner.current()) autoRenderList(listBox, [], true); });
      }

      modal.addEventListener('click', function(e) {
        if (e.target === modal) { autoClose(); return; }
        if (e.target.closest('.ai-auto-close')) { autoClose(); return; }
        // ★ 第二轮修复（定-5）：加载失败态的重试按钮。
        if (e.target.closest('[data-auto-retry]')) { loadTasks(); return; }
        if (e.target.closest('#aiAutoNewBtn')) {
          form.hidden = !form.hidden;
          syncFormKind();
          return;
        }
        if (e.target.closest('#aiAutoCancel')) { form.hidden = true; return; }
        var weekBtn = e.target.closest('[data-week]');
        if (weekBtn) {
          var w = weekBtn.getAttribute('data-week');
          weekPick[w] = !weekPick[w];
          weekBtn.classList.toggle('is-on', !!weekPick[w]);
          return;
        }
        var opBtn = e.target.closest('[data-auto-op]');
        if (opBtn) {
          var item = opBtn.closest('.ai-auto-item');
          var id = item && item.getAttribute('data-id');
          var op = opBtn.getAttribute('data-auto-op');
          if (!id) return;
          if (op === 'del') {
            askConfirm('删除定时任务', '确定删除这个定时任务？', '删除').then(function(ok) {
              if (!ok || !modalOwner.current()) return;
              opBtn.disabled = true;
              autoApi('DELETE', '/' + encodeURIComponent(id)).then(function(r) {
                if (!modalOwner.current()) return;
                if (r && r.ok && (!r.data || r.data.ok !== false)) {
                  notify('定时任务已删除');
                  loadTasks();
                } else {
                  opBtn.disabled = false;
                  notify((r && r.data && r.data.error) || '删除失败，请稍后重试');
                }
              }).catch(function() {
                if (modalOwner.current()) { opBtn.disabled = false; notify('删除失败，请稍后重试'); }
              });
            });
          } else if (op === 'toggle') {
            var turnOn = opBtn.textContent === '启用';
            opBtn.disabled = true;
            autoApi('POST', '/' + encodeURIComponent(id) + '/toggle', { enabled: turnOn }).then(function(r) {
              if (!modalOwner.current()) return;
              if (r && r.ok && (!r.data || r.data.ok !== false)) {
                loadTasks();
              } else {
                opBtn.disabled = false;
                notify((r && r.data && r.data.error) || '操作失败，请稍后重试');
              }
            }).catch(function() {
              if (modalOwner.current()) { opBtn.disabled = false; notify('操作失败，请稍后重试'); }
            });
          } else if (op === 'run') {
            opBtn.disabled = true;
            opBtn.textContent = '执行中…';
            autoApi('POST', '/' + encodeURIComponent(id) + '/run', {}).then(function(r) {
              if (!modalOwner.current()) return;
              opBtn.disabled = false;
              opBtn.textContent = '试跑';
              if (r && r.ok && r.data && r.data.ok) {
                notify('已执行完成，简报已写回会话');
                loadTasks();
              } else {
                notify((r && r.data && r.data.error) || '执行失败，请稍后再试');
              }
            }).catch(function() {
              if (modalOwner.current()) { opBtn.disabled = false; opBtn.textContent = '试跑'; notify('执行失败，请稍后再试'); }
            });
          }
          return;
        }
        if (e.target.closest('#aiAutoSubmit')) {
          var promptEl = modal.querySelector('#aiAutoPrompt');
          var prompt = (promptEl.value || '').trim();
          if (!prompt) { notify('请填写「要它做什么」'); promptEl.focus(); return; }
          var kind = kindSel.value;
          var payload = {
            prompt: prompt,
            title: (modal.querySelector('#aiAutoTitle').value || '').trim(),
            schedule_kind: kind
          };
          if (kind === 'daily' || kind === 'weekly') {
            payload.daily_time = modal.querySelector('#aiAutoTime').value || '09:00';
          }
          if (kind === 'weekly') {
            var days = Object.keys(weekPick).filter(function(k) { return weekPick[k]; }).map(Number);
            if (!days.length) { notify('请选择星期几'); return; }
            payload.weekdays = days;
          }
          if (kind === 'interval') payload.interval_minutes = parseInt(modal.querySelector('#aiAutoInterval').value, 10) || 60;
          if (kind === 'once') {
            var raw = modal.querySelector('#aiAutoOnce').value;
            if (!raw) { notify('请选择执行时间'); return; }
            var dt = new Date(raw);
            if (isNaN(dt.getTime())) { notify('执行时间无效'); return; }
            payload.run_at = dt.toISOString();
          }
          var submit = e.target.closest('#aiAutoSubmit');
          submit.disabled = true;
          autoApi('POST', '', payload).then(function(r) {
            if (!modalOwner.current()) return;
            submit.disabled = false;
            if (r && r.ok && r.data && r.data.ok) {
              notify('定时任务已创建');
              form.hidden = true;
              modal.querySelector('#aiAutoPrompt').value = '';
              modal.querySelector('#aiAutoTitle').value = '';
              loadTasks();
            } else {
              notify((r && r.data && r.data.error) || '创建失败');
            }
          }).catch(function() { if (modalOwner.current()) { submit.disabled = false; notify('创建失败'); } });
        }
      });
      modal.addEventListener('keydown', function(e) {
        if (e.key === 'Escape') {
          if (document.querySelector('#ppConfirmOverlay.active, .xtj-prompt-overlay')) return;
          e.preventDefault();
          e.stopPropagation();
          autoClose();
        }
      });
      var closeBtnAuto = modal.querySelector('.ai-auto-close');
      if (closeBtnAuto) setTimeout(function() { if (modalOwner.current()) try { closeBtnAuto.focus({ preventScroll: true }); } catch (_) {} }, 20);
      loadTasks();
    }

    plusBtn.addEventListener('click', function(e) {
      e.preventDefault();
      e.stopPropagation();
      if (panelOpen) closePanel();
      else openPanel();
    });

    panelShell.addEventListener('click', function(e) {
      e.stopPropagation();
      // select 自己处理模型/思考，不要拦截
      if (e.target && (e.target.tagName === 'SELECT' || e.target.closest('select'))) return;

      var t = e.target.closest('[data-action]');
      if (!t) return;

      var action = t.getAttribute('data-action');
      if (action === 'close-panel') { closePanel(); plusBtn.focus({preventScroll:true}); return; }
      if (action === 'open-model' || action === 'open-think') {
        // ★ 自定义选项弹层（不再交给系统原生 select）
        openSelectPopup(action === 'open-model' ? 'model' : 'think', t);
        return;
      }
      if (action === 'pro') {
        openProCheckout();
        return;
      }
      if (action === 'upload') {
        closePanel();
        setTimeout(function() {
          var fi = document.getElementById('aiChatFileInp');
          if (fi) fi.click();
        }, 50);
        return;
      }
      if (action === 'automation') {
        // ★ 2026-11-14（用户要求）：自动化 / 定时任务面板
        closePanel();
        setTimeout(function() { openAutomationPanel(); }, 60);
        return;
      }
      if (action === 'search') {
        var mode=networkSettings().networkMode,next=mode==='auto'?'required':mode==='required'?'off':'auto';
        // 修复(bug5)：仅在明确查到额度耗尽时回退；额度未拉到(null)/接口报错时放行。
        if(next==='required'&&S.quota&&searchQuotaExhausted(S.quota)){
          next='off';notify('当前搜索额度不可用，已切换为仅当前资料');
        }
        setNetworkMode(next);
      }
    });

    document.addEventListener('click', function(e) {
      if (!panelOpen) return;
      if (panelShell.contains(e.target) || plusWrap.contains(e.target) || plusBtn.contains(e.target) || e.target === plusBtn) return;
      closePanel();
    }, { signal: panelAbortController.signal });
    document.addEventListener('keydown', function(e) {
      if (e.key === 'Escape' && panelOpen) { closePanel(); plusBtn.focus({ preventScroll: true }); }
    }, { signal: panelAbortController.signal });
    window.addEventListener('resize', function() {
      if (panelOpen) positionPanel();
      positionSelectPopup();
    }, { signal: panelAbortController.signal, passive: true });
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', function() { if (panelOpen) positionPanel(); positionSelectPopup(); }, { signal: panelAbortController.signal, passive: true });
      window.visualViewport.addEventListener('scroll', positionSelectPopup, { signal: panelAbortController.signal, passive: true });
    }

    panelAbortController.signal.addEventListener('abort', function() { closeMoreMenu(false); }, { once: true });
    S._panelAbortController = panelAbortController;
    S._panelCleanup = function() {
      closeSelectPopup(true);
      try { panelAbortController.abort(); } catch (e) {}
      if (closeTimer) clearTimeout(closeTimer);
      panelOpen = false;
      panelClosing = false;
      // ★ 兜底：清理时连同视觉态一起复位，防止任何路径残留
      //   open/is-opening/is-closing 类导致面板以错误形态出现
      try {
        panelShell.classList.remove('is-opening', 'is-closing', 'open');
        plusBtn.classList.remove('active');
        plusWrap.classList.remove('is-open');
        plusBtn.setAttribute('aria-expanded', 'false');
      } catch (ePanelCls) {}
    };

    updateModelUI();
    updateThinkUI();
    updateSearchStatus();
    renderQuotaUI();
    var inputBar = el('div', { class: 'ai-chat-input-bar' });
    inputBar.id = 'aiChatInputBar';
    // 文件上传按钮 (隐藏，通过 + 面板触发)
    var fileBtn = el('button', {
      type: 'button',
      class: 'ai-chat-file-btn',
      id: 'aiChatFileBtn',
      'aria-label': '上传文件',
      title: '上传图片或文件',
      style: 'display:none'
    });
    fileBtn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="12" y1="18" x2="12" y2="12"/><line x1="9" y1="15" x2="15" y2="15"/></svg>';
    var fileInput = el('input', { type: 'file', id: 'aiChatFileInp', multiple: '', style: 'display:none' });
    var filePreview = el('div', { class: 'ai-chat-file-preview', id: 'aiChatFilePreview', style: 'display:none' });
    var input = el('textarea', {
      class: 'ai-chat-input',
      id: 'aiChatMsgInput',
      placeholder: '问小猫',
      rows: '1',
      // ★ D-M3：maxlength 与发送时 50000 校验一致，超长粘贴直接拦在输入框。
      maxlength: '50000',
      'aria-label': '聊天输入框',
      inputmode: 'text',
      enterkeyhint: 'send',
      autocapitalize: 'sentences',
      autocorrect: 'on',
      spellcheck: 'true'
    });
    var sendBtn = el('button', {
      type: 'button',
      class: 'ai-chat-send',
      id: 'aiChatSendBtn',
      'aria-label': '发送'
    }, '发送');
    var pauseBtn = el('button', {
      type: 'button',
      class: 'ai-chat-pause',
      id: 'aiChatPauseBtn',
      'aria-label': '停止',
      style: 'display:none'
    }, '停止');

    // ★ 新增：语音输入按钮（Web Speech API，点击开始/停止聆听）
    var voiceBtn = el('button', {
      type: 'button',
      class: 'ai-chat-voice',
      id: 'aiChatVoiceBtn',
      'aria-label': '语音输入',
      title: '语音输入'
    });
    voiceBtn.innerHTML = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 2a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3z"/><path d="M19 10v1a7 7 0 0 1-14 0v-1"/><line x1="12" y1="18" x2="12" y2="22"/></svg>';
    var voiceStatus = el('div',{class:'ai-voice-status',id:'aiVoiceStatus',role:'status','aria-live':'polite'});
    voiceStatus.hidden = true;
    var voiceIcon=el('span',{class:'ai-voice-state-icon','aria-hidden':'true'}),voiceProgress=el('progress',{class:'ai-voice-progress',max:'100','aria-label':'语音模型文件准备进度'});voiceProgress.hidden=true;voiceStatus.appendChild(voiceIcon);voiceStatus.appendChild(voiceProgress);
    var voiceConfirm=el('input',{type:'checkbox','aria-label':'语音发送前确认'});voiceConfirm.checked=scopedStorageGet('xtj_ai_voice_confirm')==='true';var confirmLabel=el('label',{class:'ai-voice-confirm'});confirmLabel.appendChild(voiceConfirm);confirmLabel.appendChild(document.createTextNode('发送前确认'));voiceStatus.appendChild(confirmLabel);voiceConfirm.addEventListener('change',function(){try{localStorage.setItem('xtj_ai_voice_confirm__'+aiStorageScopeName(),String(voiceConfirm.checked));}catch(_){}});
    // ★ 2026-12-02：朗读音色切换（海星女声 stella / 暗潮男声 tide），持久化到本地。
    var voiceSelect = el('select',{class:'ai-voice-voice-select','aria-label':'朗读音色'});
    [['stella','海星·女声'],['tide','暗潮·男声']].forEach(function(pair){var opt=el('option',{value:pair[0],text:pair[1]});voiceSelect.appendChild(opt);});
    voiceSelect.value = scopedStorageGet('xtj_ai_tts_voice') === 'tide' ? 'tide' : 'stella';
    voiceSelect.addEventListener('change',function(){scopedStorageSet('xtj_ai_tts_voice',voiceSelect.value);});
    var voiceVoiceLabel = el('label',{class:'ai-voice-voice'}); voiceVoiceLabel.appendChild(document.createTextNode('音色 ')); voiceVoiceLabel.appendChild(voiceSelect);
    voiceStatus.appendChild(voiceVoiceLabel);
    var voiceLabel = el('span'), stopVoiceBtn = el('button',{type:'button',class:'ai-msg-act',text:'停止朗读'});
    stopVoiceBtn.hidden = true; voiceStatus.appendChild(voiceLabel); voiceStatus.appendChild(stopVoiceBtn);
    var voiceModeBtn = el('button',{type:'button',class:'ai-panel-row ai-voice-mode',role:'switch','aria-checked':'false','aria-label':'语音对话'});
    voiceModeBtn.innerHTML = '<span class="ai-panel-row-icon" aria-hidden="true">' + voiceBtn.innerHTML + '</span><span class="ai-panel-row-title">语音对话</span><span class="ai-panel-row-end"><span class="ai-panel-row-value">关闭</span></span>';
    panelShell.querySelector('.ai-panel-menu-list .ai-panel-group:last-child').appendChild(voiceModeBtn);
    var voiceLifecycle = S.lifecycleId, voiceController = null;
    if (window.XtjAiCore && window.XtjAiCore.VoiceConversation) voiceController = window.XtjAiCore.VoiceConversation.create({
      owner:function() { return Object.assign({user:readUserName()},customModelIdentity()); },
      current:function(owner) { return S.active && input.isConnected && voiceLifecycle === S.lifecycleId && customModelIdentityCurrent(owner); },
      draft:function() { return input.value || ''; },
      confirmBeforeSend:function(){return voiceConfirm.checked;},
      // ★ 2026-12-02：朗读音色（持久化到本地，stella 海星女声 / tide 暗潮男声）。
      getVoice:function() { var v = scopedStorageGet('xtj_ai_tts_voice'); return v === 'tide' ? 'tide' : 'stella'; },
      onTranscript:function(text) { input.value = text; autoresize(); },
      onSend:function() { doSend(); },
      onInterrupt:function() { if (S.sending) interruptCurrentChat(); },
      notify:notify,
      onState:function(state) {
        voiceStatus.dataset.stage=state.stage||'idle';voiceProgress.hidden=!(state.stage==='download'||state.stage==='initializing');if(state.progress!==null&&state.progress!==undefined)voiceProgress.value=state.progress;else voiceProgress.removeAttribute('value');
        voiceBtn.classList.toggle('listening',state.listening);
        voiceBtn.setAttribute('aria-label',state.listening ? '结束语音输入' : state.speaking ? '打断朗读并提问' : '语音输入');
        voiceModeBtn.setAttribute('aria-checked',String(state.enabled));
        voiceModeBtn.querySelector('.ai-panel-row-value').textContent = state.enabled ? '开启' : '关闭';
        voiceLabel.textContent = state.label || (state.enabled ? '语音对话已开启，点击麦克风继续提问' : '');voiceLabel.title=voiceLabel.textContent;
        voiceStatus.hidden = !voiceLabel.textContent; stopVoiceBtn.hidden = !(state.speaking || state.stage === 'speech_wait');
        updateInputMetrics();
      }
    });
    S._voiceConversation = voiceController;
    function cleanupVoiceInput() { if (voiceController) voiceController.cancelInput(); }
    input.addEventListener('input',function(event) { if (event.isTrusted) cleanupVoiceInput(); });
    S._voiceInputCleanup = function() { if (voiceController) voiceController.dispose(); S._voiceConversation = null; };
    voiceBtn.addEventListener('click',function() { if (voiceController) voiceController.listen(); else notify('语音模块未加载，请刷新后重试'); });
    voiceModeBtn.addEventListener('click',function() { if (!voiceController) return; voiceController.setEnabled(!voiceController.isEnabled()); closePanel(true); });
    stopVoiceBtn.addEventListener('click',function() { if (voiceController) voiceController.stopSpeech(); });

    function autoresize() {
      try {
        input.style.height = 'auto';
        input.style.height = Math.min(input.scrollHeight, 120) + 'px';
      } catch (e) {}
      if (typeof syncComposerDraft === 'function') syncComposerDraft();
      updateInputMetrics();
    }

    function doSend() {
      // The send handler replaces an active reply; duplicate/empty drafts are
      // rejected before cancellation, so Enter remains safe while streaming.
      if (_isTouchMobile) { try { input.blur(); } catch (e) {} }
      var text = String(input.value || '').trim();
      var fileList = (_aiChatFiles && _aiChatFiles.length) ? _aiChatFiles.slice(0, 10) : [];
      if (!text && !fileList.length) return;
      cleanupVoiceInput();
      if (voiceController) voiceController.stopSpeech();
      // ★ 多文件：附件已在 handleSendMessage 同步复制进请求体，
      //   发送后立即清理预览（保证不阻塞连续发送）
      handleSendMessage(input, sendBtn, messagesEl, fileList, clearAiChatFilePreview);
    }

    // ★ 重新生成：把指定文本（及可选附件）填入输入框并发起发送。
    //   供 assistant 消息上的「重新生成」按钮调用，复用现有发送与附件预览机制。
    S._resendFn = function(resendText, resendAttachments) {
      try {
        if (S.sending) { notify('请等待当前回复完成后重试'); return; }
        var t = String(resendText || '').trim();
        if (!t && !(resendAttachments && resendAttachments.length)) return;
        if (_aiChatFiles.length) clearAiChatFilePreview();
        if (resendAttachments && resendAttachments.length) {
          // ★ A-M3：恢复所有带 data_url 的可用附件（此前只看第 0 个，[0] 没
          //   data 就静默丢掉整组）；全丢时明确提示，而不是静默按文字重发。
          var usableResend = resendAttachments.filter(function(a) { return a && (a.data_url || a.dataUrl); });
          if (usableResend.length) {
            _aiChatFiles = usableResend.slice(0, 10).map(function(a) {
              return { name: a.name || 'file', type: a.type || '', dataUrl: a.data_url || a.dataUrl, size: a.size || 0 };
            });
            renderAiMultiFilePreview(_aiChatFiles);
          } else {
            notify('原附件图片已无法恢复，将仅按文字重新生成');
          }
        }
        input.value = t;
        autoresize();
        try { input.focus(); } catch (eFocus) {}
        doSend();
      } catch (eRes) {
        try { notify('重新生成失败，请手动重发'); } catch (eR2) {}
      }
    };
    S._askPreservingDraft = function(text,attachments) {
      if(!S.active || !input.isConnected || voiceLifecycle!==S.lifecycleId)return Promise.reject(Error('当前聊天已关闭，请重新打开'));
      if(S.sending)return Promise.reject(Error('请先停止当前回复，再发送推荐问题或分析资料'));
      var draft=nodeForAuxiliarySend(text),accepted=false;
      return handleSendMessage(draft,sendBtn,messagesEl,attachments||[],function(){accepted=true;}).then(function(){if(!accepted)throw Error('消息未开始发送，资料与草稿已保留');});
    };
    function nodeForAuxiliarySend(text){var field=document.createElement('textarea');field.value=String(text||'');return field;}
    var featureIdentity=customModelIdentity();
    function featureCurrent(){return S.active && input.isConnected && voiceLifecycle===S.lifecycleId && customModelIdentityCurrent(featureIdentity);}
    var menuGroup=panelShell.querySelector('.ai-panel-menu-list .ai-panel-group:last-child');
    function addFeatureEntry(label,action){var button=el('button',{type:'button',class:'ai-panel-row'});var icon=el('span',{class:'ai-panel-row-icon','aria-hidden':'true'});icon.innerHTML=ICO.compare;button.appendChild(icon);button.appendChild(el('span',{class:'ai-panel-row-title',text:label}));button.addEventListener('click',function(){closePanel(true);action();});menuGroup.appendChild(button);return button;}
    addFeatureEntry('双模型对比',function(){var features=assistantFeatures();if(!features)return;if(S.sending){notify('当前回复完成或停止后，可以开始双模型对比');return;}var models=[{id:'deepseek-flash',label:'DeepSeek-V4.1-Flash-1017'},{id:'deepseek-v4-pro',label:'V4 Pro'}];loadCustomModels().forEach(function(config){if((config.key_configured||config.server_managed)&&config.model)models.push({id:'custom:'+config.uid,label:config.label||config.model,config:Object.assign({},config)});});var latestUser=S.messages.slice().reverse().find(function(m){return m.role==='user';});if(S._modelCompare)S._modelCompare.dispose();S._modelCompare=features.openCompare({models:models,thinkingMode:S.thinkingMode,question:input.value.trim() || latestUser&&latestUser.content || '',current:featureCurrent,notify:notify,renderMarkdown:renderMarkdown,context:function(){return buildAiConversationHistory(CONTEXT_LIMIT_NORMAL,MSG_MAX_CHARS_NORMAL,null,null);},run:runModelComparison});});
    var capacity=el('div',{class:'ai-context-capacity',id:'aiContextCapacity'}),capacityWidget=null,lastContextBudget=null,capacityModel='',capacityConversation='';
    function contextMemory(){for(var i=S.messages.length-1;i>=0;i--){var memory=S.messages[i]&&S.messages[i].context_memory;if(memory&&memory.v===1&&memory.conversation_id===S.conversationId&&typeof memory.summary==='string'&&memory.summary.trim()&&memory.summary.length<=8000)return memory;}return null;}
    function contextWindowTokens(){if(S.thinkMax===true)return 131072;var value=Number(scopedStorageGet('xtj_ai_context_window_'+S.selectedModel));return [32768,65536,131072].indexOf(value)>=0?value:65536;}
    function updateCapacity(value){
      var features=assistantFeatures();if(!features)return;
      if(capacityModel!==S.selectedModel||capacityConversation!==S.conversationId){lastContextBudget=null;capacityModel=S.selectedModel;capacityConversation=S.conversationId;if(capacityWidget)capacityWidget.reset();}
      if(value)lastContextBudget=value;
      if(!lastContextBudget){for(var ci=S.messages.length-1;ci>=0;ci--){var saved=S.messages[ci];if(saved.context_budget&&(!saved.usage||!saved.usage.model||saved.usage.model===S.selectedModel)){lastContextBudget=saved.context_budget;break;}}}
      var memory=contextMemory(),shown;
      if(S.sending&&lastContextBudget)shown=lastContextBudget;
      else shown=features.estimate(buildAiConversationHistory(256,32000,null,null,true),input.value,isCustomModelId(S.selectedModel),{managed:true,memory:memory,windowTokens:contextWindowTokens(),budget:lastContextBudget});
      if(capacityWidget)capacityWidget.update(shown,memory);else capacity.textContent=features.capacityText(shown);
    }
    var capacityFeatures=assistantFeatures();if(capacityFeatures&&capacityFeatures.createCapacity)capacityWidget=capacityFeatures.createCapacity(capacity,{current:featureCurrent,configuredWindowTokens:contextWindowTokens,onWindowChange:function(value){try{localStorage.setItem('xtj_ai_context_window_'+S.selectedModel+'__'+aiStorageScopeName(),String(value));}catch(_){}updateCapacity();}});
    S._contextCapacity=capacityWidget;S._contextManaged=!!capacityWidget;S._contextWindowTokens=contextWindowTokens;S._contextMemoryResolver=contextMemory;
    input.addEventListener('input',function(){updateCapacity();});S._updateContextCapacity=updateCapacity;updateCapacity();
    // ★ D-M3：粘贴超长时给一次提示（不要静默截断无提示）。maxlength 会拦住
    //   超出部分但浏览器不提示；只在「粘贴前未满、粘贴后已满」的跨越时提示一次。
    input.addEventListener('paste', function() {
      var _beforeLen = input.value.length;
      setTimeout(function() {
        if (_beforeLen < 50000 && input.value.length >= 50000) notify('消息过长，最多 50000 字符，请精简后重试');
      }, 0);
    });
    async function runModelComparison(model,text,history,signal,onEvent){
      var config=model.config,body={message:text,messages:history,messages_include_current:false,context_management:true,context_window_tokens:contextWindowTokens(),model:model.id,thinking_mode:model.thinkingMode,client_request_id:'compare_'+Date.now()+'_'+Math.random().toString(36).slice(2),web_search:false,network_mode:networkSettings().networkMode,followup_suggestions:false};
      if(config)Object.assign(body,{provider:config.provider,api_key:undefined,model_uid:config.uid,model:config.model,base_url:config.base_url,reasoning_effort_supported:config.reasoning_effort_supported===true});
      var auth=await getUserAuthPayload({forceNoToken:false});if(!featureCurrent()||signal.aborted)throw Error('对比已取消');
      var timeout=setTimeout(function(){if(S._modelCompare)S._modelCompare.dispose();},300000),reader=null,content='',done=false,usage=null;
      try {var response=await aiFeatureFetch(API_BASE+(config?'/custom-chat/stream':'/chat/stream'),{method:'POST',headers:withOpenRouterHint(auth.headers||{},config||null),credentials:'include',body:JSON.stringify(body),signal:signal});if(!response.ok||!response.body)throw Error('模型请求失败（'+response.status+'）');reader=response.body.getReader();var decoder=new TextDecoder(),pending='';
        while(!signal.aborted&&featureCurrent()){var packet=await reader.read();pending+=packet.done?decoder.decode():decoder.decode(packet.value,{stream:true});if(packet.done)pending+='\n';if(pending.length>4*1024*1024)throw Error('模型数据包过大');var lines=pending.split('\n');pending=lines.pop();for(var i=0;i<lines.length;i++){if(!lines[i].startsWith('data:'))continue;if(lines[i].length>2*1024*1024)throw Error('模型单条数据超过上限');var event;try{event=JSON.parse(lines[i].slice(5).trim());}catch(_){continue;}if(event.type==='content')content+=String(event.text||event.chunk||'');if(content.length>500000)throw Error('模型回复超过长度上限');if(event.type==='done'){done=true;content=event.content||content;usage=event.usage||null;if(content.length>500000)throw Error('模型回复超过长度上限');}onEvent(event);}if(packet.done||done)break;}
        if(!done&&!signal.aborted)throw Error('模型回复提前中断');return {content:content,usage:usage};
      } finally {clearTimeout(timeout);if(reader)try{await reader.cancel();}catch(_){} }
    }
    sendBtn.addEventListener('click', doSend);
    pauseBtn.addEventListener('click', function() {
      if (!S.sending && !S.paused) return;
      interruptCurrentChat();
    });
    // ★★ 2026-09-29（审计 M10「输入区没有 compositionstart / compositionend」）：
    //   现象：中文/日文输入法下用回车确认候选词时消息被提前发送出去，发出去的是
    //   半截拼音或没上屏的候选；Safari 与部分安卓第三方输入法上更明显。
    //   根因：全文件只有 `!e.isComposing` 一处判断，没有组合输入状态兜底。部分浏览器
    //   在 compositionend 之后的那一帧 keydown 上 isComposing 已经变回 false，
    //   且缺少 e.keyCode === 229（IME 处理中）的兼容判断。
    //   修法：自己维护 _imeComposing（compositionstart 置真、compositionend 在
    //   setTimeout(0) 里置假，让同帧的 keydown 仍被拦住），发送条件三选一全不满足才发。
    var _imeComposing = false;
    input.addEventListener('compositionstart', function() { _imeComposing = true; });
    input.addEventListener('compositionend', function() {
      setTimeout(function() { _imeComposing = false; }, 0);
    });
    input.addEventListener('keydown', function(e) {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !_imeComposing && e.keyCode !== 229) {
        e.preventDefault();
        doSend();
      }
    });
    input.addEventListener('input', autoresize);

    // 文件上传逻辑（按钮多选 / 粘贴 / 拖拽）—— 支持任意格式与多文件
    var _aiChatFileSelectionSeq = 0;
    var _aiChatFiles = []; // [{ name, type, dataUrl, size }]
    S._aiChatFilesLoading = false;
    // Text drafts live only for this open panel and never cross accounts.
    // Attachments retain the existing clear-on-conversation-change policy.
    var composerDrafts = new Map();
    S._switchAiComposerDraft = function(nextCid) {
      var key = S.conversationId || '', nextKey = nextCid || '';
      if (key === nextKey) return;
      if (input.value) { composerDrafts.delete(key); composerDrafts.set(key, { text: input.value, start: input.selectionStart, end: input.selectionEnd }); }
      else composerDrafts.delete(key);
      while (composerDrafts.size > 50) composerDrafts.delete(composerDrafts.keys().next().value);
      var draft = composerDrafts.get(nextKey);
      input.value = draft ? draft.text : '';
      if (draft) input.setSelectionRange(draft.start, draft.end);
      autoresize();
    };
    S._forgetAiComposerDraft = function(cid) {
      composerDrafts.delete(cid || '');
      if (cid === S.conversationId) { input.value = ''; autoresize(); }
    };
    // ★ A-M2：把当前输入框草稿记进会话草稿表（不切换会话、不动输入框），
    //   供“继续生成”等程序触发的发送先保存草稿再发；切会话回来仍能恢复。
    S._saveAiComposerDraft = function() {
      if (!input.value) return;
      composerDrafts.set(S.conversationId || '', { text: input.value, start: input.selectionStart, end: input.selectionEnd });
      while (composerDrafts.size > 50) composerDrafts.delete(composerDrafts.keys().next().value);
    };
    S._aiChatFileSelectionVersion = function() { return _aiChatFileSelectionSeq; };
    // ★ 加固：_aiChatFiles 是 renderAiRoot 的闭包变量，closeAiChat 在外部作用域无法直接访问，
    //   此前关闭聊天/登出后附件数组不会被清理（会话残留）。此处把清理函数挂到 S 上，
    //   由 closeAiChat 统一调用；函数每次 renderAiRoot 重建，指向当前闭包，无泄漏。
    S._aiChatFilesCleanup = function() {
      try { _aiChatFiles = []; _aiChatFileSelectionSeq++; } catch (e) {}
      S._aiChatFilesLoading = false;
      filePreview.style.display = 'none'; filePreview.innerHTML = ''; fileInput.value = '';
    };
    // ★ 2026-09-29（审计 M5「发送失败只回填文字，附件不可恢复」）：
    //   供 handleSendMessage 的失败收尾（restoreInputText）把本次附件放回输入区
    //   并重新渲染预览 —— 此前失败后附件预览永久丢失，用户必须重新选一遍文件。
    S._restoreAiChatFiles = function(files) {
      try {
        if (!files || !files.length) return;
        _aiChatFiles = files.slice(0, 10);
        renderAiMultiFilePreview(_aiChatFiles);
      } catch (eRestore) {}
    };
    function clearAiChatFilePreview() {
      _aiChatFileSelectionSeq++;
      S._aiChatFilesLoading = false;
      _aiChatFiles = [];
      filePreview.style.display = 'none';
      filePreview.innerHTML = '';
      fileInput.value = '';
      updateInputMetrics();
    }
    function renderAiMultiFilePreview(files) {
      filePreview.innerHTML = '';
      if (!files.length) { filePreview.style.display = 'none'; updateInputMetrics(); return; }
      var first = files[0];
      var thumb = String(first.type || '').indexOf('image/') === 0
        ? el('img', { src: first.dataUrl, class: 'ai-file-thumb', alt: '' })
        : el('div', { class: 'ai-file-icon' }, '📄');
      var totalBytes = 0;
      for (var fi = 0; fi < files.length; fi++) totalBytes += aiAttachmentBytes(files[fi]);
      var totalKB = Math.ceil(totalBytes / 1024);
      var label = files.length === 1
        ? (first.name + ' (' + totalKB + 'KB)')
        : (first.name + ' 等 ' + files.length + ' 个文件（约 ' + totalKB + 'KB）');
      var info = el('span', { class: 'ai-file-info', text: label });
      var removeBtn = el('button', { type: 'button', class: 'ai-file-remove', 'aria-label': '移除所选附件' }, '×');
      removeBtn.addEventListener('click', clearAiChatFilePreview);
      filePreview.appendChild(thumb);
      filePreview.appendChild(info);
      filePreview.appendChild(removeBtn);
      // C-9：上传披露——文件会发给第三方模型厂商处理。
      filePreview.appendChild(el('div', { class: 'ai-file-third-party-note', text: '文件将发送给第三方模型厂商处理' }));
      filePreview.style.display = 'flex';
      updateInputMetrics();
    }
    function acceptAiChatFiles(rawFiles) {
      var fileSeq = ++_aiChatFileSelectionSeq, fileLifecycle = S.lifecycleId;
      var fileOwner = window.currentUser || '', fileEpoch = readAiAuthEpoch();
      // ★ 2026-11-14（用户要求：游客也能发照片/文件）：游客没有账号切换概念，
      //   不再因登录态 epoch 刷新把已选附件静默丢弃；仅已登录用户换号时才失效。
      var fileIsGuest = !fileOwner;
      // Explicit conversation changes clear/invalidate this selection. Resolving
      // the initial history ID is the same page and must not drop a chosen file.
      function currentFiles() {
        if (fileSeq !== _aiChatFileSelectionSeq || fileLifecycle !== S.lifecycleId) return false;
        if (fileIsGuest) return true;
        return fileOwner === (window.currentUser || '') && fileEpoch === readAiAuthEpoch();
      }
      var list = Array.prototype.slice.call(rawFiles || []);
      if (!list.length) { S._aiChatFilesLoading = false; notify('没有可上传的文件'); return; }
      S._aiChatFilesLoading = true;
      var attachments = [];
      var totalBytes = 0;
      var skipped = 0;
      function next(i) {
        if (!currentFiles()) return;
        if (i >= list.length) {
          S._aiChatFilesLoading = false;
          if (!attachments.length) {
            notify(list.length ? '文件都超过 50MB 或数量超限（最多 10 个、合计约 50MB），请选择更小的文件' : '没有可上传的文件');
            return;
          }
          _aiChatFiles = attachments;
          renderAiMultiFilePreview(attachments);
          notify('已选择 ' + attachments.length + ' 个文件' + (skipped ? '（' + skipped + ' 个超限已跳过）' : ''));
          return;
        }
        var f = list[i];
        var pass = true;
        if (String(f.size || 0) > AI_FILE_MAX_BYTES) { skipped++; pass = false; }
        if (attachments.length >= 10) { skipped++; pass = false; }
        // ★ 总量预算按 base64 编码后口径（原字节 ×4/3），上限 76MB——
        //   对齐后端 express.json 80mb 上限并留文本/历史余量；
        //   保证单张 50MB 图（编码后约 67MB）可独立通过。
        var AI_ATTACH_TOTAL_B64_BUDGET = 76 * 1024 * 1024;
        var estTotal = Math.ceil((totalBytes + Number(f.size || 0)) * 4 / 3);
        if (pass && estTotal > AI_ATTACH_TOTAL_B64_BUDGET) { skipped++; pass = false; }
        if (!pass) { next(i + 1); return; }
        var okRead = readAiAttachmentFile(f, function(fileData) {
          if (!currentFiles()) return;
          if (fileData) {
            attachments.push({ name: fileData.name, type: fileData.type || 'application/octet-stream', dataUrl: fileData.dataUrl, size: Number(f.size || 0) });
            totalBytes += Math.ceil((fileData.dataUrl.length * 3) / 4);
          } else { skipped++; }
          next(i + 1);
        }, { sizeMsg: '文件不能超过 50MB', isCurrent: currentFiles, onError: function() { skipped++; next(i + 1); } });
        if (!okRead) { skipped++; next(i + 1); }
      }
      next(0);
    }
    fileBtn.addEventListener('click', function() { fileInput.click(); });
    fileInput.addEventListener('change', function() {
      var fs = this.files;
      if (!fs || !fs.length) return;
      acceptAiChatFiles(Array.prototype.slice.call(fs));
      this.value = '';
    });
    bindAiComposerPasteDrop([inputBar, input], acceptAiChatFiles);

    inputBar.appendChild(fileBtn);
    inputBar.appendChild(fileInput);
    inputBar.appendChild(filePreview);
    var composerPill = el('div', { class: 'ai-composer-pill' });
    composerPill.appendChild(plusWrap);
    var composerField = el('div',{class:'ai-chat-input-field'});
    composerField.append(input,capacity);
    composerPill.appendChild(composerField);
    composerPill.appendChild(voiceBtn);
    composerPill.appendChild(sendBtn);
    composerPill.appendChild(pauseBtn);
    inputBar.appendChild(composerPill);
    inputBar.appendChild(voiceStatus);
    function syncComposerDraft() {
      var has = !!(String(input.value || '').trim() || (_aiChatFiles && _aiChatFiles.length));
      composerPill.classList.toggle('has-draft', has);
    }
    input.addEventListener('input', syncComposerDraft);
    syncComposerDraft();
    root.appendChild(inputBar);
    // ★ 2026-12-03 掉帧根因修复：把 + 菜单挂到 root 下（脱离 .ai-chat-input-bar 的
    //   backdrop-filter: blur(32px) saturate(190%) 合成层），在完全保留输入栏毛玻璃的前提下，
    //   避免菜单开合缩放时每帧迫使父层毛玻璃重采样。
    var plusScrim = el('div', { class: 'ai-plus-scrim', 'aria-hidden': 'true' });
    plusScrim.addEventListener('click', function() { closePanel(false); });
    root.appendChild(plusScrim);
    root.appendChild(panelShell);

    S.resizeTimer = setTimeout(autoresize, 0);

    // ★ M: 渲染后立即同步深入研究 toggle 视觉
    refreshDeepThinkToggle();

    S.pauseBtnEl = pauseBtn;
    return {
      root: root,
      messagesEl: messagesEl,
      inputBar: inputBar,
      input: input,
      sendBtn: sendBtn,
      pauseBtn: pauseBtn,
      updateModelUI: updateModelUI
    };
  }

  // Detach the AI surface for a Dock tab switch without aborting the stream.
  // The request, renderer and DOM stay alive; only visibility changes.
  function hideAiChatForTabSwitch() {
    if (typeof S._closeMoreMenu === 'function') { try { S._closeMoreMenu(false); } catch (eCloseMore) {} }
    if (S._voiceConversation) { try { S._voiceConversation.setEnabled(false); } catch (_) {} }
    try { closeCopyMenu(); } catch (_) {}
    try { closeAiOwnedModals(); } catch (_) {}
    try { closeResearchSheet(false); } catch (_) {}
    try { closeResearchHistoryPanel(); } catch (_) {}
    try { closeSiteSearch(); } catch (_) {}
    if (!S.active) {
      // 2026-11-12（用户反馈：iPad 上点了小猫 AI 之后，左侧导航一直点不动）：
      //   打开小猫后如果登录校验没通过（未登录、登录已失效，或服务受限时刷新登录失败），openAiChat 会把
      //   S.active 置回 false，但页面本身还显示着「登录后即可使用」。原来这里一看 S.active 为 false 就直接返回，
      //   于是切到别的导航时小猫页面一直盖在内容区上面、侧栏高亮也停在小猫——底下其实已经切过去了，看起来就是点不动。
      //   页面还显示着就必须收起；不标记 _tabHidden，下次点小猫走完整重建。
      var stalePanel = document.getElementById('panelAiChat');
      if (!stalePanel || stalePanel.classList.contains('hidden') || !stalePanel.classList.contains('active')) return false;
      stalePanel.classList.remove('active', 'is-entering', 'is-leaving');
      stalePanel.classList.add('hidden');
      stalePanel.setAttribute('aria-hidden', 'true');
      document.body.classList.remove('xtj-ai-page-open');
      try { if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock(); else document.body.style.overflow = ''; } catch (eStaleOverflow) {}
      window.__xtjAiChatActive = false;
      updateSecondaryPageState(false, 'ai-chat');
      // ★ D-M4：登录失败残留的面板切走时同样停掉轮询定时器。
      stopAiPollTimers();
      return true;
    }
    var researchPanel = document.getElementById('panelDeepThink');
    var researchVisible = document.body.classList.contains('xtj-research-open') ||
      !!(researchPanel && researchPanel.classList.contains('active') && !researchPanel.classList.contains('hidden'));
    // ★ 2026-10-29：这里不再因为「已经隐藏过」而早退。
    //   旧写法 `if (S._tabHidden) return false` 会让隐藏期间新打开的浮层逃过收口：
    //   AI 切走后用户从顶栏「AI 工具 → 深入研究」打开研究页，再切 tab 时
    //   本函数直接返回，研究页就一直浮在帖子/照片墙之上。
    //   重复执行只是重复摘 class，成本极低，因此改成幂等。
    // ★ D-M4：切走 tab 时停掉三个轮询定时器（状态/配置/配额），只隐藏面板、
    //   流继续跑；恢复时由 restoreHiddenAiChat 重建。不要依赖 S.active 做
    //   守卫——切 tab 时它仍为 true。
    stopAiPollTimers();
    S._tabHidden = true;
    if (researchVisible) S._tabHiddenResearch = true;
    var panel = document.getElementById('panelAiChat');
    if (panel) {
      panel.classList.remove('active', 'is-entering', 'is-leaving');
      panel.classList.add('hidden');
      panel.setAttribute('aria-hidden', 'true');
    }
    if (S._tabHiddenResearch && researchPanel) {
      researchPanel.classList.add('hidden');
      researchPanel.classList.remove('active');
      researchPanel.setAttribute('aria-hidden', 'true');
    }
    document.body.classList.remove('xtj-research-open');
    document.body.classList.remove('xtj-ai-page-open');
    try { if (typeof window.syncHeaderModalBodyLock === 'function') window.syncHeaderModalBodyLock(); else document.body.style.overflow = ''; } catch (eOverflow) {}
    window.__xtjAiChatActive = false;
    updateSecondaryPageState(false, 'ai-chat');
    // ★ 研究页用的是默认 owner 'deep-think'。只释放 'ai-chat' 会让
    //   XTJSecondaryPageState 仍认为有二级页打开，把 html/body 的
    //   overflow:hidden 与 body.touch-action:none 重新锁回来 —— 用户已经切到
    //   别的 tab，页面却滚不动。两个 owner 都按实际打开过的状态释放。
    if (S._tabHiddenResearch) updateSecondaryPageState(false, 'deep-think');
    return true;
  }

  function restoreHiddenAiChat(opts) {
    if (!S._tabHidden) return false;
    S._tabHidden = false;
    S._dockMode = !!(opts && opts.dock);
    window.__xtjAiChatActive = true;
    var researchPanel = document.getElementById('panelDeepThink');
    var panel = document.getElementById('panelAiChat');
    var restoreResearch = !!(S._tabHiddenResearch && researchPanel);
    if (!panel) return false;
    // ★ 2026-10-29：隐藏前通常是「聊天层 + 研究层」同时 active（研究页浮在聊天页上），
    //   恢复必须两层一起复原。旧写法只在 else 分支恢复 panelAiChat，导致：
    //   研究页打开时切走 → 切回只恢复研究页 → 点「返回」关掉研究页后，
    //   panelAiChat 仍是 display:none；而 S.active 依旧为 true，再点 AI tab
    //   也走不到重建分支，AI 页面就此永久打不开，只能刷新。
    panel.classList.remove('hidden', 'is-entering', 'is-leaving');
    panel.classList.add('active');
    panel.inert = false;
    panel.setAttribute('aria-hidden', 'false');
    document.body.classList.add('xtj-ai-page-open');
    updateSecondaryPageState(true, 'ai-chat');
    if (restoreResearch) {
      researchPanel.classList.remove('hidden');
      researchPanel.classList.add('active');
      researchPanel.inert = false;
      researchPanel.setAttribute('aria-hidden', 'false');
      document.body.classList.add('xtj-research-open');
      updateSecondaryPageState(true);
    }
    S._tabHiddenResearch = false;
    requestAnimationFrame(function() {
      // ★ 隐藏期间输入栏是 display:none，offsetHeight 读成 0，updateInputMetrics()
      //   会把 --ai-input-height 写成 64px（默认 76px）。恢复时必须重新测一次，
      //   否则消息列表底部 padding 少 12px，最后一条会被输入栏压住。
      try { updateInputMetrics(); } catch (eMetrics) {}
      try {
        if (restoreResearch) scrollToBottom(document.getElementById('dtMessages'), true);
        else scrollToBottom(S.messagesEl, true);
      } catch (eScroll) {}
    });
    // ★ D-M4：切回 tab 时重建三个轮询定时器（hide 时已停掉）。
    startAiPollTimers();
    return true;
  }

  async function openAiChat(opts) {
    ensureAiAccountState();
    if (S.active) {
      if (restoreHiddenAiChat(opts)) return;
      return;
    }
    S._dockMode = !!(opts && opts.dock);
    // ★ 2026-10-29：走到完整重建分支说明上一次的隐藏标记没能复原
    //   （典型：打开过程中切走 → hide 置 _tabHidden=true → 认证失败把 S.active 置回
    //   false → 下次点 AI tab 走重建）。这里必须无条件清标记，否则残留的
    //   _tabHidden=true 会让后续 hide 误以为「已隐藏」，AI 面板可能永久盖住其它 tab。
    S._tabHidden = false;
    S._tabHiddenResearch = false;
    // ★ 小猫AI 页面始终可打开（即使未登录也进入独立页面；随后 ensureUserAuthOrNotify
    //   会在未登录/凭证失效时提示登录并在面板内给出提示，而不是什么都不发生）。
    // ★ M: 恢复深入研究模式状态
    restoreDeepThinkState();
    S.active = true;
    var lifecycleId = ++S.lifecycleId;
    window.__xtjAiChatActive = true;
    S.autoScrollPinned = true;
    // 恢复上次会话 id，避免每次重进变成「无 conversation_id」只靠服务端猜最近一条
    try {
      if (!S.conversationId) {
        var restoredCid = readConvId();
        if (restoredCid) S.conversationId = restoredCid;
      }
    } catch (eRest) {}

    try { closeSiteSearch(); } catch (e) {}
    var aiPanel = document.getElementById('panelAiChat');
    if (!aiPanel) {
      S.active = false;
      window.__xtjAiChatActive = false;
      notify('AI 页面未加载，请刷新后重试');
      return;
    }
    // iOS fixes the app container to the visual viewport, creating a stacking
    // context. Keep AI and the unchanged Dock in that same context.
    var appContainer = document.querySelector('.app-container');
    if (appContainer && aiPanel.parentNode !== appContainer) appContainer.appendChild(aiPanel);
    aiPanel.classList.remove('hidden');
    aiPanel.classList.add('active');
    aiPanel.setAttribute('aria-hidden', 'false');
    // ★ 修复：桌面端作为"独立页面"打开——隐藏底层主内容，避免"覆盖在其他窗口上"的观感
    try { document.body.classList.add('xtj-ai-page-open'); } catch (eBody) {}
    aiPanel.removeAttribute('aria-busy');
    aiPanel.innerHTML = '';
    updateSecondaryPageState(true, 'ai-chat');

    var r = renderAiRoot();
    aiPanel.appendChild(r.root);
    S.rootEl = r.root;
    S.messagesEl = r.messagesEl;
    S.inputBarEl = r.inputBar;
    S.inputEl = r.input;
    S.sendBtnEl = r.sendBtn;
    updateInputMetrics();
    setAiRootState('ai-idle');

    // ★ D-M4：三个轮询定时器统一由 startAiPollTimers 重建。
    startAiPollTimers();
    if (readUserName() && r.messagesEl) {
      r.messagesEl.innerHTML = '';
      var openingCache = null;
      try { openingCache = getAiHistoryCache(S.conversationId); } catch (eOpenCache) {}
      if (!S.sending && openingCache && Array.isArray(openingCache.messages) && openingCache.messages.length) paintCachedHistory(r.messagesEl, openingCache.messages);
      else r.messagesEl.appendChild(buildHistoryLoadingState());
    }

    if (S.viewportCleanup) {
      try { S.viewportCleanup(); } catch (e3) {}
    }
    S.viewportCleanup = bindVisualViewport(r.messagesEl, r.input, r.inputBar);

    // Do not make opening the chat wait for an auth refresh. The shell is useful immediately.
    ensureUserAuthOrNotify({ allowGuest: true, fastPath: true }).then(function(authOk) {
      if (lifecycleId !== S.lifecycleId || !S.active) return null;
      if (!authOk) {
        S.active = false;
        window.__xtjAiChatActive = false;
        renderHistoryUnavailable(r.messagesEl, { status: 401, error_code: 'auth' });
        return null;
      }
      // 访客只加载公开配置，不读取任何账号历史/会话列表/自定义模型，避免串出旧账号缓存。
      if (!readUserName()) {
        S.messages = [];
        S._pendingLocalMsgs = [];
        S.conversationId = '';
        writeConvId('');
        return Promise.allSettled([
          ensureConfig().then(function(cfg) {
            if (lifecycleId === S.lifecycleId && S.active) applyConfigToUI(cfg);
          })
        ]);
      }
      return Promise.allSettled([
        ensureConfig().then(function(cfg) {
          if (lifecycleId === S.lifecycleId && S.active) applyConfigToUI(cfg);
        }),
        loadHistory(r.messagesEl, null),
        // 打开面板时预拉取会话列表，修复"历史对话"点开后才加载、易误判成列表消失
        fetchConversations().catch(function(e) {
          try { console.warn('[AI-CONV] 预拉取会话列表失败:', e && e.message); } catch (ee) {}
        }),
        // ★ 账号级同步第三方自定义模型（跨设备恢复），完成后刷新模型摘要
        //   （原先还调 r.repopulate() 重建透明 select，但对应 #aiPlusModelSelect
        //    元素全仓不存在，该调用恒为空操作，已随死代码一并移除）
        (S._customModelsSyncedAt && Date.now() - S._customModelsSyncedAt < 60000 ? Promise.resolve(true) : syncCustomModelsFromServer()).then(function() {
          if (lifecycleId === S.lifecycleId && S.active) {
            try { if (r.updateModelUI) r.updateModelUI(); } catch (eU) {}
          }
        })
      ]);
    }).then(function() {
      if (lifecycleId !== S.lifecycleId || !S.active || r.messagesEl !== S.messagesEl) return;
      setTimeout(function() {
        if (!document.body.classList.contains('xtj-research-open') && S.active && r.input === S.inputEl) { try { r.input.focus(); } catch (e) {} }
        updateInputMetrics();
      }, 80);
    });
  }

  function applyConfigToUI(cfg) {
    if (!cfg) return;
    // The administrator enables the search capability. The user's "required"
    // detent separately requests a search on this turn; enabling the capability
    // must not silently force pre-search for every greeting or ordinary question.
    try {
      if (localStorage.getItem('xtj_ai_web_search') === null && localStorage.getItem('xtj_ai_network_mode') === null) {
        S.networkMode = 'auto';
        S.webSearchEnabled = false;
      }
    } catch (e) {}
    var avatarEl = document.getElementById('aiChatHeaderAvatar');
    var nameEl = document.getElementById('aiChatHeaderName');
    if (avatarEl) renderHeaderAvatar(avatarEl, cfg.avatar_url, cfg.avatar_version);
    if (nameEl) nameEl.textContent = AI_DISPLAY_NAME;
    updateAiStatus();

    var inp = document.getElementById('aiChatMsgInput');
    if (inp && !studyActive()) inp.placeholder = '问' + AI_DISPLAY_NAME;

    var empty = document.querySelector('#aiChatRoot .ai-chat-empty:not(.ai-history-loading):not(.ai-history-unavailable):not(.ai-study-landing)');
    if (empty) {
      var e1 = empty.querySelector('.ai-chat-empty-emoji');
      if (e1) renderCatAvatarNode(e1, 'ai-chat-empty-avatar', S.config && S.config.avatar_url, S.config && S.config.avatar_version);
      var e2 = empty.querySelector('.ai-chat-empty-title');
      if (e2) e2.textContent = '和 ' + AI_DISPLAY_NAME + ' 聊聊天';
      var e3 = empty.querySelector('.ai-chat-empty-tip');
      if (e3) e3.textContent = cfg.welcome_message || '嗨，来聊天吧。';
    }

    // ★ P0-1 修复: 同步后端思考程度配置。
    //   优先级：后端配置 > localStorage > 默认值（仅作用于"首次加载"或"配置版本变更"）。
    //   一旦用户通过 UI 显式选择思考程度，则用户选择优先，避免 config 定时刷新
    //   把用户选择重置回后端默认值。
    try {
      if (cfg.deep_think) {
        if (['low', 'medium', 'high', 'max'].indexOf(cfg.deep_think.default_thinking_mode) >= 0) {
          S.deepThinkEffort = cfg.deep_think.default_thinking_mode;
        }
        S.deepThinkEnabled = cfg.deep_think.enabled !== false;
        // ★ Tavily Deep Research: 同步后端配置 (config.tavily_research.enabled)
      }
      S.tavilyResearchEnabled = !!(cfg.tavily_research && cfg.tavily_research.enabled);
      // 思考程度档位是网站固定预设（关闭/轻度/中度/深度/极致），以用户本人选择为准
      // （localStorage > 网站默认 DEFAULT_THINKING_MODE），不再被后端“系统默认思考档”自动覆盖，
      // 避免系统级下发在多处造成菜单显示与实际档位不一致。深入研究二级页的 deepThinkEffort
      // 已在上方由 cfg.deep_think 独立同步，与主聊天档位互不影响。
    } catch (e) { /* 容错 */ }

    // ★ P 新增: 如果后端禁用了深入研究，强制关闭 toggle
    if (!S.deepThinkEnabled && S.deepThink) {
    S.deepThink = false;
    try { localStorage.setItem('xtj_ai_deep_think', '0'); } catch (e) {}
      try { refreshDeepThinkToggle(); } catch (e) {}
    }
  }

  function closeAiChat(force) {
    if(aiFeatureRequestClient)aiFeatureRequestClient.clear();
    if(S._toolRetryFlights){S._toolRetryFlights.forEach(function(abort){abort.abort();});S._toolRetryFlights.clear();}
    closeAiOwnedModals();
    try { closeResearchSheet(false); } catch (_) {}
    try { closeResearchHistoryPanel(); } catch (_) {}
    if (studyPushTimer) { clearTimeout(studyPushTimer); studyPushTimer = null; }
    S._sendPreflight = false;
    S._resendFn = null;
    document.querySelectorAll('.ai-research-card').forEach(function(card){if(card._exportAbort)card._exportAbort.abort();});
    closeCopyMenu();
    if (typeof window.__xtjCancelDmAiAsk === 'function') window.__xtjCancelDmAiAsk();
    if (S._voiceInputCleanup) { S._voiceInputCleanup(); S._voiceInputCleanup = null; }
    if(S._modelCompare)S._modelCompare.dispose();S._modelCompare=null;
    ['_chatReading','_dtReading'].forEach(function(key){if(S[key])S[key].reader.dispose();S[key]=null;});
    S._askPreservingDraft=null;S._updateContextCapacity=null;S._newContentPrompt=null;if(S._contextCapacity)S._contextCapacity.dispose();S._contextCapacity=null;S._contextManaged=false;S._contextWindowTokens=null;S._contextMemoryResolver=null;
    var activePanel = document.getElementById('panelAiChat');
    var panelIsVisible = !!(activePanel && activePanel.classList.contains('active') && !activePanel.classList.contains('hidden'));
    if (!S.active && !panelIsVisible && force !== true) return;
    // ★ 2026-10-29：关闭小猫AI 必须连带收掉深入研究页。
    //   旧实现只隐藏 panelAiChat；若关闭时研究页正开着，panelDeepThink 仍带 active、
    //   _dtClosed 仍为 false、dtLifecycleId 未递增，在途深页 SSE/历史回调会继续往这个
    //   面板写，屏幕上留下一个「关不掉的研究页」。closeDeepThinkPage() 会把可见性、
    //   _dtClosed、dtLifecycleId、_dtOpening 一次性收敛，不必依赖调用方补第二刀。
    try { closeDeepThinkPage(); } catch (eDtClose) {}
    S._dockMode = false;
    S._tabHidden = false;
    S._tabHiddenResearch = false;
    S.active = false;
    S.lifecycleId += 1;
    S._newChatRequestId = (S._newChatRequestId || 0) + 1;
    S._newChatBusy = false;
    S.deletingConversations = new Set();
    S._historyBusy = false;
    S.sendSeq = (S.sendSeq || 0) + 1;
    S.historyRequestId += 1;
    // ★ 修复：关闭面板同样作废在途历史请求，必须复位加载标志，否则再次打开时
    //    loadHistory 会因 S.loading 恒真而直接早退，表现为历史一直空白。
    S.loading = false;
    S.loadingMore = false;
    S.conversationRequestId += 1;
    window.__xtjAiChatActive = false;
    document.body.classList.remove('xtj-research-open');
    stopQuotaPolling();
    clearReplyTimer();
    // 页面级关闭：完整清理主聊天 + 深入研究两套状态。 Invalidate the
    // deep preflight too, since it may be awaiting quota/auth before a controller exists.
    S._dtSendSeq = (S._dtSendSeq || 0) + 1;
    S._dtSending = false;
    S._dtCreating = false; S._dtDeleting = false;
    S._dtCreateSeq = (S._dtCreateSeq || 0) + 1;
    _dtFileSelectionSeq += 1;
    _dtFilesLoading = false;
    S._dtCurrentReqId = null;
    if (S._dtFetchTimeoutTimer) { clearTimeout(S._dtFetchTimeoutTimer); S._dtFetchTimeoutTimer = null; }
    if (S._dtAbortController && S._dtAbortController !== S.deepThinkJob) {
      try { S._dtAbortController._abortReason = 'aborted'; S._dtAbortController.abort('aborted'); } catch (eDtAbort) {}
    }
    S._dtAbortController = null;
    abortAllAiRequests();
    // ★ 2026-09-29（审计 S2）：关闭面板同样要作废 _currentReqId，
    //   否则旧流的收尾（push 消息 / 写缓存）仍会落在已被清空/替换的 S.messages 上。
    //   （只清主聊天通道，深页独立通道 _dtCurrentReqId 由深页自己管理。）
    S._currentReqId = null;
    S._pendingLocalMsgs = [];
    // 关闭深入研究二级页面，避免它残留在普通聊天之中
    // Clean up deep think state
    if (S.deepThinkProgressCard) {
      try { if (S.deepThinkProgressCard._cleanupTimer) S.deepThinkProgressCard._cleanupTimer(); } catch (e) {}
    }
    // ★ U3 Bug 4 修复: 不再重置 S.deepThink, 保持用户的 toggle 偏好
    S.deepThinkJob = null;
    S.deepThinkProgressCard = null;
    // 重置所有状态，避免重开后残留
    S.sending = false;
    S._interruptChat = null;
    S.paused = false;
    S.activeRenderers = [];
    if (S.pauseBtnEl) { S.pauseBtnEl.style.display = 'none'; S.pauseBtnEl.textContent = '停止'; }
    S.messages = [];
    S.conversations = [];
    S._conversationsFreshUntil = 0;
    S.conversationHasMore = false; S.conversationCursor = null;
    S.oldestCursor = null;
    S.hasMore = false;
    S.loading = false;
    S.loadingMore = false;
    S.clientRequestId = 0;
    if (S.viewportCleanup) {
      try { S.viewportCleanup(); } catch (e2) {}
      S.viewportCleanup = null;
    }
    // P0-4: 释放加号面板的所有 document/window/visualViewport 监听与计时器
    if (S._panelCleanup) {
      try { S._panelCleanup(); } catch (ePanel) {}
      S._panelCleanup = null;
      S._panelAbortController = null;
    }
    // ★ 加固：清理附件数组，避免关闭聊天/登出后残留上一次会话选中的文件
    if (S._aiChatFilesCleanup) {
      try { S._aiChatFilesCleanup(); } catch (eFiles) {}
      S._aiChatFilesCleanup = null;
    }
    S._aiChatFilesLoading = false;
    S._switchAiComposerDraft = null; S._forgetAiComposerDraft = null;
    S._restoreAiChatFiles = null; S._aiChatFileSelectionVersion = null;
    if (S.statusTimer) {
      try { clearInterval(S.statusTimer); } catch (e3) {}
      S.statusTimer = null;
    }
    if (S._configRefreshTimer) {
      try { clearInterval(S._configRefreshTimer); } catch (e) {}
      S._configRefreshTimer = null;
    }
    if (S.keyboardResetTimer) {
      try { clearTimeout(S.keyboardResetTimer); } catch (e4) {}
      S.keyboardResetTimer = null;
    }
    if (S.avatarPopTimer) {
      try { clearTimeout(S.avatarPopTimer); } catch (e5) {}
      S.avatarPopTimer = null;
    }
    if (S.resizeTimer) {
      try { clearTimeout(S.resizeTimer); } catch (e6) {}
      S.resizeTimer = null;
    }
    if (S.headerButtonsCleanup) {
      try { S.headerButtonsCleanup(); } catch (e6) {}
      S.headerButtonsCleanup = null;
    }

    var aiPanel = document.getElementById('panelAiChat');
    if (aiPanel) {
      aiPanel.classList.add('hidden');
      aiPanel.classList.remove('active');
      aiPanel.setAttribute('aria-hidden', 'true');
    }
    // ★ 修复：关闭后恢复主内容显示
    try { document.body.classList.remove('xtj-ai-page-open'); } catch (eBody) {}
    updateSecondaryPageState(false, 'ai-chat');

    if (S.rootEl) {
      try { S.rootEl.remove(); } catch (e6) {}
    }
    S.rootEl = null;
    S.messagesEl = null;
    S.inputBarEl = null;
    S.inputEl = null;
    S.sendBtnEl = null;

    // Clean up any active text renderers
    try { window.__xtjActiveRenderers = null; } catch (e) {}

    try {
      if (typeof window.renderDockChatList === 'function') {
        var refreshResult = window.renderDockChatList();
        if (refreshResult && typeof refreshResult.then === 'function') {
          try { refreshResult.catch(function() { scheduleInsertEntry(); }); } catch (e8) { scheduleInsertEntry(); }
        }
      } else {
        scheduleInsertEntry();
      }
    } catch (e9) {
      scheduleInsertEntry();
    }
  }

  function removeAllAiEntries() {
    try {
      var panel = document.getElementById('panelChat') || document.body || document;
      if (!panel || !panel.querySelectorAll) return;
      var olds = panel.querySelectorAll('[data-chat-user="__ai_agent__"], .ai-agent-entry');
      for (var i = 0; i < olds.length; i++) {
        try { olds[i].remove(); } catch (e) {}
      }
    } catch (e2) {}
  }

  // ★ 2026-09-11 死代码清理（P-03）：insertEntry 是已退役功能的遗留实现。
  // AI 现在只从首页工具菜单启动（见 scheduleInsertEntry 注释），不再作为 dock
  // 聊天列表的伪联系人在插。该函数此前仅通过 window.__xtjAiAgent.insertEntry
  // 对外暴露，而全仓库（含测试、脚本、HTML）无任何调用点，已删除。
  // 注：removeAllAiEntries 仍在使用，保留。

  function scheduleInsertEntry() {
    // AI is launched only from the homepage tools menu. This keeps cached
    // chat-list DOM from retaining the retired AI pseudo-contact.
    removeAllAiEntries();
  }

  function hookChatList() {
    if (S.bound) return;
    var original = window.renderDockChatList;
    window.renderDockChatList = function() {
      var ret;
      if (typeof original === 'function') {
        try { ret = original.apply(this, arguments); } catch (e) {}
      }
      if (ret && typeof ret.finally === 'function') {
        try { ret.finally(function() { scheduleInsertEntry(); }); } catch (e2) { scheduleInsertEntry(); }
      } else {
        scheduleInsertEntry();
      }
      return ret;
    };
    S.bound = true;
  }

  function hookAiTabVisibility() {
    if (window.__xtjAiTabVisibilityHooked) return;
    if (typeof window.switchDockTab !== 'function') return;
    var original = window.switchDockTab;
    window.switchDockTab = function(tab, skipReturn, options) {
      var result = original.apply(this, arguments);
      // A tab switch detaches the AI surface but must not abort a live reply.
      // closeAiChat stays reserved for logout/account cleanup.
      if (tab !== 'ai-chat' && S.active) {
        try { hideAiChatForTabSwitch(); } catch (eHide) { try { closeAiChat(); } catch (eClose) {} }
      } else if (tab !== 'ai-chat') {
        var researchPanel = document.getElementById('panelDeepThink');
        if (researchPanel && !researchPanel.classList.contains('hidden')) {
          try { closeDeepThinkPage(); } catch (eDeep) {}
        }
      }
      return result;
    };
    window.__xtjAiTabVisibilityHooked = true;
  }

  // ★ 2026-09-11 死代码清理（P-03）：__debugAiClick 是早期调试残留，
  // 全仓库（含测试、脚本、HTML）零引用，已删除。

  // Auth cleanup is independent of panel visibility: closed research/search
  // surfaces can still hold private DOM and a pending auth/history request.
  function resetAiAccountState() {
    conversationMetadata.clear();conversationTitleDrafts.clear();historyExports.forEach(function(controller){controller.abort();});historyExports.clear();
    modelDraftKeys.clear();modelDraftOwner='';
    if(aiFeatureRequestClient)aiFeatureRequestClient.clear();
    modelCapabilityCache.clear();
    serverModelCatalog = []; serverModelIdentity = null;
    // 60 秒同步缓存属于上一个账号：不清掉的话，换账号后 openAiChat 会跳过同步，托管模型目录与新账号的模型、研究模型偏好都要等一分钟。
    S._customModelsSyncedAt = 0;
    S.config = null; S.configFetchedAt = 0; S._lastConfigVersion = 0; S._configOwner = '';
    S._configInflight = null; S._configInflightOwner = '';
    // ★ 修复：切号时清除所有残留 BYOK 自定义模型选中态（原仅清理 OpenRouter 特例，
    //   普通自带 Key 的自定义模型会残留到下一账号）。
    if (isCustomModelId(S.selectedModel)) {
      S.selectedModel = DEFAULT_AI_MODEL;
      try { scopedStorageSet('xtj_ai_model', DEFAULT_AI_MODEL); } catch (_) {}
    }
    closeAiChat(true);
    closeDeepThinkPage({ skipServerCancel: true });
    closeSiteSearch();
    S.conversationId = null;
    writeConvId('');
    S.dtConversationId = null;
    S.dtDomIdentity = null;
    S.dtDomConversationId = null;
    S.dtResearchModel = 'pro'; S.dtHistoryPageData = null;
    saveDtConvId();
    S.quota = null; S.quotaFetchedAt = 0; S._quotaFetchFailed = false;
    S._sendPreflight = false; S._resendFn = null;
    if (studyPushTimer) { clearTimeout(studyPushTimer); studyPushTimer = null; }
    S._quotaInflight = null; S._quotaInflightStartedAt = 0;
    ['dtMessages', 'aiSiteSearchResults'].forEach(function(id) {
      var node = document.getElementById(id); if (node) node.replaceChildren();
    });
    ['dtInput', 'aiSiteSearchInput'].forEach(function(id) {
      var node = document.getElementById(id); if (node) node.value = '';
    });
    var status = document.getElementById('aiSiteSearchStatus'); if (status) status.textContent = '';
    aiAccountIdentity = null;
  }
  window.__xtjAbortAiRequests = resetAiAccountState;
  window.addEventListener('auth-ready', ensureAiAccountState);

  window.__xtjAiAgent = {
    open: openAiChat,
    close: closeAiChat,
    getConfig: function() { return S.config; },
    getConversationId: function() { return S.conversationId; },
    openDeepThink: openDeepThinkPage,
    openSiteSearch: openSiteSearchPage,
    openConversation: async function(conversationId, mode) {
      ensureAiAccountState();
      var identity = customModelIdentity();
      if (!conversationId) return false;
      if (mode === 'deep_think') {
        var researchPanel = document.getElementById('panelDeepThink');
        if (S.dtConversationId === conversationId && researchPanel && researchPanel.classList.contains('active') && !researchPanel._dtClosed &&
            customModelIdentityCurrent(S.dtDomIdentity) && S.dtDomConversationId === conversationId) return true;
        if (S.dtConversationId !== conversationId) closeDeepThinkPage();
        S.dtConversationId = conversationId;
        saveDtConvId();
        await openDeepThinkPage();
        return customModelIdentityCurrent(identity);
      }
      await openAiChat();
      if (!customModelIdentityCurrent(identity)) return false;
      await switchConversation(conversationId);
      return true;
    }
  };
  window.__xtjOpenAiChat = openAiChat;
  window.__xtjCloseAiChat = closeAiChat;
  window.__xtjHideAiChat = hideAiChatForTabSwitch;
  // ★ 小猫AI dock 入口（移动端 dock 中间 tab）：隐藏多余返回按钮
  window.__xtjOpenAiChatFromDock = function() {
    return openAiChat({ dock: true });
  };

  function flushPendingAiChatDock() {
    // 移动端 dock 恢复 last tab=ai-chat 时，可能早于本模块就绪；补一次打开
    try {
      if (window.__xtjPendingAiChatOpen === true) {
        window.__xtjPendingAiChatOpen = false;
        if (window.__xtjOpenAiChatFromDock) window.__xtjOpenAiChatFromDock();
      }
    } catch (eF) {}
  }

  function bootstrap() {
    try { diagPrintContext('boot'); } catch (e) {}
    flushPendingAiChatDock();
    setTimeout(flushPendingAiChatDock, 900);
    ensureConfig().then(function(cfg) {
      S.config = cfg;
      scheduleInsertEntry();
    }).catch(function() {
      S.config = {
        name: '小猫',
        avatar: '🐈',
        description: 'AI 智能体',
        welcome_message: '我是小猫，徐旭泽的毒舌 AI 分身。有什么问题直接问，别绕弯子。'
      };
      scheduleInsertEntry();
    });
    // 启动即尝试把账号内的第三方自定义模型同步到本地（换设备/刷新后尽早恢复，不阻塞 UI；
    // 未登录或失败时 syncCustomModelsFromServer 内部会安全降级为仅本地）
    try { syncCustomModelsFromServer().catch(function() {}); } catch (eBootSync) {}
    window.addEventListener('online', function() {
      if (window.currentUser) syncCustomModelsFromServer().catch(function() {});
    });
    bindTopAiTools();
    hookChatList();
    hookAiTabVisibility();
    bindDeepThinkPageEvents();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bootstrap);
  } else {
    bootstrap();
  }
})();
