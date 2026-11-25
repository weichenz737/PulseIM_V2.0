import { SERVER_ORIGIN } from '@/config/endpoints'

export interface AccountIdentity { server: string; userId: string; generation: number }
let generation = 0
export function accountIdentity(): AccountIdentity {
  let userId = ''
  try { userId = String(JSON.parse(localStorage.getItem('pulse_user_profile') || 'null')?.userId || '') } catch { /* no session */ }
  return { server: SERVER_ORIGIN, userId, generation }
}
export function sameAccount(a: AccountIdentity, b = accountIdentity()) {
  return a.server === b.server && a.userId === b.userId && a.generation === b.generation
}
export function requireAccount(identity: AccountIdentity) {
  if (!identity.userId || !sameAccount(identity)) throw Object.assign(new Error('账号已切换，请在原账号重试'), { code: 'ACCOUNT_CHANGED' })
}
export function accountKey(identity = accountIdentity()) { return `${identity.server}:${identity.userId}` }
window.addEventListener('pulse:account-switched', () => { generation += 1 })
window.addEventListener('pulse:auth-revoked', () => { generation += 1 })

window.addEventListener('storage', event => {
  if (event.key === 'pulse_token' || event.key === 'pulse_user_profile') generation += 1
})
