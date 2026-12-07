import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import { parse } from '@vue/compiler-sfc'

function environment() {
  const scope = vue.effectScope(), requests = [], scrolls = []
  let fetchComments = async () => ({ list: [], hasMore: false, nextCursor: null, privateComments: false, commentCount: 0 })
  let fetch = async () => ({ list: [{ id: 'first' }], nextCursor: 'next', hasMore: true })
  const modules = {
    vue: { ...vue, onMounted() {}, onActivated() {}, onDeactivated() {} },
    'vue-router': { useRouter: () => ({}) },
    'vant': { showToast() {} },
    '@/stores/user': { useUserStore: () => ({ userId: 'user' }) },
    '@/api/shipments': { fetchShipments: cursor => { requests.push(cursor); return fetch(cursor) }, fetchShipmentComments: (_id, cursor) => fetchComments(cursor) },
  }
  const source = parse(fs.readFileSync(new URL('../src/views/ShipmentsView.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
  const exports = {}
  scope.run(() => vm.runInNewContext(ts.transpile(source + '\nexport { feedPage, posts, loading, failed, refreshing, atTop, load, onFeedScroll, syncScrollPosition, returnToTop, openComments, loadComments, comments, commentsCursor }', {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), { exports, require: name => modules[name] || {}, window: { matchMedia: () => ({ matches: false }) } }))
  const page = { scrollTop: 0, scrollHeight: 2000, clientHeight: 700, scrollTo: options => { scrolls.push(options); page.scrollTop = options.top } }
  exports.feedPage.value = page
  return { api: exports, page, requests, scrolls, fetch: fn => { fetch = fn }, fetchComments: fn => { fetchComments = fn }, close: () => scope.stop() }
}
const settle = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

test('approaching the bottom appends exactly one page, while backscroll does not load', async () => {
  const e = environment()
  try {
    await e.api.load(true)
    e.page.scrollTop = 500; e.api.onFeedScroll(); assert.equal(e.requests.length, 1)
    let finish
    e.fetch(() => new Promise(resolve => { finish = resolve }))
    e.page.scrollTop = 1100; e.api.onFeedScroll()
    e.page.scrollTop = 1150; e.api.onFeedScroll()
    assert.equal(e.requests.length, 2); assert.equal(e.requests[1], 'next')
    finish({ list: [{ id: 'second' }], nextCursor: 'last', hasMore: true }); await settle()
    assert.equal(e.api.posts.value.length, 2)
    e.page.scrollTop = 1080; e.api.onFeedScroll()
    assert.equal(e.requests.length, 2); assert.equal(e.api.atTop.value, false)
    e.page.scrollTop = 0; e.api.onFeedScroll(); assert.equal(e.api.atTop.value, true)
  } finally { e.close() }
})
test('failed pagination waits for a retry and an exhausted list stops loading', async () => {
  const e = environment()
  try {
    await e.api.load(true)
    e.fetch(async () => { throw Error('offline') })
    e.page.scrollTop = 1100; e.api.onFeedScroll(); await settle()
    e.page.scrollTop = 1150; e.api.onFeedScroll(); assert.equal(e.requests.length, 2)
    assert.equal(e.api.posts.value.length, 1)
    e.fetch(async cursor => { assert.equal(cursor, 'next'); return { list: [{ id: 'last' }], nextCursor: null, hasMore: false } })
    await e.api.load(); e.page.scrollTop = 1200; e.api.onFeedScroll()
    assert.equal(e.requests.length, 3); assert.equal(e.api.posts.value.length, 2)
  } finally { e.close() }
})
test('pull refresh preserves visible data on failure and replaces it on success', async () => {
  const e = environment()
  try {
    await e.api.load(true); e.page.scrollTop = 0; e.api.syncScrollPosition()
    e.fetch(async () => { throw Error('offline') }); await e.api.load(true)
    assert.equal(e.page.scrollTop, 0); assert.equal(e.api.posts.value.length, 1)
    e.fetch(async cursor => { assert.equal(cursor, undefined); return { list: [{ id: 'fresh' }], nextCursor: 'new', hasMore: true } })
    await e.api.load(true)
    assert.equal(e.api.posts.value[0].id, 'fresh'); assert.equal(e.page.scrollTop, 0)
    assert.equal(e.api.refreshing.value, false)
    e.page.scrollTop = 1100; e.api.returnToTop(); assert.equal(e.page.scrollTop, 0); assert.equal(e.scrolls.at(-1).behavior, 'smooth')
  } finally { e.close() }
})

test('a privacy change discards cached public comments and reloads the owner page from the start', async () => {
  const e = environment(), cursors = []
  try {
    await e.api.load(true)
    const post = e.api.posts.value[0]; post.privateComments = false
    e.fetchComments(async cursor => { cursors.push(cursor); return { list: [{ id: '1', userId: 'other' }], hasMore: true, nextCursor: '1', privateComments: false, commentCount: 3 } })
    e.api.openComments(post); await settle()
    assert.equal(e.api.comments.value[0].userId, 'other')
    e.fetchComments(async cursor => { cursors.push(cursor); return { list: cursor ? [{ id: '3', userId: 'user' }] : [{ id: '2', userId: 'user' }, { id: '3', userId: 'user' }], hasMore: false, nextCursor: null, privateComments: true, commentCount: 2 } })
    await e.api.loadComments(); await settle()
    assert.equal(post.privateComments, true); assert.equal(post.commentCount, 2)
    assert.deepEqual(cursors, [undefined, '1', undefined])
    assert.deepEqual(Array.from(e.api.comments.value, c => c.id), ['2', '3'])
    assert.ok(e.api.comments.value.every(c => c.userId === 'user'))
  } finally { e.close() }
})
