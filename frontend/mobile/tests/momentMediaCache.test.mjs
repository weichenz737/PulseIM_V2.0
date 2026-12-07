import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const code = ts.transpile(fs.readFileSync(new URL('../src/utils/momentMedia.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
})
function setup() {
  const memory = new Map(), disk = new Map(), downloads = [], exports = {}
  vm.runInNewContext(code, { exports, window: { setTimeout }, Promise, require(name) {
    if (name === '@/api/file') return { fileDownloadUrl: (id, variant) => `/files/${id}/${variant}` }
    if (name === './fileCache') return {
      getStableChatFileUrl: (id, variant) => memory.get(`${id}:${variant}`) || '',
      getCachedChatFile: async (_kind, id, variant) => disk.get(`${id}:${variant}`) || '',
      markChatCacheInUse() {},
      cacheChatFile: async (_kind, id, variant) => {
        const key = `${id}:${variant}`; downloads.push(key)
        const url = 'blob:' + key; memory.set(key, url); disk.set(key, url); return url
      },
    }
    throw Error(name)
  } })
  return { ...exports, memory, disk, downloads }
}

test('a saved original serves a list cover without requesting another size', async () => {
  const e = setup(), loaded = []
  e.disk.set('photo:original', 'blob:local-original')
  assert.equal(await e.loadMomentMedia('photo', 'image', 'thumb', undefined, variant => loaded.push(variant)), 'blob:local-original')
  assert.equal(e.downloads.length, 0)
  assert.deepEqual(loaded, ['original'])
})

test('a saved preview also satisfies a thumbnail without a server request', async () => {
  const e = setup()
  e.disk.set('photo:preview', 'blob:local-preview')
  assert.equal(await e.loadMomentMedia('photo', 'image', 'thumb'), 'blob:local-preview')
  assert.equal(e.downloads.length, 0)
})

test('preview and original both survive losing all in-memory object URLs', async () => {
  const e = setup()
  await e.loadMomentMedia('photo', 'image', 'preview')
  await e.loadMomentMedia('photo', 'image', 'original')
  assert.deepEqual(e.downloads, ['photo:preview', 'photo:original'])
  e.memory.clear()
  assert.equal(await e.loadMomentMedia('photo', 'image', 'preview'), 'blob:photo:preview')
  assert.equal(await e.loadMomentMedia('photo', 'image', 'original'), 'blob:photo:original')
  assert.equal(e.downloads.length, 2)
})

test('an explicit original request is not satisfied by a lower-resolution cache entry', async () => {
  const e = setup()
  e.disk.set('photo:thumb', 'blob:thumbnail')
  assert.equal(await e.loadMomentMedia('photo', 'image', 'original'), 'blob:photo:original')
  assert.deepEqual(e.downloads, ['photo:original'])
})

test('a video file is never used as its image poster', async () => {
  const e = setup()
  e.disk.set('video:original', 'blob:video-bytes')
  assert.equal(await e.loadMomentMedia('video', 'video', 'thumb'), 'blob:video:thumb')
  assert.deepEqual(e.downloads, ['video:thumb'])
})
