import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
const code = ts.transpile(fs.readFileSync(new URL('../src/utils/mediaLoadQueue.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
})
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }
test('at most two media jobs run together and failures release the queue', async () => {
  const exports = {}; vm.runInNewContext(code, { exports, Promise })
  let active = 0, peak = 0
  const complete = []
  const tasks = Array.from({ length: 5 }, (_, i) => exports.queueMediaLoad(async () => {
    active++; peak = Math.max(peak, active)
    await new Promise(resolve => { complete[i] = resolve })
    active--
    if (i === 1) throw Error('unavailable')
    return i
  }))
  const all = Promise.allSettled(tasks)
  await settle(); assert.equal(active, 2); assert.equal(complete[2], undefined)
  complete[0](); complete[1](); await settle()
  assert.equal(active, 2)
  complete[2](); complete[3](); await settle()
  complete[4](); const result = await all
  assert.equal(peak, 2)
  assert.equal(result[1].status, 'rejected')
  assert.equal(result[4].status, 'fulfilled')
})
