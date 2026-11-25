import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
const source = ts.transpile(fs.readFileSync(new URL('../src/native/shell.ts', import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })
async function setup(path = '/chat/141') {
  const exports = {}, window = new EventTarget(), calls = []
  const state = { visible: false }
  vm.runInNewContext(source + '\nexports.bindAndroidBack = bindAndroidBack;', {
    exports, window, Event, CustomEvent, Date,
    document: { querySelectorAll: () => [] },
    require(name) {
      if (name === './platform') return { isAndroid: true, isNativeApp: true, isIOS: false }
      if (name === './app') return { setBackButtonHandlerEnabled: async value => calls.push(['plugin', value]), exitApp: async () => calls.push(['exit']) }
      if (name.includes('navBack')) return { smartBack: () => calls.push(['navigate']) }
      if (name.includes('imagePreview')) return { closeImagePreview: () => false }
      if (name.includes('useFilePreview')) return { filePreviewState: state }
      if (name.includes('useMediaVideoPreview')) return { mediaVideoPreviewState: state }
      if (name === 'vant') return { showToast: () => calls.push(['toast']) }
      return {}
    },
  })
  await exports.bindAndroidBack({ currentRoute: { value: { path } } })
  return { calls, window, exports, back: () => window.dispatchEvent(new Event('pulse:android-system-back', { cancelable: true })) }
}
test('system back uses direct native delivery and consumes exactly one navigation', async () => {
  const s = await setup()
  assert.equal(s.back(), false)
  assert.deepEqual(s.calls, [['plugin', false], ['navigate']])
})
test('chat keyboard or modal can consume direct system back without navigating', async () => {
  const s = await setup()
  s.window.addEventListener('pulse:native-back', event => event.preventDefault())
  assert.equal(s.back(), false)
  assert.deepEqual(s.calls, [['plugin', false]])
})
test('root double back exits and shell teardown removes the direct listener', async () => {
  const s = await setup('/app/messages')
  s.back(); s.back()
  assert.deepEqual(s.calls, [['plugin', false], ['toast'], ['exit']])
  await s.exports.destroyNativeShell()
  assert.equal(s.back(), true)
})
