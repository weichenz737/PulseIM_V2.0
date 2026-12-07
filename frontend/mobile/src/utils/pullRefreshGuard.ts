/** Read live offsets instead of caching a scroll parent during route animation. */
export function isPullRefreshAtTop(root: HTMLElement): boolean {
  for (let element: HTMLElement | null = root; element; element = element.parentElement) {
    if (element.scrollTop > 1) return false
  }
  return (root.ownerDocument?.defaultView?.scrollY || 0) <= 1
}

export function createPullRefreshGuard() {
  let eligible = false
  return {
    begin(root: HTMLElement): boolean {
      eligible = isPullRefreshAtTop(root)
      return eligible
    },
    move(root: HTMLElement): boolean {
      // Reaching the top partway through a gesture must not turn a normal
      // backscroll into a refresh. A fresh gesture at the top can refresh.
      eligible = eligible && isPullRefreshAtTop(root)
      return eligible
    },
    end(root: HTMLElement): boolean {
      eligible = false
      return isPullRefreshAtTop(root)
    },
  }
}
