import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const source=fs.readFileSync(new URL('../src/utils/voiceCache.ts',import.meta.url),'utf8')
function environment(){
 const elements=[],contexts=[],bound=new WeakMap();let failGain=false,pendingClose=false,finishClose
 class Audio{
  constructor(){this.src='';this.muted=false;elements.push(this)}
  setAttribute(){}removeAttribute(){this.src=''}load(){}pause(){}
  async play(){const graph=bound.get(this);this.audible=!graph||(graph.state==='running'&&graph.connected);return undefined}
 }
 class Context{
  constructor(){this.state='running';this.connected=false;this.destination={};contexts.push(this)}
  async resume(){this.state='running'}
  close(){this.state='closed';return pendingClose?new Promise(r=>finishClose=r):Promise.resolve()}
  createMediaElementSource(element){if(bound.has(element))throw Error('already bound');bound.set(element,this);return{connect(){},disconnect(){}}}
  createGain(){if(failGain)throw Error('gain unavailable');return{gain:{value:0},connect:()=>this.connected=true,disconnect:()=>this.connected=false}}
 }
 const exports={};vm.runInNewContext(ts.transpile(source,{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{exports,Audio,Blob,URL,window:{AudioContext:Context,setTimeout,dispatchEvent(){}},CustomEvent:class{},require:name=>name==='@/api/file'?{resolveFileUrl:x=>x}:{refreshTokenIfNeeded:async()=>''}})
 return{api:exports,elements,contexts,failGain(){failGain=true},deferClose(){pendingClose=true},finishClose(){finishClose()}}
}
test('recording reset replaces the element bound to the closed audio context',async()=>{
 const e=environment();assert.equal(await e.api.playCachedVoice('blob:first'),true);assert.equal(e.elements.at(-1).audible,true)
 const old=e.elements.at(-1);await e.api.resetVoiceAudioSession();await e.api.playCachedVoice('blob:second')
 assert.notEqual(e.elements.at(-1),old);assert.equal(e.elements.at(-1).audible,true);assert.equal(e.contexts[0].state,'closed')
})
test('a late close completion cannot discard the new playback context',async()=>{
 const e=environment();await e.api.playCachedVoice('blob:first');e.deferClose();const reset=e.api.resetVoiceAudioSession()
 await e.api.playCachedVoice('blob:second');const next=e.contexts.at(-1);e.finishClose();await reset
 await e.api.warmVoiceAudio();assert.equal(e.contexts.at(-1),next);assert.equal(e.contexts.length,2);assert.equal(e.elements.at(-1).audible,true)
})
test('partial boost attachment failure uses a fresh element with native audio output',async()=>{
 const e=environment();e.failGain();await e.api.playCachedVoice('blob:first')
 assert.equal(e.elements.at(-1).audible,true);assert.equal(e.elements.at(-1).muted,false)
})
