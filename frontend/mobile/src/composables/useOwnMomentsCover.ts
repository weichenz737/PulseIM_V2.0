import { onActivated, onDeactivated, onMounted, onUnmounted, ref, watch } from 'vue'
import { useUserStore } from '@/stores/user'
import { fetchUserProfile, updateUserProfile } from '@/api/contact'
import { extractChatFileId, normalizeUploadContentType, resolveFileUrl, uploadChatFile } from '@/api/file'
import { getCachedChatFile } from '@/utils/fileCache'
import { createMomentMediaCacheGuard, getStableMomentMedia, loadMomentMediaWithRetry } from '@/utils/momentMedia'

const COVER_CHANGED = 'pulse:own-moments-cover-changed'
export function useOwnMomentsCover() {
  const user = useUserStore()
  const coverUrl = ref(''), hydrating = ref(false), updating = ref(false)
  let source = '', paintVersion = 0, profileVersion = 0, uploadVersion = 0
  let refreshTask: Promise<void> | null = null
  let refreshedOwner = ''
  let guard = createMomentMediaCacheGuard()
  const owner = () => String(user.userId || '').trim()
  const storageKey = () => `pulse_moments_cover_source:${owner() || 'anonymous'}`

  async function paint(url: string, version: number) {
    if (version !== paintVersion || !url) return
    if (coverUrl.value === url) { hydrating.value = false; return }
    const image = new Image()
    const loaded = await new Promise<boolean>(resolve => {
      image.onload = () => resolve(true); image.onerror = () => resolve(false)
      image.src = url
      if (image.complete) resolve(image.naturalWidth > 0)
    })
    if (!loaded || version !== paintVersion) return
    try { await image.decode?.() } catch { /* load event suffices on older WebViews */ }
    if (version === paintVersion) { coverUrl.value = url; hydrating.value = false }
  }
  function setSource(raw: string) {
    source = String(raw || '').trim()
    const version = ++paintVersion
    try { if (source) localStorage.setItem(storageKey(), source); else localStorage.removeItem(storageKey()) } catch { /* best effort */ }
    const resolved = resolveFileUrl(source)
    if (!resolved) { coverUrl.value = ''; hydrating.value = false; return }
    const id = extractChatFileId(resolved)
    if (!id) { hydrating.value = !coverUrl.value; void paint(resolved, version); return }
    const stable = getStableMomentMedia(id, 'image', 'preview')
    if (stable) {
      guard.onLoaded(id, stable.variant); coverUrl.value = stable.url; hydrating.value = false
      return
    }
    hydrating.value = !coverUrl.value
    // Restore disk cache without waiting for the profile request after a restart.
    void getCachedChatFile('image', id, 'preview').then(url => {
      if (url && version === paintVersion) { guard.onLoaded(id, 'preview'); void paint(url, version) }
    }).catch(() => {})
    void loadMomentMediaWithRetry(id, 'image', 'preview', undefined, 3,
      variant => { if (version === paintVersion) guard.onLoaded(id, variant) })
      .then(url => { if (url) void paint(url, version) }).catch(() => {})
  }
  function reset() {
    refreshedOwner = ''
    paintVersion++; profileVersion++; uploadVersion++; refreshTask = null
    guard.dispose(); guard = createMomentMediaCacheGuard()
    source = ''; coverUrl.value = ''; updating.value = false; hydrating.value = false
    let remembered = ''
    try { remembered = localStorage.getItem(storageKey()) || '' } catch { /* no storage */ }
    if (remembered) setSource(remembered)
  }
  function refresh(force = false): Promise<void> {
    if (refreshTask) return refreshTask
    const account = owner(), version = ++profileVersion
    if (!account) return Promise.resolve()
    if (!force && refreshedOwner === account) return Promise.resolve()
    const task = (async () => {
      try {
        const profile = await fetchUserProfile()
        if (account !== owner() || version !== profileVersion) return
        refreshedOwner = account
        user.setUserInfo({ nickname: profile.nickname, avatar: profile.avatarUrl, signature: profile.signature, pulseId: profile.pulseId })
        setSource(profile.momentsCoverUrl || '')
      } catch { /* preserve the remembered/visible cover on transient failure */ }
    })()
    refreshTask = task
    void task.finally(() => { if (refreshTask === task) refreshTask = null })
    return task
  }
  async function save(file: File): Promise<boolean> {
    if (updating.value) return false
    if (!normalizeUploadContentType(file).startsWith('image/')) throw new Error('请选择图片')
    if (file.size > 100 * 1024 * 1024) throw new Error('图片不能超过 100MB')
    const account = owner(), version = ++uploadVersion
    if (!account) throw new Error('请先登录')
    updating.value = true; profileVersion++
    try {
      const uploaded = await uploadChatFile(file)
      if (account !== owner() || version !== uploadVersion) return false
      const next = uploaded.originalUrl || uploaded.url
      if (!next) throw new Error('封面上传失败')
      await updateUserProfile({ momentsCoverUrl: next })
      if (account !== owner() || version !== uploadVersion) return false
      profileVersion++; setSource(next)
      window.dispatchEvent(new CustomEvent(COVER_CHANGED, { detail: { ownerId: account, source: next } }))
      return true
    } finally { if (account === owner() && version === uploadVersion) updating.value = false }
  }
  function onChanged(event: Event) {
    const detail = (event as CustomEvent<{ownerId: string; source: string}>).detail
    if (!detail || detail.ownerId !== owner()) return
    profileVersion++
    if (detail.source !== source) setSource(detail.source)
  }
  watch(() => user.userId, () => { reset(); void refresh() }, { immediate: true, flush: 'sync' })
  onMounted(() => { window.addEventListener(COVER_CHANGED, onChanged); void refresh() })
  onActivated(() => { guard.activate(); if (source && !coverUrl.value) setSource(source); void refresh() })
  onDeactivated(() => guard.deactivate())
  onUnmounted(() => {
    paintVersion++; profileVersion++; uploadVersion++
    guard.dispose(); window.removeEventListener(COVER_CHANGED, onChanged)
  })
  return { coverUrl, hydrating, updating, refresh, save }
}
