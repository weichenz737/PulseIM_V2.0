import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { ref } from 'vue'
const source = fs.readFileSync(new URL('../src/stores/friendRequest.ts', import.meta.url), 'utf8')
function setup(fetchInvites, snapshot = null) {
  const exports = {}
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports,
    require: name => ({
      vue: { ref }, pinia: { defineStore: (_id, create) => create }, vant: {}, '@/im/ws': {},
      './contactListCache': { contactCacheOwner: () => 'server:user', createContactListCache: () => ({
        peek: () => snapshot, restore: async () => snapshot, save: (_owner, value) => { snapshot = value },
      }) },
      '@/api/contact': { fetchFriendRequests: async () => ({ list: [], pendingCount: 2 }) },
      '@/api/conversation': { fetchMyGroupInvites: fetchInvites },
      '@/utils/notificationDismissals': { isMobileNotificationDismissed: () => false },
    })[name],
  })
  return exports.useFriendRequestStore()
}
test('pending group invitations are visible and count in contact notifications', async () => {
  const item = { id: '7', conversationId: '12', status: 0 }
  const store = setup(async () => ({ list: [item], pendingCount: 1 }))
  await store.refresh()
  assert.deepEqual(store.groupInvites.value[0], item)
  assert.equal(store.pendingCount.value, 3)
})
test('missing invitation endpoint does not break friend notifications', async () => {
  const store = setup(async () => { throw Error('old server') })
  await store.refresh()
  assert.equal(store.pendingCount.value, 2)
  assert.equal(store.groupInvites.value.length, 0)
})
test('a response from an ended account session cannot restore its invitations', async () => {
  let release
  const store = setup(() => new Promise(resolve => { release = resolve }))
  const request = store.refresh()
  store.stopWsBridge()
  release({ list: [{ id: 'old-user-invite' }], pendingCount: 1 })
  await request
  assert.equal(store.groupInvites.value.length, 0)
  assert.equal(store.pendingCount.value, 0)
})

test('cached invitations stay visible during refresh, including a previously empty list', async () => {
  for (const invites of [[], [{ id: 'cached', status: 0 }]]) {
    let finish
    const store = setup(() => new Promise(resolve => { finish = resolve }),
      { list: [], invites, pending: invites.length, groupPending: invites.length })
    const request = store.refresh()
    assert.equal(store.hasSnapshot.value, true)
    assert.equal(store.groupInvites.value.length, invites.length)
    finish({ list: [{ id: 'new', status: 0 }], pendingCount: 1 })
    await request
    assert.equal(store.groupInvites.value[0].id, 'new')
  }
})
