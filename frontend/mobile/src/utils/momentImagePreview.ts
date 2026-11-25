import { reactive } from 'vue'
import { showImagePreview } from '@/utils/imagePreview'
import type { MomentItem } from '@/api/moments'
import { fileDownloadUrl } from '@/api/file'
import { openMediaActions } from '@/composables/useMediaActions'
import { getStableMomentMedia, loadMomentMedia, type MomentMediaVariant } from './momentMedia'

/** Open immediately, then resolve protected images around the visible slide. */
export function openMomentImagePreview(
  item: MomentItem,
  sourceIndex: number,
  renderedImages: string[],
  onLoaded: (fileId: string, variant: MomentMediaVariant) => void,
) {
  const indexes = Array.from({ length: Math.max(item.images.length, item.originalImages.length) }, (_, i) => i)
    .filter((i) => item.mediaTypes?.[i] !== 'video')
  const start = Math.max(0, indexes.indexOf(sourceIndex))
  const ready = new Set<number>()
  const pending = new Set<number>()
  let closed = false
  const images = reactive(indexes.map((i, slide) => {
    const fileId = item.mediaFileIds?.[i]
    if (!fileId) {
      ready.add(slide)
      return renderedImages[i] || item.images[i] || item.originalImages[i] || ''
    }
    const cached = getStableMomentMedia(fileId, 'image', 'preview')
    if (cached) {
      onLoaded(fileId, cached.variant)
      if (cached.variant !== 'thumb') ready.add(slide)
    }
    return cached?.url || renderedImages[i] || ''
  }))

  async function load(slide: number) {
    if (closed || slide < 0 || slide >= indexes.length || ready.has(slide) || pending.has(slide)) return
    const fileId = item.mediaFileIds?.[indexes[slide]]
    if (!fileId) return
    pending.add(slide)
    try {
      const url = await loadMomentMedia(fileId, 'image', 'preview', fileDownloadUrl(fileId, 'preview'),
        (variant) => { if (!closed) onLoaded(fileId, variant) })
      if (url && !closed) {
        images[slide] = url
        ready.add(slide)
      }
    } finally {
      pending.delete(slide)
    }
  }

  function loadAround(slide: number) {
    void load(slide)
    void load(slide + 1)
    void load(slide - 1)
  }

  showImagePreview({
    images,
    startPosition: start,
    closeable: true,
    closeIconPosition: 'top-right',
    onClose: () => { closed = true },
    onChange: loadAround,
    onLongPress: ({ index }: { index: number }) => {
      if (images[index]) {
        const i = indexes[index]
        openMediaActions({
          url: images[index], kind: 'image', fileId: item.mediaFileIds?.[i],
          originalUrl: item.originalImages[i],
        })
      }
    },
  } as Parameters<typeof showImagePreview>[0] & { onLongPress: (event: { index: number }) => void })
  loadAround(start)
}
