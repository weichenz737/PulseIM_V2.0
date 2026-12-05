import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const exports = {}
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/pullRefreshGuard.ts', import.meta.url), 'utf8'), { module: ts.ModuleKind.CommonJS }), { exports })
const { isPullRefreshAtTop: atTop, createPullRefreshGuard } = exports
const element = (top = 0, parentElement = null) => ({ scrollTop: top, parentElement, ownerDocument: { defaultView: { scrollY: 0 } } })

test('a scrolled route frame blocks refresh even when the window and refresh root are at zero', () => {
  const frame = element(1800), page = element(0, frame), pull = element(0, page)
  assert.equal(atTop(pull), false)
  frame.scrollTop = 0; assert.equal(atTop(pull), true)
})
test('the actual nested scroll body and the document viewport both participate', () => {
  const outer = element(), body = element(600, outer), pull = element(0, body)
  assert.equal(atTop(pull), false)
  body.scrollTop = 0; pull.ownerDocument.defaultView.scrollY = 120; assert.equal(atTop(pull), false)
})
test('arriving at the top during backscroll cannot start refresh until the next gesture', () => {
  const owner = element(200), pull = element(0, owner), guard = createPullRefreshGuard()
  assert.equal(guard.begin(pull), false)
  owner.scrollTop = 0; assert.equal(guard.move(pull), false)
  assert.equal(guard.end(pull), true); assert.equal(guard.begin(pull), true)
})
test('a gesture that leaves the top cannot become a pull refresh when the finger reverses', () => {
  const owner = element(), pull = element(0, owner), guard = createPullRefreshGuard()
  assert.equal(guard.begin(pull), true)
  owner.scrollTop = 100; assert.equal(guard.move(pull), false)
  owner.scrollTop = 0; assert.equal(guard.move(pull), false)
  guard.end(pull); assert.equal(guard.begin(pull), true)
})
test('route reparenting reads the new scroll owner instead of reusing the transition-time parent', () => {
  const pull = element(0, element()), guard = createPullRefreshGuard()
  assert.equal(guard.begin(pull), true); guard.end(pull)
  pull.parentElement = element(900); assert.equal(guard.begin(pull), false)
})
test('horizontal scrolling and fractional or negative top offsets do not disable a real top pull', () => {
  const owner = element(0.8), pull = element(0, owner)
  owner.scrollLeft = 500; assert.equal(atTop(pull), true)
  owner.scrollTop = -20; assert.equal(atTop(pull), true)
  owner.scrollTop = 1.5; assert.equal(atTop(pull), false)
})
