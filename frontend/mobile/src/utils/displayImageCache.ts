import { SERVER_ORIGIN } from '@/config/endpoints'
import { openBinaryCache } from './binaryCache'

type ImageValue = Blob | string
interface Rendered<T> { value: T; temporary?: boolean }
interface Entry<T> { version: string; task: Promise<T> }

const memory = new Map<string, Entry<ImageValue>>()

async function cacheRevision(version: string): Promise<string | undefined> {
  if (!globalThis.crypto?.subtle) return version.length <= 512 ? encodeURIComponent(version) : undefined
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(version))
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/** Keep one version per account and image slot on disk. Concurrent opens share the same work. */
export function cachedDisplayImage<T extends ImageValue>(
  owner: string, slot: string, version: string, load: () => Promise<Rendered<T>>,
): Promise<T> {
  if (!owner) return load().then(result => result.value)
  const key = JSON.stringify([SERVER_ORIGIN, owner, slot])
  const previous = memory.get(key)
  if (previous?.version === version) return previous.task as Promise<T>

  async function readOrLoad() {
    const request = new Request('https://pulse-cache.invalid/display/' + encodeURIComponent(key))
    const cache = await openBinaryCache('pulse-display-images-v1').catch(() => null)
    // Hash the inputs so headers are short, ASCII-only, even with inline avatars.
    const revision = cache && await cacheRevision(version).catch(() => undefined)
    if (cache && revision) {
      try {
        const hit = await cache.match(request)
        if (hit?.headers.get('X-Pulse-Revision') === revision) {
          return (hit.headers.get('Content-Type')?.startsWith('text/plain') ? await hit.text() : await hit.blob()) as T
        }
      } catch { /* Regenerate when the stored response is unreadable. */ }
    }
    const result = await load()
    if (memory.get(key) === entry) {
      if (result.temporary) memory.delete(key)
      else if (cache && revision) await cache.put(request, new Response(result.value, { headers: {
        'Content-Type': typeof result.value === 'string' ? 'text/plain' : result.value.type,
        'X-Pulse-Revision': revision,
      } })).catch(() => {})
    }
    return result.value
  }

  const entry: Entry<T> = { version, task: readOrLoad().catch(error => {
    if (memory.get(key) === entry) memory.delete(key)
    throw error
  }) }
  memory.delete(key)
  memory.set(key, entry)
  if (memory.size > 12) memory.delete(memory.keys().next().value!)
  return entry.task
}
