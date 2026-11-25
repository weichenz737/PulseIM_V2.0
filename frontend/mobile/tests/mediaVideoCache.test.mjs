import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const code = ts.transpile(fs.readFileSync(new URL('../src/composables/useMediaVideoPreview.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
})
function setup({ disk = new Map(), lookup } = {}) {
  const writes = []
  const exports = {}
  vm.runInNewContext(code, {
    exports, URL, window: { location: { origin: 'https://localhost' }, setTimeout },
    require(name) {
      if (name === 'vue') return { reactive: x => x }
      if (name === '@/api/file') return { resolveFileUrl: x => x, fileDownloadUrl: (id, variant) => `https://server/${id}/${variant}` }
      if (name === '@/utils/fileCache') return {
        getStableChatFileUrl: () => '',
        getCachedChatFile: lookup || (async (_, id, variant) => disk.get(`${id}:${variant}`) || ''),
        cacheChatFile: async (_, id, variant, source) => { writes.push({ id, variant, source }); const url = `blob:${id}:${variant}`; disk.set(`${id}:${variant}`, url); return url },
      }
      throw Error(name)
    },
  })
  return { ...exports, writes, disk }
}

test('first view streams immediately and caches only after its first frame', async () => {
  const p = setup()
  await p.openMediaVideoPreview('https://server/video/preview', { fileId: 'video' })
  assert.equal(p.mediaVideoPreviewState.src, 'https://server/video/preview')
  assert.equal(p.writes.length, 0)
  p.cacheViewedMediaVideo()
  await Promise.resolve()
  assert.equal(p.writes.length, 1)
  assert.equal(p.writes[0].variant, 'preview')
  assert.equal(p.mediaVideoPreviewState.src, 'https://server/video/preview', 'background cache must not restart playback')
  p.closeMediaVideoPreview()
  await p.openMediaVideoPreview('https://server/video/preview', { fileId: 'video' })
  assert.equal(p.mediaVideoPreviewState.src, 'blob:video:preview')
})

test('a fresh viewer restores disk cache and keeps preview and original separate', async () => {
  const disk = new Map([['video:preview', 'blob:from-disk']])
  const p = setup({ disk })
  await p.openMediaVideoPreview('https://server/video/preview', { fileId: 'video' })
  assert.equal(p.mediaVideoPreviewState.src, 'blob:from-disk')
  assert.equal(p.writes.length, 0)
  await p.openMediaVideoPreview('https://server/video/original', { fileId: 'video', variant: 'original' })
  assert.equal(p.mediaVideoPreviewState.src, 'https://server/video/original')
})

test('closing during disk lookup cannot reopen or replace the closed preview', async () => {
  let finish
  const p = setup({ lookup: () => new Promise(resolve => { finish = resolve }) })
  const opened = p.openMediaVideoPreview('https://server/video/preview', { fileId: 'video' })
  p.closeMediaVideoPreview()
  finish('blob:late')
  await opened
  assert.equal(p.mediaVideoPreviewState.visible, false)
  assert.equal(p.mediaVideoPreviewState.src, '')
})

test('normal reopen prefers a cached original over its compressed rendition', async()=>{
  const p=setup({disk:new Map([['video:preview','blob:compressed'],['video:original','blob:original']])})
  await p.openMediaVideoPreview('https://server/video/preview',{fileId:'video'})
  assert.equal(p.mediaVideoPreviewState.src,'blob:original')
  assert.equal(p.mediaVideoPreviewState.variant,'original')
  assert.equal(p.writes.length,0)
})
