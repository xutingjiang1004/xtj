'use strict';
const test = require('node:test'), assert = require('node:assert/strict'), fs = require('node:fs');
const { chromium } = require('playwright');
const { appendProcessEvent, getProcessEvents } = require('../render-api/ai-process-events');
const { saveCustomChatTurn, saveInterruptedChatTurn } = require('../render-api/ai-chat-save');
const read = path => fs.readFileSync(path, 'utf8');
async function fixture(t, effort='max', model='deepseek-flash', researchPipeline=false) {
  const browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || (require('node:fs').existsSync('/usr/bin/chromium')?'/usr/bin/chromium':undefined), args:['--no-sandbox']}); t.after(() => browser.close());
  const page = await browser.newPage(); page.setDefaultTimeout(6000);
  const errors=[];page.on('pageerror',error=>errors.push(error.message));
  const deepPanel = read('index.html').match(/^<div class="dock-panel hidden" id="panelDeepThink">[\s\S]*?^<\/div>/m);
  assert.ok(deepPanel, 'the research fixture uses the actual page controls and composer');
  await page.route('https://process.test/**', route => route.fulfill({contentType:'text/html',body:'<div class="app-container"><div id="panelAiChat"></div>'+deepPanel[0]+'</div>'}));
  await page.goto('https://process.test/');
  await page.addStyleTag({content:'.hidden {display:none!important}'});
  for (const file of ['css/ai-agent.css','css/ui-enhance.css']) await page.addStyleTag({content:read(file)});
  // A saved stream must be returned by the history API. Use the real server
  // persistence helpers rather than an always-empty endpoint or the UI cache.
  const rows=[];
  await page.exposeFunction('readFixtureAiHistory',cid=>rows.map(row=>({...JSON.parse(row.media_url),id:row.id,content:row.content,created_at:row.created_at})).filter(row=>row.convId===cid));
  await page.exposeFunction('saveFixtureAiTurn',async({body,events,startedAt,interrupted})=>{
    const res={};events.forEach(event=>appendProcessEvent(res,event));
    const done=events.findLast(event=>event.type==='done')||{};
    const content=done.sanitized_content||done.content||events.filter(e=>e.type==='content').map(e=>e.text||'').join('');
    const reasoning=done.reasoning||events.filter(e=>e.type==='reasoning').map(e=>e.text||'').join('');
    const buildMeta=(role,convId,usage,thinking,seq,_search,elapsed,extra)=>JSON.stringify({role,convId,usage,reasoning:thinking,seq,thinking_mode:usage?.thinking_mode,thinking_elapsed_ms:elapsed,...extra});
    const db={from:()=>({insert:async entries=>{entries.forEach((row,i)=>rows.push({...row,id:'fixture-'+rows.length,created_at:row.created_at||new Date(startedAt+i).toISOString()}));return{error:null};}})};
    const options={db,userName:'tester',convId:body.conversation_id||'test-cid',message:body.message,content,reasoning,
      model:body.model,thinkingMode:body.thinking_mode,processEvents:getProcessEvents(res),
      cards:events.filter(e=>e.type==='card').map(e=>e.card),buildMeta,marker:'__ai_agent_msg__',
      thinkingElapsedMs:done.thinking_elapsed_ms||0,requestId:body.client_request_id,startedAt};
    return interrupted?saveInterruptedChatTurn(options):saveCustomChatTurn(options);
  });
  await page.evaluate(({effort,model,researchPipeline}) => {
    window.testEffort=effort;window.testResearchPipeline=researchPipeline;localStorage.setItem('xtj_ai_thinking_mode',effort);
    localStorage.setItem('xtj_ai_work_mode','false');localStorage.setItem('xtj_ai_think_max','false');
    localStorage.setItem('xtj_ai_model',model);
    window.mockModels=model.startsWith('custom:')?[{uid:'test-custom',label:'第三方模型',provider:'openai',model:'test-model',base_url:'https://provider.test/v1',api_key:'test-key'}]:[];
    localStorage.setItem('xtj_ai_custom_models__tester',JSON.stringify(mockModels));
    window.currentUser = 'tester'; window._authStateEpoch = 1;
    window.ensureProtectedOperationAuth = async () => ({ok:true,token:'test-token'});
    window.ensureUserToken = async () => 'test-token';
    window.showToast = message => (window.notices || (window.notices=[])).push(message);
    window.frames = []; window.fixtureSaves=[];window.failHistoryList = false; window.failDeepHistory = false;
    window.fetch = async (url, options={}) => {
      const path = new URL(url,location.href).pathname;
      let body={ok:true};
      if (path.endsWith('/config')) body=testResearchPipeline?{ok:true,config:{enabled:true,thinking_mode:testEffort,name:'小猫',tavily_research:{enabled:true}}}:{enabled:true,thinking_mode:testEffort,name:'小猫'};
      if (path.endsWith('/quota')) body={ok:true,quota:{can_chat:true,tokens_remaining:100000,search_remaining:100}};
      if (path.endsWith('/custom-models')) body={ok:true,models:mockModels};
      if (path.endsWith('/chat/conversations')) body=failHistoryList?{ok:false,error:'offline'}:{ok:true,conversations:[]};
      if (path.endsWith('/chat/history')) {await Promise.all(fixtureSaves);const cid=new URL(url,location.href).searchParams.get('conversation_id')||'test-cid';body=failDeepHistory&&String(url).includes('deep_think')?{ok:false,error:'offline'}:{ok:true,conversation_id:cid,messages:window.mockHistory||await readFixtureAiHistory(cid),has_more:false};}
      if (path.endsWith('/chat/new')) {window.newCalls=(window.newCalls||0)+1;body={ok:true,conversation_id:'new-cid'};}
      if (path.endsWith('/chat/stream') || path.endsWith('/custom-chat/stream')) {
        window.sentURL=path;
        window.sent = JSON.parse(options.body);
        const turn={body:window.sent,signal:options.signal,cancelled:false,events:[],startedAt:Date.now(),saved:false};
        (window.turns||(window.turns=[])).push(turn);
        turn.save=interrupted=>{if(turn.saved)return;turn.saved=true;fixtureSaves.push(saveFixtureAiTurn({body:turn.body,events:turn.events,startedAt:turn.startedAt,interrupted}));};
        options.signal.addEventListener('abort',()=>turn.save(true),{once:true});
        return new Response(new ReadableStream({start(controller){window.stream=turn.stream=controller;},cancel(){turn.cancelled=true;}}),{headers:{'Content-Type':'text/event-stream'}});
      }
      return new Response(JSON.stringify(body),{headers:{'Content-Type':'application/json'}});
    };
    window.emit = event => {frames.push(event);const turn=turns.at(-1);turn.events.push(event);if(event.type==='done'&&event.saved===true)turn.save(false);stream.enqueue(new TextEncoder().encode('data: '+JSON.stringify(event)+'\n\n'));};
  },{effort,model,researchPipeline});
  await page.addScriptTag({content:read('js/ai-agent.js')});
  await page.evaluate(() => __xtjAiAgent.open());
  await page.waitForFunction(() => document.querySelector('.ai-chat-empty')).catch(error=>{throw new Error(error.message+' '+JSON.stringify(errors));});
  return page;
}
test('tool completions preserve invocation IDs, order, duplicate pending state and bounded history', () => {
  const res={};
  const events=[{type:'reasoning',text:'先思考'}, {type:'tool_calls',tools:[{id:'a',name:'get_weather',args:{location:'北京',api_key:'never-store'}},{id:'b',name:'get_weather',args:{location:'上海'}}]}, {type:'tool_result',call_id:'b',tool_name:'get_weather',success:true}, {type:'tool_result',call_id:'a',tool_name:'get_weather',success:true}, {type:'tool_pending',call_id:'a',tool_name:'get_weather'}, {type:'reasoning',text:'再思考'}];
  events.forEach(e=>appendProcessEvent(res,e));
  const result=getProcessEvents(res);
  assert.deepEqual(result.map(e=>e.type),['reasoning','tools','reasoning']);
  assert.deepEqual(result[1].tools.map(t=>[t.call_id,t.detail,t.status]),[['a','北京','done'],['b','上海','done']]);
  assert.doesNotMatch(JSON.stringify(result),/never-store|api_key/);
  appendProcessEvent(res,{type:'reasoning',text:'x'.repeat(100000)});
  assert.ok(getProcessEvents(res).reduce((n,e)=>n+(e.text||'').length,0)<=64000);
});
test('live reasoning and tools remain in chronological order; completed calls stop and each result expands independently', async t => {
  const page = await fixture(t);
  await page.locator('#aiChatMsgInput').fill('查一下天气'); await page.locator('#aiChatSendBtn').click();
  await page.waitForFunction(()=>window.stream);
  await page.evaluate(()=>{
    emit({type:'reasoning',text:'先比较两座城市。'});
    emit({type:'tool_calls',tools:[{id:'a',name:'get_weather',args:{location:'北京'}},{id:'b',name:'get_weather',args:{location:'上海'}}]});
    emit({type:'tool_result',call_id:'b',tool_name:'get_weather',success:true,items:[{title:'上海结果',url:'https://example.com/sh'}]});
    emit({type:'tool_result',call_id:'a',tool_name:'get_weather',success:true,items:[{title:'北京结果',url:'https://example.com/bj'}]});
    emit({type:'tool_pending',call_id:'a',tool_name:'get_weather'});
    emit({type:'reasoning',text:'再结合工具结果判断。'});
  });
  await page.waitForFunction(()=>document.querySelectorAll('.ai-tool-step.is-done').length===2);
  assert.equal(await page.locator('.ai-tool-step.is-running').count(),0);
  // The first thought has folded into its timeline step; the newest one streams live below the tools.
  assert.deepEqual(await page.locator('.ai-thinking-body').evaluate(body=>Array.from(body.children).map(n=>n.classList.contains('ai-reasoning-segment')?'reasoning':n.className)),['reasoning']);
  assert.match(await page.locator('.ai-process-rail .ai-rail-thought').textContent(),/再结合工具结果判断/);
  assert.equal(await page.locator('.ai-process-rail .ai-tool-step').count(),2);
  assert.equal(await page.locator('.ai-tool-result-card').count(),2);
  assert.ok(await page.locator('.ai-tool-step').first().isVisible());
  await page.locator('[data-tool-call-id="a"] .ai-tool-result-card > button').click();
  assert.equal(await page.locator('[data-tool-call-id="a"] .ai-search-detail').isVisible(),true);
  assert.equal(await page.locator('[data-tool-call-id="b"] .ai-search-detail').isVisible(),false);
  await page.locator('[data-tool-call-id="b"] .ai-tool-result-card > button').focus(); await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-tool-call-id="b"] .ai-search-detail').isVisible(),true);
  await page.evaluate(()=>{emit({type:'content',text:'两座城市天气如下。'});emit({type:'done',content:'两座城市天气如下。',reasoning:'先比较两座城市。再结合工具结果判断。',thinking_mode:'max',complete:true,saved:true});stream.close();});
  await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
  assert.equal(await page.locator('.ai-process-rail .ai-tool-step').count(),2);
  // Once the reply is complete both thoughts live in the folded thinking area, in order.
  assert.deepEqual(await page.locator('.ai-thinking-body').evaluate(body=>Array.from(body.children).map(n=>n.classList.contains('ai-reasoning-segment')?'reasoning':n.className)),['reasoning','reasoning']);
  assert.equal(await page.locator('.ai-process-rail .ai-rail-thought').count(),0);
  await page.evaluate(()=>__xtjAiAgent.close()); await page.evaluate(()=>__xtjAiAgent.open());
  await page.waitForFunction(()=>document.querySelectorAll('.ai-process-rail .ai-tool-step').length===2);
  assert.deepEqual(await page.locator('.ai-thinking-body').evaluate(body=>Array.from(body.children).map(n=>n.classList.contains('ai-reasoning-segment')?'reasoning':n.className)),['reasoning','reasoning']);
});
test('history list failure offers retry and upload folder is absent', async t => {
  const page=await fixture(t);
  await page.evaluate(()=>failHistoryList=true);await page.locator('.ai-chat-hist-btn').click();
  await page.waitForSelector('.ai-history-retry');
  assert.doesNotMatch(await page.locator('.ai-conv-list').textContent().catch(()=>''),/加载中/);
  await page.evaluate(()=>failHistoryList=false);await page.locator('.ai-history-retry').click();
  await page.waitForSelector('.ai-history-retry',{state:'detached'});
  await page.locator('.ai-chat-hist-btn').click();await page.locator('#aiPlusBtn').click();
  assert.equal(await page.locator('[data-action="upload-folder"]').count(),0);
  assert.equal(await page.locator('input[webkitdirectory]').count(),0);
});

for (const effort of ['low','medium','high','max']) test(effort+': tools appear between reasoning segments and an error settles only its own invocation',async t=>{
  const page=await fixture(t,effort);
  await page.locator('#aiChatMsgInput').fill('查询');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
  await page.evaluate(()=>{
    emit({type:'reasoning',text:'开始分析。'});
    emit({type:'tool_calls',tools:[{id:'x',name:'read_web_page',args:{url:'https://example.com/'}},{id:'y',name:'search_web',args:{query:'资料'}}]});
    emit({type:'tool_error',call_id:'x',tool_name:'read_web_page',error:'网页暂时不可用'});
  });
  await page.waitForFunction(()=>document.querySelector('.ai-tool-step.is-error'));
  assert.equal(await page.locator('[data-tool-call-id="y"].is-running').count(),1);
  await page.evaluate(()=>{emit({type:'tool_result',call_id:'y',tool_name:'search_web',success:true});emit({type:'reasoning',text:'继续分析。'});});
  await page.waitForFunction(()=>document.querySelectorAll('.ai-reasoning-segment').length===2);
  assert.equal(await page.locator('.ai-process-rail .ai-tool-step').count(),2);
  assert.equal(await page.locator('.ai-tool-step.is-running').count(),0);
  assert.equal(await page.evaluate(()=>sent.thinking_mode),effort);
  await page.evaluate(()=>{emit({type:'done',content:'结论',thinking_mode:testEffort,complete:true,saved:true});stream.close();});
});
test('changing effort during auth applies to the next send without hiding the current reasoning',async t=>{
  const page=await fixture(t,'high');
  await page.evaluate(()=>{ensureProtectedOperationAuth=()=>new Promise(resolve=>window.releaseAuth=()=>resolve({ok:true,token:'test-token'}));});
  await page.locator('#aiChatMsgInput').fill('先按深度回答');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.releaseAuth);
  await page.locator('#aiPlusBtn').click();await page.locator('[data-action="open-think"]').click();
  await page.getByRole('option',{name:'关闭',exact:true}).click();
  await page.evaluate(()=>releaseAuth());await page.waitForFunction(()=>window.stream);
  assert.equal(await page.evaluate(()=>sent.thinking_mode),'high');
  await page.evaluate(()=>{emit({type:'reasoning',text:'本次仍然思考。'});emit({type:'done',content:'本次回答',reasoning:'本次仍然思考。',thinking_mode:'high',complete:true,saved:true});stream.close();});
  await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
  assert.match(await page.locator('.ai-thinking-body').textContent(),/本次仍然思考/);
});
test('deep history failure retains its conversation and retries the same ID',async t=>{
  const page=await fixture(t);
  await page.evaluate(()=>{localStorage.setItem('xtj_ai_dt_conversation_id__tester','existing-deep');failDeepHistory=true;return __xtjAiAgent.openDeepThink();});
  assert.equal(await page.locator('.dt-history-error').count(),1);
  assert.equal(await page.evaluate(()=>localStorage.getItem('xtj_ai_dt_conversation_id__tester')),'existing-deep');
  assert.equal(await page.evaluate(()=>window.newCalls||0),0);
  await page.evaluate(()=>{failDeepHistory=false;const original=fetch;fetch=async(url,opts)=>String(url).includes('mode=deep_think')?new Response(JSON.stringify({ok:true,messages:[{role:'user',content:'原来的研究问题'}],has_more:false})):original(url,opts);});
  await page.locator('#panelDeepThink .ai-history-retry').click();await page.waitForFunction(()=>document.getElementById('dtMessages').textContent.includes('原来的研究问题'));
  assert.equal(await page.evaluate(()=>localStorage.getItem('xtj_ai_dt_conversation_id__tester')),'existing-deep');
});
test('SSE accepted events persist the same ordered process in assistant metadata',()=>{
  const {writeSse}=require('../render-api/sse-write');
  const frames=[],res={headersSent:true,writableEnded:false,write:frame=>{frames.push(frame);return true;},flush(){}};
  writeSse(res,{type:'reasoning',text:'先思考'});
  writeSse(res,{type:'tool_calls',tools:[{id:'one',name:'search_web',args:{query:'资料'}}]});
  writeSse(res,{type:'tool_result',call_id:'one',tool_name:'search_web',success:true,items:[{title:'来源',url:'https://example.com/'}]});
  writeSse(res,{type:'reasoning',text:'再分析'});
  const source=read('render-api/server.js'),start=source.indexOf('function buildMsgMeta('),end=source.indexOf("app.get('/api/agent/profile'",start);
  const build=new Function('deepseekWeb',source.slice(start,end)+'\nreturn buildMsgMeta;')(require('../render-api/deepseek-web'));
  const meta=JSON.parse(build('assistant','cid',null,'先思考再分析',2,null,0,{process_events:getProcessEvents(res)}));
  assert.deepEqual(meta.process_events.map(event=>event.type),['reasoning','tools','reasoning']);
  assert.equal(meta.process_events[1].tools[0].status,'done');
  assert.equal(meta.process_events[1].tools[0].items[0].url,'https://example.com/');
  assert.equal(frames.length,4);
  const narrated={headersSent:true,writableEnded:false,write(){return true;},flush(){}};
  writeSse(narrated,{type:'reasoning',text:'先看墙面。'});
  writeSse(narrated,{type:'content',text:'我先从墙面上的文字反查地点。'});
  writeSse(narrated,{type:'tool_calls',tools:[{id:'two',name:'search_web',args:{query:'Lennon Wall'}}]});
  writeSse(narrated,{type:'content',text:'地点已经核对。'});
  const saved=getProcessEvents(narrated);
  assert.deepEqual(saved.map(event=>event.type),['reasoning','narration','tools']);
  assert.equal(saved[1].text,'我先从墙面上的文字反查地点。');
  assert.match(saved[1].reasoning,/先看墙面/);
});

for(const model of ['deepseek-flash','deepseek-v4-pro','custom:test-custom']) test(model+': normal chat exposes tools by default and compact result counts survive history',async t=>{
 const page=await fixture(t,'off',model);await page.setViewportSize({width:390,height:844});
 await page.locator('#aiPlusBtn').click();assert.equal(await page.locator('[data-action="work-mode"]').count(),0);await page.locator('[data-action="search"]').click();
 await page.locator('#aiChatMsgInput').fill('查最新资料');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 const sent=await page.evaluate(()=>({body:sent,url:sentURL}));assert.equal(sent.body.work_mode,true);assert.equal(sent.body.web_search,true);
 if(model.startsWith('custom:')) {assert.equal(sent.body.tools_enabled,true);assert.match(sent.url,/custom-chat/);}
 else assert.equal(sent.body.model,model);
 await page.evaluate(()=>{
  emit({type:'tool_calls',tools:[{id:'search',name:'search_web',args:{query:'最新资料'}}]});
  emit({type:'tool_result',call_id:'search',tool_name:'search_web',success:true,count:5,summary:'找到 5 个网页',items:[{title:'资料一',url:'https://example.com/a',snippet:'摘要'}]});
  emit({type:'card',call_id:'search',card:{protocol:'xtj.ai.ui.v1',id:'web-card',type:'web_search',title:'检索结果',data:{results:[{url:'https://example.com/a',title:'资料一'}]}}});
 });
 await page.waitForFunction(()=>document.querySelector('.ai-tool-step.is-done'));
 assert.match(await page.locator('.ai-tool-step-status').textContent(),/找到 5 个网页/);assert.equal(await page.locator('.ai-tool-card--web_search').count(),0);
 assert.equal(await page.locator('.ai-search-detail').isVisible(),false);
 const heading=page.locator('.ai-tool-result-card-title');assert.match(await heading.textContent(),/找到 5 个网页/);
 const row=await page.locator('.ai-tool-step-title').boundingBox(),countBox=await heading.boundingBox();assert.ok(Math.abs(row.y-countBox.y)<8,'result count stays on the search row');
 const queryBox=await page.locator('.ai-tool-step-detail').boundingBox();assert.ok(countBox.x-queryBox.x-queryBox.width>=0&&countBox.x-queryBox.x-queryBox.width<=8,'result follows the query closely '+JSON.stringify({queryBox,countBox}));
 const before=await heading.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('.ai-tool-step-body').getBoundingClientRect();return{x:a.x-b.x,y:a.y-b.y};});await page.locator('.ai-tool-inline-result > button').click();assert.equal(await page.locator('.ai-search-detail').isVisible(),true);
 const after=await heading.evaluate(el=>{const a=el.getBoundingClientRect(),b=el.closest('.ai-tool-step-body').getBoundingClientRect();return{x:a.x-b.x,y:a.y-b.y};}),result=await page.locator('.ai-search-detail').boundingBox();
 assert.ok(Math.abs(before.x-after.x)<1&&Math.abs(before.y-after.y)<1,'count heading must not drift on expansion');
 assert.ok(result.width>200&&result.x+result.width<=390,'mobile results use a readable full-width column '+JSON.stringify({before,after,result}));
 assert.doesNotMatch(await page.locator('.ai-tool-step').textContent(),/查看结果/);
 await page.evaluate(()=>{emit({type:'done',content:'已找到相关资料。',thinking_mode:'off',complete:true,saved:true});stream.close();});await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 assert.equal(await page.locator('.ai-msg-actions').count(),0);
 await page.locator('.ai-msg.assistant .ai-msg-bubble').click({button:'right'});
 const menu=page.locator('.ai-copy-menu');await menu.waitFor();
 const actions=await menu.locator('[data-ai-action]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-ai-action')));
 assert.ok(['copy','read','bookmark','regen'].every(id=>actions.includes(id)),actions.join(','));
 assert.ok(!actions.includes('reply')&&!actions.includes('delete'));
 const menuBox=await menu.boundingBox(),bubbleBox=await page.locator('.ai-msg.assistant .ai-msg-bubble').boundingBox();
 assert.ok(menuBox.y+menuBox.height<=bubbleBox.y+8||menuBox.y>=bubbleBox.y+bubbleBox.height-8);
 await page.evaluate(()=>__xtjAiAgent.close());await page.evaluate(()=>__xtjAiAgent.open());await page.waitForFunction(()=>document.querySelector('.ai-tool-step-status'));
 assert.match(await page.locator('.ai-tool-step-status').textContent(),/找到 5 个网页/);assert.equal(await page.locator('.ai-tool-card--web_search').count(),0);
 const restored=page.locator('.ai-tool-inline-result');assert.match(await restored.locator('button').textContent(),/找到 5 个网页/);
 assert.equal(await restored.locator('.ai-search-toggle').textContent(),' ▸');await restored.locator('button').click();
 assert.equal(await restored.locator('.ai-search-detail').isVisible(),true);assert.equal(await restored.locator('.ai-search-toggle').textContent(),' ▾');
});
test('weather feedback has actual facts and optional data stays collapsed in its own tool row',async t=>{
 const page=await fixture(t);
 await page.locator('#aiChatMsgInput').fill('福州天气');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{
  emit({type:'tool_calls',tools:[{id:'weather',name:'get_weather',args:{location:'福州'}}]});
  emit({type:'tool_result',call_id:'weather',tool_name:'get_weather',success:true,summary:'已查询天气 · 福州 · 晴 · 26.7°C'});
  emit({type:'card',call_id:'weather',card:{protocol:'xtj.ai.ui.v1',id:'weather-card',type:'weather',title:'福州天气',data:{city:'福州',condition:'晴',temperature_c:26.7}}});
 });
 await page.waitForSelector('.ai-tool-data-details',{state:'attached'});assert.match(await page.locator('.ai-tool-step-status').textContent(),/晴.*26.7/);
  assert.equal(await page.locator('.ai-process-rail [data-tool-call-id="weather"] .ai-tool-data-details').count(),1);assert.equal(await page.locator('.ai-tool-card--weather').isVisible(),false);
 // 2026-10-31：「查看数据」摘要不再显示，点调用内容这一行直接展开数据。
 assert.equal(await page.locator('.ai-process-rail [data-tool-call-id="weather"] .ai-tool-data-details > summary').isVisible(),false);
 await page.locator('.ai-process-rail [data-tool-call-id="weather"] .ai-tool-step-detail').click();assert.equal(await page.locator('.ai-tool-card--weather').isVisible(),true);
 await page.locator('.ai-process-rail [data-tool-call-id="weather"] .ai-tool-step-detail').click();assert.equal(await page.locator('.ai-tool-card--weather').isVisible(),false);
 await page.evaluate(()=>{emit({type:'done',content:'福州晴。',reasoning:'',thinking_mode:'max',complete:true,saved:true});stream.close();});
});
test('answer completion keeps the existing prefix, readable text and copyable final output',async t=>{
 const page=await fixture(t,'off');
 await page.locator('#aiChatMsgInput').fill('回答');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{emit({type:'content',text:'第一段回答。'});});await page.waitForFunction(()=>document.querySelector('.ai-msg.assistant .ai-msg-bubble').textContent.includes('第一段回答。'));
 const old=await page.locator('.ai-msg.assistant .ai-msg-bubble').evaluate(n=>{window.answerFirstNode=n.firstElementChild;return n.firstElementChild.textContent;});
 await page.evaluate(()=>{emit({type:'done',content:'第一段回答。\n\n第二段回答，包含 **加粗内容** 和完整的数据说明。',thinking_mode:'off',complete:true,saved:true});stream.close();});
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 const state=await page.locator('.ai-msg.assistant .ai-msg-bubble').evaluate(n=>({preserved:n.firstElementChild===answerFirstNode,first:n.firstElementChild.textContent,animated:n.querySelectorAll('.ai-stream-reveal').length,text:n.textContent,animation:n.querySelector('.ai-stream-reveal')&&getComputedStyle(n.querySelector('.ai-stream-reveal')).animationName}));
 assert.equal(state.preserved,true);assert.equal(state.first,old);assert.equal(state.animated,0);assert.match(state.text,/完整的数据说明/);assert.equal(state.animation,null);
 await page.waitForTimeout(380);assert.equal(await page.locator('.ai-msg-bubble .ai-stream-reveal').count(),0);assert.equal(await page.locator('.ai-msg-bubble .ai-stream-cursor').count(),0);
});

test('older card-only search results stay compact, counted and available after reopening history',async t=>{
 const page=await fixture(t,'off');
 await page.locator('#aiChatMsgInput').fill('搜索资料');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{emit({type:'card',card:{protocol:'xtj.ai.ui.v1',id:'old-search-card',type:'web_search',title:'搜索资料',data:{query:'资料',results:[{title:'网页一',url:'https://example.com/1'},{title:'网页二',url:'https://example.com/2'}]}}});emit({type:'done',content:'检索完成。',thinking_mode:'off',complete:true,saved:true});stream.close();});
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 assert.match(await page.locator('.ai-tool-data-details summary').textContent(),/2 个网页/);assert.equal(await page.locator('.ai-tool-card--web_search').isVisible(),false);
 await page.locator('.ai-tool-data-details summary').click();assert.equal(await page.locator('.ai-tool-card--web_search a').count(),2);
 await page.evaluate(()=>__xtjAiAgent.close());await page.evaluate(()=>__xtjAiAgent.open());await page.waitForSelector('.ai-tool-data-details');assert.equal(await page.locator('.ai-tool-card--web_search').isVisible(),false);
});

test('tool rows have a real entrance, nearby result receipts and reversible result transitions',async t=>{
 const page=await fixture(t,'max');await page.setViewportSize({width:390,height:844});
 await page.locator('#aiChatMsgInput').fill('搜索资料');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{
  window.toolEntranceMotion=null;
  const observer=new MutationObserver(()=>{
   const node=document.querySelector('[data-tool-call-id="motion"]');if(!node)return;
   const animations=node.getAnimations().map(animation=>animation.effect.getKeyframes());
   if(animations.length){window.toolEntranceMotion={animations,opacity:getComputedStyle(node).opacity};observer.disconnect();}
  });
  observer.observe(document.getElementById('aiChatRoot'),{childList:true,subtree:true,attributes:true});
 });
 await page.evaluate(()=>emit({type:'tool_calls',tools:[{id:'motion',name:'search_web',args:{query:'资料'}}]}));
 await page.waitForFunction(()=>window.toolEntranceMotion);
 const motion=await page.evaluate(()=>window.toolEntranceMotion);
 assert.ok(motion.animations.some(frames=>frames.some(frame=>frame.opacity==='0')&&frames.some(frame=>frame.opacity==='1')),JSON.stringify(motion));
 await page.evaluate(()=>emit({type:'tool_result',call_id:'motion',tool_name:'search_web',success:true,count:3,items:[{url:'https://example.com/one',title:'结果一'}]}));
 const receipt=page.locator('[data-tool-call-id="motion"] .ai-tool-result-card-title'),panel=page.locator('[data-tool-call-id="motion"] .ai-search-detail');await receipt.waitFor();
 const coords=await page.locator('[data-tool-call-id="motion"]').evaluate(node=>{const query=node.querySelector('.ai-tool-step-detail').getBoundingClientRect(),count=node.querySelector('.ai-tool-result-card-title').getBoundingClientRect();return{gap:count.left-query.right,dy:Math.abs(count.top-query.top)};});
 assert.ok(coords.gap<=8&&coords.gap>=0&&coords.dy<8,JSON.stringify(coords));
 const openingAnimations=await receipt.evaluate(button=>{button.click();return button.closest('[data-tool-call-id="motion"]').querySelector('.ai-search-detail').getAnimations().length;});assert.ok(openingAnimations>0);
 await receipt.click();assert.equal(await receipt.getAttribute('aria-expanded'),'false');
 await receipt.click();assert.equal(await receipt.getAttribute('aria-expanded'),'true');await page.waitForTimeout(190);assert.equal(await panel.isVisible(),true);
 await receipt.click();await panel.waitFor({state:'hidden'});assert.equal(await receipt.getAttribute('aria-expanded'),'false');
 await page.evaluate(()=>{document.documentElement.setAttribute('data-xtj-motion','off');});await receipt.click();assert.equal(await panel.evaluate(node=>node.getAnimations().length),0);
 await page.evaluate(()=>{emit({type:'done',content:'检索完成。',thinking_mode:'max',complete:true,saved:true});stream.close();});
});

test('reasoning supplies a timeline sentence when the model writes no narration',async t=>{
 const page=await fixture(t,'max');
 await page.locator('#aiChatMsgInput').fill('查一下');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{
  emit({type:'reasoning',text:'我先核对官方账号。The user is asking me to search.'});
  emit({type:'tool_calls',tools:[{id:'s1',name:'search_social',args:{query:'Taylorswift'}}]});
  emit({type:'tool_result',call_id:'s1',tool_name:'search_social',success:true,count:10,items:[{url:'https://example.com/a',title:'结果'}]});
  emit({type:'done',content:'请给一个更具体的昵称。',thinking_mode:'max',complete:true,saved:true,reasoning:'我先核对官方账号。The user is asking me to search.'});
  stream.close();
 });
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 // 模型没有单独写过渡句时，用这一步思考的最后一句补一行，工具挂在它下面。
 assert.match(await page.locator('.ai-rail-sentence-text').textContent(),/The user is asking me to search/);
 assert.match(await page.locator('.ai-tool-step-detail').textContent(),/Taylorswift/);
 const folded=await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded'));
 const essay=await page.locator('.ai-thinking').evaluate(node=>node.classList.contains('expanded'));

 // 回复完成后整条时间轴连同思考一起折叠，只剩顶部的「已思考」。
 assert.equal(folded,true);assert.equal(essay,false);
 // 已经有句子时，顶部按钮只开合时间轴，思考原文仍收着。
 await page.locator('.ai-thinking-toggle').click();
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),false);
 assert.equal(await page.locator('.ai-thinking').evaluate(node=>node.classList.contains('expanded')),false);
 await page.locator('.ai-thinking-toggle').click();
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),true);
 await page.locator('.ai-thinking-toggle').click();
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),false);
 assert.equal(await page.locator('.ai-thinking').evaluate(node=>node.classList.contains('expanded')),false);
 assert.ok(await page.locator('.ai-process-rail .ai-tool-step').first().isVisible());
 const icon=await page.locator('[data-tool-call-id="s1"]').evaluate(node=>getComputedStyle(node,'::after').backgroundImage);
 assert.match(icon,/svg/i);
 // 2026-10-31：搜到的条数常驻显示，右侧小三角隐藏。
 const countSize=await page.locator('.ai-tool-result-card-title').evaluate(node=>getComputedStyle(node).fontSize);
 assert.notEqual(countSize,'0px');
 assert.equal(await page.locator('.ai-tool-result-card-title .ai-search-toggle').first().evaluate(node=>getComputedStyle(node).display),'none');
});

test('the rail stays open while the answer streams and folds with its reasoning when the reply completes; each sentence opens only its own reasoning',async t=>{
 const page=await fixture(t,'max');
 await page.locator('#aiChatMsgInput').fill('这张涂鸦墙在哪里');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{
  emit({type:'reasoning',text:'先核对墙上的英文和游客涂鸦。'});
  emit({type:'content',text:'我先从墙面上的文字反查地点。'});
  emit({type:'tool_calls',tools:[{id:'w1',name:'search_web',args:{query:'Lennon Wall Prague'}}]});
  emit({type:'tool_result',call_id:'w1',tool_name:'search_web',success:true,count:3,items:[{url:'https://example.com/w',title:'列侬墙'}]});
 });
 await page.waitForFunction(()=>document.querySelectorAll('.ai-process-rail .ai-tool-step').length===1);
 assert.match(await page.locator('.ai-rail-sentence-text').textContent(),/反查地点/);
 // 句子箭头只展开这一步的思考，搜索行留在原处；各句独立开合。
 await page.locator('.ai-rail-sentence').first().click();
 assert.equal(await page.locator('.ai-rail-beat.is-open').count(),1);
 assert.match(await page.locator('.ai-rail-reason').first().textContent(),/先核对墙上的英文/);
 assert.ok(await page.locator('.ai-process-rail .ai-tool-step').first().isVisible());
 await page.locator('.ai-rail-sentence').first().click();
 assert.equal(await page.locator('.ai-rail-beat.is-open').count(),0);
 // 正文出现前再展开一句：正文开始时不自动收回，整段回复完成后才一起折叠。
 await page.locator('.ai-rail-sentence').first().click();
 assert.equal(await page.locator('.ai-rail-beat.is-open').count(),1);
 await page.evaluate(()=>emit({type:'content',text:'地点：捷克布拉格的列侬墙。\n墙面上的喷漆和涂鸦还需要继续核对拍摄时间。'}));
 await page.waitForFunction(()=>document.querySelector('.ai-msg.assistant .ai-msg-bubble').textContent.includes('列侬墙'));
 assert.equal(await page.locator('.ai-rail-beat.is-open').count(),1);
 // 正文流式输出期间时间轴保持展开。
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),false);
 // 有过渡句时，顶部按钮只开合时间轴，不摊开思考原文。
 await page.locator('.ai-thinking-toggle').click();
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),true);
 await page.locator('.ai-thinking-toggle').click();
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),false);
 await page.evaluate(()=>{emit({type:'done',content:'地点：捷克布拉格的列侬墙。\n墙面上的喷漆和涂鸦还需要继续核对拍摄时间。',thinking_mode:'max',complete:true,saved:true});stream.close();});
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 // 回复完成：时间轴和单句思考一起折叠。
 assert.equal(await page.locator('.ai-process-rail').evaluate(node=>node.classList.contains('is-folded')),true);
 assert.equal(await page.locator('.ai-rail-beat.is-open').count(),0);
 assert.equal(await page.locator('.ai-thinking').evaluate(node=>node.classList.contains('expanded')),false);
});

test('a sanitized final answer keeps the existing prefix and reveals new text in reading order instead of flashing a full replacement',async t=>{
 const page=await fixture(t,'off');await page.locator('#aiChatMsgInput').fill('详细回答');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>emit({type:'content',text:'先到的正文。'}));await page.waitForFunction(()=>document.querySelector('.ai-msg.assistant .ai-msg-bubble').textContent.includes('先到的正文。'));
 await page.evaluate(()=>{window.originalAnswerParagraph=document.querySelector('.ai-msg.assistant .ai-msg-bubble').firstElementChild;window.testFinalAnswer='先到的正文。\n\n'+('后续内容自然出现，保持从左到右的阅读顺序。'.repeat(18));emit({type:'done',content:'需要被替换的旧正文',sanitized_content:testFinalAnswer,complete:true,saved:true});stream.close();});
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 const state=await page.locator('.ai-msg.assistant .ai-msg-bubble').evaluate(node=>({prefix:node.firstElementChild===originalAnswerParagraph,text:node.textContent,opacity:Array.from(node.children).map(p=>getComputedStyle(p).opacity),runs:node.querySelectorAll('.ai-stream-reveal').length}));
 assert.equal(state.prefix,true);assert.equal(state.text,(await page.evaluate(()=>testFinalAnswer)).replace(/\n/g,''));assert.equal(state.runs,0);assert.ok(state.opacity.every(value=>value==='1'));

});

test('plus menu removes quick commands and both model/effort popups provide a close button without changing the choice',async t=>{
 const page=await fixture(t);await page.locator('#aiPlusBtn').click();assert.equal(await page.locator('#aiQuickGrid,.ai-panel-group--quick').count(),0);assert.doesNotMatch(await page.locator('.ai-plus-panel-content').textContent(),/快捷指令/);
 for(const action of ['open-model','open-think']){
  const row=page.locator('[data-action="'+action+'"]');const before=await row.textContent();await row.click();const popup=page.locator('.ai-select-pop:not(.is-closing)');await popup.waitFor();await popup.evaluate(node=>Promise.all(node.getAnimations({subtree:true}).filter(animation=>animation.effect.getTiming().iterations!==Infinity).map(animation=>animation.finished.catch(()=>{}))));const close=popup.getByRole('button',{name:'关闭',exact:true});assert.equal(await close.isVisible(),true);const size=await close.boundingBox();assert.ok(size.width>=44&&size.height>=44);
  await close.click();await popup.waitFor({state:'detached'});assert.equal(await row.textContent(),before);assert.equal(await row.evaluate(el=>el===document.activeElement),true);
 }
});

test('network-delivered English packets appear on display frames and completion never exposes a gray future paragraph',async t=>{
 const page=await fixture(t,'off');await page.locator('#aiChatMsgInput').fill('English essay');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(async()=>{
  window.essay='The Impact of Short Videos on College Students\n\n'+('In recent years, short videos have swept across campuses like a storm. '.repeat(15))+'\n\nWe should control the screen, not be controlled by it.';
  window.replyFrameTexts=[];window.grayFrame=false;window.doubleCursor=false;window.sampleReply=true;
  function frame(){const bubble=document.querySelector('.ai-msg.assistant .ai-msg-bubble');if(bubble){replyFrameTexts.push(bubble.textContent);if(Array.from(bubble.querySelectorAll('p,span:not(.ai-stream-cursor),strong,em')).some(n=>Number(getComputedStyle(n).opacity)<1))grayFrame=true;const pseudo=getComputedStyle(bubble,'::after');if(bubble.querySelector('.ai-stream-cursor')&&pseudo.content!=='none'&&pseudo.content!=='normal'&&pseudo.display!=='none')doubleCursor=true;}if(sampleReply)requestAnimationFrame(frame);}requestAnimationFrame(frame);
  for(let offset=0;offset<essay.length;offset+=120){emit({type:'content',text:essay.slice(offset,offset+120)});await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));}
  emit({type:'done',content:essay,thinking_mode:'off',complete:true,saved:true});stream.close();
 });
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));const state=await page.evaluate(()=>{sampleReply=false;return{texts:replyFrameTexts.filter((s,i,a)=>i===0||s!==a[i-1]),gray:grayFrame,doubleCursor,final:document.querySelector('.ai-msg.assistant .ai-msg-bubble').textContent,expected:essay.replace(/\n/g,''),runs:document.querySelectorAll('.ai-stream-reveal').length};});
 assert.ok(state.texts.length>=4);assert.ok(state.texts.every((s,i)=>!i||s.startsWith(state.texts[i-1])));assert.ok(state.texts.slice(1).every((s,i)=>s.length-state.texts[i].length<=Math.max(64,Math.ceil(state.expected.length/4))));assert.equal(state.gray,false);assert.equal(state.doubleCursor,false);assert.equal(state.final,state.expected);assert.equal(state.runs,0);
});

test('a completion-only answer finishes promptly and a new conversation cannot receive its late output',async t=>{
 const page=await fixture(t,'off');await page.locator('#aiChatMsgInput').fill('旧会话');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>{window.oldStream=stream;emit({type:'done',content:'旧回答'+('已收到的尾部'.repeat(250)),thinking_mode:'off',complete:true,saved:true});stream.close();});
 await page.waitForFunction(()=>document.querySelector('.ai-msg.assistant .ai-msg-bubble')?.textContent.includes('旧回答')&&!document.querySelector('.ai-msg.generating'));
 await page.getByRole('button',{name:'新对话',exact:true}).click();await page.waitForFunction(()=>window.newCalls===1&&document.querySelector('.ai-chat-empty'));
 await page.locator('#aiChatMsgInput').fill('新会话');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>stream!==oldStream);
 await page.evaluate(()=>{try{oldStream.enqueue(new TextEncoder().encode('data: {"type":"content","text":"迟到的旧数据"}\n\n'));}catch(_){}emit({type:'content',text:'新会话的回答。'});emit({type:'done',content:'新会话的回答。',thinking_mode:'off',complete:true,saved:true});stream.close();});
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 assert.equal(await page.locator('.ai-msg.assistant').count(),1);assert.equal(await page.locator('.ai-msg.assistant .ai-msg-bubble').textContent(),'新会话的回答。');assert.equal(await page.locator('.ai-stream-cursor').count(),0);
});

for(const model of ['deepseek-flash','custom:test-custom'])test(model+': sending a second message while replying runs concurrently without interrupting the first turn',async t=>{
 const page=await fixture(t,'max',model);
 await page.locator('#aiChatMsgInput').fill('第一条问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.turns?.length===1);
 await page.evaluate(()=>{emit({type:'reasoning',text:'第一条的思考过程。'});emit({type:'content',text:'第一条的部分内容。'});});
 await page.waitForFunction(()=>document.querySelector('.ai-msg.assistant .ai-msg-bubble')?.textContent.includes('第一条'));
 assert.equal(await page.locator('#aiChatSendBtn').isEnabled(),true);
 await page.locator('#aiChatMsgInput').fill('紧接着发第二条');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>turns.length===2);
 assert.equal(await page.evaluate(()=>turns[0].signal.aborted||turns[0].cancelled),false);
 assert.equal(await page.locator('.ai-msg.generating').count(),2);
 await page.evaluate(()=>{
  const enc=new TextEncoder();
  const emitFor=(turn,evt)=>{turn.events.push(evt);if(evt.type==='done'&&evt.saved===true)turn.save(false);turn.stream.enqueue(enc.encode('data: '+JSON.stringify(evt)+'\n\n'));};
  emitFor(turns[0],{type:'done',content:'第一条完整回复。',complete:true,saved:true});
  turns[0].stream.close();
  emitFor(turns[1],{type:'done',content:'第二条完整回复。',complete:true,saved:true});
  turns[1].stream.close();
 });
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 assert.equal(await page.locator('.ai-msg.assistant').count(),2);
 assert.equal(await page.locator('.ai-msg.assistant').first().locator('.ai-msg-bubble').textContent(),'第一条完整回复。');
 assert.equal(await page.locator('.ai-msg.assistant').last().locator('.ai-msg-bubble').textContent(),'第二条完整回复。');
 await page.evaluate(()=>__xtjAiAgent.close());await page.evaluate(()=>__xtjAiAgent.open());await page.waitForFunction(()=>document.querySelectorAll('.ai-msg.user').length===2);
 assert.equal(await page.locator('.ai-msg.assistant').first().locator('.ai-msg-bubble').textContent(),'第一条完整回复。');
 assert.equal(await page.locator('.ai-msg.assistant').last().locator('.ai-msg-bubble').textContent(),'第二条完整回复。');
});

test('pause actually cancels a reasoning-only stream and keeps the question and reasoning available after reopening',async t=>{
 const page=await fixture(t);await page.locator('#aiChatMsgInput').fill('没有完成的问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>emit({type:'reasoning',text:'思考到这里还没完成。'}));await page.waitForFunction(()=>document.querySelector('.ai-thinking-body').textContent.includes('思考到这里'));
 await page.evaluate(()=>document.getElementById('aiChatPauseBtn').click());await page.waitForFunction(()=>turns[0].signal.aborted);
 assert.equal(await page.locator('.ai-msg.generating').count(),0);
 // ★ 01 L14：暂停后输入框为空，发送按钮按规则应为 disabled（旧行为是常驻可用）；下文填入新问题后照常可发。
 assert.equal(await page.locator('#aiChatSendBtn').isDisabled(),true);
 await page.evaluate(()=>__xtjAiAgent.close());await page.evaluate(()=>__xtjAiAgent.open());await page.waitForFunction(()=>document.querySelector('.ai-msg.user'));
 assert.match(await page.locator('#panelAiChat').textContent(),/没有完成的问题/);assert.match(await page.locator('.ai-thinking-body').textContent(),/思考到这里/);
 await page.locator('#aiChatMsgInput').fill('继续回答新的问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>turns.length===2);
 assert.ok((await page.evaluate(()=>sent.messages)).some(m=>m.content==='没有完成的问题'));
});

test('a second send during pending authentication lets both independent turns complete without dropping either message',async t=>{
 const page=await fixture(t,'off');await page.evaluate(()=>{let first=true;window.ensureProtectedOperationAuth=()=>{if(first){first=false;return new Promise(resolve=>window.releaseOldAuth=resolve);}return Promise.resolve({ok:true,token:'test-token'});};});
 await page.locator('#aiChatMsgInput').fill('鉴权时等待的第一条');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.releaseOldAuth);
 await page.locator('#aiChatMsgInput').fill('立刻发的第二条');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.turns?.length===1);
 assert.equal(await page.evaluate(()=>sent.message),'立刻发的第二条');assert.ok((await page.evaluate(()=>sent.messages)).some(m=>m.content==='鉴权时等待的第一条'));
 await page.evaluate(()=>releaseOldAuth({ok:true,token:'test-token'}));await page.waitForFunction(()=>window.turns?.length===2);
 assert.equal(await page.locator('.ai-msg.generating').count(),2);
 await page.evaluate(()=>{
  const enc=new TextEncoder();
  turns[0].stream.enqueue(enc.encode('data: '+JSON.stringify({type:'done',content:'第二条先答完',complete:true,saved:true})+'\n\n'));turns[0].stream.close();
  turns[1].stream.enqueue(enc.encode('data: '+JSON.stringify({type:'done',content:'第一条也答完',complete:true,saved:true})+'\n\n'));turns[1].stream.close();
 });
 await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 assert.equal(await page.locator('.ai-msg.assistant').count(),2);
});

test('an unexpected empty stream preserves the unanswered question in the next request context',async t=>{
 const page=await fixture(t,'off');await page.locator('#aiChatMsgInput').fill('连接断开前的问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>stream.close());await page.waitForFunction(()=>!document.querySelector('.ai-msg.generating'));
 assert.equal(await page.locator('.ai-msg.user').count(),1);
 await page.locator('#aiChatMsgInput').fill('接着回答这个');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>turns.length===2);
 assert.ok((await page.evaluate(()=>sent.messages)).some(m=>m.content==='连接断开前的问题'));
});

test('stopping before any output retains only the question and leaves no blank assistant bubble',async t=>{
 const page=await fixture(t,'off');await page.locator('#aiChatMsgInput').fill('停止前的问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>document.getElementById('aiChatPauseBtn').click());assert.equal(await page.locator('.ai-msg.assistant').count(),0);assert.equal(await page.locator('.ai-msg.user').count(),1);
 await page.evaluate(()=>__xtjAiAgent.close());await page.evaluate(()=>__xtjAiAgent.open());await page.waitForFunction(()=>document.querySelector('.ai-msg.user'));
 assert.equal(await page.locator('.ai-msg.assistant').count(),0);await page.locator('#aiChatMsgInput').fill('新的问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>turns.length===2);
 assert.ok((await page.evaluate(()=>sent.messages)).some(m=>m.content==='停止前的问题'));
});

test('cloud history catches up with a reasoning-only interrupted turn without duplicating the cached messages',async t=>{
 const page=await fixture(t);await page.locator('#aiChatMsgInput').fill('云端同步中的问题');await page.locator('#aiChatSendBtn').click();await page.waitForFunction(()=>window.stream);
 await page.evaluate(()=>emit({type:'reasoning',text:'只完成了思考。'}));await page.waitForFunction(()=>document.querySelector('.ai-thinking-body').textContent.includes('只完成了'));
 await page.evaluate(()=>document.getElementById('aiChatPauseBtn').click());await page.evaluate(()=>{const entry=Object.keys(sessionStorage).find(k=>k.startsWith('xtj_ai_history:'));mockHistory=JSON.parse(sessionStorage.getItem(entry)).messages.map(m=>({...m,id:Math.random()}));});
 await page.evaluate(()=>__xtjAiAgent.close());await page.evaluate(()=>__xtjAiAgent.open());await page.waitForFunction(()=>document.querySelector('.ai-msg.user'));await page.waitForTimeout(250);
 assert.equal(await page.locator('.ai-msg.user').count(),1);assert.equal(await page.locator('.ai-msg.assistant').count(),1);assert.match(await page.locator('.ai-thinking-body').textContent(),/只完成了思考/);
});

test('research formats custom content from first packets and keeps live reasoning after completion',async t=>{
 const page=await fixture(t);
 await page.evaluate(()=>{const base=fetch;window.fetch=async(url,options={})=>{if(new URL(url,location.href).pathname.endsWith('/chat'))return new Response(new ReadableStream({start(c){window.researchStream=c;}}),{headers:{'Content-Type':'text/event-stream'}});return base(url,options);};window.researchEmit=e=>researchStream.enqueue(new TextEncoder().encode('data: '+JSON.stringify(e)+'\n\n'));});
 await page.evaluate(()=>__xtjAiAgent.openDeepThink());await page.locator('#dtInput').fill('调查福州的天气');await page.locator('#dtSendBtn').click();await page.waitForFunction(()=>!!window.researchStream);
 await page.evaluate(()=>researchEmit({type:'reasoning',text:'核对实际天气来源'}));
 await page.waitForFunction(()=>document.querySelector('#dtMessages .ai-think-thinking[open] .ai-thought-chunk')?.textContent.includes('核对实际天气来源'));
 assert.equal(await page.locator('#panelAiChat').evaluate(n=>getComputedStyle(n).visibility),'hidden');
 await page.evaluate(()=>researchEmit({type:'content',text:'## 实时结论\n\n**晴天**\n\n- 气温适宜\n'}));
 await page.waitForSelector('#dtMessages .ai-think-answer h2');await page.waitForSelector('#dtMessages .ai-think-answer strong');await page.waitForSelector('#dtMessages .ai-think-answer li');
 assert.equal(await page.locator('#dtMessages .ai-research-done').count(),0,'formatting must precede done');
 await page.evaluate(()=>researchEmit({type:'done',content:'## 实时结论\n\n**晴天**\n\n- 气温适宜\n',conversation_id:'new-cid'}));
 await page.waitForSelector('#dtMessages .ai-research-done');
 // 2026-11-01：研究过程不再摊在卡片里，点卡片在底部面板里查看。
 assert.equal(await page.locator('#dtMessages .ai-think-thinking').isVisible(),false);assert.match(await page.locator('#dtMessages .ai-think-thinking-body').textContent(),/核对实际天气来源/);
 await page.locator('#dtMessages .ai-research-header').click();await page.waitForSelector('.ai-rs-overlay.is-open');
 assert.ok(await page.locator('.ai-rs-process .ai-think-thinking').isVisible());await page.locator('.ai-rs-process .ai-think-thinking > summary').click();
 assert.match(await page.locator('.ai-rs-process .ai-think-thinking-body').textContent(),/核对实际天气来源/);
});

test('research pipeline formats report chunks and displays genuine stages before completion',async t=>{
 const page=await fixture(t,'max','deepseek-flash',true);
 await page.evaluate(()=>{const base=fetch;window.fetch=async(url,options={})=>{const path=new URL(url,location.href).pathname;if(path.endsWith('/config'))return new Response(JSON.stringify({ok:true,config:{enabled:true,name:'小猫',tavily_research:{enabled:true}}}));if(path.endsWith('/research/stream'))return new Response(new ReadableStream({start(c){window.researchStream=c;}}),{headers:{'Content-Type':'text/event-stream'}});return base(url,options);};window.researchEmit=e=>researchStream.enqueue(new TextEncoder().encode('data: '+JSON.stringify(e)+'\n\n'));});
 // Reopen the main page to reload capabilities before entering research.
 await page.evaluate(()=>{__xtjAiAgent.close();return __xtjAiAgent.open();});await page.evaluate(()=>__xtjAiAgent.openDeepThink());
 await page.locator('#dtInput').fill('请调查福州天气变化');await page.locator('#dtSendBtn').click();await page.waitForFunction(()=>!!window.researchStream);
 await page.evaluate(()=>{researchEmit({type:'research_stage',stage:'collect',message:'正在查阅天气来源'});researchEmit({type:'research_thinking',agent_role:'综合研判',chunk:'核对不同来源的时间口径'});researchEmit({type:'research_content',content:'## 来源整理\n\n**天气数据**\n\n- 已核对来源\n'});});
 await page.waitForSelector('#dtMessages .ai-think-answer h2');assert.ok(await page.locator('#dtMessages .ai-think-answer strong').isVisible());assert.match(await page.locator('#dtMessages .ai-think-thinking[open]').textContent(),/正在查阅天气来源/);assert.match(await page.locator('#dtMessages .ai-think-thinking[open]').textContent(),/核对不同来源的时间口径/);
 await page.evaluate(()=>researchEmit({type:'research_done',sources:[],message_id:'fixture-saved-research',saved:true,conversation_id:'new-cid'}));await page.waitForSelector('#dtMessages .ai-research-done');
});
