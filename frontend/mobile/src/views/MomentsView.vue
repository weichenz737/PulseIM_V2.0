<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, onActivated, onDeactivated, nextTick, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import {
  showToast,
  showConfirmDialog,
  showDialog,
  type ActionSheetAction,
} from 'vant'
import {
  fetchMomentsPage,
  fetchUserMomentsPage,
  markMomentsSeen,
  isVideoUrl,
  toggleMomentLike,
  toggleMomentFavorite,
  deleteMoment,
  updateMomentVisibility,
  type MomentItem,
  type MomentPage,
} from '@/api/moments'
import { fetchContacts, fetchUserProfile, type UserProfile } from '@/api/contact'
import { showImagePreview } from '@/utils/imagePreview'
import MomentsCoverProfile from '@/components/MomentsCoverProfile.vue'
import { fileDownloadUrl, resolveFileUrl, extractChatFileId } from '@/api/file'
import { openMomentImagePreview } from '@/utils/momentImagePreview'
import { useUserStore } from '@/stores/user'
import { useDiscoverStore } from '@/stores/discover'
import { openMediaVideoPreview } from '@/composables/useMediaVideoPreview'
import MomentComments from '@/components/MomentComments.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import { smartBack } from '@/utils/navBack'
import { createMomentMediaCacheGuard, getStableMomentMedia, loadMomentMediaWithRetry } from '@/utils/momentMedia'
import defaultMomentsCover from '@/assets/moments-cover.jpg'
import OwnMomentsCover from '@/components/OwnMomentsCover.vue'
import { storeToRefs } from 'pinia'
import { createPageRefresh } from '@/utils/pageRefresh'
import { MOMENTS_CHANGED_EVENT } from '@/utils/momentsUpdates'

const props = defineProps<{ ownOnly?: boolean; profileUserId?: string }>()

const friendProfile = ref<UserProfile | null>(null)
const friendCoverUrl = ref('')
let friendCoverSequence = 0
const friendMode = computed(() => Boolean(props.profileUserId))
const pageTitle = computed(() => friendMode.value
  ? `${friendProfile.value?.nickname || '好友'}的朋友圈`
  : props.ownOnly ? '我的朋友圈' : '朋友圈')

const router = useRouter()
const route = useRoute()
const userStore = useUserStore()
const discover = useDiscoverStore()
const { interactionUnread } = storeToRefs(discover)
const moments = ref<MomentItem[]>([])
const momentsPage = ref<HTMLElement | null>(null)
const atTop = ref(true)
const loadingMore = ref(false)
const hasMore = ref(false)
const nextCursor = ref<string | null>(null)
const moreError = ref('')
const localMediaUrls = ref<Record<string, string>>({})
const loading = ref(true)
const refreshing = ref(false)
const coverRef = ref<InstanceType<typeof OwnMomentsCover> | null>(null)
const highlightPostId = ref('')
const mediaCacheGuard = createMomentMediaCacheGuard()
const readyMedia = ref<Record<string, string>>({})
const failedMedia = ref<Record<string, string>>({})
let pageActive = true
let hasLoaded = false
let loadSequence = 0
let firstActivation = true
const pageRefresh = createPageRefresh(() => loadMoments())
let lastFeedScrollTop = 0

function syncScrollPosition() {
  lastFeedScrollTop = momentsPage.value?.scrollTop || 0
  atTop.value = lastFeedScrollTop <= 1
}

function onFeedScroll(event: Event) {
  const page = event.currentTarget as HTMLElement
  const previousTop = lastFeedScrollTop
  syncScrollPosition()
  if (page.scrollTop > previousTop && page.scrollHeight - page.scrollTop - page.clientHeight < 400
      && !moreError.value) void loadMoreMoments()
}

function mediaKey(item: MomentItem, index: number): string {
  return `${item.id}:${index}:${item.mediaFileIds?.[index] || item.images[index]}`
}
function mediaSrc(item: MomentItem, index: number): string {
  const id = item.mediaFileIds?.[index]
  if (!id) return item.images[index] || ''
  const kind = item.mediaTypes?.[index] === 'video' ? 'video' : 'image'
  return localMediaUrls.value[mediaKey(item, index)]
    || getStableMomentMedia(id, kind, kind === 'video' ? 'thumb' : 'preview')?.url || ''
}
function onMediaLoad(item: MomentItem, index: number, event: Event) {
  const image = event.target as HTMLImageElement
  const key = mediaKey(item, index)
  readyMedia.value[key] = image.currentSrc || image.getAttribute('src') || ''
  delete failedMedia.value[key]
}
function onMediaError(item: MomentItem, index: number, event: Event) {
  const key = mediaKey(item, index)
  delete readyMedia.value[key]
  failedMedia.value[key] = (event.target as HTMLImageElement).getAttribute('src') || ''
}
async function warmMomentMedia(list: MomentItem[]) {
  const sequence = loadSequence
  // Retain only the current feed, so refreshing a kept page cannot pin every
  // image ever seen or grow its presentation state without a bound.
  const keys = new Set(list.flatMap(item => (item.images || []).map((_, index) => mediaKey(item, index))))
  for (const state of [localMediaUrls.value, readyMedia.value, failedMedia.value]) {
    for (const key of Object.keys(state)) if (!keys.has(key)) delete state[key]
  }
  if (!friendMode.value) mediaCacheGuard.retain(list.flatMap(item => item.mediaFileIds || []))
  await Promise.all(list.flatMap((item) => (item.images || []).map(async (source, index) => {
    const fileId = item.mediaFileIds?.[index]
    const key = mediaKey(item, index)
    if (!fileId) return
    const kind = item.mediaTypes?.[index] === 'video' ? 'video' : 'image'
    const variant = kind === 'video' ? 'thumb' : 'preview'
    const stable = getStableMomentMedia(fileId, kind, variant)
    if (stable) {
      mediaCacheGuard.onLoaded(fileId, stable.variant)
      localMediaUrls.value[key] = stable.url
      return
    }
    delete localMediaUrls.value[key]
    try {
      const cacheSource = kind === 'video' ? (source || fileDownloadUrl(fileId, 'thumb')) : fileDownloadUrl(fileId, 'preview')
      const cached = await loadMomentMediaWithRetry(fileId, kind, variant, cacheSource, undefined,
        (loadedVariant) => { if (sequence === loadSequence) mediaCacheGuard.onLoaded(fileId, loadedVariant) })
      if (cached && sequence === loadSequence) localMediaUrls.value[key] = cached
    } catch { /* show a placeholder for unavailable protected media */ }
  })))
}

const commentOpenId = ref('')

const sheetVisible = ref(false)
const sheetActions = ref<ActionSheetAction[]>([])
let sheetResolve: ((name: string | null) => void) | null = null
let momentLongPressTimer: ReturnType<typeof setTimeout> | null = null
let momentLongPressMoved = false
let momentLongPressOpened = false

function openActionSheet(actions: ActionSheetAction[]): Promise<string | null> {
  return new Promise((resolve) => {
    sheetResolve?.(null)
    sheetResolve = resolve
    sheetActions.value = actions
    sheetVisible.value = true
  })
}

function onSheetSelect(action: ActionSheetAction) {
  sheetVisible.value = false
  const resolve = sheetResolve
  sheetResolve = null
  resolve?.(action.name || null)
}

function onSheetCancel() {
  // The overlay and cancel button both settle the pending selection.
  sheetVisible.value = false
  const resolve = sheetResolve
  sheetResolve = null
  resolve?.(null)
}

function bd09ToGcj02(latitude: number, longitude: number) {
  const x = longitude - 0.0065
  const y = latitude - 0.006
  const z = Math.sqrt(x * x + y * y) - 0.00002 * Math.sin(y * Math.PI)
  const theta = Math.atan2(y, x) - 0.000003 * Math.cos(x * Math.PI)
  return { latitude: z * Math.sin(theta), longitude: z * Math.cos(theta) }
}

function openMapWithFallback(appUrl: string, webUrl: string) {
  const mobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)
  if (!mobile) {
    window.open(webUrl, '_blank', 'noopener')
    return
  }
  let opened = false
  const onHidden = () => {
    if (document.hidden) opened = true
  }
  document.addEventListener('visibilitychange', onHidden)
  window.location.href = appUrl
  window.setTimeout(() => {
    document.removeEventListener('visibilitychange', onHidden)
    if (!opened && !document.hidden) window.location.href = webUrl
  }, 1300)
}

async function openMomentLocation(item: MomentItem) {
  const latitude = Number(item.latitude)
  const longitude = Number(item.longitude)
  const name = item.locationName || '动态位置'
  const address = item.locationAddress || name
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    await showDialog({ title: name, message: address, confirmButtonText: '知道了' })
    return
  }
  try {
    await showConfirmDialog({
      title: name,
      message: `${address}\n经纬度：${latitude.toFixed(6)}, ${longitude.toFixed(6)}`,
      confirmButtonText: '选择地图',
      cancelButtonText: '关闭',
    })
  } catch {
    return
  }
  const selected = await openActionSheet([
    { name: '高德地图' },
    { name: '百度地图' },
    { name: '腾讯地图' },
  ])
  if (!selected) return
  if (selected === '百度地图') {
    const query = new URLSearchParams({
      location: `${latitude.toFixed(6)},${longitude.toFixed(6)}`,
      title: name,
      content: address,
      output: 'html',
      src: 'webapp.PulseIM',
    })
    openMapWithFallback(`baidumap://map/marker?${query.toString()}`, `https://api.map.baidu.com/marker?${query.toString()}`)
    return
  }
  const point = bd09ToGcj02(latitude, longitude)
  const lat = point.latitude.toFixed(6)
  const lon = point.longitude.toFixed(6)
  if (selected === '高德地图') {
    const appQuery = new URLSearchParams({ sourceApplication: 'PulseIM', poiname: name, lat, lon, dev: '0' })
    const webQuery = new URLSearchParams({ position: `${lon},${lat}`, name, src: 'PulseIM', coordinate: 'gaode', callnative: '0' })
    const scheme = /iPhone|iPad|iPod/i.test(navigator.userAgent) ? 'iosamap://viewMap' : 'androidamap://viewMap'
    openMapWithFallback(`${scheme}?${appQuery.toString()}`, `https://uri.amap.com/marker?${webQuery.toString()}`)
    return
  }
  const query = new URLSearchParams({
    marker: `coord:${lat},${lon};title:${name};addr:${address}`,
    referer: 'PulseIM',
  })
  openMapWithFallback(`qqmap://map/marker?${query.toString()}`, `https://apis.map.qq.com/uri/v1/marker?${query.toString()}`)
}

function formatTime(iso: string): string {
  const d = new Date(iso)
  const now = new Date()
  const diff = now.getTime() - d.getTime()
  if (diff < 3600000) return `${Math.max(1, Math.floor(diff / 60000))} 分钟前`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`
  if (diff < 172800000) return '昨天'
  return `${d.getMonth() + 1}月${d.getDate()}日`
}

function visibilityTag(item: MomentItem): string {
  if (item.visibility === 1) return '仅自己'
  if (item.visibility === 2) return '部分可见'
  return ''
}

function isMine(item: MomentItem) {
  return item.mine === true || String(item.userId) === String(userStore.userId)
}

function openProfile(userId?: string) {
  const id = String(userId || '')
  if (!id) return
  void router.push(`/contacts/${id}`)
}

function openAuthorAvatar(userId?: string) {
  if (String(userId || '') === String(userStore.userId || '')) {
    void router.push('/me/moments')
  } else {
    openProfile(userId)
  }
}

function replaceMoment(updated: MomentItem) {
  const idx = moments.value.findIndex((m) => m.id === updated.id)
  if (idx >= 0) moments.value[idx] = updated
}

async function onLike(item: MomentItem) {
  try {
    replaceMoment(await toggleMomentLike(item.id))
  } catch (e) {
    showToast(e instanceof Error ? e.message : '操作失败')
  }
}

function toggleCommentBox(item: MomentItem) {
  commentOpenId.value = commentOpenId.value === item.id ? '' : item.id
}

function onCommentOpenChange(itemId: string, open: boolean) {
  if (open) commentOpenId.value = itemId
  else if (commentOpenId.value === itemId) commentOpenId.value = ''
}

async function onDeleteMoment(item: MomentItem) {
  try {
    await showConfirmDialog({ title: '删除动态', message: '确定删除这条朋友圈？' })
  } catch {
    return
  }
  try {
    await deleteMoment(item.id)
    moments.value = moments.value.filter((m) => m.id !== item.id)
    showToast('已删除')
  } catch (e) {
    showToast(e instanceof Error ? e.message : '删除失败')
  }
}

async function onChangeVisibility(item: MomentItem) {
  const name = await openActionSheet([
    { name: `好友可见${item.visibility === 0 ? '  ✓' : ''}` },
    { name: `仅自己${item.visibility === 1 ? '  ✓' : ''}` },
    { name: `选择好友可见${item.visibility === 2 ? '  ✓' : ''}` },
  ])
  if (!name) return
  const vis = name.startsWith('仅自己') ? 1 : name.startsWith('选择好友可见') ? 2 : 0
  let visibleUserIds: string[] = []
  if (vis === 2) {
    try {
      const friends = await fetchContacts()
      if (!friends.length) {
        showToast('暂无好友可选')
        return
      }
      await showDialog({
        title: '选择好友可见',
        message: `将对 ${friends.length} 位好友可见`,
        showCancelButton: true,
        confirmButtonText: '确定',
      })
      visibleUserIds = item.visibility === 2 && item.visibleUserIds?.length
        ? item.visibleUserIds
        : friends.map((f) => f.userId)
    } catch {
      return
    }
  }
  try {
    replaceMoment(await updateMomentVisibility(item.id, vis, visibleUserIds))
    showToast('权限已更新')
  } catch (e) {
    showToast(e instanceof Error ? e.message : '更新失败')
  }
}

async function onMomentMore(item: MomentItem) {
  const favoriteAction = item.favoritedByMe ? '取消收藏' : '收藏'
  const actions: ActionSheetAction[] = [{ name: favoriteAction }]
  if (isMine(item)) {
    actions.push({ name: '更改权限' }, { name: '删除', color: '#ee0a24' })
  }
  const name = await openActionSheet([
    ...actions,
  ])
  if (name === favoriteAction) void onFavorite(item)
  else if (name === '删除') void onDeleteMoment(item)
  else if (name === '更改权限') void onChangeVisibility(item)
}

async function onFavorite(item: MomentItem) {
  try {
    const wasFavorited = Boolean(item.favoritedByMe)
    replaceMoment(await toggleMomentFavorite(item.id))
    showToast(wasFavorited ? '已取消收藏' : '已收藏')
  } catch (e) {
    showToast(e instanceof Error ? e.message : '收藏失败')
  }
}

function clearMomentLongPress() {
  if (momentLongPressTimer) {
    clearTimeout(momentLongPressTimer)
    momentLongPressTimer = null
  }
}

function onMomentPressStart(event: TouchEvent, item: MomentItem) {
  if ((event.target as HTMLElement)?.closest('button, input, textarea, a, [role="link"], .comment-composer')) return
  if (event.touches.length !== 1) return
  clearMomentLongPress()
  momentLongPressMoved = false
  momentLongPressOpened = false
  const touch = event.touches[0]
  const current = event.currentTarget as HTMLElement | null
  if (current) current.dataset.momentPressStart = `${touch.clientX},${touch.clientY}`
  momentLongPressTimer = setTimeout(() => {
    momentLongPressTimer = null
    if (momentLongPressMoved) return
    momentLongPressOpened = true
    void onMomentMore(item)
    navigator.vibrate?.(12)
  }, 450)
}

function onMomentPressMove(event: TouchEvent) {
  const raw = (event.currentTarget as HTMLElement | null)?.dataset.momentPressStart || ''
  const [startX, startY] = raw.split(',').map(Number)
  const touch = event.touches[0]
  if (!touch || Math.hypot(touch.clientX - startX, touch.clientY - startY) > 10) {
    momentLongPressMoved = true
    clearMomentLongPress()
  }
}

function onMomentPressEnd() {
  clearMomentLongPress()
}

function suppressMomentClick(event: MouseEvent) {
  if (!momentLongPressOpened) return
  event.preventDefault()
  event.stopPropagation()
  momentLongPressOpened = false
}

onMounted(() => {
  window.addEventListener(MOMENTS_CHANGED_EVENT, onMomentsChanged)
  void loadMoments()
  void discover.refreshInteractions()
})

onActivated(() => {
  pageActive = true
  pageRefresh.activate()
  mediaCacheGuard.activate()
  void warmMomentMedia(moments.value)
  if (!firstActivation && (!hasLoaded || discover.momentsCount > 0)) pageRefresh.request()
  firstActivation = false
  void nextTick(syncScrollPosition)
})

onDeactivated(() => {
  pageActive = false
  pageRefresh.deactivate()
  onSheetCancel()
  clearMomentLongPress()
  momentLongPressOpened = false
  mediaCacheGuard.deactivate()
})

watch(() => props.profileUserId, () => {
  friendCoverSequence++
  friendCoverUrl.value = ''
  friendProfile.value = null
  moments.value = []
  hasLoaded = false
  void loadMoments()
})

function onMomentsChanged() {
  // Visible actions already update their row. Changes made in other pages
  // are coalesced and applied after returning without blanking this list.
  if (!pageActive) pageRefresh.request()
}

watch(() => discover.momentsCount, count => {
  if (count > 0 && hasLoaded) pageRefresh.request()
})

watch(() => userStore.userId, () => {
  loadSequence++
  hasLoaded = false
  moments.value = []
  localMediaUrls.value = {}
  readyMedia.value = {}
  failedMedia.value = {}
  friendProfile.value = null
  friendCoverUrl.value = ''
  friendCoverSequence++
  mediaCacheGuard.reset()
  refreshing.value = false
  loadingMore.value = false
  nextCursor.value = null
  hasMore.value = false
  moreError.value = ''
  loading.value = true
  if (pageActive && userStore.userId) void loadMoments()
}, { flush: 'sync' })

watch(moments, (list) => { void warmMomentMedia(list) }, { deep: true })

onUnmounted(() => {
  loadSequence++
  pageRefresh.deactivate()
  window.removeEventListener(MOMENTS_CHANGED_EVENT, onMomentsChanged)
  friendCoverSequence++
  onSheetCancel()
  clearMomentLongPress()
  mediaCacheGuard.dispose()
})

watch(
  () => route.query.postId,
  () => {
    if (!loading.value) void focusPostFromQuery()
  },
)

async function focusPostFromQuery() {
  const postId = String(route.query.postId || '')
  if (!postId) return
  highlightPostId.value = postId
  commentOpenId.value = postId
  await nextTick()
  const el = document.getElementById(`moment-${postId}`)
  if (el) {
    el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  } else {
    showToast('未找到该动态，可能已删除')
  }
  // 清掉 query，避免返回再触发
  if (route.query.postId) {
    const nextQuery = { ...route.query }
    delete nextQuery.postId
    void router.replace({ path: route.path, query: nextQuery })
  }
  window.setTimeout(() => {
    if (highlightPostId.value === postId) highlightPostId.value = ''
  }, 2200)
}

async function fetchPageMoments(cursor?: string): Promise<MomentPage> {
  if (props.profileUserId) {
    if (cursor) return fetchUserMomentsPage(props.profileUserId, cursor)
    const profile = await fetchUserProfile(props.profileUserId)
    friendProfile.value = profile
    if (profile.blocked || profile.friendStatus === 'blocked') throw new Error('已拉黑对方，无法查看朋友圈')
    if (profile.blockedByPeer || profile.friendStatus === 'blocked_by_peer') throw new Error('您已被对方拉入黑名单')
    const sequence = ++friendCoverSequence
    const source = resolveFileUrl(profile.momentsCoverUrl || '')
    friendCoverUrl.value = source
    const fileId = extractChatFileId(source)
    if (fileId) {
      friendCoverUrl.value = getStableMomentMedia(fileId, 'image', 'preview')?.url || ''
      void loadMomentMediaWithRetry(fileId, 'image', 'preview', undefined, 3,
        variant => mediaCacheGuard.onLoaded(fileId, variant)).then(url => {
          if (sequence === friendCoverSequence && url) friendCoverUrl.value = url
        })
    }
    return fetchUserMomentsPage(props.profileUserId)
  }
  return props.ownOnly ? fetchUserMomentsPage(String(userStore.userId), cursor) : fetchMomentsPage(cursor)
}

function replacePage(page: MomentPage) {
  moments.value = page.list.filter(m => m.id && m.id !== 'undefined')
  nextCursor.value = page.nextCursor
  hasMore.value = page.hasMore
  moreError.value = ''
  hasLoaded = true
}

async function loadMoreMoments() {
  if (!pageActive || loading.value || refreshing.value || loadingMore.value || !hasMore.value || !nextCursor.value) return
  const sequence = loadSequence, cursor = nextCursor.value
  loadingMore.value = true
  moreError.value = ''
  try {
    const page = await fetchPageMoments(cursor)
    if (sequence !== loadSequence) return
    if (page.hasMore && page.nextCursor === cursor) throw new Error('分页位置未更新，请重试')
    const ids = new Set(moments.value.map(item => item.id))
    const added = page.list.filter(item => {
      if (!item.id || item.id === 'undefined' || ids.has(item.id)) return false
      ids.add(item.id)
      return true
    })
    moments.value.push(...added)
    nextCursor.value = page.nextCursor
    hasMore.value = page.hasMore
  } catch (e) {
    if (sequence === loadSequence) moreError.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    if (sequence === loadSequence) loadingMore.value = false
  }
}

async function loadMoments() {
  const sequence = ++loadSequence
  loadingMore.value = false
  loading.value = !hasLoaded
  try {
    const page = await fetchPageMoments()
    if (sequence !== loadSequence) return
    replacePage(page)
    if (!props.ownOnly && !friendMode.value) void markMomentsSeen()
      .then(() => {
        if (sequence === loadSequence) discover.clearMomentsBadge()
      })
      .catch(() => {
        /* ignore */
      })
  } catch (e) {
    if (sequence !== loadSequence) return
    console.error('[moments] load failed', e)
    showToast(e instanceof Error ? e.message : '朋友圈加载失败，请稍后重试')
  } finally {
    if (sequence === loadSequence) {
      loading.value = false
      await focusPostFromQuery()
    }
  }
}

async function onPullRefresh() {
  const sequence = ++loadSequence
  loadingMore.value = false
  refreshing.value = true
  try {
    const [page] = await Promise.all([fetchPageMoments(), coverRef.value?.refresh(true)])
    if (sequence !== loadSequence) return
    replacePage(page)
  } catch (e) {
    if (sequence === loadSequence) showToast(e instanceof Error ? e.message : '刷新失败')
  } finally {
    if (sequence === loadSequence) { refreshing.value = false; loading.value = false }
  }
}

function goBack() {
  smartBack(router, props.ownOnly ? '/app/me' : friendMode.value ? '/moments' : '/app/discover')
}

function goCompose() {
  router.push('/moments/compose')
}

function goNotifications() {
  router.push('/moments/notifications')
}

/** 点击动态媒体：图片可左右滑动预览，视频全屏播放 */
async function openMediaPreview(item: MomentItem, index: number) {
  const isVideo = item.mediaTypes?.[index] === 'video'
  const fileId = item.mediaFileIds?.[index]
  const url = isVideo
    ? (fileId
        ? (getStableMomentMedia(fileId, 'video', 'preview')?.url || fileDownloadUrl(fileId, 'preview'))
        : item.images[index] || item.originalImages?.[index])
    : (item.originalImages?.[index] || item.images[index])
  if (!url) return
  if (isVideo || isVideoUrl(url)) {
    void openMediaVideoPreview(url, { allowActions: true, fileId: item.mediaFileIds?.[index], variant: 'preview' })
    return
  }
  openMomentImagePreview(item, index, item.images.map((_, i) => mediaSrc(item, i)),
    (fileId, variant) => mediaCacheGuard.onLoaded(fileId, variant))
}

</script>

<template>
  <div ref="momentsPage" class="moments-page" @scroll.passive="onFeedScroll" @touchstart.capture.passive="syncScrollPosition">
    <header class="pulse-page-nav moments-header page-header">
      <div class="header-left">
        <button type="button" class="icon-btn" @click="goBack" aria-label="返回">
          <IconBack />
        </button>
      </div>
      <h1 class="header-title">{{ pageTitle }}</h1>
      <div v-if="!friendMode" class="header-right">
        <button type="button" class="icon-btn notif-btn" aria-label="朋友圈消息通知" @click="goNotifications">
          <AppIcon name="notifications"  />
          <span v-if="interactionUnread > 0" class="notif-badge pulse-unread-badge">
            {{ interactionUnread > 99 ? '99+' : interactionUnread }}
          </span>
        </button>
        <button type="button" class="icon-btn" aria-label="发布朋友圈" @click="goCompose">
          <AppIcon name="photo_camera"  />
        </button>
      </div>
    </header>

    <van-pull-refresh
      v-model="refreshing"
      :disabled="!atTop || loading || loadingMore"
      class="list-pull"
      pulling-text="下拉刷新"
      loosing-text="释放刷新"
      loading-text="刷新中..."
      @refresh="onPullRefresh"
    >
    <MomentsCoverProfile v-if="friendMode" :cover-url="friendCoverUrl"
      :nickname="friendProfile?.nickname || '好友'"
      :avatar="friendProfile?.avatarUrl" :user-id="profileUserId" cover-label="查看朋友圈封面"
      avatar-label="查看好友资料" @avatar="openProfile(profileUserId)"
      @cover="showImagePreview({ images: [friendCoverUrl || defaultMomentsCover], showIndex: false })" />
    <OwnMomentsCover v-else ref="coverRef" :open-album="!ownOnly" />

    <div v-if="loading" class="loading-state">加载中...</div>

    <div v-else-if="!moments.length" class="loading-state">暂无朋友圈动态</div>
    <section v-else class="feed-list">
      <template v-for="(item, index) in moments" :key="item.id">
        <article
          :id="`moment-${item.id}`"
          class="feed-item"
          :class="{ highlight: highlightPostId === item.id, mine: isMine(item) }"
          @touchstart.passive="onMomentPressStart($event, item)"
          @touchmove.passive="onMomentPressMove"
          @touchend="onMomentPressEnd"
          @touchcancel="onMomentPressEnd"
          @contextmenu.prevent
          @click.capture="suppressMomentClick"
        >
          <div
            class="feed-avatar-wrap profile-link"
            role="link"
            tabindex="0"
            @click="openAuthorAvatar(item.userId)"
            @keydown.enter.prevent="openAuthorAvatar(item.userId)"
          >
            <UserAvatar
              :src="item.avatarUrl"
              :user-id="item.userId"
              :name="item.nickname"
              :size="44"
              class="feed-avatar"
            />
          </div>
          <div class="feed-heading">
            <h3 class="feed-name">
              <span>
                {{ item.nickname }}
              </span>
              <span v-if="visibilityTag(item)" class="private-tag">{{ visibilityTag(item) }}</span>
            </h3>
            <span class="feed-time">{{ formatTime(item.createdAt) }}</span>
          </div>
          <button type="button" class="action-btn feed-more" aria-label="动态操作" @click="onMomentMore(item)">
            <IconMore />
          </button>
          <div v-if="item.content || item.mentionedMe || item.mentionNicknames?.length || item.images?.length" class="feed-body">
            <p v-if="item.content" class="feed-content">{{ item.content }}</p>
            <p v-if="item.mentionedMe" class="feed-mention me">提醒了你</p>
            <p
              v-else-if="item.mentionNicknames?.length && item.userId === userStore.userId"
              class="feed-mention"
            >
              提醒 {{ item.mentionNicknames.join('、') }}
            </p>
            <div
              v-if="item.images?.length"
              class="image-grid"
              :class="`grid-${Math.min(item.images.length, 9)}`"
            >
              <button
                v-for="(media, idx) in item.images.slice(0, 9)"
                :key="idx"
                type="button"
                class="media-thumb"
                :aria-label="item.mediaTypes?.[idx] === 'video' ? '播放视频' : '查看图片'"
                @click="openMediaPreview(item, idx)"
              >
                <span
                  v-if="!mediaSrc(item, idx) || readyMedia[mediaKey(item, idx)] !== mediaSrc(item, idx)"
                  class="media-placeholder"
                >
                  <AppIcon name="image" />
                  <span>{{ failedMedia[mediaKey(item, idx)] && failedMedia[mediaKey(item, idx)] === mediaSrc(item, idx) ? '图片暂不可用' : '图片加载中' }}</span>
                </span>
                <img v-if="mediaSrc(item, idx)" :src="mediaSrc(item, idx)"
                  :alt="item.mediaTypes?.[idx] === 'video' ? '视频封面' : ''" class="grid-img"
                  :class="{ 'media-ready': readyMedia[mediaKey(item, idx)] === mediaSrc(item, idx) }"
                  decoding="async" @load="onMediaLoad(item, idx, $event)" @error="onMediaError(item, idx, $event)" />
                <span v-if="item.mediaTypes?.[idx] === 'video' || isVideoUrl(media)" class="video-play">
                  <AppIcon class="material-symbols-outlined" name="play_circle" />
                </span>
              </button>
            </div>
          </div>
          <div class="feed-footer">
            <div class="feed-actions">
              <div v-if="item.locationName" class="feed-meta">
                <button
                  v-if="item.locationName"
                  type="button"
                  class="feed-location"
                  @click="openMomentLocation(item)"
                >
                  <AppIcon class="material-symbols-outlined" name="place" />
                  <span>{{ item.locationName }}</span>
                  <AppIcon name="chevron_right" class="location-chevron" />
                </button>
              </div>
              <div class="action-btns">
                <button type="button" class="action-btn" :aria-label="`评论 ${item.commentCount}`" @click="toggleCommentBox(item)">
                  <AppIcon name="chat_bubble" :size="20" />
                  <span class="action-count">{{ item.commentCount }}</span>
                </button>
                <button
                  type="button"
                  class="action-btn like-action"
                  :aria-label="`点赞 ${item.likeCount}`"
                  :aria-pressed="Boolean(item.likedByMe)"
                  :class="{ liked: item.likedByMe }"
                  @click="onLike(item)"
                >
                  <AppIcon name="thumbUp" :size="20" />
                  <span class="action-count">{{ item.likeCount }}</span>
                </button>
              </div>
            </div>

            <div v-if="item.likeNicknames?.length" class="like-row">
              <AppIcon class="material-symbols-outlined filled like-ico" name="favorite" />
              <span class="like-users">
                <template v-for="(name, likeIndex) in item.likeNicknames" :key="`${item.id}-${likeIndex}`">
                  <button
                    type="button"
                    class="like-user-link"
                    @click="openProfile(item.likeUserIds?.[likeIndex])"
                  >{{ name }}</button><span v-if="likeIndex < item.likeNicknames.length - 1">、</span>
                </template>
              </span>
            </div>

            <MomentComments
              :item="item"
              :my-user-id="String(userStore.userId || '')"
              :open="commentOpenId === item.id"
              @update:item="replaceMoment"
              @update:open="(v) => onCommentOpenChange(item.id, v)"
            />
          </div>
        </article>
        <div v-if="index < moments.length - 1" class="feed-divider" />
      </template>
    </section>
    <div v-if="!loading && moments.length" class="feed-pagination">
      <button v-if="hasMore" type="button" :disabled="loadingMore" @click="loadMoreMoments">
        {{ loadingMore ? '加载中…' : moreError ? '加载失败，点击重试' : '加载更多' }}
      </button>
      <span v-else>没有更多动态了</span>
    </div>
    </van-pull-refresh>

    <van-action-sheet
      v-model:show="sheetVisible"
      :actions="sheetActions"
      cancel-text="取消"
      close-on-click-action
      @select="onSheetSelect"
      @cancel="onSheetCancel"
      @click-overlay="onSheetCancel"
    />
  </div>
</template>

<style scoped>
.moments-page {
  height: 100%;
  min-height: 0;
  box-sizing: border-box;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  -webkit-overflow-scrolling: touch;
  background: var(--pulse-page-bg, var(--pulse-bg));
  padding-bottom: 24px;
}

.feed-pagination {
  padding: 20px 16px;
  text-align: center;
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-caption);
}
.feed-pagination button {
  border: 0;
  background: transparent;
  color: var(--pulse-primary);
  padding: 12px 24px;
  font: inherit;
}

.moments-header {
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  z-index: 50;
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 56px;
  padding: 0 8px 0 4px;
  padding-top: var(--pulse-header-pad-top);
  box-sizing: border-box;
  background: var(--pulse-page-bg);
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 4px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.icon-btn {
  width: 40px;
  height: 40px;
  border: none;
  background: transparent;
  color: var(--pulse-primary);
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 50%;
  position: relative;
}

.header-right .icon-btn {
  color: var(--pulse-primary);
}

.icon-btn:active {
  background: rgba(52, 53, 57, 0.5);
}

.icon-btn .material-symbols-outlined {
  font-size: 22px;
}

.notif-badge { position: absolute; top: 4px; right: 2px; }

.header-title {
  margin: 0;
  font-size: var(--pulse-font-title);
  font-weight: 600;
  line-height: calc(25px * var(--pulse-font-scale, 1));
  color: var(--pulse-text);
}

.feed-list {
  margin-top: 0;
  padding: 0 16px;
  max-width: 672px;
  margin-left: auto;
  margin-right: auto;
}

.loading-state {
  margin-top: 80px;
  text-align: center;
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-body);
}

.feed-item {
  display: grid;
  grid-template-columns: 44px minmax(0, 1fr) 36px;
  gap: 6px 12px;
  padding: 16px 0;
  transition: background 0.35s ease;
}

.feed-avatar-wrap { grid-area: 1 / 1; }
.feed-heading { grid-area: 1 / 2; min-width: 0; align-self: center; }
.feed-more { grid-area: 1 / 3; justify-self: end; align-self: start; }
.feed-body, .feed-footer {
  grid-column: 1 / -1;
  min-width: 0;
  margin-left: 18px;
}

.feed-item.highlight {
  background: rgba(76, 139, 245, 0.16);
  margin: 0 -8px;
  padding-left: 8px;
  padding-right: 8px;
}

.feed-avatar-wrap {
  flex-shrink: 0;
  align-self: flex-start;
  width: 44px;
  height: 44px;
}

.profile-link {
  cursor: pointer;
}

.feed-avatar {
  width: 44px;
  height: 44px;
  border-radius: 8px;
  object-fit: cover;
  background: var(--pulse-surface-highest);
}

.feed-avatar.initials {
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 16px;
  font-weight: 600;
  color: var(--pulse-text);
}

.feed-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.feed-name {
  margin: 0;
  font-size: calc(var(--pulse-content-font-size, 15px) - 1px);
  font-weight: 700;
  line-height: 1.35;
  color: var(--pulse-primary);
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.like-user-link {
  margin: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}

.private-tag {
  font-size: var(--pulse-font-caption);
  font-weight: 600;
  padding: 1px 6px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.08);
  color: var(--pulse-text-secondary);
}

.feed-content {
  margin: 0;
  font-size: var(--pulse-content-font-size, 15px);
  line-height: 1.5;
  color: var(--pulse-text);
}

.feed-location {
  display: flex;
  align-items: center;
  gap: 3px;
  min-width: 0;
  max-width: 180px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--pulse-primary);
  font-size: var(--pulse-font-caption);
  font-family: inherit;
  text-align: left;
  cursor: pointer;
}

.feed-location .material-symbols-outlined {
  font-size: 15px;
  flex-shrink: 0;
}

.feed-location .location-chevron {
  font-size: var(--pulse-font-body);
  opacity: 0.72;
}

.feed-mention {
  margin: 0;
  font-size: var(--pulse-font-caption);
  color: var(--pulse-primary);
  opacity: 0.85;
}

.feed-mention.me {
  opacity: 1;
  font-weight: 600;
}

.image-grid {
  display: grid;
  gap: 4px;
  width: 100%;
  max-width: 280px;
}

.image-grid.grid-1 {
  grid-template-columns: 1fr;
  max-width: 220px;
}

.image-grid.grid-2,
.image-grid.grid-4 {
  grid-template-columns: repeat(2, 1fr);
}

.image-grid.grid-3,
.image-grid.grid-5,
.image-grid.grid-6,
.image-grid.grid-7,
.image-grid.grid-8,
.image-grid.grid-9 {
  grid-template-columns: repeat(3, 1fr);
}

.grid-img {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 4px;
  background: var(--pulse-surface-highest);
  display: block;
  pointer-events: none;
  opacity: 0;
}

.grid-img.media-ready { opacity: 1; }

.media-thumb {
  position: relative;
  padding: 0;
  border: none;
  background: var(--pulse-surface-highest);
  cursor: pointer;
  display: block;
  width: 100%;
  aspect-ratio: 1;
  min-width: 0;
  border-radius: 4px;
  overflow: hidden;
}

.media-placeholder {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  color: var(--pulse-text-secondary);
  font-size: 11px;
  pointer-events: none;
}

.media-thumb:active {
  opacity: 0.88;
}

.grid-video {
  background: #000;
  pointer-events: none;
}

.video-play {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  color: #fff;
  pointer-events: none;
  filter: drop-shadow(0 2px 8px rgba(0, 0, 0, 0.45));
}

.video-play .material-symbols-outlined {
  font-size: 36px;
}

.feed-actions {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.feed-time {
  flex-shrink: 0;
  white-space: nowrap;
  line-height: 1.4;
  font-size: max(12px, calc(var(--pulse-content-font-size, 15px) - 3px));
  color: var(--pulse-text-secondary);
}

.action-btns {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}

.action-btn {
  border: none;
  background: transparent;
  color: var(--pulse-text-secondary);
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  padding: 0;
}

.action-btn.feed-more {
  width: 36px;
  min-height: 36px;
  justify-content: flex-end;
}

.action-btns .action-btn {
  min-height: 40px;
}

.like-action svg, .action-btn.liked {
  color: var(--pulse-primary);
}

.action-btn .material-symbols-outlined {
  font-size: 18px;
}

.action-count {
  font-size: max(12px, calc(var(--pulse-content-font-size, 15px) - 3px));
}

.like-row {
  margin-top: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.04);
  font-size: calc(var(--pulse-content-font-size, 15px) - 1px);
  color: var(--pulse-primary);
  display: flex;
  gap: 6px;
  align-items: flex-start;
  line-height: 1.4;
}

.feed-item.mine .like-row,
.feed-item.mine :deep(.moment-comments) {
  width: 100%;
  max-width: 100%;
  box-sizing: border-box;
  align-self: flex-end;
  margin-left: auto;
  margin-right: 0;
  text-align: left;
}

.like-ico {
  font-size: var(--pulse-font-body);
  margin-top: 1px;
}

.feed-divider {
  height: 1px;
  background: rgba(255, 255, 255, 0.06);
}
</style>
