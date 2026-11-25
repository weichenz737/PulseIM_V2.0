import { Directory, Filesystem } from '@capacitor/filesystem'
import { isIOS } from './platform'

export function writeWavHeader(view: DataView, sampleRate: number, numSamples: number) {
  const byteRate = sampleRate * 2
  const blockAlign = 2
  const dataSize = numSamples * 2
  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, byteRate, true)
  view.setUint16(32, blockAlign, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataSize, true)
}

// iOS accepts short PCM WAV notification sounds in Library/Sounds.
async function notificationWav(source: Blob): Promise<Blob> {
  const sampleRate = 22050
  const context = new OfflineAudioContext(1, 1, sampleRate)
  const audio = await context.decodeAudioData(await source.arrayBuffer())
  const frames = Math.min(audio.length, sampleRate * 29)
  if (!frames) throw new Error('铃声文件没有音频')
  const samples = new Float32Array(frames)
  for (let channel = 0; channel < audio.numberOfChannels; channel++) {
    const input = audio.getChannelData(channel)
    for (let i = 0; i < frames; i++) samples[i] += input[i]! / audio.numberOfChannels
  }
  const bytes = new ArrayBuffer(44 + frames * 2)
  const view = new DataView(bytes)
  writeWavHeader(view, sampleRate, frames)
  for (let i = 0; i < frames; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]!))
    view.setInt16(44 + i * 2, s < 0 ? s * 32768 : s * 32767, true)
  }
  return new Blob([bytes], { type: 'audio/wav' })
}

const pending = new Map<string, Promise<string>>()
export function prepareDeviceRingtone(url: string, cachedSource: (url: string) => Promise<string>): Promise<string> {
  const existing = pending.get(url)
  if (existing) return existing
  const task = prepare(url, cachedSource).finally(() => pending.delete(url))
  pending.set(url, task)
  return task
}

async function prepare(url: string, cachedSource: (url: string) => Promise<string>) {
  // Uploads have immutable, versioned URLs. Check disk before touching the network.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url))
  const key = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  const directory = isIOS ? Directory.Library : Directory.Data
  const path = isIOS ? 'Sounds/pulse-' + key + '.wav' : 'incoming-ringtones/' + key
  const hit = await Filesystem.stat({ directory, path }).catch(() => null)
  if (hit && hit.size > 0) return key
  const response = await fetch(await cachedSource(url))
  if (!response.ok) throw new Error('铃声下载失败，请重试')
  const source = await response.blob()
  if (!source.size || /text\/|application\/json/i.test(source.type)) throw new Error('铃声文件无效')
  const sound = isIOS ? await notificationWav(source) : source
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result).split(',')[1]!)
    reader.readAsDataURL(sound)
  })
  const temp = path + '.part'
  try {
    await Filesystem.writeFile({ directory, path: temp, data, recursive: true })
    await Filesystem.rename({ directory, from: temp, to: path })
  } catch (error) {
    await Filesystem.deleteFile({ directory, path: temp }).catch(() => {})
    throw error
  }
  return key
}
