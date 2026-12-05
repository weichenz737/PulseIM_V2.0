import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { parse } from '@vue/compiler-sfc'

const source = parse(fs.readFileSync(new URL('../src/views/ChatView.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
const ast = ts.createSourceFile('ChatView.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node))
const code = name => ts.transpile(functions.find(node => node.name?.text === name).getText(ast))
const flush = async () => { for (let i = 0; i < 8; i++) await Promise.resolve() }

function environment(acquire, play = async () => {}) {
  const frames = [], calls = [], tracks = [{ stop() { calls.push('stop-track') }, getSettings: () => ({ width: 720, height: 1280 }) }]
  const stream = { getTracks: () => tracks, getVideoTracks: () => tracks }
  const preview = { srcObject: null, readyState: 2, play, muted: false, playsInline: false }
  const context = {
    canChat: { value: true }, chatBlockTip: { value: '' }, navigator: { mediaDevices: { getUserMedia() {} } },
    captureMode: { value: 'photo' }, showVideoCapture: { value: false }, videoCaptureSession: 0,
    capturePreviewReady: { value: false }, videoCaptureFacing: { value: 'environment' },
    videoCaptureInfo: { value: '' }, videoCapturePreviewRef: { value: preview },
    videoCaptureStream: null, HTMLMediaElement: { HAVE_CURRENT_DATA: 2 },
    clearCaptureReview() {}, stopVideoCaptureStream() { context.videoCaptureSession++; context.capturePreviewReady.value = false },
    nextTick: async () => {}, requestAnimationFrame: fn => frames.push(fn),
    openBalancedCameraStream: async () => { calls.push('acquire'); return acquire ? acquire(stream) : stream },
    bitrateForResolution: () => 2500000, showToast: message => calls.push(message),
  }
  vm.createContext(context)
  vm.runInContext(code('openHdCapture'), context)
  return { context, frames, calls, stream, preview, async paint() {
    await flush(); frames.shift()?.(); await flush(); frames.shift()?.(); await flush()
  } }
}

test('capture surface is shown and painted before camera acquisition starts', async () => {
  const env = environment()
  const opening = env.context.openHdCapture('photo')
  assert.equal(env.context.showVideoCapture.value, true)
  await flush()
  assert.deepEqual(env.calls, [])
  env.frames.shift()()
  await flush()
  assert.deepEqual(env.calls, [], 'camera must not start in the first paint callback')
  env.frames.shift()()
  await opening
  assert.deepEqual(env.calls, ['acquire'])
  assert.equal(env.preview.srcObject, env.stream)
  assert.equal(env.context.capturePreviewReady.value, true)
})

test('closing before the surface paints never activates the camera', async () => {
  const env = environment()
  const opening = env.context.openHdCapture('photo')
  env.context.showVideoCapture.value = false
  env.context.videoCaptureSession++
  await env.paint()
  await opening
  assert.deepEqual(env.calls, [])
})

test('closing during camera acquisition stops late tracks instead of attaching them', async () => {
  let finish
  const env = environment(stream => new Promise(resolve => { finish = () => resolve(stream) }))
  const opening = env.context.openHdCapture('photo')
  await env.paint()
  env.context.showVideoCapture.value = false
  env.context.videoCaptureSession++
  finish()
  await opening
  assert.deepEqual(env.calls, ['acquire', 'stop-track'])
  assert.equal(env.preview.srcObject, null)
})

test('an old play promise cannot mark a replacement camera session ready', async () => {
  let finishPlay
  const env = environment(null, () => new Promise(resolve => { finishPlay = resolve }))
  const opening = env.context.openHdCapture('photo')
  await env.paint()
  env.context.videoCaptureSession++
  env.context.capturePreviewReady.value = false
  finishPlay()
  await opening
  assert.equal(env.context.capturePreviewReady.value, false)
})

test('resetting an unused preview does not reload the media element', () => {
  const context = {
    videoCaptureSession: 0, capturePreviewReady: { value: false }, videoCaptureTimer: null,
    videoCaptureRecorder: null, videoCaptureStream: null,
    videoCapturePreviewRef: { value: { srcObject: null, hasAttribute: () => false,
      pause: () => assert.fail('unused preview must not pause'), load: () => assert.fail('unused preview must not reload') } },
    videoCapturing: { value: false }, photoCapturing: { value: false }, videoCaptureSeconds: { value: 0 },
    videoCaptureChunks: [], videoCaptureInfo: { value: '' },
  }
  vm.createContext(context)
  vm.runInContext(code('stopVideoCaptureStream'), context)
  context.stopVideoCaptureStream()
  assert.equal(context.videoCaptureSession, 1)
})
