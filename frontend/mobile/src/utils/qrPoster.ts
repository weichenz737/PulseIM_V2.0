import { defaultAvatarUrl } from '@/utils/registrationAvatars'
import QRCode from 'qrcode'
import { cachedDisplayImage } from './displayImageCache'
import { loadCachedUserAvatar } from '@/stores/avatarCache'
import { resolveAvatarUrl } from '@/api/file'

export interface QrPosterIdentity { userId: string; nickname: string; pulseId: string; avatar?: string }
const font = 'system-ui, -apple-system, "Noto Sans SC", "Microsoft YaHei", sans-serif'

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img); img.onerror = () => reject(new Error('图片加载失败'))
    img.src = src
  })
}
function wrapName(ctx: CanvasRenderingContext2D, name: string): string[] {
  const lines: string[] = []; let line = ''
  for (const char of Array.from(name)) {
    if (line && ctx.measureText(line + char).width > 720) { lines.push(line); line = '' }
    line += char
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['Pulse 用户']
}
export async function renderQrPoster(payload: string, identity: QrPosterIdentity, kind: 'payment' | 'profile'): Promise<string> {
  if (!payload || !identity.pulseId) throw new Error('用户资料尚未加载，请稍后重试')
  const revision = JSON.stringify([1, payload, identity.pulseId, identity.nickname, identity.avatar || ''])
  return cachedDisplayImage(identity.userId, 'qr-poster:' + kind, revision, () => drawPoster(payload, identity, kind))
}

async function drawPoster(payload: string, identity: QrPosterIdentity, kind: 'payment' | 'profile') {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('当前设备无法生成二维码图片')
  canvas.width = 1080
  ctx.font = `600 56px ${font}`
  const name = identity.nickname.trim() || 'Pulse 用户'
  // Keep long names complete; extend the image rather than truncate identity.
  const lines = wrapName(ctx, name), extra = Math.max(0, lines.length - 1) * 66
  canvas.height = 1440 + extra
  const background = ctx.createLinearGradient(0, 0, 0, canvas.height)
  background.addColorStop(0, '#d9f1ff'); background.addColorStop(.65, '#f5faff'); background.addColorStop(1, '#e9f4ff')
  ctx.fillStyle = background; ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#0785ff'
  await document.fonts.load('64px vant-icon')
  ctx.font = `650 56px ${font}`
  const brandLeft = (1080 - 80 - ctx.measureText('Pulse').width) / 2
  ctx.font = '64px vant-icon'; ctx.fillText(String.fromCharCode(kind === 'payment' ? 0xe6c4 : 0xe6c2), brandLeft + 32, 80)
  ctx.font = `650 56px ${font}`; ctx.textAlign = 'left'; ctx.fillText('Pulse', brandLeft + 80, 80)
  ctx.textAlign = 'center'; ctx.font = `700 62px ${font}`
  ctx.fillText(kind === 'payment' ? '我的收款码' : '我的二维码', 540, 184)
  ctx.beginPath(); ctx.roundRect(114, 250, 852, 1050 + extra, 56)
  ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.strokeStyle = '#c4ddff'; ctx.lineWidth = 2; ctx.stroke()
  let avatar: HTMLImageElement | null = null
  if (identity.avatar) {
    try {
      const source = resolveAvatarUrl(identity.avatar)
      const src = /^(blob:|data:)/.test(source) ? source : await loadCachedUserAvatar(identity.userId, identity.userId, source)
      if (src) avatar = await loadImage(src)
    } catch { /* An unavailable avatar uses the same initial fallback as the app. */ }
  }
  if (!identity.avatar) {
    try { avatar = await loadImage(await defaultAvatarUrl(identity.userId)) } catch { /* keep the fallback when image decoding fails */ }
  }
  ctx.save(); ctx.beginPath(); ctx.arc(540, 358, 68, 0, Math.PI * 2); ctx.clip()
  ctx.fillStyle = '#328fff'; ctx.fillRect(472, 290, 136, 136)
  if (avatar) {
    const side = Math.min(avatar.naturalWidth, avatar.naturalHeight)
    ctx.drawImage(avatar, (avatar.naturalWidth-side)/2, (avatar.naturalHeight-side)/2, side, side, 472, 290, 136, 136)
  } else {
    ctx.fillStyle = '#fff'; ctx.font = `650 64px ${font}`; ctx.fillText(Array.from(name)[0]!.toUpperCase(), 540, 362)
  }
  ctx.restore(); ctx.fillStyle = '#101b2e'; ctx.font = `700 56px ${font}`
  lines.forEach((line, i) => ctx.fillText(line, 540, 484 + i * 66))
  ctx.fillStyle = '#627788'; ctx.font = `38px ${font}`; ctx.fillText(`Pulse ID: ${identity.pulseId}`, 540, 538 + extra)
  const modules = QRCode.create(payload, { errorCorrectionLevel: 'M' }).modules.size + 8
  const scale = Math.max(1, Math.round(500 / (modules - 8)))
  const side = modules * scale
  const qr = await loadImage(await QRCode.toDataURL(payload, { width: side, margin: 4, errorCorrectionLevel: 'M', color: { dark: '#101217', light: '#ffffff' } }))
  ctx.imageSmoothingEnabled = false; ctx.drawImage(qr, Math.floor((1080-side)/2), 640 - 4 * scale + extra, side, side)
  ctx.fillStyle = '#344d65'; ctx.font = `36px ${font}`
  ctx.fillText(kind === 'payment' ? '使用 Pulse 扫一扫，向我转账' : '使用 Pulse 扫一扫，添加我为好友', 540, 1250 + extra)
  ctx.fillStyle = '#5f788d'; ctx.font = `32px ${font}`
  ctx.fillText(kind === 'payment' ? '扫码付款前，请核对收款人信息。' : '扫码即可查看我的个人资料。', 540, 1360 + extra)
  return { value: canvas.toDataURL('image/png'), temporary: !avatar }
}
