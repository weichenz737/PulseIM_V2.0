import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function setup(){
  const calls=[],listeners=new Map(),exports={}
  class Element{constructor(tagName,attrs={}){this.tagName=tagName;this.attrs=attrs}getAttribute(name){return this.attrs[name]||null}}
  const document={activeElement:null,addEventListener:(name,fn)=>listeners.set(name,fn),removeEventListener:name=>listeners.delete(name)}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/native/formInput.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}),{
    exports,HTMLElement:Element,document,queueMicrotask,require:name=>name==='@capacitor/core'?{registerPlugin:()=>({setCredentialAutofill:async options=>calls.push(options.enabled)})}:{isAndroid:true},
  });return {...exports,calls,listeners,Element,document}
}
test('chat, search, nickname, amounts and telephone editors do not acquire a password context',()=>{
 const s=setup()
 for(const type of ['text','search','number','tel','email','url'])assert.equal(s.allowsCredentialAutofill(new s.Element('INPUT',{type})),false)
 assert.equal(s.allowsCredentialAutofill(new s.Element('TEXTAREA')),false)
 assert.equal(s.allowsCredentialAutofill(new s.Element('INPUT',{autocomplete:'nickname'})),false)
})
test('credentials and verification codes retain their explicit autofill semantics',()=>{
 const s=setup()
 assert.equal(s.allowsCredentialAutofill(new s.Element('INPUT',{type:'password'})),true)
 for(const value of ['username','current-password','new-password','one-time-code','section-login current-password'])assert.equal(s.allowsCredentialAutofill(new s.Element('INPUT',{type:'text',autocomplete:value})),true)
 assert.equal(s.allowsCredentialAutofill(new s.Element('INPUT',{type:'password',autocomplete:'off'})),false)
})
test('leaving a password field clears its native autofill context before ordinary editing',()=>{
 const s=setup(),stop=s.installCredentialAutofillPolicy()
 s.listeners.get('focusin')({target:new s.Element('INPUT',{type:'password'})})
 s.listeners.get('focusin')({target:new s.Element('TEXTAREA')})
 assert.deepEqual(s.calls,[false,true,false]);stop();assert.equal(s.listeners.size,0)
})
