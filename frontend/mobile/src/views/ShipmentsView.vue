<script setup lang="ts">
import { onActivated, onDeactivated, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showToast } from 'vant'
import { showImagePreview } from '@/utils/imagePreview'
import { fileDownloadUrl } from '@/api/file'
import { fetchShipments, setShipmentLike, fetchShipmentComments, addShipmentComment, type ShipmentPost, type ShipmentComment } from '@/api/shipments'
import ShipmentMedia from '@/components/ShipmentMedia.vue'
import ShipmentPublisherAvatar from '@/components/ShipmentPublisherAvatar.vue'
import { nativeClipboard } from '@/native'
import UserAvatar from '@/components/UserAvatar.vue'
import { useUserStore } from '@/stores/user'

const router = useRouter()
const user = useUserStore()
const initialized = ref(false)
const feedPage = ref<HTMLElement | null>(null)
const atTop = ref(true)
let lastScrollTop = 0
function syncScrollPosition() {
  lastScrollTop = feedPage.value?.scrollTop || 0
  atTop.value = lastScrollTop <= 1
}
function onFeedScroll() {
  const previousTop = lastScrollTop
  syncScrollPosition()
  const page = feedPage.value
  if (page && page.scrollTop > previousTop && page.scrollHeight - page.scrollTop - page.clientHeight < 300
      && active && initialized.value && hasMore.value && !failed.value && !loading.value && !refreshing.value) void load()
}
function returnToTop(smooth = true) {
  feedPage.value?.scrollTo({ top: 0, behavior: smooth && !window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'smooth' : 'auto' })
}
let feedRequest = 0, active = true
const posts = ref<ShipmentPost[]>([]), loading = ref(false), refreshing = ref(false), failed = ref(false)
const hasMore = ref(true), cursor = ref<string | null>(null), likeBusy = ref(new Set<string>())
const commentsOpen = ref(false), activePost = ref<ShipmentPost | null>(null), comments = ref<ShipmentComment[]>([])
const commentsLoading = ref(false), commentsFailed = ref(false), commentsMore = ref(false), commentsCursor = ref<string | null>(null)
const content = ref(''), sending = ref(false)
let commentsRequest = 0
const sortComments = () => comments.value.sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id))
const date = (value: string) => new Date(value).toLocaleString('zh-CN', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })
async function copyContent(post: ShipmentPost) {
  try { await nativeClipboard.writeText(post.content); showToast('出货文本已复制') }
  catch { showToast('复制失败，请重试') }
}
async function load(reset = false) {
  if (loading.value) { refreshing.value = false; return }
  if (!user.userId) return
  const request = ++feedRequest, ownerId = user.userId
  loading.value = true; failed.value = false
  try {
    const page = await fetchShipments(reset ? undefined : cursor.value || undefined)
    if (request !== feedRequest || ownerId !== user.userId) return
    posts.value = reset ? page.list : [...posts.value, ...page.list.filter(p => !posts.value.some(old => old.id === p.id))]
    hasMore.value = page.hasMore; cursor.value = page.nextCursor
  } catch { if (request === feedRequest) { failed.value = true; showToast('出货列表加载失败，请重试') } }
  finally { if (request === feedRequest) { loading.value = false; refreshing.value = false; initialized.value = true } }
}
async function like(post: ShipmentPost) {
  if (likeBusy.value.has(post.id)) return
  likeBusy.value.add(post.id)
  try { Object.assign(post, await setShipmentLike(post.id, !post.likedByMe)) }
  catch (e) { showToast(e instanceof Error ? e.message : '操作失败，请重试') }
  finally { likeBusy.value.delete(post.id) }
}
function preview(post: ShipmentPost, index: number) {
  const images = post.media.filter(m => m.kind === 'image')
  const selected = post.media[index]
  showImagePreview({
    images: images.map(m => fileDownloadUrl(m.fileId, 'original')),
    startPosition: images.findIndex(m => m.fileId === selected?.fileId),
    prefetchAdjacent: false,
  })
}
function openComments(post: ShipmentPost) {
  commentsRequest++; commentsLoading.value = false
  activePost.value = post; comments.value = []; commentsCursor.value = null; content.value = ''; commentsMore.value = false
  commentsOpen.value = true; void loadComments()
}
async function loadComments() {
  const post = activePost.value
  if (!post || commentsLoading.value) return
  const request = ++commentsRequest
  commentsLoading.value = true; commentsFailed.value = false
  try {
    const page = await fetchShipmentComments(post.id, commentsCursor.value || undefined)
    if (request !== commentsRequest) return
    const visibilityChanged = post.privateComments !== page.privateComments
    if (visibilityChanged) comments.value = []
    post.privateComments = page.privateComments; post.commentCount = page.commentCount
    if (visibilityChanged && commentsCursor.value) {
      commentsCursor.value = null; commentsLoading.value = false; void loadComments(); return
    }
    comments.value = [...comments.value, ...page.list.filter(c => !comments.value.some(old => old.id === c.id))]
    sortComments()
    commentsCursor.value = page.nextCursor; commentsMore.value = page.hasMore
  } catch { if (request === commentsRequest) commentsFailed.value = true }
  finally { if (request === commentsRequest) commentsLoading.value = false }
}
async function send() {
  const post = activePost.value, text = content.value.trim()
  if (!post || !text || sending.value) return
  sending.value = true
  try {
    const comment = await addShipmentComment(post.id, text)
    post.commentCount++
    if (activePost.value?.id === post.id) { comments.value.push(comment); sortComments(); content.value = '' }
    showToast('评论成功')
  } catch(e) { showToast(e instanceof Error ? e.message : '评论失败，请重试') }
  finally { sending.value = false }
}
onMounted(() => { void load(true) })
onActivated(() => { active = true; if (!initialized.value && !loading.value) void load(true) })
onDeactivated(() => { active = false; commentsOpen.value = false; commentsRequest++ })
watch(() => user.userId, () => {
  feedRequest++; commentsRequest++; posts.value = []; cursor.value = null; hasMore.value = true
  loading.value = false; refreshing.value = false; initialized.value = false; commentsOpen.value = false
  activePost.value = null; comments.value = []; content.value = ''; failed.value = false
  if (active && user.userId) void load(true)
})
</script>

<template>
  <div ref="feedPage" class="shipments-page discover-page" @scroll.passive="onFeedScroll" @touchstart.capture.passive="syncScrollPosition">
    <header class="pulse-page-nav page-header tab-home-header home-tab-header">
      <h1 class="page-title">发现</h1>
      <div class="home-tab-actions"><button type="button" class="icon-btn" aria-label="扫一扫" title="扫一扫" @click="router.push({ name: 'Scan' })"><AppIcon name="scan" :size="24" /></button></div>
    </header>
    <AppPullRefresh v-model="refreshing" :disabled="!atTop || loading" @refresh="load(true)">
      <main class="feed">
        <p class="feed-caption">最新出货 · 图文与视频</p>
        <div v-if="!initialized && !posts.length" class="initial-skeleton" role="status" aria-label="正在加载出货">
          <div v-for="index in 2" :key="index" class="post skeleton-post" aria-hidden="true"><div class="skeleton-heading" /><div class="skeleton-line" /><div class="skeleton-line short" /><div class="skeleton-media" /></div>
        </div>
        <div v-else-if="failed && !posts.length" class="state"><p>暂时无法加载出货内容</p><button type="button" @click="load(true)">重新加载</button></div>
        <div v-else-if="!posts.length" class="state"><AppIcon name="inventory_2" :size="48" /><h2>暂无出货内容</h2><p>有新的出货动态时，会展示在这里</p></div>
        <article v-for="post in posts" :key="post.id" class="post">
          <div class="post-heading"><ShipmentPublisherAvatar :file-id="post.publisherAvatarFileId" :name="post.publisher" /><div class="publisher-info"><strong>{{ post.publisher }}</strong><time :datetime="post.createdAt">{{ date(post.createdAt) }}</time></div><span class="official">官方发布</span></div>
          <p v-if="post.content" class="post-content">{{ post.content }}</p>
          <div v-if="post.media.length" class="media-grid" :class="{ single: post.media.length === 1 }"><ShipmentMedia v-for="(media, index) in post.media" :key="media.fileId" :media="media" :single="post.media.length === 1" @preview="preview(post, index)" /></div>
          <div class="post-actions">
            <button v-if="post.content" type="button" aria-label="复制出货文本" @click="copyContent(post)"><AppIcon name="content_copy" :size="20" /><span>复制</span></button>
            <button type="button" :class="{ liked: post.likedByMe }" :aria-pressed="post.likedByMe" :aria-label="post.likedByMe ? '取消点赞' : '点赞'" :disabled="likeBusy.has(post.id)" @click="like(post)"><AppIcon name="thumb_up" :size="20" /><span>{{ post.likedByMe ? '已赞' : '点赞' }}<template v-if="post.likeCount"> {{ post.likeCount }}</template></span></button>
            <button type="button" aria-label="查看和发表评论" @click="openComments(post)"><AppIcon name="chat_bubble_outline" :size="20" /><span>评论<template v-if="post.commentCount"> {{ post.commentCount }}</template></span></button>
          </div>
        </article>
        <div v-if="posts.length && (hasMore || failed)" class="feed-pagination" role="status" aria-live="polite">
          <button v-if="failed" type="button" class="load-more" :disabled="loading" @click="load()">加载失败，点击重试</button>
          <span v-else>{{ loading ? '加载中…' : '上滑加载更多' }}</span>
        </div>
        <p v-else-if="posts.length" class="end">已显示全部出货内容</p>
      </main>
    </AppPullRefresh>
    <div v-if="!commentsOpen" class="feed-tools" role="group" aria-label="出货列表操作">
      <button type="button" aria-label="返回顶部" @click="returnToTop()"><AppIcon name="expand_less" :size="22" /><span>顶部</span></button>
    </div>
    <AppBottomSheet v-model:show="commentsOpen" :style="{ top: 'calc(var(--pulse-keyboard-base-height, 100vh) * 0.22)', bottom: 'var(--pulse-keyboard-offset, 0px)', height: 'auto', overflow: 'hidden' }" :close-on-click-overlay="!sending" @closed="commentsRequest++">
      <section class="comments-sheet">
        <div class="sheet-title"><h2>评论 {{ activePost?.commentCount || '' }}</h2><button type="button" aria-label="关闭评论" :disabled="sending" @click="commentsOpen = false">关闭</button></div>
        <form class="comment-form" @submit.prevent="send"><label class="sr-only" for="shipment-comment">评论内容</label><textarea id="shipment-comment" v-model="content" placeholder="说点什么…" maxlength="500" rows="2" :disabled="sending" /><button type="submit" :disabled="!content.trim() || sending">{{ sending ? '发送中' : '发送' }}</button></form>
        <div class="comments-list">
          <p v-if="commentsLoading && !comments.length" class="state">正在加载评论…</p>
          <div v-else-if="commentsFailed" class="state"><button type="button" @click="loadComments">评论加载失败，点击重试</button></div>
          <p v-else-if="!comments.length" class="state">暂无评论，来说两句吧</p>
          <article v-for="comment in comments" :key="comment.id" class="comment"><UserAvatar :src="comment.avatarUrl" :name="comment.nickname" :user-id="comment.userId" :size="34" /><div><strong>{{ comment.nickname || '用户' }}</strong><p>{{ comment.content }}</p><time>{{ date(comment.createdAt) }}</time></div></article>
          <button v-if="commentsMore" type="button" class="load-more" :disabled="commentsLoading" @click="loadComments">{{ commentsLoading ? '加载中…' : '加载更多评论' }}</button>
        </div>
      </section>
    </AppBottomSheet>
  </div>
</template>

<style scoped>
.shipments-page {
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  background: var(--pulse-page-bg);
}
.feed { padding: 0 16px calc(140px + var(--pulse-safe-bottom, env(safe-area-inset-bottom, 0px))); min-height: 80dvh; }
.feed-pagination { padding: 14px 0; text-align: center; font-size: 13px; color: var(--pulse-text-secondary); }
.feed-tools { position: fixed; right: max(16px, var(--pulse-safe-right, 0px)); bottom: calc(var(--pulse-tabbar-row-height, 56px) + 20px + var(--pulse-safe-bottom, env(safe-area-inset-bottom, 0px))); z-index: 40; display: flex; flex-direction: column; gap: 10px; }
.feed-tools button { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px; width: 52px; min-height: 52px; padding: 6px 3px; border: 1px solid var(--pulse-outline-variant, #dce7f4); border-radius: 16px; background: var(--pulse-surface-container); color: var(--pulse-primary); box-shadow: 0 3px 14px #00000014; font: inherit; font-size: 11px; }
.feed-tools button:disabled { opacity: .5; }
.feed-caption, .end { font-size: 12px; color: var(--pulse-text-secondary); padding: 8px 2px 14px; margin: 0; }
.post { margin-bottom: 16px; padding: 16px; background: var(--pulse-surface-container); border: 1px solid var(--pulse-outline-variant, #dce7f4); border-radius: 18px; }
.post-heading { display: flex; align-items: center; gap: 10px; }
.publisher-info { min-width: 0; flex: 1; }.publisher-info strong { overflow-wrap: anywhere; }.official { flex-shrink: 0; }
.post-heading strong { display: block; font-size: 15px; color: var(--pulse-text); }
time { display: block; font-size: 12px; margin-top: 4px; color: var(--pulse-text-secondary); }
.official { margin-left: auto; font-size: 11px; color: var(--pulse-primary); background: var(--pulse-surface-high); padding: 4px 7px; border-radius: 6px; }
.post-content { white-space: pre-wrap; overflow-wrap: anywhere; color: var(--pulse-text); font-size: var(--pulse-font-body, 15px); line-height: 1.7; margin: 14px 0; }
.media-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 5px; margin-top: 14px; }
.media-grid.single { grid-template-columns: 1fr; max-width: 420px; }
.post-actions { display: flex; justify-content: flex-end; gap: 24px; border-top: 1px solid var(--pulse-outline-variant, #e6edf5); margin-top: 14px; padding-top: 12px; }
.post-actions button { display: flex; align-items: center; gap: 6px; padding: 4px; border: 0; background: transparent; color: var(--pulse-text-secondary); font-size: 13px; }
.post-actions .liked { color: var(--pulse-primary); }
.state { text-align: center; padding: 42px 12px; color: var(--pulse-text-secondary); }
.state h2 { font-size: 17px; color: var(--pulse-text); }.state p { font-size: 14px; }
.load-more, .state button { min-height: 44px; box-sizing: border-box; display: block; margin: 12px auto; border: 0; background: var(--pulse-surface-high); color: var(--pulse-primary); border-radius: 10px; padding: 12px 18px; }
.end { text-align: center; }
.skeleton-heading, .skeleton-line, .skeleton-media { background: var(--pulse-surface-high); border-radius: 8px; }
.skeleton-heading { width: 52%; height: 42px; margin-bottom: 16px; }
.skeleton-line { width: 100%; height: 16px; margin-bottom: 10px; }.skeleton-line.short { width: 68%; }
.skeleton-media { height: 0; padding-top: 50%; margin: 16px 0; }
.shipments-page, .feed { overflow-anchor: none; }
.comments-sheet { display: flex; flex-direction: column; height: 100%; min-height: 0; overflow: hidden; color: var(--pulse-text); background: var(--pulse-page-bg); }
.sheet-title { display: flex; flex-shrink: 0; align-items: center; justify-content: space-between; padding: 16px; border-bottom: 1px solid var(--pulse-outline-variant, #e6edf5); }
.sheet-title h2 { margin: 0; font-size: 17px; }.sheet-title button { background: transparent; border: 0; color: var(--pulse-primary); }
.comments-list { flex: 1; overflow-y: auto; min-height: 0; overscroll-behavior-y: contain; padding: 0 16px max(12px, var(--pulse-safe-bottom, env(safe-area-inset-bottom, 0px))); }
.comment { display: flex; gap: 10px; padding: 16px 0; border-bottom: 1px solid var(--pulse-outline-variant, #e6edf5); }
.comment > div { min-width: 0; flex: 1; }.comment strong { font-size: 13px; }.comment p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 6px 0; font-size: 14px; line-height: 1.6; }
.comment-form { display: flex; flex-shrink: 0; align-items: center; gap: 10px; margin: 0; padding: 12px 16px; border-bottom: 1px solid var(--pulse-outline-variant, #e6edf5); }
.comment-form textarea { min-width: 0; flex: 1; border: 1px solid var(--pulse-outline-variant, #dce7f4); border-radius: 12px; padding: 10px; resize: none; background: var(--pulse-surface-container); color: var(--pulse-text); font: inherit; font-size: 14px; }
.comment-form button { background: var(--pulse-primary); color: white; border: 0; border-radius: 10px; padding: 12px 16px; }.comment-form button:disabled { opacity: .45; }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0,0,0,0); }
</style>
