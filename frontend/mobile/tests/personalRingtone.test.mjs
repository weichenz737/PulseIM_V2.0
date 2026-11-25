import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = ts.transpile(fs.readFileSync(new URL('../src/utils/callRingtone.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
})
function setup() {
  let user = 'first'
  const memory = new Map()
  const written = []
  const state = id => ({ enabled: true, id, url: 'tone-' + id })
  const api = { fetchMyRingtone: async () => state(1), setMyRingtone: async id => { written.push(id); return state(id) } }
  const media = { prepareDeviceRingtone: async url => 'file-' + url }
  const ctx = { exports: {}, require(name) {
    if (name.includes('native/incomingRingtone')) return media
    if (name.includes('native/platform')) return { isNativeApp: true }
    if (name.includes('localMessages/repository')) return { currentLocalUser: () => user }
    if (name.includes('config/endpoints')) return { SERVER_ORIGIN: 'server' }
    if (name.includes('api/callRingtone')) return api
    if (name.includes('native/callAudio')) return {}
    throw Error(name)
  }, localStorage: { getItem: k => memory.get(k), setItem: (k,v) => memory.set(k,v) }, console, setTimeout, clearTimeout }
  vm.runInNewContext(source, ctx)
  return { store: ctx.exports, api, media, state, written, switchTo: value => { user = value } }
}
test('the recipient selection survives failed refreshes and is isolated from other accounts', async () => {
  const s = setup()
  await s.store.choosePersonalRingtone(s.state(2))
  s.api.fetchMyRingtone = async () => { throw Error('offline') }
  await assert.rejects(s.store.loadPersonalRingtone())
  assert.equal(await s.store.incomingRingtoneKey(), 'file-tone-2')
  s.switchTo('other')
  assert.equal(await s.store.incomingRingtoneKey(), '')
  s.switchTo('first')
  assert.equal(await s.store.incomingRingtoneKey(), 'file-tone-2')
})
test('a slow refresh cannot restore the old tone after a new choice was saved', async () => {
  const s = setup()
  let finish
  s.api.fetchMyRingtone = () => new Promise(resolve => { finish = resolve })
  const loading = s.store.loadPersonalRingtone()
  await s.store.choosePersonalRingtone(s.state(2))
  finish(s.state(1))
  await loading
  assert.equal(await s.store.incomingRingtoneKey(), 'file-tone-2')
})
test('a failed download leaves the existing sound and server choice intact', async () => {
  const s = setup()
  await s.store.loadPersonalRingtone()
  s.media.prepareDeviceRingtone = async () => { throw Error('download failed') }
  await assert.rejects(s.store.choosePersonalRingtone(s.state(2)))
  assert.deepEqual(s.written, [])
  assert.equal(await s.store.incomingRingtoneKey(), 'file-tone-1')
})
