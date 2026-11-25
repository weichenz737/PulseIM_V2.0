import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function setup(){
  let current={server:'s1',userId:'a',generation:0},timer=0
  const disk=new Map(),window=new EventTarget(),exports={}
  window.setTimeout=()=>++timer;window.clearTimeout=()=>{}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/im/messageOutbox.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{
    exports,window,CustomEvent,navigator:{onLine:true},localStorage:{getItem:k=>disk.get(k),setItem:(k,v)=>disk.set(k,v)},require:()=>({accountIdentity:()=>({...current}),accountKey:a=>`${a.server}:${a.userId}`,sameAccount:a=>JSON.stringify(a)===JSON.stringify(current)}),
  })
  return {api:exports,disk,switch:(user,server='s1')=>{current={server,userId:user,generation:current.generation+1};window.dispatchEvent(new Event('pulse:account-switched'))}}
}
const message=id=>({conversationId:'shared-group',content:id,clientMsgId:id})
test('an offline message is sent once by its original account and server only',async()=>{
  const s=setup(),sent=[];s.api.registerOutboxSender(async payload=>{sent.push({...payload});return {id:'sent'}})
  s.api.queueFailedMessage(message('one'));s.switch('b');await s.api.flushMessageOutbox();assert.equal(sent.length,0)
  s.switch('a','s2');await s.api.flushMessageOutbox();assert.equal(sent.length,0)
  s.switch('a');await s.api.flushMessageOutbox();await s.api.flushMessageOutbox()
  assert.equal(sent.length,1);assert.equal(sent[0].fromUserId,'a');assert.equal(sent[0].identity.server,'s1')
})
test('switch during delivery cannot erase or emit events into the new account',async()=>{
  const s=setup();let finish
  s.api.registerOutboxSender(()=>new Promise(resolve=>{finish=resolve}));s.api.queueFailedMessage(message('a-msg'))
  const flush=s.api.flushMessageOutbox();s.switch('b');s.api.queueFailedMessage(message('b-msg'));finish({id:'a-sent'});await flush
  assert.deepEqual(Array.from(s.api.queuedMessageIds()),['b-msg'])
  s.switch('a');assert.equal(s.api.queuedMessageIds().length,0)
})
test('legacy unscoped entries remain quarantined and are never attributed to the current account',async()=>{
  const s=setup(),sent=[];s.disk.set('pulse_message_outbox_v1',JSON.stringify([{payload:message('unknown')}]))
  s.api.registerOutboxSender(async p=>sent.push(p));await s.api.flushMessageOutbox();assert.equal(sent.length,0)
  assert.ok(s.disk.has('pulse_message_outbox_v1'))
})
