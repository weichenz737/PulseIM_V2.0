import presets from '@/assets/avatars/presets.png'
import neutral from '@/assets/avatars/default.png'

export interface RegistrationAvatar {
  id: string
  label: string
  src: string
  cell?: number
}

export const defaultRegistrationAvatar: RegistrationAvatar = {
  id: 'default', label: '默认头像', src: neutral,
}
const labels = ['蓝衣男孩', '短发女孩', '眼镜男孩', '帽子女孩', '耳机男孩', '丸子头女孩', '小猫', '小狗', '熊猫']
// Bounds of the colored circles in the supplied 1254px sheet, excluding white gutters.
// Keep in sync with AvatarImages.PRESET_BOUNDS on the server.
export const avatarCropBounds = [
  [54, 63, 366, 366], [443, 60, 367, 367], [834, 60, 369, 368],
  [46, 461, 372, 370], [438, 461, 372, 370], [830, 461, 374, 370],
  [47, 869, 364, 360], [440, 867, 366, 362], [836, 867, 367, 362],
] as const
export const registrationAvatars: RegistrationAvatar[] = labels.map((label, cell) => ({
  id: String(cell + 1), label, cell, src: `${presets}#avatar-${cell + 1}`,
}))

export function registrationAvatarStyle(avatar: RegistrationAvatar): Record<string, string> {
  if (avatar.cell == null) return { backgroundImage: `url("${neutral}")`, backgroundSize: 'cover' }
  const [x, y, width, height] = avatarCropBounds[avatar.cell]!
  return {
    backgroundImage: `url("${presets}")`,
    backgroundSize: `${1254 / width! * 100}% ${1254 / height! * 100}%`,
    backgroundPosition: `${x! / (1254 - width!) * 100}% ${y! / (1254 - height!) * 100}%`,
  }
}

/** A stable pseudo-random assignment keeps legacy users identical across devices. */
export function defaultAvatarForUser(userId?: string): RegistrationAvatar {
  if (!userId) return defaultRegistrationAvatar
  let hash = 2166136261
  for (const char of String(userId)) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619)
  return registrationAvatars[(hash >>> 0) % registrationAvatars.length]
}

/** Preserve a user's selected built-in portrait when its network image is unavailable. */
export function fallbackAvatarForUser(userId?: string, source = ''): RegistrationAvatar {
  const selected = source.match(/\/v1\/auth\/avatars\/preset-([1-9])(?:[?#]|$)/)
  if (selected) return registrationAvatars[Number(selected[1]) - 1]!
  if (/\/v1\/auth\/avatars\/default(?:[?#]|$)/.test(source)) return defaultRegistrationAvatar
  return defaultAvatarForUser(userId)
}

const prepared = new Map<string, Promise<File>>()
const previewUrls = new Map<string, Promise<string>>()
const preparedPreviewUrls = new Map<string, string>()

/** Crop the supplied sheet at runtime, preserving the nine original drawings. */
export function registrationAvatarFile(avatar: RegistrationAvatar): Promise<File> {
  const existing = prepared.get(avatar.id)
  if (existing) return existing
  const task = createAvatarFile(avatar)
  prepared.set(avatar.id, task)
  void task.catch(() => prepared.delete(avatar.id))
  return task
}

async function createAvatarFile(avatar: RegistrationAvatar): Promise<File> {
  const image = new Image()
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve()
    image.onerror = () => reject(new Error('头像加载失败，请重试'))
    image.src = avatar.cell == null ? neutral : presets
  })
  const canvas = document.createElement('canvas')
  canvas.width = 256
  canvas.height = 256
  const context = canvas.getContext('2d')
  if (!context) throw new Error('头像加载失败，请重试')
  if (avatar.cell == null) {
    context.drawImage(image, 0, 0, 256, 256)
  } else {
    const [x, y, width, height] = avatarCropBounds[avatar.cell]!
    const scaleX = image.naturalWidth / 1254
    const scaleY = image.naturalHeight / 1254
    context.drawImage(image, x! * scaleX, y! * scaleY, width! * scaleX, height! * scaleY, 0, 0, 256, 256)
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('头像加载失败，请重试')
  return new File([blob], `avatar-${avatar.id}.png`, { type: 'image/png' })
}

export function defaultAvatarUrl(userId?: string, source = ''): Promise<string> {
  const avatar = fallbackAvatarForUser(userId, source)
  let task = previewUrls.get(avatar.id)
  if (!task) {
    task = registrationAvatarFile(avatar).then(file => {
      const url = URL.createObjectURL(file)
      preparedPreviewUrls.set(avatar.id, url)
      return url
    })
    previewUrls.set(avatar.id, task)
    void task.catch(() => previewUrls.delete(avatar.id))
  }
  return task
}


/** Read the same already-rendered default portrait without a first-message async gap. */
export function getPreparedDefaultAvatarUrl(userId?: string, source = ''): string {
  return preparedPreviewUrls.get(fallbackAvatarForUser(userId, source).id) || ''
}

/** Built-in artwork already exists on the API; registration must not depend on object storage. */
export function registrationAvatarServerUrl(selection?: string): string | undefined {
  if (!selection || selection === defaultRegistrationAvatar.src) return '/api/v1/auth/avatars/default'
  const preset = registrationAvatars.find(avatar => avatar.src === selection)
  return preset ? `/api/v1/auth/avatars/preset-${preset.id}` : undefined
}
