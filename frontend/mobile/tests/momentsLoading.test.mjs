import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import { parse } from '@vue/compiler-sfc'
const read = p => fs.readFileSync(new URL(p, import.meta.url), 'utf8')
function load(source, modules, globals = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, console, setTimeout, clearTimeout, Event, Error, ...globals, require: name => modules[name] || {},
  })
  return exports
}
const item = (id = 'one') => ({ id, userId: 'friend', images: ['/file/' + id], originalImages: [], mediaTypes: ['image'], mediaFileIds: [id], comments: [] })
const settle = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); await vue.nextTick() }
function environment() {
  const hooks = {}, timers = new Map(), stable = new Map(), pending = new Map(), scope = vue.effectScope()
  const user = vue.reactive({ userId: 'user-one' }), discover = vue.reactive({ momentsCount: 0, clearMomentsBadge() { this.momentsCount = 0 }, async refreshInteractions() {} })
  const window = new EventTarget(), requests = [], downloads = [], toasts = []
  let fetch = async () => [item()], timerId = 0
  const refresh = load(read('../src/utils/pageRefresh.ts'), {}, {
    setTimeout(fn) { timers.set(++timerId, fn); return timerId }, clearTimeout(id) { timers.delete(id) },
  })
  const files = {
    getStableChatFileUrl: (id, variant) => stable.get(id + ':' + variant) || '', markChatCacheInUse() {},
    getCachedChatFile: async (_kind, id, variant) => stable.get(id + ':' + variant) || '',
    cacheChatFile: async (_kind, id, variant) => {
      const key = id + ':' + variant
      if (stable.has(key)) return stable.get(key)
      if (!pending.has(key)) {
        downloads.push(key)
        let resolve
        const task = new Promise(finish => { resolve = finish })
        pending.set(key, { task, finish(url) { stable.set(key, url); resolve(url) } })
      }
      return pending.get(key).task
    },
  }
  const media = load(read('../src/utils/momentMedia.ts'), { '@/api/file': { fileDownloadUrl: id => '/file/' + id }, './fileCache': files }, { window })
  const api = { async fetchMomentsPage(cursor) { requests.push({userId:user.userId,cursor}); const result=await fetch(cursor);return Array.isArray(result)?{list:result,nextCursor:null,hasMore:false}:result }, async markMomentsSeen() {} }
  const source = parse(read('../src/views/MomentsView.vue')).descriptor.scriptSetup.content + '\nexport { moments, loading, localMediaUrls, mediaKey, mediaSrc, warmMomentMedia, readyMedia, onMediaLoad, onMediaError, loadMoments, onPullRefresh, loadMoreMoments, loadingMore, hasMore, nextCursor, moreError, momentsPage, atTop, onFeedScroll }'
  const page = scope.run(() => load(source, {
    vue: { ...vue, onMounted: fn => hooks.mounted = fn, onActivated: fn => hooks.activated = fn, onDeactivated: fn => hooks.deactivated = fn, onUnmounted: fn => hooks.unmounted = fn },
    'vue-router': { useRouter: () => ({}), useRoute: () => ({ query: {} }) }, pinia: { storeToRefs: () => ({}) }, vant: { showToast: x => toasts.push(x) },
    '@/api/moments': api, '@/stores/user': { useUserStore: () => user }, '@/stores/discover': { useDiscoverStore: () => discover },
    '@/utils/momentMedia': media, '@/utils/pageRefresh': refresh, '@/utils/momentsUpdates': { MOMENTS_CHANGED_EVENT: 'pulse:moments-changed' }, '@/api/file': { fileDownloadUrl: id => '/file/' + id },
  }, { window, defineProps: () => ({}) }))
  return { page, hooks, user, discover, stable, requests, downloads, toasts, fetch(fn) { fetch = fn },
    async mount() { hooks.mounted(); hooks.activated(); await settle() },
    async flush() { const jobs = [...timers.values()]; timers.clear(); for (const job of jobs) await job(); await settle() },
    changed() { window.dispatchEvent(new Event('pulse:moments-changed')) },
    async image(id, url = 'blob:' + id) { pending.get(id + ':preview').finish(url); await settle() }, close() { hooks.unmounted(); scope.stop() },
  }
}
test('returning preserves the feed and loaded media without fetching either again', async () => {
  const e = environment(); await e.mount(); await e.image('one')
  const row = e.page.moments.value[0], src = e.page.mediaSrc(row, 0)
  e.page.onMediaLoad(row, 0, { target: { getAttribute: () => src } })
  e.hooks.deactivated(); e.hooks.activated(); await e.flush()
  assert.equal(e.requests.length, 1); assert.equal(e.downloads.length, 1)
  assert.equal(e.page.moments.value[0], row); assert.equal(e.page.mediaSrc(row, 0), src)
  assert.equal(e.page.readyMedia.value[e.page.mediaKey(row, 0)], src); e.close()
})
test('cached URLs paint synchronously and evicted media is restored', async () => {
  const e = environment(); e.stable.set('one:preview', 'blob:already-cached')
  assert.equal(e.page.mediaSrc(item(), 0), 'blob:already-cached'); await e.mount(); assert.equal(e.downloads.length, 0)
  e.hooks.deactivated(); e.stable.clear(); e.hooks.activated(); await settle()
  assert.equal(e.page.mediaSrc(item(), 0), ''); assert.equal(e.downloads.length, 1)
  await e.image('one', 'blob:restored'); assert.equal(e.page.mediaSrc(item(), 0), 'blob:restored')
  assert.equal(e.requests.length, 1); e.close()
})
test('hidden changes coalesce and refresh in place while unchanged returns do no work', async () => {
  const e = environment(); await e.mount(); await e.image('one'); e.hooks.deactivated()
  for (let i = 0; i < 20; i++) e.changed()
  assert.equal(e.requests.length, 1)
  let finish; e.fetch(() => new Promise(resolve => finish = resolve)); e.hooks.activated(); const update = e.flush(); await settle()
  assert.equal(e.requests.length, 2); assert.equal(e.page.loading.value, false); assert.equal(e.page.moments.value[0].id, 'one')
  finish([item('two'), item()]); await update; assert.equal(e.page.moments.value.length, 2)
  e.hooks.deactivated(); e.hooks.activated(); await e.flush(); assert.equal(e.requests.length, 2)
  e.changed(); await e.flush(); assert.equal(e.requests.length, 2, 'visible actions already update locally'); e.close()
})
test('refresh failure preserves the visible feed and pull refresh still fetches new data', async () => {
  const e = environment(); await e.mount(); e.fetch(async () => { throw Error('offline') })
  e.hooks.deactivated(); e.changed(); e.hooks.activated(); await e.flush()
  assert.equal(e.page.moments.value[0].id, 'one'); assert.equal(e.page.loading.value, false)
  e.fetch(async () => [item('two')]); await e.page.onPullRefresh(); await settle()
  assert.equal(e.requests.length, 3); assert.equal(e.page.moments.value[0].id, 'two'); e.close()
})
test('new moment badge refreshes without showing the loading screen again', async () => {
  const e = environment(); await e.mount(); e.discover.momentsCount = 1; await settle(); await e.flush()
  assert.equal(e.requests.length, 2); assert.equal(e.page.loading.value, false); e.close()
})
test('account switches discard pending feed and media results from the previous account', async () => {
  const e = environment(); await e.mount()
  let finishOld; e.fetch(() => new Promise(resolve => finishOld = resolve)); const old = e.page.loadMoments()
  e.hooks.deactivated(); e.user.userId = 'user-two'; await settle(); await e.image('one')
  assert.equal(Object.keys(e.page.localMediaUrls.value).length, 0)
  finishOld([item('old-account')]); await old; assert.equal(e.page.moments.value.length, 0)
  e.fetch(async () => [item('new-account')]); e.hooks.activated(); await e.flush()
  assert.equal(e.page.moments.value[0].id, 'new-account'); e.close()
})

test('removed posts release presentation state and image failure restores the placeholder', async () => {
  const e = environment(); await e.mount(); await e.image('one')
  const row = e.page.moments.value[0], key = e.page.mediaKey(row, 0)
  e.page.onMediaLoad(row, 0, { target: { getAttribute: () => 'blob:one' } }); assert.equal(e.page.readyMedia.value[key], 'blob:one')
  e.page.onMediaError(row, 0, { target: { getAttribute: () => 'blob:one' } }); assert.equal(e.page.readyMedia.value[key], undefined)
  e.fetch(async () => [item('two')]); await e.page.onPullRefresh(); await settle()
  assert.equal(e.page.localMediaUrls.value[key], undefined); assert.equal(e.page.readyMedia.value[key], undefined); e.close()
})

test('the feed requests one page at a time and coalesces repeated bottom events', async () => {
  const e=environment(),rows=Array.from({length:10},(_,i)=>item(String(i)))
  e.fetch(async()=>({list:rows,nextCursor:'page-two',hasMore:true}));await e.mount()
  assert.equal(e.page.moments.value.length,10);assert.equal(e.requests.length,1);assert.equal(e.downloads.length,10)
  let finish;e.fetch(cursor=>{assert.equal(cursor,'page-two');return new Promise(resolve=>finish=resolve)})
  const task=e.page.loadMoreMoments();await e.page.loadMoreMoments();assert.equal(e.requests.length,2)
  assert.equal(e.page.loading.value,false);assert.equal(e.page.loadingMore.value,true)
  finish({list:[rows[9],...Array.from({length:9},(_,i)=>item(String(i+10)))],nextCursor:'page-three',hasMore:true});await task;await settle()
  assert.equal(e.page.moments.value.length,19);assert.equal(new Set(e.page.moments.value.map(x=>x.id)).size,19)
  e.fetch(async()=>({list:[item('last')],nextCursor:null,hasMore:false}));await e.page.loadMoreMoments();await e.page.loadMoreMoments()
  assert.equal(e.requests.length,3);assert.equal(e.page.moments.value.length,20);assert.equal(e.page.hasMore.value,false);e.close()
})
test('failed pages retain their cursor for retry and refresh invalidates an in-flight append',async()=>{
  const e=environment();e.fetch(async()=>({list:[item()],nextCursor:'next',hasMore:true}));await e.mount()
  e.fetch(async()=>{throw Error('offline')});await e.page.loadMoreMoments()
  assert.equal(e.page.nextCursor.value,'next');assert.equal(e.page.moments.value.length,1);assert.equal(e.page.moreError.value,'offline')
  let finish;e.fetch(()=>new Promise(resolve=>finish=resolve));const append=e.page.loadMoreMoments()
  e.fetch(async()=>({list:[item('fresh')],nextCursor:null,hasMore:false}));await e.page.onPullRefresh()
  finish({list:[item('stale')],nextCursor:'stale-next',hasMore:true});await append
  assert.deepEqual(Array.from(e.page.moments.value,x=>x.id),['fresh']);assert.equal(e.page.loadingMore.value,false);e.close()
})
test('only the real top permits pull refresh and backscroll never starts an append',async()=>{
  const e=environment();e.fetch(async()=>({list:[item()],nextCursor:'next',hasMore:true}));await e.mount()
  const page={scrollTop:1000,scrollHeight:5000,clientHeight:700};e.page.momentsPage.value=page;e.page.onFeedScroll({currentTarget:page})
  assert.equal(e.page.atTop.value,false);page.scrollTop=950;e.page.onFeedScroll({currentTarget:page});assert.equal(e.requests.length,1)
  page.scrollTop=0;e.page.onFeedScroll({currentTarget:page});assert.equal(e.page.atTop.value,true);e.close()
})
