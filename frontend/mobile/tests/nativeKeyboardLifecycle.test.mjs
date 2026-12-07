import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
const transpile = path => ts.transpile(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
const geometry = {}
vm.runInNewContext(transpile('../src/utils/keyboardViewport.ts'), { exports: geometry })
async function environment() {
  const callbacks = {}, classes = new Set(), styles = new Map(), events = [], calls = [], window = new EventTarget()
  const root = { classList: { add: c => classes.add(c), remove: (...cs) => cs.forEach(c => classes.delete(c)) }, style: { setProperty: (k,v) => styles.set(k,v), removeProperty: k => styles.delete(k) } }
  const input = { tagName: 'TEXTAREA', value: 'unsent draft', blur() { calls.push('blur'); document.activeElement = null } }
  const document = { documentElement: root, activeElement: input, hidden: false }
  const register = name => async callback => { callbacks[name] = callback; return { remove: async () => {} } }
  const keyboard = Object.fromEntries(['onKeyboardWillShow','onKeyboardDidShow','onKeyboardWillHide','onKeyboardDidHide'].map(name => [name, register(name)]))
  keyboard.hideKeyboard = async () => calls.push('hide')
  window.addEventListener('pulse:native-keyboard-settled', e => events.push(e.detail))
  const exports = {}
  vm.runInNewContext(transpile('../src/native/shell.ts') + '\nexports.bindKeyboard = bindKeyboard;', {
    exports, window, document, Event, CustomEvent,
    require(name) {
      if (name === './app') return { onAppStateChange: register('appState') }
      if (name === './keyboard') return keyboard
      if (name === '@/utils/keyboardViewport') return geometry
      return {}
    },
  })
  await exports.bindKeyboard()
  function staleGeometry() {
    classes.add('pulse-keyboard-open'); styles.set('--pulse-viewport-height','463px')
    styles.set('--pulse-native-visible-height','463px'); styles.set('--pulse-keyboard-offset','297px')
    styles.set('--pulse-keyboard-base-height','760px')
  }
  return { callbacks, classes, styles, input, document, events, calls, staleGeometry }
}
test('backgrounding clears every stale keyboard bound and notifies mounted chat without touching the draft', async () => {
  const e = await environment()
  e.callbacks.onKeyboardDidShow({ keyboardHeight: 297 }); e.staleGeometry()
  e.callbacks.appState({ isActive: false })
  assert.equal(e.classes.size, 0); assert.equal(e.styles.get('--pulse-keyboard-height'),'0px'); assert.equal(e.styles.get('--pulse-keyboard-offset'),'0px')
  assert.equal(e.styles.has('--pulse-viewport-height'),false); assert.equal(e.styles.has('--pulse-native-visible-height'),false)
  assert.equal(e.styles.get('--pulse-keyboard-base-height'),'760px'); assert.equal(e.input.value,'unsent draft')
  assert.deepEqual(e.calls,['blur','hide']); assert.equal(e.events.at(-1).visible,false)
})
test('late show callbacks cannot reopen the keyboard geometry while the app is in the background', async () => {
  const e = await environment(); e.callbacks.appState({ isActive: false })
  e.callbacks.onKeyboardWillShow({ keyboardHeight: 300 }); e.callbacks.onKeyboardDidShow({ keyboardHeight: 300 })
  assert.equal(e.classes.size,0); assert.equal(e.styles.get('--pulse-keyboard-height'),'0px')
})
test('resume repairs a missed background callback and permits a fresh keyboard session', async () => {
  const e = await environment(); e.callbacks.onKeyboardDidShow({ keyboardHeight: 297 }); e.staleGeometry()
  e.callbacks.appState({ isActive: true })
  assert.equal(e.classes.size,0); assert.equal(e.styles.has('--pulse-viewport-height'),false); assert.equal(e.input.value,'unsent draft')
  e.callbacks.onKeyboardWillShow({ keyboardHeight: 303 }); assert.ok(e.classes.has('native-keyboard-open')); assert.equal(e.styles.get('--pulse-keyboard-height'),'303px')
  e.callbacks.onKeyboardDidHide(); assert.equal(e.classes.has('native-keyboard-open'),false); assert.equal(e.styles.get('--pulse-keyboard-height'),'0px')
})
test('a hidden document ignores a queued show event even before the app state callback arrives', async () => {
  const e = await environment(); e.document.hidden = true
  e.callbacks.onKeyboardDidShow({ keyboardHeight: 300 })
  assert.equal(e.classes.size,0)
})
