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
const versionFor = id => Number(execFileSync('docker', ['exec', 'echoim-redis-1', 'redis-cli', 'GET', authKey + id], { encoding: 'utf8' }).trim() || 0)
function token(id, role) {
  const bits = Buffer.byteLength(env.JWT_SECRET) >= 64 ? 512 : Buffer.byteLength(env.JWT_SECRET) >= 48 ? 384 : 256
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const now = Math.floor(Date.now() / 1000)
  const data = encode({ alg: `HS${bits}`, typ: 'JWT' }) + '.' + encode({ uid: id, sub: String(id), role, authVersion: role === 'USER' ? versionFor(id) : 0, iat: now, exp: now + 600 })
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

const otherId = Number(sql(`SELECT id FROM sys_user WHERE status=1 AND NOT file_transfer_assistant AND id<>${userId} ORDER BY id LIMIT 1`))
assert.ok(otherId)
const other = token(otherId, 'USER'), created = []
try {
  const form = new FormData()
  form.append('file', new Blob([readFileSync('.local/qa/shipment-test.png')], {type:'image/png'}), 'publisher-test.png')
  const avatar = await ok('/admin/shipments/media', 'POST', form)
  let post = await ok('/admin/shipments','POST',{content:'[自动验证] 自定义发布人与私密评论',mediaFileIds:[avatar.fileId],published:true,publisher:'验证发布人',publisherAvatarFileId:avatar.fileId,privateComments:false})
  created.push(post.id)
  assert.equal(post.publisher,'验证发布人');assert.equal(post.publisherAvatarFileId,avatar.fileId);assert.equal(post.privateComments,false)
  const ids = [[],[]]
  for(let i=0;i<12;i++) {
    ids[0].push((await ok(`/v1/shipments/${post.id}/comments`,'POST',{content:`用户一评论 ${i}`},user)).id)
    ids[1].push((await ok(`/v1/shipments/${post.id}/comments`,'POST',{content:`用户二评论 ${i}`},other)).id)
  }
  assert.equal((await ok(`/v1/shipments/${post.id}`,'GET',undefined,user)).commentCount,24)
  let publicComments=await ok(`/v1/shipments/${post.id}/comments?size=10`,'GET',undefined,user)
  assert.ok(publicComments.list.some(c=>c.userId===String(otherId)))
  const update={content:post.content,mediaFileIds:[avatar.fileId],published:true,publisher:post.publisher,publisherAvatarFileId:avatar.fileId,privateComments:true}
  await ok(`/admin/shipments/${post.id}`,'PUT',update)
  for(const [credential,owner,expected] of [[user,userId,ids[0]],[other,otherId,ids[1]]]) {
    const detail=await ok(`/v1/shipments/${post.id}`,'GET',undefined,credential)
    assert.equal(detail.commentCount,12);assert.equal(detail.privateComments,true)
    const feed=await ok('/v1/shipments','GET',undefined,credential)
    assert.equal(feed.list.find(p=>p.id===post.id).commentCount,12)
    const first=await ok(`/v1/shipments/${post.id}/comments?size=10`,'GET',undefined,credential)
    assert.equal(first.privateComments,true);assert.equal(first.commentCount,12);assert.equal(first.list.length,10);assert.equal(first.hasMore,true)
    const second=await ok(`/v1/shipments/${post.id}/comments?afterId=${first.nextCursor}&size=10`,'GET',undefined,credential)
    assert.equal(second.list.length,2);assert.equal(second.hasMore,false)
    assert.deepEqual([...first.list,...second.list].map(c=>c.id),expected)
    assert.ok([...first.list,...second.list].every(c=>c.userId===String(owner)))
  }
  assert.equal((await ok(`/admin/shipments/${post.id}/comments`)).list.length,24)
  assert.equal((await ok('/admin/shipments')).list.find(p=>p.id===post.id).commentCount,24)
  post=await ok(`/admin/shipments/${post.id}`,'PUT',{content:post.content,mediaFileIds:[avatar.fileId],published:true})
  assert.equal(post.privateComments,true);assert.equal(post.publisher,'验证发布人');assert.equal(post.publisherAvatarFileId,avatar.fileId)
  const download=await fetch(origin+`/api/v1/files/${avatar.fileId}/download?variant=thumb`,{headers:{Authorization:`Bearer ${user}`}})
  assert.equal(download.status,200);assert.match(download.headers.get('content-type'),/^image\//)
  assert.ok((await download.arrayBuffer()).byteLength>0)
  await ok(`/admin/shipments/${post.id}`,'PUT',{...update,privateComments:false,publisher:'修改后发布人',publisherAvatarFileId:''})
  const open=await ok(`/v1/shipments/${post.id}/comments?size=10`,'GET',undefined,user)
  assert.equal(open.privateComments,false);assert.equal(open.commentCount,24);assert.ok(open.list.some(c=>c.userId===String(otherId)))
  const bad=await request(`/admin/shipments/${post.id}`,'PUT',{...update,publisher:'x'.repeat(51)})
  assert.notEqual(bad.json?.code,0)
  const video=new FormData();video.append('file',new Blob([readFileSync('.local/qa/shipment-test.mp4')],{type:'video/mp4'}),'invalid-avatar.mp4')
  const videoFile=await ok('/admin/shipments/media','POST',video)
  assert.notEqual((await request(`/admin/shipments/${post.id}`,'PUT',{...update,publisherAvatarFileId:videoFile.fileId})).json?.code,0)
  const result={customPublisher:true,avatarUploadAndAuthorizedDownload:true,privatePagination:[10,2],usersIsolated:2,privateVisibleCount:12,adminCount:24,oldClientPreservesSettings:true,publicToggleRestoresComments:true,invalidAvatarAndNameRejected:true}
  writeFileSync('.local/qa/shipment-privacy-result.json',JSON.stringify(result,null,2));console.log(JSON.stringify(result))
} finally { for(const id of created)await ok(`/admin/shipments/${id}`,'DELETE') }
