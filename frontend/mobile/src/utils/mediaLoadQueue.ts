/** Limit cover decoding/downloads instead of starting a request for every tile. */
const MAX_ACTIVE_MEDIA_LOADS = 2
let active = 0
const pending: Array<() => void> = []

export function queueMediaLoad<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const start = () => {
      active++
      void Promise.resolve().then(task).then(resolve, reject).finally(() => {
        active--
        pending.shift()?.()
      })
    }
    if (active < MAX_ACTIVE_MEDIA_LOADS) start()
    else pending.push(start)
  })
}
