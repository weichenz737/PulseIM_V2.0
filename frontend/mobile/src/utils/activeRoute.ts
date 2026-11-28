/** Outgoing pages remain mounted during navigation. Native chrome must read
 * the incoming surface, including the selected tab within a cached layout. */
export function activeRouteRoot(): HTMLElement | Document {
  const pages = document.querySelectorAll<HTMLElement>('.app-root > .route-page')
  for (let i = pages.length - 1; i >= 0; i--) {
    const page = pages[i]
    if (!page || page.inert) continue
    const tabs = page.querySelectorAll<HTMLElement>('.page-slot > .tab-page')
    for (let j = tabs.length - 1; j >= 0; j--) if (!tabs[j]?.inert) return tabs[j]!
    return page
  }
  return document
}
