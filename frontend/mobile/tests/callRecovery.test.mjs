import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function setup() {
  let identity={server:'one',userId:'b',generation:0}, leader=true, authed=true
  const window=new EventTarget(),document=new EventTarget(),exports={},requests=[], delivered=[]
  document.visibilityState='visible';window.setTimeout=()=>1;window.clearTimeout=()=>{}
  const source=fs.readFileSync(new URL('../src/im/callRecovery.ts',import.meta.url),'utf8').replaceAll('import.meta.env.VITE_CALL_RECOVERY_ENABLED',"'true'")
  vm.runInNewContext(ts.transpile(source,{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{
    exports,window,document,Event,Date,require(name){
      if(name==='./accountIdentity')return {accountIdentity:()=>({...identity}),sameAccount:a=>JSON.stringify(a)===JSON.stringify(identity)}
      if(name==='./ws')return {isWsAuthed:()=>authed,isWsLeaderTab:()=>leader}
      if(name==='@/api/http')return {default:{get:()=>new Promise(resolve=>requests.push(resolve))}}
      throw Error(name)
    },
  })
  return {api:exports,window,requests,delivered,deliver:raw=>delivered.push(raw),switch:()=>{identity={...identity,userId:'c',generation:1}},follower:()=>{leader=false},offline:()=>{authed=false}}
}
test('remaining ring time uses server clock and never extends a restored invitation',()=>{
  const s=setup(),raw={serverNow:'2026-11-25T00:00:40Z',expiresAt:'2026-11-25T00:00:45Z',recoveryElapsed:1000}
  assert.equal(s.api.invitationRemaining(raw),4000)
  assert.equal(s.api.invitationRemaining({...raw,serverNow:'2026-11-25T00:00:46Z'}),0)
})
test('late snapshot and late invite cannot reopen a cancelled or accepted call',()=>{
  const filter=setup().api.createCallSignalFilter()
  assert.equal(filter({cmd:'CALL_STATE',callId:'x',version:3,state:'ended'}),true)
  assert.equal(filter({cmd:'CALL_INVITE',callId:'x',version:1}),false)
  assert.equal(filter({cmd:'CALL_INVITE',callId:'x',version:3}),false)
  assert.equal(filter({cmd:'CALL_STATE',callId:'y',version:2,state:'accepted'}),true)
  assert.equal(filter({cmd:'CALL_INVITE',callId:'y',version:1}),false)
  assert.equal(filter({cmd:'CALL_OFFER',callId:'y',version:2}),true)
})
test('auth, resume and visibility requests coalesce and discard results after account switch',async()=>{
  const s=setup(),stop=s.api.startCallRecovery(s.deliver)
  s.window.dispatchEvent(new Event('pulse:ws-authenticated'));s.window.dispatchEvent(new Event('pulse:call-recover'))
  assert.equal(s.requests.length,1)
  s.switch();s.requests[0]({data:{data:{invitations:[{cmd:'CALL_INVITE',callId:'old'}]}}})
  await new Promise(resolve=>setImmediate(resolve));assert.equal(s.delivered.length,0);stop()
})
test('only an authenticated leader tab queries or displays recovered calls',async()=>{
  const s=setup();s.follower();s.api.startCallRecovery(s.deliver);assert.equal(s.requests.length,0)
  const t=setup();t.api.startCallRecovery(t.deliver);t.follower();t.requests[0]({data:{data:{invitations:[{callId:'x'}]}}})
  await new Promise(resolve=>setImmediate(resolve));assert.equal(t.delivered.length,0)
})

test('a cancelled call missed while offline is reconciled before pending invitations',async()=>{
  const s=setup(),stop=s.api.startCallRecovery(s.deliver)
  s.requests[0]({data:{data:{states:[{cmd:'CALL_STATE',callId:'x',state:'ended',version:3}],invitations:[]}}})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(s.delivered[0].state,'ended');assert.equal(s.delivered[0].callId,'x');stop()
})
test('a new account gets its own recovery after the previous account request finishes',async()=>{
  const s=setup(),stop=s.api.startCallRecovery(s.deliver)
  s.switch();s.window.dispatchEvent(new Event('pulse:call-recover'))
  s.requests[0]({data:{data:{invitations:[]}}});await new Promise(resolve=>setImmediate(resolve))
  assert.equal(s.requests.length,2);s.requests[1]({data:{data:{invitations:[{callId:'current'}]}}})
  await new Promise(resolve=>setImmediate(resolve));assert.equal(s.delivered[0].callId,'current');stop()
})

test('the same device keeps accepted media signaling while losing devices are marked handled',()=>{
  const filter=setup().api.createCallSignalFilter()
  assert.equal(filter({cmd:'CALL_INVITE',callId:'device',version:1}),true)
  assert.equal(filter({cmd:'CALL_STATE',callId:'device',version:2,state:'accepted',deviceId:'winner'}),true)
  assert.equal(filter({cmd:'CALL_INVITE',callId:'device',version:1}),false)
  assert.equal(filter({cmd:'CALL_OFFER',callId:'device',version:2}),true)
})
