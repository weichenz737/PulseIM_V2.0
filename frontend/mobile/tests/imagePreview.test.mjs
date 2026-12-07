import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { reactive, shallowReactive, watch, nextTick } from 'vue'

const source = fs.readFileSync(new URL('../src/utils/imagePreview.ts', import.meta.url), 'utf8')
function environment() {
  const cached = new Map()
  let downloads = 0
  const pending = new Map()
  const exports = {}
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, URL, Promise, window: { location: { origin: 'https://localhost' } },
    require(name) {
      if (name === 'vue') return { reactive, shallowReactive, watch }
      if (name === '@/api/file') return {
        extractChatFileId: url => url.match(/files\/([^/]+)\/download/)?.[1] || '',
        resolveFileUrl: url => url,
      }
      if (name.includes('resumableDownload')) return { fetchBinaryResponse: async () => { throw Error('unexpected public request') } }
      if (name === './fileCache') return {
        getStableChatFileUrl: id => cached.get(id) || '',
        getCachedChatFile: async (_kind, id) => cached.get(id) || '',
        cacheChatFile: async (_kind, id) => {
          downloads++
          return new Promise(resolve => pending.set(id, () => { cached.set(id, 'blob:' + id); resolve('blob:' + id) }))
        },
        storeChatFileBlob: async () => { throw Error('unexpected public cache') },
      }
      throw Error(name)
    },
  })
  return { ...exports, cached, pending, downloads: () => downloads }
}
const settle = async () => { for (let i = 0; i < 16; i++) await Promise.resolve() }
const image = id => 'https://test/api/v1/files/' + id + '/download?variant=preview'

test('preview opens immediately, resolves current/neighbor images, and reopening reuses the cache', async () => {
  const env = environment()
  const session = env.showImagePreview([image('one'), image('two')])
  assert.equal(env.imagePreviewState.session, session)
  await settle()
  assert.equal(env.downloads(), 2)
  env.pending.get('one')()
  env.pending.get('two')()
  await settle()
  assert.deepEqual(Array.from(session.images), ['blob:one', 'blob:two'])
  await session.close()
  env.showImagePreview([image('one')])
  await settle()
  assert.equal(env.downloads(), 2)
})

test('close guards, callbacks, and overlapping sessions cannot close the new preview', async () => {
  const env = environment()
  let allowed = false, closed = 0
  const first = env.showImagePreview({ images: [image('one')], beforeClose: () => allowed, onClose: () => closed++ })
  await first.close()
  assert.equal(env.imagePreviewState.session, first)
  allowed = true
  await first.close()
  assert.equal(closed, 1)
  const old = env.showImagePreview([image('two')])
  const current = env.showImagePreview([image('three')])
  old.finish()
  assert.equal(env.imagePreviewState.session, current)
  assert.equal(env.closeImagePreview(), true)
  assert.equal(env.imagePreviewState.session, null)
})

test('progressive source updates and close during a download do not restore stale images', async () => {
  const env = environment()
  const images = reactive([''])
  const session = env.showImagePreview({ images })
  images[0] = image('one')
  await nextTick()
  await settle()
  assert(env.pending.has('one'))
  await session.close()
  env.pending.get('one')()
  await settle()
  assert.equal(session.images[0], '', 'a protected server URL is never rendered before its cache is ready')
  assert.equal(env.imagePreviewState.session, null)
})


test('no server URL is assigned to an image while an on-disk lookup is pending', async () => {
  const env = environment()
  const session = env.showImagePreview({ images: [image('private')], prefetchAdjacent: false })
  assert.equal(session.images[0], '')
  await settle()
  assert.equal(session.images[0], '')
  env.pending.get('private')()
  await settle()
  assert.equal(session.images[0], 'blob:private')
  session.finish()
})

test('opening one original does not prefetch neighboring originals when disabled', async () => {
  const env = environment()
  const session = env.showImagePreview({ images: [image('one'), image('two'), image('three')], prefetchAdjacent: false })
  await settle()
  assert.equal(env.downloads(), 1)
  assert.equal(env.pending.has('two'), false)
  env.pending.get('one')()
  await settle()
  session.change(1)
  await settle()
  assert.equal(env.downloads(), 2)
  assert.equal(env.pending.has('three'), false)
  env.pending.get('two')()
  await settle()
  session.finish()
  const again = env.showImagePreview({ images: [image('one'), image('two')], prefetchAdjacent: false })
  await settle()
  assert.equal(env.downloads(), 2)
  again.finish()
})
