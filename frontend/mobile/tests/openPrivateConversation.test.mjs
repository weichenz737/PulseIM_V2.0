import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const source = readFileSync(new URL('../src/api/conversation.ts', import.meta.url), 'utf8')
const ast = ts.createSourceFile('conversation.ts', source, ts.ScriptTarget.Latest, true)
const fn = ast.statements.find(node => ts.isFunctionDeclaration(node) && node.name?.text === 'openPrivateConversation').getText(ast)
function setup(lookup, persist) {
  let owner = 'a'
  const calls = [], exports = {}, saved = []
  vm.runInNewContext(ts.transpile(fn, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, currentLocalUser: () => owner, findLocalPrivateConversation: (...args) => lookup(...args),
    http: { post: async (path, body) => { calls.push({ path, body }); return { data: { data: { id: 'new' } } } } },
    mapItem: item => item, rememberLocalConversation: async (...args) => { saved.push(args); if (persist) await persist() },
  })
  return { open: exports.openPrivateConversation, calls, saved, switch: () => { owner = 'b' } }
}
test('existing chat opens without HTTP or queued metadata writes', async () => {
  const item = { id: 'existing', peerUserId: 'friend' }
  const s = setup(async (peer, owner) => { assert.equal(peer, 'friend'); assert.equal(owner, 'a'); return item })
  assert.equal(await s.open('friend'), item)
  assert.equal(s.calls.length, 0)
  assert.equal(s.saved.length, 0)
})
for (const lookup of [async () => null, async () => { throw new Error('local unavailable') }]) {
  test('missing or unreadable local chat resolves and remembers the server conversation', async () => {
    const s = setup(lookup)
    assert.equal((await s.open('123')).id, 'new')
    assert.equal(s.calls[0].path, '/v1/conversations/private')
    assert.equal(s.calls[0].body.peerUserId, 123)
    assert.equal(s.saved[0][1], 'a')
  })
}
test('account switch during lookup cannot open the previous account chat', async () => {
  let finish
  const s = setup(() => new Promise(resolve => { finish = resolve }))
  const task = s.open('friend')
  s.switch(); finish({ id: 'old-account-chat' })
  await assert.rejects(task, /账号已切换/)
  assert.equal(s.calls.length, 0)
})

test('a newly resolved chat navigates while local metadata waits behind incoming messages', async () => {
  const s = setup(async () => null, () => new Promise(() => {}))
  const result = await Promise.race([s.open('123'), new Promise((_, reject) => setTimeout(() => reject(Error('navigation waited for persistence')), 200))])
  assert.equal(result.id, 'new')
  assert.equal(s.saved[0][1], 'a')
})
