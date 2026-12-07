<script setup lang="ts">
defineOptions({ name: 'ContactDetailView' })
import { ref, computed, onMounted, onUnmounted, watch } from 'vue'
import { onActivated } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showToast, showLoadingToast, closeToast, showConfirmDialog } from 'vant'
import {
  fetchUserProfile,
  addFriend,
  deleteFriend,
  blockUser,
  unblockUser,
  acceptFriendRequest,
  fetchFriendRequests,
  updateFriendRemark,
  updateFriendMomentsPermission,
  type UserProfile,
} from '@/api/contact'
import { openPrivateConversation } from '@/api/conversation'
import { fetchUserMoments, isVideoUrl, type MomentItem } from '@/api/moments'
import { useUserStore } from '@/stores/user'
import { useFriendRequestStore } from '@/stores/friendRequest'
import { smartBack } from '@/utils/navBack'
import { friendTagStyle } from '@/utils/friendTagColor'
import { defaultAvatarUrl } from '@/utils/registrationAvatars'
import { showImagePreview } from '@/utils/imagePreview'
import { fileDownloadUrl, resolveAvatarUrl } from '@/api/file'
import { cacheChatFile, getStableChatFileUrl } from '@/utils/fileCache'
import { useVoiceCallStore } from '@/stores/voiceCall'
import { unlockCallRingtoneAudio, prepareCallRingtoneForMic } from '@/utils/callRingtone'
import ShareContactCard from '@/components/ShareContactCard.vue'
import UserAvatar from '@/components/UserAvatar.vue'
import { MOMENTS_ENABLED } from '@/config/features'

async function previewFriendAvatar() {
  const current = profile.value
  if (!current) return
  const source = current.fileTransferAssistant
    ? new URL('pulse-flow-logo.png', window.location.origin + '/').href
    : resolveAvatarUrl(current.avatarUrl) || await defaultAvatarUrl(current.userId)
  showImagePreview({ images: [source], showIndex: false })
}

const route = useRoute()
const router = useRouter()
const userStore = useUserStore()
const friendRequest = useFriendRequestStore()
const voiceCall = useVoiceCallStore()
const userId = computed(() => route.params.userId as string)

const profile = ref<UserProfile | null>(null)
const loading = ref(true)
const addVisible = ref(false)
const verifyMessage = ref('')
const remarkName = ref('')
const submitting = ref(false)
const pendingRequestId = ref<string | null>(null)
const peerMoments = ref<MomentItem[]>([])
const localMomentPreviewUrls = ref<Record<string, string>>({})
const moreVisible = ref(false)
const remarkEditVisible = ref(false)
const remarkDraft = ref('')
const remarkSaving = ref(false)
const hideHisMoments = ref(false)
const rejectHisMoments = ref(false)
const permSaving = ref(false)
const shareVisible = ref(false)

const isSelf = computed(() => {
  const me = String(userStore.userId || '')
  return !!me && me === String(userId.value)
})

const friendStatus = computed(() => profile.value?.friendStatus || (profile.value?.friend ? 'friend' : 'none'))
const isFriend = computed(() => friendStatus.value === 'friend')
const showPulseId = computed(
  () => route.query.source !== 'group' || isSelf.value || isFriend.value,
)
const isPendingSent = computed(() => friendStatus.value === 'pending_sent')
const isPendingReceived = computed(() => friendStatus.value === 'pending_received')
const isBlocked = computed(() => !!profile.value?.blocked || friendStatus.value === 'blocked')
const isBlockedByPeer = computed(
  () => !!profile.value?.blockedByPeer || friendStatus.value === 'blocked_by_peer',
)
/** 备注 / 朋友圈权限：拉黑双方均可继续设置（有本端好友关系时） */
const canManageFriendSettings = computed(
  () => !isSelf.value && (isFriend.value || isBlocked.value || isBlockedByPeer.value || !!profile.value?.friend),
)
const commonGroupCount = computed(() => profile.value?.commonGroupCount ?? 0)
const displayName = computed(() => {
  const backendDisplayName = profile.value?.displayName?.trim()
  if (backendDisplayName) return backendDisplayName
  const remark = profile.value?.remark?.trim()
  if (remark) return remark
  return profile.value?.nickname || '用户'
})
const hasRemark = computed(() => !!profile.value?.remark?.trim())
const isDefaultFriend = computed(() => profile.value?.friendAddSource === 'default_friend')
const genderLabel = computed(() => formatGender(profile.value?.gender))
const birthdayLabel = computed(() => formatBirthday(profile.value?.birthday))

const profileSourceText = computed(() => {
  if (isFriend.value) return profile.value?.friendAddSource ? `通过${friendSourceLabel(profile.value.friendAddSource)}添加` : ''
  const source = String(route.query.source || '').toLowerCase()
  if (source === 'phone') return '通过手机号搜索'
  if (source === 'group') return '来自群聊'
  if (source === 'pulse_id' || source === 'id') return '通过 EchoID 搜索'
  if (source === 'qrcode' || source === 'qr') return '通过二维码添加'
  if (source === 'card') return '通过名片添加'
  return profile.value?.friendAddSource ? `通过${friendSourceLabel(profile.value.friendAddSource)}认识` : ''
})

function friendSourceLabel(source?: string): string {
  switch ((source || '').toLowerCase()) {
    case 'phone':
      return '手机号'
    case 'pulse_id':
    case 'id':
      return 'ID'
    case 'group':
      return '群聊'
    case 'qrcode':
    case 'qr':
      return '二维码'
    case 'card':
      return '名片'
    case 'deleted_chat':
    case 'deleted':
      return '聊天记录'
    case 'default_friend':
      return '系统'
    case 'admin':
      return '管理员'
    default:
      return '好友验证'
  }
}

function formatGender(gender?: string): string {
  const value = (gender || '').trim()
  const normalized = value.toLowerCase()
  if (normalized === 'female' || normalized === 'f' || value === '女') return '女'
  if (normalized === 'male' || normalized === 'm' || value === '男') return '男'
  return value || '未知'
}

function formatBirthday(birthday?: string): string {
  const value = (birthday || '').trim()
  if (!value) return ''
  const parts = value.split('-')
  if (parts.length !== 3) return value
  const [year, month, day] = parts
  if (!year || !month || !day) return value
  return `${year}年${Number(month)}月${Number(day)}日`
}

/** 资料页朋友圈预览缩略图（最多 3 张，避免挤） */
const momentPreviewThumbs = computed(() => {
  const thumbs: string[] = []
    for (const m of peerMoments.value) {
    for (const [index, url] of (m.images || []).entries()) {
      if (!url) continue
      const fileId = m.mediaFileIds?.[index]
      const local = fileId ? localMomentPreviewUrls.value[`${m.id}:${index}`] : ''
      if (fileId && !local) continue
      thumbs.push(local || url)
      if (thumbs.length >= 3) return thumbs
    }
  }
  return thumbs
})

function clearLocalMomentPreviewUrls() {
  localMomentPreviewUrls.value = {}
}

async function warmPeerMomentMedia(list: MomentItem[]) {
  await Promise.all(list.flatMap((moment) => (moment.images || []).map(async (source, index) => {
    const fileId = moment.mediaFileIds?.[index]
    const key = `${moment.id}:${index}`
    if (!fileId || localMomentPreviewUrls.value[key]) return
    const stable = getStableChatFileUrl(fileId, 'thumb')
    if (stable) {
      localMomentPreviewUrls.value = { ...localMomentPreviewUrls.value, [key]: stable }
      return
    }
    try {
      const cached = await cacheChatFile(
        moment.mediaTypes?.[index] === 'video' ? 'video' : 'image',
        fileId,
        'thumb',
        fileDownloadUrl(fileId, 'thumb') || source,
      )
      if (cached) localMomentPreviewUrls.value = { ...localMomentPreviewUrls.value, [key]: cached }
    } catch { /* Keep the compact profile preview empty; the full page retries. */ }
  })))
}

const canOpenMoments = computed(() => {
  if (isSelf.value) return true
  if (isBlocked.value || isBlockedByPeer.value) return false
  if (hideHisMoments.value) return false
  return isFriend.value || peerMoments.value.length > 0
})

async function loadPeerMoments() {
  if (!MOMENTS_ENABLED) { peerMoments.value = []; clearLocalMomentPreviewUrls(); return }
  if ((!isBlocked.value && !isBlockedByPeer.value && !profile.value?.hideHisMoments) || isSelf.value) {
    try {
      clearLocalMomentPreviewUrls()
      peerMoments.value = await fetchUserMoments(userId.value)
      await warmPeerMomentMedia(peerMoments.value)
    } catch {
      clearLocalMomentPreviewUrls()
      peerMoments.value = []
    }
  } else {
    peerMoments.value = []
  }
}

async function loadProfile(silent = false) {
  if (!silent) loading.value = true
  try {
    profile.value = await fetchUserProfile(userId.value)
    syncFriendPrefsFromProfile()
    if (profile.value.friendStatus === 'pending_received') {
      const { list } = await fetchFriendRequests()
      const hit = list.find(
        (r) => r.direction === 'incoming' && r.status === 0 && r.fromUserId === String(userId.value),
      )
      pendingRequestId.value = hit?.id || null
    } else {
      pendingRequestId.value = null
    }
    await loadPeerMoments()
  } catch {
    peerMoments.value = []
    showToast('联系人资料加载失败，请稍后重试')
  } finally {
    loading.value = false
  }
}

onMounted(async () => {
  friendRequest.startWsBridge()
  await loadProfile()
})

onActivated(() => {
  friendRequest.startWsBridge()
  void loadProfile(true)
})

onUnmounted(clearLocalMomentPreviewUrls)

// 对方通过申请后，推送/轮询会 bump revision，资料页立刻从「等待验证」切到「发消息」
watch(
  () => friendRequest.revision,
  () => {
    if (!profile.value || isSelf.value) return
    if (friendStatus.value === 'pending_sent' || friendStatus.value === 'pending_received' || friendStatus.value === 'none') {
      void loadProfile(true)
    }
  },
)

function syncFriendPrefsFromProfile() {
  hideHisMoments.value = !!profile.value?.hideHisMoments
  rejectHisMoments.value = !!profile.value?.rejectHisMoments
}

function goBack() {
  smartBack(router)
}

async function copyPulseId() {
  const value = profile.value?.pulseId || profile.value?.userId || ''
  if (!value) return
  try {
    await navigator.clipboard.writeText(value)
    showToast('EchoID 已复制')
  } catch {
    showToast('当前环境不支持复制，请手动记录')
  }
}

function openMore() {
  if (isSelf.value) {
    showToast('这是你自己的资料')
    return
  }
  if (!canManageFriendSettings.value) {
    showToast(MOMENTS_ENABLED ? '添加好友后可设置备注与朋友圈权限' : '添加好友后可设置备注')
    return
  }
  syncFriendPrefsFromProfile()
  moreVisible.value = true
}

function closeMore() {
  moreVisible.value = false
}

function openRemarkEdit() {
  if (isDefaultFriend.value) {
    showToast('后台默认好友的备注不可修改')
    return
  }
  moreVisible.value = false
  remarkDraft.value = profile.value?.remark || ''
  remarkEditVisible.value = true
}

function closeRemarkEdit() {
  remarkEditVisible.value = false
}

async function saveRemark() {
  if (remarkSaving.value || !canManageFriendSettings.value) return
  remarkSaving.value = true
  try {
    const text = remarkDraft.value.trim()
    await updateFriendRemark(userId.value, text)
    if (profile.value) profile.value.remark = text
    remarkEditVisible.value = false
    showToast(text ? '备注已更新' : '已清除备注')
  } catch (e) {
    showToast(e instanceof Error ? e.message : '保存失败')
  } finally {
    remarkSaving.value = false
  }
}

async function onToggleHideHisMoments(checked: boolean) {
  if (!canManageFriendSettings.value || permSaving.value) return
  const prev = hideHisMoments.value
  hideHisMoments.value = checked
  permSaving.value = true
  try {
    await updateFriendMomentsPermission(userId.value, { hideHisMoments: checked })
    if (profile.value) profile.value.hideHisMoments = checked
    if (checked) {
      peerMoments.value = []
      showToast('已设置不看对方朋友圈')
    } else {
      try {
        peerMoments.value = await fetchUserMoments(userId.value)
      } catch {
        peerMoments.value = []
      }
      showToast('已恢复查看对方朋友圈')
    }
  } catch (e) {
    hideHisMoments.value = prev
    showToast(e instanceof Error ? e.message : '设置失败')
  } finally {
    permSaving.value = false
  }
}

async function onToggleRejectHisMoments(checked: boolean) {
  if (!canManageFriendSettings.value || permSaving.value) return
  const prev = rejectHisMoments.value
  rejectHisMoments.value = checked
  permSaving.value = true
  try {
    await updateFriendMomentsPermission(userId.value, { rejectHisMoments: checked })
    if (profile.value) profile.value.rejectHisMoments = checked
    showToast(checked ? '已不让对方看你的朋友圈' : '已允许对方看你的朋友圈')
  } catch (e) {
    rejectHisMoments.value = prev
    showToast(e instanceof Error ? e.message : '设置失败')
  } finally {
    permSaving.value = false
  }
}

async function startChat() {
  if (!profile.value) return
  if (isSelf.value) {
    showToast('不能给自己发消息')
    return
  }
  if (isBlocked.value) {
    showToast('已拉黑对方，无法聊天')
    return
  }
  if (isBlockedByPeer.value) {
    showToast('你已被对方拉黑')
    return
  }
  if (!isFriend.value) {
    showToast('对方不是你好友，无法聊天')
    return
  }
  showLoadingToast({ message: '打开会话...', forbidClick: true })
  try {
    const conv = await openPrivateConversation(userId.value)
    closeToast()
    router.push({
      path: `/chat/${conv.id}`,
      query: {
        title: conv.name || displayName.value,
        peerUserId: conv.peerUserId || userId.value,
        avatar: conv.avatar || profile.value.avatarUrl || '',
        avatarName: profile.value.nickname || '',
        online: conv.online ? 'true' : 'false',
        type: 'personal',
        tag: profile.value?.tag || conv.tag || '',
      },
    })
  } catch (e) {
    closeToast()
    showToast(e instanceof Error ? e.message : '打开会话失败')
  }
}

function openAddDialog() {
  if (!profile.value || isSelf.value) return
  if (isBlocked.value) {
    showToast('已拉黑对方，请先移出黑名单')
    return
  }
  if (isBlockedByPeer.value) {
    showToast('你已被对方拉黑')
    return
  }
  verifyMessage.value = `我是${userStore.nickname || 'Echo用户'}`
  remarkName.value = ''
  addVisible.value = true
}

function startVoiceCall() {
  if (!profile.value || isSelf.value) return
  if (isBlocked.value) {
    showToast('已拉黑对方，无法通话')
    return
  }
  if (isBlockedByPeer.value) {
    showToast('你已被对方拉黑')
    return
  }
  if (!isFriend.value) {
    showToast('请先添加好友')
    return
  }
  unlockCallRingtoneAudio()
  prepareCallRingtoneForMic()
  void voiceCall.startOutgoing(
    {
      userId: String(userId.value),
      nickname: displayName.value,
      avatarUrl: profile.value.avatarUrl || '',
    },
    'audio',
  )
}

function startVideoCall() {
  if (!profile.value || isSelf.value) return
  if (isBlocked.value) {
    showToast('已拉黑对方，无法通话')
    return
  }
  if (isBlockedByPeer.value) {
    showToast('你已被对方拉黑')
    return
  }
  if (!isFriend.value) {
    showToast('请先添加好友')
    return
  }
  unlockCallRingtoneAudio()
  prepareCallRingtoneForMic()
  void voiceCall.startOutgoing(
    {
      userId: String(userId.value),
      nickname: displayName.value,
      avatarUrl: profile.value.avatarUrl || '',
    },
    'video',
  )
}

function closeAddDialog() {
  addVisible.value = false
}

async function onAddFriend() {
  if (!profile.value || isSelf.value || submitting.value) return
  submitting.value = true
  try {
    await addFriend(userId.value, {
      message: verifyMessage.value.trim() || undefined,
      remark: remarkName.value.trim() || undefined,
      source: (route.query.source as string) || 'pulse_id',
      groupId:
        route.query.source === 'group' && typeof route.query.groupId === 'string'
          ? route.query.groupId
          : undefined,
    })
    // 若对方也申请过，后端会直接成为好友
    const refreshed = await fetchUserProfile(userId.value)
    profile.value = refreshed
    closeAddDialog()
    if (refreshed.friendStatus === 'friend') {
      showToast('已添加好友')
    } else {
      showToast('好友申请已发送')
    }
    if (route.name === 'UserDetail') {
      router.replace(`/contacts/${userId.value}`)
    }
  } catch (e) {
    showToast(e instanceof Error ? e.message : '添加失败')
  } finally {
    submitting.value = false
  }
}

async function onAcceptIncoming() {
  if (!pendingRequestId.value) {
    router.push('/contacts/new-friends')
    return
  }
  try {
    await acceptFriendRequest(pendingRequestId.value, remarkName.value.trim() || undefined)
    if (profile.value) {
      profile.value.friend = true
      profile.value.friendStatus = 'friend'
    }
    showToast('已添加好友')
  } catch (e) {
    showToast(e instanceof Error ? e.message : '操作失败')
  }
}

async function onDeleteFriend() {
  if (!profile.value || (!isFriend.value && !isBlockedByPeer.value)) return
  if (isDefaultFriend.value) {
    showToast('平台客服不可被拉黑或者删除')
    return
  }
  try {
    await showConfirmDialog({
      title: '删除好友',
      message: `确定删除好友「${displayName.value}」？删除后无法继续聊天，且本端聊天记录将被清空。`,
      confirmButtonText: '删除',
      confirmButtonColor: '#ee0a24',
    })
  } catch {
    return
  }
  showLoadingToast({ message: '删除中...', forbidClick: true })
  try {
    await deleteFriend(userId.value)
    if (profile.value) {
      profile.value.friend = false
      profile.value.friendStatus = profile.value.blockedByPeer ? 'blocked_by_peer' : 'none'
    }
    closeToast()
    showToast('已删除好友')
    router.replace('/app/contacts')
  } catch (e) {
    closeToast()
    showToast(e instanceof Error ? e.message : '删除失败')
  }
}

function openPeerMoments() {
  if (isSelf.value) {
    router.push('/moments')
    return
  }
  if (isBlocked.value) {
    showToast('已拉黑对方，无法查看朋友圈')
    return
  }
  if (isBlockedByPeer.value) {
    showToast('你已被对方拉黑')
    return
  }
  if (!canOpenMoments.value) {
    showToast('暂无可见动态')
    return
  }
  router.push(`/contacts/${userId.value}/moments`)
}

function seekVideoThumb(e: Event) {
  const el = e.target as HTMLVideoElement | null
  if (!el) return
  try {
    const d = el.duration
    if (Number.isFinite(d) && d > 0) {
      el.currentTime = Math.min(0.12, d * 0.02)
    }
  } catch {
    /* ignore */
  }
}

async function onBlockUser() {
  if (!profile.value || isSelf.value) return
  if (isDefaultFriend.value) {
    showToast('平台客服不可被拉黑或者删除')
    return
  }
  try {
    await showConfirmDialog({
      title: '加入黑名单',
      message: `确定将「${displayName.value}」加入黑名单？加入后双方无法互看朋友圈；会话会从消息列表隐藏，但聊天记录不会清空，备注与朋友圈权限仍可设置。`,
      confirmButtonText: '拉黑',
      confirmButtonColor: '#ee0a24',
    })
  } catch {
    return
  }
  showLoadingToast({ message: '处理中...', forbidClick: true })
  try {
    await blockUser(userId.value)
    if (profile.value) {
      profile.value.friendStatus = 'blocked'
      profile.value.blocked = true
      profile.value.friend = true
    }
    closeToast()
    showToast('已加入黑名单')
  } catch (e) {
    closeToast()
    showToast(e instanceof Error ? e.message : '操作失败')
  }
}

async function onUnblockUser() {
  if (!profile.value || !isBlocked.value) return
  try {
    await showConfirmDialog({
      title: '移出黑名单',
      message: `确定将「${displayName.value}」移出黑名单？移出后会话会重新出现在消息列表，此前聊天记录仍会保留。`,
      confirmButtonText: '移出',
    })
  } catch {
    return
  }
  showLoadingToast({ message: '处理中...', forbidClick: true })
  try {
    await unblockUser(userId.value)
    profile.value = await fetchUserProfile(userId.value)
    closeToast()
    showToast('已移出黑名单')
  } catch (e) {
    closeToast()
    showToast(e instanceof Error ? e.message : '操作失败')
  }
}
</script>

<template>
  <div class="contact-detail-page" :class="{ 'has-bottom-actions': !isSelf }">
    <header class="pulse-page-nav hero-header">
      <button type="button" class="hero-btn" @click="goBack" aria-label="返回"><IconBack /></button>
      <h1 class="hero-header-title">个人资料</h1>
      <div v-if="profile" class="hero-header-actions">
        <button type="button" class="hero-btn" aria-label="分享名片" @click="shareVisible = true"><AppIcon name="share"  /></button>
      </div>
      <span v-else class="hero-header-placeholder" />
    </header>
    <div v-if="loading" class="loading-state">加载中...</div>

    <template v-else-if="profile">
      <section class="hero-section">
        <div class="hero-info">
          <div class="hero-identity">
            <button type="button" class="profile-avatar-button" aria-label="查看好友头像" @click="previewFriendAvatar">
            <UserAvatar
              :src="profile.avatarUrl"
              :user-id="profile.userId"
              :name="displayName"
              :initial-name="profile.nickname"
              :size="68"
              class="hero-avatar"
            />
            </button>
            <div class="hero-identity-text">
              <div class="profile-name-row">
                <h1 class="profile-name">{{ displayName }}</h1>
                <span
                  v-if="profile?.tag && !profile?.fileTransferAssistant"
                  class="profile-tag"
                  :style="friendTagStyle(profile.userId)"
                >{{ profile.tag }}</span>
              </div>
              <div v-if="showPulseId" class="profile-meta">
                <span class="meta-primary">EchoID: {{ profile.pulseId || profile.userId }}</span>
                <button type="button" class="meta-copy" aria-label="复制 EchoID" @click.stop="copyPulseId">
                  <AppIcon name="content_copy" />
                </button>
              </div>
            </div>
          </div>
          <div v-if="profile.region || profile.signature || (hasRemark && profile.nickname && !isDefaultFriend)" class="hero-rule" />
          <div v-if="hasRemark && profile.nickname && !isDefaultFriend" class="profile-nickname">昵称：{{ profile.nickname }}</div>
          <div v-if="profile.region" class="profile-region">{{ profile.region }}</div>
          <div v-if="profile.signature" class="profile-signature">签名：{{ profile.signature }}</div>
        </div>
      </section>

      <section class="content-section">
        <div class="detail-card">
          <button v-if="canManageFriendSettings" type="button" class="detail-heading detail-heading-button" @click="openMore">
            <span>朋友资料</span><AppIcon name="chevronRight" />
          </button>
          <div v-else class="detail-heading"><span>个人资料</span></div>
          <div v-if="hasRemark && canManageFriendSettings" class="detail-row"><span class="detail-key">备注</span><span>{{ displayName }}</span></div>
          <div v-if="profile.phone && !isFriend" class="detail-row"><span class="detail-key">电话</span><span>{{ profile.phone }}</span></div>
          <div v-if="profileSourceText" class="detail-row"><span class="detail-key">来源</span><span>{{ profileSourceText }}</span></div>
          <div v-if="profile.region && !isFriend" class="detail-row"><span class="detail-key">地区</span><span>{{ profile.region }}</span></div>
          <div v-if="profile.gender" class="detail-row"><span class="detail-key">性别</span><span>{{ genderLabel }}</span></div>
          <div v-if="profile.birthday" class="detail-row"><span class="detail-key">生日</span><span>{{ birthdayLabel }}</span></div>
          <div v-if="isFriend && commonGroupCount > 0" class="detail-row"><span class="detail-key">共同群聊</span><span>{{ commonGroupCount }} 个</span></div>
          <p v-if="!hasRemark && !profile.phone && !profileSourceText && !profile.region && !profile.gender && !profile.birthday && commonGroupCount === 0" class="detail-empty">暂无更多资料</p>
        </div>

        <div v-if="MOMENTS_ENABLED" class="info-list">
          <div
            v-if="isSelf || (isFriend && !isBlocked)"
            class="info-card moments-card"
            role="button"
            tabindex="0"
            @click="openPeerMoments"
            @keydown.enter.prevent="openPeerMoments"
          >
            <div class="moments-row">
              <p class="info-title">朋友圈</p>
              <div v-if="momentPreviewThumbs.length" class="moments-preview">
                <div
                  v-for="(thumb, idx) in momentPreviewThumbs"
                  :key="idx"
                  class="moments-thumb"
                >
                  <video
                    v-if="isVideoUrl(thumb)"
                    :src="thumb"
                    muted
                    playsinline
                    preload="metadata"
                    @loadedmetadata="seekVideoThumb"
                  />
                  <img v-else :src="thumb" alt="" />
                </div>
              </div>
              <span v-else class="moments-count">{{ peerMoments.length > 0 ? `${peerMoments.length} 条动态` : '暂无可见动态' }}</span>
              <AppIcon name="chevron_right" class="info-arrow" />
            </div>
          </div>

        </div>

        <div v-if="!isSelf && (isBlocked || ((isFriend || isBlockedByPeer) && !isDefaultFriend))" class="danger-zone">
          <button
            v-if="isBlocked"
            type="button"
            class="danger-item"
            @click="onUnblockUser"
          >
            <span>移出黑名单</span>
            <AppIcon class="material-symbols-outlined" name="person_off" />
          </button>
          <button
            v-else-if="(isFriend || isBlockedByPeer) && !isDefaultFriend"
            type="button"
            class="danger-item"
            @click="onBlockUser"
          >
            <span>加入黑名单</span>
            <AppIcon class="material-symbols-outlined" name="block" />
          </button>
          <button
            v-if="(isFriend || isBlockedByPeer) && !isDefaultFriend"
            type="button"
            class="danger-item delete"
            @click="onDeleteFriend"
          >
            <span>删除好友</span>
            <AppIcon name="delete"  />
          </button>
        </div>
      </section>
      <div v-if="!isSelf" class="bottom-actions">
        <button v-if="isFriend || isBlocked || isBlockedByPeer" type="button" class="bottom-action primary" @click="startChat">
          <AppIcon class="material-symbols-outlined filled" name="chat" /><span>发消息</span>
        </button>
        <button v-else-if="isPendingReceived" type="button" class="bottom-action primary" @click="onAcceptIncoming">
          <AppIcon class="material-symbols-outlined" name="how_to_reg" /><span>通过申请</span>
        </button>
        <button v-else type="button" class="bottom-action primary" @click="openAddDialog">
          <AppIcon name="person_add" /><span>{{ isPendingSent ? '再次申请' : '添加好友' }}</span>
        </button>
        <template v-if="isFriend && !profile.fileTransferAssistant">
          <button type="button" class="bottom-action secondary" @touchstart.passive="unlockCallRingtoneAudio()" @click="startVoiceCall">
            <AppIcon name="call" /><span>语音通话</span>
          </button>
          <button type="button" class="bottom-action secondary" @touchstart.passive="unlockCallRingtoneAudio()" @click="startVideoCall">
            <AppIcon name="videocam" /><span>视频通话</span>
          </button>
        </template>
      </div>
    </template>

    <div v-if="addVisible" class="dialog-mask" @click.self="closeAddDialog">
      <div class="dialog">
        <h3 class="dialog-title">申请添加好友</h3>
        <label class="dialog-label">验证信息</label>
        <textarea
          v-model="verifyMessage"
          class="dialog-textarea"
          maxlength="128"
          rows="3"
          placeholder="请输入验证信息"
        />
        <label class="dialog-label">备注名</label>
        <input
          v-model="remarkName"
          class="dialog-input"
          maxlength="64"
          placeholder="备注名（可选）"
        />
        <div class="dialog-actions">
          <AppButton variant="secondary" type="button" class="dialog-btn ghost" @click="closeAddDialog">取消</AppButton>
          <AppButton variant="primary" type="button" class="dialog-btn primary" :disabled="submitting" @click="onAddFriend">
            {{ submitting ? '发送中...' : '发送申请' }}
          </AppButton>
        </div>
      </div>
    </div>

    <AppBottomSheet
      v-model:show="moreVisible"
      position="bottom"
      round
      :style="{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }"
    >
      <div class="more-sheet">
        <div class="more-title">好友设置</div>
        <button type="button" class="more-item" :disabled="isDefaultFriend" @click="openRemarkEdit">
          <div class="more-item-text">
            <span class="more-label">设置备注</span>
            <span class="more-sub">
              {{ isDefaultFriend ? '由后台统一设置，不可修改' : (hasRemark ? displayName : '未设置') }}
            </span>
          </div>
          <AppIcon name="chevron_right" v-if="!isDefaultFriend" class="more-chevron" />
        </button>
        <div v-if="MOMENTS_ENABLED" class="more-item switch-item">
          <div class="more-item-text">
            <span class="more-label">不看他的朋友圈</span>
            <span class="more-sub">开启后对方动态不再出现在你的朋友圈</span>
          </div>
          <button
            type="button"
            class="pulse-switch"
            :class="{ on: hideHisMoments }"
            :disabled="permSaving"
            role="switch"
            :aria-checked="hideHisMoments"
            @click="onToggleHideHisMoments(!hideHisMoments)"
          >
            <span class="pulse-switch-knob" />
          </button>
        </div>
        <div v-if="MOMENTS_ENABLED" class="more-item switch-item">
          <div class="more-item-text">
            <span class="more-label">不让他看我的朋友圈</span>
            <span class="more-sub">开启后对方无法查看你的朋友圈</span>
          </div>
          <button
            type="button"
            class="pulse-switch"
            :class="{ on: rejectHisMoments }"
            :disabled="permSaving"
            role="switch"
            :aria-checked="rejectHisMoments"
            @click="onToggleRejectHisMoments(!rejectHisMoments)"
          >
            <span class="pulse-switch-knob" />
          </button>
        </div>
        <button type="button" class="more-cancel" @click="closeMore">关闭</button>
      </div>
    </AppBottomSheet>
    <ShareContactCard
      v-if="profile"
      v-model:show="shareVisible"
      :card="{ cardType: 'user', userId: profile.userId, nickname: displayName, avatarUrl: profile.avatarUrl, pulseId: profile.pulseId }"
    />

    <div v-if="remarkEditVisible" class="dialog-mask" @click.self="closeRemarkEdit">
      <div class="dialog">
        <h3 class="dialog-title">设置备注</h3>
        <label class="dialog-label">备注名</label>
        <input
          v-model="remarkDraft"
          class="dialog-input"
          maxlength="64"
          placeholder="输入备注名（可留空）"
        />
        <div class="dialog-actions">
          <AppButton variant="secondary" type="button" class="dialog-btn ghost" @click="closeRemarkEdit">取消</AppButton>
          <AppButton variant="primary" type="button" class="dialog-btn primary" :disabled="remarkSaving" @click="saveRemark">
            {{ remarkSaving ? '保存中...' : '保存' }}
          </AppButton>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.profile-avatar-button { display: block; flex: none; padding: 0; border: 0; border-radius: 50%; background: transparent; cursor: pointer; }
.contact-detail-page {
  min-height: 100vh;
  background: var(--pulse-page-bg, var(--pulse-bg));
  padding-bottom: 32px;
}

.hero-section {
  position: relative;
  height: max(300px, calc(397px - var(--pulse-header-bar-height) - var(--pulse-header-pad-top)));
  width: 100%;
  overflow: hidden;
}

.hero-bg {
  position: absolute;
  inset: 0;
  background-color: #1a1f3a;
  background-image:
    radial-gradient(circle at 78% 18%, rgba(75, 142, 255, 0.42), transparent 38%),
    radial-gradient(circle at 18% 58%, rgba(113, 82, 198, 0.34), transparent 42%),
    linear-gradient(145deg, #18213a 0%, #242044 52%, var(--pulse-bg) 100%);
  background-size: cover;
  background-position: center;
}

.hero-gradient {
  position: absolute;
  inset: 0;
  background: linear-gradient(to top, var(--pulse-bg), rgba(18, 19, 23, 0.2), transparent);
}

.hero-header {
  position: sticky;
  top: 0;
  left: 0;
  right: 0;
  z-index: 20;
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px;
  padding-top: var(--pulse-header-pad-top);
}

.hero-btn {
  width: 40px;
  height: 40px;
  border: none;
  border-radius: 50%;
  background: var(--pulse-nav-bg, rgba(30, 31, 35, 0.4));
  backdrop-filter: blur(12px);
  -webkit-backdrop-filter: blur(12px);
  color: var(--pulse-primary, var(--pulse-text));
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: transform 0.15s;
}

.hero-btn:active {
  transform: scale(0.9);
}

.hero-info {
  position: absolute;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 10;
  padding: 0 16px 24px;
}

.hero-avatar {
  display: block;
  width: 88px;
  height: 88px;
  margin-bottom: 14px;
  border: 3px solid rgba(255, 255, 255, 0.72);
  border-radius: 22px;
  object-fit: cover;
  background: var(--pulse-surface-highest);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.3);
}

.hero-avatar.initials {
  display: grid;
  place-items: center;
  color: var(--pulse-primary);
  font-size: 34px;
  font-weight: 700;
}

.profile-name-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 4px;
}

.profile-name {
  margin: 0;
  font-size: calc(28px * var(--pulse-font-scale, 1));
  font-weight: 700;
  line-height: calc(34px * var(--pulse-font-scale, 1));
  color: var(--pulse-text);
}

.profile-tag {
  flex: none;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: var(--pulse-font-caption);
  font-weight: 600;
  line-height: calc(18px * var(--pulse-font-scale, 1));
}

.profile-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px;
  font-size: var(--pulse-font-small);
  font-weight: 500;
  color: var(--pulse-text);
  opacity: 0.8;
}

.profile-nickname {
  margin-top: 6px;
  font-size: var(--pulse-font-small);
  color: rgba(227, 226, 231, 0.72);
}

.profile-region {
  margin-top: 8px;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text);
  opacity: 0.75;
}

.profile-personal-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 6px;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text);
  opacity: 0.75;
}

.profile-signature {
  margin-top: 4px;
  font-size: var(--pulse-font-small);
  line-height: 1.4;
  color: var(--pulse-text);
  opacity: 0.65;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.meta-primary {
  color: var(--pulse-primary);
}

.meta-copy {
  display: inline-grid;
  width: 24px;
  height: 24px;
  margin-left: -4px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 7px;
  background: color-mix(in srgb, var(--pulse-primary) 12%, transparent);
  color: var(--pulse-primary);
}

.meta-copy .material-symbols-outlined {
  font-size: 15px;
}

.meta-dot {
  width: 4px;
  height: 4px;
  border-radius: 50%;
  background: var(--pulse-outline-variant);
}

.content-section {
  padding: 24px 16px 0;
}

.action-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 16px;
  margin-bottom: 24px;
}

.action-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 16px 8px;
  border: none;
  border-radius: 12px;
  background: var(--pulse-surface-high);
  color: var(--pulse-text);
  cursor: pointer;
  transition: background 0.2s, opacity 0.2s;
}

.action-card:active {
  opacity: 0.8;
}

.action-card.primary {
  background: var(--pulse-primary-container);
  color: var(--pulse-on-primary-container);
}

.action-card .material-symbols-outlined {
  font-size: 24px;
  margin-bottom: 8px;
}

.action-label {
  font-size: var(--pulse-font-small);
  font-weight: 500;
}

.info-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 16px;
}

.info-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  border-radius: 12px;
  cursor: pointer;
  transition: background 0.2s;
}

.info-card:active {
  background: rgba(52, 53, 57, 0.8);
}

.info-left {
  display: flex;
  align-items: center;
  gap: 16px;
}

.info-icon {
  width: 48px;
  height: 48px;
  border-radius: 8px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.info-icon.green {
  background: rgba(4, 195, 57, 0.2);
  color: var(--pulse-secondary);
}

.info-icon.blue {
  background: rgba(173, 198, 255, 0.2);
  color: var(--pulse-primary);
}

.source-icon-svg {
  width: 24px;
  height: 24px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.8;
  stroke-linecap: round;
  stroke-linejoin: round;
}

.info-icon.purple {
  background: rgba(186, 156, 255, 0.2);
  color: #c4a8ff;
}

.moments-card {
  flex-direction: column;
  align-items: stretch;
  gap: 14px;
  padding: 18px 16px;
}

.moments-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.moments-text {
  min-width: 0;
  flex: 1;
}

.moments-text .info-sub {
  margin-top: 4px;
}

.moments-preview {
  display: flex;
  align-items: center;
  gap: 8px;
}

.moments-thumb {
  width: 56px;
  height: 56px;
  border-radius: 8px;
  overflow: hidden;
  background: var(--pulse-surface-high);
  flex-shrink: 0;
}

.moments-thumb img,
.moments-thumb video {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.info-title {
  margin: 0;
  font-size: var(--pulse-font-title);
  line-height: calc(24px * var(--pulse-font-scale, 1));
  color: var(--pulse-text);
}

.info-sub {
  margin: 2px 0 0;
  font-size: var(--pulse-font-caption);
  font-weight: 600;
  color: var(--pulse-text-secondary);
}

.source-card {
  cursor: default;
}

.source-card:active {
  transform: none;
}

.source-text {
  font-weight: 500;
  font-size: var(--pulse-font-caption);
  line-height: 1.45;
  white-space: normal;
}

.info-arrow {
  font-size: var(--pulse-font-heading);
  color: var(--pulse-outline-variant);
  transition: color 0.2s;
}

.danger-zone {
  padding-top: 16px;
  border-top: 1px solid rgba(65, 71, 85, 0.2);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.danger-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px;
  border: none;
  border-radius: 12px;
  background: transparent;
  color: var(--pulse-text);
  font-size: var(--pulse-font-body);
  cursor: pointer;
  transition: background 0.2s;
}

.danger-item:active {
  background: var(--pulse-surface-low);
}

.danger-item.delete {
  color: var(--pulse-error);
}

.danger-item.delete:active {
  background: rgba(147, 0, 10, 0.1);
}

.danger-item .material-symbols-outlined {
  font-size: 22px;
  color: var(--pulse-outline-variant);
}

.danger-item.delete .material-symbols-outlined {
  color: var(--pulse-error);
}

.loading-state {
  text-align: center;
  padding: 48px;
  color: var(--pulse-text-secondary);
}

.action-card:disabled {
  opacity: 0.55;
  cursor: default;
}

.dialog-mask {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.55);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
}

.dialog {
  width: 100%;
  max-width: 360px;
  background: var(--pulse-surface-container);
  border-radius: 16px;
  padding: 20px;
}

.dialog-title {
  margin: 0 0 16px;
  font-size: var(--pulse-font-title);
  font-weight: 600;
  color: var(--pulse-text);
}

.dialog-label {
  display: block;
  margin: 0 0 8px;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text-secondary);
}

.dialog-textarea,
.dialog-input {
  width: 100%;
  box-sizing: border-box;
  margin-bottom: 14px;
  padding: 12px 14px;
  border: none;
  border-radius: 10px;
  background: var(--pulse-surface-high);
  color: var(--pulse-text);
  font-size: var(--pulse-font-body);
  outline: none;
  resize: none;
}

.dialog-actions {
  display: flex;
  gap: 10px;
  margin-top: 4px;
}

.dialog-btn {
  flex: 1;
  border: none;
  border-radius: 10px;
  padding: 12px;
  font-size: var(--pulse-font-body);
  font-weight: 600;
  cursor: pointer;
}

.dialog-btn.ghost {
  background: var(--pulse-surface-high);
  color: var(--pulse-text-secondary);
}

.dialog-btn.primary {
  background: var(--pulse-primary-container);
  color: var(--pulse-on-primary-container);
}

.dialog-btn:disabled {
  opacity: 0.6;
}

.more-sheet {
  padding: 8px 16px 12px;
  background: var(--pulse-surface-container);
  color: var(--pulse-text);
}

.more-title {
  text-align: center;
  font-size: var(--pulse-font-small);
  color: var(--pulse-text-secondary);
  padding: 10px 0 6px;
}

.more-item {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 4px;
  border: none;
  border-bottom: 1px solid var(--pulse-divider);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.more-item.switch-item {
  cursor: default;
}

.more-item-text {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.more-label {
  font-size: var(--pulse-font-body);
  font-weight: 500;
  color: var(--pulse-text);
}

.more-sub {
  font-size: var(--pulse-font-caption);
  color: var(--pulse-text-secondary);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.more-chevron {
  font-size: var(--pulse-font-heading);
  color: var(--pulse-outline);
}

.more-cancel {
  width: 100%;
  margin-top: 8px;
  padding: 14px;
  border: none;
  border-radius: 12px;
  background: var(--pulse-surface-high);
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-body);
  font-weight: 600;
  cursor: pointer;
}

.hero-header-actions { display: flex; align-items: center; gap: 12px; }

:global(:root[data-theme='light'] .pulse-switch:not(.on)) {
  background: #c8d8e4;
}

.pulse-switch {
  flex-shrink: 0;
  width: 46px;
  height: 28px;
  border: none;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.18);
  padding: 2px;
  cursor: pointer;
  transition: background 0.2s ease;
}

.pulse-switch.on {
  background: var(--pulse-primary-container);
}

.pulse-switch:disabled {
  opacity: 0.55;
  cursor: default;
}

.pulse-switch-knob {
  display: block;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: transform 0.2s ease;
}

.pulse-switch.on .pulse-switch-knob {
  transform: translateX(18px);
}

/* Profile layout follows the light cards and blue controls used on “我的”. */
.contact-detail-page {
  min-height: 100%;
  padding-bottom: 32px;
  background: var(--pulse-page-bg);
}

.contact-detail-page.has-bottom-actions {
  padding-bottom: 118px;
}

.hero-header {
  position: relative;
  min-height: calc(var(--pulse-header-pad-top) + 56px);
  padding: var(--pulse-header-pad-top) 16px 12px;
  background: linear-gradient(155deg, #d6efff, #eaf7ff);
}

.hero-header-title {
  margin: 0;
  position: absolute;
  left: 50%;
  transform: translateX(-50%);
  color: var(--pulse-text);
  font-size: var(--pulse-font-title);
  font-weight: 700;
  white-space: nowrap;
}

.hero-header-placeholder {
  width: 40px;
}

.hero-btn {
  background: transparent;
  backdrop-filter: none;
  -webkit-backdrop-filter: none;
}

.hero-section {
  height: auto;
  min-height: 0;
  overflow: visible;
  padding: 16px 16px 0;
  background: linear-gradient(#eaf7ff, var(--pulse-page-bg));
}

.hero-info {
  position: relative;
  inset: auto;
  z-index: auto;
  padding: 20px;
  border: 1px solid var(--pulse-border);
  border-radius: 20px;
  background: var(--pulse-surface-container);
  box-shadow: 0 8px 24px rgba(39, 72, 102, 0.1);
}

.hero-identity {
  display: flex;
  align-items: center;
  gap: 16px;
  min-width: 0;
}

.hero-identity-text {
  min-width: 0;
  flex: 1;
}

.hero-avatar {
  width: 68px;
  height: 68px;
  flex: 0 0 68px;
  margin: 0;
  border: 1px solid var(--pulse-border);
  border-radius: 22px;
  box-shadow: none;
}

.hero-avatar.initials {
  font-size: 26px;
}

.profile-name-row {
  margin: 0 0 5px;
}

.profile-name {
  overflow: hidden;
  max-width: 100%;
  color: var(--pulse-text);
  font-size: calc(23px * var(--pulse-font-scale, 1));
  line-height: 1.3;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-meta {
  gap: 5px;
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-small);
  opacity: 1;
}

.meta-primary {
  overflow: hidden;
  color: var(--pulse-text-secondary);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.meta-copy {
  flex: 0 0 24px;
  background: transparent;
}

.hero-rule {
  height: 1px;
  margin: 18px 0 12px;
  background: var(--pulse-divider);
}

.profile-nickname,
.profile-region,
.profile-signature {
  margin: 5px 0 0;
  color: var(--pulse-text-secondary);
  font-size: var(--pulse-font-small);
  line-height: 1.45;
  opacity: 1;
}

.content-section {
  padding: 12px 16px 0;
}

.detail-card,
.moments-card,
.danger-zone {
  border: 1px solid var(--pulse-border);
  border-radius: 20px;
  background: var(--pulse-surface-container);
  box-shadow: 0 8px 24px rgba(39, 72, 102, 0.08);
}

.detail-card {
  padding: 18px 19px;
}

.detail-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  width: 100%;
  margin: 0 0 12px;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--pulse-text);
  font: inherit;
  font-size: var(--pulse-font-title);
  font-weight: 700;
  text-align: left;
}

.detail-heading-button {
  cursor: pointer;
}

.detail-heading .material-symbols-outlined {
  color: var(--pulse-outline);
  font-size: 18px;
}

.detail-row {
  display: flex;
  align-items: baseline;
  gap: 16px;
  width: 100%;
  margin-top: 7px;
  color: var(--pulse-text);
  font-size: var(--pulse-font-small);
  line-height: 1.55;
}

.detail-key {
  flex: 0 0 58px;
  color: var(--pulse-outline);
}

.detail-empty,
.moments-count {
  margin: 0;
  color: var(--pulse-outline);
  font-size: var(--pulse-font-small);
}

.info-list {
  gap: 12px;
  margin: 12px 0 16px;
}

.moments-card {
  display: block;
  padding: 14px 17px 14px 19px;
  cursor: pointer;
}

.moments-row {
  min-height: 51px;
}

.moments-row .info-title {
  flex: 0 0 auto;
  font-weight: 700;
}

.moments-preview {
  gap: 5px;
  margin-left: auto;
}

.moments-thumb {
  width: 51px;
  height: 51px;
}

.moments-count {
  margin-left: auto;
}

.danger-zone {
  gap: 0;
  margin-top: 16px;
  padding: 0;
  overflow: hidden;
}

.danger-item {
  min-height: 58px;
  padding: 16px 20px;
  border-radius: 0;
  font: inherit;
  font-size: var(--pulse-font-body);
  text-align: left;
}

.danger-item + .danger-item {
  border-top: 1px solid var(--pulse-divider);
}

.danger-item:active {
  background: var(--pulse-pressed);
}

.danger-item .material-symbols-outlined {
  color: var(--pulse-outline);
}

.danger-item.delete .material-symbols-outlined {
  color: var(--pulse-error);
}

.bottom-actions {
  position: fixed;
  right: 0;
  bottom: 0;
  left: 0;
  z-index: 30;
  display: flex;
  gap: 10px;
  padding: 12px 16px max(20px, env(safe-area-inset-bottom, 0px));
  border-top: 1px solid var(--pulse-divider);
  background: var(--pulse-nav-bg);
  backdrop-filter: blur(14px);
  -webkit-backdrop-filter: blur(14px);
}

.bottom-action {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 3px;
  min-width: 0;
  min-height: 58px;
  padding: 5px 3px;
  border: 1px solid transparent;
  border-radius: 14px;
  font: inherit;
  font-size: var(--pulse-font-caption);
  font-weight: 700;
  white-space: nowrap;
  cursor: pointer;
}

.bottom-action .material-symbols-outlined {
  font-size: 21px;
}

.bottom-action.primary {
  color: #fff;
  background: var(--pulse-primary-gradient);
  box-shadow: 0 6px 14px rgba(0, 122, 255, 0.18);
}

.bottom-action.secondary {
  border-color: var(--pulse-border);
  color: var(--pulse-primary);
  background: var(--pulse-surface-low);
}

.bottom-action:active {
  opacity: 0.8;
}
</style>
