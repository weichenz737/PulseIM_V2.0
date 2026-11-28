import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import * as vue from 'vue'
import * as routing from 'vue-router'

const frames = {}
vm.runInNewContext(ts.transpile(fs.readFileSync(new URL('../src/router/frames.ts', import.meta.url), 'utf8'), {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
}), { exports: frames, require: name => name === 'vue' ? vue : routing })

function renderer() {
  const node = tag => ({ tag, children: [], parent: null, props: {} })
  const render = vue.createRenderer({
    createElement: node, createText: text => ({ ...node('#text'), text }), createComment: text => ({ ...node('#comment'), text }),
    setText: (n, text) => { n.text = text }, setElementText: (n, text) => { n.text = text; n.children = [] },
    parentNode: n => n.parent, nextSibling: n => n.parent?.children[n.parent.children.indexOf(n) + 1] || null,
    patchProp: (n, key, _old, value) => { n.props[key] = value },
    insert(n, parent, anchor) {
      if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1)
      const i = anchor ? parent.children.indexOf(anchor) : -1
      parent.children.splice(i < 0 ? parent.children.length : i, 0, n); n.parent = parent
    },
    remove(n) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null },
  })
  return { ...render, root: node('root') }
}
const cachedOutlet = include => vue.h(routing.RouterView, null, {
  default: ({ Component: view, route }) => vue.h(vue.KeepAlive, { include }, () => view
    ? vue.h(frames.routeFrameFor(view), { view, route, key: route.path.startsWith('/app/') ? 'home' : route.path }) : null),
})

test('route frames preserve cached outlets, route instances and local state across fragment navigation', async () => {
  const r = renderer(), locations = {}, counts = {}, state = vue.ref(0)
  const Child = vue.defineComponent({ name: 'Child', setup() {
    const route = routing.useRoute(); locations.child = route; counts.child = (counts.child || 0) + 1
    return () => vue.h('p', String(state.value) + ':' + String(route.query.q || ''))
  } })
  const Home = vue.defineComponent({ name: 'Home', setup() {
    locations.home = routing.useRoute(); counts.home = (counts.home || 0) + 1
    return () => vue.h('main', [cachedOutlet()])
  } })
  const Chat = vue.defineComponent({ name: 'Chat', setup() {
    locations.chat = routing.useRoute()
    return () => [vue.h('article', 'chat:' + locations.chat.params.id), vue.h('aside', 'picker')]
  } })
  const router = routing.createRouter({ history: routing.createMemoryHistory(), routes: [
    { path: '/app', component: Home, children: [{ path: 'a', component: Child }] },
    { path: '/chat/:id', component: Chat },
  ] })
  await router.push('/app/a'); await router.isReady()
  const app = r.createApp({ render: () => cachedOutlet([frames.routeFrameName('Home')]) })
  app.use(router); app.mount(r.root); await vue.nextTick()
  state.value = 7; await router.push('/app/a?q=updated'); await vue.nextTick()
  assert.equal(locations.child.query.q, 'updated'); assert.equal(counts.child, 1)
  const childLocation = locations.child
  const homeSurface = r.root.children[0]; homeSurface.scrollTop = 150
  await router.push('/chat/42'); await vue.nextTick()
  homeSurface.scrollTop = 0 // Simulate the browser resetting a detached scrollport.
  assert.equal(locations.home.path, '/app/a'); assert.equal(childLocation.query.q, 'updated')
  assert.equal(locations.chat.params.id, '42')
  assert.equal(r.root.children[0].tag, 'div')
  assert.equal(r.root.children[0].props.class, 'route-frame')
  const record = router.currentRoute.value.matched[0]
  assert.equal(record.instances.default.$options.name, 'Chat', 'RouterView must retain the real route component instance')
  await router.push('/app/a?q=back'); await vue.nextTick()
  assert.equal(counts.home, 1); assert.equal(counts.child, 1)
  assert.equal(state.value, 7); assert.equal(locations.child.query.q, 'back')
  assert.equal(homeSurface.scrollTop, 150)
  app.unmount()
})

test('frame component identities are stable per view type and leaving surfaces reject input', () => {
  const A = vue.defineComponent({ name: 'A', render: () => null })
  const B = vue.defineComponent({ name: 'B', render: () => null })
  assert.equal(frames.routeFrameFor(vue.h(A)), frames.routeFrameFor(vue.h(A)))
  assert.notEqual(frames.routeFrameFor(vue.h(A)), frames.routeFrameFor(vue.h(B)))
  const surface = { inert: false }
  frames.blockRouteInput(surface); assert.equal(surface.inert, true)
  frames.enableRouteInput(surface); assert.equal(surface.inert, false)
})
