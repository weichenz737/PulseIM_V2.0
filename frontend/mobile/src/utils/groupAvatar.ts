import { resolveAvatarUrl } from '@/api/file'
import { loadCachedUserAvatar } from '@/stores/avatarCache'
import { defaultAvatarUrl } from './registrationAvatars'

export interface FoundingGroupMember {
  userId: string
  avatar?: string
}

/** Same circular-frame-safe layout as the server's AvatarImages.groupImage. */
export function groupAvatarLayout(count: number) {
  const total = Math.min(9, Math.max(0, count))
  if (!total) throw new Error('群成员不能为空')
  const columns = total === 1 ? 1 : total <= 4 ? 2 : 3
  const gap = 8
  const padding = columns === 3 ? 30 : columns === 2 ? 24 : 8
  const size = Math.floor((256 - padding * 2 - gap * (columns - 1)) / columns)
  const rows = Math.ceil(total / columns)
  const top = Math.floor((256 - (rows * size + (rows - 1) * gap)) / 2)
  return Array.from({ length: total }, (_, index) => {
    const row = Math.floor(index / columns)
    const inRow = Math.min(columns, total - row * columns)
    const left = Math.floor((256 - (inRow * size + (inRow - 1) * gap)) / 2)
    return { x: left + index % columns * (size + gap), y: top + row * (size + gap), size }
  })
}

function loadImage(source: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('头像加载失败'))
    image.src = source
  })
}

/** Old servers accept image data URLs for group avatars; persist the founding snapshot there. */
export async function renderFoundingGroupAvatar(ownerId: string, founders: FoundingGroupMember[]): Promise<string> {
  const members = founders.filter((member, index, all) => member.userId
    && all.findIndex(other => other.userId === member.userId) === index).slice(0, 9)
  const layout = groupAvatarLayout(members.length)
  const images = await Promise.all(members.map(async member => {
    if (member.avatar) {
      try {
        const source = resolveAvatarUrl(member.avatar)
        const cached = /^(data:|blob:)/.test(source) ? source
          : await loadCachedUserAvatar(ownerId, member.userId, source)
        if (cached) return await loadImage(cached)
      } catch { /* Unavailable profile media uses the app's stable default. */ }
    }
    return loadImage(await defaultAvatarUrl(member.userId))
  }))
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 256
  const context = canvas.getContext('2d')
  if (!context) throw new Error('群头像生成失败')
  context.fillStyle = '#e8eef4'
  context.fillRect(0, 0, 256, 256)
  images.forEach((image, index) => {
    const { x, y, size } = layout[index]!
    const side = Math.min(image.naturalWidth, image.naturalHeight)
    context.save()
    context.beginPath()
    context.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2)
    context.clip()
    context.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2,
      side, side, x, y, size, size)
    context.restore()
  })
  return canvas.toDataURL('image/jpeg', 0.85)
}
