// Keep historical moments data/code available while hiding the module in this build.
export const MOMENTS_ENABLED: boolean = false

export function hiddenMomentsRedirect(path: string): string | null {
  if (MOMENTS_ENABLED) return null
  if (/^\/moments(?:\/|$)/.test(path)) return '/app/discover'
  if (/^\/me\/moments(?:\/|$)/.test(path)) return '/app/me'
  const profile = path.match(/^\/contacts\/([^/]+)\/moments(?:\/|$)/)
  if (profile) return `/contacts/${profile[1]}`
  if (/^\/settings\/friends\/moments-(?:hide|reject)\/?$/.test(path)) return '/settings/friends'
  return null
}
