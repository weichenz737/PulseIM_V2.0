import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

function setup() {
  const exports = {}, document = { hidden: false }, events = []
  let stateChanged, resolveState
  const App = {
    addListener(name, listener) { stateChanged = listener; return Promise.resolve({ remove() {} }) },
    getState() { return new Promise(resolve => { resolveState = resolve }) },
  }
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/native/app.ts', import.meta.url), 'utf8'), {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), {
    exports, document, window: { dispatchEvent: event => events.push(event) },
    CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail } },
    require: () => ({ App }),
  })
  exports.onAppStateChange(() => {})
  return { ...exports, document, events, background: () => stateChanged({ isActive: false }), foreground: () => stateChanged({ isActive: true }), resolveState: value => resolveState(value) }
}
test('native background state overrides a WebView which still reports visible', () => {
  const env = setup()
  env.background()
  assert.equal(env.document.hidden, false)
  assert.equal(env.isAppVisible(), false)
  env.foreground()
  assert.equal(env.isAppVisible(), true)
  env.document.hidden = true
  assert.equal(env.isAppVisible(), false)
})
test('late getState results cannot overwrite a newer pause event or mislead notification callers', async () => {
  const env = setup(), pending = env.getAppState()
  env.background()
  env.resolveState({ isActive: true })
  assert.equal((await pending).isActive, false)
  assert.equal(env.isAppVisible(), false)
})
test('mounted background chat never clears local unread state or sends a server read receipt', () => {
  const source = fs.readFileSync(new URL('../src/views/ChatView.vue', import.meta.url), 'utf8')
  const body = source.slice(source.indexOf('function markReadNow('), source.indexOf('\nfunction syncConversationPreviewFromMessages'))
  let clears = 0
  const exports = {}
  vm.runInNewContext(ts.transpile(`${body}\nexports.markReadNow = markReadNow`, { target: ts.ScriptTarget.ES2022 }), {
    exports, chatViewMounted: true, isAppVisible: () => false,
    conversationId: { value: 'c' }, inbox: { clearConversationUnread: () => { clears++ }, clearMention() {} },
  })
  exports.markReadNow(true)
  assert.equal(clears, 0)
})
