import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { computed, reactive, ref, watch, nextTick, effectScope } from 'vue'
import { parse } from '@vue/compiler-sfc'

const source = parse(fs.readFileSync(new URL('../src/components/UserAvatar.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
function setup(input = {}) {
  const props = reactive({ src: '', name: '测试用户', userId: 'friend', kind: 'user', round: true, size: 42, ...input })
  const user = reactive({ userId: 'owner', token: '' }), cached = new Map(), loads = [], fallbacks = [], exports = {}
  const scope = effectScope()
  scope.run(() => vm.runInNewContext(ts.transpile(source + '\nexport { imageSrc, displaySrc, fallbackSrc, onError, hydrate }', { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, URL, window: { location: { origin: 'https://pulse.example' } },
    defineOptions() {}, defineProps: () => props, withDefaults: value => value,
    require(name) {
      if (name === 'vue') return { computed, reactive, ref, watch, useAttrs: () => ({}) }
      if (name === '@/api/file') return { resolveAvatarUrl: src => src }
      if (name === '@/stores/user') return { useUserStore: () => user }
      if (name === '@/utils/registrationAvatars') return {
        getPreparedDefaultAvatarUrl: () => '',
        defaultAvatarUrl: (id, source) => new Promise(resolve => fallbacks.push({ id, source, resolve })),
      }
      if (name === '@/stores/avatarCache') return {
        getCachedUserAvatar: (owner, target, source) => cached.get(`${owner}:${target}:${source}`) || '',
        isCacheableAvatarUrl: source => source.startsWith('/api/'),
        loadCachedUserAvatar: (owner, target, source) => new Promise(resolve => loads.push({ owner, target, source, resolve })),
      }
      throw Error(name)
    },
  }))
  return { ...exports, props, user, cached, loads, fallbacks, stop: () => scope.stop() }
}

test('a warm account photo renders synchronously without awaiting local fallback artwork', () => {
  const e = setup({ userId: 'owner' })
  try {
    e.cached.set('owner:owner:/api/photo', 'blob:own-photo')
    e.props.src = '/api/photo'
    void e.hydrate()
    assert.equal(e.imageSrc.value, 'blob:own-photo')
  } finally { e.stop() }
})
test('a failed API portrait uses the selected fallback as one image, and a failed fallback stops retrying', async () => {
  const e = setup({ src: '/api/preset-7' })
  try {
    assert.equal(e.imageSrc.value, '')
    e.loads[0].resolve(''); e.fallbacks[0].resolve('blob:selected-7'); await Promise.resolve(); await Promise.resolve()
    assert.equal(e.imageSrc.value, 'blob:selected-7')
    e.onError(); assert.equal(e.imageSrc.value, '')
  } finally { e.stop() }
})
test('switching rows or accounts cannot display the preceding user portrait or late fallback', async () => {
  const e = setup({ src: '/api/alice', userId: 'alice' })
  try {
    e.props.src = '/api/bob'; e.props.userId = 'bob'; await nextTick()
    e.loads[0].resolve('blob:alice'); e.fallbacks[0].resolve('blob:alice-fallback'); await Promise.resolve(); await Promise.resolve()
    assert.equal(e.imageSrc.value, '')
    e.loads[1].resolve('blob:bob'); await Promise.resolve(); await Promise.resolve()
    assert.equal(e.imageSrc.value, 'blob:bob')
    e.user.userId = 'another-account'; await nextTick()
    assert.equal(e.imageSrc.value, '')
  } finally { e.stop() }
})
test('a successful native download replaces even a broken local fallback', async () => {
  const e = setup({ src: '/api/photo' })
  try {
    e.fallbacks[0].resolve('blob:fallback'); await Promise.resolve()
    e.onError(); assert.equal(e.imageSrc.value, '')
    e.loads[0].resolve('blob:downloaded-photo'); await Promise.resolve(); await Promise.resolve()
    assert.equal(e.imageSrc.value, 'blob:downloaded-photo')
  } finally { e.stop() }
})
