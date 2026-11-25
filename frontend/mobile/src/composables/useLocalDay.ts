import { onMounted, onUnmounted, shallowRef } from 'vue'

/** Relative chat dates change at local midnight, even with the conversation left open. */
export function useLocalDay() {
  function startOfDay() {
    const date = new Date()
    date.setHours(0, 0, 0, 0)
    return date
  }
  const today = shallowRef(startOfDay())
  let timer: ReturnType<typeof setTimeout>
  function refresh() {
    clearTimeout(timer)
    const day = startOfDay()
    if (day.getTime() !== today.value.getTime()) today.value = day
    const tomorrow = new Date(day)
    tomorrow.setDate(tomorrow.getDate() + 1)
    timer = setTimeout(refresh, Math.max(1, tomorrow.getTime() - Date.now()))
  }
  onMounted(() => {
    refresh()
    document.addEventListener('visibilitychange', refresh)
  })
  onUnmounted(() => {
    clearTimeout(timer)
    document.removeEventListener('visibilitychange', refresh)
  })
  return today
}
