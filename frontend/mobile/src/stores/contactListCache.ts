import { SERVER_ORIGIN } from '@/config/endpoints'
import { currentLocalUser, localContext, readLocalMeta, writeLocalMeta } from '@/localMessages/repository'

export function contactCacheOwner() {
  const user = currentLocalUser()
  return user ? JSON.stringify([SERVER_ORIGIN, user]) : ''
}

// Keep one screen snapshot in memory. The account's local database also survives a cold start.
export function createContactListCache<T>(key: string) {
  let scope = ''
  let value: T | null = null
  let encoded = ''
  const peek = (owner: string) => owner && scope === owner ? value : null
  async function restore(owner: string) {
    if (!owner || owner !== contactCacheOwner()) return null
    const hit = peek(owner)
    if (hit !== null) return hit
    const ctx = await localContext()
    await ctx.tail
    const stored = await readLocalMeta<T>(ctx, key)
    if (owner !== contactCacheOwner()) return null
    if (peek(owner) === null && stored !== null) {
      scope = owner
      value = stored
      encoded = JSON.stringify(stored)
    }
    return peek(owner)
  }
  function save(owner: string, next: T) {
    if (!owner || owner !== contactCacheOwner()) return
    const body = JSON.stringify(next)
    if (scope === owner && body === encoded) return
    scope = owner
    value = next
    encoded = body
    void localContext().then(ctx => writeLocalMeta(ctx, key, next)).catch(() => {
      if (scope === owner && body === encoded) encoded = ''
    })
  }
  return { peek, restore, save }
}
