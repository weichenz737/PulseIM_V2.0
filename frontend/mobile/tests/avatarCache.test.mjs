import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const source=fs.readFileSync(new URL('../src/stores/avatarCache.ts',import.meta.url),'utf8')
function setup(){
 const exports={},storage=new Map(),calls=[];let refreshes=0
 vm.runInNewContext(ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{
  exports,URL,Request,Response,Blob,window:{location:{origin:'https://localhost'}},localStorage:{getItem:()=>null,setItem(){}},
  require(name){
   if(name.includes('binaryCache'))return {openBinaryCache:async()=>({match:async r=>storage.get(r.url)?.clone(),put:async(r,v)=>storage.set(r.url,v.clone())})}
   if(name.includes('api/http'))return {getToken:()=> 'private-token',refreshTokenIfNeeded:async()=>{refreshes++;return 'private-token'}}
   if(name.includes('resumableDownload'))return {fetchBinaryResponse:async(url,options)=>{calls.push({url,options});return new Response(new Blob(['portrait'],{type:'image/png'}),{status:200,headers:{'Content-Type':'image/png'}})}}
   throw new Error(name)
  },
 })
 return {...exports,calls,refreshes:()=>refreshes}
}
test('built-in and public avatar renditions use cached image bytes, including prefixed web routes',async()=>{
 const e=setup()
 for(const source of ['http://server/api/v1/auth/avatars/support?v=1','http://server/pulseim/api/v1/auth/avatars/preset-9?v=2','http://server/api/v1/files/abc/avatar']){
  assert.equal(e.isCacheableAvatarUrl(source),true)
  const [a,b]=await Promise.all([e.loadCachedUserAvatar('owner','friend',source),e.loadCachedUserAvatar('owner','friend',source)])
  assert.match(a,/^blob:/);assert.equal(a,b)
  assert.equal(e.getCachedUserAvatar('owner','friend',source),a)
 }
 assert.equal(e.calls.length,3);assert.equal(e.refreshes(),0)
 for(const call of e.calls){assert.deepEqual(Object.keys(call.options.headers),[]);assert.equal(call.options.credentials,'omit')}
 assert.equal(e.isCacheableAvatarUrl('https://localhost/pulse-flow-logo.png'),false)
})
test('private uploaded avatar downloads retain authentication',async()=>{
 const e=setup();const url='http://server/api/v1/files/raw/private.jpg?avatar=1'
 const image=await e.loadCachedUserAvatar('owner','friend',url)
 assert.match(image,/^blob:/);assert.equal(e.calls.length,1);assert.equal(e.calls[0].options.headers.Authorization,'Bearer private-token')
})
test('the signed-in account shares one public portrait Blob with its first chat message', async () => {
 const e=setup(), source='https://server/api/v1/auth/avatars/preset-5?v=2'
 const [a,b]=await Promise.all([e.loadCachedUserAvatar('owner','owner',source),e.loadCachedUserAvatar('owner','owner',source)])
 assert.match(a,/^blob:/);assert.equal(a,b)
 assert.equal(e.getCachedAccountAvatar('owner',source),a)
 assert.equal(e.getCachedUserAvatar('owner','owner',source),a)
 assert.equal(e.calls.length,1);assert.equal(e.refreshes(),0)
})
