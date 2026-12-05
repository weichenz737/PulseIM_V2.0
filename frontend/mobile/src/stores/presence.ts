import { defineStore } from 'pinia'
import { onScopeDispose, ref, watch } from 'vue'
import { fetchUsersOnline, type UserOnlineState } from '@/api/contact'
import { useUserStore } from '@/stores/user'

type Entry = UserOnlineState & { updatedAt: number }
export const usePresenceStore = defineStore('presence', () => {
  const user = useUserStore()
  const states = ref<Record<string, Entry>>({})
  const pending = new Map<string, Promise<void>>()
  const versions = new Map<string, number>()
  const changed = new Set<string>()
  let generation = 0, serial = 0
  let timer: ReturnType<typeof setTimeout> | undefined
  function update(id: string, state: UserOnlineState, updatedAt = Date.now()) {
    versions.set(id, ++serial)
    states.value[id] = { online: !state.onlineHidden && !!state.online, onlineHidden: !!state.onlineHidden, updatedAt }
  }
  function seed(id: string, state: UserOnlineState) {
    if (id && !states.value[id]) update(id, state, 0)
  }
  async function refresh(userIds: string[], force = false) {
    if (!user.userId) return
    const ids = [...new Set(userIds.filter(Boolean))]
    const waits = ids.map(id => pending.get(id)).filter((task): task is Promise<void> => !!task)
    const needed = ids.filter(id => !pending.has(id) && (force || !states.value[id]?.updatedAt || Date.now() - states.value[id].updatedAt >= 3000))
    for (let offset = 0; offset < needed.length; offset += 100) {
      const batch = needed.slice(offset, offset + 100), owner = generation
      const revisions = new Map(batch.map(id => { const revision = ++serial; versions.set(id, revision); return [id, revision] }))
      const task = fetchUsersOnline(batch).then(result => {
        if (owner !== generation) return
        for (const id of batch) {
          if (result[id] && versions.get(id) === revisions.get(id)) update(id, result[id])
        }
      }).catch(() => { /* retain the last state during a network interruption */ }).finally(() => {
        for (const id of batch) if (pending.get(id) === task) pending.delete(id)
      })
      batch.forEach(id => pending.set(id, task)); waits.push(task)
    }
    await Promise.all(waits)
  }
  function onPresence(event: Event) {
    const value = (event as CustomEvent<{ userId?: string | number; online?: boolean; onlineHidden?: boolean }>).detail
    const id = String(value?.userId || '')
    if (!id || !user.userId) return
    versions.set(id, ++serial)
    // Negative states are safe immediately. Confirm positive pushes against
    // the viewer's privacy/block policy before showing an online indicator.
    if (value.online === false || value.onlineHidden === true) {
      update(id, { online: false, onlineHidden: value.onlineHidden ?? states.value[id]?.onlineHidden ?? false })
    }
    changed.add(id)
    if (timer !== undefined) return
    const owner = generation
    timer = setTimeout(() => {
      timer = undefined
      const ids = [...changed]; changed.clear()
      const waits = ids.map(id => pending.get(id)).filter((p): p is Promise<void> => !!p)
      void Promise.all(waits).then(() => { if (owner === generation) void refresh(ids, true) })
    }, 60)
  }
  watch(() => user.userId, () => {
    generation++; states.value = {}; pending.clear(); versions.clear(); changed.clear()
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }, { flush: 'sync' })
  window.addEventListener('pulse:presence', onPresence)
  onScopeDispose(() => {
    if (timer !== undefined) clearTimeout(timer)
    window.removeEventListener('pulse:presence', onPresence)
  })
  return { states, update, seed, refresh }
})
