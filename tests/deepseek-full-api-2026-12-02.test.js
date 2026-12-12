'use strict';
// 2026-12-02：全面补齐 DeepSeek 官方 API 能力接入的回归测试。
// 覆盖：余额解析、模型元数据、TTS 音色/错误码、title/refusal/safety_tokens/latest_reminder、
//       OCR 标记清洗、ASR 格式兼容、Files 过期参数、Search 透传。
const test = require('node:test');
const assert = require('node:assert/strict');

const balance = require('../render-api/deepseek-balance.js');
const tts = require('../render-api/deepseek-tts.js');
const extras = require('../render-api/deepseek-chat-extras.js');
const ocr = require('../render-api/image-ocr.js');
const voice = require('../render-api/voice-transcribe.js');
const files = require('../render-api/deepseek-files.js');
const fs = require('fs');

// ---------- 模块一：余额 ----------
test('1. 余额接口解析官方 balance_infos 结构', () => {
  const raw = { is_available: true, balance_infos: [
    { currency: 'CNY', total_balance: '10.5', granted_balance: '1.0', topped_up_balance: '9.5' },
    { currency: 'USD', total_balance: '2', granted_balance: '0', topped_up_balance: '2' }
  ]};
  const norm = balance.normalizeBalance(raw);
  assert.equal(norm.is_available, true);
  assert.equal(norm.balance_infos.length, 2);
  assert.equal(norm.balance_infos[0].total_balance, '10.5');
  assert.equal(norm.balance_infos[0].granted_balance, '1.0');
  assert.equal(norm.balance_infos[0].topped_up_balance, '9.5');
  assert.equal(balance.BALANCE_URL, 'https://api.deepseek.com/user/balance');
});

test('2. 余额异常结构安全降级为空数组', () => {
  assert.deepEqual(balance.normalizeBalance(null), { is_available: false, balance_infos: [] });
  assert.deepEqual(balance.normalizeBalance({}), { is_available: false, balance_infos: [] });
});

// 2026-12-02 部署后回归：BYOK 余额路由 404。锁定路由路径 + 裸挂载方式，防止再次挂错前缀。
test('2b. 余额路由完整路径 + 裸挂载（避免 /api 前缀二次叠加导致 404）', () => {
  const balanceSrc = fs.readFileSync(require('path').join(__dirname, '../render-api/deepseek-balance.js'), 'utf8');
  const serverSrc = fs.readFileSync(require('path').join(__dirname, '../render-api/server.js'), 'utf8');
  // 管理后台：API_BASE=origin，路由须为 /admin/deepseek/balance
  assert.match(balanceSrc, /router\.get\(['"]\/admin\/deepseek\/balance['"]/, '管理后台余额路由应为 /admin/deepseek/balance');
  // 小猫 AI：API_BASE=origin+/api/agent，路由须为完整路径 /api/agent/deepseek/balance
  assert.match(balanceSrc, /router\.post\(['"]\/api\/agent\/deepseek\/balance['"]/, 'BYOK 余额路由应为完整路径 /api/agent/deepseek/balance');
  // 必须裸挂载 app.use(router)，不能加 /api 前缀（否则 /admin/... 与 /api/agent/... 双双 404）
  assert.match(serverSrc, /app\.use\(require\(['"]\.\/deepseek-balance['"]\)\.createDeepSeekBalance\(/, 'server.js 必须裸挂载 deepseek-balance router');
  assert.doesNotMatch(serverSrc, /app\.use\(['"]\/api['"]\s*,\s*require\(['"]\.\/deepseek-balance['"]\)/, 'server.js 不得用 /api 前缀挂载 deepseek-balance router');
});

// ---------- 模块二：模型元数据 ----------
test('3. 官方 /models 元数据被完整保留（server.js extractDeepSeekModels）', () => {
  const src = fs.readFileSync('render-api/server.js', 'utf8');
  assert.match(src, /function extractModelMetadata\(item\)/);
  assert.match(src, /input_modalities:/);
  assert.match(src, /output_modalities:/);
  assert.match(src, /supported_levels:/);
  assert.match(src, /default_level:/);
  assert.match(src, /api_capabilities:/);
  assert.match(src, /metadataById\[raw\] = meta/);
  assert.match(src, /metadata: deepseekModelCatalog\.metadataById/);
});

test('4. deepseek 能力检测优先读 /models 元数据，失败回退收费探针', () => {
  const cap = require('../render-api/ai-model-capabilities.js');
  assert.equal(typeof cap.probeDeepSeekModelMetadata, 'function');
  const src = fs.readFileSync('render-api/ai-model-capabilities.js', 'utf8');
  assert.match(src, /api\.deepseek\.com\/models/);
  assert.match(src, /via_metadata:true/);
  assert.match(src, /if \(meta\) \{/); // 元数据可用时跳过收费探针
});

// ---------- 模块三：TTS ----------
test('5. TTS 音色归一化（stella/tide，非法回落默认）', () => {
  assert.equal(tts.normalizeVoice('stella'), 'stella');
  assert.equal(tts.normalizeVoice('TIDE'), 'tide');
  assert.equal(tts.normalizeVoice('unknown'), 'stella');
  assert.deepEqual(tts.VOICES, ['stella', 'tide']);
});

test('6. TTS 文本上限放宽到官方 10000 计费字符（中文按 2）', () => {
  assert.equal(tts.MAX_BILLED_CHARS, 9000);
  assert.ok(tts.MAX_TEXT >= 9000);
  const cut = tts.speakableText('你'.repeat(6000));
  assert.equal(cut.length, 4500); // 9000 计费字符 / 2
  assert.ok(tts.speakableText('ab'.repeat(6000)).length > 4500); // 英文按 1，可放更多
});

test('7. TTS 错误码透传（400 内容审核 / 429 / 503 / 504）', () => {
  assert.equal(tts.upstreamError(400).code, 'tts_content_risk');
  assert.equal(tts.upstreamError(429).code, 'tts_busy');
  assert.equal(tts.upstreamError(503).code, 'tts_unavailable');
  assert.equal(tts.upstreamError(504).code, 'tts_timeout');
  const src = fs.readFileSync('render-api/deepseek-tts.js', 'utf8');
  assert.match(src, /format: 'wav'/);
  assert.match(src, /upstream\.body\.getReader\(\)/); // 流式透传
  assert.doesNotMatch(src, /wavHeader\(buffer\.length\)/); // 默认路径不再拼 WAV 头
});

test('8. 前端 serverSpeak 携带 voice 且音色持久化', () => {
  const vc = fs.readFileSync('js/ai-core/voice-conversation.js', 'utf8');
  assert.match(vc, /JSON\.stringify\(\{ text: chunk, voice: _voice \}\)/);
  assert.match(vc, /options\.getVoice/);
  const agent = fs.readFileSync('js/ai-agent.js', 'utf8');
  assert.match(agent, /xtj_ai_tts_voice/);
  assert.match(agent, /海星·女声/);
  assert.match(agent, /暗潮·男声/);
});

// ---------- 模块五：Chatbot 配套 ----------
test('9. 会话标题解析（Responses + Chat Completions）', () => {
  assert.equal(extras.extractResponseTitle({ response: { title: '明天北京天气' } }), '明天北京天气');
  assert.equal(extras.extractResponseTitle({ delta: { title: '标题2' } }), '标题2');
  assert.equal(extras.extractChatTitle({ choices: [{ message: { title: '聊天标题' } }] }), '聊天标题');
  assert.equal(extras.extractChatTitle({ choices: [{ delta: { title: '流式标题' } }] }), '流式标题');
  assert.equal(extras.extractResponseTitle({}), '');
});

test('10. 拒答检测（content_filter / refusal）', () => {
  assert.equal(extras.isResponsesRefusal({ status: 'incomplete', incomplete_details: { reason: 'content_filter' } }), true);
  assert.equal(extras.isResponsesRefusal({ output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'no' }] }] }), true);
  assert.equal(extras.isResponsesRefusal({ status: 'completed' }), false);
  assert.equal(extras.isChatRefusal({ choices: [{ finish_reason: 'content_filter' }] }), true);
  assert.equal(extras.isChatRefusal({ choices: [{ message: { refusal: 'rejected' } }] }), true);
  assert.equal(extras.isChatRefusal({ choices: [{ finish_reason: 'stop' }] }), false);
});

test('11. safety_tokens 解析与 latest_reminder 格式', () => {
  assert.equal(extras.extractSafetyTokens({ output_tokens_details: { safety_tokens: 42 } }), 42);
  assert.equal(extras.extractSafetyTokens({ completion_tokens_details: { safety_tokens: 7 } }), 7);
  assert.equal(extras.extractSafetyTokens({}), 0);
  // ★ 2026-12-12：weekday 必须与 language 一致，否则 DeepSeek 400（中文场景用中文星期）。
  const r = extras.buildLatestReminder({ date: '2026-12-02', weekday: 'Wednesday', location: '', platform: 'Web', language: '中文' });
  assert.equal(r.role, 'latest_reminder');
  assert.equal(r.content, '2026-12-02,星期三,,Web,中文');
  // 默认（不传 weekday）中文场景也必须是中文星期，不能是英文 Saturday。
  assert.match(extras.buildLatestReminder({ language: '中文', platform: 'Web' }).content, /,星期[日一二三四五六],,Web,中文$/);
  // 英文语言保持英文星期。
  assert.match(extras.buildLatestReminder({ language: 'English', platform: 'Web' }).content, /,(Sunday|Monday|Tuesday|Wednesday|Thursday|Friday|Saturday),,Web,English$/);
});

test('12. server.js 首轮 title_enabled + safety 常规开启 + 回调下发', () => {
  const src = fs.readFileSync('render-api/server.js', 'utf8');
  assert.match(src, /title_enabled: req\.body && req\.body\.title_enabled === true/);
  assert.match(src, /options\.safety_check !== false\) apiBody\.safety_check = \{ level: 'high' \}/);
  assert.match(src, /type: 'title', title:/);
  assert.match(src, /type: 'refusal', text:/);
  assert.match(src, /withLatestReminder\(workingMessages/);
});

test('13. 前端消费 title/refusal 事件并清空拒答文本', () => {
  const agent = fs.readFileSync('js/ai-agent.js', 'utf8');
  assert.match(agent, /evt\.type === 'title'/);
  assert.match(agent, /evt\.type === 'refusal'/);
  assert.match(agent, /setConversationTitleOverride\(_titleCid, _title\)/);
  assert.match(agent, /title_enabled: _titleFirstBuiltin/);
});

// ---------- 模块四：OCR / ASR ----------
test('14. OCR 清洗 <｜ref｜>/<｜box｜> 坐标标记', () => {
  const raw = '<｜ref｜>标题<｜/ref｜><｜box｜>[[52, 40, 948, 96]]<｜/box｜>正文';
  assert.equal(ocr.stripOcrMarkers(raw), '标题正文');
  assert.equal(ocr.deepseekOcrSettings({ DEEPSEEK_API_KEY: 'sk-x', DEEPSEEK_OCR_PURPOSE: 'rich_layout_recognition' }).purpose, 'rich_layout_recognition');
  assert.equal(ocr.deepseekOcrSettings({ DEEPSEEK_API_KEY: '' }).enabled, false);
  const src = fs.readFileSync('render-api/image-ocr.js', 'utf8');
  assert.match(src, /form\.append\('purpose', s\.purpose\)/);
  assert.match(src, /form\.append\('file'/); // purpose 在 file 之前
});

test('15. ASR 格式兼容（WAV/OGG 走 DeepSeek，WebM/M4A 回退）', () => {
  assert.equal(voice.deepseekAccepts('wav', 'audio/wav'), true);
  assert.equal(voice.deepseekAccepts('ogg', 'audio/ogg'), true);
  assert.equal(voice.deepseekAccepts('webm', 'audio/webm'), false);
  assert.equal(voice.deepseekAccepts('m4a', 'audio/mp4'), false);
  assert.equal(voice.DEEPSEEK_MAX_BYTES, 8 * 1024 * 1024);
  const src = fs.readFileSync('render-api/voice-transcribe.js', 'utf8');
  assert.match(src, /api\.deepseek\.com\/v1\/tools\/asr/);
  assert.match(src, /VOICE_TRANSCRIPTION_PROVIDER/);
});

// ---------- 模块六：Files / Search ----------
test('16. Files expires_after 参数（默认 30 天，范围 3600~2592000）', () => {
  assert.equal(files.expiresAfterSeconds({}), 2592000);
  assert.equal(files.expiresAfterSeconds({ DEEPSEEK_FILES_EXPIRES_SECONDS: '100' }), 3600);
  assert.equal(files.expiresAfterSeconds({ DEEPSEEK_FILES_EXPIRES_SECONDS: '99999999' }), 2592000);
  assert.equal(files.expiresAfterSeconds({ DEEPSEEK_FILES_EXPIRES_SECONDS: '0' }), 0);
  const src = fs.readFileSync('render-api/deepseek-files.js', 'utf8');
  assert.match(src, /expires_after\[anchor\]/, 'created_at');
  assert.match(src, /expires_after\[seconds\]/);
  assert.match(src, /router\.get\('\/list'/);
  assert.match(src, /router\.get\('\/:fileId\/meta'/);
});

test('17. Search 透传 ori_question / localization 并保留元数据字段', () => {
  const src = fs.readFileSync('render-api/deepseek-web.js', 'utf8');
  assert.match(src, /body\.ori_question = ori\.join\(''\)/);
  assert.match(src, /body\.localization = localization/);
  assert.match(src, /rerank_score:/);
  assert.match(src, /authority:/);
  assert.match(src, /site_icon:/);
});
