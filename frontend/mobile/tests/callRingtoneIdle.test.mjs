import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
function setup(native = true) {
  const listeners = new Map(); let contexts = 0, played = 0, sine = 0, nativeStops = 0
  const math = Object.create(Math); math.sin = value => { sine++; return Math.sin(value) }
  class AudioContext {
    state = 'suspended'; sampleRate = 44100
    constructor() { contexts++ }
    createBuffer() { return { copyToChannel() {} } }
    createBufferSource() { return { connect() {}, start() {} } }
    resume() { this.state = 'running'; return Promise.resolve() }
  }
  class Audio {
    style = {}; paused = true; muted = false; src = ''; volume = 1
    setAttribute() {} addEventListener() {} removeEventListener() {} load() {}
    getAttribute() { return this.src }
    play() { played++; this.paused = false; return Promise.resolve() }
    pause() { this.paused = true }
  }
  const window = { AudioContext, addEventListener: (name, fn) => listeners.set(name, fn), setTimeout: () => 0, clearTimeout() {} }
  const document = { visibilityState: 'visible', addEventListener: (name, fn) => listeners.set(name, fn), body: { appendChild() {} } }
  const exports = {}
  vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/utils/callRingtone.ts', import.meta.url), 'utf8'), { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, require: name => {
      if (name.includes('native/platform')) return { isNativeApp: native }
      if (name.includes('native/callAudio')) return { callAudio: { stopRingback: async () => nativeStops++ } }
      if (name.includes('native/incomingRingtone')) return { writeWavHeader() {} }
      return { currentLocalUser: () => 'test', fetchMyRingtone: async () => ({}), fetchPeerRingtone: async () => ({}) }
    },
    window, document, navigator: { userAgent: 'iPhone', vibrate() {} }, localStorage: { getItem: () => null }, Audio, Blob, URL: { createObjectURL: () => 'blob:local-ring' }, Math: math,
    setInterval: () => 0, clearInterval() {}, setTimeout: () => 0, clearTimeout() {}, console,
  })
  return { api: exports, listeners, counts: () => ({ contexts, played, sine, nativeStops }) }
}
test('native idle navigation never opens audio hardware or starts silent playback', () => {
  const s = setup()
  s.api.warmLocalCallRingtone(); s.api.bindCallRingtoneUnlock()
  const before = s.counts()
  for (let i = 0; i < 200; i++) for (const name of ['pointerdown', 'touchstart', 'keydown', 'click', 'visibilitychange']) s.listeners.get(name)?.()
  assert.equal(s.counts().contexts, 0)
  assert.equal(s.counts().played, 0)
  assert.equal(s.counts().sine, before.sine)
})
test('a prepared local ringtone is reused without synthesizing its samples again', () => {
  const s = setup(); s.api.warmLocalCallRingtone()
  const before = s.counts().sine
  assert.ok(before > 0)
  for (let i = 0; i < 100; i++) s.api.warmLocalCallRingtone()
  assert.equal(s.counts().sine, before)
})
test('explicit ringtone playback can still activate audio', async () => {
  const s = setup(); s.api.warmLocalCallRingtone()
  await s.api.startCallRingtone('__pulse_local_ringback_v5__', { vibrate: false })
  assert.ok(s.counts().contexts > 0)
})


test('ending a native call always stops its player even when the JS ringback flag was cleared',()=>{
  const s=setup();s.api.stopCallRingtone();s.api.stopCallRingtone()
  assert.equal(s.counts().nativeStops,2);assert.equal(s.counts().contexts,0);assert.equal(s.api.isCallRingtonePlaying(),false)
})
