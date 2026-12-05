import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import {createPinia,setActivePinia,defineStore} from 'pinia'
import * as vue from 'vue'
const source=fs.readFileSync(new URL('../src/stores/presence.ts',import.meta.url),'utf8')
const settle=async()=>{for(let i=0;i<15;i++)await Promise.resolve();await vue.nextTick()}
function environment(){
 setActivePinia(createPinia());const user=vue.reactive({userId:'one'}),window=new EventTarget(),calls=[],timers=new Map();let fn=async ids=>Object.fromEntries(ids.map(id=>[id,{online:true,onlineHidden:false}])),timer=0
 const exports={};vm.runInNewContext(ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{exports,window,Date,setTimeout:f=>{timers.set(++timer,f);return timer},clearTimeout:id=>timers.delete(id),require:name=>name==='vue'?vue:name==='pinia'?{defineStore}:name==='@/stores/user'?{useUserStore:()=>user}:{fetchUsersOnline:ids=>{calls.push(Array.from(ids));return fn(ids)}}})
 const store=exports.usePresenceStore();return{store,user,calls,fetch:f=>fn=f,async flush(){for(const job of timers.values())job();timers.clear();await settle()},event(value){window.dispatchEvent(new CustomEvent('pulse:presence',{detail:value}))}}
}
test('list and chat share live values and cached rows cannot overwrite them',async()=>{
 const e=environment();e.store.seed('peer',{online:false,onlineHidden:false});await e.store.refresh(['peer'])
 const list=vue.computed(()=>e.store.states.peer.online),chat=vue.computed(()=>e.store.states.peer.online)
 assert.equal(list.value,true);assert.equal(chat.value,true);e.store.seed('peer',{online:false,onlineHidden:false});assert.equal(chat.value,true)
 e.store.update('peer',{online:false,onlineHidden:true});assert.equal(list.value,false);assert.equal(chat.value,false)
})
test('duplicate callers share one batch and fresh snapshots need no extra requests',async()=>{
 const e=environment();let finish;e.fetch(()=>new Promise(r=>finish=r));const a=e.store.refresh(['a','a','b']);const b=e.store.refresh(['a'])
 assert.equal(e.calls.length,1);finish({a:{online:true,onlineHidden:false},b:{online:false,onlineHidden:false}});await Promise.all([a,b]);await e.store.refresh(['a','b']);assert.equal(e.calls.length,1)
})
test('account switch discards a pending snapshot',async()=>{
 const e=environment();let finish;e.fetch(()=>new Promise(r=>finish=r));const task=e.store.refresh(['peer']);e.user.userId='two'
 finish({peer:{online:true,onlineHidden:false}});await task;assert.equal(e.store.states.peer,undefined)
})
test('presence pushes supersede stale HTTP and confirm the viewer privacy policy',async()=>{
 const e=environment();let finish;e.fetch(()=>new Promise(r=>finish=r));const task=e.store.refresh(['peer']);e.event({userId:'peer',online:false,onlineHidden:true})
 finish({peer:{online:true,onlineHidden:false}});await task;assert.equal(e.store.states.peer.onlineHidden,true)
 e.fetch(async()=>({peer:{online:false,onlineHidden:true}}));await e.flush();e.event({userId:'peer',online:true,onlineHidden:false});assert.equal(e.store.states.peer.online,false)
 await e.flush();assert.equal(e.store.states.peer.online,false);assert.equal(e.store.states.peer.onlineHidden,true)
})
test('request failure retains the last state and batches are bounded at 100',async()=>{
 const e=environment();e.store.update('peer',{online:true,onlineHidden:false});e.fetch(async()=>{throw Error('offline')});await e.store.refresh(['peer'],true);assert.equal(e.store.states.peer.online,true)
 e.fetch(async()=>({}));await e.store.refresh(Array.from({length:215},(_,i)=>String(i)));assert.deepEqual(e.calls.slice(1).map(a=>a.length),[100,100,15])
})
