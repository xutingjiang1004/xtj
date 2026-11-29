'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),express=require('express'),request=require('supertest');
const attachments=require('../render-api/post-attachments'),{parsePostMediaUrl,isLocalUploadUrl}=require('../render-api/post-media'),{isNormalPost}=require('../render-api/post-query');
const {readRelationPage,readFeedEngagement}=require('../render-api/post-interactions');
const source=fs.readFileSync('render-api/server.js','utf8'),origin='https://project.supabase.co';
const id=n=>`8c1cb02d-74d0-4e45-9e15-${String(n).padStart(12,'0')}`;
const picture=(post,n)=>({id:'media-'+post+'-'+n,post_id:post,position:n,media_type:'image',media_url:origin+`/storage/v1/object/public/uploads/posts/${post}-${n}.png`,storage_path:`posts/${post}-${n}.png`,upload_id:'upload-id-'+post+'-'+n,width:400,height:300,file_size:100});
function fixture(){
 const posts=[{id:id(1),user_name:'alice',content:'公开',visibility:'public',media_type:'album',media_url:picture(id(1),0).media_url,created_at:'2026-10-03T00:00:00Z',views:7},{id:id(2),user_name:'alice',content:'私密',visibility:'private',media_type:'album',media_url:picture(id(2),0).media_url,created_at:'2026-10-02T00:00:00Z'},{id:id(3),user_name:'alice',content:'已删除',visibility:'public',media_type:'album',is_deleted:true,created_at:'2026-10-01T00:00:00Z'},{id:id(4),user_name:'alice',media_type:'__dm__',visibility:'public',created_at:'2026-10-01T00:00:00Z'}];
 const media=posts.flatMap(p=>[picture(p.id,0),picture(p.id,1)]),comments=Array.from({length:501},(_,n)=>({id:String(n+1),post_id:id(1),user_name:n===500?'cat_ai':'alice',content:'comment-'+n,parent_comment_id:n>0?'1':null,generated_by_ai:n===500,created_at:'2026-10-03T00:00:00.123456Z'})),likes=Array.from({length:55},(_,n)=>({id:String(n+1),post_id:id(1),user_name:n===54?'alice':'bob-'+n,created_at:'2026-10-03T00:00:00.123456Z'}));
 const reads=[],rpc=[],profileReads=[];let defaultVisibility='public',failAttachments=false;const db={from(table){let predicates=[],lo=0,hi=Infinity,fields='*',single=false;const q={select(f){fields=f;return q;},eq(k,v){predicates.push(r=>r[k]===v);return q;},in(k,values){if(table==='post_attachments')reads.push(Array.from(values));predicates.push(r=>values.includes(r[k]));return q;},or(expr){if(expr.startsWith('created_at.')){const m=expr.match(/^created_at\.(lt|gt)\.([^,]+),and\(created_at\.eq\.[^,]+,id\.(?:lt|gt)\.([^\)]+)\)$/);predicates.push(r=>{const c=String(r.created_at).localeCompare(m[2])||(BigInt(r.id)<BigInt(m[3])?-1:BigInt(r.id)>BigInt(m[3])?1:0);return m[1]==='gt'?c>0:c<0;});}else if(expr.startsWith('media_type.'))predicates.push(isNormalPost);else if(expr.startsWith('is_deleted.'))predicates.push(r=>r.is_deleted!==true);else if(expr.startsWith('visibility.')){const user=expr.match(/user_name\.eq\."?([^" ,]+)"?/)[1];predicates.push(r=>r.visibility==='public'||r.user_name===user);}return q;},order(){return q;},limit(n){hi=n-1;return q;},range(a,b){lo=a;hi=b;return q;},maybeSingle(){single=true;return q;},then(a,b){if(table==='post_attachments'&&failAttachments)return Promise.resolve({error:Error('offline')}).then(a,b);const all=({posts,post_attachments:media,comments,likes}[table]||[]).filter(r=>predicates.every(f=>f(r)));let data=all.slice(lo,hi+1).map(r=>fields==='*'?{...r}:Object.fromEntries(fields.split(',').map(k=>k.trim()).map(k=>{const [name,cast]=k.split('::');return[name,cast==='text'&&r[name]!=null?String(r[name]):r[name]];})));if(single)data=data[0]||null;return Promise.resolve({data,count:all.length}).then(a,b);}};return q;},async rpc(name,args){rpc.push({name,args});if(name==='xtj_feed_engagement'){const selected=posts.filter(p=>args.p_post_ids.includes(p.id));return {data:{posts:selected.map(p=>({id:p.id,like_count:likes.filter(l=>l.post_id===p.id).length,comment_count:comments.filter(c=>c.post_id===p.id).length,liked_by_me:likes.some(l=>l.post_id===p.id&&l.user_name===args.p_owner)})),comments:comments.filter(c=>args.p_post_ids.includes(c.post_id)).slice(0,3),likes:likes.filter(l=>args.p_post_ids.includes(l.post_id)&&l.user_name===args.p_owner)}};}return{data:{ok:true,post:{id:id(9),...args.p_payload},attachments:args.p_attachments.map(x=>({...x,post_id:id(9)}))}};}};
 const app=express();app.use(express.json());const auth=(req,res,next)=>{req.userName=req.get('x-user')||'';next();};
 const context={console,app,supabase:db,readRelationPage,readFeedEngagement,readPostViewers:require('../render-api/post-viewers').readPostViewers,normalizePostId:v=>/^[a-f0-9-]{36}$/i.test(v)?v:null,profileSettings:{readProfileSettings:async(db,actor)=>{profileReads.push(actor);return{default_visibility:defaultVisibility}}},optionalAuth:auth,authenticateUser:(req,res,next)=>req.get('x-user')?auth(req,res,next):res.sendStatus(401),rateLimit:()=>auth,userBanError:()=>null,...attachments,parsePostMediaUrl,isLocalUploadUrl,isNormalPost,canUserViewPost:require('../render-api/post-visibility').canUserViewPost,stripPostVisibilityAudience:require('../render-api/post-visibility').stripPostVisibilityAudience,isOssMediaUrl:()=>false,verifyPostOssMedia:async()=>({ok:true}),markAuxAttached:async()=>0,sanitizePostContent:require('../render-api/post-meta').sanitizePostContent,SERVER_HOSTNAME:'',SUPABASE_URL:origin,ADMIN_USERNAME:'xxz',pgrstQuote:v=>'"'+v+'"',looksLikeSystemTelemetry:()=>false,getClientIp:()=>'',isPrivateOrReservedIp:()=>false,resolveIpRegion:async()=>({status:'pending'}),sanitizeError:e=>e.message};vm.createContext(context);
 const start=source.indexOf('async function readPostDetailComments('),end=source.indexOf('async function aiSiteCreateConfirmation(',start);vm.runInContext(source.slice(start,end),context);
 const feed=source.indexOf("app.post('/api/post/media/batch'"),feedEnd=source.indexOf('// ===================== 照片墙接口',feed);vm.runInContext(source.slice(feed,feedEnd),context);
 const create=source.indexOf("app.post('/api/post/create'"),createEnd=source.indexOf("app.post('/api/post/update'",create);vm.runInContext(source.slice(create,createEnd),context);
 return{app,reads,rpc,posts,media,comments,profileReads,setDefaultVisibility(v){defaultVisibility=v;},setFailAttachments(v){failAttachments=v;}};
}
test('real Detail route never queries or exposes private, deleted or system attachments to an unauthorized caller',async()=>{
 const f=fixture();for(const actor of ['', 'bob'])await request(f.app).get('/api/post/detail/'+id(2)).set('x-user',actor).expect(404);assert.deepEqual(f.reads,[]);
 await request(f.app).get('/api/post/detail/'+id(3)).expect(422);await request(f.app).get('/api/post/detail/'+id(4)).expect(422);assert.deepEqual(f.reads,[]);
 const own=await request(f.app).get('/api/post/detail/'+id(2)).set('x-user','alice').expect(200);assert.equal(own.body.post.media_items.length,2);assert.deepEqual(f.reads,[[id(2)]]);assert.ok(own.body.post.media_items.every(x=>!('storage_path'in x)&&!('upload_id'in x)));
});
test('real Feed route batches only public/own attachments and fails explicitly on attachment outage',async()=>{
 const f=fixture();const anon=await request(f.app).get('/api/feed').expect(200);assert.deepEqual(anon.body.posts.map(p=>p.id),[id(1)]);assert.deepEqual(f.reads,[[id(1)]]);
 const own=await request(f.app).get('/api/feed').set('x-user','alice').expect(200);assert.deepEqual(own.body.posts.map(p=>p.id),[id(1),id(2)]);assert.deepEqual(f.reads.at(-1),[id(1),id(2)]);
 f.setFailAttachments(true);const unavailable=await request(f.app).get('/api/feed').expect(503);assert.equal(unavailable.body.retryable,true);await request(f.app).get('/api/post/detail/'+id(1)).expect(503);
});
test('the administrator sees only public posts and their own: no one else\'s private post in Feed, Detail or its relations',async()=>{
 const f=fixture();
 // id(2) is alice's private post. The administrator account (xxz) is another user as far as reading goes.
 const feed=await request(f.app).get('/api/feed').set('x-user','xxz').expect(200);
 assert.deepEqual(feed.body.posts.map(p=>p.id),[id(1)],'Feed hides alice\'s private post from the administrator');
 assert.deepEqual(f.reads.at(-1),[id(1)],'and never reads its attachments');
 await request(f.app).get('/api/post/detail/'+id(2)).set('x-user','xxz').expect(404);
 await request(f.app).get('/api/post/detail/'+id(2)+'/relations/likes').set('x-user','xxz').expect(404);
 const own=await request(f.app).get('/api/feed').set('x-user','alice').expect(200);
 assert.deepEqual(own.body.posts.map(p=>p.id),[id(1),id(2)],'the author still sees the private post');
});
test('the viewer list is for signed-in users only; likes stay public',async()=>{
 const f=fixture();
 const guest=await request(f.app).get('/api/post/detail/'+id(1)+'/relations/views').expect(401);
 assert.equal(guest.body.code,'login_required');
 const member=await request(f.app).get('/api/post/detail/'+id(1)+'/relations/views').set('x-user','bob').expect(200);
 assert.equal(member.body.ok,true);assert.ok(Array.isArray(member.body.data));
 await request(f.app).get('/api/post/detail/'+id(1)+'/relations/likes').expect(200);
});
test('Detail bounds the first response and paginates complete replies past 500 with independent totals',async()=>{
 const f=fixture();const res=await request(f.app).get('/api/post/detail/'+id(1)).set('x-user','alice').expect(200);
 assert.equal(res.body.comments.length,30);assert.equal(res.body.post.views,7);assert.equal(res.body.post.like_count,55);assert.equal(res.body.post.liked_by_me,true);assert.equal(res.body.post.comment_count,501);
 const all=res.body.comments.slice();let cursor=res.body.comments_page.next_cursor;
 while(cursor){const next=await request(f.app).get('/api/post/detail/'+id(1)+'/relations/comments').set('x-user','alice').query({cursor}).expect(200);all.push(...next.body.data);cursor=next.body.next_cursor;}
 assert.equal(all.length,501);assert.equal(new Set(all.map(row=>row.id)).size,501);assert.equal(all.at(-1).generated_by_ai,true);assert.equal(all.at(-1).parent_comment_id,'1');
});
test('real Create route derives author and cover server-side and rejects oversized/mixed/duplicate attachment sets',async()=>{
 const f=fixture(),items=[picture(id(1),0),picture(id(1),1)];
 await request(f.app).post('/api/post/create').send({attachments:items}).expect(401);
 const res=await request(f.app).post('/api/post/create').set('x-user','alice').send({user_name:'xxz',content:'真正多图',media_url:'https://evil.example/cover',media_type:'album',visibility:'private',attachments:items}).expect(201);
 assert.equal(res.body.data.user_name,'alice');assert.equal(res.body.data.media_url,items[0].media_url);assert.equal(f.rpc.length,1);assert.equal(f.rpc[0].name,'create_post_with_attachments');assert.equal(f.rpc[0].args.p_attachments.length,2);
 for(const body of [{attachments:Array.from({length:19},(_,n)=>picture(id(1),n))},{attachments:items,media_type:'video'},{attachments:[items[0],items[0]]}])await request(f.app).post('/api/post/create').set('x-user','alice').send(body).expect(400);
 assert.equal(f.rpc.length,1);
});

test('attachment batch gives author and other accounts the same public gallery, protects private/system/deleted posts and validates bounded IDs',async()=>{
 const f=fixture();const ids=f.posts.map(p=>p.id);
 for(const actor of ['', 'bob']){const res=await request(f.app).post('/api/post/media/batch').set('x-user',actor).send({post_ids:ids}).expect(200);assert.deepEqual(res.body.posts.map(p=>p.id),[id(1)]);assert.equal(res.body.posts[0].media_items.length,2);assert.deepEqual(f.reads.at(-1),[id(1)]);assert.ok(res.body.posts[0].media_items.every(p=>!('storage_path'in p)&&!('upload_id'in p)));assert.equal(res.headers['cache-control'],'no-store');}
 const own=await request(f.app).post('/api/post/media/batch').set('x-user','alice').send({post_ids:ids}).expect(200);assert.deepEqual(own.body.posts.map(p=>p.id),[id(1),id(2)]);assert.equal(own.body.posts[0].media_items.length,2);
 for(const post_ids of [[],['bad-id'],Array(51).fill(id(1))])await request(f.app).post('/api/post/media/batch').send({post_ids}).expect(400);
 f.setFailAttachments(true);const unavailable=await request(f.app).post('/api/post/media/batch').send({post_ids:[id(1)]}).expect(503);assert.equal(unavailable.body.retryable,true);
});

test('real Create route uses account default visibility only when the user did not explicitly choose a range',async()=>{
 const f=fixture();f.setDefaultVisibility('private');
 const a=await request(f.app).post('/api/post/create').set('x-user','alice').send({content:'使用隐私默认值',user_name:'bob',attachments:[picture(id(1),0)]}).expect(201);assert.equal(a.body.data.visibility,'private');assert.deepEqual(f.profileReads,['alice']);
 const b=await request(f.app).post('/api/post/create').set('x-user','alice').send({content:'这条明确公开',visibility:'public',attachments:[picture(id(1),1)]}).expect(201);assert.equal(b.body.data.visibility,'public');assert.deepEqual(f.profileReads,['alice']);
});
