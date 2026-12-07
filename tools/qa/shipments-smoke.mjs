/** End-to-end checks against the isolated EchoIM Docker environment only.
 * Run from the repository root with Node 22. Test records are removed in finally.
 */
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync, mkdirSync, existsSync, unlinkSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'

const origin = 'http://127.0.0.1:28080'
const sql = statement => execFileSync('docker', ['exec', 'echoim-postgres-1', 'psql', '-U', 'echoim', '-d', 'echoim', '-Atc', statement], { encoding: 'utf8' }).trim()
const env = Object.fromEntries(readFileSync('.local/echoim.env', 'utf8').split(/\r?\n/).filter(line => /^[A-Z_]+=/.test(line)).map(line => { const i = line.indexOf('='); return [line.slice(0, i), line.slice(i + 1).replace(/^['"]|['"]$/g, '')] }))
assert.ok(env.JWT_SECRET, 'EchoIM local credentials missing')
const adminId = Number(sql('SELECT id FROM sys_admin WHERE status=1 AND is_super ORDER BY id LIMIT 1'))
const userId = Number(sql('SELECT id FROM sys_user WHERE status=1 AND NOT file_transfer_assistant ORDER BY id LIMIT 1'))
const authKey = readFileSync('backend/pulse-common/src/main/java/com/pulse/common/constant/RedisKeys.java', 'utf8').match(/USER_AUTH_VERSION\s*=\s*"([^"]+)"/)[1]
const version = Number(execFileSync('docker', ['exec', 'echoim-redis-1', 'redis-cli', 'GET', authKey + userId], { encoding: 'utf8' }).trim() || 0)
function token(id, role) {
  const bits = Buffer.byteLength(env.JWT_SECRET) >= 64 ? 512 : Buffer.byteLength(env.JWT_SECRET) >= 48 ? 384 : 256
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const data = encode({ alg: `HS${bits}`, typ: 'JWT' }) + '.' + encode({ uid: id, sub: String(id), role, authVersion: role === 'USER' ? version : 0, iat: now, exp: now + 600 })
  return data + '.' + createHmac(`sha${bits}`, env.JWT_SECRET).update(data).digest('base64url')
}
const admin = token(adminId, 'ADMIN'), user = token(userId, 'USER')
async function request(path, method = 'GET', body, credential = admin) {
  const headers = { Authorization: `Bearer ${credential}` }
  if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json'
  const response = await fetch(origin + '/api' + path, { method, headers, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body), signal: AbortSignal.timeout(30000) })
  const text = await response.text()
  let json
  try { json = JSON.parse(text) } catch { json = null }
  return { status: response.status, json, text }
}
async function ok(path, method = 'GET', body, credential = admin) {
  const response = await request(path, method, body, credential)
  assert.equal(response.status, 200, `${method} ${path}: HTTP ${response.status}`)
  assert.equal(response.json?.code, 0, `${method} ${path}: ${response.json?.message || response.text.slice(0, 100)}`)
  return response.json.data
}
if (process.argv.includes('--cleanup-preview')) {
  const file = '.local/qa/shipment-preview.json'
  if (existsSync(file)) {
    const fixture = JSON.parse(readFileSync(file, 'utf8'))
    const post = await ok('/admin/shipments?keyword=' + encodeURIComponent(fixture.contentPrefix))
    const match = post.list.find(post => post.id === fixture.id)
    if (match) { assert.ok(match.content.startsWith(fixture.contentPrefix)); await ok('/admin/shipments/' + fixture.id, 'DELETE') }
    unlinkSync(file)
  }
  console.log('Preview fixture cleaned up')
  process.exit(0)
}
const created = [], stamp = `[出货本地验证 ${Date.now()}]`
async function create(content, mediaFileIds = [], published = true) {
  const post = await ok('/admin/shipments', 'POST', { content, mediaFileIds, published })
  created.push(post.id); return post
}
let checks = 0
const passed = label => { checks++; console.log(`PASS ${label}`) }
try {
  assert.equal((await request('/admin/shipments', 'POST', { content: 'forbidden' }, user)).status, 403)
  const cannotPublish = await request('/v1/shipments', 'POST', { content: 'forbidden' }, user)
  assert.equal(cannotPublish.status, 405)
  const subAdmin = sql('SELECT id FROM sys_admin WHERE status=1 AND NOT is_super AND POSITION(\'shipments\' IN COALESCE(permissions,\'\'))=0 ORDER BY id LIMIT 1')
  if (subAdmin) assert.equal((await request('/admin/shipments', 'GET', undefined, token(Number(subAdmin), 'ADMIN'))).status, 403)
  passed('用户不能发布；未授权后台管理员不能管理出货')
  const empty = await request('/admin/shipments', 'POST', { content: ' ', mediaFileIds: [] })
  assert.notEqual(empty.json?.code, 0)
  assert.notEqual((await request('/admin/shipments', 'POST', { content: 'x'.repeat(5001) })).json?.code, 0)
  passed('空内容及超长内容被拒绝')
  const first = await create(stamp + ' 第一条：文字出货')
  const second = await create(stamp + ' 第二条：下架内容', [], false)
  const third = await create(stamp + ' 第三条：最新动态')
  const page = await ok('/v1/shipments?size=1', 'GET', undefined, user)
  assert.equal(page.list[0].id, third.id); assert.equal(page.hasMore, true)
  const next = await ok('/v1/shipments?size=1&beforeId=' + page.nextCursor, 'GET', undefined, user)
  assert.equal(next.list[0].id, first.id)
  assert.equal((await request('/v1/shipments/' + second.id, 'GET', undefined, user)).json?.code, 404)
  passed('倒序游标分页正确；下架内容对用户不可见')
  await Promise.all([ok(`/v1/shipments/${first.id}/like`, 'PUT', undefined, user), ok(`/v1/shipments/${first.id}/like`, 'PUT', undefined, user)])
  let detail = await ok(`/v1/shipments/${first.id}`, 'GET', undefined, user)
  assert.equal(detail.likeCount, 1); assert.equal(detail.likedByMe, true)
  await ok(`/v1/shipments/${first.id}/like`, 'DELETE', undefined, user)
  assert.equal((await ok(`/v1/shipments/${first.id}`, 'GET', undefined, user)).likeCount, 0)
  passed('并发重复点赞只计一次，取消点赞正确')
  const comment = await ok(`/v1/shipments/${first.id}/comments`, 'POST', { content: '本地测试评论' }, user)
  assert.equal(comment.userId, String(userId))
  assert.notEqual((await request(`/v1/shipments/${first.id}/comments`, 'POST', { content: ' ' }, user)).json?.code, 0)
  assert.notEqual((await request(`/v1/shipments/${first.id}/comments`, 'POST', { content: 'x'.repeat(501) }, user)).json?.code, 0)
  assert.equal((await ok(`/v1/shipments/${first.id}`, 'GET', undefined, user)).commentCount, 1)
  const commentList = await ok(`/admin/shipments/${first.id}/comments`)
  assert.equal(commentList.list[0].id, comment.id)
  await ok(`/admin/shipments/${first.id}/comments/${comment.id}`, 'DELETE')
  assert.equal((await ok(`/v1/shipments/${first.id}`, 'GET', undefined, user)).commentCount, 0)
  passed('评论归属、校验、计数及后台删除正确')
  mkdirSync('.local/qa', { recursive: true })
  const image = execFileSync('docker', ['exec', 'echoim-api-1', 'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x268bff:s=320x240', '-frames:v', '1', '-threads', '1', '-f', 'image2pipe', '-vcodec', 'png', 'pipe:1'])
  const video = execFileSync('docker', ['exec', 'echoim-api-1', 'ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0x268bff:s=320x240:d=1', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-movflags', 'frag_keyframe+empty_moov', '-f', 'mp4', 'pipe:1'])
  writeFileSync('.local/qa/shipment-test.png', image); writeFileSync('.local/qa/shipment-test.mp4', video)
  const media = []
  for (const [bytes, name, type] of [[image, 'shipment-test.png', 'image/png'], [video, 'shipment-test.mp4', 'video/mp4']]) {
    const form = new FormData(); form.append('file', new Blob([bytes], { type }), name)
    media.push(await ok('/admin/shipments/media', 'POST', form))
  }
  assert.notEqual((await request('/admin/shipments', 'POST', { content: stamp, mediaFileIds: [media[0].fileId, media[0].fileId] })).json?.code, 0)
  const mixed = await create(stamp + ' 图片与视频出货', media.map(m => m.fileId))
  assert.deepEqual(mixed.media.map(m => m.kind), ['image', 'video'])
  for (const file of media) {
    const response = await fetch(origin + `/api/v1/files/${file.fileId}/download`, { headers: { Authorization: 'Bearer ' + user } })
    assert.equal(response.status, 200)
    assert.ok((await response.arrayBuffer()).byteLength > 100)
    if (file.contentType.startsWith('video/')) {
      const range = await fetch(origin + `/api/v1/files/${file.fileId}/download`, { headers: { Authorization: 'Bearer ' + user, Range: 'bytes=0-127' } })
      assert.equal(range.status, 206); assert.equal((await range.arrayBuffer()).byteLength, 128)
    }
  }
  passed('后台图片和视频上传、混排、用户鉴权下载正确')
  await ok(`/admin/shipments/${mixed.id}/publication`, 'PUT', { published: false })
  assert.equal((await request(`/v1/shipments/${mixed.id}/like`, 'PUT', undefined, user)).json?.code, 404)
  const hiddenMedia = await fetch(origin + `/api/v1/files/${media[0].fileId}/download`, { headers: { Authorization: 'Bearer ' + user } })
  assert.ok(hiddenMedia.status !== 200 || hiddenMedia.headers.get('content-type')?.includes('application/json'))
  await ok(`/admin/shipments/${mixed.id}`, 'PUT', { content: stamp + ' 编辑后重新上架', mediaFileIds: media.map(m => m.fileId), published: true })
  assert.match((await ok(`/v1/shipments/${mixed.id}`, 'GET', undefined, user)).content, /重新上架/)
  passed('下架后不能互动或下载媒体；编辑和重新上架生效')
  if (process.argv.includes('--preview')) {
    created.splice(created.indexOf(mixed.id), 1)
    writeFileSync('.local/qa/shipment-preview.json', JSON.stringify({ id: mixed.id, contentPrefix: stamp, mediaFileIds: media.map(m => m.fileId) }))
    console.log(`Preview fixture retained for UI verification: ${mixed.id}`)
  }
  console.log(`${checks} integration checks passed`)
} finally {
  for (const id of created) await ok('/admin/shipments/' + id, 'DELETE')
}
