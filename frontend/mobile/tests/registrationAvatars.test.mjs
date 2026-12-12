import assert from 'node:assert/strict'
import fs from 'node:fs'
import vm from 'node:vm'
import test from 'node:test'
import ts from 'typescript'

const source = fs.readFileSync(new URL('../src/utils/registrationAvatars.ts', import.meta.url), 'utf8')
function environment() {
  const exports = {}, draws = []
  vm.runInNewContext(ts.transpile(source, { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS }), {
    exports, File, Blob, URL,
    Image: class {
      naturalWidth = 1254
      naturalHeight = 1254
      set src(value) { this.source = value; queueMicrotask(() => this.onload()) }
    },
    document: { createElement: () => ({
      getContext: () => ({ drawImage: (...args) => draws.push(args.slice(1)) }),
      toBlob: callback => callback(new Blob(['png-bytes'], { type: 'image/png' })),
    }) },
    require: name => ({ default: name.includes('presets') ? '/presets.png' : '/default.png' }),
  })
  return { ...exports, draws }
}

test('nine presets trim white gutters consistently in selection styles and uploaded images', async () => {
  const env = environment()
  assert.equal(env.registrationAvatars.length, 9)
  for (let index = 0; index < 9; index++) {
    const file = await env.registrationAvatarFile(env.registrationAvatars[index])
    assert.equal(file.type, 'image/png')
    const [x, y, width, height] = env.avatarCropBounds[index]
    assert.deepEqual(Array.from(env.draws[index]), [x, y, width, height, 0, 0, 256, 256])
    const style = env.registrationAvatarStyle(env.registrationAvatars[index])
    assert.equal(style.backgroundSize, `${1254 / width * 100}% ${1254 / height * 100}%`)
    assert.equal(style.backgroundPosition, `${x / (1254 - width) * 100}% ${y / (1254 - height) * 100}%`)
    assert.ok(width < 380 && height < 380, 'white cell margins must be excluded')
  }
  await env.registrationAvatarFile(env.defaultRegistrationAvatar)
  assert.deepEqual(Array.from(env.draws[9]), [0, 0, 256, 256])
})

test('legacy user assignment is stable, distributed, and never depends on a nickname or local storage', () => {
  const env = environment()
  const results = new Set()
  for (let id = 1; id <= 100; id++) {
    const avatar = env.defaultAvatarForUser(String(id))
    assert.equal(avatar, env.defaultAvatarForUser(String(id)))
    results.add(avatar.id)
  }
  assert.equal(results.size, 9)
  assert.equal(env.defaultAvatarForUser(), env.defaultRegistrationAvatar)
})

test('reopening a default avatar reuses prepared bytes and the same preview URL', async () => {
  const env = environment()
  const first = env.registrationAvatarFile(env.registrationAvatars[0])
  assert.equal(first, env.registrationAvatarFile(env.registrationAvatars[0]))
  await first
  const a = await env.defaultAvatarUrl('user-one')
  assert.equal(a, await env.defaultAvatarUrl('user-one'))
  assert.equal(env.getPreparedDefaultAvatarUrl('user-one'), a)
})


test('every built-in registration choice is saved by its stable API URL without uploading a file',()=>{
  const s=environment()
  assert.equal(s.registrationAvatarServerUrl(),'/api/v1/auth/avatars/default')
  assert.equal(s.registrationAvatarServerUrl(s.defaultRegistrationAvatar.src),'/api/v1/auth/avatars/default')
  for (const avatar of s.registrationAvatars) assert.equal(s.registrationAvatarServerUrl(avatar.src),`/api/v1/auth/avatars/preset-${avatar.id}`)
  assert.equal(s.draws.length,0)
  assert.equal(s.registrationAvatarServerUrl('data:image/png;base64,custom'),undefined)
  assert.equal(s.registrationAvatarServerUrl('/unrelated-image.png'),undefined)
})


test('failed built-in avatar requests retain the selected portrait instead of choosing another user fallback', () => {
  const e = environment()
  for (let i = 1; i <= 9; i++) {
    assert.equal(e.fallbackAvatarForUser('42', `http://server/api/v1/auth/avatars/preset-${i}?v=2`), e.registrationAvatars[i - 1])
  }
  assert.equal(e.fallbackAvatarForUser('42', '/api/v1/auth/avatars/default'), e.defaultRegistrationAvatar)
  assert.equal(e.fallbackAvatarForUser('42', ''), e.defaultAvatarForUser('42'))
  assert.equal(e.fallbackAvatarForUser('42', '/missing-custom.png'), e.defaultAvatarForUser('42'))
})
