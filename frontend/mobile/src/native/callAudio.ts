import { Directory, statFile, writeFile } from './filesystem'
import { registerPlugin } from '@capacitor/core'

export interface CallAudioState {
  active: boolean
  requestedSpeaker: boolean
  speakerOn: boolean
  mode: number
  deviceType?: number
}

interface CallAudioPlugin {
  setRoute(options: { speaker: boolean }): Promise<CallAudioState>
  playRingback(options: { uri: string }): Promise<void>
  stopRingback(): Promise<void>
  endCall(): Promise<CallAudioState>
  getState(): Promise<CallAudioState>
}

export const callAudio = registerPlugin<CallAudioPlugin>('PulseCallAudio')

// The WebView already has the selected ringtone. Give the native call player a
// local file so it can use the communication output without downloading it again.
export async function cacheRingbackFile(blobUrl: string): Promise<string> {
  const blob = await fetch(blobUrl).then(response => response.blob())
  const digest = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())
  const name = Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('')
  const location = { path: 'call-ringback/' + name, directory: Directory.Cache }
  const existing = await statFile(location).catch(() => null)
  if (existing?.size === blob.size) return existing.uri
  const data = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(reader.error)
    reader.onload = () => resolve(String(reader.result).split(',')[1]!)
    reader.readAsDataURL(blob)
  })
  return (await writeFile(location, data)).uri
}
