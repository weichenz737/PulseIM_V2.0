import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import { webcrypto } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import ts from 'typescript'
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb'
import * as messageTime from '../src/utils/messageTime.ts'
function setup(ios = false, web = false) {
  let active = 'a', fail = false, visible = true
  const disk = new Map(), events = [], summaryQueries = [], indexedDB = new IDBFactory()
  let now = Date.now()
  class Clock extends Date { static now() { return now } }
  const nativeSQLite = {
    async createConnection({ database }) { if (!disk.has(database)) disk.set(database, new DatabaseSync(':memory:')) },
    async open() {},
    async isDBOpen() { return { result: false } },
    async execute({ database, statements }) { disk.get(database).exec(statements) },
    async query({ database, statement, values = [] }) { if (statement.includes('AS latest_body')) summaryQueries.push(values.slice(3)); const rows = disk.get(database).prepare(statement).all(...values); return { values: ios && rows.length ? [{ ios_columns: Object.keys(rows[0]) }, ...rows] : rows } },
    async run({ database, statement, values }) { return { changes: { changes: disk.get(database).prepare(statement).run(...values).changes } } },
    async executeSet({ database, set }) {
      const db = disk.get(database); db.exec('BEGIN')
      try {
        for (const item of set) {
          if (fail && item.statement.includes('meta') && item.values?.[0] === 'cursor') { fail = false; throw new Error('simulated disk failure') }
          db.prepare(item.statement).run(...item.values)
        }
        db.exec('COMMIT')
      } catch (error) { db.exec('ROLLBACK'); throw error }
    },
  }
  function reload() {
    const cache = new Map()
    const globals = { crypto: webcrypto, TextEncoder, Date: Clock, indexedDB, IDBKeyRange, document: { hidden: false },
      localStorage: { getItem: () => JSON.stringify({ userId: active }) },
      window: { dispatchEvent: e => events.push(e) }, CustomEvent: class { constructor(type, options) { this.type = type; this.detail = options.detail } } }
    function load(name) {
      if (name === '@/utils/messageTime') return messageTime
      if (name === '@/native/sqlite') return { nativeSQLite }
      if (name === '@/native/app') return { isAppVisible: () => visible }
      if (name === '@/native/platform') return { isNativeApp: !web }
      if (name === '@/config/endpoints') return { SERVER_ORIGIN: 'https://test.example', initializeServerOrigin: async () => {} }
      if (name === '@/utils/callPreview') return { formatCallPreview: () => '' }
      if (name === '@/utils/businessPreview') return { formatBusinessPreview: x => x }
      const path = name === '@/utils/conversationOrder' ? '../src/utils/conversationOrder.ts'
        : name === './database' ? '../src/localMessages/database.ts' : '../src/localMessages/repository.ts'
      if (cache.has(path)) return cache.get(path)
      const exports = {}; cache.set(path, exports)
      vm.runInNewContext(ts.transpile(fs.readFileSync(new URL(path, import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), { ...globals, exports, require: load })
      return exports
    }
    return load('repository')
  }
  return { api: reload(), reload, events, summaryQueries, setVisible: value => { visible = value }, setNow: time => { now = time }, fail: () => { fail = true }, switch: user => { active = user } }
}
const conversation = id => ({ id, name: 'Friend', type: 'personal', avatar: '', preview: 'OLD SERVER PREVIEW', time: '15:48', unread: 500, online: false })
const message = (id, overrides = {}) => ({ id, conversationId: 'c', fromUserId: 'friend', toUserId: 'a', content: id, msgType: 0, createdAt: '2026-11-21T13:00:00.000Z', ...overrides })
test('chat navigation reads metadata without message summaries or waiting for sync writes', async () => {
  const s = setup(), ctx = await s.api.localContext()
  await s.api.rememberLocalConversation({ ...conversation('c'), peerUserId: 'friend', avatar: '/portrait.jpg' })
  ctx.tail = new Promise(() => {}) // A slow incoming-message batch must not block navigation.
  const found = await s.api.findLocalPrivateConversation('friend')
  assert.equal(found.id, 'c')
  assert.equal((await s.api.localConversationMetadata('c')).avatar, '/portrait.jpg')
  assert.equal(s.summaryQueries.length, 0)
  s.switch('b')
  assert.equal(await s.api.findLocalPrivateConversation('friend'), null)
  assert.equal(await s.api.localConversationMetadata('c'), null)
})
test('opening a missing, hidden or group peer still requires server conversation resolution', async () => {
  const s = setup()
  await s.api.rememberLocalConversation({ ...conversation('group'), type: 'group', peerUserId: 'friend' })
  await s.api.rememberLocalConversation({ ...conversation('hidden'), peerUserId: 'friend' })
  await s.api.hideLocalConversation('hidden')
  assert.equal(await s.api.findLocalPrivateConversation('friend'), null)
  assert.equal(await s.api.findLocalPrivateConversation('missing'), null)
})
test('unmounting an outgoing chat cannot clear the new reader, including the same conversation', async () => {
  const s = setup()
  const oldReader = s.api.beginReadingConversation('c')
  const currentReader = s.api.beginReadingConversation('c')
  oldReader()
  await s.api.saveLocalMessage(message('read-by-new-chat'))
  assert.equal(await s.api.localUnreadTotal(), 0)
  currentReader()
  await s.api.saveLocalMessage(message('after-leaving'))
  assert.equal(await s.api.localUnreadTotal(), 1)
})
test('unpin goes below remaining pins, survives reopening and yields to a new message', async () => {
  const s = setup(), ctx = await s.api.localContext()
  const at = (n) => new Date(1700000000000 + n).toISOString()
  for (const [cid, n, pinned] of [['pin', 1, true], ['old', 2, true], ['other', 3, false]]) {
    await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: cid,
      message: message(cid, { conversationId: cid, createdAt: at(n) }) }], [{ ...conversation(cid), pinned }])
  }
  const actionTime = Date.parse(at(4))
  await s.api.setLocalConversationPin('old', false, actionTime, 'a')
  const api = s.reload()
  const ids = async () => Array.from(await api.localConversations(), row => row.id)
  assert.deepEqual(await ids(), ['pin', 'old', 'other'])
  // Reopening refreshes metadata and marks a chat read. Neither is new activity.
  await api.rememberLocalConversation({ ...conversation('other'), pinned: false })
  await api.markLocalRead('other')
  await api.rememberLocalConversation({ ...conversation('old'), pinned: false })
  await api.applyLocalChanges(await api.localContext(), [], [{ ...conversation('old'), pinned: false }])
  assert.deepEqual(await ids(), ['pin', 'old', 'other'])
  const unpinned = (await api.localConversations())[1]
  assert.equal(unpinned.unpinnedAt, actionTime)
  assert.equal(unpinned.lastMsgTimeMs, Date.parse(at(2)))
  await api.saveLocalMessage(message('new', { conversationId: 'other', createdAt: at(5) }))
  assert.deepEqual(await ids(), ['pin', 'other', 'old'])
})
test('first use ignores old metadata and historical updates, but accepts new messages', async () => {
  const s = setup(), ctx = await s.api.localContext()
  await s.api.applyLocalChanges(ctx, [], [conversation('c')], { cursor: '1' })
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('old'), historical: true }], [conversation('c')], { cursor: '2' })
  assert.equal((await s.api.localConversations()).length, 0)
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('new') }], [conversation('c')], { cursor: '3' })
  const list = await s.api.localConversations()
  assert.equal(list.length, 1); assert.equal(list[0].preview, 'new'); assert.equal(list[0].unread, 1)
})
test('cursor and received messages roll back together and replay safely after failure', async () => {
  const s = setup(), ctx = await s.api.localContext()
  await s.api.writeLocalMeta(ctx, 'cursor', '0'); s.fail()
  const changes = [{ kind: 'message', conversationId: 'c', message: message('one') }]
  await assert.rejects(s.api.applyLocalChanges(ctx, changes, [conversation('c')], { cursor: '1' }), /disk failure/)
  assert.equal(await s.api.readLocalMeta(ctx, 'cursor'), '0')
  assert.equal((await s.api.localMessages('c')).length, 0)
  await s.api.applyLocalChanges(ctx, changes, [conversation('c')], { cursor: '1' })
  await s.api.applyLocalChanges(ctx, changes, [conversation('c')], { cursor: '1' })
  assert.equal((await s.api.localMessages('c')).length, 1)
  assert.equal((await s.api.localConversations())[0].unread, 1)
})
test('history survives a fresh repository instance and stays separated by account', async () => {
  const s = setup(), a = await s.api.localContext()
  await s.api.applyLocalChanges(a, [{ kind: 'message', conversationId: 'c', message: message('a') }], [conversation('c')], { cursor: '10' })
  s.switch('b'); const b = await s.api.localContext()
  assert.equal((await s.api.localMessages('c')).length, 0)
  await s.api.applyLocalChanges(b, [{ kind: 'message', conversationId: 'c', message: message('b') }], [conversation('c')], { cursor: '20' })
  s.switch('a'); const restored = s.reload()
  assert.equal((await restored.localMessages('c'))[0].id, 'a')
  assert.equal(await restored.readLocalMeta(await restored.localContext(), 'cursor'), '10')
})
test('manual restore does not mark older messages unread or reset the sync cursor', async () => {
  const s = setup(), ctx = await s.api.localContext()
  await s.api.writeLocalMeta(ctx, 'cursor', '100')
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('old'), historical: true }], [conversation('c')], { restored: true, restoreState: { cid: 'c', cursor: '80', hasMore: true } })
  assert.equal((await s.api.localConversations())[0].unread, 0)
  assert.equal(await s.api.readLocalMeta(ctx, 'cursor'), '100')
  assert.equal((await s.api.readLocalMeta(ctx, 'restore:c')).cursor, '80')
})
test('same timestamp pagination returns every message once and client IDs deduplicate confirmation', async () => {
  const s = setup(), ctx = await s.api.localContext()
  await s.api.applyLocalChanges(ctx, Array.from({ length: 45 }, (_, i) => ({ kind: 'message', conversationId: 'c', message: message(String(i).padStart(3, '0')) })), [conversation('c')])
  const last = await s.api.localMessages('c', { limit: 20 })
  const middle = await s.api.localMessages('c', { before: Date.parse(last[0].createdAt), beforeId: last[0].id, limit: 20 })
  const first = await s.api.localMessages('c', { before: Date.parse(middle[0].createdAt), beforeId: middle[0].id, limit: 20 })
  assert.equal(new Set([...first, ...middle, ...last].map(x => x.id)).size, 45)
  await s.api.saveLocalMessage(message('tmp', { clientMsgId: 'sent', fromUserId: 'a' }))
  await s.api.saveLocalMessage(message('confirmed', { clientMsgId: 'sent', fromUserId: 'a' }))
  assert.equal((await s.api.localMessages('c', { limit: 100 })).filter(x => x.clientMsgId === 'sent').length, 1)
})
test('recall, delete, read state, expiry and membership removal update local data', async () => {
  const s = setup(), ctx = await s.api.localContext()
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('m') }], [conversation('c')])
  await s.api.markLocalRead('c'); assert.equal((await s.api.localConversations())[0].unread, 0)
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('m', { recalled: true, content: '' }) }])
  assert.equal((await s.api.localMessages('c'))[0].recalled, true)
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('expired', { autoDeleteExpiresAt: '2020-01-01T00:00:00Z' }) }])
  assert.equal((await s.api.localMessages('c')).length, 1)
  await s.api.applyLocalChanges(ctx, [{ kind: 'delete', conversationId: 'c', msgId: 'm' }])
  assert.equal((await s.api.localMessages('c')).length, 0)
  await s.api.applyLocalChanges(ctx, [{ kind: 'purge', conversationId: 'c' }])
  assert.equal((await s.api.localConversations()).length, 0)
})

test('iOS column descriptors never become metadata, messages or conversation rows', async () => {
  const s = setup(true), ctx = await s.api.localContext()
  await s.api.writeLocalMeta(ctx, 'cursor', '42')
  assert.equal(await s.api.readLocalMeta(ctx, 'cursor'), '42')
  await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('ios') }], [conversation('c')], { cursor: '43' })
  assert.equal((await s.api.localMessages('c'))[0].id, 'ios')
  const list = await s.api.localConversations()
  assert.equal(list.length, 1)
  assert.equal(list[0].unread, 1)
  assert.equal(list[0].preview, 'ios')
  assert.equal(await s.api.readLocalMeta(ctx, 'cursor'), '43')
})

test('list, unread badge and chat share summaries and requery only affected conversations', async () => {
  const s = setup(true), ctx = await s.api.localContext()
  for (const cid of ['A', 'B']) await s.api.applyLocalChanges(ctx, [{
    kind: 'message', conversationId: cid, message: message(cid, { conversationId: cid }),
  }], [conversation(cid)])
  const [items, total] = await Promise.all([s.api.localConversations(), s.api.localUnreadTotal()])
  assert.equal(total, 2)
  assert.equal(items.length, 2)
  items[0].name = 'temporary UI edit'
  assert.notEqual((await s.api.localConversations())[0].name, items[0].name)
  assert.equal(s.summaryQueries.length, 1)
  await s.api.markLocalRead('B')
  assert.equal(s.events.at(-1).detail.messageConversationIds.length, 0)
  assert.equal(await s.api.localUnreadTotal(), 1)
  assert.deepEqual(Array.from(s.summaryQueries.at(-1)), ['B'])
  await s.api.deleteLocalMessages(['A'])
  assert.equal(await s.api.localUnreadTotal(), 0)
  assert.deepEqual(Array.from(s.summaryQueries.at(-1)), ['A'])
  assert.equal((await s.api.localConversations()).find(row => row.id === 'A').preview, '')
  await s.api.hideLocalConversation('B')
  assert.deepEqual(Array.from(await s.api.localConversations(), row => row.id), ['A'])
  s.switch('b')
  assert.equal((await s.api.localConversations()).length, 0)
})

test('cached preview and unread count expire independently without another push', async () => {
  const s = setup(), ctx = await s.api.localContext()
  const start = Date.parse('2026-01-01T00:00:00Z')
  const time = offset => new Date(start + offset).toISOString()
  s.setNow(start)
  for (const [id, at, expires] of [['back', -3, 0], ['early', -2, 10], ['last', -1, 20]]) {
    await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c',
      message: message(id, { createdAt: time(at), burnExpiresAt: expires ? time(expires) : undefined }) }], [conversation('c')])
  }
  assert.equal(await s.api.localUnreadTotal(), 3)
  s.setNow(start + 11)
  assert.equal(await s.api.localUnreadTotal(), 2)
  assert.equal((await s.api.localConversations())[0].preview, 'last')
  s.setNow(start + 21)
  const row = (await s.api.localConversations())[0]
  assert.equal(row.preview, 'back')
  assert.equal(row.unread, 1)
})

test('a burst, journal replay and duplicate pushes preserve one authoritative record per id', async () => {
  const s = setup(), ctx = await s.api.localContext()
  const push = Array.from({ length: 100 }, (_, i) => ({ kind: 'message', conversationId: 'c', message: message(String(i)) }))
  await s.api.applyLocalChanges(ctx, push, [], { onlyNewMessages: true })
  assert.equal(await s.api.localUnreadTotal(), 100)
  assert.equal(s.events.length, 1)
  const corrected = { ...push[0], message: { ...push[0].message, recalled: true, content: '' } }
  await s.api.applyLocalChanges(ctx, [corrected], [conversation('c')], { cursor: '100', readThrough: { c: push[0].message.createdAt } })
  const previousEvents = s.events.length
  await s.api.applyLocalChanges(ctx, push, [], { onlyNewMessages: true })
  assert.equal(s.events.length, previousEvents)
  assert.equal((await s.api.localMessage('c', '0')).recalled, true)
  assert.equal((await s.api.localMessages('c', { limit: 110 })).length, 100)
  assert.equal(await s.api.localUnreadTotal(), 0)
  assert.equal(await s.api.readLocalMeta(ctx, 'cursor'), '100')
})

test('websocket bursts save to disk before reconciliation and reconnect catches missed messages', async () => {
  const s = setup(), host = new EventTarget(), page = new EventTarget(), timers = new Map()
  const ctx = await s.api.localContext()
  await s.api.writeLocalMeta(ctx, 'since', 'baseline')
  await s.api.writeLocalMeta(ctx, 'cursor', '500')
  await s.api.saveLocalMessage(message('stale-burn-cache', { msgType: 1 }))
  const network = { onLine: true }
  let socket, connected, token = 0, pulls = 0, journal = [{ kind: 'delete', conversationId: 'c', msgId: 'stale-burn-cache' }]
  const sync = {}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/localMessages/sync.ts', import.meta.url), 'utf8'),
    { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports: sync, window: host, document: page, navigator: network, AbortController, CustomEvent, Date,
    setTimeout(fn) { timers.set(++token, fn); return token }, clearTimeout: id => timers.delete(id),
    setInterval: () => 1, clearInterval() {},
    require(name) {
      if (name === 'vue') return { shallowRef: value => ({ value }) }
      if (name === '@/utils/messageTime') return messageTime
      if (name === './repository') return s.api
      if (name === '@/api/http') return { default: { async get(url, options) {
        if (url === '/v1/local-sync/onboarding') return { data: { data: { conversations: [], messages: [], readThrough: {} } } }
        assert.equal(url, '/v1/local-sync')
        if (!pulls) { assert.equal(options.params.cursor, '0'); assert.equal(options.params.since, 'baseline') }
        pulls++
        return { data: { data: { cursor: String(pulls), hasMore: false, changes: journal,
          conversations: [], removedConversations: [], readThrough: {} } } }
      } } }
      if (name === '@/api/message') return { mapMessage: raw => raw }
      if (name === '@/api/conversation') return { mapItem: raw => raw }
      if (name === '@/im/ws') return {
        onWsMessage(fn) { socket = fn; return () => {} }, onWsConnectionChange(fn) { connected = fn; return () => {} },
        isWsAuthed: () => true,
      }
      if (name === './database') return { documentRow: (key, value) => ({ key, cid: '', at: 0, body: JSON.stringify(value), unread: 0, expires: 0, client: '', sender: '' }) }
      throw Error(name)
    },
  })
  async function settle() { await new Promise(resolve => setImmediate(resolve)); await ctx.tail }
  async function flush() {
    const callbacks = [...timers.values()]; timers.clear()
    callbacks.forEach(callback => callback()); await settle()
  }
  sync.startLocalMessageSync('a')
  await settle()
  assert.equal(pulls, 1)
  assert.equal(await s.api.localMessage('c', 'stale-burn-cache'), null)
  journal = []
  for (let i = 0; i < 100; i++) socket({ cmd: 'PUSH_MSG', ...message(String(i)) })
  await settle()
  assert.equal((await s.api.localMessages('c', { limit: 101 })).length, 100)
  assert.equal(pulls, 1)
  assert.equal(timers.size, 1)
  await flush()
  assert.equal(pulls, 2)
  network.onLine = false
  page.dispatchEvent(new Event('visibilitychange'))
  await settle()
  assert.equal(pulls, 2)
  journal = [{ kind: 'message', conversationId: 'c', historical: false, message: message('missed') }]
  network.onLine = true
  connected('connected'); host.dispatchEvent(new Event('pulse:offline-sync'))
  await flush()
  assert.equal(pulls, 3)
  assert.equal((await s.api.localMessages('c', { limit: 105 })).length, 101)
  assert.equal(await s.api.localUnreadTotal(), 101)
  const now = Date.now(); s.setNow(now)
  socket({ cmd: 'BURN_STARTED', conversationId: 'c', msgId: '0', burnExpiresAt: new Date(now + 1000).toISOString() })
  await settle()
  assert.ok((await s.api.localMessage('c', '0')).burnExpiresAt)
  socket({ cmd: 'BURN_EXPIRED', conversationId: 'c', msgId: '1' })
  await settle()
  assert.equal(await s.api.localMessage('c', '1'), null)
  sync.startLocalMessageSync('')
  s.setNow(now + 1001)
  assert.equal((await s.reload().localMessages('c', { limit: 105 })).length, 99)
  // No extra message or journal pull is needed to process a remote bilateral deletion.
  sync.startLocalMessageSync('a'); await settle()
  socket({ cmd: 'MESSAGE_DELETED', conversationId: 'c', msgIds: ['2', '3'] })
  await settle()
  assert.equal(await s.api.localMessage('c', '2'), null)
  assert.equal(await s.api.localMessage('c', '3'), null)
  assert.ok(s.events.some(e => e.type === 'pulse:local-messages-changed' && e.detail.messageConversationIds?.includes('c')))
  sync.startLocalMessageSync('')
})

test('manual unread survives reopening and opening the conversation clears it',async()=>{
  const s=setup(),ctx=await s.api.localContext()
  await s.api.saveLocalMessage(message('manual'))
  await s.api.markLocalRead('c')
  await s.api.markLocalUnread('c',ctx)
  const reload=s.reload()
  assert.equal((await reload.localConversations())[0].unread,1)
  await reload.markLocalRead('c')
  assert.equal((await s.reload().localConversations())[0].unread,0)
})

test('late acknowledgements and history replays cannot resurrect deleted local messages',async()=>{
  const s=setup(),ctx=await s.api.localContext(),sent=message('server-id',{fromUserId:'a',clientMsgId:'upload-one'})
  await s.api.saveLocalMessage(sent)
  await s.api.deleteLocalMessages(['server-id'],ctx)
  await s.api.saveLocalMessage({...sent,content:'late ack'})
  assert.equal(await s.api.localMessage('c','server-id'),null)
  await s.api.saveLocalMessage(message('second'))
  await s.api.clearLocalConversation('c',ctx)
  await s.api.saveLocalMessage(message('second'))
  assert.equal(await s.api.localMessage('c','second'),null)
})

test('a clearing response uses its captured SQLite database after switching accounts',async()=>{
  const s=setup(),original=await s.api.localContext()
  await s.api.saveLocalMessage(message('a-history'))
  s.switch('b');await s.api.saveLocalMessage(message('b-history',{toUserId:'b'}))
  await s.api.clearLocalConversation('c',original)
  assert.equal((await s.api.localMessages('c')).length,1)
  assert.equal((await s.api.localMessages('c'))[0].id,'b-history')
  s.switch('a');assert.equal((await s.api.localMessages('c')).length,0)
})


for (const web of [false, true]) {
  const store = web ? 'IndexedDB' : 'SQLite'
  test(`${store}: read image, video and file stay destroyed on both accounts after restart`, async () => {
    const s = setup(false, web), start = Date.parse('2026-11-25T12:00:00Z')
    s.setNow(start)
    for (const user of ['a', 'b']) {
      s.switch(user)
      const ctx = await s.api.localContext()
      for (const [id, msgType] of [['image', 1], ['video', 2], ['file', 2]]) {
        await s.api.saveLocalMessage(message(id, { msgType, burnAfterRead: true, clientMsgId: id, fromUserId: 'a' }))
        await s.api.applyBurnState('c', id, { burnReadAt: new Date(start).toISOString(), burnExpiresAt: new Date(start + 5000).toISOString() }, ctx)
        // A late sender ACK / stale full-history response carries no retention fields.
        await s.api.saveLocalMessage(message(id, { msgType, clientMsgId: id, fromUserId: 'a' }))
      }
      assert.equal((await s.api.localMessages('c')).length, 3)
    }
    s.setNow(start + 6000)
    const restarted = s.reload()
    for (const user of ['a', 'b']) {
      s.switch(user)
      assert.equal((await restarted.localMessages('c')).length, 0)
      assert.equal(await restarted.localUnreadTotal(), 0)
      assert.equal((await restarted.localConversations())[0].preview, '')
    }
  })
  test(`${store}: an early burn event survives restart and binds to a late attachment`, async () => {
    const s = setup(false, web), now = Date.now(); s.setNow(now)
    await s.api.applyBurnState('c', 'late', { burnExpiresAt: new Date(now + 1000).toISOString() })
    const api = s.reload()
    await api.saveLocalMessage(message('late', { msgType: 1 }))
    assert.ok((await api.localMessage('c', 'late')).burnAfterRead)
    s.setNow(now + 1001)
    assert.equal((await s.reload().localMessages('c')).length, 0)
  })
  test(`${store}: destruction before message delivery blocks stale sync and upload confirmations`, async () => {
    const s = setup(false, web)
    await s.api.applyBurnState('c', 'gone', { expired: true })
    const api = s.reload(), ctx = await api.localContext()
    await api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: message('gone', { msgType: 2 }) }], [], { onlyNewMessages: true })
    assert.equal((await api.localMessages('c')).length, 0)
    assert.ok(s.events.some(e => e.type === 'pulse:attachment-invalidate' && e.detail.ids.includes('gone')))
  })
  test(`${store}: stale pushes cannot extend destruction or erase an earlier auto-delete time`, async () => {
    const s = setup(false, web), now = Date.now(); s.setNow(now)
    const earlier = new Date(now + 1000).toISOString(), later = new Date(now + 10000).toISOString()
    await s.api.saveLocalMessage(message('m', { burnAfterRead: true, burnExpiresAt: earlier, autoDeleteExpiresAt: earlier }))
    await s.api.applyBurnState('c', 'm', { burnExpiresAt: later })
    await s.api.applyLocalChanges(await s.api.localContext(), [{ kind: 'message', conversationId: 'c', message: message('m', { burnExpiresAt: later }) }], [], { onlyNewMessages: true })
    const saved = await s.api.localMessage('c', 'm')
    assert.equal(saved.burnExpiresAt, earlier); assert.equal(saved.autoDeleteExpiresAt, earlier)
    s.setNow(now + 1001); assert.equal((await s.reload().localMessages('c')).length, 0)
  })
}

test('onboarding imports the greeting before activation and creates an empty assistant exactly once', async () => {
  for (const web of [false, true]) {
    const s = setup(false, web), ctx = await s.api.localContext()
    const greeting = message('welcome', { clientMsgId: 'default_friend_greeting_friend_a' })
    const metadata = [conversation('c'), { ...conversation('assistant'), name: '文件传输助手', fileTransferAssistant: true }]
    await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: greeting }], metadata, { onboarding: true })
    let rows = await s.api.localConversations()
    assert.equal(rows.length, 2)
    assert.equal(rows.find(x => x.id === 'c').preview, 'welcome')
    assert.equal(rows.find(x => x.id === 'c').unread, 1)
    assert.equal(rows.find(x => x.id === 'assistant').unread, 0)
    assert.equal(await s.api.readLocalMeta(ctx, 'onboarding-v1'), true)
    await s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: greeting }], metadata, { onboarding: true })
    assert.equal((await s.api.localMessages('c')).length, 1)
    const reopened = s.reload()
    rows = await reopened.localConversations()
    assert.equal(rows.length, 2)
    assert.equal(rows.find(x => x.id === 'c').unread, 1)
  }
})

test('onboarding respects read watermarks, locally hidden chats and cleared or deleted greetings', async () => {
  for (const web of [false, true]) {
    const s = setup(false, web), ctx = await s.api.localContext()
    const welcome = message('welcome')
    const apply = () => s.api.applyLocalChanges(ctx, [{ kind: 'message', conversationId: 'c', message: welcome }], [conversation('c')],
      { onboarding: true, readThrough: { c: welcome.createdAt } })
    await apply()
    assert.equal((await s.api.localConversations())[0].unread, 0)
    await s.api.hideLocalConversation('c')
    await apply()
    assert.equal((await s.api.localConversations()).length, 0)
    await s.api.rememberLocalConversation(conversation('c'))
    await s.api.deleteLocalMessages(['welcome'])
    await apply()
    assert.equal((await s.api.localMessages('c')).length, 0)
    await s.api.clearLocalConversation('c')
    await apply()
    assert.equal((await s.api.localMessages('c')).length, 0)
  }
})

test('native background state preserves unread messages even with a visible WebView and mounted chat', async () => {
  const s = setup()
  s.api.beginReadingConversation('c')
  s.setVisible(false)
  await s.api.saveLocalMessage(message('arrived-on-lockscreen'))
  assert.equal(await s.api.localUnreadTotal(), 1)
  s.setVisible(true)
  await s.api.saveLocalMessage(message('arrived-while-reading'))
  assert.equal(await s.api.localUnreadTotal(), 1)
})
