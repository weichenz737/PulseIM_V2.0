import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { computed, mergeProps } from 'vue'

function overlay(isIOS = true, extra = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/composables/useOverlayTap.ts', import.meta.url), 'utf8'), {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), { exports, require: name => name === 'vue' ? { computed, mergeProps } : { isIOS } })
  const attrs = { overlayProps: extra }
  const handlers = exports.useOverlayTap(attrs).value
  let clicks = 0, prevented = 0
  const point = (x, y) => ({ identifier: 1, clientX: x, clientY: y })
  const start = (x = 30, y = 60) => handlers.onTouchstart({ touches: [point(x, y)] })
  const end = (x = 30, y = 60) => handlers.onTouchend({
    changedTouches: [point(x, y)], cancelable: true,
    currentTarget: { click() { clicks++ } }, preventDefault() { prevented++ },
  })
  return { handlers, start, end, clicks: () => clicks, prevented: () => prevented }
}
test('iOS backdrop tap creates one cancellable click and cannot fire twice', () => {
  const view = overlay()
  view.start()
  view.end()
  view.end()
  assert.equal(view.clicks(), 1)
  assert.equal(view.prevented(), 1)
})
test('a backdrop swipe and a cancelled touch leave the sheet open', () => {
  const view = overlay()
  view.start()
  view.end(70, 100)
  view.start()
  view.handlers.onTouchcancel()
  view.end()
  assert.equal(view.clicks(), 0)
})
test('Android uses the native click and no additional synthetic click', () => {
  const view = overlay(false)
  view.start()
  view.end()
  assert.equal(view.clicks(), 0)
})
