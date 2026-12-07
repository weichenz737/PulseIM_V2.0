<script setup lang="ts">
import { onBeforeUnmount, onMounted, reactive, ref } from 'vue'
import { ElMessage, ElMessageBox } from '@/utils/elementFeedback'
import { formatTime } from '@/utils/datetime'
import { fetchShipments, saveShipment, publishShipment, deleteShipment, uploadShipmentMedia, fetchShipmentComments, deleteShipmentComment, type ShipmentPost, type ShipmentMedia, type ShipmentComment } from '@/api/shipments'
import ShipmentMediaTile from '@/components/ShipmentMedia.vue'

interface DraftMedia extends ShipmentMedia { localUrl?: string; name?: string }
const loading = ref(false), posts = ref<ShipmentPost[]>([]), total = ref(0)
const query = reactive({ keyword: '', status: '', page: 1, size: 20 })
const actionBusy = ref(new Set<string>())
const editorOpen = ref(false), editingId = ref<string | null>(null), saving = ref(false), uploading = ref(false), progress = ref(0)
const form = reactive({ content: '', published: true, publisher: '回声出货', publisherAvatarFileId: '', privateComments: false, media: [] as DraftMedia[] })
const fileInput = ref<HTMLInputElement>()
const avatarInput = ref<HTMLInputElement>(), avatarLocalUrl = ref('')
const commentsOpen = ref(false), commentPost = ref<ShipmentPost | null>(null), comments = ref<ShipmentComment[]>([])
const commentsLoading = ref(false), commentsMore = ref(false), commentsCursor = ref<string | null>(null), commentsError = ref(false)
let commentRequest = 0
async function load() {
  loading.value = true
  try {
    const result = await fetchShipments({ page: query.page, size: query.size, keyword: query.keyword.trim() || undefined, published: query.status === '' ? undefined : query.status === 'published' })
    posts.value = result.list; total.value = result.total
  } catch(e) { ElMessage.error(e instanceof Error ? e.message : '出货列表加载失败') }
  finally { loading.value = false }
}
function clearAvatarPreview() { if (avatarLocalUrl.value) URL.revokeObjectURL(avatarLocalUrl.value); avatarLocalUrl.value = '' }
function clearDraft() { form.media.forEach(m => { if (m.localUrl) URL.revokeObjectURL(m.localUrl) }); form.media = []; clearAvatarPreview() }
function edit(post?: ShipmentPost) {
  clearDraft(); editingId.value = post?.id || null
  form.content = post?.content || ''; form.published = post?.published ?? true
  form.publisher = post?.publisher || '回声出货'; form.publisherAvatarFileId = post?.publisherAvatarFileId || ''; form.privateComments = post?.privateComments ?? false
  form.media = post?.media.map(m => ({ ...m })) || []; editorOpen.value = true
}
function closeEditor(done: () => void) {
  if (saving.value || uploading.value) { ElMessage.info('请等待当前操作完成'); return }
  done()
}
function removeMedia(index: number) {
  const [removed] = form.media.splice(index, 1)
  if (removed?.localUrl) URL.revokeObjectURL(removed.localUrl)
}
async function upload(event: Event) {
  const input = event.target as HTMLInputElement, files = Array.from(input.files || [])
  input.value = ''
  if (!files.length) return
  if (files.length + form.media.length > 9) { ElMessage.warning('每条出货最多9个图片或视频'); return }
  uploading.value = true
  try {
    for (const file of files) {
      if (!/^(image|video)\//.test(file.type)) { ElMessage.warning(`${file.name} 不是图片或视频`); continue }
      if (file.size > 200 * 1024 * 1024) { ElMessage.warning(`${file.name} 超过200MB`); continue }
      progress.value = 0
      try {
        const result = await uploadShipmentMedia(file, percent => { progress.value = percent })
        form.media.push({ fileId: String(result.fileId), kind: result.contentType.startsWith('video/') ? 'video' : 'image', localUrl: URL.createObjectURL(file), name: file.name })
      } catch(e) { ElMessage.error(e instanceof Error ? e.message : `${file.name} 上传失败`) }
    }
  } finally { uploading.value = false }
}
async function uploadAvatar(event: Event) {
  const input = event.target as HTMLInputElement, file = input.files?.[0]
  input.value = ''
  if (!file || uploading.value || saving.value) return
  if (!file.type.startsWith('image/') || file.size > 5 * 1024 * 1024) { ElMessage.warning('发布头像须为不超过5MB的图片'); return }
  uploading.value = true; progress.value = 0
  try {
    const result = await uploadShipmentMedia(file, percent => { progress.value = percent })
    clearAvatarPreview(); form.publisherAvatarFileId = String(result.fileId); avatarLocalUrl.value = URL.createObjectURL(file)
  } catch(e) { ElMessage.error(e instanceof Error ? e.message : '头像上传失败') }
  finally { uploading.value = false }
}
async function save() {
  if (saving.value || uploading.value) return
  if (!form.content.trim() && !form.media.length) { ElMessage.warning('请输入文字或上传图片、视频'); return }
  if (!form.publisher.trim()) { ElMessage.warning('请填写发布人名称'); return }
  saving.value = true
  try {
    await saveShipment(editingId.value, { content: form.content.trim(), mediaFileIds: form.media.map(m => m.fileId), published: form.published, publisher: form.publisher.trim(), publisherAvatarFileId: form.publisherAvatarFileId, privateComments: form.privateComments })
    ElMessage.success(form.published ? '出货内容已发布' : '出货内容已保存为下架状态')
    editorOpen.value = false; query.page = 1; await load()
  } catch(e) { ElMessage.error(e instanceof Error ? e.message : '保存失败') }
  finally { saving.value = false }
}
async function publication(post: ShipmentPost) {
  actionBusy.value.add(post.id)
  try { await publishShipment(post.id, !post.published); ElMessage.success(post.published ? '已下架' : '已上架'); await load() }
  catch(e) { ElMessage.error(e instanceof Error ? e.message : '操作失败') }
  finally { actionBusy.value.delete(post.id) }
}
async function remove(post: ShipmentPost) {
  try { await ElMessageBox.confirm('删除后，相关点赞和评论也会一并删除，确定继续吗？', '删除出货', { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }) }
  catch { return }
  actionBusy.value.add(post.id)
  try { await deleteShipment(post.id); ElMessage.success('已删除'); if (posts.value.length === 1 && query.page > 1) query.page--; await load() }
  catch(e) { ElMessage.error(e instanceof Error ? e.message : '删除失败') }
  finally { actionBusy.value.delete(post.id) }
}
function openComments(post: ShipmentPost) {
  commentRequest++; commentsLoading.value = false; commentPost.value = post; comments.value = []; commentsCursor.value = null; commentsMore.value = false
  commentsOpen.value = true; void loadComments()
}
async function loadComments() {
  if (!commentPost.value || commentsLoading.value) return
  const request = ++commentRequest
  commentsLoading.value = true; commentsError.value = false
  try {
    const result = await fetchShipmentComments(commentPost.value.id, commentsCursor.value || undefined)
    if (request !== commentRequest) return
    comments.value.push(...result.list.filter(c => !comments.value.some(old => old.id === c.id)))
    commentsMore.value = result.hasMore; commentsCursor.value = result.nextCursor
  } catch(e) { if (request === commentRequest) { commentsError.value = true; ElMessage.error(e instanceof Error ? e.message : '评论加载失败') } }
  finally { if (request === commentRequest) commentsLoading.value = false }
}
async function removeComment(comment: ShipmentComment) {
  const post = commentPost.value
  if (!post) return
  try { await ElMessageBox.confirm('确定删除这条评论吗？', '删除评论', { type: 'warning' }) } catch { return }
  try {
    await deleteShipmentComment(post.id, comment.id)
    if (commentPost.value?.id === post.id) comments.value = comments.value.filter(c => c.id !== comment.id)
    post.commentCount = Math.max(0, post.commentCount - 1); ElMessage.success('评论已删除')
  } catch(e) { ElMessage.error(e instanceof Error ? e.message : '删除失败') }
}
onMounted(load)
onBeforeUnmount(() => { commentRequest++; clearDraft() })
</script>

<template>
  <div class="shipments-admin">
    <section class="page-intro"><div><h2>出货管理</h2><p>发布图文、视频出货动态。APP 用户可查看、点赞和评论。</p></div><el-button type="primary" @click="edit()">发布出货</el-button></section>
    <el-card shadow="never">
      <div class="filters"><el-input v-model="query.keyword" placeholder="搜索出货文字" clearable @keyup.enter="query.page = 1; load()" /><el-select v-model="query.status" placeholder="全部状态" @change="query.page = 1; load()"><el-option label="全部状态" value="" /><el-option label="已上架" value="published" /><el-option label="已下架" value="hidden" /></el-select><el-button @click="query.page = 1; load()">查询</el-button><el-button @click="load">刷新</el-button></div>
      <el-table v-loading="loading" :data="posts" row-key="id" empty-text="暂无出货内容，点击“发布出货”添加">
        <el-table-column label="发布人" width="165"><template #default="{ row }"><div class="publisher-cell"><ShipmentMediaTile v-if="row.publisherAvatarFileId" :media="{ fileId: row.publisherAvatarFileId, kind: 'image' }" compact /><span>{{ row.publisher }}</span></div></template></el-table-column>
        <el-table-column label="出货内容" min-width="290"><template #default="{ row }"><p class="content-preview">{{ row.content || '图片 / 视频出货' }}</p><div class="row-media"><ShipmentMediaTile v-for="media in row.media.slice(0, 3)" :key="media.fileId" :media="media" compact /><span v-if="row.media.length > 3">共 {{ row.media.length }} 个媒体</span></div></template></el-table-column>
        <el-table-column label="状态" width="90"><template #default="{ row }"><el-tag :type="row.published ? 'success' : 'info'">{{ row.published ? '已上架' : '已下架' }}</el-tag></template></el-table-column>
        <el-table-column prop="likeCount" label="点赞" width="75" /><el-table-column prop="commentCount" label="评论" width="75" />
        <el-table-column label="评论可见性" width="110"><template #default="{ row }"><el-tag :type="row.privateComments ? 'warning' : 'info'">{{ row.privateComments ? '私密评论' : '公开评论' }}</el-tag></template></el-table-column>
        <el-table-column label="发布时间" width="165"><template #default="{ row }">{{ formatTime(row.createdAt) }}</template></el-table-column>
        <el-table-column label="操作" width="250" fixed="right"><template #default="{ row }"><el-button link type="primary" :disabled="actionBusy.has(row.id)" @click="edit(row)">编辑</el-button><el-button link type="primary" :disabled="actionBusy.has(row.id)" @click="publication(row)">{{ row.published ? '下架' : '上架' }}</el-button><el-button link type="primary" @click="openComments(row)">评论</el-button><el-button link type="danger" :disabled="actionBusy.has(row.id)" @click="remove(row)">删除</el-button></template></el-table-column>
      </el-table>
      <el-pagination v-model:current-page="query.page" :page-size="query.size" :total="total" layout="total, prev, pager, next" class="pagination" @current-change="load" />
    </el-card>
    <el-dialog v-model="editorOpen" :title="editingId ? '编辑出货' : '发布出货'" width="720px" :close-on-click-modal="false" :before-close="closeEditor" @closed="clearDraft">
      <el-form label-position="top">
        <el-form-item label="发布人名称" required><el-input v-model="form.publisher" maxlength="50" show-word-limit placeholder="填写 APP 展示的发布人名称" :disabled="saving" /></el-form-item>
        <el-form-item label="发布头像"><div class="publisher-editor"><ShipmentMediaTile v-if="form.publisherAvatarFileId" :media="{ fileId: form.publisherAvatarFileId, kind: 'image' }" :local-url="avatarLocalUrl" compact /><input ref="avatarInput" type="file" accept="image/*" hidden @change="uploadAvatar" /><el-button :disabled="saving || uploading" @click="avatarInput?.click()">{{ form.publisherAvatarFileId ? '更换头像' : '上传头像' }}</el-button><el-button v-if="form.publisherAvatarFileId" :disabled="saving || uploading" @click="form.publisherAvatarFileId = ''; clearAvatarPreview()">恢复默认头像</el-button><span>图片不超过5MB</span></div></el-form-item>
        <el-form-item label="出货文字"><el-input v-model="form.content" type="textarea" :rows="6" maxlength="5000" show-word-limit placeholder="填写本次出货的介绍、说明…" :disabled="saving" /></el-form-item>
        <el-form-item label="图片 / 视频"><div class="upload-area"><input ref="fileInput" type="file" accept="image/*,video/*" multiple hidden @change="upload" /><el-button :disabled="uploading || saving || form.media.length >= 9" @click="fileInput?.click()">选择图片或视频</el-button><span>最多9个，每个文件不超过200MB</span><el-progress v-if="uploading" :percentage="Math.min(100, progress)" /><p v-if="uploading">上传中，请稍候…</p><div class="draft-media"><div v-for="(media, index) in form.media" :key="media.fileId" class="draft-item"><ShipmentMediaTile :media="media" :local-url="media.localUrl" /><el-button size="small" type="danger" plain :disabled="uploading || saving" @click="removeMedia(index)">移除</el-button></div></div></div></el-form-item>
        <el-form-item label="发布状态"><el-switch v-model="form.published" active-text="上架" inactive-text="下架" :disabled="saving" /><p class="visibility-note">上架后，所有登录 APP 的用户均可查看。</p></el-form-item>
        <el-form-item label="私密评论"><el-switch v-model="form.privateComments" active-text="开启" inactive-text="关闭" :disabled="saving" /><p class="visibility-note">开启后，APP 用户只能查看自己发表的评论；管理员可查看和管理全部评论。此设置同时作用于已有评论。</p></el-form-item>
      </el-form>
      <template #footer><el-button :disabled="saving || uploading" @click="editorOpen = false">取消</el-button><el-button type="primary" :loading="saving" :disabled="uploading" @click="save">{{ form.published ? '保存并发布' : '保存' }}</el-button></template>
    </el-dialog>
    <el-dialog v-model="commentsOpen" title="出货评论" width="700px" @closed="commentRequest++">
      <p v-if="commentPost?.privateComments" class="visibility-note">已开启私密评论。以下为管理员可见的全部评论。</p>
      <el-table v-loading="commentsLoading" :data="comments" row-key="id" :empty-text="commentsError ? '评论加载失败' : '暂无评论'"><el-table-column prop="nickname" label="用户" width="110" /><el-table-column prop="content" label="评论内容" min-width="220" /><el-table-column label="时间" width="155"><template #default="{ row }">{{ formatTime(row.createdAt) }}</template></el-table-column><el-table-column label="操作" width="80"><template #default="{ row }"><el-button link type="danger" @click="removeComment(row)">删除</el-button></template></el-table-column></el-table>
      <el-button v-if="commentsMore || commentsError" class="more-comments" :loading="commentsLoading" @click="loadComments">{{ commentsError ? '重新加载' : '加载更多评论' }}</el-button>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-intro { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 20px; }.page-intro h2 { margin: 0 0 8px; }.page-intro p { margin: 0; color: var(--el-text-color-secondary); font-size: 14px; }
.filters { display: flex; gap: 12px; flex-wrap: wrap; margin-bottom: 18px; }.filters .el-input { width: 280px; }.filters .el-select { width: 150px; }
.content-preview { margin: 0 0 8px; white-space: pre-wrap; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.row-media { display: flex; align-items: center; gap: 6px; }.row-media span { font-size: 12px; color: var(--el-text-color-secondary); }
.pagination { margin-top: 20px; justify-content: flex-end; }.upload-area { width: 100%; }.upload-area > span { margin-left: 12px; color: var(--el-text-color-secondary); font-size: 12px; }.el-progress { margin-top: 12px; }
.draft-media { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 12px; margin-top: 14px; }.draft-item { min-width: 0; }.draft-item > .el-button { margin-top: 6px; }
.visibility-note { width: 100%; margin: 4px 0 0; color: var(--el-text-color-secondary); font-size: 12px; }.more-comments { display: block; margin: 14px auto 0; }
.publisher-cell, .publisher-editor { display: flex; align-items: center; gap: 10px; }.publisher-cell span { overflow-wrap: anywhere; }.publisher-cell :deep(.shipment-media) { width: 36px; height: 36px; flex-shrink: 0; border-radius: 50%; }.publisher-editor { flex-wrap: wrap; }.publisher-editor > span { color: var(--el-text-color-secondary); font-size: 12px; }
@media(max-width: 650px) { .draft-media { grid-template-columns: repeat(2,minmax(0,1fr)); }.page-intro { align-items: flex-start; } }
</style>
