import { reactive, shallowReactive, watch } from 'vue'
import type { ImagePreviewOptions } from 'vant'
import { extractChatFileId, resolveFileUrl } from '@/api/file'
import { fetchBinaryResponse } from '../../../shared/resumableDownload'
import { cacheChatFile, getCachedChatFile, getStableChatFileUrl, storeChatFileBlob, type ChatCacheVariant } from './fileCache'

type PreviewOptions = ImagePreviewOptions & {
  onLongPress?: (event: { index: number }) => void
  prefetchAdjacent?: boolean
}
interface PreviewSession {
  options: PreviewOptions
  images: string[]
  active: number
  close(): Promise<void>
  change(index: number): void
  finish(): void
}
export const imagePreviewState = shallowReactive({ session: null as PreviewSession | null })

function imageCacheKey(source: string): { id: string; variant: ChatCacheVariant; url: string } | null {
  if (!source || /^(blob:|data:)/i.test(source)) return null
  const url = resolveFileUrl(source)
  const id = extractChatFileId(url)
  const variant = new URL(url, window.location.origin).searchParams.get('variant')
  return {
    id: id || `image-url:${url}`,
    variant: variant === 'preview' || variant === 'thumb' ? variant : 'original',
    url,
  }
}

/** All non-chat image entry points use the same back bar and attachment cache. */
export function showImagePreview(input: string[] | PreviewOptions, startPosition = 0): PreviewSession {
  imagePreviewState.session?.finish()
  const options: PreviewOptions = Array.isArray(input) ? { images: input, startPosition } : input
  const images = reactive<string[]>([])
  const pending = new Map<number, string>()
  const completed = new Map<number, string>()
  let closed = false
  let stopWatching: (() => void) | undefined

  async function load(index: number) {
    const source = options.images[index]
    if (closed || !source || pending.get(index) === source || completed.get(index) === source) return
    const key = imageCacheKey(source)
    if (!key) return
    pending.set(index, source)
    try {
      const fileId = extractChatFileId(key.url)
      let url = getStableChatFileUrl(key.id, key.variant) || await getCachedChatFile('image', key.id, key.variant)
      if (!url && key.variant === 'original') {
        // Display an already loaded local preview while the requested original
        // is read/downloaded. Never hand a protected remote URL to <img>.
        for (const variant of ['preview', 'thumb'] as const) {
          const local = getStableChatFileUrl(key.id, variant) || await getCachedChatFile('image', key.id, variant)
          if (local) {
            if (!closed && source === options.images[index]) images[index] = local
            break
          }
        }
      }
      if (!url) {
        if (fileId) {
          url = await cacheChatFile('image', fileId, key.variant, key.url)
        } else {
          // Public images receive no account authorization header.
          const response = await fetchBinaryResponse(key.url)
          if (!response.ok) throw new Error('图片加载失败')
          const blob = await response.blob()
          if (blob.type && !blob.type.startsWith('image/') && blob.type !== 'application/octet-stream') return
          url = await storeChatFileBlob('image', key.id, key.variant, blob)
        }
      }
      if (!closed && source === options.images[index]) {
        images[index] = url
        completed.set(index, source)
      }
    } catch {
      // Keep the rendered source if the cache or network is unavailable.
    } finally {
      if (pending.get(index) === source) pending.delete(index)
    }
  }

  function loadAround(index: number) {
    void load(index)
    if (options.prefetchAdjacent !== false) {
      void load(index + 1)
      void load(index - 1)
    }
  }

  const session: PreviewSession = shallowReactive({
    options,
    images,
    active: Math.max(0, Math.min(options.startPosition || 0, options.images.length - 1)),
    async close() {
      if (closed) return
      const allowed = options.beforeClose?.(session.active)
      if (allowed === false || (allowed instanceof Promise && await allowed === false)) return
      session.finish()
    },
    change(index) {
      session.active = index
      options.onChange?.(index)
      loadAround(index)
    },
    finish() {
      if (closed) return
      closed = true
      stopWatching?.()
      if (imagePreviewState.session === session) imagePreviewState.session = null
      options.onClose?.()
    },
  })
  stopWatching = watch(() => [...options.images], (sources) => {
    sources.forEach((source, index) => {
      const key = imageCacheKey(source)
      if (completed.get(index) !== source) {
        images[index] = key
          ? getStableChatFileUrl(key.id, key.variant) || getStableChatFileUrl(key.id, 'preview') || getStableChatFileUrl(key.id, 'thumb') || ''
          : source
      }
    })
    images.length = sources.length
    loadAround(session.active)
  }, { immediate: true })
  imagePreviewState.session = session
  return session
}

export function closeImagePreview(): boolean {
  const session = imagePreviewState.session
  if (!session) return false
  void session.close()
  return true
}
