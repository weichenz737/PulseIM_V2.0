import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'
import ts from 'typescript'
import { computed, ref } from 'vue'

const require = createRequire(import.meta.url)
function load(source, mocks, globals = {}) {
  const exports = {}
  vm.runInNewContext(ts.transpile(source, {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), { exports, ...globals, require: name => name in mocks ? mocks[name] : require(name) })
  return exports
}
const read = path => fs.readFileSync(new URL(path, import.meta.url), 'utf8')
const conversationNames = load(read('../src/utils/conversationNames.ts'), {})

function backEnvironment(layer = null, back = '/app/me') {
  const calls = []
  const window = {
    location: { origin: 'http://localhost' }, history: { state: { back } },
    getComputedStyle: () => ({ display: 'block', visibility: 'visible', opacity: '1', zIndex: '2000' }),
  }
  const document = { querySelectorAll: () => layer ? [layer] : [] }
  const router = {
    currentRoute: { value: { path: '/profile/edit', fullPath: '/profile/edit', meta: { backFallback: '/app/me' } } },
    back: () => calls.push('back'), replace: path => calls.push(path),
  }
  const globals = { window, document, URL }
  const nav = load(read('../src/utils/navBack.ts'), {
    '@/router/transition': { markRouteTransitionBack() {} },
  }, globals)
  return { ...nav, globals, calls, router }
}

for (const native of [false, true]) {
  const label = native ? 'Android back' : 'page back'
  function closeLayer(layer) {
    const env = backEnvironment(layer)
    if (!native) {
      env.smartBack(env.router)
      assert.deepEqual(env.calls, [])
      return
    }
    const shell = load(read('../src/native/shell.ts') + '\nexport { closeTopmostModalLayer }', new Proxy({}, {
      has: () => true,
      get: () => ({}),
    }), env.globals)
    assert.equal(shell.closeTopmostModalLayer(), true)
  }
  test(`${label} cancels confirmation through its action, settling the pending leave decision`, async () => {
    let reject
    const decision = new Promise((_, no) => { reject = no })
    const settled = decision.catch(reason => reason)
    closeLayer({
      classList: { contains: name => name === 'van-dialog' },
      getBoundingClientRect: () => ({ width: 300, height: 180 }),
      closest: () => null,
      querySelector: selector => selector === '.van-dialog__cancel' ? { click: () => reject('cancel') } : null,
    })
    assert.equal(await settled, 'cancel')
  })
  test(`${label} uses picker cancellation even if the overlay cannot be clicked`, () => {
    let canceled = false
    closeLayer({
      classList: { contains: name => name === 'van-popup' },
      getBoundingClientRect: () => ({ width: 390, height: 300 }),
      closest: () => null,
      querySelector: selector => selector.includes('.van-picker__cancel') ? { click: () => { canceled = true } } : null,
    })
    assert.equal(canceled, true)
  })
}

async function profileEnvironment({ back = '/app/me', failSave = false } = {}) {
  const env = backEnvironment(null, back)
  const lifecycle = {}
  const writes = []
  const user = { nickname: 'Alice', avatar: '', region: '', signature: '', setUserInfo() {} }
  let dialogOptions
  const source = read('../src/views/EditProfileView.vue').match(/<script setup lang="ts">([\s\S]*?)<\/script>/)[1]
  const profile = load(source + '\nexport { onGenderConfirm, onBirthdayConfirm, onRegionConfirm, handleSave, goBack, isProfileDirty, nickname }', {
    vue: { computed, ref, onMounted: fn => { lifecycle.mount = fn }, onBeforeUnmount() {} },
    'vue-router': { useRouter: () => env.router, onBeforeRouteLeave: fn => { lifecycle.leave = fn } },
    vant: {
      showToast() {}, showLoadingToast() {}, closeToast() {},
      showConfirmDialog: options => { dialogOptions = options; return Promise.reject('cancel') },
    },
    '@/api/contact': {
      fetchUserProfile: async () => ({ nickname: 'Alice', gender: '未知' }),
      updateUserProfile: async data => { if (failSave) throw Error('offline'); writes.push(data) },
    },
    '@/api/nicknameConfig': { fetchNicknameConfig: async () => ({ userNicknameMaxLength: 20 }) },
    '@/utils/conversationNames': conversationNames,
    '@/api/file': { resolveAvatarUrl: value => value },
    '@/utils/media': {}, '@/stores/user': { useUserStore: () => user },
    '@/utils/navBack': env, '@/components/UserAvatar.vue': {},
    '@/router/transition': { markRouteTransitionBack() {} },
  }, env.globals)
  await lifecycle.mount()
  return { ...env, ...profile, lifecycle, writes, options: () => dialogOptions }
}

const selections = {
  gender: p => p.onGenderConfirm({ selectedValues: ['女'], selectedOptions: [{ text: '女' }] }),
  birthday: p => p.onBirthdayConfirm({ selectedValues: ['2000', '02', '29'] }),
  region: p => p.onRegionConfirm({ selectedValues: ['110101'], selectedOptions: [{ text: '北京市' }] }),
}
for (const [name, select] of Object.entries(selections)) {
  test(`discarding ${name} changes permits leaving without writing profile data`, async () => {
    const p = await profileEnvironment()
    assert.equal(p.isProfileDirty.value, false)
    select(p)
    assert.equal(p.isProfileDirty.value, true)
    assert.equal(await p.lifecycle.leave(), true)
    assert.equal(p.writes.length, 0)
    assert.equal(p.options().closeOnPopstate, false)
  })
}
test('saving profile returns to previous page and does not prompt again', async () => {
  const p = await profileEnvironment()
  selections.gender(p)
  assert.equal(await p.handleSave(), true)
  assert.deepEqual(p.calls, ['/app/me'])
  assert.equal(p.writes[0].gender, '女')
  assert.equal(await p.lifecycle.leave(), true)
  assert.equal(p.options(), undefined)
})
test('saving after direct entry falls back to personal profile', async () => {
  const p = await profileEnvironment({ back: null })
  selections.birthday(p)
  assert.equal(await p.handleSave(), true)
  assert.deepEqual(p.calls, ['/app/me'])
})
test('saving returns to profile even when browser history points to messages', async () => {
  const p = await profileEnvironment({ back: '/app/messages' })
  selections.gender(p)
  assert.equal(await p.handleSave(), true)
  assert.deepEqual(p.calls, ['/app/me'])
})
test('failed saving stays in editor with changes intact', async () => {
  const p = await profileEnvironment({ failSave: true })
  selections.region(p)
  assert.equal(await p.handleSave(), false)
  assert.equal(p.isProfileDirty.value, true)
  assert.deepEqual(p.calls, [])
})
test('nickname edits reject thirteen characters before uploading or saving', async () => {
  const p = await profileEnvironment()
  p.nickname.value = '一二三四五六七八九十一二三'
  assert.equal(await p.handleSave(), false)
  assert.equal(p.writes.length, 0)
  p.nickname.value = '一二三四五六七八九十一二'
  assert.equal(await p.handleSave(), true)
  assert.equal(p.writes.length, 1)
})
