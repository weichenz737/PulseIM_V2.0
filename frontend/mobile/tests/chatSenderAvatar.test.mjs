import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { computed, reactive, ref, watch, nextTick } from 'vue'
import { parse } from '@vue/compiler-sfc'

// Execute the actual chat avatar pipeline with delayed profile/cache delivery.
const source = parse(fs.readFileSync(new URL('../src/views/ChatView.vue', import.meta.url), 'utf8')).descriptor.scriptSetup.content
const ast = ts.createSourceFile('chat.ts', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
const names = new Set(['knownGroupSenderAvatars', 'senderAvatar', 'brokenAvatarUrls', 'cachedAvatarObjectUrls',
  'avatarWarmInFlight', 'chatAvatarOwnerId', 'chatAvatarCacheKey', 'warmChatAvatar', 'displayAvatar', 'msgAvatarSrc'])
const snippet = ast.statements.filter(node => {
  if (ts.isFunctionDeclaration(node)) return names.has(node.name?.text)
  if (ts.isVariableStatement(node)) return node.declarationList.declarations.some(d => names.has(d.name.getText(ast)))
  return node.getText(ast).startsWith('watch(knownGroupSenderAvatars,')
}).map(node => node.getText(ast)).join('\n')

function setup() {
  const exports = {}, saved = new Map(), blobs = new Map(), accountAvatars = new Map(), loads = [], defaults = []
  const userStore = { userId: 'owner', token: '', avatar: '' }
  const messages = ref([]), groupMembers = ref([])
  const cacheKey = (owner, target) => `${owner}:${target}`
  vm.runInNewContext(ts.transpile(snippet + '\nexport { msgAvatarSrc, senderAvatar }', {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
  }), {
    exports, computed, reactive, ref, watch, userStore, messages, groupMembers,
    isGroup: ref(true), myUserId: ref('owner'), peerUserId: ref(''), peerAvatar: ref(''),
    isMine: message => message.fromUserId === userStore.userId,
    resolveAvatarUrl: source => source || '', parseUserIdFromToken: () => '',
    getCachedAvatar: (owner, target) => saved.get(cacheKey(owner, target)) || '',
    setCachedAvatarBatch: (owner, entries) => entries.forEach(({ targetId, avatar }) => saved.set(cacheKey(owner, targetId), avatar)),
    getCachedChatAvatar: (owner, target, source) => blobs.get(`${owner}:${target}:${source}`) || '',
    getCachedUserAvatar: (owner, target, source) => owner === target
      ? accountAvatars.get(`${owner}:${source}`) || ''
      : blobs.get(`${owner}:${target}:${source}`) || '',
    loadCachedUserAvatar: (owner, target, source) => new Promise(resolve => loads.push({ owner, target, source, resolve })),
    loadCachedChatAvatar: (owner, target, source) => new Promise(resolve => loads.push({ owner, target, source, resolve })),
    isCacheableAvatarUrl: source => source.includes('/download') || source.includes('/auth/avatars/'),
    defaultAvatarUrl: async target => { defaults.push(target); return 'animal.png' },
    getPreparedDefaultAvatarUrl: target => accountAvatars.get(`default:${target}`) || '',
    window: { location: { origin: 'https://test.example' } }, URL,
  })
  return { ...exports, userStore, messages, groupMembers, saved, blobs, accountAvatars, loads, defaults }
}
const cc = (avatar, id = 'one') => ({ id, fromUserId: 'CC', fromAvatarUrl: avatar })

test('a new group message reuses the member photo before local sync supplies its profile', () => {
  const e = setup()
  e.groupMembers.value = [{ userId: 'CC', avatarUrl: '/cc.jpg' }]
  assert.equal(e.msgAvatarSrc(cc()), '/cc.jpg')
  assert.equal(e.msgAvatarSrc(cc('/cc.jpg')), '/cc.jpg')
  assert.equal(e.defaults.length, 0)
})

test('unknown sender metadata keeps a neutral placeholder throughout a delayed profile load', async () => {
  const e = setup(), message = cc()
  e.messages.value = [message]
  assert.equal(e.msgAvatarSrc(e.messages.value[0]), '')
  await nextTick()
  assert.equal(e.msgAvatarSrc(e.messages.value[0]), '')
  e.messages.value[0].fromAvatarUrl = '/cc.jpg'
  assert.equal(e.msgAvatarSrc(e.messages.value[0]), '/cc.jpg')
  assert.equal(e.defaults.length, 0, 'missing metadata must never request an animal avatar')
})

test('history and account-scoped cache bridge later messages with missing avatar metadata', async () => {
  const e = setup()
  e.messages.value = [cc('/old.jpg'), cc('/cc.jpg', 'two'), cc(undefined, 'three')]
  assert.equal(e.msgAvatarSrc(e.messages.value[2]), '/cc.jpg')
  await nextTick()
  e.messages.value = [cc()]
  assert.equal(e.msgAvatarSrc(e.messages.value[0]), '/cc.jpg')
  e.userStore.userId = 'another-owner'
  assert.equal(e.msgAvatarSrc(e.messages.value[0]), '', 'another account cannot inherit the cached photo')
})

test('a supplied new photo takes precedence over old member/history/cache data', () => {
  const e = setup()
  e.groupMembers.value = [{ userId: 'CC', avatarUrl: '/old.jpg' }]
  e.saved.set('owner:CC', '/older.jpg')
  assert.equal(e.msgAvatarSrc(cc('/new.jpg')), '/new.jpg')
})

test('protected photos wait for authenticated bytes and reuse the same URL for following messages', async () => {
  const e = setup(), message = cc('/files/cc/download')
  assert.equal(e.msgAvatarSrc(message), '')
  assert.equal(e.msgAvatarSrc(message), '')
  assert.equal(e.loads.length, 1)
  e.loads[0].resolve('blob:cc-photo')
  await Promise.resolve()
  assert.equal(e.msgAvatarSrc(message), 'blob:cc-photo')
  assert.equal(e.msgAvatarSrc(cc('/files/cc/download', 'two')), 'blob:cc-photo')
  assert.equal(e.loads.length, 1)
  assert.equal(e.defaults.length, 0)
})


test('the very first outgoing message synchronously reuses the profile avatar already shown in Me', () => {
  const e = setup()
  e.userStore.avatar = '/api/v1/auth/avatars/support?v=20261207'
  e.accountAvatars.set(`owner:${e.userStore.avatar}`, 'blob:already-visible-account-photo')
  assert.equal(e.msgAvatarSrc({id:'first-outgoing',fromUserId:'owner'}), 'blob:already-visible-account-photo')
  assert.equal(e.loads.length, 0, 'a first message must not start a separate avatar download')
  assert.equal(e.defaults.length, 0)
})


test('an account with no uploaded photo reuses its prepared Me portrait for its first outgoing message', () => {
  const e = setup()
  e.accountAvatars.set('default:owner', 'blob:prepared-default-profile')
  assert.equal(e.msgAvatarSrc({id:'first-default',fromUserId:'owner'}), 'blob:prepared-default-profile')
  assert.equal(e.loads.length, 0)
})

test('a built-in account photo never triggers a raw WebView image while its native bytes load', async () => {
  const e = setup()
  e.userStore.avatar = '/api/v1/auth/avatars/preset-3?v=2'
  const msg = { id: 'first-native', fromUserId: 'owner' }
  assert.equal(e.msgAvatarSrc(msg), '')
  assert.equal(e.loads.length, 1)
  e.loads[0].resolve('blob:native-account-photo')
  await Promise.resolve()
  assert.equal(e.msgAvatarSrc(msg), 'blob:native-account-photo')
})
