import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'

function setup(android = true) {
  const user=vue.reactive({isLoggedIn:false,userId:''}),opened=[],routes=[]
  let status={enabled:true,batteryExempt:false,backgroundRestricted:false,autoStartState:'unknown'},resume,confirmed=false,busy=false,generation=0,checks=0,request
  const exports={}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/composables/useBackgroundAccessGuard.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{
    exports,require(name){
      if(name==='vue')return vue
      if(name.endsWith('/user'))return {useUserStore:()=>user}
      if(name.endsWith('/platform'))return {isAndroid:android}
      if(name.endsWith('/accountIdentity'))return {accountIdentity:()=>({generation}),sameAccount:a=>a.generation===generation}
      if(name.endsWith('/app'))return {onAppStateChange:async callback=>{resume=callback;return {remove:async()=>{}}}}
      return {systemNotificationStatus:async()=>{checks++;return request?await request:status},autoStartManuallyConfirmed:()=>confirmed,openBackgroundSettings:async kind=>opened.push(kind)}
    },
  })
  const scope=vue.effectScope();scope.run(()=>exports.useBackgroundAccessGuard({isReady:async()=>{},push:async route=>routes.push(route.path)},()=>!busy))
  return {user,opened,routes,scope,resume:()=>resume?.({isActive:true}),status:value=>status=value,confirm:()=>confirmed=true,busy:value=>busy=value,switch:()=>generation++,request:value=>request=value,checks:()=>checks}
}
const flush=async()=>{await vue.nextTick();await new Promise(resolve=>setImmediate(resolve))}
test('login opens missing battery settings, return opens auto-start once, and cancellation does not loop',async()=>{
 const s=setup();s.user.userId='qa';s.user.isLoggedIn=true;await flush();assert.deepEqual(s.opened,['battery'])
 s.resume();await flush();assert.deepEqual(s.opened,['battery','autostart'])
 for(let i=0;i<4;i++){s.resume();await flush()}assert.equal(s.opened.length,2);assert.ok(s.routes.every(r=>r==='/settings/notifications'));s.scope.stop()
})
test('confirmed auto-start plus unrestricted battery does not interrupt normal navigation',async()=>{
 const s=setup();s.confirm();s.status({enabled:true,batteryExempt:true,backgroundRestricted:false,autoStartState:'unknown'});s.user.userId='qa';s.user.isLoggedIn=true;await flush();assert.equal(s.opened.length,0);s.scope.stop()
})
test('a call in progress suppresses redirects until a later resume',async()=>{
 const s=setup();s.busy(true);s.user.userId='qa';s.user.isLoggedIn=true;await flush();assert.equal(s.checks(),0)
 s.busy(false);s.resume();await flush();assert.deepEqual(s.opened,['battery']);s.scope.stop()
})
test('an old account permission response cannot navigate after logout or account switch',async()=>{
 const s=setup();let release;s.request(new Promise(resolve=>release=resolve));s.user.userId='qa';s.user.isLoggedIn=true;await flush()
 s.switch();s.user.isLoggedIn=false;release({batteryExempt:false});await flush();assert.equal(s.opened.length,0);s.scope.stop()
})
test('H5 and iOS do not open Android settings',async()=>{
 const s=setup(false);s.user.userId='qa';s.user.isLoggedIn=true;await flush();assert.equal(s.checks(),0);assert.equal(s.opened.length,0);s.scope.stop()
})

test('opening an incoming-call notification never redirects to permission settings',async()=>{
 for(const flag of ['hasIncomingCall','callLaunch']) {
  const s=setup();s.status({enabled:true,batteryExempt:false,autoStartState:'unknown',[flag]:true});s.user.userId='qa';s.user.isLoggedIn=true;await flush();assert.equal(s.opened.length,0);s.scope.stop()
 }
})
