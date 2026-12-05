import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import { parse } from '@vue/compiler-sfc'

const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
function load(source, mocks = {}, globals = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpile(source, {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), { exports, ...globals, require: name => mocks[name] || {} })
  return exports
}
const virtual = load(read('../src/utils/virtualRange.ts'))

class ScrollElement {
  constructor(top = 0, height = 640) {
    this.top = top
    this.clientHeight = height
    this.scrollTop = 0
    this.listeners = new Map()
    this.overflowY = 'hidden'
    this.dataset = {}
  }
  getBoundingClientRect() { return { top: this.top, height: this.clientHeight } }
  addEventListener(name, fn) { this.listeners.set(name, fn) }
  removeEventListener(name) { this.listeners.delete(name) }
  dispatch(name) { this.listeners.get(name)?.() }
}

test('contact groups render after fast scrolling when mounted inside a tab fade', () => {
  // During the fade the outer frame is overflow:hidden, so the page itself
  // must supply the stable scrollport used by both Vant and VirtualRows.
  const pageStyle = parse(read('../src/views/ContactsView.vue')).descriptor.styles[0].content
    .match(/\.contacts-page\s*\{([^}]+)\}/)[1]
  const scroller = new ScrollElement()
  scroller.overflowY = pageStyle.match(/overflow-y:\s*([^;]+);/)?.[1] || 'visible'
  const frame = new ScrollElement()
  scroller.parentElement = frame
  const root = new ScrollElement()
  root.parentElement = scroller
  root.getBoundingClientRect = () => ({ top: 32000 - scroller.scrollTop, height: 32000 })
  const window = new ScrollElement()
  window.innerHeight = 720
  const hooks = {}, frames = []
  const rows = load(parse(read('../src/components/VirtualRows.vue')).descriptor.scriptSetup.content
    + '\nexport { root, range, visibleRows }', {
    vue: { ...vue, onMounted: fn => { hooks.mount = fn }, onActivated() {}, onDeactivated() {}, onBeforeUnmount() {} },
    '@/utils/virtualRange': virtual,
  }, {
    window, HTMLElement: ScrollElement,
    getComputedStyle: element => ({ overflowY: element.overflowY }),
    defineProps: () => ({ items: Array.from({ length: 500 }, (_, i) => ({ id: String(i) })), itemKey: item => item.id, estimateHeight: 64 }),
    withDefaults: props => props,
    defineExpose() {}, requestAnimationFrame: fn => { frames.push(fn); return frames.length },
  })
  rows.root.value = root
  hooks.mount()
  assert.equal(rows.visibleRows.value.length, 0, 'the distant group initially uses a spacer')
  frame.overflowY = 'auto' // Fade finishes after children have mounted.
  for (const top of [32000, 50000, 63700, 40000, 32000]) {
    scroller.scrollTop = top
    scroller.dispatch('scroll')
    while (frames.length) frames.shift()()
    const range = rows.range.value
    assert.ok(rows.visibleRows.value.length > 0, `contacts must appear at scrollTop=${top}`)
    assert.ok(range.start * 64 <= top - 32000)
    assert.ok(range.end * 64 >= Math.min(top - 32000 + 640, 32000))
    assert.ok(rows.visibleRows.value.length <= 21, 'large groups stay virtualized')
  }
})

function meEnvironment() {
  const hooks = {}, stored = new Map(), frames = []
  const user = { userId: 'test', nickname: '测试用户' }
  const page = load(parse(read('../src/views/MeView.vue')).descriptor.scriptSetup.content
    + '\nexport { mePageRef, restoreMeEntry }', {
    vue: { ...vue,
      onMounted: fn => { hooks.mount = fn }, onActivated: fn => { hooks.activate = fn },
      onBeforeUnmount() {}, onDeactivated() {},
    },
    'vue-router': { useRouter: () => ({}), onBeforeRouteLeave: fn => { hooks.leave = fn } },
    '@/stores/user': { useUserStore: () => user },
    '@/api/contact': { fetchUserProfile: async () => { throw Error('offline') } },
  }, {
    sessionStorage: {
      getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value), removeItem: key => stored.delete(key),
    }, window: { requestAnimationFrame: fn => frames.push(fn) },
  })
  return { ...page, hooks, stored, async flush() {
    await vue.nextTick()
    while (frames.length) frames.shift()()
  } }
}

test('my page remembers bottom-to-top scrolling on its own viewport and restores the full profile', async () => {
  const env = meEnvironment()
  const outer = new ScrollElement()
  const page = new ScrollElement()
  page.closest = () => outer
  env.mePageRef.value = page
  env.hooks.mount()
  for (const top of [420, 200, 0]) {
    page.scrollTop = top
    page.dispatch('scroll')
    assert.equal(env.stored.get('pulse_me_scroll_top:test'), String(top))
  }
  env.hooks.leave()
  page.scrollTop = 200 // Simulate a cached page being reattached.
  env.hooks.activate()
  await env.flush()
  assert.equal(page.scrollTop, 0)
  assert.equal(outer.scrollTop, 0, 'the hidden route container never scrolls')
})

test('restoring a settings entry scrolls only the page, leaving clipped ancestors untouched', async () => {
  const env = meEnvironment()
  const page = new ScrollElement(50)
  const target = new ScrollElement(900, 60)
  target.scrollIntoView = () => assert.fail('scrollIntoView can scroll hidden ancestors and strand the avatar')
  page.querySelector = selector => selector === 'header' ? new ScrollElement(50, 60) : target
  env.mePageRef.value = page
  env.stored.set('pulse_me_return_entry', 'setting:info')
  env.restoreMeEntry()
  await env.flush()
  assert.equal(page.scrollTop, 530)
})
