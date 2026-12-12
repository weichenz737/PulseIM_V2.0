import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { computed, ref, reactive } from 'vue'
import { parse } from '@vue/compiler-sfc'

const source = parse(fs.readFileSync(new URL('../src/components/UserAvatar.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
const ast = ts.createSourceFile('avatar.ts', source, ts.ScriptTarget.Latest, true)
const names = new Set(['broken', 'displaySrc', 'loadSequence', 'resolved', 'fallbackSrc', 'imageSrc', 'hydrate'])
const snippet = ast.statements.filter(node => ts.isFunctionDeclaration(node) ? names.has(node.name?.text)
  : ts.isVariableStatement(node) && node.declarationList.declarations.some(d => names.has(d.name.getText(ast))))
  .map(node => node.getText(ast)).join('\n')
function setup() {
  const exports = {}, loads = []
  const props = reactive({ src: '/api/v1/files/raw/private.jpg', userId: 'friend', name: '朋友', kind: 'user' })
  const userStore = reactive({ userId: 'owner' })
  vm.runInNewContext(ts.transpile(snippet + '\nexport { hydrate, imageSrc }', {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), {
    exports, computed, ref, props, userStore, resolveAvatarUrl: value => value,
    appIconUrl: '/logo.png', supportAvatarUrl: '/support.png', defaultAvatarUrl: async () => '/default.png', getPreparedDefaultAvatarUrl: () => '/default.png',
    isCacheableAvatarUrl: source => source.includes('/api/'), getCachedUserAvatar: () => '',
    loadCachedUserAvatar: (owner, target, source) => new Promise(resolve => loads.push({ owner, target, source, resolve })),
  })
  return { ...exports, loads, props, userStore }
}
test('member and call portraits use the account-scoped binary loader instead of exposing a protected URL to img', async () => {
  const env = setup(), pending = env.hydrate()
  await new Promise(setImmediate)
  assert.equal(env.loads.length, 1)
  assert.equal(env.loads[0].owner, 'owner')
  assert.equal(env.loads[0].target, 'friend')
  assert.equal(env.loads[0].source, '/api/v1/files/raw/private.jpg')
  assert.notEqual(env.imageSrc.value, env.props.src)
  env.loads[0].resolve('blob:authenticated-portrait')
  await pending
  assert.equal(env.imageSrc.value, 'blob:authenticated-portrait')
})
test('a late old avatar cannot replace a new participant or account portrait', async () => {
  const env = setup(), old = env.hydrate()
  await new Promise(setImmediate)
  env.props.src = '/api/v1/files/raw/new.jpg'
  env.props.userId = 'new-friend'; env.userStore.userId = 'new-owner'
  const next = env.hydrate()
  await new Promise(setImmediate)
  env.loads[1].resolve('blob:new-portrait'); await next
  env.loads[0].resolve('blob:old-portrait'); await old
  assert.equal(env.imageSrc.value, 'blob:new-portrait')
  assert.equal(env.loads[1].owner, 'new-owner')
  assert.equal(env.loads[1].target, 'new-friend')
})
