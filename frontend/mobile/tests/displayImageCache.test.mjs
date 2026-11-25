import assert from 'node:assert/strict'
import { webcrypto } from 'node:crypto'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/utils/displayImageCache.ts', import.meta.url), 'utf8')
const code = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })

function launch(storage, server = 'server-a') {
  const exports = {}
  const cache = {
    match: async request => storage.get(request.url)?.clone(),
    put: async (request, response) => storage.set(request.url, response.clone()),
  }
  vm.runInNewContext(code, {
    exports, Request, Response, Blob, TextEncoder, crypto: webcrypto,
    require: name => {
      if (name === './binaryCache') return { openBinaryCache: async () => cache }
      if (name === '@/config/endpoints') return { SERVER_ORIGIN: server }
      throw Error(name)
    },
  })
  return exports.cachedDisplayImage
}

test('a QR poster is generated once across concurrent opens and process restarts', async () => {
  const storage = new Map()
  const cached = launch(storage)
  let draws = 0
  const draw = async () => ({ value: 'poster-' + ++draws })
  const args = ['owner', 'profile', '昵称一', draw]
  assert.deepEqual(await Promise.all([cached(...args), cached(...args)]), ['poster-1', 'poster-1'])
  assert.equal(await launch(storage)(...args), 'poster-1')
  assert.equal(await cached('owner', 'profile', '昵称二', draw), 'poster-2')
  assert.equal(await launch(storage)('owner', 'profile', '昵称二', draw), 'poster-2')
  assert.equal(await cached('another', 'profile', '昵称二', draw), 'poster-3')
  assert.equal(await launch(storage, 'server-b')('owner', 'profile', '昵称二', draw), 'poster-4')
})

test('a previous payment image completing late cannot replace a newer configuration', async () => {
  const storage = new Map()
  const cached = launch(storage)
  let start, finish
  const started = new Promise(resolve => { start = resolve })
  const previous = cached('owner', 'alipay', 'old', () => new Promise(resolve => { start(); finish = resolve }))
  await started
  const image = new Blob(['latest'], { type: 'image/png' })
  await cached('owner', 'alipay', 'new', async () => ({ value: image }))
  finish({ value: new Blob(['obsolete']) })
  await previous
  const restored = await launch(storage)('owner', 'alipay', 'new', () => assert.fail('downloaded twice'))
  assert.equal(restored.type, 'image/png')
  assert.equal(await restored.text(), 'latest')
})

test('temporary avatar fallbacks and failed downloads can be retried', async () => {
  const storage = new Map()
  const cached = launch(storage)
  const slot = ['owner', 'profile', 'same']
  assert.equal(await cached(...slot, async () => ({ value: 'fallback', temporary: true })), 'fallback')
  await assert.rejects(cached(...slot, async () => { throw new Error('unavailable') }))
  assert.equal(storage.size, 0)
  assert.equal(await cached(...slot, async () => ({ value: 'complete' })), 'complete')
})
