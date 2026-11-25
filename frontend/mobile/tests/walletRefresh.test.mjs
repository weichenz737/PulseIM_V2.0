import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const code=ts.transpile(fs.readFileSync(new URL('../src/composables/useWalletRefresh.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
const settle=async()=>{for(let i=0;i<8;i++)await Promise.resolve()}
function setup(refresh){
  const lifecycle={};const messages=new Set(),connections=new Set();const window=new EventTarget(),document=new EventTarget();document.visibilityState='visible'
  const vue=Object.fromEntries(['onMounted','onActivated','onDeactivated','onUnmounted'].map(name=>[name,fn=>{lifecycle[name]=fn}]))
  const exports={};vm.runInNewContext(code,{exports,window,document,console,require(name){
    if(name==='vue')return vue
    if(name==='@/utils/walletUpdates')return {WALLET_CHANGED_EVENT:'pulse:wallet-changed'}
    if(name==='@/im/ws')return {onWsMessage(fn){messages.add(fn);return()=>messages.delete(fn)},onWsConnectionChange(fn){connections.add(fn);fn('connected');return()=>connections.delete(fn)}}
    throw Error(name)
  }});exports.useWalletRefresh(refresh);return {lifecycle,messages,connections,window,document}
}

test('kept-alive wallet reloads on return without duplicate first-mount requests',async()=>{
  let loads=0;const s=setup(async()=>{loads++})
  s.lifecycle.onMounted();s.lifecycle.onActivated();await settle();assert.equal(loads,1)
  s.lifecycle.onDeactivated();assert.equal(s.messages.size,0)
  s.lifecycle.onActivated();await settle();assert.equal(loads,2)
  s.lifecycle.onUnmounted();assert.equal(s.connections.size,0)
})

test('committed wallet push, local payment and reconnect all revalidate the active page',async()=>{
  let loads=0;const s=setup(async()=>{loads++});s.lifecycle.onMounted();await settle()
  s.messages.forEach(fn=>fn({cmd:'WALLET_CHANGED',event:'wallet_changed'}));await settle();assert.equal(loads,2)
  s.window.dispatchEvent(new Event('pulse:wallet-changed'));await settle();assert.equal(loads,3)
  s.connections.forEach(fn=>fn('connected'));await settle();assert.equal(loads,4)
  s.document.dispatchEvent(new Event('visibilitychange'));await settle();assert.equal(loads,5)
})

test('change during an in-flight request is reloaded after it finishes',async()=>{
  let loads=0,finish;const s=setup(async()=>{if(++loads===1)await new Promise(resolve=>{finish=resolve})})
  s.lifecycle.onMounted();s.window.dispatchEvent(new Event('pulse:wallet-changed'));finish();await settle();assert.equal(loads,2)
  s.lifecycle.onDeactivated();s.window.dispatchEvent(new Event('pulse:wallet-changed'));await settle();assert.equal(loads,2)
})
