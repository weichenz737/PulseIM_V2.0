import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function load(path, require, extra = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), { exports, require, console, ...extra })
  return exports
}
test('one through nine portraits fit the circular frame without extra member slots', () => {
  const api = load('../src/utils/groupAvatar.ts', () => ({}))
  for (let count = 1; count <= 12; count++) {
    const layout = api.groupAvatarLayout(count)
    assert.equal(layout.length, Math.min(9, count))
    for (const { x, y, size } of layout) {
      assert.ok(Math.hypot(x + size / 2 - 128, y + size / 2 - 128) + size / 2 <= 128)
    }
  }
  assert.throws(() => api.groupAvatarLayout(0))
})
test('snapshot preserves owner and selection order, deduplicates, and caps at nine', async () => {
  const loaded = [], defaults = [], drawn = []
  const context = { fillRect() {}, save() {}, beginPath() {}, arc() {}, clip() {}, restore() {}, drawImage(image) { drawn.push(image.source) } }
  const api = load('../src/utils/groupAvatar.ts', name => name.includes('registrationAvatars')
    ? { defaultAvatarUrl: async id => { defaults.push(id); return `default:${id}` } }
    : name.includes('avatarCache')
      ? { loadCachedUserAvatar: async (owner, target, source) => { loaded.push(target); return `blob:${source}` } }
      : { resolveAvatarUrl: source => source }, {
    Image: class {
      naturalWidth = 100; naturalHeight = 80
      set src(source) { this.source = source; queueMicrotask(() => this.onload()) }
    },
    document: { createElement: () => ({ getContext: () => context, toDataURL: () => 'data:image/jpeg;base64,snapshot' }) },
  })
  const founders = Array.from({ length: 12 }, (_, index) => ({ userId: String(index + 1), avatar: index ? `avatar:${index + 1}` : '' }))
  founders.splice(2, 0, founders[1])
  assert.equal(await api.renderFoundingGroupAvatar('1', founders), 'data:image/jpeg;base64,snapshot')
  assert.deepEqual(defaults, ['1'])
  assert.deepEqual(loaded, ['2', '3', '4', '5', '6', '7', '8', '9'])
  assert.deepEqual(drawn, ['default:1', ...Array.from({ length: 8 }, (_, index) => `blob:avatar:${index + 2}`)])
})
function conversationApi(serverAvatar = '', failSave = false) {
  const writes = [], renders = []
  const api = load('../src/api/conversation.ts', name => {
    if (name === './http') return { default: {
      post: async (path, payload) => { writes.push(['post', path, payload]); return { data: { data: { id: 12, type: 2, title: '群聊', avatarUrl: serverAvatar } } } },
      put: async (path, payload) => { writes.push(['put', path, payload]); if (failSave) throw new Error('offline') },
    } }
    if (name.includes('localMessages/repository')) return { currentLocalUser: () => '1', rememberLocalConversation: async () => {} }
    if (name.includes('groupAvatar')) return { renderFoundingGroupAvatar: async (...args) => { renders.push(args); return 'data:image/jpeg;base64,snapshot' } }
    if (name === './file') return { resolveAvatarUrl: source => source }
    return { formatCallPreview: () => '', formatBusinessPreview: () => '' }
  }, { console: { warn() {} } })
  return { ...api, writes, renders }
}
test('old server creation persists and immediately returns the generated avatar', async () => {
  const api = conversationApi()
  const founders = [{ userId: '1' }, { userId: '2' }]
  const group = await api.createGroupConversation('群聊', ['2'], founders)
  assert.equal(group.avatar, 'data:image/jpeg;base64,snapshot')
  assert.deepEqual(api.renders[0], ['1', founders])
  assert.equal(api.writes.length, 2)
  assert.equal(api.writes[1][1], '/v1/conversations/12/group/avatar')
  assert.equal(api.writes[1][2].avatarUrl, group.avatar)
  assert.equal(api.writes[1][2].initial, true)
})
test('server-generated avatar is retained without an extra save or system message', async () => {
  const api = conversationApi('/api/v1/auth/avatars/groups/12')
  const group = await api.createGroupConversation('群聊', ['2'], [{ userId: '1' }, { userId: '2' }])
  assert.equal(group.avatar, '/api/v1/auth/avatars/groups/12')
  assert.equal(api.renders.length, 0)
  assert.equal(api.writes.length, 1)
})
test('avatar save failure never retries group creation', async () => {
  const api = conversationApi('', true)
  const group = await api.createGroupConversation('群聊', ['2'], [{ userId: '1' }, { userId: '2' }])
  assert.equal(group.id, '12')
  assert.equal(group.avatarSetupFailed, true)
  assert.equal(api.writes.filter(write => write[0] === 'post').length, 1)
})
