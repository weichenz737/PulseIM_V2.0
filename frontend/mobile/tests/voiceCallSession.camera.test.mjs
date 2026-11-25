import assert from 'node:assert/strict'
import fs from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/im/voiceCallSession.ts', import.meta.url), 'utf8').replace(/^import .*\r?\n/gm, '')
const code = ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS })

class Track {
  constructor(kind, facing, deviceId) { Object.assign(this, { kind, enabled: true, readyState: 'live', facing, deviceId }) }
  getSettings() { return { facingMode: this.facing, deviceId: this.deviceId } }
  stop() { this.readyState = 'ended' }
}
class Stream {
  constructor(tracks = []) { this.tracks = tracks }
  getTracks() { return this.tracks }
  getVideoTracks() { return this.tracks.filter(t => t.kind === 'video') }
  getAudioTracks() { return this.tracks.filter(t => t.kind === 'audio') }
}
function setup(getUserMedia) {
  const context = { exports: {}, window: { addEventListener() {}, removeEventListener() {} }, navigator: { mediaDevices: { getUserMedia } }, MediaStream: Stream, clearTimeout }
  vm.runInNewContext(code, context)
  const previews = []
  const session = new context.exports.VoiceCallSession({ callId: 'test', role: 'caller', peer: { userId: 'peer' }, selfUserId: 'self', mediaType: 'video', hooks: { onLocalStream: s => previews.push(s) } })
  const audio = new Track('audio')
  const camera = new Track('video', 'user', 'front')
  const sender = { track: camera, async replaceTrack(track) { this.track = track } }
  session.localStream = new Stream([audio, camera])
  session.pc = { getSenders: () => [sender], close() {} }
  return { session, audio, camera, sender, previews }
}

test('switch releases the old camera, preserves microphone and rebinds preview', async () => {
  const back = new Track('video', 'environment', 'back')
  const state = setup(async constraints => {
    assert.equal(state.camera.readyState, 'ended')
    assert.equal(constraints.video.facingMode.exact, 'environment')
    assert.equal(constraints.video.frameRate.max, 30)
    assert.equal(constraints.audio, false)
    return new Stream([back])
  })
  state.camera.enabled = false
  state.audio.enabled = false
  const before = state.session.getLocalStream()
  assert.equal(await state.session.switchCamera(), true)
  assert.notEqual(state.session.getLocalStream(), before)
  assert.equal(state.session.cameraFacing, 'environment')
  assert.equal(state.sender.track, back)
  assert.equal(back.enabled, false)
  assert.equal(state.session.getLocalStream().getAudioTracks()[0], state.audio)
  assert.equal(state.audio.enabled, false)
  assert.equal(state.audio.readyState, 'live')
  assert.equal(state.previews.at(-1), state.session.getLocalStream())
})

test('wrong camera is rejected and the original camera is restored', async () => {
  const wrong = new Track('video', 'user', 'front')
  const restored = new Track('video', 'user', 'front')
  let attempts = 0
  const state = setup(async constraints => {
    if (++attempts === 1) return new Stream([wrong])
    assert.equal(constraints.video.deviceId.exact, 'front')
    return new Stream([restored])
  })
  assert.equal(await state.session.switchCamera(), false)
  assert.equal(attempts, 2)
  assert.equal(wrong.readyState, 'ended')
  assert.equal(state.session.cameraFacing, 'user')
  assert.equal(state.sender.track, restored)
  assert.equal(state.audio.readyState, 'live')
})

test('same device cannot report a successful camera switch', async () => {
  const wrong = new Track('video', 'environment', 'front')
  let attempts = 0
  const state = setup(async () => new Stream([++attempts === 1 ? wrong : new Track('video', 'user', 'front')]))
  assert.equal(await state.session.switchCamera(), false)
  assert.equal(wrong.readyState, 'ended')
  assert.equal(state.session.cameraFacing, 'user')
})

test('closing during camera acquisition stops late tracks without reviving the call', async () => {
  let finish
  const state = setup(() => new Promise(resolve => { finish = resolve }))
  const pending = state.session.switchCamera()
  assert.equal(await state.session.switchCamera(), false)
  state.session.close()
  const late = new Track('video', 'environment', 'back')
  finish(new Stream([late]))
  assert.equal(await pending, false)
  assert.equal(late.readyState, 'ended')
  assert.equal(state.audio.readyState, 'ended')
  assert.equal(state.session.getLocalStream(), null)
  assert.equal(state.previews.at(-1), null)
})
