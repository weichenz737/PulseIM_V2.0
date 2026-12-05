import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const code=ts.transpile(fs.readFileSync(new URL('../src/composables/useOwnMomentsCover.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
const settle=async()=>{for(let i=0;i<16;i++)await Promise.resolve()}
function environment(options={}){
 const window=new EventTarget(),storage=new Map(),controllers=[],updates=[]
 const user={userId:'one',nickname:'Current',avatar:'',signature:'',setUserInfo(info){Object.assign(this,info)}}
 let failUpdate=false,upload=options.upload||(async()=>({url:'/files/new/download',originalUrl:'/files/original/download'}))
 const api={fetchUserProfile:options.profile||(async()=>({userId:user.userId,nickname:'Current',avatarUrl:'',signature:'hello',momentsCoverUrl:'/files/old/download'})),updateUserProfile:async data=>{if(failUpdate)throw Error('failed');updates.push(data)}}
 function create(){
  const hooks={},watches=[],exports={}
  const vue={ref:v=>({value:v}),watch(_get,fn,opts){watches.push(fn);if(opts?.immediate)fn()}}
  for(const h of ['onMounted','onActivated','onDeactivated','onUnmounted'])vue[h]=fn=>hooks[h]=fn
  vm.runInNewContext(code,{exports,Error,CustomEvent,window,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},Image:class{complete=false;naturalWidth=1;set src(v){this.complete=true;this.onload?.()}async decode(){}},require(name){
   if(name==='vue')return vue
   if(name==='@/stores/user')return{useUserStore:()=>user}
   if(name==='@/api/contact')return api
   if(name==='@/api/file')return{resolveFileUrl:x=>x,extractChatFileId:x=>x.match(/\/files\/([^/]+)\//)?.[1]||'',normalizeUploadContentType:f=>f.type,uploadChatFile:f=>upload(f)}
   if(name==='@/utils/fileCache')return{getCachedChatFile:async()=>''}
   if(name==='@/utils/momentMedia')return{createMomentMediaCacheGuard:()=>({dispose(){},activate(){},deactivate(){},onLoaded(){}}),getStableMomentMedia:id=>id==='old'?{url:'blob:old',variant:'preview'}:null,loadMomentMediaWithRetry:async id=>'blob:'+id}
   throw Error(name)
  }})
  const state=exports.useOwnMomentsCover();hooks.onMounted();const c={...state,hooks,watches};controllers.push(c);return c
 }
 return{create,user,storage,updates,controllers,fail(value){failUpdate=value},upload(fn){upload=fn}}
}
const file={type:'image/png',size:100,name:'cover.png'}
test('returning reuses the loaded cover profile until an explicit refresh',async()=>{
 let reads=0;const env=environment({profile:async()=>{reads++;return{nickname:'Current',avatarUrl:'',momentsCoverUrl:'/files/old/download'}}}),a=env.create();await settle()
 assert.equal(reads,1)
 a.hooks.onDeactivated();a.hooks.onActivated();await settle();assert.equal(reads,1)
 await a.refresh(true);assert.equal(reads,2)
 a.hooks.onDeactivated();a.hooks.onActivated();await settle();assert.equal(reads,2)
})
test('saving either header persists the same source and synchronizes the other header',async()=>{
 const env=environment(),a=env.create(),b=env.create();await settle()
 assert.equal(a.coverUrl.value,'blob:old');assert.equal(b.coverUrl.value,'blob:old')
 await a.save(file);await settle()
 assert.equal(env.updates[0].momentsCoverUrl,'/files/original/download')
 assert.equal(a.coverUrl.value,'blob:original');assert.equal(b.coverUrl.value,'blob:original')
 assert.equal(env.storage.get('pulse_moments_cover_source:one'),'/files/original/download')
})
test('a failed profile update retains the previous image and allows a later retry',async()=>{
 const env=environment(),a=env.create();await settle();env.fail(true)
 await assert.rejects(a.save(file),/failed/);assert.equal(a.coverUrl.value,'blob:old');assert.equal(a.updating.value,false)
 assert.equal(env.storage.get('pulse_moments_cover_source:one'),'/files/old/download')
 env.fail(false);await a.save(file);await settle();assert.equal(a.coverUrl.value,'blob:original')
})
test('a profile request started before saving cannot restore an obsolete cover',async()=>{
 let finish;const env=environment({profile:()=>new Promise(r=>finish=r)}),a=env.create()
 await a.save(file);finish({nickname:'Old',avatarUrl:'',momentsCoverUrl:'/files/old/download'});await settle()
 assert.equal(a.coverUrl.value,'blob:original');assert.equal(env.user.nickname,'Current')
})
test('switching account while upload is in flight cannot update the new account',async()=>{
 let finish;const env=environment({upload:()=>new Promise(r=>finish=r)}),a=env.create();await settle()
 const sending=a.save(file);env.user.userId='two';a.watches.forEach(fn=>fn());await settle()
 finish({url:'/files/wrong-account/download'});assert.equal(await sending,false);await settle()
 assert.equal(env.updates.length,0);assert.equal(a.coverUrl.value,'blob:old')
 assert.equal(env.storage.get('pulse_moments_cover_source:two'),'/files/old/download')
})
test('invalid files never upload, and concurrent selections share the busy guard',async()=>{
 let calls=0,finish;const env=environment({upload:()=>{calls++;return new Promise(r=>finish=r)}}),a=env.create();await settle()
 await assert.rejects(a.save({...file,type:'video/mp4'}),/请选择图片/)
 await assert.rejects(a.save({...file,size:101*1024*1024}),/100MB/)
 assert.equal(calls,0)
 const first=a.save(file);assert.equal(await a.save(file),false);assert.equal(calls,1)
 finish({url:'/files/new/download'});await first
})
