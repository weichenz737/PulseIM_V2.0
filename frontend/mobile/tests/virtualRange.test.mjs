import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const api = {}
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/virtualRange.ts', import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), { exports: api })
test('515 conversations render a bounded window and retain the complete scroll height', () => {
  const offsets = Array.from({ length: 516 }, (_, i) => i * 80)
  for (const top of [0, 400, 18000, 40500]) {
    const r = api.virtualRowRange(offsets, top, 720)
    assert.ok(r.end - r.start <= 21)
    assert.equal(r.before + (r.end - r.start) * 80 + r.after, 515 * 80)
    assert.ok(offsets[r.start] <= top)
    assert.ok(offsets[r.end] >= Math.min(top + 720, 515 * 80))
  }
})
test('variable row heights, negative offsets and the last row remain reachable', () => {
  const offsets = [0, 32, 96, 168, 256]
  const end = api.virtualRowRange(offsets, 230, 30, 0)
  assert.equal(end.start, 3)
  assert.equal(end.end, 4)
  assert.equal(api.virtualRowRange(offsets, -500, 100).end, 0)
  assert.equal(api.virtualRowRange(offsets, 500, 100).start, 4)
  assert.equal(api.virtualRowRange([0], 10, 100).end, 0)
})
test('unchanged polling retains array and row identities; edits and reorders still apply', () => {
  const old = [{ id: 'a', unread: 0 }, { id: 'b', unread: 1 }]
  assert.equal(api.reconcileRows(old, old.map(x => ({ ...x }))), old)
  const edited = api.reconcileRows(old, [{ id: 'a', unread: 2 }, { id: 'b', unread: 1 }])
  assert.equal(edited[0].unread, 2)
  assert.equal(edited[1], old[1])
  const reordered = api.reconcileRows(old, [{ ...old[1] }, { ...old[0] }])
  assert.equal(reordered[0], old[1])
  assert.equal(reordered[1], old[0])
})

test('offscreen contact groups retain space without mounting their avatars', () => {
  const offsets = [0, 64, 128, 192]
  assert.equal(api.virtualRowRange(offsets, -900, 600).end, 0)
  const after = api.virtualRowRange(offsets, 900, 600)
  assert.equal(after.start, 3)
  assert.equal(after.end, 3)
  assert.equal(after.before, 192)
})
test('variable row heights and large font changes cover every visible row', () => {
  const offsets = [0, 32, 102, 202, 234, 314]
  const range = api.virtualRowRange(offsets, 100, 110, 0)
  assert.equal(range.start, 1)
  assert.equal(range.end, 4)
  assert.equal(range.before, 32)
  assert.equal(range.after, 80)
  assert.equal(api.virtualRowRange([0], 0, 600).end, 0)
})
test('polling reuses unchanged rows and arrays while updating changes and reorder', () => {
  const before = [{ id: '1', unread: 0 }, { id: '2', unread: 2 }]
  assert.equal(api.reconcileRows(before, before.map(x => ({ ...x }))), before)
  const changed = api.reconcileRows(before, [{ id: '2', unread: 3 }, { id: '1', unread: 0 }])
  assert.equal(changed[1], before[0])
  assert.notEqual(changed[0], before[1])
  assert.equal(changed[0].unread, 3)
})
