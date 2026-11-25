import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function setup(refresh) {
  const api = {}, timers = new Map(); let id = 0
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/pageRefresh.ts', import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports: api,
    setTimeout(fn, delay) { timers.set(++id, { fn, delay }); return id },
    clearTimeout(key) { timers.delete(key) },
  })
  return { page: api.createPageRefresh(refresh), timers, async flush() {
    const entries = [...timers.values()]; timers.clear()
    for (const entry of entries) await entry.fn()
  } }
}
test('returning to an unchanged cached list performs no reload', async () => {
  let reads = 0; const s = setup(async () => reads++)
  s.page.deactivate(); s.page.activate(); await s.flush()
  assert.equal(reads, 0)
})
test('100 changes while in chat produce one deferred refresh after returning', async () => {
  let reads = 0; const s = setup(async () => reads++)
  s.page.deactivate()
  for (let i = 0; i < 100; i++) s.page.request()
  assert.equal(s.timers.size, 0)
  s.page.activate()
  assert.equal(reads, 0)
  assert.equal([...s.timers.values()][0].delay, 180)
  await s.flush(); assert.equal(reads, 1)
  s.page.deactivate(); s.page.activate(); await s.flush()
  assert.equal(reads, 1)
})
test('leaving cancels a queued read and changes during a read trigger one follow-up', async () => {
  let reads = 0; let finish
  const s = setup(() => { reads++; return new Promise(resolve => { finish = resolve }) })
  s.page.request(); s.page.deactivate(); await s.flush()
  assert.equal(reads, 0)
  s.page.activate(); const pending = s.flush()
  for (let i = 0; i < 10; i++) s.page.request()
  assert.equal(reads, 1); assert.equal(s.timers.size, 0)
  finish(); await pending
  assert.equal(s.timers.size, 1)
  const next = s.flush(); assert.equal(reads, 2)
  finish(); await next
  assert.equal(s.timers.size, 0)
})
