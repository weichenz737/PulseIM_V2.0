import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { parse } from '@vue/compiler-sfc'

const source = fs.readFileSync(new URL('../src/utils/chatBottomScroll.ts', import.meta.url), 'utf8')
const exports = {}
vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), { exports })

function setup() {
  let time = 0, id = 0, enabled = true, reduced = false, top = 400
  const frames = new Map(), positions = []
  const port = {
    scrollHeight: 1000, clientHeight: 500,
    get scrollTop() { return top },
    set scrollTop(value) { top = Math.max(0, Math.min(value, this.scrollHeight - this.clientHeight)); positions.push(top) },
  }
  let currentPort = port
  const scroll = exports.createChatBottomScroll({
    element: () => currentPort, enabled: () => enabled, reducedMotion: () => reduced,
    now: () => time,
    requestFrame: callback => { frames.set(++id, callback); return id },
    cancelFrame: frame => frames.delete(frame),
  })
  const tick = (ms = 16) => {
    time += ms
    const pending = [...frames.values()]; frames.clear()
    pending.forEach(callback => callback(time))
  }
  const finish = () => { for (let i = 0; frames.size && i < 100; i++) tick(); assert.equal(frames.size, 0) }
  return { scroll, port, frames, positions, tick, finish,
    enabled: value => { enabled = value }, reduced: value => { reduced = value }, replace: value => { currentPort = value } }
}

test('new messages move across multiple frames and finish exactly at the bottom', () => {
  const e = setup()
  e.scroll.scroll()
  assert.equal(e.port.scrollTop, 400, 'starting an animation must not jump')
  e.tick()
  assert.ok(e.port.scrollTop > 400 && e.port.scrollTop < 500)
  e.finish()
  assert.equal(e.port.scrollTop, 500)
  assert.ok(e.positions.length > 5)
  assert.ok(e.positions.every((value, index) => !index || value >= e.positions[index - 1]))
  assert.equal(e.scroll.active, false)
})

test('DOM, acknowledgement and keyboard compensation share the message animation', () => {
  const e = setup()
  e.scroll.scroll(); e.tick()
  const painted = e.port.scrollTop
  for (let i = 0; i < 20; i++) { e.scroll.scroll(); e.scroll.scroll(false) }
  assert.equal(e.port.scrollTop, painted, 'layout callbacks must not snap to the destination')
  assert.equal(e.frames.size, 1)
  e.finish()
  assert.equal(e.port.scrollTop, 500)
})

test('bursts and late media height changes retarget from the visible position', () => {
  const e = setup()
  e.scroll.scroll(); e.tick(80)
  const painted = e.port.scrollTop
  e.port.scrollHeight += 200
  e.scroll.scroll(false)
  assert.equal(e.port.scrollTop, painted)
  e.tick()
  assert.equal(e.port.scrollTop, painted, 'a changed destination cannot create a one-frame jump')
  e.finish()
  assert.equal(e.port.scrollTop, 700)
  assert.equal(e.frames.size, 0)
})

test('manual interruption cancels all queued animation writes', () => {
  const e = setup()
  e.scroll.scroll(); e.tick(48); e.scroll.cancel()
  e.port.scrollTop = 150
  e.tick(400)
  assert.equal(e.port.scrollTop, 150)
  assert.equal(e.scroll.active, false)
  assert.equal(e.frames.size, 0)
})

test('sync anchor compensation becomes the next animation origin even if total height is unchanged', () => {
  const e = setup()
  e.scroll.scroll(); e.tick(80)
  e.port.scrollTop -= 40
  const compensated = e.port.scrollTop
  e.tick()
  assert.equal(e.port.scrollTop, compensated)
  e.finish()
  assert.equal(e.port.scrollTop, 500)
})

test('history reading, message location and unmount stop automatic following', () => {
  const e = setup()
  e.enabled(false); e.scroll.scroll()
  assert.equal(e.port.scrollTop, 400)
  assert.equal(e.frames.size, 0)
  e.enabled(true); e.scroll.scroll(); e.tick()
  e.enabled(false)
  const painted = e.port.scrollTop
  e.tick()
  assert.equal(e.port.scrollTop, painted)
  assert.equal(e.scroll.active, false)
})

test('a replaced conversation viewport cannot receive a stale animation', () => {
  const e = setup()
  e.scroll.scroll(); e.tick()
  const next = { scrollTop: 20, scrollHeight: 2000, clientHeight: 500 }
  e.replace(next); e.tick()
  assert.equal(next.scrollTop, 20)
  assert.equal(e.frames.size, 0)
})

test('initial placement and reduced motion remain immediate without frame work', () => {
  const e = setup()
  e.scroll.scroll(false)
  assert.equal(e.port.scrollTop, 500)
  assert.equal(e.frames.size, 0)
  e.port.scrollHeight += 100; e.reduced(true); e.scroll.scroll()
  assert.equal(e.port.scrollTop, 600)
  assert.equal(e.frames.size, 0)
})

function chatSetup() {
  const e = setup(), queued = [], api = {}
  const chat = parse(fs.readFileSync(new URL('../src/views/ChatView.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
  const ast = ts.createSourceFile('chat.ts', chat, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const names = new Set(['scrollToBottom', 'isLocateScrollActive', 'interruptJumpToLatest'])
  const functions = ast.statements.filter(node => ts.isFunctionDeclaration(node) && names.has(node.name?.text))
    .map(node => node.getText(ast)).join('\n')
  vm.runInNewContext(ts.transpile(`
    let stickToBottom = true, bottomScrollEpoch = 0, jumpLatestFrame = 0, locateScrollSuppressedUntil = 0;
    ${functions}
    export { scrollToBottom, interruptJumpToLatest };
    export function locate() { locateScrollSuppressedUntil = Date.now() + 10000; }
  `, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports: api, bottomScroll: e.scroll, listRef: { value: e.port }, showJumpLatest: { value: false },
    nextTick: callback => queued.push(callback), cancelJumpToLatest() {}, onMessageListScroll() {}, drainImageHydrations() {},
  })
  return { ...e, ...api, flush: () => { while (queued.length) queued.shift()() } }
}

test('chat touch interruption invalidates a scroll queued before the DOM update', () => {
  const e = chatSetup()
  e.scrollToBottom(); e.interruptJumpToLatest(); e.flush()
  assert.equal(e.port.scrollTop, 400)
  assert.equal(e.frames.size, 0)
})

test('chat layout callbacks preserve the active message animation', () => {
  const e = chatSetup()
  e.scrollToBottom(); e.flush(); e.tick()
  const painted = e.port.scrollTop
  e.scrollToBottom(false); e.flush()
  assert.equal(e.port.scrollTop, painted)
  assert.equal(e.frames.size, 1)
  e.finish()
  assert.equal(e.port.scrollTop, 500)
})

test('message location suppresses regular chat following until explicitly returning to latest', () => {
  const e = chatSetup()
  e.locate(); e.scrollToBottom(); e.flush()
  assert.equal(e.frames.size, 0)
  e.scrollToBottom(true, true); e.flush()
  assert.equal(e.frames.size, 1)
  e.finish()
  assert.equal(e.port.scrollTop, 500)
})

test('refreshing a bounded message window preserves the painted bubble before following the new message', () => {
  let top = 800, shift = 0
  const row = { dataset: { msgId: 'retained' }, getBoundingClientRect: () => ({ top: 100 + shift - (top - 800), bottom: 150 + shift - (top - 800) }) }
  const list = { getBoundingClientRect: () => ({ top: 0, bottom: 200 }), querySelectorAll: () => [row],
    get scrollTop() { return top }, set scrollTop(value) { top = value } }
  const restore = exports.captureChatScrollAnchor(list, new Set(['retained', 'new']))
  shift = -50 // Local sync drops the first row and appends another equal-height row.
  restore()
  assert.equal(top, 750)
  assert.equal(row.getBoundingClientRect().top, 100)
})

test('a deleted or offscreen message cannot act as the refresh anchor', () => {
  const row = { dataset: { msgId: 'deleted' }, getBoundingClientRect: () => ({ top: 50, bottom: 100 }) }
  const list = { getBoundingClientRect: () => ({ top: 0, bottom: 200 }), querySelectorAll: () => [row], scrollTop: 800 }
  assert.equal(exports.captureChatScrollAnchor(list, new Set(['new'])), undefined)
  row.getBoundingClientRect = () => ({ top: -100, bottom: -50 })
  assert.equal(exports.captureChatScrollAnchor(list, new Set(['deleted'])), undefined)
})
