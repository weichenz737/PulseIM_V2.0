import http, { type ApiResult } from '@/api/http'
import { accountIdentity, sameAccount } from './accountIdentity'
import { isWsAuthed, isWsLeaderTab } from './ws'

export function createCallSignalFilter() {
  const versions = new Map<string, { version: number; closed: boolean; at: number }>()
  return (raw: Record<string, unknown>) => {
    const id = String(raw.callId || ''), cmd = String(raw.cmd || '')
    if (!id) return false
    const version = Number(raw.version || 0), old = versions.get(id)
    if (old && version && version < old.version) return false
    if (cmd.endsWith('INVITE') && old?.closed) return false
    const closed = ['ended', 'expired', 'left', 'accepted', 'connected'].includes(String(raw.state || '')) ||
      ['CALL_HANGUP', 'CALL_REJECT', 'CALL_BUSY', 'CALL_GROUP_END'].includes(cmd)
    versions.set(id, { version: Math.max(version, old?.version || 0), closed: closed || !!old?.closed, at: Date.now() })
    if (versions.size > 500) for (const [key, value] of versions) if (Date.now() - value.at > 180_000) versions.delete(key)
    return true
  }
}
export function invitationRemaining(raw: Record<string, unknown>) {
  if (!raw.expiresAt || !raw.serverNow) return 45_000
  return Math.max(0, Date.parse(String(raw.expiresAt)) - Date.parse(String(raw.serverNow)) - Number(raw.recoveryElapsed || 0))
}

export function startCallRecovery(deliver: (raw: Record<string, unknown>) => void) {
  let pending: Promise<void> | null = null
  let retryTimer: number | undefined
  let stopped = false
  let activeIdentity: ReturnType<typeof accountIdentity> | null = null
  let rerun = false
  const recover = () => {
    if (stopped || import.meta.env.VITE_CALL_RECOVERY_ENABLED === 'false' || !isWsLeaderTab() || !isWsAuthed()) return Promise.resolve()
    if (pending) { if (activeIdentity && !sameAccount(activeIdentity)) rerun = true; return pending }
    const identity = accountIdentity(), started = Date.now()
    if (!identity.userId) return Promise.resolve()
    activeIdentity = identity
    pending = http.get<ApiResult<{ serverNow: string; invitations: Record<string, unknown>[]; states?: Record<string, unknown>[] }>>('/v1/calls/pending', { pulseIdentity: identity })
      .then(({ data }) => {
        if (stopped || !sameAccount(identity) || !isWsLeaderTab() || !isWsAuthed()) return
        for (const state of data.data.states || []) deliver(state)
        for (const invitation of data.data.invitations || []) deliver({ ...invitation, recoveryElapsed: Date.now() - started })
        window.dispatchEvent(new Event('pulse:call-recovery-ready'))
      })
      .catch(() => { if (!stopped && sameAccount(identity)) retryTimer = window.setTimeout(() => { void recover() }, 3000) })
      .finally(() => { pending = null; activeIdentity = null; if (rerun) { rerun = false; void recover() } })
    return pending
  }
  const visible = () => { if (document.visibilityState === 'visible') void recover() }
  window.addEventListener('pulse:ws-authenticated', recover)
  window.addEventListener('pulse:call-recover', recover)
  document.addEventListener('visibilitychange', visible)
  void recover()
  return () => { stopped = true; window.clearTimeout(retryTimer); window.removeEventListener('pulse:ws-authenticated', recover); window.removeEventListener('pulse:call-recover', recover); document.removeEventListener('visibilitychange', visible) }
}
