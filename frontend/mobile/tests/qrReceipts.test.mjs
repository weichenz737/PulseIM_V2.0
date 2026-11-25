import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const code=ts.transpile(fs.readFileSync(new URL('../src/composables/useQrReceipts.ts',import.meta.url),'utf8'),{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS})
function setup(api){const exports={};vm.runInNewContext(code,{exports,Error,require:n=>n==='vue'?{ref:v=>({value:v})}:api});return exports.useQrReceipts()}
test('session cursor persists over reconnect; pages deduplicate and keep newest payments first',async()=>{
  let begins=0;const cursors=[]
  const s=setup({beginQrReceiveSession:async()=>{begins++;return{cursor:'40'}},fetchQrReceipts:async cursor=>{cursors.push(cursor);return cursor==='40'?{items:[{id:'41'},{id:'42'}],cursor:'42',hasMore:true}:cursor==='42'?{items:[{id:'42'},{id:'43'}],cursor:'43',hasMore:false}:{items:[],cursor,hasMore:false}}})
  await s.refresh();await s.refresh()
  assert.equal(begins,1);assert.deepEqual(cursors,['40','42','43']);assert.deepEqual(Array.from(s.receipts.value,r=>r.id),['43','42','41'])
})
test('a failed refresh retains payments and retries from the last successful cursor',async()=>{
  let fail=false;const cursors=[]
  const s=setup({beginQrReceiveSession:async()=>({cursor:'0'}),fetchQrReceipts:async cursor=>{cursors.push(cursor);if(fail)throw Error('offline');return{items:[{id:'1'}],cursor:'1',hasMore:false}}})
  await s.refresh();fail=true;await s.refresh();assert.equal(s.receipts.value.length,1);assert.equal(s.error.value,'offline')
  fail=false;await s.refresh();assert.deepEqual(cursors,['0','1','1']);assert.equal(s.error.value,'')
})
test('leaving or changing accounts invalidates late responses from the previous visit',async()=>{
  let finish,first=true
  const s=setup({beginQrReceiveSession:async()=>({cursor:'0'}),fetchQrReceipts:async()=>{if(first){first=false;return new Promise(r=>finish=r)}return{items:[{id:'5'}],cursor:'5',hasMore:false}}})
  const previous=s.refresh();for(let i=0;i<5&&!finish;i++)await Promise.resolve();assert.equal(typeof finish,'function');s.reset();await s.refresh();finish({items:[{id:'99'}],cursor:'99',hasMore:false});await previous
  assert.deepEqual(Array.from(s.receipts.value,r=>r.id),['5']);assert.equal(s.loading.value,false)
})
test('push and polling share a request and malformed pagination cannot loop forever',async()=>{
  let release
  const s=setup({beginQrReceiveSession:()=>new Promise(r=>release=r),fetchQrReceipts:async()=>({items:[],cursor:'0',hasMore:true})})
  const one=s.refresh();assert.equal(s.refresh(),one);release({cursor:'0'});await one
  assert.match(s.error.value,/异常/);assert.equal(s.loading.value,false)
})
