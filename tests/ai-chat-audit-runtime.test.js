'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('js/core-parts/06-chat-and-nav.js','utf8');
function extract(start,end){const a=source.indexOf(start);return source.slice(a,source.indexOf(end,a));}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return{promise,resolve};}
function sendFixture(){
 const calls=[],input={value:'private draft'},c={currentUser:'A',_authStateEpoch:1,_chatSendFlight:null,_chatHistoryFocus:'',_chatRecordedFile:null,_chatVoice:null,_chatEditDraft:null,_chatReplyDraft:null,_dockChatDraftTimer:null,dockChatActiveUser:'peer',dockChatSending:false,_chatBatchSending:false,_chatSendFlights:new Map(),_chatCommittedRevision:0,_chatCache:{},_chatRenderSignature:{},DM_MARKER:'__dm__',AbortController,Date,Math,URL:{createObjectURL(){return 'blob:local';},revokeObjectURL(){}},document:{getElementById(id){return id==='dockChatInput'?input:{files:[]};},querySelector(){return null;}},console:{warn(){}}};
 for(const name of ['showToast','sendDockChatTyping','renderDockMessages','animateDockChatSend','applyDockChatConversationPreview','clearDockChatFilePreview','touchUserSession','setDockChatUploadProgress','persistDockChatDraft'])c[name]=(...args)=>calls.push({name,args});
 Object.assign(c,{isUserMuted:()=>false,normalizeDockChatMediaFile:f=>f,isBlockedDmFile:()=>false,getChatUploadKind:f=>f.type.split('/')[0],isDmOriginalSendEnabled:()=>false,captureDockChatSendOrigin:()=>null,buildDMMessageContent:(m,p)=>JSON.stringify(p),getDMMessagePayload:m=>JSON.parse(m.content),getDockChatCacheKey:p=>c.currentUser+':'+p,upsertDockChatCacheMessage(p,m){calls.push({name:'cache',owner:c.currentUser,message:m});return[m];},replaceDockChatCacheMessage(p,t,m){calls.push({name:'cache',owner:c.currentUser,message:m});},releaseDockChatLocalPreview(){},buildDmStorageUploadPath:async()=> 'private-path',uploadDmMediaWithProgress:async()=>{calls.push({name:'upload'});return{storage_path:'private-path'};}});
 c.window={get currentUser(){return c.currentUser;},xtjProtectedFetch:async()=>{calls.push({name:'send'});return{ok:true,json:async()=>({ok:true,message:{id:'server',content:'{}'}})};}};
 c._chatContextSeq=0;c._dockChatLocalDrafts={};Object.defineProperty(c.window,'_authStateEpoch',{get(){return c._authStateEpoch;}});
 c.setTimeout=setTimeout;c.clearTimeout=clearTimeout;vm.createContext(c);vm.runInContext(extract('            function isDmNetworkError(', '            var _chatSendFlight = null;'),c);vm.runInContext(extract('            function rememberDockChatDraft(', '            function persistDockChatDraft('),c);vm.runInContext(extract('            async function sendDockChatMessageSingle(', '            // ═════'),c);return{c,calls,input};
}
test('delivery acknowledgement leaves the next selected attachment intact',async()=>{
 const f=sendFixture(),d=deferred();f.c.window.xtjProtectedFetch=async()=>({ok:true,json:()=>d.promise});
 const pending=f.c.sendDockChatMessageSingle(null,'first message');await new Promise(r=>setImmediate(r));
 const before=f.calls.length;d.resolve({ok:true,message:{id:'server',content:'{}'}});await pending;
 assert.equal(f.calls.slice(before).filter(x=>x.name==='clearDockChatFilePreview').length,0);
 assert.equal(f.c._dockChatLocalDrafts['A\u0000peer'].value,'');
});
test('retrying a failed text does not send or discard the next draft attachment',async()=>{
 const f=sendFixture(),next={name:'next.png',size:10,type:'image/png'},bodies=[];
 f.c._chatRecordedFile=next;f.c.prepareDmImageForUpload=async file=>({file});f.c.getMediaUrl=()=> 'https://storage.invalid/next';
 f.c.window.xtjProtectedFetch=async(path,options)=>{bodies.push(JSON.parse(options.body));return{ok:true,json:async()=>({ok:true,message:{id:'server',content:'{}'}})};};
 await f.c.sendDockChatMessageSingle(null,'failed text',{isRetry:true,clientMessageId:'stable',replyDraft:null});
 assert.equal(bodies.length,1);assert.equal(bodies[0].storage_path,undefined);assert.equal(f.c._chatRecordedFile,next);
 assert.equal(f.input.value,'private draft');
});
test('retry action leaves composer text and quote intact and reuses the original quote',async()=>{
 const failed={id:'old',__tempId:'old',__failed:true,__clientMessageId:'stable',content:JSON.stringify({text:'failed text',reply_to:{id:'original-quote'}})};
 const input={value:'new draft'},quote={id:'new-quote'},calls=[];
 const c={currentUser:'A',_authStateEpoch:1,dockChatActiveUser:'peer',dockChatSending:false,
  _chatReplyDraft:quote,_chatCache:{peer:[failed]},_chatRenderSignature:{},
  document:{getElementById:id=>id==='dockChatInput'?input:{files:[]}},window:{currentUser:'A'},
  getDMMessagePayload:m=>JSON.parse(m.content),getDMMessageText:m=>JSON.parse(m.content).text,
  getDockChatCacheKey:()=> 'peer',isUserMuted:()=>false,showToast(){},renderDockMessages(){},releaseDockChatLocalPreview(){},
  sendDockChatMessageSingle:async(file,text,options)=>{calls.push({file,text,options,input:input.value});c._chatCache.peer.push({id:'server'});return{queued:true};}};
 vm.createContext(c);vm.runInContext(extract('            async function resendDmMessage(', '            // Search uses server keyset pagination'),c);
 await c.resendDmMessage(failed);assert.equal(calls[0].input,'new draft');assert.equal(input.value,'new draft');
 assert.equal(c._chatReplyDraft,quote);assert.equal(calls[0].options.replyDraft.id,'original-quote');
 assert.equal(calls[0].options.clientMessageId,'stable');assert.equal(c._chatCache.peer.some(x=>x.id==='old'),false);
});
test('an idempotent delivery acknowledgement deduplicates an already-polled server message',()=>{
 const c={_chatCache:{peer:[{id:'server',content:'{"text":"saved","read_at":"2026-10-12T08:00:00Z"}'},{id:'temp',__tempId:'temp',content:'{"text":"saved"}'}]},
  getDockChatCacheKey:()=> 'peer',getDMMessagePayload:m=>JSON.parse(m.content),sortDockChatMessages:m=>m,window:{}};
 vm.createContext(c);vm.runInContext(extract('            function reconcileDockChatMessage(', '            function removeDockChatCacheMessage('),c);
 const rows=c.replaceDockChatCacheMessage('peer','temp',{id:'server',content:'{"text":"saved"}'});
 assert.equal(rows.length,1);assert.equal(rows[0].id,'server');assert.equal(JSON.parse(rows[0].content).read_at,'2026-10-12T08:00:00Z');
});
test('a stale snapshot never restores withdrawn message content or an older edit',()=>{
 const c={_chatCache:{peer:[]},getDockChatCacheKey:p=>p,sortDockChatMessages:m=>m,
  getDMMessagePayload:m=>{try{return JSON.parse(m.content);}catch(_){return null;}},isDockChatLocalPendingMessage:()=>false};
 vm.createContext(c);vm.runInContext(extract('            function mergeDockChatMessages(', '            function upsertDockChatCacheMessage('),c);
 const old={id:'message',created_at:'2026-10-12T08:00:00Z',content:JSON.stringify({text:'secret',read_at:null})};
 c._chatCache.peer=[{...old,content:JSON.stringify({withdrawn:true,text:'',read_at:'2026-10-12T08:01:00Z'})}];
 assert.equal(JSON.parse(c.mergeDockChatMessages('peer',[old],0)[0].content).withdrawn,true);
 assert.equal(JSON.parse(c.mergeDockChatMessages('peer',[{...old,content:'legacy private text'}],0)[0].content).withdrawn,true);
 c._chatCache.peer=[{...old,content:JSON.stringify({text:'corrected',edited_at:'2026-10-12T08:02:00Z',read_at:'2026-10-12T08:01:00Z'})}];
 const merged=JSON.parse(c.mergeDockChatMessages('peer',[old],0)[0].content);
 assert.equal(merged.text,'corrected');assert.equal(merged.read_at,'2026-10-12T08:01:00Z');
});
test('late read receipts from a previous authentication epoch cannot restore withdrawn content',async()=>{
 const d=deferred(),fresh={id:'message',content:JSON.stringify({withdrawn:true,text:''})};
 const c={_authStateEpoch:1,dockChatActiveUser:'peer',_chatCache:{peer:[fresh]},getDockChatCacheKey:()=> 'peer',
  reconcileDockChatMessage:()=>{throw Error('old receipt must be discarded');},renderDockMessages(){},scheduleDockChatListRefresh(){},updateUnreadBadge(){},Map,Array};
 c.window={currentUser:'A',xtjProtectedFetch:async()=>({ok:true,json:()=>d.promise})};vm.createContext(c);
 const stats=fs.readFileSync('js/core-parts/05-feed-stats.js','utf8'),a=stats.indexOf('            async function markMessagesRead('),b=stats.indexOf('            window.markMessagesRead =',a);
 vm.runInContext(stats.slice(a,b),c);const task=c.markMessagesRead('peer',[],[{id:'message'}]);c._authStateEpoch+=2;
 d.resolve({ok:true,data:[{id:'message',content:'old private text'}]});await task;
 assert.equal(c._chatCache.peer[0],fresh);
});
test('editing response from a previous login cannot overwrite the new draft or unlock its send',async()=>{
 const d=deferred(),calls=[],input={value:'new private draft'};
 const c={currentUser:'A',_authStateEpoch:1,AbortController,dockChatActiveUser:'peer',dockChatSending:false,
  _chatEditDraft:{owner:'A',peer:'peer',id:'old'},_chatCache:{},_chatRenderSignature:{},
  chatFeatureApi:()=>d.promise,showToast:x=>calls.push(x),replaceDockChatCacheMessage:()=>calls.push('replace'),
  renderDockMessages(){},getDockChatCacheKey:()=>'',clearChatMessageDraft:()=>calls.push('clear'),
  document:{getElementById:()=>input}};
 c.window={get currentUser(){return c.currentUser;}};vm.createContext(c);
 vm.runInContext(extract('            async function sendChatEditedMessage(', '            async function setChatReaction('),c);
 const pending=c.sendChatEditedMessage('old edit');c._authStateEpoch+=2;
 c._chatEditDraft={owner:'A',peer:'peer',id:'new'};c.dockChatSending=true;
 d.resolve({message:{id:'old',content:'{}'}});await pending;
 assert.deepEqual(calls,[]);assert.equal(input.value,'new private draft');assert.equal(c.dockChatSending,true);
});
test('image preparation resumed after A→B→A cannot upload or mutate the new session',async()=>{const f=sendFixture(),d=deferred();f.c.prepareDmImageForUpload=()=>d.promise;const promise=f.c.sendDockChatMessageSingle({name:'private.jpg',size:10,type:'image/jpeg'},'secret');f.c.currentUser='B';f.c._authStateEpoch++;f.c.currentUser='A';f.c._authStateEpoch++;f.c._chatSendFlight={newFlight:true};f.c.dockChatSending=true;const before=f.calls.length;d.resolve({file:{name:'ready.jpg',size:5,type:'image/jpeg'},w:2,h:2});await promise;assert.equal(f.calls.slice(before).filter(x=>['upload','send','cache','clearDockChatFilePreview'].includes(x.name)).length,0);assert.equal(f.c.dockChatSending,true);});
test('late response body from account A never enters account B cache or unlocks its send',async()=>{const f=sendFixture(),d=deferred();f.c.window.xtjProtectedFetch=async()=>({ok:true,json:()=>d.promise});const promise=f.c.sendDockChatMessageSingle(null,'secret');await new Promise(r=>setImmediate(r));f.c.currentUser='B';f.c._authStateEpoch++;f.c._chatSendFlight={newFlight:true};const before=f.calls.length;d.resolve({ok:true,message:{id:'server',content:'{}'}});await promise;assert.equal(f.calls.slice(before).filter(x=>x.name==='cache').length,0);assert.equal(f.c.dockChatSending,true);});
test('empty stale snapshot retains only messages committed after read start',()=>{const c={_chatCache:{peer:[{id:'old',__committedRevision:1},{id:'new',__committedRevision:3}]},getDockChatCacheKey:p=>p,sortDockChatMessages:m=>m,isDockChatLocalPendingMessage:()=>false};vm.createContext(c);vm.runInContext(extract('            function mergeDockChatMessages(', '            function upsertDockChatCacheMessage('),c);assert.deepEqual(Array.from(c.mergeDockChatMessages('peer',[],2),m=>m.id),['new']);assert.equal(c.mergeDockChatMessages('peer',[],3).length,0);});
test('XHR 401 awaiting refresh refuses replacement identity token and progress',async()=>{const d=deferred(),requests=[],progress=[],c={currentUser:'A',_authStateEpoch:1,Promise,Error,encodeURIComponent,window:{API_BASE:'',ensureProtectedOperationAuth:async()=>({ok:true,token:'A-token'}),refreshUserToken:()=>d.promise},XMLHttpRequest:class{constructor(){this.upload={};requests.push(this);}open(){}setRequestHeader(){}send(){}abort(){this.onabort?.();}}};vm.createContext(c);vm.runInContext(extract('            function uploadDmMediaWithProgress(', '            // ★ 2026-09-25：muteLoadingSkeleton'),c);const promise=c.uploadDmMediaWithProgress('path','image',{type:'image/jpeg'},(...x)=>progress.push(x));const rejection=assert.rejects(promise,e=>e.code==='identity_changed');await new Promise(r=>setImmediate(r));requests[0].status=401;requests[0].responseText='{}';requests[0].onload();c.currentUser='B';c._authStateEpoch++;requests[0].upload.onprogress({lengthComputable:true,loaded:1,total:2});d.resolve('B-token');await rejection;assert.equal(requests.length,1);assert.equal(progress.length,0);});
test('SSE accepts CRLF split across chunks without duplicate dispatch',async()=>{
  // ★ 02 L1（CR-only 行分隔）：裸 CR 分隔的 SSE 行曾只在已删的 transport 里处理，
  //   内联读流循环只按 LF 拆行会整段丢弃。本用例随内联循环的 CR-only 修复恢复：
  //   生产循环把裸 CR 也当行分隔（split 用 /\r\n|\r|\n/ 或先把裸 CR 归一化为 LF），
  //   下面的 run() 按同一行协议喂数；断言同时钉住源码口径与行为。
  const agentSrc=fs.readFileSync('js/ai-agent.js','utf8');
  const c={window:{},TextDecoder,URL,Promise};vm.createContext(c);
  const sStart=agentSrc.indexOf('  function sseDataOf(line) {');
  assert.ok(sStart>=0,'js/ai-agent.js 应有 sseDataOf');
  const sEnd=agentSrc.indexOf('\n  }\n',sStart)+4;
  vm.runInContext(agentSrc.slice(sStart,sEnd),c);
  assert.equal(c.sseDataOf('data: first'),'first');
  assert.equal(c.sseDataOf('data:first'),'first');
  assert.equal(c.sseDataOf('data:  spaced'),' spaced');
  assert.equal(c.sseDataOf('event: delta'),null);
  assert.equal(c.sseDataOf(': ping'),null);
  assert.equal(c.sseDataOf(''),null);
  assert.ok(agentSrc.includes("buffer.split('\\n')") || /buffer\.split\(\/\\r\\n\|\\r\|\\n\/\)/.test(agentSrc),'stream loop must split on LF (or a CR-aware pattern)');
  assert.ok(agentSrc.includes(".replace(/\\r$/, '')") || /buffer\.split\(\/\\r\\n\|\\r\|\\n\/\)/.test(agentSrc),'stream loop must strip a trailing CR per line (or split CR-aware)');
  // ★ CR-only：内联循环必须把裸 CR 当行分隔，常见写法三选一（split 用 CR-aware 正则，
  //   或先把裸 CR 归一化为 LF）；任一成立即算覆盖，A 组落定具体写法后按实现收敛此处。
  assert.ok(/buffer\.split\(\/\\r\\n\|\\r\|\\n\/\)/.test(agentSrc)
    || /replace\(\/\\r\(\?!\\n\)\/g,\s*'\\n'\)/.test(agentSrc)
    || /replace\(\/\\r\\n\?\/g,\s*'\\n'\)/.test(agentSrc),
    'stream loop must treat a bare CR as a line separator (02 L1 CR-only)');
  const run=async chunks=>{
    const events=[];let buffer='';const decoder=new TextDecoder();
    const feed=line=>{if(!line||line.startsWith(':'))return;const data=c.sseDataOf(line);if(data===null)return;events.push(data);};
    for(const chunk of chunks){
      buffer+=decoder.decode(new TextEncoder().encode(chunk),{stream:true});
      const lines=buffer.split(/\r\n|\r|\n/);buffer=lines.pop()||'';
      for(const raw of lines)feed(raw.replace(/\r$/,''));
    }
    buffer+=decoder.decode();
    if(buffer)for(const raw of buffer.split(/\r\n|\r|\n/))feed(raw.replace(/\r$/,''));
    return events;
  };
  assert.deepEqual(await run(['data: one\r','\n\r','\ndata: two\r','\n\r','\n']),['one','two']);
  assert.deepEqual(await run(['data: {"data":"a"}\r\n','data: {"data":"b"}\r','\n']),['{"data":"a"}','{"data":"b"}']);
  // ★ CR-only 行分隔：整段只用裸 CR 分隔、以及 CR 与 CRLF/LF 混用时，事件不得丢失或粘连。
  assert.deepEqual(await run(['data: one\rdata: two\r']),['one','two']);
  assert.deepEqual(await run(['data: {"data":"a"}\rdata: {"data":"b"}\r']),['{"data":"a"}','{"data":"b"}']);
  assert.deepEqual(await run(['data: one\r\ndata: two\rdata: three\n']),['one','two','three']);
  assert.deepEqual(await run(['data: split\r','data: across\r']),['split','across']);
});
test('multi-window push suppression matches the visible client peer rather than unrelated visible page',async()=>{const handlers={},shown=[],clients=[{id:'chat',url:'https://xtj.test/',visibilityState:'hidden'},{id:'home',url:'https://xtj.test/',visibilityState:'visible'}];let state={owner:'A',clients:{chat:{owner:'A',peer:'P'},home:{owner:'A',peer:''}}};const c={self:{location:{origin:'https://xtj.test'},addEventListener:(k,f)=>handlers[k]=f,clients:{matchAll:async()=>clients},registration:{showNotification:async(t,n)=>shown.push(n)}},caches:{open:async()=>({match:async()=>new Response(JSON.stringify(state)),put:async(u,r)=>state=await r.json()})},Response,URL,Set};vm.createContext(c);c.Request=Request;c.Headers=Headers;c.importScripts=file=>vm.runInContext(fs.readFileSync(require('node:path').join(process.cwd(),file),'utf8'),c);vm.runInContext(fs.readFileSync('chat-notifications-sw.js','utf8'),c);const push=async()=>{let p;handlers.push({data:{json:()=>({type:'chat-message',owner:'A',peer:'P',id:'id'})},waitUntil:x=>p=x});await p;};await push();assert.equal(shown.length,1);clients[0].visibilityState='visible';await push();assert.equal(shown.length,1);let p;handlers.message({source:clients[0],data:{type:'XTJ_CHAT_PUSH_STATE',owner:'B',peer:'P'},waitUntil:x=>p=x});await p;assert.equal(state.clients.chat.owner,'B');assert.equal(state.clients.home.owner,'A');});
test('pending push synchronization reruns for account B after delayed A config finishes',async()=>{const d=deferred(),posts=[],subscriptions=[],registration={active:{postMessage:m=>posts.push(m)},pushManager:{getSubscription:async()=>({options:{},toJSON:()=>({endpoint:'test'})})}},storage=new Map([['xtj_chat_push_A','on'],['xtj_chat_push_B','on']]);const c={currentUser:'A',_authStateEpoch:1,currentDockTab:'chat',dockChatActiveUser:'P',localStorage:{getItem:k=>storage.get(k)},navigator:{serviceWorker:{getRegistration:async()=>registration,register:async()=>registration,ready:Promise.resolve(registration)}},Notification:{permission:'granted'},Uint8Array,Promise,btoa:x=>Buffer.from(x).toString('base64'),atob:x=>Buffer.from(x,'base64').toString(),window:{}};c.window={isSecureContext:true,PushManager:class{},Notification:c.Notification,get currentUser(){return c.currentUser;},xtjProtectedFetch:async(path,opts)=>{if(path.endsWith('/config') && opts.authOwner==='A')return d.promise;if(path.endsWith('/subscribe'))subscriptions.push(opts.authOwner);return{ok:true,json:async()=>({ok:true,public_key:'YQ=='})};},__xtjSyncChatPush:()=>{c.followup=c.syncChatPushState();}};vm.createContext(c);vm.runInContext(extract('            var _chatPushSyncing=', '            async function toggleChatPush()'),c);const first=c.syncChatPushState();await new Promise(r=>setImmediate(r));c.currentUser='B';c._authStateEpoch++;await c.syncChatPushState();d.resolve({ok:true,json:async()=>({ok:true,public_key:'YQ=='})});await first;await c.followup;assert.deepEqual(subscriptions,['B']);assert.equal(posts.at(-1).owner,'B');});
test('F-M2: 已读分批失败不中止后续批，失败 id 只补推一次', async () => {
  const calls = [], timers = [];
  const ids = Array.from({ length: 450 }, (_, i) => ({ id: 'id' + i }));
  const c = {
    _authStateEpoch: 1, dockChatActiveUser: 'peer',
    _chatCache: { peer: [{ id: 'id200', content: '{}' }] },
    getDockChatCacheKey: () => 'peer',
    getDMMessageReadAt: () => null,
    reconcileDockChatMessage: (local, authoritative) => authoritative,
    renderDockMessages() {}, scheduleDockChatListRefresh() {}, updateUnreadBadge() {},
    console: { warn() {} },
    setTimeout(fn, ms) { timers.push({ fn, ms }); return timers.length; }
  };
  c.window = {
    get currentUser() { return 'A'; },
    xtjProtectedFetch: async (path, opts) => {
      const body = JSON.parse(opts.body);
      calls.push(body.message_ids);
      if (calls.length === 1) return { ok: false, json: async () => ({ ok: false, error: 'boom' }) };
      if (calls.length === 2) return { ok: true, json: async () => ({ ok: true, data: [{ id: 'id200', content: '{"read_at":"t"}' }], failed_ids: ['id250'] }) };
      return { ok: true, json: async () => ({ ok: true, data: [], failed_ids: [] }) };
    }
  };
  vm.createContext(c);
  const stats = fs.readFileSync('js/core-parts/05-feed-stats.js', 'utf8');
  const a = stats.indexOf('            async function markMessagesRead(');
  const b = stats.indexOf('            window.markMessagesRead =', a);
  vm.runInContext(stats.slice(a, b), c);
  // 旧实现：第一批 throw 会中止，后两批永远发不出去
  await c.markMessagesRead('peer', [], ids);
  assert.equal(calls.length, 3, '三批必须全部发出');
  assert.equal(calls[0].length, 200);
  assert.equal(calls[1].length, 200);
  assert.equal(calls[2].length, 50);
  assert.equal(JSON.parse(c._chatCache.peer[0].content).read_at, 't', '成功批的行必须用服务端权威值回填');
  assert.equal(timers.length, 1, '失败 id 必须安排一次补推');
  assert.equal(timers[0].ms, 5000);
  await timers[0].fn();
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls.length, 5, '补推的 201 个 id 按 200 分批发出');
  assert.equal(calls[3].length, 200);
  assert.deepEqual(calls[4], ['id250'], '补推第二批只有第二批失败的那 1 个');
  assert.ok(calls[3].includes('id0'));
  assert.equal(timers.length, 1, '补推不再安排第二次定时器，避免无限重试');
});
