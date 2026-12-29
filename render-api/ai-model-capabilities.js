'use strict';
const { assertSafeWebUrl, requestPinnedJson } = require('./web-fetch');
const openRouter = require('./openrouter');
const ENDPOINTS = {
  qwen:'https://dashscope.aliyuncs.com/compatible-mode/v1', doubao:'https://ark.cn-beijing.volces.com/api/v3',
  deepseek:'https://api.deepseek.com', kimi:'https://api.moonshot.cn/v1',
  zhipu:'https://open.bigmodel.cn/api/paas/v4', openai:'https://api.openai.com/v1'
};
const RED_IMAGE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==';
function thinkingParameters(provider, model, effort = 'low', verified = false) {
  if (provider === 'qwen') return { enable_thinking:true, thinking_budget:1024 };
  if (verified || provider === 'openai' && /^(?:o[134](?:-|$)|gpt-5(?:-|$))/i.test(model)) return {reasoning_effort:effort};
  return {};
}
function errorLabel(status, data) {
  const code = String(data && data.error && (data.error.code || data.error.type) || '');
  if (status === 401 || status === 403) return {category:'credentials', detail:'鉴权或权限失败，请检查 Key 与模型权限'};
  if (status === 429) return {category:/quota|credit|balance/i.test(code) ? 'quota' : 'rate_limit', detail:'服务商额度不足或限流，请稍后检查'};
  if (status === 404) return {category:'model_or_endpoint', detail:'模型或接口不存在，请核对名称和地址'};
  if (status === 400 || status === 422) return {category:'request_rejected', detail:'该测试请求被拒绝；可能是能力或参数不兼容'};
  if (status >= 300 && status < 400) return {category:'redirect', detail:'接口要求跳转，请填写最终 HTTPS 接口地址'};
  return {category:'upstream', detail:'服务商暂时无法完成测试'};
}
function returnedUsage(value, previous) {
  if (!value || typeof value !== 'object') return previous || null;
  function number(raw) { if (raw == null || raw === '' || typeof raw !== 'number' && typeof raw !== 'string') return null; const n=Number(raw);return Number.isFinite(n)&&n>=0?n:null; }
  const prompt=number(value.prompt_tokens==null?value.input_tokens:value.prompt_tokens),completion=number(value.completion_tokens==null?value.output_tokens:value.completion_tokens),total=number(value.total_tokens);
  if(prompt===null&&completion===null&&total===null)return previous||null;
  const p=prompt===null?previous&&previous.prompt_tokens||0:prompt,c=completion===null?previous&&previous.completion_tokens||0:completion;
  return {prompt_tokens:p,completion_tokens:c,total_tokens:total===null?p+c:total};
}
// ★ 2026-12-02：DeepSeek 渠道优先用官方 GET /models 元数据零成本确认视觉与思考能力，
//   避免无谓的收费对话探针。返回 null 表示不可用（密钥缺失、网络失败、元数据缺失），
//   调用方回退原有收费探针链路。official /models 的字段见 api-docs.deepseek.com/api/list-models。
async function probeDeepSeekModelMetadata(config, deps = {}) {
  if (config.provider !== 'deepseek') return null;
  const key = String(config.api_key || '').trim();
  if (!key) return null;
  const rawBase = String(config.base_url || '').trim();
  if (rawBase) {
    try {
      const parsed = new URL(rawBase);
      if (parsed.protocol !== 'https:' || parsed.hostname.toLowerCase() !== 'api.deepseek.com' || (parsed.port && parsed.port !== '443') || parsed.username || parsed.password) {
        return null;
      }
    } catch (_) {
      return null;
    }
  }
  const fetchImpl = deps.fetchImpl || fetch;
  const controller = new AbortController();
  const onExternalAbort = () => controller.abort();
  if (deps.signal) {
    if (deps.signal.aborted) return null;
    if (typeof deps.signal.addEventListener === 'function') deps.signal.addEventListener('abort', onExternalAbort, { once: true });
  }
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const resp = await fetchImpl('https://api.deepseek.com/models', {
      headers: { Authorization: 'Bearer ' + key }, signal: controller.signal
    });
    if (!resp.ok) {
      try { if (resp.body && typeof resp.body.cancel === 'function') resp.body.cancel().catch(() => {}); } catch (_) {}
      return null;
    }
    const payload = await resp.json().catch(() => null);
    const data = payload && Array.isArray(payload.data) ? payload.data : [];
    const target = String(config.model || '').trim().toLowerCase();
    const match = data.find(m => m && String(m.id || '').trim().toLowerCase() === target) || null;
    if (!match) return null;
    const input = Array.isArray(match.input_modalities) ? match.input_modalities.map(x => String(x).toLowerCase()) : [];
    const effort = match.effort && Array.isArray(match.effort.supported_levels) ? match.effort.supported_levels.map(x => String(x).toLowerCase()) : [];
    return {
      via_metadata: true,
      id: String(match.id || ''),
      name: String(match.name || ''),
      context_window: Number(match.context_window) || 0,
      max_output_tokens: Number(match.max_output_tokens) || 0,
      vision: input.indexOf('image') >= 0,
      reasoning: effort.length > 0,
      effort_levels: effort,
      default_effort: String((match.effort && match.effort.default_level) || ''),
      api_capabilities: match.api_capabilities || null
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
    if (deps.signal && typeof deps.signal.removeEventListener === 'function') deps.signal.removeEventListener('abort', onExternalAbort);
  }
}

async function probeCapabilities(config, deps = {}) {
  const safeUrl = deps.safeUrl || assertSafeWebUrl, transport = deps.transport || requestPinnedJson;
  const safe = await safeUrl(String(config.base_url || '').trim() || ENDPOINTS[config.provider]);
  if (safe.parsed.protocol !== 'https:') throw Error('https_required');
  const endpoint = new URL(safe.parsed.href);
  endpoint.pathname = endpoint.pathname.replace(/\/+$/, '') + '/chat/completions';
  endpoint.search = ''; endpoint.hash = '';
  const usage = {prompt_tokens:0,completion_tokens:0,total_tokens:0}, results = [];
  const base = { model:config.model, max_tokens:64, messages:[{role:'user',content:'只回复 OK。'}] };
  async function probe(name, extra, verify) {
    if (deps.signal && deps.signal.aborted) { results.push({name,status:'unconfirmed',detail:'测试已取消，未继续检查'}); return false; }
    try {
      let payload = {...base,...extra};
      if (config.provider === 'openrouter') payload = openRouter.freePayload(payload);
      if (config.provider === 'openai' && /^(?:o[134](?:-|$)|gpt-5(?:-|$))/i.test(config.model)) { payload.max_completion_tokens = Math.max(512,Number(payload.max_tokens)||64); delete payload.max_tokens; if (!payload.reasoning_effort) payload.reasoning_effort = 'low'; }
      const response = await transport(endpoint, safe.addresses, {method:'POST', headers:{'Content-Type':'application/json',Authorization:'Bearer ' + config.api_key},
        body:JSON.stringify(payload), maxBytes:128*1024, timeoutMs:15000, signal:deps.signal});
      let data; try { data = JSON.parse(response.text); } catch (_) {}
      let reported=returnedUsage(data&&data.usage);
      if(extra.stream)for(const line of response.text.split(/\r?\n/)){if(!line.startsWith('data:'))continue;try{reported=returnedUsage(JSON.parse(line.slice(5)).usage,reported);}catch(_) {}}
      if(reported)for(const key of ['prompt_tokens','completion_tokens','total_tokens'])usage[key]+=reported[key];
      if (response.status < 200 || response.status >= 300) {
        const label = config.provider === 'openrouter' ? openRouter.upstreamError(response.status) : null;
        results.push({name,status:'failed',...(label ? {category:label.code,detail:label.message} : errorLabel(response.status,data)),http_status:response.status}); return false;
      }
      if (config.provider === 'openrouter') {
        if (extra.stream) for (const line of response.text.split(/\r?\n/)) { if (!line.startsWith('data:')) continue; let packet; try { packet=JSON.parse(line.slice(5)); } catch (_) { continue; } openRouter.checkPacket(packet); }
        else openRouter.checkPacket(data);
      }
      const status = verify(data, response.text) ? 'passed' : 'unconfirmed';
      results.push({name,status,detail:status === 'passed' ? '本次实测通过' : '接口接受了请求，但未返回足以确认该能力的结果'});
      // Providers without usage still incurred a short request, accounted for conservatively.
      if (!reported) { const outputReserve=Number(payload.max_completion_tokens||payload.max_tokens)||64;usage.prompt_tokens += 100; usage.completion_tokens += outputReserve; usage.total_tokens += 100 + outputReserve; }
      return true;
    } catch (error) { results.push({name,status:'failed',category:openRouter.isError(error) ? error.code : 'network',detail:openRouter.isError(error) ? error.message : '连接失败、超时或测试已取消'}); return false; }
  }
  // ★ 2026-12-02：deepseek 渠道先读官方 /models 元数据（零成本）确认 vision/reasoning。
  const meta = await probeDeepSeekModelMetadata(config, deps);
  const connected = await probe('chat', {}, data => !!(data && data.choices && data.choices[0] && typeof data.choices[0].message?.content === 'string' && data.choices[0].message.content.trim()));
  if (connected && results[0].status === 'passed') {
    await probe('tools', { tools:[{type:'function',function:{name:'xtj_model_test',description:'连通性测试，不执行任何动作',parameters:{type:'object',properties:{answer:{type:'string',enum:['OK']}},required:['answer'],additionalProperties:false}}}],
      tool_choice:{type:'function',function:{name:'xtj_model_test'}} }, data => {
      const calls = data?.choices?.[0]?.message?.tool_calls;
      return Array.isArray(calls) && calls.some(call => { try { return call.function?.name === 'xtj_model_test' && JSON.parse(call.function.arguments).answer === 'OK'; } catch (_) { return false; } });
    });
    if (meta) {
      // 元数据可用：vision/reasoning 直接标记通过，不再发收费探针图片/推理请求。
      results.push({name:'vision',status:meta.vision?'passed':'unconfirmed',via_metadata:true,detail:meta.vision?'官方 /models 声明支持图片输入':'官方 /models 未声明图片输入'});
      results.push({name:'reasoning',status:meta.reasoning?'passed':'unconfirmed',via_metadata:true,detail:meta.reasoning?'官方 /models 声明支持思考档位：'+meta.effort_levels.join('/'):'官方 /models 未声明思考档位'});
    } else {
      await probe('vision', { messages:[{role:'user',content:[{type:'text',text:'这个纯色图片是什么颜色？只回复颜色。'},{type:'image_url',image_url:{url:RED_IMAGE}}]}] }, data => /红|\bred\b|#ff0000/i.test(String(data?.choices?.[0]?.message?.content || '')));
      const reasonParams = config.provider === 'openrouter' ? {reasoning:{effort:'low'}} : config.provider === 'qwen' ? {enable_thinking:true,thinking_budget:128} : {reasoning_effort:'low'};
      await probe('reasoning', {...reasonParams,max_tokens:512}, data => !!(data?.choices?.[0]?.message?.reasoning_content || data?.choices?.[0]?.message?.reasoning || Number(data?.usage?.completion_tokens_details?.reasoning_tokens) > 0));
    }
    await probe('streaming', {stream:true,stream_options:{include_usage:true}}, (_, body) => {
      const packets = body.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => { try { return JSON.parse(line.slice(5)); } catch (_) { return null; } });
      return packets.some(packet => packet?.choices?.[0]?.delta?.content) && (body.includes('data: [DONE]') || packets.some(packet => packet?.choices?.[0]?.finish_reason));
    });
  } else ['tools','vision','reasoning','streaming'].forEach(name => results.push({name,status:'unconfirmed',detail:'基础对话未通过，未继续发送能力测试'}));
  return { results, usage, tested_at:new Date().toISOString(), model:config.model, ...(meta ? { model_metadata: meta } : {}) };
}
function installModelCapabilities(app, deps) {
  app.post('/api/agent/models/check', deps.authenticateUser, deps.rateLimit(60000,2), deps.rateLimit(3600000,20), deps.resolveReference || ((req,res,next)=>next()), async (req,res) => {
    const body = req.body || {}, provider = String(body.provider || 'custom');
    let config;
    if (provider === 'openrouter') {
      try { config = openRouter.resolveConfig(req.userName,deps.ownerName,body); }
      catch (error) { return res.status(error.http_status).json({ok:false,...openRouter.event(error)}); }
    }
    if (!config && (!body.api_key || typeof body.api_key !== 'string' || body.api_key.length > 4096 || typeof body.model !== 'string' || !body.model.trim() || body.model.length>128 || !ENDPOINTS[provider] && !body.base_url))
      return res.status(400).json({ok:false,error:'请填写有效的模型名称、Key 和接口地址'});
    const controller = new AbortController();
    const cancel = () => { if (!res.writableEnded) controller.abort(); };
    req.on('aborted',cancel); res.on('close',cancel);
    const timer = setTimeout(() => {controller.abort();if(!res.headersSent&&!res.destroyed&&!res.writableEnded)res.status(504).json({ok:false,error:'模型能力检测超时，请稍后重试'});},65000);
    let report;
    // ★ 2026-10-27 限时公开：OpenRouter 托管免费模型在公开期内无限免费 ——
    //   不消耗本站 AI token 额度，因此不走 token 日额度门禁，也不落账。
    const isFreeManaged = provider === 'openrouter';
    try {
      if (!isFreeManaged) {
        const gate = await deps.gate(req.userName,{needSearch:false});
        if (!gate.allowed) return res.status(429).json({ok:false,error:'当前 AI 额度或请求次数已达上限'});
      }
      report = await probeCapabilities(config || {provider,model:body.model.trim(),api_key:body.api_key,base_url:String(body.base_url || '').slice(0,2048)},{signal:controller.signal});
      if (!controller.signal.aborted) res.json({ok:true,...report,usage:undefined});
    } catch (_) { if (!controller.signal.aborted) res.status(400).json({ok:false,error:'测试无法完成，请检查 HTTPS 地址、网络和模型配置'}); }
    finally {
      clearTimeout(timer); req.removeListener('aborted',cancel); res.removeListener('close',cancel);
      // 游客（无 userName）与无限免费模型一律不落账，避免消耗 token 额度。
      if (report && req.userName && !isFreeManaged) await deps.record(req.userName,report.usage,{model:body.model,source:'model_capability_check',message:'模型能力检测',content:'',search_count:0}).catch(() => {});
    }
  });
}
module.exports = { probeCapabilities, probeDeepSeekModelMetadata, installModelCapabilities, thinkingParameters };
