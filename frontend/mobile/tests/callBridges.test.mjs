import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
function setup() {
  const user=vue.reactive({isLoggedIn:false,userId:'',token:''}),events=[]
  const bridge=name=>({active:false,startBridge(){this.active=true;events.push(name+':start')},stopBridge(){this.active=false;events.push(name+':stop')}})
  const voice=bridge('voice'),group=bridge('group'),exports={}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/composables/useCallBridges.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{
    exports,require(name){if(name==='vue')return vue;if(name.endsWith('/user'))return {useUserStore:()=>user};if(name.endsWith('/voiceCall'))return {useVoiceCallStore:()=>voice};return {useGroupCallStore:()=>group}},
  })
  const scope=vue.effectScope();scope.run(()=>exports.useCallBridges())
  return {user,voice,group,events,scope}
}
test('first login restores voice and group signals after an anonymous page without reloading',async()=>{
  const s=setup();assert.equal(s.voice.active,false);assert.equal(s.group.active,false)
  s.user.userId='259522779613';s.user.isLoggedIn=true;await vue.nextTick()
  assert.equal(s.voice.active,true);assert.equal(s.group.active,true)
  const n=s.events.length;s.user.token='refreshed';await vue.nextTick();assert.equal(s.events.length,n)
  s.user.isLoggedIn=false;s.user.userId='';await vue.nextTick();assert.equal(s.voice.active,false)
  s.user.userId='176770193693';s.user.isLoggedIn=true;await vue.nextTick();assert.equal(s.voice.active,true);assert.equal(s.group.active,true)
  s.scope.stop();assert.equal(s.voice.active,false);assert.equal(s.group.active,false)
})
test('switching authenticated accounts resets both listeners exactly once',async()=>{
  const s=setup();s.user.userId='a';s.user.isLoggedIn=true;await vue.nextTick()
  s.events.length=0;s.user.userId='b';await vue.nextTick()
  assert.deepEqual(s.events,['voice:stop','group:stop','voice:start','group:start']);s.scope.stop()
})
