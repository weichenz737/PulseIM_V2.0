import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import { webcrypto } from 'node:crypto'
import ts from 'typescript'

const code = ts.transpile(fs.readFileSync(new URL('../src/utils/fileCache.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
})
function setup({ downloadBlob } = {}) {
  const storage = new Map([['pulse_user_profile', JSON.stringify({ userId: 'sender' })]])
  const files = new Map()
  let downloads = 0
  const cache = {
    async match(request) { return files.get(request.url)?.clone() },
    async put(request, response) { files.set(request.url, response.clone()) },
    async delete(request) { return files.delete(request.url) },
    async keys() { return [...files.keys()].map(url => new Request(url)) },
  }
  const window = Object.assign(new EventTarget(), { location: { origin: 'https://localhost' } })
  const exports = {}
  vm.runInNewContext(code, {
    exports, window, console, Blob, Request, Response, URL, CustomEvent, crypto: webcrypto,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value), removeItem: key => storage.delete(key) },
    caches: { open: async () => cache, delete: async () => false },
    require(name) {
      if (name === './binaryCache') return { openBinaryCache: async () => cache }
      if (name === '@/api/http') return { refreshTokenIfNeeded: async () => 'test-token' }
      if (name.includes('resumableDownload')) return {
        fetchResumableBlob: async () => { downloads++; return downloadBlob || new Blob(['remote'], { type: 'video/mp4' }) },
        clearResumableDownloadParts: async () => {}, getResumableDownloadUsage: async () => ({ total: 0 }),
      }
      throw Error(name)
    },
  })
  return { ...exports, rawCache: cache, downloads: () => downloads }
}

test('a sent video is available immediately and never downloaded to reopen it', async () => {
  const cache = setup()
  const store = cache.storeChatFileBlob('video', 'sent-video', 'original', new Blob(['local-video'], { type: 'video/mp4' }))
  const immediate = cache.getStableChatFileUrl('sent-video', 'original')
  assert(immediate.startsWith('blob:'))
  assert.equal(await store, immediate)
  assert.equal(await cache.cacheChatFile('video', 'sent-video', 'original', 'https://example.test/video'), immediate)
  assert.equal(cache.downloads(), 0)
  const index = await cache.listChatCacheIndex()
  assert.equal(index[0].cacheType, 'ORIGINAL_VIDEO')
  assert.equal(index[0].fileSize, 11)
})

test('PDF renderer bytes are reused without another HTTP download', async () => {
  const cache = setup()
  const original = await cache.storeChatFileBlob('file', 'pdf', 'original', new Blob(['%PDF-local'], { type: 'application/pdf' }))
  assert.equal(await cache.getCachedChatFile('file', 'pdf', 'original'), original)
  assert.equal(cache.downloads(), 0)
  await cache.clearCachedChatFile('pdf', 'file')
  assert.equal(cache.getStableChatFileUrl('pdf', 'original'), '')
  assert.equal(await cache.getCachedChatFile('file', 'pdf', 'original'), '')
})

test('parallel stores preserve both cache index entries', async () => {
  const cache = setup()
  await Promise.all([
    cache.storeChatFileBlob('video', 'one', 'original', new Blob(['1'])),
    cache.storeChatFileBlob('file', 'two', 'preview', new Blob(['2'])),
  ])
  assert.deepEqual(Array.from(await cache.listChatCacheIndex(), x => x.fileId).sort(), ['one', 'two'])
})

test('repeated video-ready events share one background download', async () => {
  const cache = setup()
  const first = cache.cacheChatFile('video', 'received', 'preview', 'https://example.test/video')
  const second = cache.cacheChatFile('video', 'received', 'preview', 'https://example.test/video')
  assert.equal(first, second)
  await Promise.all([first, second])
  assert.equal(cache.downloads(), 1)
  assert((await cache.getCachedChatFile('video', 'received', 'preview')).startsWith('blob:'))
})


test('media business errors are never cached as a poster or playable video', async () => {
  const error = new Blob(['{"code":400,"message":"processing"}'], { type: 'application/json' })
  const cache = setup({ downloadBlob: error })
  await assert.rejects(cache.cacheChatFile('video', 'pending', 'thumb', 'https://example.test/thumb'))
  assert.equal(cache.getStableChatFileUrl('pending', 'thumb'), '')
  assert.equal((await cache.rawCache.keys()).length, 0)
  await assert.rejects(cache.storeChatFileBlob('image', 'image', 'preview', error))
  // A real JSON document is still a valid file attachment.
  assert.ok((await cache.storeChatFileBlob('file', 'document', 'original', error)).startsWith('blob:'))
})

test('an old JSON poster cache entry is evicted and can download again', async () => {
  const cache = setup({ downloadBlob: new Blob(['jpeg'], { type: 'image/jpeg' }) })
  const old = await cache.storeChatFileBlob('video', 'poster', 'thumb', new Blob(['jpeg'], { type: 'image/jpeg' }))
  const [request] = await cache.rawCache.keys()
  await cache.rawCache.put(request, new Response('{"code":400}', { headers: { 'Content-Type': 'application/json' } }))
  assert.equal(await cache.getCachedChatFile('video', 'poster', 'thumb'), '')
  assert.equal(cache.getStableChatFileUrl('poster', 'thumb'), '')
  const fresh = await cache.cacheChatFile('video', 'poster', 'thumb', 'https://example.test/thumb')
  assert.notEqual(fresh, old)
  assert.equal(cache.downloads(), 1)
})
