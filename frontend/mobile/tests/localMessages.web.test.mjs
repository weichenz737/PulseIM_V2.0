import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { webcrypto } from 'node:crypto'
import { indexedDB, IDBKeyRange, IDBObjectStore } from 'fake-indexeddb'
let now=Date.now()
class Clock extends Date { static now(){return now} }
const exports={}
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/localMessages/database.ts',import.meta.url),'utf8'),{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}),{
  exports,indexedDB,IDBKeyRange,crypto:webcrypto,TextEncoder,Date:Clock,require:name=>name==='@/native/platform'?{isNativeApp:false}:{nativeSQLite:{}},
})
const row=(key,unread=1,expires=0)=>({key,cid:'c',at:Number(key.replace(/\D/g,''))||1,body:JSON.stringify({id:key,content:key}),unread,expires,client:key,sender:'other'})
const put=value=>({table:'message',put:value})
const scope=()=>`test-${crypto.randomUUID()}`
test('H5 summaries count without loading all message bodies and update transactionally',async()=>{
  const db=await exports.MessageDatabase.open(scope())
  await db.write([{table:'conversation',put:{...row('c',0),body:'{"id":"c"}'}},...Array.from({length:100},(_,i)=>put(row(`m${i}`)))])
  const original=IDBObjectStore.prototype.getAll
  IDBObjectStore.prototype.getAll=function(...args){if(this.name==='message')throw Error('badge loaded all bodies');return original.apply(this,args)}
  try {
    let summary=(await db.summaries(['c']))[0];assert.equal(summary.unread_count,100);assert.equal(JSON.parse(summary.latest_body).id,'m99')
    await db.markRead('c',50);summary=(await db.summaries(['c']))[0];assert.equal(summary.unread_count,49)
    await db.write([{table:'message',remove:'m99'}]);summary=(await db.summaries(['c']))[0]
    assert.equal(summary.unread_count,48);assert.equal(JSON.parse(summary.latest_body).id,'m98')
  } finally {IDBObjectStore.prototype.getAll=original}
})
test('expiration and writes in another tab refresh the same persistent summary',async()=>{
  const name=scope(),first=await exports.MessageDatabase.open(name),second=await exports.MessageDatabase.open(name)
  await first.write([{table:'conversation',put:{...row('c',0),body:'{}'}},put(row('m1')),put(row('m2',1,now+100))])
  assert.equal((await first.summaries(['c']))[0].unread_count,2)
  now+=101
  assert.equal((await second.summaries(['c']))[0].unread_count,1)
  assert.equal(JSON.parse((await second.summaries(['c']))[0].latest_body).id,'m1')
  await second.write([put(row('m3'))]);assert.equal((await first.summaries(['c']))[0].unread_count,2)
  await first.write([{table:'message',removeConversation:'c'}]);assert.equal((await second.summaries(['c']))[0].unread_count,0)
})
test('acknowledging a queued message replaces its client identity without double counting',async()=>{
  const db=await exports.MessageDatabase.open(scope())
  const pending={...row('pending'),client:'stable'},saved={...row('server'),client:'stable'}
  await db.write([{table:'conversation',put:{...row('c',0),body:'{}'}},put(pending)])
  await db.write([put(saved),put(saved)])
  assert.equal((await db.summaries(['c']))[0].unread_count,1)
  assert.equal((await db.messages('c')).length,1)
})

test('captured IndexedDB handles isolate a late clear from another account and server',async()=>{
  const owner=await exports.MessageDatabase.open('server-one:owner-'+scope()),other=await exports.MessageDatabase.open('server-two:owner-'+scope())
  await owner.write([put(row('a-history'))]);await other.write([put(row('b-history'))])
  await owner.write([{table:'message',removeConversation:'c'}])
  assert.equal((await owner.messages('c')).length,0)
  assert.equal((await other.messages('c'))[0].key,'b-history')
})
